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
const COPULA = alt('jest', 'jestem', 'był', 'była', 'byłem', 'byłam', 'został', 'została', 'zostałem', 'zostałam', 'bywał', 'bywała', 'pozostaje');
/** Zaprzeczenie tuż przed łącznikiem („nie był karany”): oświadczenie o niekaralności, nie fakt karalności. */
const RE_NEG_COPULA = new RegExp(`${NLB}nie${SP8}(?:jest|jestem|był|była|byłem|byłam|został|została|zostałem|zostałam|bywał|bywała)${SP8}(?:[${LO}]+${SP8}){0,2}$`, 'i');

/* ── Karalność ── */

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
const TERM = `${NUM_W}${WS}(?:lat|lata|rok|roku|miesięcy|miesiące)(?:${WS}i${WS}${NUM_W}${WS}(?:miesięcy|miesiące))?${WS}(?:pozbawienia|ograniczenia)${WS}wolności${SUSP}${WORK}`;
const SENTENCE_TAIL = `na${WS}(?:${KARA}|${TERM})`;
/** Czyn i kara w dowolnej kolejności („za kradzież grzywną…”, „grzywną … za kradzież”, „na karę … za przyjęcie korzyści”). */
const KARAN_TAIL = `(?:${WS}(?:prawomocnie|wielokrotnie|dwukrotnie))?(?:${WS}${KARA_INS})?(?:${WS}${CZYN})?(?:${WS}${KARA_INS})?(?:${WS}${SENTENCE_TAIL})?(?:${WS}${CZYN})?`;
/** Miejsce pozbawienia wolności po czasowniku osoby („przebywa w zakładzie karnym”, „napisał z więzienia”). */
/** Miejscowość w nazwie zakładu („w Zakładzie Karnym w Garbalinie”): bez niej maska urywa się w środku nazwy. */
const PRISON_TOWN = `(?:${WS}(?:w|we)${WS}[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?(?:[ \\t]{1,4}[${UP}][${LO}]+(?=[ \\t]*[,.;:)\\n]|[ \\t]*$))?)?`;
const PRISON = `(?:w|z|do|ze)${WS}(?:(?:[Zz]akładzie${WS}[Kk]arnym|[Zz]akładu${WS}[Kk]arnego|[Aa]reszcie${WS}[Śś]ledczym|[Aa]resztu${WS}[Śś]ledczego|ZK|AŚ)${NLA}${PRISON_TOWN}|(?:areszcie|aresztu|więzieniu|więzienia)${NLA})`;
const PRISON_VERB = alt(
  'przebywa', 'przebywał', 'przebywała', 'siedzi', 'siedział', 'siedziała', 'jest', 'był', 'była', 'trafił', 'trafiła', 'wyszedł', 'wyszła',
  'wrócił', 'wróciła', 'napisał', 'napisała', 'pisze', 'pisał', 'pisała', 'dzwoni', 'dzwonił', 'dzwoniła', 'osadzony', 'osadzona',
  'przewieziony', 'przewieziona', 'umieszczony', 'umieszczona', 'zwolniony', 'zwolniona',
);
const PRISON_ADV = `obecnie|teraz|już|wtedy|niedawno|ponownie|znowu|znów|nadal|wciąż|sam|sama|tymczasowo|od${SP8}[${LO}]{3,12}`;
/**
 * Pobyt w zakładzie służbowo albo z wizytą („był w areszcie na rozmowie z osadzonym”, „w ramach
 * wywiadu”, „u klienta”, „od 8:00 do 16:00”): obecność w zakładzie, a nie pozbawienie wolności.
 */
const RE_VISIT_AFTER = new RegExp(
  `^[^.;!?\\n]{0,50}?${NLB}(?:na${WS}(?:rozmow|wizytacj|widzeni|spotkani|praktyk|staż|szkoleni|dyżur|kontrol|przesłuchani|konferencj|zebrani|odpraw|wizyt|zmian)${L}|w${WS}ramach|w${WS}celu|z${WS}wizyt${L}|służbowo|codziennie|u${WS}(?:klient|osadzon|podopieczn|więźni|syn|córk|ojc|matk|męż|brat|kuzyn)${L}|od${WS}\\d{1,2}[:.]\\d{2}|(?:w|do)${WS}pracy)${NLA}`,
);
/** Zawód albo funkcja na początku członu („Kurator Anna Nowak była w Zakładzie Karnym…”, „Pracownik socjalny był w areszcie”). */
const PRISON_STAFF = alt(
  'kurator', 'kuratorka', 'adwokat', 'adwokatka', 'obrońca', 'radca', 'aplikant', 'aplikantka', 'pracownik', 'pracownica', 'strażnik', 'funkcjonariusz',
  'funkcjonariuszka', 'wychowawca', 'wychowawczyni', 'psycholog', 'psycholożka', 'lekarz', 'lekarka', 'pielęgniarka', 'pielęgniarz', 'kapelan', 'ksiądz',
  'duchowny', 'asystent', 'asystentka', 'policjant', 'policjantka', 'prokurator', 'sędzia', 'mediator', 'mediatorka', 'tłumacz', 'tłumaczka', 'terapeuta',
  'terapeutka', 'dyrektor', 'dyrektorka', 'inspektor', 'rzecznik', 'wizytator', 'student', 'studentka', 'praktykant', 'praktykantka', 'stażysta',
  'stażystka', 'notariusz', 'komornik', 'dzielnicowy', 'wolontariusz', 'wolontariuszka',
);
const RE_STAFF_HEAD = new RegExp(`^[ \\t"„(–-]*(?:${PRISON_STAFF})${NLA}`);

/** Zdanie z rozstrzygnięciem wobec osoby: środek karny nałożony, a nie możliwy. */
const RE_IMPOSED = new RegExp(`${NLB}(?:orzek(?:a|ł|ła|li)|orzeczono|zastosowa(?:no|ł|ła)|nałoż(?:ono|ył|yła)|wymierz(?:a|ył|yła|ono)|obowiązuje${SP8}(?:go|ją)|ma${SP8}(?:sądowy${SP8})?zakaz|dostał${L}|otrzymał${L})${NLA}`, 'i');

/** Mandat przyjęty albo nałożony na osobę („mandat karny … przyjął”, „otrzymał mandat”, „ukarano go”). */
const RE_FINE_TAKEN = new RegExp(`${NLB}(?:przyjął|przyjęła|otrzymał|otrzymała|dostał|dostała|zapłacił|zapłaciła|ukarany|ukarana|ukarano${SP8}(?:go|ją))${NLA}`);

/* ── Procedura „Niebieskie Karty” ── */

const NK_NAME = `(?:[„"«]${SP0})?(?:${cap('niebiesk')}${L}${WS}${cap('kart')}${L}|NK)${NLA}(?:${SP0}[”"»])?`;
const NK_GAP = `(?:${WS}(?:jest|została|zostało|został|była|było|ponownie|już|także|też|wobec${WS}(?:niego|niej|nich|rodziny)|od${WS}[${LO}]{3,12})){0,2}`;
/** Wzmianka statystyczna („wszczęto 120 procedur”, „34 procedury”): liczebnik przy procedurach. */
const RE_NK_COUNT = /\d[\d \t]*(?:procedur|rodzin|osób|spraw|kart|przypadk|gospodarstw)/i;
/** Liczebnik zaraz po frazie („wszczęto procedurę Niebieskiej Karty w 45 przypadkach”, „w 120 rodzinach”). */
const RE_NK_COUNT_AFTER = /^[^.;!?\n]{0,25}?\d[\d \t]*(?:procedur|rodzin|osób|spraw|kart|przypadk|gospodarstw)/i;
const nkCount = (w: string, o: number, m: string): boolean =>
  RE_NK_COUNT.test(m) || RE_NK_COUNT.test(lookBack(w, o, 40)) || RE_NK_COUNT_AFTER.test(w.slice(o + m.length, o + m.length + 60));

/* ── Ubezwłasnowolnienie i władza rodzicielska ── */

/** Osoba w dopełniaczu zaraz po rzeczowniku („mojego ojca”, „Krystiana Gąsiora”, „uczestnika”, „wobec małoletniej”). */
const GEN_PERSON = `${WS}(?:(?:mojego|mojej|mego|mej|naszego|naszej|jego|jej)${WS}[${LO}]{3,}|(?:Pana|Pani)${WS}[${UP}]|(?!(?:Sąd|Sądu|Sądem|Sądzie|Prokurator|Ośrod|Miejsk|Gminn|Powiatow|Rejonow|Okręgow|Rodzinn|Wydzia)[${LO}]*${NLA})[${UP}][${LO}]+${WS}[${UP}][${LO}]+|(?:uczestni(?:ka|czki)|wnioskodaw(?:cy|czyni)|ojca|matki|syna|córki|brata|siostry|męża|żony|babci|dziadka|rodziców|pozwan(?:ego|ej)|małoletni(?:ego|ej))${NLA}|wobec${WS}(?:małoletni|dzieck|syn|córk|[${UP}]))`;
/** Orzeczenie normy po frazie („… ojca następuje, gdy”, „polega na”, „może nastąpić”): zasada, nie sprawa. */
const RE_RULE_VERB_AFTER = new RegExp(`^[^.;\\n]{0,50}?${NLB}(?:następuje|następują|polega|polegają|oznacza|wymaga|stanowi|może${WS}(?:nastąpić|być|zostać)|mogą|jest${WS}(?:możliwe|dopuszczalne|środkiem))${NLA}`);
/**
 * Postanowienie w konkretnej sprawie: sygnatura albo postanowienie sądu rejonowego lub okręgowego.
 * Samo „z dnia”, „orzeczenie” i „wyrok” trafiały w każdy cytat ustawy („ustawą z dnia…”),
 * w „orzeczenie o niepełnosprawności” i w tezę Sądu Najwyższego.
 */
const RE_RULING = /sygn|\[ZNAK-SPRAWY\]|\bR?Ns\b|(?:postan(?:\.|owieni[a-ząćęłńóśźż]*)|wyrok[a-ząćęłńóśźż]*)[ \t]+(?:Sądu[ \t]+(?:Rejonow|Okręgow)|S[RO](?![A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ]))/i;
/**
 * „osoba ubezwłasnowolniona”, „dla osoby ubezwłasnowolnionej” to każda taka osoba (przepis, teza,
 * pouczenie); „jest osobą częściowo ubezwłasnowolnioną” mówi o podmiocie zdania.
 */
const RE_GENERIC_OSOBA = new RegExp(`${NLB}(?:((?:jest|jestem|był|była|został|została|pozostaje)${SPN}))?(?:(?:dla|wobec|od)${SP8})?osob(?:a|y|ie|ę|ą|om|ami|ach)?${SP8}$`, 'i');
const genericOsoba = (w: string, o: number): boolean => {
  const m = RE_GENERIC_OSOBA.exec(lookBack(w, o, 40));
  return !!m && m[1] === undefined;
};

/* ── Wyznanie ── */

const REL_ADJ_GEN =
  'rzymskokatolickiego|katolickiego|greckokatolickiego|grekokatolickiego|prawosławnego|ewangelickiego|ewangelicko-augsburskiego|ewangelicko-reformowanego|ewangelicko-metodystycznego|protestanckiego|luterańskiego|kalwińskiego|mojżeszowego|żydowskiego|judaistycznego|muzułmańskiego|islamskiego|buddyjskiego|hinduistycznego|adwentystycznego|baptystycznego|zielonoświątkowego|mariawickiego|starokatolickiego|polskokatolickiego|staroobrzędowego|unickiego';
const REL_NOUN_INS = `katoliczką|katolikiem|grekokatoliczką|grekokatolikiem|greckokatoliczką|greckokatolikiem|muzułmanką|muzułmaninem|protestantką|protestantem|luteranką|luteraninem|ewangeliczką|ewangelikiem|ateistką|ateistą|agnostyczką|agnostykiem|buddystką|buddystą|hinduistką|hinduistą|adwentystką|adwentystą|baptystką|baptystą|mormonką|mormonem|[Żż]ydówką|[Żż]ydem|wyznawc(?:ą|zynią)${WS}(?:islamu|judaizmu|buddyzmu|hinduizmu|prawosławia|katolicyzmu|protestantyzmu)|[Śś]wiadk(?:iem|ami|owie)${WS}Jehowy`;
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
/**
 * Związek albo partia z całą nazwą: nazwa w cudzysłowie albo wyrazy z wielkiej litery, w nazwie partii
 * także ze spójnikiem („Prawo i Sprawiedliwość”); „partii politycznej Nowa Lewica” i dwa związki
 * („OPZZ i NSZZ”) pod jedną maską, bo fragment nazwy zdradza przynależność.
 */
const QUOTED = `„[^”\\n]{1,40}”|"[^"\\n]{1,40}"`;
const UNION_NAME = `(?:${QUOTED}|[${UP}][${LETTER}-]*(?:${WS}[${UP}][${LETTER}-]*){0,3}(?:${WS}(?:${QUOTED}))?)`;
const PARTY_NAME = `(?:${QUOTED}|[${UP}][${LETTER}-]*(?:${WS}(?:i${WS})?[${UP}][${LETTER}-]*){0,4})`;
const UNION_ONE = `(?:związku${WS}zawodowego|NSZZ|ZNP|OPZZ)(?:${WS}${UNION_NAME})?`;
const UNION = `(?:${UNION_ONE}(?:${WS}(?:i|oraz)${WS}${UNION_ONE})?|partii(?:${WS}politycznej)?(?:${WS}${PARTY_NAME})?)`;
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
  // Najwyżej ROW_SPAN znaków w każdą stronę, także przy szukaniu końca wiersza: długi wiersz bez
  // „\n” z wieloma trafieniami nie może dać czasu kwadratowego.
  const before = lookBack(w, o, ROW_SPAN);
  const after = w.slice(o, o + ROW_SPAN);
  const nl = after.indexOf('\n');
  const line = `${before.slice(before.lastIndexOf('\n') + 1)}${nl < 0 ? after : after.slice(0, nl)}`;
  return line.includes('|') && RE_ROW_PERSON.test(line);
}

/** Początek członu przed frazą: od ostatniego końca zdania, średnika, dwukropka, nawiasu albo przecinka. */
const RE_CLAUSE_CUT = /[.!?;:\n(,]/g;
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
  'spółka', 'spółdzielnia', 'firma', 'gmina', 'powiat', 'miasto', 'województwo', 'urząd', 'instytucja', 'placówka', 'szkoła', 'przedszkole',
  'uczelnia', 'szpital', 'przychodnia', 'przedsiębiorstwo', 'stowarzyszenie', 'fundacja', 'organizacja', 'parafia', 'kościół', 'cmentarz',
  'inwestycja', 'projekt', 'przedsięwzięcie', 'zmienna', 'klasyfikacja', 'zbiór', 'algorytm', 'system', 'metoda', 'wynik', 'zadanie', 'kategoria',
  'wspólnota', 'bank', 'kancelaria', 'sklep', 'hurtownia', 'budynek', 'nieruchomość', 'lokal', 'teren', 'dokument', 'umowa', 'decyzja', 'wniosek',
  'ustawa', 'przepis', 'związek', 'partia', 'samorząd', 'podmiot', 'zakład', 'klub', 'model', 'funkcja', 'cecha', 'relacja', 'aplikacja',
  'platforma', 'zmienne', 'dane',
);
const THING_DET = alt('ta', 'ten', 'to', 'nasza', 'nasz', 'wskazana', 'wskazany', 'powyższa', 'powyższy', 'przedmiotowa', 'przedmiotowy', 'cała', 'cały');
const RE_THING_HEAD = new RegExp(`^[ \\t"„(–-]*(?:\\d{1,2}[.)][ \\t]*)?(?:(?:${THING_DET})${SP8})?(?:${THING_NOM})${NLA}`);
const thingHead = (w: string, o: number): boolean => RE_THING_HEAD.test(clauseHead(w, o));
/**
 * Pytanie, pytanie zależne i warunek w członie przed frazą („Komisja zbada, czy był uprzednio
 * karany”, „Jeżeli kierowca przyjął mandat karny…”, „w jakich sytuacjach wszczęto procedurę”) albo
 * znak zapytania w tym samym zdaniu („Lekarz jest katolikiem?”): nie stwierdza faktu o osobie.
 * Nowe zdanie po „że” („…, czy wiadomo, że był karany”) już stwierdza.
 */
const RE_OPEN_BEFORE = new RegExp(
  `${NLB}(?:czy|jeżeli|jeśli|gdyby|o${SP8}ile)${NLA}(?:(?!${NLB}(?:że|iż)${NLA})[^.!?;\\n])*$|${NLB}(?:jak|w${SP8}jakich${SP8}[${LO}]+|w${SP8}jakiej${SP8}[${LO}]+)${SP8}$`,
  'i',
);
const RE_QUESTION_AHEAD = /^[^.!?\n]{0,160}\?/;
const openClause = (w: string, o: number, m: string): boolean =>
  RE_OPEN_BEFORE.test(lookBack(w, o, 120)) || RE_QUESTION_AHEAD.test(w.slice(o + m.length, o + m.length + 170));
/** Tytuł albo temat w wierszu przed frazą („Szkolenie: jak…”, „Temat: …”): treść programu, nie fakt. */
const RE_TITLE_LINE = new RegExp(
  `\\n[ \\t]*(?:\\d{1,2}[.)][ \\t]*)?(?:${alt('szkolenie', 'szkolenia', 'temat', 'tytuł', 'warsztat', 'warsztaty', 'kurs', 'webinar', 'program', 'konferencja', 'wykład', 'prezentacja', 'agenda')})(?:${SP8}[${LETTER}]+){0,2}${SP0}:[^\\n]*$`,
);
const titleLine = (w: string, o: number): boolean => RE_TITLE_LINE.test(o <= 160 ? `\n${lookBack(w, o, 160)}` : lookBack(w, o, 160));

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
  'wykonawca', 'podwykonawca', 'przewoźnik', 'przedsiębiorca', 'dostawca', 'oferent', 'kontrahent', 'pracodawca', 'zleceniobiorca', 'zleceniodawca',
  'drużyna', 'zespół', 'sprawca', 'kierowca', 'podatnik', 'płatnik', 'zarządca', 'operator', 'najemca', 'dzierżawca', 'sprzedawca', 'ubezpieczyciel',
);
const RE_KARAN_ROLE_HEAD = new RegExp(`^[ \\t"„(–-]*(?:\\d{1,2}[.)][ \\t]*)?(?:(?:${THING_DET})${SP8})?(?:${KARAN_ROLE})${NLA}(?:${SP8}[${LO}]+){0,3}${SP0}$`);
/** Karalność bez danej szczególnej: kara spoza prawa karnego albo podmiot w roli strony umowy czy rynku. */
function notCriminal(w: string, o: number, m: string): boolean {
  if (RE_KARAN_ROLE_HEAD.test(clauseHead(w, o))) return true;
  const k = /karan[ya]/.exec(m);
  return !!k && RE_NONCRIMINAL_AFTER.test(`${m.slice(k.index + k[0].length)}${w.slice(o + m.length, o + m.length + 60)}`);
}
/** Wymierzona kara z wysokością grzywny, zawieszeniem i okresem próby, cała pod jedną maską. */
const PENALTY_IMPOSED = `(?:łączną${WS})?karę${WS}(?:grzywny|aresztu|[^;\\n]{0,80}?(?:pozbawienia|ograniczenia)${WS}wolności)(?:${FINE_AMOUNT})?${SUSP}${WORK}`;
const penaltyRule = (w: string, o: number, m: string): boolean => RE_PENALTY_RULE_AFTER.test(w.slice(o + m.length, o + m.length + 80));
/** Przynależność bez danej szczególnej: podmiot rzeczowy („Spółka jest członkiem…”) albo partia osoby z urzędu. */
const memberNot = (w: string, o: number, m: string): boolean => thingHead(w, o) || (/partii/.test(m) && RE_PUBLIC_OFFICE_HEAD.test(clauseHead(w, o)));
/** Pobyt w zakładzie bez pozbawienia wolności: rzecz, zawód na początku członu albo cel wizyty po miejscu. */
const notInmate = (w: string, o: number, m: string): boolean =>
  thingHead(w, o) || RE_STAFF_HEAD.test(clauseHead(w, o)) || RE_VISIT_AFTER.test(w.slice(o + m.length, o + m.length + 80));

const EVENTS_SRC: AnchoredEvent[] = [
  // procedura „Niebieskie Karty” wszczęta albo prowadzona wobec konkretnej rodziny („w związku z czym
  // wszczęto procedurę Niebieskiej Karty”, „wobec którego od lutego prowadzona jest procedura”, „jest
  // objęta procedurą NK”); bezosobowy czasownik dokonany wskazuje zdarzenie sam, liczebnik i przepis nie
  ev(
    `(?:${alt('wszczęto', 'wszczęta', 'wszczęty', 'wszczął', 'wszczęła', 'wszczęli', 'wszczęły', 'założono', 'założona', 'założył', 'założyła', 'założyli', 'prowadzona', 'prowadzono', 'objęty', 'objęta', 'objęci', 'objęte', 'objęto', 'zgłoszono', 'zgłosił', 'zgłosiła', 'uruchomiono', 'uruchomiła', 'uruchomił')})${NK_GAP}(?:${WS}(?:do|w${WS}ramach))?${WS}${cap('procedur')}(?:ę|a|ą|y|ze)${WS}${NK_NAME}`,
    { self: true, proper: true, noTopic: true, reject: nkCount },
  ),
  // sama karta założona albo sporządzona wobec rodziny („Założono Niebieską Kartę”, „sporządziła
  // Niebieską Kartę – A”): biernik po czasowniku dokonanym, jak procedura wyżej
  ev(
    `(?:${alt('wszczęto', 'wszczęła', 'wszczął', 'założono', 'założyła', 'założył', 'założyli', 'sporządzono', 'sporządziła', 'sporządził', 'sporządzili')})${NK_GAP}${WS}(?:[„"«]${SP0})?${cap('niebieską')}${WS}${cap('kartę')}(?:${SP0}[”"»])?(?:${SP0}[–-]${SP0}[A-D]${NLA})?`,
    { self: true, proper: true, noTopic: true, reject: nkCount },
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
    reject: (w, o) => genericOsoba(w, o),
    // „postan.” kończy zdanie w podziale na zdania, więc sygnatura i sąd liczą się też tuż za frazą
    accept: (s, w, o, m) => RE_RULING.test(s) || RE_RULING.test(w.slice(o, o + m.length + 60)) || personRow(w, o),
  }),
  // żądanie albo orzeczenie wobec osoby nazwanej zaraz po rzeczowniku („ubezwłasnowolnienie całkowite
  // mojego ojca”, „o ograniczenie władzy rodzicielskiej Krystiana Gąsiora”); sam tytuł pisma i przepis zostają,
  // tak samo zasada z gołym krewnym („Ograniczenie władzy rodzicielskiej ojca następuje, gdy…”)
  ev(
    `(?:${cap('ubezwłasnowolnieni')}(?:e|a|u|em)(?:${WS}(?:całkowite|częściowe|całkowitego|częściowego|całkowitym|częściowym))?|(?:${cap('ograniczeni')}|${cap('pozbawieni')}|${cap('zawieszeni')})(?:e|a|u|em)${WS}(?:(?:mu|jej|im)${WS})?władzy${WS}rodzicielskiej)(?=${GEN_PERSON})`,
    { self: true, reject: (w, o, m) => RE_RULE_VERB_AFTER.test(w.slice(o + m.length, o + m.length + 70)) },
  ),
  // karalność jako orzeczenie o osobie („był w przeszłości karany za znęcanie się nad rodziną”, „został
  // prawomocnie skazany za jazdę…”, „uprzednio karany”): łącznik, przysłówek uprzedniości albo czyn po „za”;
  // zaprzeczenie („nie był karany”) i bezokolicznik w wymaganiu („nie może być skazany”) zostają
  ev(`(?<=${NLB}(?:${COPULA})${SPN})(?:(?:${KAR_ADV})${WS}){0,2}${KARAN}${KARAN_TAIL}`, {
    self: true,
    citations: true,
    noTopic: true,
    reject: (w, o, m) => RE_NEG_COPULA.test(lookBack(w, o, 40)) || thingHead(w, o) || notCriminal(w, o, m),
  }),
  ev(`(?:(?:${KAR_ADV})${WS}){1,2}${KARAN}${KARAN_TAIL}|${cap('karan')}(?:y|a)${WS}${CZYN}(?:${WS}na${WS}${KARA})?|${cap('skazan')}(?:y|a)${WS}(?:prawomocnym${WS})?(?:wyrokiem|${CZYN})`, {
    citations: true,
    reject: (w, o, m) => RE_NEG_COPULA.test(lookBack(w, o, 40)) || /(?:^|[^\p{L}])(?:nie|być)[ \t]+$/iu.test(lookBack(w, o, 12)) || thingHead(w, o) || notCriminal(w, o, m),
  }),
  // odbywanie kary przez osobę („od sierpnia odbywa karę pozbawienia wolności”, „odsiaduje karę”); nazwa
  // zakładu po frazie zostaje, a „osób odbywających karę” to grupa
  ev(
    `(?:${alt('odbywa', 'odbywał', 'odbywała', 'odbywam', 'odbywałem', 'odbywałam', 'odsiaduje', 'odsiadywał', 'odsiadywała', 'odsiedział', 'odsiedziała', 'odbył', 'odbyła')})${WS}(?:(?:już|obecnie|teraz)${WS})?karę(?:${WS}(?:dożywotniego${WS})?(?:pozbawienia${WS}wolności|ograniczenia${WS}wolności|aresztu|więzienia|\\d{1,2}${WS}(?:lat|lata|roku|miesięcy|miesiące)(?:${WS}i${WS}\\d{1,2}${WS}(?:miesięcy|miesiące))?${WS}pozbawienia${WS}wolności))?`,
    { self: true, proper: true, reject: thingHead, accept: (_s, w, o) => personRow(w, o) },
  ),
  // pobyt w więzieniu po czasowniku osoby („przebywa obecnie w zakładzie karnym”, „napisał z więzienia
  // list”): zakryte miejsce, czasownik zostaje
  ev(`(?<=${NLB}(?:${PRISON_VERB})${SPN}(?:(?:${PRISON_ADV})${SP8}){0,2})${PRISON}`, {
    self: true,
    proper: true,
    noTopic: true,
    accept: (_s, w, o) => personRow(w, o),
    reject: notInmate,
  }),
  // osadzenie bez nazwy zakładu („Dariusz Kowalczyk jest osadzony od lipca 2024”)
  ev(`(?<=${NLB}(?:${COPULA})${SPN}(?:(?:obecnie|nadal|wciąż|już|ponownie|tymczasowo)${SP8})?)osadzon(?:y|a)`, { self: true, noTopic: true, reject: notInmate }),
  // wyrok za czyn przy osobie („(wyrok za kradzież z włamaniem)”, „dozór kuratora po wyroku za jazdę po alkoholu”)
  ev(`(?:${cap('dozór')}${WS}kuratora(?:${WS}sądowego)?${WS})?(?:po${WS})?${cap('wyrok')}(?:u|iem)?${WS}${CZYN}`, { citations: true, accept: (_s, w, o) => personRow(w, o) }),
  // sentencja wyroku karnego: uznanie winy, wymiar kary i środek karny wobec oskarżonego
  ev(`${cap('uznaj')}(?:e|ę)${WS}(?:(?:oskarżon|obwinion)${L}${WS})?za${WS}winn(?:ego|ą|ym|ych)(?:${WS}(?:popełnienia|dokonania)(?:${WS}(?:zarzucanego|zarzucanych|opisanego|opisanych))?(?:${WS}(?:mu|jej|im))?(?:${WS}(?:czynu|czynów|przestępstwa|przestępstw|wykroczenia|wykroczeń)))?`, {
    self: true,
    citations: true,
  }),
  // wymiar kary wobec osoby: z adresatem przy czasowniku („wymierza mu karę”, „wymierzył oskarżonemu”)
  // czasownik wskazuje osobę sam; bez adresata („sąd wymierzył karę 3 lat … z naruszeniem art. 53 k.k.”
  // w komentarzu do orzecznictwa) potrzebna jest osoba w zdaniu, jak przy innych zdarzeniach
  ev(`(?<=${NLB}${cap('wymierz')}(?:a|ył|yła|ono)${SP8}(?:mu|jej|im|oskarżon[${LO}]{0,4}|obwinion[${LO}]{0,4})${SP8})${PENALTY_IMPOSED}`, {
    self: true,
    citations: true,
    noTopic: true,
    reject: penaltyRule,
  }),
  ev(`(?<=${NLB}${cap('wymierz')}(?:a|ył|yła|ono)${SP8})${PENALTY_IMPOSED}`, { citations: true, noTopic: true, reject: penaltyRule }),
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
    reject: thingHead,
    accept: (sentence, w, o) => RE_FINE_TAKEN.test(sentence) || personRow(w, o),
  }),
  // postępowanie karne albo w sprawie nieletniego wobec osoby („Uczeń jest objęty postępowaniem przed
  // Sądem Rejonowym…, III Wydział Rodzinny i Nieletnich”)
  ev(`(?<=${NLB}(?:${COPULA})${SPN})objęt(?:y|a)${WS}postępowaniem(?:${WS}(?:karnym|przygotowawczym)|(?!${WS}[${LO}]{3,}ym${NLA}))(?=[^.;\\n]{0,90}(?:karn|przygotowawcz|[Nn]ieletni|demoralizacj|czyn${WS}karaln))`, {
    self: true,
    citations: true,
    noTopic: true,
    reject: thingHead,
  }),
  // wyznanie po łączniku albo zaraz po osobie („jest wyznania greckokatolickiego”, „matka wyznania prawosławnego”)
  ev(`(?<=${NLB}(?:${COPULA}|są|byli|były|${alt('jesteśmy', 'jesteście', 'byliśmy', 'byłyśmy')}|${alt(...REL_PERSON_NOUN.split('|'))})(?:${SP8}(?:rodziną|osobą|osobami))?${SPN})wyznania${WS}(?:${REL_ADJ_GEN})`, { self: true, noTopic: true, reject: thingHead }),
  // wyznanie jako orzecznik („jest osobą głęboko wierzącą, praktykującą katoliczką”, „rodzina to Świadkowie Jehowy”)
  ev(
    `(?<=${NLB}(?:${COPULA}|są|byli|były|to)${SPN})(?:osobą${WS}(?:(?:głęboko|bardzo|silnie)${WS})?(?:wierzącą|religijną|niewierzącą|niereligijną|bezwyznaniową)(?:${SP0},${WS}(?:(?:praktykującą|niepraktykującą|wierzącą)${WS})?(?:${REL_NOUN_INS}))?|(?:(?:praktykując|niepraktykując|wierząc|gorliw)(?:ą|ym)${WS})?(?:${REL_NOUN_INS}))`,
    { self: true, proper: true, noTopic: true, reject: thingHead },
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
  ev(`(?<=${NLB}(?:${COPULA}|są)${SPN})(?:${ORIENT})`, { self: true, noTopic: true, reject: thingHead }),
  ev(`${cap('orientacj')}(?:a|i|ę|ą)${WS}(?:seksualn(?:a|ej|ą)${WS})?(?:homoseksualn|biseksualn)${L}`),
  // przynależność do związku zawodowego albo partii („jest członkiem NSZZ „Solidarność””, „należy do ZNP”)
  ev(`(?<=${NLB}(?:${COPULA})${SPN}(?:(?:aktywnym|aktywną|szeregowym|szeregową)${SP8})?)(?:członki(?:em|nią)|członkiem)${WS}${UNION}`, { proper: true, reject: memberNot }),
  ev(`(?<=${NLB}${cap('należ')}(?:y|ał|ała|ę|ałem|ałam)${SP8})do${WS}${UNION}`, { proper: true, reject: memberNot }),
];

/** Każde zdarzenie odrzuca też zdanie względne o grupie, podmiot ustawowy, pytanie, warunek i tytuł (patrz wyżej). */
const EVENTS: AnchoredEvent[] = EVENTS_SRC.map((e) => {
  const own = e.reject;
  return {
    ...e,
    reject: (w, o, m, st, mask) => genericRelative(w, o) || roleSubject(w, o) || openClause(w, o, m) || titleLine(w, o) || (own?.(w, o, m, st, mask) ?? false),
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

/** Dwie sąsiednie maski danych szczególnych („[…] [DANE SZCZEGÓLNE]”) to jedna wzmianka. */
function mergeAdjacent(text: string, mask: string): string {
  const M = escapeRe(mask);
  // Sąd i wyrok bez daty ani sygnatury między karalnością a czynem („został […] wyrokiem Sądu
  // Rejonowego w Sieradzu […]”) to wnętrze jednej wzmianki; kropka w dacie albo sygnaturze zostawia oba.
  return text.replace(new RegExp(`${M}(?:[ \\t]{1,4}(?:(?:prawomocnym|nieprawomocnym)[ \\t]{1,4})?wyrok(?:iem|u)?[ \\t]{1,4}[^.;:!?\\n[\\]]{0,100}?)?(?:[ \\t]{1,4}${M})+`, 'g'), mask);
}

const countOf = (text: string, mask: string): number => text.split(mask).length - 1;

export function passSensitive(ctx: RedactCtx): void {
  if (!ctx.on('DANE-SZCZEGOLNE')) return;
  const mask = ctx.M['DANE-SZCZEGOLNE'];
  const before = countOf(ctx.text, mask);
  // Trafienia liczone na końcu, z masek widocznych w tekście: dalszy opis skazania i sklejenie
  // sąsiednich masek nie mogą zawyżyć liczby w `found` względem tekstu.
  const local: RedactCtx = { ...ctx, hit: () => mask };
  maskAnchoredEvents(local, EVENTS, 'DANE-SZCZEGOLNE');
  ctx.text = mergeAdjacent(maskTails(local.text, mask), mask);
  for (let n = countOf(ctx.text, mask) - before; n > 0; n--) ctx.bump('DANE-SZCZEGOLNE');
}
