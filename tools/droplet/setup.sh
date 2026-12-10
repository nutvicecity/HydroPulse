#!/usr/bin/env bash
# HydroPulse - ติดตั้ง/อัปเดตเซิร์ฟเวอร์ทดสอบบน Ubuntu 24.04 (เช่น DigitalOcean Droplet) รันด้วย root
#
#   ครั้งแรกและทุกครั้งที่อยากอัปเดต (วางในหน้า Web Console ของ droplet):
#     curl -fsSL https://raw.githubusercontent.com/nutvicecity/hydropulse/<branch>/tools/droplet/setup.sh | HP_BRANCH=<branch> bash
#
# ทำอะไรบ้าง (รันซ้ำได้ ไม่ทำลายข้อมูลเดิม)
#   - เพิ่ม swap 1 GB (droplet 512 MB หน่วยความจำไม่พอตอนติดตั้ง) · ติดตั้ง Node.js 22 (ตรวจ checksum), git, Caddy, ufw
#   - ดึงโค้ดจาก GitHub (repo สาธารณะ) ที่ /opt/hydropulse/app แล้วสร้างทะเบียนผู้ใช้น้ำ "ตัวอย่าง" 20 ราย (ข้อมูลปลอม ไม่ใช่ข้อมูลจริง)
#   - สร้างแอปผู้ใช้น้ำ (dist/user) · ตั้ง service "hydropulse" (ข้อมูลที่ /var/lib/hydropulse) เริ่มเองเมื่อเครื่องรีบูต
#   - Caddy ทำ HTTPS ให้อัตโนมัติที่ https://<ip-ใช้ขีด>.sslip.io (ไม่ต้องซื้อโดเมน) · ไฟร์วอลล์เปิดเฉพาะ 22, 80, 443
#   - ถ้ายังไม่มีบัญชีผู้ดูแล สร้างบัญชี "admin" พร้อมรหัสผ่านสุ่ม แสดงครั้งเดียวท้ายสคริปต์
# ไม่แตะการตั้งค่า SSH และไม่ส่งข้อมูลจริงใดๆ ขึ้นเครื่อง
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "ต้องรันด้วย root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

REPO="${HP_REPO:-https://github.com/nutvicecity/hydropulse.git}"
BRANCH="${HP_BRANCH:-main}"
APP=/opt/hydropulse/app
DATA=/var/lib/hydropulse

IP="$(curl -fsS --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null || true)"
[ -n "$IP" ] || IP="$(curl -4fsS --max-time 8 https://ifconfig.me 2>/dev/null || true)"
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
apt-get install -y -qq --no-install-recommends ca-certificates curl git ufw caddy xz-utils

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

echo "== โค้ดจาก GitHub"
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch --depth 1 origin "$BRANCH"
  git -C "$APP" checkout -q -B "$BRANCH" FETCH_HEAD
else
  rm -rf "$APP"; git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP"
fi
echo "version: $(git -C "$APP" log -1 --format='%h %s')"

echo "== ทะเบียนตัวอย่าง + แอปผู้ใช้น้ำ"
cd "$APP"
node tools/make-sample-customers.mjs >/dev/null
[ -s web/js/customers.js ] || { echo "สร้างทะเบียนตัวอย่างไม่สำเร็จ"; exit 1; }
node tools/build-app.mjs user --no-config >/dev/null
chown -R root:root "$APP"; chmod -R a+rX,go-w "$APP"

echo "== systemd"
cat > /etc/systemd/system/hydropulse.service <<'UNIT'
[Unit]
Description=HydroPulse (test server)
After=network.target

[Service]
User=hydropulse
Group=hydropulse
WorkingDirectory=/opt/hydropulse/app
Environment=TKT_DATA_DIR=/var/lib/hydropulse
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
  if curl -fsS --max-time 3 http://127.0.0.1:8787/api/auth/status >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || { echo "เซิร์ฟเวอร์ไม่ขึ้น — ดู: journalctl -u hydropulse -n 50 --no-pager"; exit 1; }

PW=""
if curl -fsS http://127.0.0.1:8787/api/auth/status | grep -q '"needsSetup":true'; then
  PW="$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 16)-Hp9!"
  curl -fsS -X POST http://127.0.0.1:8787/api/auth/setup -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:8787' \
    -d "{\"username\":\"admin\",\"displayName\":\"ผู้ดูแลระบบ\",\"password\":\"$PW\"}" >/dev/null \
    || { echo "สร้างบัญชีผู้ดูแลไม่สำเร็จ"; PW=""; }
fi

echo
echo "เสร็จแล้ว  ->  https://$HOST/"
echo "  แอปเจ้าหน้าที่  https://$HOST/?app=staff    ระบบจัดเก็บ  https://$HOST/collect.html    จดมิเตอร์  https://$HOST/meter/"
if [ -n "$PW" ]; then
  echo
  echo "  บัญชีผู้ดูแลที่สร้างให้: admin / $PW"
  echo "  (แสดงครั้งเดียว — จดไว้ แล้วเปลี่ยนรหัสในหน้าแอดมิน)"
fi
echo "  ดู log: journalctl -u hydropulse -n 50 --no-pager     อัปเดต: รันคำสั่งเดิมซ้ำ     ลบทิ้ง: Destroy droplet ใน DigitalOcean"
