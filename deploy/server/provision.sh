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
grep -q '^PLAYWRIGHT_BROWSERS_PATH=' "$ENV_FILE" || echo 'PLAYWRIGHT_BROWSERS_PATH=/home/liberty/.cache/ms-playwright' >> "$ENV_FILE"

if [ "${LIBERTY_SKIP_BROWSER:-0}" != "1" ]; then
  install -d -o liberty -g liberty -m 755 /home/liberty/.cache/ms-playwright
  if ! dpkg -s libgbm1 >/dev/null 2>&1 || ! dpkg -s libnss3 >/dev/null 2>&1; then
    apt-get update -qq
    apt-get install -y -qq libnspr4 libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2t64 || true
  fi
fi

if [ "${LIBERTY_SKIP_SEARXNG:-0}" != "1" ]; then
  grep -q '^LIBERTY_SEARXNG_URL=' "$ENV_FILE" || echo 'LIBERTY_SEARXNG_URL=http://127.0.0.1:8888' >> "$ENV_FILE"
  if [ ! -x /home/liberty/searxng/venv/bin/waitress-serve ] || ! su -s /bin/bash liberty -c '/home/liberty/searxng/venv/bin/python -c "import searx.webapp"' >/dev/null 2>&1; then
    apt-get update -qq
    apt-get install -y -qq python3-venv python3-dev build-essential libxslt1-dev libxml2-dev zlib1g-dev libffi-dev git
    install -d -o liberty -g liberty -m 755 /home/liberty/searxng
    if [ ! -d /home/liberty/searxng/src/.git ]; then
      su -s /bin/bash liberty -c 'git clone --depth 1 https://github.com/searxng/searxng.git /home/liberty/searxng/src'
    fi
    if [ ! -x /home/liberty/searxng/venv/bin/python ]; then
      su -s /bin/bash liberty -c 'python3 -m venv /home/liberty/searxng/venv'
    fi
    su -s /bin/bash liberty -c '/home/liberty/searxng/venv/bin/pip install -q --upgrade pip setuptools wheel'
    su -s /bin/bash liberty -c '/home/liberty/searxng/venv/bin/pip install -q --upgrade -r /home/liberty/searxng/src/requirements.txt waitress'
    su -s /bin/bash liberty -c '/home/liberty/searxng/venv/bin/pip install -q --no-build-isolation --no-deps -e /home/liberty/searxng/src'
  fi
  if [ ! -f /etc/liberty/searxng-settings.yml ]; then
    SEARXNG_SECRET=$(openssl rand -hex 32)
    install -d -o root -g liberty -m 750 /etc/liberty
    sed "s/__SEARXNG_SECRET__/${SEARXNG_SECRET}/" "$HERE/searxng-settings.yml" > /etc/liberty/searxng-settings.yml
    chown root:liberty /etc/liberty/searxng-settings.yml
    chmod 640 /etc/liberty/searxng-settings.yml
  fi
  install -m 644 "$HERE/searxng.service" /etc/systemd/system/searxng.service
fi

install -m 644 "$HERE/liberty.service" /etc/systemd/system/liberty.service
install -m 644 "$HERE/liberty-backup.service" /etc/systemd/system/liberty-backup.service
install -m 644 "$HERE/liberty-backup.timer" /etc/systemd/system/liberty-backup.timer
systemctl daemon-reload
systemctl enable liberty >/dev/null
if [ "${LIBERTY_SKIP_SEARXNG:-0}" != "1" ]; then
  systemctl enable --now searxng >/dev/null
fi
# Backups need the public half of your backup key in /etc/liberty/backup-recipient.txt.
if [ -s /etc/liberty/backup-recipient.txt ]; then systemctl enable --now liberty-backup.timer >/dev/null; fi
echo "provisioned"
