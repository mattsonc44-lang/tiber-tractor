# Tiber Tractor Co. — Service Work Orders

An entry system that matches the paper Tiber Tractor work order. You can:

- **Pick the customer** from the customer list (type a few letters of the company, contact or phone number), or add a new one. Before adding, it warns you if the customer looks like one already on file (same phone number or a similar name).
- **Fill in the machine.** Once a customer is picked, their machines from earlier work orders show up as buttons, so one tap fills in make, model, year, serial and motor number.
- **Enter parts** by typing, or tap **Speak parts** once and read off as many parts as you like. Say **"new line"** between parts (saying "quantity" at the start of each part also works). Tap stop when done.
  - "2, part number AR 12345, hydraulic filter, at 24.50 — new line — 1 oil filter at 18.99 — new line — 4, part number RE 504836, spark plug, at 6.25"
  - Order for each part: quantity → "part number" and the number (optional) → what it is → "at" and the price (optional).
  - Prices can be said any natural way: "24.50", "twenty-four fifty", "24 dollars and 50 cents", "$18".

  Each line appears as soon as you say "new line". The last one appears when you tap stop. The note above the parts shows exactly what was heard; every box can still be edited.
- **Work done**: type it, or tap **Dictate** once and keep talking until you tap stop. Say **"new line"** to start the next item on its own line, or **"skip a line"** (or "new paragraph") to leave a blank line between items. Each line gets a capital letter and a period automatically.
- **Outside work, diagnostic tool fee and total service.** Total parts and total due work themselves out.
- **Print** a copy laid out like the paper form.
- **Search Records** by everything, customer, part, work done or machine/serial. Every word you type must match, in any order.
- **Customers** screen: each customer's service history, edit details, and **merge duplicates** (moves the duplicate's work orders over, then deletes it).

Work orders are numbered automatically, starting at 1001.

### Works without internet

Every phone, tablet or computer that signs in keeps its own full copy of the customers and work orders, so the app keeps working with no service:

- **Saving with no internet** saves on the device. The header badge shows **Offline · 3 waiting to sync**. When the connection comes back, the app sends them up automatically (or tap the badge to sync now).
- **Work order numbers** come from the cloud. A work order saved offline shows **Pending** until it syncs, then gets its real number.
- **Searching, the customer list and opening old work orders** all work offline.
- **Changes from other devices** (new work orders, edits, deletes, merged customers) arrive on the next sync, which runs every 30 seconds while the app is open and whenever it comes back online.
- If the same work order is edited on two devices before either syncs, the last one saved wins, and the app says so.
- Once installed to the home screen, the app opens with no internet too.
- What still needs internet: **voice entry** on most phones (typing, and the phone keyboard's own microphone, still work), **merging customers**, and **signing in** the first time on a device.
- Signing out with unsynced work warns you first. That work stays on the device and syncs after the next sign-in.

---

## Part 1: Set up the database (Supabase, one time, about 10 minutes)

This app gets its **own** Supabase project, separate from any other app.

1. Go to https://app.supabase.com → **New project**. Name: `tiber-tractor`, region: US West.
2. **SQL Editor → New query**, paste the whole of `supabase-schema.sql`, and click **Run**.
3. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up", so nobody can make their own account.
4. **Authentication → Users → Add user → Create new user**: add an email and password for each person at the shop who will use it (tick "Auto Confirm User").
5. Already done for the `tiber-tractor` project. For a different project, go to **Project Settings → API** and copy the **Project URL** and the **anon / publishable** key into `public/config.js`:
   ```js
   window.SUPABASE_URL = 'https://abcdefgh.supabase.co';
   window.SUPABASE_ANON_KEY = 'sb_publishable_...';
   ```
   This key is safe in the browser: the database only answers people who are signed in.

## Part 2: Put it online (Netlify)

This repository is the whole site. In Netlify go to **Add new site → Import an existing project → GitHub**, pick **tiber-tractor**, and click **Deploy**. `netlify.toml` already holds the build settings (build command `npm ci && npx vite build`, publish folder `dist`). After that, every push to `main` updates the site.

If this repository was already connected to a Netlify site for the Price Book, you don't need a new site: the next deploy builds the app automatically. The Price Book stays at the same address, `/tiber-pricebook.html` (it now lives in `public/`).

## Part 3: Add it to a phone or tablet home screen

- **iPhone/iPad:** open the site in Safari → Share → **Add to Home Screen**
- **Android:** open it in Chrome → ⋮ menu → **Install app**

## Price Book

The Price Book is a tab in the app. Price changes, added parts, the change log
and hidden drawers are saved to the shop database (table `pricebook_docs`), so
every signed-in device sees the same prices. Each device also keeps a copy, so
it works with no internet and syncs when the connection is back. The badge in
the Price Book header shows "Saved to the shop database", "Syncing…" or
"Offline · N changes waiting to sync".

Anything a browser had saved locally before this change is uploaded the first
time that browser opens the app. Where the database already has a change for
the same part, the database's copy is kept. The old address
`/tiber-pricebook.html` now opens the app's Price Book tab.

## Nightly backup (Google Drive)

Every night at about 2 AM Montana time, a GitHub Actions job
(`.github/workflows/nightly-backup.yml`) copies everything out of Supabase into
Google Drive, in the folder **Tiber Tractor**, one dated folder per night:

- `tiber-backup-full.json`: everything, for restoring
- `work_orders.csv`, `customers.csv`, `price_book.csv`: open in Excel

It keeps every night for 30 days, then one folder per month (the 1st). Reading
the database every night also keeps the free Supabase project from pausing.

**One-time setup:** in GitHub, go to the tiber-tractor repo → Settings → Secrets
and variables → Actions → New repository secret, and add:

| Secret | Where it comes from |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → the **secret** key (keep it private; it can read and change everything) |
| `GOOGLE_CLIENT_ID` | the same value as the Agri Logix backup's secret |
| `GOOGLE_CLIENT_SECRET` | the same value as the Agri Logix backup's secret |
| `GOOGLE_REFRESH_TOKEN` | the same value as the Agri Logix backup's secret |
| `DRIVE_FOLDER_ID` | optional: the ID of an existing Drive folder to use. Leave it out and the job finds or makes **Tiber Tractor** at the top of My Drive. |

Then open the **Actions** tab → **Nightly backup to Google Drive** → **Run
workflow** to run one right away and check the folder appears. GitHub emails you
if a nightly run fails. The usual cause is an expired Google login (the log
says `invalid_grant`): make a new refresh token and update the secret.

**Restoring:** download `tiber-backup-full.json` from the night you want, then
run `scripts/restore-backup.mjs` (instructions at the top of that file). It
shows what it would restore and writes nothing until you add `--yes`.

## About voice entry

- The **Speak parts** and **Dictate** buttons work in **Chrome, Edge and Safari**. On iPhone they only work in **Safari**: Chrome on iPhone, links opened inside other apps (Messages, Gmail, Facebook) and often the home-screen app are refused by the iPhone. The app says which case it is.
- The first time, the browser asks to use the microphone. Allow it.
- **Backup that works on any phone:** the **Keyboard mic** button in Parts opens a box. Tap it, tap the microphone key on the keyboard, read off parts saying **"new line"** between them, then tap **Add these parts**. In Work Done, the keyboard's microphone works right in the box, and "new line" works there too.

## Files

```
tiber-tractor/
├── public/config.js        Supabase URL + key go here
├── public/tiber-pricebook.html  The Price Book page (served as-is)
├── public/icons/           App icons (rebuild: python3 scripts/make-icons.py)
├── src/App.jsx             Sign-in, tabs
├── src/WorkOrderForm.jsx   The work order (customer, machine, parts, work done, totals)
├── src/PrintSheet.jsx      Printable copy in the paper form's layout
├── src/SearchView.jsx      Search Records
├── src/CustomersView.jsx   Customer list, history, merge duplicates
├── src/CustomerPicker.jsx  Type-ahead customer chooser
├── src/CustomerModal.jsx   Add / edit customer with duplicate warning
├── src/partParser.js       Turns a spoken phrase into qty / part no. / description / price
├── src/speech.js           Browser speech recognition
└── supabase-schema.sql     Run once in Supabase SQL Editor
```
