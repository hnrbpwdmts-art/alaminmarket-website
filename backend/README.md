# Order log (Google Sheet) and order emails

Every order a customer sends from the website is also saved to a Google Sheet,
with three tabs that fill in automatically:

- **Orders**: one row per order (who, when, pickup day and time, total, opt-in)
- **Items**: one row per item ordered (best for seeing what sells)
- **Customers**: one row per phone number (first and last order, number of orders, text opt-in)

## One-time setup (about 10 minutes)

1. Go to sheets.google.com, signed in to the store's Google account, and create a
   blank sheet. Name it "Al-Amin Orders".
2. In the sheet, click **Extensions > Apps Script**.
3. Delete everything in the editor, then paste in all of `backend/Code.gs`. Click the
   save icon.
4. Click **Deploy > New deployment**. Click the gear next to "Select type" and choose
   **Web app**.
   - Description: Order log
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy**. Google asks you to allow access to your sheets: click
   **Authorize access**, choose the store account, then **Advanced > Go to project (unsafe)
   > Allow**. (It says "unsafe" because you wrote the script yourself and Google hasn't
   reviewed it.)
6. Copy the **Web app URL** (it ends in `/exec`).
7. Paste it into `orderLogUrl` in `meat-menu.js`, or send it to Claude.

Open the URL in a browser to check it: it should say "Super Al-Amin order log is running."

## Order emails (orders from the "Submit order" button)

Orders placed with the website's **Submit order** button are saved to the sheet and
emailed to `NOTIFY_EMAIL` at the top of `Code.gs` (Muhammad@alaminmarket.com).
WhatsApp and text orders aren't emailed, because they already arrive on the store phone.

**To switch emails on, or after any change to Code.gs:**
1. Open the sheet, then **Extensions > Apps Script**.
2. Replace everything with the new `Code.gs` and save.
3. **Deploy > Manage deployments**, click the pencil (Edit), set **Version** to
   **New version**, then **Deploy**. The link stays the same.
4. Google asks to allow the script to **send email as you**: click **Authorize access**
   and allow it.
5. Place a test order on the website with **Submit order** and check the email arrives.

Google allows about 100 of these emails a day on a free account.

**Order changes:** customers see a "Check your order" screen before sending. If they
change an order after sending it (within 12 hours), it's sent again with the same
order number, the email subject starts with "UPDATED", and the sheet's Channel column
says "Website (UPDATE)". Use the newest version.

## Everyday use

- Open the sheet on your phone with the Google Sheets app. New orders appear within
  seconds of being sent.
- **Text opt-ins:** the Customers tab shows who agreed to receive deals by text.
  When someone replies STOP, change their "Texts opt-in" to **No** and don't text them again.
- **Deleting a customer's information** (if they ask): delete their rows in all three tabs.
- **Keeping records for up to two years** (as the privacy notice says): once a year,
  delete rows older than two years.

## Notes

- Anyone with the web app link could send fake rows to the sheet. If that ever happens,
  repeat steps 4 to 7 to make a new link and paste the new one in.
- If you change `Code.gs` later, use **Deploy > Manage deployments > Edit > New version**
  so the link stays the same.

## Staff order page (alaminmarket.com/admin/)

An extra, private page that lists recent orders from this sheet, lets staff mark
each one Confirmed / Ready / Out for delivery / Done / Cancelled, and opens
WhatsApp or Messages on the phone with a ready-to-send note for the customer.
Order emails, WhatsApp, and text orders keep working exactly as before.

1. In `Code.gs`, set `ADMIN_PASSCODE` to your own passcode (8+ characters).
2. Paste the whole file into Extensions > Apps Script and click Save.
3. Deploy > Manage deployments > pencil (Edit) > Version: **New version** > Deploy.
   The link stays the same.
4. Open alaminmarket.com/admin/ and sign in with the passcode.

The page adds three columns to the Orders tab: Status, Final total, Status updated.
After 10 wrong passcodes the page locks for 15 minutes. To sign everyone out,
change the passcode and redeploy.

## Live chat (website chat box + staff Chats tab)

Every page has a "Questions?" chat button. Common questions (hours, address,
delivery, goat and veal days, prices, payment, halal, how to order) are answered
right away from site-config.js and meat-menu.js, so update those files and the
answers update too. Anything else, or "Talk to a person", is saved to a
**Chats** tab in this sheet, emailed to NOTIFY_EMAIL (at most once every 15
minutes per conversation), and shows on the staff page under **💬 Chats**, with
the same alarm as new orders. Staff replies appear in the customer's chat box.

To turn it on, paste the updated `Code.gs` into Extensions > Apps Script, keep
your own ADMIN_PASSCODE line, Save, then Deploy > Manage deployments > pencil
(Edit) > Version: **New version** > Deploy. Until then the Chats tab stays hidden
and questions for a person show "didn't go through, please call".

The privacy page says chats are kept up to 90 days: delete older rows from the
Chats tab now and then.

## Text message deals (Twilio)

Staff page → **📣 Send a deal by text** texts everyone in the Customers tab with
Texts opt-in = Yes. Every deal starts with "Super Al-Amin:" and ends with
"Reply STOP to opt out." (added automatically). Deals only go out 9 AM–8 PM,
the same deal can't be sent twice within 30 minutes, and each send is logged
in a **Deals** tab. New opt-ins (deals page, order checkbox, confirmation box)
get one welcome text. Nothing sends until Twilio approves the A2P campaign;
the staff page shows "Waiting for Twilio" until then and switches on by itself.

Replies: STOP / START update the Customers tab (Texts opt-in No / Yes) and
Twilio answers them. Any other reply shows up in the staff page Chats tab
("Text message"); replying there sends a text back.

Setup (once):
1. Cloudflare secret `TWILIO_MESSAGING_SID` = the Messaging Service SID (MG…).
2. Twilio → Messaging → Services → Super AL-Amin Deals → Integration →
   Incoming Messages: **Send a webhook**, Request URL
   `https://alaminmarket.com/api/sms-in` (HTTP POST). Save.
3. Paste the updated Code.gs (keep ADMIN_PASSCODE and CALL_SECRET), deploy a
   new version.
If the staff page still says "waiting" after Twilio emails that the campaign
is approved, set `SMS_FORCE_READY = true` in Code.gs and deploy again.

## Order printer on the store laptop

Every new order also goes into a **Printing** tab (only when `PRINT_KEY` is set).
The Windows app in `printer/` (download page: alaminmarket.com/printer/) checks
that tab every 15 seconds, prints new tickets kitchen-style (amount + item, cut,
packing/bags, notes) and marks them printed. Setup: `printer/README.md`.

- `PRINT_KEY` (line 32): a key only for the printer app. It can read new order
  tickets and nothing else. Keep it different from the passcode. `""` = off.
- Re-add it on line 32 every time you paste a new Code.gs (like the passcode and CALL_SECRET).

## Automatic updates (one-time setup)

After this, the script updates itself every hour from `backend/Code.gs` on GitHub
(same web address, new version) and emails NOTIFY_EMAIL when it does. The passcode,
CALL_SECRET and PRINT_KEY are saved inside the script, so they're never re-typed.

1. Turn on the Apps Script API: https://script.google.com/home/usersettings → Google Apps Script API → On.
2. In the order sheet's Apps Script: Project Settings (gear) → tick "Show appsscript.json manifest file in editor".
   Back in Editor, open `appsscript.json`, replace everything with `backend/appsscript.json`, Save.
3. Paste the newest `Code.gs`, put the passcode / CALL_SECRET / PRINT_KEY on their lines, Save.
4. Pick `setupAutoUpdate` in the function list → Run → allow access. The log says what was saved.

Stop it any time: run `stopAutoUpdate`. Status: Project Settings → Script properties
(LAST_UPDATE, LAST_UPDATE_ERROR).

## Menu tab (staff page): edit the website menu

Staff page → Menu: change prices, mark items sold out, add items and categories,
edit cut options, then Publish. `/api/menu` checks the staff passcode with the
order sheet (`menuAuth`), rewrites the categories list in `meat-menu.js` on
GitHub, and Cloudflare redeploys in about 2 minutes (the static-menu GitHub
Action refreshes the plain-HTML copy on the order page). Items with linked
choices (several combo blocks) keep their choices; prices and sold out still work.

One-time setup: a GitHub fine-grained token (this repository only,
Contents: Read and write) saved in Cloudflare Pages as the secret `GITHUB_TOKEN`.

## Walk-in tickets (staff page)

"🖨️ Print a walk-in ticket" on the staff page: pick items and cuts (or type
your own item and cut), press Print. The ticket goes to the order printer only;
it is not saved as an order and there are no calls or emails. Needs PRINT_KEY.

## Phone call reminders for new orders (Twilio)

When an order comes in (website, WhatsApp, or text), the store landline rings and reads the order
out: "New online order from Sara, for pickup today, 12 to 3 PM. Press 1 to
confirm." If nobody presses 1, it calls again every 5 minutes: 5 tries on the
landline, then 3 on the backup cell (424) 527-3540. Calls happen only while
the store is open; a late-night order rings at 10 AM. Marking the order on the
staff page also stops the calls. Every order is also emailed to the store as a backup.

1. Twilio (twilio.com): create an account, upgrade it (add a payment method;
   trial accounts play an extra message and can't be used here), and buy a
   local phone number with Voice.
2. Cloudflare > Workers & Pages > alaminmarket-website > Settings > Variables
   and Secrets. Add these as **Secrets** (Production and Preview):
   - `TWILIO_ACCOUNT_SID`  (starts with AC, on the Twilio console home page)
   - `TWILIO_AUTH_TOKEN`   (same page, click to show)
   - `TWILIO_FROM`         your Twilio number, like +13105550123
   - `CALL_SECRET`         any long random text, like a 30-letter password
   Then Deployments > latest > Retry deployment.
3. In `Code.gs`, set `CALL_SECRET` to the exact same text. Save.
4. In the Apps Script editor, pick `setupCallReminders` in the function menu,
   click Run, and approve the permissions. (Once only.)
5. Deploy > Manage deployments > Edit > New version > Deploy.
6. Optional test: pick `testCall` and click Run. The landline should ring.

Save the Twilio number in the store phones as "Online Order". The store's Twilio number is +1 (424) 622-3540 (Voice).
The Orders tab gains three columns: Call status, Call tries, Last call.
To turn calls off, set `CALL_SECRET = ""` in Code.gs and redeploy.
