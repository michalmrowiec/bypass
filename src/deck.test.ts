// The run's deck of code tokens: start size, floor, hands, and deals from a bag of codes.
import { describe, expect, it } from 'vitest';
import { deckFloor, drawHand, newDeck } from './deck';
import { COMPANIES } from './roguelike';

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
