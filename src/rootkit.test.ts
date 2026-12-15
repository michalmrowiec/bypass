// Rootkit mode in the run: the service on a real board, its score, the server in the rack.
import { describe, expect, it } from 'vitest';
import { applyPick, dealBoard, EMPTY_CTX, emptyItems, endService, isStuck, playStep, svcAtEnd, type Board } from './matrix';
import { buy, canSell, COMPANIES, finishMatrix, forSale, newRunState, nextSection, nextServer, quota, RACK_MAX, rackFull, scoreMatrix, slotCost, unitsOf, usedSlots, type ItemId, type MatrixCtx, type RunState } from './roguelike';
import { newRun } from './game';
import { EXAMPLES, mkStack, newSvcState, numberCounters, type Service } from './service';

const svcOf = (...stacks: Service['stacks']): Service => numberCounters({ stacks, links: [] });
// 5x5 board with codes 'A'..'Y' in reading order; the first pick is in the top row, the next one in its column.
const board = (svc: Service, targets: string[][], l = 5): Board => ({
  puzzle: { grid: Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => String.fromCharCode(65 + r * 5 + c))), targets, l },
  run: newRun(), m: { ...emptyItems(), worth: targets.map(() => 10), svc: newSvcState() }, armed: null, ctx: { ...EMPTY_CTX, svc: { service: svc, cap: 100 } }, over: false,
});
const picks = (b: Board, ...cells: [number, number][]) => { for (const [r, c] of cells) applyPick(b, r, c); return b.m.svc!; };
const ctxOf = (b: Board, dc = false): MatrixCtx => ({ buf: b.run.buffer, path: b.run.path, targets: b.puzzle.targets, l: b.puzzle.l, n: 5, worth: b.m.worth, svc: svcAtEnd(b, dc) });
const open = () => svcOf(mkStack(0, 0, [['on_all'], ['goon']]));
const rootkit = (over: Partial<RunState> = {}): RunState => ({ ...newRunState(1, 1, undefined, 'rootkit'), ...over });

describe('service on the board', () => {
  it('a pick fires pick, then upload, then every target', () => {
    const svc = svcOf(mkStack(0, 0, [['on_all'], ['boost']]), mkStack(0, 10, [['on_up'], ['data']]), mkStack(0, 20, [['on_pick'], ['if_len'], ['add', { v: '1' }]]));
    const s = picks(board(svc, [['A', 'F']]), [0, 0], [1, 0]);
    expect(s.lines.map((l) => l.text)).toEqual(['R1 += 1 → 1', '+5 data', '+0.1 boost']);
  });

  it('counts the move from where you stand; the first pick is not a move', () => {
    const svc = svcOf(mkStack(0, 0, [['on_pick'], ['if_empty'], ['add', { v: 'move length' }]]));
    const s = picks(board(svc, [['Z', 'Z']]), [0, 0], [3, 0], [3, 2]);
    expect(Object.values(s.vals)).toEqual([5]);
  });

  it('two targets in one pick upload one after the other', () => {
    const svc = svcOf(mkStack(0, 0, [['on_up'], ['if_up', { n: '2+ targets' }], ['data']]));
    expect(picks(board(svc, [['A', 'F'], ['F']]), [0, 0], [1, 0]).data).toBe(5);
  });

  it('keep picking holds the matrix open until the buffer is full or no move is left', () => {
    const plain = board(svcOf(), [['A', 'F']], 4);
    picks(plain, [0, 0], [1, 0]);
    expect(isStuck(plain, true)).toBe(true);
    const full = board(open(), [['A', 'F']], 4);
    picks(full, [0, 0], [1, 0]);
    expect(isStuck(full, true)).toBe(false);
    picks(full, [1, 3]);
    expect(isStuck(full, true)).toBe(false);
    picks(full, [4, 3]);
    expect(isStuck(full, true)).toBe(true);
    const walled = board(open(), [['A', 'F']]);
    picks(walled, [0, 0], [1, 0]);
    for (let c = 1; c < 5; c++) walled.run.used.add('1,' + c);
    expect(isStuck(walled, true)).toBe(true);
  });

  it('a dead end runs its hook once, and keep picking under it holds the matrix open', () => {
    const tg = [['A', 'F'], ['Y', 'B']];
    const paid = board(svcOf(mkStack(0, 0, [['on_stuck'], ['data']])), tg, 4);
    expect([picks(paid, [0, 0], [1, 0]).data, isStuck(paid, true)]).toEqual([5, true]);
    expect(picks(paid, [1, 3]).data).toBe(5);
    const held = board(svcOf(mkStack(0, 0, [['on_stuck'], ['goon']])), tg, 4);
    picks(held, [0, 0], [1, 0]);
    expect(isStuck(held, true)).toBe(false);
    const done = board(svcOf(mkStack(0, 0, [['on_stuck'], ['data']])), [['A', 'F']], 4);
    expect(picks(done, [0, 0], [1, 0]).data).toBe(0); // every target in: no dead end
  });

  it('the live score shows the ending without playing it', () => {
    const b = board(svcOf(mkStack(0, 0, [['on_end'], ['data']]), mkStack(0, 10, [['on_dc'], ['boost']])), [['A', 'F'], ['X', 'X']]);
    picks(b, [0, 0], [1, 0]);
    expect(svcAtEnd(b, false)).toMatchObject({ data: 5, boost: 0 });
    expect(svcAtEnd(b, true)).toMatchObject({ data: 5, boost: 0.1 });
    expect(b.m.svc).toMatchObject({ data: 0, boost: 0, lines: [] });
    endService(b, true);
    expect(svcAtEnd({ ...b, over: true }, true)).toMatchObject({ data: 5, boost: 0.1 });
  });

  it('a script on a copy of the board leaves the real service alone', () => {
    const b = board(svcOf(mkStack(0, 0, [['on_up'], ['data']])), [['A']]);
    const copy = { ...b, puzzle: structuredClone(b.puzzle), run: structuredClone(b.run), m: structuredClone(b.m) };
    playStep(copy, [0, 0]);
    expect([copy.m.svc!.data, b.m.svc!.data]).toEqual([5, 0]);
  });
});

describe('service in the run', () => {
  it('adds data and boost to the score, and nothing without an upload', () => {
    const b = board(svcOf(mkStack(0, 0, [['on_end'], ['data'], ['boost']])), [['A', 'F'], ['X', 'X']]);
    const s = rootkit();
    expect(scoreMatrix(ctxOf(b), s).total).toBe(0);
    picks(b, [0, 0], [1, 0]);
    const plain = scoreMatrix({ ...ctxOf(b), svc: undefined }, s), sc = scoreMatrix(ctxOf(b), s);
    expect(sc.svc).toEqual({ flat: 5, boost: 0.1 });
    expect([sc.flat - plain.flat, +(sc.boost - plain.boost).toFixed(2)]).toEqual([5, 0.1]);
  });

  it('a safe reaches the run only when the matrix is scored, and empties with the room', () => {
    const service = EXAMPLES.relay(), s = rootkit({ service });
    const b = board(service, [['A', 'F'], ['X', 'X']]);
    picks(b, [0, 0], [1, 0]);
    endService(b, false);
    expect(s.svcKept).toBeUndefined();
    finishMatrix(s, ctxOf({ ...b, over: true }), false);
    expect(Object.values(s.svcKept!.vals)).toEqual([1]);
    expect(dealBoard(5, s).m.svc!.vals).toEqual(s.svcKept!.vals);
    nextSection(s);
    expect(s.svcKept).toBeUndefined();
  });

  it('knows the last matrix of the room', () => {
    const s = rootkit({ service: EXAMPLES.relay() }), last = () => dealBoard(5, s).ctx.svc!.last;
    expect(last()).toBe(true); // the Reception has one matrix
    nextSection(s);
    const seen = [last()];
    s.scores[s.section].push(1);
    expect([...seen, last()]).toEqual([false, true]);
  });

  it('the same seed deals the same service start, restarts included', () => {
    const s = rootkit({ service: svcOf(mkStack(0, 0, [['on_start'], ['add', { v: 'empty buffer slots' }], ['data']])) });
    expect(dealBoard(5, s).m.svc).toEqual(dealBoard(5, s).m.svc);
    expect(s.svcKept).toBeUndefined();
  });

  it('asks for more data: ×1.5 from the first room, ×10 per iteration', () => {
    const s = rootkit(), base = COMPANIES[s.company].sections[2].quota;
    expect([quota(s, 2), quota({ ...s, loop: 2 }, 2)]).toEqual([Math.round((base * 1.5) / 5) * 5, Math.round((base * 150) / 5) * 5]);
    expect(quota({ ...newRunState(1, 1), loop: 2 }, 2)).toBe(Math.round((base * 6.25) / 5) * 5);
  });

  it('Contract has no service', () => {
    const s = newRunState(1, 1);
    expect([s.mode, s.service, dealBoard(5, s).m.svc, s.rack]).toEqual([undefined, undefined, undefined, 4]);
  });
});

describe('server blade', () => {
  const servers: ItemId[] = ['server1', 'server2', 'server3'];
  it('is sold only in Rootkit, one version up at a time', () => {
    const next = (items: ItemId[]) => nextServer(rootkit({ items }));
    expect([next(['server1']), next(['server2']), next(['server3'])]).toEqual(['server2', 'server3', undefined]);
    const contract = { ...newRunState(1, 1), credits: 50 };
    expect(nextServer(contract)).toBeUndefined();
    expect(buy(contract, 'server2')).toBe(false);
    expect(buy(rootkit({ credits: 50 }), 'server3')).toBe(false);
    expect([...forSale(contract), ...forSale(rootkit())].filter((id) => servers.includes(id))).toEqual([]); // never on the shelf
  });

  it('leaves the same room for modules as Contract: 4 slots at the start, 7 with v1 and v2, 6 with v3', () => {
    const s = rootkit(), contract = newRunState(1, 1);
    expect(s.rack - usedSlots(s)).toBe(4);
    expect(servers.map((id) => RACK_MAX - unitsOf(id))).toEqual([7, 7, 6]);
    expect([0, 1, 2].map((k) => slotCost({ ...s, rack: s.rack + k }))).toEqual([0, 1, 2].map((k) => slotCost({ ...contract, rack: contract.rack + k })));
  });

  it('v3 needs one more free slot and a server cannot be sold', () => {
    const four: ItemId[] = ['buffer1', 'ping', 'glob', 'thumb'];
    const s = rootkit({ items: ['server2', ...four], credits: 50 });
    expect(rackFull(s, 'server3')).toBe(true);
    expect(buy(s, 'server3')).toBe(false);
    s.items = s.items.filter((id) => id !== 'ping');
    expect(buy(s, 'server3')).toBe(true);
    expect(s.items).toContain('server3');
    expect(s.items).not.toContain('server2');
    expect(canSell(s, 'server3')).toBe(false);
  });

  it('the CPU limit follows the server version', () => {
    const caps = servers.map((id) => dealBoard(5, rootkit({ items: [id], service: svcOf() })).ctx.svc!.cap);
    expect(caps).toEqual([40, 60, 100]);
  });

  it('a Rootkit run starts on the first entry of any company', () => {
    for (const [i, co] of COMPANIES.entries()) expect(newRunState(1, i, undefined, 'rootkit').entry).toBe(co.entries[0].id);
  });
});
