#!/usr/bin/env bash
# Packs the output of `next build` (output: "standalone") into a tarball that
# deploy/release.sh can unpack. Run from the repo root after `pnpm build`.
#
# Usage: deploy/package.sh <out.tar.gz>
set -euo pipefail

OUT=$1
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

cp -a .next/standalone/. "$STAGE/"
# The standalone server doesn't include static assets or public/. Copy their
# contents (dir/.), not the dirs: standalone may already hold public/ with the
# files the server reads itself (the share image's fonts), and `cp -a public
# $STAGE/public` would then nest everything in $STAGE/public/public.
mkdir -p "$STAGE/.next/static" "$STAGE/public"
cp -a .next/static/. "$STAGE/.next/static/"
cp -a public/. "$STAGE/public/"
# Never ship env files; the server reads /srv/vss-event/shared/.env
rm -f "$STAGE"/.env "$STAGE"/.env.*

tar -czf "$OUT" -C "$STAGE" .
echo "Packed $(du -h "$OUT" | cut -f1) into $OUT"
