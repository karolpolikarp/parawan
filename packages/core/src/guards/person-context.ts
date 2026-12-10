// Strażniki kontekstu osoby: instytucja przed adresem, granice komórek tabeli, patroni, inicjały
// i łańcuchy kropkowe, homografy nazwisk przy imieniu, role i głowy przed osobą wersalikami.
import { PERSON_MASK_SRC, PL_LO, PL_UP } from '../charset.js';
import { RE_JSON_ESC_PUA } from '../context.js';
import { RE_INSTITUTION_WORD } from './eponyms.js';
import { LEGAL_ENTITY_WORDS, PROPER_NAME_HEADS } from './roles.js';

// Przymiotniki w nazwach miejscowości („Nowa Wieś”, „Stary Sącz”), które nie odbierają adresu jako
// nazwa podmiotu. „nowa” i „nowy” są w LEGAL_ENTITY_WORDS, pozostałe formy dopełniają parę.
export const ADDR_PLACE_ADJ_OK = new Set<string>('nowa nowe nowy stara stare stary'.split(' '));
// Obiekt publiczny przed adresem („Hala sportowa przy …”): adres obiektu, nie osoby.
export const RE_PUBLIC_FACILITY_WORD =
  /^(?:aptek\p{L}*|przychodni\p{L}*|hal[aięą]|sal[aięą]|parking\p{L}*|stadion\p{L}*|basen\p{L}*|boisk\p{L}*|kin[oaie]|kinie|poczt\p{L}*|bibliotek\p{L}*|muze\p{L}*|szpital\p{L}*|klinik\p{L}*|hospicj\p{L}*|przedszkol\p{L}*|żłob\p{L}*|liceum|gimnazj\p{L}*|hotel\p{L}*|dworz?c\p{L}*|targowisk\p{L}*|pawilon\p{L}*|cmentarz\p{L}*|kaplic\p{L}*|plebani\p{L}*|remiz\p{L}*|pływalni\p{L}*|lodowisk\p{L}*|zdrowia)$/u;
export function institutionBeforeAddr(before: string): boolean {
  const ws = before
    .replace(/[ \t]*,[ \t]*$/, '')
    .split(/[ \t]+/)
    .slice(-4);
  const lastIdx = ws[ws.length - 1] === '' ? ws.length - 2 : ws.length - 1;
  // Obiekt publiczny tylko w bieżącym wierszu: „(sala gimnastyczna)⏎Miejsce szkolenia: Kraków, …”
  // to dopisek do poprzedniego adresu.
  const lws = before
    .slice(before.lastIndexOf('\n') + 1)
    .replace(/[ \t]*,[ \t]*$/, '')
    .split(/[ \t]+/)
    .slice(-4);
  if (lws.some((w) => RE_PUBLIC_FACILITY_WORD.test(w.toLowerCase()))) return true;
  return ws.some((w, i) => {
    const l = w.toLowerCase().replace(/[^\p{L}]/gu, '');
    // sam „dom” tuż przed ulicą to budynek, nie instytucja jak „Dom Kultury przy …”
    if (l === 'dom' && i === lastIdx) return false;
    return (
      (LEGAL_ENTITY_WORDS.has(l) && !ADDR_PLACE_ADJ_OK.has(l)) ||
      ORG_HEAD_WORDS.has(l) ||
      /^(?:urzęd|starostw|szkol(?!eni)|szkoł|parafi|kości|sąd|komend|ośrod)/.test(l)
    );
  });
}
/** Czy przed pozycją (po samych spacjach) zaczyna się komórka: początek wiersza, punkt listy,
 *  etykieta „…:”, separator pola, cudzysłów, nawias albo znacznik? Bez przecinka, bo w CSV
 *  „1, Kowalski, Jan” nazwisko i imię to dwie kolumny. */
export function cellStartsBefore(t: string, offset: number): boolean {
  let i = offset - 1;
  while (i >= 0 && t[i] === ' ') i--;
  if (i < 0) return true;
  const c = t[i];
  if (c === '\n' || c === '\r' || (RE_JSON_ESC_PUA.test(c) && t[i - 1] === '\\')) return true;
  if ((c === '.' || c === ')') && /\d/.test(t[i - 1] ?? '')) return true; // „1. Nowak, Anna”
  if (/[-*•–]/.test(c)) return i === 0 || /\s/.test(t[i - 1]); // punktor
  return /[:;|\t"'„“(<>]/.test(c);
}
/** Czy za pozycją kończy się komórka: koniec wiersza, separator pola (bez przecinka, patrz wyżej),
 *  cudzysłów, nawias, znacznik albo ucieczka z JSON-a? */
export function cellEndsAt(t: string, end: number): boolean {
  if (t[end] === '\t') return true;
  let i = end;
  while (t[i] === ' ') i++;
  if (i >= t.length) return true;
  const c = t[i];
  if (c === '\\' && RE_JSON_ESC_PUA.test(t[i + 1] ?? '')) return true;
  return /[\r\n;|\t"'”)<>(]/.test(c);
}
// Etykieta z dwukropkiem tuż przed wpisem („Wnioskodawca: ”, „Szpital: ”).
export const RE_ROLE_LABEL_BEFORE = /(\p{L}+)[ \t]*:[ \t]*$/u;
/** Czy komórkę otwiera etykieta-placówka („Szpital: Bielański, Marta”)? Przymiotnik po niej to
 *  nazwa placówki, nie nazwisko, więc imię za przecinkiem nie tworzy z nim osoby. */
export function institutionLabelBefore(t: string, offset: number): boolean {
  const label = RE_ROLE_LABEL_BEFORE.exec(t.slice(Math.max(0, offset - 40), offset))?.[1];
  return (
    !!label && (RE_INSTITUTION_WORD.test(label) || LEGAL_ENTITY_WORDS.has(label.toLowerCase()))
  );
}

// Rodzaj organizacji na początku nazwy własnej („Fundacja Rozwoju …”): imię i nazwisko za nim bez
// roli bywa patronem (patrz nameSeqTail).
export const ORG_HEAD_WORDS = new Set<string>(
  (
    'stowarzyszenie fundacja towarzystwo związek klub teatr muzeum szkoła zespół koło centrum ośrodek ' +
    'dom instytut akademia uniwersytet fundusz spółdzielnia parafia chór orkiestra festiwal nagroda ' +
    'konkurs galeria biblioteka liceum gimnazjum przedszkole hufiec komitet drużyna kółko straż'
  ).split(' '),
);

// Czasownik w czasie przeszłym za parą („Jan Nowak przyszedł”): para jest podmiotem, czyli osobą.
export const RE_PAST_VERB_AFTER = /^[ \t]+(?:się[ \t]+)?\p{Ll}{3,}ł[aoy]?(?!\p{L})/u;
// Głowy nazw, po których imię w dopełniaczu to patron, a nie osoba („Pomnik Jerzego Popiełuszki”).
export const PATRON_GEN_HEADS = new Set<string>([
  ...PROPER_NAME_HEADS,
  ...ORG_HEAD_WORDS,
  ...'pomnika pomniku order orderu krzyż krzyża medal medalu imienia im fundacji szkoły akademii uniwersytetu instytutu'.split(
    ' ',
  ),
  // „pod wezwaniem” i nadanie imienia („Parafia pw. ks. Jerzego Popiełuszki”): za nimi stoi patron
  ...'pw imieniem kult kultu kultem'.split(' '),
]);
// „Świętego”, „Błogosławionej” przed imieniem, także bez ogonków. Skrótu „św.” tu nie ma, bo bywa
// świadkiem; rozstrzyga go precededByPatron z kontekstem sakralnym.
export const RE_SAINT_WORD_BEFORE =
  /(?:^|[^\p{L}])(?:[Śś]więt|[Ss]wiet|[Bb]łogosławion|[Bb]logoslawion)\p{L}*[ \t]+$/u;

// Lewa granica inicjału: przed literą nie może stać litera (także polska) ani kropka. Odcina ostatni
// człon kropkowego skrótu („A” z „S.A.”), a ASCII \b nie zadziałałby przed „Ł.”, „Ś.”.
export const INITIAL_START = `(?<![.\\w${PL_UP}${PL_LO}])`;
/**
 * Czy „P.” na pozycji `offset` to skrót „Pan/Pani” z nagłówka listu („Szanowny P. Kowalski”), a nie
 * inicjał imienia? Zapisy bez spacji („Sz.P.”) odcina już INITIAL_START.
 */
export function isHonorificP(t: string, offset: number): boolean {
  if (t[offset] !== 'P') return false;
  return /(?:(?<!\p{L})[Ss][Zz]\.|(?<!\p{L})[SsWw](?:zanown|ielmożn)\p{L}*)[ \t]+$/u.test(
    t.slice(Math.max(0, offset - 40), offset),
  );
}

// Łańcuch kropkowy bez spacji zakończony wielką literą z kropką („J.M.”, „Dr.J.”, „P.H.U.”).
// INITIAL_START odcina jego ostatni człon, więc o kotwicy osoby rozstrzyga dotChainKind.
// Powtórzenia ograniczone, żeby koszt był stały.
export const DOT_CHAIN = `(?<![.\\w${PL_UP}${PL_LO}])((?:[${PL_UP}${PL_LO}]{1,5}\\.){1,4})([${PL_UP}])\\.`;
// Skróty z dwóch liter, które nie są inicjałami osoby („ORLEN S.A.”).
const DOT_CHAIN_NOT_PERSON = new Set<string>(
  'ps pps sa sc sj sk ska bp us oo ok ad po rp ue mp op'.split(' '),
);
// Łańcuchy, po których stoi nazwisko, a sam łańcuch zostaje: formy działalności jednoosobowej
// („P.H.U. Wilk”) oraz „W.P.” i „Ś.P.”.
const DOT_CHAIN_KEEP = new Set<string>(
  (
    'ph phu pphu phup pphup fh fhu fhup fphu fph puh ppuh fuh pu fu pw ppw zph zphu zpuh zuh pph phpu ' +
    'fhpu pthu wp śp'
  ).split(' '),
);
// Tytuł sklejony z inicjałem („Dr.J. Kowalski”): tytuł zostaje.
const DOT_TITLES = new Set<string>(
  'dr mgr prof mec inż adw lek med hab ks red płk gen kpt mjr por sierż sędz r pr st apl'.split(
    ' ',
  ),
);
/**
 * Rodzaj łańcucha `head` + `ini.` przed nazwiskiem: 'absorb' to inicjały osoby (cała maska),
 * 'keepChain' zostawia skrót („P.H.U. [..]”), 'keepTitle' zostawia tytuł („Dr.[..]”), null to nie
 * kotwica osoby.
 */
export function dotChainKind(
  head: string,
  ini: string,
): 'absorb' | 'keepChain' | 'keepTitle' | null {
  const toks = head.slice(0, -1).split('.');
  const letters = (toks.join('') + ini).toLowerCase();
  if (toks.every((x) => x.length === 1 && x !== x.toLowerCase())) {
    if (DOT_CHAIN_KEEP.has(letters)) return 'keepChain';
    // trzy i więcej liter to skrót („P.P.S.”), dwie to inicjały, chyba że znany skrót
    return toks.length === 1 && !DOT_CHAIN_NOT_PERSON.has(letters) ? 'absorb' : null;
  }
  if (toks.length === 1 && /^[Ss]z$/.test(toks[0]) && ini === 'P') return 'keepChain'; // „Sz.P.” = Szanowny Pan
  return toks.every((x) => DOT_TITLES.has(x.toLowerCase())) ? 'keepTitle' : null;
}

// Homografy, które przy imieniu nie są nazwiskiem: dzień i miesiąc w grafiku, urząd („ANNA
// STAROSTA”), narodowość i drugie imię („JAN MAREK”).
export const HOMOGRAPH_PAIR_EXCL = new Set<string>(
  'piątek sobota niedziela środa kwiecień maj marzec styczeń grudzień lipiec sierpień sołtys starosta turek czech niemiec prus cygan góral polak kalina jagoda marek'.split(
    ' ',
  ),
);
// Głowa tytułu utworu literackiego albo religijnego przed autorem (małymi literami po toLowerCase).
export const RE_CAPS_WORK_HEAD =
  /^(?:treny|tren|dziady|ballad[ya]?|romans(?:e|y)?|fraszk[ia]|sonet(?:y)?|pieśni?|pieśń|wiersz(?:e)?|rapsod(?:y)?|hymn(?:y)?|psalm(?:y)?|poemat(?:y)?|poezje|liryki|opowiadani[ae]|nowel[ae]|bajk[ia]|baśni|baśń|dzieła|utwory|kazani[ae]|encyklik[ai]|homili[ae])$/u;
// Dni, miesiące i funkcje („sołtys”) na początku wiersza to częściej grafik niż nazwisko
// („Środa Anna⏎Kowalska” to dyżur Anny Kowalskiej).
export const LIST_HEAD_NOT_SURNAME = new Set<string>(
  (
    'poniedziałek wtorek środa czwartek piątek sobota niedziela styczeń luty marzec kwiecień maj ' +
    'czerwiec lipiec sierpień wrzesień październik listopad grudzień sołtys starosta'
  ).split(' '),
);
// Maska osoby przed wyrazem w tym samym wierszu, po odstępie albo separatorze pola („[..];Jan”).
export const RE_PERSON_MASK_BEFORE = new RegExp(
  `(?:${PERSON_MASK_SRC})(?:[ \\t]+|[ \\t]*[,;|][ \\t]*)$`,
);
// Etykieta osoby albo numer wpisu tuż przed nazwiskiem („Pacjent: ", „1. "), także w środku wiersza
// po końcu zdania. Kotwica dla nazwiska z samej morfologii albo homografu w szyku odwróconym.
const RE_PERSON_SLOT_BEFORE =
  /(?:^|\n|[.;!?](?=[ \t]))[ \t]*(?:\d{1,3}[.)][ \t]*|\p{L}{2,20}(?:[ \t]\p{L}{2,20})?[ \t]*:[ \t]*)$/u;
export const personSlotBefore = (t: string, offset: number): boolean =>
  RE_PERSON_SLOT_BEFORE.test(t.slice(Math.max(0, offset - 45), offset));
// Etykieta listy osób na początku wiersza („Obecni:”, „Uczestnicy postępowania:”, „Strony:”, „Sprawdził:”,
// „Wnioskodawca:”) i dotychczasowe pozycje listy za nią (bez dwukropka i końca wiersza).
const RE_PERSON_LIST_LABEL = new RegExp(
  String.raw`(?:^|\n)[ \t]*(?:(?:[-–•*]|\d{1,3}[.)])[ \t]+)?` +
    String.raw`(?:[Oo]becn|[Nn]ieobecn|[Uu]czestni|[Ss]tron[ay]|[Śś]wiad|[Cc]złon|[Ss]kład|[Ww]nioskodaw|[Ss]prawdził|[Ss]porządził|[Zz]atwierdził|[Oo]pracował|[Pp]odpisa|[Pp]rotokołował|[Pp]rzewodnicząc|[Ww]spółwłaściciel|[Ww]łaściciel|[Ss]padkobierc|[Pp]ozwan|[Pp]owod|[Pp]owód|[Oo]skarżon|[Pp]ełnomocni|[Dd]łużni|[Ww]ierzyciel|[Nn]ajemc|[Kk]andyda)\p{Ll}*` +
    String.raw`(?:[ \t]+\p{Ll}+){0,2}[ \t]*:([^\n:]{0,200})$`,
  'u',
);
// Początek pozycji listy: zaraz za etykietą albo za separatorem pozycji, z tytułem przed osobą („mgr”).
const RE_LIST_ITEM_START =
  /(?:^|[,;]|[ \t](?:i|oraz))[ \t]*(?:(?:dr|mgr|inż|prof|hab|lek|mec|adw)\.?[ \t]+)*$/u;
// Koniec pozycji listy: separator, spójnik, kropka końcowa albo koniec wiersza.
const RE_LIST_ITEM_END = /^[ \t]*(?:[,;]|\r?\n|$|\.(?:[ \t]*(?:\r?\n|$))|(?:i|oraz)[ \t])/u;
/**
 * Czy zakres [start, end) to cała pozycja listy osób za etykietą listy na początku wiersza („Uczestnicy
 * postępowania: Szczepaniuk Jan, Wilk Anna”, „Sprawdził: Z. Wąs”)? Etykieta listy osób to kotwica jak
 * „Nazwisko:”, więc pozycja w szyku „Nazwisko Imię” albo z inicjałem nie potrzebuje słownika nazwisk.
 */
export function personListItemAt(t: string, start: number, end: number): boolean {
  if (!RE_LIST_ITEM_END.test(t.slice(end, end + 8))) return false;
  const from = Math.max(0, start - 240);
  // wycięte okno nie zaczyna wiersza: znak \0 blokuje „^”
  const m = RE_PERSON_LIST_LABEL.exec((from > 0 ? '\0' : '') + t.slice(from, start));
  return !!m && RE_LIST_ITEM_START.test(m[1]);
}
/**
 * Wszystkie pozycje listy za etykietą listy osób, w której stoi pozycja `start` (od dwukropka do końca
 * wiersza, rozdzielone przecinkiem, średnikiem, „i” albo „oraz”). Rozstrzygnięcie, czy pozycja to osoba,
 * idzie po sąsiednich pozycjach tej samej listy: „Grupa A, Grupa B” to oznaczenia, a nie osoby.
 */
export function personListItems(t: string, start: number): string[] {
  const from = Math.max(0, start - 240);
  const m = RE_PERSON_LIST_LABEL.exec((from > 0 ? '\0' : '') + t.slice(from, start));
  if (!m) return [];
  const eol = t.indexOf('\n', start);
  const tail = t.slice(start, Math.min(eol < 0 ? t.length : eol, start + 300));
  return `${m[1]}${tail}`
    .split(/[,;]|[ \t](?:i|oraz)[ \t]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
// Po tych głowach imię w mianowniku to tytuł władcy albo świętego („KRÓL JAN III SOBIESKI"), nie szyk odwrócony.
export const CAPS_REVERSED_HEAD_EXCL = new Set<string>(
  'król królowa książę księżna cesarz papież święty święta'.split(' '),
);
// Rola procesowa albo strona umowy w przypadku zależnym („W OBECNOŚCI DŁUŻNIKA JANA NOWAKA"): za nią
// stoi osoba. ALLCAPS_TITLES zna tylko mianownik tych ról. Bez „brata/syna/siostry", bo „SCHRONISKO
// BRATA ALBERTA CHMIELOWSKIEGO" to patron.
export const CAPS_ROLE_OBLIQUE = new Set(
  (
    'świadka świadkowi powoda powodowi powódki powódce pozwanego pozwanej pozwanemu ' +
    'oskarżonego oskarżonej oskarżonemu obwinionego obwinionej obwinionemu podejrzanego podejrzanej podejrzanemu ' +
    'pokrzywdzonego pokrzywdzonej pokrzywdzonemu poszkodowanego poszkodowanej uczestnika uczestniczki uczestnikowi ' +
    'obrońcy pełnomocnika pełnomocnikowi dłużnika dłużniczki dłużnikowi wierzyciela wierzycielki wierzycielowi ' +
    'skazanego skazanej skazanemu nieletniego nieletniej małoletniego małoletniej spadkodawcy spadkodawczyni ' +
    'spadkobiercy spadkobierczyni biegłego biegłej najemcy najemczyni wynajmującego kupującego sprzedającego ' +
    'darczyńcy obdarowanego obdarowanej zainteresowanego zainteresowanej wnioskodawczyni ' +
    'właściciela właścicielki współwłaściciela współwłaścicielki lokatora lokatorki ' +
    'matki ojca żony męża'
  ).split(' '),
);
// Rzeczownik, nie przymiotnik od niego („SZPITALNEGO" w „KARTA INFORMACYJNA LECZENIA SZPITALNEGO").
export const capsOrgHead = (w: string): boolean =>
  ORG_HEAD_WORDS.has(w) ||
  PATRON_GEN_HEADS.has(w) ||
  (/^(?:szkoł|zespoł|zespół|uniwersyt|akademi|instytut|fundacj|stowarzysz|towarzystw|klub|teatr|muze|stadion|parafi|kości|szpital|liceum|gimnazj|przedszkol|bibliotek|galeri|ośrod|centrum)/.test(
    w,
  ) &&
    !/(?:n|sk|ck|ow)(?:y|a|e|i|ego|iego|ej|iej|ym|ych|emu|ą)$/.test(w));
// Dopełnienie nazwy „Dom …" po „z domu" (instytucja, nie nazwisko panieńskie): „z Domu Dziecka",
// „Z DOMU KULTURY". „dziecka" ma kształt nazwiska (-cka), więc sama morfologia go nie odrzuci.
export const MAIDEN_NOT_SURNAME = new Set<string>(
  (
    'dziecka pomocy kultury opieki seniora bożego maklerskiego towarowego handlowego weselnego ' +
    'pogrzebowego studenckiego samotnej spokojnej starości wczasowego zdrojowego parafialnego ' +
    'rekolekcyjnego aukcyjnego wydawniczego mody książki rodzinnego dziennego ' +
    // rodzina i „Państwa" wielką literą z szacunku („z domu Babci") oraz typowe „Dom Strażaka"
    'babci babki mamy mamusi matki taty ojca rodziców teściów dziadków dziadka cioci wujka siostry ' +
    'brata sąsiadów sąsiada przyjaciół państwa strażaka nauczyciela sportowca turysty harcerza ' +
    'rzemiosła kombatanta działkowca studenta chłopa pielgrzyma samopomocy miłosierdzia rolnika ' +
    'górnika żołnierza ucznia emeryta rencisty kolejarza lekarza pracownika pracy ludu ' +
    // nazwy domów i placówek („z domu Caritas") oraz przyimek z nazwy pensjonatu („z domu Pod Lipami")
    'caritas hospicjum muzyki sztuki literatury techniki technika prasy wsi spotkań sióstr braci ' +
    'pod na nad przy za u w we od do po ze przed obok'
  ).split(' '),
);
