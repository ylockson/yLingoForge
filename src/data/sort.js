/* SORTING, including the Chinese ending sort: sort by the last syllable — the tail — then by the word.
   Ported verbatim from the Android app (ReaderScreen.kt); the acceptance test in test/sort.test.js
   is that it reproduces its result on the real dictionary. */

export const MANDARIN_SYLLABLES = new Set(("a ai an ang ao e ei en eng er o ou " +
  "ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu pa pai pan pang pao pei pen peng " +
  "pi pian piao pie pin ping po pou pu ma mai man mang mao me mei men meng mi mian miao mie min ming miu " +
  "mo mou mu fa fan fang fei fen feng fo fou fu da dai dan dang dao de dei den deng di dia dian diao die " +
  "ding diu dong dou du duan dui dun duo ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan " +
  "tui tun tuo na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nue " +
  "nuo nv la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lue lun " +
  "luo lv ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo ka kai kan kang kao " +
  "ke ken keng kong kou ku kua kuai kuan kuang kui kun kuo ha hai han hang hao he hei hen heng hong hou hu " +
  "hua huai huan huang hui hun huo ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun qi qia qian " +
  "qiang qiao qie qin qing qiong qiu qu quan que qun xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue " +
  "xun zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo " +
  "cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo sha shai " +
  "shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo ran rang rao re ren " +
  "reng ri rong rou ru rua ruan rui run ruo za zai zan zang zao ze zei zen zeng zi zong zou zu zuan zui zun " +
  "zuo ca cai can cang cao ce cen ceng ci cong cou cu cuan cui cun cuo sa sai san sang sao se sen seng si " +
  "song sou su suan sui sun suo ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun wa wai wan wang " +
  "wei wen weng wo wu n ng m hm hng").split(' '));

const TONE_MAP = { '\u0101': 'a', '\u00e1': 'a', '\u01ce': 'a', '\u00e0': 'a', '\u0113': 'e', '\u00e9': 'e',
  '\u011b': 'e', '\u00e8': 'e', '\u012b': 'i', '\u00ed': 'i', '\u01d0': 'i', '\u00ec': 'i', '\u014d': 'o',
  '\u00f3': 'o', '\u01d2': 'o', '\u00f2': 'o', '\u016b': 'u', '\u00fa': 'u', '\u01d4': 'u', '\u00f9': 'u',
  '\u01d6': 'v', '\u01d8': 'v', '\u01da': 'v', '\u01dc': 'v', '\u00fc': 'v' };

export function foldTones(s) {
  return String(s ?? '').toLowerCase().replace(/./gu, (ch) => TONE_MAP[ch] ?? ch);
}

/* The last `[...]` group when the cell carries the breakdown, else the longest suffix that IS a
   known syllable. A syllable missing from the table costs the grouping rather than faking one. */
export function lastSyllable(raw) {
  const groups = [...String(raw ?? '').matchAll(/\[([^\]]+)\]/g)];
  if (groups.length) return groups[groups.length - 1][1];
  const word = String(raw ?? '').trim();
  if (!word) return '';
  let best = '';
  for (let i = 0; i < word.length; i++) {
    const candidate = word.slice(i);
    if (candidate.length > best.length && MANDARIN_SYLLABLES.has(foldTones(candidate))) best = candidate;
  }
  return best || word;
}

/* The user's trick, literally: the key is "tail, then word". Tone-folded first so rhymes run
   alphabetically, then toned so tones order within a group. Blank cells sort last in both directions. */
export function endingKey(cell) {
  const tail = lastSyllable(cell);
  return `${foldTones(tail)}\u0000${tail.toLowerCase()}\u0000${String(cell ?? '').trim().toLowerCase()}`;
}

/** sort: { column: 1-based column number, desc: bool, ending: bool } or null = the file's own order. */
const compare = (aKey, bKey, desc) => {
  const k = aKey.localeCompare(bKey) || 0;
  return desc ? -k : k;
};

export function sortRows(rows, column, mode) {
  const text = (r) => String(r[column] ?? '').trim();
  const key = mode === 'end' ? (r) => endingKey(text(r)) : (r) => text(r).toLowerCase();
  const blank = (r) => (text(r) === '' ? 1 : 0);
  return [...rows].sort((a, b) => (blank(a) - blank(b)) || compare(key(a), key(b), mode === 'za'));
}

/** Order indices (0-based file rows) by a setting's saved sort. Nothing saved = the file's order. */
export function orderOf(rows, sort) {
  const fileOrder = rows.map((_, i) => i);
  if (!sort || sort.sort_column == null) return fileOrder;
  const col = Number(sort.sort_column) - 1;
  if (!(col >= 0 && col < (rows[0]?.length ?? 0))) return fileOrder;
  const mode = sort.sort_ending ? 'end' : (sort.sort_desc ? 'za' : 'az');
  const text = (i) => String(rows[i][col] ?? '').trim();
  const key = mode === 'end' ? (i) => endingKey(rows[i][col]) : (i) => text(i).toLowerCase();
  const blank = (i) => (text(i) === '' ? 1 : 0);
  return [...fileOrder].sort((a, b) => (blank(a) - blank(b)) || compare(key(a), key(b), mode === 'za'));
}
