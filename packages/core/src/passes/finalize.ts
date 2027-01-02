// Ostatnia faza: domknięcia masek osób (imię, inicjał, ogon przeniesienia), stabilna numeracja
// etykiet, przywrócenie URL-i i ucieczek JSON, cudzysłowy wokół masek w dokumencie JSON i własne maski.
import {
  foldAscii,
  HOMOGRAPH_SURNAMES,
  isGeoAdjective,
  looksLikeSurname,
  NON_SURNAME_ADJ,
  normalizeSurnameKey,
  surnameBase,
  surnameShaped,
} from '../surnames.js';
import {
  CAP_WORD,
  ESC_WS,
  LIST_BULLET,
  NM_BOUND,
  PERSON_MASK_SRC,
  PL_LO,
  PL_UP,
  RE_CHAR_LU,
} from '../charset.js';
import {
  indexToLetters,
  JSON_ESC_FROM_PUA,
  JSON_ESC_PUA,
  JSON_ESC_PUA_EOL,
  JSON_ESC_TO_PUA,
  lettersToIndex,
  MAIDEN_D_SENTINEL,
  RE_URL_SENTINEL,
  type RedactCtx,
} from '../context.js';
import {
  COLLIDING_NAME_FORMS,
  isFirstNameGenitive,
  isFirstNameLike,
  NOUN_LIKE_FIRST_NAMES,
  NOUN_LIKE_SOFT_FORMS,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import { POLISH_CITIES } from '../dict/places.js';
import { isObliqueSurnameForm, precededByEponym, precededByPatron } from '../guards/eponyms.js';
import { initialsOutsidePerson, listPointOffsets } from '../guards/initial-chain.js';
import {
  cellEndsAt,
  cellStartsBefore,
  DOT_CHAIN,
  dotChainKind,
  INITIAL_START,
  institutionLabelBefore,
  isHonorificP,
  LIST_HEAD_NOT_SURNAME,
  ORG_HEAD_WORDS,
  RE_PERSON_MASK_BEFORE,
  RE_SAINT_WORD_BEFORE,
} from '../guards/person-context.js';
import { LEGAL_ENTITY_WORDS, ROLE_WORDS, TITLE_WORDS } from '../guards/roles.js';
import { MASK } from '../types.js';
import { OCR_NAME_WORD, RE_DECLINED_NOM_SURNAME, RE_NEXT_CAP_WORD_SP } from '../person-patterns.js';
import { escapeRe } from '../util.js';

// Długość kontekstu za wyrazem w RawWordLink.next; linksAt porównuje dokładnie tyle znaków.
const LINK_CTX_LEN = 12;

// Początek wpisu listy lub tabeli przed imieniem kończącym wiersz: wiersz albo komórka (po ; | ⇥ , :),
// opcjonalny punktor, jeden wyraz z wielkiej litery i odstęp lub separator komórki. Tabulator jako
// separator mieści się w „[ \t]+” (w „[ \t]*[;|\t,][ \t]*” ciąg tabulatorów dzielił się kwadratowo).
const RE_LIST_ENTRY_HEAD = new RegExp(
  `(?:^|[;|\\t,:][ \\t]*)${LIST_BULLET}(${CAP_WORD})([ \\t]*[;|,][ \\t]*|[ \\t]+)$`,
);
// Dalszy ciąg zdania za maską w następnym wierszu („…\nKowalski złożył").
const RE_PROSE_TAIL = new RegExp(`^(?:[ \\t]+[${PL_LO}]|[.!?…])`);
/**
 * Czy wyraz otwierający wiersz to nazwisko wpisu „Nazwisko Imię"? Wymaga dowodu: słownik, końcówka
 * nazwiskowa albo homograf. Sam brak imienia i roli nie wystarcza, bo czasowniki podpisu, przyimki
 * i funkcje spoza ROLE_WORDS („Sporządził Jan\nKowalski") nie są nazwiskiem.
 */
function isListEntrySurname(word: string): boolean {
  if (isFirstNameLike(word)) return false;
  return word.split('-').some((part) => {
    const w = part.toLowerCase();
    if (TITLE_WORDS.has(w) || ROLE_WORDS.has(w) || LIST_HEAD_NOT_SURNAME.has(w)) return false;
    if (LEGAL_ENTITY_WORDS.has(w) || NON_SURNAME_ADJ.has(w)) return false;
    return surnameShaped(w) || HOMOGRAPH_SURNAMES.has(w);
  });
}
/**
 * Czy imię `t[start, …)` na końcu wiersza domyka wpis listy w szyku „Nazwisko Imię" („1. Sowa
 * Przemysław")? Wtedy maska w następnym wierszu to inna osoba i wciągnięcie imienia skleiłoby
 * wiersze. Łamanie prozy („Starosta Jan\nWiśniewski przeprowadził") nadal domyka osobę. Wiersz
 * dłuższy niż 80 znaków przed imieniem to proza (to też ogranicza skan wstecz).
 * Zwraca początek nazwiska i separator za nim albo null.
 */
function listEntryHead(
  t: string,
  start: number,
  end: number,
): { at: number; word: string; sep: string } | null {
  let ls = start;
  while (ls > 0 && t[ls - 1] !== '\n') {
    if (start - ls >= 80) return null;
    ls--;
  }
  const mm = RE_LIST_ENTRY_HEAD.exec(t.slice(ls, start));
  if (!mm || !(isListEntrySurname(mm[1]) || geoSurnameBeforeName(mm[1], t, start))) return null;
  if (RE_PROSE_TAIL.test(t.slice(end, end + 40))) return null;
  return { at: start - mm[2].length - mm[1].length, word: mm[1], sep: mm[2] };
}
/**
 * Przymiotnik odmiejscowy na -ski/-ska bywa nazwiskiem („Mazowiecka Anna" w liście świadków). Nie,
 * gdy imię jest też rzeczownikiem („Wielka Nadzieja" to nazwa).
 */
function geoSurnameBeforeName(word: string, t: string, start: number): boolean {
  if (!/(?:sk|ck|dzk)[ia]$/.test(word) || !isGeoAdjective(word)) return false;
  const name = /^\p{L}+/u.exec(t.slice(start, start + 30))?.[0]?.toLowerCase() ?? '';
  return POLISH_FIRST_NAMES.has(name) && !NOUN_LIKE_FIRST_NAMES.has(name);
}
const RE_PERSON_MASK_AT_START = new RegExp(`^(?:${PERSON_MASK_SRC})`);
// W prawo tylko przez jedną spację: kilka spacji to zwykle wyrównanie kolumn, a wyraz za nimi należy
// do następnej.
const RE_MASK_THEN_NAME = new RegExp(
  `(${PERSON_MASK_SRC}) ([${PL_UP}][${PL_LO}]+)(?![${NM_BOUND}-])`,
  'g',
);
const RE_MASK_COMMA_NAME = new RegExp(
  `(${PERSON_MASK_SRC}),[ \\t]*([${PL_UP}][${PL_LO}]+)(?:[ \\t]+([${PL_UP}][${PL_LO}]+))?(?![${NM_BOUND}-])`,
  'g',
);
const RE_MASK_GLUED_NAME = new RegExp(
  `(${PERSON_MASK_SRC})[._]([${PL_UP}][${PL_LO}]+)(?![${NM_BOUND}])`,
  'g',
);
// Kropka bez odstępu („Jan.Kowalski", „C:\Users\Jan.Kowalski") skleja imię z nazwiskiem w loginie
// i katalogu profilu; kropka ze spacją kończy zdanie i nie pasuje. Ucieczka „\t" z JSON-a jak ⇥.
const RE_NAME_BEFORE_MASK = new RegExp(
  `(?<![${NM_BOUND}])([${PL_UP}][${PL_LO}]+)([ \\t\\n_.-]|\\\\${JSON_ESC_TO_PUA.t})(${PERSON_MASK_SRC})`,
  'g',
);
// Jeden inicjał albo ciąg do czterech rozdzielonych spacją („J. K. [..]”). Między inicjałami tylko jedna
// spacja: tabulator albo kilka spacji to granica kolumn („A.⇥J. Nowak”).
const RE_INITIAL_BEFORE_MASK = new RegExp(
  `${INITIAL_START}([${PL_UP}]\\.(?: [${PL_UP}]\\.){0,3})[ \\t]*(${PERSON_MASK_SRC})`,
  'g',
);
// Wyraz z wielkiej litery i jeden odstęp tuż przed inicjałem, który idzie do maski („Jan K. [..]”), albo
// pierwszy człon imienia z łącznikiem („Anna-Maria K. [..]”: „Maria ” i „Anna-”), jak separatory
// w RE_NAME_BEFORE_MASK.
const RE_WORD_BEFORE_INITIAL = new RegExp(`(?<![${NM_BOUND}])[${PL_UP}][${PL_LO}]+[ \\t-]$`);
// Ile takich wyrazów (członów) z rzędu sprawdza ponowione domknięcie imienia („Anna Maria Zofia K. [..]”).
const WORDS_BEFORE_INITIAL = 3;
// Liczba i spacja przed „Maja” („3 Maja K. [..]”): data albo nazwa ulicy, nie imię. Tylko „Maja”, jedyny
// miesiąc wśród imion-rzeczowników („1 Wiktoria K. [..]” to numer na liście i imię), i tylko po spacji:
// liczba przed tabulatorem to kolumna Lp. („3⇥Maja K.⇥Nowak”). Ten sam warunek ma bramka imienia przed
// inicjałem w person-triggers.ts (closeGivenInitialSurname), więc oba miejsca rozstrzygają tak samo.
const RE_DAY_BEFORE = /\d[ \u00a0]+$/;
const dayBeforeMaja = (wl: string, before: string): boolean =>
  wl === 'maja' && RE_DAY_BEFORE.test(before);
// Inicjał nazwiska za maską („Pan [..] K. złożył”, „Pani [..] S.”, „[..] K.-W.”): przebiegi wyzwalaczy
// („Pan”, „Dziecko”, rola) zakrywają samo imię, a litera nazwiska zostawała jawna. Bez dalszego
// inicjału („[..] S.A.”, „[..] J. K. Rowling”) i bez litery, cyfry albo kropki tuż za kropką. Tylko jedna
// spacja jak w RE_MASK_THEN_NAME: tabulator albo kilka spacji to następna kolumna („[..]⇥B.” klasa).
const RE_MASK_THEN_INITIAL = new RegExp(
  `(${PERSON_MASK_SRC}) [${PL_UP}]\\.(?:-[${PL_UP}]\\.)?(?![${NM_BOUND}\\d.]|[ \\t]*[${PL_UP}]\\.)`,
  'g',
);
// Po zwrocie „Pan/Pani” maska stoi na pewno w miejscu osoby, więc inicjał nazwiska w innym zapisie też
// do niej należy: bez kropki przed czasownikiem („Pan [..] K zgłosił”; bez jednoliterowych spójników
// i przyimków w, z, i, a, o, u) i drugi człon nazwiska po łączniku („Pani [..]-N.”). Dwie litery sklejone
// („[..] K.K.”) zostają: tak samo wygląda forma spółki („Pan [..] S.A. nie jest stroną”).
const RE_MASK_THEN_LOOSE_INITIAL = new RegExp(
  `(?<=(?<![${NM_BOUND}])(?:Pan|Pani|Pana|Panu|Panią|Panem)[ \\t]{1,8})(${PERSON_MASK_SRC})` +
    `(?: (?![WZIAOU])[${PL_UP}](?= [${PL_LO}])|-[${PL_UP}]\\.(?![${NM_BOUND}\\d.]))`,
  'g',
);
// Człon sklejony łącznikiem z maską osoby bez odstępu („[..]-N.”, „[..]-Kowalska” z „Anna N.-Kowalska”):
// maska kończy się na inicjale albo nazwisku, więc łącznik przedłuża to samo nazwisko, w każdej roli
// przed maską („Uczennica”, „Wnioskodawczyni”), nie tylko po „Pan/Pani”.
const RE_MASK_GLUED_TAIL = new RegExp(
  `(${PERSON_MASK_SRC})-(?:([${PL_UP}])\\.(?![${NM_BOUND}\\d.])|([${PL_UP}][${PL_LO}]{2,})(?![${NM_BOUND}\\d-]))`,
  'g',
);
const RE_SENTENCE_END_AFTER_INITIAL = /^(?:$|[ \t]*\r?\n|[ \t]+\p{Lu})/u;
const RE_DOT_CHAIN_BEFORE_MASK = new RegExp(`${DOT_CHAIN}[ \\t]*(${PERSON_MASK_SRC})`, 'g');
const RE_MASK_FOREIGN_PARTICLE = new RegExp(
  `(${PERSON_MASK_SRC})[ \\t]+(?:[Vv][ao]n|[Dd]e[rl]|[Dd]ella|[Bb]in|[Tt]er|D[aei]|De[rl]?|El|Al|L[ae])[ \\t]+[${PL_UP}][${PL_LO}]+`,
  'g',
);
const RE_OCR_NAME_BEFORE_MASK = new RegExp(
  `(?<![${PL_UP}${PL_LO}0-9])(${OCR_NAME_WORD})([ \\t\\n_-])(${PERSON_MASK_SRC})`,
  'g',
);
// Imię z homoglifem za maską na końcu wiersza („[..] KaroI⏎"): rekord „Nazwisko Imię" po OCR.
const RE_MASK_THEN_OCR_NAME = new RegExp(
  `(${PERSON_MASK_SRC}) (${OCR_NAME_WORD})(?=[ \\t]*(?:\\r?\\n|$))`,
  'g',
);
const RE_HAS_PL_LO = new RegExp(`[${PL_LO}]`);
/** Imię ze słownika (małymi literami), którym jest wyraz z homoglifem OCR (0, 1, „I" zamiast „l"), albo null. */
function ocrFirstNameForm(w: string): string | null {
  if (w.length < 4) return null;
  const tail = w.slice(1);
  const titlecase = RE_HAS_PL_LO.test(tail);
  const variant = (one: string): string =>
    (
      w[0] + (titlecase ? tail.replace(/I/g, 'l') : tail).replace(/0/g, 'o').replace(/1/g, one)
    ).toLowerCase();
  const l = variant('l');
  if (isFirstNameLike(l)) return l;
  const i = variant('i');
  return isFirstNameLike(i) ? i : null;
}
const RE_ADJ_LINE_HEAD = new RegExp(`^[ \\t]*${LIST_BULLET}(${CAP_WORD})[ \\t]+$`);
const RE_FIRST_NAME_AT_END = new RegExp(`(?<![${PL_UP}${PL_LO}])[${PL_UP}][${PL_LO}]+$`);
/**
 * Wpis listy „Nazwisko Imię" nad maską osoby („Sowa Przemysław\n[OSOBA]") to osobna osoba, a homograf
 * w szyku odwróconym (Sowa, Wilk, Kowal) nie ma innej kotwicy. Od dołu: zamaskowany wpis staje się
 * kotwicą wiersza nad nim, więc cała lista maskuje się w jednym przebiegu (idempotentnie). Komórki
 * CSV/TSV („Sowa;Przemysław") dostają osobne maski tej samej osoby, żeby kolumny się nie przesuwały.
 */
function closeListEntries(ctx: RedactCtx): void {
  if (!ctx.text.includes('\n')) return;
  const lines = ctx.text.split('\n');
  let changed = false;
  for (let i = lines.length - 2; i >= 0; i--) {
    const next = lines[i + 1];
    const mm = RE_PERSON_MASK_AT_START.exec(next);
    if (!mm || RE_PROSE_TAIL.test(next.slice(mm[0].length, mm[0].length + 40))) continue;
    const line = lines[i];
    const nm = RE_FIRST_NAME_AT_END.exec(line);
    if (!nm || !isFirstNameLike(nm[0])) continue;
    // prozę za maską sprawdza warunek wyżej na wierszu i+1, więc koniec „tekstu" to koniec wiersza
    const head = listEntryHead(line, nm.index, line.length);
    if (!head) continue;
    const mask = ctx.personMask(head.word);
    ctx.bump('IMIE');
    const cell = /[;|\t,]/.test(head.sep);
    lines[i] = line.slice(0, head.at) + (cell ? `${mask}${head.sep}${mask}` : mask);
    changed = true;
  }
  if (changed) ctx.text = lines.join('\n');
}

interface RawWordLink {
  prev: string;
  sep: string;
  prev2: string;
  sep2: string;
  prev3: string;
  sep3: string;
  /** Kilka znaków oryginału za wyrazem, do dopasowania wystąpienia, gdy imię się powtarza. */
  next: string;
  // oceny liczone raz na wpis, bo ten sam wpis sprawdza każde wystąpienie imienia
  prevName?: boolean;
  prevOblique?: boolean;
  pair?: boolean;
}
const linkPrevIsName = (l: RawWordLink): boolean => (l.prevName ??= isFirstNameLike(l.prev));
const linkPrevOblique = (l: RawWordLink): boolean =>
  (l.prevOblique ??= isObliqueSurnameForm(l.prev));
/**
 * Czy w oryginale imię stało już tuż za maską („[OSOBA-A], Anna")? Tak jest przy ponownym przebiegu
 * po wyniku: skoro poprzedni zostawił imię poza maską, ten też musi (idempotencja).
 */
const linkAfterMask = (l: RawWordLink): boolean => l.sep[0] === ']';
/**
 * Para „Imię Nazwisko" w tej samej komórce: imię tuż przed nazwiskiem pod maską. Nie, gdy to imię
 * zamyka poprzedni wpis „Nazwisko Imię" („Kowalski Jan Nowak Piotr": „Piotr" należy do Nowaka).
 */
function pairBeforeLink(l: RawWordLink): boolean {
  if (l.pair === undefined) {
    const w3 = l.prev3.toLowerCase();
    l.pair =
      l.sep2 === ' ' &&
      isFirstNameLike(l.prev2) &&
      (l.sep3 !== ' ' ||
        isFirstNameLike(l.prev3) ||
        TITLE_WORDS.has(w3) ||
        ROLE_WORDS.has(w3) ||
        (!surnameBase(l.prev3) && !looksLikeSurname(l.prev3)));
  }
  return l.pair;
}
const RE_RAW_WORD = /\p{L}+/gu;
/**
 * Wyrazy z wielkiej litery oryginalnego wejścia z trzema poprzednimi wyrazami i separatorami.
 * Domknięcia w prawo widzą już tylko maskę i nie wiedzą, czy zastąpiła samo nazwisko („Kowalski Jan
 * Paweł"), parę „Imię Nazwisko" („Zofia Nowak Antoni") czy nazwisko w formie zależnej („Według
 * Nowaka Ewa nie przyszła"). Budowane leniwie, dopiero gdy jest co domykać.
 */
function buildRawWordLinks(raw: string): Map<string, RawWordLink[]> {
  const map = new Map<string, RawWordLink[]>();
  // dosłowne ucieczki JSON „\n/\r/\t" jak odstęp, żeby litera ucieczki nie skleiła się z wyrazem
  const src = raw.replace(/\\[nrt]/g, '  ');
  let p1 = '';
  let p1Sep = '';
  let p2 = '';
  let p2Sep = '';
  let p3 = '';
  let lastEnd = -1;
  for (const mm of src.matchAll(RE_RAW_WORD)) {
    const w = mm[0];
    const at = mm.index ?? 0;
    // długi odstęp i tak nie jest separatorem, który domknięcia rozważają
    const sep = lastEnd < 0 || at - lastEnd > 8 ? '\n\n' : src.slice(lastEnd, at);
    if (p1 && RE_CHAR_LU.test(w[0])) {
      let list = map.get(w);
      if (!list) map.set(w, (list = []));
      const next = src.slice(at + w.length, at + w.length + LINK_CTX_LEN);
      if (list.length < 32)
        list.push({ prev: p1, sep, prev2: p2, sep2: p1Sep, prev3: p3, sep3: p2Sep, next });
    }
    p3 = p2;
    p2Sep = p1Sep;
    p2 = p1;
    p1Sep = sep;
    p1 = w;
    lastEnd = at + w.length;
  }
  return map;
}
const RE_ESC_WS_G = new RegExp(ESC_WS, 'g');
/**
 * Wpisy z oryginału zgodne z tekstem za tym wystąpieniem imienia aż do pierwszej maski, cyfry albo
 * znaku technicznego (te już podmieniono). Gdy imię pada kilka razy, decyduje wpis z tego miejsca.
 * Bez dopasowania zwraca wszystkie wpisy (ostrożnie).
 */
function linksAt(all: RawWordLink[], t: string, end: number): RawWordLink[] {
  if (all.length < 2) return all;
  const cur = t.slice(end, end + LINK_CTX_LEN).replace(RE_ESC_WS_G, '  ');
  const fits = all.filter((l) => {
    for (let i = 0; i < cur.length; i++) {
      const c = cur[i];
      if (c === '[' || (c >= '0' && c <= '9') || c >= '\uE000') return true;
      if (c !== l.next[i]) return false;
    }
    // koniec tekstu za imieniem: w oryginale też musi być koniec
    return cur.length === LINK_CTX_LEN || l.next.length <= cur.length;
  });
  return fits.length ? fits : all;
}
/**
 * Czy imię `form` (małymi literami) za maską to inna osoba? Drugie imię stoi tylko za rekordem
 * „Nazwisko Imię" albo za samym nazwiskiem w mianowniku. Za parą „Imię Nazwisko" to następna osoba
 * („Zofia Nowak Antoni"), za nazwiskiem w formie zależnej podmiot zdania („Według Nowaka Ewa"),
 * a imię w formie zależnej za odmiennym nazwiskiem w mianowniku to dopełnienie („Świadek Kowalski
 * Annę zna"). Nieodmienne nazwisko żeńskie zostaje przy imieniu: „Wezwać Nowak Annę" to jedna osoba.
 */
function nameAfterMaskIsOtherPerson(links: RawWordLink[], form: string): boolean {
  const nominal = POLISH_FIRST_NAMES.has(form);
  return links.some((l) => {
    if (linkAfterMask(l)) return true;
    if (l.sep !== ' ' || linkPrevIsName(l)) return false;
    if (pairBeforeLink(l)) return true;
    // „Stanisława", „Aleksandra" bywają dopełniaczem męskiego imienia i wtedy zgadzają się
    // z nazwiskiem („Wniosek Kowalskiego Stanisława")
    if (linkPrevOblique(l)) return nominal && !isFirstNameGenitive(form);
    return !nominal && RE_DECLINED_NOM_SURNAME.test(l.prev);
  });
}
/**
 * Czy przez nową linię nie wolno dołączyć imienia z końca wiersza do maski na początku następnego?
 * Tak, gdy imię domyka wpis listy („Sowa Przemysław⏎Pawlak Wiesław"), stoi za maską w swoim wierszu
 * („[..];Jan⏎…") albo wiersz to „Przymiotnik Imię" („Wielka Nadzieja"). Inaczej wiersze i pola CSV
 * by się skleiły.
 */
function newlineJoinBlocked(
  t: string,
  offset: number,
  end: number,
  links?: RawWordLink[],
  name?: string,
  raw?: string,
): boolean {
  if (listEntryHead(t, offset, end)) return true;
  // Maska z dwukropkiem na początku wiersza to prefiks mówcy w czacie („… tu Gosia⏎Paweł Król: siema"),
  // więc imię wyżej to inna osoba. Wyjątek: maska zastąpiła samo nazwisko („Jan⏎Kowalski: nie
  // stawił się"), czyli para złamana zawinięciem wiersza.
  if (
    /^[ \t]*:/.test(t.slice(end, end + 4)) &&
    !(name && raw && surnameOnlySpeakerAfter(raw, name))
  )
    return true;
  const maskBefore = RE_PERSON_MASK_BEFORE.exec(t.slice(Math.max(0, offset - 24), offset));
  // Po przecinku albo średniku blokuje tylko maska samego nazwiska („Kowalski;Jan⏎Nowak"). Za całą
  // osobą („Anna Nowak, Jan⏎Kowalski") imię zaczyna następną. Ogniwo musi mieć ten sam separator,
  // żeby „, Jan⏎Wójcik" z innego miejsca nie odblokował komórki CSV.
  const sepHere = maskBefore?.[0].slice(maskBefore[0].indexOf(']') + 1).trim();
  if (
    maskBefore &&
    !(
      /[,;|]/.test(maskBefore[0].slice(-4)) &&
      links?.some(
        (l) =>
          /^[ \t]*[,;][ \t]*$/.test(l.sep) &&
          l.sep.trim() === sepHere &&
          (linkPrevIsName(l) || pairBeforeLink(l)),
      )
    )
  )
    return true;
  const adj = RE_ADJ_LINE_HEAD.exec(t.slice(t.lastIndexOf('\n', offset - 1) + 1, offset))?.[1];
  return !!adj && isGeoAdjective(adj);
}
/** Czy w oryginale za imieniem `name` w następnym wierszu stoi samo nazwisko z dwukropkiem
 *  („Jan⏎Kowalski: …")? Wyraz przed dwukropkiem nie może być imieniem („Anna⏎Piotr: …" to dwie osoby). */
function surnameOnlySpeakerAfter(raw: string, name: string): boolean {
  const re = new RegExp(
    String.raw`(?<!\p{L})${escapeRe(name)}[ \t]*\r?\n[ \t]*(\p{Lu}[\p{L}'’-]*)[ \t]*:`,
    'gu',
  );
  for (const mm of raw.matchAll(re))
    if (!isFirstNameLike(mm[1]) && (!!surnameBase(mm[1]) || looksLikeSurname(mm[1]))) return true;
  return false;
}
/** Czy komórkę „Nazwisko,Imię" wydziela separator inny niż przecinek (średnik, „|", ⇥, cudzysłów,
 *  znacznik)? W samym wierszu „Nazwisko,Imię⏎Kowalski,Jan" przecinek rozdziela dwie kolumny CSV. */
function cellDelimitedNotByComma(t: string, start: number, end: number): boolean {
  let i = start - 1;
  while (i >= 0 && t[i] === ' ') i--;
  if (i >= 0 && /[;|\t"'„“(<>]/.test(t[i])) return true;
  let j = end;
  while (t[j] === ' ') j++;
  return j < t.length && /[;|\t"'”)<>]/.test(t[j]);
}

const RE_MASK_HYPHEN_TAIL = new RegExp(
  `(${PERSON_MASK_SRC}|${escapeRe(MASK.MIEJSCOWOSC)})-\\r?\\n[ \\t]*([${PL_LO}]{2,14}|[${PL_UP}]{2,14})(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
const RE_ADMIN_UNIT_WORD =
  /^(?:powiat\p{Ll}*|gmin\p{Ll}*|gm|woj|województw\p{Ll}*|wieś|wsi|miasto|miasta|poczta|osiedle|sołectwo|obręb|dzielnica|kod|ul|ulica|tel|kraj)$/u;
// Wyrazy przeniesione do następnego wiersza: ogon (małymi literami) → początki sprzed łącznika.
// Maska zastąpiła już początek w `text`, więc o całym wyrazie rozstrzyga oryginał.
const RE_RAW_HYPHEN_SPLIT = new RegExp(
  `([${PL_UP}${PL_LO}]+)-\\r?\\n[ \\t]*([${PL_LO}]{2,14}|[${PL_UP}]{2,14})(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
function rawHyphenHeads(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of raw.matchAll(RE_RAW_HYPHEN_SPLIT)) {
    const k = r[2].toLowerCase();
    const list = out.get(k);
    if (list) list.push(r[1].toLowerCase());
    else out.set(k, [r[1].toLowerCase()]);
  }
  return out;
}
/** Wpisy oryginału dla wyrazu; indeks budowany leniwie przy pierwszym użyciu, wspólny dla kroków. */
type RawLinksLookup = (w: string) => RawWordLink[];

/**
 * Domknięcie w prawo: imię za maską w szyku „Nazwisko Imię" („Pozwany Kowalski Jan Paweł"). Tylko
 * przez spację, bo ⇥ zaczyna kolumnę, a nowa linia następny wpis. Idzie przed domknięciem w lewo,
 * inaczej osierocone imię z końca wiersza trafiłoby do maski z następnego wiersza.
 */
function closeNameAfterMask(ctx: RedactCtx, rawLinks: RawLinksLookup): void {
  for (let pass = 0; pass < 2; pass++) {
    ctx.text = ctx.text.replace(
      RE_MASK_THEN_NAME,
      (m, mask: string, w: string, offset: number, t: string) => {
        const wl = w.toLowerCase();
        if (
          !isFirstNameLike(w) ||
          LEGAL_ENTITY_WORDS.has(wl) ||
          TITLE_WORDS.has(wl) ||
          ROLE_WORDS.has(wl)
        )
          return m;
        // za imieniem zaczyna się inna nazwa własna („[..] Lech Poznań", „[..] Jana Pawła II 5")
        const after = t.slice(offset + m.length, offset + m.length + 40);
        const next = RE_NEXT_CAP_WORD_SP.exec(after)?.[1];
        if (next && !isFirstNameLike(next)) return m;
        // imię przed kolejną maską należy do następnej osoby (kolumny wyrównane spacjami)
        if (RE_PERSON_MASK_AT_START.test(after.replace(/^ +/, ''))) return m;
        // „Maja" przed liczbą to miesiąc („… Maja 2024 r.")
        if (wl === 'maja' && /^[ \t]+\d/.test(after)) return m;
        if (nameAfterMaskIsOtherPerson(linksAt(rawLinks(w), t, offset + m.length), wl)) return m;
        return mask;
      },
    );
  }
}
/**
 * Domknięcie przez przecinek tylko w rekordzie, gdy maska otwiera komórkę, a imię ją zamyka
 * („<osoba>[..], Jan</osoba>"). W prozie i za parą „Imię Nazwisko" („Rodzice: Jan Kowalski, Anna")
 * to druga osoba. Przecinek bez odstępu tylko w komórce wydzielonej innym separatorem, bo
 * „Kowalski,Jan" w CSV to dwie kolumny.
 */
function closeNameAfterMaskComma(ctx: RedactCtx, rawLinks: RawLinksLookup): void {
  ctx.text = ctx.text.replace(
    RE_MASK_COMMA_NAME,
    (m, mask: string, a: string, b: string | undefined, offset: number, t: string) => {
      if (
        !POLISH_FIRST_NAMES.has(a.toLowerCase()) ||
        (b && !POLISH_FIRST_NAMES.has(b.toLowerCase()))
      )
        return m;
      if (institutionLabelBefore(t, offset)) return m;
      if (!cellStartsBefore(t, offset) || !cellEndsAt(t, offset + m.length)) return m;
      if (
        !/[ \t]/.test(m[mask.length + 1] ?? '') &&
        !cellDelimitedNotByComma(t, offset, offset + m.length)
      )
        return m;
      const commaLinks = linksAt(rawLinks(a), t, offset + m.indexOf(a, mask.length) + a.length);
      if (
        commaLinks.some(
          (l) => linkAfterMask(l) || (l.sep[0] === ',' && (linkPrevIsName(l) || pairBeforeLink(l))),
        )
      )
        return m;
      return mask;
    },
  );
}
/**
 * Domknięcie w lewo: imię tuż przed maską. Nowa linia obejmuje „Jan\nWiśniewski", a bramka
 * isFirstNameLike chroni „protokół\n[OSOBA]". Dwa przebiegi, bo wciągnięte imię odsłania kolejne.
 * Z `only` to ponowienie po wchłonięciu inicjału („Jan K. [..]” → „Jan [..]”): tylko wyrazy, które
 * stały tuż przed wchłoniętym inicjałem (klucz: wyraz z odstępem za nim), nic poza nimi, i po jednym
 * przebiegu na każdy z nich (do trzech imion, „Anna Maria Zofia K. [..]”).
 */
function closeNameBeforeMask(ctx: RedactCtx, rawLinks: RawLinksLookup, only?: Set<string>): void {
  for (let pass = 0; pass < (only ? WORDS_BEFORE_INITIAL : 2); pass++) {
    ctx.text = ctx.text.replace(
      RE_NAME_BEFORE_MASK,
      (m, w: string, sep: string, mask: string, offset: number, t: string) => {
        if (only && !only.has(w + sep)) return m;
        // forma imienia, która jest też słowem pospolitym („od Marka [..]", „od Ani [..]"), tylko przez
        // spację; „Ani" dodatkowo w środku zdania (przed nim mały wyraz)
        const wl = w.toLowerCase();
        const colliding =
          COLLIDING_NAME_FORMS.has(wl) &&
          sep === ' ' &&
          (wl !== 'ani' || /\p{Ll}[ \t]+$/u.test(t.slice(Math.max(0, offset - 3), offset)));
        if (!colliding && !isFirstNameLike(w)) return m;
        // kropka bez odstępu bywa końcem zdania („z Janem.Kowalski odpisał"); login ma imię w mianowniku
        if (sep === '.' && !POLISH_FIRST_NAMES.has(wl)) return m;
        // patron w dopełniaczu przed osobą („parafii św. Józefa [OSOBA]")
        if (isFirstNameGenitive(wl) && precededByPatron(t, offset)) return m;
        const pre = t.slice(Math.max(0, offset - 24), offset);
        if (RE_SAINT_WORD_BEFORE.test(pre)) return m;
        // sam wpis listy maskuje closeListEntries niżej
        if (
          sep === '\n' &&
          newlineJoinBlocked(
            t,
            offset,
            offset + m.length,
            linksAt(rawLinks(w), t, offset + w.length),
            w,
            ctx.raw,
          )
        )
          return m;
        // „3 Maja K. [..]”: data albo nazwa ulicy, więc po wchłonięciu inicjału imię nie dochodzi do
        // maski. Bez `only` tylko w ponownym przebiegu na wyniku (ten sam zapis stał już w wejściu):
        // „3 Maja [..]” zostaje jak w pierwszym przebiegu, a poza tym domknięcie bez inicjału
        // rozstrzyga jak przed zmianą („Pokój 3 Maja [..]” z maską całego „K. Wilk”).
        if (dayBeforeMaja(wl, pre) && (only || ctx.raw.includes(m))) return m;
        // Patron ulicy, placu albo obiektu z inicjałem drugiego imienia („Plac Jana K. [..]”): bez
        // inicjału taka para zostaje jawna, więc maska samego nazwiska nie rozszerza się na imię.
        if (only && precededByEponym(t, offset)) return m;
        // imię w sąsiedniej komórce TSV: własna maska, kolumna zostaje (patrz maskCells)
        return sep === '\t' ? `${mask}\t${mask}` : mask;
      },
    );
  }
}
/**
 * Imię doklejone za maską kropką albo podkreśleniem („Kowalski_Jan" w nazwach katalogów i kont).
 * Spację obsługuje szyk odwrócony w passPersonPairs, a łącznik należy do nazwiska dwuczłonowego.
 * Przy kropce, jak w lewo, tylko imię w mianowniku za nazwiskiem w mianowniku: „z Kowalskim.Marek
 * potwierdził" to koniec zdania bez spacji.
 */
function closeGluedNameAfterMask(ctx: RedactCtx, rawLinks: RawLinksLookup): void {
  ctx.text = ctx.text.replace(
    RE_MASK_GLUED_NAME,
    (m, mask: string, w: string, offset: number, t: string) => {
      if (!isFirstNameLike(w)) return m;
      if (m[mask.length] === '.') {
        if (!POLISH_FIRST_NAMES.has(w.toLowerCase())) return m;
        const glued = linksAt(rawLinks(w), t, offset + m.length);
        if (
          glued.some(
            (l) =>
              linkAfterMask(l) ||
              (l.sep === '.' && (linkPrevOblique(l) || linkPrevIsName(l) || pairBeforeLink(l))),
          )
        )
          return m;
      }
      return mask;
    },
  );
}
/**
 * Ogon wyrazu przeniesionego za maską („Barbary Wojciechow-⏎skiej", „Warsza-⏎wa"). Myślnik na końcu
 * wiersza bywa też pauzą („Jan Kowalski-⏎kierownik"), więc ogon dołącza tylko wtedy, gdy początek
 * z oryginału razem z nim daje nazwisko albo miasto, a sam początek nie jest już pełną nazwą.
 * Miasto tylko z ogonem małymi literami.
 */
function joinHyphenatedTailAfterMask(ctx: RedactCtx): void {
  if (!ctx.text.includes('-\n') && !ctx.text.includes('-\r\n')) return;
  let heads: Map<string, string[]> | undefined;
  ctx.text = ctx.text.replace(RE_MASK_HYPHEN_TAIL, (m, mask: string, tail: string) => {
    if (mask === MASK.MIEJSCOWOSC && tail !== tail.toLowerCase()) return m;
    const lo = tail.toLowerCase();
    const ok = ((heads ??= rawHyphenHeads(ctx.raw)).get(lo) ?? []).some((h) => {
      const joined = h + lo;
      // etykieta jednostki w następnym wierszu („Halinów-⏎powiat miński") to nie ogon nazwy
      if (mask === MASK.MIEJSCOWOSC)
        return POLISH_CITIES.has(joined) || (!POLISH_CITIES.has(h) && !RE_ADMIN_UNIT_WORD.test(lo));
      return !!surnameBase(joined) || (looksLikeSurname(joined) && !surnameBase(h));
    });
    return ok ? mask : m;
  });
}
/**
 * Imię z homoglifem OCR przy masce („J0anna [..]", „KaroI [..]"), którego nie przepuszcza bramka
 * słownika. Najpierw w prawo na końcu wiersza („Nowak KaroI⏎Jan Kowalski"), potem w lewo ze
 * strażnikami nowej linii, żeby imię z końca wiersza nie trafiło do osoby z następnego.
 */
function closeOcrNamesAroundMask(ctx: RedactCtx, rawLinks: RawLinksLookup): void {
  ctx.text = ctx.text.replace(
    RE_MASK_THEN_OCR_NAME,
    (m, mask: string, w: string, offset: number, t: string) => {
      const form = ocrFirstNameForm(w);
      if (!form) return m;
      const key = /^\p{L}+/u.exec(w)?.[0] ?? w;
      return nameAfterMaskIsOtherPerson(linksAt(rawLinks(key), t, offset + m.length), form)
        ? m
        : mask;
    },
  );
  ctx.text = ctx.text.replace(
    RE_OCR_NAME_BEFORE_MASK,
    (m, w: string, sep: string, mask: string, offset: number, t: string) => {
      if (!ocrFirstNameForm(w)) return m;
      if (sep === '\n' && newlineJoinBlocked(t, offset, offset + m.length)) return m;
      return mask;
    },
  );
}
const SOFT_NAMES_CAP = [...NOUN_LIKE_SOFT_FORMS].map((n) => `${n[0].toUpperCase()}${n.slice(1)} `);
/**
 * Inicjały i cząstki obcych nazwisk przy masce; znacznik „z d." wraca między inicjałem a łańcuchem inicjałów.
 * Zwraca wyrazy (z odstępem za nimi), które stały tuż przed inicjałem wchłoniętym do maski: po „Jan K.
 * [..]” zostaje „Jan [..]” i tylko te wyrazy sprawdza ponowione domknięcie imienia w finalizePersons.
 */
function absorbInitialsAndParticles(ctx: RedactCtx): Set<string> {
  const exposed = new Set<string>();
  // do WORDS_BEFORE_INITIAL wyrazów („Jan Kazimierz K. [..]”), tyle ile obiegów ponowionego domknięcia
  const noteWordsBefore = (t: string, at: number): void => {
    let end = at;
    for (let k = 0; k < WORDS_BEFORE_INITIAL; k++) {
      const from = Math.max(0, end - 40);
      const w = RE_WORD_BEFORE_INITIAL.exec(t.slice(from, end));
      // wyraz ucięty brzegiem okna nie ma sprawdzonej lewej granicy
      if (!w || (w.index === 0 && from > 0)) return;
      exposed.add(w[0]);
      end -= w[0].length;
    }
  };
  const softNames = SOFT_NAMES_CAP.filter((n) => ctx.raw.includes(n));
  let points: Set<number> | undefined;
  // Inicjał imienia przed maską („mec. J. [OSOBA-B]"), także kilka ze spacją („J. K. [OSOBA-B]”).
  ctx.text = ctx.text.replace(
    RE_INITIAL_BEFORE_MASK,
    (m, chain: string, mask: string, offset: number, t: string) => {
      if (chain.length > 2) {
        if (ctx.raw.includes(m)) return m; // ponowny przebieg, jak niżej
        const letters = chain.replace(/[. ]/g, '');
        const kept = initialsOutsidePerson(
          t,
          offset,
          letters,
          () => (points ??= listPointOffsets(t)),
        );
        if (kept) return `${chain.slice(0, 3 * kept)}${mask}`;
        noteWordsBefore(t, offset);
        return mask;
      }
      // na początku wiersza to punkt wyliczenia („A. Jan Kowalski zeznał"); ucieczka „\n" w JSON-ie
      // (znak PUA z passProtectJsonEscapes) też zaczyna wiersz
      let i = offset - 1;
      while (i >= 0 && (t[i] === ' ' || t[i] === '\t')) i--;
      if (i < 0 || t[i] === '\n' || (JSON_ESC_PUA_EOL.includes(t[i]) && t[i - 1] === '\\'))
        return m;
      // „Sp. J." / „Sp. K." to forma prawna spółki
      if (/(?<!\p{L})[Ss][Pp]\.$/u.test(t.slice(Math.max(0, i - 3), i + 1))) return m;
      if (isHonorificP(t, offset)) return m; // „Sz. P. [OSOBA-A]": „P." to „Pan"
      // Litera przed maską stała już w wejściu (ponowny przebieg na wyniku: „na klatce B. [IMIĘ I
      // NAZWISKO]”, gdzie pierwszy przebieg zakrył tylko „P. Rogala”): rozstrzygnięcie pierwszego
      // przebiegu zostaje, inaczej wynik nie byłby idempotentny.
      if (ctx.raw.includes(m)) return m;
      // „pkt B. Mai Nowak”: litera przed imieniem w dopełniaczu to punkt, a nie inicjał
      const lead = `${/\S*[ \t]*$/.exec(t.slice(Math.max(0, offset - 20), offset))?.[0] ?? ''}${m[0]}. `;
      if (softNames.some((n) => ctx.raw.includes(`${lead}${n}`))) return m;
      noteWordsBefore(t, offset);
      return mask;
    },
  );
  // Znacznik „z d." z passPersonMaidenAfterMask wraca dopiero po inicjałach, żeby „D." nie poszło do maski.
  if (ctx.text.includes(MAIDEN_D_SENTINEL)) ctx.text = ctx.text.split(MAIDEN_D_SENTINEL).join('D');
  // Łańcuch inicjałów przed maską („J.K. [OSOBA-A]"); skróty (P.S., S.A.) rozstrzyga dotChainKind.
  ctx.text = ctx.text.replace(
    RE_DOT_CHAIN_BEFORE_MASK,
    (m, head: string, ini: string, mask: string, offset: number, t: string) => {
      const kind = dotChainKind(head, ini);
      if (kind === 'absorb') {
        noteWordsBefore(t, offset);
        return mask;
      }
      if (kind === 'keepTitle') return `${head}${mask}`;
      return m;
    },
  );
  // Inicjał nazwiska za maską; kropka zostaje, gdy kończyła też zdanie.
  ctx.text = ctx.text.replace(
    RE_MASK_THEN_INITIAL,
    (m, mask: string, offset: number, t: string) => {
      const end = offset + m.length;
      return RE_SENTENCE_END_AFTER_INITIAL.test(t.slice(end, end + 3)) ? `${mask}.` : mask;
    },
  );
  ctx.text = ctx.text.replace(
    RE_MASK_THEN_LOOSE_INITIAL,
    (m, mask: string, offset: number, t: string) => {
      const end = offset + m.length;
      return m.endsWith('.') && RE_SENTENCE_END_AFTER_INITIAL.test(t.slice(end, end + 3))
        ? `${mask}.`
        : mask;
    },
  );
  ctx.text = ctx.text.replace(
    RE_MASK_GLUED_TAIL,
    (
      m,
      mask: string,
      ini: string | undefined,
      word: string | undefined,
      offset: number,
      t: string,
    ) => {
      if (word && !surnameBase(word) && !looksLikeSurname(word)) return m;
      const end = offset + m.length;
      return ini && RE_SENTENCE_END_AFTER_INITIAL.test(t.slice(end, end + 3)) ? `${mask}.` : mask;
    },
  );
  // Cząstka obcego nazwiska wieloczłonowego („[OSOBA-F] Van Anh").
  ctx.text = ctx.text.replace(RE_MASK_FOREIGN_PARTICLE, '$1');
  return exposed;
}
/** Etykiety osób według kolejności pierwszego wystąpienia, dopiero gdy żadna maska już nie powstanie. */
function relabelPersons(ctx: RedactCtx): void {
  const labels = new Map<string, string>();
  for (const mm of ctx.text.matchAll(/\[OSOBA-([A-Z]+)\]/g))
    if (!labels.has(mm[1])) labels.set(mm[1], indexToLetters(labels.size));
  ctx.text = ctx.text.replace(/\[OSOBA-([A-Z]+)\]/g, (_m, l: string) => `[OSOBA-${labels.get(l)}]`);
}
// Nazwa firmy osoby fizycznej z wersalików z łącznikiem („LIS-BUD”, „JABŁOŃS-TRANS”, po OCR także
// „NOWAK - POL”). Do trzech członów, bez cyfr, żeby „COVID-19” czy „PN-EN” z numerem normy nie pasowały.
// Opcjonalny cudzysłów wokół nazwy („pod firmą „KOWAL-BUD” Jan Kowalski”). Między nazwą a maską osoby
// tylko spacje: tabulator to granica kolumn w tabeli, a nazwa z jednej kolumny nie należy do drugiej.
const FIRM_SEP = / ?- ?/;
const FIRM_TOKEN = `(?<![${NM_BOUND}0-9-])([${PL_UP}]{2,}(?: ?- ?[${PL_UP}]{2,}){1,2})(?![${NM_BOUND}0-9-])`;
const RE_FIRM_TOKEN = new RegExp(`([„"«]?)${FIRM_TOKEN}([”"»]?)(?:( +)(${PERSON_MASK_SRC}))?`, 'g');
// Kotwica firmy przed nazwą: „pod firmą”, „pod nazwą”, „Firma:”, „firma/firmy/firmie/firmą”, także
// z przełamaniem wiersza za nią. Sama kotwica nigdy nie wystarcza: pierwszy człon nazwy musi być
// nazwiskiem zakrytej osoby.
const RE_FIRM_ANCHOR_BEFORE =
  /(?:(?<!\p{L})pod[ \t]+(?:firmą|nazwą)(?:[ \t]*:)?|(?<!\p{L})firm(?:a|ą|ie|y)(?:[ \t]*:)?)[ \t]*(?:\r?\n[ \t]*)?$/iu;
// Typowe człony branżowe w nazwach firm jednoosobowych („LIS-BUD”, „JABŁOŃS-TRANS”, „POLAK-POL”), także
// w odmianie („LIS-BUDU”, „LIS-BUDEM”, „LIS-BUDZIE”). Bez kotwicy firmy tylko taki ostatni człon
// odróżnia nazwę firmy od zwykłego zapisu wersalikami, w którym pierwszy człon przypadkiem równa się
// nazwisku („RAK-JELITA”, „MAJ-CZERWIEC”, „WILK-ŁĄKA”, „NOWAK-KIEROWNIK”).
const FIRM_TRADE_WORDS =
  'BUD|BUDEX|BUDMEX|TRANS|TRANSPORT|SPED|POL|POLEX|MED|MEDIC|MET|METAL|STAL|STOL|DREW|DREX|SERWIS|SERVICE|HANDEL|EXPORT|IMPORT|IMPEX|EX|AUTO|MOTO|CAR|CARS|GAZ|TERM|TERMO|ELEKTRO|ELEKTRYK|ENERGO|INSTAL|DACH|DOM|PLAST|TECH|TECHNIK|SYSTEM|KOMP|NET|SOFT|MAX|LUX|PRINT|FARM|FARMA|AGRO|EKO|GRAF|FOTO|DENT|OPTYK|MEBLE|MEBEL|OKNA|PAK|LOG|TRADE|GROUP|PROJEKT|GEO|KONSULT|CONSULTING|LEX|TAX';
const RE_FIRM_TRADE_LAST = new RegExp(
  `(?:^|-)(?:${FIRM_TRADE_WORDS})(?:U|EM|OWI|IE|ZIE|A|Y|ACH|AMI|OM|ÓW)?$`,
  'u',
);
const RE_FIRM_TRADE_WORD = new RegExp(
  `^(?:${FIRM_TRADE_WORDS})(?:U|EM|OWI|IE|ZIE|A|Y|ACH|AMI|OM|ÓW)?$`,
  'u',
);
// Człon branżowy sklejony z nazwiskiem bez łącznika („GEOKRUP” od Krupy, „KOWALBUD”).
const RE_GLUED_TRADE_FIRST = new RegExp(`^(?:${FIRM_TRADE_WORDS})([${PL_UP}]{4,})$`, 'u');
const RE_GLUED_TRADE_LAST = new RegExp(`^([${PL_UP}]{4,})(?:${FIRM_TRADE_WORDS})$`, 'u');
/**
 * Klucz zamaskowanego nazwiska równego wyrazowi po zdjęciu ogonków („BOR” = Bór, „ZAWADA” = Zawada)
 * albo null. `glued`: także rdzeń nazwiska (od czterech liter) sklejony z członem branżowym („GEOKRUP”).
 */
function foldedSurnameKey(
  ctx: RedactCtx,
  word: string,
  glued = false,
  exact = false,
): string | null {
  const keys = new Map<string, string>();
  for (const k of ctx.maskedSurnames) if (k.length >= 3) keys.set(foldAscii(k), k);
  const w = foldAscii(exact ? word.toLowerCase() : normalizeSurnameKey(word));
  if (w.length >= 3 && keys.has(w)) return keys.get(w) ?? null;
  if (!glued) return null;
  const root = foldAscii(
    (RE_GLUED_TRADE_FIRST.exec(word) ?? RE_GLUED_TRADE_LAST.exec(word))?.[1]?.toLowerCase() ?? '',
  );
  if (root.length < 4) return null;
  for (const [f, k] of keys) if (f.startsWith(root) && f.length - root.length <= 1) return k;
  return null;
}
// Nazwa firmy po „pod firmą/nazwą”: wyrazy z wielkiej litery do przecinka, kropki, „NIP”, maski albo
// końca wiersza („pod firmą Usługi Remontowo-Budowlane DZIEDZIC, NIP”, „pod firmą GEOKRUP Usługi Geodezyjne.”).
const RE_ANCHORED_FIRM_NAME = new RegExp(
  `((?<![${NM_BOUND}])pod[ \\t]+(?:firmą|nazwą)[ \\t]*(?::[ \\t]*)?(?:\\r?\\n[ \\t]*)?)([„"«]?)([${PL_UP}][${PL_UP}${PL_LO}-]*(?:[ \\t]+[${PL_UP}][${PL_UP}${PL_LO}-]*){0,5})([”"»]?)`,
  'gu',
);
/**
 * Nazwa firmy jednoosobowej po „pod firmą” z nazwiskiem zakrytej osoby w dowolnym miejscu, także bez
 * łącznika („Usługi Remontowo-Budowlane DZIEDZIC”, „GEOKRUP Usługi Geodezyjne”): cała nazwa wchodzi do
 * maski właściciela, a jej kolejne wzmianki w piśmie też. Spółki zostają (forma prawna za nazwą).
 */
const RE_LEGAL_FORM_IN_NAME =
  /(?<!\p{L})(?:sp\.|sp[ \t]+z|spółk|s\.[ \t]?[ac]\.|sa(?!\p{L})|s\.?k\.?a\.?(?!\p{L}))/iu;
// „pod nazwą” to firma tylko przy działalności gospodarczej („prowadzi działalność gospodarczą pod
// nazwą …”); sama „nazwa” bywa stowarzyszeniem, programem albo festiwalem.
const RE_BUSINESS_BEFORE = /(?<!\p{L})działalnoś\p{Ll}*(?:[ \t]+gospodarcz\p{Ll}*)?[ \t]+$/u;
function absorbAnchoredFirmName(ctx: RedactCtx): void {
  if (!ctx.maskedSurnames.size || !/pod[ \t]+(?:firmą|nazwą)/u.test(ctx.text)) return;
  const known = new Map<string, string>();
  ctx.text = ctx.text.replace(
    RE_ANCHORED_FIRM_NAME,
    (m, head: string, open: string, name: string, close: string, offset: number, t: string) => {
      const end = offset + m.length;
      if (
        /^pod[ \t]+nazwą/u.test(head) &&
        !RE_BUSINESS_BEFORE.test(t.slice(Math.max(0, offset - 40), offset))
      )
        return m;
      // organizacja („Stowarzyszenie …”, „Koło Gospodyń …”), nie firma osoby
      if (ORG_HEAD_WORDS.has(name.split(/[ \t]+/)[0].toLowerCase())) return m;
      // spółka: forma prawna za nazwą albo w niej („NOWAK-BUD S.A.”, „Lis Sp. z o.o.”)
      const nameAt = offset + head.length + open.length;
      if (
        RE_LEGAL_FORM_AFTER.test(t.slice(end, end + 20)) ||
        RE_LEGAL_FORM_IN_NAME.test(t.slice(nameAt, end + 12))
      )
        return m;
      let key: string | null = null;
      let token = '';
      for (const w of name.split(/[ \t]+/)) {
        for (const part of w.split('-')) {
          if (part.length < 3) continue;
          // Człon wersalikami może być odmieniony albo sklejony z członem branżowym („DZIEDZICA”,
          // „GEOKRUP”). Wyraz pisany zwykle to nazwisko tylko w tej samej formie („Kowalski”), bo
          // „Kowale” albo „Rozwoju” to nazwa wsi i zwykłe słowo.
          const caps = part === part.toUpperCase();
          key = foldedSurnameKey(ctx, part, caps, !caps);
          if (key) {
            token = caps && part.length >= 4 ? w : '';
            break;
          }
        }
        if (key) break;
      }
      if (!key) return m;
      const owner = ctx.personMask(key);
      known.set(name, owner);
      // krótka dalsza wzmianka samym członem z nazwiskiem („GEOKRUP wykonał mapę”, „Firma DZIEDZIC”)
      if (token && token !== name) known.set(token, owner);
      ctx.bump('IMIE');
      return `${head}${open}${owner}${close}`;
    },
  );
  for (const [name, owner] of known) {
    ctx.text = ctx.text.replace(
      new RegExp(`(?<![${NM_BOUND}-])${escapeRe(name)}(?![${NM_BOUND}-])`, 'gu'),
      () => {
        ctx.bump('IMIE');
        return owner;
      },
    );
  }
}
// Końcówka odmiany ostatniego członu: kolejne wzmianki rozpoznanej nazwy bywają odmienione.
const RE_FIRM_INFLECTION = /(?:U|EM|OWI|IE|ZIE|A|Y|ACH|AMI|OM|ÓW)$/u;
// Słowo „spółka” tuż przed nazwą albo forma prawna za nią („Sp. z o.o.”, „S.A.”): to spółka, nie firma
// osoby fizycznej, więc nazwa zostaje (tak samo przy każdej wzmiance tej nazwy).
const RE_COMPANY_BEFORE = /(?<!\p{L})spółk\p{L}*[ \t]*$/iu;
const RE_LEGAL_FORM_AFTER =
  /^[ \t]*(?:sp\.|sp[ \t]+z|spółk|s\.[ \t]?[ac]\.|sa(?!\p{L})|s\.?k\.?a\.?(?!\p{L}))/iu;
/**
 * Klucz zamaskowanego nazwiska, które otwiera nazwę firmy, albo null. Człon bywa nazwiskiem w całości
 * („LIS-BUD”, „WRZOSEK-BUD”) albo jego początkiem bez końcówki („JABŁOŃS-TRANS” od Jabłońskiego,
 * „ZIELIŃS-BUD” od Zielińskiej). Początek dopiero od pięciu liter, żeby krótki skrót nie trafiał.
 * Gdy początek pasuje do kilku nazwisk („WÓJCI-” do Wójcika i Wójcickiej), wygrywa osoba z maski tuż za
 * nazwą, a bez niej osoba wspomniana najbliżej przed nazwą.
 */
function firmHeadSurname(
  ctx: RedactCtx,
  head: string,
  maskAfter: string | undefined,
  before: string,
): string | null {
  const w = head.toLowerCase();
  if (w.length < 3) return null;
  const key = normalizeSurnameKey(w);
  if (ctx.maskedSurnames.has(key)) return key;
  if (ctx.maskedSurnames.has(w)) return w;
  if (w.length < 5) return null;
  const cands = [...ctx.maskedSurnames].filter((k) => k.startsWith(w) && k.length - w.length <= 3);
  if (cands.length <= 1) return cands[0] ?? null;
  const masks = cands.map((k) => ctx.personMask(k));
  if (maskAfter) {
    const i = masks.indexOf(maskAfter);
    if (i >= 0) return cands[i];
  }
  let best = 0;
  let bestPos = -1;
  masks.forEach((m, i) => {
    const pos = before.lastIndexOf(m);
    if (pos > bestPos) [best, bestPos] = [i, pos];
  });
  return cands[best];
}
/**
 * Nazwa firmy jednoosobowej z nazwiskiem właściciela („LIS-BUD [OSOBA]”) to dana osoby, więc wchodzi
 * do jej maski. Zawsze wymagane nazwisko zakrytej osoby w pierwszym członie nazwy. Do tego kotwica firmy
 * przed nazwą („pod firmą”, „Firma:”) albo branżowy ostatni człon („-BUD”, „-TRANS”); wtedy nazwa jest
 * zakrywana także bez osoby obok (faktura: „Sprzedawca:”, w następnym wierszu „LIS-BUD”, pod nim
 * „Jadwiga Lis”). Gdy nazwa wskazuje inną osobę niż maska za nią (tryb pseudonimów), dostaje osobną maskę właściciela. Raz rozpoznana nazwa jest
 * maskowana przy każdej kolejnej wzmiance, także odmienionej („LIS-BUDU”). Zostają: spółki
 * („NOWAK-BUD Sp. z o.o.”, „spółki NOWAK-POL”), nazwy bez nazwiska („PKO-BP Jan Kowalski”,
 * „pod firmą AGD-SERWIS Jan Kowalski”) i zapisy wersalikami bez kotwicy i bez członu branżowego
 * („RAK-JELITA”, „MAJ-CZERWIEC”), bo nic nie wskazuje, że to firma.
 */
function absorbOwnerFirmName(ctx: RedactCtx): void {
  if (!ctx.maskedSurnames.size || !/[A-ZĄĆĘŁŃÓŚŹŻ] ?- ?[A-ZĄĆĘŁŃÓŚŹŻ]/.test(ctx.text)) return;
  const known = new Map<string, string>();
  const norm = (firm: string) => firm.split(FIRM_SEP).join('-');
  const isCompany = (t: string, offset: number, end: number) =>
    RE_COMPANY_BEFORE.test(t.slice(Math.max(0, offset - 30), offset)) ||
    RE_LEGAL_FORM_AFTER.test(t.slice(end, end + 20));
  // Postać podstawowa nazwy: bez spacji wokół łącznika i bez końcówki odmiany („LIS-BUDU” = „LIS-BUD”).
  const base = (firm: string) => norm(firm).replace(RE_FIRM_INFLECTION, '');
  // Nazwa raz oznaczona jako spółka zostaje przy każdej wzmiance, także odmienionej i bez formy prawnej.
  const companies = new Set<string>();
  for (const mm of ctx.text.matchAll(RE_FIRM_TOKEN)) {
    const [, open, firm, close] = mm;
    if (isCompany(ctx.text, mm.index, mm.index + open.length + firm.length + close.length))
      companies.add(base(firm));
  }
  ctx.text = ctx.text.replace(
    RE_FIRM_TOKEN,
    (
      m,
      open: string,
      firm: string,
      close: string,
      sp: string | undefined,
      mask: string | undefined,
      offset: number,
      t: string,
    ) => {
      if (companies.has(base(firm))) return m;
      const members = firm.split(FIRM_SEP);
      const anchored = RE_FIRM_ANCHOR_BEFORE.test(t.slice(Math.max(0, offset - 60), offset));
      let key =
        firmHeadSurname(ctx, members[0], mask, t.slice(0, offset)) ??
        foldedSurnameKey(ctx, members[0]);
      if (!key) {
        // Nazwisko w dalszym członie za członem branżowym („GEO-ZAWADA”, „AGRO-BOR”): wszystkie
        // pozostałe człony branżowe, a do tego kotwica firmy albo właściciel tuż za nazwą.
        if (!anchored && !mask) return m;
        for (let i = 1; i < members.length && !key; i++) {
          if (members.every((p, j) => j === i || RE_FIRM_TRADE_WORD.test(p)))
            key =
              firmHeadSurname(ctx, members[i], mask, t.slice(0, offset)) ??
              foldedSurnameKey(ctx, members[i]);
        }
        if (!key) return m;
      } else if (!RE_FIRM_TRADE_LAST.test(norm(firm)) && !anchored) return m;
      const owner = ctx.personMask(key);
      known.set(base(firm), owner);
      if (mask && !open && !close && owner === mask) return mask;
      ctx.bump('IMIE');
      return `${open}${owner}${close}${mask ? `${sp}${mask}` : ''}`;
    },
  );
  if (!known.size) return;
  // Pozostałe wzmianki rozpoznanej nazwy (także te przed pierwszą rozpoznaną i odmienione) dostają
  // maskę właściciela. Nazwy spółek nie trafiają do `known`, więc tu nie trzeba ich sprawdzać ponownie.
  ctx.text = ctx.text.replace(
    RE_FIRM_TOKEN,
    (
      m,
      open: string,
      firm: string,
      close: string,
      sp: string | undefined,
      mask: string | undefined,
    ) => {
      const owner = known.get(base(firm));
      if (!owner) return m;
      ctx.bump('IMIE');
      return `${open}${owner}${close}${mask ? `${sp}${mask}` : ''}`;
    },
  );
}

export function finalizePersons(ctx: RedactCtx): void {
  let links: Map<string, RawWordLink[]> | undefined;
  const rawLinks: RawLinksLookup = (w) => (links ??= buildRawWordLinks(ctx.raw)).get(w) ?? [];
  closeNameAfterMask(ctx, rawLinks);
  closeNameAfterMaskComma(ctx, rawLinks);
  closeNameBeforeMask(ctx, rawLinks);
  closeGluedNameAfterMask(ctx, rawLinks);
  joinHyphenatedTailAfterMask(ctx);
  closeOcrNamesAroundMask(ctx, rawLinks);
  closeListEntries(ctx);
  // „Jan K. Nowak”: nazwisko zakrył przebieg samodzielnego nazwiska, inicjał drugiego imienia idzie do
  // maski dopiero tutaj i odsłania imię przed nią. Ponawiane jest tylko domknięcie imienia: drugi obieg
  // wchłaniania inicjałów zabrałby literę kończącą poprzednie zdanie („na klatce B. P. Rogala”
  // → „klatce B. [..]”) i wynik przestałby być idempotentny.
  const exposed = absorbInitialsAndParticles(ctx);
  if (exposed.size) closeNameBeforeMask(ctx, rawLinks, exposed);
  absorbOwnerFirmName(ctx);
  absorbAnchoredFirmName(ctx);
  relabelPersons(ctx);
}

// PII wewnątrz chronionych URL-i zamaskował już passProtectUrls.
export function passRestoreUrls(ctx: RedactCtx): void {
  if (!ctx.protectedUrls.length) return;
  ctx.text = ctx.text.replace(
    RE_URL_SENTINEL,
    (mm, letters: string) => ctx.protectedUrls[lettersToIndex(letters)] ?? mm,
  );
}

const RE_JSON_ESC_PUA_G = new RegExp(`\\\\?([${JSON_ESC_PUA}])`, 'g');
// Po przywróceniu URL-i, bo zapamiętane adresy też mogą zawierać ucieczki. Znak PUA bez backslasha
// też wraca jako pełna ucieczka, żeby wartość JSON-a została poprawnym łańcuchem.
export function passRestoreJsonEscapes(ctx: RedactCtx): void {
  if (!ctx.jsonEscapes) return;
  ctx.text = ctx.text.replace(RE_JSON_ESC_PUA_G, (_m, c: string) => `\\${JSON_ESC_FROM_PUA[c]}`);
}

/** Czy tekst to dokument JSON: obiekt lub tablica w całości albo NDJSON (każdy niepusty wiersz osobno). */
function isJsonDocument(s: string): boolean {
  const parses = (t: string): boolean => {
    if (!/^[[{]/.test(t)) return false;
    try {
      JSON.parse(t);
      return true;
    } catch {
      return false;
    }
  };
  const t = s.trim();
  if (!/^[[{]/.test(t)) return false; // odcina prozę przed parsowaniem
  if (parses(t)) return true;
  const lines = t
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 1 && lines.every(parses);
}

const altOf = (ms: Iterable<string>): string =>
  [...ms]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|');
/** Literał łańcuchowy JSON, pochłaniany w całości. */
const JSON_STRING_SRC = `"(?:[^"\\\\\\n]|\\\\.)*"`;
const RE_JSON_STRING = new RegExp(JSON_STRING_SRC, 'g');
/** Czy przebiegi zmieniły dokument JSON lub NDJSON, a więc czy jego maski są literałami JSON. */
const isMaskedJson = (ctx: RedactCtx): boolean => ctx.text !== ctx.raw && isJsonDocument(ctx.raw);

// Maska w miejscu liczby JSON („"pesel": 85031412347") dostaje cudzysłowy, żeby wynik się parsował.
// Tylko gdy oryginał to poprawny JSON lub NDJSON; proza się nie parsuje, więc „Pole "Telefon": 512…"
// zostaje. Wykrywanie liczb nie zależy od klucza, bo „"id": 85031412347" to też PESEL.
export function passJsonRequote(ctx: RedactCtx): void {
  if (!isMaskedJson(ctx)) return;
  const re = new RegExp(
    `${JSON_STRING_SRC}|(${altOf(new Set(Object.values(ctx.M)))}|\\[OSOBA-[A-Z]+\\])`,
    'g',
  );
  ctx.text = ctx.text.replace(re, (m, mask: string | undefined) =>
    mask ? JSON.stringify(mask) : m,
  );
}

// Maski przebiegów (ctx.M) zamieniają się na własne z options.masks (`own`: maska przebiegu → maska
// własna). Biegnie po passJsonRequote, które szuka masek przebiegów, więc własna maska pusta, ze spacji
// czy z cudzysłowem nie myli ani literałów JSON, ani granic masek. W dokumencie JSON każda maska stoi
// już w literale, więc własna maska z cudzysłowem, backslashem albo znakiem sterującym dostaje ucieczki.
export function passApplyOwnMasks(ctx: RedactCtx, own: Map<string, string>): void {
  const ownRe = new RegExp(altOf(own.keys()), 'g');
  const toOwn = (m: string): string => own.get(m) ?? m;
  if (!isMaskedJson(ctx)) {
    ctx.text = ctx.text.replace(ownRe, toOwn);
    return;
  }
  const inString = (m: string): string => JSON.stringify(toOwn(m)).slice(1, -1);
  ctx.text = ctx.text.replace(RE_JSON_STRING, (m) => m.replace(ownRe, inString));
}
