#!/usr/bin/env bash
# ย้าย HydroPulse (รุ่นทดสอบ) ไปรันคู่กับระบบสั่งอาหารบน droplet food-order-app-2 — รันด้วย root ใน Web Console ของเครื่องใหม่
#
#   bash hp-move.sh check     ตรวจเครื่องใหม่ (ไม่แก้อะไร) + สร้างกุญแจชั่วคราวสำหรับดึงข้อมูลจากเครื่องเดิม แล้วพิมพ์คำสั่ง 1 บรรทัดไปวางในเครื่องเดิม
#   bash hp-move.sh install   ดึงข้อมูล /var/lib/hydropulse จากเครื่องเดิม → ติดตั้ง HydroPulse → ต่อเข้า Caddy ของระบบสั่งอาหาร → ตรวจทั้ง 2 ระบบ
#   bash /opt/hydropulse/hp.sh update   อัปเดตโค้ด HydroPulse ภายหลัง (ห้ามใช้ tools/droplet/setup.sh บนเครื่องนี้ — มันจะติดตั้ง Caddy ทับพอร์ต 80/443 ของระบบสั่งอาหาร)
#
# ไม่แตะระบบสั่งอาหาร: ไม่หยุด/ไม่สร้างคอนเทนเนอร์ใหม่ ไม่แก้ .env หรือ data ของมัน
#   สิ่งเดียวที่เปลี่ยนคือเพิ่มบล็อก HydroPulse ต่อท้าย /opt/food/Caddyfile แล้ว "caddy reload" (โหลดค่าใหม่แบบไม่ตัดการเชื่อมต่อ)
#   ถ้าค่าใหม่ใช้ไม่ได้ สคริปต์คืน Caddyfile เดิมให้เอง
# HydroPulse รันแบบเดิมทุกอย่าง (systemd, node 127.0.0.1:8787, ข้อมูล /var/lib/hydropulse, จำกัดหน่วยความจำ 300 MB)
#   + ตัวส่งต่อของ systemd (systemd-socket-proxyd) ฟังที่ IP gateway ของเครือข่าย docker ให้ Caddy ในคอนเทนเนอร์เรียกถึงได้
#   (คำขอเข้า node มาจาก 127.0.0.1 เหมือนเครื่องเดิม → การนับรหัสผิดรายคนยังทำงานถูก)
# ตัวแปรเลือกได้: OLD_IP (ค่าเริ่มต้น 167.172.66.22) · HP_HOST (ค่าเริ่มต้น hydropulse.<ชื่อเว็บสั่งอาหาร>) · FOOD_DIR (/opt/food)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

MODE="${1:-}"
OLD_IP="${OLD_IP:-167.172.66.22}"
FOOD_DIR="${FOOD_DIR:-/opt/food}"
REPO_URL="${HP_REPO_URL:-https://github.com/nutvicecity/HydroPulse.git}"
BRANCH="${HP_BRANCH:-main}"
APP=/opt/hydropulse/app
DATA=/var/lib/hydropulse
KEY=/root/.ssh/hp_move
STAGE=/root/hp-move-data
PORT=8787

say() { echo; echo "== $*"; }
die() { echo; echo "หยุด: $*"; exit 1; }

# ---------- ข้อมูลระบบสั่งอาหาร ----------
food_info() {
  [ -f "$FOOD_DIR/docker-compose.yml" ] || die "ไม่พบ $FOOD_DIR/docker-compose.yml — ไม่ใช่เครื่องระบบสั่งอาหาร?"
  command -v docker >/dev/null || die "ไม่พบ docker"
  CADDY_ID="$(docker compose -f "$FOOD_DIR/docker-compose.yml" ps -q caddy 2>/dev/null | head -1)"
  [ -n "$CADDY_ID" ] || die "ไม่พบคอนเทนเนอร์ caddy ของระบบสั่งอาหาร"
  [ "$(docker inspect -f '{{.State.Running}}' "$CADDY_ID")" = true ] || die "คอนเทนเนอร์ caddy ไม่ได้รันอยู่"
  CADDYFILE="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}' "$CADDY_ID")"
  [ -n "$CADDYFILE" ] && [ -f "$CADDYFILE" ] || die "หา Caddyfile ของระบบสั่งอาหารไม่เจอ"
  read -r NET_NAME GW NET_ID < <(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{$v.Gateway}} {{$v.NetworkID}}{{"\n"}}{{end}}' "$CADDY_ID" | head -1)
  [ -n "${GW:-}" ] || die "หา gateway ของเครือข่าย docker ไม่เจอ"
  BRIDGE="$(docker network inspect -f '{{index .Options "com.docker.network.bridge.name"}}' "$NET_ID" 2>/dev/null || true)"
  [ -n "$BRIDGE" ] || BRIDGE="br-${NET_ID:0:12}"
  FOOD_HOST="$(awk 'NF && $1 !~ /^#/ {print $1; exit}' "$CADDYFILE")"
  HP_HOST="${HP_HOST:-hydropulse.$FOOD_HOST}"
  case "$HP_HOST" in *.sslip.io|*.nip.io) ;; *) [ -n "${HP_HOST_OK:-}" ] || die "ชื่อเว็บ HydroPulse '$HP_HOST' ไม่ใช่ sslip.io — ตั้ง HP_HOST=<ชื่อที่ชี้มาเครื่องนี้แล้ว> HP_HOST_OK=1";; esac
}

food_status() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$FOOD_HOST/food" || true)"; echo "${c:-000}"; }

# ---------- check ----------
if [ "$MODE" = check ]; then
  food_info
  say "เครื่องนี้"
  echo "ระบบสั่งอาหาร: https://$FOOD_HOST/food  (ตอบ $(food_status))"
  echo "HydroPulse จะอยู่ที่: https://$HP_HOST/"
  echo "เครือข่าย docker: $NET_NAME  gateway $GW  bridge $BRIDGE"
  free -m | awk 'NR<=3'
  echo "swap: $(swapon --show --noheadings | awk '{print $1" "$3}' | tr '\n' ' ')"
  df -h / | awk 'NR==2 {print "ดิสก์ว่าง: "$4" จาก "$2}'
  if ss -ltn "( sport = :$PORT )" | grep -q LISTEN; then echo "พอร์ต $PORT: มีโปรแกรมใช้อยู่แล้ว"; ss -ltnp "( sport = :$PORT )"; else echo "พอร์ต $PORT: ว่าง"; fi
  echo "ufw: $(ufw status 2>/dev/null | head -1 || echo 'ไม่มี')"
  docker ps --format '{{.Names}}  {{.Status}}'

  say "กุญแจชั่วคราวสำหรับดึงข้อมูลจากเครื่องเดิม"
  mkdir -p /root/.ssh; chmod 700 /root/.ssh
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "hp-move-temp" -f "$KEY"
  MYIP="$(curl -fsS --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address || true)"
  echo "คัดลอกบรรทัดถัดไปทั้งบรรทัด ไปวางใน Web Console ของเครื่องเดิม ($OLD_IP) แล้วกด Enter:"
  echo
  echo "mkdir -p /root/.ssh && echo 'from=\"$MYIP\",restrict $(cat "$KEY.pub")' >> /root/.ssh/authorized_keys && chmod 600 /root/.ssh/authorized_keys && du -sh /var/lib/hydropulse && echo KEY-OK"
  echo
  echo "เครื่องเดิมขึ้น KEY-OK แล้ว กลับมาที่เครื่องนี้ รัน:  bash $(readlink -f "$0") install"
  exit 0
fi

# ---------- update (หลังติดตั้งแล้ว) ----------
build_app() {
  cd "$APP"
  node tools/droplet/sample-data.mjs "$APP" "$DATA"   # สร้าง web/js/customers.js · ไฟล์ข้อมูลที่มีอยู่แล้วไม่ถูกเขียนทับ
  [ -s web/js/customers.js ] || die "สร้างทะเบียนตัวอย่างไม่สำเร็จ"
  node tools/build-app.mjs user --no-config >/dev/null
  chown hydropulse:hydropulse "$DATA"/*.json 2>/dev/null || true
  chown -R root:root "$APP"; chmod -R a+rX,go-w "$APP"
}
health_local() {
  for _ in $(seq 1 25); do
    curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}
if [ "$MODE" = update ]; then
  git -C "$APP" fetch -q --depth 1 origin "$BRANCH" && git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD
  echo "version: $(git -C "$APP" log -1 --format='%h %s')"
  build_app
  systemctl restart hydropulse
  health_local && echo "HydroPulse ขึ้นแล้ว" || die "HydroPulse ไม่ขึ้น — ดู: journalctl -u hydropulse -n 50 --no-pager"
  exit 0
fi

[ "$MODE" = install ] || { sed -n '2,6p' "$0"; exit 2; }

# ---------- install ----------
food_info
FOOD_BEFORE="$(food_status)"
echo "ระบบสั่งอาหารก่อนเริ่ม: https://$FOOD_HOST/food ตอบ $FOOD_BEFORE"
echo "HydroPulse จะอยู่ที่: https://$HP_HOST/"
[ -f "$KEY" ] || die "ยังไม่มีกุญแจชั่วคราว — รัน: bash $(readlink -f "$0") check ก่อน"
if ss -ltn "( sport = :$PORT )" | grep -q "127.0.0.1:$PORT" && ! systemctl is-active -q hydropulse; then die "พอร์ต $PORT ถูกโปรแกรมอื่นใช้อยู่"; fi

say "ดึงข้อมูลจากเครื่องเดิม $OLD_IP"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/root/.ssh/hp_move_known_hosts "root@$OLD_IP")
"${SSH[@]}" true || die "เข้าเครื่องเดิมไม่ได้ — วางบรรทัดจากขั้น check ในเครื่องเดิมแล้วหรือยัง (ต้องขึ้น KEY-OK)"
rm -rf "$STAGE"; mkdir -p "$STAGE"
"${SSH[@]}" "tar czf - -C /var/lib hydropulse" | tar xzf - -C "$STAGE"
"${SSH[@]}" "cat /etc/hydropulse.env 2>/dev/null || true" > "$STAGE/hydropulse.env"
[ -d "$STAGE/hydropulse" ] || die "ไม่ได้ข้อมูลจากเครื่องเดิม"
echo "ได้ข้อมูล: $(du -sh "$STAGE/hydropulse" | cut -f1), $(find "$STAGE/hydropulse" -type f | wc -l) ไฟล์"
[ -s "$STAGE/hydropulse/users.json" ] && echo "มีบัญชีผู้ใช้เดิม (users.json)" || echo "ไม่มี users.json ในเครื่องเดิม"

say "swap"
if ! swapon --show | grep -q .; then
  fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-hydropulse.conf; sysctl -q -p /etc/sysctl.d/99-hydropulse.conf || true
  echo "เพิ่ม swap 1 GB"
else echo "มี swap อยู่แล้ว"; fi

say "packages + node"
apt-get update -y -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl git xz-utils >/dev/null
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  base="https://nodejs.org/dist/latest-v22.x"; tmp="$(mktemp -d)"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(grep -o 'node-v[0-9.]*-linux-x64\.tar\.xz' "$tmp/SHASUMS256.txt" | head -1)"
  [ -n "$file" ] || die "ไม่พบไฟล์ node"
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c -)
  mkdir -p /opt/node; tar -xJf "$tmp/$file" -C /opt/node
  ln -sfn "/opt/node/${file%.tar.xz}/bin/node" /usr/local/bin/node; rm -rf "$tmp"
fi
node -v

say "โค้ด HydroPulse"
id hydropulse >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin hydropulse
mkdir -p /opt/hydropulse
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch -q --depth 1 origin "$BRANCH" && git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD
else
  rm -rf "$APP"; git clone -q --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP"
fi
echo "version: $(git -C "$APP" log -1 --format='%h %s')"
cp "$(readlink -f "$0")" /opt/hydropulse/hp.sh; chmod 700 /opt/hydropulse/hp.sh

say "ข้อมูล → $DATA"
systemctl stop hydropulse 2>/dev/null || true
if [ -d "$DATA" ] && [ -n "$(ls -A "$DATA" 2>/dev/null)" ]; then mv "$DATA" "$DATA.before-move-$(date +%Y%m%d%H%M%S)"; fi
mv "$STAGE/hydropulse" "$DATA"
chown -R hydropulse:hydropulse "$DATA"; chmod 750 "$DATA"
build_app

say "systemd"
{ grep -v '^TKT_DOWNLOAD_BASE=' "$STAGE/hydropulse.env" || true; echo "TKT_DOWNLOAD_BASE=https://$HP_HOST"; } > /etc/hydropulse.env
chmod 640 /etc/hydropulse.env
cat > /etc/systemd/system/hydropulse.service <<'UNIT'
[Unit]
Description=HydroPulse (test server on DigitalOcean)
After=network.target

[Service]
User=hydropulse
Group=hydropulse
WorkingDirectory=/opt/hydropulse/app
Environment=TKT_DATA_DIR=/var/lib/hydropulse
Environment=TKT_ENV=test
Environment=TKT_SERVER_NAME=HydroPulse
Environment=TKT_EMBED_LOGIN=off
Environment=TKT_REGISTRATION=on
Environment=TKT_REGISTRATION_APPROVAL=on
Environment=TKT_REGISTRATION_ROLE=collector
EnvironmentFile=-/etc/hydropulse.env
ExecStart=/usr/local/bin/node tools/local-server.mjs --behind-proxy
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/hydropulse
MemoryMax=300M

[Install]
WantedBy=multi-user.target
UNIT
# ตัวส่งต่อ: Caddy (ในคอนเทนเนอร์) → $GW:$PORT → 127.0.0.1:$PORT
PROXYD="$(command -v systemd-socket-proxyd || ls /usr/lib/systemd/systemd-socket-proxyd /lib/systemd/systemd-socket-proxyd 2>/dev/null | head -1)"
[ -n "$PROXYD" ] || die "ไม่พบ systemd-socket-proxyd"
cat > /etc/systemd/system/hydropulse-bridge.socket <<UNIT
[Unit]
Description=HydroPulse entry for the food app's Caddy container ($GW:$PORT)

[Socket]
ListenStream=$GW:$PORT
FreeBind=true

[Install]
WantedBy=sockets.target
UNIT
cat > /etc/systemd/system/hydropulse-bridge.service <<UNIT
[Unit]
Description=Forward $GW:$PORT to HydroPulse on 127.0.0.1:$PORT
Requires=hydropulse-bridge.socket
After=hydropulse-bridge.socket hydropulse.service

[Service]
ExecStart=$PROXYD 127.0.0.1:$PORT
DynamicUser=yes
PrivateTmp=yes
UNIT
systemctl daemon-reload
systemctl enable -q hydropulse hydropulse-bridge.socket
systemctl restart hydropulse
systemctl restart hydropulse-bridge.socket
health_local || die "HydroPulse ไม่ขึ้น — ดู: journalctl -u hydropulse -n 50 --no-pager  (ระบบสั่งอาหารยังไม่ถูกแตะ)"
curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
if ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow in on "$BRIDGE" to "$GW" port "$PORT" proto tcp >/dev/null && echo "ufw: อนุญาต $BRIDGE → $GW:$PORT"
fi

say "ต่อเข้า Caddy ของระบบสั่งอาหาร"
if grep -q "^# hydropulse begin" "$CADDYFILE"; then
  echo "มีบล็อก HydroPulse อยู่แล้ว — ข้าม"
else
  cp -p "$CADDYFILE" "$CADDYFILE.before-hydropulse"
  # ต่อท้ายด้วย >> (ไฟล์เดิมไม่ถูกแทนที่ — คอนเทนเนอร์ผูกไฟล์นี้ไว้)
  printf '\n# hydropulse begin\n%s {\n\tencode zstd gzip\n\treverse_proxy %s:%s\n}\n# hydropulse end\n' "$HP_HOST" "$GW" "$PORT" >> "$CADDYFILE"
  if docker exec "$CADDY_ID" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
     && docker exec "$CADDY_ID" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; then
    echo "Caddy โหลดค่าใหม่แล้ว"
  else
    cat "$CADDYFILE.before-hydropulse" > "$CADDYFILE"
    docker exec "$CADDY_ID" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
    die "Caddy ไม่รับค่าใหม่ — คืน Caddyfile เดิมแล้ว ระบบสั่งอาหารใช้ได้ตามเดิม"
  fi
fi

say "ตรวจทั้ง 2 ระบบ"
hp=""
for _ in $(seq 1 30); do   # รอใบรับรอง HTTPS ของชื่อใหม่ (ปกติไม่ถึง 1 นาที)
  if curl -fsS --max-time 8 "https://$HP_HOST/api/health" 2>/dev/null | grep -q '"ok":true'; then hp=1; break; fi
  sleep 4
done
FOOD_AFTER="$(food_status)"
echo "ระบบสั่งอาหาร: https://$FOOD_HOST/food  ก่อน $FOOD_BEFORE  หลัง $FOOD_AFTER   $([ "$FOOD_AFTER" = "$FOOD_BEFORE" ] && echo 'ปกติ' || echo 'ต่างจากก่อนเริ่ม!')"
echo "HydroPulse:    https://$HP_HOST/  $([ -n "$hp" ] && echo 'ใช้ได้' || echo 'ยังเปิดผ่าน HTTPS ไม่ได้ — ดู: docker logs --tail 30 '"$CADDY_ID")"
free -m | awk 'NR==2 {print "หน่วยความจำ: ใช้ "$3" MB จาก "$2" MB"}'

# เก็บกวาด: กุญแจชั่วคราวไม่ใช้แล้ว
rm -f "$KEY" "$KEY.pub" /root/.ssh/hp_move_known_hosts; rm -rf "$STAGE"
echo
echo "เสร็จ  ล็อกอินด้วยบัญชีเดิมจากเครื่องเก่าได้เลย · ในแอปจดมิเตอร์/แอปมือถือ เปลี่ยนเซิร์ฟเวอร์เป็น https://$HP_HOST"
echo "อัปเดตภายหลัง: bash /opt/hydropulse/hp.sh update   (ห้ามรัน tools/droplet/setup.sh บนเครื่องนี้)"
[ -n "$hp" ] && [ "$FOOD_AFTER" = "$FOOD_BEFORE" ] && echo "RESULT: ALL-OK" || echo "RESULT: CHECK-NEEDED"
