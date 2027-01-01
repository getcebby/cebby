#!/usr/bin/env bash
# Own the ephemeral dump; never upload it or forward the backup's private output.
set -euo pipefail
umask 077
repo="$(cd "$(dirname "$0")/../.." && pwd)"
export MIGRATION_CHECK_REPO="$repo"
export SUPABASE_LINUX_BINARY="${SUPABASE_LINUX_BINARY:-$(command -v supabase)}"
work="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/cebby-migration-check"
mkdir -p "$work"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Put restore scratch files and private logs under the always-cleaned directory too.
export TMPDIR="$work/tmp"
mkdir -p "$TMPDIR"
if ! "$repo/scripts/db-backup/backup.sh" "$work/backup" >"$work/backup.log" 2>&1; then
  echo 'Production dump failed (details withheld)' >&2
  exit 1
fi
echo 'Fresh read-only production dump ready'
# These variables are not needed by any child that handles restored data.
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_REF
"$repo/scripts/db-backup/rehearse.sh" "$work/backup"
