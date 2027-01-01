import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';

const root = resolve('codex_habitat');
const source = readFileSync(join(root, 'terminal-history-rail.js'), 'utf8');

function fixture({baseY = 500, late = false} = {}) {
  const elements = [];
  let reads = 0, writes = 0, height = 400;
  const frames = [], timers = [], handlers = {}, windows = {}, wheel = [];
  const buffer = {baseY, viewportY:baseY, length:baseY+40};
  function element(tag) {
    const listeners = {};
    const el = {tag, children:[], listeners, style:new Proxy({}, {
      set(obj,key,value) { if (obj[key] !== value) writes++; obj[key] = value; return true; }
    }), appendChild(child) {this.children.push(child);},append(...children){this.children.push(...children)},
    setAttribute(){}, addEventListener(name,fn){listeners[name]=fn},setPointerCapture(){},
    getBoundingClientRect(){reads++;return {height,top:10}},dispatchEvent(event){wheel.push(event.deltaY)}};
    elements.push(el);
    return el;
  }
  const term = {
    rows:40, element:element('terminal'), buffer:{active:buffer},
    scrollLines(delta){buffer.viewportY=Math.max(0,Math.min(buffer.baseY,buffer.viewportY+delta));handlers.scroll?.()},
    onScroll(fn){handlers.scroll=fn},onWriteParsed(fn){handlers.parse=fn},onResize(fn){handlers.resize=fn},
  };
  const doc = {body:element('body'),createElement:element,getElementById(id){return elements.find(e=>e.id===id)}};
  let resize, mounted, disconnected=false;
  const ctx = {window:{term:late?undefined:term,addEventListener(n,f){windows[n]=f}},document:doc,
    requestAnimationFrame(fn){frames.push(fn)},setTimeout(fn){timers.push(fn)},
    ResizeObserver:class {constructor(fn){resize=fn}observe(){}},
    MutationObserver:class {constructor(fn){mounted=fn}observe(){}disconnect(){disconnected=true}},
    WheelEvent:class {constructor(_,opts){Object.assign(this,opts)}},
  };
  const mount = () => runInNewContext(source,ctx);
  const frame = () => {const batch=frames.splice(0);for(const cb of batch)cb()};
  const track = () => elements.find(e=>e.className==='codex-habitat-history-track');
  const thumb = () => elements.find(e=>e.className==='codex-habitat-history-thumb');
  const buttons = () => elements.filter(e=>e.tag==='button');
  const event = (pointerId,clientY,button=0)=>({pointerId,clientY,button,preventDefault(){}});
  return {mount,frame,track,thumb,buttons,buffer,handlers,windows,frames,timers,wheel,event,
    count:()=>({reads,writes,elements:elements.length}),resize(h){height=h;resize()},loadTerminal(){ctx.window.term=term;mounted()},disconnected:()=>disconnected};
}

test('updates are frame-coalesced with cached geometry, no idle polling or redundant styles',()=>{
  const f=fixture();f.mount();f.frame();
  const start=f.count();
  assert.equal(start.reads,1);
  assert.equal(f.timers.length,0);
  assert.equal(start.writes,2);
  for(let i=0;i<2000;i++){f.handlers.scroll();f.handlers.parse()}
  assert.equal(f.frames.length,1);
  f.frame();
  assert.deepEqual(f.count(),start);
  f.buffer.viewportY=100;f.handlers.scroll();f.frame();
  assert.equal(f.count().reads,1);
  assert.equal(f.count().writes,3);
  assert.equal(f.thumb().style.transform,'translateY(74px)');
  f.resize(300);f.frame();
  assert.equal(f.count().reads,2);
  f.mount();assert.equal(f.count().elements,start.elements);
});

test('late xterm initialization attaches the rail once without polling',()=>{
  const f=fixture({late:true});f.mount();assert.equal(f.frames.length,0);
  assert.equal(f.timers.length,0);f.loadTerminal();f.frame();
  assert.ok(f.track());assert.equal(f.disconnected(),true);
});

test('buttons and coalesced drag scroll history; cancellation does not scroll',()=>{
  const f=fixture();f.mount();f.frame();
  f.buttons()[0].listeners.click();assert.equal(f.buffer.viewportY,480);
  f.buttons()[1].listeners.click();assert.equal(f.buffer.viewportY,500);
  const t=f.track().listeners;
  t.pointerdown(f.event(1,110));assert.equal(f.buffer.viewportY,125);
  for(let i=0;i<100;i++)t.pointermove(f.event(1,110+i));
  assert.equal(f.buffer.viewportY,125);
  f.frame();assert.equal(f.buffer.viewportY,249);
  t.pointermove(f.event(1,310));t.pointerup(f.event(1,310));assert.equal(f.buffer.viewportY,375);
  t.pointerdown(f.event(2,10));t.pointermove(f.event(2,410));t.pointercancel(f.event(2,410));f.frame();
  assert.equal(f.buffer.viewportY,0);
});

test('when browser scrollback is empty the buttons still forward wheel events for tmux',()=>{
  const f=fixture({baseY:0});f.mount();f.frame();
  f.buttons()[0].listeners.click();f.buttons()[1].listeners.click();
  const t=f.track().listeners;t.pointerdown(f.event(1,20));
  for(let i=0;i<10;i++)t.pointermove(f.event(1,380));
  f.frame();t.pointerup(f.event(1,380));
  assert.deepEqual(f.wheel,[-360,360,-360,360]);
});

test('injects one validated rail into ttyd HTML, rejects invalid or duplicate input',()=>{
  const dir=mkdtempSync(join(tmpdir(),'habitat-rail-'));
  const path=join(dir,'terminal.html');
  const original='<html><head></head><body><script>window.o={fontSize:13,}</script></body></html>';
  const prepare=(scrollback='5000')=>spawnSync(process.execPath,[join(root,'prepare-terminal-client.mjs'),path,scrollback],{encoding:'utf8'});
  try {
    writeFileSync(path,original);
    assert.equal(prepare().status,0);
    const html=readFileSync(path,'utf8');
    assert.match(html,/scrollback:5000,fontSize:13,/);
    assert.ok(html.includes(source));
    assert.equal((html.match(/<script id="codex-habitat-history-rail-script">/g)||[]).length,1);
    assert.notEqual(prepare().status,0);
    assert.equal(readFileSync(path,'utf8'),html);
    writeFileSync(path,'invalid');
    assert.notEqual(prepare().status,0);
    assert.equal(readFileSync(path,'utf8'),'invalid');
    writeFileSync(path,original);
    assert.notEqual(prepare('50001').status,0);
    assert.equal(readFileSync(path,'utf8'),original);
  } finally {rmSync(dir,{recursive:true,force:true})}
});
