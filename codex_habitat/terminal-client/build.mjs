import {build} from 'esbuild';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const [upstream, output] = process.argv.slice(2);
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
writeFileSync(output, `<!doctype html><html lang="en"><head><meta charset="UTF-8">
<meta name="codex-habitat-xterm" content="6.0.0"><meta name="apple-mobile-web-app-capable" content="yes">
<title>ttyd - Terminal</title><link rel="icon" type="image/png" href="data:image/png;base64,${favicon}">
<style>${css.replace(/<\/style/gi, '<\\/style')}</style></head>
<body><script>${js.replace(/<\/script/gi, '<\\/script')}</script>
<script type="text/plain" id="third-party-notices">${notices.join('\n\n').replace(/<\/script/gi, '<\\/script')}</script></body></html>`);
