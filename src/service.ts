// Rootkit mode's service: programs built from blocks that run during a matrix. Pure rules, no DOM; the editor is serviceEditor.ts.
import { WILD } from './game';

export type Ev = 'start' | 'pick' | 'upload' | 'all' | 'stuck' | 'dc' | 'end';
export type Cat = 'hook' | 'cond' | 'act' | 'mod' | 'rule' | 'reg';
export type BlockType = 'on_start' | 'on_pick' | 'on_up' | 'on_all' | 'on_stuck' | 'on_dc' | 'on_end' | 'if_code' | 'if_len' | 'if_up' | 'if_empty' | 'if_last'
  | 'data' | 'boost' | 'cash' | 'amp' | 'goon' | 'add' | 'move' | 'use' | 'usedata';
// n: a counter's number (R1, R2…).
export interface Block { id: string; t: BlockType; p: Record<string, string>; n?: number }
export interface Stack { id: string; x: number; y: number; b: Block[] }
export interface Service { stacks: Stack[]; links: [from: string, to: string][] } // a wire runs from a counter to the block that reads it
// What an event shows the service: the code just picked, the move's length, empty buffer slots, uploaded targets, the room's last matrix.
export interface SvcCtx { code?: string; len: number; empty: number; up: number; last?: boolean }
// What outlives a matrix, until the room ends: the safes, and whether +$1 was paid in this room.
export interface Kept { vals: Record<string, number>; cashed?: boolean }
// One matrix: counters, firings per block, what it earned, whether it stays open, and the console lines.
export interface SvcState extends Kept { fired: Record<string, number>; data: number; boost: number; cash: number; open: boolean; lines: { text: string; dim?: boolean }[] }

const SERVER_POINTS = 50; // a full server's CPU in block points
// Firings of one effect per matrix. Counters always add, so a counter never lags behind the picks it counts.
export const limitOf = (t: BlockType) => (BLOCKS[t].once ? 1 : BLOCKS[t].write ? Infinity : 5);
export type Opt = { k: string; o: string[] | 'codes' }; // a choice inside the block; 'codes': the company's codes
export interface BlockDef {
  v?: 2 | 3; // the Server blade version that unlocks it; none: there from the start
  c: Cat; cost: number; parts: (string | Opt)[]; help: string;
  ev?: Ev; needs?: Ev[]; // a hook's event; the only events the block works under
  uniq?: true; once?: true; dbl?: true; // one per service; one firing per matrix; "double" works on it
  read?: true; write?: 'matrix' | 'room'; // an input for a wire; a counter, with its lifetime
  say: (p: Record<string, string>, m: number, src: string, me: string) => string; // src, me: the wired and the own counter's name
}
const LEN = ['1 cell (next to the last)', '2 cells', '3+ cells'], UP = ['0 or 1 targets', '2+ targets', 'no target'];
const round = (x: number) => +x.toFixed(2);

export const BLOCKS: Record<BlockType, BlockDef> = {
  on_start: { c: 'hook', cost: 1, ev: 'start', parts: ['when a matrix starts'], say: () => 'a matrix starts', help: 'Runs once, before your first pick in every matrix.' },
  on_pick: { c: 'hook', cost: 1, ev: 'pick', parts: ['when you pick a cell'], say: () => 'you pick a cell', help: 'Runs after every pick. Data and boost stop after 5 times, so a condition (which code, how far you moved) lets you choose the moments.' },
  on_up: { c: 'hook', cost: 1, ev: 'upload', parts: ['when a target uploads'], say: () => 'a target uploads', help: 'Runs each time a target is completed in the buffer.' },
  on_all: { c: 'hook', cost: 1, ev: 'all', parts: ['when every target is in'], say: () => 'every target is in', help: 'Runs when the last target of the matrix uploads.' },
  on_stuck: { c: 'hook', cost: 1, ev: 'stuck', parts: ['when no target is left in reach'], say: () => 'no target is left in reach', help: 'Runs once, when no target you still miss can be uploaded any more. The matrix then ends, unless “keep picking” stands under this hook.' },
  on_dc: { c: 'hook', cost: 1, ev: 'dc', parts: ['when you press Disconnect'], say: () => 'you press Disconnect', help: 'Runs when you press Disconnect, before the matrix ends.' },
  on_end: { c: 'hook', cost: 1, ev: 'end', parts: ['when a matrix ends'], say: () => 'a matrix ends', help: 'Runs once, right before the matrix is scored, however it ended.' },

  if_code: { c: 'cond', cost: 1, parts: ['if the code was', { k: 'a', o: 'codes' }], say: (p) => 'the code was ' + p.a, help: 'Goes on only if the last code you picked was this one. ** counts as every code.' },
  if_len: { c: 'cond', cost: 1, parts: ['if you moved', { k: 'n', o: LEN }], say: (p) => 'you moved ' + p.n, help: 'Checks how far your last pick was from the one before it. “1 cell” means you took the cell right next to it. The first pick is not a move.' },
  if_up: { c: 'cond', cost: 1, parts: ['if you uploaded', { k: 'n', o: UP }], say: (p) => 'you uploaded ' + p.n, help: 'Checks how many targets are uploaded in this matrix so far.' },
  if_empty: { c: 'cond', cost: 1, parts: ['if buffer has', { k: 'n', o: ['1', '2', '3', '4'] }, '+ empty slots'], say: (p) => 'the buffer has ' + p.n + '+ empty slots', help: 'Checks how many buffer slots are still empty.' },
  if_last: { v: 2, c: 'cond', cost: 1, parts: ['if this is the last matrix of the room'], say: () => 'this is the last matrix of the room', help: 'Goes on only in the last matrix of a room. Good for paying out a counter you kept for the whole room. If you exit the room early, its last matrix never comes.' },

  data: { c: 'act', cost: 4, uniq: true, dbl: true, parts: ['+5 data'], say: (_p, m) => '+' + 5 * m + ' data', help: 'Adds 5 data to this matrix, before boosts and multipliers.' },
  boost: { c: 'act', cost: 5, uniq: true, dbl: true, parts: ['+0.1 boost'], say: (_p, m) => '+' + round(0.1 * m) + ' boost', help: 'Adds 0.1 to the boost of this matrix.' },

  cash: { c: 'act', cost: 8, uniq: true, parts: ['+$1'], say: () => '+$1 (once per room)', help: 'Adds $1 to your credits, once per room: the first time it runs in a room. Pays even without an upload.' },

  amp: { c: 'mod', cost: 5, uniq: true, parts: ['double the next block'], say: () => '', help: 'The next block under it gives twice as much: +5 data becomes +10, “add 1” becomes “add 2”. Works on data, boost and counter blocks.' },

  goon: { v: 3, c: 'rule', cost: 8, uniq: true, once: true, needs: ['all', 'stuck'], parts: ["matrix won't end: keep picking"], say: () => 'the matrix does not end, keep picking until the buffer is full or press Disconnect', help: 'Use under “when every target is in” or “when no target is left in reach”. The matrix stays open, so you can fill the buffer and stop with Disconnect whenever you like.' },

  add: { c: 'reg', cost: 2, dbl: true, write: 'matrix', parts: ['add', { k: 'v', o: ['1', 'empty buffer slots', 'uploaded targets', 'move length'] }, 'to this counter'], say: (p, m, _s, me) => me + ' += ' + (p.v === '1' ? m : (m > 1 ? m + ' × ' : '') + p.v) + ' (from 0 in every matrix)', help: 'A counter: it adds to itself each time it runs and starts from 0 in every matrix. To save points for a later matrix, use “keep … for the whole room” (v2). Wire its right port to the blocks that should read it.' },
  move: { v: 2, c: 'reg', cost: 3, read: true, write: 'room', parts: ['keep the wired counter for the whole room'], say: (_p, _m, src, me) => me + ' keeps the points of ' + src + ' for the whole room', help: 'Takes the points out of the wired counter and holds them until the room ends, so a later matrix can pay them out. Points already paid out are gone.' },
  use: { v: 2, c: 'reg', cost: 4, dbl: true, read: true, parts: ['+0.05 boost per point in the wired counter'], say: (_p, m, src) => '+' + round(0.05 * m) + ' boost for each point in ' + src, help: 'Wire a counter into the left port. A counter at 6 gives +0.3 boost. Paying uses the points up, once every payout of that moment has read them.' },
  usedata: { c: 'reg', cost: 3, dbl: true, read: true, parts: ['+2 data per point in the wired counter'], say: (_p, m, src) => '+' + 2 * m + ' data for each point in ' + src, help: 'Wire a counter into the left port. A counter at 6 gives +12 data. Paying uses the points up, once every payout of that moment has read them.' },
};

export const optsOf = (o: Opt, codes: string[]) => (o.o === 'codes' ? codes : o.o);
const choices = (t: BlockType) => BLOCKS[t].parts.filter((x): x is Opt => typeof x !== 'string');
export const labelOf = (t: BlockType) => BLOCKS[t].parts.map((x) => (typeof x === 'string' ? x : '…')).join(' ');
// Share of a full server one block takes, in %. Each copy already placed adds half its price.
export const costPct = (t: BlockType, placed = 0) => Math.round((BLOCKS[t].cost / SERVER_POINTS) * 100 * (1 + 0.5 * placed));

let uid = 0; // cleanService moves it past every loaded id
export const nid = () => 'k' + ++uid;
export const mkBlock = (t: BlockType, p: Record<string, string> = {}, codes: string[] = []): Block =>
  ({ id: nid(), t, p: { ...Object.fromEntries(choices(t).map((o) => [o.k, optsOf(o, codes)[0] ?? ''])), ...p } });
export const mkStack = (x: number, y: number, list: [BlockType, Record<string, string>?][]): Stack => ({ id: nid(), x, y, b: list.map(([t, p]) => mkBlock(t, p)) });

export const blocksOf = (s: Service) => s.stacks.flatMap((k) => k.b);
export const sourceOf = (s: Service, id: string): Block | undefined => {
  const l = s.links.find(([, to]) => to === id);
  return l && blocksOf(s).find((b) => b.id === l[0]);
};
export const regName = (b?: Block) => (b ? 'R' + b.n : '(no wire)');
// Numbers the counters R1, R2… with no gaps: the old ones keep their order, new ones come last.
export function numberCounters(s: Service): Service {
  blocksOf(s).filter((b) => BLOCKS[b.t].write).sort((a, b) => (a.n ?? 99) - (b.n ?? 99)).forEach((b, i) => { b.n = i + 1; });
  return s;
}
const runOrder = (s: Service) => [...s.stacks].sort((a, b) => a.y - b.y || a.x - b.x);

// What the whole service takes, in %: every block on the canvas counts, attached or not.
export function cpuOf(s: Service): number {
  const n: Partial<Record<BlockType, number>> = {};
  return blocksOf(s).reduce((sum, b) => sum + costPct(b.t, (n[b.t] = (n[b.t] ?? 0) + 1) - 1), 0);
}

const HOOK_OF: Record<Ev, BlockType> = { start: 'on_start', pick: 'on_pick', upload: 'on_up', all: 'on_all', stuck: 'on_stuck', dc: 'on_dc', end: 'on_end' };
// Why this stack cannot be built, or null.
export function why(list: Block[]): string | null {
  const ev = list[0] && BLOCKS[list[0].t].ev;
  for (const [i, b] of list.entries()) {
    const d = BLOCKS[b.t];
    if (d.needs && ev && !d.needs.includes(ev)) return '“' + labelOf(b.t) + '” only works under ' + d.needs.map((e) => '“' + labelOf(HOOK_OF[e]) + '”').join(' or ') + '.';
    const next = d.c === 'mod' && list.slice(i + 1).find((x) => BLOCKS[x.t].c !== 'cond');
    if (next && !BLOCKS[next.t].dbl) return '“' + labelOf(next.t) + '” cannot be doubled. Only data, boost and counter blocks can.';
  }
  return null;
}

// Whether wires lead from one block to another.
export function reaches(s: Pick<Service, 'links'>, from: string, to: string): boolean {
  const seen = new Set<string>(), q = [from];
  for (let x = q.pop(); x !== undefined; x = q.pop()) {
    if (x === to) return true;
    if (!seen.has(x)) { seen.add(x); for (const [a, b] of s.links) if (a === x) q.push(b); }
  }
  return false;
}
// Plugs a wire in, in place of the one already in that input; false when it would close a loop.
export function connect(s: Service, from: string, to: string): boolean {
  if (reaches(s, to, from)) return false;
  s.links = [...s.links.filter((l) => l[1] !== to), [from, to]];
  return true;
}

// The programs as sentences, in the order they run.
export function compileRules(s: Service): { kind: '' | 'warn' | 'idle'; text: string }[] {
  return runOrder(s).flatMap(({ b: [h, ...rest] }) => {
    if (!h) return [];
    if (!BLOCKS[h.t].ev) return [{ kind: 'idle' as const, text: 'Idle: “' + labelOf(h.t) + '” has no hook above it.' }];
    let m = 1;
    const parts: string[] = [];
    for (const b of rest) {
      const d = BLOCKS[b.t];
      if (d.c === 'mod') { m = 2; continue; }
      parts.push((d.c === 'cond' ? 'if ' : '') + d.say(b.p, m, regName(sourceOf(s, b.id)), regName(b)));
      if (d.c !== 'cond') m = 1;
    }
    const when = 'When ' + BLOCKS[h.t].say({}, 1, '', '') + ': ';
    return [
      parts.length ? { kind: '' as const, text: when + parts.join(' → ') + '.' } : { kind: 'idle' as const, text: when + 'nothing yet.' },
      ...(rest.some((b) => BLOCKS[b.t].read && !sourceOf(s, b.id)) ? [{ kind: 'warn' as const, text: 'A block in this program has an unplugged input.' }] : []),
      ...(m > 1 ? [{ kind: 'warn' as const, text: '“' + labelOf('amp') + '” has no block to double.' }] : []),
    ];
  });
}

export const newSvcState = (k?: Kept): SvcState => ({ vals: { ...k?.vals }, ...(k?.cashed && { cashed: true }), fired: {}, data: 0, boost: 0, cash: 0, open: false, lines: [] });
export const keptOf = (s: Service, st: SvcState): Kept => ({
  ...(st.cashed && { cashed: true }),
  vals: Object.fromEntries(blocksOf(s).filter((b) => BLOCKS[b.t].write === 'room' && st.vals[b.id]).map((b) => [b.id, st.vals[b.id]])),
});

const holds = (b: Block, x: SvcCtx): boolean => {
  if (b.t === 'if_code') return x.code === b.p.a || x.code === WILD;
  if (b.t === 'if_len') return b.p.n === LEN[2] ? x.len >= 3 : x.len === LEN.indexOf(b.p.n) + 1;
  if (b.t === 'if_up') return b.p.n === UP[0] ? x.up <= 1 : b.p.n === UP[1] ? x.up >= 2 : !x.up;
  if (b.t === 'if_empty') return x.empty >= +b.p.n;
  return !!x.last; // if_last
};

// Runs one effect; returns its console text, or '' when it changed nothing. paid: the points each counter paid out in this event.
function run(b: Block, m: number, x: SvcCtx, st: SvcState, paid: Record<string, number>, src?: Block): string {
  const held = src ? st.vals[src.id] ?? 0 : 0;
  const pay = () => { if (held) paid[src!.id] = held; return held; };
  const data = (n: number) => { st.data += n; return n ? '+' + n + ' data' : ''; };
  const boost = (n: number) => { st.boost = round(st.boost + n); return n ? '+' + round(n) + ' boost' : ''; };
  switch (b.t) {
    case 'data': return data(5 * m);
    case 'boost': return boost(0.1 * m);
    case 'cash':
      if (st.cashed) return '';
      st.cash++;
      st.cashed = true;
      return '+$1';
    case 'usedata': return data(2 * m * pay());
    case 'use': return boost(0.05 * m * pay());
    case 'goon':
      if (!x.empty) return ''; // nothing left to pick into
      st.open = true; return "matrix won't end: keep picking";
    case 'add': {
      const n = m * ({ 1: 1, 'empty buffer slots': x.empty, 'uploaded targets': x.up, 'move length': x.len }[b.p.v] ?? 0);
      st.vals[b.id] = (st.vals[b.id] ?? 0) + n;
      return n ? regName(b) + ' += ' + n + ' → ' + st.vals[b.id] : '';
    }
    case 'move': { // a point goes one way: paid out or kept
      const left = src ? held - (paid[src.id] ?? 0) : 0;
      if (!src || !left) return '';
      st.vals[src.id] = held - left;
      st.vals[b.id] = (st.vals[b.id] ?? 0) + left;
      return regName(b) + ' keeps ' + left + ' from ' + regName(src) + ' → ' + st.vals[b.id];
    }
    default: return '';
  }
}

// One event of the matrix: runs the stacks hooked to it, top to bottom. An event that changed something leaves one line.
export function fire(s: Service, st: SvcState, ev: Ev, x: SvcCtx, cap: number): void {
  const cpu = cpuOf(s), said: string[] = [], paid: Record<string, number> = {};
  if (cpu > cap) {
    if (!st.fired.halt) st.lines.push({ text: 'service halted: CPU ' + cpu + '% / ' + cap + '%', dim: true });
    st.fired.halt = 1;
    return;
  }
  for (const { b: [h, ...rest] } of runOrder(s)) {
    if (!h || BLOCKS[h.t].ev !== ev) continue;
    let m = 1;
    for (const b of rest) {
      const d = BLOCKS[b.t], src = d.read && sourceOf(s, b.id);
      if (d.c === 'mod') { m = 2; continue; }
      if (d.c === 'cond') { if (holds(b, x)) continue; break; }
      if (ev === 'end' && !x.up && (b.t === 'use' || b.t === 'usedata')) { m = 1; continue; } // nothing is paid without a target: keep the points
      const n = st.fired[b.id] ?? 0, max = limitOf(b.t);
      if (n < max) {
        const text = run(b, m, x, st, paid, src);
        if (text) { said.push(text); st.fired[b.id] = n + 1; }
      } else if (n === max) { // past the limit: told once
        st.fired[b.id] = n + 1;
        st.lines.push({ text: '“' + labelOf(b.t) + '” ran ' + max + '× this matrix, its limit', dim: true });
      }
      m = 1;
    }
  }
  for (const b of blocksOf(s)) if (paid[b.id]) { st.vals[b.id] -= paid[b.id]; said.push(regName(b) + ' paid out → ' + st.vals[b.id]); }
  if (said.length) st.lines.push({ text: said.join(' · ') });
}

// A service from a save: unknown blocks, ones the server has not unlocked, impossible stacks and wires to nowhere drop out; an unknown choice becomes the first one.
export function cleanService(raw: unknown, codes: string[], ver = 3): Service {
  const r = raw as Partial<Service> | null | undefined, out: Service = { stacks: [], links: [] };
  const ids = new Set<string>(), used = new Set<BlockType>(), nums = new Set<number>();
  const fresh = (id: unknown): id is string => {
    if (typeof id !== 'string' || !/^k\d{1,9}$/.test(id) || ids.has(id)) return false;
    ids.add(id);
    uid = Math.max(uid, +id.slice(1));
    return true;
  };
  for (const s of Array.isArray(r?.stacks) ? r.stacks : []) {
    if (!s || !Array.isArray(s.b)) continue;
    const b: Block[] = [];
    for (const x of s.b) {
      const d = x && Object.hasOwn(BLOCKS, x.t) && BLOCKS[x.t];
      if (!d || (d.v ?? 1) > ver || (d.uniq && used.has(x.t)) || (d.ev && b.length) || !fresh(x.id)) continue;
      const block: Block = { id: x.id, t: x.t, p: Object.fromEntries(choices(x.t).map((o) => { const all = optsOf(o, codes), v = x.p?.[o.k] === 'empty slots' ? 'empty buffer slots' : x.p?.[o.k]; return [o.k, all.includes(v) ? v : all[0]]; })) };
      if (why([...b, block])) continue;
      if (d.write && Number.isInteger(x.n) && x.n! > 0 && !nums.has(x.n!)) nums.add(block.n = x.n!);
      used.add(x.t);
      b.push(block);
    }
    if (b.length) out.stacks.push({ id: fresh(s.id) ? s.id : nid(), x: Number(s.x) || 0, y: Number(s.y) || 0, b });
  }
  const all = new Map(blocksOf(out).map((b) => [b.id, b]));
  for (const l of Array.isArray(r?.links) ? r.links : []) {
    const [a, z] = Array.isArray(l) ? [all.get(l[0]), all.get(l[1])] : [];
    if (a && z && BLOCKS[a.t].write && BLOCKS[z.t].read && !sourceOf(out, z.id)) connect(out, a.id, z.id);
  }
  return numberCounters(out);
}

export const EXAMPLES = {
  // The simplest one: every upload pays.
  uploads: (): Service => ({ stacks: [mkStack(40, 40, [['on_up'], ['data'], ['boost']])], links: [] }),
  // Empty slots at Disconnect go to a safe; a full matrix later in the room turns them into boost.
  bank: (): Service => {
    const a = mkStack(40, 40, [['on_dc'], ['add', { v: 'empty buffer slots' }]]), b = mkStack(40, 170, [['on_end'], ['move']]), c = mkStack(560, 40, [['on_all'], ['use']]);
    return numberCounters({ stacks: [a, b, c], links: [[a.b[1].id, b.b[1].id], [b.b[1].id, c.b[1].id]] });
  },
  // Moves to the next cell count double and pay data at the end.
  clean: (): Service => {
    const a = mkStack(40, 40, [['on_pick'], ['if_len'], ['amp'], ['add', { v: '1' }]]), b = mkStack(560, 40, [['on_end'], ['usedata']]);
    return numberCounters({ stacks: [a, b], links: [[a.b[3].id, b.b[1].id]] });
  },
  // Moves to the next cell add up for the whole room; its last matrix pays them all as data.
  relay: (): Service => {
    const a = mkStack(40, 40, [['on_pick'], ['if_len'], ['add', { v: '1' }]]), b = mkStack(560, 40, [['on_end'], ['move'], ['if_last'], ['usedata']]);
    return numberCounters({ stacks: [a, b], links: [[a.b[2].id, b.b[1].id], [b.b[1].id, b.b[3].id]] });
  },
  // A full matrix stays open; every pick after the second upload counts for boost.
  overrun: (): Service => {
    const a = mkStack(40, 40, [['on_all'], ['goon']]), b = mkStack(40, 170, [['on_pick'], ['if_up', { n: '2+ targets' }], ['add', { v: '1' }]]), c = mkStack(560, 40, [['on_end'], ['use']]);
    return numberCounters({ stacks: [a, b, c], links: [[b.b[2].id, c.b[1].id]] });
  },
};
// The server version a service needs.
export const versionOf = (s: Service) => Math.max(1, ...blocksOf(s).map((b) => BLOCKS[b.t].v ?? 1));
