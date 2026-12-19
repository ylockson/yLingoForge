/* THE FORMS THE MENU DRAWER OPENS — Android's nine drawer entries each land on a form or a reference.
   Every form is a full-screen sheet in the same shape as the settings sheet: Close at the top left,
   a title, and the form's fields below. */

import { el, toast, confirmBox, askText } from './dom.js';
import { icon } from './icons.js';
import {
  listDictionaries, listSettings, bindingsMap, loadDictionary, importDictionary,
  renameDictionary, deleteDictionary, renameSetting, deleteSetting, propagate,
  appendColumns,
} from '../data/settings.js';
import { columnsFromHeader, nameFromFile } from '../data/import.js';
import { parseTable, toCsvText } from '../data/table.js';
import { shellVersion } from '../version.js';

function formSheet(title, { onClose } = {}) {
  let closed = false;
  const body = el('div', { class: 'sheet-body' });
  const close = () => { if (closed) return; closed = true; root.remove(); onClose?.(); };
  const root = el('div', { class: 'sheet', role: 'dialog', 'aria-label': title },
    el('header', { class: 'sheet-top' },
      el('button', { class: 'icon', 'aria-label': 'Close', type: 'button', onclick: close }, icon('close')),
      el('span', { class: 'sheet-title', text: title }),
      el('span', { class: 'spacer' }),
    ),
    body,
  );
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey);
  const done = () => { document.removeEventListener('keydown', onKey); close(); };
  document.body.append(root);
  return { root, body, close: done };
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const ta = el('textarea', { value: text, style: 'position:fixed;left:-9999px;top:0' });
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

/* ---------- Copy a column to the clipboard ---------- */

export async function openCopyColumnForm({ dictId }) {
  const loaded = await loadDictionary(dictId);
  if (!loaded) { toast('Import a CSV first.'); return; }
  const { dict, columns } = loaded;
  const form = formSheet('Copy a column to the clipboard');
  form.body.append(el('p', { class: 'form-note', text: 'Take one column’s words — ready to paste into an AI prompt.' }));
  const cols = [...columns].sort((a, b) => (a.ordinal ?? a.number) - (b.ordinal ?? b.number));
  for (const c of cols) {
    form.body.append(el('button', { class: 'row-wrap', type: 'button',
      onclick: async () => {
        const words = (dict.rows ?? []).map((r) => String(r[c.number - 1] ?? '').trim()).filter(Boolean);
        const ok = await copyText(words.join('\n'));
        toast(ok ? `Copied ${words.length} words.` : 'Could not copy.', { warn: !ok });
        form.close();
      } },
      el('span', { class: 'row-title', text: c.label || `Column ${c.number}` }),
    ));
  }
}

/* ---------- Add dictionary columns from clipboard ---------- */

export async function openAddColumnsForm({ dictId, settingId, onChanged }) {
  const loaded = await loadDictionary(dictId);
  if (!loaded) { toast('Import a CSV first.'); return; }
  const { dict, setting, columns } = loaded;
  const form = formSheet('Add dictionary columns from clipboard');
  form.body.append(el('p', { class: 'form-note', text: `Paste the table an AI answered with, and append it as new columns. One row per card — this dictionary has ${dict.rows.length} rows.` }));
  const ta = el('textarea', { class: 'paste-box', rows: '6', placeholder: 'Heading~Heading\nvalue~value', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
  const status = el('p', { class: 'form-note', text: '' });
  const add = el('button', { class: 'primary', type: 'button', text: 'Add columns' });
  add.addEventListener('click', async () => {
    const parsed = parseTable(ta.value);
    if (!parsed.ok) {
      const why = parsed.reason === 'short' ? 'Paste a heading row and at least one value row.'
        : parsed.reason === 'delimiter' ? 'Separate the cells with ~ (tilde), a tab, or as a markdown table.'
        : parsed.reason === 'ragged' ? `Every row must have ${parsed.cols} cells.` : 'The table is empty.';
      status.textContent = why; return;
    }
    if (parsed.rows.length !== dict.rows.length) {
      status.textContent = `The table has ${parsed.rows.length} rows — this dictionary has ${dict.rows.length}.`;
      return;
    }
    const fresh = columnsFromHeader(parsed.header);
    const res = await appendColumns(dictId, setting.id, fresh, parsed.header, parsed.rows);
    if (!res.ok) { status.textContent = 'Could not save the columns.'; return; }
    toast(`Added ${res.cols} ${res.cols === 1 ? 'column' : 'columns'}.`);
    form.close();
    onChanged?.();
  });
  form.body.append(ta, add, status);
}

/* ---------- Create dictionary ---------- */

export async function openCreateDictionaryForm({ onPick }) {
  const form = formSheet('Create dictionary');
  form.body.append(el('p', { class: 'form-note', text: 'Bring a dictionary file in, under a name you give it.' }));
  const input = el('input', { type: 'file', accept: '.csv,.txt,text/csv,text/plain', style: 'display:none' });
  const pick = el('button', { class: 'primary', type: 'button', text: 'Choose a CSV file…' });
  pick.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    const name = await askText({ title: 'Dictionary name', value: nameFromFile(file.name), okLabel: 'Import' });
    if (!name) return;
    const res = await importDictionary(text, name);
    if (!res.ok) { toast('That file has no readable rows.', { warn: true }); return; }
    toast(`Imported “${res.name}” — ${res.rows} ${res.rows === 1 ? 'row' : 'rows'}.`);
    form.close();
    onPick?.(res.id);
  });
  form.body.append(pick, input);
}

/* ---------- Manage dictionaries ---------- */

export async function openManageDictionariesForm({ currentId, onChanged, onPick }) {
  const form = formSheet('Manage dictionaries');
  const list = el('div', { class: 'form-list' });
  form.body.append(list);

  async function paint() {
    list.replaceChildren();
    const dicts = await listDictionaries();
    if (!dicts.length) list.append(el('p', { class: 'form-note', text: 'No dictionaries yet.' }));
    for (const d of dicts) {
      const actions = el('div', { class: 'row-actions' },
        el('button', { class: 'icon', type: 'button', 'aria-label': `Rename ${d.name}`, onclick: async () => {
          const name = await askText({ title: 'Rename dictionary', value: d.name, okLabel: 'Rename' });
          if (!name || name === d.name) return;
          const res = await renameDictionary(d.id, name);
          if (!res.ok) toast('Another dictionary already has that name.', { warn: true });
          else { await paint(); onChanged?.(); }
        } }, icon('edit')),
        el('button', { class: 'icon', type: 'button', 'aria-label': `Share ${d.name}`, onclick: async () => {
          const csv = toCsvText(d);
          try {
            const file = new File([csv], `${d.name}.csv`, { type: 'text/csv' });
            if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: `${d.name}.csv` });
            else if (navigator.share) await navigator.share({ title: d.name, text: csv });
            else { const ok = await copyText(csv); toast(ok ? 'Copied the CSV to the clipboard.' : 'Sharing is not available here.', { warn: !ok }); }
          } catch (e) { if (e?.name !== 'AbortError') toast('Could not share.', { warn: true }); }
        } }, icon('playlist_add')),
        el('button', { class: 'icon danger', type: 'button', 'aria-label': `Delete ${d.name}`, onclick: async () => {
          const ok = await confirmBox({ title: `Delete “${d.name}”?`, message: 'Its rows, setting and pictures go with it.', okLabel: 'Delete', danger: true });
          if (!ok) return;
          await deleteDictionary(d.id);
          await paint();
          if (d.id === currentId) onPick?.(null);
          onChanged?.();
        } }, icon('delete')),
      );
      list.append(el('div', { class: 'set-row' },
        el('div', { class: 'set-top' },
          el('span', { class: 'row-title', text: d.name }),
          el('span', { class: 'form-count', text: `${(d.rows ?? []).length} rows` }),
        ),
        actions,
      ));
    }
  }
  await paint();
}

/* ---------- Manage bindings ---------- */

export async function openManageBindingsForm({ onChanged }) {
  const form = formSheet('Manage bindings');
  const list = el('div', { class: 'form-list' });
  form.body.append(el('p', { class: 'form-note', text: 'A saved setting can be renamed, deleted, or given to every dictionary.' }), list);

  async function paint() {
    list.replaceChildren();
    const [settings, map, dicts] = await Promise.all([listSettings(), bindingsMap(), listDictionaries()]);
    if (!settings.length) list.append(el('p', { class: 'form-note', text: 'No saved settings yet.' }));
    for (const s of settings) {
      const n = Object.values(map).filter((sid) => sid === s.id).length;
      list.append(el('div', { class: 'set-row' },
        el('div', { class: 'set-top' },
          el('span', { class: 'row-title', text: s.name }),
          el('span', { class: 'form-count', text: n === 1 ? '1 dictionary' : `${n} dictionaries` }),
        ),
        el('div', { class: 'row-actions' },
          el('button', { class: 'icon', type: 'button', 'aria-label': `Rename ${s.name}`, onclick: async () => {
            const name = await askText({ title: 'Rename setting', value: s.name, okLabel: 'Rename' });
            if (!name || name === s.name) return;
            const res = await renameSetting(s.id, name);
            if (!res.ok) toast('Another setting already has that name.', { warn: true });
            else { await paint(); onChanged?.(); }
          } }, icon('edit')),
          el('button', { class: 'icon', type: 'button', 'aria-label': `Give ${s.name} to every dictionary`, onclick: async () => {
            await propagate(s.id, dicts.map((d) => d.id));
            toast(`Every dictionary now uses “${s.name}”.`);
            await paint(); onChanged?.();
          } }, icon('playlist_add')),
          el('button', { class: 'icon danger', type: 'button', 'aria-label': `Delete ${s.name}`, onclick: async () => {
            const res = await deleteSetting(s.id);
            if (!res.ok) { toast(res.reason === 'in-use' ? `In use by ${res.count} ${res.count === 1 ? 'dictionary' : 'dictionaries'} — give them another setting first.` : 'Could not delete.', { warn: true }); return; }
            await paint(); onChanged?.();
          } }, icon('delete')),
        ),
      ));
    }
  }
  await paint();
}

/* ---------- Phone settings ---------- */

export async function openPhoneSettingsForm({ themeMode, onTheme }) {
  const form = formSheet('Settings');
  form.body.append(el('p', { class: 'form-note', text: 'Settings that belong to this phone, not to a dictionary.' }));
  const group = el('div', { class: 'form-list' });
  const modes = [['system', 'Follow the phone — light or dark'], ['light', 'Light'], ['dark', 'Dark']];
  for (const [value, label] of modes) {
    const input = el('input', { type: 'radio', name: 'ylf-theme-mode', value });
    input.checked = (themeMode || 'system') === value;
    input.addEventListener('change', () => { if (input.checked) onTheme?.(value); });
    group.append(el('label', { class: 'check' }, input, el('span', { text: label })));
  }
  form.body.append(el('h2', { text: 'Appearance' }), group);
  const ver = await shellVersion();
  if (ver) form.body.append(el('h2', { text: 'About' }), el('div', { class: 'form-list' },
    el('p', { class: 'muted small', 'data-version': ver, text: `Version ${ver}` })));
}

/* ---------- Help ---------- */

const HELP = [
  ['Play', 'Speaks the cards from the top, looping as many times as the loops dial says. Press again on a different card to start there; press it while playing to stop.'],
  ['Quiz', 'Lays the cards out as questions: one column asks, the answer columns are hidden until you tap to show them. Non-spoken columns stay visible.'],
  ['Practice', 'Opens the card full screen so you can record yourself and compare against the built-in voice.'],
  ['Hide', 'Turns the answers off on the cards — only the columns marked as spoken are masked. Tap the eye on a card to reveal just that row.'],
  ['Theme', 'Cycles light, dark and the follow-the-phone theme. Press and hold for a blank screen — tap anywhere to come back.'],
  ['Search', 'Filters the cards to the ones containing what you type. Clear it to see every card again.'],
  ['The menu (top left)', 'Everything that is not a button on the card row: choosing or creating a dictionary, card settings, copying a column out, pasting AI answers back, managing dictionaries and bindings, phone settings, and this help.'],
  ['The dots (top right)', 'Card-level actions: loops and rows, which column to sort by, the card’s picture, editing or deleting the row, its notes, jumping to the first or last card, and going back to the selected card.'],
  ['Card settings', 'Each dictionary has one saved setting saying what every column shows, speaks and repeats, and in which voice. A setting can be shared between dictionaries — changing it changes them all.'],
  ['Voices', 'Spoken columns use the voices installed on the phone. The voice for a language is picked in iOS Settings → Accessibility → Spoken Content.'],
  ['Making dictionaries', 'A dictionary is a tilde (~) separated CSV file. Bring one in from Create dictionary, or paste extra columns back from an AI answer with Add dictionary columns from clipboard.'],
];

export function openHelpForm() {
  const form = formSheet('How this works');
  form.body.append(el('p', { class: 'form-note', text: 'What the buttons do.' }));
  for (const [title, text] of HELP) {
    form.body.append(el('div', { class: 'help-sec' },
      el('h3', { text: title }),
      el('p', { text }),
    ));
  }
}
