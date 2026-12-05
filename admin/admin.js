/* Super Al-Amin staff order page.
   Reads orders from the order Google Sheet (backend/Code.gs) with the store
   passcode and saves each order's status there, so staff can keep track.
   Staff text customers themselves (Call / Text / WhatsApp links on each card).
   It does not replace the order emails. */
(function () {
  "use strict";
  var S = window.SITE || {}, store = S.store || {}, M = window.MEAT_MENU || {};
  var API = M.orderLogUrl;
  var PASS_KEY = "alamin-admin-pass";
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var pass = "", orders = [], tab = "active", timer = null;
  var chats = [], chatsOn = null, openChat = "", chatTimer = null, chatSig = "";   // chatsOn: null = not known yet

  // Ready-made chat replies (tap to put in the reply box, then edit or send)
  var QUICK_REPLIES = [
    "Yes, we have it today. Want us to save some for you?",
    "Sorry, we're out of that today. Please check back with us soon.",
    "You can order online here: https://alaminmarket.com/order/ and we'll text you to confirm.",
    "Please call us at " + (store.phoneDisplay || "(310) 538-1188") + " and we'll help you right away.",
    "Thank you! See you soon."
  ];
  try { pass = sessionStorage.getItem(PASS_KEY) || localStorage.getItem(PASS_KEY) || ""; } catch (e) { /* private mode */ }

  // ---------- talking to the sheet ----------
  function api(body) {
    body.admin = 1; body.passcode = pass;
    return fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }
  var ERRORS = {
    wrong_passcode: "That passcode isn't right.",
    locked: "Too many wrong tries. Please wait 15 minutes and try again.",
    not_set: "The order page isn't set up yet. Add a passcode in the order sheet's script (ADMIN_PASSCODE) and redeploy it.",
    network: "Couldn't reach the order sheet. Check your internet and try again."
  };

  // ---------- sign in ----------
  function showLogin(msg) {
    $("adm-login").hidden = false; $("adm-app").hidden = true; $("adm-top-actions").hidden = true;
    var e = $("adm-login-error"); e.hidden = !msg; e.textContent = msg || "";
    clearInterval(timer);
  }
  $("adm-login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = $("adm-pass").value.trim();
    if (!v) { showLogin("Please enter the passcode."); return; }
    pass = v;
    unlockAudio();   // the Sign in tap lets the page play sounds
    if ("Notification" in window && Notification.permission === "default") try { Notification.requestPermission(); } catch (e) { /* ignore */ }
    var btn = ev.target.querySelector("button"); btn.disabled = true; btn.textContent = "Signing in…";
    load(true).then(function (ok) {
      btn.disabled = false; btn.textContent = "Sign in";
      if (!ok) return;
      try {
        sessionStorage.setItem(PASS_KEY, pass);
        if ($("adm-remember").checked) localStorage.setItem(PASS_KEY, pass); else localStorage.removeItem(PASS_KEY);
      } catch (e) { /* ignore */ }
    });
  });
  $("adm-lock").addEventListener("click", function () {
    pass = ""; orders = []; chats = []; openChat = ""; clearInterval(chatTimer);
    try { sessionStorage.removeItem(PASS_KEY); localStorage.removeItem(PASS_KEY); } catch (e) { /* ignore */ }
    $("adm-pass").value = ""; showLogin("");
  });

  // ---------- loading ----------
  function load(first) {
    $("adm-status-line").textContent = "Loading…";
    return api({ action: "list", days: 14 }).then(function (res) {
      if (!res || !res.ok) {
        var err = (res && res.error) || "network";
        if (err === "wrong_passcode" || err === "locked" || err === "not_set") {
          try { sessionStorage.removeItem(PASS_KEY); localStorage.removeItem(PASS_KEY); } catch (e) { /* ignore */ }
          showLogin(ERRORS[err]);
        } else $("adm-status-line").textContent = ERRORS.network;
        return false;
      }
      orders = res.orders;
      loadChats();
      $("adm-login").hidden = true; $("adm-app").hidden = false; $("adm-top-actions").hidden = false;
      render();
      checkAlarm();
      updateEnable();
      $("adm-status-line").textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + " · checks for new orders every 30 seconds";
      clearInterval(timer);
      // Keep checking even when this tab is in the background, so the alarm can sound
      timer = setInterval(function () { load(false); }, 30000);
      return true;
    }).catch(function () {
      if (first && !orders.length) showLogin(ERRORS.network);
      else $("adm-status-line").textContent = ERRORS.network;
      return false;
    });
  }
  $("adm-refresh").addEventListener("click", function () { load(false); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && pass && !$("adm-app").hidden) load(false); });

  // ---------- chats ----------
  function loadChats() {
    return api({ action: "chats", days: 3 }).then(function (res) {
      if (!res || !res.ok) return;
      var wasOn = chatsOn === true;
      if (!Array.isArray(res.chats)) { var was = chatsOn; chatsOn = false; if (was !== false) render(); return; }   // sheet script not updated yet
      chatsOn = true;
      var sig = JSON.stringify(res.chats.map(function (c) { return [c.id, c.messages.length, c.name, c.phone]; }));
      if (sig === chatSig && wasOn) { checkAlarm(); return; }   // nothing new: don't redraw (keeps scroll position)
      chatSig = sig;
      chats = res.chats;
      if (tab === "chats") { renderChatsKeepTyping(); scrollThread(); } else render();
      checkAlarm();
    }).catch(function () { /* try again next time */ });
  }
  // Check chats more often while the Chats tab is open
  function chatPolling() {
    clearInterval(chatTimer); chatTimer = null;
    if (tab === "chats" && pass) chatTimer = setInterval(function () { if (!document.hidden) loadChats(); }, 8000);
  }
  var DONE_KEY = "alamin-admin-chatdone";
  var chatDone = {};
  try { chatDone = JSON.parse(localStorage.getItem(DONE_KEY) || "{}") || {}; } catch (e) { chatDone = {}; }
  function lastMsg(c) { return c.messages[c.messages.length - 1] || {}; }
  function needsReply(c) { var m = lastMsg(c); return m.from === "Customer" && chatDone[c.id] !== m.at; }
  function markDone(c) {
    chatDone[c.id] = lastMsg(c).at;
    var keep = {}; chats.forEach(function (x) { if (chatDone[x.id]) keep[x.id] = chatDone[x.id]; }); chatDone = keep;
    try { localStorage.setItem(DONE_KEY, JSON.stringify(chatDone)); } catch (e) { /* ignore */ }
  }
  function ago(iso) {
    var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!(m >= 0)) return "";
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var d = new Date(iso);
    return (d.toDateString() === new Date().toDateString() ? "" : d.toLocaleDateString("en-US", { weekday: "short" }) + " ") +
      d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function chatName(c) { return c.name || "Website visitor"; }
  function renderChatsKeepTyping() {
    var box = document.getElementById("adm-chat-reply"), keep = box ? box.value : null, focused = box && document.activeElement === box;
    render();
    var nb = document.getElementById("adm-chat-reply");
    if (nb && keep != null) { nb.value = keep; if (focused) nb.focus(); }
  }
  function renderChats(ul) {
    var empty = $("adm-empty");
    if (chatsOn === false) {
      empty.hidden = false;
      empty.textContent = "Chats aren't turned on yet. Paste the updated script into the order sheet (see backend/README.md, \"Live chat\") and deploy a new version.";
      return;
    }
    var c = openChat && chats.filter(function (x) { return x.id === openChat; })[0];
    if (c) { ul.appendChild(chatThread(c)); empty.hidden = true; return; }
    openChat = "";
    chats.forEach(function (x) { ul.appendChild(chatCard(x)); });
    empty.hidden = chats.length > 0;
    empty.textContent = chatsOn ? "No chats in the last 3 days. Questions from the website chat show up here." : "Loading chats…";
  }
  function chatCard(c) {
    var li = el("li", "adm-card adm-chat-card" + (needsReply(c) ? " is-new" : ""));
    var b = el("button", "adm-chat-open"); b.type = "button";
    var top = el("span", "adm-chat-top");
    top.appendChild(el("strong", null, chatName(c)));
    if (needsReply(c)) top.appendChild(el("span", "adm-badge is-new", "Needs reply"));
    top.appendChild(el("span", "adm-chat-ago", ago(lastMsg(c).at)));
    b.appendChild(top);
    var m = lastMsg(c);
    b.appendChild(el("span", "adm-chat-snip", (m.from === "Store" ? "You: " : "") + m.text));
    b.addEventListener("click", function () { openChat = c.id; ackChat(c); render(); scrollThread(); });
    li.appendChild(b);
    return li;
  }
  function scrollThread() { requestAnimationFrame(function () { var t = document.querySelector(".adm-thread-msgs"); if (t) t.scrollTop = t.scrollHeight; }); }
  function chatThread(c) {
    var li = el("li", "adm-card adm-thread");
    var head = el("div", "adm-thread-head");
    var back = el("button", "adm-link-btn adm-back", "‹ All chats"); back.type = "button";
    back.addEventListener("click", function () { openChat = ""; render(); });
    head.appendChild(back);
    var who = el("div", "adm-who");
    who.appendChild(el("strong", null, chatName(c)));
    var links = el("span", "adm-links"), ph = digits(c.phone);
    if (ph) {
      var full = ph.length === 10 ? "1" + ph : ph;
      var call = el("a", null, "Call"); call.href = "tel:+" + full; links.appendChild(call);
      var t = el("a", null, "Text"); t.href = "sms:+" + full; links.appendChild(t);
      var wa = el("a", null, "WhatsApp"); wa.href = "https://wa.me/" + full; wa.target = "_blank"; wa.rel = "noopener"; links.appendChild(wa);
    } else links.appendChild(el("span", "adm-fine-inline", "No phone number given"));
    who.appendChild(links);
    head.appendChild(who);
    li.appendChild(head);
    if (c.page === "Text message") li.appendChild(el("p", "adm-chat-hint", "📱 This customer texted the store's Twilio number. Your reply below is sent to them as a text."));
    else if (ph) { var d10 = ph.slice(-10); li.appendChild(el("p", "adm-chat-hint", "If they've left the website, text them at (" + d10.slice(0, 3) + ") " + d10.slice(3, 6) + "-" + d10.slice(6) + ".")); }

    var msgs = el("div", "adm-thread-msgs");
    c.messages.forEach(function (m) {
      var row = el("div", "adm-msg " + (m.from === "Store" ? "is-store" : "is-customer"));
      row.appendChild(el("div", "adm-msg-text", m.text));
      row.appendChild(el("span", "adm-msg-time", (m.from === "Store" ? "You · " : "") + ago(m.at)));
      msgs.appendChild(row);
    });
    li.appendChild(msgs);

    var quick = el("div", "adm-quick");
    QUICK_REPLIES.forEach(function (q) {
      var b = el("button", "adm-quick-btn", q.length > 38 ? q.slice(0, 36) + "…" : q); b.type = "button"; b.title = q;
      b.addEventListener("click", function () { box.value = q; box.focus(); });
      quick.appendChild(b);
    });
    li.appendChild(quick);

    var form = el("form", "adm-reply");
    var box = el("textarea"); box.id = "adm-chat-reply"; box.rows = 2; box.placeholder = "Type a reply…"; box.maxLength = 1000;
    box.setAttribute("aria-label", "Reply to " + chatName(c));
    var send = el("button", "btn btn-primary", "Send"); send.type = "submit";
    form.appendChild(box); form.appendChild(send);
    box.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !onPhone) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : send.click(); } });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = box.value.trim(); if (!text) return;
      send.disabled = true; send.textContent = "Sending…";
      api({ action: "chatReply", chatId: c.id, text: text }).then(function (res) {
        if (res && res.error === "sms_failed") { var e2 = new Error("sms"); e2.sms = true; throw e2; }
        if (!res || !res.ok) throw new Error("save");
        c.messages.push({ at: res.at || new Date().toISOString(), from: "Store", text: text });
        box.value = ""; render(); scrollThread();
      }).catch(function (err) {
        send.disabled = false; send.textContent = "Send";
        toast(err && err.sms ? "The text didn't go through (Twilio texting may not be approved yet)." : "Couldn't send. Check your internet and try again.");
      });
    });
    li.appendChild(form);

    var foot = el("div", "adm-thread-foot");
    if (needsReply(c)) {
      var done = el("button", "adm-link-btn", "✓ Mark as answered"); done.type = "button"; done.title = "Use this if you answered by phone or text";
      done.addEventListener("click", function () { markDone(c); ackChat(c); render(); toast("Marked as answered"); });
      foot.appendChild(done);
    }
    if (c.page) foot.appendChild(el("span", "adm-fine-inline", "Asked on " + c.page));
    li.appendChild(foot);
    return li;
  }

  // ---------- send a deal by text ----------
  var deal = { info: null, sending: false, photo: null };   // photo: { id, url, kb } once uploaded; { busy: true } while uploading
  var PHONE_KEY = "alamin-admin-dealphone";
  function dealBody(t) {   // same rules as Code.gs: store name first, opt-out help last
    t = String(t || "").replace(/\s+$/, "");
    if (!t) return "";
    if (!/^super al-amin/i.test(t)) t = "Super Al-Amin: " + t;
    if (!/\bstop\b/i.test(t)) t += " Reply STOP to opt out.";
    return t;
  }
  function segments(t) {   // texts over 160 characters (70 with emoji) are billed as several
    var gsm = /^[\x20-\x7E\n\r£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¡ÄÖÑÜ§¿äöñüà€]*$/.test(t);
    var one = gsm ? 160 : 70, many = gsm ? 153 : 67;
    return t.length <= one ? 1 : Math.ceil(t.length / many);
  }
  var DEAL_STATUS = {
    approved: "", pending: "⏳ Waiting for Twilio to approve your texting campaign. You can write a deal, but it can't be sent yet.",
    not_registered: "⏳ Your texting campaign isn't registered yet in Twilio.", rejected: "⚠️ Twilio didn't approve the texting campaign. Check your Twilio email.",
    no_service: "⚠️ Add TWILIO_MESSAGING_SID in Cloudflare to turn on texting.", not_set: "⚠️ Texting isn't set up (CALL_SECRET in the order sheet's script).",
    unknown: "⚠️ Couldn't check with Twilio right now. Try again in a minute."
  };
  function dealMsg(text, err) { var m = $("adm-deal-msg"); m.textContent = text; m.hidden = !text; m.classList.toggle("is-err", !!err); }
  function dealDraw() {
    var info = deal.info, text = $("adm-deal-text").value, body = dealBody(text);
    $("adm-deal-preview").textContent = body || "(type your deal above)";
    var ph = deal.photo, hasPhoto = !!(ph && ph.id);
    $("adm-deal-preview-img").hidden = !hasPhoto;
    if (hasPhoto) $("adm-deal-preview-img").src = ph.url;
    $("adm-deal-photo-prev").hidden = !ph;
    $("adm-deal-photo-btn").hidden = !!ph;
    if (ph) {
      $("adm-deal-photo-img").src = ph.url || "";
      $("adm-deal-photo-info").textContent = ph.busy ? "Getting the photo ready…" : "✅ Photo ready (" + ph.kb + " KB). Sends as a picture message.";
    }
    var seg = body ? segments(body) : 0;
    $("adm-deal-count").textContent = !body ? "" : hasPhoto ? body.length + " characters · 1 picture message (MMS) per customer" :
      body.length + " characters" + (seg > 1 ? " · sends as " + seg + " texts per customer (costs " + seg + "×)" : " · 1 text per customer");
    var ready = info && info.ready, n = info ? info.count : 0;
    var st = $("adm-deal-status");
    if (!info) st.textContent = "Checking…";
    else if (!ready) st.textContent = DEAL_STATUS[info.status] || DEAL_STATUS.unknown;
    else st.textContent = "✅ Ready. " + n + " customer" + (n === 1 ? "" : "s") + " signed up for texts." + (info.quiet ? " Deals can only go out " + fmtHour(info.hours[0]) + "–" + fmtHour(info.hours[1]) + "." : "");
    st.classList.toggle("is-ready", !!ready);
    var send = $("adm-deal-send");
    send.textContent = n ? "Send to " + n + " customer" + (n === 1 ? "" : "s") : "Send to everyone";
    var photoBusy = !!(deal.photo && deal.photo.busy);
    send.disabled = deal.sending || photoBusy || !ready || !n || text.trim().length < 5 || (info && info.quiet);
    $("adm-deal-test").disabled = deal.sending || photoBusy || !ready || text.trim().length < 5;
    var hist = $("adm-deal-hist"); hist.textContent = "";
    (info && info.history || []).forEach(function (h) {
      var li = el("li");
      li.appendChild(el("span", "adm-deal-hist-meta", ago(h.at) + " · " + (h.test ? "test" : h.sent + " sent" + (h.failed ? ", " + h.failed + " failed" : ""))));
      li.appendChild(el("span", null, h.text));
      hist.appendChild(li);
    });
    if (!hist.children.length) hist.appendChild(el("li", "adm-deal-hist-meta", "No deals sent yet."));
  }
  function fmtHour(h) { return (h % 12 || 12) + (h < 12 ? " AM" : " PM"); }
  function dealLoad() {
    return api({ action: "dealInfo" }).then(function (res) {
      if (res && res.ok && typeof res.count === "number") deal.info = res;
      else deal.info = { ready: false, status: res && (res.ok || res.error === "unknown_action") ? "update_script" : "unknown", count: 0, history: [] };
      if (deal.info.status === "update_script") DEAL_STATUS.update_script = "⚠️ Paste the updated Code.gs into the order sheet's script and deploy a new version to turn on deals.";
      dealDraw();
    }).catch(function () { deal.info = { ready: false, status: "unknown", count: 0, history: [] }; dealDraw(); });
  }
  function dealOpen() {
    $("adm-deal").hidden = false; $("adm-deal-bg").hidden = false; dealMsg("");
    try { $("adm-deal-phone").value = localStorage.getItem(PHONE_KEY) || ""; } catch (e) { /* ignore */ }
    deal.info = null; dealDraw(); dealLoad();
    setTimeout(function () { $("adm-deal-text").focus(); }, 50);
  }
  // ---------- Add a customer to the deals list (staff confirms they agreed) ----------
  var addsub = { how: "In store", busy: false };
  var ADDSUB_HOW = ["In store", "Paper sign-up sheet", "Phone call"];
  function addsubDraw() {
    var box = $("adm-addsub-how"); box.textContent = "";
    ADDSUB_HOW.forEach(function (h) {
      var b = el("button", "order-opt", h); b.type = "button"; b.setAttribute("aria-pressed", addsub.how === h ? "true" : "false");
      b.addEventListener("click", function () { addsub.how = h; addsubDraw(); });
      box.appendChild(b);
    });
    $("adm-addsub-btn").disabled = addsub.busy;
    $("adm-addsub-btn").textContent = addsub.busy ? "Adding…" : "Add customer";
  }
  function addsubMsg(t, err) { var m = $("adm-addsub-msg"); m.hidden = !t; m.textContent = t || ""; m.classList.toggle("is-err", !!err); }
  function addsubSave() {
    if (addsub.busy) return;
    var ph = digits($("adm-addsub-phone").value).replace(/^1(?=\d{10}$)/, "");
    if (ph.length !== 10) { addsubMsg("Enter the customer's 10-digit mobile number.", true); $("adm-addsub-phone").focus(); return; }
    if (!$("adm-addsub-agree").checked) { addsubMsg("Tick the box to confirm the customer said yes.", true); return; }
    addsub.busy = true; addsubDraw(); addsubMsg("");
    api({ action: "addSubscriber", phone: ph, name: $("adm-addsub-name").value.trim(), how: addsub.how, agree: true }).then(function (res) {
      addsub.busy = false; addsubDraw();
      if (res && res.ok && typeof res.already !== "boolean") { addsubMsg("The order sheet is still updating itself. Try again in an hour.", true); return; }
      if (!res || !res.ok) {
        var e = res && res.error;
        addsubMsg(e === "opted_out" ? "This customer replied STOP before. To rejoin, they need to text START to (424) 622-3540 themselves." :
          e === "bad_phone" ? "That number doesn't look right. Check it and try again." :

          "Couldn't add the customer. Check your internet and try again.", true);
        return;
      }
      var shown = $("adm-addsub-phone").value;
      $("adm-addsub-phone").value = ""; $("adm-addsub-name").value = ""; $("adm-addsub-agree").checked = false;
      addsubMsg(res.already ? "✅ " + shown + " was already on the deals list." : "✅ Added " + shown + ". They'll get a welcome text now.");
      dealLoad();
    }).catch(function () { addsub.busy = false; addsubDraw(); addsubMsg("Couldn't reach the order sheet. Check your internet and try again.", true); });
  }
  $("adm-addsub-btn").addEventListener("click", addsubSave);
  addsubDraw();
  // Deal photo: shrink to a small JPEG (fast to send, under carrier limits), then upload once
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var max = 1000, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        var q = 0.82, out = c.toDataURL("image/jpeg", q);
        while (out.length > 520000 && q > 0.4) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("bad_image")); };
      img.src = url;
    });
  }
  function dealPhotoPicked() {
    var f = $("adm-deal-file").files && $("adm-deal-file").files[0];
    $("adm-deal-file").value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) { dealMsg("Pick a photo (JPG or PNG).", true); return; }
    deal.photo = { busy: true, url: "" }; dealMsg(""); dealDraw();
    shrinkPhoto(f).then(function (dataUrl) {
      deal.photo.url = dataUrl; dealDraw();
      return api({ action: "dealImage", data: dataUrl }).then(function (res) {
        if (res && res.ok && res.id) { deal.photo = { id: res.id, url: dataUrl, kb: Math.round(dataUrl.length * 0.75 / 1024) }; dealDraw(); return; }
        deal.photo = null; dealDraw();
        dealMsg(res && res.ok ? "The order sheet is still updating itself. Try the photo again in an hour." :
          res && res.error === "photo_too_big" ? "That photo is too big. Try a different one." : "Couldn't add the photo. Try again.", true);
      });
    }).catch(function () { deal.photo = null; dealDraw(); dealMsg("Couldn't add the photo. Check your internet and try again.", true); });
  }
  $("adm-deal-photo-btn").addEventListener("click", function () { $("adm-deal-file").click(); });
  $("adm-deal-file").addEventListener("change", dealPhotoPicked);
  $("adm-deal-photo-remove").addEventListener("click", function () { deal.photo = null; dealDraw(); });
  function dealClose() { if (deal.sending) return; $("adm-deal").hidden = true; $("adm-deal-bg").hidden = true; }
  var DEAL_ERRORS = {
    not_approved: "Twilio hasn't approved texting yet.", quiet_hours: "Deals can only go out during the day (9 AM–8 PM).",
    no_subscribers: "Nobody has signed up for texts yet.", duplicate: "This exact deal was already sent in the last 30 minutes.",
    count_changed: "The number of customers changed. Check it and tap Send again.", bad_test_phone: "Enter a 10-digit mobile number for the test.",
    photo_missing: "The photo couldn't be found. Remove it and add it again.",
    busy: "Another deal is sending right now. Try again in a minute.", too_long: "That's too long. Keep it under 480 characters.", empty: "Type the deal first."
  };
  function dealSend(test) {
    var text = $("adm-deal-text").value.trim(), info = deal.info;
    var body = { action: "sendDeal", text: text, test: test };
    if (deal.photo && deal.photo.busy) return;
    if (deal.photo && deal.photo.id) body.imageId = deal.photo.id;
    if (test) {
      var ph = digits($("adm-deal-phone").value).replace(/^1(?=\d{10}$)/, "");
      if (ph.length !== 10) { dealMsg(DEAL_ERRORS.bad_test_phone, true); return; }
      body.testPhone = ph;
      try { localStorage.setItem(PHONE_KEY, $("adm-deal-phone").value); } catch (e) { /* ignore */ }
    } else {
      if (!window.confirm("Send this deal to " + info.count + " customers now?" + (body.imageId ? " (with the photo)" : "") + "\n\n" + dealBody(text))) return;
      body.expect = info.count;
    }
    deal.sending = true; dealDraw(); dealMsg(test ? "Sending test…" : "Sending to " + info.count + " customers… keep this open.");
    api(body).then(function (res) {
      deal.sending = false;
      if (!res || !res.ok) {
        if (res && res.error === "count_changed") info.count = res.count;
        dealMsg(DEAL_ERRORS[res && res.error] || "Couldn't send. Check your internet and try again.", true); dealDraw(); return;
      }
      dealMsg(test ? "✅ Test sent. Check your phone." : "✅ Sent to " + res.sent + " customer" + (res.sent === 1 ? "" : "s") + (res.failed ? ". " + res.failed + " couldn't be reached (usually numbers that replied STOP)." : "."), false);
      if (!test) { $("adm-deal-text").value = ""; deal.photo = null; }
      dealLoad();
    }).catch(function () { deal.sending = false; dealMsg("Couldn't reach the order sheet. Check your internet and try again.", true); dealDraw(); });
  }
  // ---------- Walk-in ticket: type and print only (not saved as an order) ----------
  // Looks and works like the website's order page: tap a category, an item, its cuts.
  var OWN = "__own";
  // Staff-only menu tweaks for walk-in tickets (the customer website is unchanged):
  // Ground Beef gets its own button, so Boneless Beef doesn't list ground options here.
  var GROUND_BEEF = {
    id: "staff-ground-beef", name: "Ground Beef", unit: "lb", priceUnit: "lb",
    choices: ["Grind"], combos: [{ "Grind": ["Mota (thick)", "Regular", "Fine (ground 2 times)"] }]
  };
  // Any "Ground …" choice on walk-in tickets becomes the same three grinds
  var GRINDS = ["Ground – Mota (thick)", "Ground – Regular", "Ground – Fine (ground 2 times)"];
  function walkGrinds(it) {
    var copy = Object.assign({}, it);
    copy.combos = (it.combos || []).map(function (block) {
      var b2 = {};
      Object.keys(block).forEach(function (q) {
        var out = [], added = false;
        (block[q] || []).forEach(function (v) {
          if (/^Ground\b/i.test(v) && !/^Ground –/.test(v)) { if (!added) { out = out.concat(GRINDS); added = true; } }
          else out.push(v);
        });
        b2[q] = out;
      });
      return b2;
    });
    return copy;
  }
  var walkCatsCache = null;
  function walkCats() {
    if (walkCatsCache) return walkCatsCache;
    walkCatsCache = (M.categories || []).map(function (c) {
      if (c.id !== "beef") return Object.assign({}, c, { items: (c.items || []).map(walkGrinds) });
      var items = [];
      (c.items || []).map(walkGrinds).forEach(function (it) {
        if (it.id === "beef-boneless") {
          var copy = Object.assign({}, it);
          copy.combos = (it.combos || []).map(function (block) {
            var b2 = Object.assign({}, block);
            if (b2.Cut) b2.Cut = b2.Cut.filter(function (v) { return !/^Ground/i.test(v); });   // Ground Beef has its own button
            return b2;
          });
          items.push(copy, GROUND_BEEF);
        } else items.push(it);
      });
      if (!items.some(function (it) { return it.id === GROUND_BEEF.id; })) items.push(GROUND_BEEF);
      return Object.assign({}, c, { items: items });
    });
    return walkCatsCache;
  }

  var READY = ["Waiting now", "In 15 min", "In 30 min", "In 1 hour", "Later today"];
  // Each category gets its own color so categories stand apart from items
  var CAT_COLORS = {
    chicken: ["#8F5300", "#FFF1D6"], turkey: ["#7A4A12", "#F8EBDD"], lamb: ["#0E6464", "#DDF2F1"],
    beef: ["#9E2328", "#FBE3E3"], goat: ["#6B4423", "#F1E6DC"], veal: ["#62458A", "#ECE6F5"]
  };
  var CAT_SPARE = [["#1F5A8A", "#E2EDF7"], ["#7A3E6E", "#F5E4F0"], ["#3F5F1F", "#E8F1DD"]];
  var OTHER_COLOR = ["#4A4A4A", "#EDEDED"];
  function catColor(id, i) { return id === OWN ? OTHER_COLOR : CAT_COLORS[id] || CAT_SPARE[i % CAT_SPARE.length]; }
  function tint(node, col) { node.style.setProperty("--cat", col[0]); node.style.setProperty("--cat-tint", col[1]); }
  var READY_LATER = ["Any time", "10 AM–12 PM", "12–3 PM", "3–6 PM", "6–8 PM"];
  var walk = { items: [], sending: false, cat: "", item: "", picks: {}, unit: "lb", qty: 1, pack: "", ready: READY[0], day: "today", date: "", bags: 0 };
  var SPLIT = "__split";
  // "3 lb in 2 bags" -> "2 bags (about 1.5 lb each)"
  function bagsText() {
    var n = walk.bags, txt = n + " bags";
    if (walk.unit === "lb" && walk.qty > 0) {
      var each = Math.round(walk.qty / n * 10) / 10;
      txt += " (about " + String(each) + " lb each)";
    } else if (walk.qty > 0 && walk.qty % n === 0) {
      txt += " (" + walk.qty / n + " each)";
    }
    return txt;
  }
  // Dates in store time (Los Angeles), as yyyy-mm-dd
  function laDate(offsetDays) {
    var d = new Date(Date.now() + (offsetDays || 0) * 86400000);
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function walkDate() { return walk.day === "tomorrow" ? laDate(1) : walk.day === "pick" && walk.date ? walk.date : laDate(0); }
  function walkDayLabel() {
    var iso = walkDate(), p = iso.split("-");
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
    var txt = d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).replace(",", "");
    return iso === laDate(0) ? "Today, " + txt : iso === laDate(1) ? "Tomorrow, " + txt : txt;
  }
  function readyList() { return walkDate() === laDate(0) ? READY : READY_LATER; }
  function wItem(id) {
    for (var c = 0; c < walkCats().length; c++) {
      var its = walkCats()[c].items || [];
      for (var i = 0; i < its.length; i++) if (its[i].id === id) return its[i];
    }
    return null;
  }
  function wCombos(item) {
    var out = [];
    (item.combos || []).forEach(function (block) {
      var acc = [{}];
      (item.choices || []).forEach(function (q) {
        var next = [];
        acc.forEach(function (a) { (block[q] || []).forEach(function (v) { var b = Object.assign({}, a); b[q] = v; next.push(b); }); });
        acc = next;
      });
      out = out.concat(acc);
    });
    return out;
  }
  function wOptions(item, q, picked) {
    var qs = item.choices || [], idx = qs.indexOf(q), vals = [];
    wCombos(item).forEach(function (c) {
      for (var i = 0; i < idx; i++) if (picked[qs[i]] && c[qs[i]] !== picked[qs[i]]) return;
      if (vals.indexOf(c[q]) === -1) vals.push(c[q]);
    });
    return vals;
  }
  function wPacking(item, picks) {
    var list = (item && item.packing) || M.packing || [];
    // Staff can split into bags as small as ½ lb
    if (!(item && item.packing) && list.indexOf("½ lb packs") === -1) {
      var at = list.indexOf("1 lb packs");
      list = at < 0 ? list.concat(["½ lb packs"]) : list.slice(0, at).concat(["½ lb packs"], list.slice(at));
    }
    var skip = (item && item.packingSkip) || {};
    for (var q in skip) if (picks[q] === skip[q]) return list.slice(0, 1);
    return list.filter(function (v) { return !/^Other size/.test(v); });
  }
  function chip(label, on, onClick, cls) {
    var b = el("button", cls || "order-opt", label); b.type = "button";
    b.setAttribute(cls === "order-cat" ? "aria-selected" : "aria-pressed", on ? "true" : "false");
    b.addEventListener("click", onClick);
    return b;
  }
  function fmtAmt(q, unit) { var n = String(Math.round(q * 100) / 100); return unit === "lb" ? n + " lb" : n; }
  // Staff defaults: whole chickens and leg quarters start without skin (With skin is one tap away)
  var SKINLESS_FIRST = { "whole-chicken": 1, "whole-chicken-hand": 1, "leg-quarter": 1 };
  function wDefault(item, q, opts) {
    if (q === "Skin" && item && SKINLESS_FIRST[item.id] && opts.indexOf("Without skin") > -1) return "Without skin";
    return opts[0];
  }
  function wQuestions(item) {
    // Picks still valid for the current answers, first option picked by default
    var picked = {};
    ((item && item.choices) || []).forEach(function (q) {
      var opts = wOptions(item, q, picked);
      picked[q] = opts.indexOf(walk.picks[q]) > -1 ? walk.picks[q] : wDefault(item, q, opts);
    });
    walk.picks = picked;
    return picked;
  }
  function wRender() {
    var cats = $("adm-walk-cats"); cats.textContent = "";
    walkCats().forEach(function (c, i) {
      if (!(c.items || []).length) return;
      var b = chip(c.name, walk.cat === c.id, function () { walk.cat = c.id; wRender(); }, "order-cat");
      tint(b, catColor(c.id, i)); cats.appendChild(b);
    });
    var ob = chip("✏️ Other", walk.cat === OWN, function () { walk.cat = OWN; wPick(OWN); }, "order-cat");
    tint(ob, OTHER_COLOR); cats.appendChild(ob);
    var list = $("adm-walk-items"); list.textContent = "";
    var cat = walkCats().filter(function (c) { return c.id === walk.cat; })[0];
    list.hidden = !cat;
    var ci = walkCats().indexOf(cat);
    tint($("adm-walk-items"), catColor(walk.cat, ci < 0 ? 0 : ci));
    tint($("adm-walk-card"), catColor(walk.cat, ci < 0 ? 0 : ci));
    if (cat) (cat.items || []).forEach(function (it) { list.appendChild(chip(it.name, walk.item === it.id, function () { wPick(it.id); })); });
    wCard();
    // ticket
    var ul = $("adm-walk-list"); ul.textContent = "";
    walk.items.forEach(function (it, i) {
      var li = el("li"), d = el("div");
      d.appendChild(el("strong", null, (it.unit === "lb" ? it.qty + " lb  " : it.qty + " x  ") + it.item));
      if (it.cuts) d.appendChild(el("span", null, it.cuts));
      if (it.packing) d.appendChild(el("span", null, it.packing));
      if (it.special) d.appendChild(el("span", null, "Note: " + it.special));
      var x = el("button", null, "✕"); x.type = "button"; x.setAttribute("aria-label", "Remove " + it.item);
      x.addEventListener("click", function () { walk.items.splice(i, 1); wRender(); });
      li.appendChild(d); li.appendChild(x); ul.appendChild(li);
    });
    $("adm-walk-empty").hidden = walk.items.length > 0;
    var dy = $("adm-walk-day"); dy.textContent = "";
    [["today", "Today"], ["tomorrow", "Tomorrow"], ["pick", "📅 Pick a date"]].forEach(function (o) {
      dy.appendChild(chip(o[1], walk.day === o[0], function () {
        walk.day = o[0];
        if (o[0] === "pick" && !walk.date) walk.date = laDate(2);
        if (readyList().indexOf(walk.ready) === -1) walk.ready = readyList()[0];
        wRender();
        if (o[0] === "pick") $("adm-walk-date").focus();
      }));
    });
    $("adm-walk-date-wrap").hidden = walk.day !== "pick";
    $("adm-walk-date").min = laDate(0); $("adm-walk-date").max = laDate(90);
    if (walk.day === "pick") $("adm-walk-date").value = walk.date;
    var rd = $("adm-walk-ready"); rd.textContent = "";
    readyList().forEach(function (r) { rd.appendChild(chip(r, walk.ready === r, function () { walk.ready = r; wRender(); })); });
    $("adm-walk-print").disabled = walk.sending || !walk.items.length;
    $("adm-walk-print").textContent = walk.sending ? "Sending…" : "🖨️ Print ticket" + (walk.items.length ? " (" + walk.items.length + " item" + (walk.items.length === 1 ? "" : "s") + ")" : "");
  }
  function wPick(id) {
    var item = id === OWN ? null : wItem(id);
    walk.item = id; walk.picks = {}; walk.pack = ""; walk.bags = 0;
    walk.unit = item && item.unit !== "lb" ? "count" : "lb";
    walk.qty = 1;
    $("adm-walk-cut").value = ""; $("adm-walk-special").value = ""; $("adm-walk-own").value = "";
    wRender();
    var card = $("adm-walk-card");
    setTimeout(function () { card.scrollIntoView({ behavior: "smooth", block: "nearest" }); if (id === OWN) $("adm-walk-own").focus(); }, 30);
  }
  function wCard() {
    var card = $("adm-walk-card"), id = walk.item;
    card.hidden = !id;
    if (!id) return;
    var item = id === OWN ? null : wItem(id);
    $("adm-walk-card-title").textContent = item ? item.name : "Other item";
    $("adm-walk-own-wrap").hidden = !!item;
    var box = $("adm-walk-choices"); box.textContent = "";
    var picked = wQuestions(item);
    ((item && item.choices) || []).forEach(function (q) {
      var opts = wOptions(item, q, picked);
      if (opts.length < 2) return;                     // nothing to choose
      var wrap = el("div", "order-q"); wrap.appendChild(el("p", "order-q-label", q));
      var row = el("div", "order-opts" + (opts.length > 4 ? " order-opts-grid" : ""));
      opts.forEach(function (v) { row.appendChild(chip(v, picked[q] === v, function () { walk.picks[q] = v; wRender(); })); });
      wrap.appendChild(row); box.appendChild(wrap);
    });
    var ut = $("adm-walk-unit"); ut.textContent = "";
    [["lb", "Pounds"], ["count", "Pieces"]].forEach(function (u) {
      ut.appendChild(chip(u[1], walk.unit === u[0], function () { walk.unit = u[0]; walk.qty = 1; wRender(); }));
    });
    $("adm-walk-qty").textContent = fmtAmt(walk.qty, walk.unit);
    var packs = wPacking(item, picked), pk = $("adm-walk-pack"); pk.textContent = "";
    if (walk.pack && walk.pack !== SPLIT && packs.indexOf(walk.pack) === -1) walk.pack = "";
    $("adm-walk-pack-q").hidden = !packs.length;
    pk.appendChild(chip("No packing note", !walk.pack, function () { walk.pack = ""; wRender(); }));
    packs.forEach(function (v) { pk.appendChild(chip(v, walk.pack === v, function () { walk.pack = v; wRender(); })); });
    pk.appendChild(chip("Split into bags", walk.pack === SPLIT, function () { walk.pack = SPLIT; if (!walk.bags) walk.bags = 2; wRender(); }));
    $("adm-walk-bags").hidden = walk.pack !== SPLIT;
    if (walk.pack === SPLIT) {
      $("adm-walk-bags-val").textContent = walk.bags + " bags";
      $("adm-walk-bags-each").textContent = walk.unit === "lb" ? "≈ " + (Math.round(walk.qty / walk.bags * 10) / 10) + " lb each" : "";
    }
  }
  function wStep(dir) {
    var step = walk.unit === "lb" ? 0.5 : 1, min = walk.unit === "lb" ? 0.5 : 1;
    walk.qty = Math.max(min, Math.round((walk.qty + dir * step) * 100) / 100);
    wRender();
  }
  function wMsg(text, err) { var m = $("adm-walk-msg"); m.hidden = !text; m.textContent = text || ""; m.classList.toggle("is-err", !!err); }
  function wAdd() {
    var id = walk.item, item = id === OWN ? null : wItem(id);
    var name = item ? item.name : $("adm-walk-own").value.trim();
    if (!name) { wMsg("Type the item name.", true); $("adm-walk-own").focus(); return; }
    var own = $("adm-walk-cut").value.trim(), picks = walk.picks;
    var cuts = own || (item ? (item.choices || []).map(function (q) {
      var v = picks[q]; if (q === "BBQ cut") return v === "Yes" ? "BBQ cut" : ""; return v || "";
    }).filter(Boolean).join(", ") : "");
    walk.items.push({ item: name, qty: walk.qty, unit: walk.unit, cuts: cuts, packing: walk.pack === SPLIT ? bagsText() : walk.pack, special: $("adm-walk-special").value.trim() });
    walk.item = ""; if (walk.cat === OWN) walk.cat = "";
    wMsg(""); wRender();
    toast("Added: " + name);
  }
  function wPrint() {
    if (!walk.items.length || walk.sending) return;
    walk.sending = true; wRender(); wMsg("");
    api({ action: "quickPrint", order: { name: $("adm-walk-name").value.trim(), day: walkDayLabel(), ready: walk.ready, notes: $("adm-walk-notes").value.trim(), items: walk.items } })
      .then(function (res) {
        walk.sending = false;
        if (!res || !res.ok || res.orderNumber == null) {
          var e = res && res.error;
          wMsg(e === "printing_off" ? "Printing is off: add PRINT_KEY to the order sheet script." :
            e === "no_items" ? "Add at least one item." :
            res && res.ok ? "Paste the newest Code.gs into the order sheet script and deploy a new version." :
            "Couldn't send. Check your internet and try again.", true);
          wRender(); return;
        }
        wTrack({ id: res.id || "", num: res.orderNumber, name: $("adm-walk-name").value.trim(), day: walkDayLabel(), ready: walk.ready,
          notes: $("adm-walk-notes").value.trim(), items: walk.items.slice() });
        walk.items = []; walk.ready = READY[0]; walk.day = "today"; walk.date = ""; walk.item = ""; $("adm-walk-name").value = ""; $("adm-walk-notes").value = "";
        wRender();
      })
      .catch(function () { walk.sending = false; wRender(); wMsg("Couldn't reach the order sheet. Check your internet and try again.", true); });
  }
  // After printing: show the ticket and keep checking until the printer has printed it
  var LATE_MS = 75000;
  function wResult(state) {
    var t = walk.last, box = $("adm-walk-result");
    var label = t && t.name ? t.name : t && t.num;
    if (!t) { box.hidden = true; return; }
    box.hidden = false;
    box.classList.toggle("is-ok", state === "printed");
    box.classList.toggle("is-late", state === "late");
    $("adm-walk-result-title").textContent =
      state === "printed" ? "✅ Printed: " + label :
      state === "late" ? "⚠️ Not printed yet: " + label :
      state === "unknown" ? "✅ Sent to the printer: " + label :
      "⏳ Waiting for the printer… " + label;
    $("adm-walk-result-help").textContent =
      state === "late" ? "The printer may be off, out of paper, or too far from the laptop (check the icon near the laptop's clock). It will print by itself once the printer is back. Meanwhile, here is the ticket to write down:" :
      state === "unknown" ? "It prints in about 15 seconds. (Paste the newest Code.gs to see when it has printed.)" :
      state === "printed" ? "" : "Usually takes 10–20 seconds.";
    var tk = $("adm-walk-result-ticket"); tk.textContent = "";
    var head = [t.name || "Walk-in", t.day, t.ready].filter(Boolean).join(" · ");
    tk.appendChild(el("p", null, head));
    t.items.forEach(function (it) {
      var p = el("p"); p.appendChild(el("b", null, (it.unit === "lb" ? it.qty + " lb " : it.qty + " x ") + it.item));
      [it.cuts, it.packing, it.special ? "Note: " + it.special : ""].filter(Boolean).forEach(function (x) { p.appendChild(document.createElement("br")); p.appendChild(document.createTextNode(x)); });
      tk.appendChild(p);
    });
    if (t.notes) tk.appendChild(el("p", null, "Notes: " + t.notes));
  }
  function wTrack(t) {
    clearTimeout(walk.timer);
    walk.last = t; t.at = Date.now();
    if (!t.id) { wResult("unknown"); return; }
    wResult("waiting");
    var poll = function () {
      if (walk.last !== t) return;
      api({ action: "ticketStatus", ids: [t.id] }).then(function (res) {
        if (walk.last !== t) return;
        var st = res && res.ok && res.status ? res.status[t.id] : undefined;
        if (st === undefined && !(res && res.status)) { wResult("unknown"); return; }
        if (st) { wResult("printed"); return; }
        var age = Date.now() - t.at;
        wResult(age >= LATE_MS ? "late" : "waiting");
        if (age < 15 * 60000) walk.timer = setTimeout(poll, age < 90000 ? 4000 : 15000);
      }).catch(function () {
        if (walk.last !== t) return;
        var age = Date.now() - t.at;
        if (age >= LATE_MS) wResult("late");
        if (age < 15 * 60000) walk.timer = setTimeout(poll, 10000);
      });
    };
    walk.timer = setTimeout(poll, 4000);
  }
  $("adm-walk-result-ok").addEventListener("click", function () { clearTimeout(walk.timer); walk.last = null; wResult(); });
  function wOpen() {
    $("adm-walk").hidden = false; $("adm-walk-bg").hidden = false; wMsg("");
    if (!walk.cat) walk.cat = (walkCats()[0] || {}).id || "";
    wRender();
  }
  function wClose() { if (walk.sending) return; $("adm-walk").hidden = true; $("adm-walk-bg").hidden = true; }
  // Section tabs: walk-in and deal panels show inside the page while their tab is selected
  function navSync() {
    var walk = !$("adm-walk").hidden, dealOn = !$("adm-deal").hidden;
    document.body.classList.toggle("mode-panel", walk || dealOn);
    $("adm-nav-orders").setAttribute("aria-selected", walk || dealOn ? "false" : "true");
    $("adm-walk-open").setAttribute("aria-selected", walk ? "true" : "false");
    $("adm-deal-open").setAttribute("aria-selected", dealOn ? "true" : "false");
  }
  if (window.MutationObserver) {
    var navObs = new MutationObserver(navSync);
    navObs.observe($("adm-walk"), { attributes: true, attributeFilter: ["hidden"] });
    navObs.observe($("adm-deal"), { attributes: true, attributeFilter: ["hidden"] });
  }
  $("adm-nav-orders").addEventListener("click", function () {
    if (!$("adm-walk").hidden) $("adm-walk-close").click();
    if (!$("adm-deal").hidden) $("adm-deal-close").click();
    navSync(); window.scrollTo(0, 0);
  });
  $("adm-walk-open").addEventListener("click", function () { if (!$("adm-deal").hidden) $("adm-deal-close").click(); window.scrollTo(0, 0); }, true);
  $("adm-deal-open").addEventListener("click", function () { if (!$("adm-walk").hidden) $("adm-walk-close").click(); window.scrollTo(0, 0); }, true);
  $("adm-walk-open").addEventListener("click", wOpen);
  $("adm-walk-close").addEventListener("click", wClose);
  $("adm-walk-bg").addEventListener("click", wClose);
  $("adm-walk-minus").addEventListener("click", function () { wStep(-1); });
  $("adm-walk-bags-minus").addEventListener("click", function () { walk.bags = Math.max(2, walk.bags - 1); wRender(); });
  $("adm-walk-bags-plus").addEventListener("click", function () { walk.bags = Math.min(30, walk.bags + 1); wRender(); });
  $("adm-walk-plus").addEventListener("click", function () { wStep(1); });
  $("adm-walk-addbtn").addEventListener("click", wAdd);
  $("adm-walk-print").addEventListener("click", wPrint);
  $("adm-walk-date").addEventListener("change", function () {
    var v = $("adm-walk-date").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    if (v < laDate(0)) v = laDate(0);
    walk.date = v;
    if (readyList().indexOf(walk.ready) === -1) walk.ready = readyList()[0];
    wRender();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("adm-walk").hidden) wClose(); });
  $("adm-deal-open").addEventListener("click", dealOpen);
  $("adm-deal-close").addEventListener("click", dealClose);
  $("adm-deal-bg").addEventListener("click", dealClose);
  $("adm-deal-text").addEventListener("input", dealDraw);
  $("adm-deal-test").addEventListener("click", function () { dealSend(true); });
  $("adm-deal-send").addEventListener("click", function () { dealSend(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("adm-deal").hidden) dealClose(); });

  // ---------- dates ----------
  function todayISO() {
    var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return p.slice(0, 10);
  }
  function dayLabel(o) {
    if (!o.date) return o.dayText || "";
    var t = todayISO(), d = new Date(o.date + "T12:00:00");
    var tom = new Date(t + "T12:00:00"); tom.setDate(tom.getDate() + 1);
    var name = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    if (o.date === t) return "Today, " + name;
    if (d.toDateString() === tom.toDateString()) return "Tomorrow, " + name;
    return name;
  }
  function timeStart(t) {
    var m = String(t || "").match(/(\d{1,2})(?::(\d\d))?\s*(AM|PM)?/i);
    if (!m) return 0;
    var h = +m[1] % 12, pm = /pm/i.test(m[3] || "") || (!m[3] && h < 8);
    return (h + (pm ? 12 : 0)) * 60 + (+m[2] || 0);
  }

  // ---------- list ----------
  var TABS = [
    { id: "active", label: "To do", test: function (o) { return o.status !== "Done" && o.status !== "Cancelled"; } },
    { id: "today", label: "Today", test: function (o) { return o.date === todayISO() && o.status !== "Cancelled"; } },
    { id: "done", label: "Done", test: function (o) { return o.status === "Done" || o.status === "Cancelled"; } },
    { id: "chats", label: "💬 Chats", chats: true }
  ];
  function render() {
    var tabsEl = $("adm-tabs"); tabsEl.textContent = "";
    TABS.forEach(function (t) {
      if (t.chats && chatsOn === false) return;   // hide until the sheet script is updated
      var n = t.chats ? chats.filter(needsReply).length : orders.filter(t.test).length;
      var b = el("button", "adm-tab"); b.type = "button"; b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", t.id === tab ? "true" : "false");
      b.appendChild(document.createTextNode(t.label + " "));
      b.appendChild(el("span", "adm-count", String(n)));
      if (t.chats && n) b.classList.add("has-chat");
      b.addEventListener("click", function () { tab = t.id; if (t.chats) { openChat = ""; loadChats(); } render(); chatPolling(); });
      tabsEl.appendChild(b);
    });
    if (tab === "chats") { var cl = $("adm-list"); cl.textContent = ""; renderChats(cl); return; }
    var t = TABS.filter(function (x) { return x.id === tab; })[0];
    var list = orders.filter(t.test).slice();
    if (tab === "done") list.sort(function (a, b) { return (b.statusAt || b.sentAt).localeCompare(a.statusAt || a.sentAt); });
    else list.sort(function (a, b) {
      return (a.date || "9999").localeCompare(b.date || "9999") || timeStart(a.time) - timeStart(b.time) || a.sentAt.localeCompare(b.sentAt);
    });
    var ul = $("adm-list"); ul.textContent = "";
    list.forEach(function (o) { ul.appendChild(card(o)); });
    var empty = $("adm-empty");
    empty.hidden = list.length > 0;
    empty.textContent = tab === "done" ? "No finished orders in the last 2 weeks." : tab === "today" ? "No orders for today." : "All caught up. New orders will show up here.";
  }

  var STATUS_CLASS = { "New": "is-new", "Confirmed": "is-confirmed", "Ready": "is-ready", "Out for delivery": "is-ready", "Done": "is-done", "Cancelled": "is-cancelled" };
  function money(n) { return n === "" || n == null || isNaN(n) ? "" : "$" + Number(n).toFixed(2); }
  function digits(p) { return String(p || "").replace(/\D/g, ""); }

  function card(o) {
    var li = el("li", "adm-card " + (STATUS_CLASS[o.status] || ""));
    var top = el("div", "adm-card-top");
    top.appendChild(el("span", "adm-badge " + (STATUS_CLASS[o.status] || ""), o.status));
    if (o.updated) top.appendChild(el("span", "adm-badge is-updated", "Customer changed it"));
    var CALL_BADGE = { "Calling": "📞 Calling store…", "Confirmed by phone": "📞 Answered", "No answer": "📞 No answer" };
    if (CALL_BADGE[o.callStatus]) top.appendChild(el("span", "adm-badge adm-call" + (o.callStatus === "No answer" ? " is-new" : ""), CALL_BADGE[o.callStatus]));
    top.appendChild(el("span", "adm-num", o.num));
    li.appendChild(top);

    var when = el("p", "adm-when");
    when.appendChild(el("span", "adm-mode " + (o.mode === "delivery" ? "is-delivery" : ""), o.mode === "delivery" ? "Delivery" : "Pickup"));
    when.appendChild(document.createTextNode(" " + dayLabel(o) + (o.time ? " · " + o.time : "")));
    li.appendChild(when);

    var who = el("div", "adm-who");
    who.appendChild(el("strong", null, o.name || "No name"));
    var links = el("span", "adm-links");
    var ph = digits(o.phone);
    if (ph) {
      var full = ph.length === 10 ? "1" + ph : ph;
      var call = el("a", null, "Call"); call.href = "tel:+" + full; links.appendChild(call);
      var txt = el("a", null, "Text"); txt.href = "sms:+" + full; links.appendChild(txt);
      var wa = el("a", null, "WhatsApp"); wa.href = "https://wa.me/" + (ph.length === 10 ? "1" + ph : ph); wa.target = "_blank"; wa.rel = "noopener"; links.appendChild(wa);
    }
    who.appendChild(links);
    li.appendChild(who);
    if (o.mode === "delivery" && o.address) {
      var ad = el("a", "adm-address", o.address);
      ad.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(o.address); ad.target = "_blank"; ad.rel = "noopener";
      li.appendChild(ad);
    }

    var items = el("ul", "adm-items");
    String(o.items || "").split(/;\s*/).filter(Boolean).forEach(function (t) { items.appendChild(el("li", null, t)); });
    li.appendChild(items);
    if (o.notes) li.appendChild(el("p", "adm-notes", "Note: " + o.notes));
    if (o.mode === "delivery" && (o.status === "New" || o.status === "Confirmed"))
      li.appendChild(el("p", "adm-pay-note", "Delivery: collect payment (Zelle or card link) before it goes out."));

    var foot = el("div", "adm-card-foot");
    var tot = el("p", "adm-total");
    if (o.finalTotal !== "" && o.finalTotal != null) { tot.appendChild(el("strong", null, money(o.finalTotal))); tot.appendChild(document.createTextNode(" final")); }
    else if (o.estimate !== "" && o.estimate != null) { tot.appendChild(document.createTextNode("Estimate ")); tot.appendChild(el("strong", null, money(o.estimate))); }
    tot.appendChild(el("span", "adm-channel", " · via " + (o.channel || "website")));
    foot.appendChild(tot);
    li.appendChild(foot);

    var acts = el("div", "adm-actions");
    nextSteps(o).forEach(function (s, i) {
      var b = el("button", "btn " + (i === 0 ? "btn-primary" : "btn-outline") + " adm-act", s.label); b.type = "button";
      b.addEventListener("click", function () { changeStatus(o, s.status); });
      acts.appendChild(b);
    });
    var more = el("select", "adm-more"); more.setAttribute("aria-label", "Change status of " + o.num);
    more.appendChild(new Option("Change status…", ""));
    ["New", "Confirmed", o.mode === "delivery" ? "Out for delivery" : "Ready", "Done", "Cancelled"].forEach(function (st) {
      if (st !== o.status) more.appendChild(new Option(st, st));
    });
    more.addEventListener("change", function () { var v = more.value; more.value = ""; if (v) changeStatus(o, v); });
    acts.appendChild(more);
    li.appendChild(acts);
    return li;
  }
  function nextSteps(o) {
    var ready = o.mode === "delivery" ? { label: "Out for delivery", status: "Out for delivery" } : { label: "Ready for pickup", status: "Ready" };
    switch (o.status) {
      case "New": return [{ label: "Confirm order", status: "Confirmed" }];
      case "Confirmed": return [ready];
      case "Ready": case "Out for delivery": return [{ label: "Mark done", status: "Done" }];
      default: return [];
    }
  }

  // ---------- status (staff text customers themselves) ----------
  function changeStatus(o, status) {
    if (o.mode === "delivery" && status === "Out for delivery" &&
        !window.confirm("Delivery orders must be paid before they go out. Has " + o.name + " paid?")) return;
    if (status === "Cancelled" && !window.confirm("Cancel order " + o.num + " for " + o.name + "?")) return;
    ackOrder(o);
    var before = o.status;
    save(o, status, function () { toast(o.num + " marked " + status, function () { save(o, before); }); });
    if (MESSAGE_STATUSES.indexOf(status) > -1 && digits(o.phone)) openSheet(o, status);
  }

  // ---------- optional customer update (WhatsApp on a computer; text or WhatsApp on a phone) ----------
  var MESSAGE_STATUSES = ["Confirmed", "Ready", "Out for delivery", "Cancelled"];
  var onPhone = /iPhone|iPod|Android.*Mobile|Mobile.*Android|Windows Phone/i.test(navigator.userAgent) ||
    (/iPad|Android/i.test(navigator.userAgent) && Math.min(screen.width, screen.height) < 600);
  var isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  var sheetCtx = null;
  function firstName(n) { return String(n || "").trim().split(/\s+/)[0] || "there"; }
  function messageFor(o, status) {
    var hi = "Hi " + firstName(o.name) + ", this is " + (store.name || "Super Al-Amin Halal Market") + ". ";
    var when = dayLabel(o).replace(/^(Today|Tomorrow), /, function (m, w) { return w.toLowerCase() + ", "; }) + (o.time ? ", " + o.time : "");
    var where = (store.street || "18220 Prairie Ave") + ", " + (store.city || "Torrance");
    switch (status) {
      case "Confirmed": return hi + "Your order " + o.num + " is confirmed for " + (o.mode === "delivery" ? "delivery" : "pickup") + " " + when + ". Thank you!";
      case "Ready": return hi + "Your order " + o.num + " is ready for pickup at " + where + ". See you soon!";
      case "Out for delivery": return hi + "Your order " + o.num + " is on its way to you now. Thank you!";
      case "Cancelled": return hi + "Your order " + o.num + " has been cancelled. If you have any questions, please call us at " + (store.phoneDisplay || "(310) 538-1188") + ".";
      default: return hi;
    }
  }
  function fullPhone(o) { var p = digits(o.phone); return p.length === 10 ? "1" + p : p; }
  function openSheet(o, status) {
    sheetCtx = { o: o, status: status };
    $("adm-sheet-sub").textContent = o.name + " · " + o.num + " · marked " + status;
    $("adm-msg").value = messageFor(o, status);
    $("adm-send-sms").hidden = !onPhone;
    $("adm-send-wa").textContent = onPhone ? "Send on WhatsApp" : "Open in WhatsApp";
    $("adm-send-web").hidden = onPhone;
    updateWebLink();
    $("adm-sheet").hidden = false; $("adm-sheet-bg").hidden = false;
    document.body.classList.add("sheet-open");
  }
  // Links are kept up to date as the message is edited, so a tap opens the app directly
  function updateWebLink() {
    if (!sheetCtx) return;
    var ph = fullPhone(sheetCtx.o), msg = encodeURIComponent($("adm-msg").value.trim());
    var wa = $("adm-send-wa");
    if (onPhone) { wa.href = "https://wa.me/" + ph + "?text=" + msg; wa.target = "_blank"; }
    else { wa.href = "whatsapp://send?phone=" + ph + "&text=" + msg; wa.removeAttribute("target"); }   // WhatsApp desktop app
    $("adm-send-web").href = "https://web.whatsapp.com/send?phone=" + ph + "&text=" + msg;
  }
  function closeSheet() {
    $("adm-sheet").hidden = true; $("adm-sheet-bg").hidden = true; sheetCtx = null;
    document.body.classList.remove("sheet-open");
  }
  $("adm-msg").addEventListener("input", updateWebLink);
  $("adm-sheet-close").addEventListener("click", closeSheet);
  $("adm-sheet-bg").addEventListener("click", closeSheet);
  $("adm-skip").addEventListener("click", closeSheet);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("adm-sheet").hidden) closeSheet(); });
  $("adm-send-wa").addEventListener("click", function () { setTimeout(closeSheet, 100); });
  $("adm-send-sms").addEventListener("click", function () {
    if (!sheetCtx) return;
    var ph = fullPhone(sheetCtx.o), msg = encodeURIComponent($("adm-msg").value.trim());
    closeSheet();
    location.href = "sms:+" + ph + (isIOS ? "&" : "?") + "body=" + msg;
  });
  $("adm-send-web").addEventListener("click", function () { setTimeout(closeSheet, 100); });
  function save(o, status, onOk) {
    var before = { status: o.status, statusAt: o.statusAt };
    o.status = status; o.statusAt = new Date().toISOString();   // show it right away
    render();
    api({ action: "status", order: o.num, status: status }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || "save");
      if (onOk) onOk();
    }).catch(function () {
      o.status = before.status; o.statusAt = before.statusAt; render();
      toast("Couldn't save the status for " + o.num + ". Please try again.");
    });
  }

  // ---------- new order alarm: chime + voice + banner + notification, repeats until "Got it" ----------
  var ACK_KEY = "alamin-admin-ack", SOUND_KEY = "alamin-admin-sound";
  var acked = {};
  try { acked = JSON.parse(localStorage.getItem(ACK_KEY) || "{}") || {}; } catch (e) { acked = {}; }
  var soundOn = true;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch (e) { /* ignore */ }
  var audioCtx = null, ringTimer = null, titleTimer = null, rung = {}, baseTitle = document.title;
  function alarmKey(o) { return o.num + "|" + (o.sentAt || ""); }   // an edited order alarms again
  function pendingOrders() { return orders.filter(function (o) { return o.status === "New" && !acked[alarmKey(o)]; }); }
  function saveAcks() {
    // keep the list small: only keys for orders still on the page
    var keep = {}; orders.forEach(function (o) { var k = alarmKey(o); if (acked[k]) keep[k] = 1; });
    chats.forEach(function (c) { var k = chatKey(c); if (acked[k]) keep[k] = 1; });
    acked = keep;
    try { localStorage.setItem(ACK_KEY, JSON.stringify(acked)); } catch (e) { /* ignore */ }
  }
  var chatRung = {};
  function chatKey(c) { return c.id + "|" + lastMsg(c).at; }
  function pendingChats() { return chats.filter(function (c) { return needsReply(c) && !acked[chatKey(c)]; }); }
  function ackChat(c) {
    acked[chatKey(c)] = 1;
    try { localStorage.setItem(ACK_KEY, JSON.stringify(acked)); } catch (e) { /* ignore */ }
    setTimeout(checkAlarm, 0);
  }
  function chatAnnounce(list) {
    return list.length > 1 ? "You have " + list.length + " new chat messages." : "New chat message from " + firstName(chatName(list[0])) + ".";
  }
  function ackOrder(o) { acked[alarmKey(o)] = 1; saveAcks(); setTimeout(checkAlarm, 0); }
  function unlockAudio() {
    try {
      if (!audioCtx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); }
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    } catch (e) { /* no sound on this device */ }
    if (window.speechSynthesis) try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch (e) { /* ignore */ }
    updateEnable();
  }
  function audioReady() { return !!(audioCtx && audioCtx.state === "running"); }
  function updateEnable() { $("adm-enable").hidden = !soundOn || audioReady() || $("adm-app").hidden; }
  function chime() {
    if (!audioReady()) return;
    var t = audioCtx.currentTime;
    [[880, 0], [660, .28], [880, .7], [660, .98]].forEach(function (n) {
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t + n[1]);
      g.gain.exponentialRampToValueAtTime(0.5, t + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.26);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + n[1]); o.stop(t + n[1] + 0.3);
    });
  }
  function spokenTime(t) { return String(t || "").replace(/\s*[–-]\s*/g, " to "); }
  function announceText(list) {
    if (list.length > 1) return "You have " + list.length + " new online orders.";
    var o = list[0];
    var day = dayLabel(o).replace(/,.*$/, "");
    return "New online order from " + firstName(o.name) + ", " + (o.mode === "delivery" ? "delivery" : "pickup") +
      (day ? " " + day.toLowerCase() : "") + (o.time ? ", " + spokenTime(o.time) : "") + ".";
  }
  function speak(text) {
    if (!window.speechSynthesis) return;
    try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(text); u.rate = 0.95; u.lang = "en-US"; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }
  function notify(list) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      var n = new Notification(list.length > 1 ? list.length + " new orders" : "New order from " + list[0].name,
        { body: list.length > 1 ? "Open the order page to see them." : announceText(list), tag: "alamin-order", renotify: true, icon: "../images/apple-touch-icon.png" });
      n.onclick = function () { window.focus(); n.close(); };
    } catch (e) { /* ignore */ }
  }
  function ring(list, chatList) {
    if (!soundOn) return;
    chime();
    var say = list.length ? announceText(list) : chatAnnounce(chatList || []);
    setTimeout(function () { speak(say); }, 1300);
    if (navigator.vibrate) try { navigator.vibrate([300, 150, 300]); } catch (e) { /* ignore */ }
  }
  function checkAlarm() {
    var list = pendingOrders(), box = $("adm-alarm"), cl = pendingChats();
    // a chat the staff member is looking at right now doesn't need an alarm
    if (tab === "chats" && openChat && !document.hidden) cl.filter(function (c) { return c.id === openChat; }).forEach(function (c) { acked[chatKey(c)] = 1; });
    cl = pendingChats();
    if (!list.length && cl.length) {
      $("adm-alarm-title").textContent = cl.length > 1 ? "💬 " + cl.length + " new chat messages" : "💬 New chat from " + chatName(cl[0]);
      $("adm-alarm-sub").textContent = cl.length > 1 ? "" : String(lastMsg(cl[0]).text).slice(0, 90);
      box.hidden = false;
      var freshC = cl.filter(function (c) { return !chatRung[chatKey(c)]; });
      if (freshC.length) {
        freshC.forEach(function (c) { chatRung[chatKey(c)] = 1; });
        ring([], cl);
        if ("Notification" in window && Notification.permission === "granted") try {
          var n = new Notification(chatAnnounce(freshC), { body: String(lastMsg(freshC[0]).text).slice(0, 120), tag: "alamin-chat", renotify: true, icon: "../images/apple-touch-icon.png" });
          n.onclick = function () { window.focus(); tab = "chats"; openChat = freshC[0].id; render(); n.close(); };
        } catch (e) { /* ignore */ }
      }
      if (!ringTimer) ringTimer = setInterval(function () { var l = pendingOrders(), c2 = pendingChats(); if (l.length || c2.length) ring(l, c2); }, 30000);
      if (!titleTimer) { var f2 = false; titleTimer = setInterval(function () { f2 = !f2; document.title = f2 ? "💬 New chat!" : baseTitle; }, 1000); }
      return;
    }
    if (!list.length) {
      box.hidden = true; clearInterval(ringTimer); ringTimer = null;
      clearInterval(titleTimer); titleTimer = null; document.title = baseTitle;
      return;
    }
    $("adm-alarm-title").textContent = list.length > 1 ? "🔔 " + list.length + " new orders!" : "🔔 New order from " + list[0].name;
    $("adm-alarm-sub").textContent = list.length > 1
      ? list.map(function (o) { return o.name; }).join(", ")
      : (list[0].mode === "delivery" ? "Delivery" : "Pickup") + " · " + dayLabel(list[0]) + (list[0].time ? " · " + list[0].time : "");
    box.hidden = false;
    var fresh = list.filter(function (o) { return !rung[alarmKey(o)]; });
    if (fresh.length) {
      fresh.forEach(function (o) { rung[alarmKey(o)] = 1; });
      ring(list); notify(fresh);
    }
    if (!ringTimer) ringTimer = setInterval(function () { var l = pendingOrders(), c2 = pendingChats(); if (l.length || c2.length) ring(l, c2); }, 30000);
    if (!titleTimer) {
      var flip = false;
      titleTimer = setInterval(function () { flip = !flip; document.title = flip ? "🔔 New order!" : baseTitle; }, 1000);
    }
  }
  $("adm-alarm-ok").addEventListener("click", function () {
    unlockAudio();
    pendingOrders().forEach(function (o) { acked[alarmKey(o)] = 1; });
    pendingChats().forEach(function (c) { acked[chatKey(c)] = 1; });
    saveAcks(); checkAlarm();
    if (window.speechSynthesis) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  });
  function soundLabel() {
    var b = $("adm-sound"); b.textContent = soundOn ? "🔔 Alerts on" : "🔕 Alerts off"; b.setAttribute("aria-pressed", soundOn ? "true" : "false");
  }
  $("adm-sound").addEventListener("click", function () {
    soundOn = !soundOn;
    try { localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off"); } catch (e) { /* ignore */ }
    soundLabel();
    if (soundOn) {
      unlockAudio(); chime();
      if ("Notification" in window && Notification.permission === "default") try { Notification.requestPermission(); } catch (e) { /* ignore */ }
    } else if (window.speechSynthesis) try { speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    updateEnable();
  });
  $("adm-enable").addEventListener("click", function () {
    unlockAudio(); chime();
    if ("Notification" in window && Notification.permission === "default") try { Notification.requestPermission(); } catch (e) { /* ignore */ }
    var l = pendingOrders(); if (l.length) setTimeout(function () { speak(announceText(l)); }, 1300);
  });
  soundLabel();

  var toastTimer = null;
  function toast(msg, undo) {
    var t = $("adm-toast"); t.textContent = msg;
    if (undo) {
      var u = el("button", "adm-undo", "Undo"); u.type = "button";
      u.addEventListener("click", function () { t.classList.remove("is-on"); undo(); });
      t.appendChild(u);
    }
    t.classList.add("is-on");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("is-on"); }, undo ? 5000 : 2600);
  }

  // ---------- start ----------
  if (!API) { showLogin("The order sheet link is missing (orderLogUrl in meat-menu.js)."); return; }
  if (pass) load(true); else showLogin("");
})();
