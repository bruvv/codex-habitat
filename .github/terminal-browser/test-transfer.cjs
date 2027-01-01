// Headless synthetic tests only. Never launch AppKit/browser processes on Darwin.
if (process.platform !== 'linux') throw Error('Run terminal browser tests on isolated Linux only.');
const assert = require('node:assert/strict');
const {mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {spawn, spawnSync} = require('node:child_process');
const {once} = require('node:events');
const http = require('node:http');
const net = require('node:net');
const {setTimeout: delay} = require('node:timers/promises');
const {WebSocketServer, WebSocket} = require(process.env.WS_MODULE || 'ws');
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const ttyd = process.env.TTYD_BIN || '/usr/local/bin/ttyd';
const client = resolve(process.env.HABITAT_CLIENT_HTML || '/usr/local/share/codex-habitat/ttyd-xterm6.html');
const data = Buffer.from([0,1,2,3,7,10,13,24,27,127,128,255,42,...Buffer.from('synthetic file\n漢🥼\n')]);
const expected = [...data];
const root = mkdtempSync(join(process.env.FIXTURE_TMPDIR || tmpdir(), 'habitat-transfer-'));
let proc, server, wss;
const connections = new Set();
const closeAll = () => {for (const s of connections) s.terminate();};
async function waitFor(fn, description, ms=20000) {
    const end = Date.now()+ms;
    while (Date.now()<end) {if (await fn()) return; await delay(50);}
    throw Error('Timed out: '+description);
}
async function port() {
    const s = net.createServer(); s.listen(0,'127.0.0.1'); await once(s,'listening');
    const p=s.address().port; await new Promise(r=>s.close(r)); return p;
}
function fileMatches(path) {return existsSync(path) && readFileSync(path).equals(data);}
async function fixture(browser, engine) {
    const work=join(root,engine); require('node:fs').mkdirSync(work);
    const upload=join(work,'source.bin'); writeFileSync(upload,data);
    writeFileSync(join(work,'zdownload.bin'),data); writeFileSync(join(work,'tdownload.bin'),data);
    const serverPort=await port();
    proc=spawn(ttyd,['--interface','127.0.0.1','--port',String(serverPort),'--writable','--index',client,
        '--client-option','rendererType=webgl','--client-option','enableZmodem=true','--client-option','enableTrzsz=true',
        '--client-option','scrollback=5000','--client-option','disableLeaveAlert=true','--','/bin/bash','--noprofile','--norc','-i'],
        {cwd:work,env:{...process.env,HISTFILE:'/dev/null',PS1:'FIXTURE> ',TERM:'xterm-256color'},stdio:['ignore','ignore','pipe']});
    let procLog=''; proc.stderr.on('data',d=>procLog=(procLog+d.toString()).slice(-4000));
    const backend=`http://127.0.0.1:${serverPort}`;
    await waitFor(async()=>{
        if(proc.exitCode!==null||proc.signalCode!==null)throw Error('ttyd exited: '+procLog);
        try{const response=await fetch(backend,{signal:AbortSignal.timeout(5000)});await response.arrayBuffer();return response.ok;}catch{return false;}
    },'ttyd');
    const prefix='/api/hassio_ingress/synthetic-dynamic-7d91/';
    let origin;
    const authorized=req=>req.url.startsWith(prefix)&&(req.headers.cookie||'').split(';').map(s=>s.trim()).includes('fixture=authorized');
    server=http.createServer((req,res)=>{
        if(!authorized(req)){res.writeHead(401).end();return;}
        const upstream=http.request(backend+'/'+req.url.slice(prefix.length),{headers:{...req.headers,'x-forwarded-prefix':prefix.slice(0,-1)}},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
        upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
    });
    wss=new WebSocketServer({noServer:true,handleProtocols:protocols=>protocols.has('tty')?'tty':false});
    server.on('upgrade',(req,socket,head)=>{
        if(!authorized(req)||req.headers.origin!==origin){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
        const up=new WebSocket(backend.replace('http:','ws:')+'/'+req.url.slice(prefix.length),'tty');connections.add(up);
        up.on('error',()=>socket.destroy());up.on('open',()=>wss.handleUpgrade(req,socket,head,down=>{
            connections.add(down);
            for(const [a,b] of [[up,down],[down,up]]){
                a.on('message',(msg,binary)=>{if(b.readyState===1)b.send(msg,{binary});});
                a.on('error',()=>{});a.on('close',()=>{connections.delete(a);if(b.readyState<=1)b.close();});
            }
        }));
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');origin=`http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(origin+prefix)).status,401);
    const context=await browser.newContext({acceptDownloads:true,viewport:{width:1100,height:720}});
    await context.addCookies([{name:'fixture',value:'authorized',url:origin}]);
    // Substitute only the OS picker with real, origin-private browser file handles.
    // This verifies the actual trzsz protocol without a human OS chooser.
    await context.addInitScript(async bytes=>{
        window.showOpenFilePicker=async()=>{
            const directory=await navigator.storage.getDirectory();
            const file=await directory.getFileHandle('tupload.bin',{create:true});
            const stream=await file.createWritable();await stream.write(new Uint8Array(bytes));await stream.close();
            return [file];
        };
        window.showDirectoryPicker=()=>navigator.storage.getDirectory();
    },expected);
    const page=await context.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(/\[ttyd\].*(could not|consume|error|enabled)/i.test(m.text()))console.log(engine,m.text().slice(0,300));});
    const scan=marker=>page.evaluate(m=>{
        const b=window.term?.buffer.active;if(!b)return false;
        for(let i=Math.max(0,b.length-80);i<b.length;i++) if(b.getLine(i)?.translateToString(true).includes(m))return true;
        return false;
    },marker);
    const idle=()=>waitFor(()=>page.evaluate(()=>{
        const t=window.term;if(!t||t.options.disableStdin)return false;
        const b=t.buffer.active;
        // A transfer progress line may leave text to the right of a new prompt.
        return b.getLine(b.baseY+b.cursorY)?.translateToString(true).startsWith('FIXTURE>');
    }),'new shell prompt and stdin enabled');
    const command=async cmd=>{await page.evaluate(text=>{term.focus();term.paste(text);},cmd);await page.keyboard.press('Enter');};
    const marker=async(name)=>{await command(`printf 'FIX%s\\n' '${name}'`);await waitFor(()=>scan('FIX'+name),name);};
    try {
        await page.goto(origin+prefix); await page.waitForFunction(()=>window.term?.element);
        await waitFor(()=>scan('FIXTURE>'),'shell ready');
        await marker('BEGIN');await idle();
        // Exercise xterm's browser clipboard event handlers without reading or
        // modifying the user's OS clipboard (the entire browser is synthetic).
        await page.evaluate(()=>{
            const clipboardData=new DataTransfer();
            clipboardData.setData('text/plain',"printf 'FIX%s\\n' 'CLIPBOARD'");
            // Firefox's synthetic ClipboardEvent constructor may discard the
            // supplied data; provide it on the fixture event, not the client.
            const event=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData});
            Object.defineProperty(event,'clipboardData',{value:clipboardData});
            term.focus();term.element.querySelector('textarea').dispatchEvent(event);
        });
        await page.keyboard.press('Enter');await waitFor(()=>scan('FIXCLIPBOARD'),'clipboard paste');await idle();
        const copied=await page.evaluate(()=>{
            const b=term.buffer.active;
            for(let i=0;i<b.length;i++) if(b.getLine(i)?.translateToString(true)==='FIXCLIPBOARD'){
                term.select(0,i,'FIXCLIPBOARD'.length);
                const clipboardData=new DataTransfer();
                const event=new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData});
                Object.defineProperty(event,'clipboardData',{value:clipboardData});
                term.element.dispatchEvent(event);
                const text=clipboardData.getData('text/plain');term.clearSelection();term.focus();return text;
            }
            return null;
        });
        assert.equal(copied,'FIXCLIPBOARD');
        await command('rz -y');
        await page.locator('.file-input').waitFor({state:'attached',timeout:15000});
        await page.locator('.file-input').setInputFiles({name:'zupload.bin',mimeType:'application/octet-stream',buffer:data});
        await waitFor(()=>fileMatches(join(work,'zupload.bin')),'ZMODEM upload');await idle();await marker('ZU');await idle();
        const downloading=page.waitForEvent('download',{timeout:15000});await command('sz zdownload.bin');
        const download=await downloading;assert.ok(readFileSync(await download.path()).equals(data),'ZMODEM download bytes');await idle();await marker('ZD');await idle();
        await command('trz -y');await waitFor(()=>fileMatches(join(work,'tupload.bin')),'trzsz upload');await idle();await marker('TU');await idle();
        await command('tsz tdownload.bin');
        await waitFor(()=>page.evaluate(async expected=>{
            try{const dir=await navigator.storage.getDirectory();const f=await (await dir.getFileHandle('tdownload.bin')).getFile();return JSON.stringify([...new Uint8Array(await f.arrayBuffer())])===JSON.stringify(expected);}catch{return false;}
        },expected),'trzsz download');await idle();await marker('TD');await idle();
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({engine,clipboardEvents:true,zmodemUpload:true,zmodemDownload:true,trzszUpload:true,trzszDownload:true,shellInputAfterEach:true,hostPicker:'OPFS shim',errors}));
    } catch (e) {
        console.error('Synthetic terminal trace:',await page.evaluate(()=>{const b=window.term?.buffer.active;if(!b)return '';return Array.from({length:Math.min(b.length,25)},(_,i)=>b.getLine(b.length-Math.min(b.length,25)+i)?.translateToString(true)).join('\n');}).catch(()=>''));
        console.error(procLog);throw e;
    } finally {await context.close();closeAll();wss.close();server.close();proc.kill('SIGTERM');await Promise.race([once(proc,'exit'),delay(1000)]);}
}
(async()=>{
    for(const command of ['rz','sz','trz','tsz']) assert.equal(spawnSync('sh',['-c',`command -v ${command}`]).status,0,command+' required');
    for(const engine of (process.env.ENGINES||'chromium,firefox').split(',')){
        const browser=await pw[engine].launch({headless:true});try{await fixture(browser,engine);}finally{await browser.close();}
    }
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>{closeAll();if(proc?.exitCode===null&&proc?.signalCode===null)proc.kill('SIGKILL');server?.close();rmSync(root,{recursive:true,force:true});});
