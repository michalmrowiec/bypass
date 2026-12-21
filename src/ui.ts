import { BLOCK, CODES, generate, hashStr, rng, colsOf, rowsOf, SIZES, type Puzzle, type Size, type SizeKey } from './generator';
import {
  MAX_TRIES, SPRINTS, contains, type ChallengeKind, type SprintLen, type Challenge, challengeCode, isFinished, newRun, parseChallenge, parseCode, score,
  stageSeed, targetProgress, WILD, fits, inLane, nextLane, burning, pairOf, partner, altOf,
} from './game';
import { gear, DATA_PATHS } from './gear';
import { deckFloor, KEEP_BOOST, newDeck, TICKET_MOD, TICKETS_MAX, useTicket, type TicketId, type Token } from './deck';
import { hacker, logo } from './logos';
import { commsHtml, hideSudo, ICE_GIST, say, setSudo, sudoSave, type SudoId } from './sudo';
import {
  applyPick, canPick, cellView, replayRoute, endService, keepsOpen, svcAtEnd, ctxOf, dealBoard, hasMoves, isStuck, jumpAny, loopAny, playStep, stepOk, toolReady, SCRIPT_TOOLS, rewind, startRun, EMPTY_CTX, emptyItems, isBlackout, isDoorOpen, isEncrypted, TOOLS, type Board, type ItemState, type Step, type Tool,
  radarRow,
} from './matrix';
import { cleanService, compileRules, cpuOf, blocksOf, regName, BLOCKS } from './service';
import { editorHtml, mountEditor } from './serviceEditor';
import {
  isServer, serverCap, serverVer, nextServer, ROOTKIT_NEEDS, buy, verOf, canExitRoom, exitRoom, exitCredit, EXIT_FULL_CREDIT, coverage, ROTATE_DATA, thumbData, prioId, firstTarget, PRIO_MULT, played, DAEMON_SLOTS, daemonSlots, DAEMONS, SLOTS_PER_CREDIT, IDLE_CAP, DATA_BY_LEN, finishMatrix, forSale, ITEMS, movePreview, newRunState, nextSection,
  burnOf, COMPANIES, deckCo, roomsOf, companyOpen, withDeck, isBoss, LOOPS, PATCH_COVER, PATCH_DOUBLE, overtimeCarry, quota, QUOTA_GROWTH, growthOf, baseQuota, ROOTKIT_QUOTA, revealed, roomIce, sections, ICE, nodeData, offerPacks, type DaemonPack, rerollCost, swapCost, swapDaemon, scopeOf, streakOf, rarityOf, BOUNTIES, bountySpots, bountyMet, travelledOf, claimReward, BOUNTY_STACKS, REWARDS, rewardText, rewardPatch, BOUNTY_CREDITS, BOUNTY_REROLLS, BOUNTY_TICKETS, type BountyId, type RewardId, restartMatrix, RACK_MAX, slotCost, rackFull, unitsOf, usedSlots, sellFor, sellValue, olderVersions, sell, canSell, buySlot, scoreMatrix, sectionMatrix, splitTarget, rotateTarget, canSnapshot, takeSnapshot, nextSeed, canSplit, SPLIT_MIN, stockShop, lockItem,
  logEvent, dmnFile, bonusKey, shareSquares, PAYLOADS, payloadFor, payLevel, payEffect, payFile, payBase, COMPILE_EVERY, setHotkey, rechargeUps, UPS_BATTERY, migratePayloads, buyZip, pickZip, zipSold, ZIP_PRICE, entryOf, entriesOpen, entryKey, needsStartChoice, setBossIce, setMiner, minerIdle, canDisconnect, ZIP_PICKS, type PayloadId, type Company, type Entry, type Patch, type Preview, type DaemonId, type Effect, type IceId, type ItemId, type MatrixCtx, type RunState, type Score,
} from './roguelike';
import {
  bestRun, breached, recordBreach, dayNumber, downloadBackup, dropRun, exportBackup, firstResult, load, loadRun, parseBackup, recordBest, recordFirst, recordWin, restoreBackup, save, saveRun, setBreached, setWins, utcDate, wins,
} from './storage';
import { webglOk, type ZipCard } from './zip3d-api';
import type { PackHandle } from './pack3d-api';

type Mode = 'daily' | 'train' | 'sprint' | 'run';
interface DailyRecord { score: number; tries: number; time: number }

const $ = (id: string) => document.getElementById(id)!;

const S = {
  mode: 'daily' as Mode,
  size: 'normal' as SizeKey,
  seed: 0,
  puzzle: { grid: [], targets: [], l: 0 } as Puzzle,
  run: newRun(),
  day: utcDate(), // the daily in play; finishing after midnight UTC still counts for it
  tries: 1,
  start: 0,
  elapsed: 0,
  timer: 0,
  over: false,
  stage: 0,
  stageStart: 0,
  sprintLen: 3 as SprintLen,
  dealing: false, // between sprint matrices: input blocked, stage timer paused
  challenge: null as number | null,
};
let R: RunState = newRunState(0);
// Daemons on offer; while non-empty the board is visible but locked.
let offer: DaemonId[] = [];
let endWhy = ''; // why a run matrix ended on its own
// Run save: R at the last checkpoint, the screen to reopen, and the current matrix's actions, replayed on the same deal.
type Act = { r: number; c: number; t?: Tool; a?: 1 } | { s: number; at?: number } | { b: number } | { d: 1 } | { w: 1 } | { x: 1 } | { m: 'pool' | 'idle' } | { k: TicketId; at?: [number, number]; i?: number };
type RunScreen = 'service' | 'intro' | 'matrix' | 'patch' | 'offer' | 'shop';
interface SavedRun { v: number; R: RunState; screen: RunScreen; patch?: Patch; log: Act[] }
const RUN_V = 2; // bump when RunState changes shape; older saves are dropped. Bump SAVE_V (cloud.ts) too, also for a new field
let cur: SavedRun | null = null, replaying = false;
function checkpoint(screen: RunScreen) {
  cur = { v: RUN_V, R: structuredClone(R), screen, log: [] };
  saveRun(cur);
}
function logAct(a: Act) {
  if (!cur || replaying || S.mode !== 'run') return;
  cur.log.push(a);
  saveRun(cur);
}
function endSave() { cur = null; dropRun(); }
let M: ItemState = emptyItems();
// Run: the order the player dragged the targets into; display only. A split changes the count and resets it.
let tOrder: number[] = [];
let dragged = -1;
const openDaemons = new Set<DaemonId>(); // catalog cards the player clicked open
// One rack unit per item family: a v2.0 replaces its v1.0.
let armed: Tool | null = null; // deck tool picked for use before the first move
let tk: TicketId | null = null; // a ticket waiting for its cell, or its buffer slot (Clone, Shred)
// Targets already shown as uploaded, so the upload effect plays only once.
const doneSeen = new Set<number>();
// Cell under the mouse or keyboard focus, for the crosshair highlight.
let cursor: [number, number] | null = null;
// Scratchpad: planned picks and path items, shown as numbered markers and a greyed buffer; ./run plays them, items included.
let plan: Step[] = [], planning = false, planRun: unknown = null;
const dailyKey = () => 'bypass:' + S.day;
const TRIES = 'bypass:tries'; // today's daily tries, so a reload or another mode does not refill them
const sprintBestKey = () => 'bypass:sprintBestMs:' + S.sprintLen;
const stages = () => SPRINTS[S.sprintLen];
const challengeKind = (): ChallengeKind => (S.mode === 'sprint' ? (('sprint' + S.sprintLen) as ChallengeKind) : S.size);

const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + String(Math.floor(ms) % 1000).padStart(3, '0'); };
// Credits read as gold dollars everywhere.
const money = (n: number, sign = '') => "<b class='cr'>" + sign + '$' + n + '</b>';
const now = () => (S.start ? (S.over ? S.elapsed : Date.now() - S.start) : 0);
const clockText = () => fmt(now());
const isUsed = (r: number, c: number) => S.run.used.has(r + ',' + c);
// The matrix as the rules see it; outside a run no item, daemon or ICE applies.
const B = (): Board => S.mode === 'run'
  ? { puzzle: S.puzzle, run: S.run, m: M, armed, ctx: ctxOf(R), over: S.over }
  : { puzzle: S.puzzle, run: S.run, m: emptyItems(), armed, ctx: EMPTY_CTX, over: S.over };
const legal = (r: number, c: number) => !S.dealing && !offer.length && canPick(B(), r, c);
// A plan step needs a legal cell and a free buffer slot.
const planOk = (p: Board, r: number, c: number) => stepOk(p, [r, c]);
// The plan played out on a copy of the board, so ICE, ports, belts and the Repeater follow the game's own rules.
// It is cut at the first pick that is no longer legal; codes still encrypted on the real board stay ?? in it.
function planBoard(): { board: Board; codes: string[] } {
  // A new matrix, a finished one or another mode ends the script and its writing mode.
  // exit at end lasts one matrix.
  if (planRun !== S.run || S.mode !== 'run' || S.over) { plan = []; planRun = S.run; planning = false; stopPlan(); ($('exitEnd') as HTMLInputElement).checked = false; }
  const b = B(), p: Board = { ...b, puzzle: structuredClone(b.puzzle), run: structuredClone(b.run), m: structuredClone(b.m), armed: null };
  const codes: string[] = [];
  let k = 0;
  for (; k < plan.length; k++) {
    const [r, c] = plan[k], from = p.run.buffer.length, hidden = cellView(b, r, c).hidden;
    if (!playStep(p, plan[k])) break;
    codes.push(...p.run.buffer.slice(from).map((x) => (hidden ? '??' : x)));
  }
  plan.length = k;
  return { board: p, codes };
}
// ./run: the plan charges up, then the picks run fast and their codes fly into the buffer; any other action stops it.
// A round the script ends holds its dialog (and bill) until the finale has played.
let planTimer = 0, scripting = false, hold: (() => void)[] | null = null;
const inflight = new Set<number>();
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function release() {
  if (!hold) return;
  const q = hold;
  hold = null;
  if (q.length) { $('modal').hidden = false; $('modalBox').querySelector<HTMLElement>('button:not(.vmcorner)')?.focus({ preventScroll: true }); }
  q.forEach((f) => f());
}
// A held dialog waits for the finale; with nothing held, stopping drops the hold.
const stopPlan = () => { clearTimeout(planTimer); planTimer = 0; scripting = false; if (!hold?.length) hold = null; };
// The code flies from its cell to slot i; the slot shows it on landing.
function flyCode(from: DOMRect, code: string, i: number) {
  const slot = $('buffer').children[i] as HTMLElement | undefined;
  if (!slot || still()) return;
  inflight.add(i);
  slot.classList.add('wait');
  const to = slot.getBoundingClientRect(), f = document.createElement('i');
  f.className = 'flycode';
  f.textContent = code;
  Object.assign(f.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
  document.body.appendChild(f);
  f.animate([{ transform: 'none' }, { transform: 'translate(' + (to.left - from.left + (to.width - from.width) / 2) + 'px,' + (to.top - from.top + (to.height - from.height) / 2) + 'px) scale(.9)' }],
    { duration: 260, easing: 'cubic-bezier(.5,0,.3,1)' }).finished.then(() => {
    f.remove();
    inflight.delete(i);
    const s = $('buffer').children[i] as HTMLElement | undefined;
    if (s?.classList.contains('wait')) { s.classList.remove('wait'); scramble(s, s.textContent ?? '', 1, 1, 40); }
  });
}
// Script finale: a checksum wave over the buffer, then an upload bar over each uploaded target.
function finale(): Promise<void> {
  if (still()) return Promise.resolve();
  return new Promise((done) => setTimeout(() => {
    const slots = [...$('buffer').querySelectorAll<HTMLElement>('.slot.filled')];
    slots.forEach((s, i) => setTimeout(() => {
      s.classList.add('sum');
      scramble(s, s.textContent ?? '', 1, 1, 40);
      setTimeout(() => s.classList.remove('sum'), 260);
    }, i * 55));
    const tg = [...$('targets').querySelectorAll<HTMLElement>('.target.done')], t0 = slots.length * 55 + 150;
    tg.forEach((t, i) => { t.style.setProperty('--sd', t0 + i * 120 + 'ms'); t.classList.add('upbar'); });
    // The dialog follows right after the last upload bar.
    setTimeout(done, t0 + (tg.length ? (tg.length - 1) * 120 + 450 : 0));
  }, inflight.size ? 300 : 0));
}
// One log line for the terminal: uploads in the done colour, threats (ICE, disconnect, failures) in pink.
function termLine(e: string) {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  if (e.startsWith('svc')) return "<div class='" + (e.startsWith('svc›') ? 'svc' : 'svcdim') + "'>" + esc(e) + '</div>';
  const bad = /disconnect|ICE|failed|missed|honeypot/.test(e) ? ' bad' : '';
  const at = e.indexOf(' · upload ');
  return "<div class='" + bad + "'>" + (at < 0 ? esc(e) : esc(e.slice(0, at)) + "<span class='ok'>" + esc(e.slice(at)) + '</span>') + '</div>';
}
function runPlan() {
  stopPlan();
  scripting = true;
  hold = [];
  if (S.mode === 'run') sudoRun().idle = 0; // Sudo's script reminder counts rooms since the last ./run
  const n = plan.length, exit = ($('exitEnd') as HTMLInputElement).checked;
  note('$ ./run · ' + n + (n > 1 ? ' steps' : ' step') + (exit ? ' · exit at end' : ''));
  let k = 0;
  const end = () => {
    planTimer = 0;
    scripting = false;
    if (!S.over && exit && canDisconnect(R)) { note('exit · auto-disconnect'); disconnect(); }
    else if (!S.over) { note('script done · ' + k + '/' + n); render(); }
    finale().then(release);
  };
  const step = () => {
    const p = plan[0];
    if (!p || S.over || S.dealing || offer.length || armed || S.mode !== 'run' || !stepOk(B(), p)) { stopPlan(); render(); return; }
    const from = document.getElementById('c' + p[0] + p[1])?.getBoundingClientRect(), b0 = S.run.buffer.length;
    if (p[3] === 'rewind') { plan.shift(); doRewind(true); } else { armed = p[3] ?? null; choose(p[0], p[1], p[2]); }
    k++;
    if (from) for (let i = b0; i < S.run.buffer.length; i++) flyCode(from, S.run.buffer[i], i);
    if (!S.over && plan.length && scripting) planTimer = window.setTimeout(step, 140);
    else if (scripting || S.over) end();
  };
  // Charge: the planned cells light up in order, one quick sweep.
  const cells = plan.map(([r, c]) => 'c' + r + c);
  planTimer = window.setTimeout(step, still() ? 0 : n * 60 + 200);
  render();
  if (!still()) cells.forEach((id, i) => { const el = document.getElementById(id); el?.style.setProperty('--cd', i * 60 + 'ms'); el?.classList.add('chg'); });
}
// Real service ports (ftp, ssh, telnet, smtp, dns, http, pop3, imap, https, smb, mysql, rdp, postgres, alt http) name the pairs;
// each board draws its own, seeded by where its ports sit, so they hold through the matrix.
const PORT_NAMES = [':21', ':22', ':23', ':25', ':53', ':80', ':110', ':143', ':443', ':445', ':3306', ':3389', ':5432', ':8080'];
function portNames(p: Puzzle): string[] {
  const r = rng(hashStr(JSON.stringify(p.ports ?? []))), pool = [...PORT_NAMES];
  return (p.ports ?? []).map(() => pool.splice(Math.floor(r() * pool.length), 1)[0]);
}
// Dual cell: with a mouse the half you click picks its code (second code = lower right of the diagonal);
// touch and keyboard open a small chooser over the cell instead.
const altHalf = (el: HTMLElement, e: MouseEvent) => {
  const at = el.getBoundingClientRect();
  return (e.clientX - at.left) / at.width + (e.clientY - at.top) / at.height > 1;
};
// Every dual cell tracks the half under the mouse, pickable or not, so each code echoes on its own.
function trackHalf(el: HTMLElement) {
  el.onmousemove = (e) => {
    const h = altHalf(el, e);
    if (h !== el.classList.contains('hb')) { el.classList.toggle('hb', h); applyCross(); }
  };
}
function dualClick(el: HTMLElement, code: string, alt: string, then: (alt: boolean) => void) {
  return (e: MouseEvent) => ((e as PointerEvent).pointerType === 'mouse' ? then(altHalf(el, e)) : dualMenu(el, [code, alt], then));
}
function dualMenu(el: HTMLElement, codes: string[], then: (alt: boolean) => void) {
  document.querySelector('.dmenu')?.remove();
  const m = document.createElement('div'), at = el.getBoundingClientRect();
  m.className = 'dmenu';
  m.setAttribute('role', 'menu');
  Object.assign(m.style, { left: at.left + at.width / 2 + 'px', top: at.top + 'px' });
  const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); };
  const away = (e: Event) => { if (!m.contains(e.target as Node)) close(); };
  codes.forEach((code, i) => {
    const x = document.createElement('button');
    x.textContent = code;
    x.setAttribute('role', 'menuitem');
    x.onclick = () => { close(); then(i === 1); };
    m.append(x);
  });
  m.onkeydown = (e) => { if (e.key === 'Escape') { close(); el.focus(); } };
  document.addEventListener('pointerdown', away, true);
  document.body.append(m);
  (m.firstElementChild as HTMLElement).focus();
}
// Planning a planned cell cuts the plan back to before it.
// The item a script step uses, on its cell's step marker.
const STEP_TAG: Partial<Record<Tool, string>> = { wild: '**', jump: 'BR', loop: 'LB', mux: 'MX', rewind: 'RW' };
function planAt(r: number, c: number, at: number, alt = false) {
  if (at >= 0) plan = plan.slice(0, at); else plan.push(armed ? [r, c, alt, armed] : [r, c, alt]);
  armed = null;
  render();
}
const doorOpen = () => isDoorOpen(B());
const blackout = () => isBlackout(B());
const encrypted = (r: number, c: number) => isEncrypted(B(), r, c);
const randomSeed = () => Math.floor(Math.random() * 1e9);
const addr = (r: number) => '0x' + (r * 16).toString(16).toUpperCase().padStart(2, '0');
// Row and column names; a run company may label them its own way.
const rowName = (r: number) => (S.mode === 'run' && COMPANIES[R.company].rowLabel?.(r)) || addr(r);
const colName = (c: number) => (S.mode === 'run' && COMPANIES[R.company].colLabel?.(c)) || '+' + c;

let beltSeen = 0;
const TAG = { zip: "<i class='ztag'></i>", keep: "<i class='ktag'></i>", sleep: '', jr: "<i class='jt jr'></i>", jd: "<i class='jt jd'></i>", pk: "<i class='pk'></i>", pk2: "<i class='pk pk2'></i>", get node() { return "<i class='ntag'>+" + nodeData(R.items) + DI + '</i>'; }, trap: "<i class='ntag ttag'>×.5</i>", rep: "<i class='ntag rtag'>×2</i>", cash: "<i class='ntag ctag'>+$1</i>" };

// Installed daemons per family (lowercase), most first.
const famCounts = (ids: DaemonId[]): [string, number][] => {
  const n: Record<string, number> = {};
  for (const id of ids) { const f = DAEMONS[id].family.toLowerCase(); n[f] = (n[f] ?? 0) + 1; }
  return Object.entries(n).sort((x, y) => y[1] - x[1]);
};
const FAM_COLOR: Record<string, string> = { splicer: 'var(--cyan)', ghost: '#b9a6ff', runner: '#f0b35a', cron: '#c6e46b', botnet: '#ff8f6b', root: '#f2f5f8' };
function render() {
  const { grid, targets, l, mask } = S.puzzle;
  const n = grid.length, cols = grid[0].length, w = S.puzzle.half;
  const { buffer, axis, idx } = S.run;
  const g = $('grid');
  g.innerHTML = '';
  // Lane glass in the colours of every family with 2+ daemons (top to bottom), stronger once one has 3+.
  const fams = S.mode === 'run' ? famCounts(R.daemons).filter(([, k]) => k >= 2) : [];
  g.classList.toggle('fam', fams.length > 0);
  if (fams.length) {
    const a = fams[0][1] >= 3 ? 26 : 16, cs = fams.map(([f]) => FAM_COLOR[f]);
    const stops = cs.length === 1 ? [cs[0] + ' ' + a + '%', cs[0] + ' ' + Math.round(a * .4) + '%'] : cs.map((c) => c + ' ' + a + '%');
    g.style.setProperty('--lfam', 'linear-gradient(' + stops.map((c) => 'color-mix(in srgb,' + c + ',transparent)').join(',') + ')');
    g.style.setProperty('--lf1', cs[0]);
    g.style.setProperty('--lf2', cs[cs.length - 1]);
  }
  const pl = planBoard();
  // Port board: the two matrices sit apart, with a narrow gap column between them.
  // Shaped boards drop fully masked columns; a narrow one (8×4) keeps the cell size of a 6×6 instead of growing.
  const live = Array.from({ length: cols }, (_, c) => !mask || mask.some((row) => row[c] !== '#')), k = live.filter(Boolean).length;
  g.style.gridTemplateColumns = w ? 'auto repeat(' + w + ',minmax(0,1fr)) 10px repeat(' + w + ',minmax(0,1fr))' : 'auto repeat(' + k + ',minmax(0,1fr))';
  g.style.maxWidth = !w && k < 6 ? 'calc(' + k + ' / 6 * 100%)' : '';
  g.style.marginInline = g.style.maxWidth ? 'auto' : '';
  const gap = () => { const d = document.createElement('div'); d.setAttribute('aria-hidden', 'true'); g.appendChild(d); };
  const portNo = (r: number, c: number) => pairOf(S.puzzle, r, c) + 1;
  const names = portNames(S.puzzle), portTag = (p: number) => names[p - 1]; // pair name: both ends show the same real port
  // Hex-dump headers: column offsets on top, row addresses on the left; the active lane's header lights up.
  const hx = (text: string, on: boolean, cls = '') => {
    const h = document.createElement('div');
    h.className = 'hx' + (on && !S.over ? ' on' : '') + cls;
    h.textContent = text;
    h.setAttribute('aria-hidden', 'true');
    g.appendChild(h);
  };
  hx('', false);
  const free = S.run.free;
  // cron/rotate: before the first pick, the column the last matrix started in glows in the cron colour.
  const lastCol = S.mode === 'run' && R.daemons.includes('rotate') && !S.run.path.length && !S.over ? R.lastStart : undefined;
  for (let c = 0; c < cols; c++) {
    if (!live[c]) continue;
    if (w && c === w) gap();
    hx(colName(c),free ? c === free[1] : axis === 'col' && c === idx, c === lastCol ? ' cronmark' : '');
  }
  const bd = B();
  // Conveyor: the belt slides only on the render right after a pick.
  const moved = !!S.puzzle.belt && S.run.path.length > 0 && S.run.path.length !== beltSeen;
  beltSeen = S.run.path.length;
  // Radar: the beam's row for the next pick (after a script's steps) and the row it moves to.
  const beam = radarRow(pl?.board ?? bd), beam2 = radarRow(pl?.board ?? bd, 1);
  for (let r = 0; r < n; r++) for (let c = 0; c < cols; c++) {
    if (!live[c] || (mask && !/[^#]/.test(mask[r]))) continue; // masked rows and columns take no space
    if (c === 0) hx(rowName(r), free ? r === free[0] : axis === 'row' && r === idx, (S.puzzle.belt?.row === r ? ' belt' : '') + (r === beam ? ' radar' : r === beam2 ? ' radar2' : ''));
    if (w && c === w) gap();
    const b = document.createElement('button');
    b.className = 'cell';
    b.id = 'c' + r + c;
    const v = cellView(bd, r, c);
    if (v.alt) { b.innerHTML = "<span class='dh'>" + v.code + "</span><span class='dh dalt'>" + v.alt + "</span><i class='dsplit'></i>"; trackHalf(b); }
    else b.textContent = v.hidden ? '??' : v.cls.includes('bare') ? '--' : v.code;
    b.classList.add(...v.cls);
    if (r === beam && !v.cls.includes('void') && !v.cls.includes('bare')) b.classList.add('radar');
    if (moved && v.cls.includes('belt')) b.classList.add('shift');
    for (const t of v.tags) b.insertAdjacentHTML('beforeend', TAG[t]);
    if (v.paint) b.insertAdjacentHTML('beforeend', "<i class='gtag'>+" + v.paint + '</i>');
    if (v.pot !== undefined) b.insertAdjacentHTML('beforeend', "<i class='stag'>+" + v.pot + '</i>');
    const port = portNo(r, c);
    if (port) {
      b.insertAdjacentHTML('beforeend', "<i class='pframe'></i><i class='pring'></i><i class='ptag'>" + portTag(port) + '</i>');
      b.classList.add('port' + port);
      // Pointing at a port lights it and its partner in the other matrix.
      const [pr, pc] = partner(S.puzzle, r, c)!;
      // ...and plays the pair's ring: in at the one you point at, out at its partner.
      const lit = (on: boolean) => { b.classList.toggle('plink', on); b.classList.toggle('pgo', on); $('c' + pr + pc)?.classList.toggle('plink', on); $('c' + pr + pc)?.classList.toggle('pcome', on); };
      b.onmouseenter = b.onfocus = () => lit(true);
      b.onmouseleave = b.onblur = () => lit(false);
    }
    if (v.burnLeft !== undefined) b.insertAdjacentHTML('beforeend', "<i class='btag'>" + (v.burnLeft === Infinity ? '∞' : v.burnLeft) + '</i>');
    const tkMod = tk && TICKET_MOD[tk], ti = S.puzzle.tok?.[r + ',' + c];
    if (tkMod) {
      // An armed upgrade ticket: every cell with a token that lacks the mod takes it.
      if (ti !== undefined && !R.deck![ti].mods.includes(tkMod)) {
        b.classList.add('ok', 'tkok');
        b.setAttribute('aria-label', ITEMS[tk!].name + ' ticket on ' + v.code + ' at row ' + (r + 1) + ', column ' + (c + 1));
        b.onclick = () => spendTicket(tk!, [r, c]);
      } else b.setAttribute('aria-disabled', 'true');
    } else if (!S.dealing && !offer.length && canPick(bd, r, c)) {
      b.classList.add('ok');
      b.setAttribute('aria-label', 'Pick ' + (v.hidden ? 'an encrypted code' : v.code + (v.alt ? ' or ' + v.alt : '')) + (v.tags.includes('trap') ? ' (honeypot)' : '') + (r === beam ? ' (under the radar beam)' : '') + (v.tags.includes('zip') ? ' (compressed)' : '') + (v.tags.includes('keep') ? ' (keepalive)' : '') + (port ? ' (port ' + portTag(port) + ')' : '') + ' at row ' + (r + 1) + ' column ' + (c + 1));
      // An armed Wildcard only places **, so no code to choose.
      b.onclick = v.alt && armed !== 'wild' ? dualClick(b, v.code, v.alt, (alt) => choose(r, c, alt)) : () => choose(r, c);
    } else {
      b.setAttribute('aria-disabled', 'true');
    }
    // Every step on this cell, so a pick on a planned ** or a Loopback onto a used cell shows its own number.
    const here = plan.flatMap(([pr, pc, , t], i) => (pr === r && pc === c ? [i + 1 + (t ? STEP_TAG[t]! : '')] : []));
    if (here.length) {
      b.classList.add('planned');
      b.insertAdjacentHTML('beforeend', "<i class='pnum'>" + here.join(' · ') + '</i>');
    }
    // Plan mode: clicks plan instead of pick; the lit cells are the plan's next legal ones.
    // An armed path item becomes a script step; Split and Bitshift still act for real.
    if (planning && !S.over && (!armed || SCRIPT_TOOLS.includes(armed))) {
      // A click on a planned pick cuts there; a planned ** can still be picked, and an armed item always adds its step.
      const cut = armed ? -1 : plan.findIndex(([pr, pc, , t]) => pr === r && pc === c && t !== 'wild');
      const can = cut >= 0 || (!S.dealing && !offer.length && stepOk(pl.board, [r, c, false, armed ?? undefined]));
      b.classList.toggle('ok', can);
      b.onclick = !can ? null : v.alt && cut < 0 && armed !== 'wild' ? dualClick(b, v.code, v.alt, (alt) => planAt(r, c, cut, alt)) : () => planAt(r, c, cut);
      if (can) { b.removeAttribute('aria-disabled'); b.setAttribute('aria-label', (cut >= 0 ? 'Cut the script at step ' + (cut + 1) : 'Script step ' + (plan.length + 1)) + ' at row ' + (r + 1) + ' column ' + (c + 1)); }
      else b.setAttribute('aria-disabled', 'true');
    }
    b.tabIndex = -1;
    g.appendChild(b);
  }
  // A port you can take draws a ring in; its partner, where you come out, sends one out.
  for (const [a, b] of S.puzzle.ports ?? []) for (const [x, y] of [[a, b], [b, a]]) {
    if ($('c' + x[0] + x[1])?.classList.contains('ok')) $('c' + y[0] + y[1])?.classList.add('pin');
  }
  // Roving tabindex: the grid is one Tab stop, arrows move inside it.
  (g.querySelector<HTMLElement>('.cell.ok') ?? g.querySelector<HTMLElement>('.cell')!).tabIndex = 0;
  $('laneLabel').textContent = offer.length ? 'choose a daemon' : tk ? ITEMS[tk].name.toLowerCase() + (TICKET_MOD[tk] ? ' · choose a code on the board' : ' · choose a buffer slot') : armed === 'wild' ? 'place ** on any free cell' : armed === 'shift' ? 'rotate a target' : armed === 'split' ? 'cut a target'
    : armed === 'jump' ? 'bridge: pick ' + (jumpAny(B()) ? 'any free cell' : 'a free cell next to your last pick') : armed === 'mux' ? 'mux: pick in the row or column of your last pick' : armed === 'loop' ? 'loopback: pick a used cell' + (loopAny(B()) ? '' : ' in your lane') : S.over ? 'session closed'
    : doorOpen() ? 'pick on any edge' : free ? 'pick in row ' + rowName(free[0]) + ' or col ' + colName(free[1])
    : axis === 'row' ? 'pick in row ' + rowName(idx) + (w ? ' · ' + (S.run.half ? 'B' : 'A') : '') : 'pick in col ' + colName(idx) + (w ? ' · ' + (idx < w ? 'A' : 'B') : '');
  if (S.mode !== 'run') planning = false;
  g.classList.toggle('planning', planning);
  if (planning && !S.over && !armed) $('laneLabel').textContent = 'script · ' + (plan.length ? plan.length + (plan.length > 1 ? ' steps' : ' step') + ' · click a step to cut there' : 'click cells to write a route');
  const pb = $('planBtn');
  pb.hidden = S.over || S.mode !== 'run';
  pb.textContent = planning || !plan.length ? '[ script ]' : '[ script · ' + plan.length + ' ]';
  const go = $('runPlanBtn');
  go.hidden = pb.hidden || planning || !plan.length;
  go.textContent = planTimer ? '[ ^C ]' : ($('exitEnd') as HTMLInputElement).checked ? '[ ./run && exit ]' : '[ ./run ]';
  $('exitOpt').hidden = pb.hidden || !planning;
  $('clearPlanBtn').hidden = pb.hidden || !planning || !plan.length;
  // Terminal under the matrix: the run's event log, newest last.
  const term = $('term');
  term.hidden = S.mode !== 'run';
  const at = term.hidden ? undefined : R.seed + ':' + (R.events?.length ?? 0);
  // Redrawn only for a new line, so a scrolled-back terminal stays put until something happens.
  if (at && term.dataset.at !== at) {
    term.dataset.at = at;
    term.innerHTML = (R.events ?? []).slice(-200).map(termLine).join('');
    term.scrollTop = term.scrollHeight;
  }
  pb.setAttribute('aria-pressed', String(planning));
  const buf = $('buffer');
  buf.innerHTML = '';
  // l already lacks the slots Throttle takes; in a run the payload the buffer makes right now follows.
  const pay = S.mode === 'run' && !S.over ? payloadFor(runCtx()) : undefined;
  $('bufferLabel').textContent = 'buffer ' + buffer.length + '/' + l;
  // Deck tickets: usable before the first pick; an upgrade waits for a cell, clone and shred for a buffer slot.
  const tks = $('tickets');
  if (!ticketsOpen()) tk = null;
  $('ticketPane').hidden = S.mode !== 'run' || !R.deck;
  $('ticketLabel').textContent = 'tickets ' + (R.tickets?.length ?? 0) + '/' + TICKETS_MAX;
  tks.innerHTML = !R.tickets?.length ? "<span class='meta'>none · the shop sells them; use one before your first pick</span>" : ticketBtns();
  wireTickets(tks);
  $('payNow').hidden = S.mode !== 'run' || S.over;
  $('payNow').innerHTML = pay ? 'payload ' + payName(pay, payLevel(R, pay)) + ' ' + fmtEffect(payEffect(pay, payLevel(R, pay)))
    : "<span class='meta'>payload · none yet</span>";
  // Folded list of payloads under the buffer (run only): level, plays this run, bonus; the live one is lit.
  $('payPanel').hidden = S.mode !== 'run';
  if (S.mode === 'run') {
    $('payList').innerHTML = "<div class='phd'><span>payload</span><span>lv</span><span>played</span><span>bonus</span></div>"
      + (Object.keys(PAYLOADS) as PayloadId[]).map((id) => "<div class='prow" + (id === pay ? ' now' : '') + "' data-tip='" + PAYLOADS[id].text + "'><span class='pfile'>" + id + '</span><span>'
        + payLevel(R, id) + '</span><span>' + (R.payPlays?.[id] ?? 0) + '</span><span>' + fmtEffect(payEffect(id, payLevel(R, id))) + '</span></div>').join('');
  }
  const has = (id: DaemonId) => S.mode === 'run' && R.daemons.includes(id);
  const cover = has('chain') || has('compressor') ? coverage(buffer, targets) : [];
  // Run: slots from bought items are dashed; the ones Throttle takes away stay on show, locked.
  const run = S.mode === 'run';
  const thr = run && roomIce(R).includes('throttle') ? 1 : 0;
  const bought = run ? sectionMatrix(R.section, R.items, R.company).slack : 0;
  for (let i = 0; i < l + thr; i++) {
    const mk = M.slots?.find((x) => x.i === i), pickSlot = !!tk && !TICKET_MOD[tk] && i < l && !mk;
    const s = document.createElement(pickSlot ? 'button' : 'div');
    if (i >= l) {
      s.className = 'slot lock';
      s.textContent = '##';
      s.dataset.tip = 'Taken by Throttle ICE';
      buf.appendChild(s);
      continue;
    }
    s.className = 'slot' + (buffer[i] ? ' filled' : '') + (i === buffer.length - 1 && !S.over ? ' new' : '') + (i >= l - bought ? ' extra' : '')
      + (cover[i] >= 2 ? ' shared' : '') + (has('light') && i === Math.ceil(l / 2) - 1 ? ' half' : '') + (buffer[i] === WILD ? ' wild' : '') + (i === M.kept ? ' kept' : '') + (has('backup') && i === l - 1 ? ' spare' : '');
    if (has('overflow')) s.dataset.bonus = '+.2';
    if (s.classList.contains('extra')) s.dataset.tip = 'Extra slot from your rack';
    if (s.classList.contains('spare')) s.dataset.tip = 'Backup: leave this slot empty to grow the stack; any other ending halves it';
    if (i === M.kept) s.dataset.tip = 'Kept by Rewind: the buffer gained a slot for it';
    if (pickSlot) {
      s.classList.add('tkok');
      s.setAttribute('aria-label', ITEMS[tk!].name + ' ticket on buffer slot ' + (i + 1));
      s.onclick = () => spendTicket(tk!, undefined, i);
    }
    if (mk) { s.classList.add(mk.t === 't_clone' ? 'tclone' : 'tshred'); s.dataset.tip = (mk.t === 't_clone' ? 'Clone' : 'Shred') + ': after an upload, the code picked into this slot ' + (mk.t === 't_clone' ? 'gets a copy in your deck' : 'leaves your deck'); }
    s.textContent = buffer[i] ?? '';
    if (inflight.has(i)) s.classList.add('wait');
    const ghost = buffer[i] === undefined ? pl.codes[i - buffer.length] : undefined;
    if (ghost !== undefined) { s.textContent = ghost; s.classList.add('plan'); }
    buf.appendChild(s);
    if (s.classList.contains('new') && !s.classList.contains('wait')) scramble(s, buffer[i], 1, 1, 40);
  }
  const tg = $('targets');
  tg.innerHTML = '';
  if (S.mode !== 'run' || tOrder.length !== targets.length) tOrder = targets.map((_, i) => i);
  // Priority pays its extra share on the first uploaded target only.
  const prio = S.mode === 'run' ? prioId(R.items) : undefined;
  const prioAt = prio ? firstTarget(buffer, targets, M.worth) : -1;
  tOrder.forEach((i) => {
    const t = targets[i];
    const st = targetProgress(buffer, t, l, S.over);
    const el = document.createElement('div');
    // Split, before the first move: v1.0 cuts a clicked target at its random mark, v2.0 at a clicked gap between codes.
    // Under Blackout v1.0 cuts blind (the mark stays hidden); v2.0 still picks its gap between the ?? codes.
    const cut = S.mode === 'run' && armed === 'split' && canSplit(t);
    const gaps = cut && R.items.includes('split2');
    const blind = cut && !gaps && blackout();
    // Bitshift, before the first move: each click rotates the clicked target; once one is rotated, only that one.
    const turn = S.mode === 'run' && armed === 'shift' && (M.shifted === undefined || M.shifted === i);
    // The plan would upload it (never under Blackout, which hides the targets).
    const planned = !st.done && pl.codes.length > 0 && !blackout() && targetProgress([...buffer, ...pl.codes], t, l, false).done;
    el.className = 'target' + (st.done ? ' done' : st.fail ? ' fail' : '') + (cut || turn ? ' cut' : '') + (planned ? ' planned' : '');
    const worth = S.mode === 'run' ? ' +' + (M.worth[i] ?? DATA_BY_LEN[t.length]) : '';
    // Thumb drive pays per uploaded target, so each one shows its share.
    const thumb = S.mode === 'run' && st.done ? thumbData(R.items) : 0;
    const extra = prio && i === prioAt ? (M.worth[i] ?? DATA_BY_LEN[t.length]) * (PRIO_MULT[prio] - 1) : 0;
    const tag = (extra ? " <span class='thumbtag' data-tip='Priority'>+" + extra + DI + '</span>' : '')
      + (thumb ? " <span class='thumbtag' data-tip='Thumb drive'>+" + thumb + DI + '</span>' : '');
    const state = st.done ? 'Uploaded' + worth + (worth && DI) : st.fail ? 'Failed' : turn ? worth.trim() + DI + ' · click to rotate' : cut ? worth.trim() + DI + ' · ' + (blind ? 'blind cut' : gaps ? 'cut between codes' : 'click to split')
      : worth ? worth.trim() + DI : 'Target ' + (i + 1);
    const mark = cut && !gaps ? M.cuts[i] : 0;
    el.innerHTML = '<div class="codes">' + t.map((c, j) => (gaps && j ? "<button class='gap' data-at='" + j + "' aria-label='Cut before " + c + "'></button>"
      : j && j === mark && !blind ? "<i class='gap mark'></i>" : '')
      + '<span class="' + (j < st.k ? 'hit' : '') + (c === WILD ? ' wild' : '') + '">' + (blackout() ? '??' : c) + '</span>').join('') + '</div><div class="state"><span class="stxt">' + state + '</span>' + tag + (planned ? "<span class='plantag'>script ✓</span>" : '') + '</div>';
    el.querySelectorAll<HTMLElement>('.codes span').forEach((sp, j) => { sp.onmouseenter = () => markCode(t[j]); sp.onmouseleave = () => markCode(); });
    if (gaps) el.querySelectorAll<HTMLElement>('.gap').forEach((g) => { g.onclick = () => doSplit(i, +g.dataset.at!); });
    else if (cut) {
      Object.assign(el, { tabIndex: 0, onclick: () => doSplit(i, mark), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') doSplit(i, mark); } });
      el.setAttribute('role', 'button');
    } else if (turn) {
      Object.assign(el, { tabIndex: 0, onclick: () => doShift(i), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') doShift(i); } });
      el.setAttribute('role', 'button');
    }
    if (S.mode === 'run' && !cut) {
      el.draggable = true;
      el.dataset.tip = 'Drag to reorder';
      el.ondragstart = (e) => { dragged = i; e.dataTransfer?.setData('text/plain', String(i)); };
      el.ondragover = (e) => { e.preventDefault(); el.classList.add('drop'); };
      el.ondragleave = () => el.classList.remove('drop');
      el.ondrop = (e) => {
        e.preventDefault();
        if (dragged < 0 || dragged === i) return;
        const was = [...tOrder], from = boxes([...tg.children]);
        const to = tOrder.indexOf(i);
        tOrder.splice(tOrder.indexOf(dragged), 1);
        tOrder.splice(to, 0, dragged);
        dragged = -1;
        render();
        slide([...$('targets').children], tOrder.map((t) => from[was.indexOf(t)]));
      };
    }
    tg.appendChild(el);
    if (st.done && !doneSeen.has(i)) {
      doneSeen.add(i);
      el.classList.add('just');
      const label = el.querySelector<HTMLElement>('.state .stxt')!, text = label.textContent ?? '';
      scramble(label, text, 2, 1, 40);
      // Gear tags decrypt right after the label.
      el.querySelectorAll<HTMLElement>('.thumbtag').forEach((tagEl) => scramble(tagEl, tagEl.textContent ?? '', text.length + 2, 1, 40));
    }
  });
  // The matrix's bonus objective, ticked while it holds.
  if (S.mode === 'run' && M.bounty) {
    const b = BOUNTIES[M.bounty], ok = !!S.run.path.length && bountyMet(M.bounty, runCtx());
    // The reward stays hidden until the matrix is over.
    tg.insertAdjacentHTML('beforeend', "<div class='bounty" + (ok ? ' met' : '') + "'><span class='bnt'>bonus</span><b>" + b.name + '</b> ' + b.text(runCtx())
      + "<span class='bstate'>" + (ok ? 'met ✓' : 'reward ???') + '</span></div>');
  }
  // A held ×2 data charge (bonus reward) can be spent on this matrix at any time before it ends.
  if (S.mode === 'run' && (M.charge || (R.charges && !S.over))) {
    tg.insertAdjacentHTML('beforeend', M.charge
      ? "<div class='charge on'><span class='cnt'>consumable</span><b>×2 data</b> charge spent on this matrix<span class='cstate'>×2 ✓</span></div>"
      : "<button class='charge' id='useCharge'><span class='cnt'>consumable</span><b>×2 data</b> charge · " + R.charges + " held<span class='cstate'>click to use here</span></button>");
    document.getElementById('useCharge')?.addEventListener('click', useCharge);
  }
  const extra = S.mode === 'daily' ? '<span>Try <b>' + S.tries + '/' + MAX_TRIES + '</b></span>'
    : (S.mode === 'sprint' ? '<span>Matrix <b>' + Math.min(S.stage + 1, stages().length) + '/' + stages().length + '</b></span>' : '')
      + (S.challenge ? '<span>Beat <b>' + fmt(S.challenge) + '</b></span>' : S.mode === 'train' ? '<span>Training</span>' : '');
  // Disconnect sits next to the score on wide screens, in the status line on phones.
  const dc = S.mode === 'run' ? runStatus() : '', wide = matchMedia('(min-width: 761px)').matches;
  $('status').innerHTML = "<span>Time <b id='clock'>" + clockText() + '</b></span>' + (S.mode === 'run' ? (wide ? '' : dc) : extra);
  $('dcSlot').innerHTML = wide ? dc : '';
  document.getElementById('disconnect')?.addEventListener('click', disconnect);
  if (S.mode === 'run') { renderDaemons(); renderSteps(); }
  $('timebar').hidden = S.mode !== 'sprint' || S.over;
  updateBar();
  applyCross();
}

// disconnecting: count the service's Disconnect programs in as well.
const runCtx = (disconnecting = false): MatrixCtx =>
  ({ svc: M.svc && svcAtEnd(B(), disconnecting), buf: S.run.buffer, path: S.run.path, targets: S.puzzle.targets, l: S.puzzle.l, n: S.puzzle.grid.length, ports: S.puzzle.ports, tok: S.puzzle.tok, slots: M.slots, mask: S.puzzle.mask, grid: S.puzzle.grid, stay: M.stay, worth: M.worth, nodes: M.nodes, cash: M.cash, trap: M.trap, radar: M.radar, jumps: M.jumps,
    par: S.puzzle.path?.length, tools: M.tools, bounty: M.bounty, charge: M.charge, live: !S.over });

// Data shows the live total with the current matrix's score; once the matrix is over it is banked in R.data.
function runStatus() {
  const live = S.over ? 0 : scoreMatrix(runCtx(true), R).total;
  // Ending early keeps the empty slots, which pay credits.
  const empty = S.puzzle.l - S.run.buffer.length, silent = R.daemons.includes('silent') && !keepsOpen(B()); // after "keep picking" it is a plain ending
  const slots = minerIdle(R) ? Math.min(IDLE_CAP, Math.floor(empty / SLOTS_PER_CREDIT)) : 0, pay = slots + (silent ? 2 : 0);
  if (S.over || !canDisconnect(R)) return '';
  const tip = live ? 'Ends the matrix now and banks ' + live + ' data.' + (minerIdle(R) ? ' Credit chip idle · ' + empty + ' empty buffer slots: +$1 per ' + SLOTS_PER_CREDIT + ' (max $' + IDLE_CAP + ') = +$' + slots + '.' : '')
    + (silent ? ' Silent +$2.' : '') : 'Upload a target first: nothing to bank yet.';
  return "<button class='btn act' id='disconnect' data-tip-delay='350' data-tip='" + tip + "'" + (live ? '' : ' disabled') + '>Disconnect' + (live && pay ? ' · ' + money(pay, '+') : '') + '</button>';
}

// Score reads as data × boost: data = target data + flat bonuses, boost = (1 + additive boosts) × multipliers.
const num = (x: number) => String(Number(x.toFixed(2)));
const DI = "<svg class='di' viewBox='0 0 24 24' role='img' aria-label='data'>" + DATA_PATHS + '</svg>';
const DI_SM = DI.replace("'di'", "'di sm'"); // smaller, inside calculations
// In a description, "+7 data" / "×2 data" becomes the number in the data colour with the data icon;
// boosts ("+0.25 boost") and multipliers ("×2", "×(1 + …)") take the boost colour, money ("+$2") gold,
// and the Repeater's ×2 cell ("(×2)", "×2 cell") its violet.
const rich = (s: string) => s.replace(/([+×]?\d+) data\b|(\(×2\)|×2(?= cell))|\+\d*\.?\d+ boost\b|×\([^)]*\)|×\d*\.?\d+|([+−-]?\$\d+)/g,
  (m, d, rep, cash) => (d ? "<span class='vd'>" + d + DI + '</span>' : rep ? "<span class='vr'>" + rep + '</span>'
    : cash ? "<span class='cr'>" + cash + '</span>' : "<span class='vm'>" + m + '</span>'));
const scoreHtml = (sc: Score) => "<span class='vd'>" + (sc.base + sc.flat) + DI_SM + "</span> × <span class='vm'>"
  + num((1 + sc.boost) * sc.mult) + '</span> = <b>' + sc.total + '</b>';

const fmtEffect = (e: Effect) => [e.flat && "<span class='vd'>+" + e.flat + DI_SM + '</span>',
  e.boost && "<span class='vm'>+" + e.boost + ' boost</span>', e.mult && "<span class='vm'>×" + e.mult + '</span>'].filter(Boolean).join(' ');

const shownScore: string[] = [];
// Daemons that fired on the previous render, so a newly firing one flashes once.
let lastFired: DaemonId[] = [];

// Line icons (24×24, stroked in the family color).
const ICONS: Record<DaemonId, string> = {
  chain: "<rect x='2' y='8' width='12' height='8' rx='4'/><rect x='10' y='8' width='12' height='8' rx='4'/>",
  compressor: "<rect x='9' y='8' width='6' height='8'/><path d='M2 12h4M4 10l2 2-2 2M22 12h-4M20 10l-2 2 2 2'/>",
  fullstack: "<path d='M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5'/>",
  overflow: "<path d='M4 12.5v8h16v-8M12 16.5v-10h7M16 3.5l3 3-3 3'/>",
  light: "<g transform='translate(-1 0)'><path d='M8.2 11.2C8 9 10.5 8 12.5 8.2C15 8.4 17 9.5 17 12C17 14.5 15.8 16 15.6 18.5C15.4 21 14 22 12.5 22"
    + "C10.8 22 9.8 20.8 10 19C10.2 17.2 11 16.3 10.6 14.8C10.3 13.6 8.4 13 8.2 11.2Z'/><g class='f'><ellipse cx='8.9' cy='4.7' rx='1.6' ry='2.1'/>"
    + "<ellipse cx='12.1' cy='3.5' rx='1.1' ry='1.4'/><ellipse cx='14.6' cy='4' rx='1' ry='1.25'/><ellipse cx='16.6' cy='5.5' rx='.9' ry='1.05'/>"
    + "<ellipse cx='17.9' cy='7.6' rx='.75' ry='.9'/></g></g>",
  silent: "<path d='M3 10h4l5-4v12l-5-4H3zM16 9l5 6M21 9l-5 6'/>",
  cache: "<ellipse cx='12' cy='5' rx='7' ry='2.5'/><path d='M5 5v14c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5'/>",
  longjump: "<path d='M3 17.5h18M3 15.5v4M21 15.5v4M5 13.5C7 1.5 17 1.5 19 13.5M17 11l2 2.5 1.8-2.8'/>",
  corner: "<path d='M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'/><circle cx='8' cy='8' r='1.5'/>",
  // Switchback of alternating row/column moves that widens with each turn, from the start dot.
  zigzag: "<path d='M8.5 4.75h6v6h-10v6h15M17 14.25l2.5 2.5-2.5 2.5'/><circle class='f' cx='8.5' cy='4.75' r='1.4'/>",
  heartbeat: "<path d='M2 12h5l2-5 4 10 2-5h7'/>",
  rotate: "<path d='M20 12a8 8 0 1 1-2.3-5.7M20 4v4.5h-4.5'/>",
  backup: "<path d='M5 4h11l3 3v13H5zM8 4v5h7V4M8 14h8M8 17h5'/>",
  uptime: "<circle cx='12' cy='12' r='8.5'/><path d='M12 7v5l3.5 2'/>",
  deflate: "<path d='M4 4l5 5M20 4l-5 5M4 20l5-5M20 20l-5-5M9 5v4H5M15 5v4h4M9 19v-4H5M15 19v-4h4'/>",
  joker: "<path d='M12 4v16M5 8l14 8M19 8L5 16'/>",
  saturate: "<rect x='3' y='8' width='18' height='8'/><path d='M7 8v8M11 8v8M15 8v8'/>",
  // A fingerprint, crossed out.
  notrace: "<path d='M18.9 7a8 8 0 0 1 1.1 5v1a5 5 0 0 0 .4 2M8 11a4 4 0 0 1 8 0v1.5a9 9 0 0 0 .7 4.5M12 11v2.5a12 12 0 0 0 1 6.5M8 15a18 18 0 0 0 1.8 6M4.9 19a22 22 0 0 1-.9-7v-1a8 8 0 0 1 12-6.95M3 3l18 18'/>",
  crawler: "<path d='M4 18h4v-4h4v-4h4V6h4'/><circle class='f' cx='4' cy='18' r='1.4'/>",
  // Route that leaves the start dot and comes back into its row.
  // Paint roller.
  painter: "<rect x='4' y='4' width='14' height='6' rx='1'/><path d='M18 7h2v5h-8v3M11 15h2v6h-2z'/>",
  circuit: "<path d='M6 6h12v12H9'/><circle class='f' cx='6' cy='6' r='1.4'/><path d='M11 16l-2 2 2 2'/>",
  // Dial with a needle and distance ticks.
  odometer: "<path d='M4 16a8 8 0 1 1 16 0M12 16l4-5M6.5 10.5l1 1M12 8v1.5M17.5 10.5l-1 1'/>",
  // Two pads and the blob of solder between them.
  solder: "<rect x='3' y='8' width='6' height='8'/><rect x='15' y='8' width='6' height='8'/><path class='f' d='M9 9.5c2 1.2 4 1.2 6 0v5c-2-1.2-4-1.2-6 0z'/>",
  // Disk blocks packed together, one still apart.
  defrag: "<rect class='f' x='4' y='9' width='5' height='5'/><rect class='f' x='10' y='9' width='5' height='5'/><rect class='f' x='4' y='15' width='5' height='5'/><rect class='f' x='10' y='15' width='5' height='5'/><rect x='16' y='3' width='5' height='5'/><path d='M15.5 8.5L13 7'/>",
  // A drive platter written over with zeros.
  zerofill: "<circle cx='12' cy='12' r='9'/><ellipse cx='12' cy='12' rx='3' ry='4.5'/><path d='M10 15l4-6'/>",
  sandbag: "<path d='M6 20h12l-2-12H8zM9 8c0-2 1.5-3 3-3s3 1 3 3'/><path d='M8 14h8'/>",
  allin: "<circle cx='12' cy='12' r='8.5'/><circle cx='12' cy='12' r='3.5'/><path d='M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3'/>",
  overtime: "<circle cx='12' cy='13' r='7.5'/><path d='M12 9v4l2.5 2M9 3h6M18.5 6.5l1.5-1.5'/>",
  warmup: "<path d='M12 3c3 4 5 6 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z'/>",
  // Botnet: one source, many separate hits.
  spray: "<path d='M3 10h5v4H3zM8 12h3'/><circle class='f' cx='15' cy='7' r='1.2'/><circle class='f' cx='18' cy='12' r='1.2'/><circle class='f' cx='15' cy='17' r='1.2'/><circle class='f' cx='20.5' cy='5.5' r='1'/><circle class='f' cx='20.5' cy='18.5' r='1'/>",
  fork: "<path d='M12 21v-8M12 13L6 6M12 13l6-7M4 7.5L6 6l.4 2.2M20 7.5L18 6l-.4 2.2'/><circle class='f' cx='12' cy='21' r='1.4'/>",
  parallel: "<path d='M3 6h15M3 12h15M3 18h15M16 4l2.5 2-2.5 2M16 10l2.5 2-2.5 2M16 16l2.5 2-2.5 2'/>",
  // A radar sweep over separate blips.
  sweep: "<circle cx='12' cy='12' r='8.5'/><path d='M12 12l6-6'/><circle class='f' cx='8' cy='9' r='1.2'/><circle class='f' cx='15' cy='15.5' r='1.2'/><circle class='f' cx='8.5' cy='16' r='1.2'/>",
  // Most of the seats taken, one left empty.
  quorum: "<circle class='f' cx='7' cy='7' r='2.5'/><circle class='f' cx='17' cy='7' r='2.5'/><circle class='f' cx='7' cy='17' r='2.5'/><circle cx='17' cy='17' r='2.5'/>",
  // A boost arrow rising off the base line.
  baseline: "<path d='M3 19h18M12 15V5M8 9l4-4 4 4'/>",
  payroll: "<rect x='3' y='6' width='18' height='12' rx='2'/><circle cx='12' cy='12' r='3'/><path d='M6 9v.01M18 15v.01'/>",
  // A diff file: + and - lines.
  patch: "<path d='M6 3h9l4 4v14H6zM15 3v4h4'/><path d='M12 9.5v5M9.5 12h5M9.5 17h5'/>",
  polyglot: "<path d='M3 4h11v7H8l-3 3v-3H3zM17 9h4v7h-2v3l-3-3h-6v-3'/>",
  failsafe: "<path d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z'/><path d='M8.5 12l2.5 2.5 4.5-5'/>",
  // The root shell prompt.
  superuser: "<path d='M10 4L8 20M16 4l-2 16M5 9h15M4 15h15'/>",
};

const SCOPE_MARK = { matrix: '◇', room: '▣', run: '∞' };
// The legendary holo frame runs at an even speed only if CSS knows the card's size: measure each new frame once it is laid out.
// shortcut: a card resized without a window resize keeps its old size; upgrade to a ResizeObserver if cards start changing width in place.
function sizeHolo(all = false) {
  document.querySelectorAll<HTMLElement>(all ? '.r-legendary .foil' : '.r-legendary .foil:not([data-sized])').forEach((f) => {
    if (!f.offsetWidth) return;
    f.style.setProperty('--w', f.offsetWidth + 'px');
    f.style.setProperty('--h', f.offsetHeight + 'px');
    f.dataset.sized = '1';
  });
}
new MutationObserver(() => sizeHolo()).observe(document.body, { childList: true, subtree: true });
window.addEventListener('resize', () => sizeHolo(true));
// Daemon card styled as a program file, in a floating slot; the shared clock (90 s, a multiple of every card animation's period) keeps the float and glitch
// phases steady across re-renders.
const card = (id: DaemonId, i: number, tag: string, text: string, foot: string, cls = '') => {
  const d = DAEMONS[id];
  const sc = scopeOf(id);
  return "<div class='dslot' style='--t:-" + Math.round((performance.now() + i * 2900) % 90000) + "ms'><" + tag + " class='dcard c-"
    + d.family.toLowerCase() + ' s-' + sc + ' r-' + rarityOf(id) + cls + "'><span class='dbody'><em class='fold'></em>" + (rarityOf(id) === 'common' ? '' : "<em class='foil'></em>") + "<svg class='ico' viewBox='0 0 24 24' aria-hidden='true'>" + ICONS[id]
    + "</svg><span class='dmain'><b><span class='fdir'>" + d.family.toLowerCase() + '/</span><wbr>' + d.name.toLowerCase().replace(/ /g, '_<wbr>')
    + "<span class='fext'>.dmn</span></b><small><span class='scope'>scope:" + sc + " <em class='smark' aria-hidden='true'>" + SCOPE_MARK[sc] + '</em></span>'
    + (rarityOf(id) === 'common' ? '' : " | <span class='rar'>" + rarityOf(id).toUpperCase() + '</span>')
    + '</small><span>' + text + '</span></span><i>' + foot + '</i></span></' + tag + '></div>';
};

// Where each card glitch burst starts, as a share of its period (style.css keyframes).
const BURST: Record<string, number> = { tear: 0.94, rgb: 0.94, tearR: 0.96, slip: 0.96, tearL: 0.96, slice: 0.96, rgbL: 0.96 };
// Pointing at a card plays its rarity's burst right away: its running glitch animations jump to just before the burst.
// A CSS :hover can't do it, since the same animation name doesn't restart.
function glitchNow(c: HTMLElement) {
  for (const a of c.getAnimations({ subtree: true })) {
    const at = BURST[(a as CSSAnimation).animationName], p = Number(a.effect?.getTiming().duration);
    if (at === undefined || !p || a.currentTime === null) continue;
    const t = Number(a.currentTime), cut = Math.floor(t / p) * p + at * p - 20;
    a.currentTime = cut > t ? cut : cut + p;
  }
}

// A daemon's name decrypts from random hex, letter by letter; only its text nodes change, so the <wbr> breaks and spans stay.
function decrypt(el: HTMLElement | null) {
  if (!el || el.dataset.scrambling || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.dataset.scrambling = '1';
  // The name and its .dmn extension; the family folder stays put.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest('.fdir') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) }), nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const words = nodes.map((n) => n.data), total = words.join('').length, HEX = '0123456789abcdef';
  let shown = -1; // one frame fully scrambled first
  const id = window.setInterval(() => {
    let at = 0;
    nodes.forEach((n, k) => {
      n.data = [...words[k]].map((ch) => (at++ < shown || ch === '/' || ch === '_' || ch === '.' ? ch : HEX[Math.floor(Math.random() * 16)])).join('');
    });
    if (++shown > total) { clearInterval(id); nodes.forEach((n, k) => { n.data = words[k]; }); delete el.dataset.scrambling; }
  }, 40);
}

// Cards lean toward the pointer, with a glare spot under it.
function tilt(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.dcard').forEach((c) => {
    c.onpointerenter = () => {
      glitchNow(c);
      decrypt(c.querySelector<HTMLElement>('b'));
    };
    c.onpointermove = (e) => {
      const r = c.parentElement!.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      // Wide strips: a gentler turn sideways, a stronger one front to back.
      c.style.cssText = '--rx:' + (0.5 - y) * 16 + 'deg;--ry:' + (x - 0.5) * 8 + 'deg;--mx:' + x * 100 + '%;--my:' + y * 100 + '%';
    };
    c.onpointerleave = () => { c.style.cssText = ''; };
  });
}

// Reorder motion (FLIP): each element glides from its old box (`from`, same index) to where it sits now.
function slide(els: Element[], from: DOMRect[]) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  els.forEach((el, k) => {
    // Measure without a glide still running, else the new one starts from the wrong place.
    el.getAnimations().forEach((a) => { if (!(a instanceof CSSAnimation || a instanceof CSSTransition)) a.cancel(); });
    const a = from[k], b = el.getBoundingClientRect();
    if (!a || (a.left === b.left && a.top === b.top)) return;
    el.animate([{ transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
  });
}
const boxes = (els: Element[]) => els.map((el) => el.getBoundingClientRect());

// Hold a daemon card or a rack module, then drag it to a new place in its list; a tap or a scroll never moves it.
// Order is only cosmetic. `save` gets the list in the new order.
// units: slots each entry takes (the rack's 2U modules); while dragging, entries then sit on explicit grid rows.
function dragSort<T>(root: HTMLElement, sel: string, list: T[], save: (l: T[]) => void, units?: (x: T) => number) {
  const els = [...root.querySelectorAll<HTMLElement>(sel)];
  els.forEach((slot) => {
    let live = false;
    slot.oncontextmenu = (e) => { if (live) e.preventDefault(); };
    slot.addEventListener('touchmove', (e) => { if (live) e.preventDefault(); }, { passive: false });
    slot.onpointerdown = (e) => {
      if (e.button || els.length < 2) return;
      const x0 = e.clientX, y0 = e.clientY, mouse = e.pointerType === 'mouse';
      let order = els, marks: Comment[] = [];
      const start = () => {
        live = true;
        slot.classList.add('drag');
        // Each place keeps a marker, so the rack's rail numbers stay put while the modules move between them.
        marks = els.map((o) => { const c = new Comment(); o.before(c); return c; });
      };
      // A mouse drags at once (a click stays a click); touch needs the hold, so a swipe still scrolls.
      const hold = mouse ? 0 : setTimeout(start, 300);
      const move = (ev: PointerEvent) => {
        if (!live) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) <= 6) return;
          if (!mouse) return stop();
          start();
          getSelection()?.removeAllRanges();
        }
        const o = order.find((o) => { const r = o.getBoundingClientRect(); return o !== slot && ev.clientY >= r.top && ev.clientY <= r.bottom; });
        if (!o) return;
        const r = o.getBoundingClientRect();
        const next = order.filter((x) => x !== slot);
        next.splice(next.indexOf(o) + (ev.clientY < r.top + r.height / 2 ? 0 : 1), 0, slot);
        if (next.every((x, k) => x === order[k])) return;
        order = next;
        const from = boxes(els);
        order.forEach((x, k) => marks[k].after(x));
        // Rack: row 1 is the header; each module starts where the ones above it end, so a 2U never shifts a column.
        if (units) { let row = 2; for (const x of order) { const u = units(list[els.indexOf(x)]); x.style.gridArea = row + ' / 2 / span ' + u; row += u; } }
        slide(els, from);
      };
      const stop = () => {
        clearTimeout(hold);
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', stop);
        removeEventListener('pointercancel', stop);
        if (!live) return;
        live = false;
        // The drop must not also click (arm) a ready module.
        const eat = (ev: Event) => ev.stopPropagation();
        addEventListener('click', eat, true);
        setTimeout(() => removeEventListener('click', eat, true));
        save(order.map((x) => list[els.indexOf(x)]));
        render();
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', stop);
      addEventListener('pointercancel', stop);
    };
  });
}

// Owned daemons fill the slots; one that counts toward the current matrix lights up and shows what it adds.
// Rack faceplates: panel material by hardware kind, and a strip in the colour of the cells the item marks on the matrix.
const MATERIAL: Partial<Record<ItemId, 'pcb' | 'anod' | 'steel' | 'net'>> = {
  buffer1: 'pcb', buffer2: 'pcb', linker1: 'pcb', linker2: 'pcb', prio1: 'pcb', prio2: 'pcb', socket: 'pcb',
  datanode: 'anod', datanode2: 'anod', datanode3: 'anod', thumb: 'anod', thumb2: 'anod', thumb3: 'anod', chip: 'anod', sim: 'anod',
  wildcard1: 'steel', wildcard2: 'steel', shortkey: 'steel', sidedoor: 'steel', repeater: 'steel', glob: 'steel', heatsink: 'steel', rewind: 'steel',
  bridge: 'net', bridge2: 'net', ping: 'net', mux: 'net', split1: 'net', split2: 'net', loopback1: 'net', loopback2: 'net',
  server1: 'anod', server2: 'anod', server3: 'anod', nullpad: 'pcb', ups: 'pcb', compiler: 'pcb', overclock: 'pcb', overclock2: 'pcb', ziptie: 'net', bitshift: 'net', hotkey: 'steel', hotkey2: 'steel', exploit: 'anod', exploit2: 'anod', snapshot: 'anod',
};
const MARK: Partial<Record<ItemId, string>> = {
  wildcard1: 'var(--pink)', wildcard2: 'var(--pink)', glob: 'var(--pink)', repeater: 'var(--violet)',
  datanode: 'var(--data)', datanode2: 'var(--data)', datanode3: 'var(--data)', ping: 'repeating-linear-gradient(var(--cyan) 0 3px,transparent 3px 6px)', // dashed, like its cell frame
};
// Compiler: plays counted towards the payload scoring now (n of COMPILE_EVERY); up = it just gained a level.
const compileOf = (sc: Score, over = S.over) => {
  const id = R.items.includes('compiler') ? sc.pay?.[0] : undefined, n = id ? R.compiled?.[id] ?? 0 : 0;
  return id ? { id, n: n % COMPILE_EVERY, up: over && n > 0 && n % COMPILE_EVERY === 0 } : undefined;
};
function renderDaemons() {
  const sc = S.over && lastBill ? lastBill : scoreMatrix(runCtx(), R);
  const fired = new Map(sc.fired);
  $('scoreLine').innerHTML = scoreHtml(sc);
  // Changed numbers "decrypt" into place: data and boost settle first, the total keeps computing and lands last.
  const els = [...$('scoreLine').querySelectorAll<HTMLElement>('.vd, .vm, b')];
  const vals = els.map((el) => el.textContent ?? '');
  if (vals.some((v, i) => v !== shownScore[i])) {
    for (const i of [0, 1]) if (vals[i] !== shownScore[i]) scramble(els[i], vals[i], 4, 3, 45);
    scramble(els[2], vals[2], 7 + 3 * Math.max(vals[0].length, vals[1].length), 3, 45);
  }
  shownScore.splice(0, 3, ...vals);
  $('daemonLabel').textContent = 'daemons ' + R.daemons.length + '/' + daemonSlots(R);
  $('daemons').innerHTML = Array.from({ length: daemonSlots(R) }, (_, i) => {
    const id = R.daemons[i];
    if (!id) return "<div class='dslot empty'>slot " + (i + 1) + (i >= DAEMON_SLOTS ? ' · co-processor' : '') + ' · empty</div>';
    const e = fired.get(id);
    const c = carryFoot(id, sc.total);
    // A held streak still counts its stack, but the foot shows what keeps it growing.
    return card(id, i, 'div', daemonText(id), e && !sc.held?.includes(id) ? fmtEffect(e) : c ? c[0] : dfoot(id), e ? (lastFired.includes(id) ? ' on' : ' on just') : c ? c[1] : '');
  }).join('');
  lastFired = [...fired.keys()];
  fold($('daemons'));
  tilt($('daemons'));
  // The order survives a reload.
  dragSort($('daemons'), '.dslot:not(.empty)', R.daemons, (l) => { R.daemons = l; if (cur) { cur.R.daemons = [...l]; saveRun(cur); } });
  // Deck as a rack of units. A ready tool pulses; clicking it arms it, clicking again puts it down.
  // The LCD shows the pointed-at unit's spec, otherwise what is ready or armed.
  const start = !S.run.path.length, hosted = R.daemons[DAEMON_SLOTS];
  // While writing a script, path items are judged on the board the script leads to; a planned item stays in the script.
  const pb = planning ? planBoard().board : B();
  // Mid-matrix a streak like Heartbeat only looks broken (targets still to come), so the charge is spent once the matrix is over.
  const drained = !!R.upsUsed || (S.over && !!sc.ups);
  const cpl = compileOf(sc);
  const cplTag = cpl && (cpl.up ? '▲ ' + payFile(cpl.id) + ' Lv' + payBase(R, cpl.id) : '▸ ' + payFile(cpl.id) + ' ' + cpl.n + '/' + COMPILE_EVERY);
  const units = R.items.map((id) => {
    // Burner SIM acts at once like Rewind: no arming, it deals a new matrix before the first move.
    const it = ITEMS[id], t: Tool | 'sim' | undefined = id === 'sim' ? 'sim' : TOOLS[id];
    const inScript = !!t && t !== 'sim' && plan.some((s) => s[3] === t);
    const ready = !!t && !S.over && !offer.length
      && (t === 'sim' ? !S.start && R.restarts > 0 : SCRIPT_TOOLS.includes(t) ? !inScript && toolReady(pb, t) : t === 'split' ? M.split && start && S.puzzle.targets.some(canSplit) : M.shift && start);
    const on = ready && armed === t;
    // Not ready: spent (used: until the next matrix, SIM until the next room), unused (its window passed without use)
    // or waiting (charged, not now).
    const used = !!t && (t === 'sim' ? R.restarts < 1 : t === 'shift' ? M.shifted !== undefined && !start : !M[t]); // each tool's name is its ItemState flag
    const missed = !!t && !used && (S.over || ((t === 'sim' || t === 'wild' || t === 'split' || t === 'shift') && !start));
    // Credit chip: its mode switches only outside a matrix in play, so a matrix scores in one mode.
    const miner = id === 'chip' ? { mode: R.miner ?? 'pool', free: S.mode === 'run' && (start || S.over) } : undefined;
    const spent = !ready && (used || missed);
    const hint = !ready ? (inScript ? 'in script · click to cut the script at its step' : !t ? (id === 'ups' && drained ? (sc.ups && !R.upsUsed ? 'holding the ' + DAEMONS[sc.ups].name + ' streak · battery spent' : 'battery spent · a new one in the shop') : '') : used ? (t === 'sim' ? 'spent · recharges next room' : 'spent · recharges next matrix')
      : missed ? (t === 'sim' ? 'unused · only before the first pick' : 'unused · back next matrix')
      : t === 'split' && start ? 'waiting · no target of ' + SPLIT_MIN + '+ codes' : start ? 'waiting · after your first pick' : 'waiting · nothing in reach now') : t === 'sim' ? 'ready · click to swap this matrix for a new one' : t === 'rewind' ? 'ready · click to take back your last pick' : !on ? 'ready · click to arm' : t === 'split' || t === 'shift' ? 'armed · click a target'
      : t === 'loop' ? 'armed · click a lit used cell' : t === 'mux' ? 'armed · pick in your line or across it' : 'armed · click a free cell';
    const mhint = miner && (miner.free ? 'mode ' + miner.mode + ' · click to switch to ' + (miner.mode === 'pool' ? 'idle' : 'pool') : 'mode ' + miner.mode + ' · locked until this matrix ends');
    return { id, t, ready, miner, cut: inScript, st: on ? 'armed' : ready ? 'ready' : id === 'ups' && drained ? 'spent' : !t ? 'online' : !spent ? 'waiting' : used ? 'spent' : 'unused',
      spec: '<b>&gt; ' + it.name.toLowerCase().replace(/ /g, '_') + (verOf(id) && '_v' + verOf(id)) + '</b> ' + (isServer(id) ? svcTag() + ' · <b>click to read the service</b>' : rich(it.text)) + (hint || mhint ? ' · <b>' + (hint || mhint) + '</b>' : '')
        + (id === 'socket' && hosted ? ' · <b>hosts ' + DAEMONS[hosted].name + '</b>' : '') + (id.startsWith('hotkey') && R.hotkey ? ' · <b>bound to ' + payFile(R.hotkey) + '</b>' : '')
        + (id === 'compiler' && cpl ? ' · <b>' + (cpl.up ? payFile(cpl.id) + ' compiled to Lv' + payBase(R, cpl.id) : payFile(cpl.id) + ' ' + cpl.n + '/' + COMPILE_EVERY + ' plays to the next level') + '</b>' : '') };
  });
  const on = units.find((u) => u.st === 'armed'), ready = units.filter((u) => u.ready);
  const lcd = on ? on.spec
    : ready.length ? '<b>&gt; ' + ready.map((u) => ITEMS[u.id].name.toLowerCase()).join(', ') + '</b> ready · click to arm'
      : units.length ? '<b>&gt;</b> ' + units.length + ' modules installed · point at one to read its spec'
        : '<b>&gt;</b> no hardware · buy modules between rooms';
  // screw heads at fixed pseudo-random angles per slot, so a re-render never turns them
  const scr = (i: number, k: number) => "<i class='scr' style='transform:rotate(" + (i * 37 + k * 53) % 90 + "deg)'></i>";
  const rail = (n: number) => "<span class='rail'>" + String(n).padStart(2, '0') + '</span>';
  // Slot index -> module; a 2U or 3U module takes its slot and the next ones (they only draw rails).
  const bays: (typeof units[number] | 'tail' | undefined)[] = [];
  for (const u of units) { bays.push(u); for (let k = 1; k < unitsOf(u.id); k++) bays.push('tail'); }
  $('items').innerHTML = '<header><span>hw rack</span><span>' + usedSlots(R) + '/' + R.rack + 'U</span></header>'
    // The full rack is always on show: owned slots without a module are open bays, the rest keep their blanking plates.
    + Array.from({ length: Math.max(RACK_MAX, bays.length) }, (_, i) => {
      const u = bays[i];
      if (u === 'tail') return rail(i + 1) + rail(i + 1);
      if (!u && i < R.rack) return rail(i + 1) + "<div class='unit bay' aria-hidden='true'><span>empty bay</span></div>" + rail(i + 1);
      if (!u) return rail(i + 1) + "<div class='unit blank' tabindex='0' aria-label='Locked rack slot'>" + scr(i, 0) + "<i class='vent'></i>"
        + "<span class='lock'>locked</span><i class='vent'></i>" + scr(i, 1) + '</div>' + rail(i + 1);
      const it = ITEMS[u.id], tag = u.ready || u.miner?.free || u.cut || isServer(u.id) ? 'button' : 'div';
      return rail(i + 1) + '<' + tag + " class='unit hw " + (unitsOf(u.id) > 1 ? 'u2 ' : '') + (unitsOf(u.id) === 3 ? 'u3 ' : '') + (u.id === 'ups' && drained ? 'drained ' : '') + (u.id === 'compiler' && cpl?.up ? 'lvup ' : '') + u.st + (u.t === 'wild' || u.t === 'split' || u.t === 'shift' || u.t === 'sim' ? ' pre' : '') + (u.miner ? ' miner ' + u.miner.mode : '') + (MATERIAL[u.id] ? ' m-' + MATERIAL[u.id] : '') + "'"
        + (MARK[u.id] ? " style='--k:" + MARK[u.id] + "'" : '') + (u.ready ? " data-tool='" + u.t + "'" : u.miner?.free ? " data-miner='1'" : u.cut ? " data-cut='" + u.t + "'" : isServer(u.id) ? " data-service='1'" : " tabindex='0'")
        + " aria-label='" + it.name + (verOf(u.id) && ' v' + verOf(u.id)) + ', ' + u.st + ': ' + it.text + "'>" + (MARK[u.id] ? "<i class='strip'></i>" : '') + scr(i, 0) + gear(u.id, true)
        + "<span class='nm'><b>" + it.name + (it.ver === '1.0' && verOf(u.id) ? ' <small>v' + it.ver + '</small>' : '') + '</b><small><span>' + (u.id === 'socket' && hosted ? '▸ ' + DAEMONS[hosted].name : u.id.startsWith('hotkey') && R.hotkey ? '▸ ' + payFile(R.hotkey) : u.id === 'compiler' && cplTag ? cplTag : isServer(u.id) ? svcTag() : it.kind) + '</span>' + (u.t ? '<em>· ' + u.st + '</em>' : u.miner ? '<em>· ' + u.miner.mode + '</em>' : '')
        + '</small></span>' + (it.ver !== '1.0' ? "<i class='vplate v" + parseInt(it.ver) + "'>v" + parseInt(it.ver) + '</i>' : '') + "<i class='led'></i>" + scr(i, 1) + '</' + tag + '>' + rail(i + 1);
    }).join('') + "<p class='lcd' id='lcd'>" + lcd + '</p>';
  const use = (tool: string) => {
    // Writing a script: Rewind takes back the script's last pick, as a step.
    if (tool === 'rewind' && planning) { const at = pb.run.path.at(-1); if (at) plan.push([at[0], at[1], false, 'rewind']); return render(); }
    if (tool === 'rewind') return doRewind();
    if (tool === 'sim') return burnSim();
    armed = armed === tool ? null : (tool as Tool);
    render();
  };
  // Phones: ready tools also sit above the matrix, so the rack at the bottom needs no scrolling.
  // Kept (empty) while any tool is owned, so the matrix does not jump under the finger.
  // Held tickets share the strip; it then stays for the whole matrix, also once they are used.
  const here = bonusKey(R.loop, R.section, played(R)), held = R.tickets?.length ?? 0;
  if (held) tkStrip = here;
  $('quick').hidden = S.mode !== 'run' || !(units.some((u) => u.t) || tkStrip === here);
  $('quick').innerHTML = ready.map((u) => "<button class='qtool" + (u === on ? ' armed' : '') + (u.t === 'wild' || u.t === 'split' || u.t === 'shift' || u.t === 'sim' ? ' pre' : '')
    + "' data-tool='" + u.t + "' aria-pressed='" + (u === on) + "'>" + gear(u.id) + '<span>' + ITEMS[u.id].name + '</span></button>').join('') + (held && !S.run.path.length ? ticketBtns() : '');
  wireTickets($('quick'));
  $('quick').querySelectorAll<HTMLElement>('.qtool').forEach((el) => { el.onclick = () => use(el.dataset.tool!); });
  $('items').querySelectorAll<HTMLElement>('.unit.hw').forEach((el, i) => {
    // A ready Bridge lights the cells it can reach while pointed at; a Mux only the line it adds.
    const t = units[i].t;
    const reach = (on: boolean) => units[i].ready && (t === 'jump' || t === 'mux' ? document.querySelectorAll<HTMLElement>('#grid .cell').forEach((c) => {
      const r = +c.id[1], k = +c.id[2];
      c.classList.toggle('reach', on && canPick({ ...B(), armed: t }, r, k) && (t === 'jump' || !canPick({ ...B(), armed: null }, r, k)));
    }) : t === 'rewind' && rewindPeek(on));
    const show = () => { $('lcd').innerHTML = units[i].spec; reach(true); }, hide = () => { $('lcd').innerHTML = lcd; reach(false); };
    el.onpointerenter = el.onfocus = show;
    el.onpointerleave = el.onblur = hide;
    if (el.dataset.tool) el.onclick = () => use(el.dataset.tool!);
    if (el.dataset.cut) el.onclick = () => { plan = plan.slice(0, plan.findIndex((s) => s[3] === el.dataset.cut)); render(); };
    if (el.dataset.service) el.onclick = showService;
    if (el.dataset.miner) el.onclick = () => { const m = R.miner === 'idle' ? 'pool' : 'idle'; setMiner(R, m); logAct({ m }); render(); };
  });
  // A locked slot tells its price; slots are bought in order, one per shop click.
  $('items').querySelectorAll<HTMLElement>('.unit.blank').forEach((el, k) => {
    const n = R.rack + k;
    const show = () => { $('lcd').innerHTML = '<b>&gt; slot_' + String(n + 1).padStart(2, '0') + '</b> locked · buy it in the shop between rooms · ' + money(slotCost({ ...R, rack: n }))
      + (k ? ' · slots unlock in order' : ''); };
    el.onpointerenter = el.onfocus = el.onclick = show;
    el.onpointerleave = el.onblur = () => { $('lcd').innerHTML = lcd; };
  });
  dragSort($('items'), '.unit.hw', R.items, (l) => { R.items = l; if (cur) { cur.R.items = [...l]; saveRun(cur); } }, unitsOf);
}

// A streak daemon that is not firing yet says what keeps its stack and what that would give.
const dfoot = (id: DaemonId) => {
  const st = streakOf(id);
  return st && !S.over ? "<span class='hold'>" + st.goal + ' → ' + fmtEffect(st.effect((R.stacks[id] ?? 0) + 1)) + '</span>' : 'standby';
};
let lastBill: Score | null = null;

// Overtime over the room's quota (live matrix included): what passes on, lit like a firing daemon.
const carryFoot = (id: DaemonId, live: number) => {
  const n = id === 'overtime' ? overtimeCarry(R, R.data + (S.over ? 0 : live)) : 0;
  return n ? ['<span>+' + n + DI_SM + '</span><span>→ next room</span>', ' on carry'] : null;
};

// Odometer's running distance in the live matrix.
const odoNow = () => {
  const d = S.mode === 'run' && S.run.path.length ? travelledOf(runCtx()) : 0;
  return ' · now ' + d + ' cells (' + fmtEffect({ mult: Math.round((1 + 0.05 * d) * 100) / 100 }) + ')';
};

// An installed streak daemon (or Sandbag, whose stack lasts a room) also shows its current stack.
const daemonText = (id: DaemonId) => {
  const st = streakOf(id), n = R.stacks[id] ?? 0;
  return rich(DAEMONS[id].text) + ((st || id === 'sandbag') && R.daemons.includes(id) ? ' · stack now ' + n + (n && st ? ' (' + fmtEffect(st.effect(n)) + ')' : '') : '')
    + (st && n && R.daemons.includes(id) && R.bonus?.includes('stack') ?" <span class='bnt'>bonus</span> +" + BOUNTY_STACKS + ' stacks' : '')
    + (id === 'odometer' && R.daemons.includes(id) && !S.over ? odoNow() : '');
};

// Shop item drawn as its own piece of hardware: a button on the shelf, a plain tile in the catalog.
const ware = (id: ItemId, tag: string, foot: string, cls = '') => {
  const it = ITEMS[id];
  return '<' + tag + " class='ware hw" + cls + "'><span class='stage'>" + gear(id) + '</span><b>' + it.name + (verOf(id) && ' <small>v' + verOf(id) + '</small>') + '</b><small>' + it.kind + ('ticket' in it ? ' · stash' : " · <span class='" + (unitsOf(id) > 1 ? 'big' : '') + "'>" + unitsOf(id) + 'U</span>')
    + '</small><p>' + rich(it.text) + "</p><span class='price'>" + foot + '</span></' + tag + '>';
};

// Catalog: the run's code deck, upgraded tokens shown one by one, and the tickets held.
// A ticket needs room in the stash, a module in the rack.
const shelfFull = (id: ItemId) => ('ticket' in ITEMS[id] ? (R.tickets?.length ?? 0) >= TICKETS_MAX : rackFull(R, id));
function deckTab() {
  const d = R.deck ?? [], tickets = (Object.keys(ITEMS) as ItemId[]).filter((id) => 'ticket' in ITEMS[id]);
  // Every token on its own: an upgraded one shows its mods the way its cell does (>arrows<: compressed, ring: port, second code, s+N: sleeper pot, underline: keepalive).
  const tok = (t: Token) => "<span class='dkt" + t.mods.map((m) => ' m-' + m).join('') + "'" + (t.mods.length ? " data-tip='" + t.mods.map((m) => (m === 'zip' ? 'compressed' : m === 'dual' ? 'dual: ' + t.code + ' or ' + t.alt : m === 'sleep' ? 'sleeper: +' + (t.pot ?? 0) + ' data so far' : m === 'keep' ? 'keepalive: +' + KEEP_BOOST + ' boost while not picked' : 'port')).join(' · ') + "'" : '') + '>'
    + (t.mods.includes('zip') ? '&gt;' : '') + t.code + (t.mods.includes('dual') ? '<small>/' + t.alt + '</small>' : '') + (t.mods.includes('zip') ? '&lt;' : '') + (t.mods.includes('sleep') ? "<small class='dkpot'>s+" + (t.pot ?? 0) + '</small>' : '') + '</span>';
  const deck = !d.length ? "<p class='meta'>This run started before the code deck. The next one has it</p>"
    : "<p class='meta'>" + d.length + ' tokens · floor ' + deckFloor(deckCo(R)) + " · each matrix deals one token per cell; when the deck runs short, cells stay empty</p><div class='dklist'>"
      + [...new Set(d.map((t) => t.code))].map((c) => { const all = d.filter((t) => t.code === c).sort((a, b) => b.mods.length - a.mods.length); // upgraded ones first
        return "<div class='dkrow'><div class='dktoks'>" + all.map(tok).join('') + "</div><span class='dkn'>" + all.length + '</span></div>'; }).join('') + '</div>';
  return deck + "<h3 class='catsec'>tickets</h3><p class='meta'>" + tickets.length + ' tickets · one on sale in every shop, kept in a stash of ' + TICKETS_MAX + ' (you hold ' + (R.tickets?.length ?? 0)
    + "), used before the first pick of a matrix</p><div class='wares'>" + tickets.map((id) => { const n = R.tickets?.filter((x) => x === id).length ?? 0; return ware(id, 'div', n ? 'held ×' + n : money(ITEMS[id].price)); }).join('') + '</div>';
}
let catalogTab: 'daemons' | 'items' | 'deck' | 'payloads' | 'bonuses' | 'ice' = 'daemons';

// Dev cheats on the catalog: toggle daemons and items (versions of one item replace each other), add credits, re-deal, skip a room.
function wireDev(ds: DaemonId[], its: ItemId[]) {
  const refresh = () => { render(); showCatalog(); };
  $('modalBox').querySelectorAll<HTMLElement>('.dlist .dcard').forEach((b, i) => {
    const id = ds[i];
    b.onclick = () => {
      if (R.daemons.includes(id)) R.daemons = R.daemons.filter((d) => d !== id);
      else if (R.daemons.length < daemonSlots(R)) R.daemons.push(id);
      refresh();
    };
  });
  const tks = (Object.keys(ITEMS) as ItemId[]).filter((id) => 'ticket' in ITEMS[id]);
  if (catalogTab === 'deck') $('modalBox').querySelectorAll<HTMLElement>('.wares .ware').forEach((b, i) => {
    b.onclick = () => { if ((R.tickets ??= []).length < TICKETS_MAX) R.tickets.push(tks[i] as TicketId); refresh(); };
  });
  if (catalogTab === 'items') $('modalBox').querySelectorAll<HTMLElement>('.wares .ware').forEach((b, i) => {
    const id = its[i];
    b.onclick = () => {
      R.items = R.items.includes(id) ? R.items.filter((x) => x !== id) : [...R.items.filter((x) => !olderVersions(id).includes(x) && !olderVersions(x).includes(id)), id];
      refresh();
    };
  });
  // Bonuses: click one to put it on this matrix (again to take it off); the reward buttons set what it pays.
  // A clicked ICE goes on (or off) this room as a patch of this iteration, then the matrix is dealt again.
  $('modalBox').querySelectorAll<HTMLElement>('[data-ice]').forEach((b) => {
    b.onclick = () => {
      const ice = b.dataset.ice as IceId, mine = (p: Patch) => p.ice === ice && p.room === R.section && p.loop === R.loop;
      R.patches = R.patches.some(mine) ? R.patches.filter((p) => !mine(p)) : [...R.patches, { ice, room: R.section, loop: R.loop }];
      hideResult();
      newMatrix();
    };
  });
  $('modalBox').querySelectorAll<HTMLElement>('[data-bounty]').forEach((b) => {
    b.onclick = () => { const id = b.dataset.bounty as BountyId; M.bounty = M.bounty === id ? undefined : id; refresh(); };
  });
  $('modalBox').querySelectorAll<HTMLElement>('[data-reward]').forEach((b) => {
    // The bonus offers the last two rewards clicked on.
    b.onclick = () => { const r = b.dataset.reward as RewardId; M.rewards = [...M.rewards.filter((x) => x !== r), r].slice(-2); refresh(); };
  });
  $('devCr').onclick = () => { R.credits += 10; refresh(); };
  // Restarts the room: its matrices are dealt anew, its data and item uses (Burner SIM) start over.
  $('devDeal').onclick = () => {
    R.total = (R.total ?? 0) - R.scores[R.section].reduce((a, d) => a + d, 0);
    Object.assign(R, { data: R.carry ?? 0, restarts: R.items.includes('sim') ? 1 : 0 });
    R.scores[R.section] = [];
    hideResult();
    newMatrix();
  };
  document.getElementById('devRoom')?.addEventListener('click', () => {
    hideResult();
    const p = nextSection(R);
    if (p) showPatch(); else showOffer();
  });
}

// Every daemon and item, also a dev aid; installed daemons show what they add to the live matrix.
// Where Close leads when the catalog was opened from the shop or a daemon offer; kept across tab switches.
let catalogBack: (() => void) | null = null;
let catalogQuery = '';
const REWARD_NOTES: Record<RewardId, string> = {
  cash: 'credits right away',
  rerolls: 'shop rerolls that take the cheapest paid steps of a visit\'s rising price',
  stack: 'only offered with a streak daemon installed',
  legend: 'the next daemon offer leads with a legendary (a rare if none is left)',
  double: 'spend it by hand on a later matrix to double its data',
  patch: 'levels the payload you played most this run, named on the button; usually +2, 1 in 4 times +3',
  tickets: 'pick them from all the tickets, also two of a kind; only offered with room for both in the stash',
};
// A payload's example: a mini buffer (codes inside uploaded targets lit, shared ones brighter, empty slots dashed)
// and its targets, ticked when uploaded.
const payEx = (id: PayloadId) => {
  const { buf, l, targets } = PAYLOADS[id].ex, done = targets.filter((t) => contains(buf, t)), cov = coverage(buf, done);
  return "<span class='pex'><span class='pbuf'>" + Array.from({ length: l }, (_, i) => "<i class='" + (buf[i] === undefined ? 'e' : cov[i] >= 2 ? 's' : cov[i] ? 'u' : '') + "'>" + (buf[i] ?? '') + '</i>').join('')
    + "</span><span class='ptg'>" + targets.map((t) => "<i class='" + (done.includes(t) ? 'ok' : '') + "'>" + (done.includes(t) ? '✓ ' : '') + t.join(' ') + '</i>').join('') + '</span></span>';
};
// Payloads with their level, plays and bonus this run; the one the current buffer makes is lit.
const payTable = (now: Score) => '<p class="meta">' + Object.keys(PAYLOADS).length + ' payloads · only the highest that matches scores · patch.zip in the shop raises one</p>'
  + "<table class='paytable'><thead><tr><th class='pthumb'></th><th>payload</th><th>lv</th><th>played</th><th>per level</th><th>now</th></tr></thead><tbody>"
  + (Object.keys(PAYLOADS) as PayloadId[]).map((id) => {
    const lv = payLevel(R, id), step = { flat: PAYLOADS[id].data, mult: 1 + PAYLOADS[id].mult };
    return '<tr' + (now.pay?.[0] === id ? " class='now'" : '') + "><td class='pthumb'><img data-pcard='" + id + "' alt=''></td><td><span class='pfile'>" + id + "<span class='fext'>.bin</span></span><br><span class='meta'>" + PAYLOADS[id].text + '</span>' + payEx(id) + '</td><td>' + lv + '</td><td>'
      + (R.payPlays?.[id] ?? 0) + '</td><td>' + fmtEffect(step) + '</td><td>' + fmtEffect(payEffect(id, lv)) + '</td></tr>';
  }).join('') + '</tbody></table>';

function showCatalog(back?: (() => void) | null) {
  if (back !== undefined) catalogBack = back;
  const now = scoreMatrix(runCtx(), R), fired = new Map(now.fired);
  // Daemons grouped by family (in definition order), common to legendary within each.
  const fams = [...new Set(Object.values(DAEMONS).map((d) => d.family))], rank = ['common', 'rare', 'legendary'];
  const ds = (Object.keys(DAEMONS) as DaemonId[]).sort((a, b) => fams.indexOf(DAEMONS[a].family) - fams.indexOf(DAEMONS[b].family)
    || rank.indexOf(rarityOf(a)) - rank.indexOf(rarityOf(b)));
  const its = (Object.keys(ITEMS) as ItemId[]).filter((id) => (R.mode || !isServer(id)) && !('ticket' in ITEMS[id])); // tickets live on the deck tab
  const dev = import.meta.env.DEV; // dev server only: the catalog doubles as a cheat panel
  const tag = dev ? 'button' : 'div';
  const tab = (t: typeof catalogTab) => "<button class='btn' id='tab-" + t + "' aria-pressed='" + (catalogTab === t) + "'>" + t + '</button>';
  const body = catalogTab === 'daemons'
    ? '<p class="meta">' + ds.length + ' daemons · installed ' + R.daemons.length + '/' + daemonSlots(R) + "</p><div class='dlist'>" + ds.map((id, i) => {
      const e = fired.get(id), c = carryFoot(id, now.total);
      return card(id, i, tag, daemonText(id), e ? fmtEffect(e) : c ? c[0] : R.daemons.includes(id) ? 'standby' : 'not installed', e ? ' on' : c ? c[1] : '');
    }).join('') + '</div>'
    : catalogTab === 'items' ? '<p class="meta">' + its.length + ' items · installed ' + R.items.length + "</p><div class='wares'>"
      + its.map((id) => ware(id, tag, R.items.includes(id) ? 'installed' : money(ITEMS[id].price))).join('') + '</div>'
    : catalogTab === 'deck' ? deckTab()
    : catalogTab === 'payloads' ? payTable(now)
    : catalogTab === 'ice' ? '<p class="meta">' + Object.keys(ICE).length + " ICE rules · the SOC runs one from the company's pool; patches deploy more between iterations, into any room</p>"
      + (Object.keys(ICE) as IceId[]).map((id) => '<' + tag + " class='icebtn' data-ice='" + id + "'>" + iceRule(id, roomIce(R).includes(id) ? 'ICE · in this room' : 'ICE') + '</' + tag + '>').join('')
    : '<p class="meta">' + Object.keys(BOUNTIES).length + ' bonus objectives · one matrix per iteration carries one · meeting it lets you pick 1 of 2 rewards</p>'
      + "<div class='blist'>" + (Object.keys(BOUNTIES) as BountyId[]).map((id) => '<' + tag + " class='bounty" + (dev && M.bounty === id ? ' met' : '') + "' data-bounty='" + id + "'><span class='bnt'>bonus</span><b>"
        + BOUNTIES[id].name + '</b> ' + rich(BOUNTIES[id].text()) + (dev && M.bounty === id ? "<span class='bstate'>on this matrix</span>" : '') + '</' + tag + '>').join('') + '</div>'
      + "<h3 class='catsec'>rewards</h3><p class='meta'>" + Object.keys(REWARDS).length + " rewards · a met bonus offers 2 of them, you take 1</p><div class='blist'>"
      + (Object.keys(REWARDS) as RewardId[]).map((id) => "<div class='bounty reward'><span class='bnt'>reward</span><b>" + REWARDS[id] + '</b> ' + REWARD_NOTES[id] + '</div>').join('') + '</div>'
      + (dev ? "<p class='meta'>dev · the two rewards this matrix's bonus offers</p><div class='row devbar'>" + (Object.keys(REWARDS) as RewardId[]).map((r) => "<button class='btn' data-reward='" + r + "'"
        + (M.rewards.includes(r) ? " aria-pressed='true'" : '') + '>' + REWARDS[r] + '</button>').join('') + '</div>' : '');
  const devBar = !dev ? '' : "<div class='row devbar'><span>dev · click a card to install or remove it; items apply on the next deal; a bonus goes on this matrix</span>"
    + "<button class='btn' id='devCr'>+$10</button><button class='btn' id='devDeal'>Restart room</button>"
    + (!isBoss(R) || R.loop < LOOPS - 1 || R.endless ? "<button class='btn' id='devRoom'>" + (isBoss(R) ? 'Next iteration' : 'Next room') + '</button>' : '') + '</div>';
  showResult(true, "<h2>Catalog</h2><div class='tabs'>" + tab('daemons') + tab('items') + tab('deck') + tab('payloads') + tab('bonuses') + tab('ice') + '</div>'
    + "<input id='catSearch' class='catsearch' type='search' autocomplete='off' placeholder='search " + catalogTab + "' aria-label='Search " + catalogTab + "'>"
    + "<div class='catbody'>" + devBar + body + "</div><div class='row'><button class='btn' id='closeCatalog'>Close</button></div>");
  tilt($('modalBox'));
  // Wide layouts: each payload row starts with a thumbnail of its patch card (drawn by the lazily loaded zip3d module).
  // (the catalog may sit in the side panel, so this checks the table's own width, not the screen's)
  const ptab = document.querySelector<HTMLElement>('.paytable'), thumbs = document.querySelectorAll<HTMLImageElement>('img[data-pcard]');
  if (ptab && ptab.clientWidth >= 560) {
    ptab.classList.add('wide');
    import('./zip3d').then(async (m) => { await document.fonts.ready; thumbs.forEach((im) => { if (im.isConnected) im.src = m.cardImage(zipCard3(im.dataset.pcard!, 1)); }); }, () => {});
  }
  for (const t of ['daemons', 'items', 'deck', 'payloads', 'bonuses', 'ice'] as const) $('tab-' + t).onclick = () => { catalogTab = t; showCatalog(); };
  // Search hides the entries whose text misses the query; the query stays across tabs and re-renders.
  const search = $('catSearch') as HTMLInputElement;
  const filter = () => {
    const q = catalogQuery.trim().toLowerCase();
    $('modalBox').querySelectorAll<HTMLElement>('.dlist .dslot, .wares .ware, .catbody .icebtn, .blist .bounty, .paytable tbody tr')
      .forEach((el) => { el.style.display = q && !(el.textContent ?? '').toLowerCase().includes(q) ? 'none' : ''; });
  };
  search.value = catalogQuery;
  search.oninput = () => { catalogQuery = search.value; filter(); };
  filter();
  if (dev) wireDev(ds, its);
  const close = () => {
    const b = catalogBack;
    catalogBack = null;
    $('modal').onkeydown = null;
    if (b) b(); else { hideResult(); focusGrid(); }
  };
  $('closeCatalog').onclick = close;
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
}

// After a matrix: the room goes on. Its progress dots, the bill and the matrix's small print.
const why = () => (endWhy ? "<p class='meta'>auto-disconnect · " + endWhy + '</p>' : '');
const small = () => "<p class='meta fine'>time " + fmt(S.elapsed) + ' · buffer ' + S.run.buffer.length + '/' + S.puzzle.l + '</p>';
function matrixSummary(bill: Score, credits: string) {
  const sec = sections(R)[R.section], n = played(R);
  const dots = Array.from({ length: sec.matrices }, (_, j) => (j < n ? '●' : '○')).join('');
  return "<p class='meta'>" + sec.name + ' · matrix ' + n + '/' + sec.matrices + " <span class='dots'>" + dots + '</span> · still in this room</p>'
    + '<h2>Matrix closed</h2>' + why() + billHtml(bill) + small() + credits;
}

// After a room's last matrix: every matrix it banked, the sum against the quota, then the way out.
function roomSummary(bill: Score, credits: string) {
  const sec = sections(R)[R.section], goal = quota(R);
  const rows = R.scores[R.section].map((d, j) => '<tr><td>matrix ' + (j + 1) + "</td><td><span class='vd'>" + d + '</span></td></tr>').join('');
  return "<div class='roomsum'><p class='meta'>" + runName() + ' · run ' + loopTag() + '</p><h2>' + sec.name + ' breached</h2>' + why()
    + "<p class='meta'>last matrix</p>" + billHtml(bill) + small()
    + "<table class='calc'>" + rows + "<tr class='sum'><td>room</td><td><b>" + R.data + '</b> / ' + goal + DI + (R.data > goal ? ' <small>+' + (R.data - goal) + ' over</small>' : '')
    + '</td></tr></table>' + (overtimeNote(R.data) && "<p class='tallyline'>" + overtimeNote(R.data) + '</p>') + credits + '</div>';
}

// End of the run, won or lost: rooms by iteration, totals, the build, and the company record.
// The iteration as "2/3", or "4 · endless" once a won run goes on.
const loopTag = () => R.loop + 1 + (R.endless ? ' · endless' : '/' + LOOPS);
function runSummary(won: boolean, bill: Score, credits: string) {
  won ||= !!R.endless; // an endless run was won before it ended
  const co = COMPANIES[R.company], total = R.total ?? 0, ms = R.ms ?? 0;
  const key = R.mode ? R.mode + '/' + co.id : entryKey(co, entryOf(R).id), prev = bestRun(key), fresh = recordBest(key, { data: total, ms, won });
  // ×quota per room shows where the run was loose or tight.
  const rows = (R.log ?? []).map(([loop, room, data]) => {
    const goal = quota({ ...R, loop }, room);
    return '<tr><td>run ' + (loop + 1) + ' · ' + co.sections[room].name + "</td><td><span class='vd'>" + data + '</span> / ' + goal + DI + ' <small>×' + (data / goal).toFixed(2) + '</small></td></tr>';
  }).join('');
  const build = [...R.daemons.map(dmnName), ...R.items.map((id) => "<span class='gname'>" + ITEMS[id].name + (verOf(id) && ' v' + verOf(id)) + '</span>')].join(' · ');
  return "<div class='roomsum'><p class='meta'>" + runName() + ' · run ' + loopTag() + '</p><h2>' + (R.endless ? 'Endless over' : won ? co.name + ' breached' : 'Run over') + '</h2>' + why()
    + "<p class='meta'>last matrix</p>" + billHtml(bill) + small()
    + "<table class='calc'>" + rows + "<tr class='sum'><td>total</td><td><b>" + total + '</b>' + DI + ' · ' + fmt(ms) + '</td></tr>'
    + '<tr><td>best matrix</td><td>' + (R.best ?? 0) + '</td></tr></table>'
    + (build ? "<p class='meta'>build · " + build + '</p>' : '')
    + "<p class='iceRule" + (fresh ? ' unlock' : '') + "'><b>" + (fresh ? 'New record' : 'Record') + '</b> '
    + (fresh ? (prev ? 'previous ' + prev.data + DI + ' · ' + fmt(prev.ms) : 'first run on this contract') : prev ? prev.data + DI + ' · ' + fmt(prev.ms) : '') + '</p>'
    + credits + '</div>';
}

// Overtime: the data it carried in, and what the room passes on so far (nothing past the boss room).
function overtimeNote(got: number) {
  if (!R.daemons.includes('overtime')) return '';
  const next = overtimeCarry(R, got);
  const bits = [R.carry ? 'incl. +' + R.carry + ' carried in' : '', next ? '+' + next + ' to next room' : ''].filter(Boolean);
  return bits.length ? "<span class='ot c-cron'>overtime · " + bits.join(' · ') + '</span>' : '';
}

// The ticket buttons, in their own pane and (on phones) in the strip above the matrix.
let tkStrip = '';
// Drawn anew for each place: every art has its own clip id, and a copy's id would point into the strip hidden on wide screens.
const ticketsOpen = () => S.mode === 'run' && !S.over && !S.dealing && !S.run.path.length;
const ticketBtns = () => (R.tickets ?? []).map((id, i) => "<button class='tkt hw' aria-label='" + ITEMS[id].name + " ticket' data-ticket='" + i + "' aria-pressed='" + (tk === id && R.tickets!.indexOf(id) === i) + "'" + (ticketsOpen() ? '' : ' disabled')
  + " data-tip='" + ITEMS[id].name + ' · ' + ITEMS[id].text + "'>" + gear(id, true) + '</button>').join('');
function wireTickets(el: HTMLElement) {
  el.querySelectorAll<HTMLButtonElement>('.tkt').forEach((b) => { b.onclick = () => { const id = R.tickets![+b.dataset.ticket!]; tk = tk === id ? null : id; render(); }; });
}

// Contract stepper: rooms in order, one box per matrix with the score it banked; the live box is the matrix in play.
function renderSteps() {
  const live = S.over ? null : scoreMatrix(runCtx(), R).total;
  const co = COMPANIES[R.company];
  const spots = bountySpots(R).filter(([i, j]) => i < R.section || (i === R.section && j <= played(R)));
  // Bonus tag per reached bonus matrix: grey while in play (or unknown on old saves), lit if met, struck through if missed.
  const bonusTags = (i: number) => spots.filter(([k]) => k === i).map(([, j]) => {
    const st = j >= R.scores[i].length || !R.bonusHits ? 'off' : R.bonusHits.includes(bonusKey(R.loop, i, j)) ? 'won' : 'off lost';
    return " <span class='bnt " + st + "'>bonus</span>";
  }).join('');
  $('stepList').innerHTML = "<div class='coTag'>" + logo(co.id) + '<span>' + co.name + '<small>run ' + loopTag() + (co.always ? ' · every room: ' + iceTags(co.always) : '') + '</small>'
    + (co.entries.length > 1 ? "<i class='etag' tabindex='0' data-tip=\"" + entryTip(entryOf(R)) + '">' + entryTitle(co, entryOf(R)) + '</i>' : '') + '</span></div>'
    + sections(R).map((sec, i) => {
    const got = R.scores[i];
    const state = i < R.section ? 'done' : i === R.section ? 'now' : '';
    const boxes = Array.from({ length: sec.matrices }, (_, j) => {
      if (j < got.length) return "<span class='box " + (got[j] ? 'ok' : 'zero') + "'>" + got[j] + '</span>';
      return i === R.section && j === got.length && live !== null ? "<span class='box live'>" + (live || '··') + '</span>' : "<span class='box'></span>";
    }).join('');
    // A finished room's logged total includes the data Overtime carried in.
    const total = i === R.section ? R.data + (live ?? 0)
      : R.log?.find(([l, r]) => l === R.loop && r === i)?.[2] ?? got.reduce((a, b) => a + b, 0);
    return "<div class='step " + state + "'><span class='sname'>" + sec.name + ' ' + iceTags(shownIce(i)) + bonusTags(i) + "</span><span class='squota'>"
      + (state ? "<b class='" + (total >= quota(R, i) ? 'met' : '') + "'>" + total + '</b>/' : 'quota ') + quota(R, i) + "</span><div class='boxes'>" + boxes + '</div></div>';
  }).join('');
  // The room's data tally, big: white until the quota is met, then green.
  const got = R.data + (live ?? 0), goal = quota(R);
  $('stepCr').textContent = 'credits $' + R.credits;
  $('tally').innerHTML = overtimeNote(got) + "<span class='meta'>" + sections(R)[R.section].name + " data</span><b class='" + (got >= goal ? 'met' : '') + "'>" + got + "</b><span class='goal'>/ " + goal + DI + '</span>';
}

// Matrix bill: the uploads, each daemon that fired and what it added, then the formula.
// Daemon file name as on its card, in its family color.
const dmnName = (id: DaemonId) => {
  const f = DAEMONS[id].family.toLowerCase();
  return "<span class='dfile c-" + f + "'><span class='fdir'>" + f + '/</span>' + DAEMONS[id].name.toLowerCase().replace(/ /g, '_') + "<span class='fext'>.dmn</span></span>";
};

// Payload file name with its level, like a daemon's file name.
const payName = (id: PayloadId, lv: number) => "<span class='pfile'>" + id + "<span class='fext'>.bin</span></span> <span class='plv'>Lv" + lv + '</span>';
const billHtml = (sc: Score) => "<table class='calc'><tr><td>targets</td><td><span class='vd'>" + sc.base + DI_SM + '</span></td></tr>'
  + (sc.pay ? '<tr><td>' + payName(sc.pay[0], sc.pay[1]) + '</td><td>' + (fmtEffect(sc.pay[2]) || "<span class='meta'>—</span>") + '</td></tr>' : '')
  + sc.fired.map(([id, e]) => '<tr><td>' + dmnName(id) + '</td><td>' + fmtEffect(e) + '</td></tr>').join('')
  + sc.gear.map(([id, e]) => "<tr><td><span class='gname'>" + ITEMS[id].name + '</span></td><td>' + fmtEffect(e) + '</td></tr>').join('')
  + (sc.deck ? '<tr><td>deck</td><td>' + fmtEffect(sc.deck) + '</td></tr>' : '')
  + (sc.svc ? "<tr><td><span class='svc'>service</span></td><td>" + fmtEffect(sc.svc) + '</td></tr>' : '')
  + sc.ice.map(([id, e]) => "<tr><td><i class='iceTag'>" + ICE[id].name + '</i></td><td>' + fmtEffect(e) + '</td></tr>').join('')
  + (sc.charge ? '<tr><td>×2 data charge</td><td>' + fmtEffect({ mult: 2 }) + '</td></tr>' : '') + '</table>';


// Between iterations: what the company patched; the room it went to shows once you get there.
function showPatch() {
  checkpoint('patch');
  const fresh = R.patches.filter((p) => p.loop === R.loop), ids = [...new Set(fresh.map((p) => p.ice))];
  const hardened = (id: IceId) => id === 'corruption' && R.patches.filter((x) => x.ice === id).length > 1;
  showResult(false, "<p class='meta'>" + runName() + ' · iteration ' + loopTag() + "</p><h2>Patch notes</h2><ul class='patch'>"
    + '<li>Quotas ×' + growthOf(R) + ': ' + sections(R).map((_, i) => quota(R, i)).join(' / ') + '</li>'
    + ids.map((id) => "<li>" + (hardened(id) ? 'Hardened' : 'New') + " ICE <b class='iceName'>" + ICE[id].name + '</b>: ' + ICE[id].text
      + (id === 'corruption' ? '; it now ' + burnText(burnOf(R, fresh.find((p) => p.ice === id)!.room)) : '') + '</li>').join('')
    + '<li>Deployed in ' + (fresh.length === 1 ? 'one room' : fresh.length + ' rooms') + '. You will see which when you get there.</li>'
    + '</ul>' + "<div class='row'><button class='btn' id='patchOk'>Continue ›</button></div>");
  $('patchOk').onclick = showOffer;
}

// Installed daemons as a folded cascade (mouse): a click keeps a card open or folds it again, any number can be open (pointing unfolds it in CSS).
function fold(box: HTMLElement) {
  box.style.setProperty('--n', String(R.daemons.length));
  box.querySelectorAll<HTMLElement>('.dslot:not(.empty)').forEach((el, i) => {
    const id = R.daemons[i];
    el.classList.toggle('open', openDaemons.has(id));
    el.onclick = () => { if (!openDaemons.delete(id)) openDaemons.add(id); el.classList.toggle('open', openDaemons.has(id)); };
  });
}

// What the player owns, shown beside offers and the shop: daemons folded like in play, then rack modules with their art.
// Rootkit: the service's CPU use and its counters, for the rack unit.
const svcTag = () => {
  const svc = R.service!, regs = blocksOf(svc).filter((b) => BLOCKS[b.t].write).sort((a, b) => a.n! - b.n!).map((b) => regName(b) + ' ' + +(M.svc?.vals[b.id] ?? 0));
  return 'cpu ' + cpuOf(svc) + '%/' + serverCap(R.items) + '%' + (regs.length ? ' · ' + regs.join(' · ') : '');
};
const cpuOver = () => !!R.service && cpuOf(R.service) > serverCap(R.items);
const serverChip = (id: ItemId, shop: boolean) => '<' + (shop ? "button id='editService'" : 'span') + " class='chip mod' data-tip='" + ITEMS[id].text + "'>" + gear(id) + '<b>' + ITEMS[id].name
  + ' <small>v' + verOf(id) + ' · <span' + (cpuOver() ? " class='svcOver'" : '') + '>cpu ' + cpuOf(R.service!) + '%/' + serverCap(R.items) + '%</span></small></b>' + (shop ? "<i class='edit'>" + FLOW_ICO + "edit service ›</i></button>" : '</span>');
const serverBtn = () => {
  const id = nextServer(R), full = id && rackFull(R, id);
  return id ? "<button class='btn go slotbtn' id='buyServer' data-tip='" + ITEMS[id].text + (full ? ' · needs a free rack slot' : '') + "'" + (full || R.credits < ITEMS[id].price ? ' disabled' : '') + '>' + SERVER_ICO + 'Server v' + parseInt(verOf(id)) + ' · ' + money(ITEMS[id].price) + '</button>' : '';
};
const owned = (shop = false) => {
  const mod = (id: ItemId) => { if (isServer(id)) return serverChip(id, shop); const sale = shop && canSell(R, id); return '<' + (sale ? "button data-sell='" + id + "' aria-label='Sell " + ITEMS[id].name + ' for $' + sellFor(R, id) + "'" : 'span') + " class='chip mod" + (id === 'ups' && R.upsUsed ? ' drained' : '') + "' data-tip='" + ITEMS[id].text + (shop && !sale ? ' · locked by the entry: cannot be sold' : '') + "'>" + gear(id) + '<b>'
    + ITEMS[id].name + ' <small>' + [verOf(id) && 'v' + verOf(id), id === 'chip' && (R.miner ?? 'pool')].filter(Boolean).join(' · ') + '</small></b>' + (sale ? "<i class='sell'>" + money(sellFor(R, id), '+') + '</i></button>' : '</span>'); };
  return "<div class='owned'><p class='meta'>your daemons · " + R.daemons.length + '/' + daemonSlots(R) + "</p><div class='dlist dfold'>"
    + (R.daemons.map((id, i) => card(id, i, 'div', daemonText(id), dfoot(id))).join('') || "<span class='chip none'>no daemons yet</span>")
    + "</div><p class='meta'>your rack · " + usedSlots(R) + '/' + R.rack + (R.tickets?.length ? ' · tickets ' + R.tickets.length + '/' + TICKETS_MAX : '') + (shop && R.items.some((id) => canSell(R, id)) ? ' · click to sell' : '') + "</p><div class='chips'>" + (R.items.map(mod).join('') || "<span class='chip none'>no modules yet</span>") + '</div></div>';
};
// The shop's left column: what you own (narrow screens fold it behind one line), the buttons that grow the rack, and gear that needs you.
let rigOpen = false;
const rig = () => "<div class='rig'><button class='btn rigbar' id='rigBar' aria-expanded='" + rigOpen + "'><span><span class='stay'>your rig · </span>" + R.daemons.length + '/' + daemonSlots(R) + ' daemons · ' + usedSlots(R) + '/' + R.rack + ' slots</span></button>'
  + owned(true) + "<div class='rigbuy'>" + serverBtn() + (R.rack < RACK_MAX ? "<button class='btn go slotbtn' id='buySlot'" + (R.credits < slotCost(R) ? ' disabled' : '') + '>' + SLOT_ICO + "<span><span class='stay'>Rack </span>slot +1 · " + money(slotCost(R)) + '</span></button>' : '') + '</div>' + hotkeyZone() + upsZone() + '</div>';

// Daemon offer: sealed packs to choose from (offerPacks); the picked one opens and its daemons go on offer as before.
// Glass style opens it in 3D (pack3d.ts, lazily loaded); classic style or no WebGL shows flat pack buttons and the card list.
let packs: DaemonPack[] = [];
const twoLegends = (p: DaemonPack) => p.kind === 'legend2' && p.cards.every((id) => rarityOf(id) === 'legendary');
const packName = (p: DaemonPack) => (p.kind === 'legend2' ? (twoLegends(p) ? 'legendary.tgz' : 'bonus.tgz') : p.kind === 'mix' ? 'mixed.tgz' : p.fams.map((f) => f.toLowerCase()).join('+') + '.tgz');
const packSub = (p: DaemonPack) => (p.cards.length > 3 && p.kind !== 'legend2' ? 'mega · ' : '') + p.cards.length + ' daemons · ' + (p.kind === 'mix' ? 'all families' : p.fams.length + (p.fams.length > 1 ? ' families' : ' family'));
const packBadge = (p: DaemonPack) => (twoLegends(p) ? 'LEGENDARY ×2' : p.tier ? p.tier.toUpperCase() + '+' : '');
function showOffer() {
  packs = offerPacks(R);
  if (!packs.length) return showShop();
  checkpoint('offer');
  const pick = R.packPick != null && packs[R.packPick] ? R.packPick : undefined;
  offer = pick === undefined ? [] : packs[pick].cards;
  const full = R.daemons.length >= daemonSlots(R);
  // The swap price depends on which installed daemon goes, so the offer shows the range.
  const costs = R.daemons.map(swapCost), lo = Math.min(...costs), hi = Math.max(...costs);
  const range = money(lo) + (hi > lo ? '–' + money(hi) : '');
  const poor = full && R.credits < lo;
  const bonus = packs[R.packPick ?? 0]?.kind === 'legend2' ? "<span class='bnt'>bonus</span> " : '';
  const offerCard = (i: number, cls: string) => card(offer[i], i, 'button', bonus + rich(DAEMONS[offer[i]].text), !full ? 'install ›' : poor ? 'need ' + money(lo) : 'swap in · ' + range, cls + (poor ? ' poor' : ''));
  const take = (i: number) => { if (!full) { R.daemons.push(offer[i]); note('offer · installed ' + dmnFile(offer[i])); showShop(); } else if (!poor) showSwap(offer[i]); };
  const glass = pick === undefined && use3d();
  const flat = (p: DaemonPack, i: number) => "<button class='packbtn" + (p.tier ? ' t-' + p.tier : '') + "' data-pack='" + i + "'>"
    + "<span class='pskin'>" + p.fams.map((f) => "<i class='c-" + f.toLowerCase() + "'></i>").join('') + '</span><b>' + packName(p) + '</b><small>' + packSub(p) + '</small>'
    + (packBadge(p) ? "<em class='pbadge'>" + packBadge(p) + '</em>' : '') + '</button>';
  showResult(true, '<h2>' + (pick === undefined ? (packs.length > 1 ? 'Choose a daemon pack' : 'Open the daemon pack') : 'Choose a daemon') + '</h2><p class="meta">'
    + (full ? 'Slots full · swapping one in costs ' + range + ' by the rarity you drop · credits ' + money(R.credits) : 'Free to take · slots ' + R.daemons.length + '/' + daemonSlots(R)) + '</p>' + owned()
    + (pick !== undefined ? "<div class='dlist' id='offerList'>" + offer.map((_, i) => offerCard(i, ' reveal')).join('') + '</div>'
      : glass ? "<div class='packs' id='packs'>" + packs.map((_, i) => "<div class='pk3' data-pack='" + i + "'></div>").join('') + "</div><p class='meta z3log' id='packLog'></p>"
        : "<div class='packs flat' id='packs'>" + packs.map(flat).join('') + '</div>')
    + "<div class='row'><button class='btn' id='viewMatrix'>View matrix</button><button class='btn' id='offerCatalog'>Catalog</button><button class='btn' id='skipDaemon'>Skip · take none</button></div>");
  fold($('modalBox').querySelector('.dfold')!);
  $('offerCatalog').onclick = () => showCatalog(showOffer);
  $('viewMatrix').onclick = () => peek(true);
  $('skipDaemon').onclick = () => { note('offer · skipped'); showShop(); };
  const choose = (i: number) => { R.packPick = i; note('offer · opened ' + packName(packs[i])); checkpoint('offer'); }; // saved at once: a reload must not reseal the packs
  if (pick !== undefined) {
    $('offerList').querySelectorAll<HTMLElement>('.dcard').forEach((b, i) => { b.onclick = () => take(i); });
    tilt($('modalBox'));
    return;
  }
  if (!glass) { $('packs').querySelectorAll<HTMLElement>('.packbtn').forEach((b) => { b.onclick = () => { choose(+b.dataset.pack!); showOffer(); }; }); return; }
  // 3D: each pack mounts sealed; the one clicked grows and opens, the other leaves. Any failure falls back to the flat packs.
  const log = (s: string) => { const l = document.getElementById('packLog'); if (l) l.innerHTML = s; };
  log(packs.length > 1 ? 'two sealed packs · open one' : '<b>' + packName(packs[0]) + '</b> · sealed · click to open');
  const hosts = [...$('modalBox').querySelectorAll<HTMLElement>('.pk3')], handles: (PackHandle | null)[] = [];
  const fallback = () => { if (!hosts[0]?.isConnected) return; style = 'classic'; showOffer(); style = 'glass'; };
  import('./pack3d').then((m) => Promise.all(packs.map((p, i) => m.mountPack3d(hosts[i], {
    fams: p.fams.map((f) => f.toLowerCase()), tier: p.tier, emblem: twoLegends(p) ? 'LEGENDARY ×2' : undefined, name: packName(p), sub: packSub(p), rars: p.cards.map(rarityOf),
  }, {
    animate: !matchMedia('(prefers-reduced-motion: reduce)').matches, log,
    onPick: () => {
      if (R.packPick != null) return;
      choose(i); offer = p.cards; const h2 = $('modalBox').querySelector('h2'); if (h2) h2.textContent = 'Choose a daemon';
      hosts.forEach((h, k) => { if (k !== i) h.remove(); });
      hosts[i].classList.add('open'); handles[i]?.open();
    },
    card: (k) => offerCard(k, ''),
    onCard: (el, k) => { el.querySelector<HTMLElement>('.dcard')!.onclick = () => take(k); tilt(el); },
  })))).then((hs) => { if (hs.some((h) => !h)) { hs.forEach((h) => h?.dispose()); fallback(); } else handles.push(...hs); }, fallback);
}

// Shop between rooms: a seeded shelf of items, a paid reroll and paid daemon removal; Continue opens the next room.
function showShop(restock = true) {
  // Sudo reacts right after a legendary goes in, each count once ever.
  const legends = Math.min(4, R.daemons.filter((d) => rarityOf(d) === 'legendary').length);
  if (legends) sudo(('legend' + legends) as SudoId, {}, legends > 1 ? 'legend' + legends : 'legend'); // 'legend': the old one-time key
  if (restock) { stockShop(R); R.legendOffer = false; R.lastOffer = offer; R.packPick = undefined; } // the offer before the shop used it
  checkpoint('shop');
  const cr = (n: number) => money(n);
  const off = (n: number) => (R.credits < n ? ' disabled' : '');
  const over = cpuOver();
  // Your rig on the left, what is on sale on the right, so the whole shop fits one screen. The ticket stands next to
  // Reroll, which swaps it too. An open patch.zip folds the ticket and the shelf (narrow screens hide them).
  showResult(true, "<div class='shophead'><h2>Black market</h2><p class='meta'>"
    + (R.charges ? "<span class='bnt'>bonus</span> ×2 data charge ×" + R.charges : '') + "<span class='stay'>" + (R.charges ? ' · ' : '') + 'items stay for the whole run</span></p></div>'
    + (over ? "<p class='meta svcOver' id='svcOver'>Your service needs " + cpuOf(R.service!) + '% CPU, the server has ' + serverCap(R.items) + '%. Edit the service or upgrade the server to continue.</p>' : '')
    + "<div class='shop" + (R.zipOpen ? ' unzip' : '') + "'>" + rig() + "<div class='sale'><div class='shoptop'>" + ticketZone()
    + (forSale(R).length > R.shelf.length ? "<button class='btn' id='reroll'" + (!rerollCost(R) ? '>' + REROLL_ICO + 'Reroll · free'
      : R.freeRerolls ? '>' + REROLL_ICO + "<span class='bnt'>bonus</span> Reroll · free ×" + R.freeRerolls : off(rerollCost(R)) + '>' + REROLL_ICO + 'Reroll · ' + cr(rerollCost(R))) + (R.deck && R.ticket ? '<small>items + ticket</small>' : '') + '</button>' : '')
    + "</div><div class='wares shelf" + (R.zipOpen ? ' mini' : '') + "'>" + R.shelf.map((id) => lockTag(id, ware(id, 'button', cr(ITEMS[id].price) + (shelfFull(id) ? ('ticket' in ITEMS[id] ? ' · stash full' : ' · rack full') : ''),
      (R.credits < ITEMS[id].price || shelfFull(id) ? ' poor' : '') + (id === R.hold ? ' locked' : '')))).join('')
    + (R.shelf.length ? '' : "<div class='dslot empty'>sold out</div>") + '</div>' + zipZone() + "</div></div><div class='row'>"
    + "<span class='meta shopCr'>credits " + money(R.credits) + '</span>'
    + "<button class='btn' id='viewMatrix'>View matrix</button><button class='btn' id='shopCatalog'>Catalog</button><button class='btn' id='leaveShop'" + (over ? " disabled aria-describedby='svcOver'" : '') + '>Continue ›</button></div>');
  fold($('modalBox').querySelector('.dfold')!);
  $('rigBar').onclick = () => { rigOpen = !rigOpen; $('rigBar').setAttribute('aria-expanded', String(rigOpen)); };
  $('shopCatalog').onclick = () => showCatalog(() => showShop(false));
  $('viewMatrix').onclick = () => peek(true);
  document.getElementById('editService')?.addEventListener('click', () => editService('‹ Back to the shop', () => showShop(false), true));
  $('modalBox').querySelectorAll<HTMLElement>('.shelf .ware').forEach((b, i) => {
    b.onclick = () => { if (buy(R, R.shelf[i])) showShop(false); };
  });
  document.getElementById('buyTicket')?.addEventListener('click', () => { if (buy(R, R.ticket!)) showShop(false); });
  document.getElementById('reroll')?.addEventListener('click', () => { if (stockShop(R, true)) showShop(false); });
  $('modalBox').querySelectorAll<HTMLElement>('[data-lock]').forEach((l) => {
    const go = (e: Event) => { e.stopPropagation(); e.preventDefault(); if (lockItem(R, l.dataset.lock as ItemId)) showShop(false); };
    l.onclick = go;
    l.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); };
  });
  document.getElementById('upsBattery')?.addEventListener('click', () => { if (rechargeUps(R)) showShop(false); });
  $('modalBox').querySelectorAll<HTMLElement>('[data-hotkey]').forEach((b) => { b.onclick = () => { setHotkey(R, b.dataset.hotkey as PayloadId); showShop(false); }; });
  document.getElementById('buyServer')?.addEventListener('click', () => { if (buy(R, nextServer(R)!)) showShop(false); });
  document.getElementById('buySlot')?.addEventListener('click', () => { if (buySlot(R)) showShop(false); });
  $('modalBox').querySelectorAll<HTMLElement>('[data-sell]').forEach((b) => {
    b.onclick = () => { const id = b.dataset.sell as ItemId; if (id === 'socket' && R.daemons.length > DAEMON_SLOTS) showDrop(); else if (sell(R, id)) showShop(false); };
  });
  $('leaveShop').onclick = () => { R.bonus = []; enterSection(); };
  wireZip();
  tilt($('modalBox'));
}

const LOCK_ICO = "<svg viewBox='0 0 24 24' aria-hidden='true'><rect x='5' y='11' width='14' height='9' rx='1.5'/><path d='M8 11V8a4 4 0 0 1 8 0v3'/></svg>";
// Shelf lock: one item waits for the next shop; there it stands like the rest, with no lock. While one is locked, the others show none.
const lockTag = (id: ItemId, html: string) => (id === R.kept || (R.hold && id !== R.hold) ? html : html.replace("<span class='stage'>", "<span class='stage'><span class='lock" + (id === R.hold ? ' on' : '')
  + "' role='button' tabindex='0' data-lock='" + id + "' aria-pressed='" + (id === R.hold) + "' data-tip='" + (id === R.hold ? 'locked · waits for the next shop · click to unlock' : 'lock · keep it for the next shop (one item, free)') + "'>" + LOCK_ICO + '</span>'));
const btnIco = (d: string) => "<svg class='rrico' viewBox='0 0 24 24' aria-hidden='true'><path d='" + d + "'/></svg>";
const REROLL_ICO = btnIco('M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5');
const FLOW_ICO = btnIco('M3 3h7v6H3zM14 15h7v6h-7zM6.5 9v9H14'); // a flowchart: the service
const POLY_ICO = btnIco('M2 16h5v5H2zM8 5h5v5H8zM17 14h5v5h-5zM6 16l3.5-6M13 9l4.5 5'); // nodes on a line: the Rootkit mode
const SERVER_ICO = btnIco('M2 4h11v6H2zM2 14h11v6H2zM19 20V5M16 8l3-3 3 3'); // a server and an arrow up
const SLOT_ICO = btnIco('M4 4v16M20 4v16M12 8v8M8 12h8'); // rack rails, a plus in the bay
// patch.zip in the shop: a sealed archive; bought, it unzips and its payload patches decrypt, then one is kept.
const ZIP_SVG = "<svg class='zip' viewBox='0 0 64 76' aria-hidden='true'><path class='zbody' d='M6 2h38l14 14v56a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z'/><path class='zfold' d='M44 2v14h14z'/><g class='zteeth'>"
  + Array.from({ length: 9 }, (_, i) => "<rect class='" + (i % 2 ? 'r' : 'l') + "' x='" + (i % 2 ? 31 : 26) + "' y='" + (6 + i * 5) + "' width='7' height='3'/>").join('')
  + "</g><g class='zpull'><rect x='27' y='8' width='10' height='14' rx='2'/><rect class='zdot' x='30' y='16' width='4' height='4' rx='1'/></g><text class='zext' x='32' y='68' text-anchor='middle'>.ZIP</text></svg>";
let zipAnim = false, zipLast = '', zipJust = false;
let zipTimers: number[] = [];
// Visual style: 'glass' adds 3D (patch.zip so far), 'classic' keeps the flat 2D look. More of the UI will follow it.
const STYLE = 'bypass:style';
let style: 'glass' | 'classic' = load<string>(STYLE) === 'classic' ? 'classic' : 'glass';
function syncStyle() { document.documentElement.dataset.style = style; $('styleBtn').textContent = 'style: ' + style; }
let zipOpened: string | undefined; // the run and shop visit whose 3D patch.zip was already opened, so a re-render skips the seal
const use3d = () => style === 'glass' && webglOk();
const plainEffect = (e: Effect) => [e.flat && '+' + e.flat + ' data', e.boost && '+' + e.boost + ' boost', e.mult && '×' + e.mult].filter(Boolean).join(' · ');
const zipCard3 = (id: string, n: number): ZipCard => {
  const p = id as PayloadId, lv = payLevel(R, p), ex = PAYLOADS[p].ex;
  return { id, n, lv, eff: plainEffect(payEffect(p, lv + n)), text: PAYLOADS[p].text, buf: ex.buf, l: ex.l, targets: ex.targets, plays: R.payPlays?.[id] ?? 0 };
};
const zipCards = () => R.zipOpen!.map(([id, n]) => zipCard3(id, n));
// The shop re-renders in one go; the dialog eases between its old and new height and the shelf/zip zone fade in.
function easeShop(update: () => void) {
  const box = $('modalBox'), h0 = box.getBoundingClientRect().height;
  update();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  box.classList.add('zswap');
  const h1 = box.getBoundingClientRect().height;
  const end = () => { Object.assign(box.style, { boxSizing: '', overflow: '', height: '', transition: '' }); box.classList.remove('zswap'); };
  if (Math.abs(h1 - h0) < 2) return void setTimeout(end, 400);
  Object.assign(box.style, { boxSizing: 'border-box', overflow: 'hidden', height: h0 + 'px' });
  void box.offsetHeight;
  Object.assign(box.style, { transition: 'height .5s ease', height: h1 + 'px' });
  const done = (e: TransitionEvent) => { if (e.target !== box || e.propertyName !== 'height') return; box.removeEventListener('transitionend', done); end(); };
  box.addEventListener('transitionend', done);
}
// img: a still of the kept 3D card (glass); the 2D archive stands in otherwise
function keepZip(i: number, img?: string) {
  const [id, n] = R.zipOpen![i];
  if (!pickZip(R, i)) return;
  const p = id as PayloadId, lv = payLevel(R, p);
  zipLast = (img ? "<img class='zcard' src='" + img + "' alt=''>" : ZIP_SVG.replace("class='zip'", "class='zip open zok'"))
    + "<span class='ztxt'><small>patch installed</small><b class='pname'>" + id + "<span class='fext'>.bin</span></b>"
    + '<span>Lv' + (lv - n) + ' → <b>Lv' + lv + '</b>' + (n > 1 ? " <span class='bnt'>+2</span>" : '') + "</span><span class='meta'>" + fmtEffect(payEffect(p, lv)) + ' · ' + PAYLOADS[p].text + '</span></span>';
  zipJust = true;
  easeShop(() => showShop(false));
}
const playsText = (n: number) => (n ? 'played ' + n + '× this run' : 'not played yet this run');
// A patch card: the payload, its level jump, the bonus it reaches and an example. pveil covers it while it decrypts.
const zipCard = ([id, n]: [string, number], i: number) => {
  const p = id as PayloadId, lv = payLevel(R, p);
  return "<button class='pcard" + (n > 1 ? ' big' : '') + "' data-zip='" + i + "'><b class='pname'>" + id + "<span class='fext'>.bin</span></b>"
    + "<span class='pbody'>" + (n > 1 ? "<span class='bnt'>+2 levels</span>" : '') + '<span>Lv' + lv + ' → <b class="pto">Lv' + (lv + n) + '</b></span>'
    + "<span class='meta'>" + fmtEffect(payEffect(p, lv + n)) + "</span><span class='meta'>" + PAYLOADS[p].text + '</span>' + payEx(p) + "<span class='meta'>" + playsText(R.payPlays?.[id] ?? 0) + '</span></span>'
    + "<span class='pveil' aria-hidden='true'><span class='phex'></span><i class='pbar'><i></i></i></span></button>";
};
// A Hotkey without a payload asks for one; the choice stays with the upgrade.
const hotkeyZone = () => !R.hotkey && (R.items.includes('hotkey') || R.items.includes('hotkey2'))
  ? "<div class='zipzone'><p class='meta zhead'>hotkey · bind a payload to play it higher</p><div class='row'>"
    + (Object.keys(PAYLOADS) as PayloadId[]).map((id) => "<button class='btn' data-hotkey='" + id + "'>" + payName(id, payLevel(R, id)) + '</button>').join('') + '</div></div>'
  : '';
// The ticket on sale: its own place above the shelf, next to Reroll, one per visit.
const ticketZone = () => {
  if (!R.deck || !R.ticket) return '';
  const it = ITEMS[R.ticket], held = R.tickets?.length ?? 0, full = held >= TICKETS_MAX;
  return "<div class='upszone tkzone hw'>" + gear(R.ticket) + '<p><b>' + it.name + "</b> <small><span class='stay'>ticket · </span>stash " + held + '/' + TICKETS_MAX + "</small><span class='tktext'>" + rich(it.text)
    + "</span></p><button class='btn' id='buyTicket'" + (full || R.credits < it.price ? ' disabled' : '') + '>' + (full ? 'Stash full' : 'Buy ticket · ' + money(it.price)) + '</button></div>';
};
// A spent UPS battery can be replaced in the shop.
const upsZone = () => R.items.includes('ups') && R.upsUsed
  ? "<div class='upszone'><span class='drained'>" + gear('ups') + "</span><p><b>UPS</b> <small>battery spent · streaks unprotected</small></p><button class='btn' id='upsBattery'" + (R.credits < UPS_BATTERY ? ' disabled' : '') + '>Replace · ' + money(UPS_BATTERY) + '</button></div>'
  : '';
// The 3D zone renders as a skeleton at its mounted size, so the dialog eases to the right height.
function zipZone() {
  const head = "<p class='meta zhead'>patch.zip · 1 per shop · raises one payload<span class='stay'> for the rest of the run</span></p>";
  if (R.zipOpen) return "<div class='zipzone" + (use3d() ? " z3try'" : "'") + " id='zipZone'>" + head + (use3d() ? "<div class='z3' id='zip3d'><div class='z3stage'></div><p class='meta z3log'></p></div>" : '') + "<div class='zstage'>" + ZIP_SVG.replace("class='zip'", "class='zip open'")
    + "<p class='meta' id='zipNote'>" + R.zipOpen.length + ' payload patches · keep one</p></div><div class="zpicks">'
    + R.zipOpen.map(zipCard).join('') + '</div></div>';
  if (zipSold(R)) { // the kept patch stays on show; it flares once, right after the pick
    const kept = zipLast ? "<div class='zkept" + (zipJust ? ' flare' : '') + "'>" + zipLast + '</div>' : "<p class='meta'>patch installed</p>";
    zipJust = false;
    return "<div class='zipzone' id='zipZone'>" + head + kept + "<p class='meta zfoot'>the next patch.zip waits in the next shop</p></div>";
  }
  return "<div class='zipzone' id='zipZone'>" + head + "<div class='zstage'><button class='zipbtn' id='buyZip'" + (R.credits < ZIP_PRICE ? ' disabled' : '') + '>'
    + (style === 'glass' ? "<img class='zip zimg' src='" + import.meta.env.BASE_URL + "zip-case.png' alt=''>" : ZIP_SVG) // a still of the 3D case
    + "<span><b>patch.zip</b> · " + money(ZIP_PRICE) + "</span></button><p class='meta'>An encrypted archive with " + ZIP_PICKS + ' payload patches. Open it and keep one; some archives hold a +2 patch.</p></div></div>';
}
function wireZip() {
  zipTimers.forEach(clearTimeout);
  zipTimers = [];
  document.getElementById('buyZip')?.addEventListener('click', () => { if (buyZip(R)) { zipAnim = true; easeShop(() => showShop(false)); } });
  $('modalBox').querySelectorAll<HTMLElement>('[data-zip]').forEach((b) => { b.onclick = () => keepZip(+b.dataset.zip!); });
  const host = document.getElementById('zip3d');
  if (host && R.zipOpen) { // glass style: three.js loads lazily; if it or WebGL fails, the 2D archive takes over
    const anim = zipAnim, visit = R.seed + '/' + R.zipVisit;
    zipAnim = false;
    const fallback = () => { if (!host.isConnected) return; host.closest('.zipzone')!.classList.remove('z3try'); zipAnim = anim; unzipDom(); };
    import('./zip3d')
      .then((m) => m.mountZip3d(host, zipCards(), { opened: zipOpened === visit, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches, onOpen: () => { zipOpened = visit; }, onPick: keepZip }))
      .then((ok) => { if (!ok) fallback(); }, fallback);
    return;
  }
  unzipDom();
}
// The 2D unzip (classic style, or no WebGL).
function unzipDom() {
  if (!zipAnim || !R.zipOpen) return;
  zipAnim = false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Unzip: the zipper slides, the cards come out veiled in scrolling hex while their bars fill, then each one decrypts
  // in turn (its name from hex, then its details); a +2 card flares. The cards keep their size throughout. Skip ends it at once.
  const zone = $('zipZone'), zip = zone.querySelector('.zip')!, note = $('zipNote'), cards = [...zone.querySelectorAll<HTMLElement>('.pcard')];
  const final = note.textContent;
  const at = (ms: number, f: () => void) => zipTimers.push(window.setTimeout(f, ms));
  // Phones: the re-render scrolled the dialog to the top and the cards decrypt below the fold, so bring the archive up.
  if (matchMedia('(max-width: 720px)').matches) zone.scrollIntoView({ block: 'start' });
  const HEX = '0123456789ABCDEF', hexRow = () => Array.from({ length: 16 }, () => HEX[Math.floor(Math.random() * 16)]).join('');
  const reveal = (c: HTMLElement) => { c.classList.remove('enc', 'zhide'); c.querySelector('.phex')!.textContent = ''; };
  let noise = 0;
  const finish = () => {
    zipTimers.forEach(clearTimeout); zipTimers = []; clearInterval(noise);
    zip.classList.add('open'); note.textContent = final; cards.forEach(reveal); zone.querySelector('.zskip')?.remove();
  };
  zip.classList.remove('open');
  zip.classList.add('shake');
  note.textContent = 'decrypting patch.zip…';
  cards.forEach((c) => c.classList.add('zhide', 'enc'));
  zone.querySelector('.zstage')!.insertAdjacentHTML('beforeend', "<button class='btn zskip'>Skip ›</button>");
  const skip = zone.querySelector<HTMLElement>('.zskip')!;
  skip.onclick = (e) => { e.stopPropagation(); finish(); };
  skip.focus({ preventScroll: true });
  zone.addEventListener('click', (e) => { if (zipTimers.length && !(e.target as HTMLElement).closest('[data-zip]')) finish(); });
  noise = window.setInterval(() => cards.forEach((c) => { if (c.classList.contains('enc')) c.querySelector('.phex')!.textContent = [hexRow(), hexRow(), hexRow()].join('\n'); }), 70);
  zipTimers.push(noise);
  at(320, () => zip.classList.add('open'));
  // Each bar fills from the card's entrance until its turn to decrypt.
  cards.forEach((c, i) => at(500 + i * 120, () => { c.style.setProperty('--fill', 1000 + i * 330 + 'ms'); c.classList.remove('zhide'); }));
  cards.forEach((c, i) => at(1500 + i * 450, () => {
    reveal(c);
    decrypt(c.querySelector<HTMLElement>('.pname'));
    if (c.classList.contains('big')) c.classList.add('flare');
  }));
  at(1500 + cards.length * 450 + 300, finish);
}

// Selling the Co-processor with every slot full: pick the daemon that goes with it.
function showDrop() {
  showResult(true, '<h2>Drop a daemon</h2><p class="meta">The Co-processor takes a slot with it · sells for ' + money(sellValue('socket')) + ' · dropping is free</p>'
    + "<div class='dlist'>" + R.daemons.map((d, i) => card(d, i, 'button', daemonText(d), 'drop ›')).join('')
    + "</div><div class='row'><button class='btn' id='backShop'>Back</button></div>");
  $('modalBox').querySelectorAll<HTMLElement>('.dcard').forEach((b, i) => { b.onclick = () => { if (sell(R, 'socket', R.daemons[i])) showShop(false); }; });
  $('backShop').onclick = () => showShop(false);
  tilt($('modalBox'));
}

function showSwap(id: DaemonId) {
  showResult(true, '<h2>Swap out a daemon</h2><p class="meta">' + dmnName(id) + ' takes the freed slot · the rarer the daemon you drop, the more it costs · credits ' + money(R.credits) + '</p>'
    + "<div class='dlist'>" + R.daemons.map((d, i) => card(d, i, 'button', daemonText(d), R.credits < swapCost(d) ? 'need ' + money(swapCost(d)) : 'swap out · ' + money(swapCost(d)), R.credits < swapCost(d) ? ' poor' : '')).join('')
    + "</div><div class='row'><button class='btn' id='backOffer'>Back</button></div>");
  $('modalBox').querySelectorAll<HTMLElement>('.dcard').forEach((b, i) => { b.onclick = () => { if (swapDaemon(R, R.daemons[i], id)) showShop(); }; });
  $('backOffer').onclick = showOffer;
  tilt($('modalBox'));
}

// ICE the contract shows for a room: the boss rule from the start, a patch once its room has been entered.
// Company-wide ICE shows next to the company name instead.
const shownIce = (i: number) => roomIce(R, i).filter((id) => !COMPANIES[R.company].always?.includes(id) && ((id === R.ice && i === sections(R).length - 1)
  || sections(R)[i].ice?.includes(id)
  || R.patches.some((p) => p.ice === id && p.room === i && p.loop <= R.loop && revealed(R, p))));
const burnText = (n: number) => (n === Infinity ? 'locks for good' : 'locks for ' + n + (n > 1 ? ' moves' : ' move'));
const iceRule = (id: IceId, tag = 'ICE') => "<p class='iceRule'><b>" + tag + ' · ' + ICE[id].name + '</b> ' + ICE[id].text
  + (id === 'corruption' && burnOf(R) ? ' · now ' + burnText(burnOf(R)) : '') + '</p>';
// fresh: ICE shown in bold (new in this company).
const iceTags = (ids: IceId[], fresh: IceId[] = []) => ids.map((id) => "<i class='iceTag" + (fresh.includes(id) ? ' new' : '') + "' tabindex='0' data-tip='"
  + ICE[id].text + "'>" + ICE[id].name + '</i>').join("<span class='isep'>;</span> ");

// Contract carousel: one 3D card per company (logo front, rooms and ICE on the back). The next locked company shows in full,
// the slots after it stay classified.
// Entries are numbered in unlock order: "#2 Courier tablet".
const entryTitle = (co: Company, e: Entry) => '#' + (co.entries.indexOf(e) + 1) + ' ' + e.name;
const runName = () => (R.mode ? 'Rootkit · ' : '') + COMPANIES[R.company].name + ' · ' + entryTitle(COMPANIES[R.company], entryOf(R));
// What the entry changes, for its tag in the contract pane.
const entryTip = (e: Entry) => (e.traits.length ? e.traits.map((x) => '• ' + x).join('\n') : 'Standard entry: no changes.');
const entryLine = (e: Entry) => e.traits.join(' · ');
// Entry tiles under the carousel: open ones pick the run's entry, the next locked one shows in full, the one after stays classified.
const ENTRY_PICK = 'bypass:entry';
function pickedEntry(co: Company) {
  const open = entriesOpen(wins(co.id)), i = co.entries.findIndex((e) => e.id === load<Record<string, string>>(ENTRY_PICK)?.[co.id]);
  return co.entries[i > 0 && i < open ? i : 0];
}
function entryTiles(co: Company | undefined, i: number) {
  if (!co || !isOpen(i) || co.entries.length < 2) return '';
  const open = entriesOpen(wins(co.id)), pick = pickedEntry(co);
  return co.entries.map((e, k) => {
    if (k > open) return "<span class='btn etile locked'><b>???</b><small>classified</small></span>";
    const best = k < open ? bestRun(entryKey(co, e.id)) : undefined;
    const state = k >= open ? 'breach ' + entryTitle(co, co.entries[k - 1]) + ' to unlock' : !best ? 'open' : (best.won ? '✓ breached · ' : '') + 'best ' + best.data + DI;
    const tag = k < open ? 'button' : 'span';
    return '<' + tag + (k < open ? " data-entry='" + e.id + "'" : '') + " class='btn etile" + (k >= open ? ' locked' : e === pick ? ' sel' : '')
      + "'><b>" + entryTitle(co, e) + '</b><small>' + state + '</small>' + (e.traits.length ? "<span class='etxt'>" + e.traits.map((x) => '<i>•</i> ' + x).join('<br>') + '</span>' : '') + '</' + tag + '>';
  }).join('');
}
// Only a win on the newest open entry opens the next one (a chain); the first win also opens the next company.
function winUnlocks(co: Company, next: Company | undefined) {
  const first = !breached().includes(co.id), was = entriesOpen(wins(co.id));
  const now = co.entries.indexOf(entryOf(R)) === was - 1 ? entriesOpen(recordWin(co.id)) : was;
  const fresh = now > was ? co.entries[now - 1] : undefined;
  // Sudo: the Argus twist first, else the new entry, else what is next.
  const or = first && next ? ' Or try <em>' + next.name + '</em>.' : '';
  if (!(co.id === 'argus' && sudo('twist', { co: co.name }))
    && !(fresh && sudo(co.entries.indexOf(fresh) === 1 ? 'entry2' : 'entry3', { co: co.name, entry: entryTitle(co, fresh), then: or }, 'entry:' + co.id + '.' + fresh.id)))
    sudo('win', { co: co.name, then: first && next ? ' Next: <em>' + next.name + '</em>.' : " Go again; that record won't beat itself." });
  return (fresh ? "<p class='iceRule unlock'><b>Unlocked entry · " + entryTitle(co, fresh) + '</b> ' + entryLine(fresh) + '</p>' : '')
    + (first && next ? "<p class='iceRule unlock'><b>Unlocked · " + next.name + '</b> ' + next.text + '</p>' : '');
}
// Entries that ask for a choice before the first room (the boss ICE) get a dialog.
function startChoice() {
  if (!needsStartChoice(R)) return enterSection();
  const opts = COMPANIES[R.company].ice.map((id) => [id, ICE[id].name, ICE[id].text]);
  showResult(true, "<p class='meta'>" + runName() + "</p><h2>Pick the boss ICE</h2><div class='choice'>"
    + opts.map(([id, name, text]) => "<button class='btn' data-pick='" + id + "'><b>" + name + "</b><span class='meta'>" + text + '</span></button>').join('') + '</div>');
  for (const b of $('modalBox').querySelectorAll<HTMLElement>('[data-pick]'))
    b.onclick = () => { if (setBossIce(R, b.dataset.pick as IceId)) startChoice(); };
}
const isOpen = (i: number) => companyOpen(breached(runMode), i);
let firmAt = 0;
const firmCard = (co: Company | undefined, i: number) => {
  const face = (side: string, body: string) => "<div class='fface " + side + "'>" + body + '</div>';
  const need = COMPANIES[i - 1]?.name ?? '';
  const lock = "<span class='flock'>locked · breach " + need + ' to unlock</span>';
  const won = co && breached(runMode).includes(co.id) ? "<span class='fwon'>breached</span>" : '';
  const best = co && bestRun(runMode ? runMode + '/' + co.id : co.id);
  const front = co ? face('front', won + logo(co.id) + '<b>' + co.name + '</b><p>' + co.text + '</p>'
    + (best ? "<span class='fbest'>best " + best.data + DI + ' · ' + fmt(best.ms) + '</span>' : '') + (isOpen(i) ? "<span class='fhint'>details ›</span>" : lock))
    : face('front', logo() + '<b>??? ????????</b><p>Classified. Breach the previous contract to unlock.</p>');
  // ICE no earlier company had.
  const known = COMPANIES.slice(0, i).flatMap((c) => [...c.ice, ...c.patches, ...(c.always ?? [])]), fresh = co && i ? [...co.ice, ...co.patches].filter((id) => !known.includes(id)) : [];
  const deck = co ? newDeck(co).length : 0;
  const back = co ? face('back', '<b>' + co.name + "</b><table class='frooms'><tr><th>room</th><th>size</th><th>matrices</th><th>quota</th></tr>"
    + roomsOf(i).map((s) => '<tr><td>' + s.name + (s.ice ? ' ' + iceTags(s.ice) : '') + '</td><td>' + roomSize(s.size) + '</td><td>' + s.matrices + '</td><td>' + Math.round(baseQuota({ mode: runMode }, s.quota) / 5) * 5 + '</td></tr>').join('')
    + "</table><p class='meta'>" + LOOPS + ' iterations, quotas ×' + (runMode ? ROOTKIT_QUOTA.growth : QUOTA_GROWTH) + ' each</p>'
    + "<p class='meta'>deck: <b class='fdeck'>" + deck + '</b> codes, ' + deck / co.codes.length + ' of each</p>'
    + (co.always ? "<p class='meta'>in every room:<br>" + iceTags(co.always) + '</p>' : '')
    + "<p class='meta'>boss ICE, one per run:<br>" + iceTags(co.ice, fresh) + '</p>' + "<p class='meta'>patches between iterations:<br>" + iceTags(co.patches, fresh) + '</p>'
    + (fresh.length ? "<p class='meta'><span class='newkey'>bold</span> = new in this contract</p>" : '') + (won && !runMode ? "<button class='fhint fmap'>map ›</button>" : '') + (isOpen(i) ? '' : lock)) : '';
  return "<div class='fcard" + (!co ? ' locked' : isOpen(i) ? '' : ' sealed') + "' role='button' tabindex='0' aria-label='" + (co ? co.name : 'Locked contract') + "'><div class='ftilt'><div class='finner'>"
    + front + back + '</div></div></div>';
};
// Contract map of a breached company: every iteration's rooms with grown quotas; patches are rolled per run, so only their rule shows.
const patchNote = (l: number) => (!PATCH_COVER[l] ? 'no patches yet' : 'patches add ICE to ' + (PATCH_COVER[l] >= 1 ? 'every room' : '~' + PATCH_COVER[l] * 100 + '% of rooms')
  + (PATCH_DOUBLE[l] ? ', a second rule to ~1/' + Math.round(1 / PATCH_DOUBLE[l]) : ''));
function showMap(co: Company, seed: number, back: Mode) {
  const last = co.sections.length - 1;
  showResult(true, '<h2>' + co.name + " · map</h2><p class='meta'>" + (co.always ? 'every room: ' + iceTags(co.always) + '<br>' : '')
    + 'boss ICE, one per run: ' + iceTags(co.ice) + '<br>patch pool: ' + iceTags(co.patches) + '</p>'
    + Array.from({ length: LOOPS }, (_, l) => "<h3 class='mapIt'>iteration " + (l + 1) + " <span class='meta'>· " + patchNote(l) + "</span></h3><div class='steplist'>"
      + co.sections.map((sec, i) => "<div class='step done'><span class='sname'>" + sec.name + (i === last ? " <span class='mapBoss'>boss</span>" : '') + (sec.ice ? ' ' + iceTags(sec.ice) : '')
        + "</span><span class='squota'>quota " + Math.round((sec.quota * QUOTA_GROWTH ** l) / 5) * 5 + "</span><div class='boxes'>" + Array.from({ length: sec.matrices }, () => "<span class='box'>" + roomSize(sec.size) + '</span>').join('') + '</div></div>')
        .join("<span class='sarrow' aria-hidden='true'>›</span>") + '</div>').join('')
    + "<div class='row'><button class='btn' id='mapBack'>‹ Back</button></div>");
  $('mapBack').onclick = () => showCompanies(seed, back);
}

// Port rooms show both matrices: 5×5 ⇄ 5×5.
const roomSize = (z: Size) => rowsOf(z) + '×' + colsOf(z) + (z.ports ? (z.solo ? ' ⇄' : ' ⇄ ' + z.n + '×' + z.n) : '');

let runMode: 'rootkit' | undefined; // the mode picked for the next run
// Every run starts with a choice of mode; Rootkit shows as locked until the first five companies are breached.
function pickMode(seed: number, back: Mode) {
  runMode = undefined;
  R = newRunState(seed);
  dealMatrix();
  const got = ROOTKIT_NEEDS.filter((id) => breached().includes(id)), n = got.length, all = ROOTKIT_NEEDS.length;
  const next = ROOTKIT_NEEDS.find((id) => !got.includes(id)); // later companies stay secret, as in the carousel
  showResult(true, "<h2>Choose a mode</h2><div class='runModes'>"
    + "<button class='mode' id='modeContract'><b>Contract</b><span>Breach companies room by room with your own code deck: tickets from the shop upgrade, clone or shred its codes. Each company opens the next, each win opens a harder entry.</span></button>"
    + (n === all ? "<button class='mode' id='modeRootkit'><b>" + POLY_ICO + "Rootkit</b><span>The same companies, with your own server in the rack. Build a service from blocks and it runs on every matrix.</span></button>"
      : "<div class='mode locked' tabindex='0' role='group' aria-label='Rootkit, locked: " + n + ' of ' + all + " companies breached'><b>" + POLY_ICO + "rootkit.pkg</b><span>Locked. Breach the first five companies to install the second mode: your own server, running programs you build from blocks.</span><span class='inst'><i>" + '■'.repeat(n) + '</i>' + '□'.repeat(all - n)
        + ' ' + Math.round((n / all) * 100) + '% · ' + n + '/' + all + " payloads</span><span class='meta'>" + ROOTKIT_NEEDS.map((id) => (got.includes(id) ? "<em class='ok'>✓ " + id + '</em>' : id === next ? id : '???')).join(' · ') + '</span></div>'
        // shortcut: open to everyone while the mode is being tested, remove this tile before the release
        + "<button class='mode' id='modeRootkit'><b>" + POLY_ICO + "Rootkit · test</b><span>Open early for testing, with every company unlocked. Needs no breaches and unlocks nothing.</span></button>")
    + "</div><div class='row'><button class='btn' id='closeModes'>Close</button></div>");
  const close = () => setMode(back === 'run' ? 'daily' : back);
  $('closeModes').onclick = close;
  $('modeContract').onclick = () => showCompanies(seed, back);
  document.getElementById('modeRootkit')?.addEventListener('click', () => { runMode = 'rootkit'; showCompanies(seed, back); });
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
}

// Rootkit: the service editor in the dialog. Every change is saved with the run.
function editService(label: string, done: () => void, esc = false) {
  $('modal').onkeydown = null; // the dialog before it may still close on Esc
  showResult(true, editorHtml(label, rich));
  mountEditor($('modalBox'), {
    service: R.service!, cap: serverCap(R.items), ver: serverVer(R.items), codes: COMPANIES[R.company].codes, esc, rich, done,
    save: (s) => { R.service = s; if (cur) { cur.R.service = structuredClone(s); saveRun(cur); } },
  });
}
// A new Rootkit run opens the editor before its first room.
function startService() {
  checkpoint('service');
  editService('Start the run ›', startChoice);
}
// During a matrix the service can only be read.
function showService() {
  const regs = blocksOf(R.service!).filter((b) => BLOCKS[b.t].write).sort((a, b) => a.n! - b.n!);
  showResult(true, "<h2>night.service</h2><p class='meta'>cpu " + cpuOf(R.service!) + '% / ' + serverCap(R.items) + "% · edit it in the shop between rooms</p><ol class='svcRules'>"
    + (compileRules(R.service!).map((r) => "<li class='" + r.kind + "'>" + rich(r.text) + '</li>').join('') || "<li class='idle'>No programs yet.</li>") + '</ol>'
    + (regs.length ? "<p class='meta'>" + regs.map((b) => regName(b) + (BLOCKS[b.t].write === 'room' ? ' ▣ room' : ' ◇ matrix') + " <b class='svc'>" + +(M.svc?.vals[b.id] ?? 0) + '</b>').join(' · ') + '</p>' : '')
    + "<div class='row'><button class='btn' id='closeService'>Close</button></div>");
  const close = () => { hideResult(); focusGrid(); };
  $('closeService').onclick = close;
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
}

function showCompanies(seed: number, back: Mode) {
  R = newRunState(seed);
  dealMatrix();
  const n = COMPANIES.length;
  let at = firmAt;
  // Only the next company past the open ones is revealed.
  const shown = (i: number) => (i <= COMPANIES.findIndex((_, j) => !isOpen(j)) || isOpen(i) ? COMPANIES[i] : undefined);
  showResult(true, "<h2>Choose a target</h2><p class='meta'>" + (runMode ? 'rootkit · ' : '') + "one company per run · click a card for its rooms and ICE</p><div class='carousel'>"
    + COMPANIES.map((_, c) => firmCard(shown(c), c)).join('')
    + "<button class='cnav prev' id='cPrev' aria-label='Previous company'>‹</button><button class='cnav next' id='cNext' aria-label='Next company'>›</button></div>"
    + "<div class='row'>" + (import.meta.env.DEV ? "<button class='btn devbtn' id='devUnlock'>dev · " + (breached(runMode).length ? 'lock all' : 'unlock all') + '</button>' : '')
    + "<button class='btn' id='briefing'><span class='ibadge' aria-hidden='true'>i</span>Briefing</button><button class='btn' id='closeFirms'>‹ Modes</button><button class='btn go' id='startFirm'>Start contract ›</button></div>");
  document.getElementById('devUnlock')?.addEventListener('click', () => {
    const lock = breached(runMode).length > 0;
    setBreached(lock ? [] : COMPANIES.map((c) => c.id), runMode);
    setWins(lock ? {} : Object.fromEntries(COMPANIES.map((c) => [c.id, 2])));
    showCompanies(seed, back);
  });
  const close = () => pickMode(seed, back);
  $('closeFirms').onclick = close;
  $('briefing').onclick = () => showBriefing(seed, back);
  const cards = [...$('modalBox').querySelectorAll<HTMLElement>('.fcard')];
  const place = () => {
    cards.forEach((c, i) => {
      const o = i - at, a = Math.abs(o);
      c.style.transform = 'translateX(' + Math.sign(o) * (110 + a * 75) + 'px) translateZ(' + -a * 70 + 'px) rotateY(' + -Math.sign(o) * 28 + 'deg)';
      c.style.zIndex = String(10 - a);
      c.style.opacity = a > 2 ? '0' : String(1 - a * 0.3);
      c.classList.toggle('now', !o);
      if (o) c.classList.remove('flip');
    });
    ($('cPrev') as HTMLButtonElement).disabled = at === 0;
    ($('cNext') as HTMLButtonElement).disabled = at === n - 1;
    const start = $('startFirm') as HTMLButtonElement;
    start.disabled = !COMPANIES[firmAt] || !isOpen(firmAt);
    start.textContent = start.disabled ? 'Locked' : 'Choose ' + COMPANIES[firmAt].name + ' ›';
  };
  const go = (i: number) => { at = Math.max(0, Math.min(n - 1, i)); firmAt = at; place(); };
  // Drag or swipe sideways to turn the carousel; a drag never counts as a click.
  const car = $('modalBox').querySelector<HTMLElement>('.carousel')!;
  let dragX: number | null = null, dragged = false;
  car.onpointerdown = (e) => {
    dragged = false;
    dragX = (e.target as HTMLElement).closest('button') ? null : e.clientX;
  };
  car.addEventListener('pointermove', (e) => {
    if (dragX === null || !(e.buttons & 1)) { dragX = null; return; }
    if (Math.abs(e.clientX - dragX) < 120) return;
    go(at - Math.sign(e.clientX - dragX));
    dragX = e.clientX;
    dragged = true;
  });
  car.onpointerup = car.onpointerleave = () => { dragX = null; };
  // The tilted back face can let a click through to the card itself; find the map link by its layout box, which transforms leave alone.
  const overMap = (c: HTMLElement, e: MouseEvent) => {
    const m = c.querySelector<HTMLElement>('.fmap');
    if (!m || !c.classList.contains('flip')) return false;
    let x = 0, y = 0;
    for (let el: HTMLElement | null = m; el && el !== c; el = el.offsetParent as HTMLElement | null) { x += el.offsetLeft; y += el.offsetTop; }
    y -= m.closest<HTMLElement>('.fface')?.scrollTop ?? 0; // the back face scrolls on its own
    const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, pad = 8;
    return px > x - pad && px < x + m.offsetWidth + pad && py > y - pad && py < y + m.offsetHeight + pad;
  };
  const press = (c: HTMLElement, i: number, e?: MouseEvent) => {
    if (dragged) dragged = false;
    else if (i === at && e && overMap(c, e)) showMap(COMPANIES[i], seed, back);
    else if (i !== at) go(i);
    else if (!c.classList.contains('locked')) c.classList.toggle('flip');
  };
  cards.forEach((c, i) => {
    c.onclick = (e) => press(c, i, e);
    const map = c.querySelector<HTMLElement>('.fmap');
    if (map) map.onclick = (e) => { e.stopPropagation(); showMap(COMPANIES[i], seed, back); };
    c.onkeydown = (e) => { if (e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); press(c, i); } };
    const t = c.querySelector<HTMLElement>('.ftilt')!;
    c.onpointermove = (e) => {
      // Hover by the same layout box the click uses, so what lights up is what opens the map.
      const hot = overMap(c, e);
      c.querySelector('.fmap')?.classList.toggle('hot', hot);
      c.style.cursor = hot ? 'var(--hit)' : '';
      const r = c.getBoundingClientRect();
      t.style.transform = 'rotateX(' + (0.5 - (e.clientY - r.top) / r.height) * 14 + 'deg) rotateY(' + ((e.clientX - r.left) / r.width - 0.5) * 14 + 'deg)';
    };
    c.onpointerleave = () => { t.style.transform = ''; c.querySelector('.fmap')?.classList.remove('hot'); };
  });
  $('startFirm').onclick = () => {
    const co = COMPANIES[firmAt];
    if (runMode) { R = newRunState(seed, firmAt, undefined, runMode); return startService(); }
    if (co.entries.length > 1) return showEntries(seed, back);
    R = newRunState(seed, firmAt, co.entries[0].id);
    startChoice();
  };
  $('cPrev').onclick = () => go(at - 1);
  $('cNext').onclick = () => go(at + 1);
  $('modal').onkeydown = (e) => {
    if (e.key === 'ArrowLeft') go(at - 1);
    else if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'Escape') close();
  };
  place();
}

// Second step after the company carousel: pick the company's entry.
function showEntries(seed: number, back: Mode) {
  const co = COMPANIES[firmAt];
  showResult(true, '<h2>' + co.name + "</h2><p class='meta'>choose an entry · a win on the newest one opens the next</p><div class='entries big' id='entries'></div>"
    + "<div class='row'><button class='btn' id='backFirms'>‹ Companies</button><button class='btn go' id='startFirm'></button></div>");
  const draw = () => {
    $('entries').innerHTML = entryTiles(co, firmAt);
    $('startFirm').textContent = 'Start ' + entryTitle(co, pickedEntry(co)) + ' ›';
  };
  const backTo = () => showCompanies(seed, back);
  $('backFirms').onclick = backTo;
  $('startFirm').onclick = () => { R = newRunState(seed, firmAt, pickedEntry(co).id); startChoice(); };
  $('entries').onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.etile[data-entry]');
    if (!t) return;
    save(ENTRY_PICK, { ...load<Record<string, string>>(ENTRY_PICK), [co.id]: t.dataset.entry });
    draw();
  };
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') backTo(); };
  draw();
}

const newMatrix = () => { dealMatrix(); logHead(); checkpoint('matrix'); };

// Event log: a header per dealt matrix; a resumed intro deals the same matrix again, so a repeat is skipped.
function logHead() {
  const h = '── iteration ' + (R.loop + 1) + ' · ' + sections(R)[R.section].name + ' · matrix ' + (played(R) + 1) + ' ──';
  if (R.events?.at(-1) !== h) logEvent(R, h);
  sayService();
}
// Rootkit: prints what the service did since the last time; svc› for effects, svc: for notes.
function sayService() {
  for (const l of M.svc?.lines.splice(0) ?? []) logEvent(R, (l.dim ? 'svc: ' : 'svc› ') + l.text);
}
const note = (text: string) => { if (S.mode === 'run') logEvent(R, text); };
const toolName = (t: Tool) => ITEMS[(Object.keys(TOOLS) as ItemId[]).find((id) => TOOLS[id] === t)!].name;
const logHtml = () => "<pre class='termlog'>" + (R.events ?? []).map((e) => e.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('\n') + '</pre>';
// Shop, offer and patch screens lock the board, so they carry the log as a fold-out.

// Full run state as JSON, for balance study.
function exportRun(out: string, bill: Score) {
  const json = JSON.stringify({ at: new Date().toISOString(), company: COMPANIES[R.company].id, out, endWhy, lastBill: bill, run: R }, null, 1);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = 'bypass-run-' + COMPANIES[R.company].id + '-' + R.seed + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function showLog() {
  showResult(true, '<h2>Event log</h2>' + logHtml() + "<div class='row'><button class='btn' id='closeLog'>Close</button></div>");
  const pre = $('modalBox').querySelector('.termlog')!;
  pre.scrollTop = pre.scrollHeight;
  const close = () => { $('modal').onkeydown = null; hideResult(); focusGrid(); };
  $('closeLog').onclick = close;
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
}

function disconnect() {
  if (S.mode === 'run' && !canDisconnect(R)) return;
  logAct({ d: 1 });
  finish(score(S.run.buffer, S.puzzle.targets), true);
  render();
}

// First visit to run mode: what a run is, before the company carousel.
const BRIEFED = 'bypass:briefed';
function showBriefing(seed: number, back: Mode) {
  R = newRunState(seed);
  dealMatrix();
  showResult(true, "<p class='meta'>3:run · contract mode</p><h2>Briefing</h2><div class='brief'>" + hacker + '<div>'
    + "<p>You're a pentester: the good kind of hacker. Companies hire you to break in before someone worse does.</p>"
    + '<p>Each contract is a building. Breach it room by room, hitting every data quota, up to the <b>SOC</b>, where security waits with its ICE.</p>'
    + '<p>Clear the SOC and the company patches up and tries to stop you again: higher quotas, new ICE. Get through <b>' + LOOPS
    + ' iterations</b> and it is breached, and the next contract opens.</p>'
    + '<p>Every matrix is dealt from your <b>code deck</b>. Tickets in the shop upgrade its codes, clone them or shred them.</p>'
    + "<p class='meta'>Between rooms pick daemons and buy hardware. The late rooms are out of reach without a build.</p>"
    + "</div></div><div class='row'><button class='btn' id='closeBrief'>Close</button><button class='btn go' id='toTargets'>Show targets ›</button></div>");
  const close = () => setMode(back === 'run' ? 'daily' : back);
  $('closeBrief').onclick = close;
  $('toTargets').onclick = () => { save(BRIEFED, true); pickMode(seed, back); };
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('toTargets').focus();
  hackerFx($('modalBox').querySelector<SVGGElement>('.hk-fx')!);
}

// Codes rise off the laptop's corners at a steady beat, sides taking turns, and drift outward around the face, now and then
// glitching; stops once the art is gone.
function hackerFx(fx: SVGGElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const any = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
  // at: how far into its flight a code starts, so the first ones are already up when the briefing opens.
  let n = 0;
  const spawn = (at = 0) => {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', 'hk-hex');
    const side = n++ % 2 ? 1 : -1; // left or right of the face, never across it
    t.setAttribute('x', String(100 + side * rnd(30, 42) - 6));
    t.setAttribute('y', '150');
    t.textContent = any(CODES);
    fx.appendChild(t);
    // Narrow speed range so codes on one side don't catch up and overlap.
    const dx = side * rnd(30, 50), dy = rnd(-105, -125), ms = rnd(5200, 5800), o = rnd(0.75, 1);
    const a = t.animate([{ transform: 'translate(0,0)', opacity: 0 }, { opacity: o, offset: 0.12 }, { opacity: o, offset: 0.7 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 0 }], { duration: ms, easing: 'ease-out' });
    a.currentTime = at * ms;
    a.onfinish = () => t.remove();
  };
  // Every 8 ticks (~0.9 s) a new code; the opening ones are spread over the same beat, already in flight.
  for (let i = 6; i > 0; i--) spawn((i * 8 * 110) / 5500);
  let tick = 0;
  const id = setInterval(() => {
    if (!fx.isConnected) return clearInterval(id);
    if (++tick % 8 === 0) spawn();
    // Glitch: a random live code flips to another code, turns pink and jumps aside for a beat.
    const live = fx.children;
    if (live.length && Math.random() < 0.25) {
      const t = any([...live]) as SVGTextElement, code = t.textContent!;
      t.textContent = any(CODES);
      t.classList.add('glitch');
      t.setAttribute('dx', String(rnd(-4, 4)));
      setTimeout(() => { t.textContent = code; t.classList.remove('glitch'); t.removeAttribute('dx'); }, rnd(60, 160));
    }
  }, 110);
}

// Entering run mode with a saved run: resume it, or abandon it for the company carousel.
function loadState(sv: SavedRun) {
  R = structuredClone(sv.R);
  migratePayloads(R);
  if (R.mode) R.service = cleanService(R.service, COMPANIES[R.company].codes, serverVer(R.items));
}
function showResume(sv: SavedRun, seed: number, back: Mode) {
  loadState(sv);
  R.matrix = -1; // a throwaway board behind the dialog, not the saved one
  dealMatrix();
  const rooms = sections(R);
  showResult(true, "<p class='meta'>saved run</p><h2>Resume " + (R.mode ?? 'contract') + "</h2><p>" + runName() + ' · iteration ' + loopTag()
    + ' · ' + rooms[R.section].name + ' ' + (R.section + 1) + '/' + rooms.length + "</p><p class='meta'>credits " + money(R.credits) + '</p>' + owned()
    + "<div class='row'><button class='btn' id='closeResume'>Close</button><button class='btn' id='abandonRun'>Abandon</button>"
    + "<button class='btn go' id='resumeRun'>Resume ›</button></div>");
  const close = () => setMode(back === 'run' ? 'daily' : back);
  $('closeResume').onclick = close;
  $('abandonRun').onclick = () => { endSave(); pickMode(seed, back); };
  $('resumeRun').onclick = () => {
    try { resumeRun(sv); } catch { endSave(); pickMode(seed, back); }
  };
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
  $('resumeRun').focus();
}

function resumeRun(sv: SavedRun) {
  loadState(sv);
  if (sv.screen === 'intro') {
    while (R.events?.at(-1)?.startsWith('svc')) R.events.pop(); // dealt again, they are said again
    R.matrix--;
    return enterSection();
  }
  if (sv.screen !== 'matrix') {
    const keep = R.matrix;
    R.matrix = -1;
    dealMatrix();
    R.matrix = keep;
    return sv.screen === 'service' ? startService() : sv.screen === 'patch' ? showPatch() : sv.screen === 'offer' ? showOffer() : showShop(false);
  }
  // The checkpoint was taken after the deal; a save from before R.dealt counts back instead.
  if (R.dealt !== undefined) dealMatrix(R.dealt); else { R.matrix--; dealMatrix(); }
  if (M.svc) M.svc.lines = []; // already in the saved log
  cur = sv;
  replaying = true;
  S.dealing = false;
  try {
    for (const a of sv.log) {
      if ('r' in a) { armed = a.t ?? null; choose(a.r, a.c, !!a.a); } else if ('s' in a) doSplit(a.s, a.at); else if ('b' in a) doShift(a.b); else if ('w' in a) doRewind(); else if ('x' in a) useCharge(); else if ('m' in a) setMiner(R, a.m); else if ('k' in a) spendTicket(a.k, a.at, a.i); else disconnect();
    }
  } finally { replaying = false; }
}

// Section intro: the route so far, then the room's brief and terms; the matrix pours in on Breach.
function enterSection() {
  dealMatrix();
  logHead();
  checkpoint('intro');
  const rooms = sections(R);
  const sec = rooms[R.section];
  const at = (i: number) => (i < R.section ? ' done' : i === R.section ? ' now' : '');
  const route = rooms.map((s, i) => (i ? "<i class='link" + at(i) + "'></i>" : '') + "<span class='node" + at(i) + "'>" + s.name + '</span>').join('');
  showResult(true, "<p class='meta'>" + runName() + ' · iteration ' + loopTag() + ' · section ' + (R.section + 1) + '/' + rooms.length + '</p><h2>' + sec.name + "</h2><div class='route'>"
    + route + '</div><p>' + sec.brief + "</p><p class='meta'>" + roomSize(sec.size) + ' · ' + sec.matrices
    + (sec.matrices > 1 ? ' matrices' : ' matrix') + ' · quota ' + quota(R) + DI + '</p>'
    + roomIce(R).map((id) => iceRule(id, R.patches.some((p) => p.ice === id && p.room === R.section && p.loop === R.loop) ? 'PATCHED' : 'ICE')).join('')
    + (entryOf(R).traits.length ? "<p class='meta'>entry · <b>" + entryTitle(COMPANIES[R.company], entryOf(R)) + '</b>: ' + entryLine(entryOf(R)) + '</p>' : '')
    + "<div class='row'><button class='btn' id='breach'>Breach ›</button></div>");
  $('breach').onclick = () => {
    if (cur) { cur.screen = 'matrix'; saveRun(cur); }
    hideResult();
    pour();
  };
  // Sudo: at most one line per room; one-time lines first.
  const idle = sudoRun().idle = (sudoRun().idle ?? 0) + 1;
  void (sudo('intro') || (sudoSave().seen.includes('twist') && sudo('twist2'))
    || roomIce(R).some((id) => sudo('ice', { ice: ICE[id].name, gist: ICE_GIST[id] }, 'ice:' + id))
    || (idle > 4 && sudo('script')));
}

// Sudo speaks in run mode only; its budget lives in the run, one message per room (iteration.room).
const sudoRun = () => (R.sudo ??= { n: 0, room: '', used: [] });
const sudo = (id: SudoId, vars?: Record<string, string | number>, key?: string) =>
  S.mode === 'run' && say(sudoRun(), R.loop + '.' + R.section, id, vars, key);

// Sudo after a matrix: the run's end, else at most one comment on something worth it.
function sudoAfter(out: string, total: number, spare: number, goal: number, sc: number, disconnected: boolean) {
  if (out === 'lose') return void sudo('lose');
  if (out === 'win' || S.mode !== 'run') return; // winUnlocks speaks
  const sv = sudoSave(), prev = sv.best ?? 0;
  if (total > prev) setSudo({ ...sv, best: total });
  const cron = R.daemons.filter((d) => DAEMONS[d].family === 'Cron').map((d) => [d, Math.floor(R.stacks[d] ?? 0)] as const).sort((a, b) => b[1] - a[1])[0];
  const paint = Math.max(0, ...Object.values(R.paint ?? {}));
  void ((prev > 0 && total > prev && sudo('record', { n: total }))
    || (cron && cron[1] >= 5 && sudo('cron', { d: DAEMONS[cron[0]].name, n: cron[1] }))
    || (paint >= 50 && sudo('paint', { n: paint }))
    || ((out === 'section' || out === 'loop') && spare >= 0 && spare < goal * 0.1 && sudo('close', { n: spare }))
    || (!sc && !disconnected && sudo('whiff')));
}

// Header comms: Sudo's past messages and its on/off switch.
function showComms() {
  hideSudo(); // a live toast can sit over the dialog's buttons; its line is in the log anyway
  const close = () => { $('modal').onkeydown = null; hideResult(); focusGrid(); };
  const draw = () => {
    const off = !!sudoSave().off;
    showResult(true, "<h2>Comms</h2><p class='meta'>Sudo, your AI. It speaks rarely, in run mode only.</p>" + commsHtml()
      + "<div class='row'><button class='btn' id='sudoOff' aria-pressed='" + !off + "'>sudo: " + (off ? 'off' : 'on') + "</button><button class='btn' id='closeComms'>Close</button></div>");
    $('sudoOff').onclick = () => { setSudo({ ...sudoSave(), off: !off }); draw(); };
    $('closeComms').onclick = close;
  };
  $('modal').onkeydown = (e) => { if (e.key === 'Escape') close(); };
  draw();
}

// Snapshot: the moves of the saved board (picks and path items, from this matrix's action log), loaded as the replay's script.
const snapSteps = (log: Act[]): Step[] => {
  let last: Act | undefined;
  return log.flatMap((a): Step[] => ('r' in a ? ((last = a), [a.t ? [a.r, a.c, !!a.a, a.t] : [a.r, a.c, !!a.a]])
    : 'w' in a && last && 'r' in last ? [[last.r, last.c, false, 'rewind']] : []));
};
// Snapshot: the route of the saved board, loaded as the replay's script.
let snapPlan: Step[] | null = null;
function dealMatrix(seed?: number) {
  // Company look: its logo as a watermark under the matrix, its motif behind the contract.
  $('wmark').innerHTML = logo(COMPANIES[R.company].id);
  $('steps').dataset.co = COMPANIES[R.company].id;
  $('meta').textContent = 'Run ' + loopTag() + ' · ' + sections(R)[R.section].name + ' ' + (R.section + 1) + '/' + sections(R).length;
  ({ puzzle: S.puzzle, m: M } = dealBoard(seed ?? nextSeed(R), R));
  tOrder = [];
  armed = null;
  resetRun();
  if (snapPlan) { plan = snapPlan; planRun = S.run; planning = true; snapPlan = null; }
  if (M.bounty && R.matrix > 0) bonusIntro(M.bounty); // not on the throwaway board behind the resume dialog
}

// A bonus matrix opens with its objective flashed over the matrix; the banner glitches in, holds, and fades out.
function bonusIntro(id: BountyId) {
  const pane = $('grid').closest('.pane')!;
  pane.querySelector('.bintro')?.remove();
  pane.insertAdjacentHTML('beforeend', "<div class='bintro' aria-live='polite'><span class='bnt'>bonus objective</span><b>" + BOUNTIES[id].name
    + '</b><p>' + rich(BOUNTIES[id].text(runCtx())) + "</p><small>reward: pick 1 of 2 once the matrix is over</small><button class='btn'>Got it</button></div>");
  const el = pane.querySelector<HTMLElement>('.bintro')!;
  el.onclick = () => el.remove();
}

// A ready Rewind, pointed at, shows what it does: the cell it frees, the lane it returns to, the slot it adds.
function rewindPeek(on: boolean) {
  const [lr, lc] = S.run.path[S.run.path.length - 1], back = { ...S.run, ...M.back };
  document.querySelectorAll<HTMLElement>('#grid .cell').forEach((c) => {
    const r = +c.id[1], k = +c.id[2];
    c.classList.toggle('undo', on && r === lr && k === lc);
    c.classList.toggle('rwlane', on && inLane(back, r, k, S.puzzle));
  });
  $('buffer').querySelector('.ghost')?.remove();
  // Before Throttle's locked slot, where the new slot will sit.
  const lock = $('buffer').querySelector('.lock');
  if (on) (lock ?? $('buffer')).insertAdjacentHTML(lock ? 'beforebegin' : 'beforeend', "<div class='slot ghost' aria-hidden='true'></div>");
}

// scripted: a Rewind step of ./run, which goes on with its script.
function doRewind(scripted = false) {
  const last = S.run.path.at(-1);
  if (!rewind(B())) return;
  // By hand, the undone pick becomes the plan's first step.
  if (!scripted) {
    if (last) plan.unshift([last[0], last[1]]);
    stopPlan();
  }
  logAct({ w: 1 });
  note('Rewind · last pick undone');
  render();
}

function doShift(i: number) {
  logAct({ b: i });
  S.puzzle.targets[i] = rotateTarget(S.puzzle.targets[i]);
  note(toolName('shift') + ' · rotated target ' + S.puzzle.targets[i].join(' '));
  M.shifted = i;
  M.tools = true;
  armed = null; // a script can run; another click on the unit rotates again
  render();
}

function doSplit(i: number, at?: number) {
  logAct({ s: i, at });
  note(toolName('split') + ' · split target ' + S.puzzle.targets[i].join(' '));
  ({ targets: S.puzzle.targets, worth: M.worth } = splitTarget(S.puzzle.targets, M.worth, i, at));
  if (S.puzzle.targets.some((t) => t.length === 1)) sudo('split1');
  M.split = false;
  M.tools = true;
  armed = null;
  render();
}

function applyCross() {
  // A plain pick here: the lane you would move into lights up (through the partner on a port).
  const pb = planning ? planBoard().board : B();
  const next = cursor && !armed && !S.over && !S.dealing && !offer.length && (planning ? planOk : canPick)(pb, cursor[0], cursor[1]) ? nextLane(pb.run, cursor[0], cursor[1], S.puzzle) : undefined;
  document.querySelectorAll<HTMLElement>('#grid .cell:not(.void,.bare)').forEach((el) => {
    const r = +el.id[1], c = +el.id[2];
    const x = !!cursor && (r === cursor[0] || c === cursor[1]);
    el.style.setProperty('--d', x ? (Math.abs(r - cursor![0]) + Math.abs(c - cursor![1])) * 3 + 'ms' : '0ms');
    el.classList.toggle('x', x);
    el.classList.toggle('nx', !!next && inLane(next, r, c, S.puzzle));
  });
  // Daemon lines read "name now +add": what it gives so far, then what this pick adds (highlighted); a loss shows "now → 0".
  const rot = R.stacks.rotate ?? 0;
  const peek: (Preview | string)[] = !cursor || S.mode !== 'run' || !legal(cursor[0], cursor[1]) ? []
    : armed === 'wild' ? ['place ** here'] : armed === 'jump' ? ['bridge jump']
    : armed === 'loop' ? ['loopback: ' + S.puzzle.grid[cursor[0]][cursor[1]] + ' again']
    : [...movePreview(S.run.path, cursor, S.puzzle.grid.length, R.daemons, M.jumps, S.puzzle.ports, M.stay, S.puzzle.mask, S.puzzle.grid),
      ...(cellView(B(), cursor[0], cursor[1]).tags.includes('node') ? [{ name: 'data node', add: '+' + nodeData(R.items), kind: 'data' as const }] : []),
      ...(R.daemons.includes('rotate') && !S.run.path.length
        ? [{ id: 'rotate' as const, name: 'rotate', now: rot ? String(ROTATE_DATA * rot) : undefined, kind: 'data' as const,
          ...(cursor[1] === R.lastStart ? { add: '→ 0', note: 'same column' } : { add: '+' + ROTATE_DATA }) }] : [])];
  // Name in the daemon's family colour; numbers in their own colours: data blue, boost and multipliers pink.
  $('peek').innerHTML = peek.map((p) => {
    if (typeof p === 'string') return p;
    const v = p.kind === 'data' ? 'vd' : 'vm', loss = p.add.startsWith('→');
    return (p.id ? "<span class='pname c-" + DAEMONS[p.id].family.toLowerCase() + "'>" + p.name + '</span>' : "<span class='gname'>" + p.name + '</span>')
      + (p.now ? ' <span class=\'' + v + (loss ? ' gone' : '') + "'>" + p.now + '</span>' : '')
      + " <b class='" + v + (loss ? '' : ' add') + "'>" + p.add + (p.kind === 'data' ? DI_SM : '') + '</b>' + (p.note ? " <span class='note'>" + p.note + '</span>' : '');
  }).join(' · ');
  // Echo the code under the cursor in the codes targets still need: solid for a pick open right now, dotted for a
  // free cell off the lane (planning ahead) or a code already hit in an unfinished target. Done and failed targets stay quiet.
  const code = cursor && !S.over && !blackout() && !encrypted(cursor[0], cursor[1]) ? S.puzzle.grid[cursor[0]]?.[cursor[1]] : undefined;
  const open = !!code && code !== BLOCK && !isUsed(cursor![0], cursor![1]) && !burning(S.run, cursor![0], cursor![1]);
  const now = !!cursor && legal(cursor[0], cursor[1]);
  const run = S.mode === 'run'; // the other modes keep the plain echo
  // Dual cell: echo only the half under the mouse.
  const el = cursor && $('c' + cursor[0] + cursor[1]);
  const half = el?.querySelectorAll('.dh')[+el.classList.contains('hb')]?.textContent;
  document.querySelectorAll<HTMLElement>('#targets .codes span').forEach((s) => {
    const hit = s.classList.contains('hit');
    const m = !!code && (run ? (open || now) && !s.closest('.fail, .done') : now && !hit) && fits(half ?? code!, s.textContent ?? '');
    s.classList.toggle('peek', m && now && !hit);
    s.classList.toggle('far', m && (!now || hit));
  });
}

// Pointing at a target code outlines the free cells holding it; those in the current lane stand out.
function markCode(code?: string) {
  const bd = B(), dark = isBlackout(bd);
  document.querySelectorAll<HTMLElement>('#grid .cell').forEach((el) => {
    const r = +el.id[1], c = +el.id[2], g = S.puzzle.grid[r][c];
    const on = !!code && !S.over && !dark && !isEncrypted(bd, r, c) && g !== BLOCK && !isUsed(r, c) && !burning(S.run, r, c) && (fits(g, code) || altOf(S.puzzle, r, c) === code);
    el.classList.toggle('tpeek', on);
    el.classList.toggle('near', on && inLane(S.run, r, c, S.puzzle));
  });
  // The same code in every target, the hovered one included.
  document.querySelectorAll<HTMLElement>('#targets .codes span').forEach((sp) => sp.classList.toggle('tpeek', !!code && !dark && sp.textContent === code));
}

// Fraction of the current sprint matrix's time limit still left.
const stageLeft = () => (S.start && !S.over ? Math.max(0, 1 - (Date.now() - S.stageStart) / stages()[S.stage].ms) : 1);

function updateBar() {
  if (S.dealing) return;
  const left = stageLeft();
  const bar = $('timebar');
  (bar.firstElementChild as HTMLElement).style.width = left * 100 + '%';
  const low = S.mode === 'sprint' && !S.over && left < 0.3;
  bar.classList.toggle('low', low);
  $('grid').closest('.pane')!.classList.toggle('urgent', low);
}

function tick() {
  const el = document.getElementById('clock');
  if (el) el.textContent = clockText();
  updateBar();
  if (S.mode === 'sprint' && S.start && !S.over && !S.dealing && stageLeft() === 0) endSprint('Time out');
}

// The matrix "pours in" top to bottom (rows settle one after another); input stays blocked until it has settled.
const ROW_FRAMES = 2, FRAME_MS = 35;
let pourToken = 0;
function pour(done?: () => void) {
  S.dealing = true;
  render();
  const n = S.puzzle.grid.length;
  document.querySelectorAll<HTMLElement>('#grid .cell:not(.void,.bare)').forEach((el) =>
    scramble(el, el.textContent ?? '', 1 + +el.id[1] * ROW_FRAMES, 1, FRAME_MS));
  const token = ++pourToken;
  const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : (1 + (n - 1) * ROW_FRAMES + 3) * FRAME_MS + 40;
  setTimeout(() => {
    if (token !== pourToken) return; // a newer pour took over
    S.dealing = false;
    done?.();
    render();
    focusGrid();
  }, ms);
}

// Sprint: the overall clock keeps running; the matrix's own time limit starts once it has settled.
function nextStage() {
  S.stage++;
  if (S.stage === stages().length) return endSprint(null);
  S.puzzle = generate(stageSeed(S.seed, S.stage), stages()[S.stage]);
  S.run = newRun();
  doneSeen.clear();
  pour(() => { S.stageStart = Date.now(); });
}

const focusGrid = () => document.querySelector<HTMLElement>('.cell.ok')?.focus();

// A ticket from the stash; replayed from the save log like a pick.
function spendTicket(id: TicketId, at?: [number, number], i?: number) {
  if (!useTicket(B(), R, id, at, i)) return;
  tk = null;
  logAct({ k: id, at, i }); // undefined keys drop out of the JSON save
  note(ITEMS[id].name + ' ticket · ' + (at ? rowName(at[0]) + '·' + colName(at[1]) : 'buffer slot ' + (M.slots!.at(-1)!.i + 1) + ' marked'));
  render();
}

function choose(r: number, c: number, alt = false) {
  if (!legal(r, c)) return;
  // The planned pick clears its marker; an item keeps the plan (render trims it), any other pick drops it.
  const s0 = plan[0];
  if (s0?.[0] === r && s0[1] === c && !s0[2] === !alt && (s0[3] ?? null) === armed) plan.shift(); else { stopPlan(); if (!armed) plan = []; }
  logAct({ r, c, t: armed ?? undefined, a: alt ? 1 : undefined }); // undefined keys drop out of the JSON save
  const bd = B(), tool = armed, cell = rowName(r) + '·' + colName(c);
  const isUp = (t: string[]) => targetProgress(S.run.buffer, t, S.puzzle.l, false).done;
  const was = S.puzzle.targets.map(isUp);
  const placed = applyPick(bd, r, c, alt) === 'placed';
  armed = bd.armed;
  if (placed) note((tool ? toolName(tool) + ' · ' : '') + 'placed on ' + cell);
  else {
    const up = S.puzzle.targets.filter((t, i) => !was[i] && isUp(t));
    note('pick ' + cell + ' → ' + S.run.buffer.at(-1) + (tool ? ' [' + toolName(tool) + ']' : '') + up.map((t) => ' · upload ' + t.join(' ')).join(''));
  }
  sayService();
  if (placed) return render();
  document.querySelector('.bintro')?.remove();
  if (!S.start) { S.start = S.stageStart = Date.now(); S.timer = window.setInterval(tick, 31); }
  // A dead end ends the round right away.
  const stuck = isStuck(bd, S.mode === 'run');
  const more = hasMoves(bd);
  const done = keepsOpen(bd) ? false : more ? score(S.run.buffer, S.puzzle.targets) === S.puzzle.targets.length : isFinished(S.run, S.puzzle);
  if (done || stuck) {
    const sc = score(S.run.buffer, S.puzzle.targets);
    if (S.mode === 'sprint') {
      if (sc < S.puzzle.targets.length) endSprint('Locked out');
      else if (S.stage === stages().length - 1) nextStage(); // last matrix: stop the clock right away
      else {
        // Let the final pick flash and the upload effect play before the next matrix pours in.
        S.dealing = true;
        render();
        const token = ++pourToken;
        setTimeout(() => { if (token === pourToken) nextStage(); }, 300);
      }
      document.getElementById('c' + r + c)?.classList.add('flash');
      return;
    }
    const tools = [M.jump && 'Bridge', M.loop && 'Loopback'].filter(Boolean);
    endWhy = sc === S.puzzle.targets.length ? '' : S.run.buffer.length >= S.puzzle.l ? 'buffer full'
      : stuck ? 'no target left in reach' + (tools.length ? ', not even with ' + tools.join(' or ') : '') : 'no legal pick left';
    finish(sc);
  }
  const hadFocus = document.activeElement?.classList.contains('cell');
  render();
  if (!scripting) document.getElementById('c' + r + c)?.classList.add('flash');
  if (hadFocus) nearestPickable(r, c)?.focus();
}

// Closest pickable cell to (r, c); ties go to the earlier cell in reading order.
function nearestPickable(r: number, c: number): HTMLElement | null {
  let best: HTMLElement | null = null, bestD = Infinity;
  document.querySelectorAll<HTMLElement>('.cell.ok').forEach((el) => {
    const d = Math.abs(+el.id[1] - r) + Math.abs(+el.id[2] - c);
    if (d < bestD) { best = el; bestD = d; }
  });
  return best;
}

// Burner SIM: a spent ×2 charge goes back, the matrix is dealt again.
function burnSim() {
  if (M.charge) { R.charges = (R.charges ?? 0) + 1; logEvent(R, '×2 data charge returned (Burner SIM)'); }
  note('Burner SIM · matrix dealt again');
  restartMatrix(R);
  newMatrix();
}

function useCharge() {
  if (M.charge || !R.charges || S.over) return;
  R.charges--;
  M.charge = true;
  logAct({ x: 1 });
  note('×2 data charge spent');
  render();
}

function stopClock() {
  S.over = true;
  S.elapsed = Date.now() - S.start;
  clearInterval(S.timer);
}

function finish(sc: number, disconnected = false) {
  stopClock();
  const win = sc === S.puzzle.targets.length;
  let html: string;
  if (S.mode === 'daily') {
    if (win || S.tries >= MAX_TRIES) {
      const rec: DailyRecord = { score: sc, tries: S.tries, time: S.elapsed };
      save(dailyKey(), rec);
      html = resultHtml(rec);
    } else {
      save(TRIES, { day: S.day, n: S.tries + 1 });
      const left = MAX_TRIES - S.tries;
      html = '<h2>' + sc + "/3 uploaded</h2><p>" + left + ' ' + (left === 1 ? 'try' : 'tries')
        + " left on today's matrix.</p><div class='row'><button class='btn' id='retry'>Try again</button></div>";
    }
  } else if (S.mode === 'run') {
    R.ms = (R.ms ?? 0) + S.elapsed;
    const goal = quota(R), before = R.data, room = sections(R)[R.section].name;
    const full = S.puzzle.targets.every((t) => contains(S.run.buffer, t));
    endService(B(), disconnected);
    sayService();
    // A matrix the service kept open was already complete, so stopping it is not a Disconnect for the daemons.
    disconnected &&= !keepsOpen(B());
    const { score: bill, met, out } = finishMatrix(R, runCtx(), disconnected);
    lastBill = bill;
    const snapOk = out === 'continue' && canSnapshot(R, full);
    if (out === 'win' || out === 'lose') endSave();
    const co = COMPANIES[R.company], next = COMPANIES[R.company + 1];
    const line = ([why, n]: [string, number]) => "<p class='meta'>" + (n ? money(n, '+') + ' · ' : '') + why + '</p>';
    // A met bonus waits on the summary until its reward is rolled; the way on stays locked until then.
    const claim = met && (out === 'continue' || out === 'section' || out === 'loop');
    const bonus = !M.bounty ? '' : claim
      ? "<div class='bounty met breward'><span class='bnt'>bonus met</span><b>" + BOUNTIES[M.bounty].name + "</b><div class='bslots'>" + "<button class='btn bslot' disabled><span class='bface q'><b>?</b></span></button>".repeat(2)
        + "</div><button class='btn go' id='claim'>Roll reward</button></div>"
      : "<p class='meta'>bonus " + (met ? 'met' : 'missed') + ' · ' + BOUNTIES[M.bounty].name + '</p>';
    const cpl = compileOf(bill, true);
    const credits = R.earned.map(line).join('') + (cpl?.up ? "<p class='meta cplup'>▲ Compiler · " + payFile(cpl.id) + ' is now Lv' + payBase(R, cpl.id) + '</p>' : '') + bonus
      + (out !== 'win' ? '' : !R.mode ? winUnlocks(co, next) : recordBreach(co.id, R.mode) && next ? "<p class='iceRule unlock'><b>Unlocked · " + next.name + '</b> ' + next.text + '</p>' : '');
    const btn = (id: string, label: string, cls = 'go') => "<div class='row'><button class='btn' id='viewMatrix'>View matrix</button>" + SUM_CATALOG + "<button class='btn " + cls + "' id='" + id + "'" + (claim ? ' disabled' : '') + '>' + label + '</button></div>';
    showResult(out !== 'lose' && (out !== 'continue' || bill.total > 0), out === 'continue'
      ? matrixSummary(bill, credits) + btn('runNext', 'Next matrix ›').replace("<button class='btn go'", (snapOk
        ? "<button class='btn' id='runSnap' data-tip='Snapshot: the next matrix is this board again, with your route as its script. Once per room.'" + (claim ? ' disabled' : '') + '>Snapshot · replay this board ›</button>' : '') + (canExitRoom(R)
        ? "<button class='btn' id='runExit' data-tip='Quota met: leave now and skip the rest of this room. +$" + exitCredit(R) + " per skipped matrix" + (R.roomFull ? ' (after a full)' : ', $' + EXIT_FULL_CREDIT + ' after a full') + ".'"
          + (claim ? ' disabled' : '') + '>Exit room · ' + money(exitCredit(R) * (sections(R)[R.section].matrices - played(R)), '+') + ' ›</button>' : '') + "<button class='btn go'")
      : out === 'section' || out === 'loop' ? roomSummary(bill, credits) + btn(out === 'loop' ? 'runLoop' : 'runSection', out === 'loop' ? 'Patch notes ›' : 'Exit room ›', 'go exit')
        : runSummary(out === 'win', bill, credits) + btn('runNew', 'New run').replace('</div>', "<button class='btn' id='shareRun'>Copy result</button><button class='btn' id='exportLog'>Export log</button>"
          + (out === 'win' ? "<button class='btn go' id='runEndless' data-tip='Go on past the last iteration: quotas keep growing, new ICE keeps coming, the run ends at the first failed room. The win is already yours.'>Endless ›</button>" : '') + '</div>'));
    if (out === 'win' || out === 'lose') {
      $('exportLog').onclick = () => exportRun(out, bill);
      const txt = runShareText(out === 'win' || !!R.endless);
      wireCopy('shareRun', () => txt);
    }
    if (claim) $('claim').onclick = () => rollReward(M.bounty!, M.rewards);
    document.getElementById('runSnap')?.addEventListener('click', () => {
      snapPlan = cur ? snapSteps(cur.log) : replayRoute(B());
      takeSnapshot(R, R.dealt!);
      hideResult();
      newMatrix();
    });
    if (hold) { $('modal').hidden = true; hold.push(() => playBill(bill, room, before, goal)); } else playBill(bill, room, before, goal);
    sudoAfter(out, bill.total, before + bill.total - goal, goal, sc, disconnected);
    return;
  } else {
    const c = settle(win);
    html = '<h2>' + (win ? 'Access granted' : sc + '/3 uploaded') + '</h2><p>Time ' + fmt(S.elapsed) + '</p>' + c.info
      + "<div class='row'><button class='btn' id='again'>Retry this one</button><button class='btn' id='next'>New matrix</button>"
      + CHALLENGE_BTN + '</div>';
    showResult(win, html);
    return wireChallenge(c.first);
  }
  showResult(win, html);
}

// What a reward shows in its slot: a title and a line. Both fit the slot's fixed height on a phone.
const rewardFace = (id: RewardId): [string, string] => {
  if (id === 'patch') { const [p, n] = rewardPatch(R); return ['+' + n + ' Lv', payFile(p) + ', most played']; }
  return {
    cash: ['+$' + BOUNTY_CREDITS, 'credits right away'], rerolls: [BOUNTY_REROLLS + ' rerolls', 'free, in the shop'], stack: ['+' + BOUNTY_STACKS + ' stacks', 'on every streak daemon'],
    legend: [rewardText(R, id) === REWARDS.legend ? 'Legendary' : 'Rarest left', 'in the next daemon offer'], double: ['×2 data', 'charge for a later matrix'],
    tickets: [BOUNTY_TICKETS + ' tickets', 'you choose both'],
  }[id] as [string, string];
};
const TICKET_IDS = (Object.keys(ITEMS) as ItemId[]).filter((id) => 'ticket' in ITEMS[id]) as TicketId[];
// A small deck of tickets; the top one keeps changing.
const ticketDeck = () => "<span class='tdeck'><i></i><i></i>" + TICKET_IDS.map((id, i) => "<span style='--i:" + i + "'>" + gear(id) + '</span>').join('') + '</span>';
const bface = (id: RewardId) => { const [t, s] = rewardFace(id); return "<span class='bface'>" + (id === 'tickets' ? ticketDeck() : '') + '<b>' + t + '</b><small>' + s + '</small></span>'; };

// Two reels run through the rewards and stop one after the other on the two the matrix seed drew; the player takes one,
// which pays it and frees the way on.
function rollReward(bounty: BountyId, picks: RewardId[]) {
  // The bonus row, not the dialog: the catalog may be open over a detached summary when a reel lands.
  const btn = $('claim') as HTMLButtonElement, slots = [...btn.parentElement!.querySelectorAll<HTMLButtonElement>('.bslot')];
  const pool = [...new Set([...(Object.keys(REWARDS) as RewardId[]).filter((id) => id !== 'stack' && id !== 'tickets'), ...picks])];
  btn.disabled = true;
  btn.textContent = 'rolling…';
  const take = (slot: HTMLElement, id: RewardId, tickets?: TicketId[]) => {
    const got = claimReward(R, bounty, id, tickets);
    slots.forEach((b) => { b.disabled = true; b.classList.add(b === slot ? 'taken' : 'lost'); });
    btn.textContent = (tickets ? tickets.map((t) => ITEMS[t].name).join(' + ') : rewardFace(got)[0]) + ' taken';
    $('modalBox').querySelectorAll<HTMLButtonElement>('.row .btn').forEach((x) => { x.disabled = false; });
  };
  const land = (i: number) => {
    const b = slots[i];
    b.innerHTML = bface(picks[i]);
    b.classList.remove('rolling');
    b.classList.add('landed');
    if (i < slots.length - 1) return;
    btn.textContent = 'pick one';
    slots.forEach((x, j) => {
      x.disabled = false;
      x.onclick = () => (picks[j] === 'tickets' ? chooseTickets((t) => take(x, 'tickets', t)) : take(x, picks[j]));
    });
  };
  slots.forEach((b, i) => {
    const n = 10 + i * 6, ms = still() ? 0 : 850 + i * 550;
    if (ms) {
      b.classList.add('rolling');
      b.innerHTML = "<span class='bstrip' style='--n:" + n + ';--ms:' + ms + "ms'>" + Array.from({ length: n }, (_, k) => bface(pool[(k + i * 2) % pool.length])).join('') + bface(picks[i]) + '</span>';
    }
    setTimeout(land, ms, i);
  });
}

// The ticket reward: pick both from all tickets, two of a kind too. Back returns to the two rewards; nothing is paid before Take.
function chooseTickets(done: (t: TicketId[]) => void) {
  const box = $('modalBox'), kept = [...box.childNodes], got: TicketId[] = [];
  const back = () => box.replaceChildren(...kept);
  box.innerHTML = '<h2>Choose ' + BOUNTY_TICKETS + " tickets</h2><div class='tkgot'></div><div class='catbody'><div class='wares'>" + TICKET_IDS.map((id) => ware(id, 'button', 'add')).join('')
    + "</div></div><div class='row'><button class='btn' id='tkBack'>‹ Back</button><button class='btn go' id='tkTake'>Take tickets</button></div>";
  const sync = () => {
    box.querySelector('.tkgot')!.innerHTML = Array.from({ length: BOUNTY_TICKETS }, (_, i) => (got[i]
      ? "<button class='tkt' aria-label='Remove " + ITEMS[got[i]].name + "'>" + gear(got[i]) + '</button>' : '<span>ticket ' + (i + 1) + '</span>')).join('');
    box.querySelectorAll<HTMLElement>('.tkgot .tkt').forEach((b, i) => { b.onclick = () => { got.splice(i, 1); sync(); }; });
    const full = got.length === BOUNTY_TICKETS;
    box.querySelectorAll<HTMLButtonElement>('.ware').forEach((b) => { b.disabled = full; });
    ($('tkTake') as HTMLButtonElement).disabled = !full;
  };
  box.querySelectorAll<HTMLElement>('.ware').forEach((b, i) => { b.onclick = () => { got.push(TICKET_IDS[i]); sync(); }; });
  $('tkBack').onclick = back;
  $('tkTake').onclick = () => { back(); done(got); };
  sync();
  box.querySelector<HTMLElement>('.ware')!.focus({ preventScroll: true });
}

// The first completion of a matrix or sprint counts (for links and records); losses aren't saved, so you can keep
// trying until you clear it, and replays after a clear are practice.
function settle(win: boolean) {
  const id = challengeKind() + '.' + S.seed;
  const official = win && recordFirst(id, S.elapsed);
  const first = firstResult(id) ?? null;
  let info = official || first === null ? '' : "<p class='meta'>Practice run · your first clear (" + fmt(first) + ') counts</p>';
  if (S.challenge) info += '<p>Their time ' + fmt(S.challenge) + (first !== null && first < S.challenge ? ' · you win' : '') + '</p>';
  return { official, first, info };
}

function showPlayed(first: number) {
  S.over = true;
  render();
  const vs = S.challenge ? '<p>Their time ' + fmt(S.challenge) + (first < S.challenge ? ' · you win' : '') + '</p>' : '';
  const again = S.mode === 'sprint' ? "<button class='btn' id='sprintAgain'>Sprint again</button>" : "<button class='btn' id='next'>New matrix</button>";
  showResult(true, '<h2>Already bypassed</h2><p>Your time ' + fmt(first) + '</p>' + vs
    + "<div class='row'>" + again + CHALLENGE_BTN + '</div>');
  wireChallenge(first);
}

const CHALLENGE_BTN ="<button class='btn' id='challenge'>Challenge a friend</button>";

function wireChallenge(first: number | null) {
  const what = S.mode === 'sprint' ? 'this ' + S.sprintLen + '-matrix sprint' : 'this matrix';
  const code = challengeCode(challengeKind(), S.seed, first);
  wireCopy('challenge', () => 'Can you bypass ' + what + (first !== null ? ' in under ' + fmt(first) : '') + '?\nPaste code ' + code + ' in Rootrun ' + (S.mode === 'sprint' ? 'sprint' : 'training') + siteLine());
}

// failure: null when all matrices were cleared, otherwise the reason the run ended.
function endSprint(failure: string | null) {
  stopClock();
  render();
  const c = settle(!failure);
  const row = "<div class='row'><button class='btn' id='sprintAgain'>Sprint again</button>" + CHALLENGE_BTN + '</div>';
  if (failure) {
    const retry = "<button class='btn' id='retrySprint'>Retry this sprint</button>";
    showResult(false, '<h2>' + failure + '</h2><p>Matrix ' + (S.stage + 1) + '/' + stages().length + ' · ' + fmt(S.elapsed) + '</p>' + c.info
      + row.replace("<div class='row'>", "<div class='row'>" + retry));
  } else {
    const prev = load<number>(sprintBestKey());
    const best = c.official && (!prev || S.elapsed < prev) ? S.elapsed : prev;
    if (best !== prev) save(sprintBestKey(), best);
    $('meta').textContent = sprintMeta();
    showResult(true, '<h2>Bypassed in ' + fmt(S.elapsed) + '</h2><p>Best ' + (best ? fmt(best) : '—') + (c.official && best === S.elapsed ? ' · new record' : '')
      + '</p>' + c.info + row);
  }
  wireChallenge(c.first);
}

const sprintMeta = () => {
  const best = load<number>(sprintBestKey());
  return 'Sprint · ' + stages().length + ' matrices · best ' + (best ? fmt(best) : '—');
};

// Public game page for shared results, set only in the itch build (.env.itch, kept out of git); the page's own URL would be itch's iframe.
const SITE: string = import.meta.env.VITE_SITE ?? '';
const siteLine = () => (SITE ? '\n' + SITE : '');

const dailyNo = () => String(dayNumber(new Date(S.day))).padStart(3, '0');
function shareText(rec: DailyRecord) {
  const bars = '🟩'.repeat(rec.score) + '⬛'.repeat(3 - rec.score);
  return 'ROOTRUN #' + dailyNo() + '\n'
    + bars + ' ' + rec.score + '/3 · try ' + rec.tries + '/' + MAX_TRIES + ' · ' + fmt(rec.time) + siteLine();
}

const runShareText = (won: boolean) => 'ROOTRUN · ' + runName() + (won ? ' ✅' : ' ❌') + '\n' + shareSquares(R).join('\n')
  + '\n' + (R.total ?? 0) + ' data · ' + fmt(R.ms ?? 0) + ' · best ' + (R.best ?? 0) + siteLine();

const resultHtml = (rec: DailyRecord) =>
  '<h2>' + (rec.score === 3 ? 'Access granted' : 'Locked out') + "</h2><pre id='shareTxt'>" + shareText(rec)
  + "</pre><div class='row'><button class='btn' id='share'>Copy result</button><button class='btn' id='toTrain'>Play training</button></div><p class='meta'>New matrix tomorrow.</p>";

function wireCopy(id: string, text: () => string) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.onclick = async () => {
    const txt = text();
    try {
      await navigator.clipboard.writeText(txt);
      btn.textContent = 'Copied';
    } catch {
      let ta = document.getElementById('copyFallback') as HTMLTextAreaElement | null;
      if (!ta) { ta = document.createElement('textarea'); ta.id = 'copyFallback'; (btn.closest('.result') ?? $('result')).appendChild(ta); }
      ta.value = txt;
      ta.select();
      // Clipboard API is blocked in itch's iframe; the old copy command still works there. On failure the text stays selected.
      if (document.execCommand('copy')) { btn.textContent = 'Copied'; ta.remove(); }
    }
  };
}

// The matrix bill plays out step by step: a big tally (data × mult = total) starts at zero and each bill row, as it
// slides in, adds its part; then the room line under it fills. The finish heats up with how far the matrix alone goes
// past the room quota (½, 1×, 2×). A click anywhere in the dialog skips to the end.
function playBill(sc: Score, room: string, before: number, goal: number) {
  const box = $('modalBox'), bill = box.querySelector<HTMLTableElement>('table.calc');
  if (!bill) return;
  const total = sc.total, after = before + total, ratio = total / goal;
  const heat = ratio >= 2 ? 3 : ratio >= 1 ? 2 : ratio >= 0.5 ? 1 : 0;
  bill.insertAdjacentHTML('beforebegin', "<div class='btally'><div class='tf'><span class='td'>0</span>" + DI_SM + "<i>×</i><span class='tm'>1</span><i>=</i><b class='tt'>0</b></div>"
    + "<div class='troom'><span>" + room + "</span> <b class='trv'>" + before + '</b> / ' + goal + "<i class='tbar'><i class='tfill'></i></i></div><div class='tstamp'></div></div>");
  const tally = box.querySelector<HTMLElement>('.btally')!, q = (s: string) => tally.querySelector<HTMLElement>(s)!;
  const [td, tm, tt, trv, fill, stamp] = ['.td', '.tm', '.tt', '.trv', '.tfill', '.tstamp'].map(q);
  const rows = [...bill.rows];
  // One step per bill row, in billHtml's order: targets, payload, daemons, items, service, ICE, charge, then the sum.
  const fx: Effect[] = [{ flat: sc.base }, ...(sc.pay ? [sc.pay[2]] : []), ...sc.fired.map((f) => f[1]), ...sc.gear.map((g) => g[1]), ...(sc.deck ? [sc.deck] : []), ...(sc.svc ? [sc.svc] : []), ...sc.ice.map((i) => i[1]), ...(sc.charge ? [{ mult: 2 }] : [])];
  let data = 0, boost = 0, mult = 1, done = false;
  // Each number keeps the width of its widest step, so counting up never shifts the line.
  const w = [0, 0, 0];
  fx.forEach((e) => { data += e.flat ?? 0; boost += e.boost ?? 0; mult *= e.mult ?? 1; [data, num((1 + boost) * mult), Math.floor(data * (1 + boost) * mult)].forEach((v, i) => { w[i] = Math.max(w[i], String(v).length); }); });
  [td, tm, tt].forEach((el, i) => { el.style.minWidth = w[i] + 'ch'; });
  // Big scores on phones: shrink the formula until its widest state fits the box.
  const tf = q('.tf');
  for (let fs = parseFloat(getComputedStyle(tf).fontSize); tf.scrollWidth > tf.clientWidth && fs > 14;) tf.style.fontSize = --fs + 'px';
  trv.style.minWidth = String(after).length + 'ch';
  data = 0; boost = 0; mult = 1;
  const timers: number[] = [];
  const fmtM = (m: number) => num(m);
  const roll = (el: HTMLElement, from: number, to: number, ms: number, show = (n: number) => String(Math.round(n))) => {
    const t0 = performance.now();
    const f = (t: number) => {
      if (done) return;
      const p = Math.min(1, (t - t0) / ms);
      el.textContent = show(from + (to - from) * (1 - (1 - p) ** 3));
      if (p < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  };
  const restart = (el: HTMLElement, c: string) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };
  const glyph = () => '0123456789ABCDEF'[Math.floor(Math.random() * 16)];
  const setRoom = (v: number) => {
    trv.textContent = String(Math.round(v));
    fill.style.width = Math.min(100, (v / goal) * 100) + '%';
    tally.classList.toggle('over', v >= goal);
  };
  // The total decodes like a cracked code: digits scramble and settle left to right (slow), or the whole number
  // scrambles and settles at once (quick, for the idle bursts). No flash on settling.
  const decode = (v: string, quick: boolean, then: () => void) => {
    tt.innerHTML = [...v].map(() => '<span>0</span>').join('');
    const sp = [...tt.children] as HTMLElement[];
    const at = (i: number) => (quick ? 7 : 6 + i * 4);
    let t = 0;
    const iv = window.setInterval(() => {
      t++;
      sp.forEach((s, i) => { s.textContent = t >= at(i) ? v[i] : glyph(); });
      if (t >= at(v.length - 1)) { clearInterval(iv); tt.textContent = v; then(); }
    }, 40);
  };
  // Overload: on top of the steady subtle glitch, a tear every 1.5–4 s for as long as the dialog is open.
  const idle = (v: string) => window.setTimeout(() => {
    if (!tally.isConnected) return;
    restart(tt, 'b-tear');
    idle(v);
  }, 1500 + Math.random() * 2500);
  const finish = () => {
    if (heat) tally.classList.add('heat' + heat);
    tally.classList.toggle('clear', after >= goal);
    tt.dataset.t = String(total);
    if (heat < 2) return;
    stamp.textContent = heat === 3 ? 'critical overload ×' + ratio.toFixed(1) : 'overload';
    // The final decode ends on a tear instead of a flash.
    decode(String(total), false, () => { restart(tt, 'b-tear'); tt.classList.add('unstable'); idle(String(total)); });
  };
  const end = () => {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    rows.forEach((r) => r.classList.remove('pre'));
    td.textContent = String(sc.base + sc.flat);
    tm.textContent = fmtM((1 + sc.boost) * sc.mult);
    tt.textContent = String(total);
    setRoom(after);
    finish();
  };
  rows.forEach((r) => r.classList.add('pre'));
  setRoom(before);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return end();
  const STEP = 420;
  fx.forEach((e, i) => timers.push(window.setTimeout(() => {
    rows[i]?.classList.remove('pre');
    const d0 = data, m0 = (1 + boost) * mult, t0 = Math.floor(d0 * m0);
    data += e.flat ?? 0;
    boost += e.boost ?? 0;
    mult *= e.mult ?? 1;
    const m1 = (1 + boost) * mult, t1 = Math.floor(data * m1);
    if (data !== d0) {
      roll(td, d0, data, 260);
      // A big add (20+) flickers the number; every add floats its +N above it.
      restart(td, Math.abs(data - d0) >= 20 ? 'dflick' : 'bump');
      td.insertAdjacentHTML('beforeend', "<i class='dpop'>" + (data > d0 ? '+' : '') + (data - d0) + '</i>');
    }
    if (m1 !== m0) {
      tm.textContent = fmtM(m1);
      tm.classList.remove('unstable');
      restart(tm, 'bump');
      if (m1 >= 4) timers.push(window.setTimeout(() => tm.classList.add('unstable'), 500));
    }
    roll(tt, t0, t1, 300);
    restart(tt, 'bump');
  }, 200 + i * STEP)));
  const sumAt = 200 + fx.length * STEP;
  timers.push(window.setTimeout(() => {
    rows.forEach((r) => r.classList.remove('pre'));
    tt.textContent = String(total);
    restart(tt, 'bump');
    const t0 = performance.now();
    const f = (t: number) => {
      if (done) return;
      const p = Math.min(1, (t - t0) / 600);
      setRoom(before + total * (1 - (1 - p) ** 3));
      if (p < 1) requestAnimationFrame(f); else { done = true; finish(); }
    };
    requestAnimationFrame(f);
  }, sumAt));
  box.addEventListener('pointerdown', end, { once: true });
}

// Quota met early: close the room now and show its summary, the way its last matrix would.
function exitEarly() {
  exitRoom(R);
  const credits = R.earned.map(([why, n]) => "<p class='meta'>" + (n ? money(n, '+') + ' · ' : '') + why + '</p>').join('');
  showResult(true, roomSummary(lastBill!, credits)
    + "<div class='row'><button class='btn' id='viewMatrix'>View matrix</button>" + SUM_CATALOG + "<button class='btn go exit' id='runSection'>Exit room ›</button></div>");
}

const SUM_CATALOG = "<button class='btn' id='sumCatalog'>Catalog</button>";
// Catalog over a summary: Close puts the same summary nodes back, handlers and the bonus reel as they were.
function summaryCatalog() {
  const box = $('modalBox'), kept = [...box.childNodes], cls = box.className;
  showCatalog(() => { box.className = cls; box.replaceChildren(...kept); $('sumCatalog').focus(); });
}

// Run mode shows its screens as a centered dialog over the locked board; the other modes keep the inline panel.
function showResult(win: boolean, html: string) {
  const run = S.mode === 'run';
  const res = $(run ? 'modalBox' : 'result');
  $(run ? 'modal' : 'result').hidden = false;
  res.className = 'result' + (run ? ' modal' : '') + (win ? ' win' : '');
  res.innerHTML = html;
  const vm = res.querySelector('#viewMatrix');
  // View matrix: a minimize button in the dialog's top-right corner, like a window's.
  if (vm) { vm.classList.add('vmcorner'); vm.innerHTML = "<i class='mini'></i>"; vm.setAttribute('aria-label', 'Minimize · view the matrix'); (vm as HTMLElement).dataset.tip = 'Minimize · view the matrix'; res.prepend(vm); }
  const h2 = res.querySelector('h2');
  if (h2) {
    if (run) h2.id = 'modalTitle';
    scramble(h2, h2.textContent ?? '', 2, 1, 35);
  }
  if (run) {
    $('app').inert = true;
    $('modal').scrollTop = 0; // long dialogs (the catalog) open at the top
    res.querySelector<HTMLElement>('button:not(.vmcorner)')?.focus({ preventScroll: true });
  }
  const on = (id: string, fn: () => void) => { const e = document.getElementById(id); if (e) e.onclick = fn; };
  on('retry', () => { S.tries++; resetRun(); });
  on('again', () => resetRun());
  on('next', () => setMode('train'));
  on('runNext', newMatrix);
  on('runExit', exitEarly);
  on('runSection', () => { nextSection(R); showOffer(); });
  on('runLoop', () => { nextSection(R); showPatch(); });
  on('runEndless', () => { R.endless = true; nextSection(R); showPatch(); });
  on('runNew', () => setMode('run'));
  on('viewMatrix', () => peek());
  on('sumCatalog', summaryCatalog);
  on('toTrain', () => setMode('train'));
  on('sprintAgain', () => setMode('sprint'));
  on('retrySprint', () => setMode('sprint', S.seed, S.challenge));
  wireCopy('share', () => $('shareTxt').textContent ?? '');
}

// The dialog steps aside to show the board; a click or Esc brings it back. Offer and shop open at the top: the run and rooms left.
function peek(top = false) {
  const m = $('modal');
  m.classList.add('peek');
  if (top) scrollTo(0, 0); else $('grid').scrollIntoView({ block: 'center' });
  const back = () => { m.classList.remove('peek'); m.removeEventListener('click', back); removeEventListener('keydown', esc); $('viewMatrix').focus(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') back(); };
  setTimeout(() => { m.addEventListener('click', back); addEventListener('keydown', esc); });
}

function hideResult() {
  $('modal').classList.remove('peek');
  $('result').hidden = $('modal').hidden = true;
  $('app').inert = false;
  $('modal').onkeydown = null; // Esc closes only the catalog
}

function resetRun() {
  clearInterval(S.timer);
  Object.assign(S, { run: S.mode === 'run' ? startRun(R) : newRun(), start: 0, elapsed: 0, over: false, stage: 0, dealing: false });
  endWhy = '';
  offer = [];
  doneSeen.clear();
  hideResult();
  pour();
  // Phones: a new matrix starts with the board, buffer and targets on screen.
  if (S.mode === 'run' && matchMedia('(max-width: 760px)').matches) document.querySelector('.board')!.scrollIntoView({ block: 'start' });
}

function setMode(m: Mode, seed = randomSeed(), challenge: number | null = null) {
  const back = S.mode;
  $('wmark').innerHTML = '';
  S.mode = m;
  S.challenge = challenge;
  S.tries = 1;
  $('modeDaily').setAttribute('aria-pressed', String(m === 'daily'));
  $('modeTrain').setAttribute('aria-pressed', String(m === 'train'));
  $('modeSprint').setAttribute('aria-pressed', String(m === 'sprint'));
  $('modeRun').setAttribute('aria-pressed', String(m === 'run'));
  $('sizes').hidden = m !== 'train';
  $('sprintLen').hidden = m !== 'sprint';
  $('codeForm').hidden = m !== 'train' && m !== 'sprint';
  $('daemonPane').hidden = $('itemPane').hidden = m !== 'run';
  $('steps').hidden = m !== 'run';
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === S.size)));
  document.querySelectorAll<HTMLElement>('[data-len]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.len! === S.sprintLen)));
  if (m === 'daily') {
    S.day = utcDate();
    const spent = load<{ day: string; n: number }>(TRIES);
    if (spent?.day === S.day) S.tries = spent.n;
    $('meta').textContent = 'Daily #' + dailyNo() + ' · ' + S.day;
    S.puzzle = generate(hashStr('bypass-' + S.day));
    resetRun();
    const rec = load<DailyRecord>(dailyKey());
    if (rec) { S.over = true; render(); showResult(rec.score === 3, resultHtml(rec)); }
  } else if (m === 'train') {
    $('meta').textContent = challenge ? 'Training · challenge' : 'Training · unlimited';
    S.seed = seed;
    S.puzzle = generate(seed, SIZES[S.size]);
    resetRun();
  } else if (m === 'run') {
    S.seed = seed;
    const sv = loadRun<SavedRun>();
    try {
      if (sv?.v !== RUN_V) throw 0;
      sv.R.daemons = sv.R.daemons.filter((d) => d in DAEMONS); // a daemon removed from the game drops out of old saves
      if (withDeck(sv.R)) sv.log = [];
      showResume(sv, seed, back);
    } catch {
      if (sv) dropRun();
      if (load(BRIEFED)) pickMode(seed, back); else showBriefing(seed, back);
    }
  } else {
    $('meta').textContent = sprintMeta() + (challenge ? ' · challenge' : '');
    S.seed = seed;
    S.puzzle = generate(stageSeed(seed, 0), stages()[0]);
    resetRun();
  }
}

const MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

// "Decrypt" effect: each char cycles random glyphs, locking in left to right.
const GLYPHS = '0123456789ABCDEF#$%&';
function scramble(el: HTMLElement, word: string, lead: number, perChar: number, ms: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || el.dataset.scrambling) return;
  el.dataset.scrambling = '1';
  // With icons inside, only the leading text scrambles; the icons stay put.
  const node = el.childElementCount && el.firstChild?.nodeType === Node.TEXT_NODE ? el.firstChild : el;
  let frame = 0;
  const id = setInterval(() => {
    frame++;
    node.textContent = [...word].map((ch, i) => (frame > lead + i * perChar ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join('');
    if (frame > lead + word.length * perChar) { clearInterval(id); delete el.dataset.scrambling; }
  }, ms);
}

export function init() {
  const h1 = document.querySelector('h1')!;
  scramble(h1, h1.textContent ?? '', 3, 2, 50);
  const track = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el.classList.contains('cell')) { cursor = [+el.id[1], +el.id[2]]; applyCross(); }
  };
  $('grid').addEventListener('mouseover', track);
  $('grid').addEventListener('focusin', track);
  $('grid').addEventListener('mouseleave', () => { cursor = null; applyCross(); });
  $('grid').addEventListener('keydown', (e) => {
    const d = MOVES[e.key];
    const cur = e.target as HTMLElement;
    if (!d || !cur.classList.contains('cell')) return;
    e.preventDefault();
    // Jump to the next pickable cell, wrapping at the edges; arrows across the active lane find none and do nothing.
    const n = S.puzzle.grid.length, cols = S.puzzle.grid[0].length, span = d[0] ? n : cols;
    const r0 = +cur.id[1], c0 = +cur.id[2];
    let i = 1, r = r0, c = c0;
    for (; i < span; i++) {
      r = (((r0 + d[0] * i) % n) + n) % n;
      c = (((c0 + d[1] * i) % cols) + cols) % cols;
      if (legal(r, c)) break;
    }
    if (i === span) return;
    const next = $('c' + r + c);
    cur.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });
  $('modeDaily').onclick = () => setMode('daily');
  $('modeTrain').onclick = () => setMode('train');
  $('modeSprint').onclick = () => setMode('sprint');
  $('modeRun').onclick = () => setMode('run');
  $('commsBtn').onclick = showComms;
  $('styleBtn').onclick = () => { style = style === 'glass' ? 'classic' : 'glass'; save(STYLE, style); syncStyle(); };
  syncStyle();
  $('catalogBtn').onclick = () => showCatalog(null);
  $('logBtn').onclick = showLog;
  $('planBtn').onclick = () => { stopPlan(); planning = !planning; render(); };
  $('clearPlanBtn').onclick = () => { plan = []; armed = null; render(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tk) { tk = null; render(); } });
  $('exitEnd').onchange = render;
  $('runPlanBtn').onclick = () => { if (planTimer) { stopPlan(); render(); } else runPlan(); };
  $('exportSave').onclick = () => downloadBackup(exportBackup());
  $('importSave').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const input = $('importFile') as HTMLInputElement, f = input.files?.[0];
    input.value = '';
    if (!f) return;
    const data = parseBackup(await f.text());
    if (!data) return alert('This is not a Rootrun save file.');
    if (!confirm('Replace your current progress with this save?')) return;
    if (restoreBackup(data)) location.reload(); else alert('Could not write the save.');
  };
  document.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => {
    b.onclick = () => { S.size = b.dataset.size as SizeKey; setMode('train'); };
  });
  document.querySelectorAll<HTMLElement>('[data-len]').forEach((b) => {
    b.onclick = () => { S.sprintLen = +b.dataset.len! as SprintLen; setMode('sprint'); };
  });
  const codeIn = $('codeIn') as HTMLInputElement;
  $('codeForm').onsubmit = (e) => {
    e.preventDefault();
    const c = parseCode(codeIn.value);
    codeIn.value = '';
    if (c) playChallenge(c);
    else codeIn.placeholder = 'invalid code';
  };
  const ch = parseChallenge(location.search);
  if (ch) {
    history.replaceState(null, '', location.pathname);
    playChallenge(ch);
  } else setMode('daily');
}

function playChallenge(ch: Challenge) {
  if (ch.kind === 'sprint3' || ch.kind === 'sprint5') {
    S.sprintLen = ch.kind === 'sprint3' ? 3 : 5;
    setMode('sprint', ch.seed, ch.time);
  } else {
    S.size = ch.kind;
    setMode('train', ch.seed, ch.time);
  }
  // Already cleared this matrix/sprint: show that result instead of letting it be replayed.
  const first = firstResult(ch.kind + '.' + ch.seed);
  if (typeof first === 'number') showPlayed(first);
}

// Dev server only: jump straight to the daemon offer from the console (window.bypassDev.offer()).
// Fetch the 3D pack module early so the first daemon offer does not wait for three.js.
if (use3d()) setTimeout(() => import('./pack3d').catch(() => {}), 3000);
if (import.meta.env.DEV) (window as unknown as { bypassDev: object }).bypassDev = { run: () => R, offer: (legend = false) => { R.packPick = undefined; R.legendOffer = legend; showOffer(); } };
