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

// Poprawki po kontroli adwersarialnej (A–D): maska częściowa przy drugim członie nazwiska, imię-wyraz
// pospolity w wyliczeniu osób, forma żony w mianowniku i druga wzmianka osoby z pary.

describe('A: drugi człon nazwiska przy żeńskiej formie imienia spoza słownika imion', () => {
  test('żeńskość z pary, nie od nowa ze słownika („Wiesławy” nie ma w słowniku imion)', () => {
    onePerson([
      ['Wniosek Wiesławy KOWALSKIEJ NOWAK rozpatrzono.', 'Wiesławy KOWALSKIEJ NOWAK'],
      ['Wniosek Bronisławy KOWALSKIEJ – NOWAK rozpatrzono.', 'Bronisławy KOWALSKIEJ – NOWAK'],
      ['Wniosek Jarosławy WIŚNIEWSKIEJ NOWAK rozpatrzono.', 'Jarosławy WIŚNIEWSKIEJ NOWAK'],
      ['Wniosek Bogdany KOWALSKIEJ NOWAK rozpatrzono.', 'Bogdany KOWALSKIEJ NOWAK'],
      [
        'Wniosek Wiesławy KOWALSKIEJ - NOWAK rozpatrzono pozytywnie.',
        'Wiesławy KOWALSKIEJ - NOWAK',
      ],
      [
        'Na wniosek Wiesławy KOWALSKIEJ NOWAK, zam. we wsi, wszczęto postępowanie.',
        'Wiesławy KOWALSKIEJ NOWAK',
      ],
      [
        'Decyzję wydano na rzecz Mirosławy KOWALSKIEJ NOWAK\nUzasadnienie',
        'Mirosławy KOWALSKIEJ NOWAK',
      ],
    ]);
  });
  test('drugi człon z obocznością albo w formie żony od nazwiska ze słownika', () => {
    onePerson([
      ['Przyznano Annie KOWALSKIEJ ZAREMBIE zasiłek.', 'Annie KOWALSKIEJ ZAREMBIE'],
      ['Przyznano Janowi NOWAKOWI STACHURZE zasiłek.', 'Janowi NOWAKOWI STACHURZE'],
      ['Wniosek Wiesławy NOWAK STACHURY rozpatrzono.', 'Wiesławy NOWAK STACHURY'],
      ['Przyznano Annie KOWALSKIEJ NOWAKOWEJ zasiłek.', 'Annie KOWALSKIEJ NOWAKOWEJ'],
      ['Rozmowa z Anną KOWALSKĄ NOWAKOWĄ odbyła się wczoraj.', 'Anną KOWALSKĄ NOWAKOWĄ'],
    ]);
  });
  test('pułapki: miasto, skrótowiec, homograf, urząd i ciąg wersalików nie są drugim członem', () => {
    masked([
      ['Wniosek Wiesławy KOWALSKIEJ RADOM rozpatrzono.', `Wniosek ${N} RADOM rozpatrzono.`],
      ['Przyznano Annie KOWALSKIEJ MOPS zasiłek.', `Przyznano ${N} MOPS zasiłek.`],
      ['Przyznano Annie KOWALSKIEJ SOWIE zasiłek.', `Przyznano ${N} SOWIE zasiłek.`],
      ['Przyznano Annie KOWALSKIEJ KRÓLOWEJ nagrodę.', `Przyznano ${N} KRÓLOWEJ nagrodę.`],
      ['Przyznano Annie KOWALSKIEJ KOMENDZIE pismo.', `Przyznano ${N} KOMENDZIE pismo.`],
      ['Przyznano Janowi NOWAKOWI SĄDOWI pismo.', `Przyznano ${N} SĄDOWI pismo.`],
      ['Wniosek Wiesławy KOWALSKIEJ W SPRAWIE ZASIŁKU', `Wniosek ${N} W SPRAWIE ZASIŁKU`],
      [
        'Wniosek Wiesławy KOWALSKIEJ NOWAK KOWALCZYK rozpatrzono.',
        `Wniosek ${N} NOWAK KOWALCZYK rozpatrzono.`,
      ],
    ]);
    // ten sam wynik co przy imieniu ze słownika („Anny”)
    expect(redactPII('Wniosek Anny KOWALSKIEJ NOWAK KOWALCZYK rozpatrzono.').redacted).toBe(
      `Wniosek ${N} NOWAK KOWALCZYK rozpatrzono.`,
    );
  });
});

describe('B: imię-wyraz pospolity w wyliczeniu osób (sąsiad w wyliczeniu to osoba)', () => {
  test('po przecinku za osobą, przed osobą i w łańcuchu', () => {
    masked([
      [
        'Zasiłki przyznano Annie KOWALSKIEJ, Róży NOWAK oraz Janowi WÓJCIKOWI.',
        `Zasiłki przyznano ${N}, ${N} oraz ${N}.`,
      ],
      [
        'Stypendia przyznano uczennicom: Annie KOWALSKIEJ, Róży NOWAK, Wiktorii WÓJCIK.',
        `Stypendia przyznano uczennicom: ${N}, ${N}, ${N}.`,
      ],
      [
        'Wnioski Anny KOWALSKIEJ, Kaliny NOWAK i Jana WÓJCIKA rozpatrzono.',
        `Wnioski ${N}, ${N} i ${N} rozpatrzono.`,
      ],
      [
        'Przyznano: Róży NOWAK, Annie KOWALSKIEJ i Janowi WÓJCIKOWI.',
        `Przyznano: ${N}, ${N} i ${N}.`,
      ],
      [
        'Zasiłek przyznano Annie KOWALSKIEJ, Ani NOWAK oraz Janowi WÓJCIKOWI.',
        `Zasiłek przyznano ${N}, ${N} oraz ${N}.`,
      ],
      [
        'Wezwano Annę KOWALSKĄ, Różę NOWAK i Jana WÓJCIKA na rozmowę.',
        `Wezwano ${N}, ${N} i ${N} na rozmowę.`,
      ],
    ]);
    masked(
      [
        [
          'Stypendia przyznano uczennicom: Annie KOWALSKIEJ, Róży NOWAK, Wiktorii WÓJCIK.',
          `Stypendia przyznano uczennicom: ${A}, [OSOBA-B], [OSOBA-C].`,
        ],
      ],
      { pseudonyms: true },
    );
  });
  test('kolejne wiersze listy tej samej budowy', () => {
    masked([
      [
        'Stypendium przyznano uczniom:\nRóży NOWAK – 200 zł\nKalinie KOWALSKIEJ – 200 zł\nJanowi SIKORZE – 200 zł',
        `Stypendium przyznano uczniom:\n${N} – 200 zł\n${N} – 200 zł\n${N} – 200 zł`,
      ],
      [
        'Stypendium przyznano uczniom:\r\nRóży NOWAK – 200 zł\r\nKalinie KOWALSKIEJ – 200 zł',
        `Stypendium przyznano uczniom:\r\n${N} – 200 zł\r\n${N} – 200 zł`,
      ],
      [
        'Lista nagrodzonych:\n1. Róży NOWAK – dyplom\n2. Annie KOWALSKIEJ – dyplom',
        `Lista nagrodzonych:\n1. ${N} – dyplom\n2. ${N} – dyplom`,
      ],
      [
        'Nagrody przyznano:\n- Róży NOWAK\n- Annie KOWALSKIEJ',
        `Nagrody przyznano:\n- ${N}\n- ${N}`,
      ],
    ]);
  });
  test('pułapki: marki, nazwy, spójnik, patron, wyraz spoza słownika nazwisk', () => {
    keep([
      'Marka VOLVO, Marka FIAT i Marka OPEL zostały wycenione.',
      'Ani NOWAK, Ani KOWALSKI nie przyszli.',
      'Ani NOWAK, ani KOWALSKI nie stawili się na rozprawę.',
      'Mają NOWAK i KOWALSKI wspólne konto.',
    ]);
    masked([
      [
        'Ogród Róży WIATRÓW, Annie KOWALSKIEJ przekazano klucze.',
        `Ogród Róży WIATRÓW, ${N} przekazano klucze.`,
      ],
      [
        'Przyznano Annie KOWALSKIEJ, Róży WIATRÓW i Janowi WÓJCIKOWI.',
        `Przyznano ${N}, Róży WIATRÓW i ${N}.`,
      ],
      [
        'Szkoła Podstawowa im. Róży NOWAK, Annie KOWALSKIEJ przyznano nagrodę.',
        `Szkoła Podstawowa im. Róży NOWAK, ${N} przyznano nagrodę.`,
      ],
      ['Marka NOWAK, Annie KOWALSKIEJ przekazano pismo.', `Marka NOWAK, ${N} przekazano pismo.`],
      ['Róży WIATRÓW\nAnnie KOWALSKIEJ', `Róży WIATRÓW\n${N}`],
    ]);
  });
  test('pułapki: wyraz pospolity na końcu nazwy organizacji przed wyliczeniem osób', () => {
    masked([
      [
        'Darowizny przekazano Stowarzyszeniu Promyk Nadziei, Annie KOWALSKIEJ oraz Janowi NOWAKOWI.',
        `Darowizny przekazano Stowarzyszeniu Promyk Nadziei, ${N} oraz ${N}.`,
      ],
      [
        'Dary przekazano Parafii Matki Bożej Nadziei, Annie KOWALSKIEJ i Janowi NOWAKOWI.',
        `Dary przekazano Parafii Matki Bożej Nadziei, ${N} i ${N}.`,
      ],
      [
        'Pomoc dla Parafii Matki Bożej Nadziei, Anny i Jana NOWAKÓW.',
        `Pomoc dla Parafii Matki Bożej Nadziei, ${N} i ${N}.`,
      ],
      [
        'Podziękowania skierowano do Fundacji Iskierka Nadziei, Anny KOWALSKIEJ i Jana NOWAKA.',
        `Podziękowania skierowano do Fundacji Iskierka Nadziei, ${N} i ${N}.`,
      ],
      [
        'Pomoc otrzymali: Klub Seniora Złotej Róży, Annie KOWALSKIEJ przyznano bon.',
        `Pomoc otrzymali: Klub Seniora Złotej Róży, ${N} przyznano bon.`,
      ],
      [
        'Wsparcia udzielono Wspólnocie Wiary i Nadziei, Annie KOWALSKIEJ oraz Janowi WÓJCIKOWI.',
        `Wsparcia udzielono Wspólnocie Wiary i Nadziei, ${N} oraz ${N}.`,
      ],
      [
        'Nagrody przekazano Kołu Gospodyń Wiejskich Kalinie, Annie KOWALSKIEJ i Janowi NOWAKOWI.',
        `Nagrody przekazano Kołu Gospodyń Wiejskich Kalinie, ${N} i ${N}.`,
      ],
      [
        'Fundacji Promyk Nadziei i Annie KOWALSKIEJ przekazano dary.',
        `Fundacji Promyk Nadziei i ${N} przekazano dary.`,
      ],
    ]);
    // pierwszy wyraz zdania i imię w tym samym przypadku przed „i" nazwy nie tworzą
    masked([
      ['Przyznano Róży, Annie i Janowi NOWAKOM zasiłek.', `Przyznano ${N}, ${N} i ${N} zasiłek.`],
      [
        'Wypłacono Kalinie, Annie KOWALSKIEJ i Janowi NOWAKOWI zasiłki.',
        `Wypłacono ${N}, ${N} i ${N} zasiłki.`,
      ],
    ]);
  });
});

describe('C: forma żony na „-owa” w mianowniku i przy „Pani”', () => {
  test('cała osoba, także obok formy zależnej, z tym samym pseudonimem', () => {
    onePerson([
      ['Anna NOWAKOWA złożyła wniosek.', 'Anna NOWAKOWA'],
      ['Anna KOWALSKA-NOWAKOWA złożyła wniosek.', 'Anna KOWALSKA-NOWAKOWA'],
      ['Wnioskodawczyni: Anna NOWAKOWA\nPESEL nieznany', 'Anna NOWAKOWA'],
      ['Pani NOWAKOWA złożyła wniosek.', 'NOWAKOWA'],
      ['Panią NOWAKOWĄ wezwano na rozmowę.', 'NOWAKOWĄ'],
      ['Pani NOWAKOWEJ doręczono pismo osobiście.', 'NOWAKOWEJ'],
    ]);
    masked(
      [
        [
          'Anna NOWAKOWA złożyła wniosek. Przyznano Annie NOWAKOWEJ zasiłek celowy.',
          `${A} złożyła wniosek. Przyznano ${A} zasiłek celowy.`,
        ],
        [
          'Przyznano Annie NOWAKOWEJ zasiłek. NOWAKOWA Anna podziękowała.',
          `Przyznano ${A} zasiłek. ${A} podziękowała.`,
        ],
        [
          'Przyznano Barbarze WIECZORKOWEJ zasiłek. Pani Barbara WIECZORKOWA podziękowała.',
          `Przyznano ${A} zasiłek. Pani ${A} podziękowała.`,
        ],
        [
          'Szanowna Pani Anna NOWAKOWA, w odpowiedzi na wniosek Anny NOWAKOWEJ informuję.',
          `Szanowna Pani ${A}, w odpowiedzi na wniosek ${A} informuję.`,
        ],
      ],
      { pseudonyms: true },
    );
  });
  test('pułapki: forma od homografu, przymiotnik, tytuł, adres', () => {
    keep([
      'Maria KRÓLOWA Polski',
      'Pani KRÓLOWA przyjęła gości.',
      'Anna KOWALOWA złożyła wniosek.',
      'Pani KOWALOWA złożyła wniosek.',
      'Anna DOMOWA kuchnia.',
      'Pani ZDROWA żywność.',
      'Pani GOTOWA do odbioru.',
      'Maria LIPOWA 5',
      'Pani PREZESOWA odwiedziła szkołę.',
    ]);
  });
});

describe('D: druga wzmianka osoby z pary w przypadku zależnym (klucz z formy bazowej)', () => {
  test('imię w mianowniku w obu szykach i tytuł, z tym samym pseudonimem', () => {
    masked(
      [
        [
          'Przyznano Janowi DUDZIE zasiłek. Jan DUDA podziękował.',
          `Przyznano ${A} zasiłek. ${A} podziękował.`,
        ],
        [
          'Przyznano Janowi DUDZIE zasiłek. DUDA Jan podziękował.',
          `Przyznano ${A} zasiłek. ${A} podziękował.`,
        ],
        [
          'Przyznano Janowi DUDZIE zasiłek. Pan DUDA podziękował.',
          `Przyznano ${A} zasiłek. Pan ${A} podziękował.`,
        ],
        [
          'Przyznano Janowi DUDZIE zasiłek. Panu DUDZIE doręczono pismo.',
          `Przyznano ${A} zasiłek. Panu ${A} doręczono pismo.`,
        ],
        [
          'Jan DUDA złożył wniosek.\nPrzyznano Janowi DUDZIE zasiłek.',
          `${A} złożył wniosek.\nPrzyznano ${A} zasiłek.`,
        ],
        [
          'Przyznano Janowi SIKORZE zasiłek. Pan SIKORA podziękował.',
          `Przyznano ${A} zasiłek. Pan ${A} podziękował.`,
        ],
        [
          'Przyznano Janowi SIKORZE zasiłek. SIKORA Jan podziękował.',
          `Przyznano ${A} zasiłek. ${A} podziękował.`,
        ],
      ],
      { pseudonyms: true },
    );
  });
  test('pułapki: bez pierwszej wzmianki, wyraz pospolity, rola, imię, ulica, firma', () => {
    keep(['Jan DUDA podziękował.', 'Pan DUDA podziękował.']);
    masked([
      [
        'Przyznano Janowi DUDZIE zasiłek. Duda góralska zabrzmiała na festynie.',
        `Przyznano ${N} zasiłek. Duda góralska zabrzmiała na festynie.`,
      ],
      [
        'Przyznano Janowi DUDZIE zasiłek. Zespół DUDA zagrał na festynie.',
        `Przyznano ${N} zasiłek. Zespół DUDA zagrał na festynie.`,
      ],
      [
        'Przyznano Janowi SIKORZE zasiłek. Pan PREZES podziękował.',
        `Przyznano ${N} zasiłek. Pan PREZES podziękował.`,
      ],
      [
        'Przyznano Janowi DUDZIE zasiłek. Pan JAN podziękował.',
        `Przyznano ${N} zasiłek. Pan JAN podziękował.`,
      ],
      [
        'Przyznano Annie SOWIE zasiłek. Pani SĘDZIA podziękowała.',
        `Przyznano ${N} zasiłek. Pani SĘDZIA podziękowała.`,
      ],
      [
        'Przyznano Janowi DUDZIE zasiłek. Ulica Jana DUDY jest zamknięta.',
        `Przyznano ${N} zasiłek. Ulica Jana DUDY jest zamknięta.`,
      ],
      [
        'Przyznano Janowi DUDZIE zasiłek. Pan DUDA SA złożył ofertę.',
        `Przyznano ${N} zasiłek. Pan DUDA SA złożył ofertę.`,
      ],
    ]);
  });
  test('pułapki: liczba mnoga i przypadek zależny znanego nazwiska to nazwa grupy przed inną osobą', () => {
    masked([
      [
        'Przyznano Janowi MAZUROWI dofinansowanie kolonii dla syna. Kierownik turnusu MAZURY Anna Kowalska potwierdziła zapisy.',
        `Przyznano ${N} dofinansowanie kolonii dla syna. Kierownik turnusu MAZURY ${N} potwierdziła zapisy.`,
      ],
      [
        'Przyznano Janowi DROZDOWI zasiłek. Wychowawczyni grupy DROZDY Maria Nowak potwierdziła obecność dziecka.',
        `Przyznano ${N} zasiłek. Wychowawczyni grupy DROZDY ${N} potwierdziła obecność dziecka.`,
      ],
      [
        'Przyznano Janowi KACZOROWI zasiłek. Zespół KACZORY Anna prowadzi w świetlicy.',
        `Przyznano ${N} zasiłek. Zespół KACZORY Anna prowadzi w świetlicy.`,
      ],
      [
        'Przyznano Janowi KRÓLOWI zasiłek. KRÓLA Anna poznała w szkole.',
        `Przyznano ${N} zasiłek. KRÓLA Anna poznała w szkole.`,
      ],
      [
        'Przyznano Janowi BARANOWI zasiłek.\nZespoły na festynie:\nBARANY\tAnna Kowalska\nGÓRALE\tJan Nowak',
        `Przyznano ${N} zasiłek.\nZespoły na festynie:\nBARANY\t${N}\nGÓRALE\t${N}`,
      ],
    ]);
    masked(
      [
        [
          'Przyznano Janowi WILKOWI zasiłek. Drużynowa zastępu WILKÓW Anna Kowalska potwierdziła udział.',
          `Przyznano ${A} zasiłek. Drużynowa zastępu WILKÓW [OSOBA-B] potwierdziła udział.`,
        ],
        [
          'Przyznano Janowi WILKOWI zasiłek. Zastęp WILK Anna Kowalska prowadzi od września.',
          `Przyznano ${A} zasiłek. Zastęp WILK [OSOBA-B] prowadzi od września.`,
        ],
        // dalsze imię to drugie imię tej samej osoby
        [
          'Przyznano Janowi DUDZIE zasiłek. DUDA Jan Paweł podziękował.',
          `Przyznano ${A} zasiłek. ${A} podziękował.`,
        ],
      ],
      { pseudonyms: true },
    );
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
