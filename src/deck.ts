// The run's deck of code tokens: every matrix deals its cells from it; tickets upgrade, clone and shred tokens.
import { partner } from './game';
import { BLOCK, cellsOf, hashStr, rng, type Puzzle, type Size } from './generator';

// zip: compressed (a pick takes no buffer slot); dual: a second code; port: one end of a port pair; sleep: a pot that grows per pick.
export type Mod = 'zip' | 'dual' | 'port' | 'sleep';
export interface Token { code: string; mods: Mod[]; alt?: string; pot?: number }
export type TicketId = 't_zip' | 't_dual' | 't_port' | 't_sleep' | 't_clone' | 't_shred';
export const SLEEP_DATA = 2, TICKETS_MAX = 3, PORT_PAIRS_MAX = 3;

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
// Dual tokens bring their second code (not on a port). Cells without a token of their code stay bare.
export function mapTokens(p: Puzzle, hand: number[], deck: Token[], portToks: number[] = []): Record<string, number> {
  const tok: Record<string, number> = {}, ports = p.ports ?? [];
  ports.slice(ports.length - portToks.length).forEach(([[y, x]], k) => (tok[y + ',' + x] = portToks[k]));
  const free = new Map<string, number[]>();
  for (const i of hand) if (!portToks.includes(i)) free.set(deck[i].code, [...(free.get(deck[i].code) ?? []), i]);
  p.grid.forEach((row, y) => row.forEach((v, x) => {
    const k = y + ',' + x;
    if (v === BLOCK || k in tok) return;
    const i = free.get(v)?.shift();
    if (i !== undefined) tok[k] = i;
  }));
  for (const [k, i] of Object.entries(tok)) {
    const [y, x] = k.split(',').map(Number);
    if (deck[i].mods.includes('dual') && deck[i].alt && !partner(p, y, x)) (p.alt ??= {})[k] = deck[i].alt!;
  }
  return tok;
}
