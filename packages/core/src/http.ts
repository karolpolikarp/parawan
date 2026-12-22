/** Wspólne części klientów NER i LLM: wywołania HTTP i praca na znacznikach w tekście. */

import { MASK, PERSON_MASK } from './types.js';
import { escapeRe } from './util.js';

/** Wartość dodatnia albo domyślna; zero i liczba ujemna znaczą to samo co brak wartości. */
export function positiveOr(value: number | undefined, fallback: number): number {
  return value && value > 0 ? value : fallback;
}

// Dłuższe opóźnienie setTimeout zamienia na 1 ms.
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * `fetch` z twardym limitem czasu. Limit obejmuje też `read`, bo odczyt ciała odpowiedzi
 * od wolnej usługi może trwać dłużej niż same nagłówki.
 */
export async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  read: (res: Response) => T | Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, MAX_TIMER_MS));
  try {
    return await read(await fetch(url, { ...init, signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/** Ciało JSON odpowiedzi 2xx; inny status to porażka dla breakera. */
export function okJson(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Lista idzie wprost z `MASK`, więc nowy typ PII nie wymaga pamiętania o tym miejscu. */
export const KNOWN_MASKS = [...new Set(Object.values(MASK))];

const MAX_MASK_LEN = Math.max(...KNOWN_MASKS.map((m) => m.length));

/**
 * Początek tekstu dla usługi: najwyżej `maxChars` znaków. Granica cofa się przed znacznik [..]
 * albo parę zastępczą UTF-16, które by rozcięła, więc wynik bywa pusty.
 */
export function textHead(text: string, maxChars: number): string {
  const end = Math.floor(maxChars);
  if (end >= text.length) return text;
  const head = text.slice(0, end);
  const open = head.lastIndexOf('[');
  if (open !== -1) {
    const placeholder = /^\[[^[\]]*\]/.exec(text.slice(open, open + MAX_MASK_LEN));
    if (placeholder && open + placeholder[0].length > end) return text.slice(0, open);
  }
  return /[\uD800-\uDBFF]$/.test(head) && /^[\uDC00-\uDFFF]/.test(text.slice(end, end + 1))
    ? head.slice(0, -1)
    : head;
}

// Wystąpienie kandydata, które zaczyna się albo kończy w środku znacznika, rozbiłoby go („AB”
// w [OSOBA-AB]). Wystąpienie obejmujące cały znacznik („Jan [IMIĘ I NAZWISKO]”) jest zamieniane.
const PLACEHOLDER_RE = new RegExp(
  String.raw`\[OSOBA-[A-Z]+\]|${KNOWN_MASKS.map(escapeRe).join('|')}`,
  'g',
);

export function replaceCandidate(text: string, c: string): { text: string; count: number } {
  const spans = [...text.matchAll(PLACEHOLDER_RE)].map((m) => [m.index, m.index + m[0].length]);
  // Zakresy i pytane położenia rosną, więc zamiast przeglądać wszystkie zakresy wystarczy wskaźnik,
  // osobny dla początku i dla końca wystąpienia.
  const cutter = () => {
    let i = 0;
    return (pos: number): boolean => {
      while (i < spans.length && spans[i][1] <= pos) i++;
      return i < spans.length && pos > spans[i][0];
    };
  };
  const cutsStart = cutter();
  const cutsEnd = cutter();
  let out = '';
  let count = 0;
  let last = 0;
  for (let at = text.indexOf(c); at !== -1; at = text.indexOf(c, at + 1)) {
    if (at < last || cutsStart(at) || cutsEnd(at + c.length)) continue;
    out += text.slice(last, at) + PERSON_MASK;
    last = at + c.length;
    count++;
  }
  return { text: out + text.slice(last), count };
}
