// The run's deck of code tokens: every matrix deals its cells from it; tickets upgrade, clone and shred tokens.
import { cellsOf, hashStr, rng, type Size } from './generator';

// zip: compressed (a pick takes no buffer slot); dual: a second code; port: one end of a port pair; sleep: a pot that grows per pick.
export type Mod = 'zip' | 'dual' | 'port' | 'sleep';
export interface Token { code: string; mods: Mod[]; alt?: string; pot?: number }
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
