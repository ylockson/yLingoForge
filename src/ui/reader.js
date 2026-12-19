/* THE READER — the list of cards, and the full-screen card mode it opens.
   Playing the row is the app's job (one player, one wake lock); this file only draws and collects taps. */

import { el, clear, toast } from './dom.js';
import { shownColumns, spokenColumns } from '../audio/player.js';
import { startRecording } from '../audio/record.js';
import { icon } from './icons.js';

const LONG = 34; // field text longer than this is drawn smaller so the card stays readable

function field(col, text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  return el('div', { class: 'field' },
    el('span', { class: t.length > LONG ? 'value small' : 'value', text: t })
  );
}

export function renderCards(host, { rows, columns, order, onPlay = null, canReorder = false, onMove = null, hideAnswers = false, spoken = null, revealed = null, onReveal = null }) {
  const cols = shownColumns(columns);
  // Hide answers withholds the SPOKEN columns; columns that are not spoken stay visible — they are the prompt.
  const spokenSet = spoken instanceof Set ? spoken : new Set(spoken || []);
  const frag = document.createDocumentFragment();
  const masked = (c, text) => {
    const t = String(text ?? '').trim();
    if (!t) return null;
    return el('div', { class: 'field' },
      el('span', { class: 'value masked', text: '•'.repeat(Math.min(12, Math.max(3, t.length))), 'aria-label': 'Hidden' })
    );
  };
  order.forEach((uid, pos) => {
    const row = rows[uid] ?? [];
    const concealed = hideAnswers && !(revealed && revealed.has(uid));
    const card = el('article', { class: 'card', 'data-uid': uid, 'data-pos': pos },
      el('span', { class: 'num', text: String(pos + 1) }),
      el('div', { class: 'fields' }, cols.map((c) => (concealed && spokenSet.has(c.number)
        ? masked(c, row[c.number - 1])
        : field(c, row[c.number - 1]))))
    );
    if (hideAnswers) {
      const isOpen = Boolean(revealed && revealed.has(uid));
      const eye = el('button', {
        class: 'card-eye icon bare', type: 'button',
        'aria-label': isOpen ? "Hide this row's answers" : 'Reveal this row',
        'aria-pressed': isOpen ? 'true' : 'false',
      }, icon(isOpen ? 'visibility' : 'visibility_off', 20));
      eye.addEventListener('click', (ev) => { ev.stopPropagation(); onReveal?.(uid); });
      card.append(eye);
    }
    // The grip goes LAST — right-justified on the card's first line (his instruction, 2026-12-19).
    if (canReorder) card.append(el('button', { class: 'card-grip icon bare', type: 'button', 'aria-label': 'Drag to reorder', tabindex: '-1' }, icon('drag_handle', 20)));
    // A long press simply plays the card — Android's RowCard.onLongPress; the outline says it can be held.
    // The card plays when the armed hold ENDS, however the press ends: lift (pointerup / touchend)
    // or cancel (pointercancel / touchcancel — iOS cancels the touch for its own long-press
    // gesture, and a slight finger drift lets a pan-y scroll claim it). Those listeners sit on
    // `window` in the capture phase, installed at press start and removed when the press ends, so
    // a touch that is retargeted, leaves the card or is cancelled still ends the press. Only one
    // press is ever tracked; a new press aborts the previous one.
    let lpTimer = null, held = false, consumed = false;
    // A completed hold waiting for its click to fire the play (armed), plus its fallback timer.
    let armed = false, armTimer = null;
    const END_EVENTS = ['pointerup', 'touchend', 'pointercancel', 'touchcancel'];
    const stopHold = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } };
    const disarm = () => {
      if (armTimer) { clearTimeout(armTimer); armTimer = null; }
      armed = false;
    };
    const abortPress = () => {
      stopHold();
      disarm();
      for (const evName of END_EVENTS) window.removeEventListener(evName, endPress, true);
      held = false;
      card.classList.remove('held');
      if (activeAbort === abortPress) activeAbort = null;
    };
    const fire = (via) => {
      if (!armed) return;
      disarm();
      consumed = true;
      onPlay?.(uid);
    };
    // The hold itself is not a gesture iOS Safari honours for speechSynthesis and the wake lock
    // (the primer is dropped and wakeLock.request() refused when it starts on touchstart or a bare
    // timer), so playback starts when the press ends — from the click a lift produces.
    const endPress = (ev) => {
      stopHold();
      for (const evName of END_EVENTS) window.removeEventListener(evName, endPress, true);
      if (activeAbort === abortPress) activeAbort = null;
      if (!held) { card.classList.remove('held'); return; }
      held = false;
      card.classList.add('held');
      setTimeout(() => card.classList.remove('held'), 400);
      // A cancelled touch never gets a click — play from the event that ended the hold.
      if (ev?.type === 'pointercancel' || ev?.type === 'touchcancel') { armed = true; fire('cancel'); return; }
      // A lifted touch is followed by its click, and a click is the gesture iOS Safari is known
      // to honour for speech and the wake lock (the Play button plays from one). So play there;
      // if the browser delivers no click at all, the beat-long timer plays instead.
      armed = true;
      armTimer = setTimeout(() => { armTimer = null; fire('timer'); }, 150);
    };
    card.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (activeAbort) activeAbort();
      disarm();
      held = false;
      consumed = false;
      stopHold();
      for (const evName of END_EVENTS) window.addEventListener(evName, endPress, true);
      activeAbort = abortPress;
      lpTimer = setTimeout(() => { lpTimer = null; held = true; card.classList.add('held'); }, 450);
    });
    card.addEventListener('pointerleave', (ev) => { if (ev.pointerType !== 'touch') abortPress(); });
    card.addEventListener('contextmenu', (ev) => ev.preventDefault());
    // A tap does what Android's RowCard.onClick does: with Hide answers it reveals the row; otherwise nothing.
    card.addEventListener('click', () => {
      if (armed) { fire('click'); return; }
      if (consumed) { consumed = false; return; }
      if (hideAnswers && onReveal) onReveal(uid);
    });
    if (canReorder && onMove) bindReorder(host, card, onMove);
    frag.append(card);
  });
  host.replaceChildren(frag);
}

/* The single active long-press: a new press aborts the previous one (and its window listeners). */
let activeAbort = null;

/* Reordering by dragging a card's grip — Android's RowCard drag handle. The card follows the
   finger (transform only) and steps to the slot whose midpoint the card's centre has passed;
   the drop is the file's order, so it goes to the dictionary as a write. */
function bindReorder(host, card, onMove) {
  const grip = card.querySelector('.card-grip');
  if (!grip) return;
  grip.addEventListener('click', (ev) => { ev.stopPropagation(); });
  grip.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    try { grip.setPointerCapture(ev.pointerId); } catch { /* no capture */ }
    const startY = ev.clientY;
    const self = card.getBoundingClientRect();
    const selfMid = self.top + self.height / 2;
    card.classList.add('dragging');
    const move = (e) => {
      const dy = e.clientY - startY;
      card.style.transform = `translateY(${dy}px)`;
    };
    const up = (e) => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      try { grip.releasePointerCapture(ev.pointerId); } catch { /* gone */ }
      card.style.transform = '';
      card.classList.remove('dragging');
      const centre = selfMid + (e.clientY - startY);
      const others = [...host.querySelectorAll('.card')].filter((c) => c !== card);
      let target = 0;
      for (const c of others) {
        const r = c.getBoundingClientRect();
        if (r.top + r.height / 2 < centre) target++;
      }
      const from = Number(card.dataset.uid);
      if (target !== Number(card.dataset.pos)) onMove?.(from, target);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}

export function markCard(host, uid) {
  for (const n of host.querySelectorAll('.card.active')) n.classList.remove('active');
  if (uid == null) return;
  const card = host.querySelector(`.card[data-uid="${uid}"]`);
  if (!card) return;
  card.classList.add('active');
  // Android follow-along: scroll only when the playing row is not fully in view, and then bring it
  // to the top of the list. Re-centring on every step lurched the list and pushed the next card off.
  const view = host.getBoundingClientRect();
  const r = card.getBoundingClientRect();
  if (r.top < view.top || r.bottom > view.bottom) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

/**
 * Full-screen card mode: large fields, Prev/Next, swipe, and per-field own-voice practice.
 * opts: { rows, columns, order, startPos, dictId, recordingKey, get/put/deleteRecording, stopSpeech(), onClose() }
 */
export function openCardMode(opts) {
  const { rows, columns, order, dictId, startPos = 0, stopSpeech, onClose } = opts;
  const shown = shownColumns(columns);
  const spoken = new Set(spokenColumns(columns).map((c) => c.number));

  let pos = Math.max(0, Math.min(order.length - 1, startPos));
  let closed = false;
  let drawToken = 0;
  let rec = null;            // { key, btn, handle } while a recording runs
  let own = null;            // { audio, url } currently playing
  const clips = new Map();   // "uid:num" -> { url, audio } precached so play() stays inside the tap

  const root = el('div', { class: 'cardmode', role: 'dialog', 'aria-label': 'Card' });
  const posLabel = el('span', { class: 'cm-pos' });
  const prevBtn = el('button', { 'aria-label': 'Previous', onclick: () => go(-1) }, icon('chevron_left'));
  const nextBtn = el('button', { 'aria-label': 'Next', onclick: () => go(1) }, icon('chevron_right'));
  const body = el('div', { class: 'cm-body' });

  root.append(
    el('header', { class: 'cm-top' },
      el('button', { class: 'icon', 'aria-label': 'Close', onclick: () => close() }, icon('close')),
      posLabel
    ),
    body,
    el('nav', { class: 'cm-nav' }, prevBtn, nextBtn)
  );
  document.body.append(root);

  for (const [k, v] of Object.entries({ getRecording: opts.getRecording, putRecording: opts.putRecording, deleteRecording: opts.deleteRecording })) {
    if (!v) throw new Error(`card mode needs ${k}`);
  }

  function stopOwn() {
    if (!own) return;
    try { own.audio.pause(); } catch { /* gone */ }
    own = null;
  }
  function stopClips() {
    stopOwn();
    for (const v of clips.values()) { try { v.audio.pause(); } catch { /* gone */ } URL.revokeObjectURL(v.url); }
    clips.clear();
  }
  function stopRec() {
    if (!rec) return;
    try { rec.handle.stop(); } catch { /* already stopping */ }
  }
  function releaseOthers(uid) {
    for (const k of [...clips.keys()]) {
      if (!k.startsWith(`${uid}:`)) {
        const v = clips.get(k);
        try { v.audio.pause(); } catch { /* gone */ }
        URL.revokeObjectURL(v.url);
        clips.delete(k);
      }
    }
  }

  async function playOwn(key) {
    let c = clips.get(key);
    if (!c) {
      const blob = await opts.getRecording(key);
      if (!blob) { toast('That clip is gone.', { warn: true }); return; }
      c = { url: URL.createObjectURL(blob), audio: null };
      c.audio = new Audio(c.url);
      clips.set(key, c);
    }
    stopOwn();
    stopSpeech?.();
    try { c.audio.currentTime = 0; await c.audio.play(); own = c; } catch (e) { toast(`Could not play the clip (${e?.name || 'error'}).`, { warn: true }); }
  }

  async function toggleMic(key, btn) {
    if (rec) { if (rec.key === key) { stopRec(); } else { toast('Stop the other recording first.'); } return; }
    stopSpeech?.();
    stopOwn();
    const handle = await startRecording({ maxSeconds: 10 });
    if (!handle.ok) { toast(handle.why, { warn: true }); return; }
    rec = { key, btn, handle };
    btn.replaceChildren(icon('stop'), el('span', { text: 'Stop' }));
    btn.classList.add('danger');
    const result = await handle.done;
    const wasKey = key;
    rec = null;
    if (closed) return;
    if (result.ok) {
      await opts.putRecording(wasKey, result.blob);
      toast('Recorded.');
    } else {
      toast(result.why, { warn: true });
    }
    if (!closed) draw();
  }

  async function draw() {
    const token = ++drawToken;
    const uid = order[pos];
    if (uid == null) return;
    releaseOthers(uid);
    posLabel.textContent = `${pos + 1}/${order.length}`;
    prevBtn.disabled = pos === 0;
    nextBtn.disabled = pos >= order.length - 1;

    const row = rows[uid] ?? [];
    clear(body);
    const frag = document.createDocumentFragment();
    let firstDrawn = true;
    for (const col of shown) {
      const text = String(row[col.number - 1] ?? '').trim();
      if (!text && !spoken.has(col.number)) continue;
      const small = text.length > LONG || !firstDrawn;
      firstDrawn = false;
      const block = el('section', { class: 'cm-field' },
        el('div', { class: small ? 'value small' : 'value', text: text || '—' })
      );
      if (spoken.has(col.number)) {
        const key = opts.recordingKey(dictId, uid, col.number);
        const mic = el('button', { class: 'small-btn', onclick: () => toggleMic(key, mic) }, icon('mic'), el('span', { text: 'Record' }));
        const tools = el('div', { class: 'cm-tools' }, mic);
        withClip(key, tools, mic, token);
        block.append(tools);
      }
      frag.append(block);
    }
    body.append(frag);
    body.scrollTop = 0;
  }

  async function withClip(key, tools, mic, token) {
    const blob = await opts.getRecording(key);
    if (token !== drawToken || !blob) return;
    let c = clips.get(key);
    if (!c) {
      c = { url: URL.createObjectURL(blob), audio: null };
      c.audio = new Audio(c.url);
      clips.set(key, c);
    }
    tools.insertBefore(
      el('button', { class: 'small-btn', onclick: () => playOwn(key) }, icon('play_arrow'), el('span', { text: 'Mine' })),
      mic
    );
    tools.append(el('button', {
      class: 'small-btn danger', 'aria-label': 'Delete clip',
      onclick: async () => {
        stopOwn();
        await opts.deleteRecording(key);
        const old = clips.get(key);
        if (old) { URL.revokeObjectURL(old.url); clips.delete(key); }
        toast('Clip deleted.');
        if (!closed) draw();
      }
    }, icon('delete')));
  }

  function go(delta) {
    const to = pos + delta;
    if (to < 0 || to >= order.length) return;
    stopRec();
    stopOwn();
    stopSpeech?.();
    pos = to;
    draw();
  }

  // Swipe left/right moves between cards; a vertical slop is not a swipe.
  let sx = 0, sy = 0, tracking = false;
  root.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { tracking = false; return; }
    const t = e.touches[0];
    if (t.clientX < 28 || t.clientX > window.innerWidth - 28) { tracking = false; return; } // let iOS edge-back be
    sx = t.clientX; sy = t.clientY; tracking = true;
  }, { passive: true });
  root.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 45) go(dx < 0 ? 1 : -1);
  }, { passive: true });

  // Open with its own history entry so the iOS back gesture closes card mode, not the app.
  const openedState = { cardMode: true };
  try { history.pushState(openedState, ''); } catch { /* sandboxed */ }
  const onPop = () => { if (!closed) close(true); };
  window.addEventListener('popstate', onPop);

  function close(fromHistory = false) {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    if (!fromHistory) { try { history.back(); } catch { /* nothing pushed */ } }
    stopRec();
    stopClips();
    stopSpeech?.();
    root.remove();
    onClose?.();
  }

  draw();
  return { close, go };
}
