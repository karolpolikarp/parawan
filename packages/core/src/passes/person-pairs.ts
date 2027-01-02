// Imię i nazwisko z heurystyk par: małżonkowie, ciągi imion, zdrobnienia, szyk „Nazwisko Imię",
// zapis rekordu, małe litery i nazwisko panieńskie; ochrona postaci literackich.
import {
  foldAsciiChar,
  HOMOGRAPH_SURNAMES,
  homographBase,
  isConfirmedSurname,
  isGeoAdjective,
  looksLikeSurname,
  NON_SURNAME_ADJ,
  normalizeSurnameKey,
  RE_PL_DIACRITIC_G,
  surnameBase,
  surnameShaped,
} from '../surnames.js';
import { CAP_WORD, LIST_BULLET, NM_BOUND, PERSON_MASK_SRC, PL_LO, PL_UP } from '../charset.js';
import { protectSpan, type RedactCtx } from '../context.js';
import { FORM_LABEL_WORDS } from '../dict/forms.js';
import { TABLE_HEADER_WORDS, TSV_NOT_SURNAME } from '../dict/headers.js';
import {
  COLLIDING_NAME_FORMS,
  EXTRA_NAME_FORMS,
  FOREIGN_GIVEN_NAMES,
  givenNameCases,
  isDiminutiveName,
  isFirstNameGenitive,
  isFirstNameLike,
  isMaleFirstNameGenitive,
  NOUN_LIKE_FIRST_NAMES,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import { firstNameLemmas } from './person-propagate.js';
import { POLISH_CITIES } from '../dict/places.js';
import {
  afterNonPersonContext,
  EPONYM_HEADS,
  eponymFits,
  precededByAdminLabel,
  precededByEponym,
  RE_INSTITUTION_WORD,
  RE_STREET_WORD,
  saintWithContext,
} from '../guards/eponyms.js';
import {
  CAPS_REVERSED_HEAD_EXCL,
  CAPS_ROLE_OBLIQUE,
  capsOrgHead,
  cellEndsAt,
  cellStartsBefore,
  HOMOGRAPH_PAIR_EXCL,
  institutionLabelBefore,
  LIST_HEAD_NOT_SURNAME,
  MAIDEN_NOT_SURNAME,
  ORG_HEAD_WORDS,
  PATRON_GEN_HEADS,
  personListItemAt,
  personSlotBefore,
  RE_PAST_VERB_AFTER,
  RE_ROLE_LABEL_BEFORE,
  RE_SAINT_WORD_BEFORE,
} from '../guards/person-context.js';
import {
  columnGapBetween,
  headAgreesWithAdjective,
  LEGAL_ENTITY_WORDS,
  NON_NAME_LEADERS,
  NOUN_NAME_LEADERS,
  OWNER_FIRM_HEADS,
  PARTY_ROLE_WORDS,
  PROPER_NAME_HEADS,
  properNamePairIsPerson,
  RE_AFTER_PARTY_ADJ,
  RE_BLUE_CARD_NAME,
  blueCardAgrees,
  RE_FOLLOWED_BY_PARK,
  RE_NEXT_CAP_WORD_1SP,
  RE_PLURAL_PERSON_ROLE_BEFORE,
  RE_VERB_1ST_PERSON,
  ROLE_WORDS,
  TITLE_WORDS,
} from '../guards/roles.js';
import { RE_PATRON_ROMAN_REF_BEFORE, rynekNoNotHouse } from '../guards/address-context.js';
import { inBiblicalSentence, KIN_SRC, SOCIAL_SRC } from '../guards/kinship.js';
import { isPersonRoleValue, NOUN_LIKE_NAMES_IN_TITLES } from '../guards/person-values.js';
import {
  RE_DECLINED_NOM_SURNAME,
  RE_LOWER_RUN,
  RE_NEXT_CAP_WORD_SP,
  RE_NON_PL_LETTER,
  RE_PAIR,
  RE_SPOUSES,
  RE_SPOUSES_LISTED,
  RE_SURNAME_OBLIQUE,
} from '../person-patterns.js';
import { splitWords } from '../util.js';
import { RE_FUNCTION_WORD_START } from './health.js';

// Ostatni wyraz przed pozycją; grupa 2 to dwukropek etykiety („Świadek: ").
const RE_PREV_TOKEN = /(\p{L}+)\.?[ \t]*(:?)[ \t]*$/u;

// Role procesowe i umowne (też w dopełniaczu) przed toponimem-nazwiskiem („od uczestnika Kazimierza
// Dolnego"); uzupełnia ROLE_WORDS.
const RE_TOPONYM_PERSON_ROLE =
  /^(?:pracodawc\p{L}*|dzierżawc\p{L}*|wydzierżawiając\p{L}*|uczestnik\p{L}*|pozwan\p{L}*|powod\p{L}*|wnioskodawc\p{L}*|oskarżon\p{L}*|świadk\p{L}*|pełnomocnik\p{L}*|najemc\p{L}*|wynajmując\p{L}*|zleceniobiorc\p{L}*|zleceniodawc\p{L}*|dłużnik\p{L}*|wierzyciel\p{L}*|właściciel\p{L}*|pracownik\p{L}*|sprzedawc\p{L}*|nabywc\p{L}*|kupując\p{L}*|obywatel\p{L}*|lokator\p{L}*)$/u;
// Dane osoby tuż za ciągiem („Kazimierz Dolny (PESEL …)", „…, ur. 03.03.1950").
const RE_PERSON_DATA_AHEAD =
  /^[ \t]*(?:[,(][ \t]*)?(?:PESEL|ur\.|urodzon|zam\.|zamieszka|syn |córka )/iu;
// Początek wiersza albo punkt listy („1. ", „- ") przed wpisem.
const RE_LINE_HEAD_ONLY = new RegExp(`(?:^|\\n)[ \\t]*${LIST_BULLET}$`);
/**
 * Czy wpis „Przymiotnik-ze-stoplisty Imię" to osoba w szyku „Nazwisko Imię" („Wnioskodawca:
 * Białowieski Jan")? Przymiotnik odmiejscowy bywa nazwiskiem (Mazowiecki, Rybacki), więc mocna kotwica
 * osoby wygrywa ze stoplistą: rola z dwukropkiem, „Pan/Pani", dane osoby za wpisem albo sam wpis
 * w wierszu listy. W samym wierszu imię-rzeczownik z typowej nazwy („Olimpijska Nadzieja") nie wystarcza.
 */
function stoplistedSurnameAnchored(
  t: string,
  offset: number,
  m: string,
  w1: string,
  w2: string,
): boolean {
  const w1l = w1.toLowerCase();
  const w2l = w2.toLowerCase();
  if (!RE_DECLINED_NOM_SURNAME.test(w1l) || !isGeoAdjective(w1l)) return false;
  if (!POLISH_FIRST_NAMES.has(w2l) || isFirstNameGenitive(w2l)) return false;
  const end = offset + m.length;
  if (RE_PERSON_DATA_AHEAD.test(t.slice(end, end + 24))) return true;
  // wycięte okno nie zaczyna wiersza; znak \0 blokuje „^" w RE_LINE_HEAD_ONLY
  const before = (offset > 40 ? '\0' : '') + t.slice(Math.max(0, offset - 40), offset);
  const label = RE_ROLE_LABEL_BEFORE.exec(before)?.[1]?.toLowerCase();
  if (label && (ROLE_WORDS.has(label) || RE_TOPONYM_PERSON_ROLE.test(label))) return true;
  if (/(?<!\p{L})(?:pan|pani|panna)[ \t]+$/iu.test(before)) return true;
  // komórka CSV/TSV w szyku „Nazwisko Imię" („1;Poleski Marek;ul. Leśna 7")
  if (
    cellStartsBefore(t, offset) &&
    /[;|\t]/.test(t.slice(Math.max(0, offset - 3), offset)) &&
    /^[ \t]*[;|\t]/.test(t.slice(end, end + 4))
  )
    return true;
  if (NOUN_LIKE_NAMES_IN_TITLES.has(w2l) || !RE_LINE_HEAD_ONLY.test(before)) return false;
  const after = t.slice(end, end + 40);
  return (
    /^[ \t]*[\r\n,;\t]/.test(after) || (end + after.length >= t.length && /^[ \t]*$/.test(after))
  );
}

// „Nazwisko, Imię[ Imię]": przecinek bez odstępu przed nim, po nim odstęp (CSV „Kowalski,Jan"
// to dwie kolumny, nie jedna komórka).
const RE_PAIR_COMMA = new RegExp(
  `(?<![${NM_BOUND}-])(${CAP_WORD}),[ \\t]+(${CAP_WORD})(?:[ \\t]+(${CAP_WORD}))?(?![${NM_BOUND}])`,
  'g',
);
/**
 * Czy „Nazwisko, Imię" to jedna osoba zapisana jak w rekordzie? Para musi stanowić całą komórkę,
 * imię być w mianowniku (w prozie „z Kowalskim, Janem i Anną" to dwie osoby), a pierwszy wyraz mieć
 * dowód nazwiska (słownik, końcówka, homograf). Sam nagłówek „Do:" dowodem nie jest: „Do: Sekretariat,
 * Ewa" zostaje.
 */
function commaPairIsPerson(
  t: string,
  offset: number,
  m: string,
  w1: string,
  w2: string,
  w3: string | undefined,
): boolean {
  const w1l = w1.toLowerCase();
  const w2l = w2.toLowerCase();
  if (!POLISH_FIRST_NAMES.has(w2l) || (w3 && !POLISH_FIRST_NAMES.has(w3.toLowerCase())))
    return false;
  if (!cellStartsBefore(t, offset) || !cellEndsAt(t, offset + m.length)) return false;
  if (
    isFirstNameLike(w1) ||
    TITLE_WORDS.has(w1l) ||
    ROLE_WORDS.has(w1l) ||
    LEGAL_ENTITY_WORDS.has(w1l) ||
    LEGAL_ENTITY_WORDS.has(w2l)
  )
    return false;
  if (isGeoAdjective(w1l) || LIST_HEAD_NOT_SURNAME.has(w1l)) return false;
  const parts = w1l.split('-');
  const proven = parts.some(surnameShaped);
  // homograf tylko z imieniem, które nie jest też rzeczownikiem („Kwiaty: Kalina, Róża")
  const homograph = !NOUN_LIKE_FIRST_NAMES.has(w2l) && parts.some((p) => HOMOGRAPH_SURNAMES.has(p));
  if (!proven && !homograph) return false;
  if (institutionLabelBefore(t, offset)) return false;
  return !precededByEponym(t, offset);
}

/**
 * Zdrobnienia celowo spoza POLISH_FIRST_NAMES (kraj „Kuba", „Ada" jako język programowania, krótkie
 * „Ola/Iza/Ela"). Tylko mianownik i tylko w parze z potwierdzonym nazwiskiem: wpis do słownika imion
 * dałby formy „Kubie/Kubą" i każdy wyraz z wielkiej litery po „Kuba" jako nazwisko.
 */
const PAIR_ONLY_NICKNAMES = 'Kuba|Ola|Ula|Iza|Ela|Ala|Aga|Ada|Kaja|Majka|Mati|Maks|Jasiek';
const RE_NICK_PAIR = new RegExp(
  `(?<![${NM_BOUND}-])(${PAIR_ONLY_NICKNAMES})[ \\t]+(${CAP_WORD})(?![${NM_BOUND}])`,
  'g',
);
/**
 * Czy „Zdrobnienie Nazwisko" to osoba? Sam homograf („Kuba Lis") bez kotwicy nie wystarcza, przymiotnik
 * odmiejscowy („Ola Polska") i kontekst ulicy czy patrona też nie. Imię za nazwiskiem („Kierunek: Kuba
 * Nowak Jan") oznacza szyk „Nazwisko Imię", w którym zdrobnienie stoi przed osobą.
 */
function nicknamePairIsPerson(t: string, offset: number, m: string, w2: string): boolean {
  const parts = w2.toLowerCase().split('-');
  if (
    parts.some(
      (p) =>
        LEGAL_ENTITY_WORDS.has(p) || ROLE_WORDS.has(p) || TITLE_WORDS.has(p) || isGeoAdjective(p),
    )
  )
    return false;
  // w nazwisku dwuczłonowym homograf obok potwierdzonego członu też jest nazwiskiem („Nowak-Lis")
  if (
    !parts.some(surnameShaped) ||
    !parts.every((p) => surnameShaped(p) || (parts.length > 1 && HOMOGRAPH_SURNAMES.has(p)))
  )
    return false;
  if (precededByEponym(t, offset) || precededByAdminLabel(t, offset)) return false;
  if (afterNonPersonContext(t, offset, w2)) return false;
  const next = RE_NEXT_CAP_WORD_SP.exec(t.slice(offset + m.length, offset + m.length + 40))?.[1];
  return !(next && isFirstNameLike(next));
}

const RE_MAIL_HEADER_HEAD = /^\s*(to|do|od|from|cc|dw|odbiorca|nadawca|adresat|wysłano|sent)\s*:/i;
/** Początki wierszy tekstu, rosnąco; liczone raz na przebieg, przeszukiwane binarnie. */
function lineStartsOf(t: string): number[] {
  const starts = [0];
  for (let i = t.indexOf('\n'); i !== -1; i = t.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}
/**
 * Czy wiersz z pozycją `offset` zaczyna się nagłówkiem wiadomości („To:", „Do:")? Początek wiersza
 * z tablicy `starts` (wyszukiwanie binarne), bo wiersz „Do:" z Outlooka bywa bardzo długi.
 */
function inMailHeaderLine(t: string, offset: number, starts: number[]): boolean {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  const ls = starts[lo];
  // etykieta stoi na początku wiersza, więc wystarczy jego początek
  return RE_MAIL_HEADER_HEAD.test(t.slice(ls, Math.min(offset, ls + 64)));
}
// Nazwę instytucji z imieniem w środku po samej roli („Prezes Klubu Lech Poznań", „Prezes Zarządu
// Firmy Adam Sp. z o.o.") zdradza wyraz kończący nazwę firmy albo forma prawna za nim. Sama instytucja
// w dopełniaczu niczego nie rozstrzyga: „Prezes Zarządu Spółki Anna Wrona" to członek zarządu.
const COMPANY_TAIL_WORDS = new Set<string>(
  (
    'trans bud meble moda holding group grupa browary dystrybucja logistics logistyka service serwis ' +
    'auto med invest development consulting design studio system systems tech media travel transport ' +
    'energia sport'
  ).split(' '),
);
const RE_LEGAL_FORM_AHEAD =
  /^[ \t]*(?:\.[ \t]*)?(?:S\.?A\.?|[Ss][Pp]\.|[Ss]\.?[Cc]\.|S\.?K\.?A\.?|Group|Holding)(?![\p{L}])/u;
// Tytuły duchowne między głową nazwy a imieniem patrona („Muzeum ks. Jerzego Popiełuszki"): głową
// jest wyraz przed nimi.
const RE_CLERIC_RANKS_TAIL = /(?:(?<!\p{L})(?:ks|bł|św|sw|bp|abp|kard|o)\.[ \t]*)+$/iu;
// Głowy nazw z PATRON_GEN_HEADS, które pisane małą literą oznaczają grupę ludzi kierowaną przez osobę
// w dopełniaczu („zespół Anny Lis”, „drużyna Jana Wróbla”). Bez „nagroda”, „fundacja”, „konkurs”:
// te nawet małą literą częściej noszą imię patrona.
const PEOPLE_GROUP_HEADS = new Set<string>(
  'zespół drużyna chór orkiestra komitet hufiec koło kółko'.split(' '),
);
// Te z nich, które wielką literą na początku zdania, wiersza albo punktu listy („Zespół Adama Kota
// wykonał audyt”, „- Zespół Anny Lis: 3 osoby”) też zwykle znaczą grupę roboczą. „Chór”, „Orkiestra”
// czy „Hufiec” wielką literą to częściej nazwa własna z patronem, więc ich tu nie ma.
const WORK_GROUP_HEADS = new Set<string>('zespół drużyna komitet'.split(' '));
// Początek zdania, wiersza albo punktu listy tuż przed głową nazwy (z początkiem tekstu i bez niego).
const RE_LEAD_START_TEXT = /(?:^|[.!?:;](?=[ \t])|\n)[ \t]*(?:(?:[-–•*]|\d{1,3}[.)])[ \t]+)?$/u;
const RE_LEAD_START = /(?:[.!?:;](?=[ \t])|\n)[ \t]*(?:(?:[-–•*]|\d{1,3}[.)])[ \t]+)?$/u;
// Nazwiska postaci, od których zespoły, drużyny i komitety biorą nazwę (dopełniacz, małe litery):
// „zespół Marii Skłodowskiej-Curie”, „drużyna Lecha Wałęsy” to patroni, nie kierownicy grupy.
const GROUP_PATRON_SURNAMES_GEN = new Set<string>(
  (
    'kościuszki moniuszki skłodowskiej curie wałęsy kiepury kopernika chopina mickiewicza słowackiego sienkiewicza ' +
    'piłsudskiego paderewskiego matejki sobieskiego jagiełły konopnickiej wyspiańskiego kochanowskiego norwida ' +
    'żeromskiego reymonta szymanowskiego wieniawskiego lutosławskiego fredry krasickiego orzeszkowej popiełuszki ' +
    'wojtyły korczaka pileckiego andersa sikorskiego dmowskiego traugutta pułaskiego dąbrowskiego'
  ).split(' '),
);
/**
 * Czy głowa grupy ludzi tuż przed parą „Imię Nazwisko” w dopełniaczu wskazuje osobę („wykonał zespół
 * Joanny Sikory”), a nie patrona nazwy własnej („Koncert dał Chór Jana Lisa”)? Nazwiskiem jest
 * pierwszy wyraz za imionami („zespół Joanny Marii Sikory”), a w nazwisku z łącznikiem każdy człon
 * („drużyna Anny Nowak-Lis”). Po „zespół”, „drużyna”, „komitet” małą literą wystarczy nazwisko spoza
 * listy patronów i spoza nazw miejscowości („zespół Ewy Zimy”, ale „drużyna Lecha Poznań”). Po
 * pozostałych głowach i wielką literą na początku zdania tylko nazwisko, które jest też zwykłym słowem
 * („Sikora”, „Wróbel”, „Lis”): „chór Stanisława Moniuszki”, „hufiec Tadeusza Kościuszki” zostają jawne.
 */
function peopleGroupHeadBefore(t: string, offset: number, parts: string[], start: number): boolean {
  let k = start + 1;
  while (
    2 * k < parts.length &&
    isFirstNameGenitive(parts[2 * k].toLowerCase()) &&
    isFirstNameLike(parts[2 * k])
  )
    k++;
  const surname = parts[2 * k];
  if (!surname || isFirstNameLike(surname)) return false;
  const members = surname.split('-').filter(Boolean);
  if (!members.length) return false;
  const homograph = members.some((p) => !!homographBase(p));
  const from = Math.max(0, offset - 60);
  const full = t.slice(from, offset) + parts.slice(0, 2 * start).join('');
  const hm = /(\p{L}+) +$/u.exec(full);
  if (!hm) return false;
  const raw = hm[1];
  const head = raw.toLowerCase();
  if (raw === head) {
    if (!PEOPLE_GROUP_HEADS.has(head)) return false;
    if (homograph) return true;
    // nazwisko spoza słownika homografów tylko po głowie grupy roboczej i bez śladu patrona albo klubu
    return (
      WORK_GROUP_HEADS.has(head) &&
      members.every(
        (p) =>
          /^\p{Lu}\p{Ll}+$/u.test(p) &&
          !GROUP_PATRON_SURNAMES_GEN.has(p.toLowerCase()) &&
          !POLISH_CITIES.has(p.toLowerCase()),
      )
    );
  }
  if (!homograph) return false;
  if (!WORK_GROUP_HEADS.has(head) || raw !== raw[0] + raw.slice(1).toLowerCase()) return false;
  return (from === 0 ? RE_LEAD_START_TEXT : RE_LEAD_START).test(full.slice(0, hm.index));
}
// Głowa nazwy placówki publicznej albo organizacji w dowolnym przypadku, od wielkiej litery, oraz
// przymiotnik w nazwie szkoły („Podstawowej”, „Ogólnokształcącego”). Bez przychodni, gabinetu,
// zakładu i klubu: tak zaczynają się firmy z imieniem i nazwiskiem właściciela. Sama głowa patrona
// nie daje: „dyrektor Szkoły Podstawowej Anny Lis”, „Pacjent Szpitala Jana Wróbla”, „Pracownica
// Biblioteki Ewy Mazur” to osoba w roli przy placówce. Patronem jest tylko postać ze słownika
// (PUBLIC_PATRON_PAIRS_GEN), bez kotwicy „im.” imię po nazwie placówki zostaje osobą.
const RE_PUBLIC_FACILITY_OBLIQUE =
  /^(?:Uniwersyte|Politechni|Akademi|Szkoł|Szkol|Liceum|Gimnazj|Techni[kc]|Przedszkol|Instytu|Szpital|Muze|Teatr|Filharmoni|Bibliotec|Bibliotek|Fundacj|Stowarzysze|Parafi|Hospicj|Ośrod|Podstawow|Ogólnokształcąc|Specjaln)\p{L}*$/u;
// Patroni szkół, uczelni, szpitali, bibliotek, teatrów i fundacji jako para „imię nazwisko”
// w dopełniaczu (małe litery): postaci, od których placówki w całej Polsce biorą nazwę bez „im.”
// („Uniwersytet Mikołaja Kopernika”, „Szkoła Podstawowa Marii Konopnickiej”, „Fundacja Anny
// Dymnej”). Para, a nie samo nazwisko, bo „Pacjent Szpitala Jana Dąbrowskiego” to osoba.
const PUBLIC_PATRON_PAIRS_GEN = new Set<string>(
  (
    'mikołaja kopernika|adama mickiewicza|juliusza słowackiego|henryka sienkiewicza|marii konopnickiej|' +
    'marii skłodowskiej-curie|marii curie-skłodowskiej|jana kochanowskiego|tadeusza kościuszki|józefa piłsudskiego|' +
    'fryderyka chopina|stanisława moniuszki|jana matejki|jana paderewskiego|ignacego paderewskiego|' +
    'stanisława wyspiańskiego|cypriana norwida|kamila norwida|stefana żeromskiego|władysława reymonta|' +
    'karola szymanowskiego|henryka wieniawskiego|witolda lutosławskiego|aleksandra fredry|ignacego krasickiego|' +
    'elizy orzeszkowej|jerzego popiełuszki|karola wojtyły|janusza korczaka|witolda pileckiego|władysława andersa|' +
    'władysława sikorskiego|romana dmowskiego|romualda traugutta|kazimierza pułaskiego|henryka dąbrowskiego|' +
    'jarosława dąbrowskiego|jana kiepury|anny dymnej|maksymiliana kolbego|stefana wyszyńskiego|piotra skargi|' +
    'stanisława staszica|hugona kołłątaja|jana zamoyskiego|kazimierza jagiellończyka|stefana batorego|' +
    'bolesława chrobrego|władysława łokietka|jędrzeja śniadeckiego|jana śniadeckiego|bolesława prusa|' +
    'juliana tuwima|jana brzechwy|kornela makuszyńskiego|jana kasprowicza|mikołaja reja|adama asnyka|' +
    'kamila baczyńskiego|krzysztofa baczyńskiego|zbigniewa herberta|czesława miłosza|wisławy szymborskiej|' +
    'heleny modrzejewskiej|wojciecha bogusławskiego|juliusza osterwy|ludwika solskiego|stefana jaracza|' +
    'mieczysława karłowicza|feliksa nowowiejskiego|władysława broniewskiego|ildefonsa gałczyńskiego|' +
    'konstantego gałczyńskiego|ignacego kraszewskiego|józefa kraszewskiego|zofii nałkowskiej|marii dąbrowskiej|' +
    'jarosława iwaszkiewicza|kazimierza przerwy-tetmajera|józefa bema|jana kilińskiego|leopolda okulickiego|' +
    'stefana roweckiego|emila fieldorfa|augusta fieldorfa|wincentego witosa|ignacego daszyńskiego|' +
    'gabriela narutowicza|wojciecha korfantego|józefa hallera|ireny sendlerowej|adama chmielowskiego|' +
    'stanisława konarskiego|józefa wybickiego|ludwika zamenhofa|ignacego łukasiewicza|karola marcinkowskiego|' +
    'ludwika rydygiera|tytusa chałubińskiego|leona koźmińskiego|andrzeja modrzewskiego|emilii plater|' +
    'jana długosza|ignacego mościckiego|hipolita cegielskiego|karola miarki|lecha wałęsy|eugeniusza kwiatkowskiego'
  ).split('|'),
);
/** Czy imiona od `start` i nazwisko za nimi to znany patron placówki (pierwsze albo ostatnie imię
 *  z nazwiskiem: „Krzysztofa Kamila Baczyńskiego”)? */
function knownPatronAt(parts: string[], start: number): boolean {
  let k = start + 1;
  while (
    2 * k < parts.length &&
    isFirstNameGenitive(parts[2 * k].toLowerCase()) &&
    isFirstNameLike(parts[2 * k])
  )
    k++;
  const surname = parts[2 * k]?.toLowerCase();
  if (!surname) return false;
  return (
    PUBLIC_PATRON_PAIRS_GEN.has(`${parts[2 * start].toLowerCase()} ${surname}`) ||
    PUBLIC_PATRON_PAIRS_GEN.has(`${parts[2 * (k - 1)].toLowerCase()} ${surname}`)
  );
}
/**
 * Czy imię na pozycji `start` ciągu to imię patrona: świętego („Sobór św. Jerzego Zwycięzcy") albo
 * obiektu lub instytucji („Pomnik Jerzego Popiełuszki")? Drugie tylko w przypadku zależnym; osobę
 * w mianowniku za nazwą instytucji rozstrzyga nameSeqTail. Numer domu za parą nie czyni z niej patrona:
 * ulicę z numerem obsługuje wcześniej patronStreetWithNumber.
 */
function patronFirstNameAt(t: string, offset: number, parts: string[], start: number): boolean {
  const before = t.slice(Math.max(0, offset - 30), offset) + parts.slice(0, 2 * start).join('');
  if (RE_SAINT_WORD_BEFORE.test(before)) return true;
  const sw = parts[2 * start].toLowerCase();
  if (POLISH_FIRST_NAMES.has(sw) && !isFirstNameGenitive(sw)) return false;
  // głowa nazwy w tej samej komórce: „Nagroda⇥Jana Lisa⇥Kraków" to kolumna nagrody i laureat
  const prev = /(\p{L}+)\.? +$/u.exec(before)?.[1]?.toLowerCase();
  // grupa ludzi tej osoby, a nie nazwa własna z patronem („wykonał zespół Joanny Sikory”)
  if (prev && PEOPLE_GROUP_HEADS.has(prev) && peopleGroupHeadBefore(t, offset, parts, start))
    return false;
  if (prev && PATRON_GEN_HEADS.has(prev)) return true;
  // nazwa placówki publicznej w innym przypadku, wielką literą („na Uniwersytecie Mikołaja Kopernika”,
  // „w Szkole Podstawowej Marii Konopnickiej”, „Fundacją Anny Dymnej”): imię w dopełniaczu to patron
  const prevRaw = /(\p{L}+) +$/u.exec(before)?.[1];
  if (prevRaw && RE_PUBLIC_FACILITY_OBLIQUE.test(prevRaw) && knownPatronAt(parts, start))
    return true;
  const ranks = RE_CLERIC_RANKS_TAIL.exec(before);
  if (ranks) {
    const head = /(\p{L}+)\.?[ \t]+$/u.exec(before.slice(0, ranks.index))?.[1]?.toLowerCase();
    if (head && PATRON_GEN_HEADS.has(head)) return true;
  }
  return false;
}
/**
 * Maska ciągu wyrazów osoby od `from` do `to` (indeksy wyrazów w podziale z separatorami). Tabulator
 * w ciągu to granica komórki TSV („Adam⇥Kowalczyk⇥Magazynier"): każda komórka dostaje własną maskę
 * z tym samym kluczem, a tabulatory zostają, żeby dane nie przesunęły się pod cudze nagłówki.
 */
function maskCells(parts: string[], from: number, to: number, mask: string): string {
  let out = mask;
  for (let i = from; i < to; i++)
    if (parts[2 * i + 1].includes('\t')) out += parts[2 * i + 1] + mask;
  return out;
}
/** Para „W1⇥W2" zamaskowana w całości: przy tabulatorze maska w każdej komórce (patrz maskCells). */
function pairCellMask(m: string, w2: string, mask: string): string {
  const gap = /[ \t]+$/.exec(m.slice(0, m.length - w2.length))?.[0] ?? '';
  return gap.includes('\t') ? `${mask}${gap}${mask}` : mask;
}
/**
 * Szyk „Nazwisko-homograf Imię" na miejscu osoby („Pacjent: Wilk Jadwiga", „1. Mazur Grzegorz –
 * Kierownik"). Imię w mianowniku, homograf spoza kalendarza, urzędów i narodowości; bez etykiety albo
 * numeru wpisu („Kot Anny spał", „Król Zygmunt August") nie.
 */
function reversedHomographAnchored(t: string, offset: number, w1l: string, w2l: string): boolean {
  if (
    !POLISH_FIRST_NAMES.has(w2l) ||
    isMaleFirstNameGenitive(w2l) ||
    NOUN_LIKE_FIRST_NAMES.has(w2l)
  )
    return false;
  const hb = homographBase(w1l);
  if (
    !hb ||
    hb !== w1l ||
    HOMOGRAPH_PAIR_EXCL.has(hb) ||
    CAPS_REVERSED_HEAD_EXCL.has(hb) ||
    isFirstNameLike(w1l)
  )
    return false;
  return personSlotBefore(t, offset);
}
// Postacie literackie znane pod imieniem z przydomkiem („Przygody Tomka Sawyera", „Kubuś Puchatek"):
// odmiana zdrobnień czyni z nich osobę w prozie. Zbiór zamknięty, tylko pary, których nie nosi strona
// pisma („Michał Anioł" to też zwykłe imię i nazwisko, więc go tu nie ma). Rola, etykieta albo dane
// osoby przy parze rozstrzygają za osobą. Para trafia za sentinel URL i wraca jawna na końcu.
const FICTIONAL_PAIRS_SRC = [
  'tom(?:ek|ka|kowi|kiem|ku)[ \\t]+(?:sawyer(?:a|owi|em|ze)?|wilmowsk(?:i|iego|iemu|im))',
  'kubu(?:ś|sia|siowi|siem|siu)[ \\t]+puchat(?:ek|ka|kowi|kiem|ku)',
  'sta(?:ś|sia|siowi|siem|siu)[ \\t]+tarkowsk(?:i|iego|iemu|im)',
  'ani(?:a|i|ę|ą|u)[ \\t]+shirley',
  'pan(?:a|u|em|ie)?[ \\t]+wołodyjowsk(?:i|iego|iemu|im)',
];
// Matka Boża („Najświętszej Marii Panny”, „kościół Mariacki pw. Marii Panny”) to nie imię z nazwiskiem,
// ale tylko z kotwicą religijną tuż przed parą: „Wezwano Marię Pannę na rozprawę” to osoba. Kotwica
// z samego miejsca albo modlitwy („w kościele”, „w parafii”, „po modlitwie”) tylko przed dopełniaczem
// („Msza w kościele Marii Panny”): w innym przypadku para to zwykle podmiot zdania („W kościele Maria
// Panna zauważyła sprawcę”). Rola osoby przed parą albo jej dane za parą („, PESEL …”) zawsze wygrywają.
const RE_MARY_PAIR =
  /(?<![\p{L}\p{N}])Mar(?:ia|ii|ię|ią|yja|yi|yję|yją)[ \t]+Pann(?:a|y|ie|ę|ą|o)(?![\p{L}\p{N}])/gu;
const RE_MARY_ANCHOR_BEFORE =
  /(?<!\p{L})(?:(?:przenajświętsz|najświętsz|świętej|błogosławion|niepokalan|kości(?:ół|oł|el)|bazylik|parafi(?!an)|sanktuari|kaplic|katedr|wezwani|wniebowzięci|zwiastowani|narodzeni|nawiedzeni|ofiarowani|oczyszczeni|modlitw)\p{L}*|najśw\.|św\.|pw\.|p\.[ \t]*w\.)(?:[ \t]+(?:do|pw\.|p\.[ \t]*w\.|najświętszej|świętej|najśw\.|św\.))*[ \t]+$/iu;
// Kotwica tuż przed parą, która sama wskazuje Matkę Bożą w każdym przypadku („Najświętsza Maria Panna”).
const RE_MARY_STRONG_BEFORE =
  /(?<!\p{L})(?:(?:przenajświętsz|najświętsz|świętej|święta|błogosławion|niepokalan)\p{L}*|najśw\.|św\.|pw\.|p\.[ \t]*w\.)[ \t]+$/iu;
const RE_MARY_GEN = /^Mar(?:ii|yi)[ \t]+Panny$/u;
// Każda litera z ogonkiem także w zapisie ASCII („Kubus Puchatek").
const foldClass = (s: string): string =>
  s.replace(RE_PL_DIACRITIC_G, (c) => `[${c}${foldAsciiChar(c)}]`);
const RE_FICTIONAL_PAIR = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${FICTIONAL_PAIRS_SRC.map(foldClass).join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);
// Starosta i wojewoda (też wice-) w dowolnym przypadku, potem przymiotnik w rodzaju męskim (nazwa
// urzędu nie zmienia rodzaju: „Pani Starosta Kłodzki”). Wersaliki też, bo tak bywa w nagłówku.
const RE_TERRITORIAL_ORGAN_ADJ =
  /(?<![\p{L}\p{N}])(?:[Ww]ice)?(?:[Ss]tarost(?:a|y|ie|ę|ą|o)|[Ss]taroście|[Ww]ojewod(?:a|y|zie|ę|ą|o)|(?:WICE)?STAROŚCIE|(?:WICE)?(?:STAROST|WOJEWOD)(?:A|Y|IE|ZIE|Ę|Ą))[ \t]+(\p{Lu}\p{L}*(?:sk|ck|dzk|SK|CK|DZK)(?:i|iego|iemu|im|I|IEGO|IEMU|IM))(?![\p{L}\p{N}-])/gu;
// Przymiotniki powiatów, które są też częstym nazwiskiem, więc nie ma ich w stopliście odmiejscowej
// („Starosta Nowodworski”, „Starosta Ostrowski”, „Starostę Bielskiego”). Po „Starosta” to nazwa urzędu:
// organem jest starosta powiatu, a osobę z tym nazwiskiem pismo nazywa imieniem albo „Panem”.
// Po „Wojewoda” nie, bo te przymiotniki nie są nazwami województw.
// Pełna lista jednowyrazowych przymiotników powiatów ziemskich (wg województw), a nie tylko tych
// zauważonych w pismach: przymiotnik spoza stoplisty odmiejscowej, którego tu brakowało („Starosta
// Brzozowski”, „Starosty Strzeleckiego”), zakrywał nazwę organu jako nazwisko.
const COUNTY_HOMOGRAPH_ADJ = new Set(
  // dolnośląskie
  (
    'bolesławiecki dzierżoniowski głogowski górowski jaworski jeleniogórski kamiennogórski kłodzki legnicki lubański ' +
    'lubiński lwówecki milicki oleśnicki oławski polkowicki strzeliński średzki świdnicki trzebnicki wałbrzyski wołowski ' +
    'wrocławski ząbkowicki zgorzelecki złotoryjski ' +
    // kujawsko-pomorskie
    'aleksandrowski brodnicki bydgoski chełmiński grudziądzki inowrocławski lipnowski mogileński nakielski radziejowski ' +
    'rypiński sępoleński świecki toruński tucholski wąbrzeski włocławski żniński ' +
    // lubelskie
    'bialski biłgorajski chełmski hrubieszowski janowski krasnostawski kraśnicki lubartowski lubelski łęczyński łukowski ' +
    'opolski parczewski puławski radzyński rycki tomaszowski włodawski zamojski ' +
    // lubuskie
    'gorzowski krośnieński międzyrzecki nowosolski słubicki sulęciński świebodziński wschowski zielonogórski żagański żarski ' +
    // łódzkie
    'bełchatowski brzeziński kutnowski łaski łęczycki łowicki łódzki opoczyński pabianicki pajęczański piotrkowski ' +
    'poddębicki radomszczański rawski sieradzki skierniewicki wieluński wieruszowski zduńskowolski zgierski ' +
    // małopolskie
    'bocheński brzeski chrzanowski dąbrowski gorlicki krakowski limanowski miechowski myślenicki nowosądecki nowotarski ' +
    'olkuski oświęcimski proszowicki suski tarnowski tatrzański wadowicki wielicki ' +
    // mazowieckie
    'białobrzeski ciechanowski garwoliński gostyniński grodziski grójecki kozienicki legionowski lipski łosicki makowski ' +
    'miński mławski nowodworski ostrołęcki ostrowski otwocki piaseczyński płocki płoński pruszkowski przasnyski przysuski ' +
    'pułtuski radomski siedlecki sierpecki sochaczewski sokołowski szydłowiecki warszawski węgrowski wołomiński wyszkowski ' +
    'zwoleński żuromiński żyrardowski ' +
    // opolskie
    'głubczycki kluczborski krapkowicki namysłowski nyski oleski prudnicki strzelecki ' +
    // podkarpackie
    'bieszczadzki brzozowski dębicki jarosławski jasielski kolbuszowski leski leżajski lubaczowski łańcucki mielecki ' +
    'niżański przemyski przeworski rzeszowski sanocki stalowowolski strzyżowski tarnobrzeski ' +
    // podlaskie
    'augustowski białostocki bielski grajewski hajnowski kolneński łomżyński moniecki sejneński siemiatycki sokólski ' +
    'suwalski wysokomazowiecki zambrowski ' +
    // pomorskie
    'bytowski chojnicki człuchowski gdański kartuski kościerski kościerzyński kwidzyński lęborski malborski pucki słupski ' +
    'starogardzki sztumski tczewski wejherowski ' +
    // śląskie
    'będziński cieszyński częstochowski gliwicki kłobucki lubliniecki mikołowski myszkowski pszczyński raciborski rybnicki ' +
    'tarnogórski wodzisławski zawierciański żywiecki ' +
    // świętokrzyskie
    'buski jędrzejowski kazimierski kielecki konecki opatowski ostrowiecki pińczowski sandomierski skarżyski starachowicki ' +
    'staszowski włoszczowski ' +
    // warmińsko-mazurskie
    'bartoszycki braniewski działdowski elbląski ełcki giżycki gołdapski iławski kętrzyński lidzbarski mrągowski nidzicki ' +
    'nowomiejski olecki olsztyński ostródzki piski szczycieński węgorzewski ' +
    // wielkopolskie
    'chodzieski gnieźnieński gostyński jarociński kaliski kępiński kolski koniński kościański krotoszyński leszczyński ' +
    'międzychodzki nowotomyski obornicki ostrzeszowski pilski pleszewski poznański rawicki słupecki szamotulski śremski ' +
    'turecki wągrowiecki wolsztyński wrzesiński złotowski ' +
    // zachodniopomorskie
    'białogardzki choszczeński drawski goleniowski gryficki gryfiński kamieński kołobrzeski koszaliński łobeski ' +
    'myśliborski policki pyrzycki sławieński stargardzki szczecinecki świdwiński wałecki'
  ).split(' '),
);
const RE_STAROSTA = /^(?:wice)?staro(?:st|ś)/i;
// Samo imię tuż za przymiotnikiem („Starosta Makowski Jan przyjął”) to szyk nazwisko i imię z podpisu
// albo listy: przymiotnik jest wtedy nazwiskiem. Imię z nazwiskiem dalej („Starosta Lipski Andrzej
// Nowak”) to organ i osoba.
// Ten sam szyk z imieniem w przypadku zależnym („Starosty Makowskiego Jana”, „ze Starostą Ostrowskim
// Adamem”), po przecinku albo w nawiasie („Starosta Dąbrowski, Tomasz,”, „(Tomasz)”) i z inicjałem
// imienia („Starosta Makowski T.”).
const RE_LONE_NAME_AFTER =
  /^(?:[ \t]{1,4}|[ \t]{0,4},[ \t]{0,4}|[ \t]{0,4}\([ \t]{0,4})(\p{Lu}\p{Ll}+)(?![\p{L}\p{N}-])(?![ \t]{1,4}\p{Lu})/u;
const RE_INITIAL_AFTER = /^[ \t]{1,4}\p{Lu}\.(?![\p{L}\p{N}])/u;
function starostaOfHomographCounty(organ: string, adj: string, after: string): boolean {
  if (!RE_STAROSTA.test(organ)) return false;
  if (
    !COUNTY_HOMOGRAPH_ADJ.has(adj.toLowerCase().replace(/(sk|ck|dzk)(?:iego|iemu|im|i)$/u, '$1i'))
  )
    return false;
  if (RE_INITIAL_AFTER.test(after)) return false;
  const next = RE_LONE_NAME_AFTER.exec(after)?.[1];
  return !(next && (isFirstNameLike(next) || FOREIGN_GIVEN_NAMES.has(next.toLowerCase())));
}
// „Nadziei” w nazwie organizacji albo miejsca („Fundacja Promyk Nadziei”) tuż przed osobą, z inicjałem
// albo bez niego. Grupy: wyraz z wielkiej litery przed nią, wyraz osoby albo jej maska za nią.
const RE_HOPE_BEFORE_PERSON = new RegExp(
  `(?<![${NM_BOUND}-])Nadziei(?=[ \\t]+(?:(${PERSON_MASK_SRC})|(?:[${PL_UP}]\\.[ \\t]*)?([${PL_UP}][${NM_BOUND}-]+)))`,
  'g',
);
const RE_CAP_WORD_BEFORE = new RegExp(`(?<![${NM_BOUND}-])([${PL_UP}][${PL_LO}]+)[ \\t]+$`);
/**
 * Czy „Nadziei” należy do nazwy, a nie do osoby za nią? Przed nią stoi wyraz z wielkiej litery, który
 * nie jest imieniem, rolą ani tytułem, i albo jest wyrazem instytucji lub dalszym członem nazwy w środku
 * zdania („Fundacji Nadziei”, „Stowarzyszenie Promyk Nadziei”), albo osoba za nią stoi w mianowniku
 * („Światełko Nadziei B. Zawadzka”) lub jest tam miejscowość. Nazwisko w tym samym przypadku („Wniosek
 * Nadziei Kowalskiej”) wskazuje osobę o tym imieniu.
 */
function hopeInOrgName(t: string, offset: number, next: string): boolean {
  const from = Math.max(0, offset - 45);
  const prev = RE_CAP_WORD_BEFORE.exec(t.slice(from, offset));
  if (!prev || /(?:(?:sk|ck|dzk)i|ow)ej$/.test(next)) return false;
  const pl = prev[1].toLowerCase();
  if (isFirstNameLike(pl) || ROLE_WORDS.has(pl) || TITLE_WORDS.has(pl) || PARTY_ROLE_WORDS.has(pl))
    return false;
  if (RE_INSTITUTION_WORD.test(pl)) return true;
  const nl = next.toLowerCase();
  if (/(?:sk|ck|dzk)[ia]$/.test(nl)) return true;
  if (POLISH_FIRST_NAMES.has(nl) && !isFirstNameGenitive(nl)) return true;
  if (POLISH_CITIES.has(nl)) return true; // „Przystań Nadziei Warszawa”
  return /[\p{L}\d,][ \t]+$/u.test(t.slice(from, from + prev.index));
}
export function passProtectFictional(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  if (ctx.text.includes('Nadziei'))
    ctx.text = ctx.text.replace(
      RE_HOPE_BEFORE_PERSON,
      // maska za „Nadziei” to ponowny przebieg na wyniku: rozstrzygnięcie pierwszego zostaje
      (m, mask: string | undefined, next: string | undefined, offset: number, t: string) =>
        (mask && ctx.raw.includes(`${m} ${mask}`)) || (next && hopeInOrgName(t, offset, next))
          ? protectSpan(ctx, m)
          : m,
    );
  ctx.text = ctx.text.replace(RE_FICTIONAL_PAIR, (m, offset: number, t: string) => {
    const prev = RE_PREV_TOKEN.exec(t.slice(Math.max(0, offset - 40), offset))?.[1]?.toLowerCase();
    if (prev && (ROLE_WORDS.has(prev) || TITLE_WORDS.has(prev) || PARTY_ROLE_WORDS.has(prev)))
      return m;
    if (
      personSlotBefore(t, offset) ||
      RE_PERSON_DATA_AHEAD.test(t.slice(offset + m.length, offset + m.length + 24))
    )
      return m;
    return protectSpan(ctx, m);
  });
  ctx.text = ctx.text.replace(RE_MARY_PAIR, (m, offset: number, t: string) => {
    const before = t.slice(Math.max(0, offset - 50), offset);
    if (!RE_MARY_ANCHOR_BEFORE.test(before)) return m;
    if (!RE_MARY_GEN.test(m) && !RE_MARY_STRONG_BEFORE.test(before)) return m;
    if (
      personSlotBefore(t, offset) ||
      RE_PERSON_DATA_AHEAD.test(t.slice(offset + m.length, offset + m.length + 24))
    )
      return m;
    return protectSpan(ctx, m);
  });
  // Organ terytorialny z przymiotnikiem od nazwy powiatu albo województwa („Starosta Słupski”,
  // „do Wojewody Mazowieckiego”, „przez Starostę Kłodzkiego”, „STAROSTA TARNOWSKI”): nazwa urzędu,
  // także gdy strona pisma nosi to samo nazwisko („Pan Roman Słupski … oceni Starosta Słupski”).
  // Tylko przymiotniki ze stoplisty odmiejscowej; „Sędzia Tarnowski” czy „Dyrektor Krakowski” to osoby.
  ctx.text = ctx.text.replace(
    RE_TERRITORIAL_ORGAN_ADJ,
    (m, adj: string, offset: number, t: string) =>
      isGeoAdjective(adj) ||
      starostaOfHomographCounty(m, adj, t.slice(offset + m.length, offset + m.length + 40))
        ? protectSpan(ctx, m)
        : m,
  );
  // „Niebieska Karta” to nazwa procedury: chroniona przed wszystkimi przebiegami osobowymi naraz
  // (para „Założono Niebieską”, samodzielny przymiotnik „w Niebieskiej Karcie”).
  // Nie po tytule grzecznościowym ani imieniu („Pani Niebieska karta klienta”, „Joanna Niebieska karta”):
  // tam „Niebieska” to nazwisko, a „karta” zwykły rzeczownik.
  ctx.text = ctx.text.replace(
    RE_BLUE_CARD_NAME,
    (m, adjEnd: string, nounEnd: string, offset: number, t: string) => {
      if (!blueCardAgrees(adjEnd, nounEnd)) return m;
      const prev = RE_PREV_TOKEN.exec(t.slice(Math.max(0, offset - 40), offset))?.[1];
      if (
        prev &&
        (TITLE_WORDS.has(prev.toLowerCase()) ||
          prev.toLowerCase() === 'panem' ||
          (/^\p{Lu}/u.test(prev) && isFirstNameLike(prev)))
      )
        return m;
      return protectSpan(ctx, m);
    },
  );
}
// Postacie historyczne z dwoma imionami w dopełniaczu („za panowania Zygmunta Augusta"): bez kotwicy
// osoby za parą to nie strona pisma.
const HISTORIC_DOUBLE_NAMES_GEN = new Set<string>([
  'jana kazimierza',
  'zygmunta augusta',
  'stanisława augusta',
  'jana olbrachta',
  'władysława hermana',
  'jana chrzciciela',
  'jana nepomucena',
  'jana ewangelisty',
  'jana sebastiana',
  'jana henryka',
  'jana józefa',
]);
// Kotwica osoby tuż za parą: data urodzenia, PESEL, adres zamieszkania, ojcostwo, wiek.
const RE_GEN_PAIR_PERSON_AFTER =
  /^[ \t]*(?:\([ \t]*(?:ur\.|urodz|PESEL|lat[ \t]|zam\.)|,[ \t]*(?:ur\.|urodz\p{L}*|PESEL|nr[ \t]+PESEL|zam\.|zamieszka\p{L}*|syn(?:a|em)?|córk\p{L}*|lat[ \t]+\d|l\.[ \t]*\d|s\.[ \t]*\p{Lu}|c\.[ \t]*\p{Lu}|tel\.|legitymując\p{L}*|posiadając\p{L}*|nr[ \t]+dowodu|dow\.))/u;
// Wyraz tuż przed parą, po którym imię w dopełniaczu to patron albo dzieło, a nie osoba: skrót
// „im./ul./św.", wyraz uliczny, głowa nazwy z patronem i odsyłacz do pism albo wydarzeń.
const RE_GEN_PAIR_PATRON_BEFORE =
  /(?<!\p{L})(?:im|imienia|ul|al|pl|os|św|sw|bł|bl|ks|abp|bp|o(?=\.)|pw|papież\p{L}*|świę?t\p{L}*|błogosławion\p{L}*|panowani\p{L}*|czas\p{L}*|epok\p{L}*|dynasti\p{L}*|kr[oó]l\p{L}*|ulic\p{L}*|alej\p{L}*|alei|plac\p{L}*|osiedl\p{L}*|rond\p{L}*|skwer\p{L}*)\.?[ \t]*$/iu;
/**
 * Czy para „imię w dopełniaczu + dopełniacz imienia" bez roli przed nią to osoba? Nie, gdy przed nią
 * stoi patron, ulica, instytucja albo odsyłacz do pism („Szkoła im. Jana Pawła", „Encyklika Jana
 * Pawła"); postać historyczna z dwoma imionami tylko z kotwicą za parą.
 */
function genPairPersonFree(t: string, at: number, end: number, pair: string): boolean {
  // Wyliczenie rodziców („córka Piotra Pawła i Anny Marii") i szyk rekordu z nazwiskiem przed parą
  // („Wniosek Kowalskiego Stanisława Jana") maskują dalsze przebiegi w całości. Tylko gdy dalej stoi
  // drugie imię albo dwa imiona bez nazwiska; osoba z nazwiskiem w wyliczeniu („… i Tomasza Lisa") nie
  // zdejmuje maski z pary.
  const enumNext = /^[ \t]+(?:i|oraz)[ \t]+(\p{Lu}\p{Ll}+)(?:[ \t]+(\p{Lu}\p{Ll}+))?/u.exec(
    t.slice(end, end + 40),
  );
  if (
    enumNext &&
    (!isFirstNameLike(enumNext[1]) ||
      !enumNext[2] ||
      (isFirstNameLike(enumNext[2]) && !surnameBase(enumNext[2])))
  )
    return false;
  const prevCap = /(\p{Lu}\p{Ll}+)[ \t]+$/u
    .exec(t.slice(Math.max(0, at - 30), at))?.[1]
    ?.toLowerCase();
  if (prevCap && !isFirstNameLike(prevCap) && surnameShaped(prevCap)) return false;
  if (RE_GEN_PAIR_PERSON_AFTER.test(t.slice(end, end + 30))) return true;
  if (HISTORIC_DOUBLE_NAMES_GEN.has(pair)) return false;
  const before = t.slice(Math.max(0, at - 40), at);
  // odsyłacz do pism i wydarzeń („Encyklika …", „Pielgrzymka …") tylko przy papieżu
  if (
    RE_GEN_PAIR_PATRON_BEFORE.test(before) ||
    (pair === 'jana pawła' && RE_PATRON_ROMAN_REF_BEFORE.test(before))
  )
    return false;
  // ulica papieża po przyimku miejsca („jestem na Jana Pawła, za rogiem")
  if (pair === 'jana pawła' && /(?<!\p{L})(?:na|w|z|ze)[ \t]+$/iu.test(before)) return false;
  const prev = /(\p{L}+)[ \t]+$/u.exec(before)?.[1]?.toLowerCase();
  if (prev && (PATRON_GEN_HEADS.has(prev) || capsOrgHead(prev))) return false;
  return true;
}
// Nazwisko panieńskie: „Imię z Nazwiskoskich" albo „Imię z domu Nazwisko" to jedna osoba. Po gołym „z"
// wymagany dopełniacz l.mn., który odróżnia panieńskie od narzędnika („Anna z Kowalskim" to dwie osoby)
// i od miejsca („z Krakowa"). Po „z domu" i „z d." dowolna forma, ale wyraz z wielkiej litery, więc
// „Pismo z d. 12.03.2024" nie pasuje. Między wyrazami tylko białe znaki, także łamanie wiersza.
const RE_MAIDEN_NAME = new RegExp(
  `\\b(${CAP_WORD})[ \\t\\n]+z[ \\t\\n]+` +
    `(?:(?:domu|d\\.)[ \\t\\n]+(${CAP_WORD})` +
    `|([${PL_UP}][${PL_LO}]+(?:skich|ckich|dzkich|ich|ych|ów)))` +
    `(?![${NM_BOUND}])`,
  'g',
);
/** Czy wszystkie formy imion mogą stać w tym samym przypadku (człony jednego wyliczenia)? */
function givenNamesAgree(...ws: string[]): boolean {
  let common: Set<string> | null = null;
  for (const w of ws) {
    const cs = givenNameCases(w);
    common = common ? new Set<string>([...common].filter((x: string) => cs.has(x))) : cs;
    if (!common.size) return false;
  }
  return !!common?.size;
}
/** Czy wszystkie formy imion mogą stać w podanym przypadku? */
const givenNamesAgreeIn = (kase: string, ...ws: string[]): boolean =>
  ws.every((w: string) => givenNameCases(w).has(kase));
/**
 * Czy przed całym wyliczeniem, które kończy się na `pos`, stoi znak świętych („pw. Świętych …”,
 * „pw. Wszystkich Świętych, …”)? Cofa się po wyrazach z wielkiej litery (przez odstęp albo przecinek,
 * najwyżej 6 kroków) i sprawdza saintsBefore przed każdym z nich.
 */
function saintsBeforeList(src: string, pos: number, floor: number): boolean {
  let p = pos;
  for (let i = 0; i < 6; i++) {
    if (saintsBefore(src, p, floor)) return true;
    const w =
      capWordBefore(src, p, floor, RE_CAP_BEFORE_SPACE) ??
      capWordBefore(src, p, floor, RE_CAP_BEFORE_COMMA);
    if (!w) return false;
    if (/^[śs]wi[eę]t(?:ych|ego|ej|ym|ymi|y|a|i|e)$/iu.test(w.word)) return true;
    p = w.at;
  }
  return false;
}
// Skrót albo wyraz „błogosławiony”, „święty”, „pod wezwaniem” przed imionami: święci, nie strony pisma.
// Samo „św.” bywa w protokole skrótem „świadek” („Przesłuchano św. Jana i Annę Nowaków”), więc
// świętym jest tylko w kontekście sakralnym (saintWithContext: „Parafia pw. św. …”, „kościół św. …”).
const RE_SAINTS_BEFORE =
  /(?<!\p{L})(?:bł|bl|pw|pod[ \t]+wezwaniem|świę?t\p{L}*|swie?t\p{L}*|błogosławion\p{L}*|blogoslawion\p{L}*)\.?[ \t]+$/iu;
const RE_SAINT_ABBR_BEFORE = /(?<!\p{L})[sś]w\.?[ \t]+$/iu;
function saintsBefore(src: string, pos: number, floor: number): boolean {
  const near = src.slice(Math.max(floor, pos - 40), pos);
  if (RE_SAINTS_BEFORE.test(near)) return true;
  return RE_SAINT_ABBR_BEFORE.test(near) && saintWithContext(src, pos, near);
}
// Tytuł duchownego tuż przed imionami („ks. Jana Pawła i Marka Nowaków”): osoba w piśmie, nie patron,
// chyba że sam stoi w nazwie z patronem albo ulicy („im. ks. Jerzego …”, „ul. ks. …”).
const RE_CLERGY_BEFORE = /(?<!\p{L})(?:ks|abp|bp)\.?[ \t]*$/iu;
/** Patron, ulica albo święty tuż przed pozycją (patrz RE_GEN_PAIR_PATRON_BEFORE). */
function patronBefore(src: string, at: number): boolean {
  const win = src.slice(Math.max(0, at - 40), at);
  const clergy = RE_CLERGY_BEFORE.exec(win);
  return RE_GEN_PAIR_PATRON_BEFORE.test(clergy ? win.slice(0, clergy.index) : win);
}
// Wyraz z wielkiej litery tuż przed pozycją: przez odstęp (drugie imię tej samej osoby) albo przez
// przecinek (wcześniejszy człon wyliczenia).
const RE_CAP_BEFORE_SPACE = /(\p{Lu}\p{Ll}+)[ \t]+$/u;
const RE_CAP_BEFORE_COMMA = /(\p{Lu}\p{Ll}+)[ \t]*,[ \t]*$/u;
// Przecinek z łamaniem wiersza za nim: tylko w wyliczeniu po roli osób w liczbie mnogiej.
const RE_CAP_BEFORE_COMMA_WRAP = /(\p{Lu}\p{Ll}+)[ \t]*,[ \t]*(?:\r?\n[ \t]*)?$/u;
function capWordBefore(
  src: string,
  pos: number,
  floor: number,
  re: RegExp,
): { word: string; at: number } | null {
  const win = src.slice(Math.max(floor, pos - 40), pos);
  const mm = re.exec(win);
  if (!mm) return null;
  const at = pos - win.length + mm.index;
  // wyraz musi zaczynać się na granicy (okno mogło uciąć dłuższy wyraz albo nazwisko z łącznikiem)
  if (at > 0 && /[\p{L}\p{N}-]/u.test(src[at - 1])) return null;
  return { word: mm[1], at };
}
// Małżonkowie albo rodzeństwo o wspólnym nazwisku („Anna i Jan Kowalscy").
function maskSpouses(ctx: RedactCtx, re: RegExp): void {
  const src = ctx.text;
  let out = '';
  let last = 0;
  for (const mm of src.matchAll(re)) {
    const [m, a, mid, b, c] = mm as unknown as [string, string, string, string, string];
    const offset = mm.index ?? 0;
    // dopasowanie zaczęte w nazwisku pochłoniętym przez poprzednie wyliczenie
    if (offset < last) continue;
    const r = spousesReplacement(
      ctx,
      src,
      offset,
      offset + m.length,
      last,
      a,
      mid,
      b,
      c,
      re === RE_SPOUSES_LISTED,
    );
    if (!r) continue;
    out += src.slice(last, r.from) + r.text;
    last = r.to;
  }
  if (last) ctx.text = out + src.slice(last);
}
/**
 * Nazwisko w liczbie mnogiej („Annę Marię i Jana Kowalskich") to wspólne nazwisko. „-skim" to liczba
 * mnoga przy celowniku, a przy narzędniku tylko za żeńskim imieniem, bo „Tomaszem Markiem i Janem
 * Kowalskim" to dwie osoby. Celownik „-om” i narzędnik „-ami” po spółgłosce („Pawlakom”, „Nowakami”)
 * mają tylko liczbę mnogą. `before` to imię tuż przed nazwiskiem, `first` pierwsze imię wyliczenia.
 */
function isPluralSurname(cl: string, before: string, first: string): boolean {
  return (
    /(?:[sc]kich|dzkich|[sc]kimi|dzkimi|[sc]cy|dzcy|ów|owie)$/.test(cl) ||
    /[^aeiouyąęó](?:om|ami)$/.test(cl) ||
    (/(?:[sc]kim|dzkim)$/.test(cl) && (/(?:owi|u|ie)$/.test(before) || /ą$/.test(first)))
  );
}
// Wyraz z wielkiej litery tuż za dopasowaniem pary (nazwisko po drugim imieniu drugiej osoby).
const RE_SPOUSES_TAIL = /^[ \t]+(\p{Lu}\p{Ll}+)(?![\p{L}\p{N}-])/u;
/**
 * Czy tuż przed wyliczeniem imion od `at` stoi rola osób w liczbie mnogiej („Świadkowie Jan, …”)?
 * Nie, gdy sama rola należy do świętych albo patronów („Święci Małżonkowie …”, „ul. Małżonków …”).
 */
function pluralRoleBefore(src: string, at: number): boolean {
  const win = src.slice(Math.max(0, at - 60), at);
  const m = RE_PLURAL_PERSON_ROLE_BEFORE.exec(win);
  if (!m) return false;
  const roleAt = at - win.length + m.index;
  return !saintsBefore(src, roleAt, 0) && !patronBefore(src, roleAt);
}
/** Człon wyliczenia przed parą: `at` to początek (pierwsze imię), `end` koniec ostatniego imienia. */
type ListedName = { at: number; end: number; word: string };
/**
 * Wcześniejsze człony wyliczenia przed `from` („Annę, Piotra i Marka Kowalskich”): imiona w tym samym
 * przypadku, oddzielone przecinkiem, od ostatniego do pierwszego.
 */
function listedNamesBefore(
  src: string,
  from: number,
  floor: number,
  names: string[],
  reComma: RegExp,
  max: number,
): ListedName[] {
  const out: ListedName[] = [];
  let pos = from;
  while (out.length < max) {
    const item = capWordBefore(src, pos, floor, reComma);
    if (!item || !givenNamesAgree(item.word, ...names)) break;
    // człon z dwóch imion („Annę Marię, Piotra i …”): oba w tym samym przypadku
    const pre = capWordBefore(src, item.at, floor, RE_CAP_BEFORE_SPACE);
    const twoNames = !!pre && isFirstNameLike(pre.word);
    if (pre && twoNames && !givenNamesAgree(pre.word, ...names)) break;
    const at = pre && twoNames ? pre.at : item.at;
    if (patronBefore(src, at)) break;
    // Człon w mianowniku tuż za wyrazem z wielkiej litery, który nie jest imieniem („Hotel Wiktoria,”,
    // „Pensjonat Róża,”): część wielowyrazowej nazwy, nie osobny człon wyliczenia. Formy zależne
    // („Zaprosili Annę, …”) uzgodnienie przypadka odróżnia od nazwy same. Rola osób w liczbie mnogiej
    // na początku zdania („Świadkowie Jan, …”) to nie nazwa obiektu.
    const lead = capWordBefore(src, at, floor, RE_CAP_BEFORE_SPACE);
    if (lead && !pluralRoleBefore(src, at)) {
      if (!isFirstNameLike(lead.word) && givenNamesAgreeIn('mian', item.word, ...names)) break;
      // Nazwa placówki przed imieniem w każdym przypadku („Fundacji Wiktorii, Anny i …”, „Hospicjum Anny,”).
      if (RE_INSTITUTION_WORD.test(lead.word)) break;
    }
    out.push({ at, end: item.at + item.word.length, word: item.word });
    pos = at;
  }
  return out;
}
// Człony wyliczenia: po roli osób w liczbie mnogiej początek jest pewny, więc limit tylko chroni czas.
const MAX_LISTED = 3;
const MAX_LISTED_AFTER_ROLE = 20;
// Żeńska liczba mnoga nazwiska („Kowalskie”, „Nowakowe”), dwuznaczna z przymiotnikiem: tylko po roli.
const RE_FEMININE_PLURAL_SURNAME = /(?:[sc]kie|dzkie|owe)$/;
function spousesReplacement(
  ctx: RedactCtx,
  src: string,
  offset: number,
  end: number,
  floor: number,
  a: string,
  mid: string,
  b: string,
  c0: string,
  listedOnly: boolean,
): { from: number; to: number; text: string } | null {
  let c = c0;
  let to = end;
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  // imiona wyliczenia (bez nazwiska), które muszą stać w jednym przypadku
  const names = [a, b];
  const prev = capWordBefore(src, offset, floor, RE_CAP_BEFORE_SPACE);
  const prevName = prev && isFirstNameLike(prev.word) ? prev : null;
  const start = prevName?.at ?? offset;
  // Wyliczenie po roli osób w liczbie mnogiej („Świadkowie Jan, Anna i Piotr Nowak”): każde imię to
  // osoba także przed nazwiskiem w liczbie pojedynczej, bez spójnika i za złamanym wierszem.
  const listed = listedNamesBefore(
    src,
    start,
    floor,
    names,
    RE_CAP_BEFORE_COMMA_WRAP,
    MAX_LISTED_AFTER_ROLE,
  );
  const afterRole =
    givenNamesAgree(...names) &&
    (!prevName || givenNamesAgree(prevName.word, ...names)) &&
    pluralRoleBefore(src, listed[listed.length - 1]?.at ?? start);
  if (listedOnly && !afterRole) return null;
  // Druga osoba z dwoma imionami przed nazwiskiem („Piotra Pawła i Marię Magdalenę Kowalskich”,
  // „Edyty Anny i Tomasza Michała Nowak”): trzeci wyraz to drugie imię w tym samym przypadku co
  // pierwsze, a nazwisko stoi dalej. Przy nazwisku w liczbie pojedynczej tylko wtedy, gdy pierwsza
  // osoba też ma dwa imiona w tym samym przypadku (inaczej „Jan i Anna Maria Nowak” bywa jedną osobą
  // z imieniem obok). Nie po patronie i ulicy („im. Jana Pawła i …”): tam zostaje dotychczasowy podział.
  const tail = RE_SPOUSES_TAIL.exec(src.slice(end, end + 40));
  if (
    tail &&
    isFirstNameLike(b) &&
    isFirstNameLike(c0) &&
    givenNamesAgree(b, c0) &&
    !patronBefore(src, start)
  ) {
    const d = tail[1];
    const dl = d.toLowerCase();
    if (!isFirstNameLike(d) && !LEGAL_ENTITY_WORDS.has(dl)) {
      if (
        isPluralSurname(dl, c0.toLowerCase(), al) ||
        (afterRole && isListSurname(d, listedOnly))
      ) {
        names.push(c0);
        c = d;
        to = end + tail[0].length;
      } else if (
        surnameBase(d) &&
        prevName &&
        isFirstNameLike(a) &&
        givenNamesAgree(prevName.word, a, b, c0) &&
        !patronBefore(src, prevName.at) &&
        !saintsBefore(src, start, 0)
      ) {
        ctx.bump('IMIE');
        return {
          from: prevName.at,
          to: end + tail[0].length,
          text: `${ctx.personMask(a)}${mid}${ctx.personMask(d)}`,
        };
      }
    }
  }
  const cl = c.toLowerCase();
  if (LEGAL_ENTITY_WORDS.has(cl)) return null;
  const pluralSurname =
    isPluralSurname(cl, names[names.length - 1].toLowerCase(), al) ||
    (afterRole && RE_FEMININE_PLURAL_SURNAME.test(cl));
  // nazwisko w liczbie pojedynczej na końcu wyliczenia po roli
  const singularInList = afterRole && !pluralSurname && isListSurname(c, listedOnly);
  if (
    listedOnly &&
    !singularInList &&
    (!pluralSurname || (POLISH_CITIES.has(cl) && !surnameBase(c)))
  )
    return null;
  /** Dokłada wcześniejsze człony wyliczenia, każdy pod maską z `maskOf`. */
  const withListed = (
    r: { from: number; to: number; text: string },
    items: ListedName[],
    maskOf: (name: string) => string,
  ): { from: number; to: number; text: string } => {
    let { from, text } = r;
    for (const it of items) {
      text = maskOf(it.word) + src.slice(it.end, from) + text;
      from = it.at;
    }
    return { from, to: r.to, text };
  };
  // Forma imienia, która jest też słowem („Marka”, „Ani”), tylko przed wspólnym nazwiskiem i tylko
  // w tym samym przypadku co drugi człon („dla Marka i Anny Nowaków”, „Ani i Janowi Nowakom”).
  const aName = isFirstNameLike(a);
  const bName = isFirstNameLike(b);
  if (
    !aName &&
    !(
      (pluralSurname || singularInList) &&
      bName &&
      COLLIDING_NAME_FORMS.has(al) &&
      givenNamesAgree(...names)
    )
  )
    return null;
  if (!bName && !((pluralSurname || singularInList) && aName && COLLIDING_NAME_FORMS.has(bl)))
    return null;
  // „Marka” jako imię tylko poza nazwą z patronem („im. Jana Pawła i Marka …”)
  if ((!aName || !bName) && patronBefore(src, start)) return null;
  // święci przed wyliczeniem („św. Piotra i Pawła Apostołów”, „pw. Świętych Piotra i Pawła”)
  if (saintsBefore(src, start, 0)) return null;
  // Drugie imię pierwszej osoby w tym samym przypadku co druga osoba („Barbarze Annie i Zbigniewowi
  // Pawlakom”, „Piotrowi Janowi i Annie Nowak”): człon tego samego wyliczenia. Nie po patronie
  // („im. Jana Pawła i …”, „ul. …”): tam zostaje dotychczasowy podział.
  const prevAgrees =
    !!prevName && givenNamesAgree(prevName.word, ...names) && !patronBefore(src, prevName.at);
  if (
    !pluralSurname &&
    ((isFirstNameLike(c) && !surnameBase(c)) ||
      !POLISH_FIRST_NAMES.has(al) ||
      isFirstNameGenitive(al))
  ) {
    if (prevName) {
      // Przy imieniu przed parą to dwie osoby: trzeci wyraz jest drugim imieniem drugiej („córka Piotra
      // Pawła i Anny Marii") albo pierwszy człon nazwiskiem poprzedniej („Piotra Pawła i Annę Nowak").
      // Przy formach w jednym przypadku i nazwisku za drugą osobą pierwsza para też jest osobą, ale
      // z własnym kluczem: nazwisko w liczbie pojedynczej nie jest wspólne.
      if (!prevAgrees || (isFirstNameLike(c) && !surnameBase(c))) return null;
      ctx.bump('IMIE');
      return withListed(
        { from: prevName.at, to, text: `${ctx.personMask(a)}${mid}${ctx.personMask(c)}` },
        singularInList ? listed : [],
        (name: string) => ctx.personMask(name),
      );
    }
  }
  ctx.bump('IMIE');
  // wspólne nazwisko to ten sam klucz osoby; spójnik i odstępy zostają z tekstu
  const mask = ctx.personMask(c);
  // Nazwisko w liczbie pojedynczej nie jest wspólne: wcześniejsze imiona po roli mają własne klucze.
  if (singularInList)
    return withListed(
      { from: start, to, text: `${listedOnly ? ctx.personMask(a) : mask}${mid}${mask}` },
      listed,
      (name: string) => ctx.personMask(name),
    );
  // imię przed parą w innym przypadku zostaje do domknięcia przy masce (finalizePersons)
  if (!pluralSurname || (prevName && !prevAgrees))
    return { from: offset, to, text: `${mask}${mid}${mask}` };
  const pair = { from: start, to, text: `${mask}${mid}${mask}` };
  // święci na początku całego wyliczenia („pw. Świętych Wojciecha, Stanisława, Piotra i Pawła …”)
  if (saintsBeforeList(src, start, floor)) return pair;
  // Wcześniejsze człony wyliczenia przed wspólnym nazwiskiem („Annę, Piotra i Marka Kowalskich”).
  const items = afterRole
    ? listed
    : listedNamesBefore(src, start, floor, names, RE_CAP_BEFORE_COMMA, MAX_LISTED);
  return withListed(pair, items, () => mask);
}
/**
 * Czy wyraz na końcu wyliczenia po roli to nazwisko, a nie kolejne imię albo miejscowość? Bez spójnika
 * (`strict`) para sama nie jest dowodem, więc nazwisko musi być potwierdzone.
 */
const isListSurname = (w: string, strict: boolean): boolean => {
  const l = w.toLowerCase();
  if (isFirstNameLike(w) || LEGAL_ENTITY_WORDS.has(l)) return false;
  if (POLISH_CITIES.has(l)) return !!surnameBase(w);
  return !strict || isConfirmedSurname(w);
};
/**
 * Maska wyrazów od `from` do `to` w podziale ciągu z separatorami; tekst przed i za nimi zostaje
 * (patrz maskCells).
 */
function maskWordRange(
  ctx: RedactCtx,
  parts: string[],
  from: number,
  to: number,
  key: string,
): string {
  ctx.bump('IMIE');
  return (
    parts.slice(0, 2 * from).join('') +
    maskCells(parts, from, to, ctx.personMask(key)) +
    parts.slice(2 * to + 1).join('')
  );
}
// Ciąg 2–4 wyrazów z wielkiej litery. Stanowy (flaga g): maskNameSequences steruje lastIndex ręcznie.
const RE_NAME_SEQ = new RegExp(
  `(?<![${NM_BOUND}-])${CAP_WORD}(?:[ \\t]+${CAP_WORD}){1,3}(?![${NM_BOUND}])`,
  'g',
);
// Wyraz z wielkiej litery tuż za porcją RE_NAME_SEQ w tej samej linii (wznowienie okna).
const RE_NEXT_CAP_WORD = new RegExp(`^[ \\t]+(${CAP_WORD})(?![${NM_BOUND}])`);
/**
 * Okno RE_NAME_SEQ ma najwyżej 4 wyrazy, więc w dłuższym ciągu imię wypada na końcu porcji
 * („Kierownik Działu Kadr Grzegorz | Mazur"). Wtedy porcja oddaje ogon: zwraca pozycję imienia, od
 * której skan rusza dalej. Tylko imię w mianowniku ze słownika (patron w dopełniaczu nie) i następny
 * wyraz w kształcie nazwiska: potwierdzony albo po roli lub tytule w prefiksie, nigdy encja prawna,
 * dopełniacz ani przymiotnik odmiejscowy.
 */
function nameSeqTail(
  ctx: RedactCtx,
  m: string,
  offset: number,
  words: string[],
  parts: string[],
  start: number,
): number | null {
  if (start === 0) return null;
  const first = words[start].toLowerCase();
  if (!POLISH_FIRST_NAMES.has(first) || isFirstNameGenitive(first)) return null;
  const nx = RE_NEXT_CAP_WORD.exec(ctx.text.slice(offset + m.length, offset + m.length + 60))?.[1];
  if (!nx) return null;
  const nl = nx.toLowerCase();
  const segs = nl.split('-');
  // „Sp" z „Sp. z o.o." to forma prawna, nie nazwisko
  if (
    nl === 'sp' ||
    segs.some((p) => LEGAL_ENTITY_WORDS.has(p) || isGeoAdjective(p)) ||
    RE_SURNAME_OBLIQUE.test(nl)
  )
    return null;
  const resume = offset + parts.slice(0, 2 * start).join('').length;
  // drugie imię za oknem („… Kadr Anna Maria Kowalska"): kolejna porcja i tak rozstrzyga osobę
  if (isFirstNameLike(nx)) return resume;
  const prefix = words.slice(0, start).map((w) => w.toLowerCase());
  const role =
    !NOUN_LIKE_FIRST_NAMES.has(first) &&
    prefix.some((w) => ROLE_WORDS.has(w) || TITLE_WORDS.has(w));
  // Za nazwą organizacji bez roli („Stowarzyszenie Przyjaciół Szkoły Adam Mickiewicz") imię
  // i nazwisko to częściej patron niż osoba. Tylko gdy ciąg zaczyna się od rodzaju organizacji, także
  // po przymiotniku („Gminny Ośrodek Kultury Stefan Żeromski"); stanowisko w dopełniaczu instytucji
  // („Główny Księgowy Spółki Katarzyna Lis") to osoba.
  if (!role && (ORG_HEAD_WORDS.has(prefix[0]) || ORG_HEAD_WORDS.has(prefix[1] ?? ''))) return null;
  if (segs.some(isConfirmedSurname)) return resume;
  if (!role) return null;
  // Sama rola nie wystarcza, gdy dalej stoi nazwa instytucji: miasto w nazwie klubu („Prezes Klubu
  // Sportowego Lech Poznań"), wyraz z nazwy firmy („Agata Meble") albo forma prawna za nim.
  const after = ctx.text.slice(offset + m.length, offset + m.length + 80);
  const nxEnd = after.indexOf(nx) + nx.length;
  if (
    POLISH_CITIES.has(nl) ||
    segs.some((p) => COMPANY_TAIL_WORDS.has(p)) ||
    RE_LEGAL_FORM_AHEAD.test(after.slice(nxEnd))
  )
    return null;
  return resume;
}
/**
 * Patron ulicy lub placu (też wyliczenie „ulic X oraz Y") to eponim, nie osoba. Osoba w mianowniku
 * za nazwą ulicy („ul. Długiej Jan Kowalski zasłabł") nim nie jest, więc rozstrzyga miejsce imienia.
 * Zwraca nowy początek osoby albo gotowy wynik porcji.
 */
function startPastEponym(
  ctx: RedactCtx,
  m: string,
  offset: number,
  words: string[],
  parts: string[],
  start: number,
): number | string {
  // Ciąg od imienia patrona w dopełniaczu („W kościele św. Anny Jan Bednarz zagra"): osoba zaczyna
  // się od pierwszego imienia w mianowniku.
  let pastPatron = false;
  if (start === 0) {
    let j = 1;
    while (
      j < words.length &&
      !(
        POLISH_FIRST_NAMES.has(words[j].toLowerCase()) &&
        !isFirstNameGenitive(words[j].toLowerCase())
      )
    )
      j++;
    if (j >= words.length - 1) {
      // Samo nazwisko w mianowniku za patronem przed czasownikiem albo dopowiedzeniem po przecinku
      // („W kaplicy św. Rocha Bednarz poświęcił bramę") to podmiot: patron zostaje, maska na
      // nazwisku. Dopełniacz patrona kończy się samogłoską, wyraz na spółgłoskę to już osoba.
      // Miejscowość, forma prawna i wyraz uliczny zostają.
      const last = words[words.length - 1];
      const ll = last.toLowerCase();
      const after = ctx.text.slice(offset + m.length, offset + m.length + 24);
      if (
        words.length >= 2 &&
        !isFirstNameLike(last) &&
        // „-ej" to dopełniacz patronki („W kościele bł. Anny Kowalskiej odbyła się msza")
        /(?:[^aeiouyąęó]|(?:sk|ck|dzk)i)$/.test(ll) &&
        !/ej$/.test(ll) &&
        (RE_PAST_VERB_AFTER.test(after) ||
          (/^(?:[ \t]*,[ \t]*\p{Ll}|[ \t]+\p{Ll}{3,})/u.test(after) &&
            !POLISH_CITIES.has(ll) &&
            !LEGAL_ENTITY_WORDS.has(ll) &&
            !RE_STREET_WORD.test(ll)))
      ) {
        ctx.bump('IMIE');
        return `${parts.slice(0, -1).join('')}${ctx.personMask(last)}`;
      }
      return m;
    }
    start = j;
    pastPatron = true;
  }
  // Patrona już pominięto; ponowne sprawdzenie od imienia widziałoby przed nim tego samego patrona.
  const nameAt = offset + parts.slice(0, 2 * start).join('').length;
  if (!pastPatron && precededByEponym(ctx.text, nameAt)) return m;
  return start;
}
/**
 * Imię i dopełniacz męskiego imienia w roli nazwiska („Świadek: Marek Pawła", „po Janie Pawła").
 * Imię w mianowniku albo innym przypadku zależnym niż dopełniacz wystarcza, bo dwa imiona stałyby
 * w tym samym przypadku („Jan Paweł"). Imię w dopełniaczu („wierzyciela Jana Pawła") tylko z rolą
 * albo bez patrona przed parą (genPairPersonFree), bo „Jana Pawła" bywa dwojgiem imion. Liczba
 * rzymska za parą to papież („Jan Pawła II"). Wyraz z wielkiej litery za parą to nazwisko, które
 * dalszy przebieg maskuje razem z oboma imionami.
 */
// Męskie imiona na -a: rodzaj z końcówki by je pomylił.
const MALE_A_NAMES = new Set('kuba barnaba bonawentura kosma jarema zawisza'.split(' '));
const isMaleLemma = (l: string): boolean => !l.endsWith('a') || MALE_A_NAMES.has(l);
/**
 * Dwa wyrazy ze słownika imion, które nie mogą być dwoma imionami jednej osoby, więc drugi to
 * nazwisko równe imieniu albo zdrobnieniu: imię żeńskie w mianowniku i męskie imię albo zdrobnienie
 * („Natalia Jurek”, „Anna Marek”), pełne imię i zdrobnienie tej samej płci („Daniel Witek”), męskie
 * imię w miejscowniku i forma na -u imienia żeńskiego („po Stefanie Maju”).
 * Dwa pełne imiona tej samej płci zostają jak dotąd (drugie imię: „Anna Maria”, „Adam Wiktor”).
 */
function cannotBeTwoGivenNames(f: string, g: string): boolean {
  const nomF = POLISH_FIRST_NAMES.has(f) && !isFirstNameGenitive(f);
  const nomG = POLISH_FIRST_NAMES.has(g) && !isFirstNameGenitive(g);
  if (nomF && nomG) {
    const femF = !isMaleLemma(f);
    // „Jezus, Maria, Józef” w wykrzyknieniu
    if (femF && /[^aeiouyąęó]$/.test(g) && !(f === 'maria' && g === 'józef')) return true;
    if (!isDiminutiveName(f) && isDiminutiveName(g) && femF === !isMaleLemma(g)) return true;
    return false;
  }
  // „po Stefanie Maju”: miejscownik męskiego imienia i forma na -u, która jest tylko formą imienia żeńskiego
  if (!nomF && /(?:ie|u)$/.test(f) && /u$/.test(g) && !nomG) {
    const lf = firstNameLemmas(f);
    // wołacz imienia żeńskiego na -u („Maju”, „Kasiu”): -u w miejsce -a
    const fem = `${g.slice(0, -1)}a`;
    const lg = [...firstNameLemmas(g), ...(POLISH_FIRST_NAMES.has(fem) ? [fem] : [])];
    if (lf.length && lf.every(isMaleLemma) && lg.length && lg.every((l) => !isMaleLemma(l)))
      return true;
  }
  return false;
}
/**
 * Czy osoba z pary „imię w przypadku zależnym + nazwisko-homograf imienia” występuje w piśmie jako
 * osoba: nazwisko już zakryte albo to samo imię (w innej formie) obok tego nazwiska w innym miejscu
 * pisma, także dalej, wersalikami i w szyku odwróconym („Anna Paweł”, „Wniosek Ewy Marek”, „MAREK Ewa”,
 * „PAWEŁ, Anna”), albo inicjał tego imienia przed nazwiskiem („A. Paweł”). Szuka w oryginalnym
 * wejściu, bo osobę z pola formularza („Imię i nazwisko: Anna Paweł”) wcześniejszy przebieg już zakrył.
 * Bieżące wystąpienie pary (ta sama forma imienia `f`) nie jest dowodem.
 */
function pairNamedElsewhere(ctx: RedactCtx, f: string, surname: string): boolean {
  if (ctx.maskedSurnames.has(normalizeSurnameKey(surname))) return true;
  const lf = new Set(firstNameLemmas(f));
  if (!lf.size) return false;
  // nazwisko bez względu na wielkość liter, a imię obok z wielkiej litery (także wersalikami)
  const g = [...surname]
    .map((ch: string) => {
      const lo = ch.toLowerCase();
      const up = ch.toUpperCase();
      const e = (c: string): string => c.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
      return lo === up ? e(ch) : `[${e(lo)}${e(up)}]`;
    })
    .join('');
  const re = new RegExp(
    `(?<![\\p{L}.])(?:(\\p{Lu}\\p{L}+)[ \\t]+${g}|${g}[ \\t]*,?[ \\t]+(\\p{Lu}\\p{L}+)|(\\p{Lu})\\.[ \\t]*${g})(?!\\p{L})`,
    'gu',
  );
  const initials = new Set([...lf].map((l: string) => l.charAt(0)));
  for (const mm of ctx.raw.matchAll(re)) {
    if (mm[3]) {
      if (initials.has(mm[3].toLowerCase())) return true;
      continue;
    }
    const w = (mm[1] ?? mm[2]).toLowerCase();
    if (w === f) continue;
    if (isFirstNameLike(w) && firstNameLemmas(w).some((l: string) => lf.has(l))) return true;
  }
  return false;
}
function maskFirstNameSurnamePair(
  ctx: RedactCtx,
  m: string,
  offset: number,
  words: string[],
  parts: string[],
  start: number,
  k: number,
  at: number,
): string | null {
  const f = words[start].toLowerCase();
  const g = words[k - 1].toLowerCase();
  const prev = RE_PREV_TOKEN.exec(ctx.text.slice(Math.max(0, at - 30), at));
  const prevTok = prev?.[1]?.toLowerCase();
  // etykieta z dwukropkiem także w środku wiersza („… / Pracownik: Ewa Pawła, …")
  const anchored =
    [...words.slice(0, start).map((w) => w.toLowerCase()), prevTok].some(
      (w) =>
        !!w && (ROLE_WORDS.has(w) || TITLE_WORDS.has(w) || PARTY_ROLE_WORDS.has(w) || w === 'p'),
    ) ||
    (!!prev?.[2] && prev[1].length >= 2) ||
    personSlotBefore(ctx.text, at);
  const nomF = POLISH_FIRST_NAMES.has(f) && !isFirstNameGenitive(f);
  const genF = isFirstNameGenitive(f);
  const obliqueF =
    k - start === 2 && !nomF && !genF && !POLISH_FIRST_NAMES.has(f) && isFirstNameLike(f);
  const roleGen =
    !!prevTok &&
    (CAPS_ROLE_OBLIQUE.has(prevTok) ||
      prevTok === 'powództwa' ||
      prevTok === 'wniosku' ||
      prevTok === 'rzecz');
  const genFree =
    genF &&
    !anchored &&
    !roleGen &&
    genPairPersonFree(ctx.text, at, offset + m.length, `${f} ${g}`);
  const capAfter = /^ +\p{Lu}/u.test(ctx.text.slice(offset + m.length, offset + m.length + 3));
  // Imię w celowniku, narzędniku albo miejscowniku i odmiana imienia z ruchomym „e" („Tomaszowi
  // Markowi", „Krzysztofowi Pawle"): drugi człon to nazwisko-homograf.
  const obliqueHomo =
    obliqueF && EXTRA_NAME_FORMS.has(g) && /(?:owi|em|le)$/.test(g) && isFirstNameLike(g);
  // Żeńskie imię w przypadku zależnym i męskie imię w mianowniku („z Anną Marek i Tomaszem Pawłem"):
  // żeńskie nazwisko-homograf się nie odmienia. Tylko w wyliczeniu osób albo z kotwicą, bo „Z Anną
  // Marek pojechał" to dwie osoby bez nazwisk. Wyliczenie uzgadnia przypadek: imię w mianowniku za
  // spójnikiem („Annie Paweł i Ola kupili”) pokazuje, że wyliczeniem są „Paweł i Ola”, a imię
  // w przypadku zależnym należy do innej części zdania.
  // Dowodem jest dopiero czasownik w liczbie mnogiej tuż za tym imieniem („… i Ola kupili”, „… i Jan
  // mieszkają”): uzgodnienie liczby wiąże oba imiona w mianowniku w jeden podmiot. Bez niego („i Ola
  // Nowak”, „i Kasia też była”, „i Ola, PESEL …”) mianownik bywa zwykłą niedbałością pisma.
  const enumNext = /^[ \t]+(?:i|oraz)[ \t]+(\p{Lu}\p{L}*)(?:[ \t]+(\p{Ll}+))?/u.exec(
    ctx.text.slice(offset + m.length, offset + m.length + 60),
  );
  const enumNextFirst = enumNext?.[1]?.toLowerCase();
  const enumNextNom =
    !!enumNextFirst &&
    ((POLISH_FIRST_NAMES.has(enumNextFirst) && !isFirstNameGenitive(enumNextFirst)) ||
      isDiminutiveName(enumNextFirst)) &&
    !!enumNext?.[2] &&
    // męskie imię w podmiocie wymaga formy męskoosobowej („Paweł i Ola kupili”); „Marek i Kasia przyszły”
    // nie uzgadnia rodzaju, więc „Marek” jest tam nazwiskiem kobiety
    (/a$/.test(g) ? /(?:li|ły|ją)(?:śmy|ście)?$/ : /(?:li|ją)(?:śmy|ście)?$/).test(enumNext[2]) &&
    // „z Anną Marek i Olą…”: imię po przyimku to część wyrażenia przyimkowego, nie osobny podmiot
    prevTok !== 'z' &&
    prevTok !== 'ze';
  const femOblNom =
    obliqueF &&
    /(?:ą|ę|ie)$/.test(f) &&
    POLISH_FIRST_NAMES.has(g) &&
    !isFirstNameGenitive(g) &&
    !/a$/.test(g) &&
    !NOUN_LIKE_FIRST_NAMES.has(g) &&
    // nazwisko osoby rozpoznanej już w piśmie („Anna Paweł … Annie Paweł i Ola”) wygrywa z niezgodnością
    (anchored || (!!enumNextFirst && (!enumNextNom || pairNamedElsewhere(ctx, f, words[k - 1]))));
  const genSurname =
    (nomF || obliqueF || (genF && (anchored || roleGen || genFree))) &&
    isMaleFirstNameGenitive(g) &&
    !POLISH_FIRST_NAMES.has(g);
  const romanAfter = /^[ \t]+[IVX]{1,4}(?!\p{L})/u.test(
    ctx.text.slice(offset + m.length, offset + m.length + 8),
  );
  // „Ewa, Adam i Kain” w zdaniu o postaciach biblijnych to dwa imiona
  const twoNamesAreOnePerson =
    k - start === 2 && cannotBeTwoGivenNames(f, g) && !inBiblicalSentence(ctx.text, at);
  if (!capAfter && !romanAfter && (obliqueHomo || femOblNom || genSurname || twoNamesAreOnePerson))
    return maskWordRange(ctx, parts, start, k - 1, words[k - 1]);
  return null;
}
/**
 * Miejscowość z rynkiem i numerem („Jarosław Rynek 5 to adres urzędu") to adres, ale Rynek bywa
 * też nazwiskiem. Adres tylko, gdy para stoi sama bez kotwicy osoby („Świadek Anna Rynek 5" to
 * osoba), a za nią po spacji stoi goły numer domu; liczba po tabulatorze to sąsiednia kolumna.
 */
function rynekAddressWithoutPerson(
  ctx: RedactCtx,
  m: string,
  offset: number,
  words: string[],
  start: number,
  k: number,
  at: number,
): boolean {
  const surname = words[k];
  if (
    k === words.length - 1 &&
    k - 1 === start &&
    /^(?:rynek|rynku)$/i.test(surname) &&
    // miejscowość albo wyraz spoza słownika imion (zapis bez ogonków „Jaroslaw")
    (POLISH_CITIES.has(words[k - 1].toLowerCase()) ||
      !POLISH_FIRST_NAMES.has(words[k - 1].toLowerCase())) &&
    /^ +\d{1,3}[A-Za-z]?(?=[ \t]*(?:[,.;)]|$|[ \t]\p{Ll}))/u.test(
      ctx.text.slice(offset + m.length, offset + m.length + 12),
    ) &&
    !rynekNoNotHouse(
      ctx.text.slice(offset + m.length, offset + m.length + 40).replace(/^ +\d{1,3}[A-Za-z]?/, ''),
    )
  ) {
    const prev = RE_PREV_TOKEN.exec(ctx.text.slice(Math.max(0, at - 30), at));
    const pt = prev?.[1]?.toLowerCase();
    const anchored =
      (!!pt &&
        (ROLE_WORDS.has(pt) ||
          TITLE_WORDS.has(pt) ||
          PARTY_ROLE_WORDS.has(pt) ||
          RE_TOPONYM_PERSON_ROLE.test(pt))) ||
      !!prev?.[2] ||
      personSlotBefore(ctx.text, at);
    return !anchored;
  }
  return false;
}
/**
 * Toponim w kształcie „imię + przymiotnik" („Kazimierz Dolny leży nad Wisłą") to miejscowość,
 * chyba że stoi przy nim rola albo tytuł („od uczestnika Kazimierza Dolnego"), drugie imię („Jan
 * Kazimierz Dolny") albo dane osoby tuż za nim („Kazimierz Dolny (PESEL …)").
 */
function toponymWithoutPerson(
  ctx: RedactCtx,
  m: string,
  offset: number,
  words: string[],
  start: number,
  k: number,
): boolean {
  const surname = words[k];
  if (POLISH_CITIES.has(`${words[k - 1]} ${surname}`.toLowerCase())) {
    const prevTok = RE_PREV_TOKEN.exec(
      ctx.text.slice(Math.max(0, offset - 40), offset),
    )?.[1]?.toLowerCase();
    const anchored =
      [...words.slice(0, start).map((w) => w.toLowerCase()), prevTok].some(
        (w) => !!w && (ROLE_WORDS.has(w) || TITLE_WORDS.has(w) || RE_TOPONYM_PERSON_ROLE.test(w)),
      ) ||
      k - 1 > start ||
      RE_PERSON_DATA_AHEAD.test(ctx.text.slice(offset + m.length, offset + m.length + 24));
    return !anchored;
  }
  return false;
}
/** Wynik porcji RE_NAME_SEQ: tekst z maską albo pozycja, od której skan rusza dalej (nameSeqTail). */
function nameSeqMask(ctx: RedactCtx, m: string, offset: number): string | number {
  // Podział zachowuje separatory (parzyste indeksy to wyrazy, nieparzyste odstępy): ciąg bywa dłuższy
  // niż osoba („Jan Kowalski\tWarszawa"), a tabulatory i wyrównanie kolumn muszą zostać.
  const { parts, words } = splitWords(m);
  let start = 0;
  while (start < words.length && !isFirstNameLike(words[start])) start++;
  if (start >= words.length) return m;
  if (precededByEponym(ctx.text, offset)) {
    const r = startPastEponym(ctx, m, offset, words, parts, start);
    if (typeof r === 'string') return r;
    start = r;
  }
  // wyraz uliczny wciągnięty do dopasowania („Rondo Romana Dmowskiego") to patron
  if (start > 0 && RE_STREET_WORD.test(words[start - 1])) return m;
  if (patronFirstNameAt(ctx.text, offset, parts, start)) return m;
  const at = offset + parts.slice(0, 2 * start).join('').length;
  let k = start;
  while (
    k < words.length &&
    isFirstNameLike(words[k]) &&
    !LEGAL_ENTITY_WORDS.has(words[k].toLowerCase())
  )
    k++;
  if (
    k >= words.length &&
    (k - start === 2 || (k - start === 3 && isFirstNameGenitive(words[start + 1].toLowerCase())))
  ) {
    const masked = maskFirstNameSurnamePair(ctx, m, offset, words, parts, start, k, at);
    if (masked !== null) return masked;
  }
  // same imiona bez nazwiska w porcji: zostaw albo oddaj ogon
  if (k >= words.length) return nameSeqTail(ctx, m, offset, words, parts, start) ?? m;
  const surname = words[k];
  // „Sp" to skrót formy prawnej („Kierownik Sklepu Ewa Sp. z o.o.")
  if (LEGAL_ENTITY_WORDS.has(surname.toLowerCase()) || /^sp$/i.test(surname)) return m;
  if (rynekAddressWithoutPerson(ctx, m, offset, words, start, k, at)) return m;
  // Wiersz TSV w szyku „Nazwisko⇥Imię⇥Dział" („Nowak⇥Anna⇥Kardiologia"): wyraz za tabulatorem bez
  // dowodu nazwiska to sąsiednia kolumna, a nazwiskiem jest komórka przed imieniem. Rola, tytuł albo
  // nazwa pola w tej kolumnie nigdy nie jest nazwiskiem („Jan⇥Operator").
  if (parts[2 * k - 1].includes('\t') && !isConfirmedSurname(surname)) {
    const sl = surname.toLowerCase();
    const prev = start > 0 && parts[2 * start - 1].includes('\t') ? words[start - 1] : '';
    if (prev && isConfirmedSurname(prev) && !TSV_NOT_SURNAME.has(prev.toLowerCase()))
      return maskWordRange(ctx, parts, start - 1, k - 1, prev);
    if (isPersonRoleValue(sl)) return m;
  }
  if (toponymWithoutPerson(ctx, m, offset, words, start, k)) return m;
  return maskWordRange(ctx, parts, start, k, surname);
}
// Ciągi wyrazów z imieniem: porcja może oddać ogon, więc skan ręczny zamiast replace.
function maskNameSequences(ctx: RedactCtx): void {
  const src = ctx.text;
  let out = '';
  let last = 0;
  RE_NAME_SEQ.lastIndex = 0;
  for (let mm = RE_NAME_SEQ.exec(src); mm; mm = RE_NAME_SEQ.exec(src)) {
    const r = nameSeqMask(ctx, mm[0], mm.index);
    if (typeof r === 'number') {
      RE_NAME_SEQ.lastIndex = r; // tekst przed imieniem skopiuje następny krok
      continue;
    }
    out += src.slice(last, mm.index) + r;
    last = mm.index + mm[0].length;
  }
  RE_NAME_SEQ.lastIndex = 0;
  ctx.text = out + src.slice(last);
}
// Formy imienia, które są też słowem pospolitym („Marka”, „Ani”), w parze z nazwiskiem-homografem
// („Marka Sowy”, „Ani Lis”): żadnego z wyrazów nie da się rozpoznać osobno, więc para potrzebuje
// kotwicy tuż przed nią (patrz collidingHomographPairAnchored).
const RE_COLLIDING_HOMOGRAPH_PAIR = new RegExp(
  `(?<![${NM_BOUND}-])(Marka|Arka|Witka|Ani)[ \t]+(${CAP_WORD})(?![${NM_BOUND}])`,
  'g',
);
// Drugi człon wyliczenia za zamaskowaną osobą („małżeństwa [OSOBA] i Marka Sowy”).
const RE_MASK_AND_BEFORE = new RegExp(`(?:${PERSON_MASK_SRC})[ \t]+(?:i|oraz)[ \t]+$`);
// Przyimek rządzący dopełniaczem („Pismo od Marka Sowy”, „dla Ani Lis”, „z udziałem Marka Wilka”).
const RE_GEN_PREP_BEFORE =
  /(?<!\p{L})(?:od|dla|do|u|wobec|według|przeciwko|z[ \t]+udziałem)[ \t]+$/iu;
// Rzeczownik odczasownikowy albo nazwa pisma przed osobą w dopełniaczu („Pozew Marka Gołębia”,
// „wniosku Ani Sowy”, „akt małżeństwa”).
const RE_DEVERBAL_BEFORE =
  /(?<!\p{L})(?:wnios(?:ek|ku)|poz(?:ew|wu)|pism(?:o|a)|skarg[aię]|zeznani[ae]|oświadczeni[ae]|odwołani[ae]|zażaleni[ae]|pełnomocnictw[oa]|wezwani[ae]|sprzeciw(?:u)?|apelacj[aię]|zawiadomieni[ae]|zgłoszeni[ae]|wypowiedzeni[ae]|przesłuchani[ae]|powództw[oa]|podpis(?:u)?|zgod[ay]|małżeństw[oa])[ \t]+$/iu;
// Głowa grupy roboczej małą literą jak w peopleGroupHeadBefore („zespół Marka Lisa”).
const RE_WORK_GROUP_BEFORE = /(?<!\p{L})(?:zespół|drużyna|komitet)[ \t]+$/u;
/**
 * Czy wyraz to nazwisko-homograf w dopełniaczu zgodnym z imieniem: męskim („Marka Lisa”, „Marka
 * Sowy”, „Marka Gołębia”) albo żeńskim („Ani Sowy”, „Ani Lis”)? Dzień, miesiąc i urząd
 * (HOMOGRAPH_PAIR_EXCL) nie są tu nazwiskiem.
 */
function homographGenitive(w: string, feminine: boolean): boolean {
  const wl = w.toLowerCase();
  const base = homographBase(wl);
  if (!base || HOMOGRAPH_PAIR_EXCL.has(base) || isFirstNameLike(wl)) return false;
  const aStem = base.endsWith('a');
  if (aStem) return wl !== base && /[yi]$/.test(wl);
  return feminine ? wl === base : wl !== base && wl.endsWith('a');
}
/**
 * Czy para „Marka Sowy” to osoba? Tylko z kotwicą tuż przed nią: zamaskowana osoba i spójnik
 * („Marty Sowy i Marka Sowy”), przyimek z dopełniaczem („od Marka Sowy”) albo rzeczownik
 * odczasownikowy i nazwa pisma („Pozew Marka Gołębia”). Bez niej („Marka Sowy nie znam”) zostaje.
 */
function collidingHomographPairAnchored(
  t: string,
  offset: number,
  first: string,
  surname: string,
): boolean {
  const feminine = first === 'Ani';
  const members = surname.split('-');
  if (!members.some((p) => homographGenitive(p, feminine))) return false;
  if (!members.every((p) => homographGenitive(p, feminine) || surnameShaped(p.toLowerCase())))
    return false;
  const before = t.slice(Math.max(0, offset - 40), offset);
  return (
    RE_MASK_AND_BEFORE.test(before) ||
    RE_GEN_PREP_BEFORE.test(before) ||
    RE_DEVERBAL_BEFORE.test(before) ||
    RE_WORK_GROUP_BEFORE.test(before)
  );
}
function maskCollidingHomographPairs(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_COLLIDING_HOMOGRAPH_PAIR,
    (m, w1: string, w2: string, offset: number, t: string) => {
      if (
        !COLLIDING_NAME_FORMS.has(w1.toLowerCase()) ||
        !collidingHomographPairAnchored(t, offset, w1, w2)
      )
        return m;
      ctx.bump('IMIE');
      return ctx.personMask(w2);
    },
  );
}
// Zdrobnienie spoza słownika imion i potwierdzone nazwisko („[12:10] Kuba Nowak: siema"). Przed parą
// RE_PAIR, bo ta zużywa „Napisał Kuba" i „Kowalski" zostaje sam. Nazwisko zamaskowałby też przebieg
// samodzielny; ten krok wciąga do maski zdrobnienie.
function maskNicknamePairs(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_NICK_PAIR,
    (m, _w1: string, w2: string, offset: number, t: string) => {
      if (!nicknamePairIsPerson(t, offset, m, w2)) return m;
      ctx.bump('IMIE');
      return ctx.personMask(w2);
    },
  );
}
// Nazwa krainy albo jednostki w przypadku zależnym przed przymiotnikiem od miejscowości („Ziemi
// Kłodzkiej”, „Powiatu Tarnowskiego”, „Regionu Sądeckiego”). Przymiotnik musi się zgadzać z rodzajem
// głowy: żeński po ziemi i krainie, męski po powiecie i regionie.
const REGION_HEADS_OBLIQUE = new Set<string>(
  'ziemi ziemię ziemią krainy krainie krainę powiatu powiecie powiatem regionu regionie regionem'.split(
    ' ',
  ),
);
const RE_REGION_ADJ_OBLIQUE = /(?:sk|ck|dzk)(?:iej|ą|iego|im|iemu)$/u;
// Przymiotnik na -ski w przypadku zależnym (grupa 1 to końcówka przypadka).
const RE_ADJ_OBLIQUE = /(?:sk|ck|dzk)(iego|iej|iemu|imi|im|ich|ą)$/u;
// Końcówki rzeczownika uzgodnionego w przypadku z końcówką przymiotnika: „-skiej Służby/Galerii/Komisji/
// Radzie”, „-skiego Sądu/Okręgu”, „-skiemu Sądowi”, „-skim Sądem/Sądzie”, „-ską Galerię/Galerią”,
// „-skich Zakładów/Zakładach”, „-skimi Zakładami”.
const OBLIQUE_NOUN_ENDINGS: Record<string, RegExp> = {
  iej: /[yie]$/u,
  iego: /[au]$/u,
  iemu: /(?:owi|u)$/u,
  im: /(?:em|e|u|om)$/u,
  ich: /(?:ów|ach|[iy])$/u,
  imi: /(?:ami|mi)$/u,
  ą: /[ęą]$/u,
};
// Rzeczownik osobowy przed nazwiskiem w dowolnym przypadku: pokrewieństwo i bliska osoba
// („Teściową Sosnowską”, „Sąsiadką”), z innych przebiegów.
const RE_KIN_OR_SOCIAL_WORD = new RegExp(`^(?:${KIN_SRC}|${SOCIAL_SRC})$`, 'u');
const PERSON_NOUN_STEMS = [...ROLE_WORDS, ...TITLE_WORDS, ...PARTY_ROLE_WORDS, ...NOUN_NAME_LEADERS]
  .filter((w) => w.length >= 4)
  .map((w) => w.slice(0, Math.max(4, w.length - 2)));
/** Czy wyraz to rzeczownik osobowy (rola, tytuł, strona, pokrewieństwo) w dowolnym przypadku? */
function personNoun(w: string): boolean {
  const wl = w.toLowerCase();
  if (
    TITLE_WORDS.has(wl) ||
    ROLE_WORDS.has(wl) ||
    PARTY_ROLE_WORDS.has(wl) ||
    RE_KIN_OR_SOCIAL_WORD.test(w)
  )
    return true;
  return PERSON_NOUN_STEMS.some((s) => wl.startsWith(s));
}
/** Czy rzeczownik zgadza się w przypadku z końcówką przymiotnika na -ski? Imię, nazwisko i rzeczownik
 *  osobowy nie są członem nazwy. */
function obliqueNameNoun(noun: string, ending: string): boolean {
  const nl = noun.toLowerCase();
  if (!OBLIQUE_NOUN_ENDINGS[ending].test(nl)) return false;
  if (
    isFirstNameLike(nl) ||
    isFirstNameGenitive(nl) ||
    surnameBase(nl) ||
    HOMOGRAPH_SURNAMES.has(nl) ||
    looksLikeSurname(nl)
  )
    return false;
  return !personNoun(noun);
}
// Wyraz z wielkiej litery tuż za przymiotnikiem (jedna spacja albo tabulator, bez końca wiersza).
const RE_NEXT_CAP_AFTER_ADJ = new RegExp(`^[ \\t](${CAP_WORD})(?![${NM_BOUND}])`, 'u');
// Środek zdania przed głową: poprzedni wyraz kończy się małą literą (przyimek, czasownik).
const RE_MID_SENTENCE_BEFORE = /\p{Ll}[ \t]+$/u;
/**
 * Czy przymiotnik na -ski w przypadku zależnym to człon nazwy własnej, a nie nazwisko? Tylko przymiotnik
 * spoza słownika nazwisk i nazwisk już zamaskowanych w piśmie. (a) Za nim stoi wyraz z wielkiej litery
 * uzgodniony w przypadku („Zespół Kuratorskiej Służby Sądowej”, „Sądu Okręgowego”), który nie jest
 * imieniem ani nazwiskiem. (b) Przed nim w środku zdania stoi uzgodniona głowa z wielkiej litery,
 * która nie jest imieniem ani rzeczownikiem osobowym („w Galerii Jurajskiej”). Głowa na początku
 * zdania („Sąsiadki Nowickiej nie było”) i wersaliki nie wystarczają.
 */
function obliqueAdjectiveInName(
  ctx: RedactCtx,
  t: string,
  offset: number,
  m: string,
  w1: string,
  w2: string,
): boolean {
  const w2l = w2.toLowerCase();
  const adj = RE_ADJ_OBLIQUE.exec(w2l);
  if (
    !adj ||
    surnameBase(w2l) ||
    HOMOGRAPH_SURNAMES.has(w2l) ||
    ctx.maskedSurnames.has(normalizeSurnameKey(w2))
  )
    return false;
  const ending = adj[1];
  const after = t.slice(offset + m.length, offset + m.length + 60);
  const nextM = RE_NEXT_CAP_AFTER_ADJ.exec(after);
  const midSentence =
    !/^\p{Lu}+$/u.test(w1) &&
    RE_MID_SENTENCE_BEFORE.test(t.slice(Math.max(0, offset - 30), offset));
  // (a) Wyraz uzgodniony za przymiotnikiem wystarcza, gdy nazwa ciągnie się dalej wyrazem z wielkiej
  // litery („Kuratorskiej Służby Sądowej”) albo głowa stoi w środku zdania; po czasowniku na początku
  // zdania („Wezwano Sosnowską Pocztą do …”) nie.
  // Zwrot, pokrewieństwo albo imię przed przymiotnikiem („Pani Sosnowskiej”, „Ciotki Sosnowskiej”,
  // „Marii Sosnowskiej”) wskazują osobę; funkcja („Dyrektor Lipskiego Szpitala”) nie.
  const w1l = w1.toLowerCase();
  if (
    TITLE_WORDS.has(w1l) ||
    /^(?:pan(?:a|u|em|ie|i|ią)?|państw(?:o|a|u|em))$/u.test(w1l) ||
    RE_KIN_OR_SOCIAL_WORD.test(w1) ||
    isFirstNameLike(w1l) ||
    isFirstNameGenitive(w1l)
  )
    return false;
  if (
    nextM &&
    obliqueNameNoun(nextM[1], ending) &&
    (midSentence || RE_NEXT_CAP_AFTER_ADJ.test(after.slice(nextM[0].length)))
  )
    return true;
  return midSentence && obliqueNameNoun(w1, ending);
}
// Para „Wyraz Nazwisko" z nazwiskiem rozpoznanym po końcówce (-ski/-cki/-icz/-czyk) spoza słownika.
function maskSuffixSurnamePairs(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(RE_PAIR, (m, w1: string, w2: string, offset: number, t: string) => {
    // Nazwisko dwuczłonowe z obcym drugim członem („Świadek Kowalczyk-Müller"): końcówkę nazwiskową ma
    // pierwszy człon, a maska obejmuje oba. Tylko z literą spoza polskiego alfabetu w drugim członie,
    // więc „Choroba Leśniowskiego-Crohna" zostaje nazwą choroby. Przypadek i przymiotnik rozstrzyga
    // wtedy pierwszy człon („Wezwano Zielińską-Šimek").
    const hy = w2.indexOf('-');
    const foreignSecond =
      hy > 0 &&
      RE_NON_PL_LETTER.test(w2.slice(hy)) &&
      looksLikeSurname(w2.slice(0, hy)) &&
      !isGeoAdjective(w2);
    // Strona postępowania przed przymiotnikiem ze stoplisty („Świadek Poleski zeznał"): rola wygrywa.
    // Tylko gdy dalej nie stoi nazwa z wielkiej litery („Pozwany Polski Związek …").
    const partyAdj =
      PARTY_ROLE_WORDS.has(w1.toLowerCase()) &&
      RE_DECLINED_NOM_SURNAME.test(w2.toLowerCase()) &&
      RE_AFTER_PARTY_ADJ.test(t.slice(offset + m.length, offset + m.length + 3));
    const w2s = looksLikeSurname(w2) || partyAdj ? w2 : foreignSecond ? w2.slice(0, hy) : '';
    if (!w2s) return m;
    // patron ulicy („ul. Jana Kilińskiego", też wyliczenie) albo w1 jako wyraz uliczny („Ronda Dmowskiego")
    if (precededByEponym(t, offset) || RE_STREET_WORD.test(w1)) return m;
    const w1l = w1.toLowerCase();
    // miejscowość dwuczłonowa („Piotrków Trybunalski") i nazwa parku („Słowiński Park Narodowy";
    // przymiotnik bywa też nazwiskiem, więc nie na stopliście)
    if (POLISH_CITIES.has(`${w1l} ${w2.toLowerCase()}`)) return m;
    if (RE_FOLLOWED_BY_PARK.test(t.slice(offset + m.length, offset + m.length + 40))) return m;
    // w1 z oryginalnym odstępem (tabulator, kilka spacji), gdy zostaje przed maską
    const kept = m.slice(0, m.length - w2.length);
    if (RE_SURNAME_OBLIQUE.test(w2s.toLowerCase())) {
      // przymiotnik odmiejscowy po rzeczowniku („Starosty Wołomińskiego") to nazwa urzędu
      if (isGeoAdjective(w2s)) return m;
      // przymiotnik od miejscowości po nazwie krainy albo jednostki („Stowarzyszenie Przyjaciół Ziemi
      // Krzeszowickiej”, „z terenu Powiatu Dąbrowskiego”): człon nazwy regionu, nie nazwisko w dopełniaczu
      if (REGION_HEADS_OBLIQUE.has(w1l) && RE_REGION_ADJ_OBLIQUE.test(w2s.toLowerCase())) return m;
      // Znany eponim po głowie („Odruch Babińskiego") i dwuczłonowy eponim („Zespół Guillaina-Barrégo")
      // to nazwa, nie osoba. Tylko w dopełniaczu, bo w mianowniku „Objaw Kowalska" to osoba. Nazwisko
      // osoby rozpoznanej już w piśmie wygrywa z patronem mostu (patrz afterNonPersonContext).
      const knownOnBridge = w1l === 'moście' && ctx.maskedSurnames.has(normalizeSurnameKey(w2));
      if (
        (EPONYM_HEADS.has(w1l) && (eponymFits(w1l, w2) || w2s !== w2)) ||
        (w1l === 'moście' && !knownOnBridge)
      )
        return m;
      // przymiotnik w nazwie własnej („Zespół Kuratorskiej Służby Sądowej”, „w Galerii Jurajskiej”)
      if (w2s === w2 && obliqueAdjectiveInName(ctx, t, offset, m, w1, w2)) return m;
      ctx.bump('IMIE');
      return `${kept}${ctx.personMask(w2)}`;
    }
    return nominativeSurnamePairMask(ctx, m, w1, w2, w1l, kept, offset, t);
  });
}
// Para z nazwiskiem w mianowniku: czy pierwszy wyraz zostaje przed maską, czy maska obejmuje oba.
function nominativeSurnamePairMask(
  ctx: RedactCtx,
  m: string,
  w1: string,
  w2: string,
  w1l: string,
  kept: string,
  offset: number,
  t: string,
): string {
  if (LEGAL_ENTITY_WORDS.has(w1l)) return m; // „Nowa Ruda", „Izba …"
  // Granica komórki między wyrazami („Noc⇥Kaczyński", „Rano  Sosnowska  Oddział Wewnętrzny"):
  // sąsiednia kolumna nie tworzy z nazwiskiem nazwy własnej. Spacje liczą się od trzech albo od dwóch,
  // gdy wiersz ma drugą taką przerwę (pojedyncza podwójna spacja to częsta literówka z PDF).
  const cell = kept.includes('\t') || columnGapBetween(kept, t, offset);
  if (PROPER_NAME_HEADS.has(w1l)) {
    // Spacje rozdzielają komórki tylko w grafiku („Noc      Brzozowska"); w prozie „Kościół   Mariacki"
    // to dalej jedna nazwa.
    const headCell = kept.includes('\t') || (w1l === 'noc' && cell);
    // Przymiotnik uzgodniony z rodzajem głowy to człon nazwy („Puszcza Białowieska"); nieuzgodniony
    // („Noc Brzozowski spędził w celi") albo rzeczownik („Brama Wąsowicz") to nazwisko.
    if (
      !headCell &&
      headAgreesWithAdjective(w1l, w2.toLowerCase()) &&
      !properNamePairIsPerson(ctx, t, offset, m, w1l, w2)
    )
      return m;
    ctx.bump('IMIE');
    return `${kept}${ctx.personMask(w2)}`;
  }
  if (TITLE_WORDS.has(w1l) || ROLE_WORDS.has(w1l)) {
    ctx.bump('IMIE');
    return `${kept}${ctx.personMask(w2)}`; // „Prezes Gzowski"
  }
  if (NON_NAME_LEADERS.has(w1l) || RE_VERB_1ST_PERSON.test(w1l)) {
    // „Odwiedziliśmy Biebrzański Park Narodowy": przymiotnik przed nazwą instytucji to jej człon, ale
    // tylko w jednej frazie; po granicy komórki formy prawnej się nie szuka. Firma z nazwiskiem
    // właściciela („Dziś Gzowski Zakład Usługowy") nie robi z nazwiska przymiotnika, chyba że to
    // przymiotnik geograficzny.
    const next = cell
      ? undefined
      : RE_NEXT_CAP_WORD_1SP.exec(t.slice(offset + m.length, offset + m.length + 60))?.[1];
    const nextL = next?.toLowerCase() ?? '';
    if (
      next &&
      LEGAL_ENTITY_WORDS.has(nextL) &&
      !NOUN_NAME_LEADERS.has(w1l) &&
      !(OWNER_FIRM_HEADS.has(nextL) && !isGeoAdjective(w2))
    )
      return m;
    ctx.bump('IMIE');
    return `${kept}${ctx.personMask(w2)}`; // „Wczoraj Kowalski", „Sąsiad Kowalski"
  }
  // Wyraz z literą spoza polskiego alfabetu („Señor Kowalski") to zwykle tytuł albo nazwa, a nie
  // rzadkie imię; znane obce imiona („José") nie. Nazwa pola albo nagłówek kolumny („Nazwisko⇥Kowalski")
  // to etykieta. W obu przypadkach wyraz zostaje przed maską.
  if (
    (RE_NON_PL_LETTER.test(w1) && !FOREIGN_GIVEN_NAMES.has(w1l)) ||
    FORM_LABEL_WORDS.has(w1l) ||
    TABLE_HEADER_WORDS.has(w1l)
  ) {
    ctx.bump('IMIE');
    return `${kept}${ctx.personMask(w2)}`;
  }
  ctx.bump('IMIE');
  return pairCellMask(m, w2, ctx.personMask(w2)); // rzadkie imię i nazwisko w mianowniku: oba
}
/**
 * Pozycja „Nazwisko Imię” na liście osób za etykietą listy („Uczestnicy postępowania: Szczepaniuk Jan,
 * Wilk Anna”, „Strony: Kot Jan i Wróbel Anna”). Sama etykieta i imię nie wystarczają: „Hotel Krystyna”,
 * „Kawiarnia Maria”, „Radny Jan” to nazwa podmiotu albo rola. Pozytywny sygnał to nazwisko ze słownika
 * albo z homografów („Kot”, „Wilk”) albo końcówka nazwiska wschodniego „-uk” („Szczepaniuk”, „Kowalczuk”).
 * Pierwszy wyraz nie może być imieniem, tytułem, zawodem, rolą, nazwą podmiotu ani miejscowością.
 */
function reversedListItem(t: string, offset: number, m: string, w1: string, w2: string): boolean {
  const w1l = w1.toLowerCase();
  const w2l = w2.toLowerCase();
  if (!POLISH_FIRST_NAMES.has(w2l) || isFirstNameGenitive(w2l) || isFirstNameLike(w1)) return false;
  // zawód albo funkcja przed imieniem („Sporządził: Technik Jan⏎Wiśniewski”) to nie nazwisko
  if (
    RE_FUNCTION_WORD_START.test(w1) ||
    ORG_HEAD_WORDS.has(w1l) ||
    POLISH_CITIES.has(w1l) ||
    LIST_HEAD_NOT_SURNAME.has(w1l) ||
    FORM_LABEL_WORDS.has(w1l) ||
    isGeoAdjective(w1l)
  )
    return false;
  if (!isConfirmedSurname(w1) && !RE_UK_SURNAME.test(w1l)) return false;
  return personListItemAt(t, offset, offset + m.length);
}
// Nazwisko z końcówką „-uk”, „-iuk”, „-czuk” (co najmniej 6 liter): rzeczowniki pospolite na „-uk” są krótkie („druk”, „łuk”).
const RE_UK_SURNAME = /^\p{Ll}{4,}uk$/u;
// Odwrócona kolejność „Nazwisko Imię", częsta w nagłówkach e-maili.
function maskReversedPairs(ctx: RedactCtx): void {
  let lineStarts: number[] | undefined;
  ctx.text = ctx.text.replace(RE_PAIR, (m, w1: string, w2: string, offset: number, t: string) => {
    if (!isFirstNameLike(w2)) return m;
    const w1l = w1.toLowerCase();
    if (
      TITLE_WORDS.has(w1l) ||
      ROLE_WORDS.has(w1l) ||
      LEGAL_ENTITY_WORDS.has(w1l) ||
      LEGAL_ENTITY_WORDS.has(w2.toLowerCase())
    )
      return m;
    // Patron instytucji w wierszu nagłówka („Do: Hospicjum im. Jana Pawła II") to nie „Nazwisko Imię"
    // adresata. Bez nagłówka para i tak zostaje, więc strażnik tylko wyrównuje oba przypadki.
    if (precededByEponym(t, offset)) return m;
    if (
      !surnameBase(w1) &&
      !looksLikeSurname(w1) &&
      !inMailHeaderLine(t, offset, (lineStarts ??= lineStartsOf(t))) &&
      !stoplistedSurnameAnchored(t, offset, m, w1, w2) &&
      !reversedHomographAnchored(t, offset, w1l, w2.toLowerCase()) &&
      !reversedListItem(t, offset, m, w1, w2)
    )
      return m;
    ctx.bump('IMIE');
    return pairCellMask(m, w2, ctx.personMask(w1)); // klucz: nazwisko, czyli pierwszy wyraz
  });
}
// Zapis rekordu „Nazwisko, Imię" jako cała komórka: wiersz listy, pole CSV, wartość XML/JSON, adresat
// w nagłówku („To: Grabowski, Rafał <…>").
function maskCommaPairs(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_PAIR_COMMA,
    (m, w1: string, w2: string, w3: string | undefined, offset: number, t: string) => {
      if (!commaPairIsPerson(t, offset, m, w1, w2, w3)) return m;
      ctx.bump('IMIE');
      return ctx.personMask(w1);
    },
  );
}
// Imię i nazwisko małymi literami (czaty, e-maile, formularze).
function maskLowercasePairs(ctx: RedactCtx): void {
  const surnameLikeLo = (w: string): boolean =>
    !NON_SURNAME_ADJ.has(w) &&
    !LEGAL_ENTITY_WORDS.has(w) &&
    (surnameShaped(w) || (w.includes('-') && w.split('-').some(surnameShaped)));
  ctx.text = ctx.text.replace(RE_LOWER_RUN, (m) => {
    const words = m.split(/([ \t]+)/); // parzyste indeksy to wyrazy, nieparzyste separatory
    let changed = false;
    for (let i = 0; i + 2 < words.length; i += 2) {
      const w1 = words[i];
      const w2 = words[i + 2];
      const w1l = w1.toLowerCase();
      if (TITLE_WORDS.has(w1l) || ROLE_WORDS.has(w1l) || LEGAL_ENTITY_WORDS.has(w1l)) continue;
      if (!isFirstNameLike(w1) || !surnameLikeLo(w2.toLowerCase())) continue;
      ctx.bump('IMIE');
      words[i] = ctx.personMask(w2);
      words[i + 1] = '';
      words[i + 2] = '';
      changed = true;
      i += 2;
    }
    return changed ? words.join('') : m;
  });
}
function maskMaidenNames(ctx: RedactCtx): void {
  ctx.text = ctx.text.replace(
    RE_MAIDEN_NAME,
    (m, first: string, domuSurname: string | undefined, genplSurname: string | undefined) => {
      if (!isFirstNameLike(first)) return m;
      const surname = domuSurname ?? genplSurname ?? '';
      if (!surname || LEGAL_ENTITY_WORDS.has(surname.toLowerCase())) return m;
      // „Anna z domu Pomocy Społecznej" to instytucja „Dom …", nie nazwisko panieńskie
      if (domuSurname && MAIDEN_NOT_SURNAME.has(domuSurname.toLowerCase())) return m;
      ctx.bump('IMIE');
      return ctx.personMask(surname); // klucz: nazwisko panieńskie
    },
  );
}
export function passPersonPairs(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  maskSpouses(ctx, RE_SPOUSES);
  maskSpouses(ctx, RE_SPOUSES_LISTED);
  maskNameSequences(ctx);
  maskCollidingHomographPairs(ctx);
  maskNicknamePairs(ctx);
  maskSuffixSurnamePairs(ctx);
  maskReversedPairs(ctx);
  maskCommaPairs(ctx);
  maskLowercasePairs(ctx);
  maskMaidenNames(ctx);
}
