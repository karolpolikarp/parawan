// Przebiegi osobowe z kotwicą: „Pan/Pani” i rola, self-ID, inicjał, tytuł przed homografem, obce imię
// z łącznikiem oraz samodzielne nazwisko ze słownika albo z morfologii.
import {
  COMMON_NOUN_LOOKALIKES,
  DIMINUTIVE_LOOKALIKES,
  homographBase,
  isCompoundAdjective,
  isConfirmedSurname,
  isGeoAdjective,
  looksLikeSurname,
  NON_SURNAME_ADJ,
  normalizeSurnameKey,
  surnameBase,
  surnameShaped,
} from '../surnames.js';
import {
  CAP_WORD,
  NM_BOUND,
  NM_LO,
  NM_UP,
  PERSON_MASK_SRC,
  PL_LO,
  PL_UP,
  PRECEDED_BY_CAP,
} from '../charset.js';
import { JSON_ESC_PUA_EOL, type RedactCtx, VI_GIVEN_SENTINEL } from '../context.js';
import {
  FORM_LABEL_WORDS,
  isEmptyFormValue,
  RE_STATE_TREASURY_VALUE,
  TAB_ROLE_LABELS,
} from '../dict/forms.js';
import { TAB_HEADER_WORDS, TABLE_GENERIC_HEADERS, TABLE_HEADER_WORDS } from '../dict/headers.js';
import {
  COLLIDING_NAME_FORMS,
  FOREIGN_GIVEN_NAMES,
  isDiminutiveName,
  isFirstNameGenitive,
  isFirstNameLike,
  NOUN_LIKE_FIRST_NAMES,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import { POLISH_CITIES } from '../dict/places.js';
import {
  afterNonPersonContext,
  isObliqueSurnameForm,
  precededByAdminLabel,
  precededByEponym,
  RE_INSTITUTION_WORD,
  STREET_RANK,
} from '../guards/eponyms.js';
import {
  DOT_CHAIN,
  dotChainKind,
  HOMOGRAPH_PAIR_EXCL,
  INITIAL_START,
  isHonorificP,
  personListItemAt,
  personListItems,
  RE_PAST_VERB_AFTER,
  RE_SAINT_WORD_BEFORE,
} from '../guards/person-context.js';
import {
  isOfficeAdjOblique,
  LEGAL_ENTITY_WORDS,
  RE_FOLLOWED_BY_PARK,
  ROLE_COMPLEMENT_GEN,
  ROLE_HOMOGRAPH_OBLIQUE,
  ROLE_WORDS,
  TITLE_WORDS,
} from '../guards/roles.js';
import {
  RE_FOREIGN_BRAND_WORD,
  RE_FOREIGN_TAIL_START,
  RE_NON_PL_LETTER,
  RE_PL_OBLIQUE_ENDING,
  RE_SLAVIC_TAIL_START,
  RE_SOLO_DICT,
  RE_SOLO_MORPH,
} from '../person-patterns.js';
import { splitWords } from '../util.js';
import { firstNameLemmas } from './person-propagate.js';
import { RE_FUNCTION_WORD_START } from './health.js';

const isNonPersonWord = (l: string): boolean =>
  LEGAL_ENTITY_WORDS.has(l) || NON_SURNAME_ADJ.has(l) || TITLE_WORDS.has(l) || ROLE_WORDS.has(l);

/** Dzieli kandydata na wyrazy (parzyste indeksy `parts`) i odstępy; `s` to pierwszy wyraz po wiodących rolach i tytułach („Pan Dyrektor Kowalski” zachowuje „Dyrektor”). */
function splitAfterRoles(name: string): { parts: string[]; words: string[]; s: number } {
  const { parts, words } = splitWords(name);
  let s = 0;
  while (
    s < words.length &&
    (ROLE_WORDS.has(words[s].toLowerCase()) || TITLE_WORDS.has(words[s].toLowerCase()))
  ) {
    // homograf nazwiska za inną rolą to nazwisko („z Panem Prezesem Marszałkiem”)
    if (s > 0 && ROLE_HOMOGRAPH_OBLIQUE.has(words[s].toLowerCase())) break;
    s++;
  }
  return { parts, words, s };
}

// Dopełniacz urzędu wprost we wzorcu (wielka litera), żeby „Pan Pan Pan…” czy „Pan Jan Kowalski”
// odpadały bez funkcji zwrotnej. Jeden lub dwa wyrazy urzędu („Pani Kierownik Działu Kadr Gzowska”).
const ROLE_COMPLEMENT_CAP = [...ROLE_COMPLEMENT_GEN]
  .map((w) => w[0].toUpperCase() + w.slice(1))
  .join('|');
const RE_PAN_ROLE_COMPLEMENT_SURNAME = new RegExp(
  `\\b([Pp]an(?:i|a|u|em|ią)?[ \\t]+)(${CAP_WORD})([ \\t]+(?:${ROLE_COMPLEMENT_CAP})(?:[ \\t]+(?:${ROLE_COMPLEMENT_CAP}))?[ \\t]+)` +
    `(${CAP_WORD})(?![${NM_BOUND}])`,
  'g',
);
const RE_FACILITY_GEN_MID =
  /(?<!\p{L})(?:Szpitala|Szkoły|Instytutu|Liceum|Przedszkola|Ośrodka|Zespołu|Uniwersytetu)[ \t]+$/u;
/**
 * „Pan/Pani” + rola + dopełniacz urzędu + nazwisko („Pan Komendant Policji Lisiecki”). Musi biec przed
 * parami, które wzięłyby „Policji Lisiecki” za imię i nazwisko. Rola i urząd zostają w tekście.
 */
export function passPersonRoleComplement(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(
    RE_PAN_ROLE_COMPLEMENT_SURNAME,
    (m, kw: string, role: string, mid: string, sur: string) => {
      const rl = role.toLowerCase();
      if (!ROLE_WORDS.has(rl) && !TITLE_WORDS.has(rl)) return m;
      const sl = sur.toLowerCase();
      if (
        LEGAL_ENTITY_WORDS.has(sl) ||
        ROLE_COMPLEMENT_GEN.has(sl) ||
        ROLE_WORDS.has(sl) ||
        isGeoAdjective(sl)
      )
        return m;
      // nazwisko dwuczłonowe („Kowalska-Nowak”) rozstrzyga każdy z członów osobno
      if (
        !isConfirmedSurname(sl) &&
        !(
          sl.includes('-') &&
          sl.split('-').every((p) => p.length > 1) &&
          sl.split('-').some(isConfirmedSurname)
        )
      )
        return m;
      // „Pani Wójt Gminy Kalisz”: nazwa miejscowości, nie nazwisko
      if (
        /(?<!\p{L})(?:miasta|miast|wsi|gminy|dzielnicy)[ \t]/iu.test(mid) &&
        POLISH_CITIES.has(sl)
      )
        return m;
      // Po „Pan/Pani” w mianowniku nazwisko adresata też stoi w mianowniku; męska forma zależna to nazwa
      // placówki albo jej patron („Pani Dyrektor Szpitala Grochowskiego”).
      if (/^[Pp]ani?[ \t]/.test(kw) && isObliqueSurnameForm(sl) && !/(?:ej|ą|ę)$/.test(sl))
        return m;
      // W formie zależnej („Do Pana Dyrektora Szpitala Bielańskiego”) nazwisko też byłoby -skiego, więc
      // nazwa placówki tylko po jej rodzaju i dla przymiotnika spoza słownika nazwisk.
      if (
        /^[Pp]an(?:a|u|em|ią)[ \t]/.test(kw) &&
        RE_FACILITY_GEN_MID.test(mid) &&
        /(?:sk|ck|dzk)iego$/.test(sl) &&
        !surnameBase(sl)
      )
        return m;
      ctx.bump('IMIE');
      return `${kw}${role}${mid}${ctx.personMask(sur)}`;
    },
  );
}

// Człon środkowy imienia wietnamskiego za nazwiskiem rodowym: „Nguyễn Văn Hùng”, „Trần Thị Mai”.
const VI_MIDDLE_NAMES = new Set<string>(
  'văn thị đức hữu ngọc quang van thi duc huu ngoc'.split(' '),
);
// Częste imiona węgierskie i czeskie bez diakrytyki (słownik ma imiona polskie).
const CE_GIVEN_NAMES_FOLDED = new Set<string>(
  'laszlo istvan janos gyorgy zoltan ferenc sandor tamas gabor imre lajos attila eva katalin zsuzsanna erzsebet ilona jiri petr tomas pavel jana'.split(
    ' ',
  ),
);
/** Czy wyraz za wyzwalaczem „Pan/Pani” to imię, także obce i z diakrytyką („Éva”, „László”). */
function triggerGivenName(w: string): boolean {
  if (isFirstNameLike(w)) return true;
  const f = w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return (
    FOREIGN_GIVEN_NAMES.has(f) ||
    CE_GIVEN_NAMES_FOLDED.has(f) ||
    POLISH_FIRST_NAMES.has(f.replace(/v/g, 'w'))
  );
}
const RE_SACRED_NAME =
  /^(?:bóg|boga|bogu|bogiem|jezus|jezusa|jezusowi|jezusem|chrystus|chrystusa|chrystusowi|chrystusem)$/;
const RE_VI_GIVEN_TAIL = new RegExp(
  `${VI_GIVEN_SENTINEL}(?:[ \\t]+[${NM_UP}][${NM_LO}]{1,6}(?![${NM_BOUND}-]))?`,
  'g',
);
const RE_LABEL_TRIGGER = /^(?:[Ii]mi[eę] i nazwisko|[Nn]azwisko:)$/;
const NAME_TRIGGER_KW =
  `[Nn]azywam się|[Mm]am na imię|[Ii]mię i nazwisko|[Ii]mie i nazwisko|[Nn]azwisko:|` +
  `[Pp]anowie|[Pp]anami|[Pp]anom|[Pp]anów|[Pp]anem|[Pp]ana|[Pp]anią|[Pp]aniom|[Pp]anu|[Pp]ani|[Pp]an`;
const RE_NAME_TRIGGER = new RegExp(
  `\\b(${NAME_TRIGGER_KW})([ \\t:]+)(${CAP_WORD}(?:[ \\t]+${CAP_WORD})?)(?![${NM_BOUND}])`,
  'g',
);
// Nazwisko wersalikami, także dwuczłonowe („NOWAK”, „NOWAK-KOWALSKA”).
const CAPS_SURNAME = `[${PL_UP}]{2,}(?:-[${PL_UP}]{2,})?`;
// Wyzwalacz, imię albo dwa (też za rolą), inicjał drugiego imienia i nazwisko („Pan Jan K. Nowak”, „Pani
// Dyrektor Anna M. KOWALSKA”). Kandydat wyzwalacza ma najwyżej dwa wyrazy i kończy się przed inicjałem,
// więc brał samo imię jako osobną osobę. Odstępy wewnątrz osoby to pojedyncze spacje: tabulator albo
// kilka spacji to granica kolumny. Wołacz „Panie” tylko tutaj, resztę zwrotu bierze passPersonVocative.
const RE_TRIGGER_GIVEN_INITIAL = new RegExp(
  `\\b(${NAME_TRIGGER_KW}|[Pp]anie)([ \\t:]+)((?:${CAP_WORD} ){1,3})([${PL_UP}]\\. )` +
    `(${CAP_WORD}|${CAPS_SURNAME})(?![${NM_BOUND}\\d-])`,
  'g',
);
/** Nazwa kolumny tabeli osobowej („Telefon”, „Stanowisko”, „Uwagi”). */
const isColumnName = (w: string): boolean => {
  const l = w.toLowerCase();
  return TAB_HEADER_WORDS.has(l) || TABLE_HEADER_WORDS.has(l) || TABLE_GENERIC_HEADERS.has(l);
};
/**
 * Wyraz spoza słownika imion jako jedyne imię między wyzwalaczem a inicjałem („Pani Eleonory B.
 * Wierzbickiej”). RE_NAME_TRIGGER niżej i tak bierze go za osobę, a za inicjałem stoi potwierdzone
 * nazwisko, więc to imię tej samej osoby, nie druga osoba z osobną maską. Odpadają wyrazy, których
 * wyzwalacz nie bierze za osobę (podmiot, urząd, przymiotnik, imię sakralne, nazwa kolumny), oraz
 * nazwiska i miejscowości: dwa nazwiska obok siebie zostają dwiema osobami, jak dotąd. `role` to wyraz
 * roli tuż przed wyrazem, gdy splitAfterRoles ją zdjął: za rolą odpada też, jak w RE_NAME_TRIGGER,
 * przymiotnik funkcji w dowolnym przypadku („Pani Dyrektor Finansowa”, „Panu Dyrektorowi Finansowemu”,
 * „Pan Komendant Powiatowy”). Złożenia („Kujawsko-Pomorski”) odpadają na łączniku.
 */
function unknownGivenAfterTrigger(w: string, role: string | undefined): boolean {
  const l = w.toLowerCase();
  if (role !== undefined && isOfficeAdjOblique(w, role)) return false;
  return !(
    l.includes('-') ||
    isNonPersonWord(l) ||
    ROLE_COMPLEMENT_GEN.has(l) ||
    RE_SACRED_NAME.test(l) ||
    isGeoAdjective(l) ||
    POLISH_CITIES.has(l) ||
    FORM_LABEL_WORDS.has(l) ||
    isColumnName(w) ||
    RE_NON_PL_LETTER.test(w) ||
    surnameShaped(w) ||
    !!homographBase(w) ||
    !!surnameBase(l)
  );
}
const isLabelWord = (w: string): boolean =>
  isColumnName(w) || FORM_LABEL_WORDS.has(w.toLowerCase());
// Nazwa kolumny w wierszu nagłówka: zaczyna się literą, bez dwukropka i nawiasu maski („Diagnoza (ICD-10)”).
const RE_HEADER_ROW_CELL = /^\p{L}[^:[\]]{0,79}$/u;
const RE_COLUMN_PERSON_MASK = new RegExp(`^(?:${PERSON_MASK_SRC})$`, 'u');
// Dwa do czterech wyrazów z wielkiej litery: imię i nazwisko w komórce, także spoza słowników.
const RE_COLUMN_NAME_SHAPE = /^\p{Lu}[\p{L}'’.-]*(?: +\p{Lu}[\p{L}'’.-]*){1,3}$/u;
const HEADER_SCAN_ROWS = 50;
// Dłuższy wiersz to nie nagłówek; granica trzyma też czas liniowy przy etykiecie powtórzonej w wierszu.
const HEADER_ROW_MAX = 1000;
/**
 * Czy wiersz z komórką „Imię i nazwisko” (początek na pozycji `at`) to nagłówek tabeli? Przesądza budowa:
 * same nazwy kolumn w wierszu, a pod nim, w tej samej kolumnie i przy tej samej liczbie komórek, osoba
 * (maska z przebiegu tabel albo imię lub nazwisko ze słownika). W formularzu „Imię i nazwisko⇥Grzęda” pod
 * etykietą stoi kolejna etykieta („Adres”), więc wartość dalej jest zakrywana.
 */
function personHeaderRow(t: string, at: number): boolean {
  const from0 = Math.max(0, at - HEADER_ROW_MAX);
  const start = from0 + t.slice(from0, at).lastIndexOf('\n') + 1;
  const len = t.slice(start, start + HEADER_ROW_MAX).indexOf('\n');
  if (len === -1) return false;
  let end = start + len;
  const row = t.slice(start, end);
  // Pojedynczy tabulator zachowuje puste komórki; kilka tabulatorów bywa samym wyrównaniem.
  const seps = row.includes('\t') ? [/\t/, /\t+/] : [/ {2,}/];
  // Odstępy na brzegach są częścią układu tylko przy tabulatorach (pusta komórka).
  const trim = (l: string): string => (row.includes('\t') ? l.replace(/\r$/, '') : l.trim());
  const heads = seps.map((re) => trim(row).split(re));
  const col = heads.map((h) => h.findIndex((c) => /^imi[eę] i nazwisko$/i.test(c.trim())));
  const ok = heads.map(
    (h, i) => col[i] >= 0 && h.every((c) => !c.trim() || RE_HEADER_ROW_CELL.test(c.trim())),
  );
  if (!ok.includes(true)) return false;
  for (let n = 0; n < HEADER_SCAN_ROWS && end < t.length; n++) {
    const from = end + 1;
    end = t.indexOf('\n', from);
    if (end === -1) end = t.length;
    const line = trim(t.slice(from, end));
    if (!line.trim()) return false;
    for (let i = 0; i < seps.length; i++) {
      if (!ok[i]) continue;
      const cells = line.split(seps[i]);
      if (cells.length !== heads[i].length) continue;
      const c = cells[col[i]].trim();
      if (!c) continue;
      if (RE_COLUMN_PERSON_MASK.test(c)) return true;
      const words = c.split(/ +/);
      // jeden wyraz, wyraz małą literą albo nazwa pola to etykieta kolejnego wiersza formularza
      if (!RE_COLUMN_NAME_SHAPE.test(c) || words.some((w) => isLabelWord(w))) return false;
      if (words.some((w) => isFirstNameLike(w) || isConfirmedSurname(w))) return true;
    }
  }
  return false;
}
/** Wyzwalacze kontekstu („Pan”, „Nazwisko:”) łapią nazwiska spoza słownika („Pan Habdank-Wojewódzki”). */
export function passPersonTrigger(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  // „Pan Jan K. Nowak”: cała osoba pod jedną maską z kluczem nazwiska. Nazwisko musi przejść tę samą
  // bramkę co „K. Nowak” w passPersonInitial albo sprawdzenie po członach (wersaliki, złożenie); inaczej
  // wyraz za inicjałem bywa początkiem następnego zdania („Pan Jan K. Następnie …”) i zostaje jak dotąd.
  // Forma imienia, która jest też wyrazem („Pana Marka K. Nowaka”), za „Pan/Pani” to imię; imię
  // dwuczłonowe („Pan Jan-Paweł K. Nowak”) sprawdzane po członach.
  const givenAfterTrigger = (w: string): boolean =>
    w.split('-').every(triggerGivenName) || COLLIDING_NAME_FORMS.has(w.toLowerCase());
  ctx.text = ctx.text.replace(
    RE_TRIGGER_GIVEN_INITIAL,
    (m, kw: string, sep: string, pre: string, ini: string, sur: string, offset: number) => {
      const { parts, words, s } = splitAfterRoles(pre.trimEnd());
      const given = words.slice(s);
      if (!given.length || given.length > 2) return m;
      if (
        !given.every(givenAfterTrigger) &&
        !(
          given.length === 1 && unknownGivenAfterTrigger(given[0], s > 0 ? words[s - 1] : undefined)
        )
      )
        return m;
      const iniAt = offset + m.length - sur.length - ini.length;
      if (!initialAnchorsSurname(ctx, sur, iniAt) && !surnameByParts(sur, false)) return m;
      ctx.bump('IMIE');
      return `${kw}${sep}${parts.slice(0, 2 * s).join('')}${ctx.personMask(sur)}`;
    },
  );
  let viTail = false;
  const onMatch = (
    m: string,
    kw: string,
    sep: string,
    name: string,
    offset: number,
    str: string,
  ): string => {
    if (RE_LABEL_TRIGGER.test(kw)) {
      // Etykieta w wierszu tabeli TSV („Imię i nazwisko⇥Lokal⇥Telefon”): za nią stoi nagłówek sąsiedniej
      // kolumny albo wartość tylko w pierwszej komórce. Tabulator w kandydacie to granica kolumny.
      const w0 = name.split(/[ \t]/)[0].toLowerCase();
      // Tak samo w tabeli wyrównanej spacjami („Imię i nazwisko    Telefon       Uwagi”): granicą kolumny są
      // co najmniej dwie spacje bez dwukropka.
      const column = sep.includes('\t') || (!sep.includes(':') && / {2}/.test(sep));
      if (column && (FORM_LABEL_WORDS.has(w0) || TABLE_HEADER_WORDS.has(w0))) return m;
      // Sąsiednia kolumna o nazwie spoza słownika („Imię i nazwisko⇥Diagnoza⇥Stopień”). Imię albo nazwisko
      // ze słownika i dwa wyrazy z wielkiej litery w komórce („Bożydar Grzęda”) zostają pod maską także
      // w wierszu, który wygląda na nagłówek.
      const cell = name.split(/\t| {2,}/)[0];
      if (
        column &&
        !sep.includes(':') &&
        !cell.includes(' ') &&
        !isFirstNameLike(cell) &&
        !isConfirmedSurname(cell) &&
        personHeaderRow(str, offset)
      )
        return m;
      // Kandydat sięga przez granicę kolumny nagłówka („Stanowisko    Telefon”): tylko pierwsza komórka.
      // Dwie spacje wewnątrz wartości pola („Bożydar  Grzęda”, wyrównanie z PDF-a) to nie granica kolumny,
      // gdy za nimi nie stoi nazwa kolumny.
      const gap = column ? / {2,}/.exec(name) : null;
      if (gap && isColumnName(name.slice(gap.index + gap[0].length).split(/[ \t]/)[0]))
        return (
          onMatch(
            m.slice(0, m.length - name.length + gap.index),
            kw,
            sep,
            name.slice(0, gap.index),
            offset,
            str,
          ) + name.slice(gap.index)
        );
      const tab = name.indexOf('\t');
      if (tab > 0)
        return (
          onMatch(
            m.slice(0, m.length - name.length + tab),
            kw,
            sep,
            name.slice(0, tab),
            offset,
            str,
          ) + name.slice(tab)
        );
      // wypełniacz wykazu albo szablonu („Nazwisko: Wakat”)
      if (isEmptyFormValue(name.trim())) return m;
      // Skarb Państwa pod etykietą nazwiska („Nazwisko: Skarb Państwa”) to osoba prawna
      if (RE_STATE_TREASURY_VALUE.test(name.trim())) return m;
    }
    const { parts, words, s } = splitAfterRoles(name);
    if (s >= words.length) return m;
    // Obcy wyraz z polską końcówką narzędnika po mianowniku „pan/pani” to dopełnienie, nie nazwisko
    // („Czy jeździ pan Škodą?”). Odcinamy go; gdy nic nie zostaje, to nie osoba.
    let tail = '';
    const lastWord = words[words.length - 1];
    if (
      /^[Pp]ani?$/.test(kw) &&
      RE_NON_PL_LETTER.test(lastWord) &&
      /(?:ą|em|ami)$/.test(lastWord)
    ) {
      if (words.length - s === 1) return m;
      tail = parts.splice(-2).join('');
      words.pop();
    }
    // Marka z listy albo obcy wyraz w przypadku zależnym za potwierdzonym nazwiskiem nie należy do maski
    // ani klucza pseudonimu („Pan Nowak Škodę sprzedał”). Obcy wyraz w mianowniku to imię w szyku
    // „Nazwisko Imię” („Pan Nowak Bjørn”) i zostaje w masce.
    if (
      !tail &&
      words.length - s === 2 &&
      RE_NON_PL_LETTER.test(lastWord) &&
      !triggerGivenName(lastWord) &&
      (RE_FOREIGN_BRAND_WORD.test(lastWord) || RE_PL_OBLIQUE_ENDING.test(lastWord))
    ) {
      const w0 = words[s];
      if (isConfirmedSurname(w0)) {
        tail = parts.splice(-2).join('');
        words.pop();
      }
    }
    // Kluczem pseudonimu jest nazwisko, więc w szyku „Nazwisko Imię” („Pan Nagy László”) i przy członie
    // wietnamskim („Pan Nguyễn Văn Hùng”) pierwszy wyraz; samo „Pan Nagy” dostaje wtedy ten sam pseudonim.
    let keyWord = words[words.length - 1];
    let viGiven = '';
    if (words.length - s === 2) {
      const [w0, w1] = [words[s], words[s + 1]];
      if (VI_MIDDLE_NAMES.has(w1.toLowerCase())) {
        keyWord = w0;
        // imię za członem środkowym stoi poza kandydatem (najwyżej dwa wyrazy); zdejmuje je RE_VI_GIVEN_TAIL za znacznikiem
        viGiven = VI_GIVEN_SENTINEL;
        viTail = true;
      } else if (triggerGivenName(w1) && !triggerGivenName(w0)) keyWord = w0;
      else if (RE_NON_PL_LETTER.test(w1) && !RE_NON_PL_LETTER.test(w0) && surnameShaped(w0))
        keyWord = w0;
    }
    const surname = words[words.length - 1];
    const sl = surname.toLowerCase();
    // „Pan Wojewoda Mazowiecki”, „Pani Sąd”: przymiotnik geo albo encja to nie nazwisko; po pominiętej roli
    // także złożenie („Pan Wojewoda Kujawsko-Pomorski”). Sam przymiotnik -ski/-cki tuż po „Pan/Pani” to
    // już nazwisko, bo bez roli nie ma czego określać.
    if (LEGAL_ENTITY_WORDS.has(words[s].toLowerCase())) return m;
    if (NON_SURNAME_ADJ.has(sl) && !(s === 0 && words.length === 1 && /(?:sk|ck|dzk)i$/.test(sl)))
      return m;
    if (s > 0 && isCompoundAdjective(sl)) return m;
    // przymiotnik urzędu w odmianie za rolą („z Panem Wojewodą Mazowieckim”, „Panu Dyrektorowi Finansowemu”)
    if (s > 0 && isOfficeAdjOblique(words[s], words[s - 1])) return m;
    // dopełniacz urzędu albo imię sakralne w kandydacie („Pani Minister Zdrowia”, „do Pana Boga”)
    if (words.slice(s).some((w) => ROLE_COMPLEMENT_GEN.has(w.toLowerCase()))) {
      // nazwisko za imieniem sakralnym to podmiot zdania („Do Pana Boga Gzik się modlił”): maska tylko na nim
      const w0 = words[s].toLowerCase();
      const w1 = words[s + 1];
      const w1l = w1?.toLowerCase() ?? '';
      if (
        words.length - s === 2 &&
        RE_SACRED_NAME.test(w0) &&
        !tail &&
        !ROLE_COMPLEMENT_GEN.has(w1l) &&
        !LEGAL_ENTITY_WORDS.has(w1l) &&
        !NON_SURNAME_ADJ.has(w1l) &&
        !isFirstNameGenitive(w1l) &&
        // przydomek w dopełniaczu to dalszy ciąg imienia („Pana Jezusa Frasobliwego”)
        !/(?:ego|emu|ym|ej)$/.test(w1l) &&
        (surnameShaped(w1) ||
          RE_PAST_VERB_AFTER.test(str.slice(offset + m.length, offset + m.length + 24)))
      ) {
        ctx.bump('IMIE');
        return `${kw}${sep}${parts.slice(0, 2 * s + 2).join('')}${ctx.personMask(w1)}`;
      }
      return m;
    }
    ctx.bump('IMIE');
    // zachowana rola wraz z odstępem za nią („Pan Dyrektor\tKowalski”: tabulator zostaje)
    return `${kw}${sep}${parts.slice(0, 2 * s).join('')}${ctx.personMask(keyWord)}${viGiven}${tail}`;
  };
  ctx.text = ctx.text.replace(RE_NAME_TRIGGER, onMatch);
  if (viTail) ctx.text = ctx.text.replace(RE_VI_GIVEN_TAIL, '');
}

const STRONG_CAND = `[${PL_UP}${PL_LO}]{2,}(?:-[${PL_UP}${PL_LO}]{2,})?`;
const RE_STRONG_TRIGGER = new RegExp(
  `\\b(nazywam się|mam na imię)([ \\t:]+)(${STRONG_CAND}(?:[ \\t]+${STRONG_CAND}){0,2})(?![${PL_UP}${PL_LO}])`,
  'gi',
);
const RE_STARTS_PL_UP = new RegExp(`^[${PL_UP}]`);
const startsUpper = (w: string): boolean => RE_STARTS_PL_UP.test(w.split('-')[0]);
/**
 * Po „nazywam się”, „mam na imię” zawsze stoi nazwa, więc wielkość liter nie ma znaczenia („nazywam się
 * pamela nowak”). Kandydat musi mieć wielką literę albo potwierdzenie słownikowe. Bez „Pan/Pani”, bo po
 * nich bywa czasownik („Pan był”).
 */
export function passPersonStrongTrigger(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_STRONG_TRIGGER, (m, kw: string, sep: string, name: string) => {
    const { parts, words, s } = splitAfterRoles(name);
    if (s >= words.length) return m;
    const last = words[words.length - 1];
    const ll = last.toLowerCase();
    if (
      LEGAL_ENTITY_WORDS.has(words[s].toLowerCase()) ||
      LEGAL_ENTITY_WORDS.has(ll) ||
      NON_SURNAME_ADJ.has(ll)
    )
      return m;
    const cand = words.slice(s);
    const properCase = cand.some(startsUpper);
    const dictOk = cand.some((w) => isFirstNameLike(w)) || surnameShaped(last);
    if (!properCase && !dictOk) return m;
    ctx.bump('IMIE');
    return `${kw}${sep}${parts.slice(0, 2 * s).join('')}${ctx.personMask(last)}`;
  });
}

/** Samodzielne nazwisko ze słownika najczęstszych nazwisk (z odmianą). */
export function passPersonSoloDict(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_SOLO_DICT, (m, offset: number) => {
    if (LEGAL_ENTITY_WORDS.has(m.toLowerCase())) return m;
    // ogon obcych liter: o nazwisku rozstrzyga polski rdzeń, co najmniej czteroliterowy
    const tailAt = m.search(RE_FOREIGN_TAIL_START);
    if (tailAt !== -1) {
      if (
        tailAt < 4 ||
        !RE_SLAVIC_TAIL_START.test(m.slice(tailAt)) ||
        !surnameBase(m.slice(0, tailAt))
      )
        return m;
    } else if (!surnameBase(m)) return m;
    // „choroba Kowalskiego”, „ulica Kwiatkowska”, „im. Mickiewicza”: kontekst nie-osobowy
    if (precededByEponym(ctx.text, offset)) return m;
    if (precededByAdminLabel(ctx.text, offset)) return m; // „Powiat: …”, „Gmina: …”
    if (afterNonPersonContext(ctx.text, offset, m, ctx.maskedSurnames)) return m;
    if (placeLocativeAfterW(ctx, m, offset) || placeDateLineAt(ctx, m, offset)) return m;
    ctx.bump('IMIE');
    return ctx.personMask(m);
  });
}

// Data za przecinkiem w wierszu miejsca i daty pisma („Mielnik, 18 sierpnia 2026 r.”, „Mielnik, dnia
// 3.02.2026”): słownie, cyframi z kropką, łącznikiem albo ukośnikiem.
const RE_DATE_AFTER_PLACE =
  /^,[ \t]*(?:dnia[ \t]+|dn\.[ \t]*)?\d{1,2}(?:[ \t]+\p{Ll}{3,}|[ \t]*[./-][ \t]*\d{1,2}[ \t]*[./-])[ \t]*\d{4}/u;
const RE_LINE_START_BEFORE = /(?:^|\n)[ \t]*$/u;
// Kod pocztowy tuż przed wyrazem („17-307 Mielnik”): za kodem stoi poczta, nigdy osoba.
const RE_POSTAL_BEFORE = /(?<!\d)\d{2}-\d{3}[ \t]+$/u;
// Miejscowość nazwana w samym piśmie: wyraz za kodem pocztowym albo za „Gmina/Gminy/Gminą” i „Urząd
// Gminy” („17-307 Mielnik”, „Urząd Gminy Mielnik”). Liczone raz na pismo, na oryginalnym wejściu.
const RE_DOC_PLACE =
  /(?:(?<!\d)\d{2}-\d{3}|(?<!\p{L})Gmin(?:a|y|ie|ą))[ \t]+(\p{Lu}\p{Ll}+)(?![\p{L}-])/gu;
const docPlacesMemo = new WeakMap<RedactCtx, Set<string>>();
function docPlaces(ctx: RedactCtx): Set<string> {
  let set = docPlacesMemo.get(ctx);
  if (!set) {
    set = new Set<string>();
    for (const mm of ctx.raw.matchAll(RE_DOC_PLACE)) set.add(mm[1].toLowerCase());
    docPlacesMemo.set(ctx, set);
  }
  return set;
}
/** Czy nazwisko ze słownika (w formie podstawowej) to też miejscowość: ze słownika albo nazwana w piśmie
 *  za kodem pocztowym czy po „Gminy” („Mielnik”, „Rudnik”)? */
function cityBase(ctx: RedactCtx, ml: string): boolean {
  const base = surnameBase(ml) || ml;
  if (POLISH_CITIES.has(ml) || POLISH_CITIES.has(base)) return true;
  const places = docPlaces(ctx);
  return places.has(ml) || places.has(base);
}
/** Czy nazwisko ze słownika stoi na miejscu miejscowości: za kodem pocztowym („17-307 Mielnik”) albo
 *  samo na początku wiersza z przecinkiem i datą, gdy to też miejscowość („Mielnik, 18 sierpnia 2026 r.”)? */
function placeDateLineAt(ctx: RedactCtx, m: string, offset: number): boolean {
  const t = ctx.text;
  const before = t.slice(Math.max(0, offset - 12), offset);
  if (RE_POSTAL_BEFORE.test(before)) return true;
  if (!RE_DATE_AFTER_PLACE.test(t.slice(offset + m.length, offset + m.length + 40))) return false;
  return RE_LINE_START_BEFORE.test(before) && cityBase(ctx, m.toLowerCase());
}
// Przyimek „w/we” tuż przed wyrazem (ta sama linia, same spacje).
const RE_W_BEFORE = /(?<!\p{L})[Ww]e?[ \t]+$/u;
/** Czy nazwisko ze słownika w miejscowniku stoi po „w” jako nazwa miejscowości („Szkoła Podstawowa
 *  w Mielniku”, „Urząd Gminy w Rudniku”)? Tylko gdy forma podstawowa to też miejscowość ze słownika.
 *  Nazwisko osoby rozpoznanej już w piśmie („Pani Anna Rudnik mieszka w Rudniku”) dalej idzie pod maskę:
 *  przy wątpliwości maska. */
function placeLocativeAfterW(ctx: RedactCtx, m: string, offset: number): boolean {
  const ml = m.toLowerCase();
  if (!/(?:ku|iu|ie|cu|dzu)$/u.test(ml) || surnameBase(ml) === ml) return false;
  if (!RE_W_BEFORE.test(ctx.text.slice(Math.max(0, offset - 4), offset))) return false;
  return !ctx.maskedSurnames.has(normalizeSurnameKey(m)) && cityBase(ctx, ml);
}

/** Czy `w2` po kotwicy inicjału to nazwisko (słownik, końcówka, homograf) w kontekście osobowym? */
function initialAnchorsSurname(ctx: RedactCtx, w2: string, offset: number): boolean {
  if (isNonPersonWord(w2.toLowerCase())) return false;
  if (precededByEponym(ctx.text, offset)) return false;
  if (afterNonPersonContext(ctx.text, offset, w2)) return false;
  // nazwisko osoby zakrytej już w piśmie („Tadeusz Lato” … „T. Lato”), także spoza słownika
  return (
    surnameShaped(w2) || !!homographBase(w2) || ctx.maskedSurnames.has(normalizeSurnameKey(w2))
  );
}

// Tanie warunki najpierw (granica i lookahead na „X. ”): lookbehindy o zmiennej długości (początek wiersza,
// koniec zdania) liczą się tylko tam, gdzie stoi inicjał. Początek wiersza to też ucieczka „\n” z JSON-a
// (punkt wyliczenia „A.”). „Sz.” na liście skrótów: „Sz. P. Wilk” to nagłówek listu, nie koniec zdania.
// Skróty tytułów są też w RE_TITLE_BEFORE_DOT (niżej) i w DOT_TITLES (guards/person-context.ts); listy celowo się różnią.
const RE_INITIAL_SURNAME = new RegExp(
  `${INITIAL_START}(?=[${PL_UP}]\\.[ \\t])(?<!(?:^|\\n|\\\\[${JSON_ESC_PUA_EOL}])[ \\t]*)(?<!(?<!\\b(?:[Mm]ec|[Pp]rof|[Dd]r|[Mm]gr|[Ii]nż|hab|[Aa]dw|[Kk]s|płk|gen|kpt|mjr|por|sierż|lek|med|[Ss]ędz|[Ss]z))[.!?][ \\t]+)[${PL_UP}]\\.[ \\t]+(${CAP_WORD})(?![${NM_BOUND}])`,
  'g',
);
const RE_DOT_CHAIN_SURNAME = new RegExp(`${DOT_CHAIN}([ \\t]+)(${CAP_WORD})(?![${NM_BOUND}])`, 'g');
/** Inicjał + nazwisko („A. Baran”). Inicjał to kotwica osobowa, także dla homografu. */
export function passPersonInitial(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_INITIAL_SURNAME, (m, w2: string, offset: number) => {
    if (
      !initialAnchorsSurname(ctx, w2, offset) &&
      !(listSurnameWord(ctx, w2, offset) && personListItemAt(ctx.text, offset, offset + m.length))
    )
      return m;
    ctx.bump('IMIE');
    // „Szanowny P. Kowalski”: „P.” to „Pan”, kotwica jak inicjał, ale zostaje w tekście
    if (isHonorificP(ctx.text, offset))
      return `${m.slice(0, m.length - w2.length)}${ctx.personMask(w2)}`;
    return ctx.personMask(w2);
  });
  // Łańcuch kropkowy przed nazwiskiem („SSO J.M. Wilk”, „P.H.U. Wilk”, „Dr.J. Wilk”): jedyna kotwica homografu.
  ctx.text = ctx.text.replace(
    RE_DOT_CHAIN_SURNAME,
    (m, head: string, ini: string, sep: string, w2: string, offset: number) => {
      const kind = dotChainKind(head, ini);
      if (!kind || !initialAnchorsSurname(ctx, w2, offset)) return m;
      ctx.bump('IMIE');
      const mask = ctx.personMask(w2);
      if (kind === 'absorb') return mask;
      if (kind === 'keepTitle') return `${head}${mask}`;
      return `${head}${ini}.${sep}${mask}`;
    },
  );
  // Szyk „Nazwisko I.” jako cała pozycja listy osób („Obecni: …, Grzęda B., …”).
  if (!/:/.test(ctx.text)) return;
  ctx.text = ctx.text.replace(RE_SURNAME_INITIAL, (m, w1: string, offset: number) => {
    if (
      !listSurnameWord(ctx, w1, offset) ||
      !personListItemAt(ctx.text, offset, offset + m.length) ||
      !surnameInitialListed(ctx.text, offset, w1)
    )
      return m;
    ctx.bump('IMIE');
    // ostatnia pozycja wiersza: kropka inicjału kończy też zdanie i zostaje, jak w innych przebiegach
    const eol = /^[ \t]*(?:\r?\n|$)/.test(ctx.text.slice(offset + m.length, offset + m.length + 4));
    return eol ? `${ctx.personMask(w1)}.` : ctx.personMask(w1);
  });
}
// Pozycja listy „Wyraz X.” albo „Wyraz X” (oznaczenie grupy, klasy, budynku bez kropki).
const RE_LETTER_ITEM = /^(\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?)[ \t]+\p{Lu}(\.?)$/u;
/**
 * Pozytywny sygnał, że „Wyraz X.” na liście to nazwisko z inicjałem, a nie oznaczenie („Grupa A”,
 * „Blok B”, „Oferta C.”): kropka po literze to za mało, bo kończy też zdanie. Lista nie może mieć pozycji
 * z literą bez kropki ani dwa razy tego samego wyrazu („Drużyna A., Drużyna B.”), a sam wyraz musi być
 * nazwiskiem z morfologii albo słownika. Osoba w innej pozycji tej listy nie jest sygnałem dla wyrazu
 * („Grupa A., Kowalski J.”, „Sala A., Kowalski Jan”).
 */
function surnameInitialListed(t: string, offset: number, w1: string): boolean {
  if (!isConfirmedSurname(w1)) return false;
  const heads = new Set<string>();
  for (const it of personListItems(t, offset)) {
    const li = RE_LETTER_ITEM.exec(it);
    if (!li) continue;
    if (!li[2] || heads.has(li[1])) return false;
    heads.add(li[1]);
  }
  return true;
}
const RE_SURNAME_INITIAL = new RegExp(
  `(?<![${NM_BOUND}.-])(${CAP_WORD})[ \\t]+[${PL_UP}]\\.(?![${NM_BOUND}])`,
  'g',
);
/**
 * Wyraz na miejscu nazwiska w pozycji listy osób (inicjał przed nim albo po nim): wyraz z wielkiej litery,
 * który nie jest imieniem, tytułem, zawodem, rolą, nazwą podmiotu, etykietą pola ani miejscowością.
 */
function listSurnameWord(ctx: RedactCtx, w: string, offset: number): boolean {
  const l = w.toLowerCase();
  if (
    !/^\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?$/u.test(w) ||
    isFirstNameLike(w) ||
    isNonPersonWord(l) ||
    RE_FUNCTION_WORD_START.test(w)
  )
    return false;
  if (
    TITLE_WORDS.has(l) ||
    ROLE_WORDS.has(l) ||
    LEGAL_ENTITY_WORDS.has(l) ||
    FORM_LABEL_WORDS.has(l) ||
    POLISH_CITIES.has(l) ||
    isGeoAdjective(l)
  )
    return false;
  return !precededByEponym(ctx.text, offset) && !afterNonPersonContext(ctx.text, offset, w);
}

// Tytuł, zawód prawniczy albo rola procesowa tuż przed nazwiskiem-homografem („dr Mróz”, „adw. Wilk
// wnosi”). Sam homograf nie jest maskowany (wilk, mróz to słowa pospolite), więc kotwicą jest tytuł.
// Gołe „lek.” to też lek, więc tylko z dziedziną („lek. med.”, „lek. dent.”, „lek. stom.”, „lek. wet.”); „p.” nie po liczbie i nie jako „p.o.”.
const RE_HOMOGRAPH_ANCHOR = new RegExp(
  `(?<![\\p{L}\\p{N}.])(?:[Dd]r\\.?(?:[ \\t]+hab\\.)?|[Pp]rof\\.|lek\\.[ \\t]*(?:med|dent|stom|wet)\\.|[Aa]dw\\.|apl\\.[ \\t]+adw\\.|[Mm]ec\\.|r\\.[ \\t]?pr\\.|` +
    `[Pp]rokurator(?:a|owi|em)?|[Ss]ędzi(?:a|ego|emu|ą|ę)|[Śś]wiad(?:ek|ka|kowi|kiem)|[Bb]iegł(?:y|ego|emu|ym|a|ą|ej)|` +
    `[Pp]ełnomocni(?:k|ka|kowi|kiem)|[Oo]brońc(?:a|y|ą|ę)|[Pp]ow(?:ód|oda|odowi|odem|ódka|ódki)|[Pp]ozwan(?:y|ego|emu|ym|a|ej|ą)|` +
    `[Oo]skarżon(?:y|ego|emu|ym|a|ej|ą)|[Mm]ecenas(?:a|owi|em)?|(?<![IVXLC\\d][ \\t]?)p\\.(?!o\\.))[ \\t]+(${CAP_WORD})(?![${NM_BOUND}])`,
  'gu',
);
// Forma prawna (także bez kropek, „FHU/PPHU”), człony nazw firm („Powód Kruk SA”, „Pozwany Wilk Trans”)
// i „z siedzibą”: osoba fizyczna ma „zamieszkały”.
const RE_HOMOGRAPH_FIRM_AFTER =
  /^(?:[ \t]+\p{Lu}[\p{L}-]*){0,3}[ \t]*(?:S\.?A\.|[Ss][Pp]\.[ \t]*(?:z[ \t]*o\.[ \t]*o\.|[jkp]\.|komandytowa|jawna|akcyjna|partnerska)|[Ss]półk\p{L}*|i[ \t]+(?:Wspólnicy|Partnerzy|Syn(?:owie)?)(?!\p{L})|Towarzystw\p{L}*|Ubezpiecze\p{L}*|Logistics|Transport|Group|Holding|Polska(?!\p{L})|SA(?!\p{L})|S\.?C\.|F\.?H\.?U\.?(?!\p{L})|P\.?P\.?H\.?U\.?(?!\p{L})|P\.?H\.?U\.?(?!\p{L})|Trans\p{L}*|Windykacj\p{L}*|Fundusz\p{L}*|Finans\p{L}*|Finance|Capital|Invest\p{L}*|Serwis|Service|Consulting|z[ \t]+siedzibą)/u;
// Skrót patrona („im.”, „ul.”, „al.”, „pl.”, „imienia”) z ewentualnymi tytułami przed kotwicą („im. prof. dr hab. Wilka”).
const RE_PATRON_BEFORE_TITLE = new RegExp(
  `(?<![\\p{L}\\d])(?:(?:im|ul|al|pl)\\.|imienia)(?:[ \\t]+${STREET_RANK})*[ \\t]+$`,
  'iu',
);
export function passPersonHomographAnchor(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_HOMOGRAPH_ANCHOR, (m, w: string, offset: number, t: string) => {
    const hb = homographBase(w);
    if (!hb || HOMOGRAPH_PAIR_EXCL.has(hb) || isFirstNameLike(w)) return m;
    // strona procesowa bywa spółką („Pozwany Wilk Sp. z o.o.”): homograf jest wtedy nazwą firmy
    if (RE_HOMOGRAPH_FIRM_AFTER.test(t.slice(offset + m.length, offset + m.length + 80))) return m;
    // patron instytucji albo ulicy z tytułem („Szpital im. dr. Wilka”) to nie osoba z pisma
    if (RE_PATRON_BEFORE_TITLE.test(t.slice(Math.max(0, offset - 40), offset))) return m;
    ctx.bump('IMIE');
    return `${m.slice(0, m.length - w.length)}${ctx.personMask(hb)}`;
  });
}

// Skrócony tytuł przed nazwiskiem spoza słownika („dr Lipa”, „mgr Kłos”, „p. Wróblowa”, „z p. A. Grzybem”,
// „dr Owsiak-Mróz”). Kotwica jak „Pan/Pani”: po tytule stoi osoba, także z inicjałem i z drugim stopniem
// („dr hab. n. med.”). Tylko małą literą: „Dr Oetker” to marka, a wersalikowy „Dr” obsługują przebiegi obce.
// „p.” nie po liczbie i nie jako „p.o.” (jak w RE_HOMOGRAPH_ANCHOR).
const TITLE_DEGREE_TAIL = String.raw`(?:[ \t]+(?:hab\.|inż\.|n\.[ \t]?(?:med|hum|praw|społ|ekon|biol|farm|o[ \t]?zdr|techn|wet)\.|med\.|dent\.|wet\.))*`;
// „dr.”, „mgr.” z kropką to zapis tytułu w przypadku zależnym („z dr. Lipą”, „u mgr. Kłosa”). Tylko po
// przyimku z dopełniaczem, biernikiem albo narzędnikiem: kropka po „dr”/„mgr” na końcu zdania („tytuł
// mgr. Następnie…”) nie stoi po przyimku. Wyraz po tytule musi mieć końcówkę przypadka, którego wymaga
// przyimek (OBLIQUE_CASE_END), więc „u dr. Następnie”, „do mgr. Pokój 12”, „od dr. Wtorek” zostają jawne.
// Drugi i dalszy człon wyliczenia („z dr. Wilkiem i mgr. Sową”, „u dr. Lipy, mgr. Kłosa”) stoi po spójniku
// albo przecinku i dziedziczy przyimek pierwszego członu: przyimek szuka obliqueCaseAgrees, przechodząc
// wstecz po poprzednich członach z tytułem.
const OBLIQUE_DOT_TITLE = String.raw`(?<=(?:(?<!\p{L})(?:[Zz]e?|[Uu]|[Dd]la|[Dd]o|[Oo]d|[Pp]rzez|[Pp]rzed|[Nn]ad|[Pp]od|i|oraz|lub|albo)|,)[ \t]{1,8})(?:dr|mgr)\.`;
const RE_OBLIQUE_PREP_BEFORE = /(?<!\p{L})(\p{L}{1,5})[ \t]{1,8}$/u;
const RE_OBLIQUE_CONJ_BEFORE = /[ \t]{0,8}(?:(?<!\p{L})(?:i|oraz|lub|albo)|,)[ \t]{1,8}$/u;
// Poprzedni człon wyliczenia: tytuł (z kropką albo bez), inicjał i nazwisko albo maska osoby.
const RE_PREV_TITLED_CONJUNCT = new RegExp(
  String.raw`(?<![\p{L}\p{N}.])(?:dr|mgr|prof|inż|lek\.[ \t]*(?:med|dent|stom|wet))\.?(?:[ \t]+hab\.)?[ \t]+(?:\p{Lu}\.[ \t]*)?(?:\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?|${PERSON_MASK_SRC})$`,
  'u',
);
const RE_PERSON_MASK_END = new RegExp(`(?:${PERSON_MASK_SRC})$`, 'u');
/**
 * Przyimek rządzący tytułem w miejscu offset: wprost przed nim albo przed pierwszym członem wyliczenia.
 * maskedPrev: poprzedni człon wyliczenia z tytułem jest już zakrytą osobą.
 */
function obliquePrepBefore(t: string, offset: number): { prep?: string; maskedPrev: boolean } {
  let pos = offset;
  let maskedPrev = false;
  for (let hop = 0; hop < 4; hop++) {
    const win = t.slice(Math.max(0, pos - 14), pos);
    const prep = RE_OBLIQUE_PREP_BEFORE.exec(win)?.[1]?.toLowerCase();
    if (prep && OBLIQUE_CASE_END.has(prep)) return { prep, maskedPrev };
    const conj = RE_OBLIQUE_CONJ_BEFORE.exec(win);
    if (!conj) return { maskedPrev };
    const end = pos - conj[0].length;
    const from = Math.max(0, end - 60);
    const prev = RE_PREV_TITLED_CONJUNCT.exec(t.slice(from, end));
    if (!prev) return { maskedPrev };
    if (hop === 0 && RE_PERSON_MASK_END.test(prev[0])) maskedPrev = true;
    pos = from + prev.index;
  }
  return { maskedPrev };
}
const INSTR_END = /(?:ą|em|im|ym)$/u;
const GEN_END = /(?:a|y|i|ego|ej)$/u;
const OBLIQUE_CASE_END = new Map<string, RegExp>([
  ['z', INSTR_END],
  ['ze', INSTR_END],
  ['przed', INSTR_END],
  ['nad', INSTR_END],
  ['pod', INSTR_END],
  ['u', GEN_END],
  ['do', GEN_END],
  ['od', GEN_END],
  ['dla', GEN_END],
  ['przez', /(?:ę|a|ego)$/u],
]);
/** Czy wyraz po „dr.”/„mgr.” ma końcówkę przypadka, którego wymaga przyimek przed tytułem. */
// Bez przyimka („Zespół: dr Nowak i mgr. Sowa”, „Ocena dr. Nowaka i mgr. Sowy”) „mgr.” z kropką to błąd zapisu
// w wyliczeniu osób: gdy poprzedni człon jest już zakrytą osobą, kolejny człon też jest osobą (wyraz o kształcie
// nazwiska sprawdza dalej passPersonTitleAnchor, więc „i mgr. Logopeda” zostaje jawne).
function obliqueCaseAgrees(t: string, offset: number, wl: string): boolean {
  const { prep, maskedPrev } = obliquePrepBefore(t, offset);
  const re = prep ? OBLIQUE_CASE_END.get(prep) : undefined;
  if (!re) return maskedPrev;
  return re.test(wl);
}
const RE_TITLE_ANCHOR = new RegExp(
  String.raw`(?<![\p{L}\p{N}.])((?:dr|prof\.|mgr|${OBLIQUE_DOT_TITLE}|inż\.|lek\.[ \t]*(?:med|dent|stom|wet)\.|mec\.|adw\.|(?<![IVXLC\d][ \t]?)p\.(?!o\.))${TITLE_DEGREE_TAIL}[ \t]+)` +
    String.raw`(?:([${PL_UP}])\.[ \t]*)?(${CAP_WORD})(?![${NM_BOUND}\d-])`,
  'gu',
);
// Nazwa placówki albo przedmiotu po tytule („prof. Uniwersytetu”, „mgr Fizjoterapii”), rola albo zawód
// pisany wielką literą („p. Księgowa”, „p. Radna”) i miesiąc.
const RE_TITLE_NON_PERSON = new RegExp(
  '^(?:uniwersytet|uczeln|politechni|akademi|instytut|wydzia|katedr|zakład|klinik|szpital|fizjoterapi|pielęgniarstw|farmacj|nauk|medycyn|' +
    'księgow|radn|sekretar|skarbni|kierowni|kadrow|pielęgniar|opiekun|asystent|pedagog|psycholog|terapeut|lekar|nauczyciel|' +
    'wychowaw|koordynator|referent|specjalist|pracowni|doktor|profesor|magister|sołty|wójt|starost|burmistrz|prezes|dyrektor|' +
    'przewodnicz|zastęp|członk|mieszka|właściciel|uczestni|wnioskodaw|odbiorc|klient|pacjent|' +
    '(?:stycz|lut|marc|marzec|kwie[ct]|czerw|lip(?:iec|c)|sierp|wrze[sś]|październik|listopad|grud)(?:ień|eń|ca|cu|nia|niu|ego|y|a|iec|ie)?$|prawa?$)',
  'iu',
);
// Kształt wyrazu pospolitego po tytule, gdy wyraz nie ma kształtu nazwiska: dziedzina studiów w dopełniaczu
// („mgr Administracji”, „inż. Budownictwa”, „dr Filozofii”, „mgr Zarządzania”, „mgr Informatyki”), nazwa
// zawodu albo funkcji („dr Inżynier”, „mgr Farmaceuta”, „lek. med. Rezydent”, „mgr Fizjoterapeutką”,
// „inż. Mechanik”), przymiotnik („prof. Nadzwyczajny”) i łacińskie „honoris causa”. Nazwisko spoza
// słownika po tytule ma zwykle krótki temat rzeczownikowy („dr Lipa”, „mgr Kłos”), a nie te przyrostki.
// Imiesłowów („-ący”, „-owany”) tu nie ma: to też nazwiska („dr Gorący”, „dr Malowany”).
// „-ania/-enia” i „-ura/-ury” są przyrostkiem tylko po temacie z co najmniej czterema literami
// („Zarządzania”, „Żywienia”, „Kultury”, „Architektury”), jak w RE_FIELD_NAME_SHAPE. Krótszy wyraz to
// rdzeń z końcówką, czyli nazwisko-rzeczownik albo nazwisko-przymiotnik („mgr Łania”, „mgr Bury”,
// „dr Chmura”, „inż. Kania”).
const RE_TITLE_COMMON_SHAPE = new RegExp(
  '(?:[csz]ji|[^aeiouyąęó]ii|[iy]k[aiię]|[cs]tw[aoie]|\\p{L}{4}[ae]ni[ae]|ości|\\p{L}{4}ur[yaę]|iur[yaę]|yn[yaę]|' +
    '[iy]st(?:a|ka|ki|ę|ką|kę|y)|aczk[aiię]|[aeo]rk[aiię]|eut(?:a|ka|ki|ką|kę|ę|y)?|ent(?:ka|ki|ką|kę)?|ier(?:ka|ki|ką)?|cha?nik|' +
    '(?:yjn|aln|iczn|ajn|ywn|eczn|ow)(?:y|a|e|ego|ej|ą|ym|ych))$|^honoris$',
  'u',
);
// Kontekst wymagań i kwalifikacji („Wymagane wykształcenie: mgr Ochrony Środowiska lub inż. Transportu”,
// „kierunek: mgr Stosunków Międzynarodowych”): po tytule stoi nazwa kierunku studiów, nie osoba. Słowo
// kotwicy w tym samym zdaniu przed tytułem (granica zdania to „;”, nowa linia albo kropka po wyrazie
// dłuższym niż skrót tytułu, więc „inż.”, „mgr.”, „hab.” jej nie zamykają), a między kotwicą i tytułem
// tylko wyliczenie kierunków i słowa opisu wykształcenia. Czasownik („Kwalifikacje ocenił mgr Kłos”,
// „Wymagane dokumenty złożył mgr Lipa”) przerywa kontekst: dalej stoi osoba.
const RE_FIELD_CONTEXT =
  /(?<!\p{L})(?:wykształceni\p{L}*|kierun(?:ek|ku|ki|kach|kiem)|specjalnoś\p{L}*|specjalizacj\p{L}*|kwalifikacj\p{L}*|wymagan(?:e|ia|ie|y|ych|ym)|absolwent\p{L}*)(?!\p{L})/giu;
// „tytuł/stopień (zawodowy|naukowy) mgr …” tuż przed tytułem: dalej nazwa tytułu, nie nazwisko.
const RE_DEGREE_NOUN_BEFORE =
  /(?<!\p{L})(?:tytuł\p{L}{0,3}|stop(?:ień|nia|niem|niu))(?:[ \t]+(?:zawodow|naukow)\p{L}{1,3})?[ \t]{1,8}$/iu;
const RE_SENTENCE_BOUND = /(?:[\p{L}\d]{5,}[.!?]|[;\n])/gu;
// Wyraz dozwolony między kotwicą a tytułem: nazwa z wielkiej litery (inny kierunek z wyliczenia), skrót
// tytułu albo słowo opisu wykształcenia.
const RE_FIELD_GAP_WORD = new RegExp(
  '^(?:\\p{Lu}\\p{L}*|mgr|inż|dr|lic|prof|hab|wyższ\\p{L}*|magistersk\\p{L}*|inżyniersk\\p{L}*|licencjack\\p{L}*|' +
    'kierunkow\\p{L}*|zawodow\\p{L}*|naukow\\p{L}*|techniczn\\p{L}*|ekonomiczn\\p{L}*|prawnicz\\p{L}*|pokrewn\\p{L}*|' +
    'minimum|min|co|najmniej|lub|i|oraz|albo|bądź|np|m\\.in|tj|posiada\\p{L}*|na|w|z|ze|o|po|zakresie|kierun(?:ek|ku|kach)|' +
    'specjalności|studi\\p{L}*|tytuł\\p{L}*|stopień|stopniem|ukończon\\p{L}*|mile|widzian\\p{L}*|preferowan\\p{L}*|wymagan\\p{L}*|kandydat\\p{L}*)$',
  'u',
);
// Po nazwie kierunku stoi koniec wyliczenia, spójnik albo dalsza część nazwy; po nazwisku zwykle
// czasownik („Specjalność: mgr Lipa prowadzi zajęcia”).
const RE_FIELD_AFTER =
  /^(?:[ \t]*(?:[.,;:)/\n–-]|$)|[ \t]{1,8}(?:\p{Lu}|(?:lub|i|oraz|albo|bądź|ze?|w|na|o|wraz)(?!\p{L})))/u;
/** Czy tytuł stoi w wyliczeniu wymaganego wykształcenia albo po „tytuł”/„stopień” (dalej kierunek studiów). */
// Nazwa kierunku po tytule stoi w dopełniaczu („mgr Ekonomii”, „inż. Transportu”, „mgr Finansów”, „mgr
// Ochrony Środowiska”, „mgr Prawa”, „mgr Zarządzania”, „dr Nauk”). Mianownik rzeczownika pospolitego
// („mgr Pszczoła”, „mgr Lipa”, „dr Kos”, „mgr Kruk”) to nazwisko, także w zdaniu o kwalifikacjach.
// Końcówka -i tylko w dopełniaczu rzeczowników na -ia, -ja, -ka, -ga („Ekonomii”, „Administracji”,
// „Pedagogiki”), a -y tylko w znanych nazwach: „-y” to też mianownik nazwiska przymiotnikowego („dr Siwy”,
// „mgr Biały”), a „-ni”, „-y” dopełniacz nazwiska-rzeczownika („mgr Kani”, „mgr Sowy”, „mgr Kozy”).
// Sam wyraz na -ki tylko po -y/-i („Pedagogiki”, „Informatyki”): -ki, -gi, -cia, -ego, -ej, -ych to też
// dopełniacz częstych nazwisk („Kwalifikacje mgr Sroki”, „mgr Rybki”, „inż. Kmiecia”, „mgr Czarnego”,
// „mgr Cichej”), więc liczą się tylko w nazwie wielowyrazowej („mgr Gospodarki Przestrzennej”).
// Końcówka -nia tylko jako dopełniacz rzeczownika odczasownikowego na -anie/-enie z co najmniej
// czterema literami przed nią („Zarządzania”, „Żywienia”): mianownik nazwiska („mgr Wiśnia”,
// „mgr Kania”, „inż. Sarnia”) to osoba.
const RE_FIELD_NAME_SHAPE =
  /^(?:\p{Lu}\p{L}*(?:ii|ji|[yi]ki|ści|ów|u|ctwa|stwa)|\p{Lu}\p{L}{3,}[ae]nia|Ochrony|Kultury|Architektury|Medycyny|Pracy|Prawa|Nauk)$/u;
const RE_FIELD_NAME_SHAPE_MULTI = /^\p{Lu}\p{L}*(?:ki|gi|cia|ego|ej|ych)$/u;
const RE_NEXT_CAP_WORD = /^[ \t]{1,8}\p{Lu}\p{Ll}/u;
// Tylko spacja: tabulator zaczyna następną komórkę tabeli („mgr Ciobanu⇥Kierownik”).
const RE_NEXT_WORD_AFTER = /^ {1,8}(\p{Lu}\p{Ll}+)(?!\p{L})/u;
// Obce nazwisko na samogłoskę z „u” albo „-escu” („mgr Ciobanu”, „dr Liu Wei”, „dr Popescu”) nie jest
// dopełniaczem nazwy kierunku (polski dopełniacz na „-u” ma przed nim spółgłoskę: „Transportu”, „Handlu”).
const RE_FOREIGN_U_END = /(?:[aeiouy]u|scu)$/u;
const RE_VERBAL_NOUN_GEN = /^\p{Lu}\p{Ll}+[ae]nia$/u;
const RE_GEN_ADJ_WORD = /^\p{Lu}\p{Ll}+(?:ego|ej|ych)$/u;
function inFieldOfStudyContext(t: string, offset: number, end: number, w: string): boolean {
  if (!RE_FIELD_AFTER.test(t.slice(end, end + 12))) return false;
  const before = t.slice(Math.max(0, offset - 160), offset);
  if (RE_DEGREE_NOUN_BEFORE.test(before)) return true;
  if (
    !RE_FIELD_NAME_SHAPE.test(w) &&
    !(RE_FIELD_NAME_SHAPE_MULTI.test(w) && RE_NEXT_CAP_WORD.test(t.slice(end, end + 12)))
  )
    return false;
  let start = 0;
  for (const mb of before.matchAll(RE_SENTENCE_BOUND)) start = (mb.index ?? 0) + mb[0].length;
  const seg = before.slice(start);
  let gapStart = -1;
  for (const ma of seg.matchAll(RE_FIELD_CONTEXT)) gapStart = (ma.index ?? 0) + ma[0].length;
  if (gapStart < 0) return false;
  const words = seg.slice(gapStart).split(/[\s:,()/–-]+/u);
  return words.every((x) => x === '' || RE_FIELD_GAP_WORD.test(x.replace(/\.+$/u, '')));
}
/** Czy przymiotnik w dopełniaczu uzgadnia się z rzeczownikiem przed nim (nazwa kierunku, nie nazwisko). */
function genNounAdjAgree(noun: string, adj: string): boolean {
  if (RE_VERBAL_NOUN_GEN.test(noun)) return true;
  if (adj.endsWith('ego')) return /[au]$/u.test(noun);
  if (adj.endsWith('ej')) return /[yi]$/u.test(noun);
  return !/[aąęeou]$/u.test(noun);
}
const RE_LEK_STRICT_HEAD = /^lek\.(?:[ \t]*(?:stom|wet)|(?:med|dent))\./u;
/** Czy za przymiotnikiem stoi rzeczownik, który on określa (przymiotnik otwiera nazwę: „Miejskiego Ośrodka”). */
function adjOpensName(after: string): boolean {
  const head = RE_NEXT_WORD_AFTER.exec(after)?.[1];
  return !!head && !surnameShaped(head) && !isFirstNameLike(head) && !RE_GEN_ADJ_WORD.test(head);
}
/** Czy tytuł z wyrazem stoi w zdaniu o wykształceniu albo kwalifikacjach (od granicy zdania do tytułu). */
function fieldContextInSentence(t: string, offset: number): boolean {
  const before = t.slice(Math.max(0, offset - 160), offset);
  let start = 0;
  for (const mb of before.matchAll(RE_SENTENCE_BOUND)) start = (mb.index ?? 0) + mb[0].length;
  RE_FIELD_CONTEXT.lastIndex = 0;
  return RE_FIELD_CONTEXT.test(before.slice(start));
}
// Dane kontaktowe za nazwiskiem po przecinku, średniku, nawiasie, myślniku albo w następnej komórce
// („mgr Wichura, tel. …”, „mgr Wichura (tel. …)”, „mgr Wichura – tel. …”, „…, e-mail: …”, „…, [TELEFON]”).
const RE_CONTACT_AFTER_NAME =
  /^(?:[ \t]*[,;(]|[ \t]+[–-]|\t)[ \t]*(?:tel(?:\.|efon|(?!\p{L}))|kom(?:\.|órka|órkowy)|e-?mail|fax|\[(?:TELEFON|EMAIL)\])/iu;
// Funkcja osoby po przecinku („mgr Wichura, kierownik budowy”).
const RE_ROLE_AFTER_NAME = /^[ \t]*,[ \t]*(\p{Ll}+)(?!\p{L})/u;
// Etykieta roli osoby na początku wiersza przed tytułem („Opiekun stażu: ”, „Kierownik budowy:⇥”).
const RE_ROLE_LABEL_BEFORE = /^[ \t]*(?:\d{1,2}[.)][ \t]*)?(\p{L}+)[^\n:\t]{0,40}[:\t][ \t]*$/u;
// Rzeczownik żeński na -ura/-yna (temat co najmniej czteroliterowy daje RE_TITLE_COMMON_SHAPE): w mianowniku
// i, przy inicjale, w przypadkach zależnych („A. Wichury”, „A. Wichurze”, „A. Wichurą”).
const RE_NOUN_SURNAME_NOM = /(?:ur|yn)a$/u;
const RE_NOUN_SURNAME_ANY_CASE = /(?:ur|yn)(?:a|y|ze|ie|ę|ą)$/u;
/** Za wyrazem po tytule stoi przecinek i dane kontaktowe albo funkcja osoby (przy etykiecie roli): to nazwisko. */
function personSlotAfterTitle(t: string, offset: number, end: number): boolean {
  const after = t.slice(end, end + 24);
  if (RE_CONTACT_AFTER_NAME.test(after)) return !fieldContextInSentence(t, offset);
  const role = RE_ROLE_AFTER_NAME.exec(after)?.[1];
  if (!role || !(ROLE_WORDS.has(role) || TAB_ROLE_LABELS.has(role))) return false;
  const lineStart = t.lastIndexOf('\n', offset - 1) + 1;
  if (offset - lineStart > 80) return false;
  const label = RE_ROLE_LABEL_BEFORE.exec(t.slice(lineStart, offset))?.[1]?.toLowerCase();
  return (
    !!label &&
    (ROLE_WORDS.has(label) || TAB_ROLE_LABELS.has(label)) &&
    !fieldContextInSentence(t, offset)
  );
}
// „Pracownik merytoryczny: mgr Prawa Kowal”: tytuł, nazwa kierunku w dopełniaczu (jeden wyraz, z ewentualnym
// przymiotnikiem uzgodnionym) i nazwisko w mianowniku. Nazwa kierunku nie kończy się nazwiskiem, więc wyraz
// o kształcie nazwiska (słownik, homograf w formie podstawowej, nazwisko zakryte w piśmie) za nią to osoba.
const RE_TITLE_FIELD_SURNAME = new RegExp(
  String.raw`(?<![\p{L}\p{N}.])((?:dr|prof\.|mgr|inż\.|lek\.[ \t]*(?:med|dent|stom|wet)\.)${TITLE_DEGREE_TAIL}[ \t]+)` +
    // przymiotnik w dopełniaczu tylko z końcówką -ego/-ej/-ych: inaczej wyraz po nazwie kierunku to nazwisko
    // („mgr Ekonomii Sowa Uniwersytet Gdański”), a nie przymiotnik przed następnym wyrazem
    String.raw`(${CAP_WORD})((?: \p{Lu}\p{Ll}+(?:ego|ej|ych))?)( {1,8})(${CAP_WORD})(?![${NM_BOUND}\d-])`,
  'gu',
);
function passTitleFieldSurname(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_TITLE_FIELD_SURNAME,
    (
      m,
      head: string,
      field: string,
      adj: string,
      sp: string,
      w: string,
      offset: number,
      t: string,
    ) => {
      if (
        surnameShaped(field) ||
        homographBase(field) ||
        isFirstNameLike(field) ||
        maskedSurnameForm(ctx, field)
      )
        return m;
      const a = adj.trim();
      // Przymiotnik w dopełniaczu uzgodniony z nazwą kierunku należy do niej („mgr Prawa Rzymskiego”, „mgr
      // Filologii Germańskiej”), także gdy ma kształt nazwiska na -ski: nie jest ani członem nazwy, ani osobą.
      const fieldAdj = (x: string) =>
        RE_GEN_ADJ_WORD.test(x) && !isFirstNameLike(x) && genNounAdjAgree(field, x);
      if (a && !(fieldAdj(a) && (!surnameShaped(a) || surnameShaped(w)))) return m;
      if (!a && fieldAdj(w)) return m;
      // Za nazwiskiem nie stoi od razu liczba; rok albo data po wyrazie to wiersz życiorysu („mgr Prawa Maj 2005”).
      if (/^[ \t,]*\d/u.test(t.slice(offset + m.length, offset + m.length + 8))) return m;
      // sam wyraz musi mieć kształt nazwy kierunku; z uzgodnionym przymiotnikiem kształt daje para
      if (
        !a &&
        !RE_FIELD_NAME_SHAPE.test(field) &&
        !RE_TITLE_COMMON_SHAPE.test(field.toLowerCase())
      )
        return m;
      const wl = w.toLowerCase();
      if (
        isFirstNameLike(w) ||
        isNonPersonWord(wl) ||
        RE_TITLE_NON_PERSON.test(wl) ||
        RE_INSTITUTION_WORD.test(wl)
      )
        return m;
      if (!(surnameShaped(w) || homographBase(w) === wl || maskedSurnameForm(ctx, w))) return m;
      ctx.bump('IMIE');
      return `${head}${field}${adj}${sp}${ctx.personMask(homographBase(w) ?? w)}`;
    },
  );
}
// „zob. p. Uwagi”, „w p. Inne”: „p.” to punkt, gdy przed nim stoi odsyłacz albo przyimek miejsca.
const RE_POINT_P_BEFORE =
  /(?<!\p{L})(?:[Zz]ob|[Pp]atrz|[Pp]or|[Ww]g|[Ww]edług|lit\.?[ \t]*\p{Ll}|tj|tzn|[Ww]e?)\.?[ \t]*$/u;
const lowerWordsMemo = new WeakMap<RedactCtx, Set<string>>();
/** Czy wyraz stoi w oryginale pisma małą literą (zbiór liczony raz na pismo). */
function lowerInRaw(ctx: RedactCtx, wl: string): boolean {
  let set = lowerWordsMemo.get(ctx);
  if (!set) {
    set = new Set<string>(ctx.raw.match(/(?<![\p{L}-])\p{Ll}+(?![\p{L}-])/gu) ?? []);
    lowerWordsMemo.set(ctx, set);
  }
  return set.has(wl);
}
// Końcówki przypadka nazwiska rzeczownikowego („po p. Grzybie”, „z p. Kucem”, „p. Lipy”).
const RE_SURNAME_CASE_END = /(?:ie|em|owi|om|a|u|y|ę|ą)$/u;
/** Czy wyraz to forma nazwiska zakrytego już w piśmie („Adam Grzyb” … „po p. Grzybie”). */
function maskedSurnameForm(ctx: RedactCtx, w: string): boolean {
  if (ctx.maskedSurnames.has(normalizeSurnameKey(w))) return true;
  const wl = w.toLowerCase();
  const end = RE_SURNAME_CASE_END.exec(wl)?.[0];
  return !!end && wl.length - end.length >= 3 && ctx.maskedSurnames.has(wl.slice(0, -end.length));
}
/** Tytuł albo „p.” przed nazwiskiem spoza słownika: kotwica osoby jak „Pan/Pani” (po homografach). */
export function passPersonTitleAnchor(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  passTitleFieldSurname(ctx);
  ctx.text = ctx.text.replace(
    RE_TITLE_ANCHOR,
    (m, head: string, ini: string | undefined, w: string, offset: number, t: string) => {
      const wl = w.toLowerCase();
      // „p.” i „prof.”: po nich osobą jest tylko wyraz o kształcie nazwiska albo imię. Po „prof.” stoi też
      // rodzaj profesury i stanowisko („prof. Wizytujący”, „prof. Tytularny”, „prof. Senior”) albo patron
      // („Patronem szkoły jest prof. Religa”), więc samo „prof.” nie wystarcza na nazwisko spoza słownika.
      const pLike = head.startsWith('p');
      if (
        isNonPersonWord(wl) ||
        RE_TITLE_NON_PERSON.test(wl) ||
        RE_INSTITUTION_WORD.test(wl) ||
        LEGAL_ENTITY_WORDS.has(wl)
      )
        return m;
      const dotOblique = /^(?:dr|mgr)\./u.test(head);
      if (dotOblique && !obliqueCaseAgrees(t, offset, wl)) return m;
      // samo imię po „p.” bierze passPersonPDotName (z drugim wyrazem); tu zostaje imię za tytułem
      // naukowym, które też jest osobą („dr Ewa”), ale bez inicjału imię to nie nazwisko z pisma
      if (!ini && isFirstNameLike(w) && !pLike) return m;
      // Kształt nazwiska: słownik, homograf, nazwisko zakryte już w piśmie, forma żony albo nazwisko
      // dwuczłonowe. Bez niego wyraz o kształcie pospolitym (dziedzina, zawód) zostaje jawny.
      const shaped =
        surnameShaped(w) ||
        !!homographBase(w) ||
        maskedSurnameForm(ctx, w) ||
        RE_TITLE_WIFE_FORM.test(w) ||
        /^\p{Lu}\p{Ll}+-\p{Lu}\p{Ll}+$/u.test(w);
      // Wyraz o kształcie pospolitym, po którym przecinek i dane kontaktowe osoby albo jej funkcja
      // („Opiekun stażu: mgr Wichura, tel. …”, „Kierownik: inż. Chmura, kierownik budowy”), to nazwisko:
      // dziedzina studiów nie ma telefonu. Poza zdaniem o kwalifikacjach i poza wyrazem o kształcie dopełniacza
      // nazwy kierunku („mgr Kultury”, „mgr Informatyki”).
      // Tylko kształt rzeczownika żeńskiego na -ura/-yna w mianowniku („Wichura”), który ma też nazwisko: nazwa
      // zawodu albo specjalizacji ma przyrostek wykonawcy („mgr Farmaceuta”, „mgr Anglistka”, „inż. Mechanik”)
      // i telefon w wykazie gabinetów, a nazwa kierunku po tytule stoi w dopełniaczu („mgr Literatury, tel.”).
      // Inicjał przed takim wyrazem (także w przypadku zależnym: „u lek. wet. A. Wichury”) to też osoba.
      const nounSurnameShape =
        RE_NOUN_SURNAME_NOM.test(wl) || (!!ini && !pLike && RE_NOUN_SURNAME_ANY_CASE.test(wl));
      if (
        !shaped &&
        RE_TITLE_COMMON_SHAPE.test(wl) &&
        !(nounSurnameShape && (ini || personSlotAfterTitle(t, offset, offset + m.length)))
      )
        return m;
      // „dr.”/„mgr.” po przyimku: w tej samej pozycji stoi specjalizacja albo funkcja w przypadku zależnym
      // („z dr. Kardiologiem”, „do dr. Ortopedy”, „u mgr. Logopedy”, „z dr. Naczelnym Lekarzem”), która odmienia
      // się jak nazwisko. Osobą jest tylko wyraz o kształcie nazwiska (słownik, homograf, nazwisko z pisma) albo
      // wyraz z inicjałem; nazwisko spoza słownika po tej kotwicy zostaje jawne (precyzja przed wyciekiem).
      if (dotOblique && !shaped && !ini) return m;
      // „lek. stom.”, „lek. wet.” i zapis bez spacji („lek.med.”) kończą się kropką, która bywa też końcem zdania
      // („podpisał lek. wet. Dnia 5 maja…”, „Wizyta u lek. wet. Zalecono…”) albo stoją przed pieczątką gabinetu:
      // osobą jest tylko wyraz o kształcie nazwiska (słownik, homograf, nazwisko z pisma) albo z inicjałem.
      // Nazwisko przymiotnikowe spoza słownika („lek. wet. Bury”) zostaje jawne: ten sam kształt mają wyrazy
      // zaczynające zdanie („Uwagi”, „Godziny”, „Pierwszy”, „Inni”).
      if (!shaped && !ini && RE_LEK_STRICT_HEAD.test(head)) return m;
      // kierunek studiów w ogłoszeniu albo wymaganiach („mgr Finansów i Rachunkowości”); nazwisko
      // o kształcie nazwiska, z inicjałem albo imię dalej są osobą także w takim zdaniu
      if (
        !shaped &&
        !ini &&
        !pLike &&
        !isFirstNameLike(w) &&
        inFieldOfStudyContext(t, offset, offset + m.length, w)
      )
        return m;
      // Wyraz w dopełniaczu nazwy kierunku albo jednostki, po którym stoi dalsza część nazwy wielką literą
      // („mgr Ochrony Środowiska”, „mgr Stosunków Międzynarodowych”, „dr Oddziału Chirurgii”), także bez
      // zdania o kwalifikacjach. Nazwisko stoi samo albo z imieniem („mgr Bury Jan”), więc imię dalej przerywa.
      if (
        !shaped &&
        !ini &&
        !pLike &&
        !isFirstNameLike(w) &&
        RE_FIELD_NAME_SHAPE.test(w) &&
        !RE_FOREIGN_U_END.test(w)
      ) {
        const next = RE_NEXT_WORD_AFTER.exec(
          t.slice(offset + m.length, offset + m.length + 40),
        )?.[1];
        if (next && !isFirstNameLike(next)) return m;
      }
      // Rzeczownik odczasownikowy w dopełniaczu z przymiotnikiem w dopełniaczu to nazwa kierunku („mgr Uczenia
      // Maszynowego”, „mgr Pisania Kreatywnego”): nazwisko w mianowniku nie łączy się z takim przymiotnikiem.
      // Przymiotnik o kształcie nazwiska („dr Łania Kowalskiego”) dalej daje osobę.
      // Tak samo każdy rzeczownik w dopełniaczu uzgodniony z takim przymiotnikiem („mgr Zdrowia Publicznego”,
      // „dr Polityki Społecznej”, „mgr Nauk Politycznych”): końcówka przymiotnika -ego wymaga rzeczownika
      // na -a/-u, -ej na -y/-i, a -ych stoi przy liczbie mnogiej.
      // Uogólnienie tylko wtedy, gdy przymiotnik zamyka nazwę: za przymiotnikiem stojącym przed swoim
      // rzeczownikiem („mgr Kostrzewa Miejskiego Ośrodka Pomocy”, „dr Rogala Powiatowego Centrum”) zaczyna się
      // nazwa instytucji, a wyraz po tytule to nazwisko.
      if (!shaped && !ini && !pLike && !isFirstNameLike(w)) {
        const rest = t.slice(offset + m.length, offset + m.length + 80);
        const nm = RE_NEXT_WORD_AFTER.exec(rest);
        const next = nm?.[1];
        if (next && RE_GEN_ADJ_WORD.test(next) && !surnameShaped(next) && !isFirstNameLike(next)) {
          if (RE_VERBAL_NOUN_GEN.test(w)) return m;
          if (genNounAdjAgree(w, next) && !adjOpensName(rest.slice(nm[0].length))) return m;
        }
      }
      // Gołe „p.” bez inicjału bywa punktem dokumentu („zgodnie z p. Harmonogram realizacji”, „p. Uwagi
      // końcowe”) albo grzecznościowym zawodem („p. Sprzątaczka”): osobą jest tylko wyraz o kształcie
      // nazwiska albo imię („p. Iza”).
      if (!ini && pLike && !shaped && !isFirstNameLike(w) && !isDiminutiveName(wl)) return m;
      if (RE_HOMOGRAPH_FIRM_AFTER.test(t.slice(offset + m.length, offset + m.length + 80)))
        return m;
      if (RE_PATRON_BEFORE_TITLE.test(t.slice(Math.max(0, offset - 40), offset))) return m;
      if (precededByEponym(t, offset)) return m;
      if (pLike && RE_POINT_P_BEFORE.test(t.slice(Math.max(0, offset - 12), offset))) return m;
      // po gołym „p.” (bez inicjału) ten sam wyraz małą literą w piśmie to rzeczownik pospolity, a „p.”
      // to punkt („p. Uwagi” i „uwagi”); tytuł naukowy i inicjał są mocniejsze („dr Lipa” obok „to lipa”)
      if (!ini && pLike && !homographBase(w) && lowerInRaw(ctx, wl)) return m;
      ctx.bump('IMIE');
      // forma żony od nazwiska z pisma („Irena Kowalczyk” … „p. Kowalczykowa”) dostaje pseudonim tej rodziny
      const wife = RE_TITLE_WIFE_FORM.exec(w);
      const key =
        wife && ctx.maskedSurnames.has(normalizeSurnameKey(wife[1]))
          ? wife[1]
          : (homographBase(w) ?? w);
      return `${head}${ctx.personMask(key)}`;
    },
  );
}
const RE_TITLE_WIFE_FORM = /^(\p{Lu}\p{Ll}{2,}?)(?:owa|owej|ową|ówna|ówny|ównie|ównę|ówną)$/u;

const RE_FOREIGN_HYPHEN_NAME = new RegExp(
  `\\b([${NM_UP}][${NM_LO}]{1,6}-[${NM_UP}][${NM_LO}]{1,6})[ \\t]+` +
    `((?:(?:[Vv]an|[Vv]on|[Dd]e|[Dd]el|[Dd]ella|[Dd]i|Da|[Bb]in|[Tt]er|El|Al)[ \\t]+)?` +
    `${CAP_WORD})(?![${NM_BOUND}])`,
  'g',
);
/** Obce imię dwuczłonowe z łącznikiem + nazwisko („Jean-Pierre Dubois”). */
export function passPersonForeign(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_FOREIGN_HYPHEN_NAME, (m, first: string, w2: string) => {
    const [f1, f2] = first.toLowerCase().split('-');
    if (!FOREIGN_GIVEN_NAMES.has(f1) && !FOREIGN_GIVEN_NAMES.has(f2)) return m;
    const last = w2.split(/[ \t]+/).pop() ?? w2;
    if (isNonPersonWord(last.toLowerCase())) return m;
    ctx.bump('IMIE');
    return ctx.personMask(last);
  });
  passVietnameseGivenAtMask(ctx);
}

// Imię i nazwisko wietnamskie bez kotwicy („Małżonek: Tran Thi Hoa”, „ustanawiam Do Minh Tuan”,
// „Thanh Nguyen”). Rozpoznaje je układ: same sylaby wietnamskie, nazwisko rodowe na początku albo
// na końcu i co najmniej dwie sylaby, które nie są wyrazem polskim ani angielskim (albo jedna przy
// członie „Thi/Van” w trzech wyrazach). Sylaby wieloznaczne („Do”, „Nam”, „Long”, „Mai”, „Van”) same
// nie wystarczą, więc „Ho Chi Minh”, „Ha Long” i „Le Van” zostają jawne. Porównanie bez diakrytyki.
const VI_SURNAMES = new Set<string>(
  'nguyen tran le pham hoang huynh phan vu vo dang bui do ho ngo duong ly trinh dinh truong lam mai dao cao luong'.split(
    ' ',
  ),
);
const VI_DISTINCT = new Set<string>(
  (
    'nguyen tran pham hoang huynh phan dang bui ngo duong trinh dinh truong thi minh tuan thanh hoa huong ' +
    'linh trang ngoc phuong hanh thao hien khanh quang hieu thuy nguyet tuyet duc cuong viet quoc xuan tien ' +
    'trung kien khoa phuc vinh thang tung nhung giang loan nhan thuong huu'
  ).split(' '),
);
const VI_AMBIGUOUS = new Set<string>(
  'van le do ho vo vu ly lam mai dao cao luong hai lan nam long an ha my son tam hung dung binh chi yen anh thu hau dat hong kim lien nga hang quynh hue bao'.split(
    ' ',
  ),
);
const VI_MIDDLE = new Set<string>(['thi', 'van']);
const viFold = (w: string): string =>
  w.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
const RE_VI_RUN = new RegExp(
  `(?<![${NM_BOUND}\\d])[${NM_UP}][${NM_LO}${NM_UP}]{0,6}(?:[ \\t]+[${NM_UP}][${NM_LO}${NM_UP}]{0,6}){1,5}(?![${NM_BOUND}\\d-])`,
  'g',
);
/** Okno wyrazów run[i..j) to imię i nazwisko wietnamskie? Zwraca indeks nazwiska w oknie albo -1. */
function viNameWindow(f: string[]): number {
  if (f.some((w) => !VI_DISTINCT.has(w) && !VI_AMBIGUOUS.has(w))) return -1;
  const distinct = f.filter((w) => VI_DISTINCT.has(w)).length;
  const ok =
    f.length === 2
      ? distinct === 2
      : distinct >= 2 || (distinct === 1 && f.slice(1, -1).some((w) => VI_MIDDLE.has(w)));
  if (!ok) return -1;
  if (VI_SURNAMES.has(f[0])) return 0;
  return VI_SURNAMES.has(f[f.length - 1]) ? f.length - 1 : -1;
}
/** Imię i nazwisko wietnamskie rozpoznane po układzie sylab. Przed parami i nazwiskiem ze słownika: inaczej
 *  samo „Nguyen” trafia pod maskę, a „Thi Lan” zostaje jawne. */
export function passPersonVietnamese(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_VI_RUN, (m) => {
    const { parts, words } = splitWords(m);
    const folded = words.map(viFold);
    // najdłuższe okno od lewej (najwyżej cztery wyrazy)
    for (let i = 0; i < words.length - 1; i++) {
      for (let len = Math.min(4, words.length - i); len >= 2; len--) {
        const k = viNameWindow(folded.slice(i, i + len));
        if (k < 0) continue;
        ctx.bump('IMIE');
        return `${parts.slice(0, 2 * i).join('')}${ctx.personMask(words[i + k])}${parts.slice(2 * (i + len) - 1).join('')}`;
      }
    }
    return m;
  });
}

// Imię wietnamskie przy masce osoby, gdy nazwisko zakrył wcześniej inny przebieg (pole „Nazwisko:”,
// rozlanie osoby): „Thanh [OSOBA]”, „[OSOBA] Thi Lan”. Wyrazy tylko przez spację, same sylaby
// wietnamskie, w tym co najmniej jedna typowa dla imienia („Thanh”, „Thi”, „Minh”), nie dla nazwiska.
const VI_WORD = `[${NM_UP}][${NM_LO}${NM_UP}]{0,6}`;
const RE_VI_BEFORE_MASK = new RegExp(
  `(?<![${NM_BOUND}\\d])((?:${VI_WORD}[ \\t]+){1,3})(${PERSON_MASK_SRC})`,
  'g',
);
const RE_VI_AFTER_MASK = new RegExp(
  `(${PERSON_MASK_SRC})((?:[ \\t]+${VI_WORD}){1,3})(?![${NM_BOUND}\\d-])`,
  'g',
);
const viGivenRun = (ws: string[]): boolean => {
  const f = ws.map(viFold);
  return (
    f.every((w) => VI_DISTINCT.has(w) || VI_AMBIGUOUS.has(w)) &&
    f.some((w) => VI_DISTINCT.has(w) && !VI_SURNAMES.has(w))
  );
};
function passVietnameseGivenAtMask(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(RE_VI_BEFORE_MASK, (m, run: string, mask: string) => {
    const { parts, words } = splitWords(run.trimEnd());
    // najdłuższy przyrostek z samych sylab wietnamskich
    for (let i = 0; i < words.length; i++) {
      if (!viGivenRun(words.slice(i))) continue;
      return `${parts.slice(0, 2 * i).join('')}${mask}`;
    }
    return m;
  });
  ctx.text = ctx.text.replace(RE_VI_AFTER_MASK, (m, mask: string, run: string) => {
    const { parts, words } = splitWords(run.trim());
    for (let n = words.length; n >= 1; n--) {
      if (!viGivenRun(words.slice(0, n))) continue;
      const rest = parts.slice(2 * n - 1).join('');
      return `${mask}${rest}`;
    }
    return m;
  });
}

/**
 * Czy wyraz z COMMON_NOUN_LOOKALIKES to tu rzeczownik, a nie nazwisko? Nazwa mieszkańca („Chińczyk”)
 * zawsze. Zdrobnienie, które bywa nazwiskiem (Kluczyk, Mieczyk), tylko na początku zdania i z frazą
 * rzeczownikową za nim; w środku zdania i po wcześniejszym rozpoznaniu tej osoby to nazwisko.
 */
function lookalikeIsCommonNoun(ctx: RedactCtx, t: string, offset: number, m: string): boolean {
  if (ctx.maskedSurnames.has(normalizeSurnameKey(m))) return false;
  if (!DIMINUTIVE_LOOKALIKES.has(m.toLowerCase())) return true;
  let i = offset - 1;
  while (i >= 0 && (t[i] === ' ' || t[i] === '\t')) i--;
  if (i >= 0 && !/[\n\r.!?…]/.test(t[i])) return false;
  // kropka po skrócie tytułu („dr n. med. Krzaczyk”) nie kończy zdania
  if (i >= 0 && t[i] === '.' && RE_TITLE_BEFORE_DOT.test(t.slice(Math.max(0, i - 8), i)))
    return false;
  // Rzeczownikiem jest tylko z przyimkiem „do/od/w/na” („Kluczyk do skrzynki”) albo przymiotnikiem
  // („Mieczyk ogrodowy”) za nim. Czasownik, przecinek, koniec wiersza, liczba za przyimkiem („Krzaczyk od
  // 2015 r. pracuje”), stan osoby („na zwolnieniu”, „przytomny”) to nazwisko.
  const after = t.slice(offset + m.length, offset + m.length + 30);
  const next = /^[ \t]+(\p{Ll}+)(?!\p{L})/u.exec(after)?.[1];
  if (!next) return false;
  if (RE_NOUN_PHRASE_PREP.test(next))
    return !/^[ \t]+\p{Ll}+[ \t]+\d/u.test(after) && !RE_PERSON_STATE_LOC_AFTER.test(after);
  return next.length >= 5 && RE_LOWER_ADJECTIVE.test(next) && !RE_PERSON_STATE_ADJ.test(next);
}
// Skrót tytułu lub stopnia tuż przed kropką („lek.”, „dr n.”). Por. RE_INITIAL_SURNAME i DOT_TITLES.
const RE_TITLE_BEFORE_DOT =
  /(?<!\p{L})(?:lek|med|inż|hab|prof|mgr|dr|doc|mec|adw|ks|piel|fizj|asp|sierż|st|mł|n|kpt|por|mjr|płk|gen|sędz|prok|r\.pr|r)$/iu;
const RE_NOUN_PHRASE_PREP = /^(?:do|od|w|we|na)$/;
// stan pracownika, nie położenie przedmiotu
const RE_PERSON_STATE_LOC_AFTER =
  /^[ \t]+(?:na|w|we)[ \t]+(?:zwolnieniu|urlopie|dyżurze|zmianie|delegacji|szkoleniu|zasiłku|rencie|emeryturze|L4|wypowiedzeniu|okresie)(?!\p{L})/u;
const RE_PERSON_STATE_ADJ =
  /(?:on|ion|ęt|yt|it)y$|^(?:nie)?(?:przytomny|obecny|chory|zdrowy|aktywny|dostępny|spokojny|pobudzony|wydolny|samodzielny|sprawny)$/;
// przymiotnik w mianowniku rodzaju męskiego, uzgodniony z „Kluczyk/Mieczyk”
const RE_LOWER_ADJECTIVE = /(?:owy|ny|ty|wy|ski|cki|szy)$/;

const RE_CSV_NAME_CELL_AFTER = /^[ \t]*[;|\t][ \t]*(\p{Lu}\p{Ll}+)[ \t]*(?:[;|\t]|\r?\n|$)/u;
function csvSurnameCellBeforeName(t: string, offset: number, m: string): boolean {
  if (!/[;|\t][ \t]*$/.test(t.slice(Math.max(0, offset - 3), offset))) return false;
  const name = RE_CSV_NAME_CELL_AFTER.exec(t.slice(offset + m.length, offset + m.length + 40))?.[1];
  return !!name && POLISH_FIRST_NAMES.has(name.toLowerCase());
}
// Rola w dopełniaczu przed wyrazem („wobec dłużnika Bartnicza”): dopełniacz nazwiska na „-nicz”
// morfologia odrzuca jako przymiotnik (Komornicza, Rolnicza).
const RE_ROLE_GEN_BEFORE =
  /(?<!\p{L})(?:dłużnika|wierzyciela|pozwanego|powoda|świadka|wnioskodawcy|uczestnika|oskarżonego|pana)[ \t]+$/iu;
/** Samodzielne nazwisko rozpoznane morfologicznie (-ski/-cki/-icz/-czyk). */
export function passPersonSoloMorph(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_SOLO_MORPH, (m, offset: number, t: string) => {
    const ml = m.toLowerCase();
    if (LEGAL_ENTITY_WORDS.has(ml)) return m;
    // Komórka CSV/TSV przed komórką z imieniem („4;Duńczyk;Piotr”) to kolumna nazwiska: stoplista
    // przymiotników i nazw mieszkańców jej nie odbiera.
    const csvSurname =
      (/(?:sk|ck|dzk)[ia]$|czyk$/.test(ml) && csvSurnameCellBeforeName(t, offset, m)) ||
      (/[^aeiouyąęó]nicza$/.test(ml) &&
        RE_ROLE_GEN_BEFORE.test(t.slice(Math.max(0, offset - 16), offset)));
    // rzeczownik pospolity na -czyk („Kluczyk do skrzynki”) tylko bez inicjału przed nim:
    // „J. Kluczyk” na początku wiersza łapie wyłącznie ten przebieg
    if (
      !csvSurname &&
      COMMON_NOUN_LOOKALIKES.has(ml) &&
      !/[A-ZĄĆĘŁŃÓŚŹŻ]\.[ \t]+$/.test(t.slice(Math.max(0, offset - 4), offset)) &&
      lookalikeIsCommonNoun(ctx, t, offset, m)
    )
      return m;
    // „Słowiński Park Narodowy”: człon nazwy parku
    if (RE_FOLLOWED_BY_PARK.test(t.slice(offset + m.length, offset + m.length + 40))) return m;
    const first = m.split('-')[0];
    // słownik łapie też formę z łącznikiem („Nowak-Schmidt”)
    if (
      !csvSurname &&
      !looksLikeSurname(m) &&
      !looksLikeSurname(first) &&
      !surnameBase(m) &&
      !surnameBase(first)
    )
      return m;
    // drugi człon złożenia z wielkiej litery („… Warszawski”) to przymiotnik nazwy
    if (PRECEDED_BY_CAP.test(t.slice(Math.max(0, offset - 40), offset))) return m;
    if (precededByEponym(t, offset)) return m;
    if (precededByAdminLabel(t, offset)) return m;
    if (afterNonPersonContext(t, offset, m, ctx.maskedSurnames)) return m;
    if (placeLocativeAfterW(ctx, m, offset) || placeDateLineAt(ctx, m, offset)) return m;
    ctx.bump('IMIE');
    return ctx.personMask(first);
  });
  // Ostatni przebieg samodzielnego nazwiska przed przebiegami zakotwiczonymi na masce osoby (redact.ts:
  // nazwisko panieńskie, rodzice, pokrewieństwo, imię w nawiasie), więc tu cała osoba „Imię X. Nazwisko”.
  closeGivenInitialSurname(ctx);
}

// ——— Imię z inicjałem drugiego imienia i nazwiskiem („Jan K. Nowak”, „Annie M. NOWAK”) ———

// „Jan K. Nowak” to inicjał drugiego imienia i ma cztery miejsca, wszystkie przed przebiegami
// zakotwiczonymi na masce osoby, żeby „z d. KOWALSKA”, „c. Jana” i „syn Jan K. Nowak” widziały już
// całą osobę:
// - po „Pan/Pani” całość bierze passPersonTrigger (RE_TRIGGER_GIVEN_INITIAL);
// - nazwisko w zwykłym zapisie zakrywa przebieg samodzielnego nazwiska albo passPersonInitial („K.
//   Nowak”), a imię i inicjał dochodzą do tej maski w closeGivenInitialSurname (RE_GIVEN_INITIAL_MASK),
//   którą woła passPersonSoloMorph;
// - nazwisko, którego tamte przebiegi nie widzą (wersaliki, złożenie z homografem), bierze tamże
//   RE_GIVEN_INITIAL_SURNAME;
// - maska nazwiska, która powstaje później, dostaje inicjał i imię w finalizePersons
//   (absorbInitialsAndParticles, potem ponowione closeNameBeforeMask).
// Imię z inicjałem bez nazwiska („Kacpra W.”) bierze RE_GIVEN_INITIAL w passPersonGivenInitial.
// Imię, inicjał drugiego imienia i nazwisko wersalikami albo dwuczłonowe w zwykłym zapisie („Annie M.
// NOWAK”, „Ewa K. Wilk-Nowak”). Pojedyncze nazwisko w zwykłym zapisie ma już maskę z wcześniejszych
// przebiegów, więc wzorzec go nie obejmuje (i nie zjada wyrazu, od którego zaczyna się następne trafienie).
// Odstępy to pojedyncze spacje: tabulator albo koniec wiersza to granica komórki albo nagłówka.
const RE_GIVEN_INITIAL_SURNAME = new RegExp(
  String.raw`(?<![${NM_BOUND}.-])(${CAP_WORD}) [${PL_UP}]\. ` +
    String.raw`(${CAPS_SURNAME}|[${NM_UP}][${NM_LO}]+-[${NM_UP}][${NM_LO}]+)(?![${NM_BOUND}\d-])`,
  'gu',
);
// Do trzech imion, inicjał drugiego imienia i maska nazwiska z wcześniejszego przebiegu („Jan K. [..]”,
// „Wniosek Jana Kazimierza K. [..]”). Pierwsze wyrazy, które nie są imionami, zostają przed maską.
const RE_GIVEN_INITIAL_MASK = new RegExp(
  String.raw`(?<![${NM_BOUND}.-])((?:${CAP_WORD} ){0,2}${CAP_WORD}) [${PL_UP}]\. (${PERSON_MASK_SRC})`,
  'gu',
);
/** Imię, także dwuczłonowe z łącznikiem („Anna-Maria”, „Jana-Pawła”): każdy człon to imię. */
const givenNameLike = (w: string): boolean => w.split('-').every((p) => isFirstNameLike(p));
// Liczba i spacja tuż przed „Maja”: „3 Maja” to data albo ulica, nie imię. Jak dayBeforeMaja
// w finalize.ts: inne imiona-rzeczowniki po liczbie („1 Wiktoria K.”) i liczba przed tabulatorem (kolumna
// Lp.) to numer na liście i imię.
const RE_DAY_BEFORE = /\d[ \u00a0]+$/;
/**
 * Czy wyraz na pozycji `offset` to imię przed inicjałem drugiego imienia (bramka obu reguł „Imię X.
 * Nazwisko”). Forma imienia, która jest też wyrazem pospolitym („Marka”, „Ani”), liczy się jak
 * w domknięciu imienia przy masce (finalizePersons): „Ani” tylko w środku zdania, bo zaczyna też
 * zdanie jako spójnik. „Maja” po liczbie to data („3 Maja K.”).
 */
function givenWordBeforeInitial(name: string, offset: number, t: string): boolean {
  const nl = name.toLowerCase();
  const colliding =
    COLLIDING_NAME_FORMS.has(nl) &&
    (nl !== 'ani' || /\p{Ll}[ \t]+$/u.test(t.slice(Math.max(0, offset - 3), offset)));
  if (!colliding && !givenNameLike(name)) return false;
  const parts = nl.split('-');
  if (parts.some((p) => ROLE_WORDS.has(p) || TITLE_WORDS.has(p) || POLISH_CITIES.has(p)))
    return false;
  return !(nl === 'maja' && RE_DAY_BEFORE.test(t.slice(Math.max(0, offset - 4), offset)));
}
/** Patron („ul. Jana K. Nowaka”, „im. Jana K.”) albo święty przed pierwszym imieniem osoby. */
export function patronBefore(offset: number, t: string): boolean {
  const before = t.slice(Math.max(0, offset - 30), offset);
  return (
    precededByEponym(t, offset) ||
    RE_SAINT_ABBR_NEAR.test(before) ||
    RE_SAINT_WORD_BEFORE.test(before)
  );
}
// Litera z kropką albo łańcuch inicjałów tuż przed imieniem („pkt B. Jan K.”, „W. P. Jan K.”).
const RE_LETTER_DOT_BEFORE = new RegExp(
  `(?<![${NM_BOUND}\\d])(?:[${PL_UP}${PL_LO}]{1,5}\\.)*[${PL_UP}]\\.[ \\t]*$`,
);
// Wyraz z wielkiej litery i odstęp albo znak przestankowy tuż przed imieniem („3 Maja Anna K.”,
// „im. Królowej Jadwigi⏎Anna K.”).
const RE_CAP_WORD_SEP_BEFORE = new RegExp(
  `(?<![${NM_BOUND}])([${PL_UP}][${PL_LO}]+(?:-[${PL_UP}][${PL_LO}]+)*)[^${NM_BOUND}\\d]{1,3}$`,
);
/**
 * Czy maskę osoby można postawić już przed przebiegami zakotwiczonymi na masce. Nie, gdy tuż przed
 * imieniem stoi coś, co domknięcia w finalizePersons wzięłyby wtedy do maski: litera z kropką
 * (wchłanianie inicjałów: „pkt B. [..]”) albo inne imię, także odrzucone tutaj (domknięcie imienia
 * przez koniec wiersza i bez daty: „3 Maja [..]”, „Jadwigi⏎[..]”). Taka osoba czeka na finalizePersons,
 * który wchłania tylko inicjał drugiego imienia i imiona tuż przed nim.
 */
export function leftOfPersonSafe(t: string, at: number): boolean {
  const before = t.slice(Math.max(0, at - 40), at);
  if (RE_LETTER_DOT_BEFORE.test(before)) return false;
  const w = RE_CAP_WORD_SEP_BEFORE.exec(before);
  if (!w || (w.index === 0 && at > 40)) return true;
  return !givenNameLike(w[1]) && !COLLIDING_NAME_FORMS.has(w[1].toLowerCase());
}
/**
 * Czy maska za „Imię X. ” zakrywa w wejściu samo nazwisko. Para w szyku „Nazwisko Imię” następnej osoby
 * („Dziecko: Kacper W. Nowak Anna (matka)”) też stoi za inicjałem, ale imię za nazwiskiem zniknęło pod
 * maską: wtedy imię i inicjał przed nią należą do innej osoby. `lead` to imiona z inicjałem, `after`
 * tekst za maską, `namesAfter` pamięta wynik przejrzenia wejścia dla każdego `lead`: wykaz z tą samą
 * parą „Jan K.” w każdym wierszu przeglądałby wejście od początku przy każdym wierszu (koszt kwadratowy).
 */
function maskIsSurnameOnly(
  raw: string,
  namesAfter: Map<string, Set<string>>,
  lead: string,
  after: string,
): boolean {
  let names = namesAfter.get(lead);
  if (!names) {
    names = new Set();
    for (let i = raw.indexOf(lead); i !== -1; i = raw.indexOf(lead, i + 1)) {
      const at = i + lead.length;
      const nx = RE_WORD_THEN_CAP_WORD.exec(raw.slice(at, at + 60));
      if (nx && givenNameLike(nx[1])) names.add(nx[1]);
    }
    namesAfter.set(lead, names);
  }
  for (const name of names) if (!after.startsWith(` ${name}`)) return false;
  return true;
}
// Wyraz (nazwisko w wejściu) i za nim wyraz z wielkiej litery.
const RE_WORD_THEN_CAP_WORD = /^[\p{L}-]+[ \t]+(\p{Lu}\p{Ll}+)(?![\p{L}-])/u;
/**
 * „Imię X. Nazwisko” pod jedną maską z kluczem nazwiska, zanim przebiegi zakotwiczone na masce osoby
 * zobaczą osobę: inaczej „Anna M. NOWAK z d. KOWALSKA” zostawiała nazwisko panieńskie jawne do drugiego
 * przebiegu, a „syn Jan K. Nowak” dostawał dwie maski (imię od pokrewieństwa, nazwisko osobno).
 */
function closeGivenInitialSurname(ctx: RedactCtx): void {
  if (!/\p{Lu}\. /u.test(ctx.text)) return;
  // „Przyznano Annie M. NOWAK”, „Ewa K. Wilk-Nowak”: inaczej RE_GIVEN_INITIAL w passPersonGivenInitial
  // wziąłby „Annie M.” za imię z inicjałem nazwiska, a nazwisko zostałoby jawne. Przy imieniu, które
  // jest też wyrazem pospolitym („Marka”, „Róża”), każdy człon nazwiska musi być w słowniku nazwisk.
  ctx.text = ctx.text.replace(
    RE_GIVEN_INITIAL_SURNAME,
    (m: string, name: string, sur: string, offset: number, t: string) => {
      if (!givenWordBeforeInitial(name, offset, t) || patronBefore(offset, t)) return m;
      const nl = name.toLowerCase();
      const dictOnly =
        COLLIDING_NAME_FORMS.has(nl) || nl.split('-').some((p) => NOUN_LIKE_FIRST_NAMES.has(p));
      if (!surnameByParts(sur, dictOnly)) return m;
      ctx.bump('IMIE');
      return ctx.personMask(sur);
    },
  );
  // „Jan K. [..]”: imię i inicjał wchodzą do maski nazwiska, która zostaje (klucz z nazwiska).
  const namesAfter = new Map<string, Set<string>>();
  ctx.text = ctx.text.replace(
    RE_GIVEN_INITIAL_MASK,
    (m: string, head: string, mask: string, offset: number, t: string) => {
      // Ten sam zapis stał już w wejściu (ponowny przebieg na wyniku): rozstrzygnięcie pierwszego
      // przebiegu zostaje, jak przy inicjale w finalizePersons.
      if (ctx.raw.includes(m)) return m;
      const { parts, words } = splitWords(head);
      const wordAt = (i: number): number => offset + parts.slice(0, 2 * i).join('').length;
      // imiona od inicjału w lewo; patron i święty rozstrzygają o całej osobie przed pierwszym z nich
      let k = words.length;
      while (k > 0 && givenWordBeforeInitial(words[k - 1], wordAt(k - 1), t)) k--;
      if (k === words.length || patronBefore(wordAt(k), t) || !leftOfPersonSafe(t, wordAt(k)))
        return m;
      const end = offset + m.length;
      if (
        !maskIsSurnameOnly(
          ctx.raw,
          namesAfter,
          m.slice(wordAt(k) - offset, -mask.length),
          t.slice(end, end + 30),
        )
      )
        return m;
      return `${parts.slice(0, 2 * k).join('')}${mask}`;
    },
  );
}

// ——— Imię albo zwrot grzecznościowy z inicjałem nazwiska („Kacpra W.”, „Pani K.”) ———

// Imię z wielkiej litery i jedna wielka litera z kropką. Za inicjałem nie stoi kolejne słowo osoby ani
// dalszy inicjał (inicjał drugiego imienia przed nazwiskiem: closeGivenInitialSurname wyżej).
const RE_GIVEN_INITIAL = new RegExp(
  String.raw`(?<![${NM_BOUND}.-])(${CAP_WORD})[ \t]+([${PL_UP}])\.(?![${NM_BOUND}\d]|[ \t]*[${PL_UP}]\.)`,
  'gu',
);
/**
 * Nazwisko za inicjałem sprawdzane po członach („NOWAK”, „Wilk-Nowak”, „NOWAK-KOWALSKA”): surnameBase
 * całego złożenia zwraca null, a wersalików nie widzą przebiegi samodzielnego nazwiska. Każdy człon to
 * nazwisko ze słownika, z morfologii albo homograf, a co najmniej jeden potwierdza słownik lub
 * morfologia (sam homograf wersalikami, „Jan K. WILK”, bywa wyrazem nagłówka). Z `dictOnly` każdy człon
 * musi być w słowniku nazwisk: tak przy imieniu, które jest też wyrazem pospolitym („Marka K. NOWAKA”).
 */
function surnameByParts(w: string, dictOnly: boolean): boolean {
  if (isFirstNameLike(w)) return false;
  const parts = w.toLowerCase().split('-');
  if (parts.some((p) => p.length < 3 || isNonPersonWord(p) || isGeoAdjective(p))) return false;
  if (dictOnly) return parts.every((p) => !!surnameBase(p));
  return parts.every((p) => surnameShaped(p) || !!homographBase(p)) && parts.some(surnameShaped);
}
// Zwrot grzecznościowy z inicjałem („Pani K. twierdzi”, „u Pana W.”, „p. Z.”). „p.” nie po liczbie,
// nie jako „p.o.” i nie po przyimku, bo „w p. A” to punkt.
const RE_HONORIFIC_INITIAL = new RegExp(
  String.raw`(?<![${NM_BOUND}.])((?:[Pp]an(?:i|a|u|em|ią|ie)?|(?<!(?:\d|(?<![${NM_BOUND}])(?:w|we|z|do|na|ust\.|pkt|art\.|§))[ \t]?)p\.(?!o\.))[ \t]+)([${PL_UP}])\.(?![${NM_BOUND}\d]|[ \t]*[${PL_UP}]\.)`,
  'gu',
);
const RE_SAINT_ABBR_NEAR =
  /(?<!\p{L})(?:[Śś]w|[Bb]ł|NMP|[Ii]m)\.?[ \t]+(?:\p{Lu}\p{Ll}+[ \t]+i[ \t]+)?$/u;
// Liczebnik rzymski za inicjałem: patron albo władca („Pomnik Jana P. II”).
const RE_ROMAN_AFTER = /^[ \t]+[IVX]{1,4}(?!\p{L})/u;
// Kropka skrótu, która kończy też zdanie: koniec tekstu, wiersza albo wielka litera dalej.
const RE_SENTENCE_END_AFTER = /^(?:$|[ \t]*\r?\n|[ \t]+\p{Lu})/u;
// „p.” jako punkt dokumentu: odsyłacz przed nim („zob.”, „patrz”, „por.”, „wg”, „lit. b”, nawias,
// przecinek, łącznik) albo rzeczownik dokumentu w dopełniaczu za literą („p. A. regulaminu”).
const RE_POINT_REF_BEFORE =
  /(?:(?<!\p{L})(?:[Zz]ob|[Pp]atrz|[Pp]or|[Ww]g|[Ww]edług|[Ll]it\.?[ \t]*\p{Ll}|tj|tzn)\.?|[(,;–-])[ \t]*$/u;
const RE_DOC_NOUN_AFTER =
  /^[ \t]*(?:regulamin\p{Ll}*|instrukcj\p{Ll}*|umow\p{Ll}*|załącznik\p{Ll}*|specyfikacj\p{Ll}*|formularz\p{Ll}*|wniosk\p{Ll}*|ustaw\p{Ll}*|rozporządze\p{Ll}*|uchwał\p{Ll}*|statut\p{Ll}*|ogłosze\p{Ll}*|zapytani\p{Ll}*|zarządze\p{Ll}*|protokoł\p{Ll}*|harmonogram\p{Ll}*|opis\p{Ll}*|pism\p{Ll}*|decyzj\p{Ll}*|powyżej|poniżej|wyżej|niżej|SWZ|SIWZ|OPZ)(?!\p{L})/u;
const RE_NEXT_WORD = new RegExp(String.raw`^[ \t]+(${CAP_WORD}|${PERSON_MASK_SRC})`, 'u');
/** Czy za inicjałem stoi dalszy człon osoby (imię, nazwisko, maska), a nie zwykłe słowo albo koniec zdania. */
function personWordAfter(t: string, end: number): boolean {
  const nx = RE_NEXT_WORD.exec(t.slice(end, end + 40));
  if (!nx) return false;
  const w = nx[1];
  return (
    w.startsWith('[') ||
    isFirstNameLike(w) ||
    surnameShaped(w) ||
    isConfirmedSurname(w.toLowerCase())
  );
}
/**
 * Imię albo „Pan/Pani” z inicjałem nazwiska to skrót osoby („szkoła zgłosiła uczniów: Kacpra W.
 * z klasy 2b”, „Pani K. twierdzi”). Patron ulicy, szkoły i święty zostają („ul. Jana P.”, „św. Jana B.”).
 * „Pani K.” dostaje maskę osoby zakrytej w piśmie, której nazwisko zaczyna się tą literą, gdy jest
 * dokładnie jedna; inaczej osobną.
 */
export function passPersonGivenInitial(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !/[\p{Lu}]\./u.test(ctx.text)) return;
  ctx.text = ctx.text.replace(
    RE_GIVEN_INITIAL,
    (m: string, name: string, ini: string, offset: number, t: string) => {
      const nl = name.toLowerCase();
      // Imię-rzeczownik („Wiktoria R.”, „Maja K.”) z inicjałem to też osoba; „pola” to liczba mnoga
      // („Pola A. i B. formularza”), a liczba przed imieniem to data („3 Maja”).
      const nounLike =
        NOUN_LIKE_FIRST_NAMES.has(nl) &&
        (nl === 'pola' || /\d[ \t]*$/.test(t.slice(Math.max(0, offset - 4), offset)));
      if (
        !isFirstNameLike(name) ||
        nounLike ||
        COLLIDING_NAME_FORMS.has(nl) ||
        ROLE_WORDS.has(nl) ||
        TITLE_WORDS.has(nl) ||
        POLISH_CITIES.has(nl)
      )
        return m;
      if (
        precededByEponym(t, offset) ||
        RE_SAINT_ABBR_NEAR.test(t.slice(Math.max(0, offset - 30), offset))
      )
        return m;
      const end = offset + m.length;
      if (
        personWordAfter(t, end) ||
        RE_ROMAN_AFTER.test(t.slice(end, end + 8)) ||
        RE_DOC_NOUN_AFTER.test(t.slice(end, end + 24))
      )
        return m;
      ctx.bump('IMIE');
      const dot = RE_SENTENCE_END_AFTER.test(t.slice(end, end + 3)) ? '.' : '';
      return `${ctx.personMask(`${firstNameLemmas(name)[0] ?? nl} ${ini}`)}${dot}`;
    },
  );
  const byLetter = new Map<string, Set<string>>();
  for (const k of ctx.maskedSurnames) {
    // tylko nazwiska: bez kluczy imienia z inicjałem („kacper w”) i samych imion
    if (!/^\p{Ll}{3,}(?:-\p{Ll}{3,})?$/u.test(k) || POLISH_FIRST_NAMES.has(k)) continue;
    const c = k[0].toUpperCase();
    let s = byLetter.get(c);
    if (!s) byLetter.set(c, (s = new Set()));
    s.add(k);
  }
  ctx.text = ctx.text.replace(
    RE_HONORIFIC_INITIAL,
    (m: string, head: string, ini: string, offset: number, t: string) => {
      const end = offset + m.length;
      if (personWordAfter(t, end)) return m;
      const same = [...(byLetter.get(ini) ?? [])];
      const known = same.length === 1;
      // Sam skrót „p.” bywa punktem dokumentu („zob. p. A.”, „p. B. regulaminu”): osoba tylko wtedy, gdy
      // w piśmie jest dokładnie jedna zakryta osoba o nazwisku na tę literę i nic nie wskazuje na punkt.
      if (
        /^[Pp]\./.test(head) &&
        (!known ||
          RE_POINT_REF_BEFORE.test(t.slice(Math.max(0, offset - 12), offset)) ||
          RE_DOC_NOUN_AFTER.test(t.slice(end, end + 24)))
      )
        return m;
      ctx.bump('IMIE');
      const dot = RE_SENTENCE_END_AFTER.test(t.slice(end, end + 3)) ? '.' : '';
      return `${head}${ctx.personMask(known ? same[0] : `${ini}.`)}${dot}`;
    },
  );
}

// ——— Pseudonim, ksywa, przydomek ———

// „pod pseudonimem „Baryła””, „ksywa „Łysy””, „przezwisko „Mały””: wartość w cudzysłowie do 30 znaków.
// Bez cudzysłowu tylko skrót „ps.” tuż za maską osoby („[..] ps. Baryła”), bo „ps.” na początku zdania to dopisek.
const RE_NICKNAME_QUOTED = new RegExp(
  String.raw`(?<![${NM_BOUND}])((?:[Pp]seudonim(?:u|em|ie|y|ami|ów)?|[Kk]syw(?:a|y|ie|ę|ą|ka|ki|ce|kę|ką)|[Pp]rzezwisk(?:o|a|u|iem)|[Pp]rzydom(?:ek|ka|kiem|ku))(?:[ \t]*:[ \t]*|[ \t]+))([„"«])([^„”"«»\n]{1,30})([”"»])`,
  'gu',
);
const RE_NICKNAME_PS = new RegExp(
  String.raw`((?:${PERSON_MASK_SRC}),?[ \t]+ps\.[ \t]*)([„"«]?)(${CAP_WORD})(?![${NM_BOUND}])([”"»]?)`,
  'gu',
);
// Osoba w tym samym zdaniu przed pseudonimem: maska osoby, rola albo rzeczownik osoby („Oskarżony,
// znany pod pseudonimem”). „Pies o przezwisku”, „Program o pseudonimie”, „Firma działa pod
// pseudonimem” nie mają osoby, więc wartość zostaje.
const RE_PERSON_NOUN =
  /(?<!\p{L})(?:mężczyzn\p{Ll}*|kobiet\p{Ll}*|chłopa\p{Ll}*|chłopiec|chłopc\p{Ll}*|dziewczyn\p{Ll}*|nastolat\p{Ll}*|sprawc\p{Ll}*|sprawczyni|podejrzan\p{Ll}*|oskarżon\p{Ll}*|skazan\p{Ll}*|osadzon\p{Ll}*|sąsiad\p{Ll}*|syn\p{Ll}*|córk\p{Ll}*|brat\p{Ll}*|siostr\p{Ll}*|mąż|męża|mężem|żon\p{Ll}*|ojc\p{Ll}*|ojciec|matk\p{Ll}*|koleg\p{Ll}*|koleżank\p{Ll}*|znajom\p{Ll}*|uczeń|uczni\p{Ll}*|uczennic\p{Ll}*|pacjent\p{Ll}*|klient\p{Ll}*|świad\p{Ll}*|pokrzywdzon\p{Ll}*|poszkodowan\p{Ll}*|osob\p{Ll}*|osób)(?!\p{L})/iu;
const RE_PERSON_MASK_IN = new RegExp(PERSON_MASK_SRC, 'u');
function personBeforeInSentence(t: string, at: number): boolean {
  const back = t.slice(Math.max(0, at - 160), at);
  const cut = Math.max(
    back.lastIndexOf('. '),
    back.lastIndexOf('! '),
    back.lastIndexOf('? '),
    back.lastIndexOf('\n'),
  );
  const head = back.slice(cut + 1);
  if (RE_PERSON_MASK_IN.test(head) || RE_PERSON_NOUN.test(head)) return true;
  return splitWords(head).words.some((w) => ROLE_WORDS.has(w.toLowerCase()));
}
// Czasownik w pierwszej osobie po „ps.” to dopisek („ps. Pozdrawiam”, „ps. Załączam skan”), nie pseudonim.
const RE_VERB_PRESENT_1ST = /\p{Ll}{3,}(?:am|em|ę)$/u;
const RE_SINGLE_CAP_WORD = new RegExp(`^[${PL_UP}][${PL_LO}]{2,}$`, 'u');
/** Pseudonim osoby to jej dana identyfikująca: maska osoby w miejsce wartości, cudzysłów zostaje. */
export function passPersonNickname(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !/pseudonim|ksyw|przezwisk|przydom|ps\./iu.test(ctx.text)) return;
  const single = new Map<string, string>();
  const mask = (head: string, open: string, val: string, close: string): string => {
    if (/^\[/.test(val) || !/\p{L}/u.test(val)) return `${head}${open}${val}${close}`;
    ctx.bump('IMIE');
    const owner = ctx.personMask(`ps ${val}`);
    if (RE_SINGLE_CAP_WORD.test(val)) single.set(val, owner);
    return `${head}${open}${owner}${close}`;
  };
  ctx.text = ctx.text.replace(
    RE_NICKNAME_QUOTED,
    (m, head: string, open: string, val: string, close: string, offset: number, t: string) =>
      personBeforeInSentence(t, offset) ? mask(head, open, val, close) : m,
  );
  ctx.text = ctx.text.replace(
    RE_NICKNAME_PS,
    (m, head: string, open: string, val: string, close: string) =>
      (open && !close) || (!open && close) || (!open && RE_VERB_PRESENT_1ST.test(val))
        ? m
        : mask(head, open, val, close),
  );
  // Dalsze wzmianki pseudonimu z kotwicy w tej samej pisowni („ps. Baryła. Baryła przyszedł.”).
  for (const [val, owner] of single) {
    ctx.text = ctx.text.replace(
      new RegExp(`(?<![${NM_BOUND}-])${val}(?![${NM_BOUND}-])`, 'gu'),
      () => {
        ctx.bump('IMIE');
        return owner;
      },
    );
  }
}

// ——— Rola samorządowa przed nazwiskiem i lista głosowania imiennego ———

// Mandat albo funkcja lokalna przed nazwiskiem („Radny Kmieć poparł”, „Sołtys Hajduk zwołał”,
// „dzielnicowy Witek potwierdził”). Bez kuratora i kierownika: „Kurator Oświaty”, „Kierownik Referatu”.
const RE_LOCAL_ROLE_NAME = new RegExp(
  String.raw`(?<![${NM_BOUND}])((?:[Rr]adn(?:y|a|ego|ej|emu|ym|ą)|[Ss]ołtys(?:a|owi|em)?|[Dd]zielnicow(?:y|ego|emu|ym|a|ej|ą)|[Łł]awni(?:k|ka|kowi|kiem|czka|czki))[ \t]+)(${CAP_WORD})(?![${NM_BOUND}.])`,
  'gu',
);
const NOT_PERSON_AFTER_ROLE = new Set(
  'rady gminy powiatu miasta sejmiku województwa dzielnicy osiedla sołectwa wsi komisji klubu'.split(
    ' ',
  ),
);
// Funkcje, określenia zbiorcze i puste wartości w protokole sesji („Radny Senior”, „Protokolant”,
// „Tłumacz”, „Brak”, „Pozostali”, „Mieszkańcy”): nie są nazwiskami, choć stoją w miejscu osoby.
const PROTOCOL_NON_PERSON = new Set(
  (
    'senior seniorka junior elekt nestor protokolant protokolantka tłumacz tłumaczka biegły biegła ' +
    'wiceprzewodniczący wiceprzewodnicząca kurator kuratorka asystent asystentka sołtys radny radna ' +
    'ławnik ławniczka mieszkańcy mieszkańców goście gość brak nikt nikogo wszyscy pozostali pozostałe inni inne ' +
    'reszta większość jednogłośnie nieobecni obecni'
  ).split(' '),
);
const RE_CONSONANT_FINAL = /[^aeiouyąęó]$/u;
const RE_CAP_AFTER_WORD = /^[ \t]+\p{Lu}/u;
/**
 * Samo nazwisko w mianowniku za rolą albo w wykazie: nie nazwa rzeczy, rola, funkcja ani miejscowość,
 * a do tego nazwisko ze słownika albo wyraz zakończony spółgłoską („Kmieć”, „Hajduk”, „Witek”).
 * Dopełniacz klubu, dzielnicy i wsi („Lewicy”, „Śródmieścia”, „Mokotowa”, „Bukowiny”), przymiotnik
 * funkcji („Powiatowy”, „Miejski”) i liczba mnoga („Mieszkańcy”) kończą się samogłoską, więc zostają.
 */
const bareSurnameCandidate = (w: string): boolean => {
  const l = w.toLowerCase();
  if (
    NOT_PERSON_AFTER_ROLE.has(l) ||
    PROTOCOL_NON_PERSON.has(l) ||
    ROLE_WORDS.has(l) ||
    TITLE_WORDS.has(l) ||
    LEGAL_ENTITY_WORDS.has(l) ||
    NON_SURNAME_ADJ.has(l) ||
    isGeoAdjective(l) ||
    POLISH_CITIES.has(l) ||
    TABLE_HEADER_WORDS.has(l) ||
    RE_INSTITUTION_WORD.test(l)
  )
    return false;
  return isConfirmedSurname(l) || RE_CONSONANT_FINAL.test(l);
};
// Lista głosowania albo obecności w jednym wierszu („za (11): Bielecka, Dudek, …”, „Obecni: …”).
const RE_VOTE_LIST_LINE =
  /^([ \t]*(?:[-–•*][ \t]*)?(?:[Zz]a|[Pp]rzeciw|[Ww]strzymał\p{Ll}*[ \t]+się|[Oo]becn\p{Ll}*|[Nn]ieobecn\p{Ll}*|[Gg]łosował\p{Ll}*[ \t]+(?:za|przeciw))[ \t]*(?:\(\d{1,3}\)[ \t]*)?:[ \t]*)([^\n]+)$/gmu;
// Separator tylko od początku odstępu: bez lookbehindu każda pozycja w długim ciągu spacji zaczynała
// próbę od nowa (czas kwadratowy).
const RE_LIST_SEP = /((?<![ \t])[ \t]*,[ \t]*|(?<![ \t])[ \t]+(?:i|oraz)[ \t]+)/u;
/** Końcówka wiersza listy: odstęp, jeden znak interpunkcji, odstęp (bez wyrażenia od każdej pozycji). */
function listLineEnd(body: string): string {
  let i = body.length;
  while (i > 0 && (body[i - 1] === ' ' || body[i - 1] === '\t')) i--;
  if (i > 0 && ',.;'.includes(body[i - 1])) i--;
  while (i > 0 && (body[i - 1] === ' ' || body[i - 1] === '\t')) i--;
  return body.slice(i);
}
const RE_PERSON_MASK_ITEM = new RegExp(`^(?:${PERSON_MASK_SRC})$`, 'u');
const RE_BARE_CAP_ITEM = /^\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?$/u;
export function passPersonLocalRole(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(
    RE_LOCAL_ROLE_NAME,
    (m: string, head: string, w: string, offset: number, t: string) => {
      const after = t.slice(offset + m.length, offset + m.length + 30);
      if (
        !bareSurnameCandidate(w) ||
        RE_CAP_AFTER_WORD.test(after) ||
        precededByEponym(t, offset + head.length)
      )
        return m;
      if (!RE_PAST_VERB_AFTER.test(after) && !isConfirmedSurname(w.toLowerCase())) return m;
      ctx.bump('IMIE');
      return `${head}${ctx.personMask(w)}`;
    },
  );
}
/**
 * Lista głosowania albo obecności w jednym wierszu, w której co najmniej połowa pozycji to już osoby:
 * pojedyncze nazwiska też są osobami („za (11): [..], Dudek, [..], Hajduk”). Po rozlaniu osób, bo dopiero
 * wtedy widać, ile pozycji to osoby z pisma.
 */
export function passPersonVoteList(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  ctx.text = ctx.text.replace(RE_VOTE_LIST_LINE, (m: string, head: string, body: string) => {
    const end = listLineEnd(body);
    const parts = body.slice(0, body.length - end.length).split(RE_LIST_SEP);
    const items = parts.filter((_, i) => i % 2 === 0);
    const masked = items.filter((x) => RE_PERSON_MASK_ITEM.test(x)).length;
    if (masked < 2 || masked * 2 < items.length) return m;
    let changed = false;
    for (let i = 0; i < parts.length; i += 2) {
      const x = parts[i];
      if (RE_BARE_CAP_ITEM.test(x) && bareSurnameCandidate(x)) {
        parts[i] = ctx.personMask(x);
        ctx.bump('IMIE');
        changed = true;
      }
    }
    return changed ? `${head}${parts.join('')}${end}` : m;
  });
}
