/* Tables pasted back from an AI answer: a heading row and one value row per card.
   Pure over the text. Understands tilde- or tab-separated rows, or a markdown table (pipes). */

import { emit } from './csv.js';

export function parseTable(text) {
  let lines = String(text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { ok: false, reason: 'short' };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes('~') ? '~' : lines[0].includes('|') ? '|' : null;
  if (!sep) return { ok: false, reason: 'delimiter' };
  if (sep === '|') {
    lines = lines
      .map((l) => l.replace(/^\|/, '').replace(/\|$/, '').trim())
      .filter((l, i) => !(i === 1 && /^[\s|:-]+$/.test(l)));
  }
  const split = (l) => (sep === '|' ? l.split('|') : l.split(sep)).map((s) => s.trim());
  const header = split(lines[0]);
  if (!header.length || header.every((h) => !h)) return { ok: false, reason: 'empty' };
  const rows = lines.slice(1).map(split);
  if (rows.some((r) => r.length !== header.length)) return { ok: false, reason: 'ragged', cols: header.length };
  return { ok: true, header, rows };
}

/** The dictionary written back out as tilde CSV, ready to share. */
export function toCsvText(dict) {
  return emit(dict.header, dict.rows);
}
