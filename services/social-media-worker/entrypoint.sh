#!/bin/sh
set -eu
# Do not start the worker without a usable malware signature database.
freshclam --stdout
if ! find /var/lib/clamav -maxdepth 1 -type f \( -name '*.cvd' -o -name '*.cld' \) | grep -q .; then
  echo 'ClamAV signature database is missing; refusing to start.' >&2
  exit 1
fi
exec gosu worker uvicorn app:app --host 0.0.0.0 --port 4100
