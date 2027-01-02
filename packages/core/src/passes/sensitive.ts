// Dane szczególne poza zdrowiem (art. 9 i 10 RODO): karalność i wymiar kary, procedura „Niebieskie
// Karty”, ubezwłasnowolnienie i władza rodzicielska, wyznanie, orientacja seksualna, przynależność
// do związku zawodowego albo partii. Tylko jako fakt o konkretnej osobie: kotwica jest ta sama co
// przy zdarzeniu zdrowotnym (osoba w członie, czasownik osoby w liczbie pojedynczej, bez przepisu,
// pouczenia, warunku, statystyki i pytania). Nazwa procedury w szkoleniu, cytat przepisu, wymiar
// kary w kodeksie, nazwa zakładu karnego i parafii zostają jawne.
import type { RedactCtx } from '../context.js';
import {
  anchoredEvent as ev,
  type AnchoredEvent,
  maskAnchoredEvents,
  namedMember,
} from './health.js';
import { escapeRe } from '../util.js';
import { isFirstNameGenitive, isFirstNameLike } from '../dict/names.js';
import { PERSON_MASK_SRC } from '../charset.js';
import { PERSON_ADDR_LABEL_SRC, prisonFieldOfParty } from '../guards/institution-address.js';

const LO = 'a-ząćęłńóśźż';
const UP = 'A-ZĄĆĘŁŃÓŚŹŻ';
const LETTER = `${LO}${UP}`;
const L = `[${LO}]*`;
const SP0 = '[ \\t]*';
const SP8 = '[ \\t]{1,8}';
/** Odstęp po łączniku w lookbehindzie, także przełamanie wiersza („był⏎karany”); ograniczony, bo Node 20. */
const SPN = '(?:[ \\t]{1,8}|[ \\t]{0,4}\\r?\\n[ \\t]{0,4})';
/** Odstęp między wyrazami, także przełamanie wiersza w środku frazy. */
const WS = '(?:[ \\t]{1,4}|[ \\t]{0,4}\\r?\\n[ \\t]{0,8})';
const NLA = `(?![${LETTER}])`;
const NLB = `(?<![${LETTER}])`;
/** Pierwsza litera wielka albo mała (fraza na początku zdania). */
const cap = (w: string): string => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}`;
const alt = (...words: string[]): string => words.map(cap).join('|');
const lookBack = (s: string, at: number, n: number): string => s.slice(Math.max(0, at - n), at);

/** Łącznik w liczbie pojedynczej (i „są”, „to” przy rodzinie): orzeczenie o osobie. */
const COPULA = alt(
  'jest',
  'jestem',
  'był',
  'była',
  'byłem',
  'byłam',
  'został',
  'została',
  'zostałem',
  'zostałam',
  'bywał',
  'bywała',
  'pozostaje',
);
/** Zaprzeczenie tuż przed łącznikiem („nie był karany”): oświadczenie o niekaralności, nie fakt karalności. */
const RE_NEG_COPULA = new RegExp(
  `${NLB}nie${SP8}(?:jest|jestem|był|była|byłem|byłam|został|została|zostałem|zostałam|bywał|bywała)${SP8}(?:[${LO}\\d.]+${SP8}){0,3}$`,
  'i',
);

/* ── Karalność ── */

/** Okolicznik czasu z rokiem między łącznikiem a „karany” („była w 2018 r. karana”, „była w roku 2019 karana”). */
const KAR_TIME = `(?:w${SP8}(?:roku${SP8})?\\d{4}(?:${SP8}r(?:\\.|oku))?|w${SP8}latach${SP8}\\d{4}[–-]\\d{2,4})`;
const KAR_ADV = `uprzednio|wcześniej|już|wielokrotnie|kilkakrotnie|kilkukrotnie|dwukrotnie|trzykrotnie|prawomocnie|kiedyś|niegdyś|ponownie|sądownie|w${SP8}przeszłości`;
/** Wyraz opisu czynu po „za” („za znęcanie się nad rodziną”, „za przestępstwo z art. 178a § 1 kk”): bez spójnika i nowego członu. */
/** „k.k.” także bez końcowej kropki: kropka po skrócie bywa zarazem końcem zdania. */
const CODE = `(?:kk|kw|kks|k\\.k\\.?|k\\.w\\.?|Kodeksu${WS}karnego|Kodeksu${WS}wykroczeń)(?![${LETTER}])`;
/**
 * Spójnik przed dalszym rzeczownikiem czynu („za kradzież z włamaniem i rozbój”, „nad żoną i dziećmi”),
 * ale nie przed czasownikiem nowego członu („i od jesieni mieszka”, „i nie podjął”, „i chodzi”).
 */
const CZYN_CONJ = `(?:i|oraz|lub|albo)(?=${WS}(?!(?:nie|się|jest|są|ma|od|do|po|na|w|we|z|ze|za|to|tam|też|już)${NLA})[${LO}]{3,}(?<!ł|ła|ło|li|ły|je|dzi|ci|si|wi|bi|pi)${NLA})`;
/**
 * Przepis przed wyrazem i z nazwą kodeksu: gołe „art” nie jest wyrazem opisu czynu, inaczej maska
 * urywa się w środku przepisu („[…]. 286 § 1 kk”).
 */
const CZYN_W = `(?:art\\.${SP0}\\d+[a-z]?(?:${SP0}§${SP0}\\d+)?(?:${SP0}pkt${SP0}\\d+)?(?:${WS}${CODE})?|§${SP0}\\d+(?:${WS}${CODE})?|\\((?=${SP0}(?:art|§|[${LO}]))[^()\\n]{1,50}\\)|${CZYN_CONJ}|(?!(?:i|a|oraz|ale|lecz|że|iż|który|która|które|wyrokiem|wyrok|od|przez|na|do|mimo|art|grzywną|grzywny|karą|karę)${NLA})[${LO}]{2,}|się|(?:z|ze|w|we|nad|pod|po)(?=${WS}[${LETTER}§]))`;
const CZYN = `za${WS}(?!(?:to|co|niego|nią|nich|pomocą|pośrednictwem|zgodą)${NLA})[${LO}]{2,}(?:${WS}${CZYN_W}){0,6}`;
/** Rodzaj i wymiar kary („grzywny”, „2 lat pozbawienia wolności w zawieszeniu”). */
/** Wysokość grzywny („w wysokości 100 stawek dziennych po 20 zł”) i okres próby („na okres 3 lat próby”). */
const FINE_AMOUNT = `${WS}w${WS}(?:wysokości|liczbie)${WS}[^;,.\\n]{0,40}?(?:stawek${WS}dziennych(?:${WS}po${WS}\\d[\\d ]{0,8}${WS}(?:zł|złotych))?|zł|złotych)(?![${LETTER}])`;
const PROBATION = `${WS}na${WS}(?:okres${WS})?(?:\\d{1,2}|[${LO}]{3,12})${WS}(?:lat|lata|rok|roku|miesięcy|miesiące)(?:${WS}próby)?`;
/** Zawieszenie wykonania z okresem próby („w zawieszeniu na 4 lata”, „z warunkowym zawieszeniem jej wykonania na okres 2 lat próby”). */
const SUSP = `(?:${WS}(?:w${WS}zawieszeniu|z${WS}warunkowym${WS}zawieszeniem(?:${WS}(?:jej${WS})?wykonania)?)(?:${PROBATION})?)?`;
/** Treść kary ograniczenia wolności („polegającą na wykonywaniu nieodpłatnej kontrolowanej pracy na cele społeczne w wymiarze 30 godzin miesięcznie”). */
const WORK = `(?:${WS}polegając(?:ą|ej)${WS}na${WS}wykonywaniu(?:${WS}(?:nieodpłatnej|kontrolowanej|pracy|na|cele|społeczne|społecznej|rzecz)){1,7}(?:${WS}w${WS}wymiarze${WS}\\d{1,3}${WS}godzin(?:${WS}(?:w${WS}stosunku${WS})?miesięcznie)?)?)?`;
const KARA = `karę${WS}(?:grzywny(?:${FINE_AMOUNT})?|aresztu|ograniczenia${WS}wolności|pozbawienia${WS}wolności|[^;.\\n]{1,60}?(?:pozbawienia|ograniczenia)${WS}wolności)${SUSP}${WORK}`;
/** Kara karna w narzędniku po „karany” („grzywną w wysokości 300 zł”, „karą 2 lat pozbawienia wolności”). */
const KARA_INS = `(?:grzywną(?:${FINE_AMOUNT})?|karą${WS}(?:grzywny(?:${FINE_AMOUNT})?|aresztu|ograniczenia${WS}wolności|pozbawienia${WS}wolności|[^;.\\n]{1,60}?(?:pozbawienia|ograniczenia)${WS}wolności)${SUSP}${WORK})`;
/** „skazany na sukces”, „skazana na niepowodzenie” to zwrot, a nie wyrok: po „na” tylko kara. */
const KARAN = `(?:karan|skazan)(?:y|a)(?!${WS}na${WS}(?!kar[ęy]|łączną|\\d|dożywo|śmierć)[${LETTER}])`;
/** Wymiar bez słowa „karę” („skazany na 2 lata pozbawienia wolności”, „na rok i 6 miesięcy ograniczenia wolności”). */
const NUM_W = `(?:\\d{1,2}|[${LO}]{3,12})`;
/** Jednostka wymiaru, także skrótem w notatce i karcie karnej („10 mies.”, „2 l.”). */
const YEAR_U = `(?:lat|lata|rok|roku|l\\.)`;
const MONTH_U = `(?:miesięcy|miesiące|mies\\.|m-cy)`;
const TERM_U = `(?:${YEAR_U}|${MONTH_U})`;
const TERM = `${NUM_W}${WS}${TERM_U}(?:${WS}i${WS}${NUM_W}${WS}${MONTH_U})?${WS}(?:pozbawienia|ograniczenia)${WS}wolności${SUSP}${WORK}`;
/** Zawieszenie wymagane: sam wymiar z zawieszeniem i okresem próby to rozstrzygnięcie, a nie granica z kodeksu. */
const SUSP_REQ = `${WS}(?:w${WS}zawieszeniu|z${WS}warunkowym${WS}zawieszeniem(?:${WS}(?:jej${WS})?wykonania)?)(?:${PROBATION})?`;
const TERM_SUSP = `${NUM_W}${WS}${TERM_U}(?:${WS}i${WS}${NUM_W}${WS}${MONTH_U})?${WS}(?:pozbawienia|ograniczenia)${WS}wolności${SUSP_REQ}${WORK}`;
/** Okres próby po zawieszeniu w szyku karty karnej („warunkowo zawieszona na okres próby 2 lat”). */
const SUSP_CARD = `(?:${SP0},)?${WS}warunkowo${WS}zawieszon(?:a|ej|ą)(?:${WS}na${WS}okres${WS}próby${WS}${NUM_W}${WS}${YEAR_U}|${PROBATION})?`;
/**
 * Kara w każdym przypadku z konkretnym wymiarem („kara 1 roku pozbawienia wolności z warunkowym
 * zawieszeniem”, „kara łączna 5 lat i 6 miesięcy…”, w karcie karnej „kara pozbawienia wolności
 * 10 miesięcy”). Granica z kodeksu („od 3 miesięcy do 5 lat”, „do lat 3”) nie zaczyna się liczbą.
 */
const KARA_MEASURE = `(?:${TERM}|(?:pozbawienia|ograniczenia)${WS}wolności${WS}${NUM_W}${WS}${TERM_U}(?:${WS}i${WS}${NUM_W}${WS}${MONTH_U})?(?:${SUSP_CARD})?${SUSP}|grzywny${FINE_AMOUNT})`;
const KARA_ANY = `${cap('kar')}(?:a|y|ę|ą|ze)${WS}(?:łączn(?:a|ej|ą)${WS})?${KARA_MEASURE}`;
/** Sygnatura sprawy karnej albo dozoru w wierszu („IV K 611/25”, „Kd 21/26”, „II Ko 14/24”). */
const RE_CRIM_SIG = new RegExp(
  `${NLB}(?:[IVX]{1,5}[ \\t]{1,3})?K[dop]?[ \\t]{1,3}\\d{1,5}/\\d{2}(?!\\d)`,
);
/** Wiersz tekstu z pozycją (bez końców wiersza, najwyżej 300 znaków w każdą stronę). */
function lineAt(w: string, o: number, len = 0): string {
  const before = lookBack(w, o, 300);
  const after = w.slice(o + len, o + len + 300);
  const nl = after.indexOf('\n');
  return `${before.slice(before.lastIndexOf('\n') + 1)}${w.slice(o, o + len)}${nl < 0 ? after : after.slice(0, nl)}`;
}
const SENTENCE_TAIL = `na${WS}(?:${KARA}|${TERM})`;
/** Czyn i kara w dowolnej kolejności („za kradzież grzywną…”, „grzywną … za kradzież”, „na karę … za przyjęcie korzyści”). */
const KARAN_TAIL = `(?:${WS}(?:prawomocnie|wielokrotnie|dwukrotnie))?(?:${WS}wyrokiem${WS}(?:nakazowym|łącznym|zaocznym))?(?:${WS}${KARA_INS})?(?:${WS}${CZYN})?(?:${WS}${KARA_INS})?(?:${WS}${SENTENCE_TAIL})?(?:${WS}${CZYN})?`;
/** Miejsce pozbawienia wolności po czasowniku osoby („przebywa w zakładzie karnym”, „napisał z więzienia”). */
/** Miejscowość w nazwie zakładu („w Zakładzie Karnym w Garbalinie”): bez niej maska urywa się w środku nazwy. */
/**
 * Dalszy wyraz nazwy miejscowości idzie pod maskę, gdy poprzedni jest przymiotnikiem w miejscowniku
 * („w Nowym Wiśniczu”, „w Starej Wsi”), dalszy jest przymiotnikiem („w Strzelcach Opolskich”, „w Białej
 * Podlaskiej”) albo za nim stoi koniec członu: inaczej maska urywała się w środku nazwy. Najwyżej dwa
 * dalsze wyrazy („w Nowym Mieście Lubawskim”, „w Nowym Dworze Gdańskim”).
 */
/** „Białymstoku Oddział⏎Zewnętrzny”, „Białymstoku-Oddział Zewnętrzny”: oddział zakładu nie jest częścią nazwy miejscowości. */
const NOT_BRANCH = `(?!Oddział[${LO}]{0,2}${WS}[Zz]ewnętrzn)`;
const TOWN_W = `${NOT_BRANCH}[${UP}][${LO}]+(?:-${NOT_BRANCH}[${UP}][${LO}]+)?`;
// Wyraz po przymiotniku w miejscowniku tylko zaraz po pierwszym wyrazie nazwy („w Nowym Wiśniczu”,
// „w Białej Podlaskiej”), a przymiotnik dalej tylko bez wyrazu z wielkiej litery za nim: bez kropki
// (OCR, sklejone wiersze) maska zjadała początek następnego zdania („w Białej Podlaskiej Sąd odmówił”)
// albo osobę za nazwą („w Białymstoku Kowalskiej Anny nie zna”). Przymiotnik regionu („Pomorskim”,
// „Opolskich”) nie bywa nazwiskiem w tej pozycji, więc idzie pod maskę bez względu na dalszy wyraz.
const TOWN_REGION_ADJ = `(?:Pomorsk|Opolsk|Podlask|Lubawsk|Gdańsk|Mazowieck|Wielkopolsk|Śląsk|Kujawsk|Krajeńsk|Lubelsk|Kłodzk|Odrzańsk|Warmińsk|Mazursk|Wielk|Górn|Doln)(?:ich|im|iej|ej|ym|ych)${NLA}`;
const TOWN_TAIL =
  `(?:(?<=(?:ym|im|ej))[ \\t]{1,4}${TOWN_W})?` +
  `(?:[ \\t]{1,4}${TOWN_REGION_ADJ}|[ \\t]{1,4}[${UP}][${LO}]*(?:ych|ich|ym|im|ej)${NLA}(?![ \\t]{1,4}[${UP}])|[ \\t]{1,4}${TOWN_W}(?=[ \\t]*[,.;:)\\n]|[ \\t]*$)){0,2}`;
const PRISON_TOWN = `(?:${WS}(?:w|we)${WS}${TOWN_W}${TOWN_TAIL})?`;
/** Numer zakładu między nazwą i miejscowością („w Zakładzie Karnym nr 2 w Strzelcach Opolskich”). */
const PRISON_NO = `(?:${WS}(?:nr|Nr|NR)\\.?[ \\t]{0,4}\\d{1,3}(?![\\d/${LETTER}]))?`;
/** Miejscowość w mianowniku po skrócie bez przyimka („ZK Nowy Wiśnicz”, „AŚ Kraków-Podgórze”). */
const PRISON_ABBR_TOWN = `(?:[ \\t]{1,4}(?!(?:Pan|Pani|Państwo|Sąd|Sądu|OZ|Oddział[${LO}]{0,2})${NLA})${TOWN_W}(?:[ \\t]{1,4}${TOWN_W}(?=[ \\t]{0,4}(?:[,.;:)\\n]|$)))?${NLA})`;
const PRISON = `(?:w|z|do|ze)${WS}(?:(?:[Zz]akładzie${WS}[Kk]arnym|[Zz]akładu${WS}[Kk]arnego|[Aa]reszcie${WS}[Śś]ledczym|[Aa]resztu${WS}[Śś]ledczego)${NLA}${PRISON_NO}${PRISON_TOWN}|(?:ZK|AŚ)${NLA}${PRISON_NO}(?:${PRISON_ABBR_TOWN}|${PRISON_TOWN})|(?:areszcie|aresztu|więzieniu|więzienia)${NLA})`;
/**
 * Oddział zewnętrzny po nazwie zakładu („Areszt Śledczy w Białymstoku Oddział Zewnętrzny w Hajnówce”, „…,
 * Oddziale Zewnętrznym w Nowym Wiśniczu”, „ZK Barczewo OZ Hajnówka”): miejscowość oddziału wskazuje miejsce
 * pobytu dokładniej niż sama nazwa zakładu. Przed oddziałem odstęp, przecinek, łącznik, nawias albo jeden koniec
 * wiersza (pusty wiersz kończy nazwę). Na początku wzorca reszta miejscowości zakładu, przy której urwał się wzorzec
 * nazwy („w Stargardzie Szczecińskim Oddział…”) albo którą zakrył przebieg miejscowości.
 */
const BRANCH_ADJ = `(?:Now|Star|Biał|Czarn|Czerwon|Wielk|Mał|Duż|Dobr|Such|Wysok|Górn|Doln)[yaei]`;
const BRANCH_TOWN = `(?:${WS}(?:w|we)${WS}(?:\\[MIEJSCOWOŚĆ\\]|${TOWN_W}${TOWN_TAIL})|[ \\t]{1,4}\\[MIEJSCOWOŚĆ\\]|[ \\t]{1,4}${BRANCH_ADJ}[ \\t]{1,4}${TOWN_W}|${PRISON_ABBR_TOWN})?`;
const BRANCH_SEP = `[ \\t]{0,4},?[ \\t]{0,4}(?:\\r?\\n[ \\t]{0,8})?(?:[-–—][ \\t]{0,4}(?:\\r?\\n[ \\t]{0,8})?)?`;
const BRANCH_NAME = `(?:[Oo]ddział(?:u|em)?${WS}[Zz]ewnętrzn(?:y|ego|ym)|[Oo]ddziale${WS}[Zz]ewnętrznym|OZ)${NLA}${PRISON_NO}${BRANCH_TOWN}`;
const PRISON_BRANCH = `(?:(?:${WS}(?:w|we)${WS}\\[MIEJSCOWOŚĆ\\])?(?:[ \\t]{1,4}(?!Oddział)${TOWN_W}){0,2}(?:${BRANCH_SEP}${NLB}${BRANCH_NAME}|${WS}\\([ \\t]{0,4}${BRANCH_NAME}[ \\t]{0,4}\\)))`;
const PRISON_VERB = alt(
  'przebywa',
  'przebywał',
  'przebywała',
  'siedzi',
  'siedział',
  'siedziała',
  'jest',
  'był',
  'była',
  'trafił',
  'trafiła',
  'wyszedł',
  'wyszła',
  'wrócił',
  'wróciła',
  'napisał',
  'napisała',
  'pisze',
  'pisał',
  'pisała',
  'dzwoni',
  'dzwonił',
  'dzwoniła',
  'osadzony',
  'osadzona',
  'przewieziony',
  'przewieziona',
  'umieszczony',
  'umieszczona',
  'zwolniony',
  'zwolniona',
  'przywieziony',
  'przywieziona',
  'doprowadzony',
  'doprowadzona',
  'konwojowany',
  'konwojowana',
);
/** Zakład w bierniku po czasowniku wyjścia („opuścił Zakład Karny w Barczewie”, „opuściła ZK Barczewo”). */
const PRISON_ACC = `(?:(?:[Zz]akład${WS}[Kk]arny|[Aa]reszt${WS}[Śś]ledczy)${NLA}${PRISON_NO}${PRISON_TOWN}|(?:ZK|AŚ)${NLA}${PRISON_NO}(?:[ \\t]{1,4}${TOWN_W}${NLA}|${PRISON_TOWN}))${PRISON_BRANCH}?`;
const LEAVE_VERB = alt('opuścił', 'opuściła', 'opuszcza', 'opuściłem', 'opuściłam');
const PRISON_ADV = `obecnie|teraz|już|wtedy|niedawno|ponownie|znowu|znów|nadal|wciąż|sam|sama|tymczasowo|od${SP8}[${LO}]{3,12}`;
/**
 * Cel pobytu po „w ramach” i „w celu” to wizyta tylko wtedy, gdy nazywa czynność gościa albo urzędu
 * („w ramach kontroli”, „w celu przeprowadzenia oceny”, „w celu przekazania paczki”). „W ramach
 * środka zapobiegawczego”, „w celu wykonania orzeczonej kary” i „w celu zabezpieczenia toku
 * postępowania” to cel osadzenia, więc samo „w ramach” albo „w celu” nie odsłania pobytu.
 */
const GUEST_AIM = `(?:kontrol|wizyt|wizytacj|inspekcj|monitoring|wywiad|obowiązk|pracy|służb|praktyk|staż|szkoleni|projekt|program|współprac|spotka|mediacj|dyżur|posiedzeni|lustracj|audyt)${L}`;
const GUEST_GOAL = `(?:przeprowadzeni|dokonani|ocen|sprawdzeni|kontrol|wizytacj|wizyt|rozmow|odwiedzeni|przekazani|dostarczeni|spotkani|przesłuchani|omówieni|przedstawieni|udzieleni|wygłoszeni|realizacj|podpisani|szkoleni|nawiązani|zebrani|złożeni|odebrani|zapoznani|lustracj|audyt)${L}`;
/**
 * Pobyt w zakładzie służbowo albo z wizytą („był w areszcie na rozmowie z osadzonym”, „w ramach
 * wywiadu”, „u klienta”, „od 8:00 do 16:00”, „opuścił areszt po wizytacji”): obecność w zakładzie,
 * a nie pozbawienie wolności. „Codziennie” tylko na końcu członu albo przed czynnością pracy
 * („był w więzieniu codziennie”), a nie przed czynnością osadzonego („i codziennie uczestniczy w zajęciach”).
 */
const RE_VISIT_AFTER = new RegExp(
  `^[^.;!?\\n]{0,50}?${NLB}(na${WS}(?:rozmow|wizytacj|widzeni|spotkani|praktyk|staż|szkoleni|dyżur|kontrol|przesłuchani|konferencj|zebrani|odpraw|wizyt|zmian)${L}|w${WS}ramach${WS}${GUEST_AIM}|w${WS}celu${WS}${GUEST_GOAL}|po${WS}(?:zakończeniu${WS})?(?:wizyt|wizytacj|kontrol|inspekcj|spotkani|posiedzeni|szkoleni|konferencj|uroczystoś|odpraw|rozmow)${L}|z${WS}wizyt${L}|służbowo|codziennie(?=[ \\t]*(?:[.,;)\\n]|$)|${WS}(?:pracuj|dojeżdż|prowadz|dyżur))|u${WS}(?:klient|osadzon|podopieczn|więźni|syn|córk|ojc|matk|męż|brat|kuzyn)${L}|od${WS}\\d{1,2}[:.]\\d{2}|(?:w|do)${WS}pracy|w${WS}sprawie${WS}(?:swojego${WS}|swojej${WS})?(?:klient|osadzon|podopieczn|więźni|syn|córk|ojc|matk|męż|brat|kuzyn)${L}|(?:aby|żeby|by)${WS}(?:przekazać|odwiedzić|dostarczyć|złożyć|spotkać${WS}się|porozmawiać|odebrać|zobaczyć|wpłacić)|gdzie${WS}(?:pracował|pracowała|pracuje|pełnił|pełniła|był${WS}zatrudniony|była${WS}zatrudniona))${NLA}`,
);
/** Wizyta u osadzonego („u syna”, „na widzeniu”, „z osadzonym”): znak osadzenia w zdaniu dotyczy tej osoby, nie podmiotu. */
const RE_VISIT_PERSON = new RegExp(
  `${NLB}(?:u${WS}(?:klient|osadzon|podopieczn|więźni|syn|córk|ojc|matk|męż|brat|kuzyn)${L}|widzeni${L}|z${WS}(?:osadzon|więźni|skazan|aresztowan|klient|podopieczn)${L})${NLA}`,
);
/** Zawód albo funkcja na początku członu („Kurator Anna Nowak była w Zakładzie Karnym…”, „Pracownik socjalny był w areszcie”). */
const PRISON_STAFF = alt(
  'kurator',
  'kuratorka',
  'adwokat',
  'adwokatka',
  'obrońca',
  'radca',
  'aplikant',
  'aplikantka',
  'pracownik',
  'pracownica',
  'strażnik',
  'funkcjonariusz',
  'funkcjonariuszka',
  'wychowawca',
  'wychowawczyni',
  'psycholog',
  'psycholożka',
  'lekarz',
  'lekarka',
  'pielęgniarka',
  'pielęgniarz',
  'kapelan',
  'ksiądz',
  'duchowny',
  'asystent',
  'asystentka',
  'policjant',
  'policjantka',
  'prokurator',
  'sędzia',
  'mediator',
  'mediatorka',
  'tłumacz',
  'tłumaczka',
  'terapeuta',
  'terapeutka',
  'dyrektor',
  'dyrektorka',
  'inspektor',
  'rzecznik',
  'wizytator',
  'student',
  'studentka',
  'praktykant',
  'praktykantka',
  'stażysta',
  'stażystka',
  'notariusz',
  'komornik',
  'dzielnicowy',
  'wolontariusz',
  'wolontariuszka',
  'koordynator',
  'koordynatorka',
);
const RE_STAFF_HEAD = new RegExp(`^[ \\t"„(–-]*(?:${PRISON_STAFF})${NLA}`);
/**
 * Rola po „jako” za miejscem („przebywa w rodzinie zastępczej jako rodzic zastępczy”, „był w areszcie
 * jako kurator sądowy”): osoba jest tam w funkcji, a nie jako dziecko w pieczy albo osadzony.
 */
const RE_ROLE_AS_AFTER = new RegExp(
  `^[^;!?\\n]{0,60}?${NLB}jako${WS}(?:${PRISON_STAFF}|${alt('rodzic', 'rodzice', 'opiekun', 'opiekunka', 'opiekunowie')}|(?:${alt('matka', 'ojciec')})${WS}zastępcz${L})${NLA}`,
);
/**
 * Urząd albo funkcja na początku członu („Minister Sprawiedliwości”, „Starosta”, „Pan Minister”). Sam
 * urząd nie odróżnia wizyty od osadzenia (posła, wójta czy prezesa też się aresztuje), więc jego pobyt
 * w zakładzie jest jawny tylko przy znaczniku wizyty w tym samym zdaniu (RE_VISIT_MARK).
 */
const PRISON_GUEST = alt(
  'minister',
  'ministra',
  'wiceminister',
  'sekretarz',
  'podsekretarz',
  'wojewoda',
  'wicewojewoda',
  'starosta',
  'wicestarosta',
  'marszałek',
  'wicemarszałek',
  'poseł',
  'posłanka',
  'europoseł',
  'europosłanka',
  'senator',
  'senatorka',
  'burmistrz',
  'wiceburmistrz',
  'wójt',
  'prezydent',
  'wiceprezydent',
  'premier',
  'radny',
  'radna',
  'ławnik',
  'ławniczka',
  'komendant',
  'komendantka',
  'naczelnik',
  'naczelniczka',
  'kierownik',
  'kierowniczka',
  'prezes',
  'prezeska',
  'wiceprezes',
  'przewodniczący',
  'przewodnicząca',
  'przedstawiciel',
  'przedstawicielka',
  'delegat',
  'delegatka',
  'dziennikarz',
  'dziennikarka',
  'reporter',
  'reporterka',
  'fotoreporter',
  'ekspert',
  'ekspertka',
  'audytor',
  'audytorka',
  'kontroler',
  'kontrolerka',
  'biskup',
  'arcybiskup',
  'proboszcz',
  'kapłan',
  'rzeczniczka',
  'wizytatorka',
  'generał',
  'pułkownik',
  'gość',
  'zastępca',
  'zastępczyni',
  'wicedyrektor',
  'wicedyrektorka',
);
/** „Przedstawiciel ustawowy” to rodzic albo opiekun osoby z pisma, a nie urzędowy gość. */
const RE_OFFICIAL_HEAD = new RegExp(
  `^[ \\t"„(–-]*(?:(?:Pan|Pani)${SP8})?(?:${PRISON_GUEST}|${PRISON_STAFF})${NLA}(?!${SP8}ustawow)`,
);
/** Zbiorowość albo rzecz na początku członu („Komisja przebywała…”, „Transport był w areszcie”): nie osadzony. */
const PRISON_GROUP = alt(
  'goście',
  'komisja',
  'delegacja',
  'zespół',
  'grupa',
  'ekipa',
  'kontrola',
  'inspekcja',
  'wizytacja',
  'rada',
  'komitet',
  'wycieczka',
  'klasa',
  'chór',
  'orkiestra',
);
const RE_GROUP_HEAD = new RegExp(`^[ \\t"„(–-]*(?:${PRISON_GROUP})${NLA}`);
const PRISON_THING = alt(
  'transport',
  'konwój',
  'dokumenty',
  'dokumentacja',
  'akta',
  'pismo',
  'list',
  'listy',
  'paczka',
  'przesyłka',
  'korespondencja',
  'sprzęt',
  'towar',
  'ładunek',
  'depozyt',
  'samochód',
  'pojazd',
  'autobus',
  'radiowóz',
);
const RE_PRISON_THING_HEAD = new RegExp(`^[ \\t"„(–-]*(?:${PRISON_THING})${NLA}`);
/** Urząd w Służbie Więziennej („Zastępca Dyrektora Okręgowego Służby Więziennej”): personel zakładu. */
const RE_PRISON_SERVICE = new RegExp(`${NLB}(?:[Ss]łużb${L}${WS}[Ww]ięzienn${L}|SW)${NLA}`);
/** Czasownik osadzenia w członie przed miejscem: pozbawienie wolności bez względu na podmiot. */
const RE_DETAIN_VERB = new RegExp(
  `${NLB}(?:siedzi|siedział|siedziała|trafił|trafiła|osadzon[${LO}]*|przewiezion[${LO}]*|przywiezion[${LO}]*|doprowadzon[${LO}]*|konwojowan[${LO}]*|umieszczon[${LO}]*|zwolnion[${LO}]*|wyszedł|wyszła)${NLA}`,
);
/** Obecny pobyt urzędu („Wójt przebywa w areszcie”): wizyta ma czas przeszły, obecny pobyt osoby to osadzenie. */
const RE_PRESENT_STAY = new RegExp(`${NLB}przebywa${NLA}`);
/**
 * Znacznik wizyty albo czynności urzędowej w zdaniu: czynność, której osadzony nie wykonuje („z wizytą”,
 * „wizytował”, „z okazji”, „na uroczystości”, „gdzie otworzył/zwiedził/wręczył”, „w ramach kontroli”).
 * Czynność, którą wykonuje też osadzony, liczy się tylko z gronem kierownictwa albo personelu jako
 * drugą stroną: towarzystwo kierownictwa (towarzystwo funkcjonariusza to konwój), spotkanie z gronem
 * („z dyrekcją”, „z funkcjonariuszami”; spotkanie z dyrektorem bywa sprawą osadzonego), podziękowanie
 * personelowi. Podpisanie albo wręczenie tylko bezosobowe i bez zaimka osoby („gdzie podpisano
 * porozumienie”, ale „gdzie wręczono mu postanowienie”, „gdzie podpisał pełnomocnictwo”: sprawa osoby).
 */
const DIRECTORATE = `(?:dyrekcj|dyrektor|kierownictw|komendant|naczelnik|funkcjonariusz)${L}`;
const MANAGEMENT = `(?:dyrekcj|dyrektor|kierownictw|komendant|naczelnik)${L}`;
const STAFF_BODY = `(?:dyrekcj${L}|kierownictw${L}|(?:dyrektor|komendant|naczelnik|funkcjonariusz)ami${NLA})`;
const SUBJECT_PRON = `(?:mu|jej|go|ją|z${WS}ni(?:m|ą))${NLA}`;
const RE_VISIT_MARK = new RegExp(
  `${NLB}(?:z${WS}(?:wizyt|okazji)|wizytow|wizytacj|uroczyst|otwarci|na${WS}(?:obchod|inauguracj)|w${WS}ramach${WS}(?:kontrol|wizyt|inspekcj)|w${WS}towarzystwie${WS}${MANAGEMENT}|spotka${L}${WS}się${WS}z${WS}${STAFF_BODY}|(?:po)?dzięk${L}${WS}(?:${DIRECTORATE}|za${WS}służb)|gdzie${WS}(?:otworzy|otwar|zainaugurowa|wręczy|zwiedz)|gdzie${WS}(?:wręczono|podpisano)(?!${WS}${SUBJECT_PRON}))`,
  'i',
);
/**
 * Znak osadzenia, który przeważa znacznik wizyty: zatrzymanie, zarzut, wyrok, areszt tymczasowy,
 * czynność procesowa, okres pobytu i zwolnienie. Liczba mnoga („zatrudnieniu skazanych”) to inne osoby.
 */
const COUNT = `\\d{1,3}|kilk${L}|wiel${L}|pół|półtor${L}|dw${L}|trz${L}|czter${L}|pięć|pięciu|parę|paru`;
/** Odbywanie kary (też wzorzec zdarzenia odbywania kary niżej): pobyt w zakładzie jako osadzony. */
/**
 * Warunkowe przedterminowe zwolnienie osoby (liczba pojedyncza): dotyczy tylko odbywającego karę.
 * „Warunkowych przedterminowych zwolnień” w liczbie mnogiej to temat, nie osoba.
 */
const PAROLE = `(?:warunkow(?:e|ego|emu|ym)${WS})?przedterminow(?:e|ego|emu|ym)${WS}zwolnieni(?:e|a|u|em)`;
/** Osoba zaraz po frazie w dopełniaczu („… zwolnienia Pana Adama Wróbla”, „… jego syna”). */
const RE_OWNER_AFTER_PAROLE = new RegExp(
  `^${WS}(?:[Pp]an(?:a|i)${WS}[${UP}]|(?:jego|jej|mojego|mojej|syna|męża|brata|ojca)${NLA}|[${UP}][${LO}]+${WS}[${UP}])`,
);
/** Czasownik przepisu tuż przed instytucją prawa („Kodeks … przewiduje”, „ustawa reguluje”). */
const RE_LAW_PROVIDES = new RegExp(
  `${NLB}(?:przewiduje|przewidują|przewidywał|przewidywała|reguluje|regulują|określa|określają|dopuszcza|dopuszczają|wprowadza|wprowadził|zna)${SP8}(?:(?:też|także|również|instytucję)${SP8}){0,2}$`,
);
/** Przepis jako podmiot przed czasownikiem („Kodeks karny”, „ustawa”, „art. 77”, „regulamin”). */
const RE_LAW_SUBJECT = new RegExp(
  `${NLB}(?:ustaw${L}|kodeks${L}|k\\.${SP0}k\\.|kkw|art\\.|artykuł${L}|przepis${L}|regulamin${L}|rozporządzeni${L})`,
  'i',
);
/** Osoba w zdaniu z instytucją prawa: tytuł z nazwą, maska osoby, „skazanego X”, zaimek osoby albo dzierżawczy. */
const RE_LAW_PERSON = new RegExp(
  `(?:${NLB}(?:[Pp]an(?:a|u|em|i|ią)?|[Pp]aństw(?:a|u)|skazan(?:y|a|ego|ej|emu|ym|ą)|osadzon(?:y|a|ego|ej|emu|ym|ą))${WS}[${UP}]|${PERSON_MASK_SRC}|${NLB}(?:jego|jej|ich|mu|go|niego|niej|nim|nią|nich|on|ona|mój|moja|mojego|mojej|mojemu|swoj${L}|mi|mnie|ja)${NLA})`,
);
const RE_LAW_PAIR = new RegExp(`${NLB}([${UP}][${LO}]+)${SP8}[${UP}][${LO}]+`, 'g');
/**
 * Instytucja prawa jako dopełnienie przepisu („Art. 77 Kodeksu karnego przewiduje warunkowe…”): tylko z przepisem
 * w podmiocie i bez osoby w zdaniu. „Sąd/Postanowienie/Plan przewiduje … zwolnienie Pana X” zostaje zakryte.
 */
function lawProvides(w: string, o: number, m: string): boolean {
  const before = sentenceBefore(w, o).slice(-60);
  if (!RE_LAW_PROVIDES.test(before)) return false;
  const verb = before.search(
    new RegExp(
      `${NLB}(?:przewid|regul|określa|dopuszcza|wprowadz|zna)[${LO}]*${SP8}(?:(?:też|także|również|instytucję)${SP8}){0,2}$`,
    ),
  );
  if (verb < 0 || !RE_LAW_SUBJECT.test(before.slice(0, verb))) return false;
  const sentence = `${before}${m}${restOfSentence(w, o + m.length)}`;
  if (RE_LAW_PERSON.test(sentence)) return false;
  for (const p of sentence.matchAll(RE_LAW_PAIR))
    if (isFirstNameLike(p[1]) || isFirstNameGenitive(p[1])) return false;
  return true;
}
const PAROLE_FULL = `${cap('warunkow')}(?:e|ego|emu|ym)${WS}przedterminow(?:e|ego|emu|ym)${WS}zwolnieni(?:e|a|u|em)`;
/** Odbywanie kary jako cel pobytu („w celu odbycia kary”, „w ramach odbywania kary”, „wykonania kary zastępczej”). */
const SERVE_NOUN = `(?:odbywani|odbyci|wykonani)(?:a|e|u)${WS}(?:(?:całej|reszty|połowy|zastępczej)${WS})?kar${L}`;
const SERVE_VERB = alt(
  'odbywa',
  'odbywał',
  'odbywała',
  'odbywam',
  'odbywałem',
  'odbywałam',
  'odsiaduje',
  'odsiadywał',
  'odsiadywała',
  'odsiedział',
  'odsiedziała',
  'odbył',
  'odbyła',
);
const RE_DETENTION_SIGNAL = new RegExp(
  `${NLB}(?:(?:${SERVE_VERB})${WS}(?:(?:już|obecnie|teraz|tam)${WS})?(?:kar|wyrok)${L}|(?:tam|w${WS}(?:nim|niej))${WS}osadzon${L}|zatrzyman(?:y|a|ie|ia|iu|iem)|zarzut${L}|oskarżon(?:y|a)|akt${L}${WS}oskarżenia|podejrzan(?:y|a)|wyrok${L}|skazan(?:y|a)|tymczasow${L}|poręczeni${L}|kaucj${L}|(?:czeka|oczekuje)${L}${WS}na${WS}(?:proces|rozpraw|wyrok|ekstradycj)${L}|konfrontacj${L}|przesłuchani${L}|(?:od|przez)${WS}(?:(?:${COUNT})${WS})?(?:dni|dób|doby|tydzień|tygodni${L}|miesiąc${L}|miesięcy|rok${L}|lat${L})|zwolnion${L}|${PAROLE}|po${WS}(?:wyjściu|zwolnieniu|odbyciu)|na${WS}wolność)${NLA}`,
  'i',
);
/**
 * Silny znak osadzenia podmiotu: odbywanie kary, zatrzymanie, zarzut, wyrok, areszt tymczasowy,
 * poręczenie, oczekiwanie na proces, przedterminowe zwolnienie. Bez okresu pobytu, czynności procesowej
 * („na przesłuchaniu” bywa celem wizyty świadka) i zwolnienia z pracy: te przeważają tylko znacznik
 * wizyty urzędu (prisonVisit), a nie podany cel pobytu („na stażu przez 3 miesiące”).
 */
const RE_STRONG_DETENTION = new RegExp(
  `${NLB}(?:(?:${SERVE_VERB})${WS}(?:(?:już|obecnie|teraz|tam)${WS})?(?:kar|wyrok)${L}|(?:tam|w${WS}(?:nim|niej))${WS}osadzon${L}|zatrzyman(?:y|a|ie|ia|iu|iem)|zarzut${L}|oskarżon(?:y|a)|akt${L}${WS}oskarżenia|podejrzan(?:y|a)|wyrok${L}|skazan(?:y|a)|tymczasow(?:y|ym|ego|e)|poręczeni${L}|kaucj${L}|(?:czeka|oczekuje)${L}${WS}na${WS}(?:proces|rozpraw|wyrok|ekstradycj)${L}|${PAROLE}|${SERVE_NOUN})${NLA}`,
  'i',
);
/**
 * Cel pobytu po miejscu („na rozmowie”, „z wizytą”, „w ramach”, „u klienta”) to wizyta, chyba że reszta
 * zdania ma silny znak osadzenia podmiotu („z wizytą, gdzie przedstawiono mu zarzuty”). Znak w zdaniu
 * względnym („…, któremu przedstawiono zarzuty”) i przy wizycie u osadzonego dotyczy innej osoby.
 */
function visitAfter(w: string, o: number, m: string): boolean {
  const end = o + m.length;
  const rest = restOfSentence(w, end);
  if (RE_ROLE_AS_AFTER.test(rest)) return true;
  const v = RE_VISIT_AFTER.exec(w.slice(end, end + 80));
  if (!v) return false;
  if (RE_VISIT_PERSON.test(rest)) return true;
  // sam cel („na przesłuchaniu”) nie jest znakiem osadzenia; zdanie względne mówi o kimś innym
  const at = v[0].length - v[1].length;
  // „w pracy” za przecinkiem to ocena osadzonego („…, w pracy jest wzorowy”), a nie cel pobytu
  if (/^(?:w|do)[ \t\n]+pracy/.test(v[1]) && v[0].slice(0, at).includes(',')) return false;
  const own = `${rest.slice(0, at)} ${rest.slice(v[0].length)}`.split(/(?<![\p{L}])któr/u)[0];
  if (currentMask && own.includes(currentMask)) return false;
  return !RE_STRONG_DETENTION.test(`${clauseHead(w, o)}${m}${own}`);
}
/** Osadzony nazwany w grupie za miejscem („…, w tym osadzony Jan Kowal”, „m.in. Pan Nowak”). */
const RE_INCLUDES_INMATE = new RegExp(
  `${NLB}(?:w${WS}tym|m\\.${SP0}in\\.|między${WS}innymi|wśród${WS}nich)${WS}(?:osadzon${L}|skazan${L}|więź${L}|(?:Pan|Pani)${NLA}|${PERSON_MASK_SRC}|[${UP}][${LO}]+${SP8}[${UP}][${LO}]+)`,
);
/** Reszta zdania za miejscem (skrót „m.in.” nie kończy zdania). */
function restOfSentence(w: string, end: number): string {
  const s = w.slice(end, end + 160);
  const cut = /[;!?\n]|(?<!(?:^|[^\p{L}])(?:m|in|r|ok|ul|nr|tj|np))\.(?=\s|$)/u.exec(s);
  return cut ? s.slice(0, cut.index) : s;
}
/**
 * Pobyt w zakładzie, który nie jest osadzeniem, tylko przy pozytywnym sygnale: rzecz albo zbiorowość
 * w podmiocie, urząd w Służbie Więziennej, urząd ze znacznikiem wizyty bez znaku osadzenia. Sam urząd
 * w podmiocie („Radny był w areszcie”) zostaje pobytem osadzonego.
 */
function prisonVisit(w: string, o: number, m: string): boolean {
  const head = clauseHead(w, o);
  if (RE_PRISON_THING_HEAD.test(head)) return true;
  if (RE_DETAIN_VERB.test(`${head}${m}`)) return false;
  const rest = restOfSentence(w, o + m.length);
  if (RE_GROUP_HEAD.test(head)) return !RE_INCLUDES_INMATE.test(rest);
  if (!RE_OFFICIAL_HEAD.test(head) || RE_PRESENT_STAY.test(head)) return false;
  if (RE_PRISON_SERVICE.test(head)) return true;
  // inna dana szczególna już zakryta w tym zdaniu („…, a obecnie [odbywa karę]”) to też znak osadzenia
  if (currentMask && `${head}${rest}`.includes(currentMask)) return false;
  return RE_VISIT_MARK.test(`${head} ${rest}`) && !RE_DETENTION_SIGNAL.test(`${head}${m}${rest}`);
}
/** Maska danych szczególnych bieżącego przebiegu (własna maska użytkownika też). */
let currentMask = '';

/** Zdanie z rozstrzygnięciem wobec osoby: środek karny nałożony, a nie możliwy. */
const RE_IMPOSED = new RegExp(
  `${NLB}(?:orzek(?:a|ł|ła|li)|orzeczono|zastosowa(?:no|ł|ła)|nałoż(?:ono|ył|yła)|wymierz(?:a|ył|yła|ono)|obowiązuje${SP8}(?:go|ją)|ma${SP8}(?:sądowy${SP8})?zakaz|dostał${L}|otrzymał${L})${NLA}`,
  'i',
);
/** Wskazany nieletni przy środku wychowawczym („wobec Kacpra Lisa”, „wobec małoletniego Jana”, „wobec niego”). */
const RE_JUVENILE_PERSON = new RegExp(
  `${NLB}wobec${WS}(?:(?:nieletni|małoletni)[${LO}]{0,4}${WS})?(?:[${UP}][${LO}]+|niego|niej|${PERSON_MASK_SRC})`,
);

/** Postanowienie albo wyrok w konkretnej sprawie w zdaniu lub wierszu: sygnatura, sąd rejonowy albo okręgowy. */
function caseRuling(sentence: string, w: string, o: number, m: string): boolean {
  if (RE_RULING.test(sentence) || RE_CRIM_SIG.test(sentence)) return true;
  const line = lineAt(w, o, m.length);
  return RE_RULING.test(line) || RE_CRIM_SIG.test(line);
}
/** Pole uwag w druku na początku wiersza („Uwagi: przywieziony z aresztu…”). */
const RE_REMARKS_FIELD = /^[ \t]*(?:Uwagi|UWAGI|Adnotacje|Informacje dodatkowe)[^\n:]{0,30}:/;
/** Osoba w celowniku przed nakazem („a mężowi, postanowieniem Sądu…, nakazano”). */
const RE_DATIVE_PERSON = new RegExp(
  `${NLB}(?:${alt('mężowi', 'żonie', 'ojcu', 'matce', 'synowi', 'córce', 'bratu', 'siostrze', 'partnerowi', 'partnerce', 'konkubentowi', 'konkubinie', 'sprawcy', 'skazanemu', 'skazanej', 'oskarżonemu', 'oskarżonej', 'uczestnikowi', 'uczestniczce', 'pozwanemu', 'pozwanej', 'panu')}|Pani)${NLA}`,
);
/*
 * Katalog środków karnych i obowiązków probacyjnych (art. 39 i 72 kk) z adresatem zakazu, okresem
 * i odległością („zakaz zbliżania się do pokrzywdzonego na 50 m”, „zakaz prowadzenia pojazdów 3 lata”).
 */
const PENAL_TARGET = `(?:${WS}(?:z|ze|do|wobec)${WS}(?:pokrzywdzon${L}|niej|niego|nich|małoletni${L}|dzieckiem|dziećmi|dzieci|żoną|mężem|matką|ojcem|był(?:ą|ym)${WS}(?:żoną|mężem|partnerką|partnerem)|${PERSON_MASK_SRC}))?`;
const PENAL_SPAN = `(?:${WS}na${WS}(?:odległość${WS})?\\d{1,4}${WS}(?:m|metrów)${NLA}|${WS}(?:na${WS})?(?:okres${WS})?(?:\\d{1,2}|[${LO}]{3,12})${WS}(?:lat|lata|rok|roku|miesięcy|miesiące|mies\\.)(?![${LETTER}]))?`;
const PENAL_MEASURE =
  `(?:${cap('zakaz')}(?:u|em)?${WS}(?:prowadzenia${WS}(?:wszelkich${WS})?pojazdów(?:${WS}mechanicznych)?|wstępu${WS}na${WS}imprez(?:y|ę)${WS}masow(?:e|ą)|wstępu${WS}do${WS}ośrodków${WS}gier|kontaktowania${WS}się|kontaktu|zbliżania${WS}się|przebywania${WS}w${WS}określonych${WS}(?:środowiskach|miejscach)|opuszczania${WS}(?:określonego${WS})?miejsca${WS}pobytu|zajmowania${WS}(?:określonego${WS})?stanowiska|wykonywania${WS}(?:określonego${WS})?zawodu)${PENAL_TARGET}${PENAL_SPAN}` +
  `|${cap('nakaz')}(?:u|em)?${WS}opuszczenia${WS}(?:wspólnie${WS}zajmowanego${WS})?(?:lokalu|mieszkania)(?:${WS}(?:mieszkalnego|zajmowanego(?:${WS}wspólnie)?${WS}z${WS}pokrzywdzon${L}))?|${cap('pozbawieni')}(?:e|a)${WS}praw${WS}publicznych)`;
/**
 * Zakaz z regulaminu pracodawcy, a nie środek karny: mienie albo teren pracodawcy zaraz po frazie
 * („pojazdów służbowych”, „firmowych”) albo warunek z przepisów pracy („bez szkolenia BHP”, „bez
 * uprawnień”, „na mocy zarządzenia dyrektora”).
 */
const RE_WORK_RULE_AFTER =
  /^(?:[ \t]{1,4}(?:służbow|firmow|zakładow|pracownicz)\p{L}*|[^.;\n]{0,40}?(?<![\p{L}])(?:bez[ \t]+(?:szkoleni|uprawnień|zgody|badań|aktualn|przeszkoleni)|na[ \t]+mocy[ \t]+(?:zarządzeni|regulamin|polecen)|zgodnie[ \t]+z[ \t]+regulamin))/u;
/** Etykieta obowiązków albo środków w notatce o skazanym („obowiązki z art. 72 kk: …”, „środki karne: …”). */
const RE_PENAL_LABEL =
  /^[ \t]*(?:[-•*][ \t]*)?(?:[Oo]bowiązki|[Śś]rodki[ \t]+karne|[Śś]rodek[ \t]+karny|[Śś]rodki[ \t]+probacyjne)(?:[ \t]+z[ \t]+art\.[ \t]*\d+[a-z]?(?:[ \t]*§[ \t]*\d+)?[ \t]+k\.?k\.?)?[ \t]*:/;
const RE_ANY_PERSON = new RegExp(`\\[(?:PESEL|DATA-URODZENIA)\\]|${PERSON_MASK_SRC}`);
/** Komórka wiersza CSV albo tabeli z samym imieniem lub nazwiskiem („Kd 12/26; Nowak; Jan; …”). */
const RE_NAME_CELL = new RegExp(
  `(?:^|[;|])[ \\t]*[${UP}][${LO}]{2,}(?:-[${UP}][${LO}]+)?(?:[ \\t]{1,3}[${UP}][${LO}]{2,})?[ \\t]*(?=[;|])`,
);
/** Pismo z osobą (zakryty PESEL, data urodzenia, osoba) sprawdzane raz na tekst. */
let docPersonText = '';
let docPersonValue = false;
function docPerson(w: string): boolean {
  if (w !== docPersonText) {
    docPersonText = w;
    docPersonValue = RE_ANY_PERSON.test(w);
  }
  return docPersonValue;
}
/** Liczebnik przy sprawach, osobach albo wyrokach („W 214 sprawach orzeczono zakaz…”): statystyka sądu. */
const RE_PENAL_COUNT = /\d[\d \t]*(?:spraw|przypadk|osób|osobom|skazan|wyrok|dozor|orzecze|razy)/i;
/** Osoba wskazana za frazą w zdaniu ze statystyką („…, w tym Pan Nowak”): liczebnik nie odsłania faktu o niej. */
const memberAfter = (w: string, o: number): boolean => namedMember(restOfSentence(w, o));
const penalCount = (w: string, o: number, m: string): boolean =>
  !memberAfter(w, o) &&
  (RE_PENAL_COUNT.test(sentenceBefore(w, o).slice(-80)) ||
    RE_PENAL_COUNT.test(w.slice(o + m.length, o + m.length + 40).split(/[.;\n]/)[0]));
/** Środek tuż po czasowniku posiadania osoby („ma zakaz zbliżania się”, „ma orzeczony zakaz kontaktowania się”). */
const RE_HAS_MEASURE = new RegExp(
  `${NLB}(?:ma|miał|miała)(?:${SP8}(?:orzeczon(?:y|ą)|sądowy|sądową|prawomocny|nałożony|aktualny|obecnie|nadal|też|także))?${SP8}$`,
);
function penalImposed(w: string, o: number, m: string): boolean {
  const back = lookBack(w, o, 300);
  if (
    RE_IMPOSED.test(
      back
        .slice(-160)
        .split(/[.!?]\s|\n/)
        .pop() ?? '',
    ) ||
    RE_HAS_MEASURE.test(back.slice(-40))
  )
    return true;
  const line = lineAt(w, o, m.length);
  if (RE_CRIM_SIG.test(line) && (RE_ANY_PERSON.test(line) || RE_NAME_CELL.test(line))) return true;
  if (RE_PENAL_LABEL.test(back.slice(back.lastIndexOf('\n') + 1)) && docPerson(w)) return true;
  return RE_RULING.test(line);
}

/** Mandat przyjęty albo nałożony na osobę („mandat karny … przyjął”, „otrzymał mandat”, „ukarano go”). */
const RE_FINE_TAKEN = new RegExp(
  `${NLB}(?:przyjął|przyjęła|otrzymał|otrzymała|dostał|dostała|zapłacił|zapłaciła|ukarany|ukarana|ukarano${SP8}(?:go|ją))${NLA}`,
);

/* ── Procedura „Niebieskie Karty” ── */

const NK_NAME = `(?:[„"«]${SP0})?(?:${cap('niebiesk')}${L}${WS}${cap('kart')}${L}|NK)${NLA}(?:${SP0}[”"»])?`;
/** Okolicznik czasu z datą („od maja br.”, „od 02.2025”, „od 2024 r.”, „od jesieni ub. roku”, „w marcu”). */
const SINCE = `(?:od|w|we)${WS}(?:[${LO}]{3,12}(?:${WS}(?:br\\.|ub\\.${WS}r(?:\\.|oku)|ubiegłego${WS}roku|zeszłego${WS}roku|tego${WS}roku|\\d{4}${WS}r(?:\\.|oku)))?|\\d{1,2}\\.\\d{4}(?:${WS}r\\.)?|\\d{4}${WS}r(?:\\.|oku)|\\d{1,2}(?:\\.\\d{1,2}\\.\\d{2,4}|${WS}[${LO}]{3,12}${WS}\\d{4})(?:${WS}r\\.)?)`;
const NK_GAP = `(?:${WS}(?:jest|została|zostało|został|była|było|ponownie|już|także|też|wobec${WS}(?:niego|niej|nich|rodziny)|${SINCE})){0,3}`;
/** Nazwa procedury albo karty w mianowniku przed czasownikiem („Niebieska Karta – A”, „Procedura NK”). */
const NK_NOM = `(?:${cap('procedur')}a${WS})?${NK_NAME}(?:${SP0}[–-]${SP0}[A-D]${NLA}(?:${SP0}[”"»])?)?`;
/** Nazwa karty w formularzu, w mianowniku albo dopełniaczu, z literą części („Niebieska Karta – A”). */
const NK_FORM = `(?:[„"«]${SP0})?(?:${cap('niebiesk')}(?:a|iej)${WS}${cap('kart')}(?:a|y)|NK)${NLA}(?:${SP0}[–-]${SP0}[A-D]${NLA})?(?:${SP0}[”"»])?`;
/** „ma założoną Niebieską Kartę”: posiadanie karty przez osobę. */
const RE_NK_HAVE = new RegExp(`${NLB}(?:ma|miał|miała|mają|mieli|miały)${SP8}$`);
/** Krewny w dopełniaczu po „u” („u żony procedura NK”). */
const NK_KIN_GEN =
  'żony|męża|matki|ojca|syna|córki|brata|siostry|partnerki|partnera|konkubiny|konkubenta|babci|dziadka|wnuczki|wnuka';
/** Warunek albo definicja za frazą („…, gdy…”, „w rozumieniu ustawy”). */
const RE_COND_AFTER = new RegExp(
  `^[^.;\\n]{0,40}?${NLB}(?:gdy|jeżeli|jeśli|o${SP8}ile|w${SP8}rozumieniu)${NLA}`,
);
const RE_COND_ONLY_AFTER = new RegExp(
  `^[^.;\\n]{0,40}?${NLB}(?:gdy|jeżeli|jeśli|o${SP8}ile)${NLA}`,
);
/**
 * Warunek za frazą odrzuca zawsze, definicja („w rozumieniu ustawy”) tylko bez osoby w podmiocie:
 * „Pan X jest osobą stosującą przemoc w rozumieniu procedury” to fakt o Panu X.
 */
function condAfter(w: string, o: number, m: string): boolean {
  const a = w.slice(o + m.length, o + m.length + 60);
  if (!RE_COND_AFTER.test(a)) return false;
  return RE_COND_ONLY_AFTER.test(a) || !RE_CLAUSE_PERSON.test(sentenceBefore(w, o));
}
/** Imiesłów dokonany zdarzenia wobec rodziny; „wprowadzona”, „uregulowana” to historia przepisu. */
const NK_DONE = `(?:wszczęt|założon|sporządzon|uruchomion|zakończon|zamknięt)(?:a|y|e|o)`;
/** Przeczenie przed czasownikiem zdarzenia w tym samym zdaniu („… nie została założona”). */
const RE_NEG_DONE_AFTER = new RegExp(
  `^[^.;!?\\n]{0,180}?${NLB}nie${WS}(?:została|zostało|został|była|było)${WS}${NK_DONE}${NLA}`,
);
/** Wzmianka statystyczna („wszczęto 120 procedur”, „34 procedury”): liczebnik przy procedurach. */
const RE_NK_COUNT = /\d[\d \t]*(?:procedur|rodzin|osób|spraw|kart|przypadk|gospodarstw)/i;
/** Liczebnik zaraz po frazie („wszczęto procedurę Niebieskiej Karty w 45 przypadkach”, „w 120 rodzinach”). */
const RE_NK_COUNT_AFTER =
  /^[^.;!?\n]{0,25}?\d[\d \t]*(?:procedur|rodzin|osób|spraw|kart|przypadk|gospodarstw|mieszkańc|podopieczn|pensjonariusz)/i;
/** Liczebnik dalej w zdaniu, także za datą ze skrótem „r.” („w 2024 r. w 45 przypadkach”, „w 2025 r. 58 razy”). */
const RE_NK_COUNT_REST =
  /\d[\d \t]*%?[ \t]*(?:procedur|rodzin|osób|spraw|kart|przypadk|gospodarstw|mieszkańc|podopieczn|pensjonariusz|razy|krotnie)/i;
/**
 * Liczebnik słowny albo liczba mnoga zbiorowości dalej w zdaniu („dla rodzin z trzech sołectw”, „dla
 * kilkunastu rodzin”, „w wielu rodzinach”): też statystyka. „W rodzinie” w liczbie pojedynczej to jedna rodzina.
 */
const RE_NK_GROUP_REST =
  /(?<![\p{L}])(?:(?:kilka|kilku|kilkunastu|kilkudziesięciu|kilkuset|wielu|licznych|niektórych|wszystkich|obu|dwóch|dwu|trzech|czterech|pięciu|sześciu|siedmiu|ośmiu|dziewięciu|dziesięciu)[ \t]+(?:\p{L}+[ \t]+)?(?:rodzin|rodzinach|rodzinom|sołectw|sołectwach|gmin|gminach|osób|przypadkach|przypadków|gospodarstw|gospodarstwach|sprawach|spraw|mieszkańców|podopiecznych|pensjonariuszy)|(?:dla|w|we|wobec|u)[ \t]+rodzin(?:ach)?)(?![\p{L}])/iu;
/** Zdanie główne z mówcą przed „że” („Pan Kot poinformował, że…”): osoba w nim nie jest osobą z procedury. */
const RE_REPORT_SPLIT = /(?<![\p{L}])(?:że|iż)(?![\p{L}])/u;
/** Licznik przed frazą („Liczba przypadków, w których…”, „ile razy”, „w ilu rodzinach”): wiersz sprawozdania. */
const RE_NK_COUNT_HEAD = new RegExp(
  `${NLB}(?:liczb(?:a|y|ę|ie|ą)|ilość|ilości|odset(?:ek|ka|ku)|ile${WS}razy|w${WS}ilu)${NLA}`,
  'i',
);
/** Osoba albo rodzina w zdaniu („wobec Pana Nowaka”, „wobec niej”, „w sprawie Jana Kowala”): liczebnik nie czyni go statystyką. */
const RE_NK_PERSON = new RegExp(
  `${NLB}(?:[Pp]an(?:a|u|em|i|ią)?${WS}[${UP}]|${cap('wobec')}${WS}(?:niego|niej|nich|jego|jej|rodziny|[${UP}])|${cap('w')}${WS}sprawie${WS}(?!Niebiesk|NK${NLA})(?:[Pp]an|[${UP}][${LO}]+${WS}[${UP}]))`,
);
/** Grupa tuż przed okolicznikiem („osobom w okresie odbywania kary”, „o osadzonych w okresie…”). */
const RE_GROUP_BEFORE = new RegExp(
  `${NLB}(?:osobom|osób|osoby|osadzonych|osadzonym|skazanych|skazanym|więźniów|więźniom|aresztowanych|tymczasowo${SP8}aresztowanych)${SP8}$`,
  'i',
);
/** Możliwość albo dopuszczalność w członie przed frazą („…jest możliwe po odbyciu połowy kary”): przepis. */
const RE_POSSIBLE_BEFORE = new RegExp(
  `${NLB}(?:możliw[${LO}]{1,3}|dopuszczaln[${LO}]{1,3}|można|wolno)${NLA}`,
  'i',
);
/** Osoba albo krewny w członie („syn”, „jej mąż”, „Pan Nowak”, „on”): konkretny podmiot zdania podrzędnego. */
const RE_CLAUSE_PERSON = new RegExp(
  `${NLB}(?:[Pp]an(?:a|u|em|i|ią)?${WS}[${UP}]|[${UP}][${LO}]+${SP8}[${UP}][${LO}]+|(?:syn|córka|mąż|żona|ojciec|matka|brat|siostra|konkubent|partner|on|ona|jej|jego|mu|go|ją)${NLA})`,
);
/**
 * Zdanie podrzędne po „że” bez własnej osoby („Pani X wyjaśniła, że w okresie odbywania kary świadczenie
 * jest zawieszane”): osoba ze zdania głównego jest mówcą, a zdanie podrzędne opisuje zasadę.
 */
function reportedRule(w: string, o: number, m: string): boolean {
  const before = sentenceBefore(w, o);
  if (!RE_REPORT_SPLIT.test(before)) return false;
  const own = before.split(RE_REPORT_SPLIT).pop() ?? '';
  return !RE_CLAUSE_PERSON.test(`${own} ${restOfSentence(w, o + m.length)}`);
}
/**
 * Liczebnik słowny z grupą zaraz po frazie („ma założoną procedurę NK w trzech rodzinach uczniów”): liczba
 * spraw prowadzonych przez pracownika, a nie karta wobec podmiotu zdania.
 */
const RE_NK_GROUP_AFTER = new RegExp(`^[^.;!?\\n]{0,12}?${RE_NK_GROUP_REST.source}`, 'iu');
/** Krotność zamiast liczby („została założona dwukrotnie”, „tylko raz”, „trzy razy”): sprawozdanie bez osoby. */
const RE_NK_TIMES =
  /(?<![\p{L}])(?:(?:dwu|trzy|cztero|pięcio|kilku|kilka|wielo|jedno)krotnie|(?:dwa|trzy|cztery|pięć|kilka|kilkanaście|wiele)[ \t]+razy|(?:tylko|jedynie|jeden)[ \t]+raz)(?![\p{L}])/iu;
const nkCount = (w: string, o: number, m: string): boolean => {
  if (memberAfter(w, o)) return false;
  if (
    RE_NK_COUNT.test(m) ||
    RE_NK_COUNT.test(lookBack(w, o, 40)) ||
    RE_NK_COUNT_AFTER.test(w.slice(o + m.length, o + m.length + 60))
  )
    return true;
  if (RE_NK_GROUP_AFTER.test(w.slice(o + m.length, o + m.length + 80))) return true;
  const before = sentenceBefore(w, o);
  const rest = restOfSentence(w, o + m.length);
  const own = before.split(RE_REPORT_SPLIT).pop() ?? before;
  return (
    (RE_NK_COUNT_REST.test(rest) ||
      RE_NK_GROUP_REST.test(rest) ||
      RE_NK_TIMES.test(rest) ||
      RE_NK_COUNT_HEAD.test(before)) &&
    !RE_NK_PERSON.test(`${own} ${rest}`)
  );
};

/* ── Ubezwłasnowolnienie i władza rodzicielska ── */

/** Osoba w dopełniaczu zaraz po rzeczowniku („mojego ojca”, „Krystiana Gąsiora”, „uczestnika”, „wobec małoletniej”). */
const GEN_PERSON = `${WS}(?:(?:mojego|mojej|mego|mej|naszego|naszej|jego|jej)${WS}[${LO}]{3,}|(?:Pana|Pani)${WS}[${UP}]|(?!(?:Sąd|Sądu|Sądem|Sądzie|Prokurator|Ośrod|Miejsk|Gminn|Powiatow|Rejonow|Okręgow|Rodzinn|Wydzia)[${LO}]*${NLA})[${UP}][${LO}]+${WS}[${UP}][${LO}]+|(?:uczestni(?:ka|czki)|wnioskodaw(?:cy|czyni)|ojca|matki|syna|córki|brata|siostry|męża|żony|babci|dziadka|rodziców|pozwan(?:ego|ej)|małoletni(?:ego|ej))${NLA}|wobec${WS}(?:małoletni|dzieck|syn|córk|[${UP}]))`;
const PARENTAL = `władz(?:ę|y)${WS}rodzicielsk(?:ą|iej)`;
const PARENT_VERB = alt(
  'ograniczono',
  'pozbawiono',
  'zawieszono',
  'ograniczył',
  'ograniczyła',
  'pozbawił',
  'pozbawiła',
  'zawiesił',
  'zawiesiła',
);
/** Osoba z tytułem w celowniku albo bierniku („Pani Katarzynie Bąk”, „Panu Markowi Wronie”, „Panią Edytę Kruk”). */
const PARENT_PERSON = `(?:Pan(?:u|a)|Pani|Panią)${WS}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?(?:${WS}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?){0,2}`;
const PARENT_PERSON_LB = `(?:Pan(?:u|a)|Pani|Panią)${SP8}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?(?:${SP8}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?){0,2}`;
/** Liczebnik przy rodzicach albo sprawach („ograniczono władzę rodzicielską w 45 rodzinach”): statystyka. */
const RE_PARENT_COUNT = /\d[\d \t]*(?:rodzic|osób|osobom|przypadk|rodzin|matk|ojc|spraw)/i;
/** Liczebnik obok frazy albo licznik przed nią bez osoby w zdaniu („Liczba rodzin, w których sąd ograniczył…: 12”). */
const parentalCount = (w: string, o: number, m: string): boolean =>
  !memberAfter(w, o) &&
  (RE_PARENT_COUNT.test(lookBack(w, o, 60)) ||
    RE_PARENT_COUNT.test(w.slice(o + m.length, o + m.length + 40)) ||
    (RE_NK_COUNT_HEAD.test(sentenceBefore(w, o)) &&
      !RE_NK_PERSON.test(`${sentenceBefore(w, o)} ${restOfSentence(w, o + m.length)}`)));
/** Orzeczenie normy po frazie („… ojca następuje, gdy”, „polega na”, „może nastąpić”): zasada, nie sprawa. */
const RE_RULE_VERB_AFTER = new RegExp(
  `^[^.;\\n]{0,50}?${NLB}(?:następuje|następują|polega|polegają|oznacza|wymaga|stanowi|może${WS}(?:nastąpić|być|zostać)|mogą|jest${WS}(?:możliwe|dopuszczalne|środkiem))${NLA}`,
);
/**
 * Postanowienie w konkretnej sprawie: sygnatura albo postanowienie sądu rejonowego lub okręgowego.
 * Samo „z dnia”, „orzeczenie” i „wyrok” trafiały w każdy cytat ustawy („ustawą z dnia…”),
 * w „orzeczenie o niepełnosprawności” i w tezę Sądu Najwyższego.
 */
const RE_RULING =
  /sygn|\[ZNAK-SPRAWY\]|\bR?Ns\b|(?:postan(?:\.|owieni[a-ząćęłńóśźż]*)|wyrok[a-ząćęłńóśźż]*)[ \t]+(?:Sądu[ \t]+(?:Rejonow|Okręgow)|S[RO](?![A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ]))/i;
/**
 * „osoba ubezwłasnowolniona”, „dla osoby ubezwłasnowolnionej” to każda taka osoba (przepis, teza,
 * pouczenie); „jest osobą częściowo ubezwłasnowolnioną” mówi o podmiocie zdania.
 */
const RE_GENERIC_OSOBA = new RegExp(
  `${NLB}(?:((?:jest|jestem|był|była|został|została|pozostaje)${SPN}))?(?:(?:dla|wobec|od)${SP8})?osob(?:a|y|ie|ę|ą|om|ami|ach)?${SP8}$`,
  'i',
);
const genericOsoba = (w: string, o: number): boolean => {
  const m = RE_GENERIC_OSOBA.exec(lookBack(w, o, 40));
  return !!m && m[1] === undefined;
};

/*
 * Opieka prawna nad dorosłym ujawnia ubezwłasnowolnienie całkowite pośrednio („Ania jest jego opiekunem
 * prawnym”, „na opiekuna prawnego ustanowiono wnuka”). „Opiekun prawny dziecka” w drukach i pismach
 * szkolnych to zwykle rodzic, a opieka nad małoletnim nie mówi o ubezwłasnowolnieniu: zostaje jawna.
 */
/** Podopieczny zaraz po frazie: dziecko, krewny, który bywa dzieckiem („syna”, „wnuczki”), albo osoba ogólna („dla osoby”): jawne. */
const RE_MINOR_WARD = new RegExp(
  `^${WS}(?:(?:dla|nad|wobec)${WS})?(?:(?:jego|jej|ich|mojego|mojej|swojego|swojej|naszego|naszej|Pana|Pani)${WS})?(?:małoletni|nieletni|dzieck|dzieci|dziećmi|syn|córk|wnuk|wnucz|uczni|uczennic|wychowan|chłop|dziewczyn|niemowl|osob(?:y|ą|ie)${NLA}|osób)`,
  'i',
);
/** Dorosły podopieczny zaraz po frazie („brata”, „nad matką”, „Pana Józefa”). */
const RE_ADULT_WARD = new RegExp(
  `^${WS}(?:(?:dla|nad|wobec)${WS})?(?:(?:jego|jej|mojego|mojej|swojego|swojej|naszego|naszej)${WS})?(?:brat(?:a|em)|siostr(?:y|ą)|ojc(?:a|em)|matk(?:i|ą)|męż(?:a|em)|żon(?:y|ą)|babci(?:ą)?|dziad(?:ka|kiem)|teści(?:a|ową|owej)|wuj(?:a|ka|kiem)|cio(?:ci|cią)|[Pp]an(?:a|em)|[Pp]ani(?:ą)?|pełnoletni${L}|dorosł${L})${NLA}`,
);
/** Dziecko w zdaniu przed frazą (wyraz jednoznaczny, nie „syn” czy „córka”, które bywają opiekunem). */
const RE_MINOR_NEAR = new RegExp(
  `${NLB}(?:małoletni${L}|nieletni${L}|dzieck(?:o|a|u|iem)|dzieci|niemowl${L}|uczni${L}|uczeń|uczennic${L})${NLA}`,
  'i',
);
/** Zdanie przed frazą (do 200 znaków wstecz, od ostatniego końca zdania). */
const sentenceBefore = (w: string, o: number): string =>
  lookBack(w, o, 200)
    .split(/[.!?](?=[ \t]+[A-ZĄĆĘŁŃÓŚŹŻ])|\n/)
    .pop() ?? '';
/**
 * Opieka orzeczona albo sprawowana nad dorosłym: odrzucona przy dziecku w zdaniu albo jako podopiecznym.
 * Łącznik („jest jego opiekunem prawnym”) wymaga też pozytywnego znaku dorosłości: dorosłego krewnego
 * albo „Pana” jako podopiecznego, albo zakrytego już ubezwłasnowolnienia w tym zdaniu.
 */
/** Wiek dziecka przy osobie („(12 lat)”, „(lat 6)”, „(6 l.)”): podopieczny jest dzieckiem. */
const RE_CHILD_AGE = new RegExp(
  `\\(${SP0}(?:lat${SP8})?(?:1[0-7]|[1-9])(?:${SP8}(?:lat|lata|l\\.))?${SP0}\\)`,
);
const minorNear = (w: string, o: number, m: string): boolean => {
  const rest = restOfSentence(w, o + m.length);
  return (
    RE_MINOR_NEAR.test(sentenceBefore(w, o)) || RE_MINOR_NEAR.test(rest) || RE_CHILD_AGE.test(rest)
  );
};
/**
 * Znak dziecka w zdaniu (uczennica, wiek, „małoletni”) wygrywa z krewnym albo tytułem zaraz po frazie:
 * „opiekunem prawnym swojej siostry Julii, uczennicy liceum” i „Pani Zosi Mróz (lat 6)” to opieka nad dzieckiem.
 */
function guardianNotAdult(w: string, o: number, m: string, needSignal: boolean): boolean {
  const after = w.slice(o + m.length, o + m.length + 60);
  if (RE_MINOR_WARD.test(after) || minorNear(w, o, m)) return true;
  if (RE_ADULT_WARD.test(after)) return false;
  const before = sentenceBefore(w, o);
  return (
    needSignal && !(currentMask && before.includes(currentMask)) && !/ubezwłasnowoln/i.test(before)
  );
}
const GUARD_INS = `opiekun(?:em|ką)${WS}prawn(?:ym|ą)`;
/*
 * Opieka prawna nazwana inaczej niż po łączniku opiekuna. Znakiem dorosłości podopiecznego jest „Pan”,
 * „Pani” albo dorosły krewny jako podopieczny, dorosły potomek albo małżonek jako opiekun („jest syn
 * Adam”, „w osobie córki”: dziecko nie może być opiekunem) albo tytuł osoby w podmiocie lub przed
 * „której”. Bez takiego znaku fraza zostaje jawna („Opiekunem prawnym Zosi jest babcia”).
 */
/** Opiekun po łączniku za frazą jest potomkiem albo małżonkiem podopiecznego („…jest jego córka Iwona”). */
const RE_KIN_GUARDIAN_AFTER = new RegExp(
  `^[^.,;:!?\\n]{0,80}?${NLB}(?:jest|był|była|został|została|pozostaje)${WS}(?:(?:jego|jej)${WS})?(?:syn|córka|wnuk|wnuczka|mąż|żona|zięć|synowa)${NLA}`,
);
/** Opiekun wskazany „w osobie” potomka albo małżonka („posiada opiekuna prawnego w osobie córki”). */
const RE_KIN_GUARDIAN_PERSON = new RegExp(
  `^${WS}w${WS}osobie${WS}(?:(?:jego|jej|swojego|swojej)${WS})?(?:syna|córki|wnuka|wnuczki|męża|żony|zięcia|synowej)${NLA}`,
);
/** Dorosły tytułem albo krewnym w podmiocie lub przed „której” („Pan Stefan Kozieł ma…”, „Pani Maria Kowal, której…”). */
const RE_ADULT_SUBJECT = new RegExp(
  `${NLB}[Pp]an(?:a|i|ią|u)?${WS}[${UP}]|${NLB}(?:${alt('matka', 'ojciec', 'brat', 'siostra', 'babcia', 'dziadek', 'teść', 'teściowa', 'wujek', 'ciocia')})${NLA}`,
);
const RE_REL_WHOSE = new RegExp(`${NLB}któr(?:ego|ej)${SP0}$`);
/** Opieka nad dorosłym bez łącznika przed frazą: odrzucona bez pozytywnego znaku dorosłości. */
function guardianNoAdultSign(w: string, o: number, m: string, subjectSign: boolean): boolean {
  const after = w.slice(o + m.length, o + m.length + 100);
  if (RE_MINOR_WARD.test(after) || minorNear(w, o, m)) return true;
  if (
    RE_ADULT_WARD.test(after) ||
    RE_KIN_GUARDIAN_AFTER.test(after) ||
    RE_KIN_GUARDIAN_PERSON.test(after)
  )
    return false;
  const before = sentenceBefore(w, o);
  if (currentMask && before.includes(currentMask)) return false;
  return !((subjectSign || RE_REL_WHOSE.test(before)) && RE_ADULT_SUBJECT.test(before));
}
/** Kurator z rodziny w bierniku albo mianowniku („ustanowiono jego siostrę”, „jest córka”). */
const CURATOR_KIN =
  'siostrę|siostra|brata|brat|matkę|matka|ojca|ojciec|syna|syn|córkę|córka|żonę|żona|męża|mąż|wnuka|wnuk|wnuczkę|wnuczka|ciotkę|ciotka|wuja|wujek|bratową|bratowa|szwagra|szwagier|szwagierkę|szwagierka';
/** Ubezwłasnowolnienie w zdaniu z frazą albo w zdaniu poprzednim: kuratela nad dorosłym, a nie dozór. */
const RE_INCAPACITY = /ubezwłasnowoln/i;
function incapacityNear(w: string, o: number, m: string): boolean {
  const back = lookBack(w, o, 300).split(/[.!?](?=[ \t]+[A-ZĄĆĘŁŃÓŚŹŻ])|\n[ \t]*\n/);
  return (
    RE_INCAPACITY.test(back.slice(-2).join(' ')) ||
    RE_INCAPACITY.test(restOfSentence(w, o + m.length))
  );
}
const GUARD_BE_ADV = `(?:ustanowion(?:y|a)|obecnie|nadal|wciąż|już|także|też|jego|jej|ich)`;

/*
 * Piecza zastępcza wobec konkretnego dziecka („umieszczono małoletnią w rodzinie zastępczej”, „przebywa
 * w pieczy zastępczej”): miejsce zakryte, czasownik zostaje, jak przy zakładzie karnym. Nazwa instytucji,
 * przepis i kryterium ustawowe („objęcie kandydata pieczą zastępczą”) zostają jawne.
 */
/**
 * Forma pieczy albo placówka dla nieletnich, w nazwie urzędowej także wielkimi literami („w Pieczy
 * Zastępczej”, „w Rodzinie Zastępczej Zawodowej”, „w Pogotowiu Rodzinnym”), z przymiotnikiem przed
 * placówką („w Regionalnej Placówce Opiekuńczo-Terapeutycznej”). Młodzieżowy ośrodek wychowawczy,
 * schronisko dla nieletnich i zakład poprawczy to środek wobec nieletniego.
 */
const FOSTER_PLACE = `(?:w|we|do)${WS}(?:(?:(?:[Rr]odzinnej|[Ii]nstytucjonalnej)${WS})?[Pp]ieczy${WS}[Zz]astępczej(?:${WS}(?:[Rr]odzinnej|[Ii]nstytucjonalnej))?|(?:(?:[Zz]awodowej|[Nn]iezawodowej|[Ss]pokrewnionej)${WS})?[Rr]odzin(?:ie|y)${WS}[Zz]astępczej(?:${WS}(?:[Zz]awodowej|[Nn]iezawodowej|[Ss]pokrewnionej|[Ss]pecjalistycznej|[Pp]omocowej))?|(?:[${UP}][${LO}]{3,}ej${WS})?(?:[Pp]lacówc[ei]|[Pp]lacówki)${WS}(?:[Oo]piekuńczo-[Ww]ychowawczej|[Oo]piekuńczo-[Tt]erapeutycznej|[Ii]nterwencyjnej|[Ss]ocjalizacyjnej|[Rr]odzinnej)|(?:[Rr]odzinn(?:ym|ego)${WS})?[Dd]om(?:u)?${WS}[Dd]ziecka(?:${WS}(?:nr|Nr)\\.?[ \\t]{0,4}\\d{1,3}(?![\\d/]))?|[Pp]ogotowi(?:u|a)${WS}(?:[Rr]odzinn|[Oo]piekuńcz)(?:ym|ego)|[Ii]nterwencyjn(?:ym|ego)${WS}[Oo]środ(?:ku|ka)${WS}[Pp]readopcyjn(?:ym|ego)|[Ww]io(?:sce|ski)${WS}[Dd]ziecięcej(?:${WS}SOS)?|MOW|[Mm]łodzieżow(?:ym|ego)${WS}[Oo]środ(?:ku|ka)${WS}[Ww]ychowawcz(?:ym|ego)|[Ss]chronisk(?:u|a)${WS}dla${WS}nieletnich|[Zz]akład(?:zie|u)${WS}[Pp]oprawcz(?:ym|ego))${NLA}`;
/** Czasownik dziecka w liczbie pojedynczej albo bezosobowy („umieszczono”); imiesłów tylko po łączniku („została umieszczona”). */
const FOSTER_VERB = `(?:${alt('przebywa', 'przebywał', 'przebywała', 'przebywało', 'umieszczono', 'umieścił', 'umieściła', 'umieścili', 'trafił', 'trafiła', 'trafiło', 'mieszka', 'mieszkał', 'mieszkała', 'mieszkało', 'wychowuje', 'wychowywał', 'wychowywała', 'pozostaje', 'pozostawał', 'pozostawała', 'przeniesiono', 'skierowano', 'przekazano')}|(?:${COPULA}|zostało|było)${SP8}(?:umieszczon|przeniesion|skierowan)(?:y|a|e))`;
/**
 * Liczba mnoga i bezokolicznik („przebywają”, „zostały umieszczone”, „postanowił umieścić”) bywają tematem
 * albo zasadą („Dzieci przebywają w pieczy do czasu…”), więc tylko z osobą w członie, bez czasownika osoby.
 */
/** Osoba albo rodzina nazwana w zdaniu („Dzieci Pani Ewy Mazur”, „państwa Kowalskich”, „Kacper (lat 7)”). */
/** Podmiot ogólny na początku członu („Dziecko jest w pieczy…”, „Każdy wychowanek…”): zasada, nie fakt. */
/** Żądanie albo wniosek przed rzeczownikiem („wniosku o umieszczenie dzieci w pieczy”): postulat, nie fakt. */
const RE_REQUEST_BEFORE =
  /(?:wnios\p{L}{0,4}|wnosi|wniósł|wniosła|żąda\p{L}{0,3}|domaga\p{L}{0,3}\s+się|rozważ\p{L}{0,4})\s+o\s+$/u;
const RE_GENERIC_CHILD_HEAD =
  /^[ \t"„(–-]*(?:każde|każdy|dziecko|dzieci|małoletni|małoletnia|wychowanek|wychowanka|rodzeństwo)(?![\p{L}])/iu;
const RE_FOSTER_PERSON = new RegExp(
  `${NLB}(?:[Pp]an(?:a|i|ią|u)?|[Pp]aństw(?:a|u|o))${WS}[${UP}]|\\(${SP0}lat${SP8}\\d{1,2}${SP0}\\)|${PERSON_MASK_SRC}`,
);
const FOSTER_VERB_ANCHORED = `(?:${alt('przebywają', 'przebywali', 'przebywały', 'mieszkają', 'mieszkali', 'mieszkały', 'pozostają', 'pozostawali', 'pozostawały', 'trafili', 'trafiły', 'umieścić', 'umieszcza', 'przenieść', 'skierować')}|(?:${alt('zostały', 'zostali', 'były', 'byli')})${SP8}(?:umieszczon|przeniesion|skierowan)(?:e|i))`;
/** Dziecko albo zaimek jako dopełnienie i okolicznik między czasownikiem a miejscem („umieszczono małoletnią Zuzannę”). */
const FOSTER_OBJ = `(?:małoletni(?:ą|ego|e|ch)|nieletni(?:ą|ego|e)|dziecko|dzieci|rodzeństwo|go|ją|je|ich|syna|córkę|wnuka|wnuczkę|chłopca|dziewczynkę|się|obecnie|nadal|wciąż|już|tymczasowo|czasowo|ponownie|${SINCE}|[${UP}][${LO}]+)`;
/** Liczebnik przy dzieciach („umieszczono 45 dzieci”, „w 12 rodzinach zastępczych”): statystyka. */
const RE_FOSTER_COUNT = /\d[\d \t]*(?:dzieci|małoletnich|wychowank|rodzin|osób|przypadk)/i;
/** Kryterium albo pytanie druku: etykieta kryterium na początku wiersza albo obie odpowiedzi do wyboru („(TAK/NIE)”). */
const RE_CRITERION_LABEL = new RegExp(
  `(?:^|\\n)${SP0}(?:\\d{1,2}[.)]${SP0})?(?:${cap('kryteri')}${L}|${cap('warun')}${L}|${cap('przesłank')}${L})${SP0}(?:\\d{1,2}${SP0})?:[^\\n]*$`,
);
const RE_YES_NO_AFTER = new RegExp(`^[^\\n]{0,40}?(?:\\(${SP0})?TAK${SP0}/${SP0}NIE${NLA}`, 'i');
const formCriterion = (w: string, o: number, m: string): boolean =>
  RE_CRITERION_LABEL.test(lookBack(w, o, 120)) ||
  RE_YES_NO_AFTER.test(w.slice(o + m.length, o + m.length + 60));
const fosterCount = (w: string, o: number, m: string): boolean =>
  RE_FOSTER_COUNT.test(lookBack(w, o, 60)) ||
  RE_FOSTER_COUNT.test(w.slice(o + m.length, o + m.length + 40)) ||
  formCriterion(w, o, m);
/** Przeczenie najwyżej trzy wyrazy przed frazą, bez przecinka między nimi („nie przebywa w pieczy”, „nie jest i nie był pozbawiony”). */
const RE_NEG_NEAR = /(?:^|[^\p{L}])nie[ \t]+(?:\p{L}+[ \t]+){0,3}$/iu;
const negatedNear = (w: string, o: number): boolean => RE_NEG_NEAR.test(lookBack(w, o, 50));
/** Wyraz z wielkiej litery w środku członu: imię, nazwisko albo nazwa osoby. */
const RE_CAPITAL_INSIDE = /(?<=[\p{L},;)][ \t]{1,4})\p{Lu}\p{Ll}+/u;
/**
 * Zdanie podrzędne po mówcy bez własnej osoby („Pani X wyjaśniła, że dziecko może zostać umieszczone
 * w pieczy…”, „…poinformowała, że gmina zapłaciła za dzieci umieszczone w pieczy”): mówca jest
 * urzędnikiem, a zdanie podrzędne opisuje zasadę albo budżet. Imię, zaimek albo krewny w zdaniu
 * podrzędnym („że jej syn przebywa…”, „że małoletni Kacper…”) zostają faktem o osobie.
 */
function fosterReported(w: string, o: number, m: string): boolean {
  const before = sentenceBefore(w, o);
  if (!RE_REPORT_SPLIT.test(before)) return false;
  const own = before.split(RE_REPORT_SPLIT).pop() ?? '';
  const whole = `${own} ${restOfSentence(w, o + m.length)}`;
  return (
    !RE_CLAUSE_PERSON.test(whole) && !RE_FOSTER_PERSON.test(whole) && !RE_CAPITAL_INSIDE.test(own)
  );
}
/**
 * Piecza bez faktu o konkretnym dziecku: statystyka, przeczenie („nie przebywa”, „by nie zostało
 * umieszczone”), warunek („…, gdy rodzice…”), zasada po frazie i zasada relacjonowana przez urzędnika.
 */
const fosterRule = (w: string, o: number, m: string): boolean =>
  fosterCount(w, o, m) ||
  negatedNear(w, o) ||
  condAfter(w, o, m) ||
  RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
  fosterReported(w, o, m);

/** Dziecko albo wnuk wskazany w zdaniu z rolą rodziny zastępczej („wnuka Kacpra”, „dwoje dzieci siostry”). */
const RE_FOSTER_WARD = new RegExp(
  `${NLB}(?:wnuk${L}|wnucz${L}|dzieck${L}|dzieci${L}|małoletni${L}|nieletni${L}|rodzeństw${L}|bratan${L}|siostrzen${L}|wychowan${L})${NLA}`,
  'i',
);
/** Podopieczny zaraz po roli rodziny zastępczej („… dla wnuczki Zuzanny”, „dla małoletniego Kacpra”, „dla [IMIĘ]”). */
const RE_FOSTER_FOR = new RegExp(
  `^${WS}(?:dla|nad|wobec)${WS}(?:[${LO}]{3,15}${WS})?(?:[${UP}]|${PERSON_MASK_SRC}|małoletni|nieletni|dzieck|dzieci|syn|córk|wnuk|wnucz|rodzeństw|chłop|dziewczyn)`,
);
/** Hostel, ośrodek, schronisko albo mieszkanie chronione dla osób doznających przemocy. */
const SHELTER = `(?:w|do)${WS}(?:[Ss]pecjalistyczn(?:ym|ego)${WS})?(?:[Hh]ostel(?:u)?|[Oo]środ(?:ku|ka)|[Ss]chronisk(?:u|a)|[Mm]ieszkani(?:u|a)${WS}[Cc]hronion(?:ym|ego))${WS}(?:(?:[Ii]nterwencji${WS}[Kk]ryzysowej|[Ww]sparcia)${WS})?dla${WS}(?:[Oo]sób|[Oo]fiar|[Kk]obiet)${WS}(?:[Dd]oznających${WS})?[Pp]rzemocy(?:${WS}(?:[Dd]omowej|w${WS}[Rr]odzinie))?`;
/** Czasownik pobytu albo umieszczenia osoby („przebywa”, „została umieszczona”, „trafiła”, „jest obecnie”). */
const STAY_VERB = `(?:${alt('przebywa', 'przebywał', 'przebywała', 'przebywają', 'mieszka', 'mieszkał', 'mieszkała', 'trafił', 'trafiła', 'trafili', 'schroniła', 'jest', 'był', 'była', 'są', 'były', 'pozostaje', 'pozostawała')}|${cap('umieszczon')}[${LO}]{0,3}|${cap('przyjęt')}(?:a|y|e|o)|${cap('przeniesion')}[${LO}]{0,3}|${cap('skierowan')}(?:a|y|e|o))`;
const STAY_GAP = `(?:obecnie|nadal|wciąż|już|tymczasowo|czasowo|ponownie|razem|wraz|z|ze|dziećmi|dzieckiem|synem|córką|synami|córkami|się|od${SP8}tego${SP8}czasu|${SINCE})`;
/** Zawód albo funkcja w dopowiedzeniu po osobie („Pan Jan Lis, kurator sądowy, był…”). */
const RE_STAFF_APPOS = new RegExp(
  `,${SP0}(?:${PRISON_STAFF})${NLA}(?:${SP8}[${LO}]+){0,2}${SP0},${SP0}[^,]{0,30}$`,
);
/**
 * Cel pobytu po miejscu, który robi z pobytu wizytę albo czynność służbową („na wizycie monitorującej”,
 * „w ramach kontroli”, „w celu przeprowadzenia oceny”, „na rozmowie z rodzicami zastępczymi”).
 */
const RE_STAY_VISIT_AFTER = new RegExp(
  `${NLB}(?:na${WS}(?:wizyt|rozmow|kontrol|spotkani|wizytacj|monitoring|dyżur|szkoleni|praktyk|staż|zebrani)${L}|z${WS}wizyt${L}|w${WS}ramach${WS}(?:kontrol|wizyt|wizytacj|monitoring|nadzor|wywiad|pracy|obowiązków|służby)${L}|w${WS}celu${WS}(?:przeprowadzenia|dokonania|oceny|sprawdzenia|kontroli|monitorowania|wizyty|rozmowy|weryfikacji)|służbowo|w${WS}pracy)${NLA}`,
);
/**
 * Obecność służbowa albo wizyta w miejscu pieczy lub schronienia: zawód na początku członu albo
 * w dopowiedzeniu po osobie, cel wizyty za miejscem, znacznik wizyty urzędu w zdaniu.
 */
function officialStay(w: string, o: number, m: string): boolean {
  const head = clauseHead(w, o);
  if (RE_STAFF_HEAD.test(head) || RE_STAFF_APPOS.test(sentenceBefore(w, o))) return true;
  const rest = restOfSentence(w, o + m.length);
  return (
    RE_STAY_VISIT_AFTER.test(rest) ||
    RE_ROLE_AS_AFTER.test(rest) ||
    RE_VISIT_MARK.test(`${head} ${rest}`)
  );
}

/* ── Wyznanie ── */

const REL_ADJ_GEN =
  'rzymskokatolickiego|katolickiego|greckokatolickiego|grekokatolickiego|prawosławnego|ewangelickiego|ewangelicko-augsburskiego|ewangelicko-reformowanego|ewangelicko-metodystycznego|protestanckiego|luterańskiego|kalwińskiego|mojżeszowego|żydowskiego|judaistycznego|muzułmańskiego|islamskiego|buddyjskiego|hinduistycznego|adwentystycznego|baptystycznego|zielonoświątkowego|mariawickiego|starokatolickiego|polskokatolickiego|staroobrzędowego|unickiego';
const REL_NOUN_INS = `katoliczką|katolikiem|grekokatoliczką|grekokatolikiem|greckokatoliczką|greckokatolikiem|muzułmanką|muzułmaninem|protestantką|protestantem|luteranką|luteraninem|ewangeliczką|ewangelikiem|ateistką|ateistą|agnostyczką|agnostykiem|buddystką|buddystą|hinduistką|hinduistą|adwentystką|adwentystą|baptystką|baptystą|mormonką|mormonem|[Żż]ydówką|[Żż]ydem|wyznawc(?:ą|zynią)${WS}(?:islamu|judaizmu|buddyzmu|hinduizmu|prawosławia|katolicyzmu|protestantyzmu)|[Śś]wiadk(?:iem|ami|owie)${WS}Jehowy`;
const REL_PERSON_NOUN =
  'matka|ojciec|syn|córka|brat|siostra|mąż|żona|babcia|dziadek|wnuk|wnuczka|teściowa|teść|osoba|pacjent|pacjentka|podopieczny|podopieczna|wnioskodawca|wnioskodawczyni|mieszkaniec|mieszkanka|uczeń|uczennica|dziecko|kandydat|kandydatka|pracownik|pracownica|zmarły|zmarła|pan|pani|on|ona';

/** Powód wyznaniowy z nazwą religii w nawiasie („z powodów wyznaniowych (islam)”). */
const REL_REASON = `z${WS}(?:powodów|przyczyn|względów)${WS}(?:wyznaniowych|religijnych)(?:${SP0}\\([${LO}]{3,20}\\))?`;
/** Czasownik osoby przed powodem wyznaniowym („nosi chustę z powodów wyznaniowych”, „odmówił z przyczyn religijnych”). */
const REASON_VERB =
  'nosi|nosił|nosiła|odmawia|odmówił|odmówiła|prosi|prosił|prosiła|poprosił|poprosiła|rezygnuje|zrezygnował|zrezygnowała|unika|unikał|unikała|wnosi|wniósł|wniosła';
/** Maska zdrowia albo numeru osoby tuż przed: notatka o osobie („opiekun [DANE O ZDROWIU]. Do rozważenia zgłoszenie do procedury NK”). */
const RE_NOTE_MASK = /\[(?:DANE O ZDROWIU|DANE SZCZEGÓLNE|PESEL|DATA-URODZENIA)\]/;
/** Maska domyślna typu: przebiegi zawsze wstawiają maski domyślne (własne podstawia passApplyOwnMasks). */
const SENSITIVE_MASK = '[DANE SZCZEGÓLNE]';

/* ── Orientacja i przynależność ── */

const ORIENT = `homoseksualn(?:y|a|ą|ym)|biseksualn(?:y|a|ą|ym)|aseksualn(?:y|a|ą|ym)|transpłciow(?:y|a|ą|ym)|niebinarn(?:y|a|ą|ym)|gejem|lesbijką|osobą${WS}LGBT\\+?|osobą${WS}(?:transpłciow|niebinarn|homoseksualn|biseksualn|aseksualn|interpłciow)ą|transseksualist(?:ą|ką)`;
/**
 * Związek albo partia z całą nazwą: nazwa w cudzysłowie albo wyrazy z wielkiej litery, w nazwie partii
 * także ze spójnikiem („Prawo i Sprawiedliwość”); „partii politycznej Nowa Lewica” i dwa związki
 * („OPZZ i NSZZ”) pod jedną maską, bo fragment nazwy zdradza przynależność.
 */
const QUOTED = `„[^”\\n]{1,40}”|"[^"\\n]{1,40}"`;
const UNION_NAME = `(?:${QUOTED}|[${UP}][${LETTER}-]*(?:${WS}[${UP}][${LETTER}-]*){0,3}(?:${WS}(?:${QUOTED}))?)`;
const PARTY_NAME = `(?:${QUOTED}|[${UP}][${LETTER}-]*(?:${WS}(?:i${WS})?[${UP}][${LETTER}-]*){0,4})`;
/** Nazwa związku z wielkiej litery, także ze spójnikiem („Pielęgniarek i Położnych”). */
const UNION_NAME_I = `(?:${QUOTED}|[${UP}][${LETTER}-]*(?:${WS}(?:i${WS})?[${UP}][${LETTER}-]*){0,4}(?:${WS}(?:${QUOTED}))?)`;
/** Grupa zawodowa w dopełniaczu po „związku zawodowego” („pielęgniarek”, „górników”, „nauczycieli”). */
const UNION_TRADE = `[${LO}]{3,}(?:ów|ek|arzy|eli)${NLA}`;
/**
 * Związek z pełną nazwą („Ogólnopolskiego Związku Zawodowego Pielęgniarek i Położnych”, „Związku
 * Nauczycielstwa Polskiego”) albo opisem grupy („związku zawodowego pielęgniarek”): fragment nazwy za
 * maską zdradzałby przynależność.
 */
const UNION_ONE = `(?:(?:[${UP}][${LO}]+${WS}){0,2}Związku${WS}(?:Zawodowego|Nauczycielstwa${WS}Polskiego)(?:${WS}${UNION_NAME_I})?|związku${WS}zawodowego(?:${WS}${UNION_NAME}|${WS}${UNION_TRADE}(?:${WS}(?:i|oraz)${WS}${UNION_TRADE})?)?|(?:NSZZ|ZNP|OPZZ)(?:${WS}${UNION_NAME})?)`;
const UNION = `(?:${UNION_ONE}(?:${WS}(?:i|oraz)${WS}${UNION_ONE})?|partii(?:${WS}politycznej)?(?:${WS}${PARTY_NAME})?)`;
/**
 * Funkcja w związku zawodowym z jednostką i nazwą związku („przewodniczącym komisji zakładowej NSZZ
 * „Solidarność””, „prezeska ogniska ZNP”, „członkini OZZL”). Skrót związku: wersaliki z „ZZ” (NSZZ,
 * OPZZ, OZZL, OZZPiP, FZZ) albo ZNP; pełna nazwa „związku zawodowego”.
 */
const UNION_ACR = `(?:[${UP}]{0,4}ZZ(?:[${UP}][${LO}]?){0,4}|ZNP)(?![${LETTER}])`;
const UNION_FUNC = `(?:${cap('członk')}(?:iem|ini(?:ą)?|a|owi)|${cap('członek')}|${cap('działacz')}(?:em|ką|ka|a|owi)?|(?:${cap('wice')})?${cap('przewodnicząc')}(?:ym|ą|y|a|ego|ej|emu)|(?:${cap('wice')})?${cap('prezes')}(?:k(?:ą|a|i|ę)|em|a|owi)?|${cap('sekretarz')}(?:em|a|owi)?|${cap('skarbnik')}(?:iem|a|owi)?)`;
const UNION_UNIT_W = `(?:${cap('komisj')}|${cap('organizacj')}|${cap('ognisk')}|${cap('oddział')}|${cap('zarząd')}|${cap('sekcj')}|${cap('koł')})[${LO}]{0,4}`;
const UNION_UNIT_ADJ = `(?:${cap('zakładow')}|${cap('związkow')}|${cap('międzyzakładow')}|${cap('terenow')}|${cap('okręgow')}|${cap('krajow')}|${cap('regionaln')}|${cap('region')}|${cap('okręg')})[${LO}]{1,3}`;
const UNION_UNIT = `(?:${UNION_UNIT_ADJ}${WS})?${UNION_UNIT_W}(?:${WS}${UNION_UNIT_ADJ}){0,2}`;
const UNION_X = `(?:${UNION_ACR}|${cap('związk')}(?:u|owi|iem)${WS}${cap('zawodow')}(?:ego|emu|ym))(?:${WS}${UNION_NAME})?`;
const UNION_ROLE = `${UNION_FUNC}(?:${WS}${UNION_UNIT})?${WS}${UNION_X}`;
/** Nazwa związku wcześniej w zdaniu: jednostka w dopowiedzeniu po osobie należy do niego. */
const RE_UNION_IN_SENTENCE = new RegExp(`${NLB}(?:${UNION_X})`);
/** Przymiotnik jednostki związkowej w samej frazie („komisji zakładowej”, „organizacji związkowej”). */
const RE_UNION_OWN_ADJ =
  /(?:^|[^\p{L}])(?:zakładow|związkow|międzyzakładow)\p{L}{1,3}(?![\p{L}])/iu;
/** Po jednostce sam związek („komisji NSZZ”, „zarządu związku”). */
const RE_UNION_SELF_NEXT = new RegExp(`^${WS}(?:${cap('związk')}|${UNION_ACR})`);
/**
 * Po jednostce dalsza jednostka z przymiotnikami („zarządu oddziału powiatowego”); właściciela tej jednostki
 * sprawdza się dalej („oddziału związku” tak, „oddziału spółki”, „oddziału powiatowego PCK” nie).
 */
const RE_UNION_SUBUNIT_NEXT = new RegExp(
  `^${WS}(?:${cap('oddział')}|${cap('okręg')}|${cap('region')}|${cap('koł')}|${cap('ognisk')})${L}(?:${WS}[${LO}]+(?:owego|nego|skiego|ckiego|kiego|wego)${NLA}){0,2}`,
);
/** Dopełnienie innego właściciela po jednostce („zarządu spółki”, „komisji oświaty Rady Gminy”); przyimek i spójnik nie. */
const RE_OTHER_OWNER_NEXT = new RegExp(
  `^${WS}(?!(?:w|we|przy|od|do|i|oraz|z|ze|na|a|po|nr)${NLA})[${LETTER}]`,
  'i',
);
/**
 * Jednostka należy do związku tylko z pozytywnym znakiem: związek tuż po jednostce albo po dalszej jednostce
 * („zarządu związku”, „zarządu oddziału powiatowego związku”) albo przymiotnik związkowy we frazie bez
 * dopełnienia innego właściciela po niej („komisji zakładowej”). Związek wcześniej w zdaniu bywa tylko stroną
 * rozmów, więc sama dalsza jednostka bez właściciela („członek zarządu oddziału w Gdańsku”) zostaje jawna.
 * „prezes zarządu spółki”, „przewodnicząca komisji oświaty Rady Gminy”, „członek zarządu oddziału spółki” nie.
 */
function unionOwnUnit(w: string, o: number, m: string): boolean {
  const after = w.slice(o + m.length, o + m.length + 80);
  if (RE_UNION_SELF_NEXT.test(after)) return true;
  const sub = RE_UNION_SUBUNIT_NEXT.exec(after);
  if (sub) {
    const rest = after.slice(sub[0].length);
    return (
      RE_UNION_SELF_NEXT.test(rest) ||
      (RE_UNION_OWN_ADJ.test(m + sub[0]) && !RE_OTHER_OWNER_NEXT.test(rest))
    );
  }
  return RE_UNION_OWN_ADJ.test(m) && !RE_OTHER_OWNER_NEXT.test(after);
}
/** Podpis albo pismo w imieniu związku („w imieniu Komisji Zakładowej”): funkcja jawna. */
const RE_ON_BEHALF = /(?:^|[^\p{L}])w[ \t\n]{1,4}imieniu(?![\p{L}])/iu;
/**
 * „Należy” jako powinność, a nie przynależność: na początku zdania bez podmiotu („Należy do związku
 * zawodowego dołączyć listę”) albo z bezokolicznikiem w tym samym członie.
 */
const RE_DUTY_START = /(?:^|[.!?\n][ \t]*)Należy[ \t]{1,8}$/;
const RE_INFINITIVE_AFTER = /^[^.;,(\n]{0,60}?(?<![\p{L}])\p{Ll}{2,}(?:ć|c)(?![\p{L}])/u;
const dutyNalezy = (w: string, o: number, m: string): boolean =>
  RE_DUTY_START.test(lookBack(w, o, 20)) ||
  RE_INFINITIVE_AFTER.test(w.slice(o + m.length, o + m.length + 70));
const onBehalf = (w: string, o: number, m: string): boolean =>
  RE_ON_BEHALF.test(`${sentenceBefore(w, o)} ${restOfSentence(w, o + m.length)}`);
/** Osoba tuż przed dopowiedzeniem („Pani [IMIĘ I NAZWISKO], członkini OZZL”). */
// Przebieg danych szczególnych idzie przed przebiegami osób: osoba jest tu jeszcze imieniem i nazwiskiem.
const NAME_PAIR = `(?:(?:Pan|Pani)${SP8})?[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?${SP8}[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?`;
const RE_APPOSITION_BEFORE = new RegExp(`(?:${PERSON_MASK_SRC}|${NLB}${NAME_PAIR})${SP0},${SP0}$`);
/** Wiersz z osobą: zakryty PESEL, data urodzenia albo osoba w wierszu tabeli lub eksportu CSV. */
const RE_LINE_PERSON = new RegExp(
  `\\[(?:PESEL|DATA-URODZENIA)\\]|(?:${PERSON_MASK_SRC})${SP0}[;|]`,
);
const personLine = (w: string, o: number, m: string): boolean => {
  const line = lineAt(w, o, m.length);
  return /[;|]/.test(line) && RE_LINE_PERSON.test(line);
};

/* ── Wyznanie: przynależność i udział we wspólnocie ── */

/** Wyznawcy w dopełniaczu po rzeczowniku wspólnoty („zboru baptystów”, „gminy wyznaniowej żydowskiej”). */
const REL_DENOM =
  'baptystów|adwentystów|zielonoświątkowców|metodystów|luteranów|kalwinów|mennonitów|mormonów|mariawitów|ewangelików|prawosławnych|grekokatolików|muzułmanów|buddystów|hinduistów|karaimów|staroobrzędowców|Świadków';
const REL_NAME_W = `(?:[${UP}][${LETTER}]*(?:-[${UP}][${LETTER}]*)?|św\\.|pw\\.|Dnia|Siódmego|Jehowy|${REL_DENOM}|${REL_ADJ_GEN}|żydowskiej|wyznaniowej)`;
/** Wspólnota wyznaniowa z nazwą własną („Kościoła Ewangelicko-Metodystycznego”, „zboru Kościoła Zielonoświątkowego”). */
/**
 * Parafia jest jednostką terytorialną (należy do niej każdy mieszkaniec), więc członkostwo w parafii
 * nie ujawnia wyznania tak jak zbór, kościół mniejszościowy albo gmina wyznaniowa.
 */
const parishOnly = (m: string): boolean => /(?:^|[^\p{L}])[Pp]arafi/u.test(m);
/**
 * „Wspólnota” i „zgromadzenie” bez znaku religii w nazwie to wspólnota mieszkaniowa, gruntowa,
 * samorządowa albo zgromadzenie wspólników: członkostwo w nich nie mówi o wyznaniu. Znakiem jest
 * słownictwo religijne w nazwie („Wspólnota Chrześcijańska”, „Zgromadzenie Świadków Jehowy”, „zakonne”).
 */
const RE_AMBIGUOUS_COMMUNITY = /(?:^|[^\p{L}])(?:[Ww]spólnot|[Zz]gromadzeni)/u;
const RE_RELIGIOUS_SIGN = new RegExp(
  `(?:chrześcija|ewangeli|religij|wyznani|kości|zbor|zbór|jehow|boż|bog[aiu]|chrystus|duch|święt|św\\.|łask|zielonoświąt|charyzmat|katolick|prawosław|muzułma|islam|żydow|mojżesz|buddy|hindu|zakon|baptyst|adwentyst|metodyst|luterań|kalwiń|zboru|parafi|${REL_DENOM.toLowerCase()})`,
  'iu',
);
const secularCommunity = (m: string): boolean =>
  RE_AMBIGUOUS_COMMUNITY.test(m) && !RE_RELIGIOUS_SIGN.test(m);
const notReligious = (m: string): boolean => parishOnly(m) || secularCommunity(m);
const REL_COMMUNITY = `(?:Kości(?:oła|ół|ołem|ele|ołowi)|${cap('zbor')}(?:u|ze|em|owi)|${cap('zbór')}|${cap('parafi')}(?:i|a|ą)|${cap('wspólnot')}(?:y|a|ą|ie)|${cap('gmin')}(?:y|a|ą|ie)${WS}${cap('wyznaniow')}(?:ej|a|ą)|${cap('związk')}(?:u|iem)${WS}${cap('wyznaniow')}(?:ego|ym)|${cap('zgromadzeni')}(?:a|u|em)|Świadków)(?:${WS}${REL_NAME_W}){1,5}`;
/** Udział w życiu wspólnoty („na nabożeństwa”, „w spotkaniach”). */
const REL_GATHER = `(?:nabożeństw(?:a|ach|o)|spotkani(?:a|ach)|zgromadzeni(?:a|ach)|msz(?:e|ach|y)|liturgi(?:e|ach|i)|życi(?:e|u))`;
const REL_ADV = `(?:w${WS}miarę${WS}możliwości|regularnie|systematycznie|co${WS}(?:tydzień|niedzielę|sobotę)|w${WS}(?:niedziele|soboty)|od${WS}[${LO}\\d.]{3,12}(?:${WS}r\\.)?)`;
/** Wyznawca w mianowniku po „jako” („jako Świadek Jehowy nie zgadza się na przetoczenie krwi”). */
const REL_NOUN_NOM = `Świadek${WS}Jehowy|wyznawc(?:a|zyni)${WS}(?:islamu|judaizmu|buddyzmu|hinduizmu|prawosławia|katolicyzmu|protestantyzmu)|katoli(?:k|czka)|grekokatoli(?:k|czka)|muzułma(?:nin|nka)|protestant(?:ka)?|luteran(?:in|ka)|ewangeli(?:k|czka)|adwentyst(?:a|ka)|baptyst(?:a|ka)|mormon(?:ka)?|prawosławn(?:y|a)`;

/** Przynależność partyjna posła, radnego czy ministra jest jawna z urzędu. */
const RE_PUBLIC_OFFICE_HEAD = new RegExp(
  `^[ \\t"„(–-]*(?:${alt('poseł', 'posłanka', 'europoseł', 'europosłanka', 'senator', 'senatorka', 'radny', 'radna', 'minister', 'wiceminister', 'prezydent', 'burmistrz', 'wójt', 'starosta', 'marszałek', 'premier', 'wojewoda')})${NLA}`,
);

/**
 * Zdanie względne o każdym takim człowieku („Pracownik, który jest członkiem związku zawodowego,
 * korzysta z ochrony”, „Kierowca, który został skazany za jazdę po alkoholu, traci prawo jazdy”,
 * „Jak rozmawiać z rodziną, wobec której wszczęto procedurę”): rzeczownik ogólny przed „który” to
 * reguła albo temat. Krewny i osoba z nazwy przed „który” („Ojciec, który odbywa karę”) zostają kotwicą.
 */
const GENERIC_NOUN = `osob[aęyą]|kandydat${L}|pracowni${L}|kierowc${L}|rodzin${L}|skazan${L}|osadzon${L}|sprawc${L}|recydywist${L}|każd${L}|wszys(?:cy|tkie)|uczni${L}|uczeń|dzieck${L}|dzieci|członk${L}|cudzoziem${L}|obywatel${L}|funkcjonariusz${L}|żołnierz${L}|nauczyciel${L}|lekarz${L}|rodzic${L}|klient${L}|pacjent${L}|mieszkań${L}|mieszkan${L}|wnioskodaw${L}|świadczeniobior${L}`;
const RE_GENERIC_RELATIVE = new RegExp(
  `${NLB}(?:${GENERIC_NOUN})${SP0}(?:,${SP0})?(?:(?:wobec|z|ze|u|dla|od|przeciwko|do|na)${SP8})?(?:któr[${LO}]{1,3}|kto)${SP8}(?:[${LO}]+${SP8}){0,4}$`,
  'i',
);
/** Podmiot ustawowy na początku zdania bez nazwiska („Skazany odbywa karę w systemie…”): przepis kodeksu. */
// kropka skrótu („w 2023 r. skazany uczestniczy…”) nie zaczyna zdania
const RE_ROLE_SUBJECT = new RegExp(
  `(?:^|(?<!(?:^|[^${LETTER}])(?:r|ul|nr|ok|tj|np|m|in|br|ub))[.!?][ \t]*|\n[ \t]*)(?:${cap('skazan')}|${cap('osadzon')}|${cap('tymczasowo')}${SP8}aresztowan)[${LO}]*${SP8}(?:[${LO}]+${SP8})?$`,
);
const genericRelative = (w: string, o: number): boolean =>
  RE_GENERIC_RELATIVE.test(lookBack(w, o, 100));
const roleSubject = (w: string, o: number): boolean => RE_ROLE_SUBJECT.test(lookBack(w, o, 60));

/**
 * Wiersz tabeli z osobą (komórka z zakrytym PESEL-em albo datą urodzenia): komórka „Uwagi” mówi
 * o osobie z tego wiersza („| Jan Nowak | [PESEL] | … | dozór kuratora po wyroku za jazdę po alkoholu |”).
 */
const RE_ROW_PERSON = /\|[ \t]*\[(?:PESEL|DATA-URODZENIA)\][ \t]*\|/;
const ROW_SPAN = 600;
function personRow(w: string, o: number): boolean {
  // Najwyżej ROW_SPAN znaków w każdą stronę, także przy szukaniu końca wiersza: długi wiersz bez
  // „\n” z wieloma trafieniami nie może dać czasu kwadratowego.
  const before = lookBack(w, o, ROW_SPAN);
  const after = w.slice(o, o + ROW_SPAN);
  const nl = after.indexOf('\n');
  const line = `${before.slice(before.lastIndexOf('\n') + 1)}${nl < 0 ? after : after.slice(0, nl)}`;
  return line.includes('|') && RE_ROW_PERSON.test(line);
}

/**
 * Pozycja wykazu dzieci z datą urodzenia tuż przed frazą („Dziecko Maja Gil, ur. 2016, piecza zastępcza
 * od…”, „1) Maja Gil, ur. 2016 – piecza zastępcza”): wyliczenie danych tej osoby.
 */
const RE_BIRTH_ITEM = new RegExp(
  `(?:${NLB}ur\\.|${NLB}urodzon[ya]|\\[DATA-URODZENIA\\]|\\[PESEL\\])[^\\n,–-]{0,30}[,–-][ \\t]{0,4}$`,
);
function birthItem(w: string, o: number): boolean {
  const back = lookBack(w, o, 80);
  return RE_BIRTH_ITEM.test(back.slice(back.lastIndexOf('\n') + 1));
}
/**
 * Wiersz tabeli Markdown albo CSV z komórką imienia i nazwiska („| 1 | Jan Kowal | karany… |”,
 * „Jan Kowal;karany za kradzież 2020;brak”): komórki wiersza mówią o tej osobie. Nazwa urzędu w komórce nie liczy się.
 */
const RE_TABLE_NAME_CELL = new RegExp(
  `(?:^|[;|])[ \\t]{0,8}(?!(?:Sąd|Sądu|Prokuratura|Urząd|Ośrodek|Policja|Komenda|Zakład|Areszt|Miejski|Gminny|Powiatowy|Imię|Nazwisko)${NLA})[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?[ \\t]{1,3}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?[ \\t]{0,8}(?=[;|])`,
);
function nameRow(w: string, o: number, m: string): boolean {
  const line = lineAt(w, o, m.length);
  return RE_TABLE_NAME_CELL.test(line) || RE_PERSON_CELL.test(line) || personLine(w, o, m);
}
/** Ostatnie pole wyboru przed frazą w wierszu jest zaznaczone („[X] inny: rodzina zastępcza”). */
const RE_LAST_CHECKED = /(?:\[[xX✓✔]\]|[☒☑])[^[\]☐□☒☑\n]{0,60}$/;
const checkedOption = (w: string, o: number): boolean => RE_LAST_CHECKED.test(lookBack(w, o, 80));
/** Cała komórka tabeli obok komórki z osobą („| [IMIĘ I NAZWISKO] | rodzina zastępcza | …”). */
const RE_PERSON_CELL = new RegExp(
  `\\|[ \\t]*(?:${PERSON_MASK_SRC}|[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?(?:[ \\t]{1,3}[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?){1,2})[ \\t]*\\|`,
);
function personCell(w: string, o: number, m: string): boolean {
  if (
    !/\|[ \t]*$/.test(lookBack(w, o, 20)) ||
    !/^[ \t]*\|/.test(w.slice(o + m.length, o + m.length + 20))
  )
    return false;
  return RE_PERSON_CELL.test(lineAt(w, o, m.length));
}

/**
 * Początek członu przed frazą: od ostatniego końca zdania, średnika, dwukropka, nawiasu albo przecinka.
 * Kropka skrótu („w 2018 r.”, „nr”, „ul.”) nie kończy członu: inaczej podmiot przed okolicznikiem
 * („Spółka była w 2018 r. karana”) znikał z członu. Przed wielką literą kropka skrótu kończy zdanie
 * („…w 2018 r. Pan Jan był karany”).
 */
const RE_CLAUSE_CUT =
  /(?<!(?:^|[^\p{L}])(?:r|nr|ul|ok|tj|np|m|in|br|ub|ust|pkt|poz|ks|dr|prof|mgr|lek|inż|godz|tzw|ww|zw))\.|\.(?=[ \t]+\p{Lu})|[!?;:\n(,]/gu;
function clauseHead(w: string, o: number): string {
  const before = lookBack(w, o, 100);
  let cut = -1;
  for (const m of before.matchAll(RE_CLAUSE_CUT)) cut = m.index;
  return before.slice(cut + 1);
}
/**
 * Podmiot rzeczowy w mianowniku na początku członu („Spółka była karana przez Prezesa UOKiK”,
 * „Gmina była już karana”, „Cmentarz jest wyznania…”, „Zmienna wynikowa jest niebinarna”, „Szkoła
 * jest objęta postępowaniem”): kara dla osoby prawnej i cecha rzeczy nie są danymi osoby.
 */
const THING_NOM = alt(
  'spółka',
  'spółdzielnia',
  'firma',
  'gmina',
  'powiat',
  'miasto',
  'województwo',
  'urząd',
  'instytucja',
  'placówka',
  'szkoła',
  'przedszkole',
  'uczelnia',
  'szpital',
  'przychodnia',
  'przedsiębiorstwo',
  'stowarzyszenie',
  'fundacja',
  'organizacja',
  'parafia',
  'kościół',
  'cmentarz',
  'inwestycja',
  'projekt',
  'przedsięwzięcie',
  'zmienna',
  'klasyfikacja',
  'zbiór',
  'algorytm',
  'system',
  'metoda',
  'wynik',
  'zadanie',
  'kategoria',
  'wspólnota',
  'bank',
  'kancelaria',
  'sklep',
  'hurtownia',
  'budynek',
  'nieruchomość',
  'lokal',
  'teren',
  'dokument',
  'umowa',
  'decyzja',
  'wniosek',
  'ustawa',
  'przepis',
  'związek',
  'partia',
  'samorząd',
  'podmiot',
  'zakład',
  'klub',
  'model',
  'funkcja',
  'cecha',
  'relacja',
  'aplikacja',
  'platforma',
  'zmienne',
  'dane',
);
const THING_DET = alt(
  'ta',
  'ten',
  'to',
  'nasza',
  'nasz',
  'wskazana',
  'wskazany',
  'powyższa',
  'powyższy',
  'przedmiotowa',
  'przedmiotowy',
  'cała',
  'cały',
);
const RE_THING_HEAD = new RegExp(
  `^[ \\t"„(–-]*(?:\\d{1,2}[.)][ \\t]*)?(?:(?:${THING_DET})${SP8})?(?:${THING_NOM})${NLA}`,
);
const thingHead = (w: string, o: number): boolean => RE_THING_HEAD.test(clauseHead(w, o));
/**
 * Pytanie, pytanie zależne i warunek w członie przed frazą („Komisja zbada, czy był uprzednio
 * karany”, „Jeżeli kierowca przyjął mandat karny…”, „w jakich sytuacjach wszczęto procedurę”) albo
 * znak zapytania w tym samym zdaniu („Lekarz jest katolikiem?”): nie stwierdza faktu o osobie.
 * Nowe zdanie po „że” („…, czy wiadomo, że był karany”) już stwierdza.
 */
const RE_OPEN_BEFORE = new RegExp(
  `${NLB}(?:czy|jeżeli|jeśli|gdyby|o${SP8}ile|ile|ilu)${NLA}(?:(?!${NLB}(?:że|iż)${NLA})[^.!?;\\n])*$|${NLB}(?:jak|w${SP8}jakich${SP8}[${LO}]+|w${SP8}jakiej${SP8}[${LO}]+)${SP8}$`,
  'i',
);
const RE_QUESTION_AHEAD = /^[^.!?\n]{0,160}\?/;
const openClause = (w: string, o: number, m: string): boolean =>
  RE_OPEN_BEFORE.test(lookBack(w, o, 120)) ||
  RE_QUESTION_AHEAD.test(w.slice(o + m.length, o + m.length + 170));
/** Tytuł albo temat w wierszu przed frazą („Szkolenie: jak…”, „Temat: …”): treść programu, nie fakt. */
const RE_TITLE_LINE = new RegExp(
  `\\n[ \\t]*(?:\\d{1,2}[.)][ \\t]*)?(?:${alt('szkolenie', 'szkolenia', 'temat', 'tytuł', 'warsztat', 'warsztaty', 'kurs', 'webinar', 'program', 'konferencja', 'wykład', 'prezentacja', 'agenda')})(?:${SP8}[${LETTER}]+){0,2}${SP0}:[^\\n]*$`,
);
const titleLine = (w: string, o: number): boolean =>
  RE_TITLE_LINE.test(o <= 160 ? `\n${lookBack(w, o, 160)}` : lookBack(w, o, 160));

/**
 * Wymiar kary w przepisie albo poza karalnością: granica („do 1500 zł”, „od 3 miesięcy”), kara
 * porządkowa („za niestawiennictwo”) i kara dla osoby prawnej w celowniku („spółce Alfa”).
 */
const RE_PENALTY_RULE_AFTER = new RegExp(
  `^[^.;\\n]{0,40}?${NLB}(?:(?:od|do)${WS}\\d|za${WS}(?:niestawiennictw|nieusprawiedliwion|naruszeni${L}${WS}(?:powagi|porządku)|odmow)${L}|(?:spółce|firmie|gminie|spółdzielni|fundacji|stowarzyszeniu|przedsiębiorstwu|organizacji|zakładowi|instytucji|podmiotowi)${NLA})`,
);
/**
 * „Karany” spoza prawa karnego (art. 10 RODO obejmuje wyroki i czyny zabronione): organ inny niż sąd
 * albo policja („przez Prezesa UOKiK”, „przez Komisję Dyscyplinarną”, „przez RIO”), kara umowna,
 * porządkowa, szkolna czy sportowa („karą upomnienia”, „naganą”, „walkowerem”) i zwłoka w umowie.
 */
const RE_NONCRIMINAL_AFTER = new RegExp(
  `^${WS}(?:przez${WS}(?![Ss]ąd|[Pp]olicj|[Ss]traż${WS}[Mm]iejsk|S[RO]${NLA})|kar(?:ą|ami)${WS}(?:umown|porządkow|dyscyplinarn|regulaminow|administracyjn|pieniężn|finansow|upomnienia|nagany|statutow)|nagan(?:ą|ami)|upomnieni(?:em|ami)|ostrzeżeni(?:em|ami)|walkower(?:em|ami)|dyskwalifikacj(?:ą|ami)|zakazem${WS}(?:ubiegania|startu|gry|udziału|wstępu)|za${WS}(?:zwłok|opóźnieni|nienależyt|niewykonani|nieterminow|niezłożeni|niezgłoszeni|spóźnieni)${L})`,
);
/**
 * Podmiot w roli z umowy, rynku albo komentarza do przepisu na początku członu, bez nazwiska
 * („Wykonawca był karany…”, „Przedsiębiorca był karany za niezłożenie deklaracji”, „Sprawca był
 * wcześniej karany – to okoliczność obciążająca”): strona umowy, firma albo rola ogólna, nie osoba z pisma.
 */
const KARAN_ROLE = alt(
  'wykonawca',
  'podwykonawca',
  'przewoźnik',
  'przedsiębiorca',
  'dostawca',
  'oferent',
  'kontrahent',
  'pracodawca',
  'zleceniobiorca',
  'zleceniodawca',
  'drużyna',
  'zespół',
  'sprawca',
  'kierowca',
  'podatnik',
  'płatnik',
  'zarządca',
  'operator',
  'najemca',
  'dzierżawca',
  'sprzedawca',
  'ubezpieczyciel',
);
const RE_KARAN_ROLE_HEAD = new RegExp(
  `^[ \\t"„(–-]*(?:\\d{1,2}[.)][ \\t]*)?(?:(?:${THING_DET})${SP8})?(?:${KARAN_ROLE})${NLA}(?:${SP8}(?:[${LO}]+|\\d{4}|r\\.)){0,5}${SP0}$`,
);
/** Karalność bez danej szczególnej: kara spoza prawa karnego albo podmiot w roli strony umowy czy rynku. */
function notCriminal(w: string, o: number, m: string): boolean {
  if (RE_KARAN_ROLE_HEAD.test(clauseHead(w, o))) return true;
  const k = /karan[yaą]/.exec(m);
  return (
    !!k &&
    RE_NONCRIMINAL_AFTER.test(
      `${m.slice(k.index + k[0].length)}${w.slice(o + m.length, o + m.length + 60)}`,
    )
  );
}
/** Wymierzona kara z wysokością grzywny, zawieszeniem i okresem próby, cała pod jedną maską. */
const PENALTY_IMPOSED = `(?:łączną${WS})?karę${WS}(?:grzywny|aresztu|[^;\\n]{0,80}?(?:pozbawienia|ograniczenia)${WS}wolności)(?:${FINE_AMOUNT})?${SUSP}${WORK}`;
const penaltyRule = (w: string, o: number, m: string): boolean =>
  RE_PENALTY_RULE_AFTER.test(w.slice(o + m.length, o + m.length + 80));
/** Przynależność bez danej szczególnej: podmiot rzeczowy („Spółka jest członkiem…”) albo partia osoby z urzędu. */
const memberNot = (w: string, o: number, m: string): boolean =>
  thingHead(w, o) || (/partii/.test(m) && RE_PUBLIC_OFFICE_HEAD.test(clauseHead(w, o)));
/**
 * Pobyt w zakładzie bez pozbawienia wolności: rzecz albo zawód na początku członu, wizyta zbiorowości
 * albo urzędu ze znacznikiem wizyty, cel wizyty po miejscu. Znacznik liczy się tylko przy urzędzie
 * albo zawodzie w podmiocie: osadzonemu też „wręczono akt oskarżenia”. Cel wizyty przegrywa
 * z silnym znakiem osadzenia podmiotu w tym samym zdaniu (visitAfter).
 */
const notInmate = (w: string, o: number, m: string): boolean =>
  thingHead(w, o) || staffSubject(w, o, m) || prisonVisit(w, o, m) || visitAfter(w, o, m);
/**
 * Zawód na początku członu albo w dopowiedzeniu po osobie („Pan Jan Lis, kurator sądowy, był w areszcie”),
 * bez silnego znaku osadzenia w zdaniu.
 */
function staffSubject(w: string, o: number, m: string): boolean {
  if (RE_STAFF_HEAD.test(clauseHead(w, o))) return true;
  const before = sentenceBefore(w, o);
  return (
    RE_STAFF_APPOS.test(before) &&
    !RE_STRONG_DETENTION.test(`${before}${m}${restOfSentence(w, o + m.length)}`)
  );
}

/** Zakład karny, areszt albo więzienie przed frazą (pobyt, z którego osoba wyszła). */
const RE_PRISON_BEFORE = new RegExp(
  `${NLB}(?:${cap('zakład')}${L}${WS}${cap('karn')}${L}|${cap('areszt')}${L}${WS}${cap('śledcz')}${L}|więzie${L}|ZK|AŚ)${NLA}`,
);
/**
 * Kara po „z”: do trzech wyrazów odbywania albo części kary przed nią („z odbycia reszty kary”, „z odbywania kary”,
 * „z dalszego odbywania kary”, „z odbycia pozostałej części kary”); kara umowna, pieniężna i porządkowa to nie kara
 * pozbawienia wolności („z obowiązku zapłaty kary umownej” nie, bo „obowiązku” nie należy do tej klasy).
 */
const KARA_AFTER_Z = `(?:z|ze)${WS}(?:(?:odbycia|odbywania|dalszego|wykonania|reszty|części|pozostałej|pozostałego|okresu)${WS}){0,3}kary(?!${WS}(?:umown|pieniężn|porządkow))${NLA}`;
/** Wymiar kary po „kary” („3 lat”, „w wymiarze 2 lat i 6 miesięcy”): pod tą samą maską co zwolnienie. */
const PAROLE_TERM = `${NUM_W}${WS}${TERM_U}(?:${WS}i${WS}${NUM_W}${WS}${MONTH_U})?`;
/** Kara z wymiarem, rodzajem i zakładem po „z odbycia reszty kary” (całość pod maską, bez wymiaru jawnego za nią). */
const PAROLE_KARA = `${KARA_AFTER_Z}(?:${WS}${PAROLE_TERM})?(?:${WS}(?:dożywotniego${WS})?(?:pozbawienia${WS}wolności|ograniczenia${WS}wolności|aresztu))?(?:${WS}(?:w${WS}wymiarze|wymiaru|w${WS}rozmiarze)${WS}${PAROLE_TERM})?(?:${WS}${PRISON})?`;
/**
 * Data między imiesłowem a przedmiotem zwolnienia („z dniem 5 maja 2024 r.”, „dnia 05.05.2024 r.”, „w dniu 5 maja br.”,
 * „w maju 2024 r.”, „w 2024 r.”): zamknięta budowa daty, bez dowolnych wyrazów. Idzie pod maskę razem z zakładem albo karą.
 */
const REL_YEAR = `(?:${WS}(?:(?:\\d{4}|br\\.|ub\\.)(?:${WS}r(?:\\.|oku${NLA}))?|(?:tego|bieżącego|ubiegłego|zeszłego)${WS}roku${NLA}))`;
const REL_MONTH_GEN = `(?:stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia)${NLA}`;
const REL_MONTH_LOC = `(?:styczniu|lutym|marcu|kwietniu|maju|czerwcu|lipcu|sierpniu|wrześniu|październiku|listopadzie|grudniu)${NLA}`;
const REL_DAY = `(?:\\d{1,2}${WS}${REL_MONTH_GEN}${REL_YEAR}?|(?:\\d{1,2}[.-](?:\\d{1,2}|[IVX]{1,4})[.-]\\d{4}|\\d{4}-\\d{2}-\\d{2})(?:${WS}r(?:\\.|oku${NLA}))?)`;
const RELEASE_DATE = `(?:(?:(?:z${WS}dniem|z${WS}dnia|w${WS}dniu|dnia)${WS})?${REL_DAY}|(?:w${WS}${REL_MONTH_LOC}|z${WS}(?:końcem|początkiem)${WS}${REL_MONTH_GEN})${REL_YEAR}?|w${WS}(?:roku${WS}\\d{4}|\\d{4}${WS}r(?:\\.|oku${NLA})|(?:tym|ubiegłym|zeszłym)${WS}roku${NLA}))`;
/** Po imiesłowie zakład albo kara jako miejsce lub przedmiot zwolnienia (pozytywny znak zwolnienia z kary). */
const RE_RELEASE_FROM_PRISON = new RegExp(
  `^(?:${WS}${RELEASE_DATE})?${WS}(?:${KARA_AFTER_Z}|(?:z|ze)${WS}(?:[Zz]akładu${WS}[Kk]arnego|[Aa]resztu(?:${WS}[Śś]ledczego)?|więzienia|[Jj]ednostki${WS}[Pp]enitencjarnej|ZK|AŚ)${NLA})`,
);
/**
 * Po imiesłowie zwolnienie z czegoś innego niż kara („z opłaty”, „z obowiązku”, „ze służby wojskowej”): jawne tylko
 * z takim przedmiotem, także za datą („z dniem 5 maja 2024 r. z opłaty”). Samo „z dniem”, „z końcem marca”, „z uwagi na…” to okolicznik, a nie przedmiot zwolnienia.
 */
const RE_RELEASE_OTHER = new RegExp(
  `^(?:${WS}${RELEASE_DATE})?${WS}(?:z|ze)${WS}(?:(?:całości|części|obowiązku|obowiązkowej|zasadniczej|czynnej|odbywania|odbycia|pełnienia|dalszego|dalszej|wykonywania|świadczenia)${WS}){0,2}(?:opłat|obowiązk|służb|stanowisk|funkcj|prac(?:y|ę)|podatk|składk|egzamin|zajęć|kosztów|czynsz|wpis|abonament|ćwiczeń|lekcj)${L}`,
);
/** „warunkowo zwolniony” to zwolnienie z kary: z karą albo zakładem po „z”, z „przedterminowo” bez „z czegoś”, albo po zakładzie karnym. */
function paroleRelease(w: string, o: number, m: string): boolean {
  // kara albo zakład pod maską („z odbycia reszty kary”, „z Zakładu Karnego w Wołowie”) albo zaraz po niej
  const after =
    m.slice(m.search(/zwolnion/) + 'zwolnion'.length + 1) +
    w.slice(o + m.length, o + m.length + 80);
  if (RE_RELEASE_FROM_PRISON.test(after)) return true;
  if (RE_RELEASE_OTHER.test(after)) return false;
  if (/przedterminowo/.test(m)) return true;
  return RE_PRISON_BEFORE.test(lookBack(w, o, 300));
}
/** Nazwa procedury albo karty wcześniej w zdaniu (podmiot drugiego członu po „ale”). */
const RE_NK_IN_SENTENCE = new RegExp(
  `${NLB}(?:${cap('niebiesk')}${L}${WS}${cap('kart')}${L}|NK)${NLA}`,
);

/* ── Pobyt z odwołaniem do miejsca (zdanie względne, „w tym domu dziecka”) ── */

/** Zakład karny, areszt, miejsce pieczy albo schronienia w dowolnym przypadku, bez przyimka, z miejscowością. */
const FACILITY_ANY = `(?:(?:[Zz]akład(?:zie|u|em)?${WS}[Kk]arn(?:y|ym|ego)|(?:[Aa]reszt(?:u|em)?|[Aa]reszcie)${WS}[Śś]ledcz(?:y|ym|ego)|ZK|AŚ)${NLA}${PRISON_NO}${PRISON_TOWN}${PRISON_BRANCH}?|${FOSTER_PLACE.slice(`(?:w|we|do)${WS}`.length)}${PRISON_TOWN}|(?:[Ss]pecjalistyczn${L}${WS})?(?:[Hh]ostel${L}|[Oo]środ(?:ek|ku|ka|kiem)|[Ss]chronisk${L}|[Mm]ieszkani${L}${WS}[Cc]hronion${L})${WS}(?:(?:[Ii]nterwencji${WS}[Kk]ryzysowej|[Ww]sparcia)${WS})?dla${WS}(?:[Oo]sób|[Oo]fiar|[Kk]obiet)${WS}(?:[Dd]oznających${WS})?[Pp]rzemocy(?:${WS}(?:[Dd]omowej|w${WS}[Rr]odzinie))?${PRISON_TOWN})`;
/** Zdanie względne z pobytem albo osadzeniem w tym miejscu („, w którym od marca przebywa”, „, gdzie jest osadzony”). */
const REL_INTRO = `${SP0},${SP0}(?:w${WS}(?:którym|której)|gdzie|do${WS}(?:którego|której))${WS}`;
/** Pobyt, osadzenie albo przyjęcie w tym miejscu, w obu szykach („jest osadzony”, „osadzony jest”, „trafił”, „przyjęto”). */
const REL_STAY_VERB = `(?:przebywa|przebywał|przebywała|mieszka|mieszkał|mieszkała|odbywa|odbywał|odbywała|trafił|trafiła|przyjęto|skierowano|osadzono|umieszczono|(?:jest|był|była|został|została)${WS}(?:(?:obecnie|nadal|tymczasowo)${WS})?(?:osadzon|umieszczon|aresztowan|przyjęt|skierowan)(?:y|a)|(?:osadzon|umieszczon|aresztowan|przyjęt|skierowan)(?:y|a)${WS}(?:jest|był|była|został|została))${NLA}`;
const REL_STAY = `${REL_INTRO}(?:(?:sam|sama|obecnie|nadal|wciąż|już|teraz|${SINCE})${WS}){0,3}${REL_STAY_VERB}`;
/** Osoba: z tytułem, maska osoby, krewny albo „sam”; para imię–nazwisko osobno, tylko z imieniem ze słownika. */
const REL_PERSON = `${NLB}(?:(?:Pan|Pani|Pana)${WS}[${UP}]|${PERSON_MASK_SRC}|(?:(?:jego|jej|ich|mój|moja|mojego|mojej)${WS}[${LO}]{3,}|syn|córka|wnuk|wnuczka|brat|siostra|mąż|żona|ojciec|matka|partner|partnerka|konkubent|konkubina|sam|sama)${NLA})`;
/** Osoba w zdaniu względnym po czasowniku („, w którym przebywa Pan X”). */
const RE_REL_STAY_PERSON = new RegExp(`^${REL_STAY}[^,.;!?\\n]{0,60}?${REL_PERSON}`);
/** Osoba przed czasownikiem („, w którym Pan X przebywa od marca”). */
const RE_REL_STAY_PF = new RegExp(
  `^${REL_INTRO}[^,.;!?\\n]{0,10}?${REL_PERSON}[^,.;!?\\n]{0,60}?${NLB}${REL_STAY_VERB}`,
);
/** „, w którym sam przebywał”: podmiot zdania głównego był tam sam. */
const RE_REL_STAY_SELF = new RegExp(
  `^${SP0},${SP0}(?:w${WS}(?:którym|której)|gdzie)${WS}(?:[${LO}]+${WS}){0,2}?(?:sam|sama)${NLA}`,
);
/** Czasownik pobytu gdziekolwiek w zdaniu względnym (dla pary imię–nazwisko bez tytułu). */
const RE_REL_STAY_ANY = new RegExp(`^${REL_INTRO}[^,.;!?\\n]{0,80}?${NLB}${REL_STAY_VERB}`);
const RE_REL_PAIR = new RegExp(`${NLB}([${UP}][${LO}]+)${SP8}[${UP}][${LO}]+`, 'g');
/** Praca albo czynność służbowa w zdaniu względnym („skierowano Pana X do pracy w dziale ewidencji”). */
const RE_REL_WORK = new RegExp(
  `${NLB}(?:do${WS}pracy|zatrudnion${L}|służbow${L}|delegacj${L}|komisj${L}|wizyt${L}|kontrol${L}|inspekcj${L}|lustracj${L})${NLA}`,
  'i',
);
/**
 * Pobyt osoby w zdaniu względnym po nazwie miejsca. Wizyta, kontrola i praca w tym zdaniu („w którym przebywał
 * z wizytą wiceminister X”, „gdzie przebywał Pan X w ramach kontroli NIK”) to obecność służbowa, jak przy innych
 * zdarzeniach pobytu (officialStay, RE_VISIT_MARK).
 */
const relStayPerson = (w: string, o: number, m: string): boolean => {
  const after = w.slice(o + m.length, o + m.length + 200);
  const rel = /^[ \t]*,[^,.;!?\n]*/.exec(after)?.[0] ?? '';
  if (RE_STAY_VISIT_AFTER.test(rel) || RE_VISIT_MARK.test(rel) || RE_REL_WORK.test(rel))
    return false;
  if (RE_REL_STAY_PERSON.test(after) || RE_REL_STAY_SELF.test(after) || RE_REL_STAY_PF.test(after))
    return true;
  if (!RE_REL_STAY_ANY.test(after)) return false;
  // para bez tytułu tylko z imieniem ze słownika („Komisja Sejmowa” nie)
  for (const p of rel.matchAll(RE_REL_PAIR))
    if (isFirstNameLike(p[1]) || isFirstNameGenitive(p[1])) return true;
  return false;
};
/** Odwołanie do miejsca nazwanego wcześniej („w tym domu dziecka”, „w tej placówce”, „w tym zakładzie”). */
const REF_PLACE = `w${WS}(?:tym|tej|tamtym|tamtej)${WS}(?:domu${WS}dziecka|zakładzie${WS}karnym|areszcie(?:${WS}śledczym)?|więzieniu|rodzinie${WS}zastępczej|pieczy(?:${WS}zastępczej)?|zakładzie${WS}poprawczym|ośrodku|placówce|hostelu|schronisku|mieszkaniu${WS}chronionym|zakładzie)${NLA}`;
const RE_REF_PLACE_SENSITIVE = new RegExp(
  `^w${WS}(?:tym|tej|tamtym|tamtej)${WS}(?:domu${WS}dziecka|zakładzie${WS}karnym|areszcie|więzieniu|rodzinie${WS}zastępczej|pieczy|zakładzie${WS}poprawczym)`,
);
/** Miejsce wrażliwe nazwane wcześniej w zdaniu albo tuż przed nim (zakład karny, areszt, piecza, schronienie). */
const RE_SENSITIVE_PLACE_BEFORE = new RegExp(
  `${NLB}(?:${cap('zakład')}${L}${WS}${cap('karn')}${L}|${cap('zakład')}${L}${WS}${cap('poprawcz')}${L}|${cap('areszt')}${L}|więzie${L}|${cap('dom')}${L}${WS}${cap('dzieck')}${L}|${cap('piecz')}${L}|${cap('rodzin')}${L}${WS}${cap('zastępcz')}${L}|${cap('placówk')}${L}${WS}${cap('opiekuńczo')}|przemoc${L}|MOW|ZK|AŚ)${NLA}`,
);
/** Zwykłe „jest/był/była” przed odwołaniem do miejsca (bez czasownika pobytu). */
const RE_COPULA_BEFORE = new RegExp(`${NLB}(?:jest|był|była)${SPN}(?:[${LO}]{1,12}${SP8}){0,2}$`);
/** Znak pobytu przy łączniku: okres po miejscu albo przysłówek trwania przed nim („od 2023 r.”, „nadal”, „obecnie”). */
const RE_STAY_SPAN_AFTER = new RegExp(
  `^${WS}(?:od|przez|do${WS}(?:dziś|teraz|chwili)|w${WS}latach|już|nadal|obecnie|wciąż|${SINCE})${NLA}`,
);
const RE_STAY_ADV_BEFORE = new RegExp(
  `${NLB}(?:obecnie|nadal|wciąż|już|tymczasowo|czasowo|ponownie)${SP8}(?:(?:jest|był|była)${SP8})?(?:[${LO}]{1,12}${SP8})?$`,
);
/** „była w tym domu dziecka” to pobyt tylko ze znakiem trwania; wycieczka i wizyta („na wycieczce”, „z wizytą”) nie. */
function copulaStay(w: string, o: number, m: string): boolean {
  const before = lookBack(w, o, 40);
  if (!RE_COPULA_BEFORE.test(before)) return true;
  return (
    RE_STAY_ADV_BEFORE.test(before) ||
    RE_STAY_SPAN_AFTER.test(w.slice(o + m.length, o + m.length + 40))
  );
}
const refPlaceSensitive = (w: string, o: number, m: string): boolean =>
  RE_REF_PLACE_SENSITIVE.test(m) || RE_SENSITIVE_PLACE_BEFORE.test(lookBack(w, o, 300));

const EVENTS_SRC: AnchoredEvent[] = [
  // procedura „Niebieskie Karty” wszczęta albo prowadzona wobec konkretnej rodziny („w związku z czym
  // wszczęto procedurę Niebieskiej Karty”, „wobec którego od lutego prowadzona jest procedura”, „jest
  // objęta procedurą NK”); bezosobowy czasownik dokonany wskazuje zdarzenie sam, liczebnik i przepis nie
  ev(
    `(?:${alt('wszczęto', 'wszczęta', 'wszczęty', 'wszczął', 'wszczęła', 'wszczęli', 'wszczęły', 'założono', 'założona', 'założył', 'założyła', 'założyli', 'prowadzona', 'prowadzono', 'objęty', 'objęta', 'objęci', 'objęte', 'objęto', 'objętej', 'objętego', 'objętą', 'objętym', 'zakończono', 'zakończył', 'zakończyła', 'zakończyli', 'zamknięto', 'zamknął', 'zamknęła', 'zgłoszono', 'zgłosił', 'zgłosiła', 'uruchomiono', 'uruchomiła', 'uruchomił', 'realizowana', 'realizowano')}|${cap('toczy')}${WS}się|toczyła${WS}się)${NK_GAP}(?:${WS}(?:do|w${WS}ramach))?${WS}${cap('procedur')}(?:ę|a|ą|y|ze)${WS}${NK_NAME}`,
    { self: true, proper: true, noTopic: true, reject: nkCount },
  ),
  // sama karta założona albo sporządzona wobec rodziny („Założono Niebieską Kartę”, „sporządziła
  // Niebieską Kartę – A”): biernik po czasowniku dokonanym, jak procedura wyżej
  ev(
    `(?:${alt('wszczęto', 'wszczęła', 'wszczął', 'założono', 'założyła', 'założył', 'założyli', 'sporządzono', 'sporządziła', 'sporządził', 'sporządzili')})${NK_GAP}${WS}(?:[„"«]${SP0})?${cap('niebieską')}${WS}${cap('kartę')}(?:${SP0}[”"»])?(?:${SP0}[–-]${SP0}[A-D]${NLA})?`,
    { self: true, proper: true, noTopic: true, reject: nkCount },
  ),
  // formularz karty wypełniony albo sporządzony wobec osoby („W stosunku do Pana X wypełniono formularz
  // Niebieska Karta – A”, „Dzielnicowy wypełnił formularz „Niebieska Karta – A””) i formularz wskazujący
  // rodzinę („formularz Niebieska Karta – A dotyczący rodziny Państwa Lisów”); sam druk („Formularz
  // „NIEBIESKA KARTA – A” wypełnia funkcjonariusz”) zostaje
  ev(
    `(?:${alt('wypełniono', 'wypełnił', 'wypełniła', 'wypełnili', 'sporządzono', 'sporządził', 'sporządziła', 'sporządzili', 'założono', 'przekazano', 'przekazał', 'przekazała')})${NK_GAP}${WS}${cap('formularz')}(?:a|em)?${WS}${NK_FORM}`,
    { proper: true, noTopic: true, reject: nkCount },
  ),
  ev(
    `${cap('formularz')}(?:a|em)?${WS}${NK_FORM}(?=${WS}dotycząc${L}${WS}(?:rodziny|[Pp]an|[Pp]aństw|[${UP}]))`,
    { self: true, proper: true, noTopic: true, reject: nkCount },
  ),
  // formularz przed czasownikiem wypełnienia z osobą po nim („Formularz „Niebieska Karta – A” został
  // wypełniony wobec Pana X”, „… wypełniono 12 marca wobec Pana X”), lustrzanie do szyku odwrotnego
  ev(
    `${cap('formularz')}${WS}${NK_FORM}(?=${WS}(?:(?:został|zostało|była|było|jest)${WS})?(?:${alt('wypełniony', 'wypełniono', 'sporządzony', 'sporządzono', 'przekazany', 'przekazano', 'założony', 'założono')})(?:${WS}[^\\s.,;:!?]{1,20}){0,3}?${WS}(?:wobec|w${WS}stosunku${WS}do|dla)${WS}(?:[Pp]an|[Pp]aństw|${PERSON_MASK_SRC}|niego|niej|nich|rodziny|jego|jej|[${UP}][${LO}]+${WS}[${UP}]))`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: nkCount,
    },
  ),
  // drugi człon po przeczeniu („NK nie została założona wobec Pana X, ale została założona wobec jego żony”):
  // przeczenie kończy się na spójniku przeciwstawnym, a dalej jest zdarzenie wobec innej osoby
  ev(
    `(?<=${NLB}(?:ale|lecz|natomiast|jednak)${SP8}(?:(?:już|obecnie|nadal|za${SP8}to)${SP8})?)(?:(?:została|zostało|został|była|było|jest)${WS}(?:${NK_DONE}|prowadzon(?:a|e|y))|toczy${WS}się|toczyła${WS}się)(?=${WS}(?:wobec|w${WS}stosunku${WS}do|dla|u)${NLA})`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => !RE_NK_IN_SENTENCE.test(sentenceBefore(w, o)) || nkCount(w, o, m),
    },
  ),
  // osoba albo rodzina w procedurze („Rodzina Lisów jest w procedurze Niebieskiej Karty od 2024 r.”)
  ev(
    `(?<=${NLB}(?:${COPULA}|są|byli|były|pozostają)${SPN}(?:(?:obecnie|nadal|wciąż|już|ponownie)${SP8}){0,2})w${WS}procedurze${WS}${NK_NAME}`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: (w, o, m) => nkCount(w, o, m) || thingHead(w, o) || condAfter(w, o, m),
    },
  ),
  // nazwa przed czasownikiem dokonanym w stronie biernej („Niebieska Karta została założona”, „Procedura
  // Niebieskiej Karty została wszczęta wobec niego”): zdarzenie wobec rodziny, cała fraza pod maską
  ev(`${NK_NOM}${NK_GAP}${WS}${NK_DONE}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: nkCount,
  }),
  // z osobą między nazwą a czasownikiem („Niebieska Karta wobec Pana Nowaka została wszczęta”): zakryta
  // sama nazwa procedury, osoba zostaje dla przebiegu osób
  ev(
    `${NK_NOM}(?=(?:${WS}[^\\s.,;:!?]{1,30}){1,6}${WS}(?:została|zostało|został|była)${WS}${NK_DONE}${NLA})`,
    {
      self: true,
      proper: true,
      noTopic: true,
      // „Niebieska Karta nie została założona”: przeczenie mówi, że karty nie ma
      reject: (w, o, m) =>
        nkCount(w, o, m) || RE_NEG_DONE_AFTER.test(w.slice(o + m.length, o + m.length + 200)),
    },
  ),
  // rzeczownik zdarzenia („zgłoszenie do procedury NK”, „wszczęcie procedury Niebieskiej Karty wobec
  // Jana”) tylko przy osobie: „Wszczęcie procedury NK nie wymaga zgody osoby” to zasada
  ev(
    `(?:${alt('wszczęcie', 'wszczęcia', 'wszczęciu', 'założenie', 'założenia', 'objęcie', 'objęcia', 'zgłoszenie', 'zgłoszenia', 'włączenie')})(?:${WS}(?:do|w${WS}ramach))?${WS}procedur(?:y|ę|ą|a)${WS}${NK_NAME}`,
    {
      proper: true,
      reject: (_w, _o, m) => RE_NK_COUNT.test(m),
      accept: (_s, w, o) => RE_NOTE_MASK.test(lookBack(w, o, 200)),
    },
  ),
  // imiesłów przed nazwą w każdym przypadku („wobec niej założona NK”, „ma założoną Niebieską Kartę”,
  // „prowadzona jest od maja br. procedura”): przy osobie w członie albo w wierszu z osobą
  ev(
    `(?:${alt('wszczęta', 'wszczętą', 'założona', 'założoną', 'prowadzona', 'prowadzoną', 'sporządzona', 'sporządzoną')})${NK_GAP}${WS}(?:${cap('procedur')}(?:ę|a|ą|y)${WS})?${NK_NAME}`,
    {
      proper: true,
      noTopic: true,
      reject: nkCount,
      accept: (_s, w, o, m) => personLine(w, o, m) || RE_NK_HAVE.test(lookBack(w, o, 20)),
    },
  ),
  // u krewnego albo osoby („u żony od 02.2025 procedura Niebieskie Karty”) i komórka w wierszu z osobą
  ev(
    `(?<=${NLB}u${SP8}(?:${NK_KIN_GEN}|niej|niego|nich|rodziny|(?:Pana|Pani)${SP8}(?:${PERSON_MASK_SRC}|[${UP}][${LO}]+))${SP8}(?:${SINCE}${SP8})?)${NK_NOM}`,
    {
      self: true,
      proper: true,
      reject: nkCount,
    },
  ),
  // sam skrót „NK” w komórce bywa inicjałami osoby („| psycholog | Natalia Kot | NK |”), więc w wierszu
  // tylko z „procedura” albo pełną nazwą
  ev(NK_NOM, {
    self: true,
    proper: true,
    reject: (w, o, m) => !personLine(w, o, m) || nkCount(w, o, m) || /^NK$/.test(m.trim()),
  }),
  // rola ustawowa po łączniku przy osobie („mama jest w niej osobą doznającą przemocy”); definicja
  // i pouczenie („Osoba doznająca przemocy może…”, „…, gdy…”) zostają
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:(?:w${SP8}(?:niej|nim|tej${SP8}procedurze|procedurze)|obecnie|nadal|także|też|również)${SP8}){0,2})osob(?:ą|a)${WS}(?:doznając(?:ą|a)${WS}przemocy|stosując(?:ą|a)${WS}przemoc)(?:${WS}(?:domowej|domową|w${WS}rodzinie))?`,
    {
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) || condAfter(w, o, m),
    },
  ),
  // przemoc wobec osoby czasownikiem albo rolą („doznaje przemocy ze strony męża”, „jest ofiarą przemocy
  // domowej”) i udział sprawcy w programie dla osób stosujących przemoc; definicja, przepis i warunek zostają
  ev(
    `(?:${alt('doznaje', 'doznawał', 'doznawała', 'doznał', 'doznała', 'doznaję', 'doznawałam', 'doznałam')})${WS}przemocy(?:${WS}(?:domowej|fizycznej|psychicznej|ekonomicznej|seksualnej))?(?:${WS}(?:i|oraz)${WS}(?:fizycznej|psychicznej|ekonomicznej|seksualnej))?(?:${WS}ze${WS}strony${WS}[${LO}]{3,})?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        condAfter(w, o, m) ||
        negatedNear(w, o) ||
        thingHead(w, o),
    },
  ),
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:(?:obecnie|nadal|także|też|również)${SP8})?)ofiarą${WS}przemocy(?:${WS}(?:domowej|fizycznej|psychicznej|ekonomicznej|seksualnej|w${WS}rodzinie))?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        condAfter(w, o, m) ||
        thingHead(w, o),
    },
  ),
  ev(
    `(?<=${NLB}(?:${alt('uczestniczy', 'uczestniczył', 'uczestniczyła', 'ukończył', 'ukończyła', 'rozpoczął', 'rozpoczęła')}|(?:${alt('bierze', 'brał', 'brała', 'wziął', 'wzięła')})${SP8}udział)${SP8})(?:w${WS})?program(?:ie|u)?${WS}korekcyjno-edukacyjn(?:ym|y|ego)(?:${WS}dla${WS}osób${WS}stosujących${WS}przemoc(?:${WS}(?:domową|w${WS}rodzinie))?)?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        condAfter(w, o, m) || negatedNear(w, o) || thingHead(w, o) || officialStay(w, o, m),
    },
  ),
  // miejsce pobytu osoby doznającej przemocy („przebywa w hostelu dla osób doznających przemocy”,
  // komórka „obecnie w hostelu…” w wierszu z osobą): tylko z czasownikiem pobytu albo w wierszu z osobą.
  // Praca, skierowanie do pracy, wywiad i wizyta w takim miejscu („pracuje w hostelu…”, „była w ośrodku…
  // z wizytą”, „Kurator przebywała w ośrodku…”) to obecność służbowa, a nie pobyt osoby
  // pobyt osoby w zdaniu względnym po nazwie zakładu, placówki pieczy albo schronienia („Zakład Karny
  // w Rawiczu, w którym przebywa Pan X”, „Ośrodek dla ofiar przemocy, w którym od stycznia przebywa Pani X”):
  // zakryta nazwa miejsca, bo zdanie względne mówi, że osoba tam jest; wizyta w miejscu zostaje jawna
  ev(`${FACILITY_ANY}(?=${REL_INTRO})`, {
    self: true,
    proper: true,
    noTopic: true,
    accept: (_s, w, o, m) => relStayPerson(w, o, m),
    reject: (w, o, m) => !relStayPerson(w, o, m),
  }),
  // pobyt z odwołaniem do miejsca nazwanego wcześniej („Jej córka przebywa w tym domu dziecka od 2023 r.”);
  // ogólne „w tym ośrodku” tylko przy miejscu pieczy, schronienia albo zakładzie karnym w zdaniu lub tuż przed nim
  ev(
    `(?<=${NLB}(?:${alt('przebywa', 'przebywał', 'przebywała', 'mieszka', 'mieszkał', 'mieszkała', 'jest', 'był', 'była', 'pozostaje', 'pozostawał', 'pozostawała')})${SPN}(?:${STAY_GAP}${SP8}){0,2})${REF_PLACE}`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: (w, o, m) =>
        !refPlaceSensitive(w, o, m) ||
        !copulaStay(w, o, m) ||
        thingHead(w, o) ||
        negatedNear(w, o) ||
        fosterCount(w, o, m) ||
        officialStay(w, o, m),
    },
  ),
  ev(`${SHELTER}`, {
    proper: true,
    noTopic: true,
    accept: (_s, w, o, m) => personLine(w, o, m),
    reject: (w, o, m) =>
      !personLine(w, o, m) || thingHead(w, o) || RE_FOSTER_COUNT.test(lookBack(w, o, 60)),
  }),
  ev(`(?<=${NLB}${STAY_VERB}${SPN}(?:${STAY_GAP}${SP8}){0,3})${SHELTER}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: (w, o, m) =>
      thingHead(w, o) || RE_FOSTER_COUNT.test(lookBack(w, o, 60)) || officialStay(w, o, m),
  }),
  // kuratela nad częściowo ubezwłasnowolnionym, lustrzanie do opiekuna prawnego („kuratorem ustanowiono
  // jego siostrę”, „kuratorem jest córka”): tylko przy ubezwłasnowolnieniu w tym zdaniu albo poprzednim,
  // więc przed zakryciem samego ubezwłasnowolnienia; kurator sądowy w dozorze i kurator rodzinny zostają
  ev(
    `${cap('kuratorem')}${WS}(?:(?:dla${WS}(?:niego|niej)|jego|jej)${WS})?(?:ustanowiono|ustanowił|ustanowiła|został(?:a)?${WS}ustanowion(?:y|a)|jest|był|była|został|została|pozostaje)(?:${WS}(?:(?:jego|jej)${WS})?(?:${CURATOR_KIN}))?`,
    { self: true, noTopic: true, reject: (w, o, m) => !incapacityNear(w, o, m) },
  ),
  // kurator podmiotu jako osoby ubezwłasnowolnionej („Pan X ma kuratora dla osoby częściowo
  // ubezwłasnowolnionej”): czasownik posiadania wskazuje osobę, „dla osoby” nie jest tu osobą ogólną
  ev(
    `(?<=${NLB}(?:${alt('ma', 'miał', 'miała', 'posiada', 'posiadał', 'posiadała')})${SP8}(?:(?:ustanowionego|sądowego)${SP8})?)kuratora(?:${WS}dla)?${WS}osoby${WS}(?:(?:całkowicie|częściowo)${WS})?ubezwłasnowolnionej(?:${WS}(?:całkowicie|częściowo))?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => negatedNear(w, o) || condAfter(w, o, m) || thingHead(w, o),
    },
  ),
  // ubezwłasnowolnienie jako stan osoby („jest osobą częściowo ubezwłasnowolnioną”, „została
  // ubezwłasnowolniona całkowicie”); w punkcie notatki z postanowieniem i sygnaturą wskazuje osobę sam
  ev(
    `(?:(?:całkowicie|częściowo)${WS})?${cap('ubezwłasnowolnion')}(?:y|a|ego|ej|emu|ym|ą)(?:${WS}(?:całkowicie|częściowo))?`,
    {
      reject: (w, o) => genericOsoba(w, o),
      // „postan.” kończy zdanie w podziale na zdania, więc sygnatura i sąd liczą się też tuż za frazą
      accept: (s, w, o, m) =>
        RE_RULING.test(s) || RE_RULING.test(w.slice(o, o + m.length + 60)) || personRow(w, o),
    },
  ),
  // żądanie albo orzeczenie wobec osoby nazwanej zaraz po rzeczowniku („ubezwłasnowolnienie całkowite
  // mojego ojca”, „o ograniczenie władzy rodzicielskiej Krystiana Gąsiora”); sam tytuł pisma i przepis zostają,
  // tak samo zasada z gołym krewnym („Ograniczenie władzy rodzicielskiej ojca następuje, gdy…”)
  ev(
    `(?:${cap('ubezwłasnowolnieni')}(?:e|a|u|em)(?:${WS}(?:całkowite|częściowe|całkowitego|częściowego|całkowitym|częściowym))?|(?:${cap('ograniczeni')}|${cap('pozbawieni')}|${cap('zawieszeni')})(?:e|a|u|em)${WS}(?:(?:mu|jej|im)${WS})?władzy${WS}rodzicielskiej)(?=${GEN_PERSON})`,
    {
      self: true,
      reject: (w, o, m) => RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)),
    },
  ),
  // orzeczenie o władzy rodzicielskiej czasownikiem dokonanym („Matce biologicznej ograniczono władzę
  // rodzicielską”, „pozbawił go władzy rodzicielskiej”): zdarzenie w sprawie, jak wszczęcie procedury;
  // liczebnik („ograniczono władzę 45 rodzicom”) i bezokolicznik w przepisie („sąd może ograniczyć”) zostają
  ev(
    `(?:${alt('ograniczono', 'pozbawiono', 'zawieszono', 'ograniczył', 'ograniczyła', 'pozbawił', 'pozbawiła', 'zawiesił', 'zawiesiła')})${WS}(?:(?:mu|jej|im|go|ją|ich)${WS})?(?:pełni${WS})?${PARENTAL}`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        parentalCount(w, o, m) ||
        negatedNear(w, o),
    },
  ),
  // osoba w celowniku albo bierniku między czasownikiem a władzą („Sąd ograniczył Pani Katarzynie Bąk władzę
  // rodzicielską”, „pozbawił Panią Edytę Kruk władzy rodzicielskiej”): czasownik i władza pod osobnymi
  // maskami, osoba zostaje dla przebiegu osób
  // (najpierw władza: po zakryciu czasownika wzorzec z czasownikiem w lookbehindzie już nie trafia)
  ev(`(?<=${NLB}(?:${PARENT_VERB})${SP8}${PARENT_PERSON_LB}${SP8}(?:pełni${SP8})?)${PARENTAL}`, {
    self: true,
    noTopic: true,
    reject: (w, o, m) =>
      RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
      parentalCount(w, o, m) ||
      negatedNear(w, o),
  }),
  ev(
    `(?:${PARENT_VERB})(?=${WS}${PARENT_PERSON}${WS}(?:pełni${WS})?(?:${PARENTAL}|${escapeRe(SENSITIVE_MASK)}))`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 120)) ||
        parentalCount(w, o, m),
    },
  ),
  // „ma ograniczoną władzę rodzicielską”, „ma ograniczone prawa rodzicielskie”: stan osoby po czasowniku posiadania
  ev(
    `(?<=${NLB}(?:${alt('ma', 'miał', 'miała', 'mają', 'mieli', 'miały')})${SP8})(?:ograniczon|zawieszon)(?:ą${WS}władzę${WS}rodzicielską|e${WS}prawa${WS}rodzicielskie)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        parentalCount(w, o, m) ||
        condAfter(w, o, m),
    },
  ),
  // stan władzy jako pole druku albo dopowiedzenie przy osobie („Władza rodzicielska: ograniczona”,
  // „Pan X – władza rodzicielska zawieszona”); „Władza rodzicielska zawieszona może zostać przywrócona” to przepis
  ev(
    `${cap('władza')}${WS}rodzicielska${SP0}(?::${SP0}|[–-]${SP0}|${WS})(?:ograniczon|zawieszon|odebran)(?:a|y)`,
    {
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        parentalCount(w, o, m) ||
        condAfter(w, o, m),
      accept: (_s, w, o, m) =>
        /^[ \t]*(?:[-•*][ \t]*)?[Ww]ładza[ \t]+rodzicielska[ \t]*:/.test(lineAt(w, o, m.length)) ||
        personLine(w, o, m),
    },
  ),
  // imiesłów i brak władzy przy osobie („matka – Klaudia Mazurek, pozbawiona władzy rodzicielskiej”,
  // „nie ma władzy rodzicielskiej”); „Rodzic pozbawiony władzy rodzicielskiej nie może…” to przepis
  ev(
    `(?:(?:${cap('ograniczon')}|${cap('pozbawion')}|${cap('zawieszon')})(?:y|a|ego|ej|ym|ą|i|e)|${cap('ograniczeni')}|${cap('pozbawieni')}|${cap('zawieszeni')})${WS}(?:we?${WS})?(?:władzy${WS}rodzicielskiej|praw${WS}rodzicielskich)`,
    {
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        parentalCount(w, o, m) ||
        negatedNear(w, o),
    },
  ),
  ev(
    `${cap('nie')}${WS}(?:ma|miał|miała|posiada|posiadał|posiadała)${WS}(?:pełni${WS})?władzy${WS}rodzicielskiej`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) || condAfter(w, o, m),
    },
  ),
  // opieka prawna nad dorosłym po łączniku („Ania jest jego opiekunem prawnym”, „pełni funkcję opiekuna
  // prawnego matki”, „sprawuje opiekę prawną nad bratem”): tylko z dorosłym podopiecznym albo zakrytym
  // ubezwłasnowolnieniem w zdaniu
  ev(`(?<=${NLB}(?:${COPULA})${SPN}(?:${GUARD_BE_ADV}${SP8}){0,2})${GUARD_INS}`, {
    self: true,
    noTopic: true,
    reject: (w, o, m) => guardianNotAdult(w, o, m, true),
  }),
  ev(
    `(?<=${NLB}(?:${cap('pełni')}(?:ł|ła)?|${cap('sprawuj')}(?:e|ował|owała))${SP8})(?:funkcj[eę]${WS}opiekuna${WS}prawnego|opiekę${WS}prawną)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => guardianNotAdult(w, o, m, true),
    },
  ),
  // szyk odwrotny i zdanie względne („Opiekunem prawnym Pana Nowaka jest jego córka”, „której opiekunem
  // prawnym jest syn Adam”): łącznik za frazą, znak dorosłości po niej albo przed „której”
  ev(
    `${cap('opiekun')}(?:em|ką)${WS}prawn(?:ym|ą)(?=[^.,;:!?\\n]{0,80}?${NLB}(?:jest|był|była|został|została|pozostaje)${NLA})`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => guardianNoAdultSign(w, o, m, false),
    },
  ),
  // dopowiedzenie z tytułem podopiecznego („Pan Adam Kowal – opiekun prawny Pani Marii Kowal – …”)
  // warunek za frazą („…, jeżeli taki został ustanowiony”, „o ile…”) nie mówi, że opiekun jest
  ev(
    `(?:${cap('opiekun')}(?:a|owi|em)?${WS}prawn(?:y|ego|emu|ym)|${cap('opiekunk')}(?:a|i|ę|ą)${WS}prawn(?:a|ej|ą))(?=${WS}[Pp]an(?:a|i)${WS}[${UP}])`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => minorNear(w, o, m) || condAfter(w, o, m),
    },
  ),
  // podopieczny w podmiocie („Pan Stefan Kozieł ma ustanowionego opiekuna prawnego”, „posiada opiekuna
  // prawnego w osobie córki”)
  ev(
    `(?<=${NLB}(?:${alt('ma', 'miał', 'miała', 'posiada', 'posiadał', 'posiadała')})${SP8}(?:ustanowion(?:ego|ą)${SP8})?)opiekun(?:a|kę)${WS}prawn(?:ego|ą)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => guardianNoAdultSign(w, o, m, true) || negatedNear(w, o),
    },
  ),
  // podopieczny z tytułem w podmiocie reprezentowany przez opiekuna („Pan Henryk Sowa, reprezentowany przez
  // opiekuna prawnego Panią Beatę Sowę”): tytuł podopiecznego to znak dorosłości
  ev(
    `(?<=${NLB}reprezentowan(?:y|a|ego|ej|ym|ą)${SP8}przez${SP8})opiekun(?:a|kę)${WS}prawn(?:ego|ą)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        minorNear(w, o, m) || condAfter(w, o, m) || !RE_ADULT_SUBJECT.test(sentenceBefore(w, o)),
    },
  ),
  // dorosły potomek albo małżonek jako opiekun przed frazą („złożyła jego córka, będąca opiekunem prawnym”):
  // dziecko nie bywa opiekunem prawnym, więc podopieczny jest dorosły
  ev(
    `(?<=${NLB}(?:syn|córka|wnuk|wnuczka|mąż|żona|zięć|synowa)(?:[ \\t]{0,4},[ \\t]{0,4}|${SP8})(?:będąc(?:a|y)|pełniąc(?:a|y)${SP8}funkcję)${SP8})opiekun(?:em|ką|a)${WS}prawn(?:ym|ą|ego)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => minorNear(w, o, m) || condAfter(w, o, m),
    },
  ),
  // funkcja opiekuna wobec dorosłego krewnego po frazie („odmówiła objęcia funkcji opiekuna prawnego swojego ojca”)
  ev(`(?<=${NLB}funkcj(?:i|ę|a)${SP8})opiekuna${WS}prawnego`, {
    self: true,
    noTopic: true,
    reject: (w, o, m) =>
      !RE_ADULT_WARD.test(w.slice(o + m.length, o + m.length + 60)) ||
      minorNear(w, o, m) ||
      condAfter(w, o, m),
  }),
  // pole druku z dorosłym potomkiem albo małżonkiem jako opiekunem („Opiekun prawny: Pani Beata Sowa (córka)”)
  ev(
    `(?<=(?:^|\\n)[ \\t]{0,8})(?:${cap('opiekun')}|${cap('opiekunka')})${WS}prawn(?:y|a)(?=${SP0}:[^\\n]{0,80}\\(${SP0}(?:syn|córka|wnuk|wnuczka|mąż|żona|zięć|synowa)${SP0}\\))`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => minorNear(w, o, m),
    },
  ),
  // ustanowienie opiekuna prawnego przez sąd („ustanowiono opiekuna prawnego dla Jana Nowaka”, „na opiekuna
  // prawnego ustanowiono wnuka”): orzeczenie w sprawie dorosłego, dziecko i osoba ogólna zostają jawne
  ev(
    `(?:${alt('ustanowiono', 'ustanowił', 'ustanowiła')})${WS}(?:(?:mu|jej)${WS})?opiekun(?:a|em|kę|ką)${WS}prawn(?:ego|ym|ą)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        guardianNotAdult(w, o, m, false) || nkCount(w, o, m) || negatedNear(w, o),
    },
  ),
  // podopieczny z tytułem przed opiekunem („Sąd ustanowił dla Pani Heleny Kot opiekuna prawnego”): tytuł
  // to znak dorosłości, zakryty sam opiekun, osoba zostaje
  ev(
    `(?<=${NLB}(?:${alt('ustanowiono', 'ustanowił', 'ustanowiła')})${SP8}dla${SP8}${PARENT_PERSON_LB}${SP8})opiekun(?:a|kę)${WS}prawn(?:ego|ą)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => minorNear(w, o, m),
    },
  ),
  // „Pan Edward Lis jest pod opieką prawną syna”: tylko z dorosłym podopiecznym (tytuł w podmiocie, dorosły krewny)
  ev(
    `(?<=${NLB}(?:${COPULA}|pozostawał|pozostawała)${SPN}(?:(?:obecnie|nadal|wciąż|już|${SINCE})${SP8}){0,2})pod${WS}opieką${WS}prawną`,
    {
      self: true,
      noTopic: true,
      // po frazie stoi opiekun („syna”), a nie podopieczny: liczy się tytuł albo dorosły krewny w podmiocie
      reject: (w, o, m) =>
        minorNear(w, o, m) || !RE_ADULT_SUBJECT.test(sentenceBefore(w, o)) || condAfter(w, o, m),
    },
  ),
  // opiekun w nawiasie po osobie z tytułem („Pani Jadwiga Pietrzak (opiekun prawny: syn Tomasz Pietrzak)”)
  ev(
    `(?<=${NLB}(?:Pan|Pani)${SP8}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?(?:${SP8}[${UP}][${LO}]{1,20}(?:-[${UP}][${LO}]{1,20})?){0,2}${SP0}\\(${SP0})(?:${cap('opiekun')}|${cap('opiekunka')})${WS}prawn(?:y|a)(?=${SP0}:)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => minorNear(w, o, m),
    },
  ),
  // szyk odwrotny: po frazie stoi opiekun („wnuka, Pana …”), a nie podopieczny, więc liczy się tylko dziecko w zdaniu
  ev(`${cap('na')}${WS}opiekun(?:a|kę)${WS}prawn(?:ego|ą)${WS}ustanowiono`, {
    self: true,
    noTopic: true,
    reject: (w, o, m) => minorNear(w, o, m),
  }),
  ev(`${cap('ustanowieni')}(?:e|a|u|em)${WS}opiekuna${WS}prawnego(?=(?:${WS}dla)?${GEN_PERSON})`, {
    self: true,
    reject: (w, o, m) =>
      guardianNotAdult(w, o, m, false) ||
      RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)),
  }),
  // piecza zastępcza wobec konkretnego dziecka: miejsce po czasowniku zakryte, czasownik zostaje
  ev(`(?<=${NLB}${FOSTER_VERB}${SPN}(?:${FOSTER_OBJ}${SP8}){0,3})${FOSTER_PLACE}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: (w, o, m) => fosterRule(w, o, m) || officialStay(w, o, m),
  }),
  // łącznik w liczbie pojedynczej przy dziecku („Hania jest od 1.09.2025 w rodzinie zastępczej zawodowej”);
  // podmiot ogólny („Dziecko jest w pieczy do czasu…”) i warunek zostają
  ev(
    `(?<=${NLB}(?:${alt('jest', 'był', 'była', 'było')})${SPN}(?:${FOSTER_OBJ}${SP8}){0,3})${FOSTER_PLACE}`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: (w, o, m) =>
        fosterRule(w, o, m) ||
        officialStay(w, o, m) ||
        RE_GENERIC_CHILD_HEAD.test(clauseHead(w, o)) ||
        condAfter(w, o, m) ||
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)),
    },
  ),
  // komórka wiersza z osobą („| syn | – | od 2024 r. w rodzinie zastępczej spokrewnionej |”)
  ev(`(?<=[|;][ \\t]{0,4}(?:${SINCE}${SP8})?)${FOSTER_PLACE}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: (w, o, m) => !personRow(w, o) && !nameRow(w, o, m),
  }),
  // karalność jako cała komórka w wierszu z osobą („| Jan Kowal | karany, dozór kuratora |”, „Jan Kowal;karany za kradzież 2020;brak”)
  ev(
    `(?<=(?:^|[|;\\n])[ \\t]{0,4})(?:${cap('karan')}|${cap('skazan')}|${cap('notowan')})(?:y|a)(?![${LETTER}])[^|;\\n]{0,80}?(?=[ \\t]{0,8}(?:[|;]|\\r?\\n|$))`,
    {
      self: true,
      proper: true,
      noTopic: true,
      citations: true,
      reject: (w, o, m) => !personRow(w, o) && !nameRow(w, o, m),
    },
  ),
  ev(`(?<=${NLB}${FOSTER_VERB_ANCHORED}${SPN}(?:${FOSTER_OBJ}${SP8}){0,3})${FOSTER_PLACE}`, {
    proper: true,
    noTopic: true,
    reject: (w, o, m) => fosterRule(w, o, m) || officialStay(w, o, m),
    accept: (sentence) => RE_FOSTER_PERSON.test(sentence),
  }),
  // osoba w roli rodziny zastępczej („pełni funkcję rodziny zastępczej”, „jest rodziną zastępczą spokrewnioną”)
  // imiesłów przed miejscem („umieszczony jest w Domu Dziecka nr 2”, „małoletniej …, umieszczonej
  // w pieczy zastępczej”) i rzeczownik („o umieszczeniu małoletniego w zawodowej rodzinie zastępczej”):
  // przy osobie albo w postanowieniu w konkretnej sprawie; zasada („Umieszczenie dziecka w pieczy następuje…”) zostaje
  ev(
    `(?<=${NLB}${cap('umieszczon')}(?:y|a|e|ego|ej|ym|ą|i)${SPN}(?:(?:jest|został|została|zostało|był|była|było|obecnie|nadal|${SINCE})${SP8}){0,2})${FOSTER_PLACE}`,
    {
      proper: true,
      noTopic: true,
      reject: (w, o, m) =>
        fosterRule(w, o, m) || RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)),
      accept: (sentence, w, o, m) => RE_FOSTER_PERSON.test(sentence) || personLine(w, o, m),
    },
  ),
  ev(
    `${cap('umieszczeni')}(?:e|a|u|em)${WS}(?:(?:małoletni(?:ego|ej|ch)|nieletni(?:ego|ej)|dziecka|dzieci|syna|córki|wnuka|wnuczki|chłopca|dziewczynki|go|jej|ich|rodzeństwa)${WS})?(?:(?:${PERSON_MASK_SRC})${SP0}(?:,${SP0})?)?${FOSTER_PLACE}`,
    {
      proper: true,
      noTopic: true,
      reject: (w, o, m) =>
        fosterRule(w, o, m) ||
        RE_REQUEST_BEFORE.test(lookBack(w, o, 30)) ||
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)),
      accept: (sentence, w, o, m) =>
        RE_RULING.test(sentence) ||
        RE_RULING.test(lineAt(w, o, m.length)) ||
        RE_FOSTER_PERSON.test(sentence),
    },
  ),
  ev(
    `(?<=${NLB}(?:${cap('pełni')}(?:ł|ła)?(?:${SP8}wraz${SP8}ze?${SP8}[${LO}]{3,15})?${SP8}funkcj[eę]|${cap('tworz')}(?:y|ył|yła)|(?:${COPULA}))${SPN})(?:rodziny${WS}zastępczej|rodziną${WS}zastępczą)(?:${WS}(?:zawodow|niezawodow|spokrewnion|specjalistyczn)(?:ej|ą))?`,
    // zawodowa rodzina zastępcza to praca na umowie z powiatem, a nie fakt o dziecku: zakryta tylko
    // z podopiecznym wskazanym zaraz po frazie („dla wnuczki Zuzanny”, „dla małoletniego”)
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        fosterCount(w, o, m) ||
        (/(?<!nie)zawodow/.test(m) &&
          !RE_FOSTER_FOR.test(w.slice(o + m.length, o + m.length + 30))),
    },
  ),
  // środek wychowawczy zastosowany wobec wskazanego nieletniego („Sąd zastosował wobec Kacpra Lisa środek
  // wychowawczy w postaci nadzoru kuratora”); katalog z ustawy („Sąd może zastosować środki wychowawcze”) zostaje
  ev(
    `${cap('środ')}(?:ek|ki|ka)${WS}wychowawcz(?:y|e|ego)(?:${WS}w${WS}postaci(?:${WS}[${LO}]{2,}){1,3})?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) => {
        const s = `${sentenceBefore(w, o)} ${restOfSentence(w, o + m.length)}`;
        return (
          !(RE_IMPOSED.test(sentenceBefore(w, o)) && RE_JUVENILE_PERSON.test(s)) ||
          penalCount(w, o, m) ||
          condAfter(w, o, m)
        );
      },
    },
  ),
  // rola rodziny zastępczej po „jako” przy dziecku wskazanym w zdaniu („wychowuje wnuka Kacpra jako
  // rodzina zastępcza spokrewniona”); sama praca w tej roli bez podopiecznego zostaje
  ev(
    `(?<=${NLB}jako${SP8})(?:(?:zawodow|niezawodow|spokrewnion)(?:a|ą)${WS})?rodzin(?:a|ą)${WS}zastępcz(?:a|ą)(?:${WS}(?:zawodow|niezawodow|spokrewnion|specjalistyczn)(?:a|ą))?`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        fosterCount(w, o, m) ||
        condAfter(w, o, m) ||
        !RE_FOSTER_WARD.test(`${sentenceBefore(w, o)} ${restOfSentence(w, o + m.length)}`),
    },
  ),
  // komórka „piecza zastępcza” w wierszu tabeli z osobą (zakryty PESEL albo data urodzenia)
  // także zaznaczona opcja druku z osobą („[X] inny: rodzina zastępcza zawodowa”) i cała komórka
  // relacji obok komórki z osobą („| [IMIĘ I NAZWISKO] | rodzina zastępcza | …”)
  ev(
    `${cap('piecza')}${WS}zastępcza|${cap('rodzina')}${WS}zastępcza(?:${WS}(?:zawodowa|niezawodowa|spokrewniona))?`,
    {
      self: true,
      reject: (w, o, m) =>
        !personRow(w, o) && !checkedOption(w, o) && !personCell(w, o, m) && !birthItem(w, o),
    },
  ),
  // karalność jako orzeczenie o osobie („był w przeszłości karany za znęcanie się nad rodziną”, „został
  // prawomocnie skazany za jazdę…”, „uprzednio karany”): łącznik, przysłówek uprzedniości albo czyn po „za”;
  // zaprzeczenie („nie był karany”) i bezokolicznik w wymaganiu („nie może być skazany”) zostają
  // także „jest osobą (wielokrotnie) karaną” i współrzędne „był notowany i karany”
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:${KAR_TIME}${SP8})?)(?:(?:${cap('notowan')}(?:y|a)${WS}(?:i|oraz)${WS})?(?:(?:${KAR_ADV})${WS}){0,2}${KARAN}${KARAN_TAIL}|osobą${WS}(?:(?:${KAR_ADV})${WS}){0,2}(?:karaną|skazaną)(?:${WS}${CZYN})?)`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_NEG_COPULA.test(lookBack(w, o, 40)) || thingHead(w, o) || notCriminal(w, o, m),
    },
  ),
  ev(
    `(?:(?:${KAR_ADV})${WS}){1,2}${KARAN}${KARAN_TAIL}|${cap('karan')}(?:y|a)${WS}${CZYN}(?:${WS}na${WS}${KARA})?|${cap('skazan')}(?:y|a)${WS}(?:prawomocnym${WS})?(?:wyrokiem|${CZYN})`,
    {
      citations: true,
      reject: (w, o, m) =>
        RE_NEG_COPULA.test(lookBack(w, o, 40)) ||
        /(?:^|[^\p{L}])(?:nie|być)[ \t]+$/iu.test(lookBack(w, o, 12)) ||
        thingHead(w, o) ||
        notCriminal(w, o, m),
    },
  ),
  // notowanie za czyn („w KSIP notowana za wykroczenia z art. 119 kw”): imiesłów osoby w liczbie pojedynczej
  ev(
    `${cap('notowan')}(?:y|a)(?:${WS}(?:przez${WS}(?:[Pp]olicję|KMP|KPP|KWP|dzielnicowego)|w${WS}(?:KSIP|[Pp]olicji)))?${WS}${CZYN}`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_NEG_COPULA.test(lookBack(w, o, 40)) ||
        /(?:^|[^\p{L}])nie[ \t]+$/iu.test(lookBack(w, o, 12)) ||
        thingHead(w, o) ||
        notCriminal(w, o, m),
    },
  ),
  // notowanie po łączniku bez czynu („Pan X jest notowany przez Policję”, „58 razy był notowany w KSIP”)
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:(?:${KAR_ADV})${SP8}){0,2})${cap('notowan')}(?:y|a)${WS}(?:przez${WS}(?:[Pp]olicję|KMP|KPP|KWP|dzielnicowego)|w${WS}(?:KSIP|[Pp]olicji|kartotece${WS}[Pp]olicji))`,
    {
      self: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_NEG_COPULA.test(lookBack(w, o, 40)) ||
        thingHead(w, o) ||
        notCriminal(w, o, m) ||
        condAfter(w, o, m),
    },
  ),
  // warunkowe przedterminowe zwolnienie w imiesłowie przy osobie („został warunkowo przedterminowo
  // zwolniony z odbycia reszty kary”); przepis („…może zostać warunkowo zwolniony”) zostaje. Samo „warunkowo
  // zwolniony” bez „przedterminowo” tylko z karą po nim albo z zakładem karnym lub aresztem przed nim
  // („warunkowo zwolniony z opłaty skarbowej”, „z obowiązku zapłaty kary umownej” zostają). Data między
  // imiesłowem a zakładem albo karą („zwolniony z dniem 5 maja 2024 r. z Zakładu Karnego…”) idzie pod tę samą maskę
  ev(
    `(?<=${NLB}(?:${alt('został', 'została', 'zostałem', 'zostałam')})${SP8}(?:(?:już|ponownie|wcześniej)${SP8})?)(?:warunkowo${WS}(?:przedterminowo${WS})?|przedterminowo${WS})zwolnion(?:y|a)(?:(?:${WS}${RELEASE_DATE})?${WS}(?:${PAROLE_KARA}|(?=(?:z|ze)${WS})${PRISON}${PRISON_TOWN}|(?:z|ze)${WS}[Jj]ednostki${WS}[Pp]enitencjarnej${NLA}${PRISON_TOWN}))?`,
    {
      self: true,
      noTopic: true,
      citations: true,
      reject: (w, o, m) =>
        !paroleRelease(w, o, m) ||
        thingHead(w, o) ||
        condAfter(w, o, m) ||
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        negatedNear(w, o),
    },
  ),
  // kara z konkretnym wymiarem w każdym przypadku i szyku („kara 1 roku pozbawienia wolności
  // z warunkowym zawieszeniem”, „kara pozbawienia wolności 10 miesięcy”) i sam wymiar z zawieszeniem
  // („10 mies. pozbawienia wolności w zawieszeniu na 2 lata”): w postanowieniu albo wyroku w konkretnej
  // sprawie (sygnatura, sąd), w wierszu z osobą albo przy osobie; granica z kodeksu zostaje
  // odbywanie kary przez osobę („od sierpnia odbywa karę pozbawienia wolności”, „odsiaduje karę”); nazwa
  // zakładu po frazie zostaje, a „osób odbywających karę” to grupa
  ev(
    // „odbywa wyrok”, „odsiaduje wyrok 3 lat”: wyrok w tej roli to kara, z wymiarem pod tą samą maską
    `(?:${SERVE_VERB})${WS}(?:(?:już|obecnie|teraz|tam|nadal|wciąż)${WS}){0,2}(?:${KARA_ANY}|(?:karę|wyrok)(?:${WS}(?:dożywotniego${WS})?(?:pozbawienia${WS}wolności|ograniczenia${WS}wolności|aresztu|więzienia|\\d{1,2}${WS}(?:lat|lata|roku|miesięcy|miesiące)(?:${WS}i${WS}\\d{1,2}${WS}(?:miesięcy|miesiące))?(?:${WS}pozbawienia${WS}wolności)?))?)(?:${WS}${CZYN})?`,
    // cytat przepisu przy wymiarze („za rozbój, tj. za przestępstwo z art. 280 § 1 Kodeksu karnego”) nie
    // czyni zdania przepisem, także w członie „gdzie odbywał karę” po nazwie zakładu
    {
      self: true,
      proper: true,
      citations: true,
      reject: thingHead,
      accept: (_s, w, o) => personRow(w, o),
    },
  ),
  // wymiar po frazie odbywania kary (wyżej) zostaje w jednej masce z czasownikiem
  ev(`${KARA_ANY}(?:${WS}${CZYN})?`, {
    citations: true,
    noTopic: true,
    reject: penaltyRule,
    accept: (s, w, o, m) => caseRuling(s, w, o, m) || personRow(w, o),
  }),
  ev(TERM_SUSP, {
    citations: true,
    noTopic: true,
    reject: penaltyRule,
    accept: (s, w, o, m) => caseRuling(s, w, o, m) || personRow(w, o),
  }),
  // okres odbywania kary przy osobie („w latach 2009–2012, w okresie odbywania kary pozbawienia wolności”,
  // „opuścił Zakład Karny po odbyciu kary”)
  // Grupa tuż przed okolicznikiem („pomaga osobom w okresie odbywania kary”), zdanie podrzędne bez własnej
  // osoby po mówcy („Pani X wyjaśniła, że w okresie odbywania kary świadczenie jest zawieszane”) i możliwość
  // z przepisu („…jest możliwe po odbyciu połowy kary”) to zasada albo grupa, a nie fakt o osobie
  ev(
    `(?:(?:w|we)${WS}(?:okresie|czasie|trakcie)${WS}odbywania|w${WS}(?:celu|ramach)${WS}(?:odbycia|odbywania|wykonania)|${cap('po')}${WS}odbyciu)${WS}(?:(?:całej|połowy|reszty)${WS})?kary(?:${WS}(?:zastępczej|pozbawienia${WS}wolności|ograniczenia${WS}wolności|aresztu))?`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: (w, o, m) =>
        thingHead(w, o) ||
        RE_GROUP_BEFORE.test(lookBack(w, o, 30)) ||
        reportedRule(w, o, m) ||
        RE_POSSIBLE_BEFORE.test(clauseHead(w, o)),
      accept: (_s, w, o) => personRow(w, o),
    },
  ),
  // warunkowe przedterminowe zwolnienie osoby („uzyskał warunkowe przedterminowe zwolnienie”, „wniosek
  // o warunkowe przedterminowe zwolnienie Pana X”, „ubiega się o…”): ujawnia odbywanie kary pozbawienia
  // wolności. Przesłanki z kodeksu („…jest możliwe po odbyciu połowy kary”) i liczba mnoga zostają
  ev(
    `(?<=${NLB}(?:${alt('uzyskał', 'uzyskała', 'otrzymał', 'otrzymała', 'dostał', 'dostała')}|(?:ubiega|ubiegał|ubiegała|stara|starał|starała)${SP8}się${SP8}o|(?:wniósł|wniosła|wnosi)${SP8}o)${SP8})${PAROLE_FULL}`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: (w, o, m) =>
        RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
        condAfter(w, o, m) ||
        thingHead(w, o),
    },
  ),
  ev(PAROLE_FULL, {
    citations: true,
    noTopic: true,
    // „w sprawie warunkowego przedterminowego zwolnienia” bez osoby po frazie to temat rozmowy, nie wniosek osoby;
    // dopełnienie czasownika przepisu („Kodeks karny wykonawczy przewiduje warunkowe…”) to instytucja prawa
    reject: (w, o, m) =>
      lawProvides(w, o, m) ||
      RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) ||
      condAfter(w, o, m) ||
      reportedRule(w, o, m) ||
      penalCount(w, o, m) ||
      (/(?:^|[^\p{L}])w[ \t]+sprawie[ \t]+$/u.test(lookBack(w, o, 14)) &&
        !RE_OWNER_AFTER_PAROLE.test(w.slice(o + m.length, o + m.length + 30))),
  }),
  // pobyt w więzieniu po czasowniku osoby („przebywa obecnie w zakładzie karnym”, „napisał z więzienia
  // list”): zakryte miejsce razem z oddziałem zewnętrznym, czasownik zostaje. Po „zwolniony” bez oddziału:
  // zwolnienia z zakładu mają osobną regułę
  ev(
    `(?<=${NLB}(?:${PRISON_VERB})${SPN}(?:(?:${PRISON_ADV})${SP8}){0,2})(?:(?<!${NLB}[Zz]wolnion[ya]${SPN}(?:(?:${PRISON_ADV})${SP8}){0,2})${PRISON}${PRISON_BRANCH}|${PRISON})`,
    {
      self: true,
      proper: true,
      noTopic: true,
      accept: (_s, w, o) => personRow(w, o),
      reject: notInmate,
    },
  ),
  // wyjście z zakładu („opuścił w dniu 14 września br. Zakład Karny w Barczewie”, „opuścił ZK Barczewo”)
  ev(
    `(?<=${NLB}(?:${LEAVE_VERB})${SPN}(?:(?:${PRISON_ADV}|w${SP8}dniu${SP8}\\d{1,2}${SP8}[${LO}]{3,12}(?:${SP8}(?:br\\.|\\d{4}${SP8}r\\.))?|${SINCE})${SP8}){0,2})${PRISON_ACC}`,
    {
      self: true,
      proper: true,
      noTopic: true,
      citations: true,
      accept: (_s, w, o, m) => personLine(w, o, m),
      reject: notInmate,
    },
  ),
  // dozór albo nadzór kuratora nad osobą w liczbie pojedynczej („pozostaje obecnie pod dozorem kuratora
  // sądowego”, „jest objęty dozorem kuratora”); przepis („Dozór kuratora może być orzeczony…”) zostaje
  ev(
    `(?<=${NLB}(?:${COPULA}|pozostawał|pozostawała)${SPN}(?:(?:obecnie|nadal|wciąż|już|ponownie|${SINCE})${SP8}){0,2})(?:pod|objęt(?:y|a))${WS}(?:dozorem${WS}(?:kuratora|kuratorskim|policji|Policji|elektronicznym)|nadzorem${WS}kuratora)(?:${WS}(?:sądowego|zawodowego|społecznego|rodzinnego))?`,
    { self: true, noTopic: true, citations: true, reject: thingHead },
  ),
  // dozór po czasowniku posiadania („ma dozór kuratora do 2025 r.”, „ma dozór elektroniczny”)
  ev(
    `(?<=${NLB}(?:${alt('ma', 'miał', 'miała')})${SP8}(?:(?:orzeczony|sądowy|obecnie|nadal|też|także)${SP8})?)dozór${WS}(?:elektroniczny|kuratorski|kuratora(?:${WS}(?:sądowego|zawodowego|społecznego|rodzinnego))?|[Pp]olicji)`,
    {
      self: true,
      noTopic: true,
      citations: true,
      reject: (w, o, m) => thingHead(w, o) || condAfter(w, o, m) || penalCount(w, o, m),
    },
  ),
  // areszt tymczasowy i osadzenie w polu „Uwagi” druku z osobą albo w dopowiedzeniu przy osobie
  // („Uwagi: przywieziony z aresztu, tymczasowo aresztowany”, „Jan Kowal, osadzony w …”)
  // dopowiedzenie w przypadku zależnym też („z podopiecznym Janem Nowakiem, osadzonym od 2022 r.”)
  ev(
    `${cap('tymczasowo')}${WS}aresztowan(?:y|a|ego|ej|ym|ą)|${cap('osadzon')}(?:y|a|ego|ej|ym|ą)`,
    {
      self: true,
      noTopic: true,
      reject: (w, o) =>
        !(
          RE_REMARKS_FIELD.test(lineAt(w, o).slice(0, 200)) ||
          RE_APPOSITION_BEFORE.test(lookBack(w, o, 40))
        ) || notInmate(w, o, ''),
    },
  ),
  // osadzenie i areszt bez nazwy zakładu, też z odwołaniem do zakładu nazwanego wcześniej („Dariusz Kowalczyk
  // jest osadzony od lipca 2024”, „jej mąż jest tam osadzony”, „był w nim osadzony”, „jest tymczasowo aresztowany”)
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:(?:obecnie|nadal|wciąż|już|ponownie|tymczasowo|od${SP8}\\d{1,2}${SP8}[${LO}]{3,12}|sam|sama)${SP8}){0,2})(?:(?:tam|w${SP8}(?:nim|niej))${SP8})?(?:osadzon(?:y|a)|(?:tymczasowo${WS})?aresztowan(?:y|a))`,
    { self: true, noTopic: true, reject: notInmate },
  ),
  // wyrok za czyn przy osobie („(wyrok za kradzież z włamaniem)”, „dozór kuratora po wyroku za jazdę po alkoholu”)
  ev(
    `(?:${cap('dozór')}${WS}kuratora(?:${WS}sądowego)?${WS})?(?:po${WS})?${cap('wyrok')}(?:u|iem)?${WS}${CZYN}`,
    { citations: true, accept: (_s, w, o) => personRow(w, o) },
  ),
  // sentencja wyroku karnego: uznanie winy, wymiar kary i środek karny wobec oskarżonego
  ev(
    `${cap('uznaj')}(?:e|ę)${WS}(?:(?:oskarżon|obwinion)${L}${WS})?za${WS}winn(?:ego|ą|ym|ych)(?:${WS}(?:popełnienia|dokonania)(?:${WS}(?:zarzucanego|zarzucanych|opisanego|opisanych))?(?:${WS}(?:mu|jej|im))?(?:${WS}(?:czynu|czynów|przestępstwa|przestępstw|wykroczenia|wykroczeń)))?`,
    {
      self: true,
      citations: true,
    },
  ),
  // wymiar kary wobec osoby: z adresatem przy czasowniku („wymierza mu karę”, „wymierzył oskarżonemu”)
  // czasownik wskazuje osobę sam; bez adresata („sąd wymierzył karę 3 lat … z naruszeniem art. 53 k.k.”
  // w komentarzu do orzecznictwa) potrzebna jest osoba w zdaniu, jak przy innych zdarzeniach
  ev(
    `(?<=${NLB}${cap('wymierz')}(?:a|ył|yła|ono)${SP8}(?:mu|jej|im|oskarżon[${LO}]{0,4}|obwinion[${LO}]{0,4})${SP8})${PENALTY_IMPOSED}`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: penaltyRule,
    },
  ),
  ev(`(?<=${NLB}${cap('wymierz')}(?:a|ył|yła|ono)${SP8})${PENALTY_IMPOSED}`, {
    citations: true,
    noTopic: true,
    reject: penaltyRule,
  }),
  ev(
    `${cap('zakaz')}(?:u)?${WS}(?:kontaktowania${WS}się|zbliżania${WS}się|kontaktu|przebywania)${WS}(?:z|ze|do|w)${WS}(?:pokrzywdzon${L}|niej|niego|nich|małoletni${L}|dzieckiem|dziećmi|żoną|mężem|matką|ojcem|byłą${WS}żoną|byłym${WS}mężem)`,
    {
      citations: true,
      reject: (w, o) =>
        !RE_IMPOSED.test(
          lookBack(w, o, 160)
            .split(/[.!?]\s|\n/)
            .pop() ?? '',
        ),
    },
  ),
  // środek karny albo obowiązek probacyjny z katalogu kodeksu (art. 39 i 72 kk) nałożony na osobę:
  // rozstrzygnięcie w zdaniu, wiersz z osobą i sygnaturą karną („Kd 21/26;…;zakaz zbliżania się…”),
  // etykieta „obowiązki:” albo „środki karne:” w piśmie o osobie, wyrok w konkretnej sprawie w zdaniu;
  // możliwość z kodeksu („Sąd może orzec zakaz prowadzenia pojazdów”) zostaje
  ev(PENAL_MEASURE, {
    self: true,
    citations: true,
    noTopic: true,
    reject: (w, o, m) =>
      !penalImposed(w, o, m) ||
      penalCount(w, o, m) ||
      condAfter(w, o, m) ||
      RE_WORK_RULE_AFTER.test(w.slice(o + m.length, o + m.length + 60)),
  }),
  // nakaz opuszczenia lokalu wobec osoby w celowniku („a mężowi, postanowieniem Sądu…, nakazano opuszczenie
  // wspólnie zajmowanego mieszkania”)
  ev(
    `(?<=${NLB}${cap('nakaza')}(?:no|ł|ła|li)${SP8}(?:(?:mu|jej|im)${SP8})?)opuszczeni(?:e|a)${WS}(?:wspólnie${WS}zajmowanego${WS})?(?:lokalu|mieszkania|domu)(?:${WS}(?:mieszkalnego|zajmowanego(?:${WS}wspólnie)?${WS}z${WS}pokrzywdzon${L}))?`,
    { self: true, noTopic: true, reject: (w, o) => !RE_DATIVE_PERSON.test(sentenceBefore(w, o)) },
  ),
  // opis czynu osoby („znęcał się fizycznie i psychicznie nad…”); „kto znęca się” to przepis
  ev(
    `(?:${alt('znęcał', 'znęcała', 'znęca', 'znęcali')})${WS}się(?:${WS}(?:fizycznie|psychicznie|ekonomicznie|seksualnie))?(?:${WS}(?:i|oraz|lub)${WS}(?:fizycznie|psychicznie|ekonomicznie|seksualnie))?`,
    { self: true, citations: true },
  ),
  // ukaranie mandatem („mandat karny kredytowany w wysokości 1500 zł przyjął”)
  ev(
    `${cap('mandat')}(?:u|em|ie)?${WS}karn(?:y|ego|ym)(?:${WS}(?:kredytowan|gotówkow|zaoczn)${L})?`,
    {
      citations: true,
      reject: thingHead,
      accept: (sentence, w, o) => RE_FINE_TAKEN.test(sentence) || personRow(w, o),
    },
  ),
  // postępowanie karne albo w sprawie nieletniego wobec osoby („Uczeń jest objęty postępowaniem przed
  // Sądem Rejonowym…, III Wydział Rodzinny i Nieletnich”)
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN})objęt(?:y|a)${WS}postępowaniem(?:${WS}(?:karnym|przygotowawczym)|(?!${WS}[${LO}]{3,}ym${NLA}))(?=[^.;\\n]{0,90}(?:karn|przygotowawcz|[Nn]ieletni|demoralizacj|czyn${WS}karaln))`,
    {
      self: true,
      citations: true,
      noTopic: true,
      reject: thingHead,
    },
  ),
  // wyznanie po łączniku albo zaraz po osobie („jest wyznania greckokatolickiego”, „matka wyznania prawosławnego”)
  ev(
    `(?<=${NLB}(?:${COPULA}|są|byli|były|${alt('jesteśmy', 'jesteście', 'byliśmy', 'byłyśmy')}|${alt(...REL_PERSON_NOUN.split('|'))})(?:${SP8}(?:rodziną|osobą|osobami))?${SPN})wyznania${WS}(?:${REL_ADJ_GEN})`,
    { self: true, noTopic: true, reject: thingHead },
  ),
  // wyznanie jako orzecznik („jest osobą głęboko wierzącą, praktykującą katoliczką”, „rodzina to Świadkowie Jehowy”)
  ev(
    `(?<=${NLB}(?:${COPULA}|są|byli|były|to)${SPN})(?:osobą${WS}(?:(?:głęboko|bardzo|silnie)${WS})?(?:wierzącą|religijną|niewierzącą|niereligijną|bezwyznaniową)(?:${SP0},${WS}(?:(?:praktykującą|niepraktykującą|wierzącą)${WS})?(?:${REL_NOUN_INS}))?|(?:(?:praktykując|niepraktykując|wierząc|gorliw)(?:ą|ym)${WS})?(?:${REL_NOUN_INS}))`,
    { self: true, proper: true, noTopic: true, reject: thingHead },
  ),
  // praktyka religijna osoby: powód wyznaniowy z nazwą religii, rezygnacja z religii, udział w nabożeństwach
  ev(REL_REASON, { citations: true }),
  ev(
    `(?<=${NLB}(?:${alt(...REASON_VERB.split('|'))})(?:${SP8}[${LO}]{2,20}){0,2}${SP8})${REL_REASON}`,
    { self: true, noTopic: true, citations: true },
  ),
  ev(
    `(?:${alt('rezygnacja', 'rezygnacji', 'rezygnację', 'rezygnacją', 'zwolnienie', 'zwolnienia', 'zwolnieniu', 'wypisanie', 'wypisania')})(?:${WS}(?:syna|córki|dziecka|ucznia|uczennicy|go|jej))?${WS}z${WS}(?:lekcji|zajęć|nauki)${WS}religii`,
  ),
  ev(
    `nie${WS}(?:chodzi|uczęszcza|chodził|chodziła|uczęszczał|uczęszczała)${WS}na${WS}(?:religię|lekcje${WS}religii|katechezę)`,
    { self: true },
  ),
  ev(
    `${cap('udzia')}(?:ł|łu|łem)${WS}w${WS}(?:nabożeństw(?:ach|ie|a)|mszy(?:${WS}(?:świętej|św\\.))?|mszach(?:${WS}świętych)?|liturgii|praktykach${WS}religijnych|rekolekcjach)`,
    {
      accept: (_s, w, o) => lookBack(w, o, 200).includes(SENSITIVE_MASK),
    },
  ),
  // orientacja seksualna i tożsamość płciowa po łączniku
  ev(`(?<=${NLB}(?:${COPULA}|są)${SPN})(?:${ORIENT})`, {
    self: true,
    noTopic: true,
    reject: thingHead,
  }),
  ev(
    `${cap('orientacj')}(?:a|i|ę|ą)${WS}(?:seksualn(?:a|ej|ą)${WS})?(?:homoseksualn|biseksualn)${L}`,
  ),
  // przynależność do związku zawodowego albo partii („jest członkiem NSZZ „Solidarność””, „należy do ZNP”)
  ev(
    `(?<=${NLB}(?:${COPULA})${SPN}(?:(?:aktywnym|aktywną|szeregowym|szeregową)${SP8})?)(?:członki(?:em|nią)|członkiem)${WS}${UNION}`,
    { proper: true, reject: memberNot },
  ),
  // czasownik osoby w liczbie pojedynczej wskazuje osobę sam („należy do związku zawodowego przy zakładzie”)
  ev(`(?<=${NLB}${cap('należ')}(?:y|ał|ała|ę|ałem|ałam)${SP8})do${WS}${UNION}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: (w, o, m) => memberNot(w, o, m) || dutyNalezy(w, o, m),
    // „należy” bywa słowem powinności („należy złożyć”), ale z „do związku” to przynależność, a nie norma
    accept: () => true,
  }),
  // związek osób tej samej płci jako fakt o osobie („pozostaje od siedmiu lat w związku jednopłciowym”);
  // przepis i temat („Ustawa nie reguluje związków osób tej samej płci”) zostają
  ev(
    `(?<=${NLB}(?:${COPULA}|żyje|żył|żyła|mieszka|mieszkał|mieszkała)${SPN}(?:(?:obecnie|nadal|wciąż|od${SP8}[${LO}\\d]{1,16}${SP8}(?:lat|roku|r\\.)|${SINCE})${SP8}){0,2})w${WS}(?:(?:nieformalnym|stałym|wieloletnim)${WS})?związku${WS}(?:jednopłciowym|homoseksualnym|(?:partnerskim${WS})?osób${WS}tej${WS}samej${WS}płci|z${WS}osobą${WS}tej${WS}samej${WS}płci)`,
    { self: true, noTopic: true, reject: thingHead },
  ),
  // funkcja w związku zawodowym przy osobie: po łączniku, „jako” albo „pełni funkcję” („jest przewodniczącym
  // komisji zakładowej NSZZ „Solidarność””, „jako prezeska ogniska ZNP”), w dopowiedzeniu po osobie („Pani
  // [IMIĘ I NAZWISKO], członkini OZZL,”) i w wierszu z osobą; podpis w imieniu związku, adresat
  // („Do Komisji Zakładowej…”) i pismo od związku zostają
  ev(
    `(?<=${NLB}(?:${COPULA}|jako|${cap('pełni')}(?:ł|ła)?${SP8}funkcj[eę]|${cap('obejm')}(?:uje|ował|owała)${SP8}funkcj[eę])${SPN}(?:(?:aktywnym|aktywną|szeregowym|szeregową|obecnie|nadal|${SINCE})${SP8}){0,2})(?:${UNION_ROLE}|${cap('działacz')}(?:em|ką)${WS}związkow(?:ym|ą))`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: (w, o, m) => memberNot(w, o, m) || onBehalf(w, o, m),
    },
  ),
  ev(UNION_ROLE, {
    self: true,
    proper: true,
    reject: (w, o, m) =>
      memberNot(w, o, m) ||
      onBehalf(w, o, m) ||
      !(RE_APPOSITION_BEFORE.test(lookBack(w, o, 40)) || personLine(w, o, m)),
  }),
  // funkcja w jednostce związku w dopowiedzeniu po osobie, gdy nazwa związku stoi wcześniej w zdaniu („Pismo do
  // NSZZ „Solidarność” złożył Pan X, przewodniczący komisji zakładowej”)
  ev(`${UNION_FUNC}${WS}${UNION_UNIT}`, {
    self: true,
    proper: true,
    reject: (w, o, m) =>
      !unionOwnUnit(w, o, m) ||
      memberNot(w, o, m) ||
      onBehalf(w, o, m) ||
      !RE_APPOSITION_BEFORE.test(lookBack(w, o, 40)) ||
      !RE_UNION_IN_SENTENCE.test(sentenceBefore(w, o)),
  }),
  // członkostwo przez zdanie względne („zapomoga z zakładowej organizacji związkowej, której jest członkiem”)
  ev(
    `(?:${cap('zakładow')}(?:ej|a|ą)${WS})?${cap('organizacj')}(?:i|a|ą)${WS}związkow(?:ej|a|ą)(?:${WS}${UNION_X})?${SP0},?${WS}(?:w${WS})?której${WS}(?:jest|był|była|pozostaje)${WS}członki(?:em|nią)`,
    { self: true, proper: true },
  ),
  // przynależność z zaimkiem osoby („uwzględniono jego przynależność do Kościoła Adwentystów Dnia Siódmego”)
  ev(
    `(?<=${NLB}(?:jego|jej|swoją|swoja|swojej)${SP8})przynależnoś(?:ć|ci|cią)${WS}do${WS}(?:${REL_COMMUNITY}|${UNION})`,
    { self: true, proper: true, noTopic: true, reject: (_w, _o, m) => secularCommunity(m) },
  ),
  // przynależność i udział we wspólnocie wyznaniowej z nazwą przy osobie („należy do Kościoła
  // Ewangelicko-Metodystycznego”, „uczęszcza do zboru baptystów”, „uczestniczy w spotkaniach Kościoła…”);
  // adres („przy Kościele Mariackim”), podmiot prawny i miejsce spotkania („w salce parafii”) zostają
  ev(`(?<=${NLB}${cap('należ')}(?:y|ał|ała)${SP8})do${WS}${REL_COMMUNITY}`, {
    proper: true,
    noTopic: true,
    reject: (w, o, m) => thingHead(w, o) || notReligious(m),
  }),
  // pierwsza osoba („Należymy do Kościoła Zielonoświątkowego”) wskazuje autora pisma sama
  ev(`(?<=${NLB}${cap('należ')}(?:ę|ałem|ałam|ymy|eliśmy|ałyśmy)${SP8})do${WS}${REL_COMMUNITY}`, {
    self: true,
    proper: true,
    noTopic: true,
    reject: (_w, _o, m) => notReligious(m),
  }),
  ev(`(?<=${NLB}(?:jest|był|była|został|została)${SP8})członki(?:em|nią)${WS}${REL_COMMUNITY}`, {
    proper: true,
    noTopic: true,
    reject: (w, o, m) => thingHead(w, o) || notReligious(m),
  }),
  ev(
    `(?:${cap('uczęszcza')}(?:ł|ła)?|${cap('chodzi')}(?:ł|ła)?|${cap('uczestnicz')}(?:y|ył|yła))(?:${WS}${REL_ADV})?(?:${WS}(?:na|w)${WS}${REL_GATHER}(?:${WS}(?:do|w))?|${WS}(?:do|na|w))${WS}${REL_COMMUNITY}`,
    {
      self: true,
      proper: true,
      noTopic: true,
      reject: (w, o, m) => thingHead(w, o) || notReligious(m),
    },
  ),
  // wyznawca po „jako” („złożyła oświadczenie, że jako Świadek Jehowy nie zgadza się…”)
  ev(`(?<=${NLB}${cap('jako')}${SP8})(?:${REL_NOUN_NOM})`, {
    self: true,
    proper: true,
    noTopic: true,
  }),
];

/** Każde zdarzenie odrzuca też zdanie względne o grupie, podmiot ustawowy, pytanie, warunek i tytuł (patrz wyżej). */
const EVENTS: AnchoredEvent[] = EVENTS_SRC.map((e) => {
  const own = e.reject;
  return {
    ...e,
    reject: (w, o, m, st, mask) =>
      genericRelative(w, o) ||
      roleSubject(w, o) ||
      openClause(w, o, m) ||
      titleLine(w, o) ||
      (own?.(w, o, m, st, mask) ?? false),
  };
});

/**
 * Dalszy opis skazania w tym samym zdaniu, za wtrąceniem z sądem i sygnaturą („był uprzednio karany
 * wyrokiem Sądu Rejonowego…, sygn. akt…, za przestępstwo z art. 178a § 1 kk na karę grzywny”): czyn
 * i kara po zakrytej karalności też są daną o tej osobie.
 */
const TAIL_SPAN = 240;
const RE_TAIL = new RegExp(
  `${NLB}(?:za${WS}(?:przestępstw|wykroczeni|czyn)${L}(?:${WS}z${WS}art\\.${SP0}\\d+[a-z]?(?:${SP0}§${SP0}\\d+)?(?:${SP0}pkt${SP0}\\d+)?(?:${WS}${CODE})?)?|${SENTENCE_TAIL})(?![${LETTER}])`,
  'g',
);
/** Koniec zdania: kropka przed wielką literą albo nowym wierszem, średnik, koniec wiersza. */
const RE_SENTENCE_END = new RegExp(`\\.(?=[ \\t]+[${UP}]|[ \\t]*(?:\\r?\\n|$))|[;\\n!?]`);
function maskTails(text: string, mask: string): string {
  // Tekst składany z kawałków, a odcinek po masce kończy się na następnej masce: jedno przejście
  // po tekście, bez przepisywania całości przy każdym trafieniu.
  const parts: string[] = [];
  let last = 0;
  for (let at = text.indexOf(mask); at >= 0; at = text.indexOf(mask, last)) {
    const from = at + mask.length;
    let seg = text.slice(from, from + TAIL_SPAN);
    const end = seg.search(RE_SENTENCE_END);
    if (end >= 0) seg = seg.slice(0, end);
    const next = seg.indexOf(mask);
    if (next >= 0) seg = seg.slice(0, next);
    parts.push(text.slice(last, from), seg.replace(RE_TAIL, mask));
    last = from + seg.length;
  }
  parts.push(text.slice(last));
  return parts.join('');
}

/*
 * Pole karalności w druku albo notatce („Karalność: karany dwukrotnie, wyrokiem SR w Opolu z 2015 r.
 * za oszustwo”, „Uprzednio karany: wyrokiem SR w Gostyniu z 2009 r. za kradzież (art. 278 § 1 kk), …”,
 * „- wcześniej karany? Tak: 2019 wyrok nakazowy za posiadanie…, grzywna”): w wartości zakryte są
 * karalność, czyn, kara i recydywa, a sąd i rok zostają. Wartość musi mieć konkretny znak sprawy (rok,
 * sąd, sygnaturę albo wyrok); „niekarany”, „brak” i pusty druk zostają jawne. Wartość ciągnie się na
 * wiersze z głębokim wcięciem (druk z wyrównanymi kolumnami).
 */
const RECORD_LABEL = `(?:${cap('karalność')}|KARALNOŚĆ|${cap('uprzednia')}${SP8}karalność|(?:${cap('uprzednio')}|${cap('wcześniej')}|${cap('poprzednio')})${SP8}(?:karan|skazan)(?:y|a|y\\(a\\))|${cap('liczba')}${SP8}skazań|${cap('notowania')}(?:${SP8}(?:policyjne|w${SP8}KSIP))?|${cap('notowan')}(?:y|a|y\\(a\\))|NOTOWANIA|${cap('informacja')}${SP8}z${SP8}KRK)`;
const RE_RECORD_FIELD = new RegExp(
  `(^|\\n)([ \\t]{0,8}(?:[-•*][ \\t]{0,4})?${RECORD_LABEL}(?:[ \\t]{0,4}\\?[ \\t]{0,4}(?:tak|Tak|TAK)${NLA})?[ \\t]{0,4}(?::|[ \\t]{2,40}|[–-]))([^\\n]{1,400}(?:\\r?\\n[ \\t]{8,60}[^\\s][^\\n]{0,300}){0,3})`,
  'g',
);
const RE_RECORD_EMPTY =
  /^[ \t:–-]*(?:niekaran|nienotowan|brak|nie(?![\p{L}])|nie dotyczy|0(?!\d)|[–—-]|\.|_|$)/iu;
const RE_RECORD_CONCRETE =
  /\d{4}|(?:^|[^\p{L}])(?:S[RO]|Sąd\p{L}*|sygn|wyrok\p{L}*)(?![\p{L}])|\[ZNAK-SPRAWY\]/u;
const RE_RECORD_PIECE = new RegExp(
  `${NLB}(?:(?:${KARAN})(?:${WS}(?:${KAR_ADV}))*|(?:${cap('wyrok')}(?:iem)?${WS}(?:nakazow(?:y|ym)|łączn(?:y|ym)|zaoczn(?:y|ym))${WS})?${CZYN}(?:${SP0}\\([^()\\n]{1,60}\\))?|${cap('grzywn')}(?:a|ą|y)(?:${FINE_AMOUNT})?|${cap('recydyw')}(?:a|y|ie|ą)(?:${WS}z${WS}art\\.${SP0}\\d+[a-z]?(?:${SP0}§${SP0}\\d+)?${WS}${CODE})?|${KARA_ANY}|${TERM})(?![${LETTER}])`,
  'g',
);
/**
 * Odpowiedź twierdząca w rubryce („tak (art. 207 kk…)”, „karany”, „KARANY ZA ROZBÓJ”, „Notowany: tak, za…”)
 * albo wykaz czynów z rokiem pod „Notowania”: cała wartość to dana o osobie. Druk do wypełnienia z obiema
 * odpowiedziami („tak / nie”, „karany/niekarany”) zostaje jawny.
 */
const RE_RECORD_YES =
  /^[ \t:–-]*(?:tak(?![\p{L}])|(?:uprzednio[ \t]+|wcześniej[ \t]+)?(?:karan|skazan|notowan)\p{L}*)/iu;
const RE_RECORD_CHOICE =
  /(?:^|[^\p{L}])(?:tak|nie)[ \t]*\/[ \t]*(?:tak|nie)(?![\p{L}])|niekaran|nienotowan|\[[ \t]?\]|[☐□]/iu;
const RE_RECORD_NOTED_LABEL = /otowan/i;
/**
 * Wynik przeczący albo sama czynność sprawdzenia w rubryce „Notowania” („sprawdzono w KSIP 12.03.2025
 * – brak”, „KSIP 03.2025 – nie figuruje”, „zapytanie wysłane do KPP”, „sprawdzić w 2025 r.”): data
 * mówi o sprawdzeniu, a nie o notowaniu. Wykaz czynów z rokiem („2019 kradzież”) nie ma takiego znaku.
 */
const RE_RECORD_CHECK_ONLY =
  /(?:^|[^\p{L}])(?:brak|negatywn\p{L}*|nie[ \t]+figuruj\p{L}*|nie[ \t]+widniej\p{L}*|nie[ \t]+stwierdzon\p{L}*|bez[ \t]+wpis\p{L}*|sprawdz\p{L}*|weryfik\p{L}*|zapytani\p{L}*|wystąpi\p{L}*[ \t]+o|oczekuj\p{L}*|w[ \t]+toku)(?![\p{L}])/iu;
/** Zaprzeczenie albo wymaganie tuż przed wyrazem („nie może być skazany”, „nie był karany”): wymóg, nie fakt. */
const RE_RECORD_NEG_BEFORE = /(?:^|[^\p{L}])(?:nie|być|zostać)[ \t]+$/iu;
function maskRecordFields(text: string, mask: string): string {
  if (!/aralno|ARALNO|aran|ARAN|kazań|otowan|OTOWAN|KRK/.test(text)) return text;
  return text.replace(RE_RECORD_FIELD, (all: string, nl: string, label: string, value: string) => {
    if (RE_RECORD_EMPTY.test(value)) return all;
    if (RE_RECORD_CONCRETE.test(value)) {
      const masked = value.replace(RE_RECORD_PIECE, (p: string, ...args: unknown[]) => {
        const at = args[args.length - 2] as number;
        return RE_RECORD_NEG_BEFORE.test(value.slice(Math.max(0, at - 14), at)) ? p : mask;
      });
      if (masked !== value) return `${nl}${label}${masked}`;
    }
    if (
      RE_RECORD_CHOICE.test(value) ||
      !(
        RE_RECORD_YES.test(value) ||
        (RE_RECORD_NOTED_LABEL.test(label) &&
          /\d{4}/.test(value) &&
          !RE_RECORD_CHECK_ONLY.test(value))
      )
    )
      return all;
    // cała wartość pierwszego wiersza; dalsze wiersze z wcięciem idą przez wzorce czynu i kary
    const nlAt = value.search(/\r?\n/);
    const first = nlAt < 0 ? value : value.slice(0, nlAt);
    const lead = /^[ \t]*/.exec(first)?.[0] ?? '';
    let e = first.length;
    while (
      e > lead.length &&
      (first[e - 1] === ' ' || first[e - 1] === '\t' || first[e - 1] === '.')
    )
      e--;
    const tail = first.slice(e);
    const rest = nlAt < 0 ? '' : value.slice(nlAt).replace(RE_RECORD_PIECE, mask);
    return `${nl}${label}${lead}${mask}${tail}${rest}`;
  });
}

/**
 * Zakład karny albo areszt jako adres strony w jej danych („Adres do korespondencji: Areszt Śledczy
 * w Krakowie, ul. …”, „Adres do doręczeń:⏎Zakład Karny nr 1 w Strzelcach Opolskich”): pobyt osoby
 * w zakładzie, tak jak w prozie („przebywa w Zakładzie Karnym…”). Nazwa zakładu w nagłówku albo stopce
 * pisma (bez etykiety adresu strony) zostaje jawna. Miejscowość bywa już zakryta przebiegiem miejscowości.
 * Urzędowa nazwa bywa też w mianowniku bez przyimka („Areszt Śledczy Warszawa-Białołęka”): miejscowość
 * idzie wtedy pod maskę razem z nazwą, bo sama wskazuje zakład. Tak samo oddział zewnętrzny za nazwą,
 * także gdy sam zakład zakrył już przebieg pól („Miejsce pobytu: ZK Barczewo⏎Oddział Zewnętrzny w Hajnówce”).
 */
const PRISON_FIELD_TOWN = `(?:${WS}(?:w|we)${WS}(?:\\[MIEJSCOWOŚĆ\\]|${TOWN_W}${TOWN_TAIL})|[ \\t]{1,4}\\[MIEJSCOWOŚĆ\\](?:-${TOWN_W})?${NLA}|${PRISON_ABBR_TOWN})?`;
/** Oddział zewnętrzny w nazwie pisanej wersalikami, razem z miejscowością zakładu („… W BIAŁYMSTOKU ODDZIAŁ ZEWNĘTRZNY W HAJNÓWCE”). */
const TOWN_CAPS = `[${UP}]{3,}(?:-[${UP}]{3,})?`;
const PRISON_BRANCH_CAPS = `(?:(?:${WS}WE?${WS}|[ \\t]{1,4})(?!ODDZIAŁ)${TOWN_CAPS}(?:[ \\t]{1,4}(?!ODDZIAŁ)${TOWN_CAPS}){0,2})?(?:${BRANCH_SEP}|${WS}\\()${NLB}ODDZIAŁ${WS}ZEWNĘTRZNY${NLA}(?:(?:${WS}WE?${WS}|[ \\t]{1,4})(?:\\[MIEJSCOWOŚĆ\\]|${TOWN_CAPS}(?:[ \\t]{1,4}${TOWN_CAPS}(?=[ \\t]{0,4}(?:[,.;:)\\n[]|$)|[ \\t]{1,4}${TOWN_CAPS}[ \\t]{0,4}(?:[,.;:)\\n[]|$))){0,2}))?`;
const RE_PRISON_ADDR_FIELD = new RegExp(
  `((?:^|[\\n,;(])[ \\t]{0,8}${PERSON_ADDR_LABEL_SRC}[ \\t]{0,4}:[ \\t]{0,4}(?:\\r?\\n[ \\t]{0,8})?)(?:(?:(?:(?:[Zz]akład|ZAKŁAD)${WS}(?:[Kk]arny|KARNY)|(?:[Aa]reszt|ARESZT)${WS}(?:[Śś]ledczy|ŚLEDCZY))${NLA}${PRISON_NO}${PRISON_FIELD_TOWN}|(?:ZK|AŚ)${NLA}${PRISON_NO}(?:${PRISON_ABBR_TOWN}|${PRISON_FIELD_TOWN}))(?:${PRISON_BRANCH}|${PRISON_BRANCH_CAPS})?|\\[MIEJSCOWOŚĆ\\]${PRISON_BRANCH})`,
  'gu',
);
function maskPrisonAddressFields(text: string, mask: string): string {
  if (!/ZK|AŚ|karn|śledcz|OZ|zewnętrzn/iu.test(text)) return text;
  // Tylko pole strony (prisonFieldOfParty): ta sama etykieta podpisuje też adres samego zakładu.
  return text.replace(RE_PRISON_ADDR_FIELD, (all: string, label: string, ...rest: unknown[]) => {
    const at = rest[rest.length - 2] as number;
    return prisonFieldOfParty(text, at + label.search(/\p{L}/u)) ? `${label}${mask}` : all;
  });
}

/** Dwie sąsiednie maski danych szczególnych („[…] [DANE SZCZEGÓLNE]”) to jedna wzmianka. */
function mergeAdjacent(text: string, mask: string): string {
  if (!text.includes(mask)) return text; // wzorzec zaczyna się maską
  const M = escapeRe(mask);
  // Sąd i wyrok bez daty ani sygnatury między karalnością a czynem („został […] wyrokiem Sądu
  // Rejonowego w Sieradzu […]”) to wnętrze jednej wzmianki; kropka w dacie albo sygnaturze zostawia oba.
  return text.replace(
    new RegExp(
      `${M}(?:[ \\t]{1,4}(?:(?:prawomocnym|nieprawomocnym)[ \\t]{1,4})?wyrok(?:iem|u)?[ \\t]{1,4}[^.;:!?\\n[\\]]{0,100}?)?(?:[ \\t]{1,4}${M})+`,
      'g',
    ),
    mask,
  );
}

const countOf = (text: string, mask: string): number => text.split(mask).length - 1;

export function passSensitive(ctx: RedactCtx): void {
  if (!ctx.on('DANE-SZCZEGOLNE')) return;
  const mask = ctx.M['DANE-SZCZEGOLNE'];
  const before = countOf(ctx.text, mask);
  // Trafienia liczone na końcu, z masek widocznych w tekście: dalszy opis skazania i sklejenie
  // sąsiednich masek nie mogą zawyżyć liczby w `found` względem tekstu.
  const local: RedactCtx = { ...ctx, hit: () => mask };
  currentMask = mask;
  try {
    maskAnchoredEvents(local, EVENTS, 'DANE-SZCZEGOLNE');
  } finally {
    currentMask = '';
  }
  ctx.text = mergeAdjacent(
    maskTails(maskPrisonAddressFields(maskRecordFields(local.text, mask), mask), mask),
    mask,
  );
  for (let n = countOf(ctx.text, mask) - before; n > 0; n--) ctx.bump('DANE-SZCZEGOLNE');
}
