# Codex Habitat user guide

## Install and sign in

Add `https://github.com/bruvv/codex-habitat` under **Settings → Apps → App Store**,
then install and start **Codex Habitat**. Enable **Show in sidebar** and open it.

Choose **Sign in with Device Code**. Open the displayed URL on another device
and enter the temporary code. Browser-callback sign-in cannot reliably return
to the isolated add-on container. Never share a device code.

An **OpenAI API key** is an alternative, billed separately from a ChatGPT
subscription. Paste it only into the hidden sign-in prompt—not a configuration
file, issue, or chat. Sign-in and Codex settings persist in the add-on's private
configuration folder.

Home Assistant's media folder is available at `/media` in the add-on.
The mount is read-only: Codex can inspect media files but cannot change them there.

## Settings

Change settings in **Codex Habitat → Configuration**, then restart the add-on.
A restart starts a fresh terminal session with the new settings; navigating
away and back does not.

| Setting | Default | Effect |
| --- | --- | --- |
| **Model** | GPT-6.1 Sol | Overrides the startup model. `default` keeps the model saved with Codex's `/model`. Model access depends on your account. |
| **Reasoning effort** | xhigh | `low`, `medium`, `high`, `xhigh`, `max`, or `ultra`. Higher effort is slower and uses more of your plan. `default` keeps Codex's own or saved setting. |
| **Terminal font size** | 14 | Text size, from 10 to 24. |
| **Terminal scrollback** | 5,000 | History lines retained in the browser and tmux, from 1,000 to 50,000. |
| **Terminal theme** | Dark | Dark or light terminal colors. |
| **Terminal renderer** | WebGL | WebGL or DOM with xterm.js 6. Canvas uses the legacy ttyd client; compare with the same scrollback and font size. |
| **Terminal client** | Legacy | Choose Modern to try xterm.js 6 on the same ttyd server. Legacy retains the proven original ttyd frontend and remains the default. |
| **Session persistence** | On | Keeps the live Codex session running when you leave the sidebar. |
| **Preserve terminal history** | On | Uses an inline transcript instead of a full-screen terminal view. Recommended for scrolling long reviews. |
| **Patch compatibility mode** | On | Uses the add-on container boundary instead of nested Bubblewrap so normal patches work on Home Assistant OS. Does not change command approvals. |
| **Skip command approvals** | Off | Starts new sessions with command approvals disabled. Only enable with backups and careful review. When off, a saved Codex approval policy still applies. |
| **Confirm reload actions** | On | Instructs Codex to request approval before reloads. Off removes the extra conversational confirmation for requested changes, not Codex's command approval policy. |
| **Context7 documentation** | On | Hosted library/framework documentation lookups, without a required API key. |
| **Context7 API key (optional)** | Empty | Paste a key for higher limits; leave empty for anonymous access. |
| **Require Home Assistant MCP token** | Off | When on, Habitat refuses to start until the Home Assistant token works and MCP tools are available. |
| **Home Assistant MCP Main URL** | Empty | Used only in token mode. Leave empty for the standard local URL, or enter the HTTPS Main URL from Home Assistant. |
| **Home Assistant MCP token** | Empty | Paste a Home Assistant long-lived access token. Used only in token mode. |
| **Codex memories** | Off | Enables memories at startup. Off leaves any saved `/memories` choice unchanged. |
| **Terminal file transfer** | Off | Enables uploads/downloads with `trz`/`tsz`. Can interfere with long pastes; leave off unless needed. |
| **Allow read-only investigations through the helper** | Off | Independently allows read/validation helpers without enabling actions that change Home Assistant. Control access also permits reads. |
| **Allow sensitive automation and trace details** | Off | Allows full `automation-config` and `trace` results only when `--details` is explicitly supplied. Results may contain private data. |
| **Allow Home Assistant control actions** | Off | Enables all helper actions, subject to the separate Core restart and sensitive-details controls. |
| **Allow Home Assistant Core restart** | Off | Allows the helper to restart Core after a successful configuration check. Requires control actions. |

Context7 uses `https://mcp.context7.com/mcp`; no plugin, npm installation, or
separate browser sign-in is needed. Anonymous access has lower rate limits.
Get an optional key at [context7.com](https://context7.com), paste it into the
masked Configuration field, save, and restart the add-on. The key is passed
through an environment variable, not saved to Codex TOML or command arguments.
Masking is not encryption: protect add-on settings and backups as credentials.

Documentation queries are sent to an external service. Codex is instructed not
to send secrets or private Home Assistant configuration, and to acknowledge
outages/rate limits rather than claim a lookup succeeded. These instructions
are not a data-loss prevention boundary. Turn **Context7 documentation** off to
disable the bundled connection. User-managed MCP servers are unchanged; the
name `habitat_context7` is reserved for this add-on's session configuration.
This integrates the hosted MCP tools, not the Context7 plugin's bundled skill.

Use `/model` in Codex to see models available to your account. To keep your
in-session model and effort across add-on restarts, set both **Model** and
**Reasoning effort** to `default`.

Astra, Sol, and Terra models in the selector support effort up to `ultra`;
Luna models support up to `max`. A higher selection is lowered to the model's
maximum and logged. With Model set to `default`, this check uses the model
saved in Codex; with no saved model, Codex chooses its own default.

## Safe editing and Home Assistant actions

Every new Codex session loads a bundled automation guide alongside any
`AGENTS.md` or `AGENTS.override.md` you already use. The add-on neither creates
nor edits your instruction files. No setup is needed.

For Home Assistant behavior requests in any language, Codex starts by inspecting
relevant automations, even if you don't mention automation. For example, “Why
didn't the music start? Fix it.” calls for checking the intended trigger and
its trace, repairing the cause, validating the change, and testing the real
trigger when safe. Starting playback once is not a fix. If the next run cannot
be tested yet, Codex should say what remains to be verified.

Take a backup and a Git checkpoint before significant edits. Start with:

```text
Review my Home Assistant configuration without editing files.
Show the exact files and diff before applying changes. Do not restart anything.
```

For investigations, enable **Allow read-only investigations through the helper**
and restart the add-on. Leave control actions and Core restart disabled. To
apply supported reloads, enable **Allow Home Assistant control actions**;
configuration checks work in either mode. Enable **Allow Home Assistant Core restart**
separately if needed. No user-managed token, IP address, or host setup is required.

### Home Assistant MCP

Codex Habitat preconfigures the official [Home Assistant MCP server][ha-mcp]
at `http://homeassistant.local:8123/api/mcp`. No `codex mcp add` is needed.
The server is optional at startup. An existing Codex MCP entry named
`homeassistant` takes precedence, including a custom URL or disabled entry.

1. In Home Assistant, open **Settings → System → AI** and enable **Model Context
   Protocol**. Next to **Main URL**, choose **Configure**. Turn off **Expose all
   AI tools**, select **Device control**, and enable **Read-only** so actions and
   reloads stay out of the MCP connection. The individual `/api/mcp/assist`
   URL ignores the read-only setting.
2. In Codex Habitat, run `/mcp login homeassistant` and sign in in your browser.
   Run `/mcp` to check the connection. If OAuth cannot finish from the add-on,
   exit Codex to reach the shell (with **Session persistence** enabled) and run:

   ```sh
   codex mcp login homeassistant --no-browser \
     -c 'mcp_servers.homeassistant={url="http://homeassistant.local:8123/api/mcp", required=false}'
   ```

   If you already have a saved `homeassistant` entry, omit `-c` and its value.
   Follow the terminal prompts, keep the callback URL private, and restart
   Codex Habitat after signing in. If your installation uses a different local
   hostname, TLS, or port, configure the URL shown by Home Assistant as your
   saved `homeassistant` entry instead.

#### Require MCP with a long-lived access token

Use this mode if you want Habitat to start only with a working MCP connection.
It does not change OpenAI sign-in, and it is off by default.

1. Enable **Model Context Protocol** and configure its **Main URL** as above.
   For least privilege, select **Device control** and **Read-only**. If using a
   dedicated non-administrator account, also turn off **Require an administrator
   account** for the Main URL; the **Home Assistant** tool set requires admin.
2. In Home Assistant, open your [profile's Security page][ha-security] and
   create a **Long-lived access token** from the account you want Habitat to use.
3. In Habitat's **Configuration**, paste it into **Home Assistant MCP token**.
   Leave **Home Assistant MCP Main URL** empty for the standard local URL, or
   paste your HTTPS Main URL if your host or port differs. Use the local HTTP
   default only on a trusted local network. Do not use an individual tool URL
   such as `/api/mcp/assist`.
4. Turn on **Require Home Assistant MCP token**, save, and restart. Habitat
   checks authentication and discovers MCP tools before starting the web
   terminal. In Codex, `/mcp` lists the connection as `habitat_homeassistant`.
   A saved `homeassistant` entry is inactive in token mode but not edited or
   deleted. The name `habitat_homeassistant` is reserved for Habitat.

No `/mcp login` is needed in token mode. If the token is missing or rejected,
Home Assistant is unreachable, or no tools are available, check Habitat's
**Log** tab and correct the setting. Turn token mode off if you need the terminal
while Home Assistant is unavailable. Revoke or rotate the token in Home Assistant
and restart Habitat after replacing it. The masked field is not a vault: protect
add-on configuration and backups. A token carries the account's permissions
outside MCP too; **Read-only** applies to the MCP Main URL, not the token itself.

Home Assistant's MCP exposure settings control both authentication modes, not
the add-on's **Allow Home Assistant control actions** switch. Continue to edit
`configuration.yaml` and its includes as usual. Use `codex-habitat-ha check`
and `codex-habitat-ha reload` to validate and apply YAML changes. YAML reloads
validate the configuration again immediately before the service call.

[ha-security]: https://my.home-assistant.io/redirect/profile_security
[ha-mcp]: https://www.home-assistant.io/integrations/mcp_server/#example-codex

### Command-line helper

The `codex-habitat-ha` helper supports:

- `status` and `check` for connectivity and configuration validation.
- `reload automation|script|scene|group|template|custom-templates|input-boolean|input-number|input-text|rest-command|mqtt|shell-command|core|dashboard-resources`. YAML reloads require a valid configuration and the matching native service to be available.
- `restart`, which refuses to proceed unless the configuration check passes.
- `state <entity_id> [...]` reads 1–20 states from the `light`, `media_player`, `remote`, `switch`, `automation`, `cover`, or `input_number` domains, returning selected attributes only.
- `switch-turn-on <entity_id>` calls the native switch action for one explicit switch and returns the state reported by Home Assistant. The reported state does not confirm physical operation.
- `areas`, `media-devices`, and `device-info <entity_id>` inspect media-player/remote devices and their area assignments.
- `device-area <entity_id> <area_id>` assigns the entire device to an existing area and verifies the result; conflicting entity-area overrides prevent the change.
- `area-sensors <area_id>` reads configured temperature and humidity entity assignments.
- `area-sensor <area_id> <temperature|humidity> <entity_id|->` sets one available sensor of the matching device class or clears the assignment with `-`. The update requires control access and verifies the registry readback.
- `entity-remove-orphan <entity_id>` checks one registry entry without removing it. It refuses entries with a configured owner, attached device, disabled status, live state, area sensor assignment or Home Assistant related items (such as automations, scripts and scenes). A missing or failed related-items check also stops removal. Core 2025.2–2026.12 stable releases may omit the then-unsupported occupancy sensor field; newer or unrecognized versions must provide it, even when unset. Partial or malformed area schemas block removal. Check dashboards, dynamic templates, external systems and YAML integrations manually; missing state is not proof the entity is unused.
- Only after reviewing those references and obtaining approval for that specific entity, run `entity-remove-orphan <entity_id> --confirm <registry_id>` with the ID from the preview. It repeats the checks, verifies the same registry identity, removes one entry and verifies its absence. Both invocations require control access; no restart is needed.
- `bluetooth-info <entry_id>` and `bluetooth-mode <entry_id> <auto|active|passive>` inspect or change a loaded local `hci` adapter through native options flows. The adapter must support passive scanning and expose the mode options form. Changes verify both the saved mode and runtime requested mode; actual scanning may differ from the requested mode.

Entity IDs, device IDs, and area IDs are supplied by the caller or read from
Home Assistant registries. No household-specific policies or templates are
bundled.

Codex is instructed to explain actions and request approval for reloads and
restarts. **Confirm reload actions** can remove the extra conversational reload
confirmation; Core restarts still require approval in the instructions.
**Skip command approvals** is the separate global override for command prompts.

These are enforced within the supplied helper commands, but **not a security
boundary for arbitrary code inside the add-on**. The Home Assistant config
mount is writable, and the container can access its Home Assistant administrator
API credential. Existing MCP permissions are independent. If a truly isolated
review is required, use a separate environment with a read-only copy of only the
necessary configuration, no Home Assistant credentials, and no access to the
Home Assistant network/API. Do not rely on the helper options as that isolation.
The add-on does not request host networking, the Docker socket, full host
access, or Supervisor-management API access.

Reloading Lovelace resources does not reload dashboard YAML or storage
configuration. Refresh the browser after dashboard changes.

## Read-only diagnostics

All diagnostic commands require **Allow Home Assistant control actions**, even
when the module is invoked directly. They use fixed native read endpoints, not
arbitrary URLs, templates, or service calls:

- `diagnostic-state <entity_id> [...]` reads 1–20 explicit entities from the `light`, `media_player`, `binary_sensor`, `sensor`, `input_boolean`, `input_datetime`, `automation`, `script`, `switch`, or `zone` domains. It returns selected diagnostic attributes plus timestamps and context, including light effects and media volume, mute, and group members. Playback and image URLs are excluded.
- `history <start_iso> <end_iso> <entity_id> [...]` reads those domains for an explicit window of at most 24 hours and 1–20 entities. Both timestamps require a timezone (`Z` or an offset). Requests include attribute changes; history is still limited by Recorder retention, exclusions, and recorded data.
- `automation-config <entity_id>` reads the loaded raw configuration for one automation. Home Assistant returns a `config` field, which can be null if no raw configuration was retained; this is not a disk-YAML read.
- `trace <automation|script> <item_id> [run_id]` lists retained runs for one item, or reads one specified run. Use the configuration item ID, not an entity ID. These trace and automation-config APIs require Home Assistant administrator access.

For example, substitute your own entity and item IDs for these synthetic values:

```sh
codex-habitat-ha diagnostic-state light.example sensor.example
codex-habitat-ha history 2030-01-01T12:00:00Z 2030-01-01T13:00:00Z light.example
codex-habitat-ha automation-config automation.example
codex-habitat-ha trace automation example_automation
```

Automation configurations and retained traces now return structural summaries by
default: counts, run IDs/timestamps, step paths and error presence, without
variables, templates, service data or free-text errors. If deeper debugging
requires raw data, first obtain explicit user approval, enable **Allow sensitive
automation and trace details**, restart the add-on, and append `--details` to
just the intended command. Disable the option again when no longer needed.
Current-state/history values and context, full configurations and full traces
can contain private data. Keep output private and redact it before sharing.
Diagnostic state batches have one 25-second deadline and at most four requests
in flight; ordinary `state` reads also share a 25-second deadline. Stored traces can be
replaced by later runs; read an important run promptly using its run ID. Missing
attributes are not zero values, and optimistic device states do not verify
physical behavior. No reload or restart is needed for these diagnostic reads.
`reload input-number` separately reloads YAML input-number helpers through the
native `input_number.reload` service; it does not change their values.
`reload input-text` similarly reloads YAML text helpers through `input_text.reload`.
`reload mqtt` reloads the MQTT YAML configuration through `mqtt.reload`;
`reload shell-command` reloads YAML shell command definitions through
`shell_command.reload` without invoking the configured commands. Both require
control access and a successful Core configuration check. MQTT reload may affect
MQTT entities, so use it only when requested and necessary.

## Dashboard working files

Use `dashboard-get` and `dashboard-save` for existing storage-mode dashboards.
Reading requires read-only or control access; saving requires control access.
For example, from a
working directory outside `.storage`:

```sh
codex-habitat-ha dashboard-get default dashboard.before.json
cp dashboard.before.json dashboard.prepared.json
# Edit dashboard.prepared.json, leaving the baseline unchanged.
codex-habitat-ha dashboard-save default dashboard.prepared.json dashboard.before.json
```

Use `default` for the default dashboard or provide a dashboard URL path.
Working files contain a Lovelace configuration object with a `views` array,
not a `.storage` envelope. Fetch creates a new, private file and refuses to
overwrite an existing file. Save requires valid JSON and an unchanged live
baseline; it creates an exclusive, private backup beside the prepared file,
sends the native save command, and reads the result back to verify it.
Unchanged configurations need no save. No active `.storage` files are read or
written directly, including through symlinks.

Baseline checking is not atomic compare-and-swap: avoid simultaneous UI edits.
After a conflict, fetch a new baseline and reapply the intended change. After a
timeout, connection loss, or failed readback, inspect the live dashboard before
retrying; the save might already have succeeded. Restore a backup through the
same save command with a freshly fetched baseline. Backups and working files
contain private dashboard configuration; keep them out of public repositories.

YAML dashboards must be edited through their YAML source; Home Assistant rejects
this save route. Auto-generated dashboards without a saved configuration may
return `config_not_found`; this helper does not create dashboards. No Core
restart or resource reload is required. A browser refresh may be necessary.
Readback confirms configuration, not successful rendering or card interactions.

## Terminal history and clipboard

Leave **Session persistence** and **Preserve terminal history** on to keep a
live session and scroll long output. Use the mouse wheel, trackpad, touch
scrolling, or the gold history rail. Increase **Terminal scrollback** only if
5,000 lines is not enough.

The custom history rail batches scroll updates to the next animation frame,
only reads its geometry on resize, and does not poll while idle. If Safari
still stutters, compare WebGL and Canvas in the add-on's **Terminal renderer**
setting at the same font size and scrollback. Keep the fastest renderer on
your device. Render performance and model/network latency are separate.

**Ctrl+C interrupts Codex; it is not copy.** tmux owns normal mouse selection,
so use a modifier for browser selection:

| Platform | Copy | Paste |
| --- | --- | --- |
| Windows, Linux, ChromeOS | Hold **Shift** and drag; selection is copied automatically. **Ctrl+Insert** also copies. | **Ctrl+Shift+V** or **Shift+Insert**. Plain Ctrl+V is sent to Codex. |
| macOS | Hold **Option ⌥** and drag; selection is copied automatically. **Cmd+C** also copies. | **Cmd+V**. |

On touch devices, use the usual long-press selection and paste gestures.
Multi-line pastes arrive as one message; review them before pressing Enter.
To reuse a normal tmux selection without the clipboard, press **Ctrl-b**, then
**]**. If long pastes are garbled, turn **Terminal file transfer** off.

## File transfer

Enable **Terminal file transfer** and restart. Transfers run from a shell,
not the Codex prompt:

- **Upload:** press **Ctrl-b**, then **u** for the file picker. Files land in
  `/homeassistant`; press Enter after the upload to return to Codex.
- **Shell:** press **Ctrl-b**, then **c**. Run `trz` to upload, or `tsz <file>`
  to download. Change directory first to upload elsewhere. Drag-and-drop onto
  a shell prompt also starts an upload.
- **Return:** press **Ctrl-b**, then **0** to return to the original window.

Turn transfer off again if it interferes with pasting. For many files, upload
a ZIP archive. If the picker never appears, try opening Home Assistant over
HTTPS, for example through Nabu Casa. The trzsz browser file/directory picker
needs a browser that implements the File System Access API; the same constraint
applies to Modern and Legacy clients.

## Troubleshooting

### Patches fail with a Bubblewrap error

Leave **Patch compatibility mode** on and restart the add-on. It starts Codex
with `--sandbox danger-full-access`, using the container as the boundary.
A session switched with `/approvals` can still be in `workspace-write`; choose
**Full Access** there or restart the add-on. This does not disable command approvals.

### Model unavailable

Choose another model in Configuration, or use `default` and select an available
model with `/model`. Adding a selector entry does not grant account access.

### Optional MCP startup warning

For `MCP startup incomplete` or `dataAnalyticsWidgets` errors, run
`codex mcp list`. If no MCP servers are configured and Codex reads your files,
the optional-client warning does not block normal file work.

### Deprecated memory setting

Restart the add-on. Startup migrates `[features].memory_tool` to
`[features].memories` in the saved Codex configuration.

For other problems, report the add-on version and exact error. Remove tokens,
API keys, device codes, private URLs, and personal configuration first.

## Updates and maintenance

Read the [changelog](CHANGELOG.md) before updating from the App Store.

The scheduled updater checks for a stable Codex release every six hours.
It updates the pinned Codex CLI and matching code-mode host, bumps the add-on
patch version, and validates amd64 and aarch64 images on an update branch.
Only a successful run advances `main` and publishes a release. A failed build
leaves `main` unchanged. New model selector entries still require a manual change.

For maintainers:

- `config.yaml` is the source of truth for the add-on version. Stable releases
  use [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH` for breaking
  changes, backward-compatible features, and fixes, respectively. The matching
  changelog heading is `## X.Y.Z` and the Git tag is `vX.Y.Z`.
- Put pending changes under `## Unreleased` in `CHANGELOG.md`. The updater moves
  them into the next version once and adds one short upstream release link.
- A manual release needs a matching version in `config.yaml` and numbered
  changelog section. Run **Publish Codex Habitat release** from `main`; the
  workflow tags the version-bump commit and uses that section as its notes.
- Keep detailed user instructions in this guide, not both READMEs.
- Review [CONTRIBUTING.md](../CONTRIBUTING.md) before submitting changes.
