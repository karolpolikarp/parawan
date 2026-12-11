// Zapis „Imię X. Nazwisko” (inicjał drugiego imienia) daje jedną maskę osoby. Wcześniej „Jan K. Nowak”
// zostawiał jawne imię („Jan [IMIĘ I NAZWISKO]”), bo nazwisko zakrywał przebieg samodzielnego nazwiska,
// a inicjał szedł do maski dopiero w finalizePersons, już po domknięciu imienia. „Annie M. NOWAK”
// zostawiało jawne nazwisko („[IMIĘ I NAZWISKO]. NOWAK”), bo przebieg imienia z inicjałem nazwiska brał
// „Annie M.” za całą osobę. Kluczem pseudonimu jest nazwisko.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';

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

  // „3 Maja [..]” w drugim przebiegu traci „Maja” tak samo jak przed zmianą („3 Maja Kowalski” daje
  // „3 [..]” już w pierwszym): domknięcie imienia bez inicjału nie zna daty, poza zakresem zadania.
  const PRE_EXISTING_NON_IDEMPOTENT = new Set([
    'Na uroczystości 3 Maja K. Nowak wygłosił przemówienie.',
  ]);
  test('idempotencja K1–K5 w obu trybach', () => {
    const inputs = [...K1, ...K2, ...K3, ...K4, ...K5]
      .map((c) => c[0])
      .filter((t) => !PRE_EXISTING_NON_IDEMPOTENT.has(t));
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

// K6: poza zakresem zadania, przypięte jako stan obecny. Zmiana któregoś wyniku to osobna decyzja.
describe('osoba z inicjałem: stan obecny poza zakresem', () => {
  const K6: [string, string][] = [
    // dwa inicjały ze spacją: pierwszy zostaje jawny
    ['J. K. Nowak', 'J. [IMIĘ I NAZWISKO]'],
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
  // Cała osoba wersalikami z inicjałem zostaje dziś jawna; wersaliki po imieniu to zakres zadania 2.
  test.todo('K6: „ANNIE M. NOWAK” (cała osoba wersalikami z inicjałem) do zakrycia');
});
