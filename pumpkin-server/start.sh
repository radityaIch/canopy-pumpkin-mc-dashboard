#!/bin/sh
set -eu
cd "$(dirname "$0")"
[ ! -x ./pumpkin-beacon ] || exec ./pumpkin-beacon
exec ./pumpkin
