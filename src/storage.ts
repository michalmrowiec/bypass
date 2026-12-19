// localStorage can throw (private mode, blocked storage); the game must still run.
export function load<T>(k: string): T | null {
  try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; }
}
export function save(k: string, v: unknown): void {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ }
}

// First clear time per matrix/sprint id, so replays can't improve a shared score.
const PLAYED = 'bypass:played';
const PLAYED_MAX = 500;
export const firstResult = (id: string): number | undefined => load<Record<string, number>>(PLAYED)?.[id];
// Saves the time if this id has none yet; returns whether it did. Oldest ids are dropped past PLAYED_MAX.
export function recordFirst(id: string, time: number): boolean {
  const all = load<Record<string, number>>(PLAYED) ?? {};
  if (id in all) return false;
  all[id] = time;
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - PLAYED_MAX))) delete all[old];
  save(PLAYED, all);
  return true;
}

// Run mode: ids of the companies breached so far; each one opens the next. Rootkit keeps its own list.
const BREACHED = 'bypass:breached';
const breachKey = (mode?: string) => (mode ? BREACHED + ':' + mode : BREACHED);
export const breached = (mode?: string): string[] => load<string[]>(breachKey(mode)) ?? [];
export const setBreached = (ids: string[], mode?: string) => save(breachKey(mode), ids);
// Adds a breached company; returns whether it is new.
export function recordBreach(id: string, mode?: string): boolean {
  const all = breached(mode);
  if (all.includes(id)) return false;
  setBreached([...all, id], mode);
  return true;
}

// Run mode: counted wins per company (only wins on the newest open entry count); each opens the next entry. A breach from before wins counts as one.
const WINS = 'bypass:wins';
export const wins = (id: string): number => load<Record<string, number>>(WINS)?.[id] ?? (breached().includes(id) ? 1 : 0);
export const setWins = (all: Record<string, number>) => save(WINS, all);
export function recordWin(id: string): number {
  const n = wins(id) + 1;
  setWins({ ...load<Record<string, number>>(WINS), [id]: n });
  recordBreach(id);
  return n;
}

// Run mode: best finished run per company, by data banked; a tie goes to the faster run.
export interface BestRun { data: number; ms: number; won: boolean }
const BEST = 'bypass:best';
export const bestRun = (id: string): BestRun | undefined => load<Record<string, BestRun>>(BEST)?.[id];
export function recordBest(id: string, r: BestRun): boolean {
  const all = load<Record<string, BestRun>>(BEST) ?? {}, b = all[id];
  if (b && (b.data > r.data || (b.data === r.data && b.ms <= r.ms))) return false;
  all[id] = r;
  save(BEST, all);
  return true;
}

// Daily puzzles are keyed by UTC date so everyone worldwide gets the same one.
export const utcDate = (d = new Date()) => d.toISOString().slice(0, 10);

const EPOCH = Date.UTC(2026, 10, 1);
export const dayNumber = (d = new Date()) =>
  Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - EPOCH) / 864e5) + 1;

// Run mode: the run in progress, so a reload or a later visit can resume it.
const RUN = 'bypass:run';
export const loadRun = <T>() => load<T>(RUN);
export const saveRun = (v: unknown) => save(RUN, v);
export function dropRun(): void {
  try { localStorage.removeItem(RUN); } catch { /* ignore */ }
}

// Backup file: every bypass:* key as stored, so clearing site data doesn't wipe progress.
const PREFIX = 'bypass:';
const ownKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(PREFIX));
export function backupData(): Record<string, string> {
  const data: Record<string, string> = {};
  try { for (const k of ownKeys()) data[k] = localStorage.getItem(k)!; } catch { /* ignore */ }
  return data;
}
export const backupText = (data: Record<string, string>) => JSON.stringify({ game: 'bypass', v: 1, data });
export const exportBackup = () => backupText(backupData());
export function downloadBackup(text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = 'bypass-backup-' + utcDate() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// A user-picked file: only well-formed bypass:* JSON entries pass, anything else rejects the whole file.
export function parseBackup(text: string): Record<string, string> | null {
  try {
    const b = JSON.parse(text);
    if (b?.game !== 'bypass' || !b.data || typeof b.data !== 'object' || Array.isArray(b.data)) return null;
    for (const [k, v] of Object.entries(b.data)) {
      if (!k.startsWith(PREFIX) || typeof v !== 'string') return null;
      JSON.parse(v);
    }
    return b.data;
  } catch { return null; }
}
// All or nothing: a failed write (full storage) puts the old save back.
export function restoreBackup(data: Record<string, string>): boolean {
  const old = backupData();
  try {
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
    for (const k of ownKeys()) if (!(k in data)) localStorage.removeItem(k);
    return true;
  } catch {
    try {
      for (const k of ownKeys()) localStorage.removeItem(k); // frees the space the old save needs
      for (const [k, v] of Object.entries(old)) localStorage.setItem(k, v);
    } catch { /* ignore */ }
    return false;
  }
}
