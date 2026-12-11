#!/usr/bin/env bash
# One-time (and safe to re-run) setup for a Liberty server on Ubuntu 24.04.
# Expects Node 24, PostgreSQL 18, Tailscale and age to be installed already. Run as root.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE=/etc/liberty/liberty.env

id liberty >/dev/null 2>&1 || useradd -m -s /bin/bash liberty
install -d -o liberty -g liberty -m 700 /home/liberty/data /home/liberty/backups /home/liberty/app

COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack enable

if [ ! -f "$ENV_FILE" ]; then
  password="$(openssl rand -hex 24)"
  sudo -u postgres psql -qtc "SELECT 1 FROM pg_roles WHERE rolname = 'liberty'" | grep -q 1 \
    || sudo -u postgres psql -qc "CREATE ROLE liberty LOGIN PASSWORD '$password'"
  sudo -u postgres psql -qc "ALTER ROLE liberty PASSWORD '$password'"
  sudo -u postgres psql -qtc "SELECT 1 FROM pg_database WHERE datname = 'liberty'" | grep -q 1 \
    || sudo -u postgres createdb -O liberty liberty
  install -d -m 750 -o root -g liberty /etc/liberty
  umask 027
  cat > "$ENV_FILE" <<EOF
DATABASE_URL=postgres://liberty:$password@127.0.0.1:5432/liberty
HOST=127.0.0.1
PORT=4180
LIBERTY_SETTINGS_PATH=/home/liberty/data/settings.json
LIBERTY_WEB_DIST=/home/liberty/app/current/apps/web/dist
LIBERTY_AGY_BIN=/home/liberty/.local/bin/agy
LIBERTY_MIRROR_POLL_MS=300000
COREPACK_ENABLE_DOWNLOAD_PROMPT=0
EOF
  chown root:liberty "$ENV_FILE"
  chmod 640 "$ENV_FILE"
fi

# Migrations create liber_ro, the read-only role behind Liber's sql tool.
sudo -u postgres psql -qc "ALTER ROLE liberty CREATEROLE"
# liber_ro logs in without a password, read-only, from this machine only (Postgres listens on localhost).
HBA="$(sudo -u postgres psql -qtAc 'SHOW hba_file')"
if ! grep -q "liber_ro" "$HBA"; then
  sed -i "0,/^host/s//host    liberty         liber_ro        127.0.0.1\/32            trust\n&/" "$HBA"
  systemctl reload postgresql
fi

# Settings added after the first provision.
grep -q '^LIBERTY_BACKUP_DIR=' "$ENV_FILE" || echo 'LIBERTY_BACKUP_DIR=/home/liberty/backups' >> "$ENV_FILE"

install -m 644 "$HERE/liberty.service" /etc/systemd/system/liberty.service
install -m 644 "$HERE/liberty-backup.service" /etc/systemd/system/liberty-backup.service
install -m 644 "$HERE/liberty-backup.timer" /etc/systemd/system/liberty-backup.timer
systemctl daemon-reload
systemctl enable liberty >/dev/null
# Backups need the public half of your backup key in /etc/liberty/backup-recipient.txt.
if [ -s /etc/liberty/backup-recipient.txt ]; then systemctl enable --now liberty-backup.timer >/dev/null; fi
echo "provisioned"
