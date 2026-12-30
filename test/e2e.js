// Loads the extension in a throwaway Chrome and serves fake bank pages on the real bank addresses.
const { spawn, execFileSync } = require('node:child_process'), https = require('node:https'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const EXT = path.join(__dirname, '../extension'), tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'bg-'));
const d = (n) => { const t = new Date(Date.now() - n * 864e5); return { long: t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), short: t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }), slash: t.toLocaleDateString('en-GB') }; };
const P = (b) => `<!doctype html><meta charset=utf-8><body>${b}`;
const pages = {
  'retail.santander.co.uk/login': P(`<h1>Log on</h1><p>Everyday Current Account £999.00</p><form><input type=password value=hunter2></form>`),
  'retail.santander.co.uk/home': P(`<h1>My accounts</h1><ul><li><a>Everyday Current Account</a><p>09-01-28 12345678</p><p>Balance <b>£1,250.40</b></p><p>Available balance £1,750.40</p></li><li><a>Santander Savers</a><p>09-01-28 87654321</p><p>Balance <b>£3,000.00</b></p></li></ul><aside><p>Borrow up to £25,000.00 with a personal loan</p></aside>`),
  'retail.santander.co.uk/tx': P(`<h1>Everyday Current Account</h1><p>09-01-28 12345678</p><p>Balance £1,250.40</p><table><tr><th>Date</th><th>Description</th><th>Money in</th><th>Money out</th><th>Balance</th></tr>
    <tr><td>${d(1).slash}</td><td>CARD PAYMENT TO TESCO STORES 3321</td><td></td><td>£23.10</td><td>£1,250.40</td></tr><tr><td>${d(2).slash}</td><td>TRANSFER TO REVOLUT</td><td></td><td>£50.00</td><td>£1,273.50</td></tr><tr><td>${d(3).slash}</td><td>WAGES &lt;img src=x onerror=alert(1)&gt;</td><td>£900.00</td><td></td><td>£1,323.50</td></tr></table>`),
  'app.revolut.com/home': P(`<div id=root></div><script>setTimeout(()=>{root.innerHTML=\`<h2>Revolut current account</h2><div><span>Total balance</span><div><span>£</span><span>84</span><span>.25</span></div></div>
    <section><div><span>Today</span></div><div role=button class=r><div>Greggs</div><div>12:01</div><div>-£3.50</div></div><div role=button class=r><div>Pending Shop</div><div>Pending</div><div>-£9.99</div></div></section>
    <section><div><span>${d(2).short}</span></div><div role=button class=r><div>From J Smith</div><div>09:14</div><div>+£50.00</div></div><div role=button class=r><div>Costa Coffee</div><div>08:30</div><div>-£4.10</div></div><div role=button class=r><div>Costa Coffee</div><div>15:30</div><div>-£4.10</div></div></section>\`},400)</script>`),
  'onlinebanking.nationwide.co.uk/accounts': P(`<main><div class=a><h2>FlexOne</h2><span>07-01-16 11112222</span><div>Balance: £312.09</div><div>Available: £312.09</div></div><div class=a><h2>Flex Regular Saver</h2><span>07-01-16 33334444</span><div>Balance: £800.00</div></div></main>`),
  'www.nsandi.com/bonds': P(`<div><h2>Premium Bonds</h2><p>Total holding</p><p>£1,025.00</p></div>`),
};
// Same structure as the real Nationwide transactions page. `plain` renames the classes, so the general reader has to cope alone.
const long = (n) => { const t = new Date(Date.now() - n * 864e5); return `${t.toLocaleDateString('en-GB', { weekday: 'long' })}, ${t.toLocaleDateString('en-GB', { month: 'long' })} ${t.getDate()}`; };
const card = ([type, title, ref, amt]) => { const dir = amt[0] === '+' ? 'incoming' : 'outgoing'; return `<li class="transaction-row-card-group__group-item"><a class="transaction-row-card"><span><div class="transaction-row-card__container"><div class="transaction-row-card__icon"><div class="transaction-row-icon__container transaction-row-icon__container--${dir}"><span class="transaction-row-icon__accessibility-icon sr">${type}</span></div></div><div class="transaction-row-card__content"><div class="transaction-row-card__content-container"><small class="transaction-row-card__title">${title}</small>${ref ? `<div class="transaction-row-card__reference">${ref}<span class="transaction-row-card__accessibility-payment-reference sr"> reference</span></div>` : ''}</div></div><div class="transaction-row-card__amount"><small class="transaction-row-card__amount-value transaction-row-card__amount-value--${dir}"><span class="transaction-row-card__accessibility-amount sr">Transaction amount: </span>${amt}</small></div></div></span></a></li>`; };
const NW = [
  [2, long(2), '£1,312.09', [['Money in', 'J SMITH', 'SAVINGS', '+£150.00']]],
  [1, 'Yesterday', '£1,162.09', [['Money in', 'MRS ALICE JANE SMITHERS', 'XMAS GIFT MONEY', '+£20.00']]],
  [4, long(4), '£1,142.09', [['Internal account bank transfer', '123456 87654321', '', '-£100.00'], ['Money in', 'J SMITH', 'SAVINGS', '+£100.00'], ['Contactless payment', 'TESCO', '', '-£12.30']]],
  [5, long(5), '£954.39', [['Contactless payment', 'COSTA COFFEE', '', '-£3.95'], ['Contactless payment', 'COSTA COFFEE', '', '-£3.95'], ['Direct Debit / Standing order', 'THE GYM', '', '-£24.99'], ['Money in', 'REFUND AMAZON-STORE', '', '+£15.00']]],
  [20, long(20), '£800.00', [['Internal account bank transfer', 'FLEX REGULAR SAVER', '', '-£200.00'], ['Money in', 'AB123456C ACME PAY', '12AB345678C12345', '+£300.00']]],
];
const nationwide = P(`<style>.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}</style><header><nav><a>Your accounts</a></nav></header><main><div class="account-summary-wrapper"><h1 class="account-summary-wrapper__heading">FlexOne</h1><div class="account-summary-info__summary"><dl><div><dt><p>Sort code</p></dt><dd><span class="sr">070116</span><strong>07-01-16</strong></dd></div><div class="account-summary-info__account-number"><dt><p>Account number</p></dt><dd class="account-summary-info__account-number-data"><strong>11112222</strong></dd></div></dl><div class="account-summary-info__available-balance"><span class="sr">Available balance</span><p>£1,312<span class="account-summary-info__balance-pence">.09</span></p><div>Available balance</div></div></div><div class="account-summary-wrapper__overdraft-message"><p><span>You do not have an overdraft arranged.</span></p></div></div><div class="transactions-list-wrapper"><h2>Transactions</h2><output class="sr">11 transactions from 27 November to today</output><strong>11 transactions from 27 November to today</strong><ul class="transaction-row-card-group__list">${NW.map(([, day, bal, items]) => `<li class="transaction-row-card-group__list-group"><h3 class="transaction-row-title__container"><div class="transaction-row-title__date">${day}<span class="transaction-row-title__sr-only sr">${day === 'Yesterday' ? "'s " : ''}available balance</span></div><div class="transaction-row-title__balance">${bal}</div></h3><ul class="transaction-row-card-group__group-list">${items.map(card).join('')}</ul></li>`).join('')}</ul><button>View more</button></div></main>`);
pages['onlinebanking.nationwide.co.uk/tx'] = nationwide;
pages['www.natwest.com/tx'] = nationwide.replace(/(account-summary|transaction-row|transactions-list)[\w-]*/g, 'zz').replace('11112222', '55556666').replace('FlexOne', 'Select account');

// Same structure as the real Bank of Scotland account page, with made-up details. `drawn` is what the bank's script adds.
const bos = (drawn, table = '', app = true) => P(`<header><p>Getting a refund if you are scammed. From 7 October 2024</p></header><div class="des-m-sat-xx-account-tile"><div class="section"><dl><dt>Account Name</dt><dd class="account-name">Under 19's Bank Account</dd><dt>Sort code</dt><dd aria-label="12 34 56">80-11-22</dd><dt>Account Number</dt><dd class="account-number" aria-label="1 2 3 4 5 6 7 8">13572468</dd></dl><p class="balance"><span>£ 250.00</span> Balance after pending</p></div></div>
  <div class="statements-wrap"><h1>Statement</h1><div class="statements-wrap cwa-hide"><table id="statement-table"><caption>Statement for Under 19's Bank Account 801122 13572468</caption><thead><tr><th>Date</th><th>Description</th><th>Type <a>?</a><div style="display:none">DEB Debit Card</div></th><th><strong>In</strong> (&pound;)</th><th><strong>Out</strong> (&pound;)</th><th><strong>Balance</strong> (&pound;)</th></tr></thead><tbody class="pending-transactions-container"><tr class="pending-transactions"><td colspan=6><a>View Pending Transactions</a></td></tr><tr><td>${d(0).long}</td><td>NOT YET TAKEN</td><td>DEB</td><td></td><td>9.99</td><td></td></tr></tbody><tbody class="transaction-details">${table}</tbody></table></div>
  <script type="text/cwa-component">{"accountNo":"13572468","sortcode":"801122","transactions":{},"wentrendsValue":{"accountName":"Under 19's Bank Account"}}</script>${app ? '<div id="cwa"></div>' : ''}</div><aside><p>What if I have a balance of more than £5 and would like to close my savings account online?</p></aside>${drawn ? `<script>setTimeout(()=>{cwa.innerHTML=\`${drawn}\`},300)</script>` : ''}`);
const bosRows = `<tr><td>${d(3).long}</td><td>TESCO STORES 3321</td><td>DEB</td><td></td><td>12.30</td><td>250.00</td></tr><tr><td>${d(4).long}</td><td>J SMITH</td><td>FPI</td><td>1,100.00</td><td></td><td>262.30</td></tr>`;
pages['secure.bankofscotland.co.uk/empty'] = bos('<div><span>Account balance:</span> <span>£250.00</span></div><p>No transactions</p>');
pages['secure.bankofscotland.co.uk/table'] = bos('', bosRows, false);
// The statement as the bank's own script draws it.
const bosDrawn = [[3, 'J SMITH', 'FPO', '', '150.00', '250.00'], [3, 'SAVINGS POT', 'FPI', '40.00', '', '400.00'], [4, 'APPLE PAY *GREGGS EDI', 'DEB', '', '3.50', '360.00'], [4, 'APPLE PAY *GREGGS EDI', 'DEB', '', '3.50', '363.50'], [9, 'INTEREST (GROSS)', '', '0.05', '', '367.00'], [15, 'MRS A SMITHERS', 'FPI', '1,240.50', '', '366.95']];
const bosDate = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
pages['secure.bankofscotland.co.uk/drawn'] = bos(`<h2>All transactions</h2><ul><li role=button><button>Dec</button></li><li role=button><button>Nov</button></li></ul><div role=region class="table-container clearfix"><div>Transactions list December 2026.</div><table><thead role=rowgroup><tr><th></th></tr><tr><td colspan=6><div><span>December</span><span> (so far)</span></div></td></tr><tr><td colspan=6><div><b>In</b><b><span><span>+</span><span></span><span>£1,407.00</span></span></b></div><div><b>Out</b><b><span><span>-</span><span></span><span>£1,157.00</span></span></b></div></td></tr>
  <tr class=pendingTransDataRow><td colspan=6><button>Hide Pending Transactions</button><div class=pendingTransactions><table><tbody><tr class=clickableLine><td>${bosDate(0)}</td><td>NOT YET TAKEN</td><td>9.99</td></tr></tbody></table></div></td></tr><tr><th></th></tr>
  <tr><th></th><th>Description</th><th><span>Type</span><span class=cwa-tooltip><a>?</a></span></th><th>In (£)</th><th>Out (£)</th><th>Balance (£)</th></tr></thead><tbody class=cwa-tbody>${bosDrawn.map(([n, desc, type, i, o, b]) => `<tr class=clickableLine><td><div><div class=merchant-custom-logo>JS</div></div></td><td><div>${bosDate(n)}</div><div>${desc}</div></td><td><span>${type}</span></td><td>${i}</td><td>${o}</td><td><strong role=presentation><span>${b}</span><span><span></span><span style="position:absolute;clip:rect(0 0 0 0)"> balance, click enter to see more about the transaction</span></span></strong></td></tr><tr><td colspan=6><div></div></td></tr>`).join('')}</tbody></table><p class=transactions__msg>You have no more transactions to display.</p></div>`);
// Santander's real "My accounts" structure, with made-up details.
const sanLi = (name, number, amount, avail) => `<li><div class=info><span class=name><a>${name}</a></span><span class=number>${number}</span></div><div class=balance><span class=amount>${amount}</span><span class=extrainfo>Available balance: ${avail}</span></div><div class=actions><form><label><span class=hideme>${name}</span><select><option>Quick transfer £1.00</option></select></label><span class=button><input type=submit value=Go></span></form></div></li>`;
pages['retail.santander.co.uk/real'] = P(`<div><span class=successful>Last successful log on: <strong>26/12/2026 10:11</strong></span></div><div class=toolboxes><div class=toolbox><h3>Quick transfer</h3><div class="toolboxbody autotab">£<input>.<input></div></div></div><div class=myaccounts><h1>My accounts</h1><div class="pendingMessages unread"><a>Unread messages (3)</a></div><h2>Banking & savings</h2><ul class=accountlist>${sanLi('REGULAR SAVER', 'SAVING X10203040 GBP', '£600.00', '£600.00')}${sanLi('123 LITE CURRENT ACCOUNT', '09-01-28 50607080', '-£7.25', '£492.75')}</ul><h2>Credit cards</h2><ul class=accountlist><li><a>Apply for a card, limits up to £5,000.00</a></li></ul></div><div class=toolbox><ul><li class=savings><a>Savings</a></li><li class=isas><a>ISAs</a></li></ul></div>`);
// One Santander account's transactions. The page never gives its own number, only the saver's inside a description.
const sanTx = (name, bal, rows) => P(`<div><h3>Quick transfer</h3>£<input>.<input></div><h1>View transactions</h1><div class=ccontext><div class=selector><div class=box><label>Account:</label><form><select><option>REGULAR SAVER</option><option>123 LITE CURRENT ACCOUNT</option></select></form><div><ul><li>${name} <strong>Product name:</strong></li><li></li><li>01/02/2024 <strong>Account opening date:</strong></li></ul></div></div></div><div class=details><div class=box><div class=transationList>Summary of your account:<ul><li class=current>Current balance: <span class=number>${bal}</span></li><li>Available balance: <span class=number>£500.00</span></li><li>Interest rate: <span class=number>1.00 %</span></li></ul></div></div></div></div><h2 class=caption>Transactions</h2><table class=data><thead class=sortable><tr><th class=date>Date</th><th>Description</th><th class=currency>Money in</th><th class=currency>Money out</th><th class=currency>Balance</th></tr></thead><tbody>${rows.map(([n, desc, i, o, b]) => `<tr><td class=date>${d(n).slash}</td><td>${desc}</td><td class=currency>${i && `<span>${i}</span>`}</td><td class=currency>${o && `<span>${o}</span>`}</td><td class=currency><span>${b}</span></td></tr>`).join('')}</tbody></table><div class=pagination><ul><li><span>1-25 results</span></li></ul></div>`);
pages['retail.santander.co.uk/real-current'] = sanTx('123 LITE CURRENT ACCOUNT', '-£7.25', [[1, 'REGULAR TRANSFER PAYMENT TO ACCOUNT SAVING X10203040, MANDATE NO 1', '', '£200.00', '-£7.25'], [2, 'FASTER PAYMENTS RECEIPT REF.SAVINGS FROM J SMITH', '£150.00', '', '£192.75'], [5, 'INTEREST PAID AFTER TAX 0.00 DEDUCTED', '£0.05', '', '£42.75']]);
pages['retail.santander.co.uk/real-saver'] = sanTx('REGULAR SAVER', '£600.00', [[1, 'TRANSFER FROM 123 LITE', '£200.00', '', '£600.00']]);
// NS&I's real accounts page structure, with made-up details. The second has only the banner and an ordinary list of accounts.
const nsHero = `<div class="hero hero--static"><div><div><p>Welcome back</p><p><strong class="value customer-name">Mr Smith</strong></p></div><div><p>Total invested</p><p><strong class=value>£1,525.50</strong></p></div><div><p>Last log-in Saturday ${d(1).short} ${new Date().getFullYear()} at 10:11</p><p>Your NS&amp;I number <strong>11 222 333 444</strong></p></div></div></div>`;
const nsTile = (name, items) => `<div class="column-6-12 account-tile"><h3 class=hero-product-name><strong>${name}</strong></h3><ul class="list list--account-summary">${items.map(([k, v]) => `<li><span class=li-heading>${k}</span> <strong class=value>${v}<span></span></strong></li>`).join('')}</ul><ul class="list list--account-actions"><li><a>Pay money in</a></li></ul></div>`;
const nsPromo = '<section class="promotion"><h2>A greener home</h2><p>Green savings bonds, you can start from just £100</p></section><div class="slider--products"><h4>Direct Saver</h4><p>Easy access savings from £1</p></div>';
pages['www.nsandi.com/real'] = P(`${nsHero}<section><h2>Your accounts</h2>${nsTile('Direct ISA', [['Balance', '£1,025.50'], ['Interest rate', '3.50%<span> AER</span>'], ['Account number', '123454321']])}${nsTile('Premium Bonds', [['Balance', '£500'], ['Account number', '987656789'], ['Next results due', '5 January']])}</section>${nsPromo}`);
// One NS&I account's own page, same structure as the real one, with made-up details. Its table is drawn twice, and only a colour says money came in.
const nsField = (k, v) => `<div class="field field--content"><label>${k}<div role=tooltip class="tooltip"><i class=icon></i></div></label><div class="field-control">${v}</div></div>`;
const nsHeads = (w) => `<thead><tr>${['Date', 'Description', 'Amount', 'Balance'].map((h) => `<th class="nowrap sorting_disabled">${w ? `<div class="dataTables_sizing" style="height:0;overflow:hidden">${h}</div>` : h}</th>`).join('')}</tr></thead>`;
pages['www.nsandi.com/details'] = P(`<div class="hero hero--static"><div class="hero-product-name"><strong>Direct ISA</strong></div><div class="hero-content"><div><p>As of today's balance</p><p><span class=value>£1,030.75</span></p></div><div><p>Account number</p><p><span class="value-small">123454321</span></p></div></div></div><div class=main><form><section class="section--summary"><article><h2>Account details</h2>${nsField('Account', 'Direct ISA')}${nsField('Interest rate', '3.50% tax-free/AER')}${nsField('Balance', '1,030.75')}${nsField('Available', '1,030.75')}</article></section><ul class=accordian><li><h3><a>Transaction history</a></h3><div class="dataTables_wrapper"><div class="dataTables_scrollHead"><table role=grid class=result>${nsHeads()}</table></div><div class="dataTables_scrollBody"><table role=grid class=result>${nsHeads(true)}<tbody>${[[3, 'Withdrawal', 'negative', '20.00', '1,030.75'], [9, 'Interest', 'positive', '25.25', '1,050.75'], [40, 'Transfer in: previous year deposits', 'positive', '1,025.50', '1,025.50']].map(([n, t, c, a, b]) => `<tr role=row class=odd><td class=nowrap>${d(n).slash}</td><td class="column-description">${t}</td><td class=nowrap><span class="value-${c}">£${a}</span></td><td class=nowrap>£${b}</td></tr>`).join('')}</tbody></table></div></div></li></ul></form></div><section class="promotion"><h2>A greener home</h2><p>Start from just £100</p></section>`);
pages['www.co-operativebank.co.uk/greeting'] = P(`${nsHero}<ul><li><p>Everyday Extra</p><p>08-92-99 24682468</p><p>Balance £12.00</p></li><li><p>Smart Saver</p><p>08-92-99 13571357</p><p>Balance £34.00</p></li></ul>`);
// An unknown page where the amount's label is the closest wording to it.
pages['www.co-operativebank.co.uk/home'] = P(`<main><section><h2>Current Account Plus</h2><div><div><span>Account balance:</span><span>£77.00</span></div></div></section></main>`);

// Standing order pages in a few likely layouts: a table, a list, cards with labels, and pages that must not be read as one.
const ahead = (n) => { const t = new Date(Date.now() + n * 864e5); return { slash: t.toLocaleDateString('en-GB'), short: t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), long: t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), iso: [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((x) => String(x).padStart(2, '0')).join('-') }; };
pages['www.natwest.com/so'] = P(`<h1>Manage standing orders</h1><p>Account 55-66-77 11119999</p><table><tr><th>Payee</th><th>Reference</th><th>Frequency</th><th>Next payment</th><th>Amount</th></tr>
  <tr><td>J SMITH</td><td>SAVINGS</td><td>Monthly</td><td>${ahead(9).slash}</td><td>£200.00</td></tr><tr><td>A LANDLORD &lt;img src=x&gt;</td><td>FLAT 2</td><td>Every 4 weeks</td><td>${ahead(12).slash}</td><td>£1,150.00</td></tr><tr><td>OLD CLUB</td><td></td><td>Monthly</td><td>Cancelled</td><td>£5.00</td></tr></table>
  <h2>Direct Debits</h2><table><tr><th>Payee</th><th>Reference</th><th>Frequency</th><th>Next payment</th><th>Amount</th></tr><tr><td>POWER CO</td><td>1</td><td>Monthly</td><td>${ahead(3).slash}</td><td>£60.00</td></tr></table>`);
pages['www.co-operativebank.co.uk/so'] = P(`<main><h1>Payments</h1><section><h2>Future-dated payments</h2><ul><li><p>One Off Ltd</p><p>${ahead(4).short}</p><p>£75.00</p></li><li><p>Other Ltd</p><p>${ahead(5).short}</p><p>£76.00</p></li></ul></section><section><h2>Standing orders</h2><ul>
  <li><p>Holiday fund</p><p>12-34-56 24681012</p><p>£50.00 every month</p><p>Next payment ${ahead(20).short}</p><button>Edit</button></li><li><p>Pocket money</p><p>£5.00 weekly</p><p>Next payment ${ahead(2).short}</p><button>Edit</button></li></ul></section></main>`);
pages['secure.bankofscotland.co.uk/so'] = P(`<main><h1>Standing orders</h1><div class=card><dl><dt>Paid to</dt><dd>Monthly Saver</dd><dt>Amount</dt><dd>£250.00</dd><dt>Frequency</dt><dd>Monthly</dd><dt>First payment</dt><dd>1 June 2025</dd><dt>Next payment date</dt><dd>${ahead(15).long}</dd><dt>Final payment</dt><dd>Until further notice</dd></dl><button>Amend</button><button>Cancel</button></div></main>`);
pages['www.natwest.com/dd'] = P(`<h1>Direct Debits</h1><table><tr><th>Date</th><th>Description</th><th>Amount</th></tr><tr><td>${ahead(3).slash}</td><td>POWER CO</td><td>£60.00</td></tr></table><p>Standing orders are on another page</p>`);

(async () => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', tmp + '/k', '-out', tmp + '/c', '-days', '2', '-subj', '/CN=x'], { stdio: 'ignore' });
  const srv = https.createServer({ key: fs.readFileSync(tmp + '/k'), cert: fs.readFileSync(tmp + '/c') }, (q, r) => { const b = pages[q.headers.host.split(':')[0] + q.url]; r.writeHead(b ? 200 : 404, { 'content-type': 'text/html' }); r.end(b || ''); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--window-size=1100,900', '--ignore-certificate-errors', `--user-data-dir=${tmp}/p`, `--host-resolver-rules=MAP * 127.0.0.1:${srv.address().port}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const stop = () => { chrome.kill(); srv.close(); srv.closeAllConnections(); setTimeout(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }), 800); };
  let id = 0, buf = ''; const wait = new Map(), errors = [];
  chrome.stdio[4].on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\0')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w[1](new Error(JSON.stringify(m.error))) : w[0](m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); } });
  const send = (method, params = {}, sessionId) => new Promise((a, b) => { wait.set(++id, [a, b]); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const { id: ext } = await send('Extensions.loadUnpacked', { path: EXT });
    const open = async (url, newWindow = false) => { const { targetId } = await send('Target.createTarget', { url, newWindow }); const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }); await send('Runtime.enable', {}, sessionId); await send('Page.enable', {}, sessionId); return sessionId; };
    const ev = async (s, expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const dash = await open(`chrome-extension://${ext}/dashboard.html`); await sleep(600);
    const state = () => ev(dash, `chrome.storage.local.get('state').then(x=>x.state||BGOps.empty())`);
    // Opens pages side by side and waits until every bank tab so far has been read, or is a login page.
    let tabs = 0;
    const finished = () => ev(dash, `chrome.tabs.query({}).then(ts=>Promise.all(ts.map(t=>chrome.tabs.sendMessage(t.id,{type:'status'},{frameId:0}).then(r=>r.state,()=>null)))).then(x=>x.filter(s=>s==='read'||s==='login').length)`);
    const visit = async (...urls) => {
      tabs += urls.length;
      await Promise.all(urls.map((u) => open('https://' + u, true)));
      for (let i = 0; (await finished()) < tabs; i++) { if (i > 100) throw new Error('pages not read: ' + urls); await sleep(100); }
      await sleep(400); return state();
    };
    const shot = async (name) => { if (process.argv[2]) { const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, dash); fs.writeFileSync(path.join(process.argv[2], name + '.png'), Buffer.from(data, 'base64')); } };
    let s = await visit('retail.santander.co.uk/login');
    assert.equal(Object.keys(s.pending).length, 0, 'login page must not be read');
    s = await visit('retail.santander.co.uk/home');
    const show = (s) => Object.values(s.pending).map((p) => [p.bank, p.name, p.last4, p.balance, p.kind, p.rows.map((r) => [r.amount, r.desc])]);
    console.log('santander home', JSON.stringify(show(s)));
    s = await visit('retail.santander.co.uk/tx', 'app.revolut.com/home', 'onlinebanking.nationwide.co.uk/accounts', 'www.nsandi.com/bonds');
    console.log(show(s).map((x) => JSON.stringify(x)).join('\n'));
    await send('Target.activateTarget', { targetId: (await send('Target.getTargets')).targetInfos.find((t) => t.url.includes('dashboard')).targetId });
    await shot('review');
    const got = Object.fromEntries(show(s).map((p) => [p[1], p]));
    assert.equal(show(s).length, 6);
    const has = (n, last4, bal, kind, rows) => { const p = got[n]; assert.ok(p, n); assert.deepEqual([p[2], p[3], p[4], p[5].map((r) => r[0])], [last4, bal, kind, rows], n); };
    has('Everyday Current Account', '5678', 125040, 'everyday', [-2310, -5000, 90000]);
    has('Santander Savers', '4321', 300000, 'savings', []);
    has('Revolut current account', null, 8425, 'everyday', [-350, 5000, -410, -410]);
    has('FlexOne', '2222', 31209, 'everyday', []); has('Flex Regular Saver', '4444', 80000, 'regular', []); has('Premium Bonds', null, 102500, 'bonds', []);
    // The Nationwide transactions page: one account, every transaction, no strays. Then the same page without the known class names.
    const iso = (n) => { const t = new Date(Date.now() - n * 864e5); return [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); };
    const want = NW.flatMap(([n, , , items]) => items.map((i) => iso(n) + ' ' + Math.round(+i[3].replace('£', '') * 100)));
    const before = Object.keys(s.pending).length;
    s = await visit('onlinebanking.nationwide.co.uk/tx');
    let p = s.pending['Nationwide|2222'];
    console.log('nationwide tx', p.rows.map((r) => `${r.date} ${r.amount} ${r.desc}`).join(' | '));
    assert.equal(Object.keys(s.pending).length, before, 'no made-up accounts');
    assert.deepEqual([p.name, p.balance, p.rows.map((r) => r.date + ' ' + r.amount)], ['FlexOne', 131209, want]);
    s = await visit('www.natwest.com/tx'); p = s.pending['NatWest|6666'];
    console.log('same layout, general reader', Object.keys(s.pending).filter((k) => k.startsWith('NatWest')), p?.name, p?.balance, p?.rows.map((r) => `${r.date} ${r.amount} ${r.desc}`).join(' | '));
    assert.deepEqual([Object.keys(s.pending).length, p.name, p.balance, p.rows.map((r) => r.date + ' ' + r.amount)], [before + 1, 'Select account', 131209, want]);
    await ev(dash, `op('dismiss',{key:'NatWest|6666'})`);
    s = await visit('retail.santander.co.uk/real');
    const san = Object.values(s.pending).filter((x) => /3040|7080/.test(x.key));
    assert.deepEqual(san.map((x) => [x.name, x.last4, x.balance, x.kind]), [['REGULAR SAVER', '3040', 60000, 'regular'], ['123 LITE CURRENT ACCOUNT', '7080', -725, 'everyday']]);
    assert.equal(Object.keys(s.pending).length, before + 2, 'only the two Santander accounts');
    s = await visit('retail.santander.co.uk/real-current', 'retail.santander.co.uk/real-saver');
    assert.equal(Object.keys(s.pending).length, before + 2, 'transactions join the two accounts already found');
    const rowsOf = (k) => { const x = s.pending['Santander|' + k]; return [x.name, x.balance, x.rows.map((r) => `${r.date} ${r.amount} ${r.desc}`)]; };
    console.log('santander', JSON.stringify([rowsOf('7080'), rowsOf('3040')]));
    assert.deepEqual(['7080', '3040'].map((k) => s.pending['Santander|' + k].rate), [1, 1], 'rate on the page');
    assert.deepEqual(rowsOf('7080').slice(0, 2), ['123 LITE CURRENT ACCOUNT', -725]);
    assert.deepEqual(s.pending['Santander|7080'].rows.map((r) => r.date + ' ' + r.amount), [iso(1) + ' -20000', iso(2) + ' 15000', iso(5) + ' 5']);
    assert.deepEqual(rowsOf('3040'), ['REGULAR SAVER', 60000, [iso(1) + ' 20000 TRANSFER FROM 123 LITE']]);
    for (const x of san) await ev(dash, `op('dismiss',{key:'${x.key}'})`);
    // NS&I: an ISA and Premium Bonds, never the total or the log-in date. Then the same banner at a bank with no reader.
    await ev(dash, `chrome.storage.local.get('state').then(({state})=>{state.pending['NS&I|next results due']={key:'NS&I|next results due',bank:'NS&I',name:'Next results due',last4:null,balance:10000,rows:[{date:'${iso(1)}',amount:-81782,desc:'Welcome back'}],kind:'bonds'};return chrome.storage.local.set({state})})`);
    s = await visit('www.nsandi.com/real', 'www.co-operativebank.co.uk/greeting');
    const ns = Object.values(s.pending).filter((x) => x.bank === 'NS&I');
    console.log('ns&i', JSON.stringify(ns.map((x) => [x.name, x.last4, x.balance, x.kind, x.rows.length])));
    assert.deepEqual(ns.filter((x) => x.last4).map((x) => [x.name, x.last4, x.balance, x.kind, x.rows.length]).sort(), [['Direct ISA', '4321', 102550, 'savings', 0], ['Premium Bonds', '6789', 50000, 'bonds', 0]]);
    assert.deepEqual(ns.map((x) => [x.name, x.rate]).sort(), [['Direct ISA', 3.5], ['Premium Bonds', null]]);
    assert.equal(ns.length, 2, 'the wrong NS&I card is cleared');
    const greet = Object.values(s.pending).filter((x) => /2468|1357/.test(x.key));
    assert.equal(greet.length, 2); assert.ok(Object.values(s.pending).every((x) => !x.rows.some((r) => /welcome|log-in/i.test(r.desc))));
    // Its own page joins the same card, and clears the "Account details" card the general reader used to make.
    await ev(dash, `chrome.storage.local.get('state').then(({state})=>{state.pending['NS&I|account details']={key:'NS&I|account details',bank:'NS&I',name:'Account details',last4:null,balance:null,rows:[{date:'${iso(40)}',amount:-102550,desc:'Transfer in: previous year deposits'}],kind:'bonds'};return chrome.storage.local.set({state})})`);
    s = await visit('www.nsandi.com/details');
    const isa = Object.values(s.pending).filter((x) => x.bank === 'NS&I' && x.name !== 'Premium Bonds');
    assert.deepEqual(isa.map((x) => [x.name, x.last4, x.balance, x.rate, x.kind, x.guessed]), [['Direct ISA', '4321', 103075, 3.5, 'savings', 0]]);
    assert.deepEqual(isa[0].rows.map((r) => [r.date, r.amount, r.desc]).sort(), [[iso(40), 102550, 'Transfer in: previous year deposits'], [iso(9), 2525, 'Interest'], [iso(3), -2000, 'Withdrawal']].sort());
    for (const x of [ns.find((x) => x.name === 'Direct ISA'), ...greet]) await ev(dash, `op('dismiss',{key:'${x.key}'})`);
    // Bank of Scotland: the right name and number, an earlier wrong guess cleared, then a page with payments on it.
    await ev(dash, `chrome.storage.local.get('state').then(({state})=>{state.pending['Bank of Scotland|account balance']={key:'Bank of Scotland|account balance',bank:'Bank of Scotland',name:'Account balance:',last4:null,balance:25000,rows:[],kind:'everyday'};return chrome.storage.local.set({state})})`);
    s = await visit('secure.bankofscotland.co.uk/empty', 'www.co-operativebank.co.uk/home');
    const bosKeys = () => Object.keys(s.pending).filter((k) => k.startsWith('Bank of Scotland'));
    assert.deepEqual(bosKeys(), ['Bank of Scotland|2468']); p = s.pending['Bank of Scotland|2468'];
    assert.deepEqual([p.name, p.balance, p.rows], ["Under 19's Bank Account", 25000, []]);
    const coop = Object.values(s.pending).find((x) => x.name === 'Current Account Plus');
    assert.equal(coop?.balance, 7700, 'a label is not a name');
    s = await visit('secure.bankofscotland.co.uk/table'); p = s.pending['Bank of Scotland|2468'];
    console.log('bank of scotland', p.rows.map((r) => `${r.date} ${r.amount} ${r.desc}`).join(' | '));
    assert.deepEqual([bosKeys().length, p.rows.map((r) => r.date + ' ' + r.amount)], [1, [iso(3) + ' -1230', iso(4) + ' 110000']]);
    await ev(dash, `op('dismiss',{key:'Bank of Scotland|2468'})`);
    const drawnWant = bosDrawn.map(([n, desc, , i, o]) => `${iso(n)} ${Math.round((i ? +i.replace(',', '') : -o) * 100)} ${desc}`);
    for (let again = 0; again < 2; again++) {
      s = await visit('secure.bankofscotland.co.uk/drawn'); p = s.pending['Bank of Scotland|2468'];
      assert.deepEqual([bosKeys().length, p.name, p.balance, p.rows.map((r) => `${r.date} ${r.amount} ${r.desc}`)], [1, "Under 19's Bank Account", 25000, drawnWant]);
    }
    console.log('bank of scotland drawn', drawnWant.join(' | '));
    for (const k of [p.key, coop.key]) await ev(dash, `op('dismiss',{key:${JSON.stringify(k)}})`);
    // Accept through the real buttons.
    for (let i = 0; i < 6; i++) { await ev(dash, `[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Looks right')).click()`); await sleep(250); }
    s = await state(); assert.equal(Object.keys(s.accounts).length, 6); assert.equal(s.tx.length, 7 + want.length);
    s = await visit('retail.santander.co.uk/tx', 'app.revolut.com/home', 'onlinebanking.nationwide.co.uk/tx');
    assert.equal(s.tx.length, 7 + want.length, 'second visit must not duplicate'); assert.equal(Object.keys(s.pending).length, 0);
    await send('Target.activateTarget', { targetId: (await send('Target.getTargets')).targetInfos.find((t) => t.url.includes('dashboard')).targetId });
    await ev(dash, `op('setSettings',{payday:15,buffer:5000,weekendsEarly:true}).then(()=>op('addBill',{name:'Rent',amount:39500,day:1})).then(()=>op('setBudget',{cat:'Groceries',amount:2000}))`);
    assert.equal(await ev(dash, `[...BG.markTransfers(S.tx, Object.values(S.accounts))].length`), 6, 'two between banks, four to or from savings');
    const notes = await ev(dash, `show('transactions'),[...document.querySelectorAll('td .muted.small')].map(e=>e.textContent)`);
    console.log('notes', JSON.stringify(notes));
    for (const n of ['Transfer to Revolut current account', 'Transfer from Everyday Current Account', 'Transfer to Santander Savers', 'Transfer to Flex Regular Saver']) assert.ok(notes.includes(n), n);
    // The graph has to come from the payments alone: every balance so far was read today.
    await ev(dash, `show('everything')`);
    assert.ok(await ev(dash, `document.querySelectorAll('.chart svg path').length`) > 0, 'graph from payments');
    assert.match(await ev(dash, `document.querySelector('#app').innerText`), /The dashed part is an estimate/);
    await shot('history');
    // Made-up older balances so the graph has something to draw.
    await ev(dash, `(async()=>{const {state}=await chrome.storage.local.get('state');const ids=Object.keys(state.accounts);[40,30,20,10].forEach((n,k)=>{state.snapshots[BG.addDays(BG.today(),-n)]=Object.fromEntries(ids.map(i=>[i,Math.round(state.accounts[i].balance*(.8+k*.05))]))});await chrome.storage.local.set({state})})()`);
    // Older made-up payments, then the saver form and a goal through the real buttons.
    await ev(dash, `(async()=>{const {state}=await chrome.storage.local.get('state');const by=n=>Object.values(state.accounts).find(a=>a.name===n).id;const m=(k,day)=>BGPlans.shiftMonth(BG.today().slice(0,7),-k)+'-'+day;let i=0;const add=(acc,date,amount,desc)=>state.tx.push({id:'old'+i++,acc,date,amount,desc});for(const k of [1,2,3]){add(by('FlexOne'),m(k,'07'),-20000,'FLEX REGULAR SAVER');add(by('FlexOne'),m(k,'12'),k===1?-1199:-999,'SPOTIFY');add(by('FlexOne'),m(k,'09'),65000,'ACME WAGES');add(by('FlexOne'),m(k,'14'),-4210,'TESCO')}add(by('FlexOne'),m(0,'12'),-1199,'SPOTIFY');await chrome.storage.local.set({state})})()`);
    await sleep(200);
    const submit = (find, values) => ev(dash, `(()=>{const f=${find};const v=${JSON.stringify(values)};for(const k in v){const e=f.elements[k];if(e.type==='checkbox')e.checked=v[k];else e.value=v[k]}f.requestSubmit()})()`);
    await ev(dash, `show('savings')`);
    assert.match(await ev(dash, `document.querySelector('#app').innerText`), /Rate not known yet/);
    await shot('savings-worked-out');
    assert.match(await ev(dash, `document.querySelector('#app').innerText`), /12 months from your first payment[^]*/);
    assert.match(await ev(dash, `document.querySelector('#app').innerText`), /Limit taken as £200\.00/);
    await submit(`[...document.querySelectorAll('.card')].find(c=>c.querySelector('h2')?.textContent.startsWith('Flex Regular Saver')).querySelector('form')`, { rate: '6.5', ends: iso(-100), limit: '200' });
    await sleep(300);
    await submit(`document.querySelector('.card form input[name=target]').form`, { name: 'Australia', target: '6000', by: iso(-200) });
    await sleep(200); assert.equal((await state()).goals.length, 0, 'a goal needs an account');
    await ev(dash, `(()=>{const f=document.querySelector('.card form input[name=target]').form;f.elements.name.value='Australia';f.elements.target.value='6000';f.elements.by.value='${iso(-200)}';[...f.querySelectorAll('label.check')].find(l=>l.textContent==='Santander Savers (Santander)').querySelector('input').checked=true;f.requestSubmit()})()`);
    await sleep(300);
    s = await state(); assert.equal(s.goals[0].target, 600000);
    const fr = Object.values(s.accounts).find((a) => a.name === 'Flex Regular Saver'); assert.deepEqual([fr.rate, fr.limit, fr.ends], [6.5, 20000, iso(-100)]);
    const words = await ev(dash, `document.querySelector('#app').innerText`);
    for (const w of [/Day \d+ of the month, next on/, /6\.5%, about £/, /£3,000\.00 to go\. Put away £/, /Next pay-ins\s+\w+ \d+ \w+\s+Flex Regular Saver\s+Nationwide/, /Flex Regular Saver\s+Nationwide\s+£800/, /Santander Savers\s+Santander\s+£3,000/]) assert.match(words, w);
    await ev(dash, `show('months')`);
    const mWords = await ev(dash, `document.querySelector('#app').innerText`);
    for (const w of [/came in and/, /SPOTIFY/, /£143\.88 a year/, /Up from £9\.99/]) assert.match(mWords, w);
    for (const t of ['spend', 'everything', 'savings', 'months', 'transactions', 'setup']) { await ev(dash, `show('${t}')`); await sleep(200); assert.ok((await ev(dash, `document.querySelector('#app').children.length`)) > 0); await shot(t); assert.equal(await ev(dash, `document.documentElement.scrollWidth<=innerWidth`), true, t + ' overflows'); }
    assert.equal(await ev(dash, `document.querySelectorAll('img').length`), 0);
    assert.equal(await ev(dash, `fetch('https://example.com').then(()=>'sent',()=>'blocked')`), 'blocked');
    // Standing orders: only the real ones, with nothing put down as a payment already made.
    const wasTx = (await state()).tx.length, wasAcc = Object.keys((await state()).accounts).length + Object.keys((await state()).pending).length;
    await open('https://www.natwest.com/dd', true); await sleep(1800);
    s = await visit('www.natwest.com/so', 'www.co-operativebank.co.uk/so', 'secure.bankofscotland.co.uk/so');
    const soWant = [['Bank of Scotland', 'Monthly Saver', 25000, 'month', ahead(15).iso, null], ['NatWest', 'A LANDLORD <img src=x>', 115000, '4weeks', ahead(12).iso, '9999'], ['NatWest', 'J SMITH', 20000, 'month', ahead(9).iso, '9999'], ['The Co-operative Bank', 'Holiday fund', 5000, 'month', ahead(20).iso, null], ['The Co-operative Bank', 'Pocket money', 500, 'week', ahead(2).iso, null]];
    console.log('standing orders', JSON.stringify(s.orders.map((o) => [o.bank, o.name, o.amount, o.every, o.next, o.from])));
    assert.deepEqual(s.orders.map((o) => [o.bank, o.name, o.amount, o.every, o.next, o.from]).sort((a, b) => ((a[0] + a[1]) < (b[0] + b[1]) ? -1 : 1)), soWant);
    assert.equal(s.tx.length, wasTx); assert.equal(Object.keys(s.accounts).length + Object.keys(s.pending).length, wasAcc);
    s = await visit('www.natwest.com/so'); assert.equal(s.orders.length, 5, 'reading again adds nothing');
    const lay = await ev(dash, `chrome.tabs.query({}).then(async t=>{for(const x of t){try{const r=await chrome.tabs.sendMessage(x.id,{type:'layout'},{frameId:0});if(r?.text.startsWith('Santander')&&r.text.includes('<table'))return r.text}catch{}}})`);
    assert.ok(lay && !/TESCO|1234|1,250|WAGES/i.test(lay), 'layout must hide details');
    assert.deepEqual(errors, []);
    // Notifications: none until switched on, each shown once, no amounts, and none for the kinds left off.
    const sent = () => ev(dash, `new Promise(r=>chrome.notifications.getAll(x=>r(Object.keys(x))))`), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await ev(dash, `chrome.storage.local.get('state').then(({state})=>{delete state.backupAt;delete state.told;for(const a of Object.values(state.accounts))a.balanceAt=BG.addDays(BG.today(),-9);return chrome.storage.local.set({state})})`);
    assert.equal(await ev(dash, `chrome.alarms.get('look').then(a=>a.periodInMinutes)`), 60); assert.deepEqual(await sent(), []);
    await ev(dash, `op('setAlerts',{kind:'backup',on:true})`); await wait(700);
    const told = () => ev(dash, `chrome.storage.local.get('state').then(({state})=>Object.keys(state.told||{}))`);
    assert.deepEqual((await told()).map((x) => x.split('|')[0]), ['backup']); assert.deepEqual((await sent()).map((x) => x.split('|')[0]), ['backup'], 'Chrome really has it');
    await ev(dash, `new Promise(r=>chrome.notifications.getAll(x=>Promise.all(Object.keys(x).map(k=>chrome.notifications.clear(k))).then(()=>r())))`);
    await ev(dash, `op('setAlerts',{kind:'backup',on:true})`); await wait(500); assert.deepEqual(await sent(), [], 'shown once'); assert.equal((await told()).length, 1);
    await ev(dash, `op('setAlerts',{kind:'stale',on:true})`); await wait(700); const old = (await told()).filter((x) => x.startsWith('stale|')); assert.equal(old.length, 3, 'one for each bank, three at a time'); assert.equal(new Set(old.map((x) => x.split('|')[1])).size, 3);
    // The Checks screen's own: one of each, and only the one that's on is sent.
    await ev(dash, `chrome.storage.local.get('state').then(({state:s})=>{const T=BG.today(),D=(n)=>BG.addDays(T,n),acc=Object.values(s.accounts).find(a=>a.kind==='everyday').id,add=(id,n,amount,desc)=>s.tx.push({id,acc,date:D(-n),amount,desc});add('k1',3,-1850,'NOODLE HOUSE');add('k2',3,-1850,'NOODLE HOUSE');add('k3',20,-4500,'SHOE SHOP');add('k4',2,-999,'STREAMBOX');s.refunds=[{id:'r',tx:'k3',amount:4500,by:D(-1)}];s.trials=[{id:'f',name:'Newsly',ends:D(1),amount:399}];s.yearly=[{id:'y',name:'Domain',amount:1200,date:D(5),key:null}];s.cancelled={[BG.merchant('STREAMBOX')]:{name:'STREAMBOX',amount:999,on:D(-10)}};s.alerts={};s.told={};return chrome.storage.local.set({state:s})})`);
    await wait(300); assert.deepEqual(await told(), [], 'none when off');
    for (const kind of ['odd', 'refund', 'trial', 'cancelled', 'yearly']) {
      await ev(dash, `op('setAlerts',{kind:'${kind}',on:true})`); await wait(400); const mine = (await told()).filter((x) => x.startsWith(kind + '|')); assert.equal(mine.length, kind === 'odd' ? 3 : 1, kind); assert.ok((await sent()).includes(mine[0]), kind);
      await ev(dash, `op('setAlerts',{kind:'${kind}',on:false})`); await wait(150);
    }
    // Two of the odd ones are the coffees bought twice further up.
    assert.equal((await told()).length, 7);
    // Monday's two, on a pretend Monday in the background script. Each comes up by itself, once, on the hourly look.
    const worker = (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/background.js')), bg = (await send('Target.attachToTarget', { targetId: worker.targetId, flatten: true })).sessionId;
    const mon = await ev(bg, `(()=>{let d=BG.today();while(new Date(d+'T00:00:00Z').getUTCDay()!==1)d=BG.addDays(d,1);const at=new Date(d+'T12:00:00').getTime(),R=Date;globalThis.Date=class extends R{constructor(...a){super(...(a.length?a:[at]))}static now(){return at}};return BG.today()})()`);
    await ev(dash, `chrome.storage.local.get('state').then(({state:s})=>{const A=Object.values(s.accounts),acc=A.find(a=>a.kind==='everyday').id,D=(n)=>BG.addDays('${mon}',n);s.tx.push({id:'m1',acc,date:D(-3),amount:-1234,desc:'CORNER CAFE'},{id:'m0',acc,date:D(-12),amount:-500,desc:'CORNER CAFE'});for(const a of A)a.balanceAt=D(0);s.roundup={steps:[{from:D(-7),to:100}],moved:{}};s.alerts={week:true,roundup:true};s.told={};return chrome.storage.local.set({state:s})})`);
    await ev(bg, 'check()'); await wait(300); assert.deepEqual((await told()).sort(), [`roundup|${await ev(dash, `BG.addDays('${mon}',-7)`)}`, `week|${await ev(dash, `BG.addDays('${mon}',-7)`)}`]); assert.ok((await sent()).some((x) => x.startsWith('week|')) && (await sent()).some((x) => x.startsWith('roundup|')));
    await ev(bg, 'check()'); await wait(200); assert.equal((await told()).length, 2, 'once each');
    // Undo: takes back the last change and puts it again, refuses an old one, and nothing survives starting again.
    const ask = (op, args) => ev(dash, `chrome.runtime.sendMessage({type:'op',op:'${op}',args:${JSON.stringify(args)}})`), budgets = async () => ev(dash, `chrome.storage.local.get('state').then(x=>x.state.budgets)`), was = await budgets();
    const one = await ask('setBudget', { cat: 'Fun', amount: 777 }); assert.ok(one.undo); const same = await ask('setBudget', { cat: 'Fun', amount: 777 }); assert.equal(same.undo, undefined, 'nothing changed');
    await ask('setBudget', { cat: 'Gifts', amount: 888 }); assert.match((await ask('undo', { id: one.undo })).error, /something else since/); assert.equal((await ask('undo', {})).result.what, 'the budget change'); assert.equal((await budgets()).Gifts, was.Gifts); assert.equal((await budgets()).Fun, 777);
    await ask('undo', { redo: true }); assert.equal((await budgets()).Gifts, 888); await ask('undo', {}); await ask('undo', {}); assert.deepEqual(await budgets(), was);
    // A receipt's photo stays while Undo could bring it back, and is cleared once it can't.
    const kept = () => ev(dash, `chrome.storage.local.get(null).then(x=>Object.keys(x).filter(k=>k.startsWith('photo:')).length)`), slip = (await ask('saveReceipt', { name: 'Kettle', on: '2026-01-01', photo: true })).result.id; assert.equal((await ask('photo', { id: slip, data: 'data:image/png;base64,iVBORw0KGgo=' })).ok, true); assert.match((await ask('photo', { id: slip })).result, /^data:image\/png/); assert.match((await ask('photo', { id: 'nope', data: 'data:image/png;base64,AAAA' })).error, /gone/);
    await ask('removeReceipt', { id: slip }); await ev(bg, 'check()'); assert.equal(await kept(), 1, 'undo could still bring it back'); await ask('undo', {}); assert.match((await ask('photo', { id: slip })).result, /^data:image/); await ask('removeReceipt', { id: slip }); await ev(bg, `chrome.storage.session.remove('steps').then(check)`); assert.equal(await kept(), 0);
    // Pressing one about a bank goes to that bank's own login page, and any other to BankGlance.
    const went = async (id) => { const was = new Set((await send('Target.getTargets')).targetInfos.map((t) => t.targetId)); await ev(bg, `openAlert('${id}')`); await wait(400); const t = (await send('Target.getTargets')).targetInfos.find((x) => x.type === 'page' && !was.has(x.targetId)); return t?.url || ''; };
    assert.match(await went('stale|Santander|2026-01-01'), /^https:\/\/retail\.santander\.co\.uk\//); assert.doesNotMatch(await went('stale|constructor|2026-01-01'), /santander/); assert.match(await went('week|2026-01-01'), /dashboard\.html|#week/);
    // Going round the banks: it moves on only when every balance at one has been read and it's gone quiet.
    const later = await ev(bg, 'BG.today()'); await ev(dash, `chrome.storage.local.get('state').then(({state:s})=>{for(const a of Object.values(s.accounts))a.balanceAt=BG.addDays('${later}',a.bank==='Santander'?-9:a.bank==='Revolut'?-8:0);delete s.stale;return chrome.storage.local.set({state:s})})`);
    const tabsAt = async (re) => (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page' && re.test(t.url)).length, quiet = () => ev(bg, `round().then(r=>setRound({...r,quiet:r.quiet&&Date.now()-20000})).then(moveOn)`), logins = await tabsAt(/logon\/access/);
    let r = (await ask('refresh', { act: 'start' })).result; assert.deepEqual([r.list, r.at, r.got], [['Santander', 'Revolut'], 0, 0]); await wait(300); assert.equal(await tabsAt(/logon\/access/), logins + 1, 'opens the login page'); await quiet(); assert.equal((await ask('round')).result.at, 0, 'nothing read yet');
    const needed = await ev(dash, `chrome.storage.local.get('state').then(({state:s})=>BGOps&&Object.values(s.accounts).filter(a=>a.bank==='Santander').map(a=>({name:a.seenAs||a.name,last4:a.last4,balance:100,rows:[]})))`), read = (tiles) => ev(bg, `noteRead('Santander',{tiles:${JSON.stringify(tiles)}})`);
    assert.ok(needed.length > 1); await read(needed.slice(0, 1)); await quiet(); r = (await ask('round')).result; assert.deepEqual([r.at, r.got, r.need], [0, 1, needed.length], 'one still to come'); await read(needed.slice(1)); await ev(bg, 'moveOn()'); assert.equal((await ask('round')).result.at, 0, 'waits for quiet'); await quiet(); r = (await ask('round')).result; assert.deepEqual([r.at, r.done], [1, ['Santander']]);
    r = (await ask('refresh', { act: 'skip' })).result; assert.deepEqual([r.at, r.missed], [2, ['Revolut']]); await ask('refresh', { act: 'stop' }); assert.equal((await ask('round')).result, null);
    await ask('setPin', { pin: '4821', mins: 5 }); await ask('lock', {}); assert.match((await ask('refresh', { act: 'start' })).error, /locked/); await ask('unlock', { pin: '4821' });
    console.log('PASS');
  } catch (e) { console.error('FAIL', e.message, errors); process.exitCode = 1; } finally { stop(); }
})();
