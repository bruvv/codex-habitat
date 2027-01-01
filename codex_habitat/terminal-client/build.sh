#!/bin/sh
# Rebuild exact MIT-licensed ttyd source with the single modern browser page.
set -eu
cd "$(dirname "$0")"
out="$1"
version="${2:-1.7.7}"
commit=40e79c706be14029b391f369bee6613c31667abb
archive_sha=1f6f53a5021a2cee4af9b975f3dc7a3185bd261c23a84f7b680285f6c1a50341
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
if [ -n "${TTYD_SOURCE_ARCHIVE:-}" ]; then
  cp "$TTYD_SOURCE_ARCHIVE" "$work/source.tar.gz"
else
  curl -fsSL --retry 3 "https://codeload.github.com/tsl0922/ttyd/tar.gz/$commit" -o "$work/source.tar.gz"
fi
echo "$archive_sha  $work/source.tar.gz" | sha256sum -c -
tar -xzf "$work/source.tar.gz" -C "$work"
upstream="$work/ttyd-$commit"
npm ci --ignore-scripts --no-audit --no-fund
# Preserve ttyd's upstream fix for a ZMODEM session closing with non-OO bytes.
patch -d node_modules/zmodem.js -p1 < "$upstream/html/.yarn/patches/zmodem.js-npm-0.1.10-e5537fa2ed.patch"
patch -d "$upstream/html" -p1 < ttyd-xterm6.patch
node build.mjs "$upstream"
cmake -S "$upstream" -B "$work/build" -DCMAKE_BUILD_TYPE=MinSizeRel
cmake --build "$work/build" --parallel 2
install -m 0755 "$work/build/ttyd" "$out"
strip "$out"
"$out" --version | grep -F "ttyd version $version"
