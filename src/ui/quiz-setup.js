/* QUIZ SETUP — Android's QuizSetupScreen (QuizSetup.kt): the Quiz button opens this form,
   not the drill itself. A full-screen sheet whose rows are SettingRow's geometry —
   label on the left, its control on the right, one height for everything. */
import { el } from './dom.js';
import { icon } from './icons.js';

const clampInt = (v, lo, hi, dflt) => {
  const n = Number.parseInt(String(v ?? '').trim(), 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(hi, n));
};

export function openQuizSetup({
  dictName, dicts = [], columns = [], total = 0, from = 1, to = total,
  forever = false, wanted = total, promptCol = null, answerCol = null,
  onPickDict, onStart, onClose,
}) {
  document.querySelectorAll('.sheet[data-quiz-setup]').forEach((n) => n.remove());
  const cols = columns ?? [];
  const pickable = cols.filter((c) => !/breakdown/i.test(String(c.label ?? '')));
  const root = el('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Quiz', 'data-quiz-setup': '1' });

  const fromIn = el('input', { class: 'qs-num', type: 'number', inputmode: 'numeric', min: '1', max: String(Math.max(1, total)), value: String(from) });
  const toIn = el('input', { class: 'qs-num', type: 'number', inputmode: 'numeric', min: '1', max: String(Math.max(1, total)), value: String(to) });
  const wantedIn = el('input', { class: 'qs-num', type: 'number', inputmode: 'numeric', min: '1', max: String(Math.max(1, total)), value: String(wanted) });
  const loopSw = el('input', { class: 'qs-sw', type: 'checkbox', role: 'switch', 'aria-label': 'Infinite loop' });
  loopSw.checked = Boolean(forever);

  const dictSel = el('select', { class: 'qs-drop', 'aria-label': 'Dictionary' },
    ...dicts.map((d) => el('option', { value: d.id, text: d.name })));
  if (dicts.length) dictSel.value = dicts.find((d) => d.name === dictName)?.id ?? dicts[0].id;
  dictSel.addEventListener('change', () => { root.remove(); onPickDict?.(dictSel.value); });

  const promptSel = el('select', { class: 'qs-drop', 'aria-label': 'Question in' },
    ...pickable.map((c) => el('option', { value: String(c.number), text: c.label })));
  promptSel.value = String(promptCol ?? pickable[0]?.number ?? 1);
  const answerSel = el('select', { class: 'qs-drop', 'aria-label': 'Answer in' });
  const fillAnswers = () => {
    const p = Number(promptSel.value);
    const rest = pickable.filter((c) => c.number !== p);
    answerSel.replaceChildren(...rest.map((c) => el('option', { value: String(c.number), text: c.label })));
    const want = rest.find((c) => c.number === Number(answerCol)) ?? rest[0];
    if (want) answerSel.value = String(want.number);
    answerSel.disabled = !rest.length;
  };
  fillAnswers();
  promptSel.addEventListener('change', fillAnswers);

  const row = (label, ...ctl) => el('div', { class: 'qs-row' },
    el('span', { class: 'qs-label', text: label }), ...ctl);

  const close = () => { root.remove(); onClose?.(); };
  const start = () => {
    const f = clampInt(fromIn.value, 1, Math.max(1, total), 1);
    const t = clampInt(toIn.value, f, Math.max(1, total), total);
    const w = clampInt(wantedIn.value, 1, Math.max(1, t - f + 1), t - f + 1);
    root.remove();
    onStart?.({
      from: f, to: t, forever: loopSw.checked, wanted: w,
      promptCol: Number(promptSel.value) || null,
      answerCol: Number(answerSel.value) || null,
    });
  };

  const body = el('div', { class: 'sheet-body' },
    el('section', { class: 'panel' },
      row('Dictionary', dictSel),
      row('Rows', fromIn, el('span', { class: 'qs-of', text: '\u2013' }), toIn),
      row('Infinite loop', loopSw),
      row('No of questions', wantedIn, el('span', { class: 'qs-of', text: `/ ${total}` })),
      row('Question in', promptSel),
      row('Answer in', answerSel),
      el('div', { class: 'qs-actions' },
        el('button', { type: 'button', onclick: close }, el('span', { text: 'Close' })),
        el('button', { class: 'primary', type: 'button', onclick: start }, el('span', { text: 'Start' }))
      )
    )
  );

  root.append(
    el('header', { class: 'sheet-top' },
      el('span', { class: 'sheet-title', text: `Quiz \u00b7 ${dictName}` }),
      el('button', { class: 'icon', 'aria-label': 'Close', type: 'button', onclick: close }, icon('close'))
    ),
    body
  );
  document.body.append(root);
  return { close };
}
