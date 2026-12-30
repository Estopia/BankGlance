// Daily copies, the PIN and what's told about by itself, in a throwaway Chrome with made-up accounts. Apart from e2e.js so both can run at once.
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const EXT = path.join(__dirname, '../extension'), tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'bg-'));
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
    const { id: ext } = await send('Extensions.loadUnpacked', { path: EXT }), dash = await open(`chrome-extension://${ext}/dashboard.html`); await until(dash, 'dashboard', `typeof BGOps==='object'`);
    await ev(dash, `(async()=>{const s=BGOps.empty(),o=BGOps.ops,T=BG.today();for(const [name,bank,kind,balance] of [['Everyday Plus','Nationwide','everyday',50000],['Nest Egg','Santander','savings',90000],['Bills Pot','NatWest','everyday',1200],['Fun Pot','Revolut','everyday',700]]){const {id}=o.addAccount(s,{name,bank,kind,balance});s.tx.push({id:'t'+id,acc:id,date:BG.addDays(T,-3),amount:-450,desc:'CORNER CAFE'})}await chrome.storage.local.set({state:s})})()`);
    // Chrome can swap the background script for a new one, so this finds the one that's running and has finished loading.
    const inBg = async (expression) => {
      for (let i = 0; i < 100; i++) {
        const w = (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'));
        if (w) try { const { sessionId } = await send('Target.attachToTarget', { targetId: w.targetId, flatten: true }); if (await ev(sessionId, `typeof check==='function'&&typeof change==='function'`).catch(() => false)) return await ev(sessionId, expression); } catch (e) { if (!/navigated or closed|No target with|Session with given id/.test(e.message)) throw e; }
        await wait(50);
      }
      throw new Error('the background script never loaded');
    };
    const ask = (op, args) => ev(dash, `chrome.runtime.sendMessage({type:'op',op:'${op}',args:${JSON.stringify(args)}})`), told = () => ev(dash, `chrome.storage.local.get('state').then(({state})=>Object.keys(state.told||{}))`), kept = () => ev(dash, `chrome.storage.local.get(null).then(x=>Object.keys(x).filter(k=>k.startsWith('photo:')).length)`);
    // Daily copies: one a day, going back brings the photos too, and deleting everything clears them.
    await ask('setBudget', { cat: 'Fun', amount: 900 });
    const S = () => ev(dash, `chrome.storage.local.get('state').then(x=>x.state)`), copies = async () => (await ask('days', {})).result; const each = (await copies()).filter((c) => !c.why).map((c) => c.on); assert.equal(new Set(each).size, each.length, 'one a day'); assert.equal((await copies())[0].photos, undefined);
    const mug = (await ask('saveReceipt', { name: 'Mug', on: '2026-01-02', photo: true })).result.id; await ask('photo', { id: mug, data: 'data:image/png;base64,iVBORw0KGgo=' });
    const start = (await copies()).find((c) => !c.why); assert.equal((await ask('goBack', { id: start.id })).ok, true); assert.ok(!(await S()).receipts?.some((r) => r.id === mug)); assert.match((await ask('undo', {})).error, /./, 'no undo across it'); const saved = (await copies()).find((c) => c.why); assert.match(saved.why, /went back/);
    await inBg('check()'); await wait(200); assert.equal(await kept(), 1, 'the copy still needs its photo'); assert.equal((await ask('goBack', { id: saved.id })).ok, true); assert.ok((await S()).receipts.some((r) => r.id === mug)); assert.match((await ask('photo', { id: mug })).result, /^data:image/); assert.match((await ask('goBack', { id: 'nope' })).error, /gone/);
    // The PIN: wrong ones, the wait, the popup and dashboard showing nothing, and banks still being read.
    assert.match((await ask('setPin', { pin: '12', mins: 5 })).error, /4 to 8/); assert.equal((await ask('setPin', { pin: '2468', mins: 5 })).ok, true); const pinned = await ev(dash, `chrome.storage.local.get('pin').then(x=>JSON.stringify(x))`); assert.ok(!Object.values(JSON.parse(pinned).pin).some((v) => String(v) === '2468'), 'only a hash is kept'); assert.ok(!JSON.stringify(await S()).includes('2468'));
    await ask('lock', {}); assert.match((await ask('setBudget', { cat: 'Fun', amount: 1 })).error, /locked/); assert.match((await ask('undo', {})).error, /locked/); const shut = `document.body.innerText.includes('BankGlance is locked')`;
    const secret = Object.values((await S()).accounts).map((a) => a.name), hides = async (s) => { const t = await ev(s, 'document.documentElement.outerHTML'); for (const n of secret) assert.ok(!t.includes(`>${n}<`), n); assert.doesNotMatch(t, /£\d/); };
    for (const page of ['popup.html', 'panel.html', 'dashboard.html']) { const s = await open(`chrome-extension://${ext}/${page}`); await until(s, page + ' is locked', shut); await hides(s); }
    await until(dash, 'the open dashboard locks too', shut); await hides(dash);
    const rows = (await S()).tx.length; await inBg(`change('capture',{bank:'NatWest',page:{txPage:null,tiles:[{name:'Rainy Day',last4:'4321',balance:4200}]}})`); assert.ok(JSON.stringify(await S()).includes('Rainy Day'), 'banks are still read'); assert.equal((await S()).tx.length, rows);
    for (let i = 0; i < 4; i++) assert.match((await ask('unlock', { pin: '0000' })).error, /not the PIN/); assert.match((await ask('unlock', { pin: '0000' })).error, /five wrong/); assert.match((await ask('unlock', { pin: '2468' })).error, /Wait \d+ seconds/, 'even the right one waits');
    await ask('resetPin', {}); await ev(dash, `chrome.storage.local.get('pin').then(({pin})=>chrome.storage.local.set({pin:{...pin,until:0}}))`); assert.equal((await ask('unlock', { pin: '2468' })).result.stopped, true); assert.equal(await ev(dash, `chrome.storage.local.get('pin').then(x=>x.pin.resetAt===undefined)`), true);
    await ask('lock', {}); await ask('resetPin', {}); await ev(dash, `chrome.storage.local.get('pin').then(({pin})=>chrome.storage.local.set({pin:{...pin,resetAt:Date.now()-1}}))`); assert.equal((await ev(dash, `chrome.runtime.sendMessage({type:'gate'})`)).result.pin, false, 'comes off after a day'); assert.ok(Object.keys((await S()).accounts).length > 3, 'and the data stays');
    // A missing payment is told about once, by the background script.
    await ev(dash, `chrome.storage.local.get('state').then(({state:s})=>{const D=n=>BG.addDays(BG.today(),-n),a=Object.values(s.accounts).find(x=>x.kind==='everyday');s.tx.push({id:'g0',acc:a.id,date:D(60),amount:-1,desc:'OLD'});a.txAt=D(0);s.snapshots={[D(30)]:{[a.id]:1e7},[D(8)]:{[a.id]:5}};s.alerts={gap:true};s.told={};return chrome.storage.local.set({state:s})})`); await inBg('check()'); await wait(300); assert.deepEqual((await told()).map((x) => x.split('|')[0]), ['gap']);
    // The dashboard reloads itself once everything is gone, which can cut off the answer.
    await ask('wipe', {}).catch((e) => { if (!/navigated or closed/.test(e.message)) throw e; }); await wait(300); await until(dash, 'back after wiping', `typeof BGOps==='object'`); const left = await ev(dash, `chrome.storage.local.get(null).then(x=>Object.keys(x))`); assert.deepEqual(left.filter((k) => /^(day|photo|pin)/.test(k)), []);
    assert.deepEqual(errors, []);
    console.log('PASS');
  } catch (e) { console.error('FAIL', e.message, errors); process.exitCode = 1; } finally { stop(); }
})();
