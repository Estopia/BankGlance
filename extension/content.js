// Runs on bank pages. Reads what's on screen once the page settles and hands it to the extension. Never clicks or types.
(function () {
  const bank = BG.bankFor(location.hostname);
  if (!bank) return;
  let timer, first = 0, last = '', status = { bank, state: 'waiting' };

  function run() {
    first = 0;
    if (!chrome.runtime?.id) return;
    let r;
    try { r = BGReader.read(document, bank); } catch (e) { status = { bank, state: 'error', detail: String(e.message) }; return; }
    // Help pages show examples, not your own standing orders.
    if (/\/(help|support|support-centre|aboutonline)\//.test(location.pathname)) r.orders = [];
    status = { bank, state: r.login ? 'login' : r.txPage || r.tiles.length || r.orders?.length ? 'read' : 'nothing', rows: r.txPage?.rows.length || 0, balances: r.tiles.length + (r.txPage?.balance != null ? 1 : 0), orders: r.orders?.length || 0 };
    if (status.state !== 'read') return;
    const body = JSON.stringify(r);
    if (body === last) return;
    chrome.runtime.sendMessage({ type: 'capture', bank, page: r }).then((x) => { if (x?.ok) last = body; }).catch(() => {});
  }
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
