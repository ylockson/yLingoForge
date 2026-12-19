/* THE MODEL'S RULES, pure functions — the spine, testable without a browser.
   They mirror what the Android app enforces in SQL (docs/contract.md §3). */

/** A name is unique. Creating is not editing: a taken name is refused, never silently rewritten. */
export function nameIsFree(settings, name) {
  return !settings.some((s) => s.name === name);
}

/** "Chinese Lingo", "Chinese Lingo (2)", "Chinese Lingo (3)" … never a taken name. */
export function freeName(settings, wanted) {
  const base = String(wanted ?? '').trim() || 'Untitled';
  if (nameIsFree(settings, base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base} (${n})`;
    if (nameIsFree(settings, candidate)) return candidate;
  }
  return `${base} (${Date.now()})`;
}

/** One binding per dictionary: binding a dictionary again MOVES it. */
export function bind(bindings, dictId, settingId) {
  return { ...bindings, [dictId]: settingId };
}

export function followersOf(bindings, settingId) {
  return Object.keys(bindings).filter((d) => bindings[d] === settingId);
}

/** A setting others read through cannot be deleted. Returns the count that blocks it (0 = deletable). */
export function blockedBy(bindings, settingId) {
  return followersOf(bindings, settingId).length;
}

/** The column order a user chooses IS the order they see and hear: ordinal is written from the list. */
export function withOrdinals(columns) {
  return columns.map((c, i) => ({ ...c, ordinal: i }));
}

export function columnsInOrder(columns) {
  return [...columns].sort((a, b) => (a.ordinal ?? a.number) - (b.ordinal ?? b.number));
}

/** The columns a card draws and the ones Play All speaks. Hidden or unspoken is never spoken. */
export function isSpoken(col) {
  return Boolean(col && col.spoken && col.language);
}
export function isShown(col) {
  return Boolean(col && col.shown);
}

/** Move one item in a list, bounds-checked; the list itself is not mutated. */
export function moved(list, from, to) {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
