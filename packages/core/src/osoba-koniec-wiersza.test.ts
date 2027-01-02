// Osoba po roli złamana jednym końcem wiersza („Wnioskodawca Krzysztof⏎Wierzbowski”, tekst z PDF) to jedna
// maska i jedna osoba w pseudonimach. Wcześniej nazwisko spoza słownika zostawało jawne razem z imieniem,
// a „Jan K.⏎Nowak” dostawało dwie maski.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const red = (t: string): string => redactPII(t).redacted;
const pseudo = (t: string): string => redactPII(t, { pseudonyms: true }).redacted;
const O = '[IMIĘ I NAZWISKO]';

// `@` w oczekiwanym wyniku to jedna maska osoby.
const ZAKRYTE: [string, string][] = [
  ['Wnioskodawca Krzysztof\nWierzbowski złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  ['Wnioskodawca Krzysztof\nWierzbowski', 'Wnioskodawca @'],
  ['Wnioskodawca: Krzysztof\nWierzbowski, zam. jak wyżej.', 'Wnioskodawca: @, zam. jak wyżej.'],
  ['Pozwanego Krzysztofa\nWierzbowskiego wezwano.', 'Pozwanego @ wezwano.'],
  ['Pozwanemu Piotrowi\nWierzbowskiemu doręczono odpis.', 'Pozwanemu @ doręczono odpis.'],
  ['Wezwano świadka Annę\nWierzbowską na rozprawę.', 'Wezwano świadka @ na rozprawę.'],
  ['Pozwanego Marka\nWierzbowskiego wezwano.', 'Pozwanego @ wezwano.'],
  ['Pełnomocnik powoda Aleksandra\nIwaszkiewicza wniósł.', 'Pełnomocnik powoda @ wniósł.'],
  ['Wezwano świadka Stanisławę\nIwaszkiewicz na rozprawę.', 'Wezwano świadka @ na rozprawę.'],
  ['Pozwana Maria\nGołąb nie odpowiedziała.', 'Pozwana @ nie odpowiedziała.'],
  ['Pozwanej Annie\nSikorze doręczono odpis.', 'Pozwanej @ doręczono odpis.'],
  ['Pełnomocnik Ewa\nWierzbowska-Nowak wniosła.', 'Pełnomocnik @ wniosła.'],
  ['Wnioskodawca Jan Maria\nWierzbowski złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  ['Wnioskodawca Krzysztof\nWIERZBOWSKI złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  ['Wnioskodawca KRZYSZTOF\nWIERZBOWSKI złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  ['Wnioskodawca Pan Krzysztof \n Wierzbowski złożył.', 'Wnioskodawca Pan @ złożył.'],
  ['Wnioskodawca Krzysztof\r\nWierzbowski złożył.', 'Wnioskodawca @ złożył.'],
  [
    'Wnioskodawca Krzysztof\nWierzbowski 12.03.2024 r. wniósł.',
    'Wnioskodawca @ 12.03.2024 r. wniósł.',
  ],
  // inicjał drugiego imienia przed końcem wiersza i za nim
  ['Wnioskodawca Jan K.\nNowak złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  ['Świadek Anna M.\nWierzbowska zeznała.', 'Świadek @ zeznała.'],
  ['Pozwanego Jana K.\nWierzbowskiego wezwano.', 'Pozwanego @ wezwano.'],
  ['Wnioskodawca Jan\nK. Nowak złożył wniosek.', 'Wnioskodawca @ złożył wniosek.'],
  // z inicjałem także bez roli: wcześniej dwie maski
  ['Jan K.\nNowak', '@'],
  ['Jan K.\nNowak złożył wniosek.', '@ złożył wniosek.'],
];

// Wynik taki sam jak przed zmianą.
const PULAPKI: [string, string][] = [
  // zwykły wyraz, nagłówek, nowe zdanie
  ['Wnioskodawca Krzysztof\nUzasadnienie', 'Wnioskodawca Krzysztof\nUzasadnienie'],
  ['Świadek Anna\nWNIOSKI', 'Świadek Anna\nWNIOSKI'],
  ['Pozwany Jan\nSąd oddalił powództwo.', 'Pozwany Jan\nSąd oddalił powództwo.'],
  ['Świadek Anna\nSobota 12 maja', 'Świadek Anna\nSobota 12 maja'],
  ['Uczeń Kacper W.\nNastępnie wyszedł.', 'Uczeń @.\nNastępnie wyszedł.'],
  // wyraz o kształcie nazwiska na początku zdania
  ['Świadek Anna\nStanowiska stron są rozbieżne.', 'Świadek Anna\nStanowiska stron są rozbieżne.'],
  ['Pozwana Anna\nMałżeńska wspólność ustała.', 'Pozwana Anna\nMałżeńska wspólność ustała.'],
  ['Pozwanego Jana\nZajęcia wynagrodzenia', 'Pozwanego Jana\nZajęcia wynagrodzenia'],
  ['Pozwanego Jana\nMarka samochodu', 'Pozwanego Jana\nMarka samochodu'],
  // nazwa instytucji
  [
    'Pozwany Jan\nMiejski Ośrodek Pomocy Społecznej odmówił.',
    'Pozwany Jan\nMiejski Ośrodek Pomocy Społecznej odmówił.',
  ],
  [
    'Pozwany Jan\nKrakowski Oddział Banku odmówił.',
    'Pozwany Jan\nKrakowski Oddział Banku odmówił.',
  ],
  // etykieta formularza
  ['Wnioskodawca: Krzysztof\nPESEL: 44051401359', 'Wnioskodawca: Krzysztof\nPESEL: [PESEL]'],
  ['Wnioskodawca Krzysztof\nNazwisko: Wierzbowski', 'Wnioskodawca Krzysztof\nNazwisko: @'],
  // ulica bez „ul.”
  ['Świadek Anna\nWarszawska 5', 'Świadek Anna\nWarszawska 5'],
  // pusty wiersz
  ['Wnioskodawca Krzysztof\n\nWierzbowski złożył', 'Wnioskodawca Krzysztof\n\nWierzbowski złożył'],
  ['Wnioskodawca Jan K.\n\nNowak złożył', 'Wnioskodawca @.\n\n@ złożył'],
  // rodzaj albo przypadek się nie zgadza: inna osoba
  ['Świadek Anna\nWierzbowski zeznał.', 'Świadek Anna\nWierzbowski zeznał.'],
  [
    'Wezwano świadka Annę\nWierzbowski nie przyszedł.',
    'Wezwano świadka Annę\nWierzbowski nie przyszedł.',
  ],
  ['Świadek Jan K.\nWierzbowska zeznała.', 'Świadek @.\n@ zeznała.'],
  // następny wiersz listy to inna osoba
  ['Świadek Jan K.\nNowak Anna zeznała.', 'Świadek @.\n@ zeznała.'],
  ['Jan K.\nNowak P.', '@.\n@.'],
  ['Świadek Jan\nK. Nowak\nA. Kowalski', 'Świadek Jan\nK. @\nA. @'],
  ['Pozwany Jan Nowak\nWierzbowski zeznał.', 'Pozwany @\n@ zeznał.'],
  // patron i brak roli
  ['Szkoła im. Jana K.\nNowaka', 'Szkoła im. Jana K.\n@'],
  ['Krzysztof\nWierzbowski złożył wniosek.', 'Krzysztof\nWierzbowski złożył wniosek.'],
];

describe('osoba po roli złamana końcem wiersza', () => {
  test.each(ZAKRYTE)('jedna maska: %j', (input, expected) => {
    expect(red(input)).toBe(expected.replaceAll('@', O));
    expect(pseudo(input)).toBe(expected.replaceAll('@', '[OSOBA-A]'));
  });
  test.each(PULAPKI)('pułapka: %j', (input, expected) => {
    expect(red(input)).toBe(expected.replaceAll('@', O));
  });
  test('ponowny przebieg nic nie zmienia, w obu trybach', () => {
    const bad: string[] = [];
    for (const [t] of [...ZAKRYTE, ...PULAPKI]) {
      if (red(red(t)) !== red(t)) bad.push(`zwykły: ${t}`);
      if (pseudo(pseudo(t)) !== pseudo(t)) bad.push(`pseudonimy: ${t}`);
    }
    expect(bad).toEqual([]);
  });
  test('pseudonimy: zapis złamany i zwykły to ta sama osoba, inna osoba ma osobną etykietę', () => {
    expect(
      pseudo(
        'Pozwanego Krzysztofa\nWierzbowskiego wezwano. Krzysztof Wierzbowski nie stawił się. Świadek Anna\nIwaszkiewicz zeznała.',
      ),
    ).toBe('Pozwanego [OSOBA-A] wezwano. [OSOBA-A] nie stawił się. Świadek [OSOBA-B] zeznała.');
  });
  test(
    'długi wykaz złamanych osób w czasie liniowym',
    () => {
      const wykaz = (n: number): string =>
        'Świadek Krzysztof\nWierzbowski zeznał.\nPozwany Jan\nUzasadnienie\n'.repeat(n);
      const time = (s: string): number => {
        const t0 = performance.now();
        redactPII(s);
        return performance.now() - t0;
      };
      const [t1, t4] = bestTimes(time, wykaz(500), wykaz(2000), 6);
      expect(t4 / t1).toBeLessThan(6);
    },
    LIMIT_TESTU_CZASU,
  );
});
