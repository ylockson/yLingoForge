/* THE HEADER MARKER — a column's configuration written into its heading (docs/FORMAT.md §1).
     [<order>[*<repeat>]; <lang>[; <delay>][; <engine>][; hidden]] <label> [<name>]
   The grammar is the Rust/Android apps' exactly; the engine field stays open-ended on purpose —
   enumerating engines would fail to parse a marker and silently lose language, repeat and delay.
   A plain heading (the common case) is a plain label with no configuration. */

// Mirrors dict_handlers.rs / y-markers.js:
// ^\[(\d+)(?: \*(\d+))?;\s*([a-zA-Z][a-zA-Z0-9_-]*)(?:;\s*([\d.]+))?(?:;\s*([^;\]]*))?(?:;\s*(hidden))?\]\s*(.*)$
const MARKER = /^\[(\d+)(?:\*(\d+))?;\s*([a-zA-Z][a-zA-Z0-9_-]*)(?:;\s*([\d.]+))?(?:;\s*([^;\]]*))?(?:;\s*(hidden))?\]\s*(.*)$/s;
const HIDDEN_ONLY = /^\[hidden\]\s*(.*)$/s;
// A trailing [...] is the DICTIONARY's own name in that column's language.
const TRAILING_NAME = /^(.*?)\s*\[([^\]]+)\]\s*$/s;

export const DEFAULT_REPEAT = 1;
export const DEFAULT_DELAY = 0.5;

const round = (n) => Math.round(n * 1000) / 1000;

/** Split "<label> [<name>]" — the bracket suffix is the name, what precedes it is the label. */
export function splitName(cell) {
  const m = TRAILING_NAME.exec(cell);
  if (!m || !m[1].trim()) return { label: cell.trim(), name: '' };
  return { label: m[1].trim(), name: m[2].trim() };
}

/** Parse one header cell. Always answers a label; marker fields only when the marker parsed. */
export function parseHeaderCell(cell) {
  const raw = String(cell ?? '').trim();
  const none = { order: null, repeat: DEFAULT_REPEAT, delay: DEFAULT_DELAY, language: '', engine: '', hidden: false, label: raw, name: '' };

  let m = MARKER.exec(raw);
  if (m) {
    const tail = splitName(m[7] || '');
    // `hidden` is the marker's LAST field; the open-ended engine slot may swallow it.
    const engineRaw = (m[5] ?? '').trim().toLowerCase();
    // `[1; en; 1; hidden]` — the open engine slot swallows the keyword; put it back in its place.
    const swallowed = engineRaw === 'hidden';
    const hidden = Boolean(m[6]) || swallowed;
    const engine = swallowed ? '' : engineRaw;
    const delay = m[4] !== undefined ? Number(m[4]) : DEFAULT_DELAY;
    return {
      order: Number(m[1]),
      repeat: m[2] ? Math.max(1, Number(m[2])) : DEFAULT_REPEAT,
      delay: Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_DELAY,
      language: m[3].toLowerCase(),
      engine,
      hidden,
      label: tail.label,
      name: tail.name,
    };
  }

  m = HIDDEN_ONLY.exec(raw);
  if (m) {
    const tail = splitName(m[1] || '');
    return { ...none, hidden: true, label: tail.label, name: tail.name };
  }

  const tail = splitName(raw);
  return { ...none, label: tail.label, name: tail.name };
}

/** Write the marker back — round-trips what parseHeaderCell read (hidden keyword last). */
export function formatHeaderCell(col) {
  const label = col.label ?? '';
  const name = col.name ? ` [${col.name}]` : '';
  const hidden = col.hidden ? 'hidden' : '';
  if (!col.language && !col.hidden) return `${label}${name}`.trim();
  if (!col.language) return `[hidden] ${label}${name}`.trim();
  const order = col.order ?? col.number ?? 1;
  const repeat = Math.max(1, Number(col.repeat ?? 1));
  const parts = [`${order}${repeat > 1 ? `*${repeat}` : ''}`, col.language];
  const delay = round(col.delay ?? DEFAULT_DELAY);
  if (col.engine) parts.push(String(delay), String(col.engine)); // engine sits after delay
  else if (delay !== DEFAULT_DELAY) parts.push(String(delay));
  if (hidden) parts.push(hidden);
  return `[${parts.join('; ')}] ${label}${name}`.trim();
}
