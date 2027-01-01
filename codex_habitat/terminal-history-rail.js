(() => {
  function mount() {
    if (document.getElementById('codex-habitat-history-rail')) return true;
    const term = window.term;
    if (!term?.element) return false;
    const rail = document.createElement('div');
    const up = document.createElement('button');
    const down = document.createElement('button');
    const track = document.createElement('div');
    const thumb = document.createElement('div');
    rail.id = 'codex-habitat-history-rail';
    rail.className = 'codex-habitat-history-rail';
    up.type = down.type = 'button';
    up.textContent = '↑';
    down.textContent = '↓';
    up.setAttribute('aria-label', 'Scroll terminal history up');
    down.setAttribute('aria-label', 'Scroll terminal history down');
    track.className = 'codex-habitat-history-track';
    thumb.className = 'codex-habitat-history-thumb';
    track.appendChild(thumb);
    rail.append(up, track, down);
    document.body.appendChild(rail);

    let scheduled = false;
    let geometry;
    let lastHeight = -1;
    let lastOffset = -1;
    const buffer = () => term.buffer.active;
    const sendWheel = delta => term.element?.dispatchEvent(
      new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: delta })
    );
    function draw() {
      scheduled = false;
      geometry ??= track.getBoundingClientRect();
      const h = geometry.height;
      if (h <= 0) return;
      const b = buffer();
      const th = Math.min(h, Math.max(28, Math.round(h * term.rows / Math.max(b.length, 1))));
      const offset = Math.round(b.baseY ? (h - th) * b.viewportY / b.baseY : 0);
      if (th !== lastHeight) {
        thumb.style.height = th + 'px';
        lastHeight = th;
      }
      if (offset !== lastOffset) {
        thumb.style.transform = 'translateY(' + offset + 'px)';
        lastOffset = offset;
      }
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(draw);
    }
    function onResize() {
      geometry = undefined;
      schedule();
    }

    function scroll(delta) {
      if (buffer().baseY) term.scrollLines(delta);
      else sendWheel(delta < 0 ? -360 : 360);
      schedule();
    }
    up.addEventListener('click', () => scroll(-20));
    down.addEventListener('click', () => scroll(20));

    let pointer = null;
    let moveY = null;
    let moveScheduled = false;
    function move(y) {
      geometry ??= track.getBoundingClientRect();
      if (geometry.height <= 0) return;
      const fraction = Math.max(0, Math.min(1, (y - geometry.top) / geometry.height));
      const b = buffer();
      if (b.baseY) term.scrollLines(Math.round(fraction * b.baseY) - b.viewportY);
      else sendWheel(fraction < 0.5 ? -360 : 360);
      schedule();
    }
    function flushMove() {
      moveScheduled = false;
      if (pointer === null || moveY === null) return;
      const y = moveY;
      moveY = null;
      move(y);
    }
    track.addEventListener('pointerdown', e => {
      if (pointer !== null || e.button !== 0) return;
      pointer = e.pointerId;
      track.setPointerCapture(pointer);
      geometry = undefined;
      move(e.clientY);
      e.preventDefault();
    });
    track.addEventListener('pointermove', e => {
      if (e.pointerId !== pointer) return;
      moveY = e.clientY;
      if (!moveScheduled) {
        moveScheduled = true;
        requestAnimationFrame(flushMove);
      }
    });
    track.addEventListener('pointerup', e => {
      if (e.pointerId !== pointer) return;
      flushMove();
      pointer = null;
    });
    const cancel = e => {
      if (e.pointerId === pointer) {
        pointer = null;
        moveY = null;
      }
    };
    track.addEventListener('pointercancel', cancel);
    track.addEventListener('lostpointercapture', cancel);
    term.onScroll(schedule);
    term.onWriteParsed(schedule);
    term.onResize(onResize);
    window.addEventListener('resize', onResize);
    if (typeof ResizeObserver === 'function') new ResizeObserver(onResize).observe(track);
    schedule();
    return true;
  }
  // ttyd opens xterm after its asynchronous token request. Wait for the DOM
  // mount (even on slow links) rather than polling an arbitrary time limit.
  if (!mount()) {
    const observer = new MutationObserver(() => {
      if (mount()) observer.disconnect();
    });
    observer.observe(document.body, {childList:true, subtree:true});
  }
})();
