#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu/eclipse-drama
umask 077
active=$(docker exec eclipse-drama node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('/data/db/library.db',{readOnly:true}); console.log(db.prepare(\"SELECT count(*) AS n FROM import_jobs WHERE status NOT IN ('done','failed')\").get().n)")
test "$active" = "0"
grep -q '^SERIES_WORKER_TOKEN=' .env
backup=$(mktemp -d /home/ubuntu/eclipse-series-v2-backup.XXXXXXXX)
for f in server.mjs lib/series.mjs lib/series-worker.mjs lib/importer.mjs tools/series-worker.mjs; do
  cp --parents -p "$f" "$backup"
done
docker tag "$(docker inspect eclipse-drama --format '{{.Image}}')" eclipse-drama-eclipse-drama:series-queue-v1-backup
rollback() {
  cp -a "$backup/." .
  docker tag eclipse-drama-eclipse-drama:series-queue-v1-backup eclipse-drama-eclipse-drama:latest
  docker compose up -d --no-deps --no-build eclipse-drama || true
}
trap rollback ERR
tar -xzf /home/ubuntu/eclipse-series-release.tar.gz -C /home/ubuntu/eclipse-drama
docker tag eclipse-drama-eclipse-drama:series-queue-v2 eclipse-drama-eclipse-drama:latest
docker compose up -d --no-deps --no-build eclipse-drama
ready=0
for attempt in $(seq 1 25); do
  if curl -fSs --max-time 3 http://127.0.0.1:18095/health | grep -q '"ffmpeg":true' &&
     test "$(curl -sS -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:18095/series-worker/test/catalog)" = 401; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
trap - ERR
echo 'Updated service with Windows catalog transport.'
exit 0

