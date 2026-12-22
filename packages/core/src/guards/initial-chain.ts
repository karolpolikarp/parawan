// Inicjały ze spacją przed maską osoby („J. K. [IMIĘ I NAZWISKO]”): ile pierwszych liter nie należy do
// osoby (punkt wyliczenia, oznaczenie „klatka B.”, forma prawna, zwrot grzecznościowy).
import { PL_UP } from '../charset.js';
import { JSON_ESC_PUA_EOL } from '../context.js';
import { precededByPatron } from './eponyms.js';
import { isHonorificP } from './person-context.js';

// Litera albo liczba rzymska z kropką na początku wiersza (także po ucieczce „\n” z JSON-a, za punktorem
// i znacznikiem Markdowna) albo tuż za cudzysłowem, który otwiera wartość. „A.” zaczyna listę też za
// dwukropkiem („Obecni: A. J. Nowak⏎B. K. Lis”).
const RE_LINE_POINT = new RegExp(
  `(?:(?<=^|\\n|"|\\\\[${JSON_ESC_PUA_EOL}])[ \\t]{0,40}(?:[-*•–>#|]{1,6}[ \\t]{0,4}){0,2}|(?<=:)[ \\t]{1,4}(?=A\\.))([A-Z]{1,4})\\.(?=\\s|\\\\|$)`,
  'g',
);
const ROMAN = 'I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX'.split(' ');
/**
 * Pozycje liter i liczb rzymskich, które są punktami wyliczenia. Rozstrzygają inne wiersze: litera ma
 * nieprzerwany ciąg wcześniejszych wierszy od „A.”, „A.” ma dalej wiersz „B.”, a wypis ze środka listy to
 * co najmniej trzy kolejne litery pod rząd. Każdy wiersz ma najwyżej jednego następcę, więc podpis
 * „B. J. Nowak” pod zamkniętą listą „A.”, „B.”, „C.” nie jest jej punktem. Dwa sąsiednie wiersze „J. K. Nowak” i „K. Kowalska” listą nie
 * są, bo tak wyglądają dwa podpisy. Liczba rzymska potrzebuje sąsiedniej liczby.
 */
export function listPointOffsets(t: string): Set<number> {
  const items = [...t.matchAll(RE_LINE_POINT)].map((m) => ({
    at: m.index + m[0].length - m[1].length - 1,
    label: m[1],
  }));
  const points = new Set<number>();
  const labels = new Set(items.map((it) => it.label));
  const lastB = items.reduce((last, it) => (it.label === 'B' ? it.at : last), -1);
  const open = new Map<string, number>(); // litera listy → ile jej wierszy czeka na następną literę
  const code = (i: number): number =>
    items[i]?.label.length === 1 ? items[i].label.charCodeAt(0) : Number.NaN;
  items.forEach(({ at, label }, i) => {
    const roman = ROMAN.indexOf(label);
    if (roman >= 0 && (labels.has(ROMAN[roman - 1]) || labels.has(ROMAN[roman + 1])))
      points.add(at);
    if (label.length > 1) return;
    const c = code(i);
    const prev = String.fromCharCode(c - 1);
    const waiting = open.get(prev) ?? 0;
    if (label === 'A' ? lastB > at : waiting > 0) {
      if (waiting) open.set(prev, waiting - 1);
      open.set(label, (open.get(label) ?? 0) + 1);
      points.add(at);
    }
    if (code(i + 1) === c + 1 && code(i + 2) === c + 2)
      for (let k = i; k < i + 3; k++) points.add(items[k].at);
  });
  return points;
}

// Rzeczownik, po którym litera jest oznaczeniem i zwykle kończy zdanie („na klatce B. P. Rogala
// potwierdziła”), także z przymiotnikiem pośrodku („klasy ósmej A.”). Formy zamknięte do odmiany
// rzeczownika, żeby nie łapać osób („pielęgniarka oddziałowa A. M. Kowalska”).
const RE_LETTER_DESIGNATION = new RegExp(
  '(?<!\\p{L})(?:' +
    'klat(?:ka|ki|ce|kę|ką|ek)|klas(?:a|y|ie|ę|ą)?|kl\\.|grup(?:a|y|ie|ę|ą)?|gr\\.|blok(?:u|i|iem|ach|ów)?|bl\\.|' +
    'budyn(?:ek|ku|kiem|ki|ków)|bud\\.|lokal(?:u|em|e|i)?|lok\\.|sal(?:a|i|ę|ą|e|ach)?|hal(?:a|i|ę|ą|e|ach)?|' +
    'pok(?:ój|oju|ojem|oje|ojach)|pięt(?:ro|ra|rze|rem)|segmen(?:t|tu|cie|tem)|sektor(?:a|u|ze|em)?|' +
    'stref(?:a|y|ie|ę|ą)|bram(?:a|y|ie|ę|ą)|wejści(?:e|a|u|em)|skrzyd(?:ło|ła|le|łem)|pawilon(?:u|ie|em)?|' +
    'oddzia(?:ł|łu|le|łem|ły)|wydzia(?:ł|łu|le|łem|ły)|dzia(?:ł|łu|le|łem|ły)|sekcj(?:a|i|ę|ą)|' +
    'rejon(?:u|ie|em)?|obręb(?:u|ie|em)?|odcin(?:ek|ka|ku|kiem)|magazyn(?:u|ie|em)?|' +
    'częś(?:ć|ci|cią)|cz\\.|rozdzia(?:ł|łu|le|łem)|punk(?:t|tu|cie|tem|ty|tów)|p?pkt\\.?|lit(?:era|ery|erze|erę|erą|\\.)|' +
    'ad\\.?|załączni(?:k|ka|ku|kiem|ki|ków)|zał\\.|aneks(?:u|ie|em)?|wariant(?:u|em|y)?|wariancie|opcj(?:a|i|ę|ą)|' +
    'wersj(?:a|i|ę|ą)|etap(?:u|ie|em)?|kategori(?:a|i|ę|ą)|kat\\.|typ(?:u|ie|em|y|ów)?|tabel(?:a|i|ę|ą)|tab\\.|' +
    'kolumn(?:a|y|ie|ę|ą)|rubry(?:ka|ki|ce|kę|ką)|seri(?:a|i|ę|ą)|pakie(?:t|tu|cie|tem)|zada(?:nie|nia|niu|niem)|' +
    'formularz(?:a|u|em)?|druk(?:u|iem)?|wz(?:ór|oru|orze|orem)|zestaw(?:u|ie|em)?|modu(?:ł|łu|le|łem)|' +
    'prób(?:ka|ki|ce|kę|ką)|linii|działk(?:a|i|ę|ą)|poziom(?:u|ie|em)?|parking(?:u|iem)?|peron(?:u|ie|em)?|' +
    'witamin(?:a|y|ie|ę|ą)|krwi|zapaleni(?:e|a|u|em)|wzw|hbs|wirus(?:a|em|owe)?|gryp(?:a|y|ie|ę|ą)|hemofili(?:a|i|ę|ą)|' +
    'antygen(?:u|em)?|szczepion(?:ka|ki|ce|kę|ką)|czynni(?:k|ka|kiem)' +
    ')(?:[ \\t]{1,4}\\p{Ll}{2,16}(?:ej|ym|ą|a|y))?[ \\t]{1,4}$',
  'iu',
);
// Oznaczenie po numerze („klasa 3 B.”, „Polna 5 A.”, „kl. IV B.”), także gdy numer jest już w masce adresu.
// Nie po dacie, godzinie, sygnaturze ani liczbie na początku wiersza (Lp.).
const RE_NUMBER_BEFORE_LETTER =
  /(?:(?<=[^\s\d./:-][ \t]{1,4})\d{1,3}|(?<![\p{L}\d.])[IVX]{1,4}|\[ADRES\])[ \t]{1,4}$/u;
// „W. P.” (Wielmożny Pan), „P. P.” (Państwo) i „P. S.” na początku wiersza albo zdania; po wyrazie
// („świadek W. P. Nowak”) to inicjały. „Ś. P.” wszędzie.
const SPACED_ABBR = new Set(['WP', 'PP', 'PS']);
const RE_SENTENCE_START = /(?:^|[\n.!?:„"])[ \t]*$/;
const SPACED_LEGAL_FORM = new Set(['SA', 'SC', 'SJ', 'SK']);
// Nazwa firmy przed formą prawną ze spacją: wersaliki, cudzysłów albo cyfra („ORLEN S. A.”, „„Budmax” S. K.”).
// Zwykły wyraz z wielkiej litery to częściej słowo o osobie („Oskarżonego S. K. Nowaka”).
const RE_NAME_BEFORE_FORM = new RegExp(`(?:[${PL_UP}]{3,}|[”"»])[ \\t]{1,4}$`, 'u');

/**
 * Ile pierwszych liter ciągu `letters` („JK” z „J. K. [..]”) na pozycji `offset` zostaje poza maską
 * osoby; 0 znaczy, że cały ciąg to jej inicjały. `points` daje wynik listPointOffsets dla `t`.
 */
export function initialsOutsidePerson(
  t: string,
  offset: number,
  letters: string,
  points: () => Set<number>,
): number {
  const before = t.slice(Math.max(0, offset - 40), offset);
  if (/(?<!\p{L})[Ss][Pp]\.[ \t]*$/u.test(before)) return 1; // „Sp. J. K. [..]”
  if (letters[0] === 'P' && /(?<!\p{L})[Ss]zan\.[ \t]*$/u.test(before)) return 1;
  if (isHonorificP(t, offset)) return 1; // „Sz. P. J. [..]”
  const pair = letters.slice(0, 2);
  const abbr = pair === 'ŚP' || (SPACED_ABBR.has(pair) && RE_SENTENCE_START.test(before));
  if (abbr) return Math.min(2, letters.length - 1);
  if (points().has(offset)) return 1;
  // Trzy litery i więcej to zwykle skrót przed osobą („K. P. A. J. [..]”, „S. A. J. [..]”) albo inna osoba
  // z samych inicjałów („A. B. J. [..]”): do maski idzie tylko ostatnia.
  if (letters.length > 2) return letters.length - 1;
  if (SPACED_LEGAL_FORM.has(pair) && RE_NAME_BEFORE_FORM.test(before)) return 1;
  // Oznaczenia to początek alfabetu; „właściciel lokalu J. K. Nowak” to osoba.
  if (
    letters[0] <= 'H' &&
    (RE_LETTER_DESIGNATION.test(before) || RE_NUMBER_BEFORE_LETTER.test(before))
  )
    return 1;
  return precededByPatron(t, offset) ? 1 : 0; // patron częściowo jawny jak dotąd
}
