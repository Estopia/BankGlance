// Turns a bank page into { txPage, tiles }. Only looks at visible text: never at form fields.
(function (root) {
  const { findDate, parseMoney, findRate, clean, mapHeads, rowFromCells } = root.BGText;

  const visible = (el) => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : true);
  const text = (el) => clean(el.innerText ?? el.textContent ?? '');
  const LABELS = /\b(money (in|out)|paid (in|out)|balance|available|amount|date|description|debit|credit|current|cleared|pence|pounds|minus|plus|view|details|more|select|show|menu|transaction|reference)\b/gi;
  const ACCOUNTISH = /\b(account|saver|savers|savings|isa|flex\w*|bonds?|card|edge|everyday|cashminder|pocket|vault|portfolio|invest|fund|reward|classic|regular|monthly)\b/i;
  const NOT_BALANCE = /\b(limit|overdraft|interest|earn|offer|borrow|loan|fee|reward of|up to|from only|save up|spent|payment due|minimum|remaining|allowance)\b/i;
  const BAL = /\b(balance|total value|account value|total holding|holding|value|available)\b/i;
  const GREETING = /\b(welcome back|last (successful |unsuccessful )?log(ged)?[ -]?(in|on))\b/i;
  const PENDING = /\b(pending|upcoming|scheduled|declined|cancelled|reverted|failed)\b/i;

  // Words that only label an amount, so never an account's name.
  const BAL_LABEL = /^((your|account|current|available|total|cleared)\s+)*balance( after pending)?\s*:?$/i;

  const hasLetters = (s) => /[a-z]{2}/i.test(s);
  const strip = (s) => {
    let t = s;
    for (let i = 0; i < 6; i++) { const m = parseMoney(t); if (!m) break; t = t.replace(m.match, ' '); }
    return t;
  };
  const describe = (s) => {
    const d = findDate(s);
    let t = strip(s);
    if (d) t = t.replace(d.match, ' ');
    return clean(t.replace(/\b\d{1,2}:\d{2}\b/g, ' ').replace(LABELS, ' ').replace(/^[\s·•|,:-]+|[\s·•|,:-]+$/g, ''));
  };

  // Smallest visible elements whose text is an amount of money.
  function moneyLeaves(doc, skip) {
    const out = [];
    const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    for (let n; (n = walk.nextNode());) {
      if (!/\d/.test(n.data) && !n.data.includes('£')) continue;
      let el = n.parentElement;
      if (!el || el.closest('script,style,noscript,input,textarea,select,option') || (skip && el.closest(skip))) continue;
      // Pounds and pence are often split across spans, so climb a little while the text stays short.
      for (let i = 0; i < 3 && el.parentElement; i++) {
        const t = text(el), p = text(el.parentElement);
        if (parseMoney(t) && /[.]\d{2}/.test(t)) break;
        if (p.length > 24) break;
        el = el.parentElement;
      }
      if (seen.has(el) || !visible(el)) continue;
      const t = text(el);
      const m = parseMoney(t);
      if (!m || t.length > 60) continue;
      if (out.some((o) => o.el.contains(el) || el.contains(o.el))) continue;
      seen.add(el);
      out.push({ el, ...m, text: t });
    }
    return out;
  }

  // The repeated block an amount belongs to: the nearest ancestor with a name in it and a sibling that also holds money.
  function rowOf(leaf, leaves) {
    let el = leaf.el;
    for (let i = 0; i < 9 && el.parentElement && el.parentElement !== el.ownerDocument.documentElement; i++) {
      const t = text(el);
      if (t.length > 400) return null;
      if (hasLetters(describe(t))) {
        const sib = [...el.parentElement.children].some((s) => s !== el && s.tagName === el.tagName && leaves.some((l) => s.contains(l.el)));
        if (sib) return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  // A heading that is just a date, maybe with that day's balance: "Friday, December 26 available balance £10.00".
  const dateOnly = (t) => { const d = t.length < 90 && findDate(t); return d && !hasLetters(describe(t)) ? d.date : null; };
  // No clear heading means no date, and the row is left out: missing is better than wrong.
  function headingDate(row) {
    let el = row;
    for (let up = 0; up < 4 && el && el !== el.ownerDocument.body; up++, el = el.parentElement) {
      for (let p = el.previousElementSibling; p; p = p.previousElementSibling) {
        const own = dateOnly(text(p));
        if (own) return own;
      }
    }
    return null;
  }

  // What the markup says about direction when the visible text has no plus or minus.
  function hintSign(leaf, row) {
    let el = leaf.el;
    for (let i = 0; i < 3 && el && row.contains(el); i++, el = el.parentElement) {
      const h = [el.getAttribute('aria-label'), el.getAttribute('class'), el.getAttribute('data-testid'), el === row ? '' : text(el)].join(' ').toLowerCase();
      const out = /\b(money|paid)[ -_]?out\b|\bdebit\b|\bminus\b|negative|outgoing/.test(h);
      const inn = /\b(money|paid)[ -_]?in\b|\bcredit\b|positive|incoming/.test(h);
      if (out !== inn) return out ? -1 : 1;
    }
    return 0;
  }

  function fromTables(doc, skip) {
    const rows = [], used = new Set(); let skipped = 0;
    for (const table of doc.querySelectorAll('table,[role=table],[role=grid]')) {
      if (!visible(table) || (skip && table.closest(skip))) continue;
      const trs = [...table.querySelectorAll('tr,[role=row]')];
      const cells = (tr) => [...tr.querySelectorAll('th,td,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]')].map(text);
      const h = trs.findIndex((tr) => mapHeads(cells(tr)));
      if (h < 0) continue;
      const map = mapHeads(cells(trs[h]));
      let got = 0, bad = 0;
      for (const tr of trs.slice(h + 1)) {
        const wait = tr.closest('[class*="pending" i]');
        if (!visible(tr) || PENDING.test(text(tr)) || (wait && table.contains(wait))) continue;
        const r = rowFromCells(cells(tr), map);
        if (r) { if (r.guessed) r.amount = -Math.abs(r.amount); rows.push(r); got++; }
        // A row the same shape as the others, with money in it, that made no sense. Totals along the bottom aren't payments.
        else if (cells(tr).length === cells(trs[h]).length && cells(tr).some((c) => /\d[.,]\d{2}\b/.test(c)) && !/\b(total|balance|brought|carried)\b/i.test(text(tr))) bad++;
      }
      if (got) { used.add(table); skipped += bad; }
    }
    return { rows, used, skipped };
  }

  const accountNumbers = (t) => [...new Set([
    ...[...t.matchAll(/\b\d{2}[- ]\d{2}[- ]\d{2}\b[^\d]{0,30}(\d{8})\b/g)].map((m) => m[1].slice(-4)),
    ...[...t.matchAll(/(?:account (?:number|no\.?)|a\/c)[^\d]{0,12}(\d{8})\b/gi)].map((m) => m[1].slice(-4)),
    ...[...t.matchAll(/(?:[*•x.]{2,}|ending(?: in)?)\s?(\d{4})\b/gi)].map((m) => m[1]),
  ])];

  // Text directly inside an element, leaving out hidden helper text for screen readers.
  const ownText = (el) => (el ? clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ')) : '');

  // Bank of Scotland's drawn statement. The date and description share a cell, and money in and out have their own columns.
  // Null when that table isn't on the page.
  function bosRows(doc) {
    const body = doc.querySelector('tbody.cwa-tbody');
    if (!body) return null;
    const cells = (tr) => [...tr.children].filter((c) => /^T[HD]$/.test(c.tagName));
    let col = null;
    for (const tr of body.closest('table').querySelectorAll('thead tr')) {
      const h = cells(tr).map(text), at = (re) => h.findIndex((t) => re.test(t));
      const c = { n: h.length, desc: at(/^description/i), in: at(/^in\b/i), out: at(/^out\b/i), balance: at(/^balance/i) };
      if (Math.min(c.desc, c.in, c.out, c.balance) >= 0) col = c;
    }
    if (!col) return null;
    const money = (el) => parseMoney(ownText(el) || text(el), true);
    const rows = [];
    let skipped = 0;
    for (const tr of body.querySelectorAll('tr.clickableLine')) {
      const c = cells(tr);
      if (c.length !== col.n) { skipped++; continue; }
      const parts = [...c[col.desc].children].map(text);
      const d = findDate(parts[0] || '');
      const inn = money(c[col.in]), out = money(c[col.out]);
      // Exactly one of the two columns should be filled in.
      if (!d || !inn?.pence === !out?.pence) { skipped++; continue; }
      const b = money(c[col.balance].querySelector('strong span') || c[col.balance]);
      const desc = clean(parts.slice(1).join(' ')) || 'No description';
      rows.push({ date: d.date, amount: inn?.pence ? inn.pence : -out.pence, guessed: false, desc: desc.slice(0, 120), balance: b ? (b.sign < 0 ? -b.pence : b.pence) : null });
    }
    return { rows, skipped };
  }

  // ---- readers written for one bank's real layout. Each returns null when the page isn't the one it knows. ----
  const EXACT = {
    Nationwide(doc) {
      const q = (s, el = doc) => el.querySelector(s);
      const summary = q('.account-summary-wrapper');
      const number = q('.account-summary-info__account-number-data strong');
      if (!summary || !number) return null;
      const digits = text(number).replace(/\D/g, '');
      if (digits.length !== 8) return null;
      const bal = parseMoney(text(q('.account-summary-info__available-balance p') || summary).replace(/\s+/g, ''));
      const rows = [];
      let skipped = 0;
      for (const group of doc.querySelectorAll('.transaction-row-card-group__list-group')) {
        const d = findDate(ownText(q('.transaction-row-title__date', group)));
        for (const card of group.querySelectorAll('.transaction-row-card__container')) {
          const value = q('.transaction-row-card__amount-value', card);
          const m = value && (parseMoney(ownText(value)) || parseMoney(text(value)));
          const cls = value?.className || '';
          const sign = /--outgoing/.test(cls) ? -1 : /--incoming/.test(cls) ? 1 : m?.sign;
          if (!d || !m || !sign || (m.sign && m.sign !== sign)) { skipped++; continue; }
          const title = ownText(q('.transaction-row-card__title', card));
          const ref = ownText(q('.transaction-row-card__reference', card));
          const type = text(q('.transaction-row-icon__accessibility-icon', card) || card).slice(0, 60);
          // Some transfers are titled with only an account number, so say what kind of payment it was.
          const name = hasLetters(title) ? title : clean(`${type} ${title}`);
          rows.push({ date: d.date, amount: sign * m.pence, guessed: false, desc: clean(`${name} ${ref}`).slice(0, 120), balance: null });
        }
      }
      return { login: false, exact: true, tiles: [], txPage: { name: text(q('h1', summary) || number), last4: digits.slice(-4), rate: findRate(text(summary)), balance: bal ? (bal.sign < 0 ? -bal.pence : bal.pence) : null, rows, skipped } };
    },
    // Two pages: the "My accounts" list, and one account's transactions, which gives the account's name but never its number.
    Santander(doc) {
      const box = doc.querySelector('.ccontext .selector');
      const table = [...doc.querySelectorAll('table.data')].find((t) => mapHeads([...t.querySelectorAll('thead th')].map(text)));
      const name = box && [...box.querySelectorAll('li')].map(ownText).find(hasLetters);
      if (name && (table || doc.querySelector('.ccontext .details'))) {
        const m = parseMoney([...doc.querySelectorAll('.ccontext .details li.current .number')].map(text)[0] || '');
        const rows = [];
        let skipped = 0;
        if (table) {
          const heads = [...table.querySelectorAll('thead th')].map(text), map = mapHeads(heads);
          for (const tr of table.querySelectorAll('tbody tr')) {
            const cells = [...tr.children].map(text);
            if (cells.length !== heads.length) continue;
            const r = rowFromCells(cells, map);
            if (r) rows.push(r); else skipped++;
          }
        }
        // roughRows: this can be one page of many or a search, so it only ever adds to what's saved.
        return { login: false, exact: true, roughRows: true, tiles: [], txPage: { name, last4: null, rate: findRate([...doc.querySelectorAll('.ccontext .details')].map(text).join(' ')), balance: m ? (m.sign < 0 ? -m.pence : m.pence) : null, rows, skipped } };
      }
      const tiles = [];
      for (const li of doc.querySelectorAll('ul.accountlist > li')) {
        const get = (s) => { const el = li.querySelector(s); return el ? text(el) : ''; };
        const name = get('.info .name');
        // Current accounts show a sort code and 8 digits; savings show "SAVING X12345678 GBP".
        const digits = /(?:^|[^a-z\d])[a-z]?(\d{8})(?!\d)/i.exec(get('.info .number'))?.[1];
        const m = parseMoney(get('.balance .amount'));
        if (name && digits && m) tiles.push({ name, last4: digits.slice(-4), balance: m.sign < 0 ? -m.pence : m.pence });
      }
      return tiles.length ? { login: false, exact: true, txPage: null, tiles } : null;
    },
    // Two pages: a box for each account, and one account's details with its transactions.
    // The banner on every page has a total and a log-in date, which aren't a payment.
    'NS&I'(doc) {
      const hero = doc.querySelector('.hero--static'), title = hero?.querySelector('.hero-product-name'), digits = (hero?.querySelector('.value-small')?.textContent || '').replace(/[^a-z\d]/gi, '');
      if (title && digits.length >= 8 && !doc.querySelector('.account-tile')) {
        const fields = [...doc.querySelectorAll('.section--summary .field--content')].map((f) => [clean(f.querySelector('label')?.textContent || ''), clean(f.querySelector('.field-control')?.textContent || '')]);
        const m = parseMoney(text(hero.querySelector('.value') || hero)), rate = fields.map(([, v]) => /%/.test(v) && findRate(`interest rate ${v}`)).find(Boolean) || null;
        const rows = [];
        let skipped = 0;
        for (const tr of doc.querySelectorAll('.dataTables_scrollBody tbody tr')) {
          const cells = [...tr.children], amount = cells[2], d = findDate(text(cells[0]));
          // An empty list is one wide cell saying so.
          if (cells.length < 4) continue;
          const a = parseMoney(text(amount)), b = parseMoney(text(cells[3]));
          // Money in is only marked by its colour.
          const sign = amount.querySelector('.value-positive') ? 1 : amount.querySelector('.value-negative') ? -1 : a?.sign;
          if (!d || !a?.pence || !sign) { skipped++; continue; }
          rows.push({ date: d.date, amount: sign * a.pence, guessed: false, desc: (text(cells[1]) || 'No description').slice(0, 120), balance: b ? (b.sign < 0 ? -b.pence : b.pence) : null });
        }
        // roughRows: the list can be showing one tax year, so it only ever adds to what's saved.
        return { login: false, exact: true, roughRows: true, tiles: [], txPage: { name: text(title), last4: digits.slice(-4), rate, balance: m ? (m.sign < 0 ? -m.pence : m.pence) : null, rows, skipped } };
      }
      const tiles = [];
      for (const box of doc.querySelectorAll('.account-tile')) {
        const name = box.querySelector('.hero-product-name');
        const value = (re) => {
          const li = [...box.querySelectorAll('.list--account-summary > li')].find((x) => re.test(text(x.querySelector('.li-heading') || x)));
          const v = li?.querySelector('.value');
          return v ? ownText(v) || text(v) : '';
        };
        const m = parseMoney(value(/^balance/i)), number = value(/^account number/i).replace(/[^a-z\d]/gi, '');
        if (name && m && number.length >= 8) tiles.push({ name: text(name), last4: number.slice(-4), rate: findRate(`interest rate ${value(/^interest/i)}`), balance: m.sign < 0 ? -m.pence : m.pence });
      }
      return tiles.length ? { login: false, exact: true, txPage: null, tiles } : general(doc, '.hero,.promotion,.slider--products');
    },
    // The bank sends the account's details with the page, then its own script draws the statement in #cwa.
    // So the account comes from those details, and the payments from whatever is drawn.
    'Bank of Scotland'(doc) {
      const words = (s, el) => clean(el.querySelector(s)?.textContent || '');
      const accounts = [...doc.querySelectorAll('.des-m-sat-xx-account-tile')].map((el) => {
        const m = parseMoney(words('.balance span', el));
        return { name: words('dd.account-name', el), digits: words('dd.account-number', el).replace(/\D/g, ''), balance: m ? (m.sign < 0 ? -m.pence : m.pence) : null, rate: findRate(text(el)) };
      });
      const statement = doc.querySelector('.statements-wrap');
      if (!statement) {
        if (!accounts.length || !accounts.every((a) => a.name && a.digits.length === 8 && a.balance != null)) return null;
        return { login: false, exact: true, txPage: null, tiles: accounts.map((a) => ({ rate: a.rate, name: a.name, last4: a.digits.slice(-4), balance: a.balance })) };
      }
      if (accounts.length > 1) return null;
      let info = {};
      try { info = JSON.parse(doc.querySelector('script[type="text/cwa-component"]')?.textContent || '{}'); } catch { /* use the tile */ }
      const digits = accounts[0]?.digits || String(info.accountNo || '');
      const name = accounts[0]?.name || clean(info.wentrendsValue?.accountName || '');
      if (digits.length !== 8 || !name) return null;
      const app = doc.querySelector('#cwa');
      const drawn = app && text(app);
      const g = general(doc, app ? '.cwa-hide' : null);
      // The plain table can word payments differently, so wait for the drawn one instead of mixing the two.
      const known = bosRows(doc);
      const rows = known ? known.rows : app && !drawn ? [] : g.txPage?.rows || [];
      const balance = accounts[0]?.balance ?? g.txPage?.balance ?? (g.tiles.length === 1 ? g.tiles[0].balance : null);
      // roughRows: the page can show one month or a search, so it only ever adds to what's saved.
      return { login: false, exact: true, roughRows: true, tiles: [], txPage: { name, last4: digits.slice(-4), rate: accounts[0]?.rate || null, balance, rows, skipped: known?.skipped || 0 } };
    },
  };

  // Whether an element holds something that could be an account's name, not just "Account balance:".
  function namesAccount(el) {
    const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      const s = clean(strip(n.data));
      if (ACCOUNTISH.test(s) && !BAL_LABEL.test(s) && hasLetters(describe(s)) && visible(n.parentElement)) return true;
    }
    return false;
  }

  // ---- standing orders. A row needs a payee, an amount, and how often or when it's next paid, under a heading that says so. ----
  const SO = /\b(standing orders?|regular payments?)\b/i;
  const NOT_SO = /\b(direct debits?|transactions?|future[- ]dated|one[- ]off|upcoming|(recent|previous|past|cancelled|ended|expired) (payments?|standing orders?)|new standing order|(set|setting) up|create)\b/i;
  const EVERY = [['2weeks', /\b(fortnight(ly)?|(2|two)[ -]?week(s|ly)?)\b/i], ['4weeks', /\b(4|four)[ -]?week(s|ly)?\b/i], ['week', /\b(week|weekly)\b/i], ['quarter', /\b(quarter(ly)?|(3|three) months)\b/i], ['half', /\b(half[ -]?year(ly)?|(6|six) months)\b/i], ['year', /\b(year|yearly|annual|annually)\b/i], ['month', /\b(month|monthly)\b/i]];
  const every = (t) => EVERY.find(([, re]) => re.test(t))?.[0] || null;
  // Dates here are still to come, so one with no year is the next one rather than the last.
  const ahead = (t) => {
    const d = findDate(t), now = root.BGText.today();
    if (!d) return null;
    if (/\d{4}|\d[/-]\d{1,2}[/-]\d{2}/.test(d.match) || d.date >= now) return d.date;
    const [m, day] = [+d.date.slice(5, 7), +d.date.slice(8)], y = +now.slice(0, 4), soon = root.BGText.iso(y, m, day);
    return soon >= now ? soon : root.BGText.iso(y + 1, m, day);
  };
  const OLD_DATE = /\b(first|last|start(s|ed|ing)?|from|end(s|ed|ing)?|until|final|set up|created|since)\b/i;
  const DAY_OF = /\b(\d{1,2})(?:st|nd|rd|th)\b/i;
  const SO_LABEL = /^((standing orders?|regular payments?|references?|ref|frequency|how often|amount|next( payment)?( date)?|payment( date| amount)?|payee( name)?|paid to|pay to|name|to|from|account( number| name)?|sort code|date|day|status|active|edit|amend|cancel|delete|view|manage|details|options|more|until further notice|(first|last|final|start|end)( payment)?( date)?|select|show|hide|close|every|each|on|the|of|and|months?|monthly|weeks?|weekly|fortnight|year|yearly|quarterly|annually|fortnightly|day)\b[\s:.,\d-]*(st|nd|rd|th)?\b\s*)+$/i;
  const heading = (el, doc) => {
    let hit = null;
    for (const h of doc.querySelectorAll('h1,h2,h3,h4,[role=heading],caption,legend,[role=tab][aria-selected=true]')) {
      if (!(h.compareDocumentPosition(el) & 4) && !el.contains(h)) break;
      if (el.contains(h) && h !== el && !/^CAPTION$/.test(h.tagName)) break;
      const t = text(h);
      if (t.length < 90 && visible(h) && (SO.test(t) || NOT_SO.test(t))) hit = t;
    }
    return hit ? SO.test(hit) && !NOT_SO.test(hit.replace(/direct debits? (and|&) (?=standing)|(?<=standing orders?) (and|&) direct debits?/i, '')) : SO.test(doc.title) && !NOT_SO.test(doc.title);
  };
  function readOrders(doc) {
    const out = [], seen = new Set();
    const put = (o) => { if (o.name && o.amount > 0) out.push(o); };
    for (const table of doc.querySelectorAll('table,[role=table],[role=grid]')) {
      if (!visible(table) || !heading(table, doc)) continue;
      const trs = [...table.querySelectorAll('tr,[role=row]')].filter(visible);
      const cells = (tr) => [...tr.querySelectorAll('th,td,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]')].map(text);
      let col = null;
      for (const tr of trs) {
        const c = cells(tr), at = (re) => c.findIndex((t) => t.length < 40 && re.test(t));
        if (!col) {
          const m = { n: c.length, name: at(/payee|recipient|beneficiary|paid to|^to\b|^name|^description/i), amount: at(/amount|^value/i), every: at(/frequen|how often|^every/i), next: at(/next/i), ref: at(/reference|^ref/i) };
          if (m.next < 0) m.next = at(/^(payment )?date|^due/i);
          if (m.name >= 0 && m.amount >= 0 && (m.every >= 0 || m.next >= 0)) { col = m; seen.add(table); }
          continue;
        }
        if (c.length !== col.n || /\b(cancelled|expired|ended)\b/i.test(text(tr))) continue;
        const m = parseMoney(c[col.amount], true), next = col.next >= 0 ? ahead(c[col.next]) : null, how = col.every >= 0 ? every(c[col.every]) : null;
        if (!m || !(next || how)) continue;
        put({ name: c[col.name].slice(0, 80), ref: col.ref >= 0 ? c[col.ref].slice(0, 40) : '', amount: m.pence, every: how, next, day: next ? null : +(DAY_OF.exec(c[col.every] || '')?.[1] || 0) || null, el: tr });
      }
    }
    // Lists and cards: the block around an amount that holds no other amount.
    const leaves = moneyLeaves(doc).filter((l) => ![...seen].some((t) => t.contains(l.el)));
    for (const l of leaves) {
      let el = l.el, item = null;
      for (let i = 0; i < 10 && el && el !== doc.body; i++, el = el.parentElement) {
        const t = text(el);
        if (t.length > 450 || leaves.some((o) => o !== l && el.contains(o.el)) || [...el.querySelectorAll('h1,h2')].some((h) => SO.test(text(h)))) break;
        item = el;
      }
      if (!item || !heading(item, doc)) continue;
      const lines = (item.innerText || '').split(/[\n\t]+/).map(clean).filter(Boolean), all = lines.join(' ');
      if (/\b(up to|limit|fee|minimum|maximum|cancelled|expired|ended)\b/i.test(all)) continue;
      let next = null, spare = null;
      lines.forEach((t, i) => {
        const d = ahead(t);
        if (!d) return;
        const says = hasLetters(describe(t).replace(/\b(on|payment|date)\b/gi, '')) || /next/i.test(t) ? t : `${lines[i - 1] || ''} ${t}`;
        if (/\bnext\b/i.test(says)) next ||= d; else if (!OLD_DATE.test(says)) spare ||= d;
      });
      const how = every(all);
      if (!how && !next) continue;
      const pay = lines.findIndex((t) => /^(paid to|pay to|payee( name)?|to|name)\s*:?$/i.test(t));
      const good = (t) => { const s = clean(strip(t)); return hasLetters(s) && !SO_LABEL.test(s) && !findDate(s) && !/^(reference|ref|from)\b/i.test(s) && !/^((edit|amend|change|cancel|delete|view|manage|details|more)\s*)+$/i.test(s); };
      const name = pay >= 0 && hasLetters(lines[pay + 1] || '') ? lines[pay + 1] : lines.find(good);
      const r = lines.findIndex((t) => /^(reference|ref)\b/i.test(t)), ref = r < 0 ? '' : clean(lines[r].replace(/^(reference|ref)\b\s*:?/i, '')) || lines[r + 1] || '';
      if (name) put({ name: clean(strip(name)).replace(/^(paid to|pay to|payee( name)?|to)\s*:?\s+/i, '').slice(0, 80), ref: ref.slice(0, 40), amount: l.pence, every: how, next: next || spare, day: next || spare ? null : +(DAY_OF.exec(all)?.[1] || 0) || null, el: item });
    }
    if (!out.length) return [];
    // An account number inside a row is the payee's. One anywhere else on the page is the account it's paid from.
    const theirs = out.map((o) => accountNumbers(text(o.el)));
    const mine = accountNumbers(text(doc.body)).filter((n) => !theirs.flat().includes(n));
    return out.map(({ el, ...o }, i) => ({ ...o, from: mine.length === 1 ? mine[0] : null, to: theirs[i].length === 1 ? theirs[i][0] : null }));
  }

  function read(doc, bank) {
    if ([...doc.querySelectorAll('input[type=password]')].some(visible)) return { login: true, txPage: null, tiles: [], orders: [] };
    const exact = EXACT[bank]?.(doc);
    const orders = exact?.txPage?.rows.length ? [] : readOrders(doc);
    // Payments still to come are never put down as ones already made, even when the list can't be understood.
    const about = [...doc.querySelectorAll('h1')].some((h) => visible(h) && /\b(standing orders?|direct debits?|regular payments?)\b/i.test(text(h)));
    if (orders.length || (about && !exact)) return { login: false, exact: !!exact, txPage: null, tiles: exact?.tiles || [], orders };
    return { ...(exact || general(doc)), orders };
  }

  // `skip` is a selector for parts of the page to leave out.
  function general(doc, skip) {
    const table = fromTables(doc, skip);
    const leaves = moneyLeaves(doc, skip).filter((l) => ![...table.used].some((t) => t.contains(l.el)));

    const byRow = new Map();
    for (const l of leaves) {
      const row = rowOf(l, leaves);
      if (!row) continue;
      if (!byRow.has(row)) byRow.set(row, []);
      byRow.get(row).push(l);
    }
    const listRows = [], tiles = [], inRows = new Set(), beside = new Set(), odd = [];
    const rowEls = [...byRow.keys()];
    for (const [row, ls] of byRow) {
      // A block holding other rows is a day's group, and its own amount is that day's balance.
      if (rowEls.some((r) => r !== row && row.contains(r))) {
        if (rowEls.some((r) => r !== row && row.contains(r) && (byRow.get(r).some((l) => l.sign) || headingDate(r)))) ls.forEach((l) => inRows.add(l));
        continue;
      }
      const t = text(row);
      const rowDate = findDate(t);
      const date = rowDate ? rowDate.date : headingDate(row);
      const nums = accountNumbers(t);
      const signed = ls.some((l) => l.sign);
      const isTile = (nums.length === 1 && (!signed || BAL.test(t))) || (!signed && ACCOUNTISH.test(t) && BAL.test(t));
      if (date && !isTile) {
        if (PENDING.test(t) || GREETING.test(t)) { ls.forEach((l) => inRows.add(l)); continue; }
        const main = ls.find((l) => l.sign) || ls.find((l) => !BAL.test(l.text) && !BAL.test(l.el.getAttribute('aria-label') || '')) || ls[0];
        const sign = main.sign || hintSign(main, row);
        const desc = describe(t);
        if (main.pence && desc) {
          beside.add(row.parentElement);
          const bal = ls.length > 1 ? ls[ls.length - 1] : null;
          listRows.push({ date, amount: (sign || -1) * main.pence, guessed: !sign, desc: desc.slice(0, 120), balance: bal && bal !== main ? (bal.sign < 0 ? -bal.pence : bal.pence) : null });
        }
        ls.forEach((l) => inRows.add(l));
      } else if (!date && !isTile && signed && !PENDING.test(t) && !BAL.test(t)) odd.push(row);
    }
    // Laid out like the payments beside it, but with no date that could be made out.
    const skipped = table.skipped + odd.filter((row) => beside.has(row.parentElement)).length;

    // Balances: an amount beside an account name or number.
    const seenTiles = new Set();
    for (const l of leaves) {
      // Balances aren't written with a plus.
      if (inRows.has(l) || l.sign === 1) continue;
      let el = l.el, tile = null, near = l.text;
      for (let i = 0; i < 7 && el && el !== doc.body; i++, el = el.parentElement) {
        const t = text(el);
        if (t.length > 350) break;
        if (i < 3) near = t;
        const others = leaves.filter((o) => el.contains(o.el)).length;
        if (others > 4 || accountNumbers(t).length > 1) break;
        if (accountNumbers(t).length === 1 || namesAccount(el)) { tile = el; break; }
      }
      if (!tile || (near.length < 120 && NOT_BALANCE.test(near)) || seenTiles.has(tile)) continue;
      const inside = leaves.filter((o) => tile.contains(o.el) && !NOT_BALANCE.test(labelOf(o, tile)));
      if (!inside.length) continue;
      seenTiles.add(tile);
      const pick = inside.find((o) => /\bbalance\b/i.test(labelOf(o, tile)) && !/available/i.test(labelOf(o, tile))) || inside[0];
      const t = text(tile);
      const names = [...tile.querySelectorAll('*')].filter((e) => !e.children.length && visible(e)).map(text).filter((s) => s.length < 60 && hasLetters(describe(s)) && !accountNumbers(s).length && !/sort code|account number/i.test(s) && !BAL_LABEL.test(clean(strip(s))));
      const name = names.find((s) => ACCOUNTISH.test(s)) || names[0] || describe(t).slice(0, 40);
      tiles.push({ name: clean(strip(name)), last4: accountNumbers(t)[0] || null, rate: findRate(t), balance: pick.sign < 0 ? -pick.pence : pick.pence });
    }

    const rows = table.rows.concat(listRows);
    let txPage = null;
    if (rows.length) {
      const nums = accountNumbers(text(doc.body));
      const h = [...doc.querySelectorAll('h1,h2,[role=heading]')].filter(visible).map(text).find((s) => s.length < 60 && ACCOUNTISH.test(s) && !/^(your )?accounts?$|summary|overview/i.test(s));
      const last4 = nums.length === 1 ? nums[0] : null;
      const tile = tiles.find((t) => last4 && t.last4 === last4) || (tiles.length === 1 ? tiles[0] : null);
      let balance = tile ? tile.balance : null;
      if (balance == null) {
        const b = leaves.find((l) => !inRows.has(l) && /\bbalance\b/i.test(labelOf(l, doc.body)) && !NOT_BALANCE.test(labelOf(l, doc.body)));
        if (b) balance = b.sign < 0 ? -b.pence : b.pence;
      }
      txPage = { name: h ? clean(strip(h)) : tile ? tile.name : null, last4, balance, rows, skipped, rate: findRate(text(doc.body), true) };
    }
    // On a single account's page, its own balance belongs to txPage, not to a second account.
    // Beside a transaction list, anything without an account number is more likely a stray amount than an account.
    return { login: false, txPage, tiles: !txPage ? tiles : tiles.length === 1 ? [] : tiles.filter((t) => t.last4 && t.last4 !== txPage.last4) };
  }

  // The words right around an amount, e.g. "Available balance £12.00".
  function labelOf(leaf, limit) {
    let el = leaf.el, best = leaf.text;
    for (let i = 0; i < 3 && el && el !== limit; i++, el = el.parentElement) {
      const t = text(el);
      if (t.length > 60) break;
      best = t;
      if (hasLetters(strip(t))) break;
    }
    return best + ' ' + (leaf.el.getAttribute('aria-label') || '');
  }

  // The page's shape with the words blanked out, for working out why a bank isn't being read properly.
  const KEEP = /^(balance|available|account|current|savings?|saver|isa|date|description|amount|paid|money|in|out|debit|credit|pending|today|yesterday|sort|code|number|transactions?|statement|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)$/i;
  const blank = (s) => s.replace(/[\p{L}\p{N}]+/gu, (w) => (KEEP.test(w) ? w : w.replace(/\p{N}/gu, '9').replace(/\p{L}/gu, 'x')));
  function layout(doc) {
    const out = [];
    const go = (el, depth) => {
      if (depth > 40 || out.length > 4000 || !visible(el) || /^(SCRIPT|STYLE|SVG|NOSCRIPT|IFRAME|INPUT|TEXTAREA|SELECT|IMG|LINK|META)$/i.test(el.tagName)) return;
      const attrs = ['role', 'class', 'data-testid'].map((a) => el.getAttribute(a) && `${a}="${el.getAttribute(a).slice(0, 80).replace(/\d/g, '9')}"`).filter(Boolean).join(' ');
      const own = clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' '));
      out.push(' '.repeat(depth) + `<${el.tagName.toLowerCase()}${attrs ? ' ' + attrs : ''}>${own ? ' ' + blank(own).slice(0, 80) : ''}`);
      for (const c of el.children) go(c, depth + 1);
      if (el.shadowRoot) for (const c of el.shadowRoot.children) go(c, depth + 1);
    };
    go(doc.body, 0);
    return out.join('\n');
  }

  // How many amounts of money are on the page, whether or not they could be understood.
  const amounts = (doc) => (doc.body ? moneyLeaves(doc).length : 0);

  root.BGReader = { read, layout, amounts };
})(globalThis);
