// Phones can't hover, so every tooltip in the game was out of reach on them (14 Dec 2026, owner: "a lot of my
// players use mobile... its very hard"; he chose "can't find or reach things"). On a touch screen, holding a
// finger on anything that has a tooltip shows it in a note at the bottom of the screen; the press that follows
// the hold is swallowed (it was a question, not a press). Computers never run this.
const STYLE = `
#hold-tip { position: fixed; left: 12px; right: 12px; bottom: max(14px, env(safe-area-inset-bottom, 0px)); z-index: 90; padding: 11px 14px;
  background: #0b111b; border: 1px solid #86e8ff; border-radius: 4px; font-size: 14px; line-height: 1.35; box-shadow: 0 8px 30px rgba(0,0,0,0.7);
  pointer-events: none; text-transform: none; letter-spacing: 0; color: #e8eef7; text-align: left; white-space: normal; }
#hold-tip[hidden] { display: none; }
@media (hover: none) and (pointer: coarse) { button, summary, label { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; } }`;

/** skip(el): true for things that already show their tooltip on screen (the phone Menu's rows, the All blocks list). */
export function installHoldTip(doc = document, skip = () => false) {
  if (!matchMedia('(hover: none) and (pointer: coarse)').matches) return;
  const st = doc.createElement('style'); st.textContent = STYLE; doc.head.append(st);
  let hold = null, ate = 0, tipTimer = 0, tip = null;
  const clear = () => { clearTimeout(hold?.t); hold = null; };
  const show = (el) => {
    if (!tip) { tip = doc.createElement('div'); tip.id = 'hold-tip'; tip.setAttribute('role', 'status'); }
    (el.closest('dialog[open]') || doc.body).append(tip); // an open window covers everything else on the page
    tip.textContent = el.title; tip.hidden = false;
    clearTimeout(tipTimer); tipTimer = setTimeout(() => { tip.hidden = true; }, Math.min(9000, 2500 + el.title.length * 45));
  };
  doc.addEventListener('pointerdown', (e) => {
    clear(); if (tip) tip.hidden = true;
    const el = e.pointerType === 'touch' && e.target.closest?.('[title]');
    if (!el || !el.title || skip(el)) return;
    hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { ate = Date.now(); hold = null; show(el); }, 550) };
  }, true);
  doc.addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) clear(); }, true);
  for (const ev of ['pointerup', 'pointercancel', 'scroll']) doc.addEventListener(ev, clear, true);
  doc.addEventListener('click', (e) => { if (Date.now() - ate < 700) { e.preventDefault(); e.stopPropagation(); ate = 0; } }, true);
  doc.addEventListener('contextmenu', (e) => { if (hold || Date.now() - ate < 1500) e.preventDefault(); });
}
