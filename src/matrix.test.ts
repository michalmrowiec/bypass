import { describe, expect, it } from 'vitest';
import { COMPANIES, dealRunMatrix, newRunState, type RunState } from './roguelike';
import { BLOCK } from './generator';
import { canComplete } from './solver';
import { newRun, pick, WILD } from './game';
import { applyPick, canPick, cellView, dealBoard, hasMoves, isStuck, jumpReady, lastPick, loopReady, rewind, EMPTY_CTX, emptyItems, type Board, type Ctx } from './matrix';

// 5x5 board with codes 'A'..'Y' in reading order.
const grid = () => Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => String.fromCharCode(65 + r * 5 + c)));
const board = (ctx: Partial<Ctx> = {}, over: Partial<Board> = {}): Board =>
  ({ puzzle: { grid: grid(), targets: [['A', 'B']], l: 4 }, run: newRun(), m: emptyItems(), armed: null, ctx: { ...EMPTY_CTX, ...ctx }, over: false, ...over });
const at = (b: Board, r: number, c: number) => { pick(b.run, b.puzzle, r, c); return b; };

describe('cell rules', () => {
  it('encryption hides codes off the lane', () => {
    const b = board({ ice: ['encryption'] });
    expect(cellView(b, 0, 3).hidden).toBe(false);
    expect(cellView(b, 2, 2)).toMatchObject({ hidden: true, code: 'M' });
    expect(cellView(b, 2, 2).cls).toContain('enc');
  });

  it('encryption keeps lines you picked in readable', () => {
    const b = at(at(board({ ice: ['encryption'] }), 0, 2), 3, 2);
    expect([cellView(b, 0, 4).hidden, cellView(b, 1, 2).hidden, cellView(b, 3, 0).hidden, cellView(b, 4, 4).hidden]).toEqual([false, false, false, true]);
  });

  it('an armed bridge sees the 8 cells around the last pick', () => {
    const b = at(board({ ice: ['encryption'] }), 0, 2);
    b.armed = 'jump';
    expect(cellView(b, 1, 1).hidden).toBe(false);
    expect(cellView(b, 3, 3).hidden).toBe(true);
  });

  it('a shaped board hides only the cells its mask cuts away, ICE ## cells stay on show', () => {
    const g = grid();
    g[1][1] = g[4][4] = BLOCK;
    const b = board({}, { puzzle: { grid: g, targets: [['A', 'B']], l: 4, mask: ['.....', '.....', '.....', '.....', '....#'] } });
    expect(cellView(b, 1, 1).cls).toContain('ice');
    expect(cellView(b, 4, 4).cls).toContain('void');
  });

  it('side door opens every edge before the first pick', () => {
    const b = board({ items: ['sidedoor'] });
    expect([canPick(b, 4, 0), canPick(b, 2, 4), canPick(b, 2, 2)]).toEqual([true, true, false]);
  });

  it('side door on a long 8×4 board opens its real right edge and goes on along that row', () => {
    const g = Array.from({ length: 8 }, (_, r) => Array.from({ length: 8 }, (_, c) => (c < 4 ? 'C' + r + c : BLOCK)));
    const b = board({ items: ['sidedoor'] }, { puzzle: { grid: g, targets: [['C03']], l: 4, mask: Array(8).fill('....####') } });
    expect([canPick(b, 3, 3), canPick(b, 3, 2), canPick(b, 7, 2)]).toEqual([true, false, true]);
    applyPick(b, 3, 3);
    expect([b.run.axis, b.run.idx]).toEqual(['row', 3]);
  });

  describe('side door on an L-shaped board', () => {
    const mask = ['......', '......', '......', '...###', '...###', '...###'];
    const ell = (over: Partial<Board['puzzle']> = {}) => {
      const g = mask.map((row, r) => [...row].map((m, c) => (m === '#' ? BLOCK : 'C' + r + c)));
      return board({ items: ['sidedoor'], daemons: ['corner'] }, { puzzle: { grid: g, targets: [['C03']], l: 4, mask, ...over } });
    };
    const open = (b: Board) => mask.map((row, r) => [...row].map((_, c) => (canPick(b, r, c) ? 'x' : '.')).join(''));

    it('opens the whole outline, not the inner bend', () => {
      expect(open(ell())).toEqual(['xxxxxx', 'x....x', 'x..xxx', 'x.x...', 'x.x...', 'xxx...']);
    });

    it('an ICE ## cell makes no new edge', () => {
      const b = ell();
      b.puzzle.grid[1][2] = BLOCK;
      expect([canPick(b, 1, 1), canPick(b, 1, 3), canPick(b, 2, 2)]).toEqual([false, false, false]);
    });

    it('its corners free the row and the column, an inner right edge goes on along its row', () => {
      for (const [r, c] of [[2, 5], [5, 2]]) {
        const b = ell();
        applyPick(b, r, c);
        expect(b.run.free).toEqual([r, c]);
      }
      const b = ell();
      applyPick(b, 3, 2);
      expect([b.run.free, b.run.axis, b.run.idx]).toEqual([undefined, 'row', 3]);
    });

    it('a port on an edge leads on from its partner', () => {
      const corner = ell({ ports: [[[1, 2], [2, 5]]] }), side = ell({ ports: [[[1, 5], [4, 1]]] });
      applyPick(corner, 2, 5);
      expect(corner.run.free).toEqual([1, 2]);
      applyPick(side, 1, 5);
      expect([side.run.axis, side.run.idx]).toEqual(['row', 4]);
    });

    it('marks the five outer corners for the Corner daemon', () => {
      const b = ell(), marked: string[] = [];
      mask.forEach((row, r) => [...row].forEach((_, c) => { if (cellView(b, r, c).cls.includes('corner')) marked.push(r + ',' + c); }));
      expect(marked).toEqual(['0,0', '0,5', '2,5', '5,0', '5,2']);
    });
  });

  it('mux opens the row and column of the last pick', () => {
    const b = at(board(), 0, 2);
    expect(canPick(b, 0, 4)).toBe(false);
    b.armed = 'mux';
    expect([canPick(b, 0, 4), canPick(b, 3, 3)]).toEqual([true, false]);
  });

  it('a wildcard cannot go on the repeater cell', () => {
    const b = board({}, { armed: 'wild' });
    b.m.rep = [1, 1];
    expect([canPick(b, 1, 1), canPick(b, 2, 3)]).toEqual([false, true]);
  });

  it('a burning cell shows the moves left and is closed', () => {
    const b = board();
    b.run.burn = 2;
    at(b, 0, 2);
    expect(cellView(b, 1, 2)).toMatchObject({ burnLeft: 2 });
    expect(canPick(b, 1, 2)).toBe(false);
  });

  it('a board outside a run shows plain cells', () => {
    const b = board();
    b.puzzle.grid[1][1] = BLOCK;
    expect(cellView(b, 1, 1).cls).toEqual(['ice']);
    expect(cellView(b, 0, 0)).toEqual({ code: 'A', hidden: false, cls: ['lane'], tags: [] });
  });
});

const BOSS = COMPANIES[0].sections.length - 1;
const st = (over: Partial<RunState> = {}): RunState => ({ ...newRunState(3), section: BOSS, ...over });

describe('dealBoard', () => {
  it('is deterministic for a seed and run state', () => {
    const s = st({ items: ['repeater', 'wildcard1', 'datanode'], ice: 'honeypot' });
    expect(dealBoard(11, s)).toEqual(dealBoard(11, s));
  });

  it('matches the old dealRunMatrix grid when no item reshapes it', () => {
    expect(dealBoard(7, st()).puzzle).toEqual(dealRunMatrix(7, st()));
  });

  it('arms one-shot tools from the rack', () => {
    const b = dealBoard(5, st({ items: ['bridge', 'mux', 'rewind'] }));
    expect([b.m.jump, b.m.mux, b.m.rewind, b.m.loop]).toEqual([true, true, true, false]);
  });

  it('places the honeypot only under Honeypot ICE', () => {
    expect(dealBoard(5, st({ ice: 'honeypot' })).m.trap).toBeDefined();
    expect(dealBoard(5, st()).m.trap).toBeUndefined();
  });
});

describe('pick rules', () => {
  it('the repeater cell puts its code in twice', () => {
    const b = board();
    b.m.rep = [0, 1];
    applyPick(b, 0, 1);
    expect(b.run.buffer).toEqual(['B', 'B']);
  });

  it('the repeater skips the second code on a full buffer', () => {
    const b = board();
    b.m.rep = [0, 1];
    b.puzzle.l = 1;
    applyPick(b, 0, 1);
    expect(b.run.buffer).toEqual(['B']);
  });

  it('a wildcard places ** without a move', () => {
    const b = board({}, { armed: 'wild' });
    b.m.wild = true;
    expect(applyPick(b, 2, 2)).toBe('placed');
    expect([b.run.path.length, b.puzzle.grid[2][2], b.m.wild, b.armed]).toEqual([0, WILD, false, null]);
  });

  it('bridge v1.0 reaches only the 8 cells around the last pick, v2.0 the whole matrix', () => {
    const b = at(board({ items: ['bridge'] }), 0, 2);
    b.armed = 'jump';
    expect([canPick(b, 1, 1), canPick(b, 1, 3), canPick(b, 3, 3)]).toEqual([true, true, false]);
    expect(jumpReady({ ...board({ items: ['bridge'] }), m: { ...emptyItems(), jump: true } })).toBe(false);
    const far = at(board({ items: ['bridge2'] }), 0, 2);
    far.armed = 'jump';
    expect(canPick(far, 3, 3)).toBe(true);
  });

  it('a bridge v1.0 with no free neighbour is no move left', () => {
    const b = at(board({ items: ['bridge'] }), 0, 2);
    b.m.jump = true;
    expect(hasMoves(b)).toBe(true);
    for (const [r, c] of [[0, 1], [0, 3], [1, 1], [1, 2], [1, 3]]) b.puzzle.grid[r][c] = BLOCK;
    expect(hasMoves(b)).toBe(false);
  });

  it('a bridge off the lane records a jump', () => {
    const b = board({ items: ['bridge2'] }, { armed: 'jump' });
    b.m.jump = true;
    expect(applyPick(b, 3, 3)).toBe('picked');
    expect([b.m.jumps, b.m.jump, b.m.tools]).toEqual([[0], false, true]);
  });

  it('an unused rewind keeps a dead end open', () => {
    const b = board();
    b.puzzle.targets = [['Z', 'Z']];
    b.m.rewind = true;
    applyPick(b, 0, 0);
    expect(isStuck(b, true)).toBe(false);
    expect(hasMoves(b)).toBe(true);
    b.m.rewind = false;
    expect(isStuck(b, true)).toBe(true);
  });

  it('rewinding a mux pick does not give the mux back', () => {
    const b = board();
    b.m.rewind = true;
    applyPick(b, 0, 2);
    b.armed = 'mux';
    b.m.mux = true;
    applyPick(b, 0, 4);
    rewind(b);
    expect([b.run.free, b.run.axis, b.run.idx, b.m.mux]).toEqual([undefined, 'col', 2, false]);
  });

  it('rewind frees the last cell and adds a slot, once', () => {
    const b = board();
    b.m.rewind = true;
    applyPick(b, 0, 0);
    expect(rewind(b)).toBe(true);
    expect([b.run.used.has('0,0'), b.run.axis, b.run.idx, b.puzzle.l]).toEqual([false, 'row', 0, 5]);
    expect(rewind(b)).toBe(false);
  });

  it('a ** cell is single-use: rewind keeps it spent, loopback cannot reach it', () => {
    const b = board();
    b.puzzle.grid[0][0] = WILD;
    b.m.rewind = true;
    applyPick(b, 0, 0);
    expect(rewind(b)).toBe(true);
    expect([b.run.used.has('0,0'), canPick(b, 0, 0)]).toEqual([true, false]);
    b.armed = 'loop';
    expect(canPick(b, 0, 0)).toBe(false);
  });

  it('after a rewind the last pick is the one before, until the next pick', () => {
    const b = board();
    b.m.rewind = true;
    applyPick(b, 0, 2);
    applyPick(b, 3, 2);
    rewind(b);
    expect([lastPick(b), b.m.kept]).toEqual([[0, 2], 1]);
    applyPick(b, 4, 2);
    expect(lastPick(b)).toEqual([4, 2]);
  });
});

describe('port boards', () => {
  // Two 3×3 matrices; port pair (0,1) in A with (2,4) in B.
  const ported = (items: Ctx['items'], m: Partial<Board['m']>): Board => ({
    puzzle: { grid: Array.from({ length: 3 }, (_, r) => Array.from({ length: 6 }, (_, c) => String.fromCharCode(65 + r * 6 + c))), targets: [['A', 'Z']], l: 6, half: 3, ports: [[[0, 1], [2, 4]]] },
    run: newRun(), m: { ...emptyItems(), ...m }, armed: null, ctx: { ...EMPTY_CTX, items }, over: false,
  });

  it('Bridge v1.0 after a port reaches around the partner', () => {
    const b = ported(['bridge'], { jump: true });
    applyPick(b, 0, 1);
    b.armed = 'jump';
    expect([canPick(b, 1, 5), canPick(b, 1, 0)]).toEqual([true, false]);
  });

  it('Loopback v1.0 goes back through the port it came through, to the port itself', () => {
    const b = ported(['loopback1'], { loop: true });
    applyPick(b, 0, 1); // into B: column 4
    b.armed = 'loop';
    expect(canPick(b, 0, 1)).toBe(true);
    applyPick(b, 0, 1);
    expect(b.run.buffer).toEqual(['B', 'B']);
    expect([canPick(b, 0, 2), canPick(b, 0, 4), canPick(b, 1, 4)]).toEqual([true, false, false]);
  });

  it('after going back through a port you stand on it: Bridge v1.0 reaches around it, not its partner', () => {
    const b = ported(['loopback1', 'bridge'], { loop: true, jump: true });
    applyPick(b, 0, 1);
    b.armed = 'loop';
    applyPick(b, 0, 1);
    b.armed = 'jump';
    expect([canPick(b, 1, 0), canPick(b, 1, 5)]).toEqual([true, false]);
  });

  it('Mux after a port takes the lines through the partner, in its matrix', () => {
    const b = ported(['mux'], { mux: true });
    applyPick(b, 0, 1);
    b.armed = 'mux';
    expect([canPick(b, 2, 3), canPick(b, 0, 2), canPick(b, 2, 0)]).toEqual([true, false, false]);
  });

  it('the solver sees Loopback v1.0 back through a port', () => {
    const p = { ...ported([], {}).puzzle, targets: [['B', 'B', 'C']], l: 3 };
    expect(canComplete(newRun(), p, Infinity, { loop: true })).toBe(true);
    expect(canComplete(newRun(), p, Infinity)).toBe(false);
  });

  it('Rewind takes a port pick back to the lane in the first matrix', () => {
    const b = ported(['rewind'], { rewind: true });
    applyPick(b, 0, 1);
    expect(rewind(b)).toBe(true);
    expect([canPick(b, 0, 2), canPick(b, 0, 4), canPick(b, 1, 4)]).toEqual([true, false, false]);
  });
});

describe('tool readiness', () => {
  it('Loopback is not ready while the only used cell is a spent **', () => {
    const b = board({ items: ['loopback1'] }, { m: { ...emptyItems(), loop: true } });
    b.puzzle.grid[0][0] = WILD;
    applyPick(b, 0, 0);
    expect([loopReady(b), hasMoves(b)]).toEqual([false, false]);
    applyPick(b, 1, 0);
    expect(loopReady(b)).toBe(true);
  });
});

describe('Solder joints', () => {
  it('marks touching picks and packed cells only with a Solder family daemon', () => {
    const route: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const view = (daemons: Ctx['daemons']) => { const b = board({ daemons }); route.forEach(([r, c]) => at(b, r, c)); b.puzzle.grid[0][2] = BLOCK; return (r: number, c: number) => cellView(b, r, c); };
    const on = view(['solder']), off = view(['crawler']);
    expect([on(0, 0).tags, on(0, 1).tags, on(1, 0).tags, on(1, 1).tags]).toEqual([['jr', 'jd'], ['jr', 'jd', 'pk'], ['jr'], []]);
    expect(off(0, 0).tags).toEqual([]);
    const defrag = view(['defrag']); // 2 neighbours show faintly only with Defrag
    expect([defrag(0, 0).tags, defrag(0, 1).tags]).toEqual([['jr', 'jd', 'pk2'], ['jr', 'jd', 'pk']]);
  });
});
