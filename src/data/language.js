/* WHICH LANGUAGE IS A COLUMN? Labels are human words ("Chinese", "Luxembourgish"); speech wants BCP-47
   tags ("zh", "lb"). Names come from the platform's own Intl.DisplayNames so we do not hand-copy a table. */

/* Codes worth asking about when matching a label. Extend freely — a guess never overwrites a marker. */
const CODES = ['en', 'zh', 'lb', 'fr', 'pt', 'es', 'de', 'it', 'ja', 'ko', 'nl', 'ru', 'ar', 'hi', 'tr',
  'pl', 'sv', 'da', 'no', 'fi', 'cs', 'sk', 'hu', 'ro', 'bg', 'el', 'he', 'th', 'vi', 'id', 'ms', 'uk', 'yue', 'la'];
const ALIASES = { mandarin: 'zh', 'mandarin chinese': 'zh', cantonese: 'yue', 'pinyin': '', farsi: 'fa', 'brazilian': 'pt' };

let displayNames = null;
try { displayNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' }); } catch { displayNames = null; }

export function englishName(code) {
  try { return displayNames ? displayNames.of(code) : code; } catch { return code; }
}

/** The language's name in its own language ("Français", "中文") for menus. */
export function ownName(code) {
  try { return new Intl.DisplayNames([code], { type: 'language', fallback: 'code' }).of(code) || code; } catch { return code; }
}

export function guessLanguage(label) {
  const key = String(label ?? '').trim().toLowerCase();
  if (!key) return '';
  if (key in ALIASES) return ALIASES[key];
  for (const code of CODES) {
    const name = englishName(code).toLowerCase();
    if (name === key) return code;
    if (name.split(/[\s(]/)[0] === key && key.length > 3) return code;
  }
  return '';
}

/** Merge language codes seen in voices, files and current columns into a pickable list. */
export function languageChoices(extra = []) {
  const codes = new Set([...CODES, ...extra.filter(Boolean)]);
  return [...codes]
    .map((code) => ({ code, own: ownName(code), english: englishName(code) }))
    .sort((a, b) => a.own.localeCompare(b.own));
}
