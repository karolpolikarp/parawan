// Normalizacja wejścia przed przebiegami i przywracanie oryginalnych znaków w wyniku.
//
// Wzorce przebiegów znają odstęp jako spację albo tabulator, koniec wiersza jako „\n”, łącznik jako „-”
// i litery w zapisie złożonym. Word, PDF, strona WWW i plik z Windows albo macOS wstawiają w te same
// miejsca inne znaki, często niewidoczne na ekranie, więc wartość wyglądająca zwyczajnie zostawałaby
// jawna. Tak samo litera zapisana kodem JSON („G\u017ceg\u017c\u00f3\u0142ka”). Redakcja biegnie na
// tekście znormalizowanym, a poza maskami wracają znaki z oryginału.

import { isFirstNameLike } from '../dict/names.js';
import { isConfirmedSurname, surnameBase } from '../surnames.js';
import { hyphenateNumbers } from './dash-numbers.js';

/** Odstępy inne niż spacja i tabulator: twarda i wąska spacja z Worda, spacje typograficzne z PDF. */
const SPACE = '\\u00A0\\u1680\\u2000-\\u200A\\u202F\\u205F\\u3000';
/** Końce wiersza inne niż „\n”: „\r” (też z CRLF), ręczny podział wiersza z Worda, podział strony. */
const EOL = '\\r\\v\\f\\u0085\\u2028\\u2029';
/**
 * Łącznik U+2010 i łącznik nierozdzielający U+2011. Półpauza nie, bo oznacza też zakres; w samych
 * numerach zamienia ją hyphenateNumbers (dash-numbers.ts).
 */
const HYPHEN = '\\u2010\\u2011';
/** Znaki bez szerokości: miękki łącznik, zerowa szerokość, znaczniki kierunku pisma, BOM. */
const ZERO =
  '\\u00AD\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u206F\\uFEFF';
/** Jedyny znak niewidoczny, który według Unicode dzieli wyrazy (możliwe miejsce złamania wiersza). */
const WORD_BREAK = '\u200B';
/** Znaki łączące zapisu rozłożonego (NFD): „z” i U+0307 zamiast „ż”. */
const MARK = '\\u0300-\\u036F';

const RE_ODD = new RegExp(`[${SPACE}${EOL}${HYPHEN}${ZERO}${MARK}]`);
const RE_SPACE = new RegExp(`[${SPACE}]`);
const RE_EOL = new RegExp(`[${EOL}]`);
const RE_HYPHEN = new RegExp(`[${HYPHEN}]`);
const RE_ZERO = new RegExp(`[${ZERO}]`);
const RE_ZERO_ALL = new RegExp(`[${ZERO}]+`, 'g');
const RE_MARK = new RegExp(`[${MARK}]`);

/** Kod litery łacińskiej spoza ASCII w łańcuchu JSON („\u0142”), tak jak zapisuje ją np. Python. */
const LETTER_CODE = 'u(?:00[c-fC-F]|01[0-9a-fA-F]|02[0-4]|1[eE][0-9a-fA-F])[0-9a-fA-F]';
const RE_LETTER_ESCAPE = new RegExp(`\\\\${LETTER_CODE}`);
const RE_LETTER_CODE_AT = new RegExp(LETTER_CODE, 'y');

/** Ile znaków sąsiedztwa czyta decyzja o znaku niewidocznym; stałe okno trzyma czas liniowy. */
const WINDOW = 64;

const RE_LETTERS_END = /\p{L}+$/u;
const RE_LETTERS_START = /^\p{L}+/u;
const RE_CAPITALIZED = /^\p{Lu}(?:\p{Ll}|\p{M})/u;
const RE_EMAIL_LOCAL_REST = /^[\w.%+-]*@/;
const RE_VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

/**
 * Czy znak niewidoczny między `before` a `after` rozdziela dwie wartości (wtedy liczy się jak spacja),
 * czy stoi w środku jednej (wtedy znika). Sklejenie „PESEL” z numerem, dwóch numerów albo imienia
 * z nazwiskiem odsłoniłoby dane, które bez sklejenia są zakryte. Oba napisy bez znaków niewidocznych;
 * `wordBreak` mówi, że wśród pominiętych jest U+200B.
 */
function separates(before: string, after: string, wordBreak: boolean): boolean {
  const left = before.at(-1) ?? '';
  const digitRight = /^\d/.test(after);
  if (/\d/.test(left)) {
    if (digitRight) {
      // Dwa pełne numery obok siebie albo numer i kod pocztowy; 26 cyfr to konto podzielone na części.
      const l = /\d+$/.exec(before)?.[0].length ?? 0;
      const r = /^\d+/.exec(after)?.[0].length ?? 0;
      return l >= 9 && l + r !== 26 && (r >= 9 || /^\d{2}-\d{3}(?!\d)/.test(after));
    }
    if (RE_EMAIL_LOCAL_REST.test(after)) return false;
    return (RE_LETTERS_START.exec(after)?.[0].length ?? 0) >= 3 && !insideVin(before, after);
  }
  // „44051401359,|600700800”, ale nie grosze „12,|50”.
  if (left === ',' || left === ';') return !/^\d{1,2}(?!\d)/.test(after);
  // „IPv6:|2001:db8::1”, ale nie człony adresu IPv6 i MAC („2001:|db8”, „00:|1A”).
  if (left === ':') return /[^\W\da-f_]\w*:$/i.test(before) && /^\w/.test(after);
  // „ul.|Lipowa”, „tel.|600”, ale nie „jan.|Kowalski@…”.
  const word = left === '.' ? before.slice(0, -1) : before;
  const letters = RE_LETTERS_END.exec(word)?.[0].length ?? 0;
  if (letters === 0 || RE_EMAIL_LOCAL_REST.test(after)) return false;
  if (RE_CAPITALIZED.test(after)) return true;
  // „tel.|600…”, ale nie znak sprawy „OR.|2151.23.2026”.
  if (left === '.') return digitRight && /\p{Ll}$/u.test(word);
  if (digitRight) {
    // „nr|44051401359”, ale nie „PL|61…” z kontem ani seria dokumentu „AB|1234567”.
    const digits = /^\d+/.exec(after)?.[0].length ?? 0;
    return (letters >= 3 || (digits >= 9 && digits <= 11)) && !insideVin(before, after);
  }
  const rest = RE_LETTERS_START.exec(after)?.[0];
  if (!rest) return false;
  // „Jan|KOWALSKI”
  if (/\p{Ll}$/u.test(before) && /^\p{Lu}/u.test(after)) return true;
  // „Kowalskiego|oddalono”: osobą jest wyraz przed znakiem, a nie wyraz złączony („Kowal|skiego”).
  if (!wordBreak || rest.length < 4) return false;
  const head = before.slice(-letters);
  if (!/^\p{Lu}/u.test(head) || !(surnameBase(head) || isFirstNameLike(head))) return false;
  return !isConfirmedSurname(head + rest) && !isFirstNameLike(head + rest);
}

/** Czy złączony wyraz ma kształt numeru VIN („WVWZZZ|1KZ6W000001”). */
function insideVin(before: string, after: string): boolean {
  const l = /[A-Z0-9]*$/.exec(before)?.[0] ?? '';
  const r = /^[A-Z0-9]*/.exec(after)?.[0] ?? '';
  return RE_VIN.test(l + r);
}

/**
 * Tekst znormalizowany z mapą do oryginału: znak norm[i] to input[start[i]..end[i]). Między end[i-1]
 * a start[i] stoją pominięte znaki niewidoczne.
 */
export interface NormalizedInput {
  input: string;
  norm: string;
  start: number[];
  end: number[];
}

/** Tekst dla przebiegów albo null, gdy wejście nie ma żadnego znaku do zamiany. */
export function normalizeInput(input: string): NormalizedInput | null {
  if (!RE_ODD.test(input) && !RE_LETTER_ESCAPE.test(input)) {
    const norm = hyphenateNumbers(input);
    if (norm === input) return null;
    return {
      input,
      norm,
      start: Array.from({ length: norm.length }, (_, i) => i),
      end: Array.from({ length: norm.length }, (_, i) => i + 1),
    };
  }
  const start: number[] = [];
  const end: number[] = [];
  let norm = '';
  const push = (c: string, from: number, to: number): void => {
    norm += c;
    start.push(from);
    end.push(to);
  };
  let k = 0;
  while (k < input.length) {
    const c = input[k];
    if (c === '\\') {
      let to = k + 1;
      while (input[to] === '\\') to++;
      const run = to - k;
      RE_LETTER_CODE_AT.lastIndex = to;
      const letter = RE_LETTER_CODE_AT.test(input)
        ? String.fromCharCode(Number.parseInt(input.slice(to + 1, to + 5), 16))
        : '';
      // JSON w łańcuchu JSON podwaja backslash kodu (2, 4, 8). Przy nieparzystej liczbie do kodu
      // należy tylko ostatni, a wcześniejsze to zapisane backslashe.
      const own = run % 2 ? 1 : run === 2 || run === 4 || run === 8 ? run : 0;
      const coded = own > 0 && /\p{L}/u.test(letter);
      const plainEnd = coded ? to - own : to;
      for (; k < plainEnd; k++) push('\\', k, k + 1);
      if (coded) {
        push(letter, k, to + 5);
        k = to + 5;
      }
      continue;
    }
    // Litera ze znakami łączącymi: zapis złożony, jeśli istnieje.
    if (k + 1 < input.length && RE_MARK.test(input[k + 1]) && !RE_ODD.test(c)) {
      let to = k + 2;
      while (to < input.length && RE_MARK.test(input[to])) to++;
      const composed = input.slice(k, to).normalize('NFC');
      if (composed.length < to - k) {
        push(composed[0], k, to);
        for (let i = 1; i < composed.length; i++) push(composed[i], to, to);
        k = to;
        continue;
      }
    }
    if (c === '\r' && input[k + 1] === '\n') {
      push('\n', k, k + 2);
      k += 2;
      continue;
    }
    if (!RE_ZERO.test(c)) {
      const plain = RE_SPACE.test(c) ? ' ' : RE_EOL.test(c) ? '\n' : RE_HYPHEN.test(c) ? '-' : c;
      push(plain, k, k + 1);
      k++;
      continue;
    }
    let to = k + 1;
    while (to < input.length && RE_ZERO.test(input[to])) to++;
    const before = norm.slice(-WINDOW);
    const after = input.slice(to, to + 2 * WINDOW).replace(RE_ZERO_ALL, '');
    // Miękki łącznik na końcu wiersza to zwykłe przeniesienie wyrazu („Kowal-⏎ski”).
    if (input[to - 1] === '\u00AD' && /\p{L}$/u.test(before) && /^\r?\n\p{Ll}/u.test(after)) {
      push('-', k, to);
    } else if (separates(before, after, input.slice(k, to).includes(WORD_BREAK))) {
      push(' ', k, to);
    }
    k = to;
  }
  // Same znaki niewidoczne: nie ma czego redagować, tekst wraca bez zmian.
  return norm ? { input, norm: hyphenateNumbers(norm), start, end } : null;
}

/**
 * Wynik redakcji tekstu znormalizowanego z oryginalnymi znakami poza maskami. Wynik to tekst z odcinkami
 * zastąpionymi maskami: wspólne odcinki wracają z oryginału razem ze znakami niewidocznymi na ich
 * brzegach, maski i znaki dodane przez przebiegi (cudzysłów wokół maski w JSON) zostają. Gdy dopasowanie
 * się zgubi, reszta zostaje w zapisie znormalizowanym.
 */
export function restoreInput(out: string, { input, norm, start, end }: NormalizedInput): string {
  let i = 0;
  let j = 0;
  let res = '';
  let done = 0; // dokąd oryginał jest już przepisany albo zakryty
  const from = (a: number): number => Math.max(done, a > 0 ? end[a - 1] : 0);
  const to = (b: number): number => (b < norm.length ? start[b] : input.length);
  while (j < out.length) {
    if (i < norm.length && out[j] === norm[i]) {
      // Najdłuższy wspólny odcinek od tego miejsca.
      let k = 0;
      while (j + k < out.length && i + k < norm.length && out[j + k] === norm[i + k]) k++;
      const masksAround = out[j - 1] === ']' && out[j + k] === '[';
      if (masksAround && !out.slice(j, j + k).trim()) {
        // Sam odstęp między maskami mógł zostać dopasowany w środku zakrytej wartości, więc bez
        // znaków niewidocznych z jego brzegów.
        res += input.slice(start[i], end[i + k - 1]);
        done = end[i + k - 1];
      } else {
        const b = to(i + k);
        res += input.slice(from(i), b);
        done = Math.max(done, b);
      }
      i += k;
      j += k;
      continue;
    }
    const close = out[j] === '[' ? out.indexOf(']', j) : -1;
    if (close < 0) {
      // znak dodany przez przebieg, a nie maska
      res += out[j];
      j++;
      continue;
    }
    // Znaki niewidoczne tuż przed maską, gdy nie poprzedza jej wspólny odcinek (początek tekstu).
    if (i === 0) {
      res += input.slice(done, to(0));
      done = to(0);
    }
    res += out.slice(j, close + 1);
    j = close + 1;
    if (j >= out.length) {
      // Maska kończy tekst: za nią zostają tylko znaki niewidoczne z końca oryginału.
      res += input.slice(end[norm.length - 1]);
      break;
    }
    // Następny odcinek wyniku (do kolejnej maski) musi wystąpić w tekście dalej.
    let stop = out.indexOf('[', j);
    if (stop < 0) stop = out.length;
    const chunk = out.slice(j, Math.min(stop, j + 40));
    if (!chunk) continue;
    // Znaki dopisane tuż za maską (cudzysłów JSON) nie występują w tekście: przepisz je i szukaj reszty.
    let s = 0;
    let at = norm.indexOf(chunk, i);
    while (at < 0 && s < 2 && s + 1 < chunk.length) {
      s++;
      at = norm.indexOf(chunk.slice(s), i);
    }
    if (at < 0) return res + out.slice(j);
    res += out.slice(j, j + s);
    j += s;
    i = at;
  }
  return res;
}
