# Lakestate Leads

https://grahamfish.github.io/lakestate-leads/

A phone and computer app with three pages:

1. **Calls**: this week's call sheet. Tap a number to dial, then mark the call: *No answer*, *VM*, *Not interested* or *✓ Good*. Good calls become hot leads.
2. **Texts**: this week's text list. Write the week's message once (`{first}` becomes each person's first name), then tap **Text** on each person to open your messages app with it filled in. Mark *Replied* or *Not interested*, and star anyone worth chasing.
3. **Hot leads**: people you add yourself (**+ Add**) plus anyone you starred on Calls or Texts. Write down what you know about each one and set a follow-up time. They're grouped into Overdue, Today and Coming up.
4. **Clients**: everyone who signed. Tap **+ Add** to add one, or open any lead and switch on **Client**. Each client keeps their phone, email, website, address and what you do for them, with Call, Text, Email and Site buttons. A sheet you import later skips any number that's already a client.

**Do-not list** (tap the logo, then **Do-not list**): paste numbers or upload a file (text, CSV or Excel) of numbers you never want to call or text. They're left out of every sheet you import or paste, and anyone you mark *Do not contact* is added automatically. The list syncs between devices and is kept when you erase everything.

Each page has a **New week** button for adding that week's CSV or Excel sheet. Columns like name, phone, company and notes are picked up automatically.

**Tap the logo** to open settings: phone ↔ computer sync, installing the app, renaming or deleting a week, CSV export, and backups.

## Install
- **iPhone:** in Safari, tap Share → **Add to Home Screen**.
- **Android:** in Chrome, tap ⋮ → **Install app**.
- **Computer:** in Chrome or Edge, click the install icon in the address bar. On a Mac, Safari → File → **Add to Dock**.

## Sync (one-time setup on each device)
1. Create a **private** repo, e.g. `lakestate-leads-data`.
2. Create a fine-grained token (GitHub → Settings → Developer settings → Fine-grained tokens) with access to **only that repo** and **Contents: Read and write**.
3. In the app, tap the logo → **Phone ↔ computer sync** and enter your username, the repo and the token.

The list is stored as `leads.json` in that private repo. Each device keeps an offline copy and syncs when the app opens, every minute, and after changes. When two devices change the same person, the newer edit wins.

## Keyboard (computer)
`J`/`K` move between people · `1`–`4` mark the call or text · `H` toggles hot · `Enter` opens details · `/` searches

## Logo
Run `node tools/make-icons.js path/to/logo.png '#ffffff'` to rebuild the icons, then bump `VERSION` in `sw.js`.

Spreadsheet reading uses SheetJS (`vendor/`, Apache-2.0).
