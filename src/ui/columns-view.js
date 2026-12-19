/* THE COLUMN EDITOR — which columns a card shows, which Play All speaks, in what order.
   Edits stay local until Save, so backing out changes nothing. */

import { icon } from './icons.js';
import { el, clear, toast } from './dom.js';
import { moved } from '../data/rules.js';
import { saveColumns, columnsOf } from '../data/settings.js';
import { languageChoices, guessLanguage } from '../data/language.js';

const num = (v, fallback, lo, hi) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
};

export function columnsPanel({ settingId, columns, onSaved }) {
  let cols = columns.map((c) => ({ ...c }));
  let dirty = false;

  const root = el('section', { class: 'panel' });
  const list = el('div', { class: 'col-list' });
  const saveBtn = el('button', { class: 'primary', text: 'Save columns', disabled: true });
  const resetBtn = el('button', { text: 'Reset', disabled: true });

  const touch = () => { dirty = true; saveBtn.disabled = false; resetBtn.disabled = false; };

  function choices() {
    return languageChoices(cols.map((c) => c.language));
  }

  function rowFor(col, i) {
    const label = el('input', { type: 'text', class: 'grow', value: col.label, 'aria-label': 'Column label', autocapitalize: 'sentences' });
    label.addEventListener('change', () => { col.label = label.value.trim() || `Column ${i + 1}`; label.value = col.label; touch(); });

    const shown = el('input', { type: 'checkbox', checked: Boolean(col.shown) });
    shown.addEventListener('change', () => { col.shown = shown.checked ? 1 : 0; col.hidden = !shown.checked; touch(); });

    const spoken = el('input', { type: 'checkbox', checked: Boolean(col.spoken && col.language) });
    const lang = el('select', { class: 'grow', 'aria-label': 'Language' },
      el('option', { value: '', text: 'Silent (no language)' }),
      choices().map((c) => el('option', { value: c.code, text: c.own === c.english ? c.own : `${c.own} — ${c.english}`, selected: c.code === col.language }))
    );
    spoken.addEventListener('change', () => {
      col.spoken = spoken.checked ? 1 : 0;
      if (spoken.checked && !col.language) {
        col.language = guessLanguage(col.label);
        if (col.language) lang.value = col.language;
      }
      if (spoken.checked && !col.language) toast('Pick a language for this column to be spoken.', { warn: true });
      touch();
    });
    lang.addEventListener('change', () => {
      col.language = lang.value;
      if (!col.language) { col.spoken = 0; spoken.checked = false; }
      else if (!col.spoken) { col.spoken = 1; spoken.checked = true; }
      touch();
    });

    const repeat = el('input', { type: 'number', inputmode: 'numeric', min: '1', max: '9', value: String(col.repeats ?? 1), 'aria-label': 'Repeat' });
    repeat.addEventListener('change', () => { col.repeats = num(repeat.value, 1, 1, 9); repeat.value = String(col.repeats); touch(); });

    const delay = el('input', { type: 'number', inputmode: 'decimal', min: '0', max: '10', step: '0.1', value: String(col.delay ?? 0.5), 'aria-label': 'Delay in seconds' });
    delay.addEventListener('change', () => { col.delay = num(delay.value, 0.5, 0, 10); delay.value = String(col.delay); touch(); });

    const up = el('button', { class: 'icon', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { cols = moved(cols, i, i - 1); render(); touch(); } }, icon('keyboard_arrow_up'));
    const down = el('button', { class: 'icon', 'aria-label': 'Move down', disabled: i === cols.length - 1, onclick: () => { cols = moved(cols, i, i + 1); render(); touch(); } }, icon('keyboard_arrow_down'));
    const drop = el('button', { class: 'icon danger', 'aria-label': 'Remove column', onclick: () => { cols = cols.filter((_, k) => k !== i); render(); touch(); } }, icon('close'));

    return el('div', { class: 'col-row' },
      el('div', { class: 'col-top' }, el('span', { class: 'col-num', text: String(i + 1) }), label, up, down, drop),
      el('div', { class: 'col-opts' },
        el('label', { class: 'check' }, shown, 'Shown'),
        el('label', { class: 'check' }, spoken, 'Spoken'),
        el('label', { class: 'mini-field' }, '×', repeat),
        el('label', { class: 'mini-field' }, '⏸', delay),
        lang
      )
    );
  }

  function render() {
    clear(list);
    if (!cols.length) {
      list.append(el('p', { class: 'muted small', text: 'No columns. Restore the file\'s columns by pressing Reset.' }));
      return;
    }
    cols.forEach((c, i) => list.append(rowFor(c, i)));
  }

  resetBtn.addEventListener('click', async () => {
    // Drop the local edits and show what is stored.
    cols = (await columnsOf(settingId)).map((c) => ({ ...c }));
    dirty = false;
    saveBtn.disabled = true;
    resetBtn.disabled = true;
    render();
  });

  saveBtn.addEventListener('click', async () => {
    const clean = cols.map((c, i) => {
      const label = String(c.label ?? '').trim() || `Column ${i + 1}`;
      const language = String(c.language ?? '');
      const spoken = language && c.spoken ? 1 : 0;
      return {
        ...c,
        number: i + 1,
        ordinal: i,
        label,
        language,
        spoken,
        shown: c.shown ? 1 : 0,
        repeats: num(c.repeats, 1, 1, 9),
        delay: num(c.delay, 0.5, 0, 10),
      };
    });
    if (!clean.length) { toast('Keep at least one column.', { warn: true }); return; }
    saveBtn.disabled = true;
    const saved = await saveColumns(settingId, clean);
    cols = saved.map((c) => ({ ...c }));
    dirty = false;
    resetBtn.disabled = true;
    toast('Columns saved.');
    render();
    onSaved?.(saved);
  });

  root.append(
    el('div', { class: 'panel-head' }, el('h2', { text: 'Columns' })),
    el('p', { class: 'muted small', text: 'Shown draws on the card. Spoken is read aloud, in this order, by Play All. × is repeats per play, ⏸ is the pause after it (seconds).' }),
    list,
    el('div', { class: 'row-actions' }, resetBtn, saveBtn)
  );
  render();
  return root;
}
