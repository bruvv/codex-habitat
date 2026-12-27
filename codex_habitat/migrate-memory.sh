#!/usr/bin/env bash
# Migrate only the obsolete Codex memory flag, never mutate an invalid source.
set -euo pipefail
config="$1"
if [ ! -f "$config" ] || ! grep -Eq '^[[:space:]]*(features\.)?memory_tool[[:space:]]*=' "$config"; then exit 0; fi
# A linked user-managed config should not be silently replaced or edited.
if [ -L "$config" ]; then exit 3; fi
parent="$(dirname -- "$config")"
stage="$(mktemp -d "$parent/.memory-migration.XXXXXX")"
trap 'rm -rf -- "$stage"' EXIT
cp -p "$config" "$stage/original.toml"
cp -p "$config" "$stage/config.toml"
awk '
    FNR == 1 { section = "" }
    /^[[:space:]]*\[/ {
      section = ($0 ~ /^[[:space:]]*\[[[:space:]]*features[[:space:]]*\][[:space:]]*(#.*)?$/) ? "features" : "other"
    }
    {
      key = ""
      if (section == "features" && $0 ~ /^[[:space:]]*memor(y_tool|ies)[[:space:]]*=/) key = $0
      if (section == "" && $0 ~ /^[[:space:]]*features\.memor(y_tool|ies)[[:space:]]*=/) key = $0
    }
    NR == FNR {
      if (key ~ /memories[[:space:]]*=/) has_memories = 1
      next
    }
    key ~ /memory_tool[[:space:]]*=/ {
      if (has_memories) next
      sub(/memory_tool/, "memories")
    }
    { print }
  ' "${stage}/original.toml" "${stage}/original.toml" > "${stage}/config.toml"
if cmp -s "$stage/original.toml" "$stage/config.toml"; then exit 0; fi
# Codex itself checks the candidate TOML without launching a model or tools.
(cd "$stage" && HOME="$stage" CODEX_HOME="$stage" codex mcp list --json >/dev/null 2>&1) || exit 4
# If another writer changed the source, retain it rather than overwrite.
cmp -s "$stage/original.toml" "$config" || exit 5
node -e 'const fs=require("node:fs"); const fd=fs.openSync(process.argv[1],"r"); fs.fsyncSync(fd); fs.closeSync(fd)' "$stage/config.toml"
mv -f -- "$stage/config.toml" "$config"
node -e 'const fs=require("node:fs"); const fd=fs.openSync(process.argv[1],"r"); fs.fsyncSync(fd); fs.closeSync(fd)' "$parent"
printf '%s\n' 'Migrated'
