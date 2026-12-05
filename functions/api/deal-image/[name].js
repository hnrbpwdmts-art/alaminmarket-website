/* Cloudflare Pages Function: GET /api/deal-image/<id>.jpg
   Serves a deal photo so Twilio can attach it to MMS deal texts.
   The photo itself is kept in the order sheet ("Deal images" tab); this asks
   the sheet for it with CALL_SECRET and caches the result. */

const DEFAULT_ORDER_LOG_URL =
  "https://script.google.com/macros/s/AKfycby6T80ltjKTV6QB8qJdACKgMUqqd8JmxJ3Dn1SM1lIZ0UjAnUIwPqDmZDysoaJ-v14r/exec";

export async function onRequestGet({ request, env, params, waitUntil }) {
  const m = /^([a-f0-9]{16})\.jpg$/.exec(String(params.name || ""));
  if (!m) return new Response("Not found", { status: 404 });
  if (!env.CALL_SECRET) return new Response("Not available", { status: 503 });

  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(new URL(request.url).origin + "/api/deal-image/" + m[1] + ".jpg");
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }

  let data = "";
  try {
    const r = await fetch(env.ORDER_LOG_URL || DEFAULT_ORDER_LOG_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ dealImageGet: 1, id: m[1], secret: env.CALL_SECRET }),
      redirect: "follow"
    });
    const out = await r.json();
    if (!out || !out.ok || typeof out.data !== "string") return new Response("Not found", { status: 404 });
    data = out.data;
  } catch (e) {
    return new Response("Not available", { status: 502 });
  }

  let bytes;
  try {
    const bin = atob(data);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch (e) {
    return new Response("Not found", { status: 404 });
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return new Response("Not found", { status: 404 });

  const res = new Response(bytes, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" }
  });
  if (cache) waitUntil(cache.put(key, res.clone()));
  return res;
}
