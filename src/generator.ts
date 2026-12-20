import { laneCells, nextLane, partner, type Lane } from './game';

export const CODES = ['4B', '7F', 'C9', '1D', 'E5'];

// n: grid side, lens: target lengths. links: how many targets get chained (one's last code starts the next),
// picked at random from the list. The buffer fits the chained sequence plus `slack` spare slots, so with
// slack 0 every link is required to win. codes: the pool cells and targets are drawn from (default CODES).
// deep: 1 makes one link overlap 2 codes instead of 1 (needs two targets of 3+ codes).
// block: a sealed row or column (BLOCK cells); the solution path never touches it.
// burn: Corruption; the solution path never steps next to any of its last `burn` cells.
// solo: the port pairs sit inside one n×n matrix instead of joining two.
// mask: board shape, one string per row, '#' = no cell there (an L, a cross, a long 4×8 on n 8); with ports only when solo.
// dual: 1 to this many Dual cells, each with a second code a pick may take instead.
// ports: a port board, two n×n matrices side by side with this many port pairs (block and burn are not supported there).
// bag: the codes of a hand dealt from the run's deck; cells and targets use them, a short bag leaves holes off the route.
// portCodes: codes for the first end of the last pairs (the deck's port tokens).
export interface Size { n: number; lens: number[]; links: number[]; slack: number; codes?: string[]; deep?: number; block?: ['row' | 'col', number]; burn?: number; ports?: number; solo?: boolean; dual?: number; bag?: string[]; portCodes?: string[]; mask?: string[] }
export const BLOCK = '##';
// Rows and columns that exist: a long board (8×4 on n 8) masks its right half away.
export const rowsOf = (z: Pick<Size, 'n' | 'mask'>) => z.mask?.filter((m) => m.includes('.')).length ?? z.n;
export const colsOf = (z: Pick<Size, 'n' | 'mask'>) => (z.mask ? Math.max(...z.mask.map((m) => m.lastIndexOf('.') + 1)) : z.n);
// Cells on a board of this size: two matrices on a port board, only the shape's cells on a masked one.
export const cellsOf = (z: Size) => (z.ports && !z.solo ? 2 * z.n * z.n : z.mask ? z.mask.join('').split('.').length - 1 : z.n * z.n);
export const SIZES = {
  easy: { n: 5, lens: [2, 2, 3], links: [1], slack: 0 },
  normal: { n: 6, lens: [2, 3, 3], links: [0, 1, 1, 2], slack: 0 },
  hard: { n: 7, lens: [3, 3, 4], links: [2], slack: 1 },
} satisfies Record<string, Size>;
export type SizeKey = keyof typeof SIZES;

export interface Puzzle {
  grid: string[][];
  targets: string[][];
  l: number;
  path?: [number, number][]; // cells the solution was planted on (generate only)
  belt?: { row: number; base: string[] }; // Conveyor: the row's codes before any pick
  half?: number; // port boards: two n×n matrices side by side, `half` (= n) columns each
  ports?: [[number, number], [number, number]][]; // port pairs, first in the left matrix, partner in the right one
  mask?: string[]; // a shaped board: '#' cells are not there at all, unlike ICE ## cells
  holes?: string[]; // 'r,c' of the mask's cells that only lack a code (a short deck), not part of the room's shape
  alt?: Record<string, string>; // Dual cells: 'r,c' -> a second code a pick may take instead
  tok?: Record<string, number>; // run boards: 'r,c' -> the deck token on that cell
}

export function hashStr(s: string): number {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

// mulberry32
export function rng(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Shuffle by coin flips, a binary insertion sort: the same draws and order as Chrome's a.sort(() => r() - 0.5).
// Native sort calls a random comparator differently in each browser, so one seed dealt different boards.
export function coinSort<T>(a: T[], r: () => number): T[] {
  const less = () => r() < 0.5;
  if (a.length < 2) return a;
  const desc = less();
  let run = 2;
  while (run < a.length && less() === desc) run++;
  if (desc) a.splice(0, run, ...a.slice(0, run).reverse());
  for (let i = run; i < a.length; i++) {
    let lo = 0, hi = i;
    while (lo < hi) { const m = (lo + hi) >> 1; if (less()) hi = m; else lo = m + 1; }
    a.splice(lo, 0, a.splice(i, 1)[0]);
  }
  return a;
}

// Port board walk: starts in row 0 of the left matrix and must pass at least one port, or the right matrix is decoration.
// solo: both ends of each pair in one matrix, never in the same row or column (that jump would be plain).
function portWalk(N: number, count: number, len: number, pick: <T>(a: T[]) => T, solo = false, sealed = (_: [number, number]) => false): Pick<Puzzle, 'half' | 'ports' | 'path'> | null {
  const cells = (h: number) => Array.from({ length: N * N }, (_, i): [number, number] => [Math.floor(i / N), h * N + (i % N)]).filter((x) => !sealed(x));
  const a = cells(0), b = solo ? a : cells(1), ports: Puzzle['ports'] = [];
  const taken = (x: [number, number]) => ports.some(([p, q]) => p === x || q === x);
  for (let k = 0; k < count; k++) {
    const pa = pick(a.filter((x) => !taken(x)));
    const pb = pick(b.filter((x) => !taken(x) && x !== pa && (!solo || (x[0] !== pa[0] && x[1] !== pa[1]))));
    ports.push([pa, pb]);
  }
  const half = solo ? undefined : N;
  const shape = { grid: Array.from({ length: N }, () => new Array(half ? 2 * N : N)), targets: [], l: 0, half, ports };
  const path: [number, number][] = [];
  let lane: Lane = { axis: 'row', idx: 0, half: 0 };
  while (path.length < len) {
    const opts = laneCells(lane, shape).filter(([r, c]) => !sealed([r, c]) && !path.some((q) => q[0] === r && q[1] === c));
    if (!opts.length) return null;
    const [r, c] = pick(opts);
    path.push([r, c]);
    lane = nextLane(lane, r, c, shape);
  }
  return path.some(([r, c]) => partner(shape, r, c)) ? { ...(half && { half }), ports, path } : null;
}

export function generate(seed: number, { n: N, lens, links: linkOpts, slack, codes = CODES, deep: deepOpt = 0, block, burn, ports, solo, dual, mask, bag, portCodes = [] }: Size = SIZES.normal): Puzzle {
  // One code can't make distinct, non-uniform targets: the retry loop would never end.
  if (new Set(codes).size < 2) throw new Error('code pool needs at least 2 distinct codes');
  const r = rng(seed);
  const pick = <T>(a: T[]): T => a[Math.floor(r() * a.length)];
  const links = Math.min(pick(linkOpts), lens.length - 1);
  // Only between targets of 3+ codes, so neither fits inside the other.
  const deep = deepOpt && links && lens.filter((l) => l >= 3).length >= 2 ? 1 : 0;
  const planted = lens.reduce((a, b) => a + b, 0) - links - deep;
  const sealed = (c: [number, number]) => (!!block && c[block[0] === 'row' ? 0 : 1] === block[1]) || mask?.[c[0]]?.[c[1]] === '#';
  const startCols = Array.from({ length: N }, (_, c) => c).filter((c) => !sealed([0, c]));
  // A bag that cannot give the targets falls back to the full pool for them after this many tries.
  let tries = 0;
  for (;;) {
    const strict = !!bag && tries++ < 200;
    const code = () => (strict ? pick(bag!) : pick(codes));
    const board = ports ? portWalk(N, ports, planted, pick, solo, sealed) : undefined;
    if (board === null) continue;
    // Walk a random legal path long enough for the chained targets, then plant them along it.
    const path: [number, number][] = [[0, pick(startCols)]];
    let horiz = false;
    let ok = true;
    if (board) path.splice(0, 1, ...board.path!);
    while (path.length < planted) {
      const [pr, pc] = path[path.length - 1];
      const opts: [number, number][] = [];
      for (let i = 0; i < N; i++) {
        const cell: [number, number] = horiz ? [pr, i] : [i, pc];
        if (sealed(cell) || path.some((p) => p[0] === cell[0] && p[1] === cell[1])) continue;
        if (burn && path.slice(-burn).some((p) => Math.abs(p[0] - cell[0]) + Math.abs(p[1] - cell[1]) === 1)) continue;
        opts.push(cell);
      }
      if (!opts.length) { ok = false; break; }
      path.push(pick(opts));
      horiz = !horiz;
    }
    if (!ok) continue;
    // Targets keep the lens order on screen but are planted in a shuffled order; `linked` holds the planted
    // positions j whose target starts with the last code of the target planted just before it.
    const order = coinSort(lens.map((_, i) => i), r);
    const linked = new Set(coinSort(order.slice(1).map((_, j) => j + 1), r).slice(0, links));
    const deepAt = deep ? [...linked].find((j) => lens[order[j]] >= 3 && lens[order[j - 1]] >= 3) : undefined;
    if (deep && deepAt === undefined) continue;
    const targets: string[][] = [];
    order.forEach((ti, j) => {
      const t = Array.from({ length: lens[ti] }, code);
      if (linked.has(j)) {
        const prev = targets[order[j - 1]], k = j === deepAt ? 2 : 1;
        for (let x = 0; x < k; x++) t[x] = prev[prev.length - k + x];
      }
      targets[ti] = t;
    });
    if (new Set(targets.map((t) => t.join(' '))).size < targets.length) continue;
    if (targets.some((t) => t.every((c) => c === t[0]))) continue;
    const seq = order.flatMap((ti, j) => targets[ti].slice(j === deepAt ? 2 : linked.has(j) ? 1 : 0));
    const grid = Array.from({ length: N }, () => Array.from({ length: board?.half ? 2 * N : N }, () => (bag ? '' : pick(codes))));
    path.forEach(([pr, pc], i) => (grid[pr][pc] = seq[i]));
    if (!board?.half) grid.forEach((row, y) => row.forEach((_, x) => { if (sealed([y, x])) row[x] = BLOCK; }));
    let shape = mask;
    if (bag) {
      const filled = fillFromBag(grid, bag, seq, board?.ports ?? [], portCodes, strict, r, mask);
      if (filled === null) continue;
      shape = filled;
    }
    const p: Puzzle = { grid, targets, l: planted + slack, path, ...board, ...(shape && { mask: shape }) };
    if (shape && shape !== mask) p.holes = shape.flatMap((row, y) => [...row].flatMap((v, x) => (v === '#' && mask?.[y]?.[x] !== '#' ? [y + ',' + x] : [])));
    if (dual) p.alt = dualCells(p, 1 + Math.floor(r() * dual), codes, r);
    return p;
  }
}

// Fills the free cells ('') from the bag minus the planted codes; port codes go on the first end of the last pairs.
// Cells the bag cannot cover become holes (## with '#' in the mask), never emptying a whole row or column.
// Returns the board mask (undefined: none), or null when this layout cannot take the bag (the caller retries).
function fillFromBag(grid: string[][], bag: string[], seq: string[], ports: [[number, number], [number, number]][], portCodes: string[], strict: boolean, r: () => number, mask?: string[]): string[] | undefined | null {
  const left = [...bag];
  const take = (c: string) => { const i = left.indexOf(c); if (i >= 0) left.splice(i, 1); return i >= 0; };
  for (const c of seq) if (!take(c) && strict) return null;
  const ends = ports.slice(ports.length - portCodes.length).map((pr) => pr[0]);
  for (const [k, [y, x]] of ends.entries()) {
    // After the strict tries a port end keeps whatever code it got (its token then stays off the board).
    if (grid[y][x]) { if (grid[y][x] !== portCodes[k] && strict) return null; continue; }
    if (!take(portCodes[k]) && strict) return null;
    grid[y][x] = portCodes[k];
  }
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  const free = grid.flatMap((row, y) => row.flatMap((v, x): [number, number][] => (v ? [] : [[y, x]])));
  for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
  // Holes first where they keep every row and column alive; the rest gets codes.
  const holes = Math.max(0, free.length - left.length), alive = (y: number, x: number) => grid[y].filter((v, i) => i !== x && v !== BLOCK).length > 0 && grid.some((row, i) => i !== y && row[x] !== BLOCK);
  const hole = new Set<string>();
  for (const [y, x] of free) if (hole.size < holes && alive(y, x)) { grid[y][x] = BLOCK; hole.add(y + ',' + x); }
  if (hole.size < holes) return null;
  for (const [y, x] of free) if (!grid[y][x]) grid[y][x] = left.pop()!;
  if (!hole.size) return mask;
  return grid.map((row, y) => row.map((_, x) => (mask?.[y]?.[x] === '#' || hole.has(y + ',' + x) ? '#' : '.')).join(''));
}

// Dual cells: random cells (not ##, not ports) get a second, different code; the planted code stays, so solvability holds.
function dualCells(p: Puzzle, n: number, codes: string[], r: () => number): Record<string, string> {
  const open = p.grid.flatMap((row, y) => row.flatMap((v, x): [number, number][] => (v !== BLOCK && !partner(p, y, x) ? [[y, x]] : [])));
  const alt: Record<string, string> = {};
  for (let k = 0; k < n && open.length; k++) {
    const [y, x] = open.splice(Math.floor(r() * open.length), 1)[0];
    const other = codes.filter((c) => c !== p.grid[y][x]);
    alt[y + ',' + x] = other[Math.floor(r() * other.length)];
  }
  return alt;
}

// Conveyor: belt slots skip ## cells; after k picks the code at slot j came from slot j - k.
const beltSlots = (base: string[]) => base.flatMap((v, i) => (v === BLOCK ? [] : [i]));
const wrap = (i: number, m: number) => ((i % m) + m) % m;
// Where the code now at column c was before any pick.
export function beltSrc(base: string[], c: number, k: number): number {
  const slots = beltSlots(base);
  return slots[wrap(slots.indexOf(c) - k, slots.length)];
}
export function beltRow(base: string[], k: number): string[] {
  const out = [...base];
  for (const s of beltSlots(base)) out[s] = base[beltSrc(base, s, k)];
  return out;
}
