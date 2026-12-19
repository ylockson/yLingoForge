/* SETTINGS SHEET — the dictionary's setting (column set), its columns, and its sort.
   One screen, top to bottom: dictionary → settings → columns → sort. */

import { icon } from './icons.js';
import { el, clear, toast, askText, confirmBox } from './dom.js';
import {
  listSettings, listDictionaries, bindingsMap, loadDictionary,
  newSettingFor, switchSetting, renameSetting, deleteSetting, propagate, setSort,
} from '../data/settings.js';
import { followersOf, blockedBy } from '../data/rules.js';
import { columnsFromHeader } from '../data/import.js';
import { columnsPanel } from './columns-view.js';
import { openDictionariesView } from './dictionaries-view.js';
import { shellVersion } from '../version.js';

export function openSettingsView({ dictId, onClose, onChanged, onPick }) {
  let current = dictId;
  let closed = false;
  const root = el('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Settings' });
  const body = el('div', { class: 'sheet-body' });
  root.append(
    el('header', { class: 'sheet-top' },
      el('button', { class: 'icon', 'aria-label': 'Close', onclick: () => close() }, icon('close')),
      el('span', { class: 'sheet-title', text: 'Settings' }),
      el('span', { class: 'spacer' })
    ),
    body
  );

  function close() {
    if (closed) return;
    closed = true;
    root.remove();
    onClose?.();
  }

  function section(title, ...children) {
    return el('section', { class: 'panel' }, el('div', { class: 'panel-head' }, el('h2', { text: title })), ...children);
  }

  function openShare(s, dicts, bindings) {
    const checks = dicts.map((d) => {
      const mine = bindings[d.id] === s.id;
      const box = el('input', { type: 'checkbox', checked: mine, disabled: mine });
      return { d, box };
    });
    const overlay = el('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
    overlay.append(
      el('div', { class: 'dialog' },
        el('h2', { class: 'dialog-title', text: `Share “${s.name}”` }),
        el('p', { class: 'dialog-msg', text: 'These dictionaries will read through this setting. A dictionary reads through one setting at a time.' }),
        el('div', { class: 'checklist' }, checks.map(({ d, box }) => el('label', { class: 'check' }, box, d.name))),
        el('div', { class: 'dialog-actions' },
          el('button', { text: 'Cancel', onclick: () => overlay.remove() }),
          el('button', { class: 'primary', text: 'Apply', onclick: async () => {
            const ids = checks.filter((c) => c.box.checked).map((c) => c.d.id);
            if (ids.length) await propagate(s.id, ids);
            overlay.remove();
            toast(ids.length ? `Shared with ${ids.length} ${ids.length === 1 ? 'dictionary' : 'dictionaries'}.` : 'No change.');
            onChanged?.();
            refresh();
          } })
        )
      )
    );
    document.body.append(overlay);
  }

  function sortPanel(dict, setting, columns) {
    const sel = el('select', { class: 'grow', 'aria-label': 'Sort column' },
      el('option', { value: '', text: 'Sort column…' }),
      columns.map((c) => el('option', { value: String(c.number), text: c.label, selected: Number(setting.sort_column) === c.number }))
    );
    const ending = el('input', { type: 'checkbox', checked: Boolean(setting.sort_ending) });
    const desc = el('input', { type: 'checkbox', checked: Boolean(setting.sort_desc) });
    const state = setting.sort_column == null
      ? 'File order'
      : `${columns.find((c) => c.number === Number(setting.sort_column))?.label ?? `Column ${setting.sort_column}`} · ${setting.sort_ending ? 'by ending' : setting.sort_desc ? 'Z→A' : 'A→Z'}`;
    return section('Sort',
      el('p', { class: 'muted small', text: `Cards are shown in: ${state}.` }),
      el('div', { class: 'row' }, sel),
      el('div', { class: 'row-opts' },
        el('label', { class: 'check' }, ending, 'By ending (Mandarin)'),
        el('label', { class: 'check' }, desc, 'Z → A')
      ),
      el('div', { class: 'row-actions' },
        el('button', { text: 'File order', onclick: async () => {
          await setSort(setting.id, null);
          toast('File order.');
          onChanged?.();
          refresh();
        } }),
        el('button', { class: 'primary', text: 'Sort', onclick: async () => {
          if (!sel.value) { toast('Pick a column to sort by.', { warn: true }); return; }
          await setSort(setting.id, { column: Number(sel.value), desc: desc.checked, ending: ending.checked });
          toast('Sorted.');
          onChanged?.();
          refresh();
        } })
      )
    );
  }

  async function refresh() {
    const [settings, dicts, bindings, loaded] = await Promise.all([listSettings(), listDictionaries(), bindingsMap(), loadDictionary(current)]);
    if (closed) return;
    if (!loaded) { onPick?.(null); close(); return; }
    const { dict, setting: fallback, columns } = loaded;
    const boundId = bindings[current] ?? fallback.id;
    const curSetting = settings.find((s) => s.id === boundId) ?? fallback;

    clear(body);

    // ----- dictionary -----
    body.append(section('Dictionary',
      el('div', { class: 'row-wrap' },
        el('div', { class: 'row-main' },
          el('span', { class: 'row-title', text: dict.name }),
          el('span', { class: 'muted small', text: `${dict.rows?.length ?? 0} rows · ${columns.length} columns` })
        ),
        el('button', { text: 'All dictionaries…', onclick: () => {
          openDictionariesView({
            currentId: current,
            onPick: async (id) => { if (id == null) { await onPick?.(null); close(); } else { current = id; await onPick?.(id); onChanged?.(); await refresh(); } },
            onChanged: () => onChanged?.(),
          });
        } })
      )
    ));

    // ----- settings -----
    const settingsPanel = section('Settings',
      el('p', { class: 'muted small', text: 'A setting is a set of columns and how they are read. A dictionary reads through one setting; several dictionaries can share one.' })
    );
    for (const s of settings) {
      const used = followersOf(bindings, s.id).length;
      const isBound = s.id === curSetting.id;
      const radio = el('input', { type: 'radio', name: 'bound-setting', checked: isBound });
      radio.addEventListener('change', async () => {
        if (!radio.checked) return;
        await switchSetting(current, s.id);
        toast(`“${dict.name}” now reads through “${s.name}”.`);
        onChanged?.();
        refresh();
      });
      const actions = el('div', { class: 'row-actions' },
        el('button', { class: 'small-btn', text: 'Rename', onclick: async () => {
          const name = await askText({ title: 'Rename setting', value: s.name });
          if (!name) return;
          const res = await renameSetting(s.id, name);
          if (!res.ok) { toast(res.reason === 'name-taken' ? 'That name is already used.' : 'Could not rename.', { warn: true }); return; }
          onChanged?.();
          refresh();
        } }),
        el('button', { class: 'small-btn', text: 'Share…', onclick: () => openShare(s, dicts, bindings) }),
        el('button', { class: 'small-btn danger', text: 'Delete', disabled: used > 0, onclick: async () => {
          const yes = await confirmBox({ title: 'Delete setting?', message: `“${s.name}” and its column settings will be removed.`, okLabel: 'Delete', danger: true });
          if (!yes) return;
          const res = await deleteSetting(s.id);
          if (!res.ok) { toast(res.reason === 'in-use' ? `In use by ${res.count} ${res.count === 1 ? 'dictionary' : 'dictionaries'}.` : 'Could not delete.', { warn: true }); return; }
          toast('Setting deleted.');
          onChanged?.();
          refresh();
        } })
      );
      settingsPanel.append(el('div', { class: 'set-row' },
        el('div', { class: 'set-top' }, el('label', { class: 'check grow' }, radio, el('span', { class: 'row-title', text: s.name })),
          el('span', { class: 'muted small', text: used === 0 ? 'unused' : used === 1 ? '1 dictionary' : `${used} dictionaries` })),
        actions
      ));
    }
    settingsPanel.append(el('div', { class: 'row-actions' },
      el('button', { class: 'primary', text: 'New setting…', onclick: async () => {
        const name = await askText({ title: 'New setting', message: 'An empty setting starts with this dictionary\'s column layout.', value: `${dict.name} 2`, okLabel: 'Create' });
        if (!name) return;
        const res = await newSettingFor(current, name, columnsFromHeader(dict.header ?? dict.labels ?? []));
        if (!res.ok) { toast(res.reason === 'name-taken' ? 'That name is already used.' : 'Could not create.', { warn: true }); return; }
        toast(`Created “${res.setting.name}” and bound the dictionary to it.`);
        onChanged?.();
        refresh();
      } })
    ));
    body.append(settingsPanel);

    // ----- columns (of the setting the dictionary reads through) -----
    body.append(columnsPanel({
      settingId: curSetting.id,
      columns,
      onSaved: () => { onChanged?.(); refresh(); },
    }));

    // ----- sort (of the same setting) -----
    body.append(sortPanel(dict, curSetting, columns));

    // ----- about: the shell version this phone is running -----
    const ver = await shellVersion();
    if (ver) body.append(section('About', el('p', { class: 'muted small', 'data-version': ver, text: `Version ${ver}` })));
  }

  document.body.append(root);
  refresh();
  return { close, refresh };
}
