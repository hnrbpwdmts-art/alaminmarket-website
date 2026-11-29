# Al-Amin Order Printer (store laptop)

A small Windows app that prints every new website order on the Star receipt
printer automatically. It runs in the background (green printer icon near the
clock), starts when Windows starts, and restarts itself within 5 minutes if it
is ever closed. Calls, texts, emails, chat and the staff order page keep
working exactly as before; printing is extra.

## What you need
- A Windows 10 or 11 laptop that stays at the store, plugged in, with internet.
- The Star printer added in Windows (Settings > Bluetooth & devices > Printers & scanners).
  For the Bluetooth TSP143IIIBI, install Star's TSP100 driver first (starmicronics.com > Support > TSP100III),
  then pair it in Windows Bluetooth (PIN 1234 if asked).
  A Bluetooth printer connects to one device at a time: if the Square iPad is
  using it, the laptop can't print to it at the same time.

## One-time setup
1. Apps Script: in the order sheet, Extensions > Apps Script. Paste the newest
   `backend/Code.gs`, put your passcode (line 22) and CALL_SECRET (line 26) back,
   and make up a print key on line 32, e.g. `var PRINT_KEY = "printAlAmin2026";`
   Deploy > Manage deployments > edit > Version: New version > Deploy.
2. On the laptop, open **alaminmarket.com/printer/** and download the zip.
3. Right-click the zip > **Extract All** > open the folder > double-click **Install**.
   If Windows says "Windows protected your PC": More info > Run anyway.
4. In the setup window: pick the printer (Bluetooth Star: the "COMx - Bluetooth printer (direct)" line,
   using the Outgoing port from Bluetooth settings > More Bluetooth settings > COM Ports), type the print key, press
   **Print a test ticket**, then **Save and start**.

## Everyday use
- Nothing to do. New orders print within about 15 seconds.
- Ticket missing or damaged? Double-click **Reprint an order** on the desktop
  (or click the green icon near the clock > REPRINT AN ORDER), tap the order, press REPRINT.
- Icon colors: green = working, orange = problem (a message pops up), gray = paused.

## Good to know
- The installer keeps the laptop from sleeping while plugged in (even with the
  lid closed). The screen can still turn off.
- After Windows restarts, someone must sign in to Windows for printing to start
  (or set the laptop to sign in automatically).
- Orders older than 24 hours never print, so turning the laptop on after a
  long break won't print a pile of old tickets.
- Remove it: double-click **Uninstall** in the extracted folder.
- Help: click the icon > Open log, and send a photo of it.
