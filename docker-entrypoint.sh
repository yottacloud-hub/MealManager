#!/bin/sh
# Démarre en root uniquement pour corriger les droits du volume /data,
# puis lance l'application avec un utilisateur non privilégié (PUID/PGID).
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
    mkdir -p /data
    if [ "$(stat -c %u:%g /data)" != "$PUID:$PGID" ] || [ -n "$(find /data -mindepth 1 \( ! -user "$PUID" -o ! -group "$PGID" \) -print -quit)" ]; then
        echo "Correction des droits de /data pour $PUID:$PGID"
        chown -R "$PUID:$PGID" /data
    fi
    exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
fi
exec "$@"
