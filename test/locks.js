// The first run after an update, what it will keep, the PIN, the password and reminders, in a throwaway Chrome with made-up accounts. Apart from e2e.js so both can run at once.
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const EXT = path.join(__dirname, '../extension'), WEB = path.join(__dirname, '../../../Websites/BankGlance-Web'), tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'bg-'));
(async () => {
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', `--user-data-dir=${tmp}/p`, '--host-resolver-rules=MAP * 127.0.0.1:9', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const stop = () => { chrome.kill(); setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }), 800); };
  let id = 0, buf = ''; const calls = new Map(), errors = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  chrome.stdio[4].on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\0')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id) { const w = calls.get(m.id); calls.delete(m.id); m.error ? w[1](new Error(JSON.stringify(m.error))) : w[0](m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); } });
  const send = (method, params = {}, sessionId) => new Promise((a, b) => { calls.set(++id, [a, b]); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
  const ev = async (s, expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s).catch((e) => { throw new Error(`${e.message} during ${expression.slice(0, 120)}`); }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (s, what, expression) => { for (let i = 0; i < 200; i++) { if (await ev(s, `!!document.body&&(${expression})`)) return; await wait(25); } throw new Error(`never happened: ${what}\n${await ev(s, 'document.body.innerText')}`); };
  const open = async (url) => { const { targetId } = await send('Target.createTarget', { url }); const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }); await send('Runtime.enable', {}, sessionId); return sessionId; };
  try {
    const { id: ext } = await send('Extensions.loadUnpacked', { path: EXT }), dash = await open(`chrome-extension://${ext}/manifest.json`), page = require(WEB + '/test/page.cjs');
    // Chrome can swap the background script for a new one, so this finds the one that's running and has finished loading.
    const inBg = async (expression) => {
      for (let i = 0; i < 100; i++) {
        const w = (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'));
        if (w) try { const { sessionId } = await send('Target.attachToTarget', { targetId: w.targetId, flatten: true }); if (await ev(sessionId, `typeof check==='function'`).catch(() => false)) return await ev(sessionId, expression); } catch (e) { if (!/navigated or closed|No target with|Session with given id/.test(e.message)) throw e; }
        await wait(50);
      }
      throw new Error('the background script never loaded');
    };
    const ok = (r) => assert.equal(r.ok, true, r.error);
    const local = () => inBg(`chrome.storage.local.get(null)`), stored = async () => JSON.stringify([await local(), await inBg('chrome.storage.session.get(null)')]);

    // ---- the first run after 0.49 ----
    // Made-up data the way 0.49.1 leaves it: everything's still there, with a full copy put away first.
    for (const f of ['text', 'core', 'plans', 'ops']) require(`${WEB}/shared/${f}.js`); const { empty } = globalThis.BGOps;
    const PNG = 'data:image/png;base64,iVBORw0KGgo=', was = { ...empty(), accounts: { a1: { id: 'a1', name: 'Quillfeather Current', bank: 'Nationwide', kind: 'everyday', last4: '7391', balance: 48213, balanceAt: '2026-12-30' }, a2: { id: 'a2', name: 'Marzipan Pot', bank: 'Santander', kind: 'savings', last4: '6402', balance: 90000, balanceAt: '2026-12-20' } }, keys: { 'Nationwide|7391': 'a1', 'Santander|6402': 'a2' }, pending: {}, tx: [{ id: 't1', acc: 'a1', date: '2026-12-29', amount: -77123, desc: 'ZEBEDEE TUBAS' }], budgets: { Fun: 500 }, snapshots: {}, learned: {}, receipts: [{ id: 'r1', name: 'Tuba', on: '2026-12-29', photo: true }] };
    const old = { state: was, days: [{ id: '2026-12-29', on: '2026-12-29', at: 1, why: null, payments: 1, accounts: 2, photos: [] }], 'day:2026-12-29': was, log: [{ id: 'l1', at: Date.now(), name: 'setBudget', what: 'the budget change' }], 'photo:r1': PNG, hidden: false, site: true };
    await inBg(`chrome.storage.local.clear().then(()=>chrome.storage.local.set(${JSON.stringify(old)})).then(firstRun)`);
    let all = await local(); for (const k of ['state', 'day:2026-12-29', 'log', 'photo:r1', 'site']) assert.deepEqual(all[k], old[k], k + ' is untouched'); assert.equal(all.rev, 0);
    const kept = all.days.find((d) => d.why === 'Before 0.50'); assert.ok(kept?.keep); assert.deepEqual(all[`day:${kept.id}`], was); assert.equal(all.days.length, 2);
    await inBg('firstRun()'); assert.equal((await local()).days.length, 2, 'only the first time');
    await page(ev, dash); const ask = (op, args) => ev(dash, `ask('${op}',${JSON.stringify(args || {})})`), call = (op, args) => ev(dash, `chrome.runtime.sendMessage({type:'op',op:'${op}',args:${JSON.stringify(args || {})}})`);
    assert.deepEqual((await ask('history')).result.map((e) => e.what), ['the budget change']); assert.equal((await ask('photo', { id: 'r1' })).result, PNG); assert.equal((await ask('days')).result.length >= 2, true);
    // More big changes than it keeps copies for still leave that one alone, and it can be gone back to.
    await ask('setBudget', { cat: 'Fun', amount: 900 }); for (let i = 0; i < 5; i++) ok(await ask('goBack', { id: '2026-12-29' })); assert.ok((await local()).days.some((d) => d.id === kept.id)); ok(await ask('goBack', { id: kept.id })); assert.equal((await local()).state.budgets.Fun, 500); assert.equal((await local()).state.accounts.a1.balance, 48213);

    // ---- what it will keep ----
    const rev = async () => (await call('load')).result.rev;
    for (const put of [{ vault: {} }, { pin: {} }, { site: true }, { 'page:x': {} }, { inbox: [] }, { rev: 9 }, { __proto__x: 1 }, { 'box:': 1 }, { 'box:a/b': 1 }, { 'box:x': { __sealed: 1 } }]) assert.match((await call('save', { put })).error, /can't keep that/, JSON.stringify(put));
    for (const names of [['vault'], ['pin'], ['page:x'], ['constructor']]) assert.match((await call('get', { names })).error, /doesn't keep that/); assert.match((await call('constructor')).error, /was updated/);
    assert.deepEqual((await call('save', { rev: (await rev()) - 1, put: { state: {} } })).result, { conflict: true }); assert.deepEqual((await call('save', { put: { state: {} } })).result, { conflict: true }, 'the main data needs the latest version'); assert.equal((await local()).state.accounts.a1.balance, 48213);
    // Something it's never heard of: its own data, its own place to keep it, and its own reminder.
    const T = await ev(dash, 'BG.today()'), reminder = { id: 'comet|1', title: 'A comet is due', text: 'Look up', from: T, to: T, page: 'home', wait: false };
    const future = async () => { const { rev, state } = (await call('load')).result; return call('save', { rev, put: { state: { ...state, comets: [{ name: 'Wobblegast' }] }, 'box:comets': { seen: 3, by: 'Wobblegast' }, remind: [reminder] } }); };
    ok(await future()); const sent = () => ev(dash, `new Promise(r=>chrome.notifications.getAll(x=>r(Object.keys(x))))`); for (let i = 0; i < 40 && !(await sent()).length; i++) await wait(50); assert.deepEqual(await sent(), ['comet|1']);
    await ev(dash, `new Promise(r=>chrome.notifications.clear('comet|1',r))`); await inBg('check()'); assert.deepEqual(await sent(), [], 'shown once');
    await call('save', { put: { remind: [{ ...reminder, id: 'late|1', wait: true }, { ...reminder, id: 'next|1', from: '2099-01-01', to: '2099-01-02' }] } }); await inBg(`takePage('Revolut',{tiles:[{name:'Hush Pot',last4:'8088',balance:31337}],txPage:null})`); await wait(100);
    await ev(dash, `keeper.forget()`); assert.ok(!(await sent()).includes('next|1'), 'not before its day');

    // ---- the PIN ----
    await ev(dash, 'latest().then(()=>0)'); assert.match((await ask('setPin', { pin: '12', mins: 5 })).error, /4 to 8/); ok(await ask('setPin', { pin: '2468', mins: 5 })); assert.ok(!Object.values((await local()).pin).some((v) => String(v) === '2468'), 'only a hash is kept');
    await ask('lock'); for (const op of ['load', 'save', 'get', 'names', 'wipe', 'refresh', 'setPassword', 'setPin']) assert.match((await call(op)).error, /locked\. Type your PIN/, op); assert.equal((await ev(dash, `chrome.runtime.sendMessage({type:'info'})`)).ok, false);
    const shut = `document.body.innerText.includes('BankGlance is locked')`, hides = async (s) => { const t = await ev(s, 'document.documentElement.outerHTML'); assert.doesNotMatch(t, /Quillfeather|Marzipan|£\d/); }, pop = await open(`chrome-extension://${ext}/popup.html`); await until(pop, 'the popup is locked', shut); await hides(pop);
    for (let i = 0; i < 4; i++) assert.match((await ask('unlock', { pin: '0000' })).error, /not the PIN/); assert.match((await ask('unlock', { pin: '0000' })).error, /five wrong/); assert.match((await ask('unlock', { pin: '2468' })).error, /Wait \d+ seconds/, 'even the right one waits');
    await ask('resetPin'); await inBg(`chrome.storage.local.get('pin').then(({pin})=>chrome.storage.local.set({pin:{...pin,until:0}}))`); assert.equal((await ask('unlock', { pin: '2468' })).result.stopped, true);

    // ---- the password ----
    const SECRETS = ['Quillfeather', 'Marzipan', 'ZEBEDEE', 'TUBAS', '7391', '6402', '48213', '77123', 'Wobblegast', 'Hush Pot', '31337', '8088', 'iVBORw0KGgo', 'comet is due', 'Crumpet Fund', '55501'], PASS = 'correct horse battery', NEXT = 'staple éclair 99';
    const clear = async (when, except = []) => { const s = JSON.stringify(await local()); for (const x of SECRETS) if (!except.includes(x)) assert.ok(!s.includes(x), `${x} can be read ${when}`); for (const p of [PASS, NEXT]) assert.ok(!(await stored()).includes(p), 'the password is never kept'); };
    const before = (await call('load')).result.state, names = (await call('names')).result.sort(), read = async () => { const r = {}; for (const n of names) r[n] = (await call('get', { names: [n] })).result[n]; return r; }, had = await read();
    assert.ok(JSON.stringify(await local()).includes('Quillfeather'), 'readable to begin with');
    assert.match((await ask('setPassword', { now: '2468', next: 'short', mins: 5 })).error, /at least 8/); assert.match((await ask('setPassword', { now: '1111', next: PASS, mins: 5 })).error, /not the PIN/, 'needs the PIN that is on'); assert.equal((await local()).vault, undefined);
    let r = await ask('setPassword', { now: '2468', next: PASS, mins: 5 }); assert.equal(r.ok, true, r.error); all = await local(); assert.equal(all.pin, undefined, 'it takes over from the PIN'); assert.equal(all.vault.busy, undefined); assert.ok(!Object.keys(all).some((k) => k.startsWith('trial:'))); await clear('once it is on');
    assert.deepEqual(await read(), had, 'everything comes back the same'); assert.deepEqual((await call('load')).result.state, before);
    // Changes and new kinds of data are encrypted too.
    ok(await ask('setBudget', { cat: 'Fun', amount: 55501 })); ok(await ask('undo')); ok(await ask('setBudget', { cat: 'Fun', amount: 55501 })); ok(await future()); await clear('after a change'); assert.ok(!JSON.stringify(await inBg(`chrome.storage.session.get('temp:steps')`)).includes('55501')); assert.match((await ask('setPin', { pin: '1234', mins: 5 })).error, /password is the lock/);
    // Locked: nothing comes out, banks are still read, and what's read can't be opened without the password.
    await ask('lock'); assert.equal((await inBg(`chrome.storage.session.get('key')`)).key, undefined); for (const op of ['load', 'save', 'get', 'names', 'wipe', 'setPassword']) assert.match((await call(op)).error, /locked\. Type your password/, op);
    const pop2 = await open(`chrome-extension://${ext}/popup.html`); await until(pop2, 'the popup asks for it', shut + `&&/Your password/.test(document.body.innerText)`); await hides(pop2); if (process.argv[2]) { await send('Emulation.setDeviceMetricsOverride', { width: 350, height: 300, deviceScaleFactor: 2, mobile: false }, pop2); await wait(100); fs.writeFileSync(path.join(process.argv[2], 'popup-locked.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, pop2)).data, 'base64')); }
    await inBg(`inTurn(()=>takePage('Nationwide',{exact:true,roughRows:true,tiles:[],txPage:{name:'Quillfeather Current',last4:'7391',balance:66600,rows:[{date:'${T}',amount:-4321,desc:'ZEBEDEE TUBAS AGAIN'}]}}))`); await inBg(`inTurn(()=>takePage('NatWest',{tiles:[{name:'Crumpet Fund',last4:'8088',balance:31337}],txPage:null}))`);
    all = await local(); assert.equal(all.inbox.length, 2); assert.equal(all.seen.Nationwide, T); await clear('while locked');
    await ev(dash, `new Promise(r=>chrome.notifications.getAll(x=>Promise.all(Object.keys(x).map(k=>chrome.notifications.clear(k))).then(()=>r())))`); await inBg(`chrome.storage.local.set({nag:{on:true,days:{}},seen:{Santander:'2026-12-20'}})`);
    await inBg('check()'); assert.deepEqual(await sent(), ['stale|Santander|2026-12-20'], 'only out-of-date banks are mentioned while locked'); assert.ok(!(await sent()).some((x) => !x.startsWith('stale|')), 'only out-of-date banks are mentioned while locked');
    for (const password of ['wrong password', '', 7, null]) assert.match((await ask('unlock', { password })).error, /not the password/); assert.match((await ask('unlock', { password: 'nope nope' })).error, /five wrong/); assert.match((await ask('unlock', { password: PASS })).error, /Wait/); await inBg(`chrome.storage.local.get('vault').then(({vault})=>chrome.storage.local.set({vault:{...vault,until:0}}))`);
    // Unlocked from the popup, then a tab adds what was read.
    await ev(pop2, `(()=>{const i=document.querySelector('input');i.value=${JSON.stringify(PASS)};i.form.requestSubmit()})()`); await until(pop2, 'the popup opens', `!${shut}&&!!document.querySelector('.wide')`); assert.match(await ev(pop2, 'document.body.innerText'), /2 pages read since|A new account to check/);
    let s = await ev(dash, `latest().then(h=>h.state)`); assert.equal(s.accounts.a1.balance, 66600); assert.ok(s.tx.some((t) => t.desc === 'ZEBEDEE TUBAS AGAIN')); assert.ok(Object.values(s.pending).some((p) => p.name === 'Crumpet Fund')); assert.equal((await local()).inbox.length, 0); await clear('after adding them');
    // One saved thing can't be passed off as another, and a swapped public key stops it opening.
    all = await local(); await inBg(`chrome.storage.local.get(['log','days']).then(({log})=>chrome.storage.local.set({'box:swap':log}))`); assert.equal((await call('get', { names: ['box:swap'] })).ok, false); await inBg(`chrome.storage.local.remove('box:swap')`);
    await ask('lock'); await inBg(`BGVault.gate().then(async()=>{const {vault}=await chrome.storage.local.get('vault');const k=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);await chrome.storage.local.set({vault:{...vault,pub:btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('spki',k.publicKey))))}})})`); assert.match((await ask('unlock', { password: PASS })).error, /not the password/); await inBg(`chrome.storage.local.set({vault:${JSON.stringify(all.vault)}})`); ok(await ask('unlock', { password: PASS }));
    // Changing it: the old one stops working, and nothing is encrypted again.
    const sealed = (await local()).state; assert.match((await ask('setPassword', { now: 'not this one', next: NEXT, mins: 15 })).error, /not the password/); ok(await ask('setPassword', { now: PASS, next: NEXT, mins: 15 })); all = await local(); assert.deepEqual(all.state, sealed); assert.equal(all.vault.mins, 15); assert.notEqual(all.vault.salt, undefined);
    await ask('lock'); assert.match((await ask('unlock', { password: PASS })).error, /not the password/); ok(await ask('unlock', { password: NEXT })); assert.deepEqual((await call('load')).result.state, s);
    // Time locks it, and using it puts that off.
    await inBg(`chrome.storage.session.set({open:Date.now()-14*60000})`); assert.equal((await ev(dash, `chrome.runtime.sendMessage({type:'active'})`)).ok, true); assert.ok((await inBg('BGVault.gate()')).left > 14.5 * 60000); await inBg(`chrome.storage.session.set({open:Date.now()-16*60000})`); assert.match((await call('load')).error, /locked/); assert.equal((await inBg(`chrome.storage.session.get('key')`)).key, undefined, 'the key goes too'); ok(await ask('unlock', { password: NEXT }));
    // Off again: everything's readable, exactly as it was. Then stopped halfway through, both ways.
    const whole = await read(); assert.match((await ask('setPassword', { now: 'not this one', off: true })).error, /not the password/); ok(await ask('setPassword', { now: NEXT, off: true })); all = await local(); assert.equal(all.vault, undefined); assert.ok(!JSON.stringify(all).includes('__sealed')); assert.deepEqual(await read(), whole);
    const cut = (n) => inBg(`(()=>{const a=chrome.storage.local,set=a.set.bind(a);let left=${n};a.set=async(x)=>{if(Object.keys(x).some(k=>k.startsWith('trial:')||!['vault','turned'].includes(k))&&left--<=0){throw new Error('stopped')}return set(x)};globalThis.mend=()=>{a.set=set}})()`), mend = () => inBg('mend()');
    for (const n of [0, 1, 5, 8]) { await cut(n); assert.equal((await ask('setPassword', { next: PASS, mins: 5 })).ok, false); await mend(); assert.equal((await local()).vault.busy, 'on'); assert.deepEqual(await read(), whole, 'still all there, cut off at ' + n); await ask('lock'); ok(await ask('unlock', { password: PASS })); all = await local(); assert.equal(all.vault.busy, undefined); await clear('once it has carried on'); assert.deepEqual(await read(), whole);
      await cut(n % 4); assert.equal((await ask('setPassword', { now: PASS, off: true })).ok, false); await mend(); assert.equal((await local()).vault.busy, 'off'); assert.deepEqual(await read(), whole); if (n % 2) await inBg('firstRun()'); else { await ask('lock'); ok(await ask('unlock', { password: PASS })); } assert.equal((await local()).vault, undefined); assert.ok(!JSON.stringify(await local()).includes('__sealed')); assert.deepEqual(await read(), whole); }
    // Starting again leaves nothing but being connected.
    await ask('setPassword', { next: PASS, mins: 5 }); ok(await ask('wipe')); assert.deepEqual(Object.keys(await local()).filter((k) => !['rev', 'site', 'hidden', 'turned', 'state', 'guide', 'seen', 'nag', 'look', 'remind'].includes(k)), []);
    assert.equal(await ev(dash, `fetch('https://example.com').then(()=>'sent',()=>'blocked')`), 'blocked'); assert.deepEqual(errors, []);
    console.log('PASS');
  } catch (e) { console.error('FAIL', e.message, errors, (e.stack || '').split('\n').filter((l) => l.includes('locks.js')).join('\n')); process.exitCode = 1; } finally { stop(); }
})();
