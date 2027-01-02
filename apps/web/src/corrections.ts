/**
 * Ręczna korekta wyniku (bez DOM, więc testowalna w vitest). Urzędnik zostawia jawne to, co
 * automat zasłonił niepotrzebnie (podpis wójta, osoba „z up.”), i zasłania to, co automat
 * przeoczył (numer księgi wieczystej, „z koleżanką Anną”). Decyzje to lista w kolejności podjęcia;
 * applyCorrections nakłada je na zakresy z alignSpans przy każdym przeliczeniu, więc zmiana
 * „Co maskować” albo „Rozróżniaj osoby” nie gubi poprawek. Późniejsza decyzja wygrywa.
 *
 * Stan żyje wyłącznie w pamięci karty (main.ts), nigdy w localStorage: decyzje zawierają
 * fragmenty pisma.
 */
import { normalizeSurnameKey } from 'anonimizator/surnames';
import type { Span } from './spans';

export type Decision =
  /** Odsłoń zakresy leżące w całości w [start, end) oryginału (szerszy zakres zostaje zasłonięty). */
  | { kind: 'keep'; scope: 'here'; start: number; end: number }
  /**
   * „Zostaw jawne wszędzie”: miejsca tej samej osoby albo danej z chwili decyzji, każde jak keep
   * „tutaj”. Pozycje, a nie klucz: osoba dopisana później albo wklejona z innego pisma nie wychodzi
   * jawna bez wiedzy urzędnika.
   */
  | { kind: 'keep'; scope: 'same'; label: string; ranges: [number, number][] }
  /** Zasłoń [start, end) oryginału znacznikiem [token]. */
  | { kind: 'mask'; scope: 'here'; start: number; end: number; token: string }
  /** Reguła: zasłoń każde dosłowne wystąpienie tekstu (bez wielkości liter), w każdej wersji pisma. */
  | { kind: 'mask'; scope: 'all'; text: string; token: string }
  /**
   * Cofnij ręczne zasłonięcie w [start, end): miejsce wraca do stanu sprzed niego, więc to, co
   * zasłaniał automat (PESEL wchłonięty przez zaznaczenie), dalej jest zasłonięte.
   */
  | { kind: 'unmask'; scope: 'here'; start: number; end: number }
  /** Cofnij ręczne zasłonięcia w miejscach z chwili decyzji, jak unmask „tutaj” w każdym z nich. */
  | { kind: 'unmask'; scope: 'same'; label: string; ranges: [number, number][] };

/** Tokeny do wyboru przy „Zasłoń zaznaczenie”, w kolejności listy. */
export const MANUAL_TOKENS: readonly { token: string; label: string }[] = [
  { token: 'IMIĘ I NAZWISKO', label: 'Imię i nazwisko' },
  { token: 'MIEJSCOWOŚĆ', label: 'Miejscowość' },
  { token: 'ADRES', label: 'Adres' },
  { token: 'DANE', label: 'Inne dane' },
];

export const PERSON_TOKEN = 'IMIĘ I NAZWISKO';
export const isPerson = (token: string): boolean =>
  token === PERSON_TOKEN || token.startsWith('OSOBA-');

// Typy, przy których „ta sama dana” to te same cyfry („600 700 800” i „600-700-800”).
export const NUMERIC = new Set([
  'PESEL',
  'NIP',
  'REGON',
  'TELEFON',
  'NR-KONTA',
  'NR-KARTY',
  'KRS',
  'KOD-POCZTOWY',
]);

const WORD_CHAR = /[\p{L}\p{N}]/u;
const isWordChar = (c: string | undefined): boolean => !!c && WORD_CHAR.test(c);
const startsUpper = (s: string): boolean => /^\p{Lu}/u.test(s);

/** Klucz nazwiska: forma bazowa z rdzenia, osobno dla każdej części nazwiska z łącznikiem. */
const surnameKey = (w: string): string => w.split('-').map(normalizeSurnameKey).join('-');

// Końcówki odmiany imienia („Janowi”, „Jerzego”, „Janem”, „Janinie”, „Anną”). Na końcu wyrazu
// wygrywa najwcześniej zaczynająca się, więc „Janinie” traci „ie”, a nie samo „e”.
const NAME_ENDING = /(?:owi|ego|emu|em|ie|ym|im|ą|ę|a|y|i|u|o|e)$/u;

/**
 * Rdzeń imienia: bez końcówki, bez miękkiego „i” („Maria”, „Marii” → „mar”) i z ruchomym „e”
 * („Marek”, „Marka” → „mark”). Całe imię, a nie jego początek: „Jan”, „Janina” i „Janusz” mają
 * różne rdzenie. Gdy odmiana nie trafi, rdzenie się różnią i znacznik zostaje zasłonięty.
 */
function nameStem(w: string): string {
  const s = w.replace(NAME_ENDING, '');
  const stem = s.length >= 2 ? s : w;
  return (stem.length > 2 ? stem.replace(/i$/u, '') : stem).replace(/e([kłcń])$/u, '$1');
}

/**
 * Klucz osoby: nazwisko o tym samym normalizeSurnameKey i imię o tym samym rdzeniu (nameStem:
 * „Jan Nowak”, „Jana Nowaka”, „Janowi Nowakowi”). Inicjał („J. Nowak”) ma własny klucz, więc nie
 * łączy się z pełnym imieniem. Samo nazwisko łączy się tylko z samym nazwiskiem.
 */
export function personKey(text: string): string {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, ''))
    .filter(Boolean);
  if (!words.length) return 'P:';
  const last = surnameKey(words[words.length - 1].replace(/\.$/, '').toLowerCase());
  if (words.length === 1) return `P:|${last}`;
  const first = words[0].toLowerCase();
  const letters = first.replace(/[^\p{L}]/gu, '');
  const initial = first.endsWith('.') || letters.length < 2;
  return `P:${initial ? first : nameStem(letters)}|${last}`;
}

/** Klucz „ta sama osoba albo dana” zakresu: rodzaj danych i znormalizowany tekst oryginału. */
export function spanKey(original: string, span: Pick<Span, 'start' | 'end' | 'tokens'>): string {
  const text = original.slice(span.start, span.end);
  if (span.tokens.length === 1) {
    const t = span.tokens[0];
    if (isPerson(t)) return personKey(text);
    if (NUMERIC.has(t)) return `${t}:${text.replace(/\D/g, '')}`;
    return `${t}:${text.toLowerCase().replace(/\s+/g, ' ').trim()}`;
  }
  // Zakres grupowy („[IMIĘ I NAZWISKO] [PESEL]”) łączy się tylko z taką samą grupą.
  return `${span.tokens.map((t) => (isPerson(t) ? 'P' : t)).join('+')}:${text.toLowerCase().replace(/\s+/g, ' ').trim()}`;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Wystąpienia tekstu reguły „Zasłoń wszędzie”: dokładny ciąg bez wielkości liter, także w środku
 * dłuższego wyrazu („KR1P/00012345/9a”) i nachodzące na siebie. Odstęp w regule łapie dowolny
 * odstęp w wierszu: podwójną spację, tabulator i twardą spację (U+00A0) z Worda. Ciąg rozdzielony
 * enterem nie jest wystąpieniem (znacznik nie przechodzi przez koniec wiersza). Osoba zapisana
 * wielką literą łapie tylko zapis wielką literą („malec” w zdaniu to nie nazwisko „Malec”).
 * Jednowyrazowa osoba łapie też formy o tym samym kluczu nazwiska pisane wielką literą („Anną”
 * łapie „Anny”), zawsze całym wyrazem: dosłowne „Trzmielak” w „Trzmielakowi” zostawiłoby jawną
 * końcówkę.
 */
export function findOccurrences(original: string, text: string, token: string): [number, number][] {
  const needle = text.trim();
  if (!needle) return [];
  const found = new Map<number, number>();
  const re = new RegExp(
    needle
      .split(/[^\S\r\n]+/)
      .map(escapeRe)
      .join(String.raw`[^\S\r\n]+`),
    'giu',
  );
  for (let m = re.exec(original); m; m = re.exec(original)) {
    const a = m.index;
    re.lastIndex = a + 1;
    if (isPerson(token) && startsUpper(needle) && !startsUpper(m[0])) continue;
    found.set(a, a + m[0].length);
  }
  if (isPerson(token) && !needle.includes(' ') && /^\p{L}[\p{L}-]{2,}$/u.test(needle)) {
    const key = surnameKey(needle.toLowerCase());
    for (const m of original.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
      const w = m[0];
      if (w.length >= 3 && startsUpper(w) && surnameKey(w.toLowerCase()) === key) {
        const a = m.index ?? 0;
        found.set(a, Math.max(found.get(a) ?? 0, a + w.length));
      }
    }
  }
  return [...found.entries()].sort((x, y) => x[0] - y[0]);
}

const overlaps = (s: { start: number; end: number }, a: number, b: number): boolean =>
  a < s.end && s.start < b;
const inside = (s: { start: number; end: number }, a: number, b: number): boolean =>
  a <= s.start && s.end <= b;

/**
 * Zakres w trakcie nakładania. Automatyczny ma numer `ai` w autoSpans; ręczny ma numer decyzji `by`,
 * która go utworzyła, oraz zakresy (`under`) i odsłonięcia automatu (`wasKept`) sprzed niej, żeby
 * „Cofnij zasłonięcie” wróciło dokładnie do tamtego stanu.
 */
interface Cover extends Span {
  ai: number;
  by: number;
  under: Cover[];
  /** Numer zakresu automatu i to, czy odsłoniła go lista „Zostaw jawne”. */
  wasKept: [number, boolean][];
}

const NONE_LISTED: ReadonlySet<number> = new Set();

export interface Corrected {
  /** Zakresy wyniku po poprawkach, posortowane, bez nakładania. */
  spans: Span[];
  /** Zakresy automatyczne odsłonięte ręcznie albo przez listę „Zostaw jawne”, posortowane. */
  kept: Span[];
  /**
   * Dla każdego zakresu z `kept`: true, gdy odsłania go tylko lista (keep-list.ts), więc po jej
   * wyłączeniu znów będzie zakryty. Miejsce odsłonięte też ręcznie należy do ręcznych poprawek.
   */
  byList: boolean[];
  /** Ile miejsc zmieniła każda decyzja (do listy poprawek i komunikatów). */
  effects: number[];
  /** Numer decyzji, która utworzyła zakres z `spans` (-1 dla zakresu automatu). */
  by: number[];
}

/**
 * Nakłada decyzje na zakresy automatyczne. „Zostaw jawne” zdejmuje cały zakres, także grupowy,
 * ale tylko taki, który mieści się w miejscu decyzji: gdy po edycji źródła do odsłoniętego nazwiska
 * dołączy PESEL („Jan Nowak 44051401359” w jednym zakresie), decyzja przestaje działać i całość
 * zostaje zasłonięta, bo o PESEL-u urzędnik nie decydował.
 * Zasłonięcie nachodzące na zakresy łączy się z nimi w jeden (suma przedziałów) z tokenem
 * decyzji; zasłonięcie miejsca odsłoniętego wcześniej przywraca zakres automatyczny z jego
 * znacznikami; zasłonięcie wewnątrz zakresu, który już jest zasłonięty, nic nie zmienia.
 * Cofnięcie zasłonięcia (unmask) przywraca to, co zakres ręczny wchłonął, a nie odsłania automatu.
 *
 * `listed` to numery zakresów z listy „Zostaw jawne”. Są odsłonięte, zanim zadziała pierwsza
 * decyzja, więc każde ręczne zasłonięcie ma przed listą pierwszeństwo.
 */
export function applyCorrections(
  original: string,
  autoSpans: Span[],
  decisions: Decision[],
  listed: ReadonlySet<number> = NONE_LISTED,
): Corrected {
  if (!decisions.length && !listed.size)
    return { spans: autoSpans, kept: [], byList: [], effects: [], by: autoSpans.map(() => -1) };
  const autoCover = (i: number): Cover => ({
    ...autoSpans[i],
    ai: i,
    by: -1,
    under: [],
    wasKept: [],
  });
  let cover: Cover[] = autoSpans.map((_, i) => autoCover(i)).filter((c) => !listed.has(c.ai));
  // Odsłonięte zakresy automatu; wartość true = odsłania tylko lista.
  const kept = new Map<number, boolean>();
  for (const i of listed) if (autoSpans[i]) kept.set(i, true);
  const effects: number[] = [];
  /** Zdejmuje zakres ręczny: wraca to, co wchłonął, i odsłonięcia automatu sprzed niego. */
  const release = (c: Cover): void => {
    cover = cover
      .filter((x) => x !== c)
      .concat(c.under.filter((u) => !c.wasKept.some(([k]) => k === u.ai)));
    for (const [k, byList] of c.wasKept) kept.set(k, byList);
  };
  /**
   * „Zostaw jawne” zdejmuje zakresy leżące w całości w którymś z miejsc decyzji. Zakres ręczny tylko
   * zdejmuje, jak „Cofnij zasłonięcie”: to, co wchłonął z automatu, wraca zasłonięte.
   */
  const keepAll = (ranges: [number, number][]): number => {
    const hit = cover.filter((c) => ranges.some(([a, b]) => inside(c, a, b)));
    for (const c of hit) {
      if (c.by >= 0) release(c);
      else {
        kept.set(c.ai, false);
        cover = cover.filter((x) => x !== c);
      }
    }
    // Miejsce jawne już z listy: decyzja urzędnika zostaje także po wyłączeniu listy.
    let n = hit.length;
    for (const [i, byList] of kept)
      if (byList && ranges.some(([a, b]) => inside(autoSpans[i], a, b))) {
        kept.set(i, false);
        n++;
      }
    return n;
  };
  const maskAt = (a: number, b: number, token: string, by: number): boolean => {
    if (!(a >= 0 && b <= original.length && a < b)) return false;
    const restored = [...kept].filter(([i]) => overlaps(autoSpans[i], a, b));
    for (const [i] of restored) {
      kept.delete(i);
      cover.push(autoCover(i));
    }
    if (cover.some((c) => c.start <= a && b <= c.end)) return restored.length > 0;
    let s = a;
    let e = b;
    const under: Cover[] = [];
    for (;;) {
      const hit = cover.filter((c) => overlaps(c, s, e));
      if (!hit.length) break;
      for (const c of hit) {
        s = Math.min(s, c.start);
        e = Math.max(e, c.end);
        under.push(c);
      }
      cover = cover.filter((c) => !hit.includes(c));
    }
    cover.push({
      start: s,
      end: e,
      tokens: [token],
      gaps: [],
      source: 'manual',
      ai: -1,
      by,
      under,
      wasKept: restored,
    });
    return true;
  };
  decisions.forEach((d, i) => {
    let n = 0;
    if (d.kind === 'keep') {
      n = keepAll(d.scope === 'here' ? [[d.start, d.end]] : d.ranges);
    } else if (d.kind === 'unmask') {
      // Zakres ręczny w miejscu decyzji albo szerszy od niego (po ponownym włączeniu typu urósł).
      const ranges = d.scope === 'here' ? [[d.start, d.end]] : d.ranges;
      const hit = cover.filter(
        (c) =>
          c.by >= 0 &&
          ranges.some(([a, b]) => inside(c, a, b) || inside({ start: a, end: b }, c.start, c.end)),
      );
      for (const c of hit) release(c);
      n = hit.length;
    } else {
      const ranges =
        d.scope === 'here'
          ? [[d.start, d.end] as [number, number]]
          : findOccurrences(original, d.text, d.token);
      for (const [a, b] of ranges) if (maskAt(a, b, d.token, i)) n++;
    }
    effects.push(n);
  });
  cover.sort((x, y) => x.start - y.start);
  const spans = cover.map(({ ai: _a, by: _b, under: _u, wasKept: _w, ...s }) => s as Span);
  const open = [...kept].sort((x, y) => x[0] - y[0]);
  return {
    spans,
    kept: open.map(([i]) => autoSpans[i]),
    byList: open.map(([, byList]) => byList),
    effects,
    by: cover.map((c) => c.by),
  };
}

/**
 * Zaznaczenie [start, end) poprawione do zasłonięcia: bez odstępów na brzegach, rozszerzone do
 * całych wyrazów i numerów i do całych zakresów, o które zahacza (zasłonięcie połowy numeru zostawiłoby
 * drugą połowę jawną). null, gdy po przycięciu nic nie zostaje.
 */
export function snapSelection(
  original: string,
  start: number,
  end: number,
  spans: Pick<Span, 'start' | 'end'>[],
): { start: number; end: number } | null {
  let a = Math.max(0, Math.min(start, end));
  let b = Math.min(original.length, Math.max(start, end));
  while (a < b && /\s/.test(original[a])) a++;
  while (b > a && /\s/.test(original[b - 1])) b--;
  if (a >= b) return null;
  // Znak wewnątrz wyrazu albo numeru: litera, cyfra, a także „/”, „-”, „.” i „_” między nimi
  // („OS1W/00045123/6”, „Nowak-Kowalska”, „3.05.1958”), żeby nie zostawić jawnej końcówki numeru.
  const inWord = (i: number): boolean =>
    isWordChar(original[i]) ||
    (/[/._-]/.test(original[i] ?? '') &&
      isWordChar(original[i - 1]) &&
      isWordChar(original[i + 1]));
  for (let changed = true; changed; ) {
    changed = false;
    while (a > 0 && inWord(a - 1) && inWord(a)) {
      a--;
      changed = true;
    }
    while (b < original.length && inWord(b) && inWord(b - 1)) {
      b++;
      changed = true;
    }
    for (const s of spans) {
      if (overlaps(s, a, b) && (s.start < a || s.end > b)) {
        a = Math.min(a, s.start);
        b = Math.max(b, s.end);
        changed = true;
      }
    }
  }
  return { start: a, end: b };
}

/** Wiersze zakresu [start, end) bez pustych brzegów: znacznik nie przechodzi przez koniec wiersza. */
export function lineRanges(original: string, start: number, end: number): [number, number][] {
  const out: [number, number][] = [];
  let a = start;
  for (let i = start; i <= end; i++) {
    if (i === end || original[i] === '\n') {
      let s = a;
      let e = i;
      while (s < e && /\s/.test(original[s])) s++;
      while (e > s && /\s/.test(original[e - 1])) e--;
      if (s < e) out.push([s, e]);
      a = i + 1;
    }
  }
  return out;
}

/**
 * Domyślny rodzaj danych zaznaczenia: z wielkiej litery osoba, w innym razie „Inne dane”. Tekst
 * z cyframi („OS1W/00045123/6”) to numer, nie osoba, nawet gdy zaczyna się wielką literą.
 */
export function defaultToken(text: string): string {
  const t = text.trim();
  return startsUpper(t) && !/\d/.test(t) ? PERSON_TOKEN : 'DANE';
}

/**
 * Decyzje po zmianie tekstu źródłowego. Ręczne decyzje są przypięte do dokładnego tekstu z chwili
 * decyzji, więc każda zmiana źródła zdejmuje „Zostaw jawne” (tu i wszędzie), „Cofnij zasłonięcie”
 * i zasłonięcia „tutaj”. Zostają tylko zasłonięcia „wszędzie”: to reguła tekstowa, którą
 * applyCorrections stosuje od nowa do każdego tekstu. `dropped` to liczba zdjętych decyzji.
 */
export function afterSourceEdit(decisions: Decision[]): { decisions: Decision[]; dropped: number } {
  const rules = decisions.filter((d) => d.kind === 'mask' && d.scope === 'all');
  return { decisions: rules, dropped: decisions.length - rules.length };
}

/** Zasłonięcia „wszędzie”, których tekstu nie ma w `original` (na liście poprawek z „0 miejsc”). */
export function rulesWithoutPlace(original: string, decisions: Decision[]): number {
  return decisions.filter(
    (d) =>
      d.kind === 'mask' && d.scope === 'all' && !findOccurrences(original, d.text, d.token).length,
  ).length;
}

/** Ile miejsc odsłania tylko lista „Zostaw jawne”: po jej wyłączeniu znów będą zakryte. */
export const listedCount = (c: Pick<Corrected, 'byList'>): number =>
  c.byList.filter(Boolean).length;

/** Liczby do stopki i protokołu: znaczniki odsłonięte ręcznie i fragmenty zasłonięte ręcznie. */
export function correctionCounts(c: Pick<Corrected, 'spans' | 'kept' | 'byList'>): {
  kept: number;
  masked: number;
} {
  return {
    kept: c.kept.reduce((n, s, i) => n + (c.byList[i] ? 0 : s.tokens.length), 0),
    masked: c.spans.filter((s) => s.source === 'manual').length,
  };
}
