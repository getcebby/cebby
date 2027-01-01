#!/usr/bin/env bash
# No data may enter this container until this succeeds. Also usable as a gate.
set -euo pipefail
container="${1:?container required}"
fail() { echo 'Database isolation could not be confirmed' >&2; exit 1; }
sql() { docker exec -i "$container" psql -X -qAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate; }
if [ "${2:-}" != --verify ]; then
  # Persist across restart; unlike disabling individual jobs this covers new jobs.
  printf "alter system set cron.launch_active_jobs = off;\n" | sql >/dev/null 2>&1 || fail
  docker stop "$container" >/dev/null
  for network in $(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$container"); do
    docker network disconnect "$network" "$container" >/dev/null
  done
  docker network connect none "$container" >/dev/null
  docker start "$container" >/dev/null
  for _ in {1..60}; do
    if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
    sleep 1
  done
fi
# Fail closed on configuration AND prove sockets work locally but cannot get out.
[ "$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}' "$container")" = none ] || fail
[ "$(docker exec "$container" sh -c 'ls /sys/class/net')" = lo ] || fail
[ "$(printf 'show cron.launch_active_jobs;\n' | sql 2>/dev/null)" = off ] || fail
docker exec "$container" bash -c 'timeout 3 bash -c "echo >/dev/tcp/127.0.0.1/5432"' >/dev/null 2>&1 || fail
# Literal IP bypasses DNS; hostname probe also exercises the resolver. No payload.
for address in 1.1.1.1 enwcrupzidbcwimyttla.supabase.co; do
  if docker exec "$container" curl --noproxy '*' --connect-timeout 2 --max-time 3 -sS "https://$address" >/dev/null 2>&1; then fail; fi
done
echo 'Database isolation confirmed: loopback only, cron execution off'
