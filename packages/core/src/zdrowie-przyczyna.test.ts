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
 * „Strony” w dopełniaczu przy frazie: za nimi przymiotnik albo rzeczownik z orzeczeniem innego
 * podmiotu („biegły psychiatra sporządził”, „decyzją … zawieszono”) albo spójnik („strony oraz …”).
 */
const ZAKRYTE_STRONA_DOPELNIACZ: [string, string][] = [
  [
    'Z uwagi na schizofrenię strony biegły psychiatra sporządził opinię w jej miejscu zamieszkania.',
    `Z uwagi na ${Z} strony biegły psychiatra sporządził opinię w jej miejscu zamieszkania.`,
  ],
  [
    'W związku z chorobą psychiczną strony biegły lekarz wydał opinię.',
    `W związku z ${Z} strony biegły lekarz wydał opinię.`,
  ],
  [
    'Z uwagi na chorobę psychiczną strony decyzją z dnia 5 maja 2025 r. zawieszono postępowanie.',
    `Z uwagi na ${Z} strony decyzją z dnia 5 maja 2025 r. zawieszono postępowanie.`,
  ],
  [
    'W związku z nerwicą strony sprawą zajmuje się kurator.',
    `W związku z ${Z} strony sprawą zajmuje się kurator.`,
  ],
  [
    'Z uwagi na depresję strony objęto pomocą jej dzieci.',
    `Z uwagi na ${Z} strony objęto pomocą jej dzieci.`,
  ],
  [
    'Z uwagi na chorobę psychiczną strony materiały sprawy przekazano biegłemu.',
    `Z uwagi na ${Z} strony materiały sprawy przekazano biegłemu.`,
  ],
  [
    'Z uwagi na depresję strony w ubiegły piątek przesłuchanie odwołano.',
    `Z uwagi na ${Z} strony w ubiegły piątek przesłuchanie odwołano.`,
  ],
  [
    'Z uwagi na chorobę Alzheimera strony cały majątek zarządzany jest przez kuratora.',
    `Z uwagi na ${Z} strony cały majątek zarządzany jest przez kuratora.`,
  ],
  [
    'Świadczenie przyznano z uwagi na nerwicę strony oraz trudną sytuację materialną.',
    `Świadczenie przyznano z uwagi na ${Z} strony oraz trudną sytuację materialną.`,
  ],
  [
    'Zasiłek przyznano z uwagi na depresję strony oraz niską emeryturę.',
    `Zasiłek przyznano z uwagi na ${Z} strony oraz niską emeryturę.`,
  ],
  [
    'Zasiłek przyznano z uwagi na depresję strony i zaległy czynsz.',
    `Zasiłek przyznano z uwagi na ${Z} strony i zaległy czynsz.`,
  ],
  [
    'Pomoc przyznano z uwagi na chorobę Alzheimera strony oraz jej stały brak dochodu.',
    `Pomoc przyznano z uwagi na ${Z} strony oraz jej stały brak dochodu.`,
  ],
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
  'Ze względu na COVID-19 świadczeniobiorcy byli przyjmowani zdalnie.',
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

/** Liczba mnoga „świadczeniobiorcy” z orzeczeniem albo imiesłowem w liczbie mnogiej zostaje grupą. */
const JAWNE_GRUPA_MNOGA: string[] = [
  'W 2025 r. świadczeniobiorcy z depresją odbyli 1200 wizyt.',
  'Świadczeniobiorcy objęci programem leczenia uzależnień stanowili 5% ogółu.',
  'Świadczeniobiorcy oczekujący na leczenie uzależnień zostali wpisani na listę.',
  'Tabela 2.\nŚwiadczeniobiorcy z powodu depresji według wieku.',
  'Świadczeniobiorcy z astmą\nstanowili 5% pacjentów poradni.',
  'W poradni świadczeniobiorcy z depresją odbyli 300 wizyt.',
  'W 2025 roku świadczeniobiorcy z cukrzycą stanowili 14% pacjentów.',
  'Niepełnosprawni świadczeniobiorcy z chorobą Alzheimera korzystali z usług opiekuńczych.',
];

/**
 * „Strony” w dopełniaczu: wtrącenie („więc”, „jednak”, „natomiast”, „co do”) zaraz przed orzeczeniem
 * innego podmiotu nie kończy członu, a dopełniacz albo przymiotnik po spójniku nie jest członem podmiotu.
 */
const ZAKRYTE_STRONA_WTRACENIE: [string, string][] = [
  [
    'Z uwagi na chorobę psychiczną strony biegły więc sporządził opinię w domu.',
    `Z uwagi na ${Z} strony biegły więc sporządził opinię w domu.`,
  ],
  [
    'Z uwagi na schizofrenię strony biegły jednak sporządził opinię w domu.',
    `Z uwagi na ${Z} strony biegły jednak sporządził opinię w domu.`,
  ],
  [
    'Z uwagi na nerwicę strony biegły co do zasady sporządził opinię.',
    `Z uwagi na ${Z} strony biegły co do zasady sporządził opinię.`,
  ],
  [
    'Z uwagi na depresję strony stały kurator natomiast złożył wniosek.',
    `Z uwagi na ${Z} strony stały kurator natomiast złożył wniosek.`,
  ],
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
  'W związku z COVID-19 strony oraz ich pełnomocnicy w dniu 5 maja 2021 r. zawarli ugodę.',
  'W związku z COVID-19 strony i ich pełnomocnicy zawrą ugodę.',
  'W związku z COVID-19 strony a także podwykonawcy zostali poinformowani o zmianie terminu.',
  'W związku z COVID-19 strony zawarły aneks więc termin został wydłużony.',
  'W związku z COVID-19 strony zawarły aneks dlatego termin został wydłużony.',
  'W związku z COVID-19 strony zawarły aneks jednak wykonawca nie dotrzymał terminu.',
  'W związku z COVID-19 strony zawarły aneks na co zgodę wyraził Wójt Gminy.',
  'W związku z COVID-19 strony zawarły aneks o czym poinformowano inspektora nadzoru.',
];

test.each([
  ...ZAKRYTE_PRACA,
  ...ZAKRYTE_ODBIORCA,
  ...ZAKRYTE_SWIADCZENIOBIORCA,
  ...ZAKRYTE_STRONA_DOPELNIACZ,
  ...ZAKRYTE_SWIADCZENIOBIORCA_POJEDYNCZA,
  ...ZAKRYTE_STRONA_WTRACENIE,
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
])('przyczyna (poprawki): bez osoby, której dotyczy choroba, tekst bez zmian: %s', (input) => {
  expect(redactPII(input).redacted).toBe(input);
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
      ...ZAKRYTE_STRONA_DOPELNIACZ,
      ...JAWNE_USLUGODAWCA_POPRAWKI,
      ...ZAKRYTE_SWIADCZENIOBIORCA_POJEDYNCZA,
      ...ZAKRYTE_STRONA_WTRACENIE,
    ].map(([i]) => i),
    ...JAWNE_GRUPA,
    ...JAWNE_STRONY_PODMIOT,
    ...JAWNE_GRUPA_MNOGA,
    ...JAWNE_STRONY_PODMIOT_SZEREG,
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
