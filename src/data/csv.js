/* The CSV contract: tilde-delimited (~), a plain header line, one row per line.
   The receiver must be able to read this before importing — that is why it is plain.
   Shared with the Rust/Android apps (docs/FORMAT.md §2): never invent another delimiter. */

export const DELIMITER = '~';

/** A BOM, if a spreadsheet wrote one, is not part of the first heading. */
const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

export function parse(text) {
  const lines = stripBom(String(text ?? '')).split(/\r?\n/).filter((l) => l.length > 0);
  if (!lines.length) return { header: [], rows: [] };
  const header = lines[0].split(DELIMITER).map((s) => s.trim());
  const rows = lines.slice(1).map((l) => {
    const cells = l.split(DELIMITER);
    return header.map((_, i) => (cells[i] ?? '').trim());
  });
  return { header, rows };
}

export function emit(header, rows) {
  const lines = [header.join(DELIMITER), ...rows.map((r) => header.map((_, i) => r[i] ?? '').join(DELIMITER))];
  return lines.join('\n') + '\n';
}
