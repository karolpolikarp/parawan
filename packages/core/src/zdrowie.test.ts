// Dane o zdrowiu (typ ZDROWIE, maska [DANE O ZDROWIU]): przykłady z ewaluacji 50 pism
// (karty szpitalne, pisma kadrowe, pozwy, zgłoszenia szkody) i przypadki ujemne bez kotwicy.
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, fastestMs, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const Z = '[DANE O ZDROWIU]';

test('dane o zdrowiu: karta informacyjna, kody ICD-10 po kotwicy, leki z dawką', () => {
  const karta = [
    'KARTA INFORMACYJNA Z LECZENIA SZPITALNEGO',
    'Rozpoznanie:',
    'F32.1 epizod depresyjny umiarkowany',
    'J45.0 astma oskrzelowa z przewagą komponenty alergicznej',
    'Pacjent przyjęty w trybie pilnym z powodu nasilenia objawów. Stan przy wypisie dobry.',
    'Zalecenia przy wypisie:',
    'sertralina 50 mg',
    'salbutamol doraźnie',
    'insulina aspart',
    'kontrola w poradni specjalistycznej za 4 tygodnie',
    'lek. Adam Polak',
  ].join('\n');
  const r = redactPII(karta);
  expect(r.redacted).toBe(
    [
      'KARTA INFORMACYJNA Z LECZENIA SZPITALNEGO',
      'Rozpoznanie:',
      Z,
      Z,
      'Pacjent przyjęty w trybie pilnym z powodu nasilenia objawów. Stan przy wypisie dobry.',
      'Zalecenia przy wypisie:',
      Z,
      Z,
      Z,
      'kontrola w poradni specjalistycznej za 4 tygodnie',
      'lek. [IMIĘ I NAZWISKO]',
    ].join('\n'),
  );
  expect(r.found.find((f) => f.type === 'ZDROWIE')?.count).toBe(5);
  const cases: [string, string][] = [
    // wartość w tym samym wierszu: do końca zdania, kropka zostaje
    [
      'Rozpoznanie: K50.0 choroba Leśniowskiego-Crohna. Pacjent wypisany.',
      `Rozpoznanie: ${Z}. Pacjent wypisany.`,
    ],
    ['Rozpoznanie (ICD-10): J45.0, I10', `Rozpoznanie (ICD-10): ${Z}`],
    ['Diagnoza: J45.0 astma oskrzelowa', `Diagnoza: ${Z}`],
    [
      'Choroby współistniejące:\nnadciśnienie tętnicze\nniedoczynność tarczycy\n\nWywiad rodzinny bez obciążeń.',
      `Choroby współistniejące:\n${Z}\n${Z}\n\nWywiad rodzinny bez obciążeń.`,
    ],
    [
      'Rozpoznanie zasadnicze:\n- I10 Nadciśnienie tętnicze\n- E11.9 Cukrzyca typu 2\nlek. Jan Nowak',
      `Rozpoznanie zasadnicze:\n- ${Z}\n- ${Z}\nlek. [IMIĘ I NAZWISKO]`,
    ],
    ['Leki: Euthyrox 50 µg rano, Concor 5 mg 1x dziennie', `Leki: ${Z}`],
    [
      'Leki przyjmowane przewlekle:\nBisocard 5 mg\nXyzanol 10 mg 2 x dziennie\n\nWywiad: bez uwag.',
      `Leki przyjmowane przewlekle:\n${Z}\n${Z}\n\nWywiad: bez uwag.`,
    ],
    [
      'Zalecenia:\nodpoczynek\nmetformina 500 mg 2 x dziennie\nkontrola za miesiąc',
      `Zalecenia:\nodpoczynek\n${Z}\nkontrola za miesiąc`,
    ],
    // kod ICD-10 po słowie, które go zapowiada, wyliczenie kodów i kod w nawiasie po chorobie
    [
      'Pacjentka z rozpoznaniem F32.1 wymaga kontroli.',
      `Pacjentka z rozpoznaniem ${Z} wymaga kontroli.`,
    ],
    [
      'Niezdolność do pracy (kod choroby: M54.5, J45.0 i I10).',
      `Niezdolność do pracy (kod choroby: ${Z}, ${Z} i ${Z}).`,
    ],
    ['U pacjenta stwierdzono astmę oskrzelową (J45.0).', `U pacjenta stwierdzono ${Z}.`],
    // lek z dawką przy kotwicy
    ['Lekarz zalecił sertralinę 50 mg dziennie.', `Lekarz zalecił ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('dane o zdrowiu: frazy opisowe w pismach kadrowych, pozwach i zgłoszeniach szkody', () => {
  const cases: [string, string][] = [
    [
      'Zgodnie z zaświadczeniem lekarskim, po porodzie przez cesarskie cięcie przeciwwskazane jest dźwiganie ciężarów do końca roku.',
      `Zgodnie z zaświadczeniem lekarskim, ${Z} przez ${Z} przeciwwskazane jest ${Z} do końca roku.`,
    ],
    [
      'Od około dwóch lat pozwany nadużywa alkoholu, a w domu dochodziło do awantur.',
      `Od około dwóch lat pozwany ${Z}, a w domu dochodziło do awantur.`,
    ],
    [
      'W wyniku zdarzenia doznałem stłuczenia klatki piersiowej i przebywałem na zwolnieniu lekarskim przez 25 dni.',
      `W wyniku zdarzenia doznałem ${Z} i przebywałem na ${Z}.`,
    ],
    [
      'W wyniku zdarzenia doznałam złamania kości promieniowej.',
      `W wyniku zdarzenia doznałam ${Z}.`,
    ],
    // kotwica w zdaniu obok: „zaświadczeniem lekarza” stoi w następnym zdaniu
    [
      'Pracownica potrzebuje elastycznego czasu pracy w związku z koniecznością rehabilitacji ruchowej trzy razy w tygodniu. Potrzeba wynika z zerwania więzadła krzyżowego przedniego, potwierdzonego zaświadczeniem lekarza.',
      `Pracownica potrzebuje elastycznego czasu pracy w związku z koniecznością ${Z} trzy razy w tygodniu. Potrzeba wynika z ${Z}, potwierdzonego zaświadczeniem lekarza.`,
    ],
    // kotwica słaba („leczenia”, „rozpoznania”) z osobą obok („Pracownicy”); bez osoby patrz test niżej
    [
      'Pracownicy zapewniono czas pracy w związku z koniecznością wizyt u psychiatry co dwa tygodnie. Potrzeba wynika z leczenia epizodu depresyjnego.',
      `Pracownicy zapewniono czas pracy w związku z koniecznością ${Z} co dwa tygodnie. Potrzeba wynika z leczenia ${Z}.`,
    ],
    [
      'Pracownicy zapewniono przerwy na pomiar glikemii i podanie insuliny. Potrzeba wynika z rozpoznania cukrzycy typu 1.',
      `Pracownicy zapewniono przerwy na ${Z} i ${Z}. Potrzeba wynika z rozpoznania ${Z}.`,
    ],
    [
      'Pani Anna Nowak choruje na chorobę Hashimoto, co potwierdza zaświadczenie lekarskie.',
      `Pani [IMIĘ I NAZWISKO] choruje na ${Z}, co potwierdza zaświadczenie lekarskie.`,
    ],
    [
      'Choroba Parkinsona została rozpoznana u ojca w 2019 r.',
      `${Z} została rozpoznana u ojca w 2019 r.`,
    ],
    ['Mąż nadużywał alkoholu przez wiele lat.', `Mąż ${Z} przez wiele lat.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // typ wyłączony albo z własną maską
  expect(redactPII('Pozwany nadużywa alkoholu.', { types: ['IMIE'] }).redacted).toBe(
    'Pozwany nadużywa alkoholu.',
  );
  expect(
    redactPII('Pozwany nadużywa alkoholu.', { masks: { ZDROWIE: '[ZDROWIE]' } }).redacted,
  ).toBe('Pozwany [ZDROWIE].');
  // idempotencja: drugi przebieg nie zmienia wyniku
  const once = redactPII('Rozpoznanie: F32.1 epizod depresyjny. Leki: sertralina 50 mg.').redacted;
  expect(redactPII(once).redacted).toBe(once);
});

test('dane o zdrowiu: bez kotwicy i bez danych osoby tekst zostaje', () => {
  const same = [
    // „I10” bez kotwicy to też numer sali albo formularza
    'Spotkanie odbędzie się w sali I10 na drugim piętrze.',
    'Formularz I10 należy złożyć do 30 czerwca.',
    'Kod: A12 dotyczy wniosku.',
    'Oddział Kardiologii, sala 12, ICD-10 nie dotyczy.',
    'specjalista chorób wewnętrznych',
    // zdania o zdrowiu bez nazwy choroby i ogólne wzmianki bez kotwicy
    'Dane o zdrowiu pacjenta przetwarza Szpital Miejski zgodnie z art. 9 RODO.',
    'Zgodnie z art. 9 RODO dane o zdrowiu, w tym o nałogach, są szczególnej kategorii.',
    'Program profilaktyki cukrzycy i nadciśnienia tętniczego realizuje gmina.',
    'Wynika to z depresji gospodarczej lat 30.',
    'Osoba uzależniona od alkoholu nie może prowadzić pojazdu.',
    // nazwa instytucji z chorobą w nazwie
    'Centrum Leczenia Stwardnienia Rozsianego w Bydgoszczy przyjmuje pacjentów.',
    'Szpital im. Józefa Babińskiego, Oddział Chorób Wewnętrznych.',
    // lek bez dawki albo w cenniku
    'W magazynie jest paracetamol i ibuprofen.',
    'Cena: paracetamol 500 mg, 20 tabletek, 9,99 zł.',
    // homonimy urazów i przeciwwskazań
    'Zerwanie umowy nastąpiło w maju.',
    'Złamanie przepisów skutkuje karą.',
    'Uraz do szefa pozostał mu na lata.',
    'Brak przeciwwskazań do pracy na stanowisku kierowcy.',
    'Przeciwwskazane jest stosowanie kleju w temperaturze poniżej 5 stopni.',
    'Szkolenie z BHP: dźwiganie ciężarów jest przeciwwskazane dla kobiet w ciąży.',
    // „rozpoznanie” sprawy przez sąd, zalecenia pokontrolne
    'Rozpoznanie sprawy nastąpi na posiedzeniu niejawnym.',
    'Rozpoznanie sprawy nastąpi na posiedzeniu, a osoba uzależniona od alkoholu nie może prowadzić pojazdu.',
    'Zalecenia pokontrolne:\n1. Uzupełnić dokumentację.\n2. Przedłożyć raport.',
    // „Diagnoza:” w raporcie technicznym, bez kodu ICD-10
    'Diagnoza: awaria dysku twardego.\nZalecenia:\nwymiana dysku na nowy',
    'Diagnoza:\nuszkodzony zasilacz\nprzegrzany procesor',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
  // Niebieska Karta to procedura przemocy domowej, nie dana o zdrowiu: maska danych szczególnych
  expect(redactPII('W związku z czym wszczęto procedurę Niebieskiej Karty.').redacted).toBe(
    'W związku z czym [DANE SZCZEGÓLNE].',
  );
  // „lek.” to tytuł lekarza, a nie lek
  expect(redactPII('lek. Adam Polak').redacted).toBe('lek. [IMIĘ I NAZWISKO]');
});

test('dane o zdrowiu: tekst ogólny bez konkretnej osoby zostaje (poradnik, przepis, OWU, przetarg, raport)', () => {
  const same = [
    // kotwica słaba bez osoby: poradnik, przepis, OWU, przetarg, program NFZ, regulamin, raport
    'Pracodawca nie może pytać kandydata o stan zdrowia. Pytania o depresję, cukrzycę czy astmę są niedopuszczalne.',
    'Art. 26. Osoba uzależniona od alkoholu, która zgodnie z opinią biegłego wymaga leczenia, może zostać skierowana na leczenie odwykowe.',
    'OWU: ochrona nie obejmuje szkód powstałych wskutek nadużywania alkoholu. Leczenie nowotworu złośliwego jest objęte ochroną do 100 000 zł.',
    'Przedmiotem zamówienia jest dostawa glukometrów do pomiaru glikemii dla pacjentów z cukrzycą typu 2 oraz insuliny ludzkiej 100 j./ml.',
    'Program lekowy B.29: leczenie chorych na stwardnienie rozsiane (ICD-10: G35) finansowany przez NFZ.',
    'Regulamin oddziału. Pacjent ma prawo do informacji. Podanie insuliny odbywa się wyłącznie przez personel pielęgniarski.',
    'ZUS kieruje na rehabilitację leczniczą osoby zagrożone niezdolnością do pracy.',
    'Raport NIK: leczenie nowotworów w Polsce trwa zbyt długo, pacjenci czekają miesiącami.',
    'Ośrodek prowadzi leczenie uzależnienia od alkoholu.',
    'Fundacja wspiera dzieci z cukrzycą typu 1 i finansuje ich leczenie.',
    'Leczenie zawału serca w Polsce kosztuje miliardy złotych.',
    'Narodowy Fundusz Zdrowia finansuje leczenie cukrzycy typu 2 w ramach programu.',
    'Czas pracy w związku z koniecznością wizyt u psychiatry. Program obejmuje leczenie epizodu depresyjnego.',
    // nałóg w liczbie mnogiej i w zdaniu względnym
    'Gminny program profilaktyki: osoby, które nadużywają alkoholu, mogą bezpłatnie skorzystać z terapii.',
    'Kto nadużywa alkoholu, podlega karze.',
    // kody błędów urządzeń i sygnatury to nie ICD-10
    'Reklamacja pralki Bosch. Serwis postawił diagnozę: E18, czyli zablokowana pompa odpływowa.',
    'Diagnoza: F28 – brak zapłonu, wymieniono elektrodę.',
    'Diagnoza: F28 brak zapłonu',
    'Trybunał po rozpoznaniu K12/24 orzekł o zgodności.',
    'Trybunał po rozpoznaniu K 12/24 orzekł o zgodności.',
    // depresja terenu i gospodarki
    'Opinia geotechniczna. Na działce nr 123/4 stwierdzono depresję terenu o głębokości 1,2 m.',
    'W raporcie stwierdzono, że gospodarka wchodzi w depresję.',
    'Sprawa przekazana do rozpoznania. Depresja gospodarcza trwała do 1933.',
    // faktura, cennik, ulotka, lista refundacyjna
    'Faktura VAT nr FV/12/2025. Poz. 1: Ibuprofen 400 mg x 20 szt., Poz. 2: Apap 500 mg. Zalecana cena detaliczna.',
    'Leki na receptę: Xarelto 20 mg – 89,99 zł, Euthyrox 50 µg – 12,50 zł',
    'Ulotka: stosować zgodnie z zaleceniem lekarza. Paracetamol 500 mg',
    'Lista refundacyjna: Xarelto 20 mg we wskazaniach zgodnie z ChPL, stosowany u pacjentów po udarze mózgu.',
    'Pacjent stosuje się do zaleceń. Ibuprofen 400 mg kosztuje 12 zł.',
    // nagłówki sekcji w wykazie kosztów, raporcie IT, ofercie, protokole sądowym i technicznym
    'Wykaz kosztów do zwrotu\nLeki: 450,00 zł\nRehabilitacja: 300,00 zł',
    'Rozpoznanie: atak phishingowy na skrzynkę działu kadr.',
    'Leki: paracetamol, ibuprofen, witamina C – dostępne w sklepie.',
    'Rozpoznanie:\nnastąpiło na posiedzeniu niejawnym\nw dniu 12 marca 2025 r.',
    'Zalecenia:\n- błonnik 30 g dziennie\n- sól 5 g dziennie\n- kontrola w poradni',
    'Protokół.\nZalecenia:\n- dysk 500 g\n- Chlor wolny 0,3 mg',
    // odpowiedź przecząca w ankiecie
    'Choroby przewlekłe: nie\nLeki przyjmowane: nie',
    // szkoda w budynku albo maszynie, a nie uraz osoby
    'W budynku stwierdzono pęknięcia klatki schodowej.',
    'Podczas oględzin stwierdzono pęknięcie kolana instalacji wodnej.',
    'Stwierdzono pęknięcie kostki brukowej na chodniku.',
    'Stwierdzono złamanie ramienia dźwigu.',
    'Pracownik zgłosił, że stwierdzono złamanie ramienia dźwigu.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('dane o zdrowiu: leki bez jednostki, częste rozpoznania, urazy czasownikiem, kody przy L4', () => {
  const cases: [string, string][] = [
    [
      'Pracownik dostarczył L4 z kodem F32 (depresja), zwolnienie do 30 czerwca.',
      `Pracownik dostarczył ${Z} z kodem ${Z} (${Z}), zwolnienie do 30 czerwca.`,
    ],
    [
      'Pacjent przyjmuje Euthyrox N 50 rano i Concor 5 raz dziennie.',
      `Pacjent przyjmuje ${Z} i ${Z}.`,
    ],
    ['Lekarz zalecił Depakine Chrono 500 mg dwa razy dziennie.', `Lekarz zalecił ${Z}.`],
    [
      'Pacjentka leczona onkologicznie z powodu raka piersi, w trakcie chemioterapii.',
      `Pacjentka leczona onkologicznie z powodu ${Z}, w trakcie ${Z}.`,
    ],
    [
      'Rozpoznano u pracownika zapalenie płuc, hospitalizacja trwała tydzień.',
      `Rozpoznano u pracownika ${Z}, hospitalizacja trwała tydzień.`,
    ],
    [
      'Pracownik przebywał na zwolnieniu lekarskim z powodu COVID-19.',
      `Pracownik przebywał na ${Z} z powodu ${Z}.`,
    ],
    [
      'Pani Anna Nowak jest w ciąży, co potwierdza zaświadczenie lekarskie.',
      `Pani [IMIĘ I NAZWISKO] jest ${Z}, co potwierdza zaświadczenie lekarskie.`,
    ],
    [
      'Zgodnie z orzeczeniem lekarskim pracownik ma jaskrę i zaćmę.',
      `Zgodnie z orzeczeniem lekarskim pracownik ma ${Z} i ${Z}.`,
    ],
    ['Pozwany jest nosicielem HCV, zakażony wirusem HIV.', `Pozwany jest ${Z}, ${Z}.`],
    [
      'Poszkodowany doznał obrażeń: złamał nogę w kostce i ma wstrząśnienie mózgu.',
      `Poszkodowany doznał obrażeń: ${Z} i ma ${Z}.`,
    ],
    [
      'W zaświadczeniu lekarskim wskazano, że wnioskodawca od lat choruje na cukrzycę insulinozależną oraz ma nadciśnienie.',
      `W zaświadczeniu lekarskim wskazano, że wnioskodawca od lat choruje na ${Z} oraz ma ${Z}.`,
    ],
    // kod ICD-10 ze spacją po literze albo z przecinkiem
    [
      'Zaświadczenie lekarskie: rozpoznanie F 32.1, leczenie ambulatoryjne.',
      `Zaświadczenie lekarskie: rozpoznanie ${Z}, leczenie ambulatoryjne.`,
    ],
    [
      'Pacjentka z rozpoznaniem J45,0 wymaga kontroli.',
      `Pacjentka z rozpoznaniem ${Z} wymaga kontroli.`,
    ],
    // osoba z pola formularza kilka wierszy wyżej
    ['Nazwisko:\nRozpoznanie\nastma', `Nazwisko:\nRozpoznanie\n${Z}`],
    // uraz osoby obok szkody w mieniu
    [
      'Poszkodowana doznała urazu: stwierdzono złamanie kości promieniowej.',
      `Poszkodowana doznała urazu: stwierdzono ${Z}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('dane o zdrowiu: uwagi weryfikacji, korespondencja, komunikaty i protokoły bez danych osoby', () => {
  const same = [
    // list przewodni: „przesyłam” to czas teraźniejszy, a „Pani Dyrektor” to adresat
    'Dzień dobry, przesyłam ofertę programu leczenia cukrzycy typu 2 i nadciśnienia tętniczego dla Państwa poradni.',
    'Szanowna Pani Dyrektor, w związku z programem leczenia astmy oskrzelowej u dzieci przesyłam informację.',
    'Fundacja wspiera osoby z chorobą Parkinsona. Szanowna Pani Prezes, przesyłam sprawozdanie z leczenia.',
    // pacjenci w liczbie mnogiej i przetarg obok nazwiska osoby reprezentującej
    'Pani Ewa Nowak, kierownik oddziału, informuje, że od 1 stycznia poradnia przyjmuje pacjentów z cukrzycą typu 1 i astmą w nowym budynku.',
    'Szpital, reprezentowany przez Pana Dyrektora Jana Nowaka, ogłasza przetarg na leki do chemioterapii stosowane w leczeniu pacjentów.',
    // pandemia w sprawozdaniu finansowym i regulaminie
    'Rozpoznano, że pandemia COVID-19 istotnie wpłynęła na przychody Spółki w 2021 r.',
    'Spółka doznała znacznych strat w wyniku pandemii COVID-19.',
    'W okresie pandemii COVID-19 pracownik, który przedstawi zwolnienie lekarskie, zachowuje prawo do wynagrodzenia.',
    // protokoły techniczne i budowlane
    'W trakcie kontroli stwierdzono nadciśnienie w przewodzie zasilającym. Kontrolę przeprowadził pracownik działu technicznego.',
    'Na linii L4 wystąpiło nadciśnienie, operator zatrzymał prasę.',
    'Kierownik budowy, Pan Jan Nowak, odnotował złamanie żebra konstrukcyjnego stropu. Stwierdzono również pęknięcie stopy słupa.',
    'W protokole stwierdzono pęknięcie stopy fundamentowej. Inwestor, Pan Adam Lis, wnosi o usunięcie usterek.',
    'Pracownik doznał złamania nogi stołu podczas montażu.',
    // depresja rynku i tytuł ustawy
    'Raport: w II kwartale rozpoznano przychód 2,4 mln zł; zarząd (Pan Jan Nowak) ocenia wpływ depresji na rynku nieruchomości.',
    // tytuł ustawy sam w sobie zostaje jawny (z zakrytym leczeniem uczestnika: przypadek w `cases` niżej)
    'Sejm uchwalił ustawę o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi.',
    // „leczony”, „leczona” w przepisie, programie lekowym i regulaminie
    'Osoba uzależniona od alkoholu może być leczona bez jej zgody tylko w przypadkach określonych w ustawie.',
    'W ramach programu lekowego leczony jest nowotwór złośliwy nerki u dorosłych.',
    'Regulamin: pacjent leczony w poradni ma prawo do informacji. Cukrzyca typu 2 jest chorobą przewlekłą.',
  ];
  // imiona i nazwiska znikają jak dotąd; sprawdzamy, że nazwy chorób i urazów zostają jawne
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  const cases: [string, string][] = [
    // karta: rozpoznanie z wielkiej litery z kodem w nawiasie i choroba bez kodu
    [
      'Karta informacyjna leczenia szpitalnego\nRozpoznanie zasadnicze:\nZapalenie płuc (J18.9)\nOstra niewydolność oddechowa (J96.0)',
      `Karta informacyjna leczenia szpitalnego\nRozpoznanie zasadnicze:\n${Z}\n${Z}`,
    ],
    [
      'Karta informacyjna leczenia szpitalnego\nChoroby współistniejące:\nNadciśnienie tętnicze\nCukrzyca typu 2',
      `Karta informacyjna leczenia szpitalnego\nChoroby współistniejące:\n${Z}\n${Z}`,
    ],
    ['Rozpoznanie: Zespół bólowy kręgosłupa lędźwiowego (M54.5)', `Rozpoznanie: ${Z}`],
    // urazy ze stroną ciała i częścią ciała po przymiotniku: cała fraza pod jedną maską
    [
      'Pozwany doznał złamania prawej nogi oraz wstrząśnienia mózgu.',
      `Pozwany doznał ${Z} oraz ${Z}.`,
    ],
    [
      'Poszkodowana doznała złamania lewej ręki i stłuczenia głowy.',
      `Poszkodowana doznała ${Z} i ${Z}.`,
    ],
    ['Poszkodowany doznał złamania kości promieniowej prawej ręki.', `Poszkodowany doznał ${Z}.`],
    // recepta jako kotwica leku z dawką
    [
      'Pracownica przedstawiła receptę na sertralinę 50 mg raz dziennie.',
      `Pracownica przedstawiła receptę na ${Z}.`,
    ],
    ['Na recepcie wypisano sertralinę 50 mg.', `Na recepcie wypisano ${Z}.`],
    // kod ICD-10 z opisem: opis pod tą samą maską, kod wyliczenia po opisie też
    [
      'Wypis ze szpitala z rozpoznaniem J45.0 Astma oskrzelowa.',
      `Wypis ze szpitala z rozpoznaniem ${Z}.`,
    ],
    [
      'Pracownik dostarczył zwolnienie lekarskie z kodem choroby F32 Epizod depresyjny.',
      `Pracownik dostarczył ${Z} z kodem choroby ${Z}.`,
    ],
    ['Pacjentka z rozpoznaniem J45.0 Astma oskrzelowa, I10', `Pacjentka z rozpoznaniem ${Z}, ${Z}`],
    [
      'Pacjentka z rozpoznaniem J45.0 Astma oskrzelowa wymaga kontroli.',
      `Pacjentka z rozpoznaniem ${Z} wymaga kontroli.`,
    ],
    // osoba dalej kotwiczy: list do adresata z urzędem, ale pisany w pierwszej osobie o sobie
    [
      'Szanowna Pani Dyrektor, informuję, że choruję na cukrzycę typu 1.',
      `Szanowna Pani Dyrektor, informuję, że choruję na ${Z}.`,
    ],
    ['Pacjentka leczona z powodu nowotworu złośliwego piersi.', `Pacjentka leczona z powodu ${Z}.`],
    // imię i nazwisko tuż przed imiesłowem „leczony” to osoba (przypadek męski)
    [
      'Pacjent Jan Nowak leczony z powodu cukrzycy typu 2.',
      `Pacjent [IMIĘ I NAZWISKO] leczony z powodu ${Z}.`,
    ],
    ['Jan Nowak leczony z powodu astmy oskrzelowej.', `[IMIĘ I NAZWISKO] leczony z powodu ${Z}.`],
    // wniosek o zobowiązanie konkretnego uczestnika: leczenie odwykowe zakryte, tytuł ustawy (podstawa
    // prawna, „przeciwdziałaniu alkoholizmowi”) zostaje jawny
    [
      'Wnioskodawczyni, Pani Anna Lis, wnosi o zobowiązanie uczestnika do leczenia odwykowego na podstawie ustawy o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi.',
      `Wnioskodawczyni, Pani [IMIĘ I NAZWISKO], wnosi o zobowiązanie uczestnika do ${Z} na podstawie ustawy o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  expect(
    redactPII('Pacjentka Maria Kowalska, lat 40. Rozpoznanie: J45.0 Astma oskrzelowa').redacted,
  ).toBe(`Pacjentka [IMIĘ I NAZWISKO], lat 40. Rozpoznanie: ${Z}`);
});

test(
  'dane o zdrowiu: długie ciągi odstępów i długie wiersze nie spowalniają redakcji',
  () => {
    const inputs = [
      `sertralina 50 mg${' '.repeat(200000)}x`,
      `Lekarz zalecił sertralina 50 mg${'\t'.repeat(50000)},`,
      'astma oskrzelowa, '.repeat(11000),
      'sertralina 50 mg, '.repeat(11000),
      '{"opis":"pacjent z astmą oskrzelową, nadciśnieniem tętniczym","x":1},'.repeat(3000),
    ];
    for (const t of inputs) {
      expect(
        fastestMs(() => redactPII(t, { types: ['ZDROWIE'] }), 2000),
        t.slice(0, 30),
      ).toBeLessThan(2000);
    }
  },
  LIMIT_TESTU_CZASU,
);

test('dane o zdrowiu: kotwica w zdaniu wymaga konkretnej osoby (słownik, statystyka, podmiot ogólny, przykład leku, definicja)', () => {
  const same = [
    // „kod choroby” i „ICD” w zdaniu słownikowym albo statystycznym
    'Kod choroby J18.9 oznacza zapalenie płuc, nieokreślone.',
    'Kod choroby: E11 - cukrzyca typu 2 (opis w słowniku ICD-10).',
    'Kod choroby E11 dotyczy cukrzycy typu 2; w 2025 r. zgłoszono 1,2 mln porad.',
    // podmiot ogólny z zaimkiem względnym
    'Osoba, która choruje na cukrzycę, może skorzystać z ulgi.',
    'Każdy pacjent, który choruje na cukrzycę, ma prawo do edukacji.',
    'Kto choruje na astmę oskrzelową, powinien unikać dymu.',
    // lek jako przykład, w instrukcji albo w statystyce
    'W razie bólu można przyjąć np. paracetamol 500 mg doraźnie.',
    'Lekarz zalecił leki przeciwbólowe, np. ibuprofen 200 mg.',
    'Lekarz POZ zalecił w 2025 r. 1,2 mln recept na metforminę 500 mg.',
    'Lekarz zalecił, by w przypadku gorączki stosować paracetamol 500 mg (instrukcja w ulotce).',
    'Lekarz zalecił leki, m.in. ibuprofen 200 mg, zgodnie z ulotką.',
    // pusta odpowiedź i definicja po etykiecie
    'Choroby współistniejące: brak danych. Pacjent wypisany.',
    'Choroby współistniejące: nie dotyczy',
    'Choroby współistniejące: b.d.',
    'Rozpoznanie: zgodnie z definicją w rozporządzeniu Ministra Zdrowia.',
    'Rozpoznanie: w rozumieniu art. 5 ustawy cukrzyca jest chorobą przewlekłą.',
    // „Rozpoznanie” bez dwukropka z kodem w zdaniu ogólnym
    'Rozpoznanie E11 nie jest wymagane do refundacji.',
    'Rozpoznanie J45 jest wymagane przy wniosku.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
  const cases: [string, string][] = [
    // zaimek osobowy po czasowniku lekarza to osoba
    ['Lekarz zalecił mu sertralinę 50 mg dziennie.', `Lekarz zalecił mu ${Z}.`],
    // kod choroby przy osobie albo przy zwolnieniu lekarskim
    [
      'Pracownik dostarczył zaświadczenie z kodem choroby F32.',
      `Pracownik dostarczył zaświadczenie z kodem choroby ${Z}.`,
    ],
    ['Kod choroby: F32.1', `Kod choroby: ${Z}`],
    // wartość etykiety kończy się na końcu zdania i przed imieniem i nazwiskiem
    [
      'Choroby współistniejące: nadciśnienie tętnicze. Pacjent wypisany.',
      `Choroby współistniejące: ${Z}. Pacjent wypisany.`,
    ],
    ['Rozpoznanie: astma oskrzelowa Jan Kowalski', `Rozpoznanie: ${Z} [IMIĘ I NAZWISKO]`],
    // zdanie względne przy konkretnej osobie dalej wskazuje osobę
    [
      'Pracownik, który choruje na cukrzycę, przedstawił zaświadczenie.',
      `Pracownik, który choruje na ${Z}, przedstawił zaświadczenie.`,
    ],
    [
      'Jan Kowalski, który choruje na cukrzycę, wnosi o zwolnienie.',
      `[IMIĘ I NAZWISKO], który choruje na ${Z}, wnosi o zwolnienie.`,
    ],
    // imię i nazwisko w tym samym zdaniu to osoba przy kotwicy słabej
    [
      'Jan Kowalski z rozpoznaniem F32.1 wymaga kontroli.',
      `[IMIĘ I NAZWISKO] z rozpoznaniem ${Z} wymaga kontroli.`,
    ],
    // imię i nazwisko w zdaniu obok nie robi z raportu karty pacjenta
    [
      'Fundusz Zdrowia finansuje leczenie cukrzycy. Jan Kowalski jest prezesem.',
      'Fundusz Zdrowia finansuje leczenie cukrzycy. [IMIĘ I NAZWISKO] jest prezesem.',
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  expect(
    redactPII('Rozpoznanie: astma oskrzelowa, Jan Kowalski, lat 54', { pseudonyms: true }).redacted,
  ).toBe(`Rozpoznanie: ${Z}, [OSOBA-A], lat 54`);
});

test('dane o zdrowiu: reguła ogólna, populacja i słownik przy imieniu prelegenta zostają jawne', () => {
  const same = [
    'Kod choroby jest wymagany na zwolnieniu, np. J18.9 oznacza zapalenie płuc.',
    'Każda osoba, która cierpi na astmę, może otrzymać refundację.',
    'Kto doznał urazu, powinien zgłosić się do SOR.',
    'Ludzie, którzy chorują na cukrzycę, żyją dłużej niż kiedyś.',
    'Ulotka: dorośli mogą stosować ibuprofen 200 mg co 6 godzin.',
    'Na przykład amoksycylina 500 mg bywa stosowana przy anginie.',
    'W Polsce wystawiono 3 mln recept na sertralinę 50 mg.',
    'Leki takie jak metformina 500 mg obniżają poziom cukru.',
    'Rozpoznanie: definicja cukrzycy według WHO.',
    'Kod choroby F32 oznacza epizod depresyjny według klasyfikacji ICD-10.',
    'Liczba porad z kodem choroby J45 wzrosła w 2024 r.',
    'Statystyka NFZ: rozpoznanie E11 postawiono u 3 mln osób.',
    'Choroby współistniejące: bd',
    'Program obejmuje leczenie, m.in. insulina glargine 100 j./ml.',
    // podmiot ze zdaniem względnym i czasownikiem modalnym to reguła o każdym takim pacjencie
    'Pacjent, który choruje na astmę, może otrzymać refundację leków.',
    'Pacjent, który choruje na cukrzycę, powinien kontrolować glikemię.',
    'Chory, który cierpi na depresję, ma prawo do zwolnienia.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
  const cases: [string, string][] = [
    // imię i nazwisko prelegenta czy autora w zdaniu o grupie albo o słowniku nie robi z niego pacjenta
    [
      'Na konferencji Jan Kowalski omówił rozpoznanie astmy oskrzelowej u dzieci.',
      'Na konferencji [IMIĘ I NAZWISKO] omówił rozpoznanie astmy oskrzelowej u dzieci.',
    ],
    [
      'Kod choroby J45 (ICD-10) oznacza astmę; Jan Kowalski jest autorem opracowania.',
      'Kod choroby J45 (ICD-10) oznacza astmę; [IMIĘ I NAZWISKO] jest autorem opracowania.',
    ],
    // bez czasownika modalnego albo z imieniem to dalej konkretna osoba
    [
      'Pacjent, który choruje na cukrzycę, otrzymał skierowanie.',
      `Pacjent, który choruje na ${Z}, otrzymał skierowanie.`,
    ],
    [
      'Jan Kowalski, który choruje na cukrzycę, może pracować zdalnie.',
      `[IMIĘ I NAZWISKO], który choruje na ${Z}, może pracować zdalnie.`,
    ],
    ['Jan Kowalski ma rozpoznanie astmy oskrzelowej.', `[IMIĘ I NAZWISKO] ma rozpoznanie ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('dane o zdrowiu: częste zapisy (etykieta ICD-10, rozpoznania w wierszach, lek spoza słownika, „choruje na”)', () => {
  const cases: [string, string][] = [
    // etykieta ICD-10 na początku wiersza albo po „Rozpoznanie:”, kod po „z powodu” przy osobie
    ['ICD10: F32.1', `ICD10: ${Z}`],
    ['ICD-10: I10', `ICD-10: ${Z}`],
    [
      'Skierowanie\nICD-10: K21.0\nlek. Jan Nowak',
      `Skierowanie\nICD-10: ${Z}\nlek. [IMIĘ I NAZWISKO]`,
    ],
    ['ICD-10 J45.0', `ICD-10 ${Z}`],
    ['Rozpoznanie: ICD10 F32.1', `Rozpoznanie: ${Z}`],
    ['Pracownik leczony z powodu S82.6.', `Pracownik leczony z powodu ${Z}.`],
    // rozpoznania bez kodu w kolejnych wierszach karty osoby, do wiersza opisu
    [
      'Pacjent: Jan Nowak\nRozpoznanie:\nNiewydolność serca\nMigotanie przedsionków\nPacjent wypisany do domu',
      `Pacjent: [IMIĘ I NAZWISKO]\nRozpoznanie:\n${Z}\n${Z}\nPacjent wypisany do domu`,
    ],
    [
      'Pacjentka: Anna Lis\nRozpoznanie:\nZespół depresyjny\nZaburzenia lękowe\n\nStan dobry',
      `Pacjentka: [IMIĘ I NAZWISKO]\nRozpoznanie:\n${Z}\n${Z}\n\nStan dobry`,
    ],
    [
      'PESEL: 44051401359\nRozpoznanie:\nPrzewlekła obturacyjna choroba płuc',
      `PESEL: [PESEL]\nRozpoznanie:\n${Z}`,
    ],
    // lek spoza słownika z dawką i dawkowaniem po czasowniku przyjmowania lub zalecenia
    [
      'Pracownik choruje na nadciśnienie, przyjmuje Augmentin 875 mg.',
      `Pracownik choruje na ${Z}, przyjmuje ${Z}.`,
    ],
    ['Przyjmuje Duphaston 10 mg 2 x dziennie.', `Przyjmuje ${Z}.`],
    ['Przyjmuje Lorafen 1 mg na noc.', `Przyjmuje ${Z}.`],
    ['Przyjmuje Tramal 50 mg doraźnie.', `Przyjmuje ${Z}.`],
    ['Zalecono syrop Mucosolvan 5 ml 3x dziennie.', `Zalecono ${Z}.`],
    ['Lekarz zalecił mu Xyzanol 20 mg co 8 godzin.', `Lekarz zalecił mu ${Z}.`],
    ['Zalecenia:\nLetrox 75 µg rano na czczo', `Zalecenia:\n${Z}`],
    // „choruje na”, „cierpi na”, operacja, ciąża, szpital psychiatryczny przy konkretnej osobie
    ['Syn wnioskodawcy choruje na autyzm.', `Syn wnioskodawcy choruje na ${Z}.`],
    ['Syn wnioskodawcy choruje na łuszczycę.', `Syn wnioskodawcy choruje na ${Z}.`],
    ['Syn wnioskodawcy choruje na chorobę dwubiegunową.', `Syn wnioskodawcy choruje na ${Z}.`],
    [
      'Ubezpieczony choruje na przewlekłą obturacyjną chorobę płuc.',
      `Ubezpieczony choruje na ${Z}.`,
    ],
    ['Cierpię na bezsenność i nie mogę pracować.', `Cierpię na ${Z} i nie mogę pracować.`],
    ['Pracownik przeszedł operację kręgosłupa w marcu.', `Pracownik przeszedł ${Z} w marcu.`],
    ['Pracownik przebywał w szpitalu psychiatrycznym.', `Pracownik przebywał w ${Z}.`],
    ['Pani Nowak jest w 5. miesiącu ciąży.', `Pani [IMIĘ I NAZWISKO] jest ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    // podmiot ogólny, ulotka, lek bez dawki, przyjmowanie spraw w urzędzie
    'Pacjenci, którzy chorują na astmę, mogą otrzymać refundację.',
    'Osoba, która choruje na autyzm, ma prawo do wsparcia.',
    'Ulotka: Augmentin 875 mg, tabletki powlekane.',
    'Ulotka: przyjmuje się 500 mg dwa razy dziennie.',
    'Pacjent przyjmuje leki w obecności pielęgniarki.',
    'Kto przyjmuje Xyzanol 10 mg, powinien unikać alkoholu.',
    'Apteka: pacjent przyjmuje Augmentin 875 mg, cena 25 zł.',
    'Urząd przyjmuje wnioski do 30 czerwca.',
    // „g” i „ml” w nawozie, kleju i mleku
    'Zalecono nawóz 30 g na metr kwadratowy.',
    'Firma stosuje klej 50 ml na metr kwadratowy.',
    'Ogrodnik stosuje nawóz Azofoska 50 g na m2.',
    'Dziecko otrzymuje mleko modyfikowane 150 ml 5 x dziennie.',
    // przenośnia, firma, warunek, personel szpitala, sam pobyt w szpitalu
    'Polska gospodarka choruje na biurokrację.',
    'Pracownik cierpi na brak czasu.',
    'Firma przeszła operację restrukturyzacji.',
    'Jeżeli pracownica jest w ciąży, pracodawca nie może jej zwolnić.',
    'Pracownica, która jest w ciąży, ma prawo do urlopu.',
    'Pielęgniarka pracuje w szpitalu psychiatrycznym od lat.',
    // „Przebywał w szpitalu przez tydzień.” przechodził tu tylko dlatego, że czasownik z wielkiej litery
    // nie był ramką osoby („Wczoraj przebywał w szpitalu…” było zakryte); sam pobyt bez osoby zostaje
    'Pobyt w szpitalu trwa zwykle tydzień.',
    // etykieta ICD w zdaniu, kod błędu po „z powodu”, protokół serwisowy z „Rozpoznanie:”
    'Program lekowy B.29: leczenie chorych na stwardnienie rozsiane (ICD-10: G35) finansowany przez NFZ.',
    'ICD-10: J45 oznacza astmę oskrzelową.',
    'Pociąg opóźniony z powodu S12 awarii.',
    'Rozpoznanie:\nAwaria sterownika\nUszkodzenie łożyska',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  // protokół serwisowy z polem „Imię i nazwisko” i pozew z PESEL: „Rozpoznanie:” to nie karta pacjenta
  for (const t of [
    'Protokół serwisowy\nImię i nazwisko klienta: Jan Nowak\nRozpoznanie:\nUszkodzenie łożyska\nZużycie paska',
    'PESEL: 44051401359\nRozpoznanie:\nSprawa o zapłatę',
  ])
    expect(redactPII(t).redacted, t).not.toContain(Z);
});

test('dane o zdrowiu: plik z końcami wierszy Windows (CRLF) w sekcjach karty', () => {
  const t =
    'Pacjent: Jan Nowak\r\nRozpoznanie:\r\nK50.0 choroba Leśniowskiego-Crohna\r\nZalecenia przy wypisie:\r\nmesalazyna 1 g\r\ninsulina aspart\r\nperyndopryl 5 mg\r\nkontrola w poradni\r\nLeki:\r\nXyzanol 10 mg\r\n';
  expect(redactPII(t).redacted).toBe(
    `Pacjent: [IMIĘ I NAZWISKO]\r\nRozpoznanie:\r\n${Z}\r\nZalecenia przy wypisie:\r\n${Z}\r\n${Z}\r\n${Z}\r\nkontrola w poradni\r\nLeki:\r\n${Z}\r\n`,
  );
});

test('dane o zdrowiu: końcowa weryfikacja G9, populacja przed czasownikiem i zapisy bez osoby zostają jawne', () => {
  const same = [
    // podmiot liczony w populacji: statystyka albo reguła, a nie konkretna osoba
    'Wiele osób choruje na cukrzycę.',
    'Co trzeci Polak choruje na nadciśnienie.',
    'Około miliona Polaków choruje na łuszczycę.',
    'Każdy chory przyjmuje Xyzanol 500 mg.',
    'Większość pacjentów przyjmuje Xyzanol 5 mg rano.',
    'Każdy pacjent przyjmuje Paracetamol 500 mg według ulotki.',
    // czasownik przyjmowania bez leku, towar z wielkiej litery w kilogramach i gramach
    'Kierownik przyjmuje interesantów 2 x dziennie.',
    'Pacjent przyjmuje 2 x dziennie gości.',
    'Magazyn przyjmuje Cement 25 kg codziennie.',
    'Zalecono dostawę Kawa 500 g rano.',
    'Pracownik stosuje Loctite 5 ml na każdą śrubę.',
    'Spółka stosuje Ecoline 20 g na metr kwadratowy.',
    // „Rozpoznanie:” w piśmie urzędowym albo protokole kontroli
    'Rozpoznanie:\nWniosek zasadny\nOdmowa nieuzasadniona',
    'Imię i nazwisko: Jan Nowak\nRozpoznanie:\nSprawa wymaga uzupełnienia\nBrak dokumentów',
    'Rozpoznanie:\nUstalenia kontroli\nZalecenia pokontrolne',
    // przenośnia, podmiot ogólny, instytucja, klasyfikacja
    'Każdy, kto choruje na grypę, powinien zostać w domu.',
    'Firma cierpi na brak rąk do pracy.',
    'Miasto przeszło operację zmiany nazwy ulic.',
    'Teatr przeszedł operację plastyczną fasady budynku.',
    'Szpital psychiatryczny ogłasza przetarg na dostawę leków.',
    'ICD-10 to klasyfikacja chorób WHO.',
    'Pociąg opóźniony z powodu K12 przy Ruchu.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  // konkretna osoba z okolicznikiem czasu albo w porównaniu dalej jest zakryta
  const cases: [string, string][] = [
    ['Co roku pracownik przyjmuje Xyzanol 5 mg.', `Co roku pracownik przyjmuje ${Z}.`],
    [
      'Od kilku dni pracownik przyjmuje Xyzanol 5 mg rano.',
      `Od kilku dni pracownik przyjmuje ${Z}.`,
    ],
    ['Od kilku lat syn choruje na łuszczycę.', `Od kilku lat syn choruje na ${Z}.`],
    [
      'Wnioskodawca, jak wielu pacjentów, choruje na łuszczycę.',
      `Wnioskodawca, jak wielu pacjentów, choruje na ${Z}.`,
    ],
    ['Pacjentka przyjmuje mesalazynę 1 g dwa razy dziennie.', `Pacjentka przyjmuje ${Z}.`],
    ['Pacjent przyjmuje peryndopryl 5 mg rano.', `Pacjent przyjmuje ${Z}.`],
  ];
  for (const [t, want] of cases)
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('dane o zdrowiu: ramka osoby na początku zdania („Mam…”, „Jestem…”) jak w środku zdania', () => {
  const cases: [string, string][] = [
    ['Mam cukrzycę typu 2.', `Mam ${Z}.`],
    ['Mam orzeczenie o niepełnosprawności.', `Mam ${Z}.`],
    ['Posiadam orzeczenie o niepełnosprawności.', `Posiadam ${Z}.`],
    ['Jestem w ciąży, proszę o zmianę grafiku.', `Jestem ${Z}, proszę o zmianę grafiku.`],
    ['Od marca jestem w ciąży.', `Od marca jestem ${Z}.`],
    ['Jestem na zwolnieniu lekarskim do piątku.', `Jestem na ${Z} do piątku.`],
    ['Jestem po operacji.', `Jestem ${Z}.`],
    ['Jestem uzależniony od alkoholu.', `Jestem ${Z}.`],
    ['Kontynuuję leczenie psychiatryczne.', `Kontynuuję ${Z}.`],
    // ten sam zapis z małej litery („Wczoraj przebywał w szpitalu…”) był zakryty już wcześniej
    ['Przebywał w szpitalu przez tydzień.', `Przebywał ${Z} przez tydzień.`],
  ];
  for (const [t, want] of cases)
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
  const same = [
    'Mam pytanie o zasiłek chorobowy dla matki.',
    'Ma Pan prawo do zasiłku opiekuńczego.',
    'Jestem na urlopie wypoczynkowym.',
    'Mam wniosek o wydanie zaświadczenia.',
    'Jestem w trakcie remontu mieszkania.',
    'Był w szpitalu na praktykach studenckich.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
});

test('dane o zdrowiu: celiakia, anafilaksja, samookaleczenie, używki, picie, uraz imiesłowem, remisja', () => {
  const cases: [string, string][] = [
    ['Kacper choruje na celiakię.', `Kacper choruje na ${Z}.`],
    ['U pacjentki wystąpił wstrząs anafilaktyczny.', `U pacjentki wystąpił ${Z}.`],
    // alergen z przymiotnikiem w liczbie mnogiej zakryty w całości; imię z inicjałem to osoba
    [
      'Zuzanna M. z klasy 5a (alergia na orzechy arachidowe, ryzyko wstrząsu anafilaktycznego).',
      `Zuzanna M. z klasy 5a (${Z}, ryzyko ${Z}).`,
    ],
    ['Nati przyznała, że samookalecza się od jesieni.', `Nati przyznała, że ${Z} od jesieni.`],
    ['Pacjent ma myśli samobójcze.', `Pacjent ma ${Z}.`],
    ['Pan Nowak podjął próbę samobójczą w marcu.', `Pan Nowak podjął ${Z} w marcu.`],
    ['Bartek przyznał, że pali marihuanę od zimy.', `Bartek przyznał, że ${Z} od zimy.`],
    ['Syn bierze narkotyki.', `Syn ${Z}.`],
    [
      'Pracownik socjalny poinformowała, że uczestniczka nadal pije.',
      `Pracownik socjalny poinformowała, że uczestniczka nadal ${Z}.`,
    ],
    ['Ojczym pije w weekendy i wtedy wyzywa matkę.', `Ojczym ${Z} i wtedy wyzywa matkę.`],
    [
      'Pracuję zdalnie, bo jestem po operacji kolana (zerwane więzadło krzyżowe).',
      `Pracuję zdalnie, bo jestem ${Z} (${Z}).`,
    ],
    ['Ma złamaną rękę w nadgarstku.', `Ma ${Z} w nadgarstku.`],
    ['Mam rozrusznik serca.', `Mam ${Z}.`],
    ['Pacjentka jest w remisji od dwóch lat.', `Pacjentka jest ${Z} od dwóch lat.`],
    ['I have been in full remission for four years.', `I have been ${Z} for four years.`],
    [
      'Z opinii wynika, że jego rozwój psychoruchowy przebiega nieharmonijnie.',
      `Z opinii wynika, że jego ${Z}.`,
    ],
  ];
  for (const [t, want] of cases)
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
  const same = [
    'Celiakia to choroba autoimmunologiczna, dotyka 1% populacji.',
    'Wstrząs anafilaktyczny wymaga natychmiastowego podania adrenaliny.',
    'Alergia na orzechy arachidowe występuje u 2% dzieci.',
    'Wykonawca zapewni dietę bezglutenową dla zgłoszonych uczniów.',
    'Program profilaktyki samookaleczeń dla szkół powiatu.',
    'Próby samobójcze wśród młodzieży wzrosły o 10%.',
    'Policja zabezpieczyła narkotyki i amfetaminę.',
    'Kto zażywa narkotyki, podlega karze.',
    'Uczniowie palą marihuanę coraz częściej.',
    'Pracownik używa substancji chemicznych zgodnie z kartą charakterystyki.',
    'Zakaz używania substancji psychoaktywnych na terenie szkoły.',
    'Dziecko pije mało wody.',
    'Dziecko nadal pije z butelki.',
    'Kierownik pije wodę w weekendy.',
    'Spółka jest w remisji od maja.',
    'Remission of the late payment fee was granted.',
    'The fee is in remission until May.',
    'Złamana noga stołu do wymiany.',
    'Pęknięta kostka brukowa przy wejściu.',
    'Zerwane ramię dźwigu leżało na placu.',
    'Mam pytanie o rozrusznik w samochodzie.',
    'Rozwój sieci kanalizacyjnej przebiega nieharmonijnie.',
    'Rozwój psychoruchowy dzieci przebiega nieharmonijnie u wcześniaków.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  // „nadal pije kawę”: czynność bez alkoholu zostaje (osoba z nazwy zakryta osobno)
  expect(redactPII('Pan Nowak nadal pije kawę bez cukru.').redacted).toBe(
    'Pan [IMIĘ I NAZWISKO] nadal pije kawę bez cukru.',
  );
});

test('dane o zdrowiu: strażnik zdania (przepis bez osoby, rok przy kodzie, cel po przecinku, zalecenia w druku)', () => {
  // przepis bez osoby nie bierze kotwicy z następnego zdania; zdanie o dziecku dalej zakryte
  expect(
    redactPII(
      'Zgodnie z art. 90d ust. 1 ustawy uwzględnia się występowanie bezrobocia, wielodzietności, alkoholizmu lub narkomanii. Ze względu na niepełnosprawność dziecka stypendium ustalono w kwocie wyższej.',
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(
    `Zgodnie z art. 90d ust. 1 ustawy uwzględnia się występowanie bezrobocia, wielodzietności, alkoholizmu lub narkomanii. Ze względu na ${Z} dziecka stypendium ustalono w kwocie wyższej.`,
  );
  // to samo przy długim zdaniu, w którym słowo przepisu stoi dalej niż okno zdania od frazy
  const art90d =
    'Zgodnie z art. 90d ust. 1 ustawy o systemie oświaty przy ustalaniu wysokości stypendium uwzględnia się występowanie w rodzinie bezrobocia, niepełnosprawności, ciężkiej lub długotrwałej choroby, wielodzietności, braku umiejętności wypełniania funkcji opiekuńczo-wychowawczych, alkoholizmu lub narkomanii.';
  expect(
    redactPII(
      `${art90d} Ze względu na niepełnosprawność dziecka i wielodzietność stypendium ustalono w kwocie wyższej.`,
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(
    `${art90d} Ze względu na ${Z} dziecka i wielodzietność stypendium ustalono w kwocie wyższej.`,
  );
  // imię osoby w zdaniu z przepisem: kotwica z poprzedniego zdania dalej działa, a podstawa
  // „przewidzianego w art. 186 § 3 Kodeksu pracy” nie robi z prośby przepisu
  expect(
    redactPII(
      'Córka legitymuje się orzeczeniem o niepełnosprawności wydanym 15 lipca 2025 r. Lena ma mózgowe porażenie dziecięce i od września jest rehabilitowana pięć razy w tygodniu, dlatego wnoszę o urlop w ramach dodatkowego wymiaru przewidzianego w art. 186 § 3 Kodeksu pracy.',
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(
    `Córka legitymuje się ${Z} wydanym 15 lipca 2025 r. Lena ma ${Z} i od września jest ${Z}, dlatego wnoszę o urlop w ramach dodatkowego wymiaru przewidzianego w art. 186 § 3 Kodeksu pracy.`,
  );
  // cel pobytu („w ramach”) po przecinku ze spójnikiem należy do innego zdania składowego
  expect(
    redactPII(
      'Lena jest rehabilitowana pięć razy w tygodniu, dlatego wnoszę o urlop w ramach dodatkowego wymiaru.',
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(`Lena jest ${Z}, dlatego wnoszę o urlop w ramach dodatkowego wymiaru.`);
  // zalecenia w druku z wypełnionym polem osoby; pusty druk i poradnik zostają
  const form = (who: string): string =>
    `OPINIA\n${who}\n\nZalecenia dla rodzica\nCodzienne głośne czytanie przez 15 minut, kontynuacja leczenia psychiatrycznego, ograniczenie czasu przed ekranem.`;
  expect(
    redactPII(form('Imię i nazwisko ucznia: Szymon Kaczor'), { types: ['ZDROWIE'] }).redacted,
  ).toBe(form('Imię i nazwisko ucznia: Szymon Kaczor').replace('leczenia psychiatrycznego', Z));
  for (const t of [form('Imię i nazwisko ucznia: ____________'), form('Poradnik dla rodziców')]) {
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  }
  const same = [
    'W 2021 r. kod G20 rozpoznano u 12 tys. pacjentów.',
    'Z powodu niepełnosprawności dziecka przysługuje dodatkowy urlop.',
    'Pracownik, który wymaga rehabilitacji, może skorzystać z urlopu przewidzianego w art. 186 § 3 Kodeksu pracy.',
    'Pan Nowak przebywał w szpitalu w ramach praktyk.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
});

test('dane o zdrowiu: używki i picie tylko u konkretnej osoby, cała nazwa urazu, dalsza wzmianka w przepisie', () => {
  const cases: [string, string][] = [
    // ta sama, już zakryta choroba osoby w zdaniu z przepisem dalej mówi o niej
    [
      'Anna Nowak ma depresję. Zgodnie z art. 5 ustawy należy uwzględnić tę depresję przy ocenie.',
      `Anna Nowak ma ${Z}. Zgodnie z art. 5 ustawy należy uwzględnić tę ${Z} przy ocenie.`,
    ],
    [
      'Jan Kowalski ma depresję. Należy uwzględnić depresję przy ocenie.',
      `Jan Kowalski ma ${Z}. Należy uwzględnić ${Z} przy ocenie.`,
    ],
    [
      'Uczeń Jan Kowalski ma ADHD. Zgodnie z art. 127 ustawy należy dostosować wymagania do ADHD.',
      `Uczeń Jan Kowalski ma ${Z}. Zgodnie z art. 127 ustawy należy dostosować wymagania do ${Z}.`,
    ],
    [
      'Jan Kowalski ma padaczkę. Zgodnie z art. 5 ustawy pracodawca powinien uwzględnić padaczkę przy grafiku.',
      `Jan Kowalski ma ${Z}. Zgodnie z art. 5 ustawy pracodawca powinien uwzględnić ${Z} przy grafiku.`,
    ],
    // cała nazwa urazu: przymiotniki, człon po „i”, część ciała w dopełniaczu
    ['Pani Ewa Nowak ma złamaną kość udową.', `Pani Ewa Nowak ma ${Z}.`],
    ['Pan Jan Lis ma złamaną kość piszczelową i strzałkową.', `Pan Jan Lis ma ${Z}.`],
    [
      'Pan Jan Kowalski ma zerwane więzadło krzyżowe przednie, czeka na operację.',
      `Pan Jan Kowalski ma ${Z}, czeka na operację.`,
    ],
    [
      'Syn wnioskodawczyni ma zerwane więzadło poboczne przyśrodkowe kolana.',
      `Syn wnioskodawczyni ma ${Z}.`,
    ],
    // pełna odmiana samookaleczeń
    ['Uczeń zgłosił się z samookaleczeniami.', `Uczeń zgłosił się z ${Z}.`],
    ['Pani Nowak mówiła o samookaleczeniach córki.', `Pani Nowak mówiła o ${Z} córki.`],
    // picie z wielkiej litery i w komórce tabeli
    ['Nadal pije.', `Nadal ${Z}.`],
    ['Wciąż pije, mimo zakazu.', `Wciąż ${Z}, mimo zakazu.`],
    ['| Ojciec | nadal pije |', `| Ojciec | nadal ${Z} |`],
    // częstotliwość picia należy do tej samej frazy (od 2026-11-30, seria 4: „pije codziennie od ok. 3 lat”)
    ['Ojciec pije alkohol codziennie.', `Ojciec ${Z}.`],
    ['Chłopiec wącha klej za garażami.', `Chłopiec ${Z} za garażami.`],
    ['Syn nie przerwał używania substancji psychoaktywnych.', `Syn nie przerwał ${Z}.`],
    ['Jestem w remisji od roku.', `Jestem ${Z} od roku.`],
    // przepis bez wcześniejszej wzmianki tej samej choroby nie bierze maski z sąsiedniego zdania
    [
      'Zgodnie z art. 90d ustawy uwzględnia się występowanie w rodzinie alkoholizmu. Dziecko wnioskodawczyni jest w remisji.',
      `Zgodnie z art. 90d ustawy uwzględnia się występowanie w rodzinie alkoholizmu. Dziecko wnioskodawczyni jest ${Z}.`,
    ],
  ];
  for (const [t, want] of cases)
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
  const same = [
    // klej jako materiał, pies i instytucja, cel czynności
    'Magazynier bierze klej z regału nr 4 i wydaje go brygadzie.',
    'Instrukcja BHP: pracownik używa klej wyłącznie w rękawicach ochronnych.',
    'Uczeń bierze klej i nożyczki z szafki.',
    'Pies służbowy wącha narkotyki w bagażu podróżnych na lotnisku.',
    'Policja bierze narkotyki do analizy laboratoryjnej.',
    'Funkcjonariusz brał narkotyki z magazynu depozytów.',
    'Laborant używa substancje psychoaktywne do kalibracji aparatu.',
    // zakaz, przeczenie, pytanie, dane zbiorcze, podmiot zbiorowy i zwierzę
    'Pracownik ma zakaz używania substancji na terenie zakładu pracy.',
    'Pracownik ma zakaz używania narkotyków na terenie zakładu.',
    'Kierowca autobusu nie pije alkohol w pracy, bo grozi mu zwolnienie dyscyplinarne.',
    'Pracownik nie pije za dużo.',
    'Ankieta: Czy Twoje dziecko pali papierosy lub bierze dopalacze? Proszę zaznaczyć TAK/NIE.',
    'Sprawca w czasie zdarzenia brał narkotyki? Policja to wyjaśnia.',
    'Z badań CBOS wynika, że młodzież pije alkohol w weekendy częściej niż w tygodniu.',
    'Statystyczny Polak pije alkohol od 15. roku życia, wynika z danych PARPA.',
    'Celem programu jest ograniczenie sytuacji, w których dorosły mieszkaniec pije alkohol w obecności dzieci.',
    'Ze sprawozdania: mieszkaniec gminy pali marihuanę rzadziej niż mieszkaniec miasta.',
    'W tej gminie młodzież pije w weekendy.',
    'Kot pije za dużo.',
    'Rozwój mowy przebiega nieharmonijnie u co trzeciego dziecka w wieku przedszkolnym, wynika z raportu.',
    'Inwestycja jest w remisji od czasu kryzysu, jak napisał autor raportu.',
    // autor dzieła z inicjałem przed tematem
    'Wykład prof. Adama K. o cukrzycy odbędzie się w auli.',
    'Książka Marii S. o leczeniu depresji zdobyła nagrodę.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
});

// ── Seria 4: struktura dokumentu (nagłówki sekcji ze znacznikiem listy, pola opisu stanu, tabele) ──
test('Seria 4: nagłówek sekcji ze znacznikiem listy, pola opisu stanu i tabele w piśmie o osobie są zakrywane', () => {
  const cases: [string, string][] = [
    [
      'Imię i nazwisko pacjenta: Jan Nowak\n1. Przyjmowane leki: sertralina.',
      `Imię i nazwisko pacjenta: [IMIĘ I NAZWISKO]\n1. Przyjmowane leki: ${Z}`,
    ],
    [
      'PESEL: 44051401458\n– leki wg karty: donepezil 10 mg, kwetiapina 25 mg na noc\n– rozpozn.: otępienie w ch. Alzheimera (F00.1), st. po złamaniu szyjki k. udowej',
      `PESEL: [PESEL]\n– leki wg karty: ${Z}\n– rozpozn.: ${Z}`,
    ],
    [
      'Imię i nazwisko pacjenta: Jan Nowak\n\n1. Rozpoznanie choroby zasadniczej: stwardnienie rozsiane, postać wtórnie postępująca (G35), EDSS 6,5.\n4. Dysfunkcja: niedowład spastyczny kończyn dolnych.\n6. Ostatni rzut choroby: luty 2025 r., leczony metyloprednizolonem w Oddziale Neurologii Szpitala Nr 4 w Lublinie.',
      `Imię i nazwisko pacjenta: [IMIĘ I NAZWISKO]\n\n1. Rozpoznanie choroby zasadniczej: ${Z}\n4. Dysfunkcja: ${Z}\n6. Ostatni rzut choroby: ${Z} w Oddziale Neurologii Szpitala Nr 4 w Lublinie.`,
    ],
    [
      'Imię i nazwisko: Jan Kowalski\nPESEL: 44051401458\nRodzaj niepełnosprawności (wg orzeczenia): niepełnosprawność intelektualna w stopniu umiarkowanym',
      `Imię i nazwisko: [IMIĘ I NAZWISKO]\nPESEL: [PESEL]\nRodzaj niepełnosprawności (wg orzeczenia): ${Z}`,
    ],
    [
      'Zaświadczam, że badałem Panią Annę Nowak, PESEL 44051401458. W badaniu: urojenia prześladowcze, omamy słuchowe. Pacjentka nie wyraża zgody.',
      `Zaświadczam, że badałem Panią [IMIĘ I NAZWISKO], PESEL [PESEL]. W badaniu: ${Z}. Pacjentka nie wyraża zgody.`,
    ],
    [
      'Pracownica: Anna Nowak, PESEL 44051401458\nOrzeczenie wydała lek. Ewa Bąk, NZOZ Opolmed Medycyna Pracy. Przeciwwskazania: praca w terenie, dźwiganie powyżej 5 kg. Termin: 30.11.2026 r.',
      `Pracownica: [IMIĘ I NAZWISKO], PESEL [PESEL]\nOrzeczenie wydała lek. [IMIĘ I NAZWISKO], NZOZ Opolmed Medycyna Pracy. Przeciwwskazania: ${Z}. Termin: 30.11.2026 r.`,
    ],
    [
      'Uwagi lekarza:\n1. Kierowanie pojazdem tylko w okularach korekcyjnych.\n2. Nadciśnienie tętnicze wyrównane farmakologicznie.\n\nPan: Jan Nowak\nnr PESEL: 44051401458',
      `Uwagi lekarza:\n1. ${Z}\n2. ${Z}\n\nPan: [IMIĘ I NAZWISKO]\nnr PESEL: [PESEL]`,
    ],
    // tabela pionowa „pole | wartość” i kolumny z nagłówkiem medycznym w wierszach z osobą
    [
      '| Pole | Dane |\n|---|---|\n| Nazwisko i imię | Gołąb Zenon |\n| PESEL | 44051401458 |\n| Stopień niepełnosprawności | znaczny, na stałe |\n| Symbol przyczyny | 10-N |\n| Data urodzenia | 5.10.2014 |',
      `| Pole | Dane |\n|---|---|\n| Nazwisko i imię | Gołąb Zenon |\n| PESEL | [PESEL] |\n| Stopień niepełnosprawności | ${Z} |\n| Symbol przyczyny | ${Z} |\n| Data urodzenia | [DATA-URODZENIA] |`,
    ],
    [
      '| Lp. | Uczestnik | PESEL | Rozpoznanie (zaświadczenie lekarskie) | Leki stałe |\n|---|---|---|---|---|\n| 1 | Jan Nowak | 44051401458 | upośledzenie umysłowe w stopniu umiarkowanym, padaczka | sertralina 100 mg |\n| 2 | Anna Kowal | 85010112345 | schizofrenia | brak stałych |',
      `| Lp. | Uczestnik | PESEL | Rozpoznanie (zaświadczenie lekarskie) | Leki stałe |\n|---|---|---|---|---|\n| 1 | [IMIĘ I NAZWISKO] | [PESEL] | ${Z} | ${Z} |\n| 2 | [IMIĘ I NAZWISKO] | [PESEL] | ${Z} | brak stałych |`,
    ],
    [
      '| Imię i nazwisko | Data ur. |\n|---|---|\n| Jan Nowak | 30.01.1981 |',
      '| Imię i nazwisko | Data ur. |\n|---|---|\n| [IMIĘ I NAZWISKO] | [DATA-URODZENIA] |',
    ],
    // lista pod nagłówkiem bez dwukropka i wiersz z etykietą osoby: maska kończy się przed nazwą placówki
    [
      'PESEL 44051401458\n1. Sytuacja zdrow. B.K.\n– orzecz. o znacznym st. niepełnospr. z MZON Białystok z 2023, symb. 02-P\n– leżąca od ok. roku\n– pieluchomajtki z NFZ (zlecenie POZ „Rodzinna”)\n– ubezwłasnowolniona całkowicie postan. SO w Białymstoku',
      `PESEL [PESEL]\n1. Sytuacja zdrow. B.K.\n– ${Z} z MZON Białystok z 2023, symb. ${Z}\n– ${Z}\n– ${Z} z NFZ (zlecenie POZ „Rodzinna”)\n– [DANE SZCZEGÓLNE] postan. SO w Białymstoku`,
    ],
    [
      'Notatka, PESEL 44051401458\n- p. Wróblowa: otępienie typu Alzheimera (rozpozn. 2023, por. neurol. SPSK4), leżąca od ok. 3 mies., nietrzymanie moczu, odleżyna okolicy krzyżowej ok. 4 cm – opatrunki robi pielęgniarka.',
      `Notatka, PESEL [PESEL]\n- p. [IMIĘ I NAZWISKO]: ${Z} (rozpozn. 2023, por. neurol. SPSK4), ${Z}, ${Z}, ${Z} – opatrunki robi pielęgniarka.`,
    ],
    // orzeczenie o osobie: stopień i początek niepełnosprawności jako punkt listy, także przeniesienie wyrazu
    [
      'Pani: Anna Sowa\nPESEL: 44051401458\norzeka, że:\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności,\n3. niepełnosprawność istnieje od 61 roku życia,\n4. Znaczny stopień niepełno-\nsprawności.',
      `Pani: [IMIĘ I NAZWISKO]\nPESEL: [PESEL]\norzeka, że:\n1. jest zaliczona do ${Z},\n3. ${Z},\n4. ${Z}.`,
    ],
    // domknięcie maski: typ, sposób leczenia, przymiotnik, kod ICD za dopowiedzeniem, skala Barthel
    [
      'Pani Szpak choruje na cukrzycę typu 2 leczoną insuliną i depresję reaktywną.',
      `Pani [IMIĘ I NAZWISKO] choruje na ${Z} i ${Z}.`,
    ],
    [
      'Pani Nowak ma depresję nawracającą, epizod obecny umiarkowany F33.1.',
      `Pani [IMIĘ I NAZWISKO] ma ${Z}.`,
    ],
    [
      'Pani Nowak ma otępienie. Wymaga karmienia (skala Barthel 10 pkt).',
      `Pani [IMIĘ I NAZWISKO] ma ${Z}. Wymaga karmienia (${Z}).`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    // te same nagłówki w ofercie, ulotce, wzorze, statystyce, raporcie i protokole bez osoby
    '3. Zalecenia pokontrolne: uzupełnić rejestr szkoleń BHP.',
    '2. Rozpoznanie potrzeb: diagnoza rynku pracy w powiecie',
    '4. Dysfunkcja: awaria systemu kolejkowego w dniu 12.05.',
    '7. Zalecane zabiegi: masaż klasyczny, krioterapia – 60 zł za zabieg (oferta ośrodka)',
    '– leki wg cennika apteki: Apap 12,99 zł',
    'Przeciwwskazania: nadwrażliwość na substancję czynną.',
    'W badaniu ankietowym 62% mieszkańców wskazało potrzebę.',
    'Sytuacja zdrowotna w gminie: wzrost zachorowań na grypę o 12%.',
    '| Rozpoznanie | Liczba przypadków |\n|---|---|\n| depresja | 120 |',
    '| Lek | Cena |\n| sertralina 100 mg | 12,40 zł |',
    '| Program | Rozpoznanie (ICD-10) |\n|---|---|\n| B.12 | F20 |',
    '| Data urodzenia | wymagana w formularzu |',
    'Karta parkingowa przysługuje osobom o znacznym stopniu niepełnosprawności.',
    'Do ZOL przyjmowane są osoby, które w skali Barthel uzyskały 0–40 pkt.',
    'Decyzję podjęto na poziomie gminy.',
    'Program edukacyjny „Cukrzyca leczona insuliną” startuje w marcu.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
  // odpowiedź przecząca, pusty druk i wiersz organizacyjny w piśmie o osobie zostają
  const form =
    'Imię i nazwisko: Jan Kowalski\nPESEL: 44051401458\nPrzeciwwskazania: brak\nStan zdrowia: dobry.\nRodzaj niepełnosprawności: □ ruchowa □ intelektualna\n4. Dysfunkcja: awaria systemu kolejkowego w dniu 12.05.\n- p. Nowak: zdrowa, uczennica szkoły nr 23.\n- Kierownik: proszę o raport z wizyt do piątku.';
  expect(redactPII(form).redacted).toBe(
    'Imię i nazwisko: [IMIĘ I NAZWISKO]\nPESEL: [PESEL]\nPrzeciwwskazania: brak\nStan zdrowia: dobry.\nRodzaj niepełnosprawności: □ ruchowa □ intelektualna\n4. Dysfunkcja: awaria systemu kolejkowego w dniu 12.05.\n- p. [IMIĘ I NAZWISKO]: zdrowa, uczennica szkoły nr 23.\n- Kierownik: proszę o raport z wizyt do piątku.',
  );
  // idempotencja: ponowna redakcja wyniku nic nie zmienia
  for (const [t] of cases) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
  }
});

// ── Seria 4, poprawki po przeglądzie: kotwice pól, list i tabel bez nadmaskowania i z idempotencją ──
test('Seria 4: choroba od nazwiska i lek z nazwą handlową w polu stanu są zakryte, placówka zostaje', () => {
  const P = 'Imię i nazwisko: Jan Kowalski\nPESEL: 85010112345\n';
  const PM = 'Imię i nazwisko: [IMIĘ I NAZWISKO]\nPESEL: [PESEL]\n';
  const cases: [string, string][] = [
    [`${P}Stan zdrowia: choruje na Alzheimera, wymaga opieki`, `${PM}Stan zdrowia: ${Z}`],
    [
      `${P}Przeciwwskazania zdrowotne: uczulenie na Ibuprofen i Pyralginę`,
      `${PM}Przeciwwskazania zdrowotne: ${Z}`,
    ],
    [`${P}Uwagi lekarza: uczulenie na Penicylinę i NLPZ, astma`, `${PM}Uwagi lekarza: ${Z}`],
    // placówka po przyimku dalej jawna
    [
      `${P}Stan zdrowia: depresja, leczona w Poradni Zdrowia Psychicznego`,
      `${PM}Stan zdrowia: ${Z} w Poradni Zdrowia Psychicznego`,
    ],
    [`${P}Stan zdrowia: pieluchomajtki z NFZ`, `${PM}Stan zdrowia: ${Z} z NFZ`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('Seria 4: lista załączników, warunków i stawek w piśmie do osoby zostaje jawna', () => {
  const same = [
    'Pani Anna Nowak\nPESEL: 90020212345\n\nUprzejmie informuję, że do wniosku o kartę parkingową należy dołączyć:\n1. orzeczenie o znacznym stopniu niepełnosprawności lub orzeczenie o umiarkowanym stopniu niepełnosprawności ze wskazaniem w pkt 9;\n2. aktualne zdjęcie 35x45 mm;',
    'Pani Anna Nowak\nPESEL: 90020212345\n\nPouczenie:\n- umiarkowany stopień niepełnosprawności uprawnia do ulgi komunikacyjnej 37%;',
    'Pani Anna Nowak\nPESEL: 90020212345\n\nW załączeniu:\n1. umiarkowany stopień niepełnosprawności – kserokopia orzeczenia',
    'Pani Anna Kowalska\nPESEL: 85010112345\n\nUprzejmie informuję, że świadczenie przysługuje osobom posiadającym:\n- orzeczenie o znacznym stopniu niepełnosprawności,\n- orzeczenie o umiarkowanym stopniu niepełnosprawności.',
    'Imię i nazwisko: Anna Kowalska\n\nDofinansowanie wynosi:\n1. znaczny stopień niepełnosprawności – 300 zł\n2. umiarkowany stopień niepełnosprawności – 200 zł\n3. lekki stopień niepełnosprawności – 100 zł',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  // orzeczenie: punkt pod „orzeka, że:” za blokiem danych osoby dalej zakryty
  const ruling =
    'orzeka, że:\n\nPani Halina Sowa\nPESEL: 58031461208\ndata urodzenia: 14.03.1958\ndowód osobisty: GMW001102\nadres zamieszkania: ul. Kordiana 37/4, 30-653 Kraków\n\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności,\n3. niepełnosprawność istnieje od 61 roku życia,';
  const out = redactPII(ruling).redacted;
  expect(out).toContain(`1. jest zaliczona do ${Z},`);
  expect(out).toContain(`3. ${Z},`);
});

test('Seria 4: kolumna Diagnoza/Rozpoznanie bez danej o zdrowiu i komórki organizacyjne zostają', () => {
  const same = [
    '| Lp. | Uczestnik | Diagnoza | Termin |\n|---|---|---|---|\n| 1 | Jan Kowalski | diagnoza potrzeb szkoleniowych wykonana | 12.03.2026 |\n| 2 | Anna Nowak | do wykonania w kwietniu | 15.04.2026 |',
    '| Imię i nazwisko | Rozpoznanie |\n|---|---|\n| Jan Kowalski | wniosek uwzględniony |\n| Anna Nowak | wniosek odrzucony z przyczyn formalnych |',
    'Imię i nazwisko: Jan Kowalski\n| Pracownik | Stan zdrowia | Poruszanie się |\n|---|---|---|\n| Jan Kowalski | tak | samochodem służbowym |',
    '| PESEL | Rozpoznanie |\n|---|---|\n| 85010112345 | do ustalenia |',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  // lek spoza słownika w wierszu z rozpoznaniem dalej zakryty
  expect(
    redactPII(
      '| Uczestnik | Rozpoznanie | Leki stałe |\n|---|---|---|\n| Leszek Kowal | zespół zależności alkoholowej | witamina B1, akamprozat |',
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(`| Uczestnik | Rozpoznanie | Leki stałe |\n|---|---|---|\n| Leszek Kowal | ${Z} | ${Z} |`);
});

test('Seria 4: wiersz notatki o dokumentach i kontakcie zostaje, stan opieki przy imieniu i nazwisku jest zakryty od razu', () => {
  const same = [
    'Notatka z wizyt\nPESEL: 54121212345\n- p. Zając: pielęgniarka środowiskowa – umowa przedłużona, lekarz rodzinny – zmiana deklaracji POZ do 31.03',
    'PESEL: 85010112345\n- Pani Nowak: dostarczyła zaświadczenie lekarskie, skierowanie do poradni, wniosek o zasiłek',
    'Imię i nazwisko: Jan Kowalski\nNotatka z rozmowy:\n- A.B.: prosi o kontakt z lekarzem rodzinnym, przyniesie wypis ze szpitala, termin w poradni 12.03',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
  const cases: [string, string][] = [
    [
      'PESEL: 85010112345\nNotatka służbowa:\n- Anna Wróbel: leżąca od ok. 3 mies., pampersy z NFZ, nietrzymanie moczu',
      `PESEL: [PESEL]\nNotatka służbowa:\n- [IMIĘ I NAZWISKO]: ${Z}, ${Z} z NFZ, ${Z}`,
    ],
    [
      'Imię i nazwisko: Anna Wróbel\n- Anna Wróbel: hospitalizowana, cewnik, odleżyna kości krzyżowej',
      `Imię i nazwisko: [IMIĘ I NAZWISKO]\n- [IMIĘ I NAZWISKO]: ${Z}, ${Z}, ${Z}`,
    ],
    // człon z samym słownictwem medycznym obok leku dalej zakryty
    [
      'PESEL: 85010112345\nWnioskodawczyni: przyjmuje sertralinę, dwukrotnie hospitalizowana na oddziale dziennym',
      `PESEL: [PESEL]\nWnioskodawczyni: ${Z}, ${Z}`,
    ],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, t).toBe(once);
  }
});

test('Seria 4: pusty druk, instrukcje, odesłania i logistyka w polach karty zostają jawne', () => {
  const same = [
    'Pacjent: ..............................\nUwagi lekarza: wypełnia lekarz kierujący\nPoruszanie się: zaznaczyć właściwe\nLeki stałe: wpisać nazwę i dawkowanie',
    'Pacjent: Jan Kowalski\nTermin wizyty: 12.03.2026, godz. 10:30. Uwagi lekarza: proszę zabrać dowód osobisty i skierowanie.',
    'Pacjent: Jan Kowalski\nPoruszanie się: winda przy wejściu B, parter',
    'Wnioskodawca: Marcin Zalewski\nPESEL: 87050512345\nStan zdrowia: zgodnie z orzeczeniem z dnia 12.02.2026 r. (w aktach sprawy)',
    'Pacjent: Jan Kowalski\nLeki stałe: zgodnie z kartą (w załączeniu)',
    'Pacjent: Jan Kowalski\nLeki stałe: lista dostępna w Aptece „Pod Lipami”',
    'Imię i nazwisko: Jan Kowalski\nPESEL: 87050512345\nStan zdrowia: bez przeciwwskazań do pracy na stanowisku kierowcy',
    'Imię i nazwisko: Jan Kowalski\nPESEL: 87050512345\nStan zdrowia: oświadczenie złożone na druku nr 3',
    'Imię i nazwisko: Grzegorz Wieczorek\nPESEL: 80040412345\nOstatni rzut: rzut oszczepem, Mistrzostwa Województwa 2025, wynik 64,30 m.',
    'Imię i nazwisko: Piotr Zieliński\nPESEL: 78030312345\nPoruszanie się: dojazd własnym samochodem',
    'PESEL: 85010112345\nW badaniu: ankieta satysfakcji klientów urzędu, 2024 r.',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
});

test('Seria 4: tabela pionowa i kolumny z osobą są zakrywane już w pierwszej redakcji (idempotencja)', () => {
  const cases: [string, string][] = [
    [
      '| Pole | Wartość |\n|---|---|\n| Imię i nazwisko | Marek Wiśniewski |\n| Stopień niepełnosprawności | znaczny |\n| Symbol przyczyny | 05-R, 10-N |',
      `| Pole | Wartość |\n|---|---|\n| Imię i nazwisko | [IMIĘ I NAZWISKO] |\n| Stopień niepełnosprawności | ${Z} |\n| Symbol przyczyny | ${Z} |`,
    ],
    [
      '| Imię i nazwisko | Jan Kowalski |\n|---|---|\n| Stopień niepełnosprawności | znaczny |\n| Poruszanie się | na wózku |',
      `| Imię i nazwisko | [IMIĘ I NAZWISKO] |\n|---|---|\n| Stopień niepełnosprawności | ${Z} |\n| Poruszanie się | ${Z} |`,
    ],
    [
      '| Imię i nazwisko | Jan Kowalski |\n|---|---|\n| Rozpoznanie | astma oskrzelowa |\n| Uwagi lekarza | wymaga opieki |',
      `| Imię i nazwisko | [IMIĘ I NAZWISKO] |\n|---|---|\n| Rozpoznanie | ${Z} |\n| Uwagi lekarza | ${Z} |`,
    ],
    [
      '| Osoba | Leki stałe |\n|---|---|\n| Jan Kowalski | metformina 500 mg (od lekarza POZ) |',
      `| Osoba | Leki stałe |\n|---|---|\n| [IMIĘ I NAZWISKO] | ${Z} |`,
    ],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, t).toBe(once);
  }
  // specyfikacja pól formularza (wartość bez osoby) zostaje
  const spec =
    '| Pole | Opis |\n|---|---|\n| Imię i nazwisko | wymagane |\n| Stopień niepełnosprawności | lista wyboru |';
  expect(redactPII(spec, { types: ['ZDROWIE'] }).redacted).toBe(spec);
});

test('Seria 4: kryterium skali Barthel, numer sali i koniec zdania po skrócie nie trafiają do maski zdrowia', () => {
  const cases: [string, string][] = [
    [
      'Pacjent: Jan Kowalski\nRozpoznanie: udar niedokrwienny mózgu. Do ZOL przyjmowane są osoby z wynikiem w skali Barthel poniżej 40 pkt.',
      `Pacjent: [IMIĘ I NAZWISKO]\nRozpoznanie: ${Z}. Do ZOL przyjmowane są osoby z wynikiem w skali Barthel poniżej 40 pkt.`,
    ],
    [
      'Jan Kowalski ma cukrzycę, a kryterium to skala Barthel nie więcej niż 40 pkt.',
      `[IMIĘ I NAZWISKO] ma ${Z}, a kryterium to skala Barthel nie więcej niż 40 pkt.`,
    ],
    [
      'Pacjentka Anna Nowak choruje na depresję, pokój numer A01.2.',
      `Pacjentka [IMIĘ I NAZWISKO] choruje na ${Z}, pokój numer A01.2.`,
    ],
    [
      'Pacjent: Jan Kowalski\nRozpoznanie: zapalenie oskrzeli, gorączka 39 st. Wypisany do domu 12.03.2024. Kontrola w POZ.',
      `Pacjent: [IMIĘ I NAZWISKO]\nRozpoznanie: ${Z}. Wypisany do domu 12.03.2024. Kontrola w POZ.`,
    ],
    ['Jan Kowalski ma astmę w trakcie leczenia sanatoryjnego.', `[IMIĘ I NAZWISKO] ma ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test(
  'Seria 4: pola opisu stanu, wiersz notatki i tabela z długim ciągiem odstępów mają czas liniowy',
  () => {
    const shapes = [
      (n: number) =>
        `Imię i nazwisko: Jan Kowalski\nPESEL: 85010112345\nDysfunkcja: niedowład ${' '.repeat(n)}x`,
      (n: number) => `Uwagi lekarza: padaczka${', '.repeat(n / 2)}x`,
      (n: number) => `PESEL: 85010112345\n- p. Nowak: cukrzyca, astma${' '.repeat(n)}x`,
      (n: number) => `PESEL: 85010112345\nPrzeciwwskazania:\n- praca na wysokości${' '.repeat(n)}x`,
      (n: number) => `PESEL: 85010112345\nZdanie. Przeciwwskazania: praca${' '.repeat(n)}x`,
      (n: number) =>
        `| Osoba | Rozpoznanie |\n|---|---|\n| Jan Kowalski | astma${' '.repeat(n)}x |`,
    ];
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s, { types: ['ZDROWIE'] });
      return performance.now() - t0;
    };
    for (const shape of shapes) {
      redactPII(shape(200), { types: ['ZDROWIE'] });
      const [t1, t4] = bestTimes(time, shape(4000), shape(16000), 6);
      expect(t4 / t1, shape(10).slice(0, 40)).toBeLessThan(6);
    }
  },
  LIMIT_TESTU_CZASU,
);

const N = '[IMIĘ I NAZWISKO]';
test('Seria 4: objawy, urazy i stan funkcjonalny przy osobie są zakrywane, w przepisie, szkoleniu i technice zostają', () => {
  const cases: [string, string][] = [
    ['U Pana Kmiecia rozpoznano nietrzymanie moczu.', `U Pana ${N} rozpoznano ${Z}.`],
    ['Pani Zając ma odleżyny i nietrzymanie moczu.', `Pani ${N} ma ${Z} i ${Z}.`],
    ['Pan Gołąb jest po zakrzepie żyły środkowej siatkówki.', `Pan ${N} jest po ${Z}.`],
    ['Pacjentka ma urojenia prześladowcze i omamy słuchowe.', `Pacjentka ma ${Z} i ${Z}.`],
    ['Pan Jan Nowak skarży się na drżenie rąk.', `Pan ${N} skarży się na ${Z}.`],
    ['Syn ma napady złości i napady paniki.', `Syn ma ${Z} i ${Z}.`],
    [
      'Pani Anna Nowak ma zaczerwienienie szyi i zasinienie lewego przedramienia.',
      `Pani ${N} ma ${Z} i ${Z}.`,
    ],
    [
      'Oskarżony uderzył ją pięścią w twarz, powodując złamanie kości nosa.',
      `Oskarżony uderzył ją pięścią w twarz, powodując ${Z}.`,
    ],
    ['U dziecka rozpoznano całościowe zaburzenie rozwoju.', `U dziecka rozpoznano ${Z}.`],
    ['Pan Nowak ma dyskopatię lędźwiową.', `Pan ${N} ma ${Z}.`],
    ['Brat sam jest osobą schorowaną.', `Brat sam jest osobą ${Z}.`],
    [
      'Mowa czynna syna ograniczona do kilku sylab i echolalii.',
      `Mowa czynna syna ograniczona do kilku sylab i ${Z}.`,
    ],
    [
      'Na przedramieniu L widoczne zadrapania, uczeń mówi, że od kota.',
      `${Z}, uczeń mówi, że od kota.`,
    ],
    ['Pan Gołąb nie widzi na prawe oko.', `Pan ${N} ${Z}.`],
    ['Tata lewym okiem widzi tylko kontury.', `Tata ${Z}.`],
    ['Proszę dzwonić do Pana Zająca (słabo słyszy).', `Proszę dzwonić do Pana ${N} (${Z}).`],
    ['Ojciec nie orientuje się w czasie i nie rozpoznaje osób z rodziny.', `Ojciec ${Z} i ${Z}.`],
    ['Matka w łóżku, kontakt słowny b. ograniczony.', `Matka w łóżku, ${Z}.`],
    [
      'Pacjentka wymaga pomocy opiekuna przy przesiadaniu z wózka, kąpieli i ubieraniu.',
      `Pacjentka ${Z}.`,
    ],
    [
      'Halina Sowa mieszka sama, nie jest w stanie samodzielnie zaspokajać podstawowych potrzeb życiowych.',
      `${N} mieszka sama, ${Z}.`,
    ],
    ['Syn wymaga codziennej kąpieli i pomocy przy higienie.', `Syn ${Z}.`],
    [
      'Lekarz rodzinny, lek. med. Józef Mikołajczyk, wskazał na konieczność stałego nadzoru pielęgniarskiego.',
      `Lekarz rodzinny, lek. med. ${N}, wskazał na konieczność ${Z}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Pieluchomajtki dla osób z nietrzymaniem moczu refunduje NFZ.',
    'Ograniczenie ruchu na moście potrwa do piątku.',
    'Szkolenie dla opiekunów: odleżyny i ich profilaktyka.',
    'Urojenia i omamy to objawy psychotyczne opisane w ICD-11.',
    'Drżenie konstrukcji mostu przekroczyło normę.',
    'Policja odnotowała napady rabunkowe na stacje paliw.',
    'Na drzwiach widoczne otarcie lakieru.',
    'Raport wskazuje całościowe zaburzenie rynku pracy w regionie.',
    'Kto powoduje naruszenie czynności narządu ciała lub rozstrój zdrowia, podlega karze (art. 157 kk).',
    'Ograniczenie prędkości na odcinku drogi krajowej nr 7.',
    'Organ nie widzi podstaw do zmiany decyzji.',
    'Kontakt słowny z urzędem utrudniony z powodu awarii centrali.',
    'Świadek nie rozpoznaje sprawcy na okazanym zdjęciu.',
    'Kierowca nie orientuje się w nowych przepisach.',
    'Dom zapewnia całodobowy nadzór pielęgniarski.',
    'Ośrodek świadczy usługi całodobowej opieki pielęgniarskiej.',
    'Plac zabaw wymaga codziennej kontroli.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Seria 4: leki, wyroby i zabiegi osoby są zakrywane, cennik, raport i apteczka zostają', () => {
  const cases: [string, string][] = [
    ['Obecnie jest leczona risdiplamem w domu.', `Obecnie jest leczona ${Z} w domu.`],
    ['Pan Nowak otrzymuje nusinersen.', `Pan ${N} otrzymuje ${Z}.`],
    [
      'Pan Nowak bierze sertralinę 100 mg + kwetiapinę na noc.',
      `Pan ${N} bierze ${Z} + ${Z} na noc.`,
    ],
    // przysłówek przed lekiem i dalszy człon pierwszej osoby („i … chodzę”) nie unieważniają leku
    [
      'Przyjmuję stale pregabalinę i dwa razy w tygodniu chodzę na fizjoterapię.',
      `Przyjmuję stale ${Z} i dwa razy w tygodniu chodzę na ${Z}.`,
    ],
    [
      'Ma skoliozę, nosi gorset typu Chêneau przez 18 godzin na dobę.',
      `Ma ${Z}, nosi ${Z} przez 18 godzin na dobę.`,
    ],
    [
      'Zastosowane leczenie: repozycja zamknięta w znieczuleniu miejscowym, opatrunek gipsowy na 6 tygodni. Poszkodowany jest niezdolny do pracy.',
      `Zastosowane leczenie: ${Z} w znieczuleniu miejscowym, ${Z}. Poszkodowany jest ${Z}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Raport Andersen i Larsen o rynku leków.',
    'Cena: 450 zł + VAT.',
    'Hurtownia przyjmuje stale pregabalinę i wysyła ją do aptek.',
    'Gorset typu Chêneau refundowany jest przez NFZ do kwoty 4000 zł.',
    'Unieruchomienie pojazdu blokadą koła.',
    'Apteczka zawiera szynę Kramera i opatrunki.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Seria 4: nietrzeźwość i picie konkretnej osoby są zakrywane, przepis, statystyka i nazwa izby zostają', () => {
  const cases: [string, string][] = [
    [
      'Stan w chwili interwencji: nietrzeźwy (badanie alkomatem 0,82 mg/l). Imię i nazwisko: Damian Dziedzic.',
      `Stan w chwili interwencji: ${Z} (${Z}). Imię i nazwisko: ${N}.`,
    ],
    [
      'Mąż po powrocie z pracy pod wpływem alkoholu wszczął awanturę.',
      `Mąż po powrocie z pracy ${Z} wszczął awanturę.`,
    ],
    [
      'Pan Jan Nowak pije codziennie od ok. 3 lat, od wiosny ciągi kilkudniowe.',
      `Pan ${N} ${Z}, od wiosny ${Z}.`,
    ],
    [
      'Przyznaje, że od 2 lat używa amfetaminy i pije alkohol w weekendy.',
      `Przyznaje, że od 2 lat ${Z} i ${Z}.`,
    ],
    ['Syn jest bezrobotny; czuć od niego alkohol.', `Syn jest bezrobotny; ${Z}.`],
    [
      'Sprawca w PDOZ, wytrzeźwiał, będzie przesłuchany dziś.',
      `Sprawca w PDOZ, ${Z}, będzie przesłuchany dziś.`,
    ],
    [
      'Mieszkał z nimi jej partner, który „przepijał wszystko”.',
      `Mieszkał z nimi jej partner, który „${Z}”.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Kto, znajdując się w stanie nietrzeźwości, prowadzi pojazd, podlega karze.',
    'Policja zatrzymała 112 nietrzeźwych kierujących.',
    'Nie wsiadaj za kierownicę pod wpływem alkoholu.',
    'Co trzeci Polak pije alkohol w weekendy.',
    'Syn pije od 2 lat mleko bez laktozy.',
    'W klatce schodowej czuć alkohol i dym.',
    'Ścieżka to ciąg pieszo-rowerowy.',
    'Izba Wytrzeźwień w Gnieźnie.',
    'Skazany za prowadzenie pojazdu w stanie nietrzeźwości.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Seria 4: leczenie jako zdarzenie osoby i zalecenie lekarza są zakrywane, uprawnienie, oferta i polecenie kierownika zostają', () => {
  const cases: [string, string][] = [
    [
      'Jestem po 3 miesiącach rehabilitacji w Szpitalu Wojewódzkim.',
      `Jestem ${Z} w Szpitalu Wojewódzkim.`,
    ],
    [
      'Pan Nowak chodzi na rehabilitację dwa razy w tygodniu.',
      `Pan ${N} chodzi na ${Z} dwa razy w tygodniu.`,
    ],
    ['Chłopiec uczęszcza na terapię integracji sensorycznej.', `Chłopiec uczęszcza na ${Z}.`],
    [
      'Proszę o kontakt po 16, przed południem mam rehabilitację.',
      `Proszę o kontakt po 16, przed południem mam ${Z}.`,
    ],
    ['Mąż był na odwyku w Morawicy.', `Mąż był ${Z} w Morawicy.`],
    [
      'W lipcu był odwyk w Morawicy, wrócił, znowu pije.',
      `W lipcu był ${Z} w Morawicy, wrócił, znowu ${Z}.`,
    ],
    [
      'Pani Sroka prosi o kontakt rano, bo popołudniami jest z synem na rehabilitacji.',
      `Pani ${N} prosi o kontakt rano, bo popołudniami jest z synem ${Z}.`,
    ],
    ['Pan Nowak odmawia leczenia.', `Pan ${N} ${Z}.`],
    ['Pan Krzysztof Nowicki wyraził zgodę na leczenie w trybie dobrowolnym.', `Pan ${N} ${Z}.`],
    [
      'III. na podstawie art. 72 § 1 pkt 6 kk zobowiązuje oskarżonego do poddania się terapii uzależnienia od alkoholu;',
      `III. na podstawie art. 72 § 1 pkt 6 kk zobowiązuje oskarżonego do ${Z};`,
    ],
    [
      'Lekarz medycyny pracy wydał orzeczenie, w którym stwierdził przeciwwskazania do pracy w terenie i do kierowania pojazdem służbowym, i wskazał termin.',
      `Lekarz medycyny pracy wydał orzeczenie, w którym stwierdził ${Z}, i wskazał termin.`,
    ],
    [
      'Lekarz nie wykluczył zabiegu operacyjnego, jeżeli zrost nie będzie prawidłowy.',
      `Lekarz nie wykluczył ${Z}, jeżeli zrost nie będzie prawidłowy.`,
    ],
    [
      'Lekarz prowadzący, dr n. med. Witold Kasprzak, zalecił mi unikanie dźwigania, długiej jazdy samochodem i pracy w pozycji wymuszonej.',
      `Lekarz prowadzący, dr n. med. ${N}, zalecił mi ${Z}.`,
    ],
    [
      'W badaniu stwierdzono u wnioskodawczyni chód o kulach, ograniczenie ruchomości prawego biodra oraz duszność wysiłkową.',
      `W badaniu stwierdzono u wnioskodawczyni ${Z}, ${Z}.`,
    ],
    [
      'Wnioskodawczyni zgłaszała bóle biodra od kilku lat.',
      `Wnioskodawczyni zgłaszała ${Z} od kilku lat.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Pacjent ma prawo odmówić leczenia.',
    'Sąd może zobowiązać skazanego do poddania się terapii.',
    'Firma jest po 3 miesiącach rehabilitacji finansowej.',
    'Zgoda na leczenie jest warunkiem przyjęcia.',
    'Mam pytanie o rehabilitację zawodową.',
    'Ośrodek prowadzi odwyk dla mieszkańców powiatu.',
    'Przeciwwskazania do pracy w terenie ocenia lekarz medycyny pracy (art. 229 § 4 Kp).',
    'Kierownik zalecił unikanie nadgodzin w grudniu.',
    'Lekarz zalecił uzupełnienie dokumentacji o kartę szczepień.',
    'Pracownik zgłasza awarię windy.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Seria 4: uraz, sprzęt i stan osoby po angielsku są zakrywane, ogólne zdania zostają', () => {
  const cases: [string, string][] = [
    ['He walks only with the walker, after the hip fracture.', `He ${Z}, after the ${Z}.`],
    [
      "Tadeusz has been in a wheelchair since the accident and he can't use the bathtub at all, he has to shower at the rehab centre twice a week.",
      `Tadeusz has been ${Z} since the accident and he can't use the bathtub at all, he has to ${Z} twice a week.`,
    ],
    ['He also had pressure sores last winter.', `He also had ${Z} last winter.`],
    ['I gave him Ketonal at 18:00.', `I gave him ${Z} at 18:00.`],
    [
      'Mr Zajac was very confused in the evening, he did not know where he is.',
      `Mr Zajac was ${Z}, he ${Z}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'The building has a wheelchair ramp and a lift.',
    'All patients with hip fracture are eligible for the programme.',
    'The rehab centre is closed on Sundays.',
    'Catheter prices rose by 5% in the tender.',
    "Employees can't use the lift at all.",
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Seria 4: zalecenie, zabieg i przeciwwskazanie tylko od lekarza, picie i leczenie bez przenośni, cała nazwa leczenia', () => {
  const cases: [string, string][] = [
    // cała nazwa leczenia pod jedną maską, także drugi okres po „i”
    ['Pan Nowak jest po 2 latach leczenia odwykowego.', `Pan ${N} jest ${Z}.`],
    ['Jestem po 6 miesiącach terapii uzależnień.', `Jestem ${Z}.`],
    ['Pani Nowak jest po kilku tygodniach hospitalizacji psychiatrycznej.', `Pani ${N} jest ${Z}.`],
    ['Pan Nowak chodzi na terapię uzależnień od alkoholu.', `Pan ${N} chodzi na ${Z}.`],
    [
      'Pan Adam Lis jest po 6 tygodniach hospitalizacji i 3 miesiącach rehabilitacji.',
      `Pan ${N} jest ${Z}.`,
    ],
    ['Ojciec odmówił leczenia psychiatrycznego.', `Ojciec ${Z}.`],
    // lekarz w zdaniu: zabieg, przeciwwskazanie ze skrótem „kat.”, zalecenie dla osoby z nazwiska
    ['Lekarz nie wykluczył zabiegu operacyjnego.', `Lekarz nie wykluczył ${Z}.`],
    [
      'Lekarz medycyny pracy stwierdził przeciwwskazania do kierowania pojazdem kat. C, do pracy na wysokości.',
      `Lekarz medycyny pracy stwierdził ${Z}, do pracy na wysokości.`,
    ],
    [
      'Dr Kasprzak zalecił Panu Nowakowi unikanie dźwigania ciężarów powyżej 5 kg.',
      `Dr ${N} zalecił Panu ${N} ${Z}.`,
    ],
    [
      'Sąsiadka twierdzi, że pije codziennie i matka zostaje sama.',
      `Sąsiadka twierdzi, że ${Z} i matka zostaje sama.`,
    ],
    ['Czuć od niego alkohol, mowa bełkotliwa.', `${Z}, ${Z}.`],
    ['Pan Nowak: na przedramieniu lewym widoczne zadrapania.', `Pan ${N}: ${Z}.`],
    ['Sprawca uderzył go, powodując złamanie kości nosa.', `Sprawca uderzył go, powodując ${Z}.`],
    [
      'Pani Nowak nosi gorset typu Chêneau przez 18 godzin na dobę.',
      `Pani ${N} nosi ${Z} przez 18 godzin na dobę.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    // operacja, hospitalizacja i przeciwwskazanie bez lekarza
    'Bank nie wyklucza operacji na rachunku w dniu wolnym od pracy.',
    'Policja zaplanowała operację zatrzymania grupy przestępczej na 12 marca.',
    'Zarząd zaplanował operację przejęcia spółki zależnej w II kwartale.',
    'Dyrekcja nie wykluczyła hospitalizacji jako elementu programu pilotażowego.',
    'Inspektor stwierdził przeciwwskazania do prowadzenia robót w strefie ochronnej.',
    'Organ wskazał przeciwwskazania do wykonywania robót ziemnych w okresie lęgowym ptaków.',
    'Rada Nadzorcza wskazała przeciwwskazania do kierowania spółką przez osobę spoza zarządu.',
    'Lekarz medycyny pracy zalecił ograniczenie godzin nadliczbowych w całym dziale produkcji.',
    // picie innego napoju, norma regulaminu, kwalifikacja czynu, przenośnia
    'Mąż pije codziennie w pracy kawę z mlekiem.',
    'Ojciec pije codziennie z sąsiadem herbatę na ławce.',
    'Syn pije regularnie, ale tylko wodę.',
    'Pacjentka pije regularnie i dużo wody.',
    'Kasia pije codziennie, bo lubi sok jabłkowy.',
    'Pracodawca nie dopuszcza do pracy pracownika, który jest pod wpływem alkoholu.',
    'Pracownik, który stawił się do pracy pod wpływem alkoholu, zostaje odsunięty od pracy.',
    'Spółka przepija pieniądze inwestorów.',
    'Ojciec odmówił rehabilitacji finansowej oferowanej przez bank.',
    'Byłem na odwyku od mediów społecznościowych przez miesiąc.',
    'Był na detoksie cyfrowym przez weekend, bez telefonu.',
    'Rehabilitacja zawodowa: uczestnik uczęszcza na terapię zajęciową 3 razy w tygodniu.',
    'Jutro mam chemię i fizykę w szkole.',
    'W poniedziałek mam chemię, a we wtorek biologię.',
    'Kto, powodując złamanie kości nosa, działa umyślnie, podlega karze.',
    // angielski: bilety, parkowanie, placówka i towar, list, kurier
    'She gave him concert tickets for his birthday.',
    'He did not know where he was going to park.',
    'He works in a dementia care home.',
    'She sells incontinence pads in her shop.',
    'He drove to the rehab centre to deliver the parcel.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
  // z osobą w zdaniu zostaje zakryta tylko osoba
  const onlyName: [string, string][] = [
    [
      'Pan Nowak nie wyklucza operacji na rynku walutowym.',
      `Pan ${N} nie wyklucza operacji na rynku walutowym.`,
    ],
    [
      'Pan Nowak orzekł przeciwwskazania do wykonywania umowy.',
      `Pan ${N} orzekł przeciwwskazania do wykonywania umowy.`,
    ],
    [
      'Pan Nowak zauważył halucynacje modelu AI w odpowiedziach.',
      `Pan ${N} zauważył halucynacje modelu AI w odpowiedziach.`,
    ],
    [
      'Pani Nowak twierdzi, że chatbot ma halucynacje.',
      `Pani ${N} twierdzi, że chatbot ma halucynacje.`,
    ],
    [
      'Zarzuty Pana Nowaka to urojenia, a nie fakty.',
      `Zarzuty Pana ${N} to urojenia, a nie fakty.`,
    ],
    ['Pan Nowak źle widzi swoją sytuację prawną.', `Pan ${N} źle widzi swoją sytuację prawną.`],
    ['Pan Nowak słabo widzi szanse na ugodę.', `Pan ${N} słabo widzi szanse na ugodę.`],
    [
      'Pan Kowalski nie orientuje się w sytuacji finansowej firmy.',
      `Pan ${N} nie orientuje się w sytuacji finansowej firmy.`,
    ],
    [
      'Mr Smith was confused by the letter from the council.',
      `Mr ${N} was confused by the letter from the council.`,
    ],
    [
      'Jan Kowalski został skazany za kierowanie pojazdem mechanicznym w stanie nietrzeźwości.',
      `${N} został [DANE SZCZEGÓLNE].`,
    ],
    [
      'Pani Nowak zgłasza dolegliwości w działaniu aplikacji bankowej.',
      `Pani ${N} zgłasza dolegliwości w działaniu aplikacji bankowej.`,
    ],
    [
      'Pani Nowak nosi gorset typu Vintage na wesele.',
      `Pani ${N} nosi gorset typu Vintage na wesele.`,
    ],
  ];
  for (const [t, want] of onlyName) expect(redactPII(t).redacted, t).toBe(want);
});

test('Regresje v0.50.0: zalecenie lekarza tylko dla osoby, zgoda organu na leczenie grupy zostaje jawna', () => {
  const cases: [string, string][] = [
    // adresat albo osoba w kontekście: zalecenie zakryte, ale bez dopowiedzenia i przyczyny
    [
      'Lekarz zalecił mu unikanie dźwigania, co utrudnia pracę.',
      `Lekarz zalecił mu ${Z}, co utrudnia pracę.`,
    ],
    [
      'Lekarz zalecił mi unikanie dźwigania, które pogarsza ból.',
      `Lekarz zalecił mi ${Z}, które pogarsza ból.`,
    ],
    [
      'Lekarz zalecił pacjentowi unikanie wysiłku z powodu nadciśnienia.',
      `Lekarz zalecił pacjentowi ${Z} z powodu ${Z}.`,
    ],
    [
      'Pan Nowak przyszedł z zaświadczeniem. Lekarz zalecił unikanie dźwigania przez 3 miesiące.',
      `Pan ${N} przyszedł z zaświadczeniem. Lekarz zalecił ${Z}.`,
    ],
    [
      'Jestem po operacji kręgosłupa. Lekarz zalecił unikanie dźwigania, co uniemożliwia mi pracę na magazynie.',
      `Jestem ${Z}. Lekarz zalecił ${Z}, co uniemożliwia mi pracę na magazynie.`,
    ],
    // zgoda osoby na własne leczenie albo leczenie dziecka
    ['Pacjent wyraził zgodę na leczenie.', `Pacjent ${Z}.`],
    ['Matka wyraziła zgodę na hospitalizację syna.', `Matka ${Z} syna.`],
    ['Matka wyraziła zgodę na leczenie dzieci w poradni.', `Matka ${Z} dzieci w poradni.`],
    ['Opiekun prawny wyraził zgodę na leczenie psychiatryczne.', `Opiekun prawny ${Z}.`],
    [
      'Dyrektor szpitala wyraził zgodę na leczenie Pana Nowaka w trybie pilnym.',
      `Dyrektor szpitala ${Z} Pana ${N} w trybie pilnym.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    // weterynaria, organ sanitarny i komunikat publiczny
    'Powiatowy Lekarz Weterynarii zalecił ograniczenie przemieszczania drobiu w strefie zagrożenia ptasią grypą.',
    'Główny Lekarz Weterynarii zalecił unikanie wypuszczania drobiu na wybiegi, co obowiązuje do odwołania.',
    'Lekarz weterynarii zalecił unikanie kontaktu psa z innymi zwierzętami.',
    'Lekarz weterynarii zalecił mi ograniczenie spacerów z psem.',
    'Lekarz powiatowy zalecił unikanie kąpieli w jeziorze z powodu sinic.',
    'Lekarz zalecił unikanie słońca, co przypomina sanepid w komunikacie dla mieszkańców.',
    // organ albo instytucja zgadza się na leczenie grupy
    'Dyrektor szpitala wyraził zgodę na leczenie pacjentów z sąsiedniej gminy.',
    'Rada Nadzorcza szpitala wyraziła zgodę na hospitalizację pacjentów z COVID-19 na oddziale wewnętrznym.',
    'Wójt gminy wyraził zgodę na leczenie dzieci z gminy w ośrodku w Zakopanem.',
    'Zarząd powiatu wyraził zgodę na leczenie mieszkańców w szpitalu powiatowym.',
    'NFZ wyraził zgodę na leczenie pacjentów za granicą.',
    'Ordynator wyraził zgodę na hospitalizację pacjentów z sąsiedniego powiatu.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test(
  'Seria 4: nowe wzorce zdrowia z długim ciągiem odstępów mają czas liniowy',
  () => {
    const shapes = [
      (n: number) => `Jestem${' '.repeat(n)}po kilku`,
      (n: number) => `Chodzę dwa razy${' '.repeat(n)}w tygodniu na`,
      (n: number) => `Był${' '.repeat(n)}pod wpływem`,
      (n: number) => `Lekarz zalecił mi unikanie dźwigania${' ,'.repeat(n / 2)}x`,
      (n: number) => `stwierdził przeciwwskazania do pracy${' '.repeat(n)}x`,
      (n: number) => `Na przedramieniu${' '.repeat(n)}widoczne`,
      (n: number) => `Pan Nowak przyjmuje stale pregabalinę i${' '.repeat(n)}x`,
      (n: number) => `Pracownika, który${' jest'.repeat(n / 4)} pod wpływem alkoholu`,
      (n: number) => `Kto${' '.repeat(n)}, powodując złamanie kości nosa`,
      (n: number) => `Mąż pije codziennie${' '.repeat(n)}w`,
    ];
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s, { types: ['ZDROWIE'] });
      return performance.now() - t0;
    };
    for (const shape of shapes) {
      redactPII(shape(200), { types: ['ZDROWIE'] });
      const [t1, t4] = bestTimes(time, shape(4000), shape(16000), 6);
      expect(t4 / t1, shape(10).slice(0, 40)).toBeLessThan(6);
    }
  },
  LIMIT_TESTU_CZASU,
);

test('Notatka: skrót przymiotnika po placówce i skrót świadczenia rehabilitacyjnego są w masce zdrowia', () => {
  const cases: [string, string][] = [
    [
      'Pani Nowak przebywała w szpitalu psych. w Morawicy.',
      `Pani ${N} przebywała ${Z} w Morawicy.`,
    ],
    ['Pan Kowalski leczy się w poradni psych. od roku.', `Pan ${N} ${Z} od roku.`],
    ['Pani Nowak pobierała świadcz. rehabil. z ZUS.', `Pani ${N} pobierała ${Z} z ZUS.`],
    ['Pan Nowak pobiera świadcz. rehab. od lipca.', `Pan ${N} pobiera ${Z} od lipca.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Konsultacja z psych. szk. w czwartek.',
    'Poradnia psych. przyjmuje we wtorki.',
    'Dyrektor szpitala psych. w Morawicy ogłosił przetarg.',
    'świadcz. rehabil. – art. 18 ustawy zasiłkowej (wykaz przepisów)',
    'Szpital dzienny przyjmuje pacjentów od 8:00.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Notatka: skrót wersalikami po OCR w masce zdrowia, kropka końca zdania poza maską, data z literą OCR w okresie', () => {
  const cases: [string, string][] = [
    ['Pan Jan Kowalski przebywał w szpitalu PSYCH.', `Pan ${N} przebywał ${Z}.`],
    [
      'Pan Jan Kowalski przebywał w szpitalu psych.Dalej tekst.',
      `Pan ${N} przebywał ${Z}.Dalej tekst.`,
    ],
    ['Jan Kowalski skierowany do szpitala psych. Koniec.', `${N} skierowany ${Z}. Koniec.`],
    [
      'Jan Kowalski korzysta ze świadcz. rehabil. od 1 marca do 3O sierpnia.',
      `${N} korzysta ze ${Z}.`,
    ],
    [
      'Jan Kowalski korzysta ze świadczenia rehabilitacyjnego od 1 marca do 3O sierpnia.',
      `${N} korzysta ze ${Z}.`,
    ],
    ['Jan Kowalski korzysta ze świadcz. rehabil. Dalej.', `${N} korzysta ze ${Z}. Dalej.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // sam początek wyrazu nie jest skrótem
  for (const t of ['Pan Kowalski ma psychologa.', 'Poradnia PSYCH. przyjmuje we wtorki.'])
    expect(redactPII(t).redacted, t).not.toContain(Z);
});

test('Audyt: pytanie z FAQ, hasło kampanii i tytuł poradnika w pierwszej osobie zostają jawne, mail osoby nie', () => {
  for (const t of [
    'Najczęściej zadawane pytania\n1. Jestem w ciąży i straciłam pracę. Czy przysługuje mi zasiłek?\n2. Jestem na zwolnieniu lekarskim – czy mogę złożyć wniosek przez internet?\n7. Jestem w ciąży. Czy mogę wcześniej skorzystać z urlopu?',
    'Mam orzeczenie o niepełnosprawności. Jak uzyskać kartę parkingową?',
    'Poradnik: „Mam orzeczenie o niezdolności do pracy. Co dalej?”',
    'Plakat w autobusie: „Jestem w ciąży – ustąp mi miejsca”.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  expect(
    redactPII('Dzień dobry,\nJestem w ciąży. Czy mogę wcześniej skorzystać z urlopu?').redacted,
  ).toBe(`Dzień dobry,\nJestem ${Z}. Czy mogę wcześniej skorzystać z urlopu?`);
  expect(redactPII('Szanowni Państwo, mam cukrzycę i choruję na depresję.').redacted).toBe(
    `Szanowni Państwo, mam ${Z} i choruję na ${Z}.`,
  );
  expect(redactPII('Pani Nowak powiedziała: „Mam cukrzycę od dziecka”.').redacted).toContain(Z);
});

test('Audyt: nietrzeźwość i uzależnienie w regulaminie bez osoby zostają jawne, zdarzenie i „jest osobą uzależnioną” nie', () => {
  for (const t of [
    'Uczeń pod wpływem alkoholu zostaje odebrany przez rodziców, a szkoła powiadamia policję.',
    'Klient zgłaszający się w stanie nietrzeźwości zostanie poproszony o przyjście w innym terminie.',
    'Klient w stanie nietrzeźwości nie zostanie obsłużony. Osoby uzależnione od hazardu mogą skorzystać z bezpłatnej terapii.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  expect(
    redactPII('Klient przyszedł wczoraj w stanie nietrzeźwości i awanturował się.').redacted,
  ).toBe(`Klient przyszedł wczoraj ${Z} i awanturował się.`);
  expect(
    redactPII('Pan Józef Lis jest osobą uzależnioną od alkoholu i nie podejmuje leczenia.')
      .redacted,
  ).toBe(`Pan [IMIĘ I NAZWISKO] jest ${Z} i nie podejmuje leczenia.`);
  expect(
    redactPII('Osoba uzależniona od alkoholu może skorzystać z pomocy.').redacted,
  ).not.toContain(Z);
  expect(
    redactPII(
      'Pan Michał Nowak został zatrzymany przez Policję w stanie nietrzeźwości (1,2 promila).',
    ).redacted,
  ).toBe(`Pan [IMIĘ I NAZWISKO] został zatrzymany przez Policję ${Z} (${Z}).`);
  expect(
    redactPII('Policja zatrzymała w nocy dwóch nietrzeźwych kierowców.').redacted,
  ).not.toContain(Z);
});

test('Audyt: leczenie antyretrowirusowe, przyczyna zgonu, pole niepełnosprawności i mowa o samobójstwie przy osobie', () => {
  expect(redactPII('Pani Anna Lis przyjmuje leczenie antyretrowirusowe.').redacted).toBe(
    `Pani [IMIĘ I NAZWISKO] przyjmuje ${Z}.`,
  );
  expect(
    redactPII(
      'Przyczyna zgonu: niewydolność krążeniowo-oddechowa. Zmarły: Jan Kowalski, PESEL 44051401359.',
    ).redacted,
  ).toBe(`Przyczyna zgonu: ${Z}. Zmarły: [IMIĘ I NAZWISKO], PESEL [PESEL].`);
  expect(
    redactPII(
      'Pan Edward Michalak zmarł 3 marca. Przyczyna zgonu: rak trzustki z przerzutami do wątroby. Pogrzeb w sobotę.',
    ).redacted,
  ).toBe(`Pan [IMIĘ I NAZWISKO] zmarł 3 marca. Przyczyna zgonu: ${Z}. Pogrzeb w sobotę.`);
  expect(
    redactPII(
      'Imię i nazwisko: Jan Kowalski\nPESEL: 44051401359\nNiepełnosprawność: umiarkowany stopień, symbol 02-P',
    ).redacted,
  ).toBe(`Imię i nazwisko: [IMIĘ I NAZWISKO]\nPESEL: [PESEL]\nNiepełnosprawność: ${Z}`);
  for (const t of [
    'Przyczyna zgonu: ……………………',
    'Niepełnosprawność: tak / nie',
    'Imię i nazwisko: ………\nNiepełnosprawność: tak / nie',
    'Najczęstsza przyczyna zgonu w Polsce to choroby układu krążenia.',
  ]) {
    expect(redactPII(t).redacted, t).not.toContain(Z);
  }
  expect(
    redactPII(
      'Pani Pedagog, w klasie 4b jest uczeń, Oliwer M., który ma objawy depresji i wspominał o samobójstwie.',
    ).redacted,
  ).toBe(
    `Pani [IMIĘ I NAZWISKO], w klasie 4b jest uczeń, [IMIĘ I NAZWISKO], który ma objawy ${Z}.`,
  );
  expect(
    redactPII('Na lekcji wychowawczej pedagog mówił o samobójstwie i depresji wśród młodzieży.')
      .redacted,
  ).not.toContain(Z);
});

test('Audyt: maska osoby z przebiegu osób nie jest kotwicą zdrowia przy ponownej redakcji (idempotencja)', () => {
  const t =
    '- p. Wróblowa: otępienie typu Alzheimera, leżąca od ok. 3 mies., nietrzymanie moczu, pampersy z NFZ.\n- lek. POZ: dr Lipa (Przychodnia).';
  const r = redactPII(t).redacted;
  expect(redactPII(r).redacted).toBe(r);
  // pole „Imię i nazwisko:” zakryte przed zdrowiem dalej wskazuje kartę osoby
  const karta = 'Imię i nazwisko: Jan Nowak\nStan zdrowia: astma oskrzelowa';
  const k = redactPII(karta).redacted;
  expect(k).toBe(`Imię i nazwisko: [IMIĘ I NAZWISKO]\nStan zdrowia: ${Z}`);
  expect(redactPII(k).redacted).toBe(k);
});

test('Tabela Markdown: wiersz „---” z dwukropkami, tabulatorami i bez skrajnych kresek otwiera kolumny tabeli', () => {
  const cases: [string, string][] = [
    [
      '| Uczestnik | Rozpoznanie |\n| :--- | ---: |\n| Jan Nowak | schizofrenia |',
      `| Uczestnik | Rozpoznanie |\n| :--- | ---: |\n| Jan Nowak | ${Z} |`,
    ],
    [
      '| Uczestnik | Rozpoznanie |\n\t|\t:---:\t|\t---\t|\t\n| Jan Nowak | schizofrenia |',
      `| Uczestnik | Rozpoznanie |\n\t|\t:---:\t|\t---\t|\t\n| Jan Nowak | ${Z} |`,
    ],
    [
      '| Uczestnik | Rozpoznanie |\n--- | ---\n| Jan Nowak | schizofrenia |',
      `| Uczestnik | Rozpoznanie |\n--- | ---\n| Jan Nowak | ${Z} |`,
    ],
  ];
  for (const [t, want] of cases)
    expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('Tabela pionowa: osoba w dowolnym wierszu tej samej tabeli, a nie w sąsiedniej tabeli', () => {
  // osoba niżej w tej samej tabeli: stopień jest daną o zdrowiu
  expect(
    redactPII(
      '| Pole | Wartość |\n|---|---|\n| Stopień niepełnosprawności | znaczny |\n| Data | 2026 |\n| Imię i nazwisko | Marek Wiśniewski |',
      { types: ['ZDROWIE'] },
    ).redacted,
  ).toBe(
    `| Pole | Wartość |\n|---|---|\n| Stopień niepełnosprawności | ${Z} |\n| Data | 2026 |\n| Imię i nazwisko | Marek Wiśniewski |`,
  );
  // osoba w innej tabeli (po pustym wierszu) albo pole osoby bez wartości: stopień zostaje jawny
  const same = [
    '| Pole | Wartość |\n|---|---|\n| Stopień niepełnosprawności | znaczny |\n\n| Pole | Wartość |\n|---|---|\n| Imię i nazwisko | Marek Wiśniewski |',
    '| Pole | Wartość |\n|---|---|\n| Imię i nazwisko | Marek Wiśniewski |\n\n| Pole | Wartość |\n|---|---|\n| Stopień niepełnosprawności | znaczny |',
    '| Pole | Wartość |\n|---|---|\n| Imię i nazwisko | wymagane |\n| Stopień niepełnosprawności | znaczny |',
  ];
  for (const t of same) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(t);
});

test(
  'Karta i tabela z wieloma wierszami pól zdrowia oraz długi ciąg spacji pod tabelą mają czas liniowy',
  () => {
    const shapes = [
      (n: number) => `| Pole | Wartość |\n${'| Rozpoznanie | cukrzyca typu 2 |\n'.repeat(n / 8)}`,
      (n: number) =>
        `| Pole | Wartość |\n${'| Stopień niepełnosprawności | znaczny |\n'.repeat(n / 8)}`,
      (n: number) => 'Stan zdrowia: choruje na cukrzycę\n'.repeat(n / 8),
      (n: number) => `| a |\n${' '.repeat(n * 4)}x\n`,
      (n: number) => `| a |\n|${'\t'.repeat(n * 4)}---${' '.repeat(n * 4)}x\n`,
    ];
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s, { types: ['ZDROWIE'] });
      return performance.now() - t0;
    };
    for (const shape of shapes) {
      redactPII(shape(200), { types: ['ZDROWIE'] });
      const [t1, t4] = bestTimes(time, shape(4000), shape(16000), 6);
      expect(t4 / t1, shape(10).slice(0, 40)).toBeLessThan(6);
    }
  },
  LIMIT_TESTU_CZASU,
);

test('Regresje v0.50.0: weterynaria i komunikat liczą się tylko w podmiocie zalecenia, osoba przed zaleceniem przeważa', () => {
  const cases: [string, string][] = [
    // zawód osoby w zdaniu nie jest podmiotem zalecenia
    [
      'Pan Jerzy Bury, technik weterynarii, przedstawił zaświadczenie: lekarz zalecił mu unikanie pracy fizycznej.',
      `Pan ${N}, technik weterynarii, przedstawił zaświadczenie: lekarz zalecił mu ${Z}.`,
    ],
    // lekarz weterynarii w innym członie zdania
    [
      'Pies sąsiada pogryzł dziecko; lekarz weterynarii zalecił obserwację psa, a lekarz zalecił unikanie wysiłku przez dziecko.',
      `Pies sąsiada pogryzł dziecko; lekarz weterynarii zalecił obserwację psa, a lekarz zalecił ${Z}.`,
    ],
    // zwierzę i współmieszkańcy w zaleceniu dla osoby nazwanej wcześniej
    [
      'Pani Danuta Mazur mieszka sama z psem. Lekarz zalecił unikanie wysiłku fizycznego i spacerów z psem.',
      `Pani ${N} mieszka sama z psem. Lekarz zalecił ${Z}.`,
    ],
    [
      'Pani Halina Pawlak przebywa w DPS. Lekarz zalecił unikanie kontaktu z innymi mieszkańcami z powodu infekcji.',
      `Pani ${N} przebywa w DPS. Lekarz zalecił ${Z}.`,
    ],
    [
      'Pan Jan Nowak choruje na astmę oskrzelową. Lekarz zalecił unikanie kontaktu z kotem i psem.',
      `Pan ${N} choruje na ${Z}. Lekarz zalecił ${Z}.`,
    ],
    // komunikat albo sanepid w innym członie po zaleceniu dla chorego
    [
      'Pan Jan Nowak ma cukrzycę. Lekarz zalecił unikanie słodyczy, a komunikat o tym przekazano rodzinie.',
      `Pan ${N} ma ${Z}. Lekarz zalecił ${Z}, a komunikat o tym przekazano rodzinie.`,
    ],
    // osoba nazwana w tym samym zdaniu przed „który zalecił”
    [
      'Pan Jan Nowak był u lekarza, który zalecił unikanie stresu.',
      `Pan ${N} był u lekarza, który zalecił ${Z}.`,
    ],
    // przyczyna spoza słownika chorób idzie pod maskę zalecenia
    [
      'Pani Ewa Mazur, lat 67. Lekarz zalecił ograniczenie kontaktu z ludźmi ze względu na obniżoną odporność.',
      `Pani ${N}, lat 67. Lekarz zalecił ${Z}.`,
    ],
    // zgoda organu na leczenie grupy z konkretną osobą wskazaną dalej
    [
      'Kierownik ośrodka wyraził zgodę na leczenie podopiecznych w poradni zdrowia psychicznego, w tym Pani Anny Mróz.',
      `Kierownik ośrodka ${Z} podopiecznych w poradni zdrowia psychicznego, w tym Pani ${N}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const same = [
    'Powiatowy Lekarz Weterynarii zalecił unikanie kontaktu z drobiem.',
    'Lekarz weterynarii zalecił ograniczenie wybiegu psa.',
    'Lekarz powiatowy zalecił unikanie kąpieli w jeziorze ze względu na zakwit sinic.',
    'Dyrektor szpitala wyraził zgodę na leczenie pacjentów z sąsiedniej gminy, w tym dzieci z sąsiednich wsi.',
  ];
  for (const t of same) expect(redactPII(t).redacted, t).toBe(t);
});

test('Regresje: zalecenie lekarza z rozpoznaniem jako przyczyną, przy stronie albo autorze pisma i z adresatem organu sanitarnego', () => {
  const cases: [string, string][] = [
    // rozpoznanie albo stan jako przyczyna zalecenia bez osoby w zdaniu
    [
      'Lekarz zalecił ograniczenie wysiłku z powodu nadciśnienia tętniczego i cukrzycy.',
      `Lekarz zalecił ${Z} z powodu ${Z}.`,
    ],
    ['Lekarz zalecił unikanie wysiłku w związku z ciążą.', `Lekarz zalecił ${Z}.`],
    [
      'Lekarz zalecił unikanie kontaktu z ludźmi w związku z leczeniem onkologicznym.',
      `Lekarz zalecił ${Z}.`,
    ],
    [
      'Dr Kowalska zalecił unikanie słońca, co jest konieczne po chemioterapii.',
      `Dr ${N} zalecił ${Z}, co jest konieczne ${Z}.`,
    ],
    [
      'Uzasadnienie wniosku o zmianę stanowiska pracy. Lekarz zalecił unikanie dźwigania z powodu przepukliny kręgosłupa.',
      `Uzasadnienie wniosku o zmianę stanowiska pracy. Lekarz zalecił ${Z} z powodu ${Z}.`,
    ],
    // strona i autor pisma, krewny jako wykonawca, osoba w podpisie
    [
      'Wnioskodawczyni wskazuje, że lekarz zalecił unikanie stresu i pracy w nocy.',
      `Wnioskodawczyni wskazuje, że lekarz zalecił ${Z}.`,
    ],
    [
      'Proszę o przeniesienie na stanowisko biurowe. Lekarz medycyny pracy zalecił unikanie dźwigania powyżej 5 kg.',
      `Proszę o przeniesienie na stanowisko biurowe. Lekarz medycyny pracy zalecił ${Z}.`,
    ],
    [
      'Lekarz rodzinny zalecił unikanie dźwigania, co uniemożliwia mi pracę w magazynie.',
      `Lekarz rodzinny zalecił ${Z}, co uniemożliwia mi pracę w magazynie.`,
    ],
    ['Lekarz zalecił unikanie wysiłku przez moją mamę.', `Lekarz zalecił ${Z}.`],
    [
      'Lekarz zalecił unikanie dźwigania.\nZ poważaniem\nAnna Nowak',
      `Lekarz zalecił ${Z}.\nZ poważaniem\n${N}`,
    ],
    // adresat zalecenia organu sanitarnego albo lekarza z urzędu
    [
      'Lekarz z sanepidu zalecił mi unikanie kontaktu z innymi osobami.',
      `Lekarz z sanepidu zalecił mi ${Z}.`,
    ],
    [
      'Lekarz powiatowy zalecił Panu Nowakowi unikanie dźwigania.',
      `Lekarz powiatowy zalecił Panu ${N} ${Z}.`,
    ],
    // zgoda organu na leczenie wyliczonych osób
    [
      'Kierownik ośrodka wyraził zgodę na leczenie podopiecznych: Jana Nowaka i Ewy Lis.',
      `Kierownik ośrodka ${Z} podopiecznych: ${N} i ${N}.`,
    ],
    [
      'Dyrektor domu pomocy społecznej wyraził zgodę na leczenie pensjonariuszy Jana Nowaka i Anny Lis.',
      `Dyrektor domu pomocy społecznej ${Z} pensjonariuszy ${N} i ${N}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // organ sanitarny bez adresata dalej jawny
  for (const t of ['Lekarz powiatowy zalecił unikanie kąpieli w jeziorze z powodu sinic.']) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  // zalecenie zwykłego lekarza bez znaku zalecenia publicznego zostaje daną o zdrowiu (jak w v0.50.0),
  // a przyczyna spoza zdrowia zostaje poza maską
  expect(redactPII('Lekarz zalecił unikanie kąpieli z powodu sinic.').redacted).toBe(
    `Lekarz zalecił ${Z} z powodu sinic.`,
  );
});

test('Regresja: zalecenie lekarza bez osoby w zdaniu, pismo do adresata i pracownik jako wykonawca to dana o zdrowiu', () => {
  const cases: [string, string][] = [
    [
      'Szanowna Pani, w odpowiedzi na wniosek z dnia 5 maja informuję, że lekarz medycyny pracy zalecił unikanie dźwigania powyżej 10 kg, dlatego zostanie Pani przeniesiona.',
      `Szanowna Pani, w odpowiedzi na wniosek z dnia 5 maja informuję, że lekarz medycyny pracy zalecił ${Z}, dlatego zostanie Pani przeniesiona.`,
    ],
    [
      'W odpowiedzi na Pani wniosek uprzejmie informuję, że lekarz medycyny pracy zalecił unikanie pracy na wysokości oraz dźwigania.',
      `W odpowiedzi na Pani wniosek uprzejmie informuję, że lekarz medycyny pracy zalecił ${Z}.`,
    ],
    [
      'Notatka służbowa. Lekarz zalecił unikanie kontaktu z chemikaliami przez pracownika magazynu.',
      `Notatka służbowa. Lekarz zalecił ${Z}.`,
    ],
    [
      'W związku z orzeczeniem lekarz zalecił ograniczenie pracy przy komputerze do 4 godzin dziennie.',
      `W związku z orzeczeniem lekarz zalecił ${Z}.`,
    ],
    [
      'Pracodawca informuje, że lekarz orzecznik zalecił unikanie pracy zmianowej, co uwzględniono w harmonogramie.',
      `Pracodawca informuje, że lekarz orzecznik zalecił ${Z}, co uwzględniono w harmonogramie.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('Regresja: przyczyna zalecenia w masce tylko jako dana o zdrowiu, dalszy człon wyliczenia przyczyny pod maską', () => {
  const cases: [string, string][] = [
    [
      'Lekarz zalecił mi unikanie dźwigania z powodu nadciśnienia tętniczego i otyłości.',
      `Lekarz zalecił mi ${Z} z powodu ${Z}.`,
    ],
    [
      'Lekarz zalecił mi unikanie stresu z powodu sytuacji w pracy (mobbing ze strony kierownika Jana Lisa).',
      `Lekarz zalecił mi ${Z} z powodu sytuacji w pracy (mobbing ze strony kierownika ${N}).`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('Regresja: zgoda organu na leczenie grupy z osobą wskazaną dalej w zdaniu („tj.”, dwukropek, rodzina, państwo) to dana o zdrowiu', () => {
  const cases: [string, string][] = [
    [
      'Kierownik MOPS wyraził zgodę na terapię dzieci państwa Nowaków.',
      `Kierownik MOPS ${Z} dzieci państwa ${N}.`,
    ],
    [
      'Dyrektor MOPS wyraził zgodę na leczenie dzieci z rodziny Kowalskich w ośrodku terapii uzależnień.',
      `Dyrektor MOPS ${Z} dzieci z rodziny ${N} w ośrodku terapii uzależnień.`,
    ],
    [
      'Kierownik PCPR wyraził zgodę na terapię dzieci z rodziny zastępczej Państwa Nowaków.',
      `Kierownik PCPR ${Z} dzieci z rodziny zastępczej Państwa ${N}.`,
    ],
    [
      'Kierownik MOPS wyraził zgodę na leczenie odwykowe pacjentów z rodziny Kowalskich.',
      `Kierownik MOPS ${Z} pacjentów z rodziny ${N}.`,
    ],
    [
      'Dyrektor szpitala wyraził zgodę na hospitalizację pacjentów oddziału, tj. Pana Adama Lisa.',
      `Dyrektor szpitala ${Z} pacjentów oddziału, tj. Pana ${N}.`,
    ],
    [
      'Ośrodek wyraził zgodę na leczenie podopiecznych, tj. Adama Lisa.',
      `Ośrodek ${Z} podopiecznych, tj. ${N}.`,
    ],
    [
      'Wojewoda wyraził zgodę na leczenie cudzoziemców: obywatela Ukrainy Petra Kovala.',
      `Wojewoda ${Z} cudzoziemców: obywatela Ukrainy ${N}.`,
    ],
    [
      'Dyrektor placówki wyraził zgodę na leczenie dzieci, o których mowa w piśmie, tj. Jana i Ewy Nowak.',
      `Dyrektor placówki ${Z} dzieci, o których mowa w piśmie, tj. ${N} i ${N}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // grupa bez osoby, także z nazwą miejsca albo instytucji dalej w zdaniu
  for (const t of [
    'Wójt gminy wyraził zgodę na leczenie dzieci z gminy w Ośrodku Rehabilitacji w Zakopanem.',
    'Dyrektor szpitala wyraził zgodę na leczenie pacjentów z sąsiedniej gminy, tj. z Gminy Nowa Wieś.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
});

test('Regresja v0.50.0: zgoda organu na leczenie wskazanych osób z grupy jest daną o zdrowiu', () => {
  const cases: [string, string][] = [
    [
      'Kierownik MOPS wyraził zgodę na leczenie dzieci wnioskodawczyni.',
      `Kierownik MOPS ${Z} dzieci wnioskodawczyni.`,
    ],
    [
      'Kierownik MOPS wyraził zgodę na leczenie dzieci pani Nowak.',
      `Kierownik MOPS ${Z} dzieci pani ${N}.`,
    ],
    [
      'Dyrektor DPS wyraził zgodę na leczenie podopiecznych, w tym pani Anny Mróz.',
      `Dyrektor DPS ${Z} podopiecznych, w tym pani ${N}.`,
    ],
    [
      'Dyrektor DPS wyraził zgodę na leczenie podopiecznych, w tym małoletniego Kacpra.',
      `Dyrektor DPS ${Z} podopiecznych, w tym małoletniego Kacpra.`,
    ],
    [
      'Dyrektor domu dziecka wyraził zgodę na leczenie dzieci Zuzanny i Kacpra.',
      `Dyrektor domu dziecka ${Z} dzieci ${N} i ${N}.`,
    ],
    [
      'Dyrektor DPS wyraził zgodę na leczenie podopiecznych z oddziału B, wśród nich Jana Nowaka.',
      `Dyrektor DPS ${Z} podopiecznych z oddziału B, wśród nich ${N}.`,
    ],
    [
      'Dyrektor DPS wyraził zgodę na leczenie podopiecznych, w tym Kacpra M.',
      `Dyrektor DPS ${Z} podopiecznych, w tym ${N}.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // grupa bez wskazanej osoby, także z nazwą narodowości albo „z gminy”
  for (const t of [
    'Dyrektor DPS wyraził zgodę na leczenie podopiecznych.',
    'Kierownik MOPS wyraził zgodę na leczenie dzieci.',
    'Dyrektor DPS wyraził zgodę na leczenie podopiecznych, w tym Ukraińców.',
    'Dyrektor wyraził zgodę na leczenie pacjentów, w tym obcokrajowców.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
});

test('Regresja v0.50.0: spójnik skutku po zaleceniu („w związku z czym/tym”) zostaje poza maską', () => {
  const cases: [string, string][] = [
    [
      'Kierownik OPS poinformował, że lekarz zalecił Pani Annie Nowak ograniczenie wysiłku w związku z czym ośrodek przyznał usługi opiekuńcze w wymiarze 4 godzin dziennie.',
      `Kierownik OPS poinformował, że lekarz zalecił Pani ${N} ${Z} w związku z czym ośrodek przyznał usługi opiekuńcze w wymiarze 4 godzin dziennie.`,
    ],
    [
      'Lekarz zalecił mi unikanie dźwigania w związku z tym proszę o zmianę stanowiska.',
      `Lekarz zalecił mi ${Z} w związku z tym proszę o zmianę stanowiska.`,
    ],
    [
      'Lekarz zalecił mi oszczędzanie nogi w związku z czym proszę o urlop od 3 do 10 maja.',
      `Lekarz zalecił mi ${Z} w związku z czym proszę o urlop od 3 do 10 maja.`,
    ],
    // przyczyna zalecenia dalej w masce
    ['Lekarz zalecił mi unikanie dźwigania w związku z cukrzycą.', `Lekarz zalecił mi ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test(
  'Regresja v0.50.0: zalecenie lekarza bez adresata w długim tekście bez końca wiersza ma czas liniowy',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s, { types: ['ZDROWIE'] });
      return performance.now() - t0;
    };
    const unit = 'Lekarz zalecił unikanie dźwigania. ';
    redactPII(unit.repeat(200), { types: ['ZDROWIE'] });
    const [t1, t4] = bestTimes(time, unit.repeat(3000), unit.repeat(12000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

test('Seria 5: sekcje karty, leki, picie, nietrzeźwość, zabiegi, ciąża i leczenie uzależnień przy osobie', () => {
  const N = '[IMIĘ I NAZWISKO]';
  const cases: [string, string][] = [
    [
      'Imię i nazwisko: Adam Wrzos\nII. Badanie przedmiotowe\nOsłabienie siły mięśni prawej ręki, drżenie spoczynkowe.',
      `Imię i nazwisko: ${N}\nII. Badanie przedmiotowe\n${Z}, ${Z}.`,
    ],
    [
      'Pacjent: Ewa Laskowska\nAktualny stan zdrowia: duszność wysiłkowa, obrzęki kostek.',
      `Pacjent: ${N}\nAktualny stan zdrowia: ${Z}`,
    ],
    [
      'Imię i nazwisko: Jan Kowalski\nRozpoznanie (wg ICD-10):\n- I25.2 – stan po przebytym zawale mięśnia sercowego ściany dolnej, leczonym angioplastyką z implantacją stentu do prawej tętnicy wieńcowej w marcu,\n- J45 – astma oskrzelowa',
      `Imię i nazwisko: ${N}\nRozpoznanie (wg ICD-10):\n- ${Z}\n- ${Z}`,
    ],
    ['Pan Olek Rak przyjmuje m.in. Tritace 5 mg.', `Pan ${N} przyjmuje m.in. ${Z}.`],
    ['Pani Nina Lis od marca leków nie bierze.', `Pani ${N} od marca ${Z}.`],
    ['Podano lek przeciwdrgawkowy (Epilan).', `Podano ${Z}.`],
    ['Pan Marek Kruk pije nadal, mimo terapii.', `Pan ${N} ${Z}, mimo terapii.`],
    [
      'Badanie Alcosensorem: O,62 mg/l, kierujący Adam Wilk.',
      `Badanie Alcosensorem: ${Z}, kierujący ${N}.`,
    ],
    ['Od Pani Ewy Dąb wyczuwalna woń alkoholu z ust.', `Od Pani ${N} wyczuwalna ${Z}.`],
    ['Pani Edycie Wilk wykonano koronarografię.', `Pani ${N} wykonano ${Z}.`],
    ['Załączono wynik TK głowy Pana Romana Ula.', `Załączono ${Z} Pana ${N}.`],
    ['Najemczyni jest kobietą w ciąży.', `Najemczyni jest kobietą ${Z}.`],
    [
      'Pan Kamil Szot uczestniczy w programie leczenia substytucyjnego.',
      `Pan ${N} uczestniczy w ${Z}.`,
    ],
    ['Skazana Ewa Pyrka terapii nie podjęła.', `Skazana ${N} ${Z}.`],
    [
      '| Uczeń | Co wyszło |\n|---|---|\n| Anna Lis | skrzywienie kręgosłupa |',
      `| Uczeń | Co wyszło |\n|---|---|\n| ${N} | ${Z} |`,
    ],
    [
      'Lp. Nazwisko  Data ur.  Uwagi\n1   NOWAK Jan  01.02.1970  odwodniony, gorączka',
      `Lp. Nazwisko  Data ur.  Uwagi\n1   ${N}  [DATA-URODZENIA]  ${Z}, ${Z}`,
    ],
    [
      'Stan w chwili interwencji: nietrzeźwy (badanie alkomatem 0,82 mg/l).',
      `Stan w chwili interwencji: ${Z} (${Z}).`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // zdrobnienie imienia jako podmiot zdania („Ola ma cukrzycę”) wskazuje osobę
  expect(redactPII('Ola ma cukrzycę, więc nie powinna długo biegać.').redacted).toContain(
    `ma ${Z}, więc`,
  );
  // ponowna redakcja nie dokłada maski: lek substytucyjny w nawiasie, nie maska, wskazuje leczenie osoby
  const once = redactPII(
    'Oświadczyła, że jest uzależniona od heroiny i od czerwca\nuczestniczy w programie leczenia substytucyjnego (metadon) w Zespole.',
  ).redacted;
  expect(once).not.toContain('programie leczenia');
  expect(redactPII(once).redacted).toBe(once);
});

test('Seria 5: regulamin, protokół, cennik, ulotka, przepis, statystyka i tabela bez osoby zostają jawne', () => {
  for (const t of [
    'Regulamin poradni\nII. Badanie przedmiotowe\nBadanie przedmiotowe wykonuje lekarz w gabinecie nr 3.',
    'Protokół kontroli\nPrzebieg: kontrolę rozpoczęto o 9:00 w siedzibie spółki.',
    'Apteka oferuje Witaminę D 2000 IU w cenie 19,99 zł.',
    'Leki należy przechowywać w temperaturze pokojowej.',
    'W 2025 r. średni wynik kontroli wyniósł 0,4 mg/l.',
    'Osoba z cukrzycą powinna mieć dostęp do insuliny.',
    'Art. 72 kk przewiduje obowiązek poddania się terapii uzależnień.',
    'Pracownia wykonuje badania MR i TK od poniedziałku do piątku.',
    'Cennik: USG jamy brzusznej 150 zł.',
    'Gmina finansuje program leczenia substytucyjnego dla mieszkańców.',
    'Gmina finansuje program leczenia substytucyjnego (metadon) dla mieszkańców.',
    'Spotkania grupy AA odbywają się w piątki w świetlicy.',
    'Apteka nie przyjmuje leków przeterminowanych.',
    'Punkt nie przyjmuje leków na zlecenie innych osób.',
    'Program leczenia substytucyjnego realizuje 12 placówek w województwie.',
    'Każda pracownica w ciąży może złożyć wniosek o zmianę grafiku.',
    'Średni wynik badania alkomatem w akcji Trzeźwy Poranek wyniósł 0,15 mg/l.',
    '| Lokal | Stan |\n|---|---|\n| 12/4 | zawilgocenie, grzyb na ścianie |',
    '| Sala | Uwagi |\n|---|---|\n| 12 | brak rzutnika |',
    '| Produkt | Uwagi |\n|---|---|\n| Krem do rąk | nie dla dzieci, chroni skórę dłoni |',
    'Szkolenie dla pielęgniarek z rozpoznawania alkoholowego zespołu abstynencyjnego.',
    'Chorobę afektywną dwubiegunową ma ok. 1–2% dorosłych.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  expect(redactPII('Pan Marek Kruk pije dalej kawę bez cukru.').redacted).toBe(
    'Pan [IMIĘ I NAZWISKO] pije dalej kawę bez cukru.',
  );
  expect(
    redactPII(
      'Dyrektor MOPS wyraził zgodę na leczenie dzieci z rodziny Kowalskich w ośrodku terapii uzależnień.',
    ).redacted,
  ).toContain('w ośrodku terapii uzależnień');
});

// ── Audyt poprawek seria 5, runda 1 (2026-12-06) ──
test('Audyt r1 poz. 22: „w każdym przypadku”, „każdorazowo” i „w każdej sytuacji” przy krewnym to fakt o osobie, nie reguła', () => {
  const cases: Array<[string, string]> = [
    [
      'Syn w każdym przypadku przyjmuje leki przeciwpadaczkowe w obecności matki.',
      `Syn w każdym przypadku przyjmuje ${Z} w obecności matki.`,
    ],
    [
      'Syn każdorazowo przyjmuje leki przeciwpadaczkowe w obecności matki.',
      `Syn każdorazowo przyjmuje ${Z} w obecności matki.`,
    ],
    [
      'Syn w każdej sytuacji przyjmuje leki przeciwpadaczkowe w obecności matki.',
      `Syn w każdej sytuacji przyjmuje ${Z} w obecności matki.`,
    ],
    [
      'Ojciec w każdym przypadku po spożyciu alkoholu staje się agresywny i był leczony odwykowo.',
      `Ojciec w każdym przypadku po spożyciu alkoholu staje się agresywny i był ${Z}.`,
    ],
    [
      'Mąż wnioskodawczyni w każdym przypadku odmawia podjęcia leczenia odwykowego.',
      `Mąż wnioskodawczyni w każdym przypadku odmawia ${Z}.`,
    ],
    [
      'Córka w każdym przypadku po napadzie padaczki trafia na SOR.',
      `Córka w każdym przypadku po napadzie ${Z} trafia na SOR.`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // „w każdym przypadku, gdy …” i „każdy pacjent” dalej są regułą
  for (const t of [
    'W każdym przypadku, gdy pacjent przyjmuje leki przeciwpadaczkowe, należy poinformować lekarza.',
    'Każdy pacjent przyjmujący leki przeciwpadaczkowe powinien mieć kontrolę poziomu leku.',
  ])
    expect(redactPII(t).redacted, t).not.toContain(Z);
});

test(
  'Audyt r2 poz. 33–36: długa komórka tabeli i pole stanu zdrowia z wyliczeniem mają czas liniowy',
  () => {
    const cell = (n: number): string =>
      Array.from(
        { length: n },
        (_, i) =>
          ['Pęknięta Szyba', 'Zużyte Opony', 'Brak Gaśnicy', 'Nowe Krzesła', 'Uszkodzone Gniazdko'][
            i % 5
          ],
      ).join('; ');
    const dis = (n: number): string =>
      Array.from(
        { length: n },
        (_, i) =>
          [
            'Nadciśnienie tętnicze',
            'Cukrzyca typu 2',
            'Zwyrodnienie kręgosłupa',
            'Nastrój obniżony',
            'Bóle głowy',
          ][i % 5],
      ).join('; ');
    const shapes = [
      (n: number) => `Lp.   Pojazd        Stan\n1     Autobus MAN   ${cell(n)}`,
      (n: number) => `| Lp. | Sala | Uwagi |\n| --- | --- | --- |\n| 1 | Sala nr 12 | ${cell(n)} |`,
      (n: number) => `Imię i nazwisko: Jan Kowal\nAktualny stan zdrowia: ${dis(n)}`,
      (n: number) => `9. Stan zdrowia\n\n${dis(n)}`,
    ];
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    for (const shape of shapes) {
      redactPII(shape(50));
      const [t1, t4] = bestTimes(time, shape(400), shape(1600), 6);
      expect(t4 / t1, shape(2).slice(0, 40)).toBeLessThan(6);
    }
  },
  LIMIT_TESTU_CZASU,
);

// Wyjątki odsłaniające z tej rundy wycofane 2026-12-08 (statystyka trzeźwości grupy, rola w kolumnie uwag, zdanie-reguła
// „Pacjent, który…, traci…”, podmiot ilościowy „9 pije nadal”): audyt nie zbiegał, każda poprawka dawała nowy wyciek.
// Oczekiwania tych przypadków to znowu zachowanie sprzed rundy (łagodne nadmaskowanie, w Backlogu).
// Przegląd poprawek v0.50.0 (2026-12-08): osoba wskazana w statystyce („w tym u Pana X”, „tylko Kamil Nowak”), zgoda
// organu na leczenie wskazanej osoby, rola i temat w kolumnie uwag wykazu prowadzących, statystyka i parametr
// urządzenia w wynikach badania trzeźwości, podmiot ilościowy z czasownikiem w liczbie pojedynczej („9 pije nadal”,
// „Połowa uczestników przerwała”) i zdanie-reguła z rolą rodzajową („Pacjent, który…, traci miejsce”).
test('zdrowie: poprawki po przeglądzie v0.50.0 (statystyka z osobą, uwagi prowadzących, trzeźwość, grupa, reguła)', () => {
  const cases: Array<[string, string]> = [
    [
      'W 2024 r. w gminie odnotowano 12 przypadków gruźlicy, w tym u Pana Jana Nowaka z ul. Lipowej.',
      'W 2024 r. w gminie odnotowano 12 przypadków [DANE O ZDROWIU], w tym u Pana [IMIĘ I NAZWISKO] z ul. Lipowej.',
    ], // R2
    [
      'W 2024 r. odnotowano 3 przypadki boreliozy, w tym u sołtysa Jana Nowaka.',
      'W 2024 r. odnotowano 3 przypadki [DANE O ZDROWIU], w tym u sołtysa [IMIĘ I NAZWISKO].',
    ], // R2
    [
      'Z 45 uczniów szkoły na cukrzycę choruje tylko Kamil Nowak z klasy 3b.',
      'Z 45 uczniów szkoły na [DANE O ZDROWIU] choruje tylko [IMIĘ I NAZWISKO] z klasy 3b.',
    ], // R2
    [
      'Zarząd NFZ wyraził zgodę na leczenie za granicą Pani Ewy Lis.',
      'Zarząd NFZ [DANE O ZDROWIU] za granicą Pani [IMIĘ I NAZWISKO].',
    ], // R10
    [
      'Pismo do NSZZ „Solidarność” złożył Pan Jan Nowak, przewodniczący komisji zakładowej.',
      'Pismo do NSZZ „Solidarność” złożył Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE].',
    ], // R10
    [
      'Lp.  Nazwisko i imię        Uwagi\n1    Kowalski Jan           wykładowca: profilaktyka cukrzycy\n2    Nowak Anna             wykładowca: depresja u seniorów',
      'Lp.  Nazwisko i imię        Uwagi\n1    [IMIĘ I NAZWISKO]           [DANE O ZDROWIU]\n2    [IMIĘ I NAZWISKO]             [DANE O ZDROWIU]',
    ], // R11
    [
      'Lp.  Nazwisko i imię      Funkcja            Uwagi\n1    Kowalski Jan         lekarz             specjalista chorób zakaźnych\n2    Nowak Anna           pielęgniarka       szczepienia przeciw grypie i COVID-19\n3    Lis Ewa              terapeuta          terapia uzależnienia od alkoholu, grupy AA',
      'Lp.  Nazwisko i imię      Funkcja            Uwagi\n1    [IMIĘ I NAZWISKO]         lekarz             [DANE O ZDROWIU]\n2    [IMIĘ I NAZWISKO]           pielęgniarka       [DANE O ZDROWIU]\n3    [IMIĘ I NAZWISKO]              terapeuta          [DANE O ZDROWIU], [DANE O ZDROWIU]',
    ], // R11 (kolumna funkcji nie wyłącza uwag: „terapia…” bez wyrazu roli na początku zakryta w całości)
    [
      'Lp.  Nazwisko i imię      Funkcja            Uwagi\n1    Nowak Anna           psycholog          prowadzi grupę wsparcia dla osób z depresją',
      'Lp.  Nazwisko i imię      Funkcja            Uwagi\n1    [IMIĘ I NAZWISKO]           psycholog          [DANE O ZDROWIU]',
    ], // R11
    [
      'Komenda Powiatowa Policji: w 2024 r. zatrzymano 214 nietrzeźwych kierujących, najwyższy wynik to 3,1 promila.',
      'Komenda Powiatowa Policji: w 2024 r. zatrzymano 214 nietrzeźwych kierujących, najwyższy wynik to [DANE O ZDROWIU].',
    ], // R13
    [
      'Urządzenie Alcosensor IV ma błąd pomiaru 0,02 mg/l.',
      'Urządzenie Alcosensor IV ma błąd pomiaru [DANE O ZDROWIU].',
    ], // R13
    [
      'Kontrola trzeźwości pracowników: badanie alkomatem wykazało 0,00 mg/l u wszystkich badanych.',
      'Kontrola trzeźwości pracowników: badanie alkomatem wykazało [DANE O ZDROWIU] u wszystkich badanych.',
    ], // R13
    [
      'W trakcie akcji „Trzeźwy poranek” policjanci przebadali 340 kierowców. Badanie Alcosensorem wykazało u dwóch z nich ponad 0,5 mg/l.',
      'W trakcie akcji „Trzeźwy poranek” policjanci przebadali 340 kierowców. Badanie Alcosensorem wykazało u dwóch z nich ponad [DANE O ZDROWIU].',
    ], // R13
    [
      'Spośród 23 osób skierowanych na leczenie 9 pije nadal, a 14 utrzymuje abstynencję.',
      'Spośród 23 osób skierowanych na leczenie 9 [DANE O ZDROWIU], a 14 utrzymuje abstynencję.',
    ], // R14
    [
      'Problem: część klientów OPS terapii nie podjęła mimo skierowania (35 osób).',
      'Problem: część klientów OPS [DANE O ZDROWIU] mimo skierowania (35 osób).',
    ], // R14
    [
      'Połowa uczestników przerwała terapię w pierwszym miesiącu.',
      'Połowa uczestników [DANE O ZDROWIU] w pierwszym miesiącu.',
    ], // R14
    [
      'Z 40 uczestników programu 6 przerwało leczenie przed czasem.',
      'Z 40 uczestników programu 6 przerwało [DANE O ZDROWIU] przed czasem.',
    ], // R14
    [
      'Obecnie 12 nauczycieli przebywa na zwolnieniu lekarskim.',
      'Obecnie 12 nauczycieli przebywa na [DANE O ZDROWIU].',
    ], // R14
    ['Żaden z uczestników nie przerwał terapii.', 'Żaden z uczestników nie [DANE O ZDROWIU].'], // R14
    [
      'Pacjent, który przerwał leczenie, traci miejsce w kolejce.',
      'Pacjent, który [DANE O ZDROWIU], traci miejsce w kolejce.',
    ], // R14b
    [
      'Kierowca, który pije alkohol w czasie pracy, podlega karze dyscyplinarnej.',
      'Kierowca, który [DANE O ZDROWIU] w czasie pracy, podlega karze dyscyplinarnej.',
    ], // R14b
    [
      'Dziecko, które ukończyło 16 lat i ma orzeczenie o umiarkowanym stopniu niepełnosprawności, otrzymuje zasiłek pielęgnacyjny.',
      'Dziecko, które ukończyło 16 lat i ma [DANE O ZDROWIU], otrzymuje zasiłek pielęgnacyjny.',
    ], // R14b
    // kontrola: konkretna osoba dalej zakryta
    [
      'Pan Jan Nowak, który przerwał leczenie odwykowe, stracił miejsce w kolejce.',
      'Pan [IMIĘ I NAZWISKO], który przerwał [DANE O ZDROWIU], stracił miejsce w kolejce.',
    ],
    [
      'Badanie alkomatem Pana Jana Nowaka wykazało 0,74 mg/l.',
      'Badanie alkomatem Pana [IMIĘ I NAZWISKO] wykazało [DANE O ZDROWIU].',
    ],
    [
      'Lp.  Nazwisko i imię      Uwagi\n1    Kowalski Jan         cukrzyca typu 1',
      'Lp.  Nazwisko i imię      Uwagi\n1    [IMIĘ I NAZWISKO]         [DANE O ZDROWIU]',
    ],
    // numer, godzina i data przed czasownikiem to nie podmiot ilościowy
    [
      'Uczestniczka nr 1 uskarżała się na ból karku.',
      'Uczestniczka nr 1 uskarżała się na [DANE O ZDROWIU].',
    ],
    [
      'Mąż około godz. 21:00 pod wpływem alkoholu wszczął awanturę.',
      'Mąż około godz. 21:00 [DANE O ZDROWIU] wszczął awanturę.',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 1): wyjątki tylko z pozytywnym sygnałem.
// Kolumna funkcji nie wyłącza uwag całej tabeli, dzień miesiąca i numer lokalu to nie podmiot ilościowy, rola klienta
// i orzeczenie opisowe bez znaku ogólności to nie zdanie-reguła, zbiorczość wyniku trzeźwości tylko bez osoby,
// znak wyboru w statystyce tylko w tym samym członie.
test('zdrowie: kontrola poprawek przeglądu v0.50.0 (wykaz pracowników, podmiot ilościowy, reguła, trzeźwość, statystyka)', () => {
  const cases: Array<[string, string]> = [
    // wykaz pracowników: zwolnienie i stan zdrowia zakryte mimo kolumny stanowiska albo funkcji
    [
      'Lp.\tImię i nazwisko\tStanowisko\tUwagi\n1.\tJan Nowak\tksięgowy\tL4 do 30.06, depresja\n2.\tAnna Lis\treferent\tciąża zagrożona',
      'Lp.\tImię i nazwisko\tStanowisko\tUwagi\n1.\t[IMIĘ I NAZWISKO]\tksięgowy\t[DANE O ZDROWIU], [DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\treferent\t[DANE O ZDROWIU]',
    ],
    [
      '| Lp. | Imię i nazwisko | Stanowisko | Uwagi |\n|---|---|---|---|\n| 1 | Jan Nowak | księgowy | L4 do 30.06 |',
      '| Lp. | Imię i nazwisko | Stanowisko | Uwagi |\n|---|---|---|---|\n| 1 | [IMIĘ I NAZWISKO] | księgowy | [DANE O ZDROWIU] |',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\tsołtys\tprzebywa w szpitalu',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\tsołtys\t[DANE O ZDROWIU]',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\twykładowca\ttemat: profilaktyka cukrzycy',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\twykładowca\t[DANE O ZDROWIU]',
    ],
    // dzień miesiąca, numer lokalu i mieszkania przed czasownikiem: osoba, nie grupa
    [
      'Dotyczy Pani Anny Lis. W dniu 5 maja przerwała leczenie odwykowe.',
      'Dotyczy Pani [IMIĘ I NAZWISKO]. W dniu 5 maja przerwała [DANE O ZDROWIU].',
    ],
    ['Dnia 12 marca przerwał terapię odwykową.', 'Dnia 12 marca przerwał [DANE O ZDROWIU].'],
    ['Mieszkanka lokalu 12 nadal pije alkohol.', 'Mieszkanka lokalu 12 nadal [DANE O ZDROWIU].'],
    [
      'Lokator mieszkania 14 przerwał terapię odwykową w marcu.',
      'Lokator mieszkania 14 przerwał [DANE O ZDROWIU] w marcu.',
    ],
    // liczba po rzeczowniku grupy w dopełniaczu („uczestników 9”): statystyka jawna
    ['Spośród 20 uczestników 9 pije nadal.', 'Spośród 20 uczestników 9 [DANE O ZDROWIU].'],
    [
      'Z 40 pacjentów 6 przerwało leczenie przed czasem.',
      'Z 40 pacjentów 6 przerwało [DANE O ZDROWIU] przed czasem.',
    ],
    // rola klienta sprawy i orzeczenie opisowe bez znaku ogólności: konkretna osoba
    [
      'Pan Jan Nowak jest naszym podopiecznym. Podopieczny, który przebywa w szpitalu psychiatrycznym, otrzymuje pomoc rzeczową.',
      'Pan [IMIĘ I NAZWISKO] jest naszym podopiecznym. Podopieczny, który przebywa [DANE O ZDROWIU], otrzymuje pomoc rzeczową.',
    ],
    [
      'Podopieczna, która leczy się psychiatrycznie, otrzymuje wsparcie asystenta.',
      'Podopieczna, która [DANE O ZDROWIU], otrzymuje wsparcie asystenta.',
    ],
    [
      'Wnioskodawczyni, która od marca przebywa na zwolnieniu lekarskim, otrzymuje zasiłek chorobowy.',
      'Wnioskodawczyni, która od marca przebywa na [DANE O ZDROWIU], otrzymuje [DANE O ZDROWIU].',
    ],
    [
      'Pracownik, który przebywa na zwolnieniu lekarskim, otrzymuje wynagrodzenie chorobowe.',
      'Pracownik, który przebywa na [DANE O ZDROWIU], otrzymuje wynagrodzenie chorobowe.',
    ],
    [
      'Każdy pracownik, który przebywa na zwolnieniu lekarskim, otrzymuje 80% wynagrodzenia.',
      'Każdy pracownik, który przebywa na [DANE O ZDROWIU], otrzymuje 80% wynagrodzenia.',
    ],
    // zbiorczość wyniku trzeźwości tylko bez osoby w zdaniu
    [
      'Kontrolowany kierowca Jan Nowak miał łącznie 0,8 promila alkoholu w wydychanym powietrzu.',
      'Kontrolowany kierowca [IMIĘ I NAZWISKO] miał łącznie [DANE O ZDROWIU] alkoholu w wydychanym powietrzu.',
    ],
    [
      'Badanie alkomatem wykazało u Pana Jana Nowaka 1,2 promila, najwyższy wynik podczas akcji.',
      'Badanie alkomatem wykazało u Pana [IMIĘ I NAZWISKO] [DANE O ZDROWIU], najwyższy wynik podczas akcji.',
    ],
    [
      'Podczas akcji przebadano 300 kierowców, najwyższy wynik to 1,2 promila alkoholu w wydychanym powietrzu.',
      'Podczas akcji przebadano 300 kierowców, najwyższy wynik to [DANE O ZDROWIU] alkoholu w wydychanym powietrzu.',
    ],
    // znak wyboru w nowym członie z własnym orzeczeniem dotyczy autora zestawienia
    [
      'W gminie odnotowano 3 przypadki boreliozy, dane zebrał jedynie Pan Adam Wróbel z sanepidu.',
      'W gminie odnotowano 3 przypadki boreliozy, dane zebrał jedynie Pan [IMIĘ I NAZWISKO] z sanepidu.',
    ],
    [
      'W gminie odnotowano 3 przypadki boreliozy, w tym jeden u Pana Adama Wróbla.',
      'W gminie odnotowano 3 przypadki [DANE O ZDROWIU], w tym jeden u Pana [IMIĘ I NAZWISKO].',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 2): zbiorczość wyniku trzeźwości tylko ze znakiem
// grupy badanych (bez „najwyższy wynik”, „łącznie”), parametr urządzenia tylko tuż przed wartością; rola w kolumnie
// uwag bez kolumny funkcji tylko jako etykieta z dwukropkiem; zdanie-reguła bez osoby, daty i wartości pomiaru;
// sprawca zgłoszenia („przez”, „zgłaszał tylko lekarz X”) to nie członek statystyki.
test('zdrowie: kontrola poprawek przeglądu v0.50.0, runda naprawy 2 (trzeźwość, uwagi, reguła, statystyka)', () => {
  const cases: Array<[string, string]> = [
    [
      'Notatka służbowa. Kierujący pojazdem marki Opel, Jan Nowak, został zatrzymany do kontroli.\nBadanie alkomatem: pierwszy pomiar 0,41 mg/l, drugi pomiar 0,45 mg/l, najwyższy wynik 0,45 mg/l.',
      'Notatka służbowa. Kierujący pojazdem marki Opel, [IMIĘ I NAZWISKO], został zatrzymany do kontroli.\nBadanie alkomatem: pierwszy pomiar [DANE O ZDROWIU], drugi pomiar [DANE O ZDROWIU], najwyższy wynik [DANE O ZDROWIU].',
    ],
    [
      'Pan Jan Nowak został poddany badaniu alkomatem. Najwyższy wynik wyniósł 0,52 mg/l.',
      'Pan [IMIĘ I NAZWISKO] został poddany badaniu alkomatem. Najwyższy wynik wyniósł [DANE O ZDROWIU].',
    ],
    [
      'Badanie alkomatem Alcoblow wykazało u niego 0,6 promila (dokładność urządzenia ±0,02).',
      'Badanie alkomatem Alcoblow wykazało u niego [DANE O ZDROWIU] (dokładność urządzenia ±0,02).',
    ],
    [
      'Zatrzymany. Badanie alkomatem wykazało łącznie 0,7 promila.',
      'Zatrzymany. Badanie alkomatem wykazało łącznie [DANE O ZDROWIU].',
    ],
    [
      'Alkomat Alcoblow ma dokładność 0,01 mg/l.',
      'Alkomat Alcoblow ma dokładność [DANE O ZDROWIU].',
    ],
    [
      'Lp.\tImię i nazwisko\tAdres\tUwagi\n1.\tJan Nowak\tul. Polna 5\tspecjalistyczne usługi opiekuńcze dla osób z zaburzeniami psychicznymi\n2.\tAnna Lis\tul. Leśna 3\tspecjalistyczne leczenie onkologiczne',
      'Lp.\tImię i nazwisko\tAdres\tUwagi\n1.\t[IMIĘ I NAZWISKO]\t[ADRES]\t[DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\t[ADRES]\t[DANE O ZDROWIU]',
    ],
    [
      '| Lp. | Pacjent | Uwagi |\n|---|---|---|\n| 1 | Jan Nowak | specjalistyczne leczenie onkologiczne |',
      '| Lp. | Pacjent | Uwagi |\n|---|---|---|\n| 1 | [IMIĘ I NAZWISKO] | [DANE O ZDROWIU] |',
    ],
    [
      'Lp.\tImię i nazwisko\tUwagi\n1.\tJan Nowak\tzajęcia terapeutyczne dla osób z depresją',
      'Lp.\tImię i nazwisko\tUwagi\n1.\t[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\tradny\trealizuje leczenie odwykowe\n2.\tAnna Lis\tsołtys\tbrak',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\tradny\t[DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\tsołtys\tbrak',
    ],
    [
      'W dniu 3 marca zatrzymano Pana Jana Nowaka. Kierowca, który miał 1,2 promila alkoholu w wydychanym powietrzu, traci prawo jazdy na 3 lata.',
      'W dniu 3 marca zatrzymano Pana [IMIĘ I NAZWISKO]. Kierowca, który miał [DANE O ZDROWIU] alkoholu w wydychanym powietrzu, traci prawo jazdy na 3 lata.',
    ],
    [
      'Pacjent, który przerwał leczenie odwykowe, traci miejsce w kolejce – dotyczy to Pana Jana Nowaka.',
      'Pacjent, który przerwał [DANE O ZDROWIU], traci miejsce w kolejce – dotyczy to Pana [IMIĘ I NAZWISKO].',
    ],
    [
      'Pacjent, który przerwał leczenie odwykowe (Pan Jan Nowak), traci miejsce w kolejce.',
      'Pacjent, który przerwał [DANE O ZDROWIU] (Pan [IMIĘ I NAZWISKO]), traci miejsce w kolejce.',
    ],
    [
      'Pracownik, który w dniu 5 maja był w stanie nietrzeźwości, zostaje odsunięty od pracy.',
      'Pracownik, który w dniu 5 maja był [DANE O ZDROWIU], zostaje odsunięty od pracy.',
    ],
    [
      'Pracownik, który 12.03.2024 był w stanie nietrzeźwości, zostaje odsunięty od pracy.',
      'Pracownik, który 12.03.2024 był [DANE O ZDROWIU], zostaje odsunięty od pracy.',
    ],
    [
      'Pracownik, który był w stanie nietrzeźwości, zostaje odsunięty od pracy.',
      'Pracownik, który był w stanie nietrzeźwości, zostaje odsunięty od pracy.',
    ],
    [
      'W 2024 r. przypadki boreliozy zgłaszał tylko lekarz Jan Nowak z przychodni w Lipnie.',
      'W 2024 r. przypadki boreliozy zgłaszał tylko lekarz [IMIĘ I NAZWISKO] z przychodni w Lipnie.',
    ],
    [
      'W 2024 r. odnotowano 12 przypadków boreliozy, w tym zgłoszonych przez Pana Jana Nowaka z sanepidu 5.',
      'W 2024 r. odnotowano 12 przypadków boreliozy, w tym zgłoszonych przez Pana [IMIĘ I NAZWISKO] z sanepidu 5.',
    ],
    [
      'W 2024 r. odnotowano 12 przypadków gruźlicy, w tym przez Pana Jana Nowaka zgłoszono 5.',
      'W 2024 r. odnotowano 12 przypadków gruźlicy, w tym przez Pana [IMIĘ I NAZWISKO] zgłoszono 5.',
    ],
    [
      'W 2024 r. odnotowano 12 przypadków gruźlicy, w tym zgłoszonych u Pana Jana Nowaka.',
      'W 2024 r. odnotowano 12 przypadków [DANE O ZDROWIU], w tym zgłoszonych u Pana [IMIĘ I NAZWISKO].',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 3): znak grupy badanych trzeźwości tylko
// z liczebnikiem i rzeczownikiem grupy (gołe „przebadano” i „wobec wszystkich kierujących” nie) i bez osoby
// także w zdaniu obok; wyraz roli w uwagach odsłania człon tylko bez zwrotu o stanie osoby („mimo”, „w trakcie”,
// myślnik, drugi dwukropek); „prowadzący:” i „koordynator:” tylko w wykazie z kolumną funkcji.
test('zdrowie: kontrola poprawek przeglądu v0.50.0, runda naprawy 3 (grupa badanych, rola w uwagach)', () => {
  const cases: Array<[string, string]> = [
    [
      'Kierujący Jan Nowak został zatrzymany do kontroli. Przebadano alkomatem kierującego i pasażera, kierujący miał 0,61 mg/l.',
      'Kierujący [IMIĘ I NAZWISKO] został zatrzymany do kontroli. Przebadano alkomatem kierującego i pasażera, kierujący miał [DANE O ZDROWIU].',
    ],
    [
      'Kierujący Jan Nowak został zatrzymany. Badanie alkomatem wykazało 0,61 mg/l, przebadano również pasażera.',
      'Kierujący [IMIĘ I NAZWISKO] został zatrzymany. Badanie alkomatem wykazało [DANE O ZDROWIU], przebadano również pasażera.',
    ],
    [
      'Pan Jan Nowak został zatrzymany. Kontrolę przeprowadzono wobec wszystkich kierujących, badanie alkomatem wykazało 0,61 mg/l.',
      'Pan [IMIĘ I NAZWISKO] został zatrzymany. Kontrolę przeprowadzono wobec wszystkich kierujących, badanie alkomatem wykazało [DANE O ZDROWIU].',
    ],
    [
      'Kierujący Jan Nowak został zatrzymany. Badanie alkomatem wykazało 0,61 mg/l, u dwóch z nich wynik był ujemny.',
      'Kierujący [IMIĘ I NAZWISKO] został zatrzymany. Badanie alkomatem wykazało [DANE O ZDROWIU], u dwóch z nich wynik był ujemny.',
    ],
    [
      'Kontrolę przeprowadzono wobec wszystkich kierujących, badanie alkomatem wykazało 0,61 mg/l.',
      'Kontrolę przeprowadzono wobec wszystkich kierujących, badanie alkomatem wykazało [DANE O ZDROWIU].',
    ],
    [
      'Podczas akcji przebadano 300 kierowców, najwyższy wynik to 1,2 promila alkoholu w wydychanym powietrzu.',
      'Podczas akcji przebadano 300 kierowców, najwyższy wynik to [DANE O ZDROWIU] alkoholu w wydychanym powietrzu.',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\tnauczyciel\twarsztaty prowadzi mimo leczenia psychiatrycznego\n2.\tEwa Kot\tpedagog\tprowadzi zajęcia mimo depresji\n3.\tAnna Lis\tsprzątaczka\ttemat do wyjaśnienia: alkoholizm\n4.\tJan Kot\topiekun\tspecjalista w trakcie leczenia onkologicznego',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\tnauczyciel\t[DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\tpedagog\t[DANE O ZDROWIU]\n3.\t[IMIĘ I NAZWISKO]\tsprzątaczka\t[DANE O ZDROWIU]\n4.\t[IMIĘ I NAZWISKO]\topiekun\t[DANE O ZDROWIU]',
    ],
    [
      'Lp.\tImię i nazwisko\tAdres\tUwagi\n1.\tJan Nowak\tul. Polna 5\tprowadzący: dr Lis – leczenie odwykowe\n2.\tAnna Lis\tul. Leśna 3\tkoordynator: leczenie w poradni zdrowia psychicznego',
      'Lp.\tImię i nazwisko\tAdres\tUwagi\n1.\t[IMIĘ I NAZWISKO]\t[ADRES]\t[DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\t[ADRES]\t[DANE O ZDROWIU]',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\tpsycholog\tprowadzący: dr Lis – leczenie odwykowe',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\tpsycholog\t[DANE O ZDROWIU]',
    ],
    [
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\tJan Nowak\twykładowca\ttemat: profilaktyka cukrzycy\n2.\tAnna Lis\tterapeuta\tprowadząca: warsztaty o depresji',
      'Lp.\tImię i nazwisko\tFunkcja\tUwagi\n1.\t[IMIĘ I NAZWISKO]\twykładowca\t[DANE O ZDROWIU]\n2.\t[IMIĘ I NAZWISKO]\tterapeuta\t[DANE O ZDROWIU]',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Klaster tabel (przegląd v0.50.0, 2026-12-08): kolumna rozpoznania i stopnia niepełnosprawności jak
// w tabeli Markdown także z TAB-em, średnikiem i kolumnami wyrównanymi spacjami.
test('zdrowie: kolumna rozpoznania i stopnia w tabeli z TAB-em, CSV i kolumnach wyrównanych', () => {
  const cases: Array<[string, string]> = [
    [
      'Nazwisko i imię\tDiagnoza\tStopień niepełnosprawności\nKowalska Ewa\tF20.0\tznaczny',
      'Nazwisko i imię\tDiagnoza\tStopień niepełnosprawności\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\t[DANE O ZDROWIU]',
    ],
    [
      'Nazwisko i imię;Diagnoza;Stopień niepełnosprawności\nKowalska Ewa;F20.0;znaczny',
      'Nazwisko i imię;Diagnoza;Stopień niepełnosprawności\n[IMIĘ I NAZWISKO];[DANE O ZDROWIU];[DANE O ZDROWIU]',
    ],
    [
      'Nazwisko i imię      Diagnoza     Stopień niepełnosprawności\nKowalska Ewa         F20.0        znaczny',
      'Nazwisko i imię      Diagnoza     Stopień niepełnosprawności\n[IMIĘ I NAZWISKO]         [DANE O ZDROWIU]        [DANE O ZDROWIU]',
    ],
    [
      'Nazwisko i imię\tRozpoznanie\nKowalska Ewa\tschizofrenia paranoidalna',
      'Nazwisko i imię\tRozpoznanie\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]',
    ],
    // krótki nagłówek „Stopień” albo „Orzeczenie” obok rozpoznania w wierszu: stopień też zakryty
    [
      'Imię i nazwisko\tRozpoznanie\tStopień\nJan Kowalski\tschizofrenia\tznaczny\nAnna Nowak\tcukrzyca\tumiarkowany',
      'Imię i nazwisko\tRozpoznanie\tStopień\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\t[DANE O ZDROWIU]\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\t[DANE O ZDROWIU]',
    ],
    [
      'Pacjent\tRozpoznanie\tOrzeczenie\nJan Kowalski\tschizofrenia\tznaczny stopień niepełnosprawności\nAnna Nowak\tdepresja\tumiarkowany stopień',
      'Pacjent\tRozpoznanie\tOrzeczenie\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\t[DANE O ZDROWIU]\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\t[DANE O ZDROWIU]',
    ],
    [
      'Imię i nazwisko    Rozpoznanie         Stopień\nJan Kowalski       schizofrenia        znaczny',
      'Imię i nazwisko    Rozpoznanie         Stopień\n[IMIĘ I NAZWISKO]       [DANE O ZDROWIU]        [DANE O ZDROWIU]',
    ],
    [
      '| Imię i nazwisko | Rozpoznanie | Stopień |\n|---|---|---|\n| Jan Kowalski | schizofrenia | znaczny |',
      '| Imię i nazwisko | Rozpoznanie | Stopień |\n|---|---|---|\n| [IMIĘ I NAZWISKO] | [DANE O ZDROWIU] | [DANE O ZDROWIU] |',
    ],
    // bez rozpoznania w wierszu „Stopień” to nie stopień niepełnosprawności
    [
      'Imię i nazwisko\tStanowisko\tStopień\nJan Kowalski\tpolicjant\tznaczny',
      'Imię i nazwisko\tStanowisko\tStopień\n[IMIĘ I NAZWISKO]\tpolicjant\tznaczny',
    ],
    [
      'Imię i nazwisko\tRozpoznanie\tStopień\nJan Kowalski\twniosek uwzględniony\tznaczny',
      'Imię i nazwisko\tRozpoznanie\tStopień\n[IMIĘ I NAZWISKO]\twniosek uwzględniony\tznaczny',
    ],
    // maska w kolumnie nie wchodzi w sąsiednią kolumnę
    [
      'Nazwisko i imię\tDiagnoza\tUwagi\nKowalska Ewa\tF20.0\tznaczny',
      'Nazwisko i imię\tDiagnoza\tUwagi\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\tznaczny',
    ],
    // treść spoza zdrowia pod tym samym nagłówkiem zostaje
    [
      'Nazwisko i imię\tDiagnoza\nKowalska Ewa\tdiagnoza potrzeb szkoleniowych',
      'Nazwisko i imię\tDiagnoza\n[IMIĘ I NAZWISKO]\tdiagnoza potrzeb szkoleniowych',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola klastra tabel, runda 2: tabela kończy się na wierszu innego kształtu, a podwójna spacja
// w prozie nie jest granicą kolumny.
test('zdrowie: wiersz pod tabelą z TAB-em i CSV wraca do nagłówków pól; podwójna spacja w prozie', () => {
  const cases: Array<[string, string]> = [
    [
      'Imię i nazwisko\tRozpoznanie\nJan Kowalski\tcukrzyca\nLeki: sertralina 50 mg, kwetiapina 25 mg na noc',
      'Imię i nazwisko\tRozpoznanie\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\nLeki: [DANE O ZDROWIU]',
    ],
    [
      'Uczestnik;Stopień niepełnosprawności;Przyczyna\nJan Kowalski;znaczny;05-R\nRozpoznanie:\nzaburzenia lękowe uogólnione, bezsenność przewlekła',
      'Uczestnik;Stopień niepełnosprawności;Przyczyna\n[IMIĘ I NAZWISKO];[DANE O ZDROWIU];05-R\nRozpoznanie:\n[DANE O ZDROWIU]',
    ],
    [
      'Imię i nazwisko\tRozpoznanie\nJan Kowalski\tcukrzyca\nDiagnoza: schizofrenia paranoidalna, epizody dysocjacyjne',
      'Imię i nazwisko\tRozpoznanie\n[IMIĘ I NAZWISKO]\t[DANE O ZDROWIU]\nDiagnoza: [DANE O ZDROWIU]',
    ],
    [
      'Pan Jan Kowalski jest leczony z powodu udaru mózgu  niedokrwiennego z niedowładem prawostronnym.',
      'Pan [IMIĘ I NAZWISKO] jest [DANE O ZDROWIU] z powodu [DANE O ZDROWIU].',
    ],
    [
      'Pan Jan Kowalski jest leczony z powodu astmy oskrzelowej  ciężkiej.',
      'Pan [IMIĘ I NAZWISKO] jest [DANE O ZDROWIU] z powodu [DANE O ZDROWIU].',
    ],
    [
      'Pacjentka Anna Nowak leczona z powodu raka piersi  lewej, po mastektomii.',
      'Pacjentka [IMIĘ I NAZWISKO] leczona z powodu [DANE O ZDROWIU], [DANE O ZDROWIU].',
    ],
    // w tabeli wyrównanej spacjami dalej granica kolumny
    [
      'Nazwisko i imię  Diagnoza     Uwagi\nKowalska Ewa     F20.0        znaczny',
      'Nazwisko i imię  Diagnoza     Uwagi\n[IMIĘ I NAZWISKO]     [DANE O ZDROWIU]        znaczny',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Osoba w przypadku zależnym obok wyrazu na „d” i po wyrazie zaczynającym się jak skrót adresu lub patrona:
// zgubiony ukośnik robił z cyfry literę „d”, a „im” i „os” z dowolną końcówką łapały „imieniu” i „osoby”.
test('zdrowie: osoba po „od”, „nad”, „w imieniu”, „osoby” i przed wyrazem na „d”', () => {
  const O = '[IMIĘ I NAZWISKO]';
  const zakryte: Array<[string, string]> = [
    [
      'Wniosek od Jana Nowaka, u którego rozpoznano schizofrenię.',
      `Wniosek od ${O}, u którego rozpoznano ${Z}.`,
    ],
    [
      'U Krystyny Pawlik dnia 12 maja 2026 r. stwierdzono depresję.',
      `U ${O} dnia 12 maja 2026 r. stwierdzono ${Z}.`,
    ],
    ['U Tomasza Zielińskiego doszło do udaru mózgu.', `U ${O} doszło do ${Z}.`],
    ['U Zosi dziś stwierdzono padaczkę.', `U Zosi dziś stwierdzono ${Z}.`],
    [
      'Opieka nad Krystyną Pawlik z powodu padaczki trwa od maja.',
      `Opieka nad ${O} z powodu ${Z} trwa od maja.`,
    ],
    [
      'Pełnomocnik działa w imieniu Anny Nowak, u której stwierdzono depresję.',
      `Pełnomocnik działa w imieniu ${O}, u której stwierdzono ${Z}.`,
    ],
    [
      'Działając imieniem Anny Nowak, u której stwierdzono depresję, wnoszę o zwolnienie z opłat.',
      `Działając imieniem ${O}, u której stwierdzono ${Z}, wnoszę o zwolnienie z opłat.`,
    ],
    [
      'Wniosek dotyczy osoby Jana Nowaka, u którego rozpoznano schizofrenię.',
      `Wniosek dotyczy osoby ${O}, u którego rozpoznano ${Z}.`,
    ],
    [
      'Wobec osoby Krystyny Pawlik orzeczono niepełnosprawność z powodu padaczki.',
      `Wobec osoby ${O} ${Z} z powodu ${Z}.`,
    ],
    [
      'Przyznano świadczenie Annie Nowak z powodu padaczki.',
      `Przyznano świadczenie ${O} z powodu ${Z}.`,
    ],
    [
      'Na podstawie decyzji, Annie Nowak przyznano zasiłek z powodu padaczki.',
      `Na podstawie decyzji, ${O} przyznano zasiłek z powodu ${Z}.`,
    ],
  ];
  for (const [t, want] of zakryte) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
  // liczba po imieniu nie odsłania rozpoznania (samo przywrócenie ukośnika robiło tu nowy wyciek)
  expect(redactPII('U Zosi 12 maja stwierdzono padaczkę.').redacted).toBe(
    `U Zosi 12 maja stwierdzono ${Z}.`,
  );
  // adres, patron, miejsce, autor polecenia i nazwa placówki: choroba nie dotyczy tej osoby
  for (const t of [
    'W przychodni przy alei Marii Konopnickiej stwierdzono grypę.',
    'Na osiedlu Jana Nowaka stwierdzono grypę.',
    'Na placu Jana Nowaka stwierdzono grypę.',
    'W szkole imienia Anny Nowak stwierdzono grypę.',
    'W dniu imienin Anny Nowak stwierdzono grypę.',
    'W domu świętego Jana stwierdzono grypę.',
    'W domu błogosławionego Jana stwierdzono grypę.',
    'W hospicjum księdza Jana Nowaka stwierdzono grypę.',
    'W świetlicy Anny Nowak stwierdzono grypę.',
    'W gospodarstwie pod Kazimierzem stwierdzono grypę.',
    'Zakład Anny Nowak zamknięto z powodu grypy.',
    'Przegląd Anny Nowak dotyczy leczenia depresji.',
    'Na plakacie Jana Nowaka opisano leczenie depresji.',
    'Z polecenia Anny Nowak stwierdzono grypę.',
    'Z upoważnienia Anny Nowak wydano orzeczenie o padaczce.',
    'W imieniu Anny Nowak zapraszam na szkolenie o depresji.',
    'Pismo od Jana Nowaka w sprawie programu profilaktyki depresji przekazano do wydziału zdrowia.',
  ])
    expect(redactPII(t).redacted, t).not.toContain(Z);
});
