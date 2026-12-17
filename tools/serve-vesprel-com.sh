#!/bin/sh
# Serves Vesprel over HTTPS so a demo laptop can open https://vesprel.com.
# Two ways to point the name at this laptop (pick one, see README "Show it at vesprel.com"):
#   A) hosts file:  127.0.0.1 vesprel.com www.vesprel.com   then run this script with PORT=443 (needs sudo)
#   B) no hosts file, no sudo: keep PORT=8443 and start Chrome with tools/open-chrome-vesprel.sh
set -e
cd "$(dirname "$0")/.."
[ -f certs/vesprel.com.pem ] || sh tools/make-cert.sh
PORT="${PORT:-8443}"
export TLS_CERT="$PWD/certs/vesprel.com.pem" TLS_KEY="$PWD/certs/vesprel.com-key.pem" PUBLIC_ORIGIN="https://vesprel.com" HOST="${HOST:-127.0.0.1}" PORT
if [ "$PORT" -lt 1024 ] && [ "$(id -u)" != "0" ]; then
  echo "Port $PORT needs administrator rights: re-running with sudo"
  exec sudo -E node server/index.js
fi
exec node server/index.js
