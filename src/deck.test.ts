// The run's deck of code tokens: start size, floor, hands, and deals from a bag of codes.
import { describe, expect, it } from 'vitest';
import { deckFloor, drawHand, newDeck } from './deck';
import { BLOCK, generate, hashStr } from './generator';
import { newRun } from './game';
import { COMPANIES, sectionMatrix } from './roguelike';
import { canComplete } from './solver';

describe('deck model', () => {
  it('starts with ⌈max board / 5⌉ + 2 of each code', () => {
    const [k, m] = COMPANIES;
    expect([newDeck(k).length, newDeck(m).length]).toEqual([60, 75]);
    expect(new Set(newDeck(k).map((t) => t.code))).toEqual(new Set(k.codes));
  });

  it('the floor is 80% of the biggest board', () => expect([deckFloor(COMPANIES[0]), deckFloor(COMPANIES[1])]).toEqual([40, 52]));

  it('draws the same hand for a seed, without repeats', () => {
    const d = newDeck(COMPANIES[0]), h = drawHand(7, d, 49);
    expect([h.length, new Set(h).size, drawHand(7, d, 49)]).toEqual([49, 49, h]);
    expect(drawHand(7, d.slice(0, 40), 49).length).toBe(40);
  });
});

describe('generator with a bag of codes', () => {
  const kest = sectionMatrix(2, [], 0); // Kestrel Server Room 7×7
  const bagOf = (co: number, n: number) => newDeck(COMPANIES[co]).slice(0, n).map((t) => t.code);

  it('a full bag puts exactly the hand on the board', () => {
    for (let s = 1; s <= 10; s++) {
      const bag = bagOf(0, 49), p = generate(s, { ...kest, bag });
      expect(p.grid.flat().sort()).toEqual([...bag].sort());
      expect(canComplete(newRun(), p)).toBe(true);
    }
  });

  it('a short bag leaves holes off the route, never a whole empty row or column', () => {
    for (let s = 1; s <= 20; s++) {
      const p = generate(s, { ...sectionMatrix(3, [], 1), bag: bagOf(1, 52) }); // Meridian Records 8×8
      expect(p.grid.flat().filter((v) => v === BLOCK).length).toBe(12);
      expect(p.path!.every(([r, c]) => p.grid[r][c] !== BLOCK)).toBe(true);
      expect(p.grid.every((row) => row.some((v) => v !== BLOCK))).toBe(true);
      expect(p.grid[0].every((_, c) => p.grid.some((row) => row[c] !== BLOCK))).toBe(true);
      expect(canComplete(newRun(), p)).toBe(true);
    }
  });

  it('holes show as missing cells, a Firewall row stays ICE', () => {
    const p = generate(2, { ...kest, block: ['row', 3], bag: bagOf(0, 40) });
    expect(p.mask![3]).toBe('.......');
    expect(p.mask!.join('').split('#').length - 1).toBe(49 - 7 - 40);
  });

  it('a lopsided bag still deals', () => {
    const bag = [...Array(50).fill('C9'), '4B', '7F'];
    expect(generate(1, { ...kest, bag }).targets.length).toBe(kest.lens.length);
  });

  it('port codes sit on one end of the extra pairs', () => {
    for (let s = 1; s <= 10; s++) {
      const p = generate(s, { ...kest, ports: 1, solo: true, bag: bagOf(0, 49), portCodes: ['E5'] });
      const [[r, c]] = p.ports![0];
      expect(p.grid[r][c]).toBe('E5');
      expect(canComplete(newRun(), p)).toBe(true);
    }
  });

  it('without a bag the deal is the same as before', () => {
    expect([9, 3, 17].map((s) => hashStr(JSON.stringify(generate(s, kest))))).toEqual([3059501283, 121005625, 1004882765]);
  });
});
