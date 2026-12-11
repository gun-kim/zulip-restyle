#!/bin/bash
# Starts a throwaway Zulip server for testing the extension, at
# https://zulip.localhost (Chromium resolves *.localhost to 127.0.0.1).
#
# The server runs in Zulip's official Docker image. PostgreSQL, Redis,
# memcached and RabbitMQ run on the host and the container uses host
# networking. This is for testing only: passwords are fixed and public.
#
# Usage: test/zulip/start.sh [version]   (default 12.5-0)
#
# The services it starts detach from this script's input and output, so
# the script ends even when its output goes into a pipe.
set -euo pipefail
cd "$(dirname "$0")"
VERSION="${1:-12.5-0}"
IMAGE="ghcr.io/zulip/zulip-server:$VERSION"
DATA=/srv/zulip-data
WRAP=/srv/zulip-wrap

need() { command -v "$1" >/dev/null || { echo "missing: $1" >&2; exit 1; }; }
need docker; need pg_ctlcluster; need redis-server; need memcached; need rabbitmq-server

# Start the Docker daemon if this machine doesn't run it as a service.
if ! docker info >/dev/null 2>&1; then
    (setsid dockerd </dev/null >/tmp/dockerd.log 2>&1 &)
    for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
    docker info >/dev/null 2>&1 || { echo "docker daemon did not start (see /tmp/dockerd.log)" >&2; exit 1; }
fi

PGVER=$(ls /usr/lib/postgresql | sort -n | tail -1)
TS=/usr/share/postgresql/$PGVER/tsearch_data
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull "$IMAGE"
docker run --rm --entrypoint cat "$IMAGE" \
    /home/zulip/deployments/current/puppet/zulip/files/postgresql/zulip_english.stop >"$TS/zulip_english.stop"
ln -sf /usr/share/hunspell/en_US.dic "$TS/en_us.dict"
ln -sf /usr/share/hunspell/en_US.aff "$TS/en_us.affix"

pg_ctlcluster "$PGVER" main start </dev/null >/dev/null 2>&1 || true
for _ in $(seq 20); do pg_isready -q && break; sleep 1; done
su postgres -c "psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='zulip'\"" | grep -q 1 ||
    su postgres -c "psql -c \"CREATE USER zulip WITH PASSWORD 'zulippass'\""
su postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='zulip'\"" | grep -q 1 || {
    su postgres -c "psql -c \"CREATE DATABASE zulip OWNER zulip ENCODING 'UTF8' LC_COLLATE 'C.UTF-8' LC_CTYPE 'C.UTF-8' TEMPLATE template0\""
    su postgres -c "psql -d zulip -c 'CREATE SCHEMA zulip AUTHORIZATION zulip; ALTER ROLE zulip SET search_path TO zulip,public'"
}

redis-cli -a redispass ping >/dev/null 2>&1 ||
    redis-server --daemonize yes --requirepass redispass --bind 127.0.0.1 --dir /tmp --save "" </dev/null >/dev/null 2>&1
pgrep -x memcached >/dev/null || memcached -d -u memcache -l 127.0.0.1 -p 11211 -m 128 </dev/null >/dev/null 2>&1
if ! rabbitmqctl -q status >/dev/null 2>&1; then
    # Fully detached, so this script (and a pipe reading it) can finish.
    (cd /tmp && setsid rabbitmq-server </dev/null >/tmp/rabbitmq.log 2>&1 &)
    for _ in $(seq 60); do rabbitmqctl -q status >/dev/null 2>&1 && break; sleep 2; done
fi
rabbitmqctl -q list_users | grep -q '^zulip' || {
    rabbitmqctl -q add_user zulip rabbitpass
    rabbitmqctl -q set_permissions -p / zulip '.*' '.*' '.*'
}

grep -q " zulip.localhost" /etc/hosts || echo "127.0.0.1 zulip.localhost" >>/etc/hosts
mkdir -p "$DATA" "$WRAP"
cp entry.sh fix.sh "$WRAP/"
chmod +x "$WRAP"/*.sh
docker rm -f zulip >/dev/null 2>&1 || true
docker run -d --name zulip --network host \
    -v "$DATA":/data -v "$WRAP":/wrap:ro --entrypoint /wrap/entry.sh \
    -e SETTING_EXTERNAL_HOST=zulip.localhost \
    -e SETTING_ZULIP_ADMINISTRATOR=admin@example.com \
    -e SETTING_REMOTE_POSTGRES_HOST=127.0.0.1 \
    -e SETTING_REMOTE_POSTGRES_SSLMODE=disable \
    -e SECRETS_postgres_password=zulippass \
    -e SECRETS_rabbitmq_password=rabbitpass \
    -e SECRETS_redis_password=redispass \
    -e SECRETS_secret_key=testsecretkey0123456789testsecretkey0123456789 \
    -e CERTIFICATES=self-signed \
    -e AUTO_BACKUP_ENABLED=False \
    -e CONFIG_application_server__queue_workers_multiprocess=false \
    "$IMAGE" app:run >/dev/null

echo -n "waiting for Zulip"
for _ in $(seq 300); do
    if curl -skf --noproxy '*' -o /dev/null https://zulip.localhost/login/; then echo " up"; break; fi
    echo -n .; sleep 2
done
docker exec -i zulip su zulip -c "/home/zulip/deployments/current/manage.py shell" <create_realm.py >/dev/null
echo "Zulip $VERSION is running at https://zulip.localhost (self-signed certificate) (admin@example.com / testpass123)"
