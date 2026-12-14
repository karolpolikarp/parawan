// Styk zadań sprintu 1 (inicjał drugiego imienia) i 2 (imię w przypadku zależnym i nazwisko wersalikami
// z obocznością albo w formie żony). „Przyznano Annie M. SIKORZE” zostawiało jawne nazwisko
// („[IMIĘ I NAZWISKO]. SIKORZE”): reguła inicjału nie zna odmiany „SIKORZE” → „Sikora”, a para
// z odmianą nie dopuszczała inicjału między imieniem a nazwiskiem. Teraz para w przypadku zależnym
// przyjmuje inicjał (RE_MIXED_OBLIQUE_CAPS w person-caps-ocr.ts), z tymi samymi bramkami co bez niego.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';

const P = { pseudonyms: true } as const;
const red = (t: string): string => redactPII(t).redacted;
const pseudo = (t: string): string => redactPII(t, P).redacted;

const ZAKRYTE: [string, string][] = [
  ['Przyznano Annie M. SIKORZE zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
  ['Przyznano Janowi K. SIKORZE zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
  ['Wniosek Jana K. SIKORY rozpatrzono.', 'Wniosek [IMIĘ I NAZWISKO] rozpatrzono.'],
  ['Przyznano Annie M. NOWAKOWEJ zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
  ['Przyznano Annie M. NOWAK zasiłek.', 'Przyznano [IMIĘ I NAZWISKO] zasiłek.'],
];

describe('imię w przypadku zależnym, inicjał i nazwisko wersalikami w odmianie', () => {
  test.each(ZAKRYTE)('%s', (wej, oczek) => {
    expect(red(wej)).toBe(oczek);
    expect(red(oczek)).toBe(oczek);
  });

  test('jedna maska i jeden pseudonim, także z tą samą osobą w zwykłym zapisie', () => {
    expect(pseudo('Przyznano Annie M. SIKORZE zasiłek. Anna Sikora podziękowała.')).toBe(
      'Przyznano [OSOBA-A] zasiłek. [OSOBA-A] podziękowała.',
    );
  });

  // Stan jak przed poprawką (wynik scalenia zadań 1 i 2): bramki pary w odmianie bez zmian.
  test.each([
    ['Szkoła im. Jana K. NOWAKA.', 'Szkoła im. Jana K. NOWAKA.'],
    ['Przyznano Annie M. ZUS zasiłek.', 'Przyznano [IMIĘ I NAZWISKO]. ZUS zasiłek.'],
    // tabulator to granica komórki: inicjał nie łączy pary (maska częściowa jak przed poprawką)
    ['Przyznano Annie\tM. SIKORZE zasiłek.', 'Przyznano [IMIĘ I NAZWISKO]. SIKORZE zasiłek.'],
  ])('bez zmian: %s', (wej, oczek) => {
    expect(red(wej)).toBe(oczek);
  });

  // „Wezwano Marka SIKORĘ” (imię-rzeczownik w bierniku, nazwisko z obocznością) jest jawne także bez
  // inicjału, więc to osobna luka zadania 2, nie styku.
  test.todo('Wezwano Marka K. SIKORĘ: imię-rzeczownik z nazwiskiem z obocznością w bierniku');
});
