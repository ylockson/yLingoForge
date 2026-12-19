/* QUIZ — Android's QuizScreen, ported: the deck's own columns pose the question, the
   browser cannot hear the language (iOS Safari has no speech recognition), so the answer is
   recorded and the ear judges it, as Android does where nothing can judge. A wrong card goes
   to the back of the basket and comes round again; a right one moves on after 3 s; the
   finished run prints Android's report table. */
import { el, toast } from './dom.js';
import { icon } from './icons.js';
import { speak, unlockSpeech, haltSpeech } from '../audio/speak.js';
import { startRecording } from '../audio/record.js';
import { englishName } from '../data/language.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const hasHan = (s) => /[\u3400-\u9fff\uf900-\ufaff]/u.test(String(s ?? ''));
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const isShown = (c) => !(c.shown === 0 || c.shown === false);
const isSpoken = (c) => isShown(c) && !!(c.spoken === 1 || c.spoken === true);

export function openQuiz({
  dictName = 'Dictionary', rows = [], columns = [], order = [],
  promptCol, answerCol = null, forever = false, wanted = 0, onClose,
}) {
  const cols = columns ?? [];
  const colOf = (n) => cols.find((c) => c.number === n) ?? cols[n - 1] ?? null;
  const qcol = colOf(promptCol);
  const acol = colOf(answerCol)
    ?? cols.find((c) => c.number !== promptCol && !/breakdown/i.test(String(c.label ?? '')));
  const answerN = acol?.number ?? null;
  const promptLang = qcol?.language || acol?.language
    || cols.find((c) => isShown(c) && c.language)?.language || '';
  const answerLang = acol?.language || promptLang || '';
  const answerLabel = acol?.label ?? '';
  const aidCols = cols.filter((c) => isShown(c) && !isSpoken(c));
  const aidLabels = aidCols.map((c) => c.label ?? '');
  const nameOf = (code) => {
    if (!code) return '';
    try { return englishName(code) || code; } catch { return code; }
  };
  const answerLangName = nameOf(answerLang);

  /* THE PLAN — Android's QuizSession.build: usable rows (prompt and answer both present),
     the wanted cap, aids = shown columns this phone cannot speak, variant answers grouped
     under the same normalised prompt. */
  let cells = [];
  for (const uid of order) {
    const r = rows[uid];
    if (!r) continue;
    const prompt = String(r[promptCol - 1] ?? '').trim();
    const answer = answerN ? String(r[answerN - 1] ?? '').trim() : '';
    if (!prompt || !answer) continue;
    const aids = aidCols.map((c) => String(r[c.number - 1] ?? ''));
    const aidPairs = aids
      .map((v, i) => [aidLabels[i] ?? '', String(v).trim()])
      .filter((pair) => pair[1]);
    cells.push({ row: uid, prompt, answer, aids, aidPairs });
  }
  let cappedTo = null;
  if (!forever && wanted > 0 && cells.length > wanted) {
    cells = cells.slice(0, wanted);
    cappedTo = cells.length;
  }
  const byPrompt = new Map();
  for (const c of cells) {
    const k = norm(c.prompt);
    if (!byPrompt.has(k)) byPrompt.set(k, new Set());
    byPrompt.get(k).add(c.answer);
  }
  const questions = cells.map((c) => ({
    ...c, answerLabel, answers: byPrompt.get(norm(c.prompt)) ?? new Set([c.answer]),
  }));
  if (!questions.length) { toast('No rows to quiz.'); onClose?.(null); return; }

  /* THE SESSION — Android's QuizSession: basket in random order, wrong cards to the back,
     showings and first/second/third counts kept per row; forever re-deals a finished lap. */
  const basket = shuffle([...questions]);
  const asked = new Map();
  const tries = new Map();
  const showings = new Map();
  const firsts = new Map();
  const seconds = new Map();
  const thirds = new Map();
  let current = null;
  let lastVerdict = null;
  let triesThisShowing = 0;
  const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

  function advance() {
    if (forever && basket.length === 0 && asked.size) basket.push(...shuffle([...asked.values()]));
    current = basket.shift() ?? null;
    if (current) {
      bump(showings, current.row);
      triesThisShowing = 0;
    }
  }
  function record(ok) {
    const q = current;
    if (!q) return;
    revealed = null;
    asked.set(q.row, q);
    bump(tries, q.row);
    triesThisShowing += 1;
    if (ok) {
      const bucket = triesThisShowing <= 1 ? firsts : triesThisShowing === 2 ? seconds : thirds;
      bump(bucket, q.row);
    }
    if (!ok) basket.push(q);
    lastVerdict = ok ? 'correct' : 'tryagain';
  }
  function next() { lastVerdict = null; advance(); }
  const isDone = () => current === null && basket.length === 0;
  function report() {
    const rws = [];
    for (const [row, q] of asked) {
      rws.push({
        word: q.prompt,
        asked: showings.get(row) ?? 0,
        first: firsts.get(row) ?? 0,
        second: seconds.get(row) ?? 0,
        third: thirds.get(row) ?? 0,
      });
    }
    rws.sort((a, b) => (b.third - a.third) || (b.second - a.second) || (b.asked - a.asked)
      || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
    return { rows: rws, words: rws.length, askedTotal: rws.reduce((s, r) => s + r.asked, 0) };
  }
  advance();

  let revealed = null;
  let clip = null;
  let clipUrl = '';
  let rec = null;
  let released = false;
  let audio = null;
  let autoT = null;

  const root = el('div', { class: 'qd', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quiz' });
  const body = el('div', { class: 'qd-body' });
  root.append(
    el('div', { class: 'qd-top' },
      el('div', { class: 'qd-title', text: `Quiz \u00b7 ${dictName}` }),
      el('button', { class: 'text-button', type: 'button', text: 'Close', onclick: () => close(false) }),
    ),
    body,
  );
  document.body.append(root);

  const say = (text, lang) => {
    if (!text || !lang) return;
    try { speak(text, { lang }); } catch { /* speech is a convenience */ }
  };
  const speakQuestion = () => { if (!isDone() && current) say(current.prompt, promptLang); };
  const hearAnswer = () => { if (current) say(current.answer, answerLang); };

  function stopClip() { if (audio) { try { audio.pause(); } catch { /* */ } audio = null; } }
  function playClip() {
    if (!clipUrl) return;
    stopClip();
    audio = new Audio(clipUrl);
    audio.play().catch(() => {});
  }

  let recBtn = null;
  async function beginRec() {
    if (rec) return;
    haltSpeech();
    stopClip();
    released = false;
    const up = () => { released = true; if (rec) rec.stop(); };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    const h = await startRecording({ maxSeconds: 6 });
    if (!h.ok) {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      toast(h.why, { warn: true });
      return;
    }
    rec = h;
    revealed = null;
    // The finger lifted before the microphone was ready (first use asks for permission,
    // and answering that takes the finger off the button) — cancel quietly, not "empty".
    const cancelled = released;
    if (cancelled) h.stop();
    // The pressed pill is NOT rebuilt while the finger is on it: replacing the element that holds
    // pointer capture makes iOS cancel the touch, ending the take at once with nothing recorded.
    if (!cancelled && recBtn) { recBtn.textContent = 'Recording\u2026'; recBtn.classList.add('rec'); }
    h.done.then((res) => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (rec !== h) return;
      rec = null;
      if (!cancelled && res?.ok) {
        if (clipUrl) URL.revokeObjectURL(clipUrl);
        clip = res.blob;
        clipUrl = URL.createObjectURL(res.blob);
      } else if (!cancelled && res?.why) {
        toast(res.why, { warn: true });
      }
      paint();
    });
  }

  function scheduleAuto() {
    clearTimeout(autoT);
    if (lastVerdict !== 'correct' || !current) return;
    const row = current.row;
    autoT = setTimeout(() => {
      if (lastVerdict === 'correct' && current?.row === row) onward();
    }, 3000);
  }
  function onward() {
    clearTimeout(autoT);
    next();
    revealed = null;
    paint();
    speakQuestion();
  }

  const pill = (label, onclick) => el('button', { class: 'primary', type: 'button', text: label, onclick });
  const pillRow = (...kids) => el('div', { class: 'qd-pills' }, ...kids);
  const halfPill = (label, onclick) => el('div', { class: 'qd-pills' },
    el('button', { class: 'primary qd-half', type: 'button', text: label, onclick }));

  function paintAnswer(q) {
    if (hasHan(q.answer) && q.aidPairs.length) {
      const t = el('div', { class: 'qa-table qa-answer-table' });
      t.append(el('div', { class: 'qa-row qa-head' },
        el('span', { text: q.answerLabel || 'Answer in' }),
        ...q.aidPairs.map((p) => el('span', { text: p[0] }))));
      t.append(el('div', { class: 'qa-row' },
        el('span', { class: 'qa-han', text: q.answer }),
        ...q.aidPairs.map((p) => el('span', { text: p[1] }))));
      body.append(t);
    } else {
      body.append(el('div', { class: 'qd-answer', text: q.answer }));
    }
  }

  function paintReport() {
    const rep = report();
    body.append(el('div', { class: 'qd-report-title', text: 'Finished' }));
    body.append(el('div', { class: 'qd-sub', text: `${rep.words} words \u00b7 ${rep.askedTotal} asked` }));
    const table = el('div', { class: 'qa-table' });
    const row = (cls, ...vals) => el('div', { class: `qa-row${cls ? ` ${cls}` : ''}` },
      ...vals.map((v) => el('span', { text: String(v) })));
    table.append(row('qa-head', 'word', 'asked', '1st', '2nd', '3rd+'));
    for (const r of rep.rows) {
      const cls = r.third > 0 ? 'qa-third' : r.second > 0 ? 'qa-second' : '';
      table.append(row(cls, r.word, r.asked, r.first, r.second, r.third));
    }
    table.append(row('qa-total', 'total', rep.askedTotal,
      rep.rows.reduce((s, r) => s + r.first, 0),
      rep.rows.reduce((s, r) => s + r.second, 0),
      rep.rows.reduce((s, r) => s + r.third, 0)));
    body.append(table);
  }

  function paint() {
    body.textContent = '';
    if (isDone()) { paintReport(); return; }
    const q = current;
    const shownVerdict = lastVerdict;
    const isRevealed = revealed === q.row;
    if (cappedTo != null) {
      body.append(el('div', { class: 'qd-capped', text: `Asking ${cappedTo} \u2014 that is all the range has` }));
    }
    body.append(el('div', { class: 'qd-prompt', text: q.prompt }));
    if (q.aids.some((a) => String(a).trim())) {
      body.append(el('div', { class: 'qd-aids', text: q.aids.join('  \u00b7  ') }));
    }
    if (answerLangName) {
      body.append(el('div', { class: 'qd-sub', text: `Say it in ${answerLangName}` }));
    }
    if (shownVerdict == null) {
      recBtn = el('button', {
        class: 'primary qd-hold', type: 'button', text: rec ? 'Recording\u2026' : 'Record',
        onpointerdown: (e) => {
          e.preventDefault();
          try { e.target.setPointerCapture?.(e.pointerId); } catch { /* */ }
          beginRec();
        },
      });
      body.append(el('div', { class: 'qd-pills' },
        recBtn,
        el('button', {
          class: 'primary', type: 'button', text: 'Hear it back', disabled: !clip,
          onclick: playClip,
        })));
    }
    if (!isRevealed && shownVerdict == null) {
      body.append(el('div', { class: 'qd-pills' },
        el('button', { class: 'primary', type: 'button', text: 'Give up', onclick: () => { revealed = q.row; paint(); } }),
        el('button', { class: 'primary qd-next', type: 'button', 'aria-label': 'Continue', onclick: onward }, icon('chevron_right', 22))));
    } else if (isRevealed) {
      paintAnswer(q);
    } else if (shownVerdict === 'correct') {
      body.append(el('div', { class: 'qd-answer', text: q.answer }));
    }
    if (isRevealed && shownVerdict == null) {
      body.append(pillRow(
        pill('I said it right', () => { record(true); paint(); }),
        pill('I said it wrong', () => { record(false); paint(); })));
    }
    if (shownVerdict != null) {
      body.append(el('div', {
        class: `qd-verdict ${shownVerdict === 'correct' ? 'good' : 'bad'}`,
        text: shownVerdict === 'correct' ? 'Correct' : 'Incorrect',
      }));
      body.append(halfPill('Hear the answer', hearAnswer));
      if (shownVerdict === 'correct') {
        body.append(halfPill('Continue', onward));
        scheduleAuto();
      } else {
        body.append(el('div', { class: 'qd-pills' },
          pill('Give up', () => { revealed = q.row; paint(); }),
          el('button', {
            class: 'primary qd-next', type: 'button', 'aria-label': 'Next', onclick: onward,
          }, icon('chevron_right', 22))));
      }
    }
    body.append(el('div', { class: 'qd-sub', text: `${basket.length} left` }));
  }

  function onKey(e) { if (e.key === 'Escape') close(true); }
  function close(quiet) {
    clearTimeout(autoT);
    haltSpeech();
    stopClip();
    if (rec) { try { rec.stop(); } catch { /* */ } rec = null; }
    if (clipUrl) { URL.revokeObjectURL(clipUrl); clipUrl = ''; }
    window.removeEventListener('keydown', onKey);
    root.remove();
    const rep = report();
    onClose?.(quiet ? null : `Quiz: ${rep.words} words, ${rep.askedTotal} asked.`);
  }
  window.addEventListener('keydown', onKey);

  unlockSpeech();
  paint();
  setTimeout(() => speakQuestion(), 150);
}
