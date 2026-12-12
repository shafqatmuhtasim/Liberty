#!/usr/bin/env bash
# One-time (and safe to re-run) setup of the isolated script runtime on the Liberty server, Ubuntu 24.04. Run as root,
# after deploy/server/provision.sh. It installs and checks the pieces the sandbox needs and leaves the feature OFF:
# turning it on is a separate step (verify.sh enable) that only works after the self-test has passed on this host.
#
#   provision.sh [--browser-archive FILE --browser-sha256 HEX]
#
# The browser is optional and only for page rendering. It is never downloaded here: give an archive you fetched and
# checked yourself, with its SHA-256, and it is unpacked read-only under /opt/liberty-browser.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE=/etc/liberty/liberty.env
ROOT_DIR=/home/liberty/workspace
BROWSER_DIR=/opt/liberty-browser
NODE_BIN=/usr/bin/node
MIN_BWRAP="0.8.0"

die() { echo "workspace provision: $*" >&2; exit 1; }

browser_archive=""
browser_sha=""
while [ $# -gt 0 ]; do
  case "$1" in
    --browser-archive) browser_archive="${2:?--browser-archive needs a file}"; shift 2 ;;
    --browser-sha256) browser_sha="${2:?--browser-sha256 needs a hash}"; shift 2 ;;
    *) die "unknown option $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "run as root"
[ "$(uname -s)" = "Linux" ] || die "the sandbox needs Linux"
id liberty >/dev/null 2>&1 || die "the liberty user does not exist; run deploy/server/provision.sh first"
[ -f "$ENV_FILE" ] || die "$ENV_FILE is missing; run deploy/server/provision.sh first"

version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]; }

# 1. The two tools the launcher uses, at the fixed paths the server looks in. No PATH search at run time.
apt-get install -y --no-install-recommends bubblewrap util-linux >/dev/null
[ -x /usr/bin/bwrap ] || die "/usr/bin/bwrap is missing after install"
[ -x /usr/bin/prlimit ] || die "/usr/bin/prlimit is missing after install"
bwrap_version="$(/usr/bin/bwrap --version | grep -Eo '[0-9]+\.[0-9]+(\.[0-9]+)?' | head -n 1)"
version_ge "${bwrap_version:-0}" "$MIN_BWRAP" || die "bubblewrap $MIN_BWRAP or newer is required (found ${bwrap_version:-none})"

# 2. Node 24+ for the permission model, as one file the sandbox can bind read-only.
[ -x "$NODE_BIN" ] || die "$NODE_BIN is missing; install Node 24"
node_major="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 24 ] || die "Node 24 or newer is required (found $node_major)"

# 3. Ubuntu 24.04 blocks unprivileged user namespaces unless a profile allows them. This one allows bwrap only.
if [ -d /etc/apparmor.d ] && command -v apparmor_parser >/dev/null 2>&1; then
  install -m 644 "$HERE/bwrap-liberty.apparmor" /etc/apparmor.d/bwrap-liberty
  apparmor_parser -r /etc/apparmor.d/bwrap-liberty
fi

# 4. The staging area: owned by the service user, away from the app, the data directory and the backups. Disposable.
install -d -o liberty -g liberty -m 700 "$ROOT_DIR"

# 5. Resource ceilings on the whole service, so a runaway run cannot starve Postgres or the API.
install -d -m 755 /etc/systemd/system/liberty.service.d
install -m 644 "$HERE/liberty-workspace.conf" /etc/systemd/system/liberty.service.d/workspace.conf

# 6. Settings, added once. LIBERTY_WORKSPACE is never written here: only verify.sh enable switches it on.
add_setting() { grep -q "^$1=" "$ENV_FILE" || echo "$1=$2" >> "$ENV_FILE"; }
add_setting LIBERTY_WORKSPACE_ROOT "$ROOT_DIR"
add_setting LIBERTY_WORKSPACE_NODE "$NODE_BIN"

# 7. Optional browser: a verified archive, unpacked as root, read-only to everyone else.
if [ -n "$browser_archive" ]; then
  [ -n "$browser_sha" ] || die "--browser-archive needs --browser-sha256"
  [ -f "$browser_archive" ] || die "no such archive: $browser_archive"
  echo "$browser_sha  $browser_archive" | sha256sum --check --status || die "browser archive checksum does not match"
  if tar -tf "$browser_archive" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then die "browser archive has unsafe paths"; fi
  rm -rf "$BROWSER_DIR.new"
  install -d -m 755 "$BROWSER_DIR.new"
  tar -xf "$browser_archive" -C "$BROWSER_DIR.new" --no-same-owner --strip-components=1
  chown -R root:root "$BROWSER_DIR.new"
  chmod -R go-w "$BROWSER_DIR.new"
  rm -rf "$BROWSER_DIR"
  mv "$BROWSER_DIR.new" "$BROWSER_DIR"
  browser_bin="$(find "$BROWSER_DIR" -maxdepth 2 -type f \( -name chrome -o -name chrome-headless-shell \) | head -n 1)"
  [ -n "$browser_bin" ] || die "no chrome or chrome-headless-shell found in the archive"
  add_setting LIBERTY_WORKSPACE_BROWSER "$browser_bin"
fi

# 8. The sandbox must start for the service user. This only starts bwrap around the harmless `true`.
if ! runuser -u liberty -- /usr/bin/bwrap --unshare-user --unshare-net --ro-bind /usr /usr --ro-bind-try /lib /lib --ro-bind-try /lib64 /lib64 /usr/bin/true; then
  die "the liberty user cannot start a sandbox; check user namespaces (user.max_user_namespaces) and AppArmor"
fi

systemctl daemon-reload
echo "workspace runtime provisioned; the feature is still off. Next: $HERE/verify.sh check"
