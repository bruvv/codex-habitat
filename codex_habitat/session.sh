#!/usr/bin/env bash
set -u

readonly MODEL="$1"
readonly TERMINAL_MODE="$2"
# Disabling extra reload confirmation never removes the Core restart safeguard.
if [ "${CODEX_HABITAT_CONFIRM_RELOAD_ACTIONS:-true}" = "false" ]; then
  CODEX_HABITAT_SESSION_RULES='For supported reloads needed to apply user-requested changes, briefly explain the action and proceed without asking for a separate confirmation. This does not override the Codex command approval policy. Always ask for approval before a Home Assistant Core restart.'
else
  CODEX_HABITAT_SESSION_RULES='Ask for command approval before any reload or restart.'
fi
if [ "${CODEX_HABITAT_CONTEXT7:-true}" = "true" ]; then
  CODEX_HABITAT_SESSION_RULES+=$'\n\nUse Context7 for current library and framework documentation. Do not include secrets or private Home Assistant configuration in documentation queries. If Context7 is unavailable or rate-limited, explain that and continue without claiming documentation was checked.'
fi
CODEX_HABITAT_SESSION_RULES+=$'\n\nFor diagnostic investigations use the helper’s read-only commands where available. `automation-config` and `trace` provide safe structural summaries by default. Request the user’s explicit permission before asking them to enable sensitive diagnostic details or passing `--details`; full responses may contain private values. Do not treat helper options as security boundaries or bypass disabled actions through direct APIs.'
# Encode Markdown quotes and newlines for the Codex TOML string override.
if ! CODEX_HABITAT_INSTRUCTIONS="$(jq -eRs --arg rules "${CODEX_HABITAT_SESSION_RULES}" \
  'select(test("\\S")) | . + "\n## Session settings\n\n" + $rules' \
  /usr/local/share/codex-habitat/AGENTS.md.template)"; then
  printf '%s\n' 'Codex Habitat: could not load the bundled automation guide.' >&2
  exit 1
fi
readonly CODEX_HABITAT_CONFIG_OVERRIDE="developer_instructions=${CODEX_HABITAT_INSTRUCTIONS}"

cd /homeassistant || exit 1

if ! codex login status >/dev/null 2>&1; then
  clear
  printf '%s\n' \
    'Codex Habitat sign in' \
    '' \
    '1. Sign in with Device Code (Preferred Method)' \
    '   Sign in from another device with a secure, one-time code.' \
    '' \
    '2. Provide your own API key' \
    '   Pay for usage through an OpenAI Platform account.' \
    ''

  while true; do
    printf 'Select 1 or 2: '
    IFS= read -r choice || exit 1

    case "${choice}" in
      1)
        if codex login --device-auth; then
          break
        fi
        printf '\nDevice-code sign-in did not complete. Please try again.\n\n'
        ;;
      2)
        printf 'Paste your OpenAI API key (input is hidden): '
        IFS= read -r -s api_key || exit 1
        printf '\n'

        if [ -z "${api_key}" ]; then
          printf 'An API key is required. Please try again.\n\n'
        elif printf '%s' "${api_key}" | codex login --with-api-key; then
          unset api_key
          break
        else
          unset api_key
          printf '\nAPI-key sign-in did not complete. Please try again.\n\n'
        fi
        ;;
      *)
        printf 'Please enter 1 or 2.\n\n'
        ;;
    esac
  done
fi

# When terminal file transfer is enabled, remind users how to move files in and
# out. Printed once before Codex starts; in inline mode it stays visible in the
# scrollback above Codex. Skipped when the feature is off so it is not misleading.
if [ "${CODEX_HABITAT_FILE_TRANSFER:-false}" = "true" ]; then
  if [ -n "${TMUX:-}" ]; then
    printf '%s\n\n' 'Attach a file: press Ctrl-b then u for an upload picker (or run "trz" in a shell). Download: "tsz <file>". You can also drag a file onto a shell prompt.'
  else
    printf '%s\n\n' 'Attach a file: run "trz" in the shell to upload; "tsz <file>" to download. You can also drag a file onto the shell prompt.'
  fi
fi

CODEX_ARGS=(--config "${CODEX_HABITAT_CONFIG_OVERRIDE}")

if [ -n "${CODEX_HABITAT_REQUIRED_MCP_CONFIG:-}" ]; then
  # CLI overrides merge tables. Do not mix token mode with saved headers or auth.
  if codex mcp get habitat_homeassistant >/dev/null 2>&1; then
    printf '%s\n' 'Codex Habitat: habitat_homeassistant is reserved for token mode. Rename the saved MCP entry.' >&2
    exit 1
  fi
  CODEX_ARGS+=(--config "${CODEX_HABITAT_REQUIRED_MCP_CONFIG}")
  if codex mcp get homeassistant >/dev/null 2>&1; then
    CODEX_ARGS+=(--config 'mcp_servers.homeassistant.enabled=false')
  fi
elif ! codex mcp get homeassistant >/dev/null 2>&1; then
  # Supply a session default without replacing a saved URL or opt-out.
  CODEX_ARGS+=(--config 'mcp_servers.homeassistant={url="http://homeassistant.local:8123/api/mcp", required=false}')
fi

# Reserve an add-on-specific server name; leave user-managed MCP servers alone.
# Pass only the environment variable name, never the key, in arguments.
CONTEXT7_AUTH=""
if [ "${CODEX_HABITAT_CONTEXT7:-true}" = "true" ] && [ -n "${CONTEXT7_API_KEY:-}" ]; then
  CONTEXT7_AUTH=', bearer_token_env_var="CONTEXT7_API_KEY"'
fi
CODEX_ARGS+=(--config "mcp_servers.habitat_context7={url=\"https://mcp.context7.com/mcp\", enabled=${CODEX_HABITAT_CONTEXT7:-true}, required=false${CONTEXT7_AUTH}}")

# Home Assistant OS does not allow the nested unprivileged user namespace that
# Codex's Bubblewrap sandbox needs. Without it, apply_patch fails while reading
# the target file ("bwrap: Failed to make / slave: Permission denied") because
# its filesystem-verification helper runs under Bubblewrap. The add-on is
# already the security boundary: it has no host, Docker, or Supervisor-management
# access. Start Codex in full-access so patches use that container boundary
# instead of Bubblewrap, while leaving Codex's command approval policy untouched.
#
# This applies only to a newly started session. Codex keeps the sandbox mode it
# launched with, so a session that started before this mode was enabled, or one
# switched with /approvals, stays in workspace-write until Codex restarts. When
# that happens, restart the add-on or choose Full Access in /approvals.
# The setting remains available for troubleshooting.
if [ "${CODEX_HABITAT_PATCH_COMPATIBILITY_MODE:-true}" = "true" ]; then
  CODEX_ARGS+=(--sandbox danger-full-access)
fi

# "YOLO mode": a mode chosen with /approvals lasts only for the running session,
# so the add-on option is how a no-prompt policy survives restarts. When it is
# off, nothing is passed, so approval_policy from config.toml still applies.
if [ "${CODEX_HABITAT_SKIP_COMMAND_APPROVALS:-false}" = "true" ]; then
  CODEX_ARGS+=(--ask-for-approval never)
fi

# Enable Codex memories when the add-on option is on. When it is off, nothing is
# passed, so a setting the user made with /memories still applies.
if [ "${CODEX_HABITAT_MEMORIES:-false}" = "true" ]; then
  CODEX_ARGS+=(--enable memories)
fi

# "default" passes nothing, so the model saved with /model in config.toml, or
# Codex's own default, applies. Any other value overrides it for new sessions.
if [ "${MODEL}" != "default" ]; then
  CODEX_ARGS+=(--model "${MODEL}")
fi

# "default" passes nothing, so the model's own default or a model_reasoning_effort
# saved in config.toml applies. Any other value overrides it for new sessions.
if [ -n "${CODEX_HABITAT_REASONING_EFFORT:-}" ] && [ "${CODEX_HABITAT_REASONING_EFFORT}" != "default" ]; then
  CODEX_ARGS+=(--config "model_reasoning_effort=\"${CODEX_HABITAT_REASONING_EFFORT}\"")
fi

if [ -n "${CODEX_HABITAT_REQUIRED_MCP_CONFIG:-}" ]; then
  set +x
  if ! CODEX_HABITAT_MCP_TOKEN="$(jq -er '.home_assistant_mcp_token | strings | select(length > 0 and (test("[^A-Za-z0-9._~-]") | not))' /data/options.json 2>/dev/null)"; then
    printf '%s\n' 'Codex Habitat: could not read the required Home Assistant MCP token. Check Configuration and restart the add-on.' >&2
    exit 1
  fi
  export CODEX_HABITAT_MCP_TOKEN
fi

if [ "${TERMINAL_MODE}" = "inline" ]; then
  exec codex --no-alt-screen "${CODEX_ARGS[@]}"
fi

exec codex "${CODEX_ARGS[@]}"
