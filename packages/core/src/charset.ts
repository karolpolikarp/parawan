// Klasy liter (polskie, obce w nazwiskach, granice wyrazu) i wspólne fragmenty wzorców
// wyrazów, z których budowane są regexy przebiegów.
import { JSON_ESC_PUA } from './context.js';
import { MASK } from './types.js';
import { escapeRe } from './util.js';

export const PL_UP = 'A-ZĄĆĘŁŃÓŚŹŻ';
export const PL_LO = 'a-ząćęłńóśźż';
// Litery obcych nazwisk („Schröder”, „Dvořák”, „Mureșan”, „Thị”) wchodzą tylko w człony osoby
// i granice reguł osobowych; miasta, adresy i kotwice zostają przy polskim alfabecie. Obcy wyraz sam
// osobą się nie staje, potrzebne jest imię ze słownika, „Pan/Pani” albo inna kotwica.
// Wietnamskie U+1EA0–U+1EF9 idą na przemian: parzyste wielkie, nieparzyste małe.
const viLetters = (lower: number): string =>
  Array.from({ length: 45 }, (_, i) => String.fromCharCode(0x1ea0 + 2 * i + lower)).join('');
export const NM_UP = `${PL_UP}ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÔÕÖØÙÚÛÜÝÞĀĂĈĊČĎĐĒĔĖĚĜĞĠĢĤĦĨĪĬĮİĴĶĹĻĽĿŅŇŌŎŐŒŔŖŘŜŞŠŢŤŦŨŪŬŮŰŲŴŶŸŽȘȚƠƯƏ${viLetters(0)}`;
/** Małe litery obce (bez polskich): ogon nazwiska za polskim rdzeniem („Koval|čuk”). */
export const NM_LO_EXTRA = `ßàáâãäåæçèéêëìíîïðñòôõöøùúûüýþÿāăĉċčďđēĕėěĝğġģĥħĩīĭįıĵķĺļľŀņňōŏőœŕŗřŝşšţťŧũūŭůűųŵŷžșțơưə${viLetters(1)}`;
export const NM_LO = `${PL_LO}${NM_LO_EXTRA}`;
// Granica wyrazu w regułach osobowych: łacina z całą łaciną rozszerzoną (bez „×” i „÷”), żeby maska
// nie kończyła się w środku wyrazu. Zawiera wszystkie litery NM_UP i NM_LO („ə” U+0259 leży poza
// zakresami). Celowo bez znaków łączących U+0300–U+036F: granica na nich odsłaniałaby nazwisko w NFD.
export const NM_BOUND = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F\\u0259\\u1E00-\\u1EFF';

// Ucieczka „\n/\r/\t” w JSON-ie po passProtectJsonEscapes (backslash i znak PUA) liczy się jak biały
// znak, inaczej „Uniwersytet Adama\nMickiewicza” traciłby kontekst złożenia i stawał się osobą.
export const ESC_WS = `\\\\[${JSON_ESC_PUA}]`;

/** Wyraz z wielkiej litery i odstęp tuż przed pozycją (drugi człon złożenia). */
export const PRECEDED_BY_CAP = new RegExp(`[${PL_UP}][${PL_LO}]+(?:\\s|${ESC_WS})+$`);

export const CAP_WORD = `[${NM_UP}][${NM_LO}]+(?:-[${NM_UP}][${NM_LO}]+)?`;
// Wyraz małymi literami (czaty, e-maile, formularze bez wielkich liter); precyzję daje dopiero
// walidacja pary imię i nazwisko w przebiegu, sam wzorzec jest szeroki.
export const LO_WORD = `[${PL_LO}]+(?:-[${PL_LO}]+)?`;

// Miejscowości mają wielokrotne łączniki („Kędzierzyn-Koźle”), stąd „*”.
export const CAP_CITY = `[${PL_UP}][${PL_LO}]+(?:-[${PL_UP}][${PL_LO}]+)*`;
// Od jednego do trzech wyrazów nazwy miejscowości.
export const CITY_RUN = `(?:${CAP_CITY}[ \\t]+){0,2}${CAP_CITY}`;
// Lewa granica wzorców zaczynających się od CAP_CITY. Bez niej każdy człon łańcucha „Abc-Abc-…”
// skanuje go do końca (czas kwadratowy). Łącznik przed nazwą w wypunktowaniu („-Gliwice”) nie blokuje.
export const CITY_START = `(?<![${PL_UP}${PL_LO}]|[${PL_UP}${PL_LO}]-)`;
// Opcjonalny punkt listy przed wpisem („1. ”, „3) ”, „- ”).
export const LIST_BULLET = '(?:(?:\\d{1,4}[.)]|[-*•–])[ \\t]*)?';
export const MONTHS_GEN =
  'stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia';
// Miesiące po angielsku (pełne nazwy i skróty) do dat z pism dwujęzycznych.
export const MONTHS_EN =
  'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec';
// Data słowna po angielsku: „July 14, 1991”, „Mar. 5 1987”, „22 November 1984”, „3rd of May 2001”.
// Sam kształt niczego nie maskuje: przebiegi używają go tylko za kotwicą (etykieta, „born”).
export const DATE_EN_SRC = String.raw`(?:${MONTHS_EN})\.?[ \t]+\d{1,2}(?:st|nd|rd|th)?,?[ \t]+\d{4}|\d{1,2}(?:st|nd|rd|th)?[ \t]+(?:of[ \t]+)?(?:${MONTHS_EN})\.?,?[ \t]+\d{4}`;
// Rzadsze zapisy daty: półpauza („17–11–1982”), odstępy przy znakach („12. 03. 1980”), miesiąc rzymski
// („5.XI.1980”) i zapis od roku („1982.11.17”, „1982/11/17”). Dzień i miesiąc muszą być poprawne, rok
// z lat 1900–2099, a separator w całej dacie ten sam. Za datą nie może iść dalszy ciąg numeru
// („1982.11.17.3”). Tak jak wyżej: sam kształt niczego nie maskuje, potrzebna kotwica.
const DAY_SRC = '(?:0?[1-9]|[12][0-9]|3[01])';
const MONTH_NUM_SRC = '(?:0?[1-9]|1[0-2])';
const MONTH_ROMAN_SRC = '(?:I{1,3}|IV|VI{0,3}|IX|XI{0,2})';
const YEAR_SRC = '(?:19|20)[0-9]{2}';
const DATE_SEPS = [String.raw`\.`, '[-–—−]', '/'];
const DATE_ROMAN_SEP = String.raw`(?:[ \t]{0,2}[.\-–—−/][ \t]{0,2}|[ \t]{1,2})`;
// Od roku z odstępami („1982 11 17”, „1982 - 11 - 17”): tak wygląda też wiersz statystyki, więc miesiąc
// i dzień są dwucyfrowe, a za datą nie stoi kolejna liczba ani liczony rzeczownik.
export const DATE_YEAR_SPACED_SRC = `(?:${['[ \\t]{1,2}', '[ \\t]{1,2}[-–—−][ \\t]{1,2}']
  .map((sep) => `${YEAR_SRC}${sep}(?:0[1-9]|1[0-2])${sep}(?:0[1-9]|[12][0-9]|3[01])`)
  .join(
    '|',
  )})(?![ \\t]{1,3}(?:[-–—−][ \\t]{1,3})?(?:[0-9]|os[oó]b|dzieci|uczni|uczenn|mieszka|kobiet|mężczyzn|%))`;
export const DATE_RARE_SRC = `(?<![0-9][.\\-–—−/]?)(?:${[
  ...DATE_SEPS.map((c) => {
    const sep = String.raw`[ \t]{0,2}${c}[ \t]{0,2}`;
    return `${DAY_SRC}${sep}${MONTH_NUM_SRC}${sep}${YEAR_SRC}`;
  }),
  // rok dwucyfrowy tylko w zwartym zapisie, bo „12. 3. 80” to też numeracja
  `${DAY_SRC}[–—−]${MONTH_NUM_SRC}[–—−][0-9]{2}`,
  `${DAY_SRC}${DATE_ROMAN_SEP}${MONTH_ROMAN_SRC}${DATE_ROMAN_SEP}${YEAR_SRC}`,
  // kropka po dniu przed miesiącem słownym („12. marca 1980”)
  String.raw`${DAY_SRC}\.[ \t]{0,2}(?:${MONTHS_GEN})[ \t]{1,2}${YEAR_SRC}`,
  DATE_YEAR_SPACED_SRC,
  ...[...DATE_SEPS, String.raw`\.[ \t]{1,2}`].map(
    (sep) => `${YEAR_SRC}${sep}(?:${MONTH_NUM_SRC}|${MONTH_ROMAN_SRC})${sep}${DAY_SRC}`,
  ),
].join('|')})(?![0-9]|[.\\-–—−/][0-9])`;
// Wzorce masek, na których kotwiczą przebiegi. Przebiegi wstawiają zawsze maski domyślne (własne
// z options.masks podstawia redactPII dopiero na końcu), więc wzorce są stałe.
// Maska osoby: etykieta pseudonimu albo maska IMIE.
export const PERSON_MASK_SRC = `\\[OSOBA-[A-Z]+\\]|${escapeRe(MASK.IMIE)}`;
export const ADR_MASK_SRC = escapeRe(MASK.ADRES);
export const KOD_MASK_SRC = escapeRe(MASK['KOD-POCZTOWY']);
export const DUR_MASK_SRC = escapeRe(MASK['DATA-UR']);
export const REJ_MASK_SRC = escapeRe(MASK['NR-REJESTRACYJNY']);

/**
 * Tani warunek wstępny (flaga u) przed wzorcem, którego trafienie zaczyna się wielką literą: poniżej
 * U+00C0 wielkie litery (\p{Lu}) to tylko A–Z, więc znak spoza tej klasy dwóch przedziałów trafienia
 * nie zaczyna. V8 sprawdza \p{Lu} i \p{L} na każdej pozycji tekstu kilka razy wolniej niż taką klasę.
 */
export const UPPER_AHEAD = String.raw`(?=[A-ZÀ-\u{10FFFF}])`;
/** To samo dla wzorca, którego trafienie zaczyna się literą (\p{L}): poniżej U+00AA litery to tylko A–Z i a–z. */
export const LETTER_AHEAD = String.raw`(?=[A-Za-zª-\u{10FFFF}])`;
/** To samo dla małej litery (\p{Ll}): poniżej U+00AA małe litery to tylko a–z. */
export const LOWER_AHEAD = String.raw`(?=[a-zª-\u{10FFFF}])`;
export const RE_CHAR_LL = /\p{Ll}/u;
export const RE_CHAR_LU = /\p{Lu}/u;
export const RE_CHAR_L = /\p{L}/u;
