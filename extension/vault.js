// Optional encryption. With a password on, everything private is encrypted before it's saved, and only the password opens it.
// A random key does the encrypting, and the password unlocks that key, so changing the password doesn't mean encrypting it all again.
// Pages read while it's locked are sealed with a public key: anyone could add one, but only the password can open them.
// The open key lives only in chrome.storage.session, which is memory, and which web pages and bank pages can't read.
(function (root) {
  const ROUNDS = 600000, TRIES = 5, WAIT = 60000, MINS = [1, 5, 15, 30], LEAST = 8, MOST = 200, subtle = crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
  const to64 = (b) => { b = new Uint8Array(b); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const random = (n) => crypto.getRandomValues(new Uint8Array(n)), CURVE = { name: 'ECDH', namedCurve: 'P-256' };
  // Marks a value as encrypted. The website can't save anything that looks like one.
  const MARK = '__sealed', isSealed = (v) => !!v && typeof v === 'object' && Object.hasOwn(v, MARK);

  const meta = async () => (await chrome.storage.local.get('vault')).vault || null;
  const turn = () => chrome.storage.local.set({ turned: Date.now() });

  // ---- keys ----
  async function fromPassword(password, salt, rounds) {
    const base = await subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: from64(salt), iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  const about = (m) => enc.encode(['BankGlance vault', 1, m.rounds, m.salt, m.pub].join('|'));
  // Both keys, locked with the password. What isn't secret is checked too, so none of it can be swapped unnoticed.
  async function wrap(keys, password, pub) {
    const m = { v: 1, rounds: ROUNDS, salt: to64(random(16)), iv: to64(random(12)), pub };
    m.keys = to64(await subtle.encrypt({ name: 'AES-GCM', iv: from64(m.iv), additionalData: about(m) }, await fromPassword(password, m.salt, m.rounds), enc.encode(JSON.stringify(keys))));
    return m;
  }
  const unwrap = async (m, password) => JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: from64(m.iv), additionalData: about(m) }, await fromPassword(password, m.salt, m.rounds), from64(m.keys))));
  async function makeKeys() {
    const pair = await subtle.generateKey(CURVE, true, ['deriveBits']);
    return { keys: { data: to64(random(32)), priv: to64(await subtle.exportKey('pkcs8', pair.privateKey)) }, pub: to64(await subtle.exportKey('spki', pair.publicKey)) };
  }
  // The keys while it's open. Kept ready here, and in memory for when Chrome restarts this script.
  let ready = null;
  async function openKeys() {
    const { key } = await chrome.storage.session.get('key'); if (!key) { ready = null; return null; }
    if (ready?.id !== key.data) ready = { id: key.data, data: await subtle.importKey('raw', from64(key.data), 'AES-GCM', false, ['encrypt', 'decrypt']), priv: await subtle.importKey('pkcs8', from64(key.priv), CURVE, false, ['deriveBits']) };
    return ready;
  }
  const mustOpen = async () => { const k = await openKeys(); if (!k) throw new Error('BankGlance is locked. Type your password first.'); return k; };

  // ---- encrypting ----
  // `name` is checked as well, so one saved thing can't be passed off as another.
  async function encrypt(name, value, k) {
    const iv = random(12); return { [MARK]: 1, iv: to64(iv), data: to64(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, k.data, enc.encode(JSON.stringify(value)))) };
  }
  const decrypt = async (name, v, k) => JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: from64(v.iv), additionalData: enc.encode(name) }, k.data, from64(v.data))));
  async function shared(priv, pub, both, use) {
    const base = await subtle.importKey('raw', await subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256), 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('BankGlance page|' + both) }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
  }
  // For a bank page: needs only the public key, so it works while locked.
  async function seal(name, value) {
    const m = await meta(); if (!m) return value;
    const one = await subtle.generateKey(CURVE, false, ['deriveBits']), by = to64(await subtle.exportKey('spki', one.publicKey)), iv = random(12);
    const key = await shared(one.privateKey, await subtle.importKey('spki', from64(m.pub), CURVE, false, []), `${by}|${m.pub}`, 'encrypt');
    return { [MARK]: 2, by, iv: to64(iv), data: to64(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, key, enc.encode(JSON.stringify(value)))) };
  }
  async function unseal(name, v, k, pub) {
    const key = await shared(k.priv, await subtle.importKey('spki', from64(v.by), CURVE, false, []), `${v.by}|${pub}`, 'decrypt');
    return JSON.parse(dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: from64(v.iv), additionalData: enc.encode(name) }, key, from64(v.data))));
  }
  // What to save for a value, and what a saved value holds. Without a password they're the same thing.
  const hide = async (name, value) => ((await meta()) ? encrypt(name, value, await mustOpen()) : value);
  async function show(name, v) { if (!isSealed(v)) return v; const k = await mustOpen(); return v[MARK] === 2 ? unseal(name, v, k, (await meta()).pub) : decrypt(name, v, k); }

  // ---- the lock ----
  async function gate(now = Date.now()) {
    const m = await meta(); if (!m) { const g = await root.BGPin.gate(now); return { ...g, lock: g.pin ? 'pin' : null }; }
    const at = (await chrome.storage.session.get('open')).open || 0, left = at ? at + m.mins * 60000 - now : 0, locked = left <= 0 || !(await openKeys());
    if (locked) await shut();
    return { lock: 'password', mins: m.mins, locked, left: locked ? 0 : left, wait: Math.max(0, (m.until || 0) - now), busy: m.busy || null };
  }
  async function shut() { ready = null; await chrome.storage.session.remove(['key', 'open', 'temp:steps']); }
  const stamp = async (mins) => { await chrome.storage.session.set({ open: Date.now() }); await chrome.alarms.create('lock', { when: Date.now() + mins * 60000 + 500 }); };
  async function active() { const m = await meta(); if (!m) return root.BGPin.active(); const g = await gate(); if (!g.locked) await stamp(m.mins); return g; }
  async function right(m, typed) {
    const now = Date.now(); if ((m.until || 0) > now) throw new Error(`Too many tries. Wait ${Math.ceil((m.until - now) / 1000)} seconds.`);
    if (typeof typed === 'string' && typed && typed.length <= MOST) try { return await unwrap(m, typed); } catch { /* Not that one. */ }
    const tries = (m.tries || 0) + 1, out = tries >= TRIES;
    await chrome.storage.local.set({ vault: { ...m, tries: out ? 0 : tries, until: out ? now + WAIT : 0 } });
    throw new Error(out ? "That's five wrong tries. Wait a minute." : "That's not the password.");
  }
  const good = (p) => { if (typeof p !== 'string' || p.length < LEAST) throw new Error(`Use a password of at least ${LEAST} characters.`); if (p.length > MOST) throw new Error('That password is too long.'); return p; };

  // Encrypts, or opens, everything already saved. One thing at a time, each checked before it replaces what was there, so stopping halfway loses nothing: it carries on at the next unlock.
  async function convert(on, isBox) {
    const k = await mustOpen(), m = await meta(), names = Object.keys(await chrome.storage.local.get(null)).filter(isBox);
    for (const name of names) {
      const v = (await chrome.storage.local.get(name))[name]; if (v === undefined || isSealed(v) === on) continue;
      if (!on) { await chrome.storage.local.set({ [name]: await show(name, v) }); continue; }
      const hidden = await encrypt(name, v, k), trial = `trial:${name}`;
      await chrome.storage.local.set({ [trial]: hidden }); const back = (await chrome.storage.local.get(trial))[trial];
      if (JSON.stringify(await decrypt(name, back, k)) !== JSON.stringify(v)) { await chrome.storage.local.remove(trial); throw new Error("Something didn't save properly, so it stopped there. Nothing is lost. Try again."); }
      await chrome.storage.local.set({ [name]: back }); await chrome.storage.local.remove(trial);
    }
    if (on) { const { busy, ...done } = m; await chrome.storage.local.set({ vault: done }); }
    else { await chrome.storage.local.remove('vault'); await shut(); }
  }
  // Left over if Chrome closed at just the wrong moment. The real one is still there.
  async function clean() { const old = Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('trial:')); if (old.length) await chrome.storage.local.remove(old); }

  // Chrome can stop this script partway through. If it's still open when it starts again, the rest is done then.
  async function resume(isBox) { const m = await meta(); if (m?.busy && !(await gate()).locked) await convert(m.busy === 'on', isBox); }

  const ops = (isBox) => ({
    async unlock({ password, pin }) {
      const m = await meta(); if (!m) return root.BGPin.ops.unlock({ pin });
      const keys = await right(m, password), { tries, until, ...rest } = m;
      await chrome.storage.local.set({ vault: rest }); await chrome.storage.session.set({ key: keys }); await stamp(m.mins);
      if (m.busy) await convert(m.busy === 'on', isBox);
      await turn();
    },
    async lock() { if (await meta()) { await shut(); await turn(); } else await root.BGPin.ops.lock(); },
    // Setting one, changing it or its minutes, or switching it off. With a lock on already, that needs what opens it now.
    async setPassword({ now: typed, next, mins, off }) {
      let m = await meta();
      if (!m) {
        if (off) return;
        good(next); if (!MINS.includes(mins)) throw new Error('Pick how long to wait before locking.');
        if ((await root.BGPin.gate()).pin) await root.BGPin.ops.setPin({ now: typed, off: true });
        const { keys, pub } = await makeKeys(), made = { ...(await wrap(keys, next, pub)), mins, busy: 'on' };
        // The new lock has to open with that password before anything relies on it.
        if (JSON.stringify(await unwrap(made, next)) !== JSON.stringify(keys)) throw new Error("That didn't work, so nothing was changed. Try again.");
        await chrome.storage.session.remove('temp:steps'); await chrome.storage.session.set({ key: keys }); await stamp(mins); await chrome.storage.local.set({ vault: made });
        await convert(true, isBox); await turn(); return;
      }
      const keys = await right(m, typed), { tries, until, ...rest } = m;
      if (off) { await chrome.storage.session.set({ key: keys }); await chrome.storage.local.set({ vault: { ...rest, busy: 'off' } }); await stamp(m.mins); await convert(false, isBox); await turn(); return; }
      if (!MINS.includes(mins)) throw new Error('Pick how long to wait before locking.');
      const made = next ? await wrap(keys, good(next), m.pub) : rest;
      if (next) await unwrap(made, next);
      await chrome.storage.local.set({ vault: { ...made, mins, ...(m.busy && { busy: m.busy }) } }); await stamp(mins); await turn();
    },
  });
  root.BGVault = { ops, gate, active, hide, show, seal, isSealed, clean, resume, on: async () => !!(await meta()), WHILE_LOCKED: ['unlock', 'resetPin'] };
})(globalThis);
