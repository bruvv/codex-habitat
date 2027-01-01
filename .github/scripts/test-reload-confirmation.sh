#!/usr/bin/env bash
set -euo pipefail

session_file="codex_habitat/session.sh"
guide_file="codex_habitat/AGENTS.md.template"
bash -n "$session_file"

# Exercise the complete session with the source guide in place of the image copy.
get_session_args() {
  bash -c '
    guide="$2"
    cd() { [[ "$*" == /homeassistant ]]; }
    jq() {
      [[ "${@: -1}" == /usr/local/share/codex-habitat/AGENTS.md.template ]] || return 1
      command jq "${@:1:$#-1}" "$guide"
    }
    codex() {
      case "$*" in
        "login status") return 0 ;;
        "mcp get homeassistant") [[ "${FIXTURE_HA_MCP_SAVED:-false}" == true ]] ;;
        *) return 1 ;;
      esac
    }
    exec() { printf "%s\n" "$@"; exit; }
    source "$1" default inline
  ' _ "$session_file" "${1:-$guide_file}"
}

get_instructions() {
  local override
  override="$(grep '^developer_instructions=' <<< "$1")"
  jq -er strings <<< "${override#developer_instructions=}"
}

anonymous_args="$(CODEX_HABITAT_CONTEXT7=true CONTEXT7_API_KEY='' get_session_args)"
keyed_args="$(CODEX_HABITAT_CONTEXT7=true CONTEXT7_API_KEY='test-only-secret' get_session_args)"
disabled_args="$(CODEX_HABITAT_CONTEXT7=false CONTEXT7_API_KEY='test-only-secret' CODEX_HABITAT_CONFIRM_RELOAD_ACTIONS=false get_session_args)"
saved_ha_args="$(FIXTURE_HA_MCP_SAVED=true CODEX_HABITAT_CONTEXT7=false CONTEXT7_API_KEY='' get_session_args)"
grep -Fxq 'mcp_servers.homeassistant={url="http://homeassistant.local:8123/api/mcp", required=false}' <<< "$anonymous_args"
if grep -Fq 'mcp_servers.homeassistant=' <<< "$saved_ha_args"; then
  echo 'The default must not replace a saved Home Assistant MCP server' >&2
  exit 1
fi
grep -Fq 'mcp_servers.habitat_context7={url="https://mcp.context7.com/mcp", enabled=true, required=false}' <<< "$anonymous_args"
grep -Fq 'bearer_token_env_var="CONTEXT7_API_KEY"' <<< "$keyed_args"
grep -Fq 'enabled=false, required=false}' <<< "$disabled_args"
grep -Fq 'Use Context7 for current library and framework documentation.' <<< "$anonymous_args"
if grep -Eq 'test-only-secret|bearer_token_env_var' <<< "$anonymous_args$disabled_args" ||
   grep -Fq 'test-only-secret' <<< "$keyed_args" ||
   grep -Fq 'Use Context7' <<< "$disabled_args"; then
  echo 'Context7 key handling or opt-out failed' >&2
  exit 1
fi

# Older installations without these options retain the enabled defaults.
default_args="$(unset CODEX_HABITAT_CONTEXT7 CONTEXT7_API_KEY CODEX_HABITAT_CONFIRM_RELOAD_ACTIONS; get_session_args)"
grep -Fq 'enabled=true, required=false}' <<< "$default_args"

default_instructions="$(get_instructions "$default_args")"
relaxed_instructions="$(get_instructions "$disabled_args")"
guide="$(< "$guide_file")"
[[ "$default_instructions" == "$guide"$'\n\n## Session settings\n\n'* ]]
[[ "$relaxed_instructions" == "$guide"$'\n\n## Session settings\n\n'* ]]

if empty_result="$(get_session_args /dev/null 2>&1)"; then
  echo 'Codex must not start with a missing or empty automation guide' >&2
  exit 1
fi
grep -Fq 'could not load the bundled automation guide' <<< "$empty_result"

grep -Fq 'Ask for command approval before any reload or restart.' <<< "$default_instructions"
grep -Fq 'proceed without asking for a separate confirmation' <<< "$relaxed_instructions"
grep -Fq 'Always ask for approval before a Home Assistant Core restart.' <<< "$relaxed_instructions"
if grep -Fq 'Ask for command approval before any reload or restart.' <<< "$relaxed_instructions"; then
  echo 'Reload confirmation was not disabled' >&2
  exit 1
fi

# The bundled session guide must carry the blocker escalation and explicit
# orphan confirmation requirements regardless of the reload-confirmation mode.
grep -Fq 'COPY AGENTS.md.template /usr/local/share/codex-habitat/AGENTS.md.template' codex_habitat/Dockerfile
for instructions in "$default_instructions" "$relaxed_instructions"; do
  grep -Fq 'open a pull request automatically for the' <<< "$instructions"
  grep -Fq 'authorization to merge, release, install, deploy, edit' <<< "$instructions"
  grep -Fq 'Obtain explicit approval for that specific' <<< "$instructions"
  grep -Fq 'A returned registry ID is not user confirmation.' <<< "$instructions"
done
