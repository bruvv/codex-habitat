// Do not launch unattended AppKit processes or touch the user's desktop.
if(process.platform!=='linux') throw Error('Run terminal browser benchmarks on isolated Linux only.');
const {readFileSync,writeFileSync,mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const http=require('node:http');
const {performance:clock}=require('node:perf_hooks');
const {spawnSync}=require('node:child_process');
// Optional developer benchmark. Requires local Playwright + ws packages and
// installed browsers, not part of the production add-on or mandatory CI.
const pw=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {WebSocketServer}=require(process.env.WS_MODULE||'ws');
if(!process.argv[2])throw Error('Usage: node .github/scripts/benchmark-terminal-rail.cjs /path/to/pinned-ttyd-binary');
const binary=readFileSync(process.argv[2]);
const offset=binary.indexOf(Buffer.from([0x1f,0x8b,0x08]));
assert.ok(offset>=0,'ttyd embedded gzip client missing');
const inflated=spawnSync('gzip',['-dc'],{input:binary.subarray(offset),maxBuffer:5*1024*1024});
const src=inflated.stdout.toString('utf8');
assert.ok(src.includes('</html>'),'could not extract pinned ttyd page');
const baseline=spawnSync('git',['show',`${process.env.BASELINE_REF||'v1.12.1'}:codex_habitat/run.sh`],{encoding:'utf8'});
assert.equal(baseline.status,0,baseline.stderr);
const railStyle=baseline.stdout.match(/sed -i 's@<\/head>@(.*?)<\/head>@'/)?.[1];
const railScript=baseline.stdout.match(/sed -i 's@<\/body>@(.*?)<\/body>@'/)?.[1];
if(!railStyle||!railScript) throw Error('Baseline scroll rail not found');
const oldRail=src.replace('fontSize:13,','scrollback:5000,fontSize:13,').replace('</head>',railStyle+'</head>').replace('</body>',railScript+'</body>');
const path=mkdtempSync(join(tmpdir(),'habitat-rail-benchmark-'));
const candidate=join(path,'index.html');
writeFileSync(candidate,src);
const prepared=spawnSync(process.execPath,['codex_habitat/prepare-terminal-client.mjs',candidate,'5000'],{encoding:'utf8'});
assert.equal(prepared.status,0,prepared.stderr);
const optimized=readFileSync(candidate,'utf8');
const sessions=new Map();
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.endsWith('/token')) return res.end('{"token":""}');
 const variant=url.pathname.split('/')[1]; const page=variant==='stock'?src:variant==='opt'?optimized:oldRail;
 res.setHeader('content-type','text/html');res.end(page);
});
const wss=new WebSocketServer({server,handleProtocols:()=> 'tty'});
const enc=s=>Buffer.from(s);
function tx(ws,data){const bytes=enc(data);ws._fixture.bytes+=bytes.length;ws._fixture.messages++;ws.send(Buffer.concat([enc('0'),bytes]));}
function status(ws,s){ws.send(Buffer.concat([enc('2'),enc(JSON.stringify(s))]));}
let payloads=[];
for(let i=0;i<2000;i++){
 const c=i%256;
 payloads.push(`\x1b[38;5;${c}m[fixture ${String(i).padStart(4,'0')}]\x1b[0m scanned token stream │ test ☃ ✓ → function reply = {value: ${i}};  \r\n`);
}
let count=0;
wss.on('connection',(ws,req)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const [_,variant,id]=url.pathname.split('/');
 const state=sessions.get(id); if(!state)throw Error('missing fixture id');
 state.ws=ws;ws._fixture=state;state.connections++;let initial=true;
 ws.on('message',(buf)=>{
  if(initial){initial=false; state.handshake=JSON.parse(buf.toString());status(ws,{rendererType:state.renderer,scrollback:5000,fontSize:14,theme:{background:'#20242d',foreground:'#e6e9ef'}});return}
  switch(buf[0]){
   case 48: state.inputs.push(buf.subarray(1).toString());tx(ws,buf.subarray(1));break;
   case 49: state.resizes++;break;
   case 50: state.paused=true;state.pauses++;break;
   case 51: state.paused=false;state.resumes++;break;
  }
 });
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// CPU samples include descendant processes only, which can omit WebKit XPC GPU/content processes. Frame and layout counters are the primary cross-engine metrics.
function cpuSnapshot(){
  const raw=spawnSync('/bin/ps',['-axo','pid=,ppid=,time=,rss='],{encoding:'utf8'});if(raw.status!==0)return null;
  let descendants=new Set([process.pid]);let rows=raw.stdout.trim().split('\n').map(l=>l.trim().split(/\s+/)).map(([pid,ppid,time,rss])=>({pid:Number(pid),ppid:Number(ppid),time:time.split(':').reduce((n,t)=>n*60+Number(t),0),rss:Number(rss)}));
  for(let changed=true;changed;){changed=false;for(let r of rows)if(descendants.has(r.ppid)&&!descendants.has(r.pid)){descendants.add(r.pid);changed=true}}
  let selected=rows.filter(r=>r.pid!==process.pid&&descendants.has(r.pid));return {pids:selected.length,cpu: selected.reduce((n,r)=>n+r.time,0),rss:selected.reduce((n,r)=>n+r.rss,0)};
}
function pct(v,q){if(!v.length)return 0;let a=v.slice().sort((x,y)=>x-y);return +a[Math.min(a.length-1,Math.floor(a.length*q))].toFixed(2)}
async function measure(browser,engine,renderer,variant,repeat){
 const id='run'+(++count); const s={renderer,connections:0,inputs:[],resizes:0,pauses:0,resumes:0,paused:false,bytes:0,messages:0};
 sessions.set(id,s);
 const context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:2});
 await context.addInitScript(()=>{
  window.__railReads=0;
  let d=Object.getOwnPropertyDescriptor(Element.prototype,'getBoundingClientRect');
  if(d?.value){let orig=d.value;Object.defineProperty(Element.prototype,'getBoundingClientRect',{...d,value:function(){if(this.classList?.contains('codex-habitat-history-track'))window.__railReads++;return orig.apply(this,arguments)}})}
  let h=Object.getOwnPropertyDescriptor(Element.prototype,'clientHeight')||Object.getOwnPropertyDescriptor(HTMLElement.prototype,'clientHeight');
  const proto=Object.getOwnPropertyDescriptor(Element.prototype,'clientHeight')?Element.prototype:HTMLElement.prototype;
  if(h?.get)Object.defineProperty(proto,'clientHeight',{...h,get:function(){if(this.classList?.contains('codex-habitat-history-track'))window.__railReads++;return h.get.call(this)}});
 });
 const page=await context.newPage(); const logs=[];const errors=[];
 page.on('console',m=>{if(/renderer loaded|renderer could not|context loss/i.test(m.text()))logs.push(m.text())});
 page.on('pageerror',e=>errors.push(String(e)));
 // Timing and render markers without reading anything except the synthetic fixture.
 await page.goto(`http://127.0.0.1:${server.address().port}/${variant}/${id}/`);
 await page.waitForFunction(()=>window.term?.element?.querySelector('.xterm-screen') && window.term.options.scrollback===5000);
 await sleep(200);
 if(process.env.FALLBACK==='1'){
   tx(s.ws,'\x1b[?1000h\x1b[?1006hSynthetic mouse fixture\r\n');
   await sleep(200);
   const before=await page.evaluate(()=>({base:term.buffer.active.baseY,mouse:term.modes.mouseTrackingMode}));
   if(variant!=='stock'){
    await page.locator('.codex-habitat-history-rail button').first().click();
    await page.locator('.codex-habitat-history-rail button').last().click();
    await sleep(150);
   }
   console.log(JSON.stringify({engine,variant,before,inputs:s.inputs,errors}));await context.close();sessions.delete(id);return{};
 }
 const initial=await page.evaluate(()=>{
  const t=window.term; return {cols:t.cols,rows:t.rows,viewport:window.devicePixelRatio};
 });
 await page.evaluate(()=>{
  const t=window.term;
  const perf=window.__fixture={last:performance.now(),raf:[],renders:0,parsed:0,start:0,done:0,keys:[],scroll:0,updates:0,markers:{},samples:[]};
  const scan=()=>{const b=t.buffer.active;const line=b.getLine(b.baseY+b.cursorY)?.translateToString(true)||'';for (let key of ['MARKSTEADY','MARKBURST','MARKINPUT','MARKEND']) if(line.includes(key)&&!perf.markers[key])perf.markers[key]=performance.now();};
  t.onRender(()=>{perf.renders++;scan()});
  t.onWriteParsed(()=>{perf.parsed++;scan()});
  t.onScroll(()=>{perf.scroll++});
  const thumb=document.querySelector('.codex-habitat-history-thumb');
  if(thumb)new MutationObserver(ms=>{perf.updates+=ms.length}).observe(thumb,{attributes:true});
  const frame=(now)=>{if(perf.start)perf.raf.push(now-perf.last);perf.last=now;requestAnimationFrame(frame)};requestAnimationFrame(frame);
 });
 const waitMarker=marker=>page.waitForFunction(m=>!!window.__fixture.markers[m],marker,{timeout:15000});
 // Warm-up to establish a sizeable scrollback history, exclude from metrics.
 for(let i=0;i<500;i+=25)tx(s.ws,payloads.slice(i,i+25).join(''));
 tx(s.ws,'MARKSTEADY');
 await waitMarker('MARKSTEADY');await sleep(250);
 // Idle baseline for rail mutations.
 let idleBefore=await page.evaluate(()=>({updates:window.__fixture.updates,reads:window.__railReads})); await sleep(500);
 let idleAfter=await page.evaluate(()=>({updates:window.__fixture.updates,reads:window.__railReads}));
 // Steady stream plus full-screen-style cursor redraws at 30 Hz (3 seconds).
 await page.evaluate(()=>{let p=window.__fixture;p.start=performance.now();p.raf=[];p.renders=0;p.parsed=0;p.scroll=0;p.updates=0;window.__railReads=0});
 let cpuBefore=cpuSnapshot();let bytesBefore=s.bytes,msgsBefore=s.messages;
 let start=clock.now();let next=start;
 const iterations=process.env.STRESS==='1'?300:90;
 for(let i=0;i<iterations;i++){
  const chunk=process.env.STRESS==='1'?payloads.slice((i*3)%1800,(i*3)%1800+30).map((text,j)=>`\x1b[${j+1};1H\x1b[2K${text.trimEnd()}`).join(''):payloads.slice(i*2,i*2+2).join('');
  tx(s.ws,`${chunk}\x1b[2K\r\x1b[36mProgress ${i} / ${iterations}\x1b[0m\r`);
  if(i===45)await page.keyboard.type('x');
  next+=process.env.STRESS==='1'?16.667:33.333;await sleep(Math.max(0,next-clock.now()));
 }
 tx(s.ws,'\x1b[2K\rMARKBURST');await waitMarker('MARKBURST');
 // Rapid log burst. Respect native client backpressure (PAUSE/RESUME).
 let startBurst=clock.now();
 for(let i=200;i<2000;i+=20){
  const deadline=clock.now()+15000;while(s.paused){if(clock.now()>deadline)throw Error('tty fixture stayed paused');await sleep(10)}
  tx(s.ws,'\r\n'+payloads.slice(i,i+20).join(''));
  if(i%100===0)await sleep(1);
 }
 tx(s.ws,'\r\nMARKEND');await waitMarker('MARKEND');const burstTime=clock.now()-startBurst;
 let cpuAfter=cpuSnapshot();let totalMs=clock.now()-start;
 const result=await page.evaluate(()=>{
  const p=window.__fixture,t=window.term,b=t.buffer.active;
  p.start=0;
  return {raf:p.raf,renders:p.renders,parsed:p.parsed,scroll:p.scroll,updates:p.updates,layoutReads:window.__railReads,buffer:b.length,base:b.baseY,markers:p.markers,canvases:document.querySelectorAll('canvas').length};
 });
 // Functional proof: input echo, resize, scrollback up/down, reconnect.
 let inputStart=clock.now();await page.keyboard.type('MARKINPUT');await waitMarker('MARKINPUT');const inputMs=clock.now()-inputStart;
 await page.setViewportSize({width:980,height:680}); await sleep(200);
 const resized=await page.evaluate(()=>({cols:term.cols,rows:term.rows}));
 const before=await page.evaluate(()=>term.buffer.active.viewportY);
 if(variant!=='stock'){await page.locator('.codex-habitat-history-rail button').first().click();await sleep(75)}
 else await page.evaluate(()=>term.scrollLines(-20));
 const after=await page.evaluate(()=>term.buffer.active.viewportY);
 if(variant!=='stock'){const tr=await page.locator('.codex-habitat-history-track').boundingBox();await page.mouse.move(tr.x+tr.width/2,tr.y+tr.height*.3);await page.mouse.down();await page.mouse.move(tr.x+tr.width/2,tr.y+tr.height*.8,{steps:10});await page.mouse.up();await sleep(75)}
 const dragged=await page.evaluate(()=>term.buffer.active.viewportY);
 if(variant!=='stock')await page.locator('.codex-habitat-history-rail button').last().click();
 await page.evaluate(()=>term.scrollToBottom());
 const scroll={before,after,dragged,bottom:await page.evaluate(()=>term.buffer.active.viewportY)};
 s.ws.close(1011);await page.waitForFunction(()=>window.term?.options?.scrollback===5000);const until=clock.now()+5000;while(s.connections<2&&clock.now()<until)await sleep(50);
 const info={engine,renderer,variant,repeat,logs,errors,initial,resized,connections:s.connections,input:s.inputs.join('').includes('MARKINPUT'),resizes:s.resizes,scroll,burstMs:+burstTime.toFixed(2),rafN:result.raf.length,frameP50:pct(result.raf,.50),frameP95:pct(result.raf,.95),frameP99:pct(result.raf,.99),frameMax:pct(result.raf,1),framesOver50:result.raf.filter(x=>x>50).length,scrollEvents:result.scroll,railMutations:result.updates,idleMutations:idleAfter.updates-idleBefore.updates,idleReads:idleAfter.reads-idleBefore.reads,layoutReads:result.layoutReads,cpuBefore,cpuAfter,totalMs:+totalMs.toFixed(2),bytes:s.bytes-bytesBefore,messages:s.messages-msgsBefore,inputMs:+inputMs.toFixed(2),renders:result.renders,parsed:result.parsed,buffer:result.buffer,base:result.base,canvases:result.canvases,pauses:s.pauses};
 assert.deepEqual(errors,[]);assert.ok(info.input&&info.connections===2&&info.resizes>0);assert.ok(scroll.after<scroll.before);
 console.log(JSON.stringify(info));await context.close();sessions.delete(id);return info;
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const engines=process.env.ENGINES?.split(',')||['webkit','chromium'];const results=[];
for(let e of engines){
 const browser=await pw[e].launch(e==='chromium'?{...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{}),headless:true,args:['--enable-webgl']}:{headless:true});
 try {
 for(let repeat=1;repeat<=Number(process.env.REPEATS||1);repeat++){
  for(let mode of (process.env.MODES||'webgl').split(','))for(let v of (process.env.VARIANTS||'old,opt').split(',')){
   results.push(await measure(browser,e,mode,v,repeat));if(process.env.RESULT_FILE)writeFileSync(process.env.RESULT_FILE,JSON.stringify(results,null,2));
  }
 }
 } finally {await browser.close();}
}
wss.close();server.close();rmSync(path,{recursive:true,force:true});})().catch(err=>{console.error(err);rmSync(path,{recursive:true,force:true});process.exit(1)});
