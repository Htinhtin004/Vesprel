#!/bin/sh
# Creates an HTTPS certificate for vesprel.com (and www, localhost) in ./certs.
# Prefers mkcert: its certificates are trusted by your browser, so the address bar
# shows a normal padlock. Falls back to openssl (self-signed: the browser will warn).
set -e
cd "$(dirname "$0")/.."
mkdir -p certs
if command -v mkcert >/dev/null 2>&1; then
  mkcert -install
  mkcert -cert-file certs/vesprel.com.pem -key-file certs/vesprel.com-key.pem vesprel.com www.vesprel.com localhost 127.0.0.1
  echo "Trusted certificate created with mkcert in ./certs"
else
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=vesprel.com" \
    -addext "subjectAltName=DNS:vesprel.com,DNS:www.vesprel.com,DNS:localhost,IP:127.0.0.1" \
    -keyout certs/vesprel.com-key.pem -out certs/vesprel.com.pem
  echo "Self-signed certificate created in ./certs (install mkcert for a warning-free padlock: https://github.com/FiloSottile/mkcert)"
fi
