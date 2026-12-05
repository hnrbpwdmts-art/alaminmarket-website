/* Cloudflare Pages Function: POST /api/menu
   The staff page "Menu" tab: publishes changes to the website's meat menu
   (prices, sold out, new items and categories, cut options).

   It rewrites only the categories list in meat-menu.js on GitHub; Cloudflare
   then rebuilds the site (about 1-2 minutes) and a GitHub Action refreshes the
   plain-HTML copy of the menu on the order page.

   Every call needs the staff passcode, which is checked by the order sheet
   (the passcode itself lives only in the Apps Script).

   Body:
     { passcode, action: "load" }                          -> { ok, sha, text (meat-menu.js), items: [{ sha, date, message }] }
     { passcode, action: "save", categories, baseSha, summary } -> { ok, sha, stamp }
     { passcode, action: "restore", commit }               -> { ok, sha, stamp }

   Settings (Pages project > Settings > Variables and Secrets):
     GITHUB_TOKEN   fine-grained token: this repository only, Contents: Read and write  (Secret)
     GITHUB_REPO    optional, default "hnrbpwdmts-art/alaminmarket-website"
*/

const DEFAULT_ORDER_LOG_URL =
  "https://script.google.com/macros/s/AKfycby6T80ltjKTV6QB8qJdACKgMUqqd8JmxJ3Dn1SM1lIZ0UjAnUIwPqDmZDysoaJ-v14r/exec";
const DEFAULT_REPO = "hnrbpwdmts-art/alaminmarket-website";
const FILE = "meat-menu.js";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

// UTF-8 safe base64 (menu has characters like ½ and –)
function toB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromB64(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/* ---------- Checking what the staff page sends ---------- */
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const str = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, max) : "");
const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 && v < 100000 ? Math.round(v * 100) / 100 : undefined);
const idOk = (v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v);
const dateOk = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const strList = (a, maxItems, maxLen) => (Array.isArray(a) ? a.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems) : []);

function cleanItem(it) {
  if (!it || typeof it !== "object" || !idOk(it.id)) throw new Error("bad item id");
  const name = str(it.name, 80);
  if (!name) throw new Error("item without a name");
  const out = { id: it.id, name };
  const note = str(it.note, 200); if (note) out.note = note;
  if (typeof it.image === "string" && /^images\/[\w\/.-]{1,120}\.(jpe?g|png|webp)$/i.test(it.image)) out.image = it.image;
  if (it.prices && typeof it.prices === "object") {
    const prices = {};
    Object.keys(it.prices).slice(0, 12).forEach((k) => { const key = str(k, 60), p = num(it.prices[k]); if (key && p !== undefined) prices[key] = p; });
    if (Object.keys(prices).length) { out.priceChoice = str(it.priceChoice, 40); out.prices = prices; }
  }
  if (!out.prices) out.price = it.price === null ? null : (num(it.price) !== undefined ? num(it.price) : null);
  out.priceUnit = it.priceUnit === "each" ? "each" : "lb";
  if (Array.isArray(it.units)) { const u = it.units.filter((x) => x === "lb" || x === "each"); if (u.length) out.units = [...new Set(u)]; }
  out.unit = it.unit === "each" ? "each" : "lb";
  if (Array.isArray(it.countName)) { const c = strList(it.countName, 2, 30); if (c.length === 2) out.countName = c; }
  const avg = num(it.avgWeight); if (avg) out.avgWeight = avg;
  out.min = num(it.min) || (out.unit === "lb" ? 1 : 1);
  out.step = num(it.step) || 1;
  if (Array.isArray(it.days)) { const d = it.days.filter((x) => DAYS.includes(x)); if (d.length && d.length < 7) out.days = [...new Set(d)]; }
  const choices = strList(it.choices, 6, 40);
  out.choices = choices;
  out.combos = (Array.isArray(it.combos) ? it.combos : []).slice(0, 12).map((block) => {
    const b = {};
    choices.forEach((q) => { if (block && Array.isArray(block[q])) b[q] = strList(block[q], 40, 80); });
    return b;
  }).filter((b) => choices.every((q) => b[q] && b[q].length));
  if (choices.length && !out.combos.length) throw new Error(name + ": needs at least one option for " + choices.join(", "));
  if (!choices.length) { delete out.choices; delete out.combos; }   // e.g. a frozen whole turkey: nothing to choose
  if (Array.isArray(it.packing)) out.packing = strList(it.packing, 12, 60);
  if (it.packingSkip && typeof it.packingSkip === "object") {
    const ps = {};
    Object.keys(it.packingSkip).slice(0, 4).forEach((k) => { const key = str(k, 40), v = str(it.packingSkip[k], 80); if (key && v) ps[key] = v; });
    if (Object.keys(ps).length) out.packingSkip = ps;
  }
  if (dateOk(it.until)) out.until = it.until;
  if (it.hidden === true) out.hidden = true;
  return out;
}

function cleanCategories(cats) {
  if (!Array.isArray(cats) || !cats.length || cats.length > 30) throw new Error("bad categories");
  const ids = new Set();
  const out = cats.map((c) => {
    if (!c || !idOk(c.id) || ids.has(c.id)) throw new Error("bad category id");
    ids.add(c.id);
    const name = str(c.name, 60);
    if (!name) throw new Error("category without a name");
    const cat = { id: c.id, name };
    const note = str(c.note, 300); if (note) cat.note = note;
    if (dateOk(c.until)) cat.until = c.until;
    if (!Array.isArray(c.items) || c.items.length > 80) throw new Error(name + ": bad items");
    cat.items = c.items.map(cleanItem);
    return cat;
  });
  const itemIds = new Set();
  out.forEach((c) => c.items.forEach((it) => { if (itemIds.has(it.id)) throw new Error("two items share the id " + it.id); itemIds.add(it.id); }));
  if (JSON.stringify(out).length > 250000) throw new Error("menu too large");
  return out;
}

function setStamp(text, stamp) {
  const line = '  menuStamp: "' + stamp + '",   // set by the staff page Menu tab each time it publishes\n';
  if (/\n  menuStamp: "[^"]*",[^\n]*\n/.test(text)) return text.replace(/\n  menuStamp: "[^"]*",[^\n]*\n/, "\n" + line);
  return text.replace("\n  categories: ", "\n" + line + "\n  categories: ");
}

// Replace the categories list (and the publish stamp) inside meat-menu.js
function rewriteMenu(source, categories, stamp) {
  const start = source.indexOf("\n  categories: [");
  const end = source.indexOf("\n  ]\n};", start);
  if (start < 0 || end < 0) throw new Error("menu file layout not recognised");
  const body = JSON.stringify(categories, null, 2).split("\n").map((l, i) => (i ? "  " + l : l)).join("\n");
  const out = source.slice(0, start) + "\n  categories: " + body + "\n};" + source.slice(end + "\n  ]\n};".length);
  return setStamp(out, stamp);
}

/* ---------- GitHub ---------- */
function gh(env) {
  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const headers = { Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json", "User-Agent": "alaminmarket-menu", "X-GitHub-Api-Version": "2022-11-28" };
  const call = async (method, path, body) => {
    const r = await fetch("https://api.github.com/repos/" + repo + path, { method, headers: body ? { ...headers, "Content-Type": "application/json" } : headers, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  };
  return {
    file: async (ref) => {
      const r = await call("GET", "/contents/" + FILE + "?ref=" + encodeURIComponent(ref || "main"));
      if (r.status !== 200 || !r.data.content) throw new Error("github_read_" + r.status);
      return { sha: r.data.sha, text: fromB64(r.data.content) };
    },
    put: async (text, sha, message) => {
      const r = await call("PUT", "/contents/" + FILE, { message, content: toB64(text), sha, branch: "main" });
      if (r.status === 409) return { conflict: true };
      if (r.status !== 200 && r.status !== 201) throw new Error("github_write_" + r.status);
      return { sha: r.data.content && r.data.content.sha, commit: r.data.commit && r.data.commit.sha };
    },
    history: async () => {
      const r = await call("GET", "/commits?path=" + FILE + "&sha=main&per_page=10");
      if (r.status !== 200 || !Array.isArray(r.data)) throw new Error("github_read_" + r.status);
      return r.data.map((c) => ({ sha: c.sha, date: c.commit && c.commit.author && c.commit.author.date, message: String(c.commit && c.commit.message || "").split("\n")[0].slice(0, 120) }));
    }
  };
}

async function passcodeOk(env, passcode) {
  if (typeof passcode !== "string" || passcode.length < 4 || passcode.length > 100) return "wrong_passcode";
  try {
    const r = await fetch(env.ORDER_LOG_URL || DEFAULT_ORDER_LOG_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
      body: JSON.stringify({ admin: 1, passcode, action: "menuAuth" })
    });
    const d = await r.json();
    if (d && d.ok) return "";
    return (d && d.error) || "wrong_passcode";
  } catch (e) {
    return "unreachable";
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.GITHUB_TOKEN) return json({ ok: false, error: "not_set" }, 503);
  const raw = await request.text();
  if (raw.length > 400000) return json({ ok: false, error: "too_large" }, 413);
  let d;
  try { d = JSON.parse(raw); } catch (e) { return json({ ok: false, error: "bad_request" }, 400); }

  const auth = await passcodeOk(env, d.passcode);
  if (auth) return json({ ok: false, error: auth }, auth === "unreachable" ? 502 : 403);

  const api = gh(env);
  try {
    if (d.action === "load" || d.action === "history") {
      const [file, items] = await Promise.all([api.file(), api.history()]);
      return json({ ok: true, sha: file.sha, text: file.text, items });
    }

    const stamp = new Date().toISOString();
    if (d.action === "save") {
      let categories;
      try { categories = cleanCategories(d.categories); } catch (e) { return json({ ok: false, error: "invalid", detail: String(e.message || e).slice(0, 160) }, 400); }
      const file = await api.file();
      if (d.baseSha && d.baseSha !== file.sha) return json({ ok: false, error: "changed" }, 409);
      const text = rewriteMenu(file.text, categories, stamp);
      const summary = str(d.summary, 90) || "menu changes";
      const res = await api.put(text, file.sha, "Menu (staff page): " + summary);
      if (res.conflict) return json({ ok: false, error: "changed" }, 409);
      return json({ ok: true, sha: res.sha, stamp });
    }

    if (d.action === "restore") {
      if (!/^[a-f0-9]{40}$/.test(String(d.commit || ""))) return json({ ok: false, error: "bad_request" }, 400);
      const [old, current] = await Promise.all([api.file(d.commit), api.file()]);
      // After the first publish the categories list is plain JSON: restore just that part.
      // An older hand-written version is restored as the whole file.
      let text;
      const start = old.text.indexOf("\n  categories: [");
      const end = old.text.indexOf("\n  ]\n};", start);
      try {
        if (start < 0 || end < 0) throw new Error("layout");
        text = rewriteMenu(current.text, cleanCategories(JSON.parse(old.text.slice(start + "\n  categories: ".length, end + "\n  ]".length))), stamp);
      } catch (e) {
        text = setStamp(old.text, stamp);
      }
      const res = await api.put(text, current.sha, "Menu (staff page): restored the version from " + String(d.commit).slice(0, 7));
      if (res.conflict) return json({ ok: false, error: "changed" }, 409);
      return json({ ok: true, sha: res.sha, stamp });
    }

    return json({ ok: false, error: "bad_action" }, 400);
  } catch (e) {
    const m = String(e.message || e);
    return json({ ok: false, error: /github_(read|write)_(401|403|404)/.test(m) ? "github_access" : "server", detail: m.slice(0, 120) }, 502);
  }
}

export const _test = { cleanCategories, rewriteMenu, setStamp, toB64, fromB64 };
