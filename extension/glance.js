// What the toolbar button and the side panel both show, worked out once so they can't disagree. The same sums as the Spend screen.
(function (root) {
  const { today, addDays, daysBetween } = root.BG, P = root.BGPlans;
  // `state` needs your rules already applied to its payments.
  function glance(state, now = today()) {
    const accs = Object.values(state?.accounts || {});
    if (!accs.length) return { accs, safe: null, next: [], week: null, old: [], input: null };
    const transfers = root.BG.markTransfers(state.tx, accs), input = { ...state, accounts: accs, transfers, bills: P.billsOf(state) };
    const week = state.limit ? root.BGEarn.weekLimit(input, state.limit, now) : null;
    let safe = null, next = [];
    if (accs.some((a) => a.kind === 'everyday' && a.balance != null)) {
      const s = state.settings, bills = P.upcoming(accs, state.tx, transfers, input.bills, now, { orders: state.orders }).list;
      safe = root.BG.safeToSpend({ accounts: accs, bills, payday: s.payday, weekendsEarly: s.weekendsEarly, buffer: s.buffer });
      next = bills.map((b) => ({ name: b.order?.sink || accs.some((a) => a.id === b.id) ? b.name : state.names?.[P.nameKey(b.name)] || P.payerName(b.name), amount: b.amount, on: b.on || root.BG.nextDue(b.day, now) })).filter((b) => b.on <= addDays(now, 31)).sort((a, b) => (a.on < b.on ? -1 : 1));
    }
    // Banks not read for more than three days, unless you've said never to be reminded about one.
    const read = {};
    for (const a of accs) if (a.bank && a.balanceAt && a.kind !== 'bonds' && !(read[a.bank] < a.balanceAt)) read[a.bank] = a.balanceAt;
    const old = Object.entries(read).filter(([bank, at]) => state.stale?.[bank] !== 0 && daysBetween(at, now) > 3).sort((a, b) => (a[1] < b[1] ? -1 : 1));
    return { accs, safe, next, week, old, input };
  }
  // Yes, wait or no for a price, the same way the website answers.
  const points = (g, state) => (g.accs.some((a) => a.kind === 'everyday') ? P.forecast(g.input, { days: 119, daily: state.daily ?? null }).points : null);
  function afford(list, price, buffer, { money, day }) {
    const v = root.BGFun.afford(list, price, buffer), low = `about ${money(Math.round(v.lowest.total / 100) * 100)} on ${day(v.lowest.date)}`;
    return v.answer === 'yes' ? { word: 'Yes', text: `The lowest you'd get in the next few months is ${low}.` }
      : v.answer === 'wait' ? { word: `Wait until ${day(v.on)}`, text: `Before then you'd ${buffer ? `dip into the ${money(buffer)} you keep back` : 'run out'}. If you wait, the lowest you'd get is ${low}.` }
      : { word: 'No', text: `Not in the next three months. You'd be about ${money(Math.ceil(v.short / 100) * 100)} short${buffer ? ' of keeping your usual amount back' : ''}.` };
  }
  root.BGGlance = { glance, points, afford };
  if (typeof module !== 'undefined') module.exports = root.BGGlance;
})(globalThis);
