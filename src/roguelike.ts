import { contains, fits, halfOf, newRun, partner, pick, stageSeed, WILD, type Run } from './game';
import { beltSrc, BLOCK, cellsOf, CODES, coinSort, generate, hashStr, rng, colsOf, rowsOf, SIZES, type Puzzle, type Size } from './generator';
import { canComplete } from './solver';
import type { SudoRun } from './sudo';
import { keptOf, type Kept, type Service, type SvcState } from './service';
import { deckFloor, drawHand, drawTicket, KEEP_BOOST, mapTokens, newDeck, PORT_PAIRS_MAX, settleSlots, SLEEP_DATA, TICKETS_MAX, type TicketId, type TicketSlot, type Token } from './deck';

// Roguelike mode: a run breaches one company, a chain of sections (rooms); each plays a few matrices and must reach its data quota by then.
export const RUN_POOL = [...CODES];
export const DATA_BY_LEN: Record<number, number> = { 2: 10, 3: 25, 4: 45, 5: 70, 6: 100 };

// Boss ICE: one rule for the last room, drawn from the run seed and the company's pool, shown from the start of the run.
export const ICE = {
  firewall: { name: 'Firewall', text: 'One row or column is sealed off (##); the solution routes around it' },
  throttle: { name: 'Throttle', text: 'Buffer −1; at least one target always fits' },
  blackout: { name: 'Blackout', text: 'Targets stay hidden until your first pick; every start in the top row reaches one' },
  corruption: { name: 'Corruption', text: 'Each pick locks the cells above, below and beside it for a few moves; every Corruption patch makes it last longer' },
  encryption: { name: 'Encryption', text: 'Codes stay encrypted (??) until you pick in their row or column' },
  honeypot: { name: 'Honeypot', text: 'One marked cell off the solution path is a trap; a path through it halves the matrix score' },
  deadcells: { name: 'Dead cells', text: 'A few scattered cells are dead (##); the solution routes around them' },
  conveyor: { name: 'Conveyor', text: 'One row is a belt: after every pick its codes slide one cell right, wrapping around and under used cells' },
  radar: { name: 'Radar', text: 'A beam covers one row and moves one row down after every pick, then starts again at the top; each pick under it cuts the matrix score by 20%' },
};
// Each company keeps the ICE of the one before and adds its own.
export type IceId = keyof typeof ICE;

// ice: rules this room always runs, on top of the company's.
export interface Section { name: string; quota: number; matrices: number; size: Size; brief: string; ice?: IceId[] }
// ice: the boss rule pool; patches: what the company deploys between iterations; always: ICE in every room.
// codes: the company's own code pool, same size as the default one, so it only changes the look; so do the row and column labels.
export interface Company {
  id: string; name: string; text: string; codes: string[]; sections: Section[]; ice: IceId[]; patches: IceId[]; always?: IceId[];
  rowLabel?: (r: number) => string; colLabel?: (c: number) => string;
  dev?: boolean; // test company: dev server only, open from the start
  entries: Entry[]; // [0] is the default; a win on the newest open entry opens the next one
}
// Entry vector: how the run breaks in, listed as neutral traits; #2 and #3 are harder than #1.
export interface Entry {
  id: string; name: string; traits: string[];
  startItems?: ItemId[]; payLevels?: Partial<Record<PayloadId, number>>;
  quotaGrowth?: number; // per-iteration quota growth instead of QUOTA_GROWTH; iteration 1 unchanged
  shelf?: number; always?: IceId[]; calmStart?: boolean; // calmStart: no entry ICE in the first room of iteration 1
  noDisconnect?: boolean; pickBossIce?: boolean; doublePatch?: boolean;
  family?: Family; // daemon offers come only from this family
  noSell?: true | ItemId[]; // true: nothing sells; a list locks those items and their upgrades
  banned?: ItemId[]; // never on the shelf
}
const standard = (id: string, name: string): Entry => ({ id, name, traits: [] }); // the plain game, nothing to explain
// Test bench for new board shapes, with no ICE; becomes a real company once the shape works.
const LAB: Company = {
  id: 'lab',
  name: 'Lab',
  text: 'Dev test bench: Dual cells, port boards, a port pair inside one matrix, small and big boards, shaped boards. No ICE.',
  codes: CODES,
  dev: true,
  sections: [
    { name: 'Dual', quota: 30, matrices: 2, size: { n: 5, lens: [2, 3, 3], links: [1], slack: 0, dual: 4 }, brief: 'Dual cells: two codes in one cell, pick the half you want.' },
    { name: 'Ports I', quota: 30, matrices: 2, size: { n: 5, lens: [2, 3, 3], links: [1], slack: 0, ports: 2 }, brief: 'Two matrices, two port pairs.' },
    { name: 'Ports II', quota: 60, matrices: 2, size: { n: 5, lens: [2, 3, 4], links: [1], slack: 0, ports: 3 }, brief: 'Three port pairs across both matrices.' },
    { name: 'Loop', quota: 30, matrices: 2, size: { n: 6, lens: [2, 3, 3], links: [1], slack: 0, ports: 1, solo: true }, brief: 'One matrix, one port pair inside it.' },
    { name: 'Closet', quota: 20, matrices: 2, size: { n: 4, lens: [2, 3], links: [1], slack: 0 }, brief: 'A small 4×4 board.' },
    { name: 'Hall', quota: 60, matrices: 2, size: { n: 7, lens: [3, 3, 4], links: [1, 2], slack: 1 }, brief: 'A big 7×7 board.' },
    { name: 'Wing', quota: 30, matrices: 2, size: { n: 6, lens: [2, 3, 3], links: [1], slack: 0, mask: ['......', '......', '......', '...###', '...###', '...###'] }, brief: 'An L-shaped board.' },
    { name: 'Atrium', quota: 40, matrices: 2, size: { n: 7, lens: [2, 3, 3], links: [1], slack: 0, mask: ['##...##', '##...##', '.......', '.......', '.......', '##...##', '##...##'] }, brief: 'A cross-shaped board.' },
  ],
  ice: [],
  patches: [],
  entries: [standard('bench', 'Bench')],
};

// A long 8×4 board (one line, eight stations down): an 8×8 with its right half masked away.
const LONG = Array(8).fill('....####');

export const COMPANIES: Company[] = [{
  id: 'kestrel',
  name: 'Kestrel Logistics',
  text: 'Mid-size freight forwarder. Flat office network, one SOC on day shift.',
  codes: RUN_POOL,
  sections: [
    { name: 'Reception', quota: 20, matrices: 1, size: SIZES.easy, brief: 'Front desk terminals. Guest Wi-Fi. Nobody watching.' },
    { name: 'Offices', quota: 70, matrices: 2, size: SIZES.normal, brief: 'Open-plan desks, unlocked workstations, passwords on sticky notes.' },
    { name: 'Server Room', quota: 190, matrices: 3, size: SIZES.hard, brief: 'Cold air, humming racks. This is where the real data lives.' },
    { name: 'SOC', quota: 160, matrices: 2, size: SIZES.hard, brief: 'Security Operations Center. Analysts on shift, alerts on every port.' },
  ],
  ice: ['firewall', 'throttle', 'blackout'],
  patches: ['firewall', 'throttle', 'blackout', 'corruption'],
  entries: [standard('wifi', 'Guest Wi‑Fi'),
    { id: 'courier', name: 'Courier tablet', traits: ['Start with Mux v1.', 'The shop shelf holds 3 modules instead of 4.', 'Mux cannot be sold.', 'Quotas ×3.2 per iteration (from iteration 2).'],
      startItems: ['mux'], shelf: 3, noSell: ['mux'], quotaGrowth: 3.2 },
    { id: 'dock', name: 'Dock scanner', traits: ['single.bin and multi.bin start at Lv2.', 'No Linker in the shop.', 'Quotas ×3.5 per iteration (from iteration 2).'],
      payLevels: { single: 2, multi: 2 }, banned: ['linker1', 'linker2'], quotaGrowth: 3.5 }],
}, {
  id: 'meridian',
  name: 'Meridian Health',
  text: 'Regional hospital group. Sprawling legacy systems, huge patient record stores.',
  codes: ['00', 'LL', '77', 'H3', '5K'], // character: doubled codes
  rowLabel: (r) => 'W' + (r + 1), // ward
  colLabel: (c) => 'B' + String(c + 1).padStart(2, '0'), // bed
  sections: [
    { name: 'Lobby', quota: 35, matrices: 1, size: { n: 6, lens: [2, 3, 4], links: [1], slack: 0 }, brief: 'Visitor kiosks and a nurse station login nobody ever locks.' },
    { name: 'Wards', quota: 140, matrices: 2, size: { n: 7, lens: [3, 3, 4], links: [1, 2], slack: 0 }, brief: 'Bedside terminals on a flat network, one VLAN for everything.' },
    { name: 'Records', quota: 200, matrices: 2, size: { n: 8, lens: [3, 4, 4], links: [2], slack: 0 }, brief: 'Decades of patient files on servers older than the interns.' },
    { name: 'SOC', quota: 270, matrices: 2, size: { n: 8, lens: [3, 3, 4, 4], links: [2, 3], slack: 0 }, brief: 'A night-shift analyst and a wall of dashboards. Big matrices, long chains.' },
  ],
  ice: ['firewall', 'throttle', 'blackout', 'encryption'],
  patches: ['firewall', 'throttle', 'blackout', 'corruption', 'encryption'],
  entries: [standard('nurse', 'Nurse station'),
    { id: 'nightshift', name: 'Night shift', traits: ['Cron daemons only.', 'Quotas ×3.3 per iteration (from iteration 2).'],
      family: 'Cron', quotaGrowth: 3.3 },
    { id: 'phishing', name: 'Phishing', traits: ['linked.bin and all_linked.bin start at Lv3.', 'No Disconnect: a matrix runs until no target is left in reach.', 'Modules cannot be sold.', 'Quotas ×3.1 per iteration (from iteration 2).'],
      payLevels: { linked: 3, all_linked: 3 }, noDisconnect: true, noSell: true, quotaGrowth: 3.1 }],
}, {
  id: 'ashgrove',
  name: 'Ashgrove & Pike',
  text: 'Boutique law firm. Small offices, a door to every room, and a partner who reads every log.',
  codes: ['3s', 'r7', 'm2', 'A4', 'Xk'], // character: lower case; never one letter in both cases
  rowLabel: (r) => 'S' + (r + 1), // shelf
  colLabel: (c) => 'F-' + String.fromCharCode(65 + c), // folder
  // Many small rooms: 5×5 matrices, where every dead or locked cell hurts.
  sections: [
    { name: 'Lobby', quota: 35, matrices: 1, size: { n: 5, lens: [2, 2, 3], links: [1], slack: 0 }, brief: 'A receptionist, a visitor log, and a kiosk that still runs the old client portal.' },
    { name: 'Mailroom', quota: 45, matrices: 1, size: { n: 5, lens: [2, 3, 3], links: [1], slack: 0 }, brief: 'Scanners that email every document to a shared inbox.' },
    { name: 'Paralegals', quota: 55, matrices: 1, size: { n: 5, lens: [2, 3, 3], links: [1], slack: 0 }, brief: 'Case files on network drives, passwords taped under keyboards.' },
    { name: 'Partners', quota: 155, matrices: 2, size: { n: 5, lens: [3, 3, 3], links: [1, 2], slack: 0 }, brief: 'Corner offices, laptops that never leave, phones that never lock.' },
    { name: 'Archive', quota: 180, matrices: 2, size: { n: 6, lens: [2, 3, 4], links: [1, 2], slack: 0, mask: ['..##..', '......', '......', '......', '......', '..##..'] }, brief: 'Thirty years of settlements on paper and their digital twin: two stacks, one corridor between them.' },
    { name: 'SOC', quota: 240, matrices: 2, size: { n: 5, lens: [3, 3, 4], links: [2], slack: 0 }, brief: 'An outsourced SOC on a retainer. Small screens, sharp eyes.' },
  ],
  ice: ['firewall', 'throttle', 'blackout', 'encryption', 'honeypot', 'deadcells'],
  patches: ['firewall', 'throttle', 'blackout', 'corruption', 'encryption', 'honeypot', 'deadcells'],
  entries: [standard('portal', 'Client portal'),
    { id: 'phone', name: "Partner's phone", traits: ['Start with a Burner SIM.', 'Dead cells in every room.', 'The Burner SIM cannot be sold.', 'Quotas ×3 per iteration (from iteration 2).'],
      startItems: ['sim'], always: ['deadcells'], noSell: ['sim'], quotaGrowth: 3 },
    { id: 'papertrail', name: 'Paper trail', traits: ['You pick the boss ICE from the company pool at the start.', 'Every patch between iterations adds 2 ICE rules instead of 1.', 'Quotas ×2.6 per iteration (from iteration 2).'],
      pickBossIce: true, doublePatch: true, quotaGrowth: 2.6 }],
}, {
  id: 'argus',
  name: 'Argus Telecom',
  text: 'National carrier. Thousands of short calls a second, and never enough bandwidth.',
  codes: ['E1', 'T3', '4G', '7F', 'B2'],
  rowLabel: (r) => 'T' + (r + 1), // trunk
  colLabel: (c) => 'P' + String(c + 1).padStart(2, '0'), // port
  // Many matrices of many short targets, always throttled: links and buffer win here, empty-slot builds starve.
  always: ['throttle'],
  sections: [
    { name: 'Call Center', quota: 90, matrices: 2, size: { n: 6, lens: [2, 2, 3, 3], links: [1], slack: 0, mask: ['..##..', '..##..', '..##..', '......', '......', '......'] }, brief: 'Headsets, ticket queues and a shared login, on a floor built like a horseshoe.' },
    { name: 'Switching', quota: 115, matrices: 2, size: { n: 6, lens: [2, 2, 3, 3], links: [1, 2], slack: 0 }, brief: 'Switch racks that route every call in the region, patched by hand.' },
    { name: 'Backbone', quota: 300, matrices: 3, size: { n: 6, lens: [2, 3, 3, 3], links: [1, 2], slack: 0 }, brief: 'Fibre trunks with packets queued on a belt. Watch the row that moves.', ice: ['conveyor'] },
    { name: 'SOC', quota: 380, matrices: 3, size: { n: 6, lens: [2, 3, 3, 3, 3], links: [2, 3], slack: 0 }, brief: 'A network operations floor that never sleeps, and a belt that never stops.', ice: ['conveyor'] },
  ],
  ice: ['firewall', 'blackout', 'encryption', 'honeypot', 'deadcells'],
  patches: ['firewall', 'blackout', 'corruption', 'encryption', 'honeypot', 'deadcells', 'conveyor'],
  entries: [standard('shared', 'Shared login'),
    { id: 'signal', name: 'Signal flaw', traits: ['Every payload starts at Lv2.', 'Runner daemons only.', 'Quotas ×3.4 per iteration (from iteration 2).'],
      payLevels: { all_linked: 2, all_targets: 2, linked: 2, multi: 2, single: 2 }, family: 'Runner', quotaGrowth: 3.4 },
    { id: 'fibre', name: 'Fibre tap', traits: ['Start with Linker v1.', 'Linker cannot be sold.', 'No Wildcard in the shop.', 'The shop shelf holds 3 modules instead of 4.', 'Quotas ×3 per iteration (from iteration 2).'],
      startItems: ['linker1'], noSell: ['linker1'], banned: ['wildcard1', 'wildcard2'], shelf: 3, quotaGrowth: 3 }],
}, {
  id: 'loopline',
  name: 'Loopline Metro',
  text: 'City metro operator. A circle line, a cross-town line, and two interchanges everyone gets lost in.',
  codes: ['M1', 'C4', 'R8', 'X2', 'U5'],
  rowLabel: (r) => 'L' + (r + 1), // line
  colLabel: (c) => 'S' + String(c + 1).padStart(2, '0'), // station
  // Only two long targets, always chained, one long trip per matrix. Boards are lines and loops: long 8×4 boards,
  // port pairs inside one matrix, one L; Dual cells only in the SOC (no ports there, so every boss ICE fits).
  sections: [
    { name: 'Platform', quota: 80, matrices: 1, size: { n: 8, lens: [3, 5], links: [1], slack: 0, mask: LONG }, brief: 'One long platform, eight cars, a departure board nobody reads.' },
    { name: 'Circle Line', quota: 170, matrices: 2, size: { n: 6, lens: [4, 5], links: [1], slack: 0, mask: ['......', '......', '..##..', '..##..', '......', '......'] }, brief: 'The loop line: every track runs around the depot in the middle.' },
    { name: 'Tunnels', quota: 220, matrices: 2, size: { n: 6, lens: [4, 5], links: [1], slack: 0, mask: ['......', '......', '......', '...###', '...###', '...###'] }, brief: 'Service tunnels behind the platforms: half the map is solid rock.' },
    { name: 'Interchange', quota: 300, matrices: 2, size: { n: 8, lens: [4, 5], links: [1], slack: 0, mask: LONG }, brief: 'A long line where everyone changes trains, and nobody finds the exit.' },
    { name: 'SOC', quota: 420, matrices: 2, size: { n: 8, lens: [4, 5], links: [1], slack: 0, mask: LONG }, brief: 'Line control: two long trains on one long board.' },
  ],
  ice: ['firewall', 'throttle', 'blackout', 'encryption', 'honeypot', 'deadcells'],
  patches: ['firewall', 'throttle', 'blackout', 'corruption', 'encryption', 'honeypot', 'deadcells', 'conveyor'],
  entries: [standard('turnstile', 'Turnstile'),
    // The loop in Loopline: a free Loopback from the first room.
    { id: 'loopticket', name: 'Loop ticket', traits: ['Start with Loopback v1.0.', 'Loopback cannot be sold.', 'No Mux in the shop.', 'Quotas ×3.2 per iteration (from iteration 2).'],
      startItems: ['loopback1'], noSell: ['loopback1'], banned: ['mux'], quotaGrowth: 3.2 },
    { id: 'signalroom', name: 'Signal room', traits: ['Root daemons only.', 'Throttle in every room but the very first.', 'Quotas ×3 per iteration (from iteration 2).'],
      family: 'Root', always: ['throttle'], calmStart: true, quotaGrowth: 3 }],
}, {
  id: 'polaris',
  name: 'Polaris Air Control',
  text: 'Air navigation service. Long-haul flights handed from sector to sector, all night long.',
  codes: ['N0', 'F7', 'J4', 'V9', 'K3'],
  rowLabel: (r) => 'A' + (r + 1), // altitude
  colLabel: (c) => 'G' + String(c + 1).padStart(2, '0'), // gate
  // Every target flies alone: no shared codes, a short hop next to a long haul, and a long buffer. From the Radar Room on,
  // a beam sweeps the rows, so the order of the picks matters as much as the cells.
  sections: [
    { name: 'Departures', quota: 75, matrices: 1, size: { n: 6, lens: [2, 3, 4], links: [0], slack: 0 }, brief: 'Check-in desks and a flight board that still runs the factory password.' },
    { name: 'Apron', quota: 195, matrices: 2, size: { n: 6, lens: [2, 3, 5], links: [0], slack: 0 }, brief: 'Fuel trucks, loaders and one shared tablet for the whole night crew.' },
    { name: 'Radar Room', quota: 330, matrices: 3, size: { n: 7, lens: [2, 3, 4], links: [0], slack: 0, mask: ['#.....#', '.......', '.......', '.......', '.......', '.......', '#.....#'] }, brief: 'One round scope in a dark room. The beam never stops, so fly behind it.', ice: ['radar'] },
    { name: 'En Route', quota: 400, matrices: 2, size: { n: 7, lens: [3, 3, 5], links: [0], slack: 0 }, brief: 'Long-haul sectors over open water, one controller for all of them.', ice: ['radar'] },
    { name: 'SOC', quota: 580, matrices: 3, size: { n: 7, lens: [2, 3, 3, 4], links: [0, 1], slack: 0 }, brief: 'The tower at night: four flights at once, and the beam on every one of them.', ice: ['radar'] },
  ],
  ice: ['firewall', 'throttle', 'blackout', 'encryption', 'honeypot', 'deadcells'],
  patches: ['firewall', 'throttle', 'blackout', 'corruption', 'encryption', 'honeypot', 'deadcells', 'conveyor', 'radar'],
  entries: [standard('transponder', 'Transponder'),
    { id: 'ghostflight', name: 'Ghost flight', traits: ['Ghost daemons only.', 'Quotas ×3.2 per iteration (from iteration 2).'],
      family: 'Ghost', quotaGrowth: 3.2 },
    { id: 'blackbox', name: 'Black box', traits: ['Start with Rewind.', 'Rewind cannot be sold.', 'Radar in every room but the very first.', 'Every patch between iterations adds 2 ICE rules instead of 1.', 'No Wildcard in the shop.', 'Quotas ×2.6 per iteration (from iteration 2).'],
      startItems: ['rewind'], noSell: ['rewind'], always: ['radar'], calmStart: true, doublePatch: true, banned: ['wildcard1', 'wildcard2'], quotaGrowth: 2.6 }],
},...(import.meta.env.DEV ? [LAB] : [])];
// The first company is always open; breaching one opens the next.
export const companyOpen = (breached: string[], i: number) => i === 0 || !!COMPANIES[i]?.dev || breached.includes(COMPANIES[i - 1]?.id);
// Entries open: the default plus one per counted win (see winUnlocks in ui.ts). Records of the default entry keep the company's own key.
export const entriesOpen = (wins: number) => Math.min(3, 1 + wins);
export const entryKey = (co: Company, entryId: string) => (entryId === co.entries[0].id ? co.id : co.id + '/' + entryId);
// shortcut: rooms as they were before the deck joined every run (own ports and Dual cells); runs saved then finish on them. Drop once no such save is left.
const OLD_ROOMS: Record<string, { brief: string; size: Partial<Size> }> = {
  'ashgrove/Archive': { brief: 'Thirty years of settlements on paper and their digital twin, synced through two gateways.', size: { n: 5, ports: 2, mask: undefined } },
  'argus/Call Center': { brief: 'Headsets, ticket queues and a shared login; one call forwarding loop jumps across the board.', size: { ports: 1, solo: true, mask: undefined } },
  'argus/Switching': { brief: 'Two switch racks that route every call in the region, patched into each other by hand.', size: { n: 5, ports: 2 } },
  'loopline/Circle Line': { brief: 'The loop line: one port pair jumps across the same board.', size: { ports: 1, solo: true, mask: undefined } },
  'loopline/Tunnels': { brief: 'Service tunnels behind the platforms: half the map is solid rock, one shaft cuts through it.', size: { ports: 1, solo: true } },
  'loopline/Interchange': { brief: 'A long line with two transfer corridors that jump along it.', size: { ports: 2, solo: true } },
  'loopline/SOC': { brief: 'Line control: two long trains on one long board, and a display that shows two codes on some stations.', size: { dual: 2 } },
};
const OLD = COMPANIES.map((co) => co.sections.map((x): Section => {
  const o = OLD_ROOMS[co.id + '/' + x.name];
  return o ? { ...x, brief: o.brief, size: { ...x.size, ...o.size } } : x;
}));
export const roomsOf = (company: number, shaped = true) => (shaped ? COMPANIES[company].sections : OLD[company]);
export const sections = (s: { company: number; shaped?: true | 2 }) => roomsOf(s.company, !!s.shaped);
export const deckCo = (s: { company: number; shaped?: true | 2 }) => ({ codes: COMPANIES[s.company].codes, sections: sections(s) });
// An unknown or missing id (saves from before entries) plays the default entry.
export const entryOf = (s: { company: number; entry?: string }): Entry => {
  const all = COMPANIES[s.company].entries;
  return all.find((e) => e.id === s.entry) ?? all[0];
};
export const isBoss = (s: RunState) => s.section === sections(s).length - 1;

// Iterations: after the boss the company patches itself and the rooms come round again, quotas doubled; the last one wins.
export const LOOPS = 3;
// Rootkit mode opens once these are breached; later companies do not move the bar.
export const ROOTKIT_NEEDS = ['kestrel', 'meridian', 'ashgrove', 'argus', 'loopline'];
export const QUOTA_GROWTH = 2.5;
// Rounded to 5 so later iterations read as clean numbers.
// Rootkit's service scores far higher, from the first room and much more once the server grows.
export const ROOTKIT_QUOTA = { start: 1.5, growth: 10 };
export const growthOf = (s: { company: number; entry?: string; mode?: string }) => (s.mode ? ROOTKIT_QUOTA.growth : entryOf(s).quotaGrowth ?? QUOTA_GROWTH);
export const baseQuota = (s: { mode?: string }, q: number) => (s.mode ? q * ROOTKIT_QUOTA.start : q);
export const quota = (s: RunState, i = s.section) => Math.round((baseQuota(s, sections(s)[i].quota) * growthOf(s) ** s.loop) / 5) * 5;

// Shared run result: a square per finished room and a line per iteration, by data over the quota.
export function shareSquares(s: RunState): string[] {
  const lines: string[] = [];
  for (const [loop, room, data] of s.log ?? []) {
    const x = data / quota({ ...s, loop }, room);
    lines[loop] = (lines[loop] ?? '') + (x < 1 ? '🟥' : x < 1.5 ? '🟨' : x < 3 ? '🟩' : '🟪');
  }
  return lines.filter(Boolean);
}

// A patch adds one ICE rule to one room, live from iteration `loop` on.
export interface Patch { ice: IceId; room: number; loop: number }
const live = (s: RunState) => s.patches.filter((p) => p.loop <= s.loop);
// A patch shows in the contract once its room has been entered.
export const revealed = (s: RunState, p: Patch) => s.loop > p.loop || s.section >= p.room;

// The ICE rules in a room: the boss rule plus the patches deployed there.
export const roomIce = (s: RunState, i = s.section): IceId[] =>
  [...new Set([...(COMPANIES[s.company].always ?? []), ...(entryOf(s).calmStart && !s.loop && !i ? [] : entryOf(s).always ?? []), ...(sections(s)[i].ice ?? []),
    ...(i === sections(s).length - 1 && s.ice ? [s.ice] : []), ...live(s).filter((p) => p.room === i).map((p) => p.ice)])];

// Corruption lasts one move per Corruption patch (at least 1), for good from the third.
export function burnOf(s: RunState, i = s.section): number {
  if (!roomIce(s, i).includes('corruption')) return 0;
  const n = live(s).filter((p) => p.ice === 'corruption').length;
  const burn = n >= 3 ? Infinity : Math.max(1, n);
  return !s.items.includes('heatsink') ? burn : burn === Infinity ? 2 : burn - 1;
}

// Patches per iteration: iteration 2 puts ICE in ~60% of rooms, iteration 3 in every room and a second rule in ~1/3 of them.
// Rooms with their own or company-wide ICE count as covered. At most one Corruption per deployment, so its burn grows slowly.
export const PATCH_COVER = [0, 0.6, 1];
// ICE the port board generator does not handle yet; patches skip port rooms for these.
export const NO_PORT_ICE: IceId[] = ['firewall', 'corruption', 'conveyor'];
export const PATCH_DOUBLE = [0, 0, 1 / 3];
function deployPatches(s: RunState): Patch[] {
  const r = rng(hashStr(s.seed + '/patch/' + s.loop));
  const pool = COMPANIES[s.company].patches, rooms = sections(s).length, out: Patch[] = [];
  const add = (room: number) => {
    const opts = pool.filter((id) => !roomIce(s, room).includes(id) && !(id === 'corruption' && out.some((p) => p.ice === id))
      && !(sections(s)[room].size.ports && NO_PORT_ICE.includes(id)));
    if (!opts.length) return;
    const p = { ice: opts[Math.floor(r() * opts.length)], room, loop: s.loop };
    s.patches.push(p);
    out.push(p);
  };
  const order = shuffled(Array.from({ length: rooms }, (_, i) => i), r);
  const bare = () => order.filter((i) => !roomIce(s, i).length);
  const cover = PATCH_COVER[Math.min(s.loop, PATCH_COVER.length - 1)];
  for (const i of bare().slice(0, Math.max(0, Math.ceil(rooms * cover) - (rooms - bare().length)))) add(i);
  const single = order.filter((i) => roomIce(s, i).length === 1);
  for (const i of single.slice(0, Math.round(rooms * PATCH_DOUBLE[Math.min(s.loop, PATCH_DOUBLE.length - 1)]))) add(i);
  // Always at least one new rule, so every iteration brings patch notes.
  for (let k = 0; !out.length && k < 30; k++) add(Math.floor(r() * rooms));
  if (entryOf(s).doublePatch) for (const p of [...out]) add(p.room);
  for (const p of out) logEvent(s, 'patch · new ICE ' + ICE[p.ice].name + ' in a hidden room');
  return out;
}
// Re-dealing a matrix (before the first move) needs a Burner SIM: once per room.
const restartsFor = (s: { items: ItemId[] }) => (s.items.includes('sim') ? 1 : 0);
export const DAEMON_SLOTS = 4;
export type Family = 'Splicer' | 'Ghost' | 'Runner' | 'Cron' | 'Botnet' | 'Root';
// Credits: one per SURPLUS_PER_CREDIT data over the quota, SECTION_CREDIT per cleared section,
// one per SLOTS_PER_CREDIT empty buffer slots in a matrix that uploaded something, only with a Credit chip in idle,
// FULL_CREDIT for a matrix with every target uploaded.
export const SURPLUS_PER_CREDIT = 20;
export const SURPLUS_CAP = 2; // per room, so huge scores don't flood the economy
export const SECTION_CREDIT = 2;
export const SLOTS_PER_CREDIT = 2;
export const IDLE_CAP = 3; // per matrix, so a big late buffer does not flood the economy
export const FULL_CREDIT = 2;
export const EXIT_CREDIT = 1; // per matrix skipped by leaving a room early
export const EXIT_FULL_CREDIT = 3; // same, once a matrix in the room uploaded every target
export const exitCredit = (s: RunState) => (s.roomFull ? EXIT_FULL_CREDIT : EXIT_CREDIT);

// Run buffers have no spare slots of their own; shop items add buffer, links and shorter targets.
export function sectionMatrix(section: number, items: ItemId[] = [], company = 0, shaped = true): Size {
  const size = roomsOf(company, shaped)[section].size;
  const has = (id: ItemId) => items.includes(id);
  const lens = [...size.lens];
  let slack = has('buffer2') ? 2 : has('buffer1') ? 1 : 0;
  // Short key trims the longest target but keeps the buffer, so the cut code becomes a spare slot.
  if (has('shortkey')) { lens[lens.indexOf(Math.max(...lens))]--; slack++; }
  const links = has('linker1') || has('linker2') ? size.links.map((k) => k + 1) : size.links;
  return { ...size, lens, slack, links, deep: has('linker2') ? 1 : 0, codes: COMPANIES[company].codes };
}

export interface RunState {
  seed: number;
  mode?: 'rootkit'; // missing = Contract
  deck?: Token[]; // the run's code tokens; missing = a Contract run from before the deck, which deals the classic way
  tickets?: TicketId[];
  shaped?: true | 2; // 2 = today's rooms, true = an older Archive and Switching (withDeck moves it on), missing = OLD_ROOMS
  endless?: boolean; // won, and goes on past the last iteration until a room fails
  service?: Service; // Rootkit: the program on the server
  svcKept?: Kept; // Rootkit: its safes, until the room ends
  company: number; // index into COMPANIES
  entry?: string; // entry vector id; missing = the company's default
  icePicked?: boolean; // Paper trail: the boss ICE was chosen
  miner?: 'pool' | 'idle'; // Miner mode; missing = pool
  roomIdle?: boolean; // a matrix in this room ended with the Credit chip in idle, so pool pays nothing here
  upsUsed?: boolean; // the UPS battery is spent; a new battery in the shop recharges it
  snap?: number; // Snapshot: the seed of the saved board, dealt as the next matrix
  snapUsed?: boolean; // the Snapshot was taken in this room
  dealt?: number; // the seed of the matrix in play, so a resumed save deals the same board
  hotkey?: PayloadId; // the payload the Hotkey is bound to
  compiled?: Partial<Record<string, number>>; // scoring plays counted by the Compiler, by payload id
  loop: number; // iteration, 0-based
  patches: Patch[];
  matrix: number; // matrices dealt so far (restarts included), feeds the per-matrix seed
  section: number;
  data: number;
  scores: number[][]; // banked score of each finished matrix, per section
  restarts: number;
  credits: number;
  earned: [string, number][]; // credits from the last finished matrix, by source
  daemons: DaemonId[];
  stacks: Partial<Record<string, number>>; // by daemon id (string keeps DAEMONS from typing itself) // streak daemons' banked stacks
  lastStart?: number; // column of the previous matrix's first pick (cron/rotate)
  paint?: Record<string, number>; // Painter: cell 'r,c' → data it pays, from the last matrix with an upload
  paintFaded?: string[]; // Painter: cells already cut to PAINT_KEEP; skipped again, they go
  rack: number; // rack slots for items
  items: ItemId[]; // shop items owned, kept for the run
  shelf: ItemId[]; // what the shop offers on this visit
  ticket?: TicketId; // the ticket on sale on this visit, in its own place next to the shelf
  rerolls: number; // shelf rerolls on this visit
  skipped?: ItemId[]; // items rerolled away on this visit, once per reroll; rarer on later rerolls and the next visit's first shelf
  hold?: ItemId; // locked on this visit's shelf: survives rerolls and waits on the next visit's shelf
  kept?: ItemId; // arrived locked from the last visit: on the first shelf, cannot be locked again
  ice: IceId; // the boss room's rule
  // Run summary; optional so saves from before them still load.
  total?: number; // data banked over the whole run
  ms?: number; // time spent in matrices
  best?: number; // best single matrix
  log?: [number, number, number][]; // finished rooms: iteration, room, data
  carry?: number; // data Overtime carried into this room
  roomFull?: boolean; // a matrix in this room uploaded every target
  freeRerolls?: number; // bonus rewards
  legendOffer?: boolean; // bonus reward: the next offer leads with a legendary (a rare if none is left)
  lastOffer?: DaemonId[]; // the previous daemon offer, kept out of the next one
  packPick?: number; // the daemon pack opened at this offer (offerPacks index)
  charges?: number; // bonus reward: ×2 data charges, spent by hand on a matrix
  bonus?: RewardId[]; // bonus rewards claimed since the last shop, marked in the offer and shop
  events?: string[]; // what happened in the run, shown to the player as a log
  sudo?: SudoRun; // Sudo's comment budget, so a resumed run keeps it
  bonusHits?: string[]; // bonus matrices met, as 'loop.room.matrix'; missing on saves from before it, where outcomes are unknown
  payLevels?: Partial<Record<string, number>>; // by payload id; missing means level 1
  payPlays?: Partial<Record<string, number>>; // matrices each payload scored this run
  zipVisit?: string; // shop visit where patch.zip was bought (one per visit)
  zipOpen?: [string, number][]; // the opened patch.zip waiting for a pick: payload id, levels it adds
}

export const bonusKey = (loop: number, room: number, matrix: number) => loop + '.' + room + '.' + matrix;

export const logEvent = (s: RunState, text: string) => { (s.events ??= []).push(text); };
export const dmnFile = (id: DaemonId) => DAEMONS[id].family.toLowerCase() + '/' + DAEMONS[id].name.toLowerCase().replace(/ /g, '_') + '.dmn';
// items with no upgrade show no version
export const verOf = (id: ItemId) => ITEMS[id].ver === '1.0' && !(Object.values(ITEMS) as Item[]).some((x) => x.needs === id) ? '' : ITEMS[id].ver;
const itemName = (id: ItemId) => ITEMS[id].name + (verOf(id) && ' v' + verOf(id));

export function newRunState(seed: number, company = 0, entry?: string, mode?: 'rootkit'): RunState {
  const { ice, sections: rooms } = COMPANIES[company];
  const e = entryOf({ company, entry }), items: ItemId[] = [...(mode ? ['server1' as const] : []), ...(e.startItems ?? [])];
  return {
    seed, company, entry: e.id, items, restarts: restartsFor({ items }), payLevels: { ...e.payLevels }, loop: 0, patches: [], matrix: 0, section: 0, data: 0, scores: rooms.map(() => []), credits: 0, earned: [], daemons: [], stacks: {}, rack: rackBase({ mode }), shelf: [], rerolls: 0, bonusHits: [],
    deck: newDeck(deckCo({ company, shaped: 2 })), tickets: [], shaped: 2,
    ice: ice[Math.floor(rng(hashStr(seed + '/ice'))() * ice.length)],
    ...(mode && { mode, service: { stacks: [], links: [] } }),
  };
}

export const played = (s: RunState) => s.scores[s.section].length;
// Snapshot: after a matrix with every target, once per room, while the room has another matrix to deal.
export const canSnapshot = (s: RunState, all: boolean) => all && s.items.includes('snapshot') && !s.snapUsed && played(s) < sections(s)[s.section].matrices;
export function takeSnapshot(s: RunState, seed: number): void {
  s.snap = seed;
  s.snapUsed = true;
  logEvent(s, 'Snapshot · board saved');
}
// The seed of the next run matrix: a saved board first, then the run's own sequence. The count moves on either way.
export function nextSeed(s: RunState): number {
  const seed = s.snap ?? stageSeed(s.seed, s.matrix);
  delete s.snap;
  s.matrix++;
  s.dealt = seed;
  return seed;
}

// Start choices some entries ask for, only before the first matrix of the run.
const atStart = (s: RunState) => !s.loop && !s.section && !played(s);
export const needsStartChoice = (s: RunState): 'ice' | undefined => (entryOf(s).pickBossIce && !s.icePicked ? 'ice' : undefined);
export function setBossIce(s: RunState, id: IceId): boolean {
  if (!entryOf(s).pickBossIce || !atStart(s) || !COMPANIES[s.company].ice.includes(id)) return false;
  Object.assign(s, { ice: id, icePicked: true });
  logEvent(s, 'entry · boss ICE ' + ICE[id].name);
  return true;
}
export const canDisconnect = (s: RunState) => !entryOf(s).noDisconnect;

// Credit chip: pool pays per room played wholly in pool mode, idle pays empty buffer slots.
export const minerIdle = (s: RunState) => s.items.includes('chip') && s.miner === 'idle';
export function setMiner(s: RunState, mode: 'pool' | 'idle'): boolean {
  if (!s.items.includes('chip')) return false;
  s.miner = mode;
  logEvent(s, 'Credit chip · ' + mode);
  return true;
}

const earn = (s: RunState, why: string, n: number) => {
  if (n) { s.credits += n; s.earned.push([why, n]); }
};

// worth: data per target when it differs from its length's value (split targets).
export const matrixData = (buf: string[], targets: string[][], worth?: number[]) =>
  targets.reduce((a, t, i) => (contains(buf, t) ? a + (worth?.[i] ?? DATA_BY_LEN[t.length]) : a), 0);

export type MatrixOutcome = 'continue' | 'section' | 'loop' | 'win' | 'lose';

// Banks a finished matrix; after the section's last one, checks the quota and pays the section credits.
export function endMatrix(s: RunState, data: number, emptySlots: number, per = SLOTS_PER_CREDIT): MatrixOutcome {
  s.data += data;
  if (data && minerIdle(s)) earn(s, 'Credit chip idle · ' + emptySlots + ' empty buffer slots (1 per ' + per + ', max ' + IDLE_CAP + ')', Math.min(IDLE_CAP, Math.floor(emptySlots / per)));
  s.scores[s.section].push(data);
  s.total = (s.total ?? 0) + data;
  s.best = Math.max(s.best ?? 0, data);
  if (played(s) < sections(s)[s.section].matrices) return 'continue';
  return closeRoom(s);
}

// Quota met before the room's last matrix (not in the boss room): the player may leave now, paid per skipped matrix.
export const canExitRoom = (s: RunState) => !isBoss(s) && played(s) > 0 && played(s) < sections(s)[s.section].matrices && s.data >= quota(s);

export function exitRoom(s: RunState): MatrixOutcome {
  if (!canExitRoom(s)) return 'continue';
  const left = sections(s)[s.section].matrices - played(s);
  s.earned = [];
  logEvent(s, 'room exited early · ' + left + ' matrices skipped');
  earn(s, left + ' matrices skipped (early exit' + (s.roomFull ? ' after a full' : '') + ')', left * exitCredit(s));
  delete s.snap;
  const out = closeRoom(s);
  for (const [why, n] of s.earned) if (n) logEvent(s, 'credits +$' + n + ' · ' + why);
  return out;
}

// Closes the room after its last matrix or an early exit: checks the quota and pays the section credits.
function closeRoom(s: RunState): MatrixOutcome {
  const goal = quota(s);
  (s.log ??= []).push([s.loop, s.section, s.data]);
  logEvent(s, 'room ' + (s.data < goal ? 'failed' : 'cleared') + ' · ' + s.data + '/' + goal + ' data');
  if (s.data < goal) return 'lose';
  earn(s, 'section cleared', SECTION_CREDIT);
  earn(s, s.data - goal + ' data over the quota (1 per ' + SURPLUS_PER_CREDIT + ', max ' + SURPLUS_CAP + ')',
    Math.min(SURPLUS_CAP, Math.floor((s.data - goal) / SURPLUS_PER_CREDIT)));
  if (s.items.includes('chip') && !s.roomIdle && !minerIdle(s)) earn(s, 'Credit chip pool', 1);
  return !isBoss(s) ? 'section' : s.loop < LOOPS - 1 || s.endless ? 'loop' : 'win';
}

// Overtime: half the data over the quota starts the next room (none past the boss).
export const overtimeCarry = (s: RunState, data = s.data) =>
  s.daemons.includes('overtime') && !isBoss(s) ? Math.max(0, Math.floor((data - quota(s)) / 2)) : 0;

// Moves on to the next room; after the boss, starts the next iteration and returns the patches it brought.
export function nextSection(s: RunState): Patch[] | undefined {
  const carry = overtimeCarry(s);
  Object.assign(s, { section: s.section + 1, data: carry, carry, restarts: restartsFor(s) });
  delete s.stacks.sandbag; // room-scoped
  delete s.roomFull;
  delete s.roomIdle;
  delete s.snap;
  delete s.snapUsed;
  delete s.svcKept;
  if (s.section < sections(s).length) return;
  // A save from before bonus tracking starts recording with the new iteration.
  Object.assign(s, { section: 0, loop: s.loop + 1, scores: sections(s).map(() => []), data: 0, carry: 0, bonusHits: s.bonusHits ?? [] });
  return deployPatches(s);
}

// --- Daemons: passive upgrades. Matrix score = (data + flat) × (1 + boost) × mult; no upload means 0.

// jumps: path indices of cells reached off the lane (Bridge, Loopback v2.0); those are no lane moves, so daemons skip them.
export interface MatrixCtx {
  buf: string[]; path: [number, number][]; targets: string[][]; l: number; n: number; worth?: number[]; nodes?: Cell[]; jumps?: number[];
  par?: number; // length of the planted route (Surgical bonus)
  ports?: Puzzle['ports']; // port board pairs, for move lengths
  tok?: Puzzle['tok']; // deck tokens on the cells
  slots?: TicketSlot[]; // buffer slots marked by tickets
  mask?: Puzzle['mask']; // board shape, for its corners
  grid?: string[][]; // for the ICE ## cells, which Solder counts as picked
  stay?: number[]; // port picks that did not jump
  trap?: Cell; // Honeypot cell
  radar?: Radar;
  cash?: Cell[]; // Exploit cells, +$1 each when picked
  tools?: boolean; // an item tool was used (Bare hands bonus)
  bounty?: BountyId;
  charge?: boolean; // a ×2 data charge is spent on this matrix
  live?: boolean; // still being played (see Streak.atEnd)
  svc?: SvcState; // Rootkit: the service at the end of this matrix
}

interface Facts {
  done: string[][];
  all: boolean;
  shared: number; // buffer slots inside 2+ uploaded targets
  lone: number; // uploaded targets sharing no buffer slot with another
  empty: number;
  slots: number; // buffer length
  light: boolean; // at most half the buffer used, rounded up
  moves: number[]; // length of each move along its lane
  edgeJumps: number;
  corner: boolean; // path starts or ends in a corner
  start?: number; // column of the first pick
  codes: number; // codes in the uploaded targets
  picks: number;
  cells: number; // different cells on the path
  wilds: number; // uploaded targets running through a ** slot
  trace: boolean; // every buffer code sits inside an uploaded target
  loop: boolean; // the last pick shares a row or column with the first
  travelled: number; // cells crossed by all moves
  keys: string[]; // 'r,c' of each pick
  joints: number; // pairs of touching picked cells
  packed: number; // picked cells with 3+ picked neighbours
  snug: number; // picked cells with 2+ picked neighbours
}

type Cell = [number, number];
// Outer edges of the board's real shape: side = no cell to the left or right, end = none above or below.
// ICE ## is still a cell; on a port board each n×n matrix has its own edges.
export const edgesOf = ([r, c]: Cell, n: number, mask?: string[]) => {
  const off = (y: number, x: number) => mask?.[y]?.[x] === '#', there = !off(r, c);
  return {
    side: there && (c % n === 0 || c % n === n - 1 || off(r, c - 1) || off(r, c + 1)),
    end: there && (r === 0 || r === n - 1 || off(r - 1, c) || off(r + 1, c)),
  };
};
export const isCorner = (p: Cell | undefined, n: number, mask?: string[]) => {
  const e = p && edgesOf(p, n, mask);
  return !!e && e.side && e.end;
};
// Solder: two cells side by side, at least one of them picked and the other picked or ICE ##. Port matrices do not touch each other.
export function touches(a: Cell, b: Cell, { path, n, grid, mask }: Pick<MatrixCtx, 'path' | 'n' | 'grid' | 'mask'>): boolean {
  if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1 || Math.floor(a[1] / n) !== Math.floor(b[1] / n)) return false;
  const on = ([r, c]: Cell) => path.some((p) => p[0] === r && p[1] === c);
  const ice = ([r, c]: Cell) => grid?.[r]?.[c] === BLOCK && mask?.[r]?.[c] !== '#';
  return on(a) ? on(b) || ice(b) : on(b) && ice(a);
}
export const isPacked = (p: Cell, b: Parameters<typeof touches>[2], min = 3) =>
  ([[-1, 0], [1, 0], [0, -1], [0, 1]] as Cell[]).filter(([y, x]) => touches(p, [p[0] + y, p[1] + x], b)).length >= min;
function packing(b: Parameters<typeof touches>[2]) {
  const cells = b.path.filter((p, i) => b.path.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i);
  const joints = new Set(cells.flatMap(([r, c]) => ([[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as Cell[])
    .filter((q) => touches([r, c], q, b)).map((q) => [r + ',' + c, q.join()].sort().join('|'))));
  return { joints: joints.size, packed: cells.filter((p) => isPacked(p, b)).length, snug: cells.filter((p) => isPacked(p, b, 2)).length };
}
// Picks alternate row/column, so consecutive cells share a lane; the move length is the distance along it.
const moveLen = (a: Cell, b: Cell) => (a[0] === b[0] ? Math.abs(a[1] - b[1]) : Math.abs(a[0] - b[0]));
// From one end of a lane to the other, on the board's real shape.
const endToEnd = (a: Cell, b: Cell, n: number, mask?: string[]) => {
  const x = edgesOf(a, n, mask), y = edgesOf(b, n, mask), d = moveLen(a, b);
  return d > 0 && d < n && (a[0] === b[0] ? x.side && y.side : x.end && y.end);
};
// Moves along the path, [from, to]; a move after a port runs along its partner's line, so it starts at the partner.
// stay: port picks that did not jump (Loopback back through a port), measured from the port itself.
const laneMoves = (path: Cell[], jumps: number[] = [], ports?: Puzzle['ports'], stay: number[] = []) =>
  path.slice(1).flatMap((p, i): [Cell, Cell][] => (jumps.includes(i + 1) ? [] : [[(!stay.includes(i) && partner({ ports }, ...path[i])) || path[i], p]]));

// How many uploaded targets cover each buffer slot.
// shortcut: counts each target's first occurrence only; repeats in one buffer are rare.
export function coverage(buf: string[], targets: string[][]): number[] {
  const cover = buf.map(() => 0);
  for (const t of targets) {
    const i = buf.findIndex((_, i) => t.every((c, j) => fits(buf[i + j], c)));
    if (i >= 0) for (let j = 0; j < t.length; j++) cover[i + j]++;
  }
  return cover;
}

// Buffer slots of a target's first match.
const windowOf = (buf: string[], t: string[]) => {
  const i = buf.findIndex((_, i) => t.every((c, j) => fits(buf[i + j], c)));
  return t.map((_, j) => i + j);
};

function facts({ buf, path, targets, l, n, jumps, ports, stay, mask, grid }: MatrixCtx): Facts {
  const done = targets.filter((t) => contains(buf, t));
  const lanes = laneMoves(path, jumps, ports, stay), moves = lanes.map(([a, b]) => moveLen(a, b));
  const keys = path.map((p) => p[0] + ',' + p[1]);
  const wins = done.map((t) => windowOf(buf, t)), cover = coverage(buf, done);
  return {
    codes: done.reduce((a, t) => a + t.length, 0), picks: path.length, cells: new Set(keys).size,
    // trace: any match of an uploaded target counts, since ** lets a target match earlier than the real upload.
    wilds: wins.filter((w) => w.some((i) => buf[i] === WILD)).length,
    trace: buf.every((_, i) => done.some((t) => t.some((_, j) => i >= j && t.every((c, k) => fits(buf[i - j + k], c))))),
    done, all: done.length === targets.length, shared: cover.filter((k) => k >= 2).length,
    lone: wins.filter((w) => w.every((i) => cover[i] === 1)).length,
    empty: l - buf.length, slots: l, light: buf.length <= Math.ceil(l / 2),
    moves, edgeJumps: lanes.filter(([a, b]) => endToEnd(a, b, n, mask)).length, corner: isCorner(path[0], n, mask) || isCorner(path[path.length - 1], n, mask),
    start: path[0]?.[1],
    loop: path.length > 1 && (path[0][0] === path[path.length - 1][0] || path[0][1] === path[path.length - 1][1]),
    travelled: moves.reduce((a, d) => a + d, 0),
    keys,
    ...packing({ path, n, grid, mask }),
  };
}

export interface Effect { flat?: number; boost?: number; mult?: number }
// streak: a stack that grows each matrix its condition holds and resets when it breaks; `next` gives the stack after
// this matrix, so the live score already counts it. Matrices that upload nothing leave every stack alone.
// goal: what keeps the stack growing, shown while the daemon waits on it.
// atEnd: the goal settles only when the matrix ends, so while it is live the stack holds instead of looking broken.
interface Streak { goal: string; next: (n: number, f: Facts, s: RunState, disconnected: boolean) => number; effect: (n: number) => Effect; atEnd?: boolean }
const nextStack = (st: Streak, n: number, f: Facts, s: RunState, disconnected: boolean, live?: boolean) => {
  const x = st.next(n, f, s, disconnected);
  return live && st.atEnd ? Math.max(n, x) : x;
};
// Offer odds per slot, by rarity; a daemon with no rarity is common.
export const RARITY = { common: 0.7, rare: 0.25, legendary: 0.05 };
export type Rarity = keyof typeof RARITY;
interface Daemon {
  name: string;
  family: Family;
  text: string;
  rarity?: Rarity;
  scope?: 'room' | 'run'; // room: its stack or count lasts for one room; run: it reaches past the room
  score?: (f: Facts, s: RunState) => Effect | null;
  streak?: Streak;
  end?: (s: RunState, f: Facts, disconnected: boolean) => void; // after a matrix that uploaded something
}

// Flat data per stack: Uptime (no Disconnect) pays more than the easy Rotate.
export const CRON_DATA = 8, ROTATE_DATA = 5;
export const LONGJUMP_DATA = 15, SPRAY_DATA = 25;
export const PAINT_DATA = 7, PAINT_KEEP = 0.2;
export const SOLDER_DATA = 4, DEFRAG_BOOST = 0.2, ZEROFILL_MULT = 0.3;

export const DAEMONS = {
  chain: { name: 'Chain', family: 'Splicer', rarity: 'rare', text: '+0.5 boost per buffer slot shared by 2 uploaded targets',
    score: (f) => (f.shared ? { boost: 0.5 * f.shared } : null) },
  compressor: { name: 'Compressor', family: 'Splicer', text: '+10 data per buffer slot shared by 2 uploaded targets',
    score: (f) => (f.shared ? { flat: 10 * f.shared } : null) },
  fullstack: { name: 'Full stack', family: 'Splicer', rarity: 'legendary', text: '×(1 + 0.4 per target) when every target is uploaded',
    score: (f) => (f.all ? { mult: Math.round((1 + 0.4 * f.done.length) * 10) / 10 } : null) },
  overflow: { name: 'Overflow', family: 'Ghost', text: '+0.2 boost per empty buffer slot',
    score: (f) => (f.empty ? { boost: Math.round(2 * f.empty) / 10 } : null) },
  light: { name: 'Light footprint', family: 'Ghost', rarity: 'legendary', text: '×2 when at most half the buffer is used, rounded up',
    score: (f) => (f.light ? { mult: 2 } : null) },
  silent: { name: 'Silent', family: 'Ghost', text: '+$2 each time you end a matrix early with Disconnect',
    end: (s, _f, disconnected) => { if (disconnected) earn(s, 'Silent daemon', 2); } },
  cache: { name: 'Cache', family: 'Ghost', rarity: 'rare',
    text: '+0.25 boost for every matrix ending with 2+ empty buffer slots, this one included; uploading every target resets the stack',
    streak: { goal: '2+ empty slots, not every target', next: (n, f) => (f.all ? 0 : f.empty >= 2 ? n + 1 : n), effect: (n) => ({ boost: 0.25 * n }) } },
  longjump: { name: 'Long jump', family: 'Runner', text: '+' + LONGJUMP_DATA + ' data per move from one end of a lane to the other',
    score: (f) => (f.edgeJumps ? { flat: LONGJUMP_DATA * f.edgeJumps } : null) },
  corner: { name: 'Corner', family: 'Runner', text: '×1.5 when the path starts or ends in a corner',
    score: (f) => (f.corner ? { mult: 1.5 } : null) },
  zigzag: { name: 'Zigzag', family: 'Runner', rarity: 'rare', text: '+0.5 boost per move longer than the one before',
    score: (f) => { const k = f.moves.filter((d, i) => i > 0 && d > f.moves[i - 1]).length; return k ? { boost: 0.5 * k } : null; } },
  // Cron: scheduled jobs. Keep doing the thing every matrix and the stack grows; slip once and it is gone.
  heartbeat: { name: 'Heartbeat', family: 'Cron', rarity: 'rare', text: '+0.2 boost for every matrix in a row where you upload every target, this one included; missing one halves the stack',
    streak: { goal: 'upload every target', next: (n, f) => (f.all ? n + 1 : Math.floor(n / 2)), effect: (n) => ({ boost: n / 5 }), atEnd: true } },
  rotate: { name: 'Rotate', family: 'Cron', text: '+' + ROTATE_DATA + ' data per matrix in a row started in a new column; the same column resets it',
    streak: { goal: 'start in a new column', next: (n, f, s) => (f.start === undefined ? n : f.start !== s.lastStart ? n + 1 : 0), effect: (n) => ({ flat: ROTATE_DATA * n }) } },
  backup: { name: 'Backup', family: 'Cron', rarity: 'rare', text: '+0.4 boost for every matrix in a row ending with exactly 1 empty buffer slot; any other ending halves the stack',
    streak: { goal: 'end with exactly 1 empty slot', next: (n, f) => (f.empty === 1 ? n + 1 : Math.floor(n / 2)), effect: (n) => ({ boost: n * 2 / 5 }), atEnd: true } },
  uptime: { name: 'Uptime', family: 'Cron', text: '+' + CRON_DATA + ' data for every matrix in a row with no Disconnect and no restart; either resets the stack',
    streak: { goal: 'no Disconnect', next: (n, _f, _s, disconnected) => (disconnected ? 0 : n + 1), effect: (n) => ({ flat: CRON_DATA * n }) } },
  deflate: { name: 'Deflate', family: 'Splicer', rarity: 'legendary', text: '×(codes in uploaded targets ÷ picks), when that beats ×1',
    score: (f) => (f.picks && f.codes > f.picks ? { mult: Math.round((f.codes / f.picks) * 100) / 100 } : null) },
  joker: { name: 'Joker', family: 'Splicer', rarity: 'rare', text: '+0.5 boost per uploaded target that runs through a ** slot',
    score: (f) => (f.wilds ? { boost: 0.5 * f.wilds } : null) },
  saturate: { name: 'Saturate', family: 'Splicer', rarity: 'legendary', text: '×(1 + 0.2 per buffer slot) with a full buffer and every target uploaded',
    score: (f) => (f.all && f.empty === 0 ? { mult: Math.round(10 + 2 * f.slots) / 10 } : null) },
  notrace: { name: 'No trace', family: 'Ghost', rarity: 'rare', text: '×(1 + 0.25 per uploaded target) when every code in the buffer is inside one of them',
    score: (f) => (f.done.length && f.trace ? { mult: 1 + 0.25 * f.done.length } : null) },
  crawler: { name: 'Crawler', family: 'Runner', text: '+5 data per different cell on the path',
    score: (f) => (f.cells ? { flat: 5 * f.cells } : null) },
  painter: { name: 'Painter', family: 'Runner', rarity: 'rare', text: 'Every cell on your path stays painted in the next matrix (once a target is uploaded); picking one pays +' + PAINT_DATA + ' data, +' + PAINT_DATA + ' more each time it is painted again, with no limit; a painted cell off your path keeps ' + PAINT_KEEP * 100 + '% once, the next time it is gone',
    score: (f, s) => { const v = [...new Set(f.keys)].reduce((a, k) => a + (s.paint?.[k] ?? 0), 0); return v ? { flat: v } : null; },
    end: (s, f) => {
      const on = new Set(f.keys), paint: Record<string, number> = {}, faded: string[] = [];
      for (const k of on) paint[k] = (s.paint?.[k] ?? 0) + PAINT_DATA;
      for (const [k, v] of Object.entries(s.paint ?? {})) {
        if (on.has(k) || s.paintFaded?.includes(k)) continue;
        paint[k] = Math.max(1, Math.round(v * PAINT_KEEP));
        faded.push(k);
      }
      s.paint = paint;
      s.paintFaded = faded;
    } },
  circuit: { name: 'Circuit', family: 'Runner', rarity: 'legendary', text: '×2 when the last pick is in the row or column of the first',
    score: (f) => (f.loop ? { mult: 2 } : null) },
  odometer: { name: 'Odometer', family: 'Runner', rarity: 'legendary', text: '×0.05 per cell of distance between your picks (each move\'s length adds up)',
    score: (f) => (f.travelled ? { mult: Math.round((1 + 0.05 * f.travelled) * 100) / 100 } : null) },
  // Clearing one corner of the board instead of running across it.
  solder: { name: 'Solder', family: 'Runner', text: '+' + SOLDER_DATA + ' data per pair of picked cells side by side; an ICE ## cell counts as picked',
    score: (f) => (f.joints ? { flat: SOLDER_DATA * f.joints } : null) },
  defrag: { name: 'Defrag', family: 'Runner', rarity: 'rare', text: '+' + DEFRAG_BOOST + ' boost per picked cell with 2+ picked neighbours (no diagonals); an ICE ## cell counts as picked',
    score: (f) => (f.snug ? { boost: Math.round(DEFRAG_BOOST * f.snug * 10) / 10 } : null) },
  zerofill: { name: 'Zero-fill', family: 'Runner', rarity: 'legendary', text: '×(1 + ' + ZEROFILL_MULT + ' per cell), counting picked cells with 3+ picked neighbours; an ICE ## cell counts as picked',
    score: (f) => (f.packed ? { mult: Math.round((1 + ZEROFILL_MULT * f.packed) * 10) / 10 } : null) },
  sandbag: { name: 'Sandbag', family: 'Ghost', rarity: 'rare', scope: 'room',
    text: '+1.5 boost for the rest of the room per matrix you Disconnect with at most 1 target uploaded',
    score: (_f, s) => (s.stacks.sandbag ? { boost: 1.5 * s.stacks.sandbag } : null),
    end: (s, f, disconnected) => { if (disconnected && f.done.length <= 1) s.stacks.sandbag = (s.stacks.sandbag ?? 0) + 1; } },
  allin: { name: 'All-in', family: 'Splicer', rarity: 'rare', text: 'A bet on every matrix: ×2 when every target is uploaded, ×0.5 when one is missing',
    score: (f) => ({ mult: f.all ? 2 : 0.5 }) },
  overtime: { name: 'Overtime', family: 'Cron', rarity: 'rare', scope: 'run', text: 'Half the data over a room\'s quota carries into the next room' },
  warmup: { name: 'Warm-up', family: 'Cron', scope: 'room', text: '+0.5 boost per matrix already played in this room',
    score: (_f, s) => (played(s) ? { boost: 0.5 * played(s) } : null) },
  // Botnet: many targets, each on its own; the middle between a single upload and every target linked.
  spray: { name: 'Spray', family: 'Botnet', text: '+' + SPRAY_DATA + ' data per uploaded target after the first',
    score: (f) => (f.done.length > 1 ? { flat: SPRAY_DATA * (f.done.length - 1) } : null) },
  fork: { name: 'Fork', family: 'Botnet', text: '×1.5 when you upload 2+ targets, but not every one',
    score: (f) => (f.done.length >= 2 && !f.all ? { mult: 1.5 } : null) },
  parallel: { name: 'Parallel', family: 'Botnet', rarity: 'rare', text: '+0.75 boost per uploaded target that shares no code with another, with 2+ uploaded',
    score: (f) => (f.done.length >= 2 && f.lone ? { boost: 0.75 * f.lone } : null) },
  sweep: { name: 'Sweep', family: 'Botnet', rarity: 'rare', text: '×2 when every target is uploaded and no two share a code',
    score: (f) => (f.all && f.done.length >= 2 && !f.shared ? { mult: 2 } : null) },
  quorum: { name: 'Quorum', family: 'Botnet', rarity: 'legendary', text: '×(1 + 0.5 per uploaded target) when at least one target is left',
    score: (f) => (f.done.length && !f.all ? { mult: 1 + 0.5 * f.done.length } : null) },
  // Root: flat bonuses with easy conditions that fit any build.
  baseline: { name: 'Baseline', family: 'Root', text: '+0.4 boost on every matrix', score: () => ({ boost: 0.4 }) },
  payroll: { name: 'Payroll', family: 'Root', text: '+$1 after every matrix where you upload 2+ targets',
    end: (s, f) => { if (f.done.length >= 2) earn(s, 'Payroll daemon', 1); } },
  patch: { name: 'Patch', family: 'Root', text: '+10 data per uploaded target',
    score: (f) => (f.done.length ? { flat: 10 * f.done.length } : null) },
  polyglot: { name: 'Polyglot', family: 'Root', rarity: 'rare', text: '×1.3, +0.3 per other daemon family you have installed',
    score: (_f, s) => ({ mult: Math.round((1.3 + 0.3 * otherFamilies(s)) * 10) / 10 }) },
  failsafe: { name: 'Failsafe', family: 'Root', rarity: 'rare', text: '×1.25, or ×1.6 when every target is uploaded',
    score: (f) => ({ mult: f.all ? 1.6 : 1.25 }) },
  superuser: { name: 'Superuser', family: 'Root', rarity: 'legendary', text: '×1.7 on every matrix', score: () => ({ mult: 1.7 }) },
} satisfies Record<string, Daemon>;
// Polyglot: distinct non-Root families among the installed daemons.
const otherFamilies = (s: RunState): number => new Set(s.daemons.map((id: string) => (DAEMONS as Record<string, Daemon>)[id].family).filter((f: Family) => f !== 'Root')).size;
export type DaemonId = keyof typeof DAEMONS;
export const PACKERS: DaemonId[] = ['solder', 'defrag', 'zerofill'];
export const rarityOf = (id: DaemonId): Rarity => (DAEMONS[id] as Daemon).rarity ?? 'common';
export const streakOf = (id: DaemonId) => (DAEMONS[id] as Daemon).streak;
// How long a daemon's effect lasts: one matrix, or a stack kept for the whole run.
export const scopeOf = (id: DaemonId): 'matrix' | 'room' | 'run' => (DAEMONS[id] as Daemon).scope ?? (streakOf(id) ? 'run' : 'matrix');

// --- Payloads: what a matrix uploaded. Only the highest that matches scores; its level, kept for the run, adds data and mult.
// ex: a small buffer that makes this payload and no higher one, shown as its example (a test checks each).
interface PayEx { buf: string[]; l: number; targets: string[][] }
interface Payload { text: string; data: number; mult: number; met: (f: Facts) => boolean; ex: PayEx }
const EX3 = [['7A', '1C'], ['E9', '55'], ['BD', '4F']];
export const PAYLOADS = {
  all_linked: { text: 'every target, 2+ of them sharing codes', data: 8, mult: 0.05, met: (f) => f.all && f.shared > 0,
    ex: { buf: ['7A', '1C', 'E9', '55'], l: 6, targets: [['7A', '1C'], ['1C', 'E9', '55']] } },
  all_targets: { text: 'every target', data: 7, mult: 0.05, met: (f) => f.all,
    ex: { buf: ['7A', '1C', 'E9', '55'], l: 6, targets: [['7A', '1C'], ['E9', '55']] } },
  linked: { text: '2+ targets sharing codes', data: 5, mult: 0.05, met: (f) => f.shared > 0,
    ex: { buf: ['7A', '1C', 'E9', '55'], l: 6, targets: [['7A', '1C'], ['1C', 'E9'], ['BD', '4F']] } },
  multi: { text: '2+ targets', data: 4, mult: 0.1, met: (f) => f.done.length >= 2,
    ex: { buf: ['7A', '1C', 'E9', '55'], l: 6, targets: EX3 } },
  single: { text: '1 target', data: 2, mult: 0.05, met: () => true,
    ex: { buf: ['55', '7A', '1C', 'E9'], l: 6, targets: EX3 } },
} satisfies Record<string, Payload>;
export type PayloadId = keyof typeof PAYLOADS;
export const payFile = (id: PayloadId) => id + '.bin';
// payBase: the level the run keeps; payLevel adds the Hotkey bonus on top, so writes always go through payBase.
export const payBase = (s: RunState, id: PayloadId) => s.payLevels?.[id] ?? 1;
export const HOTKEY_LEVELS = { hotkey: 2, hotkey2: 3 } as const;
const hotkeyBonus = (s: RunState, id: PayloadId) => { const k = (['hotkey2', 'hotkey'] as const).find((h) => s.items.includes(h)); return k && s.hotkey === id ? HOTKEY_LEVELS[k] : 0; };
export const payLevel = (s: RunState, id: PayloadId) => payBase(s, id) + hotkeyBonus(s, id);
export const setHotkey = (s: RunState, id: PayloadId) => { s.hotkey = id; logEvent(s, 'Hotkey · bound to ' + payFile(id)); };
export const COMPILE_EVERY = 3;
// UPS: a spent battery is replaced in the shop.
export const UPS_BATTERY = 1;
export function rechargeUps(s: RunState): boolean {
  if (!s.items.includes('ups') || !s.upsUsed || s.credits < UPS_BATTERY) return false;
  s.credits -= UPS_BATTERY;
  delete s.upsUsed;
  logEvent(s, 'shop · UPS battery replaced −$' + UPS_BATTERY);
  return true;
}
// Like poker hands: level 1 already adds the payload's data; each level above it adds that data again and a mult step.
export const payEffect = (id: PayloadId, lv: number): Effect => {
  const p = PAYLOADS[id];
  return { flat: p.data * lv, ...(lv > 1 && { mult: Math.round((1 + p.mult * (lv - 1)) * 100) / 100 }) };
};
const payOf = (f: Facts): PayloadId | undefined =>
  f.done.length ? (Object.keys(PAYLOADS) as PayloadId[]).find((id) => (PAYLOADS[id] as Payload).met(f)) : undefined;
export const payloadFor = (ctx: MatrixCtx) => payOf(facts(ctx));
// Saves from before multi/single: renamed payloads keep their levels and plays, half_buffer is dropped.
const PAY_RENAME: Record<string, string> = { two_targets: 'multi', one_target: 'single' };
export function migratePayloads(s: RunState): void {
  // Items removed from the game (Slingshot) leave the rack, shelf and skip list.
  const known = (id: string) => id in ITEMS;
  s.items = s.items.filter(known);
  s.shelf = s.shelf.filter(known);
  if (s.skipped) s.skipped = s.skipped.filter(known);
  if (s.hold && !known(s.hold)) delete s.hold;
  if (s.kept && !known(s.kept)) delete s.kept;
  for (const m of [s.payLevels, s.payPlays]) for (const k of Object.keys(m ?? {})) if (!(k in PAYLOADS)) {
    if (PAY_RENAME[k]) m![PAY_RENAME[k]] = m![k];
    delete m![k];
  }
  s.zipOpen = s.zipOpen?.map(([id, n]): [string, number] => [PAY_RENAME[id] ?? id, n]).filter(([id]) => id in PAYLOADS);
  if (!s.zipOpen?.length) s.zipOpen = undefined;
}

// Restarting a matrix breaks an Uptime streak.
export function restartMatrix(s: RunState): void {
  s.restarts--;
  if (s.stacks.uptime) s.stacks.uptime = 0;
}

// gear: shop items that added something to this matrix, like daemons in fired.
// pay: the payload this matrix scores, its level and what that level adds.
// ups: the daemon whose breaking streak the UPS charge saves in this matrix.
export interface Score { base: number; flat: number; boost: number; mult: number; total: number; fired: [DaemonId, Effect][]; gear: [ItemId, Effect][]; ice: [IceId, Effect][]; charge?: boolean; svc?: Effect; deck?: Effect; pay?: [PayloadId, number, Effect]; ups?: DaemonId; held?: DaemonId[] }

// UPS: its one charge saves the first breaking streak, in daemon order; that streak keeps its stacks and does not grow.
const upsSave = (s: RunState, f: Facts, disconnected: boolean, live?: boolean): DaemonId | undefined => !s.items.includes('ups') || s.upsUsed ? undefined
  : s.daemons.find((id) => { const st = streakOf(id), n = s.stacks[id] ?? 0; return !!st && nextStack(st, n, f, s, disconnected, live) < n; });

export function scoreMatrix(ctx: MatrixCtx, s: RunState): Score {
  const f = facts(ctx);
  const sc: Score = { base: matrixData(ctx.buf, ctx.targets, ctx.worth), flat: 0, boost: 0, mult: 1, total: 0, fired: [], gear: [], ice: [] };
  const pay = payOf(f);
  if (pay) {
    const lv = payLevel(s, pay), e = payEffect(pay, lv);
    sc.flat += e.flat ?? 0;
    sc.mult *= e.mult ?? 1;
    sc.pay = [pay, lv, e];
  }
  const hit = (ctx.nodes ?? []).filter((q) => ctx.path.some((p) => p[0] === q[0] && p[1] === q[1])).length;
  const nodeId = s.items.find((id) => id.startsWith('datanode'));
  if (hit && nodeId) {
    const v = nodeData(s.items) * hit;
    sc.flat += v;
    sc.gear.push([nodeId, { flat: v }]);
  }
  const prio = prioId(s.items);
  if (prio && f.done.length) {
    const v = firstTargetData(ctx.buf, ctx.targets, ctx.worth) * (PRIO_MULT[prio] - 1);
    sc.flat += v;
    sc.gear.push([prio, { flat: v }]);
  }
  const thumb = thumbId(s.items);
  if (f.done.length && thumb) {
    const v = THUMB_DATA[thumb] * f.done.length;
    sc.flat += v;
    sc.gear.push([thumb, { flat: v }]);
  }
  const gearFlat = (id: ItemId, v: number) => { if (v && s.items.includes(id)) { sc.flat += v; sc.gear.push([id, { flat: v }]); } };
  if (f.done.length) {
    gearFlat('nullpad', NULLPAD_DATA * f.empty);
    // Zip tie: targets whose window shares a buffer slot with another uploaded target.
    const cover = coverage(ctx.buf, f.done);
    const tied = ctx.targets.reduce((a, t, i) => a + (f.done.includes(t) && windowOf(ctx.buf, t).some((j) => cover[j] >= 2) ? ctx.worth?.[i] ?? DATA_BY_LEN[t.length] : 0), 0);
    gearFlat('ziptie', Math.floor(ZIPTIE_SHARE * tied));
    const oc = (['overclock2', 'overclock'] as const).find((id) => s.items.includes(id));
    if (oc) { sc.mult *= OVERCLOCK_MULT[oc]; sc.gear.push([oc, { mult: OVERCLOCK_MULT[oc] }]); }
  }
  sc.ups = upsSave(s, f, false, ctx.live);
  for (const id of s.daemons) {
    const d = DAEMONS[id] as Daemon, n0 = s.stacks[id] ?? 0;
    const n = id === sc.ups ? s.stacks[id] : d.streak && nextStack(d.streak, n0, f, s, false, ctx.live);
    if (ctx.live && d.streak?.atEnd && n === n0) (sc.held ??= []).push(id);
    const e = d.streak ? (n ? d.streak.effect(n) : null) : d.score?.(f, s);
    if (!e) continue;
    sc.flat += e.flat ?? 0;
    sc.boost += e.boost ?? 0;
    sc.mult *= e.mult ?? 1;
    sc.fired.push([id, e]);
  }
  const sleep = sleepersPaid(ctx, s).reduce((a, i) => a + (s.deck![i].pot ?? 0) + SLEEP_DATA * ctx.path.length, 0);
  const keep = Math.round(10 * KEEP_BOOST * keepers(ctx, s)) / 10;
  if (sleep || keep) { sc.deck = { ...(sleep && { flat: sleep }), ...(keep && { boost: keep }) }; sc.flat += sleep; sc.boost += keep; }
  if (ctx.svc && (ctx.svc.data || ctx.svc.boost)) {
    sc.svc = { flat: ctx.svc.data, boost: ctx.svc.boost };
    sc.flat += ctx.svc.data;
    sc.boost += ctx.svc.boost;
  }
  const trap = ctx.trap;
  if (trap && ctx.path.some((p) => p[0] === trap[0] && p[1] === trap[1])) {
    sc.mult *= HONEYPOT_MULT;
    sc.ice.push(['honeypot', { mult: HONEYPOT_MULT }]);
  }
  const seen = ctx.radar ? ctx.path.filter((p, k) => p[0] === radarAt(ctx.radar!, k)).length : 0;
  if (seen) {
    const mult = Math.round(100 * RADAR_MULT ** seen) / 100;
    sc.mult *= mult;
    sc.ice.push(['radar', { mult }]);
  }
  if (ctx.charge) { sc.mult *= 2; sc.charge = true; }
  // Modifiers show while the path is built, but nothing scores until a target is uploaded.
  sc.total = f.done.length ? Math.floor((sc.base + sc.flat) * (1 + sc.boost) * sc.mult) : 0;
  return sc;
}

// Daemon effects that land once a matrix is over (credits, banked boosts); call before endMatrix.
export function daemonsAfterMatrix(ctx: MatrixCtx, s: RunState, disconnected: boolean): void {
  const f = facts(ctx);
  if (!f.done.length) return;
  const next = new Map(s.daemons.flatMap((id) => { const st = streakOf(id); return st ? [[id, st.next(s.stacks[id] ?? 0, f, s, disconnected)] as const] : []; }));
  const saved = upsSave(s, f, disconnected);
  if (saved) { s.upsUsed = true; logEvent(s, 'UPS · kept the ' + DAEMONS[saved].name + ' streak'); }
  for (const id of s.daemons) {
    const d = DAEMONS[id] as Daemon;
    if (next.has(id) && id !== saved) s.stacks[id] = next.get(id)!;
    d.end?.(s, f, disconnected);
  }
  s.lastStart = f.start;
}

// Keepalive tokens on the board that the route left alone.
function keepers(ctx: MatrixCtx, s: RunState): number {
  const picked = new Set(ctx.path.map((p) => p.join(',')));
  return Object.entries(ctx.tok ?? {}).filter(([k, i]) => !picked.has(k) && s.deck?.[i]?.mods.includes('keep')).length;
}

// Deck indices of the sleeper tokens on the route.
const sleepersPaid = (ctx: MatrixCtx, s: RunState) => ctx.path.map(([r, c]) => ctx.tok?.[r + ',' + c]).filter((i): i is number => i !== undefined && !!s.deck?.[i]?.mods.includes('sleep'));

// Ends a matrix: scores it, applies after-matrix daemons and banks it; s.earned then lists its credits.
// met: the bonus objective held; its reward waits for claimReward.
export function finishMatrix(s: RunState, ctx: MatrixCtx, disconnected: boolean) {
  s.earned = [];
  ctx = { ...ctx, live: false };
  const score = scoreMatrix(ctx, s);
  daemonsAfterMatrix(ctx, s, disconnected);
  if (ctx.svc && s.service) s.svcKept = keptOf(s.service, ctx.svc);
  // Sleepers: the ones on the route of a matrix with an upload were paid and start over, the rest grow.
  const paid = facts(ctx).done.length ? sleepersPaid(ctx, s) : [];
  s.deck?.forEach((t, i) => { if (t.mods.includes('sleep')) t.pot = paid.includes(i) ? 0 : (t.pot ?? 0) + SLEEP_DATA * ctx.path.length; });
  if (s.deck && ctx.slots && facts(ctx).done.length) settleSlots(s.deck, ctx.slots, deckFloor(deckCo(s)));
  if (ctx.svc?.cash) earn(s, 'service', ctx.svc.cash);
  const met = !!ctx.bounty && bountyMet(ctx.bounty, ctx);
  if (facts(ctx).all) { earn(s, 'every target uploaded', FULL_CREDIT); s.roomFull = true; }
  if (score.pay) {
    const id = score.pay[0];
    (s.payPlays ??= {})[id] = (s.payPlays[id] ?? 0) + 1;
    if (s.items.includes('compiler') && ((s.compiled ??= {})[id] = (s.compiled[id] ?? 0) + 1) % COMPILE_EVERY === 0) {
      (s.payLevels ??= {})[id] = payBase(s, id) + 1;
      logEvent(s, 'Compiler · ' + payFile(id) + ' Lv' + payBase(s, id));
    }
  }
  logEvent(s, 'matrix over' + (disconnected ? ' (disconnect)' : '') + ' · ' + facts(ctx).done.length + '/' + ctx.targets.length + ' uploaded · ' + score.total + ' data');
  if (ctx.bounty) {
    if (met) s.bonusHits?.push(bonusKey(s.loop, s.section, played(s)));
    logEvent(s, 'bonus ' + (met ? 'met' : 'missed') + ' · ' + BOUNTIES[ctx.bounty].name);
  }
  const cash = (ctx.cash ?? []).filter((q) => ctx.path.some((p) => p[0] === q[0] && p[1] === q[1])).length;
  if (cash) earn(s, 'Exploit', EXPLOIT_CASH * cash);
  if (minerIdle(s)) s.roomIdle = true;
  const out = endMatrix(s, score.total, ctx.l - ctx.buf.length);
  for (const [why, n] of s.earned) if (n) logEvent(s, 'credits +$' + n + ' · ' + why);
  return { score, met, out };
}

// Pays a met bonus once the player claims it on the summary; after the streaks moved, so a stack reward is not overwritten.
export const claimReward = (s: RunState, bounty: BountyId, reward: RewardId, tickets: TicketId[] = []) => {
  const id = payReward(s, 'bonus · ' + BOUNTIES[bounty].name, reward, tickets);
  logEvent(s, 'bonus · ' + BOUNTIES[bounty].name + ' · ' + REWARDS[id]);
  return id;
};

// Bonus objectives: one per matrix, drawn from its seed and shown from the start; meeting it pays credits.
// Bonuses are rare (one matrix per iteration), so what they pay is big.
export const BOUNTY_CREDITS = 5;
export const BOUNTY_REROLLS = 3;
export const BOUNTY_STACKS = 2;
export const BOUNTY_TICKETS = 2;
export const BOUNTIES = {
  surgical: { name: 'Surgical', text: (c?: MatrixCtx) => (c?.par ? 'every target in ' + c.par + ' picks or fewer' : 'every target in no more picks than the planted route'), met: (f: Facts, c: MatrixCtx) => f.all && f.picks <= (c.par ?? 0) },
  corners: { name: 'Corners', text: () => 'start and end in a corner', met: (f: Facts, c: MatrixCtx) => !!f.done.length && isCorner(c.path[0], c.n, c.mask) && isCorner(c.path[c.path.length - 1], c.n, c.mask) },
  clean: { name: 'Clean', text: () => 'upload with 3+ empty buffer slots', met: (f: Facts) => !!f.done.length && f.empty >= 3 },
  fullhouse: { name: 'Full house', text: () => 'every target with a full buffer', met: (f: Facts) => f.all && f.empty === 0 },
  barehands: { name: 'Bare hands', text: () => 'upload without using an item tool', met: (f: Facts, c: MatrixCtx) => !!f.done.length && !c.tools },
  tiptoe: { name: 'Tiptoe', text: () => 'upload with no move longer than 2 cells', met: (f: Facts) => !!f.done.length && f.moves.every((d) => d <= 2) },
  wild: { name: 'Wild', text: () => '2 uploaded targets through a ** slot (only with a Wildcard)', met: (f: Facts) => f.wilds >= 2 },
};
export type BountyId = keyof typeof BOUNTIES;
// Bonus matrices: BOUNTIES_PER_LOOP of an iteration's matrices outside the boss room, drawn from the run seed, carry a bonus objective.
export const BOUNTIES_PER_LOOP = 1;
// [room, matrix in room] of this iteration's bonus matrices; never in the boss room,
// nor on the run's first matrix (restarting a run would fish for one).
export function bountySpots(s: RunState): [number, number][] {
  const rooms = sections(s).slice(0, -1), total = rooms.reduce((a, r) => a + r.matrices, 0);
  const picks = shuffled(Array.from({ length: total }, (_, i) => i).filter((k) => s.loop || k), rng(hashStr(s.seed + '/bounties/' + s.loop))).slice(0, BOUNTIES_PER_LOOP);
  return picks.map((k) => {
    let i = 0;
    while (k >= rooms[i].matrices) k -= rooms[i++].matrices;
    return [i, k];
  });
}
export const bountyHere = (s: RunState) => bountySpots(s).some(([i, j]) => i === s.section && j === played(s));
// Wild only comes up for a run with a Wildcard.
export const bountyFor = (seed: number, items: ItemId[] = []): BountyId => {
  const ids = (Object.keys(BOUNTIES) as BountyId[]).filter((id) => id !== 'wild' || items.some((i) => i === 'wildcard1' || i === 'wildcard2'));
  return ids[Math.floor(rng(hashStr(seed + '/bounty'))() * ids.length)];
};
// What a met bonus pays, drawn per matrix.
export const REWARDS = {
  cash: '+$' + BOUNTY_CREDITS,
  rerolls: BOUNTY_REROLLS + ' free rerolls',
  stack: '+' + BOUNTY_STACKS + ' stacks on every streak daemon',
  legend: 'a legendary daemon in the next offer',
  double: 'a ×2 data charge for a later matrix',
  patch: '+2 or +3 Lv to your most played payload',
  tickets: BOUNTY_TICKETS + ' tickets of your choice',
};
export type RewardId = keyof typeof REWARDS;
export const BOUNTY_PATCH_ODDS = 0.25; // chance the patch reward adds 3 levels instead of 2
// The patch reward: the payload played most this run (ties: the stronger one) and its levels, fixed per matrix.
export const rewardPatch = (s: RunState): [PayloadId, number] => {
  const id = (Object.keys(PAYLOADS) as PayloadId[]).reduce((a, b) => ((s.payPlays?.[b] ?? 0) > (s.payPlays?.[a] ?? 0) ? b : a));
  return [id, rng(hashStr(s.seed + '/patch/' + s.matrix))() < BOUNTY_PATCH_ODDS ? 3 : 2];
};
export const rewardText = (s: RunState, id: RewardId) => {
  const fam = entryOf(s).family; // a fixed family may have no legendary (left)
  if (id === 'legend' && !(Object.keys(DAEMONS) as DaemonId[]).some((d) => rarityOf(d) === 'legendary' && !s.daemons.includes(d) && (!fam || DAEMONS[d].family === fam))) return 'the rarest daemons left in the next offer';
  if (id !== 'patch') return REWARDS[id];
  const [p, n] = rewardPatch(s);
  return '+' + n + ' Lv to your most played payload (' + payFile(p) + ')';
};
export const ticketRoom = (s: RunState) => !!s.deck && (s.tickets?.length ?? 0) + BOUNTY_TICKETS <= TICKETS_MAX;
// The two rewards a met bonus offers, drawn per matrix; stacks only come up with a streak daemon installed, tickets with room in the stash.
export const rewardsFor = (seed: number, daemons: DaemonId[] = [], tickets = false): RewardId[] => {
  const ids = (Object.keys(REWARDS) as RewardId[]).filter((id) => (id !== 'stack' || daemons.some((d) => streakOf(d))) && (id !== 'tickets' || tickets));
  return shuffled(ids, rng(hashStr(seed + '/reward'))).slice(0, 2);
};
// No streak daemon installed: the stack reward pays credits instead. Returns what was actually paid.
function payReward(s: RunState, why: string, id: RewardId, tickets: TicketId[]): RewardId {
  const streaks = s.daemons.filter((d) => streakOf(d));
  const note = (text: string) => s.earned.push([why + ' · ' + text, 0]);
  if (id === 'stack' && !streaks.length) id = 'cash';
  if (id === 'rerolls') { s.freeRerolls = (s.freeRerolls ?? 0) + BOUNTY_REROLLS; note(REWARDS.rerolls); }
  else if (id === 'legend') { s.legendOffer = true; note(rewardText(s, id)); }
  else if (id === 'double') { s.charges = (s.charges ?? 0) + 1; note(REWARDS.double); }
  else if (id === 'stack') { for (const d of streaks) s.stacks[d] = (s.stacks[d] ?? 0) + BOUNTY_STACKS; note(REWARDS.stack); }
  else if (id === 'patch') { const [p, n] = rewardPatch(s); note(rewardText(s, id)); (s.payLevels ??= {})[p] = payBase(s, p) + n; }
  else if (id === 'tickets') { (s.tickets ??= []).push(...tickets); note(tickets.map((t) => ITEMS[t].name).join(' + ') + ' tickets'); }
  else earn(s, why, BOUNTY_CREDITS);
  (s.bonus ??= []).push(id);
  return id;
}
export const bountyMet = (id: BountyId, ctx: MatrixCtx) => BOUNTIES[id].met(facts(ctx), ctx);
export const travelledOf = (ctx: MatrixCtx) => facts(ctx).travelled;

// Repeater: a planted-route cell inside exactly one target pushes its code twice; that target gets the doubled code
// and the buffer one more slot, so the plant stays solvable. Returns the cell.
export function plantRepeat(seed: number, p: Puzzle): Cell | undefined {
  if (!p.path) return;
  const buf = planBuf(p);
  const cover = coverage(buf, p.targets);
  const spots = cover.flatMap((k, i) => (k === 1 ? [i] : []));
  if (!spots.length) return;
  const i = spots[Math.floor(rng(hashStr(seed + '/repeat'))() * spots.length)];
  const t = p.targets.find((t) => contains(buf, t) && windowOf(buf, t).includes(i))!;
  const j = i - windowOf(buf, t)[0];
  t.splice(j, 0, t[j]);
  p.l++;
  return p.path[i];
}

// Glob: one code of one target becomes **, which takes any code; the same for a matrix seed.
export function globTarget(seed: number, targets: string[][]): void {
  const r = rng(hashStr(seed + '/glob'));
  const t = targets[Math.floor(r() * targets.length)];
  t[Math.floor(r() * t.length)] = WILD;
}

// Seed key of a visit between rooms; iterations after the first get their own offers and shelves.
const visit = (s: RunState) => s.section + (s.loop ? '.' + s.loop : '');

// With every slot full the offer still comes; taking one swaps out an installed daemon.
// Daemon packs (docs/DESIGN.md "Paczki daemonów"): the offer is two sealed packs to choose from, each one family, two families or a mix,
// sometimes guaranteeing a rare or a legendary. A fixed-family entry gets a single pack; the legendary bonus is one pack of two legendaries.
export type PackKind = 'one' | 'duo' | 'mix' | 'legend2';
export type DaemonPack = { kind: PackKind; fams: Family[]; tier?: 'rare' | 'legendary'; cards: DaemonId[] };
export const PACK_TIER = { rare: 0.15, legendary: 0.04 }; // chance a pack is labelled RARE+ / LEGENDARY+
export const PACK_SIZE = 3, PACK_MEGA = 0.1; // now and then a mega pack holds 4
export const PACK_KIND = { mix: 0.5, duo: 0.35 }; // the rest (15%) is a single family
const FAMILIES: Family[] = ['Splicer', 'Ghost', 'Runner', 'Cron', 'Botnet', 'Root'];
const RANK: Record<Rarity, number> = { common: 0, rare: 1, legendary: 2 };
// The label's tier is guaranteed (falling back to the next rarity down when the pack's pool has none); the other cards roll as usual.
function fillPack(s: RunState, fams: Family[], size: number, tier: DaemonPack['tier'], taken: DaemonId[], r: () => number): DaemonId[] {
  const free = (Object.keys(DAEMONS) as DaemonId[]).filter((id) => !s.daemons.includes(id) && !taken.includes(id) && fams.includes(DAEMONS[id].family));
  const pool = shuffled(free.filter((id) => !s.lastOffer?.includes(id)), r);
  if (pool.length < size) pool.push(...shuffled(free.filter((id) => s.lastOffer?.includes(id)), r)); // a small pool reuses the last offer
  const out: DaemonId[] = [];
  if (tier) { const g = pool.find((id) => rarityOf(id) === tier) ?? (tier === 'legendary' ? pool.find((id) => rarityOf(id) === 'rare') : undefined); if (g) out.push(g); }
  while (out.length < size && out.length < pool.length) {
    const x = r(), t: Rarity = x < RARITY.legendary ? 'legendary' : x < RARITY.legendary + RARITY.rare ? 'rare' : 'common';
    let left = pool.filter((id) => !out.includes(id));
    const has = new Set(out.map((id) => DAEMONS[id].family));
    if (fams.length === 2 && out.length === size - 1 && has.size < 2) { const miss = left.filter((id) => !has.has(DAEMONS[id].family)); if (miss.length) left = miss; } // a duo's last card shows the missing family
    out.push(left.find((id) => rarityOf(id) === t) ?? left[0]);
  }
  return out.sort((a, b) => RANK[rarityOf(a)] - RANK[rarityOf(b)]); // common → rare → legendary: the best card opens last
}
export function offerPacks(s: RunState): DaemonPack[] {
  const r = rng(hashStr(s.seed + '/packs/' + visit(s)));
  const fam = entryOf(s).family, size = PACK_SIZE;
  const left = (f: Family) => (Object.keys(DAEMONS) as DaemonId[]).some((id) => DAEMONS[id].family === f && !s.daemons.includes(id));
  // The label promises only what the pack really holds (a pool with no legendary left falls back to rare).
  const label = (cards: DaemonId[], tier: DaemonPack['tier']): DaemonPack['tier'] =>
    tier && cards.some((id) => rarityOf(id) === tier) ? tier : tier && cards.some((id) => rarityOf(id) === 'rare') ? 'rare' : undefined;
  if (s.legendOffer) { // bonus: two legendaries to choose from (rares when legendaries run out)
    const cards: DaemonId[] = [];
    const pool = shuffled((Object.keys(DAEMONS) as DaemonId[]).filter((id) => !s.daemons.includes(id) && (!fam || DAEMONS[id].family === fam)), r);
    for (const t of ['legendary', 'rare', 'common'] as Rarity[]) for (const id of pool) if (cards.length < 2 && rarityOf(id) === t) cards.push(id);
    if (cards.length) return [{ kind: 'legend2', fams: [...new Set(cards.map((id) => DAEMONS[id].family))], tier: label(cards, 'legendary'), cards: cards.sort((a, b) => RANK[rarityOf(a)] - RANK[rarityOf(b)]) }];
  }
  const tierRoll = (): DaemonPack['tier'] => { const x = r(); return x < PACK_TIER.legendary ? 'legendary' : x < PACK_TIER.legendary + PACK_TIER.rare ? 'rare' : undefined; };
  if (fam) { const tier = tierRoll(), cards = fillPack(s, [fam], size, tier, [], r); return cards.length ? [{ kind: 'one', fams: [fam], tier: label(cards, tier), cards }] : []; }
  const out: DaemonPack[] = [], fams = FAMILIES.filter(left);
  const avail = (pick: Family[]) => (Object.keys(DAEMONS) as DaemonId[]).filter((id) => pick.includes(DAEMONS[id].family) && !s.daemons.includes(id) && !out.some((p) => p.cards.includes(id))).length;
  for (let n = 0; n < 2 && fams.length; n++) {
    let pick: Family[] = FAMILIES;
    const size = r() < PACK_MEGA ? PACK_SIZE + 1 : PACK_SIZE;
    for (let tries = 0; tries < 40; tries++) { // a full pack with a different look from the first one; a mix is the fallback
      const x = r(), kind: PackKind = x < PACK_KIND.mix ? 'mix' : x < PACK_KIND.mix + PACK_KIND.duo && fams.length > 1 ? 'duo' : 'one';
      const sub = shuffled([...fams], r).slice(0, kind === 'duo' ? 2 : 1), p = kind === 'mix' ? FAMILIES : FAMILIES.filter((f) => sub.includes(f));
      if (avail(p) >= size && !out.some((o) => o.fams.join() === p.join())) { pick = p; break; }
    }
    const tier = tierRoll(), cards = fillPack(s, pick, size, tier, out.flatMap((p) => p.cards), r);
    if (cards.length) out.push({ kind: pick.length === 6 ? 'mix' : pick.length === 2 ? 'duo' : 'one', fams: pick, tier: label(cards, tier), cards });
  }
  return out;
}

const shuffled = <T>(a: T[], r: () => number) => {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// One line of the move preview: the daemon, what it gives so far (now), what this pick adds, an optional note.
// kind picks the colour: data, or boost/multiplier.
export interface Preview { id?: DaemonId; name: string; now?: string; add: string; kind: 'data' | 'boost'; note?: string }

// What the owned path daemons would make of picking `cell` next. Shown for the cell under the cursor only,
// so the player still plans the route. jumps: path indices reached off the lane, which are no moves.
export function movePreview(path: Cell[], cell: Cell, n: number, daemons: DaemonId[], jumps: number[] = [], ports?: Puzzle['ports'], stay: number[] = [], mask?: string[], grid?: string[][]): Preview[] {
  const out: Preview[] = [];
  const from = (c: Cell, i: number) => (!stay.includes(i) && partner({ ports }, ...c)) || c;
  const prev = path[path.length - 1], before = path[path.length - 2];
  const lanes = laneMoves(path, jumps, ports, stay), moves = lanes.map(([a, b]) => moveLen(a, b));
  const num = (x: number) => (x ? String(x) : undefined);
  if (daemons.includes('corner') && isCorner(cell, n, mask) && !isCorner(path[0], n, mask)) {
    out.push({ id: 'corner', name: path.length ? 'corner' : 'corner start', add: '×1.5', kind: 'boost', ...(path.length ? { note: 'if the path ends here' } : {}) });
  }
  if (prev && daemons.includes('longjump') && endToEnd(from(prev, path.length - 1), cell, n, mask)) {
    out.push({ id: 'longjump', name: 'long jump', now: num(LONGJUMP_DATA * lanes.filter(([a, b]) => endToEnd(a, b, n, mask)).length), add: '+' + LONGJUMP_DATA, kind: 'data' });
  }
  if (before && daemons.includes('zigzag') && moveLen(from(prev, path.length - 1), cell) > moveLen(from(before, path.length - 2), prev)) {
    out.push({ id: 'zigzag', name: 'zigzag', now: num(0.5 * moves.filter((d, i) => i > 0 && d > moves[i - 1]).length), add: '+0.5 boost', kind: 'boost' });
  }
  if (daemons.some((id) => PACKERS.includes(id))) {
    const a = packing({ path, n, grid, mask }), b = packing({ path: [...path, cell], n, grid, mask }), j = b.joints - a.joints, k = b.packed - a.packed, k2 = b.snug - a.snug;
    const tenth = (x: number) => Math.round(x * 10) / 10;
    if (j && daemons.includes('solder')) out.push({ id: 'solder', name: 'solder', now: num(SOLDER_DATA * a.joints), add: '+' + SOLDER_DATA * j, kind: 'data' });
    if (k2 && daemons.includes('defrag')) out.push({ id: 'defrag', name: 'defrag', now: num(tenth(DEFRAG_BOOST * a.snug)), add: '+' + tenth(DEFRAG_BOOST * k2) + ' boost', kind: 'boost' });
    if (k && daemons.includes('zerofill')) out.push({ id: 'zerofill', name: 'zero-fill', add: '×' + tenth(1 + ZEROFILL_MULT * b.packed), kind: 'boost' });
  }
  return out;
}

// Shop items: hardware bought with credits and kept for the run. Daemons change the scoring; items change the matrix
// or the rules, with no family, so any of them can feed any build. An upgrade is sold only to owners of the version it needs and replaces it.
interface Item { name: string; ver: string; kind: string; price: number; text: string; needs?: string; u?: 2 | 3; mode?: 'rootkit'; ticket?: true } // u: rack slots taken, 1 by default; mode: sold only there; ticket: kept in the stash, not the rack
export const ITEMS = {
  buffer1: { name: 'Buffer', ver: '1.0', kind: 'memory module', price: 4, text: '+1 buffer slot in every matrix' },
  buffer2: { name: 'Buffer', ver: '2.0', kind: 'dual channel', price: 4, text: 'Upgrades v1.0 with one more slot: +2 in every matrix', needs: 'buffer1' },
  shortkey: { name: 'Short key', ver: '1.0', kind: 'cut key', price: 3, text: 'The longest target is 1 code shorter; the buffer keeps its size' },
  linker1: { name: 'Linker', ver: '1.0', kind: 'patch cable', price: 4, text: 'One more target starts with the last code of another' },
  linker2: { name: 'Linker', ver: '2.0', kind: 'twin cable', price: 4, text: 'Upgrades v1.0: one link also shares 2 codes (targets of 3+ codes)', needs: 'linker1' },
  wildcard1: { name: 'Wildcard', ver: '1.0', kind: 'master key', price: 4, text: 'In every matrix one random cell off the solution path turns into **, which fits any code. It can be picked only once: Loopback and Rewind cannot reuse it' },
  wildcard2: { name: 'Wildcard', ver: '2.0', kind: 'tuned master key', price: 4, text: 'Upgrades v1.0: before your first move you choose the cell that turns into ** (not the ×2 cell)', needs: 'wildcard1' },
  datanode: { name: 'Data node', ver: '1.0', kind: 'SSD', price: 3, text: 'One cell in every matrix holds +15 data: route through it and upload a target to bank it' },
  datanode2: { name: 'Data node', ver: '2.0', kind: 'NVMe SSD', price: 3, text: 'Upgrades v1.0: the node cell holds +40 data', needs: 'datanode' },
  datanode3: { name: 'Data node', ver: '3.0', kind: 'NVMe RAID', price: 5, text: 'Upgrades v2.0: two node cells in every matrix, +60 data each', needs: 'datanode2' },
  prio1: { name: 'Priority', ver: '1.0', kind: 'QoS chip', price: 4, text: 'The first target you upload pays ×2 data' },
  prio2: { name: 'Priority', ver: '2.0', kind: 'QoS ASIC', price: 4, text: 'Upgrades v1.0: the first target you upload pays ×4 data', needs: 'prio1' },
  split1: { name: 'Split', ver: '1.0', kind: 'Y-splitter', price: 4, text: 'Before your first move, cut one target of 3+ codes at its random cut mark; its data splits by the length of each part' },
  split2: { name: 'Split', ver: '2.0', kind: 'tunable splitter', price: 3, text: 'Upgrades v1.0: you choose where the target of 3+ codes is cut', needs: 'split1' },
  sidedoor: { name: 'Side door', ver: '1.0', kind: 'lockpick set', price: 3, text: 'Your first pick may come from any edge; a corner lets the next pick take its row or its column' },
  bridge: { name: 'Bridge', ver: '1.0', kind: 'antenna', price: 3, text: 'Once per matrix, arm it to jump off your lane to a free cell next to your last pick, diagonals too; daemons skip the jump as a move' },
  bridge2: { name: 'Bridge', ver: '2.0', kind: 'long-range antenna', price: 4, text: 'Upgrades v1.0: the jump reaches any free cell on the matrix, even before your first pick', needs: 'bridge', u: 2 },
  loopback1: { name: 'Loopback', ver: '1.0', kind: 'loopback plug', price: 3, text: 'Once per matrix, arm it to pick a used cell in your lane again; its code goes into the buffer once more' },
  loopback2: { name: 'Loopback', ver: '2.0', kind: 'twin loopback', price: 3, text: 'Upgrades v1.0: the used cell can be anywhere on the matrix; daemons skip that jump as a move', needs: 'loopback1' },
  // Cheap, modest modules: filler for the shelf and a use for spare credits.
  thumb: { name: 'Thumb drive', ver: '1.0', kind: 'USB stick', price: 2, text: '+3 data for every uploaded target' },
  thumb2: { name: 'Thumb drive', ver: '2.0', kind: 'USB 3 stick', price: 3, text: 'Upgrades v1.0: +10 data for every uploaded target', needs: 'thumb' },
  thumb3: { name: 'Thumb drive', ver: '3.0', kind: 'USB4 stick', price: 4, text: 'Upgrades v2.0: +25 data for every uploaded target', needs: 'thumb2' },
  chip: { name: 'Credit chip', ver: '1.0', kind: 'smart card', price: 2, text: 'Click to switch modes (not mid-matrix). pool: +$1 for every room you clear in pool mode. idle: +$1 per 2 empty buffer slots in a matrix with an upload, max $3 per matrix' },
  ping: { name: 'Ping', ver: '1.0', kind: 'network probe', price: 2, text: 'Before your first move, marks a top-row cell where a solution starts' },
  heatsink: { name: 'Heatsink', ver: '1.0', kind: 'cooler', price: 2, text: 'Corruption locks cells 1 move shorter; for good becomes 2 moves' },
  sim: { name: 'Burner SIM', ver: '1.0', kind: 'prepaid SIM', price: 3, text: 'Once per room, before your first move, swap the matrix for a fresh one' },
  glob: { name: 'Glob', ver: '1.0', kind: 'pattern ROM', price: 4, text: 'In every matrix one code of one target turns into **, which takes any code' },
  repeater: { name: 'Repeater', ver: '1.0', kind: 'signal repeater', price: 3, text: 'In every matrix one cell (×2) puts its code in the buffer twice; one target holds that code doubled' },
  rewind: { name: 'Rewind', ver: '1.0', kind: 'tape deck', price: 4, text: 'Once per matrix, take back your last pick: its code stays, so uploads stay, but the cell is free, your lane returns and the buffer gains a slot' },
  socket: { name: 'Co-processor', ver: '1.0', kind: 'daemon socket', price: 8, text: '+1 daemon slot; selling it with every slot full drops a daemon of your choice' },
  mux: { name: 'Mux', ver: '1.0', kind: 'multiplexer', price: 3, text: 'Once per matrix, arm it so the next pick may stay in the line you are in or take the crossing one' },
  nullpad: { name: 'Null pad', ver: '1.0', kind: 'padding ROM', price: 3, text: '+8 data per empty buffer slot in a matrix with an upload' },
  ziptie: { name: 'Zip tie', ver: '1.0', kind: 'cable tie', price: 4, text: 'An uploaded target that shares a code with another uploaded target pays +50% data' },
  ups: { name: 'UPS', ver: '1.0', kind: 'battery backup', price: 4, u: 2, text: 'One charge: the first daemon streak that would break keeps its stacks. A new battery in the shop recharges it; a spent UPS sells for less' },
  hotkey: { name: 'Hotkey', ver: '1.0', kind: 'macro key', price: 3, text: 'Choose a payload: while installed it is 2 levels higher' },
  hotkey2: { name: 'Hotkey', ver: '2.0', kind: 'macro pad', price: 3, text: 'Upgrades v1.0: the chosen payload is 3 levels higher', needs: 'hotkey' },
  server1: { name: 'Server blade', ver: '1.0', kind: 'rootkit host', price: 0, u: 2, mode: 'rootkit', text: 'Runs your service with up to 40% of a full server’s CPU. Edit the service in the shop' },
  server2: { name: 'Server blade', ver: '2.0', kind: 'rootkit host', price: 5, u: 2, mode: 'rootkit', text: 'Upgrades v1.0: 60% CPU, and unlocks boost from counters, counter checks and safes', needs: 'server1' },
  server3: { name: 'Server blade', ver: '3.0', kind: 'rootkit host', price: 7, u: 3, mode: 'rootkit', text: 'Upgrades v2.0: 100% CPU, and unlocks “matrix won’t end: keep picking”', needs: 'server2' },
  compiler: { name: 'Compiler', ver: '1.0', kind: 'build server', price: 6, u: 2, text: 'Every 3rd time a payload scores, it gains a level for good' },
  bitshift: { name: 'Bitshift', ver: '1.0', kind: 'shift register', price: 3, text: 'Once per matrix, before your first move, rotate the codes of one target (A B C → B C A)' },
  overclock: { name: 'Overclock', ver: '1.0', kind: 'overclocked CPU', price: 7, u: 2, text: '×1.5 on every matrix' },
  overclock2: { name: 'Overclock', ver: '2.0', kind: 'overclocked CPU', price: 4, u: 2, text: 'Upgrades v1.0: ×1.8 on every matrix', needs: 'overclock' },
  exploit: { name: 'Exploit', ver: '1.0', kind: 'zero-day', price: 3, text: 'One cell in every matrix holds $: picking it pays +$1' },
  exploit2: { name: 'Exploit', ver: '2.0', kind: 'exploit kit', price: 3, text: 'Upgrades v1.0: two $ cells in every matrix, +$1 each', needs: 'exploit' },
  snapshot: { name: 'Snapshot', ver: '1.0', kind: 'VM image', price: 5, text: 'Once per room, after a matrix with every target uploaded, the next matrix can be the same board, with your script loaded' },
  t_zip: { name: 'Compress', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a code: for the rest of the run, picking it does not use a buffer slot' },
  t_dual: { name: 'Fork', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a code: for the rest of the run it also holds a second code' },
  t_port: { name: 'Port', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a code: for the rest of the run it is one end of a port pair, starting now; the other end lands at random' },
  t_sleep: { name: 'Sleeper', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a code: it gathers +2 data per pick in every matrix and pays it all when on your route' },
  t_keep: { name: 'Keepalive', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a code: for the rest of the run it gives +0.2 boost in every matrix where it is on the board and you do not pick it' },
  t_clone: { name: 'Clone', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a buffer slot: after an upload the code in it gets a copy in your deck' },
  t_shred: { name: 'Shred', ver: '1.0', kind: 'license key', price: 1, ticket: true, text: 'Before your first pick, choose a buffer slot: after an upload the code in it leaves your deck' },
} satisfies Record<string, Item>;
export type ItemId = keyof typeof ITEMS;
export const SHELF = 4;
// Thumb drive data per uploaded target: v1.0, v2.0, v3.0.
export const THUMB_DATA = { thumb: 3, thumb2: 10, thumb3: 25 } as const;
const thumbId = (items: ItemId[]) => (['thumb3', 'thumb2', 'thumb'] as const).find((id) => items.includes(id));
export const thumbData = (items: ItemId[]) => { const id = thumbId(items); return id ? THUMB_DATA[id] : 0; };
export const PRIO_MULT = { prio1: 2, prio2: 4 } as const;
export const NULLPAD_DATA = 8, ZIPTIE_SHARE = 0.5, OVERCLOCK_MULT = { overclock: 1.5, overclock2: 1.8 };
// Data of the first uploaded target: the one whose first match ends earliest in the buffer; on a tie, the richer one.
// Index of the first uploaded target (the richer one on a tie), -1 if none.
export function firstTarget(buf: string[], targets: string[][], worth?: number[]): number {
  let end = Infinity, best = 0, at = -1;
  targets.forEach((t, i) => {
    if (!contains(buf, t)) return;
    const e = windowOf(buf, t)[t.length - 1], v = worth?.[i] ?? DATA_BY_LEN[t.length];
    if (e < end || (e === end && v > best)) { end = e; best = v; at = i; }
  });
  return at;
}
export function firstTargetData(buf: string[], targets: string[][], worth?: number[]): number {
  const i = firstTarget(buf, targets, worth);
  return i < 0 ? 0 : worth?.[i] ?? DATA_BY_LEN[targets[i].length];
}
export const prioId = (items: ItemId[]) => (['prio2', 'prio1'] as const).find((id) => items.includes(id));
// The rack holds RACK_BASE modules; more slots cost more each, up to RACK_MAX. A sold module returns half of what it cost.
export const RACK_BASE = 4;
export const RACK_MAX = 9;
// Rootkit: the server comes with its own two slots.
const rackBase = (s: Pick<RunState, 'mode'>) => RACK_BASE + (s.mode ? 2 : 0);
export const isServer = (id: ItemId) => id.startsWith('server');
export const serverVer = (items: ItemId[]) => (items.includes('server3') ? 3 : items.includes('server2') ? 2 : 1);
export const serverCap = (items: ItemId[]) => [40, 60, 100][serverVer(items) - 1];
// Every Rootkit shop sells the next server version, off the shelf.
export const nextServer = (s: RunState): ItemId | undefined => (s.mode && ([undefined, 'server2', 'server3', undefined] as const)[serverVer(s.items)]);
// The first extra slot is cheaper: $3, then $6, $8, $10, $12.
// With a deck rack slots are $1 cheaper: a deck board is a bit harder and tickets also want money.
export const slotCost = (s: RunState) => { const bought = s.rack - rackBase(s); return (bought ? 4 + 2 * bought : 3) - (s.deck ? 1 : 0); };
// The Co-processor module adds one daemon slot.
export const daemonSlots = (s: RunState) => DAEMON_SLOTS + (s.items.includes('socket') ? 1 : 0);
export const unitsOf = (id: ItemId) => item(id).u ?? 1;
export const usedSlots = (s: RunState) => s.items.reduce((a, id) => a + unitsOf(id), 0);
// An upgrade frees the slots of the version it replaces.
export const rackFull = (s: RunState, id: ItemId) => { const n = item(id).needs as ItemId | undefined; return s.rack - usedSlots(s) + (n ? unitsOf(n) : 0) < unitsOf(id); };
export const sellValue = (id: ItemId) => Math.floor([id, ...olderVersions(id)].reduce((a, x) => a + item(x).price, 0) / 2);
// What selling pays in this run: a charged UPS sells for UPS_SELL, a spent one for a battery less.
export const UPS_SELL = 3;
export const sellFor = (s: RunState, id: ItemId) => (id === 'ups' ? UPS_SELL - (s.upsUsed ? UPS_BATTERY : 0) : sellValue(id));
export const REROLL_COST = 0;
// The first reroll on a shop visit is free, each next one costs $1 more; bonus rerolls cover the paid steps.
export const rerollCost = (s: RunState) => REROLL_COST + s.rerolls;
// Swapping in an offered daemon costs by the rarity of the one thrown out.
export const SWAP_COST: Record<Rarity, number> = { common: 2, rare: 4, legendary: 6 };
export const swapCost = (out: DaemonId) => SWAP_COST[rarityOf(out)];

const item = (id: ItemId): Item => ITEMS[id];
// The versions an upgrade replaced, newest first: datanode3 -> datanode2, datanode.
export const olderVersions = (id: ItemId): ItemId[] => { const n = item(id).needs as ItemId | undefined; return n ? [n, ...olderVersions(n)] : []; };

// Not owned, not yet replaced by an upgrade, an upgrade only over the version it needs.
export const forSale = (s: RunState) => (Object.keys(ITEMS) as ItemId[]).filter((id) => !s.items.includes(id) && !entryOf(s).banned?.includes(id) && !item(id).mode && !('ticket' in item(id))
  && (!item(id).needs || s.items.includes(item(id).needs as ItemId)) && !s.items.some((o) => olderVersions(o).includes(id)));

// Odds of an item already shown, per time it was rerolled away (this visit, or last visit for the first shelf), against 1 for the rest.
export const SKIPPED_ODDS = 0.25;
// Odds of an upgrade (v2/v3 of an owned item) against 1 for the rest.
export const UPGRADE_ODDS = 1.5;
// Fills the shelf for a shop visit, the same for a given run seed and section; a paid reroll draws again.
// A locked item (hold) stays through rerolls; the one locked last visit (kept) opens the first shelf, then rerolls like the rest.
export function stockShop(s: RunState, reroll = false): boolean {
  let avoid: ItemId[];
  if (reroll) {
    const cost = rerollCost(s);
    if (cost && s.freeRerolls) s.freeRerolls--;
    else if (s.credits < cost) return false;
    else s.credits -= cost;
    s.rerolls++;
    s.skipped = [...(s.skipped ?? []), ...s.shelf.filter((id) => id !== s.hold)];
    avoid = s.skipped;
    logEvent(s, 'shop · reroll');
  } else {
    s.rerolls = 0; avoid = s.skipped ?? []; s.skipped = [];
    s.kept = s.hold; delete s.hold;
  }
  const open = forSale(s);
  if (s.kept && !open.includes(s.kept)) delete s.kept;
  const pinned = [reroll ? undefined : s.kept, s.hold].filter((id): id is ItemId => !!id && open.includes(id));
  const r = rng(hashStr(s.seed + '/shop/' + visit(s) + '/' + s.rerolls));
  const weight = (id: ItemId) => SKIPPED_ODDS ** avoid.filter((x) => x === id).length * (item(id).needs ? UPGRADE_ODDS : 1);
  // Weighted shuffle: key r^(1/w), highest keys win.
  s.shelf = pinned.concat(open.filter((id) => !pinned.includes(id)).map((id) => [r() ** (1 / weight(id)), id] as const)
    .sort((a, b) => b[0] - a[0]).map(([, id]) => id)).slice(0, entryOf(s).shelf ?? SHELF);
  // One ticket per visit; a reroll brings another kind (none once it is sold).
  if (s.deck && (!reroll || s.ticket)) s.ticket = drawTicket(rng(hashStr(s.seed + '/ticket/' + visit(s) + '/' + s.rerolls))(), reroll ? s.ticket : undefined);
  return true;
}
// Locks one shelf item for the next visit (free); clicking it again unlocks. An item that came locked cannot be locked again.
export function lockItem(s: RunState, id: ItemId): boolean {
  if (!s.shelf.includes(id) || id === s.kept) return false;
  if (s.hold === id) delete s.hold; else s.hold = id;
  return true;
}

// patch.zip: one per shop visit; opening it shows ZIP_PICKS random payloads (seeded per visit), the player keeps one.
export const ZIP_PRICE = 1, ZIP_PICKS = 3, ZIP_DOUBLE_ODDS = 0.15;
export const zipSold = (s: RunState) => s.zipVisit === visit(s);
export function buyZip(s: RunState): boolean {
  if (zipSold(s) || s.credits < ZIP_PRICE) return false;
  s.credits -= ZIP_PRICE;
  s.zipVisit = visit(s);
  const r = rng(hashStr(s.seed + '/zip/' + visit(s)));
  s.zipOpen = shuffled(Object.keys(PAYLOADS), r).slice(0, ZIP_PICKS).map((id) => [id, r() < ZIP_DOUBLE_ODDS ? 2 : 1]);
  logEvent(s, 'shop · patch.zip −$' + ZIP_PRICE);
  return true;
}
export function pickZip(s: RunState, i: number): boolean {
  const p = s.zipOpen?.[i];
  if (!p) return false;
  const id = p[0] as PayloadId;
  (s.payLevels ??= {})[id] = payBase(s, id) + p[1];
  s.zipOpen = undefined;
  logEvent(s, 'shop · ' + id + '.patch installed · ' + payFile(id) + ' Lv' + payLevel(s, id));
  return true;
}

export function buy(s: RunState, id: ItemId): boolean {
  const it = item(id), price = it.price;
  if (it.ticket) {
    if (!(s.ticket === id || s.shelf.includes(id)) || s.credits < price || (s.tickets ??= []).length >= TICKETS_MAX) return false; // on the shelf: shops saved before the ticket place
    s.credits -= price;
    s.tickets.push(id as TicketId);
    if (s.ticket === id) delete s.ticket;
    s.shelf = s.shelf.filter((o) => o !== id);
    if (s.hold === id) delete s.hold;
    if (s.kept === id) delete s.kept;
    logEvent(s, 'shop · bought ' + it.name + ' ticket −$' + price);
    return true;
  }
  if (!(s.shelf.includes(id) || id === nextServer(s)) || s.credits < price || rackFull(s, id)) return false;
  s.credits -= price;
  s.items = s.items.filter((o) => o !== it.needs).concat(id);
  s.restarts = Math.max(s.restarts, restartsFor(s)); // a SIM bought in the shop works in the next room
  s.shelf = s.shelf.filter((o) => o !== id);
  if (s.hold === id) delete s.hold;
  if (s.kept === id) delete s.kept;
  logEvent(s, 'shop · bought ' + itemName(id) + ' −$' + price + (it.needs ? ' (replaces ' + itemName(it.needs as ItemId) + ')' : ''));
  return true;
}

export function buySlot(s: RunState): boolean {
  if (s.rack >= RACK_MAX || s.credits < slotCost(s)) return false;
  logEvent(s, 'shop · rack slot +1 −$' + slotCost(s));
  s.credits -= slotCost(s);
  s.rack++;
  return true;
}

export const canSell = (s: RunState, id: ItemId) => { const n = entryOf(s).noSell; return !isServer(id) && n !== true && ![id, ...olderVersions(id)].some((x) => n?.includes(x)); };

// A daemon that leaves takes its stack with it, the Painter its paint too.
const forget = (s: RunState, id: DaemonId) => {
  delete s.stacks[id];
  if (id === 'painter') { delete s.paint; delete s.paintFaded; }
};

// Selling the Co-processor with every daemon slot full drops `drop`, at no cost.
export function sell(s: RunState, id: ItemId, drop?: DaemonId): boolean {
  if (!s.items.includes(id) || !canSell(s, id)) return false;
  if (id === 'socket' && s.daemons.length > DAEMON_SLOTS) {
    if (!drop || !s.daemons.includes(drop)) return false;
    s.daemons = s.daemons.filter((d) => d !== drop);
    forget(s, drop);
  }
  const paid = sellFor(s, id);
  s.credits += paid;
  s.items = s.items.filter((o) => o !== id);
  if (id.startsWith('hotkey')) delete s.hotkey;
  if (id === 'ups') delete s.upsUsed;
  s.restarts = Math.min(s.restarts, restartsFor(s));
  logEvent(s, 'shop · sold ' + itemName(id) + ' +$' + paid + (drop && !s.daemons.includes(drop) ? ' · dropped ' + dmnFile(drop) : ''));
  return true;
}

// With every slot full, taking an offered daemon swaps an installed one out, at a steep price.
export function swapDaemon(s: RunState, out: DaemonId, id: DaemonId): boolean {
  const i = s.daemons.indexOf(out);
  const cost = swapCost(out);
  if (s.credits < cost || i < 0) return false;
  s.credits -= cost;
  s.daemons[i] = id;
  forget(s, out);
  logEvent(s, 'offer · swapped ' + dmnFile(out) + ' for ' + dmnFile(id) + ' −$' + cost);
  return true;
}

const allCells = (p: Puzzle) => p.grid.flatMap((row, r) => row.map((_, c): Cell => [r, c]));

export const NODE_DATA = 15;
export const nodeData = (items: ItemId[]) => (items.includes('datanode') ? NODE_DATA : items.includes('datanode2') ? 40 : 60);
const NODE_ON_PATH = 0.2;

// Item cells of a matrix, the same for its seed: the Wildcard v1.0 cell never lies on the planted solution path,
// each Data node cell only in about one matrix in five (v3.0 has two).
// rep: the Repeater cell, which a $ cell never takes.
export function placeCells(seed: number, p: Puzzle, items: ItemId[], rep?: Cell): { wild?: Cell; nodes: Cell[]; cash: Cell[] } {
  const r = rng(hashStr(seed + '/cells'));
  const cells = allCells(p);
  const onPath = (c: Cell) => !!p.path?.some((q) => q[0] === c[0] && q[1] === c[1]);
  const pickCell = (pool: Cell[]) => pool[Math.floor(r() * pool.length)];
  const open = cells.filter((c) => p.grid[c[0]][c[1]] !== BLOCK);
  const wild = items.includes('wildcard1') ? pickCell(open.filter((c) => !onPath(c))) : undefined;
  const count = items.includes('datanode3') ? 2 : items.some((id) => id.startsWith('datanode')) ? 1 : 0;
  const nodes: Cell[] = [];
  // Draws in the same order as before v3.0, so the first node of a seed stays where it was.
  for (let k = 0; k < count; k++) {
    const on = r() < NODE_ON_PATH;
    const c = pickCell(open.filter((c) => c !== wild && !nodes.includes(c) && onPath(c) === on));
    if (c) nodes.push(c);
  }
  // Exploit draws last, so owning one moves no other cell.
  const cash: Cell[] = [];
  const taken = (c: Cell) => [wild, rep, ...nodes, ...cash].some((q) => q && q[0] === c[0] && q[1] === c[1]);
  for (let k = items.includes('exploit2') ? 2 : items.includes('exploit') ? 1 : 0; k > 0; k--) {
    const c = pickCell(open.filter((c) => !taken(c)));
    if (c) cash.push(c);
  }
  return { wild, nodes, cash };
}

export const HONEYPOT_MULT = 0.5;
export const EXPLOIT_CASH = 1;
// Honeypot: a free cell off the planted path, clear of the item cells.
export function trapCell(seed: number, p: Puzzle, avoid: (Cell | undefined)[]): Cell | undefined {
  const r = rng(hashStr(seed + '/trap'));
  const same = (a: Cell, b?: Cell) => !!b && a[0] === b[0] && a[1] === b[1];
  const pool = allCells(p)
    .filter((c) => p.grid[c[0]][c[1]] !== BLOCK && !p.path?.some((q) => same(c, q)) && !avoid.some((a) => same(c, a)));
  return pool[Math.floor(r() * pool.length)];
}

// Radar: the row under the beam at the k-th pick. rows: the rows that have cells.
export const RADAR_MULT = 0.8; // per pick under the beam
export interface Radar { rows: number[]; start: number }
export const radarAt = (x: Radar, k: number) => x.rows[(x.start + k) % x.rows.length];
// Never starts on the top row, where every path begins; the planted path meets the beam as rarely as the board allows.
export function radarBeam(seed: number, p: Puzzle): Radar {
  const rows = p.grid.map((_, i) => i).filter((i) => p.grid[i].some((v) => v !== BLOCK));
  const starts = shuffled(rows.map((_, i) => i).filter((i) => rows[i] > 0), rng(hashStr(seed + '/radar')));
  const hits = (start: number) => (p.path ?? []).filter(([r], k) => radarAt({ rows, start }, k) === r).length;
  return { rows, start: starts.reduce((a, b) => (hits(b) < hits(a) ? b : a)) };
}

// Dead cells: 2 on a 5×5, 3 on bigger matrices, scattered off the planted path.
function killCells(seed: number, p: Puzzle): Puzzle {
  const r = rng(hashStr(seed + '/dead')), n = p.grid.length;
  const pool = shuffled(allCells(p)
    .filter((c) => p.grid[c[0]][c[1]] !== BLOCK && !p.path?.some((q) => q[0] === c[0] && q[1] === c[1]) && !partner(p, ...c)), r);
  for (const [y, x] of pool.slice(0, n <= 5 ? 2 : 3)) p.grid[y][x] = BLOCK;
  return p;
}

// Split v1.0 cut marks: one random gap per target, the same for a matrix seed.
export const cutMarks = (seed: number, targets: string[][]) => {
  const r = rng(hashStr(seed + '/cuts'));
  return targets.map((t) => 1 + Math.floor(r() * (t.length - 1)));
};

// Split needs 3+ codes: cutting a 2-code target into two 1-code ones lets a single ** upload both.
export const SPLIT_MIN = 3;
export const canSplit = (t: string[]) => t.length >= SPLIT_MIN;

// Cuts target i before code `at` (default: the middle, rounded up) into two targets; each gets data in proportion to its length.
// Bitshift: the codes move one place left, the first goes to the end.
export const rotateTarget = (t: string[]) => [...t.slice(1), t[0]];

export function splitTarget(targets: string[][], worth: number[], i: number, at = Math.ceil(targets[i].length / 2)) {
  const w = worth[i], head = Math.round((w * at) / targets[i].length);
  return {
    targets: [...targets.slice(0, i), targets[i].slice(0, at), targets[i].slice(at), ...targets.slice(i + 1)],
    worth: [...worth.slice(0, i), head, w - head, ...worth.slice(i + 1)],
  };
}

// Painter on a new board size or shape: a painted cell that is not on the board (off it, or masked away) moves to the nearest
// cell that is, richest first, so the count of painted cells never drops; its faded mark moves with it.
// Paint under ICE ## (Firewall, Dead cells) stays put and is lost there.
export function fitPaint(s: RunState, { grid, mask }: Pick<Puzzle, 'grid' | 'mask'>): void {
  if (!s.paint) return;
  const there = (r: number, c: number) => grid[r]?.[c] !== undefined && mask?.[r]?.[c] !== '#';
  const ok = (r: number, c: number) => there(r, c) && grid[r][c] !== BLOCK;
  const out: Record<string, number> = {}, faded: string[] = [];
  const entries = Object.entries(s.paint).sort((a, b) => b[1] - a[1]);
  const move = (k: string, v: number, to: string) => { out[to] = v; if (s.paintFaded?.includes(k)) faded.push(to); };
  const stray = entries.filter(([k, v]) => { const [r, c] = k.split(',').map(Number); if (there(r, c)) { move(k, v, k); return false; } return true; });
  for (const [k, v] of stray) {
    const [r0, c0] = k.split(',').map(Number);
    let best: string | undefined, bd = Infinity;
    grid.forEach((row, r) => row.forEach((_, c) => {
      const d = Math.abs(r - r0) + Math.abs(c - c0), key = r + ',' + c;
      if (d < bd && ok(r, c) && !(key in out)) { bd = d; best = key; }
    }));
    if (best) move(k, v, best);
  }
  s.paint = out;
  s.paintFaded = faded;
}

// Side door, after a first pick on an edge: the left or right edge goes on along its row, a corner frees the next axis.
// A port leads on from its partner, as on any other pick.
export function sideDoor(run: Run, r: number, c: number, p: Puzzle): void {
  const { side, end } = edgesOf([r, c], p.grid.length, p.mask), [tr, tc] = partner(p, r, c) ?? [r, c];
  if (side && end) run.free = [tr, tc];
  else if (side) { run.axis = 'row'; run.idx = tr; run.half = p.half ? halfOf(p, tc) : undefined; }
}

// A Blackout start is fair if, after that first pick, some target can still be uploaded.
const startsWell = (p: Puzzle, c: number, burn?: number) => {
  if (p.grid[0][c] === BLOCK) return true;
  const run = newRun();
  run.burn = burn;
  pick(run, p, 0, c);
  return p.targets.some((t) => contains(run.buffer, t) || canComplete(run, { ...p, targets: [t] }, 5_000));
};

// The run's matrix for a seed: the room's size with the items, plus the room's ICE rules.
export function dealRunMatrix(seed: number, s: RunState): Puzzle {
  const rules = roomIce(s);
  let size = sectionMatrix(s.section, s.items, s.company, !!s.shaped);
  // Later iterations: the longest target gets one code more (the buffer follows).
  if (s.loop) { const lens = [...size.lens]; lens[lens.indexOf(Math.max(...lens))]++; size = { ...size, lens }; }
  if (rules.includes('throttle')) size = { ...size, slack: size.slack - 1 };
  if (rules.includes('corruption')) size = { ...size, burn: burnOf(s) };
  if (rules.includes('firewall')) {
    const r = rng(hashStr(seed + '/ice'));
    const row = r() < 0.5;
    size = { ...size, block: row ? ['row', 1 + Math.floor(r() * (rowsOf(size) - 1))] : ['col', Math.floor(r() * colsOf(size))] };
  }
  // The deck: the hand's codes fill the board; its port tokens add pairs where ports can go.
  const deck = s.deck, hand = deck ? drawHand(seed, deck, cellsOf(size)) : [];
  const portToks = deck && !rules.some((id) => NO_PORT_ICE.includes(id)) ? hand.filter((i) => deck[i].mods.includes('port')).slice(0, Math.max(0, PORT_PAIRS_MAX - (size.ports ?? 0))) : [];
  if (deck) size = { ...size, bag: hand.map((i) => deck[i].code) };
  if (deck && portToks.length) size = { ...size, ports: (size.ports ?? 0) + portToks.length, solo: size.ports ? size.solo : true, portCodes: portToks.map((i) => deck[i].code) };
  const deal = (sd: number) => (rules.includes('deadcells') ? killCells(sd, generate(sd, size)) : generate(sd, size));
  let p = deal(seed);
  // Blackout: redeal until every top-row start can still upload some target.
  if (rules.includes('blackout')) {
    for (let k = 1; k < 50 && !p.grid[0].every((_, c) => (!!p.half && c >= p.half) || startsWell(p, c, size.burn)); k++) p = deal(hashStr(seed + '/' + k));
  }
  if (rules.includes('conveyor')) p = addBelt(seed, p);
  if (deck) {
    p.tok = mapTokens(p, hand, deck, portToks);
    // A belt row moves its codes, so its cells carry no tokens.
    if (p.belt) for (const k of Object.keys(p.tok)) if (+k.split(',')[0] === p.belt.row) delete p.tok[k];
  }
  return p;
}

// Brings an older save up to date; true = its current matrix deals differently now and restarts.
// A Rootkit run from before the deck gets a fresh one. A Deck run moves to today's Archive and Switching.
export function withDeck(s: RunState): boolean {
  if (s.shaped === true) {
    s.shaped = 2;
    return ['Archive', 'Switching'].includes(sections(s)[s.section].name);
  }
  if (s.deck || s.mode !== 'rootkit') return false;
  s.deck = newDeck(deckCo(s));
  s.tickets = [];
  return true;
}

// Belt helpers live with the Puzzle type, so the solver can read a moving belt too.
export { beltRow, beltSrc } from './generator';

// The buffer the planted solution fills, reading belt cells as they will be at each pick.
export const planBuf = (p: Puzzle) => (p.path ?? []).map(([r, c], t) => (p.belt?.row === r ? p.belt.base[beltSrc(p.belt.base, c, t)] : p.grid[r][c]));

// Picks a belt row (never the top one) and pre-rotates it so every planted pick in it still finds its code.
// Rows the solution uses come first; a row it never uses always fits.
function addBelt(seed: number, p: Puzzle): Puzzle {
  const r = rng(hashStr(seed + '/belt')), path = p.path ?? [];
  const rows = p.grid.map((_, i) => i).filter((i) => i > 0 && p.grid[i].some((v) => v !== BLOCK));
  coinSort(rows, r);
  const onPath = new Set(path.map(([i]) => i));
  for (const row of [...rows.filter((i) => onPath.has(i)), ...rows.filter((i) => !onPath.has(i))]) {
    const base = [...p.grid[row]], set = new Map<number, string>();
    const fits = path.every(([pr, c], t) => {
      if (pr !== row) return true;
      const src = beltSrc(base, c, t), code = p.grid[row][c];
      if (set.has(src) && set.get(src) !== code) return false;
      set.set(src, code);
      return true;
    });
    if (!fits) continue;
    for (const [i, code] of set) base[i] = code;
    p.grid[row] = [...base];
    return { ...p, belt: { row, base } };
  }
  return p;
}
