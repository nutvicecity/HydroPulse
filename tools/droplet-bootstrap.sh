#!/usr/bin/env bash
# TKT Water Smart System - one-time setup of a fresh Ubuntu 24.04 cloud server (cloud server) for the TEST system.
# Run as root. tools/deploy-droplet.ps1 -Bootstrap runs it for you over SSH:   TKT_HOST=<name> bash -s < droplet-bootstrap.sh
# Safe to run again (idempotent). ASCII only on purpose (it is piped through Windows PowerShell).
#
# What it sets up
#   - 1 GB swap (a 512 MB droplet runs out of memory during apt/node without it)
#   - Node.js 22 LTS from nodejs.org (checksum verified), user "tkt" with no shell/login
#   - systemd service "tkt": the TKT server on 127.0.0.1:8787 as user tkt, data in /var/lib/tkt, restarts itself if it dies
#   - Caddy reverse proxy with automatic HTTPS (Let's Encrypt) for <ip-with-dashes>.sslip.io (no domain purchase needed)
#   - firewall (ufw): only SSH, 80, 443 open - SSH password login switched off (keys only)
# The app itself is uploaded afterwards by tools/deploy-droplet.ps1.
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

HOST="${1:-${TKT_HOST:-}}"
if [ -z "$HOST" ]; then
  IP="$(curl -fsS --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address 2>/dev/null || true)"
  [ -n "$IP" ] || IP="$(curl -4fsS --max-time 8 https://ifconfig.me 2>/dev/null || true)"
  [ -n "$IP" ] || { echo "cannot find the public IP - pass the host name as the first argument"; exit 1; }
  HOST="${IP//./-}.sslip.io"
fi
echo "== host name for HTTPS: $HOST"

echo "== swap"
if ! swapon --show | grep -q .; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-tkt.conf
sysctl -q -p /etc/sysctl.d/99-tkt.conf || true

echo "== packages"
apt-get update -y -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl ufw caddy xz-utils

echo "== node"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  base="https://nodejs.org/dist/latest-v22.x"
  tmp="$(mktemp -d)"
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  file="$(grep -o 'node-v[0-9.]*-linux-x64\.tar\.xz' "$tmp/SHASUMS256.txt" | head -1)"
  [ -n "$file" ] || { echo "node download not found"; exit 1; }
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" SHASUMS256.txt | sha256sum -c -)
  mkdir -p /opt/node
  tar -xJf "$tmp/$file" -C /opt/node
  ln -sfn "/opt/node/${file%.tar.xz}/bin/node" /usr/local/bin/node
  rm -rf "$tmp"
fi
node -v

echo "== user and folders"
id tkt >/dev/null 2>&1 || useradd --system --home-dir /var/lib/tkt --shell /usr/sbin/nologin tkt
mkdir -p /opt/tkt /var/lib/tkt
chown tkt:tkt /var/lib/tkt
chmod 750 /var/lib/tkt

echo "== systemd service"
cat > /etc/systemd/system/tkt.service <<'UNIT'
[Unit]
Description=TKT Water Smart System (test server)
After=network.target

[Service]
User=tkt
Group=tkt
WorkingDirectory=/opt/tkt/app
Environment=TKT_DATA_DIR=/var/lib/tkt
EnvironmentFile=-/etc/tkt.env
ExecStart=/usr/local/bin/node tools/local-server.mjs --behind-proxy
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/tkt
MemoryMax=300M

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable tkt >/dev/null 2>&1

echo "== caddy (automatic HTTPS)"
cat > /etc/caddy/Caddyfile <<CADDY
$HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8787
}
CADDY
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy

echo "== firewall"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

echo "== ssh: keys only"
# 00- so it is read before cloud-init's drop-in (the first value wins in sshd_config)
cat > /etc/ssh/sshd_config.d/00-tkt-hardening.conf <<'SSHD'
PasswordAuthentication no
PermitRootLogin prohibit-password
SSHD
sshd -t
systemctl reload ssh

echo
echo "BOOTSTRAP DONE  ->  https://$HOST/  (the app is uploaded next by deploy-droplet.ps1)"
