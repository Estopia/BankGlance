// Runs only on the BankGlance website. Hands it the saved data, and passes back what it saves, once you've connected it from the popup.
(function () {
  if (window !== top || !BGSites.includes(location.origin)) return;
  const send = (m) => window.postMessage({ from: 'bankglance-extension', ...m }, location.origin);
  const alive = () => !!chrome.runtime?.id;
  const ask = async (m) => { const r = await chrome.runtime.sendMessage(m); if (!r?.ok) throw new Error(r?.error || 'No answer'); return r.result; };

  // `have` is the version this page already has, so the data isn't sent again when only something small has changed.
  let asked = 0, have;
  async function tell(again = false) {
    if (!alive()) return send({ type: 'stale' });
    // Only the newest answer counts, so an older one can't arrive after it's been locked.
    const mine = ++asked, { site } = await chrome.storage.local.get('site');
    if (again) have = undefined;
    if (!site) { have = undefined; return send({ type: 'off' }); }
    const version = chrome.runtime.getManifest().version, g = await ask({ type: 'gate' });
    if (mine !== asked) return;
    clearTimeout(timer); timer = null;
    // While it's locked, the page is told that and nothing else.
    const shut = () => { have = undefined; send({ type: 'locked', keeps: 1, version, lock: g.lock, wait: g.wait, resetAt: g.resetAt }); };
    if (g.locked) return shut();
    if (g.lock) timer = setTimeout(check, g.left + 200);
    let saved; try { saved = await ask({ type: 'op', op: 'load', args: { have } }); } catch (e) { if (mine !== asked) return; if ((await ask({ type: 'gate' })).locked) return shut(); throw e; }
    const { hidden } = await chrome.storage.local.get('hidden');
    if (mine !== asked) return;
    have = saved.rev; send({ type: 'state', keeps: 1, ...saved, version, hidden, lock: g.lock, pin: g.lock ? g.mins : null });
  }
  let timer, moved = 0;
  // Time's up, unless you've been busy in another tab since.
  async function check() {
    if (!alive()) return;
    const g = await ask({ type: 'gate' }).catch(() => null); clearTimeout(timer);
    if (g?.locked) tell(); else if (g?.lock) timer = setTimeout(check, g.left + 200);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && timer) check(); });
  const busy = (w) => { for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel']) w.addEventListener(e, (x) => { if (!x.isTrusted || !timer || Date.now() - moved < 10000 || !alive()) return; moved = Date.now(); chrome.runtime.sendMessage({ type: 'active' }).catch(() => {}); }, { capture: true, passive: true }); };
  busy(window);
  // Pages side by side are frames of this same site, and what you do in one never reaches this page by itself.
  document.addEventListener('load', (e) => { if (e.target.tagName !== 'IFRAME') return; try { if (e.target.contentWindow.location.origin === location.origin) busy(e.target.contentWindow); } catch { /* Not one of ours. */ } }, true);
  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.from !== 'bankglance-site') return;
    const { type, id, op, args } = e.data;
    if (type === 'hello') return tell(true).catch(() => send({ type: 'stale' }));
    // Hiding amounts here hides them in your other BankGlance tabs too.
    if (type === 'hide') { if (alive() && (await chrome.storage.local.get('site')).site) chrome.storage.local.set({ hidden: !!e.data.on }); return; }
    if (type !== 'op') return;
    if (!alive()) { send({ type: 'reply', id, ok: false, error: 'BankGlance was reloaded. Refresh this page.' }); return send({ type: 'stale' }); }
    const r = await chrome.runtime.sendMessage({ type: 'op', op, args }).catch(() => null);
    // What this page has just saved, it already has.
    if (r?.ok && op === 'save' && Number.isInteger(r.result?.rev) && args?.put?.state) have = r.result.rev;
    if (r?.ok && op === 'load') have = r.result.rev;
    send({ type: 'reply', id, ok: !!r?.ok, result: r?.result, error: r?.error || (r?.ok ? undefined : 'That did not save. Try again.') });
  });
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && (c.rev || c.inbox || c.site || c.hidden || c.turned)) tell().catch(() => {}); });
})();
