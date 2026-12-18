#!/usr/bin/env bash
# Switch back to an earlier release on the server (no rebuild needed).
#
#   bash deploy/rollback.sh                 # list releases and roll back to the previous one
#   bash deploy/rollback.sh <release_name>  # roll back to a specific release
#
# Note: database migrations are not reverted.
set -Eeuo pipefail

ROOT="${DEPLOY_PATH:-/var/www/centralized-crm}"
export DEPLOY_PATH="$ROOT"
CURRENT="$(basename "$(readlink -f "$ROOT/current")")"

echo "Releases (newest first):"
ls -1t "$ROOT/releases" | sed "s/^$CURRENT\$/$CURRENT   <- current/"

TARGET="${1:-$(ls -1t "$ROOT/releases" | grep -vx "$CURRENT" | head -n 1)}"
[ -n "$TARGET" ] && [ -d "$ROOT/releases/$TARGET" ] || { echo "No release to roll back to." >&2; exit 1; }

echo "Rolling back $CURRENT -> $TARGET"
ln -sfn "$ROOT/releases/$TARGET" "$ROOT/current.tmp"
mv -Tf "$ROOT/current.tmp" "$ROOT/current"
pm2 startOrReload "$ROOT/current/deploy/ecosystem.config.cjs" --update-env
pm2 save >/dev/null
echo "Done. Now running $TARGET"
