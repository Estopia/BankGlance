importScripts('core.js', 'ops.js', 'plans.js', 'fun.js', 'watch.js', 'more.js', 'extra.js', 'play.js', 'days.js', 'earn.js', 'keep.js', 'work.js', 'why.js', 'shifts.js', 'ahead.js', 'past.js', 'tidy.js', 'story.js', 'plus.js', 'album.js', 'undo.js', 'pin.js', 'site.js');

// One change at a time, so two bank tabs can't overwrite each other.
let queue = Promise.resolve();
const inTurn = (work) => { const job = queue.then(work); queue = job.catch(() => {}); return job; };
const load = async () => (await chrome.storage.local.get('state')).state || BGOps.empty();
async function save(state) {
  await chrome.storage.local.set({ state });
  const n = Object.keys(state.pending).length;
  chrome.action.setBadgeText({ text: n ? String(n) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#257de0' });
}
// A copy of everything from the start of each day it changes, for two weeks. `days` lists them, and each is saved on its own.
const DAYS = 14, days = async () => (await chrome.storage.local.get('days')).days || [];
async function daily(state, why = null) {
  const list = await days(), on = BG.today();
  if (!Object.keys(state.accounts).length || (!why && list.some((d) => d.on === on && !d.why))) return;
  const id = why ? `${on}-${Date.now()}` : on, all = [...list, { id, on, at: Date.now(), why, payments: state.tx.length, accounts: Object.keys(state.accounts).length, photos: (state.receipts || []).map((r) => r.id) }];
  // Going back and forth a lot must not push out the days themselves.
  const extra = all.filter((d) => d.why).slice(0, -3), full = all.filter((d) => !d.why).slice(0, -DAYS), gone = new Set([...extra, ...full].map((d) => d.id));
  await chrome.storage.local.set({ [`day:${id}`]: state, days: all.filter((d) => !gone.has(d.id)) });
  if (gone.size) await chrome.storage.local.remove([...gone].map((x) => `day:${x}`));
}
const forget = async () => chrome.storage.local.remove([...(await days()).map((d) => `day:${d.id}`), 'days']);
const goBack = ({ id }) => inTurn(async () => {
  const key = `day:${id}`, copy = (await chrome.storage.local.get(key))[key], state = await load();
  if (!copy) throw new Error('That copy is gone.');
  await daily(state, 'Before you went back');
  const { told, backupAt } = state;
  BGOps.ops.restore(state, { data: copy });
  // What you've been told since, and your last backup, still happened.
  state.told = { ...state.told, ...told }; if (backupAt) state.backupAt = backupAt;
  await save(state); await chrome.storage.session.remove('steps'); await note({ name: 'goBack', what: 'going back to an earlier day' });
  return { result: { on: (await days()).find((d) => d.id === id)?.on || null } };
});
// What to put back, newest last. Kept in memory only, so closing Chrome clears it.
const STEPS = 30;
const steps = async () => ({ undo: [], redo: [], ...(await chrome.storage.session.get('steps')).steps });
const keep = (s) => chrome.storage.session.set({ steps: s }).catch(() => chrome.storage.session.remove('steps'));
// Every change you make, newest last, for Checks > History. Kept apart from everything else, so going back a day doesn't lose it, and out of backups.
// `d` is what it takes to put one back. A big one, or an old one when there's a lot, keeps its line but can't be put back.
const LOG = { most: 200, days: 60, each: 3e5, all: 4e6 };
const log = async () => (await chrome.storage.local.get('log')).log || [];
async function note(x) {
  let list = [...(await log()), { id: crypto.randomUUID(), at: Date.now(), ...x }].slice(-LOG.most).filter((e) => Date.now() - e.at < LOG.days * 864e5), room = LOG.all;
  list = list.reverse().map((e) => { if (!e.d) return e; const size = e.size ||= JSON.stringify(e.d).length; if (size <= LOG.each && (room -= size) >= 0) return e; const { d, size: _, twins, ...rest } = e; return rest; }).reverse();
  await chrome.storage.local.set({ log: list });
}
// `back` is when it was put back, or nothing if it still stands.
const mark = async (id, on) => { const list = await log(), e = list.find((x) => x.id === id); if (!e) return; if (on) e.back = Date.now(); else delete e.back; await chrome.storage.local.set({ log: list }); };
function putBack({ id }) {
  return inTurn(async () => {
    const e = (await log()).find((x) => x.id === id); if (!e?.d || e.back) throw new Error("That one can't be put back.");
    const cur = JSON.parse(JSON.stringify(await load())); await daily(cur);
    const { state, all } = BGUndo.putBack(e, cur, BGOps.tidy), d = BGUndo.diff(cur, state), s = await steps(), step = crypto.randomUUID();
    await save(state); await mark(id, true); await keep({ undo: [...s.undo, { id: step, name: e.name, d, of: id }].slice(-STEPS), redo: [] });
    return { result: { what: e.what, all }, undo: step };
  });
}
function change(name, args) {
  return inTurn(async () => {
    const state = await load(), before = BGOps.canUndo(name) ? structuredClone(state) : null;
    await daily(state, name === 'restore' ? 'Before you restored a backup' : null);
    const result = BGOps.ops[name](state, args);
    await save(state);
    if (name === 'wipe') { await forget(); await chrome.storage.local.remove('log'); await setRound(null); await chrome.storage.local.remove('pin'); await chrome.storage.session.remove('open'); await chrome.storage.local.set({ turned: Date.now() }); }
    // Starting again means nothing from before can come back.
    if (name === 'wipe' || name === 'restore') { await chrome.storage.session.remove('steps'); await sweep(state); }
    if (name === 'restore') await note({ name, what: 'restoring a backup' });
    const d = before && BGUndo.diff(JSON.parse(JSON.stringify(before)), JSON.parse(JSON.stringify(state)));
    if (!d) return { result };
    const s = await steps(), id = crypto.randomUUID();
    await keep({ undo: [...s.undo, { id, name, d }].slice(-STEPS), redo: [] });
    await note({ id, name, what: BGOps.whatWas(name), about: BGOps.aboutOf(args, before, state), d, twins: BGUndo.twins(d, state) });
    return { result, undo: id };
  });
}
// Takes back the last change, or puts it back again. With `id`, only if that's still the last one.
function undo({ redo = false, id = null } = {}) {
  return inTurn(async () => {
    const s = await steps(), from = redo ? s.redo : s.undo, to = redo ? s.undo : s.redo, last = from[from.length - 1];
    if (!last || (id && last.id !== id)) throw new Error(id ? "You've changed something else since. Press Undo again from there." : redo ? 'Nothing to put back.' : 'Nothing to undo.');
    const state = await load(), was = BGUndo.back(last.d, state), d = BGUndo.diff(state, was);
    from.pop(); if (d) { to.push({ ...last, d }); await save(was); }
    await keep(s); if (d) await mark(last.of || last.id, last.of ? redo : !redo);
    if (!d) throw new Error("That can't be undone any more, as it has changed since.");
    return { result: { what: BGOps.whatWas(last.name) } };
  });
}

// Receipt photos, each saved on its own. With `data` it saves one, without it gives one back.
const PHOTO = 'photo:', okPhoto = (d) => typeof d === 'string' && d.length < 4e6 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(d);
function photo({ id, data }) {
  return inTurn(async () => {
    if (!(await load()).receipts?.some((r) => r.id === id)) throw new Error('That receipt is gone.');
    if (data === undefined) return { result: (await chrome.storage.local.get(PHOTO + id))[PHOTO + id] || null };
    if (!okPhoto(data)) throw new Error("That photo can't be used. Try a JPEG or PNG.");
    await chrome.storage.local.set({ [PHOTO + id]: data }); return { result: true };
  });
}
// Clears photos whose receipt is gone.
async function sweep(state) {
  const keep = new Set([...(state.receipts || []).map((r) => r.id), ...(await days()).flatMap((d) => d.photos)].map((id) => PHOTO + id)), old = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith(PHOTO) && !keep.has(k));
  if (old.length) await chrome.storage.local.remove(old);
}

// Looks every hour while Chrome is open, and only for the kinds you've switched on in Settings.
async function check() {
  await queue.catch(() => {});
  const { state } = await chrome.storage.local.get('state');
  if (!state) return;
  // Not while Undo could still bring a receipt back.
  await inTurn(async () => { const s = await steps(); if (![...s.undo, ...s.redo].some((x) => /Receipt$/.test(x.name))) await sweep(await load()); }).catch(() => {});
  // A few at a time. Anything left waits for the next look.
  const list = BGFun.alerts(state).slice(0, 3);
  if (!list.length) return;
  await change('told', { ids: list.map((a) => a.id) });
  for (const a of list) await chrome.notifications.create(a.id, { type: 'basic', iconUrl: 'icon.png', title: a.title, message: a.text });
}
// A new install opens the website, which says what to do first.
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') chrome.tabs.create({ url: `${BGSites[0]}/app` }); });
const LOOK = { delayInMinutes: 1, periodInMinutes: 60 };
chrome.alarms.get('look').then((a) => a || chrome.alarms.create('look', LOOK));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'look') check(); if (a.name === 'round') inTurn(moveOn); });
async function openAlert(id) {
  // A bank that's out of date opens where you log in to it.
  const [kind, about] = id.split('|'), login = kind === 'stale' && Object.hasOwn(BG.LOGIN, about) ? BG.LOGIN[about] : null;
  const { site } = await chrome.storage.local.get('site'), tab = { shift: 'income/shifts', contract: 'checks/contracts', card: 'cash/cards', note: 'home/notes', own: 'checks/mine', doc: 'checks/dates', vehicle: 'costs/car', capsule: 'fun/capsule', checkin: 'months/checkin', meter: 'plan/meters', gap: 'checks/missing', limit: 'week', offer: 'savings/offers', rate: 'interest/rates', tax: 'invoices/tax', move: 'plan', late: 'income', price: 'months', stale: 'spend', backup: 'setup', owed: 'people', ends: 'savings', odd: 'checks', refund: 'checks', trial: 'checks', cancelled: 'checks', yearly: 'checks', week: 'week', roundup: 'savings', milestone: 'future', invoice: 'invoices', low: 'forecast', receipt: 'receipts', record: 'fun' }[id.split('|')[0]] || 'spend';
  chrome.tabs.create({ url: login || (site ? `${BGSites[0]}/app#${tab}` : chrome.runtime.getURL('dashboard.html')) });
  chrome.notifications.clear(id);
}
chrome.notifications.onClicked.addListener(openAlert);

// ---- reading every bank again ----
// Opens each bank's own login page in turn. It only watches what gets read, so logging in and out stays with you.
// Kept in memory, so closing Chrome ends it. { list: [bank], at, got: [account], quiet: when something was last read, done: [bank], missed: [bank] }
const QUIET = 10000;
let nextUp;
const round = async () => (await chrome.storage.session.get('round')).round || null, setRound = (r) => (r ? chrome.storage.session.set({ round: r }) : chrome.storage.session.remove('round'));
async function openBank(r) { await setRound(r); if (r.at < r.list.length) await chrome.tabs.create({ url: BG.LOGIN[r.list[r.at]] }); }
const onward = (r, ok) => ({ ...r, at: r.at + 1, got: [], quiet: 0, [ok ? 'done' : 'missed']: [...(ok ? r.done : r.missed), r.list[r.at]] });
const allIn = async (r) => BGKeep.needs(await load(), r.list[r.at]).every((id) => r.got.includes(id));
async function sayRound(r) { if (!r) return null; const need = r.at < r.list.length ? BGKeep.needs(await load(), r.list[r.at]) : []; return { list: r.list, at: r.at, done: r.done, missed: r.missed, need: need.length, got: need.filter((id) => r.got.includes(id)).length }; }
async function refresh({ act } = {}) {
  const r = await round(); clearTimeout(nextUp);
  if (act === 'start') { const list = BGKeep.dueBanks(await load()).map((b) => b.bank); if (!list.length) throw new Error('Every bank has been read today.'); await openBank({ list, at: 0, got: [], quiet: 0, done: [], missed: [] }); }
  else if (r && act === 'stop') await setRound(null);
  else if (r && r.at < r.list.length && ['next', 'skip'].includes(act)) await openBank(onward(r, act === 'next' && await allIn(r)));
  return { result: await sayRound(await round()) };
}
// After a read: notes which of the bank's balances it had, and once it has them all and it's gone quiet, moves on.
async function noteRead(bank, page) {
  const r = await round(); if (!r || r.list[r.at] !== bank) return;
  const { keys } = await load(), got = [...page.tiles, ...(page.txPage ? [page.txPage] : [])].filter((x) => x.balance != null).map((x) => keys[BGOps.keyOf(bank, x)]).filter((id) => id && id !== 'ignore');
  await setRound({ ...r, got: [...new Set([...r.got, ...got])], quiet: Date.now() });
  clearTimeout(nextUp); nextUp = setTimeout(() => inTurn(moveOn), QUIET + 50); chrome.alarms.create('round', { delayInMinutes: 0.5 });
}
async function moveOn() { const r = await round(); if (r && r.at < r.list.length && r.quiet && Date.now() - r.quiet >= QUIET && await allIn(r)) await openBank(onward(r, true)); }

// Things the pages can ask for that aren't changes to the saved data itself.
const ALSO = { round: async () => ({ result: await sayRound(await round()) }), refresh: (a) => inTurn(() => refresh(a)), undo, photo, goBack, putBack, history: async () => ({ result: (await log()).map(({ d, twins, size, ...e }) => ({ ...e, can: !!d && !e.back })).reverse() }), days: async () => ({ result: (await days()).map(({ photos, ...d }) => d).reverse() }), ...Object.fromEntries(Object.entries(BGPin.ops).map(([k, f]) => [k, (a) => inTurn(async () => ({ result: await f(a) }))])) };
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const fromBank = !sender.url?.startsWith(chrome.runtime.getURL(''));
  // The website may make the same changes as the dashboard, but only its own top page, and only while it's connected.
  const fromSite = fromBank && sender.frameId === 0 && BGSites.includes(new URL(sender.url).origin);
  let job;
  if (['gate', 'active'].includes(m.type) && (!fromBank || fromSite)) job = inTurn(async () => ({ result: await BGPin[m.type]() }));
  else if (m.type === 'capture' && fromBank) {
    // Trust the address Chrome reports, not what the page's script says.
    const bank = BG.bankFor(new URL(sender.url).hostname);
    if (!bank) return;
    job = change('capture', { bank, page: m.page }).then(async (r) => { await inTurn(() => noteRead(bank, m.page)).catch(() => {}); return r; });
  } else if (m.type === 'op' && (!fromBank || fromSite) && (Object.hasOwn(ALSO, m.op) || Object.hasOwn(BGOps.ops, m.op)) && !(fromSite && m.op === 'capture')) {
    job = (fromSite ? chrome.storage.local.get('site') : Promise.resolve({ site: true })).then(async ({ site }) => {
      if (!site) throw new Error('This website is not connected to BankGlance.');
      if (!BGPin.WHILE_LOCKED.includes(m.op) && (await BGPin.gate()).locked) throw new Error('BankGlance is locked. Type your PIN first.');
      return Object.hasOwn(ALSO, m.op) ? ALSO[m.op](m.args || {}) : change(m.op, m.args || {});
    });
  }
  else return;
  if (m.type === 'op' && m.op === 'setAlerts' && m.args?.on) job.then(check, () => {});
  job.then((r) => reply({ ok: true, ...r }), (e) => reply({ ok: false, error: e.message }));
  return true;
});
