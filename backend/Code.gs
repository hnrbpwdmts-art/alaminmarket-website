/**
 * Super Al-Amin: saves online meat orders to this Google Sheet.
 * Setup steps are in backend/README.md. Paste this whole file into
 * Extensions > Apps Script in your orders Google Sheet.
 *
 * Every order (website, WhatsApp, and text) is also emailed to NOTIFY_EMAIL
 * below, as a backup in case nobody is near the store phone.
 *
 * Tabs created automatically:
 *   Orders     one row per order
 *   Items      one row per item (best for "what sells" research)
 *   Customers  one row per phone number: first/last order, order count, opt-in
 *   Printing   order tickets for the order printer app (only when PRINT_KEY is set)
 */

// Website orders are emailed here. Separate several addresses with commas.
var NOTIFY_EMAIL = "Muhammad@alaminmarket.com";

// Passcode for the staff order page (alaminmarket.com/admin/).
// Change it to your own: at least 8 characters, letters and numbers.
// Leave it as "" to turn the order page off.
var ADMIN_PASSCODE = "";

// Phone call reminders for new website orders (needs Twilio; see backend/README.md).
// CALL_SECRET must be the same text as CALL_SECRET in Cloudflare. "" = calls off.
var CALL_SECRET = "";
var CALL_URL = "https://alaminmarket.com/api/call-order";

// Order printer app on the store laptop (see printer/README.md).
// Make up a key (at least 8 letters/numbers, different from the passcode),
// put it here, and type the same key into the printer app once. "" = printing off.
var PRINT_KEY = "";

// Automatic updates (see backend/README.md, "Automatic updates"): the three secret
// values above are saved inside the script by setupAutoUpdate(), so they can stay ""
// here and every update keeps them.
(function () {
  try {
    var saved = PropertiesService.getScriptProperties();
    ADMIN_PASSCODE = ADMIN_PASSCODE || saved.getProperty("ADMIN_PASSCODE") || "";
    CALL_SECRET = CALL_SECRET || saved.getProperty("CALL_SECRET") || "";
    PRINT_KEY = PRINT_KEY || saved.getProperty("PRINT_KEY") || "";
  } catch (e) { /* properties unavailable: use the lines above */ }
})();
var UPDATE_URL = "https://raw.githubusercontent.com/hnrbpwdmts-art/alaminmarket-website/main/backend/Code.gs";
var WEBAPP_ID = "AKfycby6T80ltjKTV6QB8qJdACKgMUqqd8JmxJ3Dn1SM1lIZ0UjAnUIwPqDmZDysoaJ-v14r"; // the order sheet's web address (don't change)
var SMS_URL = "https://alaminmarket.com/api/sms";        // texts (deals, welcome, replies) go through here
var SMS_FORCE_READY = false;     // texting turns on by itself when Twilio approves the campaign; set true only if the staff page still says "waiting" after approval
var DEAL_HOURS = [9, 20];        // deals only go out between 9 AM and 8 PM (store time)
var WELCOME_TEXT = "Super Al-Amin Halal Market: Thanks for signing up for deals! We're at 18220 Prairie Ave, Torrance. Open daily 10AM-8PM. Call (310) 538-1188. Order online: alaminmarket.com/order. About 2-4 msgs/month. Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
var CALL_EVERY_MINUTES = 5;   // wait between calls
var CALL_LANDLINE_TRIES = 5;  // store landline first...
var CALL_CELL_TRIES = 3;      // ...then the backup cell phone
var CALL_CHANNELS = ["Website", "WhatsApp", "Text"]; // remove a channel to stop its calls
// Calls only happen while the store is open (store time, 24-hour clock)
var CALL_HOURS = ["Mo-Th 10:00-20:00", "Fr 10:00-12:15", "Fr 13:15-20:00", "Sa-Su 10:00-20:00"];

var ORDER_HEADERS = ["Sent at", "Order #", "Channel", "Pickup/Delivery", "Pickup date", "Time", "Name", "Phone",
  "Address", "Items", "Item count", "Estimated total", "All items priced", "Notes",
  "Texts opt-in", "Opt-in wording", "Source", "Device", "Status", "Final total", "Status updated",
  "Call status", "Call tries", "Last call"];
// Order statuses used by the staff order page
var CHAT_HEADERS = ["Time", "Chat ID", "From", "Name", "Phone", "Message", "Page"];
var CHAT_EMAIL_EVERY_MINUTES = 15; // email the store about a chat at most this often (per chat)
var STATUSES = ["New", "Confirmed", "Ready", "Out for delivery", "Done", "Cancelled"];
var ITEM_HEADERS = ["Sent at", "Order #", "Category", "Item", "Choices", "Special request",
  "Amount", "Unit", "Price", "Price per", "Estimate"];
var CUSTOMER_HEADERS = ["Phone", "Name", "First order", "Last order", "Orders", "Texts opt-in",
  "Opt-in date", "Opt-in wording", "Email", "Signed up from", "Opted out"];
var DEAL_HEADERS = ["Time", "Message", "Recipients", "Sent", "Failed", "Test", "Failures"];
var PRINT_HEADERS = ["Time", "Order #", "Channel", "Pickup/Delivery", "Day", "Time slot", "Name", "Update", "Ticket", "Printed"];

function doPost(e) {
  var parsed = null;
  try { parsed = JSON.parse(e.postData.contents); } catch (err) { /* not JSON */ }
  if (parsed && parsed.admin) return adminRequest(parsed);
  if (parsed && parsed.callAck) return callAck(parsed);
  if (parsed && parsed.chat) return chatRequest(parsed);
  if (parsed && parsed.subscribe) return subscribe(parsed);
  if (parsed && parsed.smsIn) return smsIn(parsed);
  if (parsed && parsed.printer) return printerRequest(parsed);
  if (parsed && parsed.dealImageGet) return dealImageGet(parsed);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse(e.postData.contents);
    if (!d || !d.orderNumber || !Array.isArray(d.items)) return reply("ignored");
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var when = d.sentAt ? new Date(d.sentAt) : new Date();
    var phone = cleanPhone(d.phone);

    var itemsText = d.items.map(function (it) {
      return it.item + " (" + it.choices + ") " + it.qty + (it.unit === "lb" ? " lb" : "");
    }).join("; ");

    var orders = sheet(ss, "Orders", ORDER_HEADERS);
    ensureHeaders(orders, ORDER_HEADERS);
    orders.appendRow([
      when, d.orderNumber, d.channel + (d.update ? " (UPDATE)" : ""), d.mode, d.date || d.day, d.time, safe(d.name), asText(phone),
      safe(d.address), safe(itemsText), d.itemCount, d.estimatedTotal, d.allPriced ? "Yes" : "No",
      safe(d.notes), d.marketingOptIn ? "Yes" : "No", safe(d.optInText), safe(d.source), d.device
    ]);
    if (CALL_SECRET && CALL_CHANNELS.indexOf(d.channel) > -1) startCalls(orders, d.orderNumber);
    if (PRINT_KEY) { try { queueTicket(ss, d, when, phone, itemsText); } catch (printErr) { /* printing is a bonus */ } }

    var itemSheet = sheet(ss, "Items", ITEM_HEADERS);
    d.items.forEach(function (it) {
      itemSheet.appendRow([when, d.orderNumber, it.category, safe(it.item), safe(it.choices),
        safe(it.special), it.qty, it.unit, it.price, it.priceUnit, it.estimate]);
    });

    // An update to an order already sent doesn't count as a new order
    if (phone && !d.update) updateCustomer(sheet(ss, "Customers", CUSTOMER_HEADERS), phone, d, when);

    // Email alert for every order (website, WhatsApp, and text) as a backup
    if (d.notify && NOTIFY_EMAIL) {
      try { emailOrder(d, phone); return reply("ok emailed"); }
      catch (mailErr) { return reply("ok email-failed"); }
    }
    return reply("ok");
  } catch (err) {
    return reply("error");
  } finally {
    lock.releaseLock();
  }
}

function emailOrder(d, phone) {
  var digits = phone.replace(/\D/g, "");
  var name = String(d.name || "").slice(0, 80);
  var via = d.channel === "WhatsApp" ? "WhatsApp" : d.channel === "Text" ? "text" : "website";
  var subject = (d.update ? "UPDATED " + via + " order " : "New " + via + " order ") + d.orderNumber + " – " + name + " (" +
    (d.mode === "delivery" ? "Delivery" : "Pickup") + " " + (d.day || "") + ", " + (d.time || "") + ")";
  var body = String(d.message || "").slice(0, 6000);
  if (d.update) body = "This REPLACES the earlier version of order " + d.orderNumber + ". Use this one.\n\n" + body;
  if (via !== "website") body = "The customer chose to send this order by " + via + ". It should also arrive on the store " +
    (via === "WhatsApp" ? "WhatsApp" : "phone as a text") + ". If it doesn't, the customer may not have pressed send, so please call them to check.\n\n" + body;
  var links = phone ? '<p style="font-size:16px">Contact ' + esc(name) + ': ' +
    '<a href="tel:' + phone + '">Call</a> &nbsp;·&nbsp; ' +
    '<a href="sms:' + phone + '">Text</a> &nbsp;·&nbsp; ' +
    '<a href="https://wa.me/' + digits + '">WhatsApp</a></p>' : "";
  MailApp.sendEmail({
    to: NOTIFY_EMAIL,
    subject: subject,
    body: body + (phone ? "\n\nCustomer phone: " + phone : ""),
    htmlBody: links + '<pre style="font-family:inherit;font-size:15px;white-space:pre-wrap">' + esc(body) + "</pre>" +
      '<p style="color:#666;font-size:13px">Saved to the Orders tab of your order sheet.</p>',
    name: "Super Al-Amin Website"
  });
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// A quick check that the link works: opening it in a browser shows this.
function doGet() { return reply("Super Al-Amin order log is running."); }

function updateCustomer(sh, phone, d, when) {
  var values = sh.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][0]).replace(/^'/, "") === phone) {
      var row = r + 1;
      sh.getRange(row, 2).setValue(safe(d.name));
      if (!values[r][2]) sh.getRange(row, 3).setValue(when);   // signed up for deals before ordering
      sh.getRange(row, 4).setValue(when);
      sh.getRange(row, 5).setValue((Number(values[r][4]) || 0) + 1);
      // Opting in is recorded; it is never switched off here. Remove a number
      // by hand (change "Yes" to "No") when someone replies STOP.
      if (d.marketingOptIn && values[r][5] !== "Yes") {
        sh.getRange(row, 6, 1, 3).setValues([["Yes", when, safe(d.optInText)]]);
        welcomeText(phone);
      }
      return;
    }
  }
  sh.appendRow([asText(phone), safe(d.name), when, when, 1, d.marketingOptIn ? "Yes" : "No",
    d.marketingOptIn ? when : "", d.marketingOptIn ? safe(d.optInText) : ""]);
  if (d.marketingOptIn) welcomeText(phone);
}

function sheet(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold");
  }
  return sh;
}

// Phone numbers stored as text like +13105550123 so Sheets doesn't turn them into math
function cleanPhone(p) {
  var digits = String(p || "").replace(/\D/g, "");
  if (digits.length === 10) digits = "1" + digits;
  return digits ? "+" + digits : "";
}

function asText(phone) { return phone ? "'" + phone : ""; }

// Stop text that starts with = + - @ from being treated as a formula
function safe(v) {
  var s = v == null ? "" : String(v).slice(0, 1000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function reply(text) { return ContentService.createTextOutput(text); }

// Older sheets: add any new column titles (like Status) to the end of the header row
function ensureHeaders(sh, headers) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var have = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var missing = headers.filter(function (h) { return have.indexOf(h) === -1; });
  if (missing.length) {
    sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight("bold");
  }
}

/* ---------------- Staff order page (alaminmarket.com/admin/) ---------------- */

function jsonReply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function adminRequest(d) {
  if (!ADMIN_PASSCODE || ADMIN_PASSCODE.length < 8) return jsonReply({ ok: false, error: "not_set" });
  // After 10 wrong passcodes, the page is locked for 15 minutes
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get("adminFails") || 0);
  if (fails >= 10) return jsonReply({ ok: false, error: "locked" });
  if (String(d.passcode || "") !== ADMIN_PASSCODE) {
    cache.put("adminFails", String(fails + 1), 900);
    return jsonReply({ ok: false, error: "wrong_passcode" });
  }
  try {
    if (d.action === "list") return jsonReply({ ok: true, orders: listOrders(Number(d.days) || 14), statuses: STATUSES });
    if (d.action === "status") return jsonReply(setStatus(d));
    if (d.action === "chats") return jsonReply({ ok: true, chats: listChats(Number(d.days) || 3) });
    if (d.action === "chatReply") return jsonReply(chatReply(d));
    if (d.action === "dealInfo") return jsonReply(dealInfo());
    if (d.action === "addSubscriber") return jsonReply(staffAddSubscriber(d));
    if (d.action === "menuAuth") return jsonReply({ ok: true });   // /api/menu checks the passcode this way
    if (d.action === "sendDeal") return jsonReply(sendDeal(d));
    if (d.action === "dealImage") return jsonReply(dealImageSave(d));
    if (d.action === "quickPrint") return jsonReply(quickPrint(d.order || {}));
    if (d.action === "ticketStatus") return jsonReply(ticketStatus(d.ids));
    if (d.action === "walkins") return jsonReply({ ok: true, walkins: listWalkins(Number(d.days) || 2) });
    return jsonReply({ ok: true });
  } catch (err) {
    return jsonReply({ ok: false, error: "server", detail: String(err).slice(0, 200) });
  }
}

function colMap(sh) {
  var head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
  var m = {};
  head.forEach(function (h, i) { m[h] = i; });
  return m;
}

function isoDay(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, "yyyy-MM-dd");
  var s = String(v || "");
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : "";
}

// Recent orders (newest version of each order number), for the staff page
function listOrders(days) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName("Orders");
  if (!sh || sh.getLastRow() < 2) return [];
  ensureHeaders(sh, ORDER_HEADERS);
  var tz = ss.getSpreadsheetTimeZone() || "America/Los_Angeles";
  var c = colMap(sh);
  var first = Math.max(2, sh.getLastRow() - 1500);
  var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, sh.getLastColumn()).getValues();
  var today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  var since = new Date(Date.now() - Math.min(Math.max(days, 1), 60) * 86400000);
  var byNum = {}, order = [];
  rows.forEach(function (r) {
    var num = String(r[c["Order #"]] || "");
    if (!num) return;
    var sent = r[c["Sent at"]] instanceof Date ? r[c["Sent at"]] : new Date(r[c["Sent at"]]);
    var pickup = isoDay(r[c["Pickup date"]], tz);
    if (!(sent >= since) && !(pickup && pickup >= today)) return;
    var channel = String(r[c["Channel"]] || "");
    var prev = byNum[num];
    var o = {
      num: num,
      sentAt: isNaN(sent) ? "" : sent.toISOString(),
      channel: channel.replace(" (UPDATE)", ""),
      updated: (prev ? prev.updated : false) || channel.indexOf("(UPDATE)") > -1,
      mode: String(r[c["Pickup/Delivery"]] || ""),
      date: pickup,
      dayText: pickup ? "" : String(r[c["Pickup date"]] || ""),
      time: String(r[c["Time"]] || ""),
      name: String(r[c["Name"]] || ""),
      phone: String(r[c["Phone"]] || "").replace(/^'/, ""),
      address: String(r[c["Address"]] || ""),
      items: String(r[c["Items"]] || ""),
      itemCount: r[c["Item count"]],
      estimate: r[c["Estimated total"]],
      notes: String(r[c["Notes"]] || ""),
      status: String(r[c["Status"]] || "") || "New",
      finalTotal: r[c["Final total"]] === "" || r[c["Final total"]] == null ? "" : r[c["Final total"]],
      statusAt: r[c["Status updated"]] instanceof Date ? r[c["Status updated"]].toISOString() : "",
      callStatus: String(r[c["Call status"]] || "")
    };
    // A later "UPDATE" row replaces the earlier one and needs a fresh look
    if (prev && channel.indexOf("(UPDATE)") > -1 && !String(r[c["Status"]] || "")) o.status = "New";
    if (!prev) order.push(num);
    byNum[num] = o;
  });
  return order.map(function (n) { return byNum[n]; }).reverse();
}

function setStatus(d) {
  var status = String(d.status || "");
  if (STATUSES.indexOf(status) === -1) return { ok: false, error: "bad_status" };
  var num = String(d.order || "");
  if (!/^[A-Z]{0,3}\d{4}-\d{3}$/.test(num)) return { ok: false, error: "bad_order" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName("Orders");
    if (!sh) return { ok: false, error: "no_sheet" };
    ensureHeaders(sh, ORDER_HEADERS);
    var c = colMap(sh), last = sh.getLastRow(), found = 0, now = new Date();
    var nums = sh.getRange(2, c["Order #"] + 1, Math.max(last - 1, 1), 1).getValues();
    var total = d.finalTotal === "" || d.finalTotal == null ? null : Number(d.finalTotal);
    for (var i = 0; i < nums.length; i++) {
      if (String(nums[i][0]) !== num) continue;
      var row = i + 2;
      sh.getRange(row, c["Status"] + 1).setValue(status);
      sh.getRange(row, c["Status updated"] + 1).setValue(now);
      if (total != null && !isNaN(total)) sh.getRange(row, c["Final total"] + 1).setValue(total);
      // Staff looked at it on the order page: no more reminder calls
      if (status !== "New" && String(sh.getRange(row, c["Call status"] + 1).getValue()) === "Calling") {
        sh.getRange(row, c["Call status"] + 1).setValue("Seen on order page");
      }
      found++;
    }
    return found ? { ok: true, status: status, statusAt: now.toISOString() } : { ok: false, error: "not_found" };
  } finally {
    lock.releaseLock();
  }
}


/* ---------------- Phone call reminders for new orders ---------------- */
/* How it works: a new website order is marked "Calling". checkCalls() runs
   every minute (set up once with setupCallReminders). While the store is open
   it rings the landline every few minutes, then the backup cell, until someone
   presses 1 on the call or marks the order on the staff page. */

function startCalls(sh, num) {
  ensureHeaders(sh, ORDER_HEADERS);
  var c = colMap(sh), last = sh.getLastRow();
  // An updated order replaces any earlier call for the same order number
  var nums = sh.getRange(2, c["Order #"] + 1, Math.max(last - 2, 1), 1).getValues();
  for (var i = 0; i < nums.length && i + 2 < last; i++) {
    if (String(nums[i][0]) === String(num) && String(sh.getRange(i + 2, c["Call status"] + 1).getValue()) === "Calling") {
      sh.getRange(i + 2, c["Call status"] + 1).setValue("Replaced by update");
    }
  }
  sh.getRange(last, c["Call status"] + 1, 1, 2).setValues([["Calling", 0]]);
  PropertiesService.getScriptProperties().setProperty("callsPending", "1");
}

function callAck(d) {
  if (!CALL_SECRET || String(d.secret || "") !== CALL_SECRET) return reply("forbidden");
  var num = String(d.order || "");
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Orders");
    if (!sh) return reply("ok none");
    ensureHeaders(sh, ORDER_HEADERS);
    var c = colMap(sh), last = sh.getLastRow(), found = 0;
    var nums = sh.getRange(2, c["Order #"] + 1, Math.max(last - 1, 1), 1).getValues();
    for (var i = 0; i < nums.length; i++) {
      if (String(nums[i][0]) !== num) continue;
      if (String(sh.getRange(i + 2, c["Call status"] + 1).getValue()) === "Calling") {
        sh.getRange(i + 2, c["Call status"] + 1).setValue("Confirmed by phone");
        sh.getRange(i + 2, c["Last call"] + 1).setValue(new Date());
      }
      found++;
    }
    return reply(found ? "ok call-confirmed" : "ok none");
  } finally {
    lock.releaseLock();
  }
}

function storeOpenNow(now) {
  now = now || new Date();
  var parts = Utilities.formatDate(now, "America/Los_Angeles", "u HH:mm").split(" ");
  var dayNum = Number(parts[0]) % 7;           // 1=Mon ... 7=Sun -> 0=Sun
  var hm = parts[1].split(":"), mins = Number(hm[0]) * 60 + Number(hm[1]);
  var DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  return CALL_HOURS.some(function (line) {
    var m = /^([A-Z][a-z])(?:-([A-Z][a-z]))?\s+(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(line);
    if (!m) return false;
    var a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a, inDays = false;
    for (var d = a; ; d = (d + 1) % 7) { if (d === dayNum) inDays = true; if (d === b) break; }
    var open = Number(m[3]) * 60 + Number(m[4]), close = Number(m[5]) * 60 + Number(m[6]);
    return inDays && mins >= open && mins < close;
  });
}

function spokenDay(v) {
  var tz = "America/Los_Angeles";
  var iso = isoDay(v, tz);
  if (!iso) return String(v || "");
  var today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  var tomorrow = Utilities.formatDate(new Date(Date.now() + 86400000), tz, "yyyy-MM-dd");
  if (iso === today) return "today";
  if (iso === tomorrow) return "tomorrow";
  var p = iso.split("-");
  return Utilities.formatDate(new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12), tz, "EEEE, MMMM d");
}

// Runs every minute (see setupCallReminders)
function checkCalls() {
  if (!CALL_SECRET) return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("callsPending") !== "1") return;   // nothing waiting: quick exit
  if (!storeOpenNow()) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Orders");
    if (!sh || sh.getLastRow() < 2) { props.deleteProperty("callsPending"); return; }
    ensureHeaders(sh, ORDER_HEADERS);
    var c = colMap(sh), first = Math.max(2, sh.getLastRow() - 500);
    var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, sh.getLastColumn()).getValues();
    var now = new Date(), waiting = 0, placed = false, maxTries = CALL_LANDLINE_TRIES + CALL_CELL_TRIES;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], row = first + i;
      if (String(r[c["Call status"]]) !== "Calling") continue;
      var tries = Number(r[c["Call tries"]]) || 0;
      var lastCall = r[c["Last call"]] instanceof Date ? r[c["Last call"]] : null;
      var sent = r[c["Sent at"]] instanceof Date ? r[c["Sent at"]] : new Date(r[c["Sent at"]]);
      var staffStatus = String(r[c["Status"]] || "");
      if (staffStatus && staffStatus !== "New") { sh.getRange(row, c["Call status"] + 1).setValue("Seen on order page"); continue; }
      if (now - sent > 24 * 3600000) { sh.getRange(row, c["Call status"] + 1).setValue("Expired"); continue; }
      if (tries >= maxTries) { sh.getRange(row, c["Call status"] + 1).setValue("No answer"); continue; }
      waiting++;
      if (lastCall && now - lastCall < CALL_EVERY_MINUTES * 60000 - 20000) continue;
      if (placed) continue;   // one call per minute, so calls don't hit a busy line
      placed = true;
      var res = UrlFetchApp.fetch(CALL_URL, {
        method: "post", contentType: "application/json", muteHttpExceptions: true,
        payload: JSON.stringify({
          secret: CALL_SECRET, order: String(r[c["Order #"]]), name: String(r[c["Name"]] || ""),
          mode: String(r[c["Pickup/Delivery"]] || ""), day: spokenDay(r[c["Pickup date"]]), time: String(r[c["Time"]] || ""),
          update: String(r[c["Channel"]] || "").indexOf("(UPDATE)") > -1,
          channel: String(r[c["Channel"]] || "").replace(" (UPDATE)", ""),
          attempt: tries + 1, to: tries < CALL_LANDLINE_TRIES ? "landline" : "cell"
        })
      });
      sh.getRange(row, c["Call tries"] + 1, 1, 2).setValues([[tries + 1, now]]);
      if (res.getResponseCode() === 503) { sh.getRange(row, c["Call status"] + 1).setValue("Calls not set up"); waiting--; }
    }
    if (!waiting) props.deleteProperty("callsPending");
  } finally {
    lock.releaseLock();
  }
}

// Run this ONCE from the Apps Script editor (select it, click Run, approve).
function setupCallReminders() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "checkCalls") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("checkCalls").timeBased().everyMinutes(1).create();
  return "Call reminders are on.";
}

// Optional: run from the editor to ring the store landline once with a test order.
function testCall() {
  var res = UrlFetchApp.fetch(CALL_URL, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ secret: CALL_SECRET, order: "T0000-123", name: "Test customer", mode: "pickup", day: "today", time: "3–5 PM", attempt: 1, to: "landline" })
  });
  Logger.log(res.getResponseCode() + " " + res.getContentText());
}

/* ---------------------------------------------------------------------
   LIVE CHAT
   Customers' questions from the website chat box are saved in the "Chats"
   tab. The staff page shows them and staff replies are saved there too.
   The website answers common questions by itself; only questions for a
   person reach this sheet.
   --------------------------------------------------------------------- */
var CHAT_ID_RE = /^[a-z0-9]{20,40}$/;

function chatSheet() { return sheet(SpreadsheetApp.getActiveSpreadsheet(), "Chats", CHAT_HEADERS); }

// Rows for one chat, oldest first
function chatRows(sh, id) {
  if (sh.getLastRow() < 2) return [];
  var found = sh.getRange(2, 2, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findAll();
  return found.map(function (cell) { return sh.getRange(cell.getRow(), 1, 1, CHAT_HEADERS.length).getValues()[0]; });
}

function chatMessage(r) {
  return { at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), from: String(r[2]), text: String(r[5]).replace(/^'/, "") };
}

// From the website (through /api/chat): send a message or check for replies
function chatRequest(d) {
  var id = String(d.chatId || "");
  if (!CHAT_ID_RE.test(id)) return jsonReply({ ok: false, error: "bad_chat" });
  var sh = chatSheet();
  if (d.action === "send") {
    var text = String(d.text || "").trim().slice(0, 1000);
    if (!text) return jsonReply({ ok: false, error: "empty" });
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var phone = cleanPhone(d.phone);
      sh.appendRow([new Date(), id, "Customer", safe(String(d.name || "").slice(0, 60)), asText(phone), safe(text), safe(String(d.page || "").slice(0, 100))]);
    } finally { lock.releaseLock(); }
    emailChat(id, d, text);
  }
  var rows = chatRows(sh, id), after = Math.max(Number(d.after) || 0, 0);
  return jsonReply({ ok: true, count: rows.length, messages: rows.slice(after).map(chatMessage) });
}

// One email per chat every CHAT_EMAIL_EVERY_MINUTES, so a back-and-forth doesn't flood the inbox
function emailChat(id, d, text) {
  if (!NOTIFY_EMAIL) return;
  var cache = CacheService.getScriptCache(), key = "chatMail" + id;
  if (cache.get(key)) return;
  cache.put(key, "1", CHAT_EMAIL_EVERY_MINUTES * 60);
  var name = String(d.name || "").slice(0, 60) || "A customer", phone = cleanPhone(d.phone);
  try {
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: "New chat question from " + name,
      body: name + " asked on the website chat:\n\n" + text + "\n\n" + (phone ? "Phone: " + phone + "\n\n" : "") +
        "Reply on the staff page: https://alaminmarket.com/admin/ (Chats tab)",
      htmlBody: "<p><strong>" + esc(name) + "</strong> asked on the website chat:</p>" +
        '<p style="font-size:16px;white-space:pre-wrap">' + esc(text) + "</p>" +
        (phone ? '<p>Phone: <a href="tel:' + phone + '">' + phone + "</a> · <a href=\"sms:" + phone + '">Text</a></p>' : "") +
        '<p><a href="https://alaminmarket.com/admin/">Reply on the staff page</a> (Chats tab)</p>',
      name: "Super Al-Amin Website"
    });
  } catch (e) { /* email limit reached; the chat is still saved */ }
}

// Staff page: chats from the last few days, newest first
function listChats(days) {
  var sh = chatSheet();
  if (sh.getLastRow() < 2) return [];
  var since = Date.now() - days * 86400000;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, CHAT_HEADERS.length).getValues();
  var byId = {}, order = [];
  rows.forEach(function (r) {
    var t = r[0] instanceof Date ? r[0].getTime() : Date.parse(r[0]);
    if (!(t >= since)) return;
    var id = String(r[1]);
    if (!byId[id]) { byId[id] = { id: id, name: "", phone: "", page: "", messages: [] }; order.push(id); }
    var c = byId[id];
    if (r[2] === "Customer") {
      if (r[3]) c.name = String(r[3]).replace(/^'/, "");
      if (r[4]) c.phone = String(r[4]).replace(/^'/, "");
      if (r[6]) c.page = String(r[6]).replace(/^'/, "");
    }
    c.messages.push(chatMessage(r));
  });
  return order.map(function (id) { return byId[id]; }).sort(function (a, b) {
    return b.messages[b.messages.length - 1].at.localeCompare(a.messages[a.messages.length - 1].at);
  });
}

function chatReply(d) {
  var id = String(d.chatId || ""), text = String(d.text || "").trim().slice(0, 1000);
  if (!CHAT_ID_RE.test(id) || !text) return { ok: false, error: "bad_reply" };
  var sh = chatSheet();
  if (!chatRows(sh, id).length) return { ok: false, error: "no_chat" };
  var smsTo = smsChatPhone(id);
  if (smsTo) {   // the customer texted us: reply by text
    var res = smsSend([smsTo], text);
    if (!res.sent) return { ok: false, error: "sms_failed", detail: (res.failures[0] || {}).error || res.error || "" };
  }
  sh.appendRow([new Date(), id, "Store", "", "", safe(text), ""]);
  return { ok: true, at: new Date().toISOString() };
}

/* ---------------------------------------------------------------------
   DEALS SIGN-UP (alaminmarket.com/deals/)
   Saves the customer to the "Customers" tab with Texts opt-in = Yes, the
   date and the exact wording they agreed to (keep these: Twilio and phone
   carriers can ask for proof of consent). When someone replies STOP, change
   their "Texts opt-in" to "No".
   --------------------------------------------------------------------- */
function subscribe(d) { return jsonReply(subscribeCore(d)); }

// Staff page: add a customer who agreed in the store (or on a paper sheet / by phone)
function staffAddSubscriber(d) {
  var how = ["In store", "Paper sign-up sheet", "Phone call"].indexOf(d.how) > -1 ? d.how : "In store";
  return subscribeCore({ phone: d.phone, name: d.name, agree: d.agree, staff: true, source: "Staff added (" + how + ")",
    optInText: "Staff confirmed the customer agreed to deal texts (" + how + "), entered on the staff page." });
}

function subscribeCore(d) {
  var phone = cleanPhone(d.phone);
  if (phone.replace(/\D/g, "").length !== 11) return { ok: false, error: "bad_phone" };
  if (!d.agree) return { ok: false, error: "no_consent" };
  var email = String(d.email || "").trim().slice(0, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) email = "";
  var ss = SpreadsheetApp.getActiveSpreadsheet(), when = new Date();
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  var already = false;
  try {
    var sh = sheet(ss, "Customers", CUSTOMER_HEADERS);
    ensureHeaders(sh, CUSTOMER_HEADERS);
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var col = function (h) { return head.indexOf(h) + 1; };
    var values = sh.getDataRange().getValues(), row = 0;
    for (var r = 1; r < values.length; r++) if (String(values[r][0]).replace(/^'/, "") === phone) { row = r + 1; break; }
    if (!row) {
      sh.appendRow([asText(phone), safe(String(d.name || "").slice(0, 60)), "", "", 0]);
      row = sh.getLastRow();
    } else {
      already = values[row - 1][col("Texts opt-in") - 1] === "Yes";
      // Someone who replied STOP must text START themselves; staff can't re-add them
      if (d.staff && !already && col("Opted out") > 0 && String(values[row - 1][col("Opted out") - 1] || "")) return { ok: false, error: "opted_out" };
      if (d.name && !values[row - 1][1]) sh.getRange(row, 2).setValue(safe(String(d.name).slice(0, 60)));
    }
    sh.getRange(row, col("Texts opt-in")).setValue("Yes");
    sh.getRange(row, col("Opt-in date")).setValue(when);
    sh.getRange(row, col("Opt-in wording")).setValue(safe(String(d.optInText || "").slice(0, 400)));
    if (email) sh.getRange(row, col("Email")).setValue(safe(email));
    sh.getRange(row, col("Signed up from")).setValue(safe(String(d.source || "Deals page").slice(0, 60)));
  } finally { lock.releaseLock(); }
  if (!already) welcomeText(phone);
  return { ok: true, already: already };
}

/* ---------------------------------------------------------------------
   TEXT MESSAGES (Twilio, through alaminmarket.com/api/sms)
   - Staff page "Send a deal": texts everyone with Texts opt-in = Yes.
   - New opt-ins get one welcome text.
   - STOP / START replies update the Customers tab; other replies show up in
     the staff page Chats tab, and staff replies go back as texts.
   Nothing is sent until Twilio approves the A2P campaign.
   --------------------------------------------------------------------- */
function smsPost(payload) {
  if (!CALL_SECRET) return { ok: false, error: "not_set" };
  payload.secret = CALL_SECRET;
  try {
    var res = UrlFetchApp.fetch(SMS_URL, { method: "post", contentType: "application/json", muteHttpExceptions: true, payload: JSON.stringify(payload) });
    return JSON.parse(res.getContentText());
  } catch (e) { return { ok: false, error: "unreachable" }; }
}
function smsStatus() {
  if (SMS_FORCE_READY) return { ready: true, status: "approved" };
  var cache = CacheService.getScriptCache(), hit = cache.get("smsStatus");
  if (hit) return JSON.parse(hit);
  var r = smsPost({ action: "status" });
  var st = r && r.ok ? { ready: !!r.ready, status: r.status || "unknown" } : { ready: false, status: (r && r.error) || "unknown" };
  cache.put("smsStatus", JSON.stringify(st), st.ready ? 3600 : 300);   // ask Twilio at most every 5 min (hourly once approved)
  return st;
}
function smsStatusUncached() {
  var r = smsPost({ action: "status" });
  return r && r.ok ? { ready: !!r.ready, status: r.status || "unknown" } : { ready: false, status: (r && r.error) || "unknown" };
}
// Sends in batches of 40; returns { sent, failed, failures: [{ to, error }] }
function smsSend(numbers, body, mediaUrl) {
  var out = { sent: 0, failed: 0, failures: [] };
  for (var i = 0; i < numbers.length; i += 40) {
    var batch = numbers.slice(i, i + 40);
    var payload = { action: "send", to: batch, body: body };
    if (mediaUrl) payload.mediaUrl = mediaUrl;
    var r = smsPost(payload);
    if (!r || !r.ok || !r.results) {
      out.failed += batch.length; out.error = (r && r.error) || "send_failed";
      batch.forEach(function (n) { out.failures.push({ to: n, error: out.error }); });
      continue;
    }
    r.results.forEach(function (x) { if (x.ok) out.sent++; else { out.failed++; out.failures.push({ to: x.to, error: x.error }); } });
  }
  return out;
}
function welcomeText(phone) {
  try { if (phone && smsStatus().ready) smsSend([phone], WELCOME_TEXT); } catch (e) { /* never block a sign-up or order */ }
}

function customersSheet() {
  var sh = sheet(SpreadsheetApp.getActiveSpreadsheet(), "Customers", CUSTOMER_HEADERS);
  ensureHeaders(sh, CUSTOMER_HEADERS);
  return sh;
}
function optedInNumbers() {
  var sh = customersSheet();
  if (sh.getLastRow() < 2) return [];
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), opt = head.indexOf("Texts opt-in");
  var seen = {}, list = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach(function (r) {
    var p = String(r[0]).replace(/^'/, "");
    if (r[opt] === "Yes" && /^\+1[2-9]\d{9}$/.test(p) && !seen[p]) { seen[p] = 1; list.push(p); }
  });
  return list;
}

// Every deal starts with the store name and ends with opt-out help (carrier rules)
function dealBody(text) {
  var t = String(text || "").replace(/\s+$/, "");
  if (!/^super al-amin/i.test(t)) t = "Super Al-Amin: " + t;
  if (!/\bstop\b/i.test(t)) t += " Reply STOP to opt out.";
  return t;
}
function dealSheet() { var sh = sheet(SpreadsheetApp.getActiveSpreadsheet(), "Deals", DEAL_HEADERS); ensureHeaders(sh, DEAL_HEADERS); return sh; }
function storeHour() { return Number(Utilities.formatDate(new Date(), "America/Los_Angeles", "H")); }

function dealInfo() {
  var st = SMS_FORCE_READY ? smsStatus() : smsStatusUncached(), sh = dealSheet(), history = [];
  if (!SMS_FORCE_READY) CacheService.getScriptCache().put("smsStatus", JSON.stringify(st), st.ready ? 3600 : 300);
  if (sh.getLastRow() > 1) {
    var n = Math.min(10, sh.getLastRow() - 1);
    history = sh.getRange(sh.getLastRow() - n + 1, 1, n, 6).getValues().reverse().map(function (r) {
      return { at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), text: String(r[1]).replace(/^'/, ""), recipients: r[2], sent: r[3], failed: r[4], test: r[5] === "Yes" };
    });
  }
  var h = storeHour();
  return { ok: true, ready: st.ready, status: st.status, count: optedInNumbers().length, history: history,
    quiet: !(h >= DEAL_HOURS[0] && h < DEAL_HOURS[1]), hours: DEAL_HOURS };
}

function sendDeal(d) {
  var text = String(d.text || "").trim();
  if (text.length < 5) return { ok: false, error: "empty" };
  if (text.length > 480) return { ok: false, error: "too_long" };
  var body = dealBody(text), test = !!d.test, mediaUrl = "";
  if (d.imageId) {
    if (!/^[a-f0-9]{16}$/.test(String(d.imageId)) || !dealImageRow(d.imageId)) return { ok: false, error: "photo_missing" };
    mediaUrl = DEAL_IMAGE_URL + d.imageId + ".jpg";
  }
  var st = smsStatus();
  if (!st.ready) return { ok: false, error: "not_approved", status: st.status };
  var numbers;
  if (test) {
    var tp = cleanPhone(d.testPhone);
    if (!/^\+1[2-9]\d{9}$/.test(tp)) return { ok: false, error: "bad_test_phone" };
    numbers = [tp];
  } else {
    var h = storeHour();
    if (!(h >= DEAL_HOURS[0] && h < DEAL_HOURS[1])) return { ok: false, error: "quiet_hours" };
    numbers = optedInNumbers();
    if (!numbers.length) return { ok: false, error: "no_subscribers" };
    if (Number(d.expect) !== numbers.length) return { ok: false, error: "count_changed", count: numbers.length };
  }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: "busy" };
  try {
    var cache = CacheService.getScriptCache(), key = "deal" + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body + mediaUrl));
    if (!test && cache.get(key)) return { ok: false, error: "duplicate" };   // same deal sent in the last 30 minutes
    var res = smsSend(numbers, body, mediaUrl);
    if (!test && res.sent) cache.put(key, "1", 1800);
    dealSheet().appendRow([new Date(), safe((mediaUrl ? "📷 " : "") + body), numbers.length, res.sent, res.failed, test ? "Yes" : "No",
      safe(res.failures.slice(0, 20).map(function (f) { return f.to + " " + f.error; }).join("; "))]);
    return { ok: true, sent: res.sent, failed: res.failed, recipients: numbers.length, body: body, photo: !!mediaUrl };
  } finally { lock.releaseLock(); }
}

// Texts sent to our number (from /api/sms-in)
var STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"];
var START_WORDS = ["START", "YES", "UNSTOP"];
function smsChatId(phone) { return ("sms" + phone.replace(/\D/g, "") + "0000000000").slice(0, 24); }
function smsChatPhone(id) { var m = /^sms(1[2-9]\d{9})0*$/.exec(id); return m ? "+" + m[1] : ""; }

function smsIn(d) {
  if (!CALL_SECRET || String(d.secret || "") !== CALL_SECRET) return reply("forbidden");
  var from = cleanPhone(d.from), body = String(d.body || "").trim().slice(0, 1000), word = body.toUpperCase().replace(/[^A-Z]/g, "");
  if (!/^\+1[2-9]\d{9}$/.test(from) || !body) return reply("ignored");
  if (STOP_WORDS.indexOf(word) > -1 || START_WORDS.indexOf(word) > -1) {
    var yes = START_WORDS.indexOf(word) > -1, sh = customersSheet(), when = new Date();
    var lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), col = function (h) { return head.indexOf(h) + 1; };
      var values = sh.getDataRange().getValues(), row = 0;
      for (var r = 1; r < values.length; r++) if (String(values[r][0]).replace(/^'/, "") === from) { row = r + 1; break; }
      if (!row && yes) { sh.appendRow([asText(from), "", "", "", 0]); row = sh.getLastRow(); }
      if (row) {
        sh.getRange(row, col("Texts opt-in")).setValue(yes ? "Yes" : "No");
        if (yes) {
          sh.getRange(row, col("Opt-in date")).setValue(when);
          sh.getRange(row, col("Opt-in wording")).setValue("Texted " + word + " to our number");
          sh.getRange(row, col("Signed up from")).setValue("Text message");
        } else sh.getRange(row, col("Opted out")).setValue(when);
      }
    } finally { lock.releaseLock(); }
    return reply("ok");
  }
  if (word === "HELP" || word === "INFO") return reply("ok");   // Twilio already sent the help message
  // Anything else: show it in the staff Chats tab
  var name = "";
  try {
    var cs = customersSheet(), vals = cs.getDataRange().getValues();
    for (var i = 1; i < vals.length; i++) if (String(vals[i][0]).replace(/^'/, "") === from) { name = String(vals[i][1] || ""); break; }
  } catch (e) { /* no name */ }
  var id = smsChatId(from), csh = chatSheet();
  csh.appendRow([new Date(), id, "Customer", safe(name), asText(from), safe(body), "Text message"]);
  emailChat(id, { name: name || from, phone: from }, body);
  return reply("ok");
}


/* ---------------- Order printer app (store laptop) ---------------- */
/* Each new order gets a row in the Printing tab. The printer app on the store
   laptop asks for unprinted tickets every few seconds ("next"), prints them,
   then marks them printed ("done"). Setup: printer/README.md */

function queueTicket(ss, d, when, phone, itemsText) {
  var ticket = kitchenTicket(d, phone);
  var sh = sheet(ss, "Printing", PRINT_HEADERS);
  // Written as text so Sheets never turns a ticket line into a formula
  sh.appendRow([when, safe(String(d.orderNumber)), d.walkin ? "Website" : (d.channel || "Website"), d.mode === "delivery" ? "Delivery" : "Pickup",
    asText(safe(d.day || d.date || "")), asText(safe(d.time || "")), safe(d.ticketNo || String(d.name || "").slice(0, 80)), d.update ? "Yes" : "",
    /^[=+\-@]/.test(ticket) ? "'" + ticket : ticket, ""]);
}

// Kitchen-style ticket. Lines starting with #ITEM, #CUT, #PACK, #NOTE are laid out by the printer app:
//   5 lb  Chicken Breast      (big)
//   Small pieces
//   1 lb packs = 5 bags
function kitchenTicket(d, phone) {
  var msg = String(d.message || "").split("\n"), out = [];
  var pick = function (re) { return msg.filter(function (l) { return re.test(l); }); };
  if (d.banner) out.push(d.banner);
  else if (d.walkin) out.push("** WALK-IN (typed at the store) **");
  if (!d.walkin) out.push("Name: " + String(d.name || "").slice(0, 80));
  if (phone) out.push("Phone: " + prettyPhone(phone));
  if (d.mode === "delivery" && d.address) out.push("Address: " + d.address);
  out = out.concat(pick(/^(Distance:|\*\*)/));
  out.push("");
  (d.items || []).forEach(function (it) {
    var qty = Number(it.qty) || 0, lb = it.unit === "lb";
    var amount = lb ? fmtNum(qty) + " lb" : fmtNum(qty) + " x";
    if (it.request) {
      out.push("#ITEM ITEM REQUEST (check availability)");
      if (it.cuts || it.choices) out.push("#CUT " + (it.cuts || it.choices));
    } else {
      out.push("#ITEM " + amount + "  " + it.item);
      var cuts = it.cuts != null && it.cuts !== "" ? it.cuts : (it.packing ? "" : it.choices);
      if (cuts) out.push("#CUT " + cuts);
      if (it.packing) out.push("#PACK " + packText(it.packing, qty, lb));
    }
    if (it.special) out.push("#NOTE " + it.special);
    out.push("");
  });
  out = out.concat(pick(/^(Delivery estimate|Estimated total|Total:|Estimate shown)/));
  if (d.notes) out.push("Notes: " + d.notes);
  return out.join("\n").slice(0, 8000);
}

function fmtNum(n) { return String(Math.round(n * 100) / 100); }
function prettyPhone(p) {
  var m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p);
  return m ? "(" + m[1] + ") " + m[2] + "-" + m[3] : p;
}
// "1 lb packs" for 5 lb -> "1 lb packs = 5 bags"
function packText(pack, qty, lb) {
  var m = /^(\d+(?:\.\d+)?|½) lb packs$/i.exec(pack);
  if (lb && m && qty > 0) { var size = m[1] === "½" ? 0.5 : Number(m[1]); var n = Math.ceil(qty / size - 0.001); return pack + " = " + n + (n === 1 ? " bag" : " bags"); }
  if (/^All in one bag$/i.test(pack)) return "1 bag (all together)";
  return pack;
}

// Sheets turns text like "Fri Dec 4" or "3 PM" into dates; a leading ' keeps it as typed
function asText(v) { v = String(v || ""); return v && v.charAt(0) !== "'" ? "'" + v : v; }
// Reading back: show a date cell short ("Fri Dec 4"), never the long date-time
function cellText(v, fmt) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || "America/Los_Angeles", fmt);
  return String(v).replace(/^'/, "");
}

function printerRequest(d) {
  if (!PRINT_KEY || PRINT_KEY.length < 8) return jsonReply({ ok: false, error: "not_set" });
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get("printFails") || 0);
  if (fails >= 10) return jsonReply({ ok: false, error: "locked" });
  if (String(d.key || "") !== PRINT_KEY) {
    cache.put("printFails", String(fails + 1), 900);
    return jsonReply({ ok: false, error: "wrong_key" });
  }
  try {
    if (d.action === "next") return jsonReply({ ok: true, tickets: printTickets(false, 5) });
    if (d.action === "last") return jsonReply({ ok: true, tickets: printTickets(true, 1) });
    if (d.action === "recent") return jsonReply({ ok: true, tickets: printTickets(true, 25) });   // for the Reprint window
    if (d.action === "done") return jsonReply(markPrinted(d.ids));
    return jsonReply({ ok: true });
  } catch (err) {
    return jsonReply({ ok: false, error: "server", detail: String(err).slice(0, 200) });
  }
}

function ticketId(r) {
  var t = r[0] instanceof Date ? r[0].getTime() : String(r[0]);
  return String(r[1]) + "@" + t;
}

// Unprinted tickets from the last 24 hours, oldest first (or the newest ones, for "Reprint last")
function printTickets(newest, max) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Printing");
  if (!sh || sh.getLastRow() < 2) return [];
  var first = Math.max(2, sh.getLastRow() - 199);
  var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, PRINT_HEADERS.length).getValues();
  var since = Date.now() - 24 * 3600000, out = [];
  var pick = function (r) {
    return { id: ticketId(r), num: String(r[1]), channel: String(r[2]), mode: String(r[3]), day: cellText(r[4], "EEE MMM d"),
      time: cellText(r[5], "h:mm a"), name: String(r[6]), update: r[7] === "Yes", ticket: String(r[8]).replace(/^'/, ""),
      sentAt: r[0] instanceof Date ? r[0].toISOString() : String(r[0]) };
  };
  if (newest) {
    for (var j = rows.length - 1; j >= 0 && out.length < max; j--) if (rows[j][1]) out.push(pick(rows[j]));
    return out;
  }
  for (var i = 0; i < rows.length && out.length < max; i++) {
    var r = rows[i], t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime();
    if (!r[1] || String(r[9] || "") || !(t >= since)) continue;
    out.push(pick(r));
  }
  return out;
}

function markPrinted(ids) {
  ids = (Array.isArray(ids) ? ids : []).map(String).slice(0, 20);
  if (!ids.length) return { ok: true, marked: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Printing");
    if (!sh || sh.getLastRow() < 2) return { ok: true, marked: 0 };
    var first = Math.max(2, sh.getLastRow() - 199), now = new Date(), marked = 0;
    var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, PRINT_HEADERS.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      if (ids.indexOf(ticketId(rows[i])) > -1 && !String(rows[i][9] || "")) {
        sh.getRange(first + i, 10).setValue(now);
        marked++;
      }
    }
    return { ok: true, marked: marked };
  } finally { lock.releaseLock(); }
}


/* ---------------- Walk-in / quick tickets (staff page) ---------------- */
// The ticket goes to the Printing tab for the printer app, and is saved in the
// Walk-ins tab (one row per ticket; add-ons get their own row with the same Ticket #).
// Walk-ins are not website orders: no Orders/Items/Customers rows, no calls, no email.
var WALKIN_HEADERS = ["Time", "Ticket #", "Kind", "Name", "Phone", "Day", "Ready", "Items", "Notes", "Item count", "Item data"];

function walkinItemText(it) {
  var amt = it.unit === "lb" ? fmtNum(it.qty) + " lb " : fmtNum(it.qty) + " x ";
  return amt + it.item + [it.cuts, it.packing, it.special ? "Note: " + it.special : ""].filter(Boolean).map(function (x) { return " · " + x; }).join("");
}

// Rows of the Walk-ins tab from the last few days (newest last)
function walkinRows(days) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Walk-ins");
  if (!sh || sh.getLastRow() < 2) return [];
  var first = Math.max(2, sh.getLastRow() - 1499);
  var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, WALKIN_HEADERS.length).getValues();
  var since = Date.now() - (days || 3) * 86400000;
  return rows.filter(function (r) { var t = r[0] instanceof Date ? r[0].getTime() : new Date(r[0]).getTime(); return r[1] && t >= since; });
}

function quickPrint(o) {
  if (!PRINT_KEY) return { ok: false, error: "printing_off" };
  var items = (Array.isArray(o.items) ? o.items : []).slice(0, 40).map(function (it) {
    return {
      item: String(it.item || "").slice(0, 100), cuts: String(it.cuts || "").slice(0, 300),
      packing: String(it.packing || "").slice(0, 80), special: String(it.special || "").slice(0, 300),
      qty: Number(it.qty) || 0, unit: it.unit === "lb" ? "lb" : "count"
    };
  }).filter(function (it) { return it.item && it.qty > 0; });
  if (!items.length) return { ok: false, error: "no_items" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), tz = ss.getSpreadsheetTimeZone() || "America/Los_Angeles", now = new Date();
    var recent = walkinRows(4), taken = {};
    recent.forEach(function (r) { taken[String(r[1])] = (taken[String(r[1])] || []).concat([r]); });
    var addTo = String(o.addTo || "").trim().slice(0, 20), num, id, kind, who, phone, banner = "";
    if (addTo) {
      // Add-on: extra items for a walk-in ticket printed earlier (same customer, same Ticket #)
      var parts = taken[addTo];
      if (!parts) return { ok: false, error: "not_found" };
      var n = parts.length;   // first row is the ticket itself, the rest are add-ons
      num = addTo; id = addTo + "-A" + n; kind = "Add-on " + n;
      who = String(parts[0][3] || "").replace(/^'/, "");
      phone = String(parts[0][4] || "").replace(/^'/, "");
      banner = "** ADD-ON " + n + " for ticket #" + String(addTo).split("-").pop() + " - staple to that ticket **";
    } else {
      // Short ticket numbers #1 to #100, then back to #1 (saved in Script Properties)
      var props = PropertiesService.getScriptProperties();
      var next = (Number(props.getProperty("WALKIN_COUNTER")) || 0) % 100 + 1;
      props.setProperty("WALKIN_COUNTER", String(next));
      var stamp = Utilities.formatDate(now, tz, "MMdd"), letters = "abcdefghij";
      num = "W" + stamp + "-" + next;
      for (var k = 0; taken[num] && k < letters.length; k++) num = "W" + stamp + "-" + next + letters[k];   // only if 100+ in one day
      id = num; kind = "New";
      who = String(o.name || "").trim().slice(0, 40);
      var p = cleanPhone(o.phone); phone = p.length === 12 ? p : "";
    }
    var day = String(o.day || "").trim().slice(0, 40) || "Today, " + Utilities.formatDate(now, tz, "EEE MMM d");
    var ready = String(o.ready || "Waiting now").slice(0, 40), notes = String(o.notes || "").slice(0, 600);
    // The printer prints the "Order #" big at the top: for walk-ins that's the customer name
    // Printed big at the top: name + short ticket number (#123), so add-on tickets can be matched to it
    var shortNo = "#" + String(num).split("-").pop();
    var big = (who ? who.toUpperCase() : "WALK-IN") + " " + shortNo;
    if (!addTo) banner = "** WALK-IN  ·  Ticket " + shortNo + " **";
    queueTicket(ss, {
      orderNumber: addTo ? big + " ADD-ON" : big, ticketNo: id, walkin: true, banner: banner, mode: "pickup", channel: "Walk-in",
      day: day, time: ready, name: who || "Walk-in", notes: notes, items: items, message: ""
    }, now, phone, "");
    sheet(ss, "Walk-ins", WALKIN_HEADERS).appendRow([now, num, kind, asText(safe(who)), asText(phone), asText(safe(day)), asText(safe(ready)),
      safe(items.map(walkinItemText).join("\n")), safe(notes), items.length, JSON.stringify(items)]);
    return { ok: true, orderNumber: num, id: id, kind: kind };
  } finally { lock.releaseLock(); }
}

// Walk-in tickets from the last few days for the staff page, newest first, add-ons under their ticket
function listWalkins(days) {
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || "America/Los_Angeles";
  var byNum = {}, order = [];
  walkinRows(Math.min(Math.max(days || 2, 1), 14)).forEach(function (r) {
    var num = String(r[1]), items = [];
    try { items = JSON.parse(String(r[10] || "[]")); } catch (e) { items = []; }
    var part = { kind: String(r[2] || "New"), at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
      time: r[0] instanceof Date ? Utilities.formatDate(r[0], tz, "EEE h:mm a") : "",
      day: cellText(r[5], "EEE MMM d"), ready: cellText(r[6], "h:mm a"), notes: String(r[8] || "").replace(/^'/, ""), items: items };
    if (!byNum[num]) {
      byNum[num] = { num: num, name: String(r[3] || "").replace(/^'/, ""), phone: String(r[4] || "").replace(/^'/, ""), parts: [] };
      order.push(num);
    }
    byNum[num].parts.push(part);
  });
  return order.reverse().slice(0, 60).map(function (k) { return byNum[k]; });
}

// Has this ticket printed yet? (the staff page asks after a walk-in ticket)
function ticketStatus(ids) {
  ids = (Array.isArray(ids) ? ids : []).map(String).slice(0, 10);
  var out = {}, sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Printing");
  if (!sh || sh.getLastRow() < 2) return { ok: true, status: out };
  var first = Math.max(2, sh.getLastRow() - 199);
  var rows = sh.getRange(first, 1, sh.getLastRow() - first + 1, PRINT_HEADERS.length).getValues();
  rows.forEach(function (r) {   // matched by ticket number (W1128-123): Order # column, or Name column for walk-ins
    var id = ids.indexOf(String(r[6])) > -1 ? String(r[6]) : String(r[1]);
    if (ids.indexOf(id) > -1) out[id] = r[9] instanceof Date ? r[9].toISOString() : (String(r[9] || "") ? "yes" : "");
  });
  return { ok: true, status: out };
}


/* ---------------- Automatic updates ---------------- */
/* Once: put your passcode, CALL_SECRET and PRINT_KEY on their lines at the top,
   then pick setupAutoUpdate in the function list and press Run (allow access).
   It saves the three values inside the script, checks for updates every hour,
   and installs the newest Code.gs from the website's GitHub on the same web address.
   You get an email each time it updates. Steps with photos: backend/README.md. */

function setupAutoUpdate() {
  var saved = PropertiesService.getScriptProperties();
  var keep = { ADMIN_PASSCODE: ADMIN_PASSCODE, CALL_SECRET: CALL_SECRET, PRINT_KEY: PRINT_KEY };
  Object.keys(keep).forEach(function (k) { if (keep[k]) saved.setProperty(k, keep[k]); });
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "autoUpdate") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("autoUpdate").timeBased().everyHours(1).create();
  var res = autoUpdate(true);
  var msg = "Automatic updates are ON (checks every hour).\n" +
    "Saved: passcode " + (saved.getProperty("ADMIN_PASSCODE") ? "yes" : "NO") +
    ", CALL_SECRET " + (saved.getProperty("CALL_SECRET") ? "yes" : "no") +
    ", PRINT_KEY " + (saved.getProperty("PRINT_KEY") ? "yes" : "no") + ".\n" + res;
  Logger.log(msg);
  return msg;
}

function stopAutoUpdate() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "autoUpdate") ScriptApp.deleteTrigger(t);
  });
  Logger.log("Automatic updates are OFF.");
}

function autoUpdate(fromSetup) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return "Another update is running.";
  var props = PropertiesService.getScriptProperties();
  try {
    var got = UrlFetchApp.fetch(UPDATE_URL + "?t=" + Date.now(), { muteHttpExceptions: true });
    if (got.getResponseCode() !== 200) throw new Error("Couldn't download the update (" + got.getResponseCode() + ")");
    var code = got.getContentText();
    // Safety checks: must look like a complete order sheet script that can still update itself
    if (code.length < 20000 || code.indexOf("function doPost(") < 0 || code.indexOf("function autoUpdate(") < 0 ||
        code.indexOf("function setupAutoUpdate(") < 0) throw new Error("The downloaded file doesn't look complete; not installed.");

    var api = "https://script.googleapis.com/v1/projects/" + ScriptApp.getScriptId();
    var auth = { Authorization: "Bearer " + ScriptApp.getOAuthToken() };
    var call = function (method, path, body) {
      var r = UrlFetchApp.fetch(api + path, { method: method, headers: auth, contentType: "application/json",
        payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true });
      if (r.getResponseCode() >= 300) throw new Error(method + " " + path + ": " + r.getResponseCode() + " " + r.getContentText().slice(0, 300));
      return JSON.parse(r.getContentText() || "{}");
    };

    var content = call("get", "/content");
    var files = content.files || [];
    var main = files.filter(function (f) { return f.type === "SERVER_JS" && f.source.indexOf("function doPost(") > -1; })[0];
    if (!main) throw new Error("Couldn't find the main script file.");
    if (main.source === code) { props.setProperty("LAST_CHECK", new Date().toISOString()); return "Already up to date."; }

    main.source = code;
    call("put", "/content", { files: files });
    var ver = call("post", "/versions", { description: "Auto update " + new Date().toISOString().slice(0, 16) });
    call("put", "/deployments/" + WEBAPP_ID, { deploymentConfig: {
      scriptId: ScriptApp.getScriptId(), versionNumber: ver.versionNumber, manifestFileName: "appsscript",
      description: "Auto update (version " + ver.versionNumber + ")" } });

    props.setProperty("LAST_UPDATE", new Date().toISOString() + " v" + ver.versionNumber);
    props.deleteProperty("UPDATE_ERROR_MAILED");
    var done = "Updated the order sheet script to version " + ver.versionNumber + ".";
    if (NOTIFY_EMAIL) MailApp.sendEmail(NOTIFY_EMAIL, "Order sheet script updated", done +
      "\n\nThis happened automatically. Nothing to do; website orders keep working on the same address.");
    return done;
  } catch (err) {
    var why = String(err && err.message || err).slice(0, 500);
    props.setProperty("LAST_UPDATE_ERROR", new Date().toISOString() + " " + why);
    // Email about a failure at most once a day, so it doesn't fill the inbox
    var last = Number(props.getProperty("UPDATE_ERROR_MAILED") || 0);
    if (NOTIFY_EMAIL && Date.now() - last > 86400000) {
      props.setProperty("UPDATE_ERROR_MAILED", String(Date.now()));
      MailApp.sendEmail(NOTIFY_EMAIL, "Order sheet script: automatic update didn't work",
        "The order sheet script couldn't update itself. Website orders still work on the current version.\n\nReason: " + why);
    }
    if (fromSetup === true) return "Update didn't work yet: " + why;
    return "Update didn't work: " + why;
  } finally {
    lock.releaseLock();
  }
}


/* ---------------- Deal photos (MMS) ---------------- */
/* The staff page shrinks the photo to a small JPEG and uploads it here. It is
   kept in the "Deal images" tab (split across cells) and served to Twilio at
   alaminmarket.com/api/deal-image/<id>.jpg. Photos older than 60 days are removed. */
var DEAL_IMAGE_URL = "https://alaminmarket.com/api/deal-image/";
var IMG_CHUNK = 45000;

function dealImageSheet() {
  return sheet(SpreadsheetApp.getActiveSpreadsheet(), "Deal images", ["Time", "Id", "Size (KB)", "Data"]);
}
function dealImageSave(d) {
  var data = String(d.data || "").replace(/^data:image\/jpeg;base64,/, "");
  if (!/^\/9j\/[A-Za-z0-9+\/=]+$/.test(data)) return { ok: false, error: "bad_photo" };
  if (data.length > 900000) return { ok: false, error: "photo_too_big" };
  var id = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  var row = [new Date(), id, Math.round(data.length * 0.75 / 1024)];
  for (var i = 0; i < data.length; i += IMG_CHUNK) row.push(data.slice(i, i + IMG_CHUNK));
  var sh = dealImageSheet(), lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    sh.appendRow(row);
    // Remove photos older than 60 days
    var last = sh.getLastRow(), cutoff = Date.now() - 60 * 86400000, old = 0;
    if (last > 2) {
      var times = sh.getRange(2, 1, last - 1, 1).getValues();
      while (old < times.length - 1 && times[old][0] instanceof Date && times[old][0].getTime() < cutoff) old++;
      if (old) sh.deleteRows(2, old);
    }
  } finally { lock.releaseLock(); }
  return { ok: true, id: id };
}
function dealImageRow(id) {
  var sh = dealImageSheet(), last = sh.getLastRow();
  if (last < 2) return null;
  var ids = sh.getRange(2, 2, last - 1, 1).getValues(), r = 0;
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(id)) { r = i + 2; break; }
  if (!r) return null;
  var width = sh.getLastColumn();
  return sh.getRange(r, 4, 1, Math.max(1, width - 3)).getValues()[0].join("");
}
// Called by /api/deal-image (with CALL_SECRET) when Twilio fetches the photo
function dealImageGet(d) {
  if (!CALL_SECRET || String(d.secret || "") !== CALL_SECRET) return jsonReply({ ok: false, error: "forbidden" });
  if (!/^[a-f0-9]{16}$/.test(String(d.id || ""))) return jsonReply({ ok: false, error: "bad_id" });
  var data = dealImageRow(d.id);
  return data ? jsonReply({ ok: true, data: data }) : jsonReply({ ok: false, error: "not_found" });
}
