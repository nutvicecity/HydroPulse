#!/bin/bash
# สำรองฐานข้อมูลอัตโนมัติ — รันใน service "backup" ของ docker-compose.yml
#
# - ทุกวันเวลา BACKUP_AT (ค่าเริ่มต้น 02:30 เวลาไทย) dump ฐาน tkt_water และ chirpstack
#   เป็นไฟล์ custom format (-Fc, บีบอัดในตัว) ลง /backups = โฟลเดอร์ server/backups บน PC
# - ตรวจไฟล์ด้วย pg_restore --list ก่อนเก็บ — ไฟล์เสียจะถูกลบ ไม่ทับของดี
# - ลบไฟล์เก่ากว่า BACKUP_KEEP_DAYS วัน (ค่าเริ่มต้น 30)
# - สำเร็จครบทุกฐาน → เขียนเวลาลง /backups/last-success (healthcheck ใช้ไฟล์นี้)
# - การคัดลอกออกนอกเครื่อง (TOR: ทุก 7 วัน) ทำฝั่ง Windows — ดู server/README.md
#
# สำรองทันที:  docker compose exec backup bash /scripts/pg-backup.sh now
set -uo pipefail

OUT=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
AT="${BACKUP_AT:-02:30}"
DATABASES=(tkt_water chirpstack)

log() { echo "$(date '+%F %T') $*"; }

run_backup() {
  local stamp ok=1 db file
  stamp=$(date +%Y%m%d-%H%M)
  for db in "${DATABASES[@]}"; do
    file="$OUT/${db}_${stamp}.dump"
    if pg_dump -h postgres -U postgres -Fc -f "$file.part" "$db" \
       && pg_restore --list "$file.part" > /dev/null; then
      mv "$file.part" "$file"
      log "OK    $db → $(basename "$file") ($(du -h "$file" | cut -f1))"
    else
      rm -f "$file.part"
      log "ERROR สำรอง $db ไม่สำเร็จ"
      ok=0
    fi
  done
  find "$OUT" -maxdepth 1 -name '*.dump' -mtime +"$KEEP_DAYS" -print -delete | sed 's/^/      ลบไฟล์เก่า: /'
  if [ "$ok" = 1 ]; then date -Iseconds > "$OUT/last-success"; fi
  [ "$ok" = 1 ]
}

if [ "${1:-}" = "now" ]; then
  run_backup
  exit $?
fi

mkdir -p "$OUT"
log "เริ่ม service สำรองข้อมูล: ทุกวัน $AT, เก็บ $KEEP_DAYS วัน"

# เครื่องเพิ่งเปิด/ไฟดับข้ามรอบ → ถ้ายังไม่มีไฟล์สำรองภายใน 24 ชม. ให้สำรองทันที
if [ -z "$(find "$OUT/last-success" -mmin -1440 2>/dev/null)" ]; then
  sleep 30   # รอ postgres พร้อมหลัง docker เพิ่งขึ้น
  run_backup
fi

while true; do
  now=$(date +%s)
  next=$(date -d "today $AT" +%s)
  [ "$next" -le "$now" ] && next=$(date -d "tomorrow $AT" +%s)
  sleep $((next - now))
  run_backup
done
