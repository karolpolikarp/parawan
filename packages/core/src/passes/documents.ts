// Numery dokumentów z kotwicą: dowód osobisty, paszport, KRS, prawo jazdy, tablica rejestracyjna,
// a także kod pocztowy.
import { REJ_MASK_SRC } from '../charset.js';
import { maskAfterLabel, maskKeepPrefix, type RedactCtx } from '../context.js';
import {
  PLATE_NOT_ACRONYM,
  PLATE_VOIV_LETTERS,
  PLATE_YEAR_ABBR,
  plateYearEndsList,
  RE_PLATE_ACRONYM_HEAD,
  RE_PLATE_YEAR_SHAPE,
} from '../guards/plates.js';
import { type PiiType } from '../types.js';
import { CURRENCY_CODES, precededByLegalRef } from '../guards/numbers.js';
import { isValidDowod } from '../validators.js';
import { institutionPostalAt } from '../guards/institution-address.js';

/** Kod waluty albo jednostki ilości na początku kandydata tablicy to kwota lub liczba sztuk. Bez RUB:
 *  „RUB” może zaczynać tablicę podkarpacką, więc taki kandydat idzie dalej do strażników tablicy. */
const RE_PLATE_CURRENCY_HEAD = new RegExp(
  `^(?:${[...CURRENCY_CODES].filter((c) => c !== 'RUB').join('|')}|SZT|KPL|KOM)(?![A-Z])`,
);
/** Jednostka zaraz po kandydacie („DMC 3500 kg", „150 KM") oznacza parametr. Tylko odstęp poziomy:
 *  jednostka z następnego wiersza nie odbiera maski. „KM Policji/PSP" to komenda, „t.j." skrót. */
const PLATE_NOT_UNIT =
  '(?![ \\t]*(?:kg|t(?!\\.[a-ząćęłńóśźż])|ton\\w*|km|kW|KM(?![ \\t]+(?:Policji|PSP))|mm|cm[3³]?|ccm|zł|PLN|szt)(?![\\wąćęłńóśźż]))';

/** „dokument serii XX nr N": seria musi być wersalikami, flaga „i" służy tylko kotwicy
 *  („DOWÓD OSOBISTY SERIA"). Maska obejmuje serię i numer, „serii" zostaje. */
function maskSeriesNumber(ctx: RedactCtx, re: RegExp, type: PiiType): void {
  ctx.text = ctx.text.replace(re, (m, pre: string, series: string) => {
    if (!/^[A-Z]+$/.test(series)) return m;
    return `${pre}${ctx.hit(type)}`;
  });
}

/**
 * Kotwica dokumentu i numer rozdzielone wtrąceniem: kategorią („prawo jazdy kat. AM, B nr …”),
 * organem wydającym („dowodem osobistym wydanym przez Prezydenta Miasta Krakowa nr …”), datą
 * ważności w nawiasie („paszport (ważny do 2030 r.) nr …”) albo czasownikiem („Prawo jazdy okazał,
 * nr …”). Wtrącenie jest krótkie (do `max` znaków), w jednym zdaniu (bez średnika, końca wiersza
 * i kropki przed nowym zdaniem), bez cyfr poza nawiasem, a numer musi stać po „nr”/„numer”
 * i mieć kształt danego dokumentu. Inny dokument, przepis albo sprawa w wtrąceniu przerywa
 * kotwicę („Prawo jazdy kat. B wydaje starosta, decyzja nr …”).
 */
// Data wydania we wtrąceniu („Prawo jazdy kat. B wydane 12.05.2015 r., nr …”) to jedyne cyfry poza nawiasem.
const DOC_GAP_CHAR = String.raw`(?:[^\n.;\d()]|\.(?![ \t]*\p{Lu}\p{Ll})|\([^()\n]{0,60}\)|(?<!\d)\d{1,2}\.\d{1,2}\.\d{4}(?:[ \t]?r\.)?(?!\d))`;
/** Słowo kotwicy bez względu na wielkość liter. Bez flagi „i”: z nią „\p{Lu}” w strażniku końca zdania łapie też małe litery. */
const ci = (word: string): string =>
  [...word].map((c) => (c.toUpperCase() !== c ? `[${c}${c.toUpperCase()}]` : c)).join('');
const DOC_GAP_LINK = String.raw`(?<!\p{L})(?:(?:${ci('pod')}|${ci('o')})[ \t]+)?(?:${ci('nr')}\.?|${ci('numer')}(?:${ci('ze')}|${ci('em')}|${ci('u')})?)(?!\p{L})[ \t:]*`;
// Inny dokument, przepis albo sprawa we wtrąceniu: „nr” należy wtedy do nich, nie do kotwicy.
const DOC_GAP_OTHER_COMMON = String.raw`decyzj|wyrok|postanowieni|uchwał|faktur|umow|pism(?:o|a|em)(?!\p{L})|wniose?k(?:u|iem)?(?!\p{L})|sygn|spraw(?:a|y|ie|ę)?(?!\p{L})|zaświadcz|zezwoleni|art(?:\.|ykuł)|ust(?:\.|aw)|rozporządz|dz\.|akt(?:u|em)?(?!\p{L})|pesel|nip|regon|tel(?:\.|efon)|kont(?:o|a|em|cie)(?!\p{L})|rachun|kart\p{L}*[ \t]+pobytu|paszport|dow[oó]d|dowod|legitymacj|praw[oaeu]\p{L}*[ \t]+jazdy|pokwitowa|potwierdzeni|protok[oó]ł|mandat|notatk|kwit|zawiadomieni|wezwani|formularz|druk|blankiet|zgłoszeni|zleceni|poli[cs]|rejestracj|ewidencj|egzamin|skierowani|orzeczeni|świadectw|certyfikat|licencj`;
const RE_DOC_GAP_OTHER = new RegExp(
  String.raw`(?<!\p{L})(?:${DOC_GAP_OTHER_COMMON}|rej(?:\.|estr)|krs)`,
  'iu',
);
/** Przy KRS sąd rejestrowy i nazwa rejestru we wtrąceniu należą do kotwicy. */
const RE_DOC_GAP_OTHER_KRS = new RegExp(String.raw`(?<!\p{L})(?:${DOC_GAP_OTHER_COMMON})`, 'iu');
const RE_DOC_GAP_LINK_TAIL = /(?:(?:pod|o)[ \t]+)?(?:nr\.?|numer(?:ze|em|u)?)[ \t:]*$/iu;
// Przepis o dokumencie („ustawy o dowodach osobistych”, „przepisy o prawie jazdy”).
const RE_DOC_LAW_BEFORE =
  /(?<!\p{L})(?:ustaw\p{L}*|przepis\p{L}*|rozporządzeni\p{L}*)[ \t]+o[ \t]*$/iu;
const docGapRe = (anchor: string, value: string, max = 80): RegExp =>
  new RegExp(
    String.raw`(?<!\p{L})(${anchor})(${DOC_GAP_CHAR}{1,${max}}?${DOC_GAP_LINK})(${value})`,
    'gu',
  );
const RE_ID_CARD_GAP = docGapRe(
  String.raw`${ci('dow')}[oóOÓ]${ci('d')}(?:${ci('u')}|${ci('em')}|${ci('zie')})?[ \t]+(?:${ci('osobist')}\p{L}*|${ci('tożsamości')})|${ci('dokument')}\p{L}*[ \t]+${ci('tożsamości')}`,
  String.raw`[A-Z]{3}[ \t-]?\d{6}(?!\d)`,
);
const RE_PASSPORT_GAP = docGapRe(
  String.raw`${ci('paszport')}\p{L}*|${ci('dokument')}\p{L}*[ \t]+${ci('podróży')}`,
  String.raw`[A-Z]{2}[ \t-]?\d{7}(?!\d)`,
);
// Wtrącenie z sądem rejestrowym bywa długie („Krajowego Rejestru Sądowego prowadzonego przez Sąd
// Rejonowy dla …, XI Wydział Gospodarczy, pod numerem …”), ale dziesięć cyfr po „nr” jest jednoznaczne.
const RE_KRS_GAP = docGapRe(
  String.raw`KRS|${ci('krajow')}\p{L}*[ \t]+${ci('rejestr')}\p{L}*[ \t]+${ci('sądow')}\p{L}*`,
  String.raw`\d{10}(?!\d)`,
  120,
);
const RE_DRIVER_LICENSE_GAP = docGapRe(
  String.raw`${ci('praw')}(?:${ci('o')}|${ci('a')}|${ci('em')}|${ci('ie')})[ \t]+${ci('jazdy')}`,
  String.raw`(?=[A-Za-z0-9/-]*\d)[A-Za-z0-9]{4,20}(?:[/-][A-Za-z0-9]{1,6}){0,3}(?![\p{L}\d/-])`,
);
/*
 * „nr” należy do kotwicy dokumentu tylko wtedy, gdy wtrącenie kończy się tym, co opisuje sam dokument:
 * kategorią („kat. AM, B”), organem wydającym wielką literą po „wydan*|prowadzon* przez”, czasownikiem
 * albo imiesłowem z przecinkiem („okazał,”) albo zamkniętym nawiasem. Zwykły rzeczownik tuż przed „nr”
 * („pokój”, „sala”, „stanowisko”, „skrytka”, „symbol”, „budynek”) to numer czegoś innego, zwykle
 * w danych urzędu („Wydział Komunikacji, pokój nr 1011”), więc kotwica się kończy. Lokal albo komórka
 * urzędu w dowolnym miejscu wtrącenia, także wielką literą („…, Pokój nr 1011”, „Kancelaria Ogólna nr
 * 1014”), przerywa kotwicę zawsze, bo numer pokoju ma kształt numeru prawa jazdy.
 */
// „seria i numer” należy do numeru dokumentu
const RE_DOC_GAP_SERIES_TAIL = /(?<!\p{L})seri[aiięą](?:[ \t]+i)?[ \t]*$/iu;
const RE_DOC_GAP_END_CATEGORY =
  /(?<!\p{L})(?:[Kk]at\.?|[Kk]ategori\p{L}*)[ \t]*[A-DT][M1E]?E?(?:[ \t]*(?:,|i|oraz|\+)[ \t]*[A-DT][M1E]?E?|[ \t]*\+[ \t]*E)*[ \t,:]*$/u;
const RE_DOC_GAP_END_PAREN = /\)[ \t,:–-]*$/u;
// Czas przeszły („okazał”, „przedstawiła”, „okazali”), imiesłów przysłówkowy („okazując”) albo
// przymiotnikowy („wydane”, „zatrzymany”, „okazanym”), zawsze z przecinkiem przed „nr”.
const RE_DOC_GAP_END_VERB =
  /(?<!\p{L})(\p{Ll}{2,}(?:[aeiyę]ł|[aeiy]ł[aoy]|[aeiy]li|ąc|wszy|[aeo]n(?:y|a|e|ym|ej)|[ęy]t(?:y|a|e|ym|ej)))[ \t]*,[ \t]*$/u;
// Rzeczowniki o końcówce czasownika albo imiesłowu („wydział, nr”, „strona, nr”).
const RE_DOC_GAP_VERB_NOUN =
  /(?:dział|kanał|materiał|kapitał|sygnał|upał|zapał|stron[ay]|ochron[ay]|zmian[ay]|ścian[ay]|plany|cen[ay]|scen[ay]|ocen[ay])$/u;
// Imiesłów przymiotnikowy („zamknięte”, „przeniesione”) w odróżnieniu od czasu przeszłego („okazał”).
const RE_DOC_GAP_ADJ_PARTICIPLE = /(?:[aeo]n(?:y|a|e|ym|ej)|[ęy]t(?:y|a|e|ym|ej))$/u;
// Granica członu wtrącenia: przecinek, średnik, dwukropek albo myślnik.
const RE_DOC_GAP_CLAUSE_SEP = /[,;:–—]|[ \t]-[ \t]/gu;
// Data wydania za imiesłowem, przed „przez” albo przecinkiem („wydany 12.05.2015 r. przez …”, „wydane 12.05.2015 r., nr …”).
const DOC_GAP_DATE = String.raw`(?:dnia[ \t]+)?\d{1,2}\.\d{1,2}\.\d{4}(?:[ \t]?r\.)?`;
const RE_DOC_GAP_DATE_BEFORE_COMMA = new RegExp(
  String.raw`[ \t]+${DOC_GAP_DATE}(?=[ \t]*,[ \t]*$)`,
  'u',
);
const RE_DOC_GAP_AUTHORITY = new RegExp(
  String.raw`(?<!\p{L})(?:wydan|wystawion|prowadzon)\p{L}*[ \t]+(?:${DOC_GAP_DATE}[ \t]+)?przez[ \t]+(.*)$`,
  'u',
);
const RE_AUTHORITY_TOKEN = /^(?:\p{Lu}[\p{L}-]*\.?|[IVXLC]+|w|we|dla|i|z|ze|na|[–-])$/u;
// Po przecinku organ ciągnie się tylko komórką organu („…, XI Wydział Gospodarczy”, „…, Wydział
// Komunikacji”) albo siedzibą („…, w Gdańsku”). Każda inna fraza po przecinku zaczyna nową rzecz.
const RE_AUTHORITY_NEXT_SEGMENT =
  /^(?:[IVXLC]+[ \t]+)?(?:Wydzia\p{L}*|Oddzia\p{L}*|Departament\p{L}*|Delegatur\p{L}*|Zamiejscow\p{L}*|w|we|z[ \t]+siedzibą)(?!\p{L})/u;
/*
 * Lokal albo komórka urzędu we wtrąceniu („Wydział Komunikacji, Pokój nr 1011”, „stanowisko czasowo
 * zamknięte, nr 1204”, „Kancelaria Ogólna nr 1014”, „okienko nr 12A4”) bez względu na wielkość liter:
 * „nr” należy wtedy do lokalu, nie do dokumentu. Punkt Paszportowy jest organem paszportu.
 */
const RE_DOC_GAP_PLACE = new RegExp(
  String.raw`(?<!\p{L})(?:pok[oó]j\p{L}*|sal(?:a|i|ę|ą|e|ach)|stanowisk\p{L}*|okien\p{L}*|okn(?:o|a|ie|em)|kas(?:a|y|ie|ę|ą)|budyn\p{L}*|gmach\p{L}*|pawilon\p{L}*|referat\p{L}*|sekcj\p{L}*|zesp[oó][lł]\p{L}*|skrytk\p{L}*|skrzyn\p{L}*|załącznik\p{L}*|rozdział\p{L}*|kancelari\p{L}*|biur(?:o|a|ze|em|ach)|punkt(?:u|em|cie|y|ów)?(?![ \t]+paszport)|lokal(?:u|em)?|piętr\p{L}*|parter\p{L}*|gabinet\p{L}*|sekretariat\p{L}*|dziennik\p{L}*|hol(?:u|em)?|korytarz\p{L}*|kabin\p{L}*|boks\p{L}*|sektor\p{L}*|klatk\p{L}*|wejści\p{L}*|bram(?:a|ie|y|ą)|kanał\p{L}*|lini(?:a|i|ę|ą))(?!\p{L})`,
  'iu',
);
// Kraj wydania przymiotnikiem („paszport ukraiński nr …”, „prawo jazdy brytyjskie nr …”): całe
// wtrącenie to jeden przymiotnik na -ski/-cki/-dzki w dowolnym przypadku.
const RE_DOC_GAP_NATIONALITY = /^[ \t]*\p{Ll}{2,}(?:sk|ck|dzk)(?:i|a|ie|iego|iej|im|imi|ą)[ \t]*$/u;
// Kraj wydania w dopełniaczu („paszport Republiki Białorusi nr …”, „Federacji Rosyjskiej”): od
// jednego do trzech wyrazów wielką literą, bez cyfr i interpunkcji. Tylko przy dokumencie o ścisłym
// kształcie numeru (dowód, paszport), bo numer prawa jazdy ma kształt numeru pokoju czy wydziału.
const RE_DOC_GAP_COUNTRY_GEN = /^[ \t]*\p{Lu}\p{Ll}+(?:[ \t]+\p{Lu}\p{Ll}+){0,2}[ \t]*$/u;
function docGapEndsOk(gapWithLink: string, countryWords = false): boolean {
  const g = gapWithLink
    .replace(RE_DOC_GAP_LINK_TAIL, '')
    .replace(RE_DOC_GAP_SERIES_TAIL, '')
    .replace(RE_DOC_GAP_DATE_BEFORE_COMMA, '');
  if (!/\p{L}/u.test(g)) return true;
  if (RE_DOC_GAP_NATIONALITY.test(g) || (countryWords && RE_DOC_GAP_COUNTRY_GEN.test(g)))
    return true;
  if (RE_DOC_GAP_END_PAREN.test(g) || RE_DOC_GAP_END_CATEGORY.test(g)) return true;
  const verb = RE_DOC_GAP_END_VERB.exec(g);
  if (verb && !RE_DOC_GAP_VERB_NOUN.test(verb[1])) {
    // Imiesłów przymiotnikowy opisuje dokument tylko w pierwszym członie wtrącenia („Prawo jazdy
    // zatrzymane, nr …”). Po przecinku albo myślniku opisuje to, co stoi przed nim w tym członie
    // („…, okienko zamknięte, nr 1012”, „– stanowisko tymczasowo przeniesione, nr 1205”).
    if (!RE_DOC_GAP_ADJ_PARTICIPLE.test(verb[1])) return true;
    const before = g.slice(0, verb.index);
    let cut = -1;
    for (const s of before.matchAll(RE_DOC_GAP_CLAUSE_SEP)) cut = (s.index ?? 0) + s[0].length;
    return cut < 0 || before.slice(cut).trim() === '';
  }
  const auth = RE_DOC_GAP_AUTHORITY.exec(g);
  if (!auth) return false;
  const segs = auth[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!segs.length || segs.slice(1).some((s) => !RE_AUTHORITY_NEXT_SEGMENT.test(s))) return false;
  const toks = auth[1].split(/[ \t,]+/).filter(Boolean);
  return (
    toks.length > 0 &&
    /^\p{Lu}/u.test(toks[toks.length - 1]) &&
    toks.every((t) => RE_AUTHORITY_TOKEN.test(t))
  );
}
function maskDocAfterGap(
  ctx: RedactCtx,
  re: RegExp,
  type: PiiType,
  other = RE_DOC_GAP_OTHER,
  countryWords = false,
): void {
  ctx.text = ctx.text.replace(
    re,
    (m, kw: string, gap: string, _v: string, offset: number, str: string) => {
      if (RE_DOC_GAP_PLACE.test(gap)) return m;
      if (!docGapEndsOk(gap, countryWords)) return m;
      if (other.test(gap.replace(RE_DOC_GAP_LINK_TAIL, ''))) return m;
      if (RE_DOC_LAW_BEFORE.test(str.slice(Math.max(0, offset - 30), offset))) return m;
      return `${kw}${gap}${ctx.hit(type)}`;
    },
  );
}

/**
 * Ogólne pole formularza „Seria i numer dokumentu:” (też „… tożsamości”, „Numer dokumentu
 * tożsamości:”) nie mówi, jaki to dokument, więc rodzaj wynika z kształtu wartości: trzy litery
 * i sześć cyfr to dowód, dwie litery i siedem cyfr paszport. Tylko z dwukropkiem i bez innego słowa
 * po „dokumentu” („Seria i numer dokumentu dostawy: WZ1234567” to dokument magazynowy).
 */
const DOC_SERIES_FIELD = String.raw`(?<!\p{L})((?:${ci('seria')}[ \t]+${ci('i')}[ \t]+${ci('numer')}|${ci('numer')}[ \t]+${ci('i')}[ \t]+${ci('seria')})[ \t]+${ci('dokumentu')}(?:[ \t]+${ci('tożsamości')})?|${ci('numer')}[ \t]+${ci('dokumentu')}[ \t]+${ci('tożsamości')})([ \t]*:[ \t]*)`;
const RE_DOC_SERIES_FIELD_ID = new RegExp(
  String.raw`${DOC_SERIES_FIELD}([A-Z]{3}[ -]?\d{6})(?![\p{L}\d])`,
  'gu',
);
const RE_DOC_SERIES_FIELD_PASSPORT = new RegExp(
  String.raw`${DOC_SERIES_FIELD}([A-Z]{2}[ -]?\d{7})(?![\p{L}\d])`,
  'gu',
);

// Dowód osobisty: 3 litery + 6 cyfr.
export function passIdCard(ctx: RedactCtx): void {
  if (!ctx.on('DOWOD')) return;
  maskAfterLabel(ctx, RE_DOC_SERIES_FIELD_ID, 'DOWOD');
  // Seria i numer rozdzielone „nr" albo przecinkiem, jak w aktach notarialnych („dowodem osobistym
  // serii ABA nr 300000"). Osobny przebieg, bo wstawka „nr" w ogólnym wzorcu łapałaby słowa
  // („dowód osobisty wydany pod nr 123456"). Kotwica wymaga „seri…" tuż za dokumentem tożsamości.
  maskSeriesNumber(
    ctx,
    /\b((?:dow[oó]d\w*|legitymacj\w*|dokument\w*\s+tożsamości)(?:\s+(?:osobist\w+|służbow\w+))?\s+seri[aiięą][ \t]+)([A-Za-z]{3}),?[ \t]*(?:(?:nr\.?|numer)[ \t]*)?(\d{6})(?!\d)/gi,
    'DOWOD',
  );
  // Z kontekstem maskujemy nawet przy złej sumie kontrolnej; łączniki także w odmianie
  // („dowodem osobistym serii ABA 123456").
  ctx.text = ctx.text.replace(
    /\b((?:dow[oó]d\w*|dow\.|legitymacj\w*|dokument\w*\s+tożsamości|seria i numer|nr dowodu)(?:\s+(?:osobist\w+|służbow\w+|nr\.?|numer(?:ze|em|u)?|seri[aiięą]|o|i))*[\s:.=-]*)([A-Za-z]{3}[\s-]?\d{6})(?!\d)/gi,
    maskKeepPrefix(ctx, 'DOWOD'),
  );
  // Bez kontekstu tylko z poprawną sumą. Kody walut wyłączone: „PLN 123456" przechodzi sumę co
  // dziesiąty raz, a to kwota.
  ctx.text = ctx.text.replace(/\b([A-Za-z]{3})[\s-]?\d{6}\b/g, (m, letters: string) => {
    if (CURRENCY_CODES.has(letters.toUpperCase())) return m;
    if (!isValidDowod(m)) return m;
    return ctx.hit('DOWOD');
  });
  maskDocAfterGap(ctx, RE_ID_CARD_GAP, 'DOWOD', RE_DOC_GAP_OTHER, true);
}

// Paszport: 2 litery + 7 cyfr, tylko z kontekstem.
export function passPassport(ctx: RedactCtx): void {
  if (!ctx.on('PASZPORT')) return;
  maskAfterLabel(ctx, RE_DOC_SERIES_FIELD_PASSPORT, 'PASZPORT');
  maskSeriesNumber(
    ctx,
    /\b((?:paszport\w*|dokument\w*\s+podróży)\s+seri[aiięą][ \t]+)([A-Za-z]{2}),?[ \t]*(?:(?:nr\.?|numer)[ \t]*)?(\d{7})(?!\d)/gi,
    'PASZPORT',
  );
  maskAfterLabel(
    ctx,
    /\b((?:paszport\w*|dokument\w*\s+podróży|nr\s+paszportu|numer\s+paszportu)(?:\s+(?:nr\.?|numer(?:ze|em|u)?|seri[aiięą]|o|i))*)([\s:.=-]*)([A-Za-z]{2}[\s-]?\d{7})(?!\d)/gi,
    'PASZPORT',
  );
  maskDocAfterGap(ctx, RE_PASSPORT_GAP, 'PASZPORT', RE_DOC_GAP_OTHER, true);
}

// KRS: 10 cyfr, tylko z etykietą, bo numer nie ma publicznej sumy kontrolnej. Etykieta wraca
// w oryginalnym zapisie („krs:"), bo regex ma flagę „i".
export function passKrs(ctx: RedactCtx): void {
  if (!ctx.on('KRS')) return;
  maskAfterLabel(
    ctx,
    /\b(KRS)((?:\s+(?:pod\s+)?(?:nr\.?|numer(?:em)?))?[\s:.=-]*)(\d{10})(?!\d)/gi,
    'KRS',
  );
  maskDocAfterGap(ctx, RE_KRS_GAP, 'KRS', RE_DOC_GAP_OTHER_KRS);
}

// Prawo jazdy: tylko z kontekstem, numer w całości razem z separatorami „/" i „-".
//
// Kategoria to zamknięty zbiór symboli z granicą za nim („AM”, „B1”, „C1E”, „T”), bo dowolne
// „[ABCDEMT]{1,2}\d?” zjadało początek numeru („nr AB12345” dawało „AB1[PRAWO-JAZDY]”). Numer ma
// prawą granicę: dłuższy token (zagraniczny numer w całości, „SMITH803057D99XY”) idzie pod maskę
// cały albo wcale. Dopowiedzenie w nawiasie („Prawo jazdy (brytyjskie): …”) tylko z dwukropkiem
// albo „nr” za nim, bo „Prawo jazdy (kopia) 2 szt.” to opis załącznika.
const DL_CATEGORY = '(?:AM|A1|A2|B1|BE|C1E|C1|CE|D1E|D1|DE|[ABCDT])(?![A-Za-z0-9])';
const DL_VALUE = String.raw`(?=[A-Za-z0-9/-]*\d)[A-Za-z0-9]{4,20}(?:[/-][A-Za-z0-9]{1,6}){0,3}(?![\p{L}\d/-])`;
const RE_DRIVER_LICENSE = new RegExp(
  String.raw`\b((?:(?:nr|numer)\s+)?(?:praw(?:o|a|em|ie)\s+jazdy|driving\s+licen[cs]e|driver'?s\s+licen[cs]e)(?:[ \t]*\([^()\n\d]{1,40}\)(?=[ \t]*(?::|nr|numer|no\.)))?(?::?\s+(?:nr\.?|numer(?:u|ze|em)?|no\.?|number|seri[ai]|kat\.?|kategori[ai]|categor(?:y|ies)|o|${DL_CATEGORY})|[ \t]*,[ \t]*${DL_CATEGORY}|[ \t]*\+[ \t]*(?:E(?![A-Za-z0-9])|${DL_CATEGORY}))*[\s:=.-]*)(${DL_VALUE})`,
  'giu',
);
// Symbol kategorii pisany jest wersalikami. Mała litera po przecinku albo po „prawo jazdy” to wyraz
// zdania („prawo jazdy, a 2019 rok…”, „…jazdy, d…”), więc liczba za nią nie jest numerem dokumentu.
const RE_DL_CATEGORY_TOKEN = /^(?:am|a1|a2|b1|be|c1e|c1|ce|d1e|d1|de|[abcdt])$/i;
const RE_DL_CAT_WORD = /^(?:kat|kategori[ai]|category|categories)$/i;
const RE_DL_NR_WORD = /^(?:nr|numer\p{L}*|no|number)$/iu;
// Rok albo zakres lat („kat. B 2015”, „C1 2019 r.”, „Driving licence 1990-2020”) to data uzyskania
// uprawnienia, a liczba z jednostką („a 3000 zł”, „1500 wniosków”) to nie numer.
const RE_DL_YEAR_VALUE = /^(?:19|20)\d{2}(?:[-/](?:19|20)\d{2})?$/;
const RE_DL_UNIT_AFTER =
  /^[ \t]*(?:zł|PLN|EUR|r\.|rok\p{L}*|lat(?!\p{L})|os[oó]b|szt|wniosk\p{L}*|km)(?!\p{L})/iu;
export function passDriverLicense(ctx: RedactCtx): void {
  if (!ctx.on('PRAWO-JAZDY')) return;
  ctx.text = ctx.text.replace(
    RE_DRIVER_LICENSE,
    (m, pre: string, val: string, offset: number, str: string) => {
      if (RE_DL_YEAR_VALUE.test(val)) return m;
      if (RE_DL_UNIT_AFTER.test(str.slice(offset + m.length, offset + m.length + 12))) return m;
      const toks = pre.split(/[\s,+:=.()-]+/).filter(Boolean);
      // Mała litera po „kat.” albo „kategorii” z kotwicą „nr” dalej („prawo jazdy kat. b nr 04567/09/1234”)
      // to jednoznacznie symbol kategorii zapisany niedbale, a liczba za „nr” to numer dokumentu.
      // Jedno przejście: czy ciąg kategorii stoi za „kat.” i gdzie jest ostatnie „nr” (przedrostek
      // kategorii nie ma górnej granicy, więc cofanie się przy każdym tokenie dawało czas kwadratowy).
      let lastNr = -1;
      for (let i = 0; i < toks.length; i++) if (RE_DL_NR_WORD.test(toks[i])) lastNr = i;
      let afterCatWord = false;
      for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (!RE_DL_CATEGORY_TOKEN.test(t)) {
          afterCatWord = RE_DL_CAT_WORD.test(t);
          continue;
        }
        if (t !== t.toUpperCase() && !(afterCatWord && lastNr > i)) return m;
      }
      return `${pre}${ctx.hit('PRAWO-JAZDY')}`;
    },
  );
  maskDocAfterGap(ctx, RE_DRIVER_LICENSE_GAP, 'PRAWO-JAZDY');
}

// Tablica rejestracyjna: po kotwicy „nr rej."/„tablica", po kotwicy pojazdowej i w wyliczeniu.
//
// Kotwica pojazdowa obsługuje wyliczenia pojazdów bez słowa „rejestracyjny". Po słowie kotwicy nie
// może stać litera („AutoCAD 2024" to program). Kandydat nie ciągnie się przez „-cyfra"/„/cyfra"
// (norma „EN 12195-1", akt „WE 1234/2009"), ale „-litera" wolno, żeby zestaw
// „WGM1234A/WGM5678B" nie wyciekł.
// Po „marki <Marka>" do dwóch członów modelu w tej samej linii („samochodem marki Toyota Yaris WE
// 12345"). Człon modelu to wyraz z małą literą w środku albo token z cyfrą; same wersaliki bez cyfry
// („PN", „ISO") nie są modelem, a ujemny lookahead nie pozwala zjeść samej tablicy. „typu" bierze
// tylko jeden wyraz: „pojazdy typu Euro VI PN 2020" to norma.
const PLATE_MODEL_PART = String.raw`[ \t]+(?![A-Z]{2,3}[\s-]?\d[A-Z0-9]{3,4}\b)(?:[A-ZĄĆĘŁŃÓŚŹŻ](?=[\w-]*[a-ząćęłńóśźż])[\w-]*|(?=[\w-]*\d)[A-Z0-9][\w-]*)`;
// Rdzeń kotwicy z polską końcówką („pojazdów", „przyczepą"), bo „\w" nie obejmuje „ó" ani „ą".
const RE_PLATE_VEHICLE = new RegExp(
  String.raw`\b([Pp]ojazd[a-ząćęłńóśźż]*|[Ss]amoch[oó]d[a-ząćęłńóśźż]*|[Mm]otocykl[a-ząćęłńóśźż]*|[Mm]otorower[a-ząćęłńóśźż]*|[Cc]iągnik[a-ząćęłńóśźż]*|[Pp]rzyczep[a-ząćęłńóśźż]*|[Nn]aczep[a-ząćęłńóśźż]*|[Aa]ut(?:o|a|em|u|om|ami|ach)|[Pp]arking\w*|[Zz]aparkowan\w*|[Tt]rucks?|[Tt]railers?|[Ll]orr(?:y|ies)|[Vv]ehicles?|[Cc]ars?)(?![A-Za-ząćęłńóśźż])((?:\s+(?:o|nr\.?|numerze|siodłow\w+|ciężarow\w+|osobow\w+|dostawcz\w+|specjaln\w+|wolnobieżn\w+))*(?:\s+(?:marki\s+[A-ZĄĆĘŁŃÓŚŹŻ][\w-]*(?:${PLATE_MODEL_PART}){0,2}|typu\s+[A-ZĄĆĘŁŃÓŚŹŻ][\w-]*)(?=[\s:=.-]))?(?:\s+[a-ząćęłńóśźż]{1,15}){0,3}[\s:=.-]*)(${PLATE_NOT_ACRONYM}[A-Z]{2,3}[\s-]?\d[A-Z0-9]{3,4})\b(?![/-]\d)${PLATE_NOT_UNIT}`,
  'g',
);
const RE_PLATE_AFTER_MODEL = new RegExp(
  `(?:^|\\s)marki\\s+[A-ZĄĆĘŁŃÓŚŹŻ][\\w-]*${PLATE_MODEL_PART}`,
);
const PLATE_ITEM = `${PLATE_NOT_ACRONYM}[A-Z]{2,3}[\\s-]?\\d[A-Z0-9]{3,4}`;
// Skan ogona wyliczenia startuje tylko na początku tokenu, nie w środku odrzuconego skrótu.
const RE_PLATE_ITEM_SCAN = new RegExp(`(?<![A-Z])${PLATE_ITEM}`, 'g');
// Trzyliterowe marki pojazdów, które z rocznikiem udają tablicę („KIA 2019", „DAF 2018").
const PLATE_VEHICLE_BRANDS = new Set<string>(
  'KIA DAF SAM MAN BMW FSO FSM GAZ UAZ MAZ ZIL JCB FAW BYD DFM KTM SAF BPW'.split(' '),
);
// Kody typu pojazdu i nadwozia (straż, transport, rolnictwo): z rocznikiem to opis floty.
const PLATE_VEHICLE_TYPE_CODES = new Set<string>(
  'GBA GCB SLR SLB SUV TIR BUS VAN ATV UTV TPV MPV SCD GLM GLB SRT'.split(' '),
);
const RE_PLATE_GAP_PREP =
  /^(?:w|we|do|z|ze|od|na|dla|po|przez|przy|o|u|według|wg|wobec|między|pod|nad|za)$/;
// Kod silnika lub wersji z pojemnością („Golf TDI 1896", „Agrotron TTV 1130") ma kształt powiatu
// z czterema cyframi, ale opisuje pojazd. Wśród nich tylko GTC jest wyróżnikiem (Tczew), który za
// modelem i tak częściej oznacza wersję („Astra GTC").
const RE_PLATE_ENGINE_CODE =
  /^(?:TDI|TSI|FSI|TFS|TCE|TDS|TDE|CDI|CRD|DCI|DTI|DID|HDI|HTP|GTI|GTD|GTE|GTS|GTC|GTR|GDI|CGI|TGI|SDI|ECO|EDC|EVO|TTV|TCI|CVT|DSG|STI|LPG|CNG|ETS)[\s-]?\d{4}$/;
const PLATE_WEEKDAYS = 'pon|wt|śr|czw|pt|sob|nd|ndz';
/** Krótkie wyrazy prozy w kształcie wyróżnika małymi literami („to", „do", „od 2025"). */
const RE_PLATE_SHORT_PL_WORD = new RegExp(
  `^(?:to|od|do|po|za|ze|we|na|co|ok|ta|te|ty|go|ja|mu|mi|ci|tu|np|tj|ma|są|by|aż|że|ani|lub|dla|nad|pod|bez|się|nie|tak|już|też|jak|ten|tym|tej|był|jej|ich|nam|was|${PLATE_WEEKDAYS})$`,
);
const RE_PLATE_WEEKDAY = new RegExp(`^(?:${PLATE_WEEKDAYS})$`, 'i');
const RE_PLATE_VEHICLE_ADJ = /^(?:siodłow|ciężarow|osobow|dostawcz|specjaln|wolnobieżn)\p{Ll}*$/u;
// Rzeczownik pojazdu przed kotwicą „numer rejestracji" („Pojazd o numerze rejestracji …").
const RE_PLATE_VEHICLE_BEFORE =
  /(?<!\p{L})(?:pojazd|samoch[oó]d|aut[aoy]?(?!\p{L})|motocykl|ciągnik|naczep|przyczep)/iu;

export function passPlate(ctx: RedactCtx): void {
  if (!ctx.on('NR-REJESTRACYJNY')) return;
  // Wypełniacze po kotwicy {0,3}, bo przy „*" powtórzone „rejestracyjny rejestracyjny …" dawało
  // czas kwadratowy. Kropka po „nr." i odmienione „numer…" tylko ze skrótem „rej"/„rejestr"/
  // „rejestracyjn…": „nr. rejestru ABC 1234/2020", „numerze rejsu LO 3925" to nie tablica.
  // Separator „|" komórki tabeli tylko w tej samej linii, inaczej kotwica z nagłówka kolumny
  // przeskakuje do kolejnego wiersza. Druga gałąź wartości to układ „WPI KC27" (litera na początku
  // numeru), którego lookahead cyfry w pierwszych 6 znakach nie widzi.
  ctx.text = ctx.text.replace(
    /\b((?:nr\s+rej\w*|nr\.\s*rej(?:estracyjn\w*|estr)?\b|numer\s+rej\w*|numer\w+\s+rej(?:estracyjn\w*|estracj\w*|estr)?\b|rejestracyjn\w*|tablic\w*|registration(?:\s+(?:number|no\.?))?|reg\.\s*no\.?|(?:licen[cs]e|number)\s+plate(?:\s+(?:number|no\.?))?)(?:(?:\.\s*|\s+)(?:nr\.?|numer\w*|pojazdu|poj\.|sam\.|rej\w*|o|pod|to|sprawcy|kierowcy|właściciela|poszkodowanego|samoch[oó]d\w*|naczep\w*|przyczep\w*|ciągnik\w*|motocykl\w*|motorower\w*|aut[aoy]?\b|autobus\w*|autokar\w*|bus[aeuy]?\b|ci[eę][zż]ar[oó]w\w*|osobow\w*|dostawcz\w*|siodłow\w*|tymczasow\w*|indywidualn\w*|zabytkow\w*|wtórn\w*|dotychczasow\w*|now(?:a|e|y|ej|ą|ych|ymi)\b|motocyklow\w*)){0,3}(?:[ \t:=.-]*\|[ \t]*|[\s:=.-]*))((?=[A-Z0-9\s-]{0,5}\d)[A-Z]{2,3}[\s-]?[A-Z0-9]{4,5}|[A-Z]{3}[\s-][A-Z]{2}\d{2})\b/gi,
    (m, pre: string, plate: string, offset: number, str: string) => {
      // Angielska etykieta pola („registration PO 4R718”, „licence plate WE 12345”) jest mocna jak
      // „nr rej.”, ale wyróżnik musi być polski: wersalikami, z literą województwa i bez kodu waluty
      // („registration number GB 12345678” to numer spółki, „registration PLN 12000” opłata).
      if (/^(?:registration|reg\.|licen[cs]e|number)/i.test(pre)) {
        if (
          !/^[A-Z]{2,3}(?![a-z])/.test(plate) ||
          !PLATE_VOIV_LETTERS.includes(plate[0]) ||
          RE_PLATE_CURRENCY_HEAD.test(plate)
        )
          return m;
        return `${pre}${ctx.hit('NR-REJESTRACYJNY')}`;
      }
      // „pod numerem rejestracji RPW 12345/2026" to znak kancelaryjny pisma (EZD): po „rejestracj…"
      // wyróżnik z samymi cyframi i ogonem „/rok". Pojazd tuż przed kotwicą rozstrzyga za tablicą.
      if (
        /rejestracj/i.test(pre) &&
        /^[A-Z]{2,3}[\s-]?\d{4,5}$/i.test(plate) &&
        /^[ \t]*\/[ \t]*\d/.test(str.slice(offset + m.length, offset + m.length + 4)) &&
        !RE_PLATE_VEHICLE_BEFORE.test(str.slice(Math.max(0, offset - 30), offset) + pre)
      )
        return m;
      const hasRej = /rej/i.test(pre);
      const voiv = PLATE_VOIV_LETTERS.includes(plate[0].toUpperCase());
      const upperHead = /^[A-Z]{2,3}(?![a-z])/.test(plate);
      // Flaga „i" służy kotwicy, ale obejmuje też wyróżnik. Po słabych kotwicach „tablic…"
      // i „rejestracyjn…" wyróżnik małymi literami przyjmujemy tylko sklejony („tablica wa12345"),
      // bo „od 2025" to proza. Po „nr rej." stoi wartość pola, więc „nr rej. wa 12345" to tablica.
      const strong = /^(?:nr\.?\s*|numer\p{L}*\s+)rej(?:estracyjn\p{L}*|estr)?(?!\p{L})/iu.test(
        pre,
      );
      // Krótki wyraz prozy („tablice rejestracyjne to 12345 sztuk") nie jest wyróżnikiem, chyba że
      // stoi przed pięcioma cyframi od wielkiej litery albo jako skrót dnia: przyimek w zdaniu pisze
      // się małą literą, rok ma cztery cyfry, więc „Po 12345" to Poznań, a „PT" to Turek.
      const head = plate.split(/[\s-]/)[0];
      const proseWord =
        RE_PLATE_SHORT_PL_WORD.test(head.toLowerCase()) &&
        !((RE_PLATE_WEEKDAY.test(head) || /^[A-Z]/.test(plate)) && /\d{5}$/.test(plate));
      // Po „rejestracyjn…" wolno też małe litery ze spacją, gdy wyróżnik ma literę województwa
      // („tablice rejestracyjne wa 12345").
      const lowerSpacedOk =
        /rejestracyjn/i.test(pre) &&
        /^[A-Za-z][a-z]{1,2}[\s-]\d{4,5}$/.test(plate) &&
        voiv &&
        !proseWord;
      // „nr" nigdy nie jest wyróżnikiem („Tablica nr 12345 wisi przy wejściu").
      if (/^nr\b/i.test(plate) || (!strong && !lowerSpacedOk && !upperHead && /[\s-]/.test(plate)))
        return m;
      // Sama „tablica" bywa ostrzegawcza („Na tablicy UN 1203"), tam skrót techniczny nie jest
      // wyróżnikiem. Przy „nr rej." kotwica wygrywa.
      if (!hasRej && !RE_PLATE_ACRONYM_HEAD.test(plate)) return m;
      // Układ „WPI KC27" tylko wersalikami, z literą województwa i po kotwicy z „rej".
      if (
        /^[A-Za-z]{3}[\s-][A-Za-z]{2}\d{2}$/.test(plate) &&
        !(/^[A-Z]{3}[\s-][A-Z]{2}\d{2}$/.test(plate) && voiv && hasRej)
      )
        return m;
      // Łącznik „o/to/pod" po samej „tablicy" („Tablica o numerze INW 12345") jest słabszy niż
      // etykieta pola, więc wyróżnik musi wyglądać na tablicę. Skrót z rokiem („na tablicy o PIT
      // 2024") to temat ogłoszenia.
      if (
        !hasRej &&
        /(?<!\p{L})(?:o|to|pod)(?!\p{L})/iu.test(pre) &&
        (!(upperHead && voiv) || RE_PLATE_YEAR_SHAPE.test(plate))
      )
        return m;
      return `${pre}${ctx.hit('NR-REJESTRACYJNY')}`;
    },
  );
  ctx.text = ctx.text.replace(
    RE_PLATE_VEHICLE,
    (m, kw: string, sep: string, plate: string, offset: number, str: string) => {
      if (!PLATE_VOIV_LETTERS.includes(plate[0])) return m;
      // Angielska kotwica („truck PO 4R718”, „trailer: PZ 61093”) tylko z tablicą tuż za nią albo za
      // słowem pola tablicy. Inne słowa w środku opisują coś innego niż tablicę („Vehicle category CE
      // 1234”, „car rental agreement no. WE 12345”).
      if (
        /^(?:trucks?|trailers?|lorr(?:y|ies)|vehicles?|cars?)$/i.test(kw) &&
        !/^(?:\s+(?:reg\.?|registration|plates?|number|no\.?|nr\.?))*[\s:=.-]*$/i.test(sep)
      )
        return m;
      // Za członem modelu skrót z czterema cyframi opisuje pojazd: rok („Opel Astra GTC 2015") albo
      // pojemność w pełnych setkach („Skoda Octavia TSI 1400"). Dwie litery z czterema cyframi to
      // w ogóle nie polska tablica („Suzuki V-Strom DL 1000"), a „Ford Transit WPI 1234" zostaje
      // tablicą. Kod silnika z dowolną pojemnością odpada już po samej „marki".
      if (
        /^(?:[A-Z]{2}[\s-]?\d{4}|[A-Z]{3}[\s-]?(?:\d{2}00|(?:19|20)\d{2}))$/.test(plate) &&
        RE_PLATE_AFTER_MODEL.test(sep)
      )
        return m;
      if (RE_PLATE_ENGINE_CODE.test(plate) && /(?:^|\s)marki\s/.test(sep)) return m;
      // Dwie litery z rokiem po kotwicy w liczbie mnogiej, po „dla/według", przed „r." albo przy akcie
      // prawnym („dla pojazdów PN 2020") to norma albo rocznik. Liczba pojedyncza bez takiego kontekstu
      // („Sprawca uciekł samochodem WA 2015") wskazuje konkretny pojazd.
      if (
        /^[A-Z]{2}[\s-]?(?:19|20)\d{2}$/.test(plate) &&
        (/(?:ów|y|ami|ach|om)$/.test(kw) ||
          /(?<!\p{L})(?:dla|według|wg)(?!\p{L})/iu.test(sep) ||
          /^[ \t]*(?:r\.|rok|roku)/.test(str.slice(offset + m.length, offset + m.length + 7)) ||
          /^(?:PN|EN|UE|EU|OC|AC|NW|ISO|IS)/.test(plate) ||
          /(?<!\p{L})(?:dyrektyw|rozporządze|norm|homologacj)\p{L}*/iu.test(
            str.slice(Math.max(0, offset - 40), offset) + kw,
          ))
      )
        return m;
      // Kod waluty albo jednostki z kwotą („Wartość samochodów wynosi PLN 45000").
      if (RE_PLATE_CURRENCY_HEAD.test(plate)) return m;
      // Trzy litery z rokiem: marka z rocznikiem, skrót instytucji, kod silnika, paliwa albo typu
      // pojazdu, rok z „r." za nim, a po dopełniaczu mnogim bez dwukropka proza przetargu („pojazdów
      // marki MAN TGL 2012"). Wykaz z dwukropkiem i liczba pojedyncza („autem WPI 2019") to tablica.
      if (RE_PLATE_YEAR_SHAPE.test(plate) && /^[A-Z]{3}/.test(plate)) {
        if (PLATE_VEHICLE_BRANDS.has(plate.slice(0, 3))) return m;
        if (
          PLATE_YEAR_ABBR.has(plate.slice(0, 3)) ||
          RE_PLATE_ENGINE_CODE.test(plate) ||
          PLATE_VEHICLE_TYPE_CODES.has(plate.slice(0, 3))
        )
          return m;
        if (/^[ \t]*(?:r\.|rok)/.test(str.slice(offset + m.length, offset + m.length + 6)))
          return m;
        if (/(?:ów|^[Aa]ut|[Pp]rzyczep|[Nn]aczep)$/.test(kw) && !sep.includes(':')) return m;
      }
      // Wtrącenie zakończone przyimkiem („Liczba pojazdów według GUS 2023", „Autem do PZU 2020")
      // wskazuje źródło albo instytucję, a skrót z rokiem po kilku wyrazach („z silnikiem TDI 2000")
      // to opis. Przymiotnik typu pojazdu („samochodem ciężarowym KRA 2015") nie jest wtrąceniem.
      const gap = /(?:^|\s)([a-ząćęłńóśźż]{1,15})[\s:=.-]*$/.exec(sep)?.[1];
      if (gap && RE_PLATE_GAP_PREP.test(gap)) return m;
      if (gap && RE_PLATE_YEAR_SHAPE.test(plate) && !RE_PLATE_VEHICLE_ADJ.test(gap)) return m;
      return `${kw}${sep}${ctx.hit('NR-REJESTRACYJNY')}`;
    },
  );
  maskPlateEnumeration(ctx);
}

// Kolejne człony listy po zamaskowanej tablicy dziedziczą kotwicę pierwszego. Listę kończy człon
// z jednostką, skrót techniczny, numer aktu z ukośnikiem („, UE 2016/679") i skrót z rokiem
// („; SN 2020 r. orzekł"); trzyliterowy powiat z rokiem jest jednak tablicą (plateYearEndsList).
// Średnik i ukośnik tylko z odstępami poziomymi, żeby lista nie sięgała do kolejnego akapitu.
const RE_PLATE_ENUM = new RegExp(
  `(${REJ_MASK_SRC})((?:(?:\\s*,\\s*|[ \\t]*[;/][ \\t]*|\\s+oraz\\s+|\\s+i\\s+)${PLATE_ITEM}(?![\\w-]|/\\d)${PLATE_NOT_UNIT})+)`,
  'g',
);
function maskPlateEnumeration(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(RE_PLATE_ENUM, (_m, first: string, tail: string) => {
    let ended = false;
    const maskedTail = tail.replace(RE_PLATE_ITEM_SCAN, (p) => {
      if (ended || plateYearEndsList(p)) {
        ended = true;
        return p;
      }
      if (!PLATE_VOIV_LETTERS.includes(p[0])) return p;
      return ctx.hit('NR-REJESTRACYJNY');
    });
    return `${first}${maskedTail}`;
  });
}

// Kod pocztowy XX-XXX, nie po „art./§" i nie przed walutą czy jednostką: „10-200 PLN", „30-500 osób"
// to zakres liczb. Celowo bez samego „m", bo „00-950 m. st. Warszawa" to kod przed nazwą miasta.
// Litera OCR tuż przed kodem, sama albo za cyfrą („6O2-l18-437”), to część numeru ze skanu; litera
// na końcu wyrazu („Kowal18-437”) kodu nie blokuje.
const RE_POSTAL =
  /(?<![\d-])(?<!(?:\d|(?<!\p{L}))[Ool])\d{2}-\d{3}(?![\d-])(?![ \t]*(?:zł|zl|PLN|EUR|USD|GBP|CHF|gr|tys|mln|%|km|kg|min|godz|szt|sztuk|osób|osoby|dni|lat)(?![\p{L}]))/gu;
export function passPostal(ctx: RedactCtx): void {
  if (!ctx.on('KOD-POCZTOWY')) return;
  ctx.text = ctx.text.replace(RE_POSTAL, (m, offset: number) => {
    if (precededByLegalRef(ctx.text, offset)) return m;
    // Kod pod ulicą siedziby instytucji zostaje razem z jej adresem.
    if (institutionPostalAt(ctx.text, offset, ctx.personProbe)) return m;
    return ctx.hit('KOD-POCZTOWY');
  });
}
