// Cloud save: the whole backup under one code. The server's revision and the last synced copy tell which side changed.
import { backupData, backupText, load, parseBackup, restoreBackup, save } from './storage';

// Bump when a save can hold something an older build does not know (new content id, RunState field or RUN_V):
// sites are updated separately, and an older build must not load or overwrite such a save.
export const SAVE_V = 3;

export type Data = Record<string, string>;
export interface Remote { rev: number; v: number; data: Data; at: number }
export interface Link { code: string; rev: number; synced: string; at?: number } // rev 0 = not uploaded yet
export type Result = { s: 'off' | 'ok' | 'offline' | 'old' | 'gone' | 'reload' } | { s: 'choose'; code: string; remote: Remote };

const LINK = 'bypass-cloud'; // outside bypass:*, so the code never gets into a backup file
export const link = () => load<Link>(LINK);
export function disconnect(): void {
  try { localStorage.removeItem(LINK); } catch { /* ignore */ }
}

const print = (d: Data) => JSON.stringify(Object.entries(d).sort(([a], [b]) => (a < b ? -1 : 1)));
const local = () => print(backupData());

// Crockford base32: no I, L, O, U to misread.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(20))].map((b) => ABC[b % 32]).join('');
export const showCode = (code: string) => code.match(/.{4}/g)!.join('-');
export function cleanCode(s: string): string | null {
  const c = s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === 20 && [...c].every((x) => ABC.includes(x)) ? c : null;
}

// text/plain keeps it a simple request: no CORS preflight, and it can outlive a closing tab.
async function call(body: object): Promise<{ status: number; body: Remote }> {
  const text = JSON.stringify(body);
  const r = await fetch(import.meta.env.VITE_CLOUD, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text,
    keepalive: text.length < 60_000, signal: AbortSignal.timeout(10_000), // browsers cap keepalive bodies at 64 KB
  });
  if (![200, 404, 409].includes(r.status)) throw new Error('cloud ' + r.status);
  return { status: r.status, body: await r.json() };
}

// One call at a time, so a push on hiding the tab and a pull on return cannot cross.
let queue: Promise<unknown> = Promise.resolve();
function run(f: () => Promise<Result>): Promise<Result> {
  const p = queue.then(f).catch((): Result => ({ s: 'offline' }));
  queue = p;
  return p;
}

async function push(code: string, base: number): Promise<Result> {
  const data = backupData();
  const r = await call({ op: 'put', code, base, v: SAVE_V, data });
  if (r.status !== 200) return settle(code, r);
  if (link()?.code === code) save(LINK, { code, rev: r.body.rev, synced: print(data), at: r.body.at });
  return { s: 'ok' };
}

function adopt(code: string, remote: Remote): Result {
  if (!restoreBackup(remote.data)) return { s: 'offline' };
  save(LINK, { code, rev: remote.rev, synced: local(), at: remote.at });
  return { s: 'reload' };
}

// The cloud holds something other than what this device synced last.
function settle(code: string, r: { status: number; body: Remote }): Result {
  if (r.status === 404) {
    if (link()?.code === code) disconnect();
    return { s: 'gone' };
  }
  const remote = r.body, l = link(), now = local();
  if (remote.v > SAVE_V) return { s: 'old' };
  if (!Number.isSafeInteger(remote.rev) || !parseBackup(backupText(remote.data))) return { s: 'offline' };
  if (print(remote.data) === now) {
    save(LINK, { code, rev: remote.rev, synced: now, at: remote.at });
    return { s: 'ok' };
  }
  const clean = l?.code === code ? now === l.synced : now === '[]';
  return clean ? adopt(code, remote) : { s: 'choose', code, remote };
}

// Something here is not in the cloud yet.
export const dirty = () => { const l = link(); return !!l && local() !== l.synced; };

// pull: also ask the cloud when nothing changed here.
export const sync = (pull: boolean) => run(async () => {
  const l = link();
  if (!l) return { s: 'off' };
  if (pull && l.rev) {
    const r = await call({ op: 'get', code: l.code });
    if (link()?.code !== l.code) return { s: 'off' };
    if (r.status === 404 || r.body.rev !== l.rev) return settle(l.code, r);
  }
  return local() === l.synced ? { s: 'ok' } : push(l.code, l.rev);
});

// The code is stored first: a lost reply is then retried under the same code.
export const turnOn = () => run(async () => {
  const code = newCode();
  save(LINK, { code, rev: 0, synced: '' });
  return link()?.code === code ? push(code, 0) : { s: 'offline' };
});

export const connect = (code: string) => run(async () => settle(code, await call({ op: 'get', code })));

export const keepLocal = (code: string, remote: Remote) => run(async () => {
  save(LINK, { code, rev: remote.rev, synced: '', at: remote.at });
  return push(code, remote.rev);
});
export const keepCloud = (code: string, remote: Remote) => run(async () => adopt(code, remote));

export async function deleteCloud(): Promise<boolean> {
  const l = link();
  if (!l) return true;
  const r = await run(async () => { await call({ op: 'del', code: l.code }); disconnect(); return { s: 'off' }; });
  return r.s === 'off';
}
