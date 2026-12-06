// Wykrywanie wzorców „odstęp, opcjonalny znak, odstęp” w źródle wyrażenia regularnego. Wspólne dla
// sondy (scripts/perf/sonda-odstepow.mjs) i testu rdzenia (packages/core/src/odstepy.test.ts).
//
// Klasa: dwa kwantyfikatory bez górnej granicy nad odstępem (spacja albo tabulator) w tym samym
// ciągu, a między nimi tylko elementy opcjonalne: „[ \t]*,?[ \t]*”, „\s*:?\s*”,
// „[ \t]*(?:r\.)?[ \t,]*”, także przez brzeg grupy („(?:x[ \t]*:?)?[ \t]+”). Długi odstęp da się
// wtedy podzielić między oba kwantyfikatory na k sposobów i każde nieudane dopasowanie kosztuje
// k² kroków już od jednej pozycji startu. Zapis bez tej wady: „[ \t]*(?:,[ \t]*)?”.
// Kwantyfikator z granicą („[ \t]{1,4}”) nie wchodzi do klasy: koszt rośnie wtedy liniowo.

const INF = Number.POSITIVE_INFINITY;

/** Drzewo wyrażenia: lista alternatyw, każda to ciąg elementów {atom, min, max, group, assert, alts}. */
function parse(src) {
  let i = 0;
  function alternatives() {
    const alts = [];
    let seq = [];
    while (i < src.length && src[i] !== ')') {
      const c = src[i];
      if (c === '|') {
        alts.push(seq);
        seq = [];
        i++;
        continue;
      }
      const start = i;
      let kind = 'atom';
      let inner = null;
      if (c === '\\') {
        const n = src[i + 1];
        if ((n === 'u' && src[i + 2] === '{') || ((n === 'p' || n === 'P') && src[i + 2] === '{'))
          i = src.indexOf('}', i) + 1;
        else if (n === 'u') i += 6;
        else if (n === 'x') i += 4;
        else if (n === 'c') i += 3;
        else i += 2;
      } else if (c === '[') {
        i++;
        if (src[i] === '^') i++;
        if (src[i] === ']') i++;
        while (i < src.length && src[i] !== ']') i += src[i] === '\\' ? 2 : 1;
        i++;
      } else if (c === '(') {
        i++;
        kind = 'group';
        if (src[i] === '?') {
          if (src[i + 1] === ':') i += 2;
          else if (src[i + 1] === '=' || src[i + 1] === '!') {
            i += 2;
            kind = 'assert';
          } else if (src[i + 1] === '<' && (src[i + 2] === '=' || src[i + 2] === '!')) {
            i += 3;
            kind = 'assert';
          } else if (src[i + 1] === '<') i = src.indexOf('>', i) + 1;
        }
        inner = alternatives();
        i++; // ')'
      } else i++;
      const atom = src.slice(start, i);
      let min = 1;
      let max = 1;
      const q = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})\??/.exec(src.slice(i));
      if (q) {
        if (q[1] === '*') [min, max] = [0, INF];
        else if (q[1] === '+') [min, max] = [1, INF];
        else if (q[1] === '?') [min, max] = [0, 1];
        else {
          min = +q[2];
          max = q[3] ? (q[4] === '' ? INF : +q[4]) : min;
        }
        i += q[0].length;
      }
      if (kind === 'assert') [min, max] = [0, 0];
      seq.push({ atom, min, max, group: kind === 'group', assert: kind === 'assert', alts: inner });
    }
    alts.push(seq);
    return alts;
  }
  const top = [];
  while (i < src.length) {
    top.push(...alternatives());
    i++;
  }
  return top;
}

/** Wszystkie ciągi drzewa (alternatywy na każdym poziomie, także w asercjach). */
function allSeqs(alts, out = []) {
  for (const seq of alts) {
    out.push(seq);
    for (const el of seq) if (el.alts) allSeqs(el.alts, out);
  }
  return out;
}

/** Bity odstępu (1 spacja, 2 tabulator), które pasują do atomu. Tylko klasy samych odstępów
 *  i znaków przestankowych: „.”, „[^\n]” czy „[\d \t-]” obejmują też litery albo cyfry, a pętla
 *  po nich do końca wiersza po prostu się udaje. */
function spaceBits(atom, flags) {
  try {
    const r = new RegExp(`^(?:${atom})$`, flags.replace(/[gy]/g, ''));
    if (r.test('a') || r.test('0')) return 0;
    return (r.test(' ') ? 1 : 0) | (r.test('\t') ? 2 : 0);
  } catch {
    return 0;
  }
}

/** Bity odstępu, które atom w ogóle dopasowuje (także klasy z literami, np. „[^\n:]”). */
function anyBits(atom, flags) {
  try {
    const r = new RegExp(`^(?:${atom})$`, flags.replace(/[gy]/g, ''));
    return (r.test(' ') ? 1 : 0) | (r.test('\t') ? 2 : 0);
  } catch {
    return 0;
  }
}

/** Czy odstęp może przejść przez element bez dopasowania czegoś innego: element opcjonalny albo
 *  atom z górną granicą, który dopasowuje odstęp („[^\n:]{1,40}”). Taki środek nie przerywa
 *  podziału długiego odstępu między dwa kwantyfikatory. */
const transparent = (el, flags) =>
  el.min === 0 || (!el.group && !el.assert && el.max !== INF && anyBits(el.atom, flags) !== 0);

/** Bity odstępu, który element powtarza bez granicy na swoim brzegu (side 'first' albo 'last'):
 *  sam atom z kwantyfikatorem bez górnej granicy albo grupa, której któraś alternatywa zaczyna się
 *  (kończy) takim atomem, z pominięciem elementów opcjonalnych. Asercja na brzegu przerywa
 *  szukanie: zwykle wyklucza odstęp („[ \t]*(?=:)”). */
function edgeBits(node, flags, side) {
  if (node.assert) return 0;
  if (!node.group) return node.max === INF ? spaceBits(node.atom, flags) : 0;
  let bits = 0;
  for (const alt of node.alts) {
    for (const el of side === 'first' ? alt : [...alt].reverse()) {
      if (el.assert) break;
      bits |= edgeBits(el, flags, side);
      if (!transparent(el, flags)) break;
    }
  }
  return bits;
}

const fmt = (x) =>
  x.atom +
  (x.min === 1 && x.max === 1
    ? ''
    : x.min === 0 && x.max === 1
      ? '?'
      : x.max === INF
        ? x.min
          ? '+'
          : '*'
        : `{${x.min},${x.max}}`);

/** Miejsca klasy w wyrażeniu jako krótkie wycinki źródła wokół pary kwantyfikatorów. */
export function classHits(re) {
  if (re.flags.includes('v')) return [];
  const hits = [];
  for (const seq of allSeqs(parse(re.source))) {
    for (let a = 0; a < seq.length; a++) {
      const bits = edgeBits(seq[a], re.flags, 'last');
      if (!bits) continue;
      for (let b = a + 1; b < seq.length; b++) {
        const B = seq[b];
        if (B.assert) break;
        if (edgeBits(B, re.flags, 'first') & bits) {
          const mid = seq
            .slice(a + 1, b)
            .map(fmt)
            .join('');
          hits.push(`…${fmt(seq[a]).slice(-50)}${mid}${fmt(B).slice(0, 50)}…`);
          break;
        }
        if (!transparent(B, re.flags)) break;
      }
    }
  }
  return hits;
}
