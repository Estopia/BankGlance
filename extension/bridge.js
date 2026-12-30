// Runs only on the BankGlance website. Hands it the saved data, and passes changes back, once you've connected it from the popup.
(function () {
  if (window !== top || !BGSites.includes(location.origin)) return;
  const send = (m) => window.postMessage({ from: 'bankglance-extension', ...m }, location.origin);
  const alive = () => !!chrome.runtime?.id;

  let asked = 0;
  async function tell() {
    if (!alive()) return send({ type: 'stale' });
    // Only the newest answer counts, so an older one can't arrive after it's been locked.
    const mine = ++asked;
    const { site } = await chrome.storage.local.get('site');
    if (!site) return send({ type: 'off' });
    const version = chrome.runtime.getManifest().version, r = await chrome.runtime.sendMessage({ type: 'gate' }), g = r?.result;
    if (!g) throw new Error('No answer');
    if (mine !== asked) return;
    clearTimeout(timer); timer = null;
    // While it's locked, the page is told that and nothing else.
    if (g.locked) return send({ type: 'locked', version, wait: g.wait, resetAt: g.resetAt });
    if (g.pin) timer = setTimeout(check, g.left + 200);
    const { state, hidden } = await chrome.storage.local.get(['state', 'hidden']);
    if (mine !== asked) return;
    send({ type: 'state', state: state || null, version, hidden, pin: g.pin ? g.mins : null });
  }
  let timer, moved = 0;
  // Time's up, unless you've been busy in another tab since.
  async function check() {
    if (!alive()) return;
    const g = (await chrome.runtime.sendMessage({ type: 'gate' }).catch(() => null))?.result;
    clearTimeout(timer);
    if (g?.locked) tell(); else if (g?.pin) timer = setTimeout(check, g.left + 200);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && timer) check(); });
  const busy = (w) => { for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel']) w.addEventListener(e, (x) => { if (!x.isTrusted || !timer || Date.now() - moved < 10000 || !alive()) return; moved = Date.now(); chrome.runtime.sendMessage({ type: 'active' }).catch(() => {}); }, { capture: true, passive: true }); };
  busy(window);
  // Pages side by side are frames of this same site, and what you do in one never reaches this page by itself.
  document.addEventListener('load', (e) => { if (e.target.tagName !== 'IFRAME') return; try { if (e.target.contentWindow.location.origin === location.origin) busy(e.target.contentWindow); } catch { /* Not one of ours. */ } }, true);
  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'bankglance-site') return;
    const { type, id, op, args } = e.data;
    if (type === 'hello') return tell().catch(() => send({ type: 'stale' }));
    // Hiding amounts here hides them in the popup too, and the other way round.
    if (type === 'hide') { if (alive() && (await chrome.storage.local.get('site')).site) chrome.storage.local.set({ hidden: !!e.data.on }); return; }
    if (type !== 'op') return;
    if (!alive()) { send({ type: 'reply', id, ok: false, error: 'BankGlance was reloaded. Refresh this page.' }); return send({ type: 'stale' }); }
    const r = await chrome.runtime.sendMessage({ type: 'op', op, args }).catch(() => null);
    send({ type: 'reply', id, ok: !!r?.ok, result: r?.result, undo: r?.undo, error: r?.error || (r?.ok ? undefined : 'That did not save. Try again.') });
  });
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.state || c.site || c.hidden || c.turned)) tell(); });
})();
