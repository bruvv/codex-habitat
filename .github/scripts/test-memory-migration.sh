#!/usr/bin/env bash
set -euo pipefail
repo="$PWD"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
file="$work/config.toml"
migrate() { bash "$repo/codex_habitat/migrate-memory.sh" "$1"; }
printf '[features]\nmemory_tool = true\n' > "$file"
chmod 600 "$file"
migrate "$file" | grep -Fx Migrated
grep -Fxq 'memories = true' "$file"
! grep -q memory_tool "$file"
node -e 'if((require("fs").statSync(process.argv[1]).mode & 511) !== 384) process.exit(1)' "$file"
test -z "$(migrate "$file")"
printf '[features]\nmemory_tool = true\nmemories = false\n' > "$file"
migrate "$file" | grep -Fx Migrated
grep -Fxq 'memories = false' "$file"
! grep -q memory_tool "$file"
printf '[features]\nmemory_tool = [broken\n' > "$file"
cp "$file" "$work/baseline"
if migrate "$file"; then echo 'Invalid configuration was accepted'; exit 1; fi
cmp "$file" "$work/baseline"
ln -s "$file" "$work/link.toml"
if migrate "$work/link.toml"; then echo 'Symlink was accepted'; exit 1; fi
cmp "$file" "$work/baseline"
printf '%s\n' 'Memory migration preserved permissions, duplicate preference, invalid original, and symlinks.'
