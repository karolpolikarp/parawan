// Nazwa komputera utworzona z loginu („AKOWALSKI-PC”) niesie nazwisko (ROADMAP poz. 24). Zakrywana jako
// [LOGIN], gdy ma naraz wyraz sprzętu za łącznikiem i uchwyt osoby. Samo nazwisko tylko po etykiecie.
import { describe, expect, test } from 'vitest';
import { redactPII } from './index';

const red = (t: string): string => redactPII(t).redacted;

describe('nazwa komputera z uchwytem osoby', () => {
  test.each([
    'AKOWALSKI-PC',
    'AKOWALSKI-LAPTOP',
    'akowalski-pc',
    'jnowak-nb',
    'PC-AKOWALSKI',
    'NB-JNOWAK-01',
    'AKOWALSKI-PC01',
    'MZAJAC-KOMP',
    'DESKTOP-ANNANOWAK',
    'JAN-KOWALSKI-PC',
    'Jan-Kowalski-PC',
    'KOWALSKI-J-LAPTOP',
    'jan.kowalski-pc',
    'UM-AKOWALSKI-PC',
    'AWIŚNIEWSKA-NB',
    'akowalski-macbook-pro',
  ])('%s', (nazwa) => {
    const wej = `Awaria: ${nazwa} nie działa od rana.`;
    const oczek = 'Awaria: [LOGIN] nie działa od rana.';
    const wynik = redactPII(wej);
    expect(wynik.redacted).toBe(oczek);
    expect(wynik.found.map((f) => f.type)).toEqual(['LOGIN']);
    expect(red(oczek)).toBe(oczek);
  });

  test.each([
    ['Host akowalski-pc.urzad.local, port 3389.', 'Host [LOGIN].urzad.local, port 3389.'],
    ['ping AKOWALSKI-PC.urzad.gov.pl', 'ping [LOGIN].urzad.gov.pl'],
    [String.raw`Zasób \\AKOWALSKI-PC\Skany`, String.raw`Zasób \\[LOGIN]\Skany`],
    ['Zepsuł się AKOWALSKI-PC.', 'Zepsuł się [LOGIN].'],
    ['Komputer Adama Kowalskiego (AKOWALSKI-PC)', 'Komputer [IMIĘ I NAZWISKO] ([LOGIN])'],
  ])('w otoczeniu: %s', (wej, oczek) => {
    expect(red(wej)).toBe(oczek);
    expect(red(oczek)).toBe(oczek);
  });
});

describe('samo nazwisko z wyrazem sprzętu', () => {
  test.each([
    ['Nazwa komputera: KOWALSKI-PC', 'Nazwa komputera: [LOGIN]'],
    ['Komputer: Kowalski-PC', 'Komputer: [LOGIN]'],
    ['Stacja robocza: nowak-laptop', 'Stacja robocza: [LOGIN]'],
    ['Hostname: NOWAK-NB01.urzad.local', 'Hostname: [LOGIN].urzad.local'],
    ['{"hostname": "KOWALSKI-PC"}', '{"hostname": "[LOGIN]"}'],
    ['Nazwa komputera:\nKOWALSKI-PC', 'Nazwa komputera:\n[LOGIN]'],
    ['Komputer: KOWALSKIJ-PC', 'Komputer: [LOGIN]'],
    // nazwa potwierdzona etykietą także w dalszej wzmiance
    ['Komputer: KOWALSKI-PC\nReset kowalski-pc.', 'Komputer: [LOGIN]\nReset [LOGIN].'],
  ])('po etykiecie: %s', (wej, oczek) => {
    expect(red(wej)).toBe(oczek);
    expect(red(oczek)).toBe(oczek);
  });

  test.each([
    'Firma KOWALSKI-PC wystawiła fakturę.',
    'Serwis NOWAK-KOMP Sp. z o.o.',
    'Zakup w sklepie nowak-laptop.',
    'Strona jnowak-komp.pl nie działa.',
    'Strona jnowak-komp.com.pl nie działa.',
  ])('bez etykiety jawne: %s', (t) => {
    expect(red(t)).toBe(t);
  });
});

describe('nazwy ogólne, firmowe i modele zostają jawne', () => {
  test.each([
    'DESKTOP-7F3K2L1',
    'KADRY-PC',
    'SEKRETARIAT-LAPTOP',
    'SERWER-01',
    'mac-01',
    'PC-01',
    'KASA-WPLATA-PC',
    'UM-PRUDNIK-PC',
    'POWIAT-PRUDNICKI-NB',
    'OSOWA-PC',
    'OSIEK-LAPTOP',
    'ALEJA-PC',
    'STAROSTA-PC',
    'DELL-LAPTOP',
    'LENOVO-PC',
    'ThinkPad-T14',
    'HP-ELITEBOOK-840-NB',
    'MacBook-Pro',
    'TABLET-PC',
    // uchwyt osoby bez wyrazu sprzętu za łącznikiem
    'AKOWALSKI-VPN',
    'AKOWALSKIPC',
    String.raw`\\PRINT01\AdamK`,
  ])('%s', (nazwa) => {
    for (const t of [`Awaria: ${nazwa} nie działa.`, `Nazwa komputera: ${nazwa}`])
      expect(red(t)).toBe(t);
  });

  test('wyłączony typ LOGIN niczego nie zakrywa', () => {
    expect(redactPII('AKOWALSKI-PC', { types: ['PESEL'] }).redacted).toBe('AKOWALSKI-PC');
  });
});

describe('nazwa komputera w polu CN', () => {
  const CN = 'CN=AKOWALSKI-PC,CN=Computers,DC=firma,DC=local';
  const CN_LOGIN = 'CN=[LOGIN],CN=Computers,DC=firma,DC=local';
  test('sam wpis katalogu zostaje jawny, także w cudzysłowie', () => {
    for (const t of [CN, 'CN = "NB-JNOWAK-01"', '/O=Firma/CN=jnowak-laptop'])
      expect(red(t)).toBe(t);
  });
  test.each([
    ['wzmianka za polem', `${CN}\nAwaria AKOWALSKI-PC.`, `${CN_LOGIN}\nAwaria [LOGIN].`],
    ['wzmianka przed polem', `Awaria akowalski-pc.\n${CN}`, `Awaria [LOGIN].\n${CN_LOGIN}`],
    ['etykieta', `Komputer: AKOWALSKI-PC\n${CN}`, `Komputer: [LOGIN]\n${CN_LOGIN}`],
  ])('ta sama nazwa poza polem zakrywa oba zapisy: %s', (_n, input, want) => {
    expect(red(input)).toBe(want);
    expect(red(want)).toBe(want);
  });
});
