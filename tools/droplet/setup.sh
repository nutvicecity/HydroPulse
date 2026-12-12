#!/usr/bin/env bash
# HydroPulse (เครื่องทดสอบบน DigitalOcean — ไม่ใช่ TKT Water Smart System ที่นาตาล) — ติดตั้ง/อัปเดตบน Ubuntu 24.04 รันด้วย root ใน Web Console
#
#   ครั้งแรกและทุกครั้งที่อยากอัปเดต:
#     bash <(curl -fsSL https://raw.githubusercontent.com/nutvicecity/HydroPulse/main/tools/droplet/setup.sh)   # ใช้ไม่ได้ถ้า repo เป็น private → ดูวิธีใน README.md
#     หรือหลังโคลนแล้ว:  bash /opt/hydropulse/app/tools/droplet/setup.sh
#
# repo เป็น private: สคริปต์สร้างกุญแจ Deploy key (อ่านอย่างเดียว) ที่ /root/.ssh/hydropulse_deploy แล้วแสดงกุญแจสาธารณะให้ไปเพิ่มที่
#   GitHub > nutvicecity/HydroPulse > Settings > Deploy keys > Add (ไม่ติ๊ก Write) แล้วรันคำสั่งเดิมซ้ำ
#
# ทำอะไร (รันซ้ำได้ ไม่ทำลายข้อมูลเดิม): swap 1 GB · Node.js 22 (ตรวจ checksum) · git/Caddy/ufw · ดึงโค้ด · สร้างข้อมูลตัวอย่าง (120 ราย 6 หมู่บ้าน + พิกัดมิเตอร์ + เส้นท่อ)
#   · service "hydropulse" (ข้อมูล /var/lib/hydropulse) · HTTPS อัตโนมัติ https://<ip-ใช้ขีด>.sslip.io · ไฟร์วอลล์ 22/80/443
#   ตั้ง TKT_ENV=test → ทุกหน้ามีแถบแดง "เซิร์ฟเวอร์ทดสอบ" · ล็อกอินด้วยบัญชีของเครื่องนี้เอง (ไม่ผูกกับระบบของเทศบาล)
# HP_RESEED=1 = สร้างพิกัดมิเตอร์/เส้นท่อตัวอย่างใหม่ทับของเดิม · ไม่แตะการตั้งค่า SSH
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

REPO="${HP_REPO:-git@github.com:nutvicecity/HydroPulse.git}"
BRANCH="${HP_BRANCH:-main}"
APP=/opt/hydropulse/app
DATA=/var/lib/hydropulse
KEY=/root/.ssh/hydropulse_deploy

# กันผิดเครื่อง: ต้องเป็นเครื่อง DigitalOcean ของ HydroPulse เท่านั้น (ไม่ใช่เครื่องนาตาล/เครื่องพัฒนา)
if ! curl -fsS --max-time 3 http://169.254.169.254/metadata/v1/id >/dev/null 2>&1; then echo "ไม่ใช่ DigitalOcean droplet — หยุด (สคริปต์นี้ใช้กับ HydroPulse บน DigitalOcean เท่านั้น)"; exit 1; fi
echo ">>> เป้าหมาย: HydroPulse บน DigitalOcean (เครื่องทดสอบ)  ห้ามใช้กับ TKT Water Smart System ที่นาตาล"

IP="$(curl -fsS --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null || true)"
HOST="${HP_HOST:-}"
if [ -z "$HOST" ]; then [ -n "$IP" ] || { echo "หา IP สาธารณะไม่เจอ — ตั้ง HP_HOST=<ชื่อโฮสต์>"; exit 1; }; HOST="${IP//./-}.sslip.io"; fi
echo "== host: $HOST  branch: $BRANCH"

echo "== swap"
if ! swapon --show | grep -q .; then
  fallocate -l 1G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-hydropulse.conf; sysctl -q -p /etc/sysctl.d/99-hydropulse.conf || true

echo "== packages"
apt-get update -y -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl git openssh-client ufw caddy xz-utils

echo "== node"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  base="https://nodejs.org/dist/latest-v22.x"; tmp="$(mktemp -d)"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(grep -o 'node-v[0-9.]*-linux-x64\.tar\.xz' "$tmp/SHASUMS256.txt" | head -1)"
  [ -n "$file" ] || { echo "ไม่พบไฟล์ node"; exit 1; }
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c -)
  mkdir -p /opt/node; tar -xJf "$tmp/$file" -C /opt/node
  ln -sfn "/opt/node/${file%.tar.xz}/bin/node" /usr/local/bin/node; rm -rf "$tmp"
fi
node -v

echo "== user และโฟลเดอร์"
id hydropulse >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin hydropulse
mkdir -p /opt/hydropulse "$DATA"; chown hydropulse:hydropulse "$DATA"; chmod 750 "$DATA"

echo "== โค้ดจาก GitHub (private repo ผ่าน Deploy key)"
mkdir -p /root/.ssh; chmod 700 /root/.ssh
if [ ! -f "$KEY" ]; then ssh-keygen -t ed25519 -N "" -C "hydropulse-droplet" -f "$KEY" >/dev/null; fi
export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/root/.ssh/known_hosts"
fetch_ok=1
if [ -d "$APP/.git" ]; then
  git -C "$APP" remote set-url origin "$REPO"
  git -C "$APP" fetch --depth 1 origin "$BRANCH" && git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD || fetch_ok=0
else
  rm -rf "$APP"; git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP" || fetch_ok=0
fi
if [ "$fetch_ok" != 1 ]; then
  echo
  echo "ดึงโค้ดจาก GitHub ไม่ได้ (repo เป็น private) — เพิ่มกุญแจนี้เป็น Deploy key แบบอ่านอย่างเดียว:"
  echo "  GitHub > nutvicecity/HydroPulse > Settings > Deploy keys > Add deploy key (อย่าติ๊ก Allow write access)"
  echo
  cat "$KEY.pub"
  echo
  echo "เพิ่มแล้วรันสคริปต์นี้ซ้ำอีกครั้ง"
  exit 1
fi
echo "version: $(git -C "$APP" log -1 --format='%h %s')"

echo "== ข้อมูลตัวอย่าง + แอปผู้ใช้น้ำ"
cd "$APP"
node tools/droplet/sample-data.mjs "$APP" "$DATA" ${HP_RESEED:+--reseed}
[ -s web/js/customers.js ] || { echo "สร้างทะเบียนตัวอย่างไม่สำเร็จ"; exit 1; }
node tools/build-app.mjs user --no-config >/dev/null
chown hydropulse:hydropulse "$DATA"/*.json 2>/dev/null || true
chown -R root:root "$APP"; chmod -R a+rX,go-w "$APP"

echo "== systemd"
echo "TKT_DOWNLOAD_BASE=https://$HOST" > /etc/hydropulse.env; chmod 640 /etc/hydropulse.env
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
systemctl daemon-reload
systemctl enable hydropulse >/dev/null 2>&1
systemctl restart hydropulse

echo "== caddy (HTTPS อัตโนมัติ)"
cat > /etc/caddy/Caddyfile <<CADDY
$HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8787
}
CADDY
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy

echo "== ไฟร์วอลล์"
ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "== ตรวจว่าเซิร์ฟเวอร์ขึ้น"
ok=""
for i in $(seq 1 25); do
  if curl -fsS --max-time 3 http://127.0.0.1:8787/api/health 2>/dev/null | grep -q '"env":"test"'; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || { echo "เซิร์ฟเวอร์ไม่ขึ้น หรือไม่ได้รายงาน env=test — ดู: journalctl -u hydropulse -n 50 --no-pager"; exit 1; }

PW=""
if curl -fsS http://127.0.0.1:8787/api/auth/status | grep -q '"needsSetup":true'; then
  PW="$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)-Hp9!"
  curl -fsS -X POST http://127.0.0.1:8787/api/auth/setup -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:8787' \
    -d "{\"username\":\"admin\",\"displayName\":\"ผู้ดูแลระบบ\",\"password\":\"$PW\"}" >/dev/null \
    || { echo "สร้างบัญชีผู้ดูแลไม่สำเร็จ"; PW=""; }
fi

echo
echo "เสร็จแล้ว (HydroPulse บน DigitalOcean)  ->  https://$HOST/"
echo "  ระบบจัดเก็บ  https://$HOST/collect.html    จดมิเตอร์  https://$HOST/meter/    มอนิเตอร์  https://$HOST/wsp.html    ปล่อยแอป  https://$HOST/publish-app.html"
if [ -n "$PW" ]; then
  echo
  echo "  บัญชีผู้ดูแลที่สร้างให้: admin / $PW"
  echo "  (แสดงครั้งเดียว — จดไว้ แล้วเปลี่ยนรหัสในหน้าแอดมิน)"
fi
echo "  ดู log: journalctl -u hydropulse -n 50 --no-pager     อัปเดต: รันสคริปต์นี้ซ้ำ"
