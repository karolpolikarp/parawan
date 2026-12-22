// Narzędzia tekstowe z util.ts wprost. Przez redactPII błąd w windowMemo wyszedłby dopiero w długim
// dokumencie z powtórzeniami, a przesunięcie w splitWords tylko w układach z nietypowym odstępem.
import { expect, test, vi } from 'vitest';
import {
  countOf,
  escapeRe,
  ocrCounts,
  ocrDigits,
  RE_HAS_OCR_DIGIT,
  RE_OCR_DIGIT_CLUSTER,
  splitWords,
  windowMemo,
} from './util.js';

test.each([
  ['Jan  Kowalski\tX', ['Jan', '  ', 'Kowalski', '\t', 'X'], ['Jan', 'Kowalski', 'X']],
  ['Jan \t Nowak', ['Jan', ' \t ', 'Nowak'], ['Jan', 'Nowak']],
  // Odstęp na brzegu daje pusty wyraz, żeby wyrazy zostały na parzystych indeksach parts.
  [' Jan ', ['', ' ', 'Jan', ' ', ''], ['', 'Jan', '']],
  ['Jan', ['Jan'], ['Jan']],
  ['', [''], ['']],
  // Koniec wiersza nie jest odstępem między wyrazami.
  ['Jan\nNowak Ewa', ['Jan\nNowak', ' ', 'Ewa'], ['Jan\nNowak', 'Ewa']],
])('splitWords: %j', (input, parts, words) => {
  const r = splitWords(input);
  expect(r).toEqual({ parts, words });
  expect(r.parts.join('')).toBe(input);
  expect(r.words).toEqual(r.words.map((_, i) => r.parts[2 * i]));
});

test('escapeRe: ukośnik przed każdym znakiem specjalnym, reszta bez zmian', () => {
  const special = 'a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o';
  expect(escapeRe(special)).toBe('a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o');
  // Łącznik zostaje bez ukośnika: „\-” jest błędem składni we wzorcu z flagą „u”.
  expect(escapeRe('Nowak-Żak 12/3 „ą”')).toBe('Nowak-Żak 12/3 „ą”');
  expect(escapeRe('')).toBe('');
});

test('escapeRe: wzorzec z wyniku trafia dokładnie w napis, także z flagą „u”', () => {
  for (const s of ['[IMIĘ I NAZWISKO]', 'a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o', 'Nowak-Żak', '$&']) {
    for (const flags of ['', 'u']) {
      const re = new RegExp(`^${escapeRe(s)}$`, flags);
      expect(re.test(s), s).toBe(true);
      expect(re.test(`${s}x`), s).toBe(false);
    }
  }
  expect(new RegExp(`^${escapeRe('a.b')}$`).test('axb')).toBe(false);
});

test.each([
  ['a,b,,c', ',', 3],
  [',,', ',', 2],
  ['a\nb\n', '\n', 2],
  // Kropka liczona dosłownie, nie jako wzorzec.
  ['a.b.c', '.', 2],
  ['abc', ',', 0],
  ['', ',', 0],
  // Trafienia rozłączne.
  ['aaa', 'aa', 1],
])('countOf: w %j znak %j występuje %i razy', (s, ch, n) => {
  expect(countOf(s, ch)).toBe(n);
});

test('windowMemo: to samo okno liczone raz, decyzja dostaje wycięte okno i położenie w nim', () => {
  const fn = vi.fn((text: string, offset: number) => text[offset - 1] === 'x');
  const memo = windowMemo(2, 2, fn);
  expect(memo('xxABxxyyAByy', 2, 'AB')).toBe(true);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(fn).toHaveBeenLastCalledWith('xxABxx', 2, 'AB');
  // Inny tekst i inne położenie, ale te same znaki w oknie.
  expect(memo('xxABxxzzzzzz', 2, 'AB')).toBe(true);
  expect(memo('zzzzxxABxxzz', 6, 'AB')).toBe(true);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(memo('yyAByy', 2, 'AB')).toBe(false);
  expect(fn).toHaveBeenCalledTimes(2);
  // Decyzja „nie” też jest zapamiętana.
  expect(memo('yyAByy', 2, 'AB')).toBe(false);
  expect(fn).toHaveBeenCalledTimes(2);
});

test('windowMemo: trafienie bliżej początku tekstu niż szerokość okna', () => {
  const fn = vi.fn(() => true);
  const memo = windowMemo(2, 2, fn);
  memo('AByy', 0, 'AB');
  expect(fn).toHaveBeenLastCalledWith('AByy', 0, 'AB');
  memo('xAByy', 1, 'AB');
  expect(fn).toHaveBeenLastCalledWith('xAByy', 1, 'AB');
  expect(fn).toHaveBeenCalledTimes(2);
});

test('windowMemo: okno o tych samych znakach z innym położeniem albo długością trafienia to inny wpis', () => {
  const at = vi.fn((_text: string, offset: number) => offset === 1);
  const byOffset = windowMemo(2, 2, at);
  expect(byOffset('AAAA', 1, 'AA')).toBe(true);
  expect(byOffset('AAAA', 2, 'AA')).toBe(false);
  expect(at.mock.calls).toEqual([
    ['AAAA', 1, 'AA'],
    ['AAAA', 2, 'AA'],
  ]);
  const len = vi.fn((_text: string, _offset: number, m: string) => m.length === 2);
  const byLength = windowMemo(2, 2, len);
  expect(byLength('xxABx', 2, 'AB')).toBe(true);
  expect(byLength('xxABx', 2, 'ABx')).toBe(false);
  expect(len.mock.calls).toEqual([
    ['xxABx', 2, 'AB'],
    ['xxABx', 2, 'ABx'],
  ]);
});

test('windowMemo: clear() zapomina okna', () => {
  const fn = vi.fn(() => true);
  const memo = windowMemo(2, 2, fn);
  memo('xxABxx', 2, 'AB');
  memo.clear();
  expect(memo('xxABxx', 2, 'AB')).toBe(true);
  expect(fn).toHaveBeenCalledTimes(2);
});

test('windowMemo: bardzo długie okno liczone za każdym razem, z tym samym wynikiem', () => {
  const fn = vi.fn((text: string) => text.startsWith('x'));
  const memo = windowMemo(3000, 0, fn);
  const text = `yx${'.'.repeat(2999)}A`;
  expect(memo(text, 3001, 'A')).toBe(true);
  expect(memo(text, 3001, 'A')).toBe(true);
  expect(fn.mock.calls).toEqual([
    [text.slice(1), 3000, 'A'],
    [text.slice(1), 3000, 'A'],
  ]);
});

test('windowMemo: pamięć nie rośnie bez końca, a wyniki po wyczyszczeniu się zgadzają', () => {
  const fn = vi.fn((text: string) => Number.parseInt(text, 10) % 2 === 0);
  const memo = windowMemo(6, 0, fn);
  const ask = (i: number): boolean => memo(`${String(i).padStart(6, '0')}A`, 6, 'A');
  const wrong: number[] = [];
  for (let i = 0; i < 10_000; i++) if (ask(i) !== (i % 2 === 0)) wrong.push(i);
  expect(wrong).toEqual([]);
  expect(fn).toHaveBeenCalledTimes(10_000);
  // Ostatnie okno dalej w pamięci, pierwsze usunięte po drodze i policzone od nowa.
  expect(ask(9999)).toBe(false);
  expect(fn).toHaveBeenCalledTimes(10_000);
  expect(ask(0)).toBe(true);
  expect(fn).toHaveBeenCalledTimes(10_001);
});

test('windowMemo: na losowych tekstach ten sam wynik co decyzja bez pamięci', () => {
  let seed = 7;
  const next = (n: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  // Decyzja czyta najwyżej 3 znaki przed trafieniem i 2 po nim, tyle co okno.
  const decide = vi.fn((text: string, offset: number, m: string): boolean => {
    const before = text.slice(Math.max(0, offset - 3), offset);
    const after = text.slice(offset + m.length, offset + m.length + 2);
    return before.split('x').length + m.length > after.split('y').length + 2;
  });
  const memo = windowMemo(3, 2, decide);
  const bad: string[] = [];
  let asked = 0;
  for (let k = 0; k < 2000; k++) {
    let text = '';
    for (let i = 0, n = 1 + next(9); i < n; i++) text += 'xyA'[next(3)];
    const offset = next(text.length);
    const m = text.slice(offset, offset + 1 + next(3));
    const want = decide(text, offset, m);
    decide.mockClear();
    if (memo(text, offset, m) !== want) bad.push(`${text}@${offset}+${m.length}`);
    asked += decide.mock.calls.length;
  }
  expect(bad).toEqual([]);
  // Część pytań trafiła w pamięć, więc porównanie nie jest puste.
  expect(asked).toBeLessThan(2000);
});

test('ocrDigits: O i o jako 0, l jako 1, długość i reszta znaków bez zmian', () => {
  expect(ocrDigits('6O2 l18 437 oO')).toBe('602 118 437 00');
  expect(ocrDigits('8O-254')).toBe('80-254');
  // „I” zostaje: „I10” to kod rozpoznania ICD-10.
  expect(ocrDigits('I10')).toBe('I10');
  expect(ocrDigits('')).toBe('');
});

test.each([
  ['6O2 l18', 2, 4],
  ['OOl', 3, 0],
  ['602-118', 0, 6],
  ['I10', 0, 2],
  ['', 0, 0],
])('ocrCounts: %j', (cluster, ocr, digits) => {
  expect(ocrCounts(cluster)).toEqual({ ocr, digits });
});

test('RE_HAS_OCR_DIGIT: litera OCR przy cyfrze albo para liter OCR obok cyfry', () => {
  for (const s of ['6O2', 'O6', 'l8', '2o', '2 OO', '2-ll', 'OO 9', 'OO-95O']) {
    // Dwa razy: wzorzec bez flagi „g” nie pamięta położenia poprzedniego trafienia.
    expect(RE_HAS_OCR_DIGIT.test(s), s).toBe(true);
    expect(RE_HAS_OCR_DIGIT.test(s), s).toBe(true);
  }
  for (const s of ['602', 'I10', '2 O', 'O 2', 'Lot 5', 'Olo', '2\nOO', '']) {
    expect(RE_HAS_OCR_DIGIT.test(s), s).toBe(false);
  }
});

const clusters = (s: string): [string, string | undefined, string][] =>
  [...s.matchAll(RE_OCR_DIGIT_CLUSTER)].map((m) => [m[0], m[1], m[2]]);

test('RE_OCR_DIGIT_CLUSTER: ciągi w zdaniu, etykieta wersalikami nie jest serią dokumentu', () => {
  expect(clusters('tel 6O2 l18 437, NIP 526O250274, SNE26OOO7, OO-95O')).toEqual([
    ['6O2 l18 437', undefined, '6O2 l18 437'],
    ['526O250274', undefined, '526O250274'],
    ['SNE26OOO7', 'SNE', '26OOO7'],
    ['OO-95O', undefined, 'OO-95O'],
  ]);
});

test('RE_OCR_DIGIT_CLUSTER: seria dowodu albo paszportu ze spacją i łącznikiem', () => {
  expect(clusters('AB 6O2')).toEqual([['AB 6O2', 'AB', '6O2']]);
  expect(clusters('ABC-6O2')).toEqual([['ABC-6O2', 'ABC', '6O2']]);
  for (const label of ['NIP', 'TEL', 'GSM', 'FAX', 'NRB', 'KOM', 'MOB']) {
    expect(clusters(`${label} 6O2`), label).toEqual([['6O2', undefined, '6O2']]);
  }
});

test('RE_OCR_DIGIT_CLUSTER: ciąg sklejony z wyrazem to nie numer, koniec wiersza dzieli ciągi', () => {
  for (const s of ['a6O2', '6O2a', 'ą6O2', '6O2ą', 'ABCD6O2']) expect(clusters(s), s).toEqual([]);
  expect(clusters('6O2\nl18')).toEqual([
    ['6O2', undefined, '6O2'],
    ['l18', undefined, 'l18'],
  ]);
});
