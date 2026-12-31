# Chrome Web Store listing

Everything to paste into the [developer dashboard](https://chrome.google.com/webstore/devconsole). The zip comes from `node scripts/pack.js`, and the pictures from `npm run pictures` in BankGlance-Web. All the money in them is made up.

**The text here is for 0.50.0.** The store still has 0.49.1, so paste it in with the 0.50.0 zip, not before.

## Before the first upload

1. Publish the website first. The store's reviewers open the privacy policy and the app from the extension.
2. Register as a developer: accept the agreement and pay Google's one-time fee.
3. Turn on 2-Step Verification for that Google account, as Google requires it to publish.

## Store listing

**Name:** BankGlance (from the zip)

**Summary:** from the zip.

**Description:**

> See your UK bank accounts on one page.
>
> Log in the way you always do. BankGlance reads the balances and payments on the screen and adds them to the accounts you've already visited, so you can see everything together.
>
> WHAT IT SHOWS
> • What's safe to spend each day until payday
> • A forecast that finds your lowest point before money runs thin
> • Bills, subscriptions and standing orders, by date
> • Regular savers: what they take, when they end and about how much comes back
> • Budgets by category, money between friends, invoices and a monthly summary
> • A few games made from your own spending. Switch off any page you don't want
>
> WHERE YOUR DATA GOES
> Your money details stay in your browser. There's no sign-up, no adverts and no tracking. It skips pages with a password box, and it has no code to click, type or make payments for you.
>
> WHAT IT WORKS WITH
> Eight UK providers so far. See the full list: https://bankglance.imaoreo.dev/#banks
>
> GOOD TO KNOW
> • It updates an account when you log in to it, not in the background.
> • If a provider changes its website, something may be missed until there's an update, so check important figures with your bank.
> • Your money shows on BankGlance's own website, once you press Connect. The extension passes it over inside your browser.
> • Saved data isn't encrypted unless you set a password in Settings. A forgotten password can't be recovered, so keep a backup.
> • Forecasts are estimates, not financial advice.
>
> OPEN SOURCE
> Read the code or report a problem: https://github.com/imaoreo/BankGlance
>
> This is an independent project. It isn't made, approved or supported by any bank.

Don't list the banks here: Google allows five brands at most, and turned down 0.49.0 for naming eight. Link to the list on the website instead.

**Category:** Tools. **Language:** English (United Kingdom).

**Pictures:** the store icon is `store-icon-128.png`. Upload `screenshot-1` to `screenshot-5` in order, `promo-small-440x280.png` and `promo-marquee-1400x560.png`.

**Website:** https://bankglance.imaoreo.dev  **Support:** jay@imaoreo.dev

## Privacy

**Single purpose:** Shows a person's own UK bank accounts together on BankGlance's website, by reading the balances and payments on their bank's pages after they log in.

| Permission | Why it's needed |
|---|---|
| `storage` | Saves the accounts, payments and settings in the browser, so they're there next time. |
| `unlimitedStorage` | Years of payments and photos of receipts can pass the normal 10 MB limit. |
| `notifications` | Optional reminders, such as a bill due tomorrow. Off until the person turns them on. |
| `alarms` | Checks once an hour whether one of those reminders is due. |
| Host access (bank sites) | Reads the balances and payments shown on the eight supported providers' sites. It runs on no others. |
| Host access (bankglance.imaoreo.dev/app) | Passes the saved data to BankGlance's own page inside the browser, only after the person presses Connect. |

**Remote code:** No, I am not using remote code.

**Data used:** tick **Financial and payment information**, **Personally identifiable information** (names on payments) and **Website content**. Leave the rest unticked. It's handled only in the browser, but Google counts reading it as use.

**Certifications:** all three apply. Data isn't sold or passed on, isn't used for anything unrelated, and isn't used for credit or lending.

**Privacy policy:** https://bankglance.imaoreo.dev/privacy

## Notes for the reviewer

> The extension reads the pages of UK banks, which need a real customer login, so it can't be fully tried without an account. To see it working: install it, press the BankGlance button, then "Connect and open BankGlance". Accounts can be added by hand in Settings. No page sends the data anywhere: extension pages have connect-src 'none', and so does the website.

## Distribution

Public. United Kingdom only, as every supported bank is British. Free.

## After it's accepted

Put the store address in `src/lib/links.js` in BankGlance-Web and publish. The landing page's button, the app's first screen and the blog post then point to it.
