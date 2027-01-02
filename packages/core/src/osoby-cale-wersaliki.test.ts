// Osoba zapisana w całości wersalikami i odmieniona (passes/person-caps-ocr.ts, capsDeclinedPair):
// oboczność („JANOWI SIKORZE"), forma żony („ANNIE NOWAKOWEJ"), imię równe wyrazowi pospolitemu
// („MARKA NOWAKA"), dwa imiona („JANOWI PIOTROWI NOWAKOWI", „ANNA-MARIA NOWAK"). Ten sam zapis z imieniem
// zwykłymi literami sprawdza osoby-wersaliki-odmiana.test.ts.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';

const N = '[IMIĘ I NAZWISKO]';
const A = '[OSOBA-A]';

/** Jedna maska osoby w miejscu `osoba`, w trybie zwykłym i pseudonimów, oraz ponowny przebieg. */
const onePerson = (cases: [string, string][]): void => {
  for (const [t, osoba] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(t.replace(osoba, N));
    expect(redactPII(once).redacted, `ponowny przebieg: ${t}`).toBe(once);
    const pseudo = redactPII(t, { pseudonyms: true }).redacted;
    expect(pseudo, t).toBe(t.replace(osoba, A));
    expect(redactPII(pseudo, { pseudonyms: true }).redacted, `ponowny przebieg: ${t}`).toBe(pseudo);
  }
};
const keep = (texts: string[]): void => {
  for (const t of texts) {
    expect(redactPII(t).redacted, t).toBe(t);
    expect(redactPII(t, { pseudonyms: true }).redacted, t).toBe(t);
  }
};

describe('osoba całymi wersalikami w trudniejszej odmianie: jedna maska', () => {
  test('pięć zapisów ze zlecenia w zdaniu', () => {
    onePerson([
      ['Przyznano JANOWI SIKORZE zasiłek.', 'JANOWI SIKORZE'],
      ['Przyznano ANNIE NOWAKOWEJ zasiłek.', 'ANNIE NOWAKOWEJ'],
      ['Wniosek MARKA NOWAKA rozpatrzono.', 'MARKA NOWAKA'],
      ['Przyznano JANOWI PIOTROWI NOWAKOWI zasiłek.', 'JANOWI PIOTROWI NOWAKOWI'],
      ['Wniosek złożyła ANNA-MARIA NOWAK z Łodzi.', 'ANNA-MARIA NOWAK'],
    ]);
  });
  test('nagłówek całymi wersalikami', () => {
    onePerson([
      ['DECYZJA DLA ANNIE NOWAKOWEJ', 'ANNIE NOWAKOWEJ'],
      ['WYROK DLA JANOWI SIKORZE', 'JANOWI SIKORZE'],
      ['DECYZJA SĄDU DLA MARKA NOWAKA', 'MARKA NOWAKA'],
      ['DECYZJA DLA JANA PIOTRA NOWAKA', 'JANA PIOTRA NOWAKA'],
      ['PANU JANOWI SIKORZE', 'JANOWI SIKORZE'],
      ['AKTA OSOBOWE MARKA NOWAKA', 'MARKA NOWAKA'],
      ['PROTOKÓŁ PRZESŁUCHANIA ANNY NOWAKOWEJ', 'ANNY NOWAKOWEJ'],
      ['UMOWA Z ANNĄ NOWAKOWĄ', 'ANNĄ NOWAKOWĄ'],
    ]);
  });
  test('zdanie wersalikami po czasowniku bezosobowym', () => {
    onePerson([
      ['PRZYZNANO JANOWI SIKORZE ZASIŁEK', 'JANOWI SIKORZE'],
      ['PRZYZNANO MARII SIKORZE ZASIŁEK', 'MARII SIKORZE'],
      ['WEZWANO MARKA NOWAKA NA ROZPRAWĘ', 'MARKA NOWAKA'],
    ]);
  });
  test('klasa, nie pojedyncze słowa', () => {
    onePerson([
      ['Wniosek JANA STACHURY rozpatrzono.', 'JANA STACHURY'],
      ['Wezwano ANNĘ ZAREMBĘ na rozprawę.', 'ANNĘ ZAREMBĘ'],
      ['Przyznano JANOWI WRONIE zasiłek.', 'JANOWI WRONIE'],
      ['Rozmowa z ANTONIM NOWAKIEM odbyła się wczoraj.', 'ANTONIM NOWAKIEM'],
      ['Przyznano ANNIE NOWAK-SIKORZE zasiłek.', 'ANNIE NOWAK-SIKORZE'],
      ['Przyznano ANNIE-MARII NOWAKOWEJ zasiłek.', 'ANNIE-MARII NOWAKOWEJ'],
      ['Przyznano ANNIE MARII NOWAK zasiłek.', 'ANNIE MARII NOWAK'],
      ['Przyznano JANOWI PIOTROWI SIKORZE zasiłek.', 'JANOWI PIOTROWI SIKORZE'],
      ['Przyznano ANNIE KOWALSKIEJ ZAREMBIE zasiłek.', 'ANNIE KOWALSKIEJ ZAREMBIE'],
      ['ANNA NOWAKOWA złożyła wniosek.', 'ANNA NOWAKOWA'],
    ]);
  });
  test('druga wzmianka z homografem w nazwisku dwuczłonowym nie zostaje za zakrytym imieniem', () => {
    expect(
      redactPII('BEATA WIŚNIEWSKA-KRUK\nWezwano BEATĘ WIŚNIEWSKĄ-KRUK na rozprawę.').redacted,
    ).toBe(`${N}\nWezwano ${N} na rozprawę.`);
  });
});

describe('pseudonim z formy bazowej nazwiska', () => {
  test('ten sam co zapisowi zwykłymi literami w mianowniku', () => {
    for (const [t, want] of [
      [
        'Przyznano JANOWI SIKORZE zasiłek. Jan Sikora podziękował.',
        `Przyznano ${A} zasiłek. ${A} podziękował.`,
      ],
      [
        'Jan Sikora złożył wniosek.\nDECYZJA DLA JANA SIKORY\nPrzyznano JANOWI SIKORZE zasiłek.',
        `${A} złożył wniosek.\nDECYZJA DLA ${A}\nPrzyznano ${A} zasiłek.`,
      ],
      [
        'Wniosek MARKA NOWAKA rozpatrzono. Marek Nowak podziękował.',
        `Wniosek ${A} rozpatrzono. ${A} podziękował.`,
      ],
      [
        'Przyznano JANOWI PIOTROWI NOWAKOWI zasiłek. Jan Nowak podziękował.',
        `Przyznano ${A} zasiłek. ${A} podziękował.`,
      ],
      [
        'ANNA NOWAKOWA złożyła wniosek. Przyznano ANNIE NOWAKOWEJ zasiłek.',
        `${A} złożyła wniosek. Przyznano ${A} zasiłek.`,
      ],
    ])
      expect(redactPII(t, { pseudonyms: true }).redacted, t).toBe(want);
  });
});

describe('pułapki: wynik bez zmian', () => {
  test('instytucja, szkoła, ulica i obiekt z patronem', () => {
    keep([
      'UNIWERSYTET ADAMA MICKIEWICZA',
      'UNIWERSYTET JANA PIOTRA NOWAKA',
      'SZKOŁA PODSTAWOWA MARKA NOWAKA',
      'SZKOŁA PODSTAWOWA IM. JANA SIKORY',
      'BIBLIOTEKA PUBLICZNA IM. EDWARDA STACHURY',
      'RONDO JANA STACHURY',
      'POMNIK JANA SIKORY',
      'WYSTAWA ANNY NOWAKOWEJ',
      'ULICA MARKA NOWAKA',
      'Fundacja MARKA NOWAKA przekazała darowiznę.',
      'Szkoła Podstawowa JANA STACHURY w Łodzi.',
      'Ulica JANA PIOTRA NOWAKA prowadzi do rynku.',
      'Turniej o Puchar MARKA NOWAKA.',
      'WYBRANO ADAMA MICKIEWICZA PATRONEM SZKOŁY',
    ]);
  });
  test('dedykacja, tytuł i święci', () => {
    keep([
      'HOŁD JANOWI SIKORZE',
      'HOŁD ANNIE NOWAKOWEJ',
      'Hołd JANOWI SIKORZE.',
      'MARIA KRÓLOWA POLSKI',
      'Przyznano MARII KRÓLOWEJ tytuł honorowy.',
      'Modlitwa ku JANOWI CHRZCICIELOWI.',
    ]);
  });
  test('marka w mianowniku, spójnik „ANI” i imię-wyraz przy nazwisku-wyrazie', () => {
    keep([
      'MARKA NOWAK',
      'MARKA NOWAK zdobyła certyfikat.',
      'MARKA KOWALSKI jest znana na rynku mebli.',
      'Cena MARKA FIAT wzrosła.',
      'Wniosek MARKA SIKORY rozpatrzono.',
      'Wniosek MARKA WILKA rozpatrzono.',
      'Nie doręczono ANI NOWAKOWI, ANI KOWALSKIEMU.',
    ]);
  });
  test('urząd, miasto, dzień i nagłówek urzędowy po imieniu albo bez niego', () => {
    keep([
      'Przekazano JANOWI SĄDOWI pismo.',
      'PRZEKAZANO JANOWI SĄDOWI PISMO',
      'Przekazano ANNIE KOMENDZIE pismo.',
      'Przekazano ANNIE WARSZAWIE pismo.',
      'Przekazano JANOWI STAROŚCIE pismo.',
      'Przekazano ANNIE SOBOCIE grafik.',
      'ANNA BIELSKO-BIAŁA',
      'DECYZJA O PRZYZNANIU ZASIŁKU CELOWEGO',
      'OBWIESZCZENIE STAROSTY POWIATU ŁÓDZKIEGO WSCHODNIEGO',
    ]);
  });
  test('zapis z inicjałem drugiego imienia też jest zakryty', () => {
    expect(redactPII('Przyznano ANNIE M. NOWAK zasiłek.').redacted).toBe(`Przyznano ${N} zasiłek.`);
  });
  test('wyraz albo komórka za osobą nie wchodzi do maski', () => {
    for (const [t, want] of [
      ['Przyznano ANNIE KOWALSKIEJ MOPS zasiłek.', `Przyznano ${N} MOPS zasiłek.`],
      ['WNIOSEK ANNY KOWALSKIEJ W SPRAWIE ZASIŁKU', `WNIOSEK ${N} W SPRAWIE ZASIŁKU`],
      ['WNIOSEK ANNY KOWALSKIEJ\tNOWAK\tJAN', `WNIOSEK ${N}\t${N}`],
    ])
      expect(redactPII(t).redacted, t).toBe(want);
  });
});
