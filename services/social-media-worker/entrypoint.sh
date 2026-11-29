#!/bin/sh
set -eu

# Do not start the worker without a usable malware signature database.
freshclam --stdout
if ! find /var/lib/clamav -maxdepth 1 -type f \( -name '*.cvd' -o -name '*.cld' \) | grep -q .; then
  echo 'ClamAV signature database is missing; refusing to start.' >&2
  exit 1
fi

# Refresh signatures every six hours. A transient refresh failure is logged;
# the existing database remains in use, and ClamAV scanning still fails closed
# if the scanner itself cannot execute or returns an infection/error status.
(
  while :; do
    sleep 21600
    if ! freshclam --stdout; then
      echo 'ClamAV signature refresh failed; retaining the last verified database.' >&2
    fi
  done
) &

exec gosu worker uvicorn app:app --host 0.0.0.0 --port 4100
