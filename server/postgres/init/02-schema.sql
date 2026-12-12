-- TKT Water Smart System — โครงฐานข้อมูลเริ่มต้น (ฐานข้อมูล tkt_water)
-- รันครั้งเดียวตอนสร้างฐานข้อมูลครั้งแรก
-- เฟส 1 ครอบคลุม: โรงประปา, โซน, โหนดเซ็นเซอร์, ค่าที่วัดได้, เกณฑ์, การแจ้งเตือน, ใบงานซ่อม
-- ส่วนผู้ใช้น้ำ/มิเตอร์/บิล จะเพิ่มในขั้นถัดไป

CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS postgis;

-- ---------------------------------------------------------------------------
-- โครงสร้างระบบประปา
-- ---------------------------------------------------------------------------

CREATE TABLE plants (
  id               serial PRIMARY KEY,
  code             text NOT NULL UNIQUE,
  name             text NOT NULL,
  raw_water_source text,
  capacity_m3_day  numeric,
  has_internet     boolean NOT NULL DEFAULT false,
  location         geography(Point, 4326)
);

CREATE TABLE zones (
  id       serial PRIMARY KEY,
  name     text NOT NULL,
  plant_id int NOT NULL REFERENCES plants(id),
  boundary geography(Polygon, 4326)
);

-- ---------------------------------------------------------------------------
-- เซ็นเซอร์
-- ---------------------------------------------------------------------------

CREATE TABLE sensor_nodes (
  id           serial PRIMARY KEY,
  dev_eui      text NOT NULL UNIQUE CHECK (dev_eui ~ '^[0-9a-f]{16}$'),  -- ตรงกับ ChirpStack (ตัวพิมพ์เล็ก)
  name         text NOT NULL,
  plant_id     int REFERENCES plants(id),
  zone_id      int REFERENCES zones(id),
  location     geography(Point, 4326),
  installed_at date,
  is_active    boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz
);

-- ชื่อค่าที่วัดได้ — ใช้ร่วมกันทุกตาราง (sensor_readings, thresholds, alerts) ให้สะกดตรงกันเสมอ
-- ต้องตรงกับ metrics ใน web/js/wsp-data.js และ decoder
CREATE DOMAIN sensor_metric AS text CHECK (VALUE IN (
  'pressure_mpa', 'turbidity_ntu', 'ph', 'flow_m3h', 'flow_total_m3',
  'chlorine_mgl', 'level_pct',
  'battery_v', 'rssi_dbm', 'snr_db'));

-- เก็บแบบ 1 แถวต่อ 1 ค่า เพื่อเพิ่มชนิดเซ็นเซอร์ได้โดยไม่ต้องแก้ตาราง
-- PRIMARY KEY กันแถวซ้ำเมื่อ uplink ถูกส่งซ้ำ/Node-RED retry → ให้ Node-RED ใช้ INSERT ... ON CONFLICT DO NOTHING
CREATE TABLE sensor_readings (
  time    timestamptz NOT NULL,
  node_id int NOT NULL REFERENCES sensor_nodes(id),
  metric  sensor_metric NOT NULL,
  value   double precision NOT NULL,
  PRIMARY KEY (node_id, metric, time)
);
SELECT create_hypertable('sensor_readings', 'time', chunk_time_interval => INTERVAL '7 days');

-- บีบอัดข้อมูลเก่ากว่า 30 วัน (ลดพื้นที่ ~90%) — ข้อมูลดิบเก็บถาวร ไม่ตั้ง retention
-- เพราะเป็นหลักฐานทบทวนแผน WSP
ALTER TABLE sensor_readings SET (
  timescaledb.compress,
  timescaledb.compress_segmentby = 'node_id, metric',
  timescaledb.compress_orderby   = 'time DESC');
SELECT add_compression_policy('sensor_readings', INTERVAL '30 days');

-- ค่าเฉลี่ยรายชั่วโมง สำหรับกราฟย้อนหลังใน Dashboard
-- materialized_only = false: รวมชั่วโมงล่าสุดที่ยังไม่ถูก materialize ด้วย (ไม่งั้นกราฟจะว่างช่วง 1–2 ชม. ล่าสุด)
CREATE MATERIALIZED VIEW sensor_readings_hourly
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket('1 hour', time) AS bucket,
       node_id,
       metric,
       avg(value) AS avg_value,
       min(value) AS min_value,
       max(value) AS max_value,
       count(*)   AS samples
FROM sensor_readings
GROUP BY bucket, node_id, metric
WITH NO DATA;

SELECT add_continuous_aggregate_policy('sensor_readings_hourly',
  start_offset      => INTERVAL '3 days',
  end_offset        => INTERVAL '1 hour',
  schedule_interval => INTERVAL '1 hour');

-- เกณฑ์ต่อโหนดต่อค่า — ตั้งค่าจริงหลังเก็บ baseline 1–2 สัปดาห์ (ดู CLAUDE.md หัวข้อ 7)
CREATE TABLE thresholds (
  id               serial PRIMARY KEY,
  node_id          int NOT NULL REFERENCES sensor_nodes(id),
  metric           sensor_metric NOT NULL,
  min_value        double precision,
  max_value        double precision,
  drop_pct         double precision,          -- แรงดันตกกะทันหัน: % ที่ลดลงจากค่าเฉลี่ยเคลื่อนที่
  drop_window      interval,
  sustained_for    interval,                  -- ต้องผิดเกณฑ์ต่อเนื่องนานเท่าไรจึงแจ้ง
  active_hours     int4range,                 -- เช่น [1,4) = 01:00–04:00 สำหรับน้ำไหลกลางคืน
  UNIQUE (node_id, metric)
);

-- ---------------------------------------------------------------------------
-- การแจ้งเตือนและใบงานซ่อม
-- ใบงานซ่อมรวมทุกแหล่ง: ประชาชนแจ้ง, เซ็นเซอร์ตรวจพบ, เจ้าหน้าที่เปิดเอง
-- ---------------------------------------------------------------------------

CREATE TABLE work_orders (
  id           serial PRIMARY KEY,
  source       text NOT NULL CHECK (source IN ('citizen', 'sensor', 'staff')),
  status       text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'assigned', 'in_progress', 'resolved', 'cancelled')),
  severity     text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title        text NOT NULL,
  description  text,
  zone_id      int REFERENCES zones(id),
  location     geography(Point, 4326),
  reporter_name  text,
  reporter_phone text,
  assigned_to  text,                          -- จะเปลี่ยนเป็น FK ไปตาราง staff เมื่อมีระบบล็อกอิน
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);

CREATE TABLE alerts (
  id              bigserial PRIMARY KEY,
  time            timestamptz NOT NULL DEFAULT now(),
  node_id         int NOT NULL REFERENCES sensor_nodes(id),
  rule            text NOT NULL CHECK (rule IN (
                    'pressure_drop', 'pressure_low', 'turbidity_high', 'ph_out_of_range',
                    'night_flow', 'chlorine_low', 'chlorine_high', 'level_low', 'node_silent')),
  metric          sensor_metric,
  value           double precision,
  severity        text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  message         text NOT NULL,
  notified_at     timestamptz,                -- ส่ง LINE แล้วเมื่อไร
  acknowledged_at timestamptz,
  work_order_id   int REFERENCES work_orders(id)
);
CREATE INDEX ON alerts (node_id, time DESC);
CREATE INDEX ON alerts (time DESC) WHERE acknowledged_at IS NULL;

-- ---------------------------------------------------------------------------
-- สิทธิ์ของ Node-RED: อ่านโครงสร้าง, เขียนค่าที่วัดได้/การแจ้งเตือน/ใบงาน
-- ---------------------------------------------------------------------------

GRANT SELECT ON plants, zones, sensor_nodes, thresholds, sensor_readings_hourly TO nodered;
GRANT SELECT, INSERT ON sensor_readings TO nodered;
GRANT UPDATE (last_seen_at) ON sensor_nodes TO nodered;
GRANT SELECT, INSERT, UPDATE ON alerts, work_orders TO nodered;
GRANT USAGE ON SEQUENCE alerts_id_seq, work_orders_id_seq TO nodered;

-- ---------------------------------------------------------------------------
-- ข้อมูลเริ่มต้น — พิกัดเป็นค่าสมมติจาก web/js/data.js ต้องแก้เป็นพิกัดจริง
-- ---------------------------------------------------------------------------

INSERT INTO plants (code, name, raw_water_source, capacity_m3_day, has_internet, location) VALUES
  ('PLANT-NATAN',     'โรงผลิตน้ำประปาบ้านนาตาล',  'หนองนาตาล',             2200, true,
     ST_SetSRID(ST_MakePoint(103.2310, 16.9010), 4326)::geography),
  ('PLANT-THAMUEANG', 'โรงผลิตน้ำประปาบ้านท่าเมือง', 'ห้วยท่าเมือง / ลำน้ำพอง', 1800, false,
     ST_SetSRID(ST_MakePoint(103.2460, 16.8820), 4326)::geography);

INSERT INTO zones (name, plant_id) VALUES
  ('โซน 1: ตลาดสด - ศูนย์ราชการ', (SELECT id FROM plants WHERE code = 'PLANT-NATAN')),
  ('โซน 2: ชุมชนท่าคันโทเหนือ',     (SELECT id FROM plants WHERE code = 'PLANT-NATAN')),
  ('โซน 3: ชุมชนท่าคันโทใต้',       (SELECT id FROM plants WHERE code = 'PLANT-THAMUEANG')),
  ('โซน 4: ชุมชนศรีสมบูรณ์',        (SELECT id FROM plants WHERE code = 'PLANT-THAMUEANG')),
  ('โซน 5: ชุมชนหนองกุง',          (SELECT id FROM plants WHERE code = 'PLANT-THAMUEANG')),
  ('โซน 6: เขตขยายบริการประปา',     (SELECT id FROM plants WHERE code = 'PLANT-NATAN'));
