// Dane szczególne poza zdrowiem (art. 9 i 10 RODO): karalność i wymiar kary, procedura „Niebieskie
// Karty”, ubezwłasnowolnienie i władza rodzicielska, wyznanie, orientacja seksualna, przynależność
// do związku zawodowego albo partii. Tylko jako fakt o konkretnej osobie: kotwica jest ta sama co
// przy zdarzeniu zdrowotnym (osoba w członie, czasownik osoby w liczbie pojedynczej, bez przepisu,
// pouczenia, warunku, statystyki i pytania). Nazwa procedury w szkoleniu, cytat przepisu, wymiar
// kary w kodeksie, nazwa zakładu karnego i parafii zostają jawne.
import type { RedactCtx } from '../context.js';
import { anchoredEvent as ev, type AnchoredEvent, maskAnchoredEvents } from './health.js';
import { escapeRe } from '../util.js';

const LO = 'a-ząćęłńóśźż';
const UP = 'A-ZĄĆĘŁŃÓŚŹŻ';
const LETTER = `${LO}${UP}`;
const L = `[${LO}]*`;
const SP0 = '[ \\t]*';
const SP8 = '[ \\t]{1,8}';
/** Odstęp między wyrazami, także przełamanie wiersza w środku frazy. */
const WS = '(?:[ \\t]{1,4}|[ \\t]{0,4}\\r?\\n[ \\t]{0,8})';
const NLA = `(?![${LETTER}])`;
const NLB = `(?<![${LETTER}])`;
/** Pierwsza litera wielka albo mała (fraza na początku zdania). */
const cap = (w: string): string => `[${w[0]}${w[0].toUpperCase()}]${w.slice(1)}`;
const alt = (...words: string[]): string => words.map(cap).join('|');
const lookBack = (s: string, at: number, n: number): string => s.slice(Math.max(0, at - n), at);

/** Łącznik w liczbie pojedynczej (i „są”, „to” przy rodzinie): orzeczenie o osobie. */
const COPULA = alt('jest', 'jestem', 'był', 'była', 'byłem', 'byłam', 'został', 'została', 'zostałem', 'zostałam', 'bywał', 'bywała', 'pozostaje');
/** Zaprzeczenie tuż przed łącznikiem („nie był karany”): oświadczenie o niekaralności, nie fakt karalności. */
const RE_NEG_COPULA = new RegExp(`${NLB}nie${SP8}(?:jest|jestem|był|była|byłem|byłam|został|została|zostałem|zostałam|bywał|bywała)${SP8}(?:[${LO}]+${SP8}){0,2}$`, 'i');

/* ── Karalność ── */

const KAR_ADV = `uprzednio|wcześniej|już|wielokrotnie|kilkakrotnie|kilkukrotnie|dwukrotnie|trzykrotnie|prawomocnie|kiedyś|niegdyś|ponownie|sądownie|w${SP8}przeszłości`;
/** Wyraz opisu czynu po „za” („za znęcanie się nad rodziną”, „za przestępstwo z art. 178a § 1 kk”): bez spójnika i nowego członu. */
const CZYN_W = `(?:(?!(?:i|a|oraz|ale|lecz|że|iż|który|która|które|wyrokiem|wyrok|od|przez|na|do|mimo|lecz)${NLA})[${LO}]{2,}|się|z|ze|w|we|nad|pod|po|art\\.${SP0}\\d+[a-z]?(?:${SP0}§${SP0}\\d+)?(?:${SP0}pkt${SP0}\\d+)?|§${SP0}\\d+)`;
const CZYN = `za${WS}(?!(?:to|co|niego|nią|nich|pomocą|pośrednictwem|zgodą)${NLA})[${LO}]{2,}(?:${WS}${CZYN_W}){0,6}`;
/** Rodzaj i wymiar kary („grzywny”, „2 lat pozbawienia wolności w zawieszeniu”). */
const KARA = `karę${WS}(?:grzywny|aresztu|ograniczenia${WS}wolności|pozbawienia${WS}wolności|[^;.\\n]{1,60}?(?:pozbawienia|ograniczenia)${WS}wolności)(?:${WS}(?:w${WS}zawieszeniu|z${WS}warunkowym${WS}zawieszeniem(?:${WS}jej${WS}wykonania)?))?`;
const KARAN = '(?:karan|skazan)(?:y|a)';
const KARAN_TAIL = `(?:${WS}(?:prawomocnie|wielokrotnie|dwukrotnie))?(?:${WS}${CZYN})?(?:${WS}na${WS}${KARA})?`;
/** Miejsce pozbawienia wolności po czasowniku osoby („przebywa w zakładzie karnym”, „napisał z więzienia”). */
const PRISON = `(?:w|z|do|ze)${WS}(?:[Zz]akładzie${WS}[Kk]arnym|[Zz]akładu${WS}[Kk]arnego|areszcie(?:${WS}śledczym)?|aresztu(?:${WS}śledczego)?|więzieniu|więzienia|ZK|AŚ)${NLA}`;
const PRISON_VERB = alt(
  'przebywa', 'przebywał', 'przebywała', 'siedzi', 'siedział', 'siedziała', 'jest', 'był', 'była', 'trafił', 'trafiła', 'wyszedł', 'wyszła',
  'wrócił', 'wróciła', 'napisał', 'napisała', 'pisze', 'pisał', 'pisała', 'dzwoni', 'dzwonił', 'dzwoniła', 'osadzony', 'osadzona',
  'przewieziony', 'przewieziona', 'umieszczony', 'umieszczona', 'zwolniony', 'zwolniona',
);
const PRISON_ADV = `obecnie|teraz|już|wtedy|niedawno|ponownie|znowu|znów|nadal|wciąż|sam|sama|tymczasowo|od${SP8}[${LO}]{3,12}`;

/** Zdanie z rozstrzygnięciem wobec osoby: środek karny nałożony, a nie możliwy. */
const RE_IMPOSED = new RegExp(`${NLB}(?:orzek(?:a|ł|ła|li)|orzeczono|zastosowa(?:no|ł|ła)|nałoż(?:ono|ył|yła)|wymierz(?:a|ył|yła|ono)|obowiązuje${SP8}(?:go|ją)|ma${SP8}(?:sądowy${SP8})?zakaz|dostał${L}|otrzymał${L})${NLA}`, 'i');

/** Mandat przyjęty albo nałożony na osobę („mandat karny … przyjął”, „otrzymał mandat”, „ukarano go”). */
const RE_FINE_TAKEN = new RegExp(`${NLB}(?:przyjął|przyjęła|otrzymał|otrzymała|dostał|dostała|zapłacił|zapłaciła|ukarany|ukarana|ukarano${SP8}(?:go|ją))${NLA}`);

/* ── Procedura „Niebieskie Karty” ── */

const NK_NAME = `(?:[„"«]${SP0})?(?:${cap('niebiesk')}${L}${WS}${cap('kart')}${L}|NK)${NLA}(?:${SP0}[”"»])?`;
const NK_GAP = `(?:${WS}(?:jest|została|zostało|został|była|było|ponownie|już|także|też|wobec${WS}(?:niego|niej|nich|rodziny)|od${WS}[${LO}]{3,12})){0,2}`;
/** Wzmianka statystyczna („wszczęto 120 procedur”, „34 procedury”): liczebnik przy procedurach. */
const RE_NK_COUNT = /\d[\d \t]*(?:procedur|rodzin|osób|spraw|kart)/i;

/* ── Ubezwłasnowolnienie i władza rodzicielska ── */

/** Osoba w dopełniaczu zaraz po rzeczowniku („mojego ojca”, „Krystiana Gąsiora”, „uczestnika”, „wobec małoletniej”). */
const GEN_PERSON = `${WS}(?:(?:mojego|mojej|mego|mej|naszego|naszej|jego|jej)${WS}[${LO}]{3,}|(?:Pana|Pani)${WS}[${UP}]|(?!(?:Sąd|Sądu|Sądem|Sądzie|Prokurator|Ośrod|Miejsk|Gminn|Powiatow|Rejonow|Okręgow|Rodzinn|Wydzia)[${LO}]*${NLA})[${UP}][${LO}]+${WS}[${UP}][${LO}]+|(?:uczestni(?:ka|czki)|wnioskodaw(?:cy|czyni)|ojca|matki|syna|córki|brata|siostry|męża|żony|babci|dziadka|rodziców|pozwan(?:ego|ej)|małoletni(?:ego|ej))${NLA}|wobec${WS}(?:małoletni|dzieck|syn|córk|[${UP}]))`;
const RE_RULING = /postan(?:\.|owieni)|wyrok|sygn|\[ZNAK-SPRAWY\]|\bR?Ns\b|z dnia|orzecz/i;

/* ── Wyznanie ── */

const REL_ADJ_GEN =
  'rzymskokatolickiego|katolickiego|greckokatolickiego|grekokatolickiego|prawosławnego|ewangelickiego|ewangelicko-augsburskiego|ewangelicko-reformowanego|ewangelicko-metodystycznego|protestanckiego|luterańskiego|kalwińskiego|mojżeszowego|żydowskiego|judaistycznego|muzułmańskiego|islamskiego|buddyjskiego|hinduistycznego|adwentystycznego|baptystycznego|zielonoświątkowego|mariawickiego|starokatolickiego|polskokatolickiego|staroobrzędowego|unickiego';
const REL_NOUN_INS = `katoliczką|katolikiem|grekokatoliczką|grekokatolikiem|greckokatoliczką|greckokatolikiem|muzułmanką|muzułmaninem|protestantką|protestantem|luteranką|luteraninem|ewangeliczką|ewangelikiem|ateistką|ateistą|agnostyczką|agnostykiem|buddystką|buddystą|hinduistką|hinduistą|adwentystką|adwentystą|baptystką|baptystą|mormonką|mormonem|[Żż]ydówką|[Żż]ydem|wyznawc(?:ą|zynią)${WS}(?:islamu|judaizmu|buddyzmu|hinduizmu|prawosławia|katolicyzmu|protestantyzmu)|Świadk(?:iem|ami|owie)${WS}Jehowy`;
const REL_PERSON_NOUN =
  'matka|ojciec|syn|córka|brat|siostra|mąż|żona|babcia|dziadek|wnuk|wnuczka|teściowa|teść|osoba|pacjent|pacjentka|podopieczny|podopieczna|wnioskodawca|wnioskodawczyni|mieszkaniec|mieszkanka|uczeń|uczennica|dziecko|kandydat|kandydatka|pracownik|pracownica|zmarły|zmarła|pan|pani|on|ona';

/** Powód wyznaniowy z nazwą religii w nawiasie („z powodów wyznaniowych (islam)”). */
const REL_REASON = `z${WS}(?:powodów|przyczyn|względów)${WS}(?:wyznaniowych|religijnych)(?:${SP0}\\([${LO}]{3,20}\\))?`;
/** Czasownik osoby przed powodem wyznaniowym („nosi chustę z powodów wyznaniowych”, „odmówił z przyczyn religijnych”). */
const REASON_VERB = 'nosi|nosił|nosiła|odmawia|odmówił|odmówiła|prosi|prosił|prosiła|poprosił|poprosiła|rezygnuje|zrezygnował|zrezygnowała|unika|unikał|unikała|wnosi|wniósł|wniosła';
/** Maska zdrowia albo numeru osoby tuż przed: notatka o osobie („opiekun [DANE O ZDROWIU]. Do rozważenia zgłoszenie do procedury NK”). */
const RE_NOTE_MASK = /\[(?:DANE O ZDROWIU|DANE SZCZEGÓLNE|PESEL|DATA-URODZENIA)\]/;
/** Maska domyślna typu: przebiegi zawsze wstawiają maski domyślne (własne podstawia passApplyOwnMasks). */
const SENSITIVE_MASK = '[DANE SZCZEGÓLNE]';

/* ── Orientacja i przynależność ── */

const ORIENT = `homoseksualn(?:y|a|ą|ym)|biseksualn(?:y|a|ą|ym)|aseksualn(?:y|a|ą|ym)|transpłciow(?:y|a|ą|ym)|niebinarn(?:y|a|ą|ym)|gejem|lesbijką|osobą${WS}LGBT\\+?|transseksualist(?:ą|ką)`;
const UNION = `(?:związku${WS}zawodowego|NSZZ|ZNP|OPZZ|partii)(?:${WS}(?:„[^”\\n]{1,40}”|"[^"\\n]{1,40}"|[${UP}][${LETTER}-]*(?:${WS}[${UP}][${LETTER}-]*){0,3}))?`;

/**
 * Zdanie względne o każdym takim człowieku („Pracownik, który jest członkiem związku zawodowego,
 * korzysta z ochrony”, „Kierowca, który został skazany za jazdę po alkoholu, traci prawo jazdy”,
 * „Jak rozmawiać z rodziną, wobec której wszczęto procedurę”): rzeczownik ogólny przed „który” to
 * reguła albo temat. Krewny i osoba z nazwy przed „który” („Ojciec, który odbywa karę”) zostają kotwicą.
 */
const GENERIC_NOUN = `osob[aęyą]|kandydat${L}|pracowni${L}|kierowc${L}|rodzin${L}|skazan${L}|osadzon${L}|sprawc${L}|każd${L}|wszys(?:cy|tkie)|uczni${L}|uczeń|dzieck${L}|dzieci|członk${L}|cudzoziem${L}|obywatel${L}|funkcjonariusz${L}|żołnierz${L}|nauczyciel${L}|lekarz${L}|rodzic${L}|klient${L}|pacjent${L}|mieszkań${L}|mieszkan${L}|wnioskodaw${L}|świadczeniobior${L}`;
const RE_GENERIC_RELATIVE = new RegExp(
  `${NLB}(?:${GENERIC_NOUN})${SP0},?${SP0}(?:(?:wobec|z|ze|u|dla|od|przeciwko|do|na)${SP8})?(?:któr[${LO}]{1,3}|kto)${SP8}(?:[${LO}]+${SP8}){0,4}$`,
  'i',
);
/** Podmiot ustawowy na początku zdania bez nazwiska („Skazany odbywa karę w systemie…”): przepis kodeksu. */
const RE_ROLE_SUBJECT = new RegExp(`(?:^|[.!?\n][ \t]*)(?:${cap('skazan')}|${cap('osadzon')}|${cap('tymczasowo')}${SP8}aresztowan)[${LO}]*${SP8}(?:[${LO}]+${SP8})?$`);
const genericRelative = (w: string, o: number): boolean => RE_GENERIC_RELATIVE.test(lookBack(w, o, 100));
const roleSubject = (w: string, o: number): boolean => RE_ROLE_SUBJECT.test(lookBack(w, o, 60));

/**
 * Wiersz tabeli z osobą (komórka z zakrytym PESEL-em albo datą urodzenia): komórka „Uwagi” mówi
 * o osobie z tego wiersza („| Jan Nowak | [PESEL] | … | dozór kuratora po wyroku za jazdę po alkoholu |”).
 */
const RE_ROW_PERSON = /\|[ \t]*\[(?:PESEL|DATA-URODZENIA)\][ \t]*\|/;
const ROW_SPAN = 600;
function personRow(w: string, o: number): boolean {
  // Najwyżej ROW_SPAN znaków w każdą stronę: długi wiersz z wieloma trafieniami nie daje czasu kwadratowego.
  const a = Math.max(w.lastIndexOf('\n', o) + 1, o - ROW_SPAN);
  const nl = w.indexOf('\n', o);
  const b = Math.min(nl < 0 ? w.length : nl, o + ROW_SPAN);
  const line = w.slice(a, b);
  return line.includes('|') && RE_ROW_PERSON.test(line);
}

const EVENTS_SRC: AnchoredEvent[] = [
  // procedura „Niebieskie Karty” wszczęta albo prowadzona wobec konkretnej rodziny („w związku z czym
  // wszczęto procedurę Niebieskiej Karty”, „wobec którego od lutego prowadzona jest procedura”, „jest
  // objęta procedurą NK”); bezosobowy czasownik dokonany wskazuje zdarzenie sam, liczebnik i przepis nie
  ev(
    `(?:${alt('wszczęto', 'wszczęta', 'wszczęty', 'wszczął', 'wszczęła', 'wszczęli', 'wszczęły', 'założono', 'założona', 'założył', 'założyła', 'założyli', 'prowadzona', 'prowadzono', 'objęty', 'objęta', 'objęci', 'objęte', 'objęto', 'zgłoszono', 'zgłosił', 'zgłosiła', 'uruchomiono', 'uruchomiła', 'uruchomił')})${NK_GAP}(?:${WS}(?:do|w${WS}ramach))?${WS}${cap('procedur')}(?:ę|a|ą|y|ze)${WS}${NK_NAME}`,
    { self: true, proper: true, reject: (w, o, m) => RE_NK_COUNT.test(m) || RE_NK_COUNT.test(lookBack(w, o, 40)) },
  ),
  // sama karta założona albo sporządzona wobec rodziny („Założono Niebieską Kartę”, „sporządziła
  // Niebieską Kartę – A”): biernik po czasowniku dokonanym, jak procedura wyżej
  ev(
    `(?:${alt('wszczęto', 'wszczęła', 'wszczął', 'założono', 'założyła', 'założył', 'założyli', 'sporządzono', 'sporządziła', 'sporządził', 'sporządzili')})${NK_GAP}${WS}(?:[„"«]${SP0})?${cap('niebieską')}${WS}${cap('kartę')}(?:${SP0}[”"»])?(?:${SP0}[–-]${SP0}[A-D]${NLA})?`,
    { self: true, proper: true, reject: (w, o) => RE_NK_COUNT.test(lookBack(w, o, 40)) },
  ),
  // rzeczownik zdarzenia („zgłoszenie do procedury NK”, „wszczęcie procedury Niebieskiej Karty wobec
  // Jana”) tylko przy osobie: „Wszczęcie procedury NK nie wymaga zgody osoby” to zasada
  ev(`(?:${alt('wszczęcie', 'wszczęcia', 'wszczęciu', 'założenie', 'założenia', 'objęcie', 'objęcia', 'zgłoszenie', 'zgłoszenia', 'włączenie')})(?:${WS}(?:do|w${WS}ramach))?${WS}procedur(?:y|ę|ą|a)${WS}${NK_NAME}`, {
    proper: true,
    reject: (_w, _o, m) => RE_NK_COUNT.test(m),
    accept: (_s, w, o) => RE_NOTE_MASK.test(lookBack(w, o, 200)),
  }),
  // ubezwłasnowolnienie jako stan osoby („jest osobą częściowo ubezwłasnowolnioną”, „została
  // ubezwłasnowolniona całkowicie”); w punkcie notatki z postanowieniem i sygnaturą wskazuje osobę sam
  ev(`(?:(?:całkowicie|częściowo)${WS})?${cap('ubezwłasnowolnion')}(?:y|a|ego|ej|emu|ym|ą)(?:${WS}(?:całkowicie|częściowo))?`, {
    accept: (s, w, o) => RE_RULING.test(s) || personRow(w, o),
  }),
  // żądanie albo orzeczenie wobec osoby nazwanej zaraz po rzeczowniku („ubezwłasnowolnienie całkowite
  // mojego ojca”, „o ograniczenie władzy rodzicielskiej Krystiana Gąsiora”); sam tytuł pisma i przepis zostają
  ev(
    `(?:${cap('ubezwłasnowolnieni')}(?:e|a|u|em)(?:${WS}(?:całkowite|częściowe|całkowitego|częściowego|całkowitym|częściowym))?|(?:${cap('ograniczeni')}|${cap('pozbawieni')}|${cap('zawieszeni')})(?:e|a|u|em)${WS}(?:(?:mu|jej|im)${WS})?władzy${WS}rodzicielskiej)(?=${GEN_PERSON})`,
    { self: true },
  ),
  // karalność jako orzeczenie o osobie („był w przeszłości karany za znęcanie się nad rodziną”, „został
  // prawomocnie skazany za jazdę…”, „uprzednio karany”): łącznik, przysłówek uprzedniości albo czyn po „za”;
  // zaprzeczenie („nie był karany”) i bezokolicznik w wymaganiu („nie może być skazany”) zostają
  ev(`(?<=${NLB}(?:${COPULA})${SP8})(?:(?:${KAR_ADV})${WS}){0,2}${KARAN}${KARAN_TAIL}`, {
    self: true,
    citations: true,
    noTopic: true,
    reject: (w, o) => RE_NEG_COPULA.test(lookBack(w, o, 40)),
  }),
  ev(`(?:(?:${KAR_ADV})${WS}){1,2}${KARAN}${KARAN_TAIL}|${cap('karan')}(?:y|a)${WS}${CZYN}(?:${WS}na${WS}${KARA})?|${cap('skazan')}(?:y|a)${WS}(?:prawomocnym${WS})?(?:wyrokiem|${CZYN})`, {
    citations: true,
    reject: (w, o) => RE_NEG_COPULA.test(lookBack(w, o, 40)) || /(?:^|[^\p{L}])(?:nie|być)[ \t]+$/iu.test(lookBack(w, o, 12)),
  }),
  // odbywanie kary przez osobę („od sierpnia odbywa karę pozbawienia wolności”, „odsiaduje karę”); nazwa
  // zakładu po frazie zostaje, a „osób odbywających karę” to grupa
  ev(
    `(?:${alt('odbywa', 'odbywał', 'odbywała', 'odbywam', 'odbywałem', 'odbywałam', 'odsiaduje', 'odsiadywał', 'odsiadywała', 'odsiedział', 'odsiedziała', 'odbył', 'odbyła')})${WS}(?:(?:już|obecnie|teraz)${WS})?karę(?:${WS}(?:dożywotniego${WS})?(?:pozbawienia${WS}wolności|ograniczenia${WS}wolności|aresztu|więzienia|\\d{1,2}${WS}(?:lat|lata|miesięcy)${WS}pozbawienia${WS}wolności))?`,
    { self: true },
  ),
  // pobyt w więzieniu po czasowniku osoby („przebywa obecnie w zakładzie karnym”, „napisał z więzienia
  // list”): zakryte miejsce, czasownik zostaje
  ev(`(?<=${NLB}(?:${PRISON_VERB})${SP8}(?:(?:${PRISON_ADV})${SP8}){0,2})${PRISON}`, { self: true, proper: true, noTopic: true }),
  // wyrok za czyn przy osobie („(wyrok za kradzież z włamaniem)”, „dozór kuratora po wyroku za jazdę po alkoholu”)
  ev(`(?:${cap('dozór')}${WS}kuratora(?:${WS}sądowego)?${WS})?(?:po${WS})?${cap('wyrok')}(?:u|iem)?${WS}${CZYN}`, { citations: true, accept: (_s, w, o) => personRow(w, o) }),
  // sentencja wyroku karnego: uznanie winy, wymiar kary i środek karny wobec oskarżonego
  ev(`${cap('uznaj')}(?:e|ę)${WS}(?:(?:oskarżon|obwinion)${L}${WS})?za${WS}winn(?:ego|ą|ym|ych)(?:${WS}(?:popełnienia|dokonania)(?:${WS}(?:zarzucanego|zarzucanych|opisanego|opisanych))?(?:${WS}(?:mu|jej|im))?(?:${WS}(?:czynu|czynów|przestępstwa|przestępstw|wykroczenia|wykroczeń)))?`, {
    self: true,
    citations: true,
  }),
  ev(
    `(?<=${NLB}${cap('wymierz')}(?:a|ył|yła|ono)${SP8}(?:(?:mu|jej|im|oskarżon[${LO}]{0,4}|obwinion[${LO}]{0,4})${SP8})?)(?:łączną${WS})?karę${WS}(?:grzywny|aresztu|[^;\\n]{0,80}?(?:pozbawienia|ograniczenia)${WS}wolności)(?:${WS}w${WS}(?:wysokości|liczbie)${WS}[^;,\\n]{0,40}?stawek${WS}dziennych)?`,
    { self: true, citations: true, noTopic: true },
  ),
  ev(
    `${cap('zakaz')}(?:u)?${WS}(?:kontaktowania${WS}się|zbliżania${WS}się|kontaktu|przebywania)${WS}(?:z|ze|do|w)${WS}(?:pokrzywdzon${L}|niej|niego|nich|małoletni${L}|dzieckiem|dziećmi|żoną|mężem|matką|ojcem|byłą${WS}żoną|byłym${WS}mężem)`,
    { citations: true, reject: (w, o) => !RE_IMPOSED.test(lookBack(w, o, 160).split(/[.!?]\s|\n/).pop() ?? '') },
  ),
  // opis czynu osoby („znęcał się fizycznie i psychicznie nad…”); „kto znęca się” to przepis
  ev(
    `(?:${alt('znęcał', 'znęcała', 'znęca', 'znęcali')})${WS}się(?:${WS}(?:fizycznie|psychicznie|ekonomicznie|seksualnie))?(?:${WS}(?:i|oraz|lub)${WS}(?:fizycznie|psychicznie|ekonomicznie|seksualnie))?`,
    { self: true, citations: true },
  ),
  // ukaranie mandatem („mandat karny kredytowany w wysokości 1500 zł przyjął”)
  ev(`${cap('mandat')}(?:u|em|ie)?${WS}karn(?:y|ego|ym)(?:${WS}(?:kredytowan|gotówkow|zaoczn)${L})?`, {
    citations: true,
    accept: (sentence, w, o) => RE_FINE_TAKEN.test(sentence) || personRow(w, o),
  }),
  // postępowanie karne albo w sprawie nieletniego wobec osoby („Uczeń jest objęty postępowaniem przed
  // Sądem Rejonowym…, III Wydział Rodzinny i Nieletnich”)
  ev(`(?<=${NLB}(?:${COPULA})${SP8})objęt(?:y|a)${WS}postępowaniem(?:${WS}(?:karnym|przygotowawczym))?(?=[^.;\\n]{0,90}(?:karn|przygotowawcz|[Nn]ieletni|demoralizacj|czyn${WS}karaln))`, {
    self: true,
    citations: true,
    noTopic: true,
  }),
  // wyznanie po łączniku albo zaraz po osobie („jest wyznania greckokatolickiego”, „matka wyznania prawosławnego”)
  ev(`(?<=${NLB}(?:${COPULA}|są|byli|były|${alt(...REL_PERSON_NOUN.split('|'))})${SP8})wyznania${WS}(?:${REL_ADJ_GEN})`, { self: true, noTopic: true }),
  // wyznanie jako orzecznik („jest osobą głęboko wierzącą, praktykującą katoliczką”, „rodzina to Świadkowie Jehowy”)
  ev(
    `(?<=${NLB}(?:${COPULA}|są|byli|były|to)${SP8})(?:osobą${WS}(?:(?:głęboko|bardzo|silnie)${WS})?(?:wierzącą|religijną|niewierzącą|niereligijną|bezwyznaniową)(?:${SP0},${WS}(?:(?:praktykującą|niepraktykującą|wierzącą)${WS})?(?:${REL_NOUN_INS}))?|(?:(?:praktykując|niepraktykując|wierząc|gorliw)(?:ą|ym)${WS})?(?:${REL_NOUN_INS}))`,
    { self: true, proper: true, noTopic: true },
  ),
  // praktyka religijna osoby: powód wyznaniowy z nazwą religii, rezygnacja z religii, udział w nabożeństwach
  ev(REL_REASON, { citations: true }),
  ev(`(?<=${NLB}(?:${alt(...REASON_VERB.split('|'))})(?:${SP8}[${LO}]{2,20}){0,2}${SP8})${REL_REASON}`, { self: true, noTopic: true, citations: true }),
  ev(`(?:${alt('rezygnacja', 'rezygnacji', 'rezygnację', 'rezygnacją', 'zwolnienie', 'zwolnienia', 'zwolnieniu', 'wypisanie', 'wypisania')})(?:${WS}(?:syna|córki|dziecka|ucznia|uczennicy|go|jej))?${WS}z${WS}(?:lekcji|zajęć|nauki)${WS}religii`),
  ev(`nie${WS}(?:chodzi|uczęszcza|chodził|chodziła|uczęszczał|uczęszczała)${WS}na${WS}(?:religię|lekcje${WS}religii|katechezę)`, { self: true }),
  ev(`${cap('udzia')}(?:ł|łu|łem)${WS}w${WS}(?:nabożeństw(?:ach|ie|a)|mszy(?:${WS}(?:świętej|św\\.))?|mszach(?:${WS}świętych)?|liturgii|praktykach${WS}religijnych|rekolekcjach)`, {
    accept: (_s, w, o) => lookBack(w, o, 200).includes(SENSITIVE_MASK),
  }),
  // orientacja seksualna i tożsamość płciowa po łączniku
  ev(`(?<=${NLB}(?:${COPULA}|są)${SP8})(?:${ORIENT})`, { self: true, noTopic: true }),
  ev(`${cap('orientacj')}(?:a|i|ę|ą)${WS}(?:seksualn(?:a|ej|ą)${WS})?(?:homoseksualn|biseksualn)${L}`),
  // przynależność do związku zawodowego albo partii („jest członkiem NSZZ „Solidarność””, „należy do ZNP”)
  ev(`(?<=${NLB}(?:${COPULA})${SP8}(?:(?:aktywnym|aktywną|szeregowym|szeregową)${SP8})?)(?:członki(?:em|nią)|członkiem)${WS}${UNION}`, { proper: true }),
  ev(`(?<=${NLB}${cap('należ')}(?:y|ał|ała|ę|ałem|ałam)${SP8})do${WS}${UNION}`, { proper: true }),
];

/** Każde zdarzenie odrzuca też zdanie względne o grupie i podmiot ustawowy (patrz wyżej). */
const EVENTS: AnchoredEvent[] = EVENTS_SRC.map((e) => {
  const own = e.reject;
  return { ...e, reject: (w, o, m, st, mask) => genericRelative(w, o) || roleSubject(w, o) || (own?.(w, o, m, st, mask) ?? false) };
});

/**
 * Dalszy opis skazania w tym samym zdaniu, za wtrąceniem z sądem i sygnaturą („był uprzednio karany
 * wyrokiem Sądu Rejonowego…, sygn. akt…, za przestępstwo z art. 178a § 1 kk na karę grzywny”): czyn
 * i kara po zakrytej karalności też są daną o tej osobie.
 */
const TAIL_SPAN = 240;
const RE_TAIL = new RegExp(
  `${NLB}(?:za${WS}(?:przestępstw|wykroczeni|czyn)${L}(?:${WS}z${WS}art\\.${SP0}\\d+[a-z]?(?:${SP0}§${SP0}\\d+)?(?:${SP0}pkt${SP0}\\d+)?(?:${WS}(?:kk|kw|kks|k\\.k\\.|Kodeksu${WS}karnego|Kodeksu${WS}wykroczeń)${NLA})?)?|na${WS}${KARA})(?![${LETTER}])`,
  'g',
);
/** Koniec zdania: kropka przed wielką literą albo nowym wierszem, średnik, koniec wiersza. */
const RE_SENTENCE_END = new RegExp(`\\.(?=[ \\t]+[${UP}]|[ \\t]*(?:\\r?\\n|$))|[;\\n!?]`);
function maskTails(ctx: RedactCtx, mask: string): void {
  let text = ctx.text;
  for (let at = text.indexOf(mask); at >= 0; at = text.indexOf(mask, at + mask.length)) {
    const from = at + mask.length;
    const window = text.slice(from, from + TAIL_SPAN);
    const end = window.search(RE_SENTENCE_END);
    const seg = end < 0 ? window : window.slice(0, end);
    const out = seg.replace(RE_TAIL, () => ctx.hit('DANE-SZCZEGOLNE'));
    if (out !== seg) text = `${text.slice(0, from)}${out}${text.slice(from + seg.length)}`;
  }
  ctx.text = text;
}

/** Dwie sąsiednie maski danych szczególnych („[…] [DANE SZCZEGÓLNE]”) to jedna wzmianka. */
function mergeAdjacent(ctx: RedactCtx, mask: string): void {
  const M = escapeRe(mask);
  ctx.text = ctx.text.replace(new RegExp(`${M}(?:[ \\t]{1,4}${M})+`, 'g'), mask);
}

export function passSensitive(ctx: RedactCtx): void {
  if (!ctx.on('DANE-SZCZEGOLNE')) return;
  const mask = ctx.M['DANE-SZCZEGOLNE'];
  maskAnchoredEvents(ctx, EVENTS, 'DANE-SZCZEGOLNE');
  maskTails(ctx, mask);
  mergeAdjacent(ctx, mask);
}
