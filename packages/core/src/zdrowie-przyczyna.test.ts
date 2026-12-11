// Choroba po przyimku przyczynowym („z powodu”, „z uwagi na”, „ze względu na”, „w związku z”, „na skutek”,
// „wskutek”) przy konkretnej osobie, gdy w zdaniu stoi rzeczownik „świadczenie”. Rzeczownik był brany za
// usługodawcę („świadczy usługi”), więc „Przyznano Annie Kowalskiej świadczenie z powodu nerwicy” zostawało
// jawne, a to samo zdanie z „zasiłek” było zakryte. Po zmianie rzeczownik po czasowniku przyznania, odmowy
// albo pobierania i z przyimkiem przyczyny przed frazą to świadczenie tej osoby (K1, K2). Usługodawca,
// umowa usługodawcy (B), przepis, statystyka, nagłówek i inne znaczenie słów zostają jak w main.
// Sekcja „Wycofane w rundzie 4” trzyma wynik main dla poprawek rund 1–3 cofniętych decyzją o zawężeniu
// zakresu (strona postępowania, strony umowy, praca osoby, odbiorca usługi, świadczeniobiorca).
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

/** K2: rzeczownik „świadczenie” po czasowniku przyznania, odmowy albo pobierania: choroba osoby zakryta. */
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
];

/** Te same formy z innymi czasownikami i nazwami świadczeń („pomocy materialnej”, „pomocy społecznej”). */
const ZAKRYTE_SWIADCZENIE_DALSZE: [string, string][] = [
  [
    'Pani Anna Kowalska pobiera świadczenie pomocy materialnej z powodu astmy.',
    `Pani ${N} pobiera świadczenie pomocy materialnej z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń pomocy społecznej z powodu schizofrenii.',
    `Pani ${N} korzysta ze świadczeń pomocy społecznej z powodu ${Z}.`,
  ],
  ['Przyznano mu świadczenie z powodu nerwicy.', `Przyznano mu świadczenie z powodu ${Z}.`],
  [
    'Panu Janowi Nowakowi wypłacono świadczenie wskutek udaru mózgu.',
    `Panu ${N} wypłacono świadczenie wskutek ${Z}.`,
  ],
  [
    'Panu Janowi Nowakowi odmówiono świadczeń z uwagi na schizofrenię.',
    `Panu ${N} odmówiono świadczeń z uwagi na ${Z}.`,
  ],
  [
    'Pani Annie Kowalskiej udzielono świadczeń zdrowotnych z powodu depresji.',
    `Pani ${N} udzielono świadczeń zdrowotnych z powodu ${Z}.`,
  ],
  [
    'Pan Jan Nowak korzysta ze świadczenia pielęgnacyjnego z powodu padaczki.',
    `Pan ${N} korzysta ze świadczenia pielęgnacyjnego z powodu ${Z}.`,
  ],
  [
    'Pani Anna Kowalska ubiega się o świadczenie z powodu nerwicy.',
    `Pani ${N} ubiega się o świadczenie z powodu ${Z}.`,
  ],
  [
    'Wnioskodawczyni wskazała, że jej mąż pobiera świadczenie z powodu depresji.',
    `Wnioskodawczyni wskazała, że jej mąż pobiera świadczenie z powodu ${Z}.`,
  ],
  [
    'Pani Annie Kowalskiej, zam. w Lublinie, przyznano świadczenie z powodu depresji.',
    `Pani ${N}, zam. w [MIEJSCOWOŚĆ], przyznano świadczenie z powodu ${Z}.`,
  ],
];

/** K4: usługodawca, fraza nazywa usługę albo przedmiot pracy (wynik jak w main). */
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

/** B: umowa albo kontrakt usługodawcy „na świadczenia” i inne dopełnienia usługi (wynik jak w main). */
const JAWNE_UMOWA_USLUGODAWCY: [string, string][] = [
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

/**
 * Rzeczownik bez czasownika przyznania albo pobierania przy osobie (temat wykładu, interpelacji, decyzji,
 * wypłata przez urzędnika, rzeczownik przed czasownikiem): wynik jak w main.
 */
const JAWNE_TEMAT: [string, string][] = [
  [
    'Prelegent Pan Jan Nowak omówi świadczenia w związku z chorobą nowotworową.',
    `Prelegent Pan ${N} omówi świadczenia w związku z chorobą nowotworową.`,
  ],
  [
    'Radna Anna Kowalska złożyła interpelację w sprawie świadczeń z uwagi na autyzm.',
    `Radna ${N} złożyła interpelację w sprawie świadczeń z uwagi na autyzm.`,
  ],
  [
    'Adwokat Anna Kowalska wniosła odwołanie w sprawie świadczenia w związku z chorobą zawodową.',
    `Adwokat ${N} wniosła odwołanie w sprawie świadczenia w związku z chorobą zawodową.`,
  ],
  [
    'Pan Jan Nowak opracował procedurę wypłaty świadczeń w związku z COVID-19.',
    `Pan ${N} opracował procedurę wypłaty świadczeń w związku z COVID-19.`,
  ],
  [
    'Pan Jan Nowak zwrócił nienależnie pobrane świadczenie w związku z COVID-19.',
    `Pan ${N} zwrócił nienależnie pobrane świadczenie w związku z COVID-19.`,
  ],
  [
    'Pan Tomasz Lis wypłaca świadczenia w związku z chorobą zawodową.',
    `Pan ${N} wypłaca świadczenia w związku z chorobą zawodową.`,
  ],
  [
    'Pani Barbara Mazur przyznaje świadczenia z powodu cukrzycy.',
    `Pani ${N} przyznaje świadczenia z powodu cukrzycy.`,
  ],
  [
    'Decyzję o świadczeniu z powodu depresji wydała Pani Joanna Wrona.',
    `Decyzję o świadczeniu z powodu depresji wydała Pani ${N}.`,
  ],
  [
    'Pan Tomasz Wilk wygłosi wykład o świadczeniach z powodu chorób psychicznych.',
    `Pan ${N} wygłosi wykład o świadczeniach z powodu chorób psychicznych.`,
  ],
  [
    'Świadczenie z powodu depresji przyznano Pani Annie Kowalskiej.',
    `Świadczenie z powodu depresji przyznano Pani ${N}.`,
  ],
  [
    'Pan Jan Nowak zakończył świadczenie terapii uzależnień z dniem 31 marca.',
    `Pan ${N} zakończył świadczenie terapii uzależnień z dniem 31 marca.`,
  ],
];

/** K5, K6: przepis, statystyka, warunek, nagłówek i inne znaczenie słów: tekst bez zmian. */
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

test.each([...ZAKRYTE_SWIADCZENIE, ...ZAKRYTE_SWIADCZENIE_DALSZE])(
  'przyczyna: choroba osoby zakryta: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each([...JAWNE_USLUGODAWCA, ...JAWNE_UMOWA_USLUGODAWCY, ...JAWNE_TEMAT])(
  'przyczyna: usługodawca i temat zostają jak w main: %s',
  (input, expected) => {
    expect(redactPII(input).redacted).toBe(expected);
  },
);

test.each(JAWNE_BEZ_OSOBY)(
  'przyczyna: bez osoby, której dotyczy choroba, tekst bez zmian: %s',
  (input) => {
    expect(redactPII(input).redacted).toBe(input);
  },
);

// ── Wycofane w rundzie 4, stan jak main (backlog) ──
// Poprawki rund 1–3 spoza K1, K2 i B zostały cofnięte decyzją o zawężeniu zakresu zadania. Testy, które
// ich wymagały, nie zostały usunięte: każdy przypadek trzyma teraz wynik main (policzony na main), żeby
// powrót do tych klas był widoczny w teście. Oczekiwany wynik nie zawsze jest pożądany: część zdań
// zostawia jawną chorobę osoby albo zakrywa grupę tak jak main.

/**
 * K3: choroba przed „strony” po przyimku przyczyny. Runda 1 zakrywała „Zasiłek przyznano z uwagi na nerwicę
 * strony.”, ale każda reguła odróżniająca stronę postępowania (osobę) od „stron umowy” i od dopełniacza
 * przed orzeczeniem innego podmiotu łamała się w kontroli. Wycofane w rundzie 4: wynik jak w main, także
 * tam, gdzie choroba strony zostaje jawna (backlog).
 */
const WYCOFANE_STRONA: [string, string][] = [
  ['Zasiłek przyznano z uwagi na nerwicę strony.', 'Zasiłek przyznano z uwagi na nerwicę strony.'],
  [
    'Zasiłek przyznano w związku z nerwicą strony.',
    'Zasiłek przyznano w związku z nerwicą strony.',
  ],
  [
    'Zasiłek przyznano ze względu na nerwicę strony.',
    'Zasiłek przyznano ze względu na nerwicę strony.',
  ],
  [
    'Świadczenie przyznano z uwagi na nerwicę strony.',
    'Świadczenie przyznano z uwagi na nerwicę strony.',
  ],
  [
    'Świadczenie przyznano w związku z nerwicą strony.',
    'Świadczenie przyznano w związku z nerwicą strony.',
  ],
  [
    'Z uwagi na nerwicę strony postępowanie zawieszono.',
    'Z uwagi na nerwicę strony postępowanie zawieszono.',
  ],
  [
    'Ze względu na depresję strony organ wyznaczył nowy termin.',
    'Ze względu na depresję strony organ wyznaczył nowy termin.',
  ],
  [
    'Z uwagi na depresję strony oraz zaległe opłaty czynszowe zostały umorzone.',
    'Z uwagi na depresję strony oraz zaległe opłaty czynszowe zostały umorzone.',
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
    'Z uwagi na nerwicę strony i dzieci wywiad przeprowadzono w domu.',
  ],
  [
    'Z uwagi na schizofrenię strony biegły psychiatra sporządził opinię w jej miejscu zamieszkania.',
    'Z uwagi na schizofrenię strony biegły psychiatra sporządził opinię w jej miejscu zamieszkania.',
  ],
  [
    'W związku z chorobą psychiczną strony biegły lekarz wydał opinię.',
    'W związku z chorobą psychiczną strony biegły lekarz wydał opinię.',
  ],
  [
    'Z uwagi na chorobę psychiczną strony decyzją z dnia 5 maja 2025 r. zawieszono postępowanie.',
    'Z uwagi na chorobę psychiczną strony decyzją z dnia 5 maja 2025 r. zawieszono postępowanie.',
  ],
  [
    'W związku z nerwicą strony sprawą zajmuje się kurator.',
    'W związku z nerwicą strony sprawą zajmuje się kurator.',
  ],
  [
    'Z uwagi na depresję strony objęto pomocą jej dzieci.',
    'Z uwagi na depresję strony objęto pomocą jej dzieci.',
  ],
  [
    'Z uwagi na chorobę psychiczną strony materiały sprawy przekazano biegłemu.',
    'Z uwagi na chorobę psychiczną strony materiały sprawy przekazano biegłemu.',
  ],
  [
    'Z uwagi na depresję strony w ubiegły piątek przesłuchanie odwołano.',
    'Z uwagi na depresję strony w ubiegły piątek przesłuchanie odwołano.',
  ],
  [
    'Z uwagi na chorobę Alzheimera strony cały majątek zarządzany jest przez kuratora.',
    'Z uwagi na chorobę Alzheimera strony cały majątek zarządzany jest przez kuratora.',
  ],
  [
    'Świadczenie przyznano z uwagi na nerwicę strony oraz trudną sytuację materialną.',
    'Świadczenie przyznano z uwagi na nerwicę strony oraz trudną sytuację materialną.',
  ],
  [
    'Zasiłek przyznano z uwagi na depresję strony oraz niską emeryturę.',
    'Zasiłek przyznano z uwagi na depresję strony oraz niską emeryturę.',
  ],
  [
    'Zasiłek przyznano z uwagi na depresję strony i zaległy czynsz.',
    'Zasiłek przyznano z uwagi na depresję strony i zaległy czynsz.',
  ],
  [
    'Pomoc przyznano z uwagi na chorobę Alzheimera strony oraz jej stały brak dochodu.',
    'Pomoc przyznano z uwagi na chorobę Alzheimera strony oraz jej stały brak dochodu.',
  ],
  [
    'Z uwagi na chorobę psychiczną strony biegły więc sporządził opinię w domu.',
    'Z uwagi na chorobę psychiczną strony biegły więc sporządził opinię w domu.',
  ],
  [
    'Z uwagi na schizofrenię strony biegły jednak sporządził opinię w domu.',
    'Z uwagi na schizofrenię strony biegły jednak sporządził opinię w domu.',
  ],
  [
    'Z uwagi na nerwicę strony biegły co do zasady sporządził opinię.',
    'Z uwagi na nerwicę strony biegły co do zasady sporządził opinię.',
  ],
  [
    'Z uwagi na depresję strony stały kurator natomiast złożył wniosek.',
    'Z uwagi na depresję strony stały kurator natomiast złożył wniosek.',
  ],
];

/**
 * E: obie strony umowy albo postępowania jako podmiot („W związku z COVID-19 strony zawarły aneks…”),
 * szereg podmiotów i zdanie złamane końcem wiersza. Reguły rund 1–3 wycofane razem z K3: wynik jak w main.
 */
const WYCOFANE_STRONY_PODMIOT: [string, string][] = [
  [
    'W związku z COVID-19 strony zawarły aneks do umowy.',
    'W związku z COVID-19 strony zawarły aneks do umowy.',
  ],
  [
    'Z uwagi na COVID-19 strony przedłużyły termin wykonania umowy.',
    'Z uwagi na COVID-19 strony przedłużyły termin wykonania umowy.',
  ],
  [
    'W związku z COVID-19 strony nie doszły do porozumienia.',
    'W związku z COVID-19 strony nie doszły do porozumienia.',
  ],
  [
    'W związku z COVID-19 strony w drodze negocjacji ustaliły nowy termin.',
    'W związku z COVID-19 strony w drodze negocjacji ustaliły nowy termin.',
  ],
  [
    'W związku z COVID-19 strony ustalą nowy harmonogram.',
    'W związku z COVID-19 strony ustalą nowy harmonogram.',
  ],
  [
    'Z uwagi na grypę strony mogłyby przełożyć spotkanie.',
    'Z uwagi na grypę strony mogłyby przełożyć spotkanie.',
  ],
  [
    'Z uwagi na COVID-19 strona zamawiająca przedłużyła termin.',
    'Z uwagi na COVID-19 strona zamawiająca przedłużyła termin.',
  ],
  [
    'W związku z COVID-19 strona, która nie może wykonać umowy, niezwłocznie informuje drugą stronę.',
    'W związku z COVID-19 strona, która nie może wykonać umowy, niezwłocznie informuje drugą stronę.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks i ustaliły nowy termin.',
    'W związku z COVID-19 strony zawarły aneks i ustaliły nowy termin.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks i sąd umorzył postępowanie.',
    'W związku z COVID-19 strony zawarły aneks i sąd umorzył postępowanie.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks, który został podpisany elektronicznie.',
    'W związku z COVID-19 strony zawarły aneks, który został podpisany elektronicznie.',
  ],
  [
    'W związku z COVID-19 strony wzięły udział w mediacji.',
    'W związku z COVID-19 strony wzięły udział w mediacji.',
  ],
  [
    'Z uwagi na COVID-19 strony przekazały materiał dowodowy elektronicznie.',
    'Z uwagi na COVID-19 strony przekazały materiał dowodowy elektronicznie.',
  ],
  [
    'W związku z COVID-19 strony wniosły nowy kapitał do spółki.',
    'W związku z COVID-19 strony wniosły nowy kapitał do spółki.',
  ],
  [
    'W związku z COVID-19 strony umowy zawarły aneks nr 2.',
    'W związku z COVID-19 strony umowy zawarły aneks nr 2.',
  ],
  [
    'W związku z COVID-19 strony postępowania zostały zawiadomione o zmianie terminu.',
    'W związku z COVID-19 strony postępowania zostały zawiadomione o zmianie terminu.',
  ],
  [
    'W związku z COVID-19 strony zgodnie ustalą nowy termin.',
    'W związku z COVID-19 strony zgodnie ustalą nowy termin.',
  ],
  [
    'W związku z COVID-19 strony oraz pełnomocnicy ustalą nowy termin.',
    'W związku z COVID-19 strony oraz pełnomocnicy ustalą nowy termin.',
  ],
  [
    'W związku z COVID-19 strony oraz ich pełnomocnicy ustalą nowy termin.',
    'W związku z COVID-19 strony oraz ich pełnomocnicy ustalą nowy termin.',
  ],
  [
    'Z uwagi na COVID-19 strony i świadkowie nie stawili się na rozprawę.',
    'Z uwagi na COVID-19 strony i świadkowie nie stawili się na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony oraz uczestnicy postępowania zawarli ugodę.',
    'W związku z COVID-19 strony oraz uczestnicy postępowania zawarli ugodę.',
  ],
  [
    'W związku z COVID-19 strony oraz biegły zostali wezwani na inny termin.',
    'W związku z COVID-19 strony oraz biegły zostali wezwani na inny termin.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocniczki stawiły się w maseczkach.',
    'W związku z COVID-19 strony i ich pełnomocniczki stawiły się w maseczkach.',
  ],
  [
    'W związku z COVID-19 strony oraz instytucje finansujące uzgodniły nowy harmonogram.',
    'W związku z COVID-19 strony oraz instytucje finansujące uzgodniły nowy harmonogram.',
  ],
  [
    'W związku z COVID-19 strony lub ich pełnomocnicy nie stawili się na rozprawę.',
    'W związku z COVID-19 strony lub ich pełnomocnicy nie stawili się na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony ani ich pełnomocnicy nie stawili się na rozprawę.',
    'W związku z COVID-19 strony ani ich pełnomocnicy nie stawili się na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony oraz biegli uczestniczyli w rozprawie zdalnie.',
    'W związku z COVID-19 strony oraz biegli uczestniczyli w rozprawie zdalnie.',
  ],
  [
    'W związku z COVID-19 strony oraz ich adwokaci ustalili nowy termin.',
    'W związku z COVID-19 strony oraz ich adwokaci ustalili nowy termin.',
  ],
  [
    'W związku z COVID-19 strony oraz kuratorzy ustalili nowy termin.',
    'W związku z COVID-19 strony oraz kuratorzy ustalili nowy termin.',
  ],
  [
    'W związku z COVID-19 strony i sąd ustalili nowy termin.',
    'W związku z COVID-19 strony i sąd ustalili nowy termin.',
  ],
  [
    'W związku z COVID-19 strony i prokurator wyrazili zgodę na mediację.',
    'W związku z COVID-19 strony i prokurator wyrazili zgodę na mediację.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy zawrą ugodę.',
    'W związku z COVID-19 strony i ich pełnomocnicy zawrą ugodę.',
  ],
  [
    'W związku z COVID-19 strony a także podwykonawcy zostali poinformowani o zmianie terminu.',
    'W związku z COVID-19 strony a także podwykonawcy zostali poinformowani o zmianie terminu.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks więc termin został wydłużony.',
    'W związku z COVID-19 strony zawarły aneks więc termin został wydłużony.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks dlatego termin został wydłużony.',
    'W związku z COVID-19 strony zawarły aneks dlatego termin został wydłużony.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks jednak wykonawca nie dotrzymał terminu.',
    'W związku z COVID-19 strony zawarły aneks jednak wykonawca nie dotrzymał terminu.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks na co zgodę wyraził Wójt Gminy.',
    'W związku z COVID-19 strony zawarły aneks na co zgodę wyraził Wójt Gminy.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks o czym poinformowano inspektora nadzoru.',
    'W związku z COVID-19 strony zawarły aneks o czym poinformowano inspektora nadzoru.',
  ],
  [
    'W związku z COVID-19 strony\nzawarły aneks do umowy.',
    'W związku z COVID-19 strony\nzawarły aneks do umowy.',
  ],
  [
    'W związku z COVID-19 Strony\npostanawiają, co następuje:',
    'W związku z COVID-19 Strony\npostanawiają, co następuje:',
  ],
  [
    'W związku z COVID-19 strony\nzgodnie postanawiają zmienić termin.',
    'W związku z COVID-19 strony\nzgodnie postanawiają zmienić termin.',
  ],
  [
    'W związku z COVID-19 strony\npostanowiły zmienić termin.',
    'W związku z COVID-19 strony\npostanowiły zmienić termin.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocniczki\nstawiły się w maseczkach.',
    'W związku z COVID-19 strony i ich pełnomocniczki\nstawiły się w maseczkach.',
  ],
  [
    'W związku z COVID-19 strony oraz instytucje finansujące\nuzgodniły nowy harmonogram.',
    'W związku z COVID-19 strony oraz instytucje finansujące\nuzgodniły nowy harmonogram.',
  ],
  [
    'Z uwagi na COVID-19 strony i ich pełnomocnicy stawią się na rozprawę zdalnie.',
    'Z uwagi na COVID-19 strony i ich pełnomocnicy stawią się na rozprawę zdalnie.',
  ],
  [
    'Z uwagi na COVID-19 strony a także ich pełnomocnicy uczestniczą w rozprawie zdalnie.',
    'Z uwagi na COVID-19 strony a także ich pełnomocnicy uczestniczą w rozprawie zdalnie.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy są zobowiązani do zasłaniania ust i nosa.',
    'W związku z COVID-19 strony i ich pełnomocnicy są zobowiązani do zasłaniania ust i nosa.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy będą uczestniczyć zdalnie.',
    'W związku z COVID-19 strony i ich pełnomocnicy będą uczestniczyć zdalnie.',
  ],
  [
    'W związku z COVID-19 strony i sąd\nustalili nowy termin.',
    'W związku z COVID-19 strony i sąd\nustalili nowy termin.',
  ],
  [
    'W związku z depresją strony i jej syna z matką kontakt jest utrudniony.',
    `W związku z ${Z} strony i jej syna z matką kontakt jest utrudniony.`,
  ],
  [
    'Zasiłek przyznano z uwagi na nerwicę strony\nna okres 3 miesięcy.',
    'Zasiłek przyznano z uwagi na nerwicę strony\nna okres 3 miesięcy.',
  ],
];

/**
 * C: praca osoby („nie świadczy pracy”, „niezdolny do świadczenia pracy”). Wycofane w rundzie 4: czasownik
 * „świadczyć” i rzeczownik bez czasownika przyznania albo pobierania dalej wskazują usługodawcę jak w main,
 * więc choroba pracownika zostaje jawna (backlog).
 */
const WYCOFANE_PRACA: [string, string][] = [
  [
    'Pan Jan Nowak jest niezdolny do świadczenia pracy z powodu depresji.',
    `Pan ${N} jest niezdolny do świadczenia pracy z powodu depresji.`,
  ],
  [
    'Pan Jan Nowak od 3 marca 2025 r. nie świadczy pracy z powodu depresji.',
    `Pan ${N} od 3 marca 2025 r. nie świadczy pracy z powodu depresji.`,
  ],
  [
    'Pani Anna Kowalska od maja nie świadczy pracy z powodu depresji.',
    `Pani ${N} od maja nie świadczy pracy z powodu depresji.`,
  ],
  [
    'Pracownik Jan Nowak przestał świadczyć pracę wskutek udaru mózgu.',
    `Pracownik ${N} przestał świadczyć pracę wskutek udaru mózgu.`,
  ],
  [
    'Pani Anna Kowalska nie może świadczyć pracy ze względu na stwardnienie rozsiane.',
    `Pani ${N} nie może świadczyć pracy ze względu na stwardnienie rozsiane.`,
  ],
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
    'Pracownicy nie świadczyli pracy z powodu COVID-19.',
  ],
  [
    'W marcu 2020 r. pracownicy nie świadczyli pracy z powodu COVID-19.',
    'W marcu 2020 r. pracownicy nie świadczyli pracy z powodu COVID-19.',
  ],
  [
    'Pracownica nie świadczyła pracy z powodu depresji.',
    'Pracownica nie świadczyła pracy z powodu depresji.',
  ],
  [
    'Pani Anna Kowalska nie mogła świadczyć pracy wskutek przebytego zawału serca.',
    `Pani ${N} nie mogła świadczyć pracy wskutek przebytego zawału serca.`,
  ],
  [
    'Pracownik nie świadczył pracy z powodu COVID-19.',
    'Pracownik nie świadczył pracy z powodu COVID-19.',
  ],
];

/**
 * D: odbiorca usługi („wymaga świadczenia usług opiekuńczych z powodu…”, „świadczeń opieki zdrowotnej
 * w rodzaju …”). Wycofane w rundzie 4: rzeczownik z dopełnieniem usługi wskazuje usługodawcę jak w main
 * (backlog).
 */
const WYCOFANE_ODBIORCA: [string, string][] = [
  [
    'Pani Anna Kowalska wymaga świadczenia usług opiekuńczych z powodu choroby Alzheimera.',
    `Pani ${N} wymaga świadczenia usług opiekuńczych z powodu choroby Alzheimera.`,
  ],
  [
    'Panu Janowi Nowakowi przyznano świadczenie usług opiekuńczych z powodu choroby Alzheimera.',
    `Panu ${N} przyznano świadczenie usług opiekuńczych z powodu choroby Alzheimera.`,
  ],
  [
    'Przyznano Pani Annie Kowalskiej świadczenie usług opiekuńczych z powodu choroby Alzheimera.',
    `Przyznano Pani ${N} świadczenie usług opiekuńczych z powodu choroby Alzheimera.`,
  ],
  [
    'Pani Anna Kowalska otrzymuje świadczenia opieki długoterminowej z powodu choroby Alzheimera.',
    `Pani ${N} otrzymuje świadczenia opieki długoterminowej z powodu choroby Alzheimera.`,
  ],
  [
    'Pan Jan Nowak korzysta ze świadczenia usług opiekuńczych z powodu udaru mózgu.',
    `Pan ${N} korzysta ze świadczenia usług opiekuńczych z powodu udaru mózgu.`,
  ],
  [
    'Pani Anna Kowalska ubiega się o świadczenie usług opiekuńczych z powodu stwardnienia rozsianego.',
    `Pani ${N} ubiega się o świadczenie usług opiekuńczych z powodu stwardnienia rozsianego.`,
  ],
  [
    'Pani Anna Kowalska korzysta ze świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pani ${N} korzysta ze świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.`,
  ],
  [
    'Pacjentce Annie Kowalskiej udzielono świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Pacjentce ${N} udzielono świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.`,
  ],
  [
    'Lekarz udzielił Pani Annie Kowalskiej świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.',
    `Lekarz udzielił Pani ${N} świadczeń opieki zdrowotnej w rodzaju leczenie uzależnień.`,
  ],
  [
    'Lek. Jan Nowak udziela świadczeń opieki zdrowotnej w zakresie leczenia depresji.',
    `Lek. ${N} udziela świadczeń opieki zdrowotnej w zakresie leczenia ${Z}.`,
  ],
];

/**
 * „Świadczeniobiorca”, „świadczeniodawca” (każda forma, liczba pojedyncza i mnoga). Reguły grupy i osoby
 * z rund 1–3 wycofane w rundzie 4: każde zdanie z tym słowem daje wynik main bajt w bajt, także tam, gdzie
 * main zakrywa grupę albo zostawia jawną chorobę jednej osoby (backlog).
 */
const WYCOFANE_SWIADCZENIOBIORCA: [string, string][] = [
  [
    'Świadczeniobiorca pobiera zasiłek z powodu depresji.',
    'Świadczeniobiorca pobiera zasiłek z powodu depresji.',
  ],
  [
    'Świadczeniobiorcę z depresją skierowano do psychologa.',
    'Świadczeniobiorcę z depresją skierowano do psychologa.',
  ],
  [
    'Ze świadczeniobiorcą chorującym na schizofrenię przeprowadzono rozmowę.',
    'Ze świadczeniobiorcą chorującym na schizofrenię przeprowadzono rozmowę.',
  ],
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
  [
    'Do świadczeniobiorcy przyjechali ratownicy w związku z udarem.',
    `Do świadczeniobiorcy przyjechali ratownicy w związku z ${Z}.`,
  ],
  [
    'Opiekunowie świadczeniobiorcy przedstawili dokumentację leczenia psychiatrycznego.',
    'Opiekunowie świadczeniobiorcy przedstawili dokumentację leczenia psychiatrycznego.',
  ],
  [
    'Świadczeniobiorcy lekarze wystawili zwolnienie lekarskie.',
    'Świadczeniobiorcy lekarze wystawili zwolnienie lekarskie.',
  ],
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
    'Świadczeniobiorcy odmówiono zasiłku mimo nawrotu choroby alkoholowej.',
  ],
  [
    'Lekarz wystawił świadczeniobiorcy skierowanie z powodu astmy.',
    `Lekarz wystawił świadczeniobiorcy skierowanie z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorczyni pobiera zasiłek z powodu cukrzycy typu 1.',
    'Świadczeniobiorczyni pobiera zasiłek z powodu cukrzycy typu 1.',
  ],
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
    'Tabela 2. Świadczeniobiorcy przyznano zasiłek z powodu depresji.',
  ],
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
    'Świadczeniobiorcy zostało przyznane świadczenie z powodu nerwicy.',
  ],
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
    'Decyzją z dnia 3 marca 2025 r. świadczeniobiorcy przyznano zasiłek z powodu nerwicy.',
  ],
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
    'Świadczeniobiorcy z depresją lekarz wystawił skierowanie do psychologa.',
  ],
  [
    'Tabela 2. Świadczeniobiorcy z powodu depresji według wieku.',
    'Tabela 2. Świadczeniobiorcy z powodu depresji według wieku.',
  ],
  [
    'Świadczeniobiorcy z cukrzycą stanowili w 2025 r. 14% pacjentów poradni.',
    'Świadczeniobiorcy z cukrzycą stanowili w 2025 r. 14% pacjentów poradni.',
  ],
  [
    'Większość świadczeniobiorców z cukrzycą to osoby po 60. roku życia.',
    'Większość świadczeniobiorców z cukrzycą to osoby po 60. roku życia.',
  ],
  [
    'Świadczeniobiorcom z cukrzycą wydano 300 glukometrów.',
    'Świadczeniobiorcom z cukrzycą wydano 300 glukometrów.',
  ],
  [
    'Świadczeniobiorcami z depresją opiekuje się pięciu psychologów.',
    'Świadczeniobiorcami z depresją opiekuje się pięciu psychologów.',
  ],
  [
    'Świadczeniobiorcy objęci programem leczenia uzależnień stanowili 5% ogółu.',
    'Świadczeniobiorcy objęci programem leczenia uzależnień stanowili 5% ogółu.',
  ],
  [
    'Świadczeniobiorcy oczekujący na leczenie uzależnień zostali wpisani na listę.',
    'Świadczeniobiorcy oczekujący na leczenie uzależnień zostali wpisani na listę.',
  ],
  [
    'Tabela 2.\nŚwiadczeniobiorcy z powodu depresji według wieku.',
    'Tabela 2.\nŚwiadczeniobiorcy z powodu depresji według wieku.',
  ],
  [
    'Świadczeniobiorcy z astmą\nstanowili 5% pacjentów poradni.',
    'Świadczeniobiorcy z astmą\nstanowili 5% pacjentów poradni.',
  ],
  [
    'Niepełnosprawni świadczeniobiorcy z chorobą Alzheimera korzystali z usług opiekuńczych.',
    'Niepełnosprawni świadczeniobiorcy z chorobą Alzheimera korzystali z usług opiekuńczych.',
  ],
  [
    'Świadczeniobiorcy z cukrzycą stanowią 18% podopiecznych ośrodka.',
    'Świadczeniobiorcy z cukrzycą stanowią 18% podopiecznych ośrodka.',
  ],
  [
    'Świadczeniobiorcy leczeni z powodu depresji stanowili w 2024 r. 9% ogółu.',
    'Świadczeniobiorcy leczeni z powodu depresji stanowili w 2024 r. 9% ogółu.',
  ],
  [
    'Świadczeniobiorcy z chorobą Alzheimera korzystają z dziennego domu pomocy.',
    'Świadczeniobiorcy z chorobą Alzheimera korzystają z dziennego domu pomocy.',
  ],
  [
    'Świadczeniobiorcy z orzeczoną niepełnosprawnością otrzymali w 2025 r. 140 skierowań.',
    'Świadczeniobiorcy z orzeczoną niepełnosprawnością otrzymali w 2025 r. 140 skierowań.',
  ],
  [
    'Tabela 4. Świadczeniobiorcy z powodu schizofrenii według gmin.',
    'Tabela 4. Świadczeniobiorcy z powodu schizofrenii według gmin.',
  ],
  [
    'Wykres 2. Świadczeniobiorcy z cukrzycą w latach 2020–2025.',
    'Wykres 2. Świadczeniobiorcy z cukrzycą w latach 2020–2025.',
  ],
  [
    'Rozdział 5. Świadczeniobiorcy z zaburzeniami psychicznymi.',
    'Rozdział 5. Świadczeniobiorcy z zaburzeniami psychicznymi.',
  ],
  [
    '3. Świadczeniobiorcy z depresją korzystają z poradnictwa w punkcie konsultacyjnym.',
    '3. Świadczeniobiorcy z depresją korzystają z poradnictwa w punkcie konsultacyjnym.',
  ],
  [
    '– Świadczeniobiorcy z astmą otrzymali bezpłatne inhalatory.',
    '– Świadczeniobiorcy z astmą otrzymali bezpłatne inhalatory.',
  ],
  [
    'Niektórzy świadczeniobiorcy ze schizofrenią korzystają ze wsparcia asystenta.',
    'Niektórzy świadczeniobiorcy ze schizofrenią korzystają ze wsparcia asystenta.',
  ],
  [
    'Świadczeniobiorcy, którzy chorują na depresję, mogą skorzystać z grupy wsparcia.',
    'Świadczeniobiorcy, którzy chorują na depresję, mogą skorzystać z grupy wsparcia.',
  ],
  [
    'Świadczeniobiorcy objęci leczeniem uzależnień uczestniczą w zajęciach grupowych.',
    'Świadczeniobiorcy objęci leczeniem uzależnień uczestniczą w zajęciach grupowych.',
  ],
  [
    'Świadczeniobiorcy z cukrzycą to głównie osoby po 60. roku życia.',
    'Świadczeniobiorcy z cukrzycą to głównie osoby po 60. roku życia.',
  ],
  [
    'Świadczeniobiorcy z nadciśnieniem i cukrzycą byli kierowani do poradni diabetologicznej.',
    'Świadczeniobiorcy z nadciśnieniem i cukrzycą byli kierowani do poradni diabetologicznej.',
  ],
  [
    'Liczba świadczeniobiorców z depresją wzrosła o 12%.',
    'Liczba świadczeniobiorców z depresją wzrosła o 12%.',
  ],
  [
    'Świadczeniobiorcom z autyzmem przyznano 40 miejsc w świetlicy.',
    'Świadczeniobiorcom z autyzmem przyznano 40 miejsc w świetlicy.',
  ],
  [
    'Wśród świadczeniobiorców z chorobą nowotworową przeważają kobiety.',
    'Wśród świadczeniobiorców z chorobą nowotworową przeważają kobiety.',
  ],
  [
    'Świadczeniobiorcy z cukrzycą\nstanowili 14% pacjentów poradni.',
    'Świadczeniobiorcy z cukrzycą\nstanowili 14% pacjentów poradni.',
  ],
  [
    'Świadczeniobiorcy\nz depresją korzystają z poradni.',
    `Świadczeniobiorcy\nz ${Z} korzystają z poradni.`,
  ],
  ['Świadczeniobiorcy z depresją – 120 osób', 'Świadczeniobiorcy z depresją – 120 osób'],
  [
    'Świadczeniobiorcy oczekujący na leczenie z powodu udaru otrzymali nowe terminy.',
    `Świadczeniobiorcy oczekujący na leczenie z powodu ${Z} nowe terminy.`,
  ],
  [
    'Pozostali świadczeniobiorcy z cukrzycą zostali skierowani do innej poradni.',
    'Pozostali świadczeniobiorcy z cukrzycą zostali skierowani do innej poradni.',
  ],
  [
    'Świadczeniobiorcy z depresją mają prawo do bezpłatnej konsultacji psychologa.',
    'Świadczeniobiorcy z depresją mają prawo do bezpłatnej konsultacji psychologa.',
  ],
  [
    'Świadczeniobiorcy z padaczką są kierowani do neurologa.',
    'Świadczeniobiorcy z padaczką są kierowani do neurologa.',
  ],
  [
    'Sprawozdanie za 2025 r. Świadczeniobiorcy z depresją stanowili 30% ogółu.',
    'Sprawozdanie za 2025 r. Świadczeniobiorcy z depresją stanowili 30% ogółu.',
  ],
  [
    'Świadczeniobiorcy z chorobą Parkinsona uczestniczyli w rehabilitacji domowej.',
    'Świadczeniobiorcy z chorobą Parkinsona uczestniczyli w rehabilitacji domowej.',
  ],
  [
    'Świadczeniobiorcy chorujący na stwardnienie rozsiane otrzymali dofinansowanie.',
    'Świadczeniobiorcy chorujący na stwardnienie rozsiane otrzymali dofinansowanie.',
  ],
  [
    'Świadczeniobiorcy z depresją oraz ich rodziny korzystają z poradnictwa.',
    'Świadczeniobiorcy z depresją oraz ich rodziny korzystają z poradnictwa.',
  ],
  [
    'Ze względu na COVID-19 świadczeniobiorcy byli przyjmowani zdalnie.',
    `Ze względu na ${Z} świadczeniobiorcy byli przyjmowani zdalnie.`,
  ],
  [
    'W 2025 r. świadczeniobiorcy z depresją odbyli 1200 wizyt.',
    'W 2025 r. świadczeniobiorcy z depresją odbyli 1200 wizyt.',
  ],
  [
    'W poradni świadczeniobiorcy z depresją odbyli 300 wizyt.',
    'W poradni świadczeniobiorcy z depresją odbyli 300 wizyt.',
  ],
  [
    'W 2025 roku świadczeniobiorcy z cukrzycą stanowili 14% pacjentów.',
    'W 2025 roku świadczeniobiorcy z cukrzycą stanowili 14% pacjentów.',
  ],
  [
    'Dotychczasowi świadczeniobiorcy leczeni z powodu depresji zostali przeniesieni do innej poradni.',
    'Dotychczasowi świadczeniobiorcy leczeni z powodu depresji zostali przeniesieni do innej poradni.',
  ],
  [
    'W związku z COVID-19 strony oraz ich pełnomocnicy w dniu 5 maja 2021 r. zawarli ugodę.',
    'W związku z COVID-19 strony oraz ich pełnomocnicy w dniu 5 maja 2021 r. zawarli ugodę.',
  ],
  [
    'Wszyscy świadczeniobiorcy z cukrzycą otrzymali glukometry.',
    `${N} świadczeniobiorcy z cukrzycą otrzymali glukometry.`,
  ],
];

/**
 * Wejścia z pól „regresje” sprawdzeń rund 2 i 3 (testy rundy 3 i oba pliki sprawdzeń), które nie trafiły
 * do grup wyżej. Każde daje wynik main.
 */
const WYCOFANE_REGRESJE: [string, string][] = [
  [
    'Świadczeniobiorczyni pobiera zasiłek stały z powodu schizofrenii.',
    `Świadczeniobiorczyni pobiera zasiłek stały z powodu ${Z}.`,
  ],
  [
    'Świadczeniobiorczyni przyznano zasiłek celowy z uwagi na chorobę nowotworową.',
    `Świadczeniobiorczyni przyznano zasiłek celowy z uwagi na ${Z}.`,
  ],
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
  [
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie,\nponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie,\nponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
  ],
  [
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego,\ngdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego,\ngdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
  ],
  [
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną,\nchyba że świadczeniobiorcy nie miał dostępu do internetu.',
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną,\nchyba że świadczeniobiorcy nie miał dostępu do internetu.',
  ],
  [
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum,\nchyba że wymagała tego sytuacja świadczeniobiorcy.',
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum,\nchyba że wymagała tego sytuacja świadczeniobiorcy.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy\nzgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
    'W związku z COVID-19 strony zawarły aneks do umowy\nzgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
  ],
  [
    'W związku z COVID-19 strony uzgodniły nowy harmonogram\nbo dostawa materiałów została wstrzymana.',
    'W związku z COVID-19 strony uzgodniły nowy harmonogram\nbo dostawa materiałów została wstrzymana.',
  ],
  [
    'W związku z COVID-19 strony ustaliły\nże odbiór zostanie przeprowadzony zdalnie.',
    'W związku z COVID-19 strony ustaliły\nże odbiór zostanie przeprowadzony zdalnie.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks\nnr 3 do umowy który został podpisany 5 maja.',
    'W związku z COVID-19 strony zawarły aneks\nnr 3 do umowy który został podpisany 5 maja.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy\nkiedy okazało się, że dostawy są opóźnione.',
    'W związku z COVID-19 strony zawarły aneks do umowy\nkiedy okazało się, że dostawy są opóźnione.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili na rozprawę.',
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili.',
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili.',
  ],
  [
    'W związku z COVID-19 strony oraz świadkowie się nie stawili na rozprawę.',
    'W związku z COVID-19 strony oraz świadkowie się nie stawili na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony oraz ich pełnomocnicy się stawili w maseczkach.',
    'W związku z COVID-19 strony oraz ich pełnomocnicy się stawili w maseczkach.',
  ],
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
  [
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie, ponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
    'Ze względu na COVID-19 rozprawę przeprowadzono zdalnie, ponieważ pełnomocnik świadczeniobiorcy przebywał za granicą.',
  ],
  [
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego, gdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
    'W związku z COVID-19 zasiłki celowe przyznawano bez wywiadu środowiskowego, gdy sytuacja świadczeniobiorcy nie budziła wątpliwości.',
  ],
  [
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną, chyba że świadczeniobiorcy nie miał dostępu do internetu.',
    'Z uwagi na COVID-19 dokumenty przyjmowano wyłącznie drogą elektroniczną, chyba że świadczeniobiorcy nie miał dostępu do internetu.',
  ],
  [
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum, chyba że wymagała tego sytuacja świadczeniobiorcy.',
    'Z uwagi na COVID-19 wizyty domowe były ograniczone do niezbędnego minimum, chyba że wymagała tego sytuacja świadczeniobiorcy.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy zgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
    'W związku z COVID-19 strony zawarły aneks do umowy zgodnie z którym termin został przedłużony do 30 czerwca 2021 r.',
  ],
  [
    'W związku z COVID-19 strony uzgodniły nowy harmonogram bo dostawa materiałów została wstrzymana.',
    'W związku z COVID-19 strony uzgodniły nowy harmonogram bo dostawa materiałów została wstrzymana.',
  ],
  [
    'W związku z COVID-19 strony ustaliły że odbiór zostanie przeprowadzony zdalnie.',
    'W związku z COVID-19 strony ustaliły że odbiór zostanie przeprowadzony zdalnie.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks nr 3 do umowy który został podpisany 5 maja.',
    'W związku z COVID-19 strony zawarły aneks nr 3 do umowy który został podpisany 5 maja.',
  ],
  [
    'W związku z COVID-19 strony zawarły aneks do umowy kiedy okazało się, że dostawy są opóźnione.',
    'W związku z COVID-19 strony zawarły aneks do umowy kiedy okazało się, że dostawy są opóźnione.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili\nna rozprawę.',
    'W związku z COVID-19 strony i ich pełnomocnicy się nie stawili\nna rozprawę.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy\nsię nie stawili na rozprawę.',
    'W związku z COVID-19 strony i ich pełnomocnicy\nsię nie stawili na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony oraz świadkowie\nsię nie stawili na rozprawę.',
    'W związku z COVID-19 strony oraz świadkowie\nsię nie stawili na rozprawę.',
  ],
  [
    'W związku z próbą samobójczą\nświadczeniobiorcy zostali powiadomieni członkowie rodziny.',
    'W związku z próbą samobójczą\nświadczeniobiorcy zostali powiadomieni członkowie rodziny.',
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
    'Świadczeniobiorcy przyznano zasiłek celowy\nz powodu cukrzycy.',
  ],
  [
    'Stan zdrowia świadczeniobiorcy uległ pogorszeniu\nw związku z postępującą chorobą Parkinsona.',
    'Stan zdrowia świadczeniobiorcy uległ pogorszeniu\nw związku z postępującą chorobą Parkinsona.',
  ],
  [
    'Stan zdrowia\nświadczeniobiorcy uległ pogorszeniu w związku z postępującą chorobą Parkinsona.',
    `Stan zdrowia\nświadczeniobiorcy uległ pogorszeniu w związku z ${Z}.`,
  ],
  [
    'Ze względu na depresję\nświadczeniobiorcy postępowanie zawieszono.',
    'Ze względu na depresję\nświadczeniobiorcy postępowanie zawieszono.',
  ],
  [
    'Świadczeniobiorczyni otrzymała zasiłek\nw związku z nerwicą.',
    'Świadczeniobiorczyni otrzymała zasiłek\nw związku z nerwicą.',
  ],
  [
    'Lekarz wystawił\nświadczeniobiorcy zwolnienie lekarskie.',
    'Lekarz wystawił\nświadczeniobiorcy zwolnienie lekarskie.',
  ],
  [
    'Lekarz wystawił świadczeniobiorcy\nzwolnienie lekarskie.',
    'Lekarz wystawił świadczeniobiorcy\nzwolnienie lekarskie.',
  ],
  [
    'Świadczeniobiorcy, z uwagi na depresję, pomaga asystent rodziny.',
    `Świadczeniobiorcy, z uwagi na ${Z}, pomaga asystent rodziny.`,
  ],
  [
    'Świadczeniobiorcy, z powodu stwardnienia rozsianego, Ośrodek zapewnia transport.',
    `Świadczeniobiorcy, z powodu ${Z}, Ośrodek zapewnia transport.`,
  ],
  [
    'Świadczeniobiorcy, w związku z chorobą Alzheimera, pomaga opiekunka z PCK.',
    `Świadczeniobiorcy, w związku z ${Z}, pomaga opiekunka z PCK.`,
  ],
  [
    'Świadczeniobiorcy, ze względu na postępującą chorobę Parkinsona, Ośrodek zapewnia usługi opiekuńcze.',
    `Świadczeniobiorcy, ze względu na ${Z}, Ośrodek zapewnia usługi opiekuńcze.`,
  ],
  [
    'Świadczeniobiorcy od kilku lat z powodu depresji pomaga asystent rodziny.',
    `Świadczeniobiorcy od kilku lat z powodu ${Z} pomaga asystent rodziny.`,
  ],
  [
    'Świadczeniobiorcy w miejscu zamieszkania z powodu choroby Alzheimera pomaga opiekunka.',
    `Świadczeniobiorcy w miejscu zamieszkania z powodu ${Z} pomaga opiekunka.`,
  ],
  [
    'Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu depresji pomaga asystent rodziny.',
    `Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu ${Z} pomaga asystent rodziny.`,
  ],
  [
    'Świadczeniobiorcy w codziennym funkcjonowaniu ze względu na demencję pomaga sąsiadka.',
    `Świadczeniobiorcy w codziennym funkcjonowaniu ze względu na ${Z} pomaga sąsiadka.`,
  ],
  [
    'Świadczeniobiorcy, w związku z cukrzycą, pielęgniarka co tydzień mierzy poziom cukru.',
    `Świadczeniobiorcy, w związku z ${Z}, pielęgniarka co tydzień mierzy poziom cukru.`,
  ],
  [
    'Świadczeniobiorcy z Gdańska, z uwagi na depresję, pomaga asystent rodziny.',
    `Świadczeniobiorcy z Gdańska, z uwagi na ${Z}, pomaga asystent rodziny.`,
  ],
  [
    'Świadczeniobiorcy z uwagi na znaczny stopień niepełnosprawności z powodu stwardnienia rozsianego Ośrodek zapewnia usługi opiekuńcze.',
    `Świadczeniobiorcy z uwagi na znaczny stopień niepełnosprawności z powodu ${Z}.`,
  ],
  [
    '2. Świadczeniobiorcy, z uwagi na depresję, pomaga asystent rodziny.',
    `2. Świadczeniobiorcy, z uwagi na ${Z}, pomaga asystent rodziny.`,
  ],
  [
    '- Świadczeniobiorcy, z uwagi na depresję, pomaga asystent rodziny.',
    `- Świadczeniobiorcy, z uwagi na ${Z}, pomaga asystent rodziny.`,
  ],
  [
    'Świadczeniobiorcy, z uwagi na depresję i myśli samobójcze, przyznano pomoc psychologa.',
    `Świadczeniobiorcy, z uwagi na ${Z}, przyznano pomoc psychologa.`,
  ],
  [
    'Świadczeniobiorcy, z uwagi na depresję i myśli samobójcze, zapewniono wsparcie psychologa.',
    `Świadczeniobiorcy, z uwagi na ${Z}, zapewniono wsparcie psychologa.`,
  ],
  [
    'Świadczeniobiorcy w związku z hospitalizacją z powodu depresji i myśli samobójczych wypłacono zasiłek okresowy.',
    `Świadczeniobiorcy w związku z hospitalizacją z powodu ${Z} wypłacono zasiłek okresowy.`,
  ],
  [
    'Świadczeniobiorcy w trakcie pobytu w szpitalu z powodu depresji i myśli samobójczych przyznano zasiłek celowy.',
    `Świadczeniobiorcy w trakcie pobytu w szpitalu z powodu ${Z} przyznano zasiłek celowy.`,
  ],
  [
    'Świadczeniobiorcy, z powodu depresji, pomogli znajomi z parafii.',
    `Świadczeniobiorcy, z powodu ${Z}, pomogli znajomi z parafii.`,
  ],
  [
    'Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu depresji pomagali znajomi.',
    `Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu ${Z} pomagali znajomi.`,
  ],
  [
    'Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu depresji pomagali krewni.',
    `Świadczeniobiorcy w okresie od 1 do 31 marca 2025 r. z powodu ${Z} pomagali krewni.`,
  ],
  [
    'Świadczeniobiorcy, ze względu na postępującą demencję, całodobową opiekę zapewniają dzieci.',
    `Świadczeniobiorcy, ze względu na ${Z}, całodobową opiekę zapewniają dzieci.`,
  ],
  [
    'Świadczeniobiorcy, z uwagi na depresję, mają zostać wypłacone zaległe świadczenia.',
    `Świadczeniobiorcy, z uwagi na ${Z}, mają zostać wypłacone zaległe świadczenia.`,
  ],
  [
    'Świadczeniobiorcy, z uwagi na wiek, pomaga asystent rodziny. Rozpoznanie: cukrzyca typu 2, nadciśnienie tętnicze.',
    `Świadczeniobiorcy, z uwagi na wiek, pomaga asystent rodziny. Rozpoznanie: ${Z}, ${Z}.`,
  ],
  [
    'W tym roku świadczeniobiorcy z depresją stanowili 8% ogółu.',
    'W tym roku świadczeniobiorcy z depresją stanowili 8% ogółu.',
  ],
  [
    'Ogółem świadczeniobiorcy z depresją stanowili 8%.',
    'Ogółem świadczeniobiorcy z depresją stanowili 8%.',
  ],
  [
    'Na terenie gminy świadczeniobiorcy z chorobą alkoholową stanowią 5% ogółu.',
    'Na terenie gminy świadczeniobiorcy z chorobą alkoholową stanowią 5% ogółu.',
  ],
  [
    'W latach 2023–2025 świadczeniobiorcy z depresją otrzymali 340 zasiłków.',
    'W latach 2023–2025 świadczeniobiorcy z depresją otrzymali 340 zasiłków.',
  ],
  [
    'Świadczeniobiorcy z depresją stanowili 8% ogółu, natomiast świadczeniobiorcy z cukrzycą 12%.',
    'Świadczeniobiorcy z depresją stanowili 8% ogółu, natomiast świadczeniobiorcy z cukrzycą 12%.',
  ],
  [
    'Świadczeniobiorcy z depresją oraz świadczeniobiorcy z cukrzycą stanowili łącznie 20% ogółu.',
    'Świadczeniobiorcy z depresją oraz świadczeniobiorcy z cukrzycą stanowili łącznie 20% ogółu.',
  ],
  [
    'W 2025 r. Ośrodek objął pomocą 1200 osób. Świadczeniobiorcy z depresją stanowili 8%, a świadczeniobiorcy z chorobą alkoholową 5%.',
    'W 2025 r. Ośrodek objął pomocą 1200 osób. Świadczeniobiorcy z depresją stanowili 8%, a świadczeniobiorcy z chorobą alkoholową 5%.',
  ],
  [
    'Świadczeniobiorcy chorzy na cukrzycę otrzymali paski do glukometrów.',
    'Świadczeniobiorcy chorzy na cukrzycę otrzymali paski do glukometrów.',
  ],
  [
    'Świadczeniobiorcy przewlekle chorzy na cukrzycę otrzymali paski do glukometrów.',
    'Świadczeniobiorcy przewlekle chorzy na cukrzycę otrzymali paski do glukometrów.',
  ],
  [
    'Świadczeniobiorcy starsi i chorzy na cukrzycę stanowili 30% ogółu.',
    'Świadczeniobiorcy starsi i chorzy na cukrzycę stanowili 30% ogółu.',
  ],
  [
    'Świadczeniobiorcy ubodzy i chorzy na depresję otrzymali zasiłki celowe.',
    'Świadczeniobiorcy ubodzy i chorzy na depresję otrzymali zasiłki celowe.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy, mimo prawidłowego wezwania, nie stawili się na rozprawę.',
    'W związku z COVID-19 strony i ich pełnomocnicy, mimo prawidłowego wezwania, nie stawili się na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy 5 maja 2021 r. nie stawili się na rozprawę.',
    'W związku z COVID-19 strony i ich pełnomocnicy 5 maja 2021 r. nie stawili się na rozprawę.',
  ],
  [
    'W związku z COVID-19 strony i ich pełnomocnicy na rozprawę w dniu 5 maja 2021 r. się nie stawili.',
    'W związku z COVID-19 strony i ich pełnomocnicy na rozprawę w dniu 5 maja 2021 r. się nie stawili.',
  ],
  [
    'W związku z COVID-19 strony oraz świadkowie na posiedzenie wyznaczone na 5 maja 2021 r. nie stawili się.',
    'W związku z COVID-19 strony oraz świadkowie na posiedzenie wyznaczone na 5 maja 2021 r. nie stawili się.',
  ],
  [
    'W związku z COVID-19 strony wraz z pełnomocnikami nie stawiły się na rozprawę.',
    'W związku z COVID-19 strony wraz z pełnomocnikami nie stawiły się na rozprawę.',
  ],
  [
    'Psycholog Anna Nowak nie świadczy pracy w programie leczenia substytucyjnego od 1 maja.',
    `Psycholog ${N} nie świadczy pracy w programie leczenia substytucyjnego od 1 maja.`,
  ],
  [
    'Terapeutka Anna Nowak nie świadczy pracy w programie terapii uzależnień od 1 maja.',
    `Terapeutka ${N} nie świadczy pracy w programie terapii uzależnień od 1 maja.`,
  ],
  [
    'Pielęgniarka Anna Nowak nie świadczy pracy przy dializach od 1 kwietnia 2025 r.',
    `Pielęgniarka ${N} nie świadczy pracy przy dializach od 1 kwietnia 2025 r.`,
  ],
  [
    'Pan Jan Nowak złożył ofertę i ubiega się o świadczenie usług leczenia uzależnień.',
    `Pan ${N} złożył ofertę i ubiega się o świadczenie usług leczenia uzależnień.`,
  ],
  [
    'Pani Anna Kowalska, prowadząca działalność gospodarczą, ubiega się o świadczenie usług rehabilitacji po udarze.',
    `Pani ${N}, prowadząca działalność gospodarczą, ubiega się o świadczenie usług rehabilitacji po udarze.`,
  ],
  [
    'Pan Jan Nowak wnioskuje o świadczenie usług terapii depresji w ramach programu gminnego.',
    `Pan ${N} wnioskuje o świadczenie usług terapii depresji w ramach programu gminnego.`,
  ],
];

test.each([
  ...WYCOFANE_STRONA,
  ...WYCOFANE_STRONY_PODMIOT,
  ...WYCOFANE_PRACA,
  ...WYCOFANE_ODBIORCA,
  ...WYCOFANE_SWIADCZENIOBIORCA,
  ...WYCOFANE_REGRESJE,
])('przyczyna (wycofane w rundzie 4, stan jak main): %s', (input, expected) => {
  expect(redactPII(input).redacted).toBe(expected);
});

// K7: idempotencja każdego przypadku w obu trybach (osobny test na wejście, żeby limit czasu dotyczył
// jednego zdania, a nie całego zbioru).
const IDEMPOTENCJA: string[] = [
  ...ramy('świadczenie'),
  ...ramy('zasiłek'),
  ...[
    ...ZAKRYTE_SWIADCZENIE,
    ...ZAKRYTE_SWIADCZENIE_DALSZE,
    ...JAWNE_USLUGODAWCA,
    ...JAWNE_UMOWA_USLUGODAWCY,
    ...JAWNE_TEMAT,
    ...WYCOFANE_STRONA,
    ...WYCOFANE_STRONY_PODMIOT,
    ...WYCOFANE_PRACA,
    ...WYCOFANE_ODBIORCA,
    ...WYCOFANE_SWIADCZENIOBIORCA,
    ...WYCOFANE_REGRESJE,
  ].map(([i]) => i),
  ...JAWNE_BEZ_OSOBY,
];

test.each(IDEMPOTENCJA)('przyczyna: idempotencja, także w trybie pseudonimów: %s', (t) => {
  for (const opcje of [undefined, { pseudonyms: true }]) {
    const raz = redactPII(t, opcje).redacted;
    expect(redactPII(raz, opcje).redacted).toBe(raz);
  }
});
