#!/usr/bin/env bash
# TKT Water Smart System - DEPLOY จากมือถือ Android (Termux) หรือ Linux/macOS — ทำงานเหมือน tools/deploy.ps1 ทุกขั้น
#
#   bash tools/deploy.sh                 # deploy commit ล่าสุดของ branch ที่ checkout อยู่ (HEAD)
#   bash tools/deploy.sh <sha>           # deploy / ย้อนกลับไป commit ที่ระบุ
#   KEY_DIR=/path/to/dir bash tools/deploy.sh   # ใช้กุญแจที่เก็บไว้ที่อื่น (ค่าเริ่มต้น <repo>/deploy)
#
# 1. เซ็นป้าย deploy/<yyyyMMdd-HHmmss> บน commit ด้วยกุญแจ deploy (ถามรหัสผ่านของกุญแจ)
# 2. push ป้าย + ย้าย branch "production" ไปที่ commit นั้นในการ push ครั้งเดียว (atomic)
# 3. เซิร์ฟเวอร์เทศบาล (tools/server-update.ps1 ทุก 5 นาที) ติดตั้งเฉพาะเมื่อป้ายเซ็นตรงกับ D:\TKT\allowed_signers
#
# ต้องมีสิทธิ์ push GitHub ในเครื่องนี้ด้วย (gh auth login) — แยกจากกุญแจ deploy
# ไม่พิมพ์/ไม่เก็บกุญแจหรือรหัสผ่าน: เซ็นจากสำเนาชั่วคราว (อ่านได้เฉพาะผู้ใช้) แล้วลบทิ้งทันที
set -euo pipefail

COMMIT="${1:-HEAD}"
REMOTE="${REMOTE:-origin}"
BRANCH="${BRANCH:-production}"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
KEY_DIR="${KEY_DIR:-$REPO/deploy}"
KEY="$KEY_DIR/tkt_deploy_key"

die() { echo "ผิดพลาด: $*" >&2; exit 1; }
command -v git >/dev/null || die "ไม่มี git — ติดตั้ง: pkg install git"
command -v ssh-keygen >/dev/null || die "ไม่มี ssh-keygen — ติดตั้ง: pkg install openssh"
[ -f "$KEY" ] || die "ไม่พบกุญแจ $KEY (ดึงโค้ดล่าสุดก่อน หรือกำหนด KEY_DIR)"
[ -f "$KEY.pub" ] || die "ไม่พบ $KEY.pub ข้างกุญแจ"

cd "$REPO"
SHA="$(git rev-parse --verify "$COMMIT^{commit}" 2>/dev/null)" || die "ไม่รู้จัก commit $COMMIT"
if [ "$COMMIT" = "HEAD" ] && [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "หมายเหตุ: มีไฟล์ที่แก้แต่ยังไม่ commit — deploy เฉพาะ commit ล่าสุด ไม่รวมส่วนที่แก้ค้าง"
fi
echo "จะ deploy: $(git log --oneline -1 "$SHA")"

TMP="$(mktemp -d "${TMPDIR:-/tmp}/tkt-deploy.XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT
umask 077
tr -d '\r' < "$KEY" > "$TMP/key"        # กุญแจที่ checkout บน Windows อาจเป็น CRLF ซึ่ง OpenSSH ไม่รับ
chmod 600 "$TMP/key"

# ปฏิเสธกุญแจที่ไม่มีรหัสผ่าน (ถ้าเปิดได้ด้วยรหัสผ่านว่าง = ไม่ได้เข้ารหัส) — ไม่มีอะไรถูกพิมพ์ออกมา
if ssh-keygen -y -P "" -f "$TMP/key" >/dev/null 2>&1; then
  die "กุญแจ deploy ไม่มีรหัสผ่าน — ไม่ยอมใช้ (ใครอ่านไฟล์ได้ก็ deploy ได้) สร้างกุญแจใหม่ที่มีรหัสผ่าน (tools/deploy-key-create.ps1)"
fi
echo "tkt-deploy namespaces=\"git\" $(tr -d '\r\n' < "$KEY.pub")" > "$TMP/allowed_signers"

# ใช้ ssh-keygen ของเครื่องนี้ตรง ๆ (ไม่ใช้โปรแกรมเซ็นที่อาจตั้งไว้ใน git config ส่วนกลาง)
KEYGEN="$(command -v ssh-keygen)"
# ป้ายต้องมีชื่อผู้สร้าง — มือถือที่ยังไม่ได้ตั้ง git user.name/email ใช้ชื่อกลางแทน (ไม่ไปแก้ค่าตั้งของเครื่อง)
ID=()
git config user.name >/dev/null || ID+=(-c "user.name=TKT deploy")
git config user.email >/dev/null || ID+=(-c "user.email=deploy@thakhantho.com")
TAG="deploy/$(TZ=Asia/Bangkok date +%Y%m%d-%H%M%S)"
echo "รอจนขึ้นบรรทัด \"Enter passphrase\" ก่อน แล้วค่อยพิมพ์รหัสผ่านกุญแจ deploy (ตัวอักษรจะไม่แสดงบนจอ)"
git "${ID[@]}" -c gpg.format=ssh -c gpg.ssh.program="$KEYGEN" -c user.signingkey="$TMP/key" tag -s -m "deploy $SHA" "$TAG" "$SHA" \
  || die "เซ็นป้ายไม่สำเร็จ (รหัสผ่านผิด?) — ยังไม่มีอะไรถูก deploy"
if ! git -c gpg.format=ssh -c gpg.ssh.program="$KEYGEN" -c gpg.ssh.allowedSignersFile="$TMP/allowed_signers" verify-tag "$TAG" >/dev/null 2>&1; then
  git tag -d "$TAG" >/dev/null; die "รหัสผ่านผิด หรือลายเซ็นไม่ตรงกับกุญแจ — ไม่ได้ส่งอะไรขึ้นเซิร์ฟเวอร์ ลองใหม่อีกครั้ง"
fi

if ! git push --atomic "$REMOTE" "refs/tags/$TAG:refs/tags/$TAG" "+$SHA:refs/heads/$BRANCH"; then
  git tag -d "$TAG" >/dev/null; die "push ไม่สำเร็จ — ยังไม่มีอะไรถูก deploy (ตรวจ gh auth login / สัญญาณเน็ต)"
fi
echo
echo "สำเร็จ: ส่ง $TAG → $BRANCH แล้ว เซิร์ฟเวอร์เทศบาลจะติดตั้งเองภายใน ~5 นาที"
echo "ตรวจ: https://water.thakhantho.com/api/health  หรือ  https://www.thakhantho.com/water/api/health"
