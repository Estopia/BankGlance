const { rateOf, simpleInterest, upcoming, regulars, history, goalPlan, realTx, monthTotals, shiftMonth, monthOf } = BGPlans;
const { fmt, today, daysBetween, categorise, categories, markTransfers, findRecurring, safeToSpend, csvToRows, parseMoney } = BG;
const KINDS = { everyday: 'Everyday', savings: 'Savings', regular: 'Regular savers', investments: 'Investments', bonds: 'Premium Bonds' };
const TABS = { spend: 'Spend', everything: 'Everything', savings: 'Savings', months: 'Months', transactions: 'Transactions', setup: 'Settings' };
let S = BGOps.empty(), tab = 'spend', filter = { q: '', acc: '', cat: '' }, shown = 100, tryAmount = '', month = null;

const cats = (also) => categories(S.cats).filter((c) => !c.hidden || c.id === also), catName = (id) => categories(S.cats).find((c) => c.id === id)?.name || id;
const niceDate = (d, y) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(y && { year: 'numeric' }) });
const pence = (v) => { const m = parseMoney(String(v).trim().replace(/^([-−]?)£?(\d[\d,]*)$/, '$1$2.00').replace(/(\.\d)$/, '$10'), true); return m ? (m.sign || 1) * m.pence : null; };
function toast(t) { $('#toast').textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => ($('#toast').textContent = ''), 4000); }
const go = (name, args, done) => op(name, args).then((r) => done && toast(typeof done === 'function' ? done(r) : done), (e) => toast(e.message));
const accounts = () => Object.values(S.accounts);
const accName = (id) => S.accounts[id]?.name || '';
const age = (d) => { const n = daysBetween(d, today()); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
const field = (label, el) => h('label', {}, label, el);
const options = (map, sel) => Object.entries(map).map(([v, t]) => h('option', { value: v, selected: v === sel }, t));
const kindSelect = (sel, name) => h('select', { name }, options(KINDS, sel));

function review() {
  return Object.values(S.pending).map((p) => {
    const name = h('input', { value: p.name, name: 'name', maxlength: '60' });
    const kind = kindSelect(p.kind, 'kind');
    const target = h('select', {}, h('option', { value: '' }, 'A new account'), accounts().map((a) => h('option', { value: a.id }, `${a.name} (${a.bank || 'added by hand'})`)));
    const sync = () => { for (const e of [name, kind]) e.closest('label').hidden = !!target.value; };
    target.addEventListener('change', sync);
    const flip = h('input', { type: 'checkbox' });
    return h('section', { class: 'card notice' },
      h('h2', {}, `Check this: ${p.name}`),
      h('p', {}, `${p.bank}${p.last4 ? `, ending ${p.last4}` : ''}. Balance ${p.balance == null ? 'not found' : fmt(p.balance)}, ${p.rows.length} transaction${p.rows.length === 1 ? '' : 's'}. If this matches your bank, later visits will save by themselves.`),
      p.rows.length ? h('ul', { class: 'rows' }, p.rows.slice(0, 4).map((r) => h('li', {}, h('span', { class: 'muted small' }, niceDate(r.date)), h('span', { class: 'grow' }, r.desc), h('span', { class: 'num' }, fmt(r.amount, { plus: true }))))) : null,
      p.guessed ? h('p', { class: 'small' }, `${p.guessed} had no plus or minus on the page, so they're treated as money out. Check they look right.`) : null,
      h('div', { class: 'bar' }, field('Save as', target), field('Name', name), field('Type', kind),
        p.rows.length ? h('label', { class: 'check' }, flip, 'In and out are the wrong way round') : null),
      h('div', { class: 'bar', style: 'margin-top:12px' },
        h('button', { class: 'primary', onclick: () => go('accept', { key: p.key, accountId: target.value || null, name: name.value.trim(), kind: kind.value, flip: flip.checked }, 'Saved') }, 'Looks right, save it'),
        h('button', { onclick: () => go('dismiss', { key: p.key }) }, 'Not now'),
        h('button', { onclick: () => go('ignore', { key: p.key }) }, 'Never save this one')));
  });
}

function spendView(tx, transfers) {
  const s = S.settings;
  const r = safeToSpend({ accounts: accounts(), bills: upcoming(accounts(), tx, transfers, BGPlans.billsOf(S), BG.today(), { orders: S.orders }).list, payday: s.payday, weekendsEarly: s.weekendsEarly, buffer: s.buffer });
  const everyday = accounts().filter((a) => a.kind === 'everyday');
  if (!everyday.length) return [h('section', { class: 'card' }, h('h2', {}, 'Log in to a bank to get started'), h('p', {}, 'Open your bank in another tab and log in as normal. Your accounts will show up here to check. Open each account once so its transactions get read too.'))];
  const stale = everyday.filter((a) => a.balance == null || daysBetween(a.balanceAt, today()) > 3);
  const byCat = monthTotals(realTx(tx, transfers, accounts()), S.learned, monthOf(today())).cats;
  const budgets = BGEarn.budgetsFor({ ...S, accounts: accounts(), tx, transfers }, S);
  const cats = [...new Set([...Object.keys(byCat), ...Object.keys(budgets)])].sort((a, b) => (byCat[b] || 0) - (byCat[a] || 0));
  const max = Math.max(1, ...cats.map((c) => budgets[c] || byCat[c] || 0));
  const billKeys = new Set(S.bills.flatMap((b) => [b.key, BG.merchant(b.name)]));
  const recurring = regulars(findRecurring(tx, transfers, today(), S.learned), S.regular, S.cancelled).shown.filter((x) => !billKeys.has(x.key)).slice(0, 8);

  const out = h('p', { 'aria-live': 'polite' });
  const work = () => {
    const p = pence(tryAmount);
    if (!p || p < 0) { out.textContent = 'Type a price to see what it does to your daily amount.'; return; }
    const left = r.left - p;
    out.textContent = left < 0 ? `That's ${fmt(-left)} more than you have to spend before payday.` : `You'd have ${fmt(Math.floor(left / r.days))} a day until ${niceDate(r.until)}, down from ${fmt(r.perDay)}.`;
  };
  work();
  return [
    h('section', { class: 'card' },
      h('h1', {}, r.left < 0 ? `Short before payday on ${niceDate(r.until)}` : `Safe to spend each day until ${niceDate(r.until)}`),
      h('p', { class: `big${r.left < 0 ? ' bad' : ''}` }, r.left < 0 ? fmt(-r.left) : fmt(r.perDay)),
      h('p', { class: 'muted' }, `${fmt(r.balance)} in everyday accounts, minus ${fmt(r.dueTotal)} of bills and saving${r.buffer ? ` and ${fmt(r.buffer)} kept back` : ''}, leaves ${fmt(r.left)} for ${r.days} day${r.days === 1 ? '' : 's'}.`),
      !s.setUp ? h('p', { class: 'small' }, `Payday is set to the ${s.payday}th. `, h('button', { class: 'link', onclick: () => show('setup') }, 'Change it')) : null,
      stale.length ? h('p', { class: 'small bad' }, `Out of date: ${stale.map((a) => a.name + (a.balanceAt ? ` (${age(a.balanceAt)})` : '')).join(', ')}. Log in to refresh.`) : null),
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('h2', {}, 'Can I afford it?'), field('Price', h('input', { inputmode: 'decimal', placeholder: '£0.00', value: tryAmount, oninput: (e) => { tryAmount = e.target.value; work(); } })), h('div', { style: 'height:10px' }), out),
      h('section', { class: 'card' }, h('h2', {}, 'Going out before payday'), r.due.length ? h('ul', { class: 'rows' }, r.due.map((b) => h('li', {}, h('span', { class: 'muted small' }, niceDate(b.due)), h('span', { class: 'grow' }, b.name), h('span', { class: 'num' }, fmt(b.amount))))) : h('p', { class: 'muted' }, 'Nothing yet. Add your bills in Settings so this number is right.'))),
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('h2', {}, 'Spent this month'), cats.length ? h('ul', { class: 'rows' }, cats.map((c) => {
        const v = byCat[c] || 0, b = budgets[c];
        return h('li', { style: 'display:block' }, h('div', { style: 'display:flex;justify-content:space-between;gap:12px' }, h('span', {}, catName(c)), h('span', { class: 'num' }, b != null ? `${fmt(v)} of ${fmt(b, { dp: b % 100 ? 2 : 0 })}` : fmt(v))),
          h('div', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.min(100, (v / (b || max)) * 100).toFixed(1)}%` })),
          b != null && v > b ? h('span', { class: 'small bad' }, `${fmt(v - b)} over budget`) : null);
      })) : h('p', { class: 'muted' }, 'No spending read yet this month.')),
      h('section', { class: 'card' }, h('h2', {}, 'Looks like a regular payment'), recurring.length ? h('ul', { class: 'rows' }, recurring.map((x) => h('li', {}, h('span', { class: 'grow' }, x.name, h('br'), h('span', { class: 'muted small' }, `Around day ${x.day} of the month`)), h('span', { class: 'num' }, fmt(x.amount)), h('button', { onclick: () => go('addBill', { name: x.name, amount: x.amount, day: x.day, key: x.key }, 'Added to bills') }, 'Add to bills')))) : h('p', { class: 'muted' }, 'Payments that repeat monthly will show up here once there are two months of transactions.'))),
  ];
}

function lineChart(points) {
  const W = 900, H = 200, L = 4, R = 4, T = 14, B = 22;
  const vals = points.map((p) => p.total);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const padV = Math.max((hi - lo) * 0.15, 1000); lo -= padV; hi += padV;
  const span = Math.max(1, daysBetween(points[0].date, points.at(-1).date));
  const x = (p) => L + (daysBetween(points[0].date, p.date) / span) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const NS = 'http://www.w3.org/2000/svg';
  const s = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt) e.textContent = txt; return e; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Total went from ${points[0].sure ? '' : 'about '}${fmt(vals[0])} on ${niceDate(points[0].date)} to ${fmt(vals.at(-1))} on ${niceDate(points.at(-1).date)}` });
  svg.append(s('line', { x1: 0, x2: W, y1: H - B, y2: H - B, stroke: 'var(--line)', 'vector-effect': 'non-scaling-stroke' }));
  // Dashed where part of the total is an estimate, solid from the first day that's fully known.
  const known = points.findIndex((p) => p.sure), cut = known < 0 ? points.length - 1 : known;
  for (const [part, dash] of [[points.slice(0, cut + 1), '5 5'], [points.slice(cut), null]]) if (part.length > 1) svg.append(s('path', { ...(dash && { 'stroke-dasharray': dash }), d: part.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p.total).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }));
  const cross = s('line', { y1: T, y2: H - B, stroke: 'var(--soft)', 'vector-effect': 'non-scaling-stroke', visibility: 'hidden' });
  svg.append(cross);
  const tip = h('div', { class: 'tip', hidden: true });
  const box = h('div', { class: 'chart' }, svg, tip,
    h('div', { class: 'small muted', style: 'display:flex;justify-content:space-between' }, h('span', {}, niceDate(points[0].date)), h('span', {}, niceDate(points.at(-1).date))));
  box.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    const p = points.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
    cross.setAttribute('x1', x(p)); cross.setAttribute('x2', x(p)); cross.setAttribute('visibility', 'visible');
    tip.hidden = false; tip.textContent = `${niceDate(p.date, true)}: ${p.sure ? '' : 'about '}${fmt(p.total)}`;
    tip.style.left = `${Math.max(0, Math.min(r.width - tip.offsetWidth, (x(p) / W) * r.width - tip.offsetWidth / 2))}px`;
  });
  box.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  return box;
}

function everythingView(tx, transfers) {
  const list = accounts();
  if (!list.length) return [h('section', { class: 'card' }, h('h2', {}, 'No accounts yet'), h('p', {}, 'Log in to a bank, or add things like Premium Bonds by hand in Settings.'))];
  const total = list.reduce((s, a) => s + (a.balance || 0), 0);
  const { points: series, held } = history(list, tx, transfers, S.snapshots);
  const changed = series.filter((p, i) => !i || i === series.length - 1 || p.total !== series[i - 1].total);
  return [
    h('section', { class: 'card' }, h('h1', {}, 'Everything you have'), h('p', { class: 'big' }, fmt(total)),
      series.length > 1 ? [lineChart(series), held.length ? [h('p', { class: 'muted small', style: 'margin-top:8px' }, 'The dashed part is an estimate. Older payments have not been read for every account, so those are kept at their oldest known balance.'), h('details', {}, h('summary', {}, 'Which accounts are estimated'), h('ul', { class: 'rows' }, held.map((x) => h('li', {}, h('span', { class: 'grow' }, x.name), h('span', { class: 'muted small' }, `known from ${niceDate(x.from, true)}`)))))] : null, h('details', {}, h('summary', {}, 'Show as a table'), h('table', {}, h('tr', {}, h('th', {}, 'Date'), h('th', { class: 'num' }, 'Total')), changed.reverse().map((p) => h('tr', {}, h('td', {}, niceDate(p.date, true)), h('td', { class: 'num' }, `${p.sure ? '' : 'about '}${fmt(p.total)}`)))))] : h('p', { class: 'muted small' }, 'A graph appears here once some payments have been read. Open an account in your bank to read them.')),
    h('div', { class: 'two' }, Object.entries(KINDS).map(([k, label]) => {
      const g = list.filter((a) => a.kind === k);
      if (!g.length) return null;
      return h('section', { class: 'card' }, h('h2', { style: 'display:flex;justify-content:space-between' }, h('span', {}, label), h('span', { class: 'num' }, fmt(g.reduce((s, a) => s + (a.balance || 0), 0)))),
        h('ul', { class: 'rows' }, g.map((a) => h('li', {}, h('span', { class: 'grow' }, a.name, h('br'), h('span', { class: 'muted small' }, [a.bank, a.balanceAt && `updated ${age(a.balanceAt)}`].filter(Boolean).join(', '))), h('span', { class: 'num' }, a.balance == null ? 'No balance' : fmt(a.balance)),
          h('button', { class: 'link', onclick: () => { const v = prompt(`Balance for ${a.name}`, a.balance == null ? '' : (a.balance / 100).toFixed(2)); if (v == null) return; const p = pence(v); p == null ? toast('Type an amount like 250.00') : go('editAccount', { id: a.id, balance: p }, 'Updated'); } }, 'Edit')))));
    })),
  ];
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fact = (label, value, note) => h('li', {}, h('span', { class: 'grow' }, h('span', { class: 'muted small' }, label), h('br'), value, note ? [h('br'), h('span', { class: 'muted small' }, note)] : null));

const bankLine = (a) => (a.bank ? [h('br'), h('span', { class: 'muted small', style: 'font-weight:400' }, a.bank)] : null);

function detailsForm(a) {
  const reg = a.kind === 'regular';
  return h('details', {}, h('summary', {}, `${a.rate || a.ends || a.limit ? 'Edit' : 'Add'} ${reg ? 'interest, end date and limit' : 'interest and end date'}`),
    h('form', { style: 'margin-top:10px', onsubmit: onSubmit((f) => {
      const rate = f.rate.trim() ? +f.rate.replace('%', '') : null, limit = f.limit?.trim() ? pence(f.limit) : null, payDay = f.payDay ? +f.payDay : null;
      if (rate != null && !(rate > 0 && rate < 30)) return toast('Type the interest rate as a number, like 6.5');
      if (f.limit?.trim() && !(limit > 0)) return toast('Type the monthly limit as an amount, like 200');
      if (payDay != null && !(payDay >= 1 && payDay <= 31)) return toast('The pay-in day needs to be from 1 to 31.');
      go('setDetails', { id: a.id, rate, ends: f.ends || null, ...(reg && { limit, payDay }) }, 'Saved');
    }) },
    field('Interest rate, % (blank to find it)', h('input', { name: 'rate', inputmode: 'decimal', value: a.rate ? String(a.rate) : '', style: 'width:110px' })),
    field(reg ? 'End date (blank to work it out)' : 'End date', h('input', { name: 'ends', type: 'date', value: a.ends || '' })),
    reg ? field('Most you can pay in a month (blank to work it out)', h('input', { name: 'limit', inputmode: 'decimal', value: a.limit ? (a.limit / 100).toFixed(2) : '', style: 'width:130px' })) : null,
    reg ? field('Pay-in day (blank to work it out)', h('input', { name: 'payDay', type: 'number', min: '1', max: '31', value: a.payDay ? String(a.payDay) : '', style: 'width:110px' })) : null,
    h('button', { class: 'primary' }, 'Save')));
}

const RATE_FROM = { bank: 'Rate read from your bank.', worked: 'Rate worked out from interest already paid.' };
const rateText = (r) => `${r.from === 'worked' ? 'About ' : ''}${r.rate}%`;

function saverCard(a, p) {
  const rate = rateText({ rate: p.rate, from: p.rateFrom }), src = RATE_FROM[p.rateFrom] ? ' ' + RATE_FROM[p.rateFrom] : '';
  const guess = p.limitFrom === 'most';
  const paid = p.limit ? (p.left ? `${fmt(p.paid)} of ${fmt(p.limit)} paid in, ${fmt(p.left)} left` : `${fmt(p.paid)} paid in, which is ${guess ? 'the usual most' : 'the full limit'}`) : p.paid ? `${fmt(p.paid)} paid in` : p.read ? 'Nothing paid in yet' : 'No pay-ins read yet';
  const how = p.typed ? 'You typed this day' : p.times >= 2 ? `Worked out from ${plural(p.times, 'pay-in')}` : 'A guess from one pay-in';
  return h('section', { class: 'card' },
    h('h2', { style: 'display:flex;justify-content:space-between;gap:12px' }, h('span', {}, a.name, bankLine(a)), h('span', { class: 'num' }, a.balance == null ? 'No balance' : fmt(a.balance))),
    h('ul', { class: 'rows' },
      p.over ? null : fact('This month', paid, p.read ? (guess ? `Limit taken as ${fmt(p.limit)}, the most you've paid in during one month` : null) : 'Open this account in your bank, or the account you pay it from.'),
      p.over ? null : fact('Pay-in day', p.day ? `Day ${p.day} of the month${p.next ? `, next on ${longDate(p.next)}` : ', none left before it ends'}` : 'Not known yet', p.day ? how : 'Needs a pay-in to work from, or type the day below.'),
      p.missed ? h('li', { class: 'bad small' }, `Expected around day ${p.day} but not seen this month. Your bank page may just need opening.`) : null,
      p.ends ? fact('Ends', `${p.endsFrom === 'guess' ? 'About ' : ''}${niceDate(p.ends, true)}`, p.over ? 'This saver has ended.' : `In ${plural(p.daysLeft, 'day')}, with ${plural(p.toCome, 'pay-in')} to go.${{ first: ' 12 months from your first payment.', guess: ' 12 months from your first payment, which is estimated from the balance.' }[p.endsFrom] || ''}`) : fact('Ends', 'Not known yet', p.read ? 'It looks older than 12 months, so type the date below.' : 'Needs a pay-in to work from, or type the date below.'),
      p.rate ? fact('Interest', p.interest == null ? rate : `${rate}, about ${fmt(p.interest)}${p.partial ? ' more' : ''} by the end`, p.interest == null ? `${p.over ? '' : 'Needs an end date to work out what you will earn.'}${src}`.trim() || null : `Would make ${fmt(p.atEnd)} in total${p.toCome && p.amount ? ` if you keep paying in ${fmt(p.amount)}` : ''}.${p.partial ? ' Interest already earned is not included.' : ''}${src}`) : fact('Interest', 'Rate not known yet', 'Not on the pages read so far. Open this account in your bank, or type the rate below.'),
      p.earned ? fact('Interest added so far', fmt(p.earned)) : null),
    detailsForm(a));
}
const longDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

function goalForm(g) {
  const choose = accounts().filter((a) => a.kind !== 'everyday').concat(accounts().filter((a) => a.kind === 'everyday'));
  return h('form', { style: 'margin-top:10px', onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), target = pence(f.get('target')), accs = f.getAll('accs'), name = f.get('name').trim();
    if (!name || !(target > 0) || !accs.length) return toast('Add a name, a target and at least one account.');
    go('saveGoal', { id: g?.id, name, target, by: f.get('by') || null, accs }, 'Saved');
  } },
  field('Goal', h('input', { name: 'name', maxlength: '60', value: g?.name || '', placeholder: 'Australia', style: 'width:170px' })),
  field('Target', h('input', { name: 'target', inputmode: 'decimal', value: g ? (g.target / 100).toFixed(2) : '', style: 'width:120px' })),
  field('By (optional)', h('input', { name: 'by', type: 'date', value: g?.by || '' })),
  h('fieldset', {}, h('legend', {}, 'Accounts that count towards it'), choose.map((a) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'accs', value: a.id, checked: !!g?.accs.includes(a.id) }), a.bank ? `${a.name} (${a.bank})` : a.name))),
  h('button', { class: 'primary' }, g ? 'Save' : 'Add goal'));
}

function savingsView(tx, transfers) {
  const regs = accounts().filter((a) => a.kind === 'regular').map((a) => ({ a, p: BGPlans.saverOf({ accounts: accounts(), tx, transfers, orders: S.orders }, a) }));
  const soon = regs.filter(({ p }) => p.next).sort((x, y) => (x.p.next < y.p.next ? -1 : 1));
  const others = accounts().filter((a) => a.kind === 'savings');
  const goals = S.goals || [];
  if (!accounts().length) return [h('section', { class: 'card' }, h('h2', {}, 'No accounts yet'), h('p', {}, 'Log in to a bank first, then your savings will show up here.'))];
  return [
    h('section', { class: 'card' }, h('h2', {}, 'Goals'),
      goals.map((g) => {
        const p = goalPlan(g, accounts());
        return h('div', { class: 'goal' }, h('div', { style: 'display:flex;justify-content:space-between;gap:12px' }, h('strong', {}, g.name), h('span', { class: 'num' }, `${fmt(p.have)} of ${fmt(g.target)}`)),
          h('div', { class: 'meter', role: 'img', 'aria-label': `${Math.floor(p.part * 100)}% of the way` }, h('i', { style: `width:${(p.part * 100).toFixed(1)}%` })),
          h('p', { class: 'small', style: 'margin:6px 0 4px' }, p.done ? 'You have reached this goal.' : p.late ? `${fmt(p.left)} short, and the date has passed.` : p.perMonth ? `${fmt(p.left)} to go. Put away ${fmt(p.perMonth)} a month to get there by ${niceDate(g.by, true)}.` : `${fmt(p.left)} to go.`),
          h('details', {}, h('summary', {}, `Edit ${g.name}`), goalForm(g), h('button', { class: 'link', type: 'button', onclick: () => confirm(`Remove the goal "${g.name}"? Your accounts stay as they are.`) && go('removeGoal', { id: g.id }, 'Removed') }, 'Remove goal')));
      }),
      goals.length ? h('details', {}, h('summary', {}, 'Add another goal'), goalForm()) : [h('p', { class: 'muted' }, 'Pick something to save for and BankGlance works out how much to put away each month.'), goalForm()]),
    soon.length ? h('section', { class: 'card' }, h('h2', {}, 'Next pay-ins'), h('ul', { class: 'rows' }, soon.map(({ a, p }) => h('li', {}, h('span', { class: 'muted small', style: 'min-width:86px' }, longDate(p.next)), h('span', { class: 'grow' }, a.name, bankLine(a)), h('span', { class: 'num' }, p.amount ? fmt(p.amount) : 'Amount not known'))))) : null,
    regs.length ? h('div', { class: 'two' }, regs.map(({ a, p }) => saverCard(a, p))) : h('section', { class: 'card' }, h('h2', {}, 'Regular savers'), h('p', { class: 'muted' }, 'None yet. In Settings, change an account\'s type to "Regular savers".')),
    others.length ? h('section', { class: 'card' }, h('h2', {}, 'Other savings'), others.map((a) => {
      const r = rateOf(a, tx), i = simpleInterest({ ...a, rate: r.rate });
      return h('div', { class: 'goal' }, h('div', { style: 'display:flex;justify-content:space-between;gap:12px' }, h('span', {}, h('strong', {}, a.name), bankLine(a)), h('span', { class: 'num' }, a.balance == null ? 'No balance' : fmt(a.balance))),
        r.rate || a.ends ? h('p', { class: 'small', style: 'margin:4px 0' }, [r.rate && `${rateText(r)} interest${i ? `, about ${fmt(i.pence)} ${i.toEnd ? 'by the end' : 'over a year'} if the balance stays the same` : ''}.`, a.ends && (a.ends <= today() ? `Ended ${niceDate(a.ends, true)}.` : `Ends ${niceDate(a.ends, true)}.`), RATE_FROM[r.from]].filter(Boolean).join(' ')) : null, detailsForm(a));
    })) : null,
  ];
}

const monthName = (m) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function monthsView(tx, transfers) {
  const real = realTx(tx, transfers, accounts());
  if (!real.length) return [h('section', { class: 'card' }, h('h2', {}, 'No transactions yet'), h('p', {}, 'Open an account in your bank so its transactions get read.'))];
  const now = monthOf(today()), months = [...new Set([now, ...real.map((t) => monthOf(t.date))])].sort().reverse();
  const m = months.includes(month) ? month : now, prev = shiftMonth(m, -1);
  // Part of a month is only fair against the same part of the last one.
  const toDay = m === now ? +today().slice(8) : 31;
  const a = monthTotals(real, S.learned, m), b = monthTotals(real, S.learned, prev, toDay);
  const hasPrev = b.in || b.out, against = m === now ? `the first ${plural(toDay, 'day')} of ${monthName(prev)}` : monthName(prev);
  const change = (v, w) => (v === w ? 'the same' : `${fmt(Math.abs(v - w))} ${v > w ? 'more' : 'less'}`);
  const cats = [...new Set([...Object.keys(a.cats), ...Object.keys(b.cats)])].sort((x, y) => (a.cats[y] || 0) - (a.cats[x] || 0));
  const first = {};
  for (const t of tx) if (!first[t.acc] || t.date < first[t.acc]) first[t.acc] = t.date;
  const from = (hasPrev ? prev : m) + '-07';
  const gaps = accounts().filter((x) => x.kind === 'everyday' && x.balance && (!first[x.id] || first[x.id] > from));
  const subs = regulars(findRecurring(real, transfers, today(), S.learned), S.regular, S.cancelled).shown, billKeys = new Set(S.bills.flatMap((b) => [b.key, BG.merchant(b.name)]));
  return [
    h('div', { class: 'bar' }, field('Month', h('select', { onchange: (e) => { month = e.target.value; draw(); } }, months.map((x) => h('option', { value: x, selected: x === m }, monthName(x)))))),
    h('section', { class: 'card' }, h('h1', {}, `${a.kept < 0 ? 'Spent more than came in' : 'Kept'} in ${monthName(m)}${m === now ? ' so far' : ''}`), h('p', { class: `big${a.kept < 0 ? ' bad' : ''}` }, fmt(Math.abs(a.kept))),
      h('p', {}, `${fmt(a.in)} came in and ${fmt(a.out)} went out.`),
      h('p', { class: 'muted' }, hasPrev ? `Compared with ${against}: ${change(a.in, b.in)} in, ${change(a.out, b.out)} out.` : `Nothing read for ${against} to compare with.`),
      h('p', { class: 'muted small' }, 'Money moved between your own accounts is left out.'),
      gaps.length ? h('p', { class: 'small bad' }, `Some payments may be missing. ${gaps.map((x) => (first[x.id] ? `${x.name} only goes back to ${niceDate(first[x.id], true)}` : `${x.name} has no transactions read`)).join('; ')}.`) : null),
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('h2', {}, 'Where it went'), cats.length ? h('table', {}, h('tr', {}, h('th', {}, 'Category'), h('th', { class: 'num' }, 'Spent'), hasPrev ? h('th', { class: 'num' }, 'Change') : null), cats.map((c) => { const v = a.cats[c] || 0, w = b.cats[c] || 0; return h('tr', {}, h('td', {}, catName(c)), h('td', { class: 'num' }, fmt(v)), hasPrev ? h('td', { class: 'num muted' }, v === w ? 'Same' : fmt(v - w, { plus: true })) : null); })) : h('p', { class: 'muted' }, 'No spending read.')),
      h('section', { class: 'card' }, h('h2', {}, 'Month by month'), h('table', {}, h('tr', {}, ['Month', 'In', 'Out', 'Kept'].map((x, i) => h('th', { class: i ? 'num' : null }, x))), months.slice(0, 12).map((x) => { const t = monthTotals(real, S.learned, x); return h('tr', {}, h('td', {}, monthName(x)), h('td', { class: 'num' }, fmt(t.in)), h('td', { class: 'num' }, fmt(t.out)), h('td', { class: `num${t.kept < 0 ? ' bad' : ''}` }, fmt(t.kept))); })))),
    h('section', { class: 'card' }, h('h2', {}, 'Subscriptions and monthly payments'), subs.length ? [
      h('p', {}, `${fmt(subs.reduce((s, x) => s + x.amount, 0))} a month, or ${fmt(subs.reduce((s, x) => s + x.yearly, 0))} a year.`),
      h('ul', { class: 'rows' }, subs.map((x) => h('li', {}, h('span', { class: 'grow' }, x.name, h('br'), h('span', { class: 'muted small' }, `Around day ${x.day}, ${fmt(x.yearly)} a year${x.times === 1 ? '. Seen once so far, so this is a guess' : ''}`), x.jump ? [h('br'), h('span', { class: 'small' }, `Last payment was ${fmt(x.jump)} on ${niceDate(x.jumpOn)}, usually ${fmt(x.amount)}`)] : x.was ? [h('br'), h('span', { class: `small${x.amount > x.was ? ' bad' : ''}` }, `${x.amount > x.was ? 'Up' : 'Down'} from ${fmt(x.was)} on ${niceDate(x.since)}`)] : null), h('span', { class: 'num' }, fmt(x.amount)),
        billKeys.has(x.key) ? h('span', { class: 'muted small' }, 'In bills') : h('button', { onclick: () => go('addBill', { name: x.name, amount: x.amount, day: x.day, key: x.key }, 'Added to bills') }, 'Add to bills'))))] : h('p', { class: 'muted' }, 'Payments that repeat each month show up here once two months of transactions have been read.')),
  ];
}

// Says how a transfer was spotted, so a wrong one is easy to see.
function transferNote(t, x) {
  if (!x) return null;
  const text = x.other && accName(x.other) ? `Transfer ${t.amount < 0 ? 'to' : 'from'} ${accName(x.other)}` : { savings: 'Transfer to or from savings', usual: 'Usually your own money', you: 'Marked as a transfer by you' }[x.why] || 'Transfer';
  return [h('br'), h('span', { class: 'muted small' }, text)];
}

function txView(tx, transfers) {
  const q = filter.q.toLowerCase();
  const list = tx.filter((t) => (!filter.acc || t.acc === filter.acc) && (!q || t.desc.toLowerCase().includes(q) || (BG.isInterest(t) && 'interest'.includes(q))) && (!filter.cat || (transfers.has(t.id) ? 'Transfer' : categorise(t, S.learned)) === filter.cat)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const set = (k) => (e) => { filter[k] = e.target.value; shown = 100; draw(); };
  return [
    h('div', { class: 'bar' },
      field('Search', h('input', { type: 'search', id: 'q', value: filter.q, oninput: set('q') })),
      field('Account', h('select', { onchange: set('acc') }, h('option', { value: '' }, 'All'), accounts().map((a) => h('option', { value: a.id, selected: a.id === filter.acc }, a.name)))),
      field('Category', h('select', { onchange: set('cat') }, h('option', { value: '' }, 'All'), [...cats(), { id: 'Transfer', name: 'Transfer' }].map((c) => h('option', { value: c.id, selected: c.id === filter.cat }, c.name))))),
    h('section', { class: 'card scroll' }, list.length ? h('table', {}, h('tr', {}, ['Date', 'What', 'Account', 'Category', 'Amount', ''].map((x, i) => h('th', { class: i === 4 ? 'num' : null }, x))),
      list.slice(0, shown).map((t) => h('tr', {}, h('td', { class: 'num', style: 'text-align:left' }, niceDate(t.date, t.date.slice(0, 4) !== today().slice(0, 4))), h('td', {}, BG.isInterest(t) ? 'Interest' : S.names?.[BGPlans.nameKey(t.desc)] || BGPlans.payerName(t.desc), transferNote(t, transfers.get(t.id))), h('td', { class: 'muted small' }, accName(t.acc)),
        h('td', {}, h('select', { 'aria-label': `Category for ${t.desc}`, onchange: async (e) => {
          const c = e.target.value;
          if (c === 'Transfer') return go('setTransfer', { id: t.id, on: true }, `"${BG.merchant(t.desc)}" payments now count as transfers`);
          if (transfers.has(t.id)) await go('setTransfer', { id: t.id, on: false });
          go('setCategory', { id: t.id, cat: c }, `All "${BG.merchant(t.desc)}" payments are now ${catName(c)}`);
        } }, [...cats(categorise(t, S.learned)), ...(t.skip ? [{ id: '', name: 'Not counted' }] : []), { id: 'Transfer', name: 'Transfer' }].map((c) => h('option', { value: c.id, selected: c.id === (transfers.has(t.id) ? 'Transfer' : t.skip ? '' : categorise(t, S.learned)) }, c.name)))),
        h('td', { class: 'num' }, fmt(t.amount, { plus: true })),
        h('td', {}, h('button', { class: 'link small', 'aria-label': `Delete ${t.desc}`, onclick: () => confirm(`Delete "${t.desc}" ${fmt(t.amount)}?`) && go('deleteTx', { id: t.id }, 'Deleted') }, 'Delete'))))) : h('p', { class: 'muted' }, 'Nothing to show. Open an account in your bank and its transactions will be read.')),
    list.length > shown ? h('button', { onclick: () => { shown += 200; draw(); } }, `Show more (${list.length - shown} left)`) : null,
  ];
}

const onSubmit = (fn) => async (e) => { e.preventDefault(); fn(Object.fromEntries(new FormData(e.target)), e.target); };
// Asks for a password in a box that doesn't show it.
const askPassword = (title, again) => new Promise((done) => {
  const d = h('dialog', { onclose: () => { d.remove(); done(null); } }, h('form', { onsubmit: onSubmit((f) => { if (again && f.one.length < 8) return toast('Use at least 8 characters.'); if (again && f.one !== f.two) return toast("The two passwords don't match."); done(f.one); d.close(); }) }, h('h2', { style: 'flex-basis:100%' }, title), field('Password', h('input', { name: 'one', type: 'password' })), again ? field('Same again', h('input', { name: 'two', type: 'password' })) : null, h('button', { class: 'primary' }, 'Carry on'), h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), again ? h('p', { class: 'muted small', style: 'flex-basis:100%' }, "BankGlance never keeps it. If you forget it, nobody can open the backup.") : null));
  document.body.append(d); d.showModal();
});
async function saveLocked() {
  const p = await askPassword('Choose a password for this backup', true);
  if (!p) return;
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(await BGLock.lock({ ...S, backupAt: today() }, p))], { type: 'application/json' })), download: `bankglance-${today()}-locked.json` });
  a.click(); go('backedUp', {}, 'Locked backup saved to your downloads');
}
async function restoreFrom(t) {
  try {
    let data; try { data = JSON.parse(t); } catch { throw new Error('That file is not a BankGlance backup.'); }
    if (BGLock.isLocked(data)) { const p = await askPassword('What password was it locked with?'); if (!p) return; data = await BGLock.unlock(data, p); }
    const i = BGLock.about(data);
    if (confirm(`This backup has ${i.accounts} accounts and ${i.payments} payments${i.from ? `, from ${niceDate(i.from, true)} to ${niceDate(i.to, true)}` : ''}. Replace everything here with it?`)) go('restore', { data }, 'Restored');
  } catch (e) { toast(e.message); }
}
const pick = (accept, fn) => { const i = h('input', { type: 'file', accept }); i.addEventListener('change', async () => i.files[0] && fn(await i.files[0].text())); i.click(); };

function setupView() {
  const s = S.settings;
  const csvAcc = h('select', {}, accounts().map((a) => h('option', { value: a.id }, a.name)));
  return [
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('h2', {}, 'Payday'), h('form', { onsubmit: onSubmit((f) => {
        const day = +f.payday, buffer = pence(f.buffer || '0');
        if (!(day >= 1 && day <= 31) || buffer == null || buffer < 0) return toast('Check the day (1 to 31) and the amount.');
        go('setSettings', { payday: day, buffer, weekendsEarly: !!f.early }, 'Saved');
      }) }, field('Day of the month', h('input', { name: 'payday', type: 'number', min: '1', max: '31', value: String(s.payday), style: 'width:110px' })), field('Always keep back', h('input', { name: 'buffer', inputmode: 'decimal', value: (s.buffer / 100).toFixed(2), style: 'width:130px' })), h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'early', checked: s.weekendsEarly }), 'Paid on the Friday if it lands on a weekend'), h('button', { class: 'primary' }, 'Save'))),
      h('section', { class: 'card' }, h('h2', {}, 'Bills and planned saving'), h('ul', { class: 'rows' }, S.bills.map((b) => h('li', {}, h('span', { class: 'grow' }, b.name), h('span', { class: 'muted small' }, `day ${b.day}`), h('span', { class: 'num' }, fmt(b.amount)), h('button', { class: 'link', onclick: () => go('removeBill', { id: b.id }, 'Removed') }, 'Remove')))),
        h('form', { onsubmit: onSubmit((f) => { const a = pence(f.amount), d = +f.day; if (!f.name.trim() || !(a > 0) || !(d >= 1 && d <= 31)) return toast('Add a name, an amount and a day from 1 to 31.'); go('addBill', { name: f.name.trim(), amount: a, day: d }, 'Added'); }) }, field('Name', h('input', { name: 'name', style: 'width:140px' })), field('Amount', h('input', { name: 'amount', inputmode: 'decimal', style: 'width:90px' })), field('Day', h('input', { name: 'day', type: 'number', min: '1', max: '31', style: 'width:75px' })), h('button', {}, 'Add')),
        h('p', { class: 'muted small', style: 'margin-top:8px' }, 'Regular savers come off what is safe to spend by themselves once BankGlance knows their pay-in day. See the Savings tab.'))),
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('h2', {}, 'Accounts'), h('ul', { class: 'rows' }, accounts().map((a) => h('li', {}, h('span', { class: 'grow' }, a.name, h('br'), h('span', { class: 'muted small' }, a.bank)), h('select', { 'aria-label': `Type for ${a.name}`, onchange: (e) => go('editAccount', { id: a.id, kind: e.target.value }, 'Saved') }, options(KINDS, a.kind)), h('button', { class: 'link', onclick: () => confirm(`Remove ${a.name} and its transactions from BankGlance?`) && go('removeAccount', { id: a.id }, 'Removed') }, 'Remove')))),
        h('form', { onsubmit: onSubmit((f) => { const b = pence(f.balance); if (!f.name.trim() || b == null) return toast('Add a name and a balance.'); go('addAccount', { name: f.name.trim(), kind: f.kind, balance: b }, 'Added'); }) }, field('Add by hand', h('input', { name: 'name', placeholder: 'Premium Bonds', style: 'width:150px' })), field('Type', kindSelect('bonds', 'kind')), field('Balance', h('input', { name: 'balance', inputmode: 'decimal', style: 'width:110px' })), h('button', {}, 'Add')),
        Object.values(S.keys).includes('ignore') ? h('button', { class: 'link', onclick: () => go('unignore', {}, 'They will show up next time you log in') }, 'Ask again about accounts I said never to save') : null),
      h('section', { class: 'card' }, h('h2', {}, 'Monthly budgets'), h('ul', { class: 'rows' }, cats().filter((c) => c.id !== 'Income' && c.id !== 'Interest').map(({ id: c, name }) => h('li', {}, h('span', { class: 'grow' }, name), h('input', { 'aria-label': `${name} budget`, inputmode: 'decimal', placeholder: 'No budget', style: 'width:120px', value: S.budgets[c] ? (S.budgets[c] / 100).toFixed(2) : '', onchange: (e) => { const v = e.target.value.trim(), p = v ? pence(v) : 0; p == null || p < 0 ? toast('Type an amount like 200') : go('setBudget', { cat: c, amount: p }, 'Saved'); } })))))),
    h('section', { class: 'card' }, h('h2', {}, 'Import, back up, delete'),
      h('div', { class: 'bar' },
        accounts().length ? [field('Bank statement (CSV) for', csvAcc), h('button', { onclick: () => pick('.csv,text/csv', (t) => { const id = csvAcc.value, rows = csvToRows(t); if (!rows?.length) return toast("Couldn't find dates and amounts in that file."); const g = rows.filter((r) => r.guessed).length; if (g === rows.length && !confirm('This file has no minus signs, so every row would count as money in. Import anyway?')) return; go('importRows', { id, rows }, (r) => `Added ${r.added} of ${r.found}. The rest were already here.`); }) }, 'Choose file')] : null,
        h('button', { onclick: saveLocked }, 'Save a locked backup'),
        h('button', { onclick: () => pick('.json', restoreFrom) }, 'Restore a backup'),
        h('button', { class: 'bad', onclick: () => confirm('Delete every account, transaction and setting from BankGlance? This cannot be undone.') && go('wipe', {}, 'Everything deleted') }, 'Delete everything')),
      h('p', { class: 'muted small', style: 'margin-top:10px' }, 'Your data is kept in this Chrome profile and is not encrypted, but backups are locked with a password you choose. Anyone who can use your computer account could read it.')),
  ];
}

function show(t) { tab = t; draw(); scrollTo(0, 0); }
function draw() {
  $('#nav').replaceChildren(...Object.entries(TABS).map(([k, v]) => h('button', { 'aria-current': k === tab ? 'page' : null, onclick: () => show(k) }, v)));
  const keep = document.activeElement?.id, pos = document.activeElement?.selectionStart;
  const transfers = markTransfers(S.tx, accounts());
  const view = { spend: spendView, everything: everythingView, savings: savingsView, months: monthsView, transactions: txView, setup: setupView }[tab](S.tx, transfers);
  $('#app').replaceChildren(...review(), ...[view].flat(9).filter(Boolean));
  if (keep && $('#' + keep)) { $('#' + keep).focus(); try { $('#' + keep).setSelectionRange(pos, pos); } catch {} }
}
// Your rules are applied to what's shown here. What's saved stays as it was.
const use = (state) => { S = { ...state, tx: BG.settle(state) }; };
let open = false, timer;
async function start() {
  open = false; S = BGOps.empty(); clearTimeout(timer); $('#nav').replaceChildren(); $('#app').replaceChildren();
  const g = await gate($('#app')), { state } = await chrome.storage.local.get('state');
  open = true; if (state) use(state); draw(); watch(g);
  if (state && !state.regularSet) op('upgrade');
}
// Locks again after the time you chose with nothing pressed.
function watch(g) { clearTimeout(timer); if (g?.pin) timer = setTimeout(async () => { const { result } = await chrome.runtime.sendMessage({ type: 'gate' }); if (result.locked) start(); else watch(result); }, g.left + 200 || 1000); }
let moved = 0;
for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(e, () => { if (!open || Date.now() - moved < 10000) return; moved = Date.now(); chrome.runtime.sendMessage({ type: 'active' }); }, { capture: true, passive: true });
chrome.storage.onChanged.addListener(async (c, area) => {
  if (area !== 'local') return;
  if (c.turned && open && (await chrome.runtime.sendMessage({ type: 'gate' })).result.locked) return start();
  if (c.turned && !open) return location.reload();
  if (c.state && open) { use(c.state.newValue || BGOps.empty()); draw(); }
});
start();
