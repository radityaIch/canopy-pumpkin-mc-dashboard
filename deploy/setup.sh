#!/bin/sh
set -eu
cd "$(dirname "$0")/../pumpkin-server"
umask 077
port=${1:?Gunakan: sh deploy/setup.sh PORT_TCP_ALTARE}
case "$port" in ''|*[!0-9]*) echo "Port harus berupa angka" >&2; exit 1;; esac
[ "$port" -ge 1 ] && [ "$port" -le 65535 ] || { echo "Port di luar rentang" >&2; exit 1; }
[ "$(uname -sm)" = "Linux x86_64" ] || { echo "Butuh Linux x86_64" >&2; exit 1; }

if [ "${PUMPKIN_BUILD_PATCHED:-0}" = 1 ]; then
  sh ../deploy/build-pumpkin-beacon.sh
elif [ -n "${PUMPKIN_BEACON_URL:-}" ]; then
  : "${PUMPKIN_BEACON_SHA256:?Set the SHA-256 of the patched Pumpkin binary}"
  tmp=$(mktemp ./pumpkin-beacon.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  curl -fL --retry 3 -o "$tmp" "$PUMPKIN_BEACON_URL"
  echo "$PUMPKIN_BEACON_SHA256  $tmp" | sha256sum -c -
  chmod 700 "$tmp"
  mv "$tmp" pumpkin-beacon
elif [ "${PUMPKIN_PATCH_REQUIRED:-0}" = 1 ] && [ ! -x pumpkin-beacon ]; then
  : "${PUMPKIN_RELEASE_TOKEN:?Set a read-only GitHub token in Altare as PUMPKIN_RELEASE_TOKEN for the private repository}"
  tmp=$(mktemp ./pumpkin-beacon.XXXXXX)
  sum=$(mktemp ./pumpkin-beacon-sha256.XXXXXX)
  trap 'rm -f "$tmp" "$sum"' EXIT
  release_url='https://github.com/radityaIch/dashboard/releases/latest/download'
  curl -fL --retry 3 -H "Authorization: Bearer $PUMPKIN_RELEASE_TOKEN" \
    -o "$tmp" "$release_url/pumpkin-beacon"
  curl -fL --retry 3 -H "Authorization: Bearer $PUMPKIN_RELEASE_TOKEN" \
    -o "$sum" "$release_url/pumpkin-beacon.sha256"
  expected=$(cat "$sum")
  case "$expected" in
    ''|*[!0-9a-fA-F]*) echo "Invalid Pumpkin release SHA-256 file" >&2; exit 1 ;;
  esac
  [ "${#expected}" -eq 64 ] || { echo "Invalid Pumpkin release SHA-256 length" >&2; exit 1; }
  printf '%s  %s\n' "$expected" "$tmp" | sha256sum -c -
  chmod 700 "$tmp"
  mv "$tmp" pumpkin-beacon
fi
if [ ! -e pumpkin ] && [ ! -x pumpkin-beacon ]; then
  tmp=$(mktemp ./pumpkin.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  curl -fL --retry 3 -o "$tmp" \
    'https://github.com/Pumpkin-MC/Pumpkin/releases/download/0.3.0%2B26.4-26.70/pumpkin-X64-Linux'
  echo "2faa9a85fe88d8d11769e2d9fd470ca16a649e9d96ca4efbc4be7f8ca9751739  $tmp" | sha256sum -c -
  chmod 700 "$tmp"
  mv "$tmp" pumpkin
fi
if [ ! -e pumpkin.toml ]; then
  config=$(mktemp ./config.XXXXXX)
  sed "s/@PORT@/$port/g" ../deploy/pumpkin.toml.in > "$config"
  ln "$config" pumpkin.toml
  rm "$config"
else
  # Enable both editions while keeping existing listener addresses.
  sed -i \
    -e '/^\[networking\.java\]$/,/^\[/s/^online_mode = true$/online_mode = false/' \
    -e '/^\[networking\.bedrock\]$/,/^\[/s/^enabled = false$/enabled = true/' \
    -e '/^\[networking\.bedrock\.nethernet\]$/,/^\[/s/^enabled = false$/enabled = true/' \
    pumpkin.toml
fi

# Also provision existing deployments, preserving explicit admin overrides.
if ! grep -Eq '^[[:space:]]*\[plugins\.overrides\."?canopy-skins"?\][[:space:]]*(#.*)?$' pumpkin.toml; then
  cat >> pumpkin.toml <<'EOF'

[plugins.overrides.canopy-skins]
enabled = true
allowed_permissions = ["fs.write.data", "http.outbound"]
EOF
fi
