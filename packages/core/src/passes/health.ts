// Dane o zdrowiu (art. 9 RODO), wersja ostrożna: tylko z kotwicą wskazującą konkretną osobę.
// Cztery źródła:
// 1) sekcje karty informacyjnej („Rozpoznanie:”, „Leki:”) i ich pozycje w kolejnych wierszach;
//    przy nagłówku wieloznacznym („Rozpoznanie:”, „Diagnoza:”, „Leki:”, „Zalecenia:”) potrzebny
//    jest kod choroby, nazwa choroby, lek z dawką albo słownictwo medyczne w sąsiednich wierszach,
//    bo te same nagłówki stoją w raportach z incydentów, protokołach serwisowych i wykazach kosztów;
// 2) kod ICD-10 po słowie, które go zapowiada („rozpoznanie”, „kod choroby”); sam „I10” bez
//    kotwicy to też numer sali, a „diagnoza: E18” bywa kodem błędu pralki;
// 3) lek ze słownika z dawką („sertralina 50 mg”, „Concor 5 raz dziennie”) albo z „doraźnie”,
//    przy czasowniku o przyjmowaniu leku przez osobę („przyjmuje”, „zalecił”);
// 4) frazy opisowe (choroba, uraz, zabieg, nałóg, wizyta u specjalisty) przy kotwicy w tym samym
//    zdaniu albo w zdaniu obok. Kotwica silna mówi o zdarzeniu konkretnej osoby sama z siebie
//    („zaświadczenie lekarskie”, „choruje”, „doznał”, „zwolnienie lekarskie”). Kotwica słaba
//    („leczenie”, „pacjent”, „stan zdrowia”, „stwierdzono”) wystarcza tylko wtedy, gdy obok stoi
//    osoba („Pani”, „pracownik”, „pozwany”, pierwsza osoba, zamaskowany PESEL). Dzięki temu
//    poradnik, przepis, OWU, przetarg czy raport („leczenie nowotworów w Polsce”) zostają jawne.
// Ogólne zdania o zdrowiu bez nazwy choroby („Dane o zdrowiu pacjenta przetwarza…”) zostają.
import type { RedactCtx } from '../context.js';
import type { PiiType } from '../types.js';
import {
  FIRST_NAME_DIMINUTIVES,
  isFirstNameGenitive,
  isFirstNameLike,
  isMaleFirstNameGenitive,
  NOUN_LIKE_FIRST_NAMES,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import {
  type Edit,
  LiteralIndex,
  literalsPresent,
  NearMatcher,
  nearSearchable,
  type Replacer,
  replaceNear,
  replaceTracked,
} from '../regex-literals.js';
import { sentenceStartsOf, updateSentenceStarts } from '../sentence-starts.js';
import { isConfirmedSurname, looksLikeSurname } from '../surnames.js';
import { escapeRe } from '../util.js';
import { PERSON_MASK_SRC } from '../charset.js';

/*
 * Pamięć podręczna wyników czystych funkcji tekstu. Kotwice przy każdym trafieniu sprawdzają te same
 * zdanie i okno kilkoma wyrażeniami (długi wiersz z tysiącami trafień liczył je od nowa przy każdym).
 * Kluczem jest dokładnie ten napis, który dostaje wyrażenie albo funkcja, więc wynik nie może się
 * różnić od policzonego wprost. Wyrażenia z flagą g albo y zależą od lastIndex i idą bez pamięci.
 * Pamięć czyści passHealth na początku i na końcu (nie trzyma tekstu pisma po redakcji).
 */
const MEMO_MAX = 4096;
/** Dłuższy napis liczony wprost: pamięć dla niego kosztowałaby więcej (skrót klucza, pamięć) niż sam test. */
const MEMO_KEY_MAX = 2048;
const memoTests = new Map<RegExp, Map<string, boolean>>();
const memoFns = new Map<(s: string) => unknown, Map<string, unknown>>();
function mtest(re: RegExp, s: string): boolean {
  if (re.global || re.sticky || s.length > MEMO_KEY_MAX) return re.test(s);
  let m = memoTests.get(re);
  if (!m) memoTests.set(re, (m = new Map()));
  let r = m.get(s);
  if (r === undefined) {
    if (m.size >= MEMO_MAX) m.clear();
    r = re.test(s);
    m.set(s, r);
  }
  return r;
}
/** Wynik czystej funkcji jednego napisu, liczony raz na napis. Wynik jest tylko do odczytu. */
function memo<T>(fn: (s: string) => T): (s: string) => T {
  const m = new Map<string, T>();
  memoFns.set(fn, m as Map<string, unknown>);
  return (s: string): T => {
    if (s.length > MEMO_KEY_MAX) return fn(s);
    if (m.has(s)) return m.get(s) as T;
    if (m.size >= MEMO_MAX) m.clear();
    const r = fn(s);
    m.set(s, r);
    return r;
  };
}
/**
 * Tania bramka przed wyrażeniem z lookbehindami: to samo wyrażenie bez lookbehindów dopasowuje
 * nadzbiór (lookbehind tylko zawęża), więc brak trafienia bramki znaczy brak trafienia wyrażenia.
 * Wyrażenie zaczynające się od lookbehindu V8 (Node 20) sprawdza na każdej pozycji tekstu; bramka
 * zaczyna się od litery i przeszukuje tekst szybko.
 */
const BACKSLASH = String.fromCharCode(92);
const gates = new Map<RegExp, RegExp>();
function stripLookbehinds(src: string): string {
  let out = '';
  let i = 0;
  let inClass = false;
  while (i < src.length) {
    const c = src[i];
    if (c === BACKSLASH) {
      out += src.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      i++;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      i++;
      continue;
    }
    if (src.startsWith('(?<=', i) || src.startsWith('(?<!', i)) {
      // jednoznakowy lookbehind („przed nie stoi litera”) zostaje: jest tani i chroni przed
      // przeszukiwaniem długich ciągów liter; pomijany jest tylko lookbehind o zmiennej długości
      const one = /^\(\?<[=!](?:\[(?:\\.|[^\]\\])*\]|\\.|[^()[\]\\|*+?{])\)/.exec(
        src.slice(i, i + 200),
      );
      if (one) {
        out += one[0];
        i += one[0].length;
        continue;
      }
      // pomiń całą grupę z zagnieżdżeniami
      let depth = 0;
      let cls = false;
      for (; i < src.length; i++) {
        const d = src[i];
        if (d === BACKSLASH) {
          i++;
          continue;
        }
        if (cls) {
          if (d === ']') cls = false;
          continue;
        }
        if (d === '[') cls = true;
        else if (d === '(') depth++;
        else if (d === ')' && --depth === 0) break;
      }
      i++;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}
const NO_GATE = /(?:)/;
function gatePasses(re: RegExp, text: string): boolean {
  let g = gates.get(re);
  if (!g) {
    const src = stripLookbehinds(re.source);
    // bez lookbehindu zmiennej długości bramka byłaby tym samym wzorcem: sam koszt, bez zysku
    g = src === re.source ? NO_GATE : new RegExp(src, re.flags.replace(/[gy]/g, ''));
    gates.set(re, g);
  }
  return g === NO_GATE || g.test(text);
}
/**
 * Podmiana trafień wzorca fraz albo zdarzeń. Wzorzec z napisami gwarancji (regex-literals) jest
 * przeszukiwany tylko przy nich: bez pełnego przebiegu po tekście i bez bramki. Inny idzie przez
 * filtr napisów (gdy je ma, ale krótkie), bramkę i zwykłe replace. Wynik w każdej drodze jest ten sam
 * co text.replace(re, fn).
 */
function replacePhrase(
  text: string,
  re: RegExp,
  fn: Replacer,
  shared: LiteralIndex | null = phraseIndex(),
): string {
  const index = shared ?? undefined;
  if (nearSearchable(re)) return replaceNear(text, re, fn, index, followEdits);
  return literalsPresent(re, text) && gatePasses(re, text)
    ? replaceTracked(text, re, fn, index, followEdits)
    : text;
}
/**
 * Wspólny indeks napisów wzorców fraz i zdarzeń (budowany raz, przy pierwszym użyciu): między
 * kolejnymi wzorcami tekst zmienia się tylko w zakrytych miejscach, więc indeks przesuwa się zamiast
 * przeszukiwać cały tekst dla każdego wzorca.
 */
let phraseIndexValue: LiteralIndex | null = null;
function phraseIndex(): LiteralIndex {
  phraseIndexValue ??= new LiteralIndex([
    ...EVENTS.map((e) => e.re),
    ...PHRASES.map((p) => p.re),
    RE_SUFFER,
    RE_SURGERY,
    RE_CONTRAINDICATION,
  ]);
  return phraseIndexValue;
}
function clearMemo(): void {
  for (const m of memoTests.values()) m.clear();
  for (const m of memoFns.values()) m.clear();
  startsText = null;
  startsValue = [];
  phraseIndexValue?.clear();
  tableRows = undefined;
  citationText = null;
  citationValue = '';
  tableRowsText = null;
  tableRowsStarts = [];
  tableRowIndex = -1;
  healthInput = '';
  docPersonText = '';
  cardDocText = null;
  personTableLines = null;
}

const LO = 'a-ząćęłńóśźż';
const UP = 'A-ZĄĆĘŁŃÓŚŹŻ';
const LETTER = `${LO}${UP}`;
const NOT_LETTER_BEFORE = `(?<![${LETTER}\\d])`;
const NOT_LETTER_AFTER = `(?![${LETTER}\\d])`;
/** Wyrażenie od granicy wyrazu (bez litery i cyfry tuż przed). */
const nb = (src: string, flags?: string): RegExp => new RegExp(NOT_LETTER_BEFORE + src, flags);
/** Wyrażenie od miejsca bez litery tuż przed. */
const nl = (src: string, flags?: string): RegExp => new RegExp(`(?<![${LETTER}])${src}`, flags);
/** Wyrażenie od początku napisu. */
const atStart = (src: string, flags?: string): RegExp => new RegExp(`^${src}`, flags);
/** n znaków tekstu przed pozycją at i po pozycji at. */
const lookBack = (s: string, at: number, n: number): string => s.slice(Math.max(0, at - n), at);
const ahead = (s: string, at: number, n: number): string => s.slice(at, at + n);
const L = `[${LO}]*`;
/** Wspólne fragmenty wzorców: odstęp i brak litery po wyrazie (krótsze źródło i paczka aplikacji). */
const SP = '[ \\t]+';
const SP0 = '[ \\t]*';
const SP4 = '[ \\t]{1,4}';
const SP8 = '[ \\t]{1,8}';
const NLA = `(?![${LETTER}])`;
/** Brak litery tuż przed (wnętrze wzorca). */
const NLB = `(?<![${LETTER}])`;
/** Końcówki czasu przeszłego po „ł” („chorował”, „chorowała”, „chorowałem”) i przypadków żeńskich („terapia”, „terapię”). */
// rodzaj nijaki („Dziecko złamało rękę”) też: podmiot-osobę sprawdza dalej kotwica osoby
const PAST = '(?:a|o|em|am)?';
/** Łącznik w czasie teraźniejszym i przeszłym („jest”, „była”). */
const BE = 'jest|jestem|był|była|było|byłem|byłam';
const STAY_BE = `przebyw(?:a|am|ał|ała|ało|ałem|ałam)|${BE}`;
const AYEA = '[ayęą]';
/** Pierwsza litera wielka albo mała, reszta małymi (fraza na początku zdania, nie w nazwie własnej). */
const cap = (w: string): string => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}`;
/**
 * Każda alternatywa listy (na najwyższym poziomie wyrażenia) z wielką albo małą pierwszą literą:
 * czasownik ramki stoi też na początku zdania („Mam cukrzycę.”, „Jestem w ciąży.”). Bez flagi „i”,
 * bo ta poszerzyłaby też klasy liter i nazwy własne.
 */
const capAlt = (src: string): string => {
  const out: string[] = [];
  let depth = 0;
  let inClass = false;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
    } else if (c === '[') inClass = true;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '|' && depth === 0) {
      out.push(src.slice(start, i));
      start = i + 1;
    }
  }
  out.push(src.slice(start));
  return out.map((a) => (/^[a-ząćęłńóśźż]/.test(a) ? cap(a) : a)).join('|');
};
/** Okno kontekstu wokół trafienia: zdanie ze zdaniem obok, ale nie dalej niż tyle znaków. */
const SPAN = 300;

/**
 * Kod ICD-10: litera (bez U, zarezerwowanej dla kodów specjalnych) i dwie cyfry, opcjonalnie
 * podkategoria po kropce albo przecinku („J45.0”, „J45,0”). W zapisie z kotwicą dopuszczamy też
 * spację po literze („F 32.1”, zapis ręczny i OCR).
 */
const ICD = String.raw`[A-TV-Z]\d{2}(?:\.\d{1,2})?`;
const ICD_FLEX = String.raw`[A-TV-Z][ \t]?\d{2}(?:[.,]\d{1,2})?`;
/**
 * Kod ICD-11 (rdzeń: „6A02”, „5A11”, „BA00”, „MB23.5”): rozdział cyfrą albo literą, litera, cyfra
 * i znak. Bez I i O (myliłyby się z 1 i 0). Tylko po kotwicy, bo bez niej to zwykły symbol.
 */
const ICD11 = String.raw`(?:[1-9]|[A-HJ-NP-Z])[A-HJ-NP-Z]\d[0-9A-HJ-NP-Z](?:\.[0-9A-HJ-NP-Z]{1,2})?`;
/** Kod po kotwicy: ICD-10 w zapisie swobodnym albo ICD-11. */
const ICD_ANCH = `(?:${ICD_FLEX}|${ICD11})`;
const ICD_ONLY = atStart(`${ICD_ANCH}$`);
/** Po kodzie nie może stać cyfra, litera ani „/” (sygnatura „K 12/24” to nie kod choroby). */
const ICD_END = String.raw`(?![\d${LETTER}/]|[.,]\d)`;
/** Etykieta przed kodem („ICD-10: I10”, „ICD10 F32.1”) należy do zapisu kodu. */
const ICD_LABEL = `ICD(?:-?10)?${SP0}(?::${SP0})?`;
const ICD_AT_START = atStart(`(?:${ICD_LABEL})?${ICD}${ICD_END}`);
/** Kod w nawiasie na końcu wiersza („Zapalenie płuc (J18.9)”), najczęstszy układ karty. */
const ICD_PAREN_END = new RegExp(
  String.raw`\(${SP0}(?:ICD(?:-?10)?${SP0}(?::${SP0})?)?${ICD}(?:${SP0}[,;]${SP0}${ICD})*${SP0}\)[ \t.;,]*$`,
);
const hasIcd = (body: string): boolean => ICD_AT_START.test(body) || ICD_PAREN_END.test(body);

/* ── Kotwice ── */

/**
 * Podmiot ogólny tuż przed czasownikiem („Osoba, która choruje”, „Każdy pacjent, który choruje”,
 * „Kto choruje”, „Każdy choruje”): mowa o każdym, kogo to dotyczy, a nie o konkretnej osobie.
 * „Pracownik, który choruje” i „Jan Kowalski, który choruje” to dalej konkretna osoba.
 */
const GENERIC_SUBJECT = `(?:osob${L}|każd${L}(?:${SP}[${LO}]+)?|ktoś|człowiek|ten|ta|ci|te|wszys${L}|ludzie|pacjenci|chorzy)`;
const NOT_GENERIC_SUBJECT = `(?<!(?:${GENERIC_SUBJECT}[ \\t]{0,8},?[ \\t]{0,8}któr${L}|kto|każd(?!orazow)${L})${SP8})`;
/**
 * Podmiot liczony w populacji przed czasownikiem („Wiele osób choruje na…”, „Co trzeci Polak…”,
 * „Większość pacjentów przyjmuje…”, „Każdy chory przyjmuje…”): statystyka albo reguła, a nie
 * konkretna osoba. „Każdego dnia przyjmuje…” nie ma rzeczownika osobowego, więc zostaje osobą.
 */
const RE_POPULATION_SUBJECT = nb(
  `(?:każd${L}|większoś${L}|wiel[eu]|wszys${L}|niektór${L}|część|połow${L}|coraz${SP}więcej|co${SP}[${LO}]+[iy]|około|ok\\.|blisko|ponad|prawie|kilk${L}|\\d[\\d \\t,.%]*(?:mln|tys\\.)?)${SP}(?:[${LO}]+(?:ych|ich|ej|y|a|e)${SP})?` +
    `(?:osób|osoby|osoba|ludzi|pacjent${L}|chor(?:y|zy|ych)|Pola(?:k|ków|cy)|Polek|dzieci|dziecko|kobiet${L}|mężczy(?:zn|źni|zna)|pracowni(?:k|ków|cy|ca)|mieszkańc${L}|mieszkaniec|seniorów|senior|dorosłych|dorosły|uczniów|uczeń|uczennica|ubezpieczon(?:y|a|ych)|kandydat${L}|kierowc${L}|student${L}|żołnierz${L}|funkcjonariusz${L}|podopieczn${L}|wychowan(?:ek|ków|kowie))(?:${SP}[${LETTER}]+){0,3}${SP0}$`,
  'i',
);

/** Kotwica silna: zdarzenie zdrowotne konkretnej osoby albo dokument lekarski wystawiony dla niej. */
const STRONG = [
  `zaświadczeni${L}${SP}(?:od${SP})?lekar${L}`,
  'zdiagnozowa(?:no|ny|na|ł|ła|łem|łam)',
  // „rozpoznano, że…”, „rozpoznano przychód” w sprawozdaniu finansowym to nie rozpoznanie choroby
  `rozpoznano(?!${SP0}(?:,${SP0})?(?:że|iż|przychod|przychód|koszt|odpis|rezerw|strat|zysk|aktyw|zobowiąz|należnoś|podat|wynik|wartoś|utrat)${L})`,
  'rozpoznan[aoy][ \\t]+u',
  'hospitalizowan(?:y|a|ego|ej)',
  `${NOT_GENERIC_SUBJECT}(?:choruj[eę]|chorował${PAST})`,
  `${NOT_GENERIC_SUBJECT}cierpi(?:ał|ała|ałem|ałam|ę)?${SP}na`,
  `${NOT_GENERIC_SUBJECT}doznał${PAST}`,
  // Imiesłów „leczony”, „leczona” stoi też w przepisach i programach („może być leczona”), więc
  // jest kotwicą słabą; silna jest tylko forma zwrotna osoby („leczy się”, „leczyłam się”).
  `${NOT_GENERIC_SUBJECT}lecz(?:ę${SP}się|y${SP}się|ył${PAST}${SP}się)`,
  `zwolnieni${L}${SP}lekarsk${L}`,
  `orzeczeni${L}${SP}lekarsk${L}`,
  `wypis${L}${SP}ze${SP}szpitala`,
  // „linia L4”, „hala L4” to oznaczenie miejsca albo wariantu, a nie zwolnienie lekarskie
  `(?<!(?:lini|hal|sektor|stref|poziom|bram|budyn|sal|klas|kondygnacj|piętr|segment|blok|modu|wariant|typ|model|wersj|rząd|rzęd|pol|stanowisk|magazyn|regał|kabin|peron|tor|ciąg|nr)${L}${SP8})L-?4`,
].join('|');

/**
 * „Kod choroby” stoi i w zwolnieniu lekarskim, i w słowniku ICD-10 czy statystyce NFZ („Kod
 * choroby J18.9 oznacza…”), więc jest kotwicą słabą: potrzebuje osoby obok.
 */
const ICD_WORD = `kod(?:em|u)?${SP}choroby`;

/** Kotwica słaba: słowo medyczne, które stoi też w poradnikach, przepisach i raportach. */
const WEAK = [
  `rozpozna(?:nie|nia|niem|niu|ny|na|ne)${NLA}(?!${SP}(?:sprawy|spraw|sprawę|wniosku|wniosków|skargi|odwołania|apelacji|zażalenia|kasacji|pozwu|sprzeciwu|zarzutów|środka|pisma|reklamacji|ofert${L}|rynku|terenu|potrzeb))`,
  `stwierdzon${L}`,
  `leczeni${L}`,
  'lecz(?:ony|ona|onego|onej)',
  `hospitalizacj${L}`,
  `obrażeni${L}|obrażeń`,
  `uraz${L}`,
  `porod${L}|poród`,
  `przeciwwskazan${L}`,
  `niezdolnoś${L}${SP}do${SP}pracy`,
  // tylko liczba pojedyncza: „pacjentów z cukrzycą” w komunikacie placówki to nie konkretna osoba
  'pacjent(?:a|owi|em|cie|ka|ki|ce|kę|ką)?',
  `stan${L}${SP}zdrowia`,
  `niepełnosprawnoś${L}`,
  ICD_WORD,
].join('|');

const RE_STRONG = nb(`(?:${STRONG})${NOT_LETTER_AFTER}`, 'i');
const RE_WEAK = nb(`(?:${WEAK})${NOT_LETTER_AFTER}`, 'i');

/**
 * Pierwsza osoba czasu przeszłego („byłem”, „przebywałam”, „chorowałem”, „poszedłem”, „mogłem”).
 * Narzędnik rzeczownika na -ł albo -ło ma tę samą końcówkę („artykułem”, „rozdziałem”, „z udziałem”,
 * „zespołem”, „kościołem”, „węzłem”, „hasłem”), więc: przed -łem musi stać samogłoska czasownika
 * (-ał, -ił, -ył, -ął, -ęł) albo jedna z form z zamkniętej listy („szedłem”, „mogłem”, „czułem”),
 * -ałem po rdzeniu rzeczownika („dział”, „kanał”, „materiał”) odpada, a po przyimku z narzędnikiem
 * („z”, „przed”, „pod”, „nad”, „za”) słowo jest zawsze rzeczownikiem. Forma żeńska -łam nie ma
 * odpowiednika rzeczownikowego; „działam”, „wysyłam”, „wołam” to czas teraźniejszy.
 */
const PAST_NOUN = `(?:(?:roz|po|u|przy|od|wy|za|przed)?dzia|kana|materia|kapita|sygna|potencja|idea|genera|upa|zapa|sza|kryszta|ty|py)łem`;
// Składnia zamiast listy rzeczowników: narzędnik stoi po przyimku („z kwartałem”, „przed Trybunałem”),
// po przymiotniku w narzędniku („ubiegłym kwartałem”, „starym arsenałem”) i po łączniku w orzeczniku
// („był kanałem”, „stał się rytuałem”); czasownik w pierwszej osobie w tych miejscach nie stoi.
const FIRST_PAST =
  `(?<!${NLB}(?:z|ze|przed|pod|nad|za|między)${SP4}(?:[${LO}]{1,18}(?:ym|im|ą)${SP4})?)` +
  `(?<!${NLB}[${LO}]{2,18}(?:ym|im)${SP4})` +
  `(?<!${NLB}(?:jest|był|była|było|byli|były|są|został|została|zostało|stał${SP4}się|stała${SP4}się)${SP4})` +
  `(?!${PAST_NOUN}${NLA})` +
  `(?:[${LO}]{1,}(?:[aiyąę]|ar)łem|[${LO}]*(?:szedłem|szłam|adłem|niosłem|rosłem|wiozłem|ogłem|rzekłem|czułem|psułem|snułem)|[${LO}]{2,}(?<!(?:sy|dzia|wo))łam)`;

/**
 * Konkretna osoba w oknie: rola procesowa albo kadrowa w liczbie pojedynczej, członek rodziny,
 * pierwsza osoba („doznałem”, „mój”), pole formularza z danymi osoby albo zamaskowany PESEL.
 * Liczba mnoga („pacjentów”, „osoby”, „dzieci”) i „pacjent” w mianowniku (regulaminy) to nie osoba.
 */
const PERSON_THIRD = [
  'pracowni(?:k|ka|kowi|kiem|ku|ca|cy|cę|cą)',
  'wnioskodaw(?:ca|cy|cę|cą|czyni|czynię|czynią)',
  `powód|powoda|powodowi|powódk${L}`,
  'pozwan(?:y|a|ego|ej|emu|ym|ą)',
  'poszkodowan(?:y|a|ego|ej|emu|ym|ą)',
  'ubezpieczon(?:y|a|ego|ej|emu|ym|ą)',
  'skarżąc(?:y|a|ego|ej)',
  'mąż|męża|mężowi|mężem|żona|żony|żonie|żoną|ojciec|ojca|ojcu|ojcem|matka|matki|matce|matką|mama|mamie|mamę|mamą|tata|taty|tacie|tatę|tatą|mieszka(?:niec|nka|ńca|nki|ńcowi|nce)',
  'syn|syna|synowi|synem|córka|córki|córce|córką|córkę|dziecko|dziecka|dziecku|małoletni(?:ego|ej|a)?',
  'pacjentk(?:a|i|ę|ą|ce)|u[ \\t]+pacjenta|pacjentowi',
  // zaimek osobowy w trzeciej osobie („zalecił mu”, „u niego stwierdzono”); samo „jej” bywa
  // dzierżawcze w przepisie („bez jej zgody”), więc tylko po czasowniku lekarza
  `mu|jemu|niemu|u${SP}niego|u${SP}niej|(?:zalecił|przepisał|wypisał|podał|podano|zalecono|przepisano)${L}${SP}jej`,
];
const PERSON_FORM = `(?:imię${SP}i${SP})?nazwisko${SP0}:|pacjent(?:ka)?${SP0}:|data${SP}urodzenia`;
const RE_PERSON = nb(
  `(?:${[
    ...PERSON_THIRD,
    'jestem|mój|moja|moje|mojego|mojej|mojemu|moim|moją|u[ \\t]+mnie',
    // pierwsza osoba czasu przeszłego („doznałem”, „chorowałam”), ale nie narzędnik rzeczownika
    // („z udziałem”, „artykułem”) ani czas teraźniejszy z listu przewodniego („przesyłam”, „działam”)
    FIRST_PAST,
  ].join('|')})${NOT_LETTER_AFTER}|${PERSON_FORM}`,
  'i',
);
/**
 * Osoba w trzeciej osobie (rola, krewny, zaimek, pole formularza) bez autora pisma: przy zdarzeniu
 * pierwszą osobę sprawdza firstPersonIn, bo „mój raport”, „Jestem lekarzem” to autor w innej roli.
 */
const RE_PERSON_THIRD = nb(`(?:${PERSON_THIRD.join('|')})${NOT_LETTER_AFTER}|${PERSON_FORM}`, 'i');
/** Urząd po „Pan”, „Pani” („Pani Dyrektor”, „Pana Prezesa”) to adresat pisma, a nie osoba z danymi o zdrowiu. */
const OFFICE = `(?:Dyrektor|Prezes|Prezydent|Kierowni|Minist|Burmistrz|Wójt|Starost|Marszał|Rzeczni|Prokurator|Komorni|Mecenas|Dziekan|Rektor|Prorektor|Ordynator|Przewodnicząc|Kanclerz|Wojewod|Senator|Posł|Posel|Radn|Redaktor|Inspektor|Naczelni|Komendant|Profesor|Doktor|Sędzi|Koordynator|Sołty|Proboszcz)${L}`;
const RE_PERSON_CS = nl(
  `(?:Pan|Pani|Panu|Panią|Pana|Panem)${SP}(?!${OFFICE}${NLA})[${UP}]|\\[(?:PESEL|DATA-URODZENIA|NR-DOWODU)\\]`,
);
/** Para wyrazów z wielkiej litery, z których jeden jest imieniem („Jan Kowalski”, „Kowalski Jan”). */
const RE_CAP_PAIR = nl(`([${UP}][${LO}]+)${SP}([${UP}][${LO}]+)(?:-[${UP}][${LO}]+)?${NLA}`, 'g');
/** Dzieło przed autorem („Wykład prof. ”, „Książka ”, „artykuł dr. ”). */
const RE_WORK_BEFORE = nb(
  `(?:artykuł|referat|lekcj|wykład|prelekcj|prezentacj|konferencj|szkoleni|kurs|webinar|broszur|ulotk|poradnik|książk|publikacj|rozpraw|monografi|film|reportaż|wywiad|audycj|podcast)${L}(?:${SP}(?:prof|dr|doc|lek|mgr|hab)\\.?)*${SP}$`,
  'i',
);
const RE_TOPIC_AFTER_NAME = /^[ \t]+(?:o|nad)[ \t]/;
/** Imię z inicjałem nazwiska („Kacpra W.”, „Zuzannę M.”): zapis osoby w piśmie szkoły i ośrodka pomocy. */
const RE_NAME_INITIAL = nl(`([${UP}][${LO}]{2,})${SP}[${UP}]\\.(?![${LETTER}])`, 'g');
const isGivenName = (w: string): boolean => {
  const k = w.toLowerCase();
  return POLISH_FIRST_NAMES.has(k) && !NOUN_LIKE_FIRST_NAMES.has(k);
};
/** Patron instytucji przed imieniem („Szpital im. Józefa Babińskiego”, „im. dr. Jana Biziela”, „imienia ks. Jana Twardowskiego”). */
const RE_PATRON_BEFORE =
  /(?:im\.|imienia)[ \t]*(?:(?:dr|prof|ks|św|gen|bp|abp|płk|hm)\.?[ \t]*){0,2}$/i;
/** Pozycja pierwszej pary „imię nazwisko” w tekście albo -1. */
const namePairAt = memo(function namePairAt(s: string): number {
  RE_CAP_PAIR.lastIndex = 0;
  for (let m = RE_CAP_PAIR.exec(s); m; m = RE_CAP_PAIR.exec(s)) {
    // patron po „im.” („Szpital im. Józefa Babińskiego”) to nazwa instytucji, a nie osoba
    const patron = mtest(RE_PATRON_BEFORE, lookBack(s, m.index, 24));
    if (!patron && (isGivenName(m[1]) || isGivenName(m[2]))) return m.index;
    // para zachodzi na siebie („Pacjentka Maria Kowalska”): następny wyraz zaczyna kolejną parę
    RE_CAP_PAIR.lastIndex = m.index + m[1].length;
  }
  return obliqueNamed(s)[0]?.[0] ?? -1;
});
/**
 * Konkretna osoba wskazana w zdaniu ze statystyką („12 przypadków gruźlicy, w tym u Pana Nowaka”, „58 kart,
 * jedną z nich dla rodziny Pani Lis”, „z 45 uczniów choruje tylko Kamil Nowak”): liczebnik nie czyni wtedy
 * zdania statystyką bez osoby. Po znaku wyboru mogą stać przyimek, „rodziny” i jeden wyraz roli
 * („w tym u sołtysa Jana Nowaka”), a dalej osoba z tytułem, maska osoby albo para „imię nazwisko”.
 */
const RE_MEMBER_MARK = nl(
  `(?:[Ww]${SP}tym|[Jj]edn(?:a|ą|ego|ej|emu|o)${SP}z${SP}(?:nich|nas)|m\\.${SP0}in\\.|[Mm]iędzy${SP}innymi|[Ww]śród${SP}nich|[Tt]ylko|[Jj]edynie)${SP}(?:(?:u|wobec|dla|przy|od|do)${SP})?(?:(?:rodzin(?:y|ie|ą)|[${LO}]{4,})${SP}){0,2}(?:(?:u|wobec|dla|przy|od|do)${SP})?`,
  'g',
);
/** Między przecinkiem a znakiem wyboru tylko spójnik („, a w tym”, „, oraz m.in.”). */
const RE_MEMBER_JOIN = /^[ \t–-]*(?:(?:a|i|oraz|przy[ \t]+czym)[ \t]+)?$/iu;
/** Sprawca po znaku wyboru („w tym zgłoszonych przez”, „w tym przez Pana X zgłoszono”). */
const RE_MEMBER_BY = nb(`przez${NLA}`, 'i');
/** Czasownik zgłoszenia, rejestracji albo opracowania w członie: osoba za nim to autor, nie chory. */
const RE_MEMBER_AGENT_VERB = nb(
  `(?:zgłasza|zgłosi|zgłoszon|zgłoszeni|rejestrowa|zarejestrowa|raportowa|zaraportowa|przygotowa|opracowa|sporządzi|sporządza|zebra|zbiera|zestawi|prowadzi(?:ł|ła|li)?${NLA}|leczy(?:ł|ła)?${NLA}(?!${SP}się))`,
  'i',
);
/** Przyimek osoby, której dotyczy zdarzenie („w tym u”, „wobec”, „dla rodziny”). */
const RE_MEMBER_PATIENT_PREP = nb(`(?:u|wobec|dla|przy)${NLA}`, 'i');
const RE_MEMBER_PERSON = new RegExp(
  `^(?:(?:Pan(?:a|u|em|i|ią)?|Państw(?:a|u))${SP}[${UP}]|${PERSON_MASK_SRC})`,
);
const RE_MEMBER_PAIR = new RegExp(`^([${UP}][${LO}]{2,})${SP}[${UP}][${LO}]{2,}`);
export function namedMember(sentence: string): boolean {
  RE_MEMBER_MARK.lastIndex = 0;
  for (let m = RE_MEMBER_MARK.exec(sentence); m; m = RE_MEMBER_MARK.exec(sentence)) {
    // znak wyboru w tym samym członie co fraza albo zaraz po przecinku („, w tym u X”); nowy człon z własnym
    // orzeczeniem („, dane zebrał jedynie Pan X”, „, zestawienie przygotowała m.in. Pani Y”) mówi o autorze
    const between = sentence.slice(0, m.index);
    const cut = Math.max(
      between.lastIndexOf(','),
      between.lastIndexOf(';'),
      between.lastIndexOf(' – '),
      between.lastIndexOf(' - '),
    );
    if (cut >= 0 && !RE_MEMBER_JOIN.test(between.slice(cut + 1))) {
      if (m[0].length === 0) RE_MEMBER_MARK.lastIndex++;
      continue;
    }
    // sprawca czynności, a nie członek grupy: „przez” („w tym zgłoszonych przez Pana X”) albo czasownik
    // zgłoszenia lub opracowania bez przyimka osoby chorej („przypadki zgłaszał tylko lekarz X”)
    const clause = sentence.slice(cut + 1, m.index + m[0].length);
    if (
      mtest(RE_MEMBER_BY, m[0]) ||
      (mtest(RE_MEMBER_AGENT_VERB, clause) && !mtest(RE_MEMBER_PATIENT_PREP, m[0]))
    ) {
      if (m[0].length === 0) RE_MEMBER_MARK.lastIndex++;
      continue;
    }
    const rest = sentence.slice(m.index + m[0].length, m.index + m[0].length + 60);
    if (RE_MEMBER_PERSON.test(rest) || namePairAt(rest) === 0) return true;
    // para w przypadku zależnym („u sołtysa Jana Nowaka”): imię ze słownika w dowolnym przypadku
    const pair = RE_MEMBER_PAIR.exec(rest);
    if (pair && (isFirstNameGenitive(pair[1]) || isFirstNameLike(pair[1]))) return true;
    if (m[0].length === 0) RE_MEMBER_MARK.lastIndex++;
  }
  return false;
}
/**
 * Imię w przypadku zależnym jako przedziały [a, b): z nazwiskiem („Krystyny Pawlik”, „Grażynę Szczepaniak”),
 * po „u” („U Zosi stwierdzono”), w środku zdania („orzeczenie Kacpra”, „opiekuje się Jankiem”) i przed
 * czasownikiem bezosobowym („Zosi wystawiono”). Odpada adres i patron („ul. Marii Konopnickiej”,
 * „Konopnickiej 5”, „św. Jana”, „szkoły Marii Konopnickiej”, „gminy Kazimierza Wielka”), autor polecenia
 * („z upoważnienia Anny Nowak”) i dzieła („Książka Jolanty Nowak o…”, „Wykład dr. Jana Kowalskiego”), lekarz
 * z tytułem, nazwa z wielkich liter przed imieniem („Fundacji Anny Dymnej”), dwa imiona („Jana Pawła”),
 * mianownik, imię, które jest też rzeczownikiem („Róży”, „Pole”), i imię w przepisie albo w zdaniu
 * o grupie („Mieszkańcy… mogą”). Odrzucona para nie oddaje nazwiska dalszemu szukaniu („im. Ireny Sendlerowej”).
 */
const RE_OBL_NAME = new RegExp(
  `(?<![${LETTER}.])(?:([${UP}][${LO}]+)${SP}[${UP}][${LO}]{2,}(?:-[${UP}][${LO}]+)?|(?:([Uu])${SP})?([${UP}][${LO}]{2,})(?!${SP}[${UP}]))${NLA}(?![ \t]?\d)`,
  'g',
);
const RE_OBL_PREV = new RegExp(
  `(?:${NLB}(?:ul|al|os|pl|im|św|bł|ks|ulic|alej|plac|imieni|decyzj|poleceni|upoważnieni|zarządzeni|zleceni|podpis|wytyczn)[${LO}]*\.?|(?<=[${LETTER},;)][ \t]{1,4})(?!Pan(?:i|u|ią|a|em)?[ \t])[${UP}][${LETTER}]*|\d)${SP0}$`,
);
/** Instytucja, miejsce i dzieło przed imieniem: patron, nazwa miejscowości albo autor, a nie osoba z faktem o zdrowiu. */
const RE_OBL_NOUN = nb(
  `(?:szkoł|szkol|szpital|lice|gimnazj|przedszkol|żłob|burs|internat|uniwersytet|akademi|politechni|hospic|osiedl|pomnik|fundacj|stowarzysz|towarzyst|centr|instytut|klinik|poradni|ośrod|zesp[oó]ł|parafi|kości|muze|bibliotek|teatr|klub|związk|sanktuari|park|gmin|powiat|wojew|sołectw|nagrod|stypendi|książk|poradnik|film|reportaż|artykuł|wykład|prelekcj|referat|publikacj|audycj|felieton|spektakl|podcast|esej|wiersz)${L}(?:${SP}(?:dr|prof|doc|hab|mgr|inż|lek|med|ks)\\.?){0,4}${SP0}$`,
  'i',
);
/** Zdanie o grupie („Mieszkańcy… mogą”, „wszyscy”): imię w nim to nazwa; „nie można jej zostawić” mówi o osobie. */
const RE_OBL_RULE = nb(`(?:mogą|wszys(?:cy|tkie))${NLA}`, 'i');
const RE_OBL_MID = new RegExp(`[${LO},][ \t]{1,4}$`);
const RE_OBL_IMPERS = atStart(`${SP}(?:nie${SP})?[${LO}]{3,}(?:ono|ano|ęto|yto|ito)${NLA}`);
/** Temat po imieniu („Wywiad z Anną Nowak o depresji”, „Monografia Jana Kowalskiego o chorobie”): „o” z miejscownikiem robi z osoby autora lub rozmówcę; „o zasiłek”, „o świadczenie” (biernik) to prośba. */
const RE_OBL_ABOUT = atStart(
  `${SP}o${SP}(?!jej|swo)[${LO}]+(?:[uiy]|ach|ej|ym|im|[^nc]ie|[^i]e)${NLA}`,
);
/** Lokal z nazwą „u Basi” („Pensjonat u Basi”, „barze U Kasi”): rzeczownik z wielkiej litery przed „u”, który nie jest czynnością („Badanie u Zosi”), albo „U” w środku zdania. */
const RE_OBL_VENUE = new RegExp(
  `(?:[${UP}][${LO}]*(?<!(?:[nc]ie|cj[aęi]|oz[aęy]|tyk[aęi]|y))${SP}u|[${LETTER},]${SP}U)${SP}$`,
);
/** Imię na końcu krótkiego tytułu akcji, zbiórki lub programu w cudzysłowie („Pomóż Zuzi”, „Uśmiech dla Hani”); cytat wypowiedzi jest dłuższy. */
const RE_QUOTE_OPEN = /[„«“"][^„«“”»"\n]{0,24}$/;
const RE_QUOTE_CLOSE = /^[^„«“”»"\n]{0,8}[”»“"]/;
/** Imię w dowolnym przypadku („Zosi”, „Kacpra”, „Kacprowi”, „Jankiem”). */
const nameForm = (lw: string): boolean =>
  isFirstNameLike(lw) ||
  isFirstNameGenitive(lw) ||
  isMaleFirstNameGenitive(lw.replace(/(?:owi|em)$/, 'a'));
const NOUN_STEMS = [...NOUN_LIKE_FIRST_NAMES].map((n) => n.slice(0, -1));
const obliqueNamed = memo(function obliqueNamed(s: string): [number, number][] {
  const out: [number, number][] = [];
  // Wzorce całego tekstu liczone raz i dopiero przy pierwszej potrzebie: sprawdzane przy każdym
  // wyrazie z wielkiej litery dawały czas kwadratowy na długim wierszu („Pęknięta Szyba; Zużyte Opony; …”).
  let normative: boolean | undefined;
  let rule: boolean | undefined;
  const isNormative = (): boolean => (normative ??= mtest(RE_NORMATIVE, s));
  const isRule = (): boolean => (rule ??= mtest(RE_OBL_RULE, s));
  RE_OBL_NAME.lastIndex = 0;
  for (let m = RE_OBL_NAME.exec(s); m; m = RE_OBL_NAME.exec(s)) {
    const w = m[1] ?? m[3];
    const lw = w.toLowerCase();
    const at = m.index + (m[2] ? m[0].length - w.length : 0);
    const before = lookBack(s, at, 32);
    const form = nameForm(lw);
    const impers = mtest(RE_OBL_IMPERS, s.slice(m.index + m[0].length, m.index + m[0].length + 28));
    // Para na początku tekstu bez nic przed nią bywa patronem lub autorem uciętym na skrócie („im. | Ludwika
    // Rydygiera leczy”, „dr. | Jana Kowalskiego o…”): osobą jest tylko przed czasownikiem bezosobowym („Grażynie Nowak przyznano”).
    const ok = m[1]
      ? !isGivenName(w) &&
        !isFirstNameLike(m[0].slice(w.length).trim().split('-')[0]) &&
        (impers || /\S/.test(before))
      : !POLISH_FIRST_NAMES.has(lw) &&
        !isNormative() &&
        !NOUN_STEMS.some((n) => lw.startsWith(n)) &&
        (!!m[2] || mtest(RE_OBL_MID, before) || impers);
    const named =
      !mtest(RE_OBL_PREV, before) &&
      !mtest(RE_PATRON_BEFORE, before) &&
      !mtest(RE_OBL_NOUN, before) &&
      !mtest(RE_CLINICIAN_BEFORE, before);
    const author =
      mtest(RE_OBL_ABOUT, s.slice(m.index + m[0].length, m.index + m[0].length + 40)) ||
      (!!m[2] && mtest(RE_OBL_VENUE, s.slice(Math.max(0, m.index - 30), at))) ||
      (mtest(RE_QUOTE_OPEN, before) && mtest(RE_QUOTE_CLOSE, s.slice(m.index + m[0].length)));
    if (ok && form && named && !author && !isRule()) out.push([m.index, m.index + m[0].length]);
    // para z imieniem to jedna nazwa (osoba, patron, autor): jej nazwisko nie zaczyna nowego dopasowania
    if (m[1] && !form) RE_OBL_NAME.lastIndex = m.index + w.length;
  }
  return out;
});
const hasPerson = (w: string): boolean => mtest(RE_PERSON, w) || mtest(RE_PERSON_CS, w);
/**
 * Osoba przy trafieniu: rola, zaimek, „Pan”, „Pani” w szerszym oknie, a imię z nazwiskiem tylko
 * w tym samym zdaniu (nazwisko prezesa w zdaniu obok nie robi z raportu karty pacjenta).
 */
const personNear = (text: string, sentence: string, from: number, to: number): boolean =>
  hasPerson(personWindow(text, from, to)) ||
  ((namePairAt(sentence) >= 0 || tablePersonRowAt(text, from)) &&
    !mtest(RE_NAME_NOT_PATIENT, sentence));
/** Wiersze tabeli, w których passDelimitedTable zakrył osobę (patrz RedactCtx.tablePersonRows). */
let tableRows: RedactCtx['tablePersonRows'];
let tableRowsText: string | null = null;
let tableRowsStarts: number[] = [];
/** Numer wiersza z ostatniego trafienia tablePersonRowAt. */
let tableRowIndex = -1;
/**
 * Czy pozycja leży w wierszu tabeli z osobą zakrytą przez passDelimitedTable: tam przed zakryciem
 * stało imię i nazwisko, które w innym tekście daje namePairAt. Kotwica pochodzi z przebiegu tabeli
 * tego samego wywołania, a nie z samej maski w tekście, więc ponowna redakcja wyniku jej nie ma
 * (idempotencja). Wiersz liczy się tylko wtedy, gdy liczba wierszy tekstu się nie zmieniła i wiersz
 * dalej ma tę maskę.
 */
function tablePersonRowAt(text: string, at: number): boolean {
  if (!tableRows) return false;
  if (tableRowsText !== text) {
    tableRowsText = text;
    tableRowsStarts = [0];
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1))
      tableRowsStarts.push(i + 1);
  }
  if (tableRowsStarts.length !== tableRows.lines) return false;
  let lo = 0;
  let hi = tableRowsStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tableRowsStarts[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  const mask = tableRows.rows.get(lo);
  if (mask === undefined) return false;
  tableRowIndex = lo;
  const end = lo + 1 < tableRowsStarts.length ? tableRowsStarts[lo + 1] : text.length;
  return text.slice(tableRowsStarts[lo], end).includes(mask);
}
/**
 * Zdanie o grupie ludzi albo o kodzie ze słownika: imię i nazwisko w nim to prelegent czy autor,
 * a nie pacjent („Jan Kowalski omówił rozpoznanie astmy u dzieci”, „Kod J45 oznacza astmę; Jan
 * Kowalski jest autorem opracowania”).
 */
const RE_NAME_NOT_PATIENT = nb(
  `(?:u${SP}(?:dzieci|pacjentów|osób|chorych|kobiet|mężczyzn|seniorów|dorosłych|niemowląt|młodzieży|ludzi)|wśród${SP}[${LO}]+|oznacza(?:ją)?|słownik${L}|klasyfikacj${L}|statystyk${L}|mln)${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Reguła ogólna z podmiotem i zdaniem względnym („Pacjent, który choruje na astmę, może otrzymać
 * refundację”, „Chory, który cierpi na depresję, ma prawo…”): mowa o każdym takim pacjencie.
 * „Pracownik, który choruje na cukrzycę, przedstawił zaświadczenie” opisuje konkretną osobę.
 */
const RE_GENERIC_RULE = atStart(
  `[ \\t"„(]*[${UP}][${LO}]+(?:${SP}[${LO}]+)?${SP0},${SP0}któr${L}[^.!?\\n]{1,100}?,${SP0}(?:nie${SP})?(?:powin${L}|może|mogą|ma${SP}prawo|mają${SP}prawo|musi|muszą|przysługuj${L}|należy)${NOT_LETTER_AFTER}`,
);
const isGenericRule = (sentence: string): boolean =>
  mtest(RE_GENERIC_RULE, sentence) && !hasPerson(sentence) && namePairAt(sentence) < 0;

/** Czasownik o przyjmowaniu leku przez osobę („przyjmuje”, „zalecił”); „zaleca się” i „stosuje się do” nie. */
const RE_DRUG_VERB = nb(
  `(?:zalecił(?:a)?|zalecono|zaleca(?:m)?(?!${SP}się)|przyjmuj[eę]|przyjmował${PAST}|stosuj[eę](?!${SP}się)|stosował${PAST}(?!${SP}się)|zażyw(?:a|am)|zażywał${PAST}|bierze|biorę|brał${PAST}|włączył(?:a)?|włączono|ordynował(?:a)?|ordynowano|przepisał(?:a)?|przepisano|wypisał(?:a)?|wypisano|(?<!bez${SP8})recept[ęayą]${SP}na|na${SP}recepcie)${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Recepta jako dokument osoby („kod recepty przyjdzie smsem”, „e-recepta: Xanax 0,5 mg”). Sama nie jest
 * kotwicą: lek „bez recepty”, „na receptę” albo „wydawany z przepisu lekarza” to opis kategorii leku
 * w komunikacie GIF, ulotce czy ogłoszeniu apteki. Liczy się tylko przy osobie w zdaniu.
 */
const RE_RX_DOC = nl(`(?<!(?:bez|na|z)${SP8})(?:e-?)?recept(?:a|y|ę|ą|ie)${NOT_LETTER_AFTER}`, 'i');
/**
 * Recepta konkretnego pacjenta bez osoby w zdaniu: kod albo numer recepty („kod recepty przyjdzie
 * smsem”) i czynność pacjenta na recepcie („wykupiła receptę”, „odebrałem e-receptę”, „dostał receptę”).
 */
const RE_RX_OWN = nb(
  `(?:(?:kod(?:em|u)?|numer(?:em|u)?|nr|PIN)${SP}(?:e-?)?recept[yą]|(?:wykupił|kupił|odebrał|zrealizował|dostał|otrzymał)${PAST}${SP}(?:e-?)?recept[ęy])${NOT_LETTER_AFTER}`,
  'i',
);

/** Cena w zdaniu leku: faktura, cennik, lista refundacyjna. */
const RE_PRICE = nb(
  `(?:zł|PLN|kosztuj${L}|cen(?:a|y|ę|ie|ą)|brutto|netto)${NOT_LETTER_AFTER}`,
  'i',
);
const RE_MONEY = nb(`(?:zł|PLN)${NOT_LETTER_AFTER}`, 'i');

/* ── Leki ── */

/**
 * Substancje czynne (rdzeń bez końcówki fleksyjnej) i nazwy handlowe najczęściej spotykane
 * w polskich kartach i zaświadczeniach. Bez dawki ani „doraźnie” nazwa leku zostaje jawna,
 * bo wtedy to zwykle wzmianka w ulotce, cenniku albo przepisie.
 */
const DRUG_STEMS =
  // układ krążenia
  (
    'ramipryl peryndopryl enalapryl kaptopryl chinapryl lizynopryl bisoprolol metoprolol nebiwolol karwedilol ' +
    'propranolol amlodypin lerkanidypin nitrendypin werapamil diltiazem losartan walsartan telmisartan kandesartan ' +
    'hydrochlorotiazyd indapamid furosemid torasemid spironolakton eplerenon atorwastatyn rosuwastatyn simwastatyn ' +
    'ezetymib acenokumarol warfaryn rywaroksaban apiksaban dabigatran klopidogrel tikagrelor digoksyn amiodaron ' +
    'enoksaparyn ' +
    // cukrzyca, tarczyca, hormony
    'metformin gliklazyd glimepiryd sitagliptyn empagliflozyn dapagliflozyn liraglutyd semaglutyd dulaglutyd ' +
    'lewotyroksyn tiamazol prednizon prednizolon metyloprednizolon deksametazon hydrokortyzon ' +
    // płuca i alergia
    'salbutamol fenoterol formoterol salmeterol budezonid flutykazon beklometazon tiotropium montelukast ' +
    'cetyryzyn lewocetyryzyn desloratadyn feksofenadyn ' +
    // przewód pokarmowy
    'pantoprazol omeprazol esomeprazol lanzoprazol mesalazyn sulfasalazyn budesonid azatiopryn ' +
    // psychiatria i neurologia
    'sertralin escitalopram citalopram fluoksetyn paroksetyn fluwoksamin wenlafaksyn duloksetyn mirtazapin ' +
    'trazodon bupropion agomelatyn wortioksetyn kwetiapin olanzapin rysperydon arypiprazol klozapin haloperydol ' +
    'lamotrygin karbamazepin okskarbazepin lewetyracetam walproinian pregabalin gabapentyn topiramat ' +
    'alprazolam lorazepam diazepam klonazepam hydroksyzyn zolpidem melatonin donepezil memantyn lewodop ' +
    // ból i zapalenie
    'ibuprofen paracetamol ketoprofen deksketoprofen diklofenak naproksen metamizol tramadol morfin oksykodon ' +
    'fentanyl kodein nimesulid meloksykam celekoksyb ' +
    // antybiotyki i inne
    'amoksycylin klarytromycyn azytromycyn cefuroksym cyprofloksacyn lewofloksacyn doksycyklin nitrofurantoin ' +
    'metotreksat allopurynol kolchicyn alendronian ' +
    // nazwy handlowe
    'euthyrox letrox concor bisocard polpril tritace prestarium amlozek atoris siofor glucophage ventolin berodual ' +
    'symbicort seretide asertin zoloft xanax pramolan hydroxyzinum depakine lamitrin keppra ketonal nurofen ' +
    'ibuprom apap pyralgina clexane xarelto eliquis pradaxa encorton medrol controloc nolpaza polocard acard ' +
    'lantus humalog novorapid tresiba toujeo mixtard relanium tegretol medikinet concert ritalin strattera rispolept ketrel ' +
    'ketipinor zyprexa abilify convulex neurotop trittico mirzaten velaxin efectin elicea cipralex seroquel lorafen ' +
    // substancje bez typowej końcówki INN
    'heparyn tamsulosyn budezonid ceftriakson progesteron nusinersen risdiplam biperyden akamprozat naltrekson disulfiram spiriva'
  ).split(/\s+/);
/**
 * Końcówka fleksyjna po rdzeniu leku („sertraliną”, „salbutamolu”, „Euthyroxem”, „Concorze”), a nie
 * dowolne litery: „Concordia” (ubezpieczyciel) czy „Acardia” to nie odmiana leku, tylko inne słowo.
 */
const DRUG_INFL = `(?:a|ą|ę|e|i|y|u|em|ie|iem|ze|zie|cie|ów|om|owi|ami|ach)?`;
/** Nazwa leku z końcówką („sertraliną”, „salbutamolu”, „Euthyroxu”), wielka litera na początku dozwolona. */
const DRUG_NAME = `${NLB}(?:${DRUG_STEMS.map((s) => `[${s[0]}${s[0].toUpperCase()}]${escapeRe(s.slice(1))}`).join('|')})${DRUG_INFL}${NOT_LETTER_AFTER}`;
const RE_DRUG_NAME = new RegExp(DRUG_NAME, 'i');
/** Człon nazwy handlowej po nazwie („Euthyrox N”, „Depakine Chrono”, „Concor Cor”). */
const DRUG_MOD = `(?:${SP}(?:N|SR|XR|CR|XL|ODT|Chrono|Forte|Retard|Mite|Max|Plus|Duo|Combi|Comp|HCT|Neo|Rapid|Long|Mini|Cor|Junior)${NLA})?`;
const NUM = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:mg|g|µg|μg|mcg|ml|j\.?m\.?|jm|j\.|IU)`;
/** Jednostki typowo lekowe: bez „g” i „ml”, które stoją też w zaleceniach dietetycznych i protokołach. */
const UNIT_DRUG = String.raw`(?:mg|µg|μg|mcg|j\.?m\.?|jm|j\.|IU)`;
/** Dawka: liczba i jednostka („50 mg”, „1 g”, „2,5 mg”, „100 µg”, „10 j.”, „5 mg/ml”). */
const doseOf = (unit: string): string =>
  String.raw`${NUM}(?:${SP0}\/${SP0}${NUM})?[ \t]?${unit}(?:${SP0}\/${SP0}(?:ml|dobę|d|24[ \t]?h))?${NLA}`;
const DOSE = doseOf(UNIT);
const DOSE_DRUG = doseOf(UNIT_DRUG);
/**
 * Droga podania w zleceniu („s.c.”, „i.m.”, „p.o.”, „doustnie”, „podskórnie”). Skróty tylko z kropką
 * między literami: gołe „po”, „im”, „iv” to przyimek, zaimek albo numer.
 */
// Kropka po skrócie należy do skrótu tylko przed dalszym ciągiem zalecenia („s.c. raz dziennie”);
// na końcu zdania („i.m. Stan dobry.”) zostaje, żeby kolejne zdanie nie dołączyło do maski.
// Dalszy ciąg nazwany wprost, bo wzorce leków mają flagę „i” i klasa małych liter łapie też wielkie.
const ROUTE_DOT = String.raw`(?:\.(?=[ \t]{0,8}(?:\d|[,;(]|(?:raz|dwa|trzy|co|rano|wieczorem|na|dziennie|doraźnie|przez|w)${NLA})))?`;
const ROUTE = String.raw`(?:(?:s\.c|i\.v|i\.m|p\.o|s\.l)${ROUTE_DOT}|doustnie|podskórnie|dożylnie|domięśniowo|wziewnie|podjęzykowo|doodbytniczo|przezskórnie|dopochwowo|donosowo)${NLA}`;
const RE_ROUTE = nl(`${ROUTE}`);
/**
 * Pozycja dawkowania: „2 x dziennie”, „1-0-1”, „raz dziennie”, „2 razy w tygodniu”, „rano”, „na noc”,
 * „na czczo”, „co 8 godzin”, „doraźnie” i droga podania („s.c.”, „doustnie”).
 */
const DOSING_ITEM = String.raw`(?:\d[ \t]?x[ \t]?(?:dziennie|\d+|na${SP}dobę|w${SP}tygodniu)|\d(?:-\d){2}|(?:raz|dwa${SP}razy|trzy${SP}razy|\d[ \t]?razy)${SP}(?:dziennie|na${SP}dobę|w${SP}tygodniu)|rano|wieczorem|na${SP}noc|na${SP}czczo|co${SP}\d{1,2}[ \t]?(?:godzin[ay]?|h)|dziennie|doraźnie|${ROUTE})${NLA}`;
// Jeden odstęp z opcjonalnym przecinkiem: dwa sąsiednie [ \t]* dawały wykładnicze cofanie na długich ciągach spacji.
const DOSING = `(?:${SP0}(?:,${SP0})?${DOSING_ITEM})*`;
const DOSING_REQ = `(?:${SP0}(?:,${SP0})?${DOSING_ITEM})+`;
const DRUG_FORM = String.raw`(?:${SP}(?:w${SP}dawce(?:${SP}dobowej)?|tabl\.|kaps\.|tabletk[${LO}]*|kapsułk[${LO}]*)(?:${SP0}:)?)?`;
const INSULIN_KIND = `(?:aspart|lispro|glargin[${LO}]*|detemir|degludek|glulizyn[${LO}]*|ludzk[${LO}]*|NPH|izofanow[${LO}]*)`;
const RE_DRUG = new RegExp(
  `(?:${DRUG_NAME}${DRUG_MOD}(?:${DRUG_FORM}${SP}(?:${DOSE}${DOSING}|${NUM}${DOSING_REQ})|${SP}doraźnie${NLA})|${NLB}[Ii]nsulin[${LO}]{0,3}${SP}${INSULIN_KIND}${NLA}(?:${SP}${DOSE}${DOSING})?)`,
  'gi',
);
const LINE_END = `${SP0}(?:[.;,]${SP0})?$`;
const LIST_HEAD = String.raw`^${SP0}(?:[-•*]${SP0}|\d{1,2}[.)]${SP0})?`;
/** Cały wiersz listy to lek ze słownika („salbutamol doraźnie”, „insulina aspart”). */
const RE_DRUG_LINE = new RegExp(`${LIST_HEAD}(?:${RE_DRUG.source})${LINE_END}`, 'i');
/** Wiersz „nazwa dawka” dla leku spoza słownika („Xyzanol 10 mg”), tylko z jednostką lekową. */
const RE_DOSE_LINE = new RegExp(
  `${LIST_HEAD}[${LETTER}][${LETTER}-]{2,30}(?:${SP}[${LETTER}][${LETTER}-]{2,30})?${DRUG_FORM}${SP}${DOSE_DRUG}${DOSING}${LINE_END}`,
);
const RE_HAS_DOSE = new RegExp(String.raw`(?<![\d${LETTER}])${DOSE}|${DOSING_ITEM}`, 'i');

/* ── Frazy opisowe ── */

/** Części ciała w dopełniaczu po nazwie urazu („złamania kości promieniowej”). */
const ANATOMY = [
  'klatki[ \\t]+piersiowej',
  'rdzenia[ \\t]+kręgowego',
  'kości',
  'kość',
  'więzadła',
  'więzadeł',
  'ścięgna',
  'ścięgien',
  'łąkotki',
  'kręgosłupa',
  'kręgu',
  'kręgów',
  'głowy',
  'czaszki',
  'mózgu',
  'szyi',
  'barku',
  'łokcia',
  'nadgarstka',
  'ręki',
  'dłoni',
  'palca',
  'palców',
  'przedramienia',
  'ramienia',
  'obojczyka',
  'łopatki',
  'żebra',
  'żeber',
  'miednicy',
  'biodra',
  'uda',
  'kolana',
  'kolan',
  'podudzia',
  'goleni',
  'kostki',
  'stawu',
  'stawów',
  'stopy',
  'stóp',
  'pięty',
  'nosa',
  'twarzy',
  'żuchwy',
  'szczęki',
  'oczodołu',
  'oka',
  'zęba',
  'zębów',
  'śledziony',
  'wątroby',
  'nerki',
  'płuca',
  'mostka',
  'nogi',
  'nóg',
  'rąk',
  'kończyny(?:[ \\t]+(?:górnej|dolnej))?',
  'kończyn(?:[ \\t]+(?:górnych|dolnych))?',
].join('|');
/** Części ciała w mianowniku i bierniku po imiesłowie urazu („złamana ręka”, „zerwane więzadło”). */
const ANATOMY_NOM = [
  'ręka',
  'rękę',
  'ręce',
  'noga',
  'nogę',
  'nogi',
  'kość',
  'kości',
  'więzadło',
  'więzadła',
  'ścięgno',
  'ścięgna',
  'łąkotka',
  'łąkotkę',
  'obojczyk',
  'bark',
  'nadgarstek',
  'kostka',
  'kostkę',
  'żebro',
  'żebra',
  'palec',
  'palce',
  'kolano',
  'łokieć',
  'ramię',
  'przedramię',
  'kręg',
  'nos',
  'szczęka',
  'szczękę',
  'żuchwa',
  'żuchwę',
  'miednica',
  'miednicę',
  'stopa',
  'stopę',
  'udo',
  'biodro',
  'łopatka',
  'łopatkę',
  'czaszka',
  'czaszkę',
].join('|');
/** Przymiotnik w nazwie urazu po części ciała („udową”, „krzyżowe”, „poboczne”, „przednie”, „tylne”). */
const INJURY_ADJ = `[${LO}]{2,}(?:owe|owa|ową|owy)|[${LO}]{3,}(?:ne|na|ną|ny)|przedni[${LO}]{0,3}|tyln[${LO}]{0,3}`;
/** Strona ciała przed częścią ciała („złamania prawej nogi”, „stłuczenia lewego barku”). */
const SIDE = '(?:(?:lew|praw)(?:ej|ego|ych)[ \\t]+)?';
/** Dopełniacz techniczny po części ciała: „klatki schodowej”, „kolana instalacji”, „ramienia dźwigu”. */
const TECH_AFTER = `(?!${SP}(?:schodow|brukow|instalacj|dźwig|żuraw|maszyn|rur|wodn|kanalizac|gazow|hydraulic|urządze|pojazd|most|konstrukc|słup|fundament|cylindr|strop|belk|ścian|dach|wał|silnik|tłok|kolumn|filar|dźwigar|kratownic|stalow|betonow|żelbet|nośn|krokw|balustrad|robot|stoł|stół|krzes|łóżk|mebl|kran|zawor|okn|drzwi|wysięgnik|koparki|ładowark)${L})`;
const ADJ = `[${LO}]{3,}(?:ej|ego|ych|ich|nej|owej|owego|nego)`;
const BODY_ACC =
  `(?:(?:lew|praw)[ąyea]${SP})?(?:nogę|nogi|rękę|ręce|kostkę|bark|kolano|nadgarstek|łokieć|palec|palce|kciuk|żebro|żebra|obojczyk|` +
  `kość(?:${SP}${ADJ})?|kręgosłup|staw(?:${SP}${ADJ})?|nos|szczękę|żuchwę|biodro|stopę|ramię|przedramię|udo|piszczel|` +
  `więzadło(?:${SP}${ADJ}){0,2}|ścięgno(?:${SP}Achillesa)?|łąkotkę|miednicę|łopatkę)`;
const BODY_LOC =
  '(?:[ \\t]+(?:w|we)[ \\t]+(?:kostce|kolanie|nadgarstku|łokciu|barku|biodrze|stawie|udzie|kostkach|kolanach))?';
const SPECIALIST =
  'psychiatry psychiatrów psychoterapeuty psychologa onkologa kardiologa neurologa diabetologa endokrynologa ' +
  'ginekologa ortopedy reumatologa gastroenterologa urologa pulmonologa nefrologa hematologa fizjoterapeuty ' +
  'dermatologa alergologa okulisty laryngologa seksuologa';
const SPEC_RE = SPECIALIST.split(' ').join('|');
/**
 * Substancja albo czynność nałogu po „uzależniony od”, „uzależnienie od”: zamknięta lista, bo „gmina
 * uzależniona od dotacji” i „firma uzależniona od dostawcy” to zależność, a nie nałóg.
 */
const SUBST = `(?:alkoholu|narkotyków|opioidów|opiatów|leków(?:${SP}(?:nasennych|uspokajających|przeciwbólowych))?|hazardu|amfetaminy|metamfetaminy|marihuany|kokainy|heroiny|dopalaczy|mefedronu|benzodiazepin|nikotyny|substancji${SP}psychoaktywnych|środków${SP}odurzających|gier${SP}(?:hazardowych|komputerowych))`;

/** Odstęp we frazie: spacje albo jedno łamanie wiersza (OCR, wąska kolumna, tabela). */
const WS = String.raw`(?:${SP4}|[ \t]{0,4}\r?\n[ \t]{0,8})`;
/** Rodzaj niezdolności i uzależnienie od substancji: wspólne części fraz orzeczenia i leczenia. */
const INCAP_KIND = `(?:(?:całkowitej|częściowej|trwałej|okresowej)${WS})?`;
const ADDICTION = `uzależnie(?:ń|nia)(?:${WS}od${WS}${SUBST})?`;
/** Wyraz w dopełniaczu między urazem a częścią ciała („złamanie trzonu kości”, „stłuczenie odcinka szyjnego kręgosłupa”). */
const INJ_GEN = `(?:[${LO}]{3,}(?:a|u|y|i|ej|ego)${WS}){0,2}`;

/*
 * Nazwa choroby po budowie słowa, a nie ze słownika całych nazw: przyrostki medyczne (-opatia,
 * -algia, -oza, -emia krwi), przedrostek dys- zaburzeń rozwojowych, nazwy guzów, przedrostek niedo-
 * ubytku funkcji, infekcje. Słowa ogólne o tej samej budowie odpadają przez pełny przyrostek
 * („sympatia”, „empatia” nie mają „-opatia”) albo wyjątek („diagnoza”, „prognoza”, „nostalgia”,
 * „glukoza”, „symbioza”, „wirtuoza”). „Dysfunkcja” („rodzina dysfunkcyjna”) nie jest rozpoznaniem.
 */
const DX_MORPH = [
  `[${LO}]{2,}opati${L}`,
  `(?!nostalg)[${LO}]{2,}algi${L}`,
  // -oza choroby stoi po rdzeniu greckim; rdzenie polskie z „-oz-” to pojazd i transport („przewozy”,
  // „betonowozy”, „przewozie” od „wozić”), pogoda („przymrozy”), „groza” i „proza”; cukry i słowa
  // ogólne odpadają też w złożeniach („galaktoza”, „prediagnoza”), bo wyjątek stoi tuż przed „-oza”
  `[${LO}]{4,}(?<!(?:diagn|progn|metamorf|symbi|hipn|apote|gluk|frukt|lakt|celul|sachar|dekstr|malt|wirtu|mafi|kolch|kołch|sowch|w|mr|gr|pr))oz(?:a|y|ę|ą|ie|om)`,
  // -emia stanu krwi („ischemia”, „anemia”); „akademia”, „premia”, „chemia”, „epidemia”, „ziemia”, „podziemia”,
  // „brzemię” i „drzemią” mają tę samą końcówkę
  `(?:[${LO}]{3,}(?<!akad|pand|epid|end|blasf|boh|zi|rz|pr|(?<!s)ch)|an|ur)emi(?:a|i|ę|ą|ach|ami)|[${LO}]*glikemie|[${LO}]{3,}plegi${L}|[${LO}]{3,}itis`,
  `dys(?:leksj|ortografi|grafi|kalkuli|praksj|lali|fagi|artri|plazj|toni|kinez|trofi|rytmi|menore)${L}`,
  `(?:chłoniak|mięśniak|czerniak|glejak|tłuszczak|włókniak|naczyniak|szpiczak|gruczolak|oponiak|nerwiak|kostniak)${L}`,
  `(?:gruźlic|łuszczyc|miażdżyc|zakrzepic|kamic|żółtacz|grzybic|posocznic)${L}`,
  `celiaki${L}|anafilaksj${L}|wstrząs${L}${WS}anafilaktyczn${L}`,
  `niedo(?:wład|słuch|widzeni|krwistoś|żywieni|tlenieni)${L}`,
  // „niedorozwój” bez dopełnienia medycznego to przenośnia z pism samorządu („niedorozwój sieci
  // kanalizacyjnej”, „rynku pracy”, „komunikacji publicznej”); choroba tylko z rodzajem albo narządem
  `niedorozw(?:ój|oju|ojem)${WS}(?:(?:umysłow|intelektualn|psychiczn|psychoruchow|fizyczn|ruchow|płciow)${L}|narząd(?:u|ów)|${SIDE}(?:${ANATOMY}|serca|móżdżku|ucha|uszu|oczu|gałki${WS}ocznej|tarczycy|macicy|jajnik(?:a|ów)|szkliwa|żuchwy)${NLA})`,
  `autyzm${L}|afazj${L}|demencj${L}|otępieni${L}|nerwic${L}|migren${L}|fobi(?:a|i|ę|ą)`,
  `gryp(?:a|y|ę|ą|ie)|angin(?:a|y|ę|ą|ie)|osp(?:a|y|ę|ą|ie)(?:${WS}wietrzn${L})?|różyczk${L}|szkarlatyn${L}|seps(?:a|y|ę|ą|ie)`,
].join('|');
/** Skrót rozpoznania pisany wersalikami („ADHD”, „PTSD”, „POChP”); bez skrótów z innym znaczeniem (SM, AZS, MPD). */
const DX_ACRONYM = 'ADHD|PTSD|POChP|ChAD|OCD|FASD|RZS|SMA|IBS|GERD|AIDS|ZZSK';
/**
 * Nazwisko w nazwie zespołu albo choroby („zespół Aspergera”, „choroba Leśniowskiego-Crohna”). Odpada
 * rzeczownik odczasownikowy i przymiotnik z nazwy instytucji („Zespół Wsparcia”, „Zespół Szybkiego
 * Reagowania”, „Zespół Kontroli”), bo eponim kończy się inaczej.
 */
const EPONYM = `[${UP}][${LO}'’é]{2,}(?:-[${UP}][${LO}'’é]{2,})?(?<!(?:ni|ci|si|zi|ji|dzi)a|[${LO}](?:ego|ej|ych|ości|i|y|ów|u|ł))`;
/** Określenie medyczne zespołu („zespół hiperkinetyczny”); „zespół redakcyjny”, „zespół orzekający” to grupa ludzi. */
const ZESP_MOD = `(?:hiperkinetyczn|depresyjn|abstynencyjn|nerczycow|metaboliczn|bólow|korzeniow|otępienn|psychoorganiczn|odstawienn)${L}|zależności${WS}(?:alkoholowej|od)|stresu${WS}pourazowego|jelita${WS}drażliwego|cieśni${WS}nadgarstka|policystycznych${WS}jajników|niespokojnych${WS}nóg|przewlekłego${WS}zmęczenia`;
/** Określenie medyczne choroby albo zaburzeń: rodzaj, narząd, funkcja („choroba otępienna”, „zaburzenia snu”). */
const CHOR_MOD =
  `(?:otępienn|nowotworow|psychiczn|afektywn|neurologiczn|metaboliczn|zakaźn|wrodzon|genetyczn|autoimmunologiczn|zwyrodnieniow|reumatyczn|reumatoidaln|dwubiegunow|wieńcow|niedokrwienn|nadciśnieniow|alkoholow|zawodow|wrzodow|refluksow|psychotyczn|lękow|depresyjn|adaptacyjn|obsesyjn|ruchow|przewlekł|oddechow)${L}` +
  `|krążenia(?!${WS}[${LO}]+(?:i|ów|ych|a)${NLA})|(?:nerek|wątroby|płuc|serca|tarczycy|naczyń|stawów|kręgosłupa|oczu|skóry|krwi|jelit|trzustki|osobowości|odżywiania|snu|mowy|słuchu|wzroku|nastroju|rytmu${WS}serca|integracji${WS}sensorycznej|ze${WS}spektrum${WS}autyzmu)${NLA}`;
/**
 * Zespół, choroba, zaburzenia i niewydolność z określeniem medycznym („niewydolność krążenia”, nie
 * „niewydolność systemu”), porażenie z rodzajem albo nerwem („mózgowe porażenie dziecięce”, „porażenie
 * nerwu twarzowego”); bez nagłówka pola („Choroby przewlekłe:”).
 */
const DX_NAMED = `(?:${cap('zesp')}(?:ół|ołu|ołem|ole)${WS}(?:${ZESP_MOD}|${EPONYM}(?![ \t]{1,4}[${UP}]))|${cap('chor')}(?:ob(?:a|y|ę|ą|ie|om)|ób)${WS}(?:${CHOR_MOD})|(?:${cap('zaburze')}(?:nie|nia|niem|niu|ń|niami)|${cap('niewydoln')}oś(?:ć|ci|cią))${WS}(?:${CHOR_MOD})|${cap('mózgow')}(?:e|ego|ym)${WS}porażeni(?:e|a|em|u)|${cap('poraże')}(?:nie|nia|niem|niu)${WS}(?:(?:mózgow|dziecięc|połowicz|spastyczn|kończyn)${L}|nerwu(?:${WS}[${LO}]{3,}ego)?))(?!${SP0}:)`;
/** Alergen po „alergia na”, „uczulenie na”: „alergia na polityków” to przenośnia. */
const ALLERGEN =
  'białk|mlek|mlecz|orzech|orzesz|arachid|pyłk|pyłek|roztocz|sierś|kurz|penicylin|antybiotyk|lek|jad|gluten|laktoz|jaj|ryb|owoc|truskaw|cytrus|użądleni|lateks|nikiel|nikl|soj|pszen|zbóż|seler|gorczyc|sezam|skorupiak|mięczak|pokarm|traw|brzoz|sulfonamid|aspiryn|ibuprofen|jod|kontrast|pleś|kakao|czekolad|miód|miod|kiwi';

type Anchor = (text: string, starts: number[], from: number, to: number, mask: string) => boolean;

interface Phrase {
  re: RegExp;
  /** Nazwa choroby albo urazu: w drugim przebiegu także z kotwicą osoby (diseaseAnchor). */
  late?: boolean;
  /** Czy fraza sama wskazuje osobę i nie potrzebuje kotwicy w zdaniu. */
  self?: boolean;
  /** Własna kotwica zamiast medycznej (ciąża, pobyt w szpitalu psychiatrycznym). */
  anchor?: Anchor;
}

const dx = (p: Phrase): Phrase => ({ ...p, late: true });
const phrase = (src: string, self = false, anchor?: Anchor): Phrase => ({
  re: nb(`(?:${src})${NOT_LETTER_AFTER}`, 'gi'),
  self,
  anchor,
});

/** Zdanie warunkowe albo względne przed frazą („Jeżeli pracownica jest w ciąży…”, „która jest w ciąży”). */
const RE_CONDITIONAL = nb(
  `(?:jeżeli|jeśli|gdy|gdyby|kiedy|o${SP}ile|któr${L}|kto)${NOT_LETTER_AFTER}`,
  'i',
);
const sentenceHead = (text: string, starts: number[], from: number): string =>
  text.slice(Math.max(starts[sentenceIndex(starts, from)], from - SPAN), from);
const populationSubject = (text: string, starts: number[], from: number): boolean =>
  mtest(RE_POPULATION_SUBJECT, sentenceHead(text, starts, from));
/**
 * Przed nazwą terapii: kierunek nauki i dostęp (grupa 1: „studia z fizjoterapii”, „szkoleń z dogoterapii”,
 * „kolejki do”) albo zawód, kwalifikacja, placówka i rzecz tuż przed nią („instruktor hipoterapii”, „działu
 * rehabilitacji i fizjoterapii”, „sprzęt do magnetoterapii”, „na usługi fizjoterapii”). Wykonawca po budowie
 * słowa (-ator, -ktor, -wca) dopuszcza dwa wyrazy przed „z” („koordynatorka zajęć z ludoterapii”).
 */
const RE_THERAPY_BEFORE = nb(
  `(?:(studi|kierun|specjalizacj|szkoł|szkole[nń]|technik|magist|licencjat|dyplom|przedmiot|egzamin|wykład|kolejk|dostęp)${L}(?:${SP}[${LO}]{3,}){0,2}|(?:trener|nauczyciel|absolwent|dzia[łl]|gabine[ct]|pracowni|zakład|stowarzysz|fundacj|program|metod|kurs|certyfika|zesp[oó][łl]|sprzęt|urządze|aparat|salon|sklep|(?<!z[ \t])usług)${L}(?:${SP}[${LO}]+${SP}(?:i|oraz))?|[${LO}]{2,}(?:ator|ktor|wc)${L}(?:(?:${SP}[${LO}]{3,}(?<!ł|ła|li|ło)){1,2}(?=${SP}(?:z|ze|w${SP}zakresie)${SP}$))?)${SP}(?:(?:z|ze|do|w${SP}zakresie)${SP})?$`,
  'i',
);
/** Terapeuta stosuje terapię wobec innych („jest terapeutką i stosuje muzykoterapię”): metoda pracy, a nie leczenie. */
const RE_THERAPY_USE = nb(`(?:stosuj|wykorzystuj)${L}${SP}$`, 'i');
/**
 * Terapia jako kierunek, zawód, temat („szkolenie z zakresu…”, „konferencja o fizjoterapii”) albo placówka;
 * chemio-, radio-, immuno-, insulinoterapia i dializy tylko jako kierunek i dostęp.
 */
const therapyName = (t: string, st: number[], a: number, b: number, mask: string): boolean => {
  const lb = lookBack(t, a, 50);
  const r = RE_THERAPY_BEFORE.exec(lb);
  if (r?.[1]) return true;
  // przyczyna medyczna po terapii („kurs fizjoterapii po udarze”) robi z kursu leczenie osoby
  const next = ahead(t, b, 40);
  const c = /^[ \t]+((?:po|z[ \t]+powodu)[ \t])?/.exec(next);
  if ((c?.[1] && hasMedVocab(next)) || next.slice(c?.[0].length).startsWith(mask)) return false;
  const w = t.slice(a, b);
  if (/^(?:chemio|radio|immuno|insulino|dializ)/i.test(w)) return false;
  // „o” z miejscownikiem tematu („pracę o muzykoterapii”), ale nie czyjejś („o fizjoterapii syna”)
  const about = /(?:^|[ \t(])o[ \t]+$/.test(lb) && w.endsWith('i') && !mtest(RE_OWNER_AFTER, next);
  return (
    !!r ||
    about ||
    placeBefore(t, a) ||
    topicBefore(t, a, w) ||
    (mtest(RE_THERAPY_USE, lb) && staffBefore(t, a, w, st) && !/^[ \t]+u[ \t]/.test(next))
  );
};
/** Kotwica medyczna albo konkretna osoba w zdaniu, ale nie w regule ogólnej ani zdaniu warunkowym. */
const personAnchor: Anchor = (text, starts, from, to, mask) => {
  if (medicalAnchored(text, starts, from, to, mask)) return true;
  const sentence = sentenceAt(text, starts, from, to);
  if (mtest(RE_CONDITIONAL, sentenceHead(text, starts, from)) || isGenericRule(sentence))
    return false;
  return personNear(text, sentence, from, to);
};
/** Personel szpitala („pielęgniarka w szpitalu psychiatrycznym”, „pracuje w…”) to miejsce pracy, a nie pobyt. */
const RE_HOSPITAL_STAFF = nb(
  `(?:pracuj${L}|pracował${L}|zatrudni${L}|praktyk${L}|staż${L}|dyżur${L}|wolontariu${L}|lekar${L}|lekark${L}|pielęgniar${L}|ordynator${L}|kierowni${L}|dyrektor${L}|psycholog${L}|terapeut${L}|personel${L}|ratowni${L}|salow${L}|sanitariusz${L})${NOT_LETTER_AFTER}`,
  'i',
);
const stayAnchor: Anchor = (text, starts, from, to, mask) =>
  !mtest(RE_HOSPITAL_STAFF, sentenceHead(text, starts, from)) &&
  personAnchor(text, starts, from, to, mask);

/**
 * Objaw, stan i zaburzenie bez nazwy choroby, jednoznacznie medyczne: wyraz wieloznaczny tylko
 * z dopełnieniem objawu („halucynacje słuchowe”, nie „halucynacje modelu AI”; „urojenia” po „ma”, nie „to urojenia, a nie fakty”;
 * „napady paniki”, nie „napady rabunkowe”; „drżenie rąk”, nie „drżenie
 * konstrukcji”; „nadwrażliwość dotykowa”, „zakrzep żyły”), stan przewlekły po przysłówku
 * („przewlekle chory”, „schorowana”).
 */
const SYMPTOM = [
  `nietrzym(?:ani${L}|ując${L})${WS}(?:moczu|stolca)`,
  `odleżyn${L}(?:${WS}(?:w${WS})?okolicy${WS}[${LO}]{3,}(?:ej|ego))?`,
  `pęcherz${L}${WS}neurogenn${L}`,
  `urojeni(?:a|e|ami|om|ach)${WS}(?:prześladowcz|ksobn|wielkościow|zazdrości|hipochondryczn|nihilistyczn|oddziaływania)${L}|(?<=${NLB}(?:ma|miewa|miał|miała|doznaje|doznawał|doznawała|przejawia|zgłasza|występują|występowały|pojawiły${SP}się|pojawiają${SP}się)${SP4})urojeni(?:a|e)|urojeni(?:a|e|ami|om|ach)(?=${SP}i${SP}(?:omam|halucynacj))`,
  `(?:omam(?:y|ów|ami|ach)?|halucynacj${L})${WS}(?:słuchow|wzrokow|węchow|czuciow|dotykow|imperatywn)${L}|halucynacj${L}(?=${SP}i${SP}(?:omam|urojeni))`,
  `(?:echo|kopro|pali)lali${L}`,
  `nadwrażliwoś(?:ć|ci|cią)${WS}(?:dotykow|słuchow|sensoryczn|wzrokow|smakow|węchow)${L}`,
  `napad(?:y|ów|u|ami|em|ach)?${WS}(?:paniki|lęku|lękow${L}|złości|agresji|drgawek|drgawkow${L}|duszności|padaczkow${L}|szału|astmy)`,
  `samookalecze${L}|samouszkodze${L}|myśl(?:i|ami)${WS}samobójcz${L}|prób(?:a|y|ę|ą|ie|ach)?${WS}samobójcz${L}`,
  `(?:brak|braku|brakiem)${WS}mowy${WS}czynnej`,
  `całościow${L}${WS}zaburze${L}${WS}rozwoju`,
  `drżeni(?:e|a|em|u)${WS}(?:rąk|ręki|głowy|kończyn|mięśni|powiek)`,
  `zakrzep(?:u|ie|em|y|ów)?${WS}(?:żył|tętnic)${L}(?:${WS}[${LO}]{3,}(?:ej|ego|ych|ki|cy)){0,3}`,
  `(?:schorowan|(?:przewlekle|obłożnie|nieuleczalnie|terminalnie)${WS}chor)(?:y|a|ą|ym|ego|ej)`,
].join('|');
/** Uraz z częścią ciała („złamanie kości nosa”, „zasinienie lewego przedramienia”, „otarcie naskórka kolana”). */
const INJURY = `(?:(?:stłuczeni|złamani|zwichnięci|skręceni|zerwani|naderwani|pęknięci|oparzeni|wstrząśnieni|zasinieni|zaczerwienieni|otarci|zadrapani|podbiegnięci)${L}|uraz(?:u|em|y|ów|ie|ami|ach)?)${WS}${INJ_GEN}${SIDE}(?:${ANATOMY})${NLA}${TECH_AFTER}(?:${WS}(?:${ADJ}|${SIDE}(?:${ANATOMY})${NLA}${TECH_AFTER})){0,4}`;
/** Narządy po nazwie nowotworu („nowotwór jelita grubego”, „rak szyjki macicy”). */
const ORGAN_CA = `jelita(?:${SP}grubego)?|prostaty|szyjki${SP}macicy|trzustki|żołądka|skóry|krtani|jajnika|nerki`;
// Frazy, które same wskazują osobę, idą pierwsze: ich maska jest kotwicą dla fraz dalej.
const PHRASES: Phrase[] = [
  // nałogi: czasownik osobowy w liczbie pojedynczej wskazuje osobę, ale nie w zdaniu względnym
  // ani po „kto” („osoby, które nadużywają alkoholu”, „kto nadużywa alkoholu, podlega…”)
  phrase(
    `(?<!(?:któr${L}|kto)${SP8})nadużyw(?:a|ał|ała)${SP}(?:alkoholu|narkotyków|leków|substancji${SP}psychoaktywnych)`,
    true,
  ),
  // „jest nosicielem HCV”, „była zakażona wirusem HIV”: łącznik wskazuje osobę
  phrase(
    `(?<=(?:${capAlt('jest|był|była|został|została|jestem|byłem|byłam|zostałem|zostałam')})${SP8})(?:nosiciel(?:em|ką)${SP}(?:wirusa${SP})?(?:HCV|HBV|HIV|WZW${SP}typu${SP}[BC])|zakażon[ya]${SP}(?:wirusem${SP})?(?:HIV|HCV|HBV))`,
    true,
  ),
  // uraz zapisany czasownikiem w czasie przeszłym („złamał nogę w kostce”, „skręciłam kostkę”)
  phrase(
    `(?:(?:złamał|skręcił|naderwał|zerwał|nadwyrężył)${PAST}|zwichn(?:ął|ęła|ąłem|ęłam)|stłukł${PAST}|rozci(?:ął|ęła|ąłem|ęłam))${SP}(?:sobie${SP})?${BODY_ACC}${TECH_AFTER}${BODY_LOC}`,
    true,
  ),
  // choroby
  dx(
    phrase(
      `cukrzyc[ayęąeo](?:${SP}typu${SP}(?:1|2|I{1,2}|pierwszego|drugiego)|${SP}ciążow${L})?(?:${SP}(?:insulinozależn|insulinoniezależn)${L})?(?:${SP}bez${SP}powikłań)?`,
    ),
  ),
  dx(
    phrase(
      `epizod${L}${SP}depresyjn${L}(?:${SP}(?:umiarkowan|łagodn|ciężk)${L})?|depresj[aięą](?!${SP}(?:(?:na|w|we)${SP})?(?:gospodar|ekonomi|teren|baryczn|termiczn|geograficzn|tektoniczn|rynk|rynek|koniunktur|giełd|branż|sektor|przemyś|budownictw|nieruchomoś|handl|eksport|finans)${L})|zaburzeni${L}${SP}(?:depresyjn|lękow|afektywn|psychotyczn|adaptacyjn|osobowości|odżywiania)${L}`,
    ),
  ),
  dx(
    phrase(
      `nadciśnieni${L}(?:${SP}tętnicz${L}(?:${SP}samoistn${L})?)?(?!${SP}(?:wody|gazu|powietrza|pary|oleju|instalacj${L}|układu|(?:w|we)${SP}(?:instalacji|układzie|zbiorniku|rurociągu|sieci|kotle|przewodzie|przewodach|rurze|rurach|komorze|cylindrze|pompie|zaworze|systemie|obwodzie|linii|kolektorze|naczyniu|kanale|turbinie|sprężarce|siłowniku|hydraulice|oponie|oponach|ogumieniu)))`,
    ),
  ),
  dx(phrase(`astm(?:a|y|ę|ą|ie)(?:${SP}oskrzelow${L})?`)),
  dx(
    phrase(
      `chor(?:ob(?:a|y|ę|ą|ie|om)|ób)${SP}(?:Leśniowskiego-Crohna|Crohna|Hashimoto|Parkinsona|Alzheimera|Gravesa(?:-Basedowa)?|Huntingtona|Bechterewa|Addisona|Cushinga|afektywn${L}${SP}dwubiegunow${L}|alkoholow${L}|nowotworow${L}|niedokrwienn${L}${SP}serca|wieńcow${L}|psychiczn${L})(?:${SP}jelita${SP}(?:cienkiego|grubego))?`,
    ),
  ),
  dx(
    phrase(
      `stwardnieni${L}${SP}rozsian${L}|schizofreni${L}|padaczk${L}|epilepsj${L}|białaczk${L}|chłoniak${L}|nowotw[oó]r${L}(?:${SP}(?:złośliw|łagodn)${L})?(?:${SP}(?:piersi|płuc|płuca|${ORGAN_CA}|nerek|pęcherza(?:${SP}moczowego)?|tarczycy|wątroby|odbytnicy|mózgu|kości))?|jaskr(?:a|y|ę|ą|ze)|zaćm(?:a|y|ę|ą|ie)`,
    ),
  ),
  dx(
    phrase(
      `rak(?:a|iem|u)?${SP}(?:piersi|płuc|${ORGAN_CA}|pęcherza(?:${SP}moczowego)?|tarczycy|wątroby|odbytnicy)`,
    ),
  ),
  // leczenie przewlekłe i terapia po budowie słowa (-terapia: chemio-, fizjo-, hipo-; socjoterapia to wychowanie,
  // psycho- i tlenoterapia mają własne frazy): kotwica medyczna albo konkretna osoba („jestem na dializach”)
  phrase(
    `[${LO}]{3,}(?<!socjo|psycho|tleno)terapi${L}|dializ(?:a|y|ę|ą|ie|ach|om)`,
    false,
    (t, st, a, b, m) => !therapyName(t, st, a, b, m) && eventOrMedical(t, st, a, b, m),
  ),
  dx(
    phrase(
      `zapaleni${L}${SP}(?:płuc|oskrzeli|wyrostka(?:${SP}robaczkowego)?|opon${SP}mózgowo-rdzeniowych|trzustki|wątroby|stawów|ucha|zatok|pęcherza(?:${SP}moczowego)?|nerek|mięśnia${SP}sercowego)`,
    ),
  ),
  dx(phrase(`COVID(?:-19)?|SARS-CoV-2|koronawirus${L}`)),
  // „jest w ciąży”, „jest w 5. miesiącu ciąży”, „była w piątym tygodniu ciąży”
  phrase(
    String.raw`(?<=(?:${capAlt(`jest|jestem|jesteś|była|byłam|będę|będzie|będąc${L}`)})${SP8})w${SP}(?:(?:\d{1,2}\.?|[${LO}]{3,}(?:ym|im))${SP}(?:miesiącu|tygodniu)${SP})?ciąży`,
    false,
    personAnchor,
  ),
  // „jest kobietą w ciąży”, „jest pacjentką w 7. miesiącu ciąży”: rzeczownik osoby między łącznikiem a frazą
  // wskazuje konkretną osobę sam; warunek („jeżeli … jest kobietą w ciąży”) i reguła zostają
  phrase(
    String.raw`(?<=(?:${capAlt(`jest|jestem|była|byłam|będzie`)})${SP8}(?:kobietą|osobą|pacjentką|dziewczyną|pracownicą|uczennicą|nastolatką|matką|najemczynią|wnioskodawczynią)${SP8})w${SP}(?:(?:\d{1,2}\.?|[${LO}]{3,}(?:ym|im))${SP}(?:miesiącu|tygodniu)${SP})?ciąży`,
    false,
    (text, starts, from) =>
      !mtest(RE_CONDITIONAL, sentenceHead(text, starts, from)) &&
      !isGenericRule(sentenceAt(text, starts, from, from)) &&
      !populationSubject(text, starts, from),
  ),
  // pobyt w szpitalu psychiatrycznym; sam „szpital” bez przymiotnika zostaje jawny
  phrase(
    `(?<=(?:w|we|do|ze|z)${SP8})szpital(?:u|a|em)?${SP}psychiatryczn(?:ym|ego|y)`,
    false,
    stayAnchor,
  ),
  dx(
    phrase(
      `udar${L}(?:${WS}(?:niedokrwienn|krwotoczn)${L})?${WS}mózgu|udar${L}${WS}(?:niedokrwienn|krwotoczn)${L}|zawał${L}${SP}(?:serca|mięśnia${SP}sercowego)|niedoczynnoś${L}${SP}tarczycy|nadczynnoś${L}${SP}tarczycy|(?:zakażeni|zakażon)${L}${SP}(?:wirusem${SP})?(?:HIV|HCV|HBV)|nosiciel${L}${SP}(?:wirusa${SP})?(?:HCV|HBV|HIV)`,
    ),
  ),
  dx(phrase(`anoreksj${L}|bulimi${L}|alkoholizm${L}|uzależnieni${L}${SP}od${SP}${SUBST}`)),
  // urazy z częścią ciała
  dx(phrase(INJURY)),
  // skutek czynu sprawcy („uderzył ją pięścią w twarz, powodując złamanie kości nosa”): uraz pokrzywdzonego;
  // imiesłów czynu wskazuje zdarzenie, a przepis pisze „kto powoduje” albo „Kto, powodując…”
  phrase(
    `(?<=(?<!${NLB}${cap('kto')}${NLA}[^.;\\n]{0,80})(?:powodując|spowodował${L}|w${SP}wyniku${SP}czego${SP}doznał${L})${SP8}(?:u${SP}(?:niej|niego|pokrzywdzon${L})${SP8})?)(?:${INJURY})`,
    true,
  ),
  // zabiegi, leczenie, wizyty
  phrase(`cesarski${L}${SP}cięci${L}|cięci${L}${SP}cesarski${L}`),
  phrase(
    `rehabilitacj${L}${SP}(?:ruchow|lecznicz|medyczn|kardiologiczn|neurologiczn|ortopedyczn|pulmonologiczn)${L}`,
  ),
  phrase(
    `(?:wizyt|konsultacj|leczeni)${L}${SP}u${SP}(?:${SPEC_RE})|pod${SP}opieką${SP}(?:(?:lekarza${SP})?(?:${SPEC_RE})|poradni${SP}zdrowia${SP}psychicznego)`,
  ),
  phrase(`pomiar${L}${SP}glikemii|(?:podani|podawani|przyjmowani)${L}${SP}insulin${L}`),
  // „uzależniony od alkoholu” stoi też w przepisach („osoba uzależniona od alkoholu nie może…”)
  phrase(
    `uzależnion(?:y|a|e|i|ego|ej|ym)${SP}od${SP}${SUBST}`,
    false,
    (t, st, f, to, mask) => !procedureRoleAt(t, st, f, to) && medicalAnchored(t, st, f, to, mask),
  ),
  phrase(`nadużywani${L}${SP}(?:alkoholu|narkotyków|leków)`),
  // rozpoznanie spoza listy: nazwa choroby po budowie słowa, skrót rozpoznania, zespół i choroba
  // z określeniem medycznym, alergia na alergen, opóźniony rozwój; kotwica jak przy zdarzeniu
  phrase(DX_MORPH, false, morphAnchor),
  { re: nl(`(?:${DX_ACRONYM})${NLA}`, 'g'), anchor: acronymAnchor },
  { re: nl(`(?:${DX_NAMED})(?![${LETTER}'’-])`, 'g'), anchor: namedAnchor },
  phrase(
    `(?:alergi|uczuleni|nietolerancj)${L}(?:${WS}pokarmow${L})?${WS}na${WS}(?:${ALLERGEN})${L}(?:${WS}(?!(?:i|oraz|a|ale|lub|jest|ma|się|nie|wymaga)${NLA})(?:[${LO}]{3,}(?:a|u|y|i|ego|ych|ów)|[${LO}]{2,}(?:owe|ne|kie))){0,3}`,
    false,
    diseaseAnchor,
  ),
  phrase(
    `(?:opóźnion${L}|zaburzon${L}|nieharmonijn${L})${WS}rozw(?:ój|oju|ojem)${WS}(?:mowy|psychoruchow${L}|ruchow${L}|intelektualn${L}|umysłow${L})|opóźnieni${L}${WS}rozwoju${WS}(?:mowy|psychoruchowego|ruchowego|intelektualnego|umysłowego)` +
      // szyk odwrócony z orzeczeniem („rozwój psychoruchowy przebiega nieharmonijnie”)
      `|${cap('rozw')}(?:ój|oju)${WS}(?:mowy|psychoruchow${L}|ruchow${L}|intelektualn${L}|umysłow${L})${WS}(?:przebiega|przebiegał|przebiegał[ao]|jest|był)${WS}(?:nieharmonijnie|dysharmonijnie|nieprawidłowo|z${WS}opóźnieniem|nierównomiernie)`,
    false,
    diseaseAnchor,
  ),
  // objawy i stany bez nazwy choroby, jednoznacznie medyczne („nietrzymanie moczu”, „omamy słuchowe”,
  // „napady paniki”): kotwica jak przy chorobie, więc w przepisie, programie i szkoleniu zostają jawne
  phrase(SYMPTOM, false, diseaseAnchor),
  // ślad urazu z miejscem na ciele przed nim („Na przedramieniu L widoczne zadrapania”, „na przedramieniu lewym”)
  phrase(
    `na${SP}(?:(?:lewym|prawym|lewej|prawej|obu)${SP})?(?:przedramieniu|przedramionach|ramieniu|ramionach|ręce|rękach|nodze|nogach|szyi|twarzy|udzie|udach|plecach|brzuchu|policzku|czole|dłoni|dłoniach|nadgarstku|nadgarstkach|kolanie|kolanach|głowie|pośladkach)(?:${SP}(?:[LP](?![${LETTER}])|lew(?:ym|ej)|praw(?:ym|ej)))?(?:${SP}(?:widoczne|widoczny|widać|są|ma|miał[ao]?|stwierdzono|zauważono|liczne|świeże))*${SP}(?:zadrapani${L}|zasinieni${L}|siniak${L}|since|sińce|krwiak${L}|otarci${L}|blizn${L}|rany|ranę|zaczerwienieni${L})`,
    false,
    diseaseAnchor,
  ),
  // zaopatrzenie urazu („unieruchomienie ręki szyną Kramera”, „repozycja zamknięta”, „opatrunek gipsowy”);
  // „unieruchomienie pojazdu” nie ma części ciała, „szyna Kramera” w apteczce nie ma zabiegu
  phrase(
    `unieruchomieni${L}${WS}${SIDE}(?:${ANATOMY})${NLA}${TECH_AFTER}(?:${WS}(?:szyną|ortezą|opatrunkiem|gipsem|temblakiem|kołnierzem)(?:${WS}(?:Kramera|gipsow${L}|ortopedyczn${L}))?)?|repozycj${L}(?:${WS}(?:zamknięt|otwart|krwaw)${L})?|opatrun${L}${WS}gipsow${L}(?:${WS}na${WS}\\d{1,2}${WS}(?:tygodni|tydzień|dni))?`,
    false,
    diseaseAnchor,
  ),
  phrase(
    `aparat${L}${WS}słuchow${L}|implant${L}${WS}ślimakow${L}|rozrusznik${L}${WS}serca|kardiowerter${L}(?:-defibrylator${L})?`,
    false,
    diseaseAnchor,
  ),
  // uraz zapisany imiesłowem przed częścią ciała w mianowniku albo bierniku („zerwane więzadło krzyżowe”,
  // „ma złamaną rękę”); „złamana noga stołu” to rzecz (TECH_AFTER). Cała nazwa urazu: do trzech przymiotników
  // („kość udową”, „więzadło poboczne przyśrodkowe”, „krzyżowe przednie”), drugi człon po „i” („piszczelową
  // i strzałkową”) i część ciała w dopełniaczu („…przyśrodkowe kolana”)
  dx(
    phrase(
      `(?:złaman|zerwan|naderwan|skręcon|pęknięt|zwichnięt)(?:a|e|y|ą|ego|ej|ym)${WS}(?:(?:lew|praw)(?:a|ą|e|y)${WS})?(?:${ANATOMY_NOM})${NLA}${TECH_AFTER}` +
        `(?:${WS}(?:${INJURY_ADJ})){0,3}(?:${WS}(?:i|oraz)${WS}[${LO}]{2,}(?:owe|owa|ową|owy))?(?:${WS}${SIDE}(?:${ANATOMY})${NLA})?`,
    ),
  ),
];
/** Te same frazy bez flagi „g” do sprawdzania, czy w tekście jest nazwa choroby. */
const PHRASE_TESTS = PHRASES.map((p) => new RegExp(p.re.source, 'i'));
const hasDisease = memo((s: string): boolean => PHRASE_TESTS.some((re) => re.test(s)));
const PHRASE_AT_START = PHRASES.map((p) => atStart(`(?:${p.re.source})`, 'i'));

/** Słownictwo medyczne w otoczeniu nagłówka sekcji: karta ze szpitala, a nie raport techniczny. */
const RE_MED_VOCAB = nb(
  `(?:${STRONG}|pacjen(?:t|tk)${L}|leczeni${L}|hospitaliz${L}|porod${L}|poród|lekar${L}|lekark${L}|szpital${L}|przychodni${L}|poradni${L}|klinik${L}|ICD(?:-?10)?|pielęgniar${L}|ordynator${L}|oddział${L}${SP}(?:chorób|kardiolog|neurolog|chirurg|psychiatr|onkolog|wewnętrzn|intensywn|ratunkow|pediatr|ginekolog|ortoped)${L})${NOT_LETTER_AFTER}`,
  'i',
);
const hasMedVocab = (s: string): boolean =>
  mtest(RE_MED_VOCAB, s) || hasDisease(s) || mtest(RE_DRUG_NAME, s);

/* ── Zdarzenia zdrowotne przy osobie ── */

// Zdarzenie zdrowotne to fakt z życia konkretnej osoby: zwolnienie lekarskie i zasiłek chorobowy,
// orzeczenie o niepełnosprawności albo niezdolności, leczenie, pobyt w szpitalu, zabieg, ciąża,
// nałóg i jego leczenie, opieka specjalisty. Same słowa stoją też w przepisach, regulaminach,
// pouczeniach i nazwach instytucji („Zwolnienia lekarskie należy dostarczyć w ciągu 7 dni”,
// „art. 92 Kodeksu pracy”, „Powiatowy Zespół do Spraw Orzekania o Niepełnosprawności”), więc
// fraza zdarzenia jest pisana małą literą (poza początkiem zdania), a kotwicą jest osoba w zdaniu
// i brak zdania normatywnego. Maska obejmuje frazę z dopowiedzeniem medycznym (czego dotyczy,
// stopień, okres), nigdy nazwy placówki pisanej wielką literą ani osoby.
// Formy rozpoznawane mechanizmem, a nie listą zdań: imiesłów bierny po łączniku („jest leczona
// psychiatrycznie”, „był operowany”), zabieg po budowie słowa (-ektomia, -skopia, przeszczep
// z narządem), pobyt z podmiotem-człowiekiem (pismo i przesyłka też „trafiają do szpitala”).
// Fraza nie jest zdarzeniem, gdy nazywa temat pisma albo procedury („zasady wypłaty zasiłku
// chorobowego”, „druk zwolnienia lekarskiego”, „pytanie o urlop dla poratowania zdrowia”).

const MONTH_GEN =
  'stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia';
/**
 * Data w okresie: „17.03”, „20.12.2026 r.”, „3 marca 2026”. Skrót „r.” w środku zdania wchodzi do maski
 * cały; na końcu zdania kropka zostaje jako jego koniec.
 */
// Dzień przed nazwą miesiąca także z literą OCR zamiast cyfry („do 3O sierpnia”, „od l5 maja”).
const EV_DAY_OCR = String.raw`(?:\d{1,2}|[1-3][Ool]|l\d)`;
const EV_DATE = String.raw`(?:\d{1,2}[./]\d{1,2}(?:[./](?:\d{4}|\d{2}))?|${EV_DAY_OCR}${SP}(?:${MONTH_GEN})(?:${SP}\d{4})?)(?:${SP0}r\.(?=${SP0}[,;)]|${SP}[${LO}])|${SP0}r(?=\.))?`;
/** Okres tuż po frazie: „od 3 do 17 marca”, „do 27.11”, „od 1.03.2026 r”, „przez 25 dni”. */
const PERIOD = String.raw`(?:${SP}(?:od${SP}(?:${EV_DATE}|\d{1,2})${SP})?do${SP}${EV_DATE}|${SP}od${SP}${EV_DATE}(?:${SP}do${SP}${EV_DATE})?|${SP}przez${SP}\d{1,3}${SP}(?:dni|tygodnie|tygodni|miesiąc|miesiące|miesięcy))?`;
/** Przymiotnik rodzaju leczenia („psychiatryczne”, „odwykowym”, „logopedycznej”). */
// Skrót przymiotnika w notatce („szpital psych.”, „poradnia rehabil.”): tylko po nazwie placówki albo leczenia.
// Także wersalikami po OCR („szpital PSYCH.”). Kropka skrótu zostaje poza maską, gdy kończy zdanie
// albo wiersz („do szpitala psych. Koniec.”), żeby zdania się nie zlały.
const ABBR_DOT = String.raw`(?:\.(?!${SP0}(?:$|\r?\n|[${UP}]))|(?=\.))`;
const ABBR_MED_ADJ = `(?:psych|rehab(?:il)?|neurol|onkol|kardiol|PSYCH|REHAB(?:IL)?|NEUROL|ONKOL|KARDIOL)${ABBR_DOT}`;
const TREAT_ADJ = `(?:(?:(?:onko|psycho|kardio|neuro|diabeto|endokryno|hemato|nefro|reumato|gineko|laryngo|uro|dermato|pulmono|gastroentero|toksyko)logiczn|(?:psychoterapeuty|logopedy|neurologopedy|ortopedy|chirurgi|neurochirurgi|kardiochirurgi|internisty|pediatry|geriatry|okulisty)czn|odwykow|substytucyjn|szpitaln|antydepresyjn|antyretrowirusow|przeciwnowotworow|paliatywn|hospicyjn|dializacyjn|położnicz|detoksykacyjn|rehabilitacyjn|uzdrowiskow|zakaźn|ratunkow|urazow|psychiatr)[${LO}]*|${ABBR_MED_ADJ})`;
/** Specjalność w dopełniaczu po placówce („w klinice kardiologii”, „na oddziale intensywnej terapii”). */
const SPECIALTY_GEN = `(?:kardiologii|neurologii|psychiatrii|onkologii|ginekologii|położnictwa|chirurgii|neurochirurgii|kardiochirurgii|ortopedii|traumatologii|pediatrii|neonatologii|geriatrii|okulistyki|laryngologii|otolaryngologii|urologii|dermatologii|pulmonologii|gastroenterologii|nefrologii|hematologii|reumatologii|endokrynologii|diabetologii|toksykologii|rehabilitacji|detoksykacji|intensywnej${WS}terapii|chorób${WS}(?:wewnętrznych|zakaźnych|płuc|serca|psychicznych))(?:${WS}(?:dziecięcej|dorosłych|ogólnej|naczyniowej|klinicznej))?`;
/** Placówka opisana małą literą przez rodzaj leczenia („w poradni zdrowia psychicznego”); nazwa własna zostaje. */
const PLACE_MED = `(?:poradni|przychodni|szpitalu|klinice|ośrodku|oddziale|centrum|gabinecie)${WS}(?:zdrowia${WS}psychicznego|leczenia${WS}uzależnień|terapii${WS}${ADDICTION}|dla${WS}osób${WS}uzależnionych|leczenia${WS}${TREAT_ADJ}|${TREAT_ADJ})`;
const DEGREE = '(?:[Ll]ekk|[Uu]miarkowan|[Zz]naczn)(?:i|y|ym|ego|im)';
/** Stopień po rodzaju niepełnosprawności („ruchową w stopniu znacznym”). */
const IN_DEGREE = `(?:${WS}w${WS}stopniu${WS}${DEGREE})?`;
/** Także skrót z notatki („st. niepełnospr.”) i przeniesienie wyrazu („niepełno-\nsprawności”). */
const DIS_STEP = String.raw`(?:stop(?:ień|nia|niu|niem)|st\.)${WS}niepełno(?:-${WS})?spr(?:awności|\.)`;
/** Symbol przyczyny niepełnosprawności z opisem w nawiasie („symbol 05-R (choroby narządu ruchu)”). */
const DIS_CODE = '(?:01-U|02-P|03-L|04-O|05-R|06-E|07-S|08-T|09-M|10-N|11-I|12-C)(?![\\w-])';
/** Opis po symbolu: w nawiasie albo po myślniku („05-R (choroby narządu ruchu)”, „12-C – całościowe zaburzenia rozwojowe”). */
const DIS_DESC = `(?:${WS}\\([^()\\n]{1,60}\\)|${SP4}[–—-]${SP4}[${LO}]{3,}(?:${SP4}[${LO}]+){0,4})?`;
/** Jeden symbol albo kilka przyczyn naraz („05-R, 10-N”). */
const DIS_CODES = `${DIS_CODE}${DIS_DESC}(?:(?:${SP0}[,;/]${SP0}|${SP}(?:i|oraz|lub)${SP})${DIS_CODE}${DIS_DESC}){0,3}`;
/** Etykieta kodu: „symbol(e) przyczyny niepełnosprawności”, „Przyczyna niepełnosprawności:”, „symbol niepełnosprawności”. */
const DIS_LABEL = `(?:${cap('symbol')}(?:em|u|e)?(?:${WS}przyczyny)?|${cap('symb')}\\.|${cap('przyczyn')}[ayą])(?:${WS}niepełnosprawności)?[ \\t]{0,4}:?${WS}`;
/** Symbol przyczyny przy frazie orzeczenia: po przecinku, „z symbolem”, „o symbolu” albo w nawiasie („(05-R)”). */
const DIS_SYMBOL = `(?:,?${WS}(?:[zo]${WS})?${DIS_LABEL}${DIS_CODES}|${SP0}\\(${SP0}(?:${DIS_LABEL})?${DIS_CODES}${SP0}\\))?`;
const SELF_CARE = `samodzie[l1]n(?:ej|ego)${WS}egzystencji`;
const INCAPACITY = `niezdolności${WS}do${WS}(?:pracy(?:${WS}i${WS}${SELF_CARE})?|${SELF_CARE})`;
/**
 * Wyraz medyczny sam z siebie: dziedzina, narząd, urządzenie wszczepiane („kolana”, „kardiochirurgicznym”,
 * „tarczycy”, „rozrusznika”). Narządy wewnętrzne poza ANATOMY: macica, jajniki, pierś, prostata, zastawka…
 */
const MED_STEM =
  'chirurg|kardio|ortoped|okulist|laryngolog|ginekolog|urolog|onkolog|operacyjn|endoskop|laparoskop|artroskop|medyczn|' +
  'bajpas|by-pass|bypass|stawu|stawów|zaćm|przepuklin|wyrostk|migdał|pęcherzyk|tarczyc|serca|kręgosłup|kolan|biodr|żylak|' +
  'endoprotez|bariatryczn|transplant|naczyni|kardiolog|neurolog';
/** Narząd albo urządzenie jako cały wyraz od początku („macicy”, „rozrusznika”, „zastawki”); bez wnętrza słowa. */
const ORGAN =
  'macic|jajnik|piersi|sutk|prostat|zastawk|nerk|nerek|wątrob|płuc|trzustk|żołąd|jelit|śledzion|rozrusznik|stent|kardiowerter|' +
  'defibrylator|implant|soczewk|rogówk|szpik|guz(?:a|ów|em|y)?(?![a-ząćęłńóśźż])|torbiel|mięśniak|łąkotk|więzad|ścięgn|zęb|' +
  'ósem|nowotw|tętnic|aort|krtani|przełyk|odbytnic|okrężnic|pęcherz|moczowod|oskrzel|ślinian|czaszk|mózg|rdzeni|oczu|uszu';
/**
 * Rzeczownik czynności („usunięcia”, „przeszczepu”, „wszczepienia”, „wymiany”, „resekcji”, „amputacji”)
 * jest medyczny dopiero z narządem albo częścią ciała po nim: „usunięcia drzew”, „wymiany okien”
 * i „przeszczepu drzewek” zostają.
 */
const MED_ACTION =
  '(?:usunięci|przeszczep|wszczepieni|wymian|resekcj|amputacj|rekonstrukcj|zespoleni|nastawieni|odbarczeni|stabilizacj)';
const MED_WORD = `(?:${SIDE}(?:${ANATOMY})${NLA}${TECH_AFTER}|[${LO}]*(?:${MED_STEM})[${LO}]*|${NLB}(?:${ORGAN})[${LO}]*)`;
const MED_FIRST = `(?:${MED_WORD}|${MED_ACTION}[${LO}]{0,4}${WS}(?:(?:lew|praw)(?:ej|ego|ych)${WS})?${MED_WORD})`;
/** Dalsze wyrazy dopowiedzenia w dopełniaczu albo miejscowniku („usunięcia pęcherzyka żółciowego”). */
const OBJ_STOP_BASE =
  'i|oraz|a|ale|lecz|lub|albo|od|przez|w|we|z|ze|po|do|na|u|dla|co|jak|już|się|nie|bo|więc|ponieważ|według|mimo';
const OBJ_STOP_EV = `(?:${OBJ_STOP_BASE}|przy|dnia)`;
const MED_MORE = `(?:${WS}(?!${OBJ_STOP_EV}${NLA})[${LO}]{2,}(?:a|y|ego|ej|ych|ich|u|ów|i|ym|im))${'{0,3}'}`;
/**
 * Nazwa zabiegu medycznego sama z siebie, rozpoznawana po budowie słowa: -ektomia („mastektomię”,
 * „histerektomii”, „cholecystektomii”), -skopia narządu („kolonoskopię”, „artroskopii”), -grafia
 * i -plastyka naczyń serca („koronarografii”, „angioplastyki”), -tomia narządu („tracheotomii”),
 * a także przeszczep, amputacja, wszczepienie i usunięcie z narządem, poronienie, cesarskie cięcie.
 */
const PROC = `(?:[${LO}]{2,}ektomi[${LO}]{0,3}|[${LO}]{3,}(?<!mikro|spektro|stereo|tele|horo|kalejdo)skopi[${LO}]{0,3}|(?:koronaro|angio|cholangio|urografi|scyntygrafi)(?:grafi|plastyk)?[${LO}]{0,3}|[${LO}]{3,}(?<!termo|foto|mono)plasty[kc][${LO}]{0,3}|[${LO}]{3,}(?<!ana|dycho|auto|astro)tomi[${LO}]{0,3}|transplantacj[${LO}]{0,3}(?:${WS}${MED_WORD})?|${MED_ACTION}[${LO}]{0,4}${WS}(?:(?:lew|praw)(?:ej|ego|ych)${WS})?${MED_WORD}|poronieni[${LO}]{0,2}|poro(?:dzie|du|dem)(?:${WS}(?:przedwczesn|bliźniacz|zabiegow|naturaln|cesarsk)[${LO}]*)?|łyżeczkowani[${LO}]{0,2}(?:${WS}jamy${WS}macicy)?|przerwani[${LO}]{0,2}${WS}ciąży|biopsj[${LO}]{0,2}(?:${WS}${MED_WORD})?|chemioterapi[${LO}]{0,2}|radioterapi[${LO}]{0,2}|cięci(?:u|a|em)${WS}cesarski(?:m|ego)|cesarski(?:m|ego)${WS}cięci(?:u|a|em))`;

/**
 * Zdanie normatywne: przepis, regulamin, pouczenie. Te słowa nie stoją w opisie faktu o osobie,
 * więc rozstrzygają w całym zdaniu.
 */
const RE_NORMATIVE = nb(
  `(?:należy|trzeba|powin(?:ien|na|no|ni|ny)|ma${SP}prawo|mają${SP}prawo|przysługuj${L}|zachowuj${L}|obowiązan${L}|obowiąz(?:ek|ku)|wlicza${L}|art\\.|artykuł${L}|ustaw(?:a|y|ie|ę|ą|om|ach)|kodeks${L}|rozporządzeni${L}|regulamin${L}|statut${L}|zgodnie${SP}z${SP}(?:celem|przeznaczeniem|przepisami|zasadami|procedur${L}|wytycznymi))${NLA}|§|Dz\\.[ \\t]?U\\.|k\\.p\\.`,
  'i',
);
/**
 * Słowa reguły, które stoją też w zwykłej narracji („nie może pracować”, „wymaga opieki”, „o każdej porze”, „każdego
 * dnia”). Rozstrzygają tylko przed frazą („Pracownik może skorzystać ze zwolnienia”) albo zaraz po
 * niej w tym samym członie („Zwolnienie pracownika może być kontrolowane”); po spójniku zaczyna się
 * nowe orzeczenie o tej samej osobie („przebywa na zwolnieniu i nie może pracować”).
 */
const RE_NORMATIVE_WEAK = nb(
  `(?:może|mogą|można|wymagan${L}|wymaga|(?!każdorazow)każd${L}(?!${SP}(?:t(?:ak)?(?:ym|im|ej|iej)${SP})?(?:dnia|dzień|roku|tygodnia|miesiąca|razem|razie|wieczór|wieczorze|rano|nocy|porze|porę|godzinie|chwili|chwilę|przypadku|sytuacji|okolicznościach))|wszys(?:cy|tkie|tkich))${NLA}`,
  'i',
);
const RE_COORD = new RegExp(
  `(?:[,;:–]|${NOT_LETTER_BEFORE}(?:i|oraz|a|ale|lecz|więc|dlatego|ponieważ|bo|gdyż|zatem|przez${SP}co)${NLA})`,
  'i',
);
function weakNormative(sentence: string, from: number, to: number): boolean {
  if (mtest(RE_NORMATIVE_WEAK, sentence.slice(0, from))) return true;
  const after = sentence.slice(to);
  const w = RE_NORMATIVE_WEAK.exec(after);
  return !!w && !mtest(RE_COORD, after.slice(0, w.index));
}
/** Warunek i reguła („jeżeli”, „w (każdym) przypadku”, „kto”): bez osoby wskazanej z nazwy mowa o każdym. */
const RE_IF = nb(
  `(?:jeżeli|jeśli|gdyby|o${SP}ile|kto|w${SP}razie|w${SP}przypadku|w${SP}każdym${SP}przypadku(?=,?${SP0}(?:gdy|kiedy|jeżeli|jeśli|gdzie|w${SP}którym)${NLA}))${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Osoba wskazana w zdaniu wprost: zakryty PESEL albo data urodzenia i pozycja wykazu osób („poz. 3:”
 * na początku wiersza). Osoba z nazwy („Pan Nowak”, imię i nazwisko) i pierwsza osoba autora pisma
 * liczą się tylko w zdaniu podrzędnym z frazą i nie w roli urzędnika (patrz patientNamed i firstPerson).
 * Maska osoby ([IMIĘ I NAZWISKO]) nie jest kotwicą: przebieg zdrowia idzie przed osobami, więc przy
 * ponownej redakcji wyniku dawałaby kotwicę, której pierwszy przebieg nie miał (idempotencja).
 */
const RE_NAMED = /\[(?:PESEL|DATA-URODZENIA)\]/;
/**
 * Pierwsza osoba jako osoba, której dotyczy zdarzenie: czasownik w czasie przeszłym („byłem”,
 * „trafiłam”) albo „u mnie”. „Mam przyjemność”, „Mam wątpliwość co do”, „Jestem lekarzem” i „mój raport”
 * to autor pisma w innej roli; „mam”, „jestem na” tuż przed frazą łapie selfFrame, a „mój”, „moja”
 * tylko tuż przed frazą („mojego zwolnienia lekarskiego”, „moja ciąża”).
 */
const RE_FIRST_PERSON = nb(`(?:u${SP}mnie|ja|${FIRST_PAST})${NOT_LETTER_AFTER}`, 'i');
const RE_MY_BEFORE = nb(`(?:mój|moja|moje|mojego|mojej|mojemu|moim|moją|mego|mej)${SP4}$`, 'i');
/**
 * Pozycja wykazu osób: „poz. 4:” na początku wiersza (lista nieobecności, lista płac). Pozycja w środku
 * zdania to przepis („Dz. U. z 2024 r., poz. 146”), tabela albo pakiet przetargu („Pakiet 2, poz. 3:”),
 * a pozycja z ilością albo kwotą („40 sztuk”, „1200 zł”) to wiersz zestawienia, a nie osoba.
 */
const RE_LIST_POS = /^[ \t]*(?:[-•*][ \t]*)?poz\.[ \t]*\d{1,3}(?!\d)[ \t]*[:)]/i;
const RE_QUANTITY = nb(
  `(?:szt\\.|sztuk${L}|zł|PLN|kwot${L}|cen${L}|netto|brutto|opakowa${L}|kpl\\.|komplet${L})${NLA}`,
  'i',
);
const namedIn = (sentence: string): boolean =>
  mtest(RE_NAMED, sentence) || (mtest(RE_LIST_POS, sentence) && !mtest(RE_QUANTITY, sentence));
/**
 * Czasownik osoby tuż przed frazą („przebywa na zwolnieniu lekarskim”, „ma orzeczenie”, „dostarczył L4”,
 * „jestem na dializach”): podmiot w liczbie pojedynczej, więc fraza mówi o konkretnej osobie.
 * Imiesłów („przebywający na zwolnieniu”) opisuje każdego, kogo to dotyczy, więc nie jest tu formą osoby.
 */
const RE_SELF_FRAME = nb(
  `(?:(?:${capAlt(STAY_BE)})${SP4}(?:na|po|w)|${capAlt(`przebyw(?:a|am|ał|ała|ało|ałem|ałam)`)}|(?:${capAlt('ma|mam|miał|miała|miałem|miałam')})(?:${SP4}(?:zaplanowan|wyznaczon|stwierdzon|rozpoznan|przyznan|orzeczon|wystawion|zalecon)[${LO}]{1,3})?|${capAlt(`posiada(?:m|łem|łam)?|dostarczył${PAST}|przedstawił${PAST}|otrzymał${PAST}|legitymuj[eę]${SP}się`)})${SP4}$`,
);
const selfFrame = (whole: string, offset: number): boolean =>
  mtest(RE_SELF_FRAME, lookBack(whole, offset, 40));
/**
 * Osoba wskazana słabiej: rola, krewny. Wystarcza tylko w zdaniu, które nie jest normatywne.
 * „Strona” to też strona internetowa i strona dokumentu („na stronie internetowej”, „na stronie 4”,
 * „Strona internetowa szpitala”), a „z drugiej strony” to zwrot, więc te układy osobą nie są.
 * „Świadczeniobiorca” tylko w formach jednoznacznie pojedynczych („-ca”, „-cę”, „-cą”, „-co” i żeńskie
 * „świadczeniobiorczyni”, „-czynię”, „-czynią”). Formy jednoznacznie mnogie („Większość
 * świadczeniobiorców z…”, „Świadczeniobiorcom z cukrzycą wydano…”, „świadczeniobiorcami”,
 * „świadczeniobiorczynie”) to grupa, a nie konkretna osoba. „Świadczeniobiorcy”, wspólne dla liczby
 * pojedynczej i mnogiej, rozstrzyga benefGroupAt według miejsca w tekście (evPersonIn sprawdza oba).
 */
const RE_EV_PERSON = nb(
  `(?:${[
    `(?<!(?:na|ze|z|po|drugiej|jednej|tej|każdej|głównej|pierwszej|ostatniej)${SP4})stron(?:a|y|ie|ę|ą)(?!${SP0}(?:\\d|internetow|www|główn|tytułow|BIP|portal|serwis|dokumentu|pisma|formularza|wniosku|umowy|nr${NLA}))`,
    'ucz(?:eń|nia|niowi|niem|ennica|ennicy|ennicę|ennicą)',
    'stażyst(?:a|ka|ki|ce|kę|ką)',
    'radn(?:a|y|ej|ego|emu)',
    'nauczyciel(?:ka|ki|ce|kę|ką)?',
    'klient(?:ka|ki|ce|kę|ką)?',
    'podopieczn(?:y|a|ego|ej|emu|ą)',
    'świadczeniobiorc(?:a|ę|ą|o|zyni|zynię|zynią)',
    'uczestni(?:k|ka|kowi|czka|czki|czce)',
    'chłop(?:iec|ca|cu)',
    'dziewczyn(?:ka|ki|ce|kę|ką)',
    'matkę|ojczym(?:a)?|macoch[a-ząćęłńóśźż]*|konkubent(?:a|ka|ki)?|babci[aęą]?|dziad(?:ek|ka|kowi)',
    'brat[au]?|siostr(?:a|y|ze|ę|ą)|wnu(?:k|ka|czka|czki)|teś(?:ć|cia|ciowa|ciowej)',
  ].join('|')})${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * „Świadczeniobiorcy” to dopełniacz, celownik i miejscownik liczby pojedynczej („stan zdrowia
 * świadczeniobiorcy”, „Świadczeniobiorcy przyznano zasiłek”, „wystawił świadczeniobiorcy zwolnienie”),
 * czyli jedna osoba, a tak samo brzmi mianownik liczby mnogiej, czyli grupa. Grupą jest tylko jako
 * podmiot na początku zdania albo wiersza (także po wypunktowaniu, numerze punktu i nagłówku „Tabela 2.”,
 * „Rozdział 3.”): gdy najbliższe orzeczenie w zdaniu jest w liczbie mnogiej („stanowili”, „otrzymali”,
 * „stanowią”, „są”, „korzystają”) i nie ma przy nim innego podmiotu, albo gdy zdanie nie ma orzeczenia
 * (podpis tabeli „Tabela 2. Świadczeniobiorcy z powodu depresji według wieku.”). Forma bezosobowa
 * („przyznano”, „wypłacono”) i orzeczenie w liczbie pojedynczej („przysługuje”, „został”) oznaczają
 * celownik albo dopełniacz jednej osoby. W każdym innym miejscu (środek zdania, po rzeczowniku, po
 * przyimku: „próbą samobójczą świadczeniobiorcy”, „pełnomocnik świadczeniobiorcy”) to jedna osoba.
 */
const RE_BENEF_ANY = /świadczeniobiorcy/i;
const RE_BENEF_CY = nb(`świadczeniobiorcy${NLA}`, 'gi');
/** „Świadczeniobiorcy” za czasownikiem (luka usługodawcy w providerRel) nie stoi na początku zdania. */
const RE_BENEF_CY_ONE = nb(`świadczeniobiorcy${NLA}`, 'i');
const BENEF_LEN = 'świadczeniobiorcy'.length;
/**
 * Początek wiersza przed wyrazem: odstępy, a w grupie 1 wypunktowanie, numer punktu, paragraf albo
 * nagłówek z numerem („– ”, „3. ”, „b) ”, „§ 4. ”, „Tabela 2. ”, „Rozdział 3. ”).
 */
const RE_BENEF_LINE_HEAD = new RegExp(
  `^[ \\t]*((?:[-–•*][ \\t]*|\\(?(?:\\d{1,3}(?:\\.\\d{1,3})*|[a-z])[.)][ \\t]*|§[ \\t]*\\d{1,3}[a-z]?\\.?[ \\t]*)?(?:(?:Tabela|Tab\\.|Wykres|Rysunek|Rys\\.|Rozdział|Zestawienie|Diagram|Załącznik)[ \\t]*(?:nr[ \\t]*)?(?:\\d{1,3}(?:\\.\\d{1,3})*|[IVX]{1,5})[ \\t]*[.:–-]?[ \\t]*)?)[„"(]?$`,
);
/** Koniec poprzedniego zdania w tym samym wierszu („…przedstawia Tabela 1. Świadczeniobiorcy…”). */
const RE_BENEF_SENT_HEAD = /[.!?…:;][”"»)]?[ \t]+[„"(]?$/;
/**
 * Koniec zdania za wyrazem: znak końca zdania przed wielką literą albo końcem wiersza i koniec wiersza,
 * po którym nie stoi mała litera. Zdanie złamane końcem wiersza („z astmą⏎stanowili”) ciągnie się dalej,
 * a „r.” przed liczbą („w 2025 r. 14%”) nie kończy zdania.
 */
const RE_BENEF_SENT_END = new RegExp(
  `[.!?;](?=[ \\t]*(?:\\r?\\n|$)|[ \\t]+[${UP}„"(])|\\r?\\n(?=[ \\t]*(?:\\r?\\n|$|[^${LO} \\t]))`,
);
const RE_BENEF_TOKEN = new RegExp(
  `[${LETTER}]+(?:-[${LETTER}]+)*|\\d+(?:[.,]\\d+)*%?|[^\\s${LETTER}\\d]`,
  'g',
);
const RE_BENEF_WORD = new RegExp(`^[${LO}]`);
/** Przyimek: wyraz za nim jest przez niego rządzony („z cukrzycą”, „z powodu depresji”), nie jest orzeczeniem. */
const RE_BENEF_PREP =
  /^(?:w|we|z|ze|na|do|od|ode|po|przy|o|u|za|przed|nad|pod|między|przez|dla|bez|według|wg|wobec|wśród|spośród|ponad|poza|oprócz|około|ok|podczas|dzięki|mimo|pomimo|obok|wokół|zamiast|spoza|sprzed|spod|ku|jako)$/;
/**
 * Rzeczownik przyimka złożonego („z powodu”, „ze względu na”, „w związku z”, „w wyniku”, „w ramach”):
 * wyraz za nim też jest rządzony („z powodu cukrzycy”), nie jest orzeczeniem ani podmiotem.
 */
const RE_BENEF_PREP_NOUN =
  /^(?:powodu|względu|uwagi|związku|wyniku|skutek|skutku|trakcie|ramach|celu|zakresie|przypadku|czasie|okresie|podstawie|ciągu|toku|następstwie|efekcie|sprawie|odniesieniu|stosunku|imieniu|zależności)$/;
const benefGoverns = (w: string): boolean => RE_BENEF_PREP.test(w) || RE_BENEF_PREP_NOUN.test(w);
/** Partykuła, spójnik szeregu i zaimek zwrotny: ani orzeczenie, ani podmiot. */
const RE_BENEF_SKIP =
  /^(?:nie|się|już|też|także|również|jeszcze|tylko|nawet|wciąż|nadal|często|zwykle|zazwyczaj|łącznie|razem|ponadto|natomiast|zaś|jednak|więc|zatem|i|oraz|lub|albo|czy|ani)$/;
/** Spójnik zdania podrzędnego albo drugiego członu: koniec członu z orzeczeniem. */
const RE_BENEF_CLAUSE_END =
  /^(?:a|ale|lecz|i|oraz|że|iż|bo|gdyż|ponieważ|gdy|kiedy|jeśli|jeżeli|aby|żeby|choć|chociaż|który|która|które|którzy|którego|której|którym|którą|których|któremu)$/;
/**
 * Orzeczenie w liczbie mnogiej: czas przeszły męskoosobowy („stanowili”, „byli”), czas teraźniejszy
 * („stanowią”, „korzystają”, „są”) i łącznik „to”. Rzeczownik na „-li” („w chwili”, „w skali”) nim nie jest.
 */
const RE_BENEF_PRED_PL = new RegExp(
  `^(?:są|będą|zostaną|mają|mogą|muszą|chcą|stanowią|należą|leżą|chodzą|mówią|robią|idą|jadą|biorą|żyją|piją|uczą|leczą|cierpią|płacą|to|[${LO}]{2,}(?:ują|ają|eją|iją|yją|oją)|(?!(?:chwili|skali|fali|sali|roli|soli|woli|kąpieli|niedzieli|pościeli|topieli|kapeli|musli|kuli|puli|doli|hali|gali)$)[${LO}]+li(?:by|śmy)?)$`,
);
/**
 * Orzeczenie w liczbie pojedynczej, w liczbie mnogiej niemęskoosobowej („zostały”) i bezosobowe
 * („przyznano”, „objęto”, „należy”, „można”): podmiotem nie są świadczeniobiorcy.
 */
const RE_BENEF_PRED_OTHER = new RegExp(
  `^(?:jest|był|była|było|będzie|zostanie|ma|może|musi|można|należy|trzeba|wolno|warto|brak|brakuje|[${LO}]{2,}uje|[${LO}]+(?:ł|ła|ło|ły)(?:by)?|(?!święto$)[${LO}]{3,}(?:ano|ono|ęto|yto|ito|uto))$`,
);
/**
 * Imiesłów albo przymiotnik męskoosobowy w liczbie mnogiej zaraz za wyrazem („leczeni”, „objęci”,
 * „oczekujący”, „niepełnosprawni”, „pełnoletni”): wyraz jest mianownikiem liczby mnogiej.
 */
const RE_BENEF_MP_ATTR = new RegExp(`^[${LO}]{2,}(?:ący|eni|ani|ęci|oni|wni|tni)$`);
/**
 * Rzeczownik męskoosobowy w mianowniku liczby mnogiej („lekarze”, „sąsiedzi”, „członkowie”,
 * „pracownicy”, „funkcjonariusze”): inny podmiot. Imiesłów na „-ący” i dopełniacz „pomocy”, „pracy” nim
 * nie są.
 */
const RE_BENEF_OTHER_SUBJ = new RegExp(
  `^(?!przy$)(?:[${LO}]{2,}(?:owie|rze|rzy|edzi|uci|iści|yści|usze|nci)|[${LO}]{2,}(?<![ąoa])cy|ludzie|rodzice)$`,
);
/**
 * Rzeczownik albo przymiotnik, który może być mianownikiem liczby mnogiej rodzaju niemęskoosobowego
 * („usługi”, „silne bóle”, „stany lękowe”, „dodatkowe wizyty”, „świadczenia”): przy orzeczeniu w czasie
 * teraźniejszym bywa podmiotem („Świadczeniobiorcy przysługują usługi”), a wtedy wyraz jest celownikiem.
 * Przysłówek na „-nie”, „-cie” („bezpłatnie”, „regularnie”) nim nie jest.
 */
const RE_BENEF_NONMP_NP = new RegExp(
  `^(?:[${LO}]{2,}(?:ne|we|że|cze|kie|gie|łe|te|re|le)|[${LO}]{2,}(?:ki|gi|ny|ty|wy|ry|dy|by|py|my|sy|zy)|[${LO}]{2,}(?:nia|cia))$`,
);
/** Inny podmiot za orzeczeniem w liczbie mnogiej, w tym samym członie („Świadczeniobiorcy pomagają sąsiedzi”). */
function benefInverted(lc: string[], from: number, past: boolean): boolean {
  let gov = false;
  let first = true;
  for (let k = from; k < lc.length; k++) {
    const w = lc[k];
    if (/^[,;:()–-]$/.test(w) || RE_BENEF_CLAUSE_END.test(w)) return false;
    if (!RE_BENEF_WORD.test(w)) {
      gov = false;
      first = false;
      continue;
    }
    if (gov) {
      gov = benefGoverns(w);
      continue;
    }
    if (RE_BENEF_PREP.test(w)) {
      gov = true;
      first = false;
      continue;
    }
    if (RE_BENEF_SKIP.test(w)) continue;
    if (RE_BENEF_OTHER_SUBJ.test(w)) return true;
    // czas przeszły męskoosobowy („-li”) zgadza się tylko z podmiotem męskoosobowym, więc rzeczownik
    // niemęskoosobowy za nim jest dopełnieniem („otrzymali nowe terminy”)
    if (first && !past && RE_BENEF_NONMP_NP.test(w)) return true;
    first = false;
  }
  return false;
}
/**
 * Zaimek albo imiesłów określający w mianowniku liczby mnogiej męskoosobowej („Wszyscy
 * świadczeniobiorcy”, „Niektórzy świadczeniobiorcy”, „Niepełnosprawni świadczeniobiorcy”) albo maska
 * z poprzedniego przebiegu („[IMIĘ I NAZWISKO] świadczeniobiorcy”, idempotencja) na początku zdania:
 * podmiot zaczyna się od niego.
 */
const RE_BENEF_DET = new RegExp(
  `(?<![${LETTER}\\]])((?:wszyscy|niektórzy|ci|tacy|inni|pozostali|tamci|nieliczni|obaj|[${LO}]{2,}(?:ący|eni|ani|ęci|oni|wni|tni))|\\[[${UP}][${UP}\\d -]*\\])[ \\t]+$`,
  'i',
);
/** „Świadczeniobiorcy” w pozycji pos jako grupa: podmiot w liczbie mnogiej na początku zdania albo wiersza. */
function benefGroupAt(text: string, pos: number): boolean {
  const ls = text.lastIndexOf('\n', pos - 1) + 1;
  const near = Math.max(ls, pos - 80);
  const det = RE_BENEF_DET.exec(text.slice(near, pos));
  const start = det ? near + det.index : pos;
  const head = text.slice(Math.max(ls, start - 80), start);
  const lead = start - ls <= 80 ? RE_BENEF_LINE_HEAD.exec(head) : null;
  const capital = /^[Ś[A-ZĄĆĘŁŃÓŹŻ]/.test(det ? det[1] : text[pos]);
  // mała litera na początku wiersza bez wypunktowania to ciąg zdania z wiersza wyżej
  if (!(lead && (lead[1] || capital)) && !(capital && RE_BENEF_SENT_HEAD.test(head))) return false;
  const after = text.slice(pos + BENEF_LEN, pos + BENEF_LEN + 300);
  const cut = RE_BENEF_SENT_END.exec(after);
  const lc = ((cut ? after.slice(0, cut.index) : after).match(RE_BENEF_TOKEN) ?? []).map((t) =>
    t.toLowerCase(),
  );
  // zaimek względny zaraz za wyrazem rozstrzyga liczbę: „, którzy” grupa, „, który”, „, któremu” osoba
  if (lc[0] === ',' && lc[1]?.startsWith('któr')) return lc[1] === 'którzy';
  const strong = lc.length > 0 && RE_BENEF_MP_ATTR.test(lc[0]);
  let gov = false;
  let pp = false;
  let other = false;
  for (let k = 0; k < lc.length; k++) {
    const w = lc[k];
    if (!RE_BENEF_WORD.test(w)) {
      gov = false;
      continue;
    }
    if (gov) {
      gov = benefGoverns(w);
      continue;
    }
    if (RE_BENEF_PREP.test(w)) {
      gov = true;
      pp = true;
      continue;
    }
    if (RE_BENEF_SKIP.test(w)) continue;
    let plural: boolean | null = null;
    if (RE_BENEF_PRED_PL.test(w)) plural = true;
    else if (RE_BENEF_PRED_OTHER.test(w)) plural = false;
    // wyraz przed „się” jest czasownikiem („leczą się”, „należy się”, „zapewnia się”)
    else if (lc[k + 1] === 'się') plural = /(?:ą|li)$/.test(w);
    if (plural === null) {
      // za frazą przyimkową wyraz na „-cy” bywa dopełniaczem („z terenu dzielnicy”, „z powodu ciężkiej
      // cukrzycy”), a nie drugim podmiotem
      if (RE_BENEF_OTHER_SUBJ.test(w) && !(pp && w.endsWith('cy'))) other = true;
      continue;
    }
    // imiesłów męskoosobowy zaraz za wyrazem przesądza mianownik liczby mnogiej
    if (!plural || (other && !strong)) return false;
    return strong || !benefInverted(lc, k + 1, /li(?:by|śmy)?$/.test(w));
  }
  // bez orzeczenia: podpis tabeli, nagłówek, wiersz zestawienia („Świadczeniobiorcy z powodu … według wieku”)
  return strong || lc.length === 0 || !RE_BENEF_WORD.test(lc[0]) || RE_BENEF_PREP.test(lc[0]);
}
/** „Świadczeniobiorcy” jako jedna osoba w tekście [a, b) (każde wystąpienie rozstrzyga benefGroupAt). */
function benefPersonIn(text: string, a: number, b: number): boolean {
  const s = text.slice(Math.max(0, a), b);
  if (!RE_BENEF_ANY.test(s)) return false;
  RE_BENEF_CY.lastIndex = 0;
  for (let m = RE_BENEF_CY.exec(s); m; m = RE_BENEF_CY.exec(s)) {
    if (!benefGroupAt(text, Math.max(0, a) + m.index)) return true;
  }
  return false;
}
/** Osoba wskazana słabiej (RE_EV_PERSON) albo „świadczeniobiorcy” jako jedna osoba w tekście [a, b). */
const evPersonIn = (text: string, a: number, b: number): boolean =>
  mtest(RE_EV_PERSON, text.slice(Math.max(0, a), b)) || benefPersonIn(text, a, b);
/**
 * Zaimek osobowy jako kotwica tylko w tym samym członie zdania co fraza: „On zwrócił uwagę, że
 * psychoterapia dla dzieci jest trudno dostępna” mówi o temacie, a nie o nim. Samo dzierżawcze
 * „jego”, „jej” przed rzeczownikiem osoby („jego zastępca”) wskazuje tę drugą osobę, a nie pacjenta.
 */
const RE_EV_PRONOUN = nb(
  `(?:on|ona|niego|niej|ją|go|jego|u${SP}niego|u${SP}niej)${NLA}(?!${SP}(?:zastęp|dyrektor|kierowni|przełożon|pełnomocni|obrońc|asystent|sekretar|pracowni|szef|prezes|zdani|opini|ocen)${L})`,
  'i',
);
/** Granica członu: przecinek, średnik, dwukropek albo „że”, „iż”, „który” zaczynające zdanie podrzędne. */
const RE_CLAUSE_BREAK = new RegExp(
  `[;(]|[,:](?!\\d)|${NOT_LETTER_BEFORE}(?:że|iż|któr${L}|gdy|kiedy|ponieważ|bo)${NLA}`,
  'gi',
);
/** Człon zdania z frazą: od ostatniej granicy przed frazą do pierwszej granicy po niej. */
function clauseAt(
  sentence: string,
  from: number,
  to: number,
): { head: string; clause: string; tail: string } {
  const [a, b] = boundsAt(sentence, from, to, RE_CLAUSE_BREAK);
  const rest = sentence.slice(to, b);
  const coord = RE_COORD.exec(rest);
  return {
    head: sentence.slice(a, from),
    clause: `${sentence.slice(a, from)} ${rest}`,
    tail: coord ? rest.slice(0, coord.index) : rest,
  };
}
/**
 * Orzeczenie w liczbie mnogiej w członie z frazą, przed nią albo zaraz po niej („Pracownicy obsługują e-ZLA”, „Rodzice
 * korzystają z…”, „Pracownicy przebywający na zwolnieniu otrzymują…”): podmiot zbiorowy, a nie konkretna osoba.
 */
const RE_PLURAL_VERB = nb(
  `(?:[${LO}]{2,}(?:ują|ają|eją|iją)|są|mają|mogą|chcą|biorą|idą|piszą|muszą)${NLA}`,
  'i',
);

/* ── Rola osoby przy zdarzeniu: pacjent, urzędnik albo świadczeniodawca ── */

/**
 * Granica zdania podrzędnego: „że”, „iż”, „który”, „gdy”, średnik, dwukropek. Przecinek i nawias nie,
 * bo wtrącenie („Pan Nowak, magazynier, przebywa…”) nie zmienia podmiotu, a „Pani Nowak, kierownik
 * działu kadr, przypomina, że zwolnienie lekarskie należy…” ma osobę w innym zdaniu niż fraza.
 */
const RE_SUB_BREAK = new RegExp(
  `;|:(?!\\d)|${NOT_LETTER_BEFORE}(?:że|iż|czy|ile|dlaczego|któr${L}|gdy|kiedy|ponieważ|bo|aby|żeby|jeżeli|jeśli)${NLA}`,
  'gi',
);
/** Granice [a, b) członu z frazą: od ostatniej granicy przed frazą do pierwszej granicy po niej. */
function boundsAt(sentence: string, from: number, to: number, re: RegExp): [number, number] {
  const br =
    re === RE_CLAUSE_BREAK
      ? clauseBreaks(sentence)
      : re === RE_SUB_BREAK
        ? subBreaks(sentence)
        : breaksOf(re, sentence);
  let a = 0;
  let k = 0;
  for (; k < br.length && br[k] < from; k += 2) a = br[k + 1];
  // szukanie od „to” daje pierwszą granicę z listy od tego miejsca: granica to jeden znak albo całe słowo
  // z literą przed nim zabronioną, więc żadna nie zaczyna się wewnątrz innej
  while (k < br.length && br[k] < to) k += 2;
  return [a, k < br.length ? br[k] : sentence.length];
}
/** Wszystkie granice członu w zdaniu jako pary [początek, koniec] (płaska tablica, tylko do odczytu). */
function breaksOf(re: RegExp, sentence: string): number[] {
  const out: number[] = [];
  re.lastIndex = 0;
  for (let m = re.exec(sentence); m; m = re.exec(sentence))
    out.push(m.index, m.index + m[0].length);
  return out;
}
const clauseBreaks = memo((s: string) => breaksOf(RE_CLAUSE_BREAK, s));
const subBreaks = memo((s: string) => breaksOf(RE_SUB_BREAK, s));
/**
 * Funkcja w wtrąceniu po nazwisku („Pan Nowak, wójt gminy,”, „Pani Kowalska, logopeda,”, „Pan Nowak,
 * konserwator,”): osoba występuje w roli urzędnika, świadczeniodawcy albo pracownika, a nie pacjenta.
 */
/** Wspólne części wyrazów funkcji i zawodów (FUNCTION_WORD, STAY_TRADE): tylko do testu, kolejność bez znaczenia. */
const TRADE_CARE = `psycholog|terapeut|psychoterapeut|pielęgniar|położn|ordynator`;
const TRADE_MED = `ratowni|fizjoterapeut|opiekun(?:ka)?${SP}medyczn|rezydent`;
const TRADE_COMMON = `kapelan|wolontariusz|student|praktykant|konserwator|elektryk|technik|serwisant|monter|hydraulik|informatyk|kierowc|kurier|dostawc|ochroniarz|sprzątacz|salow|sanitariusz|farmaceut|diagnost|laborant|dietety|sprzedaw|handlowc|przedstawiciel`;
const FUNCTION_WORD = `(?:kierowni|inspektor|wójt|burmistrz|starost|prezydent|marszał|proboszcz|ksiądz|wikar|lekar|lekark|nauczyciel|trener|instruktor|logoped|neurologoped|${TRADE_CARE}|dyrektor|specjalist|orzeczni|pedagog|wychowawc|kurator|asystent|pracowni(?:k|czka)${SP}socjaln|sędzi|referent|urzędni|sekretarz|prezes|rzeczni|koordynator|komendant|policjant|funkcjonariusz|dzielnicow|sołty|przewodnicząc|${TRADE_MED}|konsultant|doradc|ekspert|biegł|mediator|notariusz|adwokat|radc|prokurator|komorni|${TRADE_COMMON})${L}`;
const RE_FUNCTION_APPOS = atStart(
  `(?:${SP}[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?)?${SP0},${SP0}(?:[${LO}]+${SP})?${FUNCTION_WORD}${NLA}`,
  'i',
);
/** Tytuł lekarza przed nazwiskiem („Dr Anna Kowalska”, „lek. med. Jan Nowak”): lekarz, a nie pacjent. */
const RE_CLINICIAN_BEFORE = nl(
  `(?:dr|lek|prof|doc|mgr)\\.?(?:${SP}(?:med|n\\.[ \\t]?med|hab)\\.?)?${SP}$`,
  'i',
);
const RE_TITLED = nl(
  `(?:[Pp]an|[Pp]ani|[Pp]anu|[Pp]anią|[Pp]ana|[Pp]anem)${SP}(?!${OFFICE}${NLA})[${UP}][${LO}]+`,
  'g',
);
/**
 * Osoby z nazwy w zdaniu jako przedziały [a, b): „Pan Nowak”, „pani Ewy Kos”, imię z nazwiskiem.
 * Pomija lekarza z tytułem, osobę z funkcją w wtrąceniu i imię prelegenta w zdaniu o grupie.
 */
const patientNamed = memo(function patientNamed(sentence: string): [number, number][] {
  const out: [number, number][] = [];
  const keep = (a: number, b: number): void => {
    if (mtest(RE_CLINICIAN_BEFORE, lookBack(sentence, a, 16))) return;
    if (mtest(RE_FUNCTION_APPOS, sentence.slice(b, b + 60))) return;
    out.push([a, b]);
  };
  RE_TITLED.lastIndex = 0;
  for (let m = RE_TITLED.exec(sentence); m; m = RE_TITLED.exec(sentence))
    keep(m.index, m.index + m[0].length);
  if (!mtest(RE_NAME_NOT_PATIENT, sentence)) {
    RE_CAP_PAIR.lastIndex = 0;
    for (let m = RE_CAP_PAIR.exec(sentence); m; m = RE_CAP_PAIR.exec(sentence)) {
      const patron = mtest(RE_PATRON_BEFORE, lookBack(sentence, m.index, 24));
      if (!patron && (isGivenName(m[1]) || isGivenName(m[2]))) keep(m.index, m.index + m[0].length);
      RE_CAP_PAIR.lastIndex = m.index + m[1].length;
    }
    for (const [a, b] of obliqueNamed(sentence)) keep(a, b);
    RE_NAME_INITIAL.lastIndex = 0;
    for (let m = RE_NAME_INITIAL.exec(sentence); m; m = RE_NAME_INITIAL.exec(sentence)) {
      // autor dzieła przed jego tematem („Wykład prof. Adama K. o cukrzycy”, „Książka Marii S. o leczeniu…”)
      // to nie pacjent, tak jak przy pełnym imieniu i nazwisku; skrót tytułu („prof.”) bywa końcem zdania,
      // więc imię na początku zdania z tematem po nim liczy się tak samo
      const lead = sentence.slice(0, m.index);
      if (
        (mtest(RE_WORK_BEFORE, lookBack(sentence, m.index, 40)) || /^[ \t"„(]*$/.test(lead)) &&
        RE_TOPIC_AFTER_NAME.test(sentence.slice(m.index + m[0].length, m.index + m[0].length + 6))
      )
        continue;
      if (
        isGivenName(m[1]) ||
        (isFirstNameLike(m[1]) && !NOUN_LIKE_FIRST_NAMES.has(m[1].toLowerCase()))
      )
        keep(m.index, m.index + m[0].length);
    }
  }
  return out;
});
/**
 * Osoby z nazwy w zdaniu (patientNamed) i, w wierszu tabeli z osobą zakrytą przez passDelimitedTable,
 * jej maska w miejscu imienia i nazwiska, które przed zakryciem dawało tu przedział.
 */
function namedAt(text: string, from: number, sentence: string): [number, number][] {
  const named = patientNamed(sentence);
  if (!tablePersonRowAt(text, from)) return named;
  const mask = tableRows?.rows.get(tableRowIndex) ?? '';
  const out = named.slice();
  for (let i = sentence.indexOf(mask); mask && i >= 0; i = sentence.indexOf(mask, i + mask.length))
    out.push([i, i + mask.length]);
  return out;
}
const spanIn = (spans: [number, number][], a: number, b: number): boolean =>
  spans.some(([x, y]) => x >= a && y <= b);
/**
 * Pierwsza osoba w zdaniu podrzędnym z frazą: czasownik przeszły albo „u mnie” w nim, albo „mój”,
 * „mojego” tuż przed frazą.
 */
function firstPersonIn(sentence: string, a: number, b: number, f: number): boolean {
  return (
    mtest(RE_FIRST_PERSON, sentence.slice(a, f)) ||
    mtest(RE_FIRST_PERSON, sentence.slice(f, b)) ||
    mtest(RE_MY_BEFORE, sentence.slice(Math.max(a, f - 12), f))
  );
}

/**
 * Osoba w roli świadczeniodawcy, fundatora albo urzędnika tuż przed frazą („zajmuje się leczeniem
 * onkologicznym”, „jest specjalistką od psychoterapii”, „ufundował pobyt w hospicjum”, „udostępnia salę
 * na mityngi AA”, „od lat wydaję orzeczenia”, „Mam doświadczenie w terapii uzależnień”): fraza nazywa
 * usługę albo przedmiot pracy, a nie zdarzenie z życia tej osoby. Odbiorca w celowniku między
 * czasownikiem a frazą („wystawił mu zwolnienie”, „przyznał Panu Nowakowi rentę”) zostaje pacjentem.
 *
 * Rdzeń „świadcz” wskazuje usługodawcę jako czasownik i imiesłów („świadczy usługi”, „świadcząca
 * pomoc”, „usługi świadczone”) i w słowie „świadczeniodawca”. Rzeczownik „świadczenie” tylko jako
 * nazwa czynności z dopełnieniem usługi („świadczenie usług opiekuńczych”, „świadczeniem całodobowej
 * opieki”): sam to zasiłek albo renta osoby („przyznano świadczenie z powodu nerwicy”, „korzysta ze
 * świadczeń”, nazwy świadczeń „pomocy społecznej”, „pomocy materialnej”, „opieki zdrowotnej”),
 * a „świadczenie pracy” to praca tej osoby. „Świadczeniobiorca” to odbiorca, nie usługodawca.
 * Zaprzeczony albo przerwany czasownik z dopełnieniem „pracy”, „pracę” w liczbie pojedynczej („nie
 * świadczy pracy z powodu depresji”, „nie może świadczyć pracy”, „przestała świadczyć pracę”) to brak
 * pracy tej osoby, nie usługa. Bez zaprzeczenia („świadczy pracę przy leczeniu uzależnień”) i w liczbie
 * mnogiej („pracownicy nie świadczyli pracy”) zostaje znakiem usługodawcy, jak dotąd.
 */
const NO_WORK = `(?<![${LETTER}])(?:nie|przesta(?:ł|ła|je)|zaprzesta(?:ł|ła))${SP4}(?:[${LO}]{2,12}(?<!ą|li|ły)${SP4})?świadcz(?:y|ył|yła|yć)${SP4}prac(?:y|ę|ą)`;
const PROVIDES = `świadcz(?!eni(?:e|a|u|em|om|ami|ach)${NLA}|eń${NLA}|eniobior)${L}${NLA}(?!${SP4}prac(?:y|ę|ą)${NLA}(?<=${NO_WORK}))|świadczeni(?:e|a|u|em)(?=${SP4}(?:[${LO}]{1,20}(?:ych|ich|ej|ego)${SP4})?(?:usług|usługi|pomocy(?!${SP4}(?:społeczn|materialn))|opieki(?!${SP4}zdrowotn)|wsparcia|porad|poradnictwa)${NLA})`;
/**
 * Umowa usługodawcy z płatnikiem: „umowa na świadczenia (opieki zdrowotnej) w rodzaju …”, „kontrakt
 * na świadczenia”. Znakiem jest umowa z tym dopełnieniem, a nie samo „świadczenia”, które bywa
 * świadczeniem osoby („korzysta ze świadczeń opieki zdrowotnej w rodzaju …”).
 */
const CONTRACT = `(?:umow|kontrakt)${L}${SP4}na(?=${SP4}świadcze(?:ń|nia)${NLA})`;
const PROVIDER = `(?:zajmuj${L}|zajmował${L}|zajmie|specjalizuj${L}|specjalizował${L}|specjalist${L}|specjalizacj${L}|ekspert${L}|doświadczeni${L}|praktyk${L}|wydaj(?:e|ę|emy|ą)|wydaw${L}|wydał${L}|wyda|wystawia${L}|wystawił${L}|orzeka${L}|orzekał${L}|ufundow${L}|funduj${L}|sfinansow${L}|sfinansuj${L}|finansuj${L}|finansował${L}|dofinansow${L}|udostępni${L}|refunduj${L}|kontraktuj${L}|zakontraktow${L}|uczy|uczył${L}|wykłada${L}|szkoli${L}|prowadz${L}|prowadził${L}|oferuj${L}|zaoferow${L}|realizuj${L}|zrealizow${L}|organizuj${L}|zorganizow${L}|zapewni${L}|${PROVIDES}|${CONTRACT}|udziela${L}|udzielił${L}|wspiera${L}|wsparł${L}|koordynuj${L}|nadzoruj${L})`;
/**
 * Dopełnienie „świadczeń”, „świadczenia” zaraz po znaku usługodawcy („udziela świadczeń opieki
 * zdrowotnej w rodzaju …”, „umowa na świadczenia …”) nie liczy się do okna między znakiem a frazą.
 * Osoba między czasownikiem a dopełnieniem („udzielił Pani Annie Kowalskiej świadczeń”) zostaje
 * w odstępie, więc odbiorca w celowniku dalej jest pacjentem.
 */
const SERVICE_OBJ = `(?:${SP4}świadcze(?:ń|nia|nie)${NLA})?`;
const RE_PROVIDER_REL = nb(
  `${PROVIDER}${SERVICE_OBJ}((?:${SP4}[^ \\t,.;:!?]{1,30}){0,4})${SP4}$`,
  'i',
);
const RE_DATIVE_PERSON = nb(`(?:mu|jej|mi|mnie|im|jemu|niej|niemu)${NLA}`, 'i');
const RE_TITLED_ANY = new RegExp(`(?:Pan|Pani)${SP}[${UP}]`);
const RE_PROVIDER_COORD = nb(
  `${PROVIDER}${SERVICE_OBJ}((?:${SP4}[^ \\t,.;:!?]{1,30}){0,6})${SP4}(?:i|oraz|lub|albo)${SP4}$`,
  'i',
);
/**
 * Odbiorca usługi: rzeczownik „świadczenie usług”, „świadczenia opieki” po czasowniku odbioru
 * („wymaga świadczenia usług opiekuńczych”, „otrzymuje świadczenia opieki”, „korzysta ze świadczenia
 * usług”, „ubiega się o świadczenie usług”), także z odbiorcą w celowniku przed rzeczownikiem
 * („przyznano Panu Janowi Nowakowi świadczenie usług”, „przyznano jej świadczenie usług”). Osoba
 * dostaje usługę, a nie jej udziela. Inny wyraz po czasowniku („otrzymała dotację na świadczenie
 * usług”, „pobiera opłatę za świadczenie usług”) zostawia rzeczownik nazwą pracy usługodawcy.
 */
const RECEIVE = `przyzna${L}|otrzym${L}|uzysk${L}|wymaga(?:ć|ją|ł${L})?${NLA}|potrzebuj${L}|potrzebował${L}|korzyst${L}|skorzyst${L}|pobier${L}|pobrał${L}|dostaj${L}|dostał${L}|dostanie|odmówi${L}|odmawia${L}|objęt${L}|ubiega${L}${SP4}się|wnios(?:ek|ku|kuje|kował${L}|i|ła|ł|ły|li)${NLA}`;
const RE_RECEIVER_BEFORE = new RegExp(
  `${NOT_LETTER_BEFORE}(?:${capAlt(RECEIVE)})(?:${SP4}(?:z|ze|o))?(?:${SP4}(?:Panu|Pani|mu|jej|jemu|im|niemu|niej|[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?)){0,3}${SP4}$`,
);
const RE_SERVICE_NOUN = new RegExp(`^świadczeni(?:e|a|u|em)${NLA}`, 'i');
const providerRel = memo(function providerRel(before: string): boolean {
  const tail = before.slice(-160);
  const m = RE_PROVIDER_REL.exec(tail) ?? RE_PROVIDER_COORD.exec(tail);
  if (!m) return false;
  if (mtest(RE_SERVICE_NOUN, m[0]) && mtest(RE_RECEIVER_BEFORE, tail.slice(0, m.index)))
    return false;
  const gap = m[1];
  return !(
    mtest(RE_DATIVE_PERSON, gap) ||
    hasPerson(gap) ||
    mtest(RE_EV_PERSON, gap) ||
    mtest(RE_BENEF_CY_ONE, gap) ||
    mtest(RE_TITLED_ANY, gap)
  );
});
/**
 * Grupa w liczbie mnogiej tuż po frazie („pobyt w hospicjum dla samotnych mieszkańców”, „leczenie
 * onkologiczne dzieci”, „zasiłku chorobowego dla pracowników tymczasowych”, „u dorosłych”): mowa
 * o usłudze albo zasadzie dla grupy, a nie o zdarzeniu z życia konkretnej osoby.
 */
const GROUP = `(?:dzieci|dzieciom|osób|osobom|pracowników|pracownikom|pracownic|mieszkańców|mieszkańcom|mieszkanek|seniorów|seniorom|seniorek|uczniów|uczniom|uczennic|pacjentów|pacjentom|pacjentek|dorosłych|młodzieży|kobiet|mężczyzn|chorych|rodzin|podopiecznych|podopiecznym|więźniów|osadzonych|osadzonym|żołnierzy|emerytów|rencistów|ubezpieczonych|studentów|wychowanków|klientów|beneficjentów|świadczeniobiorców|ludzi|niemowląt|noworodków|nastolatków)`;
const RE_GROUP_AFTER = atStart(
  `${SP0}(?:(?:dla|u|wśród|wobec)${SP})?(?:(?:\\d+|kilku|kilkunastu|kilkudziesięciu|wielu|wszystkich|[${LO}]{3,}(?:ych|ich|ym|im))${SP}){0,2}${GROUP}${NLA}`,
  'i',
);

/* ── Podmiot zdania przy czasowniku zdarzenia ── */

const SUBJ_FILLER = new Set(
  (
    'i oraz a ale lecz natomiast zaś jednak więc także również też ponadto następnie potem wtedy wówczas wczoraj dziś ' +
    'dzisiaj niedawno ostatnio obecnie aktualnie nadal wciąż ponownie już jeszcze kilkukrotnie wielokrotnie dwukrotnie ' +
    'wcześniej później niestety ostatecznie dodatkowo faktycznie rzeczywiście prawdopodobnie najprawdopodobniej codziennie ' +
    'regularnie stale systematycznie zwykle zazwyczaj czasem czasami nie np. m.in. to tak r. roku stycznia lutego marca ' +
    'raz razy dwa trzy cztery pięć kilka kilkanaście parę że iż czy ile dlaczego gdy kiedy ponieważ bo aby żeby jeżeli jeśli gdyż choć chociaż ' +
    'kwietnia maja czerwca lipca sierpnia września października listopada grudnia'
  ).split(' '),
);
const SUBJ_PREP = new Set(
  'w we od do po przed przez dnia z ze na około ok. u przy dla podczas według wg'.split(' '),
);
const RE_ADJ_TOKEN = atStart(`[${LO}]{2,}(?:ym|im|ej|ego|ych|ich|ą)$`);
const RE_UP_TOKEN = atStart(`[${UP}]`);
const RE_NAME_TOKEN = atStart(`[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?$`);
/** Podmiot-człowiek w mianowniku: rola, krewny, zaimek („Pozwany”, „Syn”, „ona”). */
const RE_SUBJ_ROLE =
  /^(?:pracowni(?:k|ca)|wnioskodaw(?:ca|czyni)|powód|powódka|pozwan[ya]|poszkodowan[ya]|ubezpieczon[ya]|skarżąc[ya]|uczestni(?:k|czka)|mąż|żona|ojciec|matka|syn|córka|dziecko|małoletni[a]?|pacjent(?:ka)?|chor[ya]|uczeń|uczennica|wychowan(?:ek|ka)|podopieczn[ya]|klient(?:ka)?|babcia|dziadek|mama|tata|wujek|ciocia|szwagier(?:ka)?|synowa|zięć|kuzyn(?:ka)?|pasierb(?:ica)?|pensjonariusz(?:ka)?|sąsiad(?:ka)?|badan[ya]|orzekan[ya]|brat|siostra|wnu(?:k|czka)|teś(?:ć|ciowa)|ojczym|macocha|konkubent(?:ka)?|partner(?:ka)?|senior(?:ka)?|emeryt(?:ka)?|rencist(?:a|ka)|osadzon[ya]|skazan[ya]|oskarżon[ya]|podejrzan[ya]|chłopiec|dziewczynka|dziewczyna|noworodek|niemowlę|mężczyzna|kobieta|on|ona|ja|świadczeniobiorc[aą]|stażyst(?:a|ka)|nauczyciel(?:ka)?|radn[ya]|interesant(?:ka)?|petent(?:ka)?|mieszka(?:niec|nka)|beneficjent(?:ka)?|opiekun(?:ka)?|kierowca|sprawca|ofiara|świadek|lokator(?:ka)?|najemca|ubezpieczając[ya]|zmarł[ya]|zainteresowan[ya]|niepełnosprawn[ya]|strona|jego|jej|mój|moja|moje)$/i;
const RE_OFFICE_TOKEN = atStart(`${OFFICE}$`);
function personStart(tok: string[], i: number): boolean {
  const w = tok[i];
  if (/^\[(?:PESEL|DATA-URODZENIA)\]$/.test(w)) return true;
  if (/^(?:Pan|Pani)$/.test(w))
    return (
      i + 1 < tok.length && mtest(RE_UP_TOKEN, tok[i + 1]) && !mtest(RE_OFFICE_TOKEN, tok[i + 1])
    );
  if (mtest(RE_UP_TOKEN, w) && isGivenName(w)) return true;
  return mtest(RE_SUBJ_ROLE, w);
}
type SubjectKind = 'person' | 'none' | 'verb' | 'name' | 'other';
/**
 * Kto jest podmiotem przed czasownikiem: człowiek z roli, krewnego, zaimka albo imienia („person”),
 * brak podmiotu w zdaniu, czyli podmiot domyślny z poprzedniego zdania („none”; „verb”, gdy przed frazą
 * stoi czasownik albo inny wyraz małą literą: „że „pije za dużo” i dwa razy trafił”), samo nazwisko
 * („name”: jeden albo dwa wyrazy z wielkiej litery) albo rzecz, instytucja, miejsce („other”:
 * „Hurtownia przyjmuje”, „a szpital stosuje”, „Teczka Pana Nowaka leży”, „Pomnikowy dąb jest”).
 * Przysłówki, spójniki, daty i przyimek z dopełnieniem („Od roku”, „W dniu 3 marca 2025 r.”,
 * „Na tym oddziale”) nie są podmiotem.
 */
const subjectKind = memo(function subjectKind(region: string): SubjectKind {
  const tok = region.match(/\[[^\]\n]{1,30}\]|[^\s,;:„”"()–]+/g) ?? [];
  let i = 0;
  while (i < tok.length) {
    const w = tok[i];
    const lw = w.toLowerCase();
    if (SUBJ_FILLER.has(lw) || /^[\d./-]+$/.test(w)) {
      i++;
      continue;
    }
    if (SUBJ_PREP.has(lw)) {
      i++;
      while (
        i < tok.length &&
        (mtest(RE_ADJ_TOKEN, tok[i]) || /^(?:tym|tej|tę|ten|tamtym|[\d./-]+)$/i.test(tok[i]))
      )
        i++;
      if (i < tok.length && !personStart(tok, i)) i++;
      continue;
    }
    if (personStart(tok, i)) return 'person';
    if (!mtest(RE_UP_TOKEN, w) && !(i > 0 && /^(?:a|zaś|natomiast)$/i.test(tok[i - 1])))
      return 'verb';
    let k = i;
    while (k < tok.length && k - i < 2 && mtest(RE_NAME_TOKEN, tok[k]) && !/^pan/i.test(tok[k]))
      k++;
    if (k > i && (k === tok.length || !mtest(RE_UP_TOKEN, tok[k]))) return 'name';
    return 'other';
  }
  return 'none';
});
/**
 * Podmiot czasownika zdarzenia: najpierw człon z frazą (po przecinku zaczyna się nowe orzeczenie,
 * „a szpital stosuje”), a gdy człon nie ma podmiotu, początek zdania podrzędnego („Pan Nowak,
 * konserwator, przebywał…”). verbTail zdejmuje z końca czasownik zdarzenia („przebywał w”, „był”).
 */
function eventSubject(
  text: string,
  starts: number[],
  from: number,
  to: number,
  verbTail?: RegExp,
): SubjectKind {
  const sentence = sentenceAt(text, starts, from, to);
  const s0 = Math.max(starts[sentenceIndex(starts, from)], from - SPAN);
  const f = from - s0;
  const t = to - s0;
  const strip = (s: string): string => (verbTail ? s.replace(verbTail, '') : s);
  const [ca] = boundsAt(sentence, f, t, RE_CLAUSE_BREAK);
  const near = subjectKind(strip(sentence.slice(ca, f)));
  if (near !== 'none' && near !== 'verb') return near;
  const [sa] = boundsAt(sentence, f, t, RE_SUB_BREAK);
  if (sa >= ca) return near;
  const far = subjectKind(sentence.slice(sa, ca));
  return far === 'person' || far === 'name' ? far : near;
}

interface HealthEvent {
  re: RegExp;
  /** Czasownik osobowy w liczbie pojedynczej („leczy się”, „przebywa na zwolnieniu”) wskazuje osobę sam. */
  self?: boolean;
  /** Dodatkowy warunek odrzucenia (wyliczenie stopni, tytuł dokumentu, personel szpitala). */
  reject?: (whole: string, offset: number, m: string, starts: number[], mask: string) => boolean;
  /** Fraza tylko obok innej zakrytej danej o zdrowiu w tym samym zdaniu („ciążę prowadzi lekarz”). */
  afterMask?: boolean;
  /**
   * Podmiotem czasownika musi być człowiek („trafił do szpitala”, „był operowany”): pismo, przesyłka
   * i delegacja też „trafiają do szpitala”, a pobyt „jako kapelan” albo „z wizytą” to praca, nie leczenie.
   */
  subject?: boolean;
  /** Zdarzenie zapisane po angielsku: kotwicą jest osoba w zdaniu angielskim (patrz enAnchor). */
  en?: boolean;
  /** Niepełnosprawność: konkretne orzeczenie w zdaniu (numer, data, symbol przyczyny) wskazuje osobę mimo cytatu przepisu. */
  doc?: boolean;
  /** Fraza orzeczenia jako pozycja listy, pole albo zaznaczona opcja w piśmie o osobie (patrz docItem). */
  docItem?: boolean;
  /** Fraza z wielkiej litery w środku zdania nie jest nazwą własną („jest Świadkiem Jehowy”). */
  proper?: boolean;
  /** Fraza zaraz po łączniku osoby („był karany”, „jest wyznania”): słowo tematu kilka wyrazów wcześniej nie rządzi frazą. */
  noTopic?: boolean;
  /** Cytat przepisu w zdaniu (art., §, kk) nie czyni go przepisem: wyrok i uzasadnienie cytują podstawę przy osobie. */
  citations?: boolean;
  /** Zdanie wskazuje konkretną osobę samo (postanowienie z datą i sygnaturą): maska bez dalszej kotwicy, ale nie w przepisie. */
  accept?: (sentence: string, whole: string, offset: number, m: string) => boolean;
}
const ev = (src: string, opts: Omit<HealthEvent, 're'> = {}): HealthEvent => ({
  re: nb(`(?:${src})${NOT_LETTER_AFTER}`, 'g'),
  ...opts,
});
const RE_DEGREE_LIST_BEFORE = new RegExp(`${DEGREE}${SP0}(?:lub|albo|i|oraz|,|/)${SP0}$`);
const RE_DEGREE_LIST_AFTER = atStart(`${SP0}(?:lub|albo|i|oraz|,|/)${SP0}${DEGREE}`);
const degreeList = (whole: string, offset: number, m: string): boolean =>
  mtest(RE_DEGREE_LIST_BEFORE, lookBack(whole, offset, 30)) ||
  mtest(RE_DEGREE_LIST_AFTER, ahead(whole, offset + m.length, 30));
/**
 * Konkretne orzeczenie: wartość przy orzeczeniu albo przy jego masce. Numer i data („nr 214/2025”,
 * „z dnia 3 lipca”: grupa 1), data wydania, termin ważności z datą, „bezterminowe”. Słowo bez
 * wartości („ważne do dnia wskazanego”) i data progu („wydane dnia … lub wcześniej”) to przepis.
 */
const RE_DOC_CONCRETE = new RegExp(
  `(?:${NOT_LETTER_BEFORE}${cap('orzeczeni')}[${LO}]*|\\])(?:${SP4}[^ \\t\\n.;]{1,40}){0,8}?${SP4}(?:(nr\\.?|numer|z${SP4}dnia)|(?:wydan|ważn)[${LO}]{1,3}${SP4}(?:do${SP4})?(?:dnia${SP4})?)${SP0}[\\d[](?![^;\\n]{0,30}${NOT_LETTER_BEFORE}(?:lub|albo)${SP}(?:wcześniej|później)${NLA})|${NOT_LETTER_BEFORE}bezterminow[eay]${NLA}`,
);
const RE_DIS_CODE = new RegExp(DIS_CODE);
const RE_DOC_SUBJECT = /^[ \t"„(–-]*(?:\d{1,2}[.)][ \t]*)?Orzeczeni/;
/** Bezosobowe zdanie przepisu („wydaje się osobie”, „dołącza się orzeczenie”). */
const RE_IMPERSONAL = nb(
  `(?:wydaj|dołącz|przyznaj|ustal|uznaj|wskazuj|stosuj)[${LO}]{1,2}${SP}się${NLA}`,
  'i',
);
/**
 * Niepełnosprawność bez kotwicy osoby, ale przy konkretnym orzeczeniu. Numer i data wskazują osobę
 * mimo cytatu przepisu; słabszy znak (data wydania, „bezterminowe”, symbol przy frazie, nie sam kod
 * w zdaniu) tylko poza przepisem, warunkiem, statystyką i zdaniem bezosobowym.
 */
function docConcrete(m: string, sentence: string, rest: string): boolean {
  if (mtest(RE_QUESTION, sentence)) return false;
  const d = RE_DOC_CONCRETE.exec(sentence);
  if (d?.[1]) return true;
  // sam symbol liczy się przy frazie, ale nie w podmiocie zdania ogólnego („Orzeczenie … z symbolem 05-R uprawnia do…”)
  if (
    !d &&
    (/^\d/.test(m) ||
      !mtest(RE_DIS_CODE, m) ||
      (mtest(RE_DOC_SUBJECT, sentence) && /^[^.;\n]*?[a-ząćęłńóśźż]{3}/.test(rest)))
  )
    return false;
  return !(
    isGenericRule(sentence) ||
    [RE_NORMATIVE, RE_NORMATIVE_WEAK, RE_IF, RE_STATS, RE_IMPERSONAL].some((r) =>
      mtest(r, sentence),
    )
  );
}
/** Pole osoby z wartością w piśmie („PESEL:”, „Pani: …”, „Wnioskodawca: …”) albo zakryty PESEL. */
const RE_DOC_PERSON =
  /(?:^|\n)[ \t]*(?:PESEL|imię[ \t]+i[ \t]+nazwisko|nazwisko[ \t]+i[ \t]+imię|pan|pani|wnioskodawc\p{L}*|osoba[ \t]+niepełnosprawna)[^\n:]{0,30}:[ \t]*\S/iu;
/** Zaznaczona opcja przed frazą w tym samym wierszu („[X] orzeczenie o znacznym stopniu …”). */
const RE_CHECKED_BEFORE = /(?:\[[xX✓✔]\]|[☒☑])[^[\]☐□☒☑\n]*$/;
/** Formuła orzeczenia nad listą („orzeka, że:”, „orzeka się:”, „ustalono:”). */
// Pod formułą stoi zwykle blok osoby (imię i nazwisko, PESEL, data urodzenia, dowód, adres, pusty wiersz).
const RE_RULING_ABOVE =
  /(?:orzeka(?:[ \t]+się)?(?:,?[ \t]+że)?|orzeczono|ustalono)[ \t]*:[ \t]*\n(?:[^\n]*\n){0,10}[^\n]*$/i;
let docPersonText = '';
let docPersonValue = false;
/**
 * Stopień i początek niepełnosprawności w piśmie o osobie (PESEL, pole osoby), zapisane jako zaznaczona
 * opcja albo punkt pod „orzeka, że:” („1. jest zaliczona do umiarkowanego stopnia …”). Zdanie przepisu, warunek, statystyka i pytanie zostają,
 * tak jak niezaznaczona opcja (uncheckedOption).
 */
function docItem(ctx: RedactCtx, whole: string, offset: number, sentence: string): boolean {
  if (whole !== docPersonText) {
    docPersonText = whole;
    docPersonValue = whole.includes(ctx.M.PESEL) || mtest(RE_DOC_PERSON, whole);
  }
  if (!docPersonValue || mtest(RE_QUESTION, sentence)) return false;
  if (
    isGenericRule(sentence) ||
    [RE_NORMATIVE, RE_NORMATIVE_WEAK, RE_IF, RE_STATS, RE_IMPERSONAL].some((r) =>
      mtest(r, sentence),
    )
  )
    return false;
  const line = whole.slice(whole.lastIndexOf('\n', offset - 1) + 1, offset);
  // Sam znacznik listy nie wystarcza: pismo urzędu do osoby wylicza też wymagane załączniki, warunki
  // świadczenia i stawki („należy dołączyć: 1. orzeczenie o znacznym stopniu …”, „1. znaczny stopień … – 300 zł”).
  return RE_CHECKED_BEFORE.test(line) || RE_RULING_ABOVE.test(lookBack(whole, offset, 400));
}
/**
 * Kod poza frazą orzeczenia: objaśnienie („symbol 05-R oznacza…”), liczba przy kodzie w zestawieniu
 * („05-R – 120”) i zdanie bez orzeczenia, stopnia, etykiety „przyczyny” ani zakrytej frazy zdrowia zostają.
 */
const RE_CODE_DEF = atStart(
  `(?:${SP}(?:oznacza|obejmuje|dotyczy)${NLA}|${SP0}(?:[–—:-]${SP0})?\\d)`,
);
const RE_DIS_CONTEXT = /orzecz|niepełnospr|stopni/i;
const symbolReject = (w: string, o: number, m: string, st: number[], mask: string): boolean => {
  const s = sentenceAt(w, st, o, o + m.length);
  return (
    mtest(RE_CODE_DEF, ahead(w, o + m.length, 12)) ||
    !(mtest(RE_DIS_CONTEXT, s) || /przyczyn/i.test(lookBack(w, o, 30)) || s.includes(mask))
  );
};
/** Krewny w liczbie pojedynczej przed albo po frazie niepełnosprawności („syna z niepełnosprawnością”, „niepełnosprawną matką”). */
const KIN_ADULT =
  '(?:syn(?:a|owi|em)?|córk(?:a|i|ę|ą|ce)|mąż|męż(?:a|owi|em)|żon(?:a|y|ę|ą|ie)|ojc(?:a|u|em)|ojciec|matk(?:a|i|ę|ą|ce)|brat(?:a|u|em)?|siostr(?:a|y|ę|ą|ze)|wnu(?:k(?:a|iem|owi)?|czk(?:a|i|ę|ą|ce))|małoletni(?:ego|ej|a)?)';
const KIN_SG = `(?:${KIN_ADULT}|dzieck(?:o|a|u|iem))`;
/** Temat zamiast faktu: tytuł z dwukropkiem („Poradnik dla rodziców: …”) i zestawienie „niepełnosprawność dziecka a świadczenia”. */
const RE_TITLE_LINE =
  /(?:poradnik|broszur|ulotk|temat|tytuł|konferencj|szkoleni|warsztat)[^:\n]{0,40}:[ \t]*$/i;
const RE_VERSUS = atStart(
  `${WS}${KIN_SG}${SP}a${SP}(?!(?:także|też|ponadto|również|nie)${NLA})[${LO}]`,
);
/** Próg wieku z przepisu („po ukończeniu przez dziecko 3 lat”) bez dorosłego krewnego ani osoby z nazwy. */
const RE_AGE_RULE = nb(`ukończeni[ua]${SP}(?:przez${SP}[${LO}]+${SP})?\\d{1,2}${SP}(?:lat|roku)`);
const RE_KIN_ADULT = nb(`${KIN_ADULT}${NLA}`, 'i');
const kinReject = (w: string, o: number, m: string, st: number[]): boolean => {
  const s = sentenceAt(w, st, o, o + m.length);
  return (
    mtest(RE_TITLE_LINE, lookBack(w, o, 60)) ||
    mtest(RE_VERSUS, ahead(w, o + m.length, 30)) ||
    (mtest(RE_AGE_RULE, s) && !mtest(RE_KIN_ADULT, s) && namePairAt(s) < 0)
  );
};
/** Tytuł dokumentu („karta informacyjna leczenia szpitalnego”) i kształcenie terapeutów („szkoła psychoterapii”). */
const RE_TITLE_BEFORE = new RegExp(
  `(?:informacyjn${L}|szkoł${L}|kurs${L}|szkoleni${L}|studi${L}|certyfikat${L}|dyplom${L}|ofert${L}|program${L}|zakres${L}|koszt${L}|finansowani${L}|refundacj${L})(?:${SP}(?:z|ze|w${SP}zakresie))?${SP}$`,
  'i',
);
const titleBefore = (whole: string, offset: number): boolean =>
  mtest(RE_TITLE_BEFORE, lookBack(whole, offset, 40));
/** Terapię prowadzi terapeuta, logopeda, poradnia („prowadzi terapię logopedyczną”): to usługa, a nie leczenie osoby. */
const RE_PROVIDER_BEFORE = new RegExp(
  `(?:prowadz${L}|prowadził${L}|oferuj${L}|realizuj${L}|organizuj${L}|zapewnia${L}|świadcz${L}|udziela${L})${SP}(?:[${LO}]+${SP}){0,2}$`,
  'i',
);
const providerBefore = (whole: string, offset: number): boolean =>
  mtest(RE_PROVIDER_BEFORE, lookBack(whole, offset, 40));
const staffBefore = (whole: string, offset: number, _m: string, starts: number[]): boolean =>
  mtest(RE_HOSPITAL_STAFF, sentenceHead(whole, starts, offset));
/** Placówka tuż przed frazą („poradni leczenia uzależnień”, „ośrodka terapii”): nazwa placówki, a nie leczenie osoby. */
const RE_PLACE_BEFORE = nb(
  `(?:poradni${L}|przychodni${L}|ośrod(?:ek|ka|ku|kiem|ków|kach)|oddzia(?:ł|łu|le|łem|łów)|centr(?:um|ów|ach)|gabinet${L}|zakład${L}|klinik${L}|placów(?:ka|ki|ce|kę|ek)|specjalist${L}|terapeut${L})${SP}$`,
  'i',
);
const placeBefore = (whole: string, offset: number): boolean =>
  mtest(RE_PLACE_BEFORE, lookBack(whole, offset, 30));

/**
 * Temat pisma albo procedury tuż przed frazą: zasady, wnioski, informacje, druk, system, rozliczenie,
 * wypłata, pytanie, kolejka, dostęp, szkolenie, wykaz („zasady wypłaty zasiłku chorobowego”, „druk
 * zwolnienia lekarskiego”, „pytanie o urlop dla poratowania zdrowia”, „kolejki do psychoterapii”,
 * „Spotkanie dotyczyło zwolnień lekarskich”, „zasiłek za okres pobytu w szpitalu”). Wtedy fraza nazywa sprawę, a nie zdarzenie z życia osoby.
 * Między tematem a frazą mogą stać dwa wyrazy („z zakresu opieki po operacji”), ale nie zaimek ani
 * rola osoby („dotyczy jego zwolnienia”), bo wtedy sprawa jest już czyjaś.
 */
const PERSON_WORD = `(?:jego|jej|ich|mojego|mojej|mego|mej|swojego|swojej|swego|pana|pani|syna|córki|męża|żony|ojca|matki|dziecka|pracownika|pracownicy|wnioskodawcy|wnioskodawczyni|ucznia|uczennicy|małoletni${L}|ubezpieczon${L}|pozwan${L}|powoda|powódki|skarżąc${L})`;
const RE_TOPIC_BEFORE = nb(
  `(?:zasad${L}|pytani(?:e|a|em|u)(?:${SP}o)?|zapyta${L}${SP}o|kolejk${L}(?:${SP}(?:do|na))?|dostęp(?:u|em)?${SP}do|dostępnoś${L}|informacj${L}(?:${SP}(?:o|na${SP}temat|dotycząc${L}))?|informuj${L}${SP}o|druk${L}|formularz${L}|wzor(?:u|em|y|ów)|wzór|system${L}|rozliczeni${L}|rozlicza${L}|wypłat${L}|wypłaca${L}|przyznawani${L}|przyznani${L}|udzielani${L}|wystawiani${L}|kwesti${L}|dotycząc${L}|dotycz(?:y|ą|ył|yła|yło|yły)|temat${L}|z${SP}zakresu|w${SP}zakresie|wnios(?:ki|ków|kami|kach)${SP}o|odwołani(?:a|ach|om)${SP}od|liczb${L}|statystyk${L}|kosztów|koszt[yu]?|finansowani${L}|refundacj${L}|organizacj${L}|obsług${L}|obsługuj${L}|ewidencj${L}|rejestr${L}|opisano|opis(?:u|ie)?|zestawieni${L}|wykaz${L}|procedur${L}|wykorzystywani${L}|wykorzystani${L}|kontrol[aięą]|o${SP}zasadach|za${SP}(?:okres|czas)|w${SP}sprawie|co${SP}do|na${SP}temat|omawia${L}|omówi${L}|omówił${L}|dyskutow${L}|przedyskutow${L}|rozmawia${L}${SP}o|analizow${L}|przeanalizow${L}|opracow${L}|referow${L}|prezentow${L}|zaprezentow${L}|raport${L}(?:${SP}o)?|sprawozdani${L}|analiz${L}|wskaźnik${L}|brak(?:u|iem)?|zajęci(?:a|ach|om)${SP}z)` +
    `(?:${SP}(?!${PERSON_WORD}${NLA})(?:[${LO}]{3,}|z|ze|w|we|o|na|do|u|po)){0,3}${SP}$`,
  'i',
);
/** Osoba zaraz po frazie w dopełniaczu („zasiłku chorobowego Pana Nowaka”, „zwolnienia lekarskiego pracownika”). */
const RE_OWNER_AFTER = atStart(
  `${SP0}(?:(?:Pana|Pani|pana|pani)${SP}[${UP}]|[${UP}][${LO}]+${SP}[${UP}][${LO}]+|${PERSON_WORD}${NLA})`,
);
function topicBefore(whole: string, offset: number, m: string): boolean {
  if (!mtest(RE_TOPIC_BEFORE, lookBack(whole, offset, 70))) return false;
  return !mtest(RE_OWNER_AFTER, ahead(whole, offset + m.length, 40));
}

/**
 * Podmiot rzeczowy na początku członu („Pismo pana Nowaka trafiło do szpitala”, „Przesyłka trafiła…”,
 * „Delegacja radnych przebywała w szpitalu”): pismo, rzecz, grupa albo instytucja, a nie pacjent.
 */
const RE_THING_SUBJECT = atStart(
  `[ \\t"„(]*(?:(?:wczoraj|dziś|dzisiaj|następnie|potem|ponadto|również|także|natomiast|jednak|ostatecznie|niezwłocznie)${SP})?(?:pism|przesyłk|paczk|list[yu]?${NLA}|wnios(?:ek|ku|kiem|ki|ków|kami)${NLA}|skarg|zgłoszeni|dokument|korespondencj|faktur|decyzj|spraw[ay]${NLA}|dostaw|transport|sprzęt|aparat|urządzeni|karetk|delegacj|komisj|kontrol|ekip|grup|zesp[oó]ł|zamówieni|darowizn|dotacj|środk|pieniądz|informacj|odpowied|zawiadomieni|wezwani|zapytani|towar|lek(?:i|ów)?${NLA}|szczepionk|próbk|materiał|odpad|pojazd|samochód|autobus|wycieczk|zbiórk|kwot|wizytacj|kurier|personel|zarząd|chorob|schorzeni|nowotw|depresj|zaburzeni|infekcj|problem|usterk|awari|błąd|błęd|maszyn|dźwig|system|sieć|sieci|metod|urząd|urzęd|placówk|gmin|spółk|firm|instytucj)${L}${NLA}`,
  'i',
);
/**
 * Cel pobytu po miejscu: praca albo wizyta („jako kapelan”, „z wizytą”, „na spotkaniu”, „w celu kontroli”).
 * Nowe zdanie składowe po przecinku ze spójnikiem („…, dlatego wnoszę o urlop w ramach…”) ma już własny cel.
 */
const RE_STAY_PURPOSE = atStart(
  `(?:(?!,${SP0}(?:dlatego|więc|bo|ponieważ|gdyż|zatem|a|ale|lecz|oraz|i)${NLA})[^.;!?\\n]){0,40}?${NOT_LETTER_BEFORE}(?:jako|z${SP}wizyt${L}|służbowo|w${SP}celu|w${SP}ramach|na${SP}(?:spotkani${L}|kontroli|szkoleniu|dyżurze|zebraniu|naradzie|wizytacji|konferencji|posiedzeniu|praktyce|stażu|delegacji))${NLA}`,
  'i',
);
function thingSubject(whole: string, offset: number, m: string, starts: number[]): boolean {
  const sentence = sentenceAt(whole, starts, offset, offset + m.length);
  const s0 = Math.max(starts[sentenceIndex(starts, offset)], offset - SPAN);
  const { head } = clauseAt(sentence, offset - s0, offset - s0 + m.length);
  return (
    mtest(RE_THING_SUBJECT, head) || mtest(RE_STAY_PURPOSE, ahead(whole, offset + m.length, 60))
  );
}
/**
 * Używanie substancji, które nie mówi o konkretnej osobie: przeczenie tuż przed czasownikiem („nie pije
 * alkoholu w pracy”), pytanie („Czy dziecko bierze dopalacze?”, „Sprawca brał narkotyki?”), dane z badań
 * („wynika z badań ESPAD”), podmiot zwierzę, instytucja albo zbiorowość w członie przed czasownikiem
 * („Pies służbowy wącha…”, „Policja bierze narkotyki…”, „Spółka przepija pieniądze”, „młodzież pije”, „statystyczny Polak”,
 * „dorosły mieszkaniec”) i cel czynności po substancji („do analizy”, „z magazynu depozytów”).
 */
const RE_NEGATION_BEFORE = new RegExp(`${NOT_LETTER_BEFORE}nie${SP4}$`, 'i');
/** Znak zapytania w tym samym członie („…, czy mogę złożyć wniosek?” pyta o coś innego). */
const RE_QUESTION_AHEAD = /^[^.!?\n,;:]{0,160}\?/;
const RE_SURVEY = nb(
  `(?:wynik(?:a|ało|ają)${SP}z|z${SP}(?:badań|danych|raportu|ankiet${L})|według${SP}(?:badań|danych|raportu)|CBOS|ESPAD|PARPA|GUS)${NLA}`,
  'i',
);
const RE_CONSUMER_NOT_SUBJECT = nb(
  `(?:pies|psa|psy|psem|suk[aię]|kot|kota|koty|kotka|koń|konia|zwierz[${LO}]*|policj[${LO}]*|straż[${LO}]*|służb[${LO}]*|prokuratur[${LO}]*|laboratori[${LO}]*|młodzież[${LO}]*|statystyczn[${LO}]*|przeciętn[${LO}]*|mieszka(?:niec|ńcy|ńca|ńców)|Pola(?:k|cy|ków)|Polk[ai]|spółk[${LO}]*|firm[aiyęą]|zarząd[${LO}]*|bank[${LO}]{0,3}|gmin[${LO}]*|urząd|urzęd[${LO}]*|instytucj[${LO}]*|fundacj[${LO}]*|stowarzyszeni[${LO}]*|ministerstw[${LO}]*)${NLA}`,
  'i',
);
const RE_HANDLING_AFTER = atStart(
  `[^.;!?\\n]{0,30}?${NOT_LETTER_BEFORE}(?:do${SP}(?:analiz${L}|bada(?:ń|nia)|ekspertyz${L}|kalibracj${L}|utylizacj${L}|zabezpieczeni${L}|depozyt${L}|magazyn${L})|z${SP}(?:magazyn${L}|depozyt${L})|w${SP}bagaż${L})${NLA}`,
  'i',
);
/** Przed rzeczownikiem używania: zakaz, profilaktyka, skutki („zakaz używania narkotyków na terenie zakładu”). */
const RE_USE_RULE_BEFORE = nb(
  `(?:zakaz${L}|zabrani${L}|zabronion${L}|zapobiegani${L}|przeciwdziałani${L}|profilaktyk${L}|skutk${L}|szkodliwoś${L}|konsekwencj${L}|ryzyk${L}|zagrożeni${L})${SP4}$`,
  'i',
);
function consumerNot(whole: string, offset: number, m: string, starts: number[]): boolean {
  if (mtest(RE_NEGATION_BEFORE, lookBack(whole, offset, 8))) return true;
  if (mtest(RE_QUESTION_AHEAD, ahead(whole, offset, 220))) return true;
  const sentence = sentenceAt(whole, starts, offset, offset + m.length);
  if (mtest(RE_SURVEY, sentence)) return true;
  const s0 = Math.max(starts[sentenceIndex(starts, offset)], offset - SPAN);
  const { head } = clauseAt(sentence, offset - s0, offset - s0 + m.length);
  // sprawca czynności po „przez” („został zatrzymany przez Policję w stanie nietrzeźwości”) nie jest podmiotem zdania
  return (
    mtest(RE_CONSUMER_NOT_SUBJECT, head.replace(RE_PASSIVE_AGENT, ' ')) ||
    mtest(RE_HANDLING_AFTER, ahead(whole, offset + m.length, 60))
  );
}
/** Sprawca w stronie biernej („przez Policję”, „przez Straż Miejską”, „przez patrol policji”). */
const RE_PASSIVE_AGENT = new RegExp(
  `${NOT_LETTER_BEFORE}przez${SP4}[^ \\t,;.]+(?:${SP4}[${UP}][^ \\t,;.]*|${SP4}(?:policji|straży|patrol${L}))?`,
  'gi',
);
/**
 * Reguła regulaminu albo procedury o roli bez nazwiska („Uczeń pod wpływem alkoholu zostaje odebrany
 * przez rodziców”, „Klient w stanie nietrzeźwości nie zostanie obsłużony”, „Osoby uzależnione od
 * hazardu mogą skorzystać z terapii”): sam rzeczownik roli na początku członu i orzeczenie procedury
 * w czasie teraźniejszym, przyszłym albo z „może” po frazie mówią o każdym takim kliencie.
 * „Klient przyszedł wczoraj w stanie nietrzeźwości” opisuje zdarzenie i zostaje kotwicą.
 */
const RE_ROLE_HEAD = atStart(
  `[ \\t"„(–-]*(?:\\d{1,2}[.)]${SP0})?(?:${capAlt('uczeń|uczennica|uczniowie|klient|klientka|klienci|pacjent|pacjentka|pacjenci|osoba|osoby|mieszkaniec|mieszkanka|mieszkańcy|pracownik|pracownica|pracownicy|uczestnik|uczestniczka|uczestnicy|interesant|interesantka|interesanci|kierowca|kierowcy|zawodnik|zawodnicy|gość|goście|wychowanek|wychowankowie|podopieczny|podopieczni|pasażer|pasażerowie|kibic|kibice|kursant|kursanci')})${NLA}(?:${SP4}[${LO}]+){0,3}${SP0}$`,
);
const PROC_PART =
  '(?:zobowiązan|odsuwan|kierowan|wydalan|usuwan|odbieran|obsługiwan|wpuszczan|przyjmowan|wypraszan|odsyłan|zatrzymywan)';
const RE_PROCEDURE_AFTER = atStart(
  `${SP0}(?:,${SP0})?(?:nie${SP4})?(?:zostaje|zostają|zostanie|zostaną|może|mogą|podlega|podlegają|powinien|powinna|powinni|musi|muszą|(?:jest|są|będzie|będą)${SP4}${PROC_PART}${L}|ma${SP4}obowiązek|mają${SP4}obowiązek)${NLA}`,
);
function procedureRoleAt(text: string, starts: number[], from: number, to: number): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  const s0 = Math.max(starts[sentenceIndex(starts, from)], from - SPAN);
  const { head, tail } = clauseAt(sentence, from - s0, to - s0);
  return mtest(RE_ROLE_HEAD, head) && mtest(RE_PROCEDURE_AFTER, tail);
}
const procedureRole = (whole: string, offset: number, m: string, starts: number[]): boolean =>
  procedureRoleAt(whole, starts, offset, offset + m.length);
/** Remisja konkretnej osoby: pierwsza osoba, osoba z nazwy, rola, krewny albo słowo medyczne w zdaniu. */
const RE_FIRST_COPULA_BEFORE = nb(`(?:jestem|byłem|byłam|pozostaję)${SP8}$`, 'i');
function remissionPerson(whole: string, offset: number, m: string, starts: number[]): boolean {
  if (mtest(RE_FIRST_COPULA_BEFORE, lookBack(whole, offset, 20))) return true;
  const sentence = sentenceAt(whole, starts, offset, offset + m.length);
  const rest = sentence.replace(m, ' ');
  return (
    /\[[^\]\n]{1,40}\]/.test(rest) ||
    hasPerson(rest) ||
    patientNamed(rest).length > 0 ||
    hasMedVocab(rest)
  );
}
/** Pytanie formularza („Czy dziecko posiada orzeczenie? TAK / NIE”): treść druku, a nie fakt o osobie. */
const RE_QUESTION = /^[ \t"„(]*(?:\d{1,2}[.)][ \t]*)?czy(?![a-ząćęłńóśźż])[^?\n]*\?/i;

const STAY_VERB = `(?:[pP]rzebywa(?:m|sz|ją|ł|ła|ło|łem|łam|li|ły|jąc[${LO}]{0,3})?|[lL]eży|[lL]eżał[${LO}]{0,3}|[tT]rafiał[${LO}]{0,3}|[tT]rafia|[tT]rafił[${LO}]{0,3}|[tT]rafi|[pP]ozostaje|[pP]ozostawał[${LO}]{0,3}|[sS]kierowan[ya]|[zZ]głosił[${LO}]{0,3}${SP4}się|[pP]rzyjęt[${LO}]{1,3}|[uU]mieszczon[${LO}]{1,3}|[hH]ospitalizowan[${LO}]{1,3}|[oO]dwiezion[${LO}]{1,3}|[pP]rzewiezion[${LO}]{1,3})`;
// Placówka weterynaryjna („w klinice weterynaryjnej”, „w szpitalu weterynaryjnym”) to pobyt zwierzęcia.
const STAY_PLACE = `(?:szpital[ua]?|klini(?:ka|ki|kę|ce)(?:${WS}${SPECIALTY_GEN})?|hospicjum|sanatorium|uzdrowisku|izb(?:y|ie|ę)${WS}(?:wytrzeźwień|przyjęć)|oddzia(?:ł|łu|le)${WS}(?:${TREAT_ADJ}|${SPECIALTY_GEN})|OIOM(?:-ie|-u)?|detoks(?:ie|u)?|odwyk(?:u)?|turnus(?:ie|u)?${WS}rehabilitacyjn(?:ym|ego|y)|zakład(?:zie|u)?${WS}(?:opiekuńczo-|pielęgnacyjno-)?(?:lecznicz|opiekuńcz)(?:ym|ego|y)(?:${WS}dla${WS}osób${WS}uzależnionych(?:${WS}od${WS}${SUBST})?)?|ośrod(?:ek|ka|ku)${WS}(?:(?:leczenia|terapii)${WS}uzależnie(?:ń|nia)|(?:odwykow|detoksykacyjn|terapeutyczn|rehabilitacyjn)[${LO}]*))(?:${WS}(?:(?:psychiatryczn|neurologiczn|onkologiczn|uzdrowiskow|rehabilitacyjn|zakaźn|dziecięc|odwykow|domow|stacjonarn|dzienn|całodobow|zamknięt|specjalistyczn|kliniczn|wojewódzk|powiatow|miejsk|uniwersyteck|regionaln|rejonow|ogóln|wielospecjalistyczn)[${LO}]*|${ABBR_MED_ADJ}))?(?![${LETTER}]*${WS}weterynaryjn)`;

/** Leczenie i terapia z rodzajem („leczenia odwykowego”, „terapię integracji sensorycznej”, „psychoterapię”). */
const TREATMENT = `${cap('lecz')}(?:enie|enia|eniu|eniem)${WS}(?:${TREAT_ADJ}|${ADDICTION}|(?:w|we)${WS}${PLACE_MED})|${cap('terapi')}[aięą]${WS}(?:${TREAT_ADJ}|integracji${WS}sensorycznej|${ADDICTION}|ręki)|${cap('psychoterapi')}[aięą]`;

const RE_L4_PLACE = nb(
  `(?:lini|hal|sektor|stref|poziom|bram|budyn|sal|magazyn|regał|kabin|peron|tor|blok|modu|segment|warstw|wariant|model)${L}${SP8}L-?4`,
  'i',
);

/* ── Zdarzenia zdrowotne po angielsku (pisma dwujęzyczne) ── */

const EN_MONTH =
  'January|February|March|April|May|June|July|August|September|October|November|December';
const EN_DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?${SP}(?:${EN_MONTH})(?:${SP}\d{4})?|(?:${EN_MONTH})${SP}\d{1,2}(?:st|nd|rd|th)?(?:,?${SP}\d{4})?|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?)`;
const EN_PERIOD = `(?:${WS}(?:until|till|from|since|to)${WS}${EN_DATE}(?:${WS}(?:to|until|till)${WS}${EN_DATE})?)?`;
/** Rodzaj zabiegu przed „surgery” („knee replacement surgery”, „hip surgery”). */
const EN_SURG_MOD =
  '(?:knee|hip|heart|back|spine|spinal|cardiac|brain|eye|cataract|shoulder|bypass|hernia|replacement|cancer|major|emergency|planned|thyroid|kidney|liver|gallbladder|bowel|breast|lung|open-heart|keyhole|orthopaedic|orthopedic)';
const EN_PROC =
  '(?:surgery|operation|transplant|amputation|mastectomy|hysterectomy|chemotherapy|radiotherapy|dialysis|angioplasty|coronary[ \\t]+angiography|colonoscopy)';
const EN_STOP =
  '(?:in|on|at|and|or|last|this|next|when|by|after|since|from|which|that|but|for|with|to|of|the|a|an|was|is)';
const EN_WORD = `(?!${EN_STOP}(?![A-Za-z]))[a-z][a-z'-]+`;
/**
 * Rzeczownik po nazwie placówki („the hospital cafeteria”, „the hospital expansion project”): mowa o części
 * albo sprawie szpitala, a nie o przyjęciu na leczenie. Przyimek, spójnik, przysłówek na -ly i koniec zdania przepuszcza.
 */
const EN_NOT_NOUN_AFTER = `(?!${SP}(?!(?:in|on|at|for|with|after|by|and|or|where|when|last|yesterday|today|due|because|following|from|since|until|without|overnight|again|twice|once|under|as|of|the|a|an|this|that|which|who|he|she|but|then)(?![A-Za-z])|[a-z]+ly(?![A-Za-z]))[a-z])`;
/** Podmiot-człowiek przed „is disabled” („He was disabled”, „Mr Smith is disabled”, „my son is disabled”); „His access”, „My account” nie. */
const EN_HUMAN_SUBJ = String.raw`(?:(?<![A-Za-z])(?:he|she|I|He|She)|(?:Mr|Mrs|Ms|Miss|Dr)\.?${SP}[A-Z][a-z]+|(?<![A-Za-z])(?:son|daughter|wife|husband|mother|father|child|applicant|claimant|employee|patient|tenant|pupil|student|boy|girl|brother|sister|grandmother|grandfather))`;
const evEn = (src: string): HealthEvent => ({
  re: new RegExp(`(?<![A-Za-z])(?:${src})(?![A-Za-z])`, 'g'),
  en: true,
});
/** Rzeczownik po nazwie stanu w roli przydawki („dementia care home”, „incontinence pads” w sklepie): placówka i towar, a nie stan osoby. */
const EN_NOT_ATTR = `(?!${WS}(?:care|support|unit|ward|homes?|services?|pads?|products?|nurse|nurses|team|friendly|awareness|charity|training|clinic|specialist|research|strategy|village)(?![A-Za-z]))`;
const EN_EVENTS: HealthEvent[] = [
  // „is on sick leave until 30 November”, „has been on sick leave since 3 March”
  evEn(
    `(?<=(?:is|was|been|be|am|are|remains|remained|currently|still|went)${SP4})on${WS}sick${WS}leave${EN_PERIOD}|sick${WS}leave${WS}(?:from|until|since)${WS}${EN_DATE}(?:${WS}(?:to|until)${WS}${EN_DATE})?`,
  ),
  // „underwent knee surgery”, „had hip replacement surgery”, „after a kidney transplant”
  evEn(
    `(?<=(?:underwent|undergone|undergoes|undergo|had|has${SP4}had|recovering${SP4}from|after|following)${SP4})(?:(?:an?|the|his|her)${SP4})?(?:${EN_SURG_MOD}${WS}){1,3}${EN_PROC}|(?<=(?:underwent|undergone|undergoes|undergo|recovering${SP4}from)${SP4})(?:(?:an?|the|his|her)${SP4})?${EN_PROC}|(?<=(?:after|following|had|has${SP4}had)${SP4})(?:(?:an?|the|his|her)${SP4})?(?:transplant|amputation|mastectomy|hysterectomy|chemotherapy|radiotherapy|miscarriage|stroke(?!${SP}of(?![A-Za-z]))|heart${SP}attack)`,
  ),
  // „is receiving chemotherapy”, „is on dialysis”, „started psychotherapy”
  evEn(
    `(?<=(?:receiving|undergoing|started|completed|began|on|having|in|attends|attended|attending)${SP4})(?:chemotherapy|radiotherapy|dialysis|psychotherapy|psychiatric${SP}treatment|cancer${SP}treatment|addiction${SP}(?:treatment|therapy)|rehab(?:ilitation)?(?:${SP}for${SP}(?:alcohol|drug)${SP}(?:addiction|abuse))?)`,
  ),
  // „have been in full remission for four years”, „went into remission”
  evEn(
    `(?<=(?:is|was|am|are|been|be|remains|remained|currently|still|now)${SP4})in${WS}(?:(?:full|complete|partial|clinical)${WS})?remission|(?<=(?:went|gone|go|goes)${SP4})into${WS}(?:(?:full|complete|partial)${WS})?remission`,
  ),
  // „is 24 weeks pregnant”, „is pregnant with twins”
  evEn(
    String.raw`(?:\d{1,2}|[a-z]+(?:-[a-z]+)?)${WS}(?:weeks?|months?)${WS}pregnant|(?<=(?:is|was|am|been|became|got)${SP4})pregnant(?:${WS}with${WS}(?:twins|her${SP}(?:first|second|third)${SP}child))?`,
  ),
  // „was admitted to a psychiatric hospital”, „was hospitalised”
  evEn(
    `(?<=(?:was|been|is|were|got)${SP4})(?:admitted|hospitali[sz]ed|committed|taken)${WS}(?:to|in|into|at)${WS}(?:(?:an?|the)${WS})?(?:(?:psychiatric|mental${SP}health|general|district|regional|children's|rehabilitation|county|university|cardiology|oncology|neurology|maternity)${WS}){0,2}(?:hospital|clinic|ward|unit|rehab(?:ilitation)?(?:${SP}cent(?:er|re))?|hospice|intensive${SP}care)${EN_NOT_NOUN_AFTER}|(?<=(?:was|been|is)${SP4})hospitali[sz]ed`,
  ),
  // „holds a certificate of moderate disability”, „moderate degree of disability”, „is registered disabled”
  evEn(
    `(?:certificate|decision|statement|ruling)${WS}(?:of|on)${WS}(?:(?:a|the)${WS})?(?:(?:mild|moderate|severe|significant|light|considerable)${WS})?(?:degree${WS}of${WS})?disability|(?:mild|moderate|severe|significant|considerable)${WS}(?:degree${WS}of${WS})?disability|(?<=(?:holds|has|have|had|receives|received|receiving|gets|got|granted|awarded|claims|claimed|obtained|(?:is|was|been|lives|living)${SP4}on)${SP4}(?:(?:a|an|the|his|her|my)${SP4})?)disability${WS}(?:certificate|pension|status)|(?<=${EN_HUMAN_SUBJ}${SP4}(?:is|was|am|has${SP}been|had${SP}been)${SP4})(?:registered${WS})?disabled`,
  ),
  // „was diagnosed with depression”, „is treated for diabetes”, „is treated psychiatrically”
  evEn(
    `(?<=(?:was|been|is|being)${SP4})(?:diagnosed${WS}with|treated${WS}for)(?:${WS}${EN_WORD}){1,4}|(?<=(?:was|been|is|being)${SP4})treated${WS}psychiatrically`,
  ),
  // rozpoznanie po kotwicy: „underwent treatment for acute lymphoblastic leukaemia”, „suffers from asthma”;
  // ubytek funkcji i jego urządzenie: „a moderate hearing impairment”, „uses hearing aids”
  evEn(
    `(?<=(?:underwent|undergoing|received|receiving|completed|started)${SP4}treatment${SP4}for${SP4})${EN_WORD}(?:${WS}${EN_WORD}){0,3}|(?<=(?:suffers|suffered|suffering)${SP4}from${SP4})${EN_WORD}(?:${WS}${EN_WORD}){0,3}`,
  ),
  evEn(
    `(?:(?:mild|moderate|severe|profound|partial|significant)${WS})?(?:hearing|visual|sight|vision|speech|mobility|cognitive|intellectual)${WS}(?:impairment|loss|disability)|hearing${WS}aids?|cochlear${WS}implants?`,
  ),
  // uraz, stan i sprzęt osoby: „after the hip fracture”, „had pressure sores”, „has been in a wheelchair”,
  // „walks only with the walker”, „shower at the rehab centre”, „was very confused”; „wheelchair ramp”
  // i „The rehab centre is closed” zostają
  evEn(
    `(?:hip|wrist|leg|arm|ankle|femur|femoral${SP}neck|spine|spinal|pelvic|skull)${WS}fracture|(?:pressure|bed)${WS}(?:sores?|ulcers?)|(?<=(?:has|had|have|with|from|of|is|was|been|became|becoming|her|his|developed|developing|diagnosed)${SP4}(?:(?:severe|mild|early|advanced|moderate|vascular|urinary|faecal|fecal|double|progressive)${SP4})?)(?:(?:urinary${WS})?incontinen(?:t|ce)|dementia)${EN_NOT_ATTR}` +
      `|(?<=(?:is|was|been|be|am|sits|sitting|lives)${SP4})in${WS}a${WS}wheelchair|walks${WS}(?:only${WS})?with${WS}(?:(?:a|the|his|her)${WS})?(?:walker|cane|crutches|zimmer${SP}frame)` +
      `|(?:shower|exercises?|therapy|sessions?)${WS}at${WS}the${WS}rehab(?:ilitation)?${WS}cent(?:re|er)|(?<=(?:(?:is|was|been|stays|stayed|staying|lives|living)${SP4}at|(?:taken|sent|admitted|moved|transferred|referred|returned|went|goes|gone|back)${SP4}to)${SP4}the${SP4})rehab(?:ilitation)?${WS}cent(?:re|er)` +
      `|(?<=(?:is|was|been|gets|got|became|seems|seemed)${SP4})(?:very${WS})?confused(?:${WS}in${WS}the${WS}(?:evening|night|morning))?(?!${WS}(?:by|about|with|over|as|why|what|how|whether|that)(?![A-Za-z]))|(?:did|does)(?:${WS}not|n't)${WS}know${WS}where${WS}(?:he|she)${WS}(?:is|was)(?=${SP0}(?:[,.;:!?)]|$)|${WS}(?:or|and|anymore|any${SP}more|at${SP}night|at${SP}times)(?![A-Za-z]))`,
  ),
];
/** Osoba w zdaniu angielskim: tytuł z nazwiskiem, pierwsza osoba, zaimek, rola w liczbie pojedynczej. */
const RE_EN_NAMED =
  /(?<![A-Za-z])(?:(?:Mr|Mrs|Ms|Miss|Dr|Mx)\.?[ \t]+[A-Z]|(?:I(?=[ \t]+(?:am|was|have|had|underwent|went|will))|my|me)(?![A-Za-z]))/;
const RE_EN_PERSON =
  /(?<![A-Za-z])(?:he|she|his|her|him|(?:the|this|our|your|my)[ \t]+(?:applicant|claimant|employee|patient|pupil|student|child|tenant|defendant|plaintiff|mother|father|son|daughter|husband|wife|worker|candidate|appellant|respondent|participant|client|customer|teacher|minor|boy|girl))(?![A-Za-z])/i;
/** Zdanie ogólne po angielsku: przepis, polityka, każdy, grupa w liczbie mnogiej; „can't” i „at all” o osobie to nie reguła. */
const RE_EN_GENERAL =
  /(?<![A-Za-z])(?:may|must|shall|should|can(?!['’]t)|entitled|eligible|policy|policies|regulations?|Act|Code|section|rules?|procedure|any|(?<!at[ \t])all|every|each|whoever|anyone|employees|patients|people|workers|persons|individuals|pupils|students|staff|those|who)(?![A-Za-z])/;
function enAnchor(text: string, starts: number[], from: number, to: number): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  if (mtest(RE_EN_NAMED, sentence) || namePairAt(sentence) >= 0) return true;
  if (mtest(RE_EN_GENERAL, sentence)) return false;
  return mtest(RE_EN_PERSON, sentence);
}

/** Rodzaj niepełnosprawności po rzeczowniku („niepełnosprawność ruchowa”, „intelektualną”). */
const DIS_KIND = `(?:ruchow|intelektualn|sprzężon|wzrokow|słuchow|psychiczn|umysłow|fizyczn|neurologiczn)[${LO}]*`;
/** Dopełnienie zabiegu: nazwa zabiegu albo wyraz medyczny („koronarografii”, „kolana”, „usunięcia macicy”). */
const MED_OBJ = `(?:${PROC}|${MED_FIRST})`;
/** Wyraz dopełnienia po „z powodu”, „na” („z powodu przepukliny kręgosłupa”, „na depresję”). */
const EV_OBJ = `(?!${OBJ_STOP_EV}${NLA})[${LO}]{3,}`;
/** Łącznik w liczbie pojedynczej przed imiesłowem („jest leczona”, „był operowany”, „została hospitalizowana”). */
const COPULA = `(?:${'jest|był|była|jestem|byłem|byłam|jesteś|zostaje|został|została|zostałem|zostałam|pozostaje|będzie'.split('|').map(cap).join('|')})`;
/** Do dwóch okoliczników między łącznikiem a imiesłowem („jest od lat leczony”, „był w 2023 r. operowany”). */
const ADV_GAP = String.raw`(?:(?:(?:od|przez|w|we|od${SP}\d{4}|do)${SP4}[${LO}\d]{1,12}(?:${SP4}r\.)?|[${LO}]{3,14})${SP8}){0,2}`;
/** Łącznik z okolicznikami przed orzecznikiem („jest od lat”, „był w 2023 r.”). */
const BE_GAP = `${COPULA}${SP8}${ADV_GAP}`;
/** Krewny doklejony do frazy, z krewnym współrzędnym („niepełnosprawną matką lub ojcem”), i krewny przed „z niepełnosprawnością”. */
const RE_KIN_AFTER = atStart(
  `${WS}${KIN_SG}${NLA}(?:${SP0}(?:,|lub|albo|i|oraz)${SP0}${KIN_SG}${NLA})?`,
  'i',
);
const RE_KIN_BEFORE = nb(`${KIN_SG}${SP4}$`, 'i');
/** Wyraz tuż przed frazą („Matka niepełnosprawnego dziecka”, „rodzicom …”) nazywa kategorię, a nie osobę. */
const RE_WORD_BEFORE = new RegExp(
  `(?:[${LETTER}]+${SP}(?:lub|albo|i|oraz)${SP})?[${LETTER}]+${SP0}$`,
);
const RE_OWNER_BEFORE = nb(`je(?:j|go)${SP4}$`, 'i');
/**
 * Osoba poza doklejonym krewnym: strona sprawy, zaimek podmiotu, dorosły krewny, pierwsza osoba,
 * czynność urzędu w sprawie („ustalono”, „przyznano”), „Pan”, „Pani” (bez urzędu po nich).
 */
const RE_KIN_PERSON = nb(
  `(?:wnioskodaw[${LO}]*|podopieczn[${LO}]*|świadczeniobiorc[${LO}]*|on|ona|${KIN_ADULT})${NLA}`,
  'i',
);
/** Pierwsza osoba w tym samym członie („opiekuję się …”, „mam …”). */
const RE_KIN_FIRST = nb(`(?:mam|jestem|mogę|muszę|[${LO}]{3,}uję)${NLA}`, 'i');
/** Rozstrzygnięcie w sprawie uzasadnione frazą: przyczyna przed nią i czynność urzędu w tym samym członie („ze względu na … stypendium ustalono”). */
const RE_KIN_REASON = new RegExp(
  `(?:ze?${SP}względu${SP}na|z${SP}uwagi${SP}na|z${SP}powodu|w${SP}związku${SP}ze?)${SP}$`,
  'i',
);
const RE_KIN_DEED = nb(`[${LO}]{3,}(?<!świ)(?:ono|ano|ęto)${NLA}`, 'i');
const RE_KIN_PAN = nl(`(?:Pan|Pani|Pana|Panią|Panu|Panem)${NLA}(?!${SP}${OFFICE}${NLA})`);
/** Pytanie zależne i pole wyboru („wpisz, czy dziecko jest niepełnosprawne (tak/nie)”), tytuł w cudzysłowie. */
const RE_KIN_ASK = new RegExp(
  `(?:${NOT_LETTER_BEFORE}czy${SP}[^.;:!?\\n]{0,40}|„[^”"\\n]{0,80})$`,
  'i',
);
const RE_YES_NO = /(?<![\p{L}])tak[ \t]*\/[ \t]*nie(?![\p{L}])/iu;
const RE_COPULA_END = new RegExp(`${BE_GAP}$`);
/** Orzecznik kończy człon („jest niepełnosprawny od urodzenia”, „, a…”); rzeczownik po nim to przydawka („jest niepełnosprawne dziecko”). */
const RE_PRED_END = atStart(
  `(?:${SP0}(?:[^${LETTER} \\t]|$)|${WS}(?:[${UP}]|${OBJ_STOP_EV}${NLA}|[${LO}]+(?:nie|wo)${NLA}))`,
);
/**
 * Niepełnosprawność przy krewnym albo po łączniku. Krewny doklejony do frazy („niepełnosprawnego
 * dziecka”, „syna z niepełnosprawnością”) nie jest kotwicą, bo tak samo brzmi kryterium, przepis
 * i tytuł („wychowywanie niepełnosprawnego dziecka – 10 punktów”); potrzebna jest osoba w zdaniu
 * poza nim: dzierżawca tuż przed, osoba z nazwy, strona, „Pan”, „Pani”, dorosły krewny, zakryta już
 * dana o zdrowiu, a w tym samym członie pierwsza osoba albo czynność urzędu. Po łączniku przymiotnik z rzeczownikiem
 * („jest niepełnosprawny mieszkaniec”) to przydawka, a nie orzeczenie o osobie.
 */
function kinTopic(w: string, o: number, m: string, st: number[], mask: string): boolean {
  if (kinReject(w, o, m, st)) return true;
  const to = o + m.length;
  const s = sentenceAt(w, st, o, to);
  const before = lookBack(w, o, 90);
  if (mtest(RE_KIN_ASK, before) || mtest(RE_YES_NO, s)) return true;
  // definicja z warunkiem po frazie („Dziecko jest niepełnosprawne, jeśli posiada orzeczenie”)
  if (mtest(RE_IF, s) && namedAt(w, o, s).length === 0 && !mtest(RE_KIN_PAN, s)) return true;
  const ka = /^niepełnosprawn/i.test(m) ? RE_KIN_AFTER.exec(w.slice(to, to + 40)) : null;
  const kb = !ka && /^z[ \t]/.test(m) ? RE_KIN_BEFORE.exec(before) : null;
  if (!ka && !kb)
    return mtest(RE_COPULA_END, lookBack(w, o, 60)) && !mtest(RE_PRED_END, w.slice(to, to + 30));
  let a = o;
  let b = to;
  if (ka) {
    a -= RE_WORD_BEFORE.exec(before)?.[0].length ?? 0;
    b += ka[0].length;
  } else if (kb) a -= kb[0].length;
  const own = w.slice(Math.max(0, (ka ? o : a) - 20), ka ? o : a);
  if (
    mtest(RE_OWNER_BEFORE, own) ||
    mtest(RE_MY_BEFORE, own) ||
    s.includes(mask) ||
    namedAt(w, o, s).length > 0
  )
    return false;
  const i = sentenceIndex(st, o);
  const rest = `${w.slice(Math.max(st[i], o - SPAN, 0), a)} ${w.slice(b, Math.min(i + 1 < st.length ? st[i + 1] : w.length, to + SPAN))}`;
  const left = lookBack(w, a, 80);
  const clause = `${left
    .slice(left.search(/[^,;:(–—]*$/))
    .split(/(?<![\p{L}])(?:że|iż)(?![\p{L}])/u)
    .pop()} ${w.slice(b, b + 80).split(/[,;:)–—]/)[0]}`;
  return !(
    mtest(RE_KIN_PERSON, rest) ||
    mtest(RE_KIN_PAN, rest) ||
    mtest(RE_KIN_FIRST, clause) ||
    (mtest(RE_KIN_REASON, w.slice(Math.max(0, a - 30), o)) && mtest(RE_KIN_DEED, clause))
  );
}
/** Okolicznik między czasownikiem pobytu a miejscem („przebywa obecnie w szpitalu”, „trafiał kilkukrotnie na oddział”). */
const STAY_ADV = String.raw`(?:(?:obecnie|ponownie|nadal|wciąż|kilkukrotnie|wielokrotnie|dwukrotnie|trzykrotnie|często|ostatnio|stale|czasowo|okresowo|aktualnie|już|jeszcze|wtedy|wówczas|przez${SP4}to|od${SP4}[${LO}\d]{2,12})${SP8})?`;

/** Przysłówek rodzaju leczenia („leczona psychiatrycznie”, „operowany laparoskopowo”); „przyrodniczo”, „ekologicznie” nie. */
const MED_ADV = `(?:(?:(?:neuro|onko|kardio|psycho|dermato|laryngo|gineko|uro|endokryno|diabeto|hemato|nefro|reumato|pulmono|gastroentero|farmako)logicz|(?:psychiatry|psychoterapeuty|ortopedy|okulisty|internisty|chirurgi)cz|ambulatoryj|szpital|stacjonar|operacyj|paliatyw)nie|(?:laparo|endo|artro)skopowo|odwykowo|zachowawczo|objawowo|przewlekle)${NLA}`;
const PART_AMBIG = `(?:lecz(?:ony|ona)|(?:operowan|zoperowan|diagnozowan|rehabilitowan|napromieniowan)[ya])`;
/** Rytm zabiegów („jest rehabilitowana pięć razy w tygodniu”, „2 razy dziennie”). */
const FREQ = `(?:\\d{1,2}|[${LO}]{3,})${WS}razy${WS}(?:w${WS}tygodniu|w${WS}miesiącu|dziennie)`;
/** Dopowiedzenie imiesłowu: miejsce leczenia, specjalista, rytm albo przyczyna („z powodu…”, „na…”, „w kierunku…”). */
const PART_COMPL = `(?:${WS}${FREQ}|${WS}(?:w|we|na)${WS}(?:${STAY_PLACE}|${PLACE_MED})|${WS}u${WS}(?:${SPEC_RE})|${WS}(?:z${WS}powodu|na|w${WS}kierunku)(?:${WS}${EV_OBJ}){1,3})`;
const RE_PART_PLACE = nb(
  `(?:${MED_ADV}|${FREQ}|u${WS}(?:${SPEC_RE})|(?:w|we|na)${WS}(?:${STAY_PLACE}|${PLACE_MED}))`,
  'i',
);
const RE_PART_CAUSE = /(?:z[ \t]+powodu|(?<![a-ząćęłńóśźż])na|w[ \t]+kierunku)[ \t\r\n]+(.*)$/is;
const RE_MED_WORD = nb(`${MED_WORD}`, 'i');
/** Czy dopowiedzenie imiesłowu jest medyczne: przysłówek leczenia, placówka, specjalista albo wyraz medyczny. */
function partMedical(m: string): boolean {
  if (mtest(RE_PART_PLACE, m)) return true;
  const cause = RE_PART_CAUSE.exec(m);
  return !!cause && (hasMedVocab(cause[1]) || mtest(RE_MED_WORD, cause[1]));
}
const RE_AGENT = /^[ \t]+przez[ \t]+([^ \t,.;:!?]+(?:[ \t]+[^ \t,.;:!?]+)?)/i;
const RE_MED_AGENT = atStart(
  `(?:lekar|lekark|specjalist|psychiatr|onkolog|kardiolog|neurolog|chirurg|ortoped|ginekolog|okulist|laryngolog|urolog|dermatolog|psycholog|terapeut|psychoterapeut|fizjoterapeut|ratowni|zesp|personel|dr|prof|lek|doktor|profesor|ordynator|rezydent|anestezjolog|internist|pediatr|${SPEC_RE})`,
  'i',
);
function agentNotMedical(after: string): boolean {
  const a = RE_AGENT.exec(after);
  return !!a && !mtest(RE_MED_AGENT, a[1]) && !hasMedVocab(a[1]);
}
const RE_COPULA_TAIL = new RegExp(`${BE_GAP}$`);
const RE_STAY_TAIL = new RegExp(`${STAY_VERB}${SP8}${STAY_ADV}$`);

/**
 * Bezosobowe „leczy się” („Na tym oddziale leczy się seniorów”, „w poradni leczy się dorosłych”):
 * dopełnienie po „się” albo samo miejsce zamiast podmiotu. Forma zwrotna osoby („Syn leczy się
 * psychiatrycznie”, „Od roku leczy się w poradni”) dopełnienia nie ma.
 */
const RE_CURE_OBJECT = atStart(
  `(?:${SP}(?:głównie|przede${SP}wszystkim|najczęściej|zwykle|przeważnie|wyłącznie|zwłaszcza|także|również|też|m\\.[ \\t]?in\\.)){0,2}${SP}(?!(?:od|w|we|u|z|ze|na|do|po|przez|i|oraz|a|ale|bo|już|nadal|wciąż|regularnie|systematycznie|stale|tam|tu|sam|sama|sami|nie|się|dalej|długo|krótko|prywatnie|odpłatnie|bezpłatnie|wiele|kilka|kilkanaście|tylko|jedynie|obecnie|aktualnie|ponownie|ciągle|przewlekle|ambulatoryjnie)${NLA})[${LO}]{3,}(?:ów|ych|ich|i|y|e|ę|a)${NLA}`,
  'i',
);
const RE_CURE_PLACE = nb(
  `(?:na|w|we)${SP}(?:(?:tym|tej|naszym|naszej|danym|danej|każdym|każdej|takim|takiej)${SP})?(?:oddzia|poradni|szpital|klini|ośrod|placówc|przychodni|gabine|Polsce|kraju|zakładzie|centrum|sanatori|hospicj|izbie|Europie|świecie)`,
  'i',
);
function impersonalCure(whole: string, offset: number, m: string, starts: number[]): boolean {
  if (mtest(RE_CURE_OBJECT, ahead(whole, offset + m.length, 80))) return true;
  const kind = eventSubject(whole, starts, offset, offset + m.length);
  if (kind !== 'none' && kind !== 'verb') return false;
  const sentence = sentenceAt(whole, starts, offset, offset + m.length);
  const s0 = Math.max(starts[sentenceIndex(starts, offset)], offset - SPAN);
  const [ca] = boundsAt(sentence, offset - s0, offset - s0 + m.length, RE_CLAUSE_BREAK);
  return mtest(RE_CURE_PLACE, sentence.slice(ca, offset - s0));
}

/**
 * Pobyt bez leczenia: cel pozamedyczny po miejscu („zgłosił się do szpitala z reklamacją”, „w sprawie
 * praktyk”, „na rozmowę kwalifikacyjną”, „na staż”, „do naprawy agregatu”), godziny pracy („od 8:00
 * do 16:00”), imiesłów czynności („naprawiając windy”), podmiot-rzecz („Teczka Pana Nowaka leży
 * w szpitalu”) albo osoba z zawodem we wtrąceniu bez dopowiedzenia medycznego („Pan Nowak, konserwator,
 * przebywał w szpitalu”). Cel medyczny („z bólem brzucha”, „na obserwację”, „z powodu zapalenia płuc”,
 * „na sygnale”) i dopowiedzenie czasu („na kilka dni”) pobytu nie wykluczają.
 */
const MED_PURPOSE = `(?:leczeni|obserwacj|chemi|reanim|cesarsk|cięci|hospitaliz|psychiatr|neurolog|kardiolog|porodów|badani|badań|zabieg|operacj|oddzia|SOR|izb|konsultacj|rehabilitacj|dializ|detoks|odwyk|chemioterapi|radioterapi|poród|porod|intensywn|terapi|prześwietl|tomografi|rezonans|biopsj|przeszczep|transfuzj|przetoczeni|szyci|zszyci|opatrun|pobrani|kontrol|wizyt|ostr|pogotowi|ratunk|sygnal|skut|wniosek|wniosk|skierowani|polecen|zalecen|własn|żądani|prośb|odwołani|czas|chwil|moment|dzień|dni|dnia|dob|noc|tydzień|tygod|miesi|rok|lat|okres|początk|końc|koniec|przełom|weekend|święt|kilk|kolejn|następn|wieczor|ran|poniedział|wtor|środ|czwart|piąt|sobot|niedziel|domu|szpital|klinik|hospicj|sanatori|ośrod|zakład|placówk|inn|izolac|kwarantann|wypis|stał|krótk|dług)`;
const RE_MED_PURPOSE = atStart(`${MED_PURPOSE}`, 'i');
const RE_PURPOSE_PREP = atStart(
  `${SP0}(?:[${LO}]{3,}(?:ym|im|ego|ej)${SP4})?(w${SP}sprawie|z|ze|na|do)${SP4}([${LO}]{3,})`,
  'i',
);
const RE_MED_INSTR =
  /^(?:ból(?:em|ami)|uraz(?:em|ami)|podejrzeniem|objawami|gorączką|ran(?:ą|ami)|obrażeniami|rozpoznaniem|diagnozą|złamaniem|zawałem|udarem|krwotokiem|duszności(?:ą|ami)|zapaleniem|skierowaniem|zatruciem|oparzeni(?:em|ami)|krwawieniem|wymiotami|omdleniem|drgawkami|infekcją|zakażeniem|wysoką|(?:siln|ostr)(?:ym|ymi|ą)|ciężk(?:im|imi|ą)|nagł(?:ym|ą)|dzieckiem|synem|córką|matką|ojcem|żoną|mężem|wnu(?:kiem|czką)|bratem|siostrą|karetką|pogotowiem|helikopterem|śmigłowcem|zespołem|krwią|temperaturą|ciśnieniem|niewydolnością|zaostrzeniem|nawrotem|nowotworem|guzem|ciążą)$/i;
const RE_WORK_TIME =
  /od[ \t]+\d{1,2}[:.]\d{2}[ \t]+do[ \t]+\d{1,2}[:.]\d{2}|w[ \t]+godzinach|(?<![a-ząćęłńóśźż])codziennie|na[ \t]+zmian/i;
const RE_GERUND = nb(`[${LO}]{3,}ąc${NLA}`, 'i');
const RE_MED_AFTER =
  /z[ \t]+powodu|po[ \t]+(?:zawale|udarze|wypadku|operacji|zabiegu|urazie|upadku|porodzie|próbie|pobiciu|przedawkowaniu)|w[ \t]+(?:stanie|ciężkim)|z[ \t]+(?:urazem|obrażeniami|podejrzeniem|bólem|gorączką|zawałem|udarem|złamaniem)/i;
const RE_INSPECTION_AFTER =
  /^[ \t]+(?:przeciwpożar|sanitarn|techniczn|budowlan|skarbow|podatkow|finansow|NIK|PIP|sanepid|planow|doraźn|problemow|zewnętrzn|wewnętrzn|instalacj|urządze|dokumentacj|BHP|ppoż)/i;
function nonMedicalStay(after: string): boolean {
  const seg = /^[^.;!?\n]{0,90}/.exec(after)?.[0] ?? '';
  if (mtest(RE_STAY_PURPOSE, seg) || mtest(RE_WORK_TIME, seg)) return true;
  const first = seg.split(/[,;(]/)[0];
  // Cel tuż po miejscu rozstrzyga pierwszy: „na stanowisko sekretarki medycznej” to praca, choć dalej stoi wyraz medyczny.
  const m = RE_PURPOSE_PREP.exec(first);
  if (m) {
    const prep = m[1].toLowerCase();
    const word = m[2];
    if (prep.startsWith('w')) return true;
    const inspection =
      /^kontrol/i.test(word) && mtest(RE_INSPECTION_AFTER, first.slice(m.index + m[0].length));
    const medWord =
      !inspection && (mtest(RE_MED_PURPOSE, word) || hasMedVocab(word) || mtest(RE_MED_WORD, word));
    if (prep === 'z' || prep === 'ze') {
      if (
        /(?:ą|em|ami|mi)$/.test(word) &&
        !mtest(RE_MED_INSTR, word) &&
        !medWord &&
        !hasMedVocab(first.slice(m.index))
      )
        return true;
    } else if (!medWord) return true;
  }
  if (mtest(RE_MED_AFTER, first) || hasMedVocab(first) || mtest(RE_MED_WORD, first)) return false;
  const g = RE_GERUND.exec(seg);
  return !!g && !hasMedVocab(seg.slice(g.index, g.index + 50));
}
const STAY_TRADE = `(?:lekar|lekark|logoped|${TRADE_CARE}|${TRADE_MED}|${TRADE_COMMON}|stażyst|malarz|stolarz|murarz|dekarz|ślusarz|spawacz|portier|recepcjonist|sekretark|księgow|kucharz|kucharka|praczk|magazynier|zaopatrzeniow|audytor|kontroler|inspektor${SP}sanepid)${L}`;
/** Wyraz funkcji albo zawodu na początku nazwy („Sołtys Zalesia”, „Kierowca Autobusu”, „Lekarz
 *  Weterynarii”). Wspólny ze strażnikiem kolumny osób w tabeli (passes/structured.ts). */
export const RE_FUNCTION_WORD_START = atStart(`(?:${FUNCTION_WORD}|${STAY_TRADE})${NLA}`, 'i');
const RE_FUNCTION_IN_HEAD = new RegExp(
  `,${SP0}(?:[${LO}]+${SP})?${STAY_TRADE}${NLA}[^,\\n]{0,40},`,
  'i',
);
function stayNotTreatment(whole: string, offset: number, m: string, starts: number[]): boolean {
  if (staffBefore(whole, offset, m, starts)) return true;
  const after = ahead(whole, offset + m.length, 120);
  if (nonMedicalStay(after)) return true;
  const verbForm = !/^(?:pobyt|pobyci|Pobyt|Pobyci)/.test(m);
  if (verbForm && eventSubject(whole, starts, offset, offset + m.length, RE_STAY_TAIL) === 'other')
    return true;
  const seg = /^[^.;!?\n]{0,90}/.exec(after)?.[0] ?? '';
  return (
    mtest(RE_FUNCTION_IN_HEAD, sentenceHead(whole, starts, offset)) &&
    !(mtest(RE_MED_AFTER, seg) || hasMedVocab(seg))
  );
}

/*
 * Stan funkcjonalny z choroby albo niepełnosprawności (wywiad środowiskowy, karta DPS, wniosek
 * o świadczenie): sprzęt do poruszania się, leżenie, niesamodzielność, karmienie przez sondę, stomia,
 * zmysły, skala Barthel. Sprzęt liczy się tylko jako wózek inwalidzki, kule, laska, balkonik i chodzik
 * bez innego przymiotnika po nich („wózku widłowym”, „laską trekkingową”, „kulami do kręgli” zostają).
 * Opieka i pomoc bez czynności samoobsługi („wymaga stałej opieki”) wymagają sygnału zdrowia w tym
 * albo poprzednim zdaniu, bo stałej opieki wymaga też małe dziecko, zabytek i ogród.
 */
const FN_OTHER = `(?:drugiej${WS}osoby|osób${WS}trzecich|innej${WS}osoby|innych${WS}osób|opiekun(?:a|ki|ów)|asystent(?:a|ki))`;
/** Po sprzęcie nie stoi inny przymiotnik, marka ani przeznaczenie („wózku golfowym”, „marki X”, „do kręgli”). */
const FN_BARE = `(?!${WS}(?:[${LO}]{3,}(?:ym|im|ą|ymi|imi|ego|ej)|marki|typu|do|dla)${NLA})`;
const FN_KIND = `(?:${WS}(?:inwalidzk|łokciow|ortopedyczn|elektryczn)[${LO}]{1,4})?`;
const FN_AID = `(?:na${WS}wózku|(?:z|przy|za)${WS}pomoc[ąy]${WS}(?:(?:dwóch|jednej)${WS})?(?:kul(?:i)?|laski|balkonika|chodzika|wózka)|(?:z|przy)${WS}(?:balkonik|chodzik)[${LO}]{0,3}|z${WS}(?:laską|kul(?:ą|ami)))${FN_KIND}${FN_KIND}${FN_BARE}|o${WS}(?:(?:dwóch|jednej)${WS})?(?:kul(?:ach|i)|lasce)${FN_KIND}`;
/** Do trzech wyrazów między czasownikiem a sprzętem („po domu”, „z trudem,”, „wyłącznie”). Odstęp
 *  po „trudem” bez przecinka bierze tylko tyle, żeby następny wyraz przerwy miał przed sobą swój
 *  odstęp WS; resztę bierze SP0 na końcu (dwa SP0 obok siebie cofały się kwadratowo). */
const FN_GAP = `(?:${WS}(?:z${WS}trudem(?:${SP0},|[ \\t]*(?=[ \\t]{1,4}[^ \\t\\r\\n]|[ \\t]{0,4}\\r?\\n))?|(?!(?:na|za|i|a|oraz|ale)${NLA})[${LO}]{2,14})){0,3}${SP0},?${WS}`;
const FN_MOVE = `(?:${cap('porusz')}|${cap('przemieszcz')})(?:a|ał[ao]?)${WS}się|(?:${cap('chodzi')}|${cap('jeździ')})(?:ł[ao]?)?`;
const FN_NEED = `(?:${cap('wymaga')}(?:ł[ao]?)?|${cap('potrzebuj')}e|${cap('potrzebował')}[ao]?)`;
const FN_DEG = `(?:całkowicie|częściowo|trwale|obłożnie)`;
/** Położenie i dziedzina po „leżąca”, „niesamodzielny” („w obrębie”, „na plaży”, „finansowo”, „w obsłudze programu”); zakres samoobsługi bierze FN_SCOPE. */
const FN_POS = `(?![.…]{0,3}${WS}(?:(?:w|we|przy|nad|pod|obok|u|między|poza|na)${NLA}(?!${WS}stałe)|[${LO}]{3,}(?:owo|nie)${NLA}))`;
const FN_ACT = `(?:myciu|ubieraniu|karmieniu|toalecie|kąpieli|jedzeniu|wstawaniu|poruszaniu|higienie(?:${WS}osobistej)?|transferach|przesiadaniu(?:${WS}(?:się${WS})?z${WS}wózka)?)(?:${WS}się)?`;
const FN_SC = `(?:(?:(?:wszystkich|podstawowych)${WS})?czynnościach${WS}(?:samoobsługowych|(?:dnia|życia)${WS}codziennego)|samoobsłudze|zakresie${WS}samoobsługi)`;
/** Czynność samoobsługi bez dopełnienia („przy kąpieli dzieci”, „przy myciu okien” to pomoc w innej sprawie). */
const FN_IN = `${WS}(?:w|we|przy)${WS}(?:${FN_SC}|${FN_ACT}(?:(?:,|${WS}i)${WS}${FN_ACT})*(?!${WS}(?!(?:i|oraz|lub|a|się|w|we|z|ze|po|od|do|na|przy|u|bez|poza)${NLA})[${LO}]))`;
/** Samoobsługa jako zakres niesamodzielności („niesamodzielny w zakresie samoobsługi”). */
const FN_SCOPE = `(?:${WS}w${WS}(?:${FN_SC}|poruszaniu${WS}się))?`;
const FN_AND = `(?:${WS}(?:i|lub|oraz)${WS}(?:opieki|pomocy))?`;
const FN_CARE = `(?:stałej|całodobowej|ciągłej|długotrwałej)(?:${WS}(?:i|lub)${WS}długotrwałej)?${WS}(?:opieki|pomocy)${FN_AND}(?:${WS}${FN_OTHER})?`;
const FN_FEED = `${WS}(?:przez|za${WS}pomocą)${WS}(?:PEG|gastrostomi[${LO}]|sond[${LO}](?:${WS}nosowo-żołądkow[${LO}]+)?)`;
const FN_PKT = `(?:pkt|punkt(?:y|ów)?)`;
const FN_NOT = `${cap('nie')}${WS}(?:mówi|chodzi|siedzi|słyszy|widzi|porusza${WS}się)`;
const FN_SELF = `(?:się${WS})?(?:zaspokajać${WS}(?:swoich${WS})?podstawowych${WS}potrzeb(?:${WS}życiowych)?|(?:porusza|przemieszcza|ubiera|wstawa)ć|chodzić|funkcjonować|egzystować|ubrać|u?myć|jeść|wstać|siedzieć|kąpać)(?:${WS}się)?`;
/** Posiadacz albo pacjent przed sprzętem („ma założony”, „nosi”, „korzysta z”, „z”); wyraz przed sprzętem nie jest bezokolicznikiem („ma zamówić cewnik”). */
const FN_HAVE = `(?<=${NLB}(?:ma|mam|miał[ao]?|posiada|nosi|nosił[ao]?|stosuj[eę]|stosował[ao]?|stosowan[aey](?:${SP8}(?:jest|był[ao]?))?|używa|używał[ao]?|korzyst(?:a|ał[ao]?)${SP8}z|zaopatrzon[yaą]${SP8}w|(?:jest|był[ao]?)${SP8}na|ze?)${SP8}(?:(?![${LO}]*ć${NLA})[${LO}]{3,14}${SP8})?)`;
const FN_DEV = `(?:gastro|kolo|ileo|uro|tracheo)?stomi[aięą]|work(?:i|ów|ami)${WS}stomijn[${LO}]{1,3}|pieluchomajt[${LO}]{2,4}|cewnik(?:a|iem)?|tlenoterapi[${LO}]{1,2}(?:${WS}domow[${LO}]{1,3})?|gorset(?:u|em)?${WS}(?:ortopedyczn[${LO}]{1,3}|typu${WS}(?:Ch[eê]neau|Boston|Jewett|TLSO|Milwaukee|Rigo|Lyon|Charleston|Providence|Wilmington)(?:-[A-Za-z]+)?)|orte(?:za|zy|zę|zą|zie)(?:${WS}[${LO}]{3,}(?:ą|ego|ej|y|a))?|kołnierz(?:a|em)?${WS}ortopedyczn[${LO}]{1,3}|protez(?:a|y|ę|ą|ie)(?:${WS}(?:kończyny|nogi|ręki|biodra|kolana)(?:${WS}(?:dolnej|górnej|prawej|lewej))?)?`;
/** Sygnał zdrowia obok opieki i niesamodzielności: choroba, uraz, niepełnosprawność, leczenie; małą literą i w liczbie pojedynczej, bo „Polski Związek Niewidomych” i „osób niewidomych” nie mówią o tej osobie. */
const RE_FN_CUE = nb(
  `(?:[cC]hor(?:ob|y|a|ej|uj|ow|zy)|zdrow|niepełnospraw|schorz|udar|wylew|zawał|operac|amputac|złama|uraz|wypad|demencj|otępi|niedowład|paraliż|sparaliż|porażeni|rehabilit|medyczn|pielęgn|hospicj|(?:leżąc|niesamodzieln|niewidom|niesłysząc)(?:a|y|ą|ego|ej)${NLA})`,
);
/** Sygnał zdrowia w tym albo poprzednim zdaniu, poza samą frazą (także już zakryta dana o zdrowiu). */
function healthContext(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  const i = sentenceIndex(starts, from);
  const a = Math.max(starts[Math.max(0, i - 1)], from - 2 * SPAN);
  const b = Math.min(i + 1 < starts.length ? starts[i + 1] : text.length, to + SPAN);
  const s = `${text.slice(a, from)} ${text.slice(to, b)}`;
  return s.includes(mask) || mtest(RE_FN_CUE, s) || hasMedVocab(s);
}
/** Zdanie warunkowe, pytanie, zdanie względne o każdym („kandydat, który”, „osoby, która”) i reguła. */
const RE_FN_COND = nb(
  `(?:jeżeli|jeśli|gdy|gdyby|kiedy|o${SP}ile|czy|kto|aby|żeby)${NOT_LETTER_AFTER}`,
  'i',
);
const RE_FN_REL = new RegExp(`([${LETTER}]+)${SP0}(?:,${SP0})?któr${L}[^,;:(]*$`);
function fnGeneric(whole: string, offset: number, m: string, starts: number[]): boolean {
  const sentence = sentenceAt(whole, starts, offset, offset + m.length);
  if (/\?[ \t"”)]*$/.test(sentence)) return true;
  if (mtest(RE_PERSON_CS, sentence) || namePairAt(sentence) >= 0) return false;
  const head = sentenceHead(whole, starts, offset);
  const part = head.slice(head.search(/[,;:(][^,;:(]*$/) + 1);
  if (mtest(RE_FN_COND, part)) return true;
  const rel = RE_FN_REL.exec(head);
  if (!rel) return false;
  return !mtest(RE_PERSON, rel[1]) || isGenericRule(sentence) || mtest(RE_NORMATIVE, sentence);
}
/** Podmiotem jest rzecz albo instytucja („Zabytek”, „Ogród”, „Stowarzyszenie”), a nie człowiek. */
const RE_CAP_WORD = nl(`[${UP}][${LO}]+`, 'g');
function fnNotPerson(
  whole: string,
  offset: number,
  m: string,
  starts: number[],
  mask: string,
): boolean {
  const kind = eventSubject(whole, starts, offset, offset + m.length);
  const head = sentenceHead(whole, starts, offset);
  // zakryta dana o zdrowiu przed czasownikiem („a [po udarze] wymaga”) nie jest rzeczą
  if (kind === 'other') return !head.includes(mask);
  if (kind !== 'name') return false;
  return !(head.match(RE_CAP_WORD) ?? []).some(
    (w) => isGivenName(w) || isConfirmedSurname(w) || looksLikeSurname(w),
  );
}
/** Kategoria skali oceny („| 2 | porusza się przy balkoniku | 1 |”, „osoba leżąca – 0 pkt”): opis skali, a nie osoba. */
const RE_FN_SCORE = atStart(`${SP0}(?:[-–:(]${SP0})?\\d{1,3}${SP0}${FN_PKT}`, 'i');
function fnScale(whole: string, offset: number, m: string): boolean {
  if (mtest(RE_FN_SCORE, ahead(whole, offset + m.length, 16))) return true;
  const lines = lookBack(whole, offset, 2000).split('\n');
  if (!/^[ \t]*\|/.test(lines[lines.length - 1])) return false;
  let k = lines.length - 1;
  while (k > 0 && /^[ \t]*\|/.test(lines[k - 1])) k--;
  return /pkt|punkt|kategori/i.test(lines.slice(Math.max(0, k - 1), k + 1).join(' '));
}
const fnSelf = (w: string, o: number, m: string, s: number[], mask: string): boolean =>
  fnGeneric(w, o, m, s) || fnNotPerson(w, o, m, s, mask) || fnScale(w, o, m);
/** Zakres pomocy po opiece („przy obsłudze klienta”, „nad dziećmi”, „w nauce”): pomoc w innej sprawie niż zdrowie. */
const RE_FN_DOMAIN = atStart(`${WS}(?:przy|nad|w|we)${WS}(?!(?:domu|nocy|miejscu)${NLA})`);
const RE_FN_MOVE_START = /^(?:porusz|przemieszcz|chodz|jeźdz)/i;
const RE_FN_END = /^[ \t]*(?:[.;!\n]|$)/;
/** Opieka bez czynności samoobsługi tylko z sygnałem zdrowia; pomoc drugiej osoby w poruszaniu się także na końcu zdania. */
function fnCued(w: string, o: number, m: string, s: number[], mask: string): boolean {
  const after = ahead(w, o + m.length, 30);
  if (fnSelf(w, o, m, s, mask) || mtest(RE_FN_DOMAIN, after)) return true;
  return (
    !healthContext(w, s, o, o + m.length, mask) &&
    !(mtest(RE_FN_MOVE_START, m) && mtest(RE_FN_END, after))
  );
}
/** Przestrzeń domowa po czynności („po mieszkaniu”, „z łóżka”, „do toalety”) i brak pomocy („bez pomocy osób trzecich”): opis samoobsługi. */
const FN_HOME = `(?:po|w|we|z|ze|do|na|poza)${WS}(?:dom(?:u|em)?|mieszkani(?:u|a|em)|łóżk(?:a|u|iem)|wann(?:y|ie|ę)|toalet(?:y|ę|cie)|łazienk(?:i|ę|ce)|pokoju|schod(?:ach|ów|y))${NLA}|bez${WS}(?:pomocy|asysty|asekuracji|wsparcia|opieki)${NLA}`;
/**
 * Koniec członu po frazie („nie mówi i nie chodzi.”) albo przestrzeń domowa; każde inne
 * dopełnienie, cel, czas i miejsce („w grupie rówieśniczej”, „rano bez budzika”, „po Warszawie”, „na
 * zebrania”) wymaga sygnału zdrowia obok, a ten bierze też „po udarze”.
 */
const RE_FN_TAIL = atStart(
  `${SP0}(?:[.,;:!?)\\n]|$|(?:od|samodzielnie|wcale|zupełnie|już)${NLA}|${FN_HOME})`,
);
/** Wiek niemowlęcia w zdaniu („bo ma dopiero 10 miesięcy”): norma rozwojowa, a nie stan zdrowia. */
const RE_FN_INFANT = nb(
  `(?:\\d{1,2}|kilk[${LO}]{1,4})${WS}(?:miesi[${LO}]{1,4}|mies\\.)|niemowl|noworod`,
  'i',
);
/** Fraza przy końcu członu; inaczej, a także przy wieku niemowlęcia, tylko z sygnałem zdrowia. */
function fnTail(w: string, o: number, m: string, s: number[], mask: string): boolean {
  if (fnSelf(w, o, m, s, mask)) return true;
  const open =
    !mtest(RE_FN_TAIL, ahead(w, o + m.length, 24)) ||
    mtest(RE_FN_INFANT, sentenceAt(w, s, o, o + m.length));
  return open && !healthContext(w, s, o, o + m.length, mask);
}
/** Czynność samoobsługi na końcu frazy pomocy („wymaga pomocy w poruszaniu się”): dalsze dopełnienie jak przy końcu członu. */
const RE_FN_ACT_END = new RegExp(`(?:${FN_ACT})$`);
const fnHelp = (w: string, o: number, m: string, s: number[], mask: string): boolean =>
  fnSelf(w, o, m, s, mask) || (mtest(RE_FN_ACT_END, m) && fnTail(w, o, m, s, mask));
/** Celownik liczby mnogiej przed „niewidomym” („pomaga osobom niewidomym”): grupa, a nie osoba. */
const fnDesc = (w: string, o: number, m: string, s: number[]): boolean =>
  fnGeneric(w, o, m, s) ||
  fnScale(w, o, m) ||
  (/ym$/.test(m) && /om[ \t]+$/.test(lookBack(w, o, 16)));

/**
 * Zdanie względne po ogólnej roli („nie dopuszcza do pracy pracownika, który jest pod wpływem alkoholu”,
 * „Pracownik, który stawił się do pracy pod wpływem alkoholu, zostaje odsunięty”): norma regulaminu
 * o każdym, kto tak postąpi. Rola z nazwiskiem albo inicjałem przed „który” to konkretna osoba.
 */
const RE_RULE_RELATIVE = nb(
  `(?:(?:pracownik|pracownic|osob|kierowc|kierując|uczestnik|uczestniczk|ucz(?:eń|nia|ennic)|pacjent|zawodnik|student|pasażer|klient|najemc|lokator|zatrudnion|każd)${L}|(?:ten|ta|tego|tej|ci|tych)${NLA})${SP0},${SP0}któr(?:y|a|ego|ej|zy)(?:${SP}[${LO}]{1,15}){0,6}${SP}$`,
  'i',
);
const ruleRelative = (w: string, o: number): boolean => mtest(RE_RULE_RELATIVE, lookBack(w, o, 90));
/** Kwalifikacja czynu przed stanem po alkoholu („prowadzenie pojazdu w stanie nietrzeźwości”, „kierowanie pojazdem mechanicznym w stanie nietrzeźwości”, „jazdę pod wpływem”). */
const RE_DRIVE_BEFORE = nb(
  `(?:jazd|kierowani|prowadzeni|prowadząc|kierując|prowadził|kierował)${L}(?:${SP}[${LO}]{2,}){0,3}${SP}$`,
  'i',
);
/** Leczenie bez rodzaju niemedycznego po nazwie („rehabilitacji finansowej”, „terapii zajęciowej” zostaje). */
const REHAB_NOT = `(?!${WS}(?:zawodow|społeczn|prawn|finansow|kredytow|zadłużeni|długu|firmy|spółki|przedsiębiorstw|pedagogiczn|małżeńsk|rodzinn|zajęciow)${L})`;
/** Lekarz albo orzeczenie przed zaleceniem („Lekarz prowadzący, dr n. med. …, zalecił”). */
const RE_ADVICE_CLINICIAN = nb(
  `(?:(?:lekar|lekark|orzecznik|specjalist|neurolog|ortoped|neurochirurg|psychiatr|kardiolog|reumatolog|fizjoterapeut|ordynator|orzeczeni|zaświadczeni)${L}|dr${NLA}|zalecenia${SP}lekarskie)`,
  'i',
);
/**
 * Samo „pije codziennie”, „pije regularnie” bez nazwy alkoholu: napój nazwany dalej w tym samym zdaniu
 * („pije codziennie w pracy kawę”, „pije regularnie, ale tylko wodę”) albo przyimek z dopełnieniem tuż po
 * przysłówku to picie czegoś innego; „pije codziennie od ok. 3 lat” i „pije codziennie i matka zostaje sama” zostają.
 */
const RE_DRINK_ALCOHOL = /(?:alkohol|piwo|wódkę|wino|denaturat|nałogowo|za[ \t]+dużo|weekendy)/i;
const RE_DRINK_PREP_AFTER = atStart(`${WS}(?:w|we|z|ze|po|przy|do|u)${NLA}`, 'i');
const RE_DRINK_OTHER = nb(
  `(?:wod|kaw|herbat|sok|mlek|mleczk|napoj|napój|kompot|lemoniad|kefir|maślank|jogurt|koktajl|izotonik|płyn|naparu?|zioł|colę|col[iy]|energetyk|syrop)${L}`,
  'i',
);
const drinkNotAlcohol = (w: string, o: number, m: string): boolean => {
  if (RE_DRINK_ALCOHOL.test(m) || !/^[pP]i/.test(m)) return false;
  const rest = /^[^.;!?\n]{0,80}/.exec(w.slice(o + m.length))![0];
  return mtest(RE_DRINK_PREP_AFTER, rest) || mtest(RE_DRINK_OTHER, rest);
};
const clinicianBefore = (w: string, o: number, st: number[]): boolean =>
  mtest(RE_ADVICE_CLINICIAN, sentenceHead(w, st, o)) ||
  mtest(RE_ADVICE_CLINICIAN, lookBack(w, o, 60));
/** Zalecenie dla grupy albo jednostki („w całym dziale”, „wszystkim pracownikom”, „dla zespołu”). */
const RE_ADVICE_GROUP = nb(
  `(?:cał(?:ym|ej|ego|ą)${SP}(?:dzia|zesp|zakład|firm|wydzia|oddzia|zmian|brygad)|wszystki(?:ch|m)|pracownik(?:ów|om)|dział(?:u|ach|ów)|zespoł(?:u|ów|ach)|zespół|zmian(?:ach|ie)${SP}nocn)${L}`,
  'i',
);
/** Adresat zalecenia lekarza: zaimek, rola albo osoba z nazwy („mi”, „pacjentce”, „Panu Nowakowi”). */
const ADVICE_ADDRESSEE = `mi|mu|jej|pacjentowi|pacjentce|pracownikowi|pracownicy|(?:Panu|Pani)${SP4}(?:\\[[^\\]\\n]{1,30}\\]|[${UP}][${LO}]+(?:${SP4}[${UP}][${LO}]+)?)`;
const RE_ADVICE_ADDRESSEE_BEFORE = new RegExp(
  `${NOT_LETTER_BEFORE}(?:${ADVICE_ADDRESSEE})${SP8}(?:(?:stale|bezwzględnie)${SP8})?$`,
);
/**
 * Zalecenie bez pacjenta: lekarz weterynarii, organ sanitarny i lekarz z urzędu („Powiatowy Lekarz
 * Weterynarii”, „Lekarz powiatowy”, „Główny Inspektor Sanitarny”, „sanepid”), komunikat dla mieszkańców
 * albo zwierzę w zaleceniu („kontaktu psa”, „przemieszczania drobiu”). Adresat zalecenia przeważa.
 */
const RE_ADVICE_VET = nb(`weterynar${L}`, 'i');
const RE_ADVICE_OFFICIAL = nb(
  `(?:sanepid${L}|sanitarn${L}|weterynar${L}|(?:lekarz${L}|inspektor${L})${SP4}(?:powiatow|wojewódzk|krajow|główn)${L}|(?:powiatow|wojewódzk|krajow|główn)${L}${SP4}(?:lekarz|inspektor)${L})${NLA}`,
  'i',
);
/** Komunikat publiczny w zdaniu zalecenia („…, co przypomina sanepid w komunikacie dla mieszkańców”). */
const RE_ADVICE_AUDIENCE = nb(
  `(?:sanepid${L}|sanitarn${L}|komunikat${L}|mieszkańc${L}|ludnoś${L})${NLA}`,
  'i',
);
const RE_ADVICE_CLINICIAN_G = new RegExp(RE_ADVICE_CLINICIAN.source, 'gi');
/**
 * Podmiot zalecenia: ostatnia wzmianka o lekarzu przed czasownikiem z sąsiednimi wyrazami, bez
 * wcześniejszego członu („Pan Bury, technik weterynarii, przedstawił zaświadczenie: lekarz zalecił mu…”,
 * „lekarz weterynarii zalecił obserwację psa, a lekarz zalecił…”): weterynaria i urząd liczą się tylko tu.
 */
function adviceSubject(w: string, o: number, st: number[]): string {
  const head = sentenceHead(w, st, o);
  let at = -1;
  let end = -1;
  for (const c of head.matchAll(RE_ADVICE_CLINICIAN_G)) {
    at = c.index;
    end = c.index + c[0].length;
  }
  if (at < 0) return lookBack(w, o, 60);
  const pre = head.slice(Math.max(0, at - 30), at);
  return `${pre.slice(Math.max(pre.lastIndexOf(','), pre.lastIndexOf(';')) + 1)}${head.slice(at, Math.min(head.length, end + 30))}`;
}
/** Osoba jako wykonawca w samym zaleceniu („unikanie wysiłku przez dziecko”, „przez syna”, „przez Pana Nowaka”). */
const RE_ADVICE_BY_PERSON = nb(
  `przez${SP4}(?:(?:moje|mojego|moją|jej|jego|naszego|naszą|nasze)${SP4})?(?:dziecko|dzieci|syna|synów|córkę|córki|pacjenta|pacjentkę|chorego|chorą|matkę|mamę|ojca|tatę|babcię|dziadka|brata|siostrę|teściową|teścia|wnuka|wnuczkę|ucznia|uczniów|uczennicę|podopieczn(?:ego|ą|ych)|wnioskodaw(?:cę|czynię)|małoletni(?:ego|ą|ch)|męża|żonę|Pan(?:a|ią)${SP4}[${UP}][${LO}]+)${NLA}`,
);
/** Osoba nazwana tuż przed zaleceniem („Pan Jan Nowak był u lekarza, który zalecił…”, „Pani Danuta Mazur mieszka sama. Lekarz zalecił…”). */
const namedBefore = (w: string, o: number): boolean => {
  const s = lookBack(w, o, 300);
  return mtest(RE_TITLED_NAME, s) || namePairAt(s) >= 0;
};
/**
 * Zalecenie bez pacjenta: lekarz weterynarii albo organ sanitarny jako podmiot zalecenia (także przy
 * adresacie: „Lekarz weterynarii zalecił mi ograniczenie spacerów z psem”), komunikat dla mieszkańców.
 * Adresat, inna dana o zdrowiu albo osoba nazwana tuż przed zaleceniem przeważają nad komunikatem
 * w innym członie zdania („…, a sanepid nie wniósł uwag”) i nad zwierzęciem w samym zaleceniu
 * („unikanie kontaktu z kotem”, „spacerów z psem”: alergia, astma, wywiad środowiskowy).
 */
function adviceNotPerson(w: string, o: number, m: string, st: number[], mask: string): boolean {
  if (!clinicianBefore(w, o, st) || mtest(RE_ADVICE_GROUP, m)) return true;
  const subject = adviceSubject(w, o, st);
  if (mtest(RE_ADVICE_VET, subject)) return true;
  // adresat przeważa nad organem sanitarnym i lekarzem z urzędu („Lekarz z sanepidu zalecił mi…”,
  // „Lekarz powiatowy zalecił Panu Nowakowi…”): to izolacja albo ograniczenie konkretnej osoby
  if (mtest(RE_ADVICE_ADDRESSEE_BEFORE, lookBack(w, o, 60))) return false;
  if (mtest(RE_ADVICE_OFFICIAL, subject)) return true;
  const sentence = sentenceAt(w, st, o, o + m.length);
  // pismo o pacjencie: inna dana o zdrowiu zakryta w tym zdaniu albo tuż przed nim („Jestem po operacji
  // kręgosłupa. Lekarz zalecił unikanie dźwigania…”) albo osoba nazwana tuż przed zaleceniem
  if (
    sentence.includes(mask) ||
    lookBack(w, o, 300).includes(mask) ||
    namedBefore(w, o) ||
    mtest(RE_ADVICE_BY_PERSON, m)
  )
    return false;
  // Bez dodatniego znaku zalecenia bez pacjenta (weterynaria, organ sanitarny, grupa, komunikat) zalecenie
  // lekarza zostaje daną o zdrowiu: brak osoby w zdaniu nie znaczy, że jej nie ma (pismo do adresata
  // „Szanowna Pani”, „przez pracownika magazynu”, „W związku z orzeczeniem lekarz zalecił…”).
  return mtest(RE_ADVICE_AUDIENCE, sentence);
}
/** Stan zdrowia jako przyczyna zalecenia (rdzenie spoza słownika chorób: „przepukliny”, „ciążą”, „odporność”). */
const RE_ADVICE_CAUSE_HEALTH = nb(
  `(?:ciąż|chorob|choroba|schorzeni|przepuklin|nadciśnieni|cukrzyc|operac|zabieg|uraz|kontuzj|złamani|infekcj|zakażeni|alergi|astm|chemioterapi|radioterapi|onkologi|nowotw|odpornoś|rekonwalescencj|zawał|udar|depresj|ciśnieni|kręgosłup|serc)${L}`,
  'i',
);
/** Organ, urzędnik albo instytucja jako podmiot zgody („Dyrektor szpitala”, „Rada Nadzorcza”, „Wójt”, „NFZ”). */
const RE_ORGAN_SUBJECT = nb(
  `(?:${OFFICE}|rad[aąy]${NLA}|zarząd${L}|dyrekcj${L}|komisj${L}|kierownictw${L}|fundusz${L}|ministerstw${L}|urząd|urzęd${L}|gmin${L}|powiat${NLA}|samorząd${L}|szpital${L}|placówk${L}|ośrod${L}|spółk${L}|sejmik${L}|organ${NLA})`,
  'i',
);
const RE_ACRONYM_SUBJECT = nb(`[${UP}]{2,6}${NLA}`);
/** Dopełnienie zbiorowe po zgodzie: grupa, a nie konkretna osoba („pacjentów z sąsiedniej gminy”, „dzieci z gminy”). */
const GROUP_OBJECT = `${WS}(?:(?:wszystkich|tych|nowych|kolejnych|pozostałych|innych)${WS})?(?:pacjentów|pacjentek|mieszkańców|mieszkanek|dzieci|osób|chorych|uczniów|pensjonariuszy|podopiecznych|seniorów|ubezpieczonych|świadczeniobiorców|obywateli|cudzoziemców|uchodźców|rannych|poszkodowanych|żołnierzy|pracowników|kobiet|noworodków|niemowląt|dorosłych|osadzonych|więźniów)${NLA}`;
const RE_GROUP_OBJECT_AFTER = atStart(GROUP_OBJECT);
/** Wyliczenie osób zaraz po rzeczowniku grupy („podopiecznych: Jana Nowaka i Ewy Lis”, „pensjonariuszy Jana Nowaka”). */
/**
 * Osoba wskazana po grupie: „Pan/Pani” (też małą literą), maska osoby, imię i nazwisko albo inicjał
 * („Kacpra M.”), rola z imieniem („małoletniego Kacpra”); samo imię sprawdza groupFirstName.
 */
const GROUP_PERSON = `(?:(?:[Pp]an|[Pp]ani|[Pp]ana|[Pp]anią|[Pp]anu)${NLA}|\\[|[${UP}][${LO}]+${SP4}[${UP}](?:[${LO}]+|\\.)|(?:małoletni|nieletni|syn|córk|wnuk|wnuczk|podopieczn|pacjent|uczni|uczennic|pensjonariusz|brat|siostr)${L}${SP4}[${UP}][${LO}]+)`;
/** Właściciel grupy w dopełniaczu („dzieci wnioskodawczyni”, „dzieci rodziny Nowaków”, „dzieci matki”). */
const GROUP_OWNER = `(?:wnioskodaw${L}|skarżąc${L}|odwołując${L}${SP4}się|uczestni(?:ka|czki)|strony|petent${L}|klient(?:a|ki)|rodziny|matki|ojca|opiekun(?:a|ki)|pacjent(?:a|ki)|podopieczn(?:ego|ej)|moj(?:ej|ego|ich)|naszej|naszego)${NLA}`;
const RE_GROUP_NAMED_LIST = atStart(
  `${GROUP_OBJECT}${SP0}(?::${SP0})?(?:${GROUP_PERSON}|${GROUP_OWNER})`,
);
/** Konkretna osoba wskazana w grupie dalej w zdaniu („…, w tym Pani Anny Mróz”, „m.in. Jana Kowala”, „wśród nich Jana Nowaka”). */
const GROUP_INCLUDES = `^(?:[^.;!?\\n]|\\.(?=\\S)){0,120}?${NOT_LETTER_BEFORE}(?:w${SP4}tym|m\\.${SP0}in\\.|między${SP4}innymi|wśród${SP4}nich|zwłaszcza|szczególnie|np\\.)(?:${SP4}(?:również|także|też))?${SP4}`;
const RE_GROUP_INCLUDES_PERSON = new RegExp(`${GROUP_INCLUDES}${GROUP_PERSON}`);
/** Samo imię po grupie albo po „w tym” („dzieci Zuzanny i Kacpra”, „w tym Kacpra”): imię ze słownika w dowolnym przypadku. */
const RE_GROUP_FIRST_NAME = new RegExp(
  `(?:^${GROUP_OBJECT}${SP0}(?::${SP0})?|${GROUP_INCLUDES})([${UP}][${LO}]+)${NLA}`,
);
const groupFirstName = (after: string): boolean => {
  const g = RE_GROUP_FIRST_NAME.exec(after);
  return !!g && isFirstNameLike(g[1]);
};
/**
 * Osoba wskazana dalej w zdaniu po grupie przy dowolnym łączniku („, tj. Pana Adama Lisa”, „: obywatela
 * Ukrainy Petra Kovala”, „dzieci z rodziny Kowalskich”, „dzieci państwa Nowaków”): zwrot grzecznościowy
 * albo rodzina z nazwiskiem, imię i nazwisko, samo imię ze słownika.
 */
const RE_LATER_TITLED = new RegExp(
  `${NOT_LETTER_BEFORE}(?:[Pp]an(?:a|ią|u|i)?|[Pp]aństw(?:a|u|em)|[Rr]odzin${L}(?:${SP4}[${LO}]+)?)${SP4}[${UP}][${LO}]+`,
);
const RE_CAP_WORD_G = new RegExp(`${NOT_LETTER_BEFORE}[${UP}][${LO}]+${NLA}`, 'g');
/** Reszta zdania: kropka po skrócie („tj.”, „m.in.”, „np.”, „ok.”, „nr”) nie kończy zdania. */
const RE_REST_END =
  /[;!?\n]|(?<!(?:^|[^\p{L}])(?:m|in|r|ok|ul|nr|tj|np|tzw|tzn|ww|p|dr|mgr|inż|św))\.(?=\s|$)/u;
function clauseRest(s: string): string {
  const cut = RE_REST_END.exec(s);
  return cut ? s.slice(0, cut.index) : s;
}
function personLater(rest: string): boolean {
  if (RE_LATER_TITLED.test(rest) || namePairAt(rest) >= 0) return true;
  for (const c of rest.matchAll(RE_CAP_WORD_G)) {
    const x = c[0].replace(/^[^\p{L}]+/u, '');
    if (isFirstNameLike(x) && !NOUN_LIKE_FIRST_NAMES.has(x.toLowerCase())) return true;
  }
  return false;
}
function organConsent(w: string, o: number, m: string, st: number[]): boolean {
  if (!mtest(RE_GROUP_OBJECT_AFTER, ahead(w, o + m.length, 60))) return false;
  const after = ahead(w, o + m.length, 200);
  if (
    RE_GROUP_INCLUDES_PERSON.test(after) ||
    mtest(RE_GROUP_NAMED_LIST, ahead(w, o + m.length, 120)) ||
    groupFirstName(after)
  )
    return false;
  if (personLater(clauseRest(ahead(w, o + m.length, 200)))) return false;
  const sentence = sentenceAt(w, st, o, o + m.length);
  const s0 = Math.max(st[sentenceIndex(st, o)], o - SPAN);
  const { head } = clauseAt(sentence, o - s0, o - s0 + m.length);
  return mtest(RE_ORGAN_SUBJECT, head) || mtest(RE_ACRONYM_SUBJECT, head);
}
/** Rodzaj leczenia po nazwie wchodzi do maski („terapię integracji sensorycznej”, „rehabilitację ruchową”). */
const THERAPY_TAIL = `(?:${WS}(?:integracji${WS}sensorycznej|uzależnie(?:ń|nia)(?:${WS}od${WS}${SUBST})?|odwykow${L}|ruchow${L}|lecznicz${L}|logopedyczn${L}|psychologiczn${L}|[${LO}]{3,}(?:ową|ną|ską|czną)))?`;
/** Rehabilitacja lecznicza; zawodowa, społeczna i prawna (skazanego) to nie leczenie. */
/**
 * Rodzaj leczenia w dopełniaczu po „leczenia”, „terapii”, „hospitalizacji” wchodzi do maski („po 2 latach
 * leczenia odwykowego”, „terapii uzależnień od alkoholu”, „hospitalizacji psychiatrycznej”); rodzaj
 * niemedyczny odcina REHAB_NOT przed nim.
 */
const TREAT_TAIL_GEN = `(?:${WS}(?:uzależnie(?:ń|nia)(?:${WS}od${WS}${SUBST})?|integracji${WS}sensorycznej|[${LO}]{3,}(?:owego|owej|nego|nej|czego|czej|skiego|skiej)))?`;
/** Okres leczenia („po 6 tygodniach hospitalizacji”) z rodzajem; kolejny okres po „i” wchodzi do tej samej maski. */
const TREAT_PERIOD_ONE = `(?:(?:\\d{1,2}|kilku|kilkunastu|dwóch|trzech|czterech|pięciu|sześciu)${WS})?(?:dniach|tygodniach|miesiącach|latach)${WS}(?:rehabilitacji|leczenia|hospitalizacji|fizjoterapii|psychoterapii|terapii|chemioterapii|radioterapii|dializ)${REHAB_NOT}${TREAT_TAIL_GEN}`;
const TREAT_PERIOD = `po${WS}${TREAT_PERIOD_ONE}(?:(?:${SP0},|${WS}(?:i|oraz))${WS}${TREAT_PERIOD_ONE})?`;
/** Przenośnia „odwyku”, „detoksu” („na odwyku od mediów”, „detoksie cyfrowym”): odpoczynek, a nie leczenie. */
const DETOX_NOT = `(?!${WS}(?:cyfrow|informacyjn|medialn|internetow|ekranow|technologiczn|od${WS}(?:medi|telefon|smartfon|internet|ekran|sieci|portal|social|gier|pracy|zakup|cukr|słodycz|kaw|telewizj))${L})`;
const REHAB_MED = `(?!${WS}(?:zawodow|społeczn|prawn))`;
const REHAB = `rehabilitacji${REHAB_MED}`;
/** Dopełniacz rzeczy po leczeniu („leczenia zaległości”, „leczenie pacjentów”, „sprawy”) albo maska tuż po nim. */
const NOT_GEN = `(?!${WS}(?:\\[|[${LO}]{3,}(?:y|i|u|ów)${NLA}))`;
/**
 * Diagnostyka i rehabilitacja w toku tylko z dopowiedzeniem medycznym: rodzaj leczenia, miejsce leczenia,
 * specjalista, „w kierunku” („diagnostyki kardiologicznej”); „diagnostyki potrzeb ucznia”, „przesiewowej”,
 * „rehabilitacji kredytowej” i samo słowo to nie leczenie.
 */
const W14_TAIL = `${WS}(?:${TREAT_ADJ}|(?:w|we|na)${WS}(?:${STAY_PLACE}|${PLACE_MED})|u${WS}(?:${SPEC_RE})|w${WS}kierunku)`;
/** Rodzaj leczenia uzależnienia po „leczenie”, „terapia” („substytucyjnego”, „odwykowe”, „uzależnień od alkoholu”, „od hazardu”). */
const ADDICT_KIND = `(?:substytucyjn${L}|odwykow${L}|detoksykacyjn${L}|${ADDICTION}|od${WS}${SUBST})`;
/** Czynność wobec leczenia uzależnienia w formie rzeczownikowej („podjęcia”, „kontynuację”, „poddanie się”, „programie”). */
const ADDICT_ACT = `kontynuacj${L}|kontynuowani${L}|podjęci${L}|poddani${L}${WS}się|rozpoczęci${L}|ukończeni${L}|zakończeni${L}|przerwani${L}|program(?:ie|u|em)?`;
/**
 * Przyjmowanie leków jako czynność urzędu, apteki albo punktu („nie przyjmuje leków na zlecenie innych
 * osób”, „do utylizacji”, „od klientów”, „zwrotów”): to nie przerwane leczenie osoby.
 */
const RE_DRUG_INTAKE_OFFICE = atStart(
  `${SP0}(?:na${WS}zlecenie|do${WS}(?:utylizacji|zwrotu|zniszczenia|depozytu)|od${WS}(?:innych|osób|klientów|pacjentów|mieszkańców)|ze?${WS}zwrot|w${WS}(?:depozyt|ramach)|zwrot|przeterminowan|po${WS}terminie|bez${WS}recepty)`,
  'i',
);
/** Lek substytucyjny w zdaniu leczenia uzależnienia („(metadon)”, „buprenorfiną”). */
const RE_SUBST_DRUG = nb(`(?:metadon${L}|buprenorfin${L}|suboxon${L})${NLA}`, 'i');
/** Nawias tuż po frazie („(metadon) dla mieszkańców”): grupa za nim dalej rządzi frazą. */
const RE_PAREN_LEAD = /^[ \t]*\([^()\n]{0,60}\)/;
/** Urządzenie do badania trzeźwości albo stan nietrzeźwości w zdaniu wyniku. */
const RE_ALCO_DEVICE = nb(
  `(?:alkomat${L}|alkotest${L}|alcosensor${L}|alcoblow${L}|alcoquant${L}|nietrzeźw${L}|stan(?:ie)?${SP}po${SP}użyciu|wydychan${L}${SP}powietrz${L}|badani${L}${SP}(?:na${SP}zawartość${SP}alkoholu|(?:stanu${SP})?trzeźwości))${NLA}`,
  'i',
);
/** Wynik zbiorczy albo próg z przepisu („średni wynik”, „powyżej 0,5 promila”, „od 0,2 promila”). */
const RE_ALCO_STATS = nb(
  `(?:średni${L}|średnio|przeciętn${L}|statystyk${L}|odset${L}|według${SP}danych|próg${L}|powyżej|poniżej|przekracza${L}|stężeni${L}${SP}(?:od|do))${NLA}`,
  'i',
);
const EVENTS: HealthEvent[] = [
  // zwolnienie lekarskie, e-ZLA i L4 z okresem; samo „zwolnienie” tylko po czasowniku pobytu
  // (zwolnienie z pracy, z opłat i zwolnienie warunkowe zostają), samo „L4” tylko po czasowniku
  ev(
    String.raw`(?:${cap('zwolnieni')}(?:e${WS}lekarskie|a${WS}lekarskiego|(?:u|em)${WS}lekarskim|e${WS}chorobowe|a${WS}chorobowego|(?:u|em)${WS}chorobowym)|e-ZLA|(?<=(?:na|dostarczy[${LO}]{0,4}|przedstawi[${LO}]{0,4}|przyni[${LO}]{0,6}|wystawi[${LO}]{0,5}|otrzyma[${LO}]{0,4}|dosta[${LO}]{0,4}|ma|mam|miał[${LO}]{0,3}|poszedł[${LO}]{0,3}|poszła[${LO}]{0,2})${SP8})L-?4)(?:${SP0}\((?:e-ZLA|ZLA|L-?4)\))?${PERIOD}`,
    // „L4” w zdaniu, w którym oznacza linię, halę albo strefę („Linia L4 stoi, operator ma L4 w grafiku”)
    {
      reject: (w, o, m, st) =>
        /^L-?4/.test(m) && mtest(RE_L4_PLACE, sentenceAt(w, st, o, o + m.length)),
    },
  ),
  // „przebywa na zwolnieniu”: czasownik pobytu w liczbie pojedynczej wskazuje osobę sam; imiesłów
  // („przebywający na zwolnieniu”) opisuje każdego, kogo to dotyczy
  ev(
    String.raw`(?<=(?:${capAlt(`${STAY_BE}|będzie|będę|pozostaje|pozostaję|pozostawał${PAST}`)})${SP8}na${SP8})zwolnieniu(?!${SP}(?:z|ze|od(?!${SP}\d)|warunkow[${LO}]*|lekarsk[${LO}]*|chorobow[${LO}]*|[${LO}]{3,}(?:ym|im))${NLA})${PERIOD}`,
    { self: true },
  ),
  // zasiłek chorobowy, świadczenie rehabilitacyjne, urlop dla poratowania zdrowia i zdrowotny, absencja
  // chorobowa, renta z tytułu niezdolności do pracy
  ev(
    String.raw`(?:\d{1,3}${SP}dni${SP})?${cap('zasił')}(?:ek${WS}chorobowy|ku${WS}chorobowego|kiem${WS}chorobowym)${PERIOD}|(?:${cap('świadczeni')}(?:e|a|u|em)|${cap('świadcz')}\.)${WS}(?:rehabilitacyjn(?:e|ego|ym)|rehab(?:il)?${ABBR_DOT})${PERIOD}|${cap('urlop')}(?:u|em|ie)?${WS}(?:dla${WS}poratowania${WS}zdrowia|zdrowotn(?:y|ego|ym))${PERIOD}|${cap('absencj')}[aięą]${WS}chorobow(?:a|ej|ą)|(?:${cap('rent')}${AYEA}|${cap('renci')}e)${WS}(?:z${WS}tytułu${WS}${INCAP_KIND}niezdolności${WS}do${WS}pracy|(?:chorobow|inwalidzk)(?:a|ej|ą|ę|iej))`,
  ),
  // orzeczenie o niepełnosprawności, stopniu, niezdolności, potrzebie kształcenia specjalnego; opinia WWR
  ev(
    `${cap('orzeczeni')}(?:e|a|u|em)${WS}(?:lekarza${WS}orzecznika(?:${WS}ZUS)?${WS})?o${WS}(?:${DEGREE}${WS}${DIS_STEP}|niepełnosprawności|${INCAP_KIND}${INCAPACITY}|potrzebie${WS}(?:kształcenia${WS}specjalnego|zajęć${WS}rewalidacyjno-wychowawczych|indywidualnego${WS}(?:obowiązkowego${WS}rocznego${WS}przygotowania${WS}przedszkolnego|nauczania|przygotowania${WS}przedszkolnego)))${DIS_SYMBOL}|${cap('opini')}[aięą]${WS}o${WS}potrzebie${WS}wczesnego${WS}wspomagania${WS}rozwoju|wczesn(?:e|ego|ym)${WS}wspomagani(?:e|a|u|em)${WS}rozwoju`,
  ),
  // stopień niepełnosprawności przy osobie; wyliczenie stopni w pouczeniu („znacznym lub umiarkowanym”) zostaje
  ev(`${DEGREE}${WS}${DIS_STEP}${DIS_SYMBOL}`, { reject: degreeList, doc: true, docItem: true }),
  // początek niepełnosprawności w orzeczeniu („3. Niepełnosprawność istnieje od 61 roku życia”, OCR „od 2O19 r.”)
  ev(
    String.raw`${cap('niepełnosprawność')}${WS}(?:istnieje|powstała)${WS}od${WS}(?:\d{1,2}${WS}roku${WS}życia|[12][\dO]{3}${WS}r(?:\.|oku)|urodzenia|dzieciństwa)`,
    { doc: true, docItem: true },
  ),
  // symbol przyczyny poza frazą orzeczenia („symbol przyczyny niepełnosprawności 12-C – całościowe zaburzenia
  // rozwojowe”, pole „Przyczyna niepełnosprawności: 05-R”) przy osobie albo za zakrytą frazą; objaśnienie
  // kodu i zestawienie liczb przy kodach zostają
  ev(`(?<=${DIS_LABEL})${DIS_CODES}`, { doc: true, reject: symbolReject }),
  // niepełnosprawność krewnego i osoby bez stopnia: „niepełnosprawność dziecka”, „niepełnosprawną matką”
  // (krewny zostaje jawny), „syna z niepełnosprawnością (MPD)”, „dziecko jest niepełnosprawne”, „jest
  // dzieckiem niepełnosprawnym”, „, niepełnosprawny ruchowo,”, „zaliczające syna do osób niepełnosprawnych”,
  // „uznała … za osobę niepełnosprawną”; „dzieci z niepełnosprawnością” to grupa, tytuł i próg wieku to temat
  ev(
    `${cap('niepełnosprawn')}(?:oś(?:ć|ci|cią)|ą|ym|ego|ej|y|a|e|emu)(?:${WS}${DIS_KIND})?(?=${WS}${KIN_SG}${NLA})|(?<=${NLB}${KIN_SG}${SP4})z${WS}niepełnosprawnością(?:${WS}${DIS_KIND})?${IN_DEGREE}(?:${SP0}\\([${UP}]{2,6}\\))?|(?<=${BE_GAP})(?:(?:osobą|dzieckiem)${WS})?niepełnosprawn(?:y|a|ą|e|ym)(?:${WS}${DIS_KIND})?${IN_DEGREE}|niepełnosprawn(?:y|a|ą|ego|ej|emu|ym)${WS}${DIS_KIND}${IN_DEGREE}|(?<=${NLB}(?:zalicz|zakwalifikow|uzna)[${LO}]{0,8}${SP4}(?:[${LETTER}]{2,14}${SP4}){0,3})(?:do${WS}(?:osób${WS}niepełnosprawnych|(?:lekkiego|umiarkowanego|znacznego)${WS}stopnia${WS}niepełnosprawności)|za${WS}osobę${WS}niepełnosprawną)|(?<=${cap('stopi')}eń${WS}niepełnosprawności[ \\t]{0,4}:[ \\t]{0,4})${DEGREE}`,
    { subject: true, doc: true, reject: kinTopic },
  ),
  // wskazania w orzeczeniu (pkt 7 i 8): stała opieka innej osoby, współudział opiekuna w leczeniu dziecka
  ev(
    `${cap('konieczno')}(?:ść|ści|ścią)${WS}stałe(?:j|go)${WS}(?:lub${WS}długotrwałej${WS})?(?:opieki${WS}lub${WS}pomocy${WS}innej${WS}osoby|współudziału${WS}na${WS}co${WS}dzień${WS}opiekuna${WS}dziecka${WS}w${WS}procesie${WS}jego${WS}leczenia,${WS}rehabilitacji${WS}i${WS}edukacji)`,
    { doc: true, reject: kinReject },
  ),
  // stwierdzona i orzeczona niepełnosprawność, szyk odwrócony („niepełnosprawny w stopniu znacznym”),
  // rodzaj niepełnosprawności („z niepełnosprawnością intelektualną”), niezdolność do pracy
  ev(
    `(?:${cap('stwierdzon')}|${cap('orzeczon')})[oaą]${WS}niepełnosprawnoś(?:ć|ci)(?:${WS}${DIS_KIND})?${IN_DEGREE}|${cap('orzeczon')}[oaą]${WS}(?:${DEGREE}${WS})?${DIS_STEP}|niepełnosprawn(?:y|a|ego|ej|emu|ym|ą)${WS}(?:${DIS_KIND}${WS})?w${WS}stopniu${WS}${DEGREE}|niepełnosprawnoś(?:ć|cią|ci)${WS}${DIS_KIND}${IN_DEGREE}|(?:(?:całkowicie|częściowo|trwale|okresowo)${WS})?niezdoln(?:y|a|ego|ej|emu|ym|ą)${WS}do${WS}(?:pracy(?:${WS}i${WS}${SELF_CARE})?|${SELF_CARE})${PERIOD}`,
    { reject: degreeList, doc: true },
  ),
  // leczenie po czasowniku osoby („przebywał na leczeniu odwykowym”, „przerwał terapię uzależnienia”,
  // „podjęła leczenie psychiatryczne”): czasownik w liczbie pojedynczej wskazuje osobę sam
  ev(
    `(?<=(?:${STAY_VERB}|${capAlt(`podj(?:ął|ęła|ąłem|ęłam)|ukończy(?:ł|ła|łem|łam)|odby(?:ł|ła|łem|łam)|kontynuuj[eę]|kontynuował[${LO}]{0,3}|przerwa(?:ł|ła|łem|łam)|rozpocz(?:ął|ęła|ąłem|ęłam)|zakończy(?:ł|ła|łem|łam)|skierowan(?:y|a|ego|ej)|przyjmuj[eę]|przyjmował[${LO}]{0,3}`)})${SP8}(?:(?:na|do)${SP8})?)(?:${TREATMENT})`,
    { self: true, reject: (w, o) => titleBefore(w, o) || placeBefore(w, o) },
  ),
  // „jest uzależniony od amfetaminy”: łącznik z przymiotnikiem w liczbie pojedynczej
  ev(
    `(?<=(?:${capAlt('jest|był|była|jestem|byłem|byłam|pozostaje')})${SP8}(?:(?!osobą${NLA})[${LO}]{2,12}${SP8})?)(?:osobą${WS})?uzależnion(?:y|a|ą)${WS}od${WS}${SUBST}`,
    { self: true, reject: (w, o, m, st) => procedureRole(w, o, m, st) },
  ),
  // samookaleczenie i zachowania samobójcze: czasownik w liczbie pojedynczej wskazuje osobę sam
  // („samookalecza się od jesieni”); rzeczownik („próba samobójcza”, „samookaleczenia”) tylko z osobą
  // w zdaniu, bo „program profilaktyki samookaleczeń” mówi o wszystkich
  ev(`${cap('samookalecz')}(?:a|am|asz|ał|ała|ałem|ałam|ył|yła|yłem|yłam)${WS}się`, { self: true }),
  // mówienie o odebraniu sobie życia („wspominał o samobójstwie”): tylko z osobą w zdaniu, bo wykład
  // i lekcja profilaktyki też „mówią o samobójstwie”
  ev(
    `(?:${capAlt('wspomina|wspominał|wspominała|mówi|mówił|mówiła|pisze|pisał|pisała|grozi|groził|groziła')})${WS}o${WS}(?:samobójstwie|odebraniu${WS}sobie${WS}życia|zabiciu${WS}się)`,
    {
      reject: (w, o, m, st) => consumerNot(w, o, m, st),
    },
  ),
  ev(
    `${cap('samookaleczeni')}(?:e|a|em|u|ach|ami|om)|${cap('samookalecze')}ń|(?:${cap('prób')}|${cap('myśl')}|${cap('tendencj')}|${cap('zamiar')})${L}${WS}samobójcz${L}`,
  ),
  // używanie substancji: czasownik w liczbie pojedynczej z substancją w bierniku („pali marihuanę”,
  // „bierze narkotyki”) albo rzeczownik z dopełniaczem przy osobie („nie przerwie używania substancji
  // psychoaktywnych”). Klej jest używką tylko wąchany albo wciągany („bierze klej z regału” to materiał);
  // samo „substancji” bez „psychoaktywnych” bywa chemią z karty BHP. Podmiot, cel i forma zdania: consumerNot.
  ev(
    `(?:${capAlt('pali|palił|paliła|paliłem|paliłam|zażywa|zażywam|zażywał|zażywała|zażywałem|zażywałam|bierze|biorę|brał|brała|brałem|brałam|używa|używam|używał|używała|wstrzykuje|wciąga|wciągał|wciągała')})${WS}(?:marihuan[ęy]|amfetamin[ęy]|metamfetamin[ęy]|kokain[ęy]|heroin[ęy]|narkotyk(?:i|ów)|dopalacz(?:e|y)|mefedron(?:u)?|haszysz(?:u)?|LSD|ekstazy|crack|substancj[ei]${WS}psychoaktywn(?:e|ych)|środk(?:i|ów)${WS}odurzając(?:e|ych))${NLA}|(?:${capAlt('wącha|wąchał|wąchała|wciąga|wciągał|wciągała')})${WS}(?:klej|rozpuszczalnik|butapren)${NLA}`,
    { self: true, reject: (w, o, m, st) => consumerNot(w, o, m, st) },
  ),
  ev(
    `(?:${cap('używani')}|${cap('zażywani')}|${cap('palenia')}${WS}marihuany|${cap('przyjmowani')})${L}${WS}(?:narkotyków|dopalaczy|marihuany|amfetaminy|kokainy|heroiny|mefedronu|środków${WS}odurzających|substancji${WS}psychoaktywnych)`,
    {
      reject: (w, o, m, st) =>
        consumerNot(w, o, m, st) || mtest(RE_USE_RULE_BEFORE, lookBack(w, o, 40)),
    },
  ),
  // picie alkoholu jako zachowanie osoby: „nadal pije”, „pije za dużo”, „pije w weekendy”, „pije alkohol”;
  // „pije mało wody”, „nadal pije kawę” zostają; koniec członu także w komórce tabeli („| nadal pije |”)
  ev(
    `(?:${capAlt('pije|piję|pił|piła|piłem|piłam')})${WS}(?:alkohol|piwo|wódkę|wino|denaturat|nałogowo|za${WS}dużo|w${WS}weekendy|codziennie|regularnie|ciągami|w${WS}ciągach|dalej|nadal|znowu|znów|ciągle|wciąż|od${WS}(?:dawna|lat|wielu${WS}lat|kilku${WS}lat)|od${WS}(?:ok\\.${WS})?\\d{1,2}${WS}(?:lat|roku|miesięcy))(?:${WS}(?:alkohol|codziennie|w${WS}weekendy|od${WS}(?:ok\\.${WS})?\\d{1,2}${WS}(?:lat|roku|miesięcy))){0,2}(?=${SP0}(?:[,.;:!?)”"|\\n]|$)|${WS}(?:i|a|ale|oraz|więc|dlatego|od|w|we|z|ze|po|przy|codziennie|regularnie|często|wieczorami)${NLA})|(?<=(?:${capAlt(`nadal|wciąż|ciągle|dalej|znów|znowu|ponownie|nadmiernie|nałogowo|mimo${SP}to`)})${SP8})pi(?:je|ł|ła)(?=${SP0}(?:[,.;:!?)”"|\\n]|$)|${WS}(?:i|a|ale|oraz|więc|dlatego)${NLA})`,
    { self: true, reject: (w, o, m, st) => consumerNot(w, o, m, st) || drinkNotAlcohol(w, o, m) },
  ),
  // nietrzeźwość przy osobie wskazanej czasownikiem w liczbie pojedynczej („wytrzeźwiał”, „przyszedł po
  // spożyciu”, „był pod wpływem alkoholu”, „będąc pod wpływem alkoholu wszczynał”, „czuć od niego alkohol”,
  // „przepijał wszystko”); „Izba Wytrzeźwień” to nazwa placówki
  ev(
    `(?<!${cap('izb')}${L}${SP4})${cap('wytrzeźwia')}(?:ł|ła)|(?:przyszedł|przyszła|stawił${L}${WS}się|przyjechał${L}|wrócił${L})${WS}(?:po${WS}spożyciu(?:${WS}alkoholu)?|pijan${L}|pod${WS}wpływem${WS}alkoholu)` +
      `|(?<=${NLB}(?:był|była|jest|będąc)${SP8}(?:(?:wyraźnie|kompletnie|mocno|znowu|ponownie|często|zawsze)${SP8})?)(?:nietrzeźw[ya]|pod${WS}wpływem${WS}alkoholu)|${cap('czuć')}${WS}od${WS}(?:niego|niej)${WS}alkohol(?:em)?` +
      `|${cap('przepija')}(?:ł|ła)?${WS}(?:wszystko|pieniądze|pensję|wypłatę|rentę|emeryturę|zasiłek)`,
    {
      self: true,
      reject: (w, o, m, st) =>
        consumerNot(w, o, m, st) || ruleRelative(w, o) || procedureRole(w, o, m, st),
    },
  ),
  // stan, wynik alkomatu i objawy nietrzeźwości przy osobie w zdaniu albo w polu druku („Stan w chwili
  // interwencji: nietrzeźwy (badanie alkomatem 0,82 mg/l)”, „zapach alk., mowa bełkotliwa”, „ciągi
  // kilkudniowe”); liczba mnoga („112 nietrzeźwych kierujących”), przepis („kto, znajdując się w stanie
  // nietrzeźwości”), nakaz bez osoby i kwalifikacja czynu („jazda pod wpływem alkoholu”) zostają
  ev(
    `${cap('nietrzeźw')}(?:y|a|ego|ej|emu|ym|ą)|w${WS}stanie${WS}(?:nietrzeźwości|po${WS}użyciu${WS}alkoholu)|pod${WS}wpływem${WS}alkoholu` +
      `|badani(?:e|a|em|u)${WS}(?:alkomatem|alkotestem)${SP0}(?:[–:-]${SP0})?(?:wynik${SP0}(?::${SP0})?)?\\d[,.]\\d{1,2}${SP0}(?:mg/l|mg/dm3|‰|promila)` +
      `|czuć${WS}alkohol(?:em)?|zapach${WS}alk(?:\\.|oholu)(?:${WS}z${WS}ust)?|mowa${WS}bełkotliwa|bełkotliw${L}${WS}mow${L}|ciąg(?:i|ów|ami)?${WS}(?:alkoholow${L}|kilkudniow${L}|picia)`,
    {
      reject: (w, o, m, st) =>
        consumerNot(w, o, m, st) ||
        mtest(RE_DRIVE_BEFORE, lookBack(w, o, 40)) ||
        ruleRelative(w, o) ||
        procedureRole(w, o, m, st),
    },
  ),
  // abstynencja po okresie („od dwóch lat nie pije”, „od lat nie pije”): koniec członu, czasownik osoby
  ev(
    `(?<=${NLB}od${SP8}(?:dawna|lat|roku|(?:\\d{1,2}|dwóch|trzech|czterech|pięciu|kilku|kilkunastu|wielu)${SP8}(?:lat|miesięcy|tygodni))${SP8})nie${SP}pije(?=${SP0}(?:[,.;:!?)”"|\\n]|$)|${WS}(?:i|a|ale|oraz)${NLA})`,
    { self: true, reject: (w, o, m, st) => consumerNot(w, o, m, st) },
  ),
  // wynik badania na zawartość alkoholu („Alcosensor IV: 0,74 mg/l”, OCR „O,41 mg/l”, „0,7l mg/l”, „1,1 promila”)
  // przy urządzeniu albo stanie nietrzeźwości w zdaniu, inaczej przy osobie; statystyka („średni wynik
  // kontroli wyniósł 0,4 mg/l”) i próg z przepisu zostają
  ev(
    String.raw`(?:${cap('badani')}(?:e|a|em|u)${WS}(?:alkomatem|alkotestem|alcosensorem|alcoblowem)(?:${SP}[IVX\d]{1,3})?${SP0}(?:[–:-]${SP0})?(?:wynik${SP0}(?::${SP0})?)?)?(?<![\d${LETTER},.])[\dO][,.][\dOl]{1,3}${SP0}(?:mg${SP0}\/${SP0}(?:l|dm3|dm³)|‰|promila)${NLA}`,
    {
      noTopic: true,
      reject: (w, o, m, st) => mtest(RE_ALCO_STATS, sentenceAt(w, st, o, o + m.length)),
      accept: (sentence) => mtest(RE_ALCO_DEVICE, sentence),
    },
  ),
  // objawy nietrzeźwości z protokołu przy osobie („wyczuwalna woń alkoholu z ust”, „chwiejny chód”)
  ev(
    `${cap('woń')}${WS}alkoholu(?:${WS}z${WS}ust)?|${cap('chwiejn')}(?:y|ym)${WS}(?:chód|chodem|krok|krokiem)`,
    {
      reject: (w, o, m, st) =>
        consumerNot(w, o, m, st) || ruleRelative(w, o) || procedureRole(w, o, m, st),
    },
  ),
  // nieprzyjmowanie leków i przerwane leczenie w obu szykach, także przez łamanie wiersza („leków nie
  // bierze”, „nie przyjmuje leków”, „odstawiła leki”, „przerwała⏎leczenie”, „terapii nie podjął”):
  // czasownik w liczbie pojedynczej wskazuje osobę; „Leki należy przechowywać…” nie ma tego czasownika
  ev(
    `(?:${capAlt('leków|leki|lekarstw|lekarstwa')})${WS}(?:(?:w${WS}ogóle|też|także|już|wcale)${WS})?(?:nie${WS}(?:bierze|brał|brała|przyjmuje|przyjmował|przyjmowała|zażywa|wykupuje)|odstawił|odstawiła)${NLA}` +
      `|(?:${cap('nie')}${WS}(?:bierze|brał|brała|przyjmuje|przyjmował|przyjmowała|zażywa|wykupuje)|${cap('odstawił')}(?:a)?|${cap('przestał')}(?:a)?${WS}(?:brać|przyjmować))${WS}(?:swoich${WS})?(?:leków|leki|lekarstw|lekarstwa)${NLA}` +
      `|(?:${capAlt('przerwał|przerwała|porzucił|porzuciła|zarzucił|zarzuciła')})${WS}(?:leczenie|terapię)${NLA}` +
      `|(?:${cap('terapi')}(?:i|ę)|${cap('lecz')}(?:enia|enie))(?:${WS}${ADDICT_KIND})?${WS}(?:nie${WS}(?:podjął|podjęła|rozpoczął|rozpoczęła|kontynuuje|kontynuował|kontynuowała)|przerwał|przerwała|porzucił|porzuciła)${NLA}`,
    {
      self: true,
      reject: (w, o, m, st) =>
        consumerNot(w, o, m, st) || mtest(RE_DRUG_INTAKE_OFFICE, ahead(w, o + m.length, 40)),
    },
  ),
  // leczenie jako zdarzenie osoby wskazanej czasownikiem: okres po leczeniu („Jestem po 3 miesiącach
  // rehabilitacji”), uczęszczanie i termin („chodzę na fizjoterapię”, „przed południem mam rehabilitację”),
  // odwyk („był na odwyku”, „był odwyk”), pobyt z kimś („jest z synem na rehabilitacji”), zgoda i odmowa
  // („odmawia leczenia”, „wyraził zgodę na leczenie”), obowiązek z wyroku („zobowiązuje oskarżonego do
  // poddania się terapii uzależnienia”); „ma prawo odmówić leczenia”, „może zobowiązać” i rehabilitacja
  // zawodowa, społeczna albo finansowa zostają
  ev(
    `(?<=${NLB}(?:${capAlt('jestem|jest|był|była|byłem|byłam')})${SP8})${TREAT_PERIOD}` +
      `|(?<=${NLB}(?:${capAlt('chodzę|chodzi|chodził|chodziła|jeżdżę|jeździ|jeździł|jeździła|uczęszczam|uczęszcza|uczęszczał|uczęszczała')})${SP8}(?:(?:\\d{1,2}|dwa|trzy|raz|regularnie|codziennie|nadal|dalej|też|także|razy|w|tygodniu|dziennie)${SP8}){0,4}na${SP8})(?:fizjoterapię|rehabilitację|psychoterapię|terapię|dializy|chemioterapię|radioterapię|naświetlania)${REHAB_NOT}${THERAPY_TAIL}` +
      `|(?<=${NLB}(?:${capAlt('mam|miałem|miałam')})${SP8}(?:(?:dziś|dzisiaj|jutro|teraz|potem|codziennie|rano|wtedy)${SP8})?)(?:rehabilitację|fizjoterapię|dializy|chemioterapię|radioterapię|naświetlania|psychoterapię)${REHAB_NOT}${THERAPY_TAIL}` +
      `|(?<=${NLB}(?:${capAlt('był|była|byłem|byłam|jest|jestem')})${SP8}(?:(?:też|już|ponownie|w${SP}lipcu|wcześniej)${SP8})?)(?:na${WS}(?:odwyku|detoksie|detoksykacji)|odwyk)${DETOX_NOT}` +
      `|(?<=${NLB}(?:${capAlt('jest|jestem|był|była|bywa')})${SP8}z${SP8}[${LO}]{3,12}${SP8})na${WS}(?:rehabilitacji|fizjoterapii|dializach|chemioterapii|turnusie${WS}rehabilitacyjnym)${REHAB_NOT}` +
      `|(?:${capAlt('odmawia|odmówił|odmówiła|przerwał|przerwała')})${WS}(?:dalszego${WS})?(?:leczenia|terapii|hospitalizacji|rehabilitacji)${REHAB_NOT}${TREAT_TAIL_GEN}` +
      `|(?<=zobowiązuj${L}${SP}(?:oskarżon|skazan|uczestnik|sprawc|pozwan)${L}${SP}do${SP})(?:poddania${WS}się|podjęcia)${WS}(?:leczenia|terapii)(?:${WS}(?:uzależnienia|odwykowego|odwykowej|psychiatrycznego)(?:${WS}od${WS}${SUBST})?)?`,
    { self: true, subject: true },
  ),
  // leczenie uzależnień w formie rzeczownikowej i program („obowiązek podjęcia leczenia odwykowego”,
  // „uczestniczy w programie leczenia substytucyjnego”, „kontynuację leczenia substytucyjnego”, „podjęcia
  // terapii od hazardu”, „w grupie AA/NA”, „abstynencja od marihuany”): przy osobie, bez przepisu i grupy.
  // Nazwa placówki („w ośrodku terapii uzależnień”) i tytuł zostają. Lek substytucyjny w tym samym zdaniu
  // („(metadon)”) wskazuje leczenie osoby: bez tego ponowna redakcja brała jego maskę za kotwicę.
  ev(
    `(?:(?:${ADDICT_ACT})${WS})?(?:${cap('lecz')}(?:enie|enia|eniu|eniem)|${cap('terapi')}[aięą])${WS}${ADDICT_KIND}` +
      `|(?:${cap('grup')}(?:a|y|ie|ę|ą)|${cap('mityng')}(?:i|ów|ach|u)?)${WS}(?:wsparcia${WS})?(?:AA|NA|AH|DDA)(?:${SP0}\\/${SP0}(?:AA|NA|AH|DDA)){0,3}${NLA}` +
      `|(?:(?:utrzymywan|całkowit|pełn)${L}${WS})?${cap('abstynencj')}(?:a|i|ę|ą)${WS}od${WS}(?:${SUBST}|(?:19|20)\\d{2}${WS}r(?:\\.|oku)?)`,
    {
      reject: (w, o, m) =>
        titleBefore(w, o) ||
        placeBefore(w, o) ||
        mtest(RE_GROUP_AFTER, ahead(w, o + m.length, 80).replace(RE_PAREN_LEAD, '')),
      accept: (sentence, _w, _o, m) => mtest(RE_SUBST_DRUG, sentence.replace(m, ' ')),
    },
  ),
  // zgoda osoby na własne leczenie albo leczenie dziecka („wyraził zgodę na leczenie w trybie dobrowolnym”);
  // zgoda organu albo instytucji na leczenie grupy („Dyrektor szpitala wyraził zgodę na leczenie pacjentów
  // z sąsiedniej gminy”, „NFZ wyraził zgodę na leczenie pacjentów za granicą”) to decyzja administracyjna
  ev(
    `(?:${capAlt('wyraził|wyraziła|wyraża')}|nie${WS}wyraża)${WS}zgod[yę]${WS}na${WS}(?:leczenie|terapię|hospitalizację)(?:${WS}(?:odwykowe|odwykową|psychiatryczne|szpitalne|w${WS}trybie${WS}dobrowolnym))?`,
    { self: true, subject: true, reject: organConsent },
  ),
  // organ w podmiocie (podmiot nie jest człowiekiem) z osobą w dopełnieniu („Zarząd NFZ wyraził zgodę na
  // leczenie za granicą Pani Ewy Lis”): zgoda dotyczy leczenia tej osoby
  ev(
    `(?:${capAlt('wyraził|wyraziła|wyraża')}|nie${WS}wyraża)${WS}zgod[yę]${WS}na${WS}(?:leczenie|terapię|hospitalizację)(?:${WS}(?:odwykowe|odwykową|psychiatryczne|szpitalne|w${WS}trybie${WS}dobrowolnym))?`,
    {
      self: true,
      reject: (w, o, m) => !personLater(clauseRest(ahead(w, o + m.length, 200))),
      accept: (_s, w, o, m) => personLater(clauseRest(ahead(w, o + m.length, 200))),
    },
  ),
  // zalecenie lekarza dla osoby („dr Kasprzak zalecił unikanie dźwigania, długiej jazdy samochodem i pracy
  // w pozycji wymuszonej”): ograniczenie czynności do końca członu, bez zdania dopowiedzenia („, co…”,
  // „, który…”) i przyczyny („z powodu sinic”); zalecenie kierownika zostaje. Adresat („mi”, „pacjentowi”,
  // „Panu Nowakowi”) wskazuje osobę sam, bez niego potrzebna jest osoba w zdaniu albo w kontekście
  ev(
    `(?<=${NLB}(?:zalecił|zaleciła|zalecili|zalecono|zaleciłem|zaleciłam)${SP8}(?:(?:${ADVICE_ADDRESSEE}|stale|bezwzględnie)${SP8})?)(?:unikani|oszczędzani|odciążeni|ograniczeni)(?:e|a|u)${WS}[${LETTER} \t,\\d]{2,120}?(?=${SP0}(?:[.;:)]|$)|${SP0},${SP0}(?:jeżeli|jeśli|gdy|bo|ponieważ|a|ale|i${SP}wskazał|że|co|któr${L}|dlatego|więc|zatem|toteż)${NLA}|${SP4}(?:z${SP4}powodu|ze${SP4}względu${SP4}na|w${SP4}związku${SP4}z)${NLA})`,
    // zalecenie dla działu, zespołu albo wszystkich pracowników to organizacja pracy, a nie zdrowie osoby
    { self: true, reject: adviceNotPerson },
  ),
  // okres hospitalizacji przy osobie („po kilku tygodniach hospitalizacji wracała do domu”)
  ev(
    `po${WS}(?:(?:\\d{1,2}|kilku|kilkunastu|dwóch|trzech|czterech)${WS})?(?:dniach|tygodniach|miesiącach)${WS}(?:hospitalizacji${TREAT_TAIL_GEN}|leczenia${WS}szpitalnego|pobytu${WS}w${WS}szpitalu)`,
  ),
  // ustalenie lekarza o pracy osoby: przeciwwskazanie („stwierdził przeciwwskazania do pracy w terenie i do
  // kierowania pojazdem kat. C”), możliwy zabieg („nie wykluczył zabiegu operacyjnego”). Tylko z lekarzem albo
  // orzeczeniem w zdaniu: przeciwwskazania inspektora i konserwatora do robót, operacja banku, policji
  // i zarządu oraz hospitalizacja w programie dyrekcji to nie dane o zdrowiu; samo „Przeciwwskazania do
  // pracy ocenia lekarz” to przepis. Skrót z kropką („kat.”, „np.”) nie kończy członu.
  ev(
    `(?<=${NLB}(?:stwierdził|stwierdziła|stwierdzono|orzekł|orzekła|orzeczono|wskazał|wskazała)${SP8})przeciwwskazani(?:a|e)${WS}do${WS}(?:pracy|kierowania|wykonywania|prowadzenia|dźwigania)(?:[${LETTER} \\t/]|(?<=${NLB}(?:kat|np|ok|tzw|godz|pkt|in))\\.){0,80}?(?=${SP0}(?:[,;:)]|(?<!${NLB}(?:kat|np|ok|tzw|godz|pkt|in))\\.|$))` +
      `|(?<=${NLB}(?:nie${SP}wykluczył|nie${SP}wykluczyła|nie${SP}wyklucza|zakwalifikował${L}${SP}(?:do|na)|zaplanował${L}|zaplanowano)${SP8})(?:zabieg${L}${WS}operacyjn${L}|operacj${L}|leczeni${L}${WS}operacyjn${L}|hospitalizacj${L})`,
    { self: true, reject: (w, o, _m, st) => !clinicianBefore(w, o, st) },
  ),
  // remisja choroby osoby („jest w remisji od dwóch lat”): osoba w zdaniu albo pierwsza osoba,
  // bo „Inwestycja jest w remisji” to przenośnia
  ev(
    `(?<=(?:${capAlt('jest|jestem|był|była|byłem|byłam|pozostaje|pozostaję')})${SP8})w${WS}(?:(?:pełnej|całkowitej|częściowej)${WS})?remisji`,
    {
      subject: true,
      reject: (w, o, m, st) => !remissionPerson(w, o, m, st),
    },
  ),
  // leczenie i terapia z rodzajem („leczenia odwykowego”, „terapię integracji sensorycznej”, „psychoterapię”);
  // po nazwie placówki („poradni leczenia uzależnień”) to nazwa placówki
  ev(TREATMENT, {
    reject: (w, o) => titleBefore(w, o) || providerBefore(w, o) || placeBefore(w, o),
  }),
  // „leczy się (psychiatrycznie) (w poradni zdrowia psychicznego)”: czasownik osobowy wskazuje osobę
  ev(
    `${NOT_GENERIC_SUBJECT}${cap('lecz')}(?:ę|y|ył|yła|yłem|yłam)${WS}się(?:${WS}(?:psychiatrycznie|onkologicznie|odwykowo|neurologicznie|kardiologicznie|ambulatoryjnie|szpitalnie|psychologicznie))?(?:${WS}(?:w|we)${WS}${PLACE_MED}|${WS}u${WS}(?:${SPEC_RE}))?`,
    { self: true, reject: impersonalCure },
  ),
  // imiesłów jednoznacznie medyczny po łączniku w liczbie pojedynczej („była hospitalizowana w klinice
  // kardiologii”, „jest dializowany”, „został zaintubowany”); „może być leczona” (przepis) nie ma łącznika osobowego
  ev(
    `(?<=${BE_GAP})(?:hospitalizowan|dializowan|reanimowan|intubowan|zaintubowan|cewnikowan)[ya](?:${WS}(?:w|we|na)${WS}${STAY_PLACE})?(?:${WS}(?:z${WS}powodu|na|w${WS}kierunku)(?:${WS}${EV_OBJ}){1,3})?${PERIOD}`,
    { self: true, subject: true },
  ),
  // imiesłów dwuznaczny („operowany”, „diagnozowany”, „rehabilitowany”, „leczony”, „napromieniowany”: silnik,
  // most, rachunek, teren po żwirowni, rehabilitacja skazanego) tylko z dopowiedzeniem medycznym: przysłówek
  // leczenia, miejsce leczenia, specjalista albo przyczyna z wyrazem medycznym („był operowany na przepuklinę”)
  ev(`(?<=${BE_GAP})${PART_AMBIG}(?:${WS}${MED_ADV}(?:${PART_COMPL})?|${PART_COMPL})`, {
    self: true,
    subject: true,
    reject: (_w, _o, m) => !partMedical(m),
  }),
  // ślad leczenia bez nazwy choroby przy osobie: „jest w trakcie leczenia”, „korzysta z rehabilitacji
  // domowej”, „kontynuuje leczenie”; „Spółka jest w trakcie likwidacji”, „Gmina prowadzi rehabilitację”,
  // „Budynek jest w trakcie rehabilitacji”, „Szpital kontynuuje leczenie pacjentów” zostają
  ev(
    `(?<=${BE_GAP}w${SP8}(?:trakcie|toku)${SP8})(?:(?:leczenia|hospitalizacji)(?:${WS}${TREAT_ADJ}|${NOT_GEN})|(?:diagnostyki|${REHAB})${W14_TAIL})|(?<=${NOT_GENERIC_SUBJECT}${cap('korzyst')}(?:a|am|ał|ała)${SP8}z${SP8})(?:${REHAB}|turnusu${WS}rehabilitacyjnego)(?:${WS}[${LO}]{3,}(?:ej|ego))?|(?<=(?:kontynuuj[eę]|przechodzi|przerwał[${LO}]{0,3})${SP8})leczenie${NOT_GEN}`,
    { self: true, subject: true, reject: fnNotPerson },
  ),
  // dojazd i chodzenie na rehabilitację, kontrole i dokumentacja z poradni nazwanej rodzajem leczenia
  // („kontrole w poradni diabetologicznej”); poradnia psychologiczno-pedagogiczna to szkoła, a nie leczenie
  ev(
    `(?<=(?:chodz|uczęszcz|jeźdz|jeżdż|dojeżdż|dojazd|dowoż|dowoz)[${LO}]{0,5}${SP8}na${SP8})rehabilitacj[eę]${REHAB_MED}|(?<=(?:kontrol|wizyt|konsultacj|dokumentacj)[${LO}]{0,3}${SP8}(?:w|we|z)${SP8})${PLACE_MED}(?!-)`,
  ),
  // bez dopowiedzenia imiesłów mówi o zdrowiu tylko przy człowieku jako podmiocie („Pani Nowak była
  // operowana”, „Syn jest leczony”); „rehabilitowany” bez dopowiedzenia to zwykle rehabilitacja prawna
  ev(`(?<=${BE_GAP})(?:lecz(?:ony|ona)|(?:operowan|zoperowan|diagnozowan|napromieniowan)[ya])`, {
    self: true,
    subject: true,
    reject: (w, o, m, st) =>
      eventSubject(w, st, o, o + m.length, RE_COPULA_TAIL) !== 'person' ||
      agentNotMedical(ahead(w, o + m.length, 60)),
  }),
  // opieka i pomoc specjalisty przy osobie („korzysta z pomocy psychologa szkolnego”, „chodzi do psychiatry”,
  // „jest pod stałą opieką kardiologa”, „pod opieką poradni zdrowia psychicznego”), mityngi AA
  ev(
    `${cap('korzyst')}[${LO}]{1,5}${WS}z${WS}(?:pomocy|opieki|porad|konsultacji|terapii|wsparcia)${WS}(?:${SPEC_RE})(?:${WS}(?:szkolnego|dziecięcego|klinicznego))?|(?:chodzi|chodził[${LO}]{0,3}|uczęszcza[${LO}]{0,3}|jeździ[${LO}]{0,3})${WS}do${WS}(?:${SPEC_RE})|pod${WS}(?:(?:stałą|regularną|ciągłą|specjalistyczną|długotrwałą|stałą${WS}i${WS}regularną)${WS})?opieką${WS}(?:(?:lekarza${WS})?(?:${SPEC_RE})(?:${WS}(?:dziecięcego|szkolnego|klinicznego))?|poradni${WS}(?:zdrowia${WS}psychicznego|leczenia${WS}uzależnień|${TREAT_ADJ})|(?:pielęgniarki|położnej)${WS}(?:środowiskowej|rodzinnej|POZ)|lekarza${WS}(?:rodzinnego|POZ)|(?:zespołu${WS})?hospicjum(?:${WS}domowego)?|PZP)|(?:mityng|spotkani)[${LO}]{0,3}${WS}(?:grupy${WS})?(?:AA|Anonimowych${WS}(?:Alkoholików|Narkomanów|Hazardzistów))${NLA}`,
  ),
  // pobyt w szpitalu, sanatorium, izbie wytrzeźwień, na detoksie; po czasowniku maska obejmuje samo miejsce
  ev(
    `(?:${cap('pobyt')}(?:u|em)?|${cap('pobyci')}e)${WS}(?:w|we|na)${WS}${STAY_PLACE}|(?<=${STAY_VERB}${SP8}${STAY_ADV})(?:w|we|do|na)${WS}${STAY_PLACE}`,
    { reject: stayNotTreatment, subject: true },
  ),
  ev(`(?:po|przy)${WS}wypisie${WS}ze${WS}szpitala|po${WS}(?:wyjściu|powrocie)${WS}ze${WS}szpitala`),
  // zabieg i operacja z dopowiedzeniem medycznym („po operacji biodra”, „po zabiegu usunięcia pęcherzyka
  // żółciowego”) i zabieg nazwany sam („po przeszczepie nerki”, „po amputacji nogi”, „po poronieniu”);
  // „po operacji bankowej”, „po zabiegu usunięcia drzew” nie mają słowa medycznego
  ev(
    `(?:po|przed|w${WS}trakcie|podczas|od${WS}czasu|w${WS}wyniku)${WS}(?:tym${WS}|przebyt(?:ej|ym|ego)${WS}|planowan(?:ej|ym|ego)${WS}|niedawn(?:ej|ym|ego)${WS})?(?:(?:operacji|zabiegu)${WS}${MED_OBJ}|${PROC})${MED_MORE}`,
  ),
  // zabieg po czasowniku osoby („przeszedł zabieg koronarografii”, „przeszła mastektomię”, „miała w lutym
  // zabieg usunięcia macicy”, „ma wszczepiony rozrusznik”)
  ev(
    `(?<=(?:${capAlt(`przeszedł|przeszła|przeszedłem|przeszłam|przejdzie|przechodzi|przebył[${LO}]{0,3}|miał|miała|miałem|miałam|ma|mam|będzie${SP4}miał[${LO}]{0,2}|wykonano${SP4}(?:mu|jej)|przeprowadzono${SP4}(?:mu|jej)`)})${SP8}(?:(?:w|we)${SP4}[${LO}]{3,12}${SP8}|(?:planowo|niedawno|ponownie|wczoraj|dziś|niedawno)${SP8})?)(?:(?:zabieg|operację)${WS}${MED_OBJ}|${PROC})${MED_MORE}|(?<=(?:${capAlt('ma|mam|miał|miała|miałem|miałam')})${SP8})wszczepion[yąe]${WS}${MED_WORD}${MED_MORE}`,
    { subject: true },
  ),
  // zabieg po czasowniku bezosobowym („Panu Nowakowi wykonano koronarografię”, „przeprowadzono angioplastykę”):
  // osoba w celowniku stoi w członie, więc kotwica członu; „W szpitalu wykonano 300 koronarografii” nie ma
  // zabiegu zaraz po czasowniku, a zdanie bez osoby zostaje
  ev(
    `(?<=${NLB}(?:wykonano|przeprowadzono|wszczepiono|założono)${SP8})(?:(?:zabieg|operację)${WS}${MED_OBJ}|${PROC})${MED_MORE}`,
  ),
  // wynik badania obrazowego albo czynnościowego osoby („wynik TK głowy Pana Romana Ula”, „wynik badania
  // echokardiograficznego z 2 października”): zamknięty zbiór badań, kotwica osoby jak przy zdarzeniu;
  // „Pracownia wykonuje badania MR i TK” i cennik nie mają słowa „wynik”
  ev(
    `${cap('wynik')}(?:i|u|ów|iem|ami)?${WS}(?:badani(?:a|u|em)${WS})?(?:RTG|TK|MR|MRI|USG|EKG|EEG|EMG|KTG|ECHO|echa${WS}serca|audiogramu|spirometrii|rezonansu(?:${WS}magnetycznego)?|tomografii(?:${WS}komputerowej)?|echokardiografii|echokardiograficznego|densytometrii|gastroskopii|kolonoskopii|mammografii|holtera)${NLA}(?:${WS}(?:${SIDE}(?:${ANATOMY})|[${LO}]{3,}(?:ego|ej|ych|a|u|y)(?<!(?:mojego|swojego|tego|jego|jej|tej|naszego|naszej|pana|pani)))${NLA}){0,4}`,
  ),
  ev(
    String.raw`(?<=(?:${capAlt('jest|jestem|był|była|byłem|byłam|będzie|będę|jesteś')})${SP8})po${WS}(?:operacji|zabiegu|chemii|przeszczepie|naświetlaniach)(?=${SP0}(?:[,.;:!?)\n]|$)|${SP}(?:i|oraz|a|ale|więc|dlatego)${NLA})`,
  ),
  // stan po zawale albo udarze („po tym zawale”, „od czasu udaru”)
  ev(
    `(?:po|od|przed)${WS}(?:czasu${WS})?(?:tym${WS}|przebytym${WS}|drugim${WS}|ostatnim${WS}|(?!tym|tamtym)[${LO}]{3,}(?:ym|im|ego)${WS})?(?:zawale|zawału|udarze|udaru)(?:${WS}(?:serca|mózgu|(?:niedokrwienn|krwotoczn)(?:ym|ego)(?:${WS}mózgu)?))?`,
  ),
  // endoproteza, także jej wszczepienie i wymiana („po endoprotezie biodra”)
  ev(
    `(?:(?:wszczepieni|wymian)[${LO}]{1,3}${WS})?endoprotez(?:a|y|ę|ą|ie|om|ach)?(?:${WS}stawu)?(?:${WS}(?:biodrow|kolanow|barkow|łokciow|skokow)[${LO}]{1,3}|${WS}(?:biodra|kolana|barku))?`,
    { reject: titleBefore },
  ),
  // ciąża z tygodniem albo miesiącem („w 20. tygodniu ciąży”, „24. tydzień ciąży”), ciąża zagrożona,
  // „spodziewa się dziecka”, termin porodu
  ev(
    String.raw`(?:\d{1,2}\.?|[${LO}]{3,}(?:ym|im))${WS}(?:tydzień|tygodniu|tygodnia|tygodniem|miesiąc|miesiącu|miesiąca|miesiącem)${WS}ciąży|${cap('ciąż')}${AYEA}${WS}(?:zagrożon[${LO}]+|bliźniacz[${LO}]+|wysokiego${WS}ryzyka|pozamaciczn[${LO}]+)|(?:zagrożon|bliźniacz|pozamaciczn)[${LO}]+${WS}ciąż[${LO}]+|(?<=(?:zaszł[${LO}]{1,3}|zajść|zachodzi)${SP8}w${SP8})ciążę|${NOT_GENERIC_SUBJECT}spodziewa(?:ła|m|łam)?${WS}się${WS}dziecka|termin(?:u)?${WS}porodu(?:${WS}(?:wyznaczono${WS})?(?:na|to)${WS}${EV_DATE})?`,
  ),
  // dalsza wzmianka o ciąży w zdaniu z zakrytą już ciążą („24. tydzień ciąży, ciążę prowadzi lekarz”)
  ev(`${cap('ciąż')}${AYEA}`, { afterMask: true }),
  // przyjmowanie insuliny przez osobę („brała insulinę”, „jest na insulinie”)
  ev(
    `(?<=(?:${capAlt(`biorę|bierze|brał[${LO}]{0,3}|brać|przyjmuj[${LO}]{1,3}|przyjmował[${LO}]{0,3}|dostaję|dostaje|dostawał[${LO}]{0,3}|stosuj[${LO}]{1,3}|jest|jestem|był[${LO}]{0,3}`)})${SP8}(?:na${SP8})?)insulin(?:ę|y|ie|ą)(?!${SP}(?:aspart|lispro|glargin|detemir|degludek|glulizyn|ludzk|NPH|izofanow))`,
  ),
  // stan funkcjonalny po czasowniku osoby: sprzęt („porusza się po domu przy balkoniku”, „chodzi o kulach”),
  // karmienie i pomoc w samoobsłudze („wymaga pomocy przy myciu i ubieraniu”); podmiot musi być
  // człowiekiem, a nie zabytkiem czy spółką
  ev(
    `${NOT_GENERIC_SUBJECT}(?:${FN_MOVE})${FN_GAP}(?:${FN_AID})|${NOT_GENERIC_SUBJECT}${FN_NEED}${WS}(?:(?:karmienia|żywienia)${FN_FEED}|(?:${FN_CARE}|(?:opieki|pomocy)${FN_AND}(?:${WS}${FN_OTHER})?)${FN_IN}|tlenoterapii(?:${WS}domowej)?|cewnikowania)`,
    { self: true, subject: true, reject: fnHelp },
  ),
  // codzienna pielęgnacja i nadzór medyczny („syn wymaga codziennej kąpieli i pomocy przy higienie”,
  // „wskazał na konieczność stałego nadzoru pielęgniarskiego”); „Dom zapewnia całodobowy nadzór” zostaje
  ev(
    `${NOT_GENERIC_SUBJECT}${FN_NEED}${WS}codziennej${WS}(?:kąpieli|toalety|pielęgnacji)(?:${WS}(?:i|oraz)${WS}(?:opieki|pomocy)${FN_IN})?` +
      `|(?<=${NLB}(?:konieczność|konieczności|koniecznością|wymaga|wymagał[ao]?|potrzebuje|potrzebował[ao]?)${SP4})(?:stałego|całodobowego|ciągłego|stałej|całodobowej|ciągłej)${WS}(?:nadzoru|opieki)${WS}(?:pielęgniarski(?:ego|ej)|medyczn(?:ego|ej)|lekarski(?:ego|ej))`,
    { self: true, subject: true, reject: fnHelp },
  ),
  // niemożność samoobsługi („nie jest w stanie samodzielnie się ubrać”); z celem albo czasem („chodzić do
  // szkoły”, „siedzieć przy kasie dłużej”) tylko z sygnałem zdrowia obok
  ev(
    `${cap('nie')}${WS}(?:jest${WS}w${WS}stanie|potrafi|może)${WS}samodzielnie${WS}${FN_SELF}(?:(?:${SP0},|${WS}(?:ani|i|oraz))${WS}${FN_SELF})*`,
    { self: true, subject: true, reject: fnTail },
  ),
  // opieka bez czynności samoobsługi i pomoc drugiej osoby w poruszaniu się: tylko z sygnałem zdrowia obok
  // („Po udarze wymaga stałej opieki”); „Dziecko w wieku 2 lat wymaga stałej opieki” zostaje
  ev(
    `${NOT_GENERIC_SUBJECT}${FN_NEED}${WS}(?:${FN_CARE}|(?:opieki|pomocy)${FN_AND}${WS}${FN_OTHER})|${NOT_GENERIC_SUBJECT}(?:${FN_MOVE})${FN_GAP}(?:z${WS}pomocą|przy${WS}pomocy)${WS}${FN_OTHER}`,
    { self: true, subject: true, reject: fnCued },
  ),
  // sprzęt i zabieg przy osobie jako posiadaczu albo pacjencie („ma wyłonioną kolostomię”, „korzysta
  // z pieluchomajtek”, „z cewnikiem”, „jest na tlenoterapii”); ten sam rzeczownik jako towar albo
  // przedmiot pracy („zakup pieluchomajtek”, „dostawa cewników”, „wymienia cewniki”) zostaje
  ev(`${FN_HAVE}(?:${FN_DEV})`, { subject: true, reject: fnDesc }),
  // stan funkcjonalny w opisie osoby: rzeczownik i imiesłów („chodzenie o kulach”, „jest osobą leżącą”,
  // „całkowicie niesamodzielna”, „karmiona przez PEG”, „niewidoma”, „przykuty do łóżka”); kotwica
  // osoby jak przy zdarzeniu.
  // „opieka nad osobą leżącą” bez osoby to rodzaj opieki, a nie fakt o kimś
  ev(
    `(?:${cap('porusz')}(?:anie|ając[${LO}]{1,3})${WS}się|${cap('chodzeni')}e)${FN_GAP}(?:${FN_AID})|${cap('chód')}${WS}(?:o${WS}(?:(?:dwóch|jednej)${WS})?kul(?:ach|i)|(?:z|przy)${WS}(?:balkonikiem|chodzikiem|laską|balkoniku|chodziku))|${cap('korzyst')}[${LO}]{1,4}${WS}z${WS}(?:wózka${WS}inwalidzkiego|balkonika|chodzika|kul${WS}łokciowych)` +
      `|(?<!nad${SP4})(?:osob[aąę]|podopieczn[${LO}]{1,3})${WS}(?:${FN_DEG}${WS})?(?:leżąc|niesamodzieln)(?:a|ą|y|ym)${FN_SCOPE}${FN_POS}|(?<=${COPULA}${SP8}(?:[${LO}]{3,12}${SP8})?)leżąc[ya]${FN_POS}|${FN_DEG}${WS}niesamodzieln[${LO}]{1,3}${FN_SCOPE}${FN_POS}|obłożnie${WS}chor[${LO}]{1,3}|przykut(?:y|a|ą|ego|ej)${WS}do${WS}(?:łóżka|wózka)` +
      `|(?:${cap('karmi')}|${cap('żywi')})(?:on[yaeą]|eni(?:e|a|u|em))${FN_FEED}` +
      `|(?:niewidom|niedowidząc|słabowidząc|niesłysząc|niedosłysząc)(?:y|a|ą|ego|ej|emu|ym)|${cap('nie')}${WS}kontroluje${WS}potrzeb${WS}fizjologicznych` +
      `|(?:znacznie${WS})?ograniczon(?:a|ej|ą)${WS}(?:możliwoś(?:ć|ci|cią)|zdolnoś(?:ć|ci|cią)${WS}do)${WS}${SELF_CARE}`,
    { subject: true, reject: fnDesc },
  ),
  // skala Barthel z wynikiem przy osobie („35 pkt w skali Barthel”, „w skali Barthela uzyskał 30 pkt”)
  ev(
    `\\d{1,3}${WS}${FN_PKT}${WS}(?:w|wg)${WS}skali${WS}Barthel(?:a)?|(?:(?:w|wg)${WS})?skal[aięą]${WS}Barthel(?:a)?(?:${SP0}(?:[-–:]${SP0})?|(?:${WS}[${LO}]{2,12}(?:ł|ła|ło)|${WS}wynosi){1,2}${WS})\\d{1,3}(?![-–]\\d)(?:${WS}${FN_PKT})?`,
    { subject: true, reject: fnGeneric },
  ),
  // niesamodzielność po łączniku i to, czego osoba nie robi („jest niesamodzielna.”, „nie mówi i nie chodzi”,
  // „nie wstaje z łóżka”): na końcu członu albo z sygnałem zdrowia obok, bo „nie chodzi na zebrania”,
  // „nie wstaje z łóżka przed dziesiątą” i „niesamodzielna przy obsłudze klienta” nie mówią o zdrowiu
  ev(
    `(?<=${COPULA}${SP8}(?:[${LO}]{3,12}${SP8})?)niesamodzieln[ya]${FN_SCOPE}${FN_POS}|${FN_NOT}(?:(?:${SP0},|${WS}i)${WS}${FN_NOT})+|${cap('nie')}${WS}(?:chodzi|siedzi|porusza${WS}się)${WS}samodzielnie|${cap('nie')}${WS}(?:komunikuje${WS}się${WS}werbalnie|wstaje${WS}z${WS}łóżka)`,
    { subject: true, reject: fnTail },
  ),
  // wzrok, słuch i orientacja osoby z dopełnieniem z zamkniętej listy („nie widzi na prawe oko”, „lewym
  // widzi tylko kontury”, „słabo słyszy”, „nie orientuje się w czasie”, „nie rozpoznaje osób z rodziny”);
  // „nie widzi podstaw”, „nie orientuje się w przepisach” i „nie rozpoznaje sprawcy” zostają
  ev(
    `${cap('nie')}${WS}(?:widzi|słyszy)${WS}na${WS}(?:(?:praw|lew|jedn)[eo]${WS})?(?:oko|ucho|oczy|uszy)|(?:(?:lew|praw)ym${WS}(?:okiem|uchem)${WS})?(?:widzi|słyszy)${WS}(?:tylko|jedynie)${WS}(?:kontury|cienie|zarysy|kształty|plamy|światło)` +
      `|(?:(?:bardzo${WS})?(?:słabo|źle)|coraz${WS}gorzej)${WS}(?:słyszy|widzi)(?=${SP0}(?:[,.;:!?)]|$)|${WS}(?:i|oraz|a|ale|lub|na${WS}(?:(?:praw|lew|jedn|ob)[eoa]${WS})?(?:oko|ucho|oczy|uszy)|bez${WS}(?:okularów|aparatu)|z${WS}(?:daleka|bliska)|nawet|już|od)${NLA})|niedo(?:widzi|słyszy)` +
      `|${cap('nie')}${WS}orientuje${WS}się${WS}w${WS}(?:czasie|miejscu|otoczeniu|sytuacji)(?:${WS}i${WS}(?:czasie|miejscu|otoczeniu|sytuacji))?(?!${WS}(?!(?:i|oraz|ani|a|ale|lub|już|od|nawet)${NLA})[${LO}])|${cap('nie')}${WS}rozpoznaje${WS}(?:osób${WS}z${WS}rodziny|członków${WS}rodziny|bliskich|najbliższych|domowników)|myli${WS}dzień${WS}z${WS}nocą` +
      `|kontakt${WS}(?:słowny|logiczny|werbalny)${WS}(?:(?:b\\.|bardzo|znacznie|mocno)${WS})?(?:ograniczony|utrudniony)(?!${WS}z${NLA})`,
    { reject: fnDesc },
  ),
  // Pisma dwujęzyczne: te same zdarzenia po angielsku, z kotwicą osoby w zdaniu angielskim (enAnchor).
  ...EN_EVENTS,
];

/** Statystyka: „według danych GUS co trzeci pracownik…”, „odsetek”, „średnio”, „wydano 412 orzeczeń” (procent zostaje, bo stoi też w liście płac). */
const RE_STATS = nb(
  `(?:według${SP}danych|dan(?:e|ych)${SP}(?:GUS|ZUS|NFZ|PFRON)|statystyk${L}|odset(?:ek|ka|ku)|średnio|przeciętnie|\\d+${SP}orzeczeń)${NLA}`,
  'i',
);
/**
 * Kotwica zdarzenia. Osoba musi być tą, której zdarzenie dotyczy, i stać przy frazie, a nie gdziekolwiek
 * w zdaniu:
 * - osoba z nazwy w członie z frazą („Pan Nowak ma prawo do zasiłku chorobowego”) albo zaraz po niej
 *   w dopełniaczu („zwolnienie lekarskie Pana Nowaka”) wystarcza nawet w zdaniu z przepisem;
 * - osoba z nazwy albo pierwsza osoba w tym samym zdaniu podrzędnym wystarcza, gdy człon z frazą nie
 *   jest przepisem; „Pani Nowak, kierownik działu kadr, przypomina, że zwolnienie lekarskie należy…”
 *   ma urzędnika w innym zdaniu niż frazę, a „Mam przyjemność poinformować, że…” to autor pisma;
 * - urzędnik i świadczeniodawca nie są kotwicą: funkcja we wtrąceniu („Pan Nowak, wójt gminy,”), tytuł
 *   lekarza („Dr Anna Kowalska”) i czasownik usługi przed frazą („zajmuje się leczeniem”, „ufundował
 *   pobyt”, „wydaję orzeczenia”); grupa po frazie („dla samotnych mieszkańców”, „dzieci”) też nie;
 * - czasownik osobowy, rola, krewny, zaimek i karta pacjenta tylko w zdaniu, które nie jest przepisem,
 *   pouczeniem, warunkiem, statystyką ani pytaniem formularza, i nie w członie z orzeczeniem
 *   w liczbie mnogiej („Pracownicy obsługują…”).
 */
/** Imię albo zdrobnienie na początku członu z frazą („Ola ma cukrzycę”): podmiot zdania to konkretna osoba. */
const RE_CLAUSE_LEAD_NAME = new RegExp(`^[ \t„"(]*([${UP}][${LO}]{2,})${NLA}`);
const DIMINUTIVES = new Set(Object.values(FIRST_NAME_DIMINUTIVES).flat());
const isLeadName = (w: string): boolean =>
  isGivenName(w) || isFirstNameLike(w) || DIMINUTIVES.has(w.toLowerCase());
/**
 * „Strony” zaraz za frazą w dopełniaczu to strona postępowania, której dotyczy fraza („z uwagi na
 * nerwicę strony”). Podmiot w liczbie mnogiej z orzeczeniem w czasie przeszłym albo przyszłym („w związku
 * z COVID-19 strony zawarły aneks”, „strony nie doszły do porozumienia”, „strony ustalą nowy termin”)
 * to obie strony umowy lub sporu. Czas teraźniejszy („strony postanawiają”) odrzuca wcześniej
 * RE_PLURAL_VERB, a rzeczownik na „-oły” („do szkoły”) nie jest orzeczeniem. Mianownik „strona” zaraz
 * za frazą bywa stroną umowy („w związku z COVID-19 strona zamawiająca przedłużyła termin”).
 * Orzeczenie męskoosobowe na „-li” zgadza się z „strony” tylko przez drugi człon podmiotu po spójniku
 * („strony i ich pełnomocnicy się nie stawili”, „strony oraz świadkowie się nie stawili”); tak samo
 * czas teraźniejszy i przyszły za takim szeregiem („strony i ich pełnomocnicy stawią się”, „są
 * zobowiązani”). Wyraz przed orzeczeniem na „-ą” nie jest przyimkiem („i jej syna z matką” to narzędnik).
 */
const RE_PARTY_AFTER = new RegExp(`^${SP0}strony${NLA}`, 'i');
/** Odstęp w podmiocie „strony …”, także złamanie wiersza przed ciągiem zdania („strony⏎zawarły aneks”). */
const PARTY_SP = '(?:[ \\t]{1,4}|[ \\t]*\\r?\\n[ \\t]*)';
const RE_PARTIES_SUBJECT = new RegExp(
  `^${SP0}strony(?:(?:${PARTY_SP}[${LO}]{1,20}){0,3}${PARTY_SP}[${LO}]{1,20}(?<!o)ły(?:by)?|(?:${PARTY_SP}[${LO}]{2,20})?${PARTY_SP}[${LO}]{2,20}ą|${PARTY_SP}(?:i|oraz|lub|albo|ani|a${SP4}także)(?:${PARTY_SP}[${LO}]{1,20}){0,3}${PARTY_SP}(?!(?:z|ze|przed|pod|nad|za|między|wraz)${NLA})[${LO}]{1,20}${PARTY_SP}(?:(?!(?:chwili|skali|fali|sali|roli|soli|woli|niedzieli)${NLA})[${LO}]{1,20}li(?:by)?|[${LO}]{1,20}ą))${NLA}`,
  'i',
);
function eventAnchor(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
  self = false,
): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  const s0 = Math.max(starts[sentenceIndex(starts, from)], from - SPAN);
  const f = from - s0;
  const t = to - s0;
  // osoba wskazana za frazą w statystyce („…, w tym wobec rodziny Pani Lis”): fakt o niej mimo liczebnika
  const member = namedMember(sentence.slice(f));
  if (
    isGenericRule(sentence) ||
    (!member && (populationSubject(text, starts, from) || populationAfter(text, to))) ||
    mtest(RE_QUESTION, sentence)
  )
    return false;
  if (
    mtest(RE_GENERIC_RULE, sentence) &&
    !mtest(RE_PERSON_CS, sentence) &&
    namePairAt(sentence) < 0 &&
    !mtest(RE_POSSESSIVE, sentence)
  )
    return false;
  const after = sentence.slice(t);
  const named = namedAt(text, from, sentence);
  const owner = named.some(([a]) => a >= t && a <= t + 3);
  const [ca, cb] = boundsAt(sentence, f, t, RE_CLAUSE_BREAK);
  const [sa, sb] = boundsAt(sentence, f, t, RE_SUB_BREAK);
  if (!mtest(RE_OWNER_AFTER, after.slice(0, 40)) && providerRel(sentence.slice(sa, f)))
    return false;
  const tight = owner || spanIn(named, ca, cb) || mtest(RE_NAMED, sentence.slice(ca, cb));
  if (tight) return true;
  if (!self && mtest(RE_GROUP_AFTER, after)) return false;
  const sub = spanIn(named, sa, sb) || firstPersonIn(sentence, sa, sb, f) || namedIn(sentence);
  const rule = (a: number, b: number): boolean =>
    mtest(RE_NORMATIVE, sentence.slice(a, b).replace(RE_LEGAL_BASIS, ' '));
  if (sub && !rule(ca, cb)) return true;
  // Osoba dziedziczona z innego zdania (podmiot przed „który”, przed „że”) tylko poza przepisem:
  // „pracownik, który przedstawi zwolnienie lekarskie, zachowuje prawo do wynagrodzenia” to reguła.
  // Konkretna osoba w zdaniu (imię, osoba z nazwy) zawęża słowo normy do członu z frazą: „Ola ma
  // cukrzycę, więc nie powinna biegać” to fakt o Oli i wniosek z niego, a nie przepis.
  const lead = RE_CLAUSE_LEAD_NAME.exec(sentence.slice(ca, f))?.[1];
  const concrete = named.length > 0 || (lead !== undefined && isLeadName(lead));
  const sentenceRule = concrete ? rule(ca, cb) : rule(0, sentence.length);
  if (
    !sentenceRule &&
    (antecedentPerson(sentence, named, sa) ||
      (sa > 0 && mainSubjectPerson(text, starts, from, to, sentence, sa)))
  )
    return true;
  if (
    sentenceRule ||
    (!member && mtest(RE_STATS, sentence)) ||
    mtest(RE_IF, sentenceHead(text, starts, from))
  )
    return false;
  if (member) return true;
  const { head, clause, tail } = clauseAt(sentence, f, t);
  if (mtest(RE_PLURAL_VERB, head) || mtest(RE_PLURAL_VERB, tail)) return false;
  // Słowo reguły w członie z frazą („może zostać skierowana na leczenie”) wygrywa nawet z czasownikiem osoby.
  if (mtest(RE_NORMATIVE_WEAK, head) || mtest(RE_NORMATIVE_WEAK, tail)) return false;
  if (self) return true;
  if (weakNormative(sentence, f, t)) return false;
  // Zakryta już dana o zdrowiu w tym samym zdaniu („przebywa na zwolnieniu po zabiegu…”) mówi o tej samej osobie.
  if (sentence.includes(mask) || isPatientCard(text)) return true;
  if (fieldValue(text, from) && (isPersonForm(text) || hasPerson(personWindow(text, from, to))))
    return true;
  // zalecenia w druku z wypełnionym polem osoby („Imię i nazwisko ucznia: …”, a niżej „Zalecenia dla
  // rodzica” i „…, kontynuacja leczenia psychiatrycznego”): sekcja dotyczy osoby z druku
  if (adviceForPerson(text, from)) return true;
  // Rola, krewny i zaimek w tym samym zdaniu podrzędnym, bez samej frazy („Radna zwróciła uwagę, że…”).
  // „Strony” zaraz za frazą sprawdzane bez części sprzed niej: po wycięciu frazy przyimek staje przed
  // „strony” („z uwagi na nerwicę strony”, „w związku z nerwicą strony”) i wygląda jak „ze strony”.
  const subTail = sentence.slice(t, sb);
  const subText = `${sentence.slice(sa, f)} ${subTail}`;
  if (
    mtest(RE_EV_PERSON, subText) ||
    // „świadczeniobiorcy” (grupa albo osoba) rozstrzygany po miejscu w tekście
    benefPersonIn(text, s0 + sa, s0 + f) ||
    benefPersonIn(text, s0 + t, s0 + sb) ||
    (mtest(RE_PARTY_AFTER, subTail) &&
      mtest(RE_EV_PERSON, subTail) &&
      // zdanie złamane końcem wiersza ciągnie się w następnym („strony⏎zawarły aneks”)
      !mtest(
        RE_PARTIES_SUBJECT,
        sb < sentence.length ? subTail : text.slice(s0 + t, s0 + t + 160),
      )) ||
    mtest(RE_PERSON_THIRD, subText) ||
    mtest(RE_EV_PRONOUN, clause)
  )
    return true;
  return continuesPerson(text, starts, from, to, sentence.slice(sa, f));
}
/** Wartość pola formularza: „Etykieta:” na początku wiersza przed frazą („03. Orzeczenie: …”, „Rozpoznanie: …”). */
const RE_FIELD_BEFORE = new RegExp(
  `(?:^|\\n)${SP0}(?:\\d{1,2}[.)]${SP0})?[${LETTER}][${LETTER} \\t./-]{1,40}:${SP0}$`,
);
const RE_TOPIC_LABEL = new RegExp(
  `(?:^|\\n)${SP0}(?:\\d{1,2}[.)]${SP0})?(?:temat|tytuł|przedmiot|nazwa|cel|zakres|opis|program|szkoleni|kurs|zadani|projekt|kategori|dziedzin|obszar|specjalizacj|rodzaj|usług|oferta|ofert)[${LETTER} \\t./-]{0,40}:${SP0}$`,
  'i',
);
const fieldValue = (text: string, from: number): boolean => {
  const before = lookBack(text, from, 60);
  return mtest(RE_FIELD_BEFORE, before) && !mtest(RE_TOPIC_LABEL, before);
};
/**
 * Podstawa prawna rozstrzygnięcia w konkretnej sprawie („na podstawie art. 26 ustawy o wychowaniu
 * w trzeźwości…”, „w trybie ustawy o ochronie zdrowia psychicznego”): cytat przepisu, a nie zdanie
 * normatywne, więc nie zasłania osoby z nazwy w tym samym zdaniu.
 */
const RE_LEGAL_BASIS = nb(
  `(?:na${SP}podstawie|w${SP}trybie|w${SP}myśl|(?:przewidzian|określon|wskazan|uregulowan)[${LO}]{0,3}${SP}w|o${SP}(?:którym|której|których)${SP}mowa${SP}w)${SP}(?:art\\.${SP0}\\d+[a-z]?(?:${SP}(?:ust|pkt|§)\\.?${SP0}\\d+[a-z]?)*${SP})?(?:(?:ustaw|kodeks|rozporządzeni)[${LO}]*|(?:kk|kpk|kpc|kc|kp|kkw)${NLA})`,
  'gi',
);
/**
 * Zdanie podrzędne bez własnego podmiotu („że „pije za dużo” i dwa razy trafił…”) dziedziczy podmiot
 * zdania głównego, gdy ten jest człowiekiem w roli innej niż urzędowa („Konkubent przyznał, że…”).
 */
function mainSubjectPerson(
  text: string,
  starts: number[],
  from: number,
  to: number,
  sentence: string,
  sa: number,
): boolean {
  if (!mtest(RE_REPORT_BREAK, lookBack(sentence, sa, 12))) return false;
  if (!mtest(RE_EVENT_VERB_TAIL, lookBack(text, from, 60))) return false;
  const kind = eventSubject(text, starts, from, to);
  if (kind !== 'verb') return false;
  const [, mainEnd] = boundsAt(sentence, 0, 0, RE_SUB_BREAK);
  const main = sentence.slice(0, Math.min(mainEnd, sa));
  return (
    subjectKind(main) === 'person' &&
    !mtest(RE_FUNCTION_IN_HEAD, main) &&
    !mtest(RE_CLINICIAN_START, main)
  );
}
const RE_EVENT_VERB_TAIL = nb(
  `(?:${STAY_VERB}|przeszedł|przeszła|przeszedłem|przeszłam|przechodzi|przebył[${LO}]{0,3}|ma|mam|miał[${LO}]{0,3}|jest|jestem|był[${LO}]{0,3}|będzie|otrzymał[${LO}]{0,3}|dostał[${LO}]{0,3}|korzysta|korzystał[${LO}]{0,3}|uczęszcza[${LO}]{0,3}|podj(?:ął|ęła)|przerwał[${LO}]{0,3}|kontynuuje|zakończył[${LO}]{0,3}|rozpocz(?:ął|ęła))${SP8}${STAY_ADV}(?:(?:na|po|w|we|do|z)${SP8})?$`,
  'i',
);
const RE_REPORT_BREAK = nb(`(?:że|iż|bo|ponieważ|gdyż)${SP0}$`, 'i');
const RE_CLINICIAN_START = /^[ \t"„(]*(?:dr|lek|prof|doc)\.?[ \t]/i;
const RE_POSSESSIVE = nb(
  `(?:mój|moja|moje|mojego|mojej|nasz|nasza|jego|jej)${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Zdanie względne mówi o osobie tuż przed „który”, „która” („córka stron, Oliwia Kaczor, która korzysta
 * z pomocy psychologa szkolnego”, „syn, który od roku leczy się…”).
 */
const RE_REL_PRONOUN = nl(`któr${L}${SP0}$`, 'i');
const RE_ANTECEDENT_ROLE = new RegExp(
  `(?:${PERSON_THIRD.join('|')}|córk[${LO}]*|syn[${LO}]*|stron[${LO}]*|uczestni[${LO}]*)${SP0}(?:,${SP0})?$`,
  'i',
);
function antecedentPerson(sentence: string, named: [number, number][], sa: number): boolean {
  const before = sentence.slice(0, sa);
  if (!mtest(RE_REL_PRONOUN, before)) return false;
  const rel = before.search(RE_REL_PRONOUN);
  return (
    named.some(([, b]) => b <= rel && b >= rel - 4) ||
    mtest(RE_ANTECEDENT_ROLE, lookBack(before, rel, 40))
  );
}
/**
 * Dalsza wzmianka: zdanie bez własnego podmiotu ciągnie wątek osoby z poprzedniego zdania („Matka
 * wnioskodawczyni, Halina Pietrzak, mieszka… Pomaga przy odbiorze dzieci, choć sama porusza się o kulach
 * po endoprotezie biodra”, „Komisja skierowała Mirosława Kaczora na badanie. Po otrzymaniu opinii wniosek
 * o zobowiązanie do leczenia odwykowego…”). Fraza na początku zdania („Absencja chorobowa w spółce
 * wzrosła”) jest jego podmiotem i tematem, więc nie ciągnie osoby z poprzedniego zdania.
 */
function continuesPerson(
  text: string,
  starts: number[],
  from: number,
  to: number,
  head: string,
): boolean {
  if (!/[\p{L}\d]/u.test(head)) return false;
  const kind = eventSubject(text, starts, from, to);
  if (kind !== 'verb' && kind !== 'name') return false;
  const i = sentenceIndex(starts, from);
  if (i === 0) return false;
  // Początek akapitu szukany tylko w oknie SPAN: dalszy i tak odcina Math.max niżej, a szukanie
  // w całym tekście bez końca wiersza przy każdym trafieniu dawało czas kwadratowy.
  const lo = Math.max(0, starts[i] - SPAN);
  const para = lo + text.slice(lo, starts[i]).lastIndexOf('\n', starts[i] - 2 - lo) + 1;
  const p0 = Math.max(Math.min(para, starts[i - 1]), starts[i] - SPAN);
  const prev = text.slice(p0, starts[i]);
  return (
    patientNamed(prev).length > 0 || mtest(RE_PERSON_THIRD, prev) || evPersonIn(text, p0, starts[i])
  );
}
/** Leczenie przewlekłe z listy fraz: kotwica medyczna jak przy chorobie albo osoba jak przy zdarzeniu. */
function eventOrMedical(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  return (
    medicalAnchored(text, starts, from, to, mask) ||
    eventAnchor(text, starts, from, to, mask, selfFrame(text, from))
  );
}

/**
 * Opcja formularza bez zaznaczenia („[ ] dziecko z orzeczeniem o niepełnosprawności”) to treść druku,
 * a nie fakt o osobie; zaznaczona („[X] …”) już tak. Liczy się ostatnie pole wyboru przed frazą w wierszu.
 */
const RE_LAST_BOX = /(\[[ \t]?\]|\[[xX✓✔]\]|[☐□☒☑])[^[\]☐□☒☑\n]*$/;
function uncheckedOption(whole: string, offset: number): boolean {
  // Najwyżej 200 znaków wstecz: długi wiersz bez końca nie może dać czasu kwadratowego.
  const seg = lookBack(whole, offset, 200);
  const box = RE_LAST_BOX.exec(seg.slice(seg.lastIndexOf('\n') + 1));
  return !!box && /^(?:\[[ \t]?\]|[☐□])$/.test(box[1]);
}
/** Karta pacjenta („Pacjent:” w wierszu) sprawdzana raz na tekst, a nie przy każdym trafieniu. */
let cardText = '';
let cardValue = false;
function isPatientCard(text: string): boolean {
  if (text !== cardText) {
    cardText = text;
    cardValue = mtest(RE_CARD_PATIENT, text);
  }
  return cardValue;
}

/** Pole osoby z wartością („Imię i nazwisko ucznia: …”, „PESEL: …”); pusty druk („Imię i nazwisko: ____”) nie. */
const RE_FILLED_PERSON =
  /(?:^|\n)[ \t]*(?:PESEL|imię[ \t]+i[ \t]+nazwisko|nazwisko[ \t]+i[ \t]+imię)[^\n:]{0,30}:[ \t]*[^\s_.…]/i;
/** Nagłówek sekcji zaleceń w wierszu nad frazą (do trzech wierszy wyżej), fraza w tej samej sekcji.
 *  Dopowiedzenie po „zalecenia” kończy się znakiem innym niż odstęp, więc długi odstęp nie dzieli się
 *  między nie a następne „[ \t]*”. */
const RE_ADVICE_ABOVE =
  /(?:^|\n)[ \t]*(?:\d{1,2}[.)][ \t]*)?zaleceni[ae](?:[ \t]+[^\n:]{0,39}[^\n: \t])?[ \t]*(?::[ \t]*)?\n(?:[^\n]+\n){0,3}[^\n]*$/i;
let filledText = '';
let filledValue = false;
function adviceForPerson(text: string, from: number): boolean {
  if (text !== filledText) {
    filledText = text;
    filledValue = mtest(RE_FILLED_PERSON, text);
  }
  return filledValue && mtest(RE_ADVICE_ABOVE, lookBack(text, from, 600));
}

/** Druk z polem osoby („PESEL:”, „Imię i nazwisko:”) sprawdzany raz na tekst. */
let formText = '';
let formValue = false;
function isPersonForm(text: string): boolean {
  if (text !== formText) {
    formText = text;
    formValue = mtest(RE_CARD_PERSON, text);
  }
  return formValue;
}

const RE_PREP_START = /^(?:po|w|we|na)[ \t]/i;
/** Łącznik przed frazą z przyimkiem, także z czasem między nimi („jest dwa tygodnie po operacji”). */
const RE_COPULA_BEFORE = nb(
  `(?:${BE}|będzie|będę|jesteś)${SP4}(?:[${LO}\\d]{1,12}${SP4}(?:dni|dzień|tydzień|tygodni|tygodnie|miesiąc|miesiące|miesięcy|rok|lata|lat)${SP4})?$`,
  'i',
);

/**
 * Jeden przebieg listy zdarzeń: każde trafienie z kotwicą osoby dostaje maskę typu `type`. Wspólny
 * dla zdarzeń zdrowotnych i danych szczególnych (passes/sensitive.ts), które mają te same strażniki.
 */
function maskEventList(
  ctx: RedactCtx,
  events: readonly HealthEvent[],
  type: PiiType,
  mask: string,
  index: LiteralIndex | null,
): void {
  for (const e of events) {
    ctx.text = replacePhrase(
      ctx.text,
      e.re,
      (m: string, ...args: unknown[]) => {
        const offset = args[args.length - 2] as number;
        const whole = args[args.length - 1] as string;
        const starts = sentenceStarts(whole);
        if ((!e.proper && inProperName(whole, offset, m)) || genericBefore(whole, offset)) return m;
        if (uncheckedOption(whole, offset) || e.reject?.(whole, offset, m, starts, mask)) return m;
        const to = offset + m.length;
        if (e.en) return enAnchor(whole, starts, offset, to) ? ctx.hit(type) : m;
        if (
          (!e.noTopic && topicBefore(whole, offset, m)) ||
          (e.subject && thingSubject(whole, offset, m, starts))
        )
          return m;
        if (e.afterMask && !sentenceAt(whole, starts, offset, to).includes(mask)) return m;
        if (
          e.doc &&
          docConcrete(m, sentenceAt(whole, starts, offset, to), whole.slice(to, to + 60))
        )
          return ctx.hit(type);
        if (e.docItem && docItem(ctx, whole, offset, sentenceAt(whole, starts, offset, to)))
          return ctx.hit(type);
        if (
          e.accept?.(sentenceAt(whole, starts, offset, to), whole, offset, m) &&
          !isGenericRule(sentenceAt(whole, starts, offset, to))
        )
          return ctx.hit(type);
        const self =
          e.self ||
          selfFrame(whole, offset) ||
          (mtest(RE_PREP_START, m) && mtest(RE_COPULA_BEFORE, lookBack(whole, offset, 44)));
        if (!e.citations)
          return eventAnchor(whole, starts, offset, to, mask, self) ? ctx.hit(type) : m;
        const bare = withoutCitations(whole);
        // początki zdań z tekstu z cytatami: te same pozycje, a pamięć sentenceStarts zostaje przy tym tekście
        return eventAnchor(bare, starts, offset, to, mask, self) ? ctx.hit(type) : m;
      },
      index,
    );
  }
}

/**
 * Cytat przepisu w zdaniu o konkretnej osobie („na podstawie art. 207 § 1 kk w zw. z art. 11 § 3 kk
 * wymierza mu karę”, „skazany za przestępstwo z art. 178a § 1 kk”) zastąpiony odstępami tej samej
 * długości: wyrok i uzasadnienie cytują przepis przy każdym rozstrzygnięciu, a to nie czyni zdania
 * przepisem. Pozycje w tekście się nie zmieniają. Wynik zapamiętany dla ostatniego tekstu (jedno
 * przeszukanie wzorca podaje do kotwicy wciąż ten sam tekst).
 */
const RE_CITATION = new RegExp(
  String.raw`(?:${NOT_LETTER_BEFORE}(?:w${SP}(?:zw|zb)\.${SP}z${SP})?art\.${SP0}\d+[a-z]?(?:${SP0}(?:§|ust\.|pkt|lit\.)${SP0}\d+[a-z]?)*(?:${SP}(?:kk|kpk|kw|kks|kc|kpc|kro|kp|kkw|k\.k\.|k\.p\.k\.)${NLA}|${SP}(?:ustawy|kodeksu|Kodeksu|rozporządzenia)(?:${SP}[${LO}]+){0,3})?|§${SP0}\d+)`,
  'g',
);
let citationText: string | null = null;
let citationValue = '';
function withoutCitations(text: string): string {
  if (text !== citationText) {
    citationText = text;
    citationValue = text.replace(RE_CITATION, (c: string) => ' '.repeat(c.length));
  }
  return citationValue;
}

/** Zdarzenie innej kategorii danych z tymi samymi strażnikami co zdarzenie zdrowotne (passes/sensitive.ts). */
export type AnchoredEvent = HealthEvent;
/** Wzorzec zdarzenia od granicy wyrazu do granicy wyrazu, z flagą g (jak zdarzenia zdrowotne). */
export const anchoredEvent = (src: string, opts: Omit<HealthEvent, 're'> = {}): HealthEvent =>
  ev(src, opts);
/**
 * Zdarzenia z listy przy konkretnej osobie (kotwica jak przy zdarzeniu zdrowotnym: osoba w członie,
 * czasownik osoby, bez przepisu, statystyki, warunku i pytania) dostają maskę typu `type`.
 */
export function maskAnchoredEvents(
  ctx: RedactCtx,
  events: readonly HealthEvent[],
  type: PiiType,
): void {
  clearMemo();
  try {
    healthInput = ctx.text;
    tableRows = ctx.tablePersonRows;
    maskEventList(ctx, events, type, ctx.M[type], null);
  } finally {
    clearMemo();
  }
}

/** Jeden przebieg zdarzeń zdrowotnych (w punkcie stałym razem z frazami). */
function maskEventsOnce(ctx: RedactCtx, mask: string): void {
  maskEventList(ctx, EVENTS, 'ZDROWIE', mask, phraseIndex());
  // „rehabilitacja po [zabiegu]”, „leczenie po [udarze]”: rzeczownik przed zakrytym zdarzeniem wchodzi do maski;
  // „[wskazanie opieki] w związku ze [stanem]” to jedna fraza orzeczenia, tak samo „[w szpitalu] po endoprotezoplastyce”
  // i „trzech cyklach [chemioterapii]”
  const M = escapeRe(mask);
  ctx.text = replaceTracked(
    ctx.text,
    nb(
      `(?:${cap('rehabilitacj')}[aięą]|${cap('lecz')}(?:enie|enia|eniu|eniem))${WS}po${WS}${M}|${M}${WS}(?:w${WS}związku${WS}ze?${WS}${M}|po${WS}${PROC}${MED_MORE})|${NLB}(?:(?:\\d{1,2}|dwóch|[${LO}]{3,}(?:ech|iu|ku|stu))${WS})?(?:cykl|seri|sesj|kurs)(?:ach|ów|i|u)${WS}${M}`,
      'g',
    ),
    () => mask,
    phraseIndex(),
    followEdits,
  );
}

/* ── Okno kontekstu ── */

/** Początki zdań w tekście: po nowym wierszu albo po [.!?] i odstępie przed wielką literą. */
let startsText: string | null = null;
let startsValue: number[] = [];
function sentenceStarts(text: string): number[] {
  // ten sam tekst między przebiegami (nic nie zamaskowano) nie wymaga ponownego liczenia; tablica tylko do odczytu
  // Ten sam tekst bywa innym obiektem (replace przekazuje spłaszczoną kopię): po równej treści
  // zapamiętany zostaje nowy obiekt, więc kolejne pytania rozstrzyga porównanie tożsamości.
  if (text === startsText) {
    startsText = text;
    return startsValue;
  }
  startsText = text;
  startsValue = sentenceStartsOf(text);
  return startsValue;
}
/**
 * Po podmianie w tekście, dla którego znane są początki zdań: początki przeliczone tylko w okolicy
 * zmian (updateSentenceStarts), więc następne zapytanie o nowy tekst nie przeszukuje go od nowa.
 */
function followEdits(oldText: string, newText: string, edits: readonly Edit[]): void {
  if (startsText === null || startsText !== oldText) return;
  startsValue = updateSentenceStarts(startsValue, newText, edits);
  startsText = newText;
}

/** Indeks zdania, w którym leży pozycja (wyszukiwanie binarne). */
function sentenceIndex(starts: number[], pos: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Zdanie z trafieniem i zdania obok, przycięte do SPAN znaków z każdej strony (długie wiersze
 * bez kropek nie robią z okna całego tekstu). Samo trafienie jest zastąpione spacjami, więc
 * fraza nie jest własną kotwicą („uraz kolana” nie kotwiczy się słowem „uraz”).
 */
function windowAt(text: string, starts: number[], from: number, to: number): string {
  const i = sentenceIndex(starts, from);
  const a = Math.max(starts[Math.max(0, i - 1)], from - SPAN);
  const b = Math.min(i + 2 < starts.length ? starts[i + 2] : text.length, to + SPAN);
  return `${text.slice(a, from)}${' '.repeat(Math.min(to - from, 50))}${text.slice(to, b)}`;
}

/** Samo zdanie z trafieniem, z trafieniem zastąpionym spacjami (jak w windowAt). */
function sentenceWindowAt(text: string, starts: number[], from: number, to: number): string {
  const i = sentenceIndex(starts, from);
  const a = Math.max(starts[i], from - SPAN);
  const b = Math.min(i + 1 < starts.length ? starts[i + 1] : text.length, to + SPAN);
  return `${text.slice(a, from)}${' '.repeat(Math.min(to - from, 50))}${text.slice(to, b)}`;
}

/** Samo zdanie z trafieniem (do sprawdzenia ceny przy leku). */
function sentenceAt(text: string, starts: number[], from: number, to: number): string {
  const i = sentenceIndex(starts, from);
  const a = Math.max(starts[i], from - SPAN);
  const b = Math.min(i + 1 < starts.length ? starts[i + 1] : text.length, to + SPAN);
  return text.slice(a, b);
}

/** Szersze okno do szukania osoby: SPAN znaków w obie strony bez względu na granice zdań i wierszy. */
function personWindow(text: string, from: number, to: number): string {
  return `${text.slice(Math.max(0, from - SPAN), from)} ${text.slice(to, to + SPAN)}`;
}

/** Tekst na wejściu przebiegu zdrowia (przed jego maskami), do sprawdzenia, czy dana nazwa została już zakryta. */
let healthInput = '';
/**
 * Ta sama nazwa (temat najdłuższego wyrazu, bez dwóch liter końcówki: „depresję” i „depresja”) była
 * w tekście wejściowym częściej niż teraz, czyli przebieg zdrowia zakrył już jej wcześniejszą wzmiankę.
 */
function termMasked(text: string, from: number, to: number): boolean {
  if (!healthInput) return false;
  const word = text
    .slice(from, to)
    .split(/[^\p{L}\d]+/u)
    .reduce((a, b) => (b.length > a.length ? b : a), '');
  if (word.length < 3) return false;
  const stem = word.length > 5 ? word.slice(0, -2) : word;
  const re = new RegExp(`${NOT_LETTER_BEFORE}${escapeRe(stem)}`, 'gi');
  return (healthInput.match(re)?.length ?? 0) > (text.match(re)?.length ?? 0);
}
/** Grupa zaraz po frazie („…przebiega nieharmonijnie u co trzeciego dziecka”, „u 12% uczniów”): dana zbiorcza. */
const RE_POPULATION_AFTER = atStart(
  `${SP4}u${SP4}(?:co${SP}[${LO}]+(?:ego|ej)|\\d[\\d,.]*${SP0}(?:%|proc${L})|części|wielu|większości|połowy|niektórych|kilk(?:u|orga)|coraz${SP}większej)${NLA}`,
  'i',
);
const populationAfter = (text: string, to: number): boolean =>
  mtest(RE_POPULATION_AFTER, ahead(text, to, 40));
/** Zdanie przepisu (słowo normy poza samą podstawą prawną) bez osoby: bez imienia, roli, zaimka i pierwszej osoby. */
const ruleWithoutPerson = (sentence: string): boolean =>
  mtest(RE_NORMATIVE, sentence.replace(RE_LEGAL_BASIS, ' ')) &&
  !hasPerson(sentence) &&
  namePairAt(sentence) < 0 &&
  !mtest(RE_NAMED, sentence) &&
  !mtest(RE_FIRST_PERSON, sentence) &&
  !(sentence.match(RE_CAP_WORD) ?? []).some(isGivenName);
/**
 * Kotwica medyczna konkretnej osoby: silna sama, słaba z osobą w pobliżu (formularz „Nazwisko:”
 * bywa kilka wierszy wyżej), albo już zamaskowana dana o zdrowiu.
 */
function medicalAnchored(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask?: string,
): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  // Przepis bez osoby („Zgodnie z art. 90d … uwzględnia się występowanie w rodzinie … alkoholizmu.”) nie
  // bierze kotwicy, maski ani osoby z sąsiednich zdań (zdanie dalej o niepełnosprawności dziecka to inna
  // sprawa). Słowo przepisu stoi często na początku długiego zdania, więc okno dwa razy dłuższe przed frazą
  // (ograniczone, żeby długi wiersz bez kropek nie dawał czasu kwadratowego).
  const i = sentenceIndex(starts, from);
  const rule = ruleWithoutPerson(
    text.slice(
      Math.max(starts[i], from - 2 * SPAN),
      Math.min(i + 1 < starts.length ? starts[i + 1] : text.length, to + SPAN),
    ),
  );
  const w = rule ? sentenceWindowAt(text, starts, from, to) : windowAt(text, starts, from, to);
  // temat dzieła po „o” albo „nad” („za rozprawę o leczeniu cukrzycy”, „Wykład o cukrzycy”) nie wiąże choroby
  // z osobą ani z maską obok; „kurs zabiegów w leczeniu…” bez „o” to leczenie (patrz RE_OFFER_NOT)
  const topic = /[ \t](?:o|nad)[ \t]/.test(RE_DX_TOPIC.exec(lookBack(text, from, 70))?.[0] ?? '');
  if (mask !== undefined && w.includes(mask) && !topic) return true;
  // W przepisie dalsza wzmianka tej samej, już zakrytej choroby z sąsiedniego zdania („Anna Nowak ma
  // depresję. Zgodnie z art. 5 należy uwzględnić tę depresję…”) dalej mówi o tej osobie: maskuj całość.
  if (
    rule &&
    mask !== undefined &&
    !topic &&
    windowAt(text, starts, from, to).includes(mask) &&
    termMasked(text, from, to)
  )
    return true;
  if (isGenericRule(sentence) || populationSubject(text, starts, from) || populationAfter(text, to))
    return false;
  if (mtest(RE_STRONG, w)) return true;
  return !rule && mtest(RE_WEAK, w) && personNear(text, sentence, from, to) && !topic;
}

/* ── Sekcje karty informacyjnej ── */

const DIAG_HEADER = String.raw`(?:rozpoznani[ea](?:${SP}(?:zasadnicze|główne|wstępne|końcowe|kliniczne|ostateczne|współistniejące|dodatkowe|towarzyszące|przy${SP}(?:przyjęciu|wypisie)|choroby${SP}(?:zasadniczej|podstawowej|głównej)))*|rozp\.|rozpozn\.|diagnoz[ay]|choroby${SP}(?:współistniejące|przewlekłe|towarzyszące)|choroba${SP}(?:zasadnicza|podstawowa))`;
const DRUG_HEADER = `(?:leki(?:${SP}(?:stosowane|przyjmowane|zalecane|stałe))?(?:${SP}(?:przewlekle|na${SP}stałe|przy${SP}wypisie|obecnie))?(?:${SP}(?:wg|według|z)${SP}(?:karty|zaleceń|dokumentacji))?|przyjmowane${SP}leki|stosowane${SP}leki|zalecane${SP}leki|leczenie${SP}farmakologiczne|farmakoterapia)`;
const ADVICE_HEADER = `(?:zalecenia(?:${SP}(?:przy${SP}wypisie|lekarskie|po${SP}wypisie))?)`;
/**
 * Pola opisu stanu zdrowia w karcie osoby („Dysfunkcja:”, „Przeciwwskazania:”, „Uwagi lekarza:”,
 * „Rodzaj niepełnosprawności:”, „W badaniu:”). Te same etykiety stoją w ulotce, ofercie i druku bez
 * osoby, więc wartość jest zakrywana tylko w piśmie o konkretnej osobie (patrz fieldValueIsHealth).
 */
const FIELD_HEADER = String.raw`(?:dysfunkcj[ae]|schorzeni[ae]|stan${SP}zdrowia|sytuacja${SP}(?:zdrowotna|zdrow\.)|ostatni${SP}rzut(?:${SP}choroby)?|zalecane${SP}zabiegi|przeciwwskazania(?:${SP}(?:zdrowotne|lekarskie))?|ograniczenia${SP}zdrowotne|uwagi${SP}lekarza|(?:rodzaj|przyczyna)${SP}niepełnosprawności|niepełnosprawność|osoba${SP}niepełnosprawna|(?:bezpośrednia${SP})?przyczyna${SP}(?:zgonu|śmierci)|symbol${SP}przyczyny(?:${SP}niepełnosprawności)?|stopień${SP}niepełnosprawności|rodzaj${SP}urazu(?:${SP}i${SP}jego${SP}umiejscowienie)?|zastosowane${SP}leczenie|wskazania${SP}lekarskie|w${SP}badaniu(?:${SP}(?:przedmiotowym|psychiatrycznym|fizykalnym))?|badanie${SP}(?:przedmiotowe|psychiatryczne|fizykalne)|stan${SP}psychiczny|poruszanie${SP}się)`;
const ANY_HEADER = `${DIAG_HEADER}|${DRUG_HEADER}|${ADVICE_HEADER}|${FIELD_HEADER}`;
/** Znacznik wyliczenia przed nagłówkiem („1. Rozpoznanie:”, „– leki wg karty:”, „IV. Dysfunkcja:”). */
const HEAD_MARK = String.raw`(?:[-–•*]${SP0}|\d{1,2}[.)]${SP0}|[IVX]{1,4}\.${SP0}|[A-Za-z][.)]${SP})?`;
/** Przydawka przed nagłówkiem sekcji („Aktualny stan zdrowia”, „Znane rozpoznania”, „Przebyte choroby”). */
const HEAD_ADJ = `(?:(?:aktualn|obecn|dotychczasow|znan|stwierdzon|przebyt|wcześniejsz)[${LO}]{1,3}${SP})?`;
/** Dopowiedzenie w nawiasie po nagłówku („Rodzaj niepełnosprawności (wg orzeczenia):”). */
const HEAD_PAREN = String.raw`(?:\([^()\n]{1,100}\)${SP0})?`;
/** Nagłówek sekcji na początku wiersza; wartość w tym samym wierszu albo w kolejnych. */
const RE_SECTION = new RegExp(
  String.raw`^(${SP0}${HEAD_MARK}${HEAD_ADJ}(${ANY_HEADER})${SP0}${HEAD_PAREN}:)([^\n]*)`,
  'i',
);
/** Ten sam nagłówek w środku wiersza, po końcu zdania („… Medycyna Pracy. Przeciwwskazania: praca w terenie”). */
const RE_SECTION_MID = new RegExp(
  `([.;]${SP})(${DIAG_HEADER}|${DRUG_HEADER}|${FIELD_HEADER})${SP0}${HEAD_PAREN}:`,
  'i',
);
/** Wiersz tabeli pionowej „| Etykieta | wartość |”. */
const RE_SECTION_CELL = new RegExp(
  String.raw`^(${SP0}\|${SP0}(${DIAG_HEADER}|${DRUG_HEADER}|${FIELD_HEADER})${SP0}${HEAD_PAREN}\|)([^|\n]*)(\|${SP0})$`,
  'i',
);
/** Cała komórka nagłówka kolumny („Rozpoznanie (zaświadczenie lekarskie)”, „Leki stałe”). */
const RE_HEADER_CELL = new RegExp(
  `^${SP0}(${DIAG_HEADER}|${DRUG_HEADER}|${FIELD_HEADER})${SP0}${HEAD_PAREN}$`,
  'i',
);
const RE_FIELD_HEAD = atStart(`${FIELD_HEADER}$`, 'i');
const RE_DIAG = atStart(`${DIAG_HEADER}$`, 'i');
const RE_SECTION_BARE = atStart(`${SP0}${HEAD_ADJ}(?:${DIAG_HEADER})${SP0}$`, 'i');
const RE_DRUG_HEAD = atStart(`${DRUG_HEADER}$`, 'i');
/** „Diagnoza:” i „Rozp.:” bywają w protokołach serwisowych („Diagnoza: F28 – brak zapłonu”). */
const RE_STRICT_HEAD = /^(?:diagnoz|rozp\.)/i;
/** Nagłówek jednoznacznie medyczny: z dopowiedzeniem („Rozpoznanie zasadnicze”, „Leki przyjmowane”, „Choroby przewlekłe”). */
const RE_MEDICAL_HEAD =
  /^(?:choroby|rozpoznani[ea] \S|leki \S|przyjmowane|zalecane|leczenie|farmakoterapia|zalecenia \S)/i;
/** Odpowiedź przecząca w ankiecie („Choroby przewlekłe: nie”) zostaje. */
const RE_NEGATIVE =
  /^(?:nie|brak|brak danych|nie dotyczy|b\.[ \t]?d\.?|bd|nie przyjmuje|nie choruje|bez|b\/z|-|–|—|żadne|nie ma)[ \t.]*$/i;
/** Wartość z definicji, przepisu albo raportu („w rozumieniu art. 5 ustawy…”), a nie rozpoznanie osoby. */
const RE_SECTION_GENERAL = nb(
  `(?:definicj${L}|w${SP}rozumieniu|rozporządzeni${L}|art\\.|artykuł${L}|epidemiologi${L})${NOT_LETTER_AFTER}`,
  'i',
);
/** Pozycja listy: kod ICD, znacznik wyliczenia albo mała litera na początku wiersza. */
const RE_LIST_MARK = /^[ \t]*(?:[-•*][ \t]*|\d{1,2}[.)][ \t]+)/;
const RE_SENTENCE_BREAK = new RegExp(`[.!?]${SP}[${UP}]`);
/** Wiersz z dwukropkiem na końcu albo „Etykieta: wartość” to już inna sekcja. */
const RE_OTHER_LABEL = atStart(`${SP0}[${LETTER}][${LETTER} \\t.]{0,40}:`);
const RE_TITLE = atStart(`(?:lek|dr|prof|mgr)\\.?${NLA}`, 'i');
const RE_LO_START = atStart(`[${LO}]`);

function isListItem(line: string, drugs: boolean): boolean {
  const body = line.replace(RE_LIST_MARK, '').trim();
  if (!body || mtest(RE_OTHER_LABEL, line)) return false;
  // Długa pozycja z kodem albo nazwą choroby na początku („- I25.2 – stan po przebytym zawale…, leczonym
  // angioplastyką…”) dalej jest pozycją listy rozpoznań: maska sięga do końca jej zdania (longItemEnd).
  if (body.length > 120 || mtest(RE_SENTENCE_BREAK, body))
    return !drugs && mtest(RE_LIST_MARK, line) && (hasIcd(body) || hasDisease(body.slice(0, 80)));
  if (hasIcd(body)) return true;
  // Nazwa choroby z wielkiej litery („Nadciśnienie tętnicze”, „Zapalenie płuc”) w sekcji rozpoznań.
  if (!drugs && hasDisease(body)) return true;
  if (drugs && (mtest(RE_DOSE_LINE, line) || mtest(RE_DRUG_LINE, line))) return true;
  // Mała litera albo znacznik wyliczenia: pozycja listy. Wiersz z wielkiej litery bez kodu
  // może być już podpisem („lek. Adam Polak” to też mała litera, ale z tytułem i osobą).
  if (mtest(RE_TITLE, body)) return false;
  return mtest(RE_LIST_MARK, line) || mtest(RE_LO_START, body);
}

/**
 * Otoczenie nagłówka: do pięciu wierszy w każdą stronę, najwyżej SPAN znaków, bez wiersza
 * z nagłówkiem (wartość „Leki: paracetamol, ibuprofen” nie może sama siebie uwiarygodnić).
 */
function headerContext(lines: string[], i: number): string {
  const before = lines
    .slice(Math.max(0, i - 5), i)
    .join('\n')
    .slice(-SPAN);
  const after = lines
    .slice(i + 1, i + 6)
    .join('\n')
    .slice(0, SPAN);
  return `${before}\n${after}`;
}

type Mode = 'diag' | 'drug' | 'advice' | 'field';

/**
 * Koniec wartości etykiety w wierszu: pierwszy koniec zdania albo para „imię nazwisko”
 * („Rozpoznanie: astma oskrzelowa Jan Kowalski”), bez odstępów i przecinka przed nią.
 */
/**
 * Skrót przed kropką i nazwą z wielkiej litery w notatce („w ch. Alzheimera”, „wg ICD”) nie kończy
 * zdania. „st.”, „dr.”, „mies.” i „tyg.” zostają końcem zdania: po „39 st.” albo „od 3 mies.” zwykle
 * zaczyna się nowe zdanie, a po „dr.” stoi lekarz, którego zakrywa przebieg osób.
 */
const RE_ABBR_END = /(?:^|[^\p{L}])(?:ch|k|ok|lek|wg|np|tzw|ew|zab|ob|kat)$/u;
const RE_SENTENCE_BREAK_G = new RegExp(RE_SENTENCE_BREAK.source, 'g');
/** Długość s[0, end) bez spacji i tabulatorów na końcu (pętla, bo /[ \t]+$/ na długim ciągu spacji jest kwadratowe). */
function trimEndLen(s: string, end: number): number {
  let e = end;
  while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
  return e;
}
function valueEnd(rest: string): number {
  RE_SENTENCE_BREAK_G.lastIndex = 0;
  let brk = RE_SENTENCE_BREAK_G.exec(rest);
  while (brk && RE_ABBR_END.test(rest.slice(Math.max(0, brk.index - 6), brk.index)))
    brk = RE_SENTENCE_BREAK_G.exec(rest);
  let cut = brk ? brk.index : trimEndLen(rest, rest.length);
  const name = namePairAt(rest.slice(0, cut));
  if (name >= 0) cut = rest.slice(0, name).replace(/[ \t,;–-]+$/, '').length;
  return cut;
}

/** Czy wartość sekcji (w wierszu nagłówka albo pozycja listy) to dana o zdrowiu. */
function valueIsHealth(mode: Mode, value: string, strict: boolean, medCtx: boolean): boolean {
  const body = value.replace(RE_LIST_MARK, '').trim();
  if (!body || mtest(RE_NEGATIVE, body) || mtest(RE_SECTION_GENERAL, body)) return false;
  if (mode === 'drug') {
    if (mtest(RE_MONEY, body)) return false; // „Leki: 450,00 zł” w wykazie kosztów
    return mtest(RE_HAS_DOSE, body) || mtest(RE_DRUG_LINE, value) || medCtx;
  }
  if (mode === 'advice') {
    // W zaleceniach tylko wiersz z lekiem: ze słownika albo z jednostką lekową w karcie.
    return mtest(RE_DRUG_LINE, value) || (medCtx && mtest(RE_DOSE_LINE, value));
  }
  if (hasDisease(body)) return true;
  if (strict) return medCtx && hasIcd(body);
  return hasIcd(body) || medCtx;
}

/**
 * Karta konkretnej osoby: pole „Pacjent:” wystarcza samo. PESEL, „Imię i nazwisko:” i zakryta osoba
 * stoją też w pozwie, protokole serwisowym czy zgłoszeniu awarii („Rozpoznanie:\nSprawa o zapłatę”,
 * „Uszkodzenie łożyska”), więc wtedy potrzebne jest słownictwo medyczne obok albo słowo choroby
 * w samym wierszu. 2 = karta pacjenta, 1 = karta osoby, 0 = brak.
 */
// Pole „Pacjent:” z wartością; pusty wzór druku („Pacjent: ........”) nie jest kartą osoby.
const RE_CARD_PATIENT = /(?:^|\n)[ \t]*pacjent(?:ka)?[ \t]*:[ \t]*[^\s._…]/i;
const RE_CARD_PERSON =
  /(?:^|\n)[ \t]*(?:PESEL|imię[ \t]+i[ \t]+nazwisko|nazwisko[ \t]+i[ \t]+imię)(?:[ \t]+(?:pacjent|chor)\S*)?[ \t]*:/i;
/**
 * Zgon osoby wskazanej z nazwy w otoczeniu („Pan Edward Michalak zmarł 3 marca. Przyczyna zgonu: …”):
 * karta zgonu konkretnej osoby, choć bez PESEL-u i pola „Imię i nazwisko:”.
 */
const RE_DECEASED = nb(`(?:zmarł[aey]?|zmarłego|zmarłej|zgon(?:u|em)?)${NLA}`, 'i');
const RE_TITLED_NAME = new RegExp(`${NLB}(?:Pan|Pani|Pana|Panią)${SP4}[${UP}][${LO}]+`);
/**
 * Część cardSignal zależna od całego tekstu (pole „Pacjent:”, pole osoby, maska PESEL-u), liczona raz
 * na tekst i maskę PESEL-u: cardSignal woła się dla każdego wiersza karty, a skan całego tekstu przy
 * każdym wierszu dawał czas kwadratowy. 2 = karta pacjenta, 1 = pismo o osobie, 0 = brak.
 */
let cardDocText: string | null = null;
let cardDocPesel = '';
let cardDocValue: 0 | 1 | 2 = 0;
function cardDocSignal(ctx: RedactCtx): 0 | 1 | 2 {
  const t = ctx.text;
  if (t !== cardDocText || ctx.M.PESEL !== cardDocPesel) {
    cardDocText = t;
    cardDocPesel = ctx.M.PESEL;
    // Bez pamięci isPatientCard i isPersonForm: tamte trzymają tekst przebiegu zdarzeń, a porównanie
    // dwóch różnych obiektów tego samego tekstu przy każdym trafieniu jest liniowe.
    cardDocValue = mtest(RE_CARD_PATIENT, t)
      ? 2
      : mtest(RE_CARD_PERSON, t) || t.includes(ctx.M.PESEL)
        ? 1
        : 0;
  }
  return cardDocValue;
}
function cardSignal(ctx: RedactCtx, near: string): 0 | 1 | 2 {
  const doc = cardDocSignal(ctx);
  if (doc === 2) return 2;
  // Maska osoby liczy się tylko jako wartość pola („Imię i nazwisko: [IMIĘ I NAZWISKO]”), które
  // zakrywa przebieg pól przed zdrowiem. Maska z przebiegu osób („- p. [IMIĘ I NAZWISKO]: …”, „dr
  // [IMIĘ I NAZWISKO]”) w pierwszym przebiegu jeszcze nie istnieje, więc przy ponownej redakcji
  // dawałaby kotwicę, której pierwszy przebieg nie miał (idempotencja).
  const fieldPerson = new RegExp(`(?::|imiona?\\)?|nazwisko)${SP0}${escapeRe(ctx.M.IMIE)}`, 'i');
  const deceased =
    mtest(RE_DECEASED, near) && (mtest(RE_TITLED_NAME, near) || namePairAt(near) >= 0);
  if (!(doc === 1 || fieldPerson.test(near) || deceased)) return 0;
  return hasMedVocab(near) ? 2 : 1;
}
/** Rdzenie słów nazw chorób w wierszu rozpoznania (bez słownika całych nazw). */
const RE_DIAG_WORD = nb(
  `(?:chor(?:oba|oby|obę|obą|obie|ób)|zesp[oó]ł${L}|zaburzeni${L}|niewydolnoś${L}|zapaleni${L}|migotani${L}|przewlekł${L}|nadciśnieni${L}|niedokrwi${L}|miażdżyc${L}|otyłoś${L}|niedokrwistoś${L}|anemi${L}|zawał${L}|udar${L}|przepuklin${L}|kamic${L}|marskoś${L}|refluks${L}|dyskopati${L}|zwyrodnieni${L}|nerwic${L}|psychoz${L}|otępieni${L}|demencj${L}|niedoczynnoś${L}|nadczynnoś${L}|łuszczyc${L}|autyzm${L}|nowotw${L}|guz${L}|alergi${L}|astm${L}|cukrzyc${L}|depresj${L}|epizod${L})${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Wiersz rozpoznania bez kodu w karcie osoby („Niewydolność serca”, „Zaburzenia lękowe”): od wielkiej
 * litery, najwyżej osiem wyrazów, bez cyfr, dwukropka i kropki na końcu. Wiersz opisu („Pacjent
 * wypisany do domu”, „Stan dobry”) i podpis z imieniem i nazwiskiem to już nie rozpoznanie.
 */
const RE_DIAG_LINE = atStart(
  `[${UP}][${LO}]+(?:-[${LETTER}][${LO}]+)?(?:${SP}[${LETTER}][${LETTER}-]*){0,7}$`,
);
const RE_DIAG_LINE_NOT = atStart(
  `(?:pacjent${L}|chor(?:y|a|ego|ej)|stan|wypis${L}|przyjęt${L}|zalecen${L}|kontrol${L}|lek|leki|badani${L}|wywiad${L}|przebieg${L}|epikryz${L}|data|podpis${L}|lekarz${L}|ordynator${L}|oddział${L}|szpital${L}|informacj${L}|skierowan${L}|wynik${L}|bez|brak${L})${NLA}`,
  'i',
);
const isCardDiagLine = (body: string): boolean =>
  mtest(RE_DIAG_LINE, body) &&
  !mtest(RE_DIAG_LINE_NOT, body) &&
  !mtest(RE_NEGATIVE, body) &&
  namePairAt(body) < 0;

/** Odpowiedź bez danej o zdrowiu w polu opisu stanu („Stan zdrowia: dobry”, „Przeciwwskazania: brak”). */
const RE_FIELD_NEGATIVE = atStart(
  `(?:dobr[yae]|bardzo${SP}dobr[yae]|bez${SP}zmian|w${SP}normie|zdrow[ay]|prawidłow${L}|samodzieln${L}|bez${SP}przeciwwskazań|brak${SP}(?:przeciwwskazań|ograniczeń|uwag|stałych|leków|danych)|nie${SP}(?:stwierdzono|zgłasza|dotyczy|przyjmuje(?:${SP}leków)?))[ \\t.]*$`,
  'i',
);
/** Pozycja listy o sprawie prawnej, opiece albo kontakcie, nie o zdrowiu („ubezwłasnowolniona całkowicie postan. SO …”). */
const RE_FIELD_NOT = atStart(
  `(?:ubezwłasnowolnion${L}|opiek(?:un${L}|a${SP}prawn${L})|kurator${L}|karan${L}|wyznani${L}|tel\\.|telefon${L}|e-mail|adres${L}|zam\\.)${NLA}`,
  'i',
);
/** Pusty druk albo opcje do wyboru („□ ruchowa □ intelektualna”, „____”). */
const RE_BLANK_FORM = /[☐□]|\[[ \t]?\]|_{3}|\.{4}|…/;
/** Rodzaj placówki i skrót instytucji po „z”, „ze”, „na” („z NFZ”, „na Oddziale …”, „z MZON Białystok”). */
const PLACE_NOUN = `(?:Oddzia|Szpital|Klinik|Poradni|Przychodni|Centr|Ośrod|Instytut|Zakład|Gabinet|Pracowni|Ambulatori|Izb|Hospicj|Dom|Apte|Sanatori|Uzdrowisk|Niepubliczn|Samodzieln|Wojewódzk|Powiatow|Miejsk|Uniwersyteck|Specjalistyczn)[${LO}]*`;
const INST_ABBR = String.raw`(?:NFZ|ZUS|KRUS|MOPS|MOPR|GOPS|MZON|PZON|WZON|POZ|PCPR|DPS|ZOL|ŚDS|NZOZ|SPZOZ|ZOZ|SPSK\d*|SOR|PFRON|OIOM)(?![${LETTER}\d])`;
/**
 * Ogon wartości z nazwą własną: przyimek przed nazwą z wielkiej litery („leczony metyloprednizolonem
 * w Oddziale Neurologii …”) albo nawias z nazwą („(zlecenie lek. rodz. …, POZ „Rodzinna”)”). Placówka
 * i jej adres nie są daną o zdrowiu, więc maska kończy się przed nimi. Po „z”, „ze” i „na” stoi też
 * choroba od nazwiska, lek z nazwą handlową i skrót choroby („choruje na Alzheimera”, „uczulenie na
 * Penicylinę”, „z SM”), więc tam tylko rodzaj placówki albo skrót instytucji. Każda gałąź zaczyna się
 * tylko na początku ciągu odstępów (lookbehind): bez tego długi ciąg spacji skanowany od każdej
 * pozycji daje czas kwadratowy.
 */
const RE_PROPER_TAIL = new RegExp(
  String.raw`(?<![ \t,])[ \t,]+(?:(?:w|we|do|przez)[ \t]+(?=[„"]?[${UP}](?:[${LO}]{2,}|[${UP}]{2,}))|(?:z|ze|na)[ \t]+(?=[„"]|${PLACE_NOUN}|${INST_ABBR}))|(?<![ \t])[ \t]*\((?=[^()\n]*?(?:^|[ \t(„"])[${UP}](?:[${LO}]{2,}|[${UP}]{2,}))|(?<![ \t])[ \t]*;`,
);
/** Dopowiedzenie po półpauzie w pozycji listy („odleżyna ok. 4 cm – opatrunki robi pielęgniarka”). */
const RE_DASH_TAIL = /(?<![ \t])[ \t]+[–—][ \t]+/;
/**
 * Wartość pola opisu stanu bez ogona z nazwą własną i średnika; w pozycji listy (item) także bez
 * dopowiedzenia po półpauzie. W polu w wierszu półpauza zwykle objaśnia wartość („12-C – całościowe
 * zaburzenia rozwojowe”), więc tam zostaje w masce.
 */
function fieldCut(rest: string, item = false): number {
  let end = valueEnd(rest);
  // koniec zdania w nawiasie („(rozpozn. 2023, por. neurol. SPSK4)”): maska kończy się przed nawiasem
  const open = rest.lastIndexOf('(', end - 1);
  if (open >= 0 && open > rest.lastIndexOf(')', end - 1)) end = trimEndLen(rest, open);
  const head = rest.slice(0, end);
  const tail = RE_PROPER_TAIL.exec(head);
  const dash = item ? RE_DASH_TAIL.exec(head) : null;
  return Math.min(tail ? tail.index : end, dash ? dash.index : end);
}

/**
 * Wartość pola opisu stanu: tylko w piśmie o konkretnej osobie (karta pacjenta, PESEL, pole „Imię
 * i nazwisko:”, zakryta osoba obok) ze słownictwem medycznym w otoczeniu albo w samej wartości.
 * Ulotka, oferta, wzór druku i odpowiedź przecząca zostają jawne.
 */
function fieldValueIsHealth(
  ctx: RedactCtx,
  near: string,
  value: string,
  strong: boolean,
  card = cardSignal(ctx, near),
): boolean {
  const body = value.replace(RE_LIST_MARK, '').trim();
  if (!body || body.includes(ctx.M.ZDROWIE) || card === 0) return false;
  if (
    mtest(RE_FIELD_NOT, body) ||
    mtest(RE_FIELD_ORG, body) ||
    mtest(RE_NEGATIVE, body) ||
    mtest(RE_FIELD_NEGATIVE, body) ||
    mtest(RE_SECTION_GENERAL, body) ||
    mtest(RE_MONEY, body) ||
    RE_BLANK_FORM.test(body)
  )
    return false;
  // Sama karta pacjenta („Pacjent:”) nie wystarcza przy etykiecie wieloznacznej: „Poruszanie się:
  // winda przy wejściu B” to informacja dla odwiedzających. Potrzebne słownictwo medyczne.
  return (
    strong ||
    hasMedVocab(body) ||
    mtest(RE_CARE_STATE, body) ||
    mtest(RE_MED_DOC, near) ||
    hasMedVocab(near)
  );
}
/**
 * Wartość organizacyjna albo odesłanie zamiast opisu stanu („proszę zabrać skierowanie”, „wypełnia lekarz
 * kierujący”, „zgodnie z orzeczeniem nr …”, „lista dostępna w Aptece …”, „dojazd własnym samochodem”).
 */
const RE_FIELD_ORG = atStart(
  String.raw`(?:proszę|prosimy|prosi|należy|wypełni${L}|zaznacz${L}|wpis(?:ać|z)|uzupełni${L}|zgodnie${SP}z|(?:według|wg)${SP}(?:karty|orzeczenia|zaświadczenia|załącznika|dokumentacji)|lista${SP}dostępna|patrz|zob\.|w${SP}załączeniu|w${SP}aktach|oświadczeni${L}${SP}złożon${L}|jak${SP}w${SP}(?:orzeczeniu|załączniku|karcie)|dojazd${L}|parking${L}|wind${L}|do${SP}(?:ustalenia|uzupełnienia|wykonania)|(?:bez|brak)${SP}przeciwwskazań|(?:tak|nie)(?:${SP0}[/|]${SP0}(?:tak|nie))?[ \t.]*$)${NLA}`,
  'i',
);
/** Orzeczenie albo zaświadczenie lekarza obok pola („wydała lek. …”, „lekarz medycyny pracy”, „Zaświadczam, że badałem”). */
const RE_MED_DOC = nb(
  `(?:lek\\.|lekarz${L}|medycyn${L}|badał(?:em|am|a)?|zbadan${L}|orzeczeni${L}${SP}lekarsk${L}|zaświadczeni${L}${SP}lekarsk${L}|badani${L}${SP}(?:lekarsk|okresow)${L})`,
  'i',
);
/**
 * Etykieta jednoznacznie zdrowotna („Rodzaj niepełnosprawności”, „Uwagi lekarza”, „Stan zdrowia”):
 * w piśmie o osobie wystarcza sama. Wieloznaczne („Dysfunkcja”, „Przeciwwskazania”, „Zalecane zabiegi”,
 * „Poruszanie się”) potrzebują jeszcze słownictwa medycznego obok albo w wartości.
 */
// „Ostatni rzut”, „W badaniu” i „Poruszanie się” bez dopowiedzenia bywają też o sporcie, ankiecie
// i dojeździe („Ostatni rzut: rzut oszczepem”, „W badaniu: ankieta satysfakcji”), więc są wieloznaczne.
const RE_FIELD_STRONG =
  /^(?:schorzeni|stan zdrowia|niepełnosprawnoś|osoba niepełnospr|bezpośrednia przyczyna|sytuacja zdrow|ostatni rzut choroby|przeciwwskazania (?:zdrowotne|lekarskie)|ograniczenia|uwagi lekarza|rodzaj niepełnospr|przyczyna|symbol|stopień|rodzaj urazu|wskazania|w badaniu (?:przedmiotowym|psychiatrycznym|fizykalnym)|badanie|stan psychiczny)/i;

/** Nagłówek pola bez dwukropka w osobnym wierszu, z osobą albo bez („1. Sytuacja zdrow. [osoba]”). */
const RE_FIELD_BARE = new RegExp(
  String.raw`^${SP0}${HEAD_MARK}${HEAD_ADJ}(?:${FIELD_HEADER})(?:${SP0}\[[^\]\n]{2,30}\]|${SP}[${UP}]\.${SP0}[${UP}]\.)?${SP0}$`,
  'i',
);
/** Znacznik i przydawka przed nazwą pola bez dwukropka („II. ”, „1. ”, „Aktualny ”). */
const RE_HEAD_LEAD = new RegExp(`^${SP0}${HEAD_MARK}${HEAD_ADJ}`, 'i');
/** Znacznik pozycji listy pod polem („– ”, „1. ”, „a) ”). */
const RE_FIELD_ITEM = /^[ \t]*(?:[-–•*][ \t]*|\d{1,2}[.)][ \t]+|[a-z]\)[ \t]+)/;
/**
 * Wiersz notatki z etykietą osoby („- p. Wróblowa: …”, „Wnioskodawczyni: …”, „B.K.: …”): osoba jest
 * podmiotem wyliczenia do końca wiersza.
 */
const SUBJECT_MARK = String.raw`^[ \t]*(?:[-–•*][ \t]*|\d{1,2}[.)][ \t]+)?`;
const RE_SUBJECT_LINE = new RegExp(
  String.raw`${SUBJECT_MARK}(?:(?:p\.|pan|pani)[ \t]+[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?|wnioskodawc[${LO}]+|podopieczn[${LO}]+|[${UP}]\.[ \t]?[${UP}]\.)[ \t]*:[ \t]*`,
  'i',
);
/** Etykieta osoby imieniem i nazwiskiem („- Anna Wróbel: …”); para musi być osobą według namePairAt. */
const RE_SUBJECT_PAIR = new RegExp(
  String.raw`${SUBJECT_MARK}([${UP}][${LO}]+(?:-[${UP}][${LO}]+)?[ \t]+[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?)[ \t]*:[ \t]*`,
);
/**
 * Początek wiersza z etykietą osoby. Ta sama etykieta po zakryciu osoby („- [IMIĘ I NAZWISKO]: …”,
 * „- Pani [IMIĘ I NAZWISKO]: …”, także własna maska) daje ten sam wynik: przebieg zdrowia idzie przed
 * przebiegiem osób, więc pierwsza redakcja widzi imię i nazwisko, a ponowna już maskę.
 */
function subjectHead(ctx: RedactCtx, line: string): string | null {
  const head = RE_SUBJECT_LINE.exec(line);
  if (head) return head[0];
  const pair = RE_SUBJECT_PAIR.exec(line);
  if (pair && namePairAt(pair[1]) === 0) return pair[0];
  const masked = new RegExp(
    String.raw`${SUBJECT_MARK}(?:(?:p\.|pan|pani)[ \t]+)?${escapeRe(ctx.M.IMIE)}[ \t]*:[ \t]*`,
    'i',
  ).exec(line);
  return masked ? masked[0] : null;
}
/** Stan opieki i sprawności bez nazwy choroby („leżąca od ok. 3 mies.”, „pampersy z NFZ”, „porusza się na wózku”). */
const RE_CARE_STATE = atStart(
  `(?:leżąc[ay]|nietrzymani[ea]${SP}(?:moczu|stolca)|pampers${L}|pieluchomajtk${L}|odleżyn${L}|cewnik${L}|hospitalizowan${L}|splątan${L}|porusza${SP}się${SP}(?:na${SP}wózku|przy${SP}balkoniku|o${SP}kul)|na${SP}wózku(?:${SP}inwalidzkim)?|o${SP}kulach|przy${SP}balkoniku|z${SP}balkonikiem)${NLA}`,
  'i',
);
/**
 * Wyliczenie po etykiecie osoby: każdy człon po przecinku (poza nawiasem) z nazwą choroby, lekiem
 * albo stanem opieki, do ogona z nazwą własną. Tylko gdy takich członów jest co najmniej dwa
 * i pismo dotyczy osoby; wiersz organizacyjny („- Kierownik: proszę o raport”) i jeden człon zostają.
 */
function maskSubjectLine(ctx: RedactCtx, line: string, near: string): string | null {
  if (!line.includes(':')) return null;
  const head = subjectHead(ctx, line);
  if (head === null || cardSignal(ctx, near) === 0) return null;
  const body = line.slice(head.length);
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) {
      parts.push(body.slice(from, i));
      from = i;
    }
  }
  parts.push(body.slice(from));
  // 2 = choroba, lek albo stan opieki; 1 = samo słownictwo medyczne („leczy się”, „hospitalizowana”);
  // 0 = nic. Wiersz z samym słownictwem medycznym („dostarczyła zaświadczenie lekarskie, skierowanie
  // do poradni”, „lekarz rodzinny – zmiana deklaracji POZ”) to obieg dokumentów i kontakt, a nie stan
  // zdrowia, więc potrzebny jest choć jeden człon z chorobą, lekiem albo stanem opieki.
  let strongParts = 0;
  const cuts = parts.map((part) => {
    const lead = /^[,\s]*/.exec(part)?.[0] ?? '';
    const rest = part.slice(lead.length);
    const cut = fieldCut(rest, true);
    const seg = rest.slice(0, cut);
    if (
      !seg.trim() ||
      seg.includes(ctx.M.ZDROWIE) ||
      mtest(RE_FIELD_NOT, seg) ||
      mtest(RE_NEGATIVE, seg.trim())
    )
      return -1;
    if (mtest(RE_CARE_STATE, seg) || hasDisease(seg) || mtest(RE_DRUG_NAME, seg)) {
      strongParts++;
      return lead.length + cut;
    }
    return mtest(RE_MED_VOCAB, seg) && !mtest(RE_ADMIN_PART, seg) ? lead.length + cut : -1;
  });
  if (strongParts === 0 || cuts.filter((c) => c >= 0).length < 2) return null;
  return (
    head +
    parts
      .map((part, i) => {
        if (cuts[i] < 0) return part;
        const lead = /^[,\s]*/.exec(part)?.[0] ?? '';
        return `${lead}${ctx.hit('ZDROWIE')}${part.slice(cuts[i])}`;
      })
      .join('')
  );
}
/** Człon notatki o dokumencie, kontakcie albo terminie („przyniesie wypis”, „termin w poradni 12.03”). */
const RE_ADMIN_PART = nb(
  `(?:dostarcz${L}|przynies${L}|przyniós${L}|złoż${L}|złoży${L}|odbierz${L}|odebra${L}|prosi|prośb${L}|kontakt${L}|termin${L}|umow${L}|deklaracj${L}|wniosek|wniosk${L}|zaświadczeni${L}|skierowani${L}|wypis${L}|kopi${L}|druk${L}|dokument${L}|zasił${L})${NOT_LETTER_AFTER}`,
  'i',
);
/** Wiersz tabeli Markdown („| a | b |”) i wiersz „---” pod nagłówkiem. */
const RE_MD_ROW = /^[ \t]*\|.*\|[ \t]*$/;
/**
 * Wiersz „| --- | :---: |” pod nagłówkiem tabeli: komórki z co najmniej trzema łącznikami, wokół nich
 * tylko spacje, tabulatory i dwukropki. Sprawdzany pętlą, nie wzorcem: sąsiednie kwantyfikatory
 * odstępu (`[ \t]*\|?[ \t:]*`) na długim ciągu spacji dawały czas kwadratowy.
 */
const isBlank = (c: string): boolean => c === ' ' || c === '\t';
const RE_RULE_DASHES = /^-{3,}$/;
function isMdRuleRow(line: string): boolean {
  let a = 0;
  let b = line.length;
  while (a < b && isBlank(line[a])) a++;
  while (b > a && isBlank(line[b - 1])) b--;
  if (a < b && line[a] === '|') a++;
  if (b > a && line[b - 1] === '|') b--;
  if (a >= b) return false;
  for (const cell of line.slice(a, b).split('|')) {
    let s = 0;
    let e = cell.length;
    while (s < e && (isBlank(cell[s]) || cell[s] === ':')) s++;
    while (e > s && (isBlank(cell[e - 1]) || cell[e - 1] === ':')) e--;
    if (!RE_RULE_DASHES.test(cell.slice(s, e))) return false;
  }
  return true;
}
const modeOf = (name: string): Mode =>
  mtest(RE_FIELD_HEAD, name)
    ? 'field'
    : mtest(RE_DIAG, name)
      ? 'diag'
      : mtest(RE_DRUG_HEAD, name)
        ? 'drug'
        : 'advice';

/**
 * Komórka kolumny medycznej: treść musi być daną o zdrowiu, bo te same nagłówki stoją w wykazie
 * szkoleń i rozpatrzonych wniosków („Diagnoza | diagnoza potrzeb szkoleniowych”, „Rozpoznanie |
 * wniosek uwzględniony”). Rozpoznanie: nazwa choroby albo kod ICD; leki: lek albo dawka; pole opisu
 * stanu: etykieta jednoznaczna albo słownictwo medyczne w komórce. W wierszu, w którym rozpoznanie
 * jest daną o zdrowiu (rowMed), lek spoza słownika („witamina B1, akamprozat”) też jest.
 */
function cellIsHealth(mode: Mode, header: string, v: string, rowMed: boolean): boolean {
  if (
    mtest(RE_NEGATIVE, v) ||
    mtest(RE_FIELD_NEGATIVE, v) ||
    mtest(RE_FIELD_ORG, v) ||
    mtest(RE_FIELD_NOT, v) ||
    mtest(RE_SECTION_GENERAL, v) ||
    RE_BLANK_FORM.test(v)
  )
    return false;
  if (mode === 'drug')
    return (
      !mtest(RE_MONEY, v) &&
      (rowMed || mtest(RE_HAS_DOSE, v) || mtest(RE_DRUG_LINE, v) || mtest(RE_DRUG_NAME, v))
    );
  if (mode === 'diag') return hasDisease(v) || hasIcd(v);
  const name = header.trim().replace(/\s+/g, ' ');
  return rowMed || mtest(RE_FIELD_STRONG, name) || hasMedVocab(v) || mtest(RE_CARE_STATE, v);
}
/** Krótki nagłówek kolumny stopnia niepełnosprawności („Stopień”, „Orzeczenie”, „Orzeczony stopień”). */
const RE_DEGREE_HEAD =
  /^[ \t]*(?:orzeczony[ \t]+)?(?:stopień|orzeczenie)(?:[ \t]+(?:orzeczenia|o[ \t]+(?:stopniu[ \t]+)?niepełnosprawności))?[ \t]*$/i;
/** Wartość stopnia niepełnosprawności („znaczny”, „umiarkowany stopień”, „lekki stopień niepełnosprawności”). */
const RE_DEGREE_VALUE =
  /^(?:znaczny|umiarkowany|lekki)(?:[ \t]+stopień)?(?:[ \t]+niepełnosprawności)?$/i;
/**
 * Komórka do zakrycia w wierszu tabeli z osobą: kolumna medyczna z daną o zdrowiu (cellIsHealth) albo
 * stopień niepełnosprawności pod krótkim nagłówkiem („Stopień”, „Orzeczenie”) w wierszu, w którym
 * rozpoznanie jest daną o zdrowiu (rowMed). Sam nagłówek „Stopień” bez rozpoznania w wierszu to za mało
 * (stopień służbowy, stopień zaawansowania prac).
 */
function healthCell(mode: Mode | null, header: string, v: string, rowMed: boolean): boolean {
  if (!mode) return rowMed && RE_DEGREE_HEAD.test(header) && RE_DEGREE_VALUE.test(v);
  return mode !== 'advice' && cellIsHealth(mode, header, v, rowMed);
}
/**
 * Kolumny tabeli Markdown z nagłówkiem medycznym („| Uczestnik | Rozpoznanie | Leki stałe |”):
 * komórka z daną o zdrowiu (cellIsHealth) w wierszu z osobą. Tabela statystyczna, cennik i wykaz
 * programów (wiersz bez osoby) zostają.
 */
function maskTableColumns(ctx: RedactCtx, lines: string[], h: number, out: string[]): number {
  const cellsOf = (l: string): string[] =>
    l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
  const heads = cellsOf(lines[h]);
  const modes = heads.map((c) => {
    const m = RE_HEADER_CELL.exec(c);
    return m ? modeOf(m[1].replace(/\s+/g, ' ')) : null;
  });
  out.push(lines[h], lines[h + 1]);
  let r = h + 2;
  const sameLines = tableRows?.lines === lines.length;
  for (; r < lines.length && RE_MD_ROW.test(lines[r]); r++) {
    const line = lines[r];
    const cells = cellsOf(line);
    // osoba w wierszu: zakryta przez przebieg tabeli, PESEL, maska osoby albo komórka z samym imieniem
    // i nazwiskiem (przebieg osób idzie po zdrowiu, więc w pierwszej redakcji para jest jeszcze jawna)
    const person =
      (sameLines && tableRows?.rows.has(r)) ||
      line.includes(ctx.M.PESEL) ||
      line.includes(ctx.M.IMIE) ||
      cells.some((c) => namePairAt(c.trim()) === 0);
    if (cells.length !== heads.length || !person) {
      out.push(line);
      continue;
    }
    const lead = /^[ \t]*\|?/.exec(line)?.[0] ?? '';
    // koniec wiersza pętlą: /\|?[ \t]*$/ na długim ciągu spacji w komórce jest kwadratowe
    const end = trimEndLen(line, line.length);
    const trail = line.slice(line[end - 1] === '|' ? end - 1 : end);
    // rozpoznanie w tym wierszu: już zakryte (ponowna redakcja) albo z chorobą
    const rowMed = cells.some(
      (c, i) =>
        modes[i] === 'diag' &&
        (c.includes(ctx.M.ZDROWIE) || cellIsHealth('diag', heads[i], c.trim(), false)),
    );
    const next = cells.map((c, i) => {
      const mode = modes[i];
      const v = c.trim();
      if (!v || v.includes(ctx.M.ZDROWIE) || !healthCell(mode, heads[i], v, rowMed)) return c;
      return c.replace(v, ctx.hit('ZDROWIE'));
    });
    out.push(`${lead}${next.join('|')}${trail}`);
  }
  return r - 1;
}

/** Granica kolumn tabeli wyrównanej spacjami: co najmniej dwie spacje albo tabulator. */
const RE_ALIGNED_GAP = / {2,}|\t/g;
/** Liczba granic kolumn (tabulator albo co najmniej dwie spacje) w wierszu bez wcięcia i spacji końcowych. */
function columnGaps(line: string): number {
  const t = line.trim();
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\t' || (t[i] === ' ' && t[i + 1] === ' ')) {
      n++;
      while (i + 1 < t.length && (t[i + 1] === ' ' || t[i + 1] === '\t')) i++;
    }
  }
  return n;
}
/**
 * Czy odstęp na pozycji `at` to granica kolumny tabeli? Sam tabulator albo dwie spacje to za mało (tekst
 * z PDF-a i Worda ma podwójne spacje w prozie): wiersz musi mieć tyle samo takich granic co sąsiedni
 * niepusty wiersz (nagłówek kolumn albo inny wiersz tej samej tabeli).
 */
function tableGapAt(text: string, at: number): boolean {
  if (text[at] !== '\t' && !text.startsWith('  ', at) && !text.startsWith(' \t', at)) return false;
  // okno wokół pozycji: wiersz tabeli i jego sąsiedzi są krótkie, a długi wiersz prozy nie jest tabelą
  const from = Math.max(0, at - 1500);
  const w = text.slice(from, at + 1500);
  const p = at - from;
  const s = w.lastIndexOf('\n', p - 1) + 1;
  const e0 = w.indexOf('\n', p);
  if ((s === 0 && from > 0) || (e0 < 0 && from + w.length < text.length)) return false;
  const e = e0 < 0 ? w.length : e0;
  const n = columnGaps(w.slice(s, e));
  if (!n) return false;
  const prev = s > 0 ? w.slice(w.lastIndexOf('\n', s - 2) + 1, s - 1) : '';
  const n1 = e < w.length ? w.indexOf('\n', e + 1) : -1;
  const next = e < w.length ? w.slice(e + 1, n1 < 0 ? w.length : n1) : '';
  return (
    (prev.trim() !== '' && columnGaps(prev) === n) || (next.trim() !== '' && columnGaps(next) === n)
  );
}
/** Nazwa kolumny w nagłówku tabeli: litery, bez cyfr („Nazwisko i imię”, „Stopień niepełnosprawności”). */
const RE_HEAD_NAME = /^[ \t]*\p{L}[\p{L} .()/-]{0,59}$/u;
/** Separator kolumn nagłówka tabeli bez „|”: tabulator, średnik, przecinek albo wyrównanie spacjami. */
function delimOf(line: string): string | RegExp | null {
  if (line.includes('|')) return null;
  if (line.includes('\t')) return '\t';
  if (line.includes(';')) return ';';
  if (line.includes(',')) return ',';
  return / {2,}/.test(line.trim()) ? RE_ALIGNED_GAP : null;
}
/** Komórki wiersza z zakresami w wierszu (separator tekstowy albo wyrażenie granicy kolumn). */
function delimCells(line: string, delim: string | RegExp): [number, number][] {
  const spans: [number, number][] = [];
  const lead = /^[ \t]*/.exec(line)?.[0].length ?? 0;
  const end = trimEndLen(line, line.length);
  let at = lead;
  for (;;) {
    let i: number;
    let len: number;
    if (typeof delim === 'string') {
      i = line.indexOf(delim, at);
      len = 1;
    } else {
      delim.lastIndex = at;
      const g = delim.exec(line);
      i = g ? g.index : -1;
      len = g ? g[0].length : 0;
    }
    if (i < 0 || i >= end) {
      spans.push([at, end]);
      return spans;
    }
    spans.push([at, i]);
    at = i + len;
  }
}
/**
 * Ta sama tabela z kolumną rozpoznania, leków albo stopnia niepełnosprawności wklejona z arkusza (TAB),
 * z CSV (średnik, przecinek) albo z PDF-a (kolumny wyrównane spacjami). Nagłówek musi mieć też kolumnę
 * osoby (RE_PERSON_CELL), a wiersz tyle komórek, ile nagłówek, i osobę: wtedy komórka z daną o zdrowiu
 * (cellIsHealth) dostaje maskę jak w tabeli Markdown. Zwraca ostatni wiersz tabeli albo -1.
 */
function maskDelimitedColumns(ctx: RedactCtx, lines: string[], h: number, out: string[]): number {
  const head = lines[h];
  const delim = delimOf(head);
  if (!delim || !lines[h + 1]?.trim()) return -1;
  const hs = delimCells(head, delim);
  if (hs.length < 2) return -1;
  const heads = hs.map(([a, b]) =>
    head
      .slice(a, b)
      .trim()
      .replace(/^"(.*)"$/, '$1'),
  );
  if (!heads.every((c) => RE_HEAD_NAME.test(c)) || !heads.some((c) => RE_PERSON_CELL.test(c)))
    return -1;
  const modes = heads.map((c) => {
    const m = RE_HEADER_CELL.exec(c);
    return m ? modeOf(m[1].replace(/\s+/g, ' ')) : null;
  });
  if (!modes.some((m) => m && m !== 'advice')) return -1;
  out.push(head);
  const sameLines = tableRows?.lines === lines.length;
  let r = h + 1;
  // Tabela kończy się na pierwszym wierszu innego kształtu albo bez osoby: ten wiersz („Leki: …”,
  // „Rozpoznanie:”) i dalsze wracają do zwykłej obsługi nagłówków i pól.
  for (; r < lines.length && lines[r].trim(); r++) {
    const line = lines[r];
    const cs = delimCells(line, delim);
    if (cs.length !== heads.length) break;
    const cells = cs.map(([a, b]) => line.slice(a, b));
    const person =
      (sameLines && tableRows?.rows.has(r)) ||
      line.includes(ctx.M.PESEL) ||
      line.includes(ctx.M.IMIE) ||
      cells.some((c) => namePairAt(c.trim()) === 0);
    if (!person) break;
    const rowMed = cells.some(
      (c, i) =>
        modes[i] === 'diag' &&
        (c.includes(ctx.M.ZDROWIE) || cellIsHealth('diag', heads[i], c.trim(), false)),
    );
    let s = '';
    let last = 0;
    cs.forEach(([a, b], i) => {
      const mode = modes[i];
      const v = line
        .slice(a, b)
        .trim()
        .replace(/^"(.*)"$/, '$1');
      if (!v || v.includes(ctx.M.ZDROWIE) || !healthCell(mode, heads[i], v, rowMed)) return;
      const at = line.indexOf(v, a);
      s += line.slice(last, at) + ctx.hit('ZDROWIE');
      last = at + v.length;
    });
    out.push(last ? s + line.slice(last) : line);
  }
  return r - 1;
}

/** Komórka etykiety osoby w tabeli pionowej („| Imię i nazwisko | Jan Kowalski |”, „| PESEL | … |”). */
const RE_PERSON_CELL =
  /^[ \t]*(?:imię[ \t]+i[ \t]+nazwisko|nazwisko[ \t]+i[ \t]+imię|imię|nazwisko|pacjent(?:ka)?|osoba|uczestni[a-ząćęłńóśźż]*|wnioskodawc[a-ząćęłńóśźż]*|pesel)(?:[ \t]+(?:pacjent|chor|ucznia|dziecka)[a-ząćęłńóśźż]*)?[ \t]*$/i;
/**
 * Karta osoby dla wiersza tabeli pionowej: cardSignal albo wiersz z etykietą osoby i wartością w tej
 * samej tabeli. „Imię i nazwisko:” z dwukropkiem nie występuje w tabeli, a maska osoby pojawia się
 * dopiero po przebiegu osób, więc bez tego pierwsza redakcja zostawiała stopień jawny, a ponowna go
 * zakrywała.
 */
function verticalCard(ctx: RedactCtx, lines: string[], i: number, near: string): 0 | 1 | 2 {
  const card = cardSignal(ctx, near);
  if (card > 0) return card;
  return tablePersonAt(lines, i) ? (hasMedVocab(near) ? 2 : 1) : 0;
}
/**
 * Czy tabela Markdown z wierszem `i` ma wiersz z etykietą osoby i wartością. Liczone raz na tablicę
 * wierszy jednym przejściem po wszystkich tabelach: przechodzenie całej tabeli przy każdym jej
 * wierszu dawało czas kwadratowy.
 */
let personTableLines: string[] | null = null;
let personTableFlags: Uint8Array = new Uint8Array(0);
function tablePersonAt(lines: string[], i: number): boolean {
  if (lines !== personTableLines) {
    personTableLines = lines;
    personTableFlags = new Uint8Array(lines.length);
    for (let a = 0; a < lines.length; ) {
      if (!RE_MD_ROW.test(lines[a])) {
        a++;
        continue;
      }
      let b = a;
      let person = false;
      for (; b < lines.length && RE_MD_ROW.test(lines[b]); b++) {
        if (person) continue;
        const cells = lines[b].trim().replace(/^\|/, '').replace(/\|$/, '').split('|');
        const v = cells[1]?.trim() ?? '';
        // wartość osoby: imię z wielkiej litery, numer albo maska; opis pola w specyfikacji („wymagane”) nie
        person =
          cells.length >= 2 &&
          RE_PERSON_CELL.test(cells[0]) &&
          /[\p{Lu}\d[]/u.test(v) &&
          !RE_BLANK_FORM.test(v);
      }
      if (person) personTableFlags.fill(1, a, b);
      a = b;
    }
  }
  return personTableFlags[i] === 1;
}

/* ── Sekcje opisowe dokumentacji ── */

/**
 * Nagłówki opisu przebiegu w dokumentacji osoby („W wywiadzie:”, „Przebieg:”, „Tryb przyjęcia:”, „Choroba:”,
 * „Leczenie:”, „Skutki wypadku”, „Opis obrażeń:”). Przebieg i opis zdarzenia to relacja, a nie dokumentacja,
 * więc zostają poza zbiorem. Te same słowa stoją w protokole kontroli i regulaminie
 * („Przebieg: kontrolę rozpoczęto…”), więc sekcja działa tylko w piśmie o jednej osobie (singlePersonDoc)
 * i ze słownictwem medycznym w sekcji albo obok.
 */
const WEAK_HEADER = `(?:w${SP})?wywiad(?:zie)?(?:${SP}(?:lekarski|chorobowy|medyczny))?|przebieg(?:${SP}(?:leczenia|choroby|hospitalizacji|pobytu))?|tryb${SP}przyjęcia|choroba|leczenie|skutki${SP}(?:wypadku|zdarzenia|urazu)|opis${SP}(?:obrażeń|urazu|stanu)`;
const RE_WEAK_SECTION = new RegExp(
  String.raw`^(${SP0}${HEAD_MARK}${HEAD_ADJ}(?:${WEAK_HEADER})${SP0}${HEAD_PAREN}(?::${SP0}|$))([^\n]*)`,
  'i',
);
/** Wiersz, który zaczyna nową sekcję albo pole („Badania:”, „Lekarz prowadzący:”, „III. Dokumentacja”). */
const RE_ROMAN_HEAD = new RegExp(`^${SP0}(?:[IVX]{1,4}\\.|\\d{1,2}\\.|[A-Z]\\.)${SP}[${UP}]`);
/** Data urodzenia osoby w piśmie („ur. 17.03.1968”, „ur. dnia siedemnastego marca”). */
const RE_BORN_MARK = nb(`ur\\.${SP0}(?:dnia${SP})?[\\d${LETTER}]`);
const RE_IN_CASE_OF = nb(`w${SP}sprawie${SP0}:?\\s{0,4}(?:Pan|Pani)${NLA}`, 'i');
/**
 * Pismo o jednej osobie: karta pacjenta, pole osoby, PESEL, data urodzenia albo „w sprawie: Pana …”,
 * a PESEL i „ur.” najwyżej dwa razy (wykaz wielu osób to nie dokumentacja jednej osoby).
 */
function singlePersonDoc(ctx: RedactCtx): boolean {
  const t = ctx.text;
  const count = (needle: string): number => {
    let n = 0;
    for (let i = t.indexOf(needle); i >= 0 && n < 3; i = t.indexOf(needle, i + needle.length)) n++;
    return n;
  };
  if (count(ctx.M.PESEL) > 2 || (t.match(/(?:^|[^\p{L}])ur\./gu)?.length ?? 0) > 2) return false;
  return cardDocSignal(ctx) > 0 || mtest(RE_BORN_MARK, t) || mtest(RE_IN_CASE_OF, t);
}
/** Treść sekcji opisowej: słownictwo medyczne, choroba, lek, dawka albo stan opieki. */
const proseMedical = (s: string): boolean =>
  hasMedVocab(s) || mtest(RE_CARE_STATE, s) || mtest(RE_HAS_DOSE, s);
/**
 * Fragmenty sekcji opisowej, które zostają jawne: placówka i instytucja z przyimkiem („do Szpitala
 * Miejskiego w Inowrocławiu”, „z SOR”), nazwa po przyimku („przez Zespół Ratownictwa Medycznego”), nawias
 * i odesłanie do przepisu („(art. 23 ust. 1 ustawy…)”), data, inna maska. Każda gałąź ma ograniczoną długość.
 */
const PROSE_PREP = `(?:(?:w|we|do|przez|z|ze|na|od|u|przy)${SP})`;
const PROSE_NAME_TAIL = `(?:${SP}(?:[${UP}][${LETTER}.-]*|im\\.|nr|i|w|we|ds\\.|dla|\\d{1,4})){0,8}`;
const RE_PROSE_KEEP = new RegExp(
  `${NOT_LETTER_BEFORE}${PROSE_PREP}?(?:${PLACE_NOUN}|${INST_ABBR})${PROSE_NAME_TAIL}` +
    `|${NOT_LETTER_BEFORE}${PROSE_PREP}[„"]?[${UP}][${LO}]{2,}(?:${SP}[${UP}][${LETTER}-]+){0,5}` +
    `|\\([^()\\n]{0,120}?(?:art\\.|ust\\.|ustaw|${PLACE_NOUN}|${INST_ABBR})[^()\\n]{0,120}?\\)` +
    `|${NOT_LETTER_BEFORE}art\\.${SP0}\\d+[a-z]?(?:${SP}(?:ust|pkt|§)\\.?${SP0}\\d+[a-z]?)*(?:${SP}(?:ustawy|kodeksu|kk|kpk|kc)(?:${SP}[${LO}]+){0,6})?` +
    `|\\[[^\\]\\n]{2,40}\\]` +
    `|${NOT_LETTER_BEFORE}\\d{1,2}[./:]\\d{1,2}(?:[./]\\d{2,4})?${NLA}`,
  'g',
);
/** Człon bez danej o zdrowiu: odpowiedź przecząca, norma, sam spójnik albo przyimek. */
const RE_PROSE_EMPTY = atStart(
  `(?:i|oraz|a|ale|lub|albo|w|we|z|ze|do|na|od|po|przez|przy|u|że|co|jak|gdzie|skąd|który|która|które)?$`,
  'i',
);
/**
 * Człony sekcji opisowej do maski: każdy fragment członu poza fragmentami jawnymi (RE_PROSE_KEEP)
 * i poza odpowiedzią przeczącą. Maska w środku członu łączy się z resztą członu w jedną maskę, więc
 * ponowna redakcja wyniku niczego nie zmienia.
 */
function maskProse(ctx: RedactCtx, s: string): string {
  const mask = ctx.M.ZDROWIE;
  const cuts: [number, number][] = [];
  RE_PROSE_KEEP.lastIndex = 0;
  for (let m = RE_PROSE_KEEP.exec(s); m; m = RE_PROSE_KEEP.exec(s)) {
    if (m[0] !== mask) cuts.push([m.index, m.index + m[0].length]);
  }
  // osoba z nazwy („Bartosz Leśniak”) też zostaje jawna dla przebiegu osób
  RE_CAP_PAIR.lastIndex = 0;
  for (let m = RE_CAP_PAIR.exec(s); m; m = RE_CAP_PAIR.exec(s)) {
    if (isGivenName(m[1]) || isGivenName(m[2])) cuts.push([m.index, m.index + m[0].length]);
  }
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (
      depth === 0 &&
      (c === ',' ||
        c === ';' ||
        ((c === '.' || c === '!' || c === '?') &&
          (i + 1 >= s.length || /[ \t]/.test(s[i + 1])) &&
          !RE_ABBR_END.test(s.slice(Math.max(0, i - 6), i))))
    ) {
      cuts.push([i, i + 1]);
    }
  }
  cuts.sort((a, b) => a[0] - b[0]);
  let out = '';
  let pos = 0;
  const flush = (end: number): void => {
    const seg = s.slice(pos, end);
    const lead = /^\s*/.exec(seg)?.[0].length ?? 0;
    const core = seg.slice(lead, trimEndLen(seg, seg.length));
    const words = core.split(mask).join(' ').trim();
    if (
      !/\p{L}{2}/u.test(words) ||
      mtest(RE_PROSE_EMPTY, words) ||
      mtest(RE_NEGATIVE, words) ||
      mtest(RE_FIELD_NEGATIVE, words)
    )
      out += seg;
    else out += `${seg.slice(0, lead)}${ctx.hit('ZDROWIE')}${seg.slice(lead + core.length)}`;
  };
  for (const [a, b] of cuts) {
    if (b <= pos) continue;
    if (a > pos) flush(a);
    out += s.slice(Math.max(a, pos), b);
    pos = b;
  }
  flush(s.length);
  pos = s.length;
  return out;
}

/* ── Kolumna uwag w tabeli osób ── */

/**
 * Nagłówek kolumny uwag albo obserwacji („Uwagi”, „Uwagi patrolu”, „Co wyszło”, „Stan”, „Obserwacje”,
 * „Przebieg”, „Wynik”), z jednostką w nawiasie albo bez („Wynik (mg/l)”).
 */
const NOTE_UNIT = String.raw`\((?:mg${SP0}\/${SP0}(?:l|dl|dm3)|‰|promil[aei]?|mmol${SP0}\/${SP0}l)\)`;
const RE_NOTE_HEAD = new RegExp(
  `^${SP0}(?:uwagi(?:${SP}[${LO}]+)?|co${SP}wyszło|stan|obserwacj[ae]|przebieg|wynik(?:i|${SP}badania)?)(?:${SP0}(${NOTE_UNIT}))?${SP0}$`,
  'i',
);
const RE_NOTE_UNIT_ONLY = new RegExp(`^${SP0}${NOTE_UNIT}${SP0}$`, 'i');
/** Komórki wiersza tabeli wyrównanej odstępami: rozdzielone co najmniej dwiema spacjami albo tabulatorem. */
const RE_CELL_GAP = /[ \t]{2,}|\t/;
/**
 * Objaw w uwagach do osoby: zamknięty zbiór ogólnych objawów (ból, gorączka, duszność, wymioty, obrzęk,
 * odwodnienie i podobne), uraz z częścią ciała albo sama część ciała w dopełniaczu („skrzywienie
 * kręgosłupa”). Tylko w kolumnie uwag tabeli z osobą, nie w zwykłym tekście.
 */
const RE_NOTE_SYMPTOM = nb(
  `(?:ból${L}|bole${L}|dolegliwoś${L}|dusznoś${L}|zawrot${L}|nudnoś${L}|wymiot${L}|gorączk${L}|kaszel|kaszl${L}|krwawieni${L}|drętwieni${L}|obrzęk${L}|odwodni${L}|biegunk${L}|omdl${L}|drgawk${L}|wysypk${L}|osłabieni${L}|(?:${ANATOMY}))${NLA}`,
  'i',
);
const RE_NOTE_NUMBER = /^[ \t]*[\dO][,.][\dOl]{1,3}[ \t]*$/;
const noteMedical = (s: string): boolean =>
  hasMedVocab(s) || mtest(RE_CARE_STATE, s.trim()) || mtest(RE_NOTE_SYMPTOM, s);
/** Człony komórki uwag po przecinku poza nawiasem: człon z objawem albo słownictwem medycznym dostaje maskę. */
function maskNoteCell(ctx: RedactCtx, cell: string, unit: boolean): string {
  const mask = ctx.M.ZDROWIE;
  if (unit && RE_NOTE_NUMBER.test(cell)) {
    const v = cell.trim();
    return cell.replace(v, ctx.hit('ZDROWIE'));
  }
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < cell.length; i++) {
    const c = cell[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if ((c === ',' || c === ';') && depth === 0) {
      parts.push(cell.slice(from, i));
      from = i;
    }
  }
  parts.push(cell.slice(from));
  return parts
    .map((part) => {
      const lead = /^[,;\s]*/.exec(part)?.[0] ?? '';
      const core = part.slice(lead.length, trimEndLen(part, part.length));
      if (!core || core.includes(mask) || !noteMedical(core)) return part;
      return `${lead}${ctx.hit('ZDROWIE')}${part.slice(lead.length + core.length)}`;
    })
    .join('');
}
/**
 * Kolumna uwag w tabeli z osobą (Markdown albo wyrównanej odstępami): komórka dzielona na człony, maska
 * na członie z objawem; w kolumnie z jednostką w nagłówku („Wynik (mg/l)”) cała wartość liczbowa. Wiersz
 * bez osoby („| 12 | brak rzutnika |”), cennik i wykaz sal zostają. W tabeli wyrównanej kolumna liczona
 * od prawej, bo maski osoby i daty zmieniają szerokość komórek; wiersz z dużym wcięciem to ciąg dalszy
 * uwag poprzedniego wiersza z osobą.
 */
function maskNoteColumns(ctx: RedactCtx): void {
  if (!/uwagi|co wyszło|stan|obserwacj|przebieg|wynik/i.test(ctx.text)) return;
  const raw = ctx.text.split('\n');
  const cr = raw.map((l) => l.endsWith('\r'));
  const lines = raw.map((l, i) => (cr[i] ? l.slice(0, -1) : l));
  const sameLines = tableRows?.lines === lines.length;
  const personIn = (line: string, r: number): boolean =>
    (sameLines && !!tableRows?.rows.has(r)) ||
    line.includes(ctx.M.IMIE) ||
    line.includes(ctx.M.PESEL) ||
    namePairAt(line) >= 0;
  let changed = false;
  for (let h = 0; h < lines.length; h++) {
    const head = lines[h];
    const md = RE_MD_ROW.test(head) && h + 1 < lines.length && isMdRuleRow(lines[h + 1]);
    const heads = md
      ? head.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
      : head.trim().split(RE_CELL_GAP);
    if (heads.length < 2) continue;
    // kolumny uwag liczone od prawej; jednostka w nagłówku albo w wierszu pod nim („Wynik⏎(mg/l)”)
    const notes = new Map<number, boolean>();
    heads.forEach((c, i) => {
      const m = RE_NOTE_HEAD.exec(c);
      if (m) notes.set(heads.length - 1 - i, !!m[1]);
    });
    if (!notes.size) continue;
    let r = md ? h + 2 : h + 1;
    if (!md && r < lines.length && RE_NOTE_UNIT_ONLY.test(lines[r])) {
      for (const k of notes.keys()) notes.set(k, true);
      r++;
    }
    let rowPerson = false;
    for (; r < lines.length && lines[r].trim() && (!md || RE_MD_ROW.test(lines[r])); r++) {
      const line = lines[r];
      const lead = /^[ \t]*/.exec(line)?.[0] ?? '';
      const cont = !md && lead.length >= 8;
      if (!cont) rowPerson = personIn(line, r);
      if (!rowPerson) continue;
      if (md) {
        const a = line.indexOf('|');
        const b = line.lastIndexOf('|');
        const cells = line.slice(a + 1, b).split('|');
        if (cells.length !== heads.length) continue;
        const next = cells.map((c, i) => {
          const unit = notes.get(cells.length - 1 - i);
          return unit === undefined ? c : maskNoteCell(ctx, c, unit);
        });
        const out = `${line.slice(0, a + 1)}${next.join('|')}${line.slice(b)}`;
        if (out !== line) {
          lines[r] = out;
          changed = true;
        }
        continue;
      }
      // tabela wyrównana: granice komórek z odstępów, kolumny od prawej
      const spans: [number, number][] = [];
      const gap = /[ \t]{2,}|\t/g;
      let at = lead.length;
      for (let g = gap.exec(line.slice(at)); ; g = gap.exec(line.slice(at))) {
        if (!g) {
          spans.push([at, trimEndLen(line, line.length)]);
          break;
        }
        spans.push([at, at + g.index]);
        at += g.index + g[0].length;
        gap.lastIndex = 0;
      }
      if (!cont && spans.length < 2) continue;
      let out = '';
      let last = 0;
      spans.forEach(([a, b], i) => {
        const fromRight = spans.length - 1 - i;
        const unit = cont ? (fromRight === 0 ? false : undefined) : notes.get(fromRight);
        if (unit === undefined || a >= b) return;
        const cell = line.slice(a, b);
        const v = maskNoteCell(ctx, cell, unit);
        if (v === cell) return;
        out += line.slice(last, a) + v;
        last = b;
      });
      if (last) {
        lines[r] = out + line.slice(last);
        changed = true;
      }
    }
    h = r - 1;
  }
  if (changed) ctx.text = lines.map((l, i) => (cr[i] ? `${l}\r` : l)).join('\n');
}

/** Rozpoznania i leki w sekcjach karty. Zalecenia nie są maskowane w całości, tylko wiersze z lekiem. */
function maskSections(ctx: RedactCtx): void {
  // Wiersze bez „\r” (plik z Windows): inaczej „$” w regułach wiersza nie trafia, a maska zjada „\r”.
  const raw = ctx.text.split('\n');
  const cr = raw.map((l) => l.endsWith('\r'));
  const lines = raw.map((l, i) => (cr[i] ? l.slice(0, -1) : l));
  let mode: Mode | null = null;
  let card: 0 | 1 | 2 = 0;
  let strict = false;
  let medCtx = false;
  let near = '';
  let strong = false;
  const out: string[] = [];
  // sekcja opisowa w toku (do pustego wiersza albo nowego nagłówka) i wiersz nagłówka bez dwukropka
  let prose = false;
  let bareAt = -1;
  let single: boolean | null = null;
  const isSingle = (): boolean => (single ??= singlePersonDoc(ctx));
  // Wartość z już zakrytą daną zostaje bez zmian: ponowna redakcja wyniku nie może rozszerzać masek.
  const ownIsHealth = (m: Mode, own: string, cardOf?: 0 | 1 | 2): boolean => {
    if (own.includes(ctx.M.ZDROWIE) || mtest(RE_FIELD_ORG, own.trim())) return false;
    return m === 'field'
      ? fieldValueIsHealth(ctx, near, own, strong, cardOf)
      : valueIsHealth(m, own, strict, medCtx);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (prose) {
      if (!line.trim()) {
        if (bareAt === i - 1) {
          out.push(line);
          continue;
        }
        prose = false;
      } else if (
        mtest(RE_OTHER_LABEL, line) ||
        mtest(RE_ROMAN_HEAD, line) ||
        mtest(RE_SECTION, line) ||
        mtest(RE_WEAK_SECTION, line) ||
        RE_MD_ROW.test(line)
      ) {
        prose = false;
      } else {
        const mk = RE_FIELD_ITEM.exec(line)?.[0] ?? /^[ \t]*/.exec(line)?.[0] ?? '';
        out.push(`${mk}${maskProse(ctx, line.slice(mk.length))}`);
        continue;
      }
    }
    // Tabela Markdown z kolumną rozpoznania albo leków: komórki w wierszach z osobą.
    if (
      RE_MD_ROW.test(line) &&
      i + 1 < lines.length &&
      isMdRuleRow(lines[i + 1]) &&
      line.split('|').some((c) => RE_HEADER_CELL.test(c))
    ) {
      i = maskTableColumns(ctx, lines, i, out);
      mode = null;
      continue;
    }
    // To samo z TAB-em, średnikiem albo kolumnami wyrównanymi spacjami.
    if (!prose && (i === 0 || !lines[i - 1].trim() || !delimOf(lines[i - 1]))) {
      const end = maskDelimitedColumns(ctx, lines, i, out);
      if (end >= i) {
        i = end;
        mode = null;
        continue;
      }
    }
    // Nagłówek bez dwukropka w osobnym wierszu („Rozpoznanie”, a pod nim akapit opinii): dalej tylko
    // wiersze z nazwą choroby, tak jak przy nagłówku „Diagnoza:”.
    if (mtest(RE_SECTION_BARE, line) && (i === 0 || !lines[i - 1].trim()) && lines[i + 1]?.trim()) {
      mode = 'diag';
      strict = true;
      medCtx = hasMedVocab(headerContext(lines, i));
      card = 0;
      out.push(line);
      continue;
    }
    // „1. Sytuacja zdrow. [osoba]” nad listą: pozycje listy jak wartości pola.
    if (
      mtest(RE_FIELD_BARE, line) &&
      (lines[i + 1]?.trim() || (lines[i + 1] !== undefined && lines[i + 2]?.trim()))
    ) {
      mode = 'field';
      bareAt = i;
      near = headerContext(lines, i);
      strong = mtest(RE_FIELD_STRONG, line.replace(RE_HEAD_LEAD, '').trim().replace(/\s+/g, ' '));
      out.push(line);
      continue;
    }
    // Sekcja opisowa („W wywiadzie: …”, „Przebieg: …”, „I. Wywiad”): człony do pustego wiersza, w piśmie
    // o jednej osobie i ze słownictwem medycznym w sekcji albo obok.
    const weak = RE_SECTION.test(line) ? null : RE_WEAK_SECTION.exec(line);
    if (weak && isSingle()) {
      const nearW = headerContext(lines, i);
      let body = weak[2];
      for (
        let k = i + 1;
        k < lines.length && k <= i + 30 && (lines[k].trim() || (k === i + 1 && !weak[2].trim()));
        k++
      )
        body += `\n${lines[k]}`;
      if (proseMedical(body) || (weak[2].trim() !== '' && proseMedical(nearW))) {
        out.push(`${weak[1]}${maskProse(ctx, weak[2])}`);
        prose = true;
        bareAt = weak[2].trim() ? -1 : i;
        mode = null;
        continue;
      }
    }
    const head = RE_SECTION.exec(line);
    // Tabela pionowa „| Stopień niepełnosprawności | znaczny |” poza wierszem nagłówka tabeli, w piśmie o osobie.
    const cell = head ? null : RE_SECTION_CELL.exec(line);
    if (cell && i > 0 && RE_MD_ROW.test(lines[i - 1]) && !isMdRuleRow(lines[i + 1] ?? '')) {
      const name = cell[2].replace(/\s+/g, ' ');
      const m = modeOf(name);
      near = headerContext(lines, i);
      strong = mtest(RE_FIELD_STRONG, name);
      medCtx = mtest(RE_MEDICAL_HEAD, name) || hasMedVocab(near);
      strict = mtest(RE_STRICT_HEAD, name);
      const v = cell[3];
      const t = v.trim();
      const cardOf = verticalCard(ctx, lines, i, near);
      if (m !== 'advice' && t && cardOf > 0 && ownIsHealth(m, t, cardOf)) {
        out.push(`${cell[1]}${v.replace(t, ctx.hit('ZDROWIE'))}${cell[4]}`);
      } else out.push(line);
      mode = null;
      continue;
    }
    if (head) {
      // Pozycja listy pod polem („– rozpozn.: …”, „– leki wg karty: …”): po niej lista pola trwa dalej.
      const inField: { near: string; strong: boolean } | null =
        mode === 'field' && RE_FIELD_ITEM.test(line) ? { near, strong } : null;
      const name = head[2].replace(/\s+/g, ' ');
      mode = modeOf(name);
      strict = mtest(RE_STRICT_HEAD, name);
      near = headerContext(lines, i);
      strong = mtest(RE_FIELD_STRONG, name);
      // Nagłówek wieloznaczny („Rozpoznanie:”, „Leki:”) potrzebuje słownictwa medycznego obok.
      medCtx = mtest(RE_MEDICAL_HEAD, name) || hasMedVocab(near);
      card = mode === 'diag' && !strict ? cardSignal(ctx, near) : 0;
      const value = head[3];
      const lead = /^[ \t]*/.exec(value)?.[0] ?? '';
      const rest = value.slice(lead.length);
      // Wartość w tym samym wierszu: do końca zdania albo wiersza („brak danych. Pacjent wypisany.”
      // to odpowiedź „brak danych”), a przed imieniem i nazwiskiem, które należy do osoby.
      const cut = mode === 'field' ? fieldCut(rest) : valueEnd(rest);
      const own = rest.slice(0, cut);
      if (mode !== 'advice' && own.trim() && ownIsHealth(mode, own)) {
        out.push(`${head[1]}${lead}${ctx.hit('ZDROWIE')}${rest.slice(cut)}`);
        mode = null; // lista w kolejnych wierszach następuje tylko po pustym nagłówku
      } else {
        out.push(line);
        if (value.trim()) mode = null;
      }
      if (inField && mode === null) {
        mode = 'field';
        ({ near, strong } = inField);
      }
      continue;
    }
    // Pole w środku wiersza po końcu zdania: tylko wartość do końca tego zdania.
    const mid = RE_SECTION_MID.exec(line);
    if (mid && /^\p{Lu}/u.test(mid[2])) {
      const name = mid[2].replace(/\s+/g, ' ');
      const m = modeOf(name);
      const at = mid.index + mid[0].length;
      const lead = /^[ \t]*/.exec(line.slice(at))?.[0] ?? '';
      const rest = line.slice(at + lead.length);
      // otoczenie z początkiem tego wiersza: tam stoi zwykle lekarz albo placówka, która wydała orzeczenie
      near = `${headerContext(lines, i)}\n${line.slice(Math.max(0, mid.index - SPAN), mid.index)}`;
      strong = mtest(RE_FIELD_STRONG, name);
      medCtx = mtest(RE_MEDICAL_HEAD, name) || hasMedVocab(near);
      strict = mtest(RE_STRICT_HEAD, name);
      const cut = m === 'field' ? fieldCut(rest) : valueEnd(rest);
      const own = rest.slice(0, cut);
      if (
        m !== 'advice' &&
        own.trim() &&
        (m === 'field' || cardSignal(ctx, near) > 0) &&
        ownIsHealth(m, own)
      ) {
        out.push(`${line.slice(0, at)}${lead}${ctx.hit('ZDROWIE')}${rest.slice(cut)}`);
        mode = null;
        continue;
      }
    }
    if (mode === null || mode === 'field') {
      const subject = maskSubjectLine(ctx, line, headerContext(lines, i));
      if (subject !== null) {
        out.push(subject);
        continue;
      }
    }
    if (mode === null) {
      out.push(line);
      continue;
    }
    if (!line.trim()) {
      if (mode !== 'field' || bareAt !== i - 1) mode = null;
      out.push(line);
      continue;
    }
    if (mode === 'field') {
      // Pozycja listy pod polem opisu stanu: do ogona z nazwą własną.
      const m = RE_FIELD_ITEM.exec(line)?.[0] ?? '';
      const rest = line.slice(m.length);
      const cut = fieldCut(rest, true);
      const own = rest.slice(0, cut);
      if (
        m &&
        rest.length <= 240 &&
        !mtest(RE_OTHER_LABEL, rest) &&
        fieldValueIsHealth(ctx, near, own, strong)
      ) {
        out.push(`${m}${ctx.hit('ZDROWIE')}${rest.slice(cut)}`);
        continue;
      }
      // Akapit opisu pod polem („9. Aktualny stan zdrowia (…):⏎   Nastrój obniżony, …”, „II. Badanie
      // przedmiotowe⏎⏎Przytomny, …”): człony akapitu w piśmie o osobie, do pustego wiersza.
      if (
        !m &&
        !mtest(RE_OTHER_LABEL, line) &&
        !line.includes(ctx.M.ZDROWIE) &&
        cardSignal(ctx, near) > 0 &&
        (strong || proseMedical(line))
      ) {
        out.push(maskProse(ctx, line));
        prose = true;
        mode = null;
        continue;
      }
      mode = null;
      out.push(line);
      continue;
    }
    if (mode === 'advice') {
      // W zaleceniach tylko wiersz „lek dawka”; reszta („kontrola w poradni za 4 tygodnie”) zostaje.
      const m = RE_LIST_MARK.exec(line)?.[0] ?? '';
      if (!mtest(RE_OTHER_LABEL, line) && valueIsHealth('advice', line, false, medCtx))
        out.push(`${m}${ctx.hit('ZDROWIE')}`);
      else if (
        line.length <= 120 &&
        !mtest(RE_OTHER_LABEL, line) &&
        !mtest(RE_SENTENCE_BREAK, line)
      )
        out.push(line);
      else {
        mode = null;
        out.push(line);
      }
      continue;
    }
    const body = line.replace(RE_LIST_MARK, '').trim();
    const item = strict ? hasIcd(body) || hasDisease(body) : isListItem(line, mode === 'drug');
    const health =
      item && !mtest(RE_OTHER_LABEL, line) && valueIsHealth(mode, line, strict, medCtx);
    const cardDiag =
      mode === 'diag' &&
      card > 0 &&
      isCardDiagLine(body) &&
      (card === 2 || mtest(RE_DIAG_WORD, body));
    if (health || cardDiag) {
      const m = RE_LIST_MARK.exec(line)?.[0] ?? /^[ \t]*/.exec(line)?.[0] ?? '';
      const rest = line.slice(m.length);
      // długa pozycja: do końca pierwszego zdania, dalszy ciąg wiersza zostaje
      const end =
        body.length > 120 || mtest(RE_SENTENCE_BREAK, body)
          ? valueEnd(rest)
          : trimEndLen(rest, rest.length);
      out.push(`${m}${ctx.hit('ZDROWIE')}${rest.slice(end)}`);
      continue;
    }
    mode = null;
    out.push(line);
  }
  ctx.text = out.map((l, i) => (cr[i] ? `${l}\r` : l)).join('\n');
}

/* ── Kody ICD-10 ── */

/**
 * Kod po słowie, które go zapowiada: „rozpoznanie F32.1”, „z rozpoznaniem: J45.0”, „kod choroby
 * E10.9”, „(ICD-10: K50.0)”, „diagnoza I10”, „L4 z kodem F32”. Kolejne kody wyliczenia też
 * („J45.0, I10 i E11”). Słabsze zapowiedzi potrzebują potwierdzenia w oknie (patrz icdAnchorOk).
 */
const ICD_ANCHOR = String.raw`(?:${NOT_LETTER_BEFORE}(?:[Rr]ozpoznani(?:e|a|u|em)|[Rr]ozp\.|[Dd]iagnoz(?:a|y|ie|ą|ę)|[Kk]od(?:em|u)?(?:${SP}(?:choroby|jednostki${SP}chorobowej|rozpoznania|ICD(?:-?1[01])?))?|ICD(?:-?1[01])?|ROZPOZNANIE))`;
const ICD_SEP = `(?:${SP0},${SP0}|${SP0};${SP0}|${SP}(?:i|oraz)${SP})`;
// Jeden odstęp z opcjonalnym znakiem: dwa sąsiednie [ \t]* cofały się kwadratowo na długich odstępach.
const RE_ICD_ANCHORED = new RegExp(
  String.raw`(${ICD_ANCHOR}${SP0}(?:[(:\-–]${SP0})?)(${ICD_ANCH}(?:${ICD_SEP}${ICD_ANCH})*)${ICD_END}`,
  'g',
);
const RE_ICD_CODE = new RegExp(ICD_ANCH, 'g');

/**
 * „rozpoznanie”, „kod choroby” zapowiadają kod same. „Diagnoza” i „rozp.” tylko ze słownictwem
 * medycznym obok (kody błędów AGD: „diagnoza: E18”), sama etykieta „ICD-10” tylko przy osobie
 * albo kotwicy silnej (nazwa programu NFZ), samo „kod”/„z kodem” tylko przy kotwicy silnej („L4 z kodem F32”).
 */
/**
 * Zdanie słownikowe, statystyczne albo przepis o kodzie, a nie rozpoznanie osoby: „Kod choroby J18.9
 * oznacza…”, „(opis w słowniku ICD-10)”, „w 2025 r. zgłoszono 1,2 mln porad”, „Rozpoznanie E11 nie
 * jest wymagane do refundacji”.
 */
const RE_ICD_GENERAL = nb(
  `(?:oznacza(?:ją)?|dotycz${L}|opis${L}|słownik${L}|przypadków|porad|mln|liczb(?:a|y|ie|ę|ą)|statystyk${L}|klasyfikacj${L}|(?:nie${SP})?(?:jest|są)${SP}wymagan${L}|tys\\.|pacjentów|zachorowa(?:ń|nia|nie)|chorych)${NOT_LETTER_AFTER}`,
  'i',
);
/** Etykieta formularza na początku wiersza („Kod choroby: F32”, „Rozpoznanie: J45.0”). */
const RE_LINE_LABEL_BEFORE = /(?:^|\n)[ \t]*(?:[-•*][ \t]*|\d{1,2}[.)][ \t]*)?$/;
/** „Rozpoznanie:” tuż przed etykietą ICD („Rozpoznanie: ICD10 F32.1”). */
const RE_DIAG_LABEL_BEFORE = /rozpoznani[ea][ \t]*:[ \t]*$/i;
/** e-ZLA: „niezdolność do pracy (kod choroby: …)” to zwolnienie konkretnej osoby. */
const RE_SICK_LEAVE = nb(`niezdolnoś${L}${SP}do${SP}pracy${NOT_LETTER_AFTER}`, 'i');

/**
 * Etykieta formularza na początku wiersza zapowiada kod sama, o ile zdanie nie jest słownikowe
 * ani statystyczne. W zdaniu każda zapowiedź („rozpoznanie”, „kod choroby”) potrzebuje osoby
 * obok, kotwicy silnej (wypis, zaświadczenie lekarskie) albo zakrytej już danej o zdrowiu. „Diagnoza” i „rozp.” dodatkowo
 * słownictwa medycznego (kody błędów AGD: „diagnoza: E18”), samo „kod”/„z kodem” kotwicy silnej
 * („L4 z kodem F32”), a sama etykieta „ICD-10” osoby albo kotwicy silnej (nazwa programu NFZ).
 */
function icdAnchorOk(
  whole: string,
  starts: number[],
  offset: number,
  end: number,
  pre: string,
  mask: string,
): boolean {
  const a = pre.trim();
  const w = windowAt(whole, starts, offset, end);
  if (mtest(RE_ICD_GENERAL, sentenceAt(whole, starts, offset, end))) return false;
  // samo „kod”/„z kodem” (bez „choroby”); „kodem choroby” nie może cofnąć się do „kod” + „em…”
  if (/^kod(?:em|u)?(?![a-z]|[ \t]+[a-zA-Z])/i.test(a)) return mtest(RE_STRONG, w);
  if (/^(?:diagnoz|rozp\.)/i.test(a) && !hasMedVocab(w)) return false;
  const lineStart = mtest(RE_LINE_LABEL_BEFORE, lookBack(whole, offset, 12));
  // Etykieta „ICD-10:”, „ICD10” na początku wiersza albo zaraz po „Rozpoznanie:” to pole karty;
  // w zdaniu („program B.29 (ICD-10: G35)”) dalej potrzebuje osoby albo kotwicy silnej.
  if (/^ICD/.test(a) && (lineStart || mtest(RE_DIAG_LABEL_BEFORE, lookBack(whole, offset, 30))))
    return true;
  if (a.endsWith(':') && lineStart && !/^ICD/.test(a)) return true;
  if (
    mtest(RE_STRONG, w) ||
    w.includes(mask) ||
    personNear(whole, sentenceAt(whole, starts, offset, end), offset, end)
  )
    return true;
  return /^kod/i.test(a) && mtest(RE_SICK_LEAVE, w);
}

function maskIcdAnchored(ctx: RedactCtx): void {
  const starts = sentenceStarts(ctx.text);
  ctx.text = ctx.text.replace(
    RE_ICD_ANCHORED,
    (m: string, pre: string, codes: string, offset: number, whole: string) => {
      if (!icdAnchorOk(whole, starts, offset, offset + m.length, pre, ctx.M.ZDROWIE)) return m;
      const masked = codes.replace(RE_ICD_CODE, (c) => (ICD_ONLY.test(c) ? ctx.hit('ZDROWIE') : c));
      return `${pre}${masked}`;
    },
  );
  // „leczony z powodu S82.6”: kod bez spacji po literze, przy osobie albo słowie medycznym w zdaniu
  // („z powodu W 12 godzin opóźnienia” to nie kod).
  const starts2 = sentenceStarts(ctx.text);
  ctx.text = ctx.text.replace(
    RE_ICD_CAUSE,
    (m: string, pre: string, codes: string, offset: number, whole: string) => {
      const end = offset + m.length;
      const sentence = sentenceAt(whole, starts2, offset, end);
      if (mtest(RE_ICD_GENERAL, sentence) || isGenericRule(sentence)) return m;
      const w = windowAt(whole, starts2, offset, end);
      if (
        !(
          mtest(RE_STRONG, w) ||
          mtest(RE_WEAK, sentence.replace(m, ' ')) ||
          personNear(whole, sentence, offset, end)
        )
      )
        return m;
      return `${pre}${codes.replace(new RegExp(ICD, 'g'), () => ctx.hit('ZDROWIE'))}`;
    },
  );
}
const ICD_DOT = String.raw`[A-TV-Z]\d{2}\.\d{1,2}`;
const RE_ICD_PAREN_DOT = new RegExp(
  String.raw`(\(${SP0})(${ICD_DOT}(?:${ICD_SEP}${ICD_DOT})*)${SP0}\)`,
  'g',
);
const RE_ICD_CAUSE = new RegExp(
  `(${NOT_LETTER_BEFORE}[Zz]${SP}powodu${SP})(${ICD}(?:${ICD_SEP}${ICD})*)${ICD_END}`,
  'g',
);

/**
 * Kod z podkategorią w nawiasie w zdaniu („orzeczenie (F84.0) wydano…”, „leczy się (F33.1)”), po frazach,
 * żeby kod tuż po zakrytej chorobie wszedł do jej maski. Kotwica medyczna albo osoba przy chorobie; sama
 * litera z cyframi bez kropki to częściej numer sali czy pozycji.
 */
function maskIcdInParens(ctx: RedactCtx): void {
  const starts3 = sentenceStarts(ctx.text);
  ctx.text = ctx.text.replace(
    RE_ICD_PAREN_DOT,
    (m: string, pre: string, codes: string, offset: number, whole: string) => {
      const end = offset + m.length;
      const sentence = sentenceAt(whole, starts3, offset, end);
      if (mtest(RE_ICD_GENERAL, sentence) || isGenericRule(sentence)) return m;
      if (!diseaseAnchor(whole, starts3, offset, end, ctx.M.ZDROWIE)) return m;
      return `${pre}${codes.replace(new RegExp(ICD, 'g'), () => ctx.hit('ZDROWIE'))})`;
    },
  );
}

/** Kod w nawiasie zaraz po zamaskowanej chorobie („astma oskrzelowa (J45.0)”) wchodzi do tej maski. */
function mergeIcdInParens(ctx: RedactCtx, mask: string): void {
  ctx.text = ctx.text.replace(
    new RegExp(
      String.raw`${escapeRe(mask)}${SP0}\(${SP0}(?:ICD(?:-?10)?${SP0}(?::${SP0})?)?${ICD}(?:${ICD_SEP}${ICD})*${SP0}\)`,
      'g',
    ),
    () => mask,
  );
}

/* ── Frazy opisowe z kotwicą kontekstu ── */

/**
 * Przeciwwskazanie lekarskie: maskujemy czynność („przeciwwskazane jest [dźwiganie ciężarów]”),
 * bo ona mówi o stanie zdrowia. Rzeczownik odczasownikowy na -nie/-cie i do dwóch wyrazów po nim,
 * aż do przyimka albo znaku interpunkcji. „Brak przeciwwskazań do pracy” zostaje.
 */
const RE_CONTRAINDICATION = nb(
  `(przeciwwskazan[eay]${SP}(?:(?:jest|są|będzie|było)${SP})?)([${LO}]+(?:nie|cie)(?:${SP}(?!(?:do|przez|w|we|na|od|po|z|ze|i|oraz|lub|albo|bez|dla|przy)${NOT_LETTER_AFTER})[${LO}]+){0,2})${NOT_LETTER_AFTER}`,
  'gi',
);

/**
 * Fraza z wielkiej litery poza początkiem zdania i wiersza to część nazwy własnej („Centrum
 * Leczenia Stwardnienia Rozsianego”, „Poradnia Leczenia Cukrzycy”), a nie choroba osoby.
 */
// Skrót wersalikami („COVID-19”, „HIV”) to nie nazwa własna instytucji.
const RE_UP_START = atStart(`[${UP}][${LO}]`);
function inProperName(whole: string, offset: number, m: string): boolean {
  if (!mtest(RE_UP_START, m)) return false;
  const before = whole.slice(0, offset);
  if (!before.trim()) return false;
  return !/(?:[.!?:(\n]|\n[ \t]*(?:[-•*]|\d{1,2}[.)]))[ \t]*$/.test(before.slice(-8));
}

/**
 * Zapowiedź ogólna tuż przed frazą: grupa ludzi w liczbie mnogiej („pacjentów z cukrzycą”, „osoby
 * z chorobą Parkinsona”), program leczenia, pandemia, przeciwdziałanie („przeciwdziałaniu
 * alkoholizmowi” w tytule ustawy). Wtedy nazwa choroby nie mówi o konkretnej osobie.
 */
const RE_GENERIC_BEFORE = new RegExp(
  `(?:${NOT_LETTER_BEFORE}(?:(?:pacjent(?:ów|om|ami|ach)|pacjenci|pacjentek|osób|osoby|osobom|osobami|dzieci|dzieciom|dziećmi|chorych|chorym|ludzi|kobiet|mężczyzn|seniorów|dorosłych|mieszkańców|pracowników|uczniów|podopiecznych)(?:${SP}(?:chorych|chorujących|cierpiących|dotkniętych))?${SP}(?:z|ze|na|po|dotkniętych)|program${L}(?:${SP}[${LO}]+)?${SP}(?:leczenia|profilaktyki|wczesnego${SP}wykrywania|badań)|(?:pandemi|epidemi)${L}(?:${SP}(?:choroby|koronawirusa|wirusa))?|(?:przeciwdziałani|zwalczani|profilaktyk|zapobiegani|walk)${L}(?:${SP}(?:z|ze))?|leki${SP}do|leków${SP}do))${SP}$`,
  'i',
);
/** Zapowiedź ogólna przed pierwszym członem wyliczenia („pacjentów z cukrzycą typu 1 i astmą”). */
const RE_GENERIC_COORD = new RegExp(
  `${RE_GENERIC_BEFORE.source.slice(0, -'[ \\t]+$'.length)}(?:${SP}[^\\s,.;:()]+){1,5}${SP}(?:i|oraz|lub|albo)${SP}$`,
  'i',
);
/**
 * Temat oferty dla wszystkich: szkolenie, kurs, warsztaty, program, kampania, prelekcja, konferencja,
 * ulotka, akcja, badania przesiewowe („szkolenie BHP i pierwszej pomocy”, „profilaktyka chorób
 * nowotworowych” w kolumnie szkoleń, „akcja profilaktyczna „Stop cukrzycy””). Między tematem a frazą
 * do trzech wyrazów małą literą bez czasownika, zaimka i roli osoby, więc „W ramach programu
 * zdiagnozowano u niej…” i „Pani Nowak” po temacie zostają z maską. Leczenie odpada: „kurs
 * chemioterapii”, „program lekowy”, „warsztaty terapii zajęciowej”, „profilaktyka przeciwzakrzepowa”,
 * „akcja serca”, a przyczyna („szkolenia z powodu choroby”) przerywa temat. Dwukropek tylko zaraz po
 * słowie tematu („Konferencja: choroba Alzheimera”), ale nie po „Profilaktyka:” w karcie pacjenta;
 * badania przesiewowe tylko „w kierunku” choroby. Bez flagi „i”, żeby imię i nazwisko z wielkiej
 * litery przerywało temat.
 */
const OFFER_WORD =
  `${cap('profilakty')}(?:k${L}|ce)|${cap('szkole')}(?:ni${L}|ń)|${cap('kurs')}(?:u|ie|em|y|ów|ach|ami)?${NLA}|${cap('warsztat')}${L}|${cap('program')}${L}|${cap('kampani')}${L}` +
  `|${cap('prelekcj')}${L}|${cap('konferencj')}${L}|${cap('ulot')}(?:k${L}|ek|ce)|${cap('akcj')}${L}|${cap('webinar')}${L}|${cap('pogadan')}(?:k${L}|ek|ce)|przesiewow${L}(?=${SP}w${SP}kierunku)`;
const OFFER_TOKEN = `${SP}(?!${PERSON_WORD}${NLA}|(?:[${LO}]*(?:ło|ła|li|ły|no|to|ał|ił|ył|ują|uje|aje|ją)|jest|ma|leczy|cierpi|niej|niego|nim|nią|się|powodu|względu|przyczyn${L}|wskutek|skutk${L}|związku|przebiegu)${NLA})(?:[${LO}]{3,}|z|ze|w|we|o|na|do|dla|i)`;
const RE_OFFER_BEFORE = nb(
  `(${OFFER_WORD})(?:(?<!rofilakty(?:k[${LO}]{0,3}|ce))${SP0}[:–—-]|(?:${OFFER_TOKEN}){0,3})(?:${SP0}[„"«(](?:[${LETTER}]+(?:${SP}[${LO}]+){0,2}${SP})?|${SP})$`,
);
/**
 * Leczenie zaraz po słowie tematu („kurs chemioterapii”, „program lekowy”): to już nie oferta, tylko
 * leczenie osoby. Między tematem a pierwszym wyrazem frazy rozstrzyga budowa słowa i kształt frazy:
 * rdzeń leczenia w złożeniu („kurs immunoterapii”, „program psychoterapii”, „dializoterapii”,
 * „po mastektomii”, „po przeszczepie”), opieka i wsparcie („program kompleksowej opieki po zawale”),
 * grupa odbiorców z chorobą („dla osób po udarze”, „nad osobami po amputacji”, „dla chorych na SM”)
 * oraz „z” z narzędnikiem choroby („warsztaty z cukrzycą”; „szkolenie z cukrzycy” to temat).
 * Przyczyna albo stan na dowolnej pozycji odcinka przerywa temat jak „z powodu”: „po”, „przy”,
 * „w trakcie”, „w toku”, „w przebiegu” i rdzeń leczenia lub zabiegu („kurs ćwiczeń usprawniających po
 * udarze”, „program zajęć ruchowych przy chorobie Parkinsona”, „kurs zabiegów w leczeniu…”). Temat
 * zostaje, gdy odcinek ma „o” albo odbiorców bez choroby („dla wolontariuszy”, „dla opiekunów”).
 */
const OFFER_SICK = `(?:os[oó]b|kobiet|dzieci|pacjent|chor|mężczyzn|senior|rodzin|matek|młodzież|niepełnospraw)`;
const RE_OFFER_NOT = atStart(
  `${SP}(?:chemio|radio|lecz|antybiot|ster[oy]|lek|rehabilit|przeciw|farmakolog|wtórn|indywidualn|edukacyjno|serc|ratunk|reanim)|(?:^|[ \\t])(?:[${LO}]*(?:terapi|terapeut|dializ|ektomi|przeszczep)|opiek|wsparci|(?:dla|nad|wśród)${SP}${OFFER_SICK}[${LO}]*${SP}(?:po|ze?|na|w${SP}trakcie|chor|cierpi|niepełnospraw|leczon|uzależnion))|(?:^|[ \\t])ze?${SP}[${LO}]+(?:ą|em|ami)$` +
    `|^(?![\\s\\S]*(?:^|[ \\t])(?:o|dla${SP}(?!${OFFER_SICK}))[ \\t])[\\s\\S]*(?:^|[ \\t])(?:(?:po|przy|w${SP}(?:trakcie|toku|przebiegu))(?![${LO}])|[${LO}]*(?:lecz|operac|resekcj|amputac))`,
  'i',
);
/** Szybkie sito: bez rdzenia słowa tematu w oknie nie ma po co uruchamiać kotwicy na końcu okna. */
const RE_OFFER_HINT =
  /rofilakty|zkole|urs|arsztat|rogram|ampani|relekcj|onferencj|lot|kcj|ebinar|ogadan|rzesiew/;
function offerBefore(whole: string, offset: number): boolean {
  const before = lookBack(whole, offset, 120);
  if (!RE_OFFER_HINT.test(before)) return false;
  const m = RE_OFFER_BEFORE.exec(before);
  if (!m) return false;
  const at = offset - before.length + m.index + m[1].length;
  // od słowa tematu do końca pierwszego wyrazu frazy
  return !RE_OFFER_NOT.test(
    whole.slice(at, offset) + /^[^\s,.;:()]*/.exec(whole.slice(offset, offset + 30))![0],
  );
}
const genericBefore = (whole: string, offset: number): boolean => {
  const before = lookBack(whole, offset, 120);
  return (
    mtest(RE_GENERIC_BEFORE, before.slice(-80)) ||
    mtest(RE_GENERIC_COORD, before) ||
    offerBefore(whole, offset)
  );
};

/**
 * Dopełnienie po „choruje na”, „cierpi na” (do sześciu wyrazów) i „przeszedł operację” (do czterech):
 * nazwa choroby albo zabiegu spoza listy fraz („choruje na łuszczycę”, „przeszedł operację kręgosłupa”).
 * Kończy je znak interpunkcji, spójnik albo przyimek („choruje na astmę od dzieciństwa”). Tylko przy
 * konkretnej osobie w liczbie pojedynczej; podmiot ogólny („Pacjenci, którzy chorują…”, „kto choruje…”)
 * i reguła ogólna zostają, a „cierpi na brak czasu” to nie choroba.
 */
const OBJ_STOP = `(?:${OBJ_STOP_BASE}|któr[a-ząćęłńóśźż]*)`;
const OBJ_WORD = `(?!${OBJ_STOP}${NLA})[${LETTER}][${LETTER}-]*`;
const OBJ_NOT = `(?!(?:to|coś|nic|wszystko|brak${L}|nią|niego|nie|tym|tę|tą|ten)${NLA})`;
const RE_SUFFER = new RegExp(
  String.raw`(${NOT_LETTER_BEFORE}${NOT_GENERIC_SUBJECT}(?:choruj[eę]|chorował${PAST}|cierpi(?:ał|ała|ałem|ałam|ę)?)${SP}na${SP})${OBJ_NOT}(${OBJ_WORD}(?:${SP}${OBJ_WORD}){0,5})(?![${LETTER}\d])`,
  'gi',
);
const RE_SURGERY = new RegExp(
  String.raw`(${NOT_LETTER_BEFORE}${NOT_GENERIC_SUBJECT}(?:przeszedł(?:em)?|przeszła(?:m)?)${SP})(operacj[ęe](?:${SP}${OBJ_WORD}){0,4})(?![${LETTER}\d])`,
  'gi',
);
/** Czasownik w pierwszej osobie („choruję”, „chorowałam”, „przeszedłem”) wskazuje autora pisma. */
const RE_FIRST_PERSON_VERB = /(?:ę|łem|łam|szedłem|szłam)[ \t]/i;
const RE_PATIENT_WORD = nb(`pacjent(?:ka)?${NOT_LETTER_AFTER}`, 'i');

/** Jeden przebieg fraz i przeciwwskazań; zwraca, czy coś zamaskował. */
/**
 * Frazy z listy. Pierwszy przebieg (late = false) z kotwicą medyczną; drugi, po zdarzeniach, z kotwicą
 * choroby przy osobie (diseaseAnchor), żeby zdarzenie z okresem („od zawału serca”, „jest po udarze
 * niedokrwiennym”) zakryło się w całości, zanim sama nazwa choroby dostanie maskę.
 */
function maskPhraseList(ctx: RedactCtx, mask: string, late: boolean): void {
  for (const p of PHRASES) {
    const lateOnly =
      p.anchor === diseaseAnchor ||
      p.anchor === namedAnchor ||
      p.anchor === morphAnchor ||
      p.anchor === acronymAnchor;
    if (late ? p.self || !(lateOnly || (p.late && !p.anchor)) : lateOnly) continue;
    const anchor = late ? (p.anchor ?? diseaseAnchor) : (p.anchor ?? medicalAnchored);
    ctx.text = replacePhrase(ctx.text, p.re, (m: string, ...args: unknown[]) => {
      const offset = args[args.length - 2] as number;
      const whole = args[args.length - 1] as string;
      const starts = sentenceStarts(whole);
      if (inProperName(whole, offset, m)) return m;
      if (!p.self && genericBefore(whole, offset)) return m;
      // grupa tuż po nazwie („leczenie cukrzycy u dzieci”, „astma wśród uczniów”): mowa o grupie, nie o osobie
      if (!p.self && mtest(RE_GROUP_AFTER, ahead(whole, offset + m.length, 80))) return m;
      // nazwa choroby w zdaniu ogólnym (warunek, reguła, grupa, dane zbiorcze): ten sam strażnik co po kotwicy rozpoznania
      if ((p.late || lateOnly) && generalDx(whole, starts, offset, offset, offset + m.length))
        return m;
      if (!p.self && !anchor(whole, starts, offset, offset + m.length, mask)) return m;
      return ctx.hit('ZDROWIE');
    });
  }
}

function maskPhrasesOnce(ctx: RedactCtx, mask: string): boolean {
  const before = ctx.text;
  maskPhraseList(ctx, mask, false);
  for (const re of [RE_SUFFER, RE_SURGERY]) {
    ctx.text = replaceNear(
      ctx.text,
      re,
      (m: string, pre: string, obj: string, offset: number, whole: string) => {
        const st = sentenceStarts(whole);
        const from = offset + pre.length;
        const to = from + obj.length;
        const sentence = sentenceAt(whole, st, from, to);
        if (isGenericRule(sentence) || populationSubject(whole, st, from)) return m;
        const person =
          mtest(RE_FIRST_PERSON_VERB, pre) ||
          mtest(RE_PATIENT_WORD, sentence) ||
          personNear(whole, sentence, from, to);
        return person ? `${pre}${ctx.hit('ZDROWIE')}` : m;
      },
      phraseIndex(),
      followEdits,
    );
  }
  maskEventsOnce(ctx, mask);
  maskDiagnoses(ctx, mask);
  maskPhraseList(ctx, mask, true);
  ctx.text = replaceNear(
    ctx.text,
    RE_CONTRAINDICATION,
    (m: string, pre: string, _act: string, offset: number, whole: string) => {
      if (!medicalAnchored(whole, sentenceStarts(whole), offset, offset + pre.length, mask))
        return m;
      return `${pre}${ctx.hit('ZDROWIE')}`;
    },
    phraseIndex(),
    followEdits,
  );
  return ctx.text !== before;
}

/**
 * Frazy do punktu stałego: zamaskowana dana o zdrowiu jest kotwicą dla fraz obok, więc powtarzamy
 * przebieg, aż nic się nie zmieni (inaczej ponowna redakcja wyniku mogłaby zamaskować coś jeszcze).
 */
function maskPhrases(ctx: RedactCtx, mask: string): void {
  for (let round = 0; round < 4 && maskPhrasesOnce(ctx, mask); round++);
}

/**
 * Zapis ICD-10 „kod + opis” („z rozpoznaniem J45.0 Astma oskrzelowa”, „F32 Epizod depresyjny”):
 * opis zaraz po zakrytym kodzie wchodzi do tej samej maski, bo jest nazwą tej samej choroby.
 * Opis z wielkiej litery ma co najmniej dwa wyrazy, z których dalsze są pisane małą literą
 * (imię i nazwisko po kodzie, „J45.0 Jan Kowalski”, się nie łapie), albo jest nazwą choroby.
 * Opis małą literą zakrywa przebieg fraz; dwie sąsiednie maski scalamy w jedną. Kod wyliczenia
 * po opisie („Astma oskrzelowa, I10”) dostaje własną maskę, tak jak kody wyliczenia po kotwicy.
 */
const DESC_WORD = `(?!(?:i|oraz|lub|albo|w|we|z|ze|na|do|od|u|przez|po|przy|dla|bez)${NLA})[${LO}]+(?:-[${LO}]+)?`;
function mergeAfterMask(ctx: RedactCtx, mask: string): void {
  const M = escapeRe(mask);
  const reDesc = new RegExp(
    String.raw`${M}(${SP}(?:[-–]${SP})?[${UP}][${LO}]+(?:-[${LETTER}][${LO}]+)?(?:${SP}${DESC_WORD}){0,6})(?![${LETTER}\d])`,
    'g',
  );
  const reAdj = new RegExp(`${M}(?:${SP}${M})+`, 'g');
  // W wierszu tabeli tabulator i kilka spacji to granica kolumn („F20.0⇥znaczny”): tam tylko pojedyncza spacja.
  const reAdj1 = new RegExp(`${M}(?: ${M})+`, 'g');
  const reNext = new RegExp(`(${M}${ICD_SEP})(${ICD})${ICD_END}`, 'g');
  for (let round = 0; round < 4; round++) {
    const before = ctx.text;
    ctx.text = ctx.text.replace(reDesc, (m: string, desc: string) => {
      const d = desc.replace(/^[ \t]*(?:[-–][ \t]*)?/, '');
      // imię po masce to osoba („orzeczenie o niepełnosprawności Kacpra wydano”), a nie opis kodu
      if (nameForm(d.split(/[ \t-]/)[0].toLowerCase())) return m;
      // Znana nazwa choroby na początku opisu: tylko ona, reszta zdania („wymaga kontroli”) zostaje.
      const known = Math.max(0, ...PHRASE_AT_START.map((re) => re.exec(d)?.[0].length ?? 0));
      if (known) return `${mask}${d.slice(known)}`;
      return /[ \t]/.test(d) ? mask : m;
    });
    ctx.text = ctx.text.replace(reAdj, (m: string, offset: number, whole: string) => {
      const g = /\t| {2}/.exec(m);
      return g && tableGapAt(whole, offset + g.index) ? m.replace(reAdj1, mask) : mask;
    });
    ctx.text = ctx.text.replace(reNext, (_m: string, pre: string) => `${pre}${ctx.hit('ZDROWIE')}`);
    if (ctx.text === before) break;
  }
}

/** Lek jako przykład („np. paracetamol 500 mg”, „leki takie jak…”, „m.in.”), a nie lek osoby. */
const RE_DRUG_EXAMPLE_BEFORE = nb(
  `(?:np\\.|na${SP}przykład|m\\.[ \\t]?in\\.|tak(?:ich|ie|i|imi)${SP}jak)[^.!?;\\n]{0,60}$`,
  'i',
);
/** Instrukcja albo statystyka: „zgodnie z ulotką”, „1,2 mln recept na…”, „stosować paracetamol”. */
const RE_DRUG_GENERAL = nb(
  `(?:zgodnie${SP}z${SP}ulotk${L}|recept${SP}na|mln|stosować)${NOT_LETTER_AFTER}`,
  'i',
);
/** Zdanie ogólne o leku bez osoby. */
const drugGeneral = (s: string): boolean =>
  mtest(RE_DRUG_GENERAL, s) && !hasPerson(s) && namePairAt(s) < 0;
/**
 * Dokument o leku, a nie o pacjencie: charakterystyka produktu (ChPL), ulotka, standard, wytyczne,
 * rekomendacja, wykaz, załącznik, przetarg, receptariusz, program lekowy, raport, protokół kontroli.
 */
const RE_DRUG_DOC = nb(
  `(?:ChPL|charakterystyk${L}${SP}produktu|ulotk${L}|standard(?:u|y|ów|em|zie)?|wytyczn${L}|rekomendacj${L}|wykaz${L}|załącznik${L}|przetarg${L}|S?IWZ|SWZ|receptariusz${L}|program${L}${SP}lekow${L}|obwieszczeni${L}|raport${L}|sprawozdani${L}|monografi${L}|farmakope${L})${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Grupa po leku („u dorosłych”, „u wszystkich pacjentów”, „u chorych unieruchomionych”, „dla dzieci
 * powyżej 12 lat”): dawkowanie dla populacji, a nie zlecenie dla osoby.
 */
const POP_NOUN = `(?:dorosłych|dzieci|młodzieży|pacjentów|chorych|osób|kobiet|mężczyzn|seniorów|niemowląt|noworodków|ciężarnych|kobiet${SP}w${SP}ciąży)`;
/** Liczebnik albo zaimek grupy („300”, „kilkunastu”, „wszystkich”, „części”) przed rzeczownikiem w liczbie mnogiej. */
const POP_NUM = `(?:\\d[\\d \\t]{0,6}|kilku|kilkunastu|kilkudziesięciu|kilkuset|wielu|licznych|wszystkich|każdego|tych|takich|niektórych|części|większości|połowy)`;
const RE_POP_AFTER = new RegExp(
  // „u 300 pacjentów”, „u 12 chorych”, „u wszystkich hospitalizowanych”: po liczebniku każdy rzeczownik
  // w dopełniaczu liczby mnogiej (-ów) albo rzeczownik przymiotnikowy (-ych, -ich), bez listy; bez liczebnika
  // rzeczownik z listy albo imiesłów w liczbie mnogiej („u leczonych”, „u hospitalizowanych”).
  `${NOT_LETTER_BEFORE}(?:u|dla|w${SP}grupie)${SP}(?:${POP_NUM}${SP}(?:[${LO}]{3,}(?:ych|ich)${SP})?(?:${POP_NOUN}|[${LO}]{3,}(?:ów|ych|ich))` +
    `|(?:[${LO}]{3,}(?:ych|ich)${SP})?${POP_NOUN}|[${LO}]{2,}(?:owanych|onych|anych|ętych|ytych))${NOT_LETTER_AFTER}`,
  'i',
);
/** Orzeczenie w liczbie mnogiej o przyjmowaniu leku („pacjenci otrzymują”, „chorzy przyjmują”): grupa, nie osoba. */
const RE_PLURAL_INTAKE = nb(
  `(?:przyjmują|otrzymują|stosują|biorą|zażywają|dostają|(?:są|pozostają|byli|były)${SP}na|przyjmowali|przyjmowały|otrzymywali|otrzymywały|stosowali|stosowały|brali|brały|zażywali|zażywały)${NOT_LETTER_AFTER}`,
  'i',
);
/** Odbiorcy leku w liczbie mnogiej („Pacjentom podawano heparynę”, „wszystkim chorym włączono…”). */
const RE_PLURAL_DATIVE = nb(
  `(?:pacjentom|chorym|dzieciom|osobom|kobietom|seniorom|mieszkańcom|uczniom|pensjonariuszom|podopiecznym|(?<!przede${SP4})wszystkim)${NOT_LETTER_AFTER}` +
    // celownik liczby mnogiej po budowie, po liczebniku („140 uczestnikom”, „12 chorym”, „kilku badanym”)
    `|${NLB}(?:\\d[\\d \\t]{0,6}|kilku|kilkunastu|kilkudziesięciu|wielu)${SP}[${LO}]{3,}(?:om|ym|im)${NOT_LETTER_AFTER}`,
  'i',
);
/** Źródło danych zbiorczych w zdaniu („wynika z raportu”, „według danych NFZ”, „na podstawie badań”). */
const RE_REPORT_SOURCE = nb(
  `(?:wynika(?:ją)?${SP}z|według|wg|na${SP}podstawie)${SP}(?:[${LO}]{2,}${SP}){0,2}(?:raport|dan(?:ych|e)|badań|badania|statystyk|analiz|sprawozda|ankiet|przegląd|NFZ|GUS|WHO|ChPL|ulotk|wytyczn)${L}`,
  'i',
);
/**
 * Lek w tekście ogólnym, a nie lek osoby: przepis, populacja przed lekiem albo po nim, orzeczenie
 * w liczbie mnogiej, źródło danych zbiorczych i dokument o leku (ChPL, ulotka, standard, wykaz).
 * Osoba w zdaniu („Pani Nowak: Clexane 40 mg s.c. według ChPL”) przeważa nad dokumentem.
 */
function generalDrug(text: string, starts: number[], from: number, to: number): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  if (isGenericRule(sentence) || populationSubject(text, starts, from)) return true;
  if (hasPerson(sentence) || namePairAt(sentence) >= 0) return false;
  const s0 = starts[sentenceIndex(starts, from)];
  const head = text.slice(Math.max(s0, from - SPAN), from);
  const tail = text.slice(to, to + 80);
  return (
    mtest(RE_PLURAL_INTAKE, head) ||
    mtest(RE_POP_AFTER, tail) ||
    mtest(RE_PLURAL_DATIVE, sentence) ||
    mtest(RE_DRUG_DOC, sentence) ||
    mtest(RE_REPORT_SOURCE, sentence)
  );
}

function maskDrugs(ctx: RedactCtx): void {
  // Lek z dawką poza sekcją karty tylko przy kotwicy: cennik apteki („paracetamol 500 mg, 9,99 zł”),
  // faktura i lista refundacyjna zostają, tak samo lek podany jako przykład albo w instrukcji
  // i statystyce bez osoby („stosować paracetamol 500 mg”, „1,2 mln recept na metforminę 500 mg”).
  const starts = sentenceStarts(ctx.text);
  ctx.text = replaceNear(
    ctx.text,
    RE_DRUG,
    (m: string, offset: number, whole: string) => {
      const to = offset + m.length;
      const sentence = sentenceAt(whole, starts, offset, to);
      if (mtest(RE_PRICE, sentence)) return m;
      if (mtest(RE_DRUG_EXAMPLE_BEFORE, lookBack(whole, offset, 80))) return m;
      if (drugGeneral(sentence)) return m;
      if (populationSubject(whole, starts, offset)) return m;
      // Droga podania przy dawce („Enoksaparyna 40 mg s.c.”) wzmacnia kotwicę, ale jej nie zastępuje:
      // wystarcza wtedy sama osoba albo samo słowo medyczne pacjenta, a dawkowanie z ChPL, ulotki,
      // standardu czy wykazu i dawkowanie dla grupy („u dorosłych”) zostają jawne.
      if (mtest(RE_ROUTE, m)) {
        if (generalDrug(whole, starts, offset, to)) return m;
        const w = windowAt(whole, starts, offset, to);
        if (mtest(RE_WEAK, w) || personNear(whole, sentence, offset, to)) return ctx.hit('ZDROWIE');
      }
      const win = windowAt(whole, starts, offset, to);
      if (medicalAnchored(whole, starts, offset, to) || mtest(RE_DRUG_VERB, win))
        return ctx.hit('ZDROWIE');
      if (mtest(RE_RX_OWN, sentence)) return ctx.hit('ZDROWIE');
      return mtest(RE_RX_DOC, sentence) &&
        (hasPerson(sentence) ||
          namePairAt(sentence) >= 0 ||
          personNear(whole, sentence, offset, to))
        ? ctx.hit('ZDROWIE')
        : m;
    },
    undefined,
    followEdits,
  );
}

/**
 * Lek spoza słownika w zdaniu: czasownik przyjmowania albo zalecenia, 1–3 wyrazy nazwy, dawka
 * z jednostką i ewentualnie dawkowanie („przyjmuje Augmentin 875 mg”, „Zalecono syrop Mucosolvan
 * 5 ml 3x dziennie”, „zalecił mu Lorafen 1 mg na noc”). Samo „zalecił” bez osoby po nim bywa
 * zaleceniem pokontrolnym, więc tu wymaga dopełnienia osobowego. „Przyjmuje się”, „stosuje się”
 * (ulotka, instrukcja) i podmiot ogólny („kto przyjmuje…”) zostają.
 */
const DOSE_VERB = `${NOT_GENERIC_SUBJECT}(?:przyjmuj[eę]|przyjmował${PAST}|zażyw(?:a|am)|zażywał${PAST}|stosuj[eę]|stosował${PAST}|otrzymuj[eę]|otrzymywał${PAST}|zalecono|zalecił(?:a)?${SP}(?:mu|jej|mi|mnie|pacjent(?:owi|ce)|choremu|chorej|synowi|córce|dziecku|pracowni(?:kowi|cy)|wnioskodaw(?:cy|czyni)|ubezpieczon(?:emu|ej)|poszkodowan(?:emu|ej)))(?!${SP}się)`;
/** Wtrącenie między czasownikiem przyjmowania a lekiem: zamknięty zbiór („m.in.”, „np.”, „obecnie”, „stale”). */
const DRUG_ASIDE = `(?:(?:m\\.${SP0}in\\.|np\\.|obecnie|aktualnie|stale|nadal|regularnie|codziennie|dodatkowo|wciąż|ciągle|przewlekle)${SP}){0,2}`;
const DOSE_WORD = `(?!(?:się|w|we|z|ze|na|do|po|od|i|oraz|lub|albo|nie|co|to|jest|był|była|dawk${L}|ilości|ok|około)${NLA})[${LETTER}][${LETTER}-]{1,30}`;
const RE_DOSE_SENTENCE = new RegExp(
  String.raw`(${NOT_LETTER_BEFORE}(?:${DOSE_VERB})${SP}${DRUG_ASIDE})((?:${DOSE_WORD}${SP}){0,2}${DOSE_WORD}${DRUG_FORM}${SP}(${NUM}(?:${SP0}\/${SP0}${NUM})?[ \t]?(${UNIT})(?:${SP0}\/${SP0}(?:ml|dobę|d|24[ \t]?h))?${NLA})(${DOSING}))`,
  'gi',
);
/** Postać leku w nazwie („syrop”, „krople”): przy „g” i „ml” odróżnia lek od nawozu czy kleju. */
const RE_DRUG_FORM_WORD = nb(
  `(?:syrop${L}|krop(?:le|li)|tabletk${L}|kapsułk${L}|zastrzyk${L}|maś(?:ć|ci)|zawiesin${L}|aerozol${L}|inhalacj${L}|wlew${L}|czopk${L}|insulin${L})${NOT_LETTER_AFTER}`,
  'i',
);
const RE_HAS_UPPER = new RegExp(`[${UP}]`);
const RE_UNIT_DRUG_ONLY = atStart(`${UNIT_DRUG}$`, 'i');

function maskDoseSentences(ctx: RedactCtx): void {
  const starts = sentenceStarts(ctx.text);
  ctx.text = replaceNear(
    ctx.text,
    RE_DOSE_SENTENCE,
    (
      m: string,
      pre: string,
      drug: string,
      _dose: string,
      unit: string,
      tail: string,
      offset: number,
      whole: string,
    ) => {
      const from = offset + pre.length;
      const to = offset + m.length;
      const sentence = sentenceAt(whole, starts, from, to);
      if (
        mtest(RE_PRICE, sentence) ||
        isGenericRule(sentence) ||
        populationSubject(whole, starts, from)
      )
        return m;
      if (mtest(RE_DRUG_EXAMPLE_BEFORE, lookBack(whole, offset, 80))) return m;
      if (drugGeneral(sentence)) return m;
      // „g” i „ml” stoją też w dawkach nawozu, smaru, mleka czy diety: potrzebna postać leku („syrop”),
      // lek ze słownika albo nazwa handlowa (wielka litera) przy słownictwie medycznym w oknie.
      if (!mtest(RE_UNIT_DRUG_ONLY, unit)) {
        const name = drug.slice(0, drug.length - tail.length);
        const medical =
          mtest(RE_HAS_UPPER, name) &&
          (medicalAnchored(whole, starts, from, to) ||
            hasMedVocab(windowAt(whole, starts, from, to)));
        if (!(mtest(RE_DRUG_FORM_WORD, name) || mtest(RE_DRUG_NAME, name) || medical)) return m;
      }
      return `${pre}${ctx.hit('ZDROWIE')}`;
    },
    undefined,
    followEdits,
  );
}

/**
 * Lek ze słownika bez dawki po czasowniku przyjmowania w liczbie pojedynczej („Pani Kos przyjmuje
 * sertralinę”, „Pozwany przyjmuje metforminę dwa razy dziennie”, „zażywa Xanax”): czasownik osobowy
 * wskazuje osobę. „Przyjmuje się”, podmiot ogólny, przepis, cennik i przykład zostają.
 */
const RE_VERB_DRUG = new RegExp(
  String.raw`(${NOT_LETTER_BEFORE}(?:${DOSE_VERB})${SP}${DRUG_ASIDE})(${DRUG_NAME}${DRUG_MOD}(?:${DRUG_FORM}${SP}${DOSE}${DOSING}|${DOSING_REQ})?)(?![${LETTER}\d])`,
  'gi',
);

function maskVerbDrugs(ctx: RedactCtx, mask: string): void {
  const starts = sentenceStarts(ctx.text);
  ctx.text = replaceNear(
    ctx.text,
    RE_VERB_DRUG,
    (m: string, pre: string, drug: string, offset: number, whole: string) => {
      const from = offset + pre.length;
      const to = from + drug.length;
      const sentence = sentenceAt(whole, starts, from, to);
      if (mtest(RE_PRICE, sentence) || mtest(RE_DRUG_EXAMPLE_BEFORE, lookBack(whole, offset, 80)))
        return m;
      if (drugGeneral(sentence)) return m;
      // Podmiot przed czasownikiem musi być człowiekiem albo domyślny („Hurtownia przyjmuje Ibuprom”,
      // „a szpital stosuje sertralinę” to instytucja; „Pani Kos przyjmuje”, „Od roku przyjmuje” to osoba).
      const kind = eventSubject(whole, starts, offset, from);
      if (kind === 'other' || kind === 'name') return m;
      return eventAnchor(whole, starts, from, to, mask, true) ? `${pre}${ctx.hit('ZDROWIE')}` : m;
    },
    undefined,
    followEdits,
  );
}

/* ── Lek bez dawki: kształt nazwy, insulina, klasa leków ── */

/**
 * Końcówki międzynarodowych nazw substancji (rdzenie INN w polskiej pisowni): „-pryl”, „-sartan”,
 * „-olol”, „-statyna”, „-prazol”, „-azepam”, „-mycyna”, „-paryna”, „-fenidat”, „-mab”, „-nib”,
 * „-wir”, „-zonid”, „-nizon”, „-sulosyna” i przedrostek cefalosporyn „cef-”. Przed końcówką co
 * najmniej trzy litery, więc zwykłe słowa („platyna”, „Kain”) nie pasują. Sam kształt nie wystarcza:
 * nazwa jest lekiem dopiero przy czasowniku przyjmowania albo zlecenia, obok zakrytego leku albo
 * w sekcji karty.
 */
const INN_SUFFIX = [
  'pryl',
  'sartan',
  'olol',
  'dypin',
  'statyn',
  'prazol',
  'azepam',
  'azolam',
  'cyklin',
  'mycyn',
  'floksacyn',
  'cylin',
  'gliptyn',
  'gliflozyn',
  'glutyd',
  'tydyn',
  'setron',
  'tryptan',
  'fenidat',
  'orfin',
  'paryn',
  'ksaban',
  'konazol',
  'tiazyd',
  'semid',
  'profen',
  'koksyb',
  'kortyzon',
  'metazon',
  'tropium',
  'lukast',
  'tyryzyn',
  'loratadyn',
  'tiapin',
  'zapin',
  'peryd',
  'piprazol',
  'oksetyn',
  'faksyn',
  'pramin',
  'tryptylin',
  'trygin',
  'racetam',
  'gabalin',
  'dronian',
  'tyroksyn',
  'formin',
  'mab',
  'nib',
  'platyn',
  'wudyn',
  'kain',
  'fetamin',
  'sulosyn',
  'zosyn',
  'zonid',
  'sonid',
  'nizon',
  'nizolon',
  'proinian',
  'trozol',
  'ksyfen',
  'dazol',
  'penem',
  'noprost',
  'toprost',
  'woprost',
  'osteron',
  'estradiol',
].join('|');
// „-wir” (acyklowir, tenofowir, remdesiwir) bez „wirus”: „koronawirus” to nie lek.
const INN_WORD = `${NLB}(?:[${LETTER}][${LO}]{2,24}(?:${INN_SUFFIX}|wir(?!us))|[Cc]ef[${LO}]{4,14})${DRUG_INFL}${NOT_LETTER_AFTER}`;
/** Rodzaj insuliny bez słowa „insulina” („i glarginie”); „aspartam” to słodzik. */
const INSULIN_ALONE = `${NLB}(?:glargin|detemir|degludek|degludec|lispro|glulizyn|aspart(?!am))[${LO}]{0,4}${NOT_LETTER_AFTER}`;
const INSULIN_WORD = `${NLB}[Ii]nsulin[${LO}]{0,3}(?:${SP}${INSULIN_KIND})?${NOT_LETTER_AFTER}`;
/** Grupa leków przy osobie („leki przeciwdepresyjne”, „leków przeciwpadaczkowych”, „środki nasenne”). */
const DRUG_CLASS_ADJ = `(?:przeciwdepresyjn|przeciwpadaczkow|przeciwdrgawkow|przeciwpsychotyczn|psychotropow|neuroleptyczn|przeciwlękow|anksjolityczn|nasenn|uspokajając|normotymiczn|przeciwzakrzepow|przeciwkrzepliw|przeciwcukrzycow|hipoglikemizując|hipotensyjn|przeciwnadciśnieniow|immunosupresyjn|cytostatyczn|przeciwnowotworow|antyretrowirusow|przeciwretrowirusow|przeciwgruźlicz|przeciwparkinsonowsk|przeciwotępienn|przeciwbólow|opioidow|sterydow|steroidow)[${LO}]{0,3}`;
/**
 * Po słowie „lek” albo postaci leku każdy przymiotnik z przedrostkiem „przeciw-” lub „anty-” nazywa
 * grupę leków („leki przeciwhistaminowe”, „tabletki antykoncepcyjne”, „krople przeciwalergiczne”);
 * „środki” i „preparaty” bywają przeciwpożarowe czy antykorozyjne, więc tam tylko lista powyżej.
 */
const LEK_CLASS_ADJ = `(?:${DRUG_CLASS_ADJ}|(?:przeciw|anty)(?!wskaza|działa|pożar|korozy|korupc|terror|smog|dyskrymin|mobbing|przemoc|włam|kradzie|poślizg)[${LO}]{4,24}|hormonaln[${LO}]{1,3}|biologiczn[${LO}]{1,3})`;
const LEK_FAMILY = `(?:lek(?:i|ów|ami|om|u|iem|ach)?|tabletk(?:a|i|ę|ą|ek|ami|om|ach)|kapsułk(?:a|i|ę|ą|ek|ami|om|ach)|krop(?:le|li|lami)|syrop(?:y|u|em|ów|ami)?|zastrzyk(?:i|ów|ami|u)?)`;
/**
 * Lek „na” narząd albo objaw („leki na serce”, „leków na tarczycę”, „tabletki na sen”). Lek „na” chorobę
 * („leki na nadciśnienie tętnicze”) zostawia „leki na” jawne, bo samą chorobę zakrywają frazy chorób.
 */
const LEK_FOR = `(?:serce|ciśnienie|tarczycę|nerwy|sen|spanie|uspokojenie|wątrobę|nerki|cholesterol|krzepliwość|krążenie|żołądek|stawy|pamięć|lęki)`;
/** Rzeczownik grupy leków („antybiotyk”, „sterydach wziewnych”, „antykoagulanty”). */
const DRUG_CLASS_NOUN = `(?:neuroleptyk|cytostatyk|antybiotyk|antypsychotyk|anksjolityk)(?:i|ów|ami|om|u|iem|ach)?|antydepresant(?:y|ów|ami|om|ach)?|antykoagulant(?:y|ów|ami|om|ach)?|(?:gliko)?kortykosteroid(?:y|ów|ami|ach)?|steryd(?:y|ów|ami|om|ach)|statyn(?:y|ę|ami|ach)|opioid(?:y|ów|ami|ach)|benzodiazepin(?:y|a|ę|ami|om)?|metadon(?:u|em|ie)?|buprenorfin(?:a|y|ę|ą|ie)?`;
const DRUG_CLASS =
  `${NLB}(?:${LEK_FAMILY}${SP}(?:${LEK_CLASS_ADJ}|na${SP}${LEK_FOR})|(?:środk(?:i|ów|ami|om|ach)|preparat(?:y|ów|ami|om|ach))${SP}${DRUG_CLASS_ADJ}` +
  `|${DRUG_CLASS_NOUN})(?:(?:${SP0},${SP0}|${SP}(?:i|oraz|lub|albo)${SP})${DRUG_CLASS_ADJ}){0,2}(?:${SP}(?:wziewn|doustn|dożyln|podskórn|domięśniow|miejscow)[${LO}]{1,3})?${NOT_LETTER_AFTER}`;
/** Postać leku przed nazwą handlową („przyjmuje lek Concerta”, „zażywa tabletki Relanium”). */
const DRUG_FORM_NOUN = `(?:lek[iu]?|preparat[yu]?|tabletk[${LO}]{0,3}|kapsułk[${LO}]{0,3}|krople|syrop|zastrzyk(?:i|ów)?)`;
/** Postać leku z substancją („inhalator z salbutamolem”, „maść z hydrokortyzonem”, „krople do oczu z latanoprostem”). */
const DRUG_DEVICE = `(?:inhalator${L}|inhalacj${L}|maś(?:ć|ci)|krem${L}|żel${L}|plast(?:ry|rów|er|rami|rach)|krop(?:le|li|lami)|czop(?:ki|ków|kami)|wlew${L}|zastrzyk${L}|aerozol${L})(?:${SP}do${SP}(?:oczu|nosa|uszu|ucha|oka))?${SP}z(?:e)?${SP}(?:${DRUG_NAME}|${INN_WORD})`;
/** Sól po nazwie substancji („walproinian sodu”, „lewotyroksyna sodowa”) należy do nazwy leku. */
const DRUG_SALT = `(?:${SP}(?:sodu|potasu|wapnia|magnezu|sodow[${LO}]{1,2}|potasow[${LO}]{1,2}))?`;
const BARE_DRUG = `(?:(?:${DRUG_NAME}|${INN_WORD})${DRUG_SALT}|${INSULIN_WORD}|${INSULIN_ALONE}|${DRUG_CLASS}|${DRUG_DEVICE}|${DRUG_FORM_NOUN}${SP}[${UP}][${LO}]{2,20}${NOT_LETTER_AFTER}|[${UP}][${LO}]{2,20}${NOT_LETTER_AFTER})`;
/** Czasownik fazowy przed bezokolicznikiem („przestała brać”, „zaczął przyjmować”, „odmawia stosowania”). */
const PHASE_DRUG_VERB = `(?:przestał${PAST}|przestaje|zaczął|zaczęła|zaczyna|odmawia|odmówił(?:a)?|zaprzestał(?:a)?)${SP}(?:brać|przyjmować|zażywać|stosować|przyjmowania|zażywania|stosowania|brania)`;
/** Lek, który przyjmuje sama osoba: podmiot czasownika to pacjent („jest na insulinie” też). */
const SELF_DRUG_VERB = `${NOT_GENERIC_SUBJECT}(?:przyjmuj[eę]|przyjmował${PAST}|przyjął|przyjęła|zażyw(?:a|am)|zażywał${PAST}|zażył${PAST}|stosuj[eę]|stosował${PAST}|bierze|biorę|brał${PAST}|otrzymuj[eę]|otrzymywał${PAST}|otrzymał${PAST}|dostaj[eę]|dostawał${PAST}|dostał${PAST}|(?:${BE}|pozostaje)${SP}na|(?:${BE})${SP}leczon[yae]|${PHASE_DRUG_VERB})`;
/** Odbiorca leku w celowniku („zalecił mu”, „podaje dziecku”, „ordynowano pacjentce”). */
const DRUG_DATIVE = `(?:mu|jej|mi|mnie|dziecku|synowi|córce|pacjent(?:owi|ce)|choremu|chorej|matce|ojcu|mężowi|żonie|wnukowi|wnuczce|podopieczn(?:emu|ej)|małoletni(?:emu|ej))`;
/**
 * Lek, który zlecił lekarz albo podał opiekun: podmiot to nie pacjent, więc pacjent musi stać
 * w zdaniu, w celowniku albo w zapisie zlecenia (forma bezosobowa, droga podania, dawkowanie).
 * „Podaje” i „podał” tylko z celownikiem („podaje mu insulinę”), bo „podał adres” to co innego.
 */
const RX_DRUG_VERB = `(?:(?:włączył(?:a)?|włączono|ordynował(?:a)?|ordynowano|zalecił(?:a)?|zalecono|przepisał(?:a)?|przepisano|odstawił(?:a)?|odstawiono|podano|podawano)(?:${SP}${DRUG_DATIVE})?|(?:podaj[eę]|podawał(?:a)?|podał(?:a)?)${SP}${DRUG_DATIVE}|(?:wypisał(?:a)?|wypisano|przepisał(?:a)?|przepisano|wystawił(?:a)?|wystawiono)(?:${SP}${DRUG_DATIVE})?${SP}(?:e-?)?recept[ęy]${SP}na)`;
/** Rzeczownik czynności między zleceniem a lekiem („zalecono przyjmowanie sertraliny”, „kontynuację leczenia pantoprazolem”). */
const RX_NOMINAL = `(?:${SP}(?:przyjmowanie|stosowanie|zażywanie|podawanie|włączenie|odstawienie|leczenie|kontynuacj[ęa](?:${SP}(?:leczenia|przyjmowania|stosowania))?|(?:zmniejszenie|zwiększenie|zmian[ęa])${SP}dawki))?`;
/**
 * Okolicznik między czasownikiem a lekiem: przysłówek po budowie (-nie, -wo, -ej, -ie: „regularnie”,
 * „wcześniej”, „obecnie”, „domięśniowo”), droga podania („s.c.”), określenie czasu i imiesłów
 * zlecenia („przepisanej”, „zaleconą”, „dotychczasowe”), najwyżej dwa. Sam lek dalej musi mieć kształt leku.
 */
const DRUG_ADV = `(?:${SP}(?:${ROUTE}|(?:też|także|również|nadal|wciąż|stale|już|jeszcze|dalej|ponownie|od${SP}(?:roku|lat|miesięcy|dawna)|na${SP}stałe|(?!nie${NLA})[${LO}]{2,16}(?:nie|wo|ej|ie)|(?:przepisan|zalecon|zlecon|dotychczasow|ordynowan)[${LO}]{1,3}|sw(?:ój|oje|oich|oją|oim|ego|ej))${NLA})){0,2}`;
/**
 * Wcześniejsze pozycje wyliczenia przed lekiem („przyjmuje kwas foliowy i lewotyroksynę”, „bierze
 * sertralinę, lamotryginę i insulinę”), najwyżej dwie. Przecinek kończy też zdanie składowe („Uczeń
 * otrzymał pochwałę, penicylina była tematem referatu”), więc po przecinku można pominąć tylko pozycję
 * o kształcie leku albo pierwszą pozycję wyliczenia „A, B i lek”. Dowolny wyraz tylko przed spójnikiem.
 */
const LIST_WORD = `[${LETTER}]{2,20}(?:${SP}[${LO}]{2,20})?`;
const LIST_SHAPE = `(?:${DRUG_NAME}|${INN_WORD}|${INSULIN_WORD}|${INSULIN_ALONE}|${DRUG_CLASS})`;
const LIST_CONJ = `${SP}(?:i|oraz|lub|albo|\\+)${SP}`;
const DRUG_LIST_SKIP = `(?:${LIST_WORD}${SP0},${SP0}${LIST_WORD}${LIST_CONJ}|(?:${LIST_SHAPE}(?:${SP0},${SP0}|${LIST_CONJ})|${LIST_WORD}${LIST_CONJ}){0,2})`;
/**
 * Orzeczenie tuż po leku: lek jest podmiotem nowego zdania („statyny są w szafce”, „sertralina jest
 * omawiana”, „penicylina była tematem”, „X odmówiła”), a nie dopełnieniem czasownika przyjmowania.
 * Łącznik, czasownik modalny, „się”, czas przeszły po budowie (-ł, -ła, -ło, -ły) i teraźniejszy na -uje.
 */
const PRED_AFTER = `${SP}(?:(?:nie|też|także|również|już|zaś|natomiast|wtedy|potem|teraz)${SP})?(?:jest|są|był|była|było|byli|były|będzie|będą|bywa|bywają|zostaje|zostają|zostanie|zostaną|ma|mają|wie|wiedzą|może|mogą|musi|muszą|powin(?:ien|na|no|ny)|się|stanowi|stanowią|[${LO}]{3,}(?:ł|ła|ło|ły|uje|ują))${NLA}`;
const RE_BARE_DRUG = new RegExp(
  String.raw`(${NOT_LETTER_BEFORE}(?:(${SELF_DRUG_VERB})|(${RX_DRUG_VERB}))(?!${SP}się)${RX_NOMINAL}${DRUG_ADV}${SP}(${DRUG_LIST_SKIP}))(${BARE_DRUG}(?:${DRUG_FORM}${SP}${DOSE}${DOSING}|${DOSING_REQ})?)(?![${LETTER}\d])(?!${PRED_AFTER})`,
  'gi',
);

const RE_LIST_SHAPE = new RegExp(LIST_SHAPE, 'gi');
const RE_LIST_SHAPE_ONE = new RegExp(LIST_SHAPE, 'i');
const RE_BARE_SHAPE = atStart(
  `(?:${DRUG_NAME}|${INSULIN_WORD}|${INSULIN_ALONE}|${INN_WORD}|${DRUG_CLASS}|${DRUG_DEVICE})`,
  'i',
);
const RE_FORM_TRADE = atStart(`${DRUG_FORM_NOUN}${SP}(?=[${UP}])`, 'i');
const RE_FORM_TRADE_CS = atStart(`${DRUG_FORM_NOUN}${SP}[${UP}]`);
const RE_ZAZYWA = /^zażyw/i;
/** Zlecenie w zapisie karty: forma bezosobowa („włączono”, „odstawiono”), z której nie wynika lekarz jako podmiot zdania. */
const RE_ROUTE_BEFORE = new RegExp(String.raw`[ \t](?:${ROUTE})${SP}$`);
const RE_RX_IMPERSONAL =
  /^(?:włączono|ordynowano|zalecono|przepisano|odstawiono|podano|podawano|wypisano|wystawiono)/i;
const RE_RX_DATIVE = new RegExp(String.raw`[ \t]${DRUG_DATIVE}${NLA}`, 'i');
const RE_DOSING_IN = new RegExp(String.raw`${NLB}(?:\d|${DOSING_ITEM})`, 'i');

/**
 * Lek bez dawki przy czasowniku przyjmowania albo zlecenia: substancja o kształcie nazwy leku
 * („Chłopiec przyjmuje metylofenidat”, „lekarz włączył klozapinę”), insulina („brała insulinę”),
 * grupa leków („przyjmuje leki przeciwdepresyjne”) i nazwa handlowa po postaci leku („zażywa
 * tabletki Relanium”). Czasownik bez leku („przyjmuje interesantów”, „bierze udział”, „zalecono
 * uzupełnienie wniosku”, „stosuje się przepisy”) zostaje, tak samo cennik, przykład i reguła ogólna.
 */
/** Szybkie sito: bez czasownika przyjmowania albo zlecenia przebieg nie ma czego szukać (długie pisma, JSON). */
const RE_BARE_VERB_QUICK =
  /przyjm|przyj[ąę]|zażyw|zażył|stosu|stosow|bier|bior|brał|brać|otrzym|dosta|jest|był|pozostaje|włącz|ordyn|zalec|przepis|odstaw|podan|podaw|podaj|poda[łl]|wypis|wystaw|przesta|zaczą|zaczę|zaczyna|odm[aó]w|zaprzesta/i;

/**
 * Miejsce albo ramy działania w miejscowniku („w szpitalu”, „na oddziale”, „w programie”, „w badaniu
 * klinicznym”, „w placówce”, „w DPS”): forma bezosobowa w takim zdaniu opisuje praktykę instytucji
 * (kontrola NIK, sprawozdanie, badanie), a nie zlecenie dla pacjenta.
 */
const RE_INSTITUTION_LOC = nb(
  `(?:w|we|na)${SP}(?:(?:tym|tej|naszym|naszej|całym|całej|każdym|każdej|[${LO}]{3,}(?:ym|ej))${SP})?` +
    `(?:szpital(?:u|ach)|oddzia(?:le|łach)|klini(?:ce|kach)|przychodni(?:ach)?|poradni(?:ach)?|placów(?:ce|kach)|ośrod(?:ku|kach)|zakład(?:zie|ach)|jednost(?:ce|kach)|hospicj(?:um|ach)|DPS|ZOL|SOR|izbie${SP}przyjęć|programie|programach|badaniu|badaniach|projekcie|grupie|populacji|kohorcie)${NOT_LETTER_AFTER}`,
  'i',
);
/** Forma bezosobowa bez odbiorcy w celowniku i bez osoby w zdaniu, w zdaniu o miejscu albo ramach działania. */
function impersonalAtInstitution(
  text: string,
  starts: number[],
  rx: string,
  from: number,
  to: number,
): boolean {
  if (!mtest(RE_RX_IMPERSONAL, rx) || mtest(RE_RX_DATIVE, rx)) return false;
  const sentence = sentenceAt(text, starts, from, to);
  if (hasPerson(sentence) || namePairAt(sentence) >= 0) return false;
  return mtest(RE_INSTITUTION_LOC, sentence);
}

/** Wspólne odrzucenia leku bez dawki: cennik, przykład, instrukcja i tekst ogólny bez osoby. */
function bareDrugRejected(
  whole: string,
  starts: number[],
  offset: number,
  from: number,
  to: number,
): boolean {
  const sentence = sentenceAt(whole, starts, from, to);
  if (mtest(RE_PRICE, sentence) || mtest(RE_DRUG_EXAMPLE_BEFORE, lookBack(whole, offset, 80)))
    return true;
  if (drugGeneral(sentence)) return true;
  return generalDrug(whole, starts, from, to);
}

function maskBareDrugs(ctx: RedactCtx, mask: string): void {
  if (!mtest(RE_BARE_VERB_QUICK, ctx.text)) return;
  const starts = sentenceStarts(ctx.text);
  ctx.text = replaceNear(
    ctx.text,
    RE_BARE_DRUG,
    (
      m: string,
      pre: string,
      self: string | undefined,
      rx: string | undefined,
      skip: string,
      drug: string,
      offset: number,
      whole: string,
    ) => {
      const from = offset + pre.length;
      const to = from + drug.length;
      const shaped = mtest(RE_BARE_SHAPE, drug);
      // Nazwa handlowa po postaci leku („tabletki Relanium”): kształt „postać + wielka litera” nie jest
      // walidacją („kapsułki Nespresso”, „tabletki Mentos”, „lek Ministerstwa”). Liczy się nazwa ze
      // słownika albo o kształcie substancji, a bez niej kotwica medyczna w oknie, nie sama osoba.
      // Po „zażywa” (czasownik właściwie tylko lekowy) nazwa z wielkiej litery wystarcza przy osobie.
      const zazywa = self !== undefined && mtest(RE_ZAZYWA, self);
      let needMedical = false;
      if (!shaped) {
        const trade = mtest(RE_FORM_TRADE_CS, drug);
        if (!trade && !(zazywa && mtest(RE_UP_START, drug))) {
          // Wyliczenie pochłonęło lek, a za spójnikiem stoi inny wyraz („Przyjmuję stale pregabalinę i chodzę
          // na fizjoterapię”): lekiem osoby jest pozycja wyliczenia o kształcie leku.
          if (!self || !skip || !mtest(RE_LIST_SHAPE_ONE, skip)) return m;
          const at = from - skip.length;
          if (bareDrugRejected(whole, starts, offset, at, from)) return m;
          const kind = eventSubject(whole, starts, offset, at);
          if (
            kind === 'other' ||
            kind === 'name' ||
            !(
              eventAnchor(whole, starts, at, from, mask, true) ||
              medicalAnchored(whole, starts, at, from, mask)
            )
          )
            return m;
          return `${pre.slice(0, pre.length - skip.length)}${skip.replace(RE_LIST_SHAPE, () => ctx.hit('ZDROWIE'))}${drug}`;
        }
        if (trade && !zazywa && !mtest(RE_BARE_SHAPE, drug.replace(RE_FORM_TRADE, '')))
          needMedical = true;
      }
      if (bareDrugRejected(whole, starts, offset, from, to)) return m;
      // Droga podania tuż przed lekiem („zalecono mu doustnie amoksycylinę”) należy do zlecenia i znika z lekiem.
      const route = RE_ROUTE_BEFORE.exec(pre);
      const lead = route ? pre.slice(0, route.index + 1) : pre;
      // Wcześniejsze pozycje wyliczenia o kształcie leku („bierze sertralinę, lamotryginę i insulinę”) znikają razem z ostatnią.
      const hit = (): string => {
        const listed =
          skip && lead === pre
            ? `${lead.slice(0, lead.length - skip.length)}${skip.replace(RE_LIST_SHAPE, () => ctx.hit('ZDROWIE'))}`
            : lead;
        return `${listed}${ctx.hit('ZDROWIE')}`;
      };
      if (needMedical) return medicalAnchored(whole, starts, from, to, mask) ? hit() : m;
      if (self) {
        const kind = eventSubject(whole, starts, offset, from);
        if (kind === 'other' || kind === 'name') return m;
        // „chcą, żeby brała insulinę”: liczba mnoga w zdaniu nadrzędnym to lekarze, lek bierze osoba z zakrytą chorobą obok
        return eventAnchor(whole, starts, from, to, mask, true) ||
          medicalAnchored(whole, starts, from, to, mask)
          ? hit()
          : m;
      }
      // Zlecenie w zapisie karty: forma bezosobowa, odbiorca w celowniku, droga podania albo dawkowanie
      // przy leku o kształcie substancji („Włączono enoksaparynę s.c.”, „Odstawiono klonazepam”,
      // „Lekarz ordynował furosemid dożylnie”). To ta sama reguła co przy leku z dawką.
      if (
        rx &&
        shaped &&
        (mtest(RE_RX_IMPERSONAL, rx) ||
          mtest(RE_RX_DATIVE, rx) ||
          mtest(RE_ROUTE, pre) ||
          mtest(RE_DOSING_IN, drug.slice(1)))
      ) {
        const kind = eventSubject(whole, starts, offset, from);
        if (kind !== 'other' && !impersonalAtInstitution(whole, starts, rx, from, to)) return hit();
      }
      return eventAnchor(whole, starts, from, to, mask) ||
        medicalAnchored(whole, starts, from, to, mask)
        ? hit()
        : m;
    },
    undefined,
    followEdits,
  );
}

/**
 * Szyk z dopełnieniem przed czasownikiem („Kwetiapinę przyjmuje od roku”, „Leki przeciwdepresyjne
 * bierze od dwóch lat”): lek o kształcie substancji albo grupa leków i czasownik przyjmowania osoby.
 * „Kwetiapinę przyjmuje się wieczorem” i podmiot w liczbie mnogiej zostają. Szukamy od czasownika
 * wstecz (najwyżej 100 znaków), żeby nie sprawdzać kształtu leku przy każdym wyrazie pisma.
 */
const RE_SELF_VERB_AT = nl(`(?:${SELF_DRUG_VERB})(?!${SP}się)${NLA}`, 'gi');
const RE_DRUG_BEFORE_VERB = new RegExp(
  `(${DRUG_NAME}|${INSULIN_WORD}|${INN_WORD}|${DRUG_CLASS})(?:${DRUG_ADV})${SP}$`,
  'i',
);
const RE_POST_SUBJECT = atStart(
  `${SP}(?:(?:każd|większoś|wiel[eu]|wszys|niektór|część|połow|kilk|coraz|około|ponad|prawie|blisko)${L}|co${SP}[${LO}]+[iy]|\\d|pacjenci|chorzy|ludzie|osoby|dzieci|kobiety|mężczyźni|seniorzy|Polacy|szpital${L}|aptek${L}|przychodni${L}|poradni${L}|oddział${L}|NFZ|firm${L}|placówk${L}|ośrod${L})${NLA}`,
  'i',
);
function maskDrugFirst(ctx: RedactCtx, mask: string): void {
  if (!mtest(RE_BARE_VERB_QUICK, ctx.text)) return;
  const text = ctx.text;
  const starts = sentenceStarts(text);
  const cuts: [number, number][] = [];
  // to samo co pętla exec po RE_SELF_VERB_AT, z szukaniem przy napisach gwarancji (NearMatcher)
  const near = new NearMatcher(text, RE_SELF_VERB_AT);
  let next = 0;
  for (let v = near.next(0); v; v = near.next(next)) {
    next = v.index + v[0].length;
    const lo = Math.max(0, v.index - 100);
    const d = RE_DRUG_BEFORE_VERB.exec(text.slice(lo, v.index));
    if (!d) continue;
    const from = lo + d.index;
    const to = from + d[1].length;
    if (cuts.length > 0 && from < cuts[cuts.length - 1][1]) continue;
    if (bareDrugRejected(text, starts, from, from, to)) continue;
    // Podmiot przed lekiem: instytucja („Szpital kwetiapinę stosuje…”) odpada, osoba albo podmiot domyślny zostaje.
    const kind = eventSubject(text, starts, from, from);
    if (kind === 'other' || kind === 'name') continue;
    const end = v.index + v[0].length;
    // Podmiot po czasowniku („Statyny przyjmuje co trzeci Polak”, „Leki wydaje apteka”): grupa albo instytucja.
    if (mtest(RE_POST_SUBJECT, text.slice(end, end + 60))) continue;
    if (
      eventAnchor(text, starts, from, end, mask, true) ||
      medicalAnchored(text, starts, from, end, mask)
    )
      cuts.push([from, to]);
  }
  if (cuts.length === 0) return;
  let out = '';
  let pos = 0;
  for (const [a, b] of cuts) {
    out += `${text.slice(pos, a)}${ctx.hit('ZDROWIE')}`;
    pos = b;
  }
  ctx.text = out + text.slice(pos);
}

/** Grupa leków bez czasownika przy kotwicy medycznej („zasiłek na zakup leków przeciwpadaczkowych po wypisie ze szpitala”). */
const RE_DRUG_CLASS = new RegExp(DRUG_CLASS, 'gi');
/** Obrót lekami, a nie leczenie: kradzież, sprzedaż, dostawa, hurtownia, przemyt, posiadanie, refundacja. */
const RE_DRUG_TRADE_BEFORE = nb(
  `(?:kradzież${L}|ukradł${L}|sprzedaż${L}|sprzedawa${L}|dostaw${L}|hurtowni${L}|przemyt${L}|obrot${L}|obrót|posiadani${L}|magazyn${L}|wydawani${L}|przetarg${L}|refundacj${L}|produkcj${L}|reklam${L})(?:${SP}[${LO}]+){0,3}${SP}$`,
  'i',
);

const RE_DRUG_CLASS_QUICK =
  /lek|środk|preparat|tablet|kapsuł|krop|syrop|zastrzyk|neuroleptyk|antydepresant|cytostatyk|antybiotyk|antypsychotyk|anksjolityk|antykoagulant|kortykosteroid|steryd|statyn|opioid|benzodiazepin|metadon|buprenorfin/i;

function maskDrugClasses(ctx: RedactCtx, mask: string): void {
  if (!mtest(RE_DRUG_CLASS_QUICK, ctx.text)) return;
  const starts = sentenceStarts(ctx.text);
  ctx.text = replaceNear(
    ctx.text,
    RE_DRUG_CLASS,
    (m: string, offset: number, whole: string) => {
      const to = offset + m.length;
      const sentence = sentenceAt(whole, starts, offset, to);
      const head = lookBack(whole, offset, 70);
      if (
        mtest(RE_PRICE, sentence) ||
        mtest(RE_DRUG_EXAMPLE_BEFORE, head) ||
        mtest(RE_DRUG_TRADE_BEFORE, head) ||
        mtest(RE_DX_TOPIC, head)
      )
        return m;
      // Sama osoba w zdaniu nie wystarcza („kradzież leków psychotropowych przez Jana Kowalskiego”): potrzebna kotwica
      // medyczna. Zdanie o grupie („pacjenci często otrzymują…”, „wynika z raportu”) zostaje mimo kotwicy.
      if (generalDx(whole, starts, offset, offset, to) || generalDrug(whole, starts, offset, to))
        return m;
      return medicalAnchored(whole, starts, offset, to, mask) ? ctx.hit('ZDROWIE') : m;
    },
    undefined,
    followEdits,
  );
}

/**
 * Kolejny lek w wyliczeniu po zakrytym leku („na [lek] i glarginie”, „[lek], metadon”): wyliczenie
 * dziedziczy kotwicę poprzedniej pozycji. Lek tuż po zakrytym leczeniu („jest [leczona] lamotryginą”)
 * należy do tej samej frazy i znika razem z nią, tak samo lek po przysłówku w wyliczeniu („[lek], obecnie
 * duloksetynę”). Tylko wyraz o kształcie leku, nie dowolny rzeczownik.
 */
// Wzorce zależą tylko od maski: budowane raz na maskę (słownik leków kompiluje się długo).
const drugAfterMaskRes = new Map<string, [RegExp, RegExp]>();
function maskDrugAfterMask(ctx: RedactCtx, mask: string): void {
  // oba wzorce zaczynają się maską: bez niej w tekście nie ma trafień
  if (!ctx.text.includes(mask)) return;
  let res = drugAfterMaskRes.get(mask);
  if (!res) {
    // nazwa z wielkiej litery z dawką w jednostce lekowej („Atoris 40 mg”, „Toujeo 26 j.”) też jest lekiem
    // w wyliczeniu po zakrytym leku; dawka po nazwie ze słownika wchodzi do tej samej maski
    const dosed = `[${UP}][${LETTER}-]{2,30}(?:${SP}[${UP}\\d][${LETTER}\\d-]{0,10})?${DRUG_FORM}${SP}${DOSE_DRUG}${DOSING}`;
    const shape = `(?:${dosed}|(?:${DRUG_NAME}|${INSULIN_WORD}|${INSULIN_ALONE}|${INN_WORD}|${DRUG_CLASS})(?:${DRUG_FORM}${SP}${DOSE}${DOSING})?)`;
    // Lek z orzeczeniem tuż po nim to podmiot nowego zdania („[astma], sertralina jest omawiana”), nie wyliczenie.
    const join = new RegExp(`${escapeRe(mask)}${SP}${shape}(?!${PRED_AFTER})`, 'g');
    const list = new RegExp(
      String.raw`(${escapeRe(mask)}(?:${SP0},${SP0}|${SP0}\(${SP0}|${SP}(?:i|oraz|lub|albo|a${SP}także|\+)${SP})(?:na${SP})?(?:(?:teraz|potem|też|także|również|[${LO}]{2,16}(?:nie|wo|ej))${SP})?)(${shape})(?!${PRED_AFTER})`,
      'g',
    );
    if (drugAfterMaskRes.size > 8) drugAfterMaskRes.clear();
    res = [join, list];
    drugAfterMaskRes.set(mask, res);
  }
  const [reJoin, re] = res;
  for (let round = 0; round < 4; round++) {
    const before = ctx.text;
    ctx.text = ctx.text.replace(reJoin, mask);
    ctx.text = ctx.text.replace(re, (_m: string, pre: string) => `${pre}${ctx.hit('ZDROWIE')}`);
    if (ctx.text === before) break;
  }
  maskBrandAfterDrug(ctx, mask);
}

/**
 * Nazwa handlowa w nawiasie po zakrytym leku („[lek przeciwdrgawkowy] (Epilan)”, „[żelazo dożylnie]
 * (Ferinject)”): jeden albo dwa wyrazy z wielkiej litery, a przed maską słowo leku albo podania w tym
 * samym zdaniu. Placówka, skrót instytucji, imię i nazwisko w nawiasie zostają.
 */
const RE_DRUG_CONTEXT_BEFORE = nb(
  `(?:lek${L}|podan${L}|podano|podaje|przyjmuj${L}|przyjmował${L}|zażyw${L}|stosuj${L}|stosowan${L}|preparat${L}|tabletk${L}|kapsułk${L}|zastrzyk${L}|syrop${L}|krople|dawk${L}|zalecon${L}|włączon${L}|ordynowan${L}|insulin${L}|doustnie|dożylnie|podskórnie|donosowo|domięśniowo|wziewnie)${NLA}`,
  'i',
);
const brandAfterRes = new Map<string, RegExp>();
function maskBrandAfterDrug(ctx: RedactCtx, mask: string): void {
  let re = brandAfterRes.get(mask);
  if (!re) {
    re = new RegExp(
      `(${escapeRe(mask)})${SP0}\\(${SP0}([${UP}][${LETTER}-]{2,24}(?:${SP}[${UP}\\d][${LETTER}\\d-]{0,10})?)${SP0}\\)`,
      'g',
    );
    if (brandAfterRes.size > 8) brandAfterRes.clear();
    brandAfterRes.set(mask, re);
  }
  const starts = sentenceStarts(ctx.text);
  ctx.text = ctx.text.replace(
    re,
    (m: string, _mk: string, brand: string, offset: number, whole: string) => {
      if (
        new RegExp(`^(?:${PLACE_NOUN}|${INST_ABBR})`).test(brand) ||
        namePairAt(brand) >= 0 ||
        isGivenName(brand.split(/[ \t]/)[0])
      )
        return m;
      const head = whole.slice(
        Math.max(starts[sentenceIndex(starts, offset)], offset - 80),
        offset,
      );
      return mtest(RE_DRUG_CONTEXT_BEFORE, head) ? mask : m;
    },
  );
}

/**
 * Lek w zdaniu angielskim pisma dwujęzycznego („The patient is taking sertraline”, „He is on
 * antidepressants”): czasownik przyjmowania, lek o kształcie substancji albo grupa leków i osoba
 * w zdaniu (enAnchor). Zdanie ogólne („Patients are often prescribed…”) zostaje.
 */
const EN_DRUG_CLASS = `(?:anti(?:depressants?|psychotics?|epileptics?|convulsants?|coagulants?|biotics?|retrovirals?|histamines?)|benzodiazepines?|opioids?|steroids?|corticosteroids?|neuroleptics?|sedatives?|sleeping${SP}pills|painkillers?|methadone|methylphenidate|insulin(?:${SP}injections)?|chemotherapy)`;
const RE_EN_DRUG = new RegExp(
  `((?<![A-Za-z])(?:(?:is|was|has${SP}been|have${SP}been|had${SP}been)${SP}(?:taking|on|prescribed|receiving|given|started${SP}on|treated${SP}with)|takes|took|receives|received|uses|prescribed|(?:gave|give|given|administered)${SP}(?:him|her))${SP}(?:(?:daily|regularly|currently|also|still|now)${SP})?)(${EN_DRUG_CLASS}|${DRUG_NAME}|${INN_WORD})(?![A-Za-z])`,
  'gi',
);
const RE_EN_GIVE_END =
  /(?:gave|give|given|administered)[ \t]+(?:him|her)[ \t]+(?:(?:daily|regularly|currently|also|still|now)[ \t]+)?$/i;
const RE_EN_GENERIC_DRUG = new RegExp(`^(?:${EN_DRUG_CLASS}|${INN_WORD})$`, 'i');
function maskEnglishDrugs(ctx: RedactCtx): void {
  if (
    !/(?:taking|prescribed|receiv|takes|took|given|gave|administered|uses|is on|was on)/i.test(
      ctx.text,
    )
  )
    return;
  const starts = sentenceStarts(ctx.text);
  ctx.text = ctx.text.replace(
    RE_EN_DRUG,
    (m: string, pre: string, drug: string, offset: number, whole: string) => {
      const from = offset + pre.length;
      // „gave him concert tickets”: po „gave him” nazwa handlowa tylko z wielkiej litery, a grupa leków i nazwa
      // międzynarodowa także małą literą („gave her antibiotics”, „administered him sertraline”)
      if (RE_EN_GIVE_END.test(pre) && !/^[A-Z]/.test(drug) && !RE_EN_GENERIC_DRUG.test(drug))
        return m;
      return enAnchor(whole, starts, from, from + drug.length) ? `${pre}${ctx.hit('ZDROWIE')}` : m;
    },
  );
}

/* ── Rozpoznanie spoza listy fraz: kotwica rozpoznania i fraza do końca ── */

/**
 * Kotwica choroby z listy fraz i z budowy słowa: medyczna jak dotąd, osoba przy zdarzeniu („Pani
 * Nowak ma nadciśnienie tętnicze”, „syn ma autyzm”) albo osoba i słownictwo medyczne obok („dzwonili
 * ze szpitala, babcię wypisują… udar niedokrwienny”). Reguła ogólna, statystyka, warunek i podmiot
 * w populacji („Wiele osób choruje na…”) zostają jawne.
 */
function diseaseAnchor(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  if (generalDx(text, starts, from, from, to)) return false;
  if (medicalAnchored(text, starts, from, to, mask)) return true;
  const sentence = sentenceAt(text, starts, from, to);
  if (isGenericRule(sentence)) return false;
  // statystyka z osobą wskazaną za chorobą („12 przypadków gruźlicy, w tym u Pana Nowaka”, „choruje tylko Kamil Nowak”)
  if (
    namedMember(
      text
        .slice(from, Math.min(text.length, to + 120))
        .split(/[!?\n]|\.(?=[ \t]+[A-ZĄĆĘŁŃÓŚŹŻ])/)[0],
    )
  )
    return true;
  if (populationSubject(text, starts, from)) return false;
  // choroba jako temat („artykuł o nadciśnieniu”, „referat o chorobie Alzheimera”, „szczepienia na COVID-19”)
  const head = lookBack(text, from, 70);
  if (
    (topicBefore(text, from, text.slice(from, to)) || mtest(RE_DX_TOPIC, head)) &&
    !mtest(RE_OWNER_AFTER, text.slice(to, to + 40))
  )
    return false;
  // „Mam umiarkowany niedosłuch”, „ma przewlekłą chorobę nerek”: czasownik osoby przed określeniem stopnia
  const lead = RE_SEV_TAIL.exec(lookBack(text, from, 40))?.[0].length ?? 0;
  const self =
    (selfFrame(text, from - lead) ||
      mtest(RE_DEVICE_VERB, text.slice(Math.max(0, from - lead - 30), from - lead))) &&
    eventSubject(text, starts, from, to) !== 'other';
  if (eventAnchor(text, starts, from, to, mask, self)) return true;
  return medicalPersonContext(text, starts, from, to);
}
/** Choroba jako temat wypowiedzi, nauki albo działania dla wszystkich („lekcja o cukrzycy”, „izolacja przy COVID-19”). */
const RE_DX_TOPIC = nb(
  `(?:artykuł|referat|lekcj|wykład|prelekcj|prezentacj|konferencj|szkoleni|kurs|webinar|broszur|ulotk|poradnik|kampani|szczepie|szczepionk|zaję(?:cia|ć)(?:${SP}[${LO}]{3,})?${SP}o|za${SP}[${LO}]{3,}${SP}o|badani${L}${SP}nad)${L}` +
    `(?:${SP}(?!${PERSON_WORD}${NLA})(?:[${LO}]{3,}|z|ze|w|we|o|na|do|u|po|przy|i)){0,3}${SP}$`,
  'i',
);
/** Określenia stopnia tuż przed nazwą („umiarkowany ”, „przewlekłą ”), pomijane przy szukaniu czasownika osoby. */
const SEV_CORE = 'przewlekł|ostr|zaawansowan|ciężk|lekk|umiarkowan|znaczn|głębok|wrodzon';
const RE_SEV_TAIL = new RegExp(
  `(?:${NLB}(?:${SEV_CORE}|obustronn|jednostronn)${L}${SP4}){1,2}$`,
  'i',
);
/** Używanie urządzenia medycznego przez osobę („noszę aparaty słuchowe”, „używa aparatu”). */
const RE_DEVICE_VERB = nb(`(?:nosz[ęe]|nosi|nosił${L}|używa(?:m)?|używał${L})${SP4}$`, 'i');
/**
 * Zespół z nazwiskiem albo choroba z określeniem: imię po „zespół” („zespół Piotra Kosa”) to zespół
 * ludzi tej osoby, a nie zespół chorobowy.
 */
function namedAnchor(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  const last = /([\p{Lu}][\p{Ll}'’é]+)$/u.exec(text.slice(from, to))?.[1];
  if (last && /^zesp/i.test(text.slice(from, to)) && isGivenName(last)) return false;
  if (mtest(RE_ZESP_EPONYM, text.slice(from, to)) && !eponymLead(text, from, to)) return false;
  return diseaseAnchor(text, starts, from, to, mask);
}
/**
 * Nazwa choroby po budowie słowa z przymiotnikiem spoza medycyny tuż po niej to przenośnia albo
 * technika („anemia inwestycyjna”, „sepsa finansowa”); medyczny zostaje („anemia złośliwa”, „grypa
 * żołądkowa”, „retinopatia cukrzycowa”).
 */
function morphAnchor(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  const next = /^[ \t]{1,4}([a-ząćęłńóśźż]+)/.exec(text.slice(to, to + 40))?.[1];
  if (
    next &&
    (mtest(RE_ADJ_OBL_W, next) ||
      mtest(RE_ADJ_NOM_W, next) ||
      /[a-ząćęłńóśźż]{3,}(?:ną|wą|ową|cą|ką|tą)$/.test(next)) &&
    !mtest(RE_VERB_W, next) &&
    !mtest(RE_MED_W, next)
  )
    return false;
  return diseaseAnchor(text, starts, from, to, mask);
}
/** Osoba i słownictwo medyczne w oknie, w zdaniu, które nie jest przepisem, statystyką, warunkiem ani pytaniem. */
function medicalPersonContext(text: string, starts: number[], from: number, to: number): boolean {
  const sentence = sentenceAt(text, starts, from, to);
  if (mtest(RE_NORMATIVE, sentence) || mtest(RE_STATS, sentence) || mtest(RE_QUESTION, sentence))
    return false;
  if (
    mtest(RE_IF, sentenceHead(text, starts, from)) ||
    mtest(RE_GENERIC_BEFORE, lookBack(text, from, 80))
  )
    return false;
  if (
    providerRel(sentenceHead(text, starts, from)) ||
    eventSubject(text, starts, from, to) === 'other'
  )
    return false;
  const w = personWindow(text, from, to);
  if (!hasMedVocab(w)) return false;
  // osoba z nazwy (poza urzędnikiem i lekarzem) tylko w tym samym zdaniu; rola, krewny i zaimek w oknie;
  // samo „pacjent” tylko poza regulaminem
  const patient = mtest(RE_PATIENT_WORD, w) && !mtest(RE_NORMATIVE, w);
  return (
    namedAt(text, from, sentence).length > 0 ||
    mtest(RE_PERSON_THIRD, w) ||
    mtest(RE_EV_PERSON, w) ||
    benefPersonIn(text, from - SPAN, from) ||
    benefPersonIn(text, to, to + SPAN) ||
    patient
  );
}

/** Określenie stopnia, przebiegu i rodzaju przy nazwie choroby („ostrej”, „nawracającej”, „prawostronnym”). */
const DX_SEV = `(?:${SEV_CORE}|obniżon|wzmożon|nabyt|nawracając|postępując|łagodn|złośliw|samoistn|pierwotn|wtórn|obustronn|jednostronn|prawostronn|lewostronn|mieszan|rozwojow|dziecięc|wczesnodziecięc|atypow|niedokrwienn|krwotoczn|limfoblastyczn|szpikow|rozsian|zaostrzon|utrwalon|napadow|nadciśnieniow|cukrzycow|alergiczn|atopow|ciążow|insulinozależn|insulinoniezależn|oddechow|wysiłkow|spoczynkow|moczow|bakteryjn|wirusow|odbiorcz|przewodzeniow|obturacyjn|rumieniow|układow|ropn|sezonow|żołądkow|jelitow|pokarmow|skórn|płucn|stawow)${L}`;
/** Stopień przed nazwą, także natężenie objawu („silny ból”); po masce „silnym” nie jest wyrazem medycznym. */
const RE_LEAD_W = atStart(`(?:${DX_SEV}|siln[yaeą]${L})$`, 'i');
const RE_MORPH_W = atStart(`(?:${DX_MORPH})$`, 'i');
const RE_ACR_W = atStart(`(?:${DX_ACRONYM})$`);
const RE_EPONYM_W = atStart(`${EPONYM}$`);
/** Nazwa wymagająca określenia medycznego: „choroba”, „zaburzenia”, „zespół”, „wada”. */
const RE_HEAD_MOD_W = atStart(
  `(?:chor(?:ob${L}|ób)|zaburze${L}|zesp(?:ół|o[lł]${L})|wad(?:a|y|ę|ą|zie))$`,
  'i',
);
/** Nazwa wymagająca narządu albo części ciała: uraz, uszkodzenie, niewydolność, zapalenie, guz („uszkodzenie dachu” zostaje). */
const RE_HEAD_BODY_W =
  /^(?:uszkodzeni|napięci|pęknięci|zerwani|naderwani|złamani|ograniczeni|stłuczeni|zwichnięci|skręceni|oparzeni|wstrząśnieni|uraz|niewydolnoś|zapaleni|zwężeni|niedomykalnoś|przerost|guz|torbiel|przepuklin|infekcj|zakażeni)[a-ząćęłńóśźż]*$/i;
/** Objaw zgłaszany przez osobę („skarży się na bóle kręgosłupa”) i zdarzenie po „stan po” („stan po udarze”). */
const RE_HEAD_SYMPTOM_W =
  /^(?:ból|bóle|bólu|bólem|bólami|bólów|kaszel|(?:dolegliwoś|dusznoś|zawrot|nudnoś|wymiot|gorączk|kaszl|krwawieni|drętwieni|obrzęk|udar|zawał)[a-ząćęłńóśźż]*)$/i;
const RE_HEAD_ALLERGY_W = /^(?:alergi|uczuleni|nietolerancj)[a-ząćęłńóśźż]*$/i;
const RE_ALLERGEN_W = atStart(`(?:${ALLERGEN}|pokarmow)[${LO}]*$`, 'i');
/** Wyraz medyczny w dalszej części frazy: narząd, część ciała, dziedzina, określenie choroby. */
const RE_MED_W = atStart(
  `(?:${ANATOMY}|(?:${ORGAN})[${LO}]*|[${LO}]*(?:${MED_STEM})[${LO}]*|${DX_SEV}|${CHOR_MOD}|${ZESP_MOD}|powikłan${L}|przemieszczeni${L}|zaostrzeni${L}|niedowład${L}|(?:lędźwiow|szyjn|piersiow|rdzeniow|biodrow|kolanow|barkow)${L}|obu|lewej|prawej|lewego|prawego|ręki|nogi|karku|brzucha|pleców|gardła|spojówek|mięśni${L}|nerwu|krzyżow${L})$`,
  'i',
);
const RE_ADJ_OBL_W = atStart(`[${LO}]{3,}(?:ej|ego|ych|ymi|ym|ich|imi|im)$`);
const RE_ADJ_NOM_W = atStart(`[${LO}]{3,}(?:n|w|t|ł|l|r|cz|sk|ck)[yae]$`);
const RE_VERB_W = /(?:ywa|iwa|awa|ała|iła|yła|ęła|ąła|eła|uje|ują|ał|ił|ył)$/;
/** Dopełniacz techniczny po części ciała („ramienia dźwigu”, „stopy fundamentowej”): to nie uraz. */
const RE_TECH_W = atStart(`${TECH_AFTER.slice('(?![ \\t]+'.length, -1)}$`, 'i');
const RE_GEN_W = atStart(`[${LO}]{3,}(?:a|u|y|i|ów|ek)$`);
/** Koniec frazy: spójnik, zaimek względny, czasownik posiłkowy, przyimek okolicznika. */
const RE_DX_STOP_W = atStart(
  `(?:a|ale|lecz|bo|że|iż|któr${L}|gdy|kiedy|jest|są|był${L}|ma|mają|miał${L}|się|nie|od|do|przez|dla|u|po|przy|według|wg|we|ponieważ|gdyż|więc|dlatego|co|jak|to|jednak|także|również|też|już|jeszcze|oraz|i|lub|albo|na|w|z|ze|o|typu|stopnia)$`,
  'i',
);
/** Osoba w dopełniaczu po nazwie choroby („autyzm syna”) należy do osoby, a nie do rozpoznania. */
const RE_PERSON_GEN_W =
  /^(?:syna|córki|dziecka|matki|ojca|męża|żony|babci|dziadka|brata|siostry|pacjenta|pacjentki|ucznia|uczennicy|wnuka|wnuczki|klienta|klientki|pracownika|pracownicy|strony|wnioskodawcy|wnioskodawczyni|małoletniego|małoletniej)$/i;

interface DxTok {
  t: string;
  a: number;
  b: number;
  /** icd: kod albo kod w nawiasie; mask: zakryta już dana o zdrowiu. */
  kind: 'icd' | 'mask' | 'word' | 'num' | 'punct';
  /** Odstęp przed wyrazem: spacje albo jedno łamanie wiersza przed małą literą. */
  gap: boolean;
}
const RE_DX_PIECE = new RegExp(
  String.raw`\[DANE O ZDROWIU\]|\(${SP0}(?:ICD(?:-?1[01])?${SP0}(?::${SP0})?)?${ICD_ANCH}(?:${ICD_SEP}${ICD_ANCH})*${SP0}\)|${ICD_ANCH}(?![\d${LETTER}])|[${LETTER}][${LETTER}'’]*(?:-[${UP}][${LETTER}'’]*)?|\d{1,2}(?![\d])|\S`,
  'g',
);
const RE_DX_GAP = /^(?:[ \t]{1,4}|[ \t]{0,4}\r?\n[ \t]{0,8})$/;
function dxTokens(s: string, max: number): DxTok[] {
  const out: DxTok[] = [];
  let prev = 0;
  RE_DX_PIECE.lastIndex = 0;
  for (let m = RE_DX_PIECE.exec(s); m && out.length < max; m = RE_DX_PIECE.exec(s)) {
    const gapText = s.slice(prev, m.index);
    const t = m[0];
    const kind =
      t === '[DANE O ZDROWIU]'
        ? 'mask'
        : t.startsWith('(') && t.length > 1
          ? 'icd'
          : ICD_ONLY.test(t)
            ? 'icd'
            : /^\d/.test(t)
              ? 'num'
              : /^[^\p{L}]/u.test(t)
                ? 'punct'
                : 'word';
    const nl = gapText.includes('\n');
    const gap =
      out.length === 0
        ? /^[ \t]{0,4}$/.test(gapText)
        : mtest(RE_DX_GAP, gapText) && (!nl || /^[a-ząćęłńóśźż(]/.test(t));
    out.push({ t, a: m.index, b: m.index + t.length, kind, gap });
    prev = m.index + t.length;
  }
  return out;
}
type DxHead = 'self' | 'mod' | 'body' | 'allergy' | 'symptom' | 'free';
function dxHeadKind(tok: DxTok, rest: string, free: boolean): DxHead | null {
  if (tok.kind === 'icd' || tok.kind === 'mask') return 'self';
  if (tok.kind !== 'word') return null;
  const w = tok.t;
  if (mtest(RE_ACR_W, w) || mtest(RE_MORPH_W, w) || PHRASE_AT_START.some((re) => re.test(rest)))
    return 'self';
  // sam „niedorozwój” jest rozpoznaniem tylko po silnej kotwicy przy osobie („rozpoznano u syna niedorozwój”)
  if (free && /^niedorozw(?:ój|oju|ojem)$/i.test(w)) return 'self';
  if (mtest(RE_HEAD_MOD_W, w)) return 'mod';
  if (mtest(RE_HEAD_BODY_W, w)) return 'body';
  if (mtest(RE_HEAD_ALLERGY_W, w)) return 'allergy';
  if (mtest(RE_HEAD_SYMPTOM_W, w)) return 'symptom';
  if (free && /^[a-ząćęłńóśźż]{3,}$/.test(w) && !mtest(RE_DX_STOP_W, w) && !mtest(RE_VERB_W, w))
    return 'free';
  return null;
}
const isMedTok = (k: DxTok): boolean =>
  k.kind === 'icd' ||
  (k.kind === 'word' && (mtest(RE_MED_W, k.t) || mtest(RE_MORPH_W, k.t) || mtest(RE_ACR_W, k.t)));

/**
 * Długość frazy rozpoznania od początku s albo 0. Fraza to nazwa choroby (po budowie słowa, skrót,
 * kod, fraza z listy albo nazwa ogólna z określeniem medycznym: „choroba otępienna”, „zespół
 * Aspergera”, „złamanie trzonu kości piszczelowej”) z określeniami i dopowiedzeniem („z zaburzeniami
 * uwagi”, „ze spektrum autyzmu”, „3 stopnia”, „(F84.0)”). Kończy ją znak interpunkcji, spójnik przed
 * czymś, co nie jest chorobą, czasownik albo przyimek okolicznika („od 2023 r.”, „w dzieciństwie”).
 * free: kotwica wskazała osobę („rozpoznano u niej …”), więc nazwa może być spoza budowy słowa.
 * cont: dopowiedzenie po zakrytej już chorobie, bez własnej nazwy, tylko wyrazy medyczne.
 */
function dxSpan(s: string, opts: { free?: boolean; cont?: boolean } = {}): number {
  const toks = dxTokens(s, 18);
  if (
    toks.some(
      (k, j) =>
        k.kind === 'word' && j > 0 && mtest(RE_TECH_W, k.t) && mtest(RE_MED_W, toks[j - 1].t),
    )
  )
    return 0;
  let i = 0;
  let head: DxHead = 'self';
  let end = 0;
  if (!opts.cont) {
    let lead = 0;
    while (
      i < toks.length &&
      lead < 2 &&
      toks[i].gap &&
      toks[i].kind === 'word' &&
      mtest(RE_LEAD_W, toks[i].t) &&
      !dxHeadKind(toks[i], s.slice(toks[i].a), false)
    ) {
      i++;
      lead++;
    }
    const tk = toks[i];
    if (!tk || !tk.gap) return 0;
    const rest = s.slice(tk.a);
    const kind = dxHeadKind(tk, rest, !!opts.free);
    if (!kind) return 0;
    head = kind;
    // fraza z listy na początku: cała do końca dopasowania
    const known = Math.max(0, ...PHRASE_AT_START.map((re) => re.exec(rest)?.[0].length ?? 0));
    end = Math.max(tk.b, tk.a + known);
    while (i + 1 < toks.length && toks[i + 1].b <= end) i++;
    i++;
  }
  // nazwa spoza budowy słowa („toczeń rumieniowaty układowy”) potrzebuje określenia medycznego: „talent muzyczny” nie
  let needMed = head === 'mod' || head === 'body' || head === 'free';
  let freeNext = 0;
  let joined = false;
  let afterHead = false;
  const startI = i;
  for (; i < toks.length && i < startI + 10; i++) {
    const k = toks[i];
    if (!k.gap) break;
    if (k.kind === 'icd' || k.kind === 'mask') {
      end = k.b;
      needMed = false;
      continue;
    }
    if (k.kind === 'punct') break;
    const prevW = toks[i - 1]?.t.toLowerCase() ?? '';
    const next = toks[i + 1];
    if (k.kind === 'num') {
      const nw = next?.t.toLowerCase() ?? '';
      if (
        /^(?:typu|stopnia|st\.?|stopień)$/.test(prevW) ||
        /^(?:stopnia|st|typu|stopień)$/.test(nw)
      ) {
        end = k.b;
        continue;
      }
      break;
    }
    const w = k.t.toLowerCase();
    if (/^(?:i|oraz|lub|albo)$/.test(w)) {
      if (opts.cont) break;
      // wyliczenie chorób („ADHD i zaburzenia lękowe”), ale nie „autyzm i jest wrażliwy”
      if (
        !next?.gap ||
        !(dxHeadKind(next, s.slice(next.a), false) || next.kind === 'icd' || next.kind === 'mask')
      )
        break;
      joined = true;
      continue;
    }
    if (
      /^(?:z|ze|o)$/.test(w) ||
      (w === 'na' && head === 'allergy') ||
      (w === 'w' && /^(?:obrębie|przebiegu|stadium|klatce|okolicy|odcinku)$/i.test(next?.t ?? ''))
    ) {
      if (!next?.gap || (next.kind !== 'word' && next.kind !== 'mask')) break;
      if (
        opts.cont &&
        next.kind === 'word' &&
        !(
          isMedTok(next) ||
          dxHeadKind(next, s.slice(next.a), false) ||
          mtest(RE_HEAD_SYMPTOM_W, next.t)
        )
      )
        break;
      freeNext = opts.cont ? 0 : 2;
      continue;
    }
    if (/^(?:typu|stopnia)$/.test(w)) {
      if (
        next?.kind !== 'num' &&
        !(
          next?.kind === 'word' &&
          /^[IVX]+$|^(?:pierwszego|drugiego|trzeciego|lekkiego|umiarkowanego|znacznego)$/.test(
            next.t,
          )
        )
      )
        break;
      continue;
    }
    if (mtest(RE_DX_STOP_W, w)) break;
    if (/^[\p{Lu}]/u.test(k.t)) {
      const eponym =
        mtest(RE_EPONYM_W, k.t) &&
        /^zesp/.test(prevW) &&
        !isGivenName(k.t) &&
        !(next?.kind === 'word' && /^[\p{Lu}]/u.test(next.t));
      if (mtest(RE_ACR_W, k.t) || eponym) {
        end = k.b;
        needMed = false;
        continue;
      }
      break;
    }
    if ((joined || opts.cont) && dxHeadKind(k, s.slice(k.a), false)) {
      // kolejna choroba wyliczenia albo nazwa w dopowiedzeniu („z zaburzeniami uwagi”): jej dopełniacz też
      end = k.b;
      joined = false;
      afterHead = true;
      continue;
    }
    if (afterHead && mtest(RE_GEN_W, w) && !mtest(RE_VERB_W, w) && !mtest(RE_PERSON_GEN_W, w)) {
      end = k.b;
      afterHead = false;
      continue;
    }
    afterHead = false;
    if (isMedTok(k) || (head === 'allergy' && mtest(RE_ALLERGEN_W, k.t))) {
      end = k.b;
      needMed = false;
      freeNext = 0;
      continue;
    }
    if (opts.cont) break;
    if (mtest(RE_PERSON_GEN_W, w)) break;
    if ((mtest(RE_ADJ_OBL_W, w) || mtest(RE_ADJ_NOM_W, w)) && !mtest(RE_VERB_W, w)) {
      end = k.b;
      continue;
    }
    // wyraz po „z”, „o” („z opóźnieniem rozwoju mowy”, „o charakterze mieszanym”)
    if (freeNext > 0 && !mtest(RE_VERB_W, w)) {
      end = k.b;
      freeNext--;
      continue;
    }
    // jeden rzeczownik w dopełniaczu tuż po nazwie („ból karku”, „zaburzeń integracji sensorycznej”)
    if (i === startI && mtest(RE_GEN_W, w) && !mtest(RE_VERB_W, w) && head !== 'free') {
      const nx = toks[i + 1];
      const medNext = nx?.gap && nx.kind === 'word' && (isMedTok(nx) || mtest(RE_ADJ_OBL_W, nx.t));
      if (head === 'symptom' || medNext) {
        end = k.b;
        continue;
      }
    }
    break;
  }
  if (needMed || (head === 'allergy' && end <= (toks[startI - 1]?.b ?? 0))) return 0;
  return end;
}

/** Osoba po „u” przy kotwicy rozpoznania („rozpoznano u niej”, „zdiagnozowano u syna Szymona”). */
const DX_PERSON_U = `u${SP4}(?:niego|niej|mnie|nich|nas|pacjent${L}|chor(?:ego|ej)|dziecka|syna|córki|matki|ojca|męża|żony|babci|dziadka|brata|siostry|ucznia|uczennicy|wnioskodaw${L}|ubezpieczon(?:ego|ej)|pozwan(?:ego|ej)|powoda|powódki|małoletni(?:ego|ej)|[${UP}][${LO}]+)(?:${SP4}[${UP}][${LO}]+)?`;
/**
 * Kotwica rozpoznania osoby: czasownik rozpoznania („rozpoznano”, „zdiagnozowała”) i imiesłów po „ma”
 * albo „z” („ma rozpoznane ADHD”, „z rozpoznanym autyzmem”, „z rozpoznaniem”). „Rozpoznał oskarżonego”
 * i „ma rozpoznane potrzeby” nie mają po sobie nazwy choroby, więc zostają.
 */
const RE_DX_STRONG = new RegExp(
  String.raw`${NOT_LETTER_BEFORE}(?:rozpozna(?:no|ła|ł|li|ły)|zdiagnozowa(?:no|ła|ł|li|ły)|(?:ma|mam|miał|miała|mają|mieli|posiada)${SP4}(?:rozpoznan|zdiagnozowan|stwierdzon)(?:e|y|ą|a|ego|ej|ym|ymi)|(?:z|ze)${SP4}(?:rozpoznan|zdiagnozowan)(?:ym|ymi|ą|em)|z${SP4}diagnozą|w${SP4}wywiadzie)${NLA}(?:${SP4}(${DX_PERSON_U}))?${SP0}:?(?=[ \t\n,–—])`,
  'gi',
);
const RE_DX_PERSON_BEFORE = nl(`${DX_PERSON_U}${SP4}$`, 'i');
/**
 * Kotwica słabsza: stwierdzenie, podejrzenie, wywiad, objawy, przyczyna, leczenie, skarga na objaw,
 * „stan po”. Fraza musi być nazwą choroby, a zdanie dotyczyć osoby („stwierdzono naruszenie”,
 * „z powodu awarii”, „leczenie nowotworów w Polsce” zostają).
 */
const RE_DX_WEAK = new RegExp(
  String.raw`${NOT_LETTER_BEFORE}(?:stwierdz(?:ono|ił|iła|ili|iły)|stwierdzon[oyae]|podejrzeni(?:e|a|em|u)(?:${SP4}(?:o|na))?|objaw(?:y|ami|ów)|z${SP4}powodu|ze${SP4}względu${SP4}na|z${SP4}uwagi${SP4}na|w${SP4}związku${SP4}z|w${SP4}przebiegu|na${SP4}skutek|wskutek|leczeni(?:e|a|u|em)|(?:uskarża|skarży|uskarżał|skarżył)(?:a)?${SP4}się${SP4}na|(?:zgłasza|zgłaszał|odczuwa|odczuwał)(?:a)?(?=${SP4}(?:bóle|ból|dolegliwości|duszność|drętwienie|zawroty)(?!${SP4}(?:w${SP4}(?:działaniu|funkcjonowaniu|obsłudze|pracy${SP4}(?:systemu|aplikacji|urządzenia|serwisu))|związane${SP4}z${SP4}(?:działaniem|obsługą|pracą${SP4}(?:systemu|aplikacji)))${NLA}))|stan(?:u|em|ie)?${SP4}po|diagnoz(?:a|ę|y|ie)(?:${SP4}w${SP4}kierunku)?|rozpoznani(?:e|a|em|u))${NLA}(?:${SP4}(${DX_PERSON_U}))?${SP0}:?(?=[ \t\n,–—])`,
  'gi',
);

/* ── Rozpoznanie w zdaniu ogólnym: warunek, zdanie względne reguły, kwantyfikator, dane zbiorcze ── */

/**
 * Spójnik zdania podrzędnego przed kotwicą w tym samym członie. Warunek („jeżeli”, „jeśli”, „gdyby”,
 * „o ile”) mówi o przypadku możliwym, chyba że wskazuje osobę z nazwy; „w razie” i „w przypadku”
 * także przy krewnym („W przypadku syna rozpoznano…” to konkretna osoba). „Gdy”, „kiedy” i zaimek
 * względny osoby z rozpoznaniem („u którego”, „u kogo”, „kto”) tylko wtedy, gdy nikt nie jest wskazany
 * wprost, rozpoznanie nie ma sprawcy („która rozpoznała” to lekarka i zdarzenie), a zdanie główne nie
 * opisuje zdarzenia z przeszłości. „Jeżeli chodzi o syna” to wprowadzenie tematu, a nie warunek.
 */
const RE_DX_COND = nb(
  `(?:(jeżeli|jeśli|gdyby|o${SP}ile)(?!${SP}chodzi${NLA})|(w${SP}razie|w${SP}przypadku)|(gdy|kiedy|u${SP}(?:którego|której|których|kogo)|kto))${NLA}`,
  'gi',
);
/** Rozpoznanie ze sprawcą („rozpoznała”, „zdiagnozowali”): zdarzenie, a nie reguła. */
const RE_DX_AGENT = atStart(`(?:rozpozna|zdiagnozowa)(?:ła|ł|li|ły)${NLA}`, 'i');
/** Granica członu zdania przed kotwicą: przecinek, średnik, dwukropek, myślnik, nawias. */
const RE_DX_CLAUSE_END = /[,;:(–—][^,;:(–—]*$/;
/**
 * Osoba wskazana wprost: krewny, zaimek osobowy, pierwsza osoba autora pisma, zaimek dzierżawczy.
 * Rola („pracownik”, „uczeń”, „pacjent”, „dziecko”) bywa podmiotem przepisu, więc tu się nie liczy.
 */
const RE_DX_CONCRETE = nb(
  `(?:syn(?:a|owi|em)?|córk(?:a|i|ę|ą|ce)|m(?:ąż|ęża|ężowi|ężem)|żon(?:a|y|ie|ą)|ojc(?:iec|a|u|em)|mat(?:ka|ki|ce|kę|ką)|bra(?:t|ta|tu|tem)|siostr${L}|babci${L}|dziad(?:ek|ka|kowi|kiem)|wnu(?:k|ka|czka|czki)|niego|niej|mnie|mój|moja|moje|mojego|mojej|moim|moją|nasz(?:a|e|ego|ej|ym)?|jestem|mam)${NOT_LETTER_AFTER}|${FIRST_PAST}`,
  'i',
);
/** Osoba z nazwy albo z danych: „Pan Nowak”, imię i nazwisko, zakryty PESEL. */
const namedInSentence = (sentence: string): boolean =>
  mtest(RE_PERSON_CS, sentence) || namePairAt(sentence) >= 0 || mtest(RE_NAMED, sentence);
/** Orzeczenie w czasie przeszłym w zdaniu głównym („rozpoczęliśmy terapię”, „skierowano go”): zdarzenie, a nie reguła. */
const RE_DX_PAST = new RegExp(
  `[${LO}]{2,}(?:ł|ła|ło|li|ły|łem|łam|łeś|łaś|liśmy|łyśmy)${NLA}|[${LO}]{3,}(?:ano|ono|ęto|yto|ito)${NLA}`,
  'i',
);
/** Grupa ludzi w liczbie mnogiej tuż przed kotwicą („Osobom z rozpoznaną…”, „dzieci z rozpoznanym…”). */
const RE_DX_GROUP_BEFORE = new RegExp(
  `(?<!(?:dwoje|troje|czworo|pięcioro|moje|moich|nasze|naszych|jej|jego)${SP4})${NLB}${GROUP}(?:${SP4}[${LO}]{3,}(?:ych|ich|ym|im|ymi|imi))?${SP4}$`,
  'i',
);
/** Dane zbiorcze przed nazwą choroby („45 przypadków boreliozy”, „zachorowań na gruźlicę”, „zakażeń HIV”). */
const RE_DX_COUNT_BEFORE = nb(
  `(?:przypadk(?:ów|i|ach)|zachorowa(?:ń|nia|niach)|zakaże(?:ń|nia)|zgon(?:ów|y)|ognisk(?:a)?|hospitalizacji)(?:${SP4}(?:na|z|ze))?${SP4}$`,
  'i',
);
/**
 * Rola w liczbie pojedynczej, która w przepisie i pouczeniu oznacza każdego takiego człowieka
 * („Pracownik z rozpoznaną…”, „pracownika z…”, „Dziecku z rozpoznanym…”, „osobę z…”). Strony
 * postępowania („wnioskodawca”, „powód”, „małoletni”, „ubezpieczony”) i krewni wskazują konkretną osobę,
 * więc ich tu nie ma.
 */
const DX_RULE_ROLE =
  '(?:pracowni(?:k|ka|kowi|kiem|ca|cy|cę|cą)|(?:kandydat|pacjent|student|beneficjent|klient)(?:a|owi|em|ka|ki|ce|kę|ką)?|osob(?:a|y|ie|ę|ą)|ucz(?:eń|nia|niowi|niem)|uczennic[ayęą]|' +
  'dzieck(?:o|a|iem|u)|chor(?:y|ego|emu|ym|a|ej|ą)|kierowc[ayęą]|' +
  'żołnierz(?:a|owi|em)?|funkcjonariusz(?:a|owi|em)?|świadczeniobiorc[ayęą]|podopieczn(?:y|ego|emu|ym|a|ej|ą)|' +
  'wychowan(?:ek|ka|kowi|kiem)|osadzon(?:y|ego|emu|ym)|mieszkan(?:iec|ca|cowi|cem|ka|ki|ce|kę|ką)|' +
  'cudzoziem(?:iec|ca|cowi|cem|ka|ki|ce|kę|ką)|dorosł(?:y|ego|emu|ym)|senior(?:a|owi|em|ka|ki)?)';
/** Rola tuż przed kotwicą „z rozpoznaną”, „z podejrzeniem”, „z” (z jednym przymiotnikiem między nimi). */
const RE_DX_ROLE_BEFORE = nl(
  `${DX_RULE_ROLE}(?:${SP4}[${LO}]{3,}(?:y|a|e|ego|ej|emu|ym|ą))?${SP4}(?:z|ze)` +
    `(?:${SP4}(?:(?:rozpoznan|zdiagnozowan|stwierdzon)[${LO}]*|podejrzeniem(?:${SP4}(?:o|na))?|diagnozą))?[ \\t]{0,4}$`,
  'i',
);
/**
 * Orzeczenie reguły: możliwość, uprawnienie, obowiązek, procedura w stronie biernej czasu
 * teraźniejszego („może skorzystać”, „nie może uzyskać”, „ma prawo”, „przysługuje”, „jest przewożony”,
 * „zostaje skierowany”). Stan leczenia osoby („jest hospitalizowany”, „jest leczony”) to opis faktu.
 */
const RE_DX_RULE_PRED = nb(
  `(?:może|mogą|można|musi|muszą|powin(?:ien|na|no|ni|ny)|ma${SP4}prawo|mają${SP4}prawo|przysługuj${L}|należy|zostaje|zostają|` +
    `(?:jest|są)${SP4}(?!(?:hospitaliz|obserwow|monitorow|diagnozow|konsultow|rehabilitow|lecz)[${LO}]*)[${LO}]{3,}(?:ywan|iwan|owan|awan|żon|szon)[yaei])${NLA}`,
  'i',
);
/**
 * Przepis o roli w liczbie pojedynczej („Pracownik z rozpoznaną depresją może skorzystać z urlopu”,
 * „Pracodawca może skierować pracownika z rozpoznaną depresją…”, „Pacjent z podejrzeniem udaru jest
 * przewożony na SOR”): rola tuż przed kotwicą i orzeczenie reguły przed nią albo zaraz za frazą w tym
 * samym członie. Osoba z nazwy, krewny i pierwsza osoba robią z tego fakt o konkretnej osobie.
 */
function roleRule(
  text: string,
  s0: number,
  sEnd: number,
  a: number,
  b: number,
  sentence: string,
): boolean {
  if (!mtest(RE_DX_ROLE_BEFORE, text.slice(Math.max(s0, a - 80), a))) return false;
  if (namedInSentence(sentence) || mtest(RE_DX_CONCRETE, sentence)) return false;
  if (mtest(RE_DX_RULE_PRED, text.slice(s0, a))) return true;
  const tail = text.slice(b, sEnd);
  const w = RE_DX_RULE_PRED.exec(tail);
  return !!w && !mtest(RE_COORD, tail.slice(0, w.index));
}
/**
 * Rozpoznanie w zdaniu ogólnym, a nie fakt o konkretnej osobie: warunek i zdanie względne reguły
 * („Jeżeli u dziecka zdiagnozowano autyzm, rodzice mogą…”, „Uczeń, u którego rozpoznano dysleksję,
 * może…”), kwantyfikator i grupa przed kotwicą („Każdy uczeń z rozpoznanym ADHD…”, „Osobom
 * z rozpoznaną padaczką…”), dane zbiorcze („rozpoznano 312 przypadków gruźlicy”, „według danych
 * NFZ”). at to początek kotwicy, [a, b) to fraza choroby. Wspólny strażnik silnej i słabej kotwicy
 * oraz nazw chorób spoza listy (diseaseAnchor).
 */
function generalDx(text: string, starts: number[], at: number, a: number, b: number): boolean {
  // zdanie przycięte do SPAN znaków z każdej strony, jak w sentenceAt (długi wiersz bez kropek nie jest całym tekstem)
  const si = sentenceIndex(starts, at);
  const s0 = Math.max(starts[si], at - SPAN);
  const sEnd = Math.min(si + 1 < starts.length ? starts[si + 1] : text.length, b + SPAN);
  const sentence = text.slice(s0, sEnd);
  // osoba wskazana za frazą w statystyce („…, w tym u Pana Nowaka”) to fakt o niej mimo liczebnika
  const member = namedMember(text.slice(a, sEnd));
  if (!member && (mtest(RE_STATS, sentence) || mtest(RE_DX_COUNT_BEFORE, lookBack(text, a, 40))))
    return true;
  if (
    (!member && populationSubject(text, starts, at)) ||
    mtest(RE_DX_GROUP_BEFORE, text.slice(Math.max(s0, at - 60), at))
  )
    return true;
  if (roleRule(text, s0, sEnd, a, b, sentence)) return true;
  // człon z kotwicą: od ostatniej granicy przed kotwicą; spójnik po przecinku („Uczeń, u którego”) należy do członu
  const { clause, cond, caseOf, rel } = dxClause(text.slice(s0, at));
  if (!cond && !caseOf && !rel) return false;
  if (namedInSentence(sentence)) return false;
  if (cond) return true;
  if (mtest(RE_DX_CONCRETE, sentence)) return false;
  if (caseOf) return true;
  if (mtest(RE_DX_AGENT, text.slice(at, at + 20))) return false;
  // zdanie główne: przed członem z kotwicą i po przecinku za frazą
  const rest = text.slice(b, sEnd);
  const comma = rest.search(/[,;–—]/);
  const main = `${text.slice(s0, at - clause.length)} ${comma >= 0 ? rest.slice(comma + 1) : ''}`;
  return !mtest(RE_DX_PAST, main);
}
/** Człon z kotwicą rozpoznania na końcu head i rodzaj spójników w nim (warunek, przypadek, zdanie względne). */
const dxClause = memo(
  (head: string): { clause: string; cond: boolean; caseOf: boolean; rel: boolean } => {
    const cut = RE_DX_CLAUSE_END.exec(head);
    const clause = cut ? head.slice(cut.index + 1) : head;
    let cond = false;
    let caseOf = false;
    let rel = false;
    RE_DX_COND.lastIndex = 0;
    for (let m = RE_DX_COND.exec(clause); m; m = RE_DX_COND.exec(clause)) {
      if (m[1]) cond = true;
      else if (m[2]) caseOf = true;
      else rel = true;
    }
    return { clause, cond, caseOf, rel };
  },
);

/**
 * Skrót choroby w nazwie własnej: po rzeczowniku instytucji, firmy, klubu albo programu („Instytutu
 * IBS”, „Fundacji AIDS Healthcare”, „klubie RZS Rzeszów”, „spółki OCD Consulting”) albo przed wyrazem
 * z wielkiej litery („IBS PAN”, „SMA Solar”).
 */
const RE_ACR_INST_BEFORE = nb(
  `(?:instytut|fundacj|stowarzysz|towarzyst|klub|spół|spółk|firm|zakład|centr|związ|federacj|program|projekt|grup|sekcj|drużyn|organizacj|agencj|biur|fundusz|kampani|konferencj|kongres|portal|serwis|aplikacj|poradni|ośrod|szkoł|przedszkol|katedr|pracowni|laboratori|mark|platform|sieci)${L}${SP4}[„"»]?$`,
  'i',
);
const RE_ACR_NAME_AFTER = atStart(`[”"«]?${SP4}[${UP}]`);
const RE_ACR_ANY = nl(`(?:${DX_ACRONYM})${NLA}`, 'g');
function acronymInName(text: string, a: number, b: number): boolean {
  const span = text.slice(a, b);
  RE_ACR_ANY.lastIndex = 0;
  for (let m = RE_ACR_ANY.exec(span); m; m = RE_ACR_ANY.exec(span)) {
    const x = a + m.index;
    const y = x + m[0].length;
    if (
      mtest(RE_ACR_INST_BEFORE, lookBack(text, x, 40)) ||
      mtest(RE_ACR_NAME_AFTER, text.slice(y, y + 6))
    )
      return true;
  }
  return false;
}
function acronymAnchor(
  text: string,
  starts: number[],
  from: number,
  to: number,
  mask: string,
): boolean {
  return !acronymInName(text, from, to) && diseaseAnchor(text, starts, from, to, mask);
}

/**
 * Zespół z nazwiskiem („zespół Aspergera”) to rozpoznanie tylko tuż po kotwicy rozpoznania albo
 * przyczyny i przy osobie, która go ma („rozpoznano zespół Downa”, „ze względu na zespół Aspergera”,
 * „ma zespół Tourette’a”, „dziecko z zespołem Retta”). Bez niej „w zespole Mazura”, „do zespołu
 * Nowaka”, „członkiem zespołu Kubiaka”, „w związku z zespołem Wójcika” to zespół ludzi, także
 * w piśmie szpitala czy przychodni, gdzie słownictwo medyczne stoi obok.
 */
const RE_ZESP_EPONYM = atStart(`${cap('zesp')}(?:ół|ołu|ołem|ole)${WS}[${UP}]`);
const RE_EPONYM_LEAD = nb(
  `(?:(?:rozpozna|zdiagnozowa)(?:no|ła|ł|li|ły|ny|na|ne|nym|ną|nego|nej)|stwierdzon(?:o|y|ym|ego|ej)|(ma|mam|miał(?:a)?|mają|mieli|posiada)|(?:cierpi|choruj)(?:e|ący|ąca|ącego|ącej)?${SP4}na|` +
    `z${SP4}powodu|ze${SP4}względu${SP4}na|z${SP4}uwagi${SP4}na|w${SP4}przebiegu|na${SP4}skutek|wskutek|w${SP4}wywiadzie|objaw(?:y|ami|ów)|podejrzeni(?:e|a|em|u)(?:${SP4}(?:o|na))?|rozpoznani(?:e|a|em|u)|diagnoz(?:a|ę|y|ie|ą)|leczeni(?:e|a|u|em)|stan(?:u|em|ie)?${SP4}po|` +
    `(?:dzieck(?:o|a|iem)|syn(?:a|em)?|córk[aią]|pacjent(?:a|em|ka|ki|ką)?|chłop(?:iec|ca|cem)|dziewczyn(?:ka|ki|ką)|ucz(?:eń|nia|niem)|uczennic[ayą]|małoletni(?:ego|ej|m|a)?|wnu(?:k|ka|kiem|czka|czki)|niemowl(?:ę|ęcia)|chor(?:y|ego|ej|ym))${SP4}z)` +
    `(?:${SP4}u${SP4}[${LETTER}]+(?:${SP4}[${UP}][${LO}]+)?)?(?:${SP4}${DX_SEV}){0,2}${SP0}(?::${SP0})?$`,
  'i',
);
/**
 * Podmiot przed „ma”, „miał”, „posiada”: osoba, która może mieć chorobę (krewny, rola, zaimek, „Pan
 * Nowak”, imię i nazwisko, pierwsza osoba). Instytucja („Szkoła ma zespół Kubiaka”) i funkcja bez
 * osoby („Dyrektor ma zespół Nowaka”) mają zespół ludzi.
 */
const RE_EPONYM_SUBJ = nb(
  `(?:on|ona|ono|oni|one|dzieck[oa]|dzieci|syn|córka|chłopiec|dziewczynka|dziewczyna|uczeń|uczennica|pacjent(?:ka)?|chor[ya]|wnu(?:k|czka)|niemowlę|bliźni(?:ak|aczka|ęta)|brat|siostra|małoletni(?:a)?|podopieczn[ya]|wychowan(?:ek|ka))${NOT_LETTER_AFTER}`,
  'i',
);
/**
 * Dopowiedzenie organizacyjne po nazwisku („do pomocy”, „do obsługi zawodów”, „w dziale IT”, „z biura
 * projektów”): zespół ludzi, nie zespół chorobowy. Czas („do dziś”, „do końca życia”) nie jest celem.
 */
const RE_EPONYM_ORG_AFTER = atStart(
  `${SP4}(?:(?:do|przy|dla)${SP4}(?!(?:dziś|dzisiaj|teraz|końca|tej|chwili|obecnie|śmierci|urodzenia)${NLA})[${LO}]{3,}|` +
    `(?:w|we|z|ze|na)${SP4}(?:dzia|wydzia|oddzia|biur|firm|spół|urzęd|urząd|szkol|szkoł|referac|sekcj|zakład|projek|pracy|pracowni|gmin|starostw|ośrod|placówk|budow|stanowisk|zmian|magazyn|sklep|siedzib|instytu|klub|drużyn|redakcj|kancelari|centr)${L})`,
  'i',
);
/**
 * Kotwica przed zespołem z nazwiskiem. Po czasowniku posiadania („ma zespół …”) dodatkowo podmiot
 * musi być osobą, a po nazwisku nie może stać dopowiedzenie organizacyjne.
 */
function eponymLead(text: string, from: number, to: number): boolean {
  const lo = Math.max(0, from - 80);
  const m = RE_EPONYM_LEAD.exec(text.slice(lo, from));
  if (!m) return false;
  if (m[1] === undefined) return true;
  if (mtest(RE_EPONYM_ORG_AFTER, text.slice(to, to + 60))) return false;
  if (/^mam$/i.test(m[1])) return true;
  const head = text.slice(Math.max(0, from - 160), lo + m.index);
  const subj = head.slice(Math.max(head.search(/[.!?\n][^.!?\n]*$/) + 1, 0));
  return mtest(RE_EPONYM_SUBJ, subj) || hasPerson(subj) || namePairAt(subj) >= 0;
}

/**
 * Wtrącenie między kotwicą a nazwą choroby („rozpoznano, według zaświadczenia z 3 marca, …”,
 * „stwierdzono — jak wynika z dokumentacji — …”): krótkie, w przecinkach albo myślnikach, bez zdania
 * podrzędnego („stwierdzono, że…”).
 */
const INSERT = `[,–—](?![ \\t]*(?:że|iż|któr))[^,–—.;:\\n]{2,40}[,–—]`;
const RE_INSERT = atStart(`[ \\t]*(?:${INSERT}[ \\t]*)?`);
/** Rozpoznanie po kotwicy: zakrywa nazwę choroby do końca frazy, kotwica zostaje jawna. */
function maskDiagnoses(ctx: RedactCtx, mask: string): void {
  for (const [re, strong] of [
    [RE_DX_STRONG, true],
    [RE_DX_WEAK, false],
  ] as const) {
    const text = ctx.text;
    const starts = sentenceStarts(text);
    const spans: [number, number][] = [];
    // to samo co pętla exec z lastIndex, z szukaniem przy napisach gwarancji (NearMatcher)
    const near = new NearMatcher(text, re);
    let next = 0;
    for (let m = near.next(0); m; m = near.next(next)) {
      next = m.index + m[0].length;
      const from = m.index + m[0].length;
      const s = text.slice(from, from + 220);
      const lead = RE_INSERT.exec(s)?.[0].length ?? 0;
      if (s.startsWith(mask, lead)) continue;
      // osoba po „u” przy kotwicy („rozpoznano u niej …”, „U wnioskodawczyni rozpoznano …”)
      const who = !!m[1] || mtest(RE_DX_PERSON_BEFORE, lookBack(text, m.index, 60));
      const len = dxSpan(s.slice(lead), { free: strong && who });
      if (!len) continue;
      const a = from + lead;
      const b = a + len;
      if (inProperName(text, a, text.slice(a, b)) || uncheckedOption(text, a)) continue;
      const sentence = sentenceAt(text, starts, a, b);
      if (
        isGenericRule(sentence) ||
        mtest(RE_ICD_GENERAL, sentence) ||
        generalDx(text, starts, m.index, a, b)
      )
        continue;
      if (
        mtest(RE_GROUP_AFTER, text.slice(b, b + 80)) ||
        genericBefore(text, a) ||
        acronymInName(text, a, b)
      )
        continue;
      // zespół z nazwiskiem bez kotwicy rozpoznania tuż przed nim („w związku z zespołem Nowaka”) to zespół ludzi
      if (mtest(RE_ZESP_EPONYM, text.slice(a, b)) && !eponymLead(text, a, b)) continue;
      if (!strong && !diseaseAnchor(text, starts, a, b, mask)) continue;
      spans.push([a, b]);
      next = b;
    }
    if (!spans.length) continue;
    // wynik składany jednym przejściem: podstawianie od końca kopiowałoby cały tekst przy każdej masce
    const parts: string[] = [];
    let pos = 0;
    for (const [a, b] of spans) {
      parts.push(text.slice(pos, a), ctx.hit('ZDROWIE'));
      pos = b;
    }
    parts.push(text.slice(pos));
    ctx.text = parts.join('');
    // indeks napisów fraz i początki zdań przesunięte o te same zmiany (gdy opisywały ten tekst)
    const index = phraseIndex();
    const edits = spans.map(([a, b]): Edit => [a, b - a, mask.length]);
    if (index.isFor(text)) index.update(ctx.text, edits);
    followEdits(text, ctx.text, edits);
  }
}

/**
 * Dopowiedzenie przy zakrytej chorobie wchodzi do tej samej maski: stopień przed nią („ostrej [ZDROWIE]”,
 * „przewlekła [ZDROWIE]”), określenia, kod i „z …” po niej („[ZDROWIE] nawracającej (F33.1)”, „[ZDROWIE]
 * z niedowładem prawostronnym”, „[ZDROWIE] obu oczu”) i rozpoznanie w nawiasie („[ZDROWIE] (grypa
 * z powikłaniami)”). Po masce tylko wyrazy medyczne, więc „[ZDROWIE] ciężkiej pracy” zostaje.
 */
function extendMasks(ctx: RedactCtx, mask: string): void {
  const M = escapeRe(mask);
  const reBefore = nl(`(?:${DX_SEV})${SP4}${M}`, 'gi');
  const reParen = new RegExp(`${M}${SP0}\\(([^()\\n]{2,80})\\)`, 'g');
  // przysłówek leczenia za wtrąceniem („[leczona] — według zaświadczenia — onkologicznie”); wtrącenie zostaje
  const reAdv = new RegExp(`(${M}${SP0}${INSERT}${SP0})${MED_ADV}`, 'g');
  // Domknięcie maski: cyfra typu sklejona z nazwą („[SMA]2”), typ albo stopień („typu 2”, „II st.” po
  // „stopnia”), poziom kręgosłupa („na poziomie Th10”, „L4/L5”), skala z wynikiem („EDSS 6,5”), kod ICD
  // z kropką za dopowiedzeniem („, epizod obecny umiarkowany F33.1”) i sposób leczenia („leczoną insuliną”).
  // Wyraz dopowiedzenia przed kodem ICD; numer sali, pokoju i lokalu w tym samym kształcie („sala numer
  // B12.3”, „pokój nr A01.2”) to nie rozpoznanie.
  const ICD_TAIL_WORD = `(?!(?:numer|nr|sal[aięy]|pokoj[ue]|pokój|pok|gabinet${L}|piętr${L}|budyn${L}|lokal${L}|bud|segment${L}|pawilon${L})${NLA})[${LO}]{3,}`;
  const reTail = new RegExp(
    String.raw`${M}(?:\d{1,2}(?!\d)|${SP}(?:typu|stopnia)${SP}(?:\d{1,2}|[IVX]{1,4})${NOT_LETTER_AFTER}|${SP}na${SP}poziomie${SP}(?:C|Th|L|S)\d{1,2}(?:${SP0}[/–-]${SP0}(?:C|Th|L|S)?\d{1,2})?${NOT_LETTER_AFTER}|,?${SP0}(?:EDSS|NYHA|GCS|MMSE)${SP0}\d{1,2}(?:[.,]\d)?${NOT_LETTER_AFTER}|,?(?:${SP}${ICD_TAIL_WORD}){0,3}${SP}[A-TV-Z]\d{2}\.\d{1,2}${NOT_LETTER_AFTER}|${SP}(?:leczon|kontrolowan|wyrównan)${L}${SP}(?:insulin${L}|dietą|lekami|farmakologicznie|doustnie)${NOT_LETTER_AFTER}|${SP}w${SP}trakcie${SP}leczenia(?:${SP}[${LO}]{2,}ego)?${NOT_LETTER_AFTER}|${SP}(?:reaktywn|pourazow|nawracając|przewlekł|wtórn|pierwotn)(?:a|ą|e|y|ej|ego|ym)${NOT_LETTER_AFTER})`,
    'g',
  );
  // Wynik w skali Barthel w wierszu z zakrytą daną („(skala Barthel 10 pkt)”, „w skali Barthel (dziś orientacyjnie
  // 15 pkt)”); przedział w kryterium („uzyskały 0–40 pkt”) i skala bez maski zostają.
  // Próg w kryterium („poniżej 40 pkt”, „nie więcej niż 40 pkt”) to warunek przyjęcia, a nie wynik osoby.
  const BARTHEL_SCORE = String.raw`(?:(?!(?:poniżej|powyżej|ponad|mniej|więcej|nie|niż|do|od|co|najmniej|najwyżej|maksymalnie|minimalnie|minimum|maksimum|przynajmniej)${NLA})[${LO}]{2,}${SP}){0,3}\d{1,3}${SP}pkt\.?`;
  const reBarthel = new RegExp(
    String.raw`${NLB}(?:skal[iaęą]${SP})?Barthel${L}${SP0}(?:\(${SP0}${BARTHEL_SCORE}${SP0}\)|${BARTHEL_SCORE})`,
    'g',
  );
  for (let round = 0; round < 3; round++) {
    const before = ctx.text;
    ctx.text = ctx.text.replace(reBefore, mask);
    ctx.text = ctx.text.replace(reParen, (m: string, inner: string) => {
      const t = inner.trim();
      return t !== mask && dxSpan(t) === t.length ? mask : m;
    });
    ctx.text = ctx.text.replace(reAdv, (_m: string, head: string) => head + mask);
    ctx.text = ctx.text.replace(reTail, mask);
    ctx.text = ctx.text.replace(reBarthel, (m: string, offset: number, whole: string) => {
      const lineStart = whole.lastIndexOf('\n', offset) + 1;
      return whole.slice(Math.max(lineStart, offset - 300), offset).includes(mask) ? mask : m;
    });
    let out = '';
    let pos = 0;
    for (let i = ctx.text.indexOf(mask, pos); i >= 0; i = ctx.text.indexOf(mask, pos)) {
      const after = i + mask.length;
      // granica kolumny tabeli za maską („[ZDROWIE]⇥znaczny”) to nie dalszy ciąg nazwy
      const len = tableGapAt(ctx.text, after)
        ? 0
        : dxSpan(ctx.text.slice(after, after + 160), { cont: true });
      out += ctx.text.slice(pos, after);
      pos = after + len;
      // wyliczenie po przecinku („[ZDROWIE] wieloraką, obniżone napięcie mięśniowe”): kolejna nazwa choroby
      const e = /^[^,.;:()\n]{0,24},[ \t]*/.exec(ctx.text.slice(pos, pos + 40))?.[0].length ?? 0;
      const l2 =
        e && !ctx.text.startsWith(mask, pos + e)
          ? dxSpan(ctx.text.slice(pos + e, pos + e + 160))
          : 0;
      if (l2) {
        out += ctx.text.slice(pos, pos + e) + mask;
        pos += e + l2;
      }
    }
    ctx.text = out + ctx.text.slice(pos);
    if (ctx.text === before) break;
  }
}

export function passHealth(ctx: RedactCtx): void {
  if (!ctx.on('ZDROWIE')) return;
  clearMemo();
  const hidden = hidePatterns(ctx);
  try {
    passHealthWith(ctx);
  } finally {
    clearMemo();
    ctx.text = restorePatterns(ctx.text, hidden);
  }
}

/**
 * Wzór wypowiedzi w pierwszej osobie, a nie fakt o autorze: pytanie z FAQ („1. Jestem w ciąży i straciłam
 * pracę. Czy przysługuje mi zasiłek?”), hasło albo tytuł w cudzysłowie („„Jestem w ciąży – ustąp mi
 * miejsca””, „„Mam orzeczenie o niezdolności do pracy. Co dalej?””) i nagłówek poradnika z pytaniem
 * bezosobowym („Mam orzeczenie o niepełnosprawności. Jak uzyskać kartę parkingową?”). Mail osoby
 * („Jestem w ciąży. Czy mogę wcześniej skorzystać z urlopu?” bez numeru pozycji) zostaje kotwicą.
 */
const FIRST_SAY = capAlt(
  'jestem|mam|choruję|cierpię|biorę|przyjmuję|leczę|byłam|byłem|miałam|miałem|straciłam|straciłem|urodziłam',
);
/** Zdanie w pierwszej osobie od początku wiersza (po numerze pozycji): do kropki, pytajnika albo półpauzy. */
const RE_FAQ_ITEM = new RegExp(
  `^([ \\t]*(?:\\d{1,2}[.)]|[-•*]|P:|Pytanie${SP0}:)[ \\t]*)((?:${FIRST_SAY})${NLA}[^.!?\\n–—]{1,140})(?=(?:[.!?]|${SP4}[–—])[^\\n]*\\?[ \\t”"]*\\r?$)`,
  'gm',
);
/**
 * To samo zdanie w cudzysłowie na początku wiersza albo po nazwie materiału („Poradnik:”, „hasło”,
 * „plakat”); cytat wypowiedzi osoby („powiedziała: „Mam cukrzycę””) zostaje kotwicą.
 */
const RE_FAQ_QUOTE = new RegExp(
  `((?:^[ \\t]*|${NLB}(?:${capAlt('poradnik|hasł|kampani|plakat|ulotk|broszur|tytuł|temat|cykl|akcj|spot|artykuł|naklejk|napis|seri')})[${LO}]{0,6}(?:${SP4}[^„“"«\\n]{0,40}?)?${SP0}(?::${SP0})?|${NLB}pt\\.${SP0})[„“"«])((?:${FIRST_SAY})${NLA}[^.!?\\n–—”"»]{1,140})(?=[^\\n”"»]{0,100}[”"»])`,
  'gm',
);
/** Pierwsza osoba na początku wiersza i zaraz pytanie bezosobowe („Jak uzyskać…?”, „Co dalej?”). */
const RE_FAQ_HOWTO = new RegExp(
  `^([ \\t]*)((?:${FIRST_SAY})${NLA}[^.!?\\n–—]{1,140})(?=[.!]${SP4}(?:Jak|Gdzie|Kiedy|Ile|Co${SP4}dalej|Co${SP4}zrobić|Jakie|Kto)${NLA}(?![^?\\n]*${NLB}(?:mogę|muszę|mam|chcę|powinn${L}|zrobiłe[mś]|zrobiłam)${NLA})[^?\\n]{0,100}\\?[ \\t”"]*\\r?$)`,
  'gm',
);
const HIDE_OPEN = '';
const HIDE_CLOSE = '';
const RE_HIDDEN = new RegExp(`${HIDE_OPEN}([\\uE100-\\uE8FF])${HIDE_CLOSE}`, 'g');
/** Zdania wzoru znikają z tekstu na czas przebiegu zdrowia (sentinel bez liter i cyfr) i wracają po nim. */
function hidePatterns(ctx: RedactCtx): string[] {
  const hidden: string[] = [];
  const hide = (_m: string, lead: string, said: string): string => {
    if (hidden.length >= 0x700) return `${lead}${said}`;
    hidden.push(said);
    return `${lead}${HIDE_OPEN}${String.fromCharCode(0xe100 + hidden.length - 1)}${HIDE_CLOSE}`;
  };
  if (
    !/[Jj]estem|[Mm]am|[Cc]horuję|[Cc]ierpię|[Bb]iorę|[Pp]rzyjmuję|[Ll]eczę|[Bb]ył[ae]m|[Mm]iał[ae]m|[Ss]tracił[ae]m|[Uu]rodziłam/.test(
      ctx.text,
    )
  )
    return hidden;
  ctx.text = ctx.text
    .replace(RE_FAQ_ITEM, hide)
    .replace(RE_FAQ_QUOTE, hide)
    .replace(RE_FAQ_HOWTO, hide);
  return hidden;
}
function restorePatterns(text: string, hidden: string[]): string {
  if (!hidden.length) return text;
  return text.replace(RE_HIDDEN, (m: string, c: string) => hidden[c.charCodeAt(0) - 0xe100] ?? m);
}
function passHealthWith(ctx: RedactCtx): void {
  const mask = ctx.M.ZDROWIE;
  healthInput = ctx.text;
  tableRows = ctx.tablePersonRows;
  maskSections(ctx);
  maskNoteColumns(ctx);
  maskDrugs(ctx);
  maskDoseSentences(ctx);
  maskVerbDrugs(ctx, mask);
  maskEnglishDrugs(ctx);
  maskBareDrugs(ctx, mask);
  maskDrugFirst(ctx, mask);
  maskIcdAnchored(ctx);
  maskPhrases(ctx, mask);
  maskDrugClasses(ctx, mask);
  // drugi raz: choroba zakryta przez frazy jest kotwicą leku w tym samym zdaniu („cukrzyca się rozjechała i chcą, żeby brała insulinę”)
  maskBareDrugs(ctx, mask);
  maskDrugFirst(ctx, mask);
  mergeIcdInParens(ctx, mask);
  extendMasks(ctx, mask);
  maskDrugAfterMask(ctx, mask);
  maskIcdInParens(ctx);
  mergeAfterMask(ctx, mask);
  mergeAdviceCause(ctx, mask);
}

/**
 * Przyczyna zalecenia lekarza wchodzi do maski zalecenia, gdy jest daną o zdrowiu („zalecił [DANE
 * O ZDROWIU] ze względu na obniżoną odporność”). Przyczyna spoza zdrowia („z powodu sytuacji w pracy”)
 * zostaje jawna, a nawias za nią („(mobbing ze strony kierownika…)”) jest już dalszą treścią. Przyczyna
 * zakryta osobno przez nazwę choroby („zalecił pacjentowi [DANE O ZDROWIU] z powodu [DANE O ZDROWIU]”)
 * zostaje osobno, ale dalszy człon jej wyliczenia („… i otyłości”) idzie do jej maski. Spójnik skutku
 * („w związku z czym ośrodek przyznał…”, „w związku z tym proszę o…”) to dalsza treść pisma, nie przyczyna.
 */
function mergeAdviceCause(ctx: RedactCtx, mask: string): void {
  const M = escapeRe(mask);
  if (!ctx.text.includes(mask)) return;
  const advice = `${NOT_LETTER_BEFORE}(?:zalecił|zaleciła|zalecili|zalecono|zaleciłem|zaleciłam)${SP8}(?:(?:${ADVICE_ADDRESSEE}|stale|bezwzględnie)${SP8})?${M}`;
  const because = `${SP4}(?:z${SP4}powodu|ze${SP4}względu${SP4}na|w${SP4}związku${SP4}z)${NLA}`;
  const tail = `(?=${SP0}(?:[.;:),(]|$))`;
  const re = new RegExp(
    `(?<=${advice})(${because}(?!${SP4}(?:${M}|(?:czym|tym|powyższym)${NLA}))([^.;:()\\n,[\\]]{2,80}?))${tail}`,
    'gm',
  );
  ctx.text = ctx.text.replace(re, (all: string, _c: string, cause: string) =>
    hasMedVocab(cause) || mtest(RE_ADVICE_CAUSE_HEALTH, cause) ? '' : all,
  );
  const more = new RegExp(
    `(?<=${advice}${because}${SP4})${M}${SP4}(?:i|oraz|lub|albo)${SP4}[^.;:()\\n,[\\]]{2,60}?${tail}`,
    'gm',
  );
  ctx.text = ctx.text.replace(more, mask);
}
