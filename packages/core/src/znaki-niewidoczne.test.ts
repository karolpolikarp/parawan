// Wartość, która na ekranie wygląda zwyczajnie, a w środku ma znak niewidoczny (miękki łącznik,
// zerowa szerokość, znacznik kierunku), literę w zapisie rozłożonym (NFD) albo nietypowy odstęp,
// jest zakrywana jak zapis zwykły. Tekst poza maskami zostaje bajt w bajt taki sam. Znaki zapisane kodami.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const red = (s: string): string => redactPII(s).redacted;

const ZERO = ['\u00AD', '\u200B', '\u200C', '\u200D', '\u200E', '\u202C', '\u2060', '\uFEFF'];
const SPACES = ['\u2000', '\u2002', '\u2003', '\u2005', '\u2009', '\u200A', '\u205F', '\u3000'];
const code = (c: string): string =>
  `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

describe.each(ZERO.map((c) => [code(c), c]))('znak niewidoczny %s w środku wartości', (_n, z) => {
  test.each([
    [`PESEL: 4405${z}1401359`, 'PESEL: [PESEL]'],
    [`PESEL 44051${z}401359.`, 'PESEL [PESEL].'],
    [`tel. 600${z}700${z}800`, 'tel. [TELEFON]'],
    [`e-mail jan.kowalski${z}@example.pl`, 'e-mail [EMAIL]'],
    [`e-mail jan${z}1980@example.pl`, 'e-mail [EMAIL]'],
    [`konto PL61 1090 1014${z}0000 0712 1981 2874`, 'konto [NR-KONTA]'],
    [`Wnioskodawca: Jan Kowal${z}ski`, 'Wnioskodawca: [IMIĘ I NAZWISKO]'],
    [`Pani Anna No${z}wak złożyła wniosek.`, 'Pani [IMIĘ I NAZWISKO] złożyła wniosek.'],
    [`VIN WVWZZZ${z}1KZ6W000001`, 'VIN [VIN]'],
  ])('%j', (input, want) => {
    expect(red(input)).toBe(want);
  });
});

test.each(SPACES.map((c) => [code(c), c]))('nietypowy odstęp %s działa jak spacja', (_n, s) => {
  expect(red(`konto PL61 1090 1014 0000 0712 1981 2874`.replaceAll(' ', s))).toBe(
    `konto${s}[NR-KONTA]`,
  );
  expect(red(`Wnioskodawca: Jan${s}Kowalski`)).toBe('Wnioskodawca: [IMIĘ I NAZWISKO]');
  expect(red(`00-950${s}Warszawa`)).toBe(red('00-950 Warszawa').replace(' ', s));
});

test.each(['\v', '\f', '\r', '\u0085', '\u2028', '\u2029'].map((c) => [code(c), c]))(
  'nietypowy koniec wiersza %s działa jak „\\n”',
  (_n, eol) => {
    expect(red(`Wnioskodawca: Jan${eol}Kowalski${eol}Koniec`)).toBe(
      `Wnioskodawca: [IMIĘ I NAZWISKO]${eol}Koniec`,
    );
  },
);

test('litery w zapisie rozłożonym (NFD) działają jak złożone', () => {
  const nfd = 'Pani Elżbieta Wiśniewska, zam. ul. Żółta 5, 00-950 Łódź, złożyła zażalenie.';
  const out = red(nfd.normalize('NFD'));
  expect(out).toBe(
    red(nfd)
      .normalize('NFD')
      .replace(/\[[^\]]*\]/g, (m) => m.normalize('NFC')),
  );
  expect(out).toContain('Pani [IMIĘ I NAZWISKO], zam. [ADRES]');
});

test('łącznik nierozdzielający U+2011 i łącznik U+2010 działają jak „-”', () => {
  for (const h of ['\u2010', '\u2011']) {
    expect(red(`ul. Lipowa 5, 00${h}950 Warszawa`)).toBe(red('ul. Lipowa 5, 00-950 Warszawa'));
    expect(red(`NIP 526${h}025${h}02${h}74`)).toBe('NIP [NIP]');
    expect(red(`biało${h}czerwony`)).toBe(`biało${h}czerwony`);
  }
});

test('miękki łącznik na końcu wiersza łączy części nazwiska', () => {
  expect(red('Pan Jan Kowal\u00AD\nski złożył')).toBe('Pan [IMIĘ I NAZWISKO] złożył');
  expect(red('Pan Jan Kowal\u00AD\r\nski złożył')).toBe('Pan [IMIĘ I NAZWISKO] złożył');
});

// Znak niewidoczny bywa też jedyną granicą między etykietą a wartością albo między dwiema
// wartościami. Samo usunięcie sklejałoby je i odsłaniało to, co było zakryte.
test.each([
  ['PESEL\u200B44051401359', 'PESEL\u200B[PESEL]'],
  ['NIP\u200B5260250274', 'NIP\u200B[NIP]'],
  ['44051401359\u200B600700800', '[PESEL]\u200B[TELEFON]'],
  ['44051401359\u200B00-950 Warszawa', '[PESEL]\u200B[KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ['44051401359,\u200B600700800', '[PESEL],\u200B[TELEFON]'],
  ['44051401359\u200BJan Nowak', '[PESEL]\u200B[IMIĘ I NAZWISKO]'],
  ['PESEL\u200B44051401359,jan@example.pl', 'PESEL\u200B[PESEL],[EMAIL]'],
  ['za\u200B44051401359', 'za\u200B[PESEL]'],
  ['Wniosek Kowalskiego\u200Boddalono.', 'Wniosek [IMIĘ I NAZWISKO]\u200Boddalono.'],
  ['IPv6:\u200B2001:db8::8a2e:370:7334', 'IPv6:\u200B[IP]'],
  ['MAC 00:\u200B1A:2B:3C:4D:5E', 'MAC [MAC]'],
  ['Jan\u200BKowalski złożył', '[IMIĘ I NAZWISKO] złożył'],
  ['tel. \u202A600 700 800\u202C, wew. 5', 'tel. \u202A[TELEFON]\u202C, wew. 5'],
  ['Wnioskodawca: Jan Nowak\u200B, Kraków', 'Wnioskodawca: [IMIĘ I NAZWISKO]\u200B, Kraków'],
  ['\uFEFF\u200Bx@y.pl\u200B', '\uFEFF\u200B[EMAIL]\u200B'],
])('znak niewidoczny na granicy wartości: %j', (input, want) => {
  expect(red(input)).toBe(want);
});

test.each([
  'Prze\u00ADtwa\u00ADrza\u00ADnie da\u00ADnych oso\u00ADbo\u00ADwych według art.\u20096 ust.\u20091.',
  'Kwota 1\u2009234\u2009567,89\u00A0zł, lata 2010\u20132015, §\u200912, tabela\u20033.',
  'Zespół 👩\u200D💻 i 👨\u200D👩\u200D👧 pracuje\u200B zdalnie.',
  'cafe\u0301 i Zu\u0308rich, x\u0302 = 5',
  '\u200B\u00AD\u2060',
])('bez danych osobowych wraca bajt w bajt: %j', (input) => {
  expect(redactPII(input)).toEqual({ redacted: input, found: [] });
});

test('własne maski, pseudonimy i wybrane typy działają na tekście ze znakami niewidocznymi', () => {
  const t = 'Pan Jan No\u00ADwak, tel. 600\u200B700\u200B800, dalszy\u00AD ciąg';
  expect(redactPII(t, { masks: { TELEFON: '<tel>' }, pseudonyms: true }).redacted).toBe(
    'Pan [OSOBA-A], tel. <tel>, dalszy\u00AD ciąg',
  );
  expect(redactPII(t, { types: [] })).toEqual({ redacted: t, found: [] });
});

// Każde pismo robocze z miękkim łącznikiem w środku dłuższych wyrazów i numerów: wynik po zdjęciu
// tych znaków jest taki sam jak z czystego pisma.
test(
  'pisma robocze z wstawionym U+00AD dają te same maski co czyste',
  () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../../test-data');
    const dir = join(root, 'seria-3/robocza/txt');
    expect(existsSync(dir)).toBe(true);
    const bad: string[] = [];
    for (const f of readdirSync(dir)) {
      const text = readFileSync(join(dir, f), 'utf8');
      const dirty = text.replace(
        /(?<=[a-ząćęłńóśźż]{2})(?=[a-ząćęłńóśźż]{2})|(?<=\d{2})(?=\d{2})/g,
        '\u00AD',
      );
      if (red(dirty).replaceAll('\u00AD', '') !== red(text)) bad.push(f);
    }
    expect(bad).toEqual([]);
  },
  LIMIT_TESTU_CZASU,
);

test(
  'czas rośnie liniowo z długością tekstu pełnego znaków niewidocznych',
  () => {
    const gen = (n: number): string => 'Ko\u200Bwal\u00ADska\u2009i\u200B12\u200B34, '.repeat(n);
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    const [t1, t4] = bestTimes(time, gen(500), gen(2000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);
