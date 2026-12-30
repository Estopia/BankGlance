// Chrome's side panel: what you can spend, kept open while you browse. It can't see the page beside it, so you type the price.
(async () => {
  $('#eye').hidden = true;
  // Locking or unlocking anywhere starts this again, so nothing stays on show.
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.turned) location.reload(); });
  const locks = (await gate($('#app'))).pin, ask = async (type) => (await chrome.runtime.sendMessage({ type }).catch(() => null))?.result;
  $('#eye').hidden = false;
  let state, hidden, g, list, price = '', timer, moved = 0;
  if (locks) {
    const look = async () => { const x = await ask('gate'); clearTimeout(timer); if (!x || x.locked) return location.reload(); if (x.pin) timer = setTimeout(look, x.left + 200); };
    await ask('active'); look();
    for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(e, () => { if (Date.now() - moved < 10000) return; moved = Date.now(); ask('active'); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
  }
  const money = (p) => (hidden ? '£•••' : BG.fmt(p)), whole = (p) => (hidden ? '£•••' : BG.fmt(p).replace(/\.00$/, '')), pence = (v) => { const m = /^£?\s*(\d[\d,]*)(?:\.(\d{1,2}))?$/.exec(v.trim()); return m ? +m[1].replace(/,/g, '') * 100 + +(m[2] || '').padEnd(2, '0') : null; };
  const day = (d) => { const now = BG.today(); return d === now ? 'Today' : d === BG.addDays(now, 1) ? 'Tomorrow' : new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }); };
  const top = h('div', {}), answer = h('div', { 'aria-live': 'polite' }), rest = h('div', {}), said = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const box = h('input', { inputmode: 'decimal', name: 'price', autocomplete: 'off', placeholder: '£0.00', oninput: () => { price = box.value; said.textContent = ''; answers(); } }), name = h('input', { name: 'wish', maxlength: '80', autocomplete: 'off', placeholder: 'What is it?' });
  const wish = h('form', { onsubmit: async (e) => { e.preventDefault(); const p = pence(price); try { await op('saveWish', { name: name.value, price: p }); said.textContent = `${name.value.trim()} is on your wish list.`; name.value = ''; } catch (x) { said.textContent = x.message; } } }, h('label', { class: 'grow' }, 'Not now?', name), h('button', {}, 'Add to wish list'));
  const can = h('section', {}, h('h2', {}, 'Can I afford it?'), h('label', {}, 'Price', box), answer, wish, said);
  function answers() {
    const p = pence(price); wish.hidden = !(p > 0);
    if (!(p > 0)) return answer.replaceChildren(h('p', { class: 'muted small' }, 'Type the price of what you are looking at.'));
    list ||= BGGlance.points(g, state);
    const v = list && BGGlance.afford(list, p, state.settings.buffer, { money: whole, day }), left = g.safe && g.safe.left - p;
    answer.replaceChildren(...[v && h('p', {}, h('strong', { class: 'word' }, v.word)), v && h('p', {}, v.text), g.safe && h('p', { class: 'muted small' }, left < 0 ? `That's ${money(-left)} more than you have to spend before payday.` : `You'd have ${money(Math.floor(left / g.safe.days))} a day until ${day(g.safe.until)}, down from ${money(g.safe.perDay)}.`)].filter(Boolean));
  }
  function draw() {
    $('#eye').textContent = hidden ? 'Show amounts' : 'Hide amounts'; $('#eye').title = 'Or press H';
    const { safe, week, next, old } = g, now = BG.today();
    top.replaceChildren(...[
      safe ? h('div', {}, h('p', { class: 'muted small', style: 'margin:0' }, safe.left < 0 ? 'Short before payday' : 'Safe to spend each day'), h('p', { class: `big${safe.left < 0 ? ' bad' : ''}` }, money(safe.left < 0 ? -safe.left : safe.perDay)), safe.left >= 0 ? h('p', { class: 'muted small' }, `${money(safe.left)} until ${day(safe.until)}`) : null) : h('p', {}, 'Open one of your banks and log in. BankGlance reads the page for you.'),
      week ? h('p', { class: week.left < 0 ? 'bad' : '' }, `${money(Math.abs(week.left))} ${week.left < 0 ? 'over your weekly limit' : `left this week, about ${money(week.perDay)} a day`}`) : null].filter(Boolean));
    can.hidden = !safe;
    rest.replaceChildren(...[
      next.length ? h('section', {}, h('h2', {}, 'Next to go out'), h('ul', { class: 'rows' }, next.slice(0, 6).map((b) => h('li', {}, h('span', { class: 'grow' }, BG.calm(b.name), h('span', { class: 'sub' }, day(b.on))), h('span', { class: 'num' }, money(b.amount)))))) : null,
      old.length ? h('p', { class: 'muted small' }, `Not read for a while: ${old.map(([bank, at]) => `${bank}, ${BG.daysBetween(at, now)} days`).join('; ')}.`) : null].filter(Boolean));
    if (safe) answers();
  }
  async function load() { const x = await chrome.storage.local.get(['state', 'hidden']); state = x.state; hidden = x.hidden; if (state) state.tx = BG.settle(state); g = BGGlance.glance(state); list = null; draw(); }
  await load(); $('#app').replaceChildren(top, can, rest);
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.state || c.hidden)) load(); });
  // It can stay open past midnight.
  let on = BG.today(); setInterval(() => { if (BG.today() !== on) { on = BG.today(); load(); } }, 60000);
  const hide = () => chrome.storage.local.set({ hidden: !hidden });
  $('#eye').addEventListener('click', hide);
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && !e.target.closest('input')) hide(); });
})();
