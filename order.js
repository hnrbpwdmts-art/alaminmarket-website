/* "Order meat" page. Reads the menu from meat-menu.js and store details from
   site-config.js. Orders are submitted on the website (/api/order), which saves
   them to the store's Google Sheet and emails the store. */
(function () {
  "use strict";
  var M = window.MEAT_MENU, S = window.SITE;
  var catsEl = document.getElementById("order-cats");
  if (!M || !S || !catsEl) return;

  var itemsEl = document.getElementById("order-items");
  var cartEl = document.getElementById("order-cart");
  var form = document.getElementById("order-form");
  var doneEl = document.getElementById("order-done");
  var $ = function (id) { return document.getElementById(id); };
  var DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var STORE_KEY = "alamin-order-v1";

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function money(n) { return "$" + n.toFixed(2); }
  function fmtQty(q, unit, item) {
    var n = (Math.round(q * 100) / 100).toString();
    if (unit === "lb") return n + " lb";
    var names = item && item.countName;
    return names ? n + " " + (q === 1 ? names[0] : names[1]) : n;
  }
  function priceUnit(item) { return item.priceUnit || item.unit; }
  // Price can depend on one of the choices, e.g. beef with fat vs. without fat
  function itemPrice(item, picks) {
    if (item.prices && item.priceChoice) {
      var v = picks && picks[item.priceChoice];
      return v != null && item.prices[v] != null ? item.prices[v] : null;
    }
    return item.price;
  }
  function priceLabel(item, picks) {
    var per = priceUnit(item) === "lb" ? " / lb" : " each";
    var p = itemPrice(item, picks);
    if (p != null) return money(p) + per;
    if (item.prices) {
      var all = Object.keys(item.prices).map(function (k) { return item.prices[k]; });
      return money(Math.min.apply(null, all)) + "–" + money(Math.max.apply(null, all)) + per;
    }
    return "Price coming soon";
  }
  // "Request an item": something not on the menu, priced by the store
  var REQUEST_ITEM = { id: "request", name: "Item request", priceUnit: "each", unit: "each", choices: [], price: null };
  var FAV_KEY = "alamin-favs", LAST_KEY = "alamin-last-order";
  var favs = [];
  try { favs = JSON.parse(localStorage.getItem(FAV_KEY) || "[]") || []; } catch (e) { favs = []; }
  function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { /* ignore */ } }
  function categoryOf(id) {
    for (var c = 0; c < M.categories.length; c++) if ((M.categories[c].items || []).some(function (it) { return it.id === id; })) return M.categories[c];
    return null;
  }
  function findItem(id) {
    if (id === "request") return REQUEST_ITEM;
    for (var c = 0; c < M.categories.length; c++) {
      var items = M.categories[c].items || [];
      for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    }
    return null;
  }
  // Every allowed combination of answers for an item, from its "combos" blocks.
  function expand(item) {
    if (item._combos) return item._combos;
    var out = [];
    (item.combos || []).forEach(function (block) {
      var acc = [{}];
      (item.choices || []).forEach(function (q) {
        var vals = block[q] || [];
        var next = [];
        acc.forEach(function (a) { vals.forEach(function (v) { var b = Object.assign({}, a); b[q] = v; next.push(b); }); });
        acc = next;
      });
      out = out.concat(acc);
    });
    item._combos = out;
    return out;
  }
  // Answers still possible for question q, given the answers picked so far.
  function optionsFor(item, q, picked) {
    var qs = item.choices || [], idx = qs.indexOf(q), seen = [], vals = [];
    expand(item).forEach(function (c) {
      for (var i = 0; i < idx; i++) if (picked[qs[i]] && c[qs[i]] !== picked[qs[i]]) return;
      if (seen.indexOf(c[q]) === -1) { seen.push(c[q]); vals.push(c[q]); }
    });
    return vals;
  }

  function packingFor(item, picks) {
    var list = item.packing || M.packing || [];
    var skip = item.packingSkip || {};
    for (var q in skip) if (picks[q] === skip[q]) return list.slice(0, 1);
    return list;
  }

  // ---------- "Get deals by text" box on the confirmation screen ----------
  var DEALS_TEXT = "Yes, text me deals and new arrivals from Super Al-Amin Halal Market at this number, a few texts a month. " +
    "Consent is not a condition of purchase. Msg & data rates may apply. Reply STOP to unsubscribe or HELP for help.";
  function dealsBox() {
    var digits = String(state.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    var box = el("div", "done-deals");
    box.appendChild(el("p", "done-deals-title", "📲 Want our weekly specials?"));
    var lab = el("label", "deals-agree");
    var cb = el("input"); cb.type = "checkbox"; cb.id = "done-deals-agree";
    var span = el("span", null, DEALS_TEXT.replace("this number", digits.length === 10 ? prettyPhone(digits) : "this number"));
    lab.appendChild(cb); lab.appendChild(span); box.appendChild(lab);
    var msg = el("p", "done-deals-msg"); msg.hidden = true;
    var btn = el("button", "btn btn-red", "Send me deals"); btn.type = "button";
    box.appendChild(msg); box.appendChild(btn);
    btn.addEventListener("click", function () {
      msg.hidden = true; msg.classList.remove("is-err");
      if (!cb.checked) { msg.textContent = "Tick the box first to agree to texts."; msg.classList.add("is-err"); msg.hidden = false; return; }
      btn.disabled = true; btn.textContent = "Signing you up…";
      fetch("/api/subscribe", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: state.name || "", phone: digits, agree: true, optInText: span.textContent, source: "Order confirmation" }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (res) {
          if (!res || !res.ok) throw new Error("x");
          box.textContent = "";
          box.appendChild(el("p", "done-deals-title", "🎉 You're signed up for deals!"));
          box.appendChild(el("p", "done-deals-msg", "Reply STOP to any text to unsubscribe."));
          try { if (window.alaminTrack) window.alaminTrack("deals_signup", { from: "order" }); } catch (e) { /* ignore */ }
        })
        .catch(function () {
          btn.disabled = false; btn.textContent = "Send me deals";
          msg.textContent = "Sorry, that didn't go through. Please try again."; msg.classList.add("is-err"); msg.hidden = false;
        });
    });
    return box;
  }

  // ---------- saved state ----------
  var state = { cart: [], mode: "pickup", name: "", phone: "", address: "", addr: {} };
  var quote = null;
  // Phones and tablets (iPads report themselves as Macs, so also check for touch)
  var isPhone = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);           // live delivery price from Uber: { fee, minutes, quoteId } or { error }
  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (saved && Array.isArray(saved.cart)) {
      state = Object.assign(state, saved);
      state.cart = saved.cart.filter(function (l) {
        var it = findItem(l.id);
        return it && l.picks && (it.choices || []).every(function (q) { return l.picks[q]; });
      });
      state.cart.forEach(function (l) { l.uid = l.uid || Math.random().toString(36).slice(2); });
    }
  } catch (e) { /* storage unavailable */ }
  // Weekend-only items put aside when a customer splits their order (see dayNote)
  state.later = (state.later || []).filter(function (l) { return findItem(l.id); });
  // A sent order can be edited for a while; changes go out under the same order number
  if (state.sentNum && !(state.sentAt > Date.now() - 12 * 3600 * 1000)) { state.sentNum = null; state.sentAt = null; }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ cart: state.cart, mode: state.mode, name: state.name, phone: state.phone, addr: state.addr,
      sentNum: state.sentNum || null, sentAt: state.sentAt || null, later: state.later || [] })); } catch (e) { /* ignore */ }
  }

  // ---------- category icons (simple line drawings) ----------
  var ICONS = {
    chicken: '<ellipse cx="15" cy="9" rx="6" ry="5" transform="rotate(-45 15 9)"/><path d="M11.5 12.5L6 18"/><circle cx="4.6" cy="17.6" r="1.6"/><circle cx="6.4" cy="19.4" r="1.6"/>',
    lamb: '<circle cx="9" cy="15" r="5.5"/><circle cx="9" cy="15" r="2"/><path d="M13 11l6.5-6.5"/><circle cx="20" cy="3.6" r="1.3"/><circle cx="20.6" cy="5.8" r="1.3"/>',
    beef: '<path d="M3.5 12.5C3.5 7.5 8 4.5 13 4.5c4.5 0 7.5 2.7 7.5 6.2 0 2.6-1.8 3.8-3.6 4.8-1.9 1-2.4 4-6.4 4C6.2 19.5 3.5 16.6 3.5 12.5z"/><circle cx="14" cy="10" r="2.2"/>',
    goat: '<path d="M8 7C6.5 4.5 4 4 2.5 5.5c2 .2 3.3 1.5 4 3.5"/><path d="M16 7c1.5-2.5 4-3 5.5-1.5-2 .2-3.3 1.5-4 3.5"/><path d="M7 10c0-2.4 2.2-3.6 5-3.6s5 1.2 5 3.6v4.5c0 3-2.2 5.5-5 5.5s-5-2.5-5-5.5z"/><path d="M10 12h.01M14 12h.01"/><path d="M11 20.5c.3 1 .6 1.5 1 1.5s.7-.5 1-1.5"/>',
    turkey: '<path d="M12 21c-3.3 0-5.5-2.4-5.5-5.4 0-2.7 2-4.6 5.5-4.6s5.5 1.9 5.5 4.6c0 3-2.2 5.4-5.5 5.4z"/><path d="M6.8 13.2C4.6 11.6 3.6 9 4.2 6.4M9 11.2C8 8.6 8.4 5.4 10 3.5M15 11.2c1-2.6.6-5.8-1-7.7M17.2 13.2c2.2-1.6 3.2-4.2 2.6-6.8"/><circle cx="12" cy="8.2" r="1.7"/>',
    veal: '<path d="M5 10c0-3 3-5 7-5s7 2 7 5v3c0 4-3 7-7 7s-7-3-7-7z"/><path d="M5 10L2.5 8.5M19 10l2.5-1.5"/><path d="M9.5 15.5c1.5 1 3.5 1 5 0"/><path d="M9.5 11h.01M14.5 11h.01"/>'
  };
  // Illustration for items without their own photo (images/art/<category>.svg)
  var ART_CATS = { chicken: 1, turkey: 1, lamb: 1, beef: 1, goat: 1, veal: 1 };
  function artFor(itemId) {
    var c = categoryOf(itemId);
    return c && ART_CATS[c.id] ? (document.documentElement.getAttribute("data-root") || "") + "images/art/" + c.id + ".svg" : "";
  }
  function icon(id) {
    return ICONS[id] ? '<svg aria-hidden="true" viewBox="0 0 24 24">' + ICONS[id] + "</svg>" : "";
  }

  // ---------- menu ----------
  var activeCat = 0, catTabs = [];
  var FAV_CAT = { id: "favorites", name: "Favorites", items: [] };
  var STAR = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20.5l-1.3-1.2C6 15.1 3 12.4 3 8.9 3 6.2 5.1 4 7.8 4c1.6 0 3.1.8 4.2 2 1.1-1.2 2.6-2 4.2-2C18.9 4 21 6.2 21 8.9c0 3.5-3 6.2-7.7 10.4z"/></svg>';
  function catList() {
    FAV_CAT.items = favs.map(findItem).filter(function (it) { return it && it.id !== "request"; });
    return (FAV_CAT.items.length ? [FAV_CAT] : []).concat(M.categories);
  }
  function renderCats() {
    var keep = catList()[activeCat];
    catsEl.textContent = ""; catTabs = [];
    catList().forEach(function (cat, i) {
      var b = el("button", "order-cat" + (cat === FAV_CAT ? " order-cat-fav" : ""));
      b.innerHTML = cat === FAV_CAT ? STAR : icon(cat.id);
      b.appendChild(el("span", null, cat.name));
      b.type = "button"; b.setAttribute("role", "tab");
      b.addEventListener("click", function () { activeCat = i; updateCats(); renderItems(); });
      catsEl.appendChild(b); catTabs.push(b);
    });
    var idx = catList().indexOf(keep); activeCat = idx > -1 ? idx : 0;
    catsEl.hidden = catList().length < 2;
    updateCats();
  }
  function updateCats() {
    catTabs.forEach(function (b, i) { b.setAttribute("aria-selected", i === activeCat ? "true" : "false"); });
  }
  function currentCat() { return catList()[activeCat] || M.categories[0]; }

  function renderItems() {
    itemsEl.textContent = "";
    var cat = currentCat();
    if (cat === FAV_CAT) itemsEl.appendChild(el("p", "order-cat-note", "Your favorites are saved on this device. Tap the heart on any item to add or remove it."));
    else if (cat.note) itemsEl.appendChild(el("p", "order-cat-note", cat.note));
    (cat.items || []).forEach(function (item) { itemsEl.appendChild(itemCard(item)); });
    itemsEl.appendChild(requestCard());
  }

  var DAY_FULL = { Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" };
  function daysShort(days) { return days.join(" & ") + " only"; }
  function itemCard(item) {
    var card = el("article", "order-item");
    card.setAttribute("data-item", item.id);
    var head = el("button", "order-item-head");
    head.type = "button"; head.setAttribute("aria-expanded", "false");
    var thumb = el("span", "order-thumb");
    if (item.image) {
      var img = document.createElement("img");
      img.src = (document.documentElement.getAttribute("data-root") || "") + item.image; img.alt = ""; img.loading = "lazy"; img.width = 72; img.height = 72;
      thumb.appendChild(img);
    } else if (artFor(item.id)) {
      var art = document.createElement("img"); art.src = artFor(item.id); art.alt = ""; art.loading = "lazy"; art.width = 72; art.height = 57;
      thumb.appendChild(art); thumb.classList.add("order-thumb-art");
    } else { var c = categoryOf(item.id); thumb.innerHTML = icon(c ? c.id : ""); thumb.classList.add("order-thumb-icon"); }
    head.appendChild(thumb);
    var main = el("span", "order-item-main");
    main.appendChild(el("span", "order-item-name", item.name));
    if (item.note) main.appendChild(el("span", "order-item-sub", item.note));
    var tags = el("span", "order-item-tags");
    tags.appendChild(el("span", "order-item-price", priceLabel(item)));
    if (item.days && item.days.length) tags.appendChild(el("span", "order-badge-days", daysShort(item.days)));
    if (item.until) tags.appendChild(el("span", "order-badge-days", "Until " + untilText(item.until).replace(/^\w+, /, "")));
    main.appendChild(tags);
    head.appendChild(main);
    var plus = el("span", "order-item-plus"); plus.innerHTML = '<span class="plus-txt">+ Add</span>'; head.appendChild(plus);
    var fav = el("button", "order-fav");
    fav.type = "button"; fav.innerHTML = STAR;
    function syncFav() {
      var on = favs.indexOf(item.id) > -1;
      fav.setAttribute("aria-pressed", on ? "true" : "false");
      fav.setAttribute("aria-label", (on ? "Remove " : "Save ") + item.name + (on ? " from favorites" : " to favorites"));
    }
    syncFav();
    fav.addEventListener("click", function (e) {
      e.stopPropagation();
      var i = favs.indexOf(item.id);
      if (i > -1) favs.splice(i, 1); else favs.push(item.id);
      saveFavs(); syncFav();
      toast(i > -1 ? "Removed from favorites" : "Saved to favorites");
      var wasFav = currentCat() === FAV_CAT;
      renderCats();
      if (wasFav) renderItems();
    });
    var body = el("div", "order-item-body"); body.hidden = true;
    head.addEventListener("click", function () { openItem(item, card); });
    card.appendChild(head); card.appendChild(fav); card.appendChild(body);
    return card;
  }
  // Open one item's options (closing any other); "line" = cart line being edited
  function openItem(item, card, line, lineIndex) {
    var body = card.querySelector(".order-item-body"), head = card.querySelector(".order-item-head");
    var open = body.hidden || line;
    itemsEl.querySelectorAll(".order-item-body").forEach(function (b) { b.hidden = true; });
    itemsEl.querySelectorAll(".order-item-head").forEach(function (h) { h.setAttribute("aria-expanded", "false"); });
    itemsEl.querySelectorAll(".order-item").forEach(function (c) { c.classList.remove("is-open"); });
    if (open) {
      body.hidden = false; head.setAttribute("aria-expanded", "true"); card.classList.add("is-open");
      buildPicker(item, body, line, lineIndex);
    }
  }

  // "Don't see it? Request an item" — added to the order as a line the store prices
  function requestCard() {
    var card = el("div", "order-request");
    var openBtn = el("button", "order-request-open", "Don't see what you need? Request an item");
    openBtn.type = "button";
    var box = el("div", "order-request-box"); box.hidden = true;
    var lab = el("label", "order-field", "What would you like, and how much?");
    var ta = document.createElement("textarea"); ta.rows = 2; ta.maxLength = 200;
    ta.placeholder = "Example: 3 lb goat liver, cut small";
    lab.appendChild(ta); box.appendChild(lab);
    box.appendChild(el("p", "order-request-note", "We'll check availability and price, and confirm with you before you pay."));
    var add = el("button", "btn btn-primary order-add", "Add request to my order"); add.type = "button";
    add.addEventListener("click", function () {
      var v = ta.value.trim();
      if (v.length < 3) { ta.focus(); ta.setAttribute("aria-invalid", "true"); return; }
      state.cart.push({ uid: Math.random().toString(36).slice(2), id: "request", picks: {}, qty: 1, unit: "each", custom: v });
      save(); renderCart(); ta.value = ""; box.hidden = true; openBtn.hidden = false;
      toast("Request added to your order");
    });
    ta.addEventListener("input", function () { ta.removeAttribute("aria-invalid"); });
    box.appendChild(add);
    openBtn.addEventListener("click", function () { openBtn.hidden = true; box.hidden = false; ta.focus(); });
    card.appendChild(openBtn); card.appendChild(box);
    return card;
  }

  // ---------- shopping-app sheets: item options and the cart slide up from the bottom ----------
  var backdrop = el("div", "sheet-backdrop"); backdrop.hidden = true;
  document.body.appendChild(backdrop);
  function closeItemSheet() {
    itemsEl.querySelectorAll(".order-item.is-open").forEach(function (c) {
      c.classList.remove("is-open");
      c.querySelector(".order-item-body").hidden = true;
      c.querySelector(".order-item-head").setAttribute("aria-expanded", "false");
    });
  }
  function syncSheets() {
    var itemOpen = !!itemsEl.querySelector(".order-item.is-open");
    var cartOpen = document.body.classList.contains("cart-open");
    backdrop.hidden = !(itemOpen || cartOpen);
    document.body.classList.toggle("sheet-open", itemOpen || cartOpen);
    lockPage(itemOpen || cartOpen);
    if (typeof updateBar === "function" && typeof bar !== "undefined") updateBar();
  }
  // iPhones ignore overflow:hidden on the page, so pin the page in place while a sheet is open
  var lockedY = null;
  function lockPage(on) {
    var b = document.body.style;
    if (on && lockedY === null) {
      lockedY = window.pageYOffset;
      b.position = "fixed"; b.top = -lockedY + "px"; b.left = "0"; b.right = "0"; b.width = "100%";
    } else if (!on && lockedY !== null) {
      var y = lockedY; lockedY = null;
      b.position = ""; b.top = ""; b.left = ""; b.right = ""; b.width = "";
      window.scrollTo(0, y);
    }
  }
  function openCartDrawer() { document.body.classList.add("cart-open"); syncSheets(); var c = $("cart-close"); if (c) c.focus({ preventScroll: true }); }
  function closeCartDrawer() { if (!document.body.classList.contains("cart-open")) return; document.body.classList.remove("cart-open"); syncSheets(); }
  if ("MutationObserver" in window) new MutationObserver(syncSheets).observe(itemsEl, { attributes: true, attributeFilter: ["class"], subtree: true });
  backdrop.addEventListener("click", function () { closeItemSheet(); closeCartDrawer(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeItemSheet(); closeCartDrawer(); } });

  // Small message at the bottom of the screen ("Added to your order")
  var toastEl = el("div", "order-toast"); toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite");
  document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("is-on");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove("is-on"); }, 2200);
  }

  var Q_LABELS = { Cut: "How should we cut it?", Skin: "Skin on or off?", Fat: "With or without fat?", Type: "Which type?", "BBQ cut": "BBQ cut?" };
  function buildPicker(item, body, line, lineIndex) {
    var picked = line ? Object.assign({}, line.picks) : {}, qty = line ? line.qty : (item.min || 1), custom = line ? (line.custom || "") : "";
    var units = item.units && item.units.length ? item.units : [item.unit];
    var unit = line && line.unit ? line.unit : units[0];
    var step = item.step || 1, min = item.min || step;
    function draw() {
      body.textContent = "";
      if (item.days && item.days.length) body.appendChild(el("p", "order-item-days", "Available for " + item.days.map(function (d) { return DAY_FULL[d] || d; }).join(" and ") + " pickup or delivery only"));
      if (item.until) body.appendChild(el("p", "order-item-days", "Pickup or delivery through " + untilText(item.until) + " only"));
      (item.choices || []).forEach(function (q) {
        var opts = optionsFor(item, q, picked);
        if (picked[q] && opts.indexOf(picked[q]) === -1) delete picked[q];
        if (opts.length === 1) picked[q] = opts[0];
        // Only one possible answer (and it's not the first question): no need to ask
        if (opts.length === 1 && (item.choices || []).indexOf(q) > 0) return;
        var group = el("div", "order-q");
        group.appendChild(el("p", "order-q-label", Q_LABELS[q] || q));
        // Layout: piece counts as small tiles, long lists in a neat grid,
        // grinds grouped under "Ground"
        var isCount = opts.every(function (v) { return /^(\d+ pieces|Whole.*)$/.test(v); }) && opts.some(function (v) { return /^\d+ pieces$/.test(v); });
        var ground = opts.filter(function (v) { return /^Ground \(/.test(v); });
        var main = opts.filter(function (v) { return ground.indexOf(v) === -1; });
        var row = el("div", "order-opts" + (isCount ? " order-opts-tiles" : main.length > 4 ? " order-opts-grid" : ""));
        var groundRow = null;
        if (ground.length) {
          groundRow = el("div", "order-opts order-opts-grid");
        }
        opts.forEach(function (v) {
          var label = isCount ? v.replace(/^(\d+) pieces$/, "$1 pcs").replace(/^Whole.*$/, "Whole") :
            ground.indexOf(v) > -1 ? v.replace(/^Ground \((.*)\)$/, function (m, g) { return g.charAt(0).toUpperCase() + g.slice(1); }) : v;
          if (item.prices && item.priceChoice === q && item.prices[v] != null)
            label += " · " + money(item.prices[v]) + (priceUnit(item) === "lb" ? "/lb" : "");
          var b = el("button", "order-opt", label);
          b.type = "button";
          b.setAttribute("aria-pressed", picked[q] === v ? "true" : "false");
          if (opts.length === 1) b.disabled = true;
          b.addEventListener("click", function () {
            picked[q] = v;
            var qs = item.choices, i = qs.indexOf(q);
            for (var k = i + 1; k < qs.length; k++) delete picked[qs[k]];
            draw();
          });
          if (isCount && /^Whole/.test(v)) b.title = v;
          (ground.indexOf(v) > -1 ? groundRow : row).appendChild(b);
        });
        if (row.children.length) group.appendChild(row);
        if (groundRow) {
          group.appendChild(el("p", "order-q-sublabel", "Ground"));
          group.appendChild(groundRow);
        }
        body.appendChild(group);
      });
      // quantity
      var qrow = el("div", "order-qty-row");
      var qlab = el("div", "order-qty-label");
      qlab.appendChild(el("p", "order-q-label", units.length > 1 ? "Order by" : (unit === "lb" ? "How many pounds?" : "How many?")));
      if (units.length > 1) {
        var ut = el("div", "order-opts order-unit-toggle");
        units.forEach(function (u) {
          var b = el("button", "order-opt", u === "lb" ? "Pounds" : "Quantity");
          b.type = "button"; b.setAttribute("aria-pressed", u === unit ? "true" : "false");
          b.addEventListener("click", function () { unit = u; draw(); });
          ut.appendChild(b);
        });
        qlab.appendChild(ut);
      }
      qrow.appendChild(qlab);
      var stepper = el("div", "order-stepper");
      var minus = el("button", "order-step-btn", "−"); minus.type = "button"; minus.setAttribute("aria-label", "Less");
      var val = el("span", "order-step-val", unit === "lb" ? fmtQty(qty, "lb") : String(qty)); val.setAttribute("aria-live", "polite");
      var plus = el("button", "order-step-btn", "+"); plus.type = "button"; plus.setAttribute("aria-label", "More");
      minus.addEventListener("click", function () { qty = Math.max(min, Math.round((qty - step) * 100) / 100); draw(); });
      plus.addEventListener("click", function () { qty = Math.round((qty + step) * 100) / 100; draw(); });
      stepper.appendChild(minus); stepper.appendChild(val); stepper.appendChild(plus);
      qrow.appendChild(stepper);
      body.appendChild(qrow);


      // packing: pack sizes bigger than the order are not offered
      var orderLb = unit === "lb" ? qty : (item.avgWeight ? qty * item.avgWeight : null);
      var packs = packingFor(item, picked).filter(function (v) {
        var m = v.match(/^(\d+(?:\.\d+)?) lb packs/);
        return !m || orderLb == null || +m[1] < orderLb;
      });
      if (packs.length) {
        if (packs.indexOf(picked.Packing) === -1) picked.Packing = packs[0];
        var pg = el("div", "order-q");
        pg.appendChild(el("p", "order-q-label", "How should we pack it?"));
        var prow = el("div", "order-opts" + (packs.length > 4 ? " order-opts-grid" : ""));
        packs.forEach(function (v) {
          var b = el("button", "order-opt", v); b.type = "button";
          b.setAttribute("aria-pressed", picked.Packing === v ? "true" : "false");
          if (packs.length === 1) b.disabled = true;
          b.addEventListener("click", function () { picked.Packing = v; draw(); });
          prow.appendChild(b);
        });
        pg.appendChild(prow); body.appendChild(pg);
      } else delete picked.Packing;

      // Free-text special cutting request, at the end of every item
      var cl = el("label", "order-field order-custom");
      cl.appendChild(document.createTextNode("Special instructions (optional)"));
      var ct = document.createElement("textarea");
      ct.rows = 2; ct.maxLength = 200; ct.value = custom;
      ct.placeholder = "Example: 10 pieces, curry size, 1.5 lb packs";
      ct.addEventListener("input", function () { custom = ct.value; });
      cl.appendChild(ct);
      body.appendChild(cl);

      var ready = (item.choices || []).every(function (q) { return picked[q]; });
      // Live estimate for this item
      var est = ready ? lineCost({ id: item.id, picks: picked, qty: qty, unit: unit }) : null;
      var estEl = el("p", "order-item-est");
      if (est != null) {
        estEl.appendChild(el("span", null, priceUnit(item) === "lb" ? "Estimated price" : "Price"));
        estEl.appendChild(el("strong", null, money(est)));
      } else if (ready) estEl.appendChild(el("span", null, "Priced by weight at the store"));
      if (estEl.childNodes.length) body.appendChild(estEl);
      var editing = !!line;
      var add = el("button", "btn btn-primary order-add", ready ? (editing ? "Save changes" : "Add to order") + (est != null ? " · " + money(est) : "") : "Choose: " + (Q_LABELS[firstMissing()] || firstMissing()).replace(/\?$/, "").toLowerCase());
      add.type = "button"; add.disabled = !ready;
      add.addEventListener("click", function () {
        var newLine = { uid: line ? line.uid : Math.random().toString(36).slice(2), id: item.id, picks: Object.assign({}, picked), qty: qty, unit: unit, custom: custom.trim() };
        var idx = editing ? state.cart.findIndex(function (l) { return l.uid === line.uid; }) : -1;
        if (idx > -1) state.cart[idx] = newLine; else state.cart.push(newLine);
        if (idx === -1 && window.alaminTrack) alaminTrack("add_to_cart", { item_name: item.name, item_category: (categoryOf(item.id) || {}).name || "" });
        save(); renderCart();
        toast(editing ? "Item updated" : "Added to your order");
        body.hidden = true; body.parentNode.classList.remove("is-open");
        body.parentNode.querySelector(".order-item-head").setAttribute("aria-expanded", "false");
        if (editing) { var sm = document.querySelector(".order-summary"); if (sm) sm.scrollIntoView({ behavior: "smooth", block: "start" }); }
      });
      body.appendChild(add);
      if (editing) {
        var cancel = el("button", "order-link-btn order-cancel-edit", "Cancel"); cancel.type = "button";
        cancel.addEventListener("click", function () { body.hidden = true; body.parentNode.classList.remove("is-open"); });
        body.appendChild(cancel);
      }
    }
    function firstMissing() {
      var qs = item.choices || [];
      for (var i = 0; i < qs.length; i++) if (!picked[qs[i]]) return qs[i];
      return "";
    }
    draw();
  }

  // ---------- cart ----------
  function lineText(l) {
    var item = findItem(l.id);
    if (l.id === "request") return { item: item, desc: l.custom || "", custom: "" };
    var parts = [];
    (item.choices || []).forEach(function (q) {
      var v = l.picks[q];
      if (q === "BBQ cut") {
        if (v === "Yes") parts.push("BBQ cut");
        else if (optionsFor(item, q, l.picks).length > 1) parts.push("no BBQ cut");
      } else parts.push(v);
    });
    var cuts = parts.join(", "), pack = "";
    if (l.picks.Packing) { pack = /^Other size/.test(l.picks.Packing) ? "custom packing (see note)" : l.picks.Packing; parts.push(pack); }
    return { item: item, desc: parts.join(", "), custom: l.custom || "", cuts: cuts, packing: pack };
  }
  function lineUnit(l) { var it = findItem(l.id); return l.unit || it.unit; }
  function lineCost(l) {
    var it = findItem(l.id);
    var price = it && itemPrice(it, l.picks);
    if (price == null) return null;
    if (priceUnit(it) === "lb" && lineUnit(l) !== "lb") return it.avgWeight ? price * it.avgWeight * l.qty : null;
    return price * l.qty;
  }

  // Extra added to the customer's estimate for by-weight meat (cuts vary in weight)
  function allowRate() { var r = Number(M.weightAllowance); return r > 0 ? r : 0; }
  function allowanceFor(cart) {
    var t = 0;
    cart.forEach(function (l) { var c = lineCost(l); if (c != null && priceUnit(findItem(l.id)) === "lb") t += c; });
    return t * allowRate();
  }
  function cartTotals() {
    var total = 0, allPriced = true, count = 0;
    state.cart.forEach(function (l) { var c = lineCost(l); count++; if (c == null) allPriced = false; else total += c; });
    var allow = allowanceFor(state.cart);
    // What we show customers: meat estimate + weight allowance, rounded up to the dollar
    var shown = total > 0 ? Math.ceil(total + allow) : 0;
    return { total: total, allow: allow, shown: shown, allPriced: allPriced, count: count };
  }
  function allowPct() { return Math.round(allowRate() * 100) + "%"; }
  function stepOf(l) { var it = findItem(l.id); return it.step || 1; }
  function minOf(l) { var it = findItem(l.id); return it.min || it.step || 1; }

  function renderCart() {
    cartEl.textContent = "";
    if (!state.cart.length) {
      cartEl.appendChild(el("p", "order-empty", "Your cart is empty. Tap + Add on any meat to start."));
      var last = lastOrder();
      if (last) cartEl.appendChild(reorderCard(last));
      form.hidden = true;
      if (curStep === 2) setStep(1);
      updateBar();
      return;
    }
    var ul = el("ul", "order-lines");
    state.cart.forEach(function (l, i) {
      var t = lineText(l), cost = lineCost(l), isReq = l.id === "request";
      var li = el("li", "order-line");
      var th = el("span", "order-thumb order-line-thumb");
      if (t.item.image) { var im = document.createElement("img"); im.src = (document.documentElement.getAttribute("data-root") || "") + t.item.image; im.alt = ""; th.appendChild(im); }
      else if (!isReq && artFor(l.id)) { var ai = document.createElement("img"); ai.src = artFor(l.id); ai.alt = ""; th.appendChild(ai); th.classList.add("order-thumb-art"); }
      else { var cc = categoryOf(l.id); th.innerHTML = isReq ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h6"/></svg>' : icon(cc ? cc.id : ""); th.classList.add("order-thumb-icon"); }
      li.appendChild(th);
      var top = el("div", "order-line-top");
      top.appendChild(el("span", "order-line-name", isReq ? "Item request" : t.item.name));
      top.appendChild(el("span", "order-line-cost", cost != null ? money(cost) : isReq ? "We'll price it" : (itemPrice(t.item, l.picks) != null ? priceLabel(t.item, l.picks) : "")));
      li.appendChild(top);
      if (t.desc) li.appendChild(el("span", "order-line-desc", t.desc));
      if (t.custom) li.appendChild(el("span", "order-line-desc order-line-custom", "Special instructions: " + t.custom));
      var ctl = el("div", "order-line-ctl");
      if (!isReq) {
        var lb = lineUnit(l) === "lb";
        var st = el("div", "order-stepper order-stepper-sm");
        var minus = el("button", "order-step-btn", "−"); minus.type = "button"; minus.setAttribute("aria-label", "Less " + t.item.name);
        var val = el("span", "order-step-val", lb ? fmtQty(l.qty, "lb") : fmtQty(l.qty, "each", t.item));
        var plus = el("button", "order-step-btn", "+"); plus.type = "button"; plus.setAttribute("aria-label", "More " + t.item.name);
        minus.disabled = l.qty <= minOf(l);
        minus.addEventListener("click", function () { l.qty = Math.max(minOf(l), Math.round((l.qty - stepOf(l)) * 100) / 100); save(); renderCart(); });
        plus.addEventListener("click", function () { l.qty = Math.round((l.qty + stepOf(l)) * 100) / 100; save(); renderCart(); });
        st.appendChild(minus); st.appendChild(val); st.appendChild(plus);
        ctl.appendChild(st);
        var ed = el("button", "order-line-act", "Edit"); ed.type = "button";
        ed.setAttribute("aria-label", "Edit " + t.item.name);
        ed.addEventListener("click", function () { editLine(l, i); });
        ctl.appendChild(ed);
      }
      var rm = el("button", "order-line-act order-line-rm", "Remove"); rm.type = "button";
      rm.setAttribute("aria-label", "Remove " + (isReq ? "item request" : t.item.name));
      rm.addEventListener("click", function () {
        var removed = state.cart.splice(i, 1)[0]; save(); renderCart();
        toastUndo((isReq ? "Request" : t.item.name) + " removed", function () { state.cart.splice(i, 0, removed); save(); renderCart(); });
      });
      ctl.appendChild(rm);
      li.appendChild(ctl);
      ul.appendChild(li);
    });
    cartEl.appendChild(ul);
    var T = cartTotals();
    // Subtotal + Checkout stay pinned at the bottom of the cart panel on phones
    var foot = el("div", "order-cart-foot");
    var tot = el("p", "order-total");
    tot.appendChild(el("span", null, "Estimated total"));
    tot.appendChild(el("strong", null, T.allPriced ? money(T.shown) : T.total > 0 ? "From " + money(T.shown) : "We'll price it"));
    cartEl.appendChild(el("p", "order-weight-note", T.allow > 0
      ? "Meat is priced by weight. This estimate includes about " + allowPct() + " extra, so most orders come in at or below it. You only pay for the actual weight."
      : "Meat is priced by weight. We'll confirm your final total before you pay."));
    var wk = state.cart.filter(function (l) { var it = findItem(l.id); return it.days && it.days.length; });
    if (wk.length && wk.length < state.cart.length)
      cartEl.appendChild(el("p", "order-mixed-note", "Goat and veal are for Friday or Saturday. Need the rest sooner? You can split it into 2 orders at checkout."));
    var next = el("button", "btn btn-primary order-next", "Checkout ›"); next.type = "button";
    next.addEventListener("click", function () { closeCartDrawer(); setStep(2); });
    foot.appendChild(tot);
    foot.appendChild(next);
    cartEl.appendChild(foot);
    form.hidden = false;
    renderDays();
    renderTotals();
    renderMini();
    updateBar();
  }

  // Edit a cart line: open that item's options with the current choices filled in
  function editLine(l, i) {
    closeCartDrawer();
    var cat = categoryOf(l.id), list = catList();
    var ci = list.indexOf(cat);
    if (ci > -1 && list[activeCat] !== cat && !(list[activeCat] === FAV_CAT && favs.indexOf(l.id) > -1)) { activeCat = ci; updateCats(); renderItems(); }
    var card = itemsEl.querySelector('[data-item="' + l.id + '"]');
    if (!card) return;
    openItem(findItem(l.id), card, l, i);
    card.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function toastUndo(msg, undo) {
    toastEl.textContent = msg + " ";
    var u = el("button", "order-toast-undo", "Undo"); u.type = "button";
    u.addEventListener("click", function () { undo(); toastEl.classList.remove("is-on"); });
    toastEl.appendChild(u); toastEl.classList.add("is-on");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove("is-on"); }, 5000);
  }

  // ---------- order again ----------
  function lastOrder() {
    try {
      var d = JSON.parse(localStorage.getItem(LAST_KEY) || "null");
      if (!d || !Array.isArray(d.cart)) return null;
      var cart = d.cart.filter(function (l) { var it = findItem(l.id); return it && (it.choices || []).every(function (q) { return l.picks && l.picks[q]; }); });
      return cart.length ? { cart: cart, at: d.at, num: d.num } : null;
    } catch (e) { return null; }
  }
  function reorderCard(last) {
    var box = el("div", "order-again");
    box.appendChild(el("p", "order-again-title", "Order again"));
    var when = last.at ? new Date(last.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
    box.appendChild(el("p", "order-again-sub", "Your last order" + (when ? " (" + when + ")" : "") + ":"));
    var ul = el("ul", "order-again-list");
    last.cart.slice(0, 4).forEach(function (l) {
      var t = lineText(l);
      ul.appendChild(el("li", null, (l.id === "request" ? "Request: " + t.desc : (lineUnit(l) === "lb" ? fmtQty(l.qty, "lb") + " " : l.qty + " × ") + t.item.name)));
    });
    if (last.cart.length > 4) ul.appendChild(el("li", null, "+ " + (last.cart.length - 4) + " more"));
    box.appendChild(ul);
    var b = el("button", "btn btn-cream order-again-btn", "Add these items to my order"); b.type = "button";
    b.addEventListener("click", function () {
      state.cart = last.cart.map(function (l) { return Object.assign({}, l, { uid: Math.random().toString(36).slice(2) }); });
      save(); renderCart(); toast("Items added. You can change anything before sending.");
    });
    box.appendChild(b);
    return box;
  }

  // ---------- sticky "View cart" bar on phones ----------
  var CART_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h2.5l2.2 10.5a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.3"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17.5" cy="19.5" r="1.4"/></svg>';
  var bar = el("div", "cart-bar"); bar.hidden = true;
  var barBtn = el("button", "cart-bar-btn"); barBtn.type = "button";
  bar.appendChild(barBtn);
  document.body.appendChild(bar);
  var summaryEl = document.querySelector(".order-summary"), summaryVisible = false;
  barBtn.addEventListener("click", openCartDrawer);
  if ("IntersectionObserver" in window && summaryEl) {
    new IntersectionObserver(function (es) { summaryVisible = es[0].isIntersecting; updateBar(); }, { rootMargin: "0px 0px -35% 0px" }).observe(summaryEl);
  }
  function updateBar() {
    var T = cartTotals();
    var show = T.count > 0 && !summaryVisible && curStep === 1 && reviewHidden() && doneEl.hidden && !document.body.classList.contains("sheet-open");
    bar.hidden = !show;
    document.body.classList.toggle("has-cart-bar", show);
    barBtn.textContent = "";
    var ic = el("span", "cart-bar-icon"); ic.innerHTML = CART_ICON;
    ic.appendChild(el("span", "cart-bar-count", String(T.count)));
    barBtn.appendChild(ic);
    barBtn.appendChild(el("span", "cart-bar-label", "View cart"));
    barBtn.appendChild(el("span", "cart-bar-total", T.allPriced ? money(T.shown) : T.total > 0 ? "From " + money(T.shown) : ""));
  }
  function reviewHidden() { return typeof reviewEl === "undefined" || reviewEl.hidden; }

  // ---------- progress: Choose → Your details → Review → Done ----------
  var progEl = $("order-progress"), sectionEl = $("order-section"), curStep = 1;
  function setStep(n) {
    var changed = n !== curStep;
    if (changed && n === 2 && window.alaminTrack) alaminTrack("begin_checkout", { items: state.cart.length });
    curStep = n;
    if (sectionEl) sectionEl.setAttribute("data-step", String(n));
    if (n === 2) { form.hidden = false; cartEl.hidden = false; reviewEl.hidden = true; doneEl.hidden = true; renderMini(); }
    if (n === 1) { reviewEl.hidden = true; doneEl.hidden = true; cartEl.hidden = false; }
    updateBar();
    if (changed && sectionEl) {
      var top = sectionEl.getBoundingClientRect().top + window.pageYOffset - 70;
      if (window.pageYOffset > top || n > 1) window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
    if (!progEl) return;
    [].forEach.call(progEl.children, function (li, i) {
      li.classList.toggle("is-done", i + 1 < n);
      li.classList.toggle("is-current", i + 1 === n);
      if (i + 1 === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
  }

  // Small "Your order: 3 items · $45" line at the top of the details step
  function renderMini() {
    var m = $("order-mini"); if (!m) return;
    var T = cartTotals();
    m.textContent = "";
    var txt = el("p", "order-mini-text");
    txt.appendChild(el("strong", null, "Your order: "));
    txt.appendChild(document.createTextNode(T.count + (T.count === 1 ? " item" : " items") +
      (T.total > 0 ? " · about " + money(T.shown) : "")));
    m.appendChild(txt);
    var ch = el("button", "order-link-btn", "Change"); ch.type = "button";
    ch.addEventListener("click", function () { setStep(1); });
    m.appendChild(ch);
  }

  // ---------- pickup / delivery ----------
  var modes = [];
  if (!M.pickup || M.pickup.enabled !== false) modes.push({ id: "pickup", label: "Pickup" });
  if (M.delivery && M.delivery.enabled) modes.push({ id: "delivery", label: "Delivery" });
  if (!modes.some(function (m) { return m.id === state.mode; })) state.mode = modes[0].id;

  function renderModes() {
    var fs = $("order-mode");
    modes.forEach(function (m) {
      var lab = el("label", "order-choice-opt");
      var r = document.createElement("input");
      r.type = "radio"; r.name = "mode"; r.value = m.id; r.checked = state.mode === m.id;
      r.addEventListener("change", function () { state.mode = m.id; save(); renderDays(); });
      lab.appendChild(r); lab.appendChild(el("span", null, m.label));
      fs.appendChild(lab);
    });
    fs.hidden = modes.length < 2;
    $("order-step3-title").textContent = modes.length < 2 ? (modes[0].id === "pickup" ? "Pickup details" : "Delivery details") : "Pickup or delivery";
    updateMode();
  }
  function updateMode() {
    var isDel = state.mode === "delivery";
    $("order-address-wrap").hidden = !isDel;
    var note = $("order-delivery-note"), parts = [];
    if (M.delivery && M.delivery.minimumOrder) parts.push("Delivery minimum: " + money(M.delivery.minimumOrder) + " of meat.");
    if (M.delivery && M.delivery.maxMiles) parts.push("We deliver within " + M.delivery.maxMiles + " miles of the store.");
    if (M.delivery && M.delivery.quoteUrl) parts.push("Enter your address to see a delivery estimate.");
    else if (M.delivery && M.delivery.note) parts.push(M.delivery.note);
    note.textContent = parts.join(" ");
    note.hidden = !isDel || !parts.length;
    renderTotals();
    var opt = $("order-day").selectedOptions && $("order-day").selectedOptions[0];
    var iso = opt && opt.getAttribute("data-date");
    var times = [];
    if (iso) {
      var parts = iso.split("-"), day = new Date(+parts[0], +parts[1] - 1, +parts[2]), n = storeNow();
      times = windowsFor(state.mode, day, day.toDateString() === new Date(n.getFullYear(), n.getMonth(), n.getDate()).toDateString());
    }
    var sel = $("order-time"), prev = sel.value;
    sel.textContent = "";
    times.forEach(function (t) { var o = el("option", null, t); o.value = t; sel.appendChild(o); });
    if (times.indexOf(prev) > -1) sel.value = prev;
  }

  function isoDate(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  // Store time (Los Angeles), whatever time zone the customer's device is in
  function storeNow() {
    try { return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" })); }
    catch (e) { return new Date(); }
  }
  // Time windows for a day; for today, only windows ending at least 1 hour from now
  function windowsFor(mode, d, isToday) {
    var cfg = (mode === "delivery" ? M.delivery : M.pickup) || {};
    var list = (d.getDay() === 5 && cfg.fridayTimes) ? cfg.fridayTimes : (cfg.times || []);
    function endMins(t) {
      var m = t.match(/(\d{1,2})(?::(\d\d))?\s*(AM|PM)\s*$/i);
      if (!m) return null;
      return ((+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + (+m[2] || 0);
    }
    // Early closing day (e.g. Dec 25): only windows ending by then; orders stop at that time
    var early = M.earlyClose && M.earlyClose[isoDate(d)];
    var close = early ? endMins(early) : null;
    if (close != null) list = list.filter(function (t) { var e = endMins(t); return e == null || e <= close; });
    if (!isToday) return list.slice();
    var now = storeNow(), mins = now.getHours() * 60 + now.getMinutes();
    if (close != null) {
      if (mins >= close) return [];
      return list.filter(function (t) { var e = endMins(t); return e == null || e > mins; });
    }
    return list.filter(function (t) {
      var e = endMins(t);
      return e == null || e - 60 >= mins;
    });
  }
  // Every day is offered. If a Friday/Saturday-only item doesn't fit the chosen day,
  // dayNote() lets the customer move the day, drop those items, or split the order.
  function renderDays() {
    var sel = $("order-day"), prev = sel.value;
    sel.textContent = "";
    var firstOk = null;
    var now = storeNow();
    for (var i = 0; i <= (M.daysAhead || 7); i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      var dn = DAY_NAMES[d.getDay()];
      if (!windowsFor(state.mode, d, i === 0).length) continue;     // e.g. today after 6 PM
      if ((M.closedDays || []).indexOf(isoDate(d)) > -1) continue;
      var ok = state.cart.every(function (l) { return itemOkOn(findItem(l.id), d); });
      var label = (i === 0 ? "Today, " : i === 1 ? "Tomorrow, " : "") +
        d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      var o = el("option", null, label); o.value = label; o.setAttribute("data-date", isoDate(d)); o.setAttribute("data-ok", ok ? "1" : "0");
      sel.appendChild(o);
      if (ok && firstOk == null) firstOk = label;
    }
    if (!sel.options.length) { var none = el("option", null, "No days available. Please call us."); none.value = ""; sel.appendChild(none); }
    if (prev && [].some.call(sel.options, function (o) { return o.value === prev; })) sel.value = prev;
    else if (firstOk) sel.value = firstOk;
    updateMode();
    if (!$("order-time").options.length && sel.options.length > 1) { sel.selectedIndex = 1; updateMode(); }
    dayNote();
  }
  // Lines that can't be had on the chosen day (e.g. goat on a Monday)
  function chosenDay() {
    var opt = $("order-day").selectedOptions && $("order-day").selectedOptions[0];
    var iso = opt && opt.getAttribute("data-date");
    if (!iso) return null;
    var p = iso.split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]);
    return { opt: opt, date: d, name: DAY_NAMES[d.getDay()], short: d.toLocaleDateString("en-US", { weekday: "long" }) };
  }
  // Can this item be picked up / delivered on this date? (weekday-only items, seasonal "until" items)
  function itemOkOn(it, d) {
    if (!it) return true;
    if (it.days && it.days.length && it.days.indexOf(DAY_NAMES[d.getDay()]) === -1) return false;
    if (it.until && isoDate(d) > it.until) return false;
    return true;
  }
  function untilText(iso) {
    var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  }
  function linesNotOn(c) {
    return state.cart.filter(function (l) { return !itemOkOn(findItem(l.id), c.date); });
  }
  function dayConflict() { var c = chosenDay(); return !!(c && linesNotOn(c).length); }
  function joinWords(list) { return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list[list.length - 1]; }
  function dayNote() {
    var box = $("order-day-note"); if (!box) return;
    box.textContent = "";
    var c = chosenDay(), bad = c ? linesNotOn(c) : [];
    $("order-day").toggleAttribute("aria-invalid", bad.length > 0);
    if (!bad.length) { box.hidden = true; return; }
    var catNames = [], dayList = [], lastDay = "";
    bad.forEach(function (l) {
      var it = findItem(l.id), cat = categoryOf(l.id), n = (cat ? cat.name : it.name).toLowerCase();
      if (catNames.indexOf(n) === -1) catNames.push(n);
      (it.days || []).forEach(function (d) { var f = (DAY_FULL[d] || d) + "s"; if (dayList.indexOf(f) === -1) dayList.push(f); });
      if (it.until && (!lastDay || it.until < lastDay)) lastDay = it.until;
    });
    var seasonal = !dayList.length && lastDay;
    var what = joinWords(catNames), rest = state.cart.length - bad.length;
    var whatCap = what.charAt(0).toUpperCase() + what.slice(1);
    box.appendChild(el("p", "order-day-note-title", seasonal
      ? whatCap + (catNames.length > 1 ? " are" : " is") + " only available for pickup or delivery through " + untilText(lastDay) + "."
      : "Fresh " + what + (catNames.length > 1 ? " are" : " is") + " only available on " + joinWords(dayList) + "."));
    box.appendChild(el("p", "order-day-note-sub", "Choose what works best for you:"));
    var opts = el("div", "order-day-opts");
    function option(title, sub, fn, primary) {
      var b = el("button", "order-day-opt" + (primary ? " is-primary" : "")); b.type = "button";
      b.appendChild(el("strong", null, title)); if (sub) b.appendChild(el("span", null, sub));
      b.addEventListener("click", fn); opts.appendChild(b);
    }
    var firstOk = [].filter.call($("order-day").options, function (o) { return o.getAttribute("data-ok") === "1"; })[0];
    if (firstOk) option("Get everything on " + firstOk.value.replace(/^(Today|Tomorrow), /, ""), "Your whole order on one day", function () {
      $("order-day").value = firstOk.value; updateMode(); dayNote(); toast("Day changed to " + firstOk.value);
    }, true);
    if (rest > 0) {
      option("Split into 2 orders", "Everything else on " + c.short + ", then order the " + what + (seasonal ? " for an earlier day" : " for the weekend"), function () {
        state.later = (state.later || []).concat(bad);
        state.cart = state.cart.filter(function (l) { return bad.indexOf(l) === -1; });
        save(); renderCart(); renderMini();
        toast(whatCap + " saved for your next order");
      });
      option("Remove " + what + ", keep " + c.short, "", function () {
        var before = state.cart.slice();
        state.cart = state.cart.filter(function (l) { return bad.indexOf(l) === -1; });
        save(); renderCart(); renderMini();
        toastUndo(whatCap + " removed", function () { state.cart = before; save(); renderCart(); renderMini(); });
      });
    }
    box.appendChild(opts);
    box.hidden = false;
  }

  // ---------- delivery price ----------
  function readAddr() {
    state.addr = { street: $("addr-street").value.trim(), unit: $("addr-unit").value.trim(),
      city: $("addr-city").value.trim(), zip: $("addr-zip").value.trim() };
    var a = state.addr;
    state.address = a.street ? a.street + (a.unit ? ", " + a.unit : "") + ", " + a.city + ", CA " + a.zip : "";
    return a;
  }
  // One address box: city and ZIP come from the picked suggestion, or are typed by hand
  function showManual(on) {
    $("addr-more").hidden = !on;
    $("addr-manual").hidden = on;
    $("get-quote").hidden = !on;
    if (on) $("addr-picked").hidden = true;
  }
  function showPicked(city, zip) {
    var p = $("addr-picked"); p.textContent = "";
    p.appendChild(el("strong", null, [city, "CA " + (zip || "")].join(", ").trim()));
    p.appendChild(document.createTextNode(" "));
    var ch = el("button", "order-link-btn", "Change"); ch.type = "button";
    ch.addEventListener("click", function () { showManual(true); $("addr-city").focus(); });
    p.appendChild(ch);
    p.hidden = false; $("addr-manual").hidden = true;
  }
  function addrComplete(a) { return a.street.length >= 4 && a.city.length >= 2 && /^\d{5}$/.test(a.zip); }
  // Delivery minimum is checked against the same estimated total the customer sees
  function subtotal() { return cartTotals().shown; }
  function showQuote(text, isError, isInfo) {
    var q = $("order-quote"); q.hidden = !text; q.textContent = text || "";
    q.classList.toggle("is-error", !!isError);
    q.classList.toggle("is-info", !!isInfo);
  }
  function clearQuote() { quote = null; showQuote(""); renderTotals(); }
  function getQuote() {
    var a = readAddr(); save();
    if (!addrComplete(a)) {
      if ($("addr-more").hidden) showQuote("Please pick your address from the list, or tap \"Enter city and ZIP yourself\".", true);
      else showQuote("Please enter your street, city, and 5-digit ZIP code.", true);
      return;
    }
    if (!M.delivery.quoteUrl) { quote = { error: "off" }; showQuote(M.delivery.note); return; }
    showQuote("Checking delivery price…");
    var body = { street: a.street, unit: a.unit, city: a.city, zip: a.zip };
    if (state.addrGeo) { body.lat = state.addrGeo.lat; body.lon = state.addrGeo.lon; }
    fetch(M.delivery.quoteUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "unavailable" }; }); })
      .then(function (d) {
        if (d && d.ok) {
          // Show a worst-case estimate: Uber's price plus any cushion, rounded up to the next dollar.
          // We may deliver ourselves or combine orders; the customer never pays more than this.
          var est = Math.ceil((Number(d.fee) || 0) + (Number(M.delivery.cushion) || 0));
          quote = { fee: est, uberFee: d.fee, minutes: d.minutes, quoteId: d.quoteId, miles: d.miles };
          showQuote("Estimated delivery: up to " + money(est) + ". We'll confirm the final delivery cost when we confirm your order.");
        } else if (d && d.error === "outside_area") {
          quote = { error: "outside_area", miles: d.miles };
          showQuote("Sorry, " + (d.miles ? "this address is about " + Math.round(d.miles) + " miles away. " : "we don't deliver to this address. ") +
            "We deliver within " + (d.maxMiles || M.delivery.maxMiles || 40) + " miles of the store. Please choose pickup, or call us.", true);
        } else if (d && d.error === "address_incomplete") {
          quote = null;
          showQuote("Please check your street, city, and 5-digit ZIP code.", true);
        } else {
          // Inside our area but Uber won't price it: the store contacts the customer with a quote
          quote = { error: "manual", miles: d && d.miles };
          showQuote(M.delivery.manualNote || M.delivery.note, false, true);
        }
        renderTotals();
      })
      .catch(function () { quote = { error: "manual" }; showQuote(M.delivery.manualNote || M.delivery.note, false, true); renderTotals(); });
  }
  // Delivery fee line under the order total
  function renderTotals() {
    var old = cartEl.querySelector(".order-total-delivery");
    if (old) old.remove();
    if (state.mode !== "delivery" || !quote || quote.fee == null || !state.cart.length) return;
    var row = el("p", "order-total order-total-delivery");
    row.appendChild(el("span", null, "Delivery (estimate, up to)"));
    row.appendChild(el("strong", null, money(quote.fee)));
    var foot = cartEl.querySelector(".order-cart-foot");
    if (foot) foot.insertBefore(row, foot.querySelector(".order-next")); else cartEl.appendChild(row);
  }

  // ---------- send ----------
  function orderNumber() {
    var d = new Date();
    return (M.orderPrefix || "A") + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") +
      "-" + String(Math.floor(Math.random() * 900) + 100);
  }
  function validate() {
    var err = "", field = null;
    state.name = $("order-name").value.trim();
    state.phone = $("order-phone").value.trim();
    var a = readAddr(), digits = state.phone.replace(/\D/g, "");
    save();
    ["order-name", "order-phone", "addr-street", "addr-city", "addr-zip"].forEach(function (id) { $(id).removeAttribute("aria-invalid"); });
    if (!$("order-day").value) { err = "Please pick a day."; field = "order-day"; }
    else if (dayConflict()) { err = "Some items aren't available on the day you picked. Please choose one of the options under Day."; field = "order-day"; }
    else if (!state.name) { err = "Please enter your name."; field = "order-name"; }
    else if (digits.length < 10 || digits.length > 11 || (digits.length === 11 && digits[0] !== "1")) { err = "Please enter a 10-digit phone number we can text, like (310) 555-0123."; field = "order-phone"; }
    else if (phoneLooksWrong(digits)) { err = "That phone number doesn't look right. Please check it: we'll text your order confirmation to this number."; field = "order-phone"; }
    else if (state.mode === "delivery" && !addrComplete(a)) {
      if ($("addr-more").hidden) { err = "Please start typing your delivery address and pick it from the list, or tap \"Enter city and ZIP yourself\"."; field = "addr-street"; }
      else { err = "Please enter your delivery street, city, and 5-digit ZIP code."; field = a.street.length < 4 ? "addr-street" : a.city.length < 2 ? "addr-city" : "addr-zip"; }
    }
    else if (state.mode === "delivery" && M.delivery.minimumOrder && subtotal() < M.delivery.minimumOrder)
      err = "Delivery orders need at least " + money(M.delivery.minimumOrder) + " of meat. Your estimated total is " + money(subtotal()) + ". Add a little more, or choose pickup.";
    else if (state.mode === "delivery" && M.delivery.quoteUrl && !quote) { err = "Checking your delivery estimate. Please try again in a moment."; getQuote(); }
    else if (state.mode === "delivery" && quote && quote.error === "outside_area")
      err = "We can't deliver to this address. Please choose pickup.";
    var e = $("order-error"); e.hidden = !err; e.textContent = err;
    if (field) { var f = $(field); f.setAttribute("aria-invalid", "true"); f.focus({ preventScroll: true }); f.scrollIntoView({ behavior: "smooth", block: "center" }); }
    else if (err) e.scrollIntoView({ behavior: "smooth", block: "center" });
    return !err;
  }
  function buildMessage(num) {
    var isDel = state.mode === "delivery", total = 0, allPriced = true;
    var lines = [state.sentNum ? "UPDATED meat order " + num + " (replaces the earlier version)" : "New meat order " + num, ""];
    lines.push((isDel ? "Delivery" : "Pickup") + ": " + $("order-day").value + ", " + $("order-time").value);
    lines.push("Name: " + state.name);
    lines.push("Phone: " + state.phone);
    if (isDel) lines.push("Address: " + state.address);
    if (isDel && quote && quote.miles != null) lines.push("Distance: about " + quote.miles + " miles from the store (straight line)");
    if (isDel && quote && quote.error === "manual") lines.push("** DELIVERY QUOTE NEEDED: outside Uber's area. Contact the customer with a delivery price. **");
    lines.push("");
    state.cart.forEach(function (l, i) {
      var t = lineText(l), cost = lineCost(l);
      if (cost == null) allPriced = false; else total += cost;
      if (l.id === "request") { lines.push((i + 1) + ") ITEM REQUEST (please check availability and price): " + t.desc); return; }
      lines.push((i + 1) + ") " + t.item.name + ": " + t.desc + " | " + (lineUnit(l) === "lb" ? fmtQty(l.qty, "lb") : "Qty " + fmtQty(l.qty, "each", t.item)) +
        (cost != null ? " | about " + money(cost) : (itemPrice(t.item, l.picks) != null ? " | " + priceLabel(t.item, l.picks) : "")));
      if (t.custom) lines.push("   Special request: " + t.custom);
    });
    lines.push("");
    var byWeight = state.cart.some(function (l) { return priceUnit(findItem(l.id)) === "lb"; });
    var fee = isDel && quote && quote.fee != null ? quote.fee : null;
    if (fee != null) lines.push("Delivery estimate shown: up to " + money(fee) +
      (quote.uberFee != null ? " (Uber quote " + money(quote.uberFee) + (quote.quoteId ? " [" + quote.quoteId + "]" : "") + ")" : ""));
    if (total > 0) lines.push((byWeight ? "Estimated total: " : "Total: ") + (allPriced ? "" : "at least ") + money(total + (fee || 0)) +
      (isDel ? (fee != null ? " incl. delivery" : " + delivery") : "") + (byWeight ? " (final price by weight)" : ""));
    var allowMsg = allowanceFor(state.cart);
    if (total > 0 && allowMsg > 0) lines.push("Estimate shown to customer (with " + allowPct() + " weight allowance): " + (allPriced ? "" : "at least ") +
      money(Math.ceil(total + allowMsg) + (fee || 0)) + (isDel && fee == null ? " + delivery" : ""));
    var notes = $("order-notes").value.trim();
    if (notes) lines.push("Notes: " + notes);
    return lines.join("\n");
  }
  function currentNum() { return state.sentNum || submitNum || (submitNum = orderNumber()); }
  function markSent(num) {
    state.sentNum = num; state.sentAt = Date.now(); submitNum = null; save();
    try { localStorage.setItem(LAST_KEY, JSON.stringify({ cart: state.cart, at: Date.now(), num: num })); } catch (e) { /* ignore */ }
  }

  // "Submit order": works on any device. Sends the order to /api/order, which saves it
  // to the store's Google Sheet and emails it to the store (see functions/api/order.js).
  function submitOrder() {
    if (!validate()) return;
    showReview();
  }
  // "Check your order" screen before anything is sent
  var reviewEl = el("div", "order-review"); reviewEl.hidden = true;
  doneEl.parentNode.insertBefore(reviewEl, doneEl);
  function showReview() {
    var isUpdate = !!state.sentNum, num = currentNum(), isDel = state.mode === "delivery";
    reviewEl.textContent = "";

    var head = el("div", "rv-head");
    head.appendChild(el("h2", null, isUpdate ? "Review your changes" : "Review your order"));
    head.appendChild(el("span", "rv-num", "Order " + num));
    reviewEl.appendChild(head);
    if (isUpdate) reviewEl.appendChild(el("p", "rv-update", "This will replace the order you sent earlier. Your order number stays the same."));

    // Pickup / delivery details
    var when = el("div", "rv-card rv-when");
    when.appendChild(el("p", "rv-label", isDel ? "Delivery" : "Pickup at the store"));
    when.appendChild(el("p", "rv-strong", $("order-day").value + ", " + $("order-time").value));
    if (isDel) when.appendChild(el("p", null, state.address));
    else when.appendChild(el("p", null, S.store.street + ", " + S.store.city + ", " + S.store.state + " " + S.store.zip));
    when.appendChild(el("p", "rv-muted", state.name));
    reviewEl.appendChild(when);

    // Items
    var list = el("ul", "rv-items"), total = 0, allPriced = true, byWeight = false;
    state.cart.forEach(function (l) {
      var t = lineText(l), cost = lineCost(l), lb = lineUnit(l) === "lb";
      if (priceUnit(findItem(l.id)) === "lb") byWeight = true;
      if (cost == null) allPriced = false; else total += cost;
      var li = el("li", "rv-item");
      var left = el("div", "rv-item-main");
      left.appendChild(el("p", "rv-item-name", t.item.name));
      if (t.desc) left.appendChild(el("p", "rv-item-opts", t.desc));
      if (t.custom) left.appendChild(el("p", "rv-item-opts", "Special request: " + t.custom));
      var right = el("div", "rv-item-side");
      right.appendChild(el("p", "rv-item-qty", lb ? fmtQty(l.qty, "lb") : fmtQty(l.qty, "each", t.item)));
      right.appendChild(el("p", "rv-item-price", cost != null ? (priceUnit(t.item) === "lb" ? "about " : "") + money(cost) : "Priced at the store"));
      li.appendChild(left); li.appendChild(right); list.appendChild(li);
    });
    reviewEl.appendChild(list);

    // Totals
    var tot = el("div", "rv-totals");
    function row(label, value, cls) { var r = el("p", "rv-row" + (cls ? " " + cls : "")); r.appendChild(el("span", null, label)); r.appendChild(el("strong", null, value)); tot.appendChild(r); }
    var fee = isDel && quote && quote.fee != null ? quote.fee : null;
    var allow = allowanceFor(state.cart), shownMeat = total > 0 ? Math.ceil(total + allow) : 0;
    // Only special requests (no prices yet): don't show "at least $0.00"
    function amt(v) { return !allPriced && total === 0 ? "We'll text you the price" : (allPriced ? "" : "at least ") + money(v); }
    row(byWeight ? "Meat (estimated weight)" : "Meat total", amt(total));
    if (allow > 0) row("Weight allowance (about " + allowPct() + ")", "+" + money(shownMeat - total));
    if (isDel) row("Delivery", fee != null ? "up to " + money(fee) : "We'll send you a quote");
    if (allPriced || total > 0)
      row(byWeight || isDel ? "Estimated total" : "Total", amt(shownMeat + (fee || 0)) + (isDel && fee == null ? " + delivery" : ""), "rv-grand");
    if (allow > 0) tot.appendChild(el("p", "rv-allow-note", "Every cut weighs a little different, so we add a small cushion. Most orders come in at or below this estimate. You only pay for the actual weight."));
    reviewEl.appendChild(tot);

    // What happens next
    var next = el("div", "rv-next");
    next.appendChild(el("h3", null, "What happens next"));
    var steps = el("ol", "rv-steps");
    [["We get your order", "It goes straight to our meat counter."],
     ["We cut and weigh it", "Meat is sold by weight, and every cut is a little different, so we text you the exact price for the actual weight. It's usually at or below your estimate."],
     ["We text you to confirm", "You'll get your final total" + (isDel ? " (with delivery)" : "") + " at " + prettyPhone(state.phone) + "."],
     ["Payment", payText(isDel)],
     [isDel ? "We deliver it" : "Pick it up", isDel ? "We'll bring it to your door at the time we confirm." : "Come to the counter at your pickup time. Your order will be packed and ready."]
    ].forEach(function (st) { var li = el("li"); li.appendChild(el("strong", null, st[0])); li.appendChild(el("span", null, st[1])); steps.appendChild(li); });
    next.appendChild(steps);
    reviewEl.appendChild(next);

    // Make sure we can reach them: show the number big and ask them to confirm it
    var pc = el("div", "rv-phone-check");
    pc.appendChild(el("p", "rv-label", "We'll text your confirmation to"));
    pc.appendChild(el("p", "rv-phone-big", prettyPhone(state.phone)));
    var lab = el("label", "rv-phone-ok");
    var box = document.createElement("input"); box.type = "checkbox"; box.id = "rv-phone-ok";
    lab.appendChild(box); lab.appendChild(document.createTextNode(" Yes, this is my correct mobile number"));
    pc.appendChild(lab);
    var chg = el("button", "order-link-btn rv-phone-change", "Change number"); chg.type = "button";
    chg.addEventListener("click", function () { setStep(2); setTimeout(function () { $("order-phone").focus(); $("order-phone").select(); }, 350); });
    pc.appendChild(chg);
    reviewEl.appendChild(pc);

    var errBox = el("p", "order-error"); errBox.hidden = true; errBox.setAttribute("role", "alert");
    reviewEl.appendChild(errBox);
    var ok = el("button", "btn btn-primary order-submit", isUpdate ? "Send updated order" : "Send order"); ok.type = "button";
    box.addEventListener("change", function () { pc.classList.toggle("is-ok", box.checked); pc.classList.remove("is-invalid"); if (box.checked) errBox.hidden = true; });
    ok.addEventListener("click", function () {
      if (!box.checked) {
        errBox.textContent = "Please check your phone number and tick the box, so we can text you about your order.";
        errBox.hidden = false; pc.classList.add("is-invalid");
        pc.scrollIntoView({ behavior: "smooth", block: "center" }); box.focus({ preventScroll: true });
        return;
      }
      doSubmit(num, isUpdate, ok, errBox);
    });
    var edit = el("button", "order-link-btn rv-edit", "Go back and edit"); edit.type = "button";
    edit.addEventListener("click", function () { setStep(2); });
    reviewEl.appendChild(ok); reviewEl.appendChild(edit);
    reviewEl.hidden = false; form.hidden = true; cartEl.hidden = true;
    setStep(3);
  }
  // Sends the order to /api/order, which saves it to the store's Google Sheet and
  // emails it to the store (see functions/api/order.js).
  function doSubmit(num, isUpdate, btn, errBox) {
    if (btn.disabled) return;
    var data = orderData(num, "website");
    data.update = isUpdate;
    data.message = buildMessage(num);
    data.website = $("order-website").value;           // hidden field; people leave it empty
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = isUpdate ? "Sending your update…" : "Sending your order…";
    fetch(M.submitUrl || "/api/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (d) {
        if (d && d.ok) {
          if (window.alaminTrack) alaminTrack(isUpdate ? "order_updated" : "order_submitted", { items: state.cart.length, mode: state.mode });
          markSent(num); reviewEl.hidden = true; showDone(num, "website", isUpdate); return;
        }
        throw new Error((d && d.error) || "failed");
      })
      .catch(function (e) {
        errBox.textContent = String(e && e.message) === "too_many"
          ? "You've sent several orders in a short time. Please call us at " + S.store.phoneDisplay + " to change your order."
          : "Sorry, we couldn't send your order. Please try again, or call us at " + S.store.phoneDisplay + ".";
        errBox.hidden = false;
        btn.disabled = false; btn.textContent = label;
      });
  }
  function updateSendLabels() {
    $("send-website").textContent = state.sentNum ? "Review my changes" : "Review my order";
  }
  var submitNum = null;

  // Save a copy of the order to the store's Google Sheet (see backend/README.md)
  function orderData(num, channel) {
    var src = "";
    try { src = sessionStorage.getItem("alamin-source") || ""; } catch (e) { /* ignore */ }
    var total = 0, allPriced = true;
    var items = state.cart.map(function (l) {
      var t = lineText(l), cost = lineCost(l), cat = "";
      M.categories.forEach(function (c) { (c.items || []).forEach(function (it) { if (it.id === l.id) cat = c.name; }); });
      if (cost == null) allPriced = false; else total += cost;
      return {
        category: cat, item: t.item.name, choices: t.desc, special: t.custom,
        cuts: l.id === "request" ? t.desc : t.cuts, packing: t.packing || "", request: l.id === "request",
        qty: l.qty, unit: lineUnit(l) === "lb" ? "lb" : "count",
        price: itemPrice(t.item, l.picks), priceUnit: priceUnit(t.item),
        estimate: cost != null ? Math.round(cost * 100) / 100 : ""
      };
    });
    var data = {
      version: 1,
      orderNumber: num,
      sentAt: new Date().toISOString(),
      channel: channel === "whatsapp" ? "WhatsApp" : channel === "website" ? "Website" : "Text",
      mode: state.mode,
      day: $("order-day").value,
      date: ($("order-day").selectedOptions[0] || {}).getAttribute ? $("order-day").selectedOptions[0].getAttribute("data-date") : "",
      time: $("order-time").value,
      name: state.name,
      phone: state.phone,
      address: state.mode === "delivery" ? state.address + (quote && quote.miles != null ? " [" + quote.miles + " mi]" : "") +
        (quote && quote.fee != null ? " (delivery estimate up to " + money(quote.fee) + (quote.uberFee != null ? ", Uber " + money(quote.uberFee) : "") + ")" : "") : "",
      notes: $("order-notes").value.trim(),
      marketingOptIn: $("order-optin").checked,
      optInText: $("order-optin").checked ? $("order-optin").parentNode.textContent.replace(/\s+/g, " ").trim() : "",
      estimatedTotal: total ? Math.round(total * 100) / 100 : "",
      allPriced: allPriced,
      itemCount: items.length,
      items: items,
      source: src,
      device: isPhone ? "Phone" : "Computer"
    };
    return data;
  }



  var WA_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.3-.5.1-1 .1-1.7-.1a15 15 0 0 1-6.3-5.5c-.5-.7-1-1.7-1-2.8 0-1.1.6-1.6.8-1.9.2-.2.5-.3.6-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.6-.1 1.2z"/></svg>';
  var PHONE_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>';
  function contactIcons(num) {
    var row = el("div", "done-icons");
    var wa = el("a", "done-icon done-icon-wa");
    wa.href = "https://wa.me/" + S.store.whatsappNumber + "?text=" + encodeURIComponent("Hi Super Al-Amin! I have a question about my order " + num + ".");
    wa.target = "_blank"; wa.rel = "noopener";
    wa.setAttribute("aria-label", "WhatsApp us at " + S.store.whatsappDisplay);
    wa.innerHTML = '<span class="done-icon-circle">' + WA_ICON + '</span><span class="done-icon-label">WhatsApp</span>';
    var call = el("a", "done-icon done-icon-call");
    call.href = S.store.phoneLink;
    call.setAttribute("aria-label", "Call us at " + S.store.phoneDisplay);
    call.innerHTML = '<span class="done-icon-circle">' + PHONE_ICON + '</span><span class="done-icon-label">Call Us</span>';
    row.appendChild(wa); row.appendChild(call);
    return row;
  }

  // Payment options, shown on the review and confirmation screens
  function payText(isDel) {
    return isDel
      ? "No payment now. We'll text you the exact total. Delivery orders are paid before they go out."
      : "No payment now. We'll text you the exact total.";
  }
  // Numbers that can't be real US numbers (typos, 555, 000, 111-1111, 123-4567...)
  function phoneLooksWrong(raw) {
    var d = String(raw || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (d.length !== 10) return true;
    var area = d.slice(0, 3), exch = d.slice(3, 6);
    if (!/^[2-9]/.test(area) || !/^[2-9]/.test(exch)) return true;      // area code / exchange can't start with 0 or 1
    if (/^[2-9]11$/.test(area) || /^[2-9]11$/.test(exch)) return true;  // 211, 411, 911...
    if (exch === "555") return true;                                      // movie numbers
    if (/^(\d)\1{9}$/.test(d) || /^(\d)\1{6}$/.test(d.slice(3))) return true; // 3333333333, xxx-111-1111
    if ("01234567890123".indexOf(d) > -1 || "98765432109876".indexOf(d) > -1) return true;
    return false;
  }
  function prettyPhone(p) {
    var d = String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    return d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : p;
  }
  function showDone(num, channel, isUpdate) {
    doneEl.textContent = "";
    var isDel = state.mode === "delivery";
    if (channel === "website") {
      // Only reached after /api/order answered ok
      var hero = el("div", "done-hero");
      hero.appendChild(el("h2", "done-title", isUpdate ? "Thank You! Your Updated Order Is in the Works! 🎉" : "Thank You! Your Order Is in the Works! 🎉"));
      if (num) {
        var n = el("p", "done-num");
        n.appendChild(el("span", null, "Order number"));
        n.appendChild(el("strong", null, num));
        hero.appendChild(n);
      }
      hero.appendChild(el("p", "done-msg", isUpdate
        ? "Your changes have been received by Super Al-Amin Halal Market. Our team will review them and contact you with the final details."
        : "Your order has been received by Super Al-Amin Halal Market. Our team will review it and contact you with the final details."));
      hero.appendChild(el("p", "done-msg done-msg-strong", "We'll text you at " + prettyPhone(state.phone) + " to confirm your order, exact total, and " +
        (isDel ? "delivery" : "pickup") + " time."));
      hero.appendChild(el("p", "done-msg", "For questions or additional information, feel free to contact us through WhatsApp or give us a call."));
      hero.appendChild(el("p", "done-safety", "Haven't heard from us within 30 minutes during store hours? Please call or WhatsApp us, and we'll sort it out."));
      hero.appendChild(contactIcons(num));
      doneEl.appendChild(hero);

      var status = el("div", "done-status");
      status.appendChild(el("p", "done-status-title", "What happens now"));
      var ol = el("ol", "done-steps");
      [["is-done", "Order received", "We have it."],
       ["", "We'll text you to confirm", "At " + prettyPhone(state.phone) + ", with your final total and " + (isDel ? "delivery" : "pickup") + " time."],
       ["", "Payment", payText(isDel)],
       ["", isDel ? "Delivery (requested)" : "Pickup (requested)", $("order-day").value + ", " + $("order-time").value + (isDel ? "" : " at " + S.store.street + ", " + S.store.city)]
      ].forEach(function (st) { var li = el("li", st[0]); li.appendChild(el("strong", null, st[1])); li.appendChild(el("span", null, st[2])); ol.appendChild(li); });
      status.appendChild(ol);
      status.appendChild(el("p", "done-note", "Your order isn't ready yet. Please wait for our text before you come in."));
      doneEl.appendChild(status);
    }
    if (state.later && state.later.length) {
      var names = [];
      state.later.forEach(function (l) { var n = findItem(l.id).name; if (names.indexOf(n) === -1) names.push(n); });
      var nx = el("div", "done-next");
      nx.appendChild(el("p", "done-next-title", "Next: your second order"));
      nx.appendChild(el("p", null, joinWords(names) + " is saved. Order it now for Friday or Saturday. Your details are already filled in."));
      var go = el("button", "btn btn-red done-next-btn", "Order the rest ›"); go.type = "button";
      go.addEventListener("click", function () {
        state.cart = state.later; state.later = []; state.sentNum = null; state.sentAt = null; submitNum = null;
        save(); updateSendLabels();
        $("order-day").textContent = "";   // let renderDays pick the first Friday/Saturday
        renderCart(); setStep(2);
      });
      nx.appendChild(go);
      doneEl.insertBefore(nx, doneEl.children[1] || null);
    }
    var again = el("button", "btn btn-cream done-again", "Start a new order"); again.type = "button";
    again.addEventListener("click", function () {
      state.cart = state.later && state.later.length ? state.later : []; state.later = [];
      state.sentNum = null; state.sentAt = null; submitNum = null; save(); updateSendLabels();
      renderCart(); setStep(1); window.scrollTo(0, 0);
    });
    var back = el("button", "order-link-btn", "Change this order"); back.type = "button";
    back.addEventListener("click", function () { updateSendLabels(); setStep(2); });
    var home = el("a", "order-link-btn done-home", "Back to home"); home.href = (document.documentElement.getAttribute("data-root") || "/");
    if (!$("order-optin").checked) doneEl.appendChild(dealsBox());   // above the buttons so it's seen
    doneEl.appendChild(again); doneEl.appendChild(back); doneEl.appendChild(home);
    doneEl.hidden = false; form.hidden = true; cartEl.hidden = true;
    setStep(4);
  }

  // ---------- address suggestions while typing (see functions/api/address-suggest.js) ----------
  function setupSuggest() {
    var input = $("addr-street"), list = $("addr-suggest");
    if (!input || !list || !M.delivery || !M.delivery.suggestUrl) return;
    var timer = null, items = [], active = -1, lastQ = "", seq = 0, picked = false;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", "addr-suggest");
    input.setAttribute("autocomplete", "off");   // our list replaces the browser's own suggestions here

    function close() {
      list.hidden = true; list.textContent = ""; items = []; active = -1;
      input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
    }
    function highlight(i) {
      active = i;
      [].forEach.call(list.querySelectorAll('[role="option"]'), function (li, n) {
        li.setAttribute("aria-selected", n === i ? "true" : "false");
        if (n === i) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
      });
    }
    function pick(r) {
      input.value = r.street;
      if (r.city) $("addr-city").value = r.city;
      if (r.zip) $("addr-zip").value = r.zip;
      state.addrGeo = (r.lat != null && r.lon != null) ? { lat: r.lat, lon: r.lon } : null;
      close(); clearQuote(); readAddr(); save();
      if (!r.zip || !r.city) { showManual(true); $(r.city ? "addr-zip" : "addr-city").focus(); return; }
      picked = true; showManual(false); showPicked(r.city, r.zip);
      $("addr-unit").focus();
      getQuote();     // show the estimate right away
    }
    function show(results) {
      list.textContent = ""; items = results; active = -1;
      if (!results.length) { close(); return; }
      results.forEach(function (r, i) {
        var li = el("li", "addr-option");
        li.id = "addr-opt-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", "false");
        li.appendChild(el("strong", null, r.street));
        li.appendChild(el("span", null, [r.city, "CA", r.zip].filter(Boolean).join(", ").replace(", CA,", ", CA")));
        li.addEventListener("mousedown", function (e) { e.preventDefault(); pick(r); });
        list.appendChild(li);
      });
      var credit = el("li", "addr-credit", "Address search © OpenStreetMap contributors");
      credit.setAttribute("aria-hidden", "true");
      list.appendChild(credit);
      list.hidden = false; input.setAttribute("aria-expanded", "true");
    }
    function search() {
      var q = input.value.trim();
      if (q.length < 4 || q === lastQ) { if (q.length < 4) close(); return; }
      lastQ = q; var my = ++seq;
      fetch(M.delivery.suggestUrl + "?q=" + encodeURIComponent(q))
        .then(function (r) { return r.json(); })
        .then(function (d) { if (my === seq && document.activeElement === input) show((d && d.results) || []); })
        .catch(function () { /* suggestions are optional; typing still works */ });
    }
    input.addEventListener("input", function () {
      // Typing a new address clears the city and ZIP that came from the last pick
      if (picked || !$("addr-picked").hidden) { picked = false; $("addr-city").value = ""; $("addr-zip").value = ""; $("addr-picked").hidden = true; $("addr-manual").hidden = false; }
      clearTimeout(timer); timer = setTimeout(search, 250);
    });
    input.addEventListener("keydown", function (e) {
      if (list.hidden || !items.length) return;
      if (e.key === "ArrowDown") { e.preventDefault(); highlight(active < items.length - 1 ? active + 1 : 0); }
      else if (e.key === "ArrowUp") { e.preventDefault(); highlight(active > 0 ? active - 1 : items.length - 1); }
      else if (e.key === "Enter" && active > -1) { e.preventDefault(); pick(items[active]); }
      else if (e.key === "Escape") { close(); }
    });
    input.addEventListener("blur", function () { setTimeout(close, 150); });
  }

  // ---------- start ----------
  $("order-name").value = state.name || "";
  $("order-phone").value = state.phone || "";
  $("order-phone").addEventListener("blur", function () {
    var d = this.value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (d.length === 10) this.value = prettyPhone(d);
  });
  var sa = state.addr || {};
  $("addr-street").value = sa.street || ""; $("addr-unit").value = sa.unit || "";
  $("addr-city").value = sa.city || ""; $("addr-zip").value = sa.zip || "";
  ["addr-street", "addr-unit", "addr-city", "addr-zip"].forEach(function (id) {
    $(id).addEventListener("input", function () { clearQuote(); if (id !== "addr-unit") state.addrGeo = null; });
  });
  setupSuggest();
  $("addr-manual").addEventListener("click", function () { showManual(true); $("addr-city").focus(); });
  $("addr-zip").addEventListener("input", function () { if (/^\d{5}$/.test(this.value.trim()) && addrComplete(readAddr())) getQuote(); });
  // Saved address from a previous visit: show it ready to use
  if (sa.city && sa.zip) { showManual(false); showPicked(sa.city, sa.zip); }
  $("get-quote").addEventListener("click", getQuote);
  $("order-day").addEventListener("change", function () { updateMode(); dayNote(); });
  $("send-website").addEventListener("click", submitOrder);
  $("order-back").addEventListener("click", function () { setStep(1); });
  $("cart-close").addEventListener("click", closeCartDrawer);
  ["order-name", "order-phone", "addr-street", "addr-city", "addr-zip"].forEach(function (id) {
    $(id).addEventListener("input", function () { this.removeAttribute("aria-invalid"); var e = $("order-error"); if (!e.hidden) e.hidden = true; });
  });
  updateSendLabels();
  renderCats();
  // Links like /order/?cat=goat open that meat's tab
  try {
    var wantCat = new URLSearchParams(location.search).get("cat");
    if (wantCat) {
      var ci = catList().map(function (c) { return c.id; }).indexOf(wantCat);
      if (ci > -1) { activeCat = ci; updateCats(); }
    }
  } catch (e) { /* old browser: start on the first tab */ }
  renderItems(); renderModes(); renderCart();

  // Came back after sending? Say so, so nobody thinks the order didn't go through
  // or sends a second copy by accident.
  if (state.sentNum && state.cart.length && progEl) {
    var sentBox = el("div", "order-sent-note"); sentBox.setAttribute("role", "status");
    var at = state.sentAt ? new Date(state.sentAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
    sentBox.appendChild(el("p", "order-sent-title", "✓ Order " + state.sentNum + " was sent" + (at ? " at " + at : "")));
    sentBox.appendChild(el("p", "order-sent-sub", "We'll text you to confirm. Want to change it, or start a different order?"));
    var row = el("div", "order-sent-btns");
    var chg = el("button", "btn btn-cream", "Change this order"); chg.type = "button";
    chg.addEventListener("click", function () { sentBox.remove(); updateSendLabels(); setStep(2); });
    var fresh = el("button", "btn btn-primary", "Start a new order"); fresh.type = "button";
    fresh.addEventListener("click", function () {
      state.cart = []; state.sentNum = null; state.sentAt = null; submitNum = null; save(); updateSendLabels();
      sentBox.remove(); renderCart(); setStep(1);
    });
    row.appendChild(chg); row.appendChild(fresh); sentBox.appendChild(row);
    progEl.parentNode.insertBefore(sentBox, progEl.nextSibling);
  }
})();
