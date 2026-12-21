#!/bin/sh
# Build the Canopy-patched Pumpkin server (beacon, Bedrock skins, and item use).
# Run on a Linux x86_64 builder with the Pumpkin Rust build dependencies.
set -eu
deploy=$(CDPATH='' cd -- "$(dirname "$0")" && pwd)
if ! command -v cargo >/dev/null 2>&1; then
  if ! command -v curl >/dev/null 2>&1; then
    echo "Patched Pumpkin build needs cargo (or curl to install Rust)" >&2
    exit 1
  fi
  rustup_home=${RUSTUP_HOME:-"$HOME/.rustup"}
  cargo_home=${CARGO_HOME:-"$HOME/.cargo"}
  export RUSTUP_HOME="$rustup_home"
  export CARGO_HOME="$cargo_home"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs |
    sh -s -- -y --profile minimal --default-toolchain stable
  PATH="$cargo_home/bin:$PATH"
  export PATH
fi
if ! command -v cmake >/dev/null 2>&1 || ! command -v cc >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ] && command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y --no-install-recommends build-essential cmake pkg-config
  elif [ "$(id -u)" -eq 0 ] && command -v apk >/dev/null 2>&1; then
    apk add --no-cache build-base cmake pkgconf
  else
    echo "Patched Pumpkin build needs cmake and a C compiler; Altare must allow installing build-essential and cmake (or provide them in its build image)" >&2
    exit 1
  fi
fi
if ! command -v cmake >/dev/null 2>&1 || ! command -v cc >/dev/null 2>&1; then
  echo "Could not install cmake and a C compiler in the Altare build image" >&2
  exit 1
fi
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
git clone --quiet --depth 1 --branch '0.3.0+26.4-26.70' \
  https://github.com/Pumpkin-MC/Pumpkin.git "$build/source"
cd "$build/source"
test "$(git rev-parse HEAD)" = 6f6321a824462476d958f854b29c11bf005e6993
git apply "$deploy/beacon.patch"
cargo build --locked --release --bin pumpkin
binary=$(mktemp "$deploy/../pumpkin-server/pumpkin-beacon.XXXXXX")
trap 'rm -rf "$build"; rm -f "$binary"' EXIT
install -m 755 "${CARGO_TARGET_DIR:-target}/release/pumpkin" "$binary"
mv "$binary" "$deploy/../pumpkin-server/pumpkin-beacon"
