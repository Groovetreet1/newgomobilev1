#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-10000}"
export PORT

mkdir -p /app/backend/storage
if [ ! -L /app/storage ]; then
  rm -rf /app/storage
  ln -s /app/backend/storage /app/storage
fi

envsubst '${PORT}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

# uvicorn on localhost only — nginx is the public entrypoint.
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 &

nginx -g 'daemon off;' &

# Keep the container alive while both processes run.
wait -n
