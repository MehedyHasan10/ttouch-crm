#!/usr/bin/env bash
# Runs ON THE SERVER for every deployment (called by .github/workflows/deploy.yml).
#
#   deploy.sh <deploy_root> <release_name>
#
# Layout under <deploy_root> (default /var/www/centralized-crm):
#   releases/<release>/   one folder per deployment (the code that was pushed)
#   shared/backend.env    production settings for the API  → linked as backend/.env
#   shared/frontend.env   production settings for the web  → linked as frontend/.env.local
#   current -> releases/<release>   what PM2 runs
#
# The new release is installed and built while the old one keeps serving.
# Only then are migrations applied, `current` switched and the apps reloaded.
# If the health check fails, `current` goes back to the previous release.
set -Eeuo pipefail

ROOT="${1:?usage: deploy.sh <deploy_root> <release_name>}"
RELEASE="${2:?usage: deploy.sh <deploy_root> <release_name>}"
REL="$ROOT/releases/$RELEASE"
SHARED="$ROOT/shared"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
API_PORT="${API_PORT:-5000}"
WEB_PORT="${WEB_PORT:-3000}"
export DEPLOY_PATH="$ROOT"

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ -d "$REL" ] || fail "Release folder $REL not found"
command -v node >/dev/null || fail "Node.js is not installed"
command -v pm2 >/dev/null || fail "PM2 is not installed (npm install -g pm2)"

# One deployment at a time.
exec 9>"$ROOT/.deploy.lock"
flock -n 9 || fail "Another deployment is running"

for f in backend.env frontend.env; do
  [ -f "$SHARED/$f" ] || fail "Missing $SHARED/$f — see deploy/README.md (step 4)"
done
ln -sfn "$SHARED/backend.env" "$REL/backend/.env"
ln -sfn "$SHARED/frontend.env" "$REL/frontend/.env.local"

log "Release $RELEASE (node $(node -v))"

log "Backend: install & build"
cd "$REL/backend"
npm ci --include=dev --no-audit --no-fund
npx prisma generate
npm run build

log "Frontend: install & build"
cd "$REL/frontend"
npm ci --include=dev --no-audit --no-fund
NEXT_TELEMETRY_DISABLED=1 npm run build

log "Database: apply migrations"
cd "$REL/backend"
npx prisma migrate deploy

PREVIOUS="$(readlink -f "$ROOT/current" 2>/dev/null || true)"

switch_to() {
  ln -sfn "$1" "$ROOT/current.tmp"
  mv -Tf "$ROOT/current.tmp" "$ROOT/current"
  pm2 startOrReload "$ROOT/current/deploy/ecosystem.config.cjs" --update-env
  pm2 save >/dev/null
}

healthy() {
  for _ in $(seq 1 30); do
    if curl -fsS -m 5 "http://127.0.0.1:$API_PORT/api/v1/health" >/dev/null \
      && curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$WEB_PORT/login"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

log "Switching to $RELEASE"
switch_to "$REL"

log "Health check"
if ! healthy; then
  pm2 logs --nostream --lines 40 crm-api crm-web || true
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    log "Health check failed — rolling back to $(basename "$PREVIOUS")"
    switch_to "$PREVIOUS"
  fi
  fail "New release did not become healthy (database migrations, if any, were kept)"
fi

log "Removing old releases (keeping $KEEP_RELEASES)"
cd "$ROOT/releases"
ls -1dt -- */ 2>/dev/null | sed 's#/$##' | tail -n +"$((KEEP_RELEASES + 1))" | while read -r old; do
  [ "$ROOT/releases/$old" = "$(readlink -f "$ROOT/current")" ] || rm -rf -- "$old"
done

log "Deployed $RELEASE ✔"
