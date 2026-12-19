/* THE PLAYER — Play All's steps, built purely, run with pause, resume and cancellation.
   A step is ONE utterance. The card is highlighted as it speaks. */

import { columnsInOrder, isSpoken, isShown } from '../data/rules.js';
import { speak, cancelSpeech, haltSpeech } from './speak.js';

/** The columns the reader speaks: spoken and on screen — Android's spokenCols. Hidden columns are never spoken. */
export function spokenColumns(columns) {
  return columnsInOrder(columns).filter((c) => isSpoken(c) && isShown(c));
}

/** What a card shows, in order. */
export function shownColumns(columns) {
  return columnsInOrder(columns).filter((c) => c.shown);
}

/**
 * Expand the play list: loops × rows [from..to] (1-based, display order) × spoken columns × repeats.
 * `order` is the display order of file-row indices (uid = file-row index, so sorting never renames a card).
 */
export function buildSteps(rows, columns, order, { loops = 1, from = 1, to = null } = {}) {
  const cols = spokenColumns(columns);
  const last = Math.min(order.length, to == null ? order.length : to);
  const first = Math.max(1, from);
  const passes = Math.max(1, Math.floor(Number(loops) || 1));
  const steps = [];
  for (let pass = 0; pass < passes; pass++) {
    for (let i = first - 1; i < last; i++) {
      const uid = order[i];
      const row = rows[uid] ?? [];
      for (const col of cols) {
        const text = String(row[col.number - 1] ?? '').trim();
        if (!text) continue;
        const repeat = Math.max(1, Math.floor(Number(col.repeats) || 1));
        for (let r = 0; r < repeat; r++) {
          steps.push({ pass, uid, col: col.number, label: col.label, text, lang: col.language, delay: Number(col.delay ?? 0.5) });
        }
      }
    }
  }
  return steps;
}

/** A wait that ends early when the control is cancelled or paused. */
export function interruptibleWait(ms, ctl) {
  return new Promise((resolve) => {
    if (ctl.cancelled || ctl.paused || ms <= 0) { resolve(); return; }
    const done = () => { clearTimeout(timer); ctl._wake = null; resolve(); };
    const timer = setTimeout(done, ms);
    ctl._wake = done;
  });
}

/* Android's Pause: the clip in flight is cut short, and Resume plays that step again from its
   start (Android's TTS cannot resume an utterance in any case). The run holds on the step. */
export function pause(ctl) {
  if (!ctl || ctl.cancelled || ctl.paused) return;
  ctl.paused = true;
  haltSpeech();
  if (ctl._wake) ctl._wake();
}

export function resume(ctl) {
  if (!ctl || ctl.cancelled || !ctl.paused) return;
  ctl.paused = false;
  const go = ctl._hold; ctl._hold = null;
  if (go) go();
}

/** Holds a paused run here until Resume or Stop. */
export function holdWhilePaused(ctl) {
  if (ctl.cancelled || !ctl.paused) return Promise.resolve();
  return new Promise((resolve) => { ctl._hold = resolve; });
}

export function cancel(ctl) {
  ctl.cancelled = true;
  ctl.paused = false;
  if (ctl._wake) ctl._wake();
  const go = ctl._hold; ctl._hold = null;
  if (go) go();
}

/**
 * Run the steps. speakFn and wait are injectable so the sequence is testable without audio.
 * Answers what really happened: how many were spoken, which languages had no voice.
 */
export async function runSteps(steps, { ctl = { cancelled: false }, speakFn = speak, wait = interruptibleWait, onCard, onStep } = {}) {
  let spoken = 0;
  let lastUid = null;
  const warnings = [];
  const seen = new Set();
  const stopped = () => ({ stopped: true, planned: steps.length, spoken, warnings });

  for (let i = 0; i < steps.length;) {
    if (ctl.cancelled) return stopped();
    if (ctl.paused) { await holdWhilePaused(ctl); continue; }
    const step = steps[i];
    if (onCard && step.uid !== lastUid) { lastUid = step.uid; onCard(step.uid, i); }
    onStep?.(step, i);
    const res = await speakFn(step.text, { lang: step.lang });
    if (ctl.cancelled) return stopped();
    if (ctl.paused) continue;   // cut short by Pause: Resume replays this step
    if (res.ok) spoken++;
    else if (res.why !== 'Interrupted.' && !seen.has(step.lang)) {
      seen.add(step.lang);
      warnings.push({ lang: step.lang, label: step.label, why: res.why });
    }
    await wait((Number(step.delay) || 0) * 1000, ctl);
    if (ctl.cancelled) return stopped();
    if (ctl.paused) continue;   // paused in the gap: Resume replays this step
    i++;
  }
  return { stopped: false, planned: steps.length, spoken: spoken, warnings };
}

export { cancelSpeech };
