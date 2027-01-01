// Work only on the extracted, pinned ttyd page. No browser dependency at runtime.
import {readFileSync, writeFileSync} from 'node:fs';

const [path, scrollback] = process.argv.slice(2);
if (!path || !/^\d+$/.test(scrollback || '') || Number(scrollback) < 1000 || Number(scrollback) > 50000) {
  throw new Error('Invalid terminal client arguments.');
}
const source = readFileSync(path, 'utf8');
if (!source.includes('</html>') || source.split('</head>').length !== 2 ||
    source.split('</body>').length !== 2 || source.includes('codex-habitat-history-rail-script')) {
  throw new Error('Unexpected ttyd HTML; leaving the stock client available.');
}
const stylesheet = `#terminal-container{padding-right:34px!important}
.codex-habitat-history-rail{position:fixed;z-index:1000;top:6px;right:4px;bottom:6px;width:28px;display:flex;flex-direction:column;gap:4px;padding:2px;box-sizing:border-box;background:#20242d;border-left:1px solid #63543a}
.codex-habitat-history-rail button{height:25px;padding:0;border:1px solid #6b5734;border-radius:5px;background:#3a3225;color:#f6c66f;font:700 17px/1 sans-serif}
.codex-habitat-history-track{position:relative;flex:1;min-height:44px;border-radius:6px;background:#15191f;touch-action:none;cursor:ns-resize}
.codex-habitat-history-thumb{position:absolute;left:3px;right:3px;top:3px;height:48px;border-radius:5px;background:#e6a23c;box-shadow:inset 0 0 0 1px rgba(255,255,255,.4)}`;
const script = readFileSync(new URL('./terminal-history-rail.js', import.meta.url), 'utf8');
// Keep the same native ttyd scrollback preference and initial browser default.
const html = source.replace('fontSize:13,', `scrollback:${scrollback},fontSize:13,`)
  .replace('</head>', () => `<style id="codex-habitat-history-rail-style">${stylesheet}</style></head>`)
  .replace('</body>', () => `<script id="codex-habitat-history-rail-script">${script}</script></body>`);
writeFileSync(path, html);
