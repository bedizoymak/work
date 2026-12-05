#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu/eclipse-drama
umask 077
active=$(docker exec eclipse-drama node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('/data/db/library.db',{readOnly:true}); console.log(db.prepare(\"SELECT count(*) AS n FROM import_jobs WHERE status NOT IN ('done','failed')\").get().n)")
if [ "$active" != "0" ]; then printf 'Active imports: %s\n' "$active"; exit 2; fi
test -r /home/ubuntu/eclipse-series-stage/worker.env
if grep -q '^SERIES_WORKER_TOKEN=' .env; then echo 'Existing worker token requires reconciliation.'; exit 3; fi
backup=$(mktemp -d /home/ubuntu/eclipse-series-backup.XXXXXXXX)
old_image=$(docker inspect eclipse-drama --format '{{.Image}}')
docker tag "$old_image" eclipse-drama-eclipse-drama:pre-series-queue
for f in .env Dockerfile docker-compose.yml package.json admin.html server.mjs lib/importer.mjs lib/util.mjs; do
  cp --parents -p "$f" "$backup"
done
rollback() {
  cp -a "$backup/." .
  docker tag eclipse-drama-eclipse-drama:pre-series-queue eclipse-drama-eclipse-drama:latest
  docker compose up -d --no-deps --no-build eclipse-drama || true
  echo "Previous backend restored from $backup."
}
trap rollback ERR
tar -xzf /home/ubuntu/eclipse-series-release.tar.gz -C /home/ubuntu/eclipse-drama
printf '\n' >> .env
cat /home/ubuntu/eclipse-series-stage/worker.env >> .env
docker compose config -q
docker tag eclipse-drama-eclipse-drama:series-queue eclipse-drama-eclipse-drama:latest
docker compose up -d --no-deps --no-build eclipse-drama
ready=0
for attempt in $(seq 1 25); do
  if curl -fSs --max-time 3 http://127.0.0.1:18095/health | grep -q '"ffmpeg":true' &&
     curl -fSs --max-time 3 http://127.0.0.1:18095/admin | grep -q 'seriesUrlForm'; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
test "$(curl -sS -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:18095/series-worker/claim)" = 401
trap - ERR
printf 'Deployed. Backup: %s\n' "$backup"

