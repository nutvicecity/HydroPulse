#!/usr/bin/env bash
# ย้าย HydroPulse (รุ่นทดสอบ) จาก food-order-app-2 (1 GB) ไปรันคู่กับบอทบน droplet monney-bots (2 GB)
# รันด้วย root ใน Web Console ของเครื่อง 2 GB
#
#   bash hp-move.sh check     ตรวจเครื่องนี้ (ไม่แก้อะไร) + สร้างกุญแจชั่วคราว แล้วพิมพ์คำสั่ง 1 บรรทัดไปวางในเครื่องเดิม
#   bash hp-move.sh install   หยุด HydroPulse เครื่องเดิม → ดึงข้อมูล → ติดตั้งที่นี่ → ต่อเข้า Caddy ของบอท → ตรวจทั้งหมด
#   bash /opt/hydropulse/hp.sh update   อัปเดตโค้ด HydroPulse ภายหลัง (ห้ามใช้ tools/droplet/setup.sh บนเครื่องนี้ — มันจะติดตั้ง Caddy ทับพอร์ต 80/443 ของบอท)
#
# ต้องมีก่อน: Caddy ของบอทอ่านไฟล์จาก /opt/caddy-extra (repo Monney-Project สาขา claude/caddy-extra-sites ที่ merge และ Deploy bots แล้ว)
# ไม่แตะบอท: ไม่หยุด/ไม่สร้างคอนเทนเนอร์ใหม่ ไม่แก้ env หรือข้อมูลของบอท
#   สิ่งเดียวที่เปลี่ยนคือเพิ่มไฟล์ /opt/caddy-extra/hydropulse.caddy แล้ว "caddy reload" (โหลดค่าใหม่แบบไม่ตัดการเชื่อมต่อ)
#   ถ้าค่าใหม่ใช้ไม่ได้ สคริปต์ลบไฟล์นั้นแล้วโหลดค่าเดิมคืนให้เอง · deploy ของบอทไม่ทับโฟลเดอร์นี้
# เครื่องเดิม: HydroPulse ถูกหยุดก่อนคัดลอก (ข้อมูลไม่แตกกัน) ถ้าติดตั้งที่นี่ไม่สำเร็จ สคริปต์เปิดตัวเดิมคืนให้
# HydroPulse รันแบบเดิมทุกอย่าง (systemd, node 127.0.0.1:8787, ข้อมูล /var/lib/hydropulse, จำกัดหน่วยความจำ 300 MB)
#   + systemd-socket-proxyd ฟังที่ IP gateway ของเครือข่าย docker ให้ Caddy ในคอนเทนเนอร์เรียกถึงได้
#   (คำขอเข้า node มาจาก 127.0.0.1 เหมือนเดิม → การนับรหัสผิดรายคนยังทำงานถูก)
# ตัวแปรเลือกได้: OLD_IP (ค่าเริ่มต้น 146.190.97.206) · HP_HOST (ค่าเริ่มต้น hydropulse.<IP-เครื่องนี้>.sslip.io) · BOTS_DIR (/opt/bots/deploy)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

MODE="${1:-}"
OLD_IP="${OLD_IP:-146.190.97.206}"
BOTS_DIR="${BOTS_DIR:-/opt/bots/deploy}"
EXTRA_DIR=/opt/caddy-extra
SITE_FILE="$EXTRA_DIR/hydropulse.caddy"
REPO_URL="${HP_REPO_URL:-https://github.com/nutvicecity/HydroPulse.git}"
BRANCH="${HP_BRANCH:-main}"
APP=/opt/hydropulse/app
DATA=/var/lib/hydropulse
KEY=/root/.ssh/hp_move
STAGE=/root/hp-move-data
PORT=8787

say() { echo; echo "== $*"; }
die() { echo; echo "หยุด: $*"; exit 1; }

# ---------- ข้อมูลเครื่องบอท ----------
bots_info() {
  [ -f "$BOTS_DIR/docker-compose.yml" ] || die "ไม่พบ $BOTS_DIR/docker-compose.yml — ไม่ใช่เครื่องบอท (monney-bots)?"
  command -v docker >/dev/null || die "ไม่พบ docker"
  CADDY_ID="$(docker ps -q --filter label=com.docker.compose.service=caddy --filter "label=com.docker.compose.project.working_dir=$BOTS_DIR" | head -1)"
  [ -n "$CADDY_ID" ] || die "ไม่พบคอนเทนเนอร์ caddy ของบอทที่รันอยู่"
  read -r NET_NAME GW NET_ID < <(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{$v.Gateway}} {{$v.NetworkID}}{{"\n"}}{{end}}' "$CADDY_ID" | head -1)
  [ -n "${GW:-}" ] || die "หา gateway ของเครือข่าย docker ไม่เจอ"
  BRIDGE="$(docker network inspect -f '{{index .Options "com.docker.network.bridge.name"}}' "$NET_ID" 2>/dev/null || true)"
  [ -n "$BRIDGE" ] || BRIDGE="br-${NET_ID:0:12}"
  EXTRA_SRC="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/extra"}}{{.Source}}{{end}}{{end}}' "$CADDY_ID")"
  if [ "$EXTRA_SRC" = "$EXTRA_DIR" ] && docker exec "$CADDY_ID" grep -q '^import /etc/caddy/extra/' /etc/caddy/Caddyfile 2>/dev/null; then EXTRA_OK=1; else EXTRA_OK=""; fi
  SELLER_DOMAIN=""; REALESTATE_DOMAIN=""
  [ -f "$BOTS_DIR/.env" ] && eval "$(grep -E '^(SELLER|REALESTATE)_DOMAIN=' "$BOTS_DIR/.env")"
  MYIP="$(curl -fsS --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address || true)"
  [ -n "$MYIP" ] || die "อ่าน IP ของเครื่องนี้ไม่ได้"
  HP_HOST="${HP_HOST:-hydropulse.$(echo "$MYIP" | tr . -).sslip.io}"
}

code_of() { local c; c="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$1/health" || true)"; echo "${c:-000}"; }
bots_status() { echo "$(code_of "$SELLER_DOMAIN") $(code_of "$REALESTATE_DOMAIN")"; }
caddy_reload() {
  docker exec "$CADDY_ID" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
    && docker exec "$CADDY_ID" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
}

# ---------- check ----------
if [ "$MODE" = check ]; then
  bots_info
  say "เครื่องนี้"
  echo "IP: $MYIP"
  echo "บอทขายของ:  https://$SELLER_DOMAIN/health  (ตอบ $(code_of "$SELLER_DOMAIN"))"
  echo "บอทอสังหา:  https://$REALESTATE_DOMAIN/health  (ตอบ $(code_of "$REALESTATE_DOMAIN"))"
  echo "HydroPulse จะอยู่ที่: https://$HP_HOST/"
  if [ -n "$EXTRA_OK" ]; then echo "Caddy ของบอท: พร้อมรับเว็บเพิ่มจาก $EXTRA_DIR"
  else echo "Caddy ของบอท: ยังไม่พร้อม — ต้อง merge สาขา claude/caddy-extra-sites ใน Monney-Project แล้วรอ Deploy bots เสร็จก่อน install"; fi
  echo "เครือข่าย docker: $NET_NAME  gateway $GW  bridge $BRIDGE"
  free -m | awk 'NR<=3'
  avail="$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)"
  [ "$avail" -ge 350 ] && echo "แรมว่างจริง $avail MB: พอสำหรับ HydroPulse (ใช้ราว 100–200 MB)" || echo "แรมว่างจริง $avail MB: น้อยไป ควรถามก่อนย้าย"
  echo "swap: $(swapon --show --noheadings | awk '{print $1" "$3}' | tr '\n' ' ')"
  df -h / | awk 'NR==2 {print "ดิสก์ว่าง: "$4" จาก "$2}'
  if ss -ltn "( sport = :$PORT )" | grep LISTEN >/dev/null; then echo "พอร์ต $PORT: มีโปรแกรมใช้อยู่แล้ว"; ss -ltnp "( sport = :$PORT )"; else echo "พอร์ต $PORT: ว่าง"; fi
  echo "ufw: $(ufw status 2>/dev/null | head -1 || echo 'ไม่มี')"
  docker ps --format '{{.Names}}  {{.Status}}'

  say "กุญแจชั่วคราวสำหรับดึงข้อมูลจากเครื่องเดิม"
  mkdir -p /root/.ssh; chmod 700 /root/.ssh
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "hp-move-temp" -f "$KEY"
  echo "คัดลอกบรรทัดถัดไปทั้งบรรทัด ไปวางใน Web Console ของเครื่องเดิม food-order-app-2 ($OLD_IP) แล้วกด Enter:"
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
    curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep '"ok":true' >/dev/null && return 0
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

[ "$MODE" = install ] || { sed -n '2,8p' "$0"; exit 2; }

# ---------- install ----------
bots_info
[ -n "$EXTRA_OK" ] || die "Caddy ของบอทยังไม่อ่าน $EXTRA_DIR — merge สาขา claude/caddy-extra-sites ใน Monney-Project แล้วรอ Deploy bots เสร็จ (ยังไม่ได้แตะอะไร)"
BOTS_BEFORE="$(bots_status)"
echo "บอทก่อนเริ่ม (ขายของ อสังหา): $BOTS_BEFORE"
echo "HydroPulse จะอยู่ที่: https://$HP_HOST/"
[ -f "$KEY" ] || die "ยังไม่มีกุญแจชั่วคราว — รัน: bash $(readlink -f "$0") check ก่อน"
if ss -ltn "( sport = :$PORT )" | grep "127.0.0.1:$PORT" >/dev/null && ! systemctl is-active -q hydropulse; then die "พอร์ต $PORT ถูกโปรแกรมอื่นใช้อยู่"; fi

SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/root/.ssh/hp_move_known_hosts "root@$OLD_IP")
"${SSH[@]}" true || die "เข้าเครื่องเดิมไม่ได้ — วางบรรทัดจากขั้น check ในเครื่องเดิมแล้วหรือยัง (ต้องขึ้น KEY-OK)"

say "หยุด HydroPulse เครื่องเดิม $OLD_IP แล้วดึงข้อมูล"
"${SSH[@]}" "systemctl stop hydropulse"
OLD_STOPPED=1
# ถ้าขั้นไหนหลังจากนี้ล้ม ให้เปิด HydroPulse เครื่องเดิมคืน (กุญแจชั่วคราวยังอยู่)
restore_old() {
  [ -n "${OLD_STOPPED:-}" ] || return 0
  echo "ติดตั้งไม่สำเร็จ — เปิด HydroPulse เครื่องเดิมคืน"
  "${SSH[@]}" "systemctl start hydropulse" && echo "เครื่องเดิมกลับมาทำงานแล้ว (ข้อมูลยังอยู่ครบ)" || echo "เปิดเครื่องเดิมคืนไม่ได้ — ที่เครื่องเดิมรัน: systemctl start hydropulse"
}
trap 'restore_old' EXIT
rm -rf "$STAGE"; mkdir -p "$STAGE"
"${SSH[@]}" "tar czf - -C /var/lib hydropulse" | tar xzf - -C "$STAGE"
"${SSH[@]}" "cat /etc/hydropulse.env 2>/dev/null || true" > "$STAGE/hydropulse.env"
[ -d "$STAGE/hydropulse" ] || die "ไม่ได้ข้อมูลจากเครื่องเดิม"
echo "ได้ข้อมูล: $(du -sh "$STAGE/hydropulse" | cut -f1), $(find "$STAGE/hydropulse" -type f | wc -l) ไฟล์"
[ -s "$STAGE/hydropulse/users.json" ] && echo "มีบัญชีผู้ใช้เดิม (users.json)" || echo "ไม่มี users.json ในเครื่องเดิม"

say "swap"
if ! swapon --show | grep . >/dev/null; then
  fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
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
Description=HydroPulse entry for the bots' Caddy container ($GW:$PORT)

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
health_local || die "HydroPulse ไม่ขึ้น — ดู: journalctl -u hydropulse -n 50 --no-pager  (บอทยังไม่ถูกแตะ)"
curl -fsS "http://127.0.0.1:$PORT/api/health"; echo
if ufw status 2>/dev/null | grep "Status: active" >/dev/null; then
  ufw allow in on "$BRIDGE" to "$GW" port "$PORT" proto tcp >/dev/null && echo "ufw: อนุญาต $BRIDGE → $GW:$PORT"
fi

say "ต่อเข้า Caddy ของบอท"
mkdir -p "$EXTRA_DIR"
printf '# HydroPulse (เขียนโดย /opt/hydropulse/hp.sh)\n%s {\n\tencode zstd gzip\n\treverse_proxy %s:%s\n}\n' "$HP_HOST" "$GW" "$PORT" > "$SITE_FILE.new"
[ -f "$SITE_FILE" ] && cp -p "$SITE_FILE" "$SITE_FILE.before" || rm -f "$SITE_FILE.before"
mv "$SITE_FILE.new" "$SITE_FILE"
if caddy_reload; then
  echo "Caddy โหลดค่าใหม่แล้ว"
else
  if [ -f "$SITE_FILE.before" ]; then mv "$SITE_FILE.before" "$SITE_FILE"; else rm -f "$SITE_FILE"; fi
  caddy_reload >/dev/null 2>&1 || true
  die "Caddy ไม่รับค่าใหม่ — เอาไฟล์ HydroPulse ออกแล้ว บอทใช้ได้ตามเดิม"
fi

say "ตรวจทั้งหมด"
hp=""
for _ in $(seq 1 30); do   # รอใบรับรอง HTTPS ของชื่อใหม่ (ปกติไม่ถึง 1 นาที)
  if curl -fsS --max-time 8 "https://$HP_HOST/api/health" 2>/dev/null | grep '"ok":true' >/dev/null; then hp=1; break; fi
  sleep 4
done
BOTS_AFTER="$(bots_status)"
echo "บอท (ขายของ อสังหา): ก่อน $BOTS_BEFORE  หลัง $BOTS_AFTER   $([ "$BOTS_AFTER" = "$BOTS_BEFORE" ] && echo 'ปกติ' || echo 'ต่างจากก่อนเริ่ม!')"
echo "HydroPulse:  https://$HP_HOST/  $([ -n "$hp" ] && echo 'ใช้ได้' || echo 'ยังเปิดผ่าน HTTPS ไม่ได้ — ดู: docker logs --tail 30 '"$CADDY_ID")"
free -m | awk 'NR==2 {print "หน่วยความจำ: ใช้ "$3" MB จาก "$2" MB"}'

if [ -n "$hp" ]; then
  # ย้ายสำเร็จ: เครื่องเดิมไม่ต้องเปิดคืน และไม่ให้มันกลับมาเองตอนรีบูต
  OLD_STOPPED=""
  "${SSH[@]}" "systemctl disable -q hydropulse" 2>/dev/null && echo "เครื่องเดิม: HydroPulse หยุดถาวรแล้ว (ข้อมูลยังอยู่ จนกว่าจะทำลายเครื่อง)" || true
  rm -f "$KEY" "$KEY.pub" /root/.ssh/hp_move_known_hosts; rm -rf "$STAGE"
fi
echo
echo "ล็อกอินด้วยบัญชีเดิมได้เลย · ในแอปจดมิเตอร์/แอปมือถือ เปลี่ยนเซิร์ฟเวอร์เป็น https://$HP_HOST"
echo "อัปเดตภายหลัง: bash /opt/hydropulse/hp.sh update   (ห้ามรัน tools/droplet/setup.sh บนเครื่องนี้)"
[ -n "$hp" ] && [ "$BOTS_AFTER" = "$BOTS_BEFORE" ] && echo "RESULT: ALL-OK" || echo "RESULT: CHECK-NEEDED"
