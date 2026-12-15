import { describe, expect, it } from 'vitest';
import { BLOCKS, EXAMPLES, cleanService, compileRules, cpuOf, fire, keptOf, mkBlock, mkStack, newSvcState, numberCounters, reaches, versionOf, why, type BlockType, type Ev, type Service, type SvcCtx } from './service';

const CODES = ['4B', '7F', 'C9', '1D', 'E5'];
const X: SvcCtx = { code: '4B', len: 1, empty: 3, up: 0 };
type B = [BlockType, Record<string, string>?];
type E = [Ev, Partial<SvcCtx>?];
const st = (...b: B[]) => mkStack(0, 0, b);
const svcOf = (stacks: Service['stacks'], links: Service['links'] = []): Service => numberCounters({ stacks, links });
// Fires the events in order and returns the state.
const play = (svc: Service, evs: E[], cap = 100, s = newSvcState()) => {
  for (const [ev, x] of evs) fire(svc, s, ev, { ...X, ...x }, cap);
  return s;
};

describe('service engine', () => {
  it('runs only the stacks of the event, and nothing without a hook', () => {
    const svc = svcOf([st(['on_up'], ['data']), st(['boost'])]);
    expect(play(svc, [['start'], ['end']])).toMatchObject({ data: 0, boost: 0, lines: [] });
    expect(play(svc, [['upload']])).toMatchObject({ data: 5, boost: 0, lines: [{ text: '+5 data' }] });
  });

  it('a failed condition stops the program and says nothing', () => {
    const svc = svcOf([st(['on_pick'], ['if_code', { a: '7F' }], ['data'])]);
    expect(play(svc, [['pick']])).toMatchObject({ data: 0, lines: [] });
    expect(play(svc, [['pick', { code: '7F' }]]).data).toBe(5);
    expect(play(svc, [['pick', { code: '**' }]]).data).toBe(5);
  });

  it('conditions read the move, the targets and the buffer', () => {
    const hit = (b: B, x: Partial<SvcCtx>) => play(svcOf([st(['on_end'], b, ['data'])]), [['end', x]]).data === 5;
    const [one, two, far] = BLOCKS.if_len.parts.flatMap((p) => (typeof p === 'string' ? [] : p.o as string[]));
    expect([0, 1, 2, 3, 6].map((len) => hit(['if_len', { n: one }], { len }))).toEqual([false, true, false, false, false]);
    expect([1, 2, 3].map((len) => hit(['if_len', { n: two }], { len }))).toEqual([false, true, false]);
    expect([2, 3, 6].map((len) => hit(['if_len', { n: far }], { len }))).toEqual([false, true, true]);
    expect([0, 1, 2].map((up) => hit(['if_up', { n: '0 or 1 targets' }], { up }))).toEqual([true, true, false]);
    expect([1, 2, 3].map((up) => hit(['if_up', { n: '2+ targets' }], { up }))).toEqual([false, true, true]);
    expect([0, 1].map((up) => hit(['if_up', { n: 'no target' }], { up }))).toEqual([true, false]);
    expect([1, 2, 5].map((empty) => hit(['if_empty', { n: '2' }], { empty }))).toEqual([false, true, true]);
  });

  it('an effect fires at most 5 times a matrix, its conditions are not limited', () => {
    const svc = svcOf([st(['on_pick'], ['if_code', { a: '4B' }], ['data'])]);
    const s = play(svc, [...Array.from({ length: 8 }, (): E => ['pick', { code: 'E5' }]), ...Array.from({ length: 7 }, (): E => ['pick'])]);
    expect(s.data).toBe(25);
    expect(s.lines.filter((l) => l.dim)).toHaveLength(1);
  });

  it('double works on the next effect only, also across a condition', () => {
    const svc = svcOf([st(['on_up'], ['amp'], ['if_empty', { n: '1' }], ['data'], ['boost'])]);
    expect(play(svc, [['upload']])).toMatchObject({ data: 10, boost: 0.1 });
  });

  it('a counter lasts a matrix, a safe lasts the room; taking empties the counter', () => {
    const svc = EXAMPLES.relay();
    const [count, safe] = [svc.stacks[0].b[2].id, svc.stacks[1].b[1].id];
    const s = play(svc, [['pick'], ['pick'], ['pick', { len: 2 }], ['end']]);
    expect(s.vals).toEqual({ [count]: 0, [safe]: 2 });
    expect(keptOf(svc, s).vals).toEqual({ [safe]: 2 });
    const next = (last: boolean) => play(svc, [['end', { up: 1, last }]], 100, newSvcState(keptOf(svc, s)));
    expect([next(false).data, next(false).vals[safe], next(true).data, next(true).vals[safe]]).toEqual([0, 2, 4, 0]);
  });

  // Uploads add to R1; "all" runs the given blocks, every one of them wired to R1. Returns the state and the ids of those blocks.
  const spend = (...b: B[]) => {
    const from = st(['on_up'], ['add']), to = st(['on_all'], ...b), ids = to.b.slice(1).map((x) => x.id), r1 = from.b[1].id;
    return { s: play(svcOf([from, to], ids.map((id): [string, string] => [r1, id])), [['upload'], ['upload'], ['upload'], ['all']]), ids, r1 };
  };
  it('a payout uses the points up, after every payout of that moment read them', () => {
    const { s, r1 } = spend(['usedata'], ['use'], ['use']);
    expect(s).toMatchObject({ data: 6, boost: 0.3 });
    expect(s.vals[r1]).toBe(0);
  });
  it('a point is paid or kept, never both: the block that stands higher gets it', () => {
    const a = spend(['usedata'], ['move']), b = spend(['move'], ['usedata']);
    expect([a.s.data, a.s.vals[a.ids[1]] ?? 0, a.s.vals[a.r1]]).toEqual([6, 0, 0]);
    expect([b.s.data, b.s.vals[b.ids[0]], b.s.vals[b.r1]]).toEqual([0, 3, 0]);
  });
  it('a matrix that ends without a target pays nothing and keeps the points', () => {
    const svc = EXAMPLES.clean(), r1 = svc.stacks[0].b[3].id;
    expect(play(svc, [['pick'], ['end', { up: 0 }]])).toMatchObject({ data: 0, vals: { [r1]: 2 } });
  });

  it('+$1 pays once per room, even without an upload', () => {
    const svc = svcOf([st(['on_pick'], ['cash'])]), s = play(svc, [['pick'], ['pick']]);
    expect([s.cash, s.lines.length]).toEqual([1, 1]);
    expect(play(svc, [['pick']], 100, newSvcState(keptOf(svc, s))).cash).toBe(0);
    expect(play(svc, [['pick']]).cash).toBe(1); // a new room starts without the kept state
  });

  it('a counter has no limit', () => {
    const svc = svcOf([st(['on_pick'], ['if_empty'], ['add'])]);
    expect(Object.values(play(svc, Array.from({ length: 8 }, () => ['pick'])).vals)).toEqual([8]);
  });

  it('a reading block without a wire does nothing', () => {
    expect(play(svcOf([st(['on_end'], ['usedata'], ['move'])]), [['end']])).toMatchObject({ data: 0, lines: [] });
  });

  it('bank: empty slots at Disconnect become boost in a later matrix', () => {
    const svc = EXAMPLES.bank();
    const a = play(svc, [['dc', { empty: 4 }], ['end']]);
    expect(a.boost).toBe(0);
    expect(play(svc, [['all']], 100, newSvcState(keptOf(svc, a))).boost).toBe(0.2);
  });

  it('clean: next-cell moves count double and pay at the end', () => {
    const svc = EXAMPLES.clean();
    expect(play(svc, [['pick'], ['pick', { len: 2 }], ['end', { up: 1 }]]).data).toBe(4);
    expect(play(svc, [['pick'], ['pick'], ['pick'], ['end', { up: 1 }]]).data).toBe(12);
  });

  it('keep picking opens the matrix', () => {
    const s = play(svcOf([st(['on_all'], ['goon'])]), [['all']]);
    expect(s.open).toBe(true);
    expect(s.lines[0].text).toContain('keep picking');
    expect(play(svcOf([st(['on_all'], ['goon'])]), [['all', { empty: 0 }]])).toMatchObject({ open: false, lines: [] });
  });

  it('stacks on one hook run from top to bottom, then from the left', () => {
    const low = mkStack(0, 90, [['on_end'], ['data']]), right = mkStack(50, 10, [['on_end'], ['boost']]), left = mkStack(0, 10, [['on_end'], ['add', { v: '1' }]]);
    expect(play(svcOf([low, right, left]), [['end']]).lines.map((l) => l.text)).toEqual(['R1 += 1 → 1 · +0.1 boost · +5 data']);
  });
});

describe('service CPU', () => {
  it('each copy of a block costs half more', () => {
    expect(cpuOf(svcOf([st(['on_up'], ['add'])]))).toBe(6);
    expect(cpuOf(svcOf([st(['on_up'], ['add'], ['add'], ['add'])]))).toBe(2 + 4 + 6 + 8);
  });
  it('over the server limit nothing runs, and it is told once', () => {
    const s = play(svcOf([st(['on_up'], ['data'], ['boost'])]), [['upload'], ['upload']], 10);
    expect(s).toMatchObject({ data: 0, boost: 0 });
    expect(s.lines).toEqual([{ text: expect.stringContaining('CPU 20% / 10%'), dim: true }]);
  });
  it('every example fits server v1, and runs on the versions it says', () => {
    for (const make of Object.values(EXAMPLES)) expect(cpuOf(make())).toBeLessThanOrEqual(40);
    expect(Object.entries(EXAMPLES).map(([k, make]) => k + versionOf(make()))).toEqual(['uploads1', 'bank2', 'clean1', 'relay2', 'overrun3']);
  });
});

describe('service rules', () => {
  it('counters are numbered from R1 with no gaps', () => {
    const svc = svcOf([st(['on_up'], ['add'], ['add'], ['add'])]), [, a, b, c] = svc.stacks[0].b;
    svc.stacks[0].b = [svc.stacks[0].b[0], mkBlock('add'), c, b]; // a is gone, a new one stands on top
    numberCounters(svc);
    expect([a.n, b.n, c.n, svc.stacks[0].b[1].n]).toEqual([1, 1, 2, 3]);
  });
  const list = (...b: B[]) => b.map(([t, p]) => mkBlock(t, p));
  it('rejects what cannot work, with a reason', () => {
    expect(why(list(['on_pick'], ['data']))).toBeNull();
    expect(why(list(['on_up'], ['goon']))).toMatch('only works under');
    expect(why(list(['on_all'], ['goon']))).toBeNull();
    expect(why(list(['on_all'], ['amp'], ['goon']))).toMatch('cannot be doubled');
    expect(why(list(['on_all'], ['amp'], ['if_up'], ['data']))).toBeNull();
  });

  it('finds loops of wires', () => {
    const svc = svcOf([], [['a', 'b'], ['b', 'c']]);
    expect(reaches(svc, 'a', 'c')).toBe(true);
    expect(reaches(svc, 'c', 'a')).toBe(false);
  });

  it('compiles a program to a sentence and warns about a loose input', () => {
    expect(compileRules(EXAMPLES.bank()).map((r) => r.text)).toEqual([
      'When you press Disconnect: R1 += empty buffer slots (from 0 in every matrix).',
      'When every target is in: +0.05 boost for each point in R2.',
      'When a matrix ends: R2 keeps the points of R1 for the whole room.',
    ]);
    expect(compileRules(svcOf([st(['on_end'], ['usedata'])])).map((r) => r.kind)).toEqual(['', 'warn']);
    expect(compileRules(svcOf([st(['data'])]))[0].kind).toBe('idle');
  });
});

describe('a saved service', () => {
  it('comes back the same', () => {
    const svc = EXAMPLES.bank();
    expect(cleanService(JSON.parse(JSON.stringify(svc)), CODES)).toEqual(svc);
  });
  it('loses what the game does not know', () => {
    const svc = EXAMPLES.relay(), [count, safe, read] = [svc.stacks[0].b[2].id, svc.stacks[1].b[1].id, svc.stacks[1].b[3].id];
    const bad = JSON.parse(JSON.stringify(svc));
    bad.stacks[0].b.push({ id: 'k9001', t: 'nope', p: {} });
    bad.stacks[0].b[1].p.n = '<img src=x>';
    bad.links.push(['gone', read], [safe, count], [count, read], [safe, safe]);
    const out = cleanService(bad, CODES);
    expect(out.stacks[0].b.map((b) => b.t)).toEqual(['on_pick', 'if_len', 'add']);
    expect(out.stacks[0].b[1].p.n).not.toContain('<');
    expect(out.links).toEqual(svc.links);
  });
  it('reads the old name of the empty buffer slots', () => {
    const old = JSON.parse(JSON.stringify(EXAMPLES.bank()).replace('empty buffer slots', 'empty slots'));
    expect(cleanService(old, CODES).stacks[0].b[1].p.v).toBe('empty buffer slots');
  });
  it('keeps only the blocks its server unlocked', () => {
    const ts = (v: number) => cleanService(EXAMPLES.overrun(), CODES, v).stacks.map((s) => s.b.map((b) => b.t).join(' '));
    expect(ts(3)).toEqual(['on_all goon', 'on_pick if_up add', 'on_end use']);
    expect(ts(2)).toEqual(['on_all', 'on_pick if_up add', 'on_end use']);
    expect(ts(1)).toEqual(['on_all', 'on_pick if_up add', 'on_end']);
  });
  it('survives junk', () => {
    for (const junk of [undefined, null, 5, 'x', {}, { stacks: 3 }, { stacks: [null, { b: 1 }], links: [1, ['a']] }]) expect(cleanService(junk, CODES)).toEqual({ stacks: [], links: [] });
  });
  it('turns a code the company does not use into one it does', () => {
    expect(cleanService(svcOf([st(['on_pick'], ['if_code', { a: 'LL' }])]), CODES).stacks[0].b[1].p.a).toBe('4B');
  });
});
