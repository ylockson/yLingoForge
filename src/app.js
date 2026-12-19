/* THE WIRING — the only file that knows every layer exists.
   State here: which dictionary is open, its setting and columns, the play list order, one player, one wake lock. */

import { el, toast } from './ui/dom.js';
import { paintIcons, setIcon } from './ui/icons.js';
import { renderCards, markCard, openCardMode } from './ui/reader.js';
import { openSettingsView } from './ui/settings-view.js';
import { openDictionariesView } from './ui/dictionaries-view.js';
import { openCardMenu } from './ui/menu.js';
import { openDrawer } from './ui/drawer.js';
import {
  openCopyColumnForm, openAddColumnsForm, openCreateDictionaryForm,
  openManageDictionariesForm, openManageBindingsForm, openPhoneSettingsForm, openHelpForm,
} from './ui/menu-forms.js';
import { openLoopsDialog, openSortDialog } from './ui/card-dialogs.js';
import { openQuiz } from './ui/quiz.js';
import { openQuizSetup } from './ui/quiz-setup.js';
import {
  listDictionaries, loadDictionary, importDictionary, setSort,
} from './data/settings.js';
import { put } from './data/store.js';
import { moved } from './data/rules.js';
import { orderOf } from './data/sort.js';
import { nameFromFile } from './data/import.js';
import { spokenColumns, buildSteps, runSteps, cancel, pause, resume, cancelSpeech } from './audio/player.js';
import { supported as speechSupported, unlockSpeech, voicesReady } from './audio/speak.js';
import { holdScreenOn } from './audio/screen.js';

const $ = (id) => document.getElementById(id);
const cardsHost = $('cards');
const dictTitle = $('dictTitle');
const settingName = $('settingName');
const titleText = document.querySelector('.title-text');
const searchInput = $('searchInput');
const cardMenuBtn = $('cardMenuButton');
const statusLine = $('status');
const searchNote = $('searchNote');
const emptyBox = $('empty');
const playBtn = $('playButton');
const playLabel = $('playLabel');
const playIcon = playBtn.querySelector('[data-icon]');
const quizBtn = $('quizButton');
const practiceBtn = $('practiceButton');
const hideBtn = $('hideButton');
const hideIcon = hideBtn.querySelector('[data-icon]');
const themeBtn = $('themeButton');
const themeIcon = themeBtn.querySelector('[data-icon]');
const searchBtn = $('searchButton');
const stopBtn = $('stopButton');
const blankCurtain = $('blankCurtain');

let dict = null;
let setting = null;
let columns = [];
let order = [];         // the whole dictionary, in display order
let viewOrder = [];     // what the card list shows now (search applied)
let busyCtl = null;     // the run's control (one at a time)
let lockRef = null;     // the wake lock the run holds while it is not paused
let cardView = null;
let loops = Number(localStorage.getItem('ylf-loops')) || 1;   // -1 = never stop
let hideAnswers = false;
let revealed = new Set();   // rows whose answers the user peeked at while Hide is on
let searchQuery = '';
let themeMode = localStorage.getItem('ylf-theme') || null;   // null = follow the phone

const setStatus = (text) => { statusLine.textContent = text; };

/* Android's counter: x/y where you are and how many rows the run covers, plus /z (the whole
   dictionary) once a search or a range narrows it. */
function counterFor(x) {
  const rowCount = (dict?.rows ?? []).length;
  const r = rangeOf();
  const searching = Boolean(searchQuery);
  const y = searching ? viewOrder.length : Math.max(0, r.to - r.from + 1);
  const subset = searching || r.from !== 1 || r.to !== rowCount;
  const pos = Math.max(1, Math.min(x ?? 1, Math.max(1, y)));
  return subset ? `${pos}/${y}/${rowCount}` : `${pos}/${y}`;
}
/* THE PLAY BUTTON'S THREE STATES, Android's own: idle = Play the range (PlayArrow); running =
   Pause (Pause); paused = Resume (PlayArrow). Stop is a separate button in the top bar, shown
   only while a run is going. */
function setPlaying(mode) {
  const label = mode === 'playing' ? 'Pause' : mode === 'paused' ? 'Resume' : 'Play the range';
  playLabel.textContent = label;
  playBtn.setAttribute('aria-label', label);
  setIcon(playIcon, mode === 'playing' ? 'pause' : 'play_arrow');
  stopBtn.hidden = mode === 'idle';
}

/* ---------- range (the rows a run covers) ---------- */

const rangeKey = () => `ylf-range-${dict?.id ?? ''}`;
function rangeOf() {
  if (!dict) return { from: 1, to: (dict?.rows ?? []).length };
  const n = (dict.rows ?? []).length;
  try {
    const r = JSON.parse(localStorage.getItem(rangeKey()) || 'null');
    if (r && Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to >= r.from && r.to <= n) return r;
  } catch { /* fall through to the whole dictionary */ }
  return { from: 1, to: n };
}

/* ---------- what the card list shows ---------- */

function promptNumber() {
  const sp = spokenColumns(columns);
  if (sp.length) return sp[0].number;
  return columns[0]?.number ?? 1;
}
function filteredOrder() {
  if (!searchQuery) return order;
  const q = searchQuery.toLowerCase();
  const rows = dict?.rows ?? [];
  return order.filter((uid) => (rows[uid] ?? []).some((v) => String(v ?? '').toLowerCase().includes(q)));
}
function renderNow() {
  viewOrder = filteredOrder();
  renderCards(cardsHost, {
    rows: dict?.rows ?? [], columns, order: viewOrder,
    onPlay: (uid) => playOne(uid),
    canReorder: canReorder(),
    onMove: (from, to) => moveRow(from, to),
    hideAnswers,
    spoken: new Set(spokenColumns(columns).map((c) => c.number)),
    revealed, onReveal: toggleReveal,
  });
  // The navigation indicator reads x/y[/z] — where you are in the view, its rows, the whole dictionary.
  if (!dict || !order.length) setStatus('');
  else setStatus(counterFor(1));
  if (dict && searchQuery) {
    searchNote.hidden = false;
    searchNote.textContent = viewOrder.length
      ? `${viewOrder.length} of ${(dict.rows ?? []).length} rows match \u201c${searchQuery}\u201d`
      : `No row matches \u201c${searchQuery}\u201d.`;
  } else { searchNote.hidden = true; searchNote.textContent = ''; }
}

/* Reordering is the file's order: it only means something with no search, no sort and no play. */
function canReorder() {
  return Boolean(dict && setting && !searchQuery && !busyCtl && !cardView
    && setting.sort_column == null && (dict.rows ?? []).length > 1);
}

/** A drag drop: the dragged row lands at `to` in the file, and every earlier index shifts. */
function moveRow(from, to) {
  if (!dict || !canReorder()) return;
  const rows = dict.rows ?? [];
  const next = moved(rows, from, to);
  if (next === rows) return;
  // `revealed` is a set of row indices — move each with its row.
  const at = new Map(rows.map((r, i) => [i, next.indexOf(r)]));
  const nextRevealed = new Set();
  for (const uid of revealed) { const i = at.get(uid); if (i !== undefined) nextRevealed.add(i); }
  dict = { ...dict, rows: next };
  revealed = nextRevealed;
  order = orderOf(dict.rows, setting);
  renderNow();
  put('dictionaries', dict).catch(() => toast('Could not save the new order.', { warn: true }));
}

/* ---------- loading the open dictionary ---------- */

async function openDictionary(id) {
  const list = await listDictionaries();
  if (!list.length) {
    dict = null; setting = null; columns = []; order = []; viewOrder = [];
    cardsHost.replaceChildren();
    emptyBox.hidden = false;
    dictTitle.textContent = 'yLingoForge';
    settingName.textContent = '';
    cardMenuBtn.hidden = true;
    setStatus('');
    return;
  }
  const target = list.find((d) => d.id === id) || dict && list.find((d) => d.id === dict.id) || list[0];
  const loaded = await loadDictionary(target.id);
  if (!loaded) return;
  dict = loaded.dict;
  setting = loaded.setting;
  columns = loaded.columns;
  hideAnswers = localStorage.getItem(`ylf-hide:${dict.id}`) === '1';
  revealed = new Set();
  hideBtn.setAttribute('aria-pressed', hideAnswers ? 'true' : 'false');
  setIcon(hideIcon, hideAnswers ? 'visibility_off' : 'visibility');
  hideBtn.setAttribute('aria-label', hideAnswers ? 'Show answers' : 'Hide answers');
  order = orderOf(dict.rows ?? [], setting);
  dictTitle.textContent = dict.name;
  settingName.textContent = setting.name === dict.name ? '' : setting.name;
  emptyBox.hidden = true;
  cardMenuBtn.hidden = false;
  renderNow();
}

/* ---------- card mode (practice): per-field own-voice takes ---------- */

/* Practice takes live in memory only: nothing is written to storage, and closing the card drops
   them. One take per field, replaced on the next attempt — the same rule as the Android app. */
const takes = new Map();
const recordingKey = (dictId, uid, colNumber) => `${dictId}:${uid}:${colNumber}`;
const getRecording = async (key) => takes.get(key) ?? null;
const putRecording = async (key, blob) => { takes.set(key, blob); };
const deleteRecording = async (key) => { takes.delete(key); };

function openCard(pos) {
  if (!dict) { toast('Import a CSV first.'); return; }
  if (busyCtl) { toast('Playing — stop first.'); return; }
  if (cardView) return;
  const at = Math.max(0, Math.min(pos ?? 0, Math.max(0, viewOrder.length - 1)));
  cardView = openCardMode({
    rows: dict.rows ?? [],
    columns,
    order: viewOrder,
    dictId: dict.id,
    startPos: at,
    stopSpeech: () => { cancelSpeech(); },
    getRecording, putRecording, deleteRecording, recordingKey,
    onClose: () => { cardView = null; takes.clear(); },
  });
}

/* ---------- Play All ---------- */

async function playAll() {
  if (!dict) { toast('No dictionary loaded.'); return; }
  if (busyCtl) return;
  if (!speechSupported()) { setStatus('No browser speech available here.'); return; }
  if (!spokenColumns(columns).length) { setStatus('No column is set to speak yet.'); return; }
  const r = rangeOf();
  const full = filteredOrder();
  const uids = full.slice(Math.max(1, r.from) - 1, Math.min(full.length, r.to == null ? full.length : r.to));
  if (!uids.some((uid) => buildSteps(dict.rows ?? [], columns, [uid]).length)) {
    setStatus('Nothing to speak — the spoken columns are empty here.'); return;
  }

  if (cardView) cardView.close();
  unlockSpeech();            // must ride the tap
  const lockP = holdScreenOn();   // the request itself is issued inside the tap, before any await
  await voicesReady(600);
  const ctl = { cancelled: false, paused: false };
  busyCtl = ctl;
  const lock = await lockP;
  if (!lock.held) toast(lock.why, { warn: true });
  else if (ctl.paused || ctl.cancelled) lock.release?.();   // paused while the lock was on its way
  else lockRef = lock;
  setPlaying(ctl.paused ? 'paused' : 'playing');

  // "Never stop" is rounds run back to back until Stop, not one enormous step list.
  const res = { stopped: false, planned: 0, spoken: 0, warnings: [] };
  const rounds = loops === -1 ? Infinity : Math.max(1, Math.floor(Number(loops) || 1));
  for (let pass = 0; pass < rounds && !res.stopped; pass++) {
    for (const uid of uids) {
      const one = await playOne(uid, {
        ctl,
        onCard: () => {
          markCard(cardsHost, uid);
          const at = viewOrder.indexOf(uid);
          if (at >= 0) setStatus(counterFor(searchQuery ? at + 1 : at + 1 - (r.from - 1)));
        },
      });
      res.planned += one.planned; res.spoken += one.spoken; res.warnings.push(...one.warnings);
      if (one.stopped || ctl.cancelled) { res.stopped = true; break; }
    }
  }

  const held = lockRef; lockRef = null;
  held?.release?.();
  setPlaying('idle');
  busyCtl = null;
  markCard(cardsHost, null);
  if (res.warnings.length) toast(`${res.warnings[0].label}: ${res.warnings[0].why}`, { warn: true });
  if (res.stopped) setStatus('Stopped.');
}

/* ONE CARD, PLAYED — the single door into the player (Android's onPlay(listOf(row), …)).
   Play all opens a session and walks every card of its run through it; a long press on a card
   calls it with no session and it opens its own: unlock, wake lock, play, clear. */
async function playOne(uid, { ctl, onStep, onCard } = {}) {
  const none = { stopped: false, planned: 0, spoken: 0, warnings: [] };
  if (!dict) return none;
  if (!speechSupported()) { setStatus('No browser speech available here.'); return none; }
  if (!spokenColumns(columns).length) { setStatus('No column is set to speak yet.'); return none; }
  const steps = buildSteps(dict.rows ?? [], columns, [uid]);
  if (!steps.length) return none;
  if (ctl) return runSteps(steps, { ctl, onStep, onCard: onCard ?? (() => markCard(cardsHost, uid)) });

  if (busyCtl) return none;
  if (cardView) cardView.close();
  unlockSpeech();
  const lockP = holdScreenOn();   // the request itself is issued inside the gesture, before any await
  await voicesReady(600);
  const own = { cancelled: false, paused: false };
  busyCtl = own;
  const lock = await lockP;
  if (!lock.held) toast(lock.why, { warn: true });
  else if (own.paused || own.cancelled) lock.release?.();
  else lockRef = lock;
  setPlaying(own.paused ? 'paused' : 'playing');
  let res;
  try {
    res = await runSteps(steps, { ctl: own, onCard: () => markCard(cardsHost, uid) });
  } finally {
    const held = lockRef; lockRef = null;
    held?.release?.();
    setPlaying('idle');
    busyCtl = null;
    markCard(cardsHost, null);
  }
  if (res?.warnings?.length) toast(`${res.warnings[0].label}: ${res.warnings[0].why}`, { warn: true });
  return res;
}

function stopRun() {
  if (busyCtl) cancel(busyCtl);
}

/* Android's play button while a run is going: Pause cuts the clip in flight short and drops the
   wake lock ("a paused drill is not a run"); Resume replays that clip from its start and takes
   the lock again. Stop is its own button in the top bar, shown only while a run is going. */
function pauseRun() {
  const ctl = busyCtl;
  if (!ctl || ctl.cancelled || ctl.paused) return;
  pause(ctl);
  const held = lockRef; lockRef = null;
  held?.release?.();
  setPlaying('paused');
  setStatus('Paused — tap Resume to carry on.');
}

function resumeRun() {
  const ctl = busyCtl;
  if (!ctl || ctl.cancelled || !ctl.paused) return;
  unlockSpeech();                // must ride the tap
  holdScreenOn().then((lock) => {
    if (!lock.held) { toast(lock.why, { warn: true }); return; }
    if (busyCtl !== ctl || ctl.paused || ctl.cancelled) { lock.release?.(); return; }
    lockRef = lock;
  });
  resume(ctl);
  setPlaying('playing');
  setStatus('Resumed.');
}

/* ---------- the dots menu: loops and rows, sort, go to a card ---------- */

function openCardActions() {
  if (!dict) return;
  openCardMenu([
    { icon: loops === 1 ? 'trending_flat' : 'repeat', label: 'Loops and rows', onPick: editLoops },
    { icon: 'format_list_numbered', label: 'By which column?', onPick: editSort },
    null,
    { icon: 'first_page', label: 'Go to first card', disabled: !viewOrder.length, onPick: () => openCard(0) },
    { icon: 'last_page', label: 'Go to last card', disabled: !viewOrder.length, onPick: () => openCard(viewOrder.length - 1) },
  ]);
}

function editLoops() {
  if (!dict) return;
  const rowCount = (dict.rows ?? []).length;
  const r = rangeOf();
  openLoopsDialog({
    loops, rowCount, from: r.from, to: r.to,
    onSave: ({ loops: l, from, to }) => {
      loops = l;
      localStorage.setItem('ylf-loops', String(l));
      if (from === 1 && to === rowCount) localStorage.removeItem(rangeKey());
      else localStorage.setItem(rangeKey(), JSON.stringify({ from, to }));
    },
  });
}

async function reloadAfterSort() {
  const saved = await loadDictionary(dict.id);
  if (!saved) return;
  dict = saved.dict; setting = saved.setting; columns = saved.columns;
  order = orderOf(dict.rows ?? [], setting);
  renderNow();
}

function editSort() {
  if (!setting) return;
  openSortDialog({
    columns, rows: dict.rows ?? [], setting,
    onSort: async (opt) => {
      await setSort(setting.id, opt);
      await reloadAfterSort();
      const col = columns.find((c) => c.number === opt.column);
      setStatus(`Sorted: ${opt.ending ? 'by ending' : (opt.desc ? 'z\u2013a' : 'a\u2013z')}${col ? ` (${col.label})` : ''}.`);
    },
    onFileOrder: async () => {
      await setSort(setting.id, null);
      await reloadAfterSort();
      setStatus('Sorted: file order.');
    },
  });
}

/* ---------- hide answers ---------- */

function toggleReveal(uid) {
  if (revealed.has(uid)) revealed.delete(uid); else revealed.add(uid);
  renderNow();
}
function hideKey() { return dict ? `ylf-hide:${dict.id}` : null; }
function setHide(on, { persist = true } = {}) {
  hideAnswers = on;
  revealed = new Set();
  if (persist && hideKey()) localStorage.setItem(hideKey(), on ? '1' : '0');
  hideBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  setIcon(hideIcon, on ? 'visibility_off' : 'visibility');
  hideBtn.setAttribute('aria-label', on ? 'Show answers' : 'Hide answers');
  if (dict) renderNow();
}

/* ---------- theme: click toggles light/dark, long-press blanks the screen ---------- */

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
const isDark = () => (themeMode ? themeMode === 'dark' : Boolean(darkQuery?.matches));
function applyTheme() {
  const root = document.documentElement;
  if (themeMode) root.dataset.theme = themeMode; else delete root.dataset.theme;
  const dark = isDark();
  setIcon(themeIcon, dark ? 'dark_mode' : 'light_mode');
  themeBtn.setAttribute('aria-label', dark ? 'Dark mode' : 'Light mode');
}
function toggleTheme() {
  themeMode = isDark() ? 'light' : 'dark';
  localStorage.setItem('ylf-theme', themeMode);
  applyTheme();
}
let lpTimer = null;
let lpFired = false;
themeBtn.addEventListener('pointerdown', () => {
  lpFired = false;
  lpTimer = setTimeout(() => { lpTimer = null; lpFired = true; blankCurtain.hidden = false; }, 550);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => themeBtn.addEventListener(ev, () => {
  if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
}));
themeBtn.addEventListener('click', () => { if (lpFired) { lpFired = false; return; } toggleTheme(); });
blankCurtain.addEventListener('click', () => { blankCurtain.hidden = true; });
darkQuery?.addEventListener?.('change', () => { if (!themeMode) applyTheme(); });

/* ---------- search rows ---------- */

function openSearch() {
  searchInput.hidden = false;
  titleText.hidden = true;
  cardMenuBtn.hidden = true;
  searchInput.focus();
}
function closeSearch() {
  searchInput.value = '';
  searchQuery = '';
  searchInput.hidden = true;
  titleText.hidden = false;
  cardMenuBtn.hidden = !dict;
  if (dict) renderNow();
}
searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim();
  if (dict) renderNow();
});
searchInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSearch(); });
searchInput.addEventListener('blur', () => { if (!searchInput.value.trim() && !searchInput.hidden) closeSearch(); });

/* ---------- the buttons ---------- */

playBtn.addEventListener('click', () => {
  if (!busyCtl) { playAll(); return; }
  if (busyCtl.paused) resumeRun(); else pauseRun();
});
stopBtn.addEventListener('click', stopRun);
/* THE QUIZ BUTTON OPENS ANDROID'S QUIZ SETUP FORM first; Start runs the drill. */
async function openQuizFlow() {
  if (!dict) { toast('Import a CSV first.'); return; }
  if (!filteredOrder().length) { toast('No rows to quiz.'); return; }
  if (cardView) cardView.close();
  let dicts = [];
  try { dicts = (await listDictionaries()).map((d) => ({ id: d.id, name: d.name })); } catch { /* single */ }
  if (!dicts.length) dicts = [{ id: dict.id, name: dict.name ?? 'Dictionary' }];
  const rowCount = (dict.rows ?? []).length;
  const r = rangeOf();
  const firstShown = columns.find((c) => c.number !== promptNumber() && c.shown !== 0 && c.shown !== false && !/breakdown/i.test(c.label ?? ''))
    ?? columns.find((c) => c.number !== promptNumber() && !/breakdown/i.test(c.label ?? ''))
    ?? columns[0];
  const qOrder0 = filteredOrder();
  openQuizSetup({
    dictName: dict.name ?? 'Dictionary',
    dicts, columns, total: rowCount,
    from: r.from, to: r.to,
    forever: loops === -1,
    wanted: qOrder0.length,
    promptCol: promptNumber(),
    answerCol: firstShown?.number ?? null,
    onPickDict: async (id) => {
      if (id === dict.id) { setTimeout(() => openQuizFlow(), 0); return; }
      try { await openDictionary(id); } finally { setTimeout(() => openQuizFlow(), 0); }
    },
    onStart: ({ from, to, forever, wanted, promptCol, answerCol }) => {
      const inRange = qOrder0.filter((uid) => uid + 1 >= from && uid + 1 <= to);
      if (!inRange.length) { toast('No rows in that range.'); return; }
      openQuiz({
        dictName: dict.name ?? 'Dictionary',
        rows: dict.rows ?? [], columns,
        order: inRange, promptCol, answerCol, forever, wanted,
        onClose: (msg) => { if (msg) setStatus(msg); },
      });
    },
  });
}
quizBtn.addEventListener('click', openQuizFlow);
practiceBtn.addEventListener('click', () => { openCard(0); });
hideBtn.addEventListener('click', () => setHide(!hideAnswers));
searchBtn.addEventListener('click', () => {
  if (!dict) return;
  if (searchInput.hidden) openSearch(); else closeSearch();
});
cardMenuBtn.addEventListener('click', openCardActions);

/* ---------- the menu drawer (hamburger) ---------- */

function openDictionariesSheet() {
  openDictionariesView({
    currentId: dict?.id ?? null,
    onPick: async (id) => { await openDictionary(id); },
    onClose: () => {},
    onChanged: async () => { await openDictionary(dict?.id); },
    onSettings: () => {
      if (!dict) { toast('Import a CSV first.'); return; }
      openSettingsView({
        dictId: dict.id,
        onClose: () => {},
        onChanged: async () => { await openDictionary(dict?.id); },
        onPick: async (id) => { await openDictionary(id); },
      });
    },
  });
}

function openCardSettings() {
  if (!dict) { toast('Import a CSV first.'); return; }
  openSettingsView({
    dictId: dict.id,
    onClose: () => {},
    onChanged: async () => { await openDictionary(dict?.id); },
    onPick: async (id) => { await openDictionary(id); },
  });
}

const reloadOpen = async () => { await openDictionary(dict?.id ?? null); };

$('titleButton').addEventListener('click', () => {
  if (busyCtl) return;
  openDrawer([
    { icon: 'folder_open', label: 'Open dictionary', subtitle: 'Choose one of your dictionaries, and set its pause', onPick: openDictionariesSheet },
    { icon: 'add', label: 'Create dictionary', subtitle: 'Bring a dictionary file in, under a name you give it',
      onPick: () => openCreateDictionaryForm({ onPick: async (id) => { await openDictionary(id); } }) },
    { icon: 'tune', label: 'Card settings', subtitle: 'What each column shows, speaks and repeats — and in which voice', onPick: openCardSettings },
    { icon: 'content_copy', label: 'Copy a column to the clipboard', subtitle: 'Take one column’s words — ready to paste into an AI prompt',
      onPick: () => { if (!dict) { toast('Import a CSV first.'); return; } openCopyColumnForm({ dictId: dict.id }); } },
    { icon: 'playlist_add', label: 'Add dictionary columns from clipboard', subtitle: 'Paste the table an AI answered with, and append it as new columns',
      onPick: () => { if (!dict) { toast('Import a CSV first.'); return; } openAddColumnsForm({ dictId: dict.id, settingId: setting?.id, onChanged: async () => { await openDictionary(dict.id); } }); } },
    { icon: 'format_list_numbered', label: 'Manage dictionaries', subtitle: 'Rename, share or delete one of your dictionaries',
      onPick: () => openManageDictionariesForm({ currentId: dict?.id ?? null, onChanged: reloadOpen, onPick: async (id) => { await openDictionary(id); } }) },
    { icon: 'link', label: 'Manage bindings', subtitle: 'Rename a saved setting, delete one, or give one to every dictionary',
      onPick: () => openManageBindingsForm({ onChanged: reloadOpen }) },
    { icon: 'settings', label: 'Settings', subtitle: 'Settings that belong to this phone, not to a dictionary',
      onPick: () => openPhoneSettingsForm({
        themeMode: themeMode || 'system',
        onTheme: (mode) => {
          themeMode = mode === 'system' ? null : mode;
          if (themeMode) localStorage.setItem('ylf-theme', themeMode); else localStorage.removeItem('ylf-theme');
          applyTheme();
        },
      }) },
    { icon: 'question_mark', label: 'Help', subtitle: 'What the buttons do', onPick: openHelpForm },
  ]);
});

/* Import from the empty screen: same path as the dictionaries sheet. */
$('emptyImport').addEventListener('click', () => {
  const input = el('input', { type: 'file', accept: '.csv,.txt,text/csv,text/plain' });
  input.style.display = 'none';
  document.body.append(input);
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.remove();
    if (!f) return;
    try {
      const res = await importDictionary(await f.text(), nameFromFile(f.name));
      if (!res?.ok) { toast(`Import failed: ${res?.reason ?? 'unknown'}`, { warn: true }); return; }
      await openDictionary(res.id);
      toast(`Imported ${res.name}: ${res.rows} rows.`);
    } catch (e) {
      toast(`Import failed: ${e?.message || e}`, { warn: true });
    }
  });
  input.click();
});

/* ---------- boot ---------- */

async function registerShell() {
  if (!('serviceWorker' in navigator)) { setStatus('This browser cannot run offline.'); return; }
  try { await navigator.serviceWorker.register('./sw.js'); }
  catch (e) { setStatus('Offline shell failed: ' + (e?.message || e)); }
}

/* THE CONTROLS ROW SCROLLS when the phone cannot hold every button, and it says so: an
   ellipsis over a fade at the trailing edge while there is still more to the right. */
const controlsWrap = $('controlsWrap');
const controlsRow = controlsWrap?.querySelector('.controls-row');
function updateControlsCue() {
  if (!controlsWrap || !controlsRow) return;
  const more = controlsRow.scrollWidth - controlsRow.clientWidth - controlsRow.scrollLeft > 1;
  controlsWrap.classList.toggle('more', more);
}
if (controlsRow) {
  controlsRow.addEventListener('scroll', updateControlsCue, { passive: true });
  window.addEventListener('resize', updateControlsCue);
  if (window.ResizeObserver) new ResizeObserver(updateControlsCue).observe(controlsRow);
  document.fonts?.ready?.then(updateControlsCue);
}

paintIcons();
updateControlsCue();
applyTheme();
registerShell();
openDictionary(null).catch((e) => {
  setStatus('Could not open the library: ' + (e?.message || e));
});

// Ask the browser for voices early — iOS fills them in on its own time.
voicesReady(1200);
