# Isolated script runtime

Lets Liberty run an owner's JavaScript over an uploaded CSV, and optionally render a fetched page, without ever
running anything on the server itself. Every run happens in a `bubblewrap` sandbox with no network, no host files,
no capabilities and hard limits on CPU time, memory, file size, processes and wall time. Off by default.

The code is `apps/server/src/workspace` (launcher, limits, self-test) and `apps/server/src/workspace/routes.ts`
(the owner API at `/api/v1/library/workspace`). These files only prepare a host for it.

| File | What it does |
| --- | --- |
| `provision.sh` | Installs `bubblewrap` and `util-linux`, checks Node 24+, installs the AppArmor profile, creates the staging directory, installs the systemd limits, adds `LIBERTY_WORKSPACE_ROOT` and `LIBERTY_WORKSPACE_NODE`. Never turns the feature on. |
| `verify.sh` | `check` reports what the host can do. `selftest` runs hostile programs in the sandbox. `enable` turns the feature on only after a passing self-test. `disable` turns it off. |
| `bwrap-liberty.apparmor` | Lets `/usr/bin/bwrap`, and only it, create user namespaces on Ubuntu 24.04. |
| `liberty-workspace.conf` | systemd drop-in: a task ceiling and a memory-pressure threshold for the whole service. |

## Set up

On a disposable host, as root, after `deploy/server/provision.sh` and a deploy of the server:

```sh
deploy/workspace/provision.sh
deploy/workspace/verify.sh check
LIBERTY_WORKSPACE_DISPOSABLE=1 deploy/workspace/verify.sh selftest
LIBERTY_WORKSPACE_DISPOSABLE=1 deploy/workspace/verify.sh enable
```

The self-test briefly allocates up to twice the memory limit and spins a CPU, so run it where that cannot hurt:
not on a host that is serving you. It records its result in `/home/liberty/workspace/attestation.json`. The server
re-reads that on every request and treats a result as stale after seven days, or after Node or bubblewrap change,
so the feature closes by itself. In Library, **Check again** re-reads the host and the saved result.

## Layout and what is backed up

- `/home/liberty/workspace` holds run staging and the attestation. It is disposable, outside the app, data and
  backup directories, and `deploy/server/backup.sh` does not copy it. Every run's directory is deleted after the
  run, and leftovers from a crash are swept when the server starts.
- Nothing a run produces is stored here. The API returns its output files with their SHA-256, and Library decides
  what to keep. A failed run leaves the last good output untouched.
- `/opt/liberty-browser` (optional) is root-owned and mounted read-only into the sandbox.

## Limits

Defaults and ceilings are in `apps/server/src/workspace/config.ts`. Override them in `/etc/liberty/liberty.env`
with `LIBERTY_WORKSPACE_WALL_MS`, `LIBERTY_WORKSPACE_CPU_SECONDS` and `LIBERTY_WORKSPACE_MEMORY_MB`. A value
outside its range turns the whole feature off instead of being clamped. A request can lower these, never raise them.
Only one run happens at a time; a second request is told to try again.

## Page rendering (optional)

Rendering needs a headless Chromium build unpacked outside `snap`, which cannot run in this sandbox. Fetch an
archive yourself, check its SHA-256 against the publisher's, and give both to the script:

```sh
deploy/workspace/provision.sh --browser-archive chrome-headless-shell-linux64.zip --browser-sha256 <hex>
```

Rendering stays off unless its own self-test probes pass, and the API has no route for it yet: a page is only
rendered from an approved web fetch, which belongs to the research pipeline.

## Turning it off

`deploy/workspace/verify.sh disable`, or remove `LIBERTY_WORKSPACE` from `/etc/liberty/liberty.env` and restart.
