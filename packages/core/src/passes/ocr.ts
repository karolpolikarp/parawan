// Cień OCR numerów: litera zamiast cyfry („6O2 l18 437”, „SNE26OOO7”, „8O-266”) po skanie.
// Wzorce numerów chcą \d, więc taki zapis przechodził jawny. Przebieg buduje cień tekstu, w którym
// O/o stają się „0”, a l „1” tylko w wybranym ciągu numeru, puszcza na cieniu zwykłe przebiegi
// numerów i przenosi wynik na oryginał: maska obejmuje oryginalny zapis, a reszta tekstu wraca
// znak w znak. „I” zostaje poza mapą: „I10” to kod rozpoznania ICD-10, nie liczba.
import type { RedactCtx } from '../context.js';
import type { PiiType } from '../types.js';
import {
  isValidDowod,
  isValidIban,
  isValidNip,
  isValidPesel,
  isValidRegon14,
} from '../validators.js';
import { passPassport, passIdCard, passPostal } from './documents.js';
import { passAccount, passIban, passNip, passPesel, passPhone, passRegon } from './numeric.js';
import {
  ocrCounts,
  ocrDigits as shadowOf,
  RE_HAS_OCR_DIGIT,
  RE_OCR_DIGIT_CLUSTER,
} from '../util.js';

// Silna etykieta numeru tuż przed ciągiem: najwyżej dwa wyrazy wypełnienia („Telefon kontaktowy:”,
// „dowodu osobistego”, „nr rachunku”), bez przecinka czy kropki zdania między etykietą a numerem.
// Etykieta dokumentu tożsamości tylko przed serią liter („dowodu osobistego CCG l87981”), bo sama
// „seria” stoi też przed numerem badania czy partii towaru. Dopisek w nawiasie przed numerem („Tel.
// (mąż, Pan Adam) 6O1…”, „Tel. kontaktowy (siostra, Pani⏎Dorota …) 5O1…”) też, bez kropki zdania
// w środku (kropka skrótu przed czymś innym niż wielka litera, „(kom.)”, „(w godz. 8-16)”, zostaje); nawias złamany na końcu wiersza czyta clusterAllowed razem z wierszem wyżej.
const OCR_LABEL_FILL = String.raw`\.?(?:[ \t]+(?:nr\.?|numer\p{L}*|do|dla|\p{L}{3,}\.?)){0,2}[ \t]*(?:\((?:[^().]|\.(?![ \t\n]+\p{Lu})){0,80}\)[ \t]*)?(?:[:=-][ \t]*)?`;
const OCR_NUM_LABEL = String.raw`(?<!\p{L})(?:tel|telefon\p{L}*|kontakt\p{L}*|kom|komórk\p{L}*|gsm|mobile|mob|phone|fax|faks|pesel|nip|regon|rachun\p{L}*|kont[oa]|kontem|koncie|iban|nrb)`;
const OCR_DOC_LABEL = String.raw`(?<!\p{L})(?:dow|dow[oó]d\p{L}*|legitymacj\p{L}*|seri[aiięą]|paszport\p{L}*)`;
// Przed ciągiem może stać numer kierunkowy kraju: „+” przed „48 6O2…” albo „(+48) ” przed „6O2…”.
const RE_OCR_LABEL_BEFORE = new RegExp(
  String.raw`${OCR_NUM_LABEL}${OCR_LABEL_FILL}(?:\(?\+[ \t]?|\(\+?48\)[ \t]*)?$`,
  'iu',
);
const RE_OCR_DOC_LABEL_BEFORE = new RegExp(`${OCR_DOC_LABEL}${OCR_LABEL_FILL}$`, 'iu');
// Etykieta jako cały wiersz nad numerem (formularz ze skanu: „Telefon:⏎6O2 l18 437”).
const RE_OCR_LABEL_LINE = new RegExp(String.raw`^[ \t]*${OCR_NUM_LABEL}${OCR_LABEL_FILL}$`, 'iu');
// Najwięcej liter OCR w ciągu bez etykiety (suma kontrolna albo kod pocztowy w adresie). Przy etykiecie
// limitu nie ma („OOOO” w rachunku, cztery „O” w PESEL), byle liter nie było więcej niż cyfr.
const MAX_OCR_UNLABELED = 3;
/** Ile znaków przed ciągiem czyta ocena etykiety i adresu. */
const NEAR_CHARS = 300;
// Odstęp między członami wyliczenia numerów w jednym wierszu.
// Dopisek godzin w nawiasie za telefonem („[TELEFON] (pon.-pt.), 6O2…”) nie przerywa wyliczenia.
const RE_OCR_ENUM_GAP = /^[ \t]*(?:\([^()\n]{1,30}\)[ \t]*)?(?:,|;|\/|lub|albo|oraz|i)[ \t]*$/;

// Kod pocztowy z cieniem tylko w adresie: za maską adresu albo skrótem ulicy w tym samym lub
// poprzednim wierszu, przed nazwą miejscowości. „kod produktu 2O-618” zostaje.
const RE_OCR_POSTAL = /^[\dOol]{2}-[\dOol]{3}$/;
const RE_OCR_POSTAL_CITY = /^[ \t]+\p{Lu}\p{Ll}/u;
const RE_OCR_STREET = /(?<!\p{L})(?:ul|al|os|pl)\.[ \t]*\p{L}/iu;

// Sentinele (ochrona numeru urzędu) w wyniku cienia: wynik odrzucony, bo przywróciłyby cień, nie oryginał.
const RE_PUA = /[\uE000-\uF8FF]/;

/** Czy ciąg może dostać cień: etykieta, suma kontrolna po zamianie albo kod pocztowy w adresie. */
function clusterAllowed(
  ctx: RedactCtx,
  text: string,
  head: number,
  start: number,
  end: number,
  series: string,
  cluster: string,
  ocr: number,
  digits: number,
): boolean {
  // Kontekst tylko z ograniczonego okna przed ciągiem: szukanie początku wiersza w bardzo długim
  // wierszu (rejestr w jednej linii) dawało koszt kwadratowy. Ostatnie dwa wiersze okna.
  const w = text.slice(Math.max(0, start - NEAR_CHARS), start);
  const nl = w.lastIndexOf('\n');
  const prevNl = nl > 0 ? w.lastIndexOf('\n', nl - 1) : -1;
  // Kod pocztowy w adresie: kształt i miejsce rozstrzygają, więc liter może być więcej niż cyfr („OO-95O Warszawa”).
  if (
    !series &&
    digits > 0 &&
    RE_OCR_POSTAL.test(cluster) &&
    RE_OCR_POSTAL_CITY.test(text.slice(end, end + 4))
  ) {
    const near = w.slice(prevNl + 1);
    if (near.includes(ctx.M.ADRES) || RE_OCR_STREET.test(near)) return true;
  }
  if (ocr > digits) return false;
  // Etykieta stoi przed serią dokumentu („Paszport: EA l234567”), jeśli seria jest (`head` to jej początek).
  const lineStart = nl >= 0 ? start - w.length + nl + 1 : 0;
  const before = text.slice(Math.max(lineStart, head - 80), head);
  if (RE_OCR_LABEL_BEFORE.test(before) || (series && RE_OCR_DOC_LABEL_BEFORE.test(before)))
    return true;
  // Nawias dopisku etykiety zamknięty w tym wierszu, a otwarty w wierszu wyżej.
  if (nl >= 0 && before.includes(')') && !before.includes('(')) {
    const prevStart = start - w.length + prevNl + 1;
    if (RE_OCR_LABEL_BEFORE.test(text.slice(Math.max(prevStart, head - 160), head))) return true;
  }
  if (nl >= 0 && /^[ \t]*$/.test(before)) {
    const prevLine = w.slice(prevNl + 1, nl);
    if (
      (prevNl >= 0 || start - w.length === 0) &&
      prevLine.length <= 80 &&
      RE_OCR_LABEL_LINE.test(prevLine.replace(/\r$/, ''))
    )
      return true;
  }
  // Człon wyliczenia za telefonem już zakrytym („tel. 601 227 480, 5O2 3l3 444”).
  const prevMask = before.lastIndexOf(ctx.M.TELEFON);
  if (prevMask >= 0 && RE_OCR_ENUM_GAP.test(before.slice(prevMask + ctx.M.TELEFON.length)))
    return true;
  if (ocr > MAX_OCR_UNLABELED) return false;
  const d = shadowOf(cluster).replace(/\D/g, '');
  if (series.length === 3 && d.length === 6 && isValidDowod(series + d)) return true;
  return (
    !series &&
    ((d.length === 11 && isValidPesel(d)) ||
      (d.length === 10 && isValidNip(d)) ||
      (d.length === 14 && isValidRegon14(d)) ||
      (d.length === 26 && isValidIban(`PL${d}`)))
  );
}

/**
 * Przenosi zmiany z cienia na oryginał. `orig` i `shadow` mają tę samą długość i różnią się tylko
 * w ciągu [cs, ce); `out` to cień po przebiegach. Zmieniony obszar dzieli się na maski i dosłowne
 * kawałki; kawałki wracają z oryginału. Null, gdy żadna maska nie dotyka ciągu albo wyniku nie da
 * się jednoznacznie ułożyć. `others` to inne ciągi odcinka w cieniu (kontekst); maska na którymś
 * z nich (on sam ma swoją kolejkę albo maski mieć nie może) daje `conflict`. `p` to początek zmiany w odcinku.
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
  others: { start: number; end: number; allowed: boolean }[],
  groupable: boolean,
): { text: string; masks: string[]; p: number; conflict: boolean } | null {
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
  const hit = new Set<number>();
  // Przerwy z maskami po kolei: zakres w obszarze i maski, które w nim stoją.
  const gaps: { from: number; to: number; masks: string[] }[] = [];
  let gapMasks: string[] = [];
  const closeGap = (to: number): void => {
    if (gapFrom >= 0 && to > gapFrom && p + gapFrom < ce && p + to > cs) touches = true;
    if (gapFrom >= 0)
      for (let j = 0; j < others.length; j++)
        if (p + gapFrom < others[j].end && p + to > others[j].start) hit.add(j);
    // Maska przy uciętym brzegu odcinka mogła powstać z uciętego kontekstu.
    if (gapFrom >= 0 && (p + gapFrom < edgeL || p + to > edgeR)) outside = true;
    if (gapFrom >= 0) gaps.push({ from: gapFrom, to, masks: gapMasks });
    gapFrom = -1;
    gapMasks = [];
  };
  for (let k = 0; k < parts.length; k++) {
    const part = parts[k];
    if (part.mask) {
      if (gapFrom < 0) gapFrom = pos;
      gapMasks.push(part.t);
      rebuilt += part.t;
      continue;
    }
    const minAt = gapFrom >= 0 ? pos + 1 : pos;
    let at: number;
    if (k === parts.length - 1)
      at =
        region.length - part.t.length >= minAt && region.endsWith(part.t)
          ? region.length - part.t.length
          : -1;
    else if (k === 0) at = region.startsWith(part.t) ? 0 : -1;
    else at = region.indexOf(part.t, minAt);
    if (at < 0 || (gapFrom < 0 && at !== pos)) return null;
    closeGap(at);
    rebuilt += orig.slice(p + at, p + at + part.t.length);
    pos = at + part.t.length;
  }
  if (gapFrom >= 0) closeGap(region.length);
  else if (pos !== region.length) return null;
  // Maska na innym ciągu odcinka. Gdy odcinek to cały wiersz, bieżący ciąg dostał maskę, a każdy inny
  // ciąg w zmienionym obszarze jest dopuszczony i też ją dostał, wynik obejmuje je wszystkie naraz: jedna
  // powtórka na wiersz zamiast dwóch na każdy ciąg (wiersz z dziesiątkami numerów). Inaczej konflikt
  // i powtórka tylko z bieżącym ciągiem. W uciętym odcinku długiego wiersza ciągi z lewej mają krótszy
  // kontekst niż we własnym odcinku, więc tam zawsze po jednym.
  const group = hit.size > 0;
  const conflict =
    group &&
    (!groupable ||
      !touches ||
      outside ||
      others.some((o, j) => (hit.has(j) ? !o.allowed : o.start < n - s && o.end > p)));
  if (conflict) return { text: '', masks: [], p: 0, conflict };
  if (!touches || outside) return null;
  // Liczniki jak przy kolejce po jednym ciągu: od końca wiersza, bez masek, które stały w tekście już
  // wcześniej, a w obszarze wspólnym znalazły się tylko dlatego, że leżą między ciągami.
  const counted = group
    ? [...gaps].reverse().filter((g) => region.slice(g.from, g.to) !== g.masks.join(''))
    : gaps;
  return {
    text: orig.slice(0, p) + rebuilt + orig.slice(n - s),
    masks: counted.flatMap((g) => g.masks),
    p,
    conflict,
  };
}

/** Przebiegi numerów puszczane na cieniu; ta sama kolejność co w redact.ts. */
const SHADOW_PASSES = [
  passIban,
  passAccount,
  passPesel,
  passNip,
  passRegon,
  passPhone,
  passIdCard,
  passPassport,
  passPostal,
];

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

// Widok tekstu wokół ciągu: tyle znaków przed i za nim, ile może sięgnąć okno (z zapasem), więc koszt
// jednego ciągu nie zależy od długości pisma.
const VIEW_BEFORE = WINDOW_CHARS_ABOVE + SEG_CHARS_BEFORE + 200;
const VIEW_AFTER = WINDOW_CHARS_BELOW + SEG_CHARS_AFTER + 200;

interface Cluster {
  start: number;
  end: number;
  allowed: boolean;
}

/**
 * Tekst w trakcie przebiegu: oryginał do `cut`, za nim kawałki już przetworzone (stos, na górze
 * kawałek tuż za `cut`). Ciągi idą od końca, więc zmiana zawsze zaczyna się przed `cut`, a składanie
 * całego tekstu po każdej masce (koszt kwadratowy przy tysiącach numerów) odpada.
 */
class Rebuild {
  cut: number;
  private pieces: string[] = [];
  constructor(readonly orig: string) {
    this.cut = orig.length;
  }
  /** Pierwsze `n` znaków za `cut`. */
  peek(n: number): string {
    let s = '';
    for (let i = this.pieces.length - 1; i >= 0 && s.length < n; i--) s += this.pieces[i];
    return s.slice(0, n);
  }
  private drop(n: number): void {
    while (n > 0 && this.pieces.length > 0) {
      const top = this.pieces[this.pieces.length - 1];
      if (top.length <= n) {
        this.pieces.pop();
        n -= top.length;
      } else {
        this.pieces[this.pieces.length - 1] = top.slice(n);
        n = 0;
      }
    }
  }
  /** Zastępuje [from, from + len) tekstu bieżącego napisem `by`; `from` < `cut`. */
  replace(from: number, len: number, by: string): void {
    const end = from + len;
    let piece = by;
    if (end > this.cut) this.drop(end - this.cut);
    else piece += this.orig.slice(end, this.cut);
    // Krótkie kawałki sklejane z sąsiadem, żeby stos nie rósł o jeden znak na raz.
    const top = this.pieces[this.pieces.length - 1];
    if (top !== undefined && top.length < 4096) this.pieces[this.pieces.length - 1] = piece + top;
    else if (piece) this.pieces.push(piece);
    this.cut = from;
  }
  text(): string {
    return this.orig.slice(0, this.cut) + [...this.pieces].reverse().join('');
  }
}

export function passOcrDigits(ctx: RedactCtx): void {
  if (!RE_HAS_OCR_DIGIT.test(ctx.text)) return;
  const orig = ctx.text;
  // Wszystkie ciągi z literą OCR i cyfrą (kontekst dla strażników) i te z nich, które mogą dostać maskę.
  const all: Cluster[] = [];
  let allowedCount = 0;
  for (const m of orig.matchAll(RE_OCR_DIGIT_CLUSTER)) {
    const series = m[1] ?? '';
    const cluster = m[2];
    const { ocr, digits } = ocrCounts(cluster);
    if (ocr === 0 || digits === 0) continue;
    const head = m.index ?? 0;
    const start = head + m[0].length - cluster.length;
    // Dalszy człon wyliczenia za ciągiem z etykietą („tel. 6O1-227-48O lub 5O2 3l3 444”).
    const prev = all[all.length - 1];
    const enumerated =
      ocr <= digits && prev?.allowed === true && RE_OCR_ENUM_GAP.test(orig.slice(prev.end, head));
    const allowed =
      enumerated ||
      clusterAllowed(ctx, orig, head, start, start + cluster.length, series, cluster, ocr, digits);
    if (allowed) allowedCount++;
    all.push({ start, end: start + cluster.length, allowed });
  }
  if (allowedCount === 0) return;
  // Typ maski po jej napisie (IBAN i NR-KONTA mają wspólną: pierwszy wygrywa, oba liczą się jako konto).
  const typeOf = new Map<string, PiiType>();
  for (const t of Object.keys(ctx.M) as PiiType[])
    if (!typeOf.has(ctx.M[t])) typeOf.set(ctx.M[t], t);
  const masks = [...typeOf.keys()].sort((a, b) => b.length - a.length);
  const out = new Rebuild(orig);
  // Ciągi kontekstu przed bieżącym: indeks pierwszego w oknie, przesuwany razem z pętlą od końca.
  let firstInWindow = all.length;
  for (let k = all.length - 1; k >= 0; k--) {
    const { start, end, allowed } = all[k];
    // Ciąg zjedzony przez maskę dalszego ciągu nie ma już swojego zapisu.
    if (!allowed || end > out.cut) continue;
    // Widok: oryginał przed `cut` i początek tekstu już przetworzonego. Pozycje w widoku liczone od `vFrom`.
    const vFrom = Math.max(0, start - VIEW_BEFORE);
    const vEnd = end + VIEW_AFTER;
    const view =
      vEnd <= out.cut
        ? orig.slice(vFrom, vEnd)
        : orig.slice(vFrom, out.cut) + out.peek(vEnd - out.cut);
    const s0 = start - vFrom;
    const e0 = end - vFrom;
    const seg = segmentAround(view, s0, e0);
    if (firstInWindow > k) firstInWindow = k;
    while (firstInWindow > 0 && all[firstInWindow - 1].start - vFrom >= seg.from) firstInWindow--;
    let mapped = shadowAttempt(view, vFrom, seg, all, firstInWindow, k, masks, ctx, true);
    if (mapped?.conflict)
      mapped = shadowAttempt(view, vFrom, seg, all, firstInWindow, k, masks, ctx, false);
    if (mapped === null || mapped.conflict) continue;
    // Zmiana zaczyna się nie dalej niż przed `cut` (dotyka bieżącego ciągu), ale odcinek może sięgać za nie.
    const keep = Math.min(mapped.p, out.cut - vFrom - seg.segFrom);
    out.replace(
      vFrom + seg.segFrom + keep,
      seg.segTo - seg.segFrom - keep,
      mapped.text.slice(keep),
    );
    for (const m of mapped.masks) ctx.bump(typeOf.get(m) as PiiType);
  }
  ctx.text = out.text();
}

/**
 * Jedna powtórka przebiegów numerów na cieniu okna. Cień dostają ciągi z wierszy nad odcinkiem (strażnik
 * numeru urzędu czyta nagłówek i kod pocztowy z OCR, „8O-254 Gdańsk”, tak jak zapis cyframi), bieżący
 * ciąg i, gdy `sameLine`, ciągi przed nim w tym samym odcinku („tel. 58 3O2 3O 3O, fax 58 3O2 3O 31”:
 * faks urzędu jawny jak przy zapisie cyframi). Wiersze pod odcinkiem tylko w oryginale.
 */
function shadowAttempt(
  view: string,
  vFrom: number,
  seg: Segment,
  all: Cluster[],
  firstInWindow: number,
  k: number,
  masks: string[],
  ctx: RedactCtx,
  sameLine: boolean,
): ReturnType<typeof mapBack> {
  const { from, to, segFrom, segTo, cutL, cutR } = seg;
  const start = all[k].start - vFrom;
  const end = all[k].end - vFrom;
  const others: Cluster[] = [];
  let shadow = '';
  let at = from;
  for (let j = firstInWindow; j < k; j++) {
    const js = all[j].start - vFrom;
    const je = all[j].end - vFrom;
    if (js < at) continue;
    if (je > segFrom) {
      if (!sameLine || js < segFrom || je > start) break;
      others.push({ start: js - segFrom, end: je - segFrom, allowed: all[j].allowed });
    }
    shadow += view.slice(at, js) + shadowOf(view.slice(js, je));
    at = je;
  }
  shadow += view.slice(at, start) + shadowOf(view.slice(start, end)) + view.slice(end, to);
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
  if (outLines.length !== shadowLines.length) return null;
  const shadowLine = shadowLines[lineNo];
  const outLine = outLines[lineNo];
  const segLen = segTo - segFrom;
  // Tekst za odcinkiem w tym samym wierszu (ucięty brzeg) musi wyjść bez zmian.
  const tail = shadowLine.slice(colFrom + segLen);
  if (!outLine.startsWith(shadowLine.slice(0, colFrom)) || !outLine.endsWith(tail)) return null;
  const outSeg = outLine.slice(colFrom, outLine.length - tail.length);
  const edgeL = cutL ? SEG_CUT_MARGIN : 0;
  const edgeR = cutR ? segLen - SEG_CUT_MARGIN : segLen;
  return mapBack(
    view.slice(segFrom, segTo),
    shadowLine.slice(colFrom, colFrom + segLen),
    outSeg,
    start - segFrom,
    end - segFrom,
    masks,
    edgeL,
    edgeR,
    others,
    !cutL && !cutR,
  );
}
