// Identyfikatory numeryczne: IBAN, numer konta, PESEL, NIP, REGON, karta płatnicza i telefon.
// Najdłuższe ciągi cyfr idą pierwsze (IBAN 26 → PESEL 11 → NIP 10 → REGON), krótsze potem.
import { MONTHS_EN, MONTHS_GEN, PERSON_MASK_SRC } from '../charset.js';
import { maskAfterLabel, protectSpan, type RedactCtx } from '../context.js';
import type { PiiType } from '../types.js';
import { institutionIdAt } from '../guards/institution-address.js';
import {
  institutionAccountAt,
  institutionIdLineAt,
  institutionPhoneAt,
  landlineDigits,
} from '../guards/institution-contact.js';
import { KIN_SRC } from '../guards/kinship.js';
import { CURRENCY_CODES, precededByLegalRef, precededByNonPhoneLabel } from '../guards/numbers.js';
import {
  isValidCard,
  isValidIban,
  isValidNip,
  isValidPesel,
  isValidRegon14,
  isValidRegon9,
} from '../validators.js';
import {
  countOf,
  ocrCounts,
  ocrDigits,
  RE_HAS_OCR_DIGIT,
  RE_OCR_DIGIT_CLUSTER,
  windowMemo,
} from '../util.js';

/** Długości IBAN wg rejestru ISO 13616 (kraj → liczba znaków bez spacji). */
const IBAN_LENGTHS: Record<string, number> = {
  AD: 24,
  AE: 23,
  AL: 28,
  AT: 20,
  AZ: 28,
  BA: 20,
  BE: 16,
  BG: 22,
  BH: 22,
  BR: 29,
  BY: 28,
  CH: 21,
  CR: 22,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  DO: 28,
  EE: 20,
  EG: 29,
  ES: 24,
  FI: 18,
  FO: 18,
  FR: 27,
  GB: 22,
  GE: 22,
  GI: 23,
  GL: 18,
  GR: 27,
  GT: 28,
  HR: 21,
  HU: 28,
  IE: 22,
  IL: 23,
  IQ: 23,
  IS: 26,
  IT: 27,
  JO: 30,
  KW: 30,
  KZ: 20,
  LB: 28,
  LC: 32,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  MC: 27,
  MD: 24,
  ME: 22,
  MK: 19,
  MR: 27,
  MT: 31,
  MU: 30,
  NL: 18,
  NO: 15,
  PK: 24,
  PL: 28,
  PS: 29,
  PT: 25,
  QA: 29,
  RO: 24,
  RS: 22,
  SA: 24,
  SC: 31,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  ST: 25,
  SV: 28,
  TL: 23,
  TN: 24,
  TR: 26,
  UA: 29,
  VA: 22,
  VG: 24,
  XK: 20,
};
/**
 * Długość części dopasowania, która jest numerem IBAN. Wzorzec połyka kolejne wyrazy wersalikami
 * („…4567 PKO BP", „… W EUR"), bo grupy numeru też są z wielkich liter i cyfr. Znany kraj tniemy na
 * jego długości (tylko na granicy grupy), a w nieznanym odcinamy końcowe wyrazy z samych liter.
 */
function ibanCut(m: string): number {
  const n = IBAN_LENGTHS[m.slice(0, 2)];
  if (n) {
    let k = 0;
    for (let i = 0; i < m.length; i++) {
      if (m[i] !== ' ') k++;
      if (k === n) {
        if (i + 1 === m.length || m[i + 1] === ' ') return i + 1;
        break;
      }
    }
  }
  const t = m.replace(/(?:[ ][A-Z]+)+$/, '');
  return t.replace(/ /g, '').length >= 15 ? t.length : m.length;
}
const RE_IBAN_TAIL = /^(?:[ ](?=[A-Z]{0,3}\d)[A-Z0-9]{1,4}(?![A-Z0-9]))*/;
const RE_IBAN_AMOUNT_AFTER = new RegExp(
  `^[ \\t\\u00A0]*(?:,\\d|zł(?:ot\\p{L}*)?|${[...CURRENCY_CODES].join('|')})(?!\\p{L})`,
  'iu',
);
/**
 * Koniec maski numeru uciętego przez ibanCut. Krótkie grupy z cyfrą tuż za długością kraju to ten
 * sam numer z literówką („PL61 … 2874 5"), więc idą pod maskę. Grupa, po której stoi waluta albo
 * grosze, to kwota („PL61 … 2874 1500 zł"). `after` to tekst za dopasowaniem.
 */
function ibanMaskEnd(m: string, c: number, after: string): number {
  const tail = RE_IBAN_TAIL.exec(m.slice(c))?.[0] ?? '';
  if (tail && RE_IBAN_AMOUNT_AFTER.test(m.slice(c + tail.length) + after)) return c;
  return c + tail.length;
}
// Twarde spacje (NBSP, spacja cyfrowa, wąska twarda): edytory i bankowość wstawiają je między grupy
// cyfr, żeby numer nie łamał się w wierszu.
const HARD_SPACES = '\\u00A0\\u2007\\u202F';
const NUM_WS = `[ ${HARD_SPACES}]`;
const RE_HARD_SPACE = new RegExp(`[${HARD_SPACES}]`, 'g');
// Łamanie wiersza w numerze (zawinięta kolumna, OCR): odstępy, opcjonalny łącznik przenoszenia albo
// „|” przed końcem wiersza i wcięcie nowego („3803028-⏎   4237”). Bez niejednoznacznych odstępów
// obok siebie, żeby długi ciąg spacji nie dawał czasu kwadratowego.
const NUM_BREAK_NL = String.raw`[ \t]*(?:[-|][ \t]*)?\r?\n[ \t]*`;
/** Kopia z twardymi spacjami zamienionymi na zwykłe. Długość ta sama, więc indeksy cięcia
 *  liczone na kopii (ibanCut, ibanMaskEnd) pasują do oryginału. */
const plainSpaces = (s: string): string => s.replace(RE_HARD_SPACE, ' ');
// Odstępy także twarde albo kanoniczne łączniki co 4 znaki („PL57-1140-2004-0000-…"). Mod-97 i tak rozstrzyga.
const RE_IBAN = new RegExp(
  `\\b[A-Z]{2}\\d{2}(?:(?:${NUM_WS}?[A-Z0-9]){11,30}|(?:-[A-Z0-9]{4}){2,7}(?:-[A-Z0-9]{1,3})?)\\b`,
  'g',
);
export function passIban(ctx: RedactCtx): void {
  if (!ctx.on('IBAN')) return;
  ctx.text = ctx.text.replace(RE_IBAN, (m, offset: number) => {
    const p = plainSpaces(m);
    const c = ibanCut(p);
    if (isValidIban(m.slice(0, c))) {
      if (institutionAccountAt(ctx.text, offset, offset + c, ctx.personProbe))
        return protectSpan(ctx, m.slice(0, c)) + m.slice(c);
      ctx.bump('IBAN');
      const after = ctx.text.slice(offset + m.length, offset + m.length + 8);
      return ctx.M.IBAN + m.slice(ibanMaskEnd(p, c, plainSpaces(after)));
    }
    return m;
  });
}

// Do trzech słów między etykietą a numerem („nr rachunku bankowego:", „PESEL pacjenta").
const LABEL_WORDS = String.raw`(?:\s+(?:to|o|nr|[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{3,})){0,3}`;
// Silna etykieta + wartość ciągiem albo z odstępami (grupy 1–3: etykieta, separator, wartość).
const labeledRe = (kw: string, value: string): RegExp =>
  new RegExp(String.raw`\b(${kw}${LABEL_WORDS})([\s:=.-]+)(${value})(?![\d])`, 'gi');
const spacedLabeledRe = (kw: string, value: string): RegExp =>
  new RegExp(
    String.raw`\b(${kw}${LABEL_WORDS})([\s:=.-]*[\s:=.|-])(${value})(?![ \t|-]{0,3}\d)`,
    'gi',
  );

// Etykieta konta także w złożeniach („mikrorachunek", „subkonto") i z kwalifikatorem przed numerem
// („rachunek podatkowy", „konto bankowe:"). Maska mimo złej sumy, bo numer bywa z literówką.
// Numer rachunku może przejść przez jedno łamanie wiersza (zawinięta kolumna, OCR); warunki w nrbBreakOk.
const NRB_DIGITS = `(?:\\d(?:${NUM_WS}|${NUM_BREAK_NL})?){25}\\d`;
const RE_ACCOUNT_LABELED = new RegExp(
  `(?<![\\p{L}])((?:mikro)?rachun(?:ek|ku|kiem)|(?:sub)?kont(?:o|a|em)|koncie|iban)(?![\\p{L}])` +
    `(${LABEL_WORDS}[\\s:.-]*)` +
    `(${NRB_DIGITS}|\\d{2}(?:-\\d{4}){6})(?!${NUM_WS}?\\d|-\\d)`,
  'giu',
);
// NRB bez etykiety. Łącznik tylko w grupowaniu 2-4-4-4-4-4-4: „Konto księgowe 201-01-001-0002-…"
// czy numer zamówienia też mają 26 cyfr.
const RE_NRB_BARE = new RegExp(
  `(?<!\\d${NUM_WS}?|\\d-)(?:\\bPL${NUM_WS}?)?(?:${NRB_DIGITS}|\\d{2}(?:-\\d{4}){6})(?!${NUM_WS}?\\d|-\\d)`,
  'g',
);
const RE_NRB_GROUPED = new RegExp(`^(?:PL${NUM_WS}?)?\\d{2}(?:${NUM_WS}?\\d{4}){6}$`);
/**
 * Numer złamany końcem wiersza („82 1940 1076 2003 1716⏎7123 4312”) to rachunek tylko przy jednym
 * łamaniu i poprawnej sumie mod-97, także po etykiecie: dwa wiersze kolumny liczb to inaczej dwie
 * liczby. Bez etykiety także z grupowaniem NRB po złączeniu wierszy (2 cyfry i grupy po 4, łamanie na
 * granicy grupy). Po etykiecie konta suma wystarcza, bo zawinięcie wiersza bywa w środku grupy
 * („… 0712 19⏎81 2874”).
 */
function nrbBreakOk(val: string, labeled = false): boolean {
  if (!val.includes('\n')) return true;
  if (countOf(val, '\n') > 1) return false;
  const joined = val.replace(/[ \t]*(?:[-|][ \t]*)?\r?\n[ \t]*/, ' ');
  return (labeled || RE_NRB_GROUPED.test(joined)) && isValidIban('PL' + joined.replace(/\D/g, ''));
}
// Etykieta konta + wartość w formacie IBAN. Bez flagi „i", bo wartość ma być wersalikami jak realny
// IBAN i nie może wciągnąć małych liter następnego słowa; stąd warianty etykiety wyliczone jawnie.
// Gałąź PL dopuszcza spację po „PL" i do 4 nadmiarowych cyfr (literówka, patrz ibanMaskEnd), nadmiar
// wyrazów („ PKO BP", „ W EUR") odcina ibanCut. Prawa granica zna polskie litery („…Z TYTUŁEM").
const RE_ACCOUNT_IBAN_LABELED = new RegExp(
  `\\b((?:konto|Konto|KONTO|konta|Konta|rachunek|Rachunek|RACHUNEK|rachunku|Rachunku|mikrorachunek|Mikrorachunek|mikrorachunku|Mikrorachunku|nr konta|Nr konta|numer konta|Numer konta|iban|Iban|IBAN)${LABEL_WORDS})([\\s:=.-]+)` +
    `(PL${NUM_WS}?\\d{2}(?:${NUM_WS}?\\d){24}(?:${NUM_WS}?\\d){0,4}|PL\\d{2}(?:-\\d{4}){6}|[A-Z]{2}\\d{2}(?:${NUM_WS}?[A-Z0-9]){11,30})(?![A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż]|-\\d)`,
  'g',
);

export function passAccount(ctx: RedactCtx): void {
  if (!ctx.on('NR-KONTA')) return;
  // Rachunek urzędu przy jego nazwie („na rachunek Gminy Firlej nr …”) zostaje jawny pod sentinelem.
  const office = (str: string, start: number, val: string): boolean =>
    institutionAccountAt(str, start, start + val.length, ctx.personProbe);
  ctx.text = ctx.text.replace(
    RE_ACCOUNT_LABELED,
    (m, kw: string, sep: string, val: string, offset: number, str: string) => {
      if (!nrbBreakOk(val, true)) return m;
      return office(str, offset + kw.length + sep.length, val)
        ? `${kw}${sep}${protectSpan(ctx, val)}`
        : `${kw}${sep}${ctx.hit('NR-KONTA')}`;
    },
  );
  // Etykieta + format IBAN: maska nawet przy złej sumie mod-97.
  ctx.text = ctx.text.replace(
    RE_ACCOUNT_IBAN_LABELED,
    (m, kw: string, sep: string, val: string, offset: number, str: string) => {
      if (office(str, offset + kw.length + sep.length, val))
        return `${kw}${sep}${protectSpan(ctx, val)}`;
      ctx.bump('NR-KONTA');
      const p = plainSpaces(val);
      const after = plainSpaces(ctx.text.slice(offset + m.length, offset + m.length + 8));
      return `${kw}${sep}${ctx.M['NR-KONTA']}${val.slice(ibanMaskEnd(p, ibanCut(p), after))}`;
    },
  );
  // Bez etykiety tylko z poprawną sumą. Prefiks „PL" idzie pod maskę razem z numerem.
  ctx.text = ctx.text.replace(RE_NRB_BARE, (m, offset: number, str: string) => {
    if (!nrbBreakOk(m)) return m;
    if (isValidIban('PL' + m.replace(/^PL/, ''))) {
      if (office(str, offset, m)) return protectSpan(ctx, m);
      return ctx.hit('NR-KONTA');
    }
    return m;
  });
}

const RE_PESEL_LABELED = labeledRe('pesel', String.raw`\d{11}`);
// Grupy mogą przejść przez jedno łamanie wiersza (zawinięta kolumna); warunki w maskSpacedAfterLabel.
const RE_PESEL_SPACED = spacedLabeledRe(
  'pesel',
  String.raw`\d(?:(?:[ \t|-]{0,3}|${NUM_BREAK_NL})\d){10}`,
);
// PESEL ze skanu z literą w miejscu cyfry: poza O/o/l (cień OCR w passOcrDigits) także I→1, B→8,
// S→5, Z→2. Za silną etykietą wystarcza 11 znaków z najwyżej trzema literami (jak przy literówce,
// maska mimo złej sumy). Bez etykiety tylko w wierszu listy („1. Kowalska Ewa 85O1O1I2345”),
// z literą w środku numeru (litera na brzegu to kształt kodu produktu „S5010112345”), najwyżej
// trzema literami (jak cień OCR bez etykiety) i poprawną sumą po zamianie.
const PESEL_OCR_CHARS = '[\\dOolIBSZ]';
const RE_PESEL_OCR_LABELED = labeledRe('pesel', `${PESEL_OCR_CHARS}{11}(?![A-Za-z])`);
const RE_PESEL_OCR_LIST_ROW = new RegExp(
  `^([ \\t]*(?:\\d{1,3}[.)]|[-•*])[ \\t][^\\n]{0,160}?)(?<![\\dA-Za-z])(${PESEL_OCR_CHARS}{11})(?![\\dA-Za-z])`,
  'gm',
);
const RE_PESEL_OCR_ONLY = /^[\dOolIBSZ]{11}$/;
const peselOcrShadow = (v: string): string =>
  v
    .replace(/[Oo]/g, '0')
    .replace(/[lI]/g, '1')
    .replace(/B/g, '8')
    .replace(/S/g, '5')
    .replace(/Z/g, '2');
function maskPeselOcr(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(RE_PESEL_OCR_LABELED, (m, kw: string, sep: string, val: string) => {
    if (!RE_PESEL_OCR_ONLY.test(val)) return m;
    const letters = val.replace(/\d/g, '').length;
    if (letters === 0 || letters > 3) return m;
    return `${kw}${sep}${ctx.hit('PESEL')}`;
  });
  ctx.text = ctx.text.replace(RE_PESEL_OCR_LIST_ROW, (m, head: string, val: string) => {
    if (!RE_PESEL_OCR_ONLY.test(val) || /\D/.test(val[0] + val[10])) return m;
    const letters = val.replace(/\d/g, '').length;
    if (letters === 0 || letters > 3 || !isValidPesel(peselOcrShadow(val))) return m;
    return `${head}${ctx.hit('PESEL')}`;
  });
}
export function passPesel(ctx: RedactCtx): void {
  if (!ctx.on('PESEL')) return;
  ctx.text = ctx.text.replace(/(?<![\dA-Za-z])\d{11}(?![\d])/g, (m, offset: number) => {
    if (precededByLegalRef(ctx.text, offset)) return m;
    if (isValidPesel(m)) {
      return ctx.hit('PESEL');
    }
    return m;
  });
  // Silna etykieta: maska mimo złej sumy, bo numer bywa z literówką.
  maskAfterLabel(ctx, RE_PESEL_LABELED, 'PESEL');
  maskPeselOcr(ctx);
  maskPeselLengthTypo(ctx);
  maskSpacedAfterLabel(ctx, RE_PESEL_SPACED, 'PESEL', isValidPesel);
}

// Etykieta PESEL i w tym samym wierszu 10 albo 12 cyfr ciągiem: zgubiona albo dodana cyfra.
// Separator: spacje (także twarde, częste w tekście z .docx), „:", „=", „.", „-", a także klucz JSON
// („"pesel": "…"") i znacznik XML („<pesel>…"). Za numerem nie może stać dalsza grupa cyfr
// („PESEL 8909150266 6" to 11 cyfr dla maskSpacedAfterLabel, „1234567890-12" czy „…/2020" to inny
// identyfikator), inaczej maska objęłaby tylko fragment.
const RE_PESEL_LENGTH_TYPO = new RegExp(
  String.raw`\b(pesel${LABEL_WORDS})([ \t${HARD_SPACES}:=.-]+|["'][ \t]*:[ \t]*["']|>)(\d{12}|\d{10})(?![ \t${HARD_SPACES}|/-]{0,3}\d)`,
  'gi',
);
// Słowa między etykietą a numerem, które dopuszczamy bez sumy kontrolnej: osoba, do której PESEL
// należy („PESEL pacjenta:", „PESEL Ubezpieczonego"). Lista zamknięta, bo każde inne słowo
// („PESEL zgłoszenie 2024100123", „PESEL kwota 1234567890 zł") zmienia sens. Celowo bez „nr”
// i „numer”: w „PESEL nr X” PESEL to zwykle nazwa rejestru, a X numer wniosku albo sprawy
// („Wniosek dotyczący PESEL nr 2024000123”, „Korekta PESEL nr …”). Numer osoby stoi po „nr PESEL”.
const RE_PESEL_OWNER_WORD = new RegExp(
  '^(?:osoby|ojca|matki|rodzica|dziecka|syna|córki|żony|męża|małżonk[ai]|opiekun(?:a|ki)|' +
    'pacjent(?:a|ki)|klient(?:a|ki)|ubezpieczon(?:ego|ej)|wnioskodawc(?:y|zyni)|pracownik(?:a)|pracownicy|' +
    'dłużni(?:ka|czki)|wierzyciel(?:a|ki)|powoda|powódki|pozwan(?:ego|ej)|świadka|zmarł(?:ego|ej)|' +
    'spadkodawc(?:y|zyni)|najemcy|kupując(?:ego|ej)|sprzedając(?:ego|ej)|właściciel(?:a|ki)|ucznia|uczennicy|' +
    'student(?:a|ki)|podatni(?:ka|czki)|płatnika|beneficjent(?:a|ki)|członka|uczestni(?:ka|czki)|' +
    'poszkodowan(?:ego|ej)|sprawcy|kierowcy|abonent(?:a|ki)|zgłaszając(?:ego|ej)|' +
    'oskarżon(?:ego|ej)|podejrzan(?:ego|ej)|skazan(?:ego|ej))$',
  'iu',
);
// „nr”, „numer”, „lp.” tuż przed etykietą PESEL (pomijane przy strażniku odwołań).
const RE_PESEL_LEAD_NR = /(?<![\p{L}\d])(?:nr|numer|lp)\.?[ \t]*$/iu;
/**
 * PESEL z literówką zmieniającą długość („PESEL: 8909150266", „PESEL 890915026670"). Sumy nie da się
 * sprawdzić, więc kotwicą jest sama etykieta i warunki ostrzejsze niż przy 11 cyfrach: etykieta
 * i numer w jednym wierszu, słowa po etykiecie tylko z listy RE_PESEL_OWNER_WORD („PESEL Kwota
 * 1234567890" to nagłówek tabeli, „PESEL brak NIP 5260250274" to inne pole, „PESEL nr 2024000123”
 * to numer sprawy w rejestrze), bez końca zdania między nimi („Klient podał PESEL. 2024000123 – nr zgłoszenia"), bez łącznika sklejonego z etykietą
 * („PESEL-1234567890" to kod rekordu), a 10 cyfr z poprawną sumą NIP zostaje dla przebiegu NIP.
 */
function maskPeselLengthTypo(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_PESEL_LENGTH_TYPO,
    (m, kw: string, sep: string, val: string, off: number, str: string) => {
      const words = kw.split(/\s+/).slice(1);
      if (kw.includes('\n') || !words.every((w) => RE_PESEL_OWNER_WORD.test(w))) return m;
      // Kropka z odstępem kończy zdanie.
      if (/\.[\s]/u.test(sep)) return m;
      if (/^-+$/.test(sep)) return m;
      if (sep === '>' && (words.length || str[off - 1] !== '<')) return m;
      // „Nr PESEL:”, „Lp. PESEL:” to zwykła etykieta pola, więc strażnik odwołań („nr ”, „lp.”) patrzy
      // dopiero przed nią; „art. PESEL”, „rejestru PESEL” dalej blokują.
      const lead = RE_PESEL_LEAD_NR.exec(str.slice(Math.max(0, off - 8), off))?.[0].length ?? 0;
      if (precededByLegalRef(str, off - lead)) return m;
      if (val.length === 10 && isValidNip(val)) return m;
      return `${kw}${sep}${ctx.hit('PESEL')}`;
    },
  );
}

// Słowa za etykietą, które otwierają inne pole albo mówią, że numeru nie ma („PESEL⏎Tel. 48 601 222 333",
// „REGON brak telefon 601 222 333"): wartość należy wtedy do innego pola.
const RE_FOREIGN_FIELD_WORD =
  /^(?:tel\p{L}*|kom|komórk\p{L}*|fax|faks|kontakt\p{L}*|krs|kart[aęyą]?|kont(?:o|a|u|em|cie)|rachun\p{L}*|iban|nrb|dow[oó]d\p{L}*|paszport\p{L}*|pesel|nip|regon|brak|nie)$/iu;
/**
 * Numer z silną etykietą zapisany z odstępami: grupy („NIP 5260 2502 74") albo cyfra po cyfrze
 * w kratkach („PESEL: 8 5 1 1 0 3 1 4 2 8 3", „|8|5|1|…"). Grupy co najmniej dwucyfrowe z pojedynczą
 * spacją lub łącznikiem maskujemy mimo złej sumy. Pojedyncze cyfry, tabulator, „|" albo kilka spacji
 * tylko z poprawną sumą, bo tak wyglądają też wzory z instrukcji i kolumny tabel.
 * Bez etykiety nic się nie zmienia: „Jan Kowalski 501 120 345 43" to telefon i wiek, nie PESEL.
 * Nie scalać z maskAfterLabel: tam etykieta wystarcza, tu decydują jeszcze wiersz etykiety, układ
 * grup i suma kontrolna.
 */
function maskSpacedAfterLabel(
  ctx: RedactCtx,
  re: RegExp,
  type: PiiType,
  valid: (d: string) => boolean,
  keep?: (off: number, str: string) => boolean,
  breakNeedsSum = false,
): void {
  ctx.text = ctx.text.replace(
    re,
    (m, kw: string, sep: string, val: string, off: number, str: string) => {
      if (keep?.(off + kw.length + sep.length, str)) return m;
      // Słowa etykiety tylko z tego samego wiersza i tylko opisujące ten numer („PESEL pacjenta:").
      // Pierwsze słowo to sama etykieta.
      if (
        kw.includes('\n') ||
        kw
          .split(/\s+/)
          .slice(1)
          .some((w) => RE_FOREIGN_FIELD_WORD.test(w))
      )
        return m;
      const core = val.replace(/^PL[- ]?/, ''); // prefiks kraju przed NIP-em
      if (!/[ \t|\n-]/.test(core)) return m;
      const d = core.replace(/\D/g, '');
      // Najwyżej jedno łamanie wiersza. Przy złej sumie tylko wtedy, gdy grupy w nowej linii same
      // domykają wiersz („PESEL: 851 103⏎142 84"), a nie otwierają innego pola z liczbą. NIP i REGON
      // przez łamanie wiersza zawsze z poprawną sumą (`breakNeedsSum`).
      if (core.includes('\n')) {
        if (countOf(core, '\n') > 1) return m;
        const tailEnds = /^[ \t]*(?:\r?\n|$)/.test(str.slice(off + m.length));
        if (!valid(d) && (breakNeedsSum || !tailEnds)) return m;
      }
      const grouped = /^\d{2,}(?:(?:[ -]|[ \t]*\r?\n[ \t]*)\d{2,})+$/.test(core);
      if (!grouped && !valid(d)) return m;
      return `${kw}${sep}${ctx.hit(type)}`;
    },
  );
}

// Separator łącznik albo spacja (także twarda), albo 10 cyfr ciągiem.
const NIP_SEP = `[- ${HARD_SPACES}]`;
const NIP_VALUE = `(?:PL${NIP_SEP}?)?(?:\\d{3}${NIP_SEP}\\d{3}${NIP_SEP}\\d{2}${NIP_SEP}\\d{2}|\\d{3}${NIP_SEP}\\d{2}${NIP_SEP}\\d{2}${NIP_SEP}\\d{3}|\\d{10})`;
const RE_NIP = new RegExp(`(?<![\\d])${NIP_VALUE}(?![\\d])`, 'g');
const RE_NIP_LABELED = labeledRe('nip', NIP_VALUE);
// Inne grupowanie albo cyfry w kratkach („NIP: 5 2 6 0 2 5 0 2 7 4").
const RE_NIP_SPACED = spacedLabeledRe(
  'nip',
  String.raw`(?:PL[- ]?)?\d(?:(?:[ \t|-]{0,3}|${NUM_BREAK_NL})\d){9}`,
);
// NIP i REGON instytucji tuż za jej nazwą i adresem („Gminą Miasta Sanoka, Rynek 1, 38-500 Sanok,
// NIP …”, „Urzędem Miejskim w Kórniku, pl. …, NIP …, REGON …”) zostają jawne: to dane podmiotu,
// które urzędnik przepisuje do odpowiedzi. Tak samo numer w osobnym wierszu pod blokiem siedziby.
// Firma osoby i osoba przed numerem dalej pod maską.
const institutionId =
  (ctx: RedactCtx) =>
  (off: number, str: string): boolean =>
    institutionIdAt(str, off, ctx.personProbe) || institutionIdLineAt(str, off, ctx.personProbe);
function maskLabeledUnlessInstitution(ctx: RedactCtx, re: RegExp, type: PiiType): void {
  const keep = institutionId(ctx);
  ctx.text = ctx.text.replace(
    re,
    (m, kw: string, sep: string, _val: string, off: number, str: string) =>
      keep(off + kw.length + sep.length, str) ? m : `${kw}${sep}${ctx.hit(type)}`,
  );
}
export function passNip(ctx: RedactCtx): void {
  if (!ctx.on('NIP')) return;
  const keep = institutionId(ctx);
  // Prefiks „PL" idzie pod maskę razem z numerem; isValidNip i tak liczy tylko cyfry.
  ctx.text = ctx.text.replace(RE_NIP, (m, offset: number, str: string) => {
    if (precededByLegalRef(ctx.text, offset) || !isValidNip(m) || keep(offset, str)) return m;
    return ctx.hit('NIP');
  });
  // Silna etykieta: maska mimo złej sumy.
  maskLabeledUnlessInstitution(ctx, RE_NIP_LABELED, 'NIP');
  maskSpacedAfterLabel(ctx, RE_NIP_SPACED, 'NIP', isValidNip, keep, true);
}

const RE_REGON_LABELED = labeledRe('regon', String.raw`\d{14}|\d{9}`);
const RE_REGON_SPACED = spacedLabeledRe(
  'regon',
  String.raw`\d(?:(?:[ \t|-]{0,3}|${NUM_BREAK_NL})\d){13}|\d(?:(?:[ \t|-]{0,3}|${NUM_BREAK_NL})\d){8}`,
);
export function passRegon(ctx: RedactCtx): void {
  if (!ctx.on('REGON')) return;
  // Bez etykiety tylko 14 cyfr z poprawną sumą; 9 cyfr wymaga etykiety.
  const keep = institutionId(ctx);
  ctx.text = ctx.text.replace(/(?<![\d])\d{14}(?![\d])/g, (m, offset: number, str: string) => {
    if (isValidRegon14(m) && !keep(offset, str)) {
      return ctx.hit('REGON');
    }
    return m;
  });
  // Silna etykieta: 9 lub 14 cyfr, maska mimo złej sumy.
  maskLabeledUnlessInstitution(ctx, RE_REGON_LABELED, 'REGON');
  maskSpacedAfterLabel(
    ctx,
    RE_REGON_SPACED,
    'REGON',
    (d) => (d.length === 14 ? isValidRegon14(d) : isValidRegon9(d)),
    keep,
    true,
  );
  maskRegonAfterAside(ctx, keep);
}
// Etykieta REGON z dłuższym wtrąceniem przed dwukropkiem, myślnikiem albo słowem „to” w tym samym
// wierszu („REGON (nadany przez GUS w dniu rejestracji): 123456785”, „REGON jednostki lokalnej przy
// oddziale w Gdańsku to 123456785”). Wtrącenie bez cyfr, kropki zdania i nawiasu kwadratowego (maski),
// bez słowa innego pola („REGON brak, tel.: …”). Przy tak dalekiej etykiecie wartość musi mieć
// poprawną sumę REGON, inaczej 9 cyfr bez kotwicy brał tryb telefonu.
const RE_REGON_ASIDE =
  /\b(regon)([^\d\n.;!?[\]]{2,80}?(?:[:–—-][ \t]*|(?<=[ \t\u00A0])to[ \t\u00A0]+))(\d(?:[ \t-]?\d){13}|\d(?:[ \t-]?\d){8})(?![ \t-]?\d)/gi;
// „to” stoi też w zwykłym zdaniu („REGON podamy później, a mój numer to …”), więc przy nim słowa
// kontaktu i „mój” oznaczają telefon.
const RE_REGON_ASIDE_TO = /[ \t\u00A0]to[ \t\u00A0]+$/i;
const RE_REGON_ASIDE_CONTACT_WORD =
  /^(?:infolini\p{L}*|(?:za|od|prze)?dzwo\p{L}*|sms\p{L}*|gsm|mobile|whatsapp|blik|sekretariat\p{L}*|central(?:a|i|ę)|m[oó]j|mnie)$/iu;
function maskRegonAfterAside(ctx: RedactCtx, keep: (off: number, str: string) => boolean): void {
  ctx.text = ctx.text.replace(
    RE_REGON_ASIDE,
    (m, kw: string, gap: string, val: string, off: number, str: string) => {
      const to = RE_REGON_ASIDE_TO.test(gap);
      const words = gap.split(/[^\p{L}]+/u).filter(Boolean);
      if (words.some((w) => RE_FOREIGN_FIELD_WORD.test(w))) return m;
      if (to && words.some((w) => RE_REGON_ASIDE_CONTACT_WORD.test(w))) return m;
      const d = val.replace(/\D/g, '');
      if (!(d.length === 14 ? isValidRegon14(d) : isValidRegon9(d))) return m;
      const at = off + kw.length + gap.length;
      if (keep(at, str) || (to && looksLikeAmount(str, at, val))) return m;
      // Przed tą regułą numer po „to” brał tryb telefonu, który numer urzędu zostawia jawny: centralę
      // przy nazwie instytucji oraz numer od zera. Takie numery instytucji mają zostać jawne.
      if (to) {
        if (landlineDigits(d) && institutionPhoneAt(str, at, at + val.length, d, ctx.personProbe))
          return m;
        if (d.startsWith('0') && keep(off + 6, `${str.slice(0, off)}${kw} ${val}`)) return m;
      }
      return `${kw}${gap}${ctx.hit('REGON')}`;
    },
  );
}

// Karta tylko z kontekstem karty: Luhn z prefiksem sieci przechodzi też dla IMEI, EAN, numerów
// przesyłek i transakcji. Biegnie przed REGON, żeby 14-cyfrowy Diners z kontekstem wygrał ze ślepą
// sumą REGON. Człon numeru obejmuje klucze zrośnięte („card_number", „cardNumber").
const RE_CARD_LABELED =
  /\b((?:kart[a-ząćęłńóśźż]*|card|visa|mastercard|maestro|amex|american\s+express|diners(?:\s+club)?|discover|jcb|płatnicz[a-ząćęłńóśźż]*|kredytow[a-ząćęłńóśźż]*|debetow[a-ząćęłńóśźż]*)(?:(?:[ \t]+o)?[ \t]+(?:nr|numer(?:ze|u)?|number|no)\.?|[_-]?(?:number|no|nr)\b)?)([\s:="'()<>|.-]+)((?:\d[ -]?){12,18}\d)(?![\d])/gi;
export function passCard(ctx: RedactCtx): void {
  if (!ctx.on('KARTA')) return;
  ctx.text = ctx.text.replace(RE_CARD_LABELED, (m, kw: string, sep: string, num: string) => {
    if (isValidCard(num)) {
      return `${kw}${sep}${ctx.hit('KARTA')}`;
    }
    return m;
  });
}

// Telefon, polskie numery 9-cyfrowe, trzy tryby. Kotwicowy biegnie przed prefiksowym, żeby
// placeholder nie przerwał łańcucha wyliczenia po kotwicy. Tryb bez kontekstu domyka resztę.
// Separatory wyliczenia. Po ścisłym człon musi być całym numerem bez dalszych cyfr w wierszu:
// „lub 0048 61 852 33 48" przejmuje wtedy w całości tryb prefiksowy. „bądź" z granicą polskich
// liter, bo \b nie widzi granicy przy „ź".
const PHONE_ENUM_SEP_LOOSE = String.raw`(?:,|\boraz\b|\bi\b)`;
const PHONE_ENUM_SEP_STRICT = String.raw`(?:;|\/|\blub\b|\balbo\b|(?<![a-ząćęłńóśźż])bądź(?![a-ząćęłńóśźż]))`;
// Prefiks kraju („+48", „0048", „(+48)", „48" sklejone z numerem, „+48 (0)22") i zero międzymiastowe
// („(0-61) 852 33 44"). Ten sam człon w regexie, w członie wyliczenia i w segmencie maskowanym,
// inaczej okna 9 cyfr się rozjeżdżają i zostaje ogon numeru. Długość całości pilnuje phoneDigitsValid.
const PHONE_CC = String.raw`(?:\(?(?:(?:\+|00)[ \t]?)?48\)?[\s.-]{0,3}(?:[ \t]?\(0\))?)?(?:\(?0(?![\s-]?0)[\s-]?)?`;
const PHONE_KIND_WORD = String.raw`(?:kontaktow\w+|stacjonarn\w+|służbow\w+|komórkow\w+|domow\w+)`;
// Dopisek w nawiasie za członem („601 234 567 (dom), 22 555 12 34 (praca)”): krótki, bez cyfr
// i bez separatorów wyliczenia, więc nie wchłonie następnego numeru ani kwoty.
const PHONE_ENUM_NOTE = String.raw`(?:[ \t]*\([^()\d\n,;/]{1,30}\))?`;
// Krewny przed członem („matka 601 234 567, babcia 22 555 12 34”): rola osoby, do której należy numer.
const PHONE_ENUM_MEMBER = String.raw`\s*(?:(?:${PHONE_KIND_WORD}|${KIN_SRC}(?:[ \t]*:)?|kom\.?|tel\.?|nr\.?)\s+)?${PHONE_CC}(?:[\s\-().]{0,3}\d){9}${PHONE_ENUM_NOTE}`;
// Żaden człon łańcucha nie może być kwotą („tel. 601 222 333 lub 120 000 000 zł").
const PHONE_NOT_AMOUNT = String.raw`(?![ \t]*(?:,\d{2}[ \t]*)?(?:zł|PLN|EUR|USD|gr\b))`;
// Słowo przerwy w mocnej kotwicy. Skróty z wykazów sprzętu („Telefon nr inw. 012345678", „Fax nr
// fabr. 12 345 67 89") nie są przerwą: za nimi stoi numer składnika majątku.
const PHONE_GAP_WORD = String.raw`(?!(?:inw|ewid|fabr|ser|kat|poz|szt|egz|lp)\.)[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{2,15}`;
// Kotwice trybu kotwicowego. Linia vCard wymaga parametru przed dwukropkiem („TEL;TYPE=WORK:…"),
// więc „Hotel; pokój 22 123 45 67" odpada. Mocne kotwice (tel., telefon, nr tel., fax) dopuszczają do
// dwóch wyrazów przerwy w tej samej linii, gdy ostatni jest skrótem z kropką albo stoi przed
// dwukropkiem („tel. stacj. 22 843 21 09", „Nr tel. opiekuna: …"). Przerwa należy do kotwicy, nie do
// strażnika w callbacku: odrzucone dopasowanie zjadłoby kotwicę leżącą dalej. „kom." (Komisja)
// i „kontakt" są bez przerwy. \b odcina „iPhone" i „mobbing". Czasownik tylko z „pod/na"
// („dzwonić pod 512 345⏎678"), bo „Dzwonił w sprawie faktury …" to nie numer.
// Czasownik albo rzeczownik kontaktu z „pod numerem" dalej w zdaniu („kontaktować się ze mną pod
// numerem 22 379 56 66", „jestem dostępny pod nr …"). Między nimi tylko wyrazy z zamkniętej listy
// (zaimki, „się", przysłówki, spójnik między nimi) i godziny („w godzinach 8-16"), bo „kontaktował
// się w sprawie wpisu pod numerem …" to numer rekordu. Samo „pod numerem" kotwicą nie jest:
// „wpisana do rejestru pod numerem 123 456 789". „dostępny/osiągalny" tylko z osobą („jestem
// dostępny") albo z „telefonicznie", bo „Dokument dostępny pod numerem …" to numer dokumentu.
// Adresat po „z/ze" („z działem kadr", „z Panią Kierownik") tylko po prośbie o kontakt
// (bezokolicznik, tryb rozkazujący, „o kontakt"): opis zdarzenia („Kontakt z firmą …",
// „Kontaktowano się z lokatorem mieszkania pod numerem …", „Sprawa o kontakty z dzieckiem …")
// mówi o numerze wpisu, sprawy albo lokalu. Adresat ma najwyżej dwa wyrazy i żaden nie jest
// imiesłowem („z osobą ubezpieczoną pod numerem … polisy") ani słowem „nie/strony/sprawie".
const PHONE_CONTACT_LETTER = 'A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż';
const PHONE_CONTACT_PARTICIPLE =
  `[${PHONE_CONTACT_LETTER}]*(?:an|on|ąc|ęt|yt|ut|art|ert|ót|it)(?:[aeyi]|ym|ą|ego|ej|ych)` +
  `|[${PHONE_CONTACT_LETTER}]*(?:ano|ono|ęto|yto)`;
const PHONE_CONTACT_ADDR_WORD =
  `(?!(?:w|we|na|o|od|do|dla|ws|nie|strony|sprawie|tematu?|powodu|pod|nr|numer[${PHONE_CONTACT_LETTER}]*|${PHONE_CONTACT_PARTICIPLE})(?![${PHONE_CONTACT_LETTER}]))` +
  `[${PHONE_CONTACT_LETTER}]{1,20}(?![${PHONE_CONTACT_LETTER}])`;
const PHONE_CONTACT_ADDR = String.raw`ze?[ \t]+${PHONE_CONTACT_ADDR_WORD}(?:[ \t]+${PHONE_CONTACT_ADDR_WORD})?`;
const PHONE_CONTACT_GAP =
  '(?:się|mną|mnie|nami|nim|nią|nimi|do|bezpośrednio|telefonicznie|mailowo|e-mailowo|osobiście|również|też|także|' +
  'wyłącznie|tylko|jedynie|najlepiej|lub|albo|bądź|' +
  String.raw`ze?[ \t]+(?:mną|mnie|nami|nim|nią|nimi)(?![${PHONE_CONTACT_LETTER}])|` +
  String.raw`w[ \t]+godz(?:inach|\.)[ \t]*\d{1,2}(?:[:.]\d{2})?[ \t]*[-–][ \t]*\d{1,2}(?:[:.]\d{2})?)`;
const PHONE_CONTACT_ADJ =
  '(?:wskazanym|podanym|poniższym|powyższym|następującym|tym|moim|naszym|bezpośrednim|służbowym|prywatnym|komórkowym|stacjonarnym)';
// „W razie pytań pod numerem …" to zaproszenie do kontaktu, tak jak „proszę dzwonić".
const PHONE_CONTACT_DOUBT = '(?:pytań|wątpliwości|problemów|trudności)';
// Osoba po „Pan/Pani" przed „dostępny/osiągalna" („Pan Nowak dostępny jest pod numerem …", „Pani Anna
// Kos będzie osiągalna …"). Regex ma flagę „i", więc wielkie litery imienia i nazwiska sprawdza
// RE_PHONE_PERSON_HEAD w callbacku: „Pani sprawa dostępna jest pod numerem …" to numer sprawy.
const PHONE_CONTACT_NAME = `[${PHONE_CONTACT_LETTER}]{2,20}(?:-[${PHONE_CONTACT_LETTER}]{2,20})?`;
const PHONE_CONTACT_PERSON =
  String.raw`pani?[ \t]+${PHONE_CONTACT_NAME}(?:[ \t]+${PHONE_CONTACT_NAME})?[ \t]+(?:(?:jest|będzie|pozostaje)[ \t]+)?` +
  String.raw`(?:dostępn|osiągaln)[a-ząćęłńóśźż]*(?:[ \t]+(?:jest|będzie|pozostaje))?`;
const RE_PHONE_PERSON_HEAD_START = /^pani?[ \t]/i;
const RE_PHONE_PERSON_HEAD =
  /^[Pp]ani?[ \t]+\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?(?:[ \t]+\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)?[ \t]+(?:(?:jest|będzie|pozostaje)[ \t]+)?(?:dostępn|osiągaln)/u;
const PHONE_CONTACT_HEAD =
  '(?:(?:s?kontakt|(?:za|od|prze)?dzwo|telefonow|sms(?:-(?=[a-z]))?)[a-ząćęłńóśźż]*' +
  String.raw`|(?:jestem|jesteśmy|będę|będziemy|pozostaję|pozostajemy)(?:[ \t]+(?:też|także|również|zawsze))?[ \t]+(?:dostępn|osiągaln)[a-ząćęłńóśźż]*` +
  String.raw`|(?:dostępn|osiągaln)[a-ząćęłńóśźż]*[ \t]+telefonicznie` +
  String.raw`|w[ \t]+razie[ \t]+${PHONE_CONTACT_DOUBT}(?:[ \t]+(?:lub|i|albo|bądź)[ \t]+${PHONE_CONTACT_DOUBT})?` +
  `|${PHONE_CONTACT_PERSON})`;
// Prośba o kontakt: bezokolicznik, tryb rozkazujący albo „o kontakt" („Proszę o kontakt z …").
const PHONE_CONTACT_REQUEST = String.raw`(?:s?kontaktowa[ćc]|s?kontaktuj(?:cie|my)?|o[ \t]+s?kontakt|(?:za)?dzwoni[ćc]|(?:za)?dzwoń(?:cie)?|telefonowa[ćc])(?![${PHONE_CONTACT_LETTER}])`;
const PHONE_CONTACT_POD =
  String.raw`(?:${PHONE_CONTACT_REQUEST}(?:,?[ \t]+(?:${PHONE_CONTACT_GAP}|${PHONE_CONTACT_ADDR})){0,4}|${PHONE_CONTACT_HEAD}(?:,?[ \t]+${PHONE_CONTACT_GAP}){0,4})` +
  String.raw`,?[ \t]+pod[ \t]+(?:${PHONE_CONTACT_ADJ}[ \t]+)?(?:numer(?:em|u|ami)?|nr\.?)(?:[ \t]+telefonu)?(?=[\s:])`;
// Zaimek dzierżawczy pierwszej i drugiej osoby przed „nr” w notatce i czacie („mój nr 698 555 112”,
// „twój nr …”, „prywatny nr …”): to numer osoby, a „nr” bez zaimka zostaje dla strażnika odwołań
// („art. 5 nr …”, „nowy nr … nadano sprawie”). Bez „jej/jego”: w piśmie odsyłają zwykle do dokumentu
// („decyzja …, a jej nr …”, „wniosek …, jego nr …”). Bez „nasz/wasz/ich”: tak pisze instytucja
// o numerze rachunku, sprawy albo umowy.
const PHONE_POSSESSIVE = String.raw`(?:m[oó]j|tw[oó]j|sw[oó]j|prywatny)[ \t]+nr\.?`;
const RE_PHONE_KW_POSSESSIVE = new RegExp(`^${PHONE_POSSESSIVE}$`, 'i');
const PHONE_ANCHOR =
  `${PHONE_CONTACT_POD}|${PHONE_POSSESSIVE}|` +
  '(?:tel(?:;[A-Za-z-]{1,20}(?:=[A-Za-z0-9,-]{1,40})?){1,4}(?=:))|' +
  String.raw`(?:te[li]\.?|telefon(?:u|y|em|ie)?|nr te[li]\.?|fax|faks)(?:(?:[ \t]+${PHONE_GAP_WORD}\.?)?[ \t]+${PHONE_GAP_WORD}(?:\.|[ \t]*(?=:)))?` +
  String.raw`|telefon(?:\w|[ąćęłńóśźż]){0,6}|kom\.?|komór(?:k(?:\w|[ąćęłńóśźż]){1,5}|ce)|kontakt\w{0,4}|(?:tele)?phone|mobile|mob\.?|gsm` +
  String.raw`|(?:za|od|prze)?dzwo(?:ni(?:ć|li|ły|my|cie|sz|ą|ę|ł[a-ząęó]*)?|ń(?:cie)?)[ \t]+(?:pod|na)(?:[ \t]+(?:numer\w*|nr\.?))?`;
const RE_PHONE_NR_WORD = /(?<!\p{L})nr(?!\p{L})/iu;
// Przymiotnik, liczba mnoga i przysłówek („telefoniczne", „telefony", „telefonicznie"), nie
// rzeczownik „telefon/telefonu/telefonem/telefonie".
const RE_PHONE_KW_WEAK = /^telefon(?!(?:u|em|ie)?(?!\p{L}))/iu;
/**
 * Czy wypełniacz „nr" po kotwicy wskazuje numer sprawy, a nie telefon? Po samym „kontakt…" stoi
 * identyfikator rekordu („Dotyczy kontaktu nr 123456789"), a po przymiotniku, liczbie mnogiej czy
 * przysłówku numer zgłoszenia lub umowy („Zgłoszenie telefoniczne nr 202410001"). Dwukropek robi
 * z tego etykietę pola („Kontaktowy nr: …"), a „Telefony" na początku wiersza albo zdania to nagłówek listy.
 */
function rejectPhoneNrFiller(kw: string, sep: string, str: string, offset: number): boolean {
  if (sep.includes(':')) return false;
  if (/^kontakt/i.test(kw)) return /^\s+nr\b/i.test(sep);
  if (!RE_PHONE_KW_WEAK.test(kw) || !RE_PHONE_NR_WORD.test(sep)) return false;
  if (/^telefony$/i.test(kw)) {
    let i = offset - 1;
    while (i >= 0 && (str[i] === ' ' || str[i] === '\t')) i--;
    if (i < 0 || /[\n.;!?]/.test(str[i])) return false;
  }
  return true;
}
// Wypełniacz „nr"/„na" tylko w tej samej linii: „Telefon⏎nr 123 456 789" to nagłówek nad innym
// numerem. Podział wypełniacza musi być jednoznaczny (dwukropek lub kropka tylko z odstępami przed
// nimi, „nr" zawsze bierze kropkę), inaczej wiersz tabeli „Telefon  NA NA …" backtrackuje wykładniczo.
const RE_PHONE_ANCHORED = new RegExp(
  String.raw`\b(${PHONE_ANCHOR})((?:\s+(?:${PHONE_KIND_WORD}|telefoniczn\w+|pod|numer\w*)|(?:[ \t]*[:.])?[ \t]+(?:nr(?:\.|(?!\.))|na)|(?:[ \t]*:)?[ \t]+${KIN_SRC}(?=(?:[ \t]*:)?[ \t]+[(+\d]))*[\s:.=-]*)(${PHONE_CC}(?:[\s\-().]{0,3}\d){9}${PHONE_ENUM_NOTE}(?:\s*${PHONE_ENUM_SEP_LOOSE}${PHONE_ENUM_MEMBER}${PHONE_NOT_AMOUNT}|\s*${PHONE_ENUM_SEP_STRICT}${PHONE_ENUM_MEMBER}(?![ \t\-().]{0,3}\d)${PHONE_NOT_AMOUNT})*)(?![.:]?\d)`,
  'gi',
);
// Segment zaczyna się od kropki i odstępów wypełniacza („kom. 0 602 …"), inaczej okno 9 cyfr
// startuje na cyfrach prefiksu i ogon numeru zostaje jawny za maską.
const RE_PHONE_SEGMENT = new RegExp(String.raw`[\s.]*${PHONE_CC}(?:[\s\-().]{0,3}\d){9}`, 'g');
/**
 * Czy cyfry członu to numer: 9 cyfr krajowych, z zerem międzymiastowym 10, a przed nimi
 * ewentualnie kod kraju „48"/„0048" („+48 (0)22 …" daje 12 cyfr z „480").
 */
function phoneDigitsValid(d: string): boolean {
  const national = (s: string): boolean => s.length === 9 || (s.length === 10 && s[0] === '0');
  return (
    national(d) ||
    (d.startsWith('48') && national(d.slice(2))) ||
    (d.startsWith('0048') && national(d.slice(4)))
  );
}
const PHONE_ENUM_SEP = `(?:${PHONE_ENUM_SEP_LOOSE}|${PHONE_ENUM_SEP_STRICT})`;
const RE_PHONE_ENUM_NOTE_ANY = /\([^()\d\n,;/]{1,30}\)/g;
const RE_PHONE_ENUM_SPLIT = new RegExp(String.raw`\s*${PHONE_ENUM_SEP}\s*`, 'i');
// Data na początku członu („Tel. 2026.10.14 9:05"): okno 9 cyfr przepuszcza kropki i myślniki, więc
// data z cyfrą godziny wyglądałaby jak numer. Godzinę z minutami odcina prawa granica RE_PHONE_ANCHORED.
const RE_PHONE_DATE_SHAPE =
  /^[\s(]*(?:\d{1,2}[.\-/](?:0?[1-9]|1[0-2])[.\-/](?:19|20)\d{2}|(?:19|20)\d{2}[.\-/](?:0?[1-9]|1[0-2])[.\-/]\d{1,2})(?!\d)/;

// Strażniki trybu bez kontekstu: liczba w kształcie telefonu, która telefonem nie jest.
// Odstępy także twarde i wąskie: arkusze wstawiają je między grupy cyfr kwoty i przed walutą.
const PHONE_GAP = '[ \\t\\u00A0\\u2009\\u202F]';
const PHONE_CODES = [...CURRENCY_CODES, 'HUF', 'EURO', 'KČ', 'ZL'].join('|');
// Waluta albo mnożnik po liczbie, z granicą litery („601 234 567 EUROPA" to nie kwota). Grosze „,50"
// mogą stać między liczbą a walutą.
const RE_PHONE_AMOUNT_AFTER = new RegExp(
  `^${PHONE_GAP}*(?:,\\d{1,2}(?!\\d)${PHONE_GAP}*)?(?:(?:${PHONE_CODES}|tys|mln|mld)(?!\\p{L})|[€£]|\\$(?!\\p{L}))`,
  'iu',
);
// „zł" i „gr" osobno, z rozróżnieniem wielkości liter i tylko w formach waluty: „601 234 567 Złotów"
// to miasto, „… złożył" to proza, a „… Gr. A" to grupa.
const RE_PHONE_ZL_AFTER = new RegExp(
  `^${PHONE_GAP}*(?:,\\d{1,2}(?!\\d)${PHONE_GAP}*)?` +
    '(?:zł(?:ot(?:y|e|ych|ego|emu|ym|ymi|ówk\\p{L}*|ówek))?|ZŁ(?:OT(?:Y|E|YCH|EGO|EMU|YM|YMI|ÓWK\\p{L}*|ÓWEK))?|' +
    'Zł(?:ot(?:y|e|ych))?|gr(?:osz\\p{L}*)?)(?!\\p{L})',
  'u',
);
// Waluta za numerem, a za nią kolejna liczba („603 456 789 zł 30,00"): waluta poprzedza tamtą kwotę.
const RE_CURRENCY_BEFORE_NUMBER = new RegExp(
  `^${PHONE_GAP}*(?:zł|ZŁ|Zł|PLN|EUR|USD|€|\\$)${PHONE_GAP}*\\d`,
  'u',
);
// Waluta przed liczbą („PLN 125 450 300"), ale nie wtedy, gdy kończy inną kwotę („Abonament 49 zł
// 600 100 200": numer stoi po kwocie).
const RE_PHONE_AMOUNT_BEFORE = new RegExp(
  `(?:(?<![\\p{L}\\d])(?:${PHONE_CODES}|zł)|[€$£])${PHONE_GAP}?$`,
  'iu',
);
const RE_PHONE_AMOUNT_BEFORE_OTHER = new RegExp(
  `\\d${PHONE_GAP}*(?:(?:${PHONE_CODES}|zł)|[€$£])${PHONE_GAP}?$`,
  'iu',
);
// Ogon liczby ≥ 1 mld: grupa wiodąca 1–3 cyfr otwiera pole („Wartość: 1 234 567 890"), komórkę
// albo nawias. Bez cyfry przed ogranicznikiem („14:22 512 345 678" to godzina i telefon) i bez „48".
const RE_PHONE_BILLION_HEAD = /(?<!\d)[:|=;\t(][ \t]*(?!48\D)[1-9]\d{0,2}.$/;
// Etykieta identyfikatora albo telefonu znosi regułę miliarda: „PESEL: 85 110 314 283" to numer.
const RE_PHONE_ID_LABEL =
  /(?<![\p{L}])(?:pesel|nip|regon|krs|dow[oó]d\p{L}*|paszport\p{L}*|tel|telefon\p{L}*|kom|komórk\p{L}*|fax|faks|kontakt\p{L}*|nr|numer\p{L}*|id)(?![\p{L}])/iu;
/**
 * Czy liczba w kształcie telefonu to kwota? Tryb bez kontekstu nie ma kotwicy, więc decyduje
 * otoczenie: waluta lub mnożnik obok, grosze, ogon większej liczby po etykiecie pola, okrągłe setki
 * milionów.
 * Tryb kotwicowy tego nie sprawdza: „tel. 500 000 000" jest telefonem.
 */
function looksLikeAmount(full: string, offset: number, m: string): boolean {
  const end = offset + m.length;
  const after = full.slice(end, end + 16);
  if (RE_PHONE_AMOUNT_AFTER.test(after) || RE_PHONE_ZL_AFTER.test(after)) return true;
  const before = full.slice(Math.max(0, offset - 16), offset);
  if (RE_PHONE_AMOUNT_BEFORE.test(before) && !RE_PHONE_AMOUNT_BEFORE_OTHER.test(before))
    return true;
  if (/^\d{3}0{6}$/.test(m.replace(/\D/g, ''))) return true;
  // Dalej tylko liczba grupowana jednolitym odstępem (te co PHONE_GAP, bez tabulatora). Ciągłe
  // 9 cyfr w polu CSV („Kowalski,Jan,512345678,34") to telefon.
  const sep = /^\d{3}([ \u00A0\u2009\u202F])\d{3}\1\d{3}$/.exec(m)?.[1];
  if (!sep) return false;
  // grosze „,55", ale nie w CSV: bez przecinka przed liczbą i bez kolejnego pola po groszach
  if (full[offset - 1] !== ',' && /^,\d{1,2}(?![\d,])/.test(after)) return true;
  if (!before.endsWith(sep) || !RE_PHONE_BILLION_HEAD.test(before)) return false;
  // Etykieta w tej samej linii. Granicę linii szukamy w oknie, bo lastIndexOf po całym tekście
  // jest kwadratowy w długiej linii bez „\n".
  const win = full.slice(Math.max(0, offset - 40), offset);
  return !RE_PHONE_ID_LABEL.test(win.slice(win.lastIndexOf('\n') + 1));
}
// Słowa telefoniczne przed łącznikiem, które nie robią z numeru identyfikatora. Wyraz od wielkiej
// litery sprawdza osobno isPersonalJoinPart, bo flaga „i" zrównałaby \p{Lu} z małymi literami.
const RE_PHONE_JOIN_WORD =
  /^(?:tel|telefon\p{L}*|kom|komórk\p{L}*|sms|gsm|fax|faks|kontakt\p{L}*|mob|mobile|cell|phone)$/iu;
// Prefiksy numerów komórkowych w Polsce (9 cyfr bez kierunkowego kraju).
export const RE_PL_MOBILE_PREFIX = /^(?:45|5[0137]|6[069]|7[2389]|88)\d{7}$/;
const isPersonalJoinPart = (s: string): boolean =>
  /^\p{Lu}\p{Ll}+$/u.test(s) || RE_PHONE_JOIN_WORD.test(s);
// Człon nazwy pliku przed numerem: data albo jej część („2024", „20240512", „2024-05-12", „05"),
// wersja („v2"), wyraz CamelCase („WhatsApp") albo przedrostek zdjęcia czy skanu („IMG", „DSC").
const RE_FILE_DATE_PART = /^(?:(?:19|20)\d{2}(?:-?\d{2}){0,2}|\d{2}|[vV]\d{1,3})$/;
const RE_FILE_WORD_PART =
  /^(?:\p{Ll}{2,}(?:-\p{Ll}{2,})*|\p{Lu}\p{Ll}+(?:\p{Lu}\p{Ll}*)*|IMG|DSC|DSCN|VID|PXL|MVIMG|SCAN|PIC)$/u;
/**
 * Czy przed numerem stoi nazwa pliku ze zwykłych wyrazów, dat i wersji, sklejonych podkreślnikiem
 * („wniosek_2024-05-12_", „skan_dowodu_2024_", „WhatsApp_", „IMG_", „umowa_v2_")? Co najmniej jeden
 * człon musi być wyrazem; kod wersalikami („ZAM_", „FV_2024_") dalej robi z numeru identyfikator.
 */
function fileNameChainBefore(before: string): boolean {
  const chain = /(?:^|[^\p{L}\d_-])((?:[\p{L}\d-]+_+)+)$/u.exec(before)?.[1];
  if (!chain) return false;
  const parts = chain.split(/_+/).filter(Boolean);
  return (
    parts.every((p) => RE_FILE_DATE_PART.test(p) || RE_FILE_WORD_PART.test(p)) &&
    parts.some((p) => RE_FILE_WORD_PART.test(p))
  );
}
/**
 * Czy 9 cyfr to wnętrze identyfikatora („RR123456789PL", „FV/2026/123456789", „ZAM-123456789",
 * „SKU 123456789A", „DE811569869")? Sprawdzane w callbacku, bo lookbehind o zmiennej długości jest
 * kwadratowy. Mała litera przed numerem nie blokuje („Kowalski512345678" z ekstrakcji PDF to telefon),
 * a „/" i „-" blokują tylko jako łącznik tokenu („500600700/501601701" to dalej telefony).
 */
function gluedToIdentifier(full: string, offset: number, len: number): boolean {
  const before = full.slice(Math.max(0, offset - 32), offset);
  if (/\p{Lu}$/u.test(before)) return true;
  // „_" po literze lub cyfrze to łącznik identyfikatora („ZAM_123456789"), a ciąg podkreślników po
  // etykiecie to linia do wypełnienia („Telefon: ____601 234 567"). Nie blokuje słowo telefoniczne
  // („kontakt_tel_600111222") ani wyraz lub nazwa pliku przed numerem komórkowym („dok_600111222.pdf").
  const us = /([\p{L}\d]+)_+$/u.exec(before);
  if (us) {
    const d = full
      .slice(offset, offset + len)
      .replace(/\D/g, '')
      .replace(/^(?:00)?48(?=\d{9}$)/, '');
    const phoneWord = RE_PHONE_JOIN_WORD.test(us[1]);
    const fileWord = /^(?:\p{Ll}{2,}|\p{Lu}\p{Ll}+)$/u.test(us[1]) && RE_PL_MOBILE_PREFIX.test(d);
    if (!phoneWord && !fileWord && !(RE_PL_MOBILE_PREFIX.test(d) && fileNameChainBefore(before)))
      return true;
  }
  // Token z literą sklejony „/" lub „-" blokuje, gdy któryś człon ma cyfrę, „_" albo jest skrótem
  // czy słowem małymi literami („FV/2026/", „sklep/order/"). Imię, nazwisko i słowo telefoniczne
  // nie blokują: „córka Anna/603 456 789" to częsty zapis numeru osoby.
  const tok = /[\p{L}\d_/-]*[/-]$/u.exec(before)?.[0] ?? '';
  if (/\p{L}/u.test(tok) && !tok.split(/[/-]+/).filter(Boolean).every(isPersonalJoinPart))
    return true;
  // Litera albo „_" zaraz po cyfrach („RR123456789PL"). Wyjątek: jednoliterowy przyimek doklejony
  // do numeru, który sam zaczyna token („512345678w godz. 8-16").
  const next = full.charAt(offset + len);
  if (!/[\p{L}_]/u.test(next)) return false;
  return !(
    /[wzoiu]/.test(next) &&
    !/[\p{L}\d_]/u.test(full.charAt(offset + len + 1)) &&
    !/[\p{L}\d]$/u.test(before)
  );
}
// Tryb prefiksowy: nawias przed prefiksem należy do numeru. Strażnik przepisów liczony od „+"/„00",
// nie od nawiasu.
const RE_PHONE_INTL =
  /(?<![\d])(\([ \t]?)?((?:\+|00)[\s]?48(?:[ \t]?\(0\))?(?:[\s\-().]{0,3}\d){9})(?!\.?\d)/g;
// Tryb bez kontekstu: tylko 3-3-3, 9 cyfr ciągiem lub kierunkowy w nawiasie. Grupowanie 2-3-2-2
// bez kotwicy to zwykle numer pozycji („Pozycja 32 774 91 55 w wykazie"). Separator tylko poziomy
// (bez tabulatora) albo łącznik, bo kolumna liczb i komórki TSV skleiłyby się w jeden „telefon".
const RE_PHONE_BARE =
  /(?<![\d.])(?:\(\d{2}\)[ \t]?\d{3}[ \t-]?\d{2}[ \t-]?\d{2}|\d{3}[ \u00A0\u2009\u202F-]?\d{3}[ \u00A0\u2009\u202F-]?\d{3})(?!\.?\d)/g;
/*
 * Numer z zagranicznym kodem kraju („+44 113 496 0215”, „+49 1512 3456789”, „(+31) 6 4127 3390”).
 * Okna 9 cyfr trybów krajowych go nie obejmują, więc maskuje go osobny tryb w całości, razem z kodem
 * kraju. Kody z planu numeracji E.164 bez „48” (ten bierze tryb prefiksowy). Zbiór nie ma kodu, który
 * byłby początkiem innego, więc podział „+CC” jest jednoznaczny. Grupa cyfr bierze wszystkie cyfry
 * do separatora, żeby dopasowanie nie dzieliło ciągu cyfr na wiele sposobów. Separator to jeden
 * odstęp albo łącznik czy kropka z pojedynczym odstępem po bokach: tabulator i dwie spacje kończą numer
 * (komórka TSV, kolumna). Dopasowanie bierze kolejne grupy zachłannie, a długość numeru ustala dopiero
 * foreignPhoneCut, więc liczba za numerem (godzina, data, rok, kod pocztowy) nie odbiera mu maski.
 */
const PHONE_FOREIGN_CC =
  '1|7|20|27|3[0-469]|4[013-79]|5[1-8]|6[0-6]|8[1246]|9[0-58]|35[0-9]|37[0-9]|38[0-35-79]|42[013]|97[0-7]|99[2-8]';
const RE_PHONE_FOREIGN = new RegExp(
  String.raw`(?<![\p{L}\d+])(\((?=[ \t]?(?:\+|00)))?((?:\+|00)[ \t]?(?!48)(?:${PHONE_FOREIGN_CC})\)?)((?:[ \t]?\(0\))?(?:(?: ?[.-] ?| )?\(?\d{1,14}(?!\d)\)?){1,7})(\/\d{1,4}(?![\d/]))?`,
  'gu',
);
// Długość numeru krajowego (bez kodu kraju i bez „(0)”) w krajach o stałej długości według planów
// numeracji ITU. Kraje o zmiennej długości (Niemcy, Austria, Włochy, Szwecja, Finlandia) nie mają
// wpisu i biorą najdłuższy prefiks, który mieści się w 15 cyfrach E.164.
const PHONE_FOREIGN_NSN: Readonly<Record<string, readonly number[]>> = {
  '1': [10],
  '7': [10],
  '30': [10],
  '31': [9],
  '32': [8, 9],
  '33': [9],
  '34': [9],
  '36': [8, 9],
  '40': [9],
  '41': [9],
  '44': [9, 10],
  '45': [8],
  '47': [8],
  '52': [10],
  '61': [9],
  '90': [10],
  '91': [10],
  '351': [9],
  '353': [7, 8, 9],
  '370': [8],
  '371': [8],
  '372': [7, 8],
  '375': [9],
  '380': [9],
  '420': [9],
  '421': [9],
  '995': [9],
};
// Na początku grupy godzina („8:00”) albo data („12.03.2024”, „2026-11-29”), a za grupą słowo, które
// liczy coś innego niż cyfry numeru („7 dni”, „2 razy”, „15 min”, „12 maja”, „2024 r.”). Taka grupa
// i wszystko za nią nie należą do numeru.
const RE_FOREIGN_GROUP_TIME_DATE =
  /^(?:\d{1,2}:\d{2}|(?:0?[1-9]|[12]\d|3[01])[./-](?:0?[1-9]|1[0-2])[./-](?:\d{4}|\d{2})(?!\d)|(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])-(?:0?[1-9]|[12]\d|3[01])(?!\d))/;
const RE_FOREIGN_GROUP_COUNT_AFTER = new RegExp(
  String.raw`^\)?[ \t]*(?:r\.|rok\p{L}*|lat(?:a|ach)?|dni|dzie[nń]|dnia|raz(?:y|u)?|min\p{L}*|godz\p{L}*|h|sek\p{L}*|tydz\p{L}*|tygod\p{L}*|miesi\p{L}*|os[oó]b\p{L}*|szt\p{L}*|km|kg|x|days?|times?|hours?|hrs?|minutes?|mins?|weeks?|months?|years?|yrs?|pcs|${MONTHS_GEN}|${MONTHS_EN})(?!\p{L})`,
  'iu',
);
interface ForeignCut {
  /** Długość części ogona `rest`, która należy do numeru. */
  len: number;
  /** Liczba cyfr numeru razem z kodem kraju. */
  digits: number;
  /** Czy długość zgadza się z planem numeracji kraju. */
  planned: boolean;
}
/**
 * Długość numeru w ogonie dopasowania: grupy do pierwszej godziny, daty albo liczby z jednostką, a z
 * nich najdłuższy prefiks o długości z planu numeracji kraju, a bez takiego najdłuższy w 9–15 cyfrach.
 */
function foreignPhoneCut(
  cc: string,
  rest: string,
  restAbs: number,
  str: string,
): ForeignCut | null {
  const trunk = /^[ \t]?\(0\)/.exec(rest)?.[0].length ?? 0;
  const plan = PHONE_FOREIGN_NSN[cc];
  let nsn = 0;
  let planned: ForeignCut | null = null;
  let any: ForeignCut | null = null;
  for (const g of rest.slice(trunk).matchAll(/\d+\)?/g)) {
    const start = trunk + (g.index ?? 0);
    const end = start + g[0].length;
    if (RE_FOREIGN_GROUP_TIME_DATE.test(str.slice(restAbs + start, restAbs + start + 12))) break;
    if (RE_FOREIGN_GROUP_COUNT_AFTER.test(str.slice(restAbs + end, restAbs + end + 16))) break;
    nsn += g[0].replace(/\D/g, '').length;
    const total = cc.length + nsn;
    if (total > 15) break;
    if (plan?.includes(nsn)) planned = { len: end, digits: total, planned: true };
    if (total >= 9) any = { len: end, digits: total, planned: false };
  }
  return planned ?? any;
}
// Kotwica telefonu tuż przed numerem, w tym samym wierszu (te same kotwice i wypełniacze co w trybie
// kotwicowym), z dopowiedzeniem, czyj to numer i gdzie („tel. syna w Irlandii:”).
const RE_PHONE_ANCHOR_BEFORE = new RegExp(
  String.raw`\b(?:${PHONE_ANCHOR})(?:\s+(?:${PHONE_KIND_WORD}|telefoniczn\w+|pod|numer\w*)|[ \t]+(?:syna|córki|ojca|matki|żony|męża|brata|siostry|dziecka|rodzica|partner(?:a|ki)|opiekun(?:a|ki))|[ \t]+we?[ \t]+[a-ząćęłńóśźż]{3,}|(?:[ \t]*[:.])?[ \t]+(?:nr(?:\.|(?!\.))|na))*[ \t:.=-]*\(?$`,
  'i',
);
// Kotwica numeru osoby („mobile:”, „kom.”, „prywatny”) tuż przed numerem: numer osoby także wtedy,
// gdy słowo „biuro” stoi w opisie jej stanowiska.
const RE_PHONE_PERSONAL_ANCHOR_BEFORE =
  /(?<!\p{L})(?:mobile|mob\.?|kom\.?|komórk\p{L}*|gsm|prywatn\p{L}*|private|personal|cell(?:phone)?)[ \t:.=-]*\(?$/iu;
// Słowo sprawozdania finansowego tuż przed liczbą ze znakiem („Saldo: +31 600 412 000”, „Zmiana r/r:
// +12 345 678”, „Nadwyżka budżetowa: +12 345 678 901”): plus to znak zmiany, nie prefiks numeru.
const RE_PHONE_FOREIGN_FINANCE_BEFORE =
  /(?<!\p{L})(?:sald|bilans|zmian|wynik|różnic|wzrost|spad|przyrost|kwot|wartoś|zysk|strat|przych|koszt|dynamik|nadwyżk|deficyt|wpływ|wydat|prognoz|odchyl|przepływ|doch[oó]d|marż|obr[oó]t|budżet|kurs|inflacj|indeks|r\/r|rdr|yoy|balance|change|total|surplus|deficit|revenue|forecast|profit|loss|margin)/iu;
// Etykieta identyfikatora albo kodu tuż przed liczbą („Pozycja w KRS +30 …”, „kod +45 …”).
const RE_PHONE_FOREIGN_ID_BEFORE =
  /(?<!\p{L})(?:krs|nip|pesel|regon|kod\p{L}*|pozycj\p{L}*|id|ref\.?)[ \t:.#=-]*$/iu;
// Współrzędne geograficzne przy liczbie („Koordynaty punktu: +52 2297 21 0122 (WGS84)”).
const RE_PHONE_FOREIGN_GEO =
  /(?<!\p{L})(?:współrzędn|koordynat|coordinat|szerokoś|długoś|latitud|longitud|wgs|gps|utm)/iu;
// Strefa czasowa przed przesunięciem („UTC +1 2026-11-29 14:00”, „GMT +2”).
const RE_PHONE_FOREIGN_TZ_BEFORE =
  /(?<!\p{L})(?:UTC|GMT|CET|CEST|EET|EEST|BST|EST|EDT|PST|PDT|MSK|stref\p{L}*)[ \t]*$/iu;
const RE_PHONE_FOREIGN_OFFICE_BEFORE =
  /(?<!\p{L})(?:biur(?:o|a|ze|em)|office(?![ \t]+(?:manager|assistant|administrator|clerk|worker|staff))|siedzib\p{L}*|central(?:a|i|ę)|sekretariat\p{L}*|headquarters|HQ|recepcj\p{L}*|reception|infolini\p{L}*|hotline|helpdesk|ambasad\p{L}*|embassy|konsulat\p{L}*|consulate|oddział\p{L}*|branch)(?!\p{L})/iu;
// Osoba w tym samym zdaniu przed numerem („Kontakt do pani Vogt, która pracuje w biurze: +49 …”).
const RE_PHONE_FOREIGN_PERSON_NEAR = new RegExp(
  String.raw`(?<!\p{L})(?:pani|pana|pan|panią|panem|panu|ms|mrs|mr|dr)(?!\p{L})|${PERSON_MASK_SRC}`,
  'iu',
);
// Koniec zdania: kropka, średnik albo wykrzyknik i wielka litera po odstępie. Kropka skrótu („tel. +44”,
// „ul. Długa 5, tel. +44”) nim nie jest, bo za nią stoi cyfra, plus albo mała litera.
const RE_SENTENCE_END = /[.;!?][ \t]+(?=[\p{Lu}„"(])/gu;
/**
 * Bez kotwicy numer musi wyglądać na telefon: plus (nie „00”), co najmniej 10 cyfr razem z kodem kraju,
 * długość z planu numeracji kraju (gdy kraj ma stałą), grupy rozdzielone odstępem albo łącznikiem (bez
 * kropek: „+52.2297 21.0122” to współrzędne), a nie same trójki cyfr, które są zapisem tysięcy
 * („+31 600 412 000”, „+12 345 678 901”). Liczba w komórce tabeli, przy walucie, procencie, po słowie
 * z wyniku finansowego, strefie czasowej, etykiecie identyfikatora albo przy współrzędnych to inna
 * wartość. Z kotwicą („tel.”, „pod numerem”, „phone”) wystarcza 9–15 cyfr (E.164) i brak waluty za
 * numerem.
 */
function maskForeignPhones(ctx: RedactCtx): void {
  // Wzorzec i strażniki czytają cień OCR numeru po prefiksie („+353 87 412 66O3”), a wynik składa się
  // z oryginału: cień ma tę samą długość, więc przesunięcia się zgadzają. Bez cienia maska urywała się
  // na pierwszej literze OCR i zostawiała ogon numeru („[TELEFON]O3”).
  const orig = ctx.text;
  const shadow = foreignOcrShadow(orig);
  const parts: string[] = [];
  let last = 0;
  shadow.replace(
    RE_PHONE_FOREIGN,
    (
      m,
      open: string | undefined,
      head: string,
      rest: string,
      ext: string | undefined,
      offset: number,
      str: string,
    ) => {
      const hit = foreignPhoneAt(ctx, m, open, head, rest, ext, offset, str);
      const end = offset + m.length;
      parts.push(
        orig.slice(last, offset),
        hit ? hit[0] + orig.slice(end - hit[1], end) : orig.slice(offset, end),
      );
      last = offset + m.length;
      return m;
    },
  );
  parts.push(orig.slice(last));
  ctx.text = parts.join('');
}
/**
 * Cień OCR ciągu cyfr zaraz po plusie kraju („+353 87 412 66O3”, „+353 87 214 663O”): O/o jako „0”
 * i l jako „1” tylko w takim ciągu i tylko przy liczbie liter nie większej niż cyfr. Reszta tekstu
 * zostaje znak w znak.
 */
const RE_FOREIGN_OCR_RUN = new RegExp(
  String.raw`(?<=\+[ \t]?)${RE_OCR_DIGIT_CLUSTER.source}`,
  'gu',
);
function foreignOcrShadow(text: string): string {
  if (!text.includes('+') || !RE_HAS_OCR_DIGIT.test(text)) return text;
  return text.replace(RE_FOREIGN_OCR_RUN, (run: string, series: string | undefined) => {
    if (series || !RE_HAS_OCR_DIGIT.test(run)) return run;
    const { ocr, digits } = ocrCounts(run);
    return ocr > 0 && ocr <= digits ? ocrDigits(run) : run;
  });
}
/** Maska numeru zagranicznego w dopasowaniu na cieniu i długość ogona za numerem albo `null`, gdy numer zostaje jawny. */
function foreignPhoneAt(
  ctx: RedactCtx,
  m: string,
  open: string | undefined,
  head: string,
  rest: string,
  ext: string | undefined,
  offset: number,
  str: string,
): [lead: string, tailLen: number] | null {
  const o = open ?? '';
  const cc = head.replace(/\D/g, '').replace(/^00/, '');
  const restAbs = offset + o.length + head.length;
  const cut = foreignPhoneCut(cc, rest, restAbs, str);
  if (!cut) return null;
  // Zakres numerów wewnętrznych („0958/59”) idzie pod maskę razem z numerem, gdy numer kończy ogon.
  const numRest = rest.slice(0, cut.len) + (cut.len === rest.length ? (ext ?? '') : '');
  const tail = m.slice(o.length + head.length + numRest.length);
  const after = str.slice(offset + m.length - tail.length, offset + m.length - tail.length + 16);
  if (/^[.,]\d/.test(after)) return null;
  if (
    RE_PHONE_AMOUNT_AFTER.test(after) ||
    RE_PHONE_ZL_AFTER.test(after) ||
    /^[ \t]*(?:%|°|proc)/.test(after)
  )
    return null;
  const before = str.slice(Math.max(0, offset - 160), offset);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  // Numer biura, centrali albo placówki („Biuro w Berlinie: +49 …”, „Ambasada RP w Londynie, tel.
  // +44 …”) to kontakt instytucji, jawny jak numer urzędu w trybach krajowych. Tylko w tym samym
  // zdaniu tuż przed numerem i bez osoby w nim: „out of the office … My colleague Ms Vogt (+49 …)”
  // i „pani Vogt, która pracuje w biurze: +49 …” to numer osoby, tak jak numer po „mobile:”.
  const near = line.slice(-60);
  let sentenceStart = 0;
  for (const s of near.matchAll(RE_SENTENCE_END)) sentenceStart = (s.index ?? 0) + s[0].length;
  const sentence = near.slice(sentenceStart);
  if (
    RE_PHONE_FOREIGN_OFFICE_BEFORE.test(sentence) &&
    !RE_PHONE_FOREIGN_PERSON_NEAR.test(sentence) &&
    !RE_PHONE_PERSONAL_ANCHOR_BEFORE.test(line)
  )
    return null;
  if (!RE_PHONE_ANCHOR_BEFORE.test(line)) {
    if (!head.startsWith('+') || cut.digits < 10 || numRest.includes('.')) return null;
    if (PHONE_FOREIGN_NSN[cc] && !cut.planned) return null;
    if (!/\d\)?[ \t-]+\(?\d/.test(numRest)) return null;
    // Kształt tysięcy na całej liczbie po plusie: „+12 345 678 901” dzieli się na kod „1” i resztę
    // „2 345 678 901”, w której same trójki nie są widoczne.
    if (/^\d{1,3}(?:[ \t]\d{3})+$/.test((head + numRest).replace(/^\+[ \t]?/, ''))) return null;
    if (RE_PHONE_AMOUNT_BEFORE.test(line.slice(-16)) || /[|\t][ \t]*$/.test(line)) return null;
    if (RE_PHONE_FOREIGN_FINANCE_BEFORE.test(line.slice(-30))) return null;
    if (RE_PHONE_FOREIGN_TZ_BEFORE.test(line) || RE_PHONE_FOREIGN_ID_BEFORE.test(line)) return null;
    if (precededByLegalRef(str, offset) || precededByNonPhoneLabel(str, offset)) return null;
    if (RE_PHONE_FOREIGN_GEO.test(line.slice(-40)) || RE_PHONE_FOREIGN_GEO.test(after)) return null;
  } else if (head.startsWith('00') && precededByLegalRef(str, offset + o.length)) return null;
  ctx.bump('TELEFON');
  const num = head + numRest;
  return [(o && countOf(num, ')') > countOf(num, '(') ? '' : o) + ctx.M.TELEFON, tail.length];
}
/** Numer krajowy z cyframi telefonu (bez „48”, „0048” i zera), do porównania wystąpień. */
const nationalDigits = (d: string): string => (d.length > 9 ? d.slice(-9) : d);
export function passPhone(ctx: RedactCtx): void {
  if (!ctx.on('TELEFON')) return;
  // Numer centrali albo sekretariatu instytucji zostaje jawny pod sentinelem. Raz uznany numer
  // urzędu (np. w nagłówku) zostaje jawny także w kolejnych wystąpieniach („sekretarz szkoły,
  // tel. 58 681 24 07 wew. 21” pod nagłówkiem szkoły z tym samym numerem).
  const office = new Set<string>();
  const officePhone = (str: string, start: number, end: number, num: string): boolean => {
    const d = num.replace(/\D/g, '');
    if (!landlineDigits(d)) return false;
    const key = nationalDigits(d);
    if (office.has(key) || institutionPhoneAt(str, start, end, d, ctx.personProbe)) {
      office.add(key);
      return true;
    }
    return false;
  };
  // Tryb kotwicowy: kotwica + 9 cyfr, także wyliczenie; słowo zostaje, numer idzie pod maskę.
  // Odrzucona kotwica oddaje resztę dopasowania do ponownego skanu, bo wyliczenie za numerem rekordu
  // („Kontakt nr 512 345 678, tel. 22 843 21 09") ma własną kotwicę.
  const anchored = (
    m: string,
    kw: string,
    sep: string,
    nums: string,
    offset: number,
    str: string,
  ): string => {
    if (rejectPhoneNrFiller(kw, sep, str, offset))
      return `${kw}${sep}${nums.replace(RE_PHONE_ANCHORED, anchored)}`;
    // „Pan/Pani" z wyrazem małą literą („Pani sprawa dostępna jest pod numerem …") to nie osoba.
    if (RE_PHONE_PERSON_HEAD_START.test(kw) && !RE_PHONE_PERSON_HEAD.test(kw)) return m;
    // Dopiski w nawiasach poza podziałem: „(dom i praca)” nie jest członem wyliczenia.
    const parts = nums.replace(RE_PHONE_ENUM_NOTE_ANY, ' ').split(RE_PHONE_ENUM_SPLIT);
    if (!parts.every((p) => phoneDigitsValid(p.replace(/\D/g, '')))) return m;
    if (parts.some((p) => RE_PHONE_DATE_SHAPE.test(p))) return m;
    // Waluta za liczbą po „komórce" i „telefoniczne" to kwota (komórka arkusza, pozycja kosztów),
    // a po etykiecie „tel." numer. Waluta przed następną liczbą („603 456 789 zł 30,00") należy do niej.
    // Tak samo po kotwicy z „pod numerem" („dostępny pod numerem … zł" to nie telefon).
    const podAnchor = /[ \t]pod[ \t]/i.test(kw);
    // Po „pod numerem" liczba z rokiem albo krótkim członem za „/" lub „-" to numer dokumentu
    // („… pod numerem 22 379 56 66/2024"). Maska objęłaby tylko część numeru, więc zostaje cały.
    // Pełny drugi numer po „/" („/501 601 701") dalej jest wyliczeniem telefonów.
    if (
      podAnchor &&
      /^[/-]\d{1,4}(?![\d \t-]?\d)/.test(str.slice(offset + m.length, offset + m.length + 8))
    )
      return m;
    // Po „pod numerem" dalsze cyfry za oknem 9 cyfr („… pod numerem 22 123 45 67 89 10") to dłuższy
    // numer rekordu, a 9 cyfr od zera („01 123 45 67") nie ma kierunkowego 12–99 ani prefiksu komórki.
    // Maska objęłaby tylko część numeru albo numer, który telefonem nie jest, więc zostaje cały.
    if (podAnchor && /^[ \t-]?\d/.test(str.slice(offset + m.length, offset + m.length + 2)))
      return m;
    if (podAnchor && parts.some((p) => /^0\d{8}$/.test(p.replace(/\D/g, '')))) return m;
    if (
      /^komór/i.test(kw) ||
      RE_PHONE_KW_WEAK.test(kw) ||
      podAnchor ||
      RE_PHONE_KW_POSSESSIVE.test(kw)
    ) {
      const after = str.slice(offset + m.length, offset + m.length + 16);
      if (
        (RE_PHONE_AMOUNT_AFTER.test(after) || RE_PHONE_ZL_AFTER.test(after)) &&
        !RE_CURRENCY_BEFORE_NUMBER.test(after)
      )
        return m;
    }
    // Każdy człon maskujemy w miejscu, separatory i wypełniacze zostają. Kropka skrótu („, kom. 601…")
    // i wiodące odstępy wracają w `lead` przed maską. Nawias otwierający prefiks („(+48 512 345 678)")
    // zostaje, gdy numer domyka go dopiero za segmentem.
    const base = offset + kw.length + sep.length;
    const out = nums.replace(RE_PHONE_SEGMENT, (seg: string, segOff: number) => {
      let lead = seg.match(/^[\s.]*/)?.[0] ?? '';
      // Nawias zamykający dopisek przy kotwicy („Tel. (kom.) 601…”) zostaje przed maską.
      const close = /^\)[ \t]*/.exec(seg.slice(lead.length));
      if (close && countOf(seg, ')') > countOf(seg, '(')) lead += close[0];
      const start = base + segOff + lead.length;
      if (officePhone(str, start, base + segOff + seg.length, seg.slice(lead.length)))
        return `${lead}${protectSpan(ctx, seg.slice(lead.length))}`;
      ctx.bump('TELEFON');
      const open = seg[lead.length] === '(' && countOf(seg, '(') > countOf(seg, ')');
      return `${lead}${open ? '(' : ''}${ctx.M.TELEFON}`;
    });
    return `${kw}${sep}${out}`;
  };
  ctx.text = ctx.text.replace(RE_PHONE_ANCHORED, anchored);
  // Tryb prefiksowy: +48/0048 razem z zerem „(0)". Nawias oddajemy tylko, gdy numer domyka się sam
  // („(+48 512 345 678)." → „([TELEFON])."). Przy „+" bez strażnika przepisów, bo żaden numer
  // przepisu nie zaczyna się plusem; „00" po „nr" zostaje pod strażnikiem („Zamówienie nr 0048512345678").
  ctx.text = ctx.text.replace(
    RE_PHONE_INTL,
    (m, open: string | undefined, num: string, offset: number) => {
      const o = open ?? '';
      if (!num.startsWith('+') && precededByLegalRef(ctx.text, offset + o.length)) return m;
      if (officePhone(ctx.text, offset + o.length, offset + m.length, num))
        return `${o}${protectSpan(ctx, num)}`;
      ctx.bump('TELEFON');
      const unbalanced = countOf(num, ')') > countOf(num, '(');
      return (unbalanced ? '' : o) + ctx.M.TELEFON;
    },
  );
  maskForeignPhones(ctx);
  // Tryb bez kontekstu; strażniki kwot, identyfikatorów i etykiet nie-telefonu wyżej.
  ctx.text = ctx.text.replace(RE_PHONE_BARE, (m, offset: number) => {
    if (bareKept(ctx.text, offset, m)) return m;
    return officePhone(ctx.text, offset, offset + m.length, m)
      ? protectSpan(ctx, m)
      : ctx.hit('TELEFON');
  });
  bareKept.clear();
}
/**
 * Czy liczba w trybie bez kontekstu zostaje jawna. Strażniki czytają najwyżej 48 znaków przed liczbą
 * (etykieta nie-telefonu) i 16 po niej (waluta).
 */
const bareKept = windowMemo(48, 16, (text, offset, m) => {
  if (precededByLegalRef(text, offset) || precededByNonPhoneLabel(text, offset)) return true;
  // Liczba ze znakiem („Saldo: +31 600 412 000”): numer z kodem kraju wziął już maskForeignPhones,
  // więc to, co zostało za „+CC ”, jest kwotą albo zmianą wartości. Maska wzięłaby tylko ogon.
  if (/(?<![\d+])\+[ \t]?\d{1,3}[ \t]$/.test(text.slice(Math.max(0, offset - 7), offset)))
    return true;
  // Plus tuż przed liczbą, która ma dalszą grupę tysięcy („Odchylenie +123 456 789 012”): maska
  // wzięłaby środek większej liczby ze znakiem.
  if (
    /(?<![\d+])\+$/.test(text.slice(Math.max(0, offset - 2), offset)) &&
    /^[ \t]\d{3}(?!\d)/.test(text.slice(offset + m.length, offset + m.length + 5))
  )
    return true;
  const d = m.replace(/\D/g, '');
  // 800/801 to wyłącznie infolinie firm: nie ma strefy geograficznej ani zakresu komórkowego 80.
  if (d.startsWith('0') || /^80[01]/.test(d)) return true;
  return gluedToIdentifier(text, offset, m.length) || looksLikeAmount(text, offset, m);
});
