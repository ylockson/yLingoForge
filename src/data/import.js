/* Importing a CSV: the file becomes columns (read through the header marker grammar) and rows.
   Pure over the text: storage is settings.js's job. */

import { parse } from './csv.js';
import { parseHeaderCell, DEFAULT_REPEAT, DEFAULT_DELAY } from './markers.js';
import { guessLanguage } from './language.js';

const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `d-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

/** Column defaults: what the marker says, else what the label implies. Nothing is spoken unasked. */
export function columnsFromHeader(header) {
  return header.map((cell, i) => {
    const m = parseHeaderCell(cell);
    const language = m.language || guessLanguage(m.label);
    return {
      number: i + 1,
      ordinal: i,
      label: m.label || `Column ${i + 1}`,
      name: m.name || '',
      shown: m.hidden ? 0 : 1,
      spoken: m.hidden ? 0 : (language ? 1 : 0),
      repeats: m.repeat ?? DEFAULT_REPEAT,
      delay: m.delay ?? DEFAULT_DELAY,
      tts: 0,
      language: m.hidden ? '' : language,
      engine: m.engine || '',
      hidden: m.hidden,
    };
  });
}

/** File names arrive as "Accounting Lingo.csv" or a path; the dictionary's name is its stem. */
export function nameFromFile(fileName) {
  const base = String(fileName ?? '').split(/[\\/]/).pop() || '';
  return base.replace(/\.[a-z0-9]+$/i, '').trim() || 'Untitled';
}

export function importCsv(text, name) {
  const { header, rows } = parse(text);
  if (!header.length || !rows.length || header.every((h) => !h.trim())) return { ok: false, reason: 'empty' };
  const columns = columnsFromHeader(header);
  return {
    ok: true,
    dictionary: {
      id: uid(),
      name: String(name ?? '').trim() || 'Untitled',
      header,
      labels: columns.map((c) => c.label),
      rows,
      loops: null,
      range: null,
      imported_at: new Date().toISOString(),
    },
    columns,
    rowCount: rows.length,
  };
}
