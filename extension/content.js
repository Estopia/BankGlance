// Runs on bank pages. Reads what's on screen once the page settles and hands it to the extension. Never clicks or types.
(function () {
  const bank = BGText.bankFor(location.hostname);
  if (!bank) return;
  let timer, slow, first = 0, last = '', told = '', differs = false, status = { bank, state: 'waiting' };
  // The page's address with anything that could be about you taken out, to tell one kind of page from another.
  const kind = () => location.hostname + location.pathname.split('/').map((p) => (/\d/.test(p) || p.length > 40 ? '*' : p)).join('/');
  const tell = (m) => chrome.runtime.sendMessage({ type: 'page', ...m });

  function run() {
    first = 0; clearTimeout(slow);
    if (!chrome.runtime?.id) return;
    let r;
    try { r = BGReader.read(document, bank); } catch (e) { status = { bank, state: 'error', detail: String(e.message) }; return say(); }
    // Help pages show examples, not your own standing orders.
    if (/\/(help|support|support-centre|aboutonline)\//.test(location.pathname)) r.orders = [];
    const rows = r.txPage?.rows.length || 0, balances = r.tiles.length + (r.txPage?.balance != null ? 1 : 0), orders = r.orders?.length || 0;
    const was = status; status = { bank, state: r.login ? 'login' : r.txPage || r.tiles.length || orders ? 'read' : 'nothing', rows, balances, orders, skipped: r.txPage?.skipped || 0, exact: !!r.exact, changed: false };
    // A page can take a while to fill in, so finding nothing only counts once it's still nothing a few seconds later.
    if (status.state === 'nothing') { slow = setTimeout(() => { status.amounts = BGReader.amounts(document); say(); }, 5000); return; }
    if (status.state !== 'read') return;
    const body = JSON.stringify(r);
    if (body === last) { status.changed = was.changed; status.saved = was.saved; return; }
    const mine = status;
    tell({ page: r, about: about() }).then((x) => { if (x?.ok) { last = body; mine.saved = true; mine.changed = !!x.result?.changed; } else mine.failed = true; }).catch(() => { mine.failed = true; });
  }
  const about = () => ({ kind: kind(), state: status.state, rows: status.rows || 0, balances: status.balances || 0, skipped: status.skipped || 0, exact: !!status.exact, amounts: status.amounts || 0 });
  function say() { const a = about(), said = JSON.stringify(a), mine = status; if (said === told) { mine.changed = differs; return; } told = said; tell({ about: a }).then((x) => { mine.changed = differs = !!x?.result?.changed; }).catch(() => {}); }
  // Wait for a quiet second, but don't wait forever on a page that keeps changing.
  function soon() {
    first ||= Date.now();
    clearTimeout(timer);
    timer = setTimeout(run, Date.now() - first > 6000 ? 0 : 1000);
  }
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  soon();

  chrome.runtime.onMessage.addListener((m, _s, reply) => {
    if (window !== top) return;
    if (m.type === 'status') reply(status);
    if (m.type === 'layout') reply({ text: `${bank}\n${BGReader.layout(document)}` });
  });
})();
