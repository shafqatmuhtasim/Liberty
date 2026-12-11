#!/usr/bin/env bash
# Nightly backup: the database plus settings and notification keys, encrypted with age to a key that lives only on your PC.
# Keeps the newest 14 on the server; Liberty.exe downloads each one to the PC as well.
set -euo pipefail
set -a; . /etc/liberty/liberty.env; set +a

dir="${LIBERTY_BACKUP_DIR:-/home/liberty/backups}"
recipient=/etc/liberty/backup-recipient.txt
[ -s "$recipient" ] || { echo "no backup key at $recipient" >&2; exit 1; }

stamp="$(date +%Y-%m-%d)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

pg_dump --format=custom --file="$work/liberty.dump" "$DATABASE_URL"
# settings.json, plus push.json (notification keys and devices) beside it.
cp "$(dirname "$LIBERTY_SETTINGS_PATH")"/*.json "$work/" 2>/dev/null || true
tar -C "$work" -cf - . | age -R "$recipient" > "$dir/.liberty-$stamp.part"
mv "$dir/.liberty-$stamp.part" "$dir/liberty-$stamp.tar.age"

ls -1t "$dir"/liberty-*.tar.age | tail -n +15 | xargs -r rm -f
echo "backed up to $dir/liberty-$stamp.tar.age"
