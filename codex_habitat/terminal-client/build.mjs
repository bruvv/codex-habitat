import {build} from 'esbuild';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';

const [upstream] = process.argv.slice(2);
const src = join(upstream, 'html/src');
const moduleDir = resolve('node_modules');
const result = await build({
    entryPoints: [join(src, 'index.tsx')], bundle: true, minify: true,
    outfile: 'terminal.js', write: false, platform: 'browser', format: 'iife',
    target: ['safari16', 'chrome100', 'firefox100'], nodePaths: [moduleDir],
    // trzsz also ships a Node CLI path. It is not executed in the browser.
    external: ['child_process'],
    loader: {'.scss': 'css'}, define: {'process.env.NODE_ENV': '"production"'},
    tsconfigRaw: {compilerOptions: {experimentalDecorators: true, jsxFactory: 'h'}},
    legalComments: 'inline',
});
const js = result.outputFiles.find(file => file.path.endsWith('.js')).text;
const css = result.outputFiles.find(file => file.path.endsWith('.css')).text;
const favicon = readFileSync(join(src, 'favicon.png')).toString('base64');
// Keep upstream and dependency notices alongside the self-contained page.
const notices = ['ttyd 1.7.7\n' + readFileSync(join(upstream, 'LICENSE'), 'utf8')];
const packages = readdirSync(moduleDir).flatMap(name => name.startsWith('@')
    ? readdirSync(join(moduleDir, name)).map(pkg => name + '/' + pkg) : [name]);
for (const name of packages) {
    if (name.startsWith('.') || name.startsWith('@esbuild/') || name === 'esbuild') continue;
    const path = join(moduleDir, name);
    for (const file of readdirSync(path).filter(name => /^licen[cs]e(\.|$)/i.test(name))) {
        notices.push(name + '\n' + readFileSync(join(path, file), 'utf8'));
    }
}
const rail = readFileSync(new URL('./terminal-history-rail.js', import.meta.url), 'utf8');
const railCss = `#terminal-container{padding-right:34px!important}
.codex-habitat-history-rail{position:fixed;z-index:1000;top:6px;right:4px;bottom:6px;width:28px;display:flex;flex-direction:column;gap:4px;padding:2px;box-sizing:border-box;background:#20242d;border-left:1px solid #63543a}
.codex-habitat-history-rail button{height:25px;padding:0;border:1px solid #6b5734;border-radius:5px;background:#3a3225;color:#f6c66f;font:700 17px/1 sans-serif}
.codex-habitat-history-track{position:relative;flex:1;min-height:44px;border-radius:6px;background:#15191f;touch-action:none;cursor:ns-resize}
.codex-habitat-history-thumb{position:absolute;left:3px;right:3px;top:3px;height:48px;border-radius:5px;background:#e6a23c;box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}`;
const html = Buffer.from(`<!doctype html><html lang="en"><head><meta charset="UTF-8">
<meta name="codex-habitat-xterm" content="6.0.0"><meta name="apple-mobile-web-app-capable" content="yes">
<title>ttyd - Terminal</title><link rel="icon" type="image/png" href="data:image/png;base64,${favicon}">
<style>${css.replace(/<\/style/gi, '<\\/style')}</style><style id="codex-habitat-history-rail-style">${railCss}</style></head>
<body><script>${js.replace(/<\/script/gi, '<\\/script')}</script>
<script type="text/plain" id="third-party-notices">${notices.join('\n\n').replace(/<\/script/gi, '<\\/script')}</script><script id="codex-habitat-history-rail-script">${rail}</script></body></html>`);
// The unmodified ttyd native HTTP handler serves this gzip array directly.
const compressed = gzipSync(html, {level: 9});
const lines = [];
for (let i=0; i<compressed.length; i+=12) {
    lines.push([...compressed.subarray(i,i+12)].map(byte => `0x${byte.toString(16).padStart(2, "0")}`).join(", "));
}
writeFileSync(join(upstream, "src/html.h"), `unsigned char index_html[] = {\n  ${lines.join(",\n  ")}\n};\nunsigned int index_html_len = ${compressed.length};\nunsigned int index_html_size = ${html.length};\n`);
