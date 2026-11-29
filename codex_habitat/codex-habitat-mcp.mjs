import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

function fail(message) {
  console.error(`Codex Habitat: ${message}`);
  process.exit(1);
}

let options;
try {
  options = JSON.parse(readFileSync(process.argv[2], 'utf8'));
} catch {
  fail('Could not read the add-on options for required Home Assistant MCP.');
}
const token = options?.home_assistant_mcp_token;
if (typeof token !== 'string' || !token || /[^A-Za-z0-9._~-]/.test(token)) {
  fail('Required Home Assistant MCP needs a long-lived access token without spaces. Set Home Assistant MCP token in Configuration.');
}

const localUrl = 'http://homeassistant.local:8123/api/mcp';
let url;
try {
  const configuredUrl = options.home_assistant_mcp_url ?? '';
  if (typeof configuredUrl !== 'string') throw new TypeError('Expected a URL string');
  url = new URL(configuredUrl || localUrl);
} catch {
  fail('Home Assistant MCP URL must be the Main URL from Settings → System → AI.');
}
if (url.href !== `${url.origin}/api/mcp` ||
    (url.protocol !== 'https:' && url.href !== localUrl &&
     !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
  fail('Home Assistant MCP needs the /api/mcp Main URL without credentials, query, or fragment. Use HTTPS for custom hosts.');
}

const serverName = 'habitat_homeassistant';
const config = `mcp_servers.${serverName}={url=${JSON.stringify(url.href)}, bearer_token_env_var="CODEX_HABITAT_MCP_TOKEN", required=true, startup_readiness="connection", startup_timeout_sec=8}`;

async function discoverTools(home) {
  // Ask Codex to do the real MCP handshake and tools/list without starting a model thread.
  const codex = spawn('codex', ['app-server', '--config', config], {
    cwd: home,
    env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: home, CODEX_HABITAT_MCP_TOKEN: token },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const closed = new Promise(resolve => codex.once('close', resolve));
  codex.on('error', () => {});
  codex.stdin.on('error', () => {});
  const send = message => codex.stdin.write(`${JSON.stringify(message)}\n`);
  const lines = createInterface({ input: codex.stdout });
  const timer = setTimeout(() => codex.kill('SIGKILL'), 12_000);
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'codex-habitat', version: '1' } } });
    for await (const line of lines) {
      const message = JSON.parse(line);
      if (message.id === 1) {
        if (!message.result) return false;
        send({ method: 'initialized' });
        send({ id: 2, method: 'mcpServerStatus/list', params: { serverName, detail: 'toolsAndAuthOnly' } });
      } else if (message.id === 2) {
        const server = message.result?.data?.find(entry => entry.name === serverName);
        return Boolean(server?.serverCapabilities?.tools && Object.keys(server.tools ?? {}).length);
      }
    }
    return false;
  } finally {
    clearTimeout(timer);
    lines.close();
    codex.kill('SIGKILL');
    await closed;
  }
}

let ready = false;
try {
  const home = mkdtempSync(join(tmpdir(), 'codex-habitat-mcp-'));
  try {
    ready = await discoverTools(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
} catch {
  // Never print a transport error or response body; either can contain private data.
}
if (!ready) {
  fail('Required Home Assistant MCP is not ready. Check the Main URL, token, account permissions, and that the integration exposes tools.');
}
console.log(config);
