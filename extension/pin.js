// The PIN. It decides whether the website, popup and dashboard are given any data. The data itself isn't encrypted.
// Kept in the browser's storage beside the data, never inside it, so it's not in a backup.
(function (root) {
  const ROUNDS = 300000, TRIES = 5, WAIT = 60000, RESET = 24 * 3600000, MINS = [1, 5, 15, 30];
  const hex = (b) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('');
  async function hash(pin, salt, rounds) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: rounds }, key, 256));
  }
  const get = async () => (await chrome.storage.local.get('pin')).pin || null;
  const opened = async () => (await chrome.storage.session.get('open')).open || 0;
  // Pages watch this to know when to look again.
  const turn = () => chrome.storage.local.set({ turned: Date.now() });

  async function gate(now = Date.now()) {
    let pin = await get();
    if (pin?.resetAt && now >= pin.resetAt) { await chrome.storage.local.remove('pin'); pin = null; }
    if (!pin) return { pin: false, locked: false };
    const at = await opened(), left = at ? at + pin.mins * 60000 - now : 0, locked = left <= 0;
    return { pin: true, mins: pin.mins, locked, left: locked ? 0 : left, wait: Math.max(0, (pin.until || 0) - now), resetAt: pin.resetAt || null };
  }
  // You did something, so the time starts again. It never opens what's already locked.
  async function active() { const g = await gate(); if (g.pin && !g.locked) await chrome.storage.session.set({ open: Date.now() }); return g; }
  async function right(pin, typed) {
    const now = Date.now();
    if ((pin.until || 0) > now) throw new Error(`Too many tries. Wait ${Math.ceil((pin.until - now) / 1000)} seconds.`);
    if (typeof typed === 'string' && /^\d{4,8}$/.test(typed) && (await hash(typed, pin.salt, pin.rounds)) === pin.hash) return true;
    const tries = (pin.tries || 0) + 1, out = tries >= TRIES;
    await chrome.storage.local.set({ pin: { ...pin, tries: out ? 0 : tries, until: out ? now + WAIT : 0 } });
    throw new Error(out ? "That's five wrong tries. Wait a minute." : "That's not the PIN.");
  }
  const ops = {
    async unlock({ pin: typed }) {
      const pin = await get(); if (!pin) return;
      await right(pin, typed);
      const { resetAt, tries, until, ...rest } = pin;
      await chrome.storage.session.set({ open: Date.now() }); await chrome.storage.local.set({ pin: rest }); await turn();
      return { stopped: !!resetAt };
    },
    async lock() { if (await get()) { await chrome.storage.session.remove('open'); await turn(); } },
    // Setting a new one, changing it or its minutes, or switching it off. Any of those needs the PIN you have now.
    async setPin({ now: typed, pin: next, mins, off }) {
      const pin = await get();
      if (pin) await right(pin, typed);
      if (off) { await chrome.storage.local.remove('pin'); await turn(); return; }
      if (!MINS.includes(mins)) throw new Error('Pick how long to wait before locking.');
      if (next && !/^\d{4,8}$/.test(next)) throw new Error('Use 4 to 8 digits.');
      if (!next && !pin) throw new Error('Type a PIN first.');
      const salt = next ? hex(crypto.getRandomValues(new Uint8Array(16))) : pin.salt;
      await chrome.storage.session.set({ open: Date.now() });
      await chrome.storage.local.set({ pin: { salt, rounds: next ? ROUNDS : pin.rounds, hash: next ? await hash(next, salt, ROUNDS) : pin.hash, mins } }); await turn();
    },
    // For a forgotten PIN. Slow on purpose, and typing the right PIN before then stops it.
    async resetPin({ stop }) {
      const pin = await get(); if (!pin) return;
      const { resetAt, ...rest } = pin;
      await chrome.storage.local.set({ pin: stop ? rest : { ...rest, resetAt: resetAt || Date.now() + RESET } }); await turn();
    },
  };
  root.BGPin = { gate, active, ops, WHILE_LOCKED: ['unlock', 'resetPin'] };
})(globalThis);
