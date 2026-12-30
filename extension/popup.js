(async () => {
  $('#eye').hidden = true;
  const locks = (await gate($('#app'))).pin;
  $('#eye').hidden = false;
  if (locks) chrome.runtime.sendMessage({ type: 'active' });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const saved = await chrome.storage.local.get(['state', 'site', 'hidden']), { state, site } = saved, now = BG.today();
  let { hidden } = saved;
  const st = await chrome.tabs.sendMessage(tab.id, { type: 'status' }, { frameId: 0 }).catch(() => null);
  if (state) state.tx = BG.settle(state);
  const n = Object.keys(state?.pending || {}).length, many = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const say = !st ? null
    : st.state === 'login' ? `${st.bank}: waiting for you to log in.`
    : st.state === 'read' ? `${st.bank}: read ${many(st.balances, 'balance')} and ${many(st.rows, 'transaction')}${st.orders ? `, and ${many(st.orders, 'standing order')}` : ''} on this page.`
    : st.state === 'error' ? `${st.bank}: this page couldn't be read.`
    : `${st.bank}: no balances or transactions found on this page yet.`;
  const note = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const openTab = (url) => { chrome.tabs.create({ url }); window.close(); };
  const money = (p) => (hidden ? '£•••' : BG.fmt(p));
  const day = (d) => (d === now ? 'Today' : d === BG.addDays(now, 1) ? 'Tomorrow' : new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }));

  const { accs, safe, week, old, next: soon } = BGGlance.glance(state, now), next = soon.slice(0, 4);
  const due = BGKeep.dueBanks(state, now).length;
  // Going round the banks, one at a time.
  let round = await op('round', {}).catch(() => null);
  const turn = async (act) => { try { round = await op('refresh', { act }); } catch (e) { note.textContent = e.message; } if (act !== 'stop' && round && round.at < round.list.length) window.close(); else draw(); };
  const going = () => {
    if (!round) return null;
    if (round.at >= round.list.length) return h('section', { class: 'round' }, h('h2', {}, round.missed.length ? 'Finished, with some missed' : 'Every bank is up to date'), round.missed.length ? h('p', { class: 'small' }, `Not fully read: ${round.missed.join(', ')}.`) : null, h('button', { onclick: () => turn('stop') }, 'Done'));
    return h('section', { class: 'round' }, h('h2', {}, `Refreshing bank ${round.at + 1} of ${round.list.length}`), h('p', {}, `${round.list[round.at]}: ${round.got === round.need ? 'every balance read. The next bank opens by itself.' : round.got ? `${round.got} of ${many(round.need, 'balance')} read.` : 'log in as normal.'}`),
      h('div', { class: 'more' }, h('button', { class: 'primary', onclick: () => turn('next') }, round.at + 1 === round.list.length ? 'Finish' : 'Next bank'), h('button', { onclick: () => turn('skip') }, 'Skip'), h('button', { onclick: () => turn('stop') }, 'Stop')));
  };
  const list = (title, rows) => h('section', {}, h('h2', {}, title), h('ul', { class: 'rows' }, rows));

  function draw() {
    $('#eye').textContent = hidden ? 'Show amounts' : 'Hide amounts'; $('#eye').title = 'Or press H';
    $('#app').replaceChildren(...[
      safe ? h('div', {}, h('p', { class: 'muted small', style: 'margin:0' }, safe.left < 0 ? 'Short before payday' : 'Safe to spend each day'), h('p', { class: `big${safe.left < 0 ? ' bad' : ''}` }, money(safe.left < 0 ? -safe.left : safe.perDay))) : null,
      week ? h('p', { class: week.left < 0 ? 'bad' : '' }, `${money(Math.abs(week.left))} ${week.left < 0 ? 'over your weekly limit' : `left this week, about ${money(week.perDay)} a day`}`) : null,
      going(),
      say ? h('p', {}, say) : !accs.length ? h('p', {}, 'Open one of your banks and log in. BankGlance reads the page for you.') : null,
      next.length ? list('Next to go out', next.map((b) => h('li', {}, h('span', { class: 'grow' }, BG.calm(b.name), h('span', { class: 'sub' }, day(b.on))), h('span', { class: 'num' }, money(b.amount))))) : null,
      old.length ? list('Log in to refresh', old.map(([bank, at]) => h('li', {}, h('span', { class: 'grow' }, bank, h('span', { class: 'sub' }, `Read ${BG.daysBetween(at, now)} days ago`)), BG.LOGIN[bank] ? h('button', { 'aria-label': `Log in to ${bank}`, onclick: () => openTab(BG.LOGIN[bank]) }, 'Log in') : null))) : accs.length ? h('p', { class: 'muted small' }, 'Every bank has been read in the last three days.') : null,
      due && !round ? h('button', { onclick: () => turn('start') }, due === 1 ? 'Refresh 1 bank' : `Refresh all ${due} banks`) : null,
      n ? h('p', { class: 'small' }, `${many(n, 'new account')} to check.`) : null,
      h('button', { class: 'primary', onclick: async () => { await chrome.storage.local.set({ site: true }); openTab(`${BGSites[0]}/app`); } }, site ? 'Open website' : 'Connect and open website'),
      // Chrome only opens it straight from a press.
      chrome.sidePanel ? h('button', { onclick: () => { chrome.sidePanel.open({ windowId: tab.windowId }).then(() => window.close(), (e) => { note.textContent = e.message; }); } }, 'Keep open at the side') : null,
      site ? null : h('p', { class: 'muted small' }, `Lets ${BGSites[0].replace(/^https?:\/\//, '')} show and change your BankGlance data.`),
      h('details', {}, h('summary', {}, 'More'), h('div', { class: 'more' },
        h('button', { onclick: () => openTab(chrome.runtime.getURL('dashboard.html')) }, 'Open built-in dashboard'),
        st && st.state !== 'login' ? h('button', { onclick: async () => {
          const r = await chrome.tabs.sendMessage(tab.id, { type: 'layout' }, { frameId: 0 });
          await navigator.clipboard.writeText(r.text);
          note.textContent = 'Copied. Names, numbers and amounts are blanked out, but have a quick look before you share it.';
        } }, 'Copy page layout') : null,
        locks ? h('button', { onclick: async () => { await op('lock', {}); location.reload(); } }, 'Lock now') : null,
        site ? h('button', { onclick: async () => { await chrome.storage.local.set({ site: false }); note.textContent = 'Website disconnected.'; } }, 'Disconnect website') : null)),
      note,
    ].filter(Boolean));
  }
  const hide = () => { hidden = !hidden; chrome.storage.local.set({ hidden }); draw(); };
  $('#eye').addEventListener('click', hide);
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'h' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) hide(); });
  draw();
})();
