/**
 * Lista „Zostaw jawne” (bez DOM, więc testowalna w vitest): dane urzędu, które mają zostać widoczne
 * w każdym piśmie, po jednej wartości w wierszu. Działa na zakresach po zakryciu, bez zmian w rdzeniu:
 * matchKeepList wskazuje zakresy, których CAŁA treść odpowiada wartości z listy, a applyCorrections
 * (corrections.ts) odsłania je przed ręcznymi poprawkami, więc ręczne „Zasłoń” ma pierwszeństwo.
 *
 * Lista działa sama w każdym kolejnym piśmie, dlatego w razie wątpliwości zakres zostaje zakryty.
 * Z tego powodu osoba nie jest porównywana przez personKey (corrections.ts): tam „Daniel Kowalski”
 * i „Daniela Kowalska” mają ten sam klucz, co przy jednym kliknięciu widać na pasku, a tu odsłoniłoby
 * po cichu inną osobę. Zamiast tego z mianownika powstają formy imienia i nazwiska w tym samym
 * przypadku. Forma, której reguły nie znają, po prostu się nie zgadza.
 *
 * Wartości mogą być danymi osobowymi: żyją w pamięci karty i w pliku, który zapisze użytkownik,
 * nigdy w localStorage (storage.ts, reguła c).
 */
import { isPerson, NUMERIC } from './corrections';
import type { Span } from './spans';

/** Wartość z listy: tekst z wiersza i klucze, z którymi porównuje się zakresy. */
export interface KeepValue {
  text: string;
  keys: ReadonlySet<string>;
}

/** Większy plik albo dłuższy wiersz to pismo wczytane przez pomyłkę, a nie lista. */
export const KEEP_MAX_VALUES = 500;
export const KEEP_MAX_LINE = 200;

// Znaki bez szerokości (spacja zerowa, łącznik miękki, BOM) nie zmieniają treści.
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/gu;

const clean = (s: string): string =>
  s
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/[‐‑‒–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
const textKey = (s: string): string =>
  `t:${clean(s)
    .toLowerCase()
    .replace(/[.,;]+$/, '')}`;
const compactKey = (s: string): string =>
  `c:${clean(s)
    .toLowerCase()
    .replace(/[\s-]+/g, '')}`;

// Sam numer, najwyżej z nazwą („NIP 526-10-40-828”) i kodem kraju. Inny tekst obok cyfr znaczy, że
// to nie jest sama ta dana.
const NUMBER_RE =
  /^(?:(?:nip|regon|krs|pesel|tel|telefon|fax|faks|nr|konto|rachunek|iban)\b[\s.:/]*)*(?:pl\s?)?([+(]?\d[\d\s().+/-]*)$/iu;

function digitsKey(s: string): string | null {
  const m = NUMBER_RE.exec(clean(s));
  if (!m) return null;
  const d = m[1].replace(/\D/g, '');
  // „+48 600 700 800”, „0048 600…” i „600 700 800” to ten sam telefon.
  return `d:${d.replace(/^(?:00)?48(?=\d{9}$)/, '')}`;
}

/* ── Odmiana imienia i nazwiska z mianownika ── */

/** Formy w kolejności: mianownik, dopełniacz, celownik, biernik, narzędnik, miejscownik. */
type Cases = readonly (readonly string[])[];
const CASES = 6;
const fixed = (w: string): Cases => Array.from({ length: CASES }, () => [w]);
/** Tylko mianownik: odmiana nieznana. */
const nominative = (w: string): Cases => [[w], [], [], [], [], []];

// Oboczność przed „-e” w celowniku i miejscowniku, dłuższe zakończenie przed krótszym.
const BEFORE_E: readonly (readonly [RegExp, string])[] = [
  [/st$/u, 'ście'],
  [/ch$/u, 'sze'],
  [/k$/u, 'ce'],
  [/g$/u, 'dze'],
  [/r$/u, 'rze'],
  [/t$/u, 'cie'],
  [/d$/u, 'dzie'],
  [/ł$/u, 'le'],
  [/(?<![crsd])z$/u, 'zie'],
  [/([bfmnpsvw])$/u, '$1ie'],
];
const beforeE = (stem: string): string | null => {
  const rule = BEFORE_E.find(([re]) => re.test(stem));
  return rule ? stem.replace(rule[0], rule[1]) : null;
};

/** „Anna”, „Maria”, „Sikora” (także mężczyzny) i nazwiska na „-o” („Fredro”, „Fredry”). */
function declineA(w: string): Cases {
  const stem = w.slice(0, -1);
  const gen = /[kglj]$/u.test(stem)
    ? [`${stem}i`, ...(/[aeou]j$/u.test(stem) ? [`${stem.slice(0, -1)}i`] : [])]
    : /i$/u.test(stem)
      ? [`${stem}i`, stem]
      : [`${stem}y`];
  const e = beforeE(stem);
  const dat = e ? [e] : gen;
  return [[w], gen, dat, [`${stem}ę`], [`${stem}ą`], dat];
}

/** Przymiotnikowe: „Kowalski”, „Konieczny”, „Jerzy”, „Antoni”. */
function declineAdjMale(w: string): Cases {
  const stem = w.endsWith('y') ? w.slice(0, -1) : w;
  const m = w.endsWith('y') ? `${stem}ym` : `${stem}m`;
  return [[w], [`${stem}ego`], [`${stem}emu`], [`${stem}ego`], [m], [m]];
}

/** „Kowalska”, „Konieczna”. */
function declineAdjFemale(w: string): Cases {
  const stem = w.slice(0, -1);
  const ej = /[kg]$/u.test(stem) ? `${stem}iej` : `${stem}ej`;
  return [[w], [ej], [ej], [`${stem}ą`], [`${stem}ą`], [ej]];
}

/** Męskie na spółgłoskę: „Jan”, „Marek”, „Paweł”, „Nowak”, „Wróbel”, „Stępień”, „Gołąb”. */
function declineMale(w: string): Cases {
  const soft: Record<string, string> = { ń: 'ni', ś: 'si', ć: 'ci', ź: 'zi' };
  const softened = (s: string): string => s.replace(/[ńśćź]$/u, (c) => soft[c]);
  // Bez słownika nie wiadomo, czy „e” jest ruchome („Marek”, ale „Józef”), więc powstają oba tematy.
  // Formy, której nie ma w języku, żadne pismo nie użyje.
  const stems = new Set([softened(w)]);
  for (const s of [
    w.replace(/i?e([^aąeęioóuy])$/u, '$1'),
    w.replace(/ó([^aąeęioóuy]+)$/u, 'o$1'),
    w.replace(/ą([^aąeęioóuy]+)$/u, 'ę$1'),
    w.replace(/ąb$/u, 'ębi'),
  ])
    if (s.length > 1) stems.add(softened(s));
  const all = [...stems];
  const gen = all.map((s) => `${s}a`);
  return [
    [w],
    gen,
    all.map((s) => `${s}owi`),
    gen,
    all.map((s) => (/[kg]$/u.test(s) ? `${s}iem` : `${s}em`)),
    all.flatMap((s) => {
      const e = /[kg]$|ch$/u.test(s) ? null : beforeE(s);
      return e ? [e] : [`${s}u`];
    }),
  ];
}

const ADJ_MALE = /(?:sk|ck|dzk)i$/u;
const ADJ_FEMALE = /(?:sk|ck|dzk)a$/u;
const MALE_ON_A = new Set(['barnaba', 'bonawentura', 'jarema', 'kosma', 'kuba', 'sasza']);
const isVowel = (c: string): boolean => /[aąeęioóuy]/u.test(c);

function firstForms(w: string, female: boolean): Cases {
  if (w.endsWith('a')) return declineA(w);
  if (female) return fixed(w);
  if (/[yi]$/u.test(w)) return declineAdjMale(w);
  if (w.endsWith('o')) {
    const [, ...rest] = declineMale(w.slice(0, -1));
    return [[w], ...rest];
  }
  return isVowel(w.slice(-1)) ? nominative(w) : declineMale(w);
}

const merge = (a: Cases, b: Cases): Cases => a.map((x, i) => [...new Set([...x, ...b[i]])]);

function surnameForms(w: string, female: boolean): Cases {
  if (female) {
    if (ADJ_FEMALE.test(w)) return declineAdjFemale(w);
    // „Konieczna” i „Wrona” kończą się tak samo, więc powstają obie odmiany.
    if (w.endsWith('a')) return merge(declineA(w), declineAdjFemale(w));
    return fixed(w); // „Annie Nowak”
  }
  if (/[yi]$/u.test(w)) return declineAdjMale(w);
  if (/[ao]$/u.test(w)) return declineA(w);
  return isVowel(w.slice(-1)) ? nominative(w) : declineMale(w);
}

const PERSON_WORD = /^\p{L}+(?:['’-]\p{L}+)*$/u;
const INITIAL = /^\p{L}\.?$/u;
// Żeńskie imię od męskiego („Stanisława”, „Romana”): „o Stanisławie Sikorze” znaczy oboje.
const PAIRED_NAME = /(?:sław|[^n]an|zef)a$/u;

/** Klucze osoby: imię i nazwisko w tym samym przypadku. Pusta lista dla samego nazwiska. */
function personKeys(value: string): string[] {
  const words = clean(value).toLowerCase().split(' ');
  if (words.length < 2 || !words.every((w) => PERSON_WORD.test(w) || INITIAL.test(w))) return [];
  const exact = [`p:${words.join(' ')}`];
  if (words.length > 4) return exact;
  const first = words[0];
  const last = words[words.length - 1];
  const adjFemale = ADJ_FEMALE.test(last);
  const adj = adjFemale || ADJ_MALE.test(last);
  // Inicjał nie mówi, czy to kobieta, czy mężczyzna: odmiana tylko przy nazwisku, które to mówi.
  if (INITIAL.test(first) && !adj) return exact;
  const female = adj ? adjFemale : first.endsWith('a') && !MALE_ON_A.has(first);
  const forms = words.map((w, i): Cases => {
    if (INITIAL.test(w)) return fixed(w);
    if (i < words.length - 1) return firstForms(w, female);
    // Nazwisko dwuczłonowe: pierwszy człon mężczyzny bywa nieodmieniony („Nowak-Kowalskiego”).
    return w
      .split('-')
      .map((part, k, parts): Cases => {
        const f = surnameForms(part, female);
        return k < parts.length - 1 && !female ? merge(f, fixed(part)) : f;
      })
      .reduce((a, b) => a.map((x, c) => x.flatMap((p) => b[c].map((q) => `${p}-${q}`))));
  });
  const keys = new Set(exact);
  // „Stanisławie Sikorze” to celownik kobiety i miejscownik mężczyzny o tym samym nazwisku, więc
  // przy nazwisku na „-a” ta forma nikogo nie odsłania.
  const ambiguous = !adj && last.endsWith('a') && (!female || PAIRED_NAME.test(first));
  for (let c = 0; c < CASES; c++) {
    if (ambiguous && (c === 5 || (female && c === 2))) continue;
    for (const s of forms
      .map((f) => f[c])
      .reduce((a, b) => a.flatMap((x) => b.map((y) => `${x} ${y}`))))
      keys.add(`p:${s}`);
  }
  return [...keys];
}

/* ── Lista i dopasowanie ── */

/** Wiersze listy bez pustych i powtórzonych. */
export function keepLines(text: string): string[] {
  const seen = new Map<string, string>();
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = clean(raw);
    if (line && !seen.has(line.toLowerCase())) seen.set(line.toLowerCase(), line);
  }
  return [...seen.values()];
}

export function parseKeepList(text: string): KeepValue[] {
  return keepLines(text).map((line) => {
    const digits = digitsKey(line);
    return {
      text: line,
      keys: new Set([
        textKey(line),
        compactKey(line),
        ...(digits ? [digits] : []),
        ...personKeys(line),
      ]),
    };
  });
}

/** Bieżąca lista z dopisanymi wartościami z pliku, których na niej jeszcze nie ma. */
export function mergeKeepLists(current: string, loaded: string): string {
  return keepLines(`${current}\n${loaded}`).join('\n');
}

/** Czy tekst pliku wygląda na listę: krótkie wiersze, niezbyt dużo. */
export function looksLikeKeepList(text: string): boolean {
  const lines = keepLines(text);
  return (
    lines.length > 0 &&
    lines.length <= KEEP_MAX_VALUES &&
    lines.every((l) => l.length <= KEEP_MAX_LINE)
  );
}

const PLACE = new Set(['ADRES', 'KOD-POCZTOWY', 'MIEJSCOWOŚĆ']);
// Numery z literami: odstępy i łączniki bez znaczenia („ABC 123456” i „ABC123456”).
const COMPACT = new Set([
  'NR-DOWODU',
  'NR-PASZPORTU',
  'NR-KSEF',
  'NR-KW',
  'PRAWO-JAZDY',
  'NR-UPRAWNIEŃ',
  'NR-KARTY-POBYTU',
  'NR-REJESTRACYJNY',
  'VIN',
  'ZNAK-SPRAWY',
]);

/** Klucz zakresu do porównania z listą; null, gdy zakres nie może wyjść jawny z listy. */
function spanMatchKey(original: string, span: Span): string | null {
  const text = original.slice(span.start, span.end);
  if (span.tokens.length !== 1)
    // Kilka danych pod jednym zakresem („Jan Kowalski 44051401359”) zostaje zakryte. Wyjątek to
    // części jednego adresu („07-215 Brzozowa”), gdy na liście stoi dokładnie ten sam tekst.
    return span.tokens.every((t) => PLACE.has(t)) ? textKey(text) : null;
  const t = span.tokens[0];
  if (isPerson(t)) return `p:${clean(text).toLowerCase()}`;
  if (NUMERIC.has(t)) return digitsKey(text);
  return COMPACT.has(t) ? compactKey(text) : textKey(text);
}

export interface KeepMatch {
  /** Numery zakresów, które odsłania lista. */
  listed: ReadonlySet<number>;
  /** Ile wartości nie odpowiada żadnemu zakresowi w tym piśmie. */
  unused: number;
}

/** Zakresy automatu, których cała treść odpowiada wartości z listy. */
export function matchKeepList(original: string, autoSpans: Span[], values: KeepValue[]): KeepMatch {
  const known = new Set<string>();
  for (const v of values) for (const k of v.keys) known.add(k);
  const listed = new Set<number>();
  const hit = new Set<string>();
  autoSpans.forEach((s, i) => {
    const key = spanMatchKey(original, s);
    if (key === null || !known.has(key)) return;
    listed.add(i);
    hit.add(key);
  });
  const used = values.filter((v) => [...hit].some((k) => v.keys.has(k))).length;
  return { listed, unused: values.length - used };
}
