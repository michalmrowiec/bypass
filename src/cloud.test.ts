import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS, pasted into the Cloudflare dashboard as it is
import worker from '../cloud/worker.js';
import schema from '../cloud/schema.sql?raw';
import { cleanCode, connect, deleteCloud, dirty, disconnect, keepCloud, keepLocal, link, SAVE_V, showCode, sync, turnOn, type Data } from './cloud';
import { hashStr } from './generator';
import { COMPANIES, DAEMONS, ICE, ITEMS, PAYLOADS } from './roguelike';
import { BLOCKS } from './service';
import { backupData, exportBackup, restoreBackup } from './storage';

// The D1 calls the worker uses, over a real SQLite.
const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
let sql: any;
const DB = {
  prepare: (q: string) => ({
    bind: (...a: unknown[]) => ({
      first: async () => { const r = sql.prepare(q).get(...a); return r ? { ...r } : null; },
      run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } }),
    }),
  }),
};

let quota = Infinity;
function device(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => void m.delete(k),
    setItem: (k: string, v: string) => { if (k.startsWith('bypass:') && v.length > quota) throw new Error('quota'); m.set(k, v); },
    clear: () => m.clear(),
  };
}
let pc: Storage, phone: Storage;
const on = (d: Storage) => { globalThis.localStorage = d; };
const put = (d: Data) => { for (const [k, v] of Object.entries(d)) localStorage.setItem(k, v); };

const server = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init), { DB }) as Promise<Response>;
const ask = async (body: unknown) => {
  const r = await server('http://cloud.test', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

const A = { 'bypass:breached': '["kestrel"]', 'bypass:run': '{"v":2,"log":[]}' };
const B = { 'bypass:breached': '["kestrel","argus"]' };

beforeEach(() => {
  sql = new DatabaseSync(':memory:');
  sql.exec(schema);
  vi.stubEnv('VITE_CLOUD', 'http://cloud.test');
  vi.stubGlobal('fetch', vi.fn(server));
  quota = Infinity;
  pc = device();
  phone = device();
  on(pc);
});

// PC uploads A, the phone connects and gets it.
async function pair(): Promise<string> {
  put(A);
  await turnOn();
  const code = link()!.code;
  on(phone);
  await connect(code);
  return code;
}

describe('server', () => {
  const code = 'ABCDEFGHJKMNPQRSTVWX', base = { op: 'put', code, v: 1, data: A };

  it('creates, reads, updates and deletes', async () => {
    expect((await ask({ op: 'get', code })).status).toBe(404);
    expect((await ask({ ...base, base: 0 })).body.rev).toBe(1);
    expect((await ask({ ...base, base: 1, data: B })).body.rev).toBe(2);
    expect((await ask({ op: 'get', code })).body).toMatchObject({ rev: 2, v: 1, data: B });
    expect((await ask({ op: 'del', code })).status).toBe(200);
    expect((await ask({ ...base, base: 2 })).status).toBe(404);
  });

  it('refuses a stale revision, a second create and an older game version', async () => {
    await ask({ ...base, base: 0, v: 5 });
    for (const bad of [{ base: 0, v: 5 }, { base: 9, v: 5 }, { base: 1, v: 4 }]) {
      const r = await ask({ ...base, ...bad, data: B });
      expect([r.status, r.body.rev, r.body.data]).toEqual([409, 1, A]);
    }
  });

  it('rejects malformed requests', async () => {
    for (const bad of ['x', 'null', { op: 'get' }, { op: 'get', code: 'short' }, { op: 'nope', code }, { ...base, base: -1 }, { ...base, base: 0, data: [] }])
      expect((await ask(bad)).status).toBe(400);
    expect((await ask({ ...base, base: 0, data: { 'bypass:x': 'x'.repeat(200_000) } })).status).toBe(413);
    expect((await server('http://cloud.test')).status).toBe(405);
  });

  it('never stores the code and drops saves a year old', async () => {
    await ask({ ...base, base: 0 });
    expect(JSON.stringify(sql.prepare('SELECT * FROM saves').all())).not.toContain(code);
    sql.exec('UPDATE saves SET at = at - 366 * 86400000');
    await ask({ ...base, base: 0, code: '00000000000000000000' });
    expect((await ask({ op: 'get', code })).status).toBe(404);
  });
});

describe('sync', () => {
  it('moves progress and the run both ways', async () => {
    await pair();
    expect(backupData()).toEqual(A);
    localStorage.setItem('bypass:run', '{"v":2,"log":[{"r":0,"c":1}]}');
    expect(dirty()).toBe(true);
    expect(await sync(false)).toEqual({ s: 'ok' });
    expect(dirty()).toBe(false);
    on(pc);
    expect(await sync(true)).toEqual({ s: 'reload' });
    expect(localStorage.getItem('bypass:run')).toContain('"c":1');
    localStorage.removeItem('bypass:run'); // the run ended here
    await sync(false);
    on(phone);
    expect(await sync(true)).toEqual({ s: 'reload' });
    expect(localStorage.getItem('bypass:run')).toBeNull();
  });

  it('sends nothing without a code or a change', async () => {
    expect(await sync(true)).toEqual({ s: 'off' });
    expect(fetch).not.toHaveBeenCalled();
    await pair();
    vi.mocked(fetch).mockClear();
    expect(await sync(false)).toEqual({ s: 'ok' });
    expect(fetch).not.toHaveBeenCalled();
    expect(await sync(true)).toEqual({ s: 'ok' });
  });

  // Both devices changed; returns the phone's answer.
  async function clash() {
    const code = await pair();
    put(B);
    await sync(false);
    on(pc);
    localStorage.setItem('bypass:wins', '{"kestrel":3}');
    return { code, r: await sync(true) };
  }

  it('asks when both sides changed and keeps the chosen one', async () => {
    const { code, r } = await clash();
    if (r.s !== 'choose') throw new Error(r.s);
    expect(r.remote.data).toEqual({ ...A, ...B });
    expect(backupData()).toEqual({ ...A, 'bypass:wins': '{"kestrel":3}' });
    expect(await sync(false)).toMatchObject({ s: 'choose' });
    expect(await keepLocal(code, r.remote)).toEqual({ s: 'ok' });
    on(phone);
    await sync(true);
    expect(backupData()).toEqual({ ...A, 'bypass:wins': '{"kestrel":3}' });
  });

  it('can take the cloud save instead', async () => {
    const { code, r } = await clash();
    if (r.s !== 'choose') throw new Error(r.s);
    expect(await keepCloud(code, r.remote)).toEqual({ s: 'reload' });
    expect(backupData()).toEqual({ ...A, ...B });
    expect(await sync(true)).toEqual({ s: 'ok' });
  });

  it('asks before connecting a device with its own progress', async () => {
    put(A);
    await turnOn();
    const code = link()!.code;
    on(phone);
    put(B);
    expect(await connect(code)).toMatchObject({ s: 'choose' });
    expect(link()).toBeNull();
    expect(backupData()).toEqual(B);
  });

  it('an unknown code changes nothing', async () => {
    put(A);
    expect(await connect('00000000000000000000')).toEqual({ s: 'gone' });
    expect([link(), backupData()]).toEqual([null, A]);
  });

  it('a lost reply is not a conflict', async () => {
    await pair();
    put(B);
    vi.mocked(fetch).mockImplementationOnce(async (u, i) => { await server(u as string, i); throw new Error('lost'); });
    expect(await sync(false)).toEqual({ s: 'offline' });
    expect(await sync(false)).toEqual({ s: 'ok' });
    expect(link()!.rev).toBe(2);
  });

  it('a move made during the download is kept', async () => {
    await pair();
    put(B);
    await sync(false);
    on(pc);
    vi.mocked(fetch).mockImplementationOnce(async (u, i) => { const r = await server(u as string, i); pc.setItem('bypass:run', '{"new":1}'); return r; });
    expect(await sync(true)).toMatchObject({ s: 'choose' });
    expect(pc.getItem('bypass:run')).toBe('{"new":1}');
  });

  it('offline or a broken reply leaves the save alone', async () => {
    await pair();
    put(B);
    const mine = backupData();
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
    expect(await sync(true)).toEqual({ s: 'offline' });
    for (const data of [{ 'bypass:x': '{broken' }, { 'other:x': '1' }, null]) {
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ rev: 7, v: 1, at: 1, data }));
      expect(await sync(true)).toEqual({ s: 'offline' });
    }
    expect(backupData()).toEqual(mine);
  });

  it('a save from a newer game is neither loaded nor overwritten', async () => {
    const code = await pair();
    await ask({ op: 'put', code, base: 1, v: SAVE_V + 1, data: B });
    expect(await sync(true)).toEqual({ s: 'old' });
    expect(backupData()).toEqual(A);
    localStorage.setItem('bypass:wins', '{}');
    expect(await sync(false)).toEqual({ s: 'old' });
    expect((await ask({ op: 'get', code })).body.data).toEqual(B);
  });

  it('a delete elsewhere disconnects and keeps the local save', async () => {
    await pair();
    expect(await deleteCloud()).toBe(true);
    expect([link(), backupData()]).toEqual([null, A]);
    on(pc);
    expect(await sync(true)).toEqual({ s: 'gone' });
    expect([link(), backupData()]).toEqual([null, A]);
  });

  it('a save that does not fit puts the old one back', async () => {
    await pair();
    put({ 'bypass:breached': '["a"]', 'bypass:wins': '{"kestrel":12345678901234567890}' });
    await sync(false);
    on(pc);
    quota = 30;
    expect(await sync(true)).toEqual({ s: 'offline' });
    expect(backupData()).toEqual(A);
    expect(restoreBackup({ 'bypass:breached': '[]', 'bypass:z': 'x'.repeat(31) })).toBe(false);
    expect(backupData()).toEqual(A);
  });
});

describe('code', () => {
  it('is typed loosely and never exported', async () => {
    put(A);
    await turnOn();
    const { code } = link()!;
    expect(cleanCode(showCode(code).toLowerCase() + ' ')).toBe(code);
    expect(cleanCode('OIL0 ' + 'A'.repeat(16))).toBe('0110' + 'A'.repeat(16));
    expect([cleanCode('abc'), cleanCode('U'.repeat(20))]).toEqual([null, null]);
    expect(exportBackup()).not.toContain(code);
    disconnect();
    expect(link()).toBeNull();
  });
});

// Changed? An older build cannot read these ids: bump SAVE_V and update the hash here.
it('content ids match SAVE_V', () => {
  const ids = [COMPANIES.map((c) => [c.id, c.entries.map((e) => e.id)]), ...[ICE, DAEMONS, ITEMS, PAYLOADS, BLOCKS].map((o) => Object.keys(o))];
  expect([SAVE_V, hashStr(JSON.stringify(ids))]).toEqual([1, 1667267393]);
});
