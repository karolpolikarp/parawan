// Drobne narzędzia tekstowe wspólne dla przebiegów: podział na wyrazy, ucieczka regexu, liczenie znaku.

/** Wyrazy (parzyste indeksy `parts`) i zachowane odstępy między nimi; `words` to same wyrazy. */
export function splitWords(s: string): { parts: string[]; words: string[] } {
  const parts = s.split(/([ \t]+)/);
  return { parts, words: parts.filter((_, i) => i % 2 === 0) };
}
export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const countOf = (s: string, ch: string): number => s.split(ch).length - 1;

/**
 * Decyzja o trafieniu, która czyta tekst tylko w oknie [offset - before, offset + m.length + after]
 * (lewy brzeg przez Math.max(0, …)), liczona raz na okno. Długa linia z tysiącami takich samych
 * trafień („IP 10.1.2.3. ” w kółko) nie przelicza wtedy tych samych strażników. Kluczem jest całe
 * okno z położeniem trafienia, więc wynik jest ten sam co bez pamięci. clear() po przebiegu zwalnia
 * fragmenty tekstu.
 */
export function windowMemo(
  before: number,
  after: number,
  fn: (text: string, offset: number, m: string) => boolean,
): { (text: string, offset: number, m: string): boolean; clear(): void } {
  const memo = new Map<string, boolean>();
  const run = (text: string, offset: number, m: string): boolean => {
    const a = Math.max(0, offset - before);
    const s = text.slice(a, offset + m.length + after);
    // długi klucz (trafienie z tysiącami spacji) kosztuje więcej niż sama decyzja
    if (s.length > 2048) return fn(s, offset - a, m);
    const key = `${offset - a},${m.length},${s}`;
    let r = memo.get(key);
    if (r === undefined) {
      if (memo.size >= 4096) memo.clear();
      r = fn(s, offset - a, m);
      memo.set(key, r);
    }
    return r;
  };
  return Object.assign(run, { clear: () => memo.clear() });
}

// Cień OCR ciągów numeru: człony z cyfrą, w których O/o stoi zamiast „0”, a l zamiast „1” („6O2 l18 437”,
// „8O-254”), rozdzielone spacją albo łącznikiem. Człon jako (litery* cyfra)+ litery*, żeby podział
// między gwiazdkami był jednoznaczny; człon z samych liter OCR („OOOO” w rachunku, „OO-95O”) tylko
// krótki, a cały ciąg i tak musi mieć cyfrę. Seria dowodu albo paszportu może stać przed ciągiem
// („SNE26OOO7”), ale nie etykieta wersalikami („NIP 526O250274”, „TEL 6O2…”) ani same „O” („OO-95O”).
// „I” zostaje poza mapą: „I10” to kod rozpoznania ICD-10.
const OCR_DIGIT_TOKEN = String.raw`(?:(?:[Ool]*\d)+[Ool]*|[Ool]{2,4})`;
const OCR_NOT_SERIES = `(?!(?:NIP|TEL|GSM|FAX|NRB|KOM|MOB|O+)(?![A-Z]))`;
export const RE_OCR_DIGIT_CLUSTER = new RegExp(
  String.raw`(?<![\p{L}\d])(?:${OCR_NOT_SERIES}([A-Z]{2,3})[ \t-]?)?(${OCR_DIGIT_TOKEN}(?:[ \t-]${OCR_DIGIT_TOKEN})*)(?![\p{L}\d])`,
  'gu',
);
export const RE_HAS_OCR_DIGIT = /\d[Ool]|[Ool]\d|\d[ \t-][Ool]{2}|[Ool]{2}[ \t-]\d/;
/** Ten sam ciąg z cyframi w miejscu liter OCR (długość bez zmian). */
export const ocrDigits = (s: string): string => s.replace(/[Oo]/g, '0').replace(/l/g, '1');
/** Liczba liter OCR i cyfr w ciągu. */
export function ocrCounts(cluster: string): { ocr: number; digits: number } {
  return { ocr: cluster.match(/[Ool]/g)?.length ?? 0, digits: cluster.replace(/\D/g, '').length };
}
