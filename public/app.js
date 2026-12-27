(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const IS_MOBILE = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 720;
  const MAX_CONCURRENCY = IS_MOBILE ? 4 : 6;
  const SMOOTH_LAMBDA = IS_MOBILE ? 16 : 14;

  const track = document.getElementById('track');
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });

  const state = {
    frames: [],
    images: [],
    loaded: [],
    targetProgress: 0,
    smoothProgress: 0,
    drawnIndex: -1,
    cssW: 0,
    cssH: 0,
    canvasW: 0,
    canvasH: 0,
    dpr: 1,
    lastTs: 0,
    rafId: 0,
    active: false,
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  /**
   * Progressive keyframe pyramid: first frame, last frame, then strides 16 -> 8 -> 4 -> 2 -> 1.
   * Ensures immediate smooth scrubbing from 0% to 100% before every frame finishes loading.
   */
  function buildLoadOrder(count) {
    const seen = new Set();
    const order = [];
    const push = (idx) => {
      if (idx >= 0 && idx < count && !seen.has(idx)) {
        seen.add(idx);
        order.push(idx);
      }
    };

    push(0);
    push(count - 1);
    for (const stride of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < count; i += stride) {
        push(i);
      }
    }
    return order;
  }

  /**
   * Resize canvas cleanly while ignoring tiny mobile browser URL-bar height shifts
   * so scrolling on iOS Safari / Android Chrome never flashes or stutters.
   */
  function resizeCanvas(force = false) {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width));
    const cssH = Math.max(1, Math.round(rect.height));

    if (!force && state.cssW === cssW && Math.abs(state.cssH - cssH) < 90) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));

    if (w !== state.canvasW || h !== state.canvasH || dpr !== state.dpr) {
      state.cssW = cssW;
      state.cssH = cssH;
      state.canvasW = w;
      state.canvasH = h;
      state.dpr = dpr;
      canvas.width = w;
      canvas.height = h;
      state.drawnIndex = -1;
      drawCurrentImmediate();
    }
  }

  function findNearestLoaded(targetIdx) {
    if (state.loaded[targetIdx]) return targetIdx;
    const total = state.frames.length;
    for (let offset = 1; offset < total; offset++) {
      if (targetIdx - offset >= 0 && state.loaded[targetIdx - offset]) {
        return targetIdx - offset;
      }
      if (targetIdx + offset < total && state.loaded[targetIdx + offset]) {
        return targetIdx + offset;
      }
    }
    return -1;
  }

  function drawCover(img) {
    const cw = state.canvasW;
    const ch = state.canvasH;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (!iw || !ih) return;

    const canvasRatio = cw / ch;
    const imgRatio = iw / ih;
    let drawW;
    let drawH;
    let dx;
    let dy;

    if (canvasRatio > imgRatio) {
      drawW = cw;
      drawH = cw / imgRatio;
      dx = 0;
      dy = (ch - drawH) * 0.5;
    } else {
      drawH = ch;
      drawW = ch * imgRatio;
      dx = (cw - drawW) * 0.5;
      dy = 0;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  function drawCurrentImmediate() {
    const total = state.frames.length;
    if (total === 0) return;
    const idealIdx = clamp(Math.round(state.smoothProgress * (total - 1)), 0, total - 1);
    const drawableIdx = findNearestLoaded(idealIdx);
    if (drawableIdx !== -1 && drawableIdx !== state.drawnIndex) {
      const img = state.images[drawableIdx];
      if (img) {
        drawCover(img);
        state.drawnIndex = drawableIdx;
      }
    }
  }

  function readScrollProgress() {
    const rect = track.getBoundingClientRect();
    const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
    return clamp(-rect.top / maxScroll, 0, 1);
  }

  function wakeLoop() {
    if (!state.active) {
      state.active = true;
      state.lastTs = 0;
      state.rafId = requestAnimationFrame(tick);
    }
  }

  function tick(ts) {
    if (!state.lastTs) state.lastTs = ts;
    const dt = Math.min((ts - state.lastTs) / 1000, 0.05);
    state.lastTs = ts;

    let settled = false;
    if (prefersReducedMotion) {
      state.smoothProgress = state.targetProgress;
      settled = true;
    } else {
      const factor = 1 - Math.exp(-SMOOTH_LAMBDA * dt);
      state.smoothProgress += (state.targetProgress - state.smoothProgress) * factor;
      if (Math.abs(state.targetProgress - state.smoothProgress) < 0.00012) {
        state.smoothProgress = state.targetProgress;
        settled = true;
      }
    }

    drawCurrentImmediate();

    if (settled) {
      state.active = false;
      state.rafId = 0;
      return;
    }

    state.rafId = requestAnimationFrame(tick);
  }

  function loadFrame(index, attempt = 0) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      const commit = () => {
        state.images[index] = img;
        state.loaded[index] = true;

        const total = state.frames.length;
        const idealIdx = total > 0 ? clamp(Math.round(state.smoothProgress * (total - 1)), 0, total - 1) : 0;
        if (index === 0 || state.drawnIndex === -1 || Math.abs(index - idealIdx) < Math.abs(state.drawnIndex - idealIdx)) {
          state.drawnIndex = -1;
          drawCurrentImmediate();
        }
        resolve();
      };

      const fail = () => {
        if (attempt < 2) {
          setTimeout(() => loadFrame(index, attempt + 1).then(resolve), 250 * (attempt + 1));
        } else {
          resolve();
        }
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(commit).catch(commit);
        } else {
          commit();
        }
      };
      img.onerror = fail;
      img.src = state.frames[index].url;
    });
  }

  async function preloadFrames() {
    const queue = buildLoadOrder(state.frames.length);
    let cursor = 0;

    async function worker() {
      while (cursor < queue.length) {
        const idx = queue[cursor++];
        await loadFrame(idx);
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(MAX_CONCURRENCY, queue.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  async function init() {
    resizeCanvas(true);

    window.addEventListener(
      'scroll',
      () => {
        state.targetProgress = readScrollProgress();
        wakeLoop();
      },
      { passive: true }
    );

    window.addEventListener('resize', () => {
      resizeCanvas(false);
      state.targetProgress = readScrollProgress();
      wakeLoop();
    });

    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        resizeCanvas(true);
        state.targetProgress = readScrollProgress();
        wakeLoop();
      }, 120);
    });

    const res = await fetch('/api/frames');
    if (!res.ok) return;
    const data = await res.json();
    if (!data.frames || data.frames.length === 0) return;

    state.frames = data.frames;
    state.images = new Array(data.frames.length);
    state.loaded = new Array(data.frames.length).fill(false);

    state.targetProgress = readScrollProgress();
    state.smoothProgress = state.targetProgress;

    await preloadFrames();
  }

  init();
})();
