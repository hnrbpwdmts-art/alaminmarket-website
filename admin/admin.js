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
  var walk = { items: [], sending: false, cat: "", item: "", picks: {}, unit: "lb", qty: 1, pack: "", ready: READY[0], day: "today", date: "", bags: 0,
    addTo: null, recent: null, recentDay: "today", recentBusy: false, recentErr: "" };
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
    // Boneless beef starts without fat (With fat is one tap away)
    if (q === "Fat" && item && item.id === "beef-boneless" && opts.indexOf("Without fat") > -1) return "Without fat";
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
    $("adm-walk-print").textContent = walk.sending ? "Sending…" : (walk.addTo ? "🖨️ Print add-on ticket" : "🖨️ Print ticket") + (walk.items.length ? " (" + walk.items.length + " item" + (walk.items.length === 1 ? "" : "s") + ")" : "");
    var a = walk.addTo;
    $("adm-walk-addon").hidden = !a;
    $("adm-walk-who").hidden = !!a;
    $("adm-walk").classList.toggle("is-addon", !!a);
    if (a) {
      $("adm-walk-addon-title").textContent = "➕ Adding items to " + (a.name || "walk-in") + " #" + String(a.num).split("-").pop();
      $("adm-walk-addon-sub").textContent = "Pick the extra items below. They print on their own ADD-ON ticket and are saved with this walk-in.";
    }
    wRecentRender();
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
    var addTo = walk.addTo;
    api({ action: "quickPrint", order: { name: addTo ? addTo.name : $("adm-walk-name").value.trim(), phone: addTo ? "" : $("adm-walk-phone").value.trim(),
      addTo: addTo ? addTo.num : "", day: walkDayLabel(), ready: walk.ready, notes: $("adm-walk-notes").value.trim(), items: walk.items } })
      .then(function (res) {
        walk.sending = false;
        if (!res || !res.ok || res.orderNumber == null) {
          var e = res && res.error;
          wMsg(e === "printing_off" ? "Printing is off: add PRINT_KEY to the order sheet script." :
            e === "no_items" ? "Add at least one item." :
            e === "not_found" ? "Couldn't find that walk-in ticket (only the last few days can get add-ons). Cancel the add-on and print a new ticket." :
            addTo && res && res.ok ? "Add-ons start working once the order sheet updates itself (within an hour). Cancel the add-on to print a normal ticket." :
            res && res.ok ? "Paste the newest Code.gs into the order sheet script and deploy a new version." :
            "Couldn't send. Check your internet and try again.", true);
          wRender(); return;
        }
        wTrack({ id: res.id || "", num: res.orderNumber, name: (addTo ? (addTo.name || addTo.num) + " (add-on)" : $("adm-walk-name").value.trim()), day: walkDayLabel(), ready: walk.ready,
          notes: $("adm-walk-notes").value.trim(), items: walk.items.slice() });
        walk.items = []; walk.ready = READY[0]; walk.day = "today"; walk.date = ""; walk.item = ""; walk.addTo = null;
        $("adm-walk-name").value = ""; $("adm-walk-phone").value = ""; $("adm-walk-notes").value = "";
        wRender(); wRecentLoad();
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
  // ---------- Recent walk-ins (saved in the Walk-ins tab) and add-on tickets ----------
  var RECENT_DAYS = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"]];
  function laDayOf(iso) {
    var d = new Date(iso); if (isNaN(d)) return "";
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
  function wRecentLoad() {
    if (walk.recentBusy) return;
    walk.recentBusy = true; walk.recentErr = ""; wRecentRender();
    api({ action: "walkins", days: 8 }).then(function (res) {
      walk.recentBusy = false;
      if (res && res.ok && Array.isArray(res.walkins)) walk.recent = res.walkins;
      else walk.recentErr = res && res.ok ? "The walk-in list turns on once the order sheet updates itself (within an hour). Tickets still print." : "Couldn't load walk-ins. Tap Refresh to try again.";
      wRecentRender();
    }).catch(function () { walk.recentBusy = false; walk.recentErr = "Couldn't reach the order sheet. Tap Refresh to try again."; wRecentRender(); });
  }
  function wRecentShown() {
    var today = laDate(0), yest = laDate(-1);
    return (walk.recent || []).filter(function (w) {
      var d = laDayOf(w.parts[0] && w.parts[0].at);
      return walk.recentDay === "today" ? d === today : walk.recentDay === "yesterday" ? d === yest : true;
    });
  }
  function wRecentRender() {
    var days = $("adm-walk-recent-days"); if (!days) return;
    days.textContent = "";
    RECENT_DAYS.forEach(function (o) { days.appendChild(chip(o[1], walk.recentDay === o[0], function () { walk.recentDay = o[0]; wRecentRender(); })); });
    var shown = wRecentShown(), todayCount = walk.recent ? (walk.recent.filter(function (w) { return laDayOf(w.parts[0] && w.parts[0].at) === laDate(0); }).length) : null;
    $("adm-walk-recent-count").textContent = todayCount == null ? "" : todayCount + " today";
    var msg = $("adm-walk-recent-msg");
    msg.textContent = walk.recentBusy && !walk.recent ? "Loading…" : walk.recentErr || (walk.recent && !shown.length ? "No walk-in tickets " + (walk.recentDay === "week" ? "in the last 7 days." : walk.recentDay + ".") : "");
    msg.hidden = !msg.textContent;
    $("adm-walk-recent-refresh").disabled = walk.recentBusy;
    var ul = $("adm-walk-recent-list"); ul.textContent = "";
    shown.forEach(function (w) {
      var li = el("li", "adm-walk-rec" + (walk.addTo && walk.addTo.num === w.num ? " is-active" : ""));
      var head = el("div", "adm-walk-rec-head");
      var t = el("div");
      t.appendChild(el("strong", null, (w.name || "Walk-in") + "  #" + String(w.num).split("-").pop()));
      t.appendChild(el("span", null, [w.num, w.parts[0] && w.parts[0].time, w.phone ? fmtPhone(w.phone) : ""].filter(Boolean).join(" · ")));
      head.appendChild(t);
      var b = el("button", "btn btn-primary adm-walk-rec-add", walk.addTo && walk.addTo.num === w.num ? "Adding…" : "➕ Add items");
      b.type = "button"; b.disabled = walk.sending;
      b.addEventListener("click", function () { wStartAddon(w); });
      head.appendChild(b); li.appendChild(head);
      w.parts.forEach(function (p, i) {
        var box = el("div", "adm-walk-rec-part");
        box.appendChild(el("p", "adm-walk-rec-kind", (i === 0 ? "Ticket" : p.kind) + " · " + [p.time, p.day, p.ready].filter(Boolean).join(" · ")));
        (p.items || []).forEach(function (it) {
          var line = el("p", "adm-walk-rec-item");
          line.appendChild(el("b", null, (it.unit === "lb" ? it.qty + " lb " : it.qty + " x ") + it.item));
          var extra = [it.cuts, it.packing, it.special ? "Note: " + it.special : ""].filter(Boolean).join(" · ");
          if (extra) line.appendChild(document.createTextNode(" — " + extra));
          box.appendChild(line);
        });
        if (p.notes) box.appendChild(el("p", "adm-walk-rec-item", "Notes: " + p.notes));
        li.appendChild(box);
      });
      ul.appendChild(li);
    });
  }
  function fmtPhone(p) { var m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p); return m ? "(" + m[1] + ") " + m[2] + "-" + m[3] : p; }
  function wStartAddon(w) {
    if (walk.sending) return;
    walk.addTo = { num: w.num, name: w.name || "" };
    walk.day = "today"; walk.date = ""; walk.ready = READY[0];
    $("adm-walk-notes").value = "";
    $("adm-walk-recent").open = false;
    wMsg(""); wRender();
    toast("Pick the extra items for " + (w.name || w.num));
    setTimeout(function () { $("adm-walk-addon").scrollIntoView({ behavior: "smooth", block: "start" }); }, 30);
  }
  $("adm-walk-addon-cancel").addEventListener("click", function () { walk.addTo = null; wMsg(""); wRender(); });
  $("adm-walk-recent-refresh").addEventListener("click", wRecentLoad);
  $("adm-walk-recent").addEventListener("toggle", function () { if ($("adm-walk-recent").open && !walk.recent && !walk.recentBusy) wRecentLoad(); });
  function wOpen() {
    $("adm-walk").hidden = false; $("adm-walk-bg").hidden = false; wMsg("");
    if (!walk.cat) walk.cat = (walkCats()[0] || {}).id || "";
    wRender(); wRecentLoad();
  }
  function wClose() { if (walk.sending) return; $("adm-walk").hidden = true; $("adm-walk-bg").hidden = true; }
  // ---------- Menu tab: edit the website menu (prices, sold out, items, categories, cut options) ----------
  // Changes are kept here as a draft until "Publish to website"; /api/menu then updates meat-menu.js on GitHub
  // and the website rebuilds itself in about 2 minutes.
  var MENU_API = "/api/menu";
  var DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var menu = { cats: null, base: null, sha: "", hist: [], cat: "", edit: null, changes: [], busy: false, pending: null, loaded: false };
  function mClone(x) { return JSON.parse(JSON.stringify(x)); }
  function menuApi(body) {
    body.passcode = pass;
    return fetch(MENU_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "server" }; }); });
  }
  function readMenuText(text) {
    var w = {};
    new Function("window", text)(w);   // our own meat-menu.js, read from our GitHub repository
    return { cats: w.MEAT_MENU_ALL || (w.MEAT_MENU && w.MEAT_MENU.categories) || [], stamp: (w.MEAT_MENU && w.MEAT_MENU.menuStamp) || "" };
  }
  function slugify(t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "item"; }
  function uniqueId(base, taken) { var id = base, n = 2; while (taken.indexOf(id) > -1) id = base + "-" + (n++); return id; }
  function allItemIds() { var ids = []; menu.cats.forEach(function (c) { c.items.forEach(function (it) { ids.push(it.id); }); }); return ids; }
  function menuDirty() { return menu.cats && JSON.stringify(menu.cats) !== JSON.stringify(menu.base); }
  function money(n) { return "$" + Number(n).toFixed(2); }
  function itemPrice(it) {
    var unit = (it.priceUnit || it.unit) === "each" ? " each" : "/lb";
    if (it.prices) return Object.keys(it.prices).map(function (k) { return k + " " + money(it.prices[k]) + unit; }).join(" · ");
    return it.price == null ? "Price coming soon" : money(it.price) + unit;
  }
  function menuStatus(text, kind) { var s = $("adm-menu-status"); s.textContent = text; s.className = "adm-menu-status" + (kind ? " is-" + kind : ""); s.hidden = !text; }
  var MENU_ERRORS = {
    not_set: "Menu editing isn't switched on yet: the website needs its GitHub key (one-time setup). Ask Claude for the steps.",
    github_access: "The website's GitHub key doesn't have access. Check the GITHUB_TOKEN setting in Cloudflare.",
    wrong_passcode: "Your passcode was not accepted. Lock and sign in again.", locked: "Too many wrong passcodes. Wait 15 minutes.",
    unreachable: "Couldn't reach the order sheet to check your passcode. Try again.",
    changed: "Someone published menu changes in the meantime. Tap Reload menu to get the newest version (your unpublished changes will be lost)."
  };
  function menuLoad() {
    menuStatus("Loading the menu…");
    return menuApi({ action: "load" }).then(function (res) {
      if (!res || !res.ok) { menuStatus(MENU_ERRORS[res && res.error] || "Couldn't load the menu. Check your internet and try again.", "err"); return; }
      var parsed;
      try { parsed = readMenuText(res.text); } catch (e) { menuStatus("The menu file couldn't be read. Ask Claude to check it.", "err"); return; }
      menu.cats = mClone(parsed.cats); menu.base = mClone(parsed.cats); menu.sha = res.sha; menu.hist = res.items || [];
      menu.changes = []; menu.edit = null; menu.loaded = true;
      if (!menu.cats.some(function (c) { return c.id === menu.cat; })) menu.cat = menu.cats.length ? menu.cats[0].id : "";
      if (!menu.pending) menuStatus("Tap a category, change what you need, then press Publish. Changes go live in about 2 minutes.", "");
      menuRender();
    }).catch(function () { menuStatus("Couldn't load the menu. Check your internet and try again.", "err"); });
  }
  function curCat() { return (menu.cats || []).filter(function (c) { return c.id === menu.cat; })[0]; }
  function noteChange(t) { menu.changes.push(t); }
  function menuRender() {
    if (!menu.cats) return;
    $("adm-menu-body").hidden = false;
    var dirty = menuDirty();
    $("adm-menu-bar").hidden = !dirty;
    if (dirty) {
      var n = menu.changes.length || 1;
      $("adm-menu-bar-title").textContent = n + " change" + (n === 1 ? "" : "s") + " not on the website yet";
      $("adm-menu-bar-list").textContent = menu.changes.slice(-3).join(" · ") + (menu.changes.length > 3 ? " …" : "");
      $("adm-menu-publish").disabled = menu.busy;
      $("adm-menu-publish").textContent = menu.busy ? "Publishing…" : "Publish to website";
    }
    // categories
    var box = $("adm-menu-cats"); box.textContent = "";
    menu.cats.forEach(function (c, i) {
      var b = chip(c.name, menu.cat === c.id, function () { menu.cat = c.id; menu.edit = null; menuRender(); }, "order-cat");
      tint(b, catColor(c.id, i)); box.appendChild(b);
    });
    var nb = chip("+ New category", false, menuNewCategory, "order-cat"); tint(nb, OTHER_COLOR); box.appendChild(nb);
    var cat = curCat(), ci = menu.cats.indexOf(cat), col = catColor(menu.cat, ci < 0 ? 0 : ci);
    var head = $("adm-menu-cathead"); head.textContent = "";
    tint(head, col); tint($("adm-menu-editor"), col);
    if (cat) {
      head.appendChild(el("h3", null, cat.name + " · " + cat.items.length + " item" + (cat.items.length === 1 ? "" : "s")));
      var hb = el("div", "adm-menu-cathead-btns");
      var rn = el("button", "adm-link-btn", "Rename / note"); rn.type = "button"; rn.addEventListener("click", menuEditCategory); hb.appendChild(rn);
      if (!cat.items.length) { var dl = el("button", "adm-link-btn", "Delete category"); dl.type = "button"; dl.addEventListener("click", menuDeleteCategory); hb.appendChild(dl); }
      head.appendChild(hb);
      if (cat.note) head.appendChild(el("p", null, cat.note));
    }
    var editing = !!menu.edit;
    $("adm-menu-items").hidden = editing; $("adm-menu-additem").hidden = editing || !cat; $("adm-menu-cathead").hidden = editing;
    $("adm-menu-cats").hidden = editing;
    var list = $("adm-menu-items"); list.textContent = "";
    (cat ? cat.items : []).forEach(function (it, idx) {
      var li = el("li", "adm-mi" + (it.hidden ? " is-off" : ""));
      var main = el("div", "adm-mi-main");
      main.appendChild(el("span", "adm-mi-name", it.name));
      main.appendChild(el("span", "adm-mi-price", itemPrice(it)));
      var badges = el("div", "adm-mi-badges");
      var baseIt = menuBaseItem(it.id);
      if (!baseIt) badges.appendChild(el("span", "adm-mi-badge is-new", "NEW"));
      if (it.hidden) badges.appendChild(el("span", "adm-mi-badge is-off", "SOLD OUT"));
      if (it.until) badges.appendChild(el("span", "adm-mi-badge", "Until " + it.until));
      if (it.days && it.days.length) badges.appendChild(el("span", "adm-mi-badge", it.days.join(", ") + " only"));
      if (badges.children.length) main.appendChild(badges);
      li.appendChild(main);
      var sw = el("label", "adm-switch"), cb = document.createElement("input");
      cb.type = "checkbox"; cb.checked = !it.hidden; cb.setAttribute("aria-label", "Show " + it.name + " on the website");
      cb.addEventListener("change", function () {
        if (cb.checked) delete it.hidden; else it.hidden = true;
        noteChange((cb.checked ? "back in stock: " : "sold out: ") + it.name); menuRender();
      });
      sw.appendChild(cb); sw.appendChild(el("span", null, it.hidden ? "Sold out" : "On website"));
      li.appendChild(sw);
      var eb = el("button", "adm-mi-edit", "Edit"); eb.type = "button";
      eb.addEventListener("click", function () { menuOpenEditor(idx); });
      li.appendChild(eb);
      list.appendChild(li);
    });
    if (cat && !cat.items.length && !editing) list.appendChild(el("li", "adm-me-locked", "No items yet. Tap \"Add an item\" below."));
    $("adm-menu-editor").hidden = !editing;
    if (editing) menuDrawEditor();
    // history
    var hl = $("adm-menu-hist"); hl.textContent = "";
    menu.hist.slice(0, 6).forEach(function (h, i) {
      var li = el("li"), txt = el("span", null, "");
      var when = h.date ? new Date(h.date).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
      txt.appendChild(el("span", "adm-deal-hist-meta", when + (i === 0 ? " · current menu" : "")));
      txt.appendChild(document.createTextNode(String(h.message || "").replace(/^Menu \(staff page\):\s*/, "")));
      li.appendChild(txt);
      if (i > 0) {
        var rb = el("button", "adm-link-btn", "Restore this"); rb.type = "button";
        rb.addEventListener("click", function () { menuRestore(h); });
        li.appendChild(rb);
      }
      hl.appendChild(li);
    });
    if (!hl.children.length) hl.appendChild(el("li", "adm-deal-hist-meta", "Nothing published from here yet."));
  }
  function menuBaseItem(id) {
    var found = null;
    (menu.base || []).forEach(function (c) { c.items.forEach(function (it) { if (it.id === id) found = it; }); });
    return found;
  }
  function menuNewCategory() {
    var name = (window.prompt("Name of the new category (for example: Seafood)") || "").trim().slice(0, 60);
    if (!name) return;
    var id = uniqueId(slugify(name), menu.cats.map(function (c) { return c.id; }));
    menu.cats.push({ id: id, name: name, items: [] });
    menu.cat = id; menu.edit = null; noteChange("new category " + name); menuRender();
  }
  function menuEditCategory() {
    var cat = curCat(); if (!cat) return;
    var name = window.prompt("Category name", cat.name); if (name == null) return;
    name = name.trim().slice(0, 60); if (!name) return;
    var note = window.prompt("Short note shown above this category (leave empty for none)", cat.note || ""); if (note == null) return;
    note = note.trim().slice(0, 300);
    if (name !== cat.name || note !== (cat.note || "")) {
      cat.name = name; if (note) cat.note = note; else delete cat.note;
      noteChange("category " + name + " updated"); menuRender();
    }
  }
  function menuDeleteCategory() {
    var cat = curCat(); if (!cat || cat.items.length) return;
    if (!window.confirm("Delete the empty category \"" + cat.name + "\"?")) return;
    menu.cats.splice(menu.cats.indexOf(cat), 1);
    noteChange("removed category " + cat.name);
    menu.cat = menu.cats.length ? menu.cats[0].id : ""; menuRender();
  }

  /* ----- item editor ----- */
  function menuOpenEditor(idx) {
    var cat = curCat(); if (!cat) return;
    var it = idx < 0 ? null : cat.items[idx];
    var f = { idx: idx, orig: it ? mClone(it) : null, err: "" };
    f.name = it ? it.name : ""; f.note = it && it.note || "";
    f.priceUnit = it ? (it.priceUnit || it.unit || "lb") : "lb";
    f.unit = it ? (it.unit || "lb") : "lb";
    f.avgWeight = it && it.avgWeight ? String(it.avgWeight) : "";
    f.complex = !!(it && it.combos && it.combos.length > 1);
    f.hidden = !!(it && it.hidden); f.until = it && it.until || ""; f.days = it && it.days ? it.days.slice() : [];
    f.packing = !it || !("packing" in it) ? "usual" : it.packing.length ? "special" : "none";
    var choices = it && it.choices ? it.choices.slice() : (it ? [] : ["Cut"]);
    var block = it && it.combos && it.combos[0] ? it.combos[0] : (it ? {} : { Cut: ["Whole (no cutting)"] });
    if (it && it.prices) {
      f.priceMode = "options"; f.priceQ = it.priceChoice || "Option";
      f.priceRows = Object.keys(it.prices).map(function (k) { return { label: k, price: String(it.prices[k]) }; });
      choices = choices.filter(function (q) { return q !== f.priceQ; });
    } else {
      f.priceMode = "one"; f.price = it && it.price != null ? String(it.price) : (it ? "" : "");
      f.priceQ = "Fat"; f.priceRows = [{ label: "With fat", price: "" }, { label: "Without fat", price: "" }];
    }
    f.questions = choices.map(function (q) { return { name: q, options: (block[q] || []).slice() }; });
    menu.edit = f; menuRender();
    setTimeout(function () { var n = $("adm-menu-editor").querySelector("input"); if (n && idx < 0) n.focus(); $("adm-menu-editor").scrollIntoView({ behavior: "smooth", block: "start" }); }, 30);
  }
  function mField(label, input, help) {
    var l = el("label", "adm-me-field", label); l.appendChild(input);
    if (help) l.appendChild(el("span", "adm-me-help", help));
    return l;
  }
  function mInput(value, onInput, attrs) {
    var i = document.createElement("input"); i.type = "text"; i.value = value;
    Object.keys(attrs || {}).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    i.addEventListener("input", function () { onInput(i.value); if (menu.edit && menu.edit.err) { menu.edit.err = ""; var e = $("adm-menu-editor").querySelector(".adm-me-err"); if (e) e.hidden = true; } });
    return i;
  }
  function mPills(options, current, onPick) {
    var row = el("div", "order-opts");
    options.forEach(function (o) { row.appendChild(chip(o[1], current === o[0], function () { onPick(o[0]); menuDrawEditor(); })); });
    return row;
  }
  function mGroup(label) { var g = el("div", "adm-me-group"); g.appendChild(el("p", "order-q-label", label)); return g; }
  function mChipEditor(options, onChange, placeholder) {
    var wrap = el("div"), chips = el("div", "adm-me-chips");
    options.forEach(function (o, i) {
      var c = el("span", "adm-me-chip", o), x = el("button", null, "✕"); x.type = "button"; x.setAttribute("aria-label", "Remove " + o);
      x.addEventListener("click", function () { options.splice(i, 1); onChange(); menuDrawEditor(); });
      c.appendChild(x); chips.appendChild(c);
    });
    wrap.appendChild(chips);
    var add = el("div", "adm-me-add"), inp = mInput("", function () {}, { placeholder: placeholder || "Type an option, e.g. Small pieces", maxlength: "80" });
    var btn = el("button", null, "Add"); btn.type = "button";
    var doAdd = function () { var v = inp.value.trim(); if (!v) return; if (options.indexOf(v) === -1) options.push(v); onChange(); menuDrawEditor(); setTimeout(function () { var n = $("adm-menu-editor").querySelector("[data-focus-add]"); if (n) n.focus(); }, 0); };
    inp.setAttribute("data-add", "1");
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doAdd(); } });
    btn.addEventListener("click", doAdd);
    add.appendChild(inp); add.appendChild(btn); wrap.appendChild(add);
    return wrap;
  }
  function menuDrawEditor() {
    var f = menu.edit, box = $("adm-menu-editor"); if (!f) return;
    var scrollY = window.scrollY;
    box.textContent = "";
    var head = el("div", "adm-me-head");
    head.appendChild(el("h3", null, f.idx < 0 ? "New item in " + curCat().name : "Edit " + (f.orig ? f.orig.name : "item")));
    var back = el("button", "adm-link-btn", "← Back to items"); back.type = "button";
    back.addEventListener("click", function () { menu.edit = null; menuRender(); });
    head.appendChild(back); box.appendChild(head);

    box.appendChild(mField("Name customers see", mInput(f.name, function (v) { f.name = v; }, { maxlength: "80", placeholder: "e.g. Fresh Salmon" })));
    box.appendChild(mField("Short note (optional)", mInput(f.note, function (v) { f.note = v; }, { maxlength: "200", placeholder: "e.g. Sold by weight. Cleaned." })));

    // amount + price
    var g1 = mGroup("How it's sold");
    g1.appendChild(el("span", "adm-me-help", "Price is per:"));
    g1.appendChild(mPills([["lb", "Pound (lb)"], ["each", "Each (piece)"]], f.priceUnit, function (v) { f.priceUnit = v; if (v === "lb" && f.unit === "each" && !f.avgWeight) f.avgWeight = ""; }));
    g1.appendChild(el("span", "adm-me-help", "Customers choose the amount by:"));
    g1.appendChild(mPills([["lb", "Weight (lb)"], ["each", "Count (how many)"]], f.unit, function (v) { f.unit = v; }));
    if (f.unit === "each" && f.priceUnit === "lb")
      g1.appendChild(mField("Average weight of one (lb, optional)", mInput(f.avgWeight, function (v) { f.avgWeight = v; }, { inputmode: "decimal", placeholder: "e.g. 3.5" }), "Used for the estimated total. Leave empty to show \"priced by weight\"."));
    box.appendChild(g1);

    var g2 = mGroup("Price");
    if (!f.complex || f.priceMode === "one") g2.appendChild(mPills([["one", "One price"], ["options", "Price depends on an option"]], f.priceMode, function (v) { f.priceMode = v; }));
    if (f.priceMode === "one") {
      g2.appendChild(mField("Price ($)", mInput(f.price, function (v) { f.price = v; }, { inputmode: "decimal", placeholder: "e.g. 9.99" }), "Leave empty to show \"Price coming soon\"."));
    } else {
      var lockLabels = f.complex;
      if (!lockLabels) g2.appendChild(mField("Option name", mInput(f.priceQ, function (v) { f.priceQ = v; }, { maxlength: "40", placeholder: "e.g. Fat" }), "Customers pick one of these, each with its own price."));
      else g2.appendChild(el("p", "adm-me-locked", f.priceQ + ":"));
      f.priceRows.forEach(function (r, i) {
        var row = el("div", "adm-me-price-row");
        var li = mInput(r.label, function (v) { r.label = v; }, { maxlength: "60", placeholder: "e.g. With fat", "aria-label": "Option" });
        if (lockLabels) li.readOnly = true;
        row.appendChild(li);
        row.appendChild(mInput(r.price, function (v) { r.price = v; }, { inputmode: "decimal", placeholder: "$ price", "aria-label": "Price for " + (r.label || "option") }));
        if (!lockLabels && f.priceRows.length > 2) {
          var x = el("button", "adm-me-x", "✕"); x.type = "button"; x.setAttribute("aria-label", "Remove option");
          x.addEventListener("click", function () { f.priceRows.splice(i, 1); menuDrawEditor(); }); row.appendChild(x);
        } else row.appendChild(el("span"));
        g2.appendChild(row);
      });
      if (!lockLabels) { var ab = el("button", "adm-me-small", "+ Add a price option"); ab.type = "button"; ab.addEventListener("click", function () { f.priceRows.push({ label: "", price: "" }); menuDrawEditor(); }); g2.appendChild(ab); }
    }
    box.appendChild(g2);

    // choices
    var g3 = mGroup("Choices for the customer (cut, skin, size…)");
    if (f.complex) {
      g3.appendChild(el("p", "adm-me-locked", "This item's choices are linked to each other (for example, which cuts go with which size), so they're kept as they are. Ask Claude to change them."));
      (f.orig.choices || []).forEach(function (q) {
        var opts = []; f.orig.combos.forEach(function (b) { (b[q] || []).forEach(function (v) { if (opts.indexOf(v) === -1) opts.push(v); }); });
        g3.appendChild(el("p", "adm-me-locked", q + ": " + opts.join(", ")));
      });
    } else {
      f.questions.forEach(function (q, qi) {
        var card = el("div", "adm-me-q"), qh = el("div", "adm-me-qhead");
        qh.appendChild(mInput(q.name, function (v) { q.name = v; }, { maxlength: "40", "aria-label": "Question name", placeholder: "e.g. Cut" }));
        var rm = el("button", "adm-me-small", "Remove"); rm.type = "button";
        rm.addEventListener("click", function () { f.questions.splice(qi, 1); menuDrawEditor(); });
        qh.appendChild(rm); card.appendChild(qh);
        card.appendChild(mChipEditor(q.options, function () {}, "Add an option, e.g. Small pieces"));
        g3.appendChild(card);
      });
      var aq = el("button", "adm-me-small", "+ Add a question (e.g. Skin, Size)"); aq.type = "button";
      aq.addEventListener("click", function () { f.questions.push({ name: f.questions.some(function (q) { return q.name === "Cut"; }) ? "" : "Cut", options: [] }); menuDrawEditor(); });
      g3.appendChild(aq);
      if (!f.questions.length) g3.appendChild(el("p", "adm-me-help", "No choices: customers just pick the amount (like a frozen whole turkey)."));
    }
    box.appendChild(g3);

    // packing, days, season
    var g4 = mGroup("Packing");
    var packOpts = [["usual", "Usual packing choices"], ["none", "No packing choice"]];
    if (f.packing === "special") packOpts.push(["special", "Its own packing (" + f.orig.packing.join(", ") + ")"]);
    g4.appendChild(mPills(packOpts, f.packing, function (v) { f.packing = v; }));
    box.appendChild(g4);

    var g5 = mGroup("Days it can be picked up or delivered");
    var days = el("div", "order-opts");
    DAY_ORDER.forEach(function (d) {
      days.appendChild(chip(d, f.days.indexOf(d) > -1, function () {
        var i = f.days.indexOf(d); if (i > -1) f.days.splice(i, 1); else f.days.push(d); menuDrawEditor();
      }));
    });
    g5.appendChild(days);
    g5.appendChild(el("span", "adm-me-help", f.days.length ? "Only on the days selected." : "None selected = every day."));
    box.appendChild(g5);

    var row = el("div", "adm-me-row");
    var until = document.createElement("input"); until.type = "date"; until.value = f.until;
    until.addEventListener("input", function () { f.until = until.value; });
    row.appendChild(mField("Seasonal: show until (optional)", until));
    var sw = el("label", "adm-switch"), cb = document.createElement("input");
    cb.type = "checkbox"; cb.checked = !f.hidden; cb.addEventListener("change", function () { f.hidden = !cb.checked; menuDrawEditor(); });
    sw.appendChild(cb); sw.appendChild(el("span", null, f.hidden ? "Sold out (hidden)" : "Shown on website"));
    var swWrap = el("div", "adm-me-field", "Status"); swWrap.appendChild(sw); row.appendChild(swWrap);
    box.appendChild(row);

    var err = el("p", "adm-me-err", f.err); err.hidden = !f.err; err.setAttribute("role", "alert"); box.appendChild(err);
    var acts = el("div", "adm-me-actions");
    var save = el("button", "btn btn-primary", f.idx < 0 ? "Add item" : "Save item"); save.type = "button"; save.addEventListener("click", menuSaveItem);
    acts.appendChild(save);
    if (f.idx >= 0) { var del = el("button", "adm-link-btn adm-me-del", "Delete item"); del.type = "button"; del.addEventListener("click", menuDeleteItem); acts.appendChild(del); }
    box.appendChild(acts);
    box.appendChild(el("p", "adm-me-help", "Saving keeps it in your changes. Press \"Publish to website\" at the top when you're done."));
    window.scrollTo(0, scrollY);
  }
  function parsePrice(v) { v = String(v || "").replace(/[$,\s]/g, ""); if (!v) return null; var n = Number(v); return isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : NaN; }
  function menuSaveItem() {
    var f = menu.edit, cat = curCat(); if (!f || !cat) return;
    var fail = function (m) { f.err = m; menuDrawEditor(); var e = $("adm-menu-editor").querySelector(".adm-me-err"); if (e) e.scrollIntoView({ block: "center" }); };
    var name = f.name.trim(); if (!name) return fail("Type the item name.");
    var it = f.orig ? mClone(f.orig) : { id: uniqueId(slugify(name), allItemIds()), min: 1, step: 1 };
    it.name = name.slice(0, 80);
    if (f.note.trim()) it.note = f.note.trim().slice(0, 200); else delete it.note;
    it.priceUnit = f.priceUnit; it.unit = f.unit;
    if (it.units) it.units = it.units.indexOf(f.unit) > -1 ? [f.unit].concat(it.units.filter(function (u) { return u !== f.unit; })) : [f.unit];
    if (f.unit === "each" && f.priceUnit === "lb" && String(f.avgWeight).trim()) {
      var aw = parsePrice(f.avgWeight); if (!(aw > 0)) return fail("Average weight should be a number, like 3.5."); it.avgWeight = aw;
    } else delete it.avgWeight;
    var choices, block;
    if (f.complex) { choices = it.choices; block = null; }
    else {
      choices = []; block = {};
      for (var i = 0; i < f.questions.length; i++) {
        var q = f.questions[i], qn = q.name.trim();
        if (!qn && !q.options.length) continue;
        if (!qn) return fail("Give every question a name (for example Cut).");
        if (!q.options.length) return fail("Add at least one option for \"" + qn + "\".");
        if (choices.indexOf(qn) > -1) return fail("Two questions are both called \"" + qn + "\".");
        choices.push(qn); block[qn] = q.options.slice();
      }
    }
    if (f.priceMode === "one") {
      var p = parsePrice(f.price); if (isNaN(p)) return fail("The price should be a number, like 9.99.");
      it.price = p; delete it.prices; delete it.priceChoice;
    } else {
      var pq = f.priceQ.trim(); if (!pq) return fail("Give the price option a name (for example Fat).");
      var prices = {}, labels = [];
      for (var j = 0; j < f.priceRows.length; j++) {
        var r = f.priceRows[j], lab = r.label.trim(), pr = parsePrice(r.price);
        if (!lab && !String(r.price).trim()) continue;
        if (!lab) return fail("Every price option needs a name.");
        if (pr == null || isNaN(pr)) return fail("Enter a price for \"" + lab + "\".");
        if (prices[lab] != null) return fail("Two price options are both called \"" + lab + "\".");
        prices[lab] = pr; labels.push(lab);
      }
      if (labels.length < 2) return fail("Add at least two price options, or choose \"One price\".");
      it.prices = prices; it.priceChoice = pq; delete it.price;
      if (!f.complex) {
        if (choices.indexOf(pq) > -1) return fail("\"" + pq + "\" is used twice. Rename the price option or the question.");
        choices.unshift(pq); block[pq] = labels;
      }
    }
    if (!f.complex) {
      if (choices.length) { it.choices = choices; it.combos = [block]; } else { delete it.choices; delete it.combos; }
      if (it.packingSkip) Object.keys(it.packingSkip).forEach(function (k) { if (choices.indexOf(k) === -1) delete it.packingSkip[k]; });
    }
    if (f.packing === "usual") delete it.packing; else if (f.packing === "none") it.packing = [];
    var days = DAY_ORDER.filter(function (d) { return f.days.indexOf(d) > -1; });
    if (days.length && days.length < 7) it.days = days; else delete it.days;
    if (f.until) it.until = f.until; else delete it.until;
    if (f.hidden) it.hidden = true; else delete it.hidden;
    if (f.idx < 0) { cat.items.push(it); noteChange("new item " + it.name); }
    else {
      if (JSON.stringify(it) !== JSON.stringify(cat.items[f.idx])) noteChange(it.name + " updated");
      cat.items[f.idx] = it;
    }
    menu.edit = null; menuRender();
    toast(f.idx < 0 ? "Added " + it.name + ". Press Publish when you're done." : "Saved. Press Publish when you're done.");
  }
  function menuDeleteItem() {
    var f = menu.edit, cat = curCat(); if (!f || f.idx < 0 || !cat) return;
    var it = cat.items[f.idx];
    if (!window.confirm("Delete \"" + it.name + "\" from the menu?\n\nTip: to hide it for a while, use the Sold out switch instead.")) return;
    cat.items.splice(f.idx, 1); noteChange("removed " + it.name);
    menu.edit = null; menuRender();
  }
  function menuPublish() {
    if (menu.busy || !menuDirty()) return;
    if (menu.edit && !window.confirm("You have an item open that isn't saved. Publish without it?")) return;
    var summary = menu.changes.length ? menu.changes.slice(0, 4).join(", ") + (menu.changes.length > 4 ? " (+" + (menu.changes.length - 4) + " more)" : "") : "menu changes";
    if (!window.confirm("Publish these changes to the website?\n\n" + menu.changes.join("\n"))) return;
    menu.busy = true; menuRender();
    menuApi({ action: "save", categories: menu.cats, baseSha: menu.sha, summary: summary }).then(function (res) {
      menu.busy = false;
      if (!res || !res.ok) {
        menuStatus(res && res.error === "invalid" ? "Couldn't publish: " + (res.detail || "something in the menu isn't right.") : MENU_ERRORS[res && res.error] || "Couldn't publish. Check your internet and try again.", "err");
        menuRender(); if (res && res.error === "changed") menuOfferReload(); return;
      }
      menu.base = mClone(menu.cats); menu.sha = res.sha || menu.sha; menu.changes = []; menu.edit = null;
      menu.hist.unshift({ sha: "", date: new Date().toISOString(), message: "Menu (staff page): " + summary });
      menuWatch(res.stamp); menuRender();
    }).catch(function () { menu.busy = false; menuStatus("Couldn't publish. Check your internet and try again.", "err"); menuRender(); });
  }
  function menuOfferReload() {
    var st = $("adm-menu-status"), b = el("button", "adm-link-btn", " Reload menu"); b.type = "button";
    b.addEventListener("click", function () { menu.cats = null; menuLoad(); }); st.appendChild(b);
  }
  // After publishing, check the live website until the new menu is there
  function menuWatch(stamp) {
    menu.pending = { stamp: stamp, at: Date.now() };
    menuStatus("⏳ Publishing… the website updates in about 2 minutes. You can keep working.", "");
    var tick = function () {
      if (!menu.pending || menu.pending.stamp !== stamp) return;
      fetch("../meat-menu.js?check=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.text(); }).then(function (t) {
        if (!menu.pending || menu.pending.stamp !== stamp) return;
        if (t.indexOf(stamp) > -1) { menu.pending = null; menuStatus("✅ Your changes are live on the website.", "ok"); return; }
        if (Date.now() - menu.pending.at > 6 * 60000) { menu.pending = null; menuStatus("Still publishing. It can take a few more minutes; check the order page later.", ""); return; }
        setTimeout(tick, 10000);
      }).catch(function () { setTimeout(tick, 15000); });
    };
    setTimeout(tick, 20000);
  }
  function menuRestore(h) {
    if (!h.sha || menu.busy) return;
    if (menuDirty() && !window.confirm("You have unpublished changes. Restoring will throw them away. Continue?")) return;
    if (!window.confirm("Put back the menu from " + (h.date ? new Date(h.date).toLocaleString() : "that time") + "?")) return;
    menu.busy = true; menuStatus("Restoring…");
    menuApi({ action: "restore", commit: h.sha }).then(function (res) {
      menu.busy = false;
      if (!res || !res.ok) { menuStatus(MENU_ERRORS[res && res.error] || "Couldn't restore. Try again.", "err"); return; }
      menuLoad().then(function () { menuWatch(res.stamp); });
    }).catch(function () { menu.busy = false; menuStatus("Couldn't restore. Try again.", "err"); });
  }
  function menuOpen() {
    $("adm-menu").hidden = false;
    if (!menu.loaded && !menu.busy) menuLoad(); else menuRender();
  }
  function menuClose() { $("adm-menu").hidden = true; }
  $("adm-menu-open").addEventListener("click", function () {
    if (!$("adm-walk").hidden) $("adm-walk-close").click();
    if (!$("adm-deal").hidden) $("adm-deal-close").click();
    menuOpen(); window.scrollTo(0, 0);
  });
  $("adm-menu-close").addEventListener("click", menuClose);
  $("adm-menu-additem").addEventListener("click", function () { menuOpenEditor(-1); });
  $("adm-menu-publish").addEventListener("click", menuPublish);
  $("adm-menu-discard").addEventListener("click", function () {
    if (!window.confirm("Throw away all changes that aren't published?")) return;
    menu.cats = mClone(menu.base); menu.changes = []; menu.edit = null; menuRender();
  });
  window.addEventListener("beforeunload", function (e) { if (menuDirty()) { e.preventDefault(); e.returnValue = ""; } });

  // Section tabs: walk-in and deal panels show inside the page while their tab is selected
  function navSync() {
    var walk = !$("adm-walk").hidden, dealOn = !$("adm-deal").hidden, menuOn = !$("adm-menu").hidden;
    document.body.classList.toggle("mode-panel", walk || dealOn || menuOn);
    $("adm-nav-orders").setAttribute("aria-selected", walk || dealOn || menuOn ? "false" : "true");
    $("adm-menu-open").setAttribute("aria-selected", menuOn ? "true" : "false");
    $("adm-walk-open").setAttribute("aria-selected", walk ? "true" : "false");
    $("adm-deal-open").setAttribute("aria-selected", dealOn ? "true" : "false");
  }
  if (window.MutationObserver) {
    var navObs = new MutationObserver(navSync);
    navObs.observe($("adm-walk"), { attributes: true, attributeFilter: ["hidden"] });
    navObs.observe($("adm-deal"), { attributes: true, attributeFilter: ["hidden"] });
    navObs.observe($("adm-menu"), { attributes: true, attributeFilter: ["hidden"] });
  }
  $("adm-nav-orders").addEventListener("click", function () {
    if (!$("adm-walk").hidden) $("adm-walk-close").click();
    if (!$("adm-deal").hidden) $("adm-deal-close").click();
    if (!$("adm-menu").hidden) menuClose();
    navSync(); window.scrollTo(0, 0);
  });
  $("adm-walk-open").addEventListener("click", function () { if (!$("adm-deal").hidden) $("adm-deal-close").click(); menuClose(); window.scrollTo(0, 0); }, true);
  $("adm-deal-open").addEventListener("click", function () { if (!$("adm-walk").hidden) $("adm-walk-close").click(); menuClose(); window.scrollTo(0, 0); }, true);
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
