// The run's deck of code tokens: start size, floor, hands, and deals from a bag of codes.
import { describe, expect, it } from 'vitest';
import { deckFloor, drawHand, drawTicket, newDeck, settleSlots, TICKET_ODDS, useTicket, type TicketId } from './deck';
import { BLOCK, generate, hashStr } from './generator';
import { contains, newRun } from './game';
import { buy, COMPANIES, deckCo, planBuf, sections, forSale, slotCost, dealRunMatrix, finishMatrix, newRunState, scoreMatrix, stockShop, sectionMatrix, withDeck, type MatrixCtx, type RunState } from './roguelike';
import { applyPick, cellView, dealBoard, type Board } from './matrix';
import { canComplete } from './solver';

const deckRun = (seed: number, co = 0) => newRunState(seed, co);
// A Contract run saved before the deck joined every run.
const oldRun = (seed: number, co = 0): RunState => ({ ...newRunState(seed, co), deck: undefined, tickets: undefined, shaped: undefined });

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

  it('a short deck in a shaped room: missing codes are bare slots, the shape is one framed wall', () => {
    const size = sectionMatrix(1, [], 4, true); // Loopline Circle Line, a 6×6 ring of 32 cells
    const look = (n: number) => {
      const s = deckRun(1, 4);
      const puzzle = generate(3, { ...size, bag: bagOf(4, 45).filter((_, i) => i % 9 < n / 5) });
      const b = { ...dealBoard(1, s), puzzle } as Board;
      return puzzle.grid.flatMap((row, r) => row.map((_, c) => cellView(b, r, c).cls));
    };
    const count = (v: string[][], k: string) => v.filter((cls) => cls.includes(k)).length;
    const full = look(45), short = look(25);
    expect([count(full, 'void'), count(full, 'bare')]).toEqual([4, 0]);
    expect([count(short, 'void'), count(short, 'bare')]).toEqual([4, 7]);
    expect(short[2 * 6 + 2]).toEqual(expect.arrayContaining(['void', 'wt', 'wl']));
    expect(short[2 * 6 + 2]).not.toContain('wr');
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

describe('run deals from the deck', () => {
  it('a run starts with the company deck and no tickets', () => {
    const s = deckRun(1);
    expect([s.deck!.length, s.tickets]).toEqual([60, []]);
  });

  it('every non-hole cell of a run deal carries a token of its own code', () => {
    for (let sd = 1; sd <= 10; sd++) {
      const s = { ...deckRun(2), section: 2 }, p = dealRunMatrix(sd, s);
      for (const [k, i] of Object.entries(p.tok!)) { const [r, c] = k.split(',').map(Number); expect(s.deck![i].code).toBe(p.grid[r][c]); }
      expect(Object.keys(p.tok!).length).toBe(p.grid.flat().filter((v) => v !== BLOCK).length);
      expect(new Set(Object.values(p.tok!)).size).toBe(Object.keys(p.tok!).length);
    }
  });

  it('a port token sits on a port end, a Dual token keeps its second code', () => {
    const s = { ...deckRun(4), section: 1 };
    s.deck = s.deck!.map((t) => ({ ...t, mods: [...t.mods] }));
    for (const t of s.deck) if (t.code === s.deck[0].code) { t.mods.push('port'); }
    s.deck[1].mods = ['dual']; s.deck[1].alt = s.deck.find((t) => t.code !== s.deck![1].code)!.code;
    const p = dealRunMatrix(3, s);
    expect(p.ports!.length).toBeGreaterThan(0);
    const [[r, c]] = p.ports!.at(-1)!;
    expect(s.deck[p.tok![r + ',' + c]].mods).toContain('port');
    for (const [k, i] of Object.entries(p.tok!)) if (s.deck[i].mods.includes('dual')) expect(p.alt![k]).toBe(s.deck[i].alt);
  });

  it('a token with every upgrade keeps them all on the board, second code included', () => {
    const s = deckRun(4);
    s.deck = s.deck!.map((t) => ({ ...t, mods: ['zip', 'dual', 'port', 'sleep', 'keep'] as const, alt: s.deck!.find((x) => x.code !== t.code)!.code })).map((t) => ({ ...t, mods: [...t.mods] }));
    const b = dealBoard(3, s), [r, c] = b.puzzle.ports![0][0], v = cellView(b, r, c);
    expect([v.alt, v.cls.includes('port'), v.tags.includes('zip'), v.pot]).toEqual([s.deck[b.puzzle.tok![r + ',' + c]].alt, true, true, 0]);
    expect(canComplete(newRun(), b.puzzle)).toBe(true);
  });

  it('rooms have no ports or Dual cells of their own; runs from before the deck keep the old rooms', () => {
    COMPANIES.forEach((co, ci) => {
      if (co.dev) return;
      for (const s of [deckRun(1, ci), newRunState(1, ci, undefined, 'rootkit')]) expect(sections(s)).toBe(co.sections);
      co.sections.forEach((x, i) => {
        expect([x.size.ports, x.size.dual]).toEqual([undefined, undefined]);
        for (const sd of [1, 2, 3]) { const p = dealRunMatrix(sd, { ...deckRun(sd, ci), section: i }); expect([p.ports, p.alt, p.targets.every((g) => contains(planBuf(p), g))]).toEqual([undefined, undefined, true]); }
      });
    });
    const old = (id: string) => sections(oldRun(1, COMPANIES.findIndex((c) => c.id === id))).map((x) => [x.name, x.size.n, x.size.ports, x.size.dual, !!x.size.mask]);
    expect(old('ashgrove')[4]).toEqual(['Archive', 5, 2, undefined, false]);
    expect(old('argus').slice(0, 2)).toEqual([['Call Center', 6, 1, undefined, false], ['Switching', 5, 2, undefined, false]]);
    expect(old('loopline').map((x) => [x[2], x[3]])).toEqual([[undefined, undefined], [1, undefined], [1, undefined], [2, undefined], [undefined, 2]]);
  });

  it('a Deck run from before today restarts its matrix only in the two rooms that changed', () => {
    const at = (section: number): RunState => ({ ...deckRun(1, COMPANIES.findIndex((c) => c.id === 'argus')), section, shaped: true }), sw = at(1), soc = at(3), deck = sw.deck;
    expect([withDeck(sw), sw.shaped, sw.deck === deck, withDeck(sw)]).toEqual([true, 2, true, false]);
    expect([withDeck(soc), soc.shaped]).toEqual([false, 2]);
  });

  it('a port token is an ordinary token where ports cannot go', () => {
    const s: RunState = { ...deckRun(3), section: 2, patches: [{ ice: 'firewall', room: 2, loop: 0 }] };
    s.deck = s.deck!.map((t) => ({ ...t, mods: ['port'] }));
    for (let sd = 1; sd <= 10; sd++) expect(dealRunMatrix(sd, s).ports ?? []).toEqual([]);
  });

  it('every room of every company deals from a full, a floor-sized, an all-port and a one-code-heavy deck', () => {
    COMPANIES.forEach((co, ci) => co.sections.forEach((_, sec) => {
      const own = deckCo(deckRun(1, ci)), full = newDeck(own), decks = [full, full.slice(0, deckFloor(own)), full.map((t) => ({ ...t, mods: ['port' as const] })),
        [...full.filter((t) => t.code === co.codes[0]), ...co.codes.slice(1).map((code) => ({ code, mods: [] }))]];
      for (const deck of decks) for (const sd of [1, 2]) {
        const s: RunState = { ...deckRun(sd, ci), section: sec, deck, loop: sd - 1 }, p = dealRunMatrix(sd, s);
        for (const [k, i] of Object.entries(p.tok!)) { const [r, c] = k.split(',').map(Number); expect(deck[i].code).toBe(p.grid[r][c]); }
      }
    }));
  });

  it('every new run has a deck; a Contract run from before it stays classic: no tickets, rack slots at full price', () => {
    const c = oldRun(1), d = deckRun(1);
    expect(forSale(d)).toEqual(forSale(c)); // tickets have their own place, never the shelf
    expect([slotCost(c), slotCost(d), slotCost(newRunState(1, 0, undefined, 'rootkit'))]).toEqual([3, 2, 2]);
    expect([dealRunMatrix(7, c).tok, !!dealRunMatrix(7, d).tok]).toEqual([undefined, true]);
  });

  it('an old Rootkit save gets a fresh deck and says so; a Contract save and a new one are left alone', () => {
    const old = { ...newRunState(5, 0, undefined, 'rootkit'), shaped: undefined } as RunState;
    expect([withDeck(deckRun(5)), withDeck(oldRun(5))]).toEqual([false, false]);
    delete old.deck; delete (old as Partial<RunState>).tickets;
    expect([withDeck(old), old.deck!.length, old.tickets]).toEqual([true, 60, []]);
    expect(withDeck(old)).toBe(false);
  });
});

describe('upgraded tokens on the board', () => {
  const ctxOf = (b: Board): MatrixCtx => ({ buf: b.run.buffer, path: b.run.path, targets: b.puzzle.targets, l: b.puzzle.l, n: b.puzzle.grid.length, worth: b.m.worth, tok: b.puzzle.tok });
  const setup = (seed = 1) => { const s = deckRun(seed), b = dealBoard(seed, s); return { s, b, tokAt: ([r, c]: [number, number]) => b.puzzle.tok![r + ',' + c] }; };
  const playRoute = (b: Board) => { for (const [r, c] of b.puzzle.path!) applyPick(b, r, c); };

  it('a compressed pick does not use a buffer slot', () => {
    const { s, b, tokAt } = setup(), [first] = b.puzzle.path!, l = b.puzzle.l;
    s.deck![tokAt(first)].mods.push('zip');
    expect(cellView(b, ...first).tags).toContain('zip');
    applyPick(b, ...first);
    expect([b.puzzle.l, b.run.buffer.length]).toEqual([l + 1, 1]);
  });

  it('a sleeper on the route pays its pot plus 2 per pick, then empties', () => {
    const { s, b, tokAt } = setup(2), cell = b.puzzle.path![1], i = tokAt(cell);
    Object.assign(s.deck![i], { mods: ['sleep'], pot: 10 });
    expect(cellView(b, ...cell).pot).toBe(10);
    playRoute(b);
    const n = b.run.path.length;
    expect(scoreMatrix(ctxOf(b), s).deck).toEqual({ flat: 10 + 2 * n });
    finishMatrix(s, ctxOf(b), false);
    expect(s.deck![i].pot).toBe(0);
  });

  it('a keepalive token gives +0.2 boost while on the board and not picked; tokens add up', () => {
    const { s, b, tokAt } = setup(), path = b.puzzle.path!, on = new Set(path.map((p) => p.join(',')));
    const off = Object.entries(b.puzzle.tok!).filter(([k]) => !on.has(k)).map(([, i]) => i);
    for (const [r, c] of path) applyPick(b, r, c);
    const plain = scoreMatrix(ctxOf(b), s);
    s.deck![off[0]].mods.push('keep'); s.deck![off[1]].mods.push('keep'); s.deck![tokAt(path[0])].mods.push('keep');
    const sc = scoreMatrix(ctxOf(b), s);
    expect([sc.deck, +(sc.boost - plain.boost).toFixed(2)]).toEqual([{ boost: 0.4 }, 0.4]);
    expect(sc.total).toBeGreaterThan(plain.total);
  });

  it('a sleeper left alone grows 2 per pick', () => {
    const { s, b } = setup(3), onBoard = new Set(Object.values(b.puzzle.tok!));
    const i = s.deck!.findIndex((_, k) => !onBoard.has(k));
    s.deck![i].mods.push('sleep');
    playRoute(b);
    finishMatrix(s, ctxOf(b), false);
    expect(s.deck![i].pot).toBe(2 * b.run.path.length);
  });
});

describe('tickets', () => {
  const ctxOf = (b: Board): MatrixCtx => ({ buf: b.run.buffer, path: b.run.path, targets: b.puzzle.targets, l: b.puzzle.l, n: b.puzzle.grid.length, worth: b.m.worth, tok: b.puzzle.tok, slots: b.m.slots });
  const setup = (seed = 1) => { const s = deckRun(seed), b = dealBoard(seed, s); return { s, b }; };
  const playRoute = (b: Board) => { for (const [r, c] of b.puzzle.path!) applyPick(b, r, c); };

  it('a ticket goes to the stash, at most 3, money kept when full', () => {
    const s = { ...deckRun(1), credits: 20, shelf: [] as never[] };
    const take = (id: TicketId) => { s.ticket = id; return buy(s, id); };
    expect([take('t_clone'), s.ticket, buy(s, 't_clone')]).toEqual([true, undefined, false]); // sold: gone until the next shop
    expect([take('t_shred'), take('t_zip')]).toEqual([true, true]);
    expect([s.tickets, s.credits, s.items]).toEqual([['t_clone', 't_shred', 't_zip'], 17, []]);
    expect([take('t_dual'), s.credits, s.ticket]).toEqual([false, 17, 't_dual']);
  });

  it('a shop sells one ticket next to the shelf; a reroll brings another kind, none once it is sold', () => {
    const s = { ...deckRun(3), credits: 20 }, c = { ...oldRun(3), credits: 20 };
    stockShop(s); stockShop(c);
    expect([c.ticket, s.shelf.length, s.shelf.some((id) => id.startsWith('t_'))]).toEqual([undefined, c.shelf.length, false]);
    const first = s.ticket!;
    stockShop(s, true);
    expect(s.ticket).toBeTruthy();
    expect(s.ticket).not.toBe(first);
    expect(buy(s, s.ticket!)).toBe(true);
    stockShop(s, true);
    expect(s.ticket).toBeUndefined();
  });

  it('the strongest tickets come up less often', () => {
    const n: Record<string, number> = {}, N = 5800;
    for (let i = 0; i < N; i++) { const id = drawTicket((i + 0.5) / N); n[id] = (n[id] ?? 0) + 1; }
    expect(Object.keys(n).length).toBe(Object.keys(TICKET_ODDS).length);
    expect([n.t_port, n.t_zip, n.t_dual, n.t_clone, n.t_keep]).toEqual([600, 600, 600, 1000, 1000]);
  });

  it('tickets work only before the first pick', () => {
    const { s, b } = setup(); s.tickets = ['t_clone'];
    applyPick(b, ...b.puzzle.path![0]);
    expect([useTicket(b, s, 't_clone'), s.tickets]).toEqual([false, ['t_clone']]);
  });

  it('an upgrading ticket changes the token under the chosen cell for the rest of the run', () => {
    const { s, b } = setup(2), cell = b.puzzle.path![0], i = b.puzzle.tok![cell.join(',')];
    s.tickets = ['t_zip', 't_dual'];
    expect(useTicket(b, s, 't_zip', cell)).toBe(true);
    expect(useTicket(b, s, 't_dual', cell)).toBe(true);
    expect([s.deck![i].mods, s.tickets, b.puzzle.alt![cell.join(',')]]).toEqual([['zip', 'dual'], [], s.deck![i].alt]);
    expect(s.deck![i].alt).not.toBe(s.deck![i].code);
  });

  it('a Tunnel ticket opens a port pair on this board: the chosen cell and a random partner', () => {
    for (let sd = 1; sd <= 8; sd++) {
      const { s, b } = setup(sd), cell = b.puzzle.path![1], before = b.puzzle.ports?.length ?? 0;
      s.tickets = ['t_port'];
      expect(useTicket(b, s, 't_port', cell)).toBe(true);
      const [a, q] = b.puzzle.ports!.at(-1)!;
      expect([b.puzzle.ports!.length, a]).toEqual([before + 1, cell]);
      expect(q[0] !== cell[0] && q[1] !== cell[1] && b.puzzle.grid[q[0]][q[1]] !== BLOCK).toBe(true);
      expect(canComplete(newRun(), b.puzzle)).toBe(true);
    }
  });

  it('clone copies and shred removes the token in the marked slot, only after an upload', () => {
    for (const [id, dn] of [['t_clone', 1], ['t_shred', -1]] as const) {
      const { s, b } = setup(3); s.tickets = [id];
      expect(useTicket(b, s, id)).toBe(true);
      const slot = b.m.slots![0], n = s.deck!.length;
      playRoute(b);
      const tok = b.puzzle.tok![b.run.path[slot.i].join(',')];
      expect(slot.tok).toBe(tok);
      finishMatrix(s, ctxOf(b), false);
      expect(s.deck!.length).toBe(n + dn);
    }
    const { s, b } = setup(4); s.tickets = ['t_clone'];
    useTicket(b, s, 't_clone');
    finishMatrix(s, ctxOf(b), true);
    expect(s.deck!.length).toBe(60);
  });

  it('clone and shred mark the slot the player chose, each slot once', () => {
    const { s, b } = setup(6); s.tickets = ['t_clone', 't_shred'];
    expect(useTicket(b, s, 't_clone', undefined, b.puzzle.l)).toBe(false);
    expect(useTicket(b, s, 't_clone', undefined, 2)).toBe(true);
    expect(useTicket(b, s, 't_shred', undefined, 2)).toBe(false);
    expect(useTicket(b, s, 't_shred', undefined, 0)).toBe(true);
    expect([b.m.slots!.map((x) => [x.i, x.t]), s.tickets]).toEqual([[[2, 't_clone'], [0, 't_shred']], []]);
  });

  it('shred never takes the last token of the second-to-last code', () => {
    const deck = [{ code: 'C9', mods: [] }, { code: 'C9', mods: [] }, { code: '4B', mods: [] }];
    settleSlots(deck, [{ i: 0, t: 't_shred', tok: 2 }, { i: 1, t: 't_shred', tok: 1 }], 0);
    expect(deck.map((x) => x.code)).toEqual(['C9', '4B']);
  });

  it('shred stops at the floor', () => {
    const { s, b } = setup(5); s.tickets = ['t_shred'];
    s.deck = s.deck!.slice(0, deckFloor(COMPANIES[0]));
    const b2 = dealBoard(5, s);
    useTicket(b2, s, 't_shred');
    playRoute(b2);
    finishMatrix(s, ctxOf(b2), false);
    expect(s.deck.length).toBe(deckFloor(COMPANIES[0]));
    expect(b).toBeTruthy();
  });
});
