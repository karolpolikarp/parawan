// Zapis „Imię X. Nazwisko” (inicjał drugiego imienia) daje jedną maskę osoby. Wcześniej „Jan K. Nowak”
// zostawiał jawne imię („Jan [IMIĘ I NAZWISKO]”), bo nazwisko zakrywał przebieg samodzielnego nazwiska,
// a inicjał szedł do maski dopiero w finalizePersons, już po domknięciu imienia. „Annie M. NOWAK”
// zostawiało jawne nazwisko („[IMIĘ I NAZWISKO]. NOWAK”), bo przebieg imienia z inicjałem nazwiska brał
// „Annie M.” za całą osobę. Kluczem pseudonimu jest nazwisko.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const P = { pseudonyms: true } as const;
const red = (t: string): string => redactPII(t).redacted;
const pseudo = (t: string): string => redactPII(t, P).redacted;

// K1: nazwisko ze słownika albo z morfologii, imię w dowolnym przypadku, też za tytułem i etykietą.
const K1: [string, string][] = [
  ['Jan K. Nowak złożył wniosek.', '[IMIĘ I NAZWISKO] złożył wniosek.'],
  ['Wniosek złożyła Anna M. Kowalska.', 'Wniosek złożyła [IMIĘ I NAZWISKO].'],
  ['dr Jan K. Nowak złożył wniosek.', 'dr [IMIĘ I NAZWISKO] złożył wniosek.'],
  ['Wniosek Jana K. Nowaka rozpatrzono.', 'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.'],
  ['Rozmawiałem z Janem K. Nowakiem.', 'Rozmawiałem z [IMIĘ I NAZWISKO].'],
  ['Anna M. Kowalska-Nowak złożyła wniosek.', '[IMIĘ I NAZWISKO] złożyła wniosek.'],
  ['Jan Kazimierz K. Nowak', '[IMIĘ I NAZWISKO]'],
  ['Kopia: Ewa K. Nowak', 'Kopia: [IMIĘ I NAZWISKO]'],
  ['Anna Maria Zofia K. Nowak złożyła wniosek.', '[IMIĘ I NAZWISKO] złożyła wniosek.'],
  [
    'W posiedzeniu udział wzięli: Piotr S. Wiśniewski, Ewa K. Zielińska i Marek T. Lewandowski.',
    'W posiedzeniu udział wzięli: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO].',
  ],
];
// K2: nazwisko wersalikami albo złożenie z homografem, których nie widzą przebiegi samodzielnego nazwiska.
const K2: [string, string][] = [
  ['Przyznano Annie M. NOWAK zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
  ['Anna M. NOWAK złożyła wniosek.', '[IMIĘ I NAZWISKO] złożyła wniosek.'],
  ['Ewa K. Wilk-Nowak złożyła wniosek.', '[IMIĘ I NAZWISKO] złożyła wniosek.'],
  ['Odwołanie wniósł Grzegorz Z. WOJCIECHOWSKI-KRAWCZYK.', 'Odwołanie wniósł [IMIĘ I NAZWISKO].'],
];
// K3: wyzwalacz „Pan/Pani” brał samo imię jako osobną osobę (dwie maski, dwa pseudonimy).
const K3: [string, string, string][] = [
  [
    'Pan Jan K. Nowak złożył wniosek.',
    'Pan [IMIĘ I NAZWISKO] złożył wniosek.',
    'Pan [OSOBA-A] złożył wniosek.',
  ],
  [
    'Pani Anna M. Kowalska złożyła wniosek.',
    'Pani [IMIĘ I NAZWISKO] złożyła wniosek.',
    'Pani [OSOBA-A] złożyła wniosek.',
  ],
  [
    'Postępowanie wszczęto na wniosek Pana Tomasza R. Kamińskiego.',
    'Postępowanie wszczęto na wniosek Pana [IMIĘ I NAZWISKO].',
    'Postępowanie wszczęto na wniosek Pana [OSOBA-A].',
  ],
  [
    'Pan Dyrektor Jan K. Nowak złożył wniosek.',
    'Pan Dyrektor [IMIĘ I NAZWISKO] złożył wniosek.',
    'Pan Dyrektor [OSOBA-A] złożył wniosek.',
  ],
  [
    'Pani Anna M. NOWAK złożyła wniosek.',
    'Pani [IMIĘ I NAZWISKO] złożyła wniosek.',
    'Pani [OSOBA-A] złożyła wniosek.',
  ],
  [
    'Szanowny Panie Janie K. Nowak, sprawa jest w toku.',
    'Szanowny Panie [IMIĘ I NAZWISKO], sprawa jest w toku.',
    'Szanowny Panie [OSOBA-A], sprawa jest w toku.',
  ],
];
// K4 i klucz z nazwiska: ta sama osoba z inicjałem i bez niego dostaje ten sam pseudonim.
const K4: [string, string][] = [
  [
    'Jan K. Nowak złożył wniosek. Jan Nowak potwierdził.',
    '[OSOBA-A] złożył wniosek. [OSOBA-A] potwierdził.',
  ],
  [
    'Przyznano Annie M. NOWAK zasiłek. Anna Nowak podziękowała.',
    'Przyznano [OSOBA-A] zasiłek. [OSOBA-A] podziękowała.',
  ],
  [
    'Pan Jan K. Nowak złożył wniosek. Pan Nowak potwierdził.',
    'Pan [OSOBA-A] złożył wniosek. Pan [OSOBA-A] potwierdził.',
  ],
  [
    'Ewa K. Wilk-Nowak złożyła wniosek. Ewa Wilk-Nowak potwierdziła.',
    '[OSOBA-A] złożyła wniosek. [OSOBA-A] potwierdziła.',
  ],
];
// K5: pułapki, wynik jak przed zmianą.
const K5: [string, string][] = [
  ['A. Jan Kowalski złożył wniosek.', 'A. [IMIĘ I NAZWISKO] złożył wniosek.'],
  ['Szanowny P. Jan Kowalski', 'Szanowny P. [IMIĘ I NAZWISKO]'],
  ['Firma Kowalski Sp. J. z siedzibą', 'Firma [IMIĘ I NAZWISKO] Sp. J. z siedzibą'],
  ['Budmax Sp. K. Jan Kowalski', 'Budmax Sp. K. [IMIĘ I NAZWISKO]'],
  ['Mieszkam przy ul. Jana K. Nowaka 5.', 'Mieszkam przy [ADRES].'],
  ['Pomnik Jana P. II stoi.', 'Pomnik Jana P. II stoi.'],
  ['Kurator R. Hyrc potwierdził', 'Kurator R. Hyrc potwierdził'],
  [
    'Szkoła im. A. Mickiewicza. A. Wnioski stron. B. Uzasadnienie.',
    'Szkoła im. A. Mickiewicza. A. Wnioski stron. B. Uzasadnienie.',
  ],
  // wyraz za inicjałem to początek następnego zdania, nie nazwisko
  ['Pan Jan K. Następnie wyszedł z sali.', 'Pan [IMIĘ I NAZWISKO]. Następnie wyszedł z sali.'],
  [
    'Pani Anna M. Dyrektor szkoły nie wyraziła zgody.',
    'Pani [IMIĘ I NAZWISKO]. Dyrektor szkoły nie wyraziła zgody.',
  ],
  // wyraz wersalikami za inicjałem, który nie jest nazwiskiem
  ['Pani Anna M. NIGDY nie otrzymała pisma.', 'Pani [IMIĘ I NAZWISKO]. NIGDY nie otrzymała pisma.'],
  ['Uczeń Kacper W. ODWOŁANIE złożył.', 'Uczeń [IMIĘ I NAZWISKO]. ODWOŁANIE złożył.'],
  // liczba przed imieniem-rzeczownikiem to data, „Maja” zostaje
  [
    'Na uroczystości 3 Maja K. Nowak wygłosił przemówienie.',
    'Na uroczystości 3 Maja [IMIĘ I NAZWISKO] wygłosił przemówienie.',
  ],
  // patron ulicy i obiektu z inicjałem: imię nie dochodzi do maski nazwiska (jak przed zmianą)
  ['Mieszka przy ul. Jana K. Nowaka.', 'Mieszka przy ul. Jana [IMIĘ I NAZWISKO].'],
  // litera kończąca zdanie przed osobą zostaje (idempotencja.test.ts, pismo s5_szkola-zdrowie_02)
  [
    'Dyżur pełniła Paulina Rogala. Nauczycielki nie było na klatce B. P. Rogala potwierdziła, że zeszła.',
    'Dyżur pełniła [IMIĘ I NAZWISKO]. Nauczycielki nie było na klatce B. [IMIĘ I NAZWISKO] potwierdziła, że zeszła.',
  ],
  ['John F. Kennedy przyjechał.', 'John F. Kennedy przyjechał.'],
];

describe('osoba z inicjałem drugiego imienia', () => {
  test.each(K1)('K1: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test.each(K2)('K2: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test.each(K3)('K3: %s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(K4)('K4: %s', (input, expectedPseudo) => {
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(K5)('K5 (pułapka): %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });

  // „3 Maja [..]” w drugim przebiegu też zostaje: domknięcie imienia przed maską zna datę także bez
  // inicjału, gdy ten sam zapis stał już w wejściu (wcześniej ten przypadek był tu wyłączony
  // z idempotencji).
  test('idempotencja K1–K5 w obu trybach', () => {
    const inputs = [...K1, ...K2, ...K3, ...K4, ...K5].map((c) => c[0]);
    const bad: string[] = [];
    for (const t of inputs) {
      const once = red(t);
      if (red(once) !== once) bad.push(`zwykły: ${t}`);
      const onceP = pseudo(t);
      if (pseudo(onceP) !== onceP) bad.push(`pseudonimy: ${t}`);
    }
    expect(bad).toEqual([]);
  });

  test('pseudonimy: każda osoba z inicjałem dostaje osobną etykietę', () => {
    expect(pseudo('Wniosek podpisali Jan K. Nowak oraz Piotr S. Wiśniewski.')).toBe(
      'Wniosek podpisali [OSOBA-A] oraz [OSOBA-B].',
    );
  });
});

// Poprawki po kontroli adwersarialnej. Każdy przypadek: [wejście, tryb zwykły, pseudonimy].
// P1: osoba z inicjałem ma maskę, zanim biegną przebiegi zakotwiczone na masce osoby (nazwisko
// panieńskie, rodzice, pokrewieństwo). Wcześniej zakrywał je dopiero drugi przebieg na wyniku.
const P1: [string, string, string][] = [
  [
    'Anna M. NOWAK z d. KOWALSKA złożyła wniosek.',
    '[IMIĘ I NAZWISKO] z d. [IMIĘ I NAZWISKO] złożyła wniosek.',
    '[OSOBA-A] z d. [OSOBA-B] złożyła wniosek.',
  ],
  [
    'Ewa K. Wilk-Nowak z d. Sikora złożyła wniosek.',
    '[IMIĘ I NAZWISKO] z d. [IMIĘ I NAZWISKO] złożyła wniosek.',
    '[OSOBA-A] z d. [OSOBA-B] złożyła wniosek.',
  ],
  [
    'Przyznano Annie M. KOWALSKIEJ (z domu NOWAK) zasiłek.',
    'Przyznano [IMIĘ I NAZWISKO] (z domu [IMIĘ I NAZWISKO]) zasiłek.',
    'Przyznano [OSOBA-A] (z domu [OSOBA-B]) zasiłek.',
  ],
  [
    'Wnioskodawczyni: Anna M. NOWAK, c. Jana i Marii, zam. w Radomiu.',
    'Wnioskodawczyni: [IMIĘ I NAZWISKO], c. [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], zam. w [MIEJSCOWOŚĆ].',
    'Wnioskodawczyni: [OSOBA-A], c. [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], zam. w [MIEJSCOWOŚĆ].',
  ],
  [
    'Jan K. NOWAK s. Piotra i Anny, ur. 12.03.1985 r.',
    '[IMIĘ I NAZWISKO] s. [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], ur. [DATA-URODZENIA] r.',
    '[OSOBA-A] s. [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], ur. [DATA-URODZENIA] r.',
  ],
];
// Analogi bez inicjału: wynik osoby z inicjałem jest taki sam.
const P1_ANALOG: [string, string][] = [
  ['Anna M. NOWAK z d. KOWALSKA złożyła wniosek.', 'Anna NOWAK z d. KOWALSKA złożyła wniosek.'],
  [
    'Wnioskodawczyni: Anna M. NOWAK, c. Jana i Marii, zam. w Radomiu.',
    'Wnioskodawczyni: Anna NOWAK, c. Jana i Marii, zam. w Radomiu.',
  ],
];
// P2: imię, które jest też wyrazem pospolitym (Marka, Ani, Witka, Arka, Dance), z inicjałem i nazwiskiem
// wersalikami: każdy człon nazwiska musi być w słowniku.
const P2: [string, string, string][] = [
  [
    'Wezwano Marka K. NOWAKA do złożenia wyjaśnień.',
    'Wezwano [IMIĘ I NAZWISKO] do złożenia wyjaśnień.',
    'Wezwano [OSOBA-A] do złożenia wyjaśnień.',
  ],
  [
    'Wniosek Marka T. KOWALSKIEGO rozpatrzono.',
    'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.',
    'Wniosek [OSOBA-A] rozpatrzono.',
  ],
  [
    'Zasiłek przyznano Ani M. NOWAK w pełnej wysokości.',
    'Zasiłek przyznano [IMIĘ I NAZWISKO] w pełnej wysokości.',
    'Zasiłek przyznano [OSOBA-A] w pełnej wysokości.',
  ],
  [
    'Wniosek Witka K. NOWAKA rozpatrzono.',
    'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.',
    'Wniosek [OSOBA-A] rozpatrzono.',
  ],
  [
    'Wniosek Arka K. NOWAKA rozpatrzono.',
    'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.',
    'Wniosek [OSOBA-A] rozpatrzono.',
  ],
  [
    'Pismo doręczono Dance K. NOWAK osobiście.',
    'Pismo doręczono [IMIĘ I NAZWISKO] osobiście.',
    'Pismo doręczono [OSOBA-A] osobiście.',
  ],
  [
    'Wniosek Marka K. NOWAKA rozpatrzono. Marek Nowak podziękował.',
    'Wniosek [IMIĘ I NAZWISKO] rozpatrzono. [IMIĘ I NAZWISKO] podziękował.',
    'Wniosek [OSOBA-A] rozpatrzono. [OSOBA-A] podziękował.',
  ],
];
// P3: wyraz pokrewieństwa przed osobą z inicjałem: jedna maska zamiast dwóch.
const P3: [string, string, string][] = [
  [
    'Na rozprawę stawił się syn Jan K. Nowak.',
    'Na rozprawę stawił się syn [IMIĘ I NAZWISKO].',
    'Na rozprawę stawił się syn [OSOBA-A].',
  ],
  [
    'Ze szkoły odebrała go babcia Helena W. Wiśniewska.',
    'Ze szkoły odebrała go babcia [IMIĘ I NAZWISKO].',
    'Ze szkoły odebrała go babcia [OSOBA-A].',
  ],
  [
    'Brat Piotr S. Wiśniewski nie utrzymuje kontaktu z rodziną.',
    'Brat [IMIĘ I NAZWISKO] nie utrzymuje kontaktu z rodziną.',
    'Brat [OSOBA-A] nie utrzymuje kontaktu z rodziną.',
  ],
  [
    'Wniosek złożyła jego żona Anna M. Kowalska.',
    'Wniosek złożyła jego żona [IMIĘ I NAZWISKO].',
    'Wniosek złożyła jego żona [OSOBA-A].',
  ],
  [
    'Dane matki: Anna M. Kowalczyk z d. Nowak',
    'Dane matki: [IMIĘ I NAZWISKO] z d. [IMIĘ I NAZWISKO]',
    'Dane matki: [OSOBA-A] z d. [OSOBA-B]',
  ],
  [
    'Na rozprawę stawił się syn Jan K. Nowak. Jan Nowak oświadczył, że nie zna sprawy.',
    'Na rozprawę stawił się syn [IMIĘ I NAZWISKO]. [IMIĘ I NAZWISKO] oświadczył, że nie zna sprawy.',
    'Na rozprawę stawił się syn [OSOBA-A]. [OSOBA-A] oświadczył, że nie zna sprawy.',
  ],
];
// P4: „Pan/Pani” z imieniem spoza listy imion wyzwalacza.
const P4: [string, string, string][] = [
  [
    'Według sąsiadki, Pani Eleonory B. Wierzbickiej, syn nie pomaga.',
    'Według sąsiadki, Pani [IMIĘ I NAZWISKO], syn nie pomaga.',
    'Według sąsiadki, Pani [OSOBA-A], syn nie pomaga.',
  ],
  [
    'Pani Eleonora B. Wierzbicka złożyła wniosek.',
    'Pani [IMIĘ I NAZWISKO] złożyła wniosek.',
    'Pani [OSOBA-A] złożyła wniosek.',
  ],
];
// P5: imię dwuczłonowe z łącznikiem.
const P5: [string, string, string][] = [
  [
    'Anna-Maria K. Nowak złożyła wniosek.',
    '[IMIĘ I NAZWISKO] złożyła wniosek.',
    '[OSOBA-A] złożyła wniosek.',
  ],
  [
    'Pan Jan-Paweł K. Nowak złożył wniosek.',
    'Pan [IMIĘ I NAZWISKO] złożył wniosek.',
    'Pan [OSOBA-A] złożył wniosek.',
  ],
  [
    'Przyznano Annie-Marii K. NOWAK zasiłek.',
    'Przyznano [IMIĘ I NAZWISKO] zasiłek.',
    'Przyznano [OSOBA-A] zasiłek.',
  ],
  [
    'Wniosek złożyła Anna-Maria K. Nowak. Anna-Maria Nowak potwierdziła.',
    'Wniosek złożyła [IMIĘ I NAZWISKO]. [IMIĘ I NAZWISKO] potwierdziła.',
    'Wniosek złożyła [OSOBA-A]. [OSOBA-A] potwierdziła.',
  ],
];
// P6: pułapki wokół zmienionych warunków; wynik jak w bazie albo, przy literze i dacie przed imieniem,
// jak przed poprawkami (litera z kropką i „3 Maja” zostają poza maską).
const P6: [string, string][] = [
  ['Marka K. FIAT', 'Marka K. FIAT'],
  ['Marka T. VOLVO została wybrana.', 'Marka T. VOLVO została wybrana.'],
  ['Róża K. WIATRÓW', '[IMIĘ I NAZWISKO]. WIATRÓW'],
  ['Wniosek Marka K. WILKA rozpatrzono.', 'Wniosek Marka K. WILKA rozpatrzono.'],
  ['Cena marka A. FIAT wzrosła.', 'Cena marka A. FIAT wzrosła.'],
  ['Mecz Arka G. KORONA zakończył się remisem.', 'Mecz Arka G. KORONA zakończył się remisem.'],
  ['Pani Dyrektor K. Nowak złożyła wniosek.', 'Pani Dyrektor [IMIĘ I NAZWISKO] złożyła wniosek.'],
  [
    'Pani Kierownik B. Wierzbicka złożyła wniosek.',
    'Pani Kierownik [IMIĘ I NAZWISKO] złożyła wniosek.',
  ],
  ['Pan Prezes K. Nowak złożył wniosek.', 'Pan Prezes [IMIĘ I NAZWISKO] złożył wniosek.'],
  ['pkt B. Jan K. Nowak – wnioskodawca', 'pkt B. [IMIĘ I NAZWISKO] – wnioskodawca'],
  ['Załącznik A. Anna M. Kowalska', 'Załącznik A. [IMIĘ I NAZWISKO]'],
  ['na klatce B. Jan K. Nowak mieszka od lat.', 'na klatce B. [IMIĘ I NAZWISKO] mieszka od lat.'],
  [
    'Przy ul. 3 Maja Anna K. Nowak prowadzi sklep.',
    'Przy ul. 3 Maja [IMIĘ I NAZWISKO] prowadzi sklep.',
  ],
  // imię za nazwiskiem w szyku „Nazwisko Imię” to następna osoba
  [
    'Dziecko: Kacper W. Nowak Anna (matka) i Nowak Jan (ojciec).',
    'Dziecko: [IMIĘ I NAZWISKO] [IMIĘ I NAZWISKO] (matka) i [IMIĘ I NAZWISKO] (ojciec).',
  ],
];

describe('osoba z inicjałem: poprawki po kontroli', () => {
  const ALL: [string, string, string][] = [...P1, ...P2, ...P3, ...P4, ...P5];
  test.each(ALL)('%s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(P1_ANALOG)('jak analog bez inicjału: %s', (input, analog) => {
    expect(red(input)).toBe(red(analog));
    expect(pseudo(input)).toBe(pseudo(analog));
  });
  test.each(P6)('pułapka: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test('idempotencja poprawek w obu trybach', () => {
    const bad: string[] = [];
    for (const t of [...ALL.map((c) => c[0]), ...P6.map((c) => c[0])]) {
      const once = red(t);
      if (red(once) !== once) bad.push(`zwykły: ${t}`);
      const onceP = pseudo(t);
      if (pseudo(onceP) !== onceP) bad.push(`pseudonimy: ${t}`);
    }
    expect(bad).toEqual([]);
  });
});

// Runda 2 kontroli. Każdy przypadek: [wejście, tryb zwykły, pseudonimy].
// P7: przymiotnik stanowiska za rolą to nie imię spoza słownika („Pani Dyrektor Finansowa A. Nowak”),
// także w odmianie; zostaje poza maską jak bez inicjału. Imię spoza słownika za rolą dalej należy do
// maski osoby.
const P7: [string, string, string][] = [
  [
    'Pani Pracownik Socjalny A. Nowak przeprowadziła wywiad.',
    'Pani Pracownik Socjalny [IMIĘ I NAZWISKO] przeprowadziła wywiad.',
    'Pani Pracownik Socjalny [OSOBA-A] przeprowadziła wywiad.',
  ],
  [
    'Pani Dyrektor Finansowa A. Nowak podpisała zarządzenie.',
    'Pani Dyrektor Finansowa [IMIĘ I NAZWISKO] podpisała zarządzenie.',
    'Pani Dyrektor Finansowa [OSOBA-A] podpisała zarządzenie.',
  ],
  [
    'Pan Komendant Powiatowy J. Kowalski wydał polecenie.',
    'Pan Komendant Powiatowy [IMIĘ I NAZWISKO] wydał polecenie.',
    'Pan Komendant Powiatowy [OSOBA-A] wydał polecenie.',
  ],
  [
    'Panu Dyrektorowi Finansowemu K. Nowakowi przekazano raport.',
    'Panu Dyrektorowi Finansowemu [IMIĘ I NAZWISKO] przekazano raport.',
    'Panu Dyrektorowi Finansowemu [OSOBA-A] przekazano raport.',
  ],
  [
    'Z Panem Komendantem Powiatowym K. Nowakiem rozmawiano.',
    'Z Panem Komendantem Powiatowym [IMIĘ I NAZWISKO] rozmawiano.',
    'Z Panem Komendantem Powiatowym [OSOBA-A] rozmawiano.',
  ],
  [
    'Pismo do Pani Kurator Społecznej K. Nowak wysłano.',
    'Pismo do Pani Kurator Społecznej [IMIĘ I NAZWISKO] wysłano.',
    'Pismo do Pani Kurator Społecznej [OSOBA-A] wysłano.',
  ],
  [
    'Pani Dyrektor Finansowa A. Nowak podpisała. Pani Nowak potwierdziła.',
    'Pani Dyrektor Finansowa [IMIĘ I NAZWISKO] podpisała. Pani [IMIĘ I NAZWISKO] potwierdziła.',
    'Pani Dyrektor Finansowa [OSOBA-A] podpisała. Pani [OSOBA-A] potwierdziła.',
  ],
  [
    'Pani Dyrektor Eleonora B. Wierzbicka podpisała.',
    'Pani Dyrektor [IMIĘ I NAZWISKO] podpisała.',
    'Pani Dyrektor [OSOBA-A] podpisała.',
  ],
  [
    'Panu Dyrektorowi Eleonorze B. Wierzbickiej przekazano raport.',
    'Panu Dyrektorowi [IMIĘ I NAZWISKO] przekazano raport.',
    'Panu Dyrektorowi [OSOBA-A] przekazano raport.',
  ],
];
// P8: imię-rzeczownik po liczbie (Lp., wyliczenie, sala, kolumna) to imię osoby. Tylko „3 Maja” po
// spacji, kiedy inicjał wchodzi do maski dopiero w finalizePersons, zostaje jak data.
const P8: [string, string, string][] = [
  [
    '1\tWiktoria A.\tWróbel\t80010112345',
    '1\t[IMIĘ I NAZWISKO]\t80010112345',
    '1\t[OSOBA-A]\t80010112345',
  ],
  [
    'Rodzina zastępcza: 1 Wiktoria K. Wróbel, 2 Kalina M. Lis.',
    'Rodzina zastępcza: 1 [IMIĘ I NAZWISKO], 2 [IMIĘ I NAZWISKO].',
    'Rodzina zastępcza: 1 [OSOBA-A], 2 [OSOBA-B].',
  ],
  ['3\tMaja K.\tWilk', '3\t[IMIĘ I NAZWISKO]', '3\t[OSOBA-A]'],
  ['3\tMaja K. Nowak', '3\t[IMIĘ I NAZWISKO]', '3\t[OSOBA-A]'],
  ['Sala nr 3 Wiktoria K. Nowak', 'Sala nr 3 [IMIĘ I NAZWISKO]', 'Sala nr 3 [OSOBA-A]'],
  [
    '1 Wiktoria K. NOWAK złożyła wniosek.',
    '1 [IMIĘ I NAZWISKO] złożyła wniosek.',
    '1 [OSOBA-A] złożyła wniosek.',
  ],
  ['Pokój 3 Maja K. Wilk', 'Pokój 3 [IMIĘ I NAZWISKO]', 'Pokój 3 [OSOBA-A]'],
];
// P9: pułapki wokół zmienionych warunków, wynik jak w bazie.
const P9: [string, string][] = [
  [
    'Pan Wojewoda Mazowiecki K. Nowak przyjechał.',
    'Pan Wojewoda Mazowiecki [IMIĘ I NAZWISKO] przyjechał.',
  ],
  [
    'Pan Wojewoda Kujawsko-Pomorski K. Nowak przyjechał.',
    'Pan Wojewoda Kujawsko-Pomorski [IMIĘ I NAZWISKO] przyjechał.',
  ],
  [
    'Pani Kurator Oświaty K. Nowak wizytowała szkołę.',
    'Pani Kurator Oświaty [IMIĘ I NAZWISKO] wizytowała szkołę.',
  ],
  [
    'Święto 3 Maja K. Nowak uczcił przemówieniem.',
    'Święto 3 Maja [IMIĘ I NAZWISKO] uczcił przemówieniem.',
  ],
  ['Dnia 3 Maja K. Nowak przemawiał.', 'Dnia 3 Maja [IMIĘ I NAZWISKO] przemawiał.'],
  ['Pokój 3 Maja K. Nowak', 'Pokój 3 Maja [IMIĘ I NAZWISKO]'],
];

describe('osoba z inicjałem: poprawki po 2. rundzie kontroli', () => {
  const ALL: [string, string, string][] = [...P7, ...P8];
  test.each(ALL)('%s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(P9)('pułapka: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test('idempotencja w obu trybach', () => {
    const bad: string[] = [];
    for (const t of [...ALL.map((c) => c[0]), ...P9.map((c) => c[0])]) {
      const once = red(t);
      if (red(once) !== once) bad.push(`zwykły: ${t}`);
      const onceP = pseudo(t);
      if (pseudo(onceP) !== onceP) bad.push(`pseudonimy: ${t}`);
    }
    expect(bad).toEqual([]);
  });
});

// Imiona równe zwykłym wyrazom w przypadku zależnym („Mai”, „Nadziei”, „Róży”): cała osoba pod jedną
// maską, z inicjałem drugiego imienia i bez niego. „Mai” i „Nadziei” gubią „j” z tematu, więc słownik
// form ich nie znał i imię zostawało jawne przy masce nazwiska.
describe('imię równe zwykłemu wyrazowi w przypadku zależnym', () => {
  const FORMS = [
    'Mai Maję Mają Nadziei Nadzieję Nadzieją Róży Różę Różą Kaliny Kalinie Kalinę Kaliną',
    'Jagody Jagodzie Jagodę Jagodą Wiktorii Wiktorię Wiktorią Poli Polę Polą Wioli Wiolę Wiolą',
  ].flatMap((l) => l.split(' '));
  test.each(FORMS)('osoba: %s', (form) => {
    const adj = /[ęą]$/.test(form) ? 'Kowalską' : 'Kowalskiej';
    for (const sur of ['Dudek', 'Nowak', adj])
      for (const ini of ['', 'B. ']) {
        const t = `Sprawa małoletniej ${form} ${ini}${sur}, uczennicy.`;
        expect(red(t)).toBe('Sprawa małoletniej [IMIĘ I NAZWISKO], uczennicy.');
        expect(pseudo(t)).toBe('Sprawa małoletniej [OSOBA-A], uczennicy.');
      }
  });
  const MASKED: [string, string][] = [
    [
      'Dotyczy: małoletniej Mai B. Dudek, ur. 12.03.2015 r.',
      'Dotyczy: małoletniej [IMIĘ I NAZWISKO], ur. [DATA-URODZENIA] r.',
    ],
    ['Decyzja dla Mai B., uczennicy.', 'Decyzja dla [IMIĘ I NAZWISKO], uczennicy.'],
    ['Przyznano Mai K. NOWAK zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
    [
      'Przyznano Annie i Mai Nowak dodatek.',
      'Przyznano [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO] dodatek.',
    ],
    ['Wniosek Nadziei Kowalskiej rozpatrzono.', 'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.'],
    ['Rodzice Nadziei K. Wilk przyszli.', 'Rodzice [IMIĘ I NAZWISKO] przyszli.'],
    ['Przyznano Annie Nadziei Nowak zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
  ];
  // pułapki: wynik jak przed zmianą
  const TRAPS: [string, string][] = [
    ['Święto 3 Maja obchodzono w szkole.', 'Święto 3 Maja obchodzono w szkole.'],
    ['Siedziba: ul. 3 Maja 5', 'Siedziba: [ADRES]'],
    ['Zakup Róży pnącej i Kaliny koralowej.', 'Zakup Róży pnącej i Kaliny koralowej.'],
    ['Dżem z Jagody kamczackiej i Kaliny.', 'Dżem z Jagody kamczackiej i Kaliny.'],
    ['Nie tracimy Nadziei na poprawę.', 'Nie tracimy Nadziei na poprawę.'],
    ['Lot do Chiang Mai w Tajlandii.', 'Lot do Chiang Mai w Tajlandii.'],
    ['Szkoła im. Mai Berezowskiej', 'Szkoła im. Mai Berezowskiej'],
    // litera punktu przed osobą
    ['pkt B. Mai K. Nowak – wniosek', 'pkt B. [IMIĘ I NAZWISKO] – wniosek'],
    ['pkt B. Mai Kowalskiej przyznano zasiłek.', 'pkt B. [IMIĘ I NAZWISKO] przyznano zasiłek.'],
    ['B. Mai Dudek przyznano zasiłek.', 'B. [IMIĘ I NAZWISKO] przyznano zasiłek.'],
    // „Nadziei” w nazwie organizacji tuż przed osobą
    ['Hospicjum Nadziei w Toruniu', 'Hospicjum Nadziei w Toruniu'],
    ['Przystań Nadziei Warszawa Praga', 'Przystań Nadziei Warszawa Praga'],
    ['Fundacja Promyk Nadziei K. Nowak', 'Fundacja Promyk Nadziei [IMIĘ I NAZWISKO]'],
    [
      'Prezes Fundacji Nadziei A. Kowalska podpisała umowę.',
      'Prezes Fundacji Nadziei [IMIĘ I NAZWISKO] podpisała umowę.',
    ],
    [
      'Stowarzyszenie Promyk Nadziei Jan Kowalski',
      'Stowarzyszenie Promyk Nadziei [IMIĘ I NAZWISKO]',
    ],
    ['Światełko Nadziei B. Zawadzka prowadzi.', 'Światełko Nadziei [IMIĘ I NAZWISKO] prowadzi.'],
  ];
  test.each(MASKED)('zakryte: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test.each(TRAPS)('pułapka: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test('idempotencja w obu trybach', () => {
    for (const [t] of [...MASKED, ...TRAPS]) {
      const once = red(t);
      expect(red(once)).toBe(once);
      const onceP = pseudo(t);
      expect(pseudo(onceP)).toBe(onceP);
    }
  });
});

// Inicjały ze spacją („J. K. Nowak”): wszystkie w jednej masce, w wierszu i w zdaniu. Każdy przypadek:
// [wejście, tryb zwykły, pseudonimy].
const DWA: [string, string, string][] = [
  ['J. K. Nowak', '[IMIĘ I NAZWISKO]', '[OSOBA-A]'],
  ['A. J. Nowak', '[IMIĘ I NAZWISKO]', '[OSOBA-A]'],
  [
    'Oskarżonego S. K. Nowaka skazano.',
    'Oskarżonego [IMIĘ I NAZWISKO] skazano.',
    'Oskarżonego [OSOBA-A] skazano.',
  ],
  ['Świadek W. P. Nowak zeznał.', 'Świadek [IMIĘ I NAZWISKO] zeznał.', 'Świadek [OSOBA-A] zeznał.'],
  [
    'Właściciel lokalu J. K. Nowak złożył wniosek.',
    'Właściciel lokalu [IMIĘ I NAZWISKO] złożył wniosek.',
    'Właściciel lokalu [OSOBA-A] złożył wniosek.',
  ],
  [
    'Pielęgniarka oddziałowa A. M. Kowalska potwierdziła.',
    'Pielęgniarka oddziałowa [IMIĘ I NAZWISKO] potwierdziła.',
    'Pielęgniarka oddziałowa [OSOBA-A] potwierdziła.',
  ],
  [
    'W dniu 05.03.2024 A. M. Kowalska złożyła wniosek.',
    'W dniu 05.03.2024 [IMIĘ I NAZWISKO] złożyła wniosek.',
    'W dniu 05.03.2024 [OSOBA-A] złożyła wniosek.',
  ],
  ['Wniosek złożył J. K. Nowak.', 'Wniosek złożył [IMIĘ I NAZWISKO].', 'Wniosek złożył [OSOBA-A].'],
  [
    'Wniosek J. K. Nowaka rozpatrzono.',
    'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.',
    'Wniosek [OSOBA-A] rozpatrzono.',
  ],
  ['Pan S. K. Nowak zeznał.', 'Pan [IMIĘ I NAZWISKO] zeznał.', 'Pan [OSOBA-A] zeznał.'],
  ['1. J. K. Nowak', '1. [IMIĘ I NAZWISKO]', '1. [OSOBA-A]'],
  [
    'J. K. Nowak złożył wniosek. Jan Nowak potwierdził.',
    '[IMIĘ I NAZWISKO] złożył wniosek. [IMIĘ I NAZWISKO] potwierdził.',
    '[OSOBA-A] złożył wniosek. [OSOBA-A] potwierdził.',
  ],
  // podpisy pod sobą to nie lista, także gdy dwie litery przypadkiem są kolejne
  [
    'J. K. Nowak\nA. B. Kowalska\nZ. Z. Lewandowski',
    '[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]',
    '[OSOBA-A]\n[OSOBA-B]\n[OSOBA-C]',
  ],
  ['J. K. Nowak\nK. M. Kowalska', '[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]', '[OSOBA-A]\n[OSOBA-B]'],
  // podpis pod zamkniętą listą nie jest jej punktem
  [
    'A. Żądanie\nB. Uzasadnienie\nC. Koszty\nB. J. Nowak',
    'A. Żądanie\nB. Uzasadnienie\nC. Koszty\n[IMIĘ I NAZWISKO]',
    'A. Żądanie\nB. Uzasadnienie\nC. Koszty\n[OSOBA-A]',
  ],
];
// Litera, która nie należy do osoby, zostaje poza maską.
const DWA_PULAPKI: [string, string][] = [
  // punkt listy liter
  ['A. J. Nowak\nB. K. Kowalska', 'A. [IMIĘ I NAZWISKO]\nB. [IMIĘ I NAZWISKO]'],
  [
    'A. J. Nowak złożył wniosek.\nDalszy opis.\n\nB. Uzasadnienie',
    'A. [IMIĘ I NAZWISKO] złożył wniosek.\nDalszy opis.\n\nB. Uzasadnienie',
  ],
  [
    'A. Żądanie\nB. J. K. Nowak wnosi\nC. Koszty',
    'A. Żądanie\nB. [IMIĘ I NAZWISKO] wnosi\nC. Koszty',
  ],
  [
    'D. J. Nowak\nE. K. Kowalska\nF. L. Lewandowski',
    'D. [IMIĘ I NAZWISKO]\nE. [IMIĘ I NAZWISKO]\nF. [IMIĘ I NAZWISKO]',
  ],
  ['I. J. Nowak\nII. Uzasadnienie', 'I. [IMIĘ I NAZWISKO]\nII. Uzasadnienie'],
  ['{"a":"A. J. Nowak\\nB. K. Kowalska"}', '{"a":"A. [IMIĘ I NAZWISKO]\\nB. [IMIĘ I NAZWISKO]"}'],
  // cytat, formy prawne, zwroty i skróty
  ['Jak pisała J. K. Rowling, magia istnieje.', 'Jak pisała J. K. Rowling, magia istnieje.'],
  ['Budmax S.A. J. Nowak', 'Budmax S.A. [IMIĘ I NAZWISKO]'],
  ['Budmax S. A. J. Nowak', 'Budmax S. A. [IMIĘ I NAZWISKO]'],
  ['Budmax Sp. J. K. Nowak', 'Budmax Sp. J. [IMIĘ I NAZWISKO]'],
  ['Sz. P. J. K. Nowak', 'Sz. P. [IMIĘ I NAZWISKO]'],
  ['Sz. P. Nowak', 'Sz. P. [IMIĘ I NAZWISKO]'],
  ['W. P. J. Nowak', 'W. P. [IMIĘ I NAZWISKO]'],
  ['P. S. Nowak dzwonił.', 'P. [IMIĘ I NAZWISKO] dzwonił.'],
  // oznaczenie z literą na końcu zdania
  ['Załącznik A. J. Nowak', 'Załącznik A. [IMIĘ I NAZWISKO]'],
  ['Uczeń klasy 3 B. J. Nowak zeznał.', 'Uczeń klasy 3 B. [IMIĘ I NAZWISKO] zeznał.'],
  ['Uczeń kl. IV B. J. Nowak zeznał.', 'Uczeń kl. IV B. [IMIĘ I NAZWISKO] zeznał.'],
  ['Uczeń klasy ósmej A. J. Nowak zeznał.', 'Uczeń klasy ósmej A. [IMIĘ I NAZWISKO] zeznał.'],
  ['Było to w pokoju B. J. Nowak zeszła.', 'Było to w pokoju B. [IMIĘ I NAZWISKO] zeszła.'],
  // lista z punktorem i za etykietą
  ['- A. J. Nowak\n- B. K. Kowalska', '- A. [IMIĘ I NAZWISKO]\n- B. [IMIĘ I NAZWISKO]'],
  ['Obecni: A. J. Nowak\nB. K. Kowalska', 'Obecni: A. [IMIĘ I NAZWISKO]\nB. [IMIĘ I NAZWISKO]'],
  // trzy litery i więcej: skrót przed osobą, wynik jak dotąd
  ['Na podstawie K. P. A. J. Nowak wnosi.', 'Na podstawie K. P. A. [IMIĘ I NAZWISKO] wnosi.'],
  ['Budmax S. K. A. J. Nowak podpisał.', 'Budmax S. K. A. [IMIĘ I NAZWISKO] podpisał.'],
  ['ORLEN S. A. Nowak', 'ORLEN S. [IMIĘ I NAZWISKO]'],
  ['J. K. M. Nowak', 'J. K. [IMIĘ I NAZWISKO]'],
  // kolumna z literą
  ['A.\tJ. Nowak', 'A.\t[IMIĘ I NAZWISKO]'],
];

describe('inicjały ze spacją przed nazwiskiem', () => {
  test.each(DWA)('%s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(DWA_PULAPKI)('pułapka: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
  test('idempotencja w obu trybach', () => {
    for (const [t] of [...DWA, ...DWA_PULAPKI]) {
      const once = red(t);
      expect(red(once), t).toBe(once);
      const onceP = pseudo(t);
      expect(pseudo(onceP), t).toBe(onceP);
    }
  });
  test(
    'długi wykaz w czasie liniowym',
    () => {
      const wykaz = (n: number): string =>
        Array.from(
          { length: n },
          (_, i) => `${String.fromCharCode(65 + (i % 26))}. J. Nowak, wniosek ${i}.`,
        ).join('\n');
      const time = (s: string): number => {
        const t0 = performance.now();
        redactPII(s);
        return performance.now() - t0;
      };
      const [t1, t4] = bestTimes(time, wykaz(1000), wykaz(4000), 6);
      expect(t4 / t1).toBeLessThan(6);
    },
    LIMIT_TESTU_CZASU,
  );
});

// K6: poza zakresem zadania, przypięte jako stan obecny. Zmiana któregoś wyniku to osobna decyzja.
describe('osoba z inicjałem: stan obecny poza zakresem', () => {
  const K6: [string, string][] = [
    // patron po „im.” z inicjałem: częściowa maska (bez inicjału para zostaje jawna)
    ['Szkoła im. Jana K. Nowaka', 'Szkoła im. Jana [IMIĘ I NAZWISKO]'],
    // koniec wiersza między inicjałem a nazwiskiem: dwie maski
    ['Jan K.\nNowak', '[IMIĘ I NAZWISKO].\n[IMIĘ I NAZWISKO]'],
    // inicjał sklejony z nazwiskiem: dwie maski
    ['Jan K.Nowak', '[IMIĘ I NAZWISKO][IMIĘ I NAZWISKO]'],
    // litera punktu przed nazwiskiem idzie do maski jak inicjał
    ['Załącznik A. Nowak', 'Załącznik [IMIĘ I NAZWISKO]'],
  ];
  test.each(K6)('K6: %s', (input, expected) => {
    expect(red(input)).toBe(expected);
  });
});

// K7: cała osoba wersalikami z inicjałem („ANNIE M. NOWAK”), na tych samych warunkach co para bez
// inicjału (passPersonOcrPair i passPersonOcrTitle). Każdy przypadek: [wejście, tryb zwykły, pseudonimy].
describe('osoba wersalikami z inicjałem drugiego imienia', () => {
  const K7: [string, string, string][] = [
    [
      'Przyznano ANNIE M. NOWAK zasiłek.',
      'Przyznano [IMIĘ I NAZWISKO] zasiłek.',
      'Przyznano [OSOBA-A] zasiłek.',
    ],
    [
      'ANNA M. NOWAK złożyła wniosek.',
      '[IMIĘ I NAZWISKO] złożyła wniosek.',
      '[OSOBA-A] złożyła wniosek.',
    ],
    [
      'Wniosek JANA K. KOWALSKIEGO rozpatrzono.',
      'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.',
      'Wniosek [OSOBA-A] rozpatrzono.',
    ],
    [
      'Przyznano JANOWI K. KOWALSKIEMU zasiłek.',
      'Przyznano [IMIĘ I NAZWISKO] zasiłek.',
      'Przyznano [OSOBA-A] zasiłek.',
    ],
    [
      'Rozmowa z JANEM K. NOWAKIEM trwała.',
      'Rozmowa z [IMIĘ I NAZWISKO] trwała.',
      'Rozmowa z [OSOBA-A] trwała.',
    ],
    ['ANNA M. KOWALSKA-NOWAK', '[IMIĘ I NAZWISKO]', '[OSOBA-A]'],
    ['JAN MICHAŁ K. NOWAK', '[IMIĘ I NAZWISKO]', '[OSOBA-A]'],
    ['ANNA M. SADURSKA', '[IMIĘ I NAZWISKO]', '[OSOBA-A]'],
    [
      'DECYZJA DLA ANNY M. KOWALSKIEJ W SPRAWIE ZASIŁKU',
      'DECYZJA DLA [IMIĘ I NAZWISKO] W SPRAWIE ZASIŁKU',
      'DECYZJA DLA [OSOBA-A] W SPRAWIE ZASIŁKU',
    ],
    [
      'PANI ANNA M. WIŚNIEWSKA-LIS złożyła wniosek.',
      'PANI [IMIĘ I NAZWISKO] złożyła wniosek.',
      'PANI [OSOBA-A] złożyła wniosek.',
    ],
    ['MAREK K. WILK, zam.', '[IMIĘ I NAZWISKO], zam.', '[OSOBA-A], zam.'],
    [
      'ANNA M. NOWAK z d. KOWALSKA złożyła wniosek.',
      '[IMIĘ I NAZWISKO] z d. [IMIĘ I NAZWISKO] złożyła wniosek.',
      '[OSOBA-A] z d. [OSOBA-B] złożyła wniosek.',
    ],
    // ta sama osoba zapisana zwykle, z inicjałem i bez: ta sama etykieta
    [
      'Przyznano ANNIE M. NOWAK zasiłek. Anna Nowak podziękowała. Anna M. Nowak odebrała decyzję.',
      'Przyznano [IMIĘ I NAZWISKO] zasiłek. [IMIĘ I NAZWISKO] podziękowała. [IMIĘ I NAZWISKO] odebrała decyzję.',
      'Przyznano [OSOBA-A] zasiłek. [OSOBA-A] podziękowała. [OSOBA-A] odebrała decyzję.',
    ],
    [
      'JAN K. WILK i ANNA M. NOWAK. Jan Wilk potwierdził.',
      '[IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO]. [IMIĘ I NAZWISKO] potwierdził.',
      '[OSOBA-A] i [OSOBA-B]. [OSOBA-A] potwierdził.',
    ],
  ];
  // Pułapki: tekst zostaje bez zmian.
  const K7_JAWNE: string[] = [
    // nagłówek pisma: kropka po inicjale kończy skrót osoby, dalej stoi wyraz nagłówka
    'DECYZJA NR A. ZASIŁEK STAŁY',
    'UCZEŃ JAN K. ZAJĘCIA ODWOŁANE',
    'SPRAWA JANA K. DECYZJA ODMOWNA',
    'JAN K. INWALIDZKI WÓZEK',
    'JAN K. MAŁŻEŃSKA WSPÓLNOŚĆ MAJĄTKOWA',
    // instytucja, obiekt i patron
    'SZKOŁA PODSTAWOWA IM. JANA K. NOWAKA',
    'ZESPÓŁ SZKÓŁ JANA K. NOWAKA W ŁODZI',
    'UNIWERSYTET ADAMA B. MICKIEWICZA',
    'POMNIK JANA K. NOWAKA',
    'PUCHAR JANA K. NOWAKA',
    'W SOBOTĘ SALA ADAMA B. MICKIEWICZA 12 KRAKÓW',
    'LIST ADAMA B. MICKIEWICZA DO SEJMU',
    // ulica i odcinek drogi
    'ULICA ADAMA B. MICKIEWICZA',
    'RONDO JANA K. NOWAKA',
    'DZIAŁKA PRZY JANA K. NOWAKA 5',
    'REMONT DROGI OD JANA K. NOWAKA DO TADEUSZA B. KOŚCIUSZKI',
    // imię równe wyrazowi pospolitemu i wyraz, który nie jest nazwiskiem
    'MARKA M. FIAT',
    'JAN K. SĄD',
    // tabulator, koniec wiersza i odwrócony szyk nie łączą pary
    'JAN K.\tNOWAK',
    'JAN\tK. NOWAK',
    'JAN K.\nNOWAK',
    'NOWAK J. ANNA',
  ];
  test.each(K7)('K7: %s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test.each(K7_JAWNE)('K7 (pułapka): %s', (input) => {
    expect(red(input)).toBe(input);
  });
  // Inicjał za nazwiskiem po tytule albo roli, dalej wyraz wersalikami: wzorzec z inicjałem nie może
  // zabrać samego nazwiska, które znajduje wzorzec bez inicjału.
  const K7_NAZWISKO: [string, string, string][] = [
    [
      'PAN NOWAK J. ZOSTAŁ WEZWANY',
      'PAN [IMIĘ I NAZWISKO]. ZOSTAŁ WEZWANY',
      'PAN [OSOBA-A]. ZOSTAŁ WEZWANY',
    ],
    [
      'ŚWIADEK KOWALSKI Z. ZEZNAŁ, ŻE',
      'ŚWIADEK [IMIĘ I NAZWISKO]. ZEZNAŁ, ŻE',
      'ŚWIADEK [OSOBA-A]. ZEZNAŁ, ŻE',
    ],
    [
      'PANI KOWALSKA M. ZŁOŻYŁA WNIOSEK',
      'PANI [IMIĘ I NAZWISKO]. ZŁOŻYŁA WNIOSEK',
      'PANI [OSOBA-A]. ZŁOŻYŁA WNIOSEK',
    ],
    [
      'POZWANY WIŚNIEWSKI T. NIE STAWIŁ SIĘ',
      'POZWANY [IMIĘ I NAZWISKO]. NIE STAWIŁ SIĘ',
      'POZWANY [OSOBA-A]. NIE STAWIŁ SIĘ',
    ],
    [
      'PAN NOWAK J. ŚWIADEK KOWALSKI Z. ZEZNAŁ, ŻE',
      'PAN [IMIĘ I NAZWISKO]. ŚWIADEK [IMIĘ I NAZWISKO]. ZEZNAŁ, ŻE',
      'PAN [OSOBA-A]. ŚWIADEK [OSOBA-B]. ZEZNAŁ, ŻE',
    ],
  ];
  test.each(K7_NAZWISKO)('K7 (samo nazwisko): %s', (input, expected, expectedPseudo) => {
    expect(red(input)).toBe(expected);
    expect(pseudo(input)).toBe(expectedPseudo);
  });
  test('idempotencja K7 w obu trybach', () => {
    for (const [t] of [...K7, ...K7_NAZWISKO]) {
      const once = red(t);
      expect(red(once)).toBe(once);
      const onceP = pseudo(t);
      expect(pseudo(onceP)).toBe(onceP);
    }
  });
});

// Sprawdzenie, czy maska zakrywa samo nazwisko, przeglądało całe wejście osobno dla każdego wiersza
// z tą samą parą „Jan K.”: 8000 wierszy ok. 4 s zamiast 0,3 s.
test(
  'wykaz z tą samą parą „Imię X.” w każdym wierszu w czasie liniowym',
  () => {
    const wykaz = (n: number): string =>
      Array.from({ length: n }, (_, i) => `${i + 1}. Jan K. Nowak, wniosek rozpatrzono.`).join(
        '\n',
      );
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    expect(red(wykaz(2))).toBe(
      '1. [IMIĘ I NAZWISKO], wniosek rozpatrzono.\n2. [IMIĘ I NAZWISKO], wniosek rozpatrzono.',
    );
    const [t1, t4] = bestTimes(time, wykaz(2000), wykaz(8000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);
