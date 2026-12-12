#!/usr/bin/env bash
# Checks, tests and switches the isolated script runtime. Run as root on the Liberty server.
#
#   verify.sh check     read-only: reports what the host can do. Starts nothing but `--version` calls.
#   verify.sh selftest  runs hostile programs inside the sandbox and records the verdict. DISPOSABLE HOSTS ONLY: it
#                       allocates up to twice the memory limit and spins the CPU. Needs LIBERTY_WORKSPACE_DISPOSABLE=1.
#   verify.sh enable    selftest again, and only if every probe passes, sets LIBERTY_WORKSPACE=1 and restarts the service.
#   verify.sh disable   sets LIBERTY_WORKSPACE=0 and restarts the service. Always allowed.
#
# The server re-checks on every request, so an old or failed self-test closes the feature again by itself.
set -euo pipefail

ENV_FILE=/etc/liberty/liberty.env
APP_DIR=/home/liberty/app/current
CLI=(apps/server/node_modules/tsx/dist/cli.mjs apps/server/src/workspace/cli.ts)

die() { echo "workspace verify: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run as root"
[ -f "$ENV_FILE" ] || die "$ENV_FILE is missing"
[ -d "$APP_DIR" ] || die "$APP_DIR is missing; deploy the server first"

# The service's own environment, as the service user, with the feature requested for the probe run only.
run_cli() {
  runuser -u liberty -- env -i HOME=/home/liberty PATH=/usr/bin:/bin \
    bash -c 'set -a; . "$1"; set +a; cd "$2"; LIBERTY_WORKSPACE=1 exec /usr/bin/node "${@:3}"' _ "$ENV_FILE" "$APP_DIR" "${CLI[@]}" "$1"
}

set_flag() {
  if grep -q '^LIBERTY_WORKSPACE=' "$ENV_FILE"; then sed -i "s/^LIBERTY_WORKSPACE=.*/LIBERTY_WORKSPACE=$1/" "$ENV_FILE"; else echo "LIBERTY_WORKSPACE=$1" >> "$ENV_FILE"; fi
  systemctl restart liberty
}

need_disposable() {
  [ "${LIBERTY_WORKSPACE_DISPOSABLE:-}" = "1" ] || die "the self-test is for disposable hosts only; set LIBERTY_WORKSPACE_DISPOSABLE=1 to confirm this is one"
}

case "${1:-}" in
  check) run_cli check ;;
  selftest) need_disposable; run_cli selftest ;;
  enable)
    need_disposable
    run_cli selftest || die "the self-test did not pass; the feature stays off"
    set_flag 1
    echo "workspace enabled; it closes again by itself if the self-test goes stale"
    ;;
  disable) set_flag 0; echo "workspace disabled" ;;
  *) die "usage: verify.sh check|selftest|enable|disable" ;;
esac
