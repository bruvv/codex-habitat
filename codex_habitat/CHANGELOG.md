# Changelog

## Unreleased

- Build the verified ttyd frontend with stable xterm.js 6 and matching addons. Keep the native ttyd server, opt-in file transfer, and the legacy browser client as default, with the modern client opt-in. Canvas automatically uses the legacy client because xterm.js 6 removed that renderer.
- Run automated browser regression fixtures only on isolated Linux, not on user desktops.

## 1.13.0

- Coalesce terminal history-rail updates by animation frame, cache layout until resize, and stop idle polling to reduce browser main-thread work.
- Expose the native ttyd WebGL, Canvas and DOM renderer choices for browser-specific troubleshooting, preserving WebGL as the default.

- Simplify the README with a shorter setup guide and links to detailed documentation.

## 1.12.1

- Fix orphan-entity previews and confirmed removal on Home Assistant Core versions with the legacy area registry, including 2026.12.4. Keep all ownership, live-state, reference and confirmation checks; reject incomplete or malformed schemas.
- Update the bundled Codex workspace guide to investigate genuine helper limitations and prepare tested pull requests for review when authorized, without bypassing controls or automatically deploying changes.

## 1.12.0

- Inspect, assign and clear an area's temperature and humidity sensors with permission checks and registry readback.
- Preview a detached entity before removing it. The helper checks ownership, live state and known references, then requires the exact registry ID to confirm removal. Dashboards, dynamic templates and external references still need manual review.

## 1.11.1

- Support `codex-habitat-ha reload mqtt` and `reload shell-command` using the respective native Home Assistant services, with existing control permissions and configuration validation.
- Test both allowlisted actions, invalid configuration, disabled control, and extra arguments without calling a live Home Assistant instance.

## 1.11.0

- Return privacy-conscious trace and automation diagnostic summaries by default; full details require a separate opt-in and explicit `--details`.
- Allow independent read-only helper access without enabling configuration or device changes. Helper gates are not container isolation.
- Bound state-query batches with a shared deadline and limited concurrent diagnostic reads.
- Make persistent Codex memory-setting migration atomic, preserve permissions and validate the replacement before writing it.
- Verify upstream binary SHA-256 digests, including auto-updated Codex releases. Pin the base image digest and Actions commit SHAs, with weekly dependency update PRs.
- Omit routine ttyd/libwebsockets notices while retaining errors and warnings.
- Add privacy, permissions, concurrency, migration and supply-chain regression tests.

## 1.10.3

- Codex CLI 0.179.0 → [0.180.0](https://github.com/openai/codex/releases/tag/rust-v0.180.0).

## 1.10.2

- Codex CLI 0.178.0 → [0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0).

## 1.10.1

- Codex CLI 0.177.4 → [0.178.0](https://github.com/openai/codex/releases/tag/rust-v0.178.0).

## 1.10.0

- Add GPT-6.3 Astra to the model selector with reasoning effort up to `ultra`.

## 1.9.6

- Codex CLI 0.177.3 → [0.177.4](https://github.com/openai/codex/releases/tag/rust-v0.177.4).

## 1.9.5

- Codex CLI 0.177.1 → [0.177.3](https://github.com/openai/codex/releases/tag/rust-v0.177.3).

## 1.9.4

- Codex CLI 0.175.0 → [0.177.1](https://github.com/openai/codex/releases/tag/rust-v0.177.1).

## 1.9.3

- Codex CLI 0.174.0 → [0.175.0](https://github.com/openai/codex/releases/tag/rust-v0.175.0).

## 1.9.2

- Codex CLI 0.173.0 → [0.174.0](https://github.com/openai/codex/releases/tag/rust-v0.174.0).

## 1.9.1

- Codex CLI 0.172.0 → [0.173.0](https://github.com/openai/codex/releases/tag/rust-v0.173.0).

## 1.9.0

- Add opt-in Home Assistant MCP token mode. Habitat verifies authentication and tool discovery before starting, while optional OAuth remains the default.

## 1.8.0

- Load a default automation-first guide in every new Codex session. Diagnose, change, and verify automations in any language without overwriting local instruction files.

## 1.7.0

- Preconfigure Codex to connect directly to Home Assistant's built-in MCP server over OAuth, without replacing a saved connection. YAML validation and reloads still use the helper.
- Validate YAML before reloading it, and support native input-boolean and REST command reloads.

## 1.6.0

- Mounted Home Assistant's media folder read-only at `/media` inside the add-on.
- Added `switch-turn-on` to turn on one explicit switch and read back its Home Assistant state when control actions are enabled.

## 1.5.3

- Added media-player state/history diagnostics with volume, mute, and group members, while excluding playback and image URLs.
- Included selected light-effect attributes in diagnostics.
- Added native YAML input-text helper reloads through `reload input-text`.

## 1.5.2

- Codex CLI 0.171.0 → [0.172.0](https://github.com/openai/codex/releases/tag/rust-v0.172.0).

## 1.5.1

- Codex CLI 0.170.0 → [0.171.0](https://github.com/openai/codex/releases/tag/rust-v0.171.0).

## 1.5.0

- Added GPT-6.2 Astra and GPT-6.2 Sol to the model selector, both with reasoning effort up to `ultra`.

## 1.4.2

- Codex CLI 0.169.0 → [0.170.0](https://github.com/openai/codex/releases/tag/rust-v0.170.0).

## 1.4.1

- Codex CLI 0.167.2 → [0.169.0](https://github.com/openai/codex/releases/tag/rust-v0.169.0).

## 1.4.0

- Added generic read-only diagnostics for selected states, bounded history, loaded automation configuration, and stored automation/script traces.
- History requires explicit timezone-aware timestamps, at most 24 hours, and 1–20 selected entities; invalid dates and injected inputs are rejected before requests.
- Added generic cover/input-number state reads, position/range attributes and change timestamps, plus native input-number reloads.
- Added isolated diagnostics tests and retained private-inbox exclusions and household-identifier regression checks.

## 1.3.0

- Added generic dashboard fetch/save commands using native Lovelace APIs, with baseline conflict checks, private pre-save backups, and readback verification.
- Refuse working files inside active `.storage`, including symlink targets; dashboard reads never overwrite existing files.
- Excluded the private local update inbox from Git and Docker contexts and added regression checks. Household-specific policy code remains excluded.

## 1.2.0

- Added allowlisted entity-state reads, media-device and area inspection, and verified device-area assignment.
- Added local Bluetooth scan-mode inspection and verified changes through native Home Assistant options flows.
- Added custom-template reloads.
- Bundled generic helper scripts in the image and added isolated transport tests.
- Removed installation-specific policy diagnostics and entity identifiers from the current source; helper inputs are caller-supplied or discovered from Home Assistant registries.

## 1.1.0

- Enabled hosted Context7 documentation by default with anonymous access, an optional masked API-key setting, and an opt-out switch.

- Added default Codex guidance to inspect existing automations first, prefer native Home Assistant functionality, and avoid unnecessary custom integrations.

## 1.0.0

- First Codex Habitat release: a persistent Codex workspace in the Home Assistant sidebar, with device-code or API-key sign-in.
- Configuration editing, model and reasoning-effort selection, and optional helper-based Home Assistant checks, reloads, and validated restarts.
- Fixed the initial terminal history limit and dark/light theme colors.
- Added readable Configuration labels, one user guide, and concise release notes that do not repeat pending changes.

Control settings are helper preferences, not security boundaries for code inside the container. Back up Home Assistant and review changes before approving them.
