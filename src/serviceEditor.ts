// The service editor: stacks of blocks on a canvas, wires between counters. Knows the service rules, nothing of the run.
import './service.css';
import {
  BLOCKS, blocksOf, compileRules, connect, costPct, cpuOf, EXAMPLES, labelOf, limitOf, mkBlock, nid, numberCounters, optsOf, regName, sourceOf, versionOf, why,
  type Block, type BlockType, type Cat, type Service, type Stack,
} from './service';

const CATS: Record<Cat, string> = { hook: 'Hooks', cond: 'Conditions', act: 'Actions', mod: 'Modifiers', rule: 'Rule bending', reg: 'Counters' };
const WIRE = ['#b9a6ff', '#ff8f6b', '#6fd0ff', '#c6f27a', '#ff9ee8'];
const ICON: Record<Cat, string> = {
  hook: 'M8 8h.01M5.2 5.2a4 4 0 0 0 0 5.6M10.8 5.2a4 4 0 0 1 0 5.6M2.9 2.9a7.2 7.2 0 0 0 0 10.2M13.1 2.9a7.2 7.2 0 0 1 0 10.2',
  cond: 'M1.5 8h6M7.5 8l5-5M7.5 8l5 5M12.5 3h-3M12.5 3v3M12.5 13h-3M12.5 13v-3', act: 'M9 1 3 9h4l-1 6 6-8H8l1-6z', mod: 'M3 4l4 4-4 4M9 4l4 4-4 4',
  rule: 'M2 12V7a3 3 0 0 1 3-3h8M10 1l3 3-3 3', reg: 'M2.5 4h11M2.5 8h11M2.5 12h7',
};
const ico = (t: BlockType) => "<svg class='ic' viewBox='0 0 16 16' aria-hidden='true'><path d='" + ICON[BLOCKS[t].c] + "'/></svg>";
const color = (b: Block) => WIRE[((b.n ?? 1) - 1) % WIRE.length];
const plate = (v?: number) => (v ? "<em class='vplate v" + v + "'>v" + v + '</em>' : ''); // as on the items
const SNAP = 34, MOVED = 4; // px: how close a stack snaps on; a shorter move is a click

export const editorHtml = (done: string, rich: Rich) => "<div class='svcRoot'><header class='svcHead'><h2>rootkit</h2><span class='svcFile'>~/services/<b>night.service</b></span>"
  + "<span class='svcCpu' id='svcCpu'>CPU <span class='svcBar'><i></i><s></s></span><b></b></span><span class='svcGrow'></span>"
  + "<select class='btn' id='svcEx' aria-label='Load an example service'><option value=''>examples…</option>" + Object.entries(EXAMPLES).map(([k, make]) => { const v = versionOf(make()); return "<option value='" + k + "'>" + k + (v > 1 ? ' · v' + v : '') + '</option>'; }).join('') + '</select>'
  + "<button class='btn' id='svcClear'>Clear</button><button class='btn go' id='svcDone'>" + done + '</button></header>'
  + "<div class='svcApp'><aside id='svcPal' aria-label='Blocks'>" + (Object.keys(CATS) as Cat[]).map((c) => "<div class='svcGrp c-" + c + "'><h3>" + CATS[c] + '</h3>'
    + (Object.keys(BLOCKS) as BlockType[]).filter((t) => BLOCKS[t].c === c).map((t) => "<button class='svcPi " + c + "' data-t='" + t + "'><span>" + ico(t) + rich(labelOf(t)) + '</span>' + plate(BLOCKS[t].v) + '<i>' + (BLOCKS[t].once ? '1× · ' : '') + '<b>' + costPct(t) + '%</b></i></button>').join('') + '</div>').join('') + '</aside>'
  + "<section id='svcWrap' aria-label='Canvas'><div id='svcCv'><svg id='svcWires' aria-hidden='true'></svg><div id='svcSt'></div></div>"
  + "<p class='svcEmpty'>Drop a hook here, then blocks under it.<br>Or load one of the examples.</p>"
  + "<div class='svcView'><button class='btn' data-z='-1' aria-label='Zoom out'>−</button><span id='svcZoom'>100%</span><button class='btn' data-z='1' aria-label='Zoom in'>+</button><button class='btn' data-z='0'>reset view</button></div></section>"
  + "<aside id='svcSide'><section><h3>What it does</h3><p id='svcHelp' aria-live='polite'></p></section><section><h3>Compiled rules</h3><ol class='svcRules' id='svcRules'></ol></section></aside></div></div>";

type Rich = (text: string) => string; // the game's colours for data and boost in a text
export interface EditorOpts { service: Service; cap: number; ver: number; codes: string[]; esc: boolean; rich: Rich; save: (s: Service) => void; done: () => void }

export function mountEditor(dialog: HTMLElement, o: EditorOpts): void {
  dialog.classList.add('svcEd');
  const box = dialog.querySelector<HTMLElement>('.svcRoot')!; // gone with the dialog's content, and its listeners with it
  const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
  const wrap = q('#svcWrap'), cv = q('#svcCv'), st = q('#svcSt'), pal = q('#svcPal'), help = q('#svcHelp'), wires = box.querySelector<SVGSVGElement>('#svcWires')!;
  let svc: Service = structuredClone(o.service);
  let sel: string | null = null; // the selected block
  let wire: { from: string; x?: number; y?: number } | null = null; // a wire being pulled, or waiting for its input after a click
  const view = { x: 24, y: 24, z: 1 };

  const find = (id: string) => {
    for (const s of svc.stacks) { const i = s.b.findIndex((b) => b.id === id); if (i >= 0) return { s, i, b: s.b[i] }; }
    return undefined;
  };
  const drop = (s: Stack) => { svc.stacks = svc.stacks.filter((k) => k !== s); };
  const say = (title: string, text: string, bad = false) => { help.innerHTML = '<b>' + o.rich(title) + '</b><br>' + o.rich(text); help.classList.toggle('bad', bad); };
  // What the next copy of a block costs.
  const placed = (t: BlockType) => (BLOCKS[t].uniq ? 0 : blocksOf(svc).filter((b) => b.t === t).length);
  const showHelp = (t: BlockType) => {
    const d = BLOCKS[t], n = placed(t);
    say(labelOf(t), (n ? 'next copy ' + costPct(t, n) + '% CPU (the first ' + costPct(t) + '%)' : costPct(t) + '% CPU') + (d.once ? ' · once per matrix' : /act|reg/.test(d.c) && !d.write ? ' · up to ' + limitOf(t) + '× per matrix' : '') + (d.uniq ? ' · one per service' : '') + ((d.v ?? 1) > o.ver ? ' · <b>needs Server blade v' + d.v + '</b>' : '') + '<br>' + d.help + (d.uniq ? '' : '<br><small>Each extra copy costs half its price more.</small>'));
  };
  const intro = () => say('Blocks', 'Drag a block onto the canvas, or click it to add it under the selected one. Wire a counter from its right port to a block’s left port. Click a wire to unplug it.');

  const blockHtml = (b: Block, lvl: number, on: boolean, twice: boolean) => {
    const d = BLOCKS[b.t], src = d.read && sourceOf(svc, b.id);
    return "<div class='svcBlk c-" + d.c + ' ' + d.c + (on ? '' : ' off') + (twice ? ' twice' : '') + (b.id === sel ? ' sel' : '') + "' tabindex='0' role='group' aria-label='" + labelOf(b.t) + "' data-b='" + b.id + "' data-t='" + b.t + "' style='margin-left:" + lvl * 16 + "px'>"
      + (d.read ? "<button class='port in" + (src ? ' on' : '') + "' data-pin='" + b.id + "' aria-label='Input: " + (src ? regName(src) : 'no wire') + "'" + (src ? " style='--rc:" + color(src) + "'" : '') + '></button>' : '') + ico(b.t)
      + d.parts.map((x) => (typeof x === 'string' ? '<span>' + o.rich(x) + '</span>' : "<select data-k='" + x.k + "' aria-label='" + labelOf(b.t) + "'>" + optsOf(x, o.codes).map((v) => '<option' + (v === b.p[x.k] ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>')).join('')
      + (twice ? "<span class='x2'>×2</span>" : '')
      + (d.write ? "<span class='reg' style='--rc:" + color(b) + "'>" + regName(b) + (d.write === 'room' ? ' ▣' : ' ◇') + "</span><button class='port out on" + (wire?.from === b.id ? ' wait' : '') + "' data-pout='" + b.id + "' aria-label='Output of " + regName(b) + "' style='--rc:" + color(b) + "'></button>" : '') + '</div>';
  };

  function render() {
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.svcBlk')?.dataset.b;
    st.innerHTML = svc.stacks.map((s) => {
      const on = !!BLOCKS[s.b[0].t].ev;
      let lvl = 0, dbl = false;
      return "<div class='svcStack" + (on ? '' : ' loose') + "' data-s='" + s.id + "' style='left:" + s.x + 'px;top:' + s.y + "px'>" + (on ? '' : "<div class='svcTag'>not attached to a hook</div>") + s.b.map((b, i) => {
        const d = BLOCKS[b.t], twice = dbl && !!d.dbl;
        if (d.c === 'mod') dbl = true; else if (d.c !== 'cond') dbl = false;
        const html = blockHtml(b, i ? Math.min(lvl + 1, 4) : 0, on, twice);
        if (d.c === 'cond') lvl++;
        return html;
      }).join('') + '</div>';
    }).join('');
    pal.querySelectorAll<HTMLElement>('.svcPi').forEach((p) => { const t = p.dataset.t as BlockType; p.setAttribute('aria-disabled', String(!!barred(t))); const c = p.querySelector('i b')!; c.textContent = costPct(t, placed(t)) + '%'; c.classList.toggle('more', placed(t) > 0); });
    q('.svcEmpty').hidden = !!svc.stacks.length;
    q<HTMLSelectElement>('#svcEx').disabled = !!svc.stacks.length;
    q<HTMLButtonElement>('#svcClear').disabled = !svc.stacks.length;
    q('#svcClear').textContent = 'Clear';
    const cpu = cpuOf(svc), el = q('#svcCpu');
    el.classList.toggle('hi', cpu > o.cap * 0.8);
    el.classList.toggle('over', cpu > o.cap);
    q<HTMLButtonElement>('#svcDone').disabled = cpu > o.cap && !o.esc; // the shop lets you back out to buy a server, and holds its own Continue
    q('.svcBar i').style.width = Math.min(cpu, 100) + '%';
    q('.svcBar s').style.width = 100 - o.cap + '%';
    q('.svcCpu b').textContent = cpu + '% / ' + o.cap + '%';
    q('#svcRules').innerHTML = (cpu > o.cap ? "<li class='over'>Too much CPU for this server. Remove blocks" + (o.esc ? ' or upgrade the server before you leave the shop.' : ' to start the run.') + '</li>' : '')
      + (compileRules(svc).map((r) => "<li class='" + r.kind + "'>" + o.rich(r.text) + '</li>').join('') || "<li class='idle'>Drop a hook on the canvas to start a program.</li>");
    if (focused) st.querySelector<HTMLElement>(".svcBlk[data-b='" + focused + "']")?.focus({ preventScroll: true });
    drawWires();
  }
  // A stack that grew pushes the ones it now covers further down.
  function spread(s: Stack) {
    const el = (k: Stack) => rect(st.querySelector("[data-s='" + k.id + "']")!), r = el(s);
    for (const k of svc.stacks) {
      const z = el(k);
      if (k === s || k.y < s.y || z.t > r.b + 8 || z.l > r.r || z.r < r.l) continue;
      k.y += r.b + 28 - z.t;
      render();
      spread(k);
    }
  }
  // After every change of the service: drop loose wires, name new counters, save. grown: the stack that got longer.
  function commit(grown?: Stack) {
    const ids = new Set(blocksOf(svc).map((b) => b.id));
    svc.links = svc.links.filter((l) => l.every((id) => ids.has(id)));
    if (sel && !ids.has(sel)) sel = null;
    numberCounters(svc);
    render();
    if (grown) spread(grown);
    o.save(structuredClone(svc));
  }

  // Canvas coordinates of a pointer and of an element.
  const pos = (e: PointerEvent) => { const c = cv.getBoundingClientRect(); return { x: (e.clientX - c.left) / view.z, y: (e.clientY - c.top) / view.z }; };
  const rect = (el: Element) => {
    const r = el.getBoundingClientRect(), c = cv.getBoundingClientRect();
    return { l: (r.left - c.left) / view.z, t: (r.top - c.top) / view.z, r: (r.right - c.left) / view.z, b: (r.bottom - c.top) / view.z };
  };
  const mid = (el: Element) => { const r = rect(el); return { x: (r.l + r.r) / 2, y: (r.t + r.b) / 2 }; };
  function drawWires() {
    const curve = (a: { x: number; y: number }, z: { x: number; y: number }) => {
      const k = Math.max(60, Math.abs(z.x - a.x) / 2);
      return 'M' + a.x + ' ' + a.y + 'C' + (a.x + k) + ' ' + a.y + ' ' + (z.x - k) + ' ' + z.y + ' ' + z.x + ' ' + z.y;
    };
    const pout = (id: string) => st.querySelector("[data-pout='" + id + "']"), pin = (id: string) => st.querySelector("[data-pin='" + id + "']");
    wires.innerHTML = svc.links.map(([from, to], i) => {
      const a = pout(from), z = pin(to), b = find(from)?.b;
      if (!a || !z || !b) return '';
      const d = curve(mid(a), mid(z));
      return "<path class='hit' data-l='" + i + "' d='" + d + "'/><path class='wire' style='stroke:" + color(b) + "' d='" + d + "'/>";
    }).join('') + (wire?.x !== undefined && pout(wire.from) ? "<path class='wire pull' style='stroke:" + color(find(wire.from)!.b) + "' d='" + curve(mid(pout(wire.from)!), { x: wire.x, y: wire.y! }) + "'/>" : '');
  }
  function applyView() {
    cv.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')';
    wrap.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
    wrap.style.backgroundSize = 22 * view.z + 'px ' + 22 * view.z + 'px';
    q('#svcZoom').textContent = Math.round(view.z * 100) + '%';
  }
  // Zooms around a point of the canvas pane; its middle by default.
  function zoom(k: number, x = wrap.clientWidth / 2, y = wrap.clientHeight / 2) {
    const z = Math.min(1.6, Math.max(0.4, view.z * k));
    view.x = x - ((x - view.x) * z) / view.z;
    view.y = y - ((y - view.y) * z) / view.z;
    view.z = z;
    applyView();
  }
  // Shows the whole service, at its own size when it fits.
  function fit() {
    Object.assign(view, { x: 24, y: 24, z: 1 });
    applyView(); // measured at this scale
    const rs = [...st.querySelectorAll('.svcStack')].map(rect);
    if (rs.length) {
      const l = Math.min(...rs.map((r) => r.l)) - 16, t = Math.min(...rs.map((r) => r.t)) - 16, w = Math.max(...rs.map((r) => r.r)) + 16 - l, h = Math.max(...rs.map((r) => r.b)) + 16 - t;
      view.z = Math.min(1, Math.max(0.4, Math.min(wrap.clientWidth / w, (wrap.clientHeight - 50) / h))); // 50: the zoom bar
      view.x = -l * view.z;
      view.y = -t * view.z;
    }
    applyView();
  }
  // Pans just enough to show the selected block.
  function reveal() {
    const el = st.querySelector('.svcBlk.sel');
    if (!el) return;
    const r = el.getBoundingClientRect(), w = wrap.getBoundingClientRect(), pad = 16;
    view.x += Math.max(0, w.left + pad - r.left) || Math.min(0, w.right - pad - r.right);
    view.y += Math.max(0, w.top + pad - r.top) || Math.min(0, w.bottom - pad - r.bottom);
    applyView();
  }

  function select(id: string | null) {
    sel = id;
    st.querySelectorAll<HTMLElement>('.svcBlk').forEach((el) => el.classList.toggle('sel', el.dataset.b === id));
    const b = id && find(id)?.b;
    if (b) showHelp(b.t);
  }
  // Why a palette block cannot be placed, or ''.
  const barred = (t: BlockType) => ((BLOCKS[t].v ?? 1) > o.ver ? 'Unlocked by Server blade v' + BLOCKS[t].v + '. Buy the upgrade in the shop.'
    : BLOCKS[t].uniq && blocksOf(svc).some((b) => b.t === t) ? 'Only one of this block fits in a service. Remove the one on the canvas first.' : '');
  const tellBarred = (t: BlockType) => say(labelOf(t), barred(t), true);
  // A click in the palette: under the selected block when that works, else loose below everything.
  function add(t: BlockType) {
    if (barred(t)) return tellBarred(t);
    const b = mkBlock(t, {}, o.codes), at = sel ? find(sel) : undefined, hook = !!BLOCKS[t].ev;
    const bad = at && !hook ? why([...at.s.b.slice(0, at.i + 1), b, ...at.s.b.slice(at.i + 1)]) : null;
    if (at && !hook && !bad) at.s.b.splice(at.i + 1, 0, b);
    else svc.stacks.push({ id: nid(), x: 16, y: Math.max(0, ...[...st.querySelectorAll('.svcStack')].map((el) => rect(el).b + 28)), b: [b] });
    sel = b.id;
    commit(find(b.id)!.s);
    reveal();
    if (bad) say('Placed on its own', bad, true); else showHelp(t);
  }
  // Takes one block out. What was under it moves up, or stands alone when it cannot work there.
  function remove(id: string) {
    const f = find(id);
    if (!f) return;
    const up = f.s.b.slice(0, f.i), rest = f.s.b.slice(f.i + 1);
    if (up.length && rest.length && why([...up, ...rest])) {
      f.s.b = up;
      svc.stacks.push({ id: nid(), x: f.s.x + 240, y: f.s.y + 40, b: rest });
    } else if (up.length || rest.length) f.s.b = [...up, ...rest];
    else drop(f.s);
    sel = up.at(-1)?.id ?? rest[0]?.id ?? null;
    commit();
    if (sel) st.querySelector<HTMLElement>('.svcBlk.sel')?.focus({ preventScroll: true }); else intro();
  }
  function plug(to: string) {
    const from = wire!.from;
    wire = null;
    const ok = from !== to && connect(svc, from, to);
    commit();
    if (!ok) say('Cannot connect', 'This wire would make a loop: a counter cannot feed itself.', true);
  }
  // A port pressed without pulling: the output waits for an input; an input takes the waiting wire or lets go of its own.
  function port(el: HTMLElement) {
    if (el.dataset.pout) {
      wire = wire?.from === el.dataset.pout ? null : { from: el.dataset.pout };
      render();
      if (wire) say('Wire from ' + regName(find(wire.from)!.b), 'Now click the left port of the block that should read it.');
    } else if (wire) plug(el.dataset.pin!);
    else { svc.links = svc.links.filter((l) => l[1] !== el.dataset.pin); commit(); }
  }

  // Pointer: press decides what may happen, a move past MOVED starts it, a release without one is a click.
  type Press = { x: number; y: number; on: 'pan' | 'block' | 'new' | 'port'; id: string };
  let press: Press | null = null, pan: { x: number; y: number } | null = null;
  type Target = { o: Stack; i: number; el: HTMLElement; bad: string | null };
  let drag: { s: Stack; ox: number; oy: number; el: HTMLElement; target: Target | null } | null = null;

  function startDrag(e: PointerEvent, p: Press) {
    const at = pos(e);
    let s: Stack;
    if (p.on === 'new') {
      s = { id: nid(), x: at.x - 30, y: at.y - 18, b: [mkBlock(p.id as BlockType, {}, o.codes)] };
      svc.stacks.push(s);
    } else {
      const f = find(p.id)!;
      s = f.s;
      if (f.i) { // a block takes along everything under it
        const el = st.querySelector<HTMLElement>(".svcBlk[data-b='" + p.id + "']")!, r = rect(el);
        s = { id: nid(), x: r.l - (parseFloat(el.style.marginLeft) || 0), y: r.t, b: f.s.b.splice(f.i) };
      } else drop(s);
      svc.stacks.push(s); // last: drawn on top
    }
    sel = s.b[0].id;
    numberCounters(svc);
    render();
    const el = st.querySelector<HTMLElement>("[data-s='" + s.id + "']")!;
    el.classList.add('drag');
    pal.classList.add('bin');
    const from = p.on === 'new' ? at : { x: at.x - (e.clientX - p.x) / view.z, y: at.y - (e.clientY - p.y) / view.z };
    drag = { s, ox: from.x - s.x, oy: from.y - s.y, el, target: null };
    showHelp(s.b[0].t);
  }
  function snapTarget(s: Stack): Target | null {
    if (BLOCKS[s.b[0].t].ev) return null;
    let best: Target | null = null, near = SNAP;
    for (const o of svc.stacks) {
      if (o === s) continue;
      for (const [i, b] of o.b.entries()) {
        const el = st.querySelector<HTMLElement>(".svcBlk[data-b='" + b.id + "']")!, r = rect(el), d = Math.hypot(s.x - r.l, s.y - r.b);
        if (d < near) { near = d; best = { o, i, el, bad: why([...o.b.slice(0, i + 1), ...s.b, ...o.b.slice(i + 1)]) }; }
      }
    }
    return best;
  }
  const inside = (el: Element, e: PointerEvent) => { const r = el.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

  box.onpointerdown = (e) => {
    if (e.button > 0 || press) return;
    const t = e.target as Element, at = { x: e.clientX, y: e.clientY };
    const pi = t.closest<HTMLElement>('.svcPi'), pt = t.closest<HTMLElement>('.port'), blk = t.closest<HTMLElement>('.svcBlk');
    if (pi) press = { ...at, on: 'new', id: pi.dataset.t! };
    else if (!wrap.contains(t) || t.closest('select, .hit, .svcView')) return;
    else if (pt) press = { ...at, on: 'port', id: pt.dataset.pout ?? pt.dataset.pin! };
    else if (blk) press = { ...at, on: 'block', id: blk.dataset.b! };
    else press = { ...at, on: 'pan', id: '' };
    box.setPointerCapture(e.pointerId); // the pressed element is redrawn on the way, the dialog stays
    if (press.on !== 'new') e.preventDefault();
  };
  box.onpointermove = (e) => {
    if (press && !pan && !drag && wire?.x === undefined) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < MOVED) return;
      if (press.on === 'pan') { pan = { x: press.x - view.x, y: press.y - view.y }; wrap.classList.add('pan'); }
      else if (press.on === 'port') {
        const pout = st.querySelector("[data-pout='" + press.id + "']"), old = svc.links.find((l) => l[1] === press!.id);
        const onIn = document.elementFromPoint(press.x, press.y)?.closest('[data-pin]');
        if (onIn) { // pulling an input takes its wire along
          if (!old) { press = null; return; }
          svc.links = svc.links.filter((l) => l !== old);
          wire = { from: old[0], ...pos(e) };
        } else if (pout) wire = { from: press.id, ...pos(e) };
        render();
      } else if (press.on === 'new' && barred(press.id as BlockType)) { tellBarred(press.id as BlockType); press = null; return; }
      else startDrag(e, press);
    }
    if (pan) { view.x = e.clientX - pan.x; view.y = e.clientY - pan.y; applyView(); return; }
    if (wire?.x !== undefined) { Object.assign(wire, pos(e)); drawWires(); return; }
    if (!drag) return;
    const p = pos(e);
    drag.s.x = p.x - drag.ox;
    drag.s.y = p.y - drag.oy;
    drag.el.style.left = drag.s.x + 'px';
    drag.el.style.top = drag.s.y + 'px';
    drag.target?.el.classList.remove('snap', 'bad');
    const was = drag.target?.bad;
    drag.target = snapTarget(drag.s);
    drag.target?.el.classList.add('snap');
    if (drag.target?.bad) { drag.target.el.classList.add('bad'); say('Cannot connect here', drag.target.bad, true); } else if (was) showHelp(drag.s.b[0].t);
    drawWires();
  };
  let still = ''; // where the pointer was released: until it moves, a hover does not replace what the action said
  const release = (e: PointerEvent, cancelled: boolean) => {
    still = e.clientX + ',' + e.clientY;
    const p = press;
    press = null;
    wrap.classList.remove('pan');
    pal.classList.remove('bin');
    if (pan) { pan = null; return; }
    if (wire?.x !== undefined) {
      const pin = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pin]');
      if (pin && !cancelled) return plug(pin.dataset.pin!);
      wire = null;
      return commit();
    }
    if (drag) {
      const { s, target } = drag;
      drag = null;
      if (!cancelled && inside(pal, e)) { drop(s); sel = null; intro(); }
      else if (!cancelled && target && !target.bad) { target.o.b.splice(target.i + 1, 0, ...s.b); drop(s); return commit(target.o); }
      return commit();
    }
    if (!p || cancelled) return;
    if (p.on === 'new') add(p.id as BlockType);
    else if (p.on === 'port') { const el = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>('.port'); if (el) port(el); }
    else if (p.on === 'block') { select(p.id); st.querySelector<HTMLElement>('.svcBlk.sel')?.focus({ preventScroll: true }); }
    else if (wire) { wire = null; render(); } else select(null);
  };
  box.onpointerup = (e) => release(e, false);
  box.onpointercancel = (e) => release(e, true);

  // Keyboard: Enter on a palette block or a port (a mouse click comes with detail > 0 and was handled above).
  box.onclick = (e) => {
    const t = e.target as HTMLElement, hit = t.closest<SVGElement>('.hit'), z = t.closest<HTMLElement>('[data-z]')?.dataset.z;
    if (hit) { svc.links.splice(+hit.dataset.l!, 1); return commit(); }
    if (z) { if (z === '0') fit(); else zoom(z === '1' ? 1.2 : 1 / 1.2); return; }
    if (e.detail) return;
    const pi = t.closest<HTMLElement>('.svcPi'), pt = t.closest<HTMLElement>('.port');
    if (pi) add(pi.dataset.t as BlockType); else if (pt) port(pt);
  };
  box.onpointerover = (e) => { const t = !press && still !== e.clientX + ',' + e.clientY && (e.target as Element).closest<HTMLElement>('.svcPi, .svcBlk')?.dataset.t; if (t) showHelp(t as BlockType); };
  box.addEventListener('focusin', (e) => {
    const el = e.target as Element, id = el.closest<HTMLElement>('.svcBlk')?.dataset.b, t = el.closest<HTMLElement>('.svcPi')?.dataset.t;
    if (id && id !== sel) select(id); else if (t) showHelp(t as BlockType);
  });
  st.onchange = (e) => {
    const el = e.target as HTMLSelectElement, f = find(el.closest<HTMLElement>('.svcBlk')!.dataset.b!);
    if (f) { f.b.p[el.dataset.k!] = el.value; commit(); }
  };
  wrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  const ex = q<HTMLSelectElement>('#svcEx');
  for (const op of ex.options) op.disabled = !!op.value && versionOf(EXAMPLES[op.value as keyof typeof EXAMPLES]()) > o.ver;
  ex.onchange = () => {
    if (!ex.value || svc.stacks.length) return;
    svc = EXAMPLES[ex.value as keyof typeof EXAMPLES]();
    ex.value = '';
    commit();
    fit();
  };
  // Clearing cannot be undone, so it takes a second click.
  const clear = q<HTMLButtonElement>('#svcClear');
  clear.onclick = () => {
    if (clear.textContent === 'Clear') { clear.textContent = 'Sure?'; return; }
    svc = { stacks: [], links: [] };
    commit();
    intro();
  };
  clear.onblur = () => { clear.textContent = 'Clear'; };
  q('#svcDone').onclick = o.done;
  box.onkeydown = (e) => {
    const inSelect = (e.target as Element).tagName === 'SELECT';
    if (e.key === 'Escape') {
      if (wire) { wire = null; render(); } else if (sel) select(null); else if (o.esc) o.done();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !inSelect) { e.preventDefault(); remove(sel); }
    else if (e.key.startsWith('Arrow') && sel && !inSelect && st.contains(e.target as Element)) { // moves the stack
      e.preventDefault();
      const s = find(sel)!.s;
      s.x += e.key === 'ArrowRight' ? 22 : e.key === 'ArrowLeft' ? -22 : 0;
      s.y += e.key === 'ArrowDown' ? 22 : e.key === 'ArrowUp' ? -22 : 0;
      commit();
      reveal();
    }
  };
  new ResizeObserver((_, ob) => { if (wrap.isConnected) drawWires(); else ob.disconnect(); }).observe(wrap);
  render();
  fit();
  pal.querySelector<HTMLElement>('.svcPi')!.focus({ preventScroll: true });
  intro();
}
