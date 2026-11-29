import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const token = 'fixture.mcp.token';
const requests = [];
let tools = [{ name: 'fixture_read', inputSchema: { type: 'object' } }];
const server = createServer(async (request, response) => {
  assert.equal(request.url, '/api/mcp');
  if (request.method === 'GET') return response.writeHead(405).end();
  assert.equal(request.method, 'POST');
  let body = '';
  for await (const chunk of request) body += chunk;
  const rpc = JSON.parse(body);
  requests.push(rpc.method);
  if (request.headers.authorization !== `Bearer ${token}`) return response.writeHead(401).end(token);
  if (rpc.method === 'notifications/initialized') return response.writeHead(202).end();
  const result = rpc.method === 'initialize' ? {
    protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} },
    serverInfo: { name: 'fixture', version: '1' },
  } : { tools };
  assert.ok(['initialize', 'tools/list'].includes(rpc.method));
  response.writeHead(200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }));
});

const dir = mkdtempSync(join(tmpdir(), 'habitat-mcp-test-'));
const config = join(dir, 'options.json');
const runFixture = `
  mkdir() { [[ "$*" == '-p /config/codex' ]]; }
  cd() { [[ "$*" == /homeassistant ]]; }
  codex() { [[ "$*" == 'mcp get habitat_homeassistant' && "$RESERVED_FIXTURE" == true ]]; }
  bashio::config() {
    case "$1" in home_assistant_mcp_required) printf '%s' "$REQUIRE_MCP_FIXTURE" ;; *) printf '%s' "\${2:-false}" ;; esac
  }
  bashio::config.has_value() { return 1; }
  bashio::log.info() { printf '%s\\n' "$@"; }
  bashio::log.error() { printf '%s\\n' "$@" >&2; }
  bashio::log.warning() { :; }
  grep() { return 1; }
  node() {
    [[ "$*" == '/usr/local/bin/codex-habitat-mcp.mjs /data/options.json' ]] || return 98
    command node codex_habitat/codex-habitat-mcp.mjs "$OPTIONS_FIXTURE"
  }
  exec() {
    [[ "$1" == /usr/local/bin/ttyd && ! -v CODEX_HABITAT_MCP_TOKEN ]] || exit 99
    printf 'ttyd launched\\n%s\\n' "\${CODEX_HABITAT_REQUIRED_MCP_CONFIG:-}"
    exit
  }
  source "$1"
`;
const sessionFixture = `
  cd() { [[ "$*" == /homeassistant ]]; }
  jq() {
    local fixture
    case "\${@: -1}" in
      /usr/local/share/codex-habitat/AGENTS.md.template) fixture=codex_habitat/AGENTS.md.template ;;
      /data/options.json) fixture="$OPTIONS_FIXTURE" ;;
      *) return 1 ;;
    esac
    command jq "\${@:1:$#-1}" "$fixture"
  }
  codex() {
    [[ ! -v CODEX_HABITAT_MCP_TOKEN ]] || exit 98
    case "$*" in
      'login status'|'mcp get homeassistant') return 0 ;;
      'mcp get habitat_homeassistant') [[ "$RESERVED_FIXTURE" == true ]] ;;
      *) return 1 ;;
    esac
  }
  exec() {
    [[ "$CODEX_HABITAT_MCP_TOKEN" == "$EXPECTED_TOKEN_FIXTURE" ]] || exit 99
    printf '%s\\n' "$@"
    exit
  }
  source "$1" default inline
`;

async function invoke(script, path, env) {
  try {
    return { code: 0, ...await exec('bash', ['-c', script, '_', path], {
      env: { ...process.env, OPTIONS_FIXTURE: config, ...env }, timeout: 16_000,
    }) };
  } catch ({ code, stdout, stderr }) {
    return { code, stdout, stderr };
  }
}
function expectNoSecret({ stdout, stderr }, secret = token) {
  assert.ok(!`${stdout}${stderr}`.includes(secret), 'token must not appear in launch args or logs');
}

try {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const endpoint = `http://127.0.0.1:${server.address().port}/api/mcp`;
  const options = (secret, url = endpoint) => writeFileSync(config, JSON.stringify({
    home_assistant_mcp_token: secret, home_assistant_mcp_url: url,
  }));
  const boot = (required = true, reserved = false) => invoke(runFixture, 'codex_habitat/run.sh', {
    REQUIRE_MCP_FIXTURE: String(required), RESERVED_FIXTURE: String(reserved),
  });

  options(undefined);
  assert.match((await boot(false)).stdout, /ttyd launched/);
  const collision = await boot(true, true);
  assert.equal(collision.code, 1);
  assert.match(collision.stderr, /reserved for token mode/);
  assert.doesNotMatch(collision.stdout, /ttyd launched/);
  assert.equal(requests.length, 0);
  for (const [secret, url, message] of [
    [undefined, endpoint, /needs a long-lived access token/],
    ['bad\nheader', endpoint, /needs a long-lived access token/],
    [token, 'http://remote.example.invalid/api/mcp', /Use HTTPS/],
    [token, endpoint + '/assist', /Main URL/],
    [token, endpoint + '?', /Main URL/],
    ['fixture.revoked.token', endpoint, /not ready/],
    [token, 'http://127.0.0.1:1/api/mcp', /not ready/],
  ]) {
    options(secret, url);
    const failure = await boot();
    assert.equal(failure.code, 1, failure.stderr);
    assert.doesNotMatch(failure.stdout, /ttyd launched/);
    assert.match(failure.stderr, message);
    expectNoSecret(failure);
    if (secret) expectNoSecret(failure, secret);
  }

  options(token);
  const ready = await boot();
  assert.equal(ready.code, 0, ready.stderr);
  assert.match(ready.stdout, /Verified Home Assistant MCP token and tool discovery/);
  assert.match(ready.stdout, /ttyd launched/);
  assert.ok(requests.includes('tools/list'));
  expectNoSecret(ready);
  const override = ready.stdout.split('\n').find(line => line.startsWith('mcp_servers.habitat_homeassistant='));
  assert.ok(override.includes('required=true') && override.includes('startup_readiness="connection"'));
  assert.ok(override.includes('bearer_token_env_var="CODEX_HABITAT_MCP_TOKEN"'));

  const session = (reserved = false) => invoke(sessionFixture, 'codex_habitat/session.sh', {
    CODEX_HABITAT_REQUIRED_MCP_CONFIG: override, EXPECTED_TOKEN_FIXTURE: token, RESERVED_FIXTURE: String(reserved),
  });
  const launched = await session();
  assert.equal(launched.code, 0, launched.stderr);
  assert.match(launched.stdout, /mcp_servers\.homeassistant\.enabled=false/);
  assert.ok(launched.stdout.includes(override));
  expectNoSecret(launched);
  assert.match((await session(true)).stderr, /reserved for token mode/);
  options(undefined);
  assert.match((await session()).stderr, /could not read the required Home Assistant MCP token/);

  tools = [];
  options(token);
  const empty = await boot();
  assert.equal(empty.code, 1, empty.stderr);
  assert.doesNotMatch(empty.stdout, /ttyd launched/);
  assert.match(empty.stderr, /not ready/);
  console.log('Required Home Assistant MCP startup passed (real Codex, synthetic server; no device actions).');
} finally {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
