#!/bin/sh
set -eu
cd "$(dirname "$0")/../pumpkin-server"
tmp=$(mktemp ./playit.XXXXXX)
trap 'rm -f "$tmp"' EXIT
curl -fsSL --retry 3 -o "$tmp" \
  https://github.com/playit-cloud/playit-agent/releases/download/v2.1.1/playit-linux-amd64
echo "b7ec3d5894257881b47b0955f67c5e23961338c934e5fdbbabfe44ad9330eb09  $tmp" | sha256sum -c -
chmod 700 "$tmp"
mv "$tmp" playit
