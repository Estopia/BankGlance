# BankGlance

A Chrome extension. You log in to your bank as normal; it reads the balances and transactions on screen and shows them all in one dashboard.

It never clicks, types, or reads form fields, and it skips any page showing a password box. Nothing is sent anywhere: the dashboard's network access is switched off in `manifest.json`, and the website's in its own `vite.config.js`. Data sits unencrypted in the Chrome profile.

**To learn how to use it, read the [guide](https://github.com/imaoreo/BankGlance-Web/blob/main/docs/GUIDE.md)**, or press **?** on the website. This file is about the code.

## Install

Most people should [add it from the Chrome Web Store](https://chromewebstore.google.com/detail/bankglance/egaejafkifnabdgnhjgkiadjjfmlegon). To run it from this code instead:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension` folder. Don't move that folder afterwards: Chrome ties the saved data to where it is.

After changing the code, press the reload arrow on that page and refresh any open bank tabs.

## Chrome Web Store

`node scripts/pack.js` makes the zip to upload, without the development address. `store/` has the pictures, and [LISTING.md](store/LISTING.md) has all the text and answers for the listing. Raise the version in `manifest.json` for every upload.

The store's copy is a different extension to one loaded from a folder, so it starts empty. Save a backup from the old one, restore it in the new one, then remove the old one.

## Standing orders

Open a bank's standing orders page and BankGlance adds what's listed there. It needs a "Standing orders" heading, and a payee, an amount and a schedule or next date on each row. Ones it only suspects from your payments wait on the Plan screen for a yes or no. If a page isn't picked up, press **Copy page layout** in the popup on that page and use it to write a reader for that bank in `reader.js`.

## Website

The main screens are a separate project, [BankGlance-Web](https://github.com/imaoreo/BankGlance-Web), which sends nothing to a server: the extension passes it the saved data inside the browser. Press the BankGlance button in Chrome's toolbar and choose **Connect and open website**. It's off until you do that, and **Disconnect website** turns it off again.

It's hosted at https://bankglance.imaoreo.dev. The extension only answers that address and `http://localhost:5187` (for development), listed in both `extension/site.js` and `extension/manifest.json`. Whoever can publish to that address, or run something on that port, can read the data while it's connected.

The website keeps copies of the files listed in its `scripts/sync.js`. Edit them here, then run `npm run sync` there and commit both.

## How it works

| File | Job |
|---|---|
| `extension/core.js` | Dates, money, categories, duplicates, transfers, safe-to-spend, CSV |
| `extension/plans.js` | Regular savers, interest, goals, month totals |
| `extension/fun.js`, `watch.js`, `more.js`, `extra.js`, `play.js`, `days.js`, `earn.js`, `keep.js`, `work.js`, `why.js`, `shifts.js`, `ahead.js`, `past.js`, `tidy.js`, `story.js`, `plus.js`, `album.js`, `ask.js` | The sums for the other screens, described below |
| `extension/lock.js`, `undo.js` | Locked backups, and undo |
| `extension/reader.js` | Finds balances and transactions on a page |
| `extension/content.js` | Runs the reader on bank pages |
| `extension/ops.js`, `background.js` | Every change to the saved data, one at a time |
| `extension/site.js`, `bridge.js` | Which website is allowed, and passing data to and from it |
| `extension/dashboard.js` | Simple built-in screens, for when the website isn't running |
| `extension/popup.js`, `panel.js` | The toolbar button, and Chrome's side panel |
| `extension/glance.js` | The sums those two share |

Nationwide's transactions page, Bank of Scotland's statement, Santander's accounts and transactions pages, and NS&I's accounts and account details pages have their own readers in `EXACT` (`reader.js`), written from their real layouts. Santander's transactions page never shows the account number, so its payments join the account with the same name. Every other page uses the general reader, which has only been tested on made-up pages. If a bank is misread, **Copy page layout** in the popup copies the page's structure with names and numbers blanked out, which is enough to fix it.

## Test

`node --test test/*.test.js` for the logic, `node test/e2e.js [screenshot folder]` to load it in a throwaway Chrome with fake bank pages, and `node test/locks.js` for the PIN and daily copies. They can all run at once. The website has its own tests.

## Income and forecast

Income works out who pays you, how often and the usual amount, and only counts what you say yes to. A bigger first payment is left out as a set-up one. Forecast adds up your everyday accounts day by day: income, bills, standing orders and savers, less your usual day-to-day spending (whole weeks, without the dearest one). What-ifs tried on Forecast itself aren't saved, but the ones on its What-ifs tab are. The sums are in `extension/plans.js`.

## Rules, categories and tags

- **Rules** are kept in `rules` and applied by `settle` in `core.js` whenever payments are shown, never to the saved ones. A category picked for one name comes first, then the newest rule that fits. `skip` leaves a payment out of spending, income and budgets.
- **Categories** have a key that never changes, and `cats` holds your own ones, new names and hidden ones. Always store the key and show `catName(key)`.
- **Tags** are in `tags`, and which payments have them in `tagged`. `extension/watch.js` adds them up and writes the spreadsheet export.

## Notes, splits and cash

- `split` holds what part of a payment was for something else, `notes` your own words, and `cash` the pot: what you started with, were given and spent.
- `BG.partsOf(t, learned)` gives a payment's categories and amounts, which always add up to the payment. Use it anywhere spending is added up by category.
- `BG.cashPot(state)` takes the state as saved. Cash you log uses up the oldest money first, so a withdrawal is never counted twice.

## ISAs, the future, round-ups and wishes

- `more.js` works these out. `ISA_LIMITS` holds the limits from gov.uk by tax year. **Add each new year's there**, or the screen says it hasn't been added.
- An account's `isaType`, `flex` and `isaExtra` (paid in but not read, for one tax year) are your corrections.
- `roundup.steps` says what to round up to from which Monday, and `roundup.moved` what you've moved for each week. `wishes` is in the order you want them.

## Looking back, streaks and reminders

- `compare`, `prices`, `flows` (the money map) and `streak` are in `more.js`. The map's two sides always add up to the same.
- An account's `txAt` is the last day its payments were read. Seeing only its balance doesn't count as knowing what was bought.
- `stale` holds how many days before each bank's reminder, 0 for never. Pressing one opens the address in `LOGIN` in `core.js`, which the website uses too.
- `hourly` is what an hour of work pays, and turns prices into time on the website.

## Undo, invoices and low balances

- `undo.js` works out what each change touched and puts only that back, so bank readings since then stay. The last 30 are kept in `chrome.storage.session`. `FINAL` in `ops.js` lists what can't be undone.
- `invoiceList` in `plans.js` matches invoices to payments. In the forecast, one takes the place of the nearest guess for the same person.
- `lowSoon` in `extra.js` looks at each everyday account on its own.
- `hidden` in storage is shared by the popup and the website.

## Payday, pots, what you owe and big costs

- `payShare` in `extra.js` shares out your last pay. Lines tick themselves off from payments, except ones with no account, which use `ticks`.
- `loanList` in `plans.js` takes payments to a company off what's left, and `billsOf` turns what's still due into bills, so they count everywhere bills do.
- `costsAhead` finds the smallest monthly amount that covers every cost by its date.

## Questions, receipts, reports, trips and games

- `ask.js` answers set kinds of question. Answers are parts (words, `{ money }`, `{ date }`, `{ who }`, `{ cat }`), so the website can hide amounts and use your own names.
- `play.js` has records, bingo, the pet and the quiz. Records use only weeks and months where every day was read.
- Receipt photos are saved as `photo:<id>` in `chrome.storage.local`, outside `state`. The hourly check clears any whose receipt is gone, once Undo can't bring it back.
- `extra.js` also has `receiptList`, `tripBudget` and `report`.

## The PIN, daily copies, missing payments and the calendar

- **The PIN** (`pin.js`) is kept as a hash under `pin`, outside `state`, so it's never in a backup. `background.js` refuses every change while it's locked, and `bridge.js`, `popup.js`, `panel.js` and `dashboard.js` ask `gate` before showing anything. When it was last used is in `chrome.storage.session`, so closing Chrome locks it. **It doesn't encrypt the data**, and someone with your computer account can get round it.
- **Daily copies** are saved as `day:<id>` before the first change of a day, and `days` lists them. 14 are kept, plus three from before going back or restoring. Deleting everything clears them.
- **`missing`** in `days.js` checks that payments between two balances make up the difference. Payments dated within a day or two of a reading may fall on either side, so it can miss one but shouldn't make one up.
- **`calendarOf`** puts `moneyMoves`, big costs, trials, savers ending, receipts and refunds on days. **`ics`** makes the calendar file; its ids must stay the same for the same event, or importing again would add copies.
- An account's `rates` keeps each rate from the day it was first seen.

## Tax, rates, switch offers, rolling budgets and the weekly limit

All in `earn.js`.

- **`taxPot`** uses the figures in `TAX`, one entry for each tax year with the gov.uk pages beside them. A year without an entry shows income and costs but no tax. Add the next one each April.
- **`spare`** only sorts your own accounts by rate, up to each one's limit and ISA allowance. It isn't advice, and the screen says what it can't know.
- **`rateList`** compares a rate with the last one from the same place, so typing one never looks like the bank changing it.
- **`rolled`** works out each month's budget from `rolls`, which keeps every budget from the month it started. Every screen showing a budget uses it or `budgetsFor`, so they agree.
- **`weekLimit`** runs Monday to Sunday.

## Refreshing banks, searches and charts

- **`refresh`** in `background.js` goes round the banks `dueBanks` lists. It only opens login pages and watches what gets read. It moves on when every account in `needs` has been read and nothing new has come for 10 seconds. The round is in session memory, so it ends with Chrome.
- **`findTx`** in `keep.js` is the one search, used by Transactions and by kept searches. `rangeOf` turns "this month" into dates each time, so they move along.
- **`chartOf`** adds up each week or month. A gap means nothing was read then, which isn't the same as nothing spent. Balances and spending can't share a chart.

## Why a payment counts, and the history of changes

- **`why`** in `why.js` asks the same functions the pages use (`realTx`, `readyIncomes`, `listedIn`, `regulars`), so it can't disagree with them. Don't copy their rules into it.
- **`ahead.js`** has saved what-ifs, First home, contracts and price changes. **`past.js`** has the time machine, races and the year poster. The time machine must give the same total as the all-time chart for every day, and a test checks that it does.
- **`story.js`** has the quick look card and the diary. A diary day that wasn't read says so, and never says nothing was bought. It also has the roasts, higher or lower, the seasons and the monthly quests. Roasts only use places you chose to buy from, and never health, gifts, debt, betting or anyone who could be a person. Quests are kept once picked, and only finish once the bank has been read to the end of the month.
- **The side panel** (`panel.html`) can't see the page beside it. It locks with the PIN, and starts again whenever the PIN is locked or unlocked anywhere.
- **`plus.js`** has the saver planner, paying loans off faster, student loans and alerts you make yourself. The planner takes its dates and interest from `saverPlan` and `endings`, and paying faster goes through the same payments as `loanList`, so neither can disagree with Savings or You owe. Student loan interest and write-off dates are in `STUDENT`, from GOV.UK on 29 December 2026; the starting points come from `PAY` in `work.js`. It also has shopping lists (`basket`), trips (`tripPlan`, `tripsDue`), cars and bikes (`vehicle`, `fuelIdeas`) and important dates (`docDates`). A booking's linked payments are tagged as well but only counted once, only what's still to pay reaches the forecast, and a car's costs are notes that never change your spending. Usual renewal costs are in `DOCS`, from GOV.UK on the same day. None of these take a long number.
- **`album.js`** has the trading cards, Money detective, time capsules and where things stand in the town. Cards and cases only use what `fair` in `story.js` allows, so people, health, gifts and betting never appear. A closed capsule only gives out its dates, though its note is in the saved data and in backups. Moving one thing in town writes down where everything is, so nothing else shifts.
- **Alerts you make** ignore whatever they already matched when they were made or changed, and anything over two weeks old.
- **Sticky notes** remember a shop or person by the bank's own words, not by the name shown, so renaming or merging them keeps the note.
- **Pages side by side** on the website are frames of the same site. Only the page around them talks to the extension. `bridge.js` listens for activity inside them too, or the PIN would lock while you were using one.
- **`tidy.js`** has Tidy up, the Chase list, and the tax pack with the zip it goes in, plus Cushion, Cut back, True cost and gift cards. Tidy up only lists guesses, never a category you or a rule chose. The tax pack takes its figures from `taxPot`, so it always matches the Tax tab. Nothing in it is ever sent, and chase messages never have bank details in them. Gift cards refuse anything with eight or more digits, so a card number can't be saved by mistake.
- **`mergeIdeas`** only ever suggests. Words in `DULL` say nothing about which place it is, and places sharing a first word in `COMMON` are never matched. A no is kept in `mergeNo`.
- **`coverage`** never calls a month missing, as nothing read can just mean a quiet month. `BGDays.missing` is the one that can prove a gap.
- **History** is the `log` in `chrome.storage.local`, outside `state`, so it isn't in backups and survives going back a day. `BGUndo.putBack` takes back one old change and refuses if anything added since still uses what would go. Every change needs its own wording in `WAS` (a test checks).

## Merging names

The `merge` change gives any set of names one name in `state.names`, so shops, people and payers count as one. `BGFun.mergeable` lists everything that can be picked. `BGPlans.paidBy` matches saved payers to names merged with them, leaving out refunds. Saved keys aren't rewritten, apart from a chart's shops, so taking a merge apart is safe.

## Payslips, travel, meters and invoices

All in `work.js`. **Each April, add the new year** to `PAY` and `MILES` from the gov.uk pages beside them. Until then those screens say there are no figures.

- **`payslip`** works out one usual payday in pence. `payYear` works out every payday of a tax year on HMRC's running total, using the pay in `payslip.paid` for the ones that differ and `payslip.start` for a job begun partway through. `payFor` goes backwards, from what arrived to the pay before tax. The rules come from HMRC's "Specification for PAYE tax table routines" and its employer guide CWG2. `taxCode` reads the code, and answers nothing for one it doesn't know rather than guessing.
- **`travel`** keeps miles in tenths. The first 10,000 are counted for each kind of work and vehicle separately, in date order. `taxPot` adds the trips for your own work to its costs.
- **`meter`** gives each day the price from its own date. Days before a new meter are left out, and it needs 28 days before guessing a year.
- **`saveInvoice`** works out the amount from `lines` when there are any, so the page and the list can't disagree. Your details are in `me`.

## Check-ins, savings challenges, gifts and outfits

All in `keep.js`.

- **`checkIn`** looks back at the month that's just ended. `checkDue` is true from the 1st until `finishCheck` saves it, which also starts the budget or challenge you picked, so one undo takes back both.
- **`saveUp`** works out the squares each time; only the ticked ones are saved, in `saveUps`. `challenges` is the older Fun one. A linked account is only asked about squares ticked since it was linked and before it was last read.
- **`withGifts`** puts gift lists into `costsAhead`. One that belongs to a cost already there lowers it by what's been bought, and never adds to it.
- **`outfits`** says what's earned. `ownOutfits` keeps it for good, so removing a challenge never takes a hat back.

## Groups, uses, the town and bosses

All in `days.js`, with their changes in `ops.js`.

- **`groupSettle`** works out what everyone in a group owes. `fewest` finds the smallest number of payments that settles them, by keeping apart people who cancel out between themselves. Pennies that don't divide go to the first few people, so every cost adds up. You are always the person called `me`.
- **`groupOwe`** puts your part in Who owes who and keeps a link to it, so it counts as paid once `owed` sees the money.
- **`perUse`** divides what something costs by the times you pressed Used it.
- **`findBoss`** picks the month's category from the month before. It's saved in `bosses` as soon as it's seen, so payments read later can't change it. **`fight`** waits for the bank to be read to the end of the month before deciding.
- **`town`** lists what's been earned, and the website saves new buildings in `town`. Nothing removes them.

## Checks

- `watch.js` works out odd payments, refunds, trials, cancelled subscriptions and yearly bills. Nothing it works out is saved: only your answers are, in `fine`, `refunds`, `trials`, `cancelled`, `yearly` and `yearlyNo`.
- `BGPlans.billsOf(state)` adds each yearly bill to the monthly ones, on the day it's next due. Use it anywhere bills go into a sum.
- The kinds of notification are listed once, in `ALERTS` in `core.js`. A new one also needs its screen in `background.js` and its name in the website's `Setup.svelte`.

## Home, This week, habits and the safety net

- `home` holds the cards on Home, in order, as `{ id, wide }`. The website decides what each id is, so an unknown one is ignored.
- `net` holds the safety net's target in months and which accounts count. Without a choice, everyday accounts, savings and Premium Bonds do.
- `week`, `habits` and `safetyNet` are in `watch.js`. The first two leave bills out, using `choice` from `fun.js`.

## Backups, looking back and notifications

- **Backups** are locked with your password (`extension/lock.js`: AES-GCM, PBKDF2-SHA-256 with 600,000 rounds). The password is never saved, so a forgotten one can't be recovered. The saved data in Chrome itself is still unencrypted.
- **`extension/fun.js`** holds the sums for Shops, People, the calendar, Wrapped, "Can I afford it?", challenges, the guessing game, Premium Bonds and notifications.
- **People** groups payments by name and leaves out moves between your own accounts, saying how many. Two spellings of a name are only joined when you say so, which gives both the same name through `rename`.
- **Who owes who** is kept in `debts` and added up by `owed` in `fun.js`. Payments are marked as a loan, partly one, a gift or neither; shares of shop payments are added with **Split** in Transactions or on the person's card, and cash by hand. Unmarked payments the other way pay a debt off, but never below nothing. It doesn't change spending totals.
- **Interest** adds what's been paid to what's building up: each day's balance since the last interest payment, at today's rate (`accrued` and `interestReport` in `plans.js`). Investments show a gain once you type what you've put in (`growth`), and later payments to them are added when the bank names them.
- **Suggested budgets** use the middle one of up to six whole months, rounded up. They need two whole months.
- **Saver endings** come from `endings` in `plans.js`, using the same sums as the Savings cards.
- **Premium Bonds** rates are typed into `DRAWS` in `fun.js` from nsandi.com/historical-interest-rates. Add a line there, and update the date in the website's `Fun.svelte`, when NS&I changes them.
- **Notifications** are checked hourly in `background.js` while Chrome is open. Each kind is off until switched on in Settings, and each one shows once.

## Reporting a problem

**Never put your real bank details in an issue.** Copy page layout blanks out names, numbers and amounts, but read it through before you post it.

## Licence

[MIT](LICENSE). BankGlance is an independent project and isn't connected to any bank. Bank names belong to their owners, and are only used to say which sites it can read.
