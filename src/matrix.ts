// Matrix rules for a run: the deal, what each cell shows and allows, and what a pick does. No DOM here.
import { altOf, burning, contains, halfOf, inLane, isLegal, newRun, partner, pick, portBack, WILD, type Run } from './game';
import { canComplete } from './solver';
import { BLOCK, type Puzzle } from './generator';
import { SLEEP_DATA, type TicketSlot, type Token } from './deck';
import { fire, newSvcState, type Ev, type Service, type SvcState } from './service';
import {
  beltRow, beltSrc, bountyFor, bountyHere, burnOf, cutMarks, DATA_BY_LEN, dealRunMatrix, edgesOf, globTarget, isCorner, fitPaint, placeCells, plantRepeat, played, radarAt, radarBeam, rewardsFor, ticketRoom, roomIce, sections, serverCap, sideDoor, trapCell, touches, isPacked, PACKERS,
  type BountyId, type DaemonId, type IceId, type ItemId, type Radar, type RewardId, type RunState,
} from './roguelike';

type Cell = [number, number];
export type Tool = 'wild' | 'split' | 'jump' | 'loop' | 'mux' | 'rewind' | 'shift';
export const TOOLS: Partial<Record<ItemId, Tool>> = { wildcard2: 'wild', split1: 'split', split2: 'split', bridge: 'jump', bridge2: 'jump', loopback1: 'loop', loopback2: 'loop', mux: 'mux', rewind: 'rewind', bitshift: 'shift' };

// Item state of the run matrix in play: data node cells, data per target, and the before-first-move tools still unused.
// tools: an item tool was used this matrix (Bare hands bonus); bounty: the matrix's bonus objective.
// rep: the Repeater cell; rewind: Rewind still unused, back: the lane before the last pick; charge: a ×2 data charge is spent here.
// undone: the path index Rewind took back (it stays on the path for daemons); kept: the buffer index of the code it kept.
export interface ItemState {
  nodes?: Cell[]; cash?: Cell[]; trap?: Cell; radar?: Radar; worth: number[]; cuts: number[]; wild: boolean; split: boolean; jump: boolean; loop: boolean; mux: boolean; jumps: number[]; tools: boolean;
  shift: boolean; shifted?: number; // Bitshift unused before the first pick; the target it rotates
  stay?: number[]; // path indices of ports picked without a jump (Loopback v1.0 back through a port): you stand on the port itself
  bounty?: BountyId; rewards: RewardId[]; rep?: Cell; rewind: boolean; back?: Pick<Run, 'axis' | 'idx' | 'free' | 'half'>; charge?: boolean; undone?: number; kept?: number;
  svc?: SvcState; moved?: number; // Rootkit: the service during this matrix; the last move's length
  slots?: TicketSlot[]; // buffer slots marked by clone/shred tickets
}
export const emptyItems = (): ItemState => ({ worth: [], cuts: [], wild: false, split: false, jump: false, loop: false, mux: false, shift: false, jumps: [], tools: false, rewind: false, rewards: [] });

// What the run brings into the matrix; other modes pass EMPTY_CTX.
export interface Ctx { deck?: Token[]; items: ItemId[]; daemons: DaemonId[]; ice: IceId[]; lastStart?: number; paint?: Record<string, number>; svc?: { service: Service; cap: number; last?: boolean } }
export const EMPTY_CTX: Ctx = { items: [], daemons: [], ice: [] };
export const ctxOf = (s: RunState): Ctx => ({ deck: s.deck, items: s.items, daemons: s.daemons, ice: roomIce(s), lastStart: s.lastStart, paint: s.paint, svc: s.service && { service: s.service, cap: serverCap(s.items), last: played(s) + 1 >= sections(s)[s.section].matrices } });

export interface Board { puzzle: Puzzle; run: Run; m: ItemState; armed: Tool | null; ctx: Ctx; over: boolean }

export const loopAny = (b: Board) => b.ctx.items.includes('loopback2');
export const jumpAny = (b: Board) => b.ctx.items.includes('bridge2');

const isUsed = (b: Board, r: number, c: number) => b.run.used.has(r + ',' + c);
const same = (p: Cell | undefined, r: number, c: number) => !!p && p[0] === r && p[1] === c;
// A pick taken back by Rewind no longer counts as the last one.
const lastIndex = (b: Board) => { const i = b.run.path.length - 1; return i === b.m.undone ? i - 1 : i; };
export const lastPick = (b: Board): Cell | undefined => b.run.path[lastIndex(b)];
// Where you stand: the last pick, or its partner when that pick was a port you went through.
export const standAt = (b: Board): Cell | undefined => {
  const i = lastIndex(b), p = b.run.path[i];
  return p && (b.m.stay?.includes(i) ? p : partner(b.puzzle, ...p) ?? p);
};
// On a port board only the left matrix has a Side door edge.
const onEdge = ({ puzzle: p }: Board, r: number, c: number) => { const e = edgesOf([r, c], p.grid.length, p.mask); return halfOf(p, c) === 0 && (e.side || e.end); };
// Mux: the next pick may take the row or the column of the last picked cell.
const muxLane = (b: Board, r: number, c: number) => { const p = standAt(b); return !!p && inLane({ axis: 'row', idx: 0, free: p }, r, c, b.puzzle); };
// Side door: before the first pick, any edge cell is open.
export const isDoorOpen = (b: Board) => !b.run.path.length && b.ctx.items.includes('sidedoor');
const doorEdge = (b: Board, r: number, c: number) => isDoorOpen(b) && onEdge(b, r, c);
// Blackout ICE: the SOC's targets stay hidden until the first pick.
export const isBlackout = (b: Board) => b.ctx.ice.includes('blackout') && !b.run.path.length && !b.over;
// Encryption: a free cell's code shows only in lines you have picked in (the start row, each pick's row and column);
// an armed Bridge also sees the 8 cells around the last pick.
const seenLine = (b: Board, r: number, c: number) => (r === 0 && halfOf(b.puzzle, c) === 0) || b.run.path.some(([pr, pc]) => (pr === r && halfOf(b.puzzle, pc) === halfOf(b.puzzle, c)) || pc === c);
// After a port you stand at its partner, so Bridge v1.0 reaches around the partner.
const nextToLast = (b: Board, r: number, c: number) => {
  const p = standAt(b);
  return !!p && Math.max(Math.abs(p[0] - r), Math.abs(p[1] - c)) === 1 && halfOf(b.puzzle, c) === halfOf(b.puzzle, p[1]);
};
const bridgeSees = (b: Board, r: number, c: number) => b.armed === 'jump' && nextToLast(b, r, c);
// Bridge v1.0 reaches the 8 cells around the last pick, so it needs one; v2.0 reaches the whole matrix.
export const jumpReady = (b: Board) => b.m.jump && (jumpAny(b) || !!lastPick(b));
export const isEncrypted = (b: Board, r: number, c: number) => !b.over && b.ctx.ice.includes('encryption') && !bridgeSees(b, r, c)
  && !isUsed(b, r, c) && !seenLine(b, r, c) && !doorEdge(b, r, c);

// Rules only; the UI adds its own locks (dealing, daemon offer).
export function canPick(b: Board, r: number, c: number): boolean {
  const { grid } = b.puzzle;
  if (b.over || grid[r][c] === BLOCK || burning(b.run, r, c)) return false;
  switch (b.armed) {
    case 'wild': return !isUsed(b, r, c) && grid[r][c] !== WILD && !same(b.m.rep, r, c);
    case 'jump': return !isUsed(b, r, c) && (jumpAny(b) || nextToLast(b, r, c));
    case 'loop': return isUsed(b, r, c) && grid[r][c] !== WILD && (loopAny(b) || inLane(b.run, r, c, b.puzzle) || portBack(b.run, b.puzzle, r, c));
    case 'mux': return !isUsed(b, r, c) && muxLane(b, r, c);
    default: return isLegal(b.run, r, c, b.puzzle) || doorEdge(b, r, c);
  }
}

// The row under the Radar beam for the next pick, or `ahead` picks later.
export const radarRow = (b: Board, ahead = 0) => (b.m.radar && !b.over ? radarAt(b.m.radar, b.run.path.length + ahead) : undefined);

export interface CellView { code: string; alt?: string; hidden: boolean; cls: string[]; tags: ('node' | 'trap' | 'rep' | 'cash' | 'jr' | 'jd' | 'pk' | 'pk2' | 'zip' | 'sleep' | 'keep')[]; burnLeft?: number; paint?: number; pot?: number }

// What a cell shows; `cls` are the cell's CSS classes, except 'ok' (pickable), which the UI adds.
export const tokenAt = (b: Board, r: number, c: number): Token | undefined => { const i = b.puzzle.tok?.[r + ',' + c]; return i === undefined ? undefined : b.ctx.deck?.[i]; };
export function cellView(b: Board, r: number, c: number): CellView {
  const { grid, path } = b.puzzle;
  const code = grid[r][c];
  const hidden = code !== BLOCK && isEncrypted(b, r, c);
  const cls: string[] = [], tags: CellView['tags'] = [];
  let burnLeft: number | undefined;
  if (hidden) cls.push('enc');
  if (code === WILD) cls.push('wild');
  const { mask, holes } = b.puzzle, bare = !!holes?.includes(r + ',' + c);
  const wall = (y: number, x: number) => mask?.[y]?.[x] === '#' && !holes?.includes(y + ',' + x);
  if (bare) cls.push('bare');
  else if (wall(r, c)) {
    // w*: the sides where the wall ends, so one frame runs around the whole area.
    cls.push('void');
    if (!wall(r - 1, c)) cls.push('wt');
    if (!wall(r, c + 1)) cls.push('wr');
    if (!wall(r + 1, c)) cls.push('wb');
    if (!wall(r, c - 1)) cls.push('wl');
  } else if (code === BLOCK) cls.push('ice');
  if (b.m.nodes?.some((q) => same(q, r, c))) tags.push('node');
  if (b.m.cash?.some((q) => same(q, r, c))) tags.push('cash');
  if (same(b.m.trap, r, c)) { cls.push('trap'); tags.push('trap'); }
  if (same(b.m.rep, r, c)) tags.push('rep');
  const paint = b.ctx.daemons.includes('painter') && code !== BLOCK ? b.ctx.paint?.[r + ',' + c] : undefined;
  if (paint) cls.push('paint');
  // Circuit: the row (across both port matrices) and column of the first pick, where the last one should land.
  const first = b.ctx.daemons.includes('circuit') && !b.over ? b.run.path[0] : undefined;
  if (first?.[0] === r) cls.push('circR');
  if (first?.[1] === c) cls.push('circC');
  // Paid once per cell: still struck after Rewind frees it or Loopback re-picks it.
  if (paint && b.run.path.some((p) => same(p, r, c))) cls.push('paid');
  // Solder, Defrag, Zero-fill: a joint towards the next cell right and below; cells with 3+ neighbours stand out, with Defrag 2 neighbours faintly.
  if (b.ctx.daemons.some((id) => PACKERS.includes(id))) {
    const ctx = { path: b.run.path, n: grid.length, grid, mask: b.puzzle.mask };
    if (touches([r, c], [r, c + 1], ctx)) tags.push('jr');
    if (touches([r, c], [r + 1, c], ctx)) tags.push('jd');
    const on = b.run.path.some((p) => same(p, r, c));
    if (on && isPacked([r, c], ctx)) tags.push('pk');
    else if (on && b.ctx.daemons.includes('defrag') && isPacked([r, c], ctx, 2)) tags.push('pk2');
  }
  // Ping: a solution's first cell, until the first pick.
  if (b.ctx.items.includes('ping') && !b.run.path.length && !b.over && same(path?.[0], r, c)) cls.push('ping');
  if (!b.over && !bare && (inLane(b.run, r, c, b.puzzle) || doorEdge(b, r, c))) cls.push('lane');
  if (partner(b.puzzle, r, c)) cls.push('port');
  if (isUsed(b, r, c)) cls.push('used');
  else if (burning(b.run, r, c)) { cls.push('burn'); burnLeft = b.run.burnt!.get(r + ',' + c)! - b.run.path.length; }
  if (!b.over && same(lastPick(b), r, c)) cls.push('last');
  // With a Loopback or Rewind in the deck, used cells keep their code, greyed out, so a re-pick or a take-back can be planned.
  if (b.ctx.items.some((id) => TOOLS[id] === 'loop' || TOOLS[id] === 'rewind')) cls.push('memo');
  if (b.ctx.daemons.includes('corner') && isCorner([r, c], grid.length, b.puzzle.mask)) cls.push('corner');
  // Belt row: used cells show, greyed, the code sliding under them, so the belt stays readable.
  if (b.puzzle.belt?.row === r && code !== BLOCK) cls.push('belt', 'memo');
  const alt = hidden || b.puzzle.belt?.row === r ? undefined : altOf(b.puzzle, r, c);
  if (alt) cls.push('dual');
  // Deck tokens: compressed, and a sleeper's pot as it would pay now.
  const tk = tokenAt(b, r, c);
  if (tk?.mods.includes('zip')) tags.push('zip');
  if (tk?.mods.includes('keep')) tags.push('keep');
  const pot = tk?.mods.includes('sleep') ? (tk.pot ?? 0) + SLEEP_DATA * b.run.path.length : undefined;
  if (pot !== undefined) tags.push('sleep');
  return { code, alt, hidden, cls, tags, burnLeft, paint, pot };
}

export function dealBoard(seed: number, s: RunState): Board {
  const has = (id: ItemId) => s.items.includes(id);
  const puzzle = dealRunMatrix(seed, s);
  if (s.daemons.includes('painter')) fitPaint(s, puzzle);
  // Target data is set before Repeater and Glob reshape the targets.
  const worth = puzzle.targets.map((t) => DATA_BY_LEN[t.length]);
  // The Repeater reads only path cells, which the Wildcard never takes, so it can go first and keep $ cells off it.
  const rep = has('repeater') ? plantRepeat(seed, puzzle) : undefined;
  const cells = placeCells(seed, puzzle, s.items, rep);
  if (cells.wild) { puzzle.grid[cells.wild[0]][cells.wild[1]] = WILD; delete puzzle.tok?.[cells.wild.join(',')]; }
  if (cells.wild && puzzle.belt?.row === cells.wild[0]) puzzle.belt.base[cells.wild[1]] = WILD;
  if (has('glob')) globTarget(seed, puzzle.targets);
  const m: ItemState = {
    ...emptyItems(), nodes: cells.nodes, trap: roomIce(s).includes('honeypot') ? trapCell(seed, puzzle, [cells.wild, ...cells.nodes, ...cells.cash]) : undefined, radar: roomIce(s).includes('radar') ? radarBeam(seed, puzzle) : undefined, worth, rep, cash: cells.cash,
    rewind: has('rewind'), cuts: cutMarks(seed, puzzle.targets), wild: has('wildcard2'), split: has('split1') || has('split2'), jump: has('bridge') || has('bridge2'),
    loop: has('loopback1') || has('loopback2'), mux: has('mux'), shift: has('bitshift'), bounty: bountyHere(s) ? bountyFor(seed, s.items) : undefined, rewards: rewardsFor(seed, s.daemons, ticketRoom(s)),
  };
  const b: Board = { puzzle, run: startRun(s), m, armed: null, ctx: ctxOf(s), over: false };
  if (b.ctx.svc) { m.svc = newSvcState(s.svcKept); serve(b, 'start'); }
  return b;
}

const uploaded = (b: Board) => b.puzzle.targets.filter((t) => contains(b.run.buffer, t)).length;
// Rootkit: tells the service what happened on the board.
function serve(b: Board, ev: Ev, up = uploaded(b)): void {
  const { svc } = b.ctx, { run, m } = b;
  if (svc && m.svc) fire(svc.service, m.svc, ev, { code: run.buffer.at(-1), len: m.moved ?? 0, empty: b.puzzle.l - run.buffer.length, up, last: svc.last }, svc.cap);
}
// The matrix is over: the last two events, before it is scored.
export function endService(b: Board, disconnected: boolean): void {
  if (disconnected) serve(b, 'dc');
  serve(b, 'end');
}
// The service as it would stand if the matrix ended now; the board keeps its own state.
export function svcAtEnd(b: Board, disconnected: boolean): SvcState | undefined {
  if (!b.m.svc || b.over) return b.m.svc;
  const m = { ...b.m, svc: structuredClone(b.m.svc) };
  endService({ ...b, m }, disconnected);
  return m.svc;
}

// A run matrix's empty run: Corruption sets how long picks burn their neighbours.
export const startRun = (s: RunState): Run => ({ ...newRun(), burn: burnOf(s) || undefined });

export type PickResult = 'placed' | 'picked';

// Applies a legal pick, or an armed Wildcard's placement (no move). Any armed tool is put down.
// alt: a Dual cell's second code.
// Snapshot: the whole route played (manual picks and scripts), without the pick Rewind took back;
// it stops before the first Bridge/Loopback jump, which a script cannot repeat.
export const replayRoute = (b: Board): Cell[] => b.run.path.slice(0, Math.min(b.run.path.length, ...b.m.jumps))
  .filter((_, i) => i !== b.m.undone).map(([r, c]) => [r, c]);

export function applyPick(b: Board, r: number, c: number, alt = false): PickResult {
  const { run, puzzle, m } = b;
  const tool = b.armed;
  b.armed = null;
  if (tool && tool !== 'shift') m.tools = true; // Bitshift acts on targets, never on a pick
  if (tool === 'wild') {
    puzzle.grid[r][c] = WILD;
    delete puzzle.tok?.[r + ',' + c];
    if (puzzle.belt?.row === r) puzzle.belt.base[beltSrc(puzzle.belt.base, c, run.path.length)] = WILD;
    m.wild = false;
    return 'placed';
  }
  const was = uploaded(b), from = standAt(b);
  const door = isDoorOpen(b), offLane = !inLane(run, r, c, puzzle), back = tool === 'loop' && !loopAny(b) && portBack(run, puzzle, r, c);
  m.back = { axis: run.axis, idx: run.idx, free: run.free, half: run.half }; // before Mux widens the lane, so Rewind does not hand it back
  if (tool === 'mux') { run.free = standAt(b); m.mux = false; }
  pick(run, puzzle, r, c, back, alt);
  if (tokenAt(b, r, c)?.mods.includes('zip')) puzzle.l++; // compressed: the code goes in, the buffer grows with it
  for (const x of m.slots ?? []) if (x.i === run.buffer.length - 1) x.tok = puzzle.tok?.[r + ',' + c];
  if (back) m.stay = [...(m.stay ?? []), run.path.length - 1];
  if (same(m.rep, r, c) && run.buffer.length < puzzle.l) run.buffer.push(run.buffer.at(-1)!);
  if (door) sideDoor(run, r, c, puzzle);
  if ((tool === 'jump' || tool === 'loop') && offLane) m.jumps.push(run.path.length - 1);
  if (tool === 'jump') m.jump = false;
  if (tool === 'loop') m.loop = false;
  if (puzzle.belt) puzzle.grid[puzzle.belt.row] = beltRow(puzzle.belt.base, run.path.length);
  m.moved = from && Math.max(Math.abs(from[0] - r), Math.abs(from[1] - c));
  const up = uploaded(b);
  serve(b, 'pick');
  for (let n = was + 1; n <= up; n++) serve(b, 'upload', n);
  if (up > was && up === puzzle.targets.length) serve(b, 'all');
  // Told once, when a target is still missing and none can be uploaded any more.
  const svc = b.ctx.svc, st = m.svc;
  if (svc && st && !st.open && !st.fired.stuck && up < puzzle.targets.length && svc.service.stacks.some((s) => s.b[0]?.t === 'on_stuck') && isStuck(b, true)) {
    st.fired.stuck = 1;
    serve(b, 'stuck');
  }
  return 'picked';
}

const canUndo = (b: Board) => b.m.rewind && !!b.m.back;

// Rootkit: every target is in, but the service keeps the matrix going.
export const keepsOpen = (b: Board) => !!b.m.svc?.open;

// A dead end (targets no longer reachable). A run only stops once no remaining target can still be uploaded;
// the other modes need all of them. An unused Rewind can still undo a dead end, so it keeps the matrix open.
export function isStuck(b: Board, runMode: boolean): boolean {
  const { run, puzzle } = b;
  if (runMode && canUndo(b)) return false;
  // "Keep picking" holds a finished matrix open while a pick is left.
  if (keepsOpen(b)) return run.buffer.length >= puzzle.l || !(reaches(b, null) || hasMoves(b));
  if (!runMode) return !canComplete(run, puzzle);
  const tools = { ...b.m, loopAny: loopAny(b), near: !jumpAny(b), last: standAt(b) };
  return !puzzle.targets.some((t) => !contains(run.buffer, t) && canComplete(run, { ...puzzle, targets: [t] }, undefined, tools));
}

// An unused Bridge, Loopback, Mux or Rewind can still move when the lane is spent.
// A Bridge counts only while some cell is in its reach (v1.0 needs a free neighbour of the last pick).
// A tool counts only while some cell is in its reach (Loopback has nothing to take when the only used cell is a spent **).
const reaches = (b: Board, armed: Tool | null) => b.puzzle.grid.some((row, r) => row.some((_, c) => canPick({ ...b, armed }, r, c)));
export const loopReady = (b: Board) => b.m.loop && reaches(b, 'loop');
export const muxReady = (b: Board) => b.m.mux && !b.run.free && reaches(b, 'mux');
export const hasMoves = (b: Board) => b.run.buffer.length < b.puzzle.l && ((b.m.jump && reaches(b, 'jump')) || loopReady(b) || muxReady(b) || canUndo(b));

// Rewind: the last pick's code stays in the buffer, the cell (unless **) is free again, the lane goes back and the buffer gains a slot.
export function rewind(b: Board): boolean {
  const { run, m } = b;
  if (!m.rewind || !m.back) return false;
  const [r, c] = run.path[run.path.length - 1];
  // A ** cell is single-use: taking it back keeps it spent.
  if (run.buffer[run.buffer.length - 1] !== WILD) run.used.delete(r + ',' + c);
  Object.assign(run, m.back);
  m.undone = run.path.length - 1;
  m.kept = run.buffer.length - 1;
  b.puzzle.l++;
  m.rewind = false;
  m.tools = true;
  m.back = undefined;
  return true;
}

// A script step: a pick, or a path item used there (Wildcard places **, Rewind takes back the last pick; its cell is that pick's).
export type Step = [number, number, boolean?, Tool?];
// Items a script can use; Split and Bitshift act on targets, so they act at once.
export const SCRIPT_TOOLS: Tool[] = ['wild', 'jump', 'loop', 'mux', 'rewind'];
export const toolReady = (b: Board, t: Tool) => (t === 'wild' ? b.m.wild && !b.run.path.length : t === 'jump' ? jumpReady(b)
  : t === 'mux' ? !!b.run.path.length && muxReady(b) : t === 'loop' ? !!b.run.path.length && loopReady(b) : t === 'rewind' && canUndo(b));
// A step is legal when its item is ready and its cell can be taken; a pick also needs a free buffer slot.
export const stepOk = (b: Board, [r, c, , t]: Step) => (t === 'rewind' ? canUndo(b)
  : (!t || toolReady(b, t)) && (t === 'wild' || b.run.buffer.length < b.puzzle.l) && canPick({ ...b, armed: t ?? null }, r, c));
export function playStep(b: Board, s: Step): boolean {
  if (!stepOk(b, s)) return false;
  if (s[3] === 'rewind') return rewind(b);
  b.armed = s[3] ?? null;
  applyPick(b, s[0], s[1], s[2]);
  return true;
}
