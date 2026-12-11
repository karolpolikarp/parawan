// Choroba po przyimku przyczynowym („z powodu”, „z uwagi na”, „ze względu na”, „w związku z”, „na skutek”,
// „wskutek”) przy konkretnej osobie. Dwie przyczyny wycieku:
// - rzeczownik „świadczenie” był brany za usługodawcę („świadczy usługi”), więc „Przyznano Annie
//   Kowalskiej świadczenie z powodu nerwicy” zostawało jawne, a to samo zdanie z „zasiłek” było zakryte;
// - po wycięciu frazy przyimek sprzed niej stawał przed „strony” („z uwagi na nerwicę strony”) i zdanie
//   wyglądało jak „na stronie”, „ze strony”.
// Usługodawca, przepis, statystyka, nagłówek, inne znaczenie słów i obie strony umowy zostają jak dotąd.
// Poprawki po kontroli: świadczeniobiorcy w liczbie mnogiej (grupa), umowa usługodawcy z NFZ, praca
// osoby („nie świadczy pracy”), odbiorca usługi („wymaga świadczenia usług”) i „strony” w dopełniaczu
// przed przymiotnikiem, narzędnikiem albo spójnikiem (poza podmiotem szeregowym „strony oraz
// pełnomocnicy ustalą”).
import { expect, test } from 'vitest';
import { redactPII } from './index';

const Z = '[DANE O ZDROWIU]';
const N = '[IMIĘ I NAZWISKO]';

type Przypadek = 'gen' | 'acc' | 'ins';
const PRZYIMKI: [string, Przypadek][] = [
  ['z powodu', 'gen'],
  ['z uwagi na', 'acc'],
  ['ze względu na', 'acc'],
  ['w związku z', 'ins'],
  ['na skutek', 'gen'],
  ['wskutek', 'gen'],
];
const ROZPOZNANIA: Record<Przypadek, string>[] = [
  { gen: 'nerwicy', acc: 'nerwicę', ins: 'nerwicą' },
  { gen: 'depresji', acc: 'depresję', ins: 'depresją' },
  { gen: 'cukrzycy', acc: 'cukrzycę', ins: 'cukrzycą' },
  { gen: 'schizofrenii', acc: 'schizofrenię', ins: 'schizofrenią' },
  { gen: 'padaczki', acc: 'padaczkę', ins: 'padaczką' },
  { gen: 'astmy', acc: 'astmę', ins: 'astmą' },
  { gen: 'autyzmu', acc: 'autyzm', ins: 'autyzmem' },
  {
    gen: 'stwardnienia rozsianego',
    acc: 'stwardnienie rozsiane',
    ins: 'stwardnieniem rozsianym',
  },
  { gen: 'choroby Alzheimera', acc: 'chorobę Alzheimera', ins: 'chorobą Alzheimera' },
  { gen: 'udaru mózgu', acc: 'udar mózgu', ins: 'udarem mózgu' },
];
const ramy = (slowo: string): string[] =>
  PRZYIMKI.flatMap(([p, c]) =>
    ROZPOZNANIA.map((d) => `Przyznano Annie Kowalskiej ${slowo} ${p} ${d[c]}.`),
  );

test('przyczyna: „świadczenie” przy osobie zakryte tak samo jak „zasiłek” (6 przyimków, 10 rozpoznań)', () => {
  const swiadczenie = ramy('świadczenie');
  const zasilek = ramy('zasiłek');
  const rozne: string[] = [];
  swiadczenie.forEach((s, i) => {
    const a = redactPII(s).redacted;
    const b = redactPII(zasilek[i]).redacted;
    // porównanie struktury wyniku: to samo zdanie po zamianie słowa na wspólny znak
    if (a.replace('świadczenie', '…') !== b.replace('zasiłek', '…') || !b.includes(Z))
      rozne.push(`${a} | ${b}`);
  });
  expect(rozne).toEqual([]);
});

/** Rzeczownik „świadczenie” (zasiłek, renta, pomoc osoby) i odbiorca świadczenia: choroba zakryta. */
const ZAKRYTE_SWIADCZENIE: [string, string][] = [
  [
    'Annie Kowalskiej przyznano świadczenie z uwagi na cukrzycę.',
    `${N} przyznano świadczenie z uwagi na ${Z}.`,
  ],
  [
    'Odmówiono Annie Kowalskiej świadczenia ze względu na nerwicę.',
    `Odmówiono ${N} świadczenia ze względu na ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń w związku z depresją.',
    `Pani ${N} korzysta ze świadczeń w związku z ${Z}.`,
  ],
  [
    'Wnioskodawczyni pobiera świadczenie z powodu nerwicy.',
    `Wnioskodawczyni pobiera świadczenie z powodu ${Z}.`,
  ],
  ['Synowi przyznano świadczenie z powodu autyzmu.', `Synowi przyznano świadczenie z powodu ${Z}.`],
  [
    'Pan Jan Nowak otrzymał świadczenie z ZUS z powodu nerwicy.',
    `Pan ${N} otrzymał świadczenie z ZUS z powodu ${Z}.`,
  ],
  [
    'Przyznano Annie Kowalskiej świadczenie w związku z leczeniem onkologicznym.',
    `Przyznano ${N} świadczenie w związku z ${Z}.`,
  ],
  // „świadczenie pracy” to praca tej osoby, nie usługa
  [
    'Pan Jan Nowak jest niezdolny do świadczenia pracy z powodu depresji.',
    `Pan ${N} jest niezdolny do świadczenia pracy z powodu ${Z}.`,
  ],
  // odbiorca świadczenia nie jest usługodawcą
  [
    'Świadczeniobiorca pobiera zasiłek z powodu depresji.',
    `Świadczeniobiorca pobiera zasiłek z powodu ${Z}.`,
  ],
  // nazwy świadczeń z ustaw („pomocy materialnej”, „pomocy społecznej”) to pomoc dla osoby
  [
    'Pani Anna Kowalska pobiera świadczenie pomocy materialnej z powodu astmy.',
    `Pani ${N} pobiera świadczenie pomocy materialnej z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń pomocy społecznej z powodu schizofrenii.',
    `Pani ${N} korzysta ze świadczeń pomocy społecznej z powodu ${Z}.`,
  ],
];

/** Choroba strony postępowania zaraz przed „strony”, „strona” po przyimku kończącym się na „na” albo „z”. */
const ZAKRYTE_STRONA: [string, string][] = [
  ['Zasiłek przyznano z uwagi na nerwicę strony.', `Zasiłek przyznano z uwagi na ${Z} strony.`],
  ['Zasiłek przyznano w związku z nerwicą strony.', `Zasiłek przyznano w związku z ${Z} strony.`],
  [
    'Zasiłek przyznano ze względu na nerwicę strony.',
    `Zasiłek przyznano ze względu na ${Z} strony.`,
  ],
  [
    'Świadczenie przyznano z uwagi na nerwicę strony.',
    `Świadczenie przyznano z uwagi na ${Z} strony.`,
  ],
  [
    'Świadczenie przyznano w związku z nerwicą strony.',
    `Świadczenie przyznano w związku z ${Z} strony.`,
  ],
  [
    'Z uwagi na nerwicę strony postępowanie zawieszono.',
    `Z uwagi na ${Z} strony postępowanie zawieszono.`,
  ],
  [
    'Ze względu na depresję strony organ wyznaczył nowy termin.',
    `Ze względu na ${Z} strony organ wyznaczył nowy termin.`,
  ],
];

/** Usługodawca: fraza nazywa usługę albo przedmiot pracy (wynik jak przed zmianą). */
const JAWNE_USLUGODAWCA: [string, string][] = [
  [
    'Pan Jan Nowak jest świadczeniodawcą terapii depresji.',
    `Pan ${N} jest świadczeniodawcą terapii depresji.`,
  ],
  [
    'Pan Jan Nowak, świadczeniodawca leczenia uzależnień, złożył ofertę.',
    `Pan ${N}, świadczeniodawca leczenia uzależnień, złożył ofertę.`,
  ],
  [
    'Pani Anna Kowalska świadcząca usługi z zakresu terapii depresji złożyła ofertę.',
    `Pani ${N} świadcząca usługi z zakresu terapii depresji złożyła ofertę.`,
  ],
  [
    'Ośrodek świadczy usługi całodobowej opieki pielęgniarskiej.',
    'Ośrodek świadczy usługi całodobowej opieki pielęgniarskiej.',
  ],
  [
    'Fundacja świadczy pomoc osobom z powodu depresji.',
    'Fundacja świadczy pomoc osobom z powodu depresji.',
  ],
  [
    'Pan Nowak świadczy usługi opiekuńcze z powodu depresji podopiecznych.',
    `Pan ${N} świadczy usługi opiekuńcze z powodu depresji podopiecznych.`,
  ],
  [
    'Pan Jan Nowak zajmuje się świadczeniem pomocy osobom z depresją.',
    `Pan ${N} zajmuje się świadczeniem pomocy osobom z depresją.`,
  ],
  [
    'Przedmiotem umowy z Panem Janem Nowakiem jest świadczenie specjalistycznych usług opiekuńczych dla osób z zaburzeniami psychicznymi.',
    `Przedmiotem umowy z Panem ${N} jest świadczenie specjalistycznych usług opiekuńczych dla osób z zaburzeniami psychicznymi.`,
  ],
];

/** Przepis, statystyka, warunek, nagłówek i inne znaczenie słów: bez osoby, której dotyczy choroba. */
const JAWNE_BEZ_OSOBY: string[] = [
  'Świadczenie z powodu choroby zawodowej przysługuje pracownikowi.',
  'Świadczenie przysługuje osobie, która nie pracuje z powodu nerwicy.',
  'W 2025 r. przyznano 120 świadczeń z powodu chorób nowotworowych.',
  'Według danych ZUS świadczenia z powodu depresji pobiera 12 tys. osób.',
  'Liczba świadczeń z powodu depresji wzrosła o 20 proc.',
  'Jeżeli świadczenie przyznano z powodu nerwicy, organ może je cofnąć.',
  'Rozdział 3. Świadczenia z powodu niepełnosprawności.',
  'Gmina wypłaca świadczenia z powodu depresji mieszkańców.',
  'Spadek sprzedaży z powodu depresji gospodarczej.',
  'Świadczenie wstrzymano z powodu awarii systemu.',
  'Wniosek o zasiłek z uwagi na nerwicę opublikowano na stronie internetowej urzędu.',
  'Zasiłek przyznano z uwagi na nerwicę, z drugiej strony brak dochodu.',
];

/**
 * Strony umowy: „strony” jako podmiot w liczbie mnogiej (orzeczenie w czasie przeszłym albo przyszłym)
 * i „strona” w mianowniku zaraz za frazą.
 */
const JAWNE_STRONY_UMOWY: string[] = [
  'W związku z COVID-19 strony zawarły aneks do umowy.',
  'Z uwagi na COVID-19 strony przedłużyły termin wykonania umowy.',
  'W związku z COVID-19 strony nie doszły do porozumienia.',
  'W związku z COVID-19 strony w drodze negocjacji ustaliły nowy termin.',
  'W związku z COVID-19 strony ustalą nowy harmonogram.',
  'Z uwagi na grypę strony mogłyby przełożyć spotkanie.',
  'Z uwagi na COVID-19 strona zamawiająca przedłużyła termin.',
  'W związku z COVID-19 strona, która nie może wykonać umowy, niezwłocznie informuje drugą stronę.',
];

test.each([...ZAKRYTE_SWIADCZENIE, ...ZAKRYTE_STRONA])(
  'przyczyna: choroba osoby zakryta: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each(JAWNE_USLUGODAWCA)('przyczyna: usługodawca zostaje jawny: %s', (input, expected) => {
  expect(redactPII(input).redacted).toBe(expected);
});

test.each([...JAWNE_BEZ_OSOBY, ...JAWNE_STRONY_UMOWY])(
  'przyczyna: bez osoby, której dotyczy choroba, tekst bez zmian: %s',
  (input) => {
    expect(redactPII(input).redacted).toBe(input);
  },
);

// ── Poprawki po kontroli adwersarialnej ──

/** Praca osoby („nie świadczy pracy”, „przestał świadczyć pracę”): czasownik bez usługi, choroba zakryta. */
const ZAKRYTE_PRACA: [string, string][] = [
  [
    'Pan Jan Nowak od 3 marca 2025 r. nie świadczy pracy z powodu depresji.',
    `Pan ${N} od 3 marca 2025 r. nie świadczy pracy z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska od maja nie świadczy pracy z powodu depresji.',
    `Pani ${N} od maja nie świadczy pracy z powodu ${Z}.`,
  ],
  [
    'Pracownik Jan Nowak przestał świadczyć pracę wskutek udaru mózgu.',
    `Pracownik ${N} przestał świadczyć pracę wskutek ${Z}.`,
  ],
  [
    'Pani Anna Kowalska nie może świadczyć pracy ze względu na stwardnienie rozsiane.',
    `Pani ${N} nie może świadczyć pracy ze względu na ${Z}.`,
  ],
];

/**
 * Odbiorca usługi: „świadczenie usług”, „świadczenia opieki” po czasowniku odbioru albo z osobą
 * w celowniku, i pacjent przy formule „świadczeń opieki zdrowotnej w rodzaju …”.
 */
const ZAKRYTE_ODBIORCA: [string, string][] = [
  [
    'Pani Anna Kowalska wymaga świadczenia usług opiekuńczych z powodu choroby Alzheimera.',
    `Pani ${N} wymaga świadczenia usług opiekuńczych z powodu ${Z}.`,
  ],
  [
    'Panu Janowi Nowakowi przyznano świadczenie usług opiekuńczych z powodu choroby Alzheimera.',
    `Panu ${N} przyznano świadczenie usług opiekuńczych z powodu ${Z}.`,
  ],
  [
    'Przyznano Pani Annie Kowalskiej świadczenie usług opiekuńczych z powodu choroby Alzheimera.',
    `Przyznano Pani ${N} świadczenie usług opiekuńczych z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska otrzymuje świadczenia opieki długoterminowej z powodu choroby Alzheimera.',
    `Pani ${N} otrzymuje świadczenia opieki długoterminowej z powodu ${Z}.`,
  ],
  [
    'Pan Jan Nowak korzysta ze świadczenia usług opiekuńczych z powodu udaru mózgu.',
    `Pan ${N} korzysta ze świadczenia usług opiekuńczych z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska ubiega się o świadczenie usług opiekuńczych z powodu stwardnienia rozsianego.',
    `Pani ${N} ubiega się o świadczenie usług opiekuńczych z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pani ${N} korzysta ze świadczeń opieki zdrowotnej w rodzaju ${Z}.`,
  ],
  [
    'Pacjentce Annie Kowalskiej udzielono świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pacjentce ${N} udzielono świadczeń opieki zdrowotnej w rodzaju ${Z}.`,
  ],
  [
    'Lekarz udzielił Pani Annie Kowalskiej świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Lekarz udzielił Pani ${N} świadczeń opieki zdrowotnej w rodzaju ${Z}.`,
  ],
  // okno usługodawcy dalej 4 wyrazy, jak przed zawężeniem rzeczownika
  [
    'Lek. Jan Nowak udziela świadczeń opieki zdrowotnej w zakresie leczenia depresji.',
    `Lek. ${N} udziela świadczeń opieki zdrowotnej w zakresie leczenia ${Z}.`,
  ],
];

/** Świadczeniobiorca w liczbie pojedynczej dalej jest osobą. */
const ZAKRYTE_SWIADCZENIOBIORCA: [string, string][] = [
  [
    'Świadczeniobiorcę z depresją skierowano do psychologa.',
    `Świadczeniobiorcę z ${Z} skierowano do psychologa.`,
  ],
  [
    'Ze świadczeniobiorcą chorującym na schizofrenię przeprowadzono rozmowę.',
    `Ze świadczeniobiorcą chorującym na ${Z} przeprowadzono rozmowę.`,
  ],
];

/**
 * Stan obecny (backlog): „strony” w dopełniaczu, za którymi stoi przymiotnik albo rzeczownik
 * z orzeczeniem innego podmiotu („biegły psychiatra sporządził”) albo spójnik („strony oraz …”). Poprawka
 * z rund 1–2 wycofana (zawężenie zakresu zadania): wynik jak w 0f03c8a i w main, choroba jawna.
 */
const STAN_OBECNY_STRONA_DOPELNIACZ: string[] = [
  'Z uwagi na schizofrenię strony biegły psychiatra sporządził opinię w jej miejscu zamieszkania.',
  'W związku z chorobą psychiczną strony biegły lekarz wydał opinię.',
  'Z uwagi na chorobę psychiczną strony decyzją z dnia 5 maja 2025 r. zawieszono postępowanie.',
  'W związku z nerwicą strony sprawą zajmuje się kurator.',
  'Z uwagi na depresję strony objęto pomocą jej dzieci.',
  'Z uwagi na chorobę psychiczną strony materiały sprawy przekazano biegłemu.',
  'Z uwagi na depresję strony w ubiegły piątek przesłuchanie odwołano.',
  'Z uwagi na chorobę Alzheimera strony cały majątek zarządzany jest przez kuratora.',
  'Świadczenie przyznano z uwagi na nerwicę strony oraz trudną sytuację materialną.',
  'Zasiłek przyznano z uwagi na depresję strony oraz niską emeryturę.',
  'Zasiłek przyznano z uwagi na depresję strony i zaległy czynsz.',
  'Pomoc przyznano z uwagi na chorobę Alzheimera strony oraz jej stały brak dochodu.',
];

/** Usługodawca: umowa z NFZ, dopełnienie „świadczeń” po czasowniku i „świadczenie usług” za wynagrodzenie. */
const JAWNE_USLUGODAWCA_POPRAWKI: [string, string][] = [
  [
    'Pani Anna Kowalska ma podpisaną umowę na świadczenia opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pani ${N} ma podpisaną umowę na świadczenia opieki zdrowotnej w rodzaju leczenie uzależnień.`,
  ],
  [
    'Pani Anna Kowalska zawarła kontrakt na świadczenia w rodzaju leczenie uzależnień.',
    `Pani ${N} zawarła kontrakt na świadczenia w rodzaju leczenie uzależnień.`,
  ],
  [
    'Pani Anna Kowalska zawarła umowę na świadczenia w rodzaju opieka psychiatryczna i leczenie uzależnień.',
    `Pani ${N} zawarła umowę na świadczenia w rodzaju opieka psychiatryczna i leczenie uzależnień.`,
  ],
  [
    'Lek. Jan Nowak udziela świadczeń opieki zdrowotnej w rodzaju leczenie psychiatryczne.',
    `Lek. ${N} udziela świadczeń opieki zdrowotnej w rodzaju leczenie psychiatryczne.`,
  ],
  [
    'Pan Jan Nowak realizuje świadczenia opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pan ${N} realizuje świadczenia opieki zdrowotnej w rodzaju leczenie uzależnień.`,
  ],
  [
    'Pan Jan Nowak świadczy pomoc psychologiczną osobom z depresją.',
    `Pan ${N} świadczy pomoc psychologiczną osobom z depresją.`,
  ],
  [
    'Pani Anna Kowalska świadczy pracę w poradni leczenia uzależnień.',
    `Pani ${N} świadczy pracę w poradni leczenia uzależnień.`,
  ],
  [
    'Pani Anna Kowalska otrzymała dotację na świadczenie usług opiekuńczych dla osób z chorobą Alzheimera.',
    `Pani ${N} otrzymała dotację na świadczenie usług opiekuńczych dla osób z chorobą Alzheimera.`,
  ],
  [
    'Pan Jan Nowak otrzymuje wynagrodzenie za świadczenie usług opiekuńczych osobom z chorobą Alzheimera.',
    `Pan ${N} otrzymuje wynagrodzenie za świadczenie usług opiekuńczych osobom z chorobą Alzheimera.`,
  ],
  [
    'Panu Janowi Nowakowi zlecono świadczenie usług opiekuńczych osobom z chorobą Alzheimera.',
    `Panu ${N} zlecono świadczenie usług opiekuńczych osobom z chorobą Alzheimera.`,
  ],
  [
    'Pani Anna Kowalska spełnia wymagania świadczenia usług terapii uzależnień.',
    `Pani ${N} spełnia wymagania świadczenia usług terapii uzależnień.`,
  ],
];

/** Świadczeniobiorcy w liczbie mnogiej: grupa w statystyce, nagłówku i regule, a nie konkretna osoba. */
const JAWNE_GRUPA: string[] = [
  'Tabela 2. Świadczeniobiorcy z powodu depresji według wieku.',
  'Świadczeniobiorcy z cukrzycą stanowili w 2025 r. 14% pacjentów poradni.',
  'Większość świadczeniobiorców z cukrzycą to osoby po 60. roku życia.',
  'Świadczeniobiorcom z cukrzycą wydano 300 glukometrów.',
  'Świadczeniobiorcami z depresją opiekuje się pięciu psychologów.',
];

/** Obie strony umowy jako podmiot: dopełnienie na „-ał” i drugie zdanie po spójniku nie zmieniają podmiotu. */
const JAWNE_STRONY_PODMIOT: string[] = [
  'W związku z COVID-19 strony zawarły aneks i ustaliły nowy termin.',
  'W związku z COVID-19 strony zawarły aneks i sąd umorzył postępowanie.',
  'W związku z COVID-19 strony zawarły aneks, który został podpisany elektronicznie.',
  'W związku z COVID-19 strony wzięły udział w mediacji.',
  'Z uwagi na COVID-19 strony przekazały materiał dowodowy elektronicznie.',
  'W związku z COVID-19 strony wniosły nowy kapitał do spółki.',
  'W związku z COVID-19 strony umowy zawarły aneks nr 2.',
  'W związku z COVID-19 strony postępowania zostały zawiadomione o zmianie terminu.',
  'W związku z COVID-19 strony zgodnie ustalą nowy termin.',
  // podmiot szeregowy: rzeczownik osobowy w liczbie mnogiej zaraz po spójniku
  'W związku z COVID-19 strony oraz pełnomocnicy ustalą nowy termin.',
  'W związku z COVID-19 strony oraz ich pełnomocnicy ustalą nowy termin.',
  'Z uwagi na COVID-19 strony i świadkowie nie stawili się na rozprawę.',
  'W związku z COVID-19 strony oraz uczestnicy postępowania zawarli ugodę.',
];

/**
 * „Świadczeniobiorcy” w liczbie pojedynczej (dopełniacz, celownik, miejscownik) i forma żeńska to
 * jedna osoba, także w luce za czasownikiem usługodawcy („Lekarz wystawił świadczeniobiorcy …”).
 */
const ZAKRYTE_SWIADCZENIOBIORCA_POJEDYNCZA: [string, string][] = [
  [
    'Świadczeniobiorcy przyznano zasiłek celowy na zakup leków w związku z leczeniem depresji.',
    `Świadczeniobiorcy przyznano zasiłek celowy na zakup leków w związku z leczeniem ${Z}.`,
  ],
  [
    'Świadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej choroby nowotworowej.',
    `Świadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej ${Z}.`,
  ],
  [
    'Świadczeniobiorcy wydano skierowanie do poradni zdrowia psychicznego z powodu nerwicy.',
    `Świadczeniobiorcy wydano skierowanie do poradni zdrowia psychicznego z powodu ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorcy uległ pogorszeniu w związku z postępującą chorobą Parkinsona.',
    `Stan zdrowia świadczeniobiorcy uległ pogorszeniu w związku z ${Z}.`,
  ],
  [
    'Ze względu na depresję świadczeniobiorcy postępowanie zawieszono.',
    `Ze względu na ${Z} świadczeniobiorcy postępowanie zawieszono.`,
  ],
  [
    'Z uwagi na schizofrenię świadczeniobiorcy wywiad przeprowadzono w obecności opiekuna.',
    `Z uwagi na ${Z} świadczeniobiorcy wywiad przeprowadzono w obecności opiekuna.`,
  ],
  [
    'W ocenie świadczeniobiorcy pogorszenie nastąpiło w wyniku nawrotu depresji.',
    `W ocenie świadczeniobiorcy pogorszenie nastąpiło w wyniku nawrotu ${Z}.`,
  ],
  [
    'Sytuacja świadczeniobiorcy jest trudna z powodu przewlekłej choroby nerek.',
    `Sytuacja świadczeniobiorcy jest trudna z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Świadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Pan Jan Nowak złożył wniosek o zasiłek okresowy.\nZe względu na depresję świadczeniobiorcy postępowanie zawieszono do czasu uzupełnienia dokumentacji.',
    `Pan ${N} złożył wniosek o zasiłek okresowy.\nZe względu na ${Z} świadczeniobiorcy postępowanie zawieszono do czasu uzupełnienia dokumentacji.`,
  ],
  [
    'Świadczeniobiorcy w chwili złożenia wniosku przysługiwał zasiłek z powodu depresji.',
    `Świadczeniobiorcy w chwili złożenia wniosku przysługiwał zasiłek z powodu ${Z}.`,
  ],
  // forma żeńska
  [
    'Świadczeniobiorczyni otrzymała zasiłek w związku z nerwicą.',
    `Świadczeniobiorczyni otrzymała zasiłek w związku z ${Z}.`,
  ],
  [
    'Świadczeniobiorczynię skierowano do poradni z powodu depresji.',
    `Świadczeniobiorczynię skierowano do poradni z powodu ${Z}.`,
  ],
  [
    'Ze świadczeniobiorczynią przeprowadzono rozmowę w związku z jej uzależnieniem od alkoholu.',
    `Ze świadczeniobiorczynią przeprowadzono rozmowę w związku z jej ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorczyni pogorszył się w związku z udarem.',
    `Stan zdrowia świadczeniobiorczyni pogorszył się w związku z ${Z}.`,
  ],
  // celownik w luce za czasownikiem usługodawcy
  [
    'Lekarz wystawił świadczeniobiorcy zwolnienie lekarskie.',
    `Lekarz wystawił świadczeniobiorcy ${Z}.`,
  ],
  [
    'Lekarz wystawił świadczeniobiorczyni zwolnienie lekarskie.',
    `Lekarz wystawił świadczeniobiorczyni ${Z}.`,
  ],
  [
    'Ośrodek zapewnił świadczeniobiorcy pobyt w hospicjum.',
    `Ośrodek zapewnił świadczeniobiorcy ${Z}.`,
  ],
  [
    'Pracownik socjalny zorganizował świadczeniobiorcy transport na dializy.',
    `Pracownik socjalny zorganizował świadczeniobiorcy transport na ${Z}.`,
  ],
  [
    'PCPR dofinansował świadczeniobiorcy zakup aparatu słuchowego.',
    `PCPR dofinansował świadczeniobiorcy zakup ${Z}.`,
  ],
  [
    'Lekarz orzecznik wydał świadczeniobiorcy orzeczenie o niepełnosprawności.',
    `Lekarz orzecznik wydał świadczeniobiorcy ${Z}.`,
  ],
  // pułapki: orzeczenie w liczbie mnogiej należy do innego podmiotu niż „świadczeniobiorcy”
  [
    'Do świadczeniobiorcy przyjechali ratownicy w związku z udarem.',
    `Do świadczeniobiorcy przyjechali ratownicy w związku z ${Z}.`,
  ],
  [
    'Opiekunowie świadczeniobiorcy przedstawili dokumentację leczenia psychiatrycznego.',
    `Opiekunowie świadczeniobiorcy przedstawili dokumentację ${Z}.`,
  ],
  [
    'Świadczeniobiorcy lekarze wystawili zwolnienie lekarskie.',
    `Świadczeniobiorcy lekarze wystawili ${Z}.`,
  ],
];

/**
 * Liczba mnoga „świadczeniobiorcy” na początku zdania albo wiersza (także po zaimku albo imiesłowie
 * określającym) z orzeczeniem w liczbie mnogiej zostaje grupą.
 */
const JAWNE_GRUPA_MNOGA: string[] = [
  'Świadczeniobiorcy objęci programem leczenia uzależnień stanowili 5% ogółu.',
  'Świadczeniobiorcy oczekujący na leczenie uzależnień zostali wpisani na listę.',
  'Tabela 2.\nŚwiadczeniobiorcy z powodu depresji według wieku.',
  'Świadczeniobiorcy z astmą\nstanowili 5% pacjentów poradni.',
  'Niepełnosprawni świadczeniobiorcy z chorobą Alzheimera korzystali z usług opiekuńczych.',
];

/**
 * „Strony” w dopełniaczu: dopełniacz albo przymiotnik po spójniku nie jest członem podmiotu (wynik jak
 * w 0f03c8a).
 */
const ZAKRYTE_STRONA_WTRACENIE: [string, string][] = [
  [
    'Z uwagi na depresję strony oraz zaległe opłaty czynszowe zostały umorzone.',
    `Z uwagi na ${Z} strony oraz zaległe opłaty czynszowe zostały umorzone.`,
  ],
  [
    'Z uwagi na depresję strony i męża dzieci zostały umieszczone w pieczy.',
    `Z uwagi na ${Z} strony i męża dzieci zostały umieszczone w pieczy.`,
  ],
  [
    'Z uwagi na depresję strony oraz jej dzieci wyjechały do babci.',
    `Z uwagi na ${Z} strony oraz jej dzieci wyjechały do babci.`,
  ],
  [
    'Z uwagi na nerwicę strony i dzieci wywiad przeprowadzono w domu.',
    `Z uwagi na ${Z} strony i dzieci wywiad przeprowadzono w domu.`,
  ],
];

/**
 * Obie strony jako podmiot: drugi człon podmiotu po „i”, „oraz”, „lub”, „ani”, „a także” (także osoba albo
 * organ w liczbie pojedynczej i wtrącona data) oraz drugie zdanie po „więc”, „dlatego”, „jednak”, „na co”.
 */
const JAWNE_STRONY_PODMIOT_SZEREG: string[] = [
  'W związku z COVID-19 strony oraz biegły zostali wezwani na inny termin.',
  'W związku z COVID-19 strony i ich pełnomocniczki stawiły się w maseczkach.',
  'W związku z COVID-19 strony oraz instytucje finansujące uzgodniły nowy harmonogram.',
  'W związku z COVID-19 strony lub ich pełnomocnicy nie stawili się na rozprawę.',
  'W związku z COVID-19 strony ani ich pełnomocnicy nie stawili się na rozprawę.',
  'W związku z COVID-19 strony oraz biegli uczestniczyli w rozprawie zdalnie.',
  'W związku z COVID-19 strony oraz ich adwokaci ustalili nowy termin.',
  'W związku z COVID-19 strony oraz kuratorzy ustalili nowy termin.',
  'W związku z COVID-19 strony i sąd ustalili nowy termin.',
  'W związku z COVID-19 strony i prokurator wyrazili zgodę na mediację.',
  'W związku z COVID-19 strony i ich pełnomocnicy zawrą ugodę.',
  'W związku z COVID-19 strony a także podwykonawcy zostali poinformowani o zmianie terminu.',
  'W związku z COVID-19 strony zawarły aneks więc termin został wydłużony.',
  'W związku z COVID-19 strony zawarły aneks dlatego termin został wydłużony.',
  'W związku z COVID-19 strony zawarły aneks jednak wykonawca nie dotrzymał terminu.',
  'W związku z COVID-19 strony zawarły aneks na co zgodę wyraził Wójt Gminy.',
  'W związku z COVID-19 strony zawarły aneks o czym poinformowano inspektora nadzoru.',
];

/**
 * Stan obecny (backlog): wtrącenie („więc”, „jednak”, „natomiast”, „co do”) między „strony” w dopełniaczu
 * a orzeczeniem innego podmiotu. Wynik jak w 0f03c8a i w main, choroba jawna.
 */
const STAN_OBECNY_STRONA_WTRACENIE: string[] = [
  'Z uwagi na chorobę psychiczną strony biegły więc sporządził opinię w domu.',
  'Z uwagi na schizofrenię strony biegły jednak sporządził opinię w domu.',
  'Z uwagi na nerwicę strony biegły co do zasady sporządził opinię.',
  'Z uwagi na depresję strony stały kurator natomiast złożył wniosek.',
];

/**
 * Stan obecny (decyzja rundy 3): „świadczeniobiorcy” w środku zdania to jedna osoba, także po okoliczniku
 * na początku („W 2025 r. świadczeniobiorcy…”), a szereg „strony oraz …” z wtrąconą datą zostaje jak
 * w 0f03c8a. „Wszyscy” zakrywa przebieg osób, także w main.
 */
const STAN_OBECNY_POZYCJA: [string, string][] = [
  [
    'Ze względu na COVID-19 świadczeniobiorcy byli przyjmowani zdalnie.',
    `Ze względu na ${Z} świadczeniobiorcy byli przyjmowani zdalnie.`,
  ],
  [
    'W 2025 r. świadczeniobiorcy z depresją odbyli 1200 wizyt.',
    `W 2025 r. świadczeniobiorcy z ${Z} odbyli 1200 wizyt.`,
  ],
  [
    'W poradni świadczeniobiorcy z depresją odbyli 300 wizyt.',
    `W poradni świadczeniobiorcy z ${Z} odbyli 300 wizyt.`,
  ],
  [
    'W 2025 roku świadczeniobiorcy z cukrzycą stanowili 14% pacjentów.',
    `W 2025 roku świadczeniobiorcy z ${Z} stanowili 14% pacjentów.`,
  ],
  [
    'Dotychczasowi świadczeniobiorcy leczeni z powodu depresji zostali przeniesieni do innej poradni.',
    `Dotychczasowi świadczeniobiorcy leczeni z powodu ${Z} zostali przeniesieni do innej poradni.`,
  ],
  [
    'W związku z COVID-19 strony oraz ich pełnomocnicy w dniu 5 maja 2021 r. zawarli ugodę.',
    `W związku z ${Z} strony oraz ich pełnomocnicy w dniu 5 maja 2021 r. zawarli ugodę.`,
  ],
  [
    'Wszyscy świadczeniobiorcy z cukrzycą otrzymali glukometry.',
    `${N} świadczeniobiorcy z cukrzycą otrzymali glukometry.`,
  ],
];

// ── Runda 3: wejścia z pola „regresje” obu sprawdzeń, wynik main albo lepszy ──

/**
 * Każde wejście z regresji rund 1 i 2, także warianty w jednym wierszu i złamane końcem wiersza. Wynik
 * jest taki jak w main; jedyny inny („Lekarz wystawił⏎świadczeniobiorcy zwolnienie lekarskie.”) zakrywa
 * chorobę osoby, którą main zostawia jawną.
 */
const REGRESJE_RUND_1_2: [string, string][] = [
  // sprawdzenie 1 regresja 1
  [
    'Świadczeniobiorcy przyznano zasiłek celowy na zakup leków w związku z leczeniem depresji.',
    `Świadczeniobiorcy przyznano zasiłek celowy na zakup leków w związku z leczeniem ${Z}.`,
  ],
  [
    'Świadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej choroby nowotworowej.',
    `Świadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej ${Z}.`,
  ],
  [
    'Świadczeniobiorcy wydano skierowanie do poradni zdrowia psychicznego z powodu nerwicy.',
    `Świadczeniobiorcy wydano skierowanie do poradni zdrowia psychicznego z powodu ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorcy uległ pogorszeniu w związku z postępującą chorobą Parkinsona.',
    `Stan zdrowia świadczeniobiorcy uległ pogorszeniu w związku z ${Z}.`,
  ],
  [
    'Ze względu na depresję świadczeniobiorcy postępowanie zawieszono.',
    `Ze względu na ${Z} świadczeniobiorcy postępowanie zawieszono.`,
  ],
  [
    'Z uwagi na schizofrenię świadczeniobiorcy wywiad przeprowadzono w obecności opiekuna.',
    `Z uwagi na ${Z} świadczeniobiorcy wywiad przeprowadzono w obecności opiekuna.`,
  ],
  [
    'W ocenie świadczeniobiorcy pogorszenie nastąpiło w wyniku nawrotu depresji.',
    `W ocenie świadczeniobiorcy pogorszenie nastąpiło w wyniku nawrotu ${Z}.`,
  ],
  [
    'Sytuacja świadczeniobiorcy jest trudna z powodu przewlekłej choroby nerek.',
    `Sytuacja świadczeniobiorcy jest trudna z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Świadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Pan Jan Nowak złożył wniosek o zasiłek okresowy.\nZe względu na depresję świadczeniobiorcy postępowanie zawieszono do czasu uzupełnienia dokumentacji.',
    `Pan ${N} złożył wniosek o zasiłek okresowy.\nZe względu na ${Z} świadczeniobiorcy postępowanie zawieszono do czasu uzupełnienia dokumentacji.`,
  ],
  // sprawdzenie 1 regresja 2
  [
    'Świadczeniobiorczyni otrzymała zasiłek w związku z nerwicą.',
    `Świadczeniobiorczyni otrzymała zasiłek w związku z ${Z}.`,
  ],
  [
    'Świadczeniobiorczyni pobiera zasiłek stały z powodu schizofrenii.',
    `Świadczeniobiorczyni pobiera zasiłek stały z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorczyni przyznano zasiłek celowy z uwagi na chorobę nowotworową.',
    `Świadczeniobiorczyni przyznano zasiłek celowy z uwagi na ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorczyni pogorszył się w związku z udarem.',
    `Stan zdrowia świadczeniobiorczyni pogorszył się w związku z ${Z}.`,
  ],
  [
    'Świadczeniobiorczynię skierowano do poradni z powodu depresji.',
    `Świadczeniobiorczynię skierowano do poradni z powodu ${Z}.`,
  ],
  [
    'Ze świadczeniobiorczynią przeprowadzono rozmowę w związku z jej uzależnieniem od alkoholu.',
    `Ze świadczeniobiorczynią przeprowadzono rozmowę w związku z jej ${Z}.`,
  ],
  [
    'Lekarz wystawił świadczeniobiorczyni zwolnienie lekarskie.',
    `Lekarz wystawił świadczeniobiorczyni ${Z}.`,
  ],
  // sprawdzenie 1 regresja 3
  [
    'Lekarz wystawił świadczeniobiorcy zwolnienie lekarskie.',
    `Lekarz wystawił świadczeniobiorcy ${Z}.`,
  ],
  [
    'Ośrodek zapewnił świadczeniobiorcy pobyt w hospicjum.',
    `Ośrodek zapewnił świadczeniobiorcy ${Z}.`,
  ],
  [
    'Pracownik socjalny zorganizował świadczeniobiorcy transport na dializy.',
    `Pracownik socjalny zorganizował świadczeniobiorcy transport na ${Z}.`,
  ],
  [
    'PCPR dofinansował świadczeniobiorcy zakup aparatu słuchowego.',
    `PCPR dofinansował świadczeniobiorcy zakup ${Z}.`,
  ],
  [
    'Lekarz orzecznik wydał świadczeniobiorcy orzeczenie o niepełnosprawności.',
    `Lekarz orzecznik wydał świadczeniobiorcy ${Z}.`,
  ],
  // sprawdzenie 2 regresja 1
  [
    'W związku z próbą samobójczą świadczeniobiorcy zostali powiadomieni członkowie rodziny.',
    `W związku z ${Z} świadczeniobiorcy zostali powiadomieni członkowie rodziny.`,
  ],
  [
    'W związku z depresją świadczeniobiorcy zostali powiadomieni opiekunowie.',
    `W związku z ${Z} świadczeniobiorcy zostali powiadomieni opiekunowie.`,
  ],
  [
    'Z powodu choroby psychicznej świadczeniobiorcy interweniowali funkcjonariusze policji.',
    `Z powodu ${Z} świadczeniobiorcy interweniowali funkcjonariusze policji.`,
  ],
  [
    'Z powodu demencji świadczeniobiorcy byli wzywani lekarze pogotowia.',
    `Z powodu ${Z} świadczeniobiorcy byli wzywani lekarze pogotowia.`,
  ],
  [
    'W związku z uzależnieniem od alkoholu świadczeniobiorcy zwrócili się o pomoc członkowie rodziny.',
    `W związku z ${Z} świadczeniobiorcy zwrócili się o pomoc członkowie rodziny.`,
  ],
  [
    'W związku z chorobą nowotworową świadczeniobiorcy zwrócili się do ośrodka sąsiedzi.',
    `W związku z ${Z} świadczeniobiorcy zwrócili się do ośrodka sąsiedzi.`,
  ],
  [
    'Z uwagi na nawrót choroby alkoholowej świadczeniobiorcy zostali poinformowani kurator i dzielnicowy.',
    `Z uwagi na nawrót ${Z} świadczeniobiorcy zostali poinformowani kurator i dzielnicowy.`,
  ],
  [
    'Ze względu na stwardnienie rozsiane świadczeniobiorcy zostali przeszkoleni opiekunowie z PCK.',
    `Ze względu na ${Z} świadczeniobiorcy zostali przeszkoleni opiekunowie z PCK.`,
  ],
  [
    'W związku z depresją świadczeniobiorcy\nzostali powiadomieni opiekunowie.',
    `W związku z ${Z} świadczeniobiorcy\nzostali powiadomieni opiekunowie.`,
  ],
  // sprawdzenie 2 regresja 2
  [
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie,\nponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
    `Ze względu na COVID-19 rozprawę przeprowadzono zdalnie,\nponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.`,
  ],
  [
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego,\ngdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
    `W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego,\ngdy sytuacja świadczeniobiorcy nie budziła wątpliwości.`,
  ],
  [
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną,\nchyba że świadczeniobiorcy nie miał dostępu do internetu.',
    `Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną,\nchyba że świadczeniobiorcy nie miał dostępu do internetu.`,
  ],
  [
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum,\nchyba że wymagała tego sytuacja świadczeniobiorcy.',
    `Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum,\nchyba że wymagała tego sytuacja świadczeniobiorcy.`,
  ],
  // sprawdzenie 2 regresja 3
  [
    'W związku z COVID-19 strony zawarły aneks do umowy\nzgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
    `W związku z COVID-19 strony zawarły aneks do umowy\nzgodnie z którym termin został przedłużony do 30 czerwca 2021 r.`,
  ],
  [
    'W związku z COVID-19 strony uzgodniły nowy harmonogram\nbo dostawa materiałów została wstrzymana.',
    `W związku z COVID-19 strony uzgodniły nowy harmonogram\nbo dostawa materiałów została wstrzymana.`,
  ],
  [
    'W związku z COVID-19 strony ustaliły\nże odbiór zostanie przeprowadzony zdalnie.',
    `W związku z COVID-19 strony ustaliły\nże odbiór zostanie przeprowadzony zdalnie.`,
  ],
  [
    'W związku z COVID-19 strony zawarły aneks\nnr 3 do umowy który został podpisany 5 maja.',
    `W związku z COVID-19 strony zawarły aneks\nnr 3 do umowy który został podpisany 5 maja.`,
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy\nkiedy okazało się, że dostawy są opóźnione.',
    `W związku z COVID-19 strony zawarły aneks do umowy\nkiedy okazało się, że dostawy są opóźnione.`,
  ],
  // sprawdzenie 2 regresja 4
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili na rozprawę.',
    `W związku z COVID-19 strony i ich pełnomocnicy się nie stawili na rozprawę.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili.',
    `W związku z COVID-19 strony i ich pełnomocnicy się nie stawili.`,
  ],
  [
    'W związku z COVID-19 strony oraz świadkowie się nie stawili na rozprawę.',
    `W związku z COVID-19 strony oraz świadkowie się nie stawili na rozprawę.`,
  ],
  [
    'W związku z COVID-19 strony oraz ich pełnomocnicy się stawili w maseczkach.',
    `W związku z COVID-19 strony oraz ich pełnomocnicy się stawili w maseczkach.`,
  ],
  // sprawdzenie 2 regresja 5
  [
    'Dochód rodziny przedstawia Tabela 1. Świadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Dochód rodziny przedstawia Tabela 1. Świadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Dochód rodziny przedstawia Tabela 1. Świadczeniobiorcy przyznano zasiłek celowy na leki w związku z leczeniem depresji.',
    `Dochód rodziny przedstawia Tabela 1. Świadczeniobiorcy przyznano zasiłek celowy na leki w związku z leczeniem ${Z}.`,
  ],
  [
    'Szczegóły zawiera Tabela 2. Świadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Szczegóły zawiera Tabela 2. Świadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Wyliczenie dochodu zawiera Tabela 2.\nŚwiadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej choroby nowotworowej.',
    `Wyliczenie dochodu zawiera Tabela 2.\nŚwiadczeniobiorcy wypłacono zasiłek okresowy z powodu długotrwałej ${Z}.`,
  ],
  [
    'Tabela 2.\nŚwiadczeniobiorcy przyznano zasiłek celowy w związku z leczeniem depresji.',
    `Tabela 2.\nŚwiadczeniobiorcy przyznano zasiłek celowy w związku z leczeniem ${Z}.`,
  ],
  // warianty w jednym wierszu (regresje 2.2 i 2.3) i złamane końcem wiersza
  [
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie, ponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
    `Ze względu na COVID-19 rozprawę przeprowadzono zdalnie, ponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.`,
  ],
  [
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego, gdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
    `W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego, gdy sytuacja świadczeniobiorcy nie budziła wątpliwości.`,
  ],
  [
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną, chyba że świadczeniobiorcy nie miał dostępu do internetu.',
    `Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną, chyba że świadczeniobiorcy nie miał dostępu do internetu.`,
  ],
  [
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum, chyba że wymagała tego sytuacja świadczeniobiorcy.',
    `Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum, chyba że wymagała tego sytuacja świadczeniobiorcy.`,
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy zgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
    `W związku z COVID-19 strony zawarły aneks do umowy zgodnie z którym termin został przedłużony do 30 czerwca 2021 r.`,
  ],
  [
    'W związku z COVID-19 strony uzgodniły nowy harmonogram bo dostawa materiałów została wstrzymana.',
    `W związku z COVID-19 strony uzgodniły nowy harmonogram bo dostawa materiałów została wstrzymana.`,
  ],
  [
    'W związku z COVID-19 strony ustaliły że odbiór zostanie przeprowadzony zdalnie.',
    `W związku z COVID-19 strony ustaliły że odbiór zostanie przeprowadzony zdalnie.`,
  ],
  [
    'W związku z COVID-19 strony zawarły aneks nr 3 do umowy który został podpisany 5 maja.',
    `W związku z COVID-19 strony zawarły aneks nr 3 do umowy który został podpisany 5 maja.`,
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy kiedy okazało się, że dostawy są opóźnione.',
    `W związku z COVID-19 strony zawarły aneks do umowy kiedy okazało się, że dostawy są opóźnione.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili\nna rozprawę.',
    `W związku z COVID-19 strony i ich pełnomocnicy się nie stawili\nna rozprawę.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy\nsię nie stawili na rozprawę.',
    `W związku z COVID-19 strony i ich pełnomocnicy\nsię nie stawili na rozprawę.`,
  ],
  [
    'W związku z COVID-19 strony oraz świadkowie\nsię nie stawili na rozprawę.',
    `W związku z COVID-19 strony oraz świadkowie\nsię nie stawili na rozprawę.`,
  ],
  [
    'W związku z próbą samobójczą\nświadczeniobiorcy zostali powiadomieni członkowie rodziny.',
    `W związku z próbą samobójczą\nświadczeniobiorcy zostali powiadomieni członkowie rodziny.`,
  ],
  [
    'W związku z próbą samobójczą świadczeniobiorcy\nzostali powiadomieni członkowie rodziny.',
    `W związku z ${Z} świadczeniobiorcy\nzostali powiadomieni członkowie rodziny.`,
  ],
  [
    'Z powodu choroby psychicznej świadczeniobiorcy\ninterweniowali funkcjonariusze policji.',
    `Z powodu ${Z} świadczeniobiorcy\ninterweniowali funkcjonariusze policji.`,
  ],
  [
    'Świadczeniobiorcy przyznano zasiłek celowy\nz powodu cukrzycy.',
    `Świadczeniobiorcy przyznano zasiłek celowy\nz powodu cukrzycy.`,
  ],
  [
    'Świadczeniobiorcy\nprzyznano zasiłek celowy z powodu cukrzycy.',
    `Świadczeniobiorcy\nprzyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorcy uległ pogorszeniu\nw związku z postępującą chorobą Parkinsona.',
    `Stan zdrowia świadczeniobiorcy uległ pogorszeniu\nw związku z postępującą chorobą Parkinsona.`,
  ],
  [
    'Stan zdrowia\nświadczeniobiorcy uległ pogorszeniu w związku z postępującą chorobą Parkinsona.',
    `Stan zdrowia\nświadczeniobiorcy uległ pogorszeniu w związku z ${Z}.`,
  ],
  [
    'Ze względu na depresję\nświadczeniobiorcy postępowanie zawieszono.',
    `Ze względu na depresję\nświadczeniobiorcy postępowanie zawieszono.`,
  ],
  [
    'Świadczeniobiorczyni otrzymała zasiłek\nw związku z nerwicą.',
    `Świadczeniobiorczyni otrzymała zasiłek\nw związku z nerwicą.`,
  ],
  [
    'Lekarz wystawił\nświadczeniobiorcy zwolnienie lekarskie.',
    `Lekarz wystawił\nświadczeniobiorcy ${Z}.`,
  ], // main: jawne (wyciek), gałąź zakrywa
  [
    'Lekarz wystawił świadczeniobiorcy\nzwolnienie lekarskie.',
    `Lekarz wystawił świadczeniobiorcy\nzwolnienie lekarskie.`,
  ],
  [
    'Dochód rodziny przedstawia Tabela 1.\nŚwiadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Dochód rodziny przedstawia Tabela 1.\nŚwiadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
];

/** Pułapki rundy 3: grupa na początku zdania albo wiersza, w podpisie tabeli i w formach tylko mnogich. */
const JAWNE_GRUPA_POCZATEK: string[] = [
  'Świadczeniobiorcy z cukrzycą stanowią 18% podopiecznych ośrodka.',
  'Świadczeniobiorcy leczeni z powodu depresji stanowili w 2024 r. 9% ogółu.',
  'Świadczeniobiorcy z chorobą Alzheimera korzystają z dziennego domu pomocy.',
  'Świadczeniobiorcy z orzeczoną niepełnosprawnością otrzymali w 2025 r. 140 skierowań.',
  'Tabela 4. Świadczeniobiorcy z powodu schizofrenii według gmin.',
  'Wykres 2. Świadczeniobiorcy z cukrzycą w latach 2020–2025.',
  'Rozdział 5. Świadczeniobiorcy z zaburzeniami psychicznymi.',
  '3. Świadczeniobiorcy z depresją korzystają z poradnictwa w punkcie konsultacyjnym.',
  '– Świadczeniobiorcy z astmą otrzymali bezpłatne inhalatory.',
  'Niektórzy świadczeniobiorcy ze schizofrenią korzystają ze wsparcia asystenta.',
  'Świadczeniobiorcy, którzy chorują na depresję, mogą skorzystać z grupy wsparcia.',
  'Świadczeniobiorcy objęci leczeniem uzależnień uczestniczą w zajęciach grupowych.',
  'Świadczeniobiorcy z cukrzycą to głównie osoby po 60. roku życia.',
  'Świadczeniobiorcy z nadciśnieniem i cukrzycą byli kierowani do poradni diabetologicznej.',
  'Liczba świadczeniobiorców z depresją wzrosła o 12%.',
  'Świadczeniobiorcom z autyzmem przyznano 40 miejsc w świetlicy.',
  'Wśród świadczeniobiorców z chorobą nowotworową przeważają kobiety.',
  'Świadczeniobiorcy z cukrzycą\nstanowili 14% pacjentów poradni.',
  'Świadczeniobiorcy\nz depresją korzystają z poradni.', // main: zakryte
  'Tabela 2.\nŚwiadczeniobiorcy z powodu depresji według wieku.',
  'Świadczeniobiorcy z depresją – 120 osób',
  'Świadczeniobiorcy oczekujący na leczenie z powodu udaru otrzymali nowe terminy.', // main: zakryte
  'Pozostali świadczeniobiorcy z cukrzycą zostali skierowani do innej poradni.',
  'Świadczeniobiorcy z depresją mają prawo do bezpłatnej konsultacji psychologa.',
  'Świadczeniobiorcy z padaczką są kierowani do neurologa.',
  'Sprawozdanie za 2025 r. Świadczeniobiorcy z depresją stanowili 30% ogółu.',
  'Świadczeniobiorcy z chorobą Parkinsona uczestniczyli w rehabilitacji domowej.',
  'Świadczeniobiorcy chorujący na stwardnienie rozsiane otrzymali dofinansowanie.',
  'Świadczeniobiorcy z depresją oraz ich rodziny korzystają z poradnictwa.',
];

/** Pułapki rundy 3: jedna osoba (celownik, dopełniacz, forma bezosobowa, inny podmiot, liczba pojedyncza). */
const ZAKRYTE_SWIADCZENIOBIORCA_MIEJSCE: [string, string][] = [
  [
    'Świadczeniobiorcy przyznano zasiłek okresowy z powodu nerwicy.',
    `Świadczeniobiorcy przyznano zasiłek okresowy z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorcy wydano skierowanie do poradni z powodu depresji.',
    `Świadczeniobiorcy wydano skierowanie do poradni z powodu ${Z}.`,
  ],
  [
    'Stan zdrowia świadczeniobiorcy pogorszył się w związku z nawrotem depresji.',
    `Stan zdrowia świadczeniobiorcy pogorszył się w związku z nawrotem ${Z}.`,
  ],
  [
    'Pełnomocnik świadczeniobiorcy przedłożył zaświadczenie o leczeniu z powodu schizofrenii.',
    `Pełnomocnik świadczeniobiorcy przedłożył zaświadczenie o leczeniu z powodu ${Z}.`,
  ],
  [
    'Ze względu na chorobę nowotworową świadczeniobiorcy wywiad przeprowadzono w szpitalu.',
    `Ze względu na ${Z} świadczeniobiorcy wywiad przeprowadzono w szpitalu.`,
  ],
  [
    'W związku z depresją świadczeniobiorcy postępowanie zawieszono.',
    `W związku z ${Z} świadczeniobiorcy postępowanie zawieszono.`,
  ],
  [
    'Świadczeniobiorcy odmówiono zasiłku mimo nawrotu choroby alkoholowej.',
    `Świadczeniobiorcy odmówiono zasiłku mimo nawrotu ${Z}.`,
  ], // main: jawne
  [
    'Lekarz wystawił świadczeniobiorcy skierowanie z powodu astmy.',
    `Lekarz wystawił świadczeniobiorcy skierowanie z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorczyni pobiera zasiłek z powodu cukrzycy typu 1.',
    `Świadczeniobiorczyni pobiera zasiłek z powodu ${Z}.`,
  ], // main: jawne
  [
    'Świadczeniobiorcę skierowano do poradni z powodu nerwicy.',
    `Świadczeniobiorcę skierowano do poradni z powodu ${Z}.`,
  ],
  [
    'Ze świadczeniobiorcą przeprowadzono rozmowę w związku z jego uzależnieniem od alkoholu.',
    `Ze świadczeniobiorcą przeprowadzono rozmowę w związku z jego ${Z}.`,
  ],
  [
    'Tabela 2. Świadczeniobiorcy przyznano zasiłek z powodu depresji.',
    `Tabela 2. Świadczeniobiorcy przyznano zasiłek z powodu ${Z}.`,
  ], // main: jawne
  [
    'Dochód rodziny przedstawia Tabela 1.\nŚwiadczeniobiorcy przyznano zasiłek celowy z powodu cukrzycy.',
    `Dochód rodziny przedstawia Tabela 1.\nŚwiadczeniobiorcy przyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    '2. Świadczeniobiorcy przyznano zasiłek stały z powodu schizofrenii.',
    `2. Świadczeniobiorcy przyznano zasiłek stały z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorcy zostało przyznane świadczenie z powodu nerwicy.',
    `Świadczeniobiorcy zostało przyznane świadczenie z powodu ${Z}.`,
  ], // main: jawne
  [
    'Świadczeniobiorcy, który od lat leczy się z powodu depresji, przyznano zasiłek celowy.',
    `Świadczeniobiorcy, który od lat ${Z} z powodu ${Z}, przyznano zasiłek celowy.`,
  ],
  [
    'Świadczeniobiorcy\nprzyznano zasiłek celowy z powodu cukrzycy.',
    `Świadczeniobiorcy\nprzyznano zasiłek celowy z powodu ${Z}.`,
  ],
  [
    'Decyzją z dnia 3 marca 2025 r. świadczeniobiorcy przyznano zasiłek z powodu nerwicy.',
    `Decyzją z dnia 3 marca 2025 r. świadczeniobiorcy przyznano zasiłek z powodu ${Z}.`,
  ], // main: jawne
  [
    'Świadczeniobiorcy brakuje środków na leki z powodu przewlekłej choroby nerek.',
    `Świadczeniobiorcy brakuje środków na leki z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorcy lekarze zalecili rehabilitację z powodu udaru.',
    `Świadczeniobiorcy lekarze zalecili rehabilitację z powodu ${Z}.`,
  ],
  [
    'Z powodu demencji świadczeniobiorcy towarzyszyli podczas wizyty synowie.',
    `Z powodu ${Z} świadczeniobiorcy towarzyszyli podczas wizyty synowie.`,
  ],
  [
    'Opiekun świadczeniobiorcy poinformował o jego hospitalizacji z powodu zapalenia płuc.',
    `Opiekun świadczeniobiorcy poinformował o jego hospitalizacji z powodu ${Z}.`,
  ],
  [
    'Wniosek świadczeniobiorcy dotyczy zasiłku na leki w związku z leczeniem depresji.',
    `Wniosek świadczeniobiorcy dotyczy zasiłku na leki w związku z leczeniem ${Z}.`,
  ],
  [
    'Świadczeniobiorcy z depresją lekarz wystawił skierowanie do psychologa.',
    `Świadczeniobiorcy z ${Z} lekarz wystawił skierowanie do psychologa.`,
  ], // main: jawne
];

/**
 * Praca osoby tylko zaprzeczona albo przerwana w liczbie pojedynczej („nie świadczyła pracy”, „nie mogła
 * świadczyć pracy”). „Świadczy pracę przy …” i „pracownicy nie świadczyli pracy” zostają jak w main.
 */
const PRACA_ZAPRZECZONA: [string, string][] = [
  [
    'Pan Jan Nowak świadczy pracę przy leczeniu uzależnień w ośrodku w Gdańsku.',
    `Pan ${N} świadczy pracę przy leczeniu uzależnień w ośrodku w Gdańsku.`,
  ],
  [
    'Pani Anna Kowalska świadczy pracę przy dializach w stacji dializ.',
    `Pani ${N} świadczy pracę przy dializach w stacji dializ.`,
  ],
  [
    'Pani Anna Kowalska świadczy pracę jako terapeutka w programie leczenia substytucyjnego.',
    `Pani ${N} świadczy pracę jako terapeutka w programie leczenia substytucyjnego.`,
  ],
  [
    'Pracownicy nie świadczyli pracy z powodu COVID-19.',
    `Pracownicy nie świadczyli pracy z powodu COVID-19.`,
  ],
  [
    'W marcu 2020 r. pracownicy nie świadczyli pracy z powodu COVID-19.',
    `W marcu 2020 r. pracownicy nie świadczyli pracy z powodu COVID-19.`,
  ],
  [
    'Pracownica nie świadczyła pracy z powodu depresji.',
    `Pracownica nie świadczyła pracy z powodu ${Z}.`,
  ], // main: jawne
  [
    'Pani Anna Kowalska nie mogła świadczyć pracy wskutek przebytego zawału serca.',
    `Pani ${N} nie mogła świadczyć pracy wskutek przebytego ${Z}.`,
  ], // main: jawne
  [
    'Pracownik nie świadczył pracy z powodu COVID-19.',
    `Pracownik nie świadczył pracy z powodu ${Z}.`,
  ], // main: jawne
];

/**
 * Obie strony jako podmiot także po złamaniu wiersza i z szeregiem w czasie teraźniejszym albo przyszłym;
 * „strony” w dopełniaczu przy osobie dalej zakryte (narzędnik po przyimku nie jest orzeczeniem).
 */
const STRONY_WIERSZ_SZEREG: [string, string][] = [
  [
    'W związku z COVID-19 strony\nzawarły aneks do umowy.',
    `W związku z COVID-19 strony\nzawarły aneks do umowy.`,
  ],
  [
    'W związku z COVID-19 Strony\npostanawiają, co następuje:',
    `W związku z COVID-19 Strony\npostanawiają, co następuje:`,
  ],
  [
    'W związku z COVID-19 strony\nzgodnie postanawiają zmienić termin.',
    `W związku z COVID-19 strony\nzgodnie postanawiają zmienić termin.`,
  ],
  [
    'W związku z COVID-19 strony\npostanowiły zmienić termin.',
    `W związku z COVID-19 strony\npostanowiły zmienić termin.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocniczki\nstawiły się w maseczkach.',
    `W związku z COVID-19 strony i ich pełnomocniczki\nstawiły się w maseczkach.`,
  ],
  [
    'W związku z COVID-19 strony oraz instytucje finansujące\nuzgodniły nowy harmonogram.',
    `W związku z COVID-19 strony oraz instytucje finansujące\nuzgodniły nowy harmonogram.`,
  ],
  [
    'Z uwagi na COVID-19 strony i ich pełnomocnicy stawią się na rozprawę zdalnie.',
    `Z uwagi na COVID-19 strony i ich pełnomocnicy stawią się na rozprawę zdalnie.`,
  ],
  [
    'Z uwagi na COVID-19 strony a także ich pełnomocnicy uczestniczą w rozprawie zdalnie.',
    `Z uwagi na COVID-19 strony a także ich pełnomocnicy uczestniczą w rozprawie zdalnie.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy są zobowiązani do zasłaniania ust i nosa.',
    `W związku z COVID-19 strony i ich pełnomocnicy są zobowiązani do zasłaniania ust i nosa.`,
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy będą uczestniczyć zdalnie.',
    `W związku z COVID-19 strony i ich pełnomocnicy będą uczestniczyć zdalnie.`,
  ],
  [
    'W związku z COVID-19 strony i sąd\nustalili nowy termin.',
    `W związku z COVID-19 strony i sąd\nustalili nowy termin.`,
  ],
  [
    'W związku z depresją strony i jej syna z matką kontakt jest utrudniony.',
    `W związku z ${Z} strony i jej syna z matką kontakt jest utrudniony.`,
  ],
  [
    'Zasiłek przyznano z uwagi na nerwicę strony\nna okres 3 miesięcy.',
    `Zasiłek przyznano z uwagi na ${Z} strony\nna okres 3 miesięcy.`,
  ], // main: jawne
];

test.each([
  ...ZAKRYTE_PRACA,
  ...ZAKRYTE_ODBIORCA,
  ...ZAKRYTE_SWIADCZENIOBIORCA,
  ...ZAKRYTE_SWIADCZENIOBIORCA_POJEDYNCZA,
  ...ZAKRYTE_STRONA_WTRACENIE,
  ...ZAKRYTE_SWIADCZENIOBIORCA_MIEJSCE,
])('przyczyna (poprawki): choroba osoby zakryta: %s', (input, expected) => {
  expect(redactPII(input).redacted).toBe(expected);
});

test.each(JAWNE_USLUGODAWCA_POPRAWKI)(
  'przyczyna (poprawki): usługodawca zostaje jawny: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each([
  ...JAWNE_GRUPA,
  ...JAWNE_STRONY_PODMIOT,
  ...JAWNE_GRUPA_MNOGA,
  ...JAWNE_STRONY_PODMIOT_SZEREG,
  ...JAWNE_GRUPA_POCZATEK,
])('przyczyna (poprawki): bez osoby, której dotyczy choroba, tekst bez zmian: %s', (input) => {
  expect(redactPII(input).redacted).toBe(input);
});

test.each([...REGRESJE_RUND_1_2, ...PRACA_ZAPRZECZONA, ...STRONY_WIERSZ_SZEREG])(
  'przyczyna (runda 3): wynik main albo lepszy: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each([...STAN_OBECNY_STRONA_DOPELNIACZ, ...STAN_OBECNY_STRONA_WTRACENIE])(
  'przyczyna (stan obecny, backlog): „strony” w dopełniaczu jawne jak w 0f03c8a: %s',
  (input) => {
    expect(redactPII(input).redacted).toBe(input);
  },
);

test.each(STAN_OBECNY_POZYCJA)('przyczyna (stan obecny): %s', (input, expected) => {
  expect(redactPII(input).redacted).toBe(expected);
});

test('przyczyna: idempotencja wszystkich przypadków, także w trybie pseudonimów', () => {
  const wejscia = [
    ...ramy('świadczenie'),
    ...ramy('zasiłek'),
    ...[...ZAKRYTE_SWIADCZENIE, ...ZAKRYTE_STRONA, ...JAWNE_USLUGODAWCA].map(([i]) => i),
    ...JAWNE_BEZ_OSOBY,
    ...JAWNE_STRONY_UMOWY,
    ...[
      ...ZAKRYTE_PRACA,
      ...ZAKRYTE_ODBIORCA,
      ...ZAKRYTE_SWIADCZENIOBIORCA,
      ...JAWNE_USLUGODAWCA_POPRAWKI,
      ...ZAKRYTE_SWIADCZENIOBIORCA_POJEDYNCZA,
      ...ZAKRYTE_STRONA_WTRACENIE,
      ...ZAKRYTE_SWIADCZENIOBIORCA_MIEJSCE,
      ...REGRESJE_RUND_1_2,
      ...PRACA_ZAPRZECZONA,
      ...STRONY_WIERSZ_SZEREG,
      ...STAN_OBECNY_POZYCJA,
    ].map(([i]) => i),
    ...JAWNE_GRUPA,
    ...JAWNE_STRONY_PODMIOT,
    ...JAWNE_GRUPA_MNOGA,
    ...JAWNE_STRONY_PODMIOT_SZEREG,
    ...JAWNE_GRUPA_POCZATEK,
    ...STAN_OBECNY_STRONA_DOPELNIACZ,
    ...STAN_OBECNY_STRONA_WTRACENIE,
  ];
  const zle: string[] = [];
  for (const opcje of [undefined, { pseudonyms: true }]) {
    for (const t of wejscia) {
      const raz = redactPII(t, opcje).redacted;
      if (redactPII(raz, opcje).redacted !== raz)
        zle.push(`${opcje ? 'pseudonimy' : 'zwykły'}: ${t}`);
    }
  }
  expect(zle).toEqual([]);
});
