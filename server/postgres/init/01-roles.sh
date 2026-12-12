#!/bin/bash
# รันครั้งเดียวตอนสร้างฐานข้อมูลครั้งแรก (volume postgres-data ยังว่าง)
# - ฐานข้อมูล chirpstack: ของ ChirpStack ใช้ภายใน
# - role nodered: Node-RED ใช้เขียนข้อมูลเซ็นเซอร์ลง tkt_water (สิทธิ์ให้ใน 02-schema.sql)
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v chirpstack_pw="$CHIRPSTACK_DB_PASSWORD" \
  -v nodered_pw="$NODERED_DB_PASSWORD" <<'EOSQL'
CREATE ROLE chirpstack WITH LOGIN PASSWORD :'chirpstack_pw';
CREATE DATABASE chirpstack WITH OWNER chirpstack;
CREATE ROLE nodered WITH LOGIN PASSWORD :'nodered_pw';
\c chirpstack
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS hstore;
EOSQL
