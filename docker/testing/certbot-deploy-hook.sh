#!/bin/sh
set -eu
if [ "${RENEWED_LINEAGE:-}" = /etc/letsencrypt/live/masarifi-testing ]; then
  nginx -t
  systemctl reload nginx
fi
