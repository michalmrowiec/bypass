// The run's deck of code tokens: every matrix deals its cells from it; tickets upgrade, clone and shred tokens.
import { halfOf, partner } from './game';
import { canComplete } from './solver';
import { BLOCK, cellsOf, hashStr, rng, type Puzzle, type Size } from './generator';
import type { Board } from './matrix';
import { NO_PORT_ICE, type RunState } from './roguelike';

// zip: compressed (a pick takes no buffer slot); dual: a second code; port: one end of a port pair; sleep: a pot that grows per pick.
export type Mod = 'zip' | 'dual' | 'port' | 'sleep' | 'keep';
export interface Token { code: string; mods: Mod[]; alt?: string; pot?: number }
export type TicketId = 't_zip' | 't_dual' | 't_port' | 't_sleep' | 't_keep' | 't_clone' | 't_shred';
// A buffer slot a clone or shred ticket marked; tok: the deck token of the code picked into it.
export interface TicketSlot { i: number; t: 't_clone' | 't_shred'; tok?: number }
export const TICKET_MOD: Partial<Record<TicketId, Mod>> = { t_zip: 'zip', t_dual: 'dual', t_port: 'port', t_sleep: 'sleep', t_keep: 'keep' };
// Odds in the shop's ticket place: every ticket costs the same, so the strongest ones come up less (about 10% against 17%).
export const TICKET_ODDS: Record<TicketId, number> = { t_zip: 0.6, t_dual: 0.6, t_port: 0.6, t_sleep: 1, t_keep: 1, t_clone: 1, t_shred: 1 };
export function drawTicket(r: number, not?: TicketId): TicketId {
  const all = (Object.keys(TICKET_ODDS) as TicketId[]).filter((id) => id !== not);
  let x = r * all.reduce((a, id) => a + TICKET_ODDS[id], 0);
  return all.find((id) => (x -= TICKET_ODDS[id]) < 0) ?? all[all.length - 1];
}
export const SLEEP_DATA = 2, KEEP_BOOST = 0.2, TICKETS_MAX = 3, PORT_PAIRS_MAX = 3;

type Co = { codes: string[]; sections: { size: Size }[] };
export const maxCells = (co: Co) => Math.max(...co.sections.map((s) => cellsOf(s.size)));
export const deckFloor = (co: Co) => Math.ceil(0.8 * maxCells(co));
export function newDeck(co: Co): Token[] {
  const each = Math.ceil(maxCells(co) / co.codes.length) + 2;
  return co.codes.flatMap((code) => Array.from({ length: each }, (): Token => ({ code, mods: [] })));
}

// Deck indices for one matrix, the same for a seed.
export function drawHand(seed: number, deck: Token[], n: number): number[] {
  const r = rng(hashStr(seed + '/deck')), idx = deck.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, Math.min(n, deck.length));
}

// Puts the hand's tokens on the cells of their code: port tokens first, on the first end of the last pairs.
// Dual tokens bring their second code. Cells without a token of their code stay bare.
export function mapTokens(p: Puzzle, hand: number[], deck: Token[], portToks: number[] = []): Record<string, number> {
  const tok: Record<string, number> = {}, ports = p.ports ?? [];
  ports.slice(ports.length - portToks.length).forEach(([[y, x]], k) => { if (p.grid[y][x] === deck[portToks[k]].code) tok[y + ',' + x] = portToks[k]; });
  const free = new Map<string, number[]>();
  for (const i of hand) if (!portToks.includes(i)) free.set(deck[i].code, [...(free.get(deck[i].code) ?? []), i]);
  p.grid.forEach((row, y) => row.forEach((v, x) => {
    const k = y + ',' + x;
    if (v === BLOCK || k in tok) return;
    const i = free.get(v)?.shift();
    if (i !== undefined) tok[k] = i;
  }));
  for (const [k, i] of Object.entries(tok)) {
    if (deck[i].mods.includes('dual') && deck[i].alt) (p.alt ??= {})[k] = deck[i].alt!;
  }
  return tok;
}

// Uses a ticket before the first pick. An upgrade needs a cell with a token and changes that token for the run
// (Port opens a pair on this board too, when it can); clone and shred mark the chosen free buffer slot instead.
// No slot given (logs from before the choice): a random one, so those saves replay the same.
export function useTicket(b: Board, s: RunState, id: TicketId, cell?: [number, number], slot?: number): boolean {
  const deck = s.deck, at = s.tickets?.indexOf(id) ?? -1;
  if (!deck || at < 0 || b.run.path.length) return false;
  const mod = TICKET_MOD[id], salt = s.seed + '/' + s.loop + '/' + s.section + '/' + s.matrix + '/' + deck.length;
  if (mod) {
    const k = cell?.join(','), i = k === undefined ? undefined : b.puzzle.tok?.[k];
    if (i === undefined || deck[i].mods.includes(mod)) return false;
    const t = deck[i];
    if (mod === 'dual') {
      const other = [...new Set(deck.map((x) => x.code))].filter((c) => c !== t.code);
      t.alt = other[Math.floor(rng(hashStr(salt + '/dual/' + i))() * other.length)];
      (b.puzzle.alt ??= {})[k!] = t.alt;
    }
    t.mods.push(mod);
    if (mod === 'port') openPort(b, cell!, rng(hashStr(salt + '/port/' + i)));
  } else {
    const taken = (b.m.slots ?? []).map((x) => x.i), free = Array.from({ length: b.puzzle.l }, (_, i) => i).filter((i) => !taken.includes(i));
    if (!free.length || (slot !== undefined && !free.includes(slot))) return false;
    (b.m.slots ??= []).push({ i: slot ?? free[Math.floor(rng(hashStr(salt + '/slot/' + taken.length))() * free.length)], t: id as TicketSlot['t'] });
  }
  s.tickets!.splice(at, 1);
  return true;
}

// After a matrix with an upload: clones join the deck, shreds leave it while it stays above the floor with two codes.
export function settleSlots(deck: Token[], slots: TicketSlot[], floor: number) {
  for (const x of slots) if (x.t === 't_clone' && x.tok !== undefined) deck.push({ ...deck[x.tok], mods: [...deck[x.tok].mods], pot: 0 });
  const shred = slots.filter((x) => x.t === 't_shred' && x.tok !== undefined).map((x) => x.tok!).sort((a, b) => b - a);
  for (const i of shred) {
    if (deck.length <= floor || new Set(deck.filter((_, k) => k !== i).map((t) => t.code)).size < 2) continue;
    deck.splice(i, 1);
  }
}

// A Tunnel ticket's pair on the current board: the chosen cell and a random partner (another row and column,
// or the other matrix on a port board) that still leaves the board solvable. None found: the token waits for the next board.
function openPort(b: Board, [r, c]: [number, number], rand: () => number) {
  const p = b.puzzle, ports = p.ports ?? [];
  if (ports.length >= PORT_PAIRS_MAX || partner(p, r, c) || b.ctx.ice.some((id) => NO_PORT_ICE.includes(id))) return;
  const free = p.grid.flatMap((row, y) => row.flatMap((v, x): [number, number][] => (v === BLOCK || partner(p, y, x) || p.belt?.row === y
    || (p.half ? halfOf(p, x) === halfOf(p, c) : y === r || x === c) ? [] : [[y, x]])));
  for (let k = free.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); [free[k], free[j]] = [free[j], free[k]]; }
  for (const q of free.slice(0, 12)) {
    p.ports = [...ports, [[r, c], q]];
    if (canComplete(structuredClone(b.run), p, 20_000)) return;
  }
  p.ports = ports.length ? ports : undefined;
}
