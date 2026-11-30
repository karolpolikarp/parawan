// Cień OCR numerów: litera zamiast cyfry („6O2 l18 437”, „SNE26OOO7”, „8O-266”) po skanie.
// Wzorce numerów chcą \d, więc taki zapis przechodził jawny. Przebieg buduje cień tekstu, w którym
// O/o stają się „0”, a l „1” tylko w wybranym ciągu numeru, puszcza na cieniu zwykłe przebiegi
// numerów i przenosi wynik na oryginał: maska obejmuje oryginalny zapis, a reszta tekstu wraca
// znak w znak. „I” zostaje poza mapą: „I10” to kod rozpoznania ICD-10, nie liczba.
import type { RedactCtx } from '../context.js';
import type { PiiType } from '../types.js';
import { isValidDowod, isValidIban, isValidNip, isValidPesel, isValidRegon14 } from '../validators.js';
import { passPassport, passIdCard, passPostal } from './documents.js';
import { passAccount, passIban, passNip, passPesel, passPhone, passRegon } from './numeric.js';
import { ocrDigits as shadowOf, ocrLetterCount, RE_HAS_OCR_DIGIT, RE_OCR_DIGIT_CLUSTER } from '../util.js';

// Silna etykieta numeru tuż przed ciągiem: najwyżej dwa wyrazy wypełnienia („Telefon kontaktowy:”,
// „dowodu osobistego”, „nr rachunku”), bez przecinka czy kropki zdania między etykietą a numerem.
// Etykieta dokumentu tożsamości tylko przed serią liter („dowodu osobistego CCG l87981”), bo sama
// „seria” stoi też przed numerem badania czy partii towaru.
const OCR_LABEL_FILL = String.raw`\.?(?:[ \t]+(?:nr\.?|numer\p{L}*|\p{L}{3,}\.?)){0,2}[ \t]*[:=-]?[ \t]*`;
const OCR_NUM_LABEL = String.raw`(?<!\p{L})(?:tel|telefon\p{L}*|kom|komórk\p{L}*|gsm|mobile|mob|phone|fax|faks|pesel|nip|regon|rachun\p{L}*|kont[oa]|kontem|koncie|iban|nrb)`;
const OCR_DOC_LABEL = String.raw`(?<!\p{L})(?:dow|dow[oó]d\p{L}*|legitymacj\p{L}*|seri[aiięą]|paszport\p{L}*)`;
const RE_OCR_LABEL_BEFORE = new RegExp(String.raw`${OCR_NUM_LABEL}${OCR_LABEL_FILL}(?:\(?\+[ \t]?)?$`, 'iu');
const RE_OCR_DOC_LABEL_BEFORE = new RegExp(`${OCR_DOC_LABEL}${OCR_LABEL_FILL}$`, 'iu');
// Odstęp między członami wyliczenia numerów w jednym wierszu.
const RE_OCR_ENUM_GAP = /^[ \t]*(?:,|;|\/|lub|albo|oraz|i)[ \t]*$/;

// Kod pocztowy z cieniem tylko w adresie: za maską adresu albo skrótem ulicy w tym samym lub
// poprzednim wierszu, przed nazwą miejscowości. „kod produktu 2O-618” zostaje.
const RE_OCR_POSTAL = /^[\dOol]{2}-[\dOol]{3}$/;
const RE_OCR_POSTAL_CITY = /^[ \t]+\p{Lu}\p{Ll}/u;
const RE_OCR_STREET = /(?<!\p{L})(?:ul|al|os|pl)\.[ \t]*\p{L}/iu;

// Sentinele (ochrona numeru urzędu) w wyniku cienia: wynik odrzucony, bo przywróciłyby cień, nie oryginał.
const RE_PUA = /[\uE000-\uF8FF]/;

/** Czy ciąg może dostać cień: etykieta, suma kontrolna po zamianie albo kod pocztowy w adresie. */
function clusterAllowed(ctx: RedactCtx, text: string, head: number, start: number, end: number, series: string, cluster: string): boolean {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  // Etykieta stoi przed serią dokumentu („Paszport: EA l234567”), jeśli seria jest (`head` to jej początek).
  const before = text.slice(Math.max(lineStart, head - 80), head);
  if (RE_OCR_LABEL_BEFORE.test(before) || (series && RE_OCR_DOC_LABEL_BEFORE.test(before))) return true;
  // Człon wyliczenia za telefonem już zakrytym („tel. 601 227 480, 5O2 3l3 444”).
  const prevMask = before.lastIndexOf(ctx.M.TELEFON);
  if (prevMask >= 0 && RE_OCR_ENUM_GAP.test(before.slice(prevMask + ctx.M.TELEFON.length))) return true;
  const d = shadowOf(cluster).replace(/\D/g, '');
  if (series.length === 3 && d.length === 6 && isValidDowod(series + d)) return true;
  if (!series && ((d.length === 11 && isValidPesel(d)) || (d.length === 10 && isValidNip(d)) || (d.length === 14 && isValidRegon14(d)) || (d.length === 26 && isValidIban(`PL${d}`))))
    return true;
  if (!series && RE_OCR_POSTAL.test(cluster) && RE_OCR_POSTAL_CITY.test(text.slice(end, end + 4))) {
    const prevStart = lineStart > 0 ? text.lastIndexOf('\n', lineStart - 2) + 1 : lineStart;
    const near = text.slice(prevStart, start);
    return near.includes(ctx.M.ADRES) || RE_OCR_STREET.test(near);
  }
  return false;
}

/**
 * Przenosi zmiany z cienia na oryginał. `orig` i `shadow` mają tę samą długość i różnią się tylko
 * w ciągu [cs, ce); `out` to cień po przebiegach. Zmieniony obszar dzieli się na maski i dosłowne
 * kawałki; kawałki wracają z oryginału. Null, gdy żadna maska nie dotyka ciągu albo wyniku nie da
 * się jednoznacznie ułożyć.
 */
function mapBack(
  orig: string,
  shadow: string,
  out: string,
  cs: number,
  ce: number,
  masks: string[],
  edgeL: number,
  edgeR: number,
): { text: string; masks: string[] } | null {
  if (out === shadow) return null;
  const n = shadow.length;
  let p = 0;
  while (p < n && p < out.length && shadow[p] === out[p]) p++;
  let s = 0;
  while (s < n - p && s < out.length - p && shadow[n - 1 - s] === out[out.length - 1 - s]) s++;
  const region = shadow.slice(p, n - s);
  const mid = out.slice(p, out.length - s);
  if ([...mid].some((c) => RE_PUA.test(c) && !region.includes(c))) return null;
  // Podział środka na maski i kawałki dosłowne.
  const parts: { mask: boolean; t: string }[] = [];
  let i = 0;
  let lit = '';
  while (i < mid.length) {
    const m = mid[i] === '[' ? masks.find((x) => mid.startsWith(x, i)) : undefined;
    if (m) {
      if (lit) parts.push({ mask: false, t: lit });
      lit = '';
      parts.push({ mask: true, t: m });
      i += m.length;
    } else lit += mid[i++];
  }
  if (lit) parts.push({ mask: false, t: lit });
  if (!parts.some((x) => x.mask)) return null;
  // Ułożenie kawałków w obszarze cienia: pierwszy od początku, ostatni do końca, środkowe zachłannie
  // (maska zawsze bierze co najmniej jeden znak). Przerwy między kawałkami to zakres masek.
  let pos = 0;
  let gapFrom = -1;
  let rebuilt = '';
  let touches = false;
  let outside = false;
  const closeGap = (to: number): void => {
    if (gapFrom >= 0 && to > gapFrom && p + gapFrom < ce && p + to > cs) touches = true;
    // Maska przy uciętym brzegu odcinka mogła powstać z uciętego kontekstu.
    if (gapFrom >= 0 && (p + gapFrom < edgeL || p + to > edgeR)) outside = true;
    gapFrom = -1;
  };
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    if (part.mask) {
      if (gapFrom < 0) gapFrom = pos;
      rebuilt += part.t;
      continue;
    }
    const minAt = gapFrom >= 0 ? pos + 1 : pos;
    let at: number;
    if (k === parts.length - 1) at = region.length - part.t.length >= minAt && region.endsWith(part.t) ? region.length - part.t.length : -1;
    else if (k === 0) at = region.startsWith(part.t) ? 0 : -1;
    else at = region.indexOf(part.t, minAt);
    if (at < 0 || (gapFrom < 0 && at !== pos)) return null;
    closeGap(at);
    rebuilt += orig.slice(p + at, p + at + part.t.length);
    pos = at + part.t.length;
  }
  if (gapFrom >= 0) closeGap(region.length);
  else if (pos !== region.length) return null;
  if (!touches || outside) return null;
  return { text: orig.slice(0, p) + rebuilt + orig.slice(n - s), masks: parts.filter((x) => x.mask).map((x) => x.t) };
}

/** Przebiegi numerów puszczane na cieniu; ta sama kolejność co w redact.ts. */
const SHADOW_PASSES = [passIban, passAccount, passPesel, passNip, passRegon, passPhone, passIdCard, passPassport, passPostal];

// Powtórka biegnie na oknie wokół ciągu, nie na całym dokumencie, więc jej koszt nie rośnie z długością
// pisma. Odcinek wynikowy to wiersz ciągu, w bardzo długim wierszu ucięty do znaków wokół ciągu. Nad
// pełnym wierszem okno bierze do 15 wierszy (nagłówek instytucji, etykieta w wierszu wyżej), pod nim 2.
const SEG_CHARS_BEFORE = 600;
const SEG_CHARS_AFTER = 300;
const WINDOW_LINES_ABOVE = 15;
const WINDOW_LINES_BELOW = 2;
const WINDOW_CHARS_ABOVE = 2000;
const WINDOW_CHARS_BELOW = 400;
/** Maska tak blisko uciętego brzegu odcinka mogła powstać z uciętego kontekstu, więc odcinek odpada. */
const SEG_CUT_MARGIN = 60;
/** Najwięcej ciągów z cieniem na wywołanie: każdy to jedna powtórka przebiegów numerów na oknie. */
const MAX_OCR_CLUSTERS = 2000;

interface Segment {
  from: number;
  to: number;
  segFrom: number;
  segTo: number;
  cutL: boolean;
  cutR: boolean;
}

function segmentAround(text: string, start: number, end: number): Segment {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  let lineEnd = text.indexOf('\n', end);
  if (lineEnd < 0) lineEnd = text.length;
  let segFrom = lineStart;
  if (start - lineStart > SEG_CHARS_BEFORE) {
    const sp = text.indexOf(' ', start - SEG_CHARS_BEFORE);
    segFrom = sp >= 0 && sp < start ? sp + 1 : start;
  }
  let segTo = lineEnd;
  if (lineEnd - end > SEG_CHARS_AFTER) {
    const sp = text.lastIndexOf(' ', end + SEG_CHARS_AFTER);
    segTo = Math.max(sp, end);
  }
  const cutL = segFrom > lineStart;
  const cutR = segTo < lineEnd;
  let from = segFrom;
  if (!cutL) {
    for (let i = 0; i < WINDOW_LINES_ABOVE && from > 0; i++) {
      const prev = text.lastIndexOf('\n', from - 2) + 1;
      if (start - prev > WINDOW_CHARS_ABOVE) break;
      from = prev;
    }
  }
  let to = segTo;
  if (!cutR) {
    for (let i = 0; i < WINDOW_LINES_BELOW && to < text.length; i++) {
      let next = text.indexOf('\n', to + 1);
      if (next < 0) next = text.length;
      if (next - end > WINDOW_CHARS_BELOW) break;
      to = next;
    }
  }
  return { from, to, segFrom, segTo, cutL, cutR };
}

export function passOcrDigits(ctx: RedactCtx): void {
  if (!RE_HAS_OCR_DIGIT.test(ctx.text)) return;
  // Wszystkie ciągi z literą OCR (kontekst dla strażników) i te z nich, które mogą dostać maskę.
  const all: { start: number; end: number; allowed: boolean }[] = [];
  let allowedCount = 0;
  for (const m of ctx.text.matchAll(RE_OCR_DIGIT_CLUSTER)) {
    const series = m[1] ?? '';
    const cluster = m[2];
    if (ocrLetterCount(cluster) === 0) continue;
    const head = m.index ?? 0;
    const start = head + m[0].length - cluster.length;
    // Dalszy człon wyliczenia za ciągiem z etykietą („tel. 6O1-227-48O lub 5O2 3l3 444”).
    const prev = all[all.length - 1];
    const enumerated = prev?.allowed === true && RE_OCR_ENUM_GAP.test(ctx.text.slice(prev.end, head));
    const allowed = allowedCount < MAX_OCR_CLUSTERS && (enumerated || clusterAllowed(ctx, ctx.text, head, start, start + cluster.length, series, cluster));
    if (allowed) allowedCount++;
    all.push({ start, end: start + cluster.length, allowed });
  }
  if (allowedCount === 0) return;
  // Typ maski po jej napisie (IBAN i NR-KONTA mają wspólną: pierwszy wygrywa, oba liczą się jako konto).
  const typeOf = new Map<string, PiiType>();
  for (const t of Object.keys(ctx.M) as PiiType[]) if (!typeOf.has(ctx.M[t])) typeOf.set(ctx.M[t], t);
  const masks = [...typeOf.keys()].sort((a, b) => b.length - a.length);
  // Ciągi kontekstu nad bieżącym: indeks pierwszego w oknie, przesuwany razem z pętlą od końca.
  let firstInWindow = all.length;
  // Od końca: zmiana dalej w tekście nie przesuwa wcześniejszych pozycji.
  for (let k = all.length - 1; k >= 0; k--) {
    const { start, end, allowed } = all[k];
    if (!allowed) continue;
    const text = ctx.text;
    const { from, to, segFrom, segTo, cutL, cutR } = segmentAround(text, start, end);
    // Cień ciągów nad odcinkiem: strażnik numeru urzędu czyta nagłówek i kod pocztowy z OCR („8O-254
    // Gdańsk”) tak jak zapis cyframi. Odcinek i wiersze pod nim tylko z bieżącym ciągiem w cieniu.
    if (firstInWindow > k) firstInWindow = k;
    while (firstInWindow > 0 && all[firstInWindow - 1].start >= from) firstInWindow--;
    let shadow = '';
    let at = from;
    for (let j = firstInWindow; j < k && all[j].end <= segFrom; j++) {
      if (all[j].start < at) continue;
      shadow += text.slice(at, all[j].start) + shadowOf(text.slice(all[j].start, all[j].end));
      at = all[j].end;
    }
    shadow += text.slice(at, start) + shadowOf(text.slice(start, end)) + text.slice(end, to);
    const tmp: RedactCtx = { ...ctx, text: shadow, bump: () => {}, hit: (t) => ctx.M[t] };
    for (const pass of SHADOW_PASSES) pass(tmp);
    // Wynik tylko z odcinka: wiersze nad nim mogły dostać maski z cienia kontekstu, a te przypadają
    // im w ich własnej kolejce albo wcale. Odcinek leży w tym samym wierszu, więc znajduje go numer
    // wiersza i przesunięcie od jego początku (maski nie zawierają złamań wiersza).
    const before = shadow.slice(0, segFrom - from).split('\n');
    const lineNo = before.length - 1;
    const colFrom = before[lineNo].length;
    const outLines = tmp.text.split('\n');
    const shadowLines = shadow.split('\n');
    if (outLines.length !== shadowLines.length) continue;
    const shadowLine = shadowLines[lineNo];
    const outLine = outLines[lineNo];
    const segLen = segTo - segFrom;
    // Tekst za odcinkiem w tym samym wierszu (ucięty brzeg) musi wyjść bez zmian.
    const tail = shadowLine.slice(colFrom + segLen);
    if (!outLine.startsWith(shadowLine.slice(0, colFrom)) || !outLine.endsWith(tail)) continue;
    const outSeg = outLine.slice(colFrom, outLine.length - tail.length);
    const origSeg = text.slice(segFrom, segTo);
    const edgeL = cutL ? SEG_CUT_MARGIN : 0;
    const edgeR = cutR ? segLen - SEG_CUT_MARGIN : segLen;
    const mapped = mapBack(origSeg, shadowLine.slice(colFrom, colFrom + segLen), outSeg, start - segFrom, end - segFrom, masks, edgeL, edgeR);
    if (mapped === null) continue;
    ctx.text = text.slice(0, segFrom) + mapped.text + text.slice(segTo);
    for (const m of mapped.masks) ctx.bump(typeOf.get(m) as PiiType);
  }
}
