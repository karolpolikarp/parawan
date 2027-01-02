// Osoby zapisane wersalikami, zapisem mieszanym i z homoglifami OCR, a także imiona rodziców
// i nazwisko panieńskie tuż za maską osoby.
import {
  datLocOfANoun,
  declinedASurname,
  homographBase,
  isConfirmedSurname,
  isGeoAdjective,
  looksLikeSurname,
  NON_SURNAME_ADJ,
  normalizeSurnameKey,
  surnameBase,
  surnameShaped,
  wifeFormNominative,
} from '../surnames.js';
import { CAP_WORD, NM_BOUND, PERSON_MASK_SRC, PL_LO, PL_UP } from '../charset.js';
import { MAIDEN_D_SENTINEL, type RedactCtx } from '../context.js';
import {
  COLLIDING_NAME_FORMS,
  givenNameCases,
  isFirstNameGenitive,
  isFirstNameLike,
  isMaleFirstNameGenitive,
  NOUN_LIKE_FIRST_NAMES,
  NOUN_LIKE_SOFT_FORMS,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import { POLISH_CITIES } from '../dict/places.js';
import {
  egoNameGenitive,
  precededByEponym,
  precededByPatron,
  RE_INSTITUTION_WORD,
} from '../guards/eponyms.js';
import {
  CAPS_REVERSED_HEAD_EXCL,
  CAPS_ROLE_OBLIQUE,
  capsOrgHead,
  HOMOGRAPH_PAIR_EXCL,
  institutionBeforeAddr,
  MAIDEN_NOT_SURNAME,
  PATRON_GEN_HEADS,
  personSlotBefore,
  RE_CAPS_WORK_HEAD,
  RE_PUBLIC_FACILITY_WORD,
} from '../guards/person-context.js';
import {
  isOfficeAdjOblique,
  LEGAL_ENTITY_WORDS,
  ROLE_WORDS,
  TITLE_WORDS,
} from '../guards/roles.js';
import { OCR_MIX_WORD, RE_DECLINED_NOM_SURNAME, RE_SURNAME_OBLIQUE } from '../person-patterns.js';

// Tytuły i role, po których wersalikami stoi osoba. TITLE_WORDS ma tylko mianownik i wołacz „Pan",
// stąd dopisane formy zależne i skróty sędziowskie.
const ALLCAPS_TITLES = new Set<string>([
  ...TITLE_WORDS,
  ...ROLE_WORDS,
  'panem',
  'panów',
  'panom',
  'panami',
  'paniom',
  'sso',
  'ssr',
  'ssa',
  'mec',
  'adw',
]);

// Tytuł albo rola i osoba, wszystko wersalikami („PANEM MARKIEM WIŚNIEWSKIM"). Wymagany rozpoznany
// tytuł i nazwisko potwierdzone słownikiem lub morfologią, więc nagłówki instytucji („SĄD OKRĘGOWY…")
// zostają. Uruchamiane przed passPersonOcrPair, żeby ten nie sparował „tytuł + imię" i nie osierocił nazwiska.
const CAPS_WORD = `[${PL_UP}]{2,}`;
const CAPS_NAME_WORD = `[${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?`;
const capsTitleName = (tail: string): RegExp =>
  new RegExp(
    `(?<![${PL_UP}${PL_LO}0-9.\\-])(${CAPS_WORD})([ \\t]+)(${CAPS_NAME_WORD}${tail})(?![${PL_UP}${PL_LO}0-9\\-])`,
    'g',
  );
const RE_CAPS_TITLE_NAME = capsTitleName(`(?:[ \\t]+${CAPS_NAME_WORD})?`);
// Inicjał drugiego imienia („PANI ANNA M. NOWAK") ma osobny wzorzec i idzie pierwszy. Gdy za inicjałem
// stoi inny wyraz („PAN NOWAK J. ZOSTAŁ WEZWANY"), samo nazwisko po tytule znajduje RE_CAPS_TITLE_NAME.
const RE_CAPS_TITLE_INITIAL_NAME = capsTitleName(` [${PL_UP}]\\. ${CAPS_NAME_WORD}`);
export function passPersonOcrTitle(ctx: RedactCtx): void {
  maskCapsTitleName(ctx, RE_CAPS_TITLE_INITIAL_NAME);
  maskCapsTitleName(ctx, RE_CAPS_TITLE_NAME);
}
function maskCapsTitleName(ctx: RedactCtx, pattern: RegExp): void {
  if (!ctx.on('IMIE')) return;
  const confirmedSurname = (l: string): boolean =>
    surnameShaped(l) || (l.includes('-') && l.split('-').some(surnameShaped));
  ctx.text = ctx.text.replace(
    pattern,
    (m, title: string, sep: string, name: string, offset: number) => {
      if (!ALLCAPS_TITLES.has(title.toLowerCase())) return m;
      if (precededByEponym(ctx.text, offset)) return m;
      // „PANI ANNA M. NOWAK”: inicjał drugiego imienia należy do osoby
      let nameWords = name.split(/ \p{Lu}\. |[ \t]+/u);
      const initial = / \p{Lu}\. /u.test(name);
      // „Z PANEM MINISTREM KOWALSKIM”, „PANU DYREKTOROWI KOWALSKIEMU”: rola za tytułem grzecznościowym
      // zostaje w tekście, osobą jest dalszy wyraz. Przymiotnik urzędu w odmianie („PANEM WOJEWODĄ
      // MAZOWIECKIM”) to nie nazwisko.
      let keep = '';
      const tl = title.toLowerCase();
      if (
        (TITLE_WORDS.has(tl) || tl === 'panem') &&
        nameWords.length === 2 &&
        ROLE_WORDS.has(nameWords[0].toLowerCase())
      ) {
        if (isOfficeAdjOblique(nameWords[1], nameWords[0])) return m;
        keep = name.slice(0, name.length - nameWords[1].length);
        nameWords = [nameWords[1]];
      }
      // chroni „PREZES ZARZĄDU SPÓŁKI"
      if (
        nameWords.some((w) => {
          const l = w.toLowerCase();
          return LEGAL_ENTITY_WORDS.has(l) || ROLE_WORDS.has(l) || TITLE_WORDS.has(l);
        })
      )
        return m;
      const last = nameWords[nameWords.length - 1];
      const ll = last.toLowerCase();
      if (NON_SURNAME_ADJ.has(ll)) return m; // „WOJEWODA MAZOWIECKI"
      // Homograf po roli i imieniu w mianowniku („DŁUŻNIK JERZY PIĄTEK") też jest nazwiskiem,
      // tak jak ta sama osoba w dopełniaczu.
      const homographAfterGiven =
        nameWords.length === 2 &&
        POLISH_FIRST_NAMES.has(nameWords[0].toLowerCase()) &&
        !isFirstNameLike(ll) &&
        !!homographBase(ll);
      if (!confirmedSurname(ll) && !homographAfterGiven) return m;
      if (
        initial &&
        (!isFirstNameLike(nameWords[0].toLowerCase()) ||
          !capsSurnameAfterInitial(ctx.text, offset + m.length, nameWords[0].toLowerCase(), ll))
      )
        return m;
      ctx.bump('IMIE');
      return `${title}${sep}${keep}${ctx.personMask(last)}`;
    },
  );
}
// Dalszy wyraz wersalikami (co najmniej trzy litery) w tym samym wierszu.
const RE_CAPS_WORD_AFTER = /^[ \t]+\p{Lu}{3,}(?!\p{L})/u;
/**
 * Czy wyraz wersalikami za „IMIĘ X. " może być nazwiskiem tej osoby. Kropka po inicjale nazwiska kończy
 * też zdanie albo człon nagłówka („UCZEŃ JAN K. ZAJĘCIA ODWOŁANE", „JAN K. INWALIDZKI WÓZEK"), czego
 * w parze bez inicjału nie ma. Dlatego po imieniu w mianowniku tylko mianownik nazwiska („-ska/-cka"
 * spoza słowników przy imieniu żeńskim), a wyraz spoza słowników z końcówką przymiotnika („-ski", „-cka")
 * tylko bez dalszego wyrazu wersalikami. `end` to koniec nazwiska.
 */
function capsSurnameAfterInitial(t: string, end: number, given: string, sur: string): boolean {
  const parts = sur.split('-');
  const nominative = (p: string): boolean =>
    nominativeSurnameForm(p) || (given.endsWith('a') && /(?:sk|ck|dzk)a$/.test(p));
  if (!capsObliqueFirst(given) && !parts.every(nominative)) return false;
  const adjectiveOnly = parts.some(
    (p) => /(?:sk|ck|dzk)\p{L}{1,4}$/u.test(p) && !surnameBase(p) && !homographBase(p),
  );
  return !adjectiveOnly || !RE_CAPS_WORD_AFTER.test(t.slice(end, end + 40));
}
/** Imię ze słownika i homograf, który sam nie jest imieniem („MAREK DUDA"): forma bazowa homografu albo null. */
function homographPairBase(n1: string, n2: string): string | null {
  if (
    !isFirstNameLike(n1) ||
    NOUN_LIKE_FIRST_NAMES.has(n1) ||
    nounLikeNameForm(n1) ||
    isFirstNameLike(n2)
  )
    return null;
  const hb = homographBase(n2);
  return hb && !HOMOGRAPH_PAIR_EXCL.has(hb) ? hb : null;
}
// Wyraz uliczny albo „ADRES:" przed parą wersalikami („ULICA KOŚCIUSZKI TADEUSZA") to patron, nie osoba.
// STREET_ANCHOR_SRC zna tylko Titlecase. Dopuszczony jeden wyraz pośrodku („UL. GEN. JÓZEFA BEMA").
const RE_CAPS_STREET_BEFORE =
  /(?:^|[^\p{L}])(?:ul|al|os|pl|im|gen|ks|św|ulica|ulicy|ulicę|ulicą|aleja|alei|aleje|aleję|osiedle|osiedla|osiedlu|plac|placu|placem|rondo|ronda|rondzie|most|mostu|moście|skwer|skweru|imienia|adres|patron|patrona)[.:]?[ \t]+(?:\p{Lu}{2,}\.?[ \t]+)?$/iu;
const capsStreetBefore = (t: string, offset: number): boolean =>
  RE_CAPS_STREET_BEFORE.test(t.slice(Math.max(0, offset - 32), offset));
// Wyraz wersalikami tuż przed parą w dopełniaczu („UNIWERSYTET ADAMA MICKIEWICZA") zwykle jest głową
// nazwy z patronem. Tytuł albo rola przed parą i etykieta z dwukropkiem to dalej osoba.
const RE_CAPS_WORD_BEFORE = /(?:^|[^\p{L}])(\p{Lu}{2,})[ \t]+$/u;
// Przyimek albo rzeczownik w dopełniaczu przed parą to nie nazwa z patronem („ALIMENTY DLA ZUZANNY
// WOLSKIEJ", „KARTA PACJENTA ANNY KOWALSKIEJ"). Celowo bez wyrazów instytucji: „ZESPÓŁ SZKÓŁ JANA
// KOWALSKIEGO" dalej chroni.
const CAPS_HEAD_NOT_NAME = new Set([
  ...(
    'dla od do przez za przy ze na we po wobec przeciwko oraz ' +
    'pacjenta pacjentki pracy choroby przesłuchania pracownika pracownicy ucznia uczennicy klienta klientki ' +
    'ubezpieczonego ubezpieczonej zmarłego zmarłej osoby dziecka wnioskodawcy ' +
    // czynność z udziałem osoby („PRZY UDZIALE JANA NOWAKA")
    'udziale udziałem współudziale pomocy asyście obecności ' +
    // grafik i ogłoszenie („DZIŚ DYŻUR ANNY KOWALSKIEJ"): rzecz albo czynność konkretnej osoby
    'urlop urlopu urlopie dyżur dyżuru dyżurze zastępstwo zastępstwa zastępstwie gabinet gabinetu gabinecie ' +
    'kiosk kiosku stoisko stoiska warsztat warsztatu wizyta wizyty wizycie zwolnienie zwolnienia nieobecność nieobecności'
  ).split(' '),
  ...CAPS_ROLE_OBLIQUE,
]);
/** Czy tuż przed parą wersalikami stoi rola w przypadku zależnym (patrz CAPS_ROLE_OBLIQUE)? */
const capsRoleObliqueBefore = (t: string, offset: number): boolean => {
  const w = RE_CAPS_WORD_BEFORE.exec(t.slice(Math.max(0, offset - 30), offset))?.[1];
  return !!w && CAPS_ROLE_OBLIQUE.has(w.toLowerCase());
};
// Rzeczownik dokumentu przed parą („AKTA OSOBOWE ANNY KOWALSKIEJ", „LISTA PŁAC JANA NOWAKA") wskazuje
// akta osoby, nie nazwę z patronem jak „SZKOŁA PODSTAWOWA JANA KOCHANOWSKIEGO".
const CAPS_DOC_NOUNS = new Set(
  (
    'akta akt dane teczka dokumentacja wniosek karta ocena zaświadczenie opinia historia skierowanie świadectwo orzeczenie umowa informacja ankieta książeczka kartoteka ' +
    'archiwum stypendium testament pełnomocnictwo protokół notatka oświadczenie zeznanie polisa legitymacja życiorys ' +
    'wypowiedzenie lista list podanie skarga deklaracja zgłoszenie wezwanie zawiadomienie kwestionariusz rozliczenie aneks'
  ).split(' '),
);
// Przymiotnik prywatności („FUNDACJA RODZINNA JANA NOWAKA") wskazuje rzecz konkretnej osoby, nie patrona.
const RE_CAPS_PRIVATE_ADJ =
  /^(?:RODZINN|PRYWATN|OSOBIST|SPECJALN|INDYWIDUALN|PRACOWNICZ|NOTARIALN|SPADKOW)\p{Lu}*$/u;
// Do czterech wyrazów wersalikami tuż przed parą (ta sama linia).
const RE_CAPS_RUN_BEFORE = /(?:^|[^\p{L}])((?:\p{Lu}{2,}[ \t]+){1,4})$/u;
/**
 * Czy ciąg wersalików przed parą to dokument albo rzecz konkretnej osoby? Dokument może stać przed
 * dłuższym ciągiem („UMOWA NAJMU …"), chyba że między nim a parą stoi głowa instytucji
 * („HISTORIA SZKOŁY JANA KOCHANOWSKIEGO" to dalej szkoła z patronem).
 */
function capsDocRunBefore(before: string): boolean {
  const run = RE_CAPS_RUN_BEFORE.exec(before.slice(-60))?.[1];
  if (!run) return false;
  const ws = run.trim().split(/[ \t]+/);
  for (let i = ws.length - 1; i >= 0; i--) {
    const l = ws[i].toLowerCase();
    if (i > 0 && RE_CAPS_PRIVATE_ADJ.test(ws[i])) return true;
    if (CAPS_DOC_NOUNS.has(l)) return true;
    if (capsOrgHead(l)) return false;
  }
  return false;
}
// Droga albo odcinek w nagłówku („REMONT DROGI OD ADAMA MICKIEWICZA DO TADEUSZA KOŚCIUSZKI").
const RE_CAPS_ROUTE_HEAD =
  /(?<!\p{L})(?:DROG|TRAS|ODCIN|ŚCIEŻK|CHODNIK|JEZDNI|ULIC|KANALIZACJ|WODOCIĄG|OBJAZD|LINI)\p{Lu}*(?!\p{L})/u;
// Głowa nazwy obiektu, wydarzenia albo dzieła z patronem (po toLowerCase).
const RE_CAPS_PATRON_OBJECT_HEAD =
  /^(?:aul[aiię]|list|listy|listu|puchar\p{L}*|memoriał\p{L}*|turniej\p{L}*|nagrod\p{L}*|stypendi\p{L}*|wystaw\p{L}*|biografi\p{L}*|twórczoś\p{L}*|wykład\p{L}*|pomnik\p{L}*|popiers\p{L}*|tablic\p{L}*|rond\p{L}*|skwer\p{L}*|park\p{L}*|kopiec|kopca)$/u;
// Dzień tygodnia albo „DZIŚ/JUTRO" w wierszu ogłoszenia.
const RE_CAPS_SCHEDULE_DAY =
  /(?<!\p{L})(?:PONIEDZIAŁ\p{Lu}*|WTOR\p{Lu}*|ŚROD\p{Lu}*|CZWART\p{Lu}*|PIĄT\p{Lu}*|SOBOT\p{Lu}*|NIEDZIEL\p{Lu}*|DZIŚ|DZISIAJ|JUTRO)(?!\p{L})/u;
// Liczba za parą bez warunku na wyraz za nią („SALA JANA NOWAKA 12 KRAKÓW"). Rok („TRENY JANA
// KOCHANOWSKIEGO 1580"), wynik i procent numerem domu nie są.
const RE_CAPS_NUMBER_AFTER =
  /^[ \t]+(?!(?:1\d|20)\d{2}(?!\d))\d{1,4}[A-Za-z]?(?![\p{L}\d])(?![ \t]*[:%]|\/(?:19|20)\d\d(?!\d))/u;
// Numer domu: dodatkowo bez wyrazu wersalikami za liczbą, bo liczebnik przed rzeczownikiem
// („FRASZKI … 3 KSIĘGI") to nie adres.
const RE_CAPS_HOUSE_NO_AFTER = new RegExp(
  RE_CAPS_NUMBER_AFTER.source + String.raw`(?![ \t]+(?!(?:W|WE|I|M|LOK|NR)(?!\p{L}))\p{Lu}{2,})`,
  'u',
);
// Czasownik bezosobowy przed parą („PRZYZNANO JANOWI SIKORZE ZASIŁEK", „WEZWANO JANA STACHURĘ"): zdanie
// o osobie, nie nazwa z patronem. Od 6 liter, bo krótsze bywają rzeczownikami („SIANO", „ŻYTO").
const RE_IMPERSONAL_VERB = /^\p{L}{3,}(?:ano|ono|ęto|yto|uto|arto)$/u;
/**
 * Czy wyraz wersalikami tuż przed parą w dopełniaczu to głowa nazwy z patronem? Przyimek i rola
 * w dopełniaczu wskazują osobę (patrz CAPS_HEAD_NOT_NAME), z wyjątkiem ulicy z patronem bez „UL.":
 * „PRZY" z dopełniaczem albo odcinek drogi „OD … DO …". `end` to koniec pary, `n1` jej pierwszy
 * wyraz małymi literami.
 * Numer domu za parą rozstrzyga patronStreetWithNumber, więc para, z której adres nie powstał,
 * zostaje osobą. Wyjątek: prawdziwa głowa nazwy instytucji albo obiektu („SZKOŁA …").
 */
function capsNameHeadBefore(t: string, offset: number, end: number, n1: string): boolean {
  const before = t.slice(Math.max(0, offset - 60), offset);
  const w = RE_CAPS_WORD_BEFORE.exec(before.slice(-30))?.[1];
  if (!w) return false;
  const wl = w.toLowerCase();
  if (ALLCAPS_TITLES.has(wl)) return false;
  if (RE_IMPERSONAL_VERB.test(wl) && !historicGenPairAt(t, offset)) return false;
  // Dokument przed postacią historyczną („LIST ADAMA MICKIEWICZA DO …") to dzieło albo odsyłacz,
  // nie dokument strony pisma.
  if (capsDocRunBefore(before) && !(/^list(?:y|u|ów)?$/.test(wl) && historicGenPairAt(t, offset)))
    return false;
  const after = t.slice(end, end + 40);
  // obiekt publiczny przy ulicy z patronem („SALA GIMNASTYCZNA PRZY ADAMA MICKIEWICZA 5"): adres obiektu
  if (
    wl === 'przy' &&
    institutionBeforeAddr(
      before.slice(before.lastIndexOf('\n') + 1).replace(/[ \t]*PRZY[ \t]*$/u, ''),
    )
  )
    return true;
  // numer utworu albo części („TRENY JANA KOCHANOWSKIEGO 19"), nie numer domu
  if (RE_CAPS_WORK_HEAD.test(wl)) return true;
  // Obiekt z patronem chroni parę, chyba że postać nie jest historyczna, a numer stoi w ogłoszeniu
  // z dniem tygodnia albo przed miejscowością („W SOBOTĘ SALA JANA NOWAKA 12 KRAKÓW"): wtedy to osoba.
  if (
    (RE_CAPS_PATRON_OBJECT_HEAD.test(wl) || RE_PUBLIC_FACILITY_WORD.test(wl)) &&
    RE_CAPS_NUMBER_AFTER.test(after) &&
    !historicGenPairAt(t, offset)
  ) {
    const line = before.slice(before.lastIndexOf('\n') + 1);
    const city = /^[ \t]+\d{1,4}[A-Za-z]?[ \t]*,?[ \t]+(\p{Lu}{2,})(?!\p{L})/u.exec(after)?.[1];
    if (RE_CAPS_SCHEDULE_DAY.test(line) || (!!city && POLISH_CITIES.has(city.toLowerCase())))
      return false;
  }
  if (
    RE_CAPS_PATRON_OBJECT_HEAD.test(wl) ||
    RE_PUBLIC_FACILITY_WORD.test(wl) ||
    PATRON_GEN_HEADS.has(wl)
  )
    return true;
  // „PRZY JANA K. NOWAKA 5": przebieg adresu nie zna ulicy z inicjałem, więc brak maski adresu nie
  // znaczy, że to osoba
  if (
    wl === 'przy' &&
    isFirstNameGenitive(n1) &&
    /^\p{Lu}+ \p{Lu}\. /u.test(t.slice(offset, end)) &&
    RE_CAPS_HOUSE_NO_AFTER.test(after)
  )
    return true;
  // po przyimku albo roli każda liczba zdejmuje ochronę („DZIAŁAJĄC PRZY ADAMA NOWAKA 5 RAZY")
  if (
    (CAPS_HEAD_NOT_NAME.has(wl) ? /^[ \t]+\d/ : RE_CAPS_HOUSE_NO_AFTER).test(after) &&
    !capsOrgHead(wl)
  )
    return false;
  if (!CAPS_HEAD_NOT_NAME.has(wl)) return true;
  if (!isFirstNameGenitive(n1) || !/^(?:przy|od|do)$/.test(wl)) return false;
  // „PRZY ADAMA MICKIEWICZA" bez numeru to ulica
  if (wl === 'przy') return true;
  const line = before.slice(before.lastIndexOf('\n') + 1);
  if (!RE_CAPS_ROUTE_HEAD.test(line)) return false;
  if (wl === 'od') {
    const to = /^[ \t]+DO[ \t]+(\p{Lu}{2,})(?:[ \t]+| \p{Lu}\. )\p{Lu}{2,}/u.exec(after);
    return !!to && isFirstNameGenitive(to[1].toLowerCase());
  }
  return /(?<!\p{L})OD[ \t]+\p{Lu}{2,}(?:(?:[ \t]+| \p{Lu}\. )\p{Lu}{2,}){1,3}[ \t]+DO[ \t]+$/u.test(
    line,
  );
}
// Postacie historyczne w szyku „NAZWISKO IMIĘ" (spisy, hasła, nazwy), nie strona pisma.
const HISTORIC_SURNAMES = new Set<string>(
  (
    'jagiełło matejko sobieski kopernik chopin skłodowska piłsudski mickiewicz słowacki kościuszko moniuszko sienkiewicz konopnicka wyspiański paderewski kochanowski norwid żeromski reymont ' +
    'szymanowski wieniawski lutosławski fredro krasicki orzeszkowa'
  ).split(' '),
);
/**
 * Dopełniacz nazwiska postaci historycznej (małymi literami): przymiotnikowe „-ski/-cki" → „-skiego",
 * żeńskie przymiotnikowe „-ska/-cka/-dzka" → „-skiej", „-owa" → „-owej"; rzeczownikowe „-a" → „-y"
 * („WAŁĘSY", „ZAGŁOBY"), po k/g → „-i"; „-ko/-go" → „-ki/-gi" („MATEJKI"), inne „-o" → „-y"
 * („JAGIEŁŁY", „FREDRY"), spółgłoska → „-a" („MICKIEWICZA"). Eksport tylko dla testów.
 */
export function historicSurnameGenitive(s: string): string {
  if (/ki$/.test(s)) return `${s}ego`;
  if (/(?:sk|ck|dzk)a$/.test(s)) return `${s.slice(0, -1)}iej`;
  if (/owa$/.test(s)) return `${s.slice(0, -1)}ej`;
  if (/[kg]a$/.test(s)) return `${s.slice(0, -1)}i`;
  if (/a$/.test(s)) return `${s.slice(0, -1)}y`;
  if (/[kg]o$/.test(s)) return `${s.slice(0, -1)}i`;
  if (/o$/.test(s)) return `${s.slice(0, -1)}y`;
  return `${s}a`;
}
export const HISTORIC_SURNAMES_GEN = new Set<string>(
  [...HISTORIC_SURNAMES].map(historicSurnameGenitive),
);
/** Czy od `offset` stoi para „IMIĘ NAZWISKO" (też z inicjałem między nimi) w dopełniaczu postaci historycznej? */
function historicGenPairAt(t: string, offset: number): boolean {
  const p = /^(\p{L}+)(?: \p{Lu}\. |[ \t]+)(\p{L}+)/u.exec(t.slice(offset, offset + 50));
  return (
    !!p && isFirstNameGenitive(p[1].toLowerCase()) && HISTORIC_SURNAMES_GEN.has(p[2].toLowerCase())
  );
}
/** Przypadek zależny imienia wersalikami (nie mianownik ze słownika). */
const capsObliqueFirst = (n: string): boolean =>
  !POLISH_FIRST_NAMES.has(n) || isFirstNameGenitive(n);
// Imię w formie wyrazu pospolitego od imion-rzeczowników („POLE KOT": pole, nie wołacz Poli).
const nounLikeNameForm = (n: string): boolean =>
  NOUN_LIKE_SOFT_FORMS.has(n) ||
  [...NOUN_LIKE_FIRST_NAMES].some(
    (x) => n !== x && n.startsWith(x.slice(0, -1)) && n.length <= x.length + 1,
  );
/**
 * Szyk odwrócony wersalikami („NOWAK PIOTR, WÓJCIK MARIA"). Imię w mianowniku ze słownika; nazwisko
 * ze słownika od razu, a z samej morfologii albo homograf tylko na miejscu osoby (etykieta, numer
 * wpisu). Patron ulicy w dopełniaczu („MICKIEWICZA ADAMA"), przymiotnik odmiejscowy, homograf
 * kalendarzowy i liczba rzymska za imieniem odpadają.
 */
function capsReversedPair(t: string, offset: number, n1: string, n2: string, end: number): boolean {
  if (!POLISH_FIRST_NAMES.has(n2) || isMaleFirstNameGenitive(n2) || NOUN_LIKE_FIRST_NAMES.has(n2))
    return false;
  if (
    isFirstNameLike(n1) ||
    CAPS_REVERSED_HEAD_EXCL.has(n1) ||
    HOMOGRAPH_PAIR_EXCL.has(n1) ||
    HISTORIC_SURNAMES.has(n1)
  )
    return false;
  const parts = n1.split('-');
  if (
    parts.some((p) => LEGAL_ENTITY_WORDS.has(p) || isGeoAdjective(p) || RE_SURNAME_OBLIQUE.test(p))
  )
    return false;
  if (/^[ \t]+[IVX]{1,4}(?![\p{L}\p{N}])/u.test(t.slice(end, end + 8))) return false;
  if (capsStreetBefore(t, offset)) return false;
  if (parts.every((p) => !!surnameBase(p))) return true;
  return parts.every((p) => surnameShaped(p) || !!homographBase(p)) && personSlotBefore(t, offset);
}

/** Nazwisko wersalikami potwierdzone słownikiem albo morfologią (każdy człon dwuczłonowego). */
function capsSurnameConfirmed(l: string): boolean {
  const parts = l.split('-');
  if (parts.some((p) => LEGAL_ENTITY_WORDS.has(p) || isGeoAdjective(p))) return false;
  return parts.every(surnameShaped);
}
// Imię w Titlecase obok nazwiska wersalikami („Anna KOWALSKA", „KOWALSKA Anna"): zapis kart pacjenta
// i pism z systemów dziedzinowych.
const RE_MIXED_FIRST_CAPS = new RegExp(
  `(?<![${NM_BOUND}-])([${PL_UP}][${PL_LO}]+)([ \\t]+)([${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
// Jak RE_MIXED_FIRST_CAPS, ale z inicjałem drugiego imienia między imieniem a nazwiskiem („Przyznano
// Annie M. SIKORZE", „Wezwano Marka K. SIKORĘ"), tylko dla imienia w przypadku zależnym
// (maskMixedObliquePairs). Inicjał z pojedynczymi spacjami, jak RE_GIVEN_INITIAL_SURNAME w
// person-triggers.ts: tabulator albo koniec wiersza to granica komórki.
const RE_MIXED_OBLIQUE_CAPS = new RegExp(
  `(?<![${NM_BOUND}-])([${PL_UP}][${PL_LO}]+)([ \\t]+| [${PL_UP}]\\. )([${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
const RE_MIXED_CAPS_FIRST = new RegExp(
  `(?<![${PL_UP}${PL_LO}0-9.-])([${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)([ \\t]+)([${PL_UP}][${PL_LO}]+)(?![${NM_BOUND}-])`,
  'g',
);
// Tytuł grzecznościowy w Titlecase przed nazwiskiem wersalikami („Panu KOWALSKIEMU"). Osobny przebieg,
// bo jako alternatywa w tytułach wersalikami „Pani SĘDZIA NOWAK" traciłoby rolę.
const RE_MIXED_TITLE_CAPS = new RegExp(
  `(?<![${NM_BOUND}])(Pan|Pani|Pana|Panu|Panem|Panią|Panie)([ \\t]+)((?:[${PL_UP}]{2,}[ \\t]+)?[${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
// Końcówki nazwiska (małymi literami) zgodne z przypadkiem imienia: celownik „-OWI/-EMU", dopełniacz
// „-A/-EGO/-EJ", biernik i narzędnik żeński „-Ą", narzędnik „-EM/-IEM", liczba mnoga rodziny
// („Piotrowi i Annie NOWAKOM").
const CAPS_SURNAME_CASE_END: Record<string, RegExp> = {
  dop: /(?:a|ego|ej|y|i|ów)$/,
  bier: /(?:a|ego|ą|ę|ów)$/,
  cel: /(?:owi|emu|u|ie|ej|om)$/,
  narz: /(?:em|iem|im|ym|ą|ami)$/,
  msc: /(?:u|ie|im|ym|ej|ach)$/,
};
/** Czy forma imienia (małymi literami) jest żeńska: biernik „-ę", narzędnik „-ą", dopełniacz „Anny"
 *  albo celownik i miejscownik „-ie/-i" (męski miejscownik „Janie" też, co dalej wskazuje osobę). */
const feminineGivenForm = (l: string): boolean =>
  /[ęą]$/.test(l) ||
  (isFirstNameGenitive(l) && !isMaleFirstNameGenitive(l)) ||
  (/(?:e|i)$/.test(l) && !/(?:owi|emu)$/.test(l));
/** Przypadki zależne formy imienia (bez mianownika); pusty zbiór, gdy to nie forma imienia. */
function obliqueGivenCases(l: string): Set<string> {
  if (
    COLLIDING_NAME_FORMS.has(l) ||
    nounLikeNameForm(l) ||
    LEGAL_ENTITY_WORDS.has(l) ||
    ROLE_WORDS.has(l) ||
    TITLE_WORDS.has(l)
  )
    return new Set();
  const cases = givenNameCases(l);
  cases.delete('mian');
  return cases;
}
// Formy zależne imion-rzeczowników („Róży", „Kalinie", „Mai", „Wiktorię") z przypadkami. Tylko formy
// z odmiany imienia: „Pole" i „Róże" to wyrazy pospolite, nie celownik Poli i Róży.
const NOUN_LIKE_OBLIQUE = ((): Map<string, string[]> => {
  const out = new Map<string, string[]>();
  for (const n of NOUN_LIKE_FIRST_NAMES) {
    const s = n.slice(0, -1);
    out.set(`${s}ę`, ['bier']);
    out.set(`${s}ą`, ['narz']);
    // temat miękki albo stwardniały: dopełniacz, celownik i miejscownik w jednej formie
    const soft = /[aeiouy]j$/.test(s)
      ? `${s.slice(0, -1)}i`
      : /[il]$/.test(s)
        ? `${s}i`
        : /(?:c|cz|sz|rz|ż|dz)$/.test(s)
          ? `${s}y`
          : null;
    if (soft) {
      out.set(soft, ['dop', 'cel', 'msc']);
      continue;
    }
    out.set(`${s}${/[kg]$/.test(s) ? 'i' : 'y'}`, ['dop']);
    const datLoc = datLocOfANoun(n);
    if (datLoc) out.set(datLoc, ['cel', 'msc']);
  }
  return out;
})();
/**
 * Dopełniacz żeńskiego odpowiednika imienia męskiego ze słownika („Wiesławy", „Bronisławy",
 * „Jarosławy", „Bogdany", „Henryki"). Mianownika tych imion słownik nie ma, bo równa się dopełniaczowi
 * imienia męskiego („Wiesława Nowaka"); forma na „-y/-i" męska nie jest.
 */
const feminineGenitiveOfMaleName = (l: string): boolean => {
  const male = l.slice(0, -1);
  if (!/[^aeiouyąęó]$/.test(male) || !POLISH_FIRST_NAMES.has(male)) return false;
  return l.endsWith(/[kgl]$/.test(male) ? 'i' : 'y');
};
/** Forma imienia w przypadku zależnym przed nazwiskiem wersalikami. */
interface ObliqueGiven {
  cases: Set<string>;
  /** forma żeńska: nazwisko może zostać nieodmienione („Annie NOWAK") */
  feminine: boolean;
  /** forma równa wyrazowi pospolitemu („Marka", „Ani", „Róży"): osoba tylko przy nazwisku ze słownika */
  common: boolean;
}
/**
 * Forma imienia w przypadku zależnym albo null. Poza formami z obliqueGivenCases także: forma imienia
 * równa wyrazowi pospolitemu (COLLIDING_NAME_FORMS, odmiana NOUN_LIKE_FIRST_NAMES), z ostrzejszym
 * warunkiem na nazwisko w mixedObliquePair, i dopełniacz żeńskiego odpowiednika imienia męskiego.
 * Dla pary „imię + NAZWISKO" i członów wyliczenia przed nią (enumGivenCases); drugie imię tuż przed
 * parą („Janowi Piotrowi NOWAKOWI") dalej tylko z obliqueGivenCases.
 */
function obliqueGiven(l: string): ObliqueGiven | null {
  const cases = obliqueGivenCases(l);
  if (cases.size) return { cases, feminine: feminineGivenForm(l), common: false };
  if (LEGAL_ENTITY_WORDS.has(l) || ROLE_WORDS.has(l) || TITLE_WORDS.has(l)) return null;
  const noun = NOUN_LIKE_OBLIQUE.get(l);
  if (noun) return { cases: new Set(noun), feminine: true, common: true };
  if (COLLIDING_NAME_FORMS.has(l)) {
    const colliding = givenNameCases(l);
    colliding.delete('mian');
    return colliding.size
      ? { cases: colliding, feminine: feminineGivenForm(l), common: true }
      : null;
  }
  if (feminineGenitiveOfMaleName(l))
    return { cases: new Set(['dop']), feminine: true, common: false };
  return null;
}
/** Człon nazwiska wersalikami (małymi literami) za imieniem w przypadku zależnym. */
interface CapsSurnamePart {
  /** nazwisko ze słownika nazwisk albo z samej morfologii */
  shaped: boolean;
  /** ze słownika nazwisk */
  dict: boolean;
  /** forma bazowa homografu albo null */
  homograph: string | null;
  /** forma bazowa do klucza osoby, gdy zapis nie prowadzi do niej sam („sikorze" → „sikora") */
  key: string | null;
  /** przypadki formy, gdy wynikają z odmiany (nazwisko na „-a"); inaczej rozstrzyga końcówka */
  cases: readonly string[] | null;
  /** forma odmieniona, która musi się zgadzać z przypadkiem imienia */
  strict: boolean;
}
/**
 * Rozpoznanie członu nazwiska: słownik i morfologia (surnameBase, looksLikeSurname), homograf
 * (homographBase), a gdy żadne nie zna formy: odmiana nazwiska na „-a" z obocznością („STACHURZE",
 * „SIKORZE", „SROKI") i forma żony na „-owa" przy żeńskiej formie imienia („NOWAKOWEJ").
 */
function capsSurnamePart(p: string, feminine: boolean): CapsSurnamePart {
  const dict = !!surnameBase(p);
  const shaped = dict || looksLikeSurname(p);
  const homograph = homographBase(p);
  if (shaped || homograph)
    return { shaped, dict, homograph, key: null, cases: null, strict: false };
  const a = declinedASurname(p);
  if (a)
    return {
      shaped: a.dict,
      dict: a.dict,
      homograph: a.dict ? null : a.base,
      key: a.base,
      cases: a.cases,
      strict: true,
    };
  const wife = feminine ? wifeFormNominative(p) : null;
  if (wife)
    return {
      shaped: true,
      dict: true,
      homograph: null,
      key: wife,
      cases: null,
      strict: wife !== p,
    };
  return { shaped: false, dict: false, homograph: null, key: null, cases: null, strict: false };
}
// Wyraz małymi literami tuż przed parą: środek zdania, więc wielka litera imienia nie bierze się
// z początku zdania.
const RE_LOWER_WORD_BEFORE = /\p{Ll}[ \t]+$/u;
/**
 * Imię w przypadku zależnym i nazwisko wersalikami („Przyznano Annie NOWAK", „Rozmowa z Janem
 * NOWAKIEM"). Nazwisko ze słownika nazwisk (każdy człon łącznika) z końcówką zgodną z przypadkiem
 * imienia; nieodmienne nazwisko tylko przy imieniu żeńskim. Nazwisko potwierdzone samą morfologią
 * („-SKIEMU", „-ICZOWI") tylko na miejscu osoby (etykieta, numer wpisu) albo nieodmienne przy imieniu
 * żeńskim: odmienione bez słownika to najczęściej postać historyczna z programu, lekcji czy pomnika
 * („Hołd Józefowi PIŁSUDSKIEMU", „Memoriał Janusza KUSOCIŃSKIEGO"), tak jak w szyku odwróconym
 * (capsReversedPair). Wyraz spoza słowników nie wystarcza: celownik „-OWI" i oboczność „-DZIE/-RZE"
 * mają też instytucje, role, miasta i przydomki świętych („Janowi SĄDOWI", „Annie KOMENDZIE",
 * „Janowi CHRZCICIELOWI"), więc oboczność liczy się tylko, gdy prowadzi do nazwiska na „-a" ze
 * słownika nazwisk albo homografów („Janowi SIKORZE", „Annie ZAREMBIE"). Forma żony („Annie
 * NOWAKOWEJ") tylko od nazwiska ze słownika nazwisk, bo „Maryi KRÓLOWEJ" to tytuł. Skrótowce
 * („Janowi ZUS"), wyrazy pospolite wersalikami („Annie DECYZJA") i patroni („im. Jana PAWŁA",
 * „Pomnik Adama MICKIEWICZA", „Puchar Jana NOWAKA") odpadają.
 * Forma imienia równa wyrazowi pospolitemu („Marka NOWAKA", „Róży NOWAK", „Ani NOWAK") jest osobą
 * tylko przy nazwisku ze słownika nazwisk: odmienionym zgodnie z imieniem albo w mianowniku przy
 * formie żeńskiej, wtedy w środku zdania lub na miejscu osoby („Mają NOWAK i KOWALSKI wspólne konto"
 * to czasownik). „Ani" zawsze w środku zdania, jak w closeNameBeforeMask: na początku to spójnik.
 * Poza środkiem zdania i miejscem osoby taka para czeka na sąsiada w wyliczeniu (`needsNeighbor`,
 * rozstrzyga promoteListNeighbors).
 * `afterPrep`: przyimek wersalikami tuż przed parą („DECYZJA SĄDU DLA MARKA NOWAKA") kończy nazwę
 * placówki, więc para nie jest jej patronem.
 * Zwraca nazwisko do klucza osoby (forma bazowa, gdy zapis nie prowadzi do niej sam) i to, czy każdy
 * człon jest ze słownika nazwisk, albo null.
 */
function mixedObliquePair(
  t: string,
  offset: number,
  given: ObliqueGiven,
  w1l: string,
  w2l: string,
  afterPrep = false,
): { key: string; dict: boolean; needsNeighbor: boolean } | null {
  const { cases } = given;
  if (
    isFirstNameLike(w2l) ||
    ROLE_WORDS.has(w2l) ||
    TITLE_WORDS.has(w2l) ||
    NON_SURNAME_ADJ.has(w2l)
  )
    return null;
  if (HISTORIC_SURNAMES.has(w2l) || HISTORIC_SURNAMES_GEN.has(w2l)) return null;
  const parts = w2l.split('-');
  if (
    parts.some(
      (p) =>
        p.length < 3 || !/[aeiouyąęó]/.test(p) || LEGAL_ENTITY_WORDS.has(p) || isGeoAdjective(p),
    )
  )
    return null;
  const forms = parts.map((p) => capsSurnamePart(p, given.feminine));
  const last = parts[parts.length - 1];
  const agrees = (i: number): boolean => {
    const known = forms[i].cases;
    return known
      ? known.some((c) => cases.has(c))
      : [...cases].some((c) => CAPS_SURNAME_CASE_END[c]?.test(parts[i]));
  };
  if (forms.some((f, i) => f.strict && !agrees(i))) return null;
  // każdy człon nazwiskiem albo homografem, przynajmniej jeden potwierdzony słownikiem lub morfologią
  const confirmed = forms.every((f) => f.shaped || !!f.homograph) && forms.some((f) => f.shaped);
  // homograf nazwiska („PIĄTEK", „MAZUR") tylko w odmianie zgodnej z imieniem („do Jana PIĄTKA");
  // mianownik („Anny MAZUR", „z Anną MAJ") bywa zwykłym wyrazem
  const hb = parts.length === 1 && !confirmed ? forms[0].homograph : null;
  if (hb && HOMOGRAPH_PAIR_EXCL.has(hb)) return null;
  const inflected = agrees(parts.length - 1);
  if (confirmed) {
    if (!inflected && !given.feminine) return null;
    // sama morfologia bez słownika: odmieniona tylko na miejscu osoby
    const inDict = forms.every((f) => f.dict || !!f.homograph) && forms.some((f) => f.dict);
    if (!inDict && inflected && !personSlotBefore(t, offset)) return null;
  } else if (!(hb && hb !== last && inflected)) {
    // poza słownikami i bez odmienionego homografu zgodnego z przypadkiem imienia
    return null;
  }
  let needsNeighbor = false;
  if (given.common) {
    if (!forms.every((f) => f.dict)) return null;
    const midSentence = RE_LOWER_WORD_BEFORE.test(t.slice(Math.max(0, offset - 3), offset));
    if (w1l === 'ani' && !midSentence) needsNeighbor = true;
    // Mianownik nazwiska nie uzgadnia przypadku, choć „-I" i „-A" mają też dopełniacz („Marka
    // KOWALSKI", „Marka WÓJCIK" to marka i nazwa). Nieodmienne nazwisko rzeczownikowe zostaje
    // osobą tylko przy formie żeńskiej („Róży NOWAK"), w środku zdania albo na miejscu osoby.
    const nominative = parts.every(
      (p, i) => (forms[i].key ?? surnameBase(p)) === p || RE_DECLINED_NOM_SURNAME.test(p),
    );
    if (nominative) {
      if (!given.feminine || parts.some((p) => RE_DECLINED_NOM_SURNAME.test(p))) return null;
      if (!midSentence && !personSlotBefore(t, offset)) needsNeighbor = true;
    } else if (!inflected) return null;
  }
  if (precededByEponym(t, offset) || capsStreetBefore(t, offset)) return null;
  // głowa nazwy z patronem tuż przed parą („Szkoła Podstawowa Jana NOWAKA", „ZESPÓŁ Jana NOWAKA")
  const prev = /(\p{L}+)\.?[ \t]+$/u
    .exec(t.slice(Math.max(0, offset - 30), offset))?.[1]
    ?.toLowerCase();
  if (
    prev &&
    (cases.has('dop') || isFirstNameGenitive(w1l)) &&
    (PATRON_GEN_HEADS.has(prev) || capsOrgHead(prev))
  )
    return null;
  // patron na końcu wielowyrazowej nazwy placówki („Szpital Uniwersytecki Karola …", „Przedszkole
  // Miejskie nr 3 Janusza …", „Szkoła Podstawowa Rotmistrza Witolda …")
  if (
    !afterPrep &&
    (cases.has('dop') || isFirstNameGenitive(w1l)) &&
    institutionNameBefore(t, offset)
  )
    return null;
  return {
    key: parts.map((p, i) => forms[i].key ?? p).join('-'),
    dict: forms.every((f) => f.dict),
    needsNeighbor,
  };
}
// Wyraz nazwy własnej (Titlecase albo wersaliki, także z łącznikiem), numer albo „nr" w nazwie placówki.
const RE_NAME_RUN_TOKEN = /^(?:\p{Lu}[\p{L}]*(?:-\p{Lu}?[\p{L}]+)*|\d{1,4}[A-Za-z]?|nr|Nr|NR)$/u;
/**
 * Czy para stoi na końcu nazwy placówki: ciąg najwyżej 8 wyrazów nazwy własnej (Titlecase, wersaliki,
 * „nr 5") tuż przed parą, w tym samym wierszu, zawiera głowę instytucji („Akademia Pedagogiki
 * Specjalnej", „Szpital Bielański", „Hospicjum Księdza"). Wyraz małą literą, przecinek albo kropka
 * kończą nazwę („Dyrektor Szkoły nr 5 przyznał …", „w sprawie …").
 */
function institutionNameBefore(t: string, offset: number): boolean {
  const from = Math.max(0, offset - 120, t.lastIndexOf('\n', offset - 1) + 1);
  const ws = t
    .slice(from, offset)
    .trimEnd()
    .split(/[ \t]+/);
  for (let i = ws.length - 1, n = 0; i >= 0 && n < 8; i--, n++) {
    const w = ws[i];
    if (!RE_NAME_RUN_TOKEN.test(w)) return false;
    const wl = w.toLowerCase();
    if (
      RE_INSTITUTION_WORD.test(w) ||
      RE_PUBLIC_FACILITY_WORD.test(wl) ||
      PATRON_GEN_HEADS.has(wl) ||
      capsOrgHead(wl)
    )
      return true;
  }
  return false;
}
// Człon wyliczenia tuż przed parą: jedno albo dwa imiona Titlecase i spójnik albo przecinek
// („Piotrowi Janowi i Annie NOWAK", „Piotrowi, Janowi i Annie NOWAKOM").
const RE_GIVEN_ENUM_TAIL = new RegExp(
  `(?<![${NM_BOUND}-])((?:[${PL_UP}][${PL_LO}]+[ \\t]+)?[${PL_UP}][${PL_LO}]+)([ \\t]*,[ \\t]*|[ \\t]+(?:i|oraz)[ \\t]+)$`,
  'u',
);
/**
 * Przypadki imienia w członie wyliczenia. Forma równa wyrazowi pospolitemu („Marka", „Róży") tylko
 * przy nazwisku pary ze słownika nazwisk, a „Ani" nigdy (spójnik „ani …, ani …").
 */
function enumGivenCases(l: string, commonOk: boolean): Set<string> {
  const g = obliqueGiven(l);
  if (!g || (g.common && (!commonOk || l === 'ani'))) return new Set();
  return g.cases;
}
// Wyraz wielką literą tuż przed członem wyliczenia, sam albo z „i/oraz" między nimi.
const RE_CAP_WORD_BEFORE_MEMBER = /(?<![\p{L}\p{N}-])(\p{Lu}\p{L}*)([ \t]+(?:i|oraz))?[ \t]+$/u;
/**
 * Czy człon wyliczenia od `at` kończy wielowyrazową nazwę własną: tuż przed nim (sam odstęp albo
 * „i/oraz") stoi wyraz wielką literą w środku zdania („Stowarzyszeniu Promyk Nadziei, …", „Parafii
 * Matki Bożej Nadziei, …", „Wspólnocie Wiary i Nadziei, …", „Kołu Gospodyń Wiejskich Kalinie, …").
 * Pierwszy wyraz zdania („Przyznano Róży, …") i imię w tym samym przypadku przed „i" („Janowi i Róży,
 * …") nazwy nie tworzą. Dwukropek nie zaczyna zdania („Pomoc otrzymali: Klub Seniora Złotej Róży").
 */
function endsProperName(t: string, at: number, cases: Set<string>): boolean {
  const before = t.slice(Math.max(0, at - 80, t.lastIndexOf('\n', at - 1) + 1), at);
  const m = RE_CAP_WORD_BEFORE_MEMBER.exec(before);
  if (!m) return false;
  if (m[2] && [...obliqueGivenCases(m[1].toLowerCase())].some((c) => cases.has(c))) return false;
  const pre = before.slice(0, m.index).trimEnd();
  return pre !== '' && !/[.!?]$/.test(pre);
}
/**
 * Wcześniejsze osoby wyliczenia przed parą „imię + NAZWISKO" w przypadku zależnym: imiona w tym samym
 * przypadku co imię pary. Zwraca odcinki do zakrycia od końca (start, koniec, pierwszy wyraz członu).
 * Najbliższy człon musi stać za „i/oraz" albo przecinkiem, a dalsze tylko za przecinkiem.
 * `commonOk`: nazwisko pary jest ze słownika nazwisk, więc człon może być formą-wyrazem pospolitym.
 */
function givenEnumBefore(
  t: string,
  offset: number,
  floor: number,
  cases: Set<string>,
  commonOk: boolean,
): { at: number; end: number; first: string }[] {
  const out: { at: number; end: number; first: string }[] = [];
  let pos = offset;
  for (let k = 0; k < 4; k++) {
    const from = Math.max(floor, pos - 60);
    const m = RE_GIVEN_ENUM_TAIL.exec(t.slice(from, pos));
    if (!m) break;
    if (k > 0 && !m[2].includes(',')) break;
    let words = m[1].split(/[ \t]+/);
    let at = from + m.index;
    const end = at + m[1].length;
    // „Przyznano Janowi": pierwszy wyraz to nie imię, człon jednowyrazowy
    if (words.length === 2 && enumGivenCases(words[0].toLowerCase(), commonOk).size === 0) {
      at += m[1].length - words[1].length;
      words = [words[1]];
    }
    if (
      !words.every((w) => [...enumGivenCases(w.toLowerCase(), commonOk)].some((c) => cases.has(c)))
    )
      break;
    // forma spoza obliqueGivenCases (wyraz pospolity, „Wiesławy") na końcu nazwy własnej
    if (
      words.some((w) => obliqueGivenCases(w.toLowerCase()).size === 0) &&
      endsProperName(t, at, cases)
    )
      break;
    if (precededByEponym(t, at)) break;
    // nazwa placówki z patronem przed wyliczeniem („Fundacji Wiktorii, Anny i Jana NOWAKÓW")
    const head = /(\p{L}+)\.?[ \t]+$/u.exec(t.slice(Math.max(0, at - 30), at))?.[1];
    if (
      head &&
      (PATRON_GEN_HEADS.has(head.toLowerCase()) ||
        capsOrgHead(head.toLowerCase()) ||
        RE_INSTITUTION_WORD.test(head))
    )
      break;
    out.push({ at, end, first: words[0] });
    pos = at;
  }
  return out;
}
/**
 * Drugi człon nazwiska pisany ze spacją („Annie NOWAK KOWALSKIEJ"): wyraz wersalikami potwierdzony
 * słownikiem albo morfologią nazwisk, z końcówką zgodną z przypadkiem imienia, bez dalszego ciągu
 * wersalików (nagłówek). Odmiana z obocznością i forma żony („Annie KOWALSKIEJ ZAREMBIE", „Annie
 * KOWALSKIEJ NOWAKOWEJ") tylko od nazwiska ze słownika nazwisk, jak w parze. `feminine` to żeńskość
 * formy imienia pary (ObliqueGiven), nie liczona od nowa ze słownika: „Wiesławy" ze słownika imion
 * nie wynika. Zwraca długość do dołączenia do maski albo 0.
 */
function secondCapsSurname(t: string, end: number, cases: Set<string>, feminine: boolean): number {
  // odstęp albo łącznik i półpauza ze spacjami („NOWAK – KOWALSKIEJ", zapis z Worda i OCR)
  const m = /^([ \t]+|[ \t]*[-–][ \t]*)(\p{Lu}{3,})(?![\p{L}\p{N}-])/u.exec(t.slice(end, end + 40));
  if (!m) return 0;
  const l = m[2].toLowerCase();
  if (
    isFirstNameLike(l) ||
    ROLE_WORDS.has(l) ||
    TITLE_WORDS.has(l) ||
    NON_SURNAME_ADJ.has(l) ||
    HISTORIC_SURNAMES_GEN.has(l) ||
    LEGAL_ENTITY_WORDS.has(l) ||
    isGeoAdjective(l)
  )
    return 0;
  const f = capsSurnamePart(l, feminine);
  // potwierdzony słownikiem albo morfologią; forma spoza nich (oboczność, żona) tylko ze słownika
  if (!(f.key ? f.dict : f.shaped)) return 0;
  const inflected = f.cases
    ? f.cases.some((c) => cases.has(c))
    : [...cases].some((c) => CAPS_SURNAME_CASE_END[c]?.test(l));
  // nieodmienny drugi człon kobiety („Annie KOWALSKIEJ NOWAK") tylko w mianowniku ze słownika
  const uninflectedFem = feminine && (f.key ?? surnameBase(l)) === l;
  if (!uninflectedFem && !inflected) return 0;
  if (/^[ \t]+\p{Lu}{2,}(?!\p{Ll})/u.test(t.slice(end + m[0].length, end + m[0].length + 20)))
    return 0;
  return m[0].length;
}
/**
 * Nazwa z patronem albo dedykacją („Turniej o Puchar Jana NOWAKA", „Bieg Memoriałowy Jana NOWAKA",
 * „Laureat Nagrody Jana NOWAKA.", „Hołd Janowi Henrykowi DĄBROWSKIEMU."): ciąg wyrazów wielką literą
 * tuż przed parą (albo przed pierwszym imieniem wyliczenia) zawiera głowę w formie, która nie uzgadnia
 * przypadku z osobą: rzeczownik zakończony spółgłoską (bez dopełniacza „-ów", narzędnika „-em/-om"
 * i form czasownika „-m/-ć": „Udzielam", „Doręczyć") albo przymiotnik w mianowniku
 * „-owy/-owa/-owe". Dopowiedzenie osoby („Wnioskodawcy Jana NOWAKA", „Pełnomocnika Jana NOWAKA")
 * uzgadnia przypadek i zostaje osobą. Wielka litera ciągu znaczy nazwę, gdy ciąg stoi w środku zdania,
 * a na początku zdania tylko wtedy, gdy zdanie kończy się na parze (tytuł), bo „Wniosek Jana NOWAKA
 * o zasiłek." to zwykłe zdanie o osobie.
 */
function patronNameHead(t: string, start: number, end: number): boolean {
  const from = Math.max(0, start - 80, t.lastIndexOf('\n', start - 1) + 1);
  const ws = t
    .slice(from, start)
    .trimEnd()
    .split(/([ \t]+)/);
  let head = false;
  let n = ws.length - 1;
  for (let k = 0; n >= 0 && k < 4; n -= 2, k++) {
    const w = ws[n];
    if (!/^\p{Lu}\p{L}*$/u.test(w)) break;
    const wl = w.toLowerCase();
    if (TITLE_WORDS.has(wl) || ROLE_WORDS.has(wl) || ALLCAPS_TITLES.has(wl) || isFirstNameLike(wl))
      return false;
    if (
      /(?:[bcćdfghjkłlmnńprsśtwzźż]|ow[yae])$/.test(wl) &&
      !/(?:ów|m|ć)$/.test(wl) &&
      wl.length > 2
    )
      head = true;
  }
  if (!head) return false;
  // reszta wiersza przed ciągiem: wyraz albo przecinek to środek zdania, koniec zdania albo nic to początek
  const pre = ws
    .slice(0, Math.max(0, n + 1))
    .join('')
    .trimEnd();
  if (pre && !/[.!?:;(\u201E"\u2013\u2014-]$/u.test(pre)) return true;
  return /^[ \t]*(?:[.!?](?=\s|$)|\r?\n|$)/u.test(t.slice(end, end + 4));
}
const RE_GIVEN_BEFORE_PAIR = new RegExp(`(?<![${NM_BOUND}-])([${PL_UP}][${PL_LO}]+)[ \\t]+$`, 'u');
/** Para „imię + NAZWISKO" w przypadku zależnym z wyliczeniem imion przed nią. */
interface ObliquePairHit {
  /** początek osoby razem z wyliczeniem imion przed parą */
  start: number;
  /** początek pary albo drugiego imienia tuż przed nią */
  begin: number;
  end: number;
  members: { at: number; end: number; first: string }[];
  cases: Set<string>;
  key: string;
  plural: boolean;
  /** osoba tylko obok sąsiada w wyliczeniu (promoteListNeighbors) */
  deferred: boolean;
}
// Separator członów wyliczenia osób w zdaniu.
const RE_ENUM_SEP = /^(?:[ \t]*,[ \t]*|[ \t]+(?:i|oraz)[ \t]+)$/u;
// Początek wiersza przed osobą: nic albo znacznik pozycji listy („1. ", „a) ", „- ", „• ").
const RE_LIST_LINE_HEAD = /^[ \t]*(?:(\d{1,3}[.)]|\p{Ll}\)|[-–•*])[ \t]+)?$/u;
/** Znacznik pozycji listy, gdy osoba zaczyna wiersz (numer bez wartości: „1." i „2." to ten sam), albo null. */
function listLineHead(t: string, at: number): string | null {
  const m = RE_LIST_LINE_HEAD.exec(t.slice(t.lastIndexOf('\n', at - 1) + 1, at));
  if (!m) return null;
  return (m[1] ?? '').replace(/^\d+|^\p{Ll}/u, '#');
}
/** Pierwszy znak za osobą w tym samym wierszu: litera, cyfra, ten sam znak albo koniec wiersza. */
function listLineTail(t: string, end: number): string {
  const c = /^[ \t]*([^ \t\r\n]?)/u.exec(t.slice(end, end + 12))?.[1] ?? '';
  return /\p{L}/u.test(c) ? 'a' : /\d/.test(c) ? '0' : c;
}
/** Dwie osoby w kolejnych wierszach listy tej samej budowy: ten sam znacznik pozycji i to samo za osobą. */
function adjacentListLines(t: string, a: ObliquePairHit, b: ObliquePairHit): boolean {
  const nl = t.indexOf('\n', a.end);
  if (nl < 0 || t.lastIndexOf('\n', b.start - 1) !== nl) return false;
  const head = listLineHead(t, a.start);
  return (
    head !== null &&
    head === listLineHead(t, b.start) &&
    listLineTail(t, a.end) === listLineTail(t, b.end)
  );
}
/**
 * Para czekająca na sąsiada (imię-wyraz pospolity z nieodmiennym nazwiskiem po przecinku albo na
 * początku wiersza: „…, Róży NOWAK", „uczniom:⏎Róży NOWAK – 200 zł") jest osobą, gdy sąsiedni człon
 * wyliczenia to osoba z tego przebiegu w tym samym przypadku: tuż przed nią albo za nią po przecinku,
 * „i", „oraz", albo w sąsiednim wierszu listy tej samej budowy. Uznana para uznaje następną („Annie
 * KOWALSKIEJ, Róży NOWAK, Wiktorii WÓJCIK"). Sąsiadem są tylko pary tego przebiegu, nie maski
 * wcześniejszych: drugi przebieg na wyniku widzi wtedy to samo (idempotencja).
 */
function promoteListNeighbors(t: string, hits: ObliquePairHit[]): void {
  const person = (h: ObliquePairHit | undefined, of: ObliquePairHit): h is ObliquePairHit =>
    !!h && !h.deferred && [...of.cases].some((c) => h.cases.has(c));
  for (let changed = true; changed; ) {
    changed = false;
    hits.forEach((h, i) => {
      if (!h.deferred) return;
      const prev = hits[i - 1];
      const next = hits[i + 1];
      if (
        (person(prev, h) &&
          (RE_ENUM_SEP.test(t.slice(prev.end, h.start)) || adjacentListLines(t, prev, h))) ||
        (person(next, h) &&
          (RE_ENUM_SEP.test(t.slice(h.end, next.start)) || adjacentListLines(t, h, next)))
      ) {
        h.deferred = false;
        changed = true;
      }
    });
  }
}
/** Imię w przypadku zależnym i nazwisko wersalikami wraz z poprzedzającym wyliczeniem imion. */
function maskMixedObliquePairs(ctx: RedactCtx): void {
  const t = ctx.text;
  const hits: ObliquePairHit[] = [];
  let last = 0;
  for (const m of t.matchAll(RE_MIXED_OBLIQUE_CAPS)) {
    const [whole, w1, , w2] = m;
    const offset = m.index ?? 0;
    const w1l = w1.toLowerCase();
    const w2l = w2.toLowerCase();
    if (offset < last || (POLISH_FIRST_NAMES.has(w1l) && !isFirstNameGenitive(w1l))) continue;
    const given = obliqueGiven(w1l);
    const pair = given && mixedObliquePair(t, offset, given, w1l, w2l);
    if (!given || !pair) continue;
    const { cases } = given;
    const span = whole.length + secondCapsSurname(t, offset + whole.length, cases, given.feminine);
    // drugie imię w tym samym przypadku tuż przed parą („Janowi Piotrowi NOWAKOM"): osoba zaczyna się
    // od pierwszego imienia
    const g2 = RE_GIVEN_BEFORE_PAIR.exec(t.slice(Math.max(last, offset - 30), offset));
    const begin =
      g2 && [...obliqueGivenCases(g2[1].toLowerCase())].some((c) => cases.has(c))
        ? offset - g2[0].length
        : offset;
    const members = givenEnumBefore(t, begin, last, cases, pair.dict).reverse();
    // nazwa z patronem w dopełniaczu albo dedykacja w celowniku („Puchar Jana NOWAKA”, „Hołd Janowi NOWAKOWI.”)
    if (
      (cases.has('dop') || cases.has('cel') || isFirstNameGenitive(w1l)) &&
      patronNameHead(t, members[0]?.at ?? begin, offset + span)
    )
      continue;
    hits.push({
      start: members[0]?.at ?? begin,
      begin,
      end: offset + span,
      members,
      cases,
      // forma bazowa, nie zapis: „Janowi SIKORZE" i „Jan Sikora" to jeden klucz osoby
      key: pair.key,
      // liczba mnoga nazwiska („NOWAKOM", „NOWAKÓW") to wspólne nazwisko wyliczenia: ten sam klucz
      plural: /(?:om|ów|ami|ach|owie)$/.test(w2l) && !surnameBase(w2l)?.endsWith(w2l.slice(-2)),
      deferred: pair.needsNeighbor,
    });
    last = offset + span;
  }
  promoteListNeighbors(t, hits);
  let out = '';
  let pos = 0;
  for (const h of hits) {
    if (h.deferred || h.start < pos) continue;
    ctx.bump('IMIE');
    const mask = ctx.personMask(h.key);
    for (const g of h.members) {
      out += t.slice(pos, g.at) + (h.plural ? mask : ctx.personMask(g.first));
      pos = g.end;
    }
    out += t.slice(pos, h.begin) + mask;
    pos = h.end;
  }
  ctx.text = out + t.slice(pos);
}
/**
 * Nazwisko wersalikami w formie żony na „-owa" od nazwiska ze słownika nazwisk: każdy człon nazwiskiem
 * albo taką formą, przynajmniej jeden formą żony. Zwraca klucz osoby z mianownikiem formy żony
 * („NOWAKOWEJ" → „nowakowa", „KOWALSKA-NOWAKOWA" bez zmian) albo null. Od homografów („KRÓLOWA",
 * „KOWALOWA") wifeFormNominative nie tworzy formy żony, więc odpadają.
 */
function capsWifeKey(l: string): string | null {
  const parts = l.split('-');
  const wives = parts.map(wifeFormNominative);
  if (!wives.some(Boolean)) return null;
  if (parts.some((p, i) => !(wives[i] || surnameShaped(p)) || LEGAL_ENTITY_WORDS.has(p)))
    return null;
  if (parts.some((p) => isGeoAdjective(p))) return null;
  return parts.map((p, i) => wives[i] ?? p).join('-');
}
/**
 * Nazwisko wersalikami osoby zakrytej już w tym piśmie przez wcześniejszy przebieg (klucz w
 * maskedSurnames), także w formie odmienionej z obocznością albo formie żony: druga wzmianka osoby
 * z pary w przypadku zależnym („Przyznano Janowi DUDZIE … Jan DUDA", „… Panu DUDZIE", klucz z formy
 * bazowej) albo z pola formularza. Zwraca formę do klucza osoby albo null. Imię (klucz członu
 * wyliczenia imion), rola, tytuł, firma i przymiotnik nie.
 */
function knownPersonKey(ctx: RedactCtx, l: string): string | null {
  if (
    l
      .split('-')
      .some(
        (p) =>
          isFirstNameLike(p) ||
          ROLE_WORDS.has(p) ||
          TITLE_WORDS.has(p) ||
          LEGAL_ENTITY_WORDS.has(p) ||
          isGeoAdjective(p),
      )
  )
    return null;
  for (const c of [l, declinedASurname(l)?.base, wifeFormNominative(l)])
    if (c && ctx.maskedSurnames.has(normalizeSurnameKey(c))) return c;
  return null;
}
/**
 * Czy wyraz (małymi literami, każdy człon łącznika) to mianownik liczby pojedynczej nazwiska: forma
 * bazowa ze słownika nazwisk, homografów, odmiany na „-a" albo formy żony jest nim samym (żeńskie
 * „-ska/-cka" przy słownikowym „-ski/-cki" też). Wyraz spoza słowników tylko bez końcówki odcinanej
 * w kluczu (normalizeSurnameKey). Klucz osoby gubi przypadek i liczbę, więc forma mnoga albo zależna
 * znanego nazwiska („MAZURY", „WILKÓW", „KRÓLE" po „Janowi MAZUROWI") wygląda jak druga wzmianka.
 */
function nominativeSurnameForm(l: string): boolean {
  return l.split('-').every((p) => {
    const wife = wifeFormNominative(p);
    if (wife) return wife === p;
    const base = homographBase(p) ?? surnameBase(p) ?? declinedASurname(p)?.base;
    if (!base) return normalizeSurnameKey(p) === p;
    return base === p || (/(?:sk|ck|dzk)a$/.test(p) && base === `${p.slice(0, -1)}i`);
  });
}
/**
 * Druga wzmianka osoby zakrytej już w piśmie przy imieniu w mianowniku („Jan DUDA", „DUDA Jan"): tylko
 * mianownik liczby pojedynczej nazwiska. Liczba mnoga i przypadek zależny to tam zwykle nazwa grupy
 * przed inną osobą („grupy DROZDY Maria Nowak", „BARANY⇥Anna Kowalska").
 */
const knownNominativeSurname = (ctx: RedactCtx, l: string): boolean =>
  knownPersonKey(ctx, l) === l && nominativeSurnameForm(l);
/** Czy tuż za `end` stoi wyraz Titlecase, który nie jest imieniem („… Anna Kowalska", nie „Jan Paweł"). */
function capWordAfter(t: string, end: number): boolean {
  const w = /^[ \t]+(\p{Lu}\p{Ll}+)(?![\p{L}\p{N}])/u.exec(t.slice(end, end + 40))?.[1];
  return !!w && !isFirstNameLike(w.toLowerCase());
}
/**
 * Tytuł grzecznościowy przed nazwiskiem wersalikami („Panu KOWALSKIEMU"). `knownOnly`: drugi przebieg
 * po parach w przypadku zależnym, tylko dla nazwiska osoby zakrytej już w piśmie („Pan DUDA" po
 * „Janowi DUDZIE"), którego pierwszy przebieg nie rozpoznał.
 */
function maskTitleCaps(ctx: RedactCtx, knownOnly: boolean): void {
  ctx.text = ctx.text.replace(
    RE_MIXED_TITLE_CAPS,
    (m, kw: string, sep: string, name: string, offset: number, t: string) => {
      const ws = name.split(/([ \t]+)/);
      const last = ws[ws.length - 1];
      const ll = last.toLowerCase();
      if (ROLE_WORDS.has(ll) || TITLE_WORDS.has(ll)) return m;
      const confirmed = capsSurnameConfirmed(ll);
      // forma żony tylko przy tytule żeńskim („Pani NOWAKOWA", „Panią NOWAKOWĄ")
      const wifeKey = !confirmed && (kw === 'Pani' || kw === 'Panią') ? capsWifeKey(ll) : null;
      let key: string | null;
      if (knownOnly) key = confirmed || capsWifeKey(ll) ? null : knownPersonKey(ctx, ll);
      else key = confirmed ? last : wifeKey;
      if (!key) return m;
      if (precededByPatron(t, offset) || capsStreetBefore(t, offset)) return m;
      let keep = '';
      if (ws.length === 3) {
        const fl = ws[0].toLowerCase();
        if (ROLE_WORDS.has(fl))
          keep = ws[0] + ws[1]; // „Pani SĘDZIA NOWAK": rola zostaje
        else if (!isFirstNameLike(fl)) return m;
      }
      ctx.bump('IMIE');
      return `${kw}${sep}${keep}${ctx.personMask(key)}`;
    },
  );
}
/**
 * Zapis mieszany: imię Titlecase i nazwisko wersalikami w dowolnym szyku oraz tytuł grzecznościowy
 * przed nazwiskiem wersalikami. Reguły Titlecase nie widzą wersalików i odwrotnie. Nazwisko musi być
 * potwierdzone, imię ze słownika, więc „Wojewoda MAZOWIECKI" i „Fiat PANDA" zostają. Przy imieniu
 * żeńskim i „Pani" potwierdza też forma żony od nazwiska ze słownika („Anna NOWAKOWA", „Pani
 * NOWAKOWEJ"), a przy imieniu w mianowniku i tytule nazwisko osoby zakrytej już w piśmie („Jan DUDA",
 * „DUDA Jan", „Pan DUDA" po „Janowi DUDZIE").
 */
export function passPersonMixedCase(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  maskTitleCaps(ctx, false);
  // imię w przypadku zależnym („Przyznano Annie NOWAK", „dla Jana NOWAKA"): osobna, ostrzejsza reguła
  maskMixedObliquePairs(ctx);
  maskTitleCaps(ctx, true);
  ctx.text = ctx.text.replace(
    RE_MIXED_FIRST_CAPS,
    (m, w1: string, _sep: string, w2: string, offset: number, t: string) => {
      const w1l = w1.toLowerCase();
      const w2l = w2.toLowerCase();
      if (
        LEGAL_ENTITY_WORDS.has(w1l) ||
        ROLE_WORDS.has(w1l) ||
        TITLE_WORDS.has(w1l) ||
        NOUN_LIKE_FIRST_NAMES.has(w1l)
      )
        return m;
      // imię w przypadku zależnym: maskMixedObliquePairs
      if (!POLISH_FIRST_NAMES.has(w1l) || isFirstNameGenitive(w1l)) return m;
      // postać historyczna w spisie lektur czy programie koncertu („Henryk SIENKIEWICZ")
      if (isFirstNameLike(w2l) || HISTORIC_SURNAMES.has(w2l)) return m;
      if (
        !capsSurnameConfirmed(w2l) &&
        !(w1l.endsWith('a') && capsWifeKey(w2l) === w2l) &&
        !knownNominativeSurname(ctx, w2l)
      )
        return m;
      if (precededByEponym(t, offset) || capsStreetBefore(t, offset)) return m;
      ctx.bump('IMIE');
      return ctx.personMask(w2);
    },
  );
  ctx.text = ctx.text.replace(
    RE_MIXED_CAPS_FIRST,
    (m, w1: string, _sep: string, w2: string, offset: number, t: string) => {
      const w1l = w1.toLowerCase();
      const w2l = w2.toLowerCase();
      if (
        !POLISH_FIRST_NAMES.has(w2l) ||
        isMaleFirstNameGenitive(w2l) ||
        NOUN_LIKE_FIRST_NAMES.has(w2l)
      )
        return m;
      if (
        isFirstNameLike(w1l) ||
        ROLE_WORDS.has(w1l) ||
        TITLE_WORDS.has(w1l) ||
        CAPS_REVERSED_HEAD_EXCL.has(w1l) ||
        HISTORIC_SURNAMES.has(w1l)
      )
        return m;
      if (w1l.split('-').some((p) => RE_SURNAME_OBLIQUE.test(p))) return m;
      // forma żony od nazwiska ze słownika i nazwisko osoby zakrytej już w piśmie stoją jak słownik
      const dictLike =
        (w2l.endsWith('a') && capsWifeKey(w1l) === w1l) || knownNominativeSurname(ctx, w1l);
      if (!capsSurnameConfirmed(w1l) && !dictLike) return m;
      // Bez potwierdzenia słownikiem imię z dalszym wyrazem wielką literą spoza imion należy do
      // następnej osoby, a wersaliki to nazwa grupy („Zastęp WILK Anna Kowalska" po „Janowi WILKOWI").
      if (!capsSurnameConfirmed(w1l) && capWordAfter(t, offset + m.length)) return m;
      // sama morfologia: tylko na miejscu osoby („Pacjent: KOWALSKA Anna")
      if (
        !dictLike &&
        !w1l.split('-').every((p) => !!surnameBase(p)) &&
        !personSlotBefore(t, offset)
      )
        return m;
      if (capsStreetBefore(t, offset) || precededByPatron(t, offset)) return m;
      ctx.bump('IMIE');
      return ctx.personMask(w1);
    },
  );
}

// Imiona rodziców tuż za maską osoby („[..], syn Józefa i Marii", „[..] s. Stanisława i Haliny"):
// razem z datą i miejscem urodzenia identyfikują osobę. Tylko imiona ze słownika; po skrócie
// „s."/„c." wymagane oba imiona („[..], s. 15 protokołu").
const RE_PARENTS_AFTER_MASK = new RegExp(
  `(${PERSON_MASK_SRC})(,?[ \\t]+)(syn(?:a|owi|em)?|córk(?:a|i|ą|ę)|SYN|CÓRKA|s\\.|c\\.)([ \\t]+)` +
    `([${PL_UP}][${PL_UP}${PL_LO}]+)(?:([ \\t]+)([${PL_UP}][${PL_UP}${PL_LO}]+))?` +
    `(?:((?:[ \\t]+i|,)[ \\t]+)([${PL_UP}][${PL_UP}${PL_LO}]+)(?:([ \\t]+)([${PL_UP}][${PL_UP}${PL_LO}]+))?)?(?![${NM_BOUND}])`,
  'g',
);
const RE_ENTRY_END_AFTER = /^[ \t]*(?:[,;]|\r?\n|$)/;
export function passPersonParents(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(
    RE_PARENTS_AFTER_MASK,
    (
      m,
      mask: string,
      sep: string,
      kin: string,
      sp: string,
      a: string,
      sp2: string | undefined,
      a2: string | undefined,
      mid: string | undefined,
      b: string | undefined,
      spb: string | undefined,
      b2: string | undefined,
      offset: number,
      t: string,
    ) => {
      const abbr = kin.endsWith('.');
      const head = mask.length + sep.length + kin.length + sp.length;
      // Drugie imię rodzica („córka Piotra Pawła i Anny Marii") należy do tej samej maski, żeby
      // w trybie pseudonimów ojciec i matka nie dostali wspólnego znacznika. Wyraz spoza imion za
      // pierwszym imieniem („syn Jana Kowalskiego"): maska tylko na imieniu.
      if (a2 !== undefined && !isFirstNameLike(a2)) {
        if (abbr || !isFirstNameLike(a)) return m;
        return `${mask}${sep}${kin}${sp}${ctx.hit('IMIE')}${m.slice(head + a.length)}`;
      }
      const father = a + (a2 !== undefined ? `${sp2}${a2}` : '');
      // drugi wyraz matki spoza imion („i Marii Kowalskiej") zostaje dla dalszych przebiegów
      const motherTail = b2 !== undefined && !isFirstNameLike(b2) ? `${spb}${b2}` : '';
      // Imię matki spoza słownika w dopełniaczu po „i" („córka Henryka i Marianny"): para rodziców
      // maskowana w całości.
      const motherGen =
        b !== undefined &&
        /^[ \t]+i[ \t]+$/.test(mid ?? '') &&
        /^\p{Lu}\p{Ll}+[iy]$/u.test(b) &&
        !surnameBase(b) &&
        !looksLikeSurname(b);
      // Po skrócie jedno imię tylko w dopełniaczu i na końcu wpisu („[..], s. Mariana, ur.”,
      // „[..], c. Stanisława⏎”); liczba, mała litera albo dalszy tekst to nie rodzic („s. 15”).
      const soloAbbr =
        abbr &&
        a2 === undefined &&
        isFirstNameGenitive(a.toLowerCase()) &&
        RE_ENTRY_END_AFTER.test(t.slice(offset + head + a.length, offset + head + a.length + 4));
      if (!isFirstNameLike(a) || (b !== undefined && !isFirstNameLike(b) && !motherGen)) {
        // drugi wyraz to nie imię („syn Józefa, Kowalski …"): pierwszy rozstrzyga sam
        if ((abbr && !soloAbbr) || !isFirstNameLike(a)) return m;
        b = undefined;
      }
      if (abbr && b === undefined && !soloAbbr) return m;
      ctx.bump('IMIE');
      const tail =
        b !== undefined ? `${mid}${ctx.M.IMIE}${motherTail}` : m.slice(head + father.length);
      return `${mask}${sep}${kin}${sp}${ctx.M.IMIE}${tail}`;
    },
  );
}

// Drugie imię wersalikami przed zamaskowaną parą albo za nią w szyku odwróconym (patrz passPersonOcrPair).
const RE_CAPS_GIVEN_BEFORE = new RegExp(`(?<![${PL_UP}${PL_LO}0-9.-])([${PL_UP}]{2,})[ \\t]+$`);
const RE_CAPS_GIVEN_AFTER = new RegExp(`^[ \\t]+([${PL_UP}]{2,})(?![${PL_UP}${PL_LO}0-9.-])`);
/** Imię wersalikami w mianowniku ze słownika. */
const capsGiven = (w: string): boolean => {
  const l = w.toLowerCase();
  return (
    POLISH_FIRST_NAMES.has(l) &&
    !isMaleFirstNameGenitive(l) &&
    !NOUN_LIKE_FIRST_NAMES.has(l) &&
    !ROLE_WORDS.has(l) &&
    !TITLE_WORDS.has(l)
  );
};
// Para tokenów wersalikami, także z homoglifami OCR („J0AN K0WALSKI"). Para stoi w lookahead,
// a pętla exec: odrzucona para („CZYNSZ JAN") zużywa tylko pierwszy wyraz, więc imię może otworzyć
// następną parę („CZYNSZ JAN KOWALSKI").
const OCR_CAPS_TOKEN = `[${PL_UP}][${PL_UP}01]{1,19}`;
// Nazwisko dwuczłonowe („ANNA NOWAK-KOWALSKA") mieści się w parze; trzeci człon już nie pasuje,
// więc fragment nie wycieka. Pierwszy wyraz z łącznikiem tylko jako dwa imiona („ANNA-MARIA NOWAK",
// hyphenatedCapsGiven). Między imieniem a nazwiskiem może stać inicjał drugiego imienia („ANNIE M.
// NOWAK"), z pojedynczymi spacjami jak w RE_GIVEN_INITIAL_SURNAME (person-triggers.ts): tabulator albo
// koniec wiersza to granica komórki.
const RE_OCR_PAIR = new RegExp(
  `(?<![${PL_UP}${PL_LO}0-9.-])(${OCR_CAPS_TOKEN}(?:-[${PL_UP}]{2,20})?)(?=([ \\t]+| [${PL_UP}]\\. )(${OCR_CAPS_TOKEN}(?:-${OCR_CAPS_TOKEN})?)(?![${PL_UP}${PL_LO}0-9-]))`,
  'g',
);
// Przyimek wersalikami tuż przed parą, po którym stoi osoba, nie patron („DLA MARKA NOWAKA").
const RE_CAPS_PERSON_PREP_BEFORE =
  /(?:^|[^\p{L}])(?:DLA|OD|DO|PRZEZ|ZA|ZE|WOBEC|PRZECIWKO|ORAZ)[ \t]+$/u;
// Wyraz wersalikami albo jednoliterowy przyimek tuż przed parą: nagłówek, nie zdanie małymi literami.
const RE_CAPS_CONTEXT_BEFORE = /(?:^|[^\p{L}])\p{Lu}+[ \t]+$/u;
/**
 * Mianownik nazwiska dwuczłonowego z członem równym wyrazowi pospolitemu („WIŚNIEWSKA-KRUK"): drugi
 * człon ze słownika nazwisk. Bez tego druga wzmianka osoby zakrytej w odmianie („BEATĘ WIŚNIEWSKĄ-KRUK")
 * zostawia nazwisko jawne za zakrytym imieniem.
 */
function homographMemberSurname(l: string): boolean {
  const parts = l.split('-');
  return (
    parts.length === 2 &&
    parts.some((p) => !!surnameBase(p)) &&
    parts.every((p) => !!surnameBase(p) || !!homographBase(p)) &&
    nominativeSurnameForm(l)
  );
}
/**
 * Para wersalikami w trudniejszej odmianie, której nie zna surnameShaped albo słownik imion („JANOWI
 * SIKORZE", „ANNIE NOWAKOWEJ", „MARKA NOWAKA"): te same warunki co przy imieniu zwykłymi literami
 * (mixedObliquePair) oraz mianownik żony i nazwiska dwuczłonowego z homografem („ANNA NOWAKOWA",
 * „BEATA WIŚNIEWSKA-KRUK"). Wersaliki nie odróżniają imienia od
 * wyrazu pospolitego, więc imię-wyraz tylko przy nazwisku odmienionym („MARKA NOWAKA", nie „MAJĄ NOWAK
 * I KOWALSKI KONTO"), a „ANI" nigdy, bo to spójnik. Głowę nazwy wersalikami przed parą rozstrzyga
 * wcześniej capsNameHeadBefore. Zwraca nazwisko do klucza osoby albo null.
 */
function capsDeclinedPair(
  t: string,
  offset: number,
  end: number,
  n1: string,
  n2: string,
): string | null {
  if (capsGiven(n1)) {
    const wife = n1.endsWith('a') && capsWifeKey(n2) === n2;
    if (!wife && !homographMemberSurname(n2)) return null;
    return capsStreetBefore(t, offset) || precededByEponym(t, offset) ? null : n2;
  }
  const given = n1 === 'ani' ? null : obliqueGiven(n1);
  if (!given || (given.common && nominativeSurnameForm(n2))) return null;
  const before = t.slice(Math.max(0, offset - 30), offset);
  const afterPrep = RE_CAPS_PERSON_PREP_BEFORE.test(before);
  const pair = mixedObliquePair(t, offset, given, n1, n2, afterPrep);
  if (!pair || pair.needsNeighbor) return null;
  // Głowa nazwy przed formą żony („WYSTAWA ANNY NOWAKOWEJ"): końcówki „-OWEJ" passPersonOcrPair nie
  // liczy do pary w dopełniaczu.
  if (
    given.cases.has('dop') &&
    !nominativeSurnameForm(n2) &&
    capsNameHeadBefore(t, offset, end, n1)
  )
    return null;
  // patron albo dedykacja („Turniej o Puchar MARKA NOWAKA.", „HOŁD ANNIE NOWAKOWEJ")
  if (
    (given.cases.has('cel') || (given.cases.has('dop') && !RE_CAPS_CONTEXT_BEFORE.test(before))) &&
    !afterPrep &&
    patronNameHead(t, offset, end)
  )
    return null;
  return pair.key;
}
/**
 * Drugi człon imienia z łącznikiem („ANNA-MARIA" → „MARIA"), gdy oba człony są imionami: w mianowniku
 * albo w tym samym przypadku zależnym („ANNY-MARII"), a pierwszy może zostać nieodmieniony
 * („ANNA-MARII"). Inaczej null („NOWAK-KOWALSKA", „BIELSKO-BIAŁA").
 */
function hyphenatedCapsGiven(w: string): string | null {
  const [a, b] = w.split('-');
  if (capsGiven(b)) return capsGiven(a) ? b : null;
  const cases = obliqueGivenCases(b.toLowerCase());
  if (!cases.size) return null;
  return capsGiven(a) || [...obliqueGivenCases(a.toLowerCase())].some((c) => cases.has(c))
    ? b
    : null;
}
// Imię wersalikami tuż przed parą, z odstępem bez tabulatora (granica komórki).
const RE_CAPS_WORD_ADJACENT = new RegExp(`(?<![${PL_UP}${PL_LO}0-9.-])([${PL_UP}]{3,})[ ]+$`);
/**
 * Początek osoby w przypadku zależnym razem z wcześniejszymi imionami w tym samym przypadku („JANOWI
 * PIOTROWI NOWAKOWI", „ANNIE MARII NOWAK"). `floor` to koniec poprzedniej maski.
 */
function capsObliqueStart(t: string, offset: number, floor: number, cases: Set<string>): number {
  let at = offset;
  for (let k = 0; k < 3; k++) {
    const m = RE_CAPS_WORD_ADJACENT.exec(t.slice(Math.max(floor, at - 24), at));
    if (!m || ![...obliqueGivenCases(m[1].toLowerCase())].some((c) => cases.has(c))) break;
    at -= m[0].length;
  }
  return at;
}
export function passPersonOcrPair(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  const re = RE_OCR_PAIR;
  re.lastIndex = 0;
  const src = ctx.text;
  // `offset` to początek osoby (z wcześniejszymi imionami), `pairEnd` koniec pary
  const decide = (
    t1: string,
    sep: string,
    t2: string,
    offset: number,
    pairEnd: number,
  ): string | null => {
    const homo1 = /[01]/.test(t1);
    const homo2 = /[01]/.test(t2);
    const allCaps = t1 === t1.toUpperCase() && t2 === t2.toUpperCase();
    if (!homo1 && !homo2 && !allCaps) return null; // zwykłe pary Titlecase obsłużyły wcześniejsze przebiegi
    const norm = (s: string) => s.replace(/0/g, 'o').replace(/1/g, 'l').toLowerCase();
    const n1 = norm(t1);
    const n2 = norm(t2);
    if (LEGAL_ENTITY_WORDS.has(n1) || ROLE_WORDS.has(n1) || TITLE_WORDS.has(n1)) return null;
    // Z inicjałem te same warunki, ale tylko szyk „IMIĘ X. NAZWISKO": „NOWAK J. ANNA" to dwie osoby.
    const initial = sep.endsWith('. ');
    if (initial && (!isFirstNameLike(n1) || !capsSurnameAfterInitial(src, pairEnd, n1, n2)))
      return null;
    if (!homo1 && !homo2) {
      if (!initial && capsReversedPair(src, offset, n1, n2, pairEnd)) {
        ctx.bump('IMIE');
        return ctx.personMask(n1);
      }
      // Homograf z listy wyjątków („PIĄTKA") po roli i imieniu w dopełniaczu to nazwisko („W OBECNOŚCI
      // DŁUŻNIKA JERZEGO PIĄTKA"); wyjątki chronią grafik („PIĄTEK 3 MAJA").
      const hbRole =
        (isFirstNameGenitive(n1) || egoNameGenitive(n1)) &&
        !isFirstNameLike(n2) &&
        capsRoleObliqueBefore(src, offset)
          ? homographBase(n2)
          : null;
      const hb = homographPairBase(n1, n2) ?? hbRole;
      // patron w nazwie: para w dopełniaczu za wyrazem nazwy albo ulicy („UNIWERSYTET ADAMA
      // MICKIEWICZA"); nazwisko w mianowniku („NA ULICY ALEKSANDRA NOWAK") to osoba
      const obliquePair =
        capsObliqueFirst(n1) && (RE_SURNAME_OBLIQUE.test(n2) || /[aeiyąę]$/.test(n2));
      if (
        hb &&
        !capsStreetBefore(src, offset) &&
        !precededByPatron(src, offset) &&
        !(obliquePair && capsNameHeadBefore(src, offset, pairEnd, n1))
      ) {
        ctx.bump('IMIE');
        return ctx.personMask(hb);
      }
      if (
        obliquePair &&
        (capsNameHeadBefore(src, offset, pairEnd, n1) || capsStreetBefore(src, offset))
      )
        return null;
    }
    // Celowo nie capsSurnameConfirmed: tamten odrzuca też jednoczłonowy przymiotnik odmiejscowy
    // i sprawdza NON_SURNAME_ADJ na każdym członie, a tu stoplista dotyczy całego nazwiska.
    if (LEGAL_ENTITY_WORDS.has(n2) || NON_SURNAME_ADJ.has(n2)) return null;
    // Każdy człon potwierdzony, nie którykolwiek: „MARII SKŁODOWSKIEJ-CURIE" w nazwie instytucji
    // przeszłoby przez „skłodowskiej", a „ADAM MIŃSKI-MAZOWIECKI" to miejscowość.
    const parts2 = n2.split('-');
    if (parts2.length > 1 && parts2.some((p) => LEGAL_ENTITY_WORDS.has(p) || isGeoAdjective(p)))
      return null;
    if (!homo1 && !homo2 && !(parts2.every(surnameShaped) && isFirstNameLike(n1))) {
      const key = capsDeclinedPair(src, offset, pairEnd, n1, n2);
      if (!key) return null;
      ctx.bump('IMIE');
      return ctx.personMask(key);
    }
    if (!parts2.every(surnameShaped)) return null;
    if (precededByEponym(src, offset)) return null;
    if (!isFirstNameLike(n1) && !homo1) {
      // pierwszy token to nie imię: maskujemy samo nazwisko, o ile zawiera homoglif
      if (!homo2) return null;
      ctx.bump('IMIE');
      return `${t1}${sep}${ctx.personMask(n2)}`;
    }
    ctx.bump('IMIE');
    return ctx.personMask(n2);
  };
  let out = '';
  let last = 0;
  for (let mm = re.exec(src); mm; mm = re.exec(src)) {
    const [, first, sep, t2] = mm;
    const t1 = first.includes('-') ? hyphenatedCapsGiven(first) : first;
    if (t1 === null) continue;
    let to = mm.index + first.length + sep.length + t2.length;
    const given = obliqueGiven(t1.toLowerCase());
    let from = given ? capsObliqueStart(src, mm.index, last, given.cases) : mm.index;
    const r = decide(t1, sep, t2, from, to);
    if (r === null) continue;
    // drugi człon nazwiska ze spacją („ANNIE KOWALSKIEJ ZAREMBIE"), nie następna komórka tabeli
    if (given) {
      const more = secondCapsSurname(src, to, given.cases, given.feminine);
      if (!src.slice(to, to + more).includes('\t')) to += more;
    }
    // Drugie imię przed parą („Pani ANNA MARIA NOWAK": para „ANNA MARIA" odpada, maskę dostaje
    // „MARIA NOWAK") albo za nią w szyku odwróconym („KOWALSKI JAN PIOTR") wchodzi do maski.
    if (t1 === t1.toUpperCase() && t2 === t2.toUpperCase()) {
      const head = RE_CAPS_GIVEN_BEFORE.exec(src.slice(Math.max(last, from - 24), from));
      if (head && capsGiven(head[1]) && capsGiven(t1)) from -= head[0].length;
      const tail = RE_CAPS_GIVEN_AFTER.exec(src.slice(to, to + 24));
      if (tail && capsGiven(tail[1]) && capsGiven(t2)) to += tail[0].length;
    }
    out += src.slice(last, from) + r;
    last = to;
    re.lastIndex = last;
  }
  if (last) ctx.text = out + src.slice(last);
}

// Nazwisko panieńskie po „z domu"/„z d." stoi w mianowniku. Przymiotnik w przypadku zależnym
// („z domu Ludowego"), narzędnik („z D. Nowakiem") i dopełniacz na „-ii" to inna fraza. Bez „-ów"
// i „-ych" („z domu Wróblów" bywa nazwiskiem rodu) i bez isObliqueSurnameForm („Nowakówna" to mianownik).
const RE_MAIDEN_OBLIQUE = /^.{2,}(?:ego|emu|ej|ym|ii|ji)$|^.{3,}em$|ą$/;
const maidenNotSurname = (w: string): boolean =>
  MAIDEN_NOT_SURNAME.has(w) || RE_MAIDEN_OBLIQUE.test(w);
// Wyraz z wielkiej litery tuż za kandydatem może być dalszym ciągiem nazwy własnej („z domu Ronalda
// McDonalda", „Sue Ryder"), a nie nazwiskiem panieńskim.
const RE_MAIDEN_NAME_CONTINUES = new RegExp(`^ [${PL_UP}][${PL_LO}]`);
// Ciąg nazwy tylko przy takim kształcie: dalszy wyraz w dopełniaczu albo przymiotnik liczby mnogiej
// („Wczasów Dziecięcych"), kandydat w dopełniaczu imienia albo liczby mnogiej, obcy zapis („Sue Ryder").
// Potwierdzone nazwisko i homograf („z domu Mazur Wdowa po Janie") to nazwisko, a za nim następna fraza.
const RE_MAIDEN_NEXT_CONTINUES =
  /(?:ych|ich|ów|ców|ego|iej|ej|er|ey|ay|th|son|ton|ld|ck|ff|ee|oo)$/u;
function maidenNameContinues(sur: string, next: string): boolean {
  const sl = sur.toLowerCase();
  if (isFirstNameGenitive(sl) && !POLISH_FIRST_NAMES.has(sl)) return true;
  if (isConfirmedSurname(sur)) return false;
  return (
    RE_MAIDEN_NEXT_CONTINUES.test(next) || /^(?:Mc|Mac|O')\p{Lu}/u.test(next) || /ów$/u.test(sur)
  );
}
// …chyba że ten wyraz to już następne pole spłaszczonego formularza albo zdania: skrót z kropką
// („Zam."), etykieta z dwukropkiem („Imię ojca:"), imiesłów („Legitymująca się", „Przyjęta") albo
// czasownik przeszły z wielkiej litery w tekście bez kropek („Zamieszkała w Radomiu").
const RE_MAIDEN_NEXT_FIELD = new RegExp(
  `^ (?:[${PL_UP}][${PL_LO}]{0,3}\\.(?![${PL_LO}${PL_UP}])|[${PL_UP}][${PL_LO}]*(?:[ \\t]+[${PL_LO}]+){0,2}[ \\t]*:|[${PL_UP}][${PL_LO}]+(?:ąc(?:a|y|e)|[${PL_LO}]{3}ła|[${PL_LO}](?:an|on|ęt|it|yt)[aey])(?![${PL_LO}])|Zmarł[ay]?(?![${PL_LO}]))`,
);
// MAIDEN_D_SENTINEL stoi przy samym skrócie „Z D.", więc maska innej osoby („Rozmowa Jana Kowalskiego
// z D. Nowakiem") dalej wciąga inicjał.
// Nazwisko panieńskie za maską osoby („EWELINA KRAWCZYK Z D. MAJEWSKA"). Para jest już maską, więc
// reguła par z „z domu" jej nie widzi. Po masce „z domu" to jawna kotwica: Titlecase przechodzi po
// stopliście instytucji, wersaliki muszą być potwierdzone („JAN KOWALSKI Z DOMU WYSZEDŁ RANO" to zdanie).
// „domu" tylko małymi albo wielkimi literami: „z Domu Pomocy Społecznej" to instytucja.
// Odstęp przed „z" to „(?:[ \t]*[,(])?[ \t\n]*": ten sam język co „[ \t]*[,(]?[ \t\n]*", ale bez
// dwóch kwantyfikatorów spacji tuż po sobie, które długi ciąg spacji za maską dzieliły na
// wszystkie sposoby (czas kwadratowy).
const RE_MAIDEN_AFTER_MASK = new RegExp(
  `(${PERSON_MASK_SRC})((?:[ \\t]*[,(])?[ \\t\\n]*[Zz][ \\t\\n]+(?:domu|DOMU|d\\.|D\\.)[ \\t]+)` +
    `([${PL_UP}][${PL_LO}]+(?:-[${PL_UP}][${PL_LO}]+)?|[${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)(?![${NM_BOUND}0-9-])`,
  'g',
);
export function passPersonMaidenAfterMask(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(
    RE_MAIDEN_AFTER_MASK,
    (m, mask: string, mid: string, sur: string, offset: number, str: string) => {
      const parts = sur.toLowerCase().split('-');
      // dopełniacz nazwiska przymiotnikowego wersalikami ze słownika („z domu KOWALSKIEJ") to też
      // nazwisko panieńskie; Titlecase w dopełniaczu („z domu Ludowego") dalej bywa inną frazą
      const capsGenSurname = (p: string): boolean =>
        sur === sur.toUpperCase() && /(?:sk|ck|dzk)iej$/.test(p) && !!surnameBase(p);
      if (
        parts.some(
          (p) =>
            LEGAL_ENTITY_WORDS.has(p) ||
            ROLE_WORDS.has(p) ||
            TITLE_WORDS.has(p) ||
            NON_SURNAME_ADJ.has(p) ||
            (maidenNotSurname(p) && !capsGenSurname(p)),
        )
      )
        return m;
      if (sur === sur.toUpperCase() && !parts.some(isConfirmedSurname)) return m;
      // …chyba że dalej stoi imię: szyk „Kowalska z d. Sikora Anna"
      const after = str.slice(offset + m.length, offset + m.length + 40);
      const nextWord = /^ (\S+)/.exec(after)?.[1].replace(/[.,;:)]+$/, '') ?? '';
      if (
        sur !== sur.toUpperCase() &&
        RE_MAIDEN_NAME_CONTINUES.test(after) &&
        !RE_MAIDEN_NEXT_FIELD.test(after) &&
        !isFirstNameLike(nextWord) &&
        maidenNameContinues(sur, nextWord)
      )
        return m;
      ctx.bump('IMIE');
      return `${mask}${mid.replace(/D(?=\.[ \t]+$)/, MAIDEN_D_SENTINEL)}${ctx.personMask(sur)}`;
    },
  );
}

// Homoglif OCR wewnątrz słowa kapitalizowanego („Jan KowaIski": wielkie I zamiast l).
const RE_OCR_MIX = new RegExp(
  `(?<![${PL_UP}${PL_LO}0-9-])(?:(${CAP_WORD})([ \\t]+))?(${OCR_MIX_WORD})(?![${PL_UP}${PL_LO}0-9-])`,
  'g',
);
export function passPersonOcrMix(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(
    RE_OCR_MIX,
    (m, w1: string | undefined, sep: string | undefined, w2: string) => {
      const n2 =
        w2[0].toLowerCase() + w2.slice(1).replace(/[I1]/g, 'l').replace(/0/g, 'o').toLowerCase();
      if (!surnameShaped(n2)) return m;
      ctx.bump('IMIE');
      // znane imię przed nazwiskiem wchodzi do maski, inny wyraz („Firma") zostaje
      if (w1 && isFirstNameLike(w1)) return ctx.personMask(n2);
      return `${w1 ? `${w1}${sep}` : ''}${ctx.personMask(n2)}`;
    },
  );
}

// Komórka „NAZWISKO Imię” w kolumnie osób tabeli TAB („5⇥MUC Weronika⇥[PESEL]”): krótkie nazwisko
// wersalikami wygląda jak skrót, więc rozstrzyga kolumna, w której inne wiersze mają już maskę osoby.
const RE_CAPS_SURNAME_GIVEN_CELL = new RegExp(
  `^([ ]*)([${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?)[ ]+([${PL_UP}][${PL_LO}]+)([ ]*)$`,
);
const RE_PERSON_MASK_CELL = new RegExp(`^[ ]*(?:${PERSON_MASK_SRC})[ ]*$`);
// Skróty urzędów i jednostek publicznych przed nazwą miejscowości („PUP Jarosław”, „MOPS Bogdanka”):
// jednostka w wykazie obok osób, nie „NAZWISKO Imię”.
const PUBLIC_UNIT_ACRONYMS = new Set(
  'pup mup wup mops gops mops mgops pcpr rops ops cuw ug um sp zs zsp zus krus us nfz pfron arimr kowr gddkia zdp zdw zgk zgm pgk mpk zoz spzoz osp kgw pinb psse wios rdos'.split(
    ' ',
  ),
);
export function passPersonTsvSurnameCell(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !ctx.text.includes('\t')) return;
  const lines = ctx.text.split('\n');
  const rows = lines.map((l) => (l.includes('\t') ? l.replace(/\r$/, '').split('\t') : null));
  const personCols = new Map<number, number>();
  for (const r of rows) {
    r?.forEach((c, i) => {
      if (RE_PERSON_MASK_CELL.test(c)) personCols.set(i, (personCols.get(i) ?? 0) + 1);
    });
  }
  if (!personCols.size) return;
  let changed = false;
  rows.forEach((r, li) => {
    if (!r) return;
    let rowChanged = false;
    r.forEach((c, i) => {
      if (!personCols.get(i)) return;
      const m = RE_CAPS_SURNAME_GIVEN_CELL.exec(c);
      if (
        !m ||
        !isFirstNameLike(m[3]) ||
        NOUN_LIKE_FIRST_NAMES.has(m[3].toLowerCase()) ||
        POLISH_CITIES.has(m[3].toLowerCase()) ||
        PUBLIC_UNIT_ACRONYMS.has(m[2].toLowerCase()) ||
        LEGAL_ENTITY_WORDS.has(m[2].toLowerCase()) ||
        ROLE_WORDS.has(m[2].toLowerCase())
      )
        return;
      ctx.bump('IMIE');
      r[i] = `${m[1]}${ctx.personMask(m[2])}${m[4]}`;
      rowChanged = true;
    });
    if (rowChanged) {
      lines[li] = r.join('\t') + (lines[li].endsWith('\r') ? '\r' : '');
      changed = true;
    }
  });
  if (changed) ctx.text = lines.join('\n');
}
