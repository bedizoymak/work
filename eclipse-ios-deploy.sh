#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu/eclipse-drama
umask 077
free=0
last=
for i in $(seq 1 110); do
  active=$(docker exec eclipse-drama node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync('/data/db/library.db',{readOnly:true}); const r=db.prepare(\"SELECT status,done,total FROM import_jobs WHERE status IN ('queued','fetching','extracting','validating','importing') ORDER BY created LIMIT 1\").get(); console.log(r ? r.status+' '+r.done+'/'+r.total : 'idle');")
  if [ "$active" = idle ]; then free=1; break; fi
  if [ "$active" != "$last" ]; then echo "$active"; last="$active"; fi
  sleep 8
done
test "$free" = 1
backup=$(mktemp -d /home/ubuntu/eclipse-ios-backup.XXXXXXXX)
cp --parents -p server.mjs lib/series.mjs "$backup"
docker tag "$(docker inspect eclipse-drama --format '{{.Image}}')" eclipse-drama-eclipse-drama:pre-ios-series
rollback() {
  cp -a "$backup/." .
  docker tag eclipse-drama-eclipse-drama:pre-ios-series eclipse-drama-eclipse-drama:latest
  docker compose up -d --no-deps --no-build eclipse-drama || true
}
trap rollback ERR
cp /home/ubuntu/eclipse-series-build/server.mjs server.mjs
cp /home/ubuntu/eclipse-series-build/lib/series.mjs lib/series.mjs
docker tag eclipse-drama-eclipse-drama:series-ios eclipse-drama-eclipse-drama:latest
docker compose up -d --no-deps --no-build eclipse-drama
ready=0
for i in $(seq 1 25); do
  if curl -fSs --max-time 3 http://127.0.0.1:18095/health | grep -q '"ffmpeg":true'; then
    ready=1; break
  fi
  sleep 1
done
test "$ready" = 1
trap - ERR
echo 'iOS compatibility deployed'
exit 0

