/* Fills the page from site-config.js. You normally don't need to edit this file. */
(function () {
  "use strict";
  var S = window.SITE;
  if (!S) return;
  var store = S.store;
  // Pages in sub-folders set <html data-root="../"> so photo paths still work
  var ROOT = document.documentElement.getAttribute("data-root") || "";
  function asset(path) { return !path || /^(https?:|\/|data:)/.test(path) ? path : ROOT + path; }
  var address = store.street + ", " + store.city + ", " + store.state + " " + store.zip;

  function whatsappUrl(key) {
    var msg = (S.whatsappMessages && S.whatsappMessages[key]) || "";
    var url = "https://wa.me/" + store.whatsappNumber;
    return msg ? url + "?text=" + encodeURIComponent(msg) : url;
  }

  function linkFor(type, messageKey) {
    if (type === "call") return store.phoneLink;
    if (type === "directions") return store.directionsLink;
    if (type === "whatsapp") return whatsappUrl(messageKey || "general");
    return type; // a full web address
  }

  // Links
  document.querySelectorAll("[data-link]").forEach(function (el) {
    el.setAttribute("href", linkFor(el.dataset.link, el.dataset.message));
  });

  // Text
  var texts = {
    name: store.name,
    address: address,
    phone: store.phoneDisplay,
    whatsapp: store.whatsappDisplay,
    hoursSummary: store.hoursSummary || "",
    fridayNote: store.fridayNote || ""
  };
  document.querySelectorAll("[data-text]").forEach(function (el) {
    el.textContent = texts[el.dataset.text] || "";
  });

  // Photos
  document.querySelectorAll("img[data-photo]").forEach(function (img) {
    var p = S.photos[img.dataset.photo];
    if (!p) return;
    img.src = asset(p.src);
    img.alt = p.alt;
  });

  // Videos (muted, looping; play only while on screen; respect reduced-motion)
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var videoObserver = ("IntersectionObserver" in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var v = e.target;
      if (e.isIntersecting) { if (v.preload === "none") v.preload = "auto"; var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
      else v.pause();
    });
  }, { threshold: 0.25 }) : null;
  function setupVideo(v, src, poster, label) {
    v.src = asset(src);
    if (poster) v.poster = asset(poster);
    v.setAttribute("aria-label", label || "");
    v.muted = true;
    if (reduceMotion) { v.controls = true; return; }
    if (videoObserver) videoObserver.observe(v); else v.autoplay = true;
  }
  document.querySelectorAll("video[data-video]").forEach(function (v) {
    var p = S.photos[v.dataset.video];
    if (!p || !p.video) return;
    var img = v.parentNode.querySelector("img");
    v.hidden = false;
    if (img) img.hidden = true;
    setupVideo(v, p.video, p.src, p.alt);
  });

  // Grocery category cards (homepage). Each card opens its tab on the Groceries page.
  (function categoryCards() {
    var grid = document.getElementById("grocery-grid");
    if (!grid) return;
    (S.groceryCategories || []).forEach(function (cat) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.className = "category-card";
      a.href = ROOT + "groceries/#" + (cat.tab || "");
      var img = document.createElement("img");
      img.src = asset(cat.image); img.alt = ""; img.width = 400; img.height = 300; img.loading = "lazy"; img.decoding = "async";
      var body = document.createElement("span"); body.className = "category-body";
      var h = document.createElement("span"); h.className = "category-name"; h.textContent = cat.name;
      var t = document.createElement("span"); t.className = "category-text"; t.textContent = cat.text || "";
      var go = document.createElement("span"); go.className = "category-go"; go.setAttribute("aria-hidden", "true"); go.textContent = "Browse →";
      body.appendChild(h); body.appendChild(t); body.appendChild(go);
      a.appendChild(img); a.appendChild(body);
      li.appendChild(a); grid.appendChild(li);
    });
  })();

  // "Brands we carry": a sliding row of logos (homepage and Groceries page), from site-config.js.
  (function brands() {
    var B = S.brands;
    var wrap = document.getElementById("brands");
    var track = document.getElementById("brand-list");
    if (!wrap || !track || !B) return;
    if (B.show === false) { (wrap.closest(".brands-section") || wrap).hidden = true; return; }
    wrap.querySelectorAll("[data-brands]").forEach(function (el) {
      var v = B[el.getAttribute("data-brands")];
      if (v) el.textContent = v;
    });
    var logos = (B.list || []).filter(function (b) { return b && typeof b === "object" && b.name && b.logo; });
    if (!logos.length) { (wrap.closest(".brands-section") || wrap).hidden = true; return; }
    function slide(b, copy) {
      var li = document.createElement("li"); li.className = "brand-slide";
      var img = document.createElement("img");
      img.src = asset(b.logo); img.alt = copy ? "" : b.name; img.width = 250; img.height = 125;
      img.loading = "lazy"; img.decoding = "async";
      li.appendChild(img);
      if (copy) li.setAttribute("aria-hidden", "true");
      return li;
    }
    track.textContent = "";
    logos.forEach(function (b) { track.appendChild(slide(b, false)); });
    // A second copy makes the loop seamless; it is hidden from screen readers.
    logos.forEach(function (b) { track.appendChild(slide(b, true)); });
    track.style.setProperty("--brand-duration", Math.max(20, logos.length * 3.5) + "s");
    wrap.classList.add("is-sliding");
  })();

  // Groceries page: one tab per gallery in "showcases"
  (function groceryTabs() {
    var bar = document.getElementById("grocery-tabs");
    var panels = document.getElementById("grocery-panels");
    if (!bar || !panels) return;
    panels.innerHTML = ""; // replace the plain product list with the tabbed version
    var items = (S.showcases || []).filter(function (sc) { return sc && sc.id && sc.title; });
    var tabs = [];

    function makeItem(it) {
      var li = document.createElement("li"); li.className = "showcase-item";
      var img = document.createElement("img"); img.src = asset(it.image); img.alt = it.alt || it.name || "";
      img.loading = "lazy"; img.width = 300; img.height = 300; img.decoding = "async";
      var cap = document.createElement("span"); cap.textContent = it.name || "";
      li.appendChild(img); li.appendChild(cap);
      return li;
    }
    function askCard(sc) {
      var li = document.createElement("li"); li.className = "ask-card";
      var a = document.createElement("a");
      a.href = "https://wa.me/" + store.whatsappNumber + "?text=" + encodeURIComponent(S.whatsappMessages.grocery || "");
      a.target = "_blank"; a.rel = "noopener";
      a.innerHTML = '<span class="ask-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.3-.5.1-1 .1-1.7-.1a15 15 0 0 1-6.3-5.5c-.5-.7-1-1.7-1-2.8 0-1.1.6-1.6.8-1.9.2-.2.5-.3.6-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.6-.1 1.2z"/></svg></span>' +
        '<span class="ask-title"></span><span class="ask-text">Message us on WhatsApp and we\'ll check the shelf.</span>';
      a.querySelector(".ask-title").textContent = sc.askTitle || "Looking for something else?";
      li.appendChild(a);
      return li;
    }

    items.forEach(function (sc, i) {
      var tab = document.createElement("button");
      tab.type = "button"; tab.className = "grocery-tab"; tab.id = "tab-" + sc.id;
      tab.setAttribute("role", "tab"); tab.setAttribute("aria-controls", "panel-" + sc.id);
      tab.textContent = (sc.tab || sc.title) + " ";
      var n = (sc.items || []).length;
      if (n) { var cnt = document.createElement("span"); cnt.className = "grocery-tab-count"; cnt.textContent = n; cnt.setAttribute("aria-label", n + " items"); tab.appendChild(cnt); }
      bar.appendChild(tab);

      var panel = document.createElement("section");
      panel.className = "grocery-panel"; panel.id = "panel-" + sc.id;
      panel.setAttribute("role", "tabpanel"); panel.setAttribute("aria-labelledby", "tab-" + sc.id);
      panel.tabIndex = 0;
      var head = document.createElement("div"); head.className = "panel-head";
      var h = document.createElement("h2"); h.textContent = sc.title; head.appendChild(h);
      if (sc.text) { var p = document.createElement("p"); p.textContent = sc.text; head.appendChild(p); }
      panel.appendChild(head);
      if (sc.video) {
        var fig = document.createElement("figure"); fig.className = "panel-video";
        var v = document.createElement("video"); v.loop = true; v.playsInline = true; v.preload = "none";
        v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
        fig.appendChild(v); panel.appendChild(fig);
        setupVideo(v, sc.video, sc.poster, sc.alt);
      }
      var ul = document.createElement("ul"); ul.className = "showcase-grid";
      ul.setAttribute("aria-label", sc.title);
      (sc.items || []).forEach(function (it) { ul.appendChild(makeItem(it)); });
      ul.appendChild(askCard(sc));
      panel.appendChild(ul);
      panels.appendChild(panel);
      tabs.push({ tab: tab, panel: panel, id: sc.id });
      tab.addEventListener("click", function () { select(i, true); });
    });

    function select(i, fromClick) {
      tabs.forEach(function (t, n) {
        var on = n === i;
        t.tab.setAttribute("aria-selected", String(on));
        t.tab.tabIndex = on ? 0 : -1;
        t.panel.hidden = !on;
        if (on) {
          // pause videos in hidden panels, keep the active tab visible in the scrolling bar
          t.tab.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
        } else {
          t.panel.querySelectorAll("video").forEach(function (v) { v.pause(); });
        }
      });
      if (fromClick) {
        history.replaceState(null, "", "#" + tabs[i].id);
        // If the products start above the sticky tab bar, bring them back into view
        var wrap = bar.closest(".tabs-wrap") || bar;
        var barBottom = wrap.getBoundingClientRect().bottom;
        var top = panels.getBoundingClientRect().top;
        if (top < barBottom) window.scrollBy({ top: top - barBottom - 4, left: 0, behavior: "instant" });
      }
    }
    bar.addEventListener("keydown", function (e) {
      var cur = tabs.findIndex(function (t) { return t.tab === document.activeElement; });
      if (cur < 0) return;
      var next = null;
      if (e.key === "ArrowRight") next = (cur + 1) % tabs.length;
      else if (e.key === "ArrowLeft") next = (cur - 1 + tabs.length) % tabs.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = tabs.length - 1;
      if (next === null) return;
      e.preventDefault(); select(next, true); tabs[next].tab.focus();
    });
    function fromHash() {
      var id = (location.hash || "").replace("#", "");
      var i = tabs.findIndex(function (t) { return t.id === id; });
      select(i < 0 ? 0 : i, false);
    }
    window.addEventListener("hashchange", fromHash);
    fromHash();
  })();

  // Social media links
  (function social() {
    var so = S.social || {};
    var nets = [
      { key: "instagram", label: "Instagram" },
      { key: "tiktok", label: "TikTok" },
      { key: "facebook", label: "Facebook" }
    ].filter(function (n) { return /^https?:\/\//.test((so[n.key] || "").trim()); });
    if (!nets.length) return;
    var list = document.getElementById("social-list");
    var foot = document.getElementById("footer-social");
    if (!foot) return;
    nets.forEach(function (n) {
      var url = so[n.key].trim();
      [list, foot].forEach(function (ul, i) {
        if (!ul) return;
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.href = url; a.target = "_blank"; a.rel = "noopener";
        a.className = i === 0 ? "social-link" : "";
        a.textContent = n.label;
        a.setAttribute("aria-label", "Super Al-Amin on " + n.label + " (opens in a new tab)");
        li.appendChild(a); ul.appendChild(li);
      });
    });
    if (document.getElementById("social")) document.getElementById("social").hidden = false;
  })();

  // Seasonal bits: data-until="YYYY-MM-DD" shows through that date (store time),
  // data-after="YYYY-MM-DD" shows only after it.
  (function () {
    var today;
    try { today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date()); }
    catch (e) { today = new Date().toISOString().slice(0, 10); }
    document.querySelectorAll("[data-until]").forEach(function (el) { if (today > el.getAttribute("data-until")) el.hidden = true; });
    document.querySelectorAll("[data-after]").forEach(function (el) { el.hidden = !(today > el.getAttribute("data-after")); });
  })();

  // Announcement banner
  var a = S.announcement;
  if (a && a.show && a.text && !(a.hideAfter && new Date() >= new Date(a.hideAfter + "T00:00:00-08:00"))) {
    var bar = document.getElementById("announcement");
    var p = document.createElement("p");
    p.className = "container";
    p.textContent = a.text + " ";
    if (a.linkText) {
      var link = document.createElement("a");
      link.textContent = a.linkText;
      link.href = linkFor(a.linkTo || "whatsapp", "general");
      if (/^https?:/.test(link.href)) { link.target = "_blank"; link.rel = "noopener"; }
      p.appendChild(link);
    }
    bar.appendChild(p);
    bar.hidden = false;
  }

  // What's New & Deals
  // Deals come from your Google Sheet (dealsSheetUrl in site-config.js) if one is set,
  // otherwise from the "deals" list in site-config.js.
  (function deals() {
    if (!(S.dealsSection && S.dealsSection.show) || !document.getElementById("deals")) return; // section stays hidden
    document.getElementById("deals").hidden = false;
    var dn = document.querySelector("[data-deals-nav]"); if (dn) dn.hidden = false;
    var list = document.getElementById("deals-list");
    var today = new Date(); today.setHours(0, 0, 0, 0);

    function parseDate(str) {
      str = String(str || "").trim();
      var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(str);          // 2027-07-31
      if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(str);            // 7/31/2027
      if (m) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
      var d = str ? new Date(str) : null;                              // "Jul 31, 2027"
      return d && !isNaN(d) ? d : null;
    }

    function render(items) {
      list.innerHTML = "";
      items.forEach(function (d) {
        if (!d || !d.title) return;
        var end = parseDate(d.ends);
        if (end && end < today) return; // expired: hides automatically
        var li = document.createElement("li");
        li.className = "deal-card";
        if (d.image) {
          var img = document.createElement("img");
          img.src = asset(d.image); img.alt = d.alt || ""; img.loading = "lazy"; img.width = 640; img.height = 400;
          li.appendChild(img);
        }
        var body = document.createElement("div");
        body.className = "deal-body";
        if (d.badge) { var b = document.createElement("span"); b.className = "deal-badge"; b.textContent = d.badge; body.appendChild(b); }
        var h = document.createElement("h3"); h.textContent = d.title; body.appendChild(h);
        if (d.text) { var t = document.createElement("p"); t.textContent = d.text; body.appendChild(t); }
        if (end) {
          var e = document.createElement("p"); e.className = "deal-ends";
          e.textContent = "Until " + end.toLocaleDateString("en-US", { month: "short", day: "numeric" });
          body.appendChild(e);
        }
        var a = document.createElement("a");
        a.className = "btn btn-whatsapp";
        a.target = "_blank"; a.rel = "noopener";
        a.href = "https://wa.me/" + store.whatsappNumber + "?text=" +
          encodeURIComponent("Hi Super Al-Amin! I'm interested in: " + d.title);
        a.textContent = "Ask about this";
        a.setAttribute("aria-label", "Ask about " + d.title + " on WhatsApp");
        var wrap = document.createElement("div"); wrap.className = "deal-actions"; wrap.appendChild(a);
        body.appendChild(wrap);
        li.appendChild(body);
        list.appendChild(li);
      });
      var has = list.children.length > 0;
      list.hidden = !has;
      document.getElementById("deals-empty").hidden = has;
    }

    // Small CSV reader for a published Google Sheet
    function parseCSV(text) {
      var rows = [], row = [], field = "", q = false;
      for (var i = 0; i < text.length; i++) {
        var c = text[i];
        if (q) {
          if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
          else if (c === '"') q = false;
          else field += c;
        } else if (c === '"') q = true;
        else if (c === ",") { row.push(field); field = ""; }
        else if (c === "\n" || c === "\r") {
          if (c === "\r" && text[i + 1] === "\n") i++;
          row.push(field); rows.push(row); row = []; field = "";
        } else field += c;
      }
      if (field || row.length) { row.push(field); rows.push(row); }
      return rows;
    }

    function fromSheet(text) {
      var rows = parseCSV(text).filter(function (r) { return r.some(function (c) { return c.trim(); }); });
      if (!rows.length) return [];
      var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
      function col(names) { for (var i = 0; i < names.length; i++) { var k = head.indexOf(names[i]); if (k > -1) return k; } return -1; }
      var cShow = col(["show"]), cTitle = col(["title", "headline"]), cText = col(["details", "text", "description"]),
          cBadge = col(["label", "badge"]), cEnds = col(["ends", "end date", "until"]),
          cImg = col(["photo link", "image", "photo"]), cAlt = col(["photo description", "alt"]);
      return rows.slice(1).filter(function (r) {
        return cShow < 0 || /^(y|yes|true|1|show)$/i.test((r[cShow] || "").trim());
      }).map(function (r) {
        function v(k) { return k > -1 ? (r[k] || "").trim() : ""; }
        return { title: v(cTitle), text: v(cText), badge: v(cBadge), ends: v(cEnds), image: v(cImg), alt: v(cAlt) };
      });
    }

    var sheet = (S.dealsSheetUrl || "").trim();
    if (sheet) {
      fetch(sheet + (sheet.indexOf("?") > -1 ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (text) { render(fromSheet(text)); })
        .catch(function (err) { console.warn("Deals sheet could not load:", err); render(S.deals || []); });
    } else {
      render(S.deals || []);
    }
  })();

  // WhatsApp sign-up form (submissions go to Netlify > Forms)
  (function signup() {
    var form = document.getElementById("signup-form");
    if (!form || !(S.dealsSection && S.dealsSection.show)) return;
    var phone = document.getElementById("su-phone");
    var errorBox = document.getElementById("signup-error");
    var btn = form.querySelector('button[type="submit"]');

    function showError(msg, field) {
      errorBox.textContent = msg;
      errorBox.hidden = false;
      if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
    }
    form.addEventListener("input", function (e) {
      e.target.removeAttribute("aria-invalid");
      errorBox.hidden = true;
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = form.elements.name;
      var consent = form.elements.consent;
      if (!name.value.trim()) return showError("Please enter your name.", name);
      if (phone.value.replace(/\D/g, "").length < 10) return showError("Please enter your full WhatsApp number, including area code.", phone);
      if (!consent.checked) return showError("Please tick the box to agree to receive WhatsApp messages.", consent);

      btn.disabled = true;
      btn.textContent = "Signing up…";
      fetch("/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(new FormData(form)).toString()
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        form.hidden = true;
        var ok = document.getElementById("signup-success");
        ok.hidden = false;
        ok.focus();
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = "Sign up";
        showError("Sorry, that didn't go through. Please try again, or message us on WhatsApp.");
      });
    });
  })();

  // Google reviews
  (function reviews() {
    var R = S.reviews || {};
    if (!R.show || !document.getElementById("reviews")) return; // section stays hidden
    document.getElementById("reviews").hidden = false;
    document.querySelector("[data-reviews-nav]").hidden = false;
    var placeId = (R.googlePlaceId || "").trim();
    var apiKey = (R.googleApiKey || "").trim();
    var listingUrl = "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(store.name + ", " + address) +
      (placeId ? "&query_place_id=" + encodeURIComponent(placeId) : "");
    document.getElementById("reviews-google").href = listingUrl;
    if (placeId) {
      var write = document.getElementById("reviews-write");
      write.href = "https://search.google.com/local/writereview?placeid=" + encodeURIComponent(placeId);
      write.hidden = false;
    }
    if (!apiKey || !placeId) return; // button-only mode until both are set

    function stars(n) {
      var r = Math.round(n || 0);
      var span = document.createElement("span");
      span.className = "stars";
      span.setAttribute("role", "img");
      span.setAttribute("aria-label", "Rated " + (Math.round((n || 0) * 10) / 10) + " out of 5");
      span.textContent = "★★★★★".slice(0, r) + "☆☆☆☆☆".slice(0, 5 - r);
      return span;
    }

    function render(place) {
      if (place.googleMapsURI) document.getElementById("reviews-google").href = place.googleMapsURI;
      if (place.rating) {
        var sum = document.getElementById("reviews-summary");
        var score = document.createElement("span");
        score.className = "reviews-score";
        score.textContent = place.rating.toFixed(1);
        var count = document.createElement("span");
        count.className = "reviews-count";
        count.textContent = (place.userRatingCount || 0).toLocaleString() + " reviews on Google";
        sum.appendChild(score); sum.appendChild(stars(place.rating)); sum.appendChild(count);
        sum.hidden = false;
      }
      var list = document.getElementById("reviews-list");
      (place.reviews || []).filter(function (rv) { return rv.text; })
        .slice(0, R.maxReviews || 3).forEach(function (rv) {
          var li = document.createElement("li");
          li.className = "review-card";
          li.appendChild(stars(rv.rating));
          var t = document.createElement("p");
          t.className = "review-text";
          t.textContent = rv.text;
          li.appendChild(t);
          var meta = document.createElement("p");
          meta.className = "review-meta";
          var who = rv.authorAttribution || {};
          var name = document.createElement(who.uri ? "a" : "span");
          name.textContent = who.displayName || "Google user";
          if (who.uri) { name.href = who.uri; name.target = "_blank"; name.rel = "noopener"; }
          meta.appendChild(name);
          if (rv.relativePublishTimeDescription) meta.appendChild(document.createTextNode(" · " + rv.relativePublishTimeDescription));
          li.appendChild(meta);
          list.appendChild(li);
        });
      if (list.children.length) list.hidden = false;
      if (place.rating || list.children.length) {
        document.getElementById("reviews-attrib").hidden = false;
        document.getElementById("reviews-intro").hidden = true;
        document.getElementById("reviews-google").textContent = "See all reviews on Google";
      }
    }

    window.__superAlAminReviews = function () {
      google.maps.importLibrary("places").then(function (lib) {
        var place = new lib.Place({ id: placeId });
        return place.fetchFields({ fields: ["rating", "userRatingCount", "reviews", "googleMapsURI"] })
          .then(function () { render(place); });
      }).catch(function (err) { console.warn("Google reviews could not load:", err); });
    };

    function load() {
      var sc = document.createElement("script");
      sc.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(apiKey) +
        "&v=weekly&loading=async&callback=__superAlAminReviews";
      sc.async = true;
      document.head.appendChild(sc);
    }

    // Only contact Google when the reviews section is close to being seen (keeps API use low)
    var section = document.getElementById("reviews");
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); load(); }
      }, { rootMargin: "600px 0px" });
      io.observe(section);
    } else { load(); }
  })();

  // Remember where this visit came from (Google, Instagram, etc.) for order stats
  try {
    if (!sessionStorage.getItem("alamin-source")) {
      var qp = new URLSearchParams(location.search), ref = document.referrer, src = "";
      if (qp.get("utm_source")) src = qp.get("utm_source");
      else if (ref && new URL(ref).hostname !== location.hostname) src = new URL(ref).hostname.replace(/^www\./, "");
      sessionStorage.setItem("alamin-source", src || "direct");
    }
  } catch (e) { /* ignore */ }

  // Footer year
  document.getElementById("year").textContent = new Date().getFullYear();

  // Mobile menu
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  function setMenu(open) {
    toggle.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  }
  toggle.addEventListener("click", function () {
    setMenu(toggle.getAttribute("aria-expanded") !== "true");
  });
  nav.addEventListener("click", function (e) {
    if (e.target.closest("a")) { setMenu(false); closeSubs(); }
  });
  // "Shop" dropdown
  var subToggles = nav.querySelectorAll(".nav-sub-toggle");
  function closeSubs(except) {
    subToggles.forEach(function (b) { if (b !== except) b.setAttribute("aria-expanded", "false"); });
  }
  subToggles.forEach(function (b) {
    b.addEventListener("click", function () {
      var open = b.getAttribute("aria-expanded") !== "true";
      closeSubs(b); b.setAttribute("aria-expanded", String(open));
    });
  });
  document.addEventListener("click", function (e) { if (!e.target.closest(".has-sub")) closeSubs(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeSubs();
    if (e.key === "Escape" && nav.classList.contains("is-open")) { setMenu(false); toggle.focus(); }
  });

  // Structured data for search engines is written directly in index.html
})();

/* Homepage extras: live "Open now" badge and "From $X/lb" prices on the meat cards */
(function () {
  var S = window.SITE || {}, store = S.store || {};

  // Open now / Closed now, worked out from hoursForGoogle (e.g. "Mo-Th 10:00-20:00") in store time
  (function openStatus() {
    var el = document.getElementById("hero-status");
    var spec = store.hoursForGoogle;
    if (!el || !spec || !spec.length) return;
    var DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
    function mins(t) { var p = t.split(":"); return +p[0] * 60 + +p[1]; }
    var ranges = {}; // day index -> [[open, close], ...]
    spec.forEach(function (line) {
      var m = /^([A-Z][a-z])(?:-([A-Z][a-z]))?\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/.exec(line.trim());
      if (!m) return;
      var a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a;
      if (a < 0 || b < 0) return;
      for (var d = a; ; d = (d + 1) % 7) { (ranges[d] = ranges[d] || []).push([mins(m[3]), mins(m[4])]); if (d === b) break; }
    });
    // Store date (YYYY-MM-DD) k days from today
    function laIso(k) {
      try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + k * 86400000)); }
      catch (e) { return ""; }
    }
    function fmt(m) {
      var h = Math.floor(m / 60), mm = m % 60, ap = h >= 12 ? "PM" : "AM", h12 = h % 12 || 12;
      return h12 + (mm ? ":" + (mm < 10 ? "0" : "") + mm : "") + " " + ap;
    }
    function update() {
      var now;
      try {
        var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
        var get = function (t) { return (parts.filter(function (p) { return p.type === t; })[0] || {}).value; };
        now = { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), min: (+get("hour") % 24) * 60 + +get("minute") };
      } catch (e) { return; }
      if (now.day < 0) return;
      var closed = store.closedDates || {}, iso0 = laIso(0);
      // Next day that has hours and isn't a closed date: "tomorrow at 10 AM" / "Saturday at 10 AM"
      function nextOpen() {
        for (var k = 1; k <= 8; k++) {
          var d = (now.day + k) % 7, r = (ranges[d] || []).slice().sort(function (x, y) { return x[0] - y[0]; })[0];
          if (r && !closed[laIso(k)]) return (k === 1 ? "tomorrow" : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d]) + " at " + fmt(r[0]);
        }
        return "";
      }
      if (closed[iso0]) {
        var no = nextOpen();
        el.textContent = "Closed today for " + closed[iso0] + (no ? " · opens " + no : "");
        el.className = "hero-status is-closed"; el.hidden = false;
        return;
      }
      var today = (ranges[now.day] || []).slice().sort(function (x, y) { return x[0] - y[0]; });
      var open = today.filter(function (r) { return now.min >= r[0] && now.min < r[1]; })[0];
      var text, cls;
      if (open) {
        var closesSoon = open[1] - now.min <= 60;
        var reopens = today.some(function (r) { return r[0] >= open[1]; });
        if (reopens) {
          text = "Open now · " + (now.day === 5 ? "prayer break " : "break ") + "at " + fmt(open[1]);
          cls = "is-open";
        } else {
          text = (closesSoon ? "Closing soon · until " : "Open now · until ") + fmt(open[1]);
          cls = closesSoon ? "is-soon" : "is-open";
        }
      } else {
        var later = today.filter(function (r) { return r[0] > now.min; })[0];
        if (later) {
          var gap = today.some(function (r) { return r[1] <= now.min; });
          text = (gap && now.day === 5 ? "Closed for Friday prayer · back at " : "Closed now · opens at ") + fmt(later[0]);
        } else {
          var no2 = nextOpen();
          text = no2 ? "Closed now · opens " + no2 : "Closed now";
        }
        cls = "is-closed";
      }
      el.textContent = text;
      el.className = "hero-status " + cls;
      el.hidden = false;
    }
    update();
    setInterval(update, 60000);
  })();

  // "From $1.49/lb" on the homepage meat cards, from the same menu the order page uses
  (function fromPrices() {
    var M = window.MEAT_MENU;
    var cards = document.querySelectorAll("[data-from]");
    if (!M || !M.categories || !cards.length) return;
    cards.forEach(function (el) {
      var cat = M.categories.filter(function (c) { return c.id === el.getAttribute("data-from"); })[0];
      if (!cat) return;
      var best = null;
      (cat.items || []).forEach(function (it) {
        var p = it.price != null ? it.price : (it.prices ? Math.min.apply(null, Object.keys(it.prices).map(function (k) { return it.prices[k]; })) : null);
        if (p == null || isNaN(p)) return;
        var perLb = (it.priceUnit || it.unit) === "lb";
        // Prefer per-lb prices so the "from" is comparable
        if (!best || (perLb && !best.perLb) || (perLb === best.perLb && p < best.p)) best = { p: p, perLb: perLb };
      });
      if (best) el.textContent = "From $" + best.p.toFixed(2) + (best.perLb ? " / lb" : " each");
    });
  })();
})();

/* Gentle fade-in as homepage sections scroll into view (skipped for reduced motion) */
(function () {
  if (!("IntersectionObserver" in window)) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var els = document.querySelectorAll(".meat-cat, .how-steps li, .weekend-inner, #counter .split, #samosas .split, .category-grid > li, .visit-map, .visit-card");
  if (!els.length) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px" });
  els.forEach(function (el, i) {
    el.classList.add("reveal");
    el.style.transitionDelay = (i % 5) * 60 + "ms";
    io.observe(el);
  });
})();


/* Analytics (off unless SITE.analytics.ga4Id is set). Pages call
   window.alaminTrack("event_name", { ...no personal details... }). */
(function () {
  var id = ((window.SITE || {}).analytics || {}).ga4Id;
  window.alaminTrack = function (name, params) {
    try { if (window.gtag) window.gtag("event", name, params || {}); } catch (e) { /* never break the page */ }
  };
  if (!id || !/^G-[A-Z0-9]+$/.test(id)) return;
  var s = document.createElement("script");
  s.async = true; s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  document.head.appendChild(s);
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", id, { anonymize_ip: true });
  // Taps on call / WhatsApp / directions links anywhere on the site
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var h = a.getAttribute("href") || "";
    if (/^tel:/.test(h)) window.alaminTrack("phone_click", { link_location: location.pathname });
    else if (/wa\.me|whatsapp:/.test(h)) window.alaminTrack("whatsapp_click", { link_location: location.pathname });
    else if (/google\.com\/maps/.test(h)) window.alaminTrack("directions_click", { link_location: location.pathname });
  }, true);
})();
