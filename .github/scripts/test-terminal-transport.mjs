import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, rmSync, copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {spawn, spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

// This test runs inside the built add-on image with a synthetic PTY and
// loopback-only ttyd. No Home Assistant, real credentials or Codex session.
const ttyd = process.env.TTYD_BIN || '/usr/local/bin/ttyd';
const dir = mkdtempSync(join(tmpdir(), 'habitat-ttyd-'));
const index = join(dir,'index.html');
const modern = process.env.HABITAT_MODERN_CLIENT || '/usr/local/share/codex-habitat/ttyd-xterm6.html';
let proc;
const errors = [];
const sockets = [];
try {
  const binary = readFileSync(ttyd);
  const position = binary.indexOf(Buffer.from([0x1f, 0x8b, 0x08]));
  assert.ok(position >= 0);
  const inflated = spawnSync('gzip',['-dc'],{input:binary.subarray(position),maxBuffer:5*1024*1024});
  assert.ok(inflated.stdout.includes('</html>'));
  if (process.env.HABITAT_CLIENT === 'modern') {
    copyFileSync(modern, index);
    assert.ok(readFileSync(index,'utf8').includes('name="codex-habitat-xterm" content="6.0.0"'));
  } else {
    writeFileSync(index,inflated.stdout);
  }
  const prepare = spawnSync(process.execPath, [resolve('codex_habitat/prepare-terminal-client.mjs'),index,'5000'], {encoding:'utf8'});
  assert.equal(prepare.status,0,prepare.stderr);

  const listener = createServer();
  listener.listen(0,'127.0.0.1');await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  const renderer = process.env.HABITAT_CLIENT === 'modern' ? 'webgl' : 'canvas';
  proc = spawn(ttyd, ['--interface','127.0.0.1','--port',String(port),'--writable','--index',index,
    '--client-option','rendererType='+renderer,'--client-option','scrollback=5000',
    'bash','-c','printf "fixture-ready\\n"; while IFS= read -r line; do printf "fixture-reply:%s\\n" "$line"; stty size; done'],
    {stdio:['ignore','ignore','pipe']});
  proc.stderr.on('data',d=>errors.push(d.toString()));
  const origin=`http://127.0.0.1:${port}`;
  let page;
  for(let i=0;i<60;i++){
    try {const response=await fetch(origin,{signal:AbortSignal.timeout(250)});if(response.ok){page=await response.text();break}}catch{}
    await delay(50);
  }
  assert.ok(page,errors.join(''));
  assert.ok(page.includes('codex-habitat-history-rail-script'));
  assert.equal(page.includes('name="codex-habitat-xterm" content="6.0.0"'),process.env.HABITAT_CLIENT === 'modern');
  assert.ok(page.includes('requestAnimationFrame(draw)'));
  assert.ok(!page.includes('setInterval(sync,250)'));
  async function connect(){
    const socket=new WebSocket(`ws://127.0.0.1:${port}/ws`,'tty');
    sockets.push(socket);
    socket.binaryType='arraybuffer';
    let output='',preferences;
    socket.addEventListener('message',e=>{
      const bytes=new Uint8Array(e.data);
      const data=new TextDecoder().decode(bytes.subarray(1));
      if(bytes[0]===48)output+=data;
      if(bytes[0]===50)preferences=JSON.parse(data);
    });
    let handshake=Promise.withResolvers();
    socket.addEventListener('open',()=>{socket.send(new TextEncoder().encode(JSON.stringify({AuthToken:'',columns:80,rows:24})));handshake.resolve()},{once:true});
    socket.addEventListener('error',()=>handshake.reject(new Error('WebSocket handshake failed')),{once:true});
    const timeout=setTimeout(()=>handshake.reject(Error('WebSocket handshake timed out')),5000);
    try{await handshake.promise}finally{clearTimeout(timeout)}
    async function waitFor(check){
      for(let i=0;i<100;i++){if(check())return;await delay(50)}
      throw Error('Timed out waiting for synthetic PTY output/preferences: '+output);
    }
    await waitFor(()=>preferences&&output.includes('fixture-ready'));
    assert.equal(preferences.rendererType,renderer);
    assert.equal(Number(preferences.scrollback),5000);
    socket.send(new TextEncoder().encode('1'+JSON.stringify({columns:90,rows:30})));
    socket.send(new TextEncoder().encode('0fixture-key\n'));
    await waitFor(()=>output.includes('fixture-reply:fixture-key')&&output.includes('30 90'));
    const close=Promise.withResolvers();
    socket.addEventListener('close',()=>close.resolve(),{once:true});
    socket.close();
    const closeTimeout=setTimeout(()=>close.reject(Error('WebSocket close timed out')),5000);
    try{await close.promise}finally{clearTimeout(closeTimeout)}
  }
  await connect();
  await connect();
  console.log('Real ttyd: injected client, renderer/scrollback preferences, PTY input, resize and reconnect verified.');
} finally {
  for(const s of sockets)s.close();
  if(proc){
    const exit=once(proc,'exit').catch(()=>{});
    proc.kill('SIGTERM');
    await Promise.race([exit,delay(1000)]);
    if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGKILL');
  }
  rmSync(dir,{recursive:true,force:true});
}
