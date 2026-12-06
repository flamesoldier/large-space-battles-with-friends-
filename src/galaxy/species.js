// 3.0 species portraits on the galaxy page (owner, 7 Dec 2026: "when they spawn in they get a portrait that will just be
// blank and a random aliens species name they can rename the species and upload a picture for what the alien looks
// like that other players could see").
//
// Before a picture leaves the player's browser it is drawn onto a canvas and saved again as a small WebP (or JPEG where
// a browser can't make WebP), cropped to a square of PORTRAIT_PX: only the picture's pixels go, never the original file,
// and the server checks the result again (server.mjs, "species portraits").

export const PORTRAIT_PX = 256;
const MAX_BYTES = 60 * 1024;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Where a species' picture comes from, or null if it has none (natives never do). */
export function portraitSrc(world, key) {
  const img = world.species?.[key]?.img;
  if (!img) return null;
  if (img.startsWith('data:image/')) return img; // hot-seat page: kept in the saved game
  if (!/^[0-9a-f]{12}\.(png|jpg|webp)$/.test(img) || !/^p\d+$/.test(key)) return null;
  return `/api/portrait/${key}/${img}`;
}

/** A portrait box: the picture, or the blank frame every species starts with. size in px. */
export function portraitHTML(world, key, size = 40, title = '') {
  const src = portraitSrc(world, key);
  const t = title ? ` title="${esc(title)}"` : '';
  if (src) return `<span class="portrait" style="width:${size}px;height:${size}px"${t}><img alt="" src="${esc(src)}" loading="lazy" decoding="async"></span>`;
  return `<span class="portrait blank" style="width:${size}px;height:${size}px"${t}><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 7c-6.6 0-11 4.9-11 11.2 0 6.9 5.4 14.8 11 14.8s11-7.9 11-14.8C31 11.9 26.6 7 20 7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.5 2.5"/><text x="20" y="25" text-anchor="middle" font-size="11" fill="currentColor">?</text></svg></span>`;
}

const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));

/**
 * Shrink and re-save a picture the player chose: centre-cropped to a square, PORTRAIT_PX a side, WebP (else JPEG), as
 * small as needed to stay under MAX_BYTES. Resolves { base64, dataUrl, bytes } or rejects with a message for the player.
 */
export async function shrinkPicture(file) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Pick a picture (PNG, JPEG, WebP or GIF).');
  if (file.size > 25 * 1024 * 1024) throw new Error('That file is too big: pick a picture under 25 MB.');
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch {
    bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('That picture couldn\'t be read.')); im.src = URL.createObjectURL(file); });
  }
  const w = bmp.width, h = bmp.height, s = Math.min(w, h);
  if (!(s > 0)) throw new Error('That picture couldn\'t be read.');
  const c = document.createElement('canvas');
  c.width = c.height = PORTRAIT_PX;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (w - s) / 2, (h - s) / 2, s, s, 0, 0, PORTRAIT_PX, PORTRAIT_PX);
  bmp.close?.();
  let blob = null;
  for (const q of [0.86, 0.75, 0.6, 0.45, 0.3]) {
    blob = await toBlob(c, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', q);
    if (blob && blob.size <= MAX_BYTES) break;
  }
  if (!blob || blob.size > MAX_BYTES) throw new Error('That picture couldn\'t be made small enough. Try another one.');
  const dataUrl = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  return { base64: String(dataUrl).split(',')[1], dataUrl: String(dataUrl), bytes: blob.size };
}
