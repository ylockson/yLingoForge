/* SETTINGS & DICTIONARIES over the store: every rule in rules.js is enforced here, once. */

import * as store from './store.js';
import { importCsv, columnsFromHeader } from './import.js';
import { nameIsFree, freeName, bind, followersOf, blockedBy, withOrdinals, columnsInOrder } from './rules.js';

const uid = (p) => `${p}-${globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2, 8)}`;

/* ---------- reading ---------- */

export async function listSettings() {
  return (await store.getAll('settings')).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export async function listDictionaries() {
  return (await store.getAll('dictionaries')).sort((a, b) => String(a.imported_at).localeCompare(String(b.imported_at)));
}

export async function bindingsMap() {
  const rows = await store.getAll('bindings');
  return Object.fromEntries(rows.map((r) => [r.dictId, r.settingId]));
}

export async function allColumns() {
  return store.getAll('columns');
}

export async function columnsOf(settingId) {
  const all = await store.getAll('columns');
  return columnsInOrder(all.filter((c) => c.settingId === settingId));
}

/** Everything the reader needs for one dictionary: the dictionary, its setting, its columns. */
export async function loadDictionary(dictId) {
  const dict = await store.get('dictionaries', dictId);
  if (!dict) return null;
  let b = await store.get('bindings', dictId);
  let setting = b ? await store.get('settings', b.settingId) : null;
  if (!setting) { // a dictionary with no readable setting gets a fresh one of its own — never left dead
    setting = await createSetting(dict.name, columnsFromHeader(dict.header ?? dict.labels ?? []));
    await store.put('bindings', { dictId, settingId: setting.id });
  }
  const columns = await columnsOf(setting.id);
  return { dict, setting, columns };
}

/* ---------- creating & binding ---------- */

async function createSetting(name, columns) {
  const settings = await listSettings();
  const setting = { id: uid('s'), name: freeName(settings, name), created_at: new Date().toISOString(), sort_column: null, sort_desc: 0, sort_ending: 0 };
  await store.put('settings', setting);
  await saveColumns(setting.id, columns);
  return setting;
}

/** Creates a new, empty setting named by the user (refused if the name is taken) and binds the dictionary. */
export async function newSettingFor(dictId, name, columns) {
  const settings = await listSettings();
  if (!nameIsFree(settings, name)) return { ok: false, reason: 'name-taken' };
  const setting = await createSetting(name, columns);
  await store.put('bindings', { dictId, settingId: setting.id });
  return { ok: true, setting };
}

export async function switchSetting(dictId, settingId) {
  const b = bind(await bindingsMap(), dictId, settingId);
  await store.put('bindings', { dictId, settingId: b[dictId] });
}

export async function renameSetting(settingId, name) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  const settings = await listSettings();
  const others = settings.filter((s) => s.id !== settingId);
  if (!nameIsFree(others, trimmed)) return { ok: false, reason: 'name-taken' };
  const setting = settings.find((s) => s.id === settingId);
  if (!setting) return { ok: false, reason: 'missing' };
  await store.put('settings', { ...setting, name: trimmed });
  return { ok: true };
}

/** Let every dictionary read through this setting. */
export async function propagate(settingId, dictIds) {
  for (const dictId of dictIds) await store.put('bindings', { dictId, settingId });
}

export async function deleteSetting(settingId) {
  const n = blockedBy(await bindingsMap(), settingId);
  if (n > 0) return { ok: false, reason: 'in-use', count: n };
  await store.del('settings', settingId);
  const cols = (await store.getAll('columns')).filter((c) => c.settingId === settingId);
  if (cols.length) await store.delMany('columns', cols.map((c) => [c.settingId, c.number]));
  return { ok: true };
}

/* ---------- columns ---------- */

/** The list order is the order: ordinals are rewritten from it. Columns that vanished are dropped. */
export async function saveColumns(settingId, columns) {
  const existing = (await store.getAll('columns')).filter((c) => c.settingId === settingId);
  const ordered = withOrdinals(columns).map((c) => ({ ...c, settingId }));
  const keep = new Set(ordered.map((c) => c.number));
  await store.putMany('columns', ordered);
  const gone = existing.filter((c) => !keep.has(c.number));
  if (gone.length) await store.delMany('columns', gone.map((c) => [c.settingId, c.number]));
  return ordered;
}

/* ---------- sort ---------- */

export async function setSort(settingId, sort) {
  const setting = await store.get('settings', settingId);
  if (!setting) return;
  await store.put('settings', {
    ...setting,
    sort_column: sort ? sort.column : null,
    sort_desc: sort && sort.desc ? 1 : 0,
    sort_ending: sort && sort.ending ? 1 : 0,
  });
}

/* ---------- importing ---------- */

/** Import a CSV as a dictionary. Its own setting is created under the same name (unique). */
export async function importDictionary(text, name) {
  const [settings, dicts] = await Promise.all([listSettings(), listDictionaries()]);
  const taken = (n) => !nameIsFree(settings, n) || dicts.some((d) => d.name === n);
  const base = String(name ?? '').trim() || 'Untitled';
  let unique = base;
  for (let i = 2; taken(unique) && i < 1000; i++) unique = `${base} (${i})`;

  const res = importCsv(text, unique);
  if (!res.ok) return res;
  await store.put('dictionaries', res.dictionary);
  const setting = await createSetting(unique, res.columns);
  await store.put('bindings', { dictId: res.dictionary.id, settingId: setting.id });
  return { ok: true, id: res.dictionary.id, name: unique, rows: res.rowCount, columns: res.columns.length };
}

export async function deleteDictionary(dictId) {
  const b = await store.get('bindings', dictId);
  await store.del('dictionaries', dictId);
  await store.del('bindings', dictId);
  if (b && followersOf(await bindingsMap(), b.settingId).length === 0) await deleteSetting(b.settingId).catch(() => {});
  return { ok: true };
}


export async function putDictionary(dict) {
  await store.put('dictionaries', dict);
  return { ok: true };
}

export async function renameDictionary(dictId, name) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  const dicts = await listDictionaries();
  if (dicts.some((d) => d.id !== dictId && d.name === trimmed)) return { ok: false, reason: 'name-taken' };
  const dict = dicts.find((d) => d.id === dictId);
  if (!dict) return { ok: false, reason: 'missing' };
  await store.put('dictionaries', { ...dict, name: trimmed });
  const b = await store.get('bindings', dictId);
  if (b) {
    const st = (await listSettings()).find((x) => x.id === b.settingId);
    if (st && st.name === dict.name) await renameSetting(b.settingId, trimmed).catch(() => {});
  }
  return { ok: true };
}

/** Append pasted columns to a dictionary and its setting: new column records after the last number, one cell more per row. */
export async function appendColumns(dictId, settingId, columns, headerCells, cellsPerRow) {
  const dict = await store.get('dictionaries', dictId);
  if (!dict) return { ok: false, reason: 'missing' };
  if (cellsPerRow.length !== dict.rows.length) return { ok: false, reason: 'rows', have: dict.rows.length, got: cellsPerRow.length };
  const existing = await columnsOf(settingId);
  const maxNum = existing.reduce((m, c) => Math.max(m, Number(c.number) || 0), 0);
  const added = columns.map((c, i) => ({ ...c, number: maxNum + 1 + i }));
  await putDictionary({
    ...dict,
    header: [...dict.header, ...headerCells],
    labels: [...dict.labels, ...added.map((c) => c.label)],
    rows: dict.rows.map((r, i) => [...r, ...(cellsPerRow[i] ?? [])]),
  });
  await saveColumns(settingId, [...existing, ...added]);
  return { ok: true, cols: added.length };
}
