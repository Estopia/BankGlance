// Keeps what's read from your banks, and hands it to the website. It does no sums, and never looks inside the data except the short guide the website leaves it.
importScripts('text.js', 'site.js', 'pin.js', 'vault.js');

// One thing at a time, so two bank tabs can't overwrite each other.
let queue = Promise.resolve();
const inTurn = (work) => { const job = queue.then(() => started).then(work); queue = job.catch(() => {}); return job; };
const get = async (k, area = 'local') => (await chrome.storage[area].get(k))[k], set = (x) => chrome.storage.local.set(x);

// ---- what's kept ----
// The website decides what these hold. A new kind of thing goes in `state`, or in a `box:` of its own, without the extension changing.
const BOX = /^(state|days|log|guide|remind|shown|(day|photo|box):[\w.-]{1,80})$/, TEMP = /^temp:[\w.-]{1,40}$/, PAGE = /^page:[\w-]{1,60}$/, BIG = 6e7;
// These only change together, and only from the latest version.
const TOGETHER = /^(state|days|log|day:.*)$/;
const isBox = (n) => BOX.test(n) || PAGE.test(n);
async function box(name) { const v = await get(name, TEMP.test(name) ? 'session' : 'local'); return v === undefined ? null : BGVault.show(name, v); }
const keep = async (name, value) => set({ [name]: await BGVault.hide(name, value) });

// The first time this version runs: a full copy of how things were, before anything is touched.
async function firstRun() {
  await BGVault.clean(); await BGVault.resume(isBox);
  if ((await get('rev')) !== undefined) return;
  const { state, days = [] } = await chrome.storage.local.get(['state', 'days']), on = BGText.today(), id = `${on}-${Date.now()}`;
  const had = state && Object.keys(state.accounts || {}).length;
  await set({ rev: 0, ...(had && { [`day:${id}`]: state, days: [...days, { id, on, at: Date.now(), why: 'Before 0.50', keep: true, payments: (state.tx || []).length, accounts: Object.keys(state.accounts).length, photos: (state.receipts || []).map((r) => r.id) }] }) });
}
const started = firstRun();

// Everything the website needs to start. With `have`, the data itself is left out if that's still the latest.
async function load({ have } = {}) {
  const rev = await get('rev'), list = (await get('inbox')) || [], inbox = [];
  for (const x of list) try { const p = await box(`page:${x.id}`); if (p) inbox.push({ ...x, page: p.page }); } catch (e) { if ((await BGVault.gate()).locked) throw e; }
  // `guide` is which kind of guide it has, so the website knows when to write a new one.
  return { rev, inbox, guide: (await box('guide'))?.v || 0, shown: (await box('shown')) || [], ...(have !== rev && { state: await box('state') }) };
}
// Saves what the website worked out, all at once. If something else was saved first it changes nothing and says so.
async function save({ rev, put = {}, drop = [], clear = [] } = {}) {
  const names = Object.keys(put); if (![...names, ...drop].every((n) => typeof n === 'string' && (BOX.test(n) || TEMP.test(n)))) throw new Error("BankGlance can't keep that.");
  if (names.some((n) => BGVault.isSealed(put[n]))) throw new Error("BankGlance can't keep that.");
  const now = await get('rev'), whole = clear.length || [...names, ...drop].some((n) => TOGETHER.test(n));
  if (rev === undefined ? whole : rev !== now) return { conflict: true };
  const local = {}, temp = {};
  for (const n of names) {
    if (JSON.stringify(put[n] ?? null).length > BIG) throw new Error('That is too big to keep.');
    if (put[n] === null) drop = [...drop, n]; else (TEMP.test(n) ? temp : local)[n] = await BGVault.hide(n, put[n]);
  }
  // A page read since the website looked isn't in `clear`, so it stays for next time.
  if (clear.length) local.inbox = ((await get('inbox')) || []).filter((x) => !clear.includes(x.id));
  if (rev !== undefined) local.rev = now + 1;
  if (put.guide) Object.assign(local, plainOf(put.guide));
  await set(local);
  if (Object.keys(temp).length) await chrome.storage.session.set(temp).catch(() => chrome.storage.session.remove(Object.keys(temp)));
  const gone = [...drop.filter((n) => !TEMP.test(n)), ...clear.map((id) => `page:${id}`)];
  if (gone.length) await chrome.storage.local.remove(gone); if (drop.some((n) => TEMP.test(n))) await chrome.storage.session.remove(drop.filter((n) => TEMP.test(n)));
  if (put.guide) { await catchUp(); await badge(); }
  if (put.remind) setTimeout(check);
  return { rev: rev === undefined ? now : now + 1 };
}
// Starting again. Only being connected to the website stays.
async function wipe() {
  const rev = await get('rev'), gone = Object.keys(await chrome.storage.local.get(null)).filter((k) => !['site', 'rev', 'hidden'].includes(k));
  await chrome.storage.session.clear(); await chrome.storage.local.remove(gone); await set({ rev: rev + 1, turned: Date.now() }); await badge();
}

// ---- the guide ----
// Which accounts there are and when each was read, so it can say what's left to open. The website writes it, and reads since then are added here.
// Bank names and the day each was last read are kept readable, so being out of date can still be noticed while it's locked.
function plainOf(g) {
  const seen = {}; for (const a of g.accounts || []) if (a.need && BGText.LOGIN[a.bank] && !(seen[a.bank] < a.at)) seen[a.bank] = a.at;
  return { seen, nag: { on: !!g.stale?.on, days: Object.fromEntries(Object.entries(g.stale?.days || {}).filter(([b, n]) => BGText.LOGIN[b] && Number.isInteger(n))) }, look: ['light', 'dark', 'black'].includes(g.look) ? g.look : 'auto' };
}
const itemsOf = (page) => [...(page.tiles || []), ...(page.txPage ? [page.txPage] : [])];
function whose(g, bank, x) {
  const key = BGText.keyOf(bank, x), hit = g.accounts.find((a) => a.keys.includes(key)); if (hit) return hit;
  // The same account can show its number on one page and only its name on another.
  const same = x.name ? g.accounts.filter((a) => a.bank === bank && BGText.norm(a.seenAs || a.name) === BGText.norm(x.name) && (!a.last4 || !x.last4)) : [];
  return same.length === 1 ? same[0] : null;
}
function addRead(g, { bank, page, on }) {
  for (const x of itemsOf(page)) {
    const a = whose(g, bank, x), key = BGText.keyOf(bank, x);
    if (!a) { if (!g.ignored.includes(key) && !g.waiting.includes(key) && !(x.last4 == null && g.waiting.some((k) => k.startsWith(`${bank}|`)))) g.waiting.push(key); continue; }
    if (x.balance != null) { a.at = on; a.need = true; } if (x.rows?.length) a.txAt = on;
  }
}
// The guide with everything read so far, or nothing before the website has written one.
async function catchUp() {
  const g = await box('guide'); if (!g?.accounts) return null;
  const list = (await get('inbox')) || [], done = new Set(g.done || []), fresh = list.filter((x) => !done.has(x.id)); if (!fresh.length) return g;
  for (const x of fresh) { const p = await box(`page:${x.id}`).catch(() => null); if (p?.page) addRead(g, { ...x, page: p.page }); }
  g.done = list.map((x) => x.id); await set({ guide: await BGVault.hide('guide', g), ...plainOf(g) }); return g;
}

// ---- reading ----
const digest = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function takePage(bank, page) {
  const on = BGText.today(), said = await digest(on + JSON.stringify(page)), last = (await get('last', 'session')) || {}, list = (await get('inbox')) || [];
  // The same page again, with nothing else from that bank since, adds nothing.
  if (last[bank]?.said === said && last[bank].rev === (await get('rev'))) return;
  const id = crypto.randomUUID(); await set({ [`page:${id}`]: await BGVault.seal(`page:${id}`, { page }), inbox: [...list, { id, on, bank }] });
  await chrome.storage.session.set({ last: { ...last, [bank]: { said, rev: await get('rev') } } });
  if ((await BGVault.gate()).locked && await BGVault.on()) { if (itemsOf(page).some((x) => x.balance != null)) await set({ seen: { ...(await get('seen')), [bank]: on } }); }
  else await catchUp();
  await badge(); await noteRead(bank, page);
}
// Remembers what each kind of page used to give, so it can tell when a bank has changed one. `kind` is the address with anything personal taken out.
async function noteShape(bank, about) {
  const all = (await get('shapes')) || {}, k = `${bank}|${String(about.kind).slice(0, 200)}`, was = all[k], gives = about.state === 'read' && (about.balances || about.rows);
  const changed = !!was && (about.state === 'nothing' ? about.amounts > 0 : about.state === 'error' || (gives && was.exact && !about.exact));
  if (gives && !changed) { const next = { exact: !!about.exact, on: BGText.today() }; if (!was || was.exact !== next.exact || was.on !== next.on) await set({ shapes: Object.fromEntries([...Object.entries(all).filter(([x]) => x !== k), [k, next]].slice(-200)) }); }
  return changed;
}

// ---- the mark on the toolbar button ----
// A tick once a page has been read, and ! if something on it was missed. Other tabs show how many accounts are waiting to be checked.
const tabs = async () => (await get('tabs', 'session')) || {};
async function markTab(tab, frame, mark, title) {
  const all = await tabs(), t = { ...all[tab], [frame]: { mark, title } }; await chrome.storage.session.set({ tabs: { ...all, [tab]: t } });
  const worst = Object.values(t).find((x) => x.mark === '!') || Object.values(t).find((x) => x.mark === '✓') || { mark: '', title: '' };
  try {
    await chrome.action.setBadgeText({ tabId: tab, text: worst.mark || null }); await chrome.action.setTitle({ tabId: tab, title: worst.title || 'BankGlance' });
    if (worst.mark) await chrome.action.setBadgeBackgroundColor({ tabId: tab, color: worst.mark === '!' ? '#b54708' : '#0b6b3a' });
  } catch { /* The tab has closed. */ }
}
const forgetTab = (tab) => inTurn(async () => { const all = await tabs(); if (all[tab]) { delete all[tab]; await chrome.storage.session.set({ tabs: all }); await chrome.action.setTitle({ tabId: tab, title: 'BankGlance' }).catch(() => {}); await chrome.action.setBadgeText({ tabId: tab, text: null }).catch(() => {}); } });
chrome.tabs.onUpdated.addListener((tab, c) => { if (c.status === 'loading') forgetTab(tab); });
chrome.tabs.onRemoved.addListener(forgetTab);
async function badge() {
  const g = (await BGVault.gate()).locked ? null : await box('guide').catch(() => null), n = g?.waiting?.length || 0;
  await chrome.action.setBadgeTextColor({ color: '#ffffff' }); await chrome.action.setBadgeBackgroundColor({ color: '#257de0' }); await chrome.action.setBadgeText({ text: n ? String(n) : '' });
}
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
async function fromPage(bank, m, sender) {
  const about = m.about && typeof m.about === 'object' ? m.about : {}, changed = await noteShape(bank, about);
  if (m.page && about.state === 'read') await takePage(bank, m.page);
  if (sender.tab) {
    const missed = +about.skipped || 0, bad = changed || missed > 0 || about.state === 'error';
    await markTab(sender.tab.id, sender.frameId, bad ? '!' : about.state === 'read' ? '✓' : '', changed ? `${bank} looks different from before. Press to see more.` : missed ? `${many(missed, 'payment')} on this page couldn't be read` : about.state === 'error' ? "This page couldn't be read" : about.state === 'read' ? `${bank}: read` : '');
  }
  return { changed };
}

// ---- reminders ----
// The website leaves two weeks of them. This looks every hour and shows the ones for today, a few at a time.
const LOOK = { delayInMinutes: 1, periodInMinutes: 60 };
async function check() {
  await inTurn(async () => {
    const now = BGText.today(), seen = (await get('seen')) || {}, nag = (await get('nag')) || {}, nagged = (await get('nagged')) || [], list = [];
    // Being out of date is worked out here, as only the extension knows what's been read since.
    if (nag.on) for (const [bank, at] of Object.entries(seen).sort((a, b) => (a[1] < b[1] ? -1 : 1))) { const wait = nag.days?.[bank] ?? 7, n = BGText.daysBetween(at, now), id = `stale|${bank}|${at}`; if (wait && n >= wait && !nagged.includes(id)) list.push({ id, title: `${bank} is out of date`, text: `Last read ${many(n, 'day')} ago. Press to log in and refresh it.`, bank: true }); }
    if (!(await BGVault.on()) || !(await BGVault.gate()).locked) {
      const shown = (await box('shown')) || [], newer = ((await get('inbox')) || []).length > 0;
      for (const x of (await box('remind')) || []) if (x.from <= now && x.to >= now && !shown.includes(x.id) && !(x.wait && newer)) list.push({ ...x, text: x.texts?.[now] || x.text });
    }
    const due = list.slice(0, 3); if (!due.length) return;
    const banks = due.filter((x) => x.bank).map((x) => x.id), rest = due.filter((x) => !x.bank).map((x) => x.id);
    if (banks.length) await set({ nagged: [...nagged, ...banks].slice(-100) }); if (rest.length) await keep('shown', [...((await box('shown')) || []), ...rest].slice(-500));
    for (const a of due) await chrome.notifications.create(a.id, { type: 'basic', iconUrl: 'icon.png', title: String(a.title), message: String(a.text) });
  });
}
async function openAlert(id) {
  // A bank that's out of date opens where you log in to it. Anything else opens its page on the website.
  const [kind, about] = id.split('|'), login = kind === 'stale' && Object.hasOwn(BGText.LOGIN, about) ? BGText.LOGIN[about] : null;
  const page = login ? '' : ((await box('remind').catch(() => null)) || []).find((x) => x.id === id)?.page;
  chrome.tabs.create({ url: login || `${BGSites[0]}/app${/^[a-z]{2,20}(\/[a-z]{2,20})?$/.test(page || '') ? `#${page}` : ''}` });
  chrome.notifications.clear(id);
}
chrome.notifications.onClicked.addListener(openAlert);
// A new install opens the website, which says what to do first.
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') chrome.tabs.create({ url: `${BGSites[0]}/app` }); });
chrome.alarms.get('look').then((a) => a || chrome.alarms.create('look', LOOK));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'look') check(); if (a.name === 'round') inTurn(moveOn); if (a.name === 'lock') inTurn(async () => { if (await BGVault.on() && (await BGVault.gate()).locked) await set({ turned: Date.now() }); }); });

// ---- reading every bank again ----
// Opens each bank's own login page in turn. It only watches what gets read, so logging in and out stays with you.
// Kept in memory, so closing Chrome ends it. { list: [bank], at, need: { bank: [account keys] }, got: [account], quiet: when something was last read, done: [bank], missed: [bank] }
const QUIET = 10000;
let nextUp;
const round = () => get('round', 'session').then((r) => r || null), setRound = (r) => (r ? chrome.storage.session.set({ round: r }) : chrome.storage.session.remove('round'));
async function openBank(r) { await setRound(r); if (r.at < r.list.length) await chrome.tabs.create({ url: BGText.LOGIN[r.list[r.at]] }); }
const onward = (r, ok) => ({ ...r, at: r.at + 1, got: [], quiet: 0, [ok ? 'done' : 'missed']: [...(ok ? r.done : r.missed), r.list[r.at]] });
const needs = (r) => r.need[r.list[r.at]] || [], allIn = (r) => needs(r).every((a) => r.got.includes(a.id));
const sayRound = (r) => (r ? { list: r.list, at: r.at, done: r.done, missed: r.missed, need: needs(r).length, got: needs(r).filter((a) => r.got.includes(a.id)).length } : null);
const dueBanks = (seen, nag, now) => Object.entries(seen || {}).filter(([bank, at]) => at < now && nag?.days?.[bank] !== 0).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] < b[0] ? -1 : 1)).map(([bank]) => bank);
async function refresh({ act } = {}) {
  const r = await round(); clearTimeout(nextUp);
  if (act === 'start') {
    const g = await catchUp(), list = dueBanks(await get('seen'), await get('nag'), BGText.today()); if (!g || !list.length) throw new Error(g ? 'Every bank has been read today.' : 'Open BankGlance first, then try again.');
    // What each bank has to show is noted now, so it still knows if it locks on the way round.
    await openBank({ list, at: 0, need: Object.fromEntries(list.map((b) => [b, g.accounts.filter((a) => a.bank === b && a.need)])), got: [], quiet: 0, done: [], missed: [] });
  } else if (r && act === 'stop') await setRound(null);
  else if (r && r.at < r.list.length && ['next', 'skip'].includes(act)) await openBank(onward(r, act === 'next' && allIn(r)));
  return sayRound(await round());
}
// After a read: notes which of the bank's balances it had, and once it has them all and it's gone quiet, moves on.
async function noteRead(bank, page) {
  const r = await round(); if (!r || r.list[r.at] !== bank) return;
  const got = itemsOf(page).filter((x) => x.balance != null).map((x) => whose({ accounts: needs(r) }, bank, x)?.id).filter(Boolean);
  await setRound({ ...r, got: [...new Set([...r.got, ...got])], quiet: Date.now() });
  clearTimeout(nextUp); nextUp = setTimeout(() => inTurn(moveOn), QUIET + 50); chrome.alarms.create('round', { delayInMinutes: 0.5 });
}
async function moveOn() { const r = await round(); if (r && r.at < r.list.length && r.quiet && Date.now() - r.quiet >= QUIET && allIn(r)) await openBank(onward(r, true)); }

// ---- what the popup and the website can ask for ----
async function info() {
  const now = BGText.today(), g = await catchUp(), seen = (await get('seen')) || {}, nag = await get('nag');
  return { now, ready: !!g, waiting: g?.waiting.length || 0, pages: ((await get('inbox')) || []).length, seen, due: dueBanks(seen, nag, now), round: sayRound(await round()),
    accounts: (g?.accounts || []).filter((a) => a.need).map(({ bank, name, at, txAt }) => ({ bank, name, at, txAt })) };
}
const LOCK = BGVault.ops(isBox);
const OPS = {
  load, save, wipe, refresh, round: async () => sayRound(await round()),
  get: async ({ names = [] } = {}) => { if (!names.every((n) => BOX.test(n) || TEMP.test(n))) throw new Error("BankGlance doesn't keep that."); return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await box(n)]))); },
  names: async () => Object.keys(await chrome.storage.local.get(null)).filter((n) => BOX.test(n)),
  setPin: async (a) => { if (await BGVault.on()) throw new Error('Your password is the lock now.'); return BGPin.ops.setPin(a || {}); }, resetPin: (a) => BGPin.ops.resetPin(a || {}),
  setPassword: async (a) => { await LOCK.setPassword(a || {}); await badge(); }, unlock: async (a) => { const r = await LOCK.unlock(a || {}); await catchUp(); await badge(); return r; }, lock: async () => { await LOCK.lock(); await badge(); }, active: () => BGVault.active(),
};
const locked = async () => { const g = await BGVault.gate(); if (g.locked) throw new Error(`BankGlance is locked. Type your ${g.lock === 'pin' ? 'PIN' : 'password'} first.`); };

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const ours = !!sender.url?.startsWith(chrome.runtime.getURL('')), fromSite = !ours && sender.frameId === 0 && BGSites.includes(new URL(sender.url).origin);
  let job;
  if (['gate', 'active'].includes(m.type) && (ours || fromSite)) job = inTurn(() => BGVault[m.type]());
  else if (m.type === 'info' && ours) job = inTurn(async () => { await locked(); return info(); });
  else if (m.type === 'page' && !ours) {
    // Trust the address Chrome reports, not what the page's script says.
    const bank = BGText.bankFor(new URL(sender.url).hostname); if (!bank) return;
    job = inTurn(() => fromPage(bank, m, sender));
  } else if (m.type === 'op' && (ours || fromSite)) {
    // The website may only do these from its own top page, and only while it's connected.
    job = inTurn(async () => {
      if (fromSite && !(await get('site'))) throw new Error('This website is not connected to BankGlance.');
      if (!Object.hasOwn(OPS, m.op)) throw new Error('BankGlance was updated. Refresh this page.');
      if (!BGVault.WHILE_LOCKED.includes(m.op)) await locked();
      return OPS[m.op](m.args || {});
    });
  } else return;
  job.then((result) => reply({ ok: true, result }), (e) => reply({ ok: false, error: e.message }));
  return true;
});
