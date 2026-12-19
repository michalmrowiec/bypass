// Cloud save: the link under the game, its dialog and when to sync. A native dialog, so the game's own modal stays untouched.
import { cleanCode, connect, deleteCloud, dirty, disconnect, keepCloud, keepLocal, link, showCode, sync, turnOn, type Data, type Result } from './cloud';
import { COMPANIES } from './roguelike';
import { backupData, backupText, downloadBackup } from './storage';

const btn = document.getElementById('cloudBtn')!;
const dlg = document.createElement('dialog');
dlg.className = 'cloud';
dlg.setAttribute('aria-labelledby', 'cloudTitle');
const $ = <T extends HTMLElement = HTMLElement>(id: string) => dlg.querySelector<T>('#' + id)!;
let last: Result = { s: 'off' };

const SAFE = ' Your save on this device is safe.';
const OLD = 'This page runs an older version of the game than the cloud save, so the two are not synced.' + SAFE;
// The header always says which of these it is: [button, sentence in the dialog and the tooltip].
const STATES = {
  off: ['off', 'Not connected. Progress is saved only on this device.'],
  syncing: ['syncing…', 'Connected. Sending the latest changes…'],
  ok: ['saved', 'Connected. Everything is saved in the cloud, last change '],
  offline: ['offline', 'Connected, but the last sync failed.' + SAFE + ' The game keeps trying.'],
  choose: ['choose save', 'Two different saves: click to choose which one to keep.'],
  old: ['not synced', OLD],
};
function mark(busy = false): void {
  const l = link(), s = !l ? 'off' : last.s === 'offline' || last.s === 'choose' || last.s === 'old' ? last.s : busy || last.s !== 'ok' ? 'syncing' : 'ok';
  const text = STATES[s][1] + (s === 'ok' ? when(l?.at) + '.' : '');
  btn.dataset.s = s;
  btn.title = 'Cloud save. ' + text;
  btn.querySelector('span')!.textContent = 'cloud: ' + STATES[s][0];
  const line = dlg.querySelector<HTMLElement>('#cState');
  if (line) { line.dataset.s = s; line.textContent = text; }
}
const when = (at?: number) => (at ? new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

// Numbers and known names only: a cloud save is not trusted as HTML.
function about(d: Data): string {
  const read = (k: string) => { try { return JSON.parse(d[k] ?? 'null'); } catch { return null; } };
  const R = read('bypass:run')?.R, done = read('bypass:breached');
  return '<p>run: ' + (R ? (R.mode ? 'Rootkit · ' : R.deck ? 'Deck · ' : '') + (COMPANIES[R.company]?.name ?? '?') + ' · iteration ' + (+R.loop + 1) + ' · room ' + (+R.section + 1) : 'none')
    + '<br>companies breached: ' + (Array.isArray(done) ? done.length : 0) + '</p>';
}

function render(): void {
  const l = link(), head = "<h2 id='cloudTitle'>cloud save</h2>", close = "<button class='btn' id='cClose'>Close</button>";
  if (last.s === 'choose') {
    const { code, remote } = last;
    const side = (id: string, name: string, time: string, d: Data) => '<section><h3>' + name + "</h3><p class='meta'>" + time + '</p>' + about(d)
      + "<button class='btn go' id='" + id + "'>Keep this one</button><button class='savelink' id='" + id + "Copy'>download a copy</button></section>";
    dlg.innerHTML = "<h2 id='cloudTitle'>two different saves</h2><p>Both changed since the last sync. The one you do not keep is replaced whole, with its run, unlocks and records.</p><div class='sides'>"
      + side('cMine', 'This device', 'last synced ' + when(l?.at), backupData()) + side('cCloud', 'Cloud', 'saved ' + when(remote.at), remote.data)
      + "</div><div class='row'><button class='btn' id='cClose'>" + (l ? 'Decide later' : 'Cancel') + '</button></div>';
    $('cMine').onclick = () => act(() => keepLocal(code, remote));
    $('cCloud').onclick = () => act(() => keepCloud(code, remote));
    $('cMineCopy').onclick = () => downloadBackup(backupText(backupData()));
    $('cCloudCopy').onclick = () => downloadBackup(backupText(remote.data));
  } else if (l) {
    dlg.innerHTML = head + "<p role='status' id='cState'></p><div class='codeline'><input id='cCode' aria-label='your code' readonly value='" + showCode(l.code) + "'><button class='btn go' id='cCopy'>Copy</button></div>"
      + '<p>Enter this code on your other device. Anyone who has it can open your save, and a lost code cannot be recovered.</p>'
      + "<div class='row'><button class='btn' id='cOff'>Disconnect</button><button class='btn' id='cDel'>Delete from cloud</button>" + close + '</div>';
    const field = $<HTMLInputElement>('cCode');
    field.onfocus = () => field.select();
    $('cCopy').onclick = async () => {
      // A frame may block the Clipboard API; the old copy command still works there, and the code stays selected.
      const ok = await navigator.clipboard.writeText(field.value).then(() => true, () => { field.focus(); return document.execCommand('copy'); });
      if (ok) $('cCopy').textContent = 'Copied';
    };
    $('cOff').onclick = () => act(async () => { disconnect(); return { s: 'off' }; });
    $('cDel').onclick = () => {
      $('cDel').textContent = 'Sure? Delete';
      $('cDel').onclick = () => act(async () => ({ s: await deleteCloud() ? 'off' : 'offline' }));
    };
  } else {
    const note = last.s === 'gone' ? 'There is no cloud save under this code.' : last.s === 'old' ? OLD : last.s === 'offline' ? 'Could not reach the cloud. Try again later.' + SAFE : '';
    dlg.innerHTML = head + "<p>Play on any device: your progress and the run in progress follow one code. No account.</p><p role='status' class='warn' id='cNote'>" + note + '</p>'
      + "<div class='row'><button class='btn go' id='cOn'>Turn on</button></div>"
      + "<form class='codeline' id='cForm'><input id='cIn' aria-label='code from another device' placeholder='or a code from another device' autocomplete='off' autocapitalize='characters' spellcheck='false'><button class='btn'>Connect</button></form>"
      + '<p class="meta">What is stored: your game save, when it was saved, and a scrambled form of the code. It is kept in the EU and removed after 12 months without changes, or at once with Delete from cloud. The server host, Cloudflare, sees your IP address.</p>'
      + "<div class='row'>" + close + '</div>';
    $('cOn').onclick = () => act(turnOn);
    $('cForm').onsubmit = (e) => {
      e.preventDefault();
      const code = cleanCode($<HTMLInputElement>('cIn').value);
      if (code) void act(() => connect(code)); else $('cNote').textContent = 'A code has 20 letters and digits.';
    };
  }
  $('cClose').onclick = () => dlg.close();
  mark();
}

function take(r: Result): void {
  if (r.s === 'reload') return location.reload();
  last = r;
  mark();
}

async function act(f: () => Promise<Result>): Promise<void> {
  dlg.inert = true;
  take(await f());
  dlg.inert = false;
  render();
}

let sent = 0;
// Waits for the player after a conflict, and for an updated page after a newer save.
async function tick(pull: boolean, start = false): Promise<void> {
  if (!link() || last.s === 'choose' || last.s === 'old') return;
  sent = Date.now();
  mark(true);
  const was = last.s, r = await sync(pull);
  take(r);
  if (start && r.s === 'choose' && !dlg.open) dlg.showModal();
  if (dlg.open && (start || r.s !== was)) render();
}

export function initCloud(): void {
  if (!import.meta.env.VITE_CLOUD) return;
  document.body.append(dlg);
  document.getElementById('cloudSave')!.hidden = btn.hidden = false;
  btn.onclick = document.getElementById('cloudLink')!.onclick = () => { render(); dlg.showModal(); };
  mark();
  dlg.onkeydown = (e) => e.stopPropagation(); // the game listens on the document
  dlg.onclose = () => { if (!link()) last = { s: 'off' }; };
  void tick(true, true);
  // A change shows as syncing at once and goes out within seconds, at most every 10 s: the free server has a daily limit.
  setInterval(() => {
    if (!dirty() && last.s !== 'offline') return;
    mark(true);
    if (Date.now() - sent > 10_000) void tick(last.s === 'offline');
  }, 2000);
  document.addEventListener('visibilitychange', () => void tick(!document.hidden));
}
