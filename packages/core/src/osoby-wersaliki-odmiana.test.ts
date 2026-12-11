// Imię w przypadku zależnym i NAZWISKO wersalikami (passes/person-caps-ocr.ts, maskMixedObliquePairs)
// w trzech klasach, które zostawiały całą osobę jawną: nazwisko na „-a" odmienione z obocznością
// („Janowi SIKORZE", „Annie ZAREMBIE"), forma żony na „-owa" („Annie NOWAKOWEJ") i imię, którego forma
// jest też wyrazem pospolitym („Marka NOWAKA", „Róży NOWAK", „Ani NOWAK") albo nie ma jej w słowniku
// imion („Wiesławy NOWAK"). Zdania kończą się po parze innym wyrazem, bo para na końcu zdania po
// wyrazie wielką literą to świadomy wyjątek tytułu (patronNameHead).
import { describe, expect, test } from 'vitest';
import { COLLIDING_NAME_FORMS, NOUN_LIKE_FIRST_NAMES } from './dict/names';
import { redactPII } from './index';
import {
  datLocOfANoun,
  declinedASurname,
  homographBase,
  normalizeSurnameKey,
  surnameBase,
  wifeFormNominative,
} from './surnames';

const N = '[IMIĘ I NAZWISKO]';
const A = '[OSOBA-A]';

/** Jedna maska osoby w miejscu `osoba`, w trybie zwykłym i pseudonimów, oraz idempotencja. */
const onePerson = (cases: [string, string][]): void => {
  for (const [t, osoba] of cases) {
    const want = t.replace(osoba, N);
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(t, { pseudonyms: true }).redacted, t).toBe(t.replace(osoba, A));
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
};
const keep = (texts: string[]): void => {
  for (const t of texts) {
    expect(redactPII(t).redacted, t).toBe(t);
    expect(redactPII(t, { pseudonyms: true }).redacted, t).toBe(t);
  }
};
const masked = (cases: [string, string][], opts?: Parameters<typeof redactPII>[1]): void => {
  for (const [t, want] of cases) {
    const once = redactPII(t, opts).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once, opts).redacted, `idempotencja: ${t}`).toBe(once);
  }
};

describe('K1: zdania z planu dają jedną maskę osoby', () => {
  test('oboczność, forma żony, imię-rzeczownik, imię kolidujące, imię spoza słownika', () => {
    onePerson([
      ['Przyznano Janowi SIKORZE zasiłek.', 'Janowi SIKORZE'],
      ['Przyznano Annie NOWAKOWEJ zasiłek.', 'Annie NOWAKOWEJ'],
      ['Wniosek Marka NOWAKA rozpatrzono.', 'Marka NOWAKA'],
      ['Wniosek Róży NOWAK rozpatrzono.', 'Róży NOWAK'],
      ['Wniosek Wiesławy NOWAK rozpatrzono.', 'Wiesławy NOWAK'],
      ['Przyznano Marii SIKORZE zasiłek.', 'Marii SIKORZE'],
      ['Przyznano Janowi WRONIE zasiłek.', 'Janowi WRONIE'],
      ['Wniosek Marka KOWALSKIEGO rozpatrzono.', 'Marka KOWALSKIEGO'],
    ]);
  });
});

describe('K2: klasa, nie pojedyncze słowa', () => {
  test('nazwisko na „-a” w celowniku z obocznością tematu', () => {
    onePerson([
      ['Przyznano Janowi STACHURZE zasiłek.', 'Janowi STACHURZE'],
      ['Przyznano Annie ZAREMBIE zasiłek.', 'Annie ZAREMBIE'],
      ['Przyznano Annie SOWIE zasiłek.', 'Annie SOWIE'],
      ['Przyznano Janowi DUDZIE zasiłek.', 'Janowi DUDZIE'],
      ['Przyznano Annie KANI zasiłek.', 'Annie KANI'],
      ['Przyznano Janowi ZAWISZY zasiłek.', 'Janowi ZAWISZY'],
    ]);
  });
  test('nazwisko na „-a” w dopełniaczu, bierniku i narzędniku', () => {
    onePerson([
      ['Wniosek Jana STACHURY rozpatrzono.', 'Jana STACHURY'],
      ['Wniosek Anny KUBICY rozpatrzono.', 'Anny KUBICY'],
      ['Wniosek Anny SROKI rozpatrzono.', 'Anny SROKI'],
      ['Wezwano Annę ZAREMBĘ na rozprawę.', 'Annę ZAREMBĘ'],
      ['Rozmowa z Janem STACHURĄ odbyła się wczoraj.', 'Janem STACHURĄ'],
    ]);
  });
  test('forma żony na „-owa” od nazwiska ze słownika', () => {
    onePerson([
      ['Rozmowa z Anną NOWAKOWĄ odbyła się wczoraj.', 'Anną NOWAKOWĄ'],
      ['Decyzję doręczono Barbarze WIECZORKOWEJ osobiście.', 'Barbarze WIECZORKOWEJ'],
      ['Przyznano Annie NOWAKOWEJ-KOWALSKIEJ dodatek.', 'Annie NOWAKOWEJ-KOWALSKIEJ'],
    ]);
  });
  test('żeński odpowiednik imienia męskiego w dopełniaczu', () => {
    onePerson([
      ['Wniosek Bronisławy NOWAK rozpatrzono.', 'Bronisławy NOWAK'],
      ['Wniosek Jarosławy NOWAK rozpatrzono.', 'Jarosławy NOWAK'],
    ]);
  });
  test('forma imienia równa wyrazowi pospolitemu przy nazwisku ze słownika', () => {
    onePerson([
      ['Wniosek Kaliny NOWAK rozpatrzono.', 'Kaliny NOWAK'],
      ['Wniosek Wiktorii NOWAK rozpatrzono.', 'Wiktorii NOWAK'],
      ['Świadczenie przyznano Mai KOWALSKIEJ od stycznia.', 'Mai KOWALSKIEJ'],
      ['Opinię dla Poli NOWAK wydała poradnia.', 'Poli NOWAK'],
      ['Rozmowa z Różą KOWALSKĄ odbyła się wczoraj.', 'Różą KOWALSKĄ'],
      ['Rozmowa z Mają WÓJCIK odbyła się w szkole.', 'Mają WÓJCIK'],
      ['Wezwano Wiktorię NOWAK na przesłuchanie.', 'Wiktorię NOWAK'],
      ['Zasiłek przyznano Ani NOWAK na trzy miesiące.', 'Ani NOWAK'],
      ['Wniosek Arka NOWAKA rozpatrzono.', 'Arka NOWAKA'],
      ['Wniosek Witka NOWAKA rozpatrzono.', 'Witka NOWAKA'],
      ['Rozmowa z Antonim NOWAKIEM odbyła się wczoraj.', 'Antonim NOWAKIEM'],
      ['Zawiadomienie przesłano Dance NOWAK listem.', 'Dance NOWAK'],
      ['Postępowanie wobec Marka WÓJCIKA umorzono.', 'Marka WÓJCIKA'],
    ]);
  });
  test('nazwisko dwuczłonowe z członem odmienionym z obocznością', () => {
    onePerson([['Przyznano Annie NOWAK-SIKORZE zasiłek.', 'Annie NOWAK-SIKORZE']]);
  });
  test('wyliczenie: człon w formie wyrazu pospolitego przy nazwisku ze słownika', () => {
    masked([
      ['Przyznano Róży i Annie NOWAK zasiłek.', `Przyznano ${N} i ${N} zasiłek.`],
      ['Przyznano Annie i Róży NOWAK zasiłek.', `Przyznano ${N} i ${N} zasiłek.`],
      ['Wniosek Marka i Anny NOWAKÓW rozpatrzono.', `Wniosek ${N} i ${N} rozpatrzono.`],
      ['Wniosek Wiesławy i Jana NOWAKÓW rozpatrzono.', `Wniosek ${N} i ${N} rozpatrzono.`],
      ['Wniosek Jana Marka NOWAKA rozpatrzono.', `Wniosek ${N} rozpatrzono.`],
    ]);
    // liczba mnoga nazwiska: jedno nazwisko rodziny, jeden pseudonim
    masked([['Wniosek Marka i Anny NOWAKÓW rozpatrzono.', `Wniosek ${A} i ${A} rozpatrzono.`]], {
      pseudonyms: true,
    });
  });
});

describe('K3 i K5: wyrazy pospolite, nazwy i tytuły zostają jawne', () => {
  test('lista z planu', () => {
    keep([
      'Cena marka FIAT wzrosła.',
      'Marka VOLVO została wybrana.',
      'Ogród Róży WIATRÓW jest piękny.',
      'Modlitwa ku Janowi CHRZCICIELOWI.',
      'Przekazano Annie KOMENDZIE pismo.',
      'Przekazano Janowi SĄDOWI pismo.',
      'Przekazano Annie ŚRODZIE pismo.',
      'Doręczono Marii WARSZAWIE',
      'Modlitwa do Maryi KRÓLOWEJ Polski.',
      'Hołd Józefowi PIŁSUDSKIEMU oddano.',
      'Szkoła im. Jana PAWŁA II w Krakowie.',
      'Przekazano Janowi ZUS pismo.',
      'Wiesława przyszła do pracy.',
    ]);
  });
  test('imię-wyraz pospolity: mianownik nazwiska, początek zdania, spójnik „ani”', () => {
    keep([
      // „Marka” w mianowniku z nazwiskiem w mianowniku to marka, nie dopełniacz imienia
      'Marka KOWALSKI jest znana na rynku mebli.',
      'Marka WÓJCIK oferuje rabaty.',
      'Marka NOWAK zdobyła certyfikat.',
      'Kopia: Marka NOWAK sp. z o.o.',
      'Kupiono auto marka NOWAK w salonie.',
      // czasownik i spójnik na początku zdania
      'Mają NOWAK i KOWALSKI wspólne konto.',
      'Ani NOWAK, ani KOWALSKI nie stawili się na rozprawę.',
      'Ani NOWAKOWI, ani KOWALSKIEMU nie doręczono pisma.',
      'Antonim SŁOWA dobry to zły.',
      'Arka GDYNIA wygrała mecz.',
      'Dance PARTY odbędzie się w sobotę.',
    ]);
  });
  test('K5: imię-wyraz pospolity tylko przy nazwisku ze słownika nazwisk, nie przy homografie', () => {
    keep(['Wniosek Marka SIKORY rozpatrzono.', 'Wniosek Marka WILKA rozpatrzono.']);
    // człon wyliczenia w formie wyrazu pospolitego też nie, gdy nazwisko pary to homograf
    masked([['Przyznano Róży i Annie SOWIE zasiłek.', `Przyznano Róży i ${N} zasiłek.`]]);
  });
  test('K5: forma żony tylko od nazwiska ze słownika nazwisk („KRÓLOWEJ” od homografu „król”)', () => {
    keep([
      'Przyznano Marii KRÓLOWEJ tytuł honorowy.',
      'Przyznano Annie KRÓLOWEJ zasiłek.',
      'Przyznano Annie KOWALOWEJ nagrodę.',
    ]);
  });
  test('oboczność do homografu z wyjątków pary (urząd, dzień, roślina) nie jest nazwiskiem', () => {
    keep([
      'Przekazano Janowi STAROŚCIE pismo.',
      'Przekazano Annie NIEDZIELI grafik.',
      'Przekazano Annie SOBOCIE grafik.',
      'Przyznano Annie KALINIE zasiłek.',
    ]);
  });
  test('patron i nazwa z patronem zostają jak dla innych imion', () => {
    keep([
      'Szkoła Podstawowa im. Róży NOWAK w Lublinie ogłasza nabór.',
      'Fundacja Marka KOWALSKIEGO przekazała darowiznę.',
      'Turniej o Puchar Marka NOWAKA.',
      'Pomnik Róży NOWAK stanie w parku.',
      'Ulica Wiktorii NOWAK prowadzi do rynku.',
    ]);
  });
});

describe('K4: pseudonim z formy bazowej nazwiska', () => {
  test('„Janowi SIKORZE” i „Jan Sikora” to ta sama osoba', () => {
    expect(
      redactPII('Przyznano Janowi SIKORZE zasiłek. Jan Sikora podziękował.', { pseudonyms: true })
        .redacted,
    ).toBe(`Przyznano ${A} zasiłek. ${A} podziękował.`);
    expect(
      redactPII('Przyznano Janowi STACHURZE zasiłek. Jan Stachura podziękował.', {
        pseudonyms: true,
      }).redacted,
    ).toBe(`Przyznano ${A} zasiłek. ${A} podziękował.`);
    expect(
      redactPII('Wezwano Annę ZAREMBĘ. Przyznano Annie ZAREMBIE zasiłek.', { pseudonyms: true })
        .redacted,
    ).toBe(`Wezwano ${A}. Przyznano ${A} zasiłek.`);
  });
});

describe('K6 i zasada 9: wspólne eksporty bez zmian, nowe zachowanie w nowych funkcjach', () => {
  test('surnameBase, homographBase i normalizeSurnameKey dają te same wyniki co przed zmianą', () => {
    expect(surnameBase('stachurze')).toBeNull();
    expect(surnameBase('nowakowej')).toBeNull();
    expect(homographBase('sikorze')).toBeNull();
    expect(homographBase('sikorą')).toBe('sikora');
    expect(normalizeSurnameKey('sikora')).toBe('sikor');
    expect(COLLIDING_NAME_FORMS.has('marka')).toBe(true);
    expect(NOUN_LIKE_FIRST_NAMES.has('róża')).toBe(true);
  });
  test('declinedASurname: odmiana nazwiska na „-a” z obocznością', () => {
    expect(declinedASurname('sikorze')).toEqual({
      base: 'sikora',
      dict: false,
      cases: ['cel', 'msc'],
    });
    expect(declinedASurname('stachurze')).toEqual({
      base: 'stachura',
      dict: true,
      cases: ['cel', 'msc'],
    });
    expect(declinedASurname('kubicy')?.cases).toEqual(['dop', 'cel', 'msc']);
    expect(declinedASurname('sroki')?.cases).toEqual(['dop']);
    expect(declinedASurname('sroce')?.base).toBe('sroka');
    expect(declinedASurname('kani')?.base).toBe('kania');
    expect(declinedASurname('zarembę')?.cases).toEqual(['bier']);
    expect(declinedASurname('stachurą')?.cases).toEqual(['narz']);
    // wyrazy spoza słowników nazwisk i homografów
    expect(declinedASurname('komendzie')).toBeNull();
    expect(declinedASurname('warszawie')).toBeNull();
    expect(declinedASurname('polsce')).toBeNull();
  });
  test('wifeFormNominative i datLocOfANoun', () => {
    expect(wifeFormNominative('nowakowej')).toBe('nowakowa');
    expect(wifeFormNominative('nowakową')).toBe('nowakowa');
    expect(wifeFormNominative('wieczorkowej')).toBe('wieczorkowa');
    expect(wifeFormNominative('królowej')).toBeNull();
    expect(wifeFormNominative('kowalowej')).toBeNull();
    expect(wifeFormNominative('nowak')).toBeNull();
    expect(datLocOfANoun('kalina')).toBe('kalinie');
    expect(datLocOfANoun('jagoda')).toBe('jagodzie');
    expect(datLocOfANoun('starosta')).toBe('staroście');
    expect(datLocOfANoun('róża')).toBeNull();
  });
});
