import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync, readFileSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'habitat-helper-'));
const root = resolve('codex_habitat');
const env = {...process.env, CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'true', SUPERVISOR_TOKEN:'fixture-token'};
let checks = 0;
function check(result, status = 0, pattern) {
  assert.equal(result.status, status, result.stderr + result.stdout);
  if (pattern) assert.match(result.stdout + result.stderr, pattern);
  checks++;
}
function shell(args, overrides = {}) {
  return spawnSync('bash', [join(root, 'codex-habitat-ha'), ...args], {
    encoding:'utf8', env:{...env, PATH:`${dir}:${process.env.PATH}`, HA_FIXTURE_CALLS:join(dir,'calls'), ...overrides}, timeout:5000,
  });
}
// The fixture refuses every unexpected transport call; no network or device action occurs.
writeFileSync(join(dir, 'curl'), `#!/usr/bin/env bash
case "\${!#}" in
  */states/*.fixture)
    [[ "\${FIXTURE_STATE_REJECT:-}" != true ]] || exit 22
    entity="\${!#}"
    printf '{"entity_id":"%s","state":"on","attributes":{"brightness":42,"secret":"hidden"}}' "\${entity##*/}" ;;

  http://supervisor/core/api/services/switch/turn_on)
    [[ "$7" == POST && "\${@: -2:1}" == '{"entity_id":"switch.fixture"}' ]] || exit 99
    [[ "\${FIXTURE_SWITCH_REJECT:-}" != true ]] || exit 22
    printf '[]' ;;
  */config/core/check_config)
    [[ "$7" == POST && "\${@: -2:1}" == '{}' ]] || exit 99
    printf '%s\\n' check >> "$HA_FIXTURE_CALLS"
    if [[ "\${FIXTURE_INVALID_YAML:-}" == true ]]; then
      printf '{"result":"invalid","errors":["bad YAML"]}'
    else
      printf '{"result":"valid"}'
    fi ;;
  */services/input_boolean/reload|*/services/input_number/reload|*/services/input_text/reload|*/services/rest_command/reload|*/services/mqtt/reload|*/services/shell_command/reload|*/services/homeassistant/reload_custom_templates)
    [[ "$7" == POST && "\${@: -2:1}" == '{}' ]] || exit 99
    printf '%s\\n' "\${!#}" >> "$HA_FIXTURE_CALLS"
    printf '[]' ;;
  *) exit 99 ;;
esac
`, {mode:0o755});
const mock = `
let saved = 'auto';
const registryId = '1234567890abcdef1234567890abcdef';
const areaFixture = {area_id:'lounge',name:'Lounge',temperature_entity_id:null,humidity_entity_id:process.env.FIXTURE_AREA_REF ? 'example.orphan' : 'sensor.retired',occupancy_entity_id:null};
if (process.env.FIXTURE_LEGACY_AREA) delete areaFixture.occupancy_entity_id;
if (process.env.FIXTURE_MISSING_AREA_FIELD) delete areaFixture[process.env.FIXTURE_MISSING_AREA_FIELD];
if (process.env.FIXTURE_OCCUPANCY_REF) areaFixture.occupancy_entity_id='example.orphan';
if (process.env.FIXTURE_INVALID_AREA_FIELD) areaFixture.temperature_entity_id=['sensor.fixture'];
if (process.env.FIXTURE_INVALID_OCCUPANCY) areaFixture.occupancy_entity_id=JSON.parse(process.env.FIXTURE_INVALID_OCCUPANCY);
let lookups = 0;
let orphan = {id:registryId,modified_at:100,entity_id:'example.orphan',config_entry_id:null,config_subentry_id:null,device_id:null,disabled_by:null};
const entryId = '01234567890123456789012345';
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith('http://supervisor/core/api/config/config_entries/options/flow')) throw Error('Unexpected URL');
  if (options.method === 'DELETE') return {ok:true};
  const body = JSON.parse(options.body);
  if (body.mode) { saved = body.mode; socket.emit({type:'event', event:{adapter:'hci0', requested_mode:saved, current_mode:'active'}}); return {ok:true,json:async()=>({type:'create_entry'})}; }
  return {ok:true,json:async()=>({type:'form',step_id:'init',flow_id:'fixture',data_schema:[process.env.FIXTURE_LEGACY ? {name:'mode',default:saved} : {name:'mode',default:'auto',suggested_value:saved}]})};
};
let socket;
globalThis.WebSocket = class {
  handlers = {};
  constructor(url) {
    if (url !== 'ws://supervisor/core/websocket') throw Error('Unexpected WebSocket endpoint');
    socket=this; queueMicrotask(()=>this.emit({type:'auth_required'}));
  }
  addEventListener(type, fn) { this.handlers[type]=fn; }
  emit(message) { this.handlers.message?.({data:JSON.stringify(message)}); }
  send(raw) {
    const msg = JSON.parse(raw);
    queueMicrotask(()=>{
      if (msg.type === 'auth') {
        if (msg.access_token !== 'fixture-token') throw Error('Unexpected auth request');
        const auth = {type:'auth_ok'};
        if (!process.env.FIXTURE_NO_CORE_VERSION) auth.ha_version=process.env.FIXTURE_CORE_VERSION ?? '2027.1.0b0';
        if (process.env.FIXTURE_NONSTRING_VERSION) auth.ha_version=2026;
        this.emit(auth);
        return;
      }
      if (process.env.FIXTURE_REJECT === 'true') { this.emit({type:'result',id:msg.id,success:false,error:{code:'fixture_rejection'}}); return; }
      let result;
      switch(msg.type) {
        case 'config/area_registry/list':
          result=[areaFixture];
          if (process.env.FIXTURE_MIXED_AREA_SCHEMA) result.push({area_id:'other', temperature_entity_id:null, humidity_entity_id:null});
          if (process.env.FIXTURE_AREA_LIST_SHAPE) {
            switch(process.env.FIXTURE_AREA_LIST_SHAPE) {
              case 'null': result=null; break;
              case 'object': result={}; break;
              case 'null-entry': result.push(null); break;
              case 'missing-id': result.push({temperature_entity_id:null,humidity_entity_id:null,occupancy_entity_id:null}); break;
              case 'duplicate-id': result.push({...areaFixture}); break;
              default: throw Error('Unrecognized fixture shape');
            }
          }
          break;
        case 'config/area_registry/update':
          if (msg.area_id !== 'lounge') throw Error('Unexpected area');
          for (const field of ['temperature_entity_id','humidity_entity_id']) if (field in msg && !process.env.FIXTURE_IGNORED) areaFixture[field]=msg[field];
          result={}; break;
        case 'get_states': result=[{entity_id:'sensor.fixture',state:process.env.FIXTURE_SENSOR_STATE || '20',attributes:{device_class:'temperature'}}, ...(process.env.FIXTURE_LIVE ? [{entity_id:'example.orphan',state:'on'}] : [])]; break;
        case 'config/entity_registry/get':
          if (msg.entity_id !== 'example.orphan') throw Error('Unexpected entity');
          if (orphan === null) {
            this.emit({type:'result',id:msg.id,success:false,error:{code:process.env.FIXTURE_READBACK_ERROR || 'not_found'}}); return;
          }
          lookups++;
          result={...orphan, modified_at:process.env.FIXTURE_CHANGED && lookups > 1 ? 101 : 100, config_entry_id:process.env.FIXTURE_OWNER ? 'fixture-owner' : null};
          if (process.env.FIXTURE_OWNER_FIELD) result[process.env.FIXTURE_OWNER_FIELD]='fixture';
          break;
        case 'search/related':
          if (msg.item_type !== 'entity' || msg.item_id !== 'example.orphan') throw Error('Unexpected reference lookup');
          if (process.env.FIXTURE_UNKNOWN_REFS) {
            this.emit({type:'result',id:msg.id,success:false,error:{code:'unknown_command'}}); return;
          }
          result=process.env.FIXTURE_RELATED ? {[process.env.FIXTURE_RELATED]:['fixture']} : {};
          break;
        case 'config/entity_registry/remove':
          if (msg.entity_id !== 'example.orphan') throw Error('Unexpected entity');
          if (process.env.FIXTURE_NO_REMOVE) throw Error('Unexpected remove call during preview');
          if (!process.env.FIXTURE_IGNORED) orphan=null;
          result={}; break;
        case 'config/entity_registry/list': result=[{entity_id:'media_player.fixture',device_id:'device',area_id:process.env.FIXTURE_CONFLICT ? 'other' : null}, ...(orphan ? [orphan] : [])]; break;
        case 'config/device_registry/list': result=[{id:'device',name:'Fixture',area_id:saved}]; break;
        case 'config/device_registry/update': saved=msg.area_id; result={}; break;
        case 'config_entries/get_single': result={config_entry:{domain:'bluetooth',state:'loaded',disabled_by:null}}; break;
        case 'bluetooth/subscribe_scanner_state': result=null; break;
        default: throw Error('Unexpected request: '+msg.type);
      }
      this.emit({type:'result',id:msg.id,success:true,result});
      if (msg.type === 'bluetooth/subscribe_scanner_state') this.emit({type:'event',event:{adapter:'hci0',requested_mode:saved,current_mode:'active'}});
    });
  }
  close() {}
};
`;
// Exercise the real shell wrapper and node helper with the same mock transport.
const preload = join(dir, 'ha-fixture.mjs');
writeFileSync(preload, mock);
function shellRegistry(args, overrides = {}) {
  return shell(args, {NODE_OPTIONS:`--import=${pathToFileURL(preload).href}`, ...overrides});
}
function script(name, args, overrides = {}) {
  return spawnSync(process.execPath, ['--input-type=module', '--eval', `${mock}\nprocess.argv = ['node', 'fixture', ...${JSON.stringify(args)}]; await import(${JSON.stringify(pathToFileURL(join(root, name)).href)});`], {
    encoding:'utf8', env:{...env,...overrides}, timeout:5000,
  });
}
try {
  check(shell(['--help']), 0, /custom-templates/);
  check(shell(['state','light.fixture']), 0, /"brightness": 42/);
  assert.doesNotMatch(shell(['state','light.fixture']).stdout, /secret/);
  check(shell(['state','light.fixture'], {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false'}), 77);
  check(shell(['state']), 64);
  check(shell(['state','sensor.private']), 64);
  check(shell(['state','light.fixture/../../config']), 64);
  check(shell(['state',...Array(21).fill('light.fixture')]), 64);
  check(shell(['state','light.fixture'], {SUPERVISOR_TOKEN:''}), 78);
  check(shell(['switch-turn-on','switch.fixture']), 0, /"state": "on"/);
  const rejectedSwitch = shell(['switch-turn-on','switch.fixture'], {FIXTURE_SWITCH_REJECT:'true'});
  check(rejectedSwitch, 22);
  assert.doesNotMatch(rejectedSwitch.stderr, /accepted the switch action/);
  check(shell(['switch-turn-on','switch.fixture'], {FIXTURE_STATE_REJECT:'true'}), 22,
    /accepted the switch action, but reading back the state failed/);
  check(shell(['switch-turn-on','switch.fixture'], {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false'}), 77);
  check(shell(['switch-turn-on','switch.fixture'], {SUPERVISOR_TOKEN:''}), 78);
  for (const args of [[], ['light.fixture'], ['switch.fixture/extra'], ['switch.fixture','switch.other']]) {
    check(shell(['switch-turn-on',...args]), 64);
  }
  check(shell(['reload','custom-templates']), 0, /reload_custom_templates/);
  check(shell(['restart'], {CODEX_HABITAT_ALLOW_HOME_ASSISTANT_RESTART:'false'}), 77);
  check(shell(['reload','input-number']), 0, /input_number.reload/);
  check(shell(['reload','input-text']), 0, /input_text.reload/);
  check(shell(['reload','input-text'], {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false'}), 77);
  const calls = join(dir,'calls');
  writeFileSync(calls, '');
  check(shell(['reload','input-boolean'], {FIXTURE_INVALID_YAML:'true'}), 1, /bad YAML/);
  assert.equal(readFileSync(calls,'utf8'), 'check\n');
  for (const [target, domain] of [['input-boolean','input_boolean'], ['rest-command','rest_command'], ['mqtt','mqtt'], ['shell-command','shell_command']]) {
    writeFileSync(calls, '');
    check(shell(['reload',target]));
    assert.equal(readFileSync(calls,'utf8'), `check\nhttp://supervisor/core/api/services/${domain}/reload\n`);
  }
  for (const target of ['mqtt','shell-command']) {
    writeFileSync(calls, '');
    check(shell(['reload',target], {FIXTURE_INVALID_YAML:'true'}), 1, /bad YAML/);
    assert.equal(readFileSync(calls,'utf8'), 'check\n');
    for (const [command, overrides, status] of [
      [['reload',target], {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false',CODEX_HABITAT_READ_ACCESS:'true'},77],
      [['reload',target,'extra'], {},64],
      [['reload',target], {SUPERVISOR_TOKEN:''},78],
    ]) {
      writeFileSync(calls,'');
      check(shell(command,overrides),status);
      assert.equal(readFileSync(calls,'utf8'),'');
    }
  }
  check(shell(['--help']),0,/rest-command\|mqtt\|shell-command/);
  check(shell(['diagnostic-state','sensor.fixture'], {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false'}), 77);
  const review = {CODEX_HABITAT_HOME_ASSISTANT_CONTROL:'false',CODEX_HABITAT_READ_ACCESS:'true'};
  check(shell(['state','light.fixture'],review),0,/brightness/);
  check(shell(['switch-turn-on','switch.fixture'],review),77);
  check(shell(['reload','automation'],review),77);
  check(shell(['restart'],{...review,CODEX_HABITAT_ALLOW_HOME_ASSISTANT_RESTART:'true'}),77);
  check(script('codex-habitat-registry.mjs',['areas'],review),0,/Lounge/);
  check(script('codex-habitat-registry.mjs',['device-area','media_player.fixture','lounge'],review),1,/disabled/);
  check(script('codex-habitat-bluetooth.mjs',['bluetooth-info','01234567890123456789012345'],review),0,/saved_mode/);
  check(script('codex-habitat-bluetooth.mjs',['bluetooth-mode','01234567890123456789012345','passive'],review),1,/disabled/);
  for (const domain of ['light','media_player','remote','switch','automation','cover','input_number']) {
    check(shell(['state',`${domain}.fixture`]));
  }
  check(script('codex-habitat-registry.mjs', ['areas']), 0, /Lounge/);
  check(script('codex-habitat-registry.mjs', ['media-devices']), 0, /media_player.fixture/);
  check(script('codex-habitat-registry.mjs', ['device-info','media_player.fixture']), 0, /Fixture/);
  check(script('codex-habitat-registry.mjs', ['device-area','media_player.fixture','lounge']), 0, /"verified": true/);
  check(script('codex-habitat-registry.mjs', ['device-area','media_player.fixture','missing']), 1, /does not exist/);
  check(script('codex-habitat-registry.mjs', ['device-area','media_player.fixture','lounge'], {FIXTURE_CONFLICT:'true'}), 1, /conflict/);
  check(script('codex-habitat-registry.mjs', ['areas','extra']), 1, /Unexpected/);
  check(script('codex-habitat-registry.mjs', ['areas'], {FIXTURE_REJECT:'true'}), 1, /fixture_rejection/);
  check(script('codex-habitat-registry.mjs', ['area-sensors','lounge'], review), 0, /humidity_entity_id/);
  check(shell(['area-sensor','lounge','humidity','-'], review),77);
  check(shell(['entity-remove-orphan','example.orphan'], review),77);
  check(script('codex-habitat-registry.mjs', ['area-sensor','lounge','temperature','sensor.fixture'],review),1,/disabled/);
  check(script('codex-habitat-registry.mjs', ['entity-remove-orphan','example.orphan'],review),1,/disabled/);
  check(script('codex-habitat-registry.mjs', ['area-sensor','lounge','temperature','sensor.fixture']),0,/"verified": true/);
  check(script('codex-habitat-registry.mjs', ['area-sensor','lounge','humidity','-']),0,/"humidity_entity_id": null/);
  check(script('codex-habitat-registry.mjs', ['area-sensor','lounge','humidity','sensor.fixture']),1,/wrong device class/);
  check(script('codex-habitat-registry.mjs', ['area-sensor','missing','humidity','-']),1,/does not exist/);
  const remove = ['entity-remove-orphan','example.orphan'];
  const confirm = [...remove, '--confirm','1234567890abcdef1234567890abcdef'];
  const registry = (args, opts) => script('codex-habitat-registry.mjs', args, opts);
  check(registry(remove,{FIXTURE_NO_REMOVE:'true'}),0,/"removed": false/);
  check(registry(confirm),0,/"removed": true/);
  const legacyArea = {FIXTURE_LEGACY_AREA:'true', FIXTURE_CORE_VERSION:'2026.12.4'};
  check(registry(remove,{...legacyArea,FIXTURE_NO_REMOVE:'true'}),0,/"removed": false/);
  check(registry(confirm,legacyArea),0,/"removed": true/);
  check(shellRegistry(remove,{...legacyArea,FIXTURE_NO_REMOVE:'true'}),0,/"registry_id": "1234567890abcdef1234567890abcdef"/);
  check(shellRegistry(confirm,legacyArea),0,/"verified": true/);
  check(shellRegistry(['area-sensor','lounge','temperature','sensor.fixture'],legacyArea),0,/"verified": true/);
  check(shellRegistry(confirm,{...legacyArea,...review,FIXTURE_NO_REMOVE:'true'}),77);
  check(registry(confirm,{...legacyArea,FIXTURE_AREA_REF:'true',FIXTURE_NO_REMOVE:'true'}),1,/referenced by an area/);
  check(registry(confirm,{...legacyArea,FIXTURE_OCCUPANCY_REF:'true',FIXTURE_NO_REMOVE:'true'}),1,/referenced by an area/);
  check(registry(confirm,{...legacyArea,FIXTURE_RELATED:'automation',FIXTURE_NO_REMOVE:'true'}),1,/related items/);
  check(registry(confirm,{...legacyArea,FIXTURE_UNKNOWN_REFS:'true',FIXTURE_NO_REMOVE:'true'}),1,/unknown_command/);
  for (const version of ['2025.2.0','2025.12.0','2026.12.3']) {
    check(registry(remove,{...legacyArea,FIXTURE_CORE_VERSION:version,FIXTURE_NO_REMOVE:'true'}),0,/"removed": false/);
  }
  for (const version of ['','not-a-version','2025.1.0','2026.13.4','2026.12.04','2026.12.4b0','2026.12.4.dev0','2027.1.0b0','2027.1.0','2028.1.0']) {
    check(registry(confirm,{...legacyArea,FIXTURE_CORE_VERSION:version,FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  }
  for (const invalidVersion of ['FIXTURE_NO_CORE_VERSION','FIXTURE_NONSTRING_VERSION']) {
    check(registry(confirm,{...legacyArea,[invalidVersion]:'true',FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  }
  for (const invalidOccupancy of ['42','""','"not-an-entity"','[]','{}']) {
    check(registry(confirm,{...legacyArea,FIXTURE_INVALID_OCCUPANCY:invalidOccupancy,FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  }
  for (const shape of ['null','object','null-entry','missing-id','duplicate-id']) {
    check(registry(confirm,{...legacyArea,FIXTURE_AREA_LIST_SHAPE:shape,FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  }
  check(registry(confirm,{FIXTURE_OCCUPANCY_REF:'true',FIXTURE_NO_REMOVE:'true'}),1,/referenced by an area/);
  for (const field of ['humidity_entity_id','temperature_entity_id']) {
    check(registry(confirm,{FIXTURE_MISSING_AREA_FIELD:field,FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
    check(registry(confirm,{...legacyArea,FIXTURE_MISSING_AREA_FIELD:field,FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  }
  check(registry(confirm,{FIXTURE_MIXED_AREA_SCHEMA:'true',FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  check(registry(confirm,{FIXTURE_MIXED_AREA_SCHEMA:'true',FIXTURE_CORE_VERSION:'2026.12.4',FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  check(registry(confirm,{FIXTURE_INVALID_AREA_FIELD:'true',FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  check(registry(confirm,{FIXTURE_MISSING_AREA_FIELD:'occupancy_entity_id',FIXTURE_NO_REMOVE:'true'}),1,/verify area sensor references/);
  check(registry(confirm,{FIXTURE_CORE_VERSION:'2027.1.0b0'}),0,/"removed": true/);
  check(registry([...remove,'--confirm','00000000000000000000000000000000']),1,/identity/);
  check(registry([...remove,'--confirm','invalid']),1,/arguments/);
  check(registry(confirm,review),1,/disabled/);
  check(shell(confirm,review),77);
  check(registry(confirm,{SUPERVISOR_TOKEN:''}),1,/unavailable/);
  check(registry(confirm,{FIXTURE_CHANGED:'true'}),1,/changed during preflight/);
  check(registry(confirm,{FIXTURE_IGNORED:'yes'}),1,/verification failed/);
  check(registry(confirm,{FIXTURE_READBACK_ERROR:'unauthorized'}),1,/unauthorized/);
  check(registry(confirm,{FIXTURE_OWNER:'true'}),1,/configured owner/);
  for (const field of ['device_id','disabled_by','config_subentry_id']) check(registry(confirm,{FIXTURE_OWNER_FIELD:field}),1,/configured owner/);
  check(registry(confirm,{FIXTURE_LIVE:'true'}),1,/live state/);
  check(registry(confirm,{FIXTURE_AREA_REF:'true'}),1,/referenced by an area/);
  for (const kind of ['automation','script','scene','group','person','area','label']) {
    check(registry(confirm,{FIXTURE_RELATED:kind}),1,/related items/);
  }
  check(registry(confirm,{FIXTURE_UNKNOWN_REFS:'true'}),1,/unknown_command/);
  check(registry(['area-sensor','lounge','temperature','sensor.fixture'],{FIXTURE_SENSOR_STATE:'unavailable'}),1,/unavailable/);
  check(registry(['area-sensor','lounge','temperature','sensor.fixture'],{FIXTURE_IGNORED:'yes'}),1,/verification failed/);
  const id = '01234567890123456789012345';
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-info',id]), 0, /"saved_mode": "auto"/);
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-mode',id,'passive']), 0, /"saved_mode": "passive"/);
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-mode',id,'active'], {FIXTURE_LEGACY:'true'}), 0, /"saved_mode": "active"/);
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-mode',id,'invalid']), 1, /Specify auto/);
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-info','../invalid']), 1, /config entry ID/);
  check(script('codex-habitat-bluetooth.mjs', ['bluetooth-info',id], {FIXTURE_REJECT:'true'}), 1, /fixture_rejection/);
  for (const file of ['codex-habitat-bluetooth.mjs','codex-habitat-registry.mjs','codex-habitat-dashboard.mjs','codex-habitat-diagnostics.mjs']) {
    assert.ok(readFileSync(join(root,'Dockerfile'),'utf8').includes(file));
  }
  // Runtime helpers must accept entity IDs as input, never embed household IDs.
  for (const file of ['codex-habitat-ha', ...readdirSync(root).filter(name => name.endsWith('.mjs'))]) {
    assert.doesNotMatch(readFileSync(join(root,file),'utf8'), /\b(?:light|media_player|remote|switch|automation|input_boolean|sensor|binary_sensor|person|device_tracker|zone|cover|input_number|input_datetime|script)\.[a-z0-9_]+/, file);
  }
  const inbox = 'NOG TE VERWERKEN NOOIT UPLOADEN/';
  const tracked = spawnSync('git', ['-c', `safe.directory=${resolve('.')}`, 'ls-files', '--', inbox], {encoding:'utf8'});
  check(tracked);
  assert.equal(tracked.stdout, '', 'Private update inbox must never be tracked.');
  check(spawnSync('git', ['-c', `safe.directory=${resolve('.')}`, 'check-ignore', '--no-index', `${inbox}privacy-probe`], {encoding:'utf8'}));
  assert.ok(readFileSync('.dockerignore','utf8').split('\n').includes(inbox));
  console.log(`${checks} helper checks passed (mock transports; no live Home Assistant actions).`);
} finally { rmSync(dir, {recursive:true,force:true}); }
