// Only about reading: what this page gave, what was missed, and what's left to open. Your money itself is on the website.
const $ = (s) => document.querySelector(s);
// Builds elements with text only, so nothing read from a page can run as code.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v); }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false)); return el;
}
async function ask(m) { const r = await chrome.runtime.sendMessage(m); if (!r?.ok) throw new Error(r?.error || "That didn't work. Try again."); return r.result; }
const op = (name, args = {}) => ask({ type: 'op', op: name, args }), many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// The banks' own logos aren't in the public code, so without one it shows an initial.
const LOGOS = { Nationwide: 'nationwide', Santander: 'santander', 'The Co-operative Bank': 'coop', NatWest: 'natwest', 'Bank of Scotland': 'bos', Revolut: 'revolut', 'Trading 212': 't212', 'NS&I': 'nsandi' };
function badge(bank, little = false) { const c = `badge${little ? ' little' : ''}`, letter = () => h('span', { class: c, 'aria-hidden': 'true' }, bank.replace(/^The /, '')[0]); if (!Object.hasOwn(LOGOS, bank)) return letter(); const i = h('img', { class: c, src: `banks/${LOGOS[bank]}.png`, alt: '' }); i.addEventListener('error', () => i.replaceWith(letter())); return i; }

// The unlock box, while it's locked. Answers once it's open.
async function gate(box) {
  let g = await ask({ type: 'gate' });
  while (g.locked) {
    const word = g.lock === 'password' ? 'password' : 'PIN';
    await new Promise((open) => {
      const typed = h('input', { type: 'password', name: word.toLowerCase(), autocomplete: 'off', maxlength: word === 'PIN' ? 8 : 200, inputmode: word === 'PIN' ? 'numeric' : null }), said = h('p', { class: 'small bad', role: 'alert' }), go = h('button', { class: 'primary' }, 'Unlock');
      const form = h('form', { onsubmit: async (e) => { e.preventDefault(); const v = typed.value; typed.value = ''; go.disabled = true; said.textContent = ''; try { await op('unlock', { [word.toLowerCase()]: v }); open(); } catch (x) { said.textContent = x.message; } go.disabled = false; typed.focus(); } }, h('label', {}, `Your ${word}`, typed), go);
      const when = () => (g.resetAt ? `The PIN comes off at ${new Date(g.resetAt).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. Your data stays.` : null);
      const reset = word === 'PIN' ? h('p', { class: 'muted small' }, when() || h('button', { class: 'link', type: 'button', onclick: async () => { await op('resetPin'); g = await ask({ type: 'gate' }); reset.textContent = when(); } }, 'Forgot it? Take it off in 24 hours')) : h('p', { class: 'muted small' }, "Banks you open are still read, and added when you unlock.");
      box.replaceChildren(h('section', {}, h('h1', {}, 'BankGlance is locked'), form, said, reset)); typed.focus();
    });
    g = await ask({ type: 'gate' });
  }
  return g;
}

(async () => {
  document.documentElement.dataset.look = (await chrome.storage.local.get('look')).look || 'auto';
  const app = $('#app'), g = await gate(app); if (g.lock) { ask({ type: 'active' }).catch(() => {}); $('#lock').hidden = false; $('#lock').onclick = async () => { await op('lock'); location.reload(); }; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let { site } = await chrome.storage.local.get('site'), st = null, i = null;
  const look = async () => { [st, i] = await Promise.all([tab ? chrome.tabs.sendMessage(tab.id, { type: 'status' }, { frameId: 0 }).catch(() => null) : null, ask({ type: 'info' })]); };
  const note = h('p', { class: 'small muted', role: 'status' }), say = (t) => { note.textContent = t; note.hidden = !t; }; say('');
  const go = (url) => { chrome.tabs.create({ url }); window.close(); }, home = async (page = '') => { await chrome.storage.local.set({ site: true }); go(`${BGSites[0]}/app${page}`); };
  const ago = (d) => { const n = BGText.daysBetween(d, i.now); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
  const copy = h('button', { onclick: async () => { const r = await chrome.tabs.sendMessage(tab.id, { type: 'layout' }, { frameId: 0 }); await navigator.clipboard.writeText(r.text); say('Copied. Names, numbers and amounts are blanked out, but have a quick look before you share it.'); } }, 'Copy page layout');

  // This page, when it's a bank's.
  function page() {
    if (!st) return i.ready || i.pages ? null : h('section', {}, h('h1', {}, 'Log in to one of your banks'), h('p', { class: 'muted' }, 'BankGlance reads the page once your accounts are on screen. It never clicks or types.'));
    const read = [st.balances && many(st.balances, 'balance'), st.rows && many(st.rows, 'payment'), st.orders && many(st.orders, 'standing order')].filter(Boolean), list = read.length > 1 ? `${read.slice(0, -1).join(', ')} and ${read.at(-1)}` : read[0];
    const words = st.failed ? ["This page was read, but it didn't save. Refresh it to try again.", 'bad'] : st.state === 'login' ? ['Waiting for you to log in.'] : st.state === 'read' ? [list ? `Read ${list}.` : 'Read this page. There was nothing new on it.', 'good'] : st.state === 'error' ? ["This page couldn't be read.", 'bad'] : st.state === 'waiting' ? ['Reading this page…'] : ['No balances or payments found on this page yet.'];
    const missed = st.skipped > 0, odd = st.changed || missed || st.state === 'error';
    return h('section', { class: odd ? 'note' : null }, h('div', { class: 'head' }, badge(st.bank), h('div', {}, h('h1', {}, st.bank), h('p', { class: words[1] || 'muted' }, words[0]))),
      missed ? h('p', {}, h('strong', {}, `${many(st.skipped, 'payment')} couldn't be read`), `, so ${st.skipped === 1 ? "it isn't" : "they aren't"} in BankGlance.`) : null,
      st.changed ? h('p', {}, h('strong', {}, 'This page looks different from before.'), ` ${st.state === 'read' ? "Check what was read is right." : "The bank may have changed it, so nothing was read."}`) : null,
      odd ? h('div', { class: 'acts' }, copy) : null);
  }
  // This bank's accounts that haven't been read today.
  function left() {
    if (!st || st.state === 'login') return null;
    const mine = i.accounts.filter((a) => a.bank === st.bank), rest = mine.filter((a) => a.at < i.now || (a.txAt && a.txAt < i.now)); if (!mine.length) return null;
    if (!rest.length) return h('section', {}, h('p', { class: 'good' }, mine.length === 1 ? 'This account is up to date.' : `${mine.length === 2 ? 'Both' : `All ${mine.length}`} accounts here are up to date.`));
    return h('section', {}, h('h2', {}, 'Left to open here'), h('ul', {}, rest.map((a) => h('li', {}, h('span', { class: 'grow' }, a.name, h('span', { class: 'sub' }, a.at < i.now ? `Last read ${ago(a.at)}` : `Balance read. Payments last read ${ago(a.txAt)}`))))));
  }
  const fresh = () => (i.waiting ? h('section', { class: 'note' }, h('div', { class: 'head' }, h('div', {}, h('h2', {}, i.waiting === 1 ? 'A new account to check' : `${i.waiting} new accounts to check`), h('p', { class: 'small muted' }, i.waiting === 1 ? "Its balance isn't counted until you say it's right." : "Their balances aren't counted until you say they're right.")), h('button', { class: 'slim', onclick: () => home() }, 'Check'))) : null);
  // Going round the banks, one at a time.
  const turn = async (act) => { try { i.round = await op('refresh', { act }); say(''); if (act !== 'stop' && i.round && i.round.at < i.round.list.length) return window.close(); } catch (e) { say(e.message); } draw(); };
  function banks() {
    const r = i.round;
    if (r && r.at >= r.list.length) return h('section', {}, h('h2', {}, r.missed.length ? 'Finished, with some missed' : 'Every bank is up to date'), r.missed.length ? h('p', { class: 'muted' }, `Not fully read: ${r.missed.join(', ')}.`) : null, h('div', { class: 'acts' }, h('button', { onclick: () => turn('stop') }, 'Done')));
    if (r) return h('section', {}, h('div', { class: 'head' }, badge(r.list[r.at]), h('div', {}, h('h2', {}, `Bank ${r.at + 1} of ${r.list.length}: ${r.list[r.at]}`), h('p', { class: 'muted' }, r.got === r.need ? 'Every balance read. The next bank opens by itself.' : r.got ? `${r.got} of ${many(r.need, 'balance')} read.` : 'Log in as normal.'))), h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: () => turn('next') }, r.at + 1 === r.list.length ? 'Finish' : 'Next bank'), h('button', { onclick: () => turn('skip') }, 'Skip'), h('button', { onclick: () => turn('stop') }, 'Stop')));
    const due = i.due.filter((b) => b !== st?.bank || st.state === 'nothing'); if (!Object.keys(i.seen).length) return null;
    if (!i.due.length) return h('section', {}, h('p', { class: 'good' }, 'Every bank has been read today.')); if (!due.length) return null;
    return h('section', {}, h('div', { class: 'head' }, h('div', {}, h('h2', {}, 'Not read today')), h('button', { class: 'slim', onclick: () => turn('start') }, i.due.length === 1 ? 'Refresh it' : 'Refresh all')), h('ul', {}, due.map((b) => h('li', {}, badge(b, true), h('span', { class: 'grow' }, b, h('span', { class: 'sub' }, `Read ${ago(i.seen[b])}`)), h('button', { class: 'slim', 'aria-label': `Log in to ${b}`, onclick: () => go(BGText.LOGIN[b]) }, 'Log in')))));
  }
  function draw() {
    app.replaceChildren(...[page(), left(), fresh(), banks(), h('button', { class: 'primary wide', onclick: () => home() }, site ? 'Open BankGlance' : 'Connect and open BankGlance'),
      h('p', { class: 'muted small', style: 'margin:0 6px' }, !site ? `Your money shows at ${BGSites[0].replace(/^https?:\/\//, '')}. Connecting lets that page read and save it. It never leaves this computer.` : i.pages ? `${many(i.pages, 'page')} read since you last opened it.` : 'Everything read so far has been added.'),
      note, h('footer', {}, st && st.state !== 'login' && !(st.changed || st.skipped || st.state === 'error') ? h('button', { class: 'link small', onclick: () => copy.click() }, 'Copy page layout') : null, site ? h('button', { class: 'link small', onclick: async () => { await chrome.storage.local.set({ site: false }); site = false; draw(); say('Website disconnected.'); } }, 'Disconnect website') : null)].filter(Boolean));
  }
  await look(); draw();
  // Keeps up while it's open: a page can finish reading a moment later.
  let was = JSON.stringify([st, i]); setInterval(async () => { try { await look(); } catch { return location.reload(); } const now = JSON.stringify([st, i]); if (now !== was) { was = now; draw(); } }, 1200);
})();
