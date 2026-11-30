#!/bin/bash
set -euo pipefail
# Run builds under a cgroup cap even when invoked directly from a shell.
if [ "${FOMO_DEPLOY_MANAGED:-}" != 1 ]; then
  exec systemd-run --unit="fomo-deploy-$(date -u +%Y%m%dT%H%M%SZ)" --collect --wait --pipe \
    --property=MemoryMax=10G --property=MemorySwapMax=0 \
    /usr/bin/env FOMO_DEPLOY_MANAGED=1 /bin/bash "$(readlink -f "${BASH_SOURCE[0]}")"
fi
# Parse before git updates this script so an upgrade cannot replace a live
# shell's next unread lines with a different deployment implementation.
main() {
umask 077
export PM2_HOME=/root/.pm2
exec 9>/var/lock/fomo-deploy.lock
flock -n 9 || { echo 'Another FOMO deployment owns the lock'; exit 1; }
if pgrep -f '[n]ext build|[n]pm run build' >/dev/null; then
  echo 'Another build is running; leaving live releases untouched'; exit 1
fi

tag="cleanup-performance-$(date -u +%Y%m%dT%H%M%SZ)"
backup="/var/backups/fomo-$tag"
mkdir -m 700 "$backup"
echo "$backup" > /tmp/fomo-cleanup-performance-backup-path
exec > >(tee -a "$backup/deploy.log") 2>&1
echo "BACKUP $backup"
build_name=".next-$tag"
target=""

prepare() {
  local dir="$1" name="$2"
  cd "$dir"
  test "$(pwd -P)" = "$dir"
  test -d .next && test ! -L .next
  git rev-parse HEAD > "$backup/$name.previous-head"
  cat .next/BUILD_ID > "$backup/$name.previous-build-id"
  curl -fsS -m 10 "http://127.0.0.1:$3/api/version" > "$backup/$name.previous-version.json"
  git diff --binary > "$backup/$name.worktree.diff"
  cp -p .env "$backup/$name.env"
  cp -p tsconfig.json "$backup/$name.tsconfig.json"
  if [ -f package-lock.json ]; then cp -p package-lock.json "$backup/$name.previous-package-lock.json"; fi
  # Only Next-generated include paths were dirty during preflight. Keep their
  # exact backup and stash before rebasing; uploads and account data stay put.
  if ! git diff --quiet -- tsconfig.json; then
    git stash push -m "$tag generated-tsconfig" -- tsconfig.json
  fi
  test -z "$(git diff --name-only)"
  git fetch origin
  git pull --rebase origin master
  test "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)"
  if [ -z "$target" ]; then target="$(git rev-parse HEAD)"; fi
  test "$(git rev-parse HEAD)" = "$target"
  python3 - <<'PY'
from pathlib import Path
import json,re
p=Path('tsconfig.json')
config=json.loads(p.read_text())
config['include']=[x for x in config.get('include',[]) if not x.startswith('.next')]
p.write_text(json.dumps(config,indent=2)+'\n')
PY
  npm install --ignore-scripts --no-audit --no-fund
  echo "PREPARED $name $target"
}

build() {
  local dir="$1" name="$2"
  cd "$dir"
  local avail
  avail=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
  test "$avail" -ge 3000 || { echo "Not enough available RAM: $avail MB"; return 1; }
  test ! -e "$build_name"
  echo "BUILDING $name $target"
  FOMO_RELEASE_ID="$target" NEXT_DIST_DIR="$build_name" NODE_OPTIONS=--max-old-space-size=2304 NEXT_TELEMETRY_DISABLED=1 \
    nice -n 19 ionice -c2 -n7 npm run build > "$backup/$name.build.log" 2>&1 || {
      tail -70 "$backup/$name.build.log"; return 1;
    }
  test -s "$build_name/BUILD_ID"
  test -s "$build_name/server/app-paths-manifest.json"
  ! grep -q 'fmp-stats' "$build_name/server/app-paths-manifest.json"
  echo "BUILT $name $target"
}

prepare /opt/fomo main 3000
prepare /opt/fomo-terminal terminal 3120
printf '%s\n' "$target" > "$backup/target"
build /opt/fomo main
build /opt/fomo-terminal terminal

# Neither process has been restarted yet. Both complete builds must still be
# the latest origin revision before the brief activation phase.
for dir in /opt/fomo /opt/fomo-terminal; do
  cd "$dir"
  git fetch origin
  test "$(git rev-parse origin/master)" = "$target" || { echo 'Origin advanced; rebuild required before activation'; exit 1; }
done

rollback() {
  echo 'ACTIVATION FAILED: restoring previous builds and environment'
  for item in '/opt/fomo main fomo' '/opt/fomo-terminal terminal fomo-terminal'; do
    read -r dir name app <<< "$item"
    if [ -f "$backup/$name.activated" ] && [ -d "$dir/.next-before-$tag" ]; then
      if [ -d "$dir/.next" ]; then mv -- "$dir/.next" "$dir/.next-failed-$tag"; fi
      mv -- "$dir/.next-before-$tag" "$dir/.next"
      cp -p "$backup/$name.env" "$dir/.env"
      previous=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$backup/$name.previous-version.json")
      FOMO_RELEASE_ID="$previous" pm2 restart "$app" --update-env || true
    fi
  done
}

for item in '/opt/fomo main fomo 3000' '/opt/fomo-terminal terminal fomo-terminal 3120'; do
  read -r dir name app port <<< "$item"
  cd "$dir"
  current=$(curl -fsS -m 10 "http://127.0.0.1:$port/api/version")
  if [ "$current" = "{\"id\":\"$target\"}" ]; then echo "ALREADY LIVE $name $target"; continue; fi
  cmp -s .next/BUILD_ID "$backup/$name.previous-build-id" || { echo "Live release changed concurrently; activation stopped"; exit 1; }
  test ! -e ".next-before-$tag"
  touch "$backup/$name.activated"
  mv -- .next ".next-before-$tag"
  if ! mv -- "$build_name" .next; then rollback; exit 1; fi
  if ! FOMO_RELEASE_ID="$target" pm2 restart "$app" --update-env; then rollback; exit 1; fi
  healthy=0
  for attempt in $(seq 1 120); do
    response=$(curl -fsS -m 3 "http://127.0.0.1:$port/api/version" || true)
    if [ "$response" = "{\"id\":\"$target\"}" ]; then healthy=1; break; fi
    sleep 1
  done
  if [ "$healthy" != 1 ]; then rollback; exit 1; fi
  echo "LIVE $name $target"
done
pm2 save
python3 - "$tag" <<'PY'
from pathlib import Path
import shutil,sys
for base in ['/opt/fomo','/opt/fomo-terminal']:
 root=Path(base).resolve();cache=root/('.next-before-'+sys.argv[1])/'cache'
 if cache.is_dir() and not cache.is_symlink():
  assert cache.resolve().is_relative_to(root)
  shutil.rmtree(cache)
PY
echo "DEPLOYED $target"
df -h /opt

}
main "$@"
