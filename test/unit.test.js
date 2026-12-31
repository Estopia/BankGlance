// Reading dates, money and interest rates. The tests for the sums are in the website's repo, beside the sums.
const test = require('node:test'), assert = require('node:assert/strict');
const B = require('../extension/text.js');
const now = '2026-12-27';
test('dates', () => {
  for (const [t, d] of [['12 Dec 2026', '2026-12-12'], ['Mon 4 January', '2026-01-04'], ['28 Dec', '2026-12-28'], ['30 Dec', '2025-12-30'], ['05/11/2026', '2026-11-05'], ['05/11/26', '2026-11-05'], ['2026-02-03 10:11:12', '2026-02-03'], ['Yesterday', '2026-12-26'], ['Dec 3, 2026', '2026-12-03'], ['Tuesday 1st September 2026', '2026-09-01'], ['12 Dec 14:30', '2026-12-12'], ['Wednesday, December 23available balance', '2026-12-23'], ['Yesterdayavailable balance', '2026-12-26']]) assert.equal(B.findDate(t, now)?.date, d, t);
  for (const t of ['31/02/2026', '12-34-56', 'Maybe 5', 'Market 24']) assert.equal(B.findDate(t, now), null, t);
});
test('money', () => {
  for (const [t, p, s] of [['£1,234.56', 123456, 0], ['-£4.20', 420, -1], ['£-4.20', 420, -1], ['+ £10', 1000, 1], ['−£0.05', 5, -1], ['£12.00 DR', 1200, -1], ['£1000.10', 100010, 0], ['£1,312 .09', 131209, 0]]) { const m = B.parseMoney(t); assert.deepEqual([m.pence, m.sign], [p, s], t); }
  assert.equal(B.parseMoney('12.50'), null); assert.equal(B.parseMoney('12.50', true).pence, 1250);
});
const row = (date, amount, desc) => ({ date, amount, desc });
test('interest rates in page text', () => {
  for (const [t, r] of [['Interest rate: 1.00 %', 1], ['Interest rate 6.50% AER/gross', 6.5], ['Balance £5.00 5.5% AER', 5.5], ['Interest rate 0.00%', null], ['Overdraft interest rate 39.9% EAR', null], ['Interest rate 4% Interest rate 5%', null], ['Save 10% today', null], ['6.5% AER or 7% AER', null]]) assert.equal(B.findRate(t), r, t);
  assert.equal(B.findRate('New saver 6.5% AER', true), null);
});
