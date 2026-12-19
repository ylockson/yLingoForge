/* SPEECH — speechSynthesis, with the two things Safari/WebKit needs done for us:
   (1) voices arrive late or not at all, so a voice is chosen when one matches and never assumed;
   (2) an utterance that never starts never ends either — every utterance has a watchdog.
   There is NO speech recognition on iOS Safari; practice is recorded, not transcribed. */

export function supported() {
  return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function voices() {
  if (!supported()) return [];
  try { return speechSynthesis.getVoices() ?? []; } catch { return []; }
}

/** Wait (briefly) for the voice list; Safari populates it asynchronously. */
export function voicesReady(timeoutMs = 1500) {
  if (!supported()) return Promise.resolve([]);
  const now = voices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); speechSynthesis.removeEventListener?.('voiceschanged', finish); resolve(voices()); };
    speechSynthesis.addEventListener?.('voiceschanged', finish);
    const timer = setTimeout(finish, timeoutMs);
  });
}

export function voicesFor(lang) {
  const want = String(lang ?? '').toLowerCase().replace('_', '-');
  if (!want) return [];
  return voices().filter((v) => String(v.lang ?? '').toLowerCase().replace('_', '-').startsWith(want));
}

export function pickVoice(lang) {
  const list = voicesFor(lang);
  if (!list.length) return null;
  return list.find((v) => v.default) || list[0];
}

/* A bare two-letter code ('en') is what a dictionary column carries; WebKit reads a voice's
   full tag better, so an unknown voice still names a region. */
const REGION = { en: 'en-US', fr: 'fr-FR', it: 'it-IT', es: 'es-ES', de: 'de-DE', zh: 'zh-CN', pt: 'pt-PT', ru: 'ru-RU', ja: 'ja-JP' };
function langTag(lang) {
  const t = String(lang ?? '').toLowerCase().replace('_', '-');
  return t.includes('-') ? t : (REGION[t] || t);
}

/* iOS unlocks speech inside a user gesture: ANY speak() called while a gesture is being
   processed lifts WebKit's gesture restriction for the whole document, so a space spoken
   on pointerdown is enough for every later speak() from a timer. ONCE is enough — speaking
   it on every press only queues an empty utterance ahead of the real one (and WebKit does
   not reliably report that one finished, which left the card silent). */

let unlocked = false;
let active = null;   // the utterance the platform is holding now (WebKit holds ONE)
export function unlockSpeech() {
  if (!supported() || unlocked) return;
  unlocked = true;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  const clear = () => { if (active === u) active = null; };
  u.onend = clear; u.onerror = clear;
  try { speechSynthesis.speak(u); active = u; } catch { unlocked = false; return; }
  // A lone space is not guaranteed to report didFinish, and WebKit moves to the queue only
  // when it does (PlatformSpeechSynthesizerCocoa tracks a single m_utterance). If it is still
  // the active utterance a moment later, cancel it — the gesture rule was already lifted by
  // the speak() above, so the queue is free for the real utterance. A real speak() that took
  // over in the meantime is left alone.
  setTimeout(() => { if (active === u) { active = null; try { speechSynthesis.cancel(); } catch { /* quiet */ } } }, 200);
}

export function cancelSpeech() {
  if (!supported()) return;
  try { speechSynthesis.cancel(); } catch { /* already quiet */ }
}

/* Android's Pause cuts the clip in flight short. cancelSpeech() alone leaves a speak() promise
   waiting on an utterance the platform has dropped; haltSpeech() ends it at once as
   'Interrupted.' (not a failure — the voice stays unlocked) and clears the queue. */
let activeHalt = null;
export function haltSpeech() {
  const h = activeHalt; activeHalt = null;
  if (h) h();
  cancelSpeech();
}

/** Speak one utterance. Resolves { ok:true } when it ended, { ok:false, why } when it could not. */
export function speak(text, { lang, rate = 1 } = {}) {
  if (!supported()) return Promise.resolve({ ok: false, why: 'This browser has no speech.' });
  const words = String(text ?? '').trim();
  if (!words) return Promise.resolve({ ok: false, why: 'Nothing to say.' });
  if (!lang) return Promise.resolve({ ok: false, why: 'No language chosen for this column.' });

  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    let hard = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (active === u) active = null;
      if (activeHalt === onHalt) activeHalt = null;
      clearTimeout(startWatch);
      if (hard) clearTimeout(hard);
      u.onend = u.onerror = u.onstart = null;
      if (result.why === 'Interrupted.') {
        // Cut short by haltSpeech() (Pause): the queue is already cleared and the gesture
        // permission stands — this is not a dropped primer.
      } else if (!result.ok) {
        // If the primer was dropped (it ran outside a gesture) the document stays locked and
        // every later speak() is silently ignored — let the next real tap prime it again.
        unlocked = false;
        try { speechSynthesis.cancel(); } catch { /* quiet */ }
      }
      resolve(result);
    };
    const onHalt = () => finish({ ok: false, why: 'Interrupted.' });
    activeHalt = onHalt;

    const u = new SpeechSynthesisUtterance(words);
    const voice = pickVoice(lang);
    u.lang = lang;
    if (voice) u.voice = voice; else u.lang = langTag(lang);
    u.rate = rate;
    let startWatch = null;
    u.onstart = () => { started = true; hard = setTimeout(() => finish({ ok: true }), 3000 + words.length * 400); };
    u.onend = () => { finish({ ok: true }); };
    u.onerror = (e) => { finish({ ok: false, why: `Speech error (${e?.error ?? 'unknown'}).` }); };

    const begin = () => {
      if (settled) return;
      active = u;
      // Never started (no voice for this language) — say so instead of waiting forever.
      startWatch = setTimeout(() => { if (!started) { finish({ ok: false, why: `No voice for ${lang} on this device.` }); } }, 2500);
      try { speechSynthesis.speak(u); } catch (e) { finish({ ok: false, why: `Speech refused: ${e?.message ?? e}` }); }
    };

    // Clear the queue first: a left-over utterance (the unlock space, or the previous card)
    // would otherwise hold this one back forever with no event. WebKit drops a speak() issued
    // in the same tick as cancel(), so let the cancel settle for a beat.
    let busy = false;
    try { busy = speechSynthesis.speaking || speechSynthesis.pending; } catch { /* treat as idle */ }
    if (busy) {
      try { speechSynthesis.cancel(); } catch { /* quiet */ }
      setTimeout(begin, 90);
    } else begin();
  });
}
