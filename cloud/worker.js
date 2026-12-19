// Cloud save server: a Cloudflare Worker with a D1 binding named DB. Setup: README.md in this folder.
const MAX = 200_000; // characters in one request
const KEEP = 365 * 864e5; // a save not written for this long is removed
const CODE = /^[0-9A-HJKMNP-TV-Z]{20}$/;
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };

const reply = (status, body = {}) => Response.json(body, { status, headers: HEADERS });
const isNum = (n) => Number.isSafeInteger(n) && n >= 0;

// Only the hash is stored, so a leaked table opens nobody's save.
async function hash(code) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function read(db, id) {
  const row = await db.prepare('SELECT rev, v, data, at FROM saves WHERE id = ?').bind(id).first();
  return row && { ...row, data: JSON.parse(row.data) };
}

async function put(db, id, { base, v, data }) {
  if (!isNum(base) || !isNum(v) || !data || typeof data !== 'object' || Array.isArray(data)) return reply(400);
  const at = Date.now(), text = JSON.stringify(data);
  if (!base) await db.prepare('DELETE FROM saves WHERE at < ?').bind(at - KEEP).run();
  // Both writes are conditional, so two devices at once cannot overwrite each other.
  const done = base
    ? await db.prepare('UPDATE saves SET rev = rev + 1, v = ?, data = ?, at = ? WHERE id = ? AND rev = ? AND v <= ?').bind(v, text, at, id, base, v).run()
    : await db.prepare('INSERT INTO saves (id, rev, v, data, at) VALUES (?, 1, ?, ?, ?) ON CONFLICT (id) DO NOTHING').bind(id, v, text, at).run();
  if (done.meta.changes) return reply(200, { rev: base + 1, at });
  const now = await read(db, id);
  return now ? reply(409, now) : reply(404);
}

export default {
  async fetch(req, env) {
    if (req.method !== 'POST') return reply(405);
    if (+req.headers.get('Content-Length') > MAX) return reply(413);
    const text = await req.text();
    if (text.length > MAX) return reply(413);
    let b;
    try { b = JSON.parse(text); } catch { return reply(400); }
    if (typeof b?.code !== 'string' || !CODE.test(b.code)) return reply(400);
    try {
      const id = await hash(b.code);
      if (b.op === 'put') return await put(env.DB, id, b);
      if (b.op === 'get') {
        const row = await read(env.DB, id);
        return row ? reply(200, row) : reply(404);
      }
      if (b.op === 'del') {
        await env.DB.prepare('DELETE FROM saves WHERE id = ?').bind(id).run();
        return reply(200);
      }
      return reply(400);
    } catch { return reply(500); }
  },
};
