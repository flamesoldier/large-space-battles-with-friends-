// The Economy screen (owner, 12 Dec 2026: "an economy button… how much a player has made from every form of income and
// how much they have spent of different types of things"). Pure HTML from the world's money record (world.money, kept by
// src/world/stats.js), like the leaderboards.

import { moneyReport } from '../world/stats.js';

/** What each kind is called on the screen, and what it means (hover). */
export const MONEY_LABEL = {
  tax: ['Tax from your worlds', 'What the citizens on worlds you hold pay you'],
  royalty: ['Royalties from your species', 'What your own species pays you, wherever it lives'],
  trade: ['Trade', 'What your merchants brought home'],
  tolls: ['Tolls', 'What other players\' merchants paid you for passing your worlds'],
  bounty: ['Bounty', 'Paid after battles for what you destroyed'],
  loot: ['Pirate loot', 'What your pirates took from other players\' merchants'],
  giftsIn: ['Gifts from other players', 'Credits other players sent you'],
  sales: ['Shipyards sold', 'Shipyards you sold (older games only)'],
  yards: ['Shipyards', 'New shipyards'],
  yardEdits: ['Changing shipyards', 'Changing what a shipyard builds (Edit)'],
  merchant: ['Merchant shipyards', 'New merchant shipyards and changes to them'],
  defences: ['Defences', 'Defences ordered for your worlds'],
  domes: ['Biosphere domes', 'Biosphere domes you bought (the free one every 18 hours isn\'t counted)'],
  vats: ['Cloning vats', 'Cloning vats you bought'],
  pirates: ['Hiring pirates', 'Pirate ships you hired'],
  giftsOut: ['Gifts to other players', 'Credits you sent to other players'],
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cr = (n) => `${Math.round(n).toLocaleString()} cr`;

/**
 * The screen for player `pid`. `opts`: { rate: { tax, royalty } an hour now (or null), clockText(t), gameStart (game time),
 * show: kinds worth listing under "Nothing yet from" even at 0 }.
 */
export function economyHTML(world, pid, opts = {}) {
  const R = moneyReport(world, pid);
  if (!R) return '<p class="hint">This galaxy doesn\'t keep track of money in and out.</p>';
  const clock = opts.clockText || ((t) => `${Math.round(t / 3.6e6)} h`);
  const rate = opts.rate;
  const perHour = rate ? rate.tax + rate.royalty : null;
  const tile = (label, value, note = '', cls = '') => `<div class="ec-tile ${cls}"><small>${label}</small><b>${value}</b>${note ? `<i>${note}</i>` : ''}</div>`;
  let h = '<div class="ec-tiles">';
  h += tile('Credits now', cr(R.credits));
  if (perHour !== null) {
    // Owner, 19 Dec 2026: "on the economy screen can you show the hourly rate for royalties and tax": a tile each, always shown.
    h += tile('Income now', `+${cr(perHour)} an hour`, 'Tax plus royalties');
    h += tile('Tax now', `+${cr(rate.tax)} an hour`, MONEY_LABEL.tax[1], 'ec-in');
    h += tile('Royalties now', `+${cr(rate.royalty)} an hour`, MONEY_LABEL.royalty[1], 'ec-in');
  }
  h += tile('Earned', `+${cr(R.earned)}`, '', 'ec-in');
  h += tile('Spent', `−${cr(R.spent)}`, '', 'ec-out');
  h += '</div>';
  const section = (title, rows, total, cls, sign) => {
    const shown = rows.filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]);
    let s = `<section class="ec-col ${cls}"><h4>${title}<span>${sign}${cr(total)}</span></h4>`;
    if (!shown.length) s += `<p class="hint">Nothing yet.</p>`;
    else {
      s += '<ul>';
      for (const [k, v] of shown) {
        const [label, what] = MONEY_LABEL[k] || [k, ''];
        const pct = total > 0 ? (v / total) * 100 : 0;
        s += `<li title="${esc(what)}"><span class="ec-name">${esc(label)}</span><span class="ec-cr">${sign}${cr(v)}</span><span class="ec-bar"><i style="width:${Math.max(1, pct).toFixed(1)}%"></i></span><span class="ec-pct">${pct >= 1 ? Math.round(pct) : '<1'}%</span></li>`;
      }
      s += '</ul>';
    }
    const none = rows.filter(([k, v]) => v < 0.5 && (opts.show || []).includes(k)).map(([k]) => (MONEY_LABEL[k] || [k])[0]);
    if (none.length) s += `<p class="hint">${cls === 'ec-in' ? 'Nothing yet from' : 'Nothing spent yet on'} ${none.map((x) => esc(x.toLowerCase())).join(', ')}.</p>`;
    return s + '</section>';
  };
  h += '<div class="ec-cols">';
  h += section('Money in', R.in, R.earned, 'ec-in', '+');
  h += section('Money out', R.out, R.spent, 'ec-out', '−');
  h += '</div>';
  const fromStart = R.since <= (opts.gameStart ?? 0);
  h += `<p class="hint ec-sum">${fromStart ? 'You started with' : `On ${esc(clock(R.since))} you had`} ${cr(R.start)}. ${cr(R.start)} + ${cr(R.earned)} earned − ${cr(R.spent)} spent = ${cr(R.start + R.earned - R.spent)} now.`
    + (fromStart ? '' : ` Money in and out has been counted since ${esc(clock(R.since))}, so anything before that isn't in these totals.`) + '</p>';
  return h;
}
