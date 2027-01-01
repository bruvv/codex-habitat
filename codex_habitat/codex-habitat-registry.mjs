// Narrow registry transport for codex-habitat-ha. No arbitrary WebSocket commands.
const [action, entity, area, ...extra] = process.argv.slice(2);
const fail = (message) => { throw new Error(message); };
const writable = ['device-area', 'area-sensor', 'entity-remove-orphan'];
const readable = ['areas', 'media-devices', 'device-info', 'area-sensors'];
if (!writable.includes(action) && !readable.includes(action)) fail('Unsupported registry action.');
if (process.env.CODEX_HABITAT_HOME_ASSISTANT_CONTROL !== 'true' && (writable.includes(action) || process.env.CODEX_HABITAT_READ_ACCESS !== 'true')) fail('Home Assistant control actions are disabled or read access is not enabled.');
if (!process.env.SUPERVISOR_TOKEN) fail('Home Assistant API access is unavailable.');
const expected = {'areas': 0, 'media-devices': 0, 'device-info': 1, 'device-area': 2, 'area-sensors': 1, 'area-sensor': 3, 'entity-remove-orphan': 1};
const confirmRemoval = action === 'entity-remove-orphan' && area === '--confirm' && /^[a-f0-9]{32}$/.test(extra[0] || '');
if (process.argv.length - 3 !== (confirmRemoval ? 3 : expected[action])) fail('Unexpected registry arguments.');
const areaId = /^[a-z0-9_-]+$/;
const entityId = /^[a-z0-9_]+\.[a-z0-9_]+$/;
if (['device-info', 'device-area'].includes(action) && !/^(media_player|remote)\.[a-z0-9_]+$/.test(entity || '')) fail('Specify a media_player or remote entity.');
if (action === 'device-area' && !areaId.test(area || '')) fail('Specify an existing area ID.');
if (['area-sensors', 'area-sensor'].includes(action) && !areaId.test(entity || '')) fail('Specify an existing area ID.');
if (action === 'area-sensor' && (!['temperature', 'humidity'].includes(area) || (extra[0] !== '-' && !/^sensor\.[a-z0-9_]+$/.test(extra[0])))) fail('Specify temperature or humidity and a sensor entity ID or - to clear it.');
if (action === 'entity-remove-orphan' && !entityId.test(entity || '')) fail('Specify an entity ID.');
let sequence = 0;
const pending = new Map();
const ws = new WebSocket('ws://supervisor/core/websocket');
let authenticated = false;
let coreVersion;
let readyResolve, readyReject;
const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
const rejectAll = (message) => {
  const error = new Error(message);
  readyReject(error);
  for (const p of pending.values()) p.reject(error);
  pending.clear();
};
const timeout = setTimeout(() => { rejectAll('Home Assistant WebSocket timed out; verify state before retrying a change.'); ws.close(); }, 25000);
ws.addEventListener('error', () => rejectAll('Home Assistant WebSocket connection failed.'));
ws.addEventListener('close', () => rejectAll('Home Assistant WebSocket closed.'));
ws.addEventListener('message', ({data}) => {
  let message;
  try { message = JSON.parse(data); } catch { rejectAll('Invalid Home Assistant response.'); return; }
  if (message.type === 'auth_required') ws.send(JSON.stringify({type:'auth', access_token:process.env.SUPERVISOR_TOKEN}));
  else if (message.type === 'auth_ok') { authenticated = true; coreVersion = message.ha_version; readyResolve(); }
  else if (message.type === 'auth_invalid') rejectAll('Home Assistant authentication rejected.');
  else if (message.type === 'result') {
    const p = pending.get(message.id);
    if (!p) return;
    pending.delete(message.id);
    if (message.success) p.resolve(message.result);
    else p.reject(Object.assign(new Error(`Home Assistant rejected registry request (${message.error?.code || 'unknown'}).`), {code:message.error?.code}));
  }
});
function request(type, fields = {}) {
  if (!authenticated) fail('Not authenticated.');
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, {resolve, reject});
    ws.send(JSON.stringify({id, type, ...fields}));
  });
}
try {
  await ready;
  const areas = await request('config/area_registry/list');
  if (action === 'areas') console.log(JSON.stringify(areas.map(({area_id,name}) => ({area_id,name})), null, 2));
  else if (['area-sensors', 'area-sensor'].includes(action)) {
    const current = areas.find(a => a.area_id === entity);
    if (!current) fail('Area ID does not exist.');
    if (!Object.hasOwn(current, 'temperature_entity_id') || !Object.hasOwn(current, 'humidity_entity_id')) fail('Area sensor assignments are unavailable.');
    const field = area + '_entity_id';
    if (action === 'area-sensor') {
      const target = extra[0] === '-' ? null : extra[0];
      if (target !== null) {
        const states = await request('get_states');
        const sensorState = states.find(state => state.entity_id === target);
        if (!sensorState || sensorState.attributes?.device_class !== area || typeof sensorState.state !== 'string' || !sensorState.state.trim() || ['unknown', 'unavailable'].includes(sensorState.state)) fail('Sensor is unavailable or has the wrong device class.');
      }
      if (current[field] !== target) await request('config/area_registry/update', {area_id:entity, [field]:target});
      const updated = (await request('config/area_registry/list')).find(a => a.area_id === entity);
      if (!updated || updated[field] !== target) fail('Area sensor verification failed.');
      console.log(JSON.stringify({area_id:entity, [field]:updated[field], verified:true}, null, 2));
    } else {
      console.log(JSON.stringify({area_id:entity, temperature_entity_id:current.temperature_entity_id, humidity_entity_id:current.humidity_entity_id}, null, 2));
    }
  } else {
    const entities = await request('config/entity_registry/list');
    if (action === 'entity-remove-orphan') {
      const entry = entities.find(e => e.entity_id === entity);
      if (!entry) fail('Entity ID is not registered.');
      const details = await request('config/entity_registry/get', {entity_id:entity});
      if (details.entity_id !== entity || typeof details.id !== 'string' || !/^[a-f0-9]{32}$/.test(details.id) || details.id !== entry.id || (confirmRemoval && extra[0] !== details.id)) fail('Registry identity changed or could not be verified.');
      if (details.config_entry_id !== null || details.config_subentry_id !== null || details.device_id !== null || details.disabled_by !== null) fail('Entity has a configured owner, device, or disabled status.');
      const states = await request('get_states');
      const state = states.find(s => s.entity_id === entity);
      if (state && !(state.state === 'unavailable' && state.attributes?.restored === true)) fail('Entity has a live state.');
      // Area temperature/humidity fields arrived in Core 2025.2; occupancy
      // arrived in 2027.1 (confirmed against 2027.1.0b0). Accept absent
      // occupancy only on that verified legacy stable release range.
      // Never infer a legacy schema solely from missing or malformed data.
      const legacyVersion = typeof coreVersion === 'string' && /^(2025|2026)\.([1-9]|1[0-2])\.(0|[1-9]\d*)$/.exec(coreVersion);
      const legacyAreaSchema = legacyVersion && (legacyVersion[1] === '2026' || Number(legacyVersion[2]) >= 2);
      if (!Array.isArray(areas) || areas.some(a => !a || typeof a !== 'object' || Array.isArray(a) || typeof a.area_id !== 'string' || !areaId.test(a.area_id)) ||
          new Set(areas.map(a => a.area_id)).size !== areas.length) fail('Could not verify area sensor references.');
      const areaSensorFields = ['temperature_entity_id', 'humidity_entity_id'];
      if (!legacyAreaSchema || areas.some(a => Object.hasOwn(a, 'occupancy_entity_id'))) areaSensorFields.push('occupancy_entity_id');
      for (const a of areas) {
        for (const field of areaSensorFields) {
          if (!Object.hasOwn(a, field) || (a[field] !== null && (typeof a[field] !== 'string' || !entityId.test(a[field])))) fail('Could not verify area sensor references.');
          if (a[field] === entity) fail('Entity is referenced by an area.');
        }
      }
      // HA indexes static references (including automations, scripts, scenes, groups,
      // and people), not every dashboard, external client or dynamic template.
      const related = await request('search/related', {item_type:'entity', item_id:entity});
      if (!related || typeof related !== 'object' || Array.isArray(related)) fail('Could not verify related items.');
      if (Object.keys(related).length !== 0) fail('Entity has related items; no removal performed.');
      if (!confirmRemoval) {
        console.log(JSON.stringify({entity_id:entity, registry_id:details.id, removed:false, requires_confirmation:true}, null, 2));
      } else {
        const latest = await request('config/entity_registry/get', {entity_id:entity});
        if (!Number.isFinite(details.modified_at) || latest.entity_id !== entity || latest.id !== details.id || latest.modified_at !== details.modified_at) fail('Registry entry changed during preflight; repeat the preview.');
        await request('config/entity_registry/remove', {entity_id:entity});
        // Only a targeted not_found proves absence. Connectivity or permission failures do not.
        try {
          await request('config/entity_registry/get', {entity_id:entity});
          fail('Entity removal verification failed.');
        } catch (error) {
          if (error.code !== 'not_found') throw error;
        }
        console.log(JSON.stringify({entity_id:entity, removed:true, verified:true}, null, 2));
      }
    } else if (action === 'media-devices') {
      const devices = await request('config/device_registry/list');
      console.log(JSON.stringify(entities.filter(e => /^(media_player|remote)\./.test(e.entity_id)).map(e => {const d=devices.find(d=>d.id===e.device_id);return {entity_id:e.entity_id,device_name:d?.name_by_user || d?.name,area_id:e.area_id || d?.area_id};}), null, 2));
    } else {
    const entry = entities.find(e => e.entity_id === entity);
    if (!entry?.device_id) fail('Entity has no registered device.');
    let devices = await request('config/device_registry/list');
    const device = devices.find(d => d.id === entry.device_id);
    if (!device) fail('Registered device not found.');
    const members = entities.filter(e => e.device_id === device.id);
    const before = device.area_id;
    if (action === 'device-area') {
      if (!areas.some(a => a.area_id === area)) fail('Area ID does not exist.');
      if (members.some(e => e.area_id && e.area_id !== area)) fail('Entity area overrides conflict; no change made.');
      if (before !== area) await request('config/device_registry/update', {device_id:device.id, area_id:area});
      devices = await request('config/device_registry/list');
      if (devices.find(d => d.id === device.id)?.area_id !== area) fail('Device area verification failed.');
    }
    const current = devices.find(d => d.id === device.id);
    console.log(JSON.stringify({device_id:device.id, name:device.name_by_user || device.name, previous_area_id:before,
      area_id:current.area_id, area_name:areas.find(a => a.area_id === current.area_id)?.name,
      entities:members.map(e => ({entity_id:e.entity_id,area_id:e.area_id || current.area_id})),
      verified:action === 'device-area'}, null, 2));
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { clearTimeout(timeout); ws.close(); }
