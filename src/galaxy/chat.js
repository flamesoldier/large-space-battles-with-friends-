// The chat window (owner, 17 Dec 2026): Everyone, and a private chat with each player. Online only. The server sends
// each player just their own conversations (server/chat.mjs); what's read is kept there too, so a phone and a computer agree.
// On a computer it floats over the map, so the game can be played with it open; on a phone it fills the screen: the
// list of people first, then one conversation with a Back button.

export const CHAT_CSS = `
#chat { position: absolute; right: 12px; bottom: 56px; width: min(520px, calc(100% - 24px)); height: min(440px, calc(100% - 70px)); z-index: 4;
  background: #0b111b; border: 1px solid var(--line); box-shadow: 0 10px 40px rgba(0,0,0,0.6); display: grid;
  grid-template-columns: 168px minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
/* The tutorial's card floats over everything: it steps aside while the chat is what's on screen, and comes back when it closes. */
body:has(#chat:not([hidden])):not(:has(.overlay:not([hidden]), dialog[open], #arrange:not([hidden]))) .lsb-guide { visibility: hidden; }
#chat > header { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 12px; border-bottom: 1px solid var(--line); min-width: 0; }
#chat > header b { flex: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#chat > header small { font-weight: 400; color: var(--dim); font-size: 12px; margin-left: 6px; }
#chat-back { display: none; }
#chat-list { overflow-y: auto; border-right: 1px solid var(--line); padding: 4px; display: flex; flex-direction: column; gap: 2px; }
#chat-list button { display: flex; align-items: center; gap: 7px; width: 100%; flex: none; text-align: left; text-transform: none; letter-spacing: 0; font-size: 13px; background: none; border-color: transparent; padding: 7px 8px; }
#chat-list button span.nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#chat-list button[aria-current="true"] { background: rgba(134,232,255,0.1); border-color: var(--line); }
#chat-list .badge { margin: 0; }
#chat-list .swatch.all { background: conic-gradient(#f89890, #ffd24a, #7fe0a0, #5ce8ff, #b79cff, #f89890); }
#chat-room { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
#chat-log { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 10px 12px; font-size: 13.5px; line-height: 1.4; }
#chat-log .msg { margin: 0 0 3px; overflow-wrap: anywhere; user-select: text; }
#chat-log .by { margin: 10px 0 1px; display: flex; align-items: baseline; gap: 8px; font-weight: 600; font-size: 12.5px; }
#chat-log .by:first-child { margin-top: 0; }
#chat-log .by time { font: 400 11px var(--mono); color: var(--dim); }
#chat-log .none { color: var(--dim); }
#chat-log .msg.gift { display: inline-block; padding: 3px 10px; border: 1px solid rgba(255,210,74,0.45); border-radius: 12px; background: rgba(255,210,74,0.1); color: #ffd24a; font-weight: 600; }
#chat-log a { color: var(--azure); }
#chat-err { color: var(--bad); font-size: 12.5px; padding: 0 12px 6px; }
#chat-form { display: flex; gap: 6px; padding: 8px; border-top: 1px solid var(--line); }
#chat-log img.emo { height: 1.8em; vertical-align: -0.5em; }
#chat-log img.emo.big { height: 56px; vertical-align: middle; }
#chat-emo-btn { padding: 2px 6px; } #chat-emo-btn img { height: 22px; display: block; }
#chat-emo { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 8px 8px; }
#chat-emo button { padding: 4px; background: none; } #chat-emo img { height: 40px; display: block; }
#chat-form input { flex: 1; min-width: 0; font-family: var(--display); font-size: 14px; }
@media (max-width: 640px), (pointer: coarse) and (max-height: 500px) {
  #chat { position: fixed; inset: 0; width: auto; height: auto; z-index: 28; border: 0; grid-template-columns: minmax(0, 1fr);
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
  #chat > header b { font-size: 16px; }
  #chat-list { border-right: 0; padding: 6px; }
  #chat-list button { min-height: 48px; font-size: 16px; }
  #chat:not(.in-room) #chat-room, #chat.in-room #chat-list { display: none; }
  #chat.in-room #chat-back { display: inline-block; }
  #app.menu-open .topbtns > #chat-btn { order: -1; } /* first in the Menu */
  #chat-log { font-size: 15.5px; }
  #chat-log .by { font-size: 14px; } #chat-log .by time { font-size: 12px; }
  #chat-form input { font-size: 16px; }
}
`;

// Custom chat emoji (owner, 18 Dec 2026, a friend's idea: a snake in a space helmet). Typed as :name: (that's all that is
// sent and stored, so the server and the save are untouched); the chat shows the picture. Add more here.
const EMOJI = {
  spacesnake: { name: 'Space snake', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M10 57Q6 50 15 50H44Q55 50 53 42Q51 36 41 37Q32 38 32 33" fill="none" stroke="#2f8a3d" stroke-width="10" stroke-linecap="round"/><path d="M10 57Q6 50 15 50H44Q55 50 53 42Q51 36 41 37Q32 38 32 33" fill="none" stroke="#5cc96b" stroke-width="7" stroke-linecap="round"/><path d="M14 50H44Q53 50 52 43" fill="none" stroke="#f2d65c" stroke-width="2.4" stroke-dasharray="3 3"/><circle cx="32" cy="20" r="15" fill="#123049"/><circle cx="32" cy="20" r="15" fill="#8fdcff" fill-opacity=".28"/><path d="M32 34V25" stroke="#5cc96b" stroke-width="8" stroke-linecap="round"/><ellipse cx="32" cy="21.5" rx="8.5" ry="7" fill="#5cc96b" stroke="#2f8a3d" stroke-width="1.5"/><circle cx="28.5" cy="19.5" r="2.8" fill="#fff"/><circle cx="35.5" cy="19.5" r="2.8" fill="#fff"/><circle cx="29" cy="20" r="1.4" fill="#111"/><circle cx="36" cy="20" r="1.4" fill="#111"/><path d="M32 27.5V31M32 31L30.4 32.8M32 31L33.6 32.8" stroke="#e8394a" stroke-width="1.3" stroke-linecap="round" fill="none"/><circle cx="32" cy="20" r="15" fill="none" stroke="#d8ecff" stroke-width="2.2"/><path d="M22 14Q25 8 31 7" stroke="#fff" stroke-opacity=".8" stroke-width="2.2" stroke-linecap="round" fill="none"/><path d="M42 7.5L46 2.5" stroke="#9aa7b8" stroke-width="1.6"/><circle cx="46.3" cy="2.6" r="2" fill="#ff5d5d"/><rect x="21" y="32" width="22" height="5.5" rx="2.75" fill="#a9b5c4" stroke="#5d6876" stroke-width="1.2"/><circle cx="26" cy="34.75" r="1" fill="#5d6876"/><circle cx="32" cy="34.75" r="1" fill="#5d6876"/><circle cx="38" cy="34.75" r="1" fill="#5d6876"/></svg>' },
};
const emoSrc = (k) => `data:image/svg+xml,${encodeURIComponent(EMOJI[k].svg)}`;
const EMO_RE = /:([a-z0-9]+):/g;
/** Pictures for :name: in a message already through esc() (and link()). A message that's only emoji shows them big. */
function emoji(html) {
  const only = html.replace(EMO_RE, (m, k) => (EMOJI[k] ? '' : m)).trim() === '' && EMO_RE.test(html);
  EMO_RE.lastIndex = 0;
  return html.replace(EMO_RE, (m, k) => (EMOJI[k] ? `<img class="emo${only ? ' big' : ''}" src="${emoSrc(k)}" alt="${m}" title="${EMOJI[k].name}">` : m));
}
/** Text for a pop-up: the name in place of the code. */
const emojiText = (t) => t.replace(EMO_RE, (m, k) => (EMOJI[k] ? `[${EMOJI[k].name}]` : m));

const HTML = `
  <header><button class="small" id="chat-back" aria-label="Back to the list of players">‹ Back</button><b id="chat-title"></b><button class="small" id="chat-close">Close</button></header>
  <nav id="chat-list" aria-label="Conversations"></nav>
  <div id="chat-room">
    <div id="chat-log" role="log" aria-live="polite" tabindex="0"></div>
    <div id="chat-err" role="alert" hidden></div>
    <form id="chat-form"><input type="text" id="chat-text" maxlength="500" autocomplete="off" enterkeyhint="send"><button type="button" class="small" id="chat-emo-btn" aria-label="Emoji" aria-expanded="false" title="Emoji"><img class="emo" src="${emoSrc('spacesnake')}" alt=""></button><button class="go" id="chat-send">Send</button></form>
    <div id="chat-emo" hidden>${Object.keys(EMOJI).map((k) => `<button type="button" data-emo="${k}" title="${EMOJI[k].name} (:${k}:)" aria-label="${EMOJI[k].name}"><img src="${emoSrc(k)}" alt=""></button>`).join('')}</div>
  </div>`;

/** getWorld, me(): the world and your player id now. net: the server link. toast(text). phone: the phone media query. */
export function makeChat({ getWorld, me, net, toast, esc, phone }) {
  const $ = (id) => document.getElementById(id);
  const box = $('chat'), btn = $('chat-btn'), badge = $('chat-badge');
  document.head.append(Object.assign(document.createElement('style'), { textContent: CHAT_CSS }));
  box.innerHTML = HTML;
  btn.hidden = false;

  const rooms = new Map(); // 'all' or the other player's id, as text → messages, oldest first
  let read = {}, room = 'all', listSig = '', logSig = '', loaded = false, sending = false;
  const drafts = new Map(); // what's typed stays with the person it was typed to
  const last = (r) => rooms.get(r)?.at(-1)?.id ?? 0;
  const unread = (r) => (rooms.get(r) || []).filter((m) => m.from !== me() && m.id > (read[r] || 0)).length;
  const nameOf = (r) => (r === 'all' ? 'Everyone' : getWorld().players[r]?.name ?? '?');
  const inRoom = () => !phone.matches || box.classList.contains('in-room');
  const canSend = (r) => { const p = getWorld().players[r]; return r === 'all' || (!!p && !p.bot && p.claimed !== false); };

  /** Is the conversation really on screen (not behind the designer, a replay or another window, or in a hidden tab)? */
  function seen() {
    if (box.hidden || !inRoom() || document.visibilityState !== 'visible') return false;
    const r = $('chat-log').getBoundingClientRect(), el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!el && box.contains(el);
  }
  function add(m) {
    const r = String(m.to === 'all' ? 'all' : m.from === me() ? m.to : m.from);
    if (!rooms.has(r)) rooms.set(r, []);
    const list = rooms.get(r);
    if (list.some((x) => x.id === m.id)) return null; // our own, already shown when it was sent
    list.push(m); list.sort((a, b) => a.id - b.id);
    return r;
  }
  function markSeen() {
    if (!unread(room) || !seen()) return;
    const id = last(room);
    read[room] = id;
    net.chat({ to: room === 'all' ? 'all' : Number(room), id }, '/read');
  }

  const when = (t) => {
    const d = new Date(t), hm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${hm}`;
  };
  const link = (html) => html.replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`); // after esc()

  // A credit gift: the server writes it into the two players' private chat (owner, 21 Dec 2026), drawn as a note.
  const giftText = (m) => `${m.from === me() ? `Sent ${nameOf(String(m.to))}` : 'Sent you'} ${Number(m.gift).toLocaleString('en-US')} cr`;

  function render() {
    const W = getWorld();
    if (!W) return;
    markSeen();
    // Everyone first, then the latest conversations, then the rest. Bots and empty seats can't read, so they aren't listed.
    const people = W.players.filter((p) => p.id !== me() && (canSend(String(p.id)) || rooms.has(String(p.id)))).map((p) => String(p.id))
      .sort((a, b) => last(b) - last(a) || Number(a) - Number(b));
    const list = ['all', ...people], n = list.reduce((s, r) => s + unread(r), 0);
    badge.hidden = !n; badge.textContent = n > 99 ? '99+' : String(n);
    if (box.hidden) return;
    const html = list.map((r) => { const u = unread(r); return `<button data-room="${r}" aria-current="${r === room}"><span class="swatch${r === 'all' ? ' all' : ''}"${r === 'all' ? '' : ` style="background:${esc(W.players[r].color)}"`}></span><span class="nm">${esc(nameOf(r))}</span>${u ? `<span class="badge" aria-label="${u} new">${u > 99 ? '99+' : u}</span>` : ''}</button>`; }).join('');
    if (html !== listSig) { const top = $('chat-list').scrollTop; $('chat-list').innerHTML = listSig = html; $('chat-list').scrollTop = top; }
    $('chat-title').innerHTML = inRoom() ? `${esc(nameOf(room))}<small>${room === 'all' ? 'every player sees this' : 'private, just you two'}</small>` : 'Chat';

    let prev = null;
    const log = (rooms.get(room) || []).map((m) => {
      const p = W.players[m.from], head = !prev || prev.from !== m.from || m.id - prev.id > 5 * 60000;
      prev = m;
      return `${head ? `<div class="by"><span style="color:${esc(p?.color ?? '#fff')}">${m.from === me() ? 'You' : esc(p?.name ?? '?')}</span><time>${esc(when(m.id))}</time></div>` : ''}${m.gift ? `<p class="msg gift">${esc(giftText(m))}</p>` : `<p class="msg">${emoji(link(esc(m.text)))}</p>`}`;
    }).join('') || `<p class="none">${room === 'all' ? 'No messages yet. Say hello to everyone.' : `No messages with ${esc(nameOf(room))} yet.`}</p>`;
    if (`${room}|${log}` !== logSig) {
      const el = $('chat-log'), same = logSig.startsWith(`${room}|`), bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      el.innerHTML = log; logSig = `${room}|${log}`;
      if (!same || bottom) el.scrollTop = el.scrollHeight; // reading older messages: stay there
    }
    const ok = canSend(room), t = $('chat-text');
    t.disabled = !ok; $('chat-send').disabled = !ok || sending;
    t.placeholder = ok ? `Message ${room === 'all' ? 'everyone' : nameOf(room)}` : `${nameOf(room)} can't read messages`;
    t.setAttribute('aria-label', t.placeholder);
  }
  function error(text = '') { $('chat-err').textContent = text; $('chat-err').hidden = !text; }
  function pick(r) {
    drafts.set(room, $('chat-text').value);
    room = r; $('chat-text').value = drafts.get(r) || '';
    error(); box.classList.add('in-room'); logSig = '';
    render();
    if (!phone.matches) $('chat-text').focus(); // a phone's keyboard would cover what there is to read
  }
  function open() {
    box.hidden = false; box.classList.remove('in-room'); logSig = ''; fitPhone();
    render();
    if (!phone.matches) $('chat-text').focus();
  }
  function close() { box.hidden = true; fitPhone(); btn.focus(); render(); }
  // Phones: the keyboard mustn't cover the box you type in. While the chat is open, Chrome and Firefox are asked to make
  // the page itself shorter when the keyboard opens (interactive-widget), which counts the keyboard's extra rows
  // (passwords, suggestions) too; the window is pinned to the page's top and bottom, so it fits by itself. iPhones don't
  // know that setting and lay the keyboard over the page: there the window takes the height that can still be seen,
  // measured again and again while it's open, because the event alone can come before the keyboard has settled.
  const meta = document.querySelector('meta[name=viewport]'), normal = meta?.content;
  let fitted = '';
  function fitPhone() {
    const v = window.visualViewport, on = phone.matches && !box.hidden;
    const want = on ? `${normal}, interactive-widget=resizes-content` : normal;
    if (meta && meta.content !== want) meta.content = want;
    const seenH = v ? v.height * v.scale : innerHeight, covered = on && innerHeight - seenH > 100; // a keyboard over the page, not an address bar
    const now = covered ? `${Math.round(v.offsetTop)}|${Math.floor(seenH)}` : on ? `${innerHeight}` : '';
    if (now === fitted) return;
    const log = $('chat-log'), bottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40 || fitted === '';
    fitted = now;
    box.style.top = covered ? `${Math.round(v.offsetTop)}px` : '';
    box.style.bottom = covered ? 'auto' : '';
    box.style.height = covered ? `${Math.floor(seenH)}px` : '';
    if (on && bottom) log.scrollTop = log.scrollHeight;
  }
  window.visualViewport?.addEventListener('resize', fitPhone);
  window.visualViewport?.addEventListener('scroll', fitPhone);
  addEventListener('resize', fitPhone);
  setInterval(() => { if (!box.hidden && phone.matches) fitPhone(); }, 250);

  btn.addEventListener('click', () => (box.hidden ? open() : close()));
  $('chat-close').addEventListener('click', close);
  const emoOpen = (on) => { $('chat-emo').hidden = !on; $('chat-emo-btn').setAttribute('aria-expanded', String(on)); };
  $('chat-emo-btn').addEventListener('click', () => emoOpen($('chat-emo').hidden));
  $('chat-emo').addEventListener('click', (e) => { // put it where the cursor is
    const b = e.target.closest('[data-emo]'), t = $('chat-text');
    if (!b || t.disabled) return;
    const code = `:${b.dataset.emo}:`, a = t.selectionStart ?? t.value.length, z = t.selectionEnd ?? a;
    const pre = t.value.slice(0, a), add = `${pre && !/\s$/.test(pre) ? ' ' : ''}${code} `;
    t.value = (pre + add + t.value.slice(z)).slice(0, 500);
    t.selectionStart = t.selectionEnd = Math.min(500, pre.length + add.length);
    emoOpen(false);
    if (!phone.matches) t.focus();
  });
  $('chat-back').addEventListener('click', () => { box.classList.remove('in-room'); error(); render(); });
  $('chat-list').addEventListener('click', (e) => { const b = e.target.closest('[data-room]'); if (b) pick(b.dataset.room); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  $('chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const to = room, text = $('chat-text').value;
    if (!text.trim() || sending) return;
    sending = true; error(); $('chat-send').disabled = true;
    const r = await net.chat({ to: to === 'all' ? 'all' : Number(to), text });
    sending = false;
    if (r.ok) {
      add(r.message); read[to] = Math.max(read[to] || 0, r.message.id);
      // Clear only what was sent: they may have typed on, or gone to someone else, meanwhile.
      if (room === to) { if ($('chat-text').value === text) $('chat-text').value = ''; $('chat-log').scrollTop = $('chat-log').scrollHeight; } else if (drafts.get(to) === text) drafts.delete(to);
    } else if (room === to) error(r.error); else toast(r.error, true);
    render();
  });
  // Coming back to the tab, or closing what covered the chat, is when it gets read.
  setInterval(() => { if (!box.hidden && unread(room) && seen()) render(); }, 1000);

  return {
    /** After every answer from the server: names and colours may have changed; `news` is there when chat did. */
    update(news) {
      if (news) {
        let note = null;
        for (const [r, id] of Object.entries(news.read)) read[r] = Math.max(read[r] || 0, id);
        for (const m of news.messages) { const r = add(m); if (r !== null && m.from !== me()) note = { r, m }; }
        if (loaded && note && !(note.r === room && seen())) {
          const tx = emojiText(note.m.text), t = tx.length > 90 ? `${tx.slice(0, 90)}…` : tx;
          if (note.m.gift) toast(`${getWorld().players[note.m.from]?.name ?? '?'} sent you ${Number(note.m.gift).toLocaleString('en-US')} cr`);
          else toast(`${getWorld().players[note.m.from]?.name ?? '?'} ${note.r === 'all' ? 'to everyone' : 'to you'}: ${t}`);
        }
        loaded = true;
      }
      render();
    },
  };
}
