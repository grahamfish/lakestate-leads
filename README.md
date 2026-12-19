# Lakestate Leads

A call-sheet app you can install on your phone and computer. It works offline and syncs through a private GitHub repo.

## Install
Open https://grahamfish.github.io/lakestate-leads/ (once GitHub Pages is on), then:
- **iPhone:** in Safari, tap Share → **Add to Home Screen**.
- **Android:** in Chrome, tap ⋮ → **Install app**.
- **Computer:** in Chrome or Edge, click the install icon in the address bar. On a Mac, Safari → File → **Add to Dock**.

## Sync (one-time setup on each device)
1. Create a **private** repo, e.g. `lakestate-leads-data`.
2. Create a fine-grained token (GitHub → Settings → Developer settings → Fine-grained tokens) with access to **only that repo** and **Contents: Read and write**.
3. In the app, tap **Set up sync** and enter your username, the repo and the token.

The list is stored as `leads.json` in that repo. Each device keeps an offline copy and syncs when the app opens, every minute, and after changes. When two devices change the same lead, the newer edit wins. Deleted leads stay deleted everywhere.

## Your logo
Run `node tools/make-icons.js path/to/logo.png` to rebuild every icon size from your logo, then bump `VERSION` in `sw.js`.

## Weekly flow
1. **Import call sheet**: drop a CSV or Excel file on the page. The app matches the name, phone, company, notes and other columns for you, and you can fix any it gets wrong. Each import becomes its own week.
2. **Work the sheet**: tap the phone number to dial it, then mark how the call went: *No answer*, *VM*, *Not interested* or *✓ Good*.
3. **Flag callbacks**: *✓ Good* flags the lead for a callback tomorrow at 10am. The ⚑ button flags any lead. Open a lead to change the time (in 1 hour, 3pm, next Monday and so on) and add a note for the callback.
4. **Callbacks tab**: shows flagged leads grouped into Overdue, Today and Upcoming. Hit *Called back* when you've done it.

If a number from an earlier week shows up again, it's merged into the existing lead, so you keep its status, notes and flag.

## Keyboard
`J`/`K` move between leads · `1` no answer · `2` voicemail · `3` not interested · `4` good · `F` flag · `Enter` open · `/` search · `G` callbacks

## Your data
Without sync, your data stays in that one browser. With sync, the private repo also keeps every version of the list, so you can roll back. **⋮ → Download backup** saves a copy as a file. **Export CSV** gives you the callbacks or the current view as a spreadsheet.

Spreadsheet parsing uses SheetJS (`vendor/`, Apache-2.0).
