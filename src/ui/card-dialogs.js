/* CARD DIALOGS — the two forms behind the dots menu, worded and laid out as on Android:
   "Loops and rows" (passes + the rows a run covers) and "Sort the cards" (by which column). */
import { el, toast } from './dom.js';
import { icon } from './icons.js';
import { openDialog } from './menu.js';

const HAN = /[\u4e00-\u9fff]/;
const TONED = /[\u0101\u00e1\u01ce\u00e0\u0113\u00e9\u011b\u00e8\u012b\u00ed\u01d0\u00ec\u014d\u00f3\u01d2\u00f2\u016b\u00fa\u01d4\u00f9\u01d6\u01d8\u01da\u01dc\u00fc]/;

/** "Ending" is a Chinese tool: only a Chinese or pinyin column offers it. */
export function isChineseColumn(rows, col) {
  const label = String(col?.label ?? '');
  if (/breakdown/i.test(label)) return false;
  const zh = (s) => /^zh|chin|pinyin/i.test(String(s ?? ''));
  if (zh(col?.language) || zh(label)) return true;
  for (const row of (rows ?? []).slice(0, 50)) {
    const cell = String(row?.[col.number - 1] ?? '');
    if (HAN.test(cell) || TONED.test(cell)) return true;
  }
  return false;
}

export function openLoopsDialog({ loops, rowCount, from, to, onSave }) {
  const loopsInput = el('input', { type: 'number', inputmode: 'numeric', class: 'num', value: loops === -1 ? '-1' : String(loops), min: '1' });
  const f = el('input', { type: 'number', inputmode: 'numeric', class: 'num', value: String(from ?? 1), min: '1', max: String(rowCount) });
  const t = el('input', { type: 'number', inputmode: 'numeric', class: 'num', value: String(to ?? rowCount), min: '1', max: String(rowCount) });
  const note = el('p', { class: 'dialog-note' });
  const check = () => {
    const fc = Number(f.value), tc = Number(t.value);
    const bad = !Number.isInteger(fc) || !Number.isInteger(tc) || fc < 1 || tc < fc || tc > rowCount;
    note.textContent = bad ? 'Enter a row range inside the dictionary.' : `This dictionary has ${rowCount} rows.`;
    note.classList.toggle('bad', bad);
    return !bad;
  };
  [f, t].forEach((n) => n.addEventListener('input', check));
  check();
  const loopsReset = el('button', { class: 'icon reset', 'aria-label': 'Reset the loops to one pass', onclick: () => { loopsInput.value = '1'; } }, icon('restart_alt'));
  const rowsReset = el('button', { class: 'icon reset', 'aria-label': 'Reset the rows to the whole dictionary', onclick: () => { f.value = '1'; t.value = String(rowCount); check(); } }, icon('restart_alt'));
  const never = el('button', { class: 'text-button', text: 'Never stop (until I press Stop)', onclick: () => { loopsInput.value = '-1'; } });
  const body = [
    el('p', { class: 'dialog-msg', text: 'How many times Play all plays the range. When a counted run finishes, the app stops and lets the phone sleep.' }),
    el('div', { class: 'field-row' }, el('span', { text: 'Play the range' }), loopsInput, el('span', { text: 'time(s)' }), loopsReset),
    never,
    el('p', { class: 'dialog-label', text: 'Rows to play' }),
    el('div', { class: 'field-row' }, f, el('span', { text: 'to' }), t, rowsReset),
    note,
  ];
  openDialog({
    title: 'Loops and rows', body, confirmLabel: 'Done',
    onConfirm: () => {
      if (!check()) return false;
      const raw = loopsInput.value.trim();
      const lv = raw === '' ? 1 : Math.trunc(Number(raw));
      if (!Number.isFinite(lv) || lv === 0 || lv < -1) { toast('Loops: a number of passes, or -1 for never.', { warn: true }); return false; }
      onSave({ loops: lv, from: Number(f.value), to: Number(t.value) });
      return true;
    },
  });
}

export function openSortDialog({ columns, rows, setting, onSort, onFileOrder }) {
  let column = setting?.sort_column ?? null;
  let dir = setting?.sort_desc ? 'za' : 'az';
  let ending = Boolean(setting?.sort_ending);
  const sortable = (columns ?? []).filter((c) => !/breakdown/i.test(String(c.label ?? '')));
  const endingWrap = el('div', { class: 'dialog-field' });
  const list = el('div', { class: 'sort-list' });
  const endingBox = el('input', { type: 'checkbox', checked: ending, onchange: (e) => { ending = e.target.checked; } });
  const paintEnding = () => {
    const col = sortable.find((c) => c.number === column);
    endingWrap.replaceChildren();
    if (!col || !isChineseColumn(rows, col)) { ending = false; endingBox.checked = false; return; }
    endingBox.checked = ending;
    endingWrap.append(el('label', { class: 'check-row' }, endingBox, el('span', { text: 'By the ending (Chinese)' })));
  };
  const paintList = () => {
    list.replaceChildren(...sortable.map((c) => {
      const on = c.number === column;
      return el('button', {
        class: 'sort-col' + (on ? ' selected' : ''), 'aria-pressed': on ? 'true' : 'false',
        onclick: () => { column = c.number; paintList(); paintEnding(); },
      }, el('span', { class: 'tick', text: on ? '\u2713' : '' }), el('span', { text: c.label }));
    }));
  };
  paintList(); paintEnding();
  const dirRow = el('div', { class: 'dialog-field' },
    el('label', { class: 'radio-row' }, el('input', { type: 'radio', name: 'sortdir', value: 'az', checked: dir === 'az', onchange: () => { dir = 'az'; } }), el('span', { text: 'A \u2192 Z' })),
    el('label', { class: 'radio-row' }, el('input', { type: 'radio', name: 'sortdir', value: 'za', checked: dir === 'za', onchange: () => { dir = 'za'; } }), el('span', { text: 'Z \u2192 A' })));
  const body = [
    el('p', { class: 'dialog-label', text: 'By which column?' }),
    list,
    dirRow,
    endingWrap,
  ];
  openDialog({
    title: 'Sort the cards', body, confirmLabel: 'Sort', extraLabel: 'File order',
    onExtra: () => { onFileOrder?.(); return true; },
    onConfirm: () => {
      if (column == null) { toast('Pick a column first.', { warn: true }); return false; }
      const col = sortable.find((c) => c.number === column);
      onSort({ column, desc: dir === 'za', ending: Boolean(ending) && isChineseColumn(rows, col) });
      return true;
    },
  });
}
