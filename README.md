# BankGlance

A Chrome extension that reads your own UK bank pages. You log in as normal; it reads the balances and payments on screen and keeps them in your browser. [BankGlance's website](https://github.com/imaoreo/BankGlance-Web) shows them and does all the sums.

It does four things: **read, keep, lock and remind**. It never clicks, types, or reads form fields, and it skips any page showing a password box. It sends nothing anywhere: its network access is switched off in `manifest.json`, and the website's in its own `vite.config.js`. What it keeps isn't encrypted unless you set a password.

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

Open a bank's standing orders page and BankGlance adds what's listed there. It needs a "Standing orders" heading, and a payee, an amount and a schedule or next date on each row. Ones it only suspects from your payments wait on the website's Plan screen for a yes or no. If a page isn't picked up, press **Copy page layout** in the popup on that page and use it to write a reader for that bank in `reader.js`.

## Website

Your money shows on a separate project, [BankGlance-Web](https://github.com/imaoreo/BankGlance-Web), at https://bankglance.imaoreo.dev. The extension passes it the saved data inside the browser, and saves what it works out. Press the BankGlance button in Chrome's toolbar and choose **Connect and open BankGlance**. It's off until you do that, and **Disconnect website** turns it off again.

The extension only answers that address and `http://localhost:5187` (for development), listed in both `extension/site.js` and `extension/manifest.json`. Whoever can publish to that address, or run something on that port, can read the data while it's connected and unlocked.

`text.js` is the one file both use. Edit it here, then run `npm run sync` in the website's repo and commit both.

## How it works

| File | Job |
|---|---|
| `text.js` | Banks and their login pages, dates, money, and table headings |
| `reader.js` | Finds balances and payments on a page |
| `content.js` | Runs the reader on bank pages, and says what it missed |
| `background.js` | Keeps what's read, saves for the website, marks the toolbar button, shows reminders, and goes round the banks |
| `vault.js` | The password: encrypting, opening and locking |
| `pin.js` | The PIN, for anyone who doesn't want a password |
| `site.js`, `bridge.js` | Which website is allowed, and passing data to and from it |
| `popup.*`, `style.css` | The toolbar button |

- **Pages wait in an inbox.** Each page read is saved as `page:<id>`, listed in `inbox` with its bank and day. The website adds them to your data in order and says which to clear. One read in the meantime stays.
- **The extension doesn't look inside your data.** It keeps named boxes: `state`, `days`, `log`, `guide`, `remind`, `shown`, `day:…`, `photo:…`, `box:…`, and `temp:…`, which lasts until Chrome closes. **A new feature on the website doesn't need a new extension**: its data goes in `state` or a `box:` of its own, and its reminders in `remind`.
- **Saves carry a version number**, `rev`. If another tab saved first, nothing is changed and the website works it out again from the newer data.
- **`guide`** is the one part it understands: which accounts there are and when each was read. The website writes it, and `catchUp` adds what's been read since. It's what the popup and going round the banks use.
- **Reminders** are worked out by the website for two weeks ahead, each with the days it can show. Ones that a newer reading could change wait until the website has seen it. Only a bank being out of date is worked out here.
- **`shapes`** remembers which kinds of page used to give something, by address with anything personal taken out. That's how it knows a bank has changed one.
- **The first run of 0.50** saves a full copy of everything, `Before 0.50`, which isn't cleared with the older ones.

Nationwide's transactions page, Bank of Scotland's statement, Santander's accounts and transactions pages, and NS&I's accounts and account details pages have their own readers in `EXACT` (`reader.js`), written from their real layouts. Santander's transactions page never shows the account number, so its payments join the account with the same name. Every other page uses the general reader, which has only been tested on made-up pages, and can't always tell when it has missed a payment. If a bank is misread, **Copy page layout** in the popup copies the page's structure with names and numbers blanked out, which is enough to fix it.

The banks' logos aren't in this repo, as they're the banks' trademarks, so the popup shows initials. Any `extension/banks/<name>.png` you add yourself is used instead.

## Locking and encryption

**A PIN** hides everything until it's typed, but **doesn't encrypt anything**. It's kept as a hash, and someone with your computer account can get round it.

**A password** encrypts everything private: accounts, payments, daily copies, history, photos, reminders and pages waiting. It's set, changed and switched off on the website, which passes it on and never keeps it.

- A random AES-256-GCM key encrypts each box, with the box's name checked too. The password unlocks that key through PBKDF2-SHA-256 with 600,000 rounds, so changing it only locks the key again.
- Pages read while it's locked are sealed with a public key (P-256), and only the password opens them.
- The open key is only in `chrome.storage.session`, which is memory. It goes when Chrome closes, after the minutes you pick, or when you press Lock.
- Switching it on checks each encrypted copy before replacing the readable one. If it's stopped partway, it carries on at the next unlock.
- These stay readable: bank names, the days they were read, reminder settings for each bank, light or dark, and the kinds of bank page seen.
- It protects what's saved on the computer. It can't protect against something nasty running while it's unlocked, or a changed website, and Chrome may keep old unencrypted traces on the disk for a while.
- **A forgotten password can't be recovered.**

## Test

These need the website's repo at `../../Websites/BankGlance-Web`, as that's what adds up what's read.

- `node --test test/unit.test.js` checks dates, money and rates.
- `node test/e2e.js [screenshot folder]` loads it in a throwaway Chrome with made-up bank pages: reading, what's missed, the popup and going round the banks.
- `node test/locks.js [screenshot folder]` checks the first run after 0.49, what it will keep, the PIN, the password and reminders.

The website's own tests run against this extension too.
