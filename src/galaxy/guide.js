// The guided tutorial's spotlight (owner, 11 Dec 2026: "a proper tutorial one that guides the player through
// each click like glows yellows on what they need to press"). Pure page code, shared by the galaxy page and the
// ship designer (which runs in its own frame and shows its own part of the tour).
//
// One step at a time: everything is dimmed except a glowing yellow ring round what to press (a page element, a
// stretch of the designer's grid or a world on the map), with a speech bubble beside it. Clicks go through to
// the page as normal; the pages work out which step the player is on from what's on screen, so going back,
// cancelling a dialog or doing things in another order never leaves the tour stuck.
//
// A step: { key, rect: () => DOMRect-like | null, round, title, html, count, buttons: [{ label, go, primary }],
// skip: () => void | null, light (a lighter dim), avoid: () => rect the bubble mustn't cover }. rect null = no ring, the bubble in the middle of the screen.

const STYLE = `
.lsb-guide { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: inherit; }
.lsb-guide[hidden] { display: none; }
.lsb-guide .g-dim { position: fixed; inset: 0; background: rgba(2, 4, 10, 0.55); }
.lsb-guide .g-hole { position: fixed; border: 3px solid #ffd23f; border-radius: 8px;
  box-shadow: 0 0 0 9999px rgba(2, 4, 10, 0.55), 0 0 14px 3px rgba(255, 210, 63, 0.75), inset 0 0 12px rgba(255, 210, 63, 0.35);
  transition: left 0.18s, top 0.18s, width 0.18s, height 0.18s, border-radius 0.18s; }
.lsb-guide .g-hole::after { content: ''; position: absolute; inset: -9px; border-radius: inherit; border: 2px solid rgba(255, 210, 63, 0.9);
  animation: lsb-guide-pulse 1.3s ease-out infinite; }
.lsb-guide .g-hole.round, .lsb-guide .g-hole.round::after { border-radius: 50%; }
.lsb-guide .g-hole.light { box-shadow: 0 0 0 9999px rgba(2, 4, 10, 0.22), 0 0 14px 3px rgba(255, 210, 63, 0.75), inset 0 0 12px rgba(255, 210, 63, 0.35); }
@keyframes lsb-guide-pulse { 0% { opacity: 0.95; transform: scale(0.96); } 100% { opacity: 0; transform: scale(1.25); } }
@media (prefers-reduced-motion: reduce) { .lsb-guide .g-hole::after { animation: none; opacity: 0.6; } .lsb-guide .g-hole { transition: none; } }
.lsb-guide .g-bubble { position: fixed; pointer-events: auto; width: min(380px, calc(100vw - 20px)); box-sizing: border-box;
  background: #0d1420; color: #e8eef8; border: 2px solid #ffd23f; border-radius: 10px; padding: 14px 16px 12px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6), 0 0 18px rgba(255, 210, 63, 0.25); font-size: 14px; line-height: 1.5;
  text-transform: none; letter-spacing: normal; max-height: calc(100vh - 20px); overflow: auto; }
.lsb-guide .g-count { font-size: 10.5px; letter-spacing: 0.14em; text-transform: uppercase; color: #ffd23f; font-weight: 700; margin-bottom: 4px; }
.lsb-guide .g-title { font-size: 16px; font-weight: 700; margin: 0 0 6px; color: #fff; }
.lsb-guide .g-text p { margin: 0 0 8px; }
.lsb-guide .g-text b { color: #ffe38a; }
.lsb-guide .g-text .g-done { color: #8fe08f; font-weight: 700; }
.lsb-guide .g-btns { display: flex; gap: 8px; align-items: center; justify-content: flex-end; margin-top: 10px; flex-wrap: wrap; }
.lsb-guide .g-btns button { font: 600 12.5px inherit; font-family: inherit; letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer;
  padding: 8px 14px; border-radius: 4px; border: 1px solid #3a4a62; background: #16202f; color: #e8eef8; }
.lsb-guide .g-btns button.primary { background: #ffd23f; border-color: #ffd23f; color: #141008; }
.lsb-guide .g-btns .g-skip { margin-right: auto; background: none; border: none; color: #8d9bb0; padding: 8px 2px; text-decoration: underline; font-weight: 500; }
@media (max-width: 640px) { .lsb-guide .g-bubble { font-size: 13.5px; padding: 12px 13px 10px; } }
`;

export function makeGuide(doc = document, reveal = null) { // reveal(el): bring a step's target on screen first (phones: it may be behind the Menu or the folded panel)
  if (!doc.getElementById('lsb-guide-style')) {
    const s = doc.createElement('style'); s.id = 'lsb-guide-style'; s.textContent = STYLE; doc.head.append(s);
  }
  const el = doc.createElement('div');
  el.className = 'lsb-guide'; el.hidden = true;
  el.innerHTML = '<div class="g-dim"></div><div class="g-hole"></div><div class="g-bubble" role="dialog" aria-live="polite"><div class="g-count"></div><div class="g-title"></div><div class="g-text"></div><div class="g-btns"></div></div>';
  doc.body.append(el);
  const dim = el.querySelector('.g-dim'), hole = el.querySelector('.g-hole'), bub = el.querySelector('.g-bubble');
  let step = null, shownKey = '', scrolled = '', lastRect = null;

  function host() {
    // A modal <dialog> sits in the browser's top layer and makes the rest of the page inert, so while one is open
    // the spotlight lives inside it (fixed positioning still measures from the window).
    let m = null;
    try { m = doc.querySelector('dialog:modal'); } catch { m = doc.querySelector('dialog[open]'); }
    const want = m || doc.body;
    if (el.parentNode !== want) want.append(el);
  }
  function render() {
    shownKey = step.key + '|' + step.html + '|' + (step.buttons || []).map((b) => b.label).join();
    el.querySelector('.g-count').textContent = step.count || '';
    el.querySelector('.g-title').textContent = step.title || '';
    el.querySelector('.g-text').innerHTML = step.html || '';
    const btns = el.querySelector('.g-btns');
    btns.innerHTML = '';
    if (step.skip) {
      const b = doc.createElement('button'); b.className = 'g-skip'; b.textContent = 'Skip tutorial';
      b.addEventListener('click', () => step?.skip?.()); btns.append(b);
    }
    for (const o of step.buttons || []) {
      const b = doc.createElement('button'); b.textContent = o.label; if (o.primary) b.className = 'primary';
      b.addEventListener('click', () => o.go()); btns.append(b);
    }
  }
  function place(r) {
    const vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight, gap = 16, m = 10;
    const bw = bub.offsetWidth, bh = bub.offsetHeight;
    let left, top;
    if (!r) { left = (vw - bw) / 2; top = Math.max(m, (vh - bh) / 2); }
    else {
      const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
      const clampX = (x) => Math.max(m, Math.min(vw - bw - m, x)), clampY = (y) => Math.max(m, Math.min(vh - bh - m, y));
      const tries = [
        () => r.bottom + gap + bh <= vh - m && [clampX(cx - bw / 2), r.bottom + gap],
        () => r.top - gap - bh >= m && [clampX(cx - bw / 2), r.top - gap - bh],
        () => r.right + gap + bw <= vw - m && [r.right + gap, clampY(cy - bh / 2)],
        () => r.left - gap - bw >= m && [r.left - gap - bw, clampY(cy - bh / 2)],
      ];
      let got = null;
      for (const t of tries) { got = t(); if (got) break; }
      // Nowhere beside it (a big target on a small screen): dock at the edge furthest from it.
      if (!got) got = [clampX(cx - bw / 2), cy < vh / 2 ? vh - bh - m : m];
      [left, top] = got;
    }
    bub.style.left = `${Math.round(left)}px`; bub.style.top = `${Math.round(top)}px`;
  }

  return {
    get active() { return !!step; },
    get key() { return step?.key || ''; },
    /** Show a step (or update the one shown: the same key keeps the ring where it is). */
    set(s) {
      const changed = !step || step.key !== s.key;
      step = s;
      if (changed) scrolled = '';
      el.hidden = false;
    },
    hide() { step = null; el.hidden = true; shownKey = ''; },
    /** Call every frame: follows the target as the page moves, scrolls it into view once. */
    tick() {
      if (!step) return;
      host();
      const key = step.key + '|' + step.html + '|' + (step.buttons || []).map((b) => b.label).join();
      if (key !== shownKey) render();
      if (reveal && step.el) { try { reveal(step.el()); } catch { /* not in the page */ } }
      let r = step.rect ? step.rect() : null;
      if (r && step.el && scrolled !== step.key) {
        scrolled = step.key;
        try { step.el().scrollIntoView({ block: 'nearest', inline: 'center' }); } catch { /* not in the page */ }
        r = step.rect();
      }
      if (r && (r.width <= 0 || r.height <= 0)) r = null;
      if (step.rect && !r && step.hideWithout) { el.hidden = true; return; }
      el.hidden = false;
      dim.hidden = !!r;
      hole.hidden = !r;
      if (r) {
        const pad = step.pad ?? 6;
        hole.classList.toggle('round', !!step.round);
        hole.classList.toggle('light', !!step.light);
        const L = r.left - pad, T = r.top - pad, Wd = r.right - r.left + 2 * pad, Hd = r.bottom - r.top + 2 * pad;
        if (!lastRect || Math.abs(lastRect[0] - L) + Math.abs(lastRect[1] - T) + Math.abs(lastRect[2] - Wd) + Math.abs(lastRect[3] - Hd) > 0.5) {
          lastRect = [L, T, Wd, Hd];
          Object.assign(hole.style, { left: `${L}px`, top: `${T}px`, width: `${Wd}px`, height: `${Hd}px` });
        }
      } else lastRect = null;
      // step.avoid: a bigger area the bubble mustn't cover (the whole ship while placing blocks on it).
      const a = r && step.avoid ? step.avoid() : null;
      place(a ? { left: Math.min(r.left, a.left), top: Math.min(r.top, a.top), right: Math.max(r.right, a.right), bottom: Math.max(r.bottom, a.bottom) } : r);
    },
    el,
  };
}

/** The bounding box of an element, or null if it isn't on screen. */
export function rectOf(e) {
  if (!e || !e.isConnected) return null;
  const r = e.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const st = getComputedStyle(e);
  if (st.visibility === 'hidden' || st.display === 'none') return null;
  return r;
}
