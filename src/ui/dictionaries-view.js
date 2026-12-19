/* THE DICTIONARY LIST — pick which dictionary the reader shows, import a CSV, delete one. */

import { icon } from './icons.js';
import { el, clear, toast, confirmBox } from './dom.js';
import { listDictionaries, deleteDictionary, importDictionary } from '../data/settings.js';
import { nameFromFile } from '../data/import.js';

export function openDictionariesView({ currentId, onPick, onClose, onChanged, onSettings }) {
  const root = el('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Dictionaries' });
  const list = el('div', { class: 'sheet-body' });
  const file = el('input', { type: 'file', accept: '.csv,.txt,text/csv,text/plain', hidden: true });
  const importBtn = el('button', { text: 'Import CSV…', onclick: () => file.click() });

  root.append(
    el('header', { class: 'sheet-top' },
      el('button', { class: 'icon', 'aria-label': 'Close', onclick: () => close() }, icon('close')),
      el('span', { class: 'sheet-title', text: 'Dictionaries' }),
      onSettings ? el('button', { id: 'settingsButton', class: 'icon', 'aria-label': 'Card settings', onclick: () => { close(); onSettings(); } }, icon('tune')) : null,
      importBtn
    ),
    list,
    file
  );

  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    let text;
    try { text = await f.text(); } catch { toast('Could not read that file.', { warn: true }); return; }
    const res = await importDictionary(text, nameFromFile(f.name));
    if (!res.ok) {
      toast(res.reason === 'empty' ? 'That file has no dictionary rows.' : `Import failed (${res.reason}).`, { warn: true });
      return;
    }
    toast(`Imported “${res.name}” — ${res.rows} rows.`);
    onChanged?.();
    onPick?.(res.id);
    close();
  });

  async function refresh() {
    const dicts = await listDictionaries();
    clear(list);
    if (!dicts.length) {
      list.append(el('p', { class: 'empty', text: 'No dictionaries yet. Import a CSV to begin.' }));
      return;
    }
    for (const d of dicts) {
      const pick = el('button', { class: `row ${d.id === currentId ? 'selected' : ''}`, onclick: () => { onPick?.(d.id); close(); } },
        el('span', { class: 'row-title', text: d.name }),
        el('span', { class: 'muted small', text: `${d.rows?.length ?? 0} rows` })
      );
      const del = el('button', { class: 'icon danger', 'aria-label': `Delete ${d.name}`, onclick: async () => {
        const yes = await confirmBox({ title: 'Delete dictionary?', message: `“${d.name}” and its rows will be removed from this device.`, okLabel: 'Delete', danger: true });
        if (!yes) return;
        await deleteDictionary(d.id);
        onChanged?.();
        if (d.id === currentId) onPick?.(null);
        refresh();
      } }, icon('delete'));
      list.append(el('div', { class: 'row-wrap' }, pick, del));
    }
  }

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    root.remove();
    onClose?.();
  }

  document.body.append(root);
  refresh();
  return { close, refresh };
}
