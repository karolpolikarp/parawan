import { expect, test } from 'vitest';
import {
  redactPII,
  hasPII,
  isValidPesel,
  isValidNip,
  isValidRegon9,
  isValidRegon14,
  isValidIban,
  isValidDowod,
  isValidCard,
  isValidKw,
  isValidNpwz,
} from './index';
import { DIMINUTIVE_NAME_LIST, FIRST_NAME_DIMINUTIVES } from './dict/names';
import { HISTORIC_SURNAMES_GEN, historicSurnameGenitive } from './passes/person-caps-ocr';
import { RE_ADDRESS_ANCHOR_BEFORE } from './passes/person-vocative';
import { bestTimes, fastestMs, LIMIT_TESTU_CZASU } from './pomiar-czasu';
import { MASK, type PiiType } from './types';

// Wszystkie typy oprócz danych o zdrowiu: dla testów reguł osób i formularzy na tekstach z nazwą
// choroby, którą przy ustawieniach domyślnych zakrywa maska [DANE O ZDROWIU].
const BEZ_ZDROWIA = { types: (Object.keys(MASK) as PiiType[]).filter((t) => t !== 'ZDROWIE') };

// Czas jednej redakcji z domyślnymi ustawieniami (testy czasu liniowego, patrz pomiar-czasu.ts).
const timeRedact = (s: string): number => {
  const t0 = performance.now();
  redactPII(s);
  return performance.now() - t0;
};

// Buduje poprawny IBAN z kodu kraju + BBAN (liczymy cyfry kontrolne mod 97),
// żeby test nie zależał od zapamiętanego wektora.
function makeIban(country: string, bban: string): string {
  const rearranged = bban + country + '00';
  let remainder = 0;
  for (const ch of rearranged.toUpperCase()) {
    const code = /[A-Z]/.test(ch) ? (ch.charCodeAt(0) - 55).toString() : ch;
    for (const c of code) remainder = (remainder * 10 + parseInt(c, 10)) % 97;
  }
  const check = (98 - remainder).toString().padStart(2, '0');
  return country + check + bban;
}

// ── Sumy kontrolne: pozytywne wektory ──
test('PESEL — poprawny wektor', () => {
  expect(isValidPesel('44051401359')).toBe(true);
});
test('PESEL — zła cyfra kontrolna odrzucona', () => {
  expect(isValidPesel('44051401358')).toBe(false);
});
test('NIP — poprawny wektor (z separatorami i bez)', () => {
  expect(isValidNip('1234563218')).toBe(true);
  expect(isValidNip('123-456-32-18')).toBe(true);
});
test('NIP — zła suma odrzucona', () => {
  expect(isValidNip('1234563210')).toBe(false);
});
test('REGON9 — poprawny wektor', () => {
  expect(isValidRegon9('123456785')).toBe(true);
});
test('REGON14 — poprawny wektor', () => {
  expect(isValidRegon14('12345678500010')).toBe(true);
});
test('IBAN — kanoniczny DE i wygenerowany PL', () => {
  expect(isValidIban('DE89370400440532013000')).toBe(true);
  const pl = makeIban('PL', '10901014000007121981287'.padEnd(24, '0').slice(0, 24));
  expect(isValidIban(pl)).toBe(true);
});
test('IBAN — zła suma odrzucona', () => {
  expect(isValidIban('DE89370400440532013001')).toBe(false);
});
test('DOWOD — poprawny wektor ABA300000', () => {
  expect(isValidDowod('ABA300000')).toBe(true);
});
test('DOWOD — zła suma odrzucona', () => {
  expect(isValidDowod('ABA300001')).toBe(false);
});
test('KARTA — poprawne numery testowe (z separatorami)', () => {
  expect(isValidCard('4111 1111 1111 1111')).toBe(true); // Visa 16
  expect(isValidCard('4111-1111-1111-1111')).toBe(true); // Visa z myślnikami
  expect(isValidCard('5555555555554444')).toBe(true); // Mastercard
  expect(isValidCard('378282246310005')).toBe(true); // American Express (15)
});
test('KARTA — zły Luhn / brak prefiksu sieci / zła długość odrzucone', () => {
  expect(isValidCard('4111111111111112')).toBe(false); // prefiks Visa, zły Luhn
  expect(isValidCard('1111222233334444')).toBe(false); // brak prefiksu znanej sieci
  expect(isValidCard('411111111111')).toBe(false); // 12 cyfr — za krótkie
  expect(isValidCard('44051401359')).toBe(false); // PESEL (11 cyfr) to nie karta
});
test('KARTA — redakcja: karta Z KONTEKSTEM maskowana', () => {
  expect(redactPII('Karta: 4111 1111 1111 1111.').redacted).toBe('Karta: [NR-KARTY].');
  expect(redactPII('Zapłata kartą 5555-5555-5555-4444 OK').redacted).toBe('Zapłata kartą [NR-KARTY] OK');
  expect(redactPII('nr karty 378282246310005 na fakturze').redacted).toBe('nr karty [NR-KARTY] na fakturze');
});
test('KARTA — BEZ kontekstu karty nie maskuje (precyzja > nadmaskowanie)', () => {
  // IMEI (15 cyfr, ma sumę Luhna, prefiks 35 = zakres JCB) bez kontekstu karty — zostaje
  expect(redactPII('IMEI telefonu: 353281112345672').redacted).toBe('IMEI telefonu: 353281112345672');
  // EAN-13 z prefiksem 54 (Mastercard) — kod kreskowy, nie karta
  expect(redactPII('Kod kreskowy EAN 5449000000996').redacted).toBe('Kod kreskowy EAN 5449000000996');
  // 16 cyfr bez prefiksu znanej sieci — nie karta
  expect(redactPII('Zamówienie 1111222233334444 gotowe').redacted).toBe('Zamówienie 1111222233334444 gotowe');
  // po odwołaniu prawnym, bez kontekstu karty — zostaje
  expect(redactPII('zgodnie z art. 4111 1111 1111 1111').redacted).toBe('zgodnie z art. 4111 1111 1111 1111');
});
test('KARTA — nie koliduje z PESEL/NIP/REGON/IBAN', () => {
  expect(redactPII('PESEL 44051401359').redacted).toBe('PESEL [PESEL]');
  expect(redactPII('REGON 123456785').redacted).toBe('REGON [REGON]');
  expect(redactPII('NIP 1234563218').redacted).toBe('NIP [NIP]');
});

// ── KSeF (numer faktury w Krajowym Systemie e-Faktur) ──
test('KSEF — numer z kotwicą „KSeF" maskowany W CAŁOŚCI (NIP nie wycieka osobno)', () => {
  expect(redactPII('Numer KSeF: 5265877635-20250826-0100001AF629-AF').redacted).toBe(
    'Numer KSeF: [NR-KSEF]',
  );
  // stary, 36-znakowy format z KSeF 1.0 (część techniczna rozbita na 6+6)
  expect(redactPII('Faktura o numerze KSeF 7781464139-20230721-80B510-9675F7-B5 wpłynęła.').redacted).toBe(
    'Faktura o numerze KSeF [NR-KSEF] wpłynęła.',
  );
  // pierwszy człon inny niż NIP — schemat FA(3) dopuszcza „M" + 9 cyfr
  expect(redactPII('W KSeF numer M123456789-20260213-01008C4F21B7-3D.').redacted).toBe(
    'W KSeF numer [NR-KSEF].',
  );
});
test('KSEF — złamanie wiersza PO myślniku (kolumna tabeli, zawijanie w e-mailu)', () => {
  expect(redactPII('Numer KSeF: 5265877635-20250826-\n0100001AF629-AF').redacted).toBe(
    'Numer KSeF: [NR-KSEF]',
  );
  // wcięcie kontynuacji twardymi spacjami (kopia z PDF) też jest tolerowane
  expect(redactPII('Numer KSeF: 5265877635-20250826-\n  0100001AF629-AF').redacted).toBe(
    'Numer KSeF: [NR-KSEF]',
  );
});
test('KSEF — pierwszy człon musi być poprawnym NIP-em, data prawdziwa', () => {
  // kotwica dokumentowa jest słabsza niż etykieta przy numerze, więc suma kontrolna NIP-u
  // odsiewa numery zamówień/inwentarzowe o tym samym kształcie (audyt adwersarialny, runda 2)
  expect(
    redactPII('Faktury wystawiamy przez KSeF.\nNr zamówienia 4500123456-20260115-000000012345-01.').redacted,
  ).toContain('4500123456-20260115-000000012345-01');
  expect(
    redactPII('Rozliczenie w KSeF.\nNr seryjny: ZEB1234567-20251220-000000098765-11').redacted,
  ).toContain('ZEB1234567-20251220-000000098765-11');
  // nieistniejąca data (miesiąc 13) — nie jest numerem KSeF
  expect(redactPII('Rejestr KSeF: 5265877635-20251345-0100001AF629-AF').redacted).not.toContain('[NR-KSEF]');
});
test('KSEF — kotwicą bywa sam adres portalu (link) albo skrzynka w stopce', () => {
  expect(
    redactPII(
      'Faktura wystawiona (portal https://ksef.mf.gov.pl/web/login).\nNumer dokumentu: 5265877635-20250826-0100001AF629-AF',
    ).redacted,
  ).toBe('Faktura wystawiona (portal https://ksef.mf.gov.pl/web/login).\nNumer dokumentu: [NR-KSEF]');
  // e-mail znika w fazie 1, więc kotwicę liczymy na oryginalnym wejściu
  expect(redactPII('Kontakt: ksef@mf.gov.pl\nNumer dokumentu: 5265877635-20250826-0100001AF629-AF').redacted).toBe(
    'Kontakt: [EMAIL]\nNumer dokumentu: [NR-KSEF]',
  );
});
test('KSEF — część techniczna musi mieć hex; sama suma NIP to sito 1:11', () => {
  expect(redactPII('W KSeF numer M123456789-20260213-01008C4F21B7-3D.').redacted).toBe(
    'W KSeF numer [NR-KSEF].',
  );
  expect(redactPII('Nr KSeF: m123456789-20250826-0100001AF629-AF').redacted).toBe('Nr KSeF: [NR-KSEF]');
  // ten sam kształt bez ani jednej litery A–F: numer modelu, numer zamówienia SAP (głowa
  // z przypadkiem poprawną sumą NIP) i sklejone kolumny kwot — wszystkie zostają
  expect(
    redactPII('Faktury przez KSeF.\nNr modelu: M000000001-20240101-000000000000-00').redacted,
  ).toContain('M000000001-20240101-000000000000-00');
  expect(
    redactPII('Faktury odbieramy przez KSeF.\nZamówienie: 4500100008-20250826-000000012345-01').redacted,
  ).not.toContain('[NR-KSEF]');
  expect(
    redactPII('Uzgodnienie przed KSeF:\n5265877635-20250826-145000-118700-23').redacted,
  ).not.toContain('[NR-KSEF]');
  // zero wiodące — żaden NIP nie zaczyna się od zera, choć sumę kontrolną przechodzi
  expect(redactPII('KSeF. Rekord 0034100016-20260115-A1B2C3D4E5F6-0F').redacted).not.toContain('[NR-KSEF]');
});
test('KSEF — biegnie przed znakiem sprawy (numer nie dostaje maski [ZNAK-SPRAWY])', () => {
  expect(redactPII('Znak: 5265877635-20250826-0100001AF629-AF\nSystem KSeF.').redacted).toBe(
    'Znak: [NR-KSEF]\nSystem KSeF.',
  );
  // zwykły znak sprawy dalej trafia do swojego typu
  expect(redactPII('Znak sprawy: WOA-II.1431.55.2024\nSystem KSeF.').redacted).toBe(
    'Znak sprawy: [ZNAK-SPRAWY]\nSystem KSeF.',
  );
});
test('KSEF — kotwica jest DOKUMENTOWA: etykieta po numerze, w nagłówku kolumny, w znacznikach', () => {
  expect(redactPII('5265877635-20250826-0100001AF629-AF — to numer KSeF faktury.').redacted).toBe(
    '[NR-KSEF] — to numer KSeF faktury.',
  );
  expect(redactPII('**Nr KSeF:** 5265877635-20250826-0100001AF629-AF').redacted).toBe(
    '**Nr KSeF:** [NR-KSEF]',
  );
  // etykieta w nagłówku kolumny — wartości stoją wiersz niżej
  expect(redactPII('Nr KSeF;Kwota\n5265877635-20250826-0100001AF629-AF;1200,00').redacted).toBe(
    'Nr KSeF;Kwota\n[NR-KSEF];1200,00',
  );
  // rozwinięta nazwa systemu też jest kotwicą
  expect(
    redactPII('Fakturę w Krajowym Systemie e-Faktur: 5265877635-20250826-0100001AF629-AF').redacted,
  ).toBe('Fakturę w Krajowym Systemie e-Faktur: [NR-KSEF]');
});
test('KSEF — wyliczenie pod jedną etykietą maskowane w całości', () => {
  const r = redactPII(
    'Numery KSeF: 5265877635-20250826-0100001AF629-AF, 5265877635-20250901-0100002BC731-1D.',
  );
  expect(r.redacted).toBe('Numery KSeF: [NR-KSEF], [NR-KSEF].');
  expect(r.found).toEqual([{ type: 'KSEF', count: 2 }]);
});
test('KSEF — tag <NrKSeF> i klucz „ksefNumber" niosą kotwicę w samej nazwie', () => {
  expect(redactPII('<NrKSeF>5265877635-20250826-0100001AF629-AF</NrKSeF>').redacted).toBe(
    '<NrKSeF>[NR-KSEF]</NrKSeF>',
  );
  expect(redactPII('"ksefNumber": "5265877635-20250826-0100001AF629-AF"').redacted).toBe(
    '"ksefNumber": "[NR-KSEF]"',
  );
});
test('KSEF — BEZ kotwicy i bez kształtu numeru nie maskuje (precyzja > nadmaskowanie)', () => {
  expect(redactPII('System KSeF działa od 2026 roku.').redacted).toBe('System KSeF działa od 2026 roku.');
  expect(redactPII('KSeF 2.0 zastąpił wersję 1.0.').redacted).toBe('KSeF 2.0 zastąpił wersję 1.0.');
  // numer referencyjny sesji zaczyna się od daty, nie od NIP-u — nie jest numerem KSeF
  expect(redactPII('Numer referencyjny sesji w KSeF: 20250626-SO-2F14610000-242991F8C9-B4').redacted).toBe(
    'Numer referencyjny sesji w KSeF: 20250626-SO-2F14610000-242991F8C9-B4',
  );
});
test('KSEF — numer doklejony myślnikiem oraz w ścieżce URL-a', () => {
  // myślnik po etykiecie i w nazwie pliku — granica dopasowania nie może się o niego opierać
  expect(redactPII('Nr KSeF-5265877635-20250826-0100001AF629-AF').redacted).toBe('Nr KSeF-[NR-KSEF]');
  expect(redactPII('Pobrano z KSeF: faktura-5265877635-20250826-0100001AF629-AF.xml').redacted).toBe(
    'Pobrano z KSeF: faktura-[NR-KSEF].xml',
  );
  // URL jest sentinelowany przed fazą identyfikatorów — numer zdejmujemy już w passProtectUrls
  expect(redactPII('Link: https://ksef.mf.gov.pl/faktura/5265877635-20250826-0100001AF629-AF/upo').redacted).toBe(
    'Link: https://ksef.mf.gov.pl/faktura/[NR-KSEF]/upo',
  );
});
test('KSEF — separatorem jest TYLKO myślnik (kolumny liczb i listy nie są scalane)', () => {
  // audyt adwersarialny: spacja jako separator zjadała cztery sąsiednie kolumny raportu
  expect(redactPII('KSeF 5265877635 20250826 000000012345 23').redacted).not.toContain('[NR-KSEF]');
  // lista punktowana pod nagłówkiem „KSeF" — złamanie wiersza przed myślnikiem nie scala członów
  expect(redactPII('Wysyłka: KSeF\n- 5265877635\n- 20250826\n- 000000012345\n- 23').redacted).not.toContain(
    '[NR-KSEF]',
  );
  // kolumny zestawienia rozdzielone „ - " — spacja wokół myślnika nie jest separatorem numeru
  expect(
    redactPII('Rejestr sprzedaży KSeF.\n5265877635 - 20250826 - 145000 - 118700 - 23').redacted,
  ).not.toContain('[NR-KSEF]');
});
test('KSEF — placeholder jest idempotentny', () => {
  const once = redactPII('Numer KSeF: 5265877635-20250826-0100001AF629-AF').redacted;
  expect(redactPII(once).redacted).toBe(once);
});

// ── Numer księgi wieczystej (K63). Numery zmyślone, z policzoną cyfrą kontrolną. ──
test('isValidKw — wagi 1,3,7 i litery od X=10, A=11 (bez Q i V)', () => {
  expect(isValidKw('KR1P/00234567/6')).toBe(true);
  expect(isValidKw('WA2M/00512345/3')).toBe(true);
  expect(isValidKw('SZ1S / 00076543 / 3')).toBe(true);
  expect(isValidKw('LU1I/00045612/8')).toBe(true);
  expect(isValidKw('KR1P/00234567/7')).toBe(false);
  expect(isValidKw('KR1P/0023456/6')).toBe(false);
  expect(isValidKw('KQ1P/00234567/6')).toBe(false);
});
test('KW — numer po kotwicy maskowany w całości, także przy złej cyfrze kontrolnej', () => {
  expect(redactPII('Dłużniczka jest właścicielką nieruchomości objętej księgą wieczystą KW nr KR1P/00234567/6.').redacted).toBe(
    'Dłużniczka jest właścicielką nieruchomości objętej księgą wieczystą KW nr [NR-KW].',
  );
  expect(redactPII('KW: GD1G/00098765/4').redacted).toBe('KW: [NR-KW]');
  expect(redactPII('Kw nr LU1I/00045612/1').redacted).toBe('Kw nr [NR-KW]');
  expect(redactPII('Sąd prowadzi księgę wieczystą WA2M/00512345/1 dla lokalu.').redacted).toBe(
    'Sąd prowadzi księgę wieczystą [NR-KW] dla lokalu.',
  );
  expect(redactPII('KSIĘGA WIECZYSTA NR KR1P/00234567/1').redacted).toBe('KSIĘGA WIECZYSTA NR [NR-KW]');
  expect(redactPII('Numer księgi wieczystej: KR1P/00234567/1').redacted).toBe('Numer księgi wieczystej: [NR-KW]');
  // spacje wokół ukośników i złamanie wiersza po ukośniku
  expect(redactPII('księga wieczysta nr WA2M / 00512345 / 3').redacted).toBe('księga wieczysta nr [NR-KW]');
  expect(redactPII('dla której prowadzona jest księga wieczysta nr WA2M/\n00512345/3').redacted).toBe(
    'dla której prowadzona jest księga wieczysta nr [NR-KW]',
  );
  // po kotwicy separatorem bywa sama spacja albo myślnik; bez kotwicy taki zapis zostaje
  expect(redactPII('numer księgi wieczystej WA2M 00512345 3').redacted).toBe('numer księgi wieczystej [NR-KW]');
  expect(redactPII('KW nr KR1P-00234567-6').redacted).toBe('KW nr [NR-KW]');
  expect(redactPII('Partia WA2M 00512345 3 w magazynie').redacted).toBe('Partia WA2M 00512345 3 w magazynie');
  // numer po „Sygn." nie dostaje maski znaku sprawy, a obok PESEL-u maska każdego typu osobno
  expect(redactPII('Sygn. KR1P/00234567/6').redacted).toBe('Sygn. [NR-KW]');
  expect(redactPII('Jan Kowalski, PESEL 44051401359, właściciel działki z KW KR1P/00234567/6.').redacted).toBe(
    '[IMIĘ I NAZWISKO], PESEL [PESEL], właściciel działki z KW [NR-KW].',
  );
});
test('KW — kotwica w kluczu XML/JSON, w nagłówku kolumny i w parametrze linku', () => {
  expect(redactPII('<NumerKW>KR1P/00234567/1</NumerKW>').redacted).toBe('<NumerKW>[NR-KW]</NumerKW>');
  expect(redactPII('"numerKsiegiWieczystej": "KR1P/00234567/1"').redacted).toBe('"numerKsiegiWieczystej": "[NR-KW]"');
  expect(redactPII('{"nr_kw": "KR1P/00234567/1"}').redacted).toBe('{"nr_kw": "[NR-KW]"}');
  expect(redactPII('Nr KW\tPowierzchnia\nKR1P/00234567/1\t120 m2').redacted).toBe('Nr KW\tPowierzchnia\n[NR-KW]\t120 m2');
  expect(redactPII('Odpis: https://przegladarka-ekw.ms.gov.pl/eukw_prz/wyszukiwanieKW?kw=KR1P/00234567/6 pobrano.').redacted).toBe(
    'Odpis: https://przegladarka-ekw.ms.gov.pl/eukw_prz/wyszukiwanieKW?kw=[NR-KW] pobrano.',
  );
  // parametr „kw" bywa słowem kluczowym wyszukiwarki: bez kształtu numeru nic nie znika
  expect(redactPII('https://example.com/?kw=buty+zimowe').redacted).toBe('https://example.com/?kw=buty+zimowe');
  expect(redactPII('https://sklep.example.com/produkt/AB1C/12345678/7').redacted).toBe('https://sklep.example.com/produkt/AB1C/12345678/7');
});
test('KW — wyliczenie po jednej kotwicy zasłania wszystkie numery', () => {
  expect(
    redactPII('Nieruchomości objęte KW nr KR1P/00234567/6, KR1P/00234567/1, WA2M/00512345/0 oraz WA2M/00512345/9.').redacted,
  ).toBe('Nieruchomości objęte KW nr [NR-KW], [NR-KW], [NR-KW] oraz [NR-KW].');
  expect(redactPII('KW nr KR1P/00234567/6,\nKR1P/00234567/1').redacted).toBe('KW nr [NR-KW],\n[NR-KW]');
});
test('KW — bez kotwicy tylko poprawna suma, wielkie litery i znany kod sądu', () => {
  expect(redactPII('nieruchomość KR1P/00234567/6 położona w Krakowie').redacted).toBe('nieruchomość [NR-KW] położona w Krakowie');
  expect(redactPII('nieruchomość KR1P/00234567/1 położona w Krakowie').redacted).toBe('nieruchomość KR1P/00234567/1 położona w Krakowie');
  // kod produktu o kształcie numeru KW z poprawną sumą, ale nieznaną parą liter
  expect(redactPII('Kod produktu AB1C/12345678/7 w magazynie').redacted).toBe('Kod produktu AB1C/12345678/7 w magazynie');
  expect(redactPII('kr1p/00234567/6 w notatce').redacted).toBe('kr1p/00234567/6 w notatce');
});
test('KW — kotwica w miejscowniku „w księdze wieczystej" i dopełniaczu „ksiąg wieczystych"', () => {
  // przy kotwicy zła cyfra kontrolna nie ratuje numeru (literówka w piśmie)
  expect(redactPII('w księdze wieczystej KR1P/00234567/1').redacted).toBe('w księdze wieczystej [NR-KW]');
  expect(redactPII('wpisano w księdze wieczystej nr WA2M/00512345/0').redacted).toBe(
    'wpisano w księdze wieczystej nr [NR-KW]',
  );
  expect(redactPII('W KSIĘDZE WIECZYSTEJ KR1P/00234567/1').redacted).toBe('W KSIĘDZE WIECZYSTEJ [NR-KW]');
  expect(redactPII('w ksiedze wieczystej KR1P/00234567/1').redacted).toBe('w ksiedze wieczystej [NR-KW]');
  expect(redactPII('odpisy z ksiąg wieczystych KR1P/00234567/1').redacted).toBe('odpisy z ksiąg wieczystych [NR-KW]');
  // inne księgi to nie kotwica
  const keep = [
    'w księdze pamiątkowej 12/2020',
    'w księdze rachunkowej KR1P/00234567/1',
    'w księdze rachunkowej 12/2020 pozycja',
    'Wpis w księdze wieczystej nastąpi. Zamówienie nr AB1C/12345678/0',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
});
test('KW — pułapki: kwartał, wzór numeru, sygnatury, działki, lokale, umowy, kotwica z innego zdania', () => {
  const keep = [
    'kw. 2026 r. wpłynął wniosek',
    'Wpis do księgi wieczystej nastąpi po uprawomocnieniu.',
    'Zamówienie nr AB1C/12345678/0',
    'Wzór numeru księgi wieczystej: XXXX/XXXXXXXX/X',
    'działka nr 245/7, lokal 12/3, umowa 12/2026/ZP',
    'Dokonano wpisu w księdze wieczystej. Zamówienie nr AB1C/12345678/0',
    'Wniosek z kw. 2026 dotyczy ZA1C/12345678/0',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  expect(redactPII('Sygn. akt I C 123/24').redacted).toBe('Sygn. akt [ZNAK-SPRAWY]');
});
test('KW — regresje: „KW" jako kilowaty, komenda, towar i koniec zdania nie kotwiczą', () => {
  const keep = [
    'Zestaw KW-2, kod AB1C/12345678/0, szt. 2.',
    'Pismo przekazano do KW. Faktura FV1A 20260315 1 opłacona.',
    'Wniosek złożył KW. Pozycja ZP2A/12345678/9 w planie.',
    'KW Policji, sprawa AB2C 20261015 1.',
    'Agregat prądotwórczy 20 KW, nr fabr. PA4K 20210101 7.',
    'Moc przyłączeniowa: 40 KW. HG2X 20190315 1 to nr licznika.',
    'Pompa ciepła 12 KW, nr seryjny HP2X/20230512/1',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  // „KW. Nr …" to nadal etykieta tego samego numeru
  expect(redactPII('Nieruchomość ma założoną KW. Nr WA1M/00512345/1 prowadzi SR.').redacted).toBe(
    'Nieruchomość ma założoną KW. Nr [NR-KW] prowadzi SR.',
  );
  expect(redactPII('działka 12/3, KW WA1M/00512345/6.').redacted).toBe('działka 12/3, KW [NR-KW].');
});
test('KW — regresje: mieszany separator nie wciąga liczby z prozy, łącznik zostawia cały znak sprawy', () => {
  expect(redactPII('księga wieczysta LU1I/00045678 2 działki').redacted).toBe('księga wieczysta LU1I/00045678 2 działki');
  expect(redactPII('KW nr KR1P/00012345 3 lokale mieszkalne').redacted).toBe('KW nr KR1P/00012345 3 lokale mieszkalne');
  expect(redactPII('KW nr KR1P/00012345/3 oraz WA1M 00512345 1').redacted).toBe('KW nr [NR-KW] oraz [NR-KW]');
  expect(redactPII('Znak: WA1M/00512345/6-12').redacted).toBe('Znak: [ZNAK-SPRAWY]');
  expect(redactPII('Sygn. akt: WA1M/00512345/6-KW').redacted).toBe('Sygn. akt: [ZNAK-SPRAWY]');
});
test('KW — regresje: w adresie kotwiczy tylko wartość parametru numeru księgi', () => {
  const keep = [
    'Szczegóły: https://bip.gmina.pl/download?ksiega=1&plik=ZP1A-20260315-1.pdf',
    'https://sklep.example.pl/szukaj?kw=buty&id=AB1C-12345678-7',
    'https://bip.gmina.pl/a?ksiegowosc=1&dok=FN1A-20260101-3',
    'https://sklep.pl/szukaj?kw=buty&sku=ab1c-12345678-5',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  expect(redactPII('https://ekw.ms.gov.pl/x?nr_kw=KR1P-00234567-1&a=1').redacted).toBe(
    'https://ekw.ms.gov.pl/x?nr_kw=[NR-KW]&a=1',
  );
});
test('KW — regresje: „KW" jako pojęcie w zdaniu, wierszu wyżej albo w innej kolumnie nie kotwiczy kodu dokumentu', () => {
  const keep = [
    'Odpis KW w pliku ZP1A-20260315-1.pdf',
    'brak KW, wniosek EZD WN1A/20260315/2',
    'KW: brak; skan SC1N 20260315 1',
    'Kontrolowany przedstawił wypis KW oraz certyfikat CE1A/12345678/4',
    'dla której prowadzona jest KW, zgodnie z umową nr UM2B-12345678-0',
    'księga wieczysta – w załączeniu skan ZP1A-20260315-1',
    'Złożono odpis z księgi wieczystej.\nFaktura FV1A/20240101/1 opłacona.',
    'Odczytano odpis KW.\nNr dok. AB1C 12345678 9 złożono.',
    'KW\nFaktura FV1A/20240101/1',
    'Wpis w KW dokonano. 3) Protokół PR1A/20260101/2 z odbioru.',
    'Załączniki: 1) odpis księgi wieczystej, 2) faktura FV1A/20240101/1.',
    'Zał. 1 – odpis KW; zał. 2 – zamówienie ZP1A-20260315-1.',
    'Kancelaria: nr KW w aktach; umowa UM2B/20260101/3 z dnia 2.01.2026.',
    '1;odpis KW;\n2;faktura;FV1A/20261012/3',
    '| 1 | odpis KW |\n| 2 | ZP1A/20260315/2 |',
    'modul=KW start\nbatch PL1B/20261012/3 ok',
    'Temat: zapytanie o KW\nZamówienie ZP1A-20260315-2 wysłano.',
    '[{"typ":"KW"},{"nr":"FV2A/20261012/5"}]',
    'Nr KW\tStatus\nbrak\tWA2B 12345678 1 szt.',
    'nr kw: brak, kod przesyłki PO1A 12345678 9',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  expect(redactPII('Odpis KW nr WA1M/00512345/1, faktura FV1A/20240101/1.').redacted).toBe(
    'Odpis KW nr [NR-KW], faktura FV1A/20240101/1.',
  );
  expect(redactPII('KW nr WA1M/00512345/1 i zamówienie ZP1A-20260315-1.').redacted).toBe(
    'KW nr [NR-KW] i zamówienie ZP1A-20260315-1.',
  );
  // następna kolumna wiersza TSV to nie wyliczenie
  expect(redactPII('Nr KW\tStatus\nKR1P/00234567/1\tFV1A/20240101/1').redacted).toBe('Nr KW\tStatus\n[NR-KW]\tFV1A/20240101/1');
});
test('KW — regresje: etykieta przy numerze nadal kotwiczy (o numerze, nr, kolumna, kilka wierszy)', () => {
  expect(redactPII('objętej księgą wieczystą o nr KR1P/00123456/5').redacted).toBe('objętej księgą wieczystą o nr [NR-KW]');
  expect(redactPII('KW o numerach KR1P/00123456/5, GD1G/00012345/2').redacted).toBe('KW o numerach [NR-KW], [NR-KW]');
  expect(redactPII('księgi wieczystej nr KR1P/00123456/5 oraz nr GD1G/00012345/2').redacted).toBe(
    'księgi wieczystej nr [NR-KW] oraz nr [NR-KW]',
  );
  expect(redactPII('KW (nr KR1P/00123456/5)').redacted).toBe('KW (nr [NR-KW])');
  expect(redactPII('Nr KW\tPowierzchnia\nKR1P/00234567/1\t120 m2\nGD1G/00012345/2\t80 m2').redacted).toBe(
    'Nr KW\tPowierzchnia\n[NR-KW]\t120 m2\n[NR-KW]\t80 m2',
  );
  expect(redactPII('Lp\tNr KW\r\n1\tKR1P/00234567/1\r\n2\tKR1P/00234567/2\r\n').redacted).toBe('Lp\tNr KW\r\n1\t[NR-KW]\r\n2\t[NR-KW]\r\n');
  expect(redactPII('| Lp | Nr KW |\n|---|---|\n| 1 | KR1P/00234567/1 |').redacted).toBe('| Lp | Nr KW |\n|---|---|\n| 1 | [NR-KW] |');
  // pewny numer (znany sąd, poprawna suma) maskujemy także bez etykiety, jak dotąd
  expect(redactPII('Opłata OP1A/20260302/4.').redacted).toBe('Opłata [NR-KW].');
});
test('KW — regresje: numer wklejony w znak sprawy zostaje dla passZnakSprawy, liczebnik po numerze bez cyfry kontrolnej zostaje', () => {
  expect(redactPII('Znak sprawy: GN.KR1P/00123456/4').redacted).toBe('Znak sprawy: [ZNAK-SPRAWY]');
  expect(redactPII('Nasz znak: GKN-KR1P/00123456/4').redacted).toBe('Nasz znak: [ZNAK-SPRAWY]');
  expect(redactPII('Znak: KW.KR1P/00123456/4').redacted).toBe('Znak: [ZNAK-SPRAWY]');
  expect(redactPII('Znak: WA1M/00512345/6.GN').redacted).toBe('Znak: [ZNAK-SPRAWY]');
  expect(redactPII('Znak: GN.6840.WA1M/00512345/6').redacted).toBe('Znak: [ZNAK-SPRAWY]');
  // bez etykiety znaku numer KW po kotwicy dalej dostaje maskę
  expect(redactPII('KW WA1M/00512345/6.').redacted).toBe('KW [NR-KW].');
  expect(redactPII('prowadzi księgę wieczystą KR1P 00123456 2 lokale').redacted).toBe('prowadzi księgę wieczystą [NR-KW] 2 lokale');
  expect(redactPII('KW GD1G 00012345 3 działki').redacted).toBe('KW [NR-KW] 3 działki');
  expect(redactPII('KW WA1M 00512345 1').redacted).toBe('KW [NR-KW]');
});
test('KW — placeholder jest idempotentny, a typ można wyłączyć', () => {
  const once = redactPII('KW nr KR1P/00234567/6').redacted;
  expect(redactPII(once).redacted).toBe(once);
  expect(redactPII('KW nr KR1P/00234567/6', { types: ['PESEL'] }).redacted).toBe('KW nr KR1P/00234567/6');
  expect(redactPII('KW nr KR1P/00234567/6').found).toEqual([{ type: 'KW', count: 1 }]);
});

// ── Redakcja: maskuje realne PII ──
test('redactPII — PESEL maskowany', () => {
  const r = redactPII('Mój PESEL to 44051401359, proszę o pomoc');
  expect(r.redacted.includes('44051401359')).toBe(false);
  expect(r.redacted).toContain('[PESEL]');
});
test('redactPII — NIP z separatorami maskowany', () => {
  const r = redactPII('Firma NIP 123-456-32-18 zalega');
  expect(r.redacted).toContain('[NIP]');
  expect(/123-456-32-18/.test(r.redacted)).toBe(false);
});
test('redactPII — NIP ze SPACJAMI maskowany (526 27 35 917)', () => {
  const r = redactPII('NIP: 526 27 35 917');
  expect(r.redacted).toContain('[NIP]');
  expect(r.redacted.includes('526 27 35 917')).toBe(false);
  // ten sam numer w grupowaniu 3-3-2-2 spacjami
  expect(redactPII('NIP 526 273 59 17').redacted).toContain('[NIP]');
});
test('redactPII — e-mail i telefon maskowane', () => {
  const r = redactPII('Pisz na jan.kowalski@example.com lub dzwoń +48 600 700 800');
  expect(r.redacted).toContain('[EMAIL]');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted.includes('600 700 800')).toBe(false);
});
test('redactPII — IBAN maskowany', () => {
  const iban = makeIban('PL', '109010140000071219812870'.slice(0, 24));
  const r = redactPII(`Przelej na konto ${iban}`);
  expect(r.redacted).toContain('[NR-KONTA]');
});
test('redactPII — adres maskowany', () => {
  const r = redactPII('Mieszkam przy ul. Marszałkowska 10/5 w Warszawie');
  expect(r.redacted).toContain('[ADRES]');
  expect(/Marszałkowska 10/.test(r.redacted)).toBe(false);
});
test('redactPII — imię i nazwisko (słownikowe) maskowane', () => {
  const r = redactPII('Sprawę prowadzi Jan Kowalski od marca');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('redactPII — imię+nazwisko po wyrazie z wielkiej litery (Pracownik Tomasz Lewandowski)', () => {
  // Regresja: detektor par zżerał „Pracownik Tomasz" i gubił „Tomasz Lewandowski".
  const r = redactPII('Pracownik Tomasz Lewandowski, PESEL 90010112349');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Tomasz Lewandowski')).toBe(false);
  expect(r.redacted).toContain('Pracownik');
  expect(r.redacted).toContain('[PESEL]');
});
test('redactPII — nazwisko po wyzwalaczu kontekstu maskowane', () => {
  const r = redactPII('Nazywam się Brzęczyszczykiewicz Grzegorz');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('redactPII — wyzwalacz NIE pożera kolejnego małego słowa (zachowuje sens zdania)', () => {
  // Regresja: pod flagą /i klasa [PL_UP] łapała małe litery, więc „Pan Wiśniewski nie" maskowało
  // też „nie" → „zapłacił" zamiast „nie zapłacił". „nie" musi zostać.
  const r = redactPII('Pan Wiśniewski nie zapłacił czynszu');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Wiśniewski')).toBe(false);
  expect(r.redacted).toContain('nie zapłacił');
});

// ── Wielkość liter w imionach/nazwiskach (v0.29.6): łapiemy nietypowy zapis w kontekście ──
test('casing — self-ID łapie imię/nazwisko niezależnie od wielkości liter', () => {
  for (const s of [
    'nazywam się pAMELA nOWAK',   // mieszana
    'Nazywam się PAMELA NOWAK',   // WERSALIKI
    'nazywam się pamela nowak',   // małe litery
    'mam na imię PAMELA',         // pojedyncze imię WERSALIKAMI
    'mam na imię pAMELA',         // pojedyncze imię mieszaną
  ]) {
    expect(redactPII(s).redacted, s).toContain('[IMIĘ I NAZWISKO]');
  }
});
test('casing — pole formularza / klucz JSON łapie wartość małą literą', () => {
  expect(redactPII('Imię: pamela').redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(redactPII('Nazwisko: nowak').redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(redactPII('{"firstName":"pamela","lastName":"nowak"}').redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('casing — para imię+nazwisko WERSALIKAMI i małymi literami maskowana', () => {
  expect(redactPII('PAMELA NOWAK złożyła wniosek').redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(redactPII('pisała do nas pamela nowak w tej sprawie').redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('casing — precyzja: „Pan/Pani" + czasownik NIE jest maskowane', () => {
  for (const s of ['Pan był wczoraj w urzędzie', 'Pani ma rację', 'Pana prawa są chronione']) {
    expect(redactPII(s).redacted, s).toBe(s);
  }
});
test('casing — precyzja: „nazywam się" bez nazwy własnej ani słownika zostaje', () => {
  const s = 'nazywam się tak, jak trzeba';
  expect(redactPII(s).redacted).toBe(s);
});
test('casing — precyzja: nagłówki WERSALIKAMI i homonimy małą literą zostają', () => {
  expect(redactPII('USTAWA O OCHRONIE DANYCH').redacted).toBe('USTAWA O OCHRONIE DANYCH');
  expect(redactPII('SĄD OKRĘGOWY W WARSZAWIE').redacted).toBe('SĄD OKRĘGOWY W WARSZAWIE');
  expect(redactPII('to jest jagoda i kalina').redacted).toBe('to jest jagoda i kalina');
});

// ── Tytuł/rola + imię/nazwisko wersalikami (v0.29.7): „SSO JAN KOWALSKI", „PANEM …", „PAN KOWALSKI" ──
test('all-caps: tytuł/rola WERSALIKAMI + nazwisko maskowane (tytuł zostaje)', () => {
  for (const s of [
    'SSO JAN KOWALSKI',
    'z PANEM MARKIEM WIŚNIEWSKIM',
    'PAN KOWALSKI',
    'POZWANY JAN KOWALSKI',
    'ŚWIADEK ANNA NOWAK',
    'SĘDZIA TRZEBIATOWSKI',
  ]) {
    expect(redactPII(s).redacted, s).toContain('[IMIĘ I NAZWISKO]');
  }
  // tytuł/rola nie znika (sens wiersza zachowany)
  expect(redactPII('SSO JAN KOWALSKI').redacted).toContain('SSO');
  expect(redactPII('PAN KOWALSKI').redacted).toContain('PAN');
});
test('all-caps: precyzja — nagłówki instytucji WERSALIKAMI NIE są maskowane', () => {
  for (const s of [
    'SĄD OKRĘGOWY W WARSZAWIE',
    'NACZELNY SĄD ADMINISTRACYJNY',
    'MINISTERSTWO SPRAWIEDLIWOŚCI',
    'UNIWERSYTET WARSZAWSKI',
    'WOJEWODA MAZOWIECKI',
    'SĘDZIA SĄDU REJONOWEGO',
    'PREZES ZARZĄDU SPÓŁKI',
    'NARODOWY BANK POLSKI',
  ]) {
    expect(redactPII(s).redacted, s).toBe(s);
  }
});
test('redactPII — kod pocztowy i dowód maskowane', () => {
  const r = redactPII('Adres 00-950, dowód ABA300000');
  expect(r.redacted).toContain('[KOD-POCZTOWY]');
  expect(r.redacted).toContain('[NR-DOWODU]');
});

// ── Brak fałszywych trafień na treści prawnej/urzędowej ──
test('redactPII — numer artykułu NIE jest telefonem', () => {
  const r = redactPII('Zgodnie z art. 123 456 789 kodeksu — to numer przepisu');
  expect(r.redacted.includes('[TELEFON]')).toBe(false);
});
test('redactPII — encja prawna NIE jest nazwiskiem', () => {
  const r = redactPII('Sąd Najwyższy oraz Kodeks Cywilny i Prawo Pracy');
  expect(r.redacted.includes('[IMIĘ I NAZWISKO]')).toBe(false);
});
test('redactPII — losowe 10 cyfr bez poprawnej sumy NIP zostaje', () => {
  // 1234567890 ma sumę kontrolną NIP == 10 (nieważny) → nie maskujemy.
  const r = redactPII('Sygnatura 1234567890 w aktach');
  expect(r.redacted.includes('[NIP]')).toBe(false);
});
test('redactPII — zwykłe pytanie bez PII nietknięte', () => {
  const q = 'Czy pracodawca może odmówić urlopu na żądanie zgodnie z art. 167 KP?';
  const r = redactPII(q);
  expect(r.redacted).toBe(q);
  expect(r.found.length).toBe(0);
});

// ── Idempotencja ──
test('redactPII — idempotentny (drugi przebieg nic nie zmienia)', () => {
  const once = redactPII('PESEL 44051401359, mail x@y.pl, Jan Kowalski').redacted;
  const twice = redactPII(once).redacted;
  expect(twice).toBe(once);
});

test('hasPII — wykrywa i nie myli się na czystym tekście', () => {
  expect(hasPII('mój nip 1234563218')).toBe(true);
  expect(hasPII('jakie są zasady rozwodu?')).toBe(false);
});

// ── Telefon: numery stacjonarne z prefiksem +48 (bug z pism urzędowych) ──
test('telefon stacjonarny +48 22 245 59 22 (podział 2-3-2-2) maskowany', () => {
  const r = redactPII('telefon: +48 22 245 59 22');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted.includes('245 59 22')).toBe(false);
});
test('telefon stacjonarny +48 bez dwukropka maskowany', () => {
  const r = redactPII('telefon +48 22 245 59 22 w godzinach pracy');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted.includes('22 245 59 22')).toBe(false);
});
test('telefon ze słowem kontekstowym bez +48 (tel. 22 245 59 22)', () => {
  const r = redactPII('tel. 22 245 59 22');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted).toContain('tel.');
  expect(r.redacted.includes('245 59 22')).toBe(false);
});
test('telefon komórkowy +48 600 700 800 nadal maskowany (regresja)', () => {
  const r = redactPII('dzwoń +48 600 700 800');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted.includes('600 700 800')).toBe(false);
});
test('numer artykułu z +48 w pobliżu NIE psuje strażnika przepisów', () => {
  const r = redactPII('zgodnie z art. 123 456 789 kodeksu');
  expect(r.redacted.includes('[TELEFON]')).toBe(false);
});

// ── Nr dowodu osobistego: wykrywanie kontekstowe ──
test('dowód osobisty z kontekstem maskowany nawet bez sumy kontrolnej', () => {
  const r = redactPII('Dowód osobisty ABC 123456 wydany w 2020');
  expect(r.redacted).toContain('[NR-DOWODU]');
  expect(r.redacted.includes('ABC 123456')).toBe(false);
  expect(r.redacted).toContain('Dowód osobisty');
});
test('seria i numer dowodu maskowane', () => {
  const r = redactPII('seria i numer: AGH987654');
  expect(r.redacted).toContain('[NR-DOWODU]');
});
test('dowód zakupu (nie ID) NIE jest maskowany jako dowód osobisty', () => {
  const r = redactPII('dowód zakupu nr 445566 w załączniku');
  expect(r.redacted.includes('[NR-DOWODU]')).toBe(false);
});
test('numer dowodu STANDALONE z POPRAWNĄ sumą maskowany bez kontekstu', () => {
  expect(redactPII('ABA300000').redacted).toBe('[NR-DOWODU]');
  expect(redactPII('ABA 300000').redacted).toBe('[NR-DOWODU]');
});
test('dowód-format bez kontekstu ze ZŁĄ sumą NIE jest maskowany (sygnatury/kody urzędowe)', () => {
  // „ABC 123456" ma złą sumę kontrolną → jak sygnatura/kod zostaje (precyzja)
  expect(redactPII('ABC 123456').redacted.includes('[NR-DOWODU]')).toBe(false);
  expect(redactPII('Sygn. RPO 401234 w aktach').redacted.includes('[NR-DOWODU]')).toBe(false);
});
test('dowód osobisty z wtrąconym „nr" maskowany', () => {
  const r = redactPII('dowód osobisty nr ABC123456');
  expect(r.redacted).toContain('[NR-DOWODU]');
  expect(r.redacted.includes('ABC123456')).toBe(false);
});
test('numer paszportu z kontekstem maskowany (2 litery + 7 cyfr)', () => {
  const r = redactPII('Paszport nr ZS 1234567 wydano w 2020 r.');
  expect(r.redacted).toContain('[NR-PASZPORTU]');
  expect(r.redacted.includes('ZS 1234567')).toBe(false);
});
test('2 litery + 7 cyfr BEZ kontekstu paszportu NIE są maskowane', () => {
  expect(redactPII('Kod AB1234567 systemu').redacted.includes('[NR-PASZPORTU]')).toBe(false);
});
test('numer KRS maskowany (kontekst „KRS" + 10 cyfr, zera wiodące)', () => {
  const r = redactPII('Spółka wpisana pod nr KRS 0000173413 w rejestrze.');
  expect(r.redacted).toContain('[KRS]');
  expect(r.redacted.includes('0000173413')).toBe(false);
  expect(redactPII('KRS: 0000173413').redacted).toContain('[KRS]');
});
test('znak sprawy/pisma (JRWA) maskowany strukturalnie — różne warianty symbolu', () => {
  for (const znak of ['DPR-II.054.3.2026', 'DNW-1.054.1.2024', 'ZP.271.12.2026', 'DC.WAC.5555.30.2026', 'ABC-def.123.77.2016']) {
    const r = redactPII(`Znak pisma: ${znak}`);
    expect(r.redacted).toContain('[ZNAK-SPRAWY]');
    expect(r.redacted.includes(znak)).toBe(false);
  }
  // w środku zdania, bez etykiety
  expect(redactPII('W nawiązaniu do DPR-II.054.3.2026 informujemy...').redacted).toContain('[ZNAK-SPRAWY]');
});
test('sygnatura akt sądowych maskowana z kontekstem', () => {
  const r = redactPII('Sygn. akt II CSK 234/19 w sprawie...');
  expect(r.redacted).toContain('[ZNAK-SPRAWY]');
  expect(r.redacted.includes('234/19')).toBe(false);
});
test('znak sprawy NIE nadmaskowuje dat, odwołań prawnych ani prozy', () => {
  expect(redactPII('Spotkanie odbyło się 12.05.2024 o poranku.').redacted).toBe('Spotkanie odbyło się 12.05.2024 o poranku.');
  expect(redactPII('Zgodnie z art. 5 ust. 1 pkt 3 ustawy.').redacted).toBe('Zgodnie z art. 5 ust. 1 pkt 3 ustawy.');
  expect(redactPII('Rozdział 5.2 opisuje procedurę.').redacted).toBe('Rozdział 5.2 opisuje procedurę.');
  expect(redactPII('Zamieszczono znak drogowy B-2 przy wjeździe.').redacted).toBe('Zamieszczono znak drogowy B-2 przy wjeździe.');
});
test('data urodzenia słowna („ur. 5 maja 1985") maskowana; bez kontekstu nie', () => {
  expect(redactPII('ur. 5 maja 1985 r.').redacted).toContain('[DATA-URODZENIA]');
  expect(redactPII('urodzony 12 grudnia 1970').redacted).toContain('[DATA-URODZENIA]');
  expect(redactPII('W maju 1985 odbyło się spotkanie.').redacted).toBe('W maju 1985 odbyło się spotkanie.');
});

test('pola formularza (etykieta → wartość w następnej linii, WERSALIKI) są maskowane', () => {
  const form =
    '11. Nazwisko\nWILCZYŃSKI\n12. Pierwsze imię\nKAROL\n' +
    '13. Data urodzenia (dzień – miesiąc – rok)\n1994-07-08\n' +
    '18. Ulica\nBŁĘKITNA\n19. Nr domu\n53.0\n21. Miejscowość\nWARSZAWA';
  const out = redactPII(form).redacted;
  expect(out.includes('WILCZYŃSKI')).toBe(false);
  expect(out.includes('KAROL')).toBe(false);
  expect(out.includes('1994-07-08')).toBe(false);
  expect(out.includes('BŁĘKITNA')).toBe(false);
  expect(out.includes('53.0')).toBe(false);
  expect(out).toContain('[IMIĘ I NAZWISKO]');
  expect(out).toContain('[DATA-URODZENIA]');
  expect(out).toContain('[ADRES]');
});

test('pola formularza: administracyjne (kraj/województwo/powiat/gmina) NIE są maskowane', () => {
  const out = redactPII('14. Kraj\nPOLSKA\n15. Województwo\nMAZOWIECKIE\n16. Powiat\nWARSZAWA').redacted;
  expect(out).toContain('POLSKA');
  expect(out).toContain('MAZOWIECKIE');
});

test('pola formularza: same-line z dwukropkiem i puste pole', () => {
  expect(redactPII('Nazwisko: Kowalski').redacted).toContain('[IMIĘ I NAZWISKO]');
  // pole puste („Nr lokalu") — następna linia to kolejna etykieta, nie maskujemy jej
  const out = redactPII('20. Nr lokalu\n21. Miejscowość\nWARSZAWA').redacted;
  expect(out).toContain('21. Miejscowość');
  expect(out.includes('WARSZAWA')).toBe(false);
});

test('precyzja pól formularza: proza z „Ulica"/„Nazwisko" NIE jest nadmaskowana', () => {
  expect(redactPII('Ulica była zamknięta z powodu remontu.').redacted).toBe(
    'Ulica była zamknięta z powodu remontu.',
  );
  // adnotacja przy dacie zachowana
  expect(redactPII('Data urodzenia: 1990-01-01 (wg aktu).').redacted).toBe(
    'Data urodzenia: [DATA-URODZENIA] (wg aktu).',
  );
});

// ── Precyzja po audycie wieloagentowym (nadmaskowanie prozy/układu) ──
test('nagłówek pola nad prozą NIE zjada zdania', () => {
  expect(redactPII('Ulica\nDroga publiczna wraz z chodnikami.').redacted).toBe(
    'Ulica\nDroga publiczna wraz z chodnikami.',
  );
  expect(redactPII('Imię i nazwisko wnioskodawcy wpisujemy w polu 1.\nDane niżej.').redacted).toBe(
    'Imię i nazwisko wnioskodawcy wpisujemy w polu 1.\nDane niżej.',
  );
});

test('puste pole formularza NIE przejmuje następnej etykiety/nagłówka', () => {
  expect(redactPII('Nazwisko:\nRozpoznanie\nastma', BEZ_ZDROWIA).redacted).toBe('Nazwisko:\nRozpoznanie\nastma');
  // z danymi o zdrowiu nazwisko dalej nie przejmuje nagłówka, a choroba po „Rozpoznanie” znika
  expect(redactPII('Nazwisko:\nRozpoznanie\nastma').redacted).toBe('Nazwisko:\nRozpoznanie\n[DANE O ZDROWIU]');
  expect(redactPII('Miejsce urodzenia:\nOddział Kardiologiczny').redacted).toBe(
    'Miejsce urodzenia:\nOddział Kardiologiczny',
  );
});

test('nazwisko na końcu wiersza NIE skleja się z następną linią', () => {
  expect(redactPII('dr Anna Nowak\nOddział: kardiologia').redacted).toBe(
    'dr [IMIĘ I NAZWISKO]\nOddział: kardiologia',
  );
});

test('para „rzeczownik/rola + nazwisko" zostawia rzeczownik, maskuje nazwisko', () => {
  expect(redactPII('Pracownik Kowalski otrzymał premię.').redacted).toBe(
    'Pracownik [IMIĘ I NAZWISKO] otrzymał premię.',
  );
  expect(redactPII('Zakład Usługowy Kowalski').redacted).toBe('Zakład Usługowy [IMIĘ I NAZWISKO]');
  // rzadkie imię + nazwisko nadal maskowane w całości (recall zachowany)
  expect(redactPII('Świętomira Gzowska').redacted).toBe('[IMIĘ I NAZWISKO]');
});

test('eponimy medyczne i nazwy ulic (sufiks -ski) NIE są maskowane jako osoby', () => {
  expect(redactPII('Zdiagnozowano chorobę Leśniowskiego-Crohna.', BEZ_ZDROWIA).redacted).toBe(
    'Zdiagnozowano chorobę Leśniowskiego-Crohna.',
  );
  // z danymi o zdrowiu eponim znika jako choroba, nie jako osoba
  expect(redactPII('Zdiagnozowano chorobę Leśniowskiego-Crohna.').redacted).toBe('Zdiagnozowano [DANE O ZDROWIU].');
  expect(redactPII('Dodatni objaw Babińskiego.').redacted).toBe('Dodatni objaw Babińskiego.');
  expect(redactPII('Mieszka przy ulica Puławska.').redacted).toBe('Mieszka przy ulica Puławska.');
  // kontrola: prawdziwe nazwisko w odmianie nadal łapane
  expect(redactPII('sprawę Gzowskiego przekazano').redacted).toContain('[IMIĘ I NAZWISKO]');
});

test('instytucjonalne przymiotniki (-ski) NIE są maskowane', () => {
  expect(redactPII('Zleceniodawca: Ogólnopolski Związek Pracodawców').redacted).toContain(
    'Ogólnopolski Związek',
  );
  expect(redactPII('ukończył Uniwersytet Jagielloński').redacted).toBe('ukończył Uniwersytet Jagielloński');
});
test('kod waluty + kwota NIE jest mylony z dowodem', () => {
  expect(redactPII('PLN 123456').redacted.includes('[NR-DOWODU]')).toBe(false);
  expect(redactPII('EUR 250000').redacted.includes('[NR-DOWODU]')).toBe(false);
});
test('małe litery + 6 cyfr bez sumy kontrolnej NIE są maskowane', () => {
  // „abc123456" (małe) bez poprawnej sumy → zostaje (mniej fałszywych trafień).
  expect(redactPII('kod abc123456 systemu').redacted.includes('[NR-DOWODU]')).toBe(false);
});

// ── Imiona w odmianie (nie tylko mianownik) ──
test('imię w narzędniku + nazwisko (Anną Kowalską) maskowane w całości', () => {
  const r = redactPII('Anną Kowalską, zwaną dalej');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Anną')).toBe(false);
});
test('imię męskie w narzędniku (Janem Kowalskim) maskowane', () => {
  expect(redactPII('podpisano z Janem Nowakiem').redacted.includes('Janem')).toBe(false);
});
test('imię w bierniku (Annę Wiśniewską) maskowane', () => {
  const r = redactPII('reprezentowaną przez Annę Wiśniewską');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Annę')).toBe(false);
});
test('encje prawne z dwóch słów NIE są maskowane jako imię w odmianie', () => {
  for (const t of ['Sąd Najwyższy', 'Kodeks Cywilny', 'Ministerstwo Cyfryzacji', 'Nowy Rok']) {
    expect(redactPII(t).redacted.includes('[IMIĘ I NAZWISKO]')).toBe(false);
  }
});
test('miasto po przyimku NIE jest maskowane (zamieszkała w Warszawie)', () => {
  expect(redactPII('zamieszkałą w Warszawie przy ulicy').redacted.includes('[IMIĘ I NAZWISKO]')).toBe(false);
});

// ── Adres bez prefiksu „ul.", rozpoznany po sąsiedztwie kodu pocztowego ──
test('ulica bez „ul." przed kodem pocztowym maskowana (Królewska 27)', () => {
  const r = redactPII('Królewska 27, 00-060 Warszawa');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted).toContain('[KOD-POCZTOWY]');
  expect(r.redacted.includes('Królewska 27')).toBe(false);
});
test('wielowyrazowa ulica bez prefiksu (Aleje Jerozolimskie 100)', () => {
  const r = redactPII('Aleje Jerozolimskie 100, 00-807 Warszawa');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('Jerozolimskie')).toBe(false);
});
test('„Rozdział 5"/„Załącznik 2" NIE są adresem (brak kodu pocztowego obok)', () => {
  expect(redactPII('Rozdział 5, zgodnie z ustawą').redacted.includes('[ADRES]')).toBe(false);
  expect(redactPII('Załącznik 2 do pisma').redacted.includes('[ADRES]')).toBe(false);
});

// ── Ulica zaczynająca się od liczby lub skrótu rangi/tytułu ──
test('ulica z liczbą w nazwie („ul. 3 Maja 1")', () => {
  const r = redactPII('mieszka przy ul. 3 Maja 1');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('3 Maja')).toBe(false);
});
test('ulica z liczbą dwucyfrową („ul. 11 Listopada 5/3")', () => {
  const r = redactPII('ul. 11 Listopada 5/3');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('Listopada')).toBe(false);
});
test('aleja z liczbą („al. 3 Maja 12")', () => {
  const r = redactPII('al. 3 Maja 12');
  expect(r.redacted).toContain('[ADRES]');
});
test('ulica ze skrótem rangi („ul. gen. Andersa 5")', () => {
  const r = redactPII('ul. gen. Andersa 5');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('Andersa')).toBe(false);
});
test('ulica ze skrótem „ks." („ul. ks. Popiełuszki 3")', () => {
  const r = redactPII('ul. ks. Popiełuszki 3');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('Popiełuszki')).toBe(false);
});
test('zwykła ulica nadal działa (regresja)', () => {
  const r = redactPII('ul. Marszałkowska 10/5');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('Marszałkowska')).toBe(false);
});

// ── MIEJSCOWOŚĆ — miasto po kodzie pocztowym (kotwica = kod), nie w tekście ──
test('miasto po kodzie pocztowym maskowane (Warszawa)', () => {
  const r = redactPII('Królewska 27, 00-060 Warszawa');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Warszawa')).toBe(false);
  // pełny adres schodzi do trzech kotwic, nic nie wycieka
  expect(r.redacted).toBe('[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]');
});
test('miasto po kodzie z prefiksem „ul." (Kraków)', () => {
  const r = redactPII('ul. Floriańska 3, 31-000 Kraków');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Kraków')).toBe(false);
});
test('miasto WIELOWYRAZOWE po kodzie (Nowy Sącz) — oba człony', () => {
  const r = redactPII('Zamieszkały: 33-300 Nowy Sącz, ul. Długa 5');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Nowy')).toBe(false);
  expect(r.redacted.includes('Sącz')).toBe(false);
});
test('miasto z myślnikiem po kodzie (Bielsko-Biała) — jeden token', () => {
  const r = redactPII('adres: 43-300 Bielsko-Biała');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Bielsko')).toBe(false);
});
test('zdanie po miejscowości NIE jest pożerane (kropka granicą)', () => {
  const r = redactPII('Nadano w 00-950 Warszawa. Sprawę rozpatrzył sąd.');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted).toContain('Sprawę rozpatrzył sąd');
});
test('drugi wyraz spoza słownika NIE jest doklejany (Warszawa Zarząd)', () => {
  const r = redactPII('00-950 Warszawa Zarząd Dróg Miejskich');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted).toContain('Zarząd Dróg Miejskich');
});
test('miasto: marker zamieszkania maskuje, zwykły czasownik/proza nie', () => {
  // „mieszka w" to marker zamieszkania → miasto maskowane; „pracuje w" to nie marker → zostaje
  expect(redactPII('Powód mieszka w Warszawie i pracuje w Krakowie').redacted).toBe(
    'Powód mieszka w [MIEJSCOWOŚĆ] i pracuje w Krakowie',
  );
  // czysta proza / instytucja → nie maskujemy (precyzja)
  expect(redactPII('Spotkanie odbędzie się w Łodzi.').redacted).toBe('Spotkanie odbędzie się w Łodzi.');
  expect(redactPII('Sąd Okręgowy w Katowicach').redacted).toBe('Sąd Okręgowy w Katowicach');
});
test('miasto w kontekście adresu/zamieszkania jest maskowane', () => {
  // po zamaskowanym adresie bez kodu: „[ADRES], Warszawa"
  expect(redactPII('ul. Kwiatowa 5, Warszawa').redacted).toBe('[ADRES], [MIEJSCOWOŚĆ]');
  // markery zamieszkania
  expect(redactPII('zamieszkały w Krakowie przy ul. Długiej').redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(redactPII('mieszka w Sopocie od 2010 roku').redacted).toBe('mieszka w [MIEJSCOWOŚĆ] od 2010 roku');
  expect(redactPII('zam. w Rzeszowie').redacted).toBe('zam. w [MIEJSCOWOŚĆ]');
  expect(redactPII('miejsce zamieszkania: Białystok').redacted).toBe('miejsce zamieszkania: [MIEJSCOWOŚĆ]');
  // kraj/region i lokal nie są miastem po markerze
  expect(redactPII('zamieszkały w Polsce').redacted).toBe('zamieszkały w Polsce');
});
test('marker zamieszkania NIE maskuje instytucji ani ulicy (bramka słownikowa)', () => {
  // słowo po markerze, które nie jest znanym miastem → zostaje (instytucja/placówka/ulica)
  expect(redactPII('Interesant mieszka w Sądzie Rejonowym').redacted).toBe('Interesant mieszka w Sądzie Rejonowym');
  expect(redactPII('zamieszkały w Areszcie Śledczym').redacted).toBe('zamieszkały w Areszcie Śledczym');
  expect(redactPII('zamieszkały w Zakładzie Karnym').redacted).toBe('zamieszkały w Zakładzie Karnym');
  // ulica po markerze — nie miasto; adres zdejmie passAddress, tu bez korupcji „[MIEJSCOWOŚĆ]c"
  expect(redactPII('Zameldowany: Plac Wolności 2').redacted.includes('[MIEJSCOWOŚĆ]')).toBe(false);
  // miasto wielowyrazowe po markerze
  expect(redactPII('zamieszkały w Zielonej Górze').redacted).toContain('[MIEJSCOWOŚĆ]');
});
test('nazwa sądu z miastem NIE jest ruszana (Warszawy-Śródmieścia)', () => {
  const t = 'Sąd Rejonowy dla Warszawy-Śródmieścia rozpatrzył sprawę';
  expect(redactPII(t).redacted).toBe(t);
});
test('MIEJSCOWOŚĆ ma osobny przełącznik (wyłączona ⇒ miasto zostaje)', () => {
  const r = redactPII('00-060 Warszawa', { types: ['KOD-POCZTOWY'] });
  expect(r.redacted).toContain('[KOD-POCZTOWY]');
  expect(r.redacted.includes('[MIEJSCOWOŚĆ]')).toBe(false);
  expect(r.redacted).toContain('Warszawa');
});
test('miejscowość — idempotencja (drugi przebieg nic nie psuje)', () => {
  const once = redactPII('Królewska 27, 00-060 Warszawa').redacted;
  expect(redactPII(once).redacted).toBe(once);
});

// ── MIEJSCOWOŚĆ przed adresem bez kodu (słownik miast, tylko w pozycji „…, ul.") ──
test('miasto przed adresem bez kodu (Warszawa, ul. …)', () => {
  const r = redactPII('Warszawa, ul. Królewska 27');
  expect(r.redacted).toBe('[MIEJSCOWOŚĆ], [ADRES]');
});
test('miasto WIELOWYRAZOWE przed adresem bez kodu (Zielona Góra, ul. …)', () => {
  const r = redactPII('Zielona Góra, ul. Długa 5');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Zielona')).toBe(false);
  expect(r.redacted.includes('Góra')).toBe(false);
});
test('forma zależna miasta przed adresem (w Poznaniu, ul. …)', () => {
  const r = redactPII('Lokal w Poznaniu, ul. Długa 5');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Poznaniu')).toBe(false);
  // Przy lokalu adres sądu nie jest siedzibą, więc znika razem z miastem, a nazwa sądu zostaje.
  const s = redactPII('Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2 m. 4');
  expect(s.redacted).toBe('Sąd Okręgowy w [MIEJSCOWOŚĆ], [ADRES]');
  // Siedziba sądu (ulica bez lokalu za jego nazwą) zostaje jawna razem z miastem (grupa G7 ewaluacji).
  expect(redactPII('Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2').redacted).toBe('Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2');
});
test('miasto z myślnikiem przed adresem (Kędzierzyn-Koźle, ul. …)', () => {
  const r = redactPII('Kędzierzyn-Koźle, ul. Rynek 2');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Kędzierzyn')).toBe(false);
});
test('ogon nazwy instytucji przed adresem NIE jest miastem (Zarząd Dróg Miejskich, ul. …)', () => {
  const r = redactPII('Zarząd Dróg Miejskich, ul. Chmielna 5');
  expect(r.redacted.includes('[MIEJSCOWOŚĆ]')).toBe(false);
  expect(r.redacted).toContain('Zarząd Dróg Miejskich');
});
test('słownik miast NIE działa w wolnym tekście (bez „, ul./[ADRES]")', () => {
  const r = redactPII('Sprawa dotyczy Warszawy oraz Krakowa i Poznania');
  expect(r.redacted.includes('[MIEJSCOWOŚĆ]')).toBe(false);
});
test('miasto przed adresem — idempotencja', () => {
  const once = redactPII('Warszawa, ul. Królewska 27').redacted;
  expect(redactPII(once).redacted).toBe(once);
});
test('miasto przed adresem respektuje przełącznik MIEJSCOWOŚĆ', () => {
  const r = redactPII('Warszawa, ul. Długa 5', { types: ['ADRES'] });
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('[MIEJSCOWOŚĆ]')).toBe(false);
  expect(r.redacted).toContain('Warszawa');
});

// ── Odwrócona kolejność „Nazwisko Imię" (nagłówki e-maili Outlook) ──
test('„Nazwisko Imię" (Kowalska Ewa) maskowane w całości', () => {
  const r = redactPII('Kowalska Ewa');
  expect(r.redacted).toBe('[IMIĘ I NAZWISKO]');
});
test('nieznane nazwisko + znane imię (Ejkszto Anna) maskowane', () => {
  const r = redactPII('From: Ejkszto Anna');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Ejkszto')).toBe(false);
  expect(r.redacted.includes('Anna')).toBe(false);
});
test('encje prawne w kolejności odwróconej NIE są maskowane', () => {
  for (const t of ['Sąd Najwyższy', 'Kodeks Cywilny', 'Ministerstwo Cyfryzacji', 'Umowa najmu']) {
    expect(redactPII(t).redacted.includes('[IMIĘ I NAZWISKO]')).toBe(false);
  }
});
test('„Pani Anna" zachowuje tytuł, maskuje imię', () => {
  const r = redactPII('Pani Anna');
  expect(r.redacted).toContain('Pani');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
});

// ── Dwa imiona + nazwisko (nazwisko nie może zostać jawne) ──
test('dwa imiona w odmianie + nazwisko (Moniką Ewą Nojszewską) — jedna maska', () => {
  const r = redactPII('Moniką Ewą Nojszewską, zwaną dalej');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Nojszewską')).toBe(false);
  expect(r.redacted.includes('Ewą')).toBe(false);
  expect((r.redacted.match(/\[IMIĘ I NAZWISKO\]/g) ?? []).length).toBe(1);
});
test('dwa imiona (mianownik) + nazwisko — nazwisko zamaskowane', () => {
  expect(redactPII('Jan Maria Rokita').redacted.includes('Rokita')).toBe(false);
  expect(redactPII('Monika Ewa Nojszewska').redacted.includes('Nojszewska')).toBe(false);
});
test('wyraz przed imieniem zostaje, para imię+nazwisko maskowana', () => {
  expect(redactPII('Wczoraj Jan Kowalski przyszedł').redacted).toBe('Wczoraj [IMIĘ I NAZWISKO] przyszedł');
});

// ── Anty-nadmaskowanie: realny tekst urzędowy/nazwy własne nie mogą być ruszane ──
// (blokada regresji dla agresywnych reguł imion/dowodów — nadmaskowanie niszczy sens pisma)
test('instytucje, programy i nazwy własne pozostają nietknięte', () => {
  const clean = [
    'Zgodnie z art. 123 ust. 2 ustawy o finansach publicznych.',
    'Ministerstwo Cyfryzacji oraz Biuro Budżetowo-Finansowe.',
    'Program Operacyjny Polska Cyfrowa',
    'Prezydent Rzeczypospolitej Polskiej',
    'Bank Gospodarstwa Krajowego',
    'Główny Urząd Statystyczny',
    'Krajowy Plan Odbudowy',
    'Sąd Rejonowy dla Warszawy-Śródmieścia',
    'Narodowy Bank Polski',
    'Nowy Rok obchodzony jest pierwszego stycznia.',
    'Faktura VAT numer 445566 z tytułu usług.',
    'Kwota 250000 PLN zostanie przekazana.',
    'Polski Ład',
    'Adam poszedł do sklepu',
  ];
  for (const t of clean) expect(redactPII(t).redacted).toBe(t);
});

// ── Samodzielne nazwiska ze słownika (passPersonSoloDict) ──
test('nazwisko solo w odmianie — dopełniacz maskowany', () => {
  const r = redactPII('Sprawę Kowalskiego przekazano do sądu');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Kowalskiego')).toBe(false);
});
test('nazwisko solo — forma żeńska -ska maskowana', () => {
  const r = redactPII('Zeznanie złożyła Wiśniewska w czwartek');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('nazwisko solo — celownik rzeczownikowy (Nowakowi)', () => {
  const r = redactPII('Nowakowi doręczono wezwanie');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Nowakowi')).toBe(false);
});
test('nazwisko solo — liczba mnoga (Kowalscy)', () => {
  const r = redactPII('Kowalscy odwołali się od decyzji');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
});
test('homonim solo NIE jest maskowany (Wilk, Mazurek)', () => {
  const r = redactPII('Wilk biegał po lesie, a Mazurek wielkanocny był pyszny');
  expect(r.redacted.includes('[IMIĘ I NAZWISKO]')).toBe(false);
});
test('homonim Z imieniem nadal maskowany (Jan Wilk)', () => {
  const r = redactPII('Jan Wilk mieszka w Poznaniu');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Wilk')).toBe(false);
});
test('małe litery NIE są nazwiskiem (kowalski jako przymiotnik)', () => {
  const q = 'zawód kowalski wymaga siły';
  expect(redactPII(q).redacted).toBe(q);
});
// ── Imię i nazwisko małymi literami (passPersonPairs) — imię ze słownika + nazwisko morfologiczne ──
test('para małymi literami: imię ze słownika + nazwisko (jan kowalski)', () => {
  const r = redactPII('jan kowalski');
  expect(r.redacted).toBe('[IMIĘ I NAZWISKO]');
});
test('para małymi literami: nazwisko dwuczłonowe (anna kowalska-nowak)', () => {
  const r = redactPII('anna kowalska-nowak');
  expect(r.redacted).toBe('[IMIĘ I NAZWISKO]');
});
test('para małymi literami po przyimku (od jan kowalski dostałem list)', () => {
  const r = redactPII('od jan kowalski dostałem list');
  expect(r.redacted).toBe('od [IMIĘ I NAZWISKO] dostałem list');
});
test('dwie osoby małymi literami w jednym ciągu', () => {
  const r = redactPII('do anna nowak i piotr wiśniewski');
  expect(r.redacted).toBe('do [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO]');
});
test('proza małymi literami NIE jest nadmaskowana', () => {
  for (const p of [
    'mam ochotę na kawę ale ala woli herbatę',
    'polski rynek pracy zmienia się szybko',
    'to był ciężki tydzień pełen spotkań',
    'zielona góra świeci jasno nad miastem',
    'jan polski dokument leżał na biurku',
  ]) {
    expect(redactPII(p).redacted).toBe(p);
  }
});
// ── E-mail z polską diakrytyką w części lokalnej — maskuj w całości (bez wycieku fragmentu) ──
test('e-mail z „ś" w części lokalnej maskowany w całości', () => {
  const r = redactPII('e-mail: piotr.wiśniewski-nowak@poczta.pl');
  expect(r.redacted).toBe('e-mail: [EMAIL]');
});
// ── Kod pocztowy bez myślnika przy kotwicy adresowej (passPostalNoHyphen) ──
test('kod pocztowy bez myślnika po adresie (65048 Zielona Góra)', () => {
  const r = redactPII('ul. Krótka 5, 65048 Zielona Góra');
  expect(r.redacted).toBe('[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]');
});
test('kod pocztowy bez myślnika w nowej linii adresu', () => {
  const r = redactPII('ul. Krótka 5\n65048 Zielona Góra');
  expect(r.redacted).toBe('[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]');
});
test('5 cyfr BEZ kotwicy adresowej NIE są kodem pocztowym', () => {
  for (const q of ['Kwota 50000 Euro do zapłaty', 'Faktura 12345 Netto']) {
    expect(redactPII(q).redacted).toBe(q);
  }
});
test('passPersonSoloDict nie psuje idempotencji', () => {
  const once = redactPII('Sprawę Kowalskiego i Wiśniewskiej umorzono').redacted;
  expect(redactPII(once).redacted).toBe(once);
});

// ── Nazwiska rozpoznane morfologicznie (spoza słownika: -ski/-cki/-icz/-czyk) ──
test('rzadkie nazwisko solo w mianowniku (Fiołkowska)', () => {
  const r = redactPII('Fiołkowska wygrała przetarg na dostawę mebli.');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Fiołkowska')).toBe(false);
});
test('rzadkie nazwisko solo w dopełniaczu (Gzowskiego)', () => {
  const r = redactPII('list od Gzowskiego leżał na biurku tydzień');
  expect(r.redacted.includes('Gzowskiego')).toBe(false);
});
test('rzadkie nazwisko -icz w odmianie (Bąkiewiczowi)', () => {
  const r = redactPII('Bąkiewiczowi zależało na szybkiej wypłacie.');
  expect(r.redacted.includes('Bąkiewiczowi')).toBe(false);
});
test('rzadkie nazwisko -czyk w odmianie (Zdrojewczyka)', () => {
  const r = redactPII('sprawę Zdrojewczyka przekazano do prokuratury');
  expect(r.redacted.includes('Zdrojewczyka')).toBe(false);
});
test('para rzadkie imię + rzadkie nazwisko (Świętomira Gzowska) — oba maskowane', () => {
  const r = redactPII('Świętomira Gzowska przyszła na przesłuchanie.');
  expect(r.redacted.includes('Świętomira')).toBe(false);
  expect(r.redacted.includes('Gzowska')).toBe(false);
});
test('nazwisko dwuczłonowe morfologiczne (Rzepeckiej-Gil)', () => {
  const r = redactPII('opinia Rzepeckiej-Gil była druzgocąca');
  expect(r.redacted.includes('Rzepeckiej')).toBe(false);
});
test('małżonkowie o wspólnym nazwisku (Anna i Jan Kowalscy) — nic nie wycieka', () => {
  const r = redactPII('Anna i Jan Kowalscy kupili mieszkanie na osiedlu.');
  expect(r.redacted.includes('Anna')).toBe(false);
  expect(r.redacted.includes('Jan')).toBe(false);
  expect(r.redacted.includes('Kowalscy')).toBe(false);
});

// ── Anty-nadmaskowanie morfologiczne: przymiotnik w nazwie instytucji/geo nie jest nazwiskiem ──
test('nazwy instytucji z przymiotnikiem -ski/-cki pozostają nietknięte', () => {
  const clean = [
    'Uniwersytet Warszawski ogłosił konkurs.',
    'Izba Lekarska wydała opinię.',
    'Bank Śląski przygotował ofertę.',
    'Sąd Okręgowy w Krakowie wydał wyrok.',
    'Narodowy Bank Polski obniżył stopy.',
    'Politechnika Śląska otworzyła nabór.',
  ];
  for (const t of clean) expect(redactPII(t).redacted).toBe(t);
});
test('rzeczownik przed nazwiskiem w dopełniaczu ZOSTAJE (Zaległości Trzebiatowskiego)', () => {
  const r = redactPII('Zaległości Trzebiatowskiego rosły z miesiąca na miesiąc.');
  expect(r.redacted).toContain('Zaległości'); // rzeczownik pospolity — nie nazwisko
  expect(r.redacted.includes('Trzebiatowskiego')).toBe(false); // nazwisko zamaskowane
});

// ── Poprawki precyzji z audytu optymalizacyjnego (v0.30) ──
test('passPersonPairs: zwykły wyraz + imię NIE jest maskowany (Wczoraj Anna, Umowa Marii)', () => {
  expect(redactPII('Wczoraj Anna wróciła z urlopu.').redacted).toBe('Wczoraj Anna wróciła z urlopu.');
  expect(redactPII('Umowa Marii została podpisana.').redacted).toBe('Umowa Marii została podpisana.');
});
test('passPersonPairs: „Nazwisko Imię" w nagłówku e-maila nadal maskowane (From: Ejkszto Anna)', () => {
  const r = redactPII('From: Ejkszto Anna');
  expect(r.redacted.includes('Ejkszto')).toBe(false);
});
test('„Komitet Obywatelski" / „Hufiec Harcerski" NIE są osobą', () => {
  expect(redactPII('Komitet Obywatelski poparł uchwałę.').redacted).toBe('Komitet Obywatelski poparł uchwałę.');
});
test('regionalne i pospolite przymiotniki -ski/-cki nietknięte', () => {
  expect(redactPII('Bieszczadzki Park Narodowy wprowadził zakaz.').redacted).toContain('Bieszczadzki Park Narodowy');
  expect(redactPII('Niski poziom wody w rzece.').redacted).toBe('Niski poziom wody w rzece.');
});
test('miesiąc „Maja" nie jest imieniem (Pierwszego Maja)', () => {
  expect(redactPII('Zebranie odbyło się Pierwszego Maja.').redacted).toBe('Zebranie odbyło się Pierwszego Maja.');
});
test('„Pani Minister"/„Pan Wojewoda Mazowiecki" — sama rola/tytuł zostaje', () => {
  expect(redactPII('Pani Minister podpisała rozporządzenie.').redacted).toBe('Pani Minister podpisała rozporządzenie.');
  expect(redactPII('Pan Wojewoda Mazowiecki wydał decyzję.').redacted).toBe('Pan Wojewoda Mazowiecki wydał decyzję.');
});
test('„Pan Dyrektor Kowalski" — rola zostaje, nazwisko maskowane', () => {
  const r = redactPII('Pan Dyrektor Kowalski podpisał pismo.');
  expect(r.redacted).toContain('Pan Dyrektor');
  expect(r.redacted.includes('Kowalski')).toBe(false);
});
test('nazwisko słownikowe z myślnikiem (Nowak-Schmidt) maskowane', () => {
  const r = redactPII('Pozew wniosła Nowak-Schmidt.');
  expect(r.redacted.includes('Nowak-Schmidt')).toBe(false);
});

// ── Regresje z benchmarku (docs/BENCHMARK.md, 2026-07-04) ──
test('REGON ze złą sumą przy etykiecie „REGON" → [REGON] mimo złej sumy (nie telefon)', () => {
  // v0.44: silna etykieta „REGON" maskuje mimo złej sumy kontrolnej (i nie ląduje w telefonie).
  const r = redactPII('Firma o REGON 123456784 w rejestrze');
  expect(r.redacted.includes('[TELEFON]')).toBe(false);
  expect(r.redacted).toContain('[REGON]');
  expect(r.redacted).not.toContain('123456784');
});

// ── v0.44: telefon w nawiasach + maskowanie ID przy silnej etykiecie mimo złej sumy ──
test('telefon w nawiasach z prefiksem +48 maskowany', () => {
  expect(redactPII('tel. +48 (501) 234-567').redacted).toBe('tel. [TELEFON]');
});
test('telefon w nawiasach z kontekstem (bez +48)', () => {
  const r = redactPII('tel. (22) 621-02-03 zadzwoń');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted).not.toContain('621');
});
test('PESEL/NIP/konto ze złą sumą przy silnej etykiecie (też z kwalifikatorem) maskowane', () => {
  expect(redactPII('PESEL 90010112344').redacted).toBe('PESEL [PESEL]');
  expect(redactPII('PESEL wnioskodawcy: 90010112344').redacted).toContain('[PESEL]');
  expect(redactPII('NIP 9452176998').redacted).toBe('NIP [NIP]');
  expect(redactPII('NIP działalności:\n9452176998').redacted).not.toContain('9452176998');
  const konto = redactPII('Konto:\nPL12 1020 5558 1111 2222 3333 4444');
  expect(konto.redacted).toContain('[NR-KONTA]');
  expect(konto.redacted).not.toContain('PL12');
});
test('PESEL bez etykiety i ze złą sumą NIE jest maskowany (precyzja)', () => {
  expect(redactPII('Wartość 90010112344 w logu importu').redacted).toContain('90010112344');
});

// ── v0.44: nowe typy PII ──
test('TOKEN (JWT) maskowany', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc-DEF_123';
  const r = redactPII('Authorization: ' + jwt);
  expect(r.redacted).toContain('[TOKEN]');
  expect(r.redacted).not.toContain('eyJ');
});
test('MAC maskowany (nie mylony z IPv6)', () => {
  expect(redactPII('MAC: 00:1A:2B:3C:4D:5E').redacted).toBe('MAC: [MAC]');
});
test('IPv4 maskowany, ale numer wersji NIE (precyzja)', () => {
  expect(redactPII('IP: 192.168.1.20').redacted).toBe('IP: [IP]');
  expect(redactPII('wersja 1.2.3.4 aplikacji').redacted).toContain('1.2.3.4');
});
test('IPv6 maskowany', () => {
  const r = redactPII('IPv6: 2001:db8::8a2e:370:7334');
  expect(r.redacted).toContain('[IP]');
  expect(r.redacted).not.toContain('8a2e');
});
test('VIN maskowany (kontekst i strukturalnie)', () => {
  expect(redactPII('VIN: WAUZZZ8V4JA123456').redacted).toContain('[VIN]');
  expect(redactPII('Nadwozie WAUZZZ8V4JA123456 sprawne').redacted).toContain('[VIN]');
});
test('prawo jazdy maskowane z kontekstem; „kategorii B" bez cyfry NIE', () => {
  expect(redactPII('Prawo jazdy:\nKR1234567').redacted).toContain('[PRAWO-JAZDY]');
  expect(redactPII('Prawo jazdy kategorii B').redacted).toContain('kategorii');
});
test('prawo jazdy ze slashami maskowane W CAŁOŚCI (bez wycieku fragmentu)', () => {
  const r = redactPII('Prawo jazdy: 12345/67/8901');
  expect(r.redacted).toContain('[PRAWO-JAZDY]');
  expect(r.redacted).not.toMatch(/\d/); // żaden fragment numeru nie zostaje
  // wartość po numerze nie jest pożerana
  const r2 = redactPII('Prawo jazdy nr KR1234567 wydane w 2020 roku.');
  expect(r2.redacted).toContain('[PRAWO-JAZDY]');
  expect(r2.redacted).toContain('wydane');
});
test('nr rejestracyjny maskowany z kontekstem', () => {
  const r = redactPII('Nr rejestracyjny:\nWI1234K');
  expect(r.redacted).toContain('[NR-REJESTRACYJNY]');
  expect(r.redacted).not.toContain('WI1234K');
});
test('nowe typy respektują options.types (wyłączanie)', () => {
  expect(redactPII('IP: 192.168.1.20', { types: [] }).redacted).toBe('IP: 192.168.1.20');
  expect(redactPII('VIN: WAUZZZ8V4JA123456', { types: ['MAC'] }).redacted).toContain('WAUZZZ8V4JA123456');
});
test('„ur. DD.MM.RRRR" maskowane (trailing \\b po kropce nie działał)', () => {
  const r = redactPII('Powód, ur. 12.05.1985, wnosi o zapłatę');
  expect(r.redacted).toContain('[DATA-URODZENIA]');
  expect(r.redacted.includes('12.05.1985')).toBe(false);
});
test('adres w formie zależnej „na ulicy …" maskowany', () => {
  const r = redactPII('Mieszka na ulicy Krakowskie Przedmieście 26/28');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted.includes('26/28')).toBe(false);
});
test('nazwisko dwuczłonowe po wyzwalaczu maskowane W CAŁOŚCI', () => {
  const r = redactPII('Pan Habdank-Wojewódzki nie odebrał pisma');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Wojewódzki')).toBe(false);
  expect(r.redacted).toContain('nie odebrał');
});

// ── Pseudonimizacja: spójne etykiety [OSOBA-X] ──
test('pseudonimy — ta sama osoba w odmianie dostaje tę samą etykietę', () => {
  const r = redactPII('Kowalski złożył pozew, a sąd wezwał Kowalskiego ponownie', {
    pseudonyms: true,
  });
  expect(r.redacted.match(/\[OSOBA-A\]/g)?.length).toBe(2);
  expect(r.redacted.includes('[OSOBA-B]')).toBe(false);
});
test('pseudonimy — różne osoby dostają różne etykiety', () => {
  const r = redactPII('Nowak pozwał Wiśniewskiego o zapłatę', { pseudonyms: true });
  expect(r.redacted).toContain('[OSOBA-A]');
  expect(r.redacted).toContain('[OSOBA-B]');
});
test('pseudonimy — para „Imię Nazwisko” i solo-odmiana spójne', () => {
  const r = redactPII('Jan Kowalski wynajął lokal. Kowalskiemu doręczono wypowiedzenie.', {
    pseudonyms: true,
  });
  expect(r.redacted.match(/\[OSOBA-A\]/g)?.length).toBe(2);
  expect(r.redacted.includes('OSOBA-B')).toBe(false);
});
test('pseudonimy — wyzwalacz „Pan” zachowuje sens zdania', () => {
  const r = redactPII('Pan Wiśniewski nie zapłacił czynszu', { pseudonyms: true });
  expect(r.redacted).toContain('[OSOBA-A]');
  expect(r.redacted).toContain('nie zapłacił');
});
test('pseudonimy — wyłączone domyślnie (stara maska)', () => {
  const r = redactPII('Jan Kowalski mieszka tu');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('OSOBA')).toBe(false);
});
test('pseudonimy — idempotencja (drugi przebieg nic nie zmienia)', () => {
  const once = redactPII('Nowak i Wiśniewski oraz PESEL 44051401359', { pseudonyms: true }).redacted;
  expect(redactPII(once, { pseudonyms: true }).redacted).toBe(once);
});

// ── Opcje: wybór typów i własne placeholdery ──
test('options.types — maskuje TYLKO wskazane typy', () => {
  const r = redactPII('PESEL 44051401359, mail x@y.pl, Jan Kowalski', { types: ['PESEL'] });
  expect(r.redacted).toContain('[PESEL]');
  expect(r.redacted).toContain('x@y.pl');
  expect(r.redacted).toContain('Jan Kowalski');
  expect(r.found.map((f) => f.type)).toEqual(['PESEL']);
});

test('options.types — pusta lista nic nie maskuje', () => {
  const input = 'PESEL 44051401359, mail x@y.pl';
  const r = redactPII(input, { types: [] });
  expect(r.redacted).toBe(input);
  expect(r.found.length).toBe(0);
});

test('options.masks — własny placeholder, reszta domyślna', () => {
  const r = redactPII('PESEL 44051401359, mail x@y.pl', { masks: { PESEL: '[UKRYTO]' } });
  expect(r.redacted).toContain('[UKRYTO]');
  expect(r.redacted).toContain('[EMAIL]');
});

// Własna maska zmienia tylko tekst placeholdera: kotwice i domknięcia, które czytają już wstawione
// maski, muszą widzieć maskę z options.masks tak samo jak domyślną.
const OWN_MASKS = { IMIE: '[OSOBA]', ADRES: '[ULICA]', MIEJSCOWOSC: '[MIASTO]', 'KOD-POCZTOWY': '[KOD]', 'DATA-UR': '[URODZINY]' } as const;
const OWN_TO_DEFAULT: Record<string, string> = {
  '[OSOBA]': '[IMIĘ I NAZWISKO]',
  '[ULICA]': '[ADRES]',
  '[MIASTO]': '[MIEJSCOWOŚĆ]',
  '[KOD]': '[KOD-POCZTOWY]',
  '[URODZINY]': '[DATA-URODZENIA]',
};
const withOwnMasks = (s: string): string =>
  Object.entries(OWN_TO_DEFAULT).reduce((acc, [own, def]) => acc.split(def).join(own), redactPII(s).redacted);

test.each([
  ['IMIE: imię w wierszu nad maską', 'Sporządził Jan\nKowalski, dnia 3 marca.'],
  ['IMIE: imiona rodziców za maską', 'Jan Kowalski, syn Józefa i Marii, stawił się.'],
  ['IMIE: imiona rodziców za maską adresu (pokrewieństwo)', 'Mieszka przy ul. Polnej 5, syn Józefa i Marii był obecny.'],
  ['IMIE: imię doklejone podkreśleniem', 'Załącznik: Umowa_Kredytowa_Adam_Nowak.pdf w aktach.'],
  ['IMIE: pole formularza', 'Imię i nazwisko:\nJAN KOWALSKI'],
  ['ADRES: zamaskowana ulica za miastem', 'Ludzie mieszkający w Krakowie przy ul. Długiej 5 skarżą się na hałas.'],
  ['MIEJSCOWOSC: ogon przeniesienia za maską miasta', 'Kod: 00-950 Warsza-\nwa'],
  ['KOD-POCZTOWY: zamaskowany kod pod ulicą z patronem', 'Wysyłka: Jana Pawła II 5\n25-001 Kielce'],
])('options.masks — %s: wynik jak domyślny z innym tekstem maski', (_name, input) => {
  expect(redactPII(input, { masks: OWN_MASKS }).redacted).toBe(withOwnMasks(input));
});

test('options.masks — pole formularza dostaje własną maskę, nie domyślną', () => {
  const r = redactPII('Imię i nazwisko:\nJAN KOWALSKI\nData urodzenia: 12.03.1985\nUlica: Długa 5', { masks: OWN_MASKS });
  expect(r.redacted).toBe('Imię i nazwisko:\n[OSOBA]\nData urodzenia: [URODZINY]\nUlica: [ULICA]');
});

// Maska jest kotwicą tylko wtedy, gdy da się ją jednoznacznie rozpoznać: niepusta i różna od masek
// innych typów. Pusta maska pasuje wszędzie (domknięcia zjadałyby imiona firm i inicjały), a wspólna
// maska kilku typów myli adres czy miasto z osobą. Wtedy domknięcia na niej się nie uruchamiają.
const SAME_MASK = (m: string) => Object.fromEntries(Object.keys(MASK).map((t) => [t, m])) as Record<PiiType, string>;
test.each([
  ['pusta maska osoby: nazwa firmy z imieniem', { IMIE: '' }, 'Sklep Jagoda oferuje owoce. Firma Wiktoria Sp. z o.o. zatrudnia.'],
  ['pusta maska osoby: nazwa hotelu', { IMIE: '' }, 'Hotel Maria w centrum'],
  ['pusta maska osoby: punkty wyliczenia', { IMIE: '' }, 'wg pkt A. i B. uzasadnienia'],
  ['pusta maska osoby: N.N. i imiona rodziców', { IMIE: '' }, 'Ofiara N.N., s. Józefa i Marii'],
  ['puste maski adresu, kodu i miasta: nazwa sklepu nad adresem', { ADRES: '', 'KOD-POCZTOWY': '', MIEJSCOWOSC: '' }, 'Sklep Jagoda\nul. Polna 5\n30-001 Kraków'],
  ['wspólna maska [UKRYTE]: nazwa sklepu nad adresem', SAME_MASK('[UKRYTE]'), 'Sklep Jagoda\nul. Polna 5\n30-001 Kraków'],
  ['wspólna maska [UKRYTE]: nazwa kwiaciarni przed adresem', SAME_MASK('[UKRYTE]'), 'Kwiaciarnia Róża ul. Polna 5, Kraków'],
  ['wspólna maska [UKRYTE]: „s.” za maską adresu', SAME_MASK('[UKRYTE]'), 'Mieszka przy ul. Polnej 5, s. Józefa i Marii był obecny.'],
  ['wspólna maska ***: nazwa sklepu nad adresem', SAME_MASK('***'), 'Sklep Jagoda\nul. Polna 5\n30-001 Kraków'],
  ['wspólna maska ***: „s.” za maską adresu', SAME_MASK('***'), 'Mieszka przy ul. Polnej 5, s. Józefa i Marii był obecny.'],
] as const)('options.masks — %s: bez domknięć osoby', (_name, masks, input) => {
  const r = redactPII(input, { masks }).redacted;
  // wyrazy spoza danych osobowych zostają (wynik sprzed udostępnienia własnych masek kotwicom)
  for (const w of ['Jagoda', 'Wiktoria', 'Maria', 'A.', 'B.', 'Róża', 'Józefa', 'Marii', 'N.N.']) {
    if (input.includes(w)) expect(r).toContain(w);
  }
});

test('options.masks — wspólna maska: adres, kod i miasto dalej zamaskowane, nazwa firmy zostaje', () => {
  const masks = SAME_MASK('[UKRYTE]');
  expect(redactPII('Sklep Jagoda\nul. Polna 5\n30-001 Kraków', { masks }).redacted).toBe('Sklep Jagoda\n[UKRYTE]\n[UKRYTE] [UKRYTE]');
  expect(redactPII('Kwiaciarnia Róża ul. Polna 5, Kraków', { masks }).redacted).toBe('Kwiaciarnia Róża [UKRYTE], [UKRYTE]');
  expect(redactPII('Mieszka przy ul. Polnej 5, s. Józefa i Marii był obecny.', { masks }).redacted).toBe(
    'Mieszka przy [UKRYTE], s. Józefa i Marii był obecny.',
  );
});

// Własne maski podstawiane są po wykryciu: wynik to wynik domyślny z innym tekstem masek.
test.each([
  ['pusta maska osoby', { IMIE: '' }, 'Jan Kowalski, syn Józefa i Marii, stawił się.', ', syn  i , stawił się.'],
  ['puste maski', SAME_MASK(''), 'Sporządził Jan\nKowalski, ul. Polna 5, 30-001 Kraków.', 'Sporządził , ,  .'],
  ['spacja', SAME_MASK(' '), 'Hotel Maria, PESEL 44051401359.', 'Hotel Maria, PESEL  .'],
  ['łącznik', SAME_MASK('-'), 'Pan Jan Kowalski, tel. 512 345 678', 'Pan -, tel. -'],
  ['kropka', SAME_MASK('.'), 'Konto Kowalski.Jan, e-mail jan@x.pl', 'Konto ., e-mail .'],
  ['gwiazdki', SAME_MASK('***'), 'Anna Nowak z domu Wiśniewska', '*** z domu ***'],
  ['wspólna [UKRYTE]', SAME_MASK('[UKRYTE]'), 'Sklep Jagoda\nul. Polna 5\n30-001 Kraków', 'Sklep Jagoda\n[UKRYTE]\n[UKRYTE] [UKRYTE]'],
  ['maska z „$&”', { IMIE: '<$&>', PESEL: "$'" }, 'Jan Kowalski, PESEL 44051401359', "<$&>, PESEL $'"],
] as const)('options.masks — %s', (_n, masks, input, want) => {
  expect(redactPII(input, { masks }).redacted).toBe(want);
  expect(redactPII(input, { masks }).found).toEqual(redactPII(input).found);
});

test('options.masks — różne maski dla IBAN i NR-KONTA', () => {
  const masks = { IBAN: '[IBAN]', 'NR-KONTA': '[KONTO]' };
  expect(redactPII('IBAN PL61109010140000071219812874, nr konta: 61 1090 1014 0000 0712 1981 2875', { masks }).redacted).toBe(
    'IBAN [IBAN], nr konta: [KONTO]',
  );
});

// Ogon przeniesienia należy do nazwy miasta, więc znika razem z nią także przy pustej masce.
test('options.masks — pusta maska miasta obejmuje też ogon przeniesienia', () => {
  expect(redactPII('Kod: 00-950 Warsza-\nwa', { masks: { MIEJSCOWOSC: '' } }).redacted).toBe('Kod: [KOD-POCZTOWY] ');
});

test('options.masks — pusta maska adresu nie jest kotwicą kodu pocztowego bez myślnika', () => {
  expect(redactPII('Sprzedano 12345 Kraków i okolice.', { masks: { ADRES: '' } }).redacted).toBe(redactPII('Sprzedano 12345 Kraków i okolice.').redacted);
});

test('options.masks — maska e-maila kończąca się kropką nie udaje maski osoby', () => {
  expect(redactPII('Konto Kowalski.Jan zostało zablokowane.', { masks: { EMAIL: 'e-mail.' } }).redacted).toBe(
    'Konto [IMIĘ I NAZWISKO] zostało zablokowane.',
  );
});

// Maska bez nawiasów (różna od pozostałych) działa jak domyślna.
test.each([
  ['XXX', 'Jan Kowalski, syn Józefa i Marii, stawił się.'],
  ['XXX', 'Sporządził Jan\nKowalski, dnia 3 marca.'],
  ['XXX', 'Konto Kowalski.Jan zostało zablokowane.'],
  ['***', 'Jan Kowalski, syn Józefa i Marii, stawił się.'],
  ['OSOBA UKRYTA', 'Pełnomocnik: mec. J. Kowalski, Anna Nowak z d. Wiśniewska.'],
])('options.masks — maska osoby bez nawiasów „%s”: wynik jak domyślny', (mask, input) => {
  expect(redactPII(input, { masks: { IMIE: mask } }).redacted).toBe(redactPII(input).redacted.split('[IMIĘ I NAZWISKO]').join(mask));
});

test('options.masks — maska osoby bez nawiasów: ponowny przebieg nie zmienia wyniku', () => {
  for (const mask of ['XXX', 'OSOBA UKRYTA', '***']) {
    for (const input of ['Kowalski, Anna złożyła wniosek.', 'Zeznał Kowalski Jan Paweł, a potem Nowak Piotr.', 'Konto Kowalski.Jan zostało zablokowane.']) {
      const once = redactPII(input, { masks: { IMIE: mask } }).redacted;
      expect(redactPII(once, { masks: { IMIE: mask } }).redacted).toBe(once);
    }
  }
});

test('options — brak opcji identyczny z domyślnym wywołaniem', () => {
  const input = 'PESEL 44051401359, NIP 123-456-32-18, Jan Kowalski, ul. Polna 12/3, x@y.pl';
  expect(redactPII(input, {}).redacted).toBe(redactPII(input).redacted);
});

// ============================================================================
// Poprawki po raporcie testów partii 1–3 (v0.44.2)
// ============================================================================

test('sygnatura sądowa z dwuczłonowym wydziałem („II SA/Wa 1234/23") maskowana przy kotwicy', () => {
  const r = redactPII('Sygn. akt: II SA/Wa 1234/23 w toku postępowania.');
  expect(r.redacted).toContain('[ZNAK-SPRAWY]');
  expect(r.redacted.includes('1234/23')).toBe(false);
});
test('sygnatura sądowa BEZ kotwicy (cytowane orzecznictwo) NIE jest maskowana', () => {
  const t = 'Orzeczenie w sprawie III CZP 45/22 oraz wyrok I OSK 1122/21.';
  expect(redactPII(t).redacted).toBe(t);
});
test('sygnatura cytowanego orzeczenia po „sygn. akt” zostaje jawna, osoba w zdaniu obok zakryta', () => {
  const jawne = [
    'Ocena ta odpowiada stanowisku NSA wyrażonemu w wyroku z dnia 12 maja 2021 r., sygn. akt II OSK 2408/18.',
    'Stanowisko to potwierdza wyrok WSA w Gdańsku z dnia 9 marca 2022 r., sygn. akt II SA/Gd 812/21.',
    'W podobnej sprawie Wojewódzki Sąd Administracyjny w Rzeszowie w wyroku z dnia 9 grudnia 2021 r., sygn. akt II SA/Rz 1187/21, uznał, że komisja powinna wezwać rodzica.',
    'Organ uwzględnił stanowisko Trybunału Konstytucyjnego wyrażone w wyroku z dnia 21 października 2014 r., sygn. akt K 38/13.',
    'Sąd uwzględnił stanowisko wyrażone w uchwale Sądu Najwyższego z dnia 26 lutego 2020 r., sygn. akt III CZP 12/19, dotyczącej spadku.',
    'Zob. wyrok TSUE z dnia 1 października 2019 r., sygn. C-673/17.',
    'Potwierdza to m.in. w wyroku NSA z dnia 8 listopada 2018 r., sygn. akt I OSK 2213/17, oraz w wyroku WSA w Gdańsku z dnia 21 czerwca 2023 r., sygn. akt II SAB/Gd 54/23.',
  ];
  for (const t of jawne) expect(redactPII(t).redacted).toBe(t);
  // Nawias z „por.” zawęża zdanie: zwrot „Pana” poza nawiasem nie czyni cytatu sprawą strony.
  const kio = redactPII(
    'Na pytanie Pana Jana Zająca odpowiedziano, że wagi kryteriów nie mogły się zmienić (por. wyrok z 12 stycznia 2024 r., sygn. akt KIO 3871/23).',
  ).redacted;
  expect(kio).toContain('sygn. akt KIO 3871/23');
  expect(kio).not.toContain('Zająca');
  const nsa = redactPII(
    'Stanowisko to potwierdza wyrok NSA z dnia 12 marca 2020 r., sygn. akt I OSK 2087/19. Świadczenie pobrał Jan Kowalski, PESEL 44051401359.',
  ).redacted;
  expect(nsa).toContain('I OSK 2087/19');
  expect(nsa).not.toContain('Kowalski');
  expect(nsa).not.toContain('44051401359');
});
test('sygnatura sprawy strony po „sygn.” dalej zakryta, także przy wyroku i postanowieniu', () => {
  const zakryte: [string, string][] = [
    ['Sygn. akt: I C 123/24', 'I C 123/24'],
    ['Sygn. akt II SA/Kr 123/24', 'II SA/Kr 123/24'],
    ['Był uprzednio karany wyrokiem Sądu Rejonowego w Ostródzie z dnia 8 czerwca 2022 r., sygn. II K 512/21, za kradzież.', 'II K 512/21'],
    ['Nabycie spadku stwierdził Sąd Rejonowy w Krakowie postanowieniem z 18 listopada 2024 r., sygn. akt I Ns 1542/24.', 'I Ns 1542/24'],
    ['Wyrokiem Sądu Rejonowego w Gnieźnie z dnia 14 lutego 2024 r., sygn. akt III RC 212/23, zasądzono alimenty.', 'III RC 212/23'],
    ['Wyrokiem z dnia 3 marca 2024 r., sygn. akt II SA/Kr 123/24, WSA w Krakowie uchylił zaskarżoną decyzję Wójta.', 'II SA/Kr 123/24'],
    ['WSA w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Kr 123/24, oddalił Pana skargę.', 'II SA/Kr 123/24'],
    ['Dotyczy: wyroku WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt II SA/Kr 123/24', 'II SA/Kr 123/24'],
    ['Informuję, że w sprawie o sygn. akt I C 123/24 wyznaczono termin rozprawy.', 'I C 123/24'],
    ['Wyrok NSA w sprawie o sygn. II OSK 12/20 zapadł w Pani sprawie.', 'II OSK 12/20'],
    ['Sprawa toczy się przed Sądem Rejonowym w Nowym Sączu pod sygn. akt II W 1432/26.', 'II W 1432/26'],
  ];
  for (const [t, sygn] of zakryte) {
    const r = redactPII(t).redacted;
    expect(r, t).toContain('[ZNAK-SPRAWY]');
    expect(r, t).not.toContain(sygn);
  }
});
test('wyrok w sprawie strony (rozstrzygnięcie, wykonanie, rola strony) bez zapowiedzi cytatu: sygnatura zakryta', () => {
  // Samo repertorium sądu (OSK, SA/Kr, ACa, AUa, USK) nie dowodzi cytatu: w piśmie ZUS, SKO czy
  // gminy to zwykle własna sprawa strony. Jawność tylko przy zapowiedzi cytatu i bez śladu strony.
  const zakryte: [string, string][] = [
    ['Wnioskodawczyni przedłożyła wyrok SA w Gdańsku z dnia 3 marca 2023 r., sygn. akt III AUa 456/22, przyznający jej rentę rodzinną.', 'III AUa 456/22'],
    ['W wykonaniu wyroku SA w Lublinie z dnia 3 marca 2024 r., sygn. akt III AUa 1234/23, Zakład przyznaje ubezpieczonej Annie Nowak emeryturę.', 'III AUa 1234/23'],
    ['Wykonując wyrok WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt II SA/Kr 123/24, Kolegium ponownie rozpatrzyło odwołanie Jana Kowalskiego.', 'II SA/Kr 123/24'],
    ['Wyrokiem WSA w Warszawie z dnia 3 marca 2024 r., sygn. akt VIII SA/Wa 321/24, uwzględniono skargę Jana Kowalskiego na decyzję Burmistrza.', 'VIII SA/Wa 321/24'],
    ['Sąd przesyła odpis wyroku z dnia 3 marca 2024 r., sygn. akt I ACa 123/24, wydanego w sprawie z powództwa Jana Kowalskiego.', 'I ACa 123/24'],
    ['Sąd Najwyższy wyrokiem z dnia 3 marca 2024 r., sygn. akt V KK 12/24, uniewinnił Jana Kowalskiego.', 'V KK 12/24'],
    ['Nadpłata zostanie zwrócona zgodnie z wyrokiem WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt I SA/Kr 66/24, na rachunek podatnika.', 'I SA/Kr 66/24'],
    ['Wyrok w sprawie pana Jana Kowalskiego, sygn. akt II SA/Po 55/24, jest prawomocny.', 'II SA/Po 55/24'],
    ['W wyroku SA w Lublinie z dnia 3 marca 2024 r., sygn. akt I ACa 12/24, pani Anna Nowak uzyskała zadośćuczynienie.', 'I ACa 12/24'],
    ['WYROK W IMIENIU RZECZYPOSPOLITEJ POLSKIEJ sygn. akt I ACa 123/24 Sąd Apelacyjny w Krakowie z powództwa Jana Kowalskiego', 'I ACa 123/24'],
    ['Wyrok z dnia 5 maja 2024 r. Sygn. akt I ACa 123/24. Sąd Apelacyjny w Krakowie po rozpoznaniu apelacji', 'I ACa 123/24'],
    ['Postanowienie z dnia 5 maja 2024 r., sygn. akt III CZP 77/24 w sprawie z wniosku Jana Kowalskiego', 'III CZP 77/24'],
    ['Wyrok wydany pod sygn. akt II AKa 12/24 wobec Jana Kowalskiego.', 'II AKa 12/24'],
    ['Pan Jan Kowalski wniósł skargę kasacyjną. W wyroku NSA z dnia 3 marca 2024 r., sygn. akt II OSK 1/24, sąd oddalił skargę kasacyjną.', 'II OSK 1/24'],
    ['Organ wskazuje (por. wyrok SA w Krakowie z dnia 3 marca 2024 r., sygn. akt I ACa 900/23, wydany w sprawie powoda Jana Kowalskiego).', 'I ACa 900/23'],
    ['Wojewódzki Sąd Administracyjny w Krakowie wyrokiem z dnia 12 marca 2024 r., sygn. akt II SA/Kr 1501/23, uchylił decyzję Samorządowego Kolegium Odwoławczego.', 'II SA/Kr 1501/23'],
    ['Rozpatrując ponownie sprawę po wyroku WSA w Lublinie z dnia 5 lutego 2024 r., sygn. akt III SA/Lu 610/23, organ ustalił, że wnioskodawca spełnia warunki.', 'III SA/Lu 610/23'],
    ['NSA wyrokiem z 7 maja 2024 r., sygn. akt I OSK 2210/22, oddalił skargę kasacyjną wnioskodawczyni.', 'I OSK 2210/22'],
    ['Organ wykonuje wyrok WSA w Gliwicach z dnia 3 marca 2024 r., sygn. akt II SA/Gl 77/24, którym uchylono decyzję o odmowie przyznania zasiłku.', 'II SA/Gl 77/24'],
    ['Wyrokiem SA w Lublinie z dnia 3 marca 2024 r., sygn. akt III AUa 301/23, zmieniono decyzję ZUS i przyznano wnioskodawczyni emeryturę.', 'III AUa 301/23'],
    ['Wyrokiem SA w Krakowie z dnia 3 marca 2024 r., sygn. akt I ACa 77/23, zasądzono od Gminy na rzecz powoda Adama Wrony kwotę 5000 zł.', 'I ACa 77/23'],
    ['Wnioskodawczyni Maria Lis wskazała na wyrok SN z dnia 3 marca 2024 r., sygn. akt I USK 12/23, wydany w jej sprawie.', 'I USK 12/23'],
    ['Stanowisko Pana Jana Kowalskiego potwierdza wyrok WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt II SA/Kr 12/24.', 'II SA/Kr 12/24'],
    ['Podobnie orzekł WSA w Krakowie w sprawie Jana Kowalskiego, w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Kr 13/24.', 'II SA/Kr 13/24'],
  ];
  for (const [t, sygn] of zakryte) {
    const r = redactPII(t).redacted;
    expect(r, t).toContain('[ZNAK-SPRAWY]');
    expect(r, t).not.toContain(sygn);
  }
  // Osoba obok zostaje zakryta niezależnie od sygnatury.
  const r = redactPII('Wyrokiem SA w Krakowie z dnia 3 marca 2024 r., sygn. akt I ACa 77/23, zasądzono na rzecz powoda Adama Wrony kwotę.').redacted;
  expect(r).not.toContain('Wrony');
});
test('cytat z zapowiedzią („potwierdził”, „jak wskazał”, „pogląd”, „organ wskazuje, że”) zostaje jawny', () => {
  const jawne = [
    'Na marginesie organ wskazuje, że w wyroku z dnia 15 lutego 2023 r., sygn. akt III SA/Gd 811/22, Wojewódzki Sąd Administracyjny w Gdańsku podkreślił, że decyzja o odroczeniu wymaga oceny opinii poradni.',
    'Bezczynność organu podlega kontroli sądowej, co potwierdził Naczelny Sąd Administracyjny m.in. w wyroku z dnia 2 grudnia 2021 r., sygn. akt II OSK 123/21.',
    'Jak wskazał NSA w wyroku z dnia 2 grudnia 2021 r., sygn. akt II OSK 123/21, organ ma obowiązek wyjaśnić stan faktyczny.',
    'Zgodnie z poglądem wyrażonym w wyroku NSA z dnia 2 grudnia 2021 r., sygn. akt II OSK 123/21, termin ma charakter materialny.',
  ];
  for (const t of jawne) expect(redactPII(t).redacted, t).toBe(t);
});
test('sygnatura sprawy osoby zakryta mimo zapowiedzi cytatu: repertorium sądu powszechnego, osoba w zdaniu lub obok, akta sprawy', () => {
  // Jawne zostają tylko repertoria linii orzeczniczej (NSA, WSA, SN, TK, KIO, TSUE). Sygnatura sądu
  // powszechnego (Nsm, Ns, K, W, GU, RNs, RC, C, U, Co, Ca, ACa, AKa) wskazuje sprawę konkretnej osoby.
  const zakryte = [
  'Jak wskazał Sąd Rejonowy w Nowym Sączu w postanowieniu z dnia 12 marca 2024 r., sygn. akt III Nsm 123/23, władza rodzicielska Tomasza Wrony została ograniczona.',
  'Organ podkreśla, że w postanowieniu z dnia 3 maja 2022 r., sygn. akt I Ns 456/22, Sąd Rejonowy stwierdził nabycie spadku po Janie Kowalskim.',
  'Organ zauważa, że w wyroku z dnia 4 lipca 2022 r., sygn. akt XIV K 100/22, Michał Duda został uznany za winnego.',
  'Organ wskazał, że w wyroku z dnia 1 lutego 2024 r., sygn. akt II W 55/24, ukarano Dariusza Michalaka grzywną.',
  'Podobnie w postanowieniu z dnia 2 marca 2023 r., sygn. akt V GU 12/23, ogłoszono upadłość konsumencką Teresy Kaczmarek.',
  'Między innymi w postanowieniu z dnia 2 marca 2023 r., sygn. akt III RNs 11/23, sąd zarządził umieszczenie Kamila Wójcika w zakładzie leczniczym.',
  'Potwierdza to wyrok Sądu Rejonowego w Gnieźnie z dnia 2 marca 2023 r., sygn. akt III RC 45/23, ustalający alimenty na córkę Piotra Nowaka.',
  'Stanowisko organu potwierdza orzeczenie z dnia 2 marca 2023 r., sygn. akt IV Nsm 12/23, w przedmiocie umieszczenia Oliwii Nowak w pieczy zastępczej.',
  'Tak też w wyroku z dnia 2 marca 2023 r., sygn. akt I C 777/23 eksmitowano Romana Górę.',
  'Jak zauważył Sąd Rejonowy w wyroku z dnia 2 marca 2024 r., sygn. akt I C 4/24, Wiktoria Sobczak zajmuje lokal bez tytułu prawnego.',
  'Jak przyjął Sąd Najwyższy w wyroku z dnia 2 marca 2023 r., sygn. akt I USKP 12/22, świadczenie Karoliny Wiśniewskiej nie przysługuje.',
  'Jak wskazał WSA w Łodzi w wyroku z dnia 2 marca 2024 r., sygn. akt II SA/Łd 900/23, skarga Janiny Pawlak była niezasadna.',
  'Jak wskazał NSA w wyroku z dnia 2 marca 2024 r., sygn. akt II OSK 900/23, wydanym po rozpoznaniu skargi Anny Kowalskiej, organ błędnie ustalił stan faktyczny.',
  'Podobnie orzekł WSA w Krakowie w wyroku z dnia 2 marca 2024 r., sygn. akt II SA/Kr 901/23, wydanym na skutek skargi Wiesława Banasia.',
  'Szanowny Panie, jak wskazał Sąd w wyroku z dnia 1.01.2024 r., sygn. akt I C 2/24, należność została spłacona.',
  'Szanowny Panie, jak wskazał NSA w wyroku z dnia 1.01.2024 r., sygn. akt II OSK 2/24, należność została spłacona.',
  'Jak wskazał WSA w Gliwicach w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Gl 55/23. Wyrok zapadł w sprawie ze skargi Pani Ewy Wróbel.',
  'Pani Ewa Wróbel złożyła skargę na decyzję. Jak wskazał WSA w Gliwicach w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Gl 55/23, decyzja była wadliwa.',
  'Szanowna Pani, informuję że sprawa toczy się. Jak wskazał Sąd w wyroku z dnia 3 marca 2024 r., sygn. akt I C 3/24, roszczenie jest zasadne.',
  'Szanowna Pani, informuję że sprawa toczy się. Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 3/24, roszczenie jest zasadne.',
  'Jak wskazał Sąd w postanowieniu z dnia 2 lutego 2023 r., sygn. akt III Nsm 400/22,\nmałoletni Igor Kaczmarczyk pozostaje pod nadzorem kuratora.',
  'Jak wskazał NSA w wyroku z dnia 2 lutego 2023 r., sygn. akt II OSK 400/22,\nmałoletni Igor Kaczmarczyk pozostaje pod nadzorem kuratora.',
  'Do akt sprawy przekazano m.in. wyrok Sądu Okręgowego w Krakowie z dnia 3 marca 2024 r., sygn. akt IV U 44/23, dotyczący Krystyny Zając.',
  'W aktach znajduje się m.in. postanowienie z dnia 3 marca 2024 r., sygn. akt I Co 12/23, o przysądzeniu własności lokalu Janowi Kowalskiemu.',
  'Według orzecznictwa sądowego, np. wyrok SR w Bochni z dnia 3 marca 2023 r., sygn. akt I C 1/23 dotyczący najmu Jana Mroza.',
  'Do akt sprawy przekazano m.in. wyrok NSA z dnia 3 marca 2024 r., sygn. akt II OSK 44/23.',
  'W aktach znajduje się m.in. wyrok WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt II SA/Kr 44/23.',
  'Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt I OSK 7/24, decyzja dotycząca Pana Adama Nowaka była prawidłowa.',
  'Organ wskazuje, że w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Po 7/24, WSA w Poznaniu przywrócił termin Marii Lis.',
  'Jak stwierdził NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 8/24, na korzyść skarżącego przemawia stan faktyczny.',
  'Jak wskazał Sąd Najwyższy w wyroku z dnia 3 marca 2024 r., sygn. akt I PK 8/24, Sąd przywrócił powoda do pracy.',
  'Stanowisko to potwierdza wyrok SA w Krakowie z dnia 3 marca 2024 r., sygn. akt I ACa 8/24.',
  'Por. wyrok Sądu Apelacyjnego w Katowicach z dnia 7 grudnia 2017 r., sygn. akt II AKa 401/17.',
  'Jak wskazał Sąd Okręgowy w wyroku z dnia 3 marca 2024 r., sygn. akt IV U 8/24, ZUS błędnie ustalił kapitał.',
  'Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 9/24, Jan Kowalski nie miał interesu prawnego.',
  'NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 5/24, uznał, że skarga kasacyjna wnioskodawczyni jest niezasadna.',
  'WSA w Krakowie w wyroku z dnia 3 marca 2024 r., sygn. akt II SA/Kr 5/24, stwierdził, że Pan nie wykazał interesu prawnego.',
  'Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 6/24, decyzja wobec Pani była wadliwa.',
  'Sąd Najwyższy w wyroku z dnia 3 marca 2024 r., sygn. akt II USKP 6/24, przyjął, że ubezpieczona Anna Nowak ma prawo do emerytury.',
  'Organ powołuje się na wyrok WSA w Krakowie z dnia 3 marca 2024 r., sygn. akt II SA/Kr 7/24, wydany w Pani sprawie.',
  'Pan Jan Kowalski wskazał na wyrok NSA z dnia 3 marca 2024 r., sygn. akt II OSK 8/24, wydany w jego sprawie.',
  'Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt II OSK 9/24, skarżąca Maria Lis nie miała racji.',
  'NSA w wyroku z dnia 3 marca 2024 r., sygn. akt I OSK 10/24, orzekł o odmowie zameldowania Jana Kowalskiego.',
  'W sprawie zakończonej wyrokiem NSA z dnia 3 marca 2024 r., sygn. akt I OSK 11/24, wnioskodawca uzyskał pozwolenie.',
  'Jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt I OSK 12/24, Panu nie przysługuje zwrot.',
  'Szanowni Państwo, jak wskazał NSA w wyroku z dnia 3 marca 2024 r., sygn. akt I OSK 13/24, opłata jest należna.',
  'Pan Adam Nowak złożył skargę\nkasacyjną. Por. wyrok NSA z dnia 3 marca 2024 r., sygn. akt I OSK 14/24, oddalający skargę.',
  'Wyrokiem z dnia 3 marca 2024 r. Naczelny Sąd Administracyjny, sygn. akt I OSK 15/24, uchylił zaskarżony wyrok.',
  'Podobnie orzekł Sąd Okręgowy w Krakowie w wyroku z dnia 3 marca 2021 r., sygn. akt II Ca 1544/20.',
  'm.in. w wyroku NSA z dnia 8 listopada 2018 r., sygn. akt I OSK 2213/17.',
  ];
  const sygn = (t: string): string => /sygn\.?(?:[ \t]*akt)?[ \t]+([^,;)\n]+?\d+\/\d{2})/i.exec(t)?.[1] ?? '';
  for (const t of zakryte) {
    const r = redactPII(t).redacted;
    expect(sygn(t), t).not.toBe('');
    expect(r, t).toContain('[ZNAK-SPRAWY]');
    expect(r, t).not.toContain(sygn(t));
  }
  // Osoba w zdaniu z sygnaturą zostaje zakryta.
  expect(redactPII(zakryte[0]).redacted).not.toContain('Wrony');
});
test('cytat orzeczenia NSA, WSA, SN, TK, KIO i TSUE jawny w różnym szyku i u różnych organów', () => {
  // Zapowiedź cytatu przed albo po sygnaturze („…, sygn. akt …, stwierdził, że”), wersaliki, nawias,
  // „o sygn.”, łamanie wiersza, „r.” po dacie przed nazwą sądu.
  const jawne = [
  'WSA w Poznaniu w wyroku z dnia 14 kwietnia 2020 r., sygn. akt II SA/Po 1001/19, stwierdził, że opłata adiacencka wymaga ustalenia wzrostu wartości.',
  'Sąd Najwyższy w wyroku z dnia 3 marca 2021 r., sygn. akt III PSKP 12/21, wyjaśnił, że pracodawca musi wskazać przyczynę.',
  'Sąd Najwyższy w wyroku z dnia 3 marca 2021 r., sygn. akt I PK 12/20, wyjaśnił, że pracodawca musi wskazać przyczynę.',
  'Krajowa Izba Odwoławcza w wyroku z dnia 5 maja 2022 r., sygn. akt KIO 1122/22, uznała, że zamawiający nie mógł odrzucić oferty.',
  'SKO w Rzeszowie odwołuje się do wyroku NSA z dnia 4 lutego 2021 r., sygn. akt II OSK 3320/18.',
  'Powiatowy Inspektor Nadzoru Budowlanego przywołuje wyrok NSA z dnia 4 lutego 2021 r., sygn. akt II OSK 1234/19.',
  'Prezydent Miasta Bydgoszczy powołuje się na wyrok WSA w Bydgoszczy z dnia 4 lutego 2021 r., sygn. akt II SA/Bd 455/20.',
  'KRUS wyjaśnia, że według Sądu Najwyższego (wyrok z dnia 4 lutego 2021 r., sygn. akt II USKP 45/21) okres ten nie podlega doliczeniu.',
  'Jak wynika z wyroku WSA w Warszawie z dnia 4 lutego 2021 r., sygn. akt VIII SA/Wa 455/20, opłata ma charakter publicznoprawny.',
  'W tej kwestii wypowiedział się NSA w wyroku z dnia 4 lutego 2021 r., sygn. akt I FSK 455/20.',
  'Kwestia ta była przedmiotem uchwały siedmiu sędziów NSA z dnia 2 marca 2020 r., sygn. akt I FPS 1/20.',
  'W WYROKU Z DNIA 24 MAJA 2018 R., SYGN. AKT II OSK 1505/16, NACZELNY SĄD ADMINISTRACYJNY PODKREŚLIŁ, ŻE WARUNKI ZABUDOWY WIĄŻĄ ORGAN.',
  'Wskazać należy na wyrok TSUE z dnia 7 września 2023 r., sygn. C-615/21.',
  'W wyroku z dnia 24 maja 2018 r. Naczelny Sąd Administracyjny, sygn. akt II OSK 1505/16, stwierdził, że warunki zabudowy wiążą organ.',
  'Wojewódzki Sąd Administracyjny w Białymstoku w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Bk 77/22, podkreślił, że gmina ma obowiązek wyjaśnić sprawę.',
  'WSA w Kielcach w wyroku z dnia 3 marca 2022 r. (sygn. akt II SA/Ke 77/22) przesądził, że opłata za odpady zależy od liczby mieszkańców.',
  'Dyrektor Izby Administracji Skarbowej w Katowicach wskazuje na wyrok NSA z dnia 3 marca 2022 r., sygn. akt II FSK 777/20, w którym przyjęto, że ulga nie przysługuje.',
  'Trybunał Konstytucyjny w wyroku z dnia 3 marca 2022 r., sygn. akt SK 17/20, orzekł, że przepis jest niezgodny z Konstytucją.',
  'Zgodnie z tezą wyroku NSA z dnia 3 marca 2022 r., sygn. akt I OSK 77/21, obowiązek meldunkowy ma charakter ewidencyjny.',
  'Organ podziela pogląd Sądu Najwyższego wyrażony w uchwale z dnia 3 marca 2022 r., sygn. akt III CZP 77/21.',
  'Marszałek Województwa zwraca uwagę na wyrok NSA z dnia 3 marca 2022 r., sygn. akt II GSK 77/21, dotyczący kar pieniężnych.',
  'Kierownik USC przywołuje uchwałę NSA z dnia 3 marca 2022 r., sygn. akt II OPS 1/21.',
  'Analogicznie orzekł WSA w Olsztynie w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Ol 77/22.',
  'Spółka komunalna powołuje się na wyrok SN z dnia 3 marca 2022 r., sygn. akt II CSKP 77/22, zgodnie z którym opłata nie jest odszkodowaniem.',
  'W wyroku z dnia 12 stycznia 2021 r. o sygn. akt II SA/Po 12/20 WSA w Poznaniu wyjaśnił, że zaświadczenie nie jest decyzją.',
  'Na tle podobnego stanu faktycznego Naczelny Sąd Administracyjny w wyroku z dnia 3 marca 2022 r., sygn. akt I OSK 701/21, uznał, że gmina nie może odmówić.',
  'Kierownik GOPS wskazuje, że zgodnie z orzecznictwem (wyrok WSA w Lublinie z dnia 3 marca 2022 r., sygn. akt II SA/Lu 70/22) dochód ustala się z miesiąca poprzedzającego.',
  'Organ zwrócił uwagę, że NSA w wyroku z dnia 3 marca 2022 r., sygn. akt I OSK 702/21, uznał zaświadczenie za niewiążące.',
  'Jak trafnie zauważył WSA w Szczecinie w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Sz 70/22, organ nie może przerzucać ciężaru dowodu.',
  'Straż Miejska wskazuje, że w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Wr 70/22, WSA we Wrocławiu przyjął, że pojazd bez tablic można usunąć.',
  'Pogląd ten podzielił Sąd Najwyższy w postanowieniu z dnia 3 marca 2022 r., sygn. akt I CSK 70/21.',
  'SKO w Białymstoku przypomina, że w wyroku NSA z dnia 3 marca 2022 r., sygn. akt II OSK 70/20, wskazano na obowiązek uzgodnienia.',
  'Stanowisko takie zajął Wojewódzki Sąd Administracyjny w Opolu w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Op 70/22.',
  'Organ powołuje się na utrwaloną linię orzeczniczą, np. wyrok NSA z dnia 3 marca 2022 r., sygn. akt II OSK 71/20.',
  'Wojewoda wyjaśnia, że według NSA (wyrok z dnia 3 marca 2022 r., sygn. akt II OSK 72/20) uchwała rady wymaga uzasadnienia.',
  'Sąd Najwyższy w uchwale z dnia 3 marca 2022 r., sygn. akt III UZP 7/21, przesądził, że dodatek przysługuje.',
  'Krajowa Izba Odwoławcza w wyroku z dnia 3 marca 2022 r. (sygn. akt KIO 707/22) stwierdziła, że wykonawca powinien wyjaśnić cenę.',
  'Jak podkreślił WSA w Gorzowie Wielkopolskim w wyroku z dnia 3 marca 2022 r., sygn. akt II SA/Go 70/22, gmina ma obowiązek wyjaśnić sprawę.',
  'Trybunał Konstytucyjny w wyroku z dnia 3 marca 2022 r., sygn. akt P 7/20, uznał, że przepis jest zgodny z Konstytucją.',
  'Por. wyrok NSA z dnia 3 marca 2022 r., sygn. akt I GSK 70/21, LEX nr 1234567.',
  'Tak NSA w wyroku z dnia 3 marca 2022 r., sygn. akt I OSK 703/21.',
  'Wskazać należy na stanowisko Sądu Najwyższego zawarte w wyroku z dnia 3 marca 2022 r., sygn. akt II KK 70/21.',
  'Jak wskazał NSA w wyroku z dnia 2 marca 2024 r., sygn. akt II OSK 77/23,\norgan musi wyjaśnić wątpliwości.',
  'W orzecznictwie przyjmuje się (zob. wyrok WSA w Rzeszowie z dnia 3 marca 2022 r., sygn. akt II SA/Rz 70/22), że termin jest instrukcyjny.',
  ];
  for (const t of jawne) expect(redactPII(t).redacted, t).toBe(t);
  // Dane osoby obok cytatu dalej zakryte.
  const r = redactPII(
    'Jak wskazał NSA w wyroku z dnia 2 marca 2024 r., sygn. akt II OSK 77/23, organ musi wyjaśnić wątpliwości. Oświadczenie podpisał Jan Kowalski, tel. 601 448 213.',
  ).redacted;
  expect(r).toContain('II OSK 77/23');
  expect(r).not.toContain('Kowalski');
  expect(r).not.toContain('601 448 213');
});
test('sygnatury w długim wierszu bez znaków nowej linii: czas liniowy', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZNAK-SPRAWY'] });
    return performance.now() - t0;
  };
  const line = (n: number): string =>
    Array.from({ length: n }, (_, i) =>
      i % 2 ? 'Sygn. akt I C 1/20; ' : 'wyrok NSA z 2020 r., sygn. akt II OSK 1/20, oraz ',
    ).join('');
  redactPII(line(200), { types: ['ZNAK-SPRAWY'] });
  const [t1, t4] = bestTimes(time, line(1000), line(4000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

test('KRS z wypełniaczem „pod numerem" maskowany', () => {
  const r = redactPII('spółkę wpisaną do KRS pod numerem 0000123456.');
  expect(r.redacted).toContain('[KRS]');
  expect(r.redacted.includes('0000123456')).toBe(false);
});

test('prawo jazdy w odmianie („prawem jazdy nr") maskowane w całości', () => {
  const r = redactPII('posługujący się prawem jazdy nr 05678/13/1234.');
  expect(r.redacted).toContain('[PRAWO-JAZDY]');
  expect(r.redacted.includes('05678')).toBe(false);
  expect(r.redacted.includes('1234')).toBe(false);
});

test('sekrety prefiksowe (sk_live_/sk_test_/ghp_/github_pat_) maskowane jako TOKEN', () => {
  const r = redactPII('Klucz sk_live_a1b2c3d4e5f6g7h8i9j0 oraz ghp_AbCdEfGh1234567890IjKlMnOpQrStUv.');
  expect(r.redacted.match(/\[TOKEN\]/g)?.length).toBe(2);
  expect(r.redacted.includes('sk_live')).toBe(false);
  expect(r.redacted.includes('ghp_')).toBe(false);
});

test('telefon: wtrącenie po słowie kontekstowym i kierunkowy w nawiasie', () => {
  const r = redactPII('telefon kontaktowy (22) 501-23-45 czynny w godzinach pracy.');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted.includes('501-23-45')).toBe(false);
});
test('telefon: format z kropkami wymaga kotwicy; kierunkowy w nawiasie działa bez niej', () => {
  expect(redactPII('Telefon 512.345.678 w aktach.').redacted).toContain('[TELEFON]');
  expect(redactPII('Numery: 512.345.678 w aktach.').redacted.includes('[TELEFON]')).toBe(false);
  expect(redactPII('Dzwonić: (22) 501-23-45 rano.').redacted).toContain('[TELEFON]');
});
test('telefon: goły prefiks „48" maskowany razem z numerem', () => {
  const r = redactPII('kom. 48 512 345 678 dostępny wieczorem.');
  expect(r.redacted).toContain('[TELEFON]');
  expect(/48\s*\[TELEFON\]/.test(r.redacted)).toBe(false);
});
test('telefon: 9 cyfr od zera i numer porządkowy w rejestrze NIE są telefonem', () => {
  const t = 'Numer porządkowy pozycji w rejestrze 000012345 nie jest telefonem. Lp. 123456789.';
  expect(redactPII(t).redacted).toBe(t);
});
test('telefon: kropkowy 3-3-3 nie zjada członów numeru wersji', () => {
  const t = 'Oprogramowanie w wersji 10.0.19045.3803 oraz build 1.234.567.890 działa.';
  expect(redactPII(t).redacted).toBe(t);
});

test('MAC w notacji Cisco (aabb.ccdd.eeff) maskowany; wersja czysto cyfrowa nie', () => {
  const r = redactPII('Interfejs aabb.ccdd.eeff w notacji Cisco.');
  expect(r.redacted).toContain('[MAC]');
  expect(redactPII('Pozycja 1234.5678.9012 w tabeli.').redacted.includes('[MAC]')).toBe(false);
});

test('skompresowany IPv6 przed kropką końca zdania maskowany', () => {
  const r = redactPII('host IPv6 fe80::1ff:fe23:4567:890a. Dalej tekst.');
  expect(r.redacted).toContain('[IP]');
  expect(r.redacted.includes('fe80')).toBe(false);
});

test('data urodzenia z „dnia" i miesiącem rzymskim („ur. dnia 31 XII 2010")', () => {
  const r = redactPII('Zgłaszający, ur. dnia 31 XII 2010, stawił się.');
  expect(r.redacted).toContain('[DATA-URODZENIA]');
  expect(r.redacted.includes('31 XII 2010')).toBe(false);
});

test('NIP z prefiksem kraju „PL" maskowany w całości', () => {
  const r = redactPII('Firma o numerze NIP PL5262735917 wystawiła fakturę.');
  expect(r.redacted).toContain('[NIP]');
  expect(/PL\s*\[NIP\]/.test(r.redacted)).toBe(false);
});

test('miejscowość po markerze urodzenia z datą pomiędzy („ur. … w Krakowie")', () => {
  const r = redactPII('Pani Anna, ur. 08.05.1992 w Krakowie, stawiła się osobiście.');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]');
  expect(r.redacted.includes('Krakowie')).toBe(false);
  // goła proza bez markera zostaje
  expect(redactPII('Spotkanie odbyło się w Krakowie.').redacted).toBe('Spotkanie odbyło się w Krakowie.');
});

test('adres z numerem lokalu po „lok."/„m." maskowany w całości', () => {
  const r1 = redactPII('zamieszkały przy ul. Polnej 12 lok. 5 od lat.');
  expect(r1.redacted).toContain('[ADRES]');
  expect(r1.redacted.includes('lok. 5')).toBe(false);
  const r2 = redactPII('adres: ul. Długa 3 m. 7 w centrum.');
  expect(r2.redacted).toContain('[ADRES]');
  expect(r2.redacted.includes('m. 7')).toBe(false);
});

test('inicjał imienia przed zamaskowaną osobą wciągany do maski', () => {
  const r = redactPII('Pełnomocnikiem był mec. J. Kowalski z kancelarii.');
  expect(/\bJ\.\s/.test(r.redacted)).toBe(false);
  // punkt wyliczenia na początku linii zostaje
  const r2 = redactPII('A. Jan Kowalski zeznał, że...');
  expect(r2.redacted.startsWith('A.')).toBe(true);
});

// Poprawki po audycie adwersarialnym v0.44.2
test('kwoty z separatorem tysięcy (kropki/spacje) NIE są telefonem', () => {
  for (const t of [
    'Wartość zamówienia: 123.456.789 zł brutto.',
    'Kwota 512.345.678,00 zł na rachunku.',
    'Kapitał 123 456 789 zł wniesiono.',
  ]) {
    expect(redactPII(t).redacted.includes('[TELEFON]')).toBe(false);
  }
});
test('kropkowy telefon TYLKO z kotwicą; numer seryjny/wersja bez maskowania', () => {
  expect(redactPII('tel. 512.345.678 czynny.').redacted).toContain('[TELEFON]');
  expect(redactPII('Telefony: 512.345.678 w aktach.').redacted).toContain('[TELEFON]');
  const t = 'Numer seryjny urządzenia: 745.812.903. Wersja oprogramowania 512.345.678 wydana.';
  expect(redactPII(t).redacted).toBe(t);
});
test('MAC Cisco czysto cyfrowy maskowany przy etykiecie „MAC", bez etykiety nie', () => {
  expect(redactPII('Adres MAC: 0011.2233.4455 urządzenia.').redacted).toContain('[MAC]');
  expect(redactPII('Pozycja 0011.2233.4455 w tabeli.').redacted.includes('[MAC]')).toBe(false);
});
test('znak sprawy z inicjałami referenta maskowany w całości', () => {
  const r = redactPII('znak sprawy: WKU.5589.12.2026.AB w aktach.');
  expect(r.redacted).toContain('[ZNAK-SPRAWY]');
  expect(r.redacted.includes('.AB')).toBe(false);
});
test('prawo jazdy z wtrąceniem kategorii („kat. B o numerze") maskowane', () => {
  for (const t of [
    'okazał prawo jazdy kat. B o numerze 12345/67/8901',
    'informacje o prawie jazdy kategorii B nr 12345/67/8901',
  ]) {
    const r = redactPII(t);
    expect(r.redacted).toContain('[PRAWO-JAZDY]');
    expect(r.redacted.includes('12345')).toBe(false);
  }
});
test('miasto z myślnikiem i mianownik po „zam." maskowane', () => {
  expect(redactPII('Oskarżony ur. 1.01.1970 w Bielsku-Białej.').redacted).toContain('[MIEJSCOWOŚĆ]');
  const r = redactPII('ur. 3 maja 1980 r. w Poznaniu, zam. Kraków');
  expect(r.redacted.includes('Poznaniu')).toBe(false);
  expect(r.redacted.includes('Kraków')).toBe(false);
});

// ============================================================================
// Tura 2 — raport finalny (N1/N2/N3/B3/B9/B10 + kolejność etykiet)
// ============================================================================

test('tablice rejestracyjne w wyliczeniu z kotwicą pojazdową (N1)', () => {
  const r = redactPII('Pojazd o nr rejestracyjnym WA 12345, drugi pojazd WW 1234A, motocykl ZS 4567, trzeci pojazd WE 123AB.');
  expect(r.redacted.match(/\[NR-REJESTRACYJNY\]/g)?.length).toBe(4);
  const neg = 'Pojazd MERCEDES i auto BMW 320D czekały.';
  expect(redactPII(neg).redacted).toBe(neg);
});

test('NRB bez prefiksu PL z poprawną sumą maskowany; ze złą nie (N3)', () => {
  expect(redactPII('Przelew na 66 1097 1200 0012 3456 7890 1234 wykonano.').redacted).toContain('[NR-KONTA]');
  const bad = 'Ciąg 10 2010 9712 0000 1234 5678 9013 ma złą sumę.';
  expect(redactPII(bad).redacted).toBe(bad);
});

test('wyliczenie telefonów po jednej kotwicy — wszystkie człony maskowane (B3)', () => {
  const r = redactPII('Telefony: 512.345.678, 601 234 567 czynne.');
  expect(r.redacted.match(/\[TELEFON\]/g)?.length).toBe(2);
  expect(r.redacted.includes('512')).toBe(false);
});

test('inicjał + nazwisko, w tym homonim („A. Baran"); patron i wyliczenia zostają (N2)', () => {
  const r = redactPII('Zeznania złożył A. Baran oraz J. Kowalski.', { pseudonyms: true });
  expect(r.redacted.includes('Baran')).toBe(false);
  expect(r.redacted.includes('Kowalski')).toBe(false);
  const neg = 'Szkoła im. A. Mickiewicza. A. Wnioski stron. B. Uzasadnienie.';
  expect(redactPII(neg, { pseudonyms: true }).redacted).toBe(neg);
});

test('rzeczowniki pospolite lm. na -ski nie są nazwiskami', () => {
  const t = 'Wnioski dowodowe oddalono. Zapiski z narady. Maski ochronne wydano.';
  expect(redactPII(t).redacted).toBe(t);
});

test('obce nazwiska wieloczłonowe: Jean-Pierre Dubois i Nguyen Van Anh (B9/B10)', () => {
  const r = redactPII('Stawił się Jean-Pierre Dubois oraz Nguyen Van Anh.', { pseudonyms: true });
  expect(r.redacted.includes('Dubois')).toBe(false);
  expect(r.redacted.includes('Jean-Pierre')).toBe(false);
  expect(r.redacted.includes('Van Anh')).toBe(false);
  const neg = 'Dojazd do Bielsko-Biała Centrum oraz stacji Kędzierzyn-Koźle Zachód.';
  expect(redactPII(neg).redacted).toBe(neg);
});

test('etykiety osób idą w kolejności wystąpienia w tekście', () => {
  const r = redactPII('Świadkiem była pani Zaremba. Sprawę Kowalskiego umorzono. Znów Zaremba.', { pseudonyms: true });
  const order = [...r.redacted.matchAll(/\[OSOBA-([A-Z]+)\]/g)].map((m) => m[1]);
  expect(order[0]).toBe('A');
  expect([...new Set(order)]).toEqual([...new Set(order)].sort());
});

// Poprawki po audycie adwersarialnym tury 2 (v0.44.4)
test('kotwica pojazdowa: wtrącenia (siodłowy, o nr), a modele aut zostają', () => {
  const r = redactPII('ciągnik siodłowy GD 890KL oraz pojazd o nr GD 891KL.');
  expect(r.redacted.match(/\[NR-REJESTRACYJNY\]/g)?.length).toBe(2);
  const neg = 'pojazd marki KIA CEED2 oraz auto VW GOLF5.';
  expect(redactPII(neg).redacted).toBe(neg);
});
test('patron ulicy nie jest osobą; „Al." z inicjałem wchodzi w ADRES', () => {
  expect(redactPII('Mieszka przy ul. Rakowieckiej.', { pseudonyms: true }).redacted).toBe('Mieszka przy ul. Rakowieckiej.');
  expect(redactPII('Biuro przy Al. W. Andersa 15 czynne.').redacted).toContain('[ADRES]');
});
test('inicjał + nazwisko po dwukropku (rozdzielnik) maskowane', () => {
  const r = redactPII('Do wiadomości: K. Baran.', { pseudonyms: true });
  expect(r.redacted.includes('Baran')).toBe(false);
});
test('miasta z myślnikiem spoza słownika i firmy nie są obcymi imionami', () => {
  for (const t of [
    'Golub-Dobrzyń Zaprasza turystów. Trasa Golub-Dobrzyń Toruń.',
    'Ruciane-Nida Zaprasza latem.',
    'Napój Coca-Cola Company oraz Rolls-Royce Motor Cars.',
  ]) {
    expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
  }
});
test('cząstka nazwiska w regule imion z myślnikiem („Jean-Claude Van Damme") w całości', () => {
  const r = redactPII('Wystąpił Jean-Claude Van Damme na gali.', { pseudonyms: true });
  expect(r.redacted.includes('Damme')).toBe(false);
  expect(r.redacted.includes('Van')).toBe(false);
});
test('rozszerzona stoplista -ski/-cki (przyciski, klocki, kluski…)', () => {
  const t = 'Przyciski zamontowano. Klocki hamulcowe. Kluski śląskie. Odpryski lakieru. Uzyski energii.';
  expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
});

// ============================================================================
// v0.45.0 — XML/JSON, URL, LOGIN, OCR, telefon z kropkami, tablice w wyliczeniu
// ============================================================================

// ── Struktura XML ──
test('XML: tagi Name/Surname/Street/City to kotwice strukturalne; tagi zostają', () => {
  const t = '<Customer>\n<Name>Jan</Name>\n<Surname>Kowalski</Surname>\n<Phone>+48 501 234 567</Phone>\n<Email>jan@example.com</Email>\n<Street>Leśna 15</Street>\n<City>Warszawa</City>\n</Customer>';
  const r = redactPII(t, { pseudonyms: true });
  expect(r.redacted).toContain('<Name>[IMIĘ I NAZWISKO]</Name>');
  expect(r.redacted).toContain('<Surname>[OSOBA-A]</Surname>');
  expect(r.redacted).toContain('<Phone>[TELEFON]</Phone>');
  expect(r.redacted).toContain('<Email>[EMAIL]</Email>');
  expect(r.redacted).toContain('<Street>[ADRES]</Street>');
  expect(r.redacted).toContain('<City>[MIEJSCOWOŚĆ]</City>');
  // idempotencja: drugi przebieg niczego nie psuje
  expect(redactPII(r.redacted, { pseudonyms: true }).redacted).toBe(r.redacted);
});
test('XML: generyczny <Name> z nazwą produktu/firmy NIE jest osobą', () => {
  const t = '<Name>Produkt X200</Name> oraz <Name>Acme</Name> w katalogu.';
  expect(redactPII(t).redacted).toBe(t);
});

// ── Struktura JSON ──
test('JSON: klucze firstName/lastName/city/street maskują wartość; wynik dalej się parsuje', () => {
  const t = '{\n  "customer": {\n    "firstName": "Jan",\n    "lastName": "Kowalski",\n    "email": "jan@example.com",\n    "phone": "+48 501 234 567",\n    "city": "Warszawa",\n    "street": "Lipowa 12"\n  }\n}';
  const r = redactPII(t, { pseudonyms: true });
  const parsed = JSON.parse(r.redacted); // cudzysłowy i przecinki nietknięte
  expect(parsed.customer.firstName).toBe('[IMIĘ I NAZWISKO]');
  expect(parsed.customer.lastName).toBe('[OSOBA-A]');
  expect(parsed.customer.city).toBe('[MIEJSCOWOŚĆ]');
  expect(parsed.customer.street).toBe('[ADRES]');
  expect(r.redacted.includes('Lipowa')).toBe(false);
  expect(redactPII(r.redacted, { pseudonyms: true }).redacted).toBe(r.redacted);
});
test('JSON: klucze nieosobowe i wartości nie-PII zostają', () => {
  const t = '{ "status": "Aktywny", "name": "Acme Corp", "city": "b/d" }';
  expect(redactPII(t).redacted).toBe(t);
});

// ── URL: ochrona + maskowanie wewnątrz ──
test('URL: parametry osobowe maskowane wewnątrz, struktura adresu zostaje', () => {
  const t = 'Zgłoszenie: https://portal.example.com/ticket?id=123456789&user=tomasz.kaminski&email=jan%40example.com dostępne.';
  const r = redactPII(t);
  expect(r.redacted).toContain('https://portal.example.com/ticket?id=123456789');
  expect(r.redacted).toContain('user=[LOGIN]');
  expect(r.redacted).toContain('email=[EMAIL]');
  expect(r.redacted.includes('tomasz.kaminski')).toBe(false);
  expect(r.redacted.includes('jan%40example.com')).toBe(false);
  expect(redactPII(r.redacted).redacted).toBe(r.redacted);
});
test('URL bez danych osobowych zostaje nietknięty (też z kapitalizowaną ścieżką)', () => {
  const t = 'Repozytorium https://github.com/apache/kafka oraz cennik www.example.com/Cennik-Uslugi.';
  expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
});
test('URL: detektory nazwisk/telefonów nie rozbijają adresu (ochrona sentinelami)', () => {
  const t = 'Profil https://intranet.firma.pl/osoby/Jan-Kowalski?tab=dane w systemie.';
  const r = redactPII(t, { pseudonyms: true });
  // adres pozostaje jednym spójnym URL-em — bez rozerwania maską w środku ścieżki
  expect(r.redacted).toContain('https://intranet.firma.pl/osoby/Jan-Kowalski?tab=dane');
});

// ── LOGIN ──
test('login po kotwicy (też w następnej linii) + powtórzenia w dokumencie', () => {
  const t = 'Login użytkownika:\ntkaminski\n\nNastąpiło poprawne wylogowanie użytkownika "tkaminski" o 16:02.';
  const r = redactPII(t);
  expect(r.redacted.match(/\[LOGIN\]/g)?.length).toBe(2);
  expect(r.redacted.includes('tkaminski')).toBe(false);
  expect(r.redacted).toContain('o 16:02');
});
test('login: identyfikatory systemowe i puste pola zostają', () => {
  const t = 'Identyfikator w systemie:\nUSR-005182\n\nLogin:\nStatus: aktywny';
  const r = redactPII(t).redacted;
  expect(r).toContain('USR-005182');
  expect(r).toContain('Status: aktywny'); // etykieta po pustym „Login:" nie jest wartością
});
test('login respektuje options.types', () => {
  const t = 'Login: tkaminski';
  expect(redactPII(t, { types: [] }).redacted).toBe(t);
  expect(redactPII(t, { types: ['LOGIN'] }).redacted).toContain('[LOGIN]');
});

// ── Telefon z kropkami (mikrotest A) ──
test('telefon: kotwica „Kontakt" + wyliczenie z „oraz", wypełniaczem i prefiksem „+48."', () => {
  const t = 'Kontakt: 512.345.678, +48.512.345.678 oraz stacjonarny 22.501.23.45.';
  const r = redactPII(t);
  expect(r.redacted.match(/\[TELEFON\]/g)?.length).toBe(3);
  expect(r.redacted).not.toMatch(/\d{3}/);
});
test('telefon: człon po „oraz" w wyliczeniu z kotwicą „tel." maskowany', () => {
  const r = redactPII('tel. 512 345 678, 601-234-567 oraz 512.345.678.');
  expect(r.redacted.match(/\[TELEFON\]/g)?.length).toBe(3);
});
test('telefon: pułapki kropkowe (data, wersja, kwota) zostają', () => {
  const t = 'Data 12.05.1990 i wersja 10.2.3 nie są telefonem. Kwota 1.234.567 zł też nie.';
  expect(redactPII(t).redacted).toBe(t);
});

// ── Tablice rejestracyjne w wyliczeniu (mikrotest B) ──
test('tablice: wyliczenie po jednej kotwicy pojazdowej — wszystkie człony', () => {
  const t = 'Zabezpieczono pojazdy: WW 1234A, ZS 4567, WE 123AB, PO 5AB67, KR 8XY90, DW 12345, WGM 1234.';
  const r = redactPII(t);
  expect(r.redacted.match(/\[NR-REJESTRACYJNY\]/g)?.length).toBe(7);
  expect(r.redacted).not.toMatch(/WW|ZS|WE|PO|KR|DW|WGM/);
});
test('tablice: kotwica „parking" z przerwą i kontynuacją „oraz"', () => {
  const r = redactPII('Na parkingu stały też GD 707GG oraz PZE 5U678.');
  expect(r.redacted.match(/\[NR-REJESTRACYJNY\]/g)?.length).toBe(2);
});
test('tablice: pułapki prawne — rozporządzenie (WE) i dyrektywa zostają', () => {
  const t = 'Rozporządzenie (WE) nr 1234/2009 oraz dyrektywa WE 123 to akty prawne, nie tablice.';
  expect(redactPII(t).redacted).toBe(t);
});
test('tablice: idempotencja drugiego przebiegu (kotwica nie zjada „…cyjnym")', () => {
  const r1 = redactPII('Kontrola: pojazd o nr rejestracyjnym WA 12345.').redacted;
  expect(redactPII(r1).redacted).toBe(r1);
});

// ── Miasto po adresie z przyimkiem / nową linią ──
test('miasto po [ADRES] z przyimkiem „w" maskowane; proza bez adresu zostaje', () => {
  const r = redactPII('Biuro przy ul. Morskiej 12 w Gdańsku czynne.');
  expect(r.redacted).toContain('[ADRES] w [MIEJSCOWOŚĆ]');
  const neg = 'Spotkanie projektowe odbyło się w Gdańsku.';
  expect(redactPII(neg).redacted).toBe(neg);
});

// ── Błędy OCR ──
test('OCR: para WERSALIKAMI z homoglifami („J0AN K0WALSKI") maskowana słownikowo', () => {
  const r = redactPII('Zgłoszenie od J0AN K0WALSKI przyjęto.', { pseudonyms: true });
  expect(r.redacted.includes('K0WALSKI')).toBe(false);
  expect(r.redacted.includes('J0AN')).toBe(false);
});
test('OCR: kotwice z homoglifem — „teI:" (telefon) i „uI." (ulica z „Lip0wa")', () => {
  const r = redactPII('teI:\n501234567\n\nuI. Lip0wa 15\n\nWarszawa');
  expect(r.redacted).toContain('[TELEFON]');
  expect(r.redacted).toContain('[ADRES]');
  expect(r.redacted).toContain('[MIEJSCOWOŚĆ]'); // miasto w bloku adresowym pod [ADRES]
  expect(r.redacted.includes('Lip0wa')).toBe(false);
});
test('WERSALIKI: para słownikowa maskowana, nagłówki i identyfikatory zostają', () => {
  const r = redactPII('Poszkodowany JAN KOWALSKI złożył zeznania.', { pseudonyms: true });
  expect(r.redacted.includes('KOWALSKI')).toBe(false);
  const neg = 'SĄD OKRĘGOWY oddalił. CZĘŚĆ IV. WERSJA KOŃCOWA. BALTIC SOLUTIONS Sp. z o.o. Numer seryjny SN-44A8-9912-XXA oraz LT-8844-PL i USR-005182.';
  expect(redactPII(neg, { pseudonyms: true }).redacted).toBe(neg);
});

// Poprawki po audycie adwersarialnym v0.45.0 (obszar URL/LOGIN)
test('URL: JWT i parametry we FRAGMENCIE (#access_token=…) maskowane', () => {
  const t = 'Przekierowanie https://app.firma.pl/callback#access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJqa293YWxza2kifQ.SfKxwRJSMeKKFQT zapisano w logu.';
  const r = redactPII(t);
  expect(r.redacted).toContain('#access_token=[TOKEN]');
  expect(r.redacted.includes('eyJ')).toBe(false);
  expect(r.redacted).toContain('https://app.firma.pl/callback');
});
test('login w cudzysłowie po dwukropku i w guillemetach maskowany', () => {
  const r1 = redactPII('Login: „jkowalski”, hasło osobno.');
  expect(r1.redacted).toContain('„[LOGIN]”');
  expect(r1.redacted).toContain('hasło osobno');
  const r2 = redactPII('Wylogowanie użytkownika «tkaminski» o 14:32.');
  expect(r2.redacted).toContain('«[LOGIN]»');
});
test('kotwica „Login administratora/serwisowy" łapie wartość', () => {
  expect(redactPII('Login administratora: adm_piotrn').redacted).toContain('[LOGIN]');
  expect(redactPII('Login serwisowy: srv_backup').redacted).toContain('[LOGIN]');
});
test('puste „Login:" przed etykietą dwuwyrazową nie maskuje i nie propaguje', () => {
  const t = 'Login:\nSystem operacyjny: Windows 11 Pro\nUwagi: System uruchamia się poprawnie.';
  expect(redactPII(t).redacted).toBe(t);
});
test('nazwa konta w cudzysłowie („konto „Firmowe”") nie jest loginem', () => {
  const t = 'Środki zaksięgowano na konto „Firmowe”.';
  expect(redactPII(t).redacted).toBe(t);
});

// Poprawki po II raporcie testera (v0.45.1)
test('pola administracyjne: „Powiat: Pruszkowski" / „Województwo" nie są osobą', () => {
  const t = 'Powiat:\nPruszkowski\nWojewództwo:\nMazowieckie';
  expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
  const t2 = 'Powiat: Pruszkowski, województwo mazowieckie.';
  expect(redactPII(t2, { pseudonyms: true }).redacted).toBe(t2);
});
test('imię przed maską w nazwie pliku wciągane do maski (maskuj całość)', () => {
  const r = redactPII('Załącznik: Umowa_Kredytowa_Adam_Kowalski.pdf oraz skan_Jan_Nowak.jpg', { pseudonyms: true });
  expect(r.redacted.includes('Adam')).toBe(false);
  expect(r.redacted.includes('Jan_')).toBe(false);
  expect(r.redacted).toContain('Umowa_Kredytowa_[OSOBA-');
  expect(r.redacted).toContain('.pdf');
});
test('OCR: wielkie I w środku nazwiska („KowaIski") — całe słowo w masce, bez ucięcia', () => {
  const r = redactPII('Zgłosił się Jan KowaIski z dokumentami. Pani Anna NowaIska też.', { pseudonyms: true });
  expect(r.redacted.includes('Iski')).toBe(false);
  expect(r.redacted.includes('Iska')).toBe(false);
  expect(r.redacted.includes('Kowa')).toBe(false);
  // token mieszany nienazwiskowy zostaje (bramka słownikowa)
  const neg = 'Urządzenie McIntosh IIe działa poprawnie.';
  expect(redactPII(neg, { pseudonyms: true }).redacted).toBe(neg);
});

// ── Petycja do Urzędu Marszałkowskiego — nad/niedomaskowania z realnego pisma (v0.46.17) ──
// „Urząd/Urzędu Marszałkowski/ego" to nazwa instytucji, nie osoba — „marszałkowski" trafił do
// NON_SURNAME_ADJ. Osoba nazwiskiem „Marszałkowski" nadal łapana w parze z imieniem.
test('przymiotnik urzędowy „Marszałkowskiego" nie jest osobą; instytucja zostaje', () => {
  const t = 'platformach społecznościowych Urzędu Marszałkowskiego Województwa Śląskiego w Katowicach';
  expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
  expect(redactPII('Zarząd Marszałkowski przyjął uchwałę', { pseudonyms: true }).redacted).toBe(
    'Zarząd Marszałkowski przyjął uchwałę',
  );
});
test('osoba o nazwisku „Marszałkowski" w parze z imieniem NADAL maskowana', () => {
  const r = redactPII('Petycję podpisał Jan Marszałkowski, przewodniczący.', { pseudonyms: true });
  expect(r.redacted.includes('Marszałkowski,')).toBe(false);
  expect(r.redacted).toContain('[OSOBA-A]');
  // forma żeńska też (Anna Marszałkowska)
  expect(redactPII('Wniosek złożyła Anna Marszałkowska.', { pseudonyms: true }).redacted.includes('Marszałkowska.')).toBe(
    false,
  );
});
test('adres WERSALIKAMI (skan/OCR) maskowany jak zapis małą literą', () => {
  for (const t of ['UL. JULIUSZA LIGONIA 46', 'AL. JANA PAWŁA II 12', 'OS. TYSIĄCLECIA 3', 'PL. DEFILAD 1']) {
    const r = redactPII(t, { pseudonyms: true });
    expect(r.redacted).toBe('[ADRES]');
  }
  // adres osoby wersalikami (dawniej wyciekał) — zamaskowany w całości
  const os = redactPII('Zamieszkały UL. KWIATOWA 5', { pseudonyms: true });
  expect(os.redacted.includes('KWIATOWA')).toBe(false);
  // „UL" bez kropki i numeru to nie adres (brak FP)
  expect(redactPII('UL to skrót od ulica', { pseudonyms: true }).redacted).toBe('UL to skrót od ulica');
});
test('miejscowość z anotacją jednostki TERYT „(miasto)/(gmina …)" maskowana', () => {
  expect(redactPII('Gliwice (miasto)', { pseudonyms: true }).redacted).toBe('[MIEJSCOWOŚĆ] (miasto)');
  expect(redactPII('Nowa Sól (miasto)', { pseudonyms: true }).redacted).toBe('[MIEJSCOWOŚĆ] (miasto)');
  expect(redactPII('Zabłudów (gmina miejsko-wiejska)', { pseudonyms: true }).redacted).toBe(
    '[MIEJSCOWOŚĆ] (gmina miejsko-wiejska)',
  );
  // kotwica „(miasto)" nie maskuje nazwy instytucji ani przymiotnika
  expect(redactPII('Sąd Rejonowy (miasto)', { pseudonyms: true }).redacted).toBe('Sąd Rejonowy (miasto)');
  expect(redactPII('Śląski (miasto)', { pseudonyms: true }).redacted).toBe('Śląski (miasto)');
  // inny rodzaj nawiasu (nie jednostka TERYT) nie wyzwala maski miejscowości
  expect(redactPII('Wisła (rzeka)', { pseudonyms: true }).redacted).toBe('Wisła (rzeka)');
});

// ── Eponimy uliczne (patroni) bezpośrednio po kotwicy nie są osobą (v0.46.18) ──
// „ulica/rondo/plac X" (też z rangą „ul. gen. X") — to nazwa ulicy, nie człowiek. Strażnik jest
// Zachowawczy: chroni patrona tuż po kotwicy w jednej linii, bez mostkowania spójników (to
// wchłaniało realne osoby — patrz test regresji niżej). Drugi człon wyliczenia „X oraz Y" bywa
// nadmaskowany — to zamaskowana nazwa ulicy, nie wyciek PII (dopuszczalne).
test('patron ulicy bezpośrednio po kotwicy nie jest osobą', () => {
  for (const s of [
    'Mieszkam przy ulicy Stefana Batorego.',
    'Rondo Romana Dmowskiego było zamknięte.',
    'Plac Marszałka Piłsudskiego odnowiono.',
    // kotwica z końcówką diakrytyczną (JS \b jest ASCII-only — wcześniej martwa)
    'Jadąc aleją Tadeusza Kościuszki minął sygnalizację.',
    // ranga między kotwicą a nazwą („ul. gen. …", „ul. ks. …")
    'Parafia przy ul. ks. Jerzego Popiełuszki.',
    'Mieszka przy ul. gen. Władysława Andersa w tym mieście.',
    // krótka forma solo („Ronda Dmowskiego"), obok pełnej i mostu
    'Na odcinku od Ronda Dmowskiego do mostu Piłsudskiego objazd.',
  ]) {
    expect(redactPII(s, { pseudonyms: true }).redacted).toBe(s);
  }
  // wyliczenie: pierwszy patron (tuż po kotwicy) zawsze chroniony
  const enl = 'Do kolizji doszło u zbiegu ulic Jana Kilińskiego oraz Stefana Batorego.';
  expect(redactPII(enl, { pseudonyms: true }).redacted).toContain('Jana Kilińskiego');
});
// Regresja (audyt v0.46.18): osoba w następnej klauzuli/wierszu po eponimie musi być maskowana —
// strażnik uliczny działa tylko w obrębie jednej linii i nie wchłania osoby przez „,"/„\n"/kropkę.
test('osoba po eponimie ulicznym (nowa linia/przecinek/kropka) NADAL maskowana', () => {
  const a = redactPII('Miejsce: skwer Wojciecha Korfantego\nRoman Dmowski zeznał, że tam był.', { pseudonyms: true }).redacted;
  expect(a.includes('Roman Dmowski')).toBe(false);
  const b = redactPII('Na rogu ulicy Tadeusza Kościuszki, Krzysztof Anders oddalił się z miejsca.', { pseudonyms: true }).redacted;
  expect(b.includes('Krzysztof Anders')).toBe(false);
  const c = redactPII('Parafia przy al. Jana Pawła II\nProboszcz ks. Tadeusz Zieliński potwierdził zdarzenie.', { pseudonyms: true }).redacted;
  expect(c.includes('Tadeusz Zieliński')).toBe(false);
  // kropka kończąca zdanie nie może przedłużać kotwicy ulicznej na kolejne zdanie
  const d = redactPII('Mieszka przy ulicy Tadeusza Kościuszki. Krzysztof Anders był świadkiem.', { pseudonyms: true }).redacted;
  expect(d.includes('Krzysztof Anders')).toBe(false);
});
test('REGRESJA: realna osoba w sąsiedztwie słowa „ulica" NADAL maskowana', () => {
  // kotwica uliczna zwęża się do „ulica <Nazwa>"; „na ulicy <czasownik> <Osoba>" to człowiek
  const a = redactPII('Na ulicy spotkałem Jana Kowalskiego.', { pseudonyms: true }).redacted;
  expect(a.includes('Jana Kowalskiego')).toBe(false);
  const b = redactPII('Zdiagnozowano chorobę Jana Kowalskiego w szpitalu.', { pseudonyms: true }).redacted;
  expect(b.includes('Jana Kowalskiego')).toBe(false);
  const c = redactPII('Obecni byli Jan Kowalski oraz Anna Nowak.', { pseudonyms: true }).redacted;
  expect(c.includes('Jan Kowalski')).toBe(false);
  expect(c.includes('Anna Nowak')).toBe(false);
  // ranga/tytuł bez kotwicy ulicznej nie chroni osoby (gen./ks. to człowiek, nie patron ulicy)
  expect(redactPII('Rozkaz wydał gen. Jan Kowalski osobiście.', { pseudonyms: true }).redacted.includes('Jan Kowalski')).toBe(false);
  expect(redactPII('Mszę odprawił ks. Jan Kowalski.', { pseudonyms: true }).redacted.includes('Jan Kowalski')).toBe(false);
  // ulica z numerem (adres) + nowa linia + osoba — osoba nadal maskowana (adres to [ADRES], nie kotwica)
  expect(redactPII('Biuro: ul. Zielona 5\nJan Kowalski złożył wniosek.', { pseudonyms: true }).redacted.includes('Jan Kowalski')).toBe(false);
});

// ── Domknięcia z audytu v0.46.19: łącznik przy etykiecie, typy ulic, przymiotnik powiatowy, zdrobnienia ──
test('PESEL/NIP/REGON po słabym łączniku („to/o numerze/nr") maskowane mimo złej sumy', () => {
  expect(redactPII('jego PESEL to 71030512399', { pseudonyms: true }).redacted).toContain('[PESEL]');
  expect(redactPII('PESEL o numerze 89010112345', { pseudonyms: true }).redacted).toContain('[PESEL]');
  expect(redactPII('NIP to 1234563218', { pseudonyms: true }).redacted).toContain('[NIP]');
  expect(redactPII('REGON nr 123456785', { pseudonyms: true }).redacted).toContain('[REGON]');
});
test('adres z typem ulicy bez skrótu (Rondo/most/skwer/bulwar) maskowany; „Park …" to nie adres', () => {
  expect(redactPII('zam. Rondo Romana Dmowskiego 3/7 w Warszawie', { pseudonyms: true }).redacted).toContain('[ADRES]');
  expect(redactPII('biuro: skwer Kościuszki 12', { pseudonyms: true }).redacted).toContain('[ADRES]');
  expect(redactPII('mieszka przy most Piłsudskiego 5', { pseudonyms: true }).redacted).toContain('[ADRES]');
  // „park" wykluczone — częsta nazwa instytucji („Park Narodowy … 2024") dawała FP
  const neg = 'Park Narodowy Gór Stołowych 2024 obchodzi jubileusz.';
  expect(redactPII(neg, { pseudonyms: true }).redacted).toBe(neg);
  // Rok (4 cyfry 1900–2099) po nowym typie obiektu to nie numer domu (regresja z audytu v0.46.19)
  for (const y of ['Bulwar Filadelfijski 1998 objęty rewitalizacją.', 'Most Grunwaldzki 1910 wybudowano.', 'Skwer Powstańców 1944 odsłonięto.']) {
    expect(redactPII(y, { pseudonyms: true }).redacted).toBe(y);
  }
  // …ale realny numer domu (mała liczba/mieszkanie) nadal adresem
  expect(redactPII('Bulwar Nadmorski 10', { pseudonyms: true }).redacted).toBe('[ADRES]');
});
test('kotwica IBAN nie zjada liter następnego słowa (diakrytyk po IBAN)', () => {
  const r = redactPII('na rachunek wspólnoty PL61 1090 1014 0000 0712 1981 3152 wpłynęły zaliczki.', { pseudonyms: true }).redacted;
  expect(r).toContain('[NR-KONTA]');
  expect(r).toContain('wpłynęły'); // słowo nietknięte (dawniej „[NR-KONTA]łynęły")
  expect(r.includes('[NR-KONTA]łynęły')).toBe(false); // brak zjedzenia „wp"
});

// ── Domknięcia z audytu v0.46.20: imię osierocone (newline / panieńskie „z"), REGON wielowyrazowy ──
test('imię na końcu wiersza przed potwierdzonym nazwiskiem w następnej linii — maskowane w całości', () => {
  for (const t of ['Jan\nWiśniewski złożył wniosek.', 'Starosta Jan\nWiśniewski przeprowadził kontrolę.']) {
    const r = redactPII(t, { pseudonyms: true }).redacted;
    expect(/\bJan\b/.test(r)).toBe(false);
    expect(r.includes('Wiśniewski')).toBe(false);
  }
  // proza na końcu wiersza (nie imię) nie jest wciągana do maski
  expect(redactPII('protokół\nKowalski podpisał.', { pseudonyms: true }).redacted).toContain('protokół');
});
test('nazwisko panieńskie „Imię z Nazwiskoskich"/„z domu" — jedna osoba; narzędnik „z Kowalskim" — dwie', () => {
  for (const t of ['Gosia z Lewandowskich głosowała przeciw.', 'Anna z Kowalskich była obecna.', 'Barbara\nz Nowaków była obecna.']) {
    const r = redactPII(t, { pseudonyms: true }).redacted;
    expect(/\b(Gosia|Anna|Barbara)\b/.test(r)).toBe(false); // imię NIE osierocone (też po łamaniu wiersza)
    expect(/Lewandowskich|Kowalskich|Nowaków/.test(r)).toBe(false);
  }
  expect(redactPII('Maria Nowak z domu Zielińska przyszła.', { pseudonyms: true }).redacted.includes('Zielińska')).toBe(false);
  // Regresja: narzędnik „z Kowalskim" = „z kimś" (dwie osoby) — imię musi zostać
  const instr = redactPII('Anna rozmawiała z Kowalskim wczoraj.', { pseudonyms: true }).redacted;
  expect(instr).toContain('Anna');
  // miejsce po „z" nie jest osobą
  expect(redactPII('Jan wrócił z Krakowa wieczorem.', { pseudonyms: true }).redacted).toContain('z Krakowa');
});
test('REGON/PESEL po ETYKIECIE z wieloma wyrazami wtrącenia maskowane', () => {
  expect(redactPII('REGON zakładu opiekuńczego wynosi 012345675', { pseudonyms: true }).redacted).toContain('[REGON]');
  // bez etykiety liczba nie jest maskowana jako REGON
  expect(redactPII('Rozliczenie za rok 2023 i pozycja 012345675 gotowe.', { pseudonyms: true }).redacted).toContain('012345675');
});
test('przymiotnik ODMIEJSCOWY powiatowy po roli to nie nazwisko; realne nazwisko po roli — tak', () => {
  expect(redactPII('Z upoważnienia Starosty Wołomińskiego', { pseudonyms: true }).redacted).toBe('Z upoważnienia Starosty Wołomińskiego');
  expect(redactPII('Decyzja Wojewody Mazowieckiego', { pseudonyms: true }).redacted).toBe('Decyzja Wojewody Mazowieckiego');
  // po roli realne nazwisko nadal maskowane
  expect(redactPII('Prezes Kowalski podpisał uchwałę.', { pseudonyms: true }).redacted.includes('Kowalski')).toBe(false);
});
test('zdrobnienia imion w parze z nazwiskiem maskowane; samo zdrobnienie/wyraz pospolity — nie', () => {
  for (const t of ['Zgłosił się Janek Kowalski.', 'Rozmawiałem z Kasią Nowak.', 'Tomek Wiśniewski zeznał.', 'Zosia Dąbrowska przyszła.']) {
    const r = redactPII(t, { pseudonyms: true }).redacted;
    expect(/Kowalski|Nowak|Wiśniewski|Dąbrowska/.test(r)).toBe(false);
    expect(r).toContain('[OSOBA-A]');
  }
  // samo zdrobnienie / zdrobnienie + wyraz pospolity (mała litera) — nie maskowane (brak nazwiska)
  for (const neg of ['Janek poszedł do sklepu.', 'To była wielka anka zamówień.', 'Elka wisiała na ścianie.']) {
    expect(redactPII(neg, { pseudonyms: true }).redacted).toBe(neg);
  }
});

// ── Telefon: most „pod numerem" po kotwicy; bez kotwicy 2-3-2-2 świadomie nie maskowany (v0.46.18) ──
test('telefon 2-3-2-2 po kotwicy „kontakt … pod numerem" (też przez nową linię)', () => {
  const t = 'Prosimy o kontakt telefoniczny pod numerem\n32 774 91 55 lub adresem.';
  const r = redactPII(t, { pseudonyms: true }).redacted;
  expect(r.includes('32 774 91 55')).toBe(false);
  expect(r).toContain('[TELEFON]');
});
test('REGRESJA: liczba 2-3-2-2 bez kontekstu telefonicznego NIE jest telefonem', () => {
  // „nadmaskowanie gorsze niż drobny wyciek" — numer pozycji/inwentarza zostaje jawny
  const t = 'Pozycja 32 774 91 55 w wykazie inwentarza magazynowego.';
  expect(redactPII(t, { pseudonyms: true }).redacted).toBe(t);
});
// ── Telefon: „pod numerem" po czasowniku kontaktu z krótkim wtrąceniem (ewaluacja 50 pism, grupa D) ──
test('telefon po „kontaktować się ze mną pod numerem" i podobnych zwrotach kontaktu', () => {
  const T = '[TELEFON]';
  const cases: Array<[string, string]> = [
    ['W razie pytań proszę kontaktować się ze mną pod numerem 22 379 56 66.', `W razie pytań proszę kontaktować się ze mną pod numerem ${T}.`],
    ['Proszę o kontakt ze mną pod nr 12 672 59 69.', `Proszę o kontakt ze mną pod nr ${T}.`],
    ['Proszę skontaktować się z nami bezpośrednio pod numerem 61 262 16 30 w godzinach pracy.', `Proszę skontaktować się z nami bezpośrednio pod numerem ${T} w godzinach pracy.`],
    ['Można dzwonić do mnie pod numer telefonu 22 194 50 69.', `Można dzwonić do mnie pod numer telefonu ${T}.`],
    ['Jestem dostępny pod numerem 12 041 18 95.', `Jestem dostępny pod numerem ${T}.`],
    ['Proszę telefonować pod numerem\n32 774 91 55.', `Proszę telefonować pod numerem\n${T}.`],
    ['Proszę kontaktować się ze mną pod numerem\n22 379 56 66.', `Proszę kontaktować się ze mną pod numerem\n${T}.`],
    // adresat po „z/ze", inne wtrącenia, przecinek, godziny, przymiotnik przed „numerem", liczba mnoga
    ['W razie pytań proszę kontaktować się z działem kadr pod numerem 22 379 56 66.', `W razie pytań proszę kontaktować się z działem kadr pod numerem ${T}.`],
    ['Proszę kontaktować się z sekretariatem pod numerem 22 379 56 66.', `Proszę kontaktować się z sekretariatem pod numerem ${T}.`],
    ['Proszę kontaktować się z Panią Kierownik pod numerem 22 379 56 66.', `Proszę kontaktować się z Panią Kierownik pod numerem ${T}.`],
    ['Proszę kontaktować się ze mną wyłącznie pod numerem 22 379 56 66.', `Proszę kontaktować się ze mną wyłącznie pod numerem ${T}.`],
    ['Proszę kontaktować się ze mną telefonicznie lub mailowo pod numerem 22 379 56 66.', `Proszę kontaktować się ze mną telefonicznie lub mailowo pod numerem ${T}.`],
    ['Proszę kontaktować się ze mną, pod numerem 22 379 56 66.', `Proszę kontaktować się ze mną, pod numerem ${T}.`],
    ['Proszę dzwonić w godzinach 8-16 pod numer 22 379 56 66.', `Proszę dzwonić w godzinach 8-16 pod numer ${T}.`],
    ['Proszę o kontakt pod wskazanym numerem 22 379 56 66.', `Proszę o kontakt pod wskazanym numerem ${T}.`],
    ['Proszę kontaktować się ze mną pod numerami 22 379 56 66 lub 22 379 56 67.', `Proszę kontaktować się ze mną pod numerami ${T} lub ${T}.`],
    ['Jestem osiągalna pod numerem 22 379 56 66.', `Jestem osiągalna pod numerem ${T}.`],
    ['Biuro jest dostępne telefonicznie pod numerem 22 379 56 66.', `Biuro jest dostępne telefonicznie pod numerem ${T}.`],
    // „W razie pytań" bez czasownika i osoba po „Pan/Pani" przed „dostępny/osiągalna"
    ['W razie pytań pod numerem 22 123 45 67.', `W razie pytań pod numerem ${T}.`],
    ['W razie pytań lub wątpliwości, pod nr 22 123 45 67.', `W razie pytań lub wątpliwości, pod nr ${T}.`],
    ['W razie pytań pod numerem 221234567.', `W razie pytań pod numerem ${T}.`],
    ['Pan Nowak dostępny jest pod numerem 22 123 45 67.', `Pan [IMIĘ I NAZWISKO] dostępny jest pod numerem ${T}.`],
    ['Pani Anna Kos będzie osiągalna pod numerem 22 123 45 67.', `Pani [IMIĘ I NAZWISKO] będzie osiągalna pod numerem ${T}.`],
    ['Pani Kierownik jest dostępna telefonicznie pod numerem 22 123 45 67.', `Pani Kierownik jest dostępna telefonicznie pod numerem ${T}.`],
  ];
  for (const [inp, out] of cases) expect(redactPII(inp).redacted).toBe(out);
});
test('REGRESJA: „dostępny pod numerem" przy rzeczy (dokument, faktura, wpis) i numer z „/rok" nie robią telefonu', () => {
  const keep = [
    'Sprawa jest dostępna pod numerem 12 345 67 89 w systemie e-Sąd.',
    'Ogłoszenie jest dostępne pod numerem 22 379 56 66 w BIP urzędu.',
    'Druk ZUS jest dostępny pod nr 12 345 67 89 na stronie.',
    'Dokument dostępny pod numerem 22 379 56 66/2024.',
    'Wpis dostępny pod nr 22 379 56 66 w rejestrze.',
    'Lokal dostępny pod numerem 22 379 56 66 przy ul. Długiej.',
    'Faktura dostępna pod numerem 22 379 56 66.',
    'Produkt dostępny pod numerem 32 774 91 55 w katalogu.',
    'Pozycja dostępna pod numerem 22 379 56 66, w wykazie.',
    'Proszę kontaktować się ze mną pod numerem 22 379 56 66/2024.',
    'Kontaktował się z urzędem w sprawie wpisu pod numerem 22 379 56 66.',
    // „Pan/Pani" z wyrazem małą literą, rzecz osoby, „w razie pytań" z dalszym opisem sprawy
    'Pani sprawa dostępna jest pod numerem 12 345 67 89.',
    'W razie pytań dotyczących sprawy prowadzonej pod numerem 12 345 67 89.',
    'W razie pytań w sprawie pod numerem 12 345 67 89.',
    'W razie pytań pod numerem 22 379 56 66/2024.',
    'W razie pytań pod numerem 12 345 67 89 zł.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
});
test('REGRESJA: „pod numerem" bez zwrotu kontaktu albo przy rejestrze, sprawie, KRS nie robi telefonu', () => {
  const keep = [
    'Spółka wpisana do rejestru pod numerem 22 379 56 66.',
    'Sprawa prowadzona pod numerem 12 345 67 89.',
    'Spółka kontaktowała się w sprawie wpisu pod numerem 22 379 56 66.',
    'Kontaktował się z nami w sprawie faktury pod numerem 12 345 67 89.',
    'Dzwonił w sprawie faktury pod numerem 2024/123/456.',
    'Lek dostępny pod numerem katalogowym 12 345 67 89.',
    'Proszę kontaktować się ze mną pod numerem 12.10.2026 9:45.',
    'Środki dostępne pod numerem 12 345 67 89 zł.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  // Rzecz osoby („Akta Pana Nowaka dostępne są …") to numer akt, nie telefon tej osoby.
  expect(redactPII('Akta Pana Nowaka dostępne są pod numerem 12 345 67 89.').redacted).toBe(
    'Akta Pana [IMIĘ I NAZWISKO] dostępne są pod numerem 12 345 67 89.',
  );
  expect(redactPII('Spółka wpisana do KRS pod numerem 0000123456.').redacted).toBe('Spółka wpisana do KRS pod numerem [KRS].');
});
test('REGRESJA: „W razie pytań" i „Pan/Pani … dostępny" przed „pod numerem" przy numerze, który telefonem nie jest', () => {
  // Dłuższy ciąg cyfr, 9 cyfr od zera, numer sprawy, kwota, data albo rzecz po „Pan/Pani" zostają jawne.
  const keep = [
    'W razie pytań pod numerem 1234/2024.',
    'W razie pytań pod numerem 22 123 45 67 zł.',
    'W razie pytań pod numerem sprawy 22 123 45 67.',
    'W razie wątpliwości co do wpisu pod numerem 12 345 67 89.',
    'W razie pytań dotyczących faktury pod numerem 12 345 67 89.',
    'W razie problemów z dostawą pod numerem 22 123 45 67.',
    'W razie pytań z zakresu podatków pod numerem 22 123 45 67.',
    'Pani decyzja dostępna jest pod numerem 12 345 67 89.',
    'Pan wniosek dostępny jest pod numerem 12 345 67 89.',
    'W razie pytań pod numerem 01 123 45 67.',
    'W razie pytań pod numerem 22 123 45 67 89 10.',
    'W razie pytań pod numerem 12.03.2024.',
    'W razie pytań pod numerem 22-123-45-67/2024.',
    'W razie pytań pod numerem 123456789 zł.',
    'Jestem dostępny pod numerem 2024 123 45 67.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  expect(redactPII('Pan Nowak dostępny jest pod numerem 2024 123 45 67.').redacted).toBe(
    'Pan [IMIĘ I NAZWISKO] dostępny jest pod numerem 2024 123 45 67.',
  );
});
test('REGRESJA: „kontakt z …" w opisie zdarzenia albo przy imiesłowie przed „pod numerem" nie robi telefonu', () => {
  // Adresat po „z/ze" liczy się tylko po prośbie o kontakt i bez imiesłowu („wpisaną", „prowadzonego"):
  // tu „pod numerem" to numer wpisu, sprawy, polisy, księgi albo lokalu.
  const keep = [
    'Skontaktowano się z dłużnikiem figurującym pod numerem 12 345 67 89 w rejestrze BIG.',
    'Kontakt z firmą wpisaną pod numerem 12 345 67 89 do rejestru.',
    'Kontakt z wnioskodawcą zarejestrowanym pod numerem 12 345 67 89.',
    'Kontaktowano się ze stroną postępowania zarejestrowanego pod nr 12 345 67 89.',
    'Skontaktowano się z osobą ubezpieczoną pod numerem 12 345 67 89 polisy.',
    'Kontakt z pacjentem przyjętym pod numerem 12 345 67 89 księgi głównej.',
    'Kontakt z uczestnikiem postępowania prowadzonego pod numerem 22 379 56 66.',
    'Kontakt z towarem oznaczonym pod numerem 22 379 56 66.',
    'Kontakt z decyzją wydaną pod numerem 22 379 56 66.',
    'Kontaktowano się z lokatorem mieszkania pod numerem 12 345 67 89.',
    'Sprawa o kontakty z dzieckiem prowadzona pod numerem 12 345 67 89.',
    'Wniosek o ustalenie kontaktów z małoletnim zarejestrowano pod numerem 22 379 56 66.',
    'Kontakt z dzieckiem ustalony pod numerem 12 345 67 89.',
    'Kontakty z kontrahentem zarejestrowane pod numerem 12 345 67 89.',
    'Kontaktów z wnioskodawcą nie odnotowano pod numerem 12 345 67 89.',
    'Kontakt ze strony urzędu pod numerem 12 345 67 89.',
    'Proszę kontaktować się z firmą wpisaną pod numerem 12 345 67 89.',
    'Proszę o kontakt ze stroną postępowania pod numerem 12 345 67 89.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  // Prośba o kontakt z adresatem dalej maskuje.
  expect(redactPII('Proszę o kontakt z sekretariatem pod numerem 22 379 56 66.').redacted).toBe('Proszę o kontakt z sekretariatem pod numerem [TELEFON].');
  expect(redactPII('Skontaktuj się z nami pod nr 22 379 56 66.').redacted).toBe('Skontaktuj się z nami pod nr [TELEFON].');
  expect(redactPII('Kontakt ze mną pod numerem 22 379 56 66.').redacted).toBe('Kontakt ze mną pod numerem [TELEFON].');
});

// ── Wydajność: żadne wejście nie może zamrozić karty (wzorce kwadratowe, audyt UI 2026-10) ──
test('czas liniowy na patologicznych wejściach (każde < 500 ms przy ~100 tys. znaków)', () => {
  const inputs: Record<string, string> = {
    'litery bez @': 'a'.repeat(100_000),
    hex: 'abcdef0123'.repeat(10_000),
    'spacje w wierszu': `x${' '.repeat(100_000)}x`,
    nawiasy: '('.repeat(50_000),
    'polskie wersaliki': 'Ż'.repeat(100_000),
    'cyfry i kropki': '1.1.'.repeat(25_000),
    'kotwica tablicy': 'rejestracyjny '.repeat(7_000),
    'łańcuch z myślnikami': 'Abc-'.repeat(25_000),
    'litera i kropka': 'a.'.repeat(50_000),
    'znak sprawy': 'AB.'.repeat(30_000),
  };
  for (const [name, text] of Object.entries(inputs)) {
    expect(fastestMs(() => redactPII(text), 500), name).toBeLessThan(500);
  }
}, LIMIT_TESTU_CZASU);
test('e-maile sklejone i w łańcuchu maskowane jak dotąd (szybka ścieżka e-mail)', () => {
  // myślnik należy do klasy części lokalnej, więc drugi adres pochłania go — tak było zawsze
  expect(redactPII('jan@x.pl-anna@y.pl').redacted).toBe('[EMAIL][EMAIL]');
  expect(redactPII('a@b.pl.c@d.pl').redacted).toBe('[EMAIL][EMAIL]');
  expect(redactPII('Pisz: piotr.wiśniewski@firma.pl, kopia do biuro@firma.pl.').redacted).toBe('Pisz: [EMAIL], kopia do [EMAIL].');
  expect(redactPII('https://portal.example.com/?email=jan%40example.com&id=7').redacted).toBe('https://portal.example.com/?email=[EMAIL]&id=7');
});
test('CRLF: pole formularza w tej samej linii zachowuje windowsowy koniec wiersza', () => {
  const r = redactPII('Nazwisko: Kowalski\r\nImię: Jan\r\nUwagi: brak\r\n').redacted;
  expect(r).toBe('Nazwisko: [IMIĘ I NAZWISKO]\r\nImię: [IMIĘ I NAZWISKO]\r\nUwagi: brak\r\n');
});
test('miejscowość z etykietą TERYT po myślniku-wypunktowaniu nadal maskowana', () => {
  expect(redactPII('-Gliwice (miasto)').redacted).toBe('-[MIEJSCOWOŚĆ] (miasto)');
});
test('DOWOD — wzór MSWiA ABS123456 i numery z poprawną sumą bez kontekstu', () => {
  expect(isValidDowod('ABS123456')).toBe(true);
  expect(isValidDowod('ABS123457')).toBe(false);
  // numery liczone wagami 7,3,1,9,7,3,1,7,3 — dawniej odrzucane (przesunięte wagi części cyfrowej)
  for (const nr of ['PHO996589', 'BZF219030', 'FXB481077', 'WVV570316', 'JHU038524']) {
    expect(isValidDowod(nr), nr).toBe(true);
    expect(redactPII(`Okazał dokument ${nr} przy odbiorze.`).redacted).toBe('Okazał dokument [NR-DOWODU] przy odbiorze.');
  }
});

// ── Audyt, partia b1: czyste wyjście (tekst poza maską bez zmian) ──
const keep = (texts: string[], opts?: Parameters<typeof redactPII>[1]): void => {
  for (const t of texts) expect(redactPII(t, opts).redacted, t).toBe(t);
};
test('K02: odstępy wokół maski osoby zostają co do znaku (tabulatory, wyrównanie spacjami)', () => {
  expect(redactPII('Lekarz SOR: lek. Natalia Wróbel   Pielęgniarka: Ewa Kruk').redacted).toBe(
    'Lekarz SOR: lek. [IMIĘ I NAZWISKO]   Pielęgniarka: [IMIĘ I NAZWISKO]',
  );
  expect(redactPII('2024-03-01\tJan Kowalski\tWarszawa\t1250,00').redacted).toBe('2024-03-01\t[IMIĘ I NAZWISKO]\tWarszawa\t1250,00');
  expect(redactPII('Wystawił: Marek Dąbrowski     Odebrał: Ewa Kamińska').redacted).toBe(
    'Wystawił: [IMIĘ I NAZWISKO]     Odebrał: [IMIĘ I NAZWISKO]',
  );
  expect(redactPII('Dyrektor\tJan Kowalski\tWarszawa').redacted).toBe('Dyrektor\t[IMIĘ I NAZWISKO]\tWarszawa');
  // K03: tabulator w osobie to granica komórki — każda komórka ma maskę, liczba kolumn zostaje
  expect(redactPII('Jan\tKowalski\tWarszawa').redacted).toBe('[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\tWarszawa');
  expect(redactPII('Pan   Jan Kowalski   Nr 5').redacted).toBe('Pan   [IMIĘ I NAZWISKO]   Nr 5');
  // małżonkowie: spójnik i odstępy z oryginału („oraz" nie zamienia się w „i")
  expect(redactPII('Anna oraz Jan Kowalscy').redacted).toBe('[IMIĘ I NAZWISKO] oraz [IMIĘ I NAZWISKO]');
  expect(redactPII('Anna   i   Jan Kowalscy', { pseudonyms: true }).redacted).toBe('[OSOBA-A]   i   [OSOBA-A]');
  // rola/tytuł przed maską z oryginalnym odstępem (para morfologiczna, wyzwalacz, wersaliki, OCR)
  expect(redactPII('Prezes\tGzowski\tKraków').redacted).toBe('Prezes\t[IMIĘ I NAZWISKO]\tKraków');
  expect(redactPII('Kierownik\tKowalski\t5000').redacted).toBe('Kierownik\t[IMIĘ I NAZWISKO]\t5000');
  expect(redactPII('Pan Dyrektor\tKowalski').redacted).toBe('Pan Dyrektor\t[IMIĘ I NAZWISKO]');
  expect(redactPII('SSO\tJAN KOWALSKI').redacted).toBe('SSO\t[IMIĘ I NAZWISKO]');
  expect(redactPII('PREZES   JAN   KOWALSKI').redacted).toBe('PREZES   [IMIĘ I NAZWISKO]');
  expect(redactPII('Firma\tKowaIski').redacted).toBe('Firma\t[IMIĘ I NAZWISKO]');
  expect(redactPII('Jan Nowak\tAnna Kowalska', { pseudonyms: true }).redacted).toBe('[OSOBA-A]\t[OSOBA-B]');
});
test('K02: niedoklejona reszta po masce miejscowości wraca z oryginalnym separatorem', () => {
  expect(redactPII('kod\tmiasto\tkraj\n00-001\tWarszawa\tPolska').redacted).toBe('kod\tmiasto\tkraj\n[KOD-POCZTOWY]\t[MIEJSCOWOŚĆ]\tPolska');
  expect(redactPII('00-950   Warszawa   Mazowieckie').redacted).toBe('[KOD-POCZTOWY]   [MIEJSCOWOŚĆ]   Mazowieckie');
  expect(redactPII('Jan\tKowalski\t00-001\tWarszawa\tMazowieckie\tPolska').redacted).toBe(
    '[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\t[KOD-POCZTOWY]\t[MIEJSCOWOŚĆ]\tMazowieckie\tPolska',
  );
  expect(redactPII('zamieszkały w Krakowie\tPolska').redacted).toBe('zamieszkały w [MIEJSCOWOŚĆ]\tPolska');
  expect(redactPII('ul. Długa 5, Warszawa\tPolska').redacted).toBe('[ADRES], [MIEJSCOWOŚĆ]\tPolska');
  expect(redactPII('Jan Kowalski, ur. 12.03.1980 r. w Krakowie\tPolska').redacted).toBe(
    '[IMIĘ I NAZWISKO], ur. [DATA-URODZENIA] r. w [MIEJSCOWOŚĆ]\tPolska',
  );
  expect(redactPII('Polska\tWarszawa, ul. Długa 5').redacted).toBe('Polska\t[MIEJSCOWOŚĆ], [ADRES]');
  expect(redactPII('Polska\tGliwice (miasto)').redacted).toBe('Polska\t[MIEJSCOWOŚĆ] (miasto)');
  expect(redactPII('00-001 Warszawa    Tel. 22 123 45 67').redacted).toBe('[KOD-POCZTOWY] [MIEJSCOWOŚĆ]    Tel. [TELEFON]');
});
test('K02 pułapki: nazwy własne i nagłówki z wyrównaniem nadal bez zmian', () => {
  keep([
    'Rondo Romana Dmowskiego   Wjazd od strony parku',
    'Sąd Rejonowy   Wydział Cywilny   Sekcja Druga',
    'Nowa Ruda   Gmina Miejska',
    'Imię\tNazwisko\tStanowisko\tDział',
    'Prezes   Zarządu   Spółki',
    'Plac Jana Pawła   Parking',
    'Aleja Jana   Pawła II   Gdańsk',
    'Klinika Kardiologii   Oddział Intensywnej Terapii',
    'Mieszkam przy ulicy Jana Pawła w Krakowie.',
    'Dz. U. poz. 12-345\tWarszawa\tPolska',
    'Spotkanie w Gdańsku\tPolska\tjutro',
    'Sąd Okręgowy w Warszawie\tWydział I Cywilny',
    'Wojewoda Mazowiecki\tWarszawa\tPolska',
    'Na rynku w Krakowie    Sukiennice',
    'Starosty Wołomińskiego\tWołomin',
    'Elektro-Instal Sp. z o.o.\tNowa Ruda',
  ]);
});

test('K18: etykieta „krs" zostaje w oryginalnym zapisie', () => {
  expect(redactPII('krs: 0000123456').redacted).toBe('krs: [KRS]');
  expect(redactPII('krs=0000123456').redacted).toBe('krs=[KRS]');
  expect(redactPII('Krs: 0000123456, regon: 012345678').redacted).toBe('Krs: [KRS], regon: [REGON]');
  // pułapki: wielkie litery i kotwice z wypełniaczem jak dotąd; wzmianka bez numeru bez zmian
  expect(redactPII('nr KRS 0000123456').redacted).toBe('nr KRS [KRS]');
  expect(redactPII('Spółka wpisana do KRS pod numerem 0000123456.').redacted).toBe('Spółka wpisana do KRS pod numerem [KRS].');
  keep(['Wpis do KRS z dnia 12.03.2020 dokonany przez Sąd Rejonowy.', 'ustawa o KRS z 1997 r., art. 36 ust. 1']);
});

test('K19: wyliczenie telefonów po „lub/albo/bądź", „/" i „;" — maskowane wszystkie numery', () => {
  expect(redactPII('tel. 601-222-333 lub 22 501 23 45').redacted).toBe('tel. [TELEFON] lub [TELEFON]');
  expect(redactPII('tel. 12 634 55 22 / 12 634 55 23').redacted).toBe('tel. [TELEFON] / [TELEFON]');
  expect(redactPII('Kontakt: 512 345 678 / 22 501 23 45').redacted).toBe('Kontakt: [TELEFON] / [TELEFON]');
  expect(redactPII('tel. 601 222 333 albo 22 501 23 46').redacted).toBe('tel. [TELEFON] albo [TELEFON]');
  expect(redactPII('tel. 601 222 333; 22 501 23 46').redacted).toBe('tel. [TELEFON]; [TELEFON]');
  expect(redactPII('tel. 601 222 333 bądź 22 501 23 46').redacted).toBe('tel. [TELEFON] bądź [TELEFON]');
  expect(redactPII('Tel. kontaktowy: 601 222 333 albo stacjonarny 22 501 23 45').redacted).toBe(
    'Tel. kontaktowy: [TELEFON] albo stacjonarny [TELEFON]',
  );
  // prefiks „0048" po „lub" przejmuje tryb (a) w całości — bez ogona „33 48"
  expect(redactPII('tel. +48 61 852 33 47 lub 0048 61 852 33 48').redacted).toBe('tel. [TELEFON] lub [TELEFON]');
});
test('K19: kropka skrótu przed kolejnym numerem zostaje („kom. [TELEFON]", nie „kom[TELEFON]")', () => {
  expect(redactPII('tel. 22 501 23 45, kom. 601 222 333').redacted).toBe('tel. [TELEFON], kom. [TELEFON]');
  expect(redactPII('tel. 22 501 23 45 oraz tel. 22 501 23 46').redacted).toBe('tel. [TELEFON] oraz tel. [TELEFON]');
  expect(redactPII('Telefon 512 345 678, tel. 601 234 567').redacted).toBe('Telefon [TELEFON], tel. [TELEFON]');
});
test('K19 pułapki: kwota, data, przepis, numer wewnętrzny i niepełny numer po separatorze zostają', () => {
  keep(['Pozycja 32 774 91 55 w wykazie lub 32 774 91 56', 'Wpłata 120 000 000 zł lub 130 000 000 zł']);
  const cases: [string, string][] = [
    ['tel. 601 222 333 lub 120 000 000 zł', 'tel. [TELEFON] lub 120 000 000 zł'],
    ['tel. 601 222 333, 120 000 000 zł', 'tel. [TELEFON], 120 000 000 zł'],
    ['tel. 601 222 333 / 12/03/2020', 'tel. [TELEFON] / 12/03/2020'],
    ['tel. 601 222 333; pozycja 32 774 91 55 w wykazie', 'tel. [TELEFON]; pozycja 32 774 91 55 w wykazie'],
    ['tel. 22 501 23 45 / Dz.U. 2020 poz. 1234', 'tel. [TELEFON] / Dz.U. 2020 poz. 1234'],
    ['Kontakt: 512 345 678 / art. 22 ust. 1 pkt 2', 'Kontakt: [TELEFON] / art. 22 ust. 1 pkt 2'],
    ['tel. 22 501 23 45 / 46', 'tel. [TELEFON] / 46'],
    ['tel. 601 222 333 lub 601 222 33', 'tel. [TELEFON] lub 601 222 33'],
    ['tel. 601 222 333 lub 0000123456', 'tel. [TELEFON] lub 0000123456'],
    ['tel. 601 222 333; 2024-03-12 10:00', 'tel. [TELEFON]; 2024-03-12 10:00'],
    ['tel. 512 345 678, 601-234-567 oraz 512.345.678.', 'tel. [TELEFON], [TELEFON] oraz [TELEFON].'],
    ['Kontakt telefoniczny: +48 600 700 800 lub 601-202-303.', 'Kontakt telefoniczny: [TELEFON] lub [TELEFON].'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('K05: człony kropkowych skrótów (P.S., S.A., O.O., Sp. J.) nie są inicjałem imienia', () => {
  keep(['P.S. Mróz ma być w nocy.', 'P.S. Lis znowu był w kurniku.', 'P.S. Kowal przyjdzie w środę', 'Dz.U. Lis', 'P.S. Wilk i Zając poszli.']);
  const cases: [string, string][] = [
    ['P.S. Nowak dzwonił, oddzwoń.', 'P.S. [IMIĘ I NAZWISKO] dzwonił, oddzwoń.'],
    ['P.S. Kasia Nowak też przyjdzie.', 'P.S. [IMIĘ I NAZWISKO] też przyjdzie.'],
    ['PKO B.P. Nowak', 'PKO B.P. [IMIĘ I NAZWISKO]'],
    ['P.P.S. Kowalski', 'P.P.S. [IMIĘ I NAZWISKO]'],
    ['ORLEN S.A. Jan Kowalski\nBUDMAX SP. Z O.O. Jan Kowalski', 'ORLEN S.A. [IMIĘ I NAZWISKO]\nBUDMAX SP. Z O.O. [IMIĘ I NAZWISKO]'],
    ['Budmax Sp. z O.O. Jan Kowalski', 'Budmax Sp. z O.O. [IMIĘ I NAZWISKO]'],
    ['P.P.H.U. Jan Kowalski', 'P.P.H.U. [IMIĘ I NAZWISKO]'],
    ['F.H.U. Anna Nowak', 'F.H.U. [IMIĘ I NAZWISKO]'],
    ['BUDMAX SP.J. Jan Kowalski', 'BUDMAX SP.J. [IMIĘ I NAZWISKO]'],
    ['BUDMAX SP. J. Jan Kowalski', 'BUDMAX SP. J. [IMIĘ I NAZWISKO]'],
    ['Budmax Sp. K. Jan Kowalski', 'Budmax Sp. K. [IMIĘ I NAZWISKO]'],
    ['POLSKA GRUPA ENERGETYCZNA S.A.      PAWEŁ GÓRSKI', 'POLSKA GRUPA ENERGETYCZNA S.A.      [IMIĘ I NAZWISKO]'],
    // dwa inicjały bez spacji to łańcuch inicjałów osoby — w masce w całości (bez sklejonego „J.[…]")
    ['J.K. Kowalski podpisał.', '[IMIĘ I NAZWISKO] podpisał.'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});
test('K05: inicjał z polską literą („Ł.", „Ś.") jest inicjałem — nie wycieka', () => {
  expect(redactPII('Pełnomocnik: mec. Ł. Baran').redacted).toBe('Pełnomocnik: mec. [IMIĘ I NAZWISKO]');
  expect(redactPII('Nadawca: Ł. Mróz').redacted).toBe('Nadawca: [IMIĘ I NAZWISKO]');
  expect(redactPII('Świadek Ł. Kowalski').redacted).toBe('Świadek [IMIĘ I NAZWISKO]');
  expect(redactPII('Wnioskodawca Ś. Wiśniewski').redacted).toBe('Wnioskodawca [IMIĘ I NAZWISKO]');
});
test('K05: „P." w nagłówku listu (Sz. P., Szanowny P., W.P.) to „Pan" — zostaje przed maską', () => {
  const cases: [string, string][] = [
    ['Sz. P. Andrzej Górski', 'Sz. P. [IMIĘ I NAZWISKO]'],
    ['Sz.P. Andrzej Górski', 'Sz.P. [IMIĘ I NAZWISKO]'],
    ['W.P. Jan Kowalski', 'W.P. [IMIĘ I NAZWISKO]'],
    ['Szanowny P. Jan Kowalski', 'Szanowny P. [IMIĘ I NAZWISKO]'],
    ['Szanowna P. Anna Nowak', 'Szanowna P. [IMIĘ I NAZWISKO]'],
    ['Wielmożny P. Jan Kowalski', 'Wielmożny P. [IMIĘ I NAZWISKO]'],
    ['Sz. P. Kowalskiemu', 'Sz. P. [IMIĘ I NAZWISKO]'],
    ['Szanowny P. Mróz', 'Szanowny P. [IMIĘ I NAZWISKO]'],
    ['Do: Sz. P. Andrzej Górski, ul. Lipowa 5', 'Do: Sz. P. [IMIĘ I NAZWISKO], [ADRES]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  expect(redactPII('Sz. P. Andrzej Górski', { pseudonyms: true }).redacted).toBe('Sz. P. [OSOBA-A]');
});
test('K05 pułapki: prawdziwe inicjały nadal w masce; patroni i skróty bez osób bez zmian', () => {
  const cases: [string, string][] = [
    ['mec. J. Kowalski', 'mec. [IMIĘ I NAZWISKO]'],
    ['r.pr. J. Kowalski', 'r.pr. [IMIĘ I NAZWISKO]'],
    ['Sprawę prowadzi st. sierż. J. Kowalski.', 'Sprawę prowadzi st. sierż. [IMIĘ I NAZWISKO].'],
    ['A. Jan Kowalski zeznał', 'A. [IMIĘ I NAZWISKO] zeznał'], // punkt wyliczenia na początku wiersza zostaje
    ['Pan A. Nowak', 'Pan [IMIĘ I NAZWISKO]'],
    ['Zawiadomienie otrzymał P. Kowalski.', 'Zawiadomienie otrzymał [IMIĘ I NAZWISKO].'],
    ['Kierownik działu: A. Wiśniewska, zastępca: P. Zieliński.', 'Kierownik działu: [IMIĘ I NAZWISKO], zastępca: [IMIĘ I NAZWISKO].'],
    ['Opinię wydał biegły dr A. Lis.', 'Opinię wydał biegły dr [IMIĘ I NAZWISKO].'],
    ['Obecni: dr A. Nowak, prof. B. Wiśniewski.', 'Obecni: dr [IMIĘ I NAZWISKO], prof. [IMIĘ I NAZWISKO].'],
    ['Sz. Pan Andrzej Górski', 'Sz. Pan [IMIĘ I NAZWISKO]'],
    ['Sprzedawca: ORLEN S.A. Pan Jan Kowalski', 'Sprzedawca: ORLEN S.A. Pan [IMIĘ I NAZWISKO]'],
    ['Budmax sp. z o.o. Jan Kowalski', 'Budmax sp. z o.o. [IMIĘ I NAZWISKO]'],
    ['Biuro przy Al. W. Andersa 15 czynne.', 'Biuro przy [ADRES] czynne.'],
    // „W. P." ze spacją to dwa inicjały, nie „W.P." — drugi wchodzi do maski jak dotąd
    ['W. P. Kowalski', 'W. [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  keep([
    'Szkoła im. A. Mickiewicza',
    'J.P. Morgan zainwestował w spółkę.',
    'U.S. Steel ogłosił wyniki.',
    'Dz.U. z 2020 r. poz. 1740',
    'Dz. U. Nr 16, poz. 93',
    'św. J. Pawła II',
    'Szkoła im. A. Mickiewicza. A. Wnioski stron. B. Uzasadnienie.',
    'P.S. Pozdrowienia dla Mamy.',
  ]);
});

test('K05: łańcuch inicjałów („J.M.") kotwiczy nazwisko-homograf — skład sądu nie zostaje jawny', () => {
  const t =
    'Przewodniczący: SSO J.M. Wilk\nSędziowie: SO A.K. Sowa, SO T.J. Mazur (spr.)\nr.pr. P.A. Zając\n' +
    'Świadek A.B. Kowal zeznał.\nz powództwa E.M. Baran\nW sprawie z wniosku T.K. Wilka';
  expect(redactPII(t).redacted).toBe(
    'Przewodniczący: SSO [IMIĘ I NAZWISKO]\nSędziowie: SO [IMIĘ I NAZWISKO], SO [IMIĘ I NAZWISKO] (spr.)\nr.pr. [IMIĘ I NAZWISKO]\n' +
      'Świadek [IMIĘ I NAZWISKO] zeznał.\nz powództwa [IMIĘ I NAZWISKO]\nW sprawie z wniosku [IMIĘ I NAZWISKO]',
  );
  const cases: [string, string][] = [
    ['Sędziowie:\nJ.M. Wilk', 'Sędziowie:\n[IMIĘ I NAZWISKO]'],
    ['Zeznał. J.M. Wilk podpisał.', 'Zeznał. [IMIĘ I NAZWISKO] podpisał.'],
    ['prof. A.B. Nowaka', 'prof. [IMIĘ I NAZWISKO]'],
  ];
  for (const [x, want] of cases) expect(redactPII(x).redacted, x).toBe(want);
  expect(redactPII('SSO J.M. Wilk i SSR J.M. Wilk', { pseudonyms: true }).redacted).toBe('SSO [OSOBA-A] i SSR [OSOBA-A]');
});
test('K05: po skrócie formy działalności i „W.P./Ś.P./Sz.P." nazwisko w masce, skrót zostaje', () => {
  const cases: [string, string][] = [
    ['3. P.H.U. Wilk Tomasz Wilk', '3. P.H.U. [IMIĘ I NAZWISKO] [IMIĘ I NAZWISKO]'],
    ['4. F.H. Sowa — Ewa Sowa', '4. F.H. [IMIĘ I NAZWISKO] — [IMIĘ I NAZWISKO]'],
    ['Prokurent: P.P.H.U. Baran — Adam Baran', 'Prokurent: P.P.H.U. [IMIĘ I NAZWISKO] — [IMIĘ I NAZWISKO]'],
    ['Faktura od P.H.U. Wilk', 'Faktura od P.H.U. [IMIĘ I NAZWISKO]'],
    ['Sz.P. Wilk', 'Sz.P. [IMIĘ I NAZWISKO]'],
    ['Sz. P. Wilk', 'Sz. P. [IMIĘ I NAZWISKO]'],
    ['W.P. Wilk', 'W.P. [IMIĘ I NAZWISKO]'],
    ['Ś.P. Wilk', 'Ś.P. [IMIĘ I NAZWISKO]'],
    ['Ś.P. Jan Kowalski', 'Ś.P. [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});
test('firma jednoosobowa z nazwiskiem właściciela wchodzi do maski osoby, spółka i marka zostają', () => {
  const cases: [string, string][] = [
    // przykłady z ewaluacji 50 pism (grupa E): człon z nazwiskiem, także obciętym o końcówkę
    ['Jadwiga Lis\nprowadząca działalność gospodarczą pod firmą\nLIS-BUD Jadwiga Lis\nul. Leśna 118 m. 21', '[IMIĘ I NAZWISKO]\nprowadząca działalność gospodarczą pod firmą\n[IMIĘ I NAZWISKO]\n[ADRES]'],
    ['Jadwiga Wrzosek\nprowadząca działalność gospodarczą pod firmą\nWRZOSEK-BUD Jadwiga Wrzosek', '[IMIĘ I NAZWISKO]\nprowadząca działalność gospodarczą pod firmą\n[IMIĘ I NAZWISKO]'],
    ['Antoni Jabłoński\nprowadzący działalność gospodarczą pod firmą\nJABŁOŃS-TRANS Antoni Jabłoński', '[IMIĘ I NAZWISKO]\nprowadzący działalność gospodarczą pod firmą\n[IMIĘ I NAZWISKO]'],
    ['Monika Zielińska\nprowadząca działalność gospodarczą pod firmą\nZIELIŃS-BUD Monika Zielińska', '[IMIĘ I NAZWISKO]\nprowadząca działalność gospodarczą pod firmą\n[IMIĘ I NAZWISKO]'],
    ['Ewa Polak\nprowadząca działalność gospodarczą pod firmą\nPOLAK-POL Ewa Polak', '[IMIĘ I NAZWISKO]\nprowadząca działalność gospodarczą pod firmą\n[IMIĘ I NAZWISKO]'],
    // nazwisko w pierwszym członie bez kotwicy „pod firmą”
    ['Odbiorca: ZIELIŃS-BUD Monika Zielińska', 'Odbiorca: [IMIĘ I NAZWISKO]'],
    // sama kotwica bez nazwiska w nazwie nie wystarcza: marka bez danej osoby zostaje
    ['prowadzący działalność pod firmą AGD-SERWIS Jan Kowalski', 'prowadzący działalność pod firmą AGD-SERWIS [IMIĘ I NAZWISKO]'],
    // kotwica i nazwisko właściciela bez osoby za nazwą
    ['Jan Nowak prowadzi działalność pod firmą NOWAK-BUD w Radomiu.', '[IMIĘ I NAZWISKO] prowadzi działalność pod firmą [IMIĘ I NAZWISKO] w Radomiu.'],
    // przypadki ujemne: marka bez nazwiska i bez kotwicy, spółka z formą prawną, norma, skrót banku
    ['AGD-SERWIS Jan Kowalski', 'AGD-SERWIS [IMIĘ I NAZWISKO]'],
    ['PKO-BP Jan Kowalski', 'PKO-BP [IMIĘ I NAZWISKO]'],
    ['Jan Nowak jest prezesem. NOWAK-BUD Sp. z o.o. ma siedzibę w Radomiu.', '[IMIĘ I NAZWISKO] jest prezesem. NOWAK-BUD Sp. z o.o. ma siedzibę w Radomiu.'],
    ['Firma: KOWALSKI-TRANS Sp. z o.o.', 'Firma: KOWALSKI-TRANS Sp. z o.o.'],
    ['Jan Nowak działa pod firmą NOWAK-BUD S.A.', '[IMIĘ I NAZWISKO] działa pod firmą NOWAK-BUD S.A.'],
    ['Norma PN-EN 1090 i Jan Kowalski.', 'Norma PN-EN 1090 i [IMIĘ I NAZWISKO].'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  expect(redactPII('Ewa Polak, pod firmą POLAK-POL Ewa Polak', { pseudonyms: true }).redacted).toBe('[OSOBA-A], pod firmą [OSOBA-A]');
  // człon branżowy „-BUD” rozpoznaje firmę także bez kotwicy, każda nazwa dostaje maskę swojej właścicielki
  expect(redactPII('Jan Nowak i Anna Lis, pod firmą NOWAK-BUD, oraz LIS-BUD.', { pseudonyms: true }).redacted).toBe(
    '[OSOBA-A] i [OSOBA-B], pod firmą [OSOBA-A], oraz [OSOBA-B].',
  );
});
test('firma jednoosobowa: kotwica bez nazwiska, tabela, cudzysłów, kolejne wzmianki i spółka', () => {
  const cases: [string, string][] = [
    // kotwica „Firma:”, „pod nazwą”, „pod firmą:” bez nazwiska w nazwie: skrót instytucji i marka zostają
    ['Firma: EKO-TRANS Jan Kowalski (osoba kontaktowa), tel. 600 100 200.', 'Firma: EKO-TRANS [IMIĘ I NAZWISKO] (osoba kontaktowa), tel. [TELEFON].'],
    ['Firma: PKO-BP Jan Kowalski, oddział w Krakowie', 'Firma: PKO-BP [IMIĘ I NAZWISKO], oddział w Krakowie'],
    ['Podwykonawca: firma: DACH-POL Jan Dachowski.', 'Podwykonawca: firma: DACH-POL [IMIĘ I NAZWISKO].'],
    ['pod firmą: BHP-SERWIS Jan Kowalski', 'pod firmą: BHP-SERWIS [IMIĘ I NAZWISKO]'],
    ['Firma:\nPKO-BP Jan Kowalski', 'Firma:\nPKO-BP [IMIĘ I NAZWISKO]'],
    ['Świadczenia udzielane pod nazwą NFZ-POZ Anna Nowak, lekarz rodzinny.', 'Świadczenia udzielane pod nazwą NFZ-POZ [IMIĘ I NAZWISKO], lekarz rodzinny.'],
    ['Lek dostępny pod nazwą ACC-MAX Jan Kowalski przyjmował codziennie.', 'Lek dostępny pod nazwą ACC-MAX [IMIĘ I NAZWISKO] przyjmował codziennie.'],
    ['Pod nazwą: UE-PL Jan Kowalski przekazano środki.', 'Pod nazwą: UE-PL [IMIĘ I NAZWISKO] przekazano środki.'],
    ['Jan Kowalski, firma: PKO-BP Jan Nowak', '[IMIĘ I NAZWISKO], firma: PKO-BP [IMIĘ I NAZWISKO]'],
    ['Spółka występuje pod nazwą ABC-XYZ Jan Kowalski.', 'Spółka występuje pod nazwą ABC-XYZ [IMIĘ I NAZWISKO].'],
    // tabulator to granica kolumn: nazwa z kolumny „Firma” zostaje
    ['Kontrahent\tFirma\tOsoba\n1\tFirma: MEDI-LAB\tJan Kowalski', 'Kontrahent\tFirma\tOsoba\n1\tFirma: MEDI-LAB\t[IMIĘ I NAZWISKO]'],
    // raz rozpoznana nazwa firmy właściciela znika przy każdej wzmiance
    [
      'Umowa z Jadwigą Lis prowadzącą działalność pod firmą LIS-BUD Jadwiga Lis. Firma LIS-BUD zobowiązuje się wykonać prace. Za opóźnienie LIS-BUD zapłaci karę.',
      'Umowa z [IMIĘ I NAZWISKO] prowadzącą działalność pod firmą [IMIĘ I NAZWISKO]. Firma [IMIĘ I NAZWISKO] zobowiązuje się wykonać prace. Za opóźnienie [IMIĘ I NAZWISKO] zapłaci karę.',
    ],
    ['Świadek Marek Polak zeznał, że pracował w firmie POLAK-TRANS.', 'Świadek [IMIĘ I NAZWISKO] zeznał, że pracował w firmie [IMIĘ I NAZWISKO].'],
    // nazwa w cudzysłowie i nazwa po przecinku za osobą
    [
      'Wykonawca: Jan Kowalski prowadzący działalność gospodarczą pod firmą „KOWAL-BUD” Jan Kowalski, NIP 5261040828.',
      'Wykonawca: [IMIĘ I NAZWISKO] prowadzący działalność gospodarczą pod firmą „[IMIĘ I NAZWISKO]” [IMIĘ I NAZWISKO], NIP [NIP].',
    ],
    ['Wykonawca: Jadwiga Lis, LIS-BUD, ul. Polna 3', 'Wykonawca: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO], [ADRES]'],
    // łącznik ze spacjami (OCR)
    [
      'Pozwany: Jan Nowak prowadzący działalność gospodarczą pod firmą NOWAK - POL Jan Nowak.',
      'Pozwany: [IMIĘ I NAZWISKO] prowadzący działalność gospodarczą pod firmą [IMIĘ I NAZWISKO].',
    ],
    // spółka: słowo „spółki” przed nazwą albo forma prawna za nią, obie wzmianki spójnie jawne
    [
      'Prezes zarządu spółki NOWAK-POL Jan Nowak podpisał umowę w imieniu spółki NOWAK-POL Sp. z o.o.',
      'Prezes zarządu spółki NOWAK-POL [IMIĘ I NAZWISKO] podpisał umowę w imieniu spółki NOWAK-POL Sp. z o.o.',
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const ps = (t: string) => redactPII(t, { pseudonyms: true }).redacted;
  expect(ps('Umowa z Jadwigą Lis prowadzącą działalność pod firmą LIS-BUD Jadwiga Lis. Za opóźnienie LIS-BUD zapłaci karę.')).toBe(
    'Umowa z [OSOBA-A] prowadzącą działalność pod firmą [OSOBA-A]. Za opóźnienie [OSOBA-A] zapłaci karę.',
  );
  // obcięty człon pasujący do dwóch nazwisk: firma należy do osoby wspomnianej tuż przed nią
  expect(ps('Jan Wójcik i Ewa Wójcicka. Ewa Wójcicka prowadzi działalność pod firmą WÓJCI-MED.')).toBe(
    '[OSOBA-A] i [OSOBA-B]. [OSOBA-B] prowadzi działalność pod firmą [OSOBA-B].',
  );
  // nazwa wskazuje inną osobę niż maska za nią: osobna maska właściciela, bez fałszywego związku
  expect(ps('Jan Nowak. Umowa z NOWAK-BUD Anna Kowalska.')).toBe('[OSOBA-A]. Umowa z [OSOBA-A] [OSOBA-B].');
});
test('firma jednoosobowa: zapis wersalikami bez kotwicy i bez członu branżowego zostaje, faktura i odmiana', () => {
  const cases: [string, string][] = [
    // pierwszy człon równy nazwisku to za mało: bez kotwicy firmy i bez członu branżowego to nie firma
    ['Pacjent Jan Rak, RAK-JELITA w wywiadzie rodzinnym. Kontrola: RAK-JELITA wykluczony u brata.', 'Pacjent [IMIĘ I NAZWISKO], RAK-JELITA w wywiadzie rodzinnym. Kontrola: RAK-JELITA wykluczony u brata.'],
    ['Anna Maj, MAJ-CZERWIEC: urlop', '[IMIĘ I NAZWISKO], MAJ-CZERWIEC: urlop'],
    ['Jan Mazur, MAZUR-WARMIA region', '[IMIĘ I NAZWISKO], MAZUR-WARMIA region'],
    ['Jan Polak, POLAK-UKRAINA mecz', '[IMIĘ I NAZWISKO], POLAK-UKRAINA mecz'],
    ['Jan Nowak, NOWAK-KIEROWNIK BUDOWY', '[IMIĘ I NAZWISKO], NOWAK-KIEROWNIK BUDOWY'],
    ['Adam Krakowski. Inwestycja KRAKOWSKA-HUTA Jan Nowak.', '[IMIĘ I NAZWISKO]. Inwestycja KRAKOWSKA-HUTA [IMIĘ I NAZWISKO].'],
    ['ul. WILK-ŁĄKA Anna Wilk', 'ul. WILK-ŁĄKA [IMIĘ I NAZWISKO]'],
    // faktura i inne układy: człon branżowy wystarcza, gdy pierwszy człon to nazwisko zakrytej osoby
    [
      'FAKTURA VAT nr 12/11/2026\nSprzedawca:\nLIS-BUD\nJadwiga Lis\nul. Polna 3, 00-001 Warszawa',
      'FAKTURA VAT nr 12/11/2026\nSprzedawca:\n[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]\n[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]',
    ],
    ['Sprzedawca: LIS-BUD; właściciel: Jadwiga Lis', 'Sprzedawca: [IMIĘ I NAZWISKO]; właściciel: [IMIĘ I NAZWISKO]'],
    ['oferta od LIS-BUD. Pozdrawiam, Jadwiga Lis', 'oferta od [IMIĘ I NAZWISKO]. Pozdrawiam, [IMIĘ I NAZWISKO]'],
    ['do J. Lis, właścicielki LIS-BUD.', 'do [IMIĘ I NAZWISKO], właścicielki [IMIĘ I NAZWISKO].'],
    // odmiana rozpoznanej nazwy też znika
    [
      'Wykonawca: Jadwiga Lis prowadząca działalność gospodarczą pod firmą LIS-BUD Jadwiga Lis z siedzibą w Radomiu. Dalej LIS-BUDU nie obciąża się. Z LIS-BUDEM umowa.',
      'Wykonawca: [IMIĘ I NAZWISKO] prowadząca działalność gospodarczą pod firmą [IMIĘ I NAZWISKO] z siedzibą w Radomiu. Dalej [IMIĘ I NAZWISKO] nie obciąża się. Z [IMIĘ I NAZWISKO] umowa.',
    ],
    ['Jan Kowal prowadzi działalność pod firmą KOWAL-ZET. Dalej KOWAL-ZETU nie obciąża się.', '[IMIĘ I NAZWISKO] prowadzi działalność pod firmą [IMIĘ I NAZWISKO]. Dalej [IMIĘ I NAZWISKO] nie obciąża się.'],
    // spółka zostaje przy każdej wzmiance, także odmienionej
    ['Jan Nowak. NOWAK-BUD Sp. z o.o.; potem NOWAK-BUDU nic.', '[IMIĘ I NAZWISKO]. NOWAK-BUD Sp. z o.o.; potem NOWAK-BUDU nic.'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  const ps = (t: string) => redactPII(t, { pseudonyms: true }).redacted;
  expect(
    redactPII('Lekarz prowadzący: dr Tomasz Rak\nRozpoznanie: RAK-JELITA Jan Kowalski, lat 54', { ...BEZ_ZDROWIA, pseudonyms: true }).redacted,
  ).toBe('Lekarz prowadzący: dr [OSOBA-A]\nRozpoznanie: RAK-JELITA [OSOBA-B], lat 54');
  // z danymi o zdrowiu wartość po „Rozpoznanie:” kończy się przed imieniem i nazwiskiem:
  // lekarz i pacjent zostają osobami z własnymi pseudonimami
  expect(ps('Lekarz prowadzący: dr Tomasz Rak\nRozpoznanie: RAK-JELITA Jan Kowalski, lat 54')).toBe(
    'Lekarz prowadzący: dr [OSOBA-A]\nRozpoznanie: [DANE O ZDROWIU] [OSOBA-B], lat 54',
  );
  expect(ps('Anna Maj, MAJ-CZERWIEC: urlop. Jan Kowalski, MAJ-CZERWIEC: delegacja.')).toBe(
    '[OSOBA-A], MAJ-CZERWIEC: urlop. [OSOBA-B], MAJ-CZERWIEC: delegacja.',
  );
});
test('K05: tytuł sklejony z inicjałem („Dr.J.") — inicjał w masce, tytuł zostaje', () => {
  const cases: [string, string][] = [
    ['Dr.J. Kowalski zeznał.', 'Dr.[IMIĘ I NAZWISKO] zeznał.'],
    ['Dr.J. Wilk zeznał.', 'Dr.[IMIĘ I NAZWISKO] zeznał.'],
    ['dr.A. Nowak', 'dr.[IMIĘ I NAZWISKO]'],
    ['mgr.A. Nowak podpisała.', 'mgr.[IMIĘ I NAZWISKO] podpisała.'],
    ['prof.J. Nowak', 'prof.[IMIĘ I NAZWISKO]'],
    ['mec.Ł. Baran', 'mec.[IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});
test('K05 pułapki łańcucha: skróty z kropkami bez osoby zostają bez zmian', () => {
  keep([
    'P.S. Mróz ma być w nocy.',
    'P.P.S. Mróz ma być w nocy.',
    'PKO B.P. Wilk',
    'ORLEN S.A. Wilk',
    'Dz.U. Lis',
    'S.C. Mazur',
    'A.D. Wilk',
    'BUDMAX SP.J. Wilk',
    'J.P. Morgan zainwestował w spółkę.',
    'J.R.R. Tolkien',
    'm.in. Wilk i Lis',
    'O.K. Wilk przyjdzie jutro.',
  ]);
  expect(redactPII('O.K. Nowak przyszedł.').redacted).toBe('O.K. [IMIĘ I NAZWISKO] przyszedł.');
  expect(redactPII('Kowalski i Nowak S.C. Jan Kowalski').redacted).toBe(
    '[IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO] S.C. [IMIĘ I NAZWISKO]',
  );
  expect(redactPII('P.P.S. Kowalski').redacted).toBe('P.P.S. [IMIĘ I NAZWISKO]');
});
test('K04: punkt wyliczenia po dosłownym „\\n" w JSON-ie zostaje jak po prawdziwej nowej linii', () => {
  const t = String.raw`{"t":"Postanawia:\nA. Kowalski Jan — świadek\nB. Nowak Anna — świadek"}`;
  const r = redactPII(t).redacted;
  expect(r).toBe(String.raw`{"t":"Postanawia:\nA. [IMIĘ I NAZWISKO] — świadek\nB. [IMIĘ I NAZWISKO] — świadek"}`);
  expect(() => JSON.parse(r)).not.toThrow();
  // inicjał w środku wiersza (po „\t") nadal wchodzi do maski
  expect(redactPII(String.raw`{"t":"Świadek:\tA. Kowalski Jan"}`).redacted).toBe(String.raw`{"t":"Świadek:\t[IMIĘ I NAZWISKO]"}`);
});
test('K19: człon wyliczenia z prefiksem „48" bez plusa — maskowany cały numer, bez ogona cyfr', () => {
  const cases: [string, string][] = [
    ['tel. 601 222 333 lub 48 602 333 444', 'tel. [TELEFON] lub [TELEFON]'],
    ['tel. 601 222 333 / 48-602-333-444', 'tel. [TELEFON] / [TELEFON]'],
    ['tel. 601 222 333 / 48 602333444', 'tel. [TELEFON] / [TELEFON]'],
    ['tel. 601 222 333; 48 22 123 45 67', 'tel. [TELEFON]; [TELEFON]'],
    ['tel. 512345678, 48 601 234 567', 'tel. [TELEFON], [TELEFON]'],
    ['tel. 512 345 678 i 48-601-234-567', 'tel. [TELEFON] i [TELEFON]'],
    // odstępy wokół separatora zostają takie jak w tekście
    ['tel.  601 222 333  lub   602 333 444', 'tel.  [TELEFON]  lub   [TELEFON]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});
test('K06: imię kończące wpis listy „Nazwisko Imię" nie skleja go z osobą z następnego wiersza', () => {
  // wpis nad maską to osobna osoba — w masce w całości, wiersze się nie sklejają
  expect(redactPII('Sowa Przemysław\nPawlak Wiesław').redacted).toBe('[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]');
  // komórki CSV/TSV: osobne maski tej samej osoby, liczba kolumn bez zmian
  expect(redactPII('Sowa;Przemysław\nPawlak;Wiesław').redacted).toBe('[IMIĘ I NAZWISKO];[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO];Wiesław');
  expect(redactPII('Wróbel\tAnna\nNowak Jan').redacted).toBe('[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]');
  expect(redactPII('Obecni: Lis Marek\nNowak Piotr').redacted).toBe('Obecni: [IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]');
  expect(redactPII('Kowal Jan\nNowak Anna').redacted).toBe('[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]');
  expect(redactPII('Sowa Przemysław\nPawlak Wiesław', { pseudonyms: true }).redacted).toBe('[OSOBA-A]\n[OSOBA-B]');
  expect(redactPII('Sowa;Przemysław\nPawlak;Wiesław', { pseudonyms: true }).redacted).toBe('[OSOBA-A];[OSOBA-A]\n[OSOBA-B];Wiesław');
  // lista 10 osób zostaje listą 10 wierszy; homografy nad potwierdzoną osobą nie zostają jawne
  const lista =
    'Wróbel Katarzyna\nZając Paweł\nSowa Przemysław\nPawlak Wiesław\nKubiak Renata\nMazur Grzegorz\nSikora Anna\nWilk Bartosz\nNowak Barbara\nLis Jakub';
  const r = redactPII(lista).redacted;
  expect(r.split('\n')).toHaveLength(10);
  for (const w of ['Wróbel', 'Katarzyna', 'Zając', 'Sowa', 'Przemysław', 'Wilk', 'Bartosz']) expect(r, w).not.toContain(w);
  expect(redactPII(r).redacted).toBe(r); // idempotencja
});
test('K06: nagłówek wpisu listy musi być nazwiskiem — czasownik, przyimek czy funkcja nie odsłaniają imienia', () => {
  const cases: [string, string][] = [
    ['Sporządził Jan\nKowalski', 'Sporządził [IMIĘ I NAZWISKO]'],
    ['Od Jana\nKowalskiego', 'Od [IMIĘ I NAZWISKO]'],
    ['Dla Anny\nNowak', 'Dla [IMIĘ I NAZWISKO]'],
    ['Przez Jana\nKowalskiego', 'Przez [IMIĘ I NAZWISKO]'],
    ['Lekarz Anna\nNowak', 'Lekarz [IMIĘ I NAZWISKO]'],
    ['Wnioskodawczyni Anna\nNowak', 'Wnioskodawczyni [IMIĘ I NAZWISKO]'],
    ['Pozdrawiam Anna\nKowalska', 'Pozdrawiam [IMIĘ I NAZWISKO]'],
    ['Kontakt, Jan\nKowalski', 'Kontakt, [IMIĘ I NAZWISKO]'],
    ['Faktura\tJan\nKowalski', 'Faktura\t[IMIĘ I NAZWISKO]'],
    ['Odbiorca Anna\nKowalska, ul. Długa 5', 'Odbiorca [IMIĘ I NAZWISKO], [ADRES]'],
    ['Protokolant: Stażysta Paweł\nNowicki', 'Protokolant: Stażysta [IMIĘ I NAZWISKO]'],
    ['Sporządził: Technik Jan\nWiśniewski', 'Sporządził: Technik [IMIĘ I NAZWISKO]'],
    ['Żona Anna\nKowalska, w 1/2 części,', 'Żona [IMIĘ I NAZWISKO], w 1/2 części,'],
    ['5. Zarządca Piotr\nWiśniewski (spoza wspólnoty)', '5. Zarządca [IMIĘ I NAZWISKO] (spoza wspólnoty)'],
    ['Powódka Maria\nKowalska, zam. w Krakowie', 'Powódka [IMIĘ I NAZWISKO], zam. w [MIEJSCOWOŚĆ]'],
    ['Protokolant Anna\nNowak', 'Protokolant [IMIĘ I NAZWISKO]'],
    // dzień tygodnia z listy homografów to grafik, nie nazwisko
    ['Środa Anna\nKowalska', 'Środa [IMIĘ I NAZWISKO]'],
    ['Sołtys Jan\nKowalski', 'Sołtys [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});
test('K06 pułapki: łamanie wiersza w prozie i podpisie nadal domyka osobę', () => {
  const cases: [string, string][] = [
    ['Jan\nWiśniewski złożył wniosek.', '[IMIĘ I NAZWISKO] złożył wniosek.'],
    ['Starosta Jan\nWiśniewski przeprowadził kontrolę.', 'Starosta [IMIĘ I NAZWISKO] przeprowadził kontrolę.'],
    ['protokół\nKowalski podpisał.', 'protokół\n[IMIĘ I NAZWISKO] podpisał.'],
    ['Z poważaniem\nJan\nKowalski', 'Z poważaniem\n[IMIĘ I NAZWISKO]'],
    ['Wnioskodawca Anna\nNowak', 'Wnioskodawca [IMIĘ I NAZWISKO]'],
    ['Anna Maria\nKowalska podpisała.', '[IMIĘ I NAZWISKO] podpisała.'],
    ['Dyrektor Anna Maria\nKowalska podpisała.', 'Dyrektor [IMIĘ I NAZWISKO] podpisała.'],
    ['Wczoraj Jan\nKowalski złożył wniosek.', 'Wczoraj [IMIĘ I NAZWISKO] złożył wniosek.'],
    ['Wczoraj Jan\nKowalski.', 'Wczoraj [IMIĘ I NAZWISKO].'],
    ['Wójt Gminy: Jan\nKowalski\n', 'Wójt Gminy: [IMIĘ I NAZWISKO]\n'],
    ['Świadek, Jan\nKowalski, zeznał.', 'Świadek, [IMIĘ I NAZWISKO], zeznał.'],
    ['Pracownik: Anna\nNowak\n', 'Pracownik: [IMIĘ I NAZWISKO]\n'],
    ['Barbara\nz Nowaków była obecna.', '[IMIĘ I NAZWISKO] była obecna.'],
    ['Przemysław Sowa\nWiesław Pawlak\n', '[IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]\n'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

test('K04: dosłowne ucieczki „\\n"/„\\t" w JSON-ie nie sklejają się z daną; wynik się parsuje', () => {
  const cases: [string, string][] = [
    [String.raw`{"opis": "Dane:\n85031412347"}`, String.raw`{"opis": "Dane:\n[PESEL]"}`],
    [String.raw`{"opis": "PESEL:\n85031412347"}`, String.raw`{"opis": "PESEL:\n[PESEL]"}`],
    [String.raw`{"opis": "\t85031412347"}`, String.raw`{"opis": "\t[PESEL]"}`],
    [String.raw`{"opis": "Zgłosił:\nKowalski Jan"}`, String.raw`{"opis": "Zgłosił:\n[IMIĘ I NAZWISKO]"}`],
    [String.raw`{"opis": "\nAnna Nowak"}`, String.raw`{"opis": "\n[IMIĘ I NAZWISKO]"}`],
    [String.raw`{"opis": "Jan\tKowalski\tWarszawa"}`, String.raw`{"opis": "[IMIĘ I NAZWISKO]\tWarszawa"}`],
    [String.raw`{"opis": "Adres:\nul. Lipowa 4"}`, String.raw`{"opis": "Adres:\n[ADRES]"}`],
    [String.raw`{"opis": "Ulica:\nul. Jana Pawła II 12"}`, String.raw`{"opis": "Ulica:\n[ADRES]"}`],
    [String.raw`{"opis": "Dowód:\nABA300000"}`, String.raw`{"opis": "Dowód:\n[NR-DOWODU]"}`],
    // maska e-maila nie zjada litery ucieczki (dawniej „\[EMAIL]" — JSON.parse: Bad escaped character)
    [String.raw`{"opis": "E-mail:\njan.kowalski@example.com"}`, String.raw`{"opis": "E-mail:\n[EMAIL]"}`],
    // ucieczka kończy adres URL — nazwisko za nią nie chowa się w linku
    [String.raw`{"opis": "Link: https://example.com/x\nKowalski Jan"}`, String.raw`{"opis": "Link: https://example.com/x\n[IMIĘ I NAZWISKO]"}`],
  ];
  for (const [t, want] of cases) {
    const r = redactPII(t).redacted;
    expect(r, t).toBe(want);
    expect(() => JSON.parse(r), t).not.toThrow();
    expect(redactPII(r).redacted, t).toBe(r);
  }
  expect(redactPII(String.raw`log: msg=Zgłosił:\nKowalski Jan`).redacted).toBe(String.raw`log: msg=Zgłosił:\n[IMIĘ I NAZWISKO]`);
});
test('K04 pułapki: ścieżki Windows, kod źródłowy i ucieczki bez danych zostają bez zmian', () => {
  keep([
    String.raw`{"sciezka": "C:\\Users\\Public\\nowe\\raport.docx"}`,
    String.raw`{"sciezka": "C:\\nowy\\Tomasz\\plik.txt"}`,
    String.raw`Ścieżka C:\Users\Public\nowe\raport.docx oraz C:\temp\new\Raport2024.txt`,
    String.raw`console.log("Suma:\n" + total); printf("Wynik:\t%d\n", x);`,
    String.raw`\textbf{Ważne}: \noindent Umowa zawarta w Warszawie.`,
    String.raw`{"wzorzec": "\\u0142"}`,
    String.raw`{"msg": "Uwaga:\nTermin rozprawy 15.03.2024\nSala 12"}`,
    String.raw`{"opis": "Faktura nr 123/2024\nRazem: 1500 zł\tVAT 23%"}`,
    String.raw`{"opis": "Patron szkoły:\nJan Paweł II"}`,
    String.raw`{"opis": "Dziękujemy!\nZespół Parawan"}`,
    String.raw`{"opis": "Lista:\n- Mleko\n- Chleb\n- Masło"}`,
    String.raw`{"opis": "Miesiące:\tStyczeń\tLuty\tMarzec"}`,
    String.raw`{"opis": "Pogoda:\nZima była mroźna\nWiosna przyszła późno"}`,
    String.raw`{"opis": "Wyrok SN z 12.03.2020\nIII CZP 1/20"}`,
    // kontekst złożenia/eponimu i etykieta administracyjna widzą ucieczkę jak nową linię
    String.raw`{"opis": "Uniwersytet Adama\nMickiewicza"}`,
    String.raw`{"opis": "choroba\nLeśniowskiego-Crohna"}`,
    String.raw`{"opis": "Powiat:\nPruszkowski"}`,
    String.raw`regex: /\d{11}/ oraz "\n\n" i '\t' w kodzie`,
  ]);
  // login w ścieżce UNC/Windows to nie ucieczka („\h", „\U" nie są ucieczkami JSON) — nadal maskowany
  expect(redactPII(String.raw`Udział: \\FS01\home$\tkaminski i login: tkaminski`).redacted).toBe(
    String.raw`Udział: \\FS01\home$\[LOGIN] i login: [LOGIN]`,
  );
  expect(redactPII(String.raw`Plik: C:\Users\tkaminski\Desktop, Login: tkaminski`).redacted).toBe(
    String.raw`Plik: C:\Users\[LOGIN]\Desktop, Login: [LOGIN]`,
  );
});
test('K04: JSON zagnieżdżony w łańcuchu („\\"klucz\\"") — klucze osobowe wewnątrz maskowane', () => {
  const t = String.raw`{"payload":"{\"imie\":\"Jadwiga\",\"nazwisko\":\"Gżegżółka\",\"miasto\":\"Słupsk\"}"}`;
  const r = redactPII(t).redacted;
  expect(r).toBe(String.raw`{"payload":"{\"imie\":\"[IMIĘ I NAZWISKO]\",\"nazwisko\":\"[IMIĘ I NAZWISKO]\",\"miasto\":\"[MIEJSCOWOŚĆ]\"}"}`);
  expect(JSON.parse(JSON.parse(r).payload)).toEqual({ imie: '[IMIĘ I NAZWISKO]', nazwisko: '[IMIĘ I NAZWISKO]', miasto: '[MIEJSCOWOŚĆ]' });
  // podwójna ucieczka (JSON w łańcuchu w łańcuchu)
  expect(redactPII(String.raw`{"a":"{\\\"nazwisko\\\":\\\"Kowalski\\\"}"}`).redacted).toBe(
    String.raw`{"a":"{\\\"nazwisko\\\":\\\"[IMIĘ I NAZWISKO]\\\"}"}`,
  );
  expect(redactPII(String.raw`msg="{\"lastName\":\"Kowalski\",\"firstName\":\"Jan\"}"`).redacted).toBe(
    String.raw`msg="{\"lastName\":\"[IMIĘ I NAZWISKO]\",\"firstName\":\"[IMIĘ I NAZWISKO]\"}"`,
  );
});
test('K04 pułapki: zagnieżdżony JSON bez danych osobowych i polecenia z „\\"" bez zmian', () => {
  keep([
    String.raw`{"payload":"{\"name\":\"Parawan Pro\",\"miasto\":\"brak\",\"status\":\"ok\"}"}`,
    String.raw`{"payload":"{\"name\":\"Urząd Skarbowy w Słupsku\",\"opis\":\"Spotkanie w Gdańsku\"}"}`,
    String.raw`{"payload":"{\"imie\":\"\",\"nazwisko\":null,\"miasto\":\"-\"}"}`,
    String.raw`sed 's/\"nazwisko\":\"[^\"]*\"/X/' plik.json`,
    String.raw`{"query":"SELECT * FROM t WHERE \"name\" = 'x'"}`,
    String.raw`{"payload":"{\"name\":\"Ustawa o ochronie danych\",\"opis\":\"Spółka Kowalczyk-Trans Sp. z o.o.\"}"}`,
    '{"name":"Parawan Pro","miasto":"brak","opis":"Spotkanie w Gdańsku"}',
  ]);
});

test('K17: maska w miejscu liczby JSON dostaje cudzysłowy — wynik dalej się parsuje', () => {
  const cases: [string, string][] = [
    ['{"telefon": 512345678}', '{"telefon": "[TELEFON]"}'],
    ['{"pesel": 44051401359}', '{"pesel": "[PESEL]"}'],
    ['{"nip": 5260250274}', '{"nip": "[NIP]"}'],
    ['{"id": 85031412347}', '{"id": "[PESEL]"}'],
    ['{"telefon": [512345678, 601234567]}', '{"telefon": ["[TELEFON]", "[TELEFON]"]}'],
    ['[601234567, 512345678]', '["[TELEFON]", "[TELEFON]"]'],
    ['{"klient_id": 7, "pesel": 85031412347, "telefon": 601234567}', '{"klient_id": 7, "pesel": "[PESEL]", "telefon": "[TELEFON]"}'],
    [
      '{\n  "klient": {\n    "pesel": 85031412347,\n    "telefon": 601234567\n  }\n}',
      '{\n  "klient": {\n    "pesel": "[PESEL]",\n    "telefon": "[TELEFON]"\n  }\n}',
    ],
    ['{\r\n  "telefon": 512345678\r\n}', '{\r\n  "telefon": "[TELEFON]"\r\n}'],
    // NDJSON: każdy wiersz to osobny obiekt
    ['{"telefon": 512345678}\n{"telefon": 601234567}', '{"telefon": "[TELEFON]"}\n{"telefon": "[TELEFON]"}'],
    // maska wewnątrz łańcucha i zwykła wartość tekstowa — bez dodatkowych cudzysłowów
    [
      '{"kwota": 1250.50, "telefon": 601234567, "uwagi": "tel. 601 222 333"}',
      '{"kwota": 1250.50, "telefon": "[TELEFON]", "uwagi": "tel. [TELEFON]"}',
    ],
    ['{"lista": ["Jan Kowalski", 85031412347, "x"]}', '{"lista": ["[IMIĘ I NAZWISKO]", "[PESEL]", "x"]}'],
  ];
  for (const [t, want] of cases) {
    const r = redactPII(t).redacted;
    expect(r, t).toBe(want);
    for (const line of r.trim().split(/\r?\n(?=[[{])/)) expect(() => JSON.parse(line), t).not.toThrow();
    expect(redactPII(r).redacted, t).toBe(r);
  }
  // własna maska z cudzysłowem — poprawnie ucieczona
  expect(redactPII('{"telefon": 512345678}', { masks: { TELEFON: '<"tel">' } }).redacted).toBe('{"telefon": "<\\"tel\\">"}');
});
test('K17 pułapki: proza, nie-JSON i wartości w cudzysłowach bez dokładania cudzysłowów', () => {
  const cases: [string, string][] = [
    ['{"pesel": "85031412347"}', '{"pesel": "[PESEL]"}'],
    ["{'telefon': 512345678}", "{'telefon': [TELEFON]}"], // to nie JSON
    ['Pole "Telefon": 512 345 678', 'Pole "Telefon": [TELEFON]'],
    ['Lista: [601234567]', 'Lista: [[TELEFON]]'],
    ['Kontakt: {"telefon": 512345678}', 'Kontakt: {"telefon": [TELEFON]}'], // JSON osadzony w prozie — poza zakresem
    ['{"opis": "tel. 512345678, dzwonić rano"}', '{"opis": "tel. [TELEFON], dzwonić rano"}'],
    [String.raw`{"opis": "tel. \"601234567\" w notatce", "id": 7}`, String.raw`{"opis": "tel. \"[TELEFON]\" w notatce", "id": 7}`],
    ['<Phone>512345678</Phone>', '<Phone>[TELEFON]</Phone>'],
    ['telefon: 512345678', 'telefon: [TELEFON]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  keep(['{"telefon": "[TELEFON]"}', '[1, 2, 3]', '{"klient_id": 7, "kwota": 1250.50, "rok": 2024, "aktywny": true, "uwagi": null}']);
});

// ── Audyt, partia b2: nadmaskowanie numerów (telefon, tablica, IBAN, login, IP, MAC, e-mail, znak) ──
const masked = (cases: [string, string][], opts?: Parameters<typeof redactPII>[1]): void => {
  for (const [t, want] of cases) expect(redactPII(t, opts).redacted, t).toBe(want);
};
test('K01: kolumna liczb, komórki TSV i wnętrze identyfikatora nie są telefonem', () => {
  keep([
    'Ilość\n120\n340\n560\nRazem 1020',
    '120\t340\t560',
    'Sale:\n101\n102\n103',
    'Numer przesyłki: RR123456789PL',
    'Faktura FV/2026/123456789',
    'SKU 123456789A',
    'EE123456789PL',
    'ZAM-123456789',
    'ZAM_123456789',
    'LOT123456789',
    'sklep/order/123456789/item',
    'VAT-UE nabywcy: DE811569869',
    'NL812345678B01',
    'Kwota 120 340 560 zł',
  ]);
});
test('K01 pułapki: lista numerów, numer po małej literze i kotwica dalej dają [TELEFON]', () => {
  masked([
    ['Numery 500600700/501601701', 'Numery [TELEFON]/[TELEFON]'],
    ['Telefony:\n-500600700\n-501601701', 'Telefony:\n-[TELEFON]\n-[TELEFON]'],
    ['tel./fax 500600700/501601701', 'tel./fax [TELEFON]/[TELEFON]'],
    ['dzwoń512345678', 'dzwoń[TELEFON]'],
    ['Tel500600700', 'Tel[TELEFON]'],
    ['Proszę dzwonić 512 345 678 po 16.', 'Proszę dzwonić [TELEFON] po 16.'],
    ['Biuro (22) 123 45 67 czynne.', 'Biuro [TELEFON] czynne.'],
    ['Kontakt:\n512 345 678\n601 234 567', 'Kontakt:\n[TELEFON]\n[TELEFON]'],
  ]);
});
test('K08: data z godziną po kotwicy telefonu nie jest numerem', () => {
  keep([
    'Kontakt telefoniczny 03.10.2026 9:45 – brak odpowiedzi.',
    'Data i godzina kontaktu: 3.10.2026 10:15',
    'Ostatni kontakt: 2026-10-14 9:05',
    'Telefon 3.10.2026 10:15',
    'Tel. 2026.10.14 9:05',
    'tel. 12.10.2026 9',
  ]);
  masked([
    ['tel. 512.345.678', 'tel. [TELEFON]'],
    ['tel. 12.345.67.89', 'tel. [TELEFON]'],
    ['kom. 512-345-678 oraz 601.234.567', 'kom. [TELEFON] oraz [TELEFON]'],
    ['Telefon: +48 512 345 678', 'Telefon: [TELEFON]'],
    ['Kontakt telefoniczny 12.10.2026 9:45 pod numerem 512 345 678', 'Kontakt telefoniczny 12.10.2026 9:45 pod numerem [TELEFON]'],
  ]);
});
test('K26: kwota bez kotwicy — waluta (też twarda spacja), grosze, mnożnik, ogon miliarda', () => {
  keep([
    'Kwota: 150\u00A0000\u00A0000\u00A0zł',
    'Kwota: 150\u00A0000\u00A0000,00\u00A0zł',
    'Kwota: 150\u202F000\u202F000\u202FPLN',
    'Dochody bieżące: 534 210 987,55',
    'Wartość: 1 234 567 890',
    'Opłata: 123 456 789 pln',
    'liczba transakcji: 300 000 000 rocznie',
    'Wartość: 125 450 300 CHF',
    'Wartość: 125 450 300 euro',
    'Wartość: 125 450 300 €',
    'PLN 125 450 300',
    '€125 450 300',
    '125 450 300 tys. zł',
    '125 450 300 mln',
    'Kwota 125 450 300,5',
    'Wartość 125 450 300 Kč',
    '| 600 Transport | 412 345 678,00 | 398 765 432,10 | 96,7 |',
  ]);
  // granica waluty: „EUROPA" to nie „EUR" — numer dawniej wyciekał
  masked([['601 234 567 EUROPA', '[TELEFON] EUROPA']]);
});
test('K26 pułapki: CSV, lista po przecinku, godzina, „Złotów" i numer po innej kwocie dalej maskowane', () => {
  masked([
    ['Numery 512 345 678,601 234 567', 'Numery [TELEFON],[TELEFON]'],
    ['Kowalski,Jan,512345678,34', '[IMIĘ I NAZWISKO],Jan,[TELEFON],34'],
    ['Jan,Kowalski,512 345 678,25,Warszawa', 'Jan,[IMIĘ I NAZWISKO],[TELEFON],25,Warszawa'],
    ['Numer 512 345 678, 12 osób czeka.', 'Numer [TELEFON], 12 osób czeka.'],
    ['2024-03-12 14:22 512 345 678', '2024-03-12 14:22 [TELEFON]'],
    // zero międzymiastowe po kotwicy należy do numeru (K13), dawniej zostawało jawne przed maską
    ['tel. 0 512 345 678', 'tel. [TELEFON]'],
    ['Zadzwoń 600 700 800, zła wiadomość', 'Zadzwoń [TELEFON], zła wiadomość'],
    ['Kwota 512 345 678\nzł', 'Kwota [TELEFON]\nzł'],
    ['tel. 500 000 000', 'tel. [TELEFON]'],
    ['Abonament 49 zł 600 100 200', 'Abonament 49 zł [TELEFON]'],
    ['601 234 567 Złotów', '[TELEFON] Złotów'],
    ['Numer: 48 512 345 678', 'Numer: 48 [TELEFON]'],
    // etykieta identyfikatora przed grupami cyfr: to nie ogon kwoty; PESEL rozbity spacjami bierze
    // w całości przebieg PESEL-u (K30)
    ['Numer PESEL: 85 110 314 283', 'Numer PESEL: [PESEL]'],
  ]);
});
test('K27: etykieta numeru seryjnego, zamówienia, zlecenia, faktury i infolinia 800/801 — bez [TELEFON]', () => {
  keep([
    'Nr seryjny urządzenia: 512345678\nNumer zamówienia: 302114587',
    'Numer seryjny urządzenia 512345678',
    'Zamówienie #302114587',
    'Nr ogłoszenia 512 778 330.',
    'S/N: 601 222 333',
    '(build 512345678)',
    'Nr zlecenia: 240611123\nKod próbki: 512345678',
    'Nr faktury: 123456789',
    'Kod kreskowy: 512345678',
    'Nr zlecenia 240-611-123',
    'Numer referencyjny: 512345678',
    'Infolinia sklepu: 801 300 400',
    'infolinia 801 234 567, bezpłatna 800 100 200',
    'Infolinia 801300400 czynna 8-16.',
  ]);
});
test('K27 pułapki: telefon przy słowach „zamówień", „klienta", „pacjenta" i po kotwicy zostaje maską', () => {
  masked([
    ['Telefon do działu zamówień: 512 345 678', 'Telefon do działu zamówień: [TELEFON]'],
    ['Numer: 512345678', 'Numer: [TELEFON]'],
    ['Nr kontaktowy: 512345678', 'Nr kontaktowy: [TELEFON]'],
    ['Nr telefonu zleceniodawcy: 512345678', 'Nr telefonu zleceniodawcy: [TELEFON]'],
    ['ID pacjenta: 512345678', 'ID pacjenta: [TELEFON]'],
    ['Nr klienta: 512345678', 'Nr klienta: [TELEFON]'],
    ['Kod próbki: ABC, kontakt 512345678', 'Kod próbki: ABC, kontakt [TELEFON]'],
    ['Wyrok SN 512 345 678', 'Wyrok SN [TELEFON]'],
    ['Numer zamówienia: 302114587, tel. 512 345 678', 'Numer zamówienia: 302114587, tel. [TELEFON]'],
    ['Mój numer: 501 300 400', 'Mój numer: [TELEFON]'],
    ['REGON: 801300400', 'REGON: [REGON]'],
    ['Dzwoń 508 001 234.', 'Dzwoń [TELEFON].'],
    ['Nr zamówień telefonicznych: 512 345 678', 'Nr zamówień telefonicznych: [TELEFON]'],
  ]);
});
test('K12: tablica — doklejone „Auto", skróty techniczne, jednostki, normy i słowa prozy po „rejestracyjny"', () => {
  keep([
    'Rysunki wykonano w programie AutoCAD 2024.',
    'Autodesk AutoCAD LT 2024 – licencja roczna.',
    'Samochód ciężarowy o DMC 3500 kg.',
    'Pojazd o DMC3500 kg',
    'Na tablicy UN 1203 widniał numer materiału.',
    'Pojazd przewożący materiały UN 1203 musi być oznakowany.',
    'Samochód w kolorze białym RAL 9003.',
    'Samochód o mocy wg DIN 70020 wynosi 160 KM.',
    'Opony samochodu: DOT 3719.',
    'Pojazd zgodny z normą EN 12195-1 w zakresie mocowania ładunku.',
    'Pojazd podlega rozporządzeniu WE 1071/2009.',
    'Przyczepa homologowana wg dyrektywy WE 2007/46.',
    'Motocykl KTM 1290 Super Duke R.',
    'Samochód marki Dodge RAM 1500, rok 2020.',
    'Samochód FSO 1500 sprzedano.',
    'Opłata za tablice rejestracyjne od 2025 r. wynosi 135,50 zł.',
    'Wymiana tablic rejestracyjnych do 2027 roku jest bezpłatna.',
    'Opłata rejestracyjna to 1500 zł.',
    'Tablice rejestracyjne dla 2000 pojazdów.',
    'Formularz rejestracyjny NR 2024 dla uczestnika.',
    'Tablica nr 12345 wisi przy wejściu.',
  ]);
  masked([
    ['Ciągnik: nr rej. WGM 12345, DMC 18000 kg, ładowność 24 t.', 'Ciągnik: nr rej. [NR-REJESTRACYJNY], DMC 18000 kg, ładowność 24 t.'],
    ['Cysterna nr rej. KR 12345 oraz UN 1203 na tablicy ostrzegawczej.', 'Cysterna nr rej. [NR-REJESTRACYJNY] oraz UN 1203 na tablicy ostrzegawczej.'],
  ]);
});
test('K12 pułapki: prawdziwe tablice po kotwicach i w wyliczeniach maskowane jak dotąd', () => {
  const R = '[NR-REJESTRACYJNY]';
  masked([
    ['Pojazd o nr rej. DMC 3500 zatrzymano.', `Pojazd o nr rej. ${R} zatrzymano.`],
    ['Zabezpieczono pojazdy: WW 1234A, ZS 4567, WE 123AB, PO 5AB67, KR 8XY90, DW 12345, WGM 1234.', `Zabezpieczono pojazdy: ${R}, ${R}, ${R}, ${R}, ${R}, ${R}, ${R}.`],
    ['Motocykl ZS 4567 skradziono.', `Motocykl ${R} skradziono.`],
    ['Samochód marki Toyota WE 12345', `Samochód marki Toyota ${R}`],
    ['Na parkingu stały też GD 707GG oraz PZE 5U678.', `Na parkingu stały też ${R} oraz ${R}.`],
    // K43: ukośnik to separator wyliczenia — druga tablica zestawu nie zostaje jawna
    ['Zestaw: ciągnik WGM1234A/WGM5678B wjechał na plac.', `Zestaw: ciągnik ${R}/${R} wjechał na plac.`],
    ['Samochód: WX 1234A-ZŁY', `Samochód: ${R}-ZŁY`],
    ['Auto WE 12345 stało przed domem.', `Auto ${R} stało przed domem.`],
    ['Auto-WE12345 odholowano.', `Auto-${R} odholowano.`],
    ['Samochód o nr rej. WA 12345 o DMC 3500 kg.', `Samochód o nr rej. ${R} o DMC 3500 kg.`],
    ['Samochód nr rej. WA 12345, WGM 1234 i ZS 4567.', `Samochód nr rej. ${R}, ${R} i ${R}.`],
    ['Nr rejestracyjny:\nWI1234K', `Nr rejestracyjny:\n${R}`],
    ['NR REJ. WA12345', `NR REJ. ${R}`],
    ['NUMER REJESTRACYJNY: KRA 1234', `NUMER REJESTRACYJNY: ${R}`],
    ['nr rej. wa12345', `nr rej. ${R}`],
    ['Pojazd UB 12345 jednostki wojskowej.', `Pojazd ${R} jednostki wojskowej.`],
    ['Samochód ER 12345 i EL 1234A.', `Samochód ${R} i ${R}.`],
    ['Pojazd DW 12345, DMC 3500 kg.', `Pojazd ${R}, DMC 3500 kg.`],
  ]);
});
test('K14: IBAN nie połyka wyrazów WERSALIKAMI po numerze; „PL" ze spacją pod maską', () => {
  const K = '[NR-KONTA]';
  masked([
    ['Przelew na DE89 3704 0044 0532 0130 00 Z OPCJĄ SHA', `Przelew na ${K} Z OPCJĄ SHA`],
    ['PRZELEW NA GB29NWBK60161331926819 Z TYTUŁEM', `PRZELEW NA ${K} Z TYTUŁEM`],
    ['Przelew na DE89 3704 0044 0532 0130 00 W EUR', `Przelew na ${K} W EUR`],
    ['PRZELEW NA FR14 2004 1010 0505 0001 3M02 606 Z TYTUŁEM', `PRZELEW NA ${K} Z TYTUŁEM`],
    ['Przelew na PL61 1090 1014 0000 0712 1981 2874 Z OPCJĄ SHA', `Przelew na ${K} Z OPCJĄ SHA`],
    ['IBAN: DE89 3704 0044 0532 0130 00 Z OPCJĄ SHA', `IBAN: ${K} Z OPCJĄ SHA`],
    ['Konto odbiorcy: DE89 3704 0044 0532 0130 00 Z TYTUŁEM ZWROTU', `Konto odbiorcy: ${K} Z TYTUŁEM ZWROTU`],
    ['Na rachunek GB29 NWBK 6016 1331 9268 19 W GBP.', `Na rachunek ${K} W GBP.`],
    ['IBAN: PL57 1140 2004 0000 3002 0123 4567 PKO BP', `IBAN: ${K} PKO BP`],
    ['RACHUNEK PL57 1140 2004 0000 3002 0123 4567 A KWOTA 100 EUR', `RACHUNEK ${K} A KWOTA 100 EUR`],
    ['IBAN PL57 1140 2004 0000 3002 0123 4567 SWIFT BPKOPLPW', `IBAN ${K} SWIFT BPKOPLPW`],
    ['IBAN: GB29 NWBK 6016 1331 9268 19 BIC NWBKGB2L', `IBAN: ${K} BIC NWBKGB2L`],
    ['Konto: PL57 1140 2004 0000 3002 0123 4567 PLN', `Konto: ${K} PLN`],
    ['Przelew na PL57 1140 2004 0000 3002 0123 4567 PKO BP', `Przelew na ${K} PKO BP`],
    ['na rachunek nr PL 92 1050 0099 0000 1234 5678 9012', `na rachunek nr ${K}`],
    ['na rachunek nr PL 92105000990000123456789012', `na rachunek nr ${K}`],
    // zła suma przy silnej etykiecie: dawniej wyciek całości
    ['IBAN: PL 92 1050 0099 0000 1234 5678 9013', `IBAN: ${K}`],
    ['Nr konta: PL 92 1050 0099 0000 1234 5678 9013', `Nr konta: ${K}`],
    ['Wpłata PL92105000990000123456789012 PLN', `Wpłata ${K} PLN`],
    ['Konto: PL 92 1050 0099 0000 1234 5678 9012, BIC: INGBPLPW', `Konto: ${K}, BIC: INGBPLPW`],
    ['{"iban": "PL 92 1050 0099 0000 1234 5678 9012"}', `{"iban": "${K}"}`],
    // IBAN Seszeli kończy się kodem waluty — to część numeru
    ['SC18 SSCB 1101 0000 0000 0000 1497 USD', K],
  ]);
});
test('K14 pułapki: nazwa banku, NIP UE, kody i normy WERSALIKAMI bez zmian', () => {
  masked([
    ['Rachunek bankowy PKO BP 92 1050 0099 0000 1234 5678 9012', 'Rachunek bankowy PKO BP [NR-KONTA]'],
    ['Konto w banku Pekao SA 92 1050 0099 0000 1234 5678 9012', 'Konto w banku Pekao SA [NR-KONTA]'],
    ['NIP UE: PL 5260250274, VAT-UE PL5260250274', 'NIP UE: [NIP], VAT-UE [NIP]'],
  ]);
  keep([
    'Model AB12 CDEF GHIJ KLMN XYZ',
    'SWIFT BREXPLPWXXX, przelew SEPA W EUR',
    'Norma PN EN ISO 9001 2015 Z ZAKRESU JAKOŚCI',
    'PL 2024 roku nie było zmian',
    'Numer AB12 3456 7890 1234 5 X do zamówienia',
    'Kod produktu XY12 ABCD EFGH IJKL MNOP Z OKŁADKĄ',
    'Faktura FV12 3456 7890 1234 W PLN do zapłaty',
    'Zamówienie ZA20 2400 1234 5678 9 A B C',
  ]);
});
test('K15: login „DOMENA\\użytkownik" maskowany w całości; domena w prozie zostaje', () => {
  masked([
    ['Nazwa użytkownika: POLMEX\\mlewandowska\nKonto założono w domenie POLMEX dla działu kadr.', 'Nazwa użytkownika: [LOGIN]\nKonto założono w domenie POLMEX dla działu kadr.'],
    ['Login: FIRMA\\jkowalski', 'Login: [LOGIN]'],
    ['Login: CORP\\jkowalski\nFirma CORP zatrudnia 50 osób.', 'Login: [LOGIN]\nFirma CORP zatrudnia 50 osób.'],
    ['Login: ad.firma.local\\jnowak', 'Login: [LOGIN]'],
    ['Username: firma\\pwisniewski', 'Username: [LOGIN]'],
    ['Użytkownik "CORP\\jkowalski" zgłosił problem.', 'Użytkownik "[LOGIN]" zgłosił problem.'],
    ['{"userName": "FIRMA\\\\akowalski"}', '{"userName": "[LOGIN]"}'],
    ['<UserName>FIRMA\\mlewandowska</UserName>', '<UserName>[LOGIN]</UserName>'],
    // propagacja: pełny token i sama nazwa użytkownika — nigdy sama domena
    ['Login: FIRMA\\jkowalski\nZdarzenie 4624: konto FIRMA\\jkowalski, profil C:\\Users\\jkowalski\\Desktop', 'Login: [LOGIN]\nZdarzenie 4624: konto [LOGIN], profil C:\\Users\\[LOGIN]\\Desktop'],
  ]);
  expect(() => JSON.parse(redactPII('{"userName": "FIRMA\\\\akowalski"}').redacted)).not.toThrow();
});
test('K15 pułapki: ścieżki, udziały, konta wbudowane Windows i etykiety bez wartości bez zmian', () => {
  keep([
    'Na serwerze POLMEX\\SQL01 działa baza kadrowa.',
    'Ścieżka: C:\\Users\\Public\\Documents',
    'Udział sieciowy: \\\\POLMEX\\kadry\\raporty',
    'Domena: POLMEX\nKonto założono w domenie POLMEX dla działu kadr.',
    'Login: brak',
    'Login:\nHasło:',
    'Użytkownik loguje się w formacie DOMENA\\login.',
    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    'User: NT AUTHORITY\\SYSTEM',
    '<UserName>NT AUTHORITY\\SYSTEM</UserName>',
    'User: BUILTIN\\Administrators',
    '<UserName>BUILTIN\\Administrators</UserName>',
    'Wzorzec kodu: \\d{2}-\\d{3}',
  ]);
});
test('K24: konta generyczne nie rozlewają się na prozę; login przed kropką końca zdania maskowany', () => {
  masked([
    ['Login: admin\nPo zalogowaniu do panelu admin zmień domyślne hasło.', 'Login: [LOGIN]\nPo zalogowaniu do panelu admin zmień domyślne hasło.'],
    ['user=root\ncmd=/root/backup.sh', 'user=[LOGIN]\ncmd=/root/backup.sh'],
    ['Login: test\nŚrodowisko test zostało wyłączone.', 'Login: [LOGIN]\nŚrodowisko test zostało wyłączone.'],
    ['User: system\nZaktualizuj system przed instalacją.', 'User: [LOGIN]\nZaktualizuj system przed instalacją.'],
    ['Obraz Dockera: postgres:16-alpine\nuser: postgres', 'Obraz Dockera: postgres:16-alpine\nuser: [LOGIN]'],
    ['Użytkownik "admin" ma dostęp. Panel admin jest w sieci.', 'Użytkownik "[LOGIN]" ma dostęp. Panel admin jest w sieci.'],
    ['Login: Admin\nPanel Admin oraz panel admin.', 'Login: [LOGIN]\nPanel Admin oraz panel admin.'],
    ['Login: tkaminski\nZablokowano konto tkaminski.', 'Login: [LOGIN]\nZablokowano konto [LOGIN].'],
    ['Login: tkaminski\nProszę poinformować tkaminski. Konto tkaminski odblokowano.', 'Login: [LOGIN]\nProszę poinformować [LOGIN]. Konto [LOGIN] odblokowano.'],
    [String.raw`Login: tkaminski` + '\n' + String.raw`Zmapowano H: na \\FS01\home$\tkaminski.`, String.raw`Login: [LOGIN]` + '\n' + String.raw`Zmapowano H: na \\FS01\home$\[LOGIN].`],
    ['Użytkownik "tkaminski" zgłosił problem. Odblokowano tkaminski.', 'Użytkownik "[LOGIN]" zgłosił problem. Odblokowano [LOGIN].'],
  ]);
});
test('K24 pułapki: propagacja osobowych loginów działa; kropka z ciągiem dalej i odmiana blokują', () => {
  masked([
    ['Login: jkowalski\nuser=jkowalski\ncmd=/home/jkowalski/backup.sh', 'Login: [LOGIN]\nuser=[LOGIN]\ncmd=/home/[LOGIN]/backup.sh'],
    ['Login: anna.nowak\nHasło dla anna.nowak wygasło.', 'Login: [LOGIN]\nHasło dla [LOGIN] wygasło.'],
    ['Login: Jan.Kowalski\nJan.Kowalski zgłosił błąd.', 'Login: [LOGIN]\n[LOGIN] zgłosił błąd.'],
    ['Login: jkowalski\nNa serwerze jkowalski:x:1000:1000 w /etc/passwd.', 'Login: [LOGIN]\nNa serwerze [LOGIN]:x:1000:1000 w /etc/passwd.'],
    ['Login: jan.nowak\nKonto jan.nowak.adm też zablokowano.', 'Login: [LOGIN]\nKonto jan.nowak.adm też zablokowano.'],
    ['Login: tkaminski\nSerwer tkaminski.example.com i plik tkaminski.cfg.', 'Login: [LOGIN]\nSerwer tkaminski.example.com i plik tkaminski.cfg.'],
    ['Login: test1\nWersja test1.5 gotowa.', 'Login: [LOGIN]\nWersja test1.5 gotowa.'],
    ['Login: tkaminski\nKontakt z tkaminskim.', 'Login: [LOGIN]\nKontakt z tkaminskim.'],
    ['Login serwisowy: srv_backup\nZadanie srv_backup uruchomione.', 'Login serwisowy: [LOGIN]\nZadanie [LOGIN] uruchomione.'],
  ]);
  keep(['Login:\nSystem operacyjny: Windows 11 Pro\nUwagi: System uruchamia się poprawnie.', 'Zaktualizuj system przed instalacją. Panel admin, tryb demo, użytkownik root.']);
});
test('K16: IPv4 przed kropką końca zdania maskowany przy kontekście sieciowym', () => {
  masked([
    ['Adres IP klienta: 83.24.115.6.\nLogowanie z adresu 185.23.44.10. Konto zablokowano.', 'Adres IP klienta: [IP].\nLogowanie z adresu [IP]. Konto zablokowano.'],
    ['Logowanie nastąpiło z adresu IP 83.12.45.67.', 'Logowanie nastąpiło z adresu IP [IP].'],
    ['Brama domyślna to 10.0.0.1.', 'Brama domyślna to [IP].'],
    ['Adres serwera: 192.168.1.10.', 'Adres serwera: [IP].'],
    ['Połączenie z 83.12.45.67.', 'Połączenie z [IP].'],
    ['Adres IP 83.12.45.67; drugi 83.12.45.68.', 'Adres IP [IP]; drugi [IP].'],
    ['(źródłowy IP 10.0.0.1.)', '(źródłowy IP [IP].)'],
    ['Adres IP: 10.0.0.1...', 'Adres IP: [IP]...'],
    ['IP: 192.168.1.20', 'IP: [IP]'],
    ['Interfejs 192.168.1.20/24 skonfigurowany.', 'Interfejs [IP]/24 skonfigurowany.'],
    ['Bramka 10.0.0.1 i host 10.0.0.15', 'Bramka [IP] i host [IP]'],
    // 9 cyfr z kropkami przy kotwicy telefonu to telefon, nie adres
    ['Kontakt tel. 22.123.45.67.', 'Kontakt tel. [TELEFON].'],
  ]);
});
test('K16: adresy specjalne (0.0.0.0, pętla, maska, adres sieci, publiczny DNS) i numery wersji bez maski', () => {
  keep([
    'Serwer nasłuchuje na 0.0.0.0.',
    'Maska podsieci: 255.255.255.0, adres nasłuchu 0.0.0.0, localhost 127.0.0.1 (port 3000)',
    'Zakres 10.0.0.0/24, DNS 8.8.8.8 i 1.1.1.1',
    '{"host": "0.0.0.0"}',
    'Nasłuch na 0.0.0.0:8080, maska 255.255.0.0',
    'Rozgłoszenie 255.255.255.255',
    'Zainstalowano wersję 2.4.1.0 na serwerze.',
    'Wdrożono wersję systemu 2.0.1.3.',
    'Wersja oprogramowania 1.2.3.4 została wdrożona',
  ]);
});
test('K16 pułapki: numeracja konspektu, odwołania, OID, kwoty i daty przed kropką bez zmian', () => {
  keep([
    '1.2.3.4. Zakres prac',
    '  2.1.1.1.\tOpis przedmiotu zamówienia',
    'Wymagania opisano w rozdziale 2.1.1.1.',
    'Szczegóły w punkcie 5.3.2.1. Dalsze wymagania poniżej.',
    'Adres dostawy opisano w punkcie 2.1.1.1.',
    'Zgodnie z pkt 3.1.2.4. specyfikacji.',
    'Zob. § 1.2.3.4. regulaminu.',
    'Załącznik nr 1.2.3.4.',
    'Aktualizacja do v10.2.0.15.',
    'Firmware 10.2.0.15.',
    'Kwota wyniosła 1.100.200.100.',
    'Identyfikator OID 1.3.6.1.4.1.',
    'Host: 10.0.0.1.nip.io',
    'PKD 62.01.Z.',
    'Data 12.03.2020. była ważna.',
    'Kod CPV 72.21.10.00. jest wymagany.',
    'Plik archiwum.1.2.3.4.tar zapisano.',
  ]);
});
test('K25: łańcuch par hex inny niż 6 par (numer seryjny, odcisk klucza, WWN) nie jest MAC ani IP', () => {
  keep([
    'Serial Number: 4a:3f:22:91:0c:7e:1d:55',
    'Odcisk klucza hosta: MD5:16:27:ac:a5:76:28:2d:36:63:1b:56:4d:eb:df:a6:48',
    'SHA1 Fingerprint=AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01',
    'Numer seryjny 4a-3f-22-91-0c-7e-1d-55 w rejestrze.',
    'HMAC: ab:cd:ef:01:23:45:67:89',
    'hostname=mac-01 serial 11:22:33:44:55:66:77:88',
  ]);
  masked([
    // pole „MAC=" z logu iptables: dwa adresy i typ ramki — cały łańcuch pod jedną maską
    ['IN=eth0 OUT= MAC=00:1a:2b:3c:4d:5e:00:11:22:33:44:55:08:00 SRC=83.12.45.67', 'IN=eth0 OUT= MAC=[MAC] SRC=[IP]'],
    ['MAC: 00:11:22:33:44:55:66', 'MAC: [MAC]'],
    // identyfikator klienta DHCP: typ sprzętu 01 + MAC; EUI-64 to adres sprzętowy jak MAC
    ['client-id 01:00:11:22:33:44:55', 'client-id [MAC]'],
    ['EUI-64: 00:12:4b:00:1c:a1:b2:c3', 'EUI-64: [MAC]'],
  ]);
});
test('K25 pułapki: zwykły MAC, zakres, mieszane separatory, Cisco i IPv6 jak dotąd', () => {
  masked([
    ['MAC: 00:1A:2B:3C:4D:5E', 'MAC: [MAC]'],
    ['Adres MAC 00-1A-2B-3C-4D-5E karty sieciowej.', 'Adres MAC [MAC] karty sieciowej.'],
    ['host-00-11-22-33-44-55.lan', 'host-[MAC].lan'],
    ['Zakres 00:11:22:33:44:55-00:11:22:33:44:66', 'Zakres [MAC]-[MAC]'],
    ['mieszane 00:11-22:33-44:55', 'mieszane [MAC]'],
    ['Router aabb.ccdd.eeff oraz MAC 0011.2233.4455', 'Router [MAC] oraz MAC [MAC]'],
    ['IPv6 2001:db8::1 oraz 2001:0db8:85a3:0000:0000:8a2e:0370:7334', 'IPv6 [IP] oraz [IP]'],
  ]);
});
test('K28: adres zdalnego repozytorium „git@host:ścieżka" nie jest e-mailem; „%40" maskowane też poza URL-em', () => {
  keep([
    'git remote add origin git@gitlab.firma.pl:zespol-erp/modul-kadry.git',
    'git clone git@github.com:jkowalski/portal.git',
    'git clone ssh://git@gitlab.firma.pl/zespol-erp/modul-kadry.git',
  ]);
  masked([
    ['GET /api/v1/clients?email=jan.kowalski%40example.pl&status=1 200', 'GET /api/v1/clients?email=[EMAIL]&status=1 200'],
    [String.raw`{"callback":"https:\/\/crm.example.pl\/klient?email=jan.kowalski%40example.pl"}`, String.raw`{"callback":"https:\/\/crm.example.pl\/klient?email=[EMAIL]"}`],
    ['Email: jan.kowalski%40example.pl', 'Email: [EMAIL]'],
  ]);
});
test('K28 pułapki: loginy osób w formie scp, skrzynki funkcyjne i „%" w prozie jak dotąd', () => {
  masked([
    ['scp plik.txt jan.kowalski@serwer.firma.pl:/home/jan/', 'scp plik.txt [EMAIL]:/home/[LOGIN]/'],
    ['jkowalski@github.com:jkowalski/portal.git', '[EMAIL]:jkowalski/portal.git'],
    ['anna.git@gmail.com:prywatne', '[EMAIL]:prywatne'],
    ['Zgłoszenia na git@firma.pl: dział IT.', 'Zgłoszenia na [EMAIL]: dział IT.'],
    ['Kontakt: biuro@firma.pl, noreply@firma.pl.', 'Kontakt: [EMAIL], [EMAIL].'],
    ['git clone https://jkowalski@bitbucket.org/zespol/repo.git', 'git clone https://[EMAIL]/zespol/repo.git'],
  ]);
  keep([
    'Stawka VAT wynosi 23%, a marża 40%.',
    'Kod rabatowy SALE%40OFF obowiązuje do końca miesiąca.',
    'Wzrost sprzedaży o 12%40 sklepów odnotowało spadek.',
    'Wynik 95%40.5 punktu.',
    'raport%402024.pdf',
    'GET /api/v1/clients?email=&status=1 200',
  ]);
});
test('K29: znak sprawy z numerem po roku maskowany w całości (bez ogona „.1")', () => {
  masked([
    ['Sygn. akt: CAN-PST-SWW.7421.1234567.2026.1', 'Sygn. akt: [ZNAK-SPRAWY]'],
    ['wezwanie CAN-PST-SWW.7421.1234567.2026.1', 'wezwanie [ZNAK-SPRAWY]'],
    ['GKM.6220.1.2021.2', '[ZNAK-SPRAWY]'],
    ['Znak sprawy: ZP.271.1.2026.1.PL', 'Znak sprawy: [ZNAK-SPRAWY]'],
    // pułapki: kropka końca zdania zostaje; data z cyfrą bez symbolu to nie znak; sygnatura sądu jak dotąd
    ['Znak: ZP.271.1.2026.1. Zamawiający', 'Znak: [ZNAK-SPRAWY]. Zamawiający'],
    ['Znak: ZP.271.1.2026 z dnia 12.03.2026', 'Znak: [ZNAK-SPRAWY] z dnia 12.03.2026'],
    ['sygn. akt I C 123/23', 'sygn. akt [ZNAK-SPRAWY]'],
  ]);
  keep(['Data: 12.03.2026.1 egzemplarz']);
});
test('b2: poprawki są idempotentne i działają z pseudonimizacją', () => {
  const texts = [
    'Przelew na DE89 3704 0044 0532 0130 00 Z OPCJĄ SHA',
    'Login: FIRMA\\jkowalski\nKonto jkowalski.',
    'IP 83.12.45.67. Serial 4a:3f:22:91:0c:7e:1d:55',
    'Ciągnik: nr rej. WGM 12345, DMC 18000 kg',
    'Kwota: 150 000 000 zł, tel. 512 345 678',
  ];
  for (const t of texts) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
    expect(redactPII(t, { pseudonyms: true }).redacted, t).toBe(once);
  }
});

// ── Audyt, partia b2 — regresje wykryte w weryfikacji (wycieki i nadmaskowanie po poprawkach b2) ──
test('b2-fix K12: po „nr rej." tablica małymi literami z odstępem dalej maskowana; „KM Policji" i „t.j." to nie jednostki', () => {
  const R = '[NR-REJESTRACYJNY]';
  masked([
    ['nr rej. wa 12345', `nr rej. ${R}`],
    ['Nr rej.: kr 1234a', `Nr rej.: ${R}`],
    ['nr rejestracyjny: dw 12345', `nr rejestracyjny: ${R}`],
    ['NR REJ.: wa 12345', `NR REJ.: ${R}`],
    ['Numer rejestracyjny pojazdu: wx 1234a', `Numer rejestracyjny pojazdu: ${R}`],
    ['Zatrzymano pojazd nr rej. wa 12345.', `Zatrzymano pojazd nr rej. ${R}.`],
    ['Pojazd WE 12345 KM Policji przekazano na parking.', `Pojazd ${R} KM Policji przekazano na parking.`],
    ['Pojazd WE 12345 KM PSP.', `Pojazd ${R} KM PSP.`],
    ['Pojazd PZ 4567B t.j. Opel Astra.', `Pojazd ${R} t.j. Opel Astra.`],
  ]);
  // pułapki: słabe kotwice i „nr" bez zmian, „numer rejestru" to nie tablica, jednostki jak dotąd
  keep([
    'Formularz rejestracyjny nr 2024',
    'Tablice rejestracyjne dla 2000 pojazdów.',
    'Opłata rejestracyjna to 1500 zł.',
    'Numer rejestru od 2020 prowadzi starosta.',
    'Ciągnik o mocy 150 KM.',
    'ładowność 24 t.',
  ]);
});
test('b2-fix K16: strażnik wersji bez przyimka i bez „konwersji"; wersja, firmware i skróty odwołań przed kropką bez [IP]', () => {
  masked([
    ['Wdrożono nową wersję na 10.20.30.40 wieczorem', 'Wdrożono nową wersję na [IP] wieczorem'],
    ['Pobrano wersję z 10.20.30.41 w nocy.', 'Pobrano wersję z [IP] w nocy.'],
    ['Nowa wersja od 10.1.2.3 w sieci', 'Nowa wersja od [IP] w sieci'],
    ['Konwersja adresów 192.168.1.15 nie działa', 'Konwersja adresów [IP] nie działa'],
    ['Router dokonał konwersji adresu 192.168.10.23 na adres publiczny 83.12.45.67.', 'Router dokonał konwersji adresu [IP] na adres publiczny [IP].'],
    // linia o aktualizacji, ale adres nazwany wprost — to dalej adres
    ['Po aktualizacji logowanie z adresu 83.24.115.6.', 'Po aktualizacji logowanie z adresu [IP].'],
    ['Adres IP serwera po aktualizacji: 83.24.115.6.', 'Adres IP serwera po aktualizacji: [IP].'],
  ]);
  keep([
    'Na serwerze wgrano firmware 4.1.2.10.',
    'Aktualizacja serwera do 7.0.3.12.',
    'Serwer działa na Debianie 12.0.1.2.',
    'Adres serwera to srv01, build 1.0.0.12.',
    'Wersja klienta: 2.1.0.15.',
    'Konfiguracja serwera – tab. 2.1.1.4.',
    'Konfiguracja adresów IP: rozdz. 5.2.1.3.',
    'Opis interfejsu serwera: rys. 3.2.1.1.',
    'Parametry hosta: zał. 1.2.3.4.',
    'Zaktualizowano firmware routera do 1.2.3.4.',
    'Kernel serwera 5.15.0.91.',
    'Wersja: 2.1.0.15 (stabilna)',
  ]);
});
test('b2-fix K01: telefon po imieniu, nazwisku lub „SMS/Tel" łączonym „/" lub „-" i po linii „____" dalej maskowany', () => {
  masked([
    ['Koordynator: Anna Nowak/601 234 567', 'Koordynator: [IMIĘ I NAZWISKO]/[TELEFON]'],
    ['Jan Kowalski-601234567', '[IMIĘ I NAZWISKO]-[TELEFON]'],
    ['córka Anna/603 456 789', 'córka [IMIĘ I NAZWISKO]/[TELEFON]'],
    ['SMS/601 234 567', 'SMS/[TELEFON]'],
    ['Kontakt/601 234 567', 'Kontakt/[TELEFON]'],
    ['(koordynator), Tel/607 890 123', '(koordynator), Tel/[TELEFON]'],
    ['GSM-601 234 567', 'GSM-[TELEFON]'],
    ['Telefon: ____601 234 567', 'Telefon: ____[TELEFON]'],
    ['Telefon kontaktowy:______________601234567', 'Telefon kontaktowy:______________[TELEFON]'],
    ['512345678w godz. 8-16', '[TELEFON]w godz. 8-16'],
  ]);
  // pułapki: identyfikatory z łącznikiem, podkreślnikiem i literą po cyfrach bez zmian
  keep(['WZ/123456789', 'ID-123456789', 'A-123456789', 'produkt-123456789', 'x_123456789', '123456789a', 'abc123456789w']);
});
test('b2-fix K26: „ZŁ…" wersalikami i „Gr." po numerze to nie waluta; kwoty w złotych i groszach bez zmian', () => {
  masked([
    ['602 345 678 ZŁOTÓW', '[TELEFON] ZŁOTÓW'],
    // K47: szyk odwrócony wersalikami z nazwiskiem ze słownika to osoba
    ['NOWAK JAN 602 345 678 ZŁOŻYŁ WNIOSEK', `${N} [TELEFON] ZŁOŻYŁ WNIOSEK`],
    ['601 234 567 złożył wniosek', '[TELEFON] złożył wniosek'],
    ['602 345 678 Gr. A', '[TELEFON] Gr. A'],
  ]);
  keep(['125 450 300 ZŁOTYCH', '125 450 300 ZŁ', '125 450 300 złotych', '125 450 300 gr', 'Kwota: 150 000 000 złotówek', 'Saldo 125 450 300 ZŁOTE']);
});
test('b2-fix K24/K15: konta funkcyjne działów („kadry", „magazyn") nie rozlewają się na prozę', () => {
  masked([
    ['Login: kadry\nWyślij do kadry.', 'Login: [LOGIN]\nWyślij do kadry.'],
    ['Login: marketing\nZespół marketing.', 'Login: [LOGIN]\nZespół marketing.'],
    ['Login: URZAD\\kadry\nPismo przekazano do działu kadry.', 'Login: [LOGIN]\nPismo przekazano do działu kadry.'],
    ['Użytkownik "FIRMA\\magazyn" ma dostęp. Towar przyjęto na magazyn.', 'Użytkownik "[LOGIN]" ma dostęp. Towar przyjęto na magazyn.'],
    ['User: PRACA\\ewidencja\nWpisy do ewidencja zostały zaktualizowane.', 'User: [LOGIN]\nWpisy do ewidencja zostały zaktualizowane.'],
    ['Login: URZAD\\kadry\nRepozytorium: git@gitlab.urzad.local:kadry/ewidencja.git', 'Login: [LOGIN]\nRepozytorium: git@gitlab.urzad.local:kadry/ewidencja.git'],
    // pułapka: login osoby dalej się propaguje, także przed kropką
    ['Login: FIRMA\\akowalska\nKonto akowalska.', 'Login: [LOGIN]\nKonto [LOGIN].'],
  ]);
});
test('b2-fix K14: nadmiarowe cyfry po IBAN-ie (literówka) pod maską; kwota za numerem zostaje', () => {
  const K = '[NR-KONTA]';
  masked([
    ['IBAN: DE89 3704 0044 0532 0130 00 12', `IBAN: ${K}`],
    ['Przelew na DE89 3704 0044 0532 0130 00 12', `Przelew na ${K}`],
    ['Konto PL61 1090 1014 0000 0712 1981 2874 5', `Konto ${K}`],
    ['Konto PL61 1090 1014 0000 0712 1981 2875 5', `Konto ${K}`],
    ['Przelew PL61 1090 1014 0000 0712 1981 2874 1500 zł', `Przelew ${K} 1500 zł`],
    ['Konto: PL61 1090 1014 0000 0712 1981 2875 15 PLN', `Konto: ${K} 15 PLN`],
    ['IBAN: DE89 3704 0044 0532 0130 00 12,50 EUR', `IBAN: ${K} 12,50 EUR`],
  ]);
});
test('b2-fix K25: DUID i EUI-64 z adresem karty maskowane w całości; inne łańcuchy bez zmian', () => {
  masked([
    ['DUID 00:01:00:01:2a:3b:4c:5d:00:1a:2b:3c:4d:5e', 'DUID [MAC]'],
    ['DHCPv6 Client DUID. . . . . . . . : 00-01-00-01-2A-3B-4C-5D-00-1A-2B-3C-4D-5E', 'DHCPv6 Client DUID. . . . . . . . : [MAC]'],
    ['IAID 1234, DUID: 00:01:00:01:2a:3b:4c:5d:00:1a:2b:3c:4d:5e', 'IAID 1234, DUID: [MAC]'],
    ['Identyfikator 00:03:00:01:00:1a:2b:3c:4d:5e', 'Identyfikator [MAC]'],
    ['EUI-64 interfejsu: 02:1a:2b:ff:fe:3c:4d:5e', 'EUI-64 interfejsu: [MAC]'],
    ['Interfejs 02:1a:2b:ff:fe:3c:4d:5e', 'Interfejs [MAC]'],
  ]);
  keep(['Łańcuch 00:01:00:02:2a:3b:4c:5d:00:1a:2b:3c:4d:5e', 'HMAC klucza: ab:cd:ef:01:23:45:67:89']);
});
test('b2-fix: czas liniowy w długiej linii bez „\\n" (IP przed kropką, ogon miliarda)', () => {
  const inputs: [string, string][] = [
    ['IP przed kropką', 'IP 10.1.2.3. '.repeat(32_000)],
    ['ogon miliarda', '| 1 234 567 890 '.repeat(26_000)],
  ];
  for (const [name, text] of inputs) {
    expect(fastestMs(() => redactPII(text), 500), name).toBeLessThan(500);
  }
}, LIMIT_TESTU_CZASU);

// ── Audyt, partia b3: nadmaskowanie osób i miejsc (eponimy, nazwy własne, marker zamieszkania) ──
const N = '[IMIĘ I NAZWISKO]';
const S = '[DANE SZCZEGÓLNE]';
const C = '[MIEJSCOWOŚĆ]';
const A = '[ADRES]';
const KOD = '[KOD-POCZTOWY]';
test('K07: adres bez „ul." przy kodzie nie przechodzi przez nową linię (wiersz podpisu zostaje osobno)', () => {
  masked([
    ['Pozdrawiam\nMonika Sadowska\nSzosa Chełmińska 77/9\n87-100 Toruń', `Pozdrawiam\n${N}\n${A}\n${KOD} ${C}`],
    ['Firma Budex Sp. z o.o.\nPolna 8\n60-101 Poznań', `Firma Budex Sp. z o.o.\n${A}\n${KOD} ${C}`],
    ['zam. Gdańsk\nHoża 41, 00-681 Warszawa', `zam. ${C}\n${A}, ${KOD} ${C}`],
    // miasto w osobnym wierszu nad adresem — wiersz zostaje, nazwa w masce
    ['Warszawa\nHoża 41, 00-681 Warszawa', `${C}\n${A}, ${KOD} ${C}`],
  ]);
});
test('K07 pułapki: adres bez „ul." przy kodzie nadal w masce (numer w następnym wierszu, CRLF, tabulator)', () => {
  masked([
    ['Szosa Chełmińska 77/9\n87-100 Toruń', `${A}\n${KOD} ${C}`],
    ['Szosa Chełmińska\n77/9\n87-100 Toruń', `${A}\n${KOD} ${C}`],
    ['Szosa Chełmińska 77/9, 87-100 Toruń', `${A}, ${KOD} ${C}`],
    ['Kwiatowa 12 m. 4\n31-123 Kraków', `${A}\n${KOD} ${C}`],
    ['Szosa Chełmińska 77/9\r\n87-100 Toruń\r\n', `${A}\r\n${KOD} ${C}\r\n`],
    ['Stara Wieś 15\t\n87-100 Toruń', `${A}\t\n${KOD} ${C}`],
    ['Jan Kowalski, Szosa Chełmińska 77 m. 9, 87-100 Toruń', `${N}, ${A}, ${KOD} ${C}`],
  ]);
  // nazwa i wiersz, które tylko sąsiadują z adresem, zostają
  masked([
    // ulica pod samą nazwą jednostki to siedziba instytucji i zostaje jawna (grupa G ewaluacji)
    ['Wydział Kontroli\nul. Długa 5', 'Wydział Kontroli\nul. Długa 5'],
    ['Jan Turek\nul. Długa 5', `${N}\n${A}`],
  ]);
});
test('K07: numer „domu" będący dniem daty albo rokiem — to data, nie adres', () => {
  keep([
    'Marsz wyruszy z placu Piłsudskiego 11 listopada o godz. 12:00.',
    'Walki przy ul. Okopowej 1944 r. 5 sierpnia trwały długo.',
    'Spotkanie przy ul. Bitwy Warszawskiej 1920 r. w Warszawie.',
    'Wydarzenie odbędzie się na Placu Zamkowym 1 maja.',
    'Remont ul. Puławskiej 2021-2023 trwał długo.',
    'Remont ul. Długiej 2024 r. przesunięto na wiosnę.',
    'ul. Kwiatowa 12 maja wybuchł pożar.',
    'Rondo Dmowskiego 1990 wybudowane.',
    'Most Grunwaldzki 1910 r. 5 osób przeszło.',
  ]);
});
test('K07 pułapki: ulice z liczebnikiem, silna etykieta i ulica z datą w nazwie dalej w masce', () => {
  masked([
    ['Jan Kowalski, zam. ul. 3 Maja 15, 00-001 Warszawa.', `${N}, zam. ${A}, ${KOD} ${C}.`],
    ['Adres: ul. 11 Listopada 7/2, Kraków.', `Adres: ${A}, ${C}.`],
    ['Adres: al. 29 Listopada 20, Kraków.', `Adres: ${A}, ${C}.`],
    ['Spotkanie przy ul. 3 Maja 15.', `Spotkanie przy ${A}.`],
    ['Adres: ul. Długa 2020.', `Adres: ${A}.`],
    // po silnej etykiecie dzień przed miesiącem to nadal numer domu
    ['Adres: ul. Mariacka 20 maja 2023 r. przeprowadzka.', `Adres: ${A} maja 2023 r. przeprowadzka.`],
    // ulica z datą w nazwie: numer domu stoi po „r." — cały adres w masce
    ['Badania: ul. Bitwy Warszawskiej 1920 r. 18, 02-366 Warszawa', `Badania: ${A}, ${KOD} ${C}`],
    ['Adres: ul. Bitwy Warszawskiej 1920 roku 18/4', `Adres: ${A}`],
    ['ul. Ofiar Grudnia 1970 r. 5, 81-001 Gdynia', `${A}, ${KOD} ${C}`],
    ['Adres: Al. Bitwy Warszawskiej 1920 r. 7 m. 3', `Adres: ${A}`],
  ]);
});
test('b3 wady poboczne: blok na osiedlu, „et al." w cytowaniu, kod pocztowy przed walutą i jednostką', () => {
  masked([
    ['os. Tysiąclecia bl. 4 m. 3', A],
    ['Adres: os. Kalinowe bl. 12 m. 40, 31-001 Kraków', `Adres: ${A}, ${KOD} ${C}`],
    ['nr rej. WE 12345, UE 2016/679', 'nr rej. [NR-REJESTRACYJNY], UE 2016/679'],
  ]);
  keep([
    'Smith et al. Nature 2019',
    'Smith et al. 2019 Nature 12',
    'Koszt naprawy wyniesie 10-200 PLN brutto.',
    'Dystans 20-150 km dziennie.',
    'W wydarzeniu wzięło 30-500 osób.',
    'Szacunek: 15-250 EUR za sztukę.',
  ]);
  // pułapki: prawdziwy kod pocztowy (też przed „m. st.") i wyliczenie tablic zostają maskami
  masked([
    ['00-950 Warszawa', `${KOD} ${C}`],
    ['Kod 00-950 m. st. Warszawa', `Kod ${KOD} m. st. Warszawa`],
    ['nr rej. WE 12345, WA 6789A', 'nr rej. [NR-REJESTRACYJNY], [NR-REJESTRACYJNY]'],
    ['Mieszkam na al. Jana Pawła II 12.', `Mieszkam na ${A}.`],
  ]);
});
test('K09: nazwa własna obiektu w mianowniku („Kościół Mariacki") nie jest parą osobową', () => {
  keep([
    'Kościół Mariacki w Krakowie pochodzi z XIV wieku.',
    'Hejnał Mariacki rozbrzmiewa co godzinę.',
    'Pomnik Grunwaldzki stoi w Krakowie.',
    'W sierpniu startuje Jarmark Dominikański w Gdańsku.',
    'Noc Świętojańska to najkrótsza noc roku.',
    'Ocean Atlantycki jest ogromny.',
    'Sobór Watykański II zmienił liturgię.',
    'Puszcza Białowieska jest stara.',
    'Brama Floriańska jest zabytkiem.',
    'Traktat Wersalski podpisano w 1919 r.',
    'Kanał Sueski otwarto.',
    'Odwiedziliśmy Biebrzański Park Narodowy.',
  ]);
});
test('K09: przysłówek, spójnik albo rzeczownik przed nazwiskiem zostaje — maska obejmuje samo nazwisko', () => {
  masked([
    ['Wczoraj Kowalski przyszedł do biura.', `Wczoraj ${N} przyszedł do biura.`],
    ['Następnie Kowalski podpisał umowę.', `Następnie ${N} podpisał umowę.`],
    ['Jednak Lewandowski odmówił.', `Jednak ${N} odmówił.`],
    ['Ale Kowalski nie wiedział.', `Ale ${N} nie wiedział.`],
    ['Wczoraj Kowalska przyszła.', `Wczoraj ${N} przyszła.`],
    ['Ponadto Mickiewicz napisał.', `Ponadto ${N} napisał.`],
    ['Raport Kowalski zawiera błędy.', `Raport ${N} zawiera błędy.`],
    ['Sąsiad Kowalski zeznał.', `Sąsiad ${N} zeznał.`],
    ['Aspirant Kowalski przyjął zgłoszenie.', `Aspirant ${N} przyjął zgłoszenie.`],
    ['wczoraj Raport Kowalski zginął.', `wczoraj Raport ${N} zginął.`],
  ]);
});
test('K09 pułapki: rzadkie imię spoza słownika dalej znika razem z nazwiskiem; role jak dotąd', () => {
  masked([
    ['Świętomira Gzowska przyszła na przesłuchanie.', `${N} przyszła na przesłuchanie.`],
    ['Bożydar Kowalski złożył wniosek.', `${N} złożył wniosek.`],
    ['Zygmunt Kowalski przyszedł.', `${N} przyszedł.`],
    ['Kuba Gzowski przyszedł.', `${N} przyszedł.`],
    ['Nel Gzowska przyszła.', `${N} przyszła.`],
    ['Prezes Gzowski podpisał uchwałę.', `Prezes ${N} podpisał uchwałę.`],
    ['Pracownik Kowalski otrzymał premię.', `Pracownik ${N} otrzymał premię.`],
    ['Zakład Usługowy Kowalski', `Zakład Usługowy ${N}`],
    ['Bożydar Gzowski Kancelaria Adwokacka', `${N} Kancelaria Adwokacka`],
    ['Wczoraj Jan Kowalski przyszedł do biura.', `Wczoraj ${N} przyszedł do biura.`],
  ]);
  keep(['Wczoraj Anna wróciła z urlopu.', 'Wczoraj Sąd Okręgowy wydał wyrok.', 'Wczoraj Starosta Wołomiński podpisał decyzję.']);
});
test('K10: przymiotniki na -nicza i czasowniki „zalicza/oblicza" nie są nazwiskiem', () => {
  keep([
    'Kancelaria Komornicza w Zamościu',
    'Opinię wydała Izba Rolnicza w Lublinie.',
    'Zalicza się do tego również koszty.',
    'Oblicza się różnicę.',
    'Ochotnicza Straż Pożarna w Lipnie',
    'Zasadnicza Szkoła Zawodowa nr 2',
    'Kancelaria Prawnicza Lex Sp. z o.o.',
    'Akademia Górniczo-Hutnicza i Izba Rolnicza w Opolu',
    'Dąbrowa Górnicza leży na Śląsku.',
  ]);
});
test('K10 pułapki: dopełniacz nazwiska -icz (z samogłoską, -owicz/-ewicz) i kotwice dalej maskują', () => {
  masked([
    ['Sprawę Kowalewicza przekazano do sądu.', `Sprawę ${N} przekazano do sądu.`],
    ['Kancelaria Kowalewicza mieści się przy ul. Długiej.', `Kancelaria ${N} mieści się przy ul. Długiej.`],
    ['Pełnomocnik Iwanicza złożył zażalenie.', `Pełnomocnik ${N} złożył zażalenie.`],
    ['Pismo Romanicza wpłynęło.', `Pismo ${N} wpłynęło.`],
    ['Wniosek Jana Wojnicza wpłynął.', `Wniosek ${N} wpłynął.`],
    ['Wierzyciel Adam Hutnicz', `Wierzyciel ${N}`],
    ['Pani Hutnicza złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
  ]);
});
test('K10: przymiotniki relacyjne, zawodowe i parki narodowe na -ski nie są nazwiskiem', () => {
  keep([
    'Poselski projekt ustawy trafił do Sejmu.',
    'Byliśmy w Białowieskim Parku Narodowym.',
    'Odwiedziliśmy Białowieski Park Narodowy w maju.',
    'Opieka Pielęgniarska w domu chorego.',
    'Objęto go Opieką Pielęgniarską.',
    'Regionalna Dyrekcja Ochrony Środowiska w Gdańsku wydała decyzję.',
    'Wojewódzki Fundusz Ochrony Środowiska i Gospodarki Wodnej',
    'Władza Rodzicielska została ograniczona.',
    // homografy nazwisk przed nazwą parku — chroni prawy kontekst, nie stoplista
    'Słowiński Park Narodowy jest nad morzem.',
    'Dyrekcja Wolińskiego Parku Narodowego',
  ]);
  masked([
    ['Praktyka Pielęgniarska Anny Kowalskiej.', `Praktyka Pielęgniarska ${N}.`],
    // pułapki: homograf parku bez „Parku" i para z imieniem dalej maskowane
    ['Słowiński złożył wniosek.', `${N} złożył wniosek.`],
    ['Pan Słowiński złożył wniosek.', `Pan ${N} złożył wniosek.`],
    ['Jan Poselski złożył wniosek.', `${N} złożył wniosek.`],
    ['Fiołkowska wygrała przetarg na dostawę mebli.', `${N} wygrała przetarg na dostawę mebli.`],
  ]);
});
test('K10: złożony przymiotnik z łącznikiem („Kujawsko-Pomorski") nie jest nazwiskiem dwuczłonowym', () => {
  keep([
    'Kujawsko-Pomorski Oddział Wojewódzki NFZ',
    'odwołanie do Warmińsko-Mazurskiego Oddziału NFZ',
    'Pan Wojewoda Kujawsko-Pomorski podpisał.',
    'Izba Polsko-Niemiecka',
  ]);
  masked([
    ['Maria Skłodowska-Curie', N],
    ['Jan Bosko-Kowalski', N],
    ['Bosko-Kowalski złożył wniosek.', `${N} złożył wniosek.`],
    ['Pan Habdank-Wojewódzki', `Pan ${N}`],
    ['Zofia Wiśniewska-Mazurska', N],
    ['Pani Pasko-Nowicka', `Pani ${N}`],
  ]);
});
test('K10: rzeczowniki pospolite wyglądające jak nazwisko („Kaski", „Dziecka", „Kluczyk")', () => {
  keep([
    'Kaski ochronne są obowiązkowe na terenie budowy.',
    'Dyski SSD są szybkie.',
    'Placki ziemniaczane z cukrem.',
    'Freski z XV wieku.',
    '["Kaski","Dyski","Placki"]',
    'Skierowano do Instytutu Matki i Dziecka w Warszawie.',
    'Dane Dziecka: brak.',
    'Konwencja o Prawach Dziecka',
    'Słowniczyk pojęć znajduje się na końcu.',
    'Kluczyk do skrzynki zginął.',
    'Chińczyk i Japończyk rozmawiali.',
  ]);
  masked([
    ['Matka Dziecka: Anna Kowalska', `Matka Dziecka: ${N}`],
    ['Imię i nazwisko Dziecka: Zofia Nowak', `Imię i nazwisko Dziecka: ${N}`],
    // pułapki: te same wyrazy jako nazwisko przy kotwicy dalej maskowane
    ['Pan Kluczyk przyszedł do biura.', `Pan ${N} przyszedł do biura.`],
    ['Umowę podpisał J. Kluczyk.', `Umowę podpisał ${N}.`],
    ['J. Kluczyk podpisał umowę.', `J. ${N} podpisał umowę.`],
    ['Jan Kluczyk przyszedł.', `${N} przyszedł.`],
    ['Anna Kaska złożyła wniosek.', `${N} złożyła wniosek.`],
    ['Pani Bielecka przyszła.', `Pani ${N} przyszła.`],
  ]);
});
test('K10: wiersz „Przymiotnik Imię" nie skleja się z osobą z następnego wiersza', () => {
  masked([['Olimpijska Nadzieja\nRzymska Diana\nWielka Nadzieja', `Olimpijska Nadzieja\n${N}\nWielka Nadzieja`]]);
  // pułapka: łamanie imienia i nazwiska w prozie dalej domyka osobę
  masked([['Starosta Jan\nWiśniewski przeprowadził kontrolę.', `Starosta ${N} przeprowadził kontrolę.`]]);
});
test('K11: „Pan/Pani" + rola + dopełniacz urzędu albo imię sakralne — bez maski', () => {
  keep([
    'Pani Minister Zdrowia podpisała rozporządzenie.',
    'Pan Dyrektor Departamentu Podatków odpowiedział.',
    'Pan Prezydent Miasta Krakowa przemówił.',
    'Pan Komendant Policji przyjął skargę.',
    'Pan Komendant Główny Policji przyjął.',
    'Modlimy się do Pana Boga.',
    'Szanowna Pani Dyrektor Szkoły,',
    'Pan Marszałek Województwa Mazowieckiego podpisał.',
    'Pani Kurator Oświaty wydała decyzję.',
    'Panu Ministrowi Zdrowia przekazano pismo.',
    'Pan Sołtys Wsi zwołał zebranie.',
  ]);
});
test('K11 pułapki: osoba po roli i homonimy nazwisk dalej maskowane; nowa rola zostaje przed maską', () => {
  masked([
    ['Pan Dyrektor Gzik odpowiedział.', `Pan Dyrektor ${N} odpowiedział.`],
    ['Pani Dyrektor Rodzina odpowiedziała.', `Pani Dyrektor ${N} odpowiedziała.`],
    ['Pan Minister Ziobro odpowiedział.', `Pan Minister ${N} odpowiedział.`],
    ['Pani Minister Anna Nowak przemówiła.', `Pani Minister ${N} przemówiła.`],
    ['Panu Janowi Kowalskiemu przekazano.', `Panu ${N} przekazano.`],
    ['Pani Anna Nowa złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
    ['Pan Adam Nowy przyszedł.', `Pan ${N} przyszedł.`],
    ['Pan Poseł Kowalski złożył interpelację.', `Pan Poseł ${N} złożył interpelację.`],
  ]);
});
test('K20: eponim po rzeczowniku z wielkiej litery i „na moście" — nie osoba', () => {
  keep([
    'Odruch Babińskiego dodatni.',
    'Prątek Kocha w posiewie.',
    'Założono uprząż Pawlika.',
    'Objaw Babińskiego ujemny.\nObjaw Brudzińskiego ujemny.',
    'Odczyn Biernackiego 12 mm/h',
    'Pałeczki Kocha nieobecne.',
    'Stwierdzono dystrofię Fuchsa.',
    'Cięcie wzdłuż linii Langera.',
    'Korek na moście Łazienkowskim od rana.',
    'Spotkanie przy Moście Grunwaldzkim.',
    'Na moście Poniatowskiego korek.',
  ]);
});
test('K20 pułapki: osoby obok eponimu, nagłówek w osobnym wierszu i mianownik po „moście" maskowane', () => {
  masked([
    ['Pacjent Kowalski zgłosił się na badanie kontrolne.', `Pacjent ${N} zgłosił się na badanie kontrolne.`],
    ['Zespół\nKowalski\nNowak', `Zespół\n${N}\n${N}`],
    ['Test\nKowalski', `Test\n${N}`],
    ['Skala Wiśniewski', N],
    ['Objaw Kowalska', N],
    ['Prątki wykryto u Pawlika.', `Prątki wykryto u ${N}.`],
    ['Dystrofia mięśniowa u Mariusza Kocha.', `[DANE O ZDROWIU] u ${N}.`],
    ['Pacjent Jan Kowalski, odruch Babińskiego dodatni.', `Pacjent ${N}, odruch Babińskiego dodatni.`],
    ['Na moście Jan Kowalski zatrzymał auto.', `Na moście ${N} zatrzymał auto.`],
    ['Na moście Kowalski potrącił pieszego.', `Na moście ${N} potrącił pieszego.`],
    ['Kierowca Kowalski utknął na moście Siekierkowskim.', `Kierowca ${N} utknął na moście Siekierkowskim.`],
  ]);
});
test('K20: patron z tytułem naukowym („im. dra", „im. dr. med."), święty i błogosławiony — nie osoba', () => {
  keep([
    'Konsultacja w Szpitalu Specjalistycznym im. dra Alfreda Sokołowskiego w Wałbrzychu.',
    'Skierowano do Szpitala im. dr. med. Rafała Masztaka.',
    'Szpital im. prof. dr. hab. Jana Kowalskiego',
    'Szkoła im. A. Mickiewicza w Gdańsku.',
    'Kościół św. Piotra Apostoła',
    'Parafia bł. Jerzego Popiełuszki',
    'PRZY ALEI WŁADYSŁAWA SIKORSKIEGO',
    'RONDO ROMANA DMOWSKIEGO',
  ]);
});
test('K20: święty z kontekstem sakralnym („Kościół/parafia/pw./im. św.") to patron, nie osoba', () => {
  keep([
    'kościół pw. św. Michała Archanioła',
    'parafia św. Józefa Oblubieńca w Krakowie',
    'Kościół św. Antoniego Padewskiego w Poznaniu.',
    'Parafia św. Jacka w Krakowie',
    'Szkoła im. św. Jadwigi Królowej',
    'Szpital im. bł. Alfreda Sokołowskiego.',
  ]);
  masked([['Parafia pw. św. Stanisława Kalisz, ul. Polna 3', `Parafia pw. św. Stanisława ${C}, ${A}`]]);
});
test('K20 pułapki: „św." bez kontekstu sakralnego to skrót „świadek" — osoba w masce', () => {
  masked([
    ['św. Kowalski zeznał.', `św. ${N} zeznał.`],
    ['Sąd przesłuchał św. Annę Gzowską.', `Sąd przesłuchał św. ${N}.`],
    ['Zeznania św. Anny Gzowskiej są spójne.', `Zeznania św. ${N} są spójne.`],
    ['Zeznania św. A. Nowak.', `Zeznania św. ${N}.`],
    ['Św. Jan Kowalski zeznał.', `Św. ${N} zeznał.`],
    ['św. Jan Turek, ul. Długa 5', `św. ${N}, ${A}`],
    ['W dniu przesłuchania św. Gzowska nie stawiła się.', `W dniu przesłuchania św. ${N} nie stawiła się.`],
  ]);
});
test('K20 pułapki: zaimek „im" to nie patron; osoba po tytule i po zdaniu z patronem maskowana', () => {
  masked([
    ['Pomógł im Jan Kowalski w przeprowadzce.', `Pomógł im ${N} w przeprowadzce.`],
    ['Przedstawiono im dra Jana Kowalskiego jako nowego ordynatora.', `Przedstawiono im dra ${N} jako nowego ordynatora.`],
    ['Opowiedział im lek. med. Jan Kowalski o zabiegu.', `Opowiedział im lek. med. ${N} o zabiegu.`],
    ['Konsultacja u dra Jana Kowalskiego w poradni.', `Konsultacja u dra ${N} w poradni.`],
    ['Leczący: dr n. med. Jan Kowalski.', `Leczący: dr n. med. ${N}.`],
    ['Szpital im. dra Alfreda Sokołowskiego. Jan Kowalski został wypisany.', `Szpital im. dra Alfreda Sokołowskiego. ${N} został wypisany.`],
    ['Szpital im. dra Alfreda Sokołowskiego oraz Jan Kowalski.', `Szpital im. dra Alfreda Sokołowskiego oraz ${N}.`],
    ['WNIOSKODAWCA JAN KOWALSKI ZAM. PRZY ALEI JANA PAWŁA II', `WNIOSKODAWCA ${N} ZAM. PRZY ALEI JANA PAWŁA II`],
  ]);
  // wersaliki bez kotwicy ulicznej przed parą — tytuł zostaje, osoba w masce
  expect(redactPII('PAN JAN KOWALSKI').redacted).toBe(`PAN ${N}`);
});
test('K20: toponim „Kazimierz Dolny" to miejscowość, chyba że stoi przy nim rola lub tytuł', () => {
  masked([
    ['Kazimierz Dolny leży nad Wisłą.', 'Kazimierz Dolny leży nad Wisłą.'],
    ['24-120 Kazimierz Dolny', `${KOD} ${C}`],
    ['Mieszka w Kazimierzu Dolnym od lat.', `Mieszka w ${C} od lat.`],
    ['Piotrków Trybunalski to miasto.', 'Piotrków Trybunalski to miasto.'],
    ['Pan Kazimierz Dolny złożył wniosek.', `Pan ${N} złożył wniosek.`],
    ['Wnioskodawca: Kazimierz Dolny', `Wnioskodawca: ${N}`],
    ['Świadek Kazimierz Dolny zeznał.', `Świadek ${N} zeznał.`],
    ['Zeznania złożył dr Kazimierz Dolny.', `Zeznania złożył dr ${N}.`],
    ['Kazimierz Nowak złożył wniosek.', `${N} złożył wniosek.`],
  ]);
});
test('K21: marker zamieszkania — formy z ogonkami, „zamieszkuje", koniec wiersza i CRLF', () => {
  masked([
    ['Jan Nowak, zam. w Krakowie\nPESEL 85031412347', `${N}, zam. w ${C}\nPESEL [PESEL]`],
    ['Jan Nowak, zam. w Krakowie\r\nPESEL 85031412347', `${N}, zam. w ${C}\r\nPESEL [PESEL]`],
    ['Jan Kowalski, zamieszkały w Krakowie\nPESEL 85031212343', `${N}, zamieszkały w ${C}\nPESEL [PESEL]`],
    ['zam. w Zielonej Górze\nPESEL 85031412347', `zam. w ${C}\nPESEL [PESEL]`],
    ['z Anną Nowak, zamieszkałą w Krakowie, zwaną dalej Najemcą.', `z ${N}, zamieszkałą w ${C}, zwaną dalej Najemcą.`],
    ['Pozwana zamieszkuje w Gdańsku od 2015 r.', `Pozwana zamieszkuje w ${C} od 2015 r.`],
    ['Świadek mieszkający w Poznaniu, przesłuchany.', `Świadek mieszkający w ${C}, przesłuchany.`],
    ['Powód zamieszkuje w Poznaniu przy ul. Grunwaldzkiej 104/6.', `Powód zamieszkuje w ${C} przy ${A}.`],
    ['Pozwany zamieszkiwał w Krakowie do 2019 r.', `Pozwany zamieszkiwał w ${C} do 2019 r.`],
    ['Powód zamieszkuje Poznań.', `Powód zamieszkuje ${C}.`],
    ['Wnioskodawca, z miejscem zamieszkania w Krakowie, wnosi o zwrot.', `Wnioskodawca, z miejscem zamieszkania w ${C}, wnosi o zwrot.`],
    ['Pod adresem zameldowania w Krakowie nikt nie odbiera.', `Pod adresem zameldowania w ${C} nikt nie odbiera.`],
    ['Brak stałego miejsca zamieszkania w Poznaniu uniemożliwia doręczenie.', `Brak stałego miejsca zamieszkania w ${C} uniemożliwia doręczenie.`],
    // 12g: łamanie wiersza po dacie urodzenia przed małym „w"
    ['ur. 03.11.1985 r.\nw Sosnowcu\nur. 03.11.1985 r. w Sosnowcu\n', `ur. [DATA-URODZENIA] r.\nw ${C}\nur. [DATA-URODZENIA] r. w ${C}\n`],
    ['Pani Anna Nowak, urodzona 12.03.1980 r. w Krakowie', `Pani ${N}, urodzona [DATA-URODZENIA] r. w ${C}`],
  ]);
});
test('K21: rzeczowniki i przymiotniki od „mieszkać" nie są markerem zamieszkania', () => {
  keep([
    'Zarząd Spółdzielni Mieszkaniowej w Krakowie ogłasza przetarg.',
    'Mieszkania w Krakowie drożeją najszybciej w kraju.',
    'Rynek mieszkaniowy w Krakowie zwalnia.',
    'Zameldowanie w Krakowie jest bezpłatne.',
    'Budynek mieszkalny w Krakowie wymaga remontu.',
    'Wydział Spraw Mieszkaniowych w Gdyni wydał decyzję.',
    'Biuro Mieszkalnictwa w Krakowie przyjmuje wnioski.',
    'Kupiłem mieszkanie w Krakowie.',
    'Lokal mieszkalny we Wrocławiu został sprzedany.',
    'Zamieszkanie w Krakowie było jego marzeniem.',
    'Spółdzielnia Mieszkaniowa w Krakowie\nzaprasza na zebranie.',
    'Ceny mieszkań w Krakowie wzrosły o 10%.',
    'Mieszkańcy w Poznaniu protestowali.',
    'Zamieszki w Poznaniu w 1956 r. upamiętniono.',
    'Sąd Okręgowy w Krakowie\nI Wydział Cywilny',
    'zamieszkały w Areszcie Śledczym\nw Katowicach',
  ]);
});
test('K21 pułapki: czasowniki, imiesłowy, „mieszkaniec" i nowe zdanie po dacie', () => {
  masked([
    ['Powód mieszka w Warszawie i pracuje w Krakowie.', `Powód mieszka w ${C} i pracuje w Krakowie.`],
    ['Mieszkam w Poznaniu od 2010 roku.', `Mieszkam w ${C} od 2010 roku.`],
    ['Świadkowie mieszkali w Lublinie przez dekadę.', `Świadkowie mieszkali w ${C} przez dekadę.`],
    ['Uczestnicy zameldowani w Krakowie otrzymają zwrot.', `Uczestnicy zameldowani w ${C} otrzymają zwrot.`],
    ['Jan Kowalski, mieszkaniec Krakowa, złożył skargę.', `${N}, mieszkaniec ${C}, złożył skargę.`],
    ['Anna Nowak, mieszkanka Gdańska, złożyła skargę.', `${N}, mieszkanka ${C}, złożyła skargę.`],
    ['Miejsce zamieszkania: Kraków', `Miejsce zamieszkania: ${C}`],
    ['zamieszkały w Polsce\nPESEL 85031412347', 'zamieszkały w Polsce\nPESEL [PESEL]'],
    ['Kowalski ur. 03.11.1985 r.\nW Sosnowcu odbyła się rozprawa.', `${N} ur. [DATA-URODZENIA] r.\nW Sosnowcu odbyła się rozprawa.`],
  ]);
});
test('K22: nazwisko-homonim miasta po imieniu albo „Pan/Pani" przed adresem to osoba, nie miasto', () => {
  masked([
    ['1. Jan Turek, ul. Długa 5, 00-001 Warszawa', `1. ${N}, ${A}, ${KOD} ${C}`],
    ['Wnioskodawca: Jan Turek, ul. Długa 5', `Wnioskodawca: ${N}, ${A}`],
    ['Jan Maria Turek, ul. Długa 5', `${N}, ${A}`],
    ['Pan Turek, ul. Długa 5', `Pan ${N}, ${A}`],
    ['Pani Anna Kalisz, ul. Długa 5', `Pani ${N}, ${A}`],
    ['Piotr Mielec, ul. Polna 3', `${N}, ${A}`],
  ]);
});
test('K22 pułapki: samo miasto, nazwa instytucji i patron przed adresem dalej dają [MIEJSCOWOŚĆ]', () => {
  masked([
    ['Turek, ul. Długa 5', `${C}, ${A}`],
    ['Warszawa, ul. Marszałkowska 10', `${C}, ${A}`],
    ['Nowa Sól, ul. Długa 5', `${C}, ${A}`],
    ['Bielsko-Biała, ul. Długa 5', `${C}, ${A}`],
    // ulica za nazwą instytucji to jej siedziba i zostaje jawna razem z miastem w nazwie (grupa G7 ewaluacji)
    ['Starostwo Powiatowe Turek, ul. Kaliska 59', 'Starostwo Powiatowe Turek, ul. Kaliska 59'],
    ['Parafia pw. św. Stanisława Kalisz, ul. Polna 3', `Parafia pw. św. Stanisława ${C}, ${A}`],
    ['Pensjonat Maria Zakopane, ul. Kościeliska 5', `Pensjonat Maria ${C}, ${A}`],
    ['Pan Jan Kowalski w Gdańsku, ul. Długa 5', `Pan ${N} w ${C}, ${A}`],
  ]);
});
test('K23: generyczny klucz „name"/„osoba" — nazwa produktu i kategoria to nie osoba', () => {
  keep([
    '{"sku": "A-107", "name": "Róża pustyni", "price": "45.00"}',
    '<name>Róża pustyni</name>',
    '{"sku": "B-2", "name": "Lilia biała", "price": "9.00"}',
    '<osoba>prawna</osoba>',
    '{"name":"kalina"}',
  ]);
  masked([
    [
      '{"order": 77, "customer": {"name": "Anna Nowak"}, "items": [{"name": "Róża pnąca", "qty": 2}]}',
      `{"order": 77, "customer": {"name": "${N}"}, "items": [{"name": "Róża pnąca", "qty": 2}]}`,
    ],
  ]);
});
test('K23 pułapki: mocne klucze małymi literami, osoba pod „name" i nazwa konta dalej maskowane', () => {
  masked([
    ['{"firstName":"pamela","lastName":"nowak"}', `{"firstName":"${N}","lastName":"${N}"}`],
    ['{"first_name": "róża", "last_name": "pustyni"}', `{"first_name": "${N}", "last_name": "${N}"}`],
    ['{"fullName": "jan kowalski"}', `{"fullName": "${N}"}`],
    ['{"id": 2, "name": "jan kowalski"}', `{"id": 2, "name": "${N}"}`],
    ['{"id": 6, "name": "JAN KOWALSKI"}', `{"id": 6, "name": "${N}"}`],
    ['{"id": 5, "name": "Anna"}', `{"id": 5, "name": "${N}"}`],
    ['{"name":"a.kaminska","message":"a.kaminska"}', `{"name":"${N}","message":"a.kaminska"}`],
    ['<osoba>Jan Kowalski</osoba>', `<osoba>${N}</osoba>`],
    ['{"person": "Kowalski"}', `{"person": "${N}"}`],
  ]);
  expect(redactPII('<osoba>Jan Kowalski</osoba>', { pseudonyms: true }).redacted).toBe('<osoba>[OSOBA-A]</osoba>');
});
test('K23: puste oznaczenia („b.d.", „n.d.", „null", „none") w polach i loginie zostają', () => {
  keep([
    '{"imie": "b.d.", "nazwisko": "b.d."}\nImię: b.d.',
    'Imię: b.d',
    'Imię: B.D.',
    'Nazwisko: b. d.',
    'Nazwisko: n.d.',
    'Imię: null',
    '<Nazwisko>b.d.</Nazwisko>',
    '{"user":"null"}',
    '<Login>none</Login>',
    'Login: none',
    'Login: b.d.',
    'Rodzaj szkody: b.d. (wg zgłoszenia), kwota: b.d.',
  ]);
  masked([
    ['Imię: Jan', `Imię: ${N}`],
    ['Imię: J.', `Imię: ${N}`],
    ['Imię i nazwisko: J. Kowalski', `Imię i nazwisko: ${N}`],
    ['{"user":"jkowalski"}', '{"user":"[LOGIN]"}'],
    ['Login: j.nowak', 'Login: [LOGIN]'],
  ]);
});
// ── Audyt, partia b3: regresje po weryfikacji (runda 1) ──
test('b3-fix1 K20a: po rzeczowniku z wielkiej litery tylko głowa eponimu z dopełniaczem — osoba w masce', () => {
  masked([
    ['Kierownik Zespołu Kowalski zatwierdził urlop.', `Kierownik Zespołu ${N} zatwierdził urlop.`],
    ['Członkowie Zespołu Kowalski i Nowak podpisali protokół.', `Członkowie Zespołu ${N} i ${N} podpisali protokół.`],
    ['Dziekan Wydziału Prawa Kowalski otworzył konferencję.', `Dziekan Wydziału Prawa ${N} otworzył konferencję.`],
    ['Objaw Nowak zgłosiła się.', `Objaw ${N} zgłosiła się.`],
    ['Reakcja Kowalskiego na wezwanie do zapłaty była natychmiastowa.', `Reakcja ${N} na wezwanie do zapłaty była natychmiastowa.`],
    ['Prawo Wiśniewskiego do udziału w zysku nie budziło wątpliwości.', `Prawo ${N} do udziału w zysku nie budziło wątpliwości.`],
    ['Zespół Nowaka przygotował ofertę.', `Zespół ${N} przygotował ofertę.`],
    ['Choroba Nowaka uniemożliwiła mu stawiennictwo.', `Choroba ${N} uniemożliwiła mu stawiennictwo.`],
    ['IT\tTest\tNowak', `IT\tTest\t${N}`],
    ['Konflikt na linii Kowalski – Nowak trwał od lat.', `Konflikt na linii ${N} – ${N} trwał od lat.`],
    ['Kierownik linii Nowak polecił wyłączenie zasilania.', `Kierownik linii ${N} polecił wyłączenie zasilania.`],
    ['pracownik linii Gzowska, zeznała', `pracownik linii ${N}, zeznała`],
  ]);
  keep(['Odczyn Biernackiego przyspieszony.', 'Trójkąt Kocha', 'Na Moście Łazienkowskim korek.', 'Objaw Chełmońskiego ujemny.']);
});
test('b3-fix1 M11: tytuł patrona w adresie, a tytuł po nazwie miejsca zaczyna osobę', () => {
  masked([
    ['Adres: ul. dra Jana Kowalskiego 12/3, Kraków', `Adres: ${A}, ${C}`],
    ['Ulica dra Alfreda Sokołowskiego 4', A],
    ['ul. prof. dr. hab. Jana Nowaka 3', A],
    ['ul. bł. Karoliny Kózkówny 3', A],
    ['os. dra Jana Kowalskiego 4 m. 2', A],
    ['Na ul. Długiej lek. Anna Nowak udzieliła pierwszej pomocy.', `Na ul. Długiej lek. ${N} udzieliła pierwszej pomocy.`],
    ['W parku lek. Jan Kowalski reanimował poszkodowanego.', `W parku lek. ${N} reanimował poszkodowanego.`],
    [
      'Biegły ze Szpitala im. Mikołaja Kopernika lek. med. Jan Nowak zbadał powoda.',
      `Biegły ze Szpitala im. Mikołaja Kopernika lek. med. ${N} zbadał powoda.`,
    ],
    ['Kierownik placówki lek. med. Jan Kowalski', `Kierownik placówki lek. med. ${N}`],
    ['W przychodni osiedlowej lek. Anna Nowak przyjmuje', `W przychodni osiedlowej lek. ${N} przyjmuje`],
    ['Na parkingu lek. Jan Kowalski udzielił pomocy', `Na parkingu lek. ${N} udzielił pomocy`],
    ['Na placu Zamkowym dra Kowalskiego zaczepił nieznajomy.', `Na placu Zamkowym dra ${N} zaczepił nieznajomy.`],
  ]);
  keep([
    'Szpital im. lek. Jana Nowaka',
    'ulica gen. Władysława Andersa',
    'rondo Jana Pawła II',
    'Kwiaciarnia na placu Grzybowskim',
  ]);
});
test('b3-fix1: WERSALIKI po kotwicy ulicy — osoba w mianowniku i wyraz pochodny („PLACÓWKI") w masce', () => {
  masked([
    ['NA ULICY JAN KOWALSKI ZOSTAŁ POTRĄCONY.', `NA ULICY ${N} ZOSTAŁ POTRĄCONY.`],
    ['W PARKU DR JAN KOWALSKI UDZIELIŁ POMOCY.', `W PARKU DR ${N} UDZIELIŁ POMOCY.`],
    ['KIEROWNIK PLACÓWKI JOLANTA PYREK', `KIEROWNIK PLACÓWKI ${N}`],
    ['NADAWCA: SKLEP OSIEDLOWY JAN KOWALSKI', `NADAWCA: SKLEP OSIEDLOWY ${N}`],
    ['Odbiorca: FHU MOSTEK JAN NOWICKI', `Odbiorca: FHU MOSTEK ${N}`],
  ]);
  keep(['PRZY ALEI WŁADYSŁAWA SIKORSKIEGO', 'RONDO ROMANA DMOWSKIEGO']);
});
test('b3-fix1: „św." z mianownikiem to świadek także obok kościoła; wezwanie sądu to nie tytuł kościoła', () => {
  masked([
    ['Pożar kościoła widział św. Kowalski.', `Pożar kościoła widział św. ${N}.`],
    ['Mimo wezwania św. Tomasz Gzik nie stawił się.', `Mimo wezwania św. ${N} nie stawił się.`],
    ['Na wezwanie św. Kowalski stawił się na rozprawę.', `Na wezwanie św. ${N} stawił się na rozprawę.`],
    ['Na zgromadzeniu wspólników św. Wiśniewski oświadczył, że się zgadza.', `Na zgromadzeniu wspólników św. ${N} oświadczył, że się zgadza.`],
    ['Przy kaplicy św. Kowalska czekała na autobus.', `Przy kaplicy św. ${N} czekała na autobus.`],
  ]);
  keep([
    'Kościół pod wezwaniem św. Jana Chrzciciela',
    'Zgromadzenie Sióstr Miłosierdzia św. Wincentego a Paulo',
    'kościół św. Marka',
    'Parafia św. Jacka w Krakowie',
  ]);
});
test('b3-fix1 K23: „osoba"/„person" od wielkiej litery jak pełne imię i nazwisko; małe litery, gdy to osoba', () => {
  masked([
    ['{"osoba": "KOWALSKI JAN"}', `{"osoba": "${N}"}`],
    ['<osoba>Wróbel Anna</osoba>', `<osoba>${N}</osoba>`],
    ['<osoba>T. Gzik</osoba>', `<osoba>${N}</osoba>`],
    ['{"person": "van Dijk Jan"}', `{"person": "${N}"}`],
    ['{"osoba": "Kowalski J."}', `{"osoba": "${N}"}`],
    ['{"id": 7, "name": "anna"}', `{"id": 7, "name": "${N}"}`],
    ['{"name": "anna gzik"}', `{"name": "${N}"}`],
    ['{"name": "marek sowa"}', `{"name": "${N}"}`],
    ['{"osoba": "anna gzik"}', `{"osoba": "${N}"}`],
    ['{"name": "Jan van Dijk"}', `{"name": "${N}"}`],
  ]);
  keep([
    '{"name": "Kalina koralowa"}',
    '{"name": "Weronika kłosowa"}',
    '{"name": "róża pustyni"}',
    '{"person": "fizyczna"}',
    '<osoba>Prawna</osoba>',
  ]);
});
test('b3-fix1 K10: zdrobnienie-nazwisko (Kluczyk, Mieczyk) w środku zdania i po rozpoznaniu osoby w masce', () => {
  masked([
    ['Na rozprawie świadek Krzaczyk potwierdził, że Kluczyk był obecny.', `Na rozprawie świadek ${N} potwierdził, że ${N} był obecny.`],
    ['Wystawił: Tomasz Kluczyk\nOdebrał: Kluczyk', `Wystawił: ${N}\nOdebrał: ${N}`],
    ['Pozwany: Andrzej Mieczyk\nMieczyk zajmuje lokal bez tytułu prawnego.', `Pozwany: ${N}\n${N} zajmuje lokal bez tytułu prawnego.`],
    ['Kluczyk złożył wniosek o urlop.', `${N} złożył wniosek o urlop.`],
  ]);
  keep(['Kluczyk do skrzynki leży w szufladzie.', 'Chińczyk i Japończyk rozmawiali.', 'Słowniczyk pojęć znajduje się na końcu.']);
});
test('b3-fix1 K10: dopełniacz nazwisk na -ek („Placka", „Kąska") i nazwiska dwuczłonowe na -sko to osoba', () => {
  masked([
    ['Pełnomocnik Placka wniósł o oddalenie powództwa.', `Pełnomocnik ${N} wniósł o oddalenie powództwa.`],
    ['Sąd przesłuchał w charakterze strony powoda Kąska.', `Sąd przesłuchał w charakterze strony powoda ${N}.`],
    ['Wniosek złożyła Pasko-Gzowska.', `Wniosek złożyła ${N}.`],
    ['Zgodę wydała Pani Dyrektor Pasko-Gzowska.', `Zgodę wydała Pani Dyrektor ${N}.`],
  ]);
  keep(['Kłoski zboża leżały na polu.', 'Kiełbaska z grilla.', 'Kościół Ewangelicko-Augsburski', 'Parafia Rzymsko-Katolicka']);
});
test('b3-fix1 K07: numer domu przed datą — adres w masce, dzień i rok zostają; „Maja" z wielkiej litery to imię', () => {
  masked([
    ['Zdarzenie miało miejsce przy ul. Długiej 15 12 lipca 2023 r.', `Zdarzenie miało miejsce przy ${A} 12 lipca 2023 r.`],
    ['ul. Długa 5\t2024-05-12', `${A}\t2024-05-12`],
    ['ul. Polna 15 1998 r.', `${A} 1998 r.`],
    ['Zatrudniony w oddziale przy ul. Fabrycznej 3 2015–2019, następnie w centrali.', `Zatrudniony w oddziale przy ${A} 2015–2019, następnie w centrali.`],
    ['ul. Lipowa 12\tMaja Kowalska', `${A}\t${N}`],
    ['Odbiorca: Jan Kowalski, ul. Kwiatowa 7 kwietnia 2024', `Odbiorca: ${N}, ${A} kwietnia 2024`],
    ['Kowalski zamieszkały przy ul. Długiej 15 maja 2020 r. wezwany.', `${N} zamieszkały przy ${A} maja 2020 r. wezwany.`],
  ]);
  keep(['Marsz wyruszy z placu Piłsudskiego 11 listopada o godz. 12:00.', 'Walki przy ul. Okopowej 1944 r. 5 sierpnia trwały długo.']);
});
test('b3-fix1 K21: etykiety „Zamieszkanie:" i „miejscowość zamieszkania:" kotwiczą miasto, zdania ogólne bez maski', () => {
  masked([
    ['Zamieszkanie: Kraków', `Zamieszkanie: ${C}`],
    ['Zameldowanie: Wieliczka', `Zameldowanie: ${C}`],
    [
      'Wnioskodawca: Jan Kowalski, miejscowość zamieszkania: Tarnów, PESEL 85031412347.',
      `Wnioskodawca: ${N}, miejscowość zamieszkania: ${C}, PESEL [PESEL].`,
    ],
    ['Miasto zameldowania: Kraków', `Miasto zameldowania: ${C}`],
    ['gmina zameldowania: Kraków', `gmina zameldowania: ${C}`],
    ['Pod wskazanym adresem zamieszkuje Jarosław Wilk z konkubiną.', `Pod wskazanym adresem zamieszkuje ${N} z konkubiną.`],
    ['Lokal zamieszkują Jarosław i Anna Kowalscy.', `Lokal zamieszkują ${N} i ${N}.`],
    ['z Janem Kowalskim zamieszkującym w Gdańsku', `z ${N} zamieszkującym w ${C}`],
    ['Świadek mieszkający w Poznaniu, przesłuchany.', `Świadek mieszkający w ${C}, przesłuchany.`],
  ]);
  keep([
    'Program skierowany jest do osób zamieszkujących w Gdańsku.',
    'Osoby mieszkające w Krakowie mogą złożyć wniosek.',
    'Zamieszkującym w Gdańsku przysługuje ulga.',
    'Uczniowie mieszkający w Gdyni dojeżdżają autobusem.',
    'Zameldowanie w Krakowie trwa trzy dni.',
  ]);
});
test('b3-fix1 K20d: „Kazimierz Dolny" przy roli w dopełniaczu, drugim imieniu albo PESEL-u to osoba', () => {
  masked([
    ['Kazimierz Dolny (PESEL 85031412347) wnosi o', `${N} (PESEL [PESEL]) wnosi o`],
    ['Sąd zasądził od uczestnika Kazimierza Dolnego koszty.', `Sąd zasądził od uczestnika ${N} koszty.`],
    ['Pracodawca: Jan Kazimierz Dolny', `Pracodawca: ${N}`],
    ['Pan Jan Kazimierz Dolny, ul. Wesoła 1, 25-001 Kielce', `Pan ${N}, ${A}, [KOD-POCZTOWY] ${C}`],
  ]);
  keep(['Kazimierz Dolny leży nad Wisłą.', 'Wycieczka do Kazimierza Dolnego.']);
});
test('b3-fix1 K20: „im" bez kropki po nazwie szkoły czy szpitala to patron, zaimek dalej nie', () => {
  keep([
    'Szkoła Podstawowa nr 3 im Marii Konopnickiej w Lublinie',
    'Szkoła im Jana Pawła II',
    'Skierowanie do Szpitala im Mikołaja Kopernika w Łodzi',
  ]);
  masked([
    ['Pomógł im Jan Kowalski w przeprowadzce.', `Pomógł im ${N} w przeprowadzce.`],
    ['Dałem im Jana Kowalskiego za przykład.', `Dałem im ${N} za przykład.`],
  ]);
});
test('b3-fix1: pensjonat, „Stare Babice", wpis „Mazowiecka Anna", rola przed instytucją, „Pani Dyrektor Szkoły …"', () => {
  masked([
    ['nocleg w pensjonacie Maria Zakopane, ul. Kościeliska 5', `nocleg w pensjonacie Maria ${C}, ${A}`],
    ['ul. Rynek 21, 05-082 Stare Babice', `${A}, [KOD-POCZTOWY] ${C}`],
    ['Lista świadków:\nMazowiecka Anna\nNowak Jan', `Lista świadków:\n${N}\n${N}`],
    ['Lekarz Lisiecki Oddział Neurologii', `Lekarz ${N} Oddział Neurologii`],
    ['Kierowca Wąsowicz Zakład Transportu Miejskiego', `Kierowca ${N} Zakład Transportu Miejskiego`],
    ['Szanowna Pani Dyrektor Szkoły Gzowska,', `Szanowna Pani Dyrektor Szkoły ${N},`],
    ['Szanowny Pan Komendant Policji Lisiecki', `Szanowny Pan Komendant Policji ${N}`],
  ]);
  keep(['Odwiedziliśmy Biebrzański Park Narodowy.', 'Pani Minister Zdrowia']);
});
test('b3-fix1 pułapki: poprawki nie odsłaniają ani nie nadmaskowują sąsiednich przypadków', () => {
  masked([
    ['Pani Minister Zdrowia Kowalska', `Pani Minister Zdrowia ${N}`],
    ['Pani Kierownik Działu Kadr Gzowska', `Pani Kierownik Działu Kadr ${N}`],
    ['W parku dr Kowalski udzielił pomocy.', `W parku dr ${N} udzielił pomocy.`],
    ['T12. Mieszkając w Krakowie, często bywał w teatrze.', `T12. Mieszkając w ${C}, często bywał w teatrze.`],
    // „zamieszkał-/zameldowan-" po rzeczowniku zbiorowym jak przed partią b3
    ['Dzieci zameldowane w Poznaniu.', `Dzieci zameldowane w ${C}.`],
    ['Osoba zamieszkująca w Gdańsku złożyła wniosek.', `Osoba zamieszkująca w ${C} złożyła wniosek.`],
    ['86-170 Nowe Tel. 52 333 44 55', '[KOD-POCZTOWY] [MIEJSCOWOŚĆ] Tel. [TELEFON]'],
    ['48-210 Biała Polska', '[KOD-POCZTOWY] [MIEJSCOWOŚĆ] Polska'],
    ['86-170 Nowe\t\tWarszawa', '[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\t\tWarszawa'],
    ['{"name": "nowak anna"}', `{"name": "${N}"}`],
  ]);
  keep([
    'Pani Kierownik Działu Kadr',
    'Chłopczyk bawił się w piaskownicy.',
    'Kaska ochronna jest obowiązkowa.',
    '<Name>pasta Barbara</Name>',
    '{"person": "Osoba Fizyczna"}',
    'Parafia św. Stanisława Kostki',
    'PLAC MARII KONOPNICKIEJ',
    'ALEJA STANISŁAWA KONARSKIEGO',
  ]);
});
test('b3-fix1: imię w dopełniaczu to patron, imię w mianowniku za nazwą ulicy to osoba', () => {
  keep([
    'Szpital im. dr Anny Nowak w Lublinie',
    'Szkoła im. prof. Haliny Nowak',
    'Szpital im. dra Aleksandra Kowalskiego',
    'Szpital im. dra Franciszka Raszei',
    'przy ulicy Emilii Plater',
    'ul. Marszałka Józefa Piłsudskiego',
    'ul. Królowej Jadwigi',
    'przy alei Jana Pawła II',
    'przy uliczce Jana Kowalskiego',
    'Kwiaciarnia na placu Grzybowskim',
  ]);
  masked([
    ['W parku lek. Aleksandra Nowak udzieliła pomocy.', `W parku lek. ${N} udzieliła pomocy.`],
    ['NA ULICY ALEKSANDRA NOWAK ZOSTAŁA POTRĄCONA.', `NA ULICY ${N} ZOSTAŁA POTRĄCONA.`],
    ['Na ulicy Jan Kowalski zasłabł.', `Na ulicy ${N} zasłabł.`],
    ['W parku Anna Nowak spacerowała z psem.', `W parku ${N} spacerowała z psem.`],
    ['Na skwerze Jan Kowalski karmił gołębie.', `Na skwerze ${N} karmił gołębie.`],
    ['Na ul. Długiej Jan Kowalski zasłabł.', `Na ul. Długiej ${N} zasłabł.`],
    ['W uliczce Jan Kowalski zaparkował.', `W uliczce ${N} zaparkował.`],
    ['Pomogłem im. Dr Jan Kowalski przyszedł później.', `Pomogłem im. Dr ${N} przyszedł później.`],
    ['na moście Kowalski potrącił pieszego', `na moście ${N} potrącił pieszego`],
  ]);
});
test('b3-fix1: dzień przed miesiącem — etykieta osoby, „Maja" i wielka litera miesiąca', () => {
  keep([
    'Miejsce: Warszawa, plac Piłsudskiego 11 listopada 2024 r.',
    'Termin: Poniedziałek, ul. Polna 3 maja',
    'Obchody na placu Piłsudskiego 11 Listopada.',
    'Uroczystość przy ul. Mickiewicza 3 Maja o godz. 12.',
  ]);
  masked([
    ['Odbiorca: Kowalski Jan, ul. Kwiatowa 7 kwietnia 2024', `Odbiorca: ${N}, ${A} kwietnia 2024`],
    ['ul. Lipowa 12 MAJA KOWALSKA', `${A} ${N}`],
  ]);
});
test('b3-fix1: pole „osoba" z jednym wyrazem, pensjonat, złożenia „Polsko-…", marker w liczbie pojedynczej', () => {
  keep([
    '<osoba>Pracownik</osoba>',
    '{"osoba": "Klient"}',
    '{"person": "Admin"}',
    '<osoba>Wnioskodawca</osoba>',
    'Polsko-Szwedzka Izba Gospodarcza',
    'Polsko-Kanadyjska Rada',
    'Mieszkańcom mieszkającym w Gdyni przysługuje ulga.',
  ]);
  masked([
    ['<osoba>Kowalski</osoba>', `<osoba>${N}</osoba>`],
    ['<osoba>Wróbel</osoba>', `<osoba>${N}</osoba>`],
    ['Pracownik w hotelu Jan Kalisz, ul. Długa 5', `Pracownik w hotelu ${N}, ${A}`],
    ['w willi Zofia Zakopane, ul. Kościeliska 7', `w willi Zofia ${C}, ${A}`],
    ['Wniosek złożyła Dacko-Brzęczyk.', `Wniosek złożyła ${N}.`],
    ['Mieszkająca w Krakowie powódka wniosła pozew.', `Mieszkająca w ${C} powódka wniosła pozew.`],
    ['Na rzecz osoby zamieszkującej w Gdańsku przyznano zasiłek.', `Na rzecz osoby zamieszkującej w ${C} przyznano zasiłek.`],
  ]);
});
test('b3-fix2: człon nazwy po „Nowe/Biała" tylko na końcu pola — imię, nazwisko, instytucja i etykieta zostają poza maską miasta', () => {
  masked([
    ['ul. Polna 3, 86-170 Nowe Anna Gzik', `${A}, [KOD-POCZTOWY] ${C} ${N}`],
    ['48-210 Biała Anna Gzik', `[KOD-POCZTOWY] ${C} ${N}`],
    ['86-170 Nowe Damian Fic', `[KOD-POCZTOWY] ${C} ${N}`],
    ['86-170 Nowe Kowalska Anna', `[KOD-POCZTOWY] ${C} ${N}`],
    ['86-170 Nowe Sąd Rejonowy', `[KOD-POCZTOWY] ${C} Sąd Rejonowy`],
    ['86-170 Nowe Kontakt: 600 100 200', `[KOD-POCZTOWY] ${C} Kontakt: [TELEFON]`],
    ['86-170 Nowe Godziny otwarcia: 8-16', `[KOD-POCZTOWY] ${C} Godziny otwarcia: 8-16`],
    ['48-210 Biała Faktura VAT nr 12/2026', `[KOD-POCZTOWY] ${C} Faktura VAT nr 12/2026`],
    ['77-330 Czarne Konto: PKO BP', `[KOD-POCZTOWY] ${C} Konto: PKO BP`],
    // pułapki: człon nazwy dalej w masce, także w polu JSON/XML, przed adnotacją TERYT i przed osobą
    ['ul. Rynek 21, 05-082 Stare Babice', `${A}, [KOD-POCZTOWY] ${C}`],
    ['05-500 Nowa Iwiczna, ul. Polna 3', `[KOD-POCZTOWY] ${C}, ${A}`],
    ['05-082 Stare Babice woj. mazowieckie', `[KOD-POCZTOWY] ${C} woj. mazowieckie`],
    ['{"adres":"ul. Lipowa 3, 05-082 Stare Babice","kod":"05-082"}', `{"adres":"${A}, [KOD-POCZTOWY] ${C}","kod":"[KOD-POCZTOWY]"}`],
    ['<AdresL2>05-082 Stare Babice</AdresL2>', `<AdresL2>[KOD-POCZTOWY] ${C}</AdresL2>`],
    ['ul. Rynek 21, 05-082 Stare Babice (gmina wiejska)', `${A}, [KOD-POCZTOWY] ${C} (gmina wiejska)`],
    ['62-080 Nowa Wieś Tarnowska', `[KOD-POCZTOWY] ${C}`],
    ['05-082 Stare Babice Kowalski Jan', `[KOD-POCZTOWY] ${C} ${N}`],
    ['86-170 Nowe Tel. 52 333 44 55', `[KOD-POCZTOWY] ${C} Tel. [TELEFON]`],
    ['48-210 Biała Polska', `[KOD-POCZTOWY] ${C} Polska`],
  ]);
});
test('b3-fix2: marker zamieszkania w zdaniu ogólnym (ogłoszenie, uchwała, poradnik, statystyka) — miasto jawne', () => {
  keep([
    'Osoba mieszkająca w Krakowie może złożyć wniosek.',
    'Każdy mieszkający w Poznaniu może skorzystać z programu.',
    'Rodzina mieszkająca w Lublinie otrzyma bon.',
    'Zamieszkuje w Krakowie ok. 800 tys. osób.',
    'Mieszkając w Krakowie, można korzystać z karty miejskiej.',
    'Mieszkając w Gdańsku, warto mieć kartę mieszkańca.',
    'Pracownikom zamieszkującym w Gdańsku przysługuje dodatek.',
    'Pacjentom mieszkającym w Gdańsku przysługuje transport.',
    'Najemcom zamieszkującym w Gdańsku przysługuje zniżka.',
    'Ukraińcy mieszkający w Lublinie zorganizowali zbiórkę.',
    'Pracownicy mieszkający w Gdyni mogą dojeżdżać pociągiem.',
    'Turyści mieszkający w Zakopanem skarżą się na ceny.',
    'Ci, którzy mieszkają w Krakowie, mogą odebrać kartę.',
    'Mieszkańcom mieszkającym w Gdyni przysługuje ulga.',
  ]);
  // pułapki: konkretna osoba (czas przeszły, strona postępowania, nazwisko) dalej w masce
  masked([
    ['Osoba zamieszkująca w Gdańsku złożyła wniosek.', `Osoba zamieszkująca w ${C} złożyła wniosek.`],
    ['Rodzina mieszkająca w Lublinie zgłosiła się do MOPS.', `Rodzina mieszkająca w ${C} zgłosiła się do MOPS.`],
    ['T12. Mieszkając w Krakowie, często bywał w teatrze.', `T12. Mieszkając w ${C}, często bywał w teatrze.`],
    ['Pozwany, mieszkając w Krakowie, nie mógł stawić się.', `Pozwany, mieszkając w ${C}, nie mógł stawić się.`],
    ['Pozwani mieszkający w Krakowie wnieśli sprzeciw.', `Pozwani mieszkający w ${C} wnieśli sprzeciw.`],
    ['Powodowie zamieszkujący w Gdańsku wnieśli pozew.', `Powodowie zamieszkujący w ${C} wnieśli pozew.`],
    ['Zamieszkuje w Krakowie od 2015 r.', `Zamieszkuje w ${C} od 2015 r.`],
    ['Wnioskodawca mieszkający w Krakowie może odebrać decyzję.', `Wnioskodawca mieszkający w ${C} może odebrać decyzję.`],
  ]);
});
test('b3-fix2: etykieta „Miejsce/Miejscowość/Gmina zamieszkania" bez dwukropka podaje miasto, także imię-toponim', () => {
  masked([
    ['Miejsce zamieszkania\tJarosław', `Miejsce zamieszkania\t${C}`],
    ['Miejsce urodzenia Jarosław', `Miejsce urodzenia ${C}`],
    ['Miejsce pobytu\tJarosław', `Miejsce pobytu\t${C}`],
    ['Miejscowość zamieszkania\tKazimierz Dolny', `Miejscowość zamieszkania\t${C}`],
    ['Gmina zamieszkania Kazimierz Dolny', `Gmina zamieszkania ${C}`],
    // pułapka: po czasowniku imię dalej zaczyna podmiot
    ['Pod wskazanym adresem zamieszkuje Jarosław Wilk z konkubiną.', `Pod wskazanym adresem zamieszkuje ${N} z konkubiną.`],
  ]);
});
test('b3-fix2: jeden wyraz pod „osoba"/„person" to osoba, chyba że rola lub kategoria; tytuł i inicjał nie wyłączają maski', () => {
  masked([
    ['{"osoba": "Gzik"}', `{"osoba": "${N}"}`],
    ['<person>Gzik</person>', `<person>${N}</person>`],
    ['{"person": "Smith"}', `{"person": "${N}"}`],
    ['{"person": "dr Gzik"}', `{"person": "${N}"}`],
    ['<osoba>lek. Gzik</osoba>', `<osoba>${N}</osoba>`],
    ['{"osoba": "GZIK"}', `{"osoba": "${N}"}`],
    ['{"person": "Fic-Gzik"}', `{"person": "${N}"}`],
    ['{"osoba": "gzik"}', `{"osoba": "${N}"}`],
    ['{"klient": {"osoba": "Bednarz", "telefon": "601 234 567"}}', `{"klient": {"osoba": "${N}", "telefon": "[TELEFON]"}}`],
    ['{"name": "j. kowalski"}', `{"name": "${N}"}`],
    ['{"name": "dr kowalski"}', `{"name": "${N}"}`],
    ['<name>a. nowak</name>', `<name>${N}</name>`],
    ['{"name": "maja gzik"}', `{"name": "${N}"}`],
    ['{"name": "wiktoria kos"}', `{"name": "${N}"}`],
    ['{"name": "kasia z księgowości"}', `{"name": "${N}"}`],
  ]);
  expect(redactPII('{"osoba": "Gzik"}', { pseudonyms: true }).redacted).toBe('{"osoba": "[OSOBA-A]"}');
  keep([
    '<osoba>Pracownik</osoba>',
    '{"osoba": "Klient"}',
    '{"person": "Admin"}',
    '<osoba>Wnioskodawca</osoba>',
    '<osoba>Prawna</osoba>',
    '{"person": "fizyczna"}',
    '{"person": "Osoba Fizyczna"}',
    '{"osoba": "Tak"}',
    '{"osoba": "Matka"}',
    '{"name": "róża pustyni"}',
    '{"name": "kalina koralowa"}',
    '{"name": "pola lawendy"}',
    '{"name":"kalina"}',
    '<Name>pasta Barbara</Name>',
  ]);
});
test('b3-fix2: po „św." biernik imienia, inicjał i osoba za patronem w mianowniku to osoba', () => {
  masked([
    ['W kościele przesłuchano św. Annę Gzik.', `W kościele przesłuchano św. ${N}.`],
    ['W kościele przesłuchano św. J. Kowalskiego.', `W kościele przesłuchano św. ${N}.`],
    ['W sprawie kradzieży z kościoła przesłuchano św. Annę Gzowską.', `W sprawie kradzieży z kościoła przesłuchano św. ${N}.`],
    ['W kościele św. Anny Jan Bednarz zagra koncert kolęd.', `W kościele św. Anny ${N} zagra koncert kolęd.`],
    ['Organista parafii św. Józefa Marek Sikora zaprasza chętnych do chóru.', `Organista parafii św. Józefa ${N} zaprasza chętnych do chóru.`],
    ['W kaplicy św. Rocha Teresa Wróbel prowadzi Koło Różańcowe.', `W kaplicy św. Rocha ${N} prowadzi Koło Różańcowe.`],
    ['W parafii bł. Karoliny Anna Gzik prowadzi chór.', `W parafii bł. Karoliny ${N} prowadzi chór.`],
    ['W parafii pw. św. Jakuba Anna Gzik prowadzi scholę.', `W parafii pw. św. Jakuba ${N} prowadzi scholę.`],
    ['Szkoła im. Marii Konopnickiej Anna Nowak dyrektor', `Szkoła im. Marii Konopnickiej ${N} dyrektor`],
  ]);
  expect(redactPII('W kościele św. Barbary Anna Gzik i Marek Gzik wezmą ślub.', { pseudonyms: true }).redacted).toBe(
    'W kościele św. Barbary [OSOBA-A] i [OSOBA-A] wezmą ślub.',
  );
  // pułapki: patron w dopełniaczu zostaje
  keep([
    'Kościół św. Piotra Apostoła',
    'Parafia św. Stanisława Kostki',
    'Parafia pw. św. Jana Pawła II',
    'Parafia św. Maksymiliana Kolbego w Krakowie',
    'W kościele św. Anny odbył się koncert.',
    'Kościół pod wezwaniem św. Jana Chrzciciela',
    'ul. Marszałka Józefa Piłsudskiego',
  ]);
});
test('b3-fix2: zdrobnienie-nazwisko (Kluczyk, Mieczyk) jest rzeczownikiem tylko przed przyimkiem albo przymiotnikiem', () => {
  masked([
    ['Mieczyk nie stawił się na rozprawę.', `${N} nie stawił się na rozprawę.`],
    ['Kluczyk oświadcza, że zapłaci.', `${N} oświadcza, że zapłaci.`],
    ['Mieczyk wnosi o oddalenie powództwa.', `${N} wnosi o oddalenie powództwa.`],
    ['Kluczyk także złożył wniosek.', `${N} także złożył wniosek.`],
    ['Krzaczyk, wezwany prawidłowo, nie stawił się.', `${N}, wezwany prawidłowo, nie stawił się.`],
    ['Kluczyk prosi o dostęp.', `${N} prosi o dostęp.`],
    ['Krzaczyk\nKierownik działu IT', `${N}\nKierownik działu IT`],
    ['Badanie wykonał lek. Kluczyk.', `Badanie wykonał lek. ${N}.`],
    ['Konsultacja: dr n. med. Krzaczyk', `Konsultacja: dr n. med. ${N}`],
    ['Zlecenie wystawił inż. Kluczyk.', `Zlecenie wystawił inż. ${N}.`],
    ['Kluczyk (magazynier) odebrał towar.', `${N} (magazynier) odebrał towar.`],
    ['Z poważaniem\nKluczyk', `Z poważaniem\n${N}`],
    ['Krzaczyk, ur. 12.03.1980 r., zatrudniony od 2010 r.', `${N}, ur. [DATA-URODZENIA] r., zatrudniony od 2010 r.`],
    ['Kluczyk – magazynier, Nowak – kierowca', `${N} – magazynier, ${N} – kierowca`],
  ]);
  keep([
    'Kluczyk do skrzynki leży w szufladzie.',
    'Kluczyk zapasowy jest w sejfie.',
    'Mieczyk ogrodowy kwitnie latem.',
    'Kluczyk od szafki zginął.',
    'Chińczyk i Japończyk rozmawiali.',
    'Słowniczyk pojęć znajduje się na końcu.',
  ]);
});
test('b3-fix2: przymiotnik ze stoplisty z mocną kotwicą osoby to nazwisko w szyku „Nazwisko Imię"', () => {
  masked([
    ['Strażacki Jan, ur. 12.03.1980 r.', `${N}, ur. [DATA-URODZENIA] r.`],
    ['Wnioskodawca: Białowieski Jan', `Wnioskodawca: ${N}`],
    ['Wnioskodawca: Mazowiecki Jan', `Wnioskodawca: ${N}`],
    ['1. Poleski Jan\n2. Nowak Anna', `1. ${N}\n2. ${N}`],
    ['Pan Poselski złożył wniosek.', `Pan ${N} złożył wniosek.`],
    ['Pan Pielęgniarski przyszedł.', `Pan ${N} przyszedł.`],
    ['Mazowiecka Maja\nJan Kowalski', `${N}\n${N}`],
    ['Poznańska Wiktoria\nJan Kowalski', `${N}\n${N}`],
    ['Gdańska Pola\nAnna Nowak', `${N}\n${N}`],
  ]);
  // pułapki: nazwa z imieniem-rzeczownikiem, urząd po roli, przymiotnik w nazwie i „Pani Dziecka"
  masked([['Olimpijska Nadzieja\nRzymska Diana\nWielka Nadzieja', `Olimpijska Nadzieja\n${N}\nWielka Nadzieja`]]);
  keep([
    'Pan Wojewoda Mazowiecki wydał decyzję.',
    'Pan Wojewoda Kujawsko-Pomorski podpisał.',
    'Czy u Pani Dziecka występują objawy?',
    'Poselski projekt ustawy trafił do Sejmu.',
    'Opieka Pielęgniarska w domu chorego.',
    'Polski Związek Wędkarski',
  ]);
});
test('b3-fix2: tabulator to granica komórki — przysłówek, pora czy głowa nazwy w sąsiedniej kolumnie nie odsłania nazwiska', () => {
  masked([
    ['Tak\tKaczyński\tUrząd Miasta', `Tak\t${N}\tUrząd Miasta`],
    ['Od\tLisiecki\tUrząd Skarbowy', `Od\t${N}\tUrząd Skarbowy`],
    ['Rano\tKaczyński\tOddział Chirurgii', `Rano\t${N}\tOddział Chirurgii`],
    ['2024-05-12\tNoc\tLisiecki\tSOR', `2024-05-12\tNoc\t${N}\tSOR`],
    ['Pokój\tSiedlecki', `Pokój\t${N}`],
    ['Brama\tWąsowicz', `Brama\t${N}`],
    ['Dzień Sosnowski', `Dzień ${N}`],
    ['Tydzień Gzowski – urlop', `Tydzień ${N} – urlop`],
    // przymiotnik nieuzgodniony z rodzajem głowy nazwy nie jest jej członem
    ['Noc Brzozowski spędził w policyjnej celi.', `Noc ${N} spędził w policyjnej celi.`],
  ]);
  keep([
    'Kościół Mariacki w Krakowie pochodzi z XIV wieku.',
    'Noc Świętojańska to najkrótsza noc roku.',
    'Brama Floriańska',
    'Kanał Sueski',
    'Cmentarz Rakowicki',
    'Odwiedziliśmy Biebrzański Park Narodowy.',
    'Dzień Papieski',
  ]);
});
test('b3-fix2: „im" bez kropki po placówce na początku komórki, wartości JSON i wiersza wykazu to patron', () => {
  keep([
    'Wykaz:\nSzpital im Mikołaja Kopernika',
    'Lp.;Nazwa szkoły\n1;Szkoła Podstawowa im Marii Konopnickiej',
    '{"nazwa": "Szkoła Podstawowa im Marii Konopnickiej"}',
    '"Gimnazjum im Jana Pawła II";"Lublin"',
    'Placówki:\nLiceum im Jana Zamoyskiego',
    'Hospicjum im Jana Pawła II w Katowicach',
    'Przychodnia im Józefa Strusia',
    'Dom Pomocy Społecznej im Jana Pawła II',
    'Klinika im Mikołaja Kopernika',
    'Sanatorium im Józefa Piłsudskiego',
  ]);
  masked([
    ['Pomógł im Jan Kowalski w przeprowadzce.', `Pomógł im ${N} w przeprowadzce.`],
    ['Powiedziałem im:\nJan Kowalski przyjdzie jutro.', `Powiedziałem im:\n${N} przyjdzie jutro.`],
  ]);
});
test('b3-fix2: po głowie eponimu wyłącza nazwisko tylko znany eponim — pacjent i pracownik w dopełniaczu w masce', () => {
  masked([
    ['Poszkodowany wykonywał pracę na polecenie mistrza linii Kowalskiego.', `Poszkodowany wykonywał pracę na polecenie mistrza linii ${N}.`],
    ['Wypadek zgłosił brygadziście linii Nowakowi.', `Wypadek zgłosił brygadziście linii ${N}.`],
    ['Operatorzy Linii Nowaka zgłosili awarię.', `Operatorzy Linii ${N} zgłosili awarię.`],
    ['Objawy Kowalskiej ustąpiły po leczeniu.', `Objawy ${N} ustąpiły po leczeniu.`],
    ['Objawy Nowaka nasiliły się w nocy.', `Objawy ${N} nasiliły się w nocy.`],
    ['Odruch Kowalskiej prawidłowy.', `Odruch ${N} prawidłowy.`],
    ['Prątki Wąsowicza okazały się wrażliwe na leki.', `Prątki ${N} okazały się wrażliwe na leki.`],
    ['Szybki odruch Kowalskiego uratował życie dziecka.', `Szybki odruch ${N} uratował życie dziecka.`],
    ['Stwierdzono, że uprząż Nowaka była zużyta.', `Stwierdzono, że uprząż ${N} była zużyta.`],
  ]);
  expect(
    redactPII('Pacjent Tadeusz Nowacki trafił na SOR. Objawy Nowackiego nasiliły się w nocy.', { pseudonyms: true }).redacted,
  ).toBe('Pacjent [OSOBA-A] trafił na SOR. Objawy [OSOBA-A] nasiliły się w nocy.');
  keep([
    'Odruch Babińskiego dodatni.',
    'Prątek Kocha w posiewie.',
    'Założono uprząż Pawlika.',
    'Objaw Babińskiego ujemny.\nObjaw Brudzińskiego ujemny.',
    'Odczyn Biernackiego przyspieszony.',
    'Cięcie wzdłuż linii Langera.',
    'Stwierdzono dystrofię Fuchsa.',
    'Objaw Chełmońskiego ujemny.',
    'Korek na moście Łazienkowskim od rana.',
  ]);
});
test('b3-fix2: „Pan/Pani + rola + urząd" — nazwa placówki w dopełniaczu i miasto po „Miasta" nie są nazwiskiem', () => {
  keep([
    'Szanowna Pani Dyrektor Szpitala Grochowskiego,',
    'Szanowny Pan Dyrektor Szpitala Bielańskiego',
    'Szanowna Pani Dyrektor Szpitala Narutowicza,',
    'Pan Burmistrz Miasta Turek przekazał pismo.',
  ]);
  masked([
    ['Szanowna Pani Dyrektor Szkoły Gzowska,', `Szanowna Pani Dyrektor Szkoły ${N},`],
    ['Pismo do Pani Dyrektor Szkoły Kowalskiej', `Pismo do Pani Dyrektor Szkoły ${N}`],
    ['Pismo Pana Dyrektora Szpitala Kowalskiego', `Pismo Pana Dyrektora Szpitala ${N}`],
    ['Pani Minister Zdrowia Kowalska', `Pani Minister Zdrowia ${N}`],
  ]);
});

// ── Audyt, partia b4: wyciek fragmentu (prefiks telefonu, PESEL z odstępami, domknięcia osób, miasta, konto) ──
const T = '[TELEFON]';
test('K13: prefiks kraju 0048, (48), (+48), 48 bez separatora i zero międzymiastowe — numer w całości', () => {
  masked([
    ['tel.: 0048 12 634 55 21\ntel. (48) 61 852 33 49', `tel.: ${T}\ntel. ${T}`],
    ['tel. 22 501 23 45, 0048 22 501 23 46', `tel. ${T}, ${T}`],
    ['Kontakt: 0048 22 501 23 45', `Kontakt: ${T}`],
    ['tel. 0048 (61) 852 33 49', `tel. ${T}`],
    ['tel./fax (0048) 61 852 33 49', `tel./fax ${T}`],
    ['nr tel. 0048 61-852-33-49.', `nr tel. ${T}.`],
    ['kontakt 00 48 12 634 55 21', `kontakt ${T}`],
    ['tel. 48512345678', `tel. ${T}`],
    ['tel. 512345678, 48601234567', `tel. ${T}, ${T}`],
    ['tel. 4822 123 45 67', `tel. ${T}`],
    ['T: +48 (0)22 395 41 00', `T: ${T}`],
    ['Tel.: +48 (0) 22 395 41 00', `Tel.: ${T}`],
    ['T: 0048 (0)22 395 41 00', `T: ${T}`],
    ['Tel. +48 (0)22 395 41 00, +48 (0)22 395 41 01', `Tel. ${T}, ${T}`],
    ['+48 (0)512 345 678', T],
    ['tel. (0-61) 852 33 44\ntel./fax (061) 852 33 45', `tel. ${T}\ntel./fax ${T}`],
    ['tel. 600 100 200, (0-22) 501 23 45', `tel. ${T}, ${T}`],
  ]);
});
test('K13: nawias przed prefiksem należy do numeru, a „nr" przed „+48" nie wyłącza maski', () => {
  masked([
    ['(+48) 512 345 678 to mój nowy', `${T} to mój nowy`],
    ['tel. (+48) 512 345 678', `tel. ${T}`],
    ['(0048) 512 345 678 x', `${T} x`],
    ['(+48 22) 654 32 10', T],
    ['( +48 ) 512 345 678', T],
    ['(+48) 512 345 678, (+48) 600 100 200', `${T}, ${T}`],
    ['na nr (+48) 512 345 678.', `na nr ${T}.`],
    ['Proszę dzwonić pod nr +48 22 501 23 45.', `Proszę dzwonić pod nr ${T}.`],
    ['pod nr +48501234567.', `pod nr ${T}.`],
    ['tel. nr +48 22 501 23 45', `tel. nr ${T}`],
    // numer domknięty w nawiasie — nawias zostaje
    ['Proszę dzwonić (+48 512 345 678).', `Proszę dzwonić (${T}).`],
  ]);
});
test('K13 pułapki: kierunkowy Radomia, zła długość, „00" po „nr", obce prefiksy i kwoty bez zmian', () => {
  masked([
    ['tel. (48) 362 12 34', `tel. ${T}`],
    ['tel. 48 362 12 34', `tel. ${T}`],
  ]);
  keep([
    'Zamówienie nr 0048512345678 zostało wysłane.',
    'pod nr 0048 22 501 23 45.',
    'Faktura nr 48512345678',
    'kontakt z 48 osobami',
    'tel. 4851234567',
    'tel. 485123456789',
    'tel. 0048 512 345',
    'faks 0048',
    'Biuro w Berlinie: +49 (0)30 1234 5678',
    'London office: +44 (0)20 7946 0958',
    'Wynik kwartalny: +48 (0) mln zł wobec 2023 r.',
    'Kwota (48) 512 345 678 zł',
    'Kod ewidencyjny +48 (0)22 395 41 001 w rejestrze.',
    'Kontakt: 48 osób, koszt 600 100 200 zł.',
    'Kontakt: (48) 12 34 56',
    'Kierunkowy Polski to (+48).',
    'Zapłacono 512 345 678 zł (+48 zł prowizji).',
    'Przelew BLIK 48600123456',
    'Kontakt telefoniczny 12.10.2026 9',
    'Kontakt 01.10.2026 10:30',
    '(061) 852 33 45',
  ]);
});
test('K30: PESEL, NIP i REGON z etykietą i odstępami między cyframi — numer w całości', () => {
  masked([
    ['PESEL: 851 103 142 83', 'PESEL: [PESEL]'],
    ['Numer PESEL: 85 110 314 283', 'Numer PESEL: [PESEL]'],
    ['PESEL: 851-103-142-83', 'PESEL: [PESEL]'],
    ['PESEL: 851103 14283', 'PESEL: [PESEL]'],
    ['PESEL 8511 0314 283', 'PESEL [PESEL]'],
    ['PESEL: 8 5 1 1 0 3 1 4 2 8 3', 'PESEL: [PESEL]'],
    ['PESEL: |8|5|1|1|0|3|1|4|2|8|3|', 'PESEL: |[PESEL]|'],
    ['Jan Kowalski, PESEL 851103 14283', `${N}, PESEL [PESEL]`],
    // grupy z literówką w sumie — silna etykieta wygrywa jak przy zapisie ciągiem
    ['PESEL: 851 103 142 84', 'PESEL: [PESEL]'],
    ['NIP: 5 2 6 0 2 5 0 2 7 4', 'NIP: [NIP]'],
    ['NIP: 5260 2502 74', 'NIP: [NIP]'],
    ['REGON: 0 1 2 3 4 5 6 7 5', 'REGON: [REGON]'],
    ['REGON 012-345-675', 'REGON [REGON]'],
  ]);
});
test('K30 pułapki: bez etykiety, wzór z instrukcji, zła długość i liczba po etykiecie bez zmian', () => {
  masked([
    ['Jan Kowalski 501 120 345 43', `${N} ${T} 43`],
    ['PESEL: 85110314283 12 szt.', 'PESEL: [PESEL] 12 szt.'],
    ['PESEL lub NIP 123 456 32 18', 'PESEL lub NIP [NIP]'],
  ]);
  keep([
    'Faktura nr 851 103 142 83',
    'Rejestr PESEL obejmuje 38 411 148 osób (stan na 2023 r.).',
    'Tabela 3: 8 5 1 1 0 3 1 4 2 8 3',
    'Kod partii 851103 14283 z dnia 03.11.2025.',
    'Numer PESEL zmieniono 2 razy, w 2019 i 2021 r.',
    'Pole PESEL: 1 2 3 4 5 6 7 8 9 0 1 (wzór z instrukcji)',
    'Wnioskodawca nie posiada numeru PESEL, nr sprawy 123 456 78 90 1.',
    'Nr PESEL 851103 1428 (brakuje cyfry)',
    'REGON 9 cyfr: 1 2 3 4 5 6 7 8 9',
  ]);
});
test('K33: „Nazwisko, Imię" jako komórka rekordu i drugie imię za maską — osoba w całości', () => {
  masked([
    ['"Kowalski, Jan","85031412347"\nNazwisko i imię: Kowalski, Jan', `"${N}","[PESEL]"\nNazwisko i imię: ${N}`],
    ['1. Nowak, Anna\n2. Wiśniewski, Piotr', `1. ${N}\n2. ${N}`],
    ['Kowalski,Jan;85031412347', `${N};[PESEL]`],
    ['<osoba>Kowalski, Jan</osoba>', `<osoba>${N}</osoba>`],
    ['{"name": "Kowalski, Jan"}', `{"name": "${N}"}`],
    ['Kowalski, Jan Maria', N],
    ['To: Grabowski, Rafał <rafal.grabowski@bud-pol.com.pl>\nZgłaszający: Kowalski, Jan', `To: ${N} <[EMAIL]>\nZgłaszający: ${N}`],
    ['Lista obecności:\nKowalski, Jan\nWiśniewska, Ewa\nNowak, Anna', `Lista obecności:\n${N}\n${N}\n${N}`],
    ['From: "Lis, Jakub" <j.lis@firma.pl>', `From: "${N}" <[EMAIL]>`],
    ['Do: Wiśniewska, Ewa; Lis, Jakub; Zając, Piotr', `Do: ${N}; ${N}; ${N}`],
    ['Kowalska Anna Maria, PESEL 78041212346', `${N}, PESEL [PESEL]`],
    ['Nowak Jan Piotr', N],
    ['Pozwany Kowalski Jan Paweł wniósł apelację.', `Pozwany ${N} wniósł apelację.`],
    ['Lista obecności:\nKowalska Anna Maria\nNowak Jan Piotr\nWiśniewski Tomasz', `Lista obecności:\n${N}\n${N}\n${N}`],
    ['pozew Kowalskiej Anny Marii', `pozew ${N}`],
  ]);
  // pseudonimy: imię po przecinku należy do tej samej osoby, nie dostaje osobnej litery
  masked([['Do: Wiśniewska, Ewa; Lis, Jakub', 'Do: [OSOBA-A]; [OSOBA-B]']], { pseudonyms: true });
});
test('K33 pułapki: proza z przecinkiem, nazwy placówek, miesiące, adresaci-działy i kolumny CSV bez zmian', () => {
  masked([
    ['Rozmawiałem z Kowalskim, Marek też był.', `Rozmawiałem z ${N}, Marek też był.`],
    ['Spotkałem Kowalskiego, Jan był chory.', `Spotkałem ${N}, Jan był chory.`],
    ['Byli tam Kowalski, Jan i Anna.', `Byli tam ${N}, Jan i Anna.`],
    ['z Kowalskim, Janem i Anną', `z ${N}, Janem i Anną`],
    ['Jan Kowalski, Maria i Zofia przyszły później.', `${N}, Maria i Zofia przyszły później.`],
    ['Jan Kowalski Lech Poznań', `${N} Lech Poznań`],
    // b7: ulica z patronem i numerem tuż za osobą to jej adres — osobna maska, osoba nie wchłania ulicy
    ['Anna Kowalska Jana Pawła II 5', `${N} [ADRES]`],
    ['Kowalski Jan Maja 2024', `${N} Maja 2024`],
    ['1, Kowalski, Jan, 85031412347', `1, ${N}, Jan, [PESEL]`],
    ['Kowalski,Jan,512345678,34', `${N},Jan,[TELEFON],34`],
  ]);
  keep([
    'Warszawa, Marki, Ząbki',
    'Kraków, Maja 3',
    'Kraków, Maj 2024',
    'Nowy Sącz, Jan Paweł II',
    'Wojewoda Mazowiecki, Adam przyjął delegację.',
    'Do: Anna, Marek',
    'To: Marketing, Ewa',
    'Do: Sekretariat, Ewa',
    'Od: Dział Kadr, Ewa',
    'Do: Urząd Skarbowy, Krystyna',
    'Szpital Bielański, Marta',
    'Teatr Słowackiego, Juliusz',
    'Hotel: Bristol, Wiktoria',
    'Nazwa: Bank Śląski, Marek',
    'Kwiaty: Kalina, Róża',
    'Wysłano: Środa, Maja 2025',
    'Papież Jan Paweł II odwiedził Polskę.',
    'Szkoła im. Marii Konopnickiej w Warszawie',
  ]);
});
test('K34: zdrobnienie spoza słownika imion przed potwierdzonym nazwiskiem — osoba w całości', () => {
  masked([
    ['Kuba Nowak, Ola Nowak', `${N}, ${N}`],
    ['Iza Nowak, Ela Kowalska, Ula Wiśniewska, Ala Nowak', `${N}, ${N}, ${N}, ${N}`],
    ['[12:10] Kuba Nowak: siema', `[12:10] ${N}: siema`],
    ['Napisał Kuba Kowalski.', `Napisał ${N}.`],
    ['Kuba Nowak-Lis odpisał.', `${N} odpisał.`],
    ['Jasiek Wójcik, Mati Kaczmarek, Maks Zieliński', `${N}, ${N}, ${N}`],
    ['Aga Woźniak i Kaja Jankowska', `${N} i ${N}`],
  ]);
  masked([['Kuba Nowak napisał, a potem Nowak zadzwonił.', '[OSOBA-A] napisał, a potem [OSOBA-A] zadzwonił.']], { pseudonyms: true });
});
test('K34 pułapki: kraj, drink, skrót „Maks.", homograf bez kotwicy i przymiotnik odmiejscowy bez zmian', () => {
  masked([
    ['Na Kubie Nowak spędził urlop.', `Na Kubie ${N} spędził urlop.`],
    ['Handel z Kubą Nowak prowadził od lat.', `Handel z Kubą ${N} prowadził od lat.`],
    ['Ambasador RP na Kubie Jan Kowalski', `Ambasador RP na Kubie ${N}`],
    ['Maks. 5 osób, Nowak pilnuje listy.', `Maks. 5 osób, ${N} pilnuje listy.`],
    ['Kraj: Kuba\nNowak, kierownik', `Kraj: Kuba\n${N}, kierownik`],
    ['Kuba, Polska, Nowak', `Kuba, Polska, ${N}`],
    ['Ola! Nowak przyszedł.', `Ola! ${N} przyszedł.`],
    // imię za nazwiskiem: szyk „Nazwisko Imię", zdrobnienie stoi przed osobą, nie w niej
    ['Kierunek: Kuba Nowak Jan, przewodnik', `Kierunek: Kuba ${N}, przewodnik`],
  ]);
  keep([
    'Kuba Libre to drink z rumem.',
    'Kuba to wyspa na Karaibach.',
    'Rewolucja na Kubie wybuchła w 1959 r.',
    '[12:10] Kuba: siema',
    'Ada to język programowania.',
    'Jasiek leżał na łóżku.',
    'Maks Prędkość 50 km/h',
    'Republika Kuba Socjalistyczna',
    'Kuba Mazowiecki',
    'Ola Polska',
    'Kuba Król Hiszpanii?',
    'Kuba Lis, Ola Lis',
    'Ada Zając',
    'Hawana, Kuba',
  ]);
});
test('K35: imię sklejone z nazwiskiem kropką albo podkreśleniem (konta, katalogi) — osoba w całości', () => {
  masked([
    ['Konto Jan.Kowalski zostało zablokowane.\nPrzeniesiono folder Kowalski_Jan do archiwum.', `Konto ${N} zostało zablokowane.\nPrzeniesiono folder ${N} do archiwum.`],
    ['C:\\Users\\Jan.Kowalski\\AppData', `C:\\Users\\${N}\\AppData`],
    ['/home/Jan.Kowalski/docs', `/home/${N}/docs`],
    ['Anna.Nowak', N],
    ['Nowak_Anna', N],
    ['Kowalski.Jan', N],
    ['Plik Kowalski_Jan_umowa.pdf wysłano.', `Plik ${N}_umowa.pdf wysłano.`],
  ]);
  masked([['Konto Jan.Kowalski, folder Kowalski_Jan', 'Konto [OSOBA-A], folder [OSOBA-A]']], { pseudonyms: true });
});
test('K35 pułapki: nazwy plików, wersji i serwerów oraz kropka końca zdania ze spacją bez zmian', () => {
  masked([
    ['Rozmawiałem z Janem. Kowalski przyszedł później.', `Rozmawiałem z Janem. ${N} przyszedł później.`],
    ['Dzwonił Kowalski. Maja odebrała.', `${N}. Maja odebrała.`],
  ]);
  keep([
    'Plik Raport_Final.docx przeniesiono do archiwum.',
    'Ścieżka C:\\Users\\Admin\\AppData\\Local zawiera logi.',
    'Przeniesiono folder Dokumenty_Firma do archiwum.',
    'Katalog Projekt.Alfa zarchiwizowano.',
    'Spotkanie przy ul. Jana Pawła II w sprawie remontu.',
    'Wersja aplikacji Parawan.Web została wydana.',
    'Plik Umowa_Najmu_2024.pdf podpisano.',
    'Serwer App.Server.Prod restartowano.',
    'Grupa AD Kadry_Płace ma dostęp.',
  ]);
});
test('K36: imię z homoglifem OCR przed maską i nazwisko dwuczłonowe WERSALIKAMI — osoba w całości', () => {
  masked([
    ['Od: J0anna Kowalczyk\nKrzyszt0f Wiśniewski', `Od: ${N}\n${N}`],
    ['KaroI Nowak', N],
    ['DanieI Kowalski', N],
    ['Kami1 Nowak', N],
    ['P1otr Nowak', N],
    ['Mar1a Kowalska', N],
    ['J0ANNA Kowalczyk', N],
    ['Pani J0anna Kowalczyk', `Pani ${N}`],
    ['Pani ANNA NOWAK-KOWALSKA\nPani Anna Nowak-Kowalska', `Pani ${N}\nPani ${N}`],
    ['Wnioskodawczyni: ANNA NOWAK-KOWALSKA', `Wnioskodawczyni: ${N}`],
    ['mgr ANNA KOWALSKA-NOWAK', `mgr ${N}`],
    ['Pan JAN KOWALSKI-WIŚNIEWSKI', `Pan ${N}`],
    ['STANISŁAW KOWALSKI-WOLSKI', N],
    ['J0ANNA N0WAK-KOWALSKA', N],
  ]);
  // ten sam klucz osoby w zapisie wersalikami i Titlecase
  masked([['Pani ANNA NOWAK-KOWALSKA\nPani Anna Nowak-Kowalska', 'Pani [OSOBA-A]\nPani [OSOBA-A]']], { pseudonyms: true });
});
test('K36 pułapki: kody z cyframi, nazwy instytucji i miejscowości z łącznikiem bez zmian', () => {
  masked([
    ['pozycja A1a Kowalski', `pozycja A1a ${N}`],
    ['Sala A10 Kowalski', `Sala A10 ${N}`],
    ['Firma KOW01 Nowak', `Firma KOW01 ${N}`],
    ['Formularz PIT11 Nowak', `Formularz PIT11 ${N}`],
    ['Zbi0r Kowalski', `Zbi0r ${N}`],
    ['profil LinkedIn Nowak', `profil LinkedIn ${N}`],
    ['Załącznik A10\nKowalski', `Załącznik A10\n${N}`],
  ]);
  keep([
    'UNIWERSYTET MARII CURIE-SKŁODOWSKIEJ W LUBLINIE',
    'CENTRUM ONKOLOGII MARII SKŁODOWSKIEJ-CURIE',
    'SZPITAL IM. MARII SKŁODOWSKIEJ-CURIE',
    'SĄD REJONOWY W BIELSKU-BIAŁEJ',
    'WSPÓŁPRACA POLSKO-NIEMIECKA',
    'ROMAN POLSKO-AMERYKAŃSKI',
    'ADAM MIŃSKI-MAZOWIECKI',
    'ANNA BIELSKO-BIAŁA',
    'GMINA KĘDZIERZYN-KOŹLE',
    'FUNDACJA JANA PAWŁA II',
    'ROK SZKOLNY 2023-2024',
    'Roztwór HCl NaOH',
  ]);
});
const M = '[MIEJSCOWOŚĆ]';
const K = '[KOD-POCZTOWY]';
test('K37: miejscowość wielowyrazowa po kodzie i w miejscowniku — nazwa w całości', () => {
  masked([
    ['ul. Kasztanowa 8, 55-080 Kąty Wrocławskie', `[ADRES], ${K} ${M}`],
    ['83-000 Pruszcz Gdański', `${K} ${M}`],
    ['41-100 Siemianowice Śląskie', `${K} ${M}`],
    ['<AdresL2>05-540 Zalesie Górne</AdresL2>', `<AdresL2>${K} ${M}</AdresL2>`],
    ['96-321 Żabia Wola', `${K} ${M}`],
    ['34-130 Kalwaria Zebrzydowska', `${K} ${M}`],
    ['62-080 Tarnowo Podgórne', `${K} ${M}`],
    ['zam. 55-080 Kąty Wrocławskie, ul. Fryderyka Chopina 9', `zam. ${K} ${M}, [ADRES]`],
    ['11-040 Dobre Miasto', `${K} ${M}`],
    ['66-470 Kostrzyn nad Odrą', `${K} ${M}`],
    ['26-420 Nowe Miasto nad Pilicą', `${K} ${M}`],
    ['Stare Babice (gmina wiejska)', `${M} (gmina wiejska)`],
    ['Jan Nowak, zam. w Dąbrowie Górniczej, wnosi o...', `${N}, zam. w ${M}, wnosi o...`],
    ['zam. w Piotrkowie Trybunalskim', `zam. w ${M}`],
    ['zam. w Nowym Dworze Mazowieckim', `zam. w ${M}`],
    ['zam. w Tomaszowie Mazowieckim', `zam. w ${M}`],
    ['zam. w Stalowej Woli', `zam. w ${M}`],
    ['zam. w Białej Podlaskiej', `zam. w ${M}`],
    ['zamieszkała w Dąbrowie Górniczej.', `zamieszkała w ${M}.`],
  ]);
});
test('K37 pułapki: kraj, region, urząd i osoba po kodzie oraz proza bez kotwicy bez zmian', () => {
  masked([
    ['00-950 Warszawa Zarząd Dróg Miejskich', `${K} ${M} Zarząd Dróg Miejskich`],
    ['00-950 Warszawa Polska', `${K} ${M} Polska`],
    ['61-001 Poznań Wielkopolska', `${K} ${M} Wielkopolska`],
    ['80-001 Gdańsk Pomorski Urząd Wojewódzki', `${K} ${M} Pomorski Urząd Wojewódzki`],
    ['62-800 Kalisz Jan Kowalski', `${K} ${M} ${N}`],
    ['48-210 Biała Polska', `${K} ${M} Polska`],
    ['00-950 Warszawa nad Wisłą', `${K} ${M} nad Wisłą`],
    // przymiotnik z końcówką nazwiskową w nazwie miasta to nie osoba
    ['Konferencja w Piotrkowie Trybunalskim była udana.', 'Konferencja w Piotrkowie Trybunalskim była udana.'],
  ]);
  keep([
    'Spotkanie odbyło się w Dąbrowie Górniczej w sali.',
    'Huta Stalowa Wola S.A.',
    'Z własnej woli zrezygnował',
  ]);
});
test('K32: adres z zakresem numerów, lokalem po przecinku, słowem „lokal", łącznikiem w nazwie i „Aleje"', () => {
  masked([
    ['zam. ul. Długa 5, m. 3, 80-827 Gdańsk', `zam. [ADRES], ${K} ${M}`],
    ['zam. ul. Hoża 41-43 m. 12, 00-681 Warszawa', `zam. [ADRES], ${K} ${M}`],
    ['ul. Długa 5, lok. 3', '[ADRES]'],
    ['ul. Długa 5 lokal 3', '[ADRES]'],
    ['ul. Długa 5 mieszk. 3', '[ADRES]'],
    ['ul. Hoża 41/43 m. 12', '[ADRES]'],
    ['ul. Hoża 41–43', '[ADRES]'],
    ['al. Jerozolimskie 123-125 lok. 7', '[ADRES]'],
    ['{"adres": "ul. Hoża 41-43 m. 12"}', '{"adres": "[ADRES]"}'],
    ['Hoża 41-43, 00-681 Warszawa', `[ADRES], ${K} ${M}`],
    ['Marszałkowska 84/92 lok. 105, 00-514 Warszawa', `[ADRES], ${K} ${M}`],
    ['ul. Marszałkowska 84/92/105', '[ADRES]'],
    ['przy ul. Długiej 5/7 m. 3 o pow. 50 m2', 'przy [ADRES] o pow. 50 m2'],
    ['zamieszkały przy ul. Żwirki i Wigury 16 m. 3 w Warszawie.', `zamieszkały przy [ADRES] w ${M}.`],
    ['zam. ul. Żwirki i Wigury 16/3, 02-092 Warszawa', `zam. [ADRES], ${K} ${M}`],
    ['ul. Jana z Kolna 5 w Gdańsku', `[ADRES] w ${M}`],
    ['ul. Bitwy pod Płowcami 12 w Gdańsku', `[ADRES] w ${M}`],
    ['ul. Księcia Bolesława z Mazowsza 8 w Płocku', `[ADRES] w ${M}`],
    ['zam. Aleje Jerozolimskie 44 m. 12 w Warszawie', `zam. [ADRES] w ${M}`],
    ['zam. w Alejach Jerozolimskich 44', 'zam. w [ADRES]'],
    ['Ulica: ul. Dolna\nNumer budynku: 21\nNumer lokalu: 7', 'Ulica: [ADRES]\nNumer budynku: [ADRES]\nNumer lokalu: [ADRES]'],
    ['{"ulica":"ul. Dolna"}', '{"ulica":"[ADRES]"}'],
    ['<Ulica>ul. Dolna</Ulica>', '<Ulica>[ADRES]</Ulica>'],
  ]);
});
test('K32 pułapki: „m.in.", mieszkanie N-pokojowe, metraż, lata, daty, liczebnik z rzeczownikiem i narzędnik po „z"', () => {
  masked([
    ['Spotkanie przy ul. Długiej 5, m.in. 3 sklepy były otwarte.', 'Spotkanie przy [ADRES], m.in. 3 sklepy były otwarte.'],
    ['Sprzedam mieszkanie przy ul. Długiej 5, mieszkanie 3-pokojowe.', 'Sprzedam mieszkanie przy [ADRES], mieszkanie 3-pokojowe.'],
    ['Biuro przy ul. Długiej 5 lokal 120 m2', 'Biuro przy [ADRES] lokal 120 m2'],
    ['Dojazd: ul. Długa 5 - 10 minut pieszo.', 'Dojazd: [ADRES] - 10 minut pieszo.'],
    ['Szkoła Podstawowa nr 5, 80-827 Gdańsk', `Szkoła Podstawowa nr 5, ${K} ${M}`],
    ['Spółka Kowalski i Syn 5, 00-001 Warszawa', `Spółka ${N} i [ADRES], ${K} ${M}`],
    ['Na ul. Długiej z Kowalskim 5 razy rozmawiałem.', `Na ul. Długiej z ${N} 5 razy rozmawiałem.`],
  ]);
  keep([
    'Most Grunwaldzki 1908-1910',
    'Lotnisko im. Żwirki i Wigury 2 terminale.',
    'Spotkanie przy ul. Długiej w Gdańsku 12 maja',
    'Bitwa pod Płowcami 1331 r.',
    'Uchwała nr XII/123/2020',
    'Aleje Ujazdowskie 2024 to tytuł wystawy.',
    'Na Alejach Jerozolimskich 15 tysięcy ludzi.',
    'Wypadek przy ul. Długiej i Krótkiej 5 osób rannych.',
    'Rozmawiał przy ul. Długiej 5 minut.',
    'Ulica była zamknięta przez 3 dni.',
    'Numer budynku: do ustalenia',
    'przy ul. Długiej 1-3 maja odbędzie się festyn',
    'przy ul. Okopowej 1944-1956 działało więzienie',
  ]);
});
test('K38: numer konta i NIP z twardą spacją albo łącznikami oraz etykieta z kwalifikatorem', () => {
  const nb = (s: string): string => s.replace(/ /g, '\u00A0');
  masked([
    [`Numer rachunku: ${nb('57 1140 2004 0000 3002 0123 4567')}`, 'Numer rachunku: [NR-KONTA]'],
    ['Konto: 57-1140-2004-0000-3002-0123-4567', 'Konto: [NR-KONTA]'],
    [`IBAN: ${nb('PL57 1140 2004 0000 3002 0123 4567')}`, 'IBAN: [NR-KONTA]'],
    [`Numer rachunku: ${'57 1140 2004 0000 3002 0123 4567'.replace(/ /g, '\u202F')}`, 'Numer rachunku: [NR-KONTA]'],
    ['Konto: PL57-1140-2004-0000-3002-0123-4567', 'Konto: [NR-KONTA]'],
    [`Przelew na ${nb('57 1140 2004 0000 3002 0123 4567')} dziś.`, 'Przelew na [NR-KONTA] dziś.'],
    ['Przelew na 57-1140-2004-0000-3002-0123-4567 dziś.', 'Przelew na [NR-KONTA] dziś.'],
    ['Przelew na PL57-1140-2004-0000-3002-0123-4567 dziś.', 'Przelew na [NR-KONTA] dziś.'],
    [`NIP: ${nb('526 000 12 46')}`, 'NIP: [NIP]'],
    [`Kontrahent ${nb('526 000 12 46')}`, 'Kontrahent [NIP]'],
    [`{"konto":"${nb('57 1140 2004 0000 3002 0123 4567')}"}`, '{"konto":"[NR-KONTA]"}'],
    // zła suma (literówka) przy etykiecie z kwalifikatorem — etykieta wygrywa jak bez kwalifikatora
    ['wpłata na mikrorachunek podatkowy 52 1010 0071 2221 7743 1005 2400', 'wpłata na mikrorachunek podatkowy [NR-KONTA]'],
    ['nr rachunku bankowego: 52 1010 0071 2221 7743 1005 2400', 'nr rachunku bankowego: [NR-KONTA]'],
    ['rachunek VAT 52 1010 0071 2221 7743 1005 2400', 'rachunek VAT [NR-KONTA]'],
    ['subkonto 52 1010 0071 2221 7743 1005 2400', 'subkonto [NR-KONTA]'],
    ['Mikrorachunek: PL52 1010 0071 2221 7743 1005 2400', 'Mikrorachunek: [NR-KONTA]'],
  ]);
});
test('K38 pułapki: kwoty z twardą spacją, plan kont, numery zamówień i przesyłek, zła suma bez etykiety', () => {
  keep([
    'Kwota przelewu: 1\u00A0234\u00A0567,89 zł z rachunku firmowego.',
    'Saldo rachunku: 12\u00A0345\u00A0678,90 zł',
    'Konto księgowe 201-01-001-0002-0003-0004-0005-01 (plan kont).',
    'Zamówienie 1234-5678-9012-3456-7890-1234-56 zostało wysłane.',
    'Nr ref. 2024-10-14-0001-0002-0003-0004 w systemie.',
    'ISBN 978-83-01-12345-6, zamówienie nr 57-1140-2004.',
    'Seria: 57-1140-2004-0000-3002-0123-4568 (zła suma, bez etykiety).',
    'Nr przesyłki 00 1234 5678 9012 3456 7890 1234 56 w drodze.',
    '{"kwota":"1\u00A0200,00"}',
    'Rachunek podatkowy prowadzi Urząd Skarbowy w Krakowie od 2020 r.',
    'Mikrorachunek podatkowy wygenerujesz w serwisie podatki.gov.pl.',
    'Rachunek referencyjny 1234567890123456789012345 (25 cyfr) zostaje.',
    'Rachunek zysków i strat za lata 2019 2020 2021 2022 2023 2024 porównano.',
  ]);
});
test('K39: imię i nazwisko w polu loginu to osoba, nie login', () => {
  masked([
    ['User: Kowalski Jan', `User: ${N}`],
    ['Username: Nowak Anna', `Username: ${N}`],
    ['User: Adam Kowalski', `User: ${N}`],
    ['Login: Kowalski Jan', `Login: ${N}`],
    ['User = Kowalski Jan', `User = ${N}`],
    ['User: Kowalski Jan\nJan Kowalski zgłosił awarię.', `User: ${N}\n${N} zgłosił awarię.`],
  ]);
});
test('K39 pułapki: prawdziwe loginy, kolejna etykieta i nazwy kont technicznych bez zmian', () => {
  masked([
    ['User: jkowalski', 'User: [LOGIN]'],
    ['Username: j.kowalski', 'Username: [LOGIN]'],
    ['User: JKowalski Domain: CORP', 'User: [LOGIN] Domain: CORP'],
    ['User: Kowalski', 'User: [LOGIN]'],
    ['User: Adam Status: active', 'User: [LOGIN] Status: active'],
    ['User: jkowalski (Jan Kowalski)', `User: [LOGIN] (${N})`],
    ['User: Kowalski Jan.Nowak', `User: [LOGIN] ${N}`],
  ]);
});
test('Obce litery w nazwiskach: osoba w całości, bez jawnej końcówki', () => {
  masked([
    ['Anna Schröder', N],
    ['Jan Müller', N],
    ['Pan Müller', `Pan ${N}`],
    ['Pani Schröder złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
    ['Jan Dvořák, Anna Čapková', `${N}, ${N}`],
    ['Maria Peña', N],
    ['Piotr Žižek', N],
    ['Jan Kowalski-Müller', N],
    ['A. Kowalski-Müller', `A. ${N}`],
    ['Lewandowski-Müller złożył wniosek.', `${N} złożył wniosek.`],
    ['Anna z domu Müller', N],
    ['Panią Gärtner wezwano.', `Panią ${N} wezwano.`],
    ['To: Müller Jan', `To: ${N}`],
    ['Anna i Jan Müller', `${N} i ${N}`],
  ]);
  masked([['Pan Müller i Jan Müller', 'Pan [OSOBA-A] i [OSOBA-A]']], { pseudonyms: true });
});
test('Obce litery — pułapki: obcy wyraz bez imienia i kotwicy, miasta, tytuł przed nazwiskiem', () => {
  masked([
    ['Señor Kowalski', `Señor ${N}`],
  ]);
  keep([
    'Café Müller to spektakl Piny Bausch.',
    'Müller',
    'Spotkanie w Zürichu',
    'Złożono wniosek w München.',
    'Wysłano do Malmö 5 paczek.',
    'Champs-Élysées',
    'Crème brûlée',
  ]);
});
test('K33/K10: nazwa zakładu „Salon Fryzjerski" to nie osoba, imię z nazwy salonu nie domyka maski', () => {
  keep(['Salon Fryzjerski Ewa zaprasza.', '{"name": "Salon Fryzjerski Ewa"}', 'Gabinet Fryzjerski przyjmuje.']);
  masked([['Pan Fryzjerski złożył wniosek.', `Pan ${N} złożył wniosek.`]]);
});
test('Regresje b4 · adres: lokal, etykieta adresu i etykieta pola wielką literą nie robią z numeru liczebnika', () => {
  masked([
    ['zam. ul. Długa 5 m. 3 lat 45', 'zam. [ADRES] lat 45'],
    ['Pacjent Jan Kowalski, zam. ul. Długa 5 m. 3 lat 45, przywieziony przez ZRM.', `Pacjent ${N}, zam. [ADRES] lat 45, przywieziony przez ZRM.`],
    ['zam. ul. Kwiatowa 12 m. 4 osoby w gospodarstwie domowym: 3.', 'zam. [ADRES] osoby w gospodarstwie domowym: 3.'],
    ['Jan Kowalski, zam. ul. Lipowa 7 m. 12 razy wzywał policję.', `${N}, zam. [ADRES] razy wzywał policję.`],
    ['W mieszkaniu przy ul. Długiej 5 m. 3 osoby zatruły się czadem.', 'W mieszkaniu przy [ADRES] osoby zatruły się czadem.'],
    ['Interwencja: ul. Polna 4 lok. 2 osoby nietrzeźwe.', 'Interwencja: [ADRES] osoby nietrzeźwe.'],
    ['os. Tysiąclecia bl. 4 m. 3 osoby', '[ADRES] osoby'],
    ['zam. al. Niepodległości 5 m. 2 dni temu', 'zam. [ADRES] dni temu'],
    ['zam. ul. Długa 5 lat 45', 'zam. [ADRES] lat 45'],
    ['Adres zamieszkania: ul. Polna 12 km od Krakowa', 'Adres zamieszkania: [ADRES] km od Krakowa'],
    ['Adres: ul. Kwiatowa 5 Dni pobytu: 30', 'Adres: [ADRES] Dni pobytu: 30'],
    ['Zameldowanie: ul. Polna 5 Osoby zameldowane: 3', 'Zameldowanie: [ADRES] Osoby zameldowane: 3'],
    ['Adres lokalu: ul. Polna 5 m. 3 Metraż: 54 m2', 'Adres lokalu: [ADRES] Metraż: 54 m2'],
    ['Właściciel: Jan Kowalski, ul. Polna 5 Pojazd: Opel Astra', `Właściciel: ${N}, [ADRES] Pojazd: Opel Astra`],
    ['zam. ul. Żwirki i Wigury 2023', 'zam. [ADRES]'],
    // człon numeru lokalu w całości
    ['ul. Długa 5/7 m. 3/4', '[ADRES]'],
    ['ul. Długa 5/7 lok. 3/4', '[ADRES]'],
    ['Siedziba: ul. Długa 5, lok. 2 i 3', 'Siedziba: [ADRES]'],
    ['ul. Długa 5 m. 3 i 2 dzieci', '[ADRES] i 2 dzieci'],
  ]);
});
test('Regresje b4 · adres: zakres i liczebnik w prozie, wyliczenie ulic, rok za łącznikiem bez zmian', () => {
  keep([
    'Na ul. Długiej 2-3 osoby czekały.',
    'Na ul. Marszałkowskiej 10-15 tysięcy ludzi protestowało.',
    'Pod ul. Długą 5-10 metrów kabla.',
    'Remont ul. Długiej 5–7 dni.',
    'Na ul. Długiej 100-200 osób.',
    'Ulica Żwirki i Wigury 2023 remont.',
    'ul. Żwirki i Wigury 2023 – remont nawierzchni zakończony.',
    'Remont ul. Długiej i Krótkiej 2026 — harmonogram',
    'Ul. Mickiewicza i Słowackiego 3 sklepy zamknięto.',
    'Plac Bohaterów Getta i Żydów 3 pomniki.',
    'Przy ul. Kopernika i Galileusza 7 domów spłonęło.',
    'Na skrzyżowaniu ul. Polnej i Leśnej 2 autobusy zderzyły się.',
    'przy ul. Polnej i Leśnej 3 pokoje z kuchnią.',
    'W Alejach Ujazdowskich 3 ambasady mają siedziby.',
    'Mieszkał w Alejach Ujazdowskich 3 miesiące.',
    'W Alejach Jerozolimskich 2 pasy ruchu będą zamknięte.',
    'W Alejach Najświętszej Maryi Panny 14 kawiarni wystawi ogródki.',
    'W Alejach Ujazdowskich 15 artystów pokaże prace',
    'W Alejach Racławickich 12 klonów zostanie wyciętych',
    'na Alejach Jerozolimskich 2 tramwaje wykoleiły się',
    'Mieszkańcy ul. Lipowej i Polnej 40 rodzin podpisało petycję.',
    'Na ul. Długiej i Krótkiej 15 latarni nie świeci.',
    'Przy ul. Długiej i Krótkiej 3 miesiące potrwa wymiana',
  ]);
  // forma pojedyncza za adresem to jego opis, nie liczebnik
  masked([
    ['przy ul. Długiej 5 sklep spożywczy', 'przy [ADRES] sklep spożywczy'],
    ['zamieszkały przy ul. Żwirki i Wigury 16 m. 3 w Warszawie.', 'zamieszkały przy [ADRES] w [MIEJSCOWOŚĆ].'],
  ]);
});
test('Regresje b4 · telefon: człon wyliczenia z prefiksem po „tel."/„kom." w całości, nawias przed „+48" zostaje', () => {
  masked([
    ['Tel. 22 501 23 45, tel. 0048 601 222 333.', `Tel. ${T}, tel. ${T}.`],
    ['tel. 601 222 333, kom. 0048 602 333 444', `tel. ${T}, kom. ${T}`],
    ['tel. 0048 601 222 333, kom. 48 601 222 333', `tel. ${T}, kom. ${T}`],
    ['Pracownik socjalny: Iza Nowicka, tel. 22 501 23 46, kom. 0048 602 333 444.', `Pracownik socjalny: ${N}, tel. ${T}, kom. ${T}.`],
    ['tel. 601 222 333, kom. 0 602 333 444', `tel. ${T}, kom. ${T}`],
    ['tel. 601 222 333, tel. (48) 602 333 444', `tel. ${T}, tel. ${T}`],
    ['Telefon kontaktowy: 0 22 501 23 45, kom. 0 601 222 333.', `Telefon kontaktowy: ${T}, kom. ${T}.`],
    ['tel. 601 222 333, tel. (0-22) 501 23 45', `tel. ${T}, tel. ${T}`],
    ['Kontakt: tel. 22 654 32 10 lub tel. 0048 600 100 201.', `Kontakt: tel. ${T} lub tel. ${T}.`],
    ['tel. 600 100 200, kom. 0048600100201', `tel. ${T}, kom. ${T}`],
    ['tel. 22 654 32 10; tel. 0 22 654 32 11', `tel. ${T}; tel. ${T}`],
    ['kom. 48 600 100 200, kom. 48600100201', `kom. ${T}, kom. ${T}`],
    ['tel. (+48 512 345 678)', `tel. (${T})`],
    ['Proszę o kontakt (+48 512 345 678).', `Proszę o kontakt (${T}).`],
    ['Kontakt (+48 22 654 32 14 lub +48 600 100 202).', `Kontakt (${T} lub ${T}).`],
    ['tel. (+48) 512 345 678', `tel. ${T}`],
  ]);
  masked([['tel. 601 222 333, kom. 0048 602 333 444', `tel. ${T}, kom. ${T}`]], { pseudonyms: true });
});
test('Regresje b4 · PESEL/NIP/REGON z odstępami: etykieta nie przejmuje wartości następnego pola', () => {
  masked([
    ['PESEL\nTel. 48 601 222 333', `PESEL\nTel. ${T}`],
    ['REGON\nTel. 601 222 333', `REGON\nTel. ${T}`],
    ['Dane płatnika: NIP 526 000 12 46 REGON brak telefon 601 222 333', `Dane płatnika: NIP [NIP] REGON brak telefon ${T}`],
    ['PESEL: 851 103 142 83\nTel. 601 222 333', `PESEL: [PESEL]\nTel. ${T}`],
    // słowa opisujące sam numer dalej działają
    ['PESEL pacjenta: 851 103 142 83', 'PESEL pacjenta: [PESEL]'],
    ['NIP kontrahenta: 5260 0012 46', 'NIP kontrahenta: [NIP]'],
    ['REGON spółki: 012 345 675', 'REGON spółki: [REGON]'],
  ]);
  keep(['PESEL\nNr karty 1234 5678 901', 'NIP\nKRS 0000 123 456']);
});
test('Regresje b4 · osoba: imię za maską pary „Imię Nazwisko" albo nazwiska w formie zależnej to inna osoba', () => {
  masked([
    ['Rodzice: Jan Kowalski, Anna', `Rodzice: ${N}, Anna`],
    ['Świadkowie: Jan Kowalski, Marek (sąsiad)', `Świadkowie: ${N}, Marek (sąsiad)`],
    ['Do: Jan Kowalski, Anna; Piotr Nowak', `Do: ${N}, Anna; ${N}`],
    ['DW: Marek Zieliński, Ewa (sekretariat)', `DW: ${N}, Ewa (sekretariat)`],
    ['Nadawca: Jan Kowalski, Jarosław', `Nadawca: ${N}, Jarosław`],
    ['Imiona i nazwiska dzieci: Zofia Nowak, Antoni', `Imiona i nazwiska dzieci: ${N}, Antoni`],
    ['Dzieci: Zofia Nowak Antoni', `Dzieci: ${N} Antoni`],
    ['Sprawę prowadzi Anna Nowak Ewa przejmie ją w maju.', `Sprawę prowadzi ${N} Ewa przejmie ją w maju.`],
    ['Pacjent Jan Kowalski Nadzieja na poprawę jest niewielka.', `Pacjent ${N} Nadzieja na poprawę jest niewielka.`],
    ['Lek. Jan Kowalski Bożena (pielęgniarka)', `Lek. ${N} Bożena (pielęgniarka)`],
    ['Jan Maria Kowalski Anna przyszła.', `${N} Anna przyszła.`],
    ['Według Nowaka Ewa nie przyszła na zebranie.', `Według ${N} Ewa nie przyszła na zebranie.`],
    ['Zamiast Wiśniewskiego Marek pojechał do Gdańska.', `Zamiast ${N} Marek pojechał do Gdańska.`],
    ['Dzięki Kowalskiemu Adam dostał dostęp.', `Dzięki ${N} Adam dostał dostęp.`],
    ['Obok Kowalskiej Anna usiadła.', `Obok ${N} Anna usiadła.`],
    // imię za maską w swoim wierszu nie przechodzi do osoby z następnego
    ['Dzieci: Zofia Nowak Antoni\nKowalski Antoni Jan, PESEL 78041212346', `Dzieci: ${N} Antoni\n${N}, PESEL [PESEL]`],
  ]);
  masked(
    [['Wyrażam zgodę na informowanie: Jan Kowalski, Maria (żona), Ewa Lis.', 'Wyrażam zgodę na informowanie: [OSOBA-A], Maria (żona), [OSOBA-B].']],
    { pseudonyms: true },
  );
});
test('Regresje b4 · osoba: szyk rekordu „Nazwisko Imię Imię" i „Nazwisko, Imię" dalej w całości', () => {
  masked([
    ['Świadkowie: Kowalski Jan Nowak Piotr', `Świadkowie: ${N} ${N}`],
    ['Nowak Jan Piotr\nDzieci: Zofia Nowak Piotr', `${N}\nDzieci: ${N} Piotr`],
    ['Wniosek Kowalskiego Stanisława Jana wpłynął.', `Wniosek ${N} wpłynął.`],
    ['Wniosek Kowalskiego Aleksandra wpłynął.', `Wniosek ${N} wpłynął.`],
    ['Odbiorca: Kowalski, Jan Maria', `Odbiorca: ${N}, ${N}`],
    ['Nazwisko;Imię\nKowalski,Jan;850', `Nazwisko;Imię\n${N};850`],
    ['"Kowalski,Jan","85031412347"', `"${N}","[PESEL]"`],
  ]);
});
test('Regresje b4 · osoba: CSV „Kowalski,Jan" bez innego separatora to dwie kolumny', () => {
  masked([
    // K61: pod nagłówkiem „Nazwisko,Imię" kolumna imienia też jest kotwicą (każda komórka osobno)
    ['Nazwisko,Imię\r\nKowalski,Jan\r\nNowak,Ewa\r\n', `Nazwisko,Imię\r\n${N},${N}\r\n${N},${N}\r\n`],
    ['nazwisko,imie\nWiśniewska,Anna', `nazwisko,imie\n${N},${N}`],
    ['Lista: Kowalski,Jan', `Lista: ${N},Jan`],
  ]);
});
test('Regresje b4 · osoba: kropka bez odstępu między zdaniami nie skleja dwóch osób', () => {
  masked([
    ['Rozmawiał z Janem.Kowalski odpisał.', `Rozmawiał z Janem.${N} odpisał.`],
    ['Spotkanie z Anną.Nowak przyszła.', `Spotkanie z Anną.${N} przyszła.`],
    ['Rozmawiałem z Ewą.Kowalski odmówił podpisu.', `Rozmawiałem z Ewą.${N} odmówił podpisu.`],
    ['Rozmawiałem z Kowalskim.Marek potwierdził termin.', `Rozmawiałem z ${N}.Marek potwierdził termin.`],
    ['Zespół Kowalskiego.Roman przyszedł.', `Zespół ${N}.Roman przyszedł.`],
    // login i katalog profilu bez zmian
    ['Konto Jan.Kowalski zostało zablokowane.', `Konto ${N} zostało zablokowane.`],
    ['C:\\Users\\Kowalski.Jan\\AppData', `C:\\Users\\${N}\\AppData`],
    ['Konto AD: Kowalska.Anna została odblokowana.', `Konto AD: ${N} została odblokowana.`],
  ]);
});
test('Regresje b4 · login: login zapisany jak nazwisko nie rozbija pary osobowej', () => {
  masked([
    ['Login: Kowalski\nUser: Jan Kowalski', `Login: [LOGIN]\nUser: ${N}`],
    ['Login: Kowalski\nJan Kowalski zgłosił awarię.', `Login: [LOGIN]\n${N} zgłosił awarię.`],
    ['Login: Marek\nMarek Nowak zatwierdził zmianę.', `Login: [LOGIN]\n${N} zatwierdził zmianę.`],
    ['Login: Adam\nStatus: active\nAdam zalogował się.', 'Login: [LOGIN]\nStatus: active\n[LOGIN] zalogował się.'],
  ]);
});
test('Regresje b4 r2 · adres: skrzyżowanie, „Aleje" i łącznik z liczebnikiem w prozie to nie adres', () => {
  keep([
    'Na skrzyżowaniu ul. Długiej i Polnej 1 osoba zginęła.',
    'Na ul. Mickiewicza i Słowackiego 3 zamknięto sklepy.',
    'Na ul. Długiej i Polnej 3 zatrzymano sprawcę.',
    'Na skrzyżowaniu al. Róż i Bzów 2 radiowozy stały.',
    'Na pl. Wolności i Bankowym 2 radiowozy stały.',
    'Na rogu ul. Mickiewicza i Słowackiego 2 auta osobowe zderzyły się.',
    'Na rogu ul. Marszałkowskiej i Świętokrzyskiej 2 bankomaty.',
    'Przy ul. Polnej i Leśnej 20 nowych latarni.',
    'przy ul. Długiej i Krótkiej 3 nietrzeźwych kierowców',
    'przy ul. Szkolnej i Kościelnej 2 nowe przystanki',
    'Spotkajmy się przy ul. Nowy Świat i Chmielnej 15 po południu?',
    'W rejonie ul. Polnej i Leśnej 3 radiowozy prowadziły poszukiwania.',
    'W rejonie ul. Polnej i Leśnej 6 interwencji w miesiącu.',
    'Skrzyżowanie ul. Polnej i Leśnej 3 kolizje',
    'Na skrzyżowaniu ul. Polnej i Leśnej 2 karetki udzielały pomocy.',
    'Przy ul. Ozimskiej i Reymonta 4 zastępy straży gasiły pożar.',
    'Teren przy ul. Leśnej pod Warszawą 12 ha.',
    'W Alejach Jerozolimskich 3 wypadki tylko w tym tygodniu.',
    'Na Alejach Jerozolimskich 15 mandatów wystawiono rowerzystom.',
    'W Alejach Najświętszej Maryi Panny 2 nowe ławki stanęły.',
    'Na scenie w Alejach Jerozolimskich 2 sceny plenerowe',
    'Przy Alejach Racławickich 22 wezwania',
    'W Alejach NMP 12 lokali czeka na najemców',
    'W Alejach Jerozolimskich 3 wypadki: dwa na przejściu.',
    'W alejach Zasłużonych 15 grobów odnowiono.',
    'W alejach Parku Śląskiego 3 rzeźby stanęły.',
    // godzina za nazwą to nie numer domu
    'Zbiórka przy ul. Polnej i Leśnej 18:00.',
    'Zbiórka: Aleje Ujazdowskie 18:00, start marszu.',
    'Zbiórka przy ul. Polnej 18:00.',
    // liczebnik przed rzeczownikiem ilości dalej jest liczebnikiem
    'Wypadek przy ul. Długiej i Krótkiej 5 osób rannych',
    'Na Alejach Jerozolimskich 15 tysięcy ludzi',
    'Przy ul. Długiej 5 samochodów zaparkowało.',
    'przy ul. Długiej 2 metry od krawężnika',
  ]);
  // adres osoby z łącznikiem albo w Alejach dalej w całości: po osobie, po etykiecie, z lokalem, przed kontaktem
  masked([
    ['Jan Kowalski, ul. Żwirki i Wigury 15 tel. 600 100 200', `${N}, [ADRES] tel. ${T}`],
    ['Wnioskodawca Jan Kowalski ul. Żwirki i Wigury 15 prosi o zwrot.', `Wnioskodawca ${N} [ADRES] prosi o zwrot.`],
    ['Jan Wiśniewski, ul. Żwirki i Wigury 15 lok. 3 prosi', `${N}, [ADRES] prosi`],
    ['Jan Nowak, Aleje Jerozolimskie 44 tel. 600100200', `${N}, [ADRES] tel. ${T}`],
    ['Jan Nowak mieszka w Alejach Jerozolimskich 44 od lat.', `${N} mieszka w [ADRES] od lat.`],
    ['Jan Kowalski zam. Aleje Jerozolimskie 44 od lat', `${N} zam. [ADRES] od lat`],
    ['Nadawca: Jan Nowak Aleje Jerozolimskie 44 kod 00-001', `Nadawca: ${N} [ADRES] kod [KOD-POCZTOWY]`],
    ['Zamieszkała w alejach Jerozolimskich 44 m. 5', 'Zamieszkała w [ADRES]'],
    ['Adres: aleje Jerozolimskie 44', 'Adres: [ADRES]'],
    ['ul. Bitwy pod Płowcami 12 m. 4', '[ADRES]'],
    ['Ul. Żwirki i Wigury 15, 00-906 Warszawa', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
    ['Biuro przy ul. Żwirki i Wigury 15 w Warszawie', 'Biuro przy [ADRES] w [MIEJSCOWOŚĆ]'],
    ['Spotkanie: ul. Polna 5 18:00', 'Spotkanie: [ADRES] 18:00'],
  ]);
});
test('Regresje b4 r2 · adres: „lokal" po spacji przed liczebnikiem to podmiot zdania', () => {
  masked([
    ['Przy ul. Długiej 5 lokal 12 lat stał pusty.', 'Przy [ADRES] lokal 12 lat stał pusty.'],
    ['W kamienicy przy ul. Długiej 5 lokal 2 razy zalała woda.', 'W kamienicy przy [ADRES] lokal 2 razy zalała woda.'],
    ['Przy ul. Długiej 5 lokal 3 miesiące czekał na najemcę.', 'Przy [ADRES] lokal 3 miesiące czekał na najemcę.'],
    // lokal jako człon adresu dalej w masce
    ['ul. Długa 5 lokal 3', '[ADRES]'],
    ['Jan Kowalski, ul. Długa 5 lokal 3, tel. 600100200', `${N}, [ADRES], tel. ${T}`],
    ['zam. ul. Długa 5 lokal 3 lat 45', 'zam. [ADRES] lat 45'],
  ]);
});
test('Regresje b4 r2 · adres: forma zależna i etykieta następnego pola nie robią z numeru liczebnika', () => {
  masked([
    ['Sprawca odjechał spod posesji przy ul. Polnej 5 samochodem marki Opel.', 'Sprawca odjechał spod posesji przy [ADRES] samochodem marki Opel.'],
    ['Na miejscu ustalono, że przy ul. Polnej 5 pojazdem kierował Kamil Nowak.', `Na miejscu ustalono, że przy [ADRES] pojazdem kierował ${N}.`],
    ['Adres lokalu: ul. Ogrodowa 4 metraż: 48 m2', 'Adres lokalu: [ADRES] metraż: 48 m2'],
    ['Adres lokalu: ul. Ogrodowa 4 pokoje: 3', 'Adres lokalu: [ADRES] pokoje: 3'],
    ['Adres nieruchomości: ul. Kwiatowa 7 osób zamieszkujących: 4', 'Adres nieruchomości: [ADRES] osób zamieszkujących: 4'],
    ['Adres do korespondencji: ul. Kwiatowa 7 osób zamieszkujących: 4', 'Adres do korespondencji: [ADRES] osób zamieszkujących: 4'],
    ['ul. Polna 5 dzieci: 2', '[ADRES] dzieci: 2'],
    ['1. Kowalczyk Joanna ul. Polna 5 dzieci: 2', `1. ${N} [ADRES] dzieci: 2`],
    ['Wnioskodawca: Jan Kowalski ul. Polna 5 dzieci: 2', `Wnioskodawca: ${N} [ADRES] dzieci: 2`],
    ['Lokal przy ul. Ogrodowej 4 pokoje: 3, metraż: 48 m2', 'Lokal przy [ADRES] pokoje: 3, metraż: 48 m2'],
  ]);
});
test('Regresje b4 r2 · osoba: imię z homoglifem OCR zostaje przy osobie ze swojego wiersza', () => {
  masked([
    ['Nowak KaroI\nJan Kowalski', `${N}\n${N}`],
    ['Nowak KaroI\nWiśniewski Jan', `${N}\n${N}`],
    ['Lewandowski KaroI\nNowak Jan', `${N}\n${N}`],
    ['Świadkowie: Zieliński Kami1\nNowak Ewa', `Świadkowie: ${N}\n${N}`],
    ['Dzieci: Nowak J0anna\nNowak Piotr', `Dzieci: ${N}\n${N}`],
    ['Kowalczyk KaroI', N],
    // komórka CSV: wiersze się nie sklejają (kolumna imienia jak w „Kowalski,Jan")
    ['Nowak;KaroI\nWiśniewski;Jan;850314', `${N};KaroI\n${N};Jan;850314`],
    ['Kowalski;Jan\nNowak;Ewa', `${N};Jan\n${N};Ewa`],
    // OCR przed maską w tym samym wierszu i imię w wierszu nad nazwiskiem dalej w masce
    ['J0anna Kowalska złożyła wniosek.', `${N} złożyła wniosek.`],
    ['KaroI\nKowalski', N],
  ]);
  masked([['Nowak KaroI\nJan Kowalski', '[OSOBA-A]\n[OSOBA-B]']], { pseudonyms: true });
});
test('Regresje b4 r2 · osoba: imię w formie zależnej za nazwiskiem na -ski/-ska to inna osoba', () => {
  masked([
    ['Pozwany Zieliński Annie groził.', `Pozwany ${N} Annie groził.`],
    ['Świadek Kowalski Annę zna od dziecka.', `Świadek ${N} Annę zna od dziecka.`],
    ['Kierownik Kamiński Piotrowi przydzielił zadanie.', `Kierownik ${N} Piotrowi przydzielił zadanie.`],
    ['Biegły Wiśniewski Tomaszem zajmował się sprawą.', `Biegły ${N} Tomaszem zajmował się sprawą.`],
    // nazwisko bez odmiany w żeńskim, odmienione nazwisko i rekord w mianowniku dalej w jednej masce
    ['Wezwać Nowak Annę na przesłuchanie.', `Wezwać ${N} na przesłuchanie.`],
    ['Wniosek Nowak Anny został rozpatrzony.', `Wniosek ${N} został rozpatrzony.`],
    ['Wniosek Kowalskiego Stanisława', `Wniosek ${N}`],
    ['Kowalski Jan Paweł, PESEL 85031412347', `${N}, PESEL [PESEL]`],
  ]);
});
test('Regresje b4 r2 · obce litery: rdzeń ze słownika z obcym ogonem, marka po „pan", litery rumuńskie i wietnamskie', () => {
  masked([
    ['Kovalčuk Anna, PESEL 85031412347', `${N}, PESEL [PESEL]`],
    ['Świadek Bondarčuk zeznał.', `Świadek ${N} zeznał.`],
    ['Matka: Anna Kowalska z domu Bondarčuk', `Matka: ${N} z domu ${N}`],
    ['Pani Ioana Mureșan złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
    ['Pani Mureșan przyszła.', `Pani ${N} przyszła.`],
    ['Pan Kowalski Škodą przyjechał na rozmowę, Pani Nowak Citroënem.', `Pan ${N} Škodą przyjechał na rozmowę, Pani ${N} Citroënem.`],
    ['Pan Škoda przyszedł.', `Pan ${N} przyszedł.`],
  ]);
  keep(['Czy jeździ pan Škodą czy Fiatem?', 'Pan Dyrektor Škodą przyjechał.']);
  // bez ogona liter za maską: wyraz albo w całości w masce, albo w całości jawny
  for (const s of ['Pani Lê Thị Hoa złożyła wniosek.', 'Pan Võ Văn Kiệt', 'Pan Nguyễn Văn Hùng — godz. 10:00', 'Pani Đặng Thị Lan']) {
    expect(redactPII(s).redacted).not.toMatch(/\]\p{L}/u);
  }
});
test('Regresje b4 r2 · osoba: długi wiersz „Do:" (ponad 1000 znaków) dalej jest nagłówkiem', () => {
  const s = `Do: ${'Kowalski Jan; '.repeat(72)}Sowa Halina`;
  expect(s.length).toBeGreaterThan(1000);
  const r = redactPII(s).redacted;
  expect(r).not.toContain('Halina');
  expect(r).not.toContain('Jan;');
});

// ── Audyt, partia b5: wycieki przy kotwicy ─────────────────────────────────────
const DW = '[NR-DOWODU]';
const PZ = '[NR-PASZPORTU]';
const RJ = '[NR-REJESTRACYJNY]';
const DU = '[DATA-URODZENIA]';
test('K41: dowód i paszport — „serii", „o numerze", seria i numer rozdzielone „nr" albo przecinkiem', () => {
  masked([
    ['legitymującym się dowodem osobistym serii ABA 123456', `legitymującym się dowodem osobistym serii ${DW}`],
    ['dowód osobisty seria ABA nr 300000', `dowód osobisty seria ${DW}`],
    ['legitymująca się dowodem osobistym serii ABA nr 300000, ważnym do dnia 1 marca 2030 roku', `legitymująca się dowodem osobistym serii ${DW}, ważnym do dnia 1 marca 2030 roku`],
    ['dowodem osobistym serii ABA numer 300000', `dowodem osobistym serii ${DW}`],
    ['DOWÓD OSOBISTY SERIA ABA NR 300000', `DOWÓD OSOBISTY SERIA ${DW}`],
    ['dowód osobisty seria ABA nr. 300000', `dowód osobisty seria ${DW}`],
    ['dowód osobisty seria ABA, numer 300000', `dowód osobisty seria ${DW}`],
    ['legitymacja służbowa seria ABA nr 300000', `legitymacja służbowa seria ${DW}`],
    ['dowodem osobistym o numerze ABA 123456', `dowodem osobistym o numerze ${DW}`],
    ['paszport seria AB nr 1234567', `paszport seria ${PZ}`],
    ['paszportem serii EA 1234567', `paszportem serii ${PZ}`],
  ]);
  keep([
    'Spółka wyemitowała obligacje serii ABA 123456 o wartości nominalnej 100 zł.',
    'akcje imienne serii ABA nr 300000 do 400000',
    'Dowód wpłaty serii ABC 123456 dołączono do akt.',
    'dowód rejestracyjny seria DRB nr 123456',
    'Dowód kasowy KPW nr 123456 z dnia 12.03.2024',
    'dowód osobisty wydany pod nr 123456',
    'legitymacja PZW nr 123456',
    'dowód osobisty seria abc nr 123456',
    'dowód osobisty seria ABA nr 3000001',
    'Paszport ważny do 12.03.2030 r.',
    'Liczba wydanych paszportów: 154321',
  ]);
});
test('K42: telefon po „nr", po etykiecie z dopełnieniem, „komórkę", „dzwonić pod numer" i stopce', () => {
  masked([
    ['Proszę o kontakt pod nr 512 345 678.\nDrugi numer: telefon nr 724 555 019.', `Proszę o kontakt pod nr ${T}.\nDrugi numer: telefon nr ${T}.`],
    ['Tel. kom. nr 600-100-200', `Tel. kom. nr ${T}`],
    ['Fax nr 22 123 45 67', `Fax nr ${T}`],
    ['telefon nr 600 700 800 oraz nr 601 702 803', `telefon nr ${T} oraz nr ${T}`],
    ['Kontakt: nr 600 700 800', `Kontakt: nr ${T}`],
    ['Telefon pacjenta: 41 344 56 78\ntel. stacj. 22 843 21 09', `Telefon pacjenta: ${T}\ntel. stacj. ${T}`],
    ['Nr tel. opiekuna: 22 501 23 45', `Nr tel. opiekuna: ${T}`],
    ['Telefon komórkowy pacjenta: 22 501 23 45', `Telefon komórkowy pacjenta: ${T}`],
    ['Można też dzwonić pod numer 32 256 77 41.\nna komórkę: 663.112.908', `Można też dzwonić pod numer ${T}.\nna komórkę: ${T}`],
    ['zadzwoń pod nr 785111222', `zadzwoń pod nr ${T}`],
    ['Phone: 22 395 41 07\nmob. 501.234.567', `Phone: ${T}\nmob. ${T}`],
    ['Mobile: 501.234.567 | GSM: 22 395 41 07', `Mobile: ${T} | GSM: ${T}`],
  ]);
  keep([
    'Decyzja nr 123 456 789',
    'Faktura nr 512 345 678 za usługi telefoniczne.',
    'Spółka wpisana do rejestru pod nr 123 456 789.',
    'Reklamacja zarejestrowana pod nr 512345678.',
    'Dotyczy kontaktu nr 123456789 w CRM.',
    'Telefon komórkowy nr seryjny 123 456 789.',
    'Kom. Wyborcza: 32 774 91 55 głosów',
    'Telefonów było: 32 774 91 55 wg zestawienia',
    'Telefon\nnr 123 456 789',
    'Telefon\nLp. 32 774 91 55',
    'Komórka organizacyjna nr 12 wydała 3 decyzje.',
    'Dzwonnica nr 123 456 789.',
    'Dzwonił w sprawie faktury pod numerem 2024/123/456.',
    'Kupiłem iPhone 15 Pro za 5 999 zł.',
    'Pasmo GSM 900 MHz, LTE 1800 MHz.',
    'Moduł GSM SIM800L, nr seryjny 22 395 41 07.',
    'Mobile: nie dotyczy',
    'Zgłoszono mobbing 2 razy w 2024 r.',
    'Telefony: na kwotę 123 456 789 zł.',
    'tel. godz. 10.30 12.03.2024 r.',
  ]);
});
test('K43: tablica po „nr. rej.", rzeczowniku pojazdu, łączniku, modelu, w komórce tabeli i w wyliczeniu „;"/„/"', () => {
  masked([
    ['Ciągnik nr rej. WGM 12345, nr rej. naczepy WGM 6789P', `Ciągnik nr rej. ${RJ}, nr rej. naczepy ${RJ}`],
    ['numer rejestracyjny auta: WE 12345', `numer rejestracyjny auta: ${RJ}`],
    ['nr rej. poj. WE 12345', `nr rej. poj. ${RJ}`],
    ['Sprawca kierował pojazdem marki Kia Sportage o nr. rej. SK 77701.', `Sprawca kierował pojazdem marki Kia Sportage o nr. rej. ${RJ}.`],
    ['Nr rej.poj. SK 77701', `Nr rej.poj. ${RJ}`],
    ['NR. REJ. SK 77701', `NR. REJ. ${RJ}`],
    ['Tablice rejestracyjne o numerze PO 5AB67 pozostają przy pojeździe.', `Tablice rejestracyjne o numerze ${RJ} pozostają przy pojeździe.`],
    ['numer tablicy sprawcy: WE 123AB', `numer tablicy sprawcy: ${RJ}`],
    ['o numerach rej. WE 12345 i WE 54321', `o numerach rej. ${RJ} i ${RJ}`],
    ['pojazdy o nr rej. WE 12345 / WE 54321; WE 99999', `pojazdy o nr rej. ${RJ} / ${RJ}; ${RJ}`],
    ['samochodem marki Toyota Yaris WE 12345 kierowała', `samochodem marki Toyota Yaris ${RJ} kierowała`],
    ['pojazdem marki Volkswagen Golf GD 4567K', `pojazdem marki Volkswagen Golf ${RJ}`],
    ['naczepa WGM 6789P', `naczepa ${RJ}`],
    ['nr rej. WPI KC27', `nr rej. ${RJ}`],
    ['| Nr rejestracyjny | WE 12345 |', `| Nr rejestracyjny | ${RJ} |`],
  ]);
  keep([
    'nr rej. naczepy nie został ustalony.',
    'nr rejestru BDO 000123456',
    'nr. rejestru ABC 1234/2020',
    'Komisariat nr. rejonu II, dzielnicowy sierż. sztab.',
    'Tablica o numerze INW 12345 jest w magazynie.',
    'Tablica pod tytułem ABC 2020 wisi w holu.',
    'Tablica rozdzielcza typu TR 2000',
    'Tablica nad WC12 wisi krzywo.',
    'pojazdy typu Euro VI PN 2020',
    'samochodem marki Lexus RX 450h kierowała',
    'pojazdem marki Toyota Yaris ISO 9001 certyfikat',
    'samochodem marki Opel Astra GTC 2015 rocznik',
    '| Kod | Tablica |\n|---|---|\n| AB1234 | informacyjna |',
    '| Nr rejestracyjny | brak |',
  ]);
  masked([
    ['nr rej. WE 12345 / ISO 9001', `nr rej. ${RJ} / ISO 9001`],
    ['nr rej. WE 12345; UE 2016/679', `nr rej. ${RJ}; UE 2016/679`],
    ['Pojazd nr rej. WE 12345;\nSN 2020 r. orzekł', `Pojazd nr rej. ${RJ};\nSN 2020 r. orzekł`],
  ]);
});
test('K44: tag XML z prefiksem przestrzeni nazw i klucze z ogonkami lub spacją', () => {
  masked([
    ['<ns2:Imie>Agnieszka</ns2:Imie>\n<etd:Nazwisko>Gżegżółka</etd:Nazwisko>\n<etd:DataUrodzenia>1985-03-14</etd:DataUrodzenia>', `<ns2:Imie>${N}</ns2:Imie>\n<etd:Nazwisko>${N}</etd:Nazwisko>\n<etd:DataUrodzenia>${DU}</etd:DataUrodzenia>`],
    ['<etd:Ulica>OGRODOWA</etd:Ulica><etd:NrDomu>12</etd:NrDomu><etd:Miejscowosc>TORUŃ</etd:Miejscowosc>', `<etd:Ulica>${A}</etd:Ulica><etd:NrDomu>${A}</etd:NrDomu><etd:Miejscowosc>${C}</etd:Miejscowosc>`],
    ['{"Imię": "Jolanta", "Miejscowość": "Ustka", "Data urodzenia": "1985-03-14"}', `{"Imię": "${N}", "Miejscowość": "${C}", "Data urodzenia": "${DU}"}`],
    ['<Miejscowość>Słupsk</Miejscowość>', `<Miejscowość>${C}</Miejscowość>`],
  ]);
  keep([
    '<cac:PartyName><cbc:Name>ACME Sp. z o.o.</cbc:Name></cac:PartyName>',
    '<cbc:Name>Wiktoria jabłka 1 kg</cbc:Name>',
    '<xs:element name="Nazwisko" type="xs:string"/>',
    '<etd:Nazwisko>brak</etd:Nazwisko>',
    '<a:Nazwisko>KUBIAK</b:Nazwisko>',
    '<soap:Body><ns2:Status>OK</ns2:Status></soap:Body>',
    '{"Imię": "brak"}',
    '{"Data wystawienia": "2024-01-01"}',
  ]);
});
test('K45: etykieta pola z dopełnieniem, bez ogonków i w szyku ZUS', () => {
  masked([
    ['Imię i nazwisko dziecka: Zając Oliwia\nNazwisko i imię pacjenta: WILK JADWIGA', `Imię i nazwisko dziecka: ${N}\nNazwisko i imię pacjenta: ${N}`],
    ['Imię i nazwisko opiekuna prawnego: Hans Gruber', `Imię i nazwisko opiekuna prawnego: ${N}`],
    ['Imię i nazwisko pacjenta\nWILK JADWIGA', `Imię i nazwisko pacjenta\n${N}`],
    ['imie: Michał\nnazwisko: Szymański\nmiejscowosc: Wrocław', `imie: ${N}\nnazwisko: ${N}\nmiejscowosc: ${C}`],
    ['Nazwisko panienskie: Brzęk', `Nazwisko panienskie: ${N}`],
    ['05. Imię pierwsze: ZOFIA\n06. Imię drugie\nANNA', `05. Imię pierwsze: ${N}\n06. Imię drugie\n${N}`],
  ]);
  keep([
    'Imię i nazwisko pacjenta należy wpisać drukowanymi literami.',
    'Imię i nazwisko pacjenta: nie dotyczy',
    'Imię i nazwisko świadczeniodawcy: Przychodnia Zdrowie Sp. z o.o.',
    'Imię i nazwisko pacjenta lub opiekuna prawnego',
    'Nazwisko i imię ubezpieczonego\nRozpoznanie',
    'Imię pierwsze lub drugie należy wpisać wielkimi literami.',
    'Imię pierwsze:\nImię drugie:\nNazwisko:',
    'Imie: brak\nMiejscowosc: nie dotyczy',
    'Miejscowosc i data: Wrocław, 12.03.2024',
  ]);
  // w trybie pseudonimów pole z nazwiskiem dostaje etykietę osoby, jak dawniej z przebiegów osób
  masked(
    [['Imię i nazwisko pracownika: Jan Kowalski\nPan Kowalski złożył wniosek.', 'Imię i nazwisko pracownika: [OSOBA-A]\nPan [OSOBA-A] złożył wniosek.']],
    { pseudonyms: true },
  );
});
test('K49: nazwisko panieńskie po masce osoby („z domu", „z d.", WERSALIKI, homograf)', () => {
  masked([
    ['EWELINA KRAWCZYK z domu MAJEWSKA', `${N} z domu ${N}`],
    ['ANNA NOWAK Z DOMU KOWALSKA', `${N} Z DOMU ${N}`],
    ['EWELINA KRAWCZYK Z D. MAJEWSKA', `${N} Z D. ${N}`],
    ['Anna Nowak z domu Bąk', `${N} z domu ${N}`],
    ['Anna Kowalska z domu Sikora\nMagdalena Kaczmarek (z d. Sikora)', `${N} z domu ${N}\n${N} (z d. ${N})`],
    ['Anna Kowalska, z domu Sikora, ur. 12.03.1980', `${N}, z domu ${N}, ur. ${DU}`],
    ['Anna z d. Sikora', N],
  ]);
  keep(['Uczestnicy wyszli z domu KULTURY', 'Pracuje w Domu Pomocy Społecznej w Krakowie.', 'Pismo z d. 12.03.2024 r. w sprawie lokalu', 'Anna z domu Pomocy Społecznej']);
  masked([
    ['JAN KOWALSKI Z DOMU DZIECKA NR 3', `${N} Z DOMU DZIECKA NR 3`],
    ['JAN KOWALSKI Z DOMU WYSZEDŁ RANO', `${N} Z DOMU WYSZEDŁ RANO`],
    ['Anna Nowak z Domu Pomocy Społecznej w Krakowie', `${N} z Domu Pomocy Społecznej w Krakowie`],
    ['Jan Kowalski z domu Kultury odebrał nagrodę.', `${N} z domu Kultury odebrał nagrodę.`],
    ['Anna Kowalska z Tychów przyjechała.', `${N} z Tychów przyjechała.`],
  ]);
});
test('K50: imię na końcu porcji RE_NAME_SEQ nie odcina nazwiska w długim ciągu wyrazów z wielkiej litery', () => {
  masked([
    ['Kierownik Działu Kadr Grzegorz Mazur', `Kierownik Działu Kadr ${N}`],
    ['Społeczny Inspektor Pracy Mirosław Bąk', `Społeczny Inspektor Pracy ${N}`],
    ['Starszy Specjalista Działu Kadr Płac Ochrony Danych Ewa Sowa', `Starszy Specjalista Działu Kadr Płac Ochrony Danych ${N}`],
    ['Przewodniczący: Sędzia Sądu Okręgowego Jan Gzowski', `Przewodniczący: Sędzia Sądu Okręgowego ${N}`],
    ['Sędzia Sądu Rejonowego Piotr Gwizdała', `Sędzia Sądu Rejonowego ${N}`],
    ['Kierownik Działu Kadr Anna Maria Kowalska', `Kierownik Działu Kadr ${N}`],
  ]);
  keep([
    'Akademia Wychowania Fizycznego Józefa Piłsudskiego',
    'Rektor Uniwersytetu Kardynała Stefana Wyszyńskiego',
    'Dyrektor Szkoły Podstawowej Marii Konopnickiej',
    'Port Lotniczy Gdańsk Lecha Wałęsy',
    'Kierownik Działu Kadr Grzegorz',
    'Kierownik Działu Kadr Grzegorz\nMazur',
    'Kierownik Działu Kadr Maja Obchody',
    'Święto Konstytucji Trzeciego Maja Obchody',
    'Sędzia Sądu Okręgowego Jan Paweł',
    'Hotel Grand Park Róża Wiatrów',
  ]);
});
test('K52: klucze struktur — dokumenty, tablica, rachunek, złożone klucze telefonu i numerowane pola', () => {
  masked([
    ['{"paszport": "EA1234567", "prawo_jazdy": "01234/12/1234"}\n<KRS>0000123456</KRS>', '{"paszport": "[NR-PASZPORTU]", "prawo_jazdy": "[PRAWO-JAZDY]"}\n<KRS>[KRS]</KRS>'],
    ['{"dowód osobisty":"ABC123450"}', `{"dowód osobisty":"${DW}"}`],
    ['{"nrRejestracyjny": "WE12345", "marka": "Opel"}', `{"nrRejestracyjny": "${RJ}", "marka": "Opel"}`],
    ['{"rachunek": "61 1090 1014 0000 0712 1981 2875"}\n<NrRachunku>61109010140000071219812875</NrRachunku>', '{"rachunek": "[NR-KONTA]"}\n<NrRachunku>[NR-KONTA]</NrRachunku>'],
    ['{"nrTelefonu": "22 501 23 45", "telefonDomowy": "22 501 23 46", "phone2": "512.345.678"}', `{"nrTelefonu": "${T}", "telefonDomowy": "${T}", "phone2": "${T}"}`],
    ['{"addressLine1": "Kościuszki 12/3", "addressLine2": "43-300 Bielsko-Biała"}', `{"addressLine1": "${A}", "addressLine2": "${KOD} ${C}"}`],
    ['<ImiePierwsze>Krzysztof</ImiePierwsze>\n<ImieOjca>Henryk</ImieOjca>\n<NazwiskoRodowe>Gżegżółka</NazwiskoRodowe>\n<MiejsceUrodzenia>Sieradz</MiejsceUrodzenia>', `<ImiePierwsze>${N}</ImiePierwsze>\n<ImieOjca>${N}</ImieOjca>\n<NazwiskoRodowe>${N}</NazwiskoRodowe>\n<MiejsceUrodzenia>${C}</MiejsceUrodzenia>`],
  ]);
  keep([
    '{"orderId": "EA1234567", "version": "AB1234567"}',
    '{"paszport": "brak", "krs": "nie dotyczy", "prawoJazdy": "kat. B"}',
    '{"plate": "Margherita", "tablica": "PN-EN 1176"}',
    '{"registrationNumber": "HRB 12345"}',
    '{"nrRej": "000012345"}',
    '{"rachunek": "R/2026/001", "konto": "201-01"}',
    '{"accountNumber": "00000000000000000000000000"}',
    '<KontoWn>201-2-1-123</KontoWn>',
    '{"phoneVerifiedAt": "2024-05-12T10:00:00", "telemetryId": "22 501 23 45"}',
    '{"phoneCountryCode": "48", "phonesTotal": "1 234 567"}',
    '<TelefonId>2250123</TelefonId>',
    '{"user1": "active", "name1": "Produkt Premium"}',
    '{"tel1": "wew. 123", "street1": "brak"}',
  ]);
});
test('K53: data urodzenia po etykiecie z dopełnieniem, z nawiasem formatu, w formie zależnej i przy etykiecie łączonej', () => {
  masked([
    ['Data urodzenia pacjenta: 14.03.1958\nData urodzenia dziecka: 02.07.2019\nPacjentka urodzona w dniu 14.03.1958 r.\nData urodz.: 02.07.2019', `Data urodzenia pacjenta: ${DU}\nData urodzenia dziecka: ${DU}\nPacjentka urodzona w dniu ${DU} r.\nData urodz.: ${DU}`],
    ['8. Data urodzenia (dzień – miesiąc – rok): 15-07-2001', `8. Data urodzenia (dzień – miesiąc – rok): ${DU}`],
    ['Data urodzenia (DD.MM.RRRR) 15.07.2001', `Data urodzenia (DD.MM.RRRR) ${DU}`],
    ['Data urodzenia pierwszego dziecka: 03.11.1990', `Data urodzenia pierwszego dziecka: ${DU}`],
    ['Pani Hanny Michalak, urodzonej 12.03.1980 r. w Krakowie', `Pani ${N}, urodzonej ${DU} r. w ${C}`],
    ['urodzona w dniu 12.03.1980 r. w Krakowie', `urodzona w dniu ${DU} r. w ${C}`],
    ['Data i miejsce urodzenia: 12.04.1985, Kielce', `Data i miejsce urodzenia: ${DU}, ${C}`],
    ['Miejsce i data urodzenia: Kielce, 12.04.1985', `Miejsce i data urodzenia: ${C}, ${DU}`],
    ['ur 14.02.1993', `ur ${DU}`],
  ]);
  keep([
    'Data przyjęcia pacjenta: 14.03.2024',
    'Data urodzenia pacjenta w systemie uzupełniono 14.03.2024.',
    'Data urodzenia (zob. pkt 3) nie jest wymagana do 15.07.2024.',
    'Data urodzenia w formacie: 01.01.1970',
    'Data urodzenia pracownika a data zatrudnienia: 01.02.2020',
    'dotyczy osoby urodzonej po 31.12.1999 r.',
    'dla dzieci urodzonych 1 stycznia 2016 r. przysługuje dodatek',
    'Dziecko urodzi się około 12.05.2026.',
    'Senat UR 14.02.1993 podjął uchwałę.',
    'Data i miejsce zawarcia umowy: 12.04.2020, Kielce',
    'Data i miejsce urodzenia Kandydata podaje się w CV.',
    'Zapraszam na urodziny w sobotę 12.05.2024 o 18:00.',
  ]);
});
test('K54: miasto w formie zależnej spoza słownika, WERSALIKAMI po kodzie i adresie, w wierszu CSV', () => {
  masked([
    ['Jan Nowak, zam. w Białymstoku, wnosi o...', `${N}, zam. w ${C}, wnosi o...`],
    ['zam. w Siedlcach', `zam. w ${C}`],
    ['UL. LIPOWA 14, 26-900 KOZIENICE', `${A}, ${KOD} ${C}`],
    ['JAN KOWALSKI / UL. LIPOWA 14 / 26-900 KOZIENICE', `${N} / ${A} / ${KOD} ${C}`],
    ['UL. LIPOWA 7, KRAKÓW', `${A}, ${C}`],
    ['33-300 NOWY SĄCZ', `${KOD} ${C}`],
    ['00-950 WARSZAWA 1', `${KOD} ${C} 1`],
    ['Nowak;Jan;ul. Długa 5;00-001;Warszawa', `${N};Jan;${A};${KOD};${C}`],
    ['Adres: ul. Długa 5, 00-001, Warszawa.', `Adres: ${A}, ${KOD}, ${C}.`],
    ['Nowak;Jan;ul. Długa 5;Warszawa', `${N};Jan;${A};${C}`],
  ]);
  keep([
    'Spotkanie w Białymstoku odbyło się wczoraj.',
    'Sąd Apelacyjny w Białymstoku oddalił apelację.',
    'Huta Stalowa Wola S.A. ogłosiła przetarg.',
    'SĄD REJONOWY W KOZIENICACH',
    'KOZIENICE, DNIA 12.03.2024 R.',
    'Koszt naprawy wyniesie 10-200 PLN brutto.',
    'Spotkanie w Gdańsku, potem Warszawa, Kraków; Poznań.',
  ]);
  masked([
    ['Faktura 12-345 VAT', `Faktura ${KOD} VAT`],
    ['Partia 11-222 ZUS RCA przekazana.', `Partia ${KOD} ZUS RCA przekazana.`],
    ['KOD POCZTOWY: 00-001 POCZTA: WARSZAWA', `KOD POCZTOWY: ${KOD} POCZTA: WARSZAWA`],
    ['00-238 POCZTA WARSZAWA', `${KOD} POCZTA WARSZAWA`],
    ['kod;kraj\n00-001;Polska', `kod;kraj\n${KOD};Polska`],
    ['Kody 00-001, 00-002 i 00-003, Warszawa zgłosiła awarię.', `Kody ${KOD}, ${KOD} i ${KOD}, Warszawa zgłosiła awarię.`],
    ['00-001,Polska Grupa Energetyczna', `${KOD},Polska Grupa Energetyczna`],
  ]);
});
test('K55: „ul." sklejone z nazwą ulicy', () => {
  masked([
    ['zam. UL.LIPOWA 14/3', `zam. ${A}`],
    ['zam. ul.Długa 5/3, 00-950 Warszawa', `zam. ${A}, ${KOD} ${C}`],
    ['przy ul.Lipowej 14 w Krakowie', `przy ${A} w ${C}`],
    ['{"adres":"ul.Lipowa 14/3"}', `{"adres":"${A}"}`],
    ['ul.Jana Kowalskiego 5', A],
    ['zam. UI.LIP0WA 14', `zam. ${A}`],
  ]);
  keep([
    'Remont ul.Lipowej potrwa do maja.',
    'ul.Lipowa jest zamknięta od 2020 r.',
    'Smith et al.Nature 12, 345.',
    'Pokój dla 2 os.Cena 350 zł za noc.',
    'Kupiłem to na allegro.pl.W 2020 roku zwróciłem towar.',
    'os.Exit(1)',
    'plik: skan_ul.Długa 5.pdf',
    'Paul.Smith 5',
    'Mam ul Dadanta 10 ramkowy w pasiece.',
    'Patronem ul.Jana Kilińskiego jest szewc.',
  ]);
});
test('K57: karta płatnicza po „number", „o numerze" i w kluczu zrośniętym', () => {
  const NK = '[NR-KARTY]';
  masked([
    ['Card number: 4532 0151 1283 0366\n"card_number": "4532015112830366"\nzapłacono kartą o numerze 4532 0151 1283 0366', `Card number: ${NK}\n"card_number": "${NK}"\nzapłacono kartą o numerze ${NK}`],
    ['karta o nr 4532 0151 1283 0366', `karta o nr ${NK}`],
    ['{"cardNumber": "4532015112830366"}', `{"cardNumber": "${NK}"}`],
    ['card_no: 4532015112830366', `card_no: ${NK}`],
  ]);
  keep([
    'IMEI: 356938035643809',
    'Numer zamówienia: 4532015112830366',
    'umowa o numerze 4532015112830366',
    'card number: 4532 0151 1283 0367',
    'Discard number 4532015112830366',
    'scorecard number 4532015112830366',
    'kartą o numerze kończącym się na 0366',
    'Karta Dużej Rodziny nr 123456',
    'cardNumberMasked: ************0366',
  ]);
});

// ── Partia b5, poprawki po weryfikacji (runda 1) ───────────────────────────────
test('b5 r1, K43: kod silnika za modelem, temat ogłoszenia na tablicy, skrót z rokiem w wyliczeniu, „numerze rejsu"', () => {
  keep([
    'samochodem marki Volkswagen Golf GTI 1800 kierował',
    'samochód marki Renault Master DCI 2300',
    'Motocykl marki Suzuki V-Strom DL 1000, rok produkcji 2006.',
    'motocykl marki Honda Fireblade CBR 1100 XX',
    'Ogłoszenie na tablicy o PIT 2024 zostało zdjęte.',
    'Obwieszczenie wywieszono na tablicy pod RPO 2021.',
    'Informację na tablicy o RPO 2021-2027 zaktualizowano.',
    'Reklamacja lotu o numerze rejsu LO 3925.',
    'Lot z numerem rejsu FR 1234 był opóźniony.',
    'Instytucja wpisana do rejestru pod numerem rejestrowym RIK 12345.',
    'wpisany do rejestru zabytków pod numerem rejestru KL 12345',
  ]);
  masked([
    ['samochód marki Skoda Octavia TSI 1400 o nr rej. WE 12345', `samochód marki Skoda Octavia TSI 1400 o nr rej. ${RJ}`],
    ['samochodem marki Toyota Yaris WE 12345 kierowała', `samochodem marki Toyota Yaris ${RJ} kierowała`],
    ['pojazdem marki Volkswagen Golf GD 4567K', `pojazdem marki Volkswagen Golf ${RJ}`],
    ['pojazd marki Ford Transit WPI 1234', `pojazd marki Ford Transit ${RJ}`],
    ['Tablica o numerze WE 12345 wisi na bramie.', `Tablica o numerze ${RJ} wisi na bramie.`],
    ['Pojazd nr rej. WE 12345; OC 2024 ważne', `Pojazd nr rej. ${RJ}; OC 2024 ważne`],
    ['nr rej. WE 12345 / PZU 2024', `nr rej. ${RJ} / PZU 2024`],
    ['nr rej. WE 12345; SN 2020 r. orzekł', `nr rej. ${RJ}; SN 2020 r. orzekł`],
    ['nr rej. WE 12345 / WGM 1234A', `nr rej. ${RJ} / ${RJ}`],
    ['pojazd o numerze rejestracyjnym WE 12345', `pojazd o numerze rejestracyjnym ${RJ}`],
    ['pojazdem o numerze rej. WE 12345', `pojazdem o numerze rej. ${RJ}`],
    ['pojazd o numerze rejestracji WE 12345', `pojazd o numerze rejestracji ${RJ}`],
  ]);
});
test('b5 r1, K42: „nr" po przymiotniku i liczbie mnogiej to numer sprawy, a odrzucona kotwica „kontakt nr" nie zjada telefonu za nią', () => {
  keep([
    'Przyjęto zgłoszenie telefoniczne nr 512345678 dotyczące awarii.',
    'Zgłoszenie telefoniczne nr 202410001 zarejestrowano w systemie.',
    'Umowa telefoniczna nr 512345678 z dnia 12.03.2024',
    'Zakup telefonów nr 512 345 678',
    'Faktura za telefony nr 512 345 678',
    'Abonament telefoniczny nr 512 345 678',
    'Zgłoszenie przyjęto telefonicznie pod nr 512345678.',
    'Dotyczy kontaktu nr 123456789 w CRM.',
  ]);
  masked([
    ['Kontaktowy nr: 600 700 800, tel. 22 843 21 09', `Kontaktowy nr: ${T}, tel. ${T}`],
    ['Kontakt nr 512 345 678, tel. 22 843 21 09', `Kontakt nr 512 345 678, tel. ${T}`],
    ['Podaję kontaktowy nr 600 700 800 oraz tel. 22 843 21 09.', `Podaję kontaktowy nr 600 700 800 oraz tel. ${T}.`],
    ['Dotyczy kontaktu nr 123456789, tel. 22 843 21 09', `Dotyczy kontaktu nr 123456789, tel. ${T}`],
    ['Kontakt nr 512 345 678, kontakt nr 22 843 21 09, tel. 22 843 21 08', `Kontakt nr 512 345 678, kontakt nr 22 843 21 09, tel. ${T}`],
    ['Kontakt nr: 22 843 21 09', `Kontakt nr: ${T}`],
    ['Telefony: nr 22 843 21 09', `Telefony: nr ${T}`],
    ['Telefonem nr 600 700 800', `Telefonem nr ${T}`],
    ['telefonicznie: 22 843 21 09', `telefonicznie: ${T}`],
    // „Telefony" na początku wiersza to nagłówek listy, a nie towar
    ['Telefony nr 600 700 800 i 601 702 803', `Telefony nr ${T} i ${T}`],
  ]);
  masked([['Kontakt nr 512 345 678, tel. 22 843 21 09', `Kontakt nr 512 345 678, tel. ${T}`]], { pseudonyms: true });
});
test('b5 r1, K50: za nazwą organizacji bez roli imię i nazwisko w mianowniku to patron', () => {
  keep(['Stowarzyszenie Przyjaciół Szkoły Adam Mickiewicz', 'Towarzystwo Miłośników Ziemi Jan Kochanowski']);
  masked([
    ['Główny Księgowy Spółki Katarzyna Lis', `Główny Księgowy Spółki ${N}`],
    ['Prezes Fundacji Rozwoju Adam Nowak', `Prezes Fundacji Rozwoju ${N}`],
    ['Kierownik Działu Kadr Grzegorz Mazur', `Kierownik Działu Kadr ${N}`],
  ]);
});
test('b5 r1, K49: po „z domu" i „z d." tylko mianownik — przymiotnik, rzeczownik rodzinny i narzędnik to nie nazwisko panieńskie', () => {
  masked([
    ['Anna Kowalska z domu Polskiego', `${N} z domu Polskiego`],
    ['Anna Nowak z domu Pogodnej Jesieni', `${N} z domu Pogodnej Jesieni`],
    ['Kasia Kowal z domu Babci przyniosła ciasto.', `${N} z domu Babci przyniosła ciasto.`],
    ['Małoletni Kacper Lis z domu Państwa Wróblów został przeniesiony.', `Małoletni ${N} z domu Państwa Wróblów został przeniesiony.`],
    ['Pan Józef Mróz z domu Ludowego w Kępicach przywiózł rzeczy.', `Pan ${N} z domu Ludowego w Kępicach przywiózł rzeczy.`],
    ['Salę udostępniła Halina Grzyb z domu Strażaka w Pęcicach.', `Salę udostępniła ${N} z domu Strażaka w Pęcicach.`],
    ['Anna Nowak z domu Polonii w Pułtusku.', `${N} z domu Polonii w Pułtusku.`],
    ['Anna Nowak z domu Matki Bożej', `${N} z domu Matki Bożej`],
    ['Jan Kowalski z d. Pismem z dnia', `${N} z d. Pismem z dnia`],
    // inicjał drugiej osoby po „z" nie zostaje jawny obok maski
    ['Spotkanie Jana Kowalskiego z D. Nowakiem.', `Spotkanie ${N} z ${N}.`],
    ['Rozmowa z Janem Kowalskim z D. Nowak.', `Rozmowa z ${N} z ${N}.`],
    ['Anna Kowalska z domu Sikora', `${N} z domu ${N}`],
    ['Anna Kowalska z domu Gżegżółka', `${N} z domu ${N}`],
    ['EWELINA KRAWCZYK Z D. MAJEWSKA', `${N} Z D. ${N}`],
  ]);
  masked(
    [
      ['Spotkanie Jana Kowalskiego z D. Nowakiem.', 'Spotkanie [OSOBA-A] z [OSOBA-B].'],
      ['Magdalena Kaczmarek (z d. Sikora)', '[OSOBA-A] (z d. [OSOBA-B])'],
      ['EWELINA KRAWCZYK Z D. MAJEWSKA', '[OSOBA-A] Z D. [OSOBA-B]'],
    ],
    { pseudonyms: true },
  );
});
test('b5 r1, K45: nowe etykiety pól — wartość, która nie jest osobą, nagłówek tabeli w następnej linii, interpunkcja i klucz pseudonimu', () => {
  keep([
    'Imię i nazwisko ucznia\nKlasa',
    'Imię i nazwisko opiekuna prawnego\nCzytelny podpis',
    'Nazwisko i imię pracownika\nWynagrodzenie',
    'Imiona dziecka\nWiek',
    'Nazwisko ucznia\nŚrednia',
    'Imię i nazwisko opiekuna prawnego\nDom Dziecka w Teresinie',
    'Nazwisko osoby kontaktowej: Prezes Zarządu',
    'Imię i nazwisko osoby upoważnionej: Sekretarz Gminy',
    'Imię i nazwisko wnioskodawcy: Gmina Michałowice',
    'Imię i nazwisko osoby kontaktowej: Dział Kadr',
    'Imię i nazwisko pełnomocnika: Kancelaria Radcy Prawnego',
    'Imię i nazwisko wnioskodawcy: wpisać drukowanymi literami',
    'Imię i nazwisko ojca: nieustalone',
    'Nazwisko i imię pacjenta: NN',
    'Imię i nazwisko pacjenta: N.N.',
    'Imię i nazwisko matki: jak wyżej',
  ]);
  masked([
    ['Imię i nazwisko pacjenta: Jan Kowalski.\nPacjent Jan Kowalski zgłosił się.', `Imię i nazwisko pacjenta: ${N}.\nPacjent ${N} zgłosił się.`],
    ['Imię i nazwisko pacjenta\nJan Kowalski.', `Imię i nazwisko pacjenta\n${N}.`],
    ['Imię i nazwisko pełnomocnika: adw. Piotr Zając', `Imię i nazwisko pełnomocnika: adw. ${N}`],
    ['Lp.\nImię i nazwisko ucznia\nKlasa\nŚrednia\n1.\nJan Kowalski', `Lp.\nImię i nazwisko ucznia\nKlasa\nŚrednia\n1.\n${N}`],
    // runda 2: wartość z następnej linii musi mieć imię albo nazwisko ze słownika („Hans Gruber"
    // w następnym wierszu zostaje jawny jak przed partią — patrz test „b5 r2, K45")
    ['Imię i nazwisko opiekuna prawnego\nAnna Gruber', `Imię i nazwisko opiekuna prawnego\n${N}`],
    ['Nazwisko i imię pacjenta: Marszałek Anna', `Nazwisko i imię pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: jan kowalski', `Imię i nazwisko pacjenta: ${N}`],
  ]);
  masked(
    [
      ['Imię i nazwisko pacjenta: Jan Kowalski.\nPacjent Jan Kowalski zgłosił się.', 'Imię i nazwisko pacjenta: [OSOBA-A].\nPacjent [OSOBA-A] zgłosił się.'],
      ['Nazwisko i imię ucznia: Kuba Kowal\nNazwisko i imię dziecka: Kuba Lis', 'Nazwisko i imię ucznia: [OSOBA-A]\nNazwisko i imię dziecka: [OSOBA-B]'],
      ['Nazwisko i imię pacjenta: Hans Schmidt\nNazwisko i imię opiekuna: Hans Becker', 'Nazwisko i imię pacjenta: [OSOBA-A]\nNazwisko i imię opiekuna: [OSOBA-B]'],
      ['Imię i nazwisko pacjenta: Bondarenko Olena\nImię i nazwisko opiekuna: Kowal Olena', 'Imię i nazwisko pacjenta: [OSOBA-A]\nImię i nazwisko opiekuna: [OSOBA-B]'],
      ['Imię i nazwisko pacjenta: Nguyen Van Minh\nImię i nazwisko opiekuna: Tran Van Minh', 'Imię i nazwisko pacjenta: [OSOBA-A]\nImię i nazwisko opiekuna: [OSOBA-B]'],
      ['Imię i nazwisko pacjenta: Nguyen Thi Hoa\nPani Nguyen zgłosiła się.', 'Imię i nazwisko pacjenta: [OSOBA-A]\nPani [OSOBA-A] zgłosiła się.'],
      ['Nazwisko i imię pacjenta: Hans Gruber\nPan Gruber przyszedł.', 'Nazwisko i imię pacjenta: [OSOBA-A]\nPan [OSOBA-A] przyszedł.'],
      ['Imię i nazwisko wnioskodawcy: Mał-\ngorzata Kamińska\nImie i nazwisko: Małgorzata Kamińska', 'Imię i nazwisko wnioskodawcy: [IMIĘ I NAZWISKO]\ngorzata [OSOBA-A]\nImie i nazwisko: [OSOBA-A]'],
      ['Imię i nazwisko ucznia\nKlasa\nJan Kowalski', 'Imię i nazwisko ucznia\nKlasa\n[OSOBA-A]'],
    ],
    { pseudonyms: true },
  );
});
test('b5 r1, K53: data progowa w przepisie („… lub później") i „osobom urodzonym" to nie data osoby', () => {
  keep([
    'Kobiecie urodzonej 1 stycznia 1953 r. lub później przysługuje emerytura.',
    'Art. 15. 1. Świadczenie przysługuje matce lub ojcu dziecka urodzonego 1 stycznia 2016 r. lub później.',
    'Świadczenie przysługuje rodzicowi dziecka urodzonego w dniu 1 stycznia 2027 r. lub później.',
    'Zwolnienie przysługuje osobom urodzonym 31 grudnia 1950 r. lub wcześniej.',
    'Karta Seniora przysługuje osobie urodzonej 31 grudnia 1961 r. lub wcześniej.',
    'Bon przysługuje dziecku urodzonemu 1 stycznia 2027 r. lub później.',
    'Dzieciom urodzonym 12.03.2020 przysługuje dodatek.',
  ]);
  masked([
    ['z Janem Kowalskim urodzonym 12.03.1980 r.', `z ${N} urodzonym ${DU} r.`],
    ['ojcostwa dziecka urodzonego dnia 12 marca 2020 r. w Krakowie', `ojcostwa dziecka urodzonego dnia ${DU} r. w ${C}`],
    ['urodzona w dniu 12.03.1980 r. w Krakowie', `urodzona w dniu ${DU} r. w ${C}`],
    // „i później" to dalszy ciąg życiorysu, nie próg
    ['urodzona 12.03.1953 r. i później zamieszkała w Krakowie', `urodzona ${DU} r. i później zamieszkała w ${C}`],
  ]);
});
test('b5 r1, K54: etykieta pola po kodzie to nie miejscowość, a wieś wielowyrazowa WERSALIKAMI w bloku adresowym dostaje maskę w całości', () => {
  masked([
    ['ul. Lipowa 14, 26-900 TELEFON 600700800', `${A}, ${KOD} TELEFON ${T}`],
    ['ul. Długa 5, 00-001 DATA 12.03.2024', `${A}, ${KOD} DATA 12.03.2024`],
    ['UL. POLNA 2, 00-950 SKRYTKA POCZTOWA 12', `${A}, ${KOD} SKRYTKA POCZTOWA 12`],
    ['UL. LIPOWA 14\n26-900 ODBIÓR OSOBISTY', `${A}\n${KOD} ODBIÓR OSOBISTY`],
    ['UL. LIPOWA 14, 26-900 PACZKOMAT KOZ01M', `${A}, ${KOD} PACZKOMAT KOZ01M`],
    ['UL. LIPOWA 14, 05-300 STARA WIEŚ', `${A}, ${KOD} ${C}`],
    ['UL. LIPOWA 14, 05-300 NOWA WIEŚ WIELKA', `${A}, ${KOD} ${C}`],
    ['UL. LIPOWA 2, 62-530 KAZIMIERZ BISKUPI', `${A}, ${KOD} ${C}`],
    ['ul. Lipowa 2, 97-320 WOLA KRZYSZTOPORSKA', `${A}, ${KOD} ${C}`],
    ['UL. LIPOWA 14, 26-900 GŁOWACZÓW TEL. 600 700 800', `${A}, ${KOD} ${C} TEL. ${T}`],
    ['UL. LIPOWA 14 26-900 GŁOWACZÓW JAN KOWALSKI', `${A} ${KOD} ${C} ${N}`],
    ['UL. LIPOWA 14, 05-300 STARA WIEŚ JAN KOWALSKI', `${A}, ${KOD} ${C} ${N}`],
    ['UL. LIPOWA 14, 26-900 GŁOWACZÓW POW. KOZIENICKI', `${A}, ${KOD} ${C} POW. KOZIENICKI`],
    ['UL. LIPOWA 14, 26-900 KOZIENICE', `${A}, ${KOD} ${C}`],
  ]);
});
test('b5 r1, K55: sklejone „UI." bez etykiety adresu i „os."/„pl." bez spacji to nie skrót ulicy ani patrona', () => {
  keep(['Zmiana w UI.Panel 2.0', 'UI.Dashboard 10 widgetów', 'Moduł UI.Lista 3 elementy', 'mod.UI.Grid 12']);
  masked([
    ['zam. UI.LIP0WA 14', `zam. ${A}`],
    ['Obecnych 12 os.Halina Grzyb przewodniczyła.', `Obecnych 12 os.${N} przewodniczyła.`],
    ['Obecnych 12 os. Halina Grzyb przewodniczyła.', `Obecnych 12 os. ${N} przewodniczyła.`],
    ['Spis na stronie gmina.pl.Halina Grzyb, sekretarz', `Spis na stronie gmina.pl.${N}, sekretarz`],
    ['ul.Jana Kowalskiego 5', A],
  ]);
  masked([['Obecnych 12 os.Halina Grzyb przewodniczyła. Pani Grzyb podziękowała.', 'Obecnych 12 os.[OSOBA-A] przewodniczyła. Pani [OSOBA-A] podziękowała.']], { pseudonyms: true });
});
test('b5 r1, K52: „komórka" z kodem jednostki, kraj w drugiej linii adresu i rok przy prawie jazdy', () => {
  keep([
    '{"komorka": "120400"}',
    '<Komorka>120400</Komorka>',
    '{"nrKomorki": "120400"}',
    '{"komorka":"01-02-03"}',
    '{"addressLine2": "Polska", "prawoJazdy": "2010"}',
    '{"prawoJazdy": "2010-05-12"}',
  ]);
  masked([
    ['{"komorka": "600 700 800"}', `{"komorka": "${T}"}`],
    ['{"prawoJazdy": "01234/12/1234"}', '{"prawoJazdy": "[PRAWO-JAZDY]"}'],
    ['{"addressLine1": "Kościuszki 12/3", "addressLine2": "lok. 5"}', `{"addressLine1": "${A}", "addressLine2": "lok. 5"}`],
  ]);
});
test('Resztki b5 · osoba po roli: nazwa klubu z miastem, firma z imieniem, forma prawna i patron instytucji z przymiotnikiem zostają jawne', () => {
  keep([
    'Prezes Klubu Sportowego Lech Poznań zwołał zebranie.',
    'Prezes Klubu Sportowego Lech Poznań przesłał pismo.',
    'Pełnomocnik Zarządu Spółki Marek Trans Sp. z o.o.',
    'Pełnomocnik Zarządu Spółki Agata Meble S.A.',
    'Prezes Zarządu Firmy Adam Sp. z o.o.',
    'Dyrektor Handlowy Firmy Marek Sp. z o.o.',
    'Gminny Ośrodek Kultury Stefan Żeromski organizuje konkurs.',
    'Miejski Dom Kultury Adam Mickiewicz zaprasza.',
  ]);
  masked([
    ['Prezes Zarządu Spółki Lech Poznań S.A. Piotr Rutkowski podpisał umowę.', `Prezes Zarządu Spółki Lech Poznań S.A. ${N} podpisał umowę.`],
    ['Prezes Zarządu Spółki Marek Nowak podpisał.', `Prezes Zarządu Spółki ${N} podpisał.`],
    ['Dyrektor Gminnego Ośrodka Kultury Jan Kowalski zaprasza.', `Dyrektor Gminnego Ośrodka Kultury ${N} zaprasza.`],
  ]);
});
test('Resztki b5 · etykieta pola z dopełnieniem: instytucja, rola, forma prawna i nagłówek kolumny w następnej linii to nie osoba', () => {
  keep([
    'Imię i nazwisko opiekuna prawnego: Powiatowe Centrum Pomocy Rodzinie',
    'Imię i nazwisko opiekuna prawnego: Gminny Ośrodek Pomocy Społecznej',
    'Imię i nazwisko opiekuna prawnego: Rodzina Zastępcza',
    'Imię i nazwisko opiekuna prawnego: Matka',
    'Imię i nazwisko osoby kontaktowej: Recepcja',
    'Imię i nazwisko opiekuna prawnego: Miejski Ośrodek Pomocy Społecznej',
    'Imię i nazwisko wnioskodawcy: PGE Dystrybucja S.A.',
    'Imię i nazwisko ubezpieczonego: ZUS Oddział Siedlce',
    'Imię i nazwisko wnioskodawcy: Wspólnota Mieszkaniowa',
    'Imię i nazwisko wnioskodawcy: Gazeta Wyborcza',
    'Imię i nazwisko wnioskodawcy: Ochotnicza Straż Pożarna',
    'Imię i nazwisko pracownika: Kierowca',
    'LP.\nIMIĘ I NAZWISKO UCZNIA\nPODPIS RODZICA',
    'Imię i nazwisko ucznia\nGRUPA WIEKOWA',
    'Imię i nazwisko ucznia\nWychowawca Klasy',
    'Imię i nazwisko pacjenta\nLekarz Prowadzący\nRozpoznanie',
    'Imię i nazwisko dziecka\nGrupa Przedszkolna',
  ]);
  masked([
    ['Imię i nazwisko opiekuna prawnego: Anna Kowalska', `Imię i nazwisko opiekuna prawnego: ${N}`],
    ['Imię i nazwisko opiekuna prawnego: Ziółkowska Brygida', `Imię i nazwisko opiekuna prawnego: ${N}`],
    ['Imię i nazwisko ucznia\nJan Kowalski', `Imię i nazwisko ucznia\n${N}`],
    ['Imię i nazwisko ucznia\nAnna Zając', `Imię i nazwisko ucznia\n${N}`],
    ['Imię i nazwisko pełnomocnika: Kancelaria Piotr Zając', `Imię i nazwisko pełnomocnika: Kancelaria ${N}`],
  ]);
});
test('Resztki b5 · „z domu" przed nazwą placówki i przyimkiem, „z d." nie blokuje inicjału innej osoby', () => {
  masked([
    ['Jan Nowak z domu Ronalda McDonalda', `${N} z domu Ronalda McDonalda`],
    ['Jan Nowak z domu Wczasów Dziecięcych', `${N} z domu Wczasów Dziecięcych`],
    ['Spotkanie prowadziła Halina Grzyb z domu Pod Lipami w Wiśle.', `Spotkanie prowadziła ${N} z domu Pod Lipami w Wiśle.`],
    ['Jan Kowalski z domu Caritas w Radomiu.', `${N} z domu Caritas w Radomiu.`],
    ['Anna Nowak z domu Kowalska', `${N} z domu ${N}`],
    ['Anna Nowak z d. Kos. Rozmowa Jana Kowalskiego z D. Nowakiem.', `${N} z d. ${N}. Rozmowa ${N} z ${N}.`],
    ['EWELINA KRAWCZYK Z D. MAJEWSKA', `${N} Z D. ${N}`],
  ]);
});
test('Resztki b5 · miejscowość WERSALIKAMI po kodzie: ogon tylko z członów nazwy, bez przejścia przez tabulator', () => {
  masked([
    ['UL. DĘBOWA 7, 26-900 GŁOWACZÓW KOWAL-ZAJĄC ANNA', `${A}, ${KOD} ${C} KOWAL-ZAJĄC ANNA`],
    ['UL. POLNA 5, 26-910 MAGNUSZEW ZAMELDOWANY OD 2010 R.', `${A}, ${KOD} ${C} ZAMELDOWANY OD 2010 R.`],
    ['JAN KOWALSKI\tUL. POLNA 3\t08-110 GROCHÓWKA\tOBRĘB 0007\tDZ. 45/6', `${N}\t${A}\t${KOD} ${C}\tOBRĘB 0007\tDZ. 45/6`],
    ['UL. POLNA 3, 05-300 STARA WIEŚ', `${A}, ${KOD} ${C}`],
    ['UL. POLNA 3, 26-900 GŁOWACZÓW KOWALSKI JAN', `${A}, ${KOD} ${C} ${N}`],
  ]);
});
test('Resztki b5 · tablica: kod silnika z pojemnością, rejestracja pisma, powiat z rokiem w wyliczeniu i rejestr umów pod „nrRej"', () => {
  keep([
    'Samochód osobowy marki Volkswagen Golf TDI 1896 cm3, rok produkcji 2003.',
    'samochód marki Renault Clio DCI 1461',
    'Wniosek zarejestrowano pod numerem rejestracji RPW 12345/2026.',
    '{"nr_rej": "UM 1234", "nrRej": "ZP 2026"}',
  ]);
  masked([
    ['samochód marki Peugeot Boxer HDI 2198, nr rej. WLI 23C4', `samochód marki Peugeot Boxer HDI 2198, nr rej. ${RJ}`],
    ['samochód marki Opel Astra WPI 12345', `samochód marki Opel Astra ${RJ}`],
    ['pojazd o numerze rejestracyjnym WPI 12345', `pojazd o numerze rejestracyjnym ${RJ}`],
    ['nr rej. WPI 12345, WPI 2019', `nr rej. ${RJ}, ${RJ}`],
    ['nr rej. WPI 12345, OC 2024', `nr rej. ${RJ}, OC 2024`],
    ['{"nr_rej": "WPI 12345"}', `{"nr_rej": "${RJ}"}`],
    ['{"nrRejestracyjny": "WPI 12345"}', `{"nrRejestracyjny": "${RJ}"}`],
  ]);
});
test('Resztki b5 · telefon: numer inwentarzowy po „nr inw.", kwota w komórce arkusza i w zestawieniu kosztów', () => {
  keep([
    'Telefon nr inw. 012345678 – zużyty',
    'Fax nr fabr. 12 345 67 89',
    'W komórce 123 456 789 zł',
    'Usługi telefoniczne: 123 456 789 zł',
  ]);
  masked([
    ['Telefon nr 600 700 800', `Telefon nr ${T}`],
    ['Telefon nr inw. 600 700 800', `Telefon nr inw. ${T}`],
    ['Proszę dzwonić na komórkę 600 700 800.', `Proszę dzwonić na komórkę ${T}.`],
    ['Usługi telefoniczne: 600 700 800', `Usługi telefoniczne: ${T}`],
  ]);
});
test('Resztki b5 · próg „i później" w przepisie, celownik „ubezpieczonym" i patron po sklejonym „im."', () => {
  keep([
    'Emerytura przysługuje ubezpieczonym urodzonym 1 stycznia 1949 r.',
    'Matce urodzonej 1 stycznia 2004 r. i później przysługuje dodatek.',
    'kobiecie urodzonej 1 stycznia 1953 r. i później.',
    'Szkoła Podstawowa im.Henryka Sienkiewicza w Siedlcach.',
  ]);
  masked([
    ['Anna Nowak urodzona 12.03.1953 r. i później zamieszkała w Radomiu.', `${N} urodzona ${DU} r. i później zamieszkała w ${C}.`],
    ['Anna Nowak, urodzonej 1 stycznia 1953 r. w Radomiu', `${N}, urodzonej ${DU} r. w ${C}`],
  ]);
});
test('Resztki b5 · wiersz tabeli z brakami „NA" po etykiecie telefonu liczy się liniowo', () => {
  for (const kw of ['Telefon', 'Kontakt', 'tel.', 'Fax']) {
    const text = kw + '      NA'.repeat(16);
    expect(redactPII(text).redacted).toBe(text);
    expect(fastestMs(() => redactPII(text), 500)).toBeLessThan(500);
  }
}, LIMIT_TESTU_CZASU);
test('Resztki b4 · adres: niezgodny liczebnik, osoba przed adresem, „miejsc.", łącznik po numerze i metraż lokalu', () => {
  keep([
    'Na ul. Polnej 5 osób zostało rannych.',
    'Remont ul. Polnej 3 lata trwał.',
    'Parking ul. Polna 5 miejsc postojowych',
    'Przebudowa ul. Polnej i Leśnej 250 000,00 zł.',
    'Remont chodnika przy ul. Szkolnej i Kościelnej 15 000 zł.',
    'Odcinek ul. Jana z Kolna 1 500 000 zł',
    'Modernizacja w Alejach Lipowych 3 500,00 zł',
    'Rejon I: ul. Polna i Leśna 12.01.2026, 09.02.2026',
    'Rejon III: Aleje Lipowe 14.01.2026',
    'ul. Żwirki i Wigury 12.05.2026 r. zamknięcie',
    'Droga gminna ul. Polna i Leśna 1,25 km.',
    '1\t123456P\tul. Polna i Leśna\t1,25\tgminna',
    'Aleje Lipowe 0,8 km',
    'Remont ul. Polnej i Leśnej 15%',
    'Mieszkał w Alejach Ujazdowskich 3 miesiące.',
  ]);
  masked([
    ['Przy ul. Polnej 15 mieszkańcy skarżą się na hałas.', `Przy ${A} mieszkańcy skarżą się na hałas.`],
    ['W mieszkaniu przy ul. Leśnej 8 pokoje są zawilgocone.', `W mieszkaniu przy ${A} pokoje są zawilgocone.`],
    ['Przy ul. Polnej 5 osoby bezdomne nocują na klatce.', `Przy ${A} osoby bezdomne nocują na klatce.`],
    ['Przy ul. Polnej 5 pracownicy MOPS stwierdzili zaniedbania.', `Przy ${A} pracownicy MOPS stwierdzili zaniedbania.`],
    ['Wnioskodawczyni mieszka przy ul. Lipowej 12 dzieci uczęszczają do szkoły nr 5.', `Wnioskodawczyni mieszka przy ${A} dzieci uczęszczają do szkoły nr 5.`],
    ['Lokale przy ul. Polnej 5 i Leśnej 7 są własnością Jana Kowalskiego.', `Lokale przy ${A} i ${A} są własnością ${N}.`],
    ['Mieszkam przy ul. Polnej i Leśnej 12.', `Mieszkam przy ${A}.`],
    ['Mieszkam przy ul. 3 Maja 5.', `Mieszkam przy ${A}.`],
    ['Jan Kowalski, ul. Polna 5 miejsc. Warszawa', `${N}, ${A} miejsc. Warszawa`],
    ['Najem lokalu przy ul. Rynek 5 lokal 38,5 m2.', `Najem lokalu przy ${A} lokal 38,5 m2.`],
    ['ul. Rynek 7, lokal 32,4 m2, parter', `${A}, lokal 32,4 m2, parter`],
    ['ul. Rynek 7, lok. 32,4 m2', `${A}, lok. 32,4 m2`],
    ['ul. Rynek 7, lokal 3', `${A}`],
    ['ul. Długa 5 m. 3, 80-827 Gdańsk', `${A}, ${KOD} ${C}`],
    ['Jan Kowalski, ul. Leśna 3 osoby.', `${N}, ${A} osoby.`],
    ['Anna Nowak ul. Polna 5 osób', `${N} ${A} osób`],
    ['Dłużnik Jan Kowalski, ul. Leśna 12 miesięcy zalega z czynszem', `Dłużnik ${N}, ${A} miesięcy zalega z czynszem`],
  ]);
});
test('Resztki b4 · adres ze słabym prefiksem: kwota, data, ułamek i procent za nazwą ulic to nie numer domu', () => {
  keep([
    'Przebudowa ul. Polnej i Leśnej 250 000,00 zł.',
    'Remont chodnika przy ul. Szkolnej i Kościelnej 15 000 zł.',
    'Odcinek ul. Jana z Kolna 1 500 000 zł',
    'Modernizacja w Alejach Lipowych 3 500,00 zł',
    'Rejon I: ul. Polna i Leśna 12.01.2026, 09.02.2026',
    'Rejon III: Aleje Lipowe 14.01.2026',
    'ul. Żwirki i Wigury 12.05.2026 r. zamknięcie',
    'Droga gminna ul. Polna i Leśna 1,25 km.',
    '1\t123456P\tul. Polna i Leśna\t1,25\tgminna',
    'Aleje Lipowe 0,8 km',
    'Remont ul. Polnej i Leśnej 15%',
  ]);
});
test('Resztki b4 · formularz spłaszczony do wiersza: każde pole adresowe osobno, etykiety następnych pól zostają', () => {
  keep([
    '17. Ulica:  18. Nr domu:  19.',
  ]);
  masked([
    ['Numer budynku: 7 PESEL: 85031412347', `Numer budynku: ${A} PESEL: [PESEL]`],
    ['Numer budynku: 12 Data: 2026-10-15', `Numer budynku: ${A} Data: 2026-10-15`],
    ['Numer budynku: 7 Telefon: 601222333', `Numer budynku: ${A} Telefon: ${T}`],
    ['Numer budynku: 7', `Numer budynku: ${A}`],
    ['04. Ulica: Warszawska  05. Nr domu: 31  06. Nr lokalu: 4', `04. Ulica: ${A}  05. Nr domu: ${A}  06. Nr lokalu: ${A}`],
  ]);
});
test('Resztki b4 · nazwisko dwuczłonowe z obcym drugim członem w całości pod maską', () => {
  keep([
    'Województwo Kujawsko-Pomorskie ogłosiło konkurs.',
    'Choroba Leśniowskiego-Crohna w wywiadzie.',
  ]);
  masked([
    ['Świadek Kowalczyk-Müller zeznała.', `Świadek ${N} zeznała.`],
    ['Pozwany Kowalczyk-Müller nie stawił się.', `Pozwany ${N} nie stawił się.`],
    ['Wezwano Zielińską-Šimek na rozprawę.', `Wezwano ${N} na rozprawę.`],
  ]);
});
test('Resztki b4 · imię z końca wiersza po przecinku za całą osobą należy do nazwiska z następnego wiersza', () => {
  masked([
    ['Świadkowie: Anna Nowak, Jan\nKowalski', `Świadkowie: ${N}, ${N}`],
    ['Członkowie rodziny: Maria Kowalska, Zofia\nKowalska, Piotr Kowalski.', `Członkowie rodziny: ${N}, ${N}, ${N}.`],
    ['W imieniu pozwanego: Anna Nowak; Piotr\nWiśniewski', `W imieniu pozwanego: ${N}; ${N}`],
    ['Świadkowie: Nowak Anna, Jan\nKowalski', `Świadkowie: ${N}, ${N}`],
    ['Kowalski;Jan\nNowak', `${N};Jan\n${N}`],
    ['Dzieci: Zofia Nowak Antoni\nPawlak', `Dzieci: ${N} Antoni\n${N}`],
  ]);
});
test('Resztki b4 · pseudonim po „Pan/Pani" z nazwiska, nie z imienia, członu środkowego ani marki', () => {
  masked([
    ['Pan Lis Citroëna nie oddał', `Pan ${N} Citroëna nie oddał`],
    ['Pan Nguyen Van W Warszawie był', `Pan ${N} W Warszawie był`],
  ]);
  masked(
    [
      ['Pani Schröder Anna i Pani Müller Anna złożyły wnioski.', 'Pani [OSOBA-A] i Pani [OSOBA-B] złożyły wnioski.'],
      ['Pani Schröder Anna zeznała. Pani Schröder podpisała.', 'Pani [OSOBA-A] zeznała. Pani [OSOBA-A] podpisała.'],
      ['Pani Kowalska Anna i Pani Nowak Anna złożyły wnioski.', 'Pani [OSOBA-A] i Pani [OSOBA-B] złożyły wnioski.'],
      ['Pan Jan Kowalski zeznał. Pan Kowalski podpisał.', 'Pan [OSOBA-A] zeznał. Pan [OSOBA-A] podpisał.'],
      ['Pan Nguyễn Văn Hùng i Pan Trần Văn Nam podpisali umowę.', 'Pan [OSOBA-A] i Pan [OSOBA-B] podpisali umowę.'],
      ['Pan Nguyễn Văn Hùng zeznał. Pan Nguyễn odmówił podpisu.', 'Pan [OSOBA-A] zeznał. Pan [OSOBA-A] odmówił podpisu.'],
      ['Pan Nagy László zeznał. Pan Nagy podpisał protokół.', 'Pan [OSOBA-A] zeznał. Pan [OSOBA-A] podpisał protokół.'],
      ['Pani Kovács Éva i Pani Szabó Éva złożyły wnioski.', 'Pani [OSOBA-A] i Pani [OSOBA-B] złożyły wnioski.'],
      ['Pan Nowak Škoda\nPan Lis Škoda', 'Pan [OSOBA-A] Škoda\nPan [OSOBA-B] Škoda'],
      ['Czy Pan Nowak Škodę sprzedał? Pan Nowak odmówił odpowiedzi.', 'Czy Pan [OSOBA-A] Škodę sprzedał? Pan [OSOBA-A] odmówił odpowiedzi.'],
      ['Pani Mróz Müllerowi przekazała dokumenty. Pani Mróz podpisała.', 'Pani [OSOBA-A] Müllerowi przekazała dokumenty. Pani [OSOBA-A] podpisała.'],
    ],
    { pseudonyms: true },
  );
});
test('Resztki b3 · zamieszkanie: zdanie ogólne z przydawką albo okolicznikiem przed markerem, mała liczba osób to skład gospodarstwa', () => {
  keep([
    'Obywatele Ukrainy mieszkający w Lublinie mogą złożyć wniosek.',
    'Pracownicy sezonowi mieszkający w Poznaniu otrzymają dodatek.',
    'Seniorzy samotnie mieszkający w Łodzi otrzymają pomoc.',
    'Polacy coraz częściej mieszkają w Warszawie.',
    'Osoba niepełnosprawna mieszkająca w Krakowie może złożyć wniosek.',
    'Rodzina wielodzietna mieszkająca w Lublinie otrzyma bon.',
    'Ludzie mieszkają w Warszawie coraz dłużej.',
    'Ludzie mieszkający w Warszawie płacą więcej.',
    'Młodzi ludzie coraz częściej mieszkają w Warszawie.',
    'Ludzie mieszkający w Kutnie narzekają na smog.',
    'Zamieszkuje w Krakowie ok. 800 tys. osób.',
  ]);
  masked([
    ['Pozwani mieszkają w Lublinie.', `Pozwani mieszkają w ${C}.`],
    ['Wnioskodawcy mieszkają w Lublinie.', `Wnioskodawcy mieszkają w ${C}.`],
    ['Jego rodzice mieszkają w Lublinie.', `Jego rodzice mieszkają w ${C}.`],
    ['Dzieci wnioskodawczyni mieszkają w Lublinie.', `Dzieci wnioskodawczyni mieszkają w ${C}.`],
    ['Wnioskodawczyni zamieszkała w Gdańsku 3 osoby na utrzymaniu.', `Wnioskodawczyni zamieszkała w ${C} 3 osoby na utrzymaniu.`],
    ['zam. Gdańsk 3 osoby', `zam. ${C} 3 osoby`],
    ['Miejsce zamieszkania: Gdańsk 4 osoby', `Miejsce zamieszkania: ${C} 4 osoby`],
    ['zam. w Lublinie 2 osoby w domu', `zam. w ${C} 2 osoby w domu`],
    ['Mieszka w Sopocie 3 dzieci', `Mieszka w ${C} 3 dzieci`],
    ['Z wnioskodawczynią mieszka w Lublinie 3 dzieci.', `Z wnioskodawczynią mieszka w ${C} 3 dzieci.`],
  ]);
});
test('Resztki b3 · głowa nazwy i przymiotnik-nazwisko: czasownik osobowy, osoba znana z pisma, grafik dyżurów i kolumny wyrównane spacjami', () => {
  keep([
    'Noc Świętojańska odbędzie się w sobotę.',
    'Pokój Westfalski podpisano w 1648 r.',
    'Las Kabacki zamknięto dla ruchu.',
    'Puszcza Białowieska jest piękna.',
  ]);
  masked([
    ['Noc Brzozowska spędziła w celi.', `Noc ${N} spędziła w celi.`],
    ['Noc Brzozowska spędziła na oddziale.', `Noc ${N} spędziła na oddziale.`],
    ['Rano  Sosnowska  Oddział Wewnętrzny', `Rano  ${N}  Oddział Wewnętrzny`],
    ['Tak  Gzowski  Urząd Miasta', `Tak  ${N}  Urząd Miasta`],
    ['Dzień   Lisiecki   Oddział Pediatrii', `Dzień   ${N}   Oddział Pediatrii`],
    ['Noc      Brzozowska', `Noc      ${N}`],
    ['12.06  Noc  Wąsowska  OIOM', `12.06  Noc  ${N}  OIOM`],
    ['Pacjentka Anna Lisiecka przyjęta. Noc Lisiecka przespała spokojnie.', `Pacjentka ${N} przyjęta. Noc ${N} przespała spokojnie.`],
    ['Grafik: Dzień Lisiecka, Noc Brzozowska', `Grafik: Dzień ${N}, Noc ${N}`],
    ['12.05.2024 Noc Gzowska SOR', `12.05.2024 Noc ${N} SOR`],
    ['Noc Gzowska spędziła w szpitalu.', `Noc ${N} spędziła w szpitalu.`],
    ['Pokój Lisiecki opuścił o 10:00.', `Pokój ${N} opuścił o 10:00.`],
    ['Zamek Brzozowski wymienił sam.', `Zamek ${N} wymienił sam.`],
    ['Las Gzowski sprzedał w 2019 r.', `Las ${N} sprzedał w 2019 r.`],
    ['Kościół Mariacki odwiedził Zygmunt Kowalski.', `Kościół Mariacki odwiedził ${N}.`],
  ]);
  masked(
    [
      ['Pacjentka Anna Lisiecka przyjęta. Noc Lisiecka przespała spokojnie.', 'Pacjentka [OSOBA-A] przyjęta. Noc [OSOBA-A] przespała spokojnie.'],
    ],
    { pseudonyms: true },
  );
});
test('Resztki b3 · nazwisko właściciela przed formą firmy, nazwisko dwuczłonowe po roli z urzędem, nazwa szpitala po „Pana"', () => {
  keep([
    'Do Pana Dyrektora Szpitala Bielańskiego',
    'Odwiedziliśmy Biebrzański Park Narodowy.',
  ]);
  masked([
    ['Również Brzozowski Spółka Jawna złożyła ofertę.', `Również ${N} Spółka Jawna złożyła ofertę.`],
    ['Potem Lisiecki Kancelaria Adwokacka odpisała.', `Potem ${N} Kancelaria Adwokacka odpisała.`],
    ['Dziś Gzowski Zakład Usługowy otworzył punkt.', `Dziś ${N} Zakład Usługowy otworzył punkt.`],
    ['Szanowna Pani Dyrektor Szkoły Kowalska-Nowak', `Szanowna Pani Dyrektor Szkoły ${N}`],
    ['Pan Komendant Policji Kowalski-Nowak', `Pan Komendant Policji ${N}`],
    ['Do Pani Dyrektor Przedszkola Lewandowska-Wójcik', `Do Pani Dyrektor Przedszkola ${N}`],
  ]);
});
test('Resztki b3 · zdrobnienie-nazwisko w notatce kadrowej i pielęgniarskiej, rzeczownik przy przedmiocie', () => {
  keep([
    'Kluczyk do skrzynki leży na biurku.',
    'Mieczyk ogrodowy kwitnie w lipcu.',
    'Kluczyk w zamku się zaciął.',
  ]);
  masked([
    ['Mieczyk zatrudniony od 01.02.2010 r. na stanowisku magazyniera.', `${N} zatrudniony od 01.02.2010 r. na stanowisku magazyniera.`],
    ['Kluczyk z działu kadr potwierdził nieobecność.', `${N} z działu kadr potwierdził nieobecność.`],
    ['Mieczyk przytomny, w kontakcie logicznym.', `${N} przytomny, w kontakcie logicznym.`],
    ['Kluczyk na zwolnieniu lekarskim do piątku.', `${N} na zwolnieniu lekarskim do piątku.`],
    ['Krzaczyk od 2015 r. pracuje w firmie.', `${N} od 2015 r. pracuje w firmie.`],
  ]);
});
test('Resztki b3 · wartość pod „name"/„osoba": imię i nazwisko małymi literami, rola będąca nazwiskiem', () => {
  keep([
    '{"name": "kalina koralowa"}',
    '{"name": "róża pustyni"}',
    '{"osoba": "Sędzia"}',
  ]);
  masked([
    ['{"name": "ewa pietka"}', `{"name": "${N}"}`],
    ['<osoba>jan wolny</osoba>', `<osoba>${N}</osoba>`],
    ['<name>joanna kępka</name>', `<name>${N}</name>`],
    ['{"name": "marek siwko"}', `{"name": "${N}"}`],
    ['{"osoba": "ewa pietka"}', `{"osoba": "${N}"}`],
    ['{"osoba": "ewa dudka"}', `{"osoba": "${N}"}`],
    ['<osoba>jan sitko</osoba>', `<osoba>${N}</osoba>`],
    ['{"name": "jan sitko"}', `{"name": "${N}"}`],
    ['{"name": "anna rybka"}', `{"name": "${N}"}`],
    ['{"osoba": "Marszałek"}', `{"osoba": "${N}"}`],
    ['<osoba>Marszałek</osoba>', `<osoba>${N}</osoba>`],
    ['{"osoba": "Dziadek"}', `{"osoba": "${N}"}`],
    ['{"osoba": "Wójt"}', `{"osoba": "${N}"}`],
  ]);
});
test('Resztki b3 · strona postępowania i komórka CSV wygrywają ze stoplistą przymiotników i nazw mieszkańców', () => {
  keep([
    'Poleski Park Narodowy jest otwarty.',
    'Senacki projekt ustawy trafił do Sejmu.',
    'Strażacki sprzęt kupiono w maju.',
    'Kazimierz Dolny leży nad Wisłą.',
  ]);
  masked([
    ['Świadek Poleski zeznał, że nic nie widział.', `Świadek ${N} zeznał, że nic nie widział.`],
    ['Pozwany Poleski nie stawił się.', `Pozwany ${N} nie stawił się.`],
    ['1;Poleski Marek;ul. Leśna 7;Włodawa', `1;${N};${A};Włodawa`],
    ['Wnioskodawca: Kazimierz Dolny, ul. Polna 3', `Wnioskodawca: ${N}, ${A}`],
    ['Postępowanie wobec dłużnika Bartnicza.', `Postępowanie wobec dłużnika ${N}.`],
    ['1\tAnna\tWarszawa\tul. Długa 5', `1\tAnna\t${C}\t${A}`],
    ['2;Poleski;Adam;Kraków', `2;${N};Adam;Kraków`],
    ['4;Duńczyk;Piotr;Kraków', `4;${N};Piotr;Kraków`],
    ['Świadek Strażacki zeznał', `Świadek ${N} zeznał`],
  ]);
});
test('Resztki b3 · „św." jako świadek: samo nazwisko, czynność procesowa, osoba za patronem; patron w całości', () => {
  keep([
    'Parafia pw. św. Rafała Kalinowskiego w Krakowie',
    'W kaplicy św. Rocha odprawiono mszę.',
    'Kościół św. Jana Chrzciciela',
    'Przy figurze Pana Jezusa Frasobliwego stał krzyż.',
    'Kościół św. Antoniego Padewskiego w Poznaniu.',
  ]);
  masked([
    ['W kaplicy przesłuchano św. Jana Kowalskiego.', `W kaplicy przesłuchano św. ${N}.`],
    ['Zdarzenie w kaplicy szpitalnej. Przesłuchano św. Jana Kowalskiego.', `Zdarzenie w kaplicy szpitalnej. Przesłuchano św. ${N}.`],
    ['W kaplicy św. Rocha Bednarz poświęcił bramę.', `W kaplicy św. Rocha ${N} poświęcił bramę.`],
    ['Do kościoła wraz ze św. Kowalskim wszedł sprawca.', `Do kościoła wraz ze św. ${N} wszedł sprawca.`],
    ['W kościele zeznania św. Nowaka.', `W kościele zeznania św. ${N}.`],
    ['Kradzież w kaplicy potwierdził podpis św. Kowalskiego.', `Kradzież w kaplicy potwierdził podpis św. ${N}.`],
    ['Parafia wezwała św. Wiśniewskiego.', `Parafia wezwała św. ${N}.`],
    ['Przy kościele Pana Jezusa Gzik rozdawał opłatki.', `Przy kościele Pana Jezusa ${N} rozdawał opłatki.`],
    ['W kaplicy św. Rocha Teresa Wróbel prowadzi Koło Różańcowe.', `W kaplicy św. Rocha ${N} prowadzi Koło Różańcowe.`],
  ]);
});
test('Resztki b3 · eponim tylko z właściwą głową, nazwisko osoby z pisma wygrywa z patronem mostu', () => {
  keep([
    'Objaw Babińskiego dodatni.',
    'Prątki Kocha wykryto w plwocinie.',
    'Most Gzowskiego otwarto.',
    'Korek na moście Łazienkowskim od rana.',
  ]);
  masked([
    ['Zgłoszenie od kierownika linii Pawlika.', `Zgłoszenie od kierownika linii ${N}.`],
    ['Zgłoszenie od kierownika linii Leśniowskiego.', `Zgłoszenie od kierownika linii ${N}.`],
    ['Wniosek operatora linii Babińskiego.', `Wniosek operatora linii ${N}.`],
    ['Pismo mistrza linii Kocha.', `Pismo mistrza linii ${N}.`],
    ['Pacjent Jan Pawlik przyjęty na oddział. Objawy Pawlika ustąpiły po leczeniu.', `Pacjent ${N} przyjęty na oddział. Objawy ${N} ustąpiły po leczeniu.`],
    ['Jan Gzowski uciekał przed policją. Na moście Gzowskiego zatrzymał patrol.', `${N} uciekał przed policją. Na moście ${N} zatrzymał patrol.`],
    ['Pacjent Babiński odwołał wizytę. Odruch Babińskiego dodatni.', `Pacjent ${N} odwołał wizytę. Odruch Babińskiego dodatni.`],
  ]);
});
test('Resztki b3 · patron po gołym „im" przy obiekcie i skrócie placówki, etykieta faktury za miejscowością', () => {
  keep([
    'Kierownik Oddziału im Józefa Babińskiego potwierdził przyjęcie.',
    'ZSO im Jana Kochanowskiego',
    'III LO im Adama Mickiewicza',
    'MOPS im Haliny Nowak',
    'Park im Marii Konopnickiej',
    'Rondo im Romana Dmowskiego',
    'Kopalnia Soli im Jana Pawła II',
  ]);
  masked([
    ['48-210 Biała   Razem do zapłaty: 120,00 zł', `${KOD} ${C}   Razem do zapłaty: 120,00 zł`],
    ['86-170 Nowe   Sposób płatności: przelew', `${KOD} ${C}   Sposób płatności: przelew`],
    ['86-170 Nowe Termin płatności: 14 dni', `${KOD} ${C} Termin płatności: 14 dni`],
    ['89-320 Wysoka Wartość netto: 340,00', `${KOD} ${C} Wartość netto: 340,00`],
    ['Pomógł im Jan Kowalski.', `Pomógł im ${N}.`],
  ]);
});
test('Resztki, poprawki po weryfikacji · osoba po roli i instytucji, data urodzenia po przyimku, tablica „numerem rejestracji"', () => {
  masked([
    ['Prezes Zarządu Spółki Anna Wrona', `Prezes Zarządu Spółki ${N}`],
    ['Dyrektor Oddziału Banku Marek Sikora', `Dyrektor Oddziału Banku ${N}`],
    ['Pełnomocnik Zarządu Spółki Marek Sroka podpisał umowę.', `Pełnomocnik Zarządu Spółki ${N} podpisał umowę.`],
    ['Za Zarząd: Prezes Zarządu Spółki Anna Wrona, Członek Zarządu Jan Kos', `Za Zarząd: Prezes Zarządu Spółki ${N}, Członek Zarządu ${N}`],
    ['Sąd ustanowił opiekuna nad ubezwłasnowolnionym urodzonym 12.03.1950 r. w Kielcach.', `Sąd ustanowił opiekuna nad ${S} urodzonym ${DU} r. w ${M}.`],
    ['Orzeczenie wydano o ubezpieczonym urodzonym 3.03.1960 r.', `Orzeczenie wydano o ubezpieczonym urodzonym ${DU} r.`],
    ['Sprawa toczy się przed skazanym urodzonym 3.03.1980 r.', `Sprawa toczy się przed skazanym urodzonym ${DU} r.`],
    ['o numerze rejestracji WX 12345', `o numerze rejestracji ${RJ}`],
    ['W numerach rejestracji WX 12345 i WY 54321 błąd.', `W numerach rejestracji ${RJ} i ${RJ} błąd.`],
    ['Auto (numerem rejestracji GD 1234A) zaparkowano', `Auto (numerem rejestracji ${RJ}) zaparkowano`],
    ['{"nrRejestracyjny": "RPO 2024"}', `{"nrRejestracyjny": "${RJ}"}`],
    ['{"nr_rej": "PIT 2024"}', `{"nr_rej": "${RJ}"}`],
  ]);
  keep([
    'Pełnomocnik Zarządu Spółki Marek Trans Sp. z o.o.',
    'Prezes Zarządu Spółki Adam Bud',
    'Emerytura przysługuje ubezpieczonym urodzonym 1 stycznia 1949 r.',
    'Pismo pod numerem rejestracji RPW 12345/2026 wpłynęło.',
    '{"tablica": "ZP 2026"}',
    'Na tablicy pod RPO 2021 widniał wpis.',
  ]);
});
test('Resztki, poprawki po weryfikacji · nazwisko na „-owa" pod etykietą, nazwisko panieńskie przed polem, formularz w wierszu', () => {
  masked([
    ['Imię i nazwisko pacjenta: Oksana Petrowa', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko świadka: Dilnoza Karimowa', `Imię i nazwisko świadka: ${N}`],
    ['Joanna Kos z domu Wrona Zam. Sosnowiec', `${N} z domu ${N} Zam. ${M}`],
    ['Anna Kowalska z domu Sikora Imię ojca: Jan', `${N} z domu ${N} Imię ojca: ${N}`],
    ['Stawiła się Anna Kowalska z domu Gzik Legitymująca się dowodem', `Stawiła się ${N} z domu ${N} Legitymująca się dowodem`],
    ['Ulica: Krótka 7. Piętro: 2', `Ulica: ${A} Piętro: 2`],
    ['Ulica: Długa 5 Kraków Tel: 600123456', `Ulica: ${A} Tel: ${T}`],
    ['Ulica: Krótka Nr domu: 7 Miejscowość: Mysiadło', `Ulica: ${A} Nr domu: ${A} Miejscowość: ${M}`],
    ['04. Ulica: Warszawska  05. Nr domu: 31  06. Nr lokalu: 4', `04. Ulica: ${A}  05. Nr domu: ${A}  06. Nr lokalu: ${A}`],
  ]);
  keep([
    'Imię i nazwisko wnioskodawcy: Grupa Inicjatywna',
    'Imię i nazwisko opiekuna prawnego: Powiatowe Centrum Pomocy Rodzinie',
  ]);
  expect(redactPII('Jan Kowalski z domu Dziecka Nr 3 wyszedł').redacted).toBe(`${N} z domu Dziecka Nr 3 wyszedł`);
  expect(redactPII('Anna Kowalska z domu Ronalda McDonalda.').redacted).toBe(`${N} z domu Ronalda McDonalda.`);
});
test('Resztki, poprawki po weryfikacji · drugi adres w wyliczeniu, miasto przy adresie, telefon przed kwotą, wiersze CSV', () => {
  masked([
    ['Lokale przy ul. Polnej 5 i Leśnej 7.', `Lokale przy ${A} i ${A}.`],
    ['Zam. ul. Długa 5 i Krótka 7', `Zam. ${A} i ${A}`],
    ['Dłużnik Jan Kowalski, zam. ul. Polnej 5 i Leśnej 7, nie stawił się.', `Dłużnik ${N}, zam. ${A} i ${A}, nie stawił się.`],
    ['Ludzie mieszkający w Krakowie przy ul. Długiej 5 skarżą się.', `Ludzie mieszkający w ${M} przy ${A} skarżą się.`],
    ['komórka: 603 456 789 zł 30,00', `komórka: ${T} zł 30,00`],
    ['Kowalski;Jan\nNowak;Anna\nObecni: Ewa Lis, Jan\nWójcik', `${N};Jan\n${N};Anna\nObecni: ${N}, ${N}`],
  ]);
  masked([['Kowalski;Jan\nNowak;Anna\nObecni: Ewa Lis, Jan\nWójcik', '[OSOBA-A];Jan\n[OSOBA-B];Anna\nObecni: [OSOBA-C], [OSOBA-D]']], { pseudonyms: true });
  keep([
    'Przy ul. Polnej i Leśnej 7 dzieci bawi się na podwórku.',
    'Ludzie mieszkający w Krakowie skarżą się na smog.',
    'W komórce 123 456 789 zł',
  ]);
  for (const [t, kept] of [
    ['Przy ul. Polnej 5 i Leśnej 7 dzieci bawi się na podwórku.', 'i Leśnej 7 dzieci'],
    ['Remont ul. Polnej 5 i Leśnej 15 000 zł.', 'i Leśnej 15 000 zł'],
    ['Spotkanie przy ul. Polnej 5 i Leśnej 18:00.', 'i Leśnej 18:00'],
  ] as const)
    expect(redactPII(t).redacted).toContain(kept);
});
test('Resztki, poprawki po weryfikacji · nazwa obiektu w szyku odwróconym, święto, tabela wyrównana spacjami, eponim', () => {
  keep([
    'Cmentarz Rakowicki odwiedził oskarżony w dniu 1 listopada.',
    'Kościół Mariacki odwiedził prezydent.',
    'Kościół Mariacki opuściła para młoda.',
    'Kościół Mariacki kupił nowe wyposażenie.',
    'Jarmark Dominikański odwiedził milion turystów.',
    '21.06 Noc Świętojańska',
    'Noc Świętojańska SOR',
    'Kościół   Mariacki',
    'Kościół       Mariacki     Kraków',
    'Wycieczka:  Kościół  Mariacki,  Sukiennice.',
    'Cystoskopia: trójkąt Pawlika bez zmian.',
  ]);
  masked([
    ['Noc Brzozowska spędziła w celi.', `Noc ${N} spędziła w celi.`],
    ['Zamek Brzozowski kupił wczoraj.', `Zamek ${N} kupił wczoraj.`],
    ['Kościół Mariacki odwiedził Zygmunt Kowalski.', `Kościół Mariacki odwiedził ${N}.`],
    ['Noc      Brzozowska', `Noc      ${N}`],
    ['12.05.2024 Noc Gzowska SOR', `12.05.2024 Noc ${N} SOR`],
  ]);
});
test('Resztki, poprawki po weryfikacji (runda 2) · obce imię i nazwisko z następnej linii, homograf instytucji jako nazwisko', () => {
  masked([
    ['Imię i nazwisko pacjenta:\nYuki Tanaka', `Imię i nazwisko pacjenta:\n${N}`],
    ['Imię i nazwisko wnioskodawcy\nAliaksandr Lukashuk', `Imię i nazwisko wnioskodawcy\n${N}`],
    ['Imię i nazwisko ucznia\nThanh Hoa Tran', `Imię i nazwisko ucznia\n${N}`],
    ['Imię i nazwisko dziecka\nAmir Rahimov', `Imię i nazwisko dziecka\n${N}`],
    ['Imię i nazwisko pacjenta: Min-jun Park', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: SEO-YEON PARK', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko wnioskodawcy: Anna Koło', `Imię i nazwisko wnioskodawcy: ${N}`],
    ['Imię i nazwisko ucznia: Jan Nowy', `Imię i nazwisko ucznia: ${N}`],
    ['Imię i nazwisko pełnomocnika: Adam Bank', `Imię i nazwisko pełnomocnika: ${N}`],
  ]);
  keep([
    'LP.\nIMIĘ I NAZWISKO UCZNIA\nPODPIS RODZICA',
    'Imię i nazwisko ucznia\nWychowawca Klasy',
    'Imię i nazwisko ucznia\nRok Urodzenia',
    'Imię i nazwisko pacjenta\nLekarz Prowadzący\nRozpoznanie',
    'Imię i nazwisko dziecka\nGrupa Przedszkolna',
    'Imię i nazwisko ucznia\nGRUPA WIEKOWA',
    'Imię i nazwisko pacjenta\nGodzina Przyjęcia',
    'Imię i nazwisko ucznia\nKlasa',
    'Imię i nazwisko wnioskodawcy: Bank Pekao',
    'Imię i nazwisko wnioskodawcy: Koło Gospodyń Wiejskich',
    'Imię i nazwisko wnioskodawcy: Park Wodny',
    'Imię i nazwisko wnioskodawcy: Anna Bank Spółdzielczy',
  ]);
});
test('Resztki, poprawki po weryfikacji (runda 2) · data urodzenia w narzędniku bez przyimka, nazwisko panieńskie przed imiesłowem', () => {
  masked([
    ['Opiekuje się bratem niepełnosprawnym urodzonym 12.03.1990 r.', 'Opiekuje się bratem niepełnosprawnym urodzonym [DATA-URODZENIA] r.'],
    ['Umowa z Janem Nowakiem, ubezpieczonym urodzonym 3.05.1980 r.', `Umowa z ${N}, ubezpieczonym urodzonym [DATA-URODZENIA] r.`],
    ['Kurator dla małoletniego, będącego ubezwłasnowolnionym urodzonym 5.06.2001 r.', `Kurator dla małoletniego, będącego ${S} urodzonym [DATA-URODZENIA] r.`],
    ['zajmowała się poszkodowanym urodzonym 1.02.1950 r.', 'zajmowała się poszkodowanym urodzonym [DATA-URODZENIA] r.'],
    ['Maria Nowak z domu Wrona Wypisana 12.10.', `${N} z domu ${N} Wypisana 12.10.`],
    ['Pani Anna Nowak z domu Wrona Zatrudniona jest od 2010 r.', `Pani ${N} z domu ${N} Zatrudniona jest od 2010 r.`],
    ['Matka: Ewa Nowak z domu Zielona Zmarła 2015.', `Matka: ${N} z domu ${N} Zmarła 2015.`],
  ]);
  keep([
    'Emerytura przysługuje ubezpieczonym urodzonym 1 stycznia 1949 r.',
    'Prawo mają uprawnionym urodzonym 1.01.1950 r.',
    'Świadczenie przysługuje osobom urodzonym 1.01.1950 r.',
  ]);
  expect(redactPII('Anna Kowalska z domu Sue Ryder').redacted).toBe(`${N} z domu Sue Ryder`);
});
test('Resztki, poprawki po weryfikacji (runda 2) · drugi adres tylko w kształcie ulicy, nazwa obiektu przy czasowniku, statystyka, etykiety Title Case', () => {
  masked([
    ['Mieszka przy ul. Polnej 5 m. 2 i Sadowej 9.', `Mieszka przy ${A} i ${A}.`],
    ['ul. Polna 5 i Mickiewicza 7', `${A} i ${A}`],
    ['ul. Polna 5 oraz Armii Krajowej 12', `${A} oraz ${A}`],
    ['Ulica: Długa 5 Telefon Komórkowy: 501 222 333', `Ulica: ${A} Telefon Komórkowy: ${T}`],
    ['Ulica: Lipowa 3 Wymiar Etatu: 1/1', `Ulica: ${A} Wymiar Etatu: 1/1`],
    ['Ulica: Długa 5 Osoba Do Kontaktu: Anna Lis', `Ulica: ${A} Osoba Do Kontaktu: ${N}`],
    ['Ulica: Długa 5 Obywatelstwo Polskie: tak', `Ulica: ${A} Obywatelstwo Polskie: tak`],
    ['Pozwany Jan Kaliski. Dworzec Kaliski zamknięto.', `Pozwany ${N}. Dworzec Kaliski zamknięto.`],
    ['Pacjentka Anna Lisiecka przyjęta. Noc Lisiecka przespała spokojnie.', `Pacjentka ${N} przyjęta. Noc ${N} przespała spokojnie.`],
    ['Pokój Lisiecki opuścił o 10:00.', `Pokój ${N} opuścił o 10:00.`],
    ['Z wnioskodawczynią mieszka w Lublinie 3 dzieci.', `Z wnioskodawczynią mieszka w ${M} 3 dzieci.`],
  ]);
  for (const [t, kept] of [
    ['Lokalizacje: ul. Leśna 7 oraz Hala 3.', 'oraz Hala 3.'],
    ['serwer przy ul. Polnej 5 oraz Windows 10', 'oraz Windows 10'],
    ['Gabinet przy ul. Szpitalnej 5 m. 3 i Sali 12 jest czynny.', 'i Sali 12 jest'],
    ['ul. Kwiatowej 7 i Rozdział 3 umowy', 'i Rozdział 3 umowy'],
    ['Pociągi odjeżdżają z dworca przy ul. Dworcowej 3 i Peronu 2.', 'i Peronu 2.'],
    ['Biuro przy ul. Polnej 5 i Wisła 1 liga.', 'i Wisła 1 liga'],
    ['ul. Polnej 5 i Grudnia 2020', 'i Grudnia 2020'],
  ] as const)
    expect(redactPII(t).redacted).toContain(kept);
  keep([
    'Kościół Mariacki kupił w 2020 r. nowy dzwon.',
    'Cmentarz Powązkowski odwiedził wczoraj prezydent.',
    'Kościół Mariacki odwiedził w niedzielę.',
    'Ogród Saski odwiedził.',
    'Klasztor Benedyktyński opuścił w lipcu o. Szymon.',
    'Mieszka w Sopocie 500 cudzoziemców.',
    'W bloku zamieszkuje w Pruszkowie 120 rodzin.',
  ]);
  masked([['Świadek Jan Kabacki zeznał. Las Kabacki zamknięto.', 'Świadek [OSOBA-A] zeznał. Las Kabacki zamknięto.']], { pseudonyms: true });
});

// ── Etap b6: loginy w środowisku firmowym (ścieżki, udziały, AD, logi, profile w URL-ach) ──
const LG = '[LOGIN]';
test('b6 §8 p.1, K59: znany login maskowany w całym segmencie zapamiętanego URL-a i w treści', () => {
  masked([
    [
      'Login: tkaminski\nRepo: https://github.com/tkaminski oraz https://gitlab.firma.pl/tkaminski/projekt-x i https://wiki.firma.pl/display/~tkaminski',
      `Login: ${LG}\nRepo: https://github.com/${LG} oraz https://gitlab.firma.pl/${LG}/projekt-x i https://wiki.firma.pl/display/~${LG}`,
    ],
    ['Login: dmichalska\nProfil: https://bank.pl/user/dmichalska?x=1', `Login: ${LG}\nProfil: https://bank.pl/user/${LG}?x=1`],
    // parametr URL-a i klucz JSON/XML to kotwice — wartość wraca w treści
    ['https://portal.pl/login?user=a.kaminska\nKonto a.kaminska zablokowane', `https://portal.pl/login?user=${LG}\nKonto ${LG} zablokowane`],
    ['{"user":"a.kaminska","message":"Konto a.kaminska zablokowane"}', `{"user":"${LG}","message":"Konto ${LG} zablokowane"}`],
    ['<user>jkowalski2</user><message>Konto jkowalski2 zablokowane</message>', `<user>${LG}</user><message>Konto ${LG} zablokowane</message>`],
    ['{"username": "jwozniak", "homeDir": "/home/jwozniak"}', `{"username": "${LG}", "homeDir": "/home/${LG}"}`],
  ]);
  // pułapki: część segmentu, host, konta generyczne i wartości bez kształtu uchwytu zostają
  keep([
    'Dokumentacja: https://docs.firma.pl/api/v2/user/endpoints oraz https://firma.pl/dmichalskaneous/x',
    'Repozytorium https://github.com/microsoft/vscode oraz https://github.com/apache/kafka.',
  ]);
  masked([
    ['Login: dmichalska\nhttps://firma.pl/dmichalskaneous/x', `Login: ${LG}\nhttps://firma.pl/dmichalskaneous/x`],
    ['Login: admin\nPanel: https://serwer.firma.pl/admin/panel', `Login: ${LG}\nPanel: https://serwer.firma.pl/admin/panel`],
    ['{"user":"system","message":"system restart"}', `{"user":"${LG}","message":"system restart"}`],
    ['{"user":"v2.1","message":"wersja v2.1"}', `{"user":"${LG}","message":"wersja v2.1"}`],
    ['{"user":"Marek","comment":"Marek Nowak zgłosił awarię"}', `{"user":"${LG}","comment":"[IMIĘ I NAZWISKO] zgłosił awarię"}`],
    ['{"user":"projekty","note":"Katalog projekty jest pełny"}', `{"user":"${LG}","note":"Katalog projekty jest pełny"}`],
  ]);
});
test('b6 §8 p.2: profile LinkedIn, osobisty OneDrive i numeryczny profil Facebooka', () => {
  masked([
    ['LinkedIn: https://www.linkedin.com/in/joanna-pietrzak-hr/', `LinkedIn: https://www.linkedin.com/in/${LG}/`],
    ['https://www.linkedin.com/pub/joanna-pietrzak/12/345/678', `https://www.linkedin.com/pub/${LG}`],
    // bez schematu (stopka CV)
    ['Profil: pl.linkedin.com/in/joannapietrzak?trk=public_profile', `Profil: pl.linkedin.com/in/${LG}?trk=public_profile`],
    ['linkedin.com/in/beata-kruk-12345', `linkedin.com/in/${LG}`],
    [
      'OneDrive: https://firma-my.sharepoint.com/personal/krzysztof_jablonski_firma_pl/Documents/raport.docx',
      `OneDrive: https://firma-my.sharepoint.com/personal/${LG}/Documents/raport.docx`,
    ],
    ['mój fb: https://www.facebook.com/profile.php?id=100012345678901&ref=x', `mój fb: https://www.facebook.com/profile.php?id=${LG}&ref=x`],
  ]);
  keep([
    'Strona firmy https://www.linkedin.com/company/baltic-solutions-sp-z-o-o oraz https://www.linkedin.com/jobs/view/123',
    'Uczelnia: https://www.linkedin.com/school/uniwersytet-warszawski/',
    'Dokumenty: https://firma.sharepoint.com/sites/Logistyka/Shared%20Documents',
    'Witryna działu https://firma.sharepoint.com/sites/Logistyka/SitePages/Home.aspx',
    'Zespół https://github.com/orgs/firma/teams/backend i ustawienia https://github.com/settings/profile',
    'Ustawienia https://bank.pl/user/settings oraz https://app.pl/users/sign_in',
    'Strona: linkedin.com/company/firma',
  ]);
});
test('b6 §8 p.3: ścieżka profilu użytkownika (Windows, Linux, macOS) — segment jako [LOGIN]', () => {
  masked([
    [String.raw`Plik: C:\Users\tkaminski\Desktop\a.txt`, String.raw`Plik: C:\Users\[LOGIN]\Desktop\a.txt`],
    [String.raw`Ścieżka C:\Users\nowak\Documents\raport.docx`, String.raw`Ścieżka C:\Users\[LOGIN]\Documents\raport.docx`],
    [String.raw`{"sciezka": "C:\\Users\\mzajac\\Documents\\raport.docx"}`, String.raw`{"sciezka": "C:\\Users\\[LOGIN]\\Documents\\raport.docx"}`],
    ['Katalog: /home/jkowalski/projekty', `Katalog: /home/${LG}/projekty`],
    ['Ścieżka: /home/jkowalski/.ssh/id_rsa i /Users/anowak/Library', `Ścieżka: /home/${LG}/.ssh/id_rsa i /Users/${LG}/Library`],
    ['<home>/home/jwozniak</home>', `<home>/home/${LG}</home>`],
    // wartość ze ścieżki rozlewa się na treść, gdy ma kształt uchwytu
    ['Katalog /home/jkowalski/x. Właściciel: jkowalski.', `Katalog /home/${LG}/x. Właściciel: ${LG}.`],
  ]);
  keep([
    String.raw`Ścieżka: /home/ubuntu/app oraz /root/.bashrc oraz C:\Users\Public\Desktop oraz C:\Users\Administrator`,
    String.raw`Plik: C:\Users\All Users\x oraz C:\Users\Default User\y oraz C:\Users\WDAGUtilityAccount\z`,
    'Profil: /Users/Shared/Dokumenty, kopia w /home/backup/2024 oraz /home/www/strona',
    'Wejdź na firma.pl/home/aktualnosci albo /home/index.html',
    String.raw`Binarka w /usr/bin/ssh oraz C:\Program Files\Git\bin`,
    'Katalog /home/projekty/raport. Projekty zamknięto.',
  ]);
  // imię i nazwisko w nazwie katalogu maskuje faza 4 w całości
  masked([
    [String.raw`Plik: C:\Users\Tomasz Kamiński\Documents\raport.docx`, String.raw`Plik: C:\Users\[IMIĘ I NAZWISKO]\Documents\raport.docx`],
    [String.raw`C:\Users\Jan.Kowalski\AppData`, String.raw`C:\Users\[IMIĘ I NAZWISKO]\AppData`],
  ]);
});
test('b6 §8 p.4: udział z katalogami domowymi (home$, users$, profiles$, redirect$)', () => {
  masked([
    [String.raw`Udział: \\FS01\home$\tkaminski`, String.raw`Udział: \\FS01\home$\[LOGIN]`],
    [String.raw`\\FS01\users$\anowak\Dokumenty i \\srv\profiles$\jkowalski.V6`, String.raw`\\FS01\users$\[LOGIN]\Dokumenty i \\srv\profiles$\[LOGIN]`],
    [String.raw`Przekierowanie: \\srv\redirect$\mzajac\Pulpit`, String.raw`Przekierowanie: \\srv\redirect$\[LOGIN]\Pulpit`],
  ]);
  keep([String.raw`Drukarka: \\PRINT01\AdamK`, String.raw`Udział: \\FS01\home$\Public`, String.raw`Udział: \\FS01\Dzial\Kadry`]);
});
test('b6 §8 p.6: etykieta „Alias" — wartość wypełnia wiersz, bez domen i stanów', () => {
  masked([
    ['Alias: adam1986', `Alias: ${LG}`],
    ['Alias:\nadam1986', `Alias:\n${LG}`],
  ]);
  keep(["alias ll='ls -la'", 'Alias: brak', 'Alias: www.firma.pl', 'Alias: mail.urzad.gov.pl', 'Alias: adam1986 i inne nazwy']);
});
test('b6 §8 p.7: etykiety kont AD/LDAP i klucze dziennika zdarzeń', () => {
  masked([
    ['sAMAccountName: jkowalski', `sAMAccountName: ${LG}`],
    ['Konto AD: jkowalski\nKonto domenowe: anowak\nKonto LDAP: pzielinski', `Konto AD: ${LG}\nKonto domenowe: ${LG}\nKonto LDAP: ${LG}`],
    ['User name: pzielinski', `User name: ${LG}`],
    ['<Data Name="TargetUserName">tnowicki</Data>', `<Data Name="TargetUserName">${LG}</Data>`],
    ['"sAMAccountName": "kwisniewski", "targetUserName": "anowak"', `"sAMAccountName": "${LG}", "targetUserName": "${LG}"`],
    ['<sAMAccountName>kwisniewski</sAMAccountName>', `<sAMAccountName>${LG}</sAMAccountName>`],
    // znany login z atrybutu AD rozlewa się na resztę zgłoszenia
    ['sAMAccountName: jkowalski\nUżytkownik jkowalski zgłosił awarię.', `sAMAccountName: ${LG}\nUżytkownik ${LG} zgłosił awarię.`],
  ]);
  keep([
    'Konto AD: zablokowane',
    'Konto AD: aktywne do 2026-12-31',
    'Konto domenowe: tak',
    'Konto domenowe zostało zablokowane.',
    '<Data Name="SubjectUserName">SYSTEM</Data><Data Name="SubjectUserName">DWM-1</Data>',
    '<Data Name="IpPort">51322</Data><Data Name="LogonType">3</Data>',
  ]);
  masked([['User name: Jan Kowalski', 'User name: [IMIĘ I NAZWISKO]']]);
});
test('b6 §8 p.8: logi sshd, PAM i sudo — użytkownik jako [LOGIN], konta systemowe zostają', () => {
  masked([
    ['Accepted publickey for jkowalski from 10.20.1.45 port 51322 ssh2', `Accepted publickey for ${LG} from [IP] port 51322 ssh2`],
    ['Failed password for invalid user anowak from bastion.local port 22 ssh2', `Failed password for invalid user ${LG} from bastion.local port 22 ssh2`],
    ['Invalid user anowak from bastion.local port 22', `Invalid user ${LG} from bastion.local port 22`],
    ['pam_unix(sshd:session): session opened for user jkowalski(uid=1001) by (uid=0)', `pam_unix(sshd:session): session opened for user ${LG}(uid=1001) by (uid=0)`],
    ['sudo:  jkowalski : TTY=pts/0 ; PWD=/home/jkowalski ; USER=root ; COMMAND=/usr/bin/apt update', `sudo:  ${LG} : TTY=pts/0 ; PWD=/home/${LG} ; USER=root ; COMMAND=/usr/bin/apt update`],
  ]);
  keep([
    'Accepted password for root from bastion.local port 22 ssh2',
    'Accepted publickey for git from bastion.local port 22 ssh2\nAccepted publickey for deploy from bastion.local port 22 ssh2',
    'Invalid user admin from bastion.local port 22\nFailed password for invalid user ubuntu from bastion.local port 22 ssh2',
    'session opened for user www-data(uid=33) by (uid=0)',
    'sudo:  root : TTY=pts/0 ; PWD=/root ; USER=root ; COMMAND=/usr/bin/apt update',
    'sudo: unable to resolve host',
    'Czekaliśmy na odpowiedź for weeks from the vendor. Accepted offers for children from parents.',
  ]);
});

// ── Etap b6: poprawki po weryfikacji (runda 1) ──
test('b6 fix1: słaba etykieta „Alias"/„Konto AD" bierze tylko uchwyt osoby i nie rozlewa zwykłych wyrazów', () => {
  keep([
    'Konto AD: nadane\nUprawnienia zostały nadane.',
    'Konto domenowe: zmienione\nHasło zostało zmienione.',
    'Konto w domenie: posiada\nPracownik posiada uprawnienia.',
    'Konto AD: jest\nLaptop jest wydany.',
    'Konto LDAP: utworzono\nKonto w domenie: oczekuje\nWniosek utworzono, akceptacja oczekuje.',
    'Alias: rada\nSesję zwołuje rada gminy.',
    'Alias: zamowienia\nWszystkie zamowienia publiczne.',
    'Alias: intranet\nSerwer intranet obsługuje wnioski.',
    'Alias: Matrix\nFilm Matrix powraca.',
    'Alias: Wakacje\nCel: Wakacje 2027 w Grecji',
    'Alias: DNS-01',
    'Alias: sekretariat\nSekretariat przyjmuje wnioski.',
    '    alias: pamiec\n# pamiec podręczna',
    'alias: wnioski_2026\nIndeks wnioski_2026 zawiera dane.',
  ]);
  // nazwisko pod słabą etykietą maskuje faza 4 jako osobę, bez rozbijania par
  masked([
    ['Alias: Nowak\nPani Nowak złożyła reklamację.', 'Alias: [IMIĘ I NAZWISKO]\nPani [IMIĘ I NAZWISKO] złożyła reklamację.'],
    ['Ustalono, że Marek Kowal ma\nAlias: Kowal\nSprawę prowadzi Jan Kowal.', 'Ustalono, że [IMIĘ I NAZWISKO] ma\nAlias: Kowal\nSprawę prowadzi [IMIĘ I NAZWISKO].'],
    ['Konto AD: Kowalska\nPani Kowalska zgłosiła problem.', 'Konto AD: [IMIĘ I NAZWISKO]\nPani [IMIĘ I NAZWISKO] zgłosiła problem.'],
  ]);
  masked([['Alias: Kowalski\nPan Jan Kowalski został przeniesiony. Kowalski zacznie 1.11.', 'Alias: [OSOBA-A]\nPan [OSOBA-A] został przeniesiony. [OSOBA-A] zacznie 1.11.']], { pseudonyms: true });
  // uchwyt osoby dalej maskowany i rozlewany
  masked([
    ['Konto AD: a.nowak\nUżytkownik a.nowak zgłosił.', `Konto AD: ${LG}\nUżytkownik ${LG} zgłosił.`],
    ['Alias: jkowalski\nKonto jkowalski aktywne.', `Alias: ${LG}\nKonto ${LG} aktywne.`],
    [String.raw`Konto AD: FIRMA\jkowalski`, `Konto AD: ${LG}`],
  ]);
});
test('b6 fix1: konta wbudowane i zastępniki pod „User name", „sAMAccountName" i w dzienniku zdarzeń zostają', () => {
  keep([
    'User name: Administrator',
    'User name: unknown\nBłąd: unknown device.',
    'sAMAccountName: krbtgt\nsAMAccountName: Guest',
    '<Data Name="TargetUserName">Administrator</Data><Data Name="TargetUserName">krbtgt</Data>',
    '<Data Name="TargetUserName">recepcja2</Data>\nStanowisko recepcja2 w przychodni.',
    '{"samaccountname":"faktury01","opis":"Konto faktury01 obsługuje wysyłkę faktur."}',
  ]);
  masked([
    ['User name: anowak\nanowak zalogował się.', `User name: ${LG}\n${LG} zalogował się.`],
    // osoba wielkimi literami w polu loginu — cała para jako osoba, bez jawnego imienia (fix2)
    ['User name: ZIELINSKA KATARZYNA', 'User name: [IMIĘ I NAZWISKO]'],
    ['Login: ZIELINSKA KATARZYNA', 'Login: [IMIĘ I NAZWISKO]'],
  ]);
  // nazwisko w atrybucie i w polu „Name" dostaje etykietę osoby spójną z resztą dokumentu
  masked(
    [
      ['<Data Name="TargetUserName">Lewandowski</Data> Lewandowski', '<Data Name="TargetUserName">[OSOBA-A]</Data> [OSOBA-A]'],
      ['<Data Name="Name">Kowalski</Data> Kowalski', '<Data Name="Name">[OSOBA-A]</Data> [OSOBA-A]'],
    ],
    { pseudonyms: true },
  );
});
test('b6 fix1: propagacja i URL-e tylko dla uchwytu osoby (konta usług i działów zostają w prozie)', () => {
  masked([
    ['{"user": "batch01"}\nZadanie batch01 wykonuje import.', `{"user": "${LG}"}\nZadanie batch01 wykonuje import.`],
    ['{"user": "web_app"}\nAplikacja web_app łączy się z bazą.', `{"user": "${LG}"}\nAplikacja web_app łączy się z bazą.`],
    ['{"userid": "eod2024"}\nW systemie eod2024 zapisano.', `{"userid": "${LG}"}\nW systemie eod2024 zapisano.`],
    ['Login: projekty\nhttps://intranet.urzad.pl/projekty/plan.pdf', `Login: ${LG}\nhttps://intranet.urzad.pl/projekty/plan.pdf`],
    ['Login: wroclaw\nPanel: https://portal.firma.pl/oddzialy/wroclaw/raporty', `Login: ${LG}\nPanel: https://portal.firma.pl/oddzialy/wroclaw/raporty`],
    // uchwyt osoby rozlewa się dalej
    ['{"user":"jan_nowak"}\njan_nowak zalogował się', `{"user":"${LG}"}\n${LG} zalogował się`],
    ['{"user":"adam1986"}\nadam1986 pisze', `{"user":"${LG}"}\n${LG} pisze`],
  ]);
});
test('b6 fix1: trasy serwisu, katalogi działu i nazwy z ataku pod „/home", „/Users", udziałem i „Invalid user" zostają', () => {
  keep([
    '"GET /Users/Edit/15 HTTP/1.1" 200',
    'GET /home/dashboard',
    '| GET | /Users/me | profil |',
    'Trasa /home/regulamin. Strona /home/aktualnosci nie działa.',
    '/Users/Profile oraz /Users/import oraz /Users/active',
    '/home/vscode/.cache i /home/linuxbrew/.linuxbrew i /home/minecraft/server i /home/steam/logs',
    '/Users/Szablony/x i /home/twojlogin/ i /Users/twojanazwa/',
    // fix2: katalog działu pod „/home/" z dalszym członem to nie konto osoby
    'Kopie z /home/kadry_archiwum/ idą na NAS.\nFolder kadry_archiwum zawiera akta.',
    String.raw`Profil C:\Users\Biblioteka\Desktop jest wspólny, C:\Users\MSSQLSERVER\x`,
    String.raw`Udziały \\FS01\home$\Wspolny\ i \\fs01\profiles$\Meldunki\ oraz \\fs01\home\Wnioski800 i \\FS01\users\Skany`,
    'sshd[1]: Invalid user test1 from bastion.local port 4013',
    'Failed password for invalid user admin123 from bastion.local port 22 ssh2',
  ]);
  masked([
    ['Katalog /home/mzajac/projekty', `Katalog /home/${LG}/projekty`],
    [String.raw`\\srv\home$\mzajac\Pulpit`, String.raw`\\srv\home$\[LOGIN]\Pulpit`],
    [String.raw`C:\Users\Tomasz\Desktop i C:\Users\u12345\Desktop`, String.raw`C:\Users\[LOGIN]\Desktop i C:\Users\[LOGIN]\Desktop`],
    ['Accepted password for kpw from bastion.local port 22 ssh2', `Accepted password for ${LG} from bastion.local port 22 ssh2`],
    // imię i nazwisko małymi literami w nazwie katalogu — w całości jako osoba, bez fragmentu
    [String.raw`Plik: C:\Users\ewa nowak\Desktop\a.pdf`, String.raw`Plik: C:\Users\[IMIĘ I NAZWISKO]\Desktop\a.pdf`],
  ]);
  masked(
    [[String.raw`Załącznik: C:\Users\Kowalska\Pictures\a.jpg; Pani Kowalska`, String.raw`Załącznik: C:\Users\[OSOBA-A]\Pictures\a.jpg; Pani [OSOBA-A]`]],
    { pseudonyms: true },
  );
});
test('b6 fix1: adres profilu bez schematu kończy się na profilu — sklejone numery dalej maskowane', () => {
  masked([
    ['linkedin.com/in/anowak/;501-234-567', `linkedin.com/in/${LG}/;[TELEFON]`],
    ['pl.linkedin.com/in/anna-nowak/,tel:501234567', `pl.linkedin.com/in/${LG}/,tel:[TELEFON]`],
    ['pl.linkedin.com/in/joannapietrzak?trk=public_profile|tel:600123456', `pl.linkedin.com/in/${LG}?trk=public_profile|tel:[TELEFON]`],
    [
      'Skan: firma-my.sharepoint.com/personal/anna_nowak_firma_pl/Documents/PESEL_85010112345.pdf',
      `Skan: firma-my.sharepoint.com/personal/${LG}/Documents/PESEL_[PESEL].pdf`,
    ],
    ['facebook.com/profile.php?id=100012345678,PESEL:85010112345,tel:600123456', `facebook.com/profile.php?id=${LG},PESEL:[PESEL],tel:[TELEFON]`],
  ]);
});
test('b6 fix2: adres profilu bez schematu nie wciąga doklejonych danych w parametrach', () => {
  masked([
    ['facebook.com/profile.php?id=100004567890123.Anna Nowak dzwoniła.', `facebook.com/profile.php?id=${LG}.[IMIĘ I NAZWISKO] dzwoniła.`],
    ['FB: facebook.com/profile.php?id=100004567890123.Tel.501234567', `FB: facebook.com/profile.php?id=${LG}.Tel.[TELEFON]`],
    ['linkedin.com/in/anowak?locale=pl.Tel.501234567', `linkedin.com/in/${LG}?locale=pl.Tel.[TELEFON]`],
    ['linkedin.com/in/anowak?trk=public&Anna=Nowak', `linkedin.com/in/${LG}?trk=public&Anna=[IMIĘ I NAZWISKO]`],
    ['linkedin.com/in/jan.kowalski?iban=PL61109010140000071219812874', `linkedin.com/in/${LG}?iban=[NR-KONTA]`],
    // znane parametry serwisu zostają częścią adresu
    ['pl.linkedin.com/in/jan-kowalski-12345?trk=public_profile&originalSubdomain=pl', `pl.linkedin.com/in/${LG}?trk=public_profile&originalSubdomain=pl`],
  ]);
});
test('b6 fix2: „Imię.Nazwisko" i nazwisko pod etykietą konta zostają osobą z pseudonimem', () => {
  masked(
    [
      [
        '{"user":"Jan.Kowalski","akcja":"wydruk"}\nWydruk zlecił Jan.Kowalski, a zatwierdził Jan Kowalski.',
        '{"user":"[LOGIN]","akcja":"wydruk"}\nWydruk zlecił [OSOBA-A], a zatwierdził [OSOBA-A].',
      ],
      ['Pracownik: Jan Kowalski\nAlias: Jan.Kowalski', 'Pracownik: [OSOBA-A]\nAlias: [OSOBA-A]'],
      ['User name: Jan.Kowalski\nJan Kowalski', 'User name: [OSOBA-A]\n[OSOBA-A]'],
      ['User name: Nowak\nPani Nowak zgłosiła awarię.', 'User name: [OSOBA-A]\nPani [OSOBA-A] zgłosiła awarię.'],
      ['sAMAccountName: Nowak\nPan Nowak zgłosił awarię.', 'sAMAccountName: [OSOBA-A]\nPan [OSOBA-A] zgłosił awarię.'],
      // osoba wielkimi literami w polu loginu dostaje tę samą etykietę co w treści
      ['Pracownik: Adam Nowak\nUser name: ADAM NOWAK\n', 'Pracownik: [OSOBA-A]\nUser name: [OSOBA-A]\n'],
      ['User name: SYLWIA KRAWCZYK\nSylwia Krawczyk zgłosiła awarię.', 'User name: [OSOBA-A]\n[OSOBA-A] zgłosiła awarię.'],
    ],
    { pseudonyms: true },
  );
});
test('b6 fix2: para WIELKIMI literami z pola loginu maskowana też w odwrotnym szyku', () => {
  masked([
    ['Login: JANKOWSKI\nUser: TOMASZ JANKOWSKI\nJANKOWSKI TOMASZ', 'Login: [LOGIN]\nUser: [IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO]'],
    // samo imię z pola loginu nie jest rozlewane (świadomy koszt: „PARAFIA: ŚW. JAN", „MAJ 2025"
    // i inne wersaliki-homonimy niszczyły daty i nagłówki), samo nazwisko tak
    ['User: TOMASZ JANKOWSKI\nTOMASZ zgłosił się osobiście.', 'User: [IMIĘ I NAZWISKO]\nTOMASZ zgłosił się osobiście.'],
    ['User: TOMASZ JANKOWSKI\nJANKOWSKI zgłosił się osobiście.', 'User: [IMIĘ I NAZWISKO]\n[IMIĘ I NAZWISKO] zgłosił się osobiście.'],
    ['Login: ANNA NOWAK\nWnioskodawca: NOWAK ANNA', 'Login: [IMIĘ I NAZWISKO]\nWnioskodawca: [IMIĘ I NAZWISKO]'],
  ]);
  // pułapka: pojedynczy wyraz w ciągu wielkich liter obok innego to może być inna osoba,
  // a placeholdery z nawiasem nie są danymi
  keep(['ZAŁĄCZNIK NR 2']);
  // K48: imię i nazwisko-homograf wersalikami to osoba; login obok zostaje osobną maską
  masked([['Kontakt: TOMASZ WRÓBEL [LOGIN]', `Kontakt: ${N} [LOGIN]`]]);
});
test('b6 fix2: „User name" i „sAMAccountName" nie rozbijają osób i nie rozlewają zwykłych wyrazów', () => {
  masked([
    ['User name: Tomasz\nZgłasza: Tomasz Wróbel, Referat Inwestycji.', `User name: ${LG}\nZgłasza: [IMIĘ I NAZWISKO], Referat Inwestycji.`],
    ['User name: Katarzyna\nKatarzyna Lis prosi o kontakt.', `User name: ${LG}\n[IMIĘ I NAZWISKO] prosi o kontakt.`],
    ['sAMAccountName: Tomasz\nZgłasza: Tomasz Wróbel.', `sAMAccountName: ${LG}\nZgłasza: [IMIĘ I NAZWISKO].`],
    ['Zgłoszenie\nUser name: Nowa\nNowa drukarka nie działa. Nowa skrzynka.', `Zgłoszenie\nUser name: ${LG}\nNowa drukarka nie działa. Nowa skrzynka.`],
    ['User name: Lato\nLato w tym roku było upalne.', `User name: ${LG}\nLato w tym roku było upalne.`],
    ['sAMAccountName: kowal\nkowal pracował', `sAMAccountName: ${LG}\nkowal pracował`],
    // imię z nazwiskiem w polu — w całości osoba, bez jawnego nazwiska
    ['User name: Anna Zając', 'User name: [IMIĘ I NAZWISKO]'],
    ['User name: Jan Kowal', 'User name: [IMIĘ I NAZWISKO]'],
    ['User name: Tomasz Zima, tel. 501 234 567', 'User name: [IMIĘ I NAZWISKO], tel. [TELEFON]'],
    ['sAMAccountName: Dawid Kowal', 'sAMAccountName: [IMIĘ I NAZWISKO]'],
    // uchwyt osoby dalej się rozlewa
    ['User name: jkowalski\nKonto jkowalski zablokowane.', `User name: ${LG}\nKonto ${LG} zablokowane.`],
    ['sAMAccountName: a.kaminska\nPani a.kaminska', `sAMAccountName: ${LG}\nPani ${LG}`],
  ]);
  // etykieta w instrukcji, po której stoi zdanie, a nie wartość
  keep([
    'Pole sAMAccountName: jest obowiązkowe. Wniosek jest rozpatrywany w 7 dni.',
    'W polu User name: wpisz swój login. W polu Password wpisz hasło. Pamiętaj: wpisz je.',
  ]);
});
test('b6 fix2: katalogi działów, sekcje serwisu, zastępniki i konta usług w ścieżkach i logach zostają', () => {
  keep([
    'Plik zapisano w /home/dokumenty/2025/raport.pdf',
    String.raw`Ścieżka: C:\Users\pielegniarki\Desktop\raport.docx`,
    String.raw`\\fs01\home$\pacjenci\x.doc C:\Users\skany\a C:\Users\lekarz\a C:\Users\rtg\a C:\Users\gabinet3\a`,
    'Wnioski trafiają do katalogu /home/wnioski/przychodzace.',
    'Strona /home/aktualnosci/2024 i [Biblioteka](/home/biblioteka/zbiory) oraz /Users/promocja/Festyn2024/plakaty',
    'Ekran /home/start/panel, /home/sezon/zima/raport i /home/wiosna2024/foto',
    String.raw`1. Zapisz plik w C:\Users\nazwa_uzytkownika\Documents\EZD.`,
    '2. Na komputerach Mac użyj /Users/twoja_nazwa/Documents, a na serwerze /home/twoj_login/.',
    'session opened for user cron by (uid=0)',
    'Accepted publickey for splunk from bastion.local port 22 ssh2',
  ]);
  masked([
    // inicjał z nazwiskiem-homonimem to kształt loginu
    ['Katalog /home/mzajac/projekty i /home/tkowal/x', `Katalog /home/${LG}/projekty i /home/${LG}/x`],
    // imię sklejone z nazwiskiem bez separatora
    ['Plik: /Users/annanowak/Documents/umowa.pdf', `Plik: /Users/${LG}/Documents/umowa.pdf`],
    [String.raw`C:\Users\tkaminski\Desktop /home/jkowalski/x /home/adam/projekty`, String.raw`C:\Users\[LOGIN]\Desktop /home/[LOGIN]/x /home/[LOGIN]/projekty`],
  ]);
});

// ── Partia b7 (FIX_CAREFULLY): tabele, wersaliki, homografy, odmiana imion, adres po etykiecie ──
const NR = '[NR-REJESTRACYJNY]';
const PS = '[PESEL]';
test('b7 K61: nagłówek CSV/TSV/Markdown z kolumną osoby to kotwica dla komórek pod nim', () => {
  masked([
    ['imie;nazwisko;pesel;data_urodzenia;miejscowosc\nJan;Kos;90053024683;1990-05-30;Biała Podlaska', `imie;nazwisko;pesel;data_urodzenia;miejscowosc\n${N};${N};${PS};${DU};${C}`],
    ['login,first_name,last_name,email\nmzajac,Magdalena,Zając,m.zajac@firma.pl', `login,first_name,last_name,email\n${LG},${N},${N},[EMAIL]`],
    ['login\tfirst_name\tlast_name\nmzajac\tMagdalena\tZając', `login\tfirst_name\tlast_name\n${LG}\t${N}\t${N}`],
    ['| Imię | Nazwisko | Miasto |\n|---|---|---|\n| Jan | Kos | Kraków |', `| Imię | Nazwisko | Miasto |\n|---|---|---|\n| ${N} | ${N} | ${C} |`],
    ['Lp.;Nr rejestracyjny;Marka\n1;WI 4821F;Skoda', `Lp.;Nr rejestracyjny;Marka\n1;${NR};Skoda`],
    // adres z kodem w jednej komórce zostaje przebiegom adresu, kodu i miasta
    ['"nazwisko","adres"\n"Kowalski","ul. Lipowa 5, 00-001 Warszawa"', `"nazwisko","adres"\n"${N}","${A}, ${KOD} ${C}"`],
  ]);
  keep([
    'city,population\nKraków,800000',
    'id,name,category\n1,Zając,zabawka',
    'imie,nazwisko\nDzień dobry, przesyłam listę.',
    'Lp.;Data rejestracji;Kod produktu;Marka\n1;2024-01-01;AB 12345;Skoda',
    'timestamp,user,action\n2024-01-01,jkowalski,login',
    'Wymagane pola: login, hasło.',
    // wiersz opisu pod nagłówkiem osoby i nazwa pola w wierszu to nie osoba
    'Nazwisko\tImię\tOddział\nOddział\tKardiologia\tChirurgia',
  ]);
});
test('b7 K03: tabulator w osobie to granica komórki — maska w każdej, kolumny zostają', () => {
  masked([
    ['Adam\tKowalczyk\tMagazynier', `${N}\t${N}\tMagazynier`],
    ['Nowak\tAnna\tKardiologia\nWilk\tJan\tChirurgia', `${N}\t${N}\tKardiologia\n${N}\t${N}\tChirurgia`],
    ['Mazur\tGrzegorz\tKierownik\tKadry', `${N}\t${N}\tKierownik\tKadry`],
    ['Kowalski\tJan\t65093035795', `${N}\t${N}\t${PS}`],
    ['Nazwisko:\tGzowski\tKadry', `Nazwisko:\t${N}\tKadry`],
    ['Nazwisko\tKowalski', `Nazwisko\t${N}`],
    ['Telefon\tKowalski', `Telefon\t${N}`],
  ]);
  keep([
    'Imię i nazwisko\tLokal\tTelefon',
    'Imie i nazwisko\tAdres\tE-mail',
    'Imię\tNazwisko\tStanowisko',
    'Ulica\tAdama\tMickiewicza',
    'Miasto\tWojewództwo\nRadom\tMazowieckie',
    'Sąd Rejonowy\tWydział Cywilny\tSekcja Egzekucyjna',
    'Kod\tNazwa\tCena\nA1\tKawa Mielona\t15',
    'Maj\tAnna',
    'Sobota\tMarek',
    'Polak\tJan',
    'Jan\tOperator',
  ]);
});
test('b7 K47: WERSALIKI w szyku odwróconym, odrzucona para nie zjada imienia, zapis mieszany', () => {
  masked([
    ['Wnioskodawca: KOWALSKI JAN\n1. KOWALSKA ANNA – kierownik', `Wnioskodawca: ${N}\n1. ${N} – kierownik`],
    ['Lista obecności: NOWAK PIOTR, WÓJCIK MARIA', `Lista obecności: ${N}, ${N}`],
    ['POZWANY NOWAK PIOTR', `POZWANY ${N}`],
    ['TYTUŁ: KOWALSKI JAN CZYNSZ 11/2024', `TYTUŁ: ${N} CZYNSZ 11/2024`],
    ['CZYNSZ JAN KOWALSKI\nZWROT ZA BILETY JAN KOWALSKI', `CZYNSZ ${N}\nZWROT ZA BILETY ${N}`],
    ['OBECNI BYLI JAN KOWALSKI ORAZ ANNA NOWAK', `OBECNI BYLI ${N} ORAZ ${N}`],
    ['1. KOWALSKA ANNA MARIA, córka JANA', `1. ${N}, córka ${N}`],
    ['Pani ANNA MARIA NOWAK', `Pani ${N}`],
    ['Pacjent: KOWALSKA Anna\nZlecił: dr Piotr NOWICKI', `Pacjent: ${N}\nZlecił: dr ${N}`],
    ['Pani Anna KOWALSKA przyszła.', `Pani ${N} przyszła.`],
    ['Pan KOWALSKI\nPanu KOWALSKIEMU\nSzanowny Panie KOWALSKI', `Pan ${N}\nPanu ${N}\nSzanowny Panie ${N}`],
    ['Pani SĘDZIA NOWAK', `Pani SĘDZIA ${N}`],
    ['NA ULICY ALEKSANDRA NOWAK ZOSTAŁA POTRĄCONA.', `NA ULICY ${N} ZOSTAŁA POTRĄCONA.`],
  ]);
  keep([
    'ULICA KOŚCIUSZKI TADEUSZA',
    'ADRES: MICKIEWICZA ADAMA 5',
    'KRÓL JAN III SOBIESKI',
    'SOBOTA ADAM',
    'DYŻUR: SOBOTA ADAM, NIEDZIELA EWA',
    'OLIMPIJSKA NADZIEJA',
    'RONDO ROMANA DMOWSKIEGO',
    'UNIWERSYTET ADAMA MICKIEWICZA W POZNANIU',
    'AKADEMIA WYCHOWANIA FIZYCZNEGO JÓZEFA PIŁSUDSKIEGO',
    'NOVA IM. IGNACEGO JANA PADEREWSKIEGO',
    'JAGIEŁŁO WŁADYSŁAW\nMATEJKO JAN',
    'BIAŁY ADAM',
    'Wojewoda MAZOWIECKI',
    'Szpital BIELAŃSKI im. ks. Jerzego Popiełuszki',
    'Instytut im. Marii SKŁODOWSKIEJ-CURIE',
    'Pomnik Adama MICKIEWICZA stoi w rynku.',
    'Pan TADEUSZ czyli ostatni zajazd',
    'Pan BÓG',
    'Pani ZUS',
    'Fiat PANDA',
  ]);
});
test('b7 K48: nazwisko-homograf przy imieniu WERSALIKAMI, przy etykiecie osoby i po tytule lub roli', () => {
  masked([
    ['Wnioskodawca: PIOTR WILK\nPOWÓD: MAREK DUDA\nSSO MAREK DUDA', `Wnioskodawca: ${N}\nPOWÓD: ${N}\nSSO ${N}`],
    ['z powództwa MARCINA WRÓBLA przeciwko ANNIE MAZUR', `z powództwa ${N} przeciwko ${N}`],
    ['Rozmawiałem z PANEM PIOTREM WILKIEM w tej sprawie.', `Rozmawiałem z PANEM ${N} w tej sprawie.`],
    ['PRZELEW OD: KATARZYNY SIKORY', `PRZELEW OD: ${N}`],
    ['Pacjent: Wilk Jadwiga', `Pacjent: ${N}`],
    ['Prokurator nie oponuje. Pacjent: Wilk Jadwiga', `Prokurator nie oponuje. Pacjent: ${N}`],
    ['1. Mazur Grzegorz – Kierownik', `1. ${N} – Kierownik`],
    ['Konsultował dr Mróz.\nCzy mogę przyjść do dr. Sikory?', `Konsultował dr ${N}.\nCzy mogę przyjść do dr. ${N}?`],
    ['adw. Wilk wnosi o oddalenie. Prokurator Baran nie oponuje.', `adw. ${N} wnosi o oddalenie. Prokurator ${N} nie oponuje.`],
    ['świadka Wróbla, biegłą Sowę, prokuratorowi Baranowi', `świadka ${N}, biegłą ${N}, prokuratorowi ${N}`],
    ['Współpracuje z zespołem p. Wróbla.', `Współpracuje z zespołem p. ${N}.`],
    ['Spotkanie z A. Sikorą, list od A. Mroza', `Spotkanie z ${N}, list od ${N}`],
  ]);
  keep([
    'PIĄTEK 3 MAJA SOBOTA 4 MAJA',
    'KRÓL LEW',
    'JAN MAREK',
    'EWA KALINA',
    'ANNA STAROSTA',
    'POLE KOT',
    'TO NIE PIES, ALE WILK',
    'Kot Anny spał na kanapie.',
    'Król Zygmunt August',
    'Polak Jan wygrał zawody.',
    'Świadek Jehowy odmówił.',
    'Pacjent przyjął lek. Następnego dnia',
    'Leki kupiłem w aptece Dr Max',
    'Biuro na II p. Pokój 304.',
    'Szczegóły p. Załącznik nr 2.',
    'Sędzia Sobota',
    '1. Sobota Marek',
  ]);
  // pseudonim liczony od formy bazowej homografu: ta sama osoba w odmianie i w mianowniku
  expect(redactPII('MARCINA WRÓBLA wezwano. Jan Wróbel stawił się.', { pseudonyms: true }).redacted).toBe(
    '[OSOBA-A] wezwano. [OSOBA-A] stawił się.',
  );
});
test('b7 K31: imiona w odmianie (ruchome e, -iem, przymiotnikowa, zdrobnienia, oboczności żeńskie)', () => {
  masked([
    ['z powództwa Pawła Kowalskiego przeciwko Agacie Nowak', `z powództwa ${N} przeciwko ${N}`],
    ['Pismo Jerzego Nowaka wpłynęło wczoraj.', `Pismo ${N} wpłynęło wczoraj.`],
    ['Jerzemu Nowakowi, Ignacemu Nowakowi, z Antonim Nowakiem', `${N}, ${N}, z ${N}`],
    ['Pismo Jerzego Brzęczyszczykiewicza wpłynęło.', `Pismo ${N} wpłynęło.`],
    ['z Jackiem Kowalskim, z Henrykiem Lisem, z Maćkiem Nowakiem', `z ${N}, z ${N}, z ${N}`],
    ['byłem u Tomka Kowalskiego, od Krzyśka Nowaka, dla Stasia Lisa', `byłem u ${N}, od ${N}, dla ${N}`],
    ['od Jadzi Nowak, dla Gosi Mróz, zadzwoń do Wojtka Lisa', `od ${N}, dla ${N}, zadzwoń do ${N}`],
    ['Monice Mazur, Marcie Kowalskiej, Jadwidze Kowalczyk, Barbarze Wiśniewskiej', `${N}, ${N}, ${N}, ${N}`],
    // formy-słowa tylko tuż przed nazwiskiem (maską)
    ['prezent od Ani Kowalskiej, od Marka Kowalskiego', `prezent od ${N}, od ${N}`],
  ]);
  keep([
    'Kościół św. Jerzego Męczennika',
    'Katedra Świętego Jerzego Męczennika.',
    'Sobór św. Jerzego Zwycięzcy.',
    'Fundacja Jerzego Owsiaka.',
    'Pomnik Jerzego Waszyngtona stoi w parku.',
    // „Jerzego Waszyngtona 12" bez kontekstu adresu — patrz test.skip „fix3: ulica z patronem bez kontekstu…"
    'Szkoła im. Jerzego Kukuczki',
    'Ewangelia według św. Marka',
    'Marka Toyota zdobyła nagrodę.',
    'Marka Własna Biedronki',
    'Ani Policja, ani Straż Miejska nie przyjechały.',
    'kurs franka szwajcarskiego',
    'Walka z korupcją trwa.',
    'Arka Noego',
    'Antonim słowa wysoki',
    'parafia św. Antoniego Padewskiego',
  ]);
  // „św." jako świadek przed imieniem w bierniku dalej maskuje osobę
  masked([['Sąd przesłuchał św. Annę Kowalską.', `Sąd przesłuchał św. ${N}.`]]);
});
test('b7 K51: imiona zapisane bez ogonków', () => {
  masked([
    ['Rozmawialem z Lukaszem Wisniewskim', `Rozmawialem z ${N}`],
    ['Michal Nowak napisal', `${N} napisal`],
    ['[12:02] Michal Nowak: ok', `[12:02] ${N}: ok`],
    ['Odbiorca: MALGORZATA SZYMANSKA', `Odbiorca: ${N}`],
    ['Odbiorca: Lukasz Nowak', `Odbiorca: ${N}`],
    ['Wnioskodawca: LUKASZ PAWŁOWSKI', `Wnioskodawca: ${N}`],
  ]);
  keep([
    'Hej Michal, dzieki za info',
    'Ewangelia wg sw. Lukasza',
    'parafia sw. Jozefa Oblubienca w Krakowie',
    'kosciol pw. sw. Michala Archaniola',
    'archiwum Stasi',
    'samoloty Rafale',
    'Zaklina Rzeczywistosc',
    'Roza Wiatrow',
    'Rondo Jozefa Bema',
    'szpital im. Jana Pawla II',
    'KASKI OCHRONNE',
    'SAD REJONOWY W JAROSLAWIU',
  ]);
});
test('b7 K67: imiona rodziców za zamaskowaną osobą', () => {
  masked([
    ['Krzysztof Wróbel, syn Józefa i Marii, PESEL 62093011114', `${N}, syn ${N} i ${N}, PESEL ${PS}`],
    ['1. KOWALSKI PIOTR, syn STANISŁAWA, HALINY, PESEL 65093035795', `1. ${N}, syn ${N}, ${N}, PESEL ${PS}`],
    ['Jan Kowalski s. Stanisława i Haliny', `${N} s. ${N} i ${N}`],
    // skrót „s." bez dwóch imion i przymiotnik po „syn" nie są imionami rodziców
    ['Jan Kowalski, s. 15 protokołu.', `${N}, s. 15 protokołu.`],
    ['Jan Kowalski, syn marnotrawny, wrócił.', `${N}, syn marnotrawny, wrócił.`],
    // od klasy 5 (pokrewieństwo jako kotwica) imię za „syn” jest osobą także bez maski przed nim
    ['Mój syn Józef ma pięć lat.', `Mój syn ${N} ma pięć lat.`],
  ]);
  keep(['Jezus, syn Józefa i Maryi, nauczał.', 'Parafia Świętego Józefa']);
});
test('b7 K53: data urodzenia po formie osobowej „urodził(a) się"', () => {
  masked([
    ['urodziłam się 12.05.1990 w Łodzi', `urodziłam się ${DU} w ${C}`],
    ['Urodziłem się 1 stycznia 1980 r.', `Urodziłem się ${DU} r.`],
    ['urodziłam się dnia 12.05.1990 r.', `urodziłam się dnia ${DU} r.`],
    ['urodziliśmy się 02.07.2019', `urodziliśmy się ${DU}`],
  ]);
  keep([
    'Dziecko urodzi się około 12.05.2026.',
    'dzieci, które urodziły się po 1 stycznia 2016 r.',
    'urodziła się 12.03.1953 r. lub później',
    'Zapraszam na urodziny w sobotę 12.05.2024',
  ]);
});
test('b7 K56: ulica z numerem bez „ul." po etykiecie zamieszkania', () => {
  masked([
    ['Adres zamieszkania: Lipowa 14/3, Gdańsk', `Adres zamieszkania: ${A}, ${C}`],
    ['Adres zamieszkania: Gdańsk, Lipowa 14/3', `Adres zamieszkania: ${C}, ${A}`],
    ['Adres zamieszkania: Mickiewicza 5/2, Kraków', `Adres zamieszkania: ${A}, ${C}`],
    ['Adres zamieszkania: Jana Pawła II 14/3, Gdańsk', `Adres zamieszkania: ${A}, ${C}`],
    ['Zamieszkały: Zalesie 45', `Zamieszkały: ${A}`],
    ['Anna Nowak, zam. Rynek 15 m. 3 w Krakowie.', `${N}, zam. ${A} w ${C}.`],
    ['zamieszkała Wybrzeże Kościuszkowskie 31/33 w Warszawie', `zamieszkała ${A} w ${C}`],
    ['Adres: Lipowa 14/3, Gdańsk', `Adres: ${A}, ${C}`],
  ]);
  keep([
    'Nr zam. 45/2024 z dnia 12.03.2024',
    'Zam. Laptop 2 szt. do działu IT.',
    'zam. Kawa 3 opakowania',
    'Zam. Dostawa 15 zł netto.',
    'Adres: Sala 5',
    'Adres: Windows 10',
    'Adres: Gdańsk 2024',
    'Adres siedziby: Sąd Rejonowy 5',
    'Rynek 15 to miejsce spotkań',
    'zamieszkały w Polsce od 15 lat',
    'Adres zamieszkania: Pokój 12',
    'zam. Nowa Wieś 7a',
  ]);
});
test('b7 K58: kwalifikator systemu w etykiecie loginu', () => {
  masked([
    ['Login AD: wkozlowski\nLogin (AD): wkozlowski', `Login AD: ${LG}\nLogin (AD): ${LG}`],
    ['Login SAP: wkozlowski', `Login SAP: ${LG}`],
    ['Login do VPN: wkozlowski', `Login do VPN: ${LG}`],
    ['Login [AD]: wkozlowski', `Login [AD]: ${LG}`],
    ['Login – AD: wkozlowski', `Login – AD: ${LG}`],
    ['User AD: wkozlowski', `User AD: ${LG}`],
    ['Nazwa użytkownika AD: wkozlowski', `Nazwa użytkownika AD: ${LG}`],
    ['Login domenowy (AD): wkozlowski', `Login domenowy (AD): ${LG}`],
    ['Login AD:\nwkozlowski', `Login AD:\n${LG}`],
    ['Login AD: wkozlowski (konto zablokowane)', `Login AD: ${LG} (konto zablokowane)`],
  ]);
  keep([
    'Login FAILED: Invalid password',
    'Login SSO: Okta',
    'Login MFA: SMS',
    'Login URL: portal.firma.pl',
    'User SAP: Administrator',
    'Login AD: root',
    'Login VPN: tak',
    'Login AD: wymagany',
    'User-Agent: Mozilla/5.0',
  ]);
});
test('b7 K60: vCard z parametrami „TEL;TYPE=" i atrybuty XML z danymi osoby', () => {
  masked([
    ['TEL;TYPE=WORK:22 123 45 67', 'TEL;TYPE=WORK:[TELEFON]'],
    ['TEL;WORK;VOICE:22 123 45 67', 'TEL;WORK;VOICE:[TELEFON]'],
    [
      '<Pelnomocnik imie="Piotr" nazwisko="Lewandowski" dataUrodzenia="1978-01-09"/>\n<Adres ulica="Ogrodowa 8" kod="62-800" miasto="Kalisz"/>',
      `<Pelnomocnik imie="${N}" nazwisko="${N}" dataUrodzenia="${DU}"/>\n<Adres ulica="${A}" kod="${KOD}" miasto="${C}"/>`,
    ],
    [`<osoba imie='Anna' nazwisko='Gzik' pesel='85031412347'/>`, `<osoba imie='${N}' nazwisko='${N}' pesel='${PS}'/>`],
  ]);
  keep([
    '<xs:element name="Nazwisko" type="xs:string"/>',
    '<input name="imie" type="text">',
    '<Podmiot osoba="prawna"/>',
    'Hotel; pokój 22 123 45 67',
  ]);
});
test('b7 K64: przeniesienie wyrazu za maską i tekst rozstrzelony w wartości pola', () => {
  masked([
    ['z powództwa Barbary Wojciechow-\nskiej przeciwko', `z powództwa ${N} przeciwko`],
    ['Barbara Woj-\nciechowska', N],
    ['02-511 Warsza-\nwa', `${KOD} ${C}`],
    ['Imię i nazwisko: K R Z Y S Z T O F   M A Z U R', `Imię i nazwisko: ${N}`],
  ]);
  keep(['Imię\n\nN I P', 'Nazwisko\n\nP E S E L', 'przedsię-\nbiorstwa', 'Sąd Rejonowy dla Warszawy-\nŚródmieścia', 'W N I O S E K   O   W Y D A N I E']);
});
test('b7 b5-pominięte: kotwica pojazdowa w odmianie i miejscownik miejscowości po „zam. w"', () => {
  masked([
    ['Wykaz pojazdów: WE 12345, GD 2345A', `Wykaz pojazdów: ${NR}, ${NR}`],
    ['Kierujący autem WE 12345 zbiegł.', `Kierujący autem ${NR} zbiegł.`],
    ['Kierowca przyczepą WE 6789P wjechał.', `Kierowca przyczepą ${NR} wjechał.`],
    ['Jan Kowalski, zam. w Kraśniku, ul. Lipowa 5', `${N}, zam. w ${C}, ${A}`],
    ['zameldowany w Piasecznie.', `zameldowany w ${C}.`],
  ]);
  keep([
    'Rysunki wykonano w programie AutoCAD 2024.',
    'dla pojazdów PN 2020',
    'Liczba pojazdów według GUS 2023 wzrosła.',
    'Liczba samochodów w KRS 1234 była wysoka.',
    'Dla samochodów z silnikiem TDI 2000 nie.',
    'zamieszkały w Polsce od 15 lat',
    'zamieszkała w Domu Pomocy Społecznej',
    'zamieszkały na Śląsku',
    'Urząd Miasta w Kraśniku',
    'osób zamieszkałych w Świdniku',
  ]);
});
test('b7 K56: ulica z patronem w dopełniaczu i numerem bez „ul." przy miejscowości albo za osobą', () => {
  masked([
    ['Jana Pawła II 14/3, Gdańsk', `${A}, ${C}`],
    ['Anna Kowalska, Jana Pawła II 5', `${N}, ${A}`],
    ['Ignacego Łukasiewicza 5, 35-001 Rzeszów', `${A}, ${KOD} ${C}`],
  ]);
  keep(['rondo Jana Pawła II w Krakowie', 'Wyrok z dnia 12 maja, Kraków']);
  // patron z numerem domu bez pewnej kotwicy adresu nie zostaje jawny: maska osoby jak w v0.46.23
  masked([['Na Jana Pawła II 5 mieszka Jan.', `Na ${N} II 5 mieszka Jan.`]]);
  masked([['Pismo Jerzego Nowaka 12 maja wpłynęło.', `Pismo ${N} 12 maja wpłynęło.`]]);
});
test('b7 regresje: przeniesienie wyrazu tylko, gdy początek z ogonem tworzy nazwisko albo miasto', () => {
  masked([
    ['z powództwa Barbary Wojciechow-\nskiej przeciwko', `z powództwa ${N} przeciwko`],
    ['Wniosek złożył Jan Wojciechow-\nski z Radomia.', `Wniosek złożył ${N} z Radomia.`],
    ['02-511 Warsza-\nwa', `${KOD} ${C}`],
    ['Jan Kowalski-\nkierownik.', `${N}-\nkierownik.`],
    ['Wniosek złożył Adam Mazur-\nnastępnie go wycofał.', `Wniosek złożył ${N}-\nnastępnie go wycofał.`],
    ['Rozmawiałem z Anną Nowak-\nktóra potwierdziła.', `Rozmawiałem z ${N}-\nktóra potwierdziła.`],
    ['Uczestnicy: Jan Nowak-\nprezes, Anna Lis-\nsekretarz.', `Uczestnicy: ${N}-\nprezes, ${N}-\nsekretarz.`],
    ['Kierownik: Jan Kowal-\nkierownik działu odpowiada za BHP.', `Kierownik: ${N}-\nkierownik działu odpowiada za BHP.`],
  ]);
});
test('b7 regresje: tabela z nagłówkiem — wiersze instytucji, kolejny nagłówek, podsumowanie, data pod telefonem', () => {
  masked([
    ['Nazwisko i imię,Miasto\nKowalski Jan,Kraków\nUrząd Miasta,Łódź', `Nazwisko i imię,Miasto\n${N},${C}\nUrząd Miasta,Łódź`],
    ['Lp;Imię i nazwisko;Miejscowość\n1;Jan Kowalski;Radom\n2;Gminny Ośrodek Kultury;Kozienice', `Lp;Imię i nazwisko;Miejscowość\n1;${N};${C}\n2;Gminny Ośrodek Kultury;Kozienice`],
    ['Nazwisko,Imię,Pokój\nNowak,Jan,12\nProdukt,Cena,Ilość\nZając pluszowy,29.99,5', `Nazwisko,Imię,Pokój\n${N},${N},12\nProdukt,Cena,Ilość\nZając pluszowy,29.99,5`],
    ['Imię;Nazwisko;Telefon\nJan;Nowak;501 234 567\nStan na;;01.10.2026', `Imię;Nazwisko;Telefon\n${N};${N};[TELEFON]\nStan na;;01.10.2026`],
    ['Imię\tNazwisko\tTelefon\nJan\tNowak\t501 234 567\nWydruk z dnia\t\t2026-10-01', `Imię\tNazwisko\tTelefon\n${N}\t${N}\t[TELEFON]\nWydruk z dnia\t\t2026-10-01`],
    ['Nazwisko\tImię\nRazem działów\tWszyscy', 'Nazwisko\tImię\nRazem działów\t[IMIĘ I NAZWISKO]'],
    ['Imię;Telefon\nJan;501 234 567', `Imię;Telefon\n${N};[TELEFON]`],
  ]);
  keep([
    'Imię i nazwisko,Miejscowość,Kwota\nOchotnicza Straż Pożarna,Zalesie,10000',
    'Imię i nazwisko;Adres\nOchotnicza Straż Pożarna;Zalesie 12',
    'Imię;Data imienin\nAnna;26 lipca',
    'Imię,Liczba nadań\nZofia,1234',
    '| Imię | Liczba nadań w 2023 |\n|------|------|\n| Zofia | 4512 |',
    'Imię,Płeć,Pochodzenie\nJan,M,hebrajskie',
  ]);
});
test('b7 regresje: miejscownik po „zam. w" — kraje, góry i placówki to nie miejscowość', () => {
  masked([
    ['Jan Kowalski, zam. w Kraśniku, ul. Lipowa 5', `${N}, zam. w ${C}, ${A}`],
    ['Jan Kowalski, zam. w Kozienicach.', `${N}, zam. w ${C}.`],
  ]);
  keep([
    'Zam. w Tatrach.',
    'Zamieszkały w Iranie.',
    'Zam. w Klasztorze.',
    'zam. w Libanie',
    'zamieszkały w Ekwadorze.',
    'Gmina Kobylnica, zam. w Budynku nr 5',
  ]);
  masked([['Jan Kowalski, zam. w Kazachstanie.', `${N}, zam. w Kazachstanie.`]]);
});
test('b7 regresje: kotwica pojazdowa w odmianie — kwota z kodem waluty i marka z rocznikiem to nie tablica', () => {
  masked([
    ['Kierujący autem WE 12345 zbiegł.', `Kierujący autem ${NR} zbiegł.`],
    ['Wykaz pojazdów: WE 12345, GD 2345A', `Wykaz pojazdów: ${NR}, ${NR}`],
    ['Właściciel samochodu WPI 2019 zgłosił kradzież.', `Właściciel samochodu ${NR} zgłosił kradzież.`],
  ]);
  keep([
    'Wartość samochodów wynosi PLN 45000.',
    'Leasing pojazdów: CHF 12000 miesięcznie.',
    'Liczba pojazdów: SZT 1200.',
    'Wartość samochodów to EUR 12000.',
    'Przetarg na dostawę samochodów KIA 2019.',
    'Liczba pojazdów: DAF 2018 - 3 szt.',
    'Dzierżawa przyczepą SAM 2012.',
    'Pojazdów marki MAN TGL 2012',
  ]);
});
test('b7 regresje: ulica z patronem — „im." i rok to nie adres, kod pocztowy i „zam." kotwiczą', () => {
  masked([
    ['Anna Nowak, zam. Jana Pawła II 14, 28-500 Busko', `${N}, zam. ${A}, ${KOD} ${C}`],
    ['Anna Nowak, zam. Jana Pawła II 14, Busko', `${N}, zam. ${A}, Busko`],
    ['Anna Nowak, zam. Jana Pawła II 14, Gdańsk', `${N}, zam. ${A}, ${C}`],
    ['Wypłata dla Jana Kowalskiego 2023, Warszawa', `Wypłata dla ${N} 2023, Warszawa`],
  ]);
  keep([
    'Nagroda im. Jana Kochanowskiego 2023, Kraków',
    'Głosowanie w lokalu Szkoły Podstawowej im. Jana Pawła II 3, Kraków.',
    'Ośrodek Sportu im. Kazimierza Górskiego 3, Słupsk',
  ]);
});
test('b7 regresje: „urodził(a) się" tylko o osobie', () => {
  masked([
    ['Jan Nowak urodził się 12 maja 1980 r. w Krakowie.', `${N} urodził się ${DU} r. w ${C}.`],
    ['Urodził się w Krakowie, a później przeprowadził się do Łodzi.', `Urodził się w ${C}, a później przeprowadził się do Łodzi.`],
    ['Wnioskodawczyni urodziła się w Radomiu.', `Wnioskodawczyni urodziła się w ${C}.`],
    ['Urodziłem się 12 maja 1980 r. w Krakowie.', `Urodziłem się ${DU} r. w ${C}.`],
  ]);
  keep([
    'W 2023 r. najwięcej dzieci urodziło się w Krakowie.',
    'Pomysł urodził się 12 maja 2020 r. podczas spotkania.',
    'Projekt urodził się w Krakowie.',
    'Idea urodziła się w Gdańsku.',
    'Festiwal urodził się w Opolu w 1963 r.',
    'Cielę urodziło się 3.04.2025.',
    'Patron szkoły Jan Paweł II urodził się 18 maja 1920 r. w Wadowicach.',
  ]);
  masked([['Mikołaj Kopernik urodził się 19 lutego 1473 r. w Toruniu.', `${N} urodził się 19 lutego 1473 r. w Toruniu.`]]);
});
test('b7 regresje: postacie literackie z odmianą zdrobnień i bez ogonków to nie osoba', () => {
  keep([
    'Przygody Tomka Sawyera to klasyka.',
    'Przygody Kubusia Puchatka to klasyka.',
    'Kubus Puchatek i przyjaciele',
    'Kubuś Puchatek i przyjaciele',
    'W pustyni i w puszczy: Staś Tarkowski i Nel.',
    'Pan Wołodyjowski to lektura.',
    'PAN WOŁODYJOWSKI',
  ]);
  masked([
    ['Przygody Tomka Nowaka to sprawa sądowa.', `Przygody ${N} to sprawa sądowa.`],
    ['Świadek Stanisław Tarkowski zeznał.', `Świadek ${N} zeznał.`],
    ['Pozwany Michał Anioł nie stawił się.', `Pozwany ${N} nie stawił się.`],
    ['Wnioskodawca: Staś Tarkowski', `Wnioskodawca: ${N}`],
    ['Tomek Sawyer, PESEL 80010112345', `${N}, PESEL [PESEL]`],
    ['Pozwany Tomek Sawyer nie stawił się.', `Pozwany ${N} nie stawił się.`],
  ]);
});
test('b7 regresje: wiersz z obcym imieniem spoza słownika dalej maskuje adres i dokument', () => {
  masked([
    ['Imię i nazwisko;Adres;Telefon\nLiu Wei;Lipowa 5;501 234 567', 'Imię i nazwisko;Adres;Telefon\nLiu Wei;[ADRES];[TELEFON]'],
    ['Nazwisko;Imię;Nr dowodu\nSmith;John;ABC123456', 'Nazwisko;Imię;Nr dowodu\nSmith;John;[NR-DOWODU]'],
  ]);
  keep(['Imię i nazwisko,Miasto\nZielona Góra Sp. z o.o.,Zielona Góra']);
});
test('b7 regresje: strażniki tablicy i „urodził się" nie odsłaniają prawdziwych danych', () => {
  masked([
    ['Kierujący autem WPI 2019 zbiegł.', `Kierujący autem ${NR} zbiegł.`],
    ['Holowanie przyczepą WPI 2019.', `Holowanie przyczepą ${NR}.`],
    ['Wykaz pojazdów: WPI 2019, WE 12345', `Wykaz pojazdów: ${NR}, ${NR}`],
    ['Kowalski urodził się 12 maja 1980 r. w Radomiu.', `${N} urodził się ${DU} r. w ${C}.`],
    ['Dziecko urodziło się 12.03.2020 r. w Radomiu.', `Dziecko urodziło się ${DU} r. w ${C}.`],
    ['Wnuczka urodziła się 12.03.2010 w Radomiu.', `Wnuczka urodziła się ${DU} w ${C}.`],
    ['Bliźnięta urodziły się 12.03.2020 r.', `Bliźnięta urodziły się ${DU} r.`],
    ['Królikowski urodził się 12.03.1980 w Radomiu.', `${N} urodził się ${DU} w ${C}.`],
  ]);
});
test('b7 regresje r2: „urodził się" w pouczeniu, przykładzie, biogramie władcy i przy organizacji to nie dane osoby', () => {
  keep([
    'Jan Paweł II urodził się 18 maja 1920 r. w Wadowicach.',
    'Jeżeli dziecko urodziło się 1 czerwca 2026 r., wniosek należy złożyć w ciągu 3 miesięcy.',
    'Przykład: dziecko urodziło się 10 marca 2026 r.',
    'Przykład: ubezpieczony urodził się 1 lipca 1958 r.',
    'Solidarność urodziła się 31 sierpnia 1980 r. w Gdańsku.',
    'NSZZ Solidarność urodził się 31 sierpnia 1980 r. w Gdańsku',
    'Znany aktor urodził się w Radomiu w 1950 r.',
  ]);
  masked([
    ['Osoba, która urodziła się w Kielcach, a mieszka w Radomiu, składa wniosek.', `Osoba, która urodziła się w Kielcach, a mieszka w ${C}, składa wniosek.`],
    ['Kardynał Stefan Wyszyński urodził się 3 sierpnia 1901 r.', `Kardynał ${N} urodził się 3 sierpnia 1901 r.`],
    // pułapki: osoba z imienia i nazwiska oraz podmiot rolowy bez przykładu dalej dostają maskę daty
    ['Jan Kowalski urodził się 5 maja 1980 r. w Radomiu.', `${N} urodził się ${DU} r. w ${C}.`],
    ['Wnioskodawca urodził się 5 maja 1980 r. w Radomiu.', `Wnioskodawca urodził się ${DU} r. w ${C}.`],
    ['Dziecko urodziło się 12.03.2020 r. w Radomiu.', `Dziecko urodziło się ${DU} r. w ${C}.`],
  ]);
});
test('b7 regresje r2: tablica z rocznikiem po kotwicy pojazdowej — skrót, kod silnika, typ pojazdu, „r."', () => {
  keep([
    'Autem PKP 2024 nie pojedziesz.',
    'Autem TDI 2008.',
    'Autem LPG 2010 dojechano.',
    'Wyjechał autem CNG 2018.',
    'Autem TIR 2015.',
    'Autem OSP 2012 wyjeżdża straż.',
    'Autem SUV 2020 jeździ wójt.',
    'Przyczepą TPV 2019.',
    'Wykaz pojazdów: GBA 2010.',
    'Zakup pojazdów: GBA 2023 r.',
    'Autem PKS 2019 r. dojedzie 30 osób.',
  ]);
  masked([
    ['Kierujący autem WPI 2019 zbiegł.', `Kierujący autem ${NR} zbiegł.`],
    ['Wykaz pojazdów: WPI 2019, WE 12345', `Wykaz pojazdów: ${NR}, ${NR}`],
    ['Autem WE 6789P odjechał.', `Autem ${NR} odjechał.`],
  ]);
});
test('b7 regresje r2: homograf po roli procesowej przed formą prawną to firma', () => {
  keep([
    'Powód Kruk S.A. z siedzibą we Wrocławiu wniósł pozew.',
    'Pełnomocnik powoda Kruka S.A.',
    'Pozwana Sowa Ubezpieczenia S.A.',
    'Pozwany Wilk Sp. z o.o.',
    'Pozwana Wrona i Wspólnicy Sp. k.',
    'Powód Lis Logistics Sp. z o.o.',
    'Powód Zając Transport sp. j.',
    'Pełnomocnik powoda Kruk Towarzystwo Funduszy Inwestycyjnych S.A.',
  ]);
  masked([
    ['Powód Kruk wniósł pozew.', `Powód ${N} wniósł pozew.`],
    ['Pozwany Wilk nie stawił się.', `Pozwany ${N} nie stawił się.`],
  ]);
});
test('b7 regresje r2: miejscownik po „zam. w" — państwo, kraina i koszary to nie miejscowość', () => {
  keep(['Cudzoziemiec zam. w Sudanie.', 'Wcześniej zamieszkały w Palestynie.', 'zamieszkała w Donbasie', 'Cudzoziemka zam. w Jemenie, ubiega się o ochronę.']);
  masked([
    ['Jan Kowalski, zam. w Kurpiach.', `${N}, zam. w Kurpiach.`],
    ['Jan Kowalski, zam. w Ponidziu.', `${N}, zam. w Ponidziu.`],
    ['Jan Kowalski, zam. w Koszarach.', `${N}, zam. w Koszarach.`],
    ['Jan Kowalski, zam. w Zalesiu.', `${N}, zam. w ${C}.`],
    ['Jan Kowalski, zam. w Świdniku, zeznaje.', `${N}, zam. w ${C}, zeznaje.`],
  ]);
});
test('b7 regresje r2: imię i nazwisko WERSALIKAMI postaci historycznej w zapisie mieszanym', () => {
  keep(['Józef PIŁSUDSKI.', 'Lektura: Henryk SIENKIEWICZ, Adam MICKIEWICZ, Stefan ŻEROMSKI, Maria KONOPNICKA', 'Jan MATEJKO', 'Kompozytorzy: Karol SZYMANOWSKI, Henryk WIENIAWSKI']);
  masked([
    ['Anna KOWALSKA', N],
    ['Pacjent: KOWALSKA Anna', `Pacjent: ${N}`],
  ]);
});
test('postacie historyczne: poprawny dopełniacz wszystkich nazwisk listy (ORZESZKOWEJ, JAGIEŁŁY, FREDRY)', () => {
  expect([...HISTORIC_SURNAMES_GEN].sort()).toEqual(
    (
      'jagiełły matejki sobieskiego kopernika chopina skłodowskiej piłsudskiego mickiewicza słowackiego kościuszki moniuszki sienkiewicza ' +
      'konopnickiej wyspiańskiego paderewskiego kochanowskiego norwida żeromskiego reymonta szymanowskiego wieniawskiego lutosławskiego ' +
      'fredry krasickiego orzeszkowej'
    )
      .split(' ')
      .sort(),
  );
});
test('postacie historyczne: dopełniacz rzeczownikowego „-a" to „-y" („-i" po k/g), przymiotnikowego „-ej"', () => {
  const gen = (xs: string[]) => xs.map(historicSurnameGenitive);
  expect(gen(['wałęsa', 'zagłoba', 'kmicica', 'wołodyjowska'])).toEqual(['wałęsy', 'zagłoby', 'kmicicy', 'wołodyjowskiej']);
  expect(gen(['kruszynka', 'zawisza', 'grzegorzewska', 'potocka', 'grodzka', 'orzeszkowa'])).toEqual([
    'kruszynki',
    'zawiszy',
    'grzegorzewskiej',
    'potockiej',
    'grodzkiej',
    'orzeszkowej',
  ]);
  expect(gen(['noga', 'piłsudski', 'matejko', 'fredro', 'chopin'])).toEqual(['nogi', 'piłsudskiego', 'matejki', 'fredry', 'chopina']);
});
test('b7 regresje r2: atrybut XML z kluczem osobowym — ustawienie, etykieta i wypełniacz to nie osoba', () => {
  keep([
    '<Ustawienia imie="tak" nazwisko="tak"/>',
    '<Pola imie="wymagane" nazwisko="opcjonalne"/> <Sort nazwisko="rosnąco"/>',
    '<a nazwisko="true" imie="false"/> <a imie="string"/>',
    '<adresat imie="Imię" nazwisko="Nazwisko"/>',
    '<urzednik imie="Kierownik" nazwisko="Referatu"/> <adresat imie="Wójt" nazwisko="Gminy"/>',
    '<pracownik nazwisko="Wakat"/> <osoba imie="Brak" nazwisko="Danych"/> <osoba nazwisko="Anonim"/> <osoba nazwisko="Zastrzeżone"/>',
  ]);
  masked([
    ['<osoba imie="Jan" nazwisko="Kowalski"/>', `<osoba imie="${N}" nazwisko="${N}"/>`],
    ['<osoba nazwisko="Marszałek"/>', `<osoba nazwisko="${N}"/>`],
    ['<Osoba imie="Anna" nazwisko="Gzik" miasto="Kalisz"/>', `<Osoba imie="${N}" nazwisko="${N}" miasto="${C}"/>`],
  ]);
});
test('b7 regresje r2: wypełniacz w polu imienia, także rozstrzelony', () => {
  keep(['Imię i nazwisko: W A K A T', 'Nazwisko: D O   U Z U P E Ł N I E N I A', 'Imię i nazwisko: WAKAT', 'Nazwisko: Zastrzeżone']);
  masked([
    ['Imię i nazwisko: J A N   N O W A K', `Imię i nazwisko: ${N}`],
    ['Nazwisko: Wakatowski', `Nazwisko: ${N}`],
  ]);
});
test('b7 regresje r2: tabela — wiersz instytucji kościelnej i wiersz bez osoby', () => {
  keep(['Lp;Imię i nazwisko;Kwota\n1;Parafia św. Józefa;100\n2;Kościół św. Anny;50', 'Imię;Nazwisko;Miasto\nWakat;-;Warszawa\nSala;konferencyjna;Gdańsk']);
  masked([
    ['Lp;Imię i nazwisko;Kwota\n1;Parafia św. Józefa;100\n3;Jan Kowalski;20', `Lp;Imię i nazwisko;Kwota\n1;Parafia św. Józefa;100\n3;${N};20`],
    ['Imię;Nazwisko;Miasto\nJan;Kowalski;Kraków', `Imię;Nazwisko;Miasto\n${N};${N};${C}`],
    ['Lp.,Imię i nazwisko,Adres,Kwota\n3,Parafia Rzymskokatolicka pw. Św. Jana,Kościelna 1 Zalesie,0', `Lp.,Imię i nazwisko,Adres,Kwota\n3,${N} pw. Św. Jana,Kościelna 1 Zalesie,0`],
    ['Imię i nazwisko;Adres;Telefon\nLiu Wei;Lipowa 5;501 234 567', 'Imię i nazwisko;Adres;Telefon\nLiu Wei;[ADRES];[TELEFON]'],
  ]);
});
test('b7 regresje r2: odsyłacz formularza po etykiecie zamieszkania to nie adres', () => {
  keep(['Adres zamieszkania: Rubryka 7.', 'Adres zamieszkania: Strona 2.', 'Zamieszkała: Lat 5.', 'Adres zamieszkania: Tabela 3.', 'Adres zamieszkania: Wariant 2.']);
  masked([['Adres zamieszkania: Lipowa 7.', `Adres zamieszkania: ${A}.`]]);
});
test('b7 regresje r2: ulica z patronem i numerem po etykiecie, „przy" i osobie — bez kaplicy i urzędu', () => {
  masked([
    ['Adres: Jana Pawła II 5', `Adres: ${A}`],
    ['Jan Nowak zamieszkały przy Jana Pawła II 5.', `${N} zamieszkały przy ${A}.`],
    ['Strony: Anna Kowalska – Jana Pawła II 5.', `Strony: ${N} – ${A}.`],
    ['Strony: Anna Kowalska; Jana Pawła II 5; Zalesie.', `Strony: ${N}; ${A}; Zalesie.`],
    ['Właściciel: Jan Nowak (Jana Pawła II 5).', `Właściciel: ${N} (${A}).`],
    ['Adres: Kazimierza Wielkiego 5', `Adres: ${A}`],
    ['Adres: Władysława Jagiełły 5', `Adres: ${A}`],
    ['Jan Nowak zam. przy Kazimierza Wielkiego 5 w Zalesiu', `${N} zam. przy ${A} w Zalesiu`],
    ['Anna Kowalska – Kazimierza Wielkiego 12', `${N} – ${A}`],
    ['Jan Nowak, Jana Pawła II 5', `${N}, ${A}`],
  ]);
  keep([
    'Kaplica św. Jana Pawła II 2, Wadowice.',
    'Dokumenty należy składać w Urzędzie Gminy, Jana Pawła II 5, Kraków, pok. 12.',
    'Szkoła Podstawowa im. Jana Pawła II 3, Kraków',
  ]);
});
test('audyt końcowy r1: „dzwonić pod" bez „numer" to kotwica telefonu także przez łamanie wiersza', () => {
  masked([
    ['proszę dzwonić pod 512 345\n678 wieczorem', 'proszę dzwonić pod [TELEFON] wieczorem'],
    ['proszę dzwonić pod 512\n345 678', 'proszę dzwonić pod [TELEFON]'],
    ['zadzwoń na 22 123 45 67', 'zadzwoń na [TELEFON]'],
  ]);
  keep(['Dzwonił w sprawie faktury 512 345\n678.', 'Dzwonnica pod 512\n345 678']);
});
test('audyt końcowy r1: login będący zwykłym wyrazem nie rozlewa się na prozę', () => {
  masked([
    ['Login: mazur\nPodczas uroczystości orkiestra zagrała mazur.', 'Login: [LOGIN]\nPodczas uroczystości orkiestra zagrała mazur.'],
    [
      'Imię i nazwisko: Adam Wilk\nLogin AD: wilk\nUwaga: kamera nagrała, jak wilk przechodzi przez ogrodzenie.',
      `Imię i nazwisko: ${N}\nLogin AD: [LOGIN]\nUwaga: kamera nagrała, jak wilk przechodzi przez ogrodzenie.`,
    ],
    ['Login AD: zima\nW tym roku zima przyszła wcześnie.', 'Login AD: [LOGIN]\nW tym roku zima przyszła wcześnie.'],
    // uchwyt osoby i token z domeną nadal rozlewamy
    ['Login: jkowalski\nKonto jkowalski zablokowano.', 'Login: [LOGIN]\nKonto [LOGIN] zablokowano.'],
    ['Login: FIRMA\wilk\nKonto FIRMA\wilk i wilk w lesie.', 'Login: [LOGIN]\nKonto [LOGIN] i wilk w lesie.'],
    ['Login: kasia_n\nkasia_n zgłosiła awarię.', 'Login: [LOGIN]\n[LOGIN] zgłosiła awarię.'],
  ]);
});
test('audyt końcowy r1: patron z tytułem po „im." i „ul." to nie osoba z pisma', () => {
  keep([
    'Szpital Specjalistyczny im. dr. Wilka w Krakowie.',
    'Leczony w Szpitalu im. prof. Mazura w Bydgoszczy.',
    'Poradnia im. dr Sowy',
    'Centrum Onkologii im. prof. Lisa.',
    'Ośrodek im. prof. dr hab. Wilka.',
  ]);
  masked([['Pacjenta zbadał dr Wilk.', `Pacjenta zbadał dr ${N}.`]]);
  // patron nie dostaje pseudonimu pracownika o tym samym nazwisku
  const r = redactPII('Szpital im. dr. Wilka w Pucku. Ratownik Marek Wilk otrzymał premię.', { pseudonyms: true });
  expect(r.redacted).toBe('Szpital im. dr. Wilka w Pucku. Ratownik [OSOBA-A] otrzymał premię.');
});
test('audyt końcowy r1: patron z „Ks." wielką literą i z tytułem duchownym po głowie nazwy', () => {
  keep([
    'Budynek przy ul. Ks. Jerzego Popiełuszki.',
    'Szkoła im. Ks. Jerzego Popiełuszki w Mszczonowie.',
    'Rondo Ks. Jerzego Popiełuszki',
    'Budynek przy ul. Ks. Józefa Tischnera.',
    'ul. Gen. Józefa Bema',
    'Parafia pw. ks. Jerzego Popiełuszki.',
    'Radni dyskutowali o placu przy kościele pw. bł. ks. Jerzego Popiełuszki.',
    'Nazwanie skweru imieniem ks. Jerzego Popiełuszki.',
    'Muzeum ks. Jerzego Popiełuszki',
    'Sanktuarium bł. ks. Jerzego Popiełuszki',
    'Kult ks. Jerzego Popiełuszki rośnie.',
  ]);
  masked([
    ['Byłem u ks. Jerzego Kuźmy.', `Byłem u ks. ${N}.`],
    ['Na ul. Długiej Dr Jan Kowalski zasłabł.', `Na ul. Długiej Dr ${N} zasłabł.`],
    [
      'Proboszcz parafii pw. ks. Jerzego Popiełuszki ks. Jan Kowalski odprawił mszę.',
      `Proboszcz parafii pw. ks. Jerzego Popiełuszki ks. ${N} odprawił mszę.`,
    ],
  ]);
});
test('audyt końcowy r1: patron po „bł." w całości jawny, bez maski samego nazwiska', () => {
  keep([
    'Parafia pw. bł. Józefa Kowalskiego w Krakowie.',
    'Kościół bł. Jana Nowaka',
    'Relikwie bł. Józefa Kowalskiego przeniesiono.',
    'W kościele bł. Anny Kowalskiej odbyła się msza.',
  ]);
  masked([['Wczoraj bł. Jan Kowalski', `Wczoraj bł. ${N}`]]);
});
test('audyt końcowy r1: pole formularza w wierszu zachowuje przecinek przed następną etykietą', () => {
  masked([
    ['Ulica: Lipowa, Nr domu: 3, Nr lokalu: brak, Miejscowość: Lublin', `Ulica: ${A}, Nr domu: ${A}, Nr lokalu: brak, Miejscowość: ${C}`],
    ['Ulica: Lipowa; Nr domu: 3', `Ulica: ${A}; Nr domu: ${A}`],
    ['Ulica: Krótka Nr domu: 7 Miejscowość: Mysiadło', `Ulica: ${A} Nr domu: ${A} Miejscowość: ${C}`],
  ]);
});
test('audyt końcowy r1: odpowiedź w pustym polu miejscowości WERSALIKAMI to nie miasto', () => {
  masked([
    ['ADRES ZAMIESZKANIA: UL. POLNA 3, 31-616 BRAK', 'ADRES ZAMIESZKANIA: [ADRES], [KOD-POCZTOWY] BRAK'],
    ['ADRES ZAMIESZKANIA: UL. POLNA 3, 31-616 JAK WYŻEJ', 'ADRES ZAMIESZKANIA: [ADRES], [KOD-POCZTOWY] JAK WYŻEJ'],
    ['ADRES ZAMIESZKANIA: UL. POLNA 3, 31-616 ODDZIAŁ ZUS', 'ADRES ZAMIESZKANIA: [ADRES], [KOD-POCZTOWY] ODDZIAŁ ZUS'],
    ['ADRES ZAMIESZKANIA: UL. POLNA 3, 31-616 ZAMELDOWANY OD 2010', 'ADRES ZAMIESZKANIA: [ADRES], [KOD-POCZTOWY] ZAMELDOWANY OD 2010'],
    ['ADRES ZAMIESZKANIA: UL. POLNA 3, 31-616 KRAKÓW', `ADRES ZAMIESZKANIA: [ADRES], [KOD-POCZTOWY] ${C}`],
  ]);
});
test('audyt końcowy r1: etykieta jednostki po przeniesieniu nie sklei się z miastem', () => {
  masked([
    ['Adres: ul. Polna 3, 05-074 Halinów-\npowiat miński', `Adres: ${A}, [KOD-POCZTOWY] ${C}-\npowiat miński`],
    ['Kaczyn 12, 26-050 Zagnańsk-\ngmina Zagnańsk', `${A}, [KOD-POCZTOWY] ${C}-\ngmina Zagnańsk`],
    ['02-511 Warsza-\nwa', `[KOD-POCZTOWY] ${C}`],
  ]);
});
test('audyt końcowy r1: imię matki w dopełniaczu spoza słownika maskowane razem z imieniem ojca', () => {
  masked([
    ['Anna Nowak, córka Henryka i Marianny, PESEL 62093011114.', `${N}, córka [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], PESEL [PESEL].`],
    ['Jan Kowalski, syn Władysława i Marianny, PESEL 62093011114.', `${N}, syn [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], PESEL [PESEL].`],
  ]);
  keep(['Jezus, syn Józefa i Maryi, nauczał.']);
});
test('audyt końcowy r2: adres kończy się na kropce za numerem domu, liczba z następnego zdania go nie odsłania', () => {
  masked([
    ['Pani Kos mieszka przy ul. Polnej 3. Od 2 lat choruje.', `Pani ${N} mieszka przy ${A}. Od 2 lat choruje.`],
    ['Mieszka przy ul. Polnej 13. Ma 47 lat.', `Mieszka przy ${A}. Ma 47 lat.`],
    ['Zgłaszająca mieszka przy ul. Grochowskiej 17. Od 3 lat skarży się na hałas.', `Zgłaszająca mieszka przy ${A}. Od 3 lat skarży się na hałas.`],
    ['Zebranie odbyło się w świetlicy przy ul. Witosa 3. Obecnych 47 mieszkańców.', `Zebranie odbyło się w świetlicy przy ${A}. Obecnych 47 mieszkańców.`],
    ['Spotkanie odbyło się przy ul. Polnej 3. Trwało 2 godziny.', `Spotkanie odbyło się przy ${A}. Trwało 2 godziny.`],
    ['Adres: ul. Polna 3a. Ma 47 lat.', `Adres: ${A}. Ma 47 lat.`],
  ]);
  masked([['Mieszka przy ul. Polnej 3. Od 2 tygodni choruje.', 'Mieszka przy [ADRES]. Od 2 tygodni choruje.']], { pseudonyms: true });
  // liczebnik w tym samym zdaniu dalej nie jest numerem domu
  keep(['Wypadek przy ul. Długiej 5 osób rannych.']);
});
test('audyt końcowy r2: patron instytucji w wierszu nagłówka to nie adresat „Nazwisko Imię"', () => {
  keep([
    'Odbiorca: Szkoła Podstawowa nr 12 im. Jana Pawła II',
    'Do: Szkoła Podstawowa im. Jana Pawła II w Ostrołęce',
    'Odbiorca: Szkoła im. Jana Pawła Drugiego',
    'Nadawca: Szkoła im. Anny Marii II',
  ]);
  keep(['Odbiorca: Szkoła Podstawowa nr 12 im. Jana Pawła II'], { pseudonyms: true });
  masked([
    ['Do: Kowalski Jan', `Do: ${N}`],
    ['Do: Nowak Anna; Lis Jakub', `Do: ${N}; ${N}`],
    ['To: Szkoła im. Adama Mickiewicza; Kowalski Jan', `To: Szkoła im. Adama Mickiewicza; ${N}`],
  ]);
});
test('audyt końcowy r2: drugie imię rodzica w tej samej masce', () => {
  masked([
    ['Anna Lis, córka Piotra Pawła i Anny Marii, PESEL 78031412349', `${N}, córka ${N} i ${N}, PESEL [PESEL]`],
    ['Jan Nowak, syn Jana Pawła i Marii.', `${N}, syn ${N} i ${N}.`],
    ['Anna Lis, córka Piotra Pawła i Anny', `${N}, córka ${N} i ${N}`],
  ]);
  masked(
    [
      ['Anna Lis, córka Piotra Pawła i Anny Marii, PESEL 78031412349', '[OSOBA-A], córka [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO], PESEL [PESEL]'],
      ['Jan Nowak, syn Jana Pawła i Marii.', '[OSOBA-A], syn [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO].'],
    ],
    { pseudonyms: true },
  );
  // małżonkowie ze wspólnym nazwiskiem i para imion bez osoby przed nimi bez zmian
  masked([
    ['Anna i Jan Kowalscy', `${N} i ${N}`],
    ['Jan i Anna Maria', `${N} i ${N}`],
  ]);
});

// ── Regresje przed wydaniem (runda 1): wynik nie gorszy niż v0.46.22 ──
const P = { pseudonyms: true } as const;
const KW = '[NR-KW]';
test('fix1: para WERSALIKAMI po przyimku albo roli w dopełniaczu to osoba, nazwa z patronem zostaje', () => {
  const cases: [string, string, string][] = [
    ['01.10.2026 | PRZELEW WYCHODZĄCY TYTUŁ: ALIMENTY DLA ZUZANNY WOLSKIEJ | -800,00', `01.10.2026 | PRZELEW WYCHODZĄCY TYTUŁ: ALIMENTY DLA ${N} | -800,00`, '01.10.2026 | PRZELEW WYCHODZĄCY TYTUŁ: ALIMENTY DLA [OSOBA-A] | -800,00'],
    ['PRZELEW TYTUŁ: CZYNSZ ZA LOKAL OD ANNY KOWALSKIEJ', `PRZELEW TYTUŁ: CZYNSZ ZA LOKAL OD ${N}`, 'PRZELEW TYTUŁ: CZYNSZ ZA LOKAL OD [OSOBA-A]'],
    ['WYCIĄG DLA KRZYSZTOFA WOLSKIEGO', `WYCIĄG DLA ${N}`, 'WYCIĄG DLA [OSOBA-A]'],
    ['Tytuł: WYPŁATA DLA ANNY KOWALSKIEJ', `Tytuł: WYPŁATA DLA ${N}`, 'Tytuł: WYPŁATA DLA [OSOBA-A]'],
    ['KARTA PACJENTA ANNY KOWALSKIEJ', `KARTA PACJENTA ${N}`, 'KARTA PACJENTA [OSOBA-A]'],
    ['ŚWIADECTWO PRACY ADAMA NOWAKA', `ŚWIADECTWO PRACY ${N}`, 'ŚWIADECTWO PRACY [OSOBA-A]'],
    ['HISTORIA CHOROBY ANNY KOWALSKIEJ', `HISTORIA CHOROBY ${N}`, 'HISTORIA CHOROBY [OSOBA-A]'],
    ['PROTOKÓŁ PRZESŁUCHANIA JANA KOWALSKIEGO', `PROTOKÓŁ PRZESŁUCHANIA ${N}`, 'PROTOKÓŁ PRZESŁUCHANIA [OSOBA-A]'],
  ];
  masked(cases.map(([t, w]) => [t, w]));
  masked(cases.map(([t, , w]) => [t, w]), P);
  // pułapki: nazwa obiektu z patronem
  keep(['UNIWERSYTET ADAMA MICKIEWICZA', 'STADION KAZIMIERZA GÓRSKIEGO', 'KOPIEC JÓZEFA PIŁSUDSKIEGO', 'FUNDACJA JOLANTY KWAŚNIEWSKIEJ', 'ZESPÓŁ SZKÓŁ JANA KOWALSKIEGO']);
});
test('fix1: kilka pól „Etykieta: wartość" w wierszu rozdzielonym TAB-em — każde osobno', () => {
  masked([
    ['Imię: Jan\tNazwisko: Kowalski', `Imię: ${N}\tNazwisko: ${N}`],
    ['Imię ojca: Józef\tImię matki: Maria', `Imię ojca: ${N}\tImię matki: ${N}`],
    ['Imię: Jan\tUwagi: brak', `Imię: ${N}\tUwagi: brak`],
    [
      'Imię: Wiesław\tNazwisko: Grzelak\tPESEL: 71010198768\nImię ojca: Kazimierz\tImię matki: Danuta\tNazwisko rodowe matki: Lipa',
      `Imię: ${N}\tNazwisko: ${N}\tPESEL: [PESEL]\nImię ojca: ${N}\tImię matki: ${N}\tNazwisko rodowe matki: ${N}`,
    ],
  ]);
  masked([['Imię: Jan\tUwagi: brak', `Imię: ${N}\tUwagi: brak`]], P);
  // pole z nazwiskiem w trybie pseudonimów zostaje spójne z prozą
  masked([['Imię i nazwisko: Jan Kowalski\tLokal: 12\nPan Jan Kowalski wnosi.', 'Imię i nazwisko: [OSOBA-A]\tLokal: 12\nPan [OSOBA-A] wnosi.']], P);
  // pułapka: wiersz TSV z jedną etykietą to dane tabeli
  masked([['Nazwisko:\tGzowski\tKadry', `Nazwisko:\t${N}\tKadry`]]);
});
test('fix1: klucz pseudonimu z pola „Nazwisko i imię" to nazwisko, nie imię', () => {
  masked(
    [
      ['Nazwisko i imię;Uwagi\nDomański Witold;-\nLipińska Aleksandra;zastępuje ją Witold Domański', 'Nazwisko i imię;Uwagi\n[OSOBA-A];-\n[OSOBA-B];zastępuje ją [OSOBA-A]'],
      ['"Nazwisko i imię","Przełożony"\n"Domański Witold","-"\n"Lipińska Aleksandra","Domański Witold"', '"Nazwisko i imię","Przełożony"\n"[OSOBA-A]","-"\n"[OSOBA-B]","[OSOBA-A]"'],
      ['Nazwisko i imię;Okręg\nKowalski Jan;1\nNowak Jan;2', 'Nazwisko i imię;Okręg\n[OSOBA-A];1\n[OSOBA-B];2'],
      ['Nazwisko i imię;Okręg\nKowalski Jan;1\nradny Jan Kowalski', 'Nazwisko i imię;Okręg\n[OSOBA-A];1\nradny [OSOBA-A]'],
      ['Imię i nazwisko;Uwagi\nWitold Domański;-\nAleksandra Lipińska;zastępuje ją Witold Domański', 'Imię i nazwisko;Uwagi\n[OSOBA-A];-\n[OSOBA-B];zastępuje ją [OSOBA-A]'],
      ['Nazwisko i imię;Uwagi\nKowalska Anna Maria;-\nAnna Kowalska przyszła.', 'Nazwisko i imię;Uwagi\n[OSOBA-A];-\n[OSOBA-A] przyszła.'],
    ],
    P,
  );
});
test('fix1: tablica rejestracyjna — małe litery po „rejestracyjne", litera w numerze, kotwica pojedyncza z rokiem', () => {
  masked([
    ['tablice rejestracyjne wa 12345', 'tablice rejestracyjne [NR-REJESTRACYJNY]'],
    ['Pojazd o numerze rejestracji KR 5A123/2022', 'Pojazd o numerze rejestracji [NR-REJESTRACYJNY]/2022'],
    ['Sprawca uciekł samochodem WA 2015.', 'Sprawca uciekł samochodem [NR-REJESTRACYJNY].'],
    ['Sprawca uciekł motocyklem KR 1999.', 'Sprawca uciekł motocyklem [NR-REJESTRACYJNY].'],
  ]);
  keep([
    'tablice rejestracyjne to 12345 sztuk',
    'tablice rejestracyjne do 2025',
    'zarejestrowano pod numerem rejestracji RPW 12345/2026',
    'dla pojazdów PN 2020',
    'dyrektywa dotycząca pojazdu WE 2007 ustanawia ramy.',
  ]);
});
test('fix1: data urodzenia w życiorysie z „i później" zostaje maską, próg w przepisie jawny', () => {
  const D = '[DATA-URODZENIA]';
  masked([
    ['Jan Kowalski urodzony 14.03.1958 r. i później podlegał ubezpieczeniu.', `${N} urodzony ${D} r. i później podlegał ubezpieczeniu.`],
    ['Anna Nowak, urodzona 12.03.1960 r. i wcześniej ma ustalone prawo do renty', `${N}, urodzona ${D} r. i wcześniej ma ustalone prawo do renty`],
    ['Kowalski Jan, ur. 01.02.1950 i później należał do OFE', `${N}, ur. ${D} i później należał do OFE`],
    ['Anna Nowak, urodzona 12.03.1960 r. i później otrzymuje zasiłek', `${N}, urodzona ${D} r. i później otrzymuje zasiłek`],
  ]);
  keep([
    'Kobiecie urodzonej 1 stycznia 1953 r. lub później przysługuje',
    'Matce urodzonej 1 stycznia 1953 r. i później przysługuje dodatek',
    'Osoba urodzona 1.01.1960 r. lub później',
  ]);
});
test('fix1: kolejne pola spłaszczonego adresu — lokal i miasto, piętro jawne', () => {
  masked([
    ['Ulica: Długa 5 M.: 3', 'Ulica: [ADRES] M.: [ADRES]'],
    ['Ulica: Długa 5 Lokal: 5', 'Ulica: [ADRES] Lokal: [ADRES]'],
    ['Ulica: Długa 5 Mieszkanie: 4', 'Ulica: [ADRES] Mieszkanie: [ADRES]'],
    ['Ulica: Krótka 7. Piętro: 2', 'Ulica: [ADRES] Piętro: 2'],
    ['Ulica: Długa 5 Miasto: Warszawa', 'Ulica: [ADRES] Miasto: [MIEJSCOWOŚĆ]'],
    ['Ulica: Długa 5 Poczta: Opole', 'Ulica: [ADRES] Poczta: [MIEJSCOWOŚĆ]'],
  ]);
  masked([['Ulica: Kwiatowa 5 Imię i nazwisko: Jan Kowalski\nPan Jan Kowalski wnosi o zasiłek.', 'Ulica: [ADRES] Imię i nazwisko: [OSOBA-A]\nPan [OSOBA-A] wnosi o zasiłek.']], P);
  // pułapka: samodzielne etykiety to nie kotwica
  keep(['Miasto: Warszawa', 'Lokal: 5']);
});
test('fix1: obce imię za nazwiskiem po tytule należy do maski, marka zostaje', () => {
  masked([
    ['Pan Nowak Bjørn zgłosił się.', `Pan ${N} zgłosił się.`],
    ['Pani Nowak Ayşe przyjęta na oddział.', `Pani ${N} przyjęta na oddział.`],
    ['Pan Kaczmarek Thắng przyjęty.', `Pan ${N} przyjęty.`],
    ['Kierowca Pan Jan Kowalski Škoda zgłosił się', `Kierowca Pan ${N} Škoda zgłosił się`],
  ]);
  masked([['Pan Nowak Bjørn zgłosił się. Pan Nowak wrócił.', 'Pan [OSOBA-A] zgłosił się. Pan [OSOBA-A] wrócił.']], P);
});
test('fix1: drugi adres w wyliczeniu — pomieszczenie jawne, biernik ulicy po „na ul." maskowany', () => {
  masked([
    ['Najemca użytkuje lokal przy ul. Długiej 5 oraz Kościuszki 3.', 'Najemca użytkuje lokal przy [ADRES] oraz [ADRES].'],
    ['Ekipa przejdzie na ul. Słoneczną 2 i Kwiatową 14.', 'Ekipa przejdzie na [ADRES] i [ADRES].'],
    ['Ekipa przejdzie na ul. Długą 5 i Krótką 3.', 'Ekipa przejdzie na [ADRES] i [ADRES].'],
  ]);
  for (const r of ['Piwnicy 3', 'Szkoły 3', 'Przychodni 2', 'Apteki 4', 'Kamienicy 2', 'Hurtowni 1'])
    masked([[`Najemca użytkuje lokal przy ul. Długiej 5 oraz ${r}.`, `Najemca użytkuje lokal przy [ADRES] oraz ${r}.`]]);
  masked([['Spotkanie z ul. Długą 5 i Salą 3.', 'Spotkanie z [ADRES] i Salą 3.']]);
});
test('fix1: wartość pola osoby — otczestwo, samo nazwisko, szyk paszportowy, homograf za obcym imieniem', () => {
  for (const t of [
    'Imię i nazwisko pacjenta: Nodira Karimovna Yusupova',
    'Imię i nazwisko pacjentki: Gulnara Iwanowna Sadykowa',
    'Nazwisko pacjenta: Iwanowa',
    'Nazwisko ucznia: Wieczna',
    'Nazwisko i imię pracownika: WANG Xiaoming',
    'Imię i nazwisko pracownika: Thi Lan HO',
    'Nazwisko i imię pracownika: DOAN Van Hung',
    'Imię i nazwisko pracownika: Jisoo Park',
    'Imię i nazwisko pacjenta: Minho Park',
    'Imię i nazwisko pacjenta: Bożydar Rada',
  ])
    masked([[t, `${t.slice(0, t.indexOf(':') + 1)} ${N}`]]);
  keep([
    'Nazwisko i imię pracownika: PGE Dystrybucja S.A.',
    'Imię i nazwisko pacjenta: ZUS Oddział Siedlce',
    'Nazwisko i imię pracownika: BGK Nieruchomości',
    'Imię i nazwisko pacjenta: Wodny Park',
    'Imię i nazwisko pacjenta: Miejska Rada',
    'Nazwisko pacjenta: Wspólnota Mieszkaniowa',
    'Imię i nazwisko ucznia:\nGrupa Wiekowa',
  ]);
});
test('fix1: nazwisko panieńskie-homograf albo przed wyrazem pospolitym maskowane, ciąg nazwy domu jawny', () => {
  masked([
    ['Anna Nowak z domu Mazur Wdowa po Janie.', `${N} z domu ${N} Wdowa po Janie.`],
    ['Anna Kos z domu Wrona Telefon 601 234 567', `${N} z domu ${N} Telefon [TELEFON]`],
    ['Anna Nowak z domu Sowa Zamężna', `${N} z domu ${N} Zamężna`],
    ['Anna Nowak z domu Kot Nauczycielka', `${N} z domu ${N} Nauczycielka`],
    ['Pacjentka Anna Kowalska z domu Pstrąg Emerytka, lat 72.', `Pacjentka ${N} z domu ${N} Emerytka, lat 72.`],
    ['Anna Kowalska z d. Bździuch Szpital Wojewódzki w Radomiu', `${N} z d. ${N} Szpital Wojewódzki w Radomiu`],
    ['Anna Kowalska z d. Ćwiertnia Lekarz rodzinny', `${N} z d. ${N} Lekarz rodzinny`],
  ]);
  masked([
    ['Jan Nowak z domu Ronalda McDonalda', `${N} z domu Ronalda McDonalda`],
    ['Jan Nowak z domu Wczasów Dziecięcych', `${N} z domu Wczasów Dziecięcych`],
    ['Anna Kowalska z domu Sue Ryder', `${N} z domu Sue Ryder`],
    ['Anna Kowalska z domu Aniołów Stróżów', `${N} z domu Aniołów Stróżów`],
  ]);
});
test('fix1: wielowyrazowa miejscowość WERSALIKAMI po kodzie w całości', () => {
  for (const c of ['STARY TARG', 'STAROGARD GDAŃSKI', 'LIDZBARK WARMIŃSKI', 'STARA KAMIENICA', 'WÓLKA KOSOWSKA'])
    masked([[`UL. POLNA 5, 34-400 ${c}`, '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]']]);
  masked([
    ['UL. POLNA 5, 26-900 GŁOWACZÓW KOWALSKI JAN', `[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ] ${N}`],
    ['UL. POLNA 5, 26-900 OPATÓW POWIAT OPATOWSKI', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ] POWIAT OPATOWSKI'],
    ['UL. POLNA 5, 26-900 STARA WIEŚ\tOBRĘB 0007', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\tOBRĘB 0007'],
  ]);
});
test('fix1: „urodzonym" po przyimku i rzeczowniku w liczbie pojedynczej to osoba', () => {
  masked([
    ['Opinia o pracowniku zatrudnionym urodzonym 05.06.1975 r. w Radomiu.', 'Opinia o pracowniku zatrudnionym urodzonym [DATA-URODZENIA] r. w [MIEJSCOWOŚĆ].'],
    ['Informacja o pacjencie hospitalizowanym urodzonym 05.06.1948 r.', 'Informacja o pacjencie hospitalizowanym urodzonym [DATA-URODZENIA] r.'],
    ['Opieka nad synem Kubą przysposobionym urodzonym 12.02.2015 r.', 'Opieka nad synem [IMIĘ I NAZWISKO] przysposobionym urodzonym [DATA-URODZENIA] r.'],
  ]);
  keep(['Emerytura przysługuje ubezpieczonym urodzonym 1 stycznia 1949 r.']);
});
test('fix1: obiekt z przymiotnikiem i podmiotem w szyku odwróconym to nazwa, nie osoba', () => {
  keep(['Las Bielański odwiedził w sobotę wojewoda.', 'Zamek Grodziecki kupił w 2020 r. inwestor.', 'Las Kabacki odwiedził wojewoda.']);
  masked([['Pokój Lisiecki opuścił o 10:00.', `Pokój ${N} opuścił o 10:00.`]]);
});
test('fix1: osoba z pola loginu WERSALIKAMI — rozlewane samo nazwisko, nie imię ani homonim', () => {
  masked([
    ['Login: ANNA PIĄTEK\nZEBRANIE W PIĄTEK O 17:00', `Login: ${N}\nZEBRANIE W PIĄTEK O 17:00`],
    ['User name: ADAM LIPIEC\nTermin: LIPIEC 2025', `User name: ${N}\nTermin: LIPIEC 2025`],
    ['User: KAROL MAJ\nDATA: 12 MAJ 2026', `User: ${N}\nDATA: 12 MAJ 2026`],
    ['User: ROBERT KOWAL\nZawód: KOWAL', `User: ${N}\nZawód: KOWAL`],
    ['Login: MAREK ZIMA\nOKRES: ZIMA 2026', `Login: ${N}\nOKRES: ZIMA 2026`],
    ['Login: JAN KOWALSKI\nPARAFIA: ŚW. JAN\nKOWALSKI', `Login: ${N}\nPARAFIA: ŚW. JAN\n${N}`],
    ['Login: KOWALCZYK MAREK\nWNIOSKODAWCA KOWALCZYK ZGŁOSIŁ AWARIĘ', `Login: ${N}\nWNIOSKODAWCA ${N} ZGŁOSIŁ AWARIĘ`],
    ['Wydruk z systemu EWOPIS\nLogin: MAJ ANNA\nHARMONOGRAM ODBIORU ODPADÓW\nMAJ 2025\nCZERWIEC 2025', `Wydruk z systemu EWOPIS\nLogin: ${N}\nHARMONOGRAM ODBIORU ODPADÓW\nMAJ 2025\nCZERWIEC 2025`],
    ['User name: ZIELINSKA KATARZYNA\nZIELINSKA', `User name: ${N}\n${N}`],
  ]);
  masked([['Login: KOWALCZYK MAREK\nWNIOSKODAWCA KOWALCZYK ZGŁOSIŁ AWARIĘ', 'Login: [OSOBA-A]\nWNIOSKODAWCA [OSOBA-A] ZGŁOSIŁ AWARIĘ']], P);
  keep(['Login: GMINA LUBIEŃ\n§ 1. LUBIEŃ']);
});
test('fix1: konta działów i ról w ścieżce profilu zostają jawne', () => {
  keep([
    'Zapisz w C:\\Users\\geodezja\\Pulpit   |   Skany z C:\\Users\\swietlica i C:\\Users\\uczniowie   |   Folder \\\\fs01\\home$\\mops\\skany',
    'Pliki działu: C:\\Users\\geodezja\\Desktop\nPliki: C:\\Users\\nauczyciele\\Desktop i C:\\Users\\sekretarka\\Pulpit',
    'Skany zapisuj w C:\\Users\\gops\\Desktop\\wnioski oraz \\\\srv\\users$\\podatki\\2025',
  ]);
  masked([['C:\\Users\\jkowalski\\Desktop', 'C:\\Users\\[LOGIN]\\Desktop']]);
});
test('fix1: imię z końca wiersza nie skleja się z prefiksem mówcy w następnym', () => {
  masked([
    ['Malgorzata Wozniak: czesc, tu Gosia\nPawel Krol: siema', `${N}: czesc, tu Gosia\n${N}: siema`],
    ['Ewa Nowak: hej, tu Gosia\nAnna Lis: siema', `${N}: hej, tu Gosia\n${N}: siema`],
    // podpis „Anna” pod „Pozdrawiam” to osoba (zwrot i podpis), ale osobna od mówcy w następnym wierszu
    ['Pozdrawiam\nAnna\nJan Kowalski: ok', `Pozdrawiam\n${N}\n${N}: ok`],
    ['Jan\nWiśniewski', N],
  ]);
});
test('fix1: tabela z nagłówkiem — proza pod tabelą, wiersz biura, podmiot państwowy i papież jawne', () => {
  masked([
    ['Imię;Nazwisko\nAnna;Kowal\nWyjazd w maju; szczegóły wkrótce', `Imię;Nazwisko\n${N};${N}\nWyjazd w maju; szczegóły wkrótce`],
    ['Imię;Nazwisko\nAnna;Kowal\nSilny mróz; zajęcia odwołane', `Imię;Nazwisko\n${N};${N}\nSilny mróz; zajęcia odwołane`],
    ['Imię\tNazwisko\nAnna\tKowal\nSpotkanie w maju\tobecność obowiązkowa', `Imię\tNazwisko\n${N}\t${N}\nSpotkanie w maju\tobecność obowiązkowa`],
    ['imie;nazwisko\nanna;kowalska', `imie;nazwisko\n${N};${N}`],
    ['Imię i nazwisko;Stanowisko;Telefon\nJan Kowalski;-;601 234 567', `Imię i nazwisko;Stanowisko;Telefon\n${N};-;[TELEFON]`],
    ['Nazwisko i imię;Uwagi\nNowak z d. Kowalska Anna;-', `Nazwisko i imię;Uwagi\n${N} z d. ${N};-`],
  ]);
  keep([
    'Imię i nazwisko;Stanowisko;Telefon\nSekretariat Wójta;-;41 378 00 10\nCentrala;-;41 378 00 00',
    'Imię i nazwisko;Miejscowość;Telefon\nDyżur radnych w Urzędzie;Zalesie;41 378 00 10',
    'Imię i nazwisko,Funkcja\nJan Paweł II,Patron',
    '<strona nazwisko="Skarb Państwa"/>',
    '<strona fullName="Lasy Państwowe" typ="X"/>',
  ]);
});
test('fix1: atrybuty XML tagu instytucji jawne, adres pod osobą maskowany', () => {
  keep([
    '<Urzad nazwa="Urząd Skarbowy" ulica="Postępu 16" miasto="Warszawa" telefon="22 278 90 00"/>',
    '<szkola patron="Jan Paweł II" miasto="Kraków"/>',
    '<Sad nazwa="Sąd Rejonowy w Kaliszu" miasto="Kalisz"/>',
  ]);
  masked([['<Osoba imie="Jan" nazwisko="Kowalski"><Adres ulica="Długa 5" miasto="Kraków"/></Osoba>', `<Osoba imie="${N}" nazwisko="${N}"><Adres ulica="[ADRES]" miasto="[MIEJSCOWOŚĆ]"/></Osoba>`]]);
});
test('fix1: ulica z patronem — tytuł, trzy człony, łącznik, „przy" po etykiecie zamieszkania', () => {
  masked([
    ['Adres: Marii Skłodowskiej-Curie 5', 'Adres: [ADRES]'],
    ['Jan Kowalski zamieszkały przy Kardynała Stefana Wyszyńskiego 12', `${N} zamieszkały przy [ADRES]`],
    ['Jan Kowalski – Stanisława Ignacego Witkiewicza 5', `${N} – [ADRES]`],
    ['Jan Kowalski, Stanisława Ignacego Witkiewicza 5, Busko-Zdrój', `${N}, [ADRES], [MIEJSCOWOŚĆ]`],
    ['Adres: Marszałka Józefa Piłsudskiego 5', 'Adres: [ADRES]'],
    ['Lokal położony przy Kazimierza Wielkiego 12 w Krakowie.', 'Lokal położony przy [ADRES] w [MIEJSCOWOŚĆ].'],
    ['Panią Stefanią Nowak, zamieszkałą przy Jana Pawła II 12 w Krakowie.', `Panią ${N}, zamieszkałą przy [ADRES] w [MIEJSCOWOŚĆ].`],
    ['Pozwana zamieszkuje przy Tadeusza Kościuszki 5 w Kielcach.', 'Pozwana zamieszkuje przy [ADRES] w [MIEJSCOWOŚĆ].'],
    ['Anna Kowalska Jana Pawła II 5', `${N} [ADRES]`],
  ]);
  keep(['Urząd Gminy przy Jana Pawła II 5 w Kielcach']);
});
test('fix1: urodzenie w regule, pouczeniu i biogramie patrona jawne, strona decyzji nie', () => {
  keep([
    'Uczeń, który urodził się 1 września 2019 r., zostaje przyjęty.',
    'Senior, który urodził się 1 stycznia 1946 r., otrzyma Złotą Kartę.',
    'Pouczenie: kto urodził się w Opolu, składa wniosek do USC w Opolu.',
  ]);
  masked([
    ['Patronka szkoły. Irena Sendlerowa urodziła się 15 lutego 1910 r. w Warszawie.', `Patronka szkoły. ${N} urodziła się 15 lutego 1910 r. w Warszawie.`],
    ['Maria Skłodowska-Curie urodziła się w Warszawie w 1867 r.', `${N} urodziła się w Warszawie w 1867 r.`],
    ['Wnioskodawca, który urodził się 1 stycznia 1946 r. w Kielcach, wnosi o', 'Wnioskodawca, który urodził się [DATA-URODZENIA] r. w [MIEJSCOWOŚĆ], wnosi o'],
    ['Patron: Jan Kowalski\nJan Kowalski urodził się 3 maja 1971 r. w Kielcach.', `Patron: ${N}\n${N} urodził się [DATA-URODZENIA] r. w [MIEJSCOWOŚĆ].`],
  ]);
});
test('fix1: para z liczbą i rzeczownikiem albo udziałem to osoba, nie ulica', () => {
  masked([
    ['Głosowało na Tomasza Mazura 12 radnych.', `Głosowało na ${N} 12 radnych.`],
    ['Głosowało na Adama Barana 12 radnych.', `Głosowało na ${N} 12 radnych.`],
    ['Udział Marii Lis 1/4 w nieruchomości.', `Udział ${N} 1/4 w nieruchomości.`],
    ['Udział Ewy Sowy 2/3.', `Udział ${N} 2/3.`],
    ['Przyznano Piotrowi Kosowi 18 punktów.', `Przyznano ${N} 18 punktów.`],
    ['Przyznano Marii Lis 2 tygodnie urlopu.', `Przyznano ${N} 2 tygodnie urlopu.`],
    ['Ignacego Łukasiewicza 5, Kraków', '[ADRES], [MIEJSCOWOŚĆ]'],
  ]);
});
test('fix1: homograf-nazwisko z formą prawną albo „z siedzibą" to firma; święty bez ogonków; odsyłacz po etykiecie adresu', () => {
  keep([
    'Powód Kruk SA z siedzibą we Wrocławiu wniósł pozew o zapłatę.',
    'Pozwany Wilk Trans wniósł sprzeciw.',
    'Powód Kruk z siedzibą we Wrocławiu',
    'Kosciol Swietego Michala Archaniola w Krakowie.',
    'Sw. Lukasz Ewangelista.',
    'Swiety Michal Archaniol.',
    'Adres zamieszkania: Paragraf 2.',
    'Adres zamieszkania: Karta 15.',
    'Adres zamieszkania: Tom 2.',
  ]);
  masked([
    ['Powód Kowalski z siedzibą we Wrocławiu', `Powód ${N} z siedzibą we Wrocławiu`],
    ['Adres zamieszkania: Kartuska 5.', 'Adres zamieszkania: [ADRES].'],
  ]);
});
test('fix1: numer KW — kotwica przez łamanie wiersza tylko jako etykieta, wyliczenie tylko z kotwicy i na znany sąd', () => {
  keep([
    'Załączniki do KW\nZP1A/12345678/0 – kod produktu',
    'agregat;20;KW\nZZ9Z/20261024/1;sprawny',
    'Pismo przekazano do KW.\nZZ9Z/20261024/1 - nr przesyłki.',
    '| Rejestr | KW |\n| Id | ZZ9Z/20261024/1 |',
    'Pompa ciepła, nr seryjny PO1A/20261015/0.',
    'Faktura nr PL1A/12345678/0 z 12.10.2026.',
    'FV PO1A/20261015/0',
    'Nr umowy: KA1F/00001234/3',
  ]);
  masked([
    ['KW nr KR1P/00234567/6, FV1A/12345678/9', `KW nr ${KW}, FV1A/12345678/9`],
    ['KR1P/00234567/6;ZZ9Z/20261024/1;OK', `${KW};ZZ9Z/20261024/1;OK`],
    ['Nr KW: KR1P/00234567/6\nZZ9Z/20261024/1 – nr zlecenia', `Nr KW: ${KW}\nZZ9Z/20261024/1 – nr zlecenia`],
    ['WA1M/00512345/6 i AB1C/12345678/5 szt.', `${KW} i AB1C/12345678/5 szt.`],
    ['Nr KW\nKR1P/00234567/6', `Nr KW\n${KW}`],
    ['umowa sprzedaży nieruchomości KR1P/00234567/6', `umowa sprzedaży nieruchomości ${KW}`],
    ['Przedmiot umowy: KR1P/00234567/6', `Przedmiot umowy: ${KW}`],
  ]);
});
test('fix2: udział i głos na końcu wiersza, celownik, ulica z patronem — tytuł, lokal, dalszy ciąg zdania', () => {
  masked([
    ['Udział Marii Lis 1/4', `Udział ${N} 1/4`],
    ['Spadek przypada Marii Lis 1/2', `Spadek przypada ${N} 1/2`],
    ['Udział Marii Lis 1/4\nUdział Jana Lisa 3/4', `Udział ${N} 1/4\nUdział ${N} 3/4`],
    ['Udział Marii Lis 1/4; Jana Lisa 3/4', `Udział ${N} 1/4; ${N} 3/4`],
    ['Udział Tomasza Mazura 1/3', `Udział ${N} 1/3`],
    ['Piotrowi Kosowi 18', `${N} 18`],
    ['Głosowało na Tomasza Mazura 12', `Głosowało na ${N} 12`],
    ['Na Tomasza Mazura 12\nNa Annę Nowak 3', `Na ${N} 12\nNa ${N} 3`],
    // fix3: sam ukośnik bez miejscowości wygląda jak udział czy ocena — osoba, nie adres
    ['Tomasza Mazura 12/3', `${N} 12/3`],
    ['Tomasza Mazura 12 m. 3', '[ADRES]'],
    ['Jerzego Waszyngtona 12/4', `${N} 12/4`],
    ['Wnioskodawca zamieszkały przy Jana Pawła II 14 zwrócił się o zezwolenie.', 'Wnioskodawca zamieszkały przy [ADRES] zwrócił się o zezwolenie.'],
    ['Wnioskodawczyni mieszka przy Jana Pawła II 14 od 2010 roku.', 'Wnioskodawczyni mieszka przy [ADRES] od 2010 roku.'],
    ['Mieszkańcy Jana Pawła II 5 zgłosili awarię.', 'Mieszkańcy [ADRES] zgłosili awarię.'],
    ['Do Pani Anny Lis, Marszałka Józefa Piłsudskiego 5 m. 3 w Kielcach.', `Do Pani ${N}, [ADRES] w [MIEJSCOWOŚĆ].`],
    ['Do Pana Jana Lisa, Generała Władysława Andersa 3 w Kielcach.', `Do Pana ${N}, [ADRES] w [MIEJSCOWOŚĆ].`],
    ['Pod adresem Marszałka Józefa Piłsudskiego 5 w Kielcach mieszka Jan Lis.', `Pod adresem [ADRES] w [MIEJSCOWOŚĆ] mieszka ${N}.`],
    // tytuł bez numeru domu to dalej osoba, nie adres
    ['Odznaczenie Generała Władysława Andersa.', `Odznaczenie Generała ${N}.`],
  ]);
  keep(['Urząd Gminy przy Jana Pawła II 5 informuje.', 'Szkoła Podstawowa przy Jana Pawła II 12 ogłasza nabór.']);
});
test('fix2: formularz z TAB-em — etykieta i wartość w osobnych komórkach, pseudonim samego nazwiska, wiersz danych pod nagłówkiem', () => {
  masked([
    ['Imię:\tAdam\tNazwisko:\tNowak', `Imię:\t${N}\tNazwisko:\t${N}`],
    ['Imię ucznia:\tAdam\tNazwisko ucznia:\tNowak', `Imię ucznia:\t${N}\tNazwisko ucznia:\t${N}`],
    ['Imię ojca:\tPiotr\tImię matki:\tEwa', `Imię ojca:\t${N}\tImię matki:\t${N}`],
    ['Imię:\tAnna\tNazwisko:\tNowak\tPESEL:\t71010198768', `Imię:\t${N}\tNazwisko:\t${N}\tPESEL:\t[PESEL]`],
    ['Nazwisko:\tMiejscowość:\nKowalski\tRadom', `Nazwisko:\tMiejscowość:\n${N}\tRadom`],
    // wiersz TSV z danymi i jedną etykietą zostaje bez podziału
    ['Nazwisko:\tGzowski\tKadry', `Nazwisko:\t${N}\tKadry`],
  ]);
  masked(
    [
      // imię z tego samego wiersza formularza dostaje pseudonim tej samej osoby (dom4)
      ['Imię: Jan\tNazwisko: Kowalski\nPan Jan Kowalski wnosi.', 'Imię: [OSOBA-A]\tNazwisko: [OSOBA-A]\nPan [OSOBA-A] wnosi.'],
      ['Nazwisko: Kowalski\tUwagi: brak\nPan Kowalski przyszedł.', 'Nazwisko: [OSOBA-A]\tUwagi: brak\nPan [OSOBA-A] przyszedł.'],
      ['Imię: Jan;\tNazwisko: Kowalski', 'Imię: Jan;\tNazwisko: [OSOBA-A]'],
      ['Imię:\tAdam\tNazwisko:\tNowak', 'Imię:\t[OSOBA-A]\tNazwisko:\t[OSOBA-A]'],
    ],
    { pseudonyms: true },
  );
});
test('fix2: tabela z nagłówkiem — proza małymi literami i WERSALIKAMI, kalendarz, urząd w kolumnie osoby, klucz pseudonimu', () => {
  for (const p of [
    'wyjazd w maju; szczegóły wkrótce',
    'zebranie w piątek; obecność obowiązkowa',
    'silny mróz; zajęcia odwołane',
    'WYJAZD W MAJU; SZCZEGÓŁY WKRÓTCE',
    'Uwaga; wyjazd w maju',
    'Dzień Matki; maj',
  ])
    expect(redactPII(`Imię;Nazwisko\nAnna;Kowal\n${p}`).redacted, p).toBe(`Imię;Nazwisko\n${N};${N}\n${p}`);
  expect(redactPII('Imię\tNazwisko\nAnna\tKowal\nspotkanie w maju\tobecność obowiązkowa').redacted).toBe(
    `Imię\tNazwisko\n${N}\t${N}\nspotkanie w maju\tobecność obowiązkowa`,
  );
  keep(['Lp.;Imię i nazwisko;Adres;Podpis\n3;Sołtys;Lubień 1;', 'Lp.;Imię i nazwisko;Adres;Podpis\n8;Ławnik;Lubień 2;']);
  masked([
    ['Imię i nazwisko;Telefon\nSołtys;600100200', 'Imię i nazwisko;Telefon\nSołtys;[TELEFON]'],
    ['Imię i nazwisko;Telefon\nJan Sołtys;600100200', `Imię i nazwisko;Telefon\n${N};[TELEFON]`],
    ['Imię;Nazwisko\nanna;kowal', `Imię;Nazwisko\n${N};${N}`],
  ]);
  // klucz pseudonimu przy kolumnie „imię naprzód": nazwisko-homograf imienia, nie obce imię
  masked(
    [
      ['{"imieNazwisko": "Iryna Roman"}\n{"imieNazwisko": "Iryna Marek"}', '{"imieNazwisko": "[OSOBA-A]"}\n{"imieNazwisko": "[OSOBA-B]"}'],
      ['{"imieNazwisko": "Iryna Roman"}\nPani Roman podpisała.', '{"imieNazwisko": "[OSOBA-A]"}\nPani [OSOBA-A] podpisała.'],
      ['Imię i nazwisko;PESEL\nNodira Adam;71010198768\nNodira Marek;71010198768', 'Imię i nazwisko;PESEL\n[OSOBA-A];[PESEL]\n[OSOBA-B];[PESEL]'],
      ['{"imieNazwisko": "Kowalski Jan"}\nPan Kowalski', '{"imieNazwisko": "[OSOBA-A]"}\nPan [OSOBA-A]'],
    ],
    { pseudonyms: true },
  );
  // Każdy wariant klucza „nazwisko…" (rodowe, panieńskie, numerowany, JSON i XML) czyta szyk tak samo:
  // nazwisko naprzód, więc kluczem jest pierwszy wyraz także przy nazwisku-homografie imienia.
  masked(
    [
      ['{"nazwiskoRodowe": "Iryna Roman"}\nPani Iryna podpisała.', '{"nazwiskoRodowe": "[OSOBA-A]"}\nPani [OSOBA-A] podpisała.'],
      ['{"nazwisko_panienskie": "Iryna Roman"}\nPani Iryna podpisała.', '{"nazwisko_panienskie": "[OSOBA-A]"}\nPani [OSOBA-A] podpisała.'],
      ['{"NAZWISKO-I-IMIE": "Iryna Roman"}\nPani Iryna podpisała.', '{"NAZWISKO-I-IMIE": "[OSOBA-A]"}\nPani [OSOBA-A] podpisała.'],
      ['{"nazwisko1": "Lipińska Aleksandra"}\nPani Lipińska przyszła.', '{"nazwisko1": "[OSOBA-A]"}\nPani [OSOBA-A] przyszła.'],
      ['<nazwisko_panienskie>Domańska Witolda</nazwisko_panienskie>\nPani Domańska przyszła.', '<nazwisko_panienskie>[OSOBA-A]</nazwisko_panienskie>\nPani [OSOBA-A] przyszła.'],
      ['<NazwiskoRodowe>Witolda Domańska</NazwiskoRodowe>\nPani Domańska przyszła.', '<NazwiskoRodowe>[OSOBA-A]</NazwiskoRodowe>\nPani [OSOBA-A] przyszła.'],
    ],
    { pseudonyms: true },
  );
});
test('fix2: login WERSALIKAMI nie rozlewa się na ulicę ani nazwę klubu; konto-homograf nazwiska w ścieżce profilu', () => {
  masked([
    ['Login: ANNA ZIELIŃSKA\nUL. ZIELIŃSKA 5', `Login: ${N}\n[ADRES]`],
    ['Login: ANNA GÓRSKA\nUL. GÓRSKA 5', `Login: ${N}\n[ADRES]`],
    ['User: JAN GÓRSKI\nKLUB GÓRSKI', `User: ${N}\nKLUB GÓRSKI`],
    ['User: JAN KOWALCZYK\nWNIOSKODAWCA KOWALCZYK', `User: ${N}\nWNIOSKODAWCA ${N}`],
    ['Login: soltys\nC:\\Users\\soltys\\Desktop', 'Login: [LOGIN]\nC:\\Users\\[LOGIN]\\Desktop'],
    ['Login: wozny\nPliki w C:\\Users\\wozny\\Dokumenty', 'Login: [LOGIN]\nPliki w C:\\Users\\[LOGIN]\\Dokumenty'],
    ['Login: kasjer\nC:\\Users\\kasjer\\Desktop', 'Login: [LOGIN]\nC:\\Users\\[LOGIN]\\Desktop'],
    ['Login: opiekun\nC:\\Users\\opiekun\\Desktop', 'Login: [LOGIN]\nC:\\Users\\[LOGIN]\\Desktop'],
  ]);
});
test('fix2: imię i samo nazwisko złamane przez wiersz przed dwukropkiem to jedna osoba; mówca z pełną parą — nie', () => {
  masked([
    ['Świadek: Jan\nKowalski: nie stawił się', `Świadek: ${N}: nie stawił się`],
    ['Sporządziła: Anna\nNowak: główna księgowa', `Sporządziła: ${N}: główna księgowa`],
    ['Z poważaniem Marek\nZieliński: kierownik referatu', `Z poważaniem ${N}: kierownik referatu`],
    ['Barbara\nKowalska: hej', `${N}: hej`],
    // pełna para mówcy w następnym wierszu: imię z końca poprzedniego to inna osoba
    // podpis „Anna” pod „Pozdrawiam” to osoba (zwrot i podpis), ale osobna od mówcy w następnym wierszu
    ['Pozdrawiam\nAnna\nJan Kowalski: ok', `Pozdrawiam\n${N}\n${N}: ok`],
    ['tu Gosia\nJan Kowalski: ok', `tu Gosia\n${N}: ok`],
  ]);
});
test('fix2: pole osoby — firma, bank i obiekt jawne; imię koreańskie, słowiańskie i szyk paszportowy maskowane', () => {
  keep([
    'Imię i nazwisko pracownika: Aqua Park',
    'Imię i nazwisko pracownika: Energy Park',
    'Imię i nazwisko pracownika: Business Park',
    'Imię i nazwisko pracownika: Millennium Bank',
    'Imię i nazwisko pracownika: Gospodyń Koło',
    'Imię i nazwisko pełnomocnika: Alior Bank',
    'Imię i nazwisko pełnomocnika: Santander Bank',
    'Imię i nazwisko wnioskodawcy: Hotel ABC',
    'Imię i nazwisko wnioskodawcy: BNP Paribas',
    'Imię i nazwisko wnioskodawcy: ERGO Hestia',
    'Imię i nazwisko wnioskodawcy: DHL Parcel',
    'Imię i nazwisko wnioskodawcy: AXA Ubezpieczenia',
    'Nazwisko dziecka: Wspólne',
    'Nazwisko małżonka: Dotychczasowe',
    'Nazwisko pacjenta: Utajnione',
    'Nazwisko dziecka: Ojcowskie',
    'Nazwisko dziecka: Matczyne',
  ]);
  masked([
    ['Imię i nazwisko pracownika: Jisoo Park', `Imię i nazwisko pracownika: ${N}`],
    ['Imię i nazwisko pacjenta: Seo-yeon Park', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: Bożydar Rada', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: WANG Xiaoming', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: Thi Lan HO', `Imię i nazwisko pacjenta: ${N}`],
    ['Imię i nazwisko pacjenta: DOAN Van Hung', `Imię i nazwisko pacjenta: ${N}`],
    ['Nazwisko pacjenta: Iwanowa', `Nazwisko pacjenta: ${N}`],
    ['Nazwisko ucznia: Wieczna', `Nazwisko ucznia: ${N}`],
  ]);
});
test('fix2: tablica przy pojeździe, wyróżnik od wielkiej litery i PT, przymiotnik typu pojazdu', () => {
  const R = '[NR-REJESTRACYJNY]';
  masked([
    ['Pojazd o numerze rejestracji KR 12345/2022', `Pojazd o numerze rejestracji ${R}/2022`],
    ['tablice rejestracyjne Wa 12345', `tablice rejestracyjne ${R}`],
    ['tablice rejestracyjne pt 12345', `tablice rejestracyjne ${R}`],
    ['Skradziono samochód osobowy WPI 2019 z parkingu.', `Skradziono samochód osobowy ${R} z parkingu.`],
    ['Sprawca odjechał samochodem ciężarowym KRA 2015.', `Sprawca odjechał samochodem ciężarowym ${R}.`],
    ['Pojazd dostawczy SBE 2020 zatrzymano.', `Pojazd dostawczy ${R} zatrzymano.`],
    ['Samochód osobowy SK 2018 skradziony.', `Samochód osobowy ${R} skradziony.`],
  ]);
  keep([
    'zarejestrowano pod numerem rejestracji RPW 12345/2026',
    'tablice rejestracyjne Do 2025',
    'tablice rejestracyjne to 12345 sztuk',
    'Samochody osobowe KIA 2019 zakupiono.',
    'dla pojazdów PN 2020',
  ]);
});
test('fix2: data urodzenia w życiorysie z „lub później", wersaliki przy przyimku i w aktach osoby, świadek „Sw."', () => {
  masked([
    ['Jan Kowalski urodzony 14.03.1958 r. lub później podlegał', `${N} urodzony [DATA-URODZENIA] r. lub później podlegał`],
    ['AKTA OSOBOWE ANNY KOWALSKIEJ', `AKTA OSOBOWE ${N}`],
    ['DOKUMENTACJA MEDYCZNA ANNY KOWALSKIEJ', `DOKUMENTACJA MEDYCZNA ${N}`],
    ['DANE OSOBOWE PIOTRA ZIELIŃSKIEGO', `DANE OSOBOWE ${N}`],
    ['TECZKA OSOBOWA EWY ZIELIŃSKIEJ', `TECZKA OSOBOWA ${N}`],
    ['WNIOSEK URLOPOWY JANA NOWAKA', `WNIOSEK URLOPOWY ${N}`],
    ['KARTA INFORMACYJNA PIOTRA NOWAKA', `KARTA INFORMACYJNA ${N}`],
    ['CZYNSZ OD ANNY KOWALSKIEJ', `CZYNSZ OD ${N}`],
    ['PRZELEW OD ANNY KOWALSKIEJ DO JANA NOWAKA', `PRZELEW OD ${N} DO ${N}`],
    ['Sw. Jan Apostol zeznal, ze widzial sprawce.', `Sw. ${N} zeznal, ze widzial sprawce.`],
    ['Sw. Adam Pustelnik zeznal.', `Sw. ${N} zeznal.`],
    ['Sw. Piotr Wyznawca zeznal.', `Sw. ${N} zeznal.`],
    ['Sw. Maria Meczennik.', `Sw. ${N}.`],
  ]);
  // ulica z patronem i numerem na kopercie to adres, nie jawny tekst (inwariant patrona z numerem)
  masked([['DO ADAMA MICKIEWICZA 5', 'DO [ADRES]']]);
  keep([
    'Kobieta urodzona 1 stycznia 1953 r. lub później nabywa prawo.',
    'PRZEBUDOWA SKRZYŻOWANIA PRZY ADAMA MICKIEWICZA',
    'REMONT DROGI OD ADAMA MICKIEWICZA DO TADEUSZA KOŚCIUSZKI',
    'TRASA ROWEROWA OD ADAMA MICKIEWICZA DO JANA PAWŁA II',
    'SZKOŁA PODSTAWOWA JANA KOCHANOWSKIEGO',
    'HISTORIA SZKOŁY JANA KOCHANOWSKIEGO',
    'Sw. Lukasz Ewangelista.',
    'Kościół Sw. Jana Apostoła',
  ]);
});
test('fix3: para z liczbą bez kontekstu adresu to osoba — dział II KW, wynik, narzędnik, ukośnik, tytuł', () => {
  masked([
    ['Dział II\nJana Lisa 3/4\nMarii Lis 1/4', `Dział II\n${N} 3/4\n${N} 1/4`],
    ['Marii Lis 1/4\nJana Lisa 3/4', `${N} 1/4\n${N} 3/4`],
    ['Współwłaściciele: Jana Lisa 3/4, Marii Lis 1/4', `Współwłaściciele: ${N} 3/4, ${N} 1/4`],
    ['Marii Lis 12', `${N} 12`],
    ['Dla Marii Lis 1/2', `Dla ${N} 1/2`],
    ['Marii Lis 1/2 w Kielcach', `${N} 1/2 w Kielcach`],
    ['Tomasza Mazura 12', `${N} 12`],
    ['Tomasza Mazura 12\nAnny Nowak 3', `${N} 12\n${N} 3`],
    ['Wynik: Tomasza Mazura 12', `Wynik: ${N} 12`],
    ['Głosowało za Tomasza Mazura 12', `Głosowało za ${N} 12`],
    ['Za Tomaszem Mazurem 12', `Za ${N} 12`],
    ['Jana Lisa 3/4', `${N} 3/4`],
    ['Właściciel: Jana Lisa 3/4', `Właściciel: ${N} 3/4`],
    ['Piotra Kosa 1/2', `${N} 1/2`],
    ['Właściciel: Tomasza Mazura 12/3', `Właściciel: ${N} 12/3`],
    ['Zeszyty Henryka Sienkiewicza 5/1', `Zeszyty ${N} 5/1`],
    ['Ocena Tomasza Mazura 3/5.', `Ocena ${N} 3/5.`],
    ['Praca Tomasza Mazura 18/20.', `Praca ${N} 18/20.`],
    ['Liczba godzin: Prof. Jana Nowaka 30, Dr. Anny Lis 15.', `Liczba godzin: Prof. ${N} 30, Dr. ${N} 15.`],
    ['Pismo Generała Władysława Andersa 1.', `Pismo Generała ${N} 1.`],
    // z miejscowością albo lokalem dalej adres
    ['Tomasza Mazura 12/3 w Kielcach', '[ADRES] w [MIEJSCOWOŚĆ]'],
    ['Tomasza Mazura 12 m. 3', '[ADRES]'],
  ]);
  masked(
    [
      ['Dział II\nJana Lisa 3/4\nMarii Lis 1/4', 'Dział II\n[OSOBA-A] 3/4\n[OSOBA-B] 1/4'],
      ['Ocena Tomasza Mazura 3/5. Tomasz Mazur odwołał się.', 'Ocena [OSOBA-A] 3/5. [OSOBA-A] odwołał się.'],
    ],
    { pseudonyms: true },
  );
});
// Zysk b7 K31 cofnięty w fix3: bez kontekstu adresu (lokal, miejscowość, kod, „przy", „ul.")
// para w dopełniaczu z samym numerem na końcu wiersza wygląda tak samo jak osoba z wynikiem czy
// udziałem („Tomasza Mazura 12", „Dział II⏎Jana Lisa 3/4"). Rozróżnienie ulicy „Jerzego
// Waszyngtona" od osoby wymagałoby słownika patronów; maska osoby na nazwie ulicy niczego nie
// ujawnia, a jawna osoba tak — wybieramy maskę (jak v0.46.23).
test.skip('fix3: ulica z patronem bez kontekstu adresu zostaje jawna (pominięte — patrz komentarz)', () => {
  keep(['Jerzego Waszyngtona 12']);
});
test('fix3: ulica z patronem po etykiecie adresu w dowolnym otoczeniu, wyliczenie, „to adres"', () => {
  masked([
    ['Adres zamieszkania: Jana Pawła II 14 Kielce', 'Adres zamieszkania: [ADRES] Kielce'],
    ['Adres: Jana Pawła II 14 Kielce', 'Adres: [ADRES] Kielce'],
    ['zam. Jana Pawła II 14 Kielce', 'zam. [ADRES] Kielce'],
    ['Adres zamieszkania: Jana Pawła II 14 25-001 Kielce', 'Adres zamieszkania: [ADRES] [KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
    ['zamieszkały przy Jana Pawła II nr 14', 'zamieszkały przy [ADRES]'],
    ['zamieszkały przy Jana Pawła II pod nr 14', 'zamieszkały przy [ADRES]'],
    ['Wnioskodawca zamieszkały przy Jana Pawła II 14 - wnosi', 'Wnioskodawca zamieszkały przy [ADRES] - wnosi'],
    ['zamieszkały przy Jana Pawła II 14 Jan Lis wnosi', `zamieszkały przy [ADRES] ${N} wnosi`],
    ['Mieszkańcy Adama Mickiewicza 5 i Jana Pawła II 7 zgłosili', 'Mieszkańcy [ADRES] i [ADRES] zgłosili'],
    ['Prezydenta Lecha Wałęsy 15/2 to adres korespondencyjny.', '[ADRES] to adres korespondencyjny.'],
    ['Udziały w lokalu przy Jana Pawła II 12/4 należą do Marii Lis.', `Udziały w lokalu przy [ADRES] należą do ${N}.`],
    // kod pocztowy w następnym wierszu bloku adresowego
    ['Anna Kowalska\nJana Pawła II 5\n25-001 Kielce', `${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
  ]);
  keep(['Urząd Gminy przy Jana Pawła II 5 informuje.', 'Kaplica św. Jana Pawła II 2', 'Jaroslaw Rynek 5 to adres urzedu']);
});
test('fix3: WERSALIKI — dokument przed dopełniaczem, przymiotnik prywatności, przelew z kwotą', () => {
  masked([
    ['AKTA SPRAWY ANNY KOWALSKIEJ', `AKTA SPRAWY ${N}`],
    ['DOKUMENTACJA PRACOWNICZA ANNY KOWALSKIEJ', `DOKUMENTACJA PRACOWNICZA ${N}`],
    ['AKTA PRACOWNICZE ANNY KOWALSKIEJ', `AKTA PRACOWNICZE ${N}`],
    ['KARTA INFORMACYJNA LECZENIA SZPITALNEGO JANA NOWAKA', `KARTA INFORMACYJNA LECZENIA SZPITALNEGO ${N}`],
    ['AKT NOTARIALNY JANA NOWAKA', `AKT NOTARIALNY ${N}`],
    ['ARCHIWUM PRYWATNE JANA NOWAKA', `ARCHIWUM PRYWATNE ${N}`],
    ['FUNDACJA RODZINNA JANA NOWAKA', `FUNDACJA RODZINNA ${N}`],
    ['STYPENDIUM NAUKOWE JANA NOWAKA', `STYPENDIUM NAUKOWE ${N}`],
    ['NAGRODA SPECJALNA JANA NOWAKA', `NAGRODA SPECJALNA ${N}`],
    ['DOKUMENTACJA SPRAWY ANNY KOWALSKIEJ', `DOKUMENTACJA SPRAWY ${N}`],
    ['TECZKA SPRAWY ANNY KOWALSKIEJ', `TECZKA SPRAWY ${N}`],
    ['UMOWA NAJMU JANA KOWALSKIEGO', `UMOWA NAJMU ${N}`],
    ['UMOWA DZIERŻAWY JANA KOWALSKIEGO', `UMOWA DZIERŻAWY ${N}`],
    ['UMOWA SPRZEDAŻY JANA KOWALSKIEGO', `UMOWA SPRZEDAŻY ${N}`],
    ['2026-03-01\tPRZELEW OD JANA NOWAKA\t150,00', `2026-03-01\tPRZELEW OD ${N}\t150,00`],
    ['PRZELEW DO JANA NOWAKA 5', `PRZELEW DO ${N} 5`],
    ['PRZELEW OD JANA NOWAKA 150,00 PLN', `PRZELEW OD ${N} 150,00 PLN`],
    ['PRZELEW OD JANA NOWAKA 2026-03-01', `PRZELEW OD ${N} 2026-03-01`],
    ['WPŁATA OD ANNY KOWALSKIEJ 12 RATA', `WPŁATA OD ${N} 12 RATA`],
    ['PISMO OD ANNY KOWALSKIEJ 12 MARCA 2026', `PISMO OD ${N} 12 MARCA 2026`],
    ['PRZELEW OD ANNY KOWALSKIEJ 500 ZŁ', `PRZELEW OD ${N} 500 ZŁ`],
    ['ZWROT DO PIOTRA ZIELIŃSKIEGO 45,50 ZŁ', `ZWROT DO ${N} 45,50 ZŁ`],
    ['WPŁATA OD MARII WIŚNIEWSKIEJ 300', `WPŁATA OD ${N} 300`],
    ['PISMO DO ANNY KOWALSKIEJ 2 EGZ.', `PISMO DO ${N} 2 EGZ.`],
    ['ZAPROSZENIE DO JANA NOWAKA 12 MARCA', `ZAPROSZENIE DO ${N} 12 MARCA`],
    ['DECYZJA DO MARII WIŚNIEWSKIEJ 3', `DECYZJA DO ${N} 3`],
    ['12.03 PRZELEW OD ANNY KOWALSKIEJ 500,00', `12.03 PRZELEW OD ${N} 500,00`],
  ]);
  masked([['PRZELEW OD ANNY KOWALSKIEJ 500 ZŁ', 'PRZELEW OD [OSOBA-A] 500 ZŁ']], { pseudonyms: true });
  // ulica z patronem na kopercie to [ADRES]; pułapki: szkoła z patronem za dokumentem, nazwy obiektów
  masked([['DO ADAMA MICKIEWICZA 5\nKRAKÓW', 'DO [ADRES]\n[MIEJSCOWOŚĆ]']]);
  keep([
    'HISTORIA SZKOŁY JANA KOCHANOWSKIEGO',
    'UNIWERSYTET ADAMA MICKIEWICZA',
    'FUNDACJA JOLANTY KWAŚNIEWSKIEJ',
    'SZKOŁA PODSTAWOWA JANA KOCHANOWSKIEGO',
  ]);
});
test('fix3: klucz pseudonimu pod „fullName"/„osoba" — obce imię nie jest kluczem', () => {
  masked(
    [
      ['{"fullName": "Iryna Roman"}\n{"fullName": "Iryna Marek"}', '{"fullName": "[OSOBA-A]"}\n{"fullName": "[OSOBA-B]"}'],
      ['{"full_name": "Iryna Roman"}\n{"full_name": "Iryna Marek"}', '{"full_name": "[OSOBA-A]"}\n{"full_name": "[OSOBA-B]"}'],
      ['{"osoba": "Iryna Roman"}\n{"osoba": "Iryna Marek"}', '{"osoba": "[OSOBA-A]"}\n{"osoba": "[OSOBA-B]"}'],
      ['<fullName>Iryna Roman</fullName>\n<fullName>Iryna Marek</fullName>', '<fullName>[OSOBA-A]</fullName>\n<fullName>[OSOBA-B]</fullName>'],
      ['{"fullName": "Halyna Szymon"}\n{"fullName": "Halyna Adam"}', '{"fullName": "[OSOBA-A]"}\n{"fullName": "[OSOBA-B]"}'],
      ['{"fullName": "Iryna Roman"}\nPani Roman podpisała.', '{"fullName": "[OSOBA-A]"}\nPani [OSOBA-A] podpisała.'],
      ['{"fullName": "Kowalski Jan"}\nPan Kowalski', '{"fullName": "[OSOBA-A]"}\nPan [OSOBA-A]'],
    ],
    { pseudonyms: true },
  );
});
test('fix3: komórki z TAB-em — etykieta z kropką, rola osoby, lista imion rodziców', () => {
  const D = '[DATA-URODZENIA]';
  masked([
    ['Nazwisko:\tWypych\tImię:\tMarek\tData ur.:\t03.04.1980', `Nazwisko:\t${N}\tImię:\t${N}\tData ur.:\t${D}`],
    ['Imię:\tJan\tData ur.:\t03.04.1980', `Imię:\t${N}\tData ur.:\t${D}`],
    ['Imię:\tJan\tMiejsce ur.:\tRadom', `Imię:\t${N}\tMiejsce ur.:\tRadom`],
    ['Imię ojca:\tJan\tNr tel.:\t600100200', `Imię ojca:\t${N}\tNr tel.:\t[TELEFON]`],
    ['Imię ojca:\tJan\tImię matki:\tAnna\tData ur.:\t03.04.1980', `Imię ojca:\t${N}\tImię matki:\t${N}\tData ur.:\t${D}`],
    ['Świadek:\tJan\tNazwisko:\tKowalski', `Świadek:\t${N}\tNazwisko:\t${N}`],
    ['Ojciec:\tJan\tMatka:\tEwa', `Ojciec:\t${N}\tMatka:\t${N}`],
    ['Kierownik:\tMarek\tDział:\tKadry', `Kierownik:\t${N}\tDział:\tKadry`],
    ['Imiona rodziców:\tJan, Anna\tData urodzenia:\t03.04.1980', `Imiona rodziców:\t${N}, ${N}\tData urodzenia:\t${D}`],
    ['Imiona rodziców:\tJan, Anna\tNazwisko:\tGzowski', `Imiona rodziców:\t${N}, ${N}\tNazwisko:\t${N}`],
    ['Imiona rodziców: Jan i Anna', `Imiona rodziców: ${N} i ${N}`],
    ['Imiona rodziców: Stanisław', `Imiona rodziców: ${N}`],
  ]);
  // pułapki: rola z nie-imieniem, wyraz-imię pospolite i dopisek pod etykietą imion zostają
  keep([
    'Kierownik:\tKadry\tDział:\tKsięgowość',
    'Świadek:\tbrak\tData:\t12.03.2026',
    'Matka:\tRóża\tOjciec:\tbrak',
    'Imiona rodziców: zgodnie z aktem urodzenia',
    'Imiona rodziców: Urząd Stanu Cywilnego',
  ]);
});
test('fix3: tablica „Po", login pod kolejną etykietą konta, święty w dopełniaczu, klub za przymiotnikiem', () => {
  masked([
    ['tablice rejestracyjne Po 12345', 'tablice rejestracyjne [NR-REJESTRACYJNY]'],
    ['Login: soltys\nKonto: soltys', 'Login: [LOGIN]\nKonto: [LOGIN]'],
    ['Login: kasjer\nUżytkownik: kasjer', 'Login: [LOGIN]\nUżytkownik: [LOGIN]'],
    ['Login: JAN GÓRSKI\nKLUB SPORTOWY GÓRSKI', `Login: ${N}\nKLUB SPORTOWY GÓRSKI`],
    ['Sw. Jan Apostol zeznal, ze widzial sprawce.', `Sw. ${N} zeznal, ze widzial sprawce.`],
    ['Sw. Jana Apostola zeznal.', `Sw. ${N} zeznal.`],
    ['Login: soltys\nKonto: soltys (zablokowane)', 'Login: [LOGIN]\nKonto: [LOGIN] (zablokowane)'],
    // wyraz-login w prozie zostaje
    ['Login: soltys\nSołtys wsi zwołał zebranie.', 'Login: [LOGIN]\nSołtys wsi zwołał zebranie.'],
  ]);
  keep([
    'tablice rejestracyjne Do 2025',
    'Figura św. Pawła Apostoła podana do renowacji.',
    'Figura Sw. Pawla Apostola podana do renowacji.',
  ]);
});
test('dom2-fix1: rola procesowa WERSALIKAMI w dopełniaczu, ulica „Jana Pawła II" z lokalem, wieś na Ł/Ś nad kodem', () => {
  masked([
    // osoba wersalikami po roli w dopełniaczu i celowniku
    ['WEZWANIE ŚWIADKA ANNY KOWALSKIEJ\nWzywa się Panią na rozprawę.', `WEZWANIE ŚWIADKA ${N}\nWzywa się Panią na rozprawę.`],
    [
      'W OBECNOŚCI DŁUŻNIKA JANA NOWAKA ORAZ ŚWIADKA ADAMA RÓŻAŃSKIEGO DOKONAŁ ZAJĘCIA.',
      `W OBECNOŚCI DŁUŻNIKA ${N} ORAZ ŚWIADKA ${N} DOKONAŁ ZAJĘCIA.`,
    ],
    ['ZAWIADOMIENIE POKRZYWDZONEJ MARII WIŚNIEWSKIEJ', `ZAWIADOMIENIE POKRZYWDZONEJ ${N}`],
    ['APELACJA OSKARŻONEGO PIOTRA ZIELIŃSKIEGO', `APELACJA OSKARŻONEGO ${N}`],
    ['SPRZECIW POZWANEJ EWY LEWANDOWSKIEJ', `SPRZECIW POZWANEJ ${N}`],
    ['ZGODA OJCA JANA NOWAKA', `ZGODA OJCA ${N}`],
    // homograf z listy wyjątków po roli i imieniu w dopełniaczu
    ['W OBECNOŚCI DŁUŻNIKA JERZEGO PIĄTKA DOKONAŁ ZAJĘCIA.', `W OBECNOŚCI DŁUŻNIKA ${N} DOKONAŁ ZAJĘCIA.`],
    ['PODPISY: DŁUŻNIK JERZY PIĄTEK, ŚWIADEK EWA MAJ', `PODPISY: DŁUŻNIK ${N}, ŚWIADEK ${N}`],
    // ulica z patronem i lokalem w kontekście adresu
    ['Pan Nowak mieszka na Jana Pawła II 30/2.', `Pan ${N} mieszka na [ADRES].`],
    ['Zamieszkała na Kazimierza Wielkiego 12/4.', 'Zamieszkała na [ADRES].'],
    ['"partyAddress":"Lubień, Jana Pawła II 30/2"', '"partyAddress":"Lubień, [ADRES]"'],
    ['city=Lubień street="Jana Pawła II 5/2"', 'city=Lubień street="[ADRES]"'],
    ['adres=Jana Pawła II 5/2', 'adres=[ADRES]'],
    ['"Halyna Roman","hroman","","Jana Pawła II 5/2","Lubień"', `"${N}","hroman","","[ADRES]","Lubień"`],
    ['Iryna\tRoman\tiroman\tLubień\tJana Pawła II 5/2\tuwagi', `${N}\t${N}\tiroman\tLubień\t[ADRES]\tuwagi`],
    // wieś z numerem domu nad kodem pocztowym, także na literę diakrytyczną
    ['Pan\nJan Kowalski\nŁagów 12\n26-140 Bodzentyn', `Pan\n${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['Jan Kowalski\nŚwiniary 12\n28-100 Busko-Zdrój', `${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['Pan\nJan Kowalski\nŁęki Szlacheckie 12\n26-140 Bodzentyn', `Pan\n${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['Adres: Łagów 12\n26-140 Bodzentyn', 'Adres: [ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
  ]);
  // pułapki: patron w nazwie obiektu, papież w prozie, adresat, adres IP, urząd, odsyłacz nad kodem
  keep([
    'UNIWERSYTET ADAMA MICKIEWICZA',
    'STADION KAZIMIERZA GÓRSKIEGO',
    'AKADEMIA WF JÓZEFA PIŁSUDSKIEGO',
    'ZESPÓŁ SZKÓŁ JANA KOWALSKIEGO',
    'SCHRONISKO BRATA ALBERTA CHMIELOWSKIEGO',
    'SZKOŁA PODSTAWOWA IM. OJCA MAKSYMILIANA KOLBEGO',
    'Papież Jan Paweł II odwiedził Polskę.',
    'Pomnik Jana Pawła II stoi w parku.',
    'Przy Jana Pawła II jest korek.',
    'ipAddress="Jana Pawła II 5/2"',
    'Urząd Gminy, Jana Pawła II 5/2, Lubień',
    'mieszka na Mazurach 12 lat',
    'PIĄTEK 3 MAJA',
    'GRAFIK: JANA PIĄTKA',
    'SĘDZIA ANNA KALINA',
    'DYREKTOR ZARZĄDU DRÓG',
  ]);
  for (const t of ['Sala 12\n00-001 Warszawa', 'Rozdział 12\n00-001 Warszawa', 'Art. 12\n00-001 Warszawa']) {
    expect(redactPII(t).redacted).not.toContain('[ADRES]');
  }
  expect(redactPII('Przepisał mieszkanie na Jana Kowalskiego 1/2 udziału.').redacted).not.toContain('[ADRES]');
  expect(redactPII('adresat="Jana Kowalskiego 5/2"').redacted).not.toContain('[ADRES]');
});

test('dom2-fix2: ulica „Jana Pawła II" pod etykietą WERSALIKAMI, w kluczu z numerem, w gołym CSV i kopercie; udział w tabeli; wieś-homonim w kopercie', () => {
  masked([
    // goły CSV z przecinkami bez nagłówka i komórka z kodem pocztowym między ulicą a miejscowością
    ['Halyna Roman,hroman,,Jana Pawła II 5/2,Lubień', `${N},hroman,,[ADRES],Lubień`],
    ['Jan,Kowalski,Jana Pawła II 30/2,Lubień', `Jan,${N},[ADRES],Lubień`],
    ['"Halyna Roman","hroman","","Jana Pawła II 5/2","34-500","Lubień"', `"${N}","hroman","","[ADRES]","[KOD-POCZTOWY]","Lubień"`],
    ['Halyna Roman;hroman;;Jana Pawła II 5/2;34-500;Lubień', `${N};hroman;;[ADRES];[KOD-POCZTOWY];Lubień`],
    // etykiety wersalikami, „Korespondencja:", miejscowość przed przecinkiem, koperta bez kodu
    ['ZAM. Jana Pawła II 5/2', 'ZAM. [ADRES]'],
    ['ŚWIADEK ZOFIA KOWAL, ZAM. Jana Pawła II 5/2, Lubień', `ŚWIADEK ${N}, ZAM. [ADRES], Lubień`],
    ['ZAMIESZKAŁY: Jana Pawła II 5/2', 'ZAMIESZKAŁY: [ADRES]'],
    ['ADRES DO DORĘCZEŃ: Jana Pawła II 5/2', 'ADRES DO DORĘCZEŃ: [ADRES]'],
    ['ADRES DO KORESPONDENCJI: Jana Pawła II 5', 'ADRES DO KORESPONDENCJI: [ADRES]'],
    ['Korespondencja: Jana Pawła II 5/2', 'Korespondencja: [ADRES]'],
    ['zamieszkały w Lubniu, Jana Pawła II 30/2', 'zamieszkały w [MIEJSCOWOŚĆ], [ADRES]'],
    ['Lubień, Jana Pawła II 30/2', 'Lubień, [ADRES]'],
    ['Jan Nowak\nJana Pawła II 5/2\nLubień', `${N}\n[ADRES]\nLubień`],
    // klucz pola z numerem
    ['addressLine1: Jana Pawła II 5/2', 'addressLine1: [ADRES]'],
    ['address_line_1="Jana Pawła II 5/2"', 'address_line_1="[ADRES]"'],
    ['adres2: Jana Pawła II 5', 'adres2: [ADRES]'],
    ['Adres 2: Jana Pawła II 5', 'Adres 2: [ADRES]'],
    // osoba z udziałem w tabeli zostaje osobą, ułamek zostaje
    ['"Udział";"Adama Nowaka 1/2";"Kraków"', `"Udział";"${N} 1/2";"Kraków"`],
    ['Współwłaściciel\tAdama Nowaka 1/2\tKraków', `Współwłaściciel\t${N} 1/2\tKraków`],
    ['"Nagroda";"Jana Kowalskiego 1/2";"Warszawa"', `"Nagroda";"${N} 1/2";"Warszawa"`],
    ['"Oceny";"Jana Kowalskiego 3/5";"Kraków"', `"Oceny";"${N} 3/5";"Kraków"`],
    // wieś o nazwie z listy odsyłaczy w bloku koperty
    ['Pan\nJan Kowalski\nPokój 12\n46-034 Pokój', `Pan\n${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['Pani\nAnna Nowak\nGrupa 12\n86-134 Dragacz', `Pani\n${N}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
  ]);
  for (const t of ['Pan\nJan Kowalski\nPokój 12\n46-034 Pokój', 'Jan Nowak\nJana Pawła II 5/2\nLubień', 'ADRES DO DORĘCZEŃ: Jana Pawła II 5/2']) {
    expect(redactPII(t, { pseudonyms: true }).redacted).toContain('[ADRES]');
  }
  // pułapki: proza z ułamkami, dalszy ciąg zdania za „Miasto, …", pokój pod urzędem i pod ulicą
  for (const t of [
    'Oceny: Jana Kowalskiego 3/5, Anny Nowak 4/5',
    'Wyniki,Jana Kowalskiego 3/5,Anny Nowak 4/5',
    'Spadkobierca;Jana Kowalskiego 1/2;Kraków',
    'Kraków, Jana Kowalskiego 3 lata temu',
    'mieszkanie w Krakowie, Jana Kowalskiego 1/2 udziału',
    'Lista\nJan Nowak\nJana Kowalskiego 12\nPiotr Lis',
    'Pan\nJan Kowalski\nul. Wiejska 4\nPokój 12\n00-001 Warszawa',
    'Wydział Kadr\nPokój 12\n00-001 Warszawa',
    'Grupa 12\n86-134 Dragacz',
    'Korespondencja z dnia 12.03.2024',
  ]) {
    const r = redactPII(t).redacted;
    expect(r.split('[ADRES]').length - 1, t).toBe(t.includes('ul. Wiejska') ? 1 : 0);
  }
});

test('dom2-fix3: ulica „Jana Pawła II" z numerem w wierszu z rolą, bez lokalu, po etykiecie WERSALIKAMI i z myślnikiem; osoba z ułamkiem właściwym w wykazie', () => {
  const M = '[MIEJSCOWOŚĆ]';
  masked([
    // rola w innej komórce wiersza nie wyłącza adresu
    ['Współwłaściciel;Adam Nowak;Jana Pawła II 5/2;Kraków', `Współwłaściciel;${N};[ADRES];${M}`],
    ['Spadkobierca\tAdam Nowak\tJana Pawła II 5/2\tLubień', `Spadkobierca\t${N}\t[ADRES]\tLubień`],
    ['"Nagroda";"Adam Nowak";"Jana Pawła II 5/2";"Kraków"', `"Nagroda";"${N}";"[ADRES]";"Kraków"`],
    // numer bez lokalu w CSV
    ['Halyna Roman,hroman,,Jana Pawła II 5,Lubień', `${N},hroman,,[ADRES],Lubień`],
    ['"Halyna Roman";"hroman";"";"Jana Pawła II 5";"Lubień"', `"${N}";"hroman";"";"[ADRES]";"Lubień"`],
    ['Halyna Roman,hroman,,Jana Pawła II 5a,Lubień', `${N},hroman,,[ADRES],Lubień`],
    ['Halyna Roman, hroman, , Jana Pawła II 5/2, Lubień', `${N}, hroman, , [ADRES], Lubień`],
    // miejscowość przed ulicą: bez lokalu, dwuwyrazowa, wersalikami, po osobie, z kodem w nawiasie
    ['Lubień, Jana Pawła II 30', 'Lubień, [ADRES]'],
    ['Nowy Targ, Jana Pawła II 30/2', `${M}, [ADRES]`],
    ['KRAKÓW, Jana Pawła II 30/2', 'KRAKÓW, [ADRES]'],
    ['Anna Nowak, Lubień, Jana Pawła II 5/2', `${N}, Lubień, [ADRES]`],
    ['zamieszkała w Lubniu (34-500), Jana Pawła II 30/2', 'zamieszkała w Lubniu ([KOD-POCZTOWY]), [ADRES]'],
    ['Kraków, Jana Pawła II 30/2 - lokal powódki.', `${M}, [ADRES] - lokal powódki.`],
    ['Halina Rój, Kraków, Jana Pawła II 14/3 (parter)', `${N}, ${M}, [ADRES] (parter)`],
    // koperta i stopka: bez miejscowości pod ulicą, adresat wersalikami
    ['Jan Nowak\nJana Pawła II 5/2', `${N}\n[ADRES]`],
    ['Anna Nowak\nJana Pawła II 5/2\ntel. 601 234 567', `${N}\n[ADRES]\ntel. [TELEFON]`],
    ['JAN KOWALSKI\nJana Pawła II 5/2\nLubień', `${N}\n[ADRES]\nLubień`],
    // etykiety bez kropki, z myślnikiem, wersalikami i z imiesłowem
    ['ZAM: Jana Pawła II 5/2', 'ZAM: [ADRES]'],
    ['Zamieszkały - Jana Pawła II 5/2', 'Zamieszkały - [ADRES]'],
    ['Adres do doręczeń - Jana Pawła II 5/2', 'Adres do doręczeń - [ADRES]'],
    ['Doręczyć: Jana Pawła II 5/2', 'Doręczyć: [ADRES]'],
    ['LOKAL POŁOŻONY PRZY Jana Pawła II 5/2', 'LOKAL POŁOŻONY PRZY [ADRES]'],
    ['ZNAJDUJĄCEJ SIĘ PRZY Jana Pawła II 5/2', 'ZNAJDUJĄCEJ SIĘ PRZY [ADRES]'],
    ['PRZY Jana Pawła II 5/2', 'PRZY [ADRES]'],
    ['POD ADRESEM Jana Pawła II 5/2', 'POD ADRESEM [ADRES]'],
    ['mieszkająca w Lubniu, Jana Pawła II 30/2', 'mieszkająca w Lubniu, [ADRES]'],
    // osoba z ułamkiem właściwym (udział, ocena, wynik) zostaje osobą, liczba i miejscowość zostają
    ['Spadkobiercy:\nKraków, Adama Nowaka 1/2\nLublin, Ewy Nowak 1/2', `Spadkobiercy:\nKraków, ${N} 1/2\nLublin, ${N} 1/2`],
    ['PROTOKÓŁ GŁOSOWANIA\nKraków, Jana Kowalskiego 12\nRadom, Anny Nowak 7', `PROTOKÓŁ GŁOSOWANIA\nKraków, ${N} 12\nRadom, ${N} 7`],
    ['Wyniki egzaminu\nRadom, Jana Kochanowskiego 3/5', `Wyniki egzaminu\nRadom, ${N} 3/5`],
    ['Udział;Miasto\nJana Kowalskiego 1/2;Kraków', `Udział;Miasto\n${N} 1/2;Kraków`],
    ['Lp,Uczeń,Ocena,Miejscowość\n1,Jana Nowaka 4/5,Kraków', `Lp,Uczeń,Ocena,Miejscowość\n1,${N} 4/5,Kraków`],
    ['okręg,kandydat,wynik,miasto\n3,Tomasza Mazura 12/40,Kraków', `okręg,kandydat,wynik,miasto\n3,${N} 12/40,Kraków`],
    ['"Anny Kowalskiej 1/2","Kraków"', `"${N} 1/2","Kraków"`],
  ]);
  for (const t of ['Współwłaściciel;Adam Nowak;Jana Pawła II 5/2;Kraków', 'Anna Nowak\nJana Pawła II 5/2\ntel. 601 234 567', 'LOKAL POŁOŻONY PRZY Jana Pawła II 5/2']) {
    expect(redactPII(t, { pseudonyms: true }).redacted).toContain('[ADRES]');
  }
  // pułapki: papież i jego pisma, rok, zakres, instytucja, dalszy ciąg zdania
  keep([
    'Encyklika Jana Pawła II 3.',
    'rozdz. Jana Pawła II 4, s. 12',
    'Zob. przemówienia Jana Pawła II 5-7.',
    'w latach Jana Pawła II 1978-2005',
    'Homilia Jana Pawła II 2 czerwca 1979 r.',
    'Nagroda Jana Pawła II 2023.',
    'Fundacja Jana Pawła II 5, Rzym',
    'Kościół Jana Pawła II 2',
    'ipAddress="Jana Pawła II 5/2"',
    'Urząd Gminy, Jana Pawła II 5/2, Lubień',
  ]);
});
test('dom3: inwariant ulicy z patronem — para z numerem domu to [ADRES] albo osoba, nigdy jawna', () => {
  // I1: z lokalem „m./lok./lokal" adres powstaje w każdym otoczeniu, także w prozie bez etykiety
  masked([
    ['Lokator Adama Mickiewicza 30 m. 2 zalega z czynszem.', `Lokator ${A} zalega z czynszem.`],
    ['Najemca lokalu Stefana Batorego 12 lok. 4 zalega z czynszem.', `Najemca lokalu ${A} zalega z czynszem.`],
    ['Zamienię mieszkanie komunalne Tadeusza Kościuszki 5 m. 3 na mniejsze.', `Zamienię mieszkanie komunalne ${A} na mniejsze.`],
    ['Budynek Marii Konopnickiej 30 m. 2 – zalanie', `Budynek ${A} – zalanie`],
    ['Konstantego Ildefonsa Gałczyńskiego 4 lokal 2', A],
    [
      'Świadek zamieszkuje pod adresem Tadeusza Kościuszki 5 m. 3 w Krakowie od 2019 r.\nLokator Tadeusza Kościuszki 5 m. 3 (powód Jan Nowak) twierdzi.',
      `Świadek zamieszkuje pod adresem ${A} w [MIEJSCOWOŚĆ] od 2019 r.\nLokator ${A} (powód ${N}) twierdzi.`,
    ],
    ['Jan Nowak\nTadeusza Kościuszki 5 m. 3 Kraków', `${N}\n${A} Kraków`],
    ['PRZELEW DO: JAN NOWAK Tadeusza Kościuszki 5 m. 3 KRAKÓW', `PRZELEW DO: ${N} ${A} KRAKÓW`],
    ['Kraków, Jana Pawła II 12-14', `[MIEJSCOWOŚĆ], ${A}`],
    ['Anna Kowalska Jana Pawła II 5', `${N} ${A}`],
    // bez pewnej kotwicy adresu para zostaje osobą, numer jak dawniej (fallback z v0.46.23)
    ['Tadeusza Kościuszki 30 w Krakowie.', `${N} 30 w Krakowie.`],
    ['Lokator Kazimierza Wielkiego 14 w Krakowie zgłosił hałas.', `Lokator ${N} 14 w Krakowie zgłosił hałas.`],
    ['Treny Jana Kochanowskiego II 3.', `Treny ${N} II 3.`],
    ['Ranking: Kazimierza Wielkiego III 2;', `Ranking: ${N} III 2;`],
    ['mieszkająca w Lubniu, Adama Mickiewicza 5 razy odwiedzała', `mieszkająca w Lubniu, ${N} 5 razy odwiedzała`],
    // Wersaliki: „PRZY" z numerem domu to adres, bez numeru ulica zostaje jawna
    ['DOM PRZY STANISŁAWA WYSPIAŃSKIEGO 5.', `DOM PRZY ${A}.`],
    ['PROTOKÓŁ SPORZĄDZONO W LOKALU PRZY JANA KOWALSKIEGO 5/2.', `PROTOKÓŁ SPORZĄDZONO W LOKALU PRZY ${A}.`],
    ['MIESZKANIE PRZY ADAMA MICKIEWICZA 5 M. 2', `MIESZKANIE PRZY ${A}`],
    ['W LOKALU PRZY JANA PAWŁA II 30/2 W GORLICACH', `W LOKALU PRZY ${A} W GORLICACH`],
    ['NAJEMCA LOKALU ADAMA MICKIEWICZA 30/2.', `NAJEMCA LOKALU ${N} 30/2.`],
    // I2: numer z sąsiedniej komórki nie jest numerem domu; nagłówek „Ulica" albo etykieta adresu
    // w poprzedniej komórce czynią z samej komórki ulicy adres, a numer zostaje w swojej kolumnie
    ['Ulica\tNr\nJana Pawła II\t12', `Ulica\tNr\n${A}\t12`],
    ['Ulica;Nr\nJana Pawła II;12\nTadeusza Kościuszki;5', `Ulica;Nr\n${A};12\n${A};5`],
    ['Adres:\tJana Pawła II\t12', `Adres:\t${A}\t12`],
    ['Lp\tLaureat\tNagroda\tPunkty\n1\tAnna Nowak\tJana Pawła II\t98', `Lp\tLaureat\tNagroda\tPunkty\n1\t${N}\tJana Pawła II\t98`],
    // I3: rola, etykieta albo tytuł przed parą wygrywa z hipotezą ulicy i „dwóch imion"
    ['CZYNNOŚCI DOKONANO PRZY UDZIALE JANA NOWAKA.', `CZYNNOŚCI DOKONANO PRZY UDZIALE ${N}.`],
    ['PRZY UDZIALE ANNY KOWALSKIEJ.', `PRZY UDZIALE ${N}.`],
    ['PRZY POMOCY JANA NOWAKA.', `PRZY POMOCY ${N}.`],
    ['PRZY ASYŚCIE JANA NOWAKA.', `PRZY ASYŚCIE ${N}.`],
    ['PRZY OBECNOŚCI JANA NOWAKA', `PRZY OBECNOŚCI ${N}`],
    ['OGLĘDZIN DOKONANO PRZY UDZIALE JANA NOWAKA I ANNY LIS.', `OGLĘDZIN DOKONANO PRZY UDZIALE ${N} I ${N}.`],
    ['PRZY UDZIALE WŁAŚCICIELA JANA NOWAKA', `PRZY UDZIALE WŁAŚCICIELA ${N}`],
    ['Świadek: Marek Pawła, zam. Lubień 12', `Świadek: ${N}, zam. [ADRES]`],
    ['Pracownik: Ewa Pawła, PESEL 90010112345', `Pracownik: ${N}, PESEL [PESEL]`],
    ['p. Robert Pawła przygotuje akademię.', `p. ${N} przygotuje akademię.`],
    ['Dyrektor szkoły: mgr Andrzej Pawła', `Dyrektor szkoły: mgr ${N}`],
    ['Dyrektor szkoły: mgr Andrzej Jana Pawła', `Dyrektor szkoły: mgr ${N}`],
  ]);
  masked([['Lokator Adama Mickiewicza 30 m. 2 zalega z czynszem.', 'Lokator [ADRES] zalega z czynszem.']], { pseudonyms: true });
  // I4 i pułapki: odsyłacz, wizyta, rocznica, obiekt z patronem, krotność, egzemplarze, komórki TSV
  keep([
    'Wizyty Jana Pawła II 8.',
    'Rocznica Śmierci Jana Pawła II 2.',
    'Pomnik Jana Pawła II 3, Kraków',
    'Kaplica Jana Pawła II 3, Kraków',
    'Doręczyć: Jana Pawła II 5 egz.',
    'Encyklika Jana Pawła II 3.',
    'SP nr 1\tJana Pawła II\t12',
    'Szkoła\tPatron\tKlasy\nSP nr 1\tJana Pawła II\t12',
    'Jana Pawła II\t12',
    'SP nr 1;Jana Pawła II;12',
    'Kierownik: Jan Pawła II',
    'Dom Kultury przy Jana Pawła II 5 zaprasza.',
    'MIESZKANIE PRZY ADAMA MICKIEWICZA',
    'Jaroslaw Rynek 5 to adres urzedu',
    'Jarosław Rynek 5 to adres urzędu',
  ]);
  // I1 na siatce: patron z numerem domu nigdy nie zostaje jawny w całości
  for (const p of ['Adama Mickiewicza', 'Tadeusza Kościuszki', 'Stefana Batorego', 'Marii Konopnickiej', 'Jana Kowalskiego']) {
    for (const pre of ['', 'Lokator ', 'Budynek ', 'Kraków, ', 'Jan Nowak\n', 'Mieszkańcy ', 'Spotkanie przy ']) {
      for (const end of [' 30 m. 2 zalega z czynszem.', ' 30 lok. 2', ' 30 w Krakowie.', ' 30/2.', ' 30 m. 3 (powód Jan Nowak)', ' 14, Kraków']) {
        const t = pre + p + end;
        expect(redactPII(t).redacted, t).not.toContain(p);
        // Wersalikami bez kotwicy tylko z lokalem (para wersalikami spoza słownika nazwisk nie jest osobą)
        if (/ (?:m|lok)\. /.test(end)) expect(redactPII(t.toUpperCase()).redacted, t.toUpperCase()).not.toContain(p.toUpperCase());
      }
    }
  }
});
test('dom3: patron z liczbą rzymską bez kotwicy — maska osoby jak w v0.46.23, odsyłacze i jednostki jawne', () => {
  masked([
    // I1: adres bez pewnej kotwicy — para dostaje maskę osoby, liczba rzymska i numer zostają.
    // Miejscowość ze słownika tuż za numerem (dom3-fix2) jest kotwicą: cały adres to [ADRES].
    ['Jana Pawła II 5/2 Kraków', `${A} Kraków`],
    ['Jana Pawła II 12 Lubień', `${N} II 12 Lubień`],
    ['Anna Nowak, Jana Pawła II 5/2 Kraków', `${N}, ${A} Kraków`],
    ['Doręczono w dniu 3 listopada Jana Pawła II 5/2', `Doręczono w dniu 3 listopada ${N} II 5/2`],
    ['Lista mieszkańców bloku Jana Pawła II 14:', `Lista mieszkańców bloku ${N} II 14:`],
    ['Jana Pawła 12/4', `${N} 12/4`],
    // kotwica: tabela z kreską, „nr", „m 2" bez kropki, ukośnik ze spacjami, skrót ulicy przed „nr"
    ['Adam Nowak|Jana Pawła II 5|Kraków', `${N}|${A}|Kraków`],
    ['| Adam Nowak | Jana Pawła II 5/2 | Kraków |', `| ${N} | ${A} | Kraków |`],
    ['Lubień, Jana Pawła II nr 5', `Lubień, ${A}`],
    ['Jana Pawła II, nr 5, Kraków', `${A}, [MIEJSCOWOŚĆ]`],
    ['Lokator Adama Mickiewicza 30 m 2 zalega.', `Lokator ${A} zalega.`],
    ['al. Jana Pawła II nr 5', A],
    ['mieszka przy al. Jana Pawła II nr 5', `mieszka przy ${A}`],
    ['Mieszka Na Jana Pawła II 30/2', `Mieszka Na ${A}`],
    ['Pod Adresem Jana Pawła II 5/2', `Pod Adresem ${A}`],
    ['Przy Jana Pawła II 14 w Kielcach mieszka wnioskodawca.', `Przy ${A} w [MIEJSCOWOŚĆ] mieszka wnioskodawca.`],
    ['Adres:\tJana Pawła II 14\tMiejsc.:\tKielce', `Adres:\t${A}\tMiejsc.:\tKielce`],
    ['Miejsce szkolenia: Kraków, Jana Pawła II 41 (budynek B), sala 12', `Miejsce szkolenia: [MIEJSCOWOŚĆ], ${A} (budynek B), sala 12`],
    // tabulator to granica komórki — głowa nazwy albo wyraz uliczny z sąsiedniej kolumny nie robi z osoby patrona
    ['Logistyka\tPlac\tKowalczyk Anna', `Logistyka\tPlac\t${N}`],
    ['Nagroda\tJana Lisa\tKraków', `Nagroda\t${N}\tKraków`],
    // pisma kadrowe wersalikami przed osobą
    ['WYPOWIEDZENIE UMOWY JANA KOWALSKIEGO', `WYPOWIEDZENIE UMOWY ${N}`],
    ['LISTA PŁAC JANA NOWAKA', `LISTA PŁAC ${N}`],
    ['LIST MOTYWACYJNY JANA NOWAKA', `LIST MOTYWACYJNY ${N}`],
    // ulica z „im." (także sklejonym) to adres, nie patron instytucji
    ['ul. im. Henryka Sienkiewicza 5', A],
    ['Szkoła im. Marii Konopnickiej, ul. im.Henryka Sienkiewicza 5.', `Szkoła im. Marii Konopnickiej, ${A}.`],
    // rzecznik z dopełniaczem urzędu przed nazwiskiem; osoba za patronem świętym
    ['Pani Rzecznik Praw Dziecka Gzowska wystąpiła.', `Pani Rzecznik Praw Dziecka ${N} wystąpiła.`],
    ['Proboszcz parafii św. Wojciecha Brzęczek zaprasza na odpust.', `Proboszcz parafii św. Wojciecha ${N} zaprasza na odpust.`],
    ['Po mszy w kaplicy św. Rocha Bednarz, miejscowy kowal, poświęcił bramę.', `Po mszy w kaplicy św. Rocha ${N}, miejscowy kowal, poświęcił bramę.`],
  ]);
  keep(['Szkoła im. Henryka Sienkiewicza 5, Kraków', 'Parafia św. Rocha Kraków zaprasza.', 'Pan Rzecznik Praw Obywatelskich odpowiedział.']);
  // odsyłacze, obiekty, jednostki i nazwy ulic bez numeru domu zostają jawne
  keep([
    'Kazanie Jana Pawła II 5.',
    'Przystanek Jana Pawła II 3',
    'Rondo Jana Pawła II 2 km od centrum',
    'Na Alei Jana Pawła II 5 minut piechotą.',
    'Pomnik Jana Pawła II 3 m wysokości.',
    'Pomnik Tadeusza Kościuszki 1, Kraków.',
    'Urząd Gminy przy Jana Pawła II 5 informuje.',
    'UNIWERSYTET ADAMA MICKIEWICZA',
    'Pontyfikat Jana Pawła II 26 lat',
  ]);
});
test('dom3-fix2: PESEL przez łamanie wiersza, adres przed datą z godziną, telefon w nazwie pliku, osoba w parametrze URL', () => {
  masked([
    ['PESEL 851 103\n142 83', 'PESEL [PESEL]'],
    ['PESEL: 851 103\n142 83', 'PESEL: [PESEL]'],
    // literówka w sumie: tylko grupy, które w nowej linii domykają wiersz
    ['PESEL: 851 103\n142 84', 'PESEL: [PESEL]'],
    ['Mieszka przy ul. Krótkiej 8 2024-05-12 10:20', 'Mieszka przy [ADRES] 2024-05-12 10:20'],
    ['lokalizacja ul. Krótka 8 2024-05-12 10:20', 'lokalizacja [ADRES] 2024-05-12 10:20'],
    ['zgłoszenie: ul. Krótka 8 12.05.2024 10:20', 'zgłoszenie: [ADRES] 12.05.2024 10:20'],
    ['Skan: firma-my.sharepoint.com/.../Wniosek_PESEL_85010112345_tel_600111222.pdf', 'Skan: firma-my.sharepoint.com/.../Wniosek_PESEL_[PESEL]_tel_[TELEFON].pdf'],
    ['kontakt_tel_600111222', 'kontakt_tel_[TELEFON]'],
    ['dok_600111222.pdf', 'dok_[TELEFON].pdf'],
    ['Profil: facebook.com/profile.php?id=1000045678&ref=Anna_Nowak', 'Profil: facebook.com/profile.php?id=[LOGIN]&ref=[IMIĘ I NAZWISKO]'],
    ['Profil: facebook.com/profile.php?ref=Anna_Nowak', 'Profil: facebook.com/profile.php?ref=[IMIĘ I NAZWISKO]'],
    ['https://example.com/a?from=Jan.Kowalski&x=1', 'https://example.com/a?from=[IMIĘ I NAZWISKO]&x=1'],
  ]);
  masked([['Profil: facebook.com/profile.php?ref=Anna_Nowak. Anna Nowak pisze.', 'Profil: facebook.com/profile.php?ref=[OSOBA-A]. [OSOBA-A] pisze.']], { pseudonyms: true });
  // pułapki: inne pole w nowej linii, kod wersalikami, identyfikator bez prefiksu komórkowego, wartość bez imienia
  keep([
    'PESEL: 851 103\nTel. 142 83',
    'ZAM_600111222',
    'x_123456789',
    'https://example.com/?utm_source=Facebook_Ads',
    'https://example.com/a?page=Strona_Glowna',
  ]);
});
test('dom3-fix2: adres z numerem domu przed podmiotem w liczbie mnogiej i z numerem z literą', () => {
  masked([
    ['W lokalu przy ul. Kwiatowej 7 dzieci nie mają własnego pokoju.', `W lokalu przy ${A} dzieci nie mają własnego pokoju.`],
    ['Lokal przy ul. Polnej 5a i Pawilonie 4 wynajęto.', `Lokal przy ${A} i Pawilonie 4 wynajęto.`],
  ]);
  // pułapki: liczebnik z orzeczeniem w liczbie pojedynczej, miara czasu, 2–4 z liczbą mnogą
  for (const t of ['Przy ul. Polnej 7 lat mieszkali.', 'Przy ul. Polnej 3 osoby mieszkają.', 'Przy ul. Polnej 7 dzieci nie ma pokoju.']) {
    expect(redactPII(t).redacted, t).toContain('ul. Polnej');
  }
});
test('dom3-fix2: „Imię Rynek N" — tylko miejscowość bez kotwicy to adres urzędu, osoba zostaje osobą', () => {
  masked([
    ['Świadek Anna Rynek 5', `Świadek ${N} 5`],
    ['Wnioskodawca: Anna Rynek 5', `Wnioskodawca: ${N} 5`],
    ['Wnioskodawca Jarosław Rynek 5', `Wnioskodawca ${N} 5`],
    ['Anna Rynek 5 maja', `${N} 5 maja`],
    ['Anna Rynek 5 lat temu', `${N} 5 lat temu`],
    ['Jarosław Rynek 5 lat temu kupił dom', `${N} 5 lat temu kupił dom`],
    ['Anna Rynek 12 m. 4', `${N} 12 m. 4`],
    ['Jarosław Rynek 5 m. 4', `${N} 5 m. 4`],
    ['Anna Rynek\t5', `${N}\t5`],
    ['Jarosław Rynek\t5', `${N}\t5`],
  ]);
  keep(['Jarosław Rynek 5 to adres urzędu', 'Jaroslaw Rynek 5 to adres urzedu']);
});
test('dom3-fix2: metraż za parą z patronem to nie lokal', () => {
  masked([
    ['Mieszkanie Jana Nowaka 48 m2 wycenione na 300 tys. zł.', `Mieszkanie ${N} 48 m2 wycenione na 300 tys. zł.`],
    ['Działka Anny Kowalskiej 1200 m2 położona w Lubniu.', `Działka ${N} 1200 m2 położona w Lubniu.`],
    ['Lokal Tomasza Mazura 62 m2, 3 pokoje.', `Lokal ${N} 62 m2, 3 pokoje.`],
    ['Nieruchomość Piotra Zająca 850 m2 – działka budowlana.', `Nieruchomość ${N} 850 m2 – działka budowlana.`],
    // „m" bez kropki ze spacją przed numerem to dalej lokal
    ['Lokator Adama Mickiewicza 30 m 2 zalega z czynszem.', `Lokator ${A} zalega z czynszem.`],
    ['Lokator Adama Mickiewicza 30 m.2 zalega z czynszem.', `Lokator ${A} zalega z czynszem.`],
  ]);
  masked([['Mieszkanie Jana Nowaka 48 m2 wycenione.', 'Mieszkanie [OSOBA-A] 48 m2 wycenione.']], { pseudonyms: true });
});
test('dom3-fix2: nazwisko-homograf „Pawła" — imię w mianowniku albo w niezgodnym przypadku to osoba', () => {
  masked([
    ['Oględzin dokonano w obecności świadka Krzysztofa Pawła.', `Oględzin dokonano w obecności świadka ${N}.`],
    ['Z wniosku wierzyciela Jana Pawła przeciwko dłużnikowi.', `Z wniosku wierzyciela ${N} przeciwko dłużnikowi.`],
    ['W sprawie z powództwa Piotra Pawła o zapłatę.', `W sprawie z powództwa ${N} o zapłatę.`],
    ['Na rzecz powoda Jana Pawła kwoty 5 000 zł.', `Na rzecz powoda ${N} kwoty 5 000 zł.`],
    ['Sąd przesłuchał świadka Zofię Pawła.', `Sąd przesłuchał świadka ${N}.`],
    ['Spadek po Janie Pawła, zmarłym dnia 5 stycznia 2024 r.', `Spadek po ${N}, zmarłym dnia 5 stycznia 2024 r.`],
    ['Spotkanie z Janem Pawła.', `Spotkanie z ${N}.`],
    ['Ja, Krzysztof Pawła, oświadczam.', `Ja, ${N}, oświadczam.`],
    ['Ja, niżej podpisany Jan Pawła, oświadczam.', `Ja, niżej podpisany ${N}, oświadczam.`],
    ['Sąsiad Piotr Pawła zakłóca ciszę.', `Sąsiad ${N} zakłóca ciszę.`],
    ['Ustalono, że Piotr Pawła spożywał alkohol.', `Ustalono, że ${N} spożywał alkohol.`],
    ['- syn Piotr Pawła, ur. 2010', `- syn ${N}, ur. [DATA-URODZENIA]`],
    ['- córka Anna Pawła, ur. 2013', `- córka ${N}, ur. [DATA-URODZENIA]`],
    ['Nabyli: żona Maria Pawła oraz syn Piotr Pawła po 1/2 części.', `Nabyli: żona ${N} oraz syn ${N} po 1/2 części.`],
    ['Jan Pawła mieszka w Krakowie.', `${N} mieszka w ${C}.`],
    ['Jan Pawła', N],
    ['Pan\nPiotr Pawła\nTadeusza Kościuszki 30 m. 2\n35-002 Rzeszów', `Pan\n${N}\n${A}\n[KOD-POCZTOWY] ${C}`],
    ['1\tJan Pawła\tJana Pawła II 30 m. 1', `1\t${N}\t${A}`],
    ['2\tAnna Piotra\tJana Pawła II 30 m. 2', `2\t${N}\t${A}`],
    ['| 1 | Jan Pawła | Jana Pawła II 30/2 | 1 200,00 zł |', `| 1 | ${N} | ${A} | 1 200,00 zł |`],
  ]);
  masked([['Świadek Jan Pawła. Jan Pawła zeznał.', 'Świadek [OSOBA-A]. [OSOBA-A] zeznał.']], { pseudonyms: true });
  // pułapki: papież z liczbą rzymską, imieniny, patron szkoły
  keep([
    'Z wniosku wierzyciela Jana Pawła II przeciwko dłużnikowi.',
    'Encyklika Jana Pawła II o pracy.',
    'Pielgrzymka Jana Pawła II do Polski.',
    'Imieniny Jana i Pawła.',
    'Szkoła im. Jana Pawła w Lubniu.',
    'Papież Jan Paweł II odwiedził Kraków.',
    'Kierownik: Jan Pawła II',
  ]);
});
test('dom3-fix2: WERSALIKI — rok i liczebnik za tytułem utworu, obiekt publiczny przy ulicy z patronem', () => {
  keep([
    'KONKURS RECYTATORSKI WIERSZY ADAMA MICKIEWICZA 2025',
    'TRENY JANA KOCHANOWSKIEGO 1580',
    'LEKTURA: BALLADY ADAMA MICKIEWICZA 1822',
    'FRASZKI JANA KOCHANOWSKIEGO 3 KSIĘGI',
    'SONETY ADAMA MICKIEWICZA 1826',
    'ROK ADAMA MICKIEWICZA 2022',
    'PIEŚNI JANA KOCHANOWSKIEGO 2 KSIĘGA',
    'APTEKA PRZY TADEUSZA KOŚCIUSZKI 12 W TARNOWIE',
    'HALA SPORTOWA PRZY STEFANA BATOREGO 12 W TARNOWIE',
    'PRZYCHODNIA PRZY JANA PAWŁA II 30 W KRAKOWIE',
    'SALA GIMNASTYCZNA PRZY ADAMA MICKIEWICZA 5',
    'PARKING PRZY JANA PAWŁA II 30',
    'OŚRODEK ZDROWIA PRZY ADAMA MICKIEWICZA 5 W LUBNIU',
  ]);
  // pułapki: numer domu z lokalem albo za „DOM/MIESZKANIE PRZY" dalej daje adres
  masked([
    ['DOM PRZY STANISŁAWA WYSPIAŃSKIEGO 5.', `DOM PRZY ${A}.`],
    ['MIESZKANIE PRZY ADAMA MICKIEWICZA 5 W LUBNIU', `MIESZKANIE PRZY ${A} W LUBNIU`],
    ['W LOKALU PRZY JANA PAWŁA II 30/2 W GORLICACH', `W LOKALU PRZY ${A} W GORLICACH`],
  ]);
});
test('dom3-fix2 pułapki detektora: liczebnik po „PRZY" i dopisek z obiektem w poprzednim wierszu', () => {
  masked([
    ['DZIAŁAJĄC PRZY ADAMA NOWAKA 5 RAZY', `DZIAŁAJĄC PRZY ${N} 5 RAZY`],
    [
      'Zebranie rodziców klasy 3a – Jana Pawła II 5 (sala gimnastyczna)\nMiejsce szkolenia: Kraków, Jana Pawła II 41 (budynek B), sala 12',
      `Zebranie rodziców klasy 3a – ${A} (sala gimnastyczna)\nMiejsce szkolenia: ${C}, ${A} (budynek B), sala 12`,
    ],
  ]);
});
test('dom3-fix2: wyciąg CSV — osoba i adres z patronem przed miejscowością w tej samej komórce', () => {
  masked([
    ['2025-01-05;Jan Pawła;Jana Pawła II 30/2 Kraków;150,00', `2025-01-05;${N};${A} Kraków;150,00`],
    ['2025-01-05;Jan Nowak;Jana Pawła II 30 Kraków;150,00', `2025-01-05;${N};${A} Kraków;150,00`],
  ]);
  // pułapka: wyraz spoza słownika miejscowości za numerem nie robi z pary adresu
  keep(['Laureat;Jana Pawła II 3 Miejsce;x']);
});
test('dom3-fix3: formularz z TAB-em — etykieta bez dwukropka tworzy parę z wartością', () => {
  masked([
    ['Imię\tAdam\tNazwisko\tNowak', `Imię\t${N}\tNazwisko\t${N}`],
    ['Imię\tAnna\tNazwisko\tNowak\tTelefon\t600100200', `Imię\t${N}\tNazwisko\t${N}\tTelefon\t[TELEFON]`],
    ['Imię:\tAdam\tNazwisko\tNowak', `Imię:\t${N}\tNazwisko\t${N}`],
    ['Imię:\tJan\tData ur.\t03.04.1980', `Imię:\t${N}\tData ur.\t[DATA-URODZENIA]`],
    ['Imię: Jan\tData ur. 03.04.1980', `Imię: ${N}\tData ur. [DATA-URODZENIA]`],
    ['Imię\tJan\tData ur.\t03.04.1980', `Imię\t${N}\tData ur.\t[DATA-URODZENIA]`],
    ['Imię:\tJan\tData ur.\t03.04.1980\tPESEL:\t44051401359', `Imię:\t${N}\tData ur.\t[DATA-URODZENIA]\tPESEL:\t[PESEL]`],
    ['Nazwisko\tNowak\tImię\tAdam', `Nazwisko\t${N}\tImię\t${N}`],
  ]);
  masked([['Imię\tAdam\tNazwisko\tNowak', 'Imię\t[OSOBA-A]\tNazwisko\t[OSOBA-A]']], { pseudonyms: true });
  // pułapki: nagłówek tabeli (nazwy kolumn, wiersz danych pod spodem) to nie pary etykieta⇥wartość
  keep(['Imię i nazwisko\tLokal\tTelefon', 'Nazwisko\tImię\tStanowisko', 'Imię\tWiek\tNazwisko\tMiasto', 'Imię\tNazwisko\nLp\tUwagi']);
  masked([['Imię\tNazwisko\tDział\nJan\tKowalski\tKadry', `Imię\tNazwisko\tDział\n${N}\t${N}\tKadry`]]);
});
test('dom3-fix3: obiekt publiczny przed „PRZY" także poza pierwszym wierszem pisma', () => {
  keep([
    'Godziny otwarcia:\nAPTEKA PRZY TADEUSZA KOŚCIUSZKI 12 W TARNOWIE',
    'Ogłoszenie.\nKINO PRZY JANA PAWŁA II 3',
    'Ogłoszenie.\nPrzychodnia przy Jana Pawła II 30 w Krakowie.',
  ]);
  masked([
    ['Godziny otwarcia:\nApteka przy Tadeusza Kościuszki 12 w Tarnowie jest czynna.', `Godziny otwarcia:\nApteka przy ${N} 12 w Tarnowie jest czynna.`],
    // pułapki: obiekt w poprzednim wierszu nie zdejmuje adresu osoby
    ['Apteka\nJan Nowak zam. przy Tadeusza Kościuszki 12 w Tarnowie.', `Apteka\n${N} zam. przy ${A} w ${C}.`],
    ['Pismo.\nMieszkanie przy Tadeusza Kościuszki 12 w Tarnowie.', `Pismo.\nMieszkanie przy ${A} w ${C}.`],
  ]);
  keep(['Godziny otwarcia:\nApteka przy Tadeusza Kościuszki 12 w Tarnowie jest czynna.'].map((t) => t.replace('Apteka przy Tadeusza Kościuszki 12', 'APTEKA PRZY TADEUSZA KOŚCIUSZKI 12')));
});
test('dom3-fix3: WERSALIKI — tytuł utworu z numerem nie jest adresem ani osobą', () => {
  keep([
    'TRENY JANA KOCHANOWSKIEGO 19',
    'TREN JANA KOCHANOWSKIEGO 7',
    'DZIADY ADAMA MICKIEWICZA 3 W REŻYSERII',
    'BALLADY ADAMA MICKIEWICZA 5 I 6',
    'FRASZKI JANA KOCHANOWSKIEGO 12 W OPRACOWANIU',
    'TRENY JANA KOCHANOWSKIEGO 19 W WYDANIU Z 1580',
  ]);
  // pułapki: dokument osoby i lokal dalej maskują
  masked([
    ['NAJEMCA LOKALU ADAMA MICKIEWICZA 30/2.', `NAJEMCA LOKALU ${N} 30/2.`],
    ['MIESZKANIE PRZY ADAMA MICKIEWICZA 5 W LUBNIU', `MIESZKANIE PRZY ${A} W LUBNIU`],
  ]);
});
test('dom3-fix3: „Jana Pawła" i „Piotra Pawła" w dopełniaczu bez roli to osoba, poza patronem i papieżem', () => {
  masked([
    ['Żona Jana Pawła zeznała.', `Żona ${N} zeznała.`],
    ['Brat Jana Pawła mieszka w Lublinie.', `Brat ${N} mieszka w ${C}.`],
    ['Syn Jana Pawła ma 5 lat.', `Syn ${N} ma 5 lat.`],
    ['Mieszkanie Jana Pawła zostało zajęte.', `Mieszkanie ${N} zostało zajęte.`],
    ['Samochód Jana Pawła marki Opel.', `Samochód ${N} marki Opel.`],
    ['Konto Jana Pawła zablokowano.', `Konto ${N} zablokowano.`],
    ['Oględzin dokonano w obecności Piotra Pawła.', `Oględzin dokonano w obecności ${N}.`],
    ['Oględzin dokonano przy udziale Piotra Pawła.', `Oględzin dokonano przy udziale ${N}.`],
    ['Pouczono Piotra Pawła o prawach.', `Pouczono ${N} o prawach.`],
    ['Wezwano Michała Pawła do stawiennictwa.', `Wezwano ${N} do stawiennictwa.`],
    ['Zgłoszenie od Piotra Pawła, tel. 600 111 222.', `Zgłoszenie od ${N}, tel. [TELEFON].`],
    ['Wizyta Piotra Pawła w urzędzie.', `Wizyta ${N} w urzędzie.`],
    ['Ujawniono Jana Pawła (ur. 12.03.1985)', `Ujawniono ${N} (ur. [DATA-URODZENIA])`],
    ['Zatrzymano Jana Pawła, PESEL 85010312345.', `Zatrzymano ${N}, PESEL [PESEL].`],
    ['Legitymowano Piotra Pawła, zam. ul. Polna 5.', `Legitymowano ${N}, zam. ${A}.`],
    ['Zatrzymano Jana Pawła, ur. 12.03.1985 r.', `Zatrzymano ${N}, ur. [DATA-URODZENIA] r.`],
    ['Zatrzymano Jana Kazimierza, ur. 12.03.1985 r.', `Zatrzymano ${N}, ur. [DATA-URODZENIA] r.`],
  ]);
  masked([['Żona Jana Pawła zeznała. Jan Pawła odmówił.', 'Żona [OSOBA-A] zeznała. [OSOBA-A] odmówił.']], { pseudonyms: true });
  // pułapki: patron, papież, władca i wyliczenie imion zostają
  keep([
    'Szkoła im. Jana Pawła w Krakowie.',
    'Encyklika Jana Pawła o pracy.',
    'Pielgrzymka Jana Pawła do Polski.',
    'Ulica Jana Pawła została wyremontowana.',
    'Plac Jana Pawła zamknięto.',
    'Kościół św. Piotra Pawła w Krakowie.',
    'Za panowania Zygmunta Augusta powstała unia.',
    'Czasy Jana Kazimierza były trudne.',
    'Imieniny Jana i Pawła.',
    'Wizyta Jana Pawła II w Polsce.',
  ]);
});
test('dom3-fix3: telefon komórkowy w nazwie pliku z datą, wersją albo przedrostkiem zdjęcia', () => {
  masked([
    ['Plik: wniosek_2024-05-12_600111222.pdf', 'Plik: wniosek_2024-05-12_[TELEFON].pdf'],
    ['Plik: skan_dowodu_2024_600111222.pdf', 'Plik: skan_dowodu_2024_[TELEFON].pdf'],
    ['Załącznik: zdjecie_20240512_600111222.jpg', 'Załącznik: zdjecie_20240512_[TELEFON].jpg'],
    ['Plik: WhatsApp_600111222.jpg', 'Plik: WhatsApp_[TELEFON].jpg'],
    ['Plik: umowa_v2_600111222.pdf', 'Plik: umowa_v2_[TELEFON].pdf'],
    ['Plik: IMG_600111222.jpg', 'Plik: IMG_[TELEFON].jpg'],
  ]);
  // pułapki: kod wersalikami, numer bez prefiksu komórkowego, człon z kodem
  keep(['Plik: ZAM_600111222.pdf', 'Plik: FV_2024_600111222.pdf', 'Plik: faktura_2024_123456789.pdf', 'Klucz: abc_X1_600111222', 'Nr zamówienia ZAM_2024_600111222']);
});
test('dom4-fix1: formularz z TAB-em z kilkoma wierszami — wiersz etykieta⇥wartość to formularz, nie nagłówek', () => {
  masked([
    ['Imię\tAdam\tNazwisko\tNowak\nTelefon\t600111222\tE-mail\ta@b.pl', `Imię\t${N}\tNazwisko\t${N}\nTelefon\t[TELEFON]\tE-mail\t[EMAIL]`],
    ['Imię\tAdam\tNazwisko\tNowak\nPESEL\t44051401359\tTelefon\t600111222', `Imię\t${N}\tNazwisko\t${N}\nPESEL\t[PESEL]\tTelefon\t[TELEFON]`],
    ['Adres\tul. Długa 5\tMiasto\tKraków\nImię\tAdam\tNazwisko\tNowak', `Adres\t${A}\tMiasto\tKraków\nImię\t${N}\tNazwisko\t${N}`],
    ['Imię ojca:\tPiotr\tData ur.\t03.04.1980\nMiejsce ur.\tKraków\tPESEL\t80040312345', `Imię ojca:\t${N}\tData ur.\t[DATA-URODZENIA]\nMiejsce ur.\tKraków\tPESEL\t[PESEL]`],
    ['Drugie imię\tPiotr\tNazwisko rodowe\tPawła\nTelefon\t600111222\tE-mail\ta@b.pl', `Drugie imię\t${N}\tNazwisko rodowe\t${N}\nTelefon\t[TELEFON]\tE-mail\t[EMAIL]`],
    ['Pacjent\tJan\tNazwisko\tKowal\nOddział\tWewnętrzny\tSala\t4', `Pacjent\t${N}\tNazwisko\t${N}\nOddział\tWewnętrzny\tSala\t4`],
    ['Ojciec\tJan\tMatka\tEwa\nAdres\tRadom\tTelefon\t600111222', `Ojciec\t${N}\tMatka\t${N}\nAdres\tRadom\tTelefon\t[TELEFON]`],
    ['Imię ojca\tHenryk\tImię matki\tDanuta', `Imię ojca\t${N}\tImię matki\t${N}`],
    ['Nazwisko\tMarek\tStanowisko\tkierowca', `Nazwisko\t${N}\tStanowisko\tkierowca`],
    ['Nazwisko\tJana\tDział\tkadry', `Nazwisko\t${N}\tDział\tkadry`],
    ['Imię i nazwisko\tJan Pawła\tFunkcja\tświadek', `Imię i nazwisko\t${N}\tFunkcja\tświadek`],
  ]);
  // pułapki: nagłówek tabeli z samych nazw kolumn (także z wierszem danych pod spodem)
  keep(['Imię\tSzkoła\tNazwisko\tPrzedmiot', 'Imię\tWiek\tNazwisko\tMiasto\nJan\t40\tKowalski\tRadom'.split('\n')[0]]);
  masked([['Imię\tNazwisko\tDział\nJan\tKowalski\tKadry', `Imię\tNazwisko\tDział\n${N}\t${N}\tKadry`]]);
});
test('dom4-fix1: tryb pseudonimów — imię w osobnej komórce dostaje pseudonim osoby z komórki nazwiska', () => {
  const P = { pseudonyms: true };
  masked(
    [
      ['Imię\tTomasz\tNazwisko\tWróblewski', 'Imię\t[OSOBA-A]\tNazwisko\t[OSOBA-A]'],
      ['Pacjent\tJan\tNazwisko\tKowal', 'Pacjent\t[OSOBA-A]\tNazwisko\t[OSOBA-A]'],
      ['Nr\tNazwisko\tImię\tObecności\n1\tAdamczyk\tJulia\t76', 'Nr\tNazwisko\tImię\tObecności\n1\t[OSOBA-A]\t[OSOBA-A]\t76'],
      ['Nazwisko\tImię\tPESEL\nNowak\tAnna\t44051401359\nLis\tJan\t44051401359', 'Nazwisko\tImię\tPESEL\n[OSOBA-A]\t[OSOBA-A]\t[PESEL]\n[OSOBA-B]\t[OSOBA-B]\t[PESEL]'],
    ],
    P,
  );
  // pułapka: dwa nazwiska w wierszu — imię zostaje z ogólną etykietą
  masked([['Imię\tJan\tNazwisko\tNowak\tNazwisko\tLis', 'Imię\t[IMIĘ I NAZWISKO]\tNazwisko\t[OSOBA-A]\tNazwisko\t[OSOBA-B]']], P);
});
test('dom4-fix1: imię i nazwisko-homograf imienia w celowniku i narzędniku to osoba; wyliczenie nie skleja pseudonimów', () => {
  masked([
    ['Odpis pozwu doręczyć pozwanemu Tomaszowi Markowi.', `Odpis pozwu doręczyć pozwanemu ${N}.`],
    ['umowa z Tomaszem Markiem', `umowa z ${N}`],
    ['Pismo przekazano Janowi Pawłowi.', `Pismo przekazano ${N}.`],
    ['Wezwanie doręczono Krzysztofowi Pawle.', `Wezwanie doręczono ${N}.`],
    ['Doręczyć Annie Kowalskiej i Tomaszowi Markowi.', `Doręczyć ${N} i ${N}.`],
    ['Umowa pomiędzy Janem Markiem a Anną Nowak.', `Umowa pomiędzy ${N} a ${N}.`],
  ]);
  masked(
    [
      ['Sąd przesłuchał Piotra Pawła i Annę Nowak.', 'Sąd przesłuchał [OSOBA-A] i [OSOBA-B].'],
      ['Doręczono Piotrowi Markowi i Annie Nowak.', 'Doręczono [OSOBA-A] i [OSOBA-B].'],
      ['umowa z Tomaszem Markiem i Anną Nowak', 'umowa z [OSOBA-A] i [OSOBA-B]'],
      ['Sąd przesłuchał Piotra Pawła i Tomasza Lisa.', 'Sąd przesłuchał [OSOBA-A] i [OSOBA-B].'],
      // wspólne nazwisko małżonków dalej łączy
      ['Anna i Jan Kowalscy wnoszą.', '[OSOBA-A] i [OSOBA-A] wnoszą.'],
    ],
    { pseudonyms: true },
  );
  // pułapki: papież z liczbą rzymską, patron, dwa imiona
  keep(['Dziękujemy Janowi Pawłowi II za pontyfikat.', 'Spotkanie z Janem Pawłem II.', 'Imieniny Jana i Pawła.', 'Kościół pw. Piotra i Pawła', 'Z Anną Marią rozmawiałem.']);
});
test('dom4-fix1: WERSALIKI — osoba przed ulicą z patronem i numerem, „NA ROGU"; ulica nigdy jawna', () => {
  masked([
    ['JAN NOWAK ADAMA MICKIEWICZA 30 KRAKÓW', `${N} ${A} KRAKÓW`],
    ['PRZELEW OD: STEFAN GÓRSKI JÓZEFA PIŁSUDSKIEGO 101 ŁÓDŹ TYTUŁ: ZWROT', `PRZELEW OD: ${N} ${A} ŁÓDŹ TYTUŁ: ZWROT`],
    ['PRZELEW DO: HENRYK NOWICKI MARII KONOPNICKIEJ 1 LUBLIN TYTUŁ: FV 12/2025', `PRZELEW DO: ${N} ${A} LUBLIN TYTUŁ: FV 12/2025`],
    ['JAN NOWAK\tADAMA MICKIEWICZA 30 KRAKÓW', `${N}\t${A} KRAKÓW`],
    ['JAN NOWAK ADAMA MICKIEWICZA 30 ZGŁOSIŁ AWARIĘ.', `${N} ${A} ZGŁOSIŁ AWARIĘ.`],
    ['NA ROGU ADAMA MICKIEWICZA 30', `NA ROGU ${A}`],
    ['NA ROGU ADAMA MICKIEWICZA 7A/11', `NA ROGU ${A}`],
  ]);
  // pułapki: obiekt przy ulicy i tytuł utworu zostają
  keep(['APTEKA PRZY TADEUSZA KOŚCIUSZKI 12', 'TRENY JANA KOCHANOWSKIEGO 19']);
});
test('dom4-fix1: bez nadmaskowania — obiekt z patronem WERSALIKAMI, godzina, procent, rok, wymiar, bibliografia, parametr URL', () => {
  keep([
    'AULA JANA KOCHANOWSKIEGO 3',
    'SALA ADAMA MICKIEWICZA 12',
    'SALA ADAMA MICKIEWICZA 10:00',
    'LIST ADAMA MICKIEWICZA DO JOACHIMA LELEWELA',
    'MECZ O PUCHAR JANA NOWAKA 3:1',
    'PROGRAM: WYKŁAD O TWÓRCZOŚCI ADAMA MICKIEWICZA 10:00 – AULA',
    'WYSTAWA ADAMA MICKIEWICZA 30%',
    'BIOGRAFIA ADAMA MICKIEWICZA 3/2025',
    'Rondo Adama Mickiewicza 3/2025',
    'SPOTKANIE: RONDO ADAMA MICKIEWICZA 10:00',
    'Nauczanie Jana Pawła II 4, Kraków 2005.',
    'https://sklep.pl/p?kategoria=Anna_Karenina',
    'https://sklep.pl/p?kolekcja=Maja_Summer',
    'https://sklep.pl/p?produkt=Maria_Plus',
    'https://pl.wikipedia.org/wiki?title=Jan_Matejko',
  ]);
  masked([
    ['Wzrost Jana Nowaka 1 m 80 cm.', `Wzrost ${N} 1 m 80 cm.`],
    ['Poezje Adama Mickiewicza 2, Warszawa 1955.', `Poezje ${N} 2, Warszawa 1955.`],
    ['Pielgrzymka,Jana Pawła II 2 Kraków,1979', `Pielgrzymka,${N} II 2 Kraków,1979`],
    // pułapki: dokument osoby, lokal „m", osoba w parametrze URL dalej maskowane
    ['DEKLARACJA JANA NOWAKA', `DEKLARACJA ${N}`],
    ['Lokator Adama Mickiewicza 30 m 2 zalega.', `Lokator ${A} zalega.`],
    ['Profil: facebook.com/profile.php?ref=Anna_Nowak', 'Profil: facebook.com/profile.php?ref=[IMIĘ I NAZWISKO]'],
  ]);
});
test('dom4-fix1: pułapki — skrzyżowanie w prozie prasowej, nazwisko „Wakat" w tabeli pseudonimów', () => {
  keep(['Na rogu Tadeusza Kościuszki 12 i Romualda Traugutta 3 powstanie rondo.']);
  masked([['Imię;Nazwisko\nAnna;Wakat', 'Imię;Nazwisko\n[IMIĘ I NAZWISKO];Wakat']], { pseudonyms: true });
});
test('dom4-fix2: formularz z TAB-em — pseudonim nazwiska wiersza tylko dla tej samej osoby', () => {
  const ps = { pseudonyms: true };
  masked(
    [
      // rola tuż przed „Nazwisko" to ta sama osoba; dalsza rola (opiekunka, świadek) to inna osoba
      ['Uczeń\tKacper\tNazwisko\tLis\tOpiekunka\tEwa', `Uczeń\t[OSOBA-A]\tNazwisko\t[OSOBA-A]\tOpiekunka\t${N}`],
      [
        'Pacjent:\tJan\tNazwisko:\tKowal\tOpiekun:\tAnna\tTelefon:\t600100200',
        `Pacjent:\t[OSOBA-A]\tNazwisko:\t[OSOBA-A]\tOpiekun:\t${N}\tTelefon:\t[TELEFON]`,
      ],
      ['Imię\tJan\tNazwisko\tNowak\tŚwiadek\tPaweł', `Imię\t[OSOBA-A]\tNazwisko\t[OSOBA-A]\tŚwiadek\t${N}`],
      // kolumny „Imię matki", „Imię ojca" to inne osoby niż syn z kolumny „Nazwisko"
      [
        'Nazwisko\tImię\tImię matki\tImię ojca\nKowalski\tJan\tAnna\tPiotr',
        `Nazwisko\tImię\tImię matki\tImię ojca\n[OSOBA-A]\t[OSOBA-A]\t${N}\t${N}`,
      ],
    ],
    ps,
  );
  // pułapka: imię w kolumnie „Imię" dalej dostaje pseudonim osoby z wiersza
  masked([['Nazwisko\tImię\nAdamczyk\tJulia', 'Nazwisko\tImię\n[OSOBA-A]\t[OSOBA-A]']], ps);
});
test('dom4-fix2: formularz z TAB-em — role ze zgłoszeń szkód i pism komorniczych, para dwóch imion', () => {
  for (const ps of [false, true]) {
    const P = ps ? '[OSOBA-A]' : N;
    masked(
      [
        ['Kierujący\tPaweł\tNazwisko\tNowak', `Kierujący\t${P}\tNazwisko\t${P}`],
        ['Najemca\tAnna\tNazwisko\tWójcik', `Najemca\t${P}\tNazwisko\t${P}`],
        ['Poszkodowany\tMarek\tNazwisko\tLis', `Poszkodowany\t${P}\tNazwisko\t${P}`],
        ['Dłużnik\tTomasz\tNazwisko\tKowal', `Dłużnik\t${P}\tNazwisko\t${P}`],
        ['Sprawca\tAdam\tNazwisko\tNowak', `Sprawca\t${P}\tNazwisko\t${P}`],
        ['Uczestnik:\tMarek Paweł\tAdres:\tul. Polna 8, Radom', `Uczestnik:\t${P}\tAdres:\t[ADRES], [MIEJSCOWOŚĆ]`],
        ['Wnioskodawca:\tPaweł Marek\tTelefon:\t600111222', `Wnioskodawca:\t${P}\tTelefon:\t[TELEFON]`],
      ],
      { pseudonyms: ps },
    );
  }
  masked([
    ['Świadek\tJan\tZastępca\tMarek', `Świadek\t${N}\tZastępca\t${N}`],
    ['Wnioskodawca\tJan\tUczestnik\tPiotr', `Wnioskodawca\t${N}\tUczestnik\t${N}`],
    ['Kierownik\tJan\tZastępca\tMarek Nowak', `Kierownik\t${N}\tZastępca\t${N}`],
    ['Imię\tJan\tNazwisko\tNowak\nŚwiadek\tAnna\tZastępca\tEwa', `Imię\t${N}\tNazwisko\t${N}\nŚwiadek\t${N}\tZastępca\t${N}`],
    ['Kierownik\tJan\tTelefon\t600111222', `Kierownik\t${N}\tTelefon\t[TELEFON]`],
  ]);
  // pułapki: rola małą literą to wartość pola, rola bez imienia za nią nie jest osobą
  keep(['Funkcja\tzastępca\tDział\tkadry', 'Zastępca\tdyrektora\tPokój\t12']);
});
test('formularz z TAB-em: rola strony jako etykieta i rola jako wartość kolumny', () => {
  for (const ps of [false, true]) {
    const P = ps ? '[OSOBA-A]' : N;
    masked(
      [
        // rola spoza listy przed imieniem i etykietą nazwiska: o roli przesądza układ wiersza
        ['Powód:\tJan\tNazwisko:\tNowak', `Powód:\t${P}\tNazwisko:\t${P}`],
        ['Powód\tJan\tNazwisko\tNowak', `Powód\t${P}\tNazwisko\t${P}`],
        ['Oskarżony:\tJan\tNazwisko:\tNowak', `Oskarżony:\t${P}\tNazwisko:\t${P}`],
        ['Kupujący\tJan\tNazwisko\tKowal', `Kupujący\t${P}\tNazwisko\t${P}`],
        ['Powód: Jan\tNazwisko: Nowak', `Powód: ${P}\tNazwisko: ${P}`],
        ['Oskarżona:\tAnna\tNazwisko:\tLis\tPESEL:\t44051401359', `Oskarżona:\t${P}\tNazwisko:\t${P}\tPESEL:\t[PESEL]`],
        // nazwa kolumny roli, a za nią rola wielką literą jako wartość
        ['Rola\tPoszkodowany\tImię\tEwa\tNazwisko\tLis', `Rola\tPoszkodowany\tImię\t${P}\tNazwisko\t${P}`],
        ['Rola\tDłużnik\tImię\tJan\tNazwisko\tKowal', `Rola\tDłużnik\tImię\t${P}\tNazwisko\t${P}`],
        ['Status\tPoszkodowany\tImię\tJan\tNazwisko\tLis', `Status\tPoszkodowany\tImię\t${P}\tNazwisko\t${P}`],
        ['Funkcja\tŚwiadek\tImię\tJan\tNazwisko\tLis', `Funkcja\tŚwiadek\tImię\t${P}\tNazwisko\t${P}`],
        ['Rola:\tPoszkodowany\tImię:\tEwa\tNazwisko:\tLis', `Rola:\tPoszkodowany\tImię:\t${P}\tNazwisko:\t${P}`],
      ],
      { pseudonyms: ps },
    );
  }
  masked([
    [
      'Sprzedający\tMarek\tNazwisko\tLis\tKupujący\tEwa\tNazwisko\tKot',
      `Sprzedający\t${N}\tNazwisko\t${N}\tKupujący\t${N}\tNazwisko\t${N}`,
    ],
  ]);
  // pułapki: wartość-rola, etykiety i wpisy zastępcze zostają; nazwa kolumny („Miasto”, „Oddział”) nie jest rolą
  keep([
    'Rola\tPoszkodowany',
    'Rola\tŚwiadek\tData\t12.03.2024',
    'Status\tDłużnik\tKwota\t1200 zł',
    'Rola\tPoszkodowany\tImię\tbrak\tNazwisko\tnie dotyczy',
    'Funkcja\tKierownik\tImię\t—\tNazwisko\t—',
    'Imię\tSzkoła\tNazwisko\tPrzedmiot',
  ]);
  masked([
    ['Miasto\tMarta\tNazwisko\tLis', `Miasto\tMarta\tNazwisko\t${N}`],
    ['Oddział: Róża\tNazwisko: Lis', `Oddział: Róża\tNazwisko: ${N}`],
  ]);
  // dwa imiona, wersaliki i nazwisko rodowe w tym samym układzie „Rola⇥Imię⇥Nazwisko⇥Wartość”
  for (const ps of [false, true]) {
    const P = ps ? '[OSOBA-A]' : N;
    masked(
      [
        ['Powód\tJan Adam\tNazwisko\tNowak', `Powód\t${P}\tNazwisko\t${P}`],
        ['Powód:\tJan Adam\tNazwisko:\tNowak', `Powód:\t${P}\tNazwisko:\t${P}`],
        ['Powód: Jan Adam\tNazwisko: Nowak', `Powód: ${P}\tNazwisko: ${P}`],
        ['Pozwany\tJAN\tNazwisko\tNOWAK', `Pozwany\t${P}\tNazwisko\t${P}`],
        ['POWÓD\tJan\tNAZWISKO\tNowak', `POWÓD\t${P}\tNAZWISKO\t${P}`],
      ],
      { pseudonyms: ps },
    );
  }
  masked([['Powód\tJan\tNazwisko rodowe\tNowak', `Powód\t${N}\tNazwisko rodowe\t${N}`]]);
  // pułapka (regresja poprawki): patron szkoły i nazwa nadana czyimś imieniem to nie rola strony,
  // wiersz zostaje jak przed poprawką
  keep([
    'Patron\tFryderyk\tNazwisko\tChopin',
    'Nazwa szkoły\tSzkoła Podstawowa nr 3\nPatron\tFryderyk\tNazwisko\tChopin',
    'Patron\tTadeusz\tNazwisko\tKościuszko',
    'Patron\tMaria\tNazwisko\tSkłodowska-Curie',
    'Patron\tJan\tNazwisko\tPaweł II',
    'Stypendium\tJan\tNazwisko\tPaweł',
  ]);
});
test('formularz z TAB-em: pewny rdzeń osoby i dalsze pary spoza słownika etykiet', () => {
  for (const ps of [false, true]) {
    const P = ps ? '[OSOBA-A]' : N;
    masked(
      [
        // rdzeń „Imię⇥X⇥Nazwisko⇥Y” albo „Rola⇥X⇥Nazwisko⇥Y” ustala naprzemienność, dalsze etykiety bywają spoza listy
        ['Imię\tEwa\tNazwisko\tLis\tStan zdrowia\tdobry', `Imię\t${P}\tNazwisko\t${P}\tStan zdrowia\tdobry`],
        ['Rola\tPoszkodowany\tImię\tEwa\tNazwisko\tLis\tObrażenia\tbrak', `Rola\tPoszkodowany\tImię\t${P}\tNazwisko\t${P}\tObrażenia\tbrak`],
        ['Kupujący\tJan\tNazwisko\tKowal\tUdział\t1/2', `Kupujący\t${P}\tNazwisko\t${P}\tUdział\t1/2`],
        ['Powód\tJan\tNazwisko\tNowak\tStan cywilny\tżonaty', `Powód\t${P}\tNazwisko\t${P}\tStan cywilny\tżonaty`],
        [
          'Rola\tŚwiadek\tImię\tJan\tNazwisko\tNowak\tData przesłuchania\t12.03.2024',
          `Rola\tŚwiadek\tImię\t${P}\tNazwisko\t${P}\tData przesłuchania\t12.03.2024`,
        ],
        ['Lekarz\tJan\tNazwisko\tNowak\tSpecjalizacja\tKardiologia', `Lekarz\t${P}\tNazwisko\t${P}\tSpecjalizacja\tKardiologia`],
        ['Nazwisko\tLis\tImię\tEwa\tUwagi\tbrak', `Nazwisko\t${P}\tImię\t${P}\tUwagi\tbrak`],
        // nazwa kolumny roli spoza słownika, a za nią rola jako wartość
        ['Strona\tPowód\tImię\tAdam\tNazwisko\tBąk', `Strona\tPowód\tImię\t${P}\tNazwisko\t${P}`],
        ['Kategoria\tPokrzywdzony\tImię\tEwa\tNazwisko\tLis', `Kategoria\tPokrzywdzony\tImię\t${P}\tNazwisko\t${P}`],
        ['Rola w sprawie\tPoszkodowany\tImię\tEwa\tNazwisko\tLis', `Rola w sprawie\tPoszkodowany\tImię\t${P}\tNazwisko\t${P}`],
        ['Występuje jako\tŚwiadek\tImię\tEwa\tNazwisko\tLis', `Występuje jako\tŚwiadek\tImię\t${P}\tNazwisko\t${P}`],
        ['Typ\tOskarżony\tImię\tJan\tNazwisko\tNowak', `Typ\tOskarżony\tImię\t${P}\tNazwisko\t${P}`],
        // imię rzeczownikowe tuż przed komórką nazwiska to imię osoby
        ['Pełnomocnik\tRóża\tNazwisko\tNowak', `Pełnomocnik\t${P}\tNazwisko\t${P}`],
        ['Wnioskodawczyni\tMaja\tNazwisko\tLis', `Wnioskodawczyni\t${P}\tNazwisko\t${P}`],
      ],
      { pseudonyms: ps },
    );
  }
  // imię z komórki formularza rozlewa się na prozę tego pisma
  masked([
    ['Imię\tJan\tNazwisko\tNowak\nW dniu 5 maja Jan złożył pozew.', `Imię\t${N}\tNazwisko\t${N}\nW dniu 5 maja ${N} złożył pozew.`],
  ]);
  masked(
    [
      [
        'Pozwany\tAdam\tNazwisko\tKowal\nPowód\tJan\tNazwisko\tNowak\nW dniu 5 maja Jan złożył pozew, a Adam odpowiedział.',
        'Pozwany\t[OSOBA-A]\tNazwisko\t[OSOBA-A]\nPowód\t[OSOBA-B]\tNazwisko\t[OSOBA-B]\nW dniu 5 maja [OSOBA-B] złożył pozew, a [OSOBA-A] odpowiedział.',
      ],
    ],
    { pseudonyms: true },
  );
  // pułapki: bez rdzenia osoby wiersz zostaje jak był; imię rzeczownikowe bez komórki nazwiska za nim jawne
  keep([
    'Imię\tSzkoła\tNazwisko\tPrzedmiot\tKlasa\t3b',
    'Patron\tFryderyk\tNazwisko\tChopin\tRok nadania\t1990',
    'Rola\tŚwiadek\tData\t12.03.2024\tSala\t4',
  ]);
  masked([
    ['Pełnomocnik\tRóża\tTelefon\t600100200', 'Pełnomocnik\tRóża\tTelefon\t[TELEFON]'],
    ['Miasto\tMarta\tNazwisko\tLis\tUwagi\tbrak', `Miasto\tMarta\tNazwisko\t${N}\tUwagi\tbrak`],
  ]);
});
test('dom4-fix2: wyliczenie osób — wspólne nazwisko w liczbie mnogiej, kobiece nazwisko-homograf', () => {
  masked([
    ['Sąd wezwał Annę Marię i Jana Kowalskich.', `Sąd wezwał ${N} i ${N}.`],
    ['Pełnomocnik Marii Anny i Jana Wiśniewskich', `Pełnomocnik ${N} i ${N}`],
    ['Darowizna na rzecz Zofii Marii i Tadeusza Wójcików', `Darowizna na rzecz ${N} i ${N}`],
    ['Doręczyć Annie Marii i Janowi Kowalskim', `Doręczyć ${N} i ${N}`],
    ['z Anną Marią i Janem Kowalskimi', `z ${N} i ${N}`],
    ['Akt notarialny z udziałem Krystyny Ewy i Stanisława Mazurów', `Akt notarialny z udziałem ${N} i ${N}`],
    ['Ugoda zawarta z Anną Marek i Tomaszem Pawłem.', `Ugoda zawarta z ${N} i ${N}.`],
  ]);
  masked([['Sąd wezwał Annę Marię i Jana Kowalskich.', 'Sąd wezwał [OSOBA-A] i [OSOBA-A].']], { pseudonyms: true });
  // pułapki: dwie osoby nie sklejają się w jeden pseudonim, dwa imiona bez nazwiska zostają
  masked([['Ugoda zawarta z Anną Marek i Tomaszem Pawłem.', 'Ugoda zawarta z [OSOBA-A] i [OSOBA-B].']], { pseudonyms: true });
  masked([['Ugoda z Tomaszem Markiem i Janem Kowalskim.', 'Ugoda z [OSOBA-A] i [OSOBA-B].']], { pseudonyms: true });
  keep(['Z Anną Marek pojechał do Krakowa.']);
});
test('wyliczenie: imiona pierwszej osoby w przypadku drugiej osoby przed jej nazwiskiem (regresja v0.46.24)', () => {
  masked([
    // dwa imiona pierwszej osoby uzgodnione w przypadku z drugą osobą, nazwisko w liczbie pojedynczej
    ['Przyznano Piotrowi Janowi i Annie Nowak dodatek.', `Przyznano ${N} i ${N} dodatek.`],
    ['Przyznano Piotrowi Janowi oraz Annie Nowak dodatek.', `Przyznano ${N} oraz ${N} dodatek.`],
    ['Przyznano Annie Marii i Tomaszowi Nowakowi zasiłek.', `Przyznano ${N} i ${N} zasiłek.`],
    ['Z Anną Marią i Tomaszem Nowakiem.', `Z ${N} i ${N}.`],
    ['Doręczono Annie Marii oraz Janowi Kowalskiemu.', `Doręczono ${N} oraz ${N}.`],
    // wspólne nazwisko w liczbie mnogiej: celownik, narzędnik, dopełniacz, mianownik
    ['Doręczono Barbarze Annie i Zbigniewowi Pawlakom.', `Doręczono ${N} i ${N}.`],
    ['Rozmawiano z Barbarą Anną i Zbigniewem Pawlakami.', `Rozmawiano z ${N} i ${N}.`],
    ['dla Jana Pawła i Marka Nowaków', `dla ${N} i ${N}`],
    ['Wezwano Jana i Marka Nowaków.', `Wezwano ${N} i ${N}.`],
    ['Doręczono Barbarze Annie i Zbigniewowi Pawlakom oraz Janowi Nowakowi.', `Doręczono ${N} i ${N} oraz ${N}.`],
    // wcześniejsze człony wyliczenia przez przecinek przed wspólnym nazwiskiem
    ['Wezwano Annę, Piotra i Marka Kowalskich.', `Wezwano ${N}, ${N} i ${N}.`],
    ['Obecni byli: Anna, Piotr i Marek Kowalscy.', `Obecni byli: ${N}, ${N} i ${N}.`],
    ['Zawiadomiono Annę Marię, Piotra i Jana Kowalskich.', `Zawiadomiono ${N}, ${N} i ${N}.`],
    ['Spadkobiercy: Annie, Piotrowi i Janowi Kowalskim.', `Spadkobiercy: ${N}, ${N} i ${N}.`],
  ]);
  // wspólne nazwisko to jedna rodzina, nazwisko w liczbie pojedynczej nie jest wspólne
  masked([['Doręczono Barbarze Annie i Zbigniewowi Pawlakom.', 'Doręczono [OSOBA-A] i [OSOBA-A].']], { pseudonyms: true });
  masked([['Przyznano Piotrowi Janowi i Annie Nowak dodatek.', 'Przyznano [OSOBA-A] i [OSOBA-B] dodatek.']], { pseudonyms: true });
  masked([['Widziano Piotra Pawła i Annę Nowak.', 'Widziano [OSOBA-A] i [OSOBA-B].']], { pseudonyms: true });
  // pułapki: bez nazwiska za wyliczeniem, papież, święci, patron, człon spoza wyliczenia
  keep([
    'Dziękuję Piotrowi Janowi i Annie za pomoc.',
    'Dziękujemy Piotrowi i Pawłowi za pomoc.',
    'Przyznano Janowi Pawłowi II order.',
    'Kościół św. Piotra i Pawła w Krakowie.',
  ]);
  masked([
    ['Kraków, Anna i Jan Kowalscy.', `Kraków, ${N} i ${N}.`],
    ['Liceum im. Jana Pawła i Marka Nowaków.', `Liceum im. Jana Pawła i ${N}.`],
    ['Szkoła im. Jana Pawła II i Marka Nowaka.', `Szkoła im. Jana Pawła II i ${N}.`],
  ]);
  expect(redactPII('Kościół pw. Piotra i Pawła Apostołów.').redacted).toMatch(/^Kościół pw\. Piotra i /);
  // Kontrola adwersarialna: człon przed przecinkiem w mianowniku za nazwą obiektu to część nazwy,
  // a święci na początku całego wyliczenia wyłączają rozszerzenie przez przecinki.
  masked([
    ['Hotel Wiktoria, Anna i Jan Kowalscy zapraszają.', `Hotel Wiktoria, ${N} i ${N} zapraszają.`],
    ['Wnioskodawcy: Pensjonat Róża, Anna i Jan Kowalscy.', `Wnioskodawcy: Pensjonat Róża, ${N} i ${N}.`],
    ['Pensjonat Anna Maria, Anna i Jan Kowalscy.', `Pensjonat Anna Maria, ${N} i ${N}.`],
    ['Zaprosili Annę, Piotra i Marka Kowalskich.', `Zaprosili ${N}, ${N} i ${N}.`],
  ]);
  for (const t of [
    'Kościół pw. Świętych Wojciecha, Stanisława, Piotra i Pawła Apostołów.',
    'Kościół pw. Wszystkich Świętych, Stanisława, Piotra i Pawła Apostołów.',
  ]) {
    expect(redactPII(t).redacted).toContain(', Stanisława, ');
  }
});
test('wyliczenie: druga osoba z dwoma imionami, spójnik w nowym wierszu, imię-słowo, duchowny (kontrola adwersarialna)', () => {
  masked([
    // druga osoba z dwoma imionami przed wspólnym nazwiskiem
    ['Wezwano Piotra Pawła i Marię Magdalenę Kowalskich.', `Wezwano ${N} i ${N}.`],
    ['Złożyli Piotr Paweł i Maria Magdalena Nowakowie.', `Złożyli ${N} i ${N}.`],
    ['Przyznano Piotrowi Janowi i Annie Marii Nowakom.', `Przyznano ${N} i ${N}.`],
    ['Zgłoszenie Edyty Anny i Tomasza Michała Nowaków', `Zgłoszenie ${N} i ${N}`],
    // nazwisko w liczbie pojedynczej: obie osoby z dwoma imionami w tym samym przypadku
    ['Zgłoszenie Edyty Anny i Tomasza Michała Nowak', `Zgłoszenie ${N} i ${N}`],
    // spójnik na początku następnego wiersza
    ['Przyznano Piotrowi Janowi\ni Annie Nowak dodatek.', `Przyznano ${N}\ni ${N} dodatek.`],
    // forma imienia, która jest też słowem, jako pierwszy człon przed wspólnym nazwiskiem
    ['Decyzję doręczono dla Marka i Anny Nowaków.', `Decyzję doręczono dla ${N} i ${N}.`],
    ['Zasiłek przyznano Ani i Janowi Nowakom.', `Zasiłek przyznano ${N} i ${N}.`],
    ['Przyznano Agacie, Ani i Markowi Nowakom', `Przyznano ${N}, ${N} i ${N}`],
    // duchowny to osoba w piśmie, nie patron
    ['ks. Jana Pawła i Marka Nowaków', `ks. ${N} i ${N}`],
    // „św.” bez kontekstu sakralnego to w protokole skrót „świadek”
    ['Przesłuchano św. Jana i Annę Nowaków.', `Przesłuchano św. ${N} i ${N}.`],
  ]);
  masked([['Złożyli Piotr Paweł i Maria Magdalena Nowakowie.', 'Złożyli [OSOBA-A] i [OSOBA-A].']], { pseudonyms: true });
  masked([['Zgłoszenie Edyty Anny i Tomasza Michała Nowak', 'Zgłoszenie [OSOBA-A] i [OSOBA-B]']], { pseudonyms: true });
  // pułapki: święci pod jednym wezwaniem, patron i ulica bez zmian
  keep(['Parafia pw. św. Piotra i Pawła Apostołów w Nowym Sączu.', 'Parafia pod wezwaniem Piotra i Pawła Apostołów.']);
  masked([
    ['Szkoła im. Jana Pawła i Marii Magdaleny Nowaków', `Szkoła im. Jana Pawła i ${N}`],
    ['ul. Jana Pawła i Anny Marii Nowak', `ul. Jana Pawła i ${N}`],
    ['Marka Polska i Anna Nowak', `Marka Polska i ${N}`],
  ]);
});
test('dom4-fix2: ogłoszenie WERSALIKAMI — osoba za rzeczownikiem grafiku i za salą z numerem', () => {
  masked([
    ['W PONIEDZIAŁEK URLOP JANA NOWAKA', `W PONIEDZIAŁEK URLOP ${N}`],
    ['DZIŚ DYŻUR ANNY KOWALSKIEJ', `DZIŚ DYŻUR ${N}`],
    ['W SOBOTĘ ZASTĘPSTWO ANNY KOWALSKIEJ', `W SOBOTĘ ZASTĘPSTWO ${N}`],
    ['W PIĄTEK GABINET ANNY KOWALSKIEJ NIECZYNNY', `W PIĄTEK GABINET ${N} NIECZYNNY`],
    ['W ZASTĘPSTWIE DYŻUR ANNY KOWALSKIEJ', `W ZASTĘPSTWIE DYŻUR ${N}`],
    ['W SOBOTĘ KIOSK JANA NOWAKA 12 KRAKÓW', `W SOBOTĘ KIOSK ${N} 12 KRAKÓW`],
    ['NA ROGU STOI KIOSK JANA NOWAKA 5 DNI W TYGODNIU', `NA ROGU STOI KIOSK ${N} 5 DNI W TYGODNIU`],
    ['W SOBOTĘ SALA JANA NOWAKA 12 KRAKÓW', `W SOBOTĘ SALA ${N} 12 KRAKÓW`],
    ['ZEBRANIE W SOBOTĘ: SALA JANA NOWAKA 12', `ZEBRANIE W SOBOTĘ: SALA ${N} 12`],
  ]);
  masked([
    ['SALA JANA NOWAKA 12 KRAKÓW', `SALA ${N} 12 KRAKÓW`],
    ['WNIOSEK O URLOP ANNY KOWALSKIEJ', `WNIOSEK O URLOP ${N}`],
  ]);
  // pułapki: postać historyczna, papież, wynik meczu i sama nazwa obiektu z numerem zostają
  keep([
    'SALA ADAMA MICKIEWICZA 12',
    'W SOBOTĘ SALA ADAMA MICKIEWICZA 12',
    'AULA JANA KOCHANOWSKIEGO 3',
    'AULA JANA PAWŁA II 3',
    'MECZ O PUCHAR JANA NOWAKA 3:1',
    'UNIWERSYTET ADAMA MICKIEWICZA',
    'SALA ADAMA NOWAKA 12',
    'SALA JANA NOWAKA 12 W SZKOLE',
    'NAGRODA ADAMA NOWAKA 12',
    'STADION KAZIMIERZA GÓRSKIEGO 15 TYS. MIEJSC',
  ]);
});
test('regresje v0.46.24: patron WERSALIKAMI przy pomieszczeniu i dwa imiona w różnych przypadkach', () => {
  // Gabinet, kiosk, stoisko i warsztat przed parą wersalikami to miejsce pracy osoby, także gdy
  // nazwisko jest nazwiskiem postaci historycznej: lekarz albo właściciel kiosku może nosić nazwisko
  // „Kochanowski”. Izba pamięci („GABINET JÓZEFA PIŁSUDSKIEGO W BELWEDERZE”) zostaje zakryta (świadomie).
  masked([
    ['W PIĄTEK GABINET ANNY KOWALSKIEJ NIECZYNNY', `W PIĄTEK GABINET ${N} NIECZYNNY`],
    ['GABINET JANA NOWAKA W KRAKOWIE', `GABINET ${N} W KRAKOWIE`],
    ['DZIŚ DYŻUR JÓZEFA PIŁSUDSKIEGO', `DZIŚ DYŻUR ${N}`],
    ['W PONIEDZIAŁEK GABINET PIOTRA KOCHANOWSKIEGO NIECZYNNY.', `W PONIEDZIAŁEK GABINET ${N} NIECZYNNY.`],
    [
      'Notatka: w GABINECIE ADAMA MICKIEWICZA (lekarz rodzinny) przeprowadzono kontrolę sanepidu.',
      `Notatka: w GABINECIE ${N} (lekarz rodzinny) przeprowadzono kontrolę sanepidu.`,
    ],
    ['GABINET TOMASZA ŻEROMSKIEGO – STOMATOLOGIA, przyjęcia od 8:00.', `GABINET ${N} – STOMATOLOGIA, przyjęcia od 8:00.`],
  ]);
  // Imię w przypadku zależnym przed imieniem w mianowniku, a za spójnikiem imię w mianowniku
  // i czasownik w liczbie mnogiej: wyliczeniem są dwa imiona w mianowniku, nie ma tu nazwiska.
  keep([
    'Annie Paweł i Ola kupili kwiaty',
    'Ewie Paweł i Kasia kupili kwiaty.',
    'Annie Marek oraz Jan kupili kwiaty.',
  ]);
  masked([
    // wyliczenie w tym samym przypadku: nazwisko-homograf imienia
    ['Ugoda zawarta z Anną Marek i Tomaszem Pawłem.', `Ugoda zawarta z ${N} i ${N}.`],
    // osoba nazwana w piśmie w mianowniku, przed i po wyliczeniu
    ['Anna Paweł mieszka obok. Wczoraj Annie Paweł i Ola kupili kwiaty.', `${N} mieszka obok. Wczoraj ${N} i Ola kupili kwiaty.`],
    ['Annie Paweł i Ola kupili kwiaty. Anna Paweł podziękowała.', `${N} i Ola kupili kwiaty. ${N} podziękowała.`],
    // dwa imiona jednej osoby obok nazwiska
    ['Anna Maria Kowalska przyszła.', `${N} przyszła.`],
    ['Jan Paweł Nowak przyszedł.', `${N} przyszedł.`],
    // bez czasownika w liczbie mnogiej za imieniem w mianowniku albo z osobą z nazwiskiem w wyliczeniu
    // mianownik bywa niedbałością pisma: para zostaje osobą
    ['Annie Paweł i Ola Nowak kupili kwiaty.', `${N} i ${N} kupili kwiaty.`],
    ['Dorocie Marek i Ola Nowak przekazano klucze do lokalu.', `${N} i ${N} przekazano klucze do lokalu.`],
    [
      'Rozmawiałem z Ewą Marek i Kasia też była. Wniosek Ewy Marek rozpatrzono pozytywnie.',
      `Rozmawiałem z ${N} i Kasia też była. Wniosek ${N} rozpatrzono pozytywnie.`,
    ],
    [
      'Przekazano Joannie Marek i Ola, a następnie Jan Marek podpisał protokół.',
      `Przekazano ${N} i Ola, a następnie ${N} podpisał protokół.`,
    ],
    ['Z Martą Michał i Ola, PESEL 85010112345, zawarto umowę.', `Z ${N} i Ola, PESEL [PESEL], zawarto umowę.`],
  ]);
  // Pierwsza para zostaje osobą także wtedy, gdy ta sama osoba stoi w innym miejscu pisma w innym
  // przypadku albo w szyku odwróconym, oraz gdy za spójnikiem stoi osoba z nazwiskiem. Sprawdzana
  // tylko pierwsza para: dalsze wystąpienia to osobna sprawa (także w wersji sprzed poprawki).
  for (const t of [
    'Annie Paweł i Ola kupili kwiaty. Wniosek Anny Paweł rozpatrzono.',
    'Annie Paweł i Ola kupili kwiaty. Wnioskodawca: Paweł Anna.',
    'Annie Paweł i Ola Paweł przekazano lokal.',
    'Upoważnienie wydano Annie Paweł i Ola Paweł, córce.',
  ]) {
    expect(redactPII(t).redacted, t).not.toContain('Annie');
  }
  // Ta sama osoba nazwana w innym miejscu pisma, którego nie widać już w bieżącym tekście albo
  // zapisanego inaczej: pole formularza zakryte wcześniejszym przebiegiem, nazwisko wersalikami
  // (także w szyku odwróconym z przecinkiem) i inicjał tego imienia przed nazwiskiem. Para zostaje osobą.
  for (const [t, pair] of [
    ['Imię i nazwisko: Anna Paweł\nAnnie Paweł i Ola kupili kwiaty.', 'Annie Paweł'],
    ['Imię i nazwisko: Ewa Michał\nZ Ewą Michał i Kasia rozmawiali o szkole.', 'Ewą Michał'],
    ['Imię i nazwisko: Barbara Adam\nZ Barbarą Adam i Ola spotkali się w szkole.', 'Barbarą Adam'],
    ['Imię i nazwisko: Joanna Mateusz\nJoannie Mateusz i Ola dali paczkę.', 'Joannie Mateusz'],
    ['Ewie Marek i Jan przekazali dokumenty.\nEwa MAREK', 'Ewie Marek'],
    ['Ewie Marek i Jan przekazali dokumenty.\nMAREK Ewa, PESEL 85010112345', 'Ewie Marek'],
    ['Joannie Mateusz i Ola dali paczkę.\nJOANNA MATEUSZ', 'Joannie Mateusz'],
    ['Annie Paweł i Ola kupili kwiaty.\nWnioskodawczyni: PAWEŁ, Anna', 'Annie Paweł'],
    ['Annie Paweł i Ola kupili kwiaty.\nPodpisała: A. Paweł', 'Annie Paweł'],
    ['Joannie Mateusz i Ola dali paczkę.\nWnioskodawczyni: J. Mateusz', 'Joannie Mateusz'],
    ['Oświadczam, że Annie Paweł i Ola kupili kwiaty.\nA. Paweł', 'Annie Paweł'],
  ]) {
    expect(redactPII(t).redacted, t).not.toContain(pair);
  }
  masked([
    ['Imię i nazwisko: Anna Paweł\nAnnie Paweł i Ola kupili kwiaty.', `Imię i nazwisko: ${N}\n${N} i Ola kupili kwiaty.`],
    ['Annie Paweł i Ola kupili kwiaty.\nPodpisała: A. Paweł', `${N} i Ola kupili kwiaty.\nPodpisała: ${N}`],
    ['Ewie Marek i Jan przekazali dokumenty.\nEwa MAREK', `${N} i Jan przekazali dokumenty.\n${N}`],
  ]);
  // samo imię-homograf w dalszym wyliczeniu imion nie jest śladem tej osoby
  keep(['Annie Paweł i Ola kupili kwiaty.\nOla i Paweł podpisali.']);
  // „Imię NAZWISKO” to zwykły zapis osoby w pismach urzędowych: bez znaku jawności zostaje zakryte
  masked([['Janusz KORCZAK prowadził sierociniec.', `${N} prowadził sierociniec.`]]);
});

test('options.masks — maska z cudzysłowem, backslashem i nową linią nie psuje JSON', () => {
  const masks = { IMIE: 'a"b\c', PESEL: 'x\ny\tz' } as const;
  const input = '{"opis":"Jan Kowalski, PESEL 44051401359","pesel":44051401359}';
  const out = redactPII(input, { masks }).redacted;
  expect(() => JSON.parse(out)).not.toThrow();
  expect(JSON.parse(out)).toEqual({ opis: `${masks.IMIE}, PESEL ${masks.PESEL}`, pesel: masks.PESEL });
});

test('PESEL po etykiecie z literówką zmieniającą długość (10 albo 12 cyfr) pod maską', () => {
  const masked: [string, string][] = [
    ['PESEL: 8909150266', 'PESEL: [PESEL]'],
    ['PESEL 890915026670', 'PESEL [PESEL]'],
    ['Wnioskodawczyni (PESEL 8909150266), urodzona w 1989 r.', 'Wnioskodawczyni (PESEL [PESEL]), urodzona w 1989 r.'],
    ['PESEL pacjenta: 890915026670, oddział', 'PESEL pacjenta: [PESEL], oddział'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted).toBe(want);
  // 11 cyfr ze złą sumą po etykiecie dalej pod maską (bez zmian)
  expect(redactPII('PESEL: 89091502660').redacted).toBe('PESEL: [PESEL]');
  const keep = [
    // bez etykiety nic się nie zmienia: fałszywy PESEL jako numer polisy
    'nr polisy ubezpieczeniowej kontraktu 08650158616',
    'Numer zamówienia 8909150266 z dnia 3 maja',
    'PESEL Kwota 1234567890',
    'PESEL\n1234567890',
    // etykieta innego pola między PESEL a numerem
    'PESEL tel. 6012223334',
    // 13 cyfr to już nie literówka PESEL
    'PESEL: 1234567890123',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  // nagłówek tabeli: PESEL nad inną kolumną liczbową. 10 cyfr w kolumnie PESEL bez etykiety przy
  // numerze zostaje; imię w tabeli z kolumną PESEL to osoba, także bez wiersza „---”.
  expect(redactPII('Imię | PESEL | Kwota\nJan | 8909150266 | 100').redacted).toBe('Imię | PESEL | Kwota\n[IMIĘ I NAZWISKO] | 8909150266 | 100');
  // NIP stojący zaraz po pustym polu PESEL dostaje znacznik NIP, nie PESEL
  expect(redactPII('PESEL:\nNIP: 5260250274').redacted).toBe('PESEL:\nNIP: [NIP]');
  expect(redactPII('PESEL brak NIP 5260250274').redacted).toBe('PESEL brak NIP [NIP]');
  expect(redactPII('PESEL: NIP 1234567890').redacted).toBe('PESEL: NIP [NIP]');
});

test('PESEL z literówką długości: koniec zdania, obce słowa, twarda spacja, określenia osoby, JSON/XML i całe numery', () => {
  const N = ' ';
  const masked: [string, string][] = [
    // twarda spacja z tekstu .docx
    [`PESEL:${N}8909150266`, `PESEL:${N}[PESEL]`],
    // określenie osoby wielką literą (formularze medyczne i ZUS)
    ['PESEL Pacjenta: 8909150266', 'PESEL Pacjenta: [PESEL]'],
    ['PESEL PACJENTA: 890915026670', 'PESEL PACJENTA: [PESEL]'],
    ['PESEL Ubezpieczonego 8909150266', 'PESEL Ubezpieczonego [PESEL]'],
    // klucz JSON i znacznik XML
    ['"pesel": "8909150266"', '"pesel": "[PESEL]"'],
    ['{"pesel":"890915026670"}', '{"pesel":"[PESEL]"}'],
    ['<pesel>8909150266</pesel>', '<pesel>[PESEL]</pesel>'],
    // 11 cyfr z odstępem albo łącznikiem przed ostatnią cyfrą: maska na całym numerze, nie na 10 cyfrach
    ['PESEL 8909150266 6', 'PESEL [PESEL]'],
    ['PESEL: 8909150266-6', 'PESEL: [PESEL]'],
    ['PESEL: 8909150266  6', 'PESEL: [PESEL]'],
    ['PESEL 8909150266\t6', 'PESEL [PESEL]'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted).toBe(want);
  const keep = [
    // kropka ze spacją kończy zdanie: liczba na początku następnego to inny numer
    'Klient podał PESEL. 2024000123 – nr zgłoszenia w systemie.',
    'Weryfikacja PESEL zakończona. 1234567890 to numer zgłoszenia',
    'Zgłoszenie dotyczy błędnego PESEL. 2024000123',
    // słowo spoza listy określeń osoby zmienia sens
    'W systemie PESEL zgłoszenie 2024100123 zamknięto.',
    'PESEL dotyczy polisy 1234567890',
    'PESEL oraz numer sprawy 2024000123',
    'PESEL lub numer dokumentu 1234567890',
    'PESEL zmieniony decyzją nr 2024000123',
    'PESEL zweryfikowano 1700000000 (znacznik czasu)',
    'Błędny PESEL kwota 1234567890 zł',
    'PESEL nr rej. 1234567890',
    // łącznik sklejony z etykietą to kod rekordu
    'Kod: PESEL-1234567890',
    // dalsza grupa cyfr: inny identyfikator, bez maski na fragmencie
    'PESEL: 1234567890-12',
    'PESEL: 8909150266/2020',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
});

test('PESEL z literówką długości po „Nr PESEL” i „Lp. PESEL”, bez maski na numerze sprawy po nazwie rejestru', () => {
  const masked: [string, string][] = [
    ['Nr PESEL: 8909150266', 'Nr PESEL: [PESEL]'],
    ['Nr PESEL 890915026670', 'Nr PESEL [PESEL]'],
    ['nr PESEL ojca: 8909150266', 'nr PESEL ojca: [PESEL]'],
    ['Wnioskodawca (nr PESEL: 8909150266) wnosi o', 'Wnioskodawca (nr PESEL: [PESEL]) wnosi o'],
    ['Pacjent Jan, nr PESEL 8909150266.', 'Pacjent Jan, nr PESEL [PESEL].'],
    ['Lp. PESEL: 8909150266', 'Lp. PESEL: [PESEL]'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted).toBe(want);
  const keep = [
    // „nr” należy do wniosku, zapytania albo zgłoszenia: liczba to numer sprawy
    'Wniosek o nadanie numeru PESEL nr 2024000123 został przekazany do Wydziału Spraw Obywatelskich.',
    'Zapytanie do bazy PESEL nr 2026111301 zrealizowano.',
    'Zgłoszenie aktualizacji danych w PESEL nr 1000234567 z dnia 3.11.2026.',
    'w rejestrze PESEL nr 2024000123',
    // odwołanie do przepisu albo rejestru tuż przed etykietą dalej blokuje
    'art. PESEL 1234567890',
    'rejestru PESEL 1234567890',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
});

test('PESEL nr: reguła literówki długości nie działa po „PESEL nr”, pełny PESEL dalej pod maską', () => {
  const N = ' ';
  // „PESEL nr X”: PESEL to nazwa rejestru, X to numer wniosku, sprawy albo korekty
  const keep = [
    'Wniosek dotyczący PESEL nr 2024000123 rozpatrzono pozytywnie.',
    'Pismo ws. PESEL nr 2024000123 przekazano do wydziału.',
    'Korekta PESEL nr 1000234567 z dnia 3.11.2026.',
    'pesel nr 8909150266',
    `PESEL nr${N}8909150266`,
    'PESEL Nr 8909150266',
    'PESEL nr. 8909150266',
    'PESEL nr: 890915026670',
    'PESEL numer 8909150266',
    'PESEL ojca nr 8909150266',
    'Osoba o PESEL nr 8909150266',
    // świadomie: rzadki szyk „Numer PESEL nr” też zostaje jawny
    'Numer PESEL nr 8909150266',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  const masked: [string, string][] = [
    // etykieta „nr PESEL” i sama etykieta „PESEL” dalej działają
    ['Nr PESEL: 8909150266', 'Nr PESEL: [PESEL]'],
    ['nr PESEL 890915026670', 'nr PESEL [PESEL]'],
    ['PESEL: 8909150266', 'PESEL: [PESEL]'],
    ['PESEL ojca: 8909150266', 'PESEL ojca: [PESEL]'],
    // pełne 11 cyfr po „PESEL nr” jak dotąd: z poprawną sumą i z literówką w cyfrze
    ['PESEL nr 44051401359', 'PESEL nr [PESEL]'],
    ['PESEL nr 89091502660', 'PESEL nr [PESEL]'],
    ['Wniosek dotyczący PESEL nr 44051401359', 'Wniosek dotyczący PESEL nr [PESEL]'],
    // świadomie: silna etykieta tuż przed numerem, nawet w przykładzie
    ['np. PESEL 1234567890 ma o jedną za mało', 'np. PESEL [PESEL] ma o jedną za mało'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted).toBe(want);
});

test('PESEL nr: numery spraw, zgłoszeń i raportów w rejestrze PESEL zostają jawne', () => {
  const keep = [
    'Zgłoszenie PESEL nr 2024000123 przyjęto.',
    'Sprawa PESEL nr 2026111301 zakończona.',
    'Dot.: PESEL nr 2024100123',
    'W sprawie PESEL nr 202400012345 proszę o informację.',
    'Odpowiedź na zapytanie PESEL nr 1000234567.',
    'Rejestr PESEL nr 2024000123/2026',
    'Decyzja PESEL Nr 2024000123 z dnia 1.02.2026',
    'Aktualizacja PESEL numer 2024000123 w toku.',
    'Zlecenie PESEL nr. 2024000123',
    'PESEL nr: 2024000123 (numer wniosku)',
    'Moduł PESEL nr 2 wersja 1234567890',
    'Usterka systemu PESEL nr 2024000123 zgłoszona do helpdesku.',
    'Zapytanie nr 2024000123 do rejestru PESEL',
    'PESEL nr zgłoszenia 2024000123',
    'Raport PESEL nr 202611130001 wygenerowano.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
});

test('inicjały osoby po kotwicy odpowiedzialności w liście zadań i stopce notatki', () => {
  const P = MASK.IMIE;
  // Gołe wersaliki to inicjały tylko wtedy, gdy w piśmie jest zamaskowana osoba o tych inicjałach.
  const U = 'Uczestnicy: Anna Sadowska, Magdalena Kamińska, Katarzyna Kot, Lena Sowa-Kowal.\n';
  const UM = `Uczestnicy: ${P}, ${P}, ${P}, ${P}.\n`;
  const masked: [string, string][] = [
    [`${U}1. Harmonogram odbioru do 5 dni roboczych (odp. AS).`, `${UM}1. Harmonogram odbioru do 5 dni roboczych (odp. ${P}).`],
    [`${U}2. Uzupełnienie raportu (odp. MK, kontakt m@coi-test.gov.pl).`, `${UM}2. Uzupełnienie raportu (odp. ${P}, kontakt [EMAIL]).`],
    [`${U}3. Zaproszenie na kolejne spotkanie (odp. KK).`, `${UM}3. Zaproszenie na kolejne spotkanie (odp. ${P}).`],
    [`${U}Wdrożenie (odp. AS, MK)`, `${UM}Wdrożenie (odp. ${P}, ${P})`],
    [`${U}Wdrożenie (odp. AS i KK).`, `${UM}Wdrożenie (odp. ${P} i ${P}).`],
    [`${U}Wdrożenie (odp. LS-K), (odp. LSK)`, `${UM}Wdrożenie (odp. ${P}), (odp. ${P})`],
    [`${U}Sporządził: AS`, `${UM}Sporządził: ${P}`],
    [`${U}oprac. MK`, `${UM}oprac. ${P}`],
    [`${U}Odpowiedzialny: MK.`, `${UM}Odpowiedzialny: ${P}.`],
    [`${U}(odp. ZUS, AS)`, `${UM}(odp. ZUS, ${P})`],
    // szyki z uwag weryfikacji: „(a)”, myślnik, „do”, „dnia”, nawias z rolą, „&”, słowa przed dwukropkiem
    [`${U}Wykonał(a): AS\nSporządził(a): MK`, `${UM}Wykonał(a): ${P}\nSporządził(a): ${P}`],
    [`${U}2. Raport kwartalny – odp. AS – termin 15.12`, `${UM}2. Raport kwartalny – odp. ${P} – termin 15.12`],
    [`${U}3. Umowa z dostawcą, odp. AS do 15.12`, `${UM}3. Umowa z dostawcą, odp. ${P} do 15.12`],
    [`${U}odp. AS (koordynacja), MK (budżet)`, `${UM}odp. ${P} (koordynacja), ${P} (budżet)`],
    [`${U}Sporządziła: AS dnia 12.11.2026`, `${UM}Sporządziła: ${P} dnia 12.11.2026`],
    [`${U}Odpowiedzialny – AS`, `${UM}Odpowiedzialny – ${P}`],
    [`${U}Osoba odpowiedzialna za realizację: AS`, `${UM}Osoba odpowiedzialna za realizację: ${P}`],
    [`${U}Prowadzący: AS\nPrzygotował: MK`, `${UM}Prowadzący: ${P}\nPrzygotował: ${P}`],
    [`${U}Odpowiedzialni: AS & MK`, `${UM}Odpowiedzialni: ${P} & ${P}`],
    // zapis z kropkami ma kształt inicjałów: tuż po kotwicy wystarcza sama kotwica
    ['Wdrożenie (odp. A.S.)', `Wdrożenie (odp. ${P})`],
    ['Sporządziła: A.S.\nData: 3.11.2026', `Sporządziła: ${P}\nData: 3.11.2026`],
    ['1. Raport kwartalny (odp. A.S)', `1. Raport kwartalny (odp. ${P})`],
    ['Sporządził: A.S, 12.11.2026', `Sporządził: ${P}, 12.11.2026`],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted).toBe(want);
  // pseudonimy: inicjały dostają etykietę osoby z pisma, „A.S.” i „AS” to ta sama osoba
  expect(
    redactPII('Uczestnicy: Anna Sadowska, Marek Kot.\n1. Termin (odp. AS).\n2. Raport (odp. MK).\n3. Druga (odp. A.S.)', { pseudonyms: true }).redacted,
  ).toBe('Uczestnicy: [OSOBA-A], [OSOBA-B].\n1. Termin (odp. [OSOBA-A]).\n2. Raport (odp. [OSOBA-B]).\n3. Druga (odp. [OSOBA-A])');
  // odmiana tego samego nazwiska w piśmie to nadal jedna osoba
  expect(
    redactPII('Uczestnicy: Magdalena Kamińska, Jan Lis.\nTesty wykonał zespół Magdaleny Kamińskiej.\n1. Raport (odp. MK).', { pseudonyms: true }).redacted,
  ).toBe('Uczestnicy: [OSOBA-A], [OSOBA-B].\nTesty wykonał zespół [OSOBA-A].\n1. Raport (odp. [OSOBA-A]).');
  const keep = [
    // gołe wersaliki bez osoby o tych inicjałach w piśmie
    'Sporządził: AS',
    'Wdrożenie (odp. AS, MK)',
    'Wykonał(a): AS',
    // odpowiedzi w ankiecie, wyjaśnieniach SWZ i listach kontrolnych
    'Pytanie 3: Czy Zamawiający dopuszcza dostawę w dwóch partiach? Odp. TAK.',
    'Pytanie 4: Czy wymagane jest wadium? Odp.: NIE',
    'Ankieta, pyt. 7 (odp. TAK), pyt. 8 (odp. NIE).',
    'Wykonał: TAK',
    'Sprawdził: TAK\nSprawdził: NOK\nSprawdził: DKJ\nZatwierdził: DG\nZatwierdziła: GK',
    // badania w dokumentacji medycznej („wyk.” = wykonano)
    'Wyk. EKG.\nBadania wyk.: CRP, OB\nW dniu przyjęcia wyk. RTG, USG.',
    // instytucje i firmy jako źródło albo wykonawca
    'Źródło: opr. PWN.\nŹródło: oprac. PIE,\nTabela 2. Wskaźniki zatrudnienia (oprac. KE)',
    'Zatwierdził: MZ\nOpracował: RCL\nWykonał: ZDM\nWykonał: PZD\nWykonał: ABB\nOpracował: BDO',
    'Kontrola: wyk. MPO, odbiór (odp. ZGM).\n- przegląd umów (odp. MF)',
    // skróty instytucji, działów i ról po kotwicy
    'Zadanie (odp. ZUS).',
    'Zadanie (odp. IT)',
    'Szkolenie (odp. HR).',
    'Przegląd (odp. BHP)',
    'Audyt (wyk. NASK)',
    'Dane (opr. GUS).',
    // rzymskie liczby i kody
    'etap (odp. II)',
    'część (odp. IV).',
    'pozycja odp. AS12',
    'próbka wyk. AB-123',
    // bez kotwicy albo bez końca wpisu
    'w odp. na pismo AS',
    'Sporządził AS dnia 3 listopada',
    'Projekt zatwierdził RIO.',
    'kontakt: BOK',
    'Zgodnie z art. 148 KK.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  // skróty i odpowiedzi zostają także wtedy, gdy w piśmie są osoby
  const keepWithPersons: [string, string][] = [
    [`${U}Odp. TAK. Wyk. EKG. oprac. PWN. Sprawdził: NOK. (odp. MF)`, `${UM}Odp. TAK. Wyk. EKG. oprac. PWN. Sprawdził: NOK. (odp. MF)`],
    [`${U}Badania wyk.: CRP, OB, RTG. Zgodnie z art. 148 KK.`, `${UM}Badania wyk.: CRP, OB, RTG. Zgodnie z art. 148 KK.`],
    [`${U}odp. AS, firma XYZ S.A.`, `${UM}odp. ${P}, firma XYZ S.A.`],
  ];
  for (const [t, want] of keepWithPersons) expect(redactPII(t).redacted).toBe(want);
});

test('inicjały po kotwicy: regresje z weryfikacji (firmy, skróty, tytuły, tabela, scalenie z nazwiskiem)', () => {
  const P = MASK.IMIE;
  const keep = [
    // formy prawne firm z kropkami po „Wykonał:” to nie osoba
    'Protokół odbioru robót.\nWykonał: F.H.U. „Budmax” z Tarnowa, zgodnie z umową nr 14/2026.',
    'Wykonał: P.H.U. Remex, ul. Długa',
    'Naprawę dachu wykonał: F.H. Dombud',
    // „brak danych” w liście kontrolnej
    'Lista kontrolna BHP\nGaśnica: sprawdzona\nSprawdził: N.D.\nZatwierdził: B.D.',
    'Wykonał: P.P.H.U. Remex',
    // znane ograniczenie (świadome): gołe inicjały bez pełnego imienia i nazwiska osoby w piśmie
    'Notatka służbowa z 12.11.2026\nZadania:\n1. Raport kwartalny (odp. AS) do 30.11.\n2. Budżet (odp. MK) do 15.12.',
  ];
  for (const t of keep) expect(redactPII(t).redacted).toBe(t);
  const cases: [string, string][] = [
    // proza po przecinku kończy wpis: skrót urzędu albo komórki zostaje mimo zgodności liter z osobą
    [
      'Uczestnicy: Marek Zieliński, Anna Sadowska.\n1. Projekt rozporządzenia (odp. AS, do akceptacji MZ).',
      `Uczestnicy: ${P}, ${P}.\n1. Projekt rozporządzenia (odp. ${P}, do akceptacji MZ).`,
    ],
    ['Obecni: Barbara Pawlak, Anna Sadowska.\nSporządziła: AS, uzgodniono z BP i DK.', `Obecni: ${P}, ${P}.\nSporządziła: ${P}, uzgodniono z BP i DK.`],
    // funkcja i badania zostają także przy osobie o tych inicjałach
    ['Spotkanie z udziałem Daniela Gajewskiego i Anny Sadowskiej.\nZatwierdził: DG', `Spotkanie z udziałem ${P} i ${P}.\nZatwierdził: DG`],
    ['Pacjentka Monika Rogalska, lat 54.\nBadanie wyk. MR, opis w załączeniu.', `Pacjentka ${P}, lat 54.\nBadanie wyk. MR, opis w załączeniu.`],
    ['Pacjent Cezary Tomczak.\nZlecono tomografię, badanie wyk. CT w dniu 3.11.2026.', `Pacjent ${P}.\nZlecono tomografię, badanie wyk. CT w dniu 3.11.2026.`],
    // częste pary inicjałów, które są też skrótami, ustępują osobie z pisma
    [
      'Obecni: Paweł Wróbel, Sylwia Malinowska, Piotr Lewandowski, Robert Pawlak.\nSporządził: PW\nSprawdziła: SM\nZatwierdził: PL\nWykonał: RP',
      `Obecni: ${P}, ${P}, ${P}, ${P}.\nSporządził: ${P}\nSprawdziła: ${P}\nZatwierdził: ${P}\nWykonał: ${P}`,
    ],
    ['Obecni: Karolina Kowalska, Kamil Wójcik.\nSporządziła: KK\nSprawdził: KW', `Obecni: ${P}, ${P}.\nSporządziła: ${P}\nSprawdził: ${P}`],
    [
      'Obecni: Oliwia Kubiak, Natalia Nowak, Szymon Rogalski.\n1. Wniosek (odp. OK)\n2. Umowa (odp. NN)\n3. Raport (odp. SR)',
      `Obecni: ${P}, ${P}, ${P}.\n1. Wniosek (odp. ${P})\n2. Umowa (odp. ${P})\n3. Raport (odp. ${P})`,
    ],
    // „OK” poza „odp.” to status
    ['Obecni: Oliwia Kubiak.\nSprawdził: OK', `Obecni: ${P}.\nSprawdził: OK`],
    // kilka inicjałów z kropkami w jednym wpisie
    ['Zadania:\n1. Raport (odp. A.S., M.K.)', `Zadania:\n1. Raport (odp. ${P}, ${P})`],
    ['Zadania:\n1. Raport (odp. A.S./M.K.)', `Zadania:\n1. Raport (odp. ${P}/${P})`],
    // tytuł między kotwicą a inicjałami
    ['Anna Sadowska, Marek Kowal.\nSporządziła: mgr A.S.\nSprawdził: insp. MK', `${P}, ${P}.\nSporządziła: mgr ${P}\nSprawdził: insp. ${P}`],
    // kolumna „Odp.” w tabeli zadań
    [
      'Uczestnicy: Anna Sadowska, Marek Kowal.\nZadanie | Termin | Odp.\nRaport | 30.11 | AS\nBudżet | 15.12 | MK',
      `Uczestnicy: ${P}, ${P}.\nZadanie | Termin | Odp.\nRaport | 30.11 | ${P}\nBudżet | 15.12 | ${P}`,
    ],
    [
      'Uczestnicy: Anna Sadowska, Marek Kowal.\nZadanie\tTermin\tOdpowiedzialny\nRaport\t30.11\tAS\nBudżet\t15.12\tMK',
      `Uczestnicy: ${P}, ${P}.\nZadanie\tTermin\tOdpowiedzialny\nRaport\t30.11\t${P}\nBudżet\t15.12\t${P}`,
    ],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted).toBe(want);
  // tabela bez osoby w piśmie: gołe skróty w kolumnie zostają
  const tab = 'Zadanie | Odp.\nKonta | IT\nSzkolenie | BHP\nRaport | AS';
  expect(redactPII(tab).redacted).toBe(tab);
  // inicjały przed nazwiskiem to jedna osoba: jedna maska, jedna etykieta pseudonimu
  for (const t of ['Sporządził: A.S. Nowak', 'Sporządziła: J.K. Kowalska\nData: 3.11.2026', '(odp. M.K. Kamińska)', 'Wykonał: A.S. Nowak, 12.11.2026']) {
    const r = redactPII(t);
    expect(r.found).toEqual([{ type: 'IMIE', count: 1 }]);
    const p = redactPII(t, { pseudonyms: true }).redacted;
    expect(p).toContain('[OSOBA-A]');
    expect(p).not.toContain('[OSOBA-B]');
  }
});

test('W4: inicjały pracownika w dekretacji, kolumnie „Prow.” i legendzie skrótów z EZD', () => {
  const P = MASK.IMIE;
  const cases: [string, string][] = [
    // strzałka dekretacji i pola metryki: inicjały osoby z pisma
    [
      'Prowadzący: Marta Kurek, inspektor\nDekretacja: Kierownik Referatu → MK, termin 05.11.2026',
      `Prowadzący: ${P}, inspektor\nDekretacja: Kierownik Referatu → ${P}, termin 05.11.2026`,
    ],
    ['Obecni: Anna Sadowska, Marek Kowal.\ndekretacja: AS → MK', `Obecni: ${P}, ${P}.\ndekretacja: ${P} → ${P}`],
    ['Obecni: Anna Sadowska, Marek Kowal.\nPrzekazano wg właściwości: AS/MK', `Obecni: ${P}, ${P}.\nPrzekazano wg właściwości: ${P}/${P}`],
    ['Dekretacja: Burmistrz → OR -> MK\nSprawę prowadzi: Marek Kowal', `Dekretacja: Burmistrz → OR -> ${P}\nSprawę prowadzi: ${P}`],
    ['Zespół: Jan Nowak.\nDekretowano do: JN, termin 7 dni', `Zespół: ${P}.\nDekretowano do: ${P}, termin 7 dni`],
    // kolumna z nagłówkiem osobowym, w której wszystkie komórki to inicjały osób: znikają także bez
    // osoby w piśmie, odpowiedzi i statusy zostają
    [
      'Lp. | Sprawa | Osoba prowadząca\n1 | wniosek | ES\n2 | skarga | TB\n3 | ankieta | ND',
      `Lp. | Sprawa | Osoba prowadząca\n1 | wniosek | ${P}\n2 | skarga | ${P}\n3 | ankieta | ND`,
    ],
    ['Lp.\tSprawa\tPracownik prowadzący\n1\twniosek\tES\n2\tskarga\tMR', `Lp.\tSprawa\tPracownik prowadzący\n1\twniosek\t${P}\n2\tskarga\t${P}`],
    // gołe „Prowadzący”, „Prow.”, „Referent”: inicjały osoby z pisma
    [
      'Uczestnicy: Ewa Szołtysek, Tomasz Bajer.\nLp. | Sprawa | Prowadzący\n1 | wniosek | ES\n2 | skarga | TB\n3 | ankieta | ND',
      `Uczestnicy: ${P}, ${P}.\nLp. | Sprawa | Prowadzący\n1 | wniosek | ${P}\n2 | skarga | ${P}\n3 | ankieta | ND`,
    ],
    [
      'Zespół: Paweł Sowa, Urszula Miler.\nLp. | Sprawa | Referent\n1 | wniosek | UM\n2 | skarga | PS',
      `Zespół: ${P}, ${P}.\nLp. | Sprawa | Referent\n1 | wniosek | ${P}\n2 | skarga | ${P}`,
    ],
    // pola osobowe: zapis z kropkami wystarcza jak po „odp.”
    ['Referent: A.S.', `Referent: ${P}`],
    ['Sprawę prowadzi: M.K., tel. wew. 21', `Sprawę prowadzi: ${P}, tel. wew. 21`],
    ['Pracownik | Stanowisko\nAS | inspektor\nMK | referent', `Pracownik | Stanowisko\n${P} | inspektor\n${P} | referent`],
    // kolumna dekretacji: inicjały po strzałce przy osobie z pisma, komórka zostaje
    [
      'Uczestnicy: Anna Sadowska, Marek Kowal.\nLp. | Sprawa | Dekretacja\n1 | wniosek | WOŚ → MK\n2 | skarga | Kierownik → AS',
      `Uczestnicy: ${P}, ${P}.\nLp. | Sprawa | Dekretacja\n1 | wniosek | WOŚ → ${P}\n2 | skarga | Kierownik → ${P}`,
    ],
    // legenda skrótów rozwija inicjały w osobę
    [
      'Skróty w kolumnie Prow.: ES – Ewa Szołtysek, TB – Tomasz Bajer (podinspektorzy).',
      `Skróty w kolumnie Prow.: ${P} – ${P}, ${P} – ${P} (podinspektorzy).`,
    ],
    ['MK – Maria Kowalska, inspektor\nSprawę prowadzi: MK', `${P} – ${P}, inspektor\nSprawę prowadzi: ${P}`],
    ['MK = Maria Kowalska', `${P} = ${P}`],
    // dopisek i mówca z dwukropkiem to nie legenda
    ['PS: Paweł Sowa prosi o kontakt.', `PS: ${P} prosi o kontakt.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  keep([
    // komórki, symbole JRWA, kategorie archiwalne i skróty ustaw zostają
    'Dekretacja: Sekretarz → OR → OR.I, wg właściwości: WOŚ/RGK',
    'Dekretacja: Burmistrz → WOŚ → RGK',
    'Dekretacja: Burmistrz → Sekretarz → Kierownik USC',
    'przekazano do załatwienia → BRM, wg właściwości → OR',
    'Zadekretowano na: OŚ',
    'Kategoria A, B5, BE10. Podstawa: KPA, KC, UODO. Komórki: WOŚ, RGK, OR, USC, BRM.',
    'Symbol | Kat. arch. | Ref.\n0012 | A | OR\n2310 | BE10 | KD',
    'Lp. | Sprawa | Dekretacja\n1 | wniosek | WOŚ → MK\n2 | skarga | Kierownik → AS',
    // gołe inicjały po strzałce i polu metryki bez osoby w piśmie (komórka albo osoba: nie wiadomo)
    'dekretacja: AB → CD',
    'Referent: AS',
    // strzałka poza dekretacją
    'Etap I → II → III; Warszawa → Kraków; ZUS → US',
    'Warszawa → Kraków → MK',
    // kolumna „Prow.” w wyciągu bankowym to prowizja
    'Data | Opis | Prow.\n01.11 | przelew | 1,20\n02.11 | wypłata | ND',
    'Prow.: m.in. sprawy USC',
  ]);
});

test('W4: kolumna „Prowadzący” i pola dekretacji z organem albo komórką zostają jawne', () => {
  keep([
    // gołe „Prowadzący”, „Prow.”, „Referent”, „Załatwiający” bez osoby w piśmie: organ albo komórka
    'Lp. | Sprawa | Prow.\n1 | wniosek | ES\n2 | skarga | TB\n3 | ankieta | ND',
    'Lp.\tSprawa\tProwadzący\n1\twniosek\tES\n2\tskarga\tKW',
    'Lp | Rodzaj postępowania | Prowadzący | Sygnatura\n1 | podatkowe | US | 1\n2 | cywilne | SR | 2\n3 | apelacja | SO | 3\n4 | lokalowe | UM | 4\n5 | wieczysta | KW | 5',
    'Lp | Zadanie inwestycyjne | Prowadzący | Kwota\n1 | droga gminna | UG | 10 000 zł\n2 | szkoła | UM | 20 000 zł\n3 | chodnik | ZD | 30 000 zł\n4 | kanalizacja | GK | 40 000 zł',
    'Lp.\tData wpływu\tSprawa\tProwadzący\n1\t03.11.2026\tpozwolenie na budowę\tAB\n2\t04.11.2026\tpodział działki\tGK\n3\t05.11.2026\twycinka drzew\tOŚ\n4\t06.11.2026\trejestracja pojazdu\tKM',
    'Lp | Sprawa | Referent | Termin\n1 | zasiłek | PS | 7 dni\n2 | świadczenie | SP | 14 dni\n3 | dodatek | OPS | 30 dni',
    'Lp | Sprawa | Prowadzący\n1 | dotacja | UE\n2 | wniosek | PL',
    'Lp | Sprawa | Załatwiający\n1 | zajęcie pasa | GK',
    'Lp. | Sprawa | Referent\n1 | wniosek | UM',
    'Lp. | Komórka | Prowadzący\n1 | Wydział Geodezji | GD\n2 | Referat Rolnictwa | RR\n3 | Biuro Rady | BR',
    // nagłówek osobowy, ale w kolumnie stoi skrót instytucji albo symbol komórki z tego pisma
    'Lp | Sprawa | Pracownik\n1 | a | NN\n2 | b | UE\n3 | c | WZ',
    'Wydział Geodezji i Kartografii (GD)\nLp | Sprawa | Pracownik\n1 | mapa | GD\n2 | podział | GD',
    // po dekretacji, przydziale i właściwości stoi komórka albo organ, także z kropkami
    'Przekazano wg właściwości: U.S.C.',
    'Przydzielono do: G.O.K.',
    'Dekretacja: R.O.',
    'Przydzielono dla: W.O.Ś.',
    'Zadekretowano do: G.K., termin 14 dni',
    'Dekretacja: Burmistrz → R.O. → W.O.Ś.',
    // po zapisie z kropkami stoi przepis albo skrót kodeksu
    'Sprawę prowadzi: K.P.A. art. 35',
    'Referent: K.C. § 2',
  ]);
  // symbol komórki stoi w znaku sprawy tej samej tabeli (sam znak sprawy ma własną maskę)
  for (const s of [
    'Znak sprawy\tReferent\tStatus\nOR.1431.1.2026\tOR\tw toku\nGK.6220.2.2026\tGK\tzakończona',
    'Lp. | Znak | Prowadzący\n1 | GK.6220.1.2026 | GK\n2 | OR.1431.2.2026 | OR\n3 | OŚ.6220.3.2026 | OŚ',
    'Lp. | Znak | Osoba prowadząca\n1 | GK.6220.1.2026 | GK\n2 | OR.1431.2.2026 | OR\n3 | OŚ.6220.3.2026 | OŚ',
    'Lp. | Znak | Pracownik prowadzący\n1 | GK.6220.1.2026 | GK\n2 | OR.1431.2.2026 | MK',
  ])
    expect(redactPII(s).redacted, s).not.toContain(MASK.IMIE);
});

test('W4: symbol komórki z pisma wygrywa z osobą o tych samych inicjałach, skrót jednostki w polu metryki zostaje', () => {
  const P = MASK.IMIE;
  // po strzałce i polach dekretacji, przydziału, właściwości oraz w kolumnie tabeli symbol komórki
  // z tego pisma zostaje jawny także przy stronie o tych inicjałach
  const cases: [string, string][] = [
    ['Wnioskodawca: Grzegorz Kowal\nZnak sprawy: GK.6220.1.2026\nDekretacja: Burmistrz → GK', 'Dekretacja: Burmistrz → GK'],
    ['Strona: Oskar Śliwa. Znak: OŚ.6131.4.2026\nDekretacja: Wójt → OŚ', 'Dekretacja: Wójt → OŚ'],
    ['Znak: RG.7021.1.2026, Robert Gil\nPrzydzielono do: RG', 'Przydzielono do: RG'],
    ['Znak: BR.0003.1.2026, Radny Bartosz Ryba\nwg właściwości: BR', 'wg właściwości: BR'],
    ['Znak: OR.1431.2.2026, Olga Rak\nReferent | Sprawa\nOR | dostęp do informacji', '\nOR | dostęp do informacji'],
    ['Znak: KD.1110.1.2026, Karolina Dąb\nProwadzący | Termin\nKD | 14 dni', '\nKD | 14 dni'],
    ['Wydział Geodezji (GD), Pan Gustaw Dyl\nRef. | Kwota\nGD | 100', '\nGD | 100'],
    ['Pracownik | Sprawa\nGK | GK.6220.1.2026\nMK | wniosek\nUczestnicy: Grzegorz Kowal', '\nGK |'],
    // legenda: inicjały po słowie komórki i symbol z pisma to nie skrót osoby
    ['Znak: GK.6831.2.2026\nKierownik Referatu GK – Grzegorz Kowalski', 'Kierownik Referatu GK – '],
    ['Kierownik Wydziału OR – Olga Rak', 'Kierownik Wydziału OR – '],
    ['Znak: GK.6220.1.2026\nGK – Grzegorz Kowalski', 'GK – '],
  ];
  for (const [t, part] of cases) {
    const r = redactPII(t).redacted;
    expect(r, t).toContain(part);
    expect(r, t).toContain(P);
  }
  // osoba bez symbolu komórki w piśmie dalej znika po strzałce, w kolumnie i w legendzie
  for (const [t, want] of [
    ['Znak: GK.6220.1.2026, Marek Kowal\nDekretacja: Burmistrz → GK → MK', `Znak: [ZNAK-SPRAWY], ${P}\nDekretacja: Burmistrz → GK → ${P}`],
    ['Znak: OR.1431.2.2026, Olga Rak, Marek Kowal\nReferent | Sprawa\nMK | wniosek', `Znak: [ZNAK-SPRAWY], ${P}, ${P}\nReferent | Sprawa\n${P} | wniosek`],
    ['Kierownik Referatu → MK – Marek Kowal', `Kierownik Referatu → ${P} – ${P}`],
    ['Znak: GK.6220.1.2026\nMK – Maria Kowalska', `Znak: [ZNAK-SPRAWY]\n${P} – ${P}`],
  ] as [string, string][])
    expect(redactPII(t).redacted, t).toBe(want);
  // pola „Sprawę prowadzi:”, „Referent:”: trzy litery z kropkami przed miejscowością, nawiasem
  // z rozwinięciem albo na końcu pola to skrót jednostki
  keep([
    'Sprawę prowadzi: Z.G.K. w Pucku',
    'Sprawę prowadzi: P.Z.D. w Kartuzach',
    'Referent: W.Z.D. (Wojewódzki Zarząd Dróg)',
    'Sprawę prowadzi: Z.G.K.',
    'Sprawę prowadzi: Z.G.K.\nTermin: 30 dni',
    'Osoba prowadząca: M.O.P.S. w Lęborku',
  ]);
  for (const [t, want] of [
    ['Sprawę prowadzi: A.S., tel. wew. 21', `Sprawę prowadzi: ${P}, tel. wew. 21`],
    ['Referent: J.K. w Pucku', `Referent: ${P} w Pucku`],
    ['Sprawę prowadzi: J.K.', `Sprawę prowadzi: ${P}`],
    ['Uczestnik: Anna Sadowska-Kowal\nSprawę prowadzi: A.S.K. w Pucku', `Uczestnik: ${P}\nSprawę prowadzi: ${P} w Pucku`],
  ] as [string, string][])
    expect(redactPII(t).redacted, t).toBe(want);
});

test('tytuł urzędu w formie zależnej po „Panem/Panu” i „Niebieska Karta” to nie osoby', () => {
  keep([
    'Zgodnie z ustaleniami z Panem Ministrem termin nie może zostać przesunięty.',
    'Spotkanie z Panem Wojewodą odbyło się w piątek.',
    'Dziękuję Panu Dyrektorowi i Panu Prezesowi za pomoc.',
    'Rozmawiałam z Panem Rektorem, z Panem Kanclerzem i z Panią Dziekan.',
    'Sprawę omówiono z Panem Starostą, Panem Burmistrzem i Panem Komendantem.',
    'Wniosek trafi do Pana Premiera, a kopia do Pana Marszałka.',
    'Wypełniono formularz Niebieska Karta – A, a po nim kolejne Niebieskie Karty.',
    'W ramach Niebieskiej karty zespół spotkał się dwa razy.',
  ]);
  masked([
    // procedura wszczęta wobec rodziny to dana szczególna (nie osoba)
    ['W domu dochodziło do awantur, w związku z czym wszczęto procedurę Niebieskiej Karty.', `W domu dochodziło do awantur, w związku z czym ${S}.`],
    // karta założona wobec rodziny to też zdarzenie, także z nazwą przed czasownikiem; nazwa nie idzie pod maskę osoby
    ['Niebieska Karta została założona w 2024 r.', `${S} w 2024 r.`],
  ]);
  masked([
    // nazwisko za tytułem dalej idzie pod maskę, tytuł zostaje
    ['Zgodnie z ustaleniami z Panem Ministrem Kowalskim termin zostaje.', `Zgodnie z ustaleniami z Panem Ministrem ${N} termin zostaje.`],
    ['Dziękuję Panu Dyrektorowi Nowakowi.', `Dziękuję Panu Dyrektorowi ${N}.`],
    ['z Panem Starostą Nowakiem', `z Panem Starostą ${N}`],
    ['z Panią Sędzią Gzowską', `z Panią Sędzią ${N}`],
    ['Pan Minister Kowalski przyszedł.', `Pan Minister ${N} przyszedł.`],
    // przymiotnik bez „Karty” po nim to nazwisko po kotwicy
    ['Pani Niebieska przyszła na rozprawę.', `Pani ${N} przyszła na rozprawę.`],
    ['Anna Niebieska wniosła pozew.', `${N} wniosła pozew.`],
  ]);
});

test('tytuł urzędu w odmianie: wersaliki, przymiotnik urzędu, brakujące formy i „Niebieska Karta” w każdym przypadku', () => {
  keep([
    // przymiotnik albo drugi człon urzędu w formie zależnej (jak w mianowniku „Pan Wojewoda Mazowiecki”)
    'Rozmowa z Panem Wojewodą Mazowieckim.',
    'Rozmowa z Panem Komendantem Miejskim.',
    'Rozmowa z Panem Komendantem Głównym Policji.',
    'Rozmowa z Panem Prokuratorem Rejonowym.',
    'Rozmowa z Panem Kuratorem Sądowym.',
    'Rozmowa z Panem Inspektorem Nadzoru.',
    'Rozmowa z Panem Prezydentem Elektem.',
    'Pismo przekazano Panu Wojewodzie Lubelskiemu.',
    'Pismo przekazano Panu Sędziemu Sprawozdawcy.',
    'Pismo przekazano Pani Sędzi Referendarz.',
    'Z PANEM WOJEWODĄ MAZOWIECKIM ustalono termin.',
    // formy zależne funkcji, wice- i formy żeńskie
    'Pismo przekazano Panu Komornikowi.',
    'Pismo przekazano Panu Notariuszowi.',
    'Pismo przekazano Panu Biegłemu.',
    'Rozmowa z Panem Komornikiem, z Panem Notariuszem i z Panem Adwokatem.',
    'Rozmowa z Panem Radcą, z Panem Skarbnikiem i z Panem Pełnomocnikiem.',
    'Rozmowa z Panem Biegłym.',
    'Rozmowa z Panem Wicewojewodą, z Panem Wicestarostą i z Panem Wiceburmistrzem.',
    'Rozmowa z Panią Dyrektorką i z Panią Kierowniczką.',
    // wołacz
    'Szanowna Pani Sędzio,\nw odpowiedzi na zarządzenie z dnia 3 marca 2024 r.',
    // „Niebieska Karta”: miejscownik „Karcie”, cudzysłów, podział wiersza, początek zdania, wersaliki
    'Informacje zawarte w Niebieskiej Karcie są poufne.',
    'Zdarzenie opisano w Niebieskiej Karcie z maja.',
    'W „Niebieskiej Karcie” zapisano przebieg zdarzenia.',
    // wszczęcie procedury i założenie karty to dana szczególna (nie osoba)
    ['wszczęto procedurę Niebieskiej\nKarty', S],
    ['Założono Niebieską Kartę.', `${S}.`],
    ['Wszczęto Niebieską Kartę.', `${S}.`],
    ['Sporządzono Niebieską Kartę – A.', `${S}.`],
    'NIEBIESKA KARTA – A',
  ]);
  masked([
    // wersaliki: rola zostaje, nazwisko pod maską (przed poprawką zdanie wychodziło jawne)
    ['Z PANEM MINISTREM KOWALSKIM ustalono termin.', `Z PANEM MINISTREM ${N} ustalono termin.`],
    ['Z PANEM PREZESEM NOWAKIEM ustalono termin.', `Z PANEM PREZESEM ${N} ustalono termin.`],
    ['PANU DYREKTOROWI KOWALSKIEMU przekazano pismo.', `PANU DYREKTOROWI ${N} przekazano pismo.`],
    ['Z PANIĄ SĘDZIĄ KOWALSKĄ ustalono termin.', `Z PANIĄ SĘDZIĄ ${N} ustalono termin.`],
    ['Z PANEM DOKTOREM WIŚNIEWSKIM ustalono termin.', `Z PANEM DOKTOREM ${N} ustalono termin.`],
    ['Z PANEM STAROSTĄ NOWAKIEM ustalono termin.', `Z PANEM STAROSTĄ ${N} ustalono termin.`],
    ['ROZMOWA Z PANEM PROKURATOREM ZIELIŃSKIM', `ROZMOWA Z PANEM PROKURATOREM ${N}`],
    ['PAN MINISTER KOWALSKI ustalił termin.', `PAN MINISTER ${N} ustalił termin.`],
    // nazwisko-przymiotnik za rolą w odmianie nie jest przymiotnikiem urzędu
    ['Rozmowa z Panem Dyrektorem Kowalskim.', `Rozmowa z Panem Dyrektorem ${N}.`],
    ['Pismo przekazano Panu Komornikowi Nowakowi.', `Pismo przekazano Panu Komornikowi ${N}.`],
    ['Pismo przekazano Panu Wojewodzie Kowalskiemu.', `Pismo przekazano Panu Wojewodzie ${N}.`],
    ['Rozmowa z Panem Kuratorem Zawodowym Nowakiem.', `Rozmowa z Panem Kuratorem Zawodowym ${N}.`],
    ['Szanowna Pani Sędzio Kowalska,', `Szanowna Pani Sędzio ${N},`],
    ['Pani Niebieska złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
  ]);
});

test('tytuł urzędu w odmianie: regresje z weryfikacji (nazwisko-przymiotnik, homograf roli, dopełniacz, „Niebieska” jako nazwisko)', () => {
  keep([
    // przymiotnik funkcji za rolą, w odmianie i w mianowniku
    'Z Panem Kierownikiem Technicznym uzgodniono termin.',
    'Panu Dyrektorowi Finansowemu przekazano bilans.',
    'Z Panem Profesorem Zwyczajnym rozmawiano.',
    'Z Panem Doktorem Prowadzącym ustalono leczenie.',
    'Z Panią Dyrektorką Medyczną ustalono.',
    'Z Panem Rzecznikiem Prasowym ustalono.',
    'Pan Dyrektor Techniczny przyszedł.',
    // dopełniacz urzędu za rolą
    'Z Panem Kierownikiem Budowy dokonano odbioru.',
    // przymiotnik geograficzny po roli terytorialnej
    'Rozmowa z Panem Komendantem Wojewódzkim Policji.',
    'Spotkanie z Panem Starostą odbyło się.',
    // procedura bez tytułu ani imienia przed nią: dana szczególna, nie osoba
    ['Wszczęto procedurę Niebieskiej Karty wobec sprawcy.', `${S} wobec sprawcy.`],
  ]);
  masked([
    // przymiotnik od miasta po roli bez urzędu terytorialnego to nazwisko
    ['Wysłano do Pana Mecenasa Krakowskiego.', `Wysłano do Pana Mecenasa ${N}.`],
    ['Spotkanie z Panem Dyrektorem Krakowskim odbędzie się w czwartek.', `Spotkanie z Panem Dyrektorem ${N} odbędzie się w czwartek.`],
    ['Przekazuję Panu Prezesowi Poznańskiemu projekt umowy.', `Przekazuję Panu Prezesowi ${N} projekt umowy.`],
    ['W rozmowie z Panem Kierownikiem Lubelskim ustalono grafik.', `W rozmowie z Panem Kierownikiem ${N} ustalono grafik.`],
    ['Z Panią Dyrektorką Warszawską omówiono budżet działu.', `Z Panią Dyrektorką ${N} omówiono budżet działu.`],
    ['Proszę o kontakt z Panem Mecenasem Gdańskim.', `Proszę o kontakt z Panem Mecenasem ${N}.`],
    ['Panu Doktorowi Wrocławskiemu dziękujemy za konsultację.', `Panu Doktorowi ${N} dziękujemy za konsultację.`],
    ['Pismo do Pana Sędziego Krakowskiego.', `Pismo do Pana Sędziego ${N}.`],
    ['Rozmowa z Panią Sędzią Krakowską.', `Rozmowa z Panią Sędzią ${N}.`],
    ['Rozmowa z Panem Prezesem Warszawskim.', `Rozmowa z Panem Prezesem ${N}.`],
    // nazwisko po dopełniaczu urzędu
    ['Z Panem Sekretarzem Gminy Nowakiem omówiono plan.', `Z Panem Sekretarzem Gminy ${N} omówiono plan.`],
    ['Pan Sekretarz Gminy Nowak omówił plan.', `Pan Sekretarz Gminy ${N} omówił plan.`],
    ['Z Panem Kierownikiem Budowy Nowakiem dokonano odbioru.', `Z Panem Kierownikiem Budowy ${N} dokonano odbioru.`],
    // homograf roli za inną rolą to nazwisko
    ['Spotkanie z Panem Prezesem Marszałkiem w sprawie dzierżawy.', `Spotkanie z Panem Prezesem ${N} w sprawie dzierżawy.`],
    ['Rozmowa z Panem Dyrektorem Sędzią o awansie.', `Rozmowa z Panem Dyrektorem ${N} o awansie.`],
    ['Panu Dyrektorowi Wojewodzie przekazano raport.', `Panu Dyrektorowi ${N} przekazano raport.`],
    // przymiotnik funkcji ze słownika nazwisk i nazwisko za przymiotnikiem funkcji
    ['Z Panem Dyrektorem Czarnym ustalono.', `Z Panem Dyrektorem ${N} ustalono.`],
    ['Z Panem Dyrektorem Technicznym Kowalskim ustalono.', `Z Panem Dyrektorem Technicznym ${N} ustalono.`],
    // „Niebieska” jako nazwisko przed zwykłą „kartą” (rozjazd przypadków albo tytuł i imię przed nią)
    ['Wydano Pani Niebieskiej kartę parkingową.', `Wydano Pani ${N} kartę parkingową.`],
    ['Annie Niebieskiej karta została zablokowana.', `${N} karta została zablokowana.`],
    ['Pani Niebieska kartę pobytu odebrała osobiście.', `Pani ${N} kartę pobytu odebrała osobiście.`],
    ['Joanna Niebieska karta klienta jest aktywna.', `${N} karta klienta jest aktywna.`],
    ['Pani Niebieska Karta? To nazwisko.', `Pani ${N} Karta? To nazwisko.`],
  ]);
});
test('G5: data urodzenia po rzeczowniku „urodzenie” z dopełniaczem dziecka', () => {
  masked([
    [
      'udzielono urlopu rodzicielskiego w związku z urodzeniem syna, Marka Nowaka (PESEL 26261702538), w dniu 17 czerwca 2026 r.',
      `udzielono urlopu rodzicielskiego w związku z urodzeniem syna, ${N} (PESEL ${PS}), w dniu ${DU} r.`,
    ],
    [
      'w związku z urodzeniem córki, Marty Wójcik (PESEL 26290179385), w dniu 1 września 2026 r.',
      `w związku z urodzeniem córki, ${N} (PESEL ${PS}), w dniu ${DU} r.`,
    ],
    ['Urlop po urodzeniu dziecka w dniu 12.03.2025 r. trwa 20 tygodni.', `Urlop po urodzeniu dziecka w dniu ${DU} r. trwa 20 tygodni.`],
    [
      'w związku z urodzeniem drugiego dziecka dnia 4 marca 2024 r. pracownica złożyła wniosek',
      `w związku z urodzeniem drugiego dziecka dnia ${DU} r. pracownica złożyła wniosek`,
    ],
    ['w związku z urodzeniem syna, które nastąpiło w dniu 5.06.2026 r.', `w związku z urodzeniem syna, które nastąpiło w dniu ${DU} r.`],
  ]);
});
test('G5 regresje: data przy „urodzeniu” bez frazy urodzenia zostaje (wypłata, wniosek, granica okresu, próg, biogram)', () => {
  keep([
    'Zasiłek przysługuje od dnia urodzenia dziecka do dnia 31.12.2026.',
    'zasiłek z tytułu urodzenia dziecka wypłacony w dniu 5 maja 2026 r.',
    'wniosek w sprawie urodzenia dziecka złożony dnia 3.04.2026 r.',
    'Kobiecie w związku z urodzeniem dziecka dnia 1 stycznia 1953 r. lub później przysługuje świadczenie.',
    'kronika: z okazji urodzenia syna w dniu 3 maja 1850 r.',
    'urodzenia dziecka. Wniosek wpłynął dnia 3.04.2026 r.',
    'akt urodzenia dziecka z dnia 03.04.2020',
    'Po urodzeniu dziecka pracownik złożył wniosek w dniu 10.07.2026.',
  ]);
});
test('G5 po weryfikacji: data innego zdarzenia przy „urodzeniu” zostaje (zgłoszenie, termin, hipoteza, odstęp, czasownik)', () => {
  keep([
    'Zgłoszenie urodzenia dziecka nastąpiło w dniu 10.06.2026 r. w Urzędzie Stanu Cywilnego w Krakowie.',
    'Rejestracja urodzenia syna nastąpiła dnia 12 czerwca 2026 r.',
    'Transkrypcja aktu urodzenia dziecka w dniu 14.09.2026 r. w USC Gdańsk.',
    'Kwestię urodzenia dziecka omówiono na spotkaniu w dniu 3.03.2026 r.',
    'Zasiłek macierzyński z tytułu urodzenia dziecka przysługuje w dniu 1.06.2026 r.',
    'W związku z urodzeniem dziecka spotkanie zespołu odbędzie się w dniu 20.05.2026 r.',
    'Po urodzeniu córki szczepienie BCG wykonano dnia 3.05.2026 r.',
    'Z tytułu urodzenia dziecka pracownica korzysta z urlopu macierzyńskiego, który kończy się w dniu 15.10.2026 r.',
    'Pracodawca w związku z urodzeniem dziecka pracownika ustala, iż urlop rozpocznie się w dniu 2.06.2026 r.',
    'Zgłoszenia urodzenia dziecka należy dokonać najpóźniej w dniu 30.06.2026 r.',
    'Po urodzeniu dziecka pracownica wraca do pracy dnia 1.09.2026 r.',
    'Po urodzeniu dziecka urlop macierzyński kończy się w dniu 20.08.2026 r.',
    'Wniosek o zasiłek z tytułu urodzenia dziecka rozpatrzy komisja na posiedzeniu w dniu 12.05.2026 r.',
    'zapomoga z tytułu urodzenia dziecka, data wpływu dnia 5.05.2026 r.',
    'w związku z urodzeniem dziecka zmienia się wymiar etatu w dniu 7.07.2026',
    'Wizyta patronażowa 6 tygodni po urodzeniu dziecka, tj. dnia 15.07.2026 r., odbędzie się w domu pacjentki.',
    'Wizyta patronażowa 6 tygodni po urodzeniu dziecka w dniu 15.07.2026 r. odbędzie się w domu.',
    'Rodzicom urodzenia bliźniąt w dniu wejścia w życie ustawy, tj. dnia 1.07.2026 r.',
    'Urlop okolicznościowy z tytułu urodzenia dziecka – termin: w dniu 18.05.2026 r.',
    'Kontrola u neonatologa po urodzeniu dziecka – termin dnia 22.05.2026 r., gabinet nr 4.',
    'Świadczenie przysługuje w przypadku urodzenia dziecka w dniu 1 stycznia 2026 r. i później.',
    'Prawo do dodatku przysługuje w razie urodzenia dziecka w dniu 1 stycznia 2026 r. albo po tej dacie.',
    'W przypadku urodzenia dziecka w dniu 31 grudnia 2025 r. stosuje się przepisy dotychczasowe.',
  ]);
  masked([
    [
      'Wniosek o becikowe z tytułu urodzenia dziecka, sprawa nr SR.5131.12.2026, decyzja w dniu 5.08.2026 r.',
      'Wniosek o becikowe z tytułu urodzenia dziecka, sprawa nr [ZNAK-SPRAWY], decyzja w dniu 5.08.2026 r.',
    ],
  ]);
});
test('G5 po weryfikacji: data urodzenia za złamaniem wiersza, „dn.”, wtrąceniem o dziecku i rolą osoby', () => {
  masked([
    ['W związku z urodzeniem dziecka\nw dniu 12.05.2026 r. proszę o urlop ojcowski.', `W związku z urodzeniem dziecka\nw dniu ${DU} r. proszę o urlop ojcowski.`],
    [
      'W związku z urodzeniem dziecka, które przyszło na świat w dniu 12.05.2026 r., proszę o urlop.',
      `W związku z urodzeniem dziecka, które przyszło na świat w dniu ${DU} r., proszę o urlop.`,
    ],
    ['W związku z urodzeniem dziecka pacjenta w dniu 12.05.2026 r. proszę o urlop.', `W związku z urodzeniem dziecka pacjenta w dniu ${DU} r. proszę o urlop.`],
    ['W związku z urodzeniem dziecka w dn. 12.05.2026 r. proszę o urlop ojcowski.', `W związku z urodzeniem dziecka w dn. ${DU} r. proszę o urlop ojcowski.`],
    ['W związku z urodzeniem trojaczków w dniu 12.05.2026 r. proszę o urlop.', `W związku z urodzeniem trojaczków w dniu ${DU} r. proszę o urlop.`],
    ['Urodzenie dziecka nastąpiło w dniu 5.06.2026 r.', `Urodzenie dziecka nastąpiło w dniu ${DU} r.`],
    ['z tytułu urodzenia dziecka w dniu 5.06.2026 r. wnoszę o zasiłek', `z tytułu urodzenia dziecka w dniu ${DU} r. wnoszę o zasiłek`],
  ]);
  keep(['W związku z urodzeniem dziecka\n\nw dniu 12.05.2026 r. odbyło się zebranie.']);
});
test('G5 po drugiej weryfikacji: podmiot zdania i czasownik za datą to inne zdarzenie niż urodzenie', () => {
  keep([
    'Po urodzeniu dziecka ZUS w dniu 10.08.2026 r. wypłacił zasiłek macierzyński.',
    'Przed urodzeniem dziecka Wnioskodawczyni w dniu 02.02.2026 złożyła wniosek o urlop.',
    'Przed urodzeniem dziecka w dniu 02.02.2026 złożyła wniosek o urlop.',
    'Po urodzeniu dziecka Ubezpieczona dnia 30.06.2026 r. wystąpiła o zasiłek.',
    'Po urodzeniu syna Pracodawca dnia 01.09.2026 udzielił urlopu ojcowskiego.',
    'W związku z urodzeniem dziecka Sąd Rejonowy w Krakowie w dniu 14.07.2026 r. wydał postanowienie.',
    'W związku z urodzeniem syna Zarząd Spółki w dniu 15.05.2026 r. zatwierdził premię.',
    'Po urodzeniu bliźniąt Rada Gminy dnia 12.12.2026 przyznała becikowe.',
    'Z okazji urodzenia wnuka Dyrektor Szkoły dnia 10.10.2026 wręczył gratulacje.',
    'Po urodzeniu dziecka, Kierownik Działu Kadr w dniu 3 marca 2026 r. przyjął wniosek.',
    'Urodzenie dziecka, Zgłoszenie w USC dnia 05.05.2026 r.',
    'Przyczyna: urodzenie dziecka\nZUS Oddział w Krakowie\nPismo w dniu 12.05.2026 r.',
    'Po urodzeniu dziecka (urlop macierzyński) w dniu 01.03.2026 r. Pracownica rozpoczęła urlop wychowawczy.',
    'W związku z urodzeniem dziecka ZUS w dniu 10.06.2026 r. wydał decyzję.',
    'W związku z urodzeniem dziecka Zakład Ubezpieczeń Społecznych w dniu 10.06.2026 r. wypłacił zasiłek.',
    'Po urodzeniu dziecka Pracodawca w dniu 10.06.2026 r. udzielił urlopu.',
    'W związku z urodzeniem dziecka, Dyrektor w dniu 3.07.2026 r. przyznał zapomogę.',
    'Urodzenie dziecka, Decyzja ZUS w dniu 3.07.2026',
  ]);
  masked([
    [
      'Po urodzeniu dziecka Pani Anna Nowak w dniu 10.09.2026 r. powróciła do pracy.',
      `Po urodzeniu dziecka Pani ${N} w dniu 10.09.2026 r. powróciła do pracy.`,
    ],
    [
      'Po urodzeniu córki Pan Jan Nowak w dniu 20.06.2026 r. zatrudnił się w Firmie ABC.',
      `Po urodzeniu córki Pan ${N} w dniu 20.06.2026 r. zatrudnił się w Firmie ABC.`,
    ],
    [
      'Po urodzeniu dziecka Anna Nowak w dniu 10.09.2026 r. powróciła do pracy.',
      `Po urodzeniu dziecka ${N} w dniu 10.09.2026 r. powróciła do pracy.`,
    ],
    [
      'Z tytułu urodzenia dziecka Pani Maria Kowalska (wniosek) w dniu 03.07.2026 r. wpłynął do ZUS.',
      `Z tytułu urodzenia dziecka Pani ${N} (wniosek) w dniu 03.07.2026 r. wpłynął do ZUS.`,
    ],
    [
      'w związku z urodzeniem syna w Szpitalu Miejskim w Krakowie w dniu 3.05.2026 r. proszę o urlop',
      `w związku z urodzeniem syna w Szpitalu Miejskim w Krakowie w dniu ${DU} r. proszę o urlop`,
    ],
    [
      'w związku z urodzeniem syna Jana Nowaka w dniu 3.05.2026 r. proszę o urlop',
      `w związku z urodzeniem syna ${N} w dniu ${DU} r. proszę o urlop`,
    ],
  ]);
});
test('G5 po trzeciej weryfikacji: orzeczenie w czasie teraźniejszym lub przyszłym i data we wtrąceniu to termin, myślnik po etykiecie', () => {
  keep([
    'Po urodzeniu dziecka, w dniu 1 września 2026 r., wejdą w życie nowe przepisy.',
    'Po urodzeniu dziecka, dnia 15 stycznia 2027 r. upływa termin na zgłoszenie.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. mija termin na zgłoszenie.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. przysługuje zasiłek macierzyński.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. kończy się okres ochronny.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. rozpoczyna się urlop rodzicielski.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. obowiązuje nowy wymiar czasu pracy.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. należy złożyć wniosek.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. wchodzi w życie zmiana regulaminu.',
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. wejdzie w życie zmiana regulaminu.',
    'Po urodzeniu dziecka, w dniu 1 września 2026 r., zmienią się przepisy o zasiłku.',
  ]);
  masked([
    [
      'w związku z urodzeniem dziecka w dniu 3 marca 2026 r. pracownica złożyła wniosek o urlop.',
      `w związku z urodzeniem dziecka w dniu ${DU} r. pracownica złożyła wniosek o urlop.`,
    ],
    ['z tytułu urodzenia dziecka, w dniu 5.06.2026 r.', `z tytułu urodzenia dziecka, w dniu ${DU} r.`],
    ['Data urodzenia – 05.06.2018', `Data urodzenia – ${DU}`],
    ['Data urodzenia — 05.06.2018', `Data urodzenia — ${DU}`],
    ['Data urodzenia dziecka – 05.06.2018', `Data urodzenia dziecka – ${DU}`],
    ['Data urodzenia dziecka — 05.06.2018\nData urodzenia matki - 14.03.1990', `Data urodzenia dziecka — ${DU}\nData urodzenia matki - ${DU}`],
  ]);
  keep(['Data urodzenia pacjenta – zgodnie z kartą, wpis z dnia 14.03.2024 r.']);
});
test('G5 po końcowej weryfikacji: terminy po „Po urodzeniu dziecka” jawne, data przy wyrażeniu przyczyny, miejscu i godzinie zakryta', () => {
  keep([
    'Po urodzeniu dziecka, dnia 30.06.2026 r., upływa termin złożenia oświadczenia.',
    'Po urodzeniu córki, w dniu 1.07.2026 r., pracodawca zmieni grafik.',
    'Po urodzeniu dziecka, dnia 2 lutego 2027 r., mija rok urlopu.',
    'Przy urodzeniu dziecka, w dniu 1 stycznia 2027 r., obowiązują nowe stawki.',
    'Po urodzeniu dziecka w dniu 10 października 2026 r. wygasa umowa na czas określony.',
    'Po urodzeniu dziecka dnia 1.10.2026 r. przysługiwać będzie dodatek.',
    'Po urodzeniu syna, dnia 5 maja 2026 r., ruszy nabór do żłobka.',
    'Data urodzenia - zgodnie z dokumentem z dnia 12.03.2024 r.',
    'Data urodzenia — patrz załącznik z dnia 05.06.2018.',
    'Data urodzenia ustalona – sprawa z dnia 05.06.2018.',
    'Data urodzenia dziecka – do uzupełnienia, termin 05.06.2026.',
    'Po urodzeniu dziecka, w dniu 15.09.2026 r., będą obowiązywać nowe zasady.',
    'Po urodzeniu bliźniąt, w dniu 1 marca 2027 r., kończy się program.',
    'Po urodzeniu dziecka w dniu 1.09.2026 r. zaczyna się nowy rok szkolny.',
    'Po urodzeniu dziecka, w dniu 5.06.2026 r., wróciłam do pracy.',
  ]);
  masked([
    ['z tytułu urodzenia syna, w dniu 5.06.2026 r. w Szpitalu Wojewódzkim w Kielcach.', `z tytułu urodzenia syna, w dniu ${DU} r. w Szpitalu Wojewódzkim w Kielcach.`],
    ['z tytułu urodzenia syna, w dniu 5.06.2026 r., w Szpitalu Wojewódzkim w Kielcach.', `z tytułu urodzenia syna, w dniu ${DU} r., w Szpitalu Wojewódzkim w Kielcach.`],
    ['Wnoszę o zasiłek z tytułu urodzenia dziecka, w dniu 5.06.2026 r., zgodnie z art. 29.', `Wnoszę o zasiłek z tytułu urodzenia dziecka, w dniu ${DU} r., zgodnie z art. 29.`],
    ['Wnoszę o zasiłek z tytułu urodzenia córki, dnia 5.06.2026 r. o godz. 14:30.', `Wnoszę o zasiłek z tytułu urodzenia córki, dnia ${DU} r. o godz. 14:30.`],
    ['w związku z urodzeniem dziecka w dniu 3 marca 2026 r. przysługuje mi zasiłek.', `w związku z urodzeniem dziecka w dniu ${DU} r. przysługuje mi zasiłek.`],
    ['z tytułu urodzenia dziecka w dniu 3 marca 2026 r. należy mi się zasiłek macierzyński.', `z tytułu urodzenia dziecka w dniu ${DU} r. należy mi się zasiłek macierzyński.`],
    ['Po urodzeniu syna, w dniu 5.06.2026 r. w Szpitalu Miejskim, złożyła wniosek.', `Po urodzeniu syna, w dniu ${DU} r. w Szpitalu Miejskim, złożyła wniosek.`],
    ['Po urodzeniu syna, w dniu 5.06.2026 r., o godz. 14:30, zawiadomiono ojca.', `Po urodzeniu syna, w dniu ${DU} r., o godz. 14:30, zawiadomiono ojca.`],
  ]);
});
test('ewaluacja G6: imię i nazwisko-homograf w zgodnym przypadku po rzeczowniku zbiorowym to osoba', () => {
  masked([
    ['Testy obciążeniowe wykonał zespół Joanny Sikory.', `Testy obciążeniowe wykonał zespół ${N}.`],
    ['Testy wykonał zespół Jana Wróbla.', `Testy wykonał zespół ${N}.`],
    ['Raport przygotował zespół Anny Lis.', `Raport przygotował zespół ${N}.`],
    ['Mecz wygrała drużyna Piotra Wilka.', `Mecz wygrała drużyna ${N}.`],
    ['Wniosek przygotował komitet Adama Kowala.', `Wniosek przygotował komitet ${N}.`],
    ['Przekazano dokumenty Joannie Sikorze.', `Przekazano dokumenty ${N}.`],
    ['Rozmawiałem z Joanną Sikorą wczoraj.', `Rozmawiałem z ${N} wczoraj.`],
    ['Spotkanie z Janem Wróblem odbyło się.', `Spotkanie z ${N} odbyło się.`],
    ['Wniosek Wiktorii Kos został przyjęty.', `Wniosek ${N} został przyjęty.`],
    ['Wniosek Adama Kota został przyjęty.', `Wniosek ${N} został przyjęty.`],
    ['Wniosek Jana Sowy został przyjęty.', `Wniosek ${N} został przyjęty.`],
  ]);
  keep([
    // „Chór”, „Fundacja”, „Nagroda” wielką literą i „zespół” przy nazwisku spoza słownika zostają
    'Koncert dał Chór Jana Lisa.',
    'Chór Jana Lisa wystąpił.',
    'Wspiera nas Fundacja Joanny Sikory.',
    'Nagroda Jana Lisa została przyznana.',
    'Szkoła im. Józefa Wybickiego.',
    // Matka Boża tylko z kotwicą religijną przed parą
    'Kościół Najświętszej Marii Panny.',
    'Msza w kościele Marii Panny.',
    'Modlitwa do Najświętszej Maryi Panny.',
    'Parafia pw. Wniebowzięcia Najświętszej Marii Panny w Krakowie.',
    'Kościół Mariacki pw. Marii Panny.',
  ]);
  masked([['Świadek Maria Panna zeznała.', `Świadek ${N} zeznała.`]]);
});
test('ewaluacja G6 po weryfikacji: patroni, kluby, grupa robocza na początku zdania i Maria Panna bez kotwicy', () => {
  // nazwisko, które nie jest zwykłym słowem, po głowie grupy małą literą zostaje jak dotąd
  keep([
    'Mecz rozegrała drużyna Lecha Poznań.',
    'Wczoraj drużyna Lecha Poznań wygrała z drużyną Legii Warszawa.',
    'W koncercie wziął udział chór Stanisława Moniuszki z Gdańska.',
    'Na apelu był hufiec Tadeusza Kościuszki.',
    'Grała orkiestra Jana Kiepury.',
    'W przeglądzie wystąpił zespół Marii Skłodowskiej-Curie.',
    'Mecz rozegrała drużyna Lecha Wałęsy.',
    'Stoi koło Mikołaja Kopernika w Toruniu.',
  ]);
  // „Zespół”, „Drużyna”, „Komitet” wielką literą na początku zdania, wiersza albo punktu listy
  masked([
    ['Zespół Joanny Sikory przygotował raport dla zarządu.', `Zespół ${N} przygotował raport dla zarządu.`],
    ['Notatka. Zespół Adama Kota wykonał audyt.', `Notatka. Zespół ${N} wykonał audyt.`],
    ['- Zespół Anny Lis: 3 osoby', `- Zespół ${N}: 3 osoby`],
    ['Odpowiedzialny: Zespół Jana Wróbla.', `Odpowiedzialny: Zespół ${N}.`],
    ['Zespół Jana Wróbla zagrał.', `Zespół ${N} zagrał.`],
    ['Sprawę prowadzi koło Adama Kota w Lublinie.', `Sprawę prowadzi koło ${N} w Lublinie.`],
  ]);
  // Maria Panna bez kotwicy religijnej to osoba
  masked([
    ['Wezwano Marię Pannę na rozprawę.', `Wezwano ${N} na rozprawę.`],
    ['Sprawa z wniosku Marii Panny o alimenty.', `Sprawa z wniosku ${N} o alimenty.`],
    ['Pozew wniosła Maria Panna przeciwko Janowi Nowakowi.', `Pozew wniosła ${N} przeciwko ${N}.`],
    ['Parafianka Maria Panna złożyła wniosek.', `Parafianka ${N} złożyła wniosek.`],
  ]);
});
test('ewaluacja G6 po trzeciej weryfikacji: Maria Panna jako osoba przy miejscu kultu, nazwiska spoza słownika po „zespół”', () => {
  // kotwica z samego miejsca albo modlitwy chroni tylko dopełniacz; dane osoby za parą zawsze wygrywają
  masked([
    ['Po modlitwie Maria Panna, PESEL 80031212345, opuściła kaplicę.', `Po modlitwie ${N}, PESEL [PESEL], opuściła kaplicę.`],
    ['W kościele Maria Panna zauważyła sprawcę i wezwała policję.', `W kościele ${N} zauważyła sprawcę i wezwała policję.`],
    ['W parafii Maria Panna pracuje jako organistka.', `W parafii ${N} pracuje jako organistka.`],
  ]);
  keep([
    'W parafii Marii Panny odbył się festyn.',
    'Po modlitwie do Najświętszej Maryi Panny wierni wyszli.',
  ]);
  // nazwisko spoza słownika homografów, drugie imię i nazwisko z łącznikiem po głowie grupy roboczej
  masked([
    ['Pracę wykonał zespół Ewy Zimy z działu IT.', `Pracę wykonał zespół ${N} z działu IT.`],
    ['Projekt prowadzi zespół Wiktorii Kos.', `Projekt prowadzi zespół ${N}.`],
    ['Projekt prowadzi zespół Piotra Kosa.', `Projekt prowadzi zespół ${N}.`],
    ['Projekt prowadzi zespół Joanny Marii Sikory.', `Projekt prowadzi zespół ${N}.`],
    ['Projekt prowadzi drużyna Anny Nowak-Lis.', `Projekt prowadzi drużyna ${N}.`],
    ['Projekt prowadzi zespół Anny Lis-Nowak.', `Projekt prowadzi zespół ${N}.`],
    ['Projekt prowadzi komitet Jana Lisa-Nowaka.', `Projekt prowadzi komitet ${N}.`],
  ]);
  // patroni, kluby i choroby z nazwiskiem nadal jawne
  keep([
    'Grała orkiestra Jana Kiepury.',
    'Chór Jana Kiepury wystąpił.',
    'Na pielgrzymkę pojechał komitet Jana Pawła II.',
    'W turnieju wystąpiła drużyna Wisły Kraków.',
  ]);
  // zespół z nazwiskiem po kotwicy rozpoznania to rozpoznanie (dana o zdrowiu), a nie osoba
  for (const [t, want] of [
    ['Zdiagnozowano zespół Downa.', 'Zdiagnozowano [DANE O ZDROWIU].'],
    ['Rozpoznano zespół Aspergera u dziecka.', 'Rozpoznano [DANE O ZDROWIU] u dziecka.'],
    ['Pacjent ma zespół Marfana.', 'Pacjent ma [DANE O ZDROWIU].'],
  ]) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(t).redacted, t).not.toContain('[IMIĘ I NAZWISKO]');
  }
});

// ── Numery rejestrów zawodowych i urzędowych (ewaluacja 50 pism, grupa B / G1) ──
const U = '[NR-UPRAWNIEŃ]';
test('isValidNpwz: suma kontrolna numeru prawa wykonywania zawodu lekarza', () => {
  for (const n of ['2663347', '9488577', '3757956', '2405205', '5579635', '1048162']) expect(isValidNpwz(n), n).toBe(true);
  expect(isValidNpwz('2663348')).toBe(false); // zła cyfra kontrolna
  expect(isValidNpwz('0000000')).toBe(false); // kontrola 0 niedozwolona
  expect(isValidNpwz('266334')).toBe(false); // za krótki
  expect(isValidNpwz('1234567P')).toBe(false); // numer pielęgniarki nie ma tej sumy
});
test('numer wpisu radcy, adwokata i PWZ maskowane z kotwicą zawodu', () => {
  masked([
    ['Agnieszka Kamińska\nradca prawny, GD-8638', `${N}\nradca prawny, ${U}`],
    ['reprezentowana przez radcę prawnego Mariusza Nowakowskiego (KR-4222)', `reprezentowana przez radcę prawnego ${N} (${U})`],
    ['reprezentowana przez radczynię prawną Jadwigę Wysocką (GD-8776)', `reprezentowana przez radczynię prawną ${N} (${U})`],
    ['r.pr. Anna Kowalska, nr wpisu WA-12345', `r.pr. ${N}, nr wpisu ${U}`],
    ['adw. Jan Nowak (WAW/Adw/1234)', `adw. ${N} (${U})`],
    ['zaświadczeniem lekarza Jakuba Kamińskiego (PWZ 9488577).', `zaświadczeniem lekarza ${N} (PWZ ${U}).`],
    ['specjalista chorób wewnętrznych\nPWZ 3757956', `specjalista chorób wewnętrznych\nPWZ ${U}`],
    ['Numer PWZ: 2663348', `Numer PWZ: ${U}`], // zła suma, ale etykieta PWZ
    ['Pielęgniarka, nr PWZ 1234567P', `Pielęgniarka, nr PWZ ${U}`],
    ['prawo wykonywania zawodu lekarza nr 1234567 wydane przez OIL', `prawo wykonywania zawodu lekarza nr ${U} wydane przez OIL`],
    ['lek. Jan Nowak (2663347)', `lek. ${N} (${U})`], // bez etykiety tylko z poprawną sumą
    ['Numer PWZ farmaceuty: 12345/2010', `Numer PWZ farmaceuty: ${U}`],
    ['aplikant radcowski Tomasz Wilk (WA-A-1234)', `aplikant radcowski ${N} (${U})`],
    ['zawód: radca prawny, numer wpisu na listę radców prawnych: GD-1234', `zawód: radca prawny, numer wpisu na listę radców prawnych: ${U}`],
    ['adwokat Jan Nowak, certyfikat ISO-9001', `adwokat ${N}, certyfikat ISO-9001`], // norma, nie kod izby
  ]);
  keep([
    'Izba wydała PWZ ponad 12345 lekarzom.',
    'Kod produktu WA-1234 w magazynie.',
    'Lekarz ma numer PWZ, który podaje na recepcie.',
    'Prawo wykonywania zawodu od 2010 r.',
    'Adwokat przyjmuje w piątki. Kod WA-1234 dotyczy innego produktu.',
  ]);
  expect(redactPII('lek. Jan Nowak (2663348)').redacted).toContain('2663348'); // bez etykiety zła suma zostaje
});
test('numer karty pobytu i aktu stanu cywilnego maskowane z kotwicą', () => {
  masked([
    ['legitymująca się kartą pobytu nr RP6295053, zamieszkała', 'legitymująca się kartą pobytu nr [NR-KARTY-POBYTU], zamieszkała'],
    ['Karta pobytu czasowego: RP 1234567', 'Karta pobytu czasowego: [NR-KARTY-POBYTU]'],
    ['zawartego w USC w Warszawie, akt małżeństwa nr 1040/2011, z winy pozwanego.', 'zawartego w USC w Warszawie, akt małżeństwa nr [NR-AKTU-USC], z winy pozwanego.'],
    ['Odpis skrócony aktu urodzenia nr 1465011/00/AU/2016/000123', 'Odpis skrócony aktu urodzenia nr [NR-AKTU-USC]'],
    ['akt zgonu 868/2009', 'akt zgonu [NR-AKTU-USC]'],
    ['Pacjentka ma kartę pobytu stałego seria RP numer 1234567.', 'Pacjentka ma kartę pobytu stałego seria [NR-KARTY-POBYTU].'],
  ]);
  keep([
    'Dz.U. 2011 nr 1040 poz. 5',
    'akt notarialny Rep. A nr 1234/2020',
    'Karta pobytu jest ważna 3 lata.',
    'Akt małżeństwa sporządzono w 2011 r.',
  ]);
  // sygnatura zostaje znakiem sprawy, a nie aktem stanu cywilnego
  expect(redactPII('Sygn. akt I C 1040/2011').redacted).toBe('Sygn. akt [ZNAK-SPRAWY]');
});
test('G1 po weryfikacji: numer wpisu tylko przy zawodzie lub osobie i z kodem izby', () => {
  masked([
    ['Anna Nowak\nradca prawny\nWA-3516', `${N}\nradca prawny\n${U}`], // podpis blokowy
    ['PWZ 2663347 i 9488577', `PWZ ${U} i ${U}`],
  ]);
  keep([
    'Radca prawny, zgłoszenie w systemie LEG-123 zostało zamknięte.',
    'Cześć, adwokat odpisał w wątku IT-4521, proszę o review.',
    'Radca prawny złożył zeznanie PCC-30 oraz deklarację JPK-12 w terminie.',
    'Notariusz sporządził akt w lokalu nr 4, budynek BC-12, Kraków.',
    'Notariusz pobrał taksę według stawki z rozporządzenia, pozycja RM-150.',
    'Adwokat reprezentował spółkę w sprawie dotyczącej dyrektywy WE/2003 i normy DN-100.',
    'Pełnomocnik (adwokat) wniósł o zwrot kosztów zgodnie z KPC/1964.',
    'adwokat powołał się na PKD-2007 i GUS-2020 oraz NFZ-12',
    'radca prawny reprezentuje spółkę ABC-123 sp. z o.o.',
    'adwokat wskazał, że sprawa dotyczy umowy UM-2023',
    'adwokat złożył wniosek w sprawie PL-2024 dotyczącej MSZ-123',
    'adwokat przytoczył normę ISO/IEC 27001 oraz BHP-2020',
    'adwokat przedstawił fakturę FV/123',
    'radca prawny zażądał zapłaty 500 zł (PLN-500)',
    'adwokat, sprawa KR-2020',
    'nr wpisu do CEIDG: WA-123',
    'Adwokat\nKR-2020 to kod sprawy',
  ]);
  for (const s of [
    'Kancelaria Radcy Prawnego Anna Nowak, faktura FV/1234 za październik.',
    'Pełnomocnik: adw. Jan Kowalski, umowa UZ/2023 z dnia 3 marca.',
    'Notariusz Jan Kowalski, kancelaria w budynku Q-22, numer repertorium GD-1234 nie dotyczy osoby.',
  ]) {
    const r = redactPII(s);
    expect(r.redacted, s).not.toContain(U);
    expect(r.redacted, s).toMatch(/FV\/1234|UZ\/2023|GD-1234/);
  }
});
test('G1 po weryfikacji: PWZ z nawiasem, skrótem zawodu i cyframi ze spacjami, bez kwot', () => {
  masked([
    ['Prawo wykonywania zawodu (PWZ) nr 2663347 wydane przez OIL w Krakowie.', `Prawo wykonywania zawodu (PWZ) nr ${U} wydane przez OIL w Krakowie.`],
    ['lek. Jan Nowak, PWZ lek. 2663347', `lek. ${N}, PWZ lek. ${U}`],
    ['Lekarz: Jan Nowak, nr PWZ: 2 663 347', `Lekarz: ${N}, nr PWZ: ${U}`],
  ]);
  keep([
    'Liczba lekarzy posiadających prawo wykonywania zawodu: 152340 (stan na 2023 r.).',
    'Opłata za wydanie PWZ 12000 zł brutto.',
    'nr PWZ: 2 663 348', // cyfry ze spacjami bez poprawnej sumy
  ]);
});
test('G1 po weryfikacji: karta pobytu w oknie zdania, seria tylko wersalikami', () => {
  const K = '[NR-KARTY-POBYTU]';
  masked([
    ['Numer karty pobytu cudzoziemca RP1234567, wydanej przez Wojewodę Mazowieckiego.', `Numer karty pobytu cudzoziemca ${K}, wydanej przez Wojewodę Mazowieckiego.`],
    ['Okazał kartę pobytu (nr RP1234567) wydaną w 2022 r.', `Okazał kartę pobytu (nr ${K}) wydaną w 2022 r.`],
    ['Karta pobytu czasowego wydana przez Wojewodę Małopolskiego, nr RP1234567.', `Karta pobytu czasowego wydana przez Wojewodę Małopolskiego, nr ${K}.`],
  ]);
  keep(['W 2023 r. wydano karty pobytu ok 1234567 razy, łącznie karty pobytu na 2000000 zł.']);
  expect(redactPII('kartą pobytu oraz paszportem nr PM6550784').redacted).not.toContain(K); // paszport, nie karta
});
test('G1 po weryfikacji: akt stanu cywilnego z dwukropkiem, „pod nr” i wyliczeniem, bez ułamków', () => {
  const A = '[NR-AKTU-USC]';
  masked([
    ['Akt urodzenia: nr 123/2020, sporządzony w USC Kraków.', `Akt urodzenia: nr ${A}, sporządzony w USC Kraków.`],
    ['Akt urodzenia: nr 1234/00/AU/2016/123456 sporządzony w Krakowie.', `Akt urodzenia: nr ${A} sporządzony w Krakowie.`],
    ['Akt małżeństwa sporządzony w USC Kraków pod nr 1234/2019.', `Akt małżeństwa sporządzony w USC Kraków pod nr ${A}.`],
    ['Odpis skrócony aktu urodzenia Jana Kowalskiego nr 123/2020.', `Odpis skrócony aktu urodzenia ${N} nr ${A}.`],
    ['Kopia aktu urodzenia nr AU/123/2020', `Kopia aktu urodzenia nr ${A}`],
    ['akty urodzenia 12/2010 i 13/2010', `akty urodzenia ${A} i ${A}`],
  ]);
  keep([
    'Zgodnie z aktem zgonu ojca udział 1/2 przypada córce.',
    'Do wniosku dołączono akt małżeństwa stron 2/3 strony nieczytelne.',
    'Akt zgonu wydany 05/2020 przez USC w Gdańsku.',
  ]);
  expect(redactPII('Akt zgonu ojca i decyzja nr 12/2020.').redacted).not.toContain(A);
});
test('G1 druga weryfikacja: kotwice bez względu na wielkość liter', () => {
  const A = '[NR-AKTU-USC]';
  const K = '[NR-KARTY-POBYTU]';
  masked([
    ['Akt urodzenia Nr 123/2020', `Akt urodzenia Nr ${A}`],
    ['akt urodzenia Nr AU/123/2020', `akt urodzenia Nr ${A}`],
    ['AKT URODZENIA NR 123/2020', `AKT URODZENIA NR ${A}`],
    ['Karta pobytu czasowego Nr RP1234567', `Karta pobytu czasowego Nr ${K}`],
    ['Karta Pobytu RP1234567', `Karta Pobytu ${K}`],
    ['KARTA POBYTU: RP1234567', `KARTA POBYTU: ${K}`],
    ['Radca prawny Jan Kowalski, Nr wpisu WA-1234', `Radca prawny ${N}, Nr wpisu ${U}`],
    ['Nr prawa wykonywania zawodu: 1234567', `Nr prawa wykonywania zawodu: ${U}`],
    ['Prawo wykonywania zawodu lekarza: 1234567', `Prawo wykonywania zawodu lekarza: ${U}`],
  ]);
  expect(redactPII('RADCA PRAWNY JAN KOWALSKI, WA-1234').redacted).toContain(U);
});
test('G1 druga weryfikacja: statystyki, kody spraw i zakresy lat zostają jawne', () => {
  keep([
    'W 2023 r. izba wydała PWZ 12345 lekarzom i 2300 pielęgniarkom.',
    'Okręgowa Izba Pielęgniarek przyznała PWZ 15000 pielęgniarkom.',
    'Wynagrodzenia lekarzy, 1340517',
    'Liczba porad udzielonych przez lekarzy POZ w 2023 r. (1855252)',
    'Zarobki lekarzy w 2024 r. (1047514)',
    'Lekarz dyżurny, 1855252',
    'Adwokat przyjął sprawę, KR-2020 to numer sprawy w kancelarii.',
    'Ustanowiono radcę prawnego, PO-2024 r.',
    'w obecności adwokata, GD-10 sala rozpraw nr 10',
    'Radca prawny, ZG-2019 zgromadzenie.',
    'Wynagrodzenie adwokata: PO-350 zł.',
    'W latach 2019/2020 liczba aktów urodzenia wzrosła; akty urodzenia 2019/2020 omówiono.',
  ]);
  for (const s of ['Adwokat Jan Kowalski, KR-2020 to numer sprawy w kancelarii.', 'Adwokat Jan Kowalski, LU-123 to sygnatura wewnętrzna.']) {
    expect(redactPII(s).redacted, s).not.toContain(U);
  }
  masked([
    ['lekarz prowadzący Jan Nowak, 2663347', `lekarz prowadzący ${N}, ${U}`],
    ['PWZ 2663347 lekarz Jan Nowak', `PWZ ${U} lekarz ${N}`],
  ]);
});
test('G1 druga weryfikacja: wyliczenie numerów w jednym przejściu', () => {
  masked([
    ['radca prawny, WA-1234 i KR-555', `radca prawny, ${U} i ${U}`],
    ['PWZ 2663347, 9488577, 2663348', `PWZ ${U}, ${U}, 2663348`], // trzeci bez sumy i bez litery przerywa łańcuch
    ['akty zgonu 12/2010, 13/2010 i 14/2010 oraz 1/2', 'akty zgonu [NR-AKTU-USC], [NR-AKTU-USC] i [NR-AKTU-USC] oraz 1/2'],
  ]);
  // 200 KB wyliczenia: czas liniowy (dawniej kilka sekund przez pętlę „replace do skutku”)
  for (const [head, item] of [
    ['PWZ 2663347', ', 2663347'],
    ['akt zgonu 12/2010', ' i 13/2010'],
    ['karta pobytu RP1234567', ', RP1234567'],
  ]) {
    const n = Math.floor(200_000 / item.length);
    const text = head + item.repeat(n);
    let out = '';
    const ms = fastestMs(() => {
      out = redactPII(text).redacted;
    }, 2000);
    expect(ms, head).toBeLessThan(2000);
    expect(out.match(/\[NR-/g)?.length, head).toBe(n + 1);
  }
}, LIMIT_TESTU_CZASU);

// ── Ewaluacja, grupa G: adres siedziby instytucji w nagłówku pisma zostaje ──
test('G: ulica, kod i miejscowość pod nazwą instytucji albo jej jednostki zostają jawne', () => {
  masked([
    ['Urząd Miasta Łodzi\nWydział Finansowy\nul. Piotrkowska 104\n90-926 Łódź', 'Urząd Miasta Łodzi\nWydział Finansowy\nul. Piotrkowska 104\n90-926 Łódź'],
    [
      'Instytut Rozwoju Technologii Cyfrowych\nDział Kadr i Płac\nul. Stanisława Moniuszki 3\n00-009 Warszawa',
      'Instytut Rozwoju Technologii Cyfrowych\nDział Kadr i Płac\nul. Stanisława Moniuszki 3\n00-009 Warszawa',
    ],
    [
      'Urząd m.st. Warszawy\nDzielnica Mokotów\nWydział Obsługi Mieszkańców\nul. Rakowiecka 25/27\n02-517 Warszawa',
      'Urząd m.st. Warszawy\nDzielnica Mokotów\nWydział Obsługi Mieszkańców\nul. Rakowiecka 25/27\n02-517 Warszawa',
    ],
    ['Urząd Miejski w Gdańsku\r\nWydział Gospodarki Komunalnej\r\nul. Nowe Ogrody 8/12\r\n80-803 Gdańsk', 'Urząd Miejski w Gdańsku\r\nWydział Gospodarki Komunalnej\r\nul. Nowe Ogrody 8/12\r\n80-803 Gdańsk'],
    ['Powiatowy Urząd Pracy\nul. Polna 5, 00-001 Warszawa', 'Powiatowy Urząd Pracy\nul. Polna 5, 00-001 Warszawa'],
    ['Szkoła Podstawowa nr 12\nul. Szkolna 3\n00-950 Warszawa', 'Szkoła Podstawowa nr 12\nul. Szkolna 3\n00-950 Warszawa'],
    [
      'administratorem budynku (Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1).',
      'administratorem budynku (Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1).',
    ],
    ['Sąd Rejonowy dla Krakowa-Śródmieścia, ul. Przy Rondzie 7, 31-547 Kraków', 'Sąd Rejonowy dla Krakowa-Śródmieścia, ul. Przy Rondzie 7, 31-547 Kraków'],
    [
      'ze spotkania w dniu 2 czerwca 2026 r., sala 214, budynek przy ul. Królewskiej 27 w Warszawie',
      'ze spotkania w dniu 2 czerwca 2026 r., sala 214, budynek przy ul. Królewskiej 27 w Warszawie',
    ],
  ]);
});
test('G pułapki: adres osoby przy nazwie instytucji albo firmy dalej w masce', () => {
  masked([
    // nagłówek pracodawcy, a pod nim adresat pisma: adres pod osobą to adres osoby
    [
      'Dział Kadr i Płac\nul. Moniuszki 3\n00-009 Warszawa\nPani\nJoanna Zawadzka\nul. Krótka 115A lok. 9\n03-283 Warszawa',
      `Dział Kadr i Płac\nul. Moniuszki 3\n00-009 Warszawa\nPani\n${N}\n${A}\n${KOD} ${C}`,
    ],
    ['Dział Kadr\nPani\nJoanna Zawadzka\nul. Krótka 115A\n03-283 Warszawa', `Dział Kadr\nPani\n${N}\n${A}\n${KOD} ${C}`],
    ['Urząd Miasta\nAnna Nowak\nul. Lipowa 3\n00-950 Warszawa', `Urząd Miasta\n${N}\n${A}\n${KOD} ${C}`],
    // firma jednoosobowa z imieniem i nazwiskiem właściciela
    ['Zakład Usług Remontowych Jan Kowalski\nul. Polna 5\n00-001 Warszawa', `Zakład Usług Remontowych ${N}\n${A}\n${KOD} ${C}`],
    ['Biuro Rachunkowe Anna Nowak\nul. Lipowa 3\n00-950 Warszawa', `Biuro Rachunkowe ${N}\n${A}\n${KOD} ${C}`],
    // etykieta zamieszkania i lokal mieszkalny
    [
      'Jan Kowalski, członek Spółdzielni Mieszkaniowej „Lipa”, zam. ul. Polna 5, 00-001 Warszawa',
      `${N}, członek Spółdzielni Mieszkaniowej „Lipa”, zam. ${A}, ${KOD} ${C}`,
    ],
    ['Spółdzielnia Mieszkaniowa „Lipa”, ul. Polna 5 m. 3', `Spółdzielnia Mieszkaniowa „Lipa”, ${A}`],
    ['Szpital Bielański\nAdres zamieszkania pacjenta:\nul. Lipowa 3\n00-950 Warszawa', `Szpital Bielański\nAdres zamieszkania pacjenta:\n${A}\n${KOD} ${C}`],
    // pusta linia przerywa blok nagłówka
    ['Urząd Miasta Łodzi\n\nul. Lipowa 3\n00-950 Warszawa', `Urząd Miasta Łodzi\n\n${A}\n${KOD} ${C}`],
    // budynek bez sali to zwykły adres
    ['mieszka w budynku przy ul. Lipowej 3 w Warszawie', `mieszka w budynku przy ${A} w ${C}`],
  ]);
});
test('G po weryfikacji: instytucja jako podmiot zdania nie chroni adresu osoby za przecinkiem', () => {
  masked([
    ['Szpital przyjął pacjenta Jana Kowalskiego, ul. Polna 3, 00-950 Warszawa.', `Szpital przyjął pacjenta ${N}, ${A}, ${KOD} ${C}.`],
    ['Ośrodek Pomocy Społecznej przyznał zasiłek Annie Nowak, ul. Polna 3, 00-950 Warszawa.', `Ośrodek Pomocy Społecznej przyznał zasiłek ${N}, ${A}, ${KOD} ${C}.`],
    ['Dział Kadr wysłał świadectwo pracy do Jana Kowalskiego, ul. Polna 3, 00-950 Warszawa.', `Dział Kadr wysłał świadectwo pracy do ${N}, ${A}, ${KOD} ${C}.`],
    ['Sąd Rejonowy przesłał odpis Annie Kowalskiej, ul. Polna 3.', `Sąd Rejonowy przesłał odpis ${N}, ${A}.`],
    ['Urząd Pracy skierował bezrobotnego Piotra Zielińskiego, ul. Polna 3, do pracy.', `Urząd Pracy skierował bezrobotnego ${N}, ${A}, do pracy.`],
    ['Przychodnia skierowała pacjentkę Marię Wiśniewską, al. Jerozolimskie 44, na badania.', `Przychodnia skierowała pacjentkę ${N}, ${A}, na badania.`],
    ['Sąd ustalił, ul. Polna 5 to miejsce zamieszkania powoda.', `Sąd ustalił, ${A} to miejsce zamieszkania powoda.`],
    ['Spółdzielnia wypowiedziała najem, ul. Polna 5, 00-001 Warszawa', `Spółdzielnia wypowiedziała najem, ${A}, ${KOD} ${C}`],
  ]);
});
test('G po weryfikacji: gmina, dzielnica, osoba albo etykieta nad blokiem to adres osoby', () => {
  masked([
    ['Miejsce zamieszkania\nGmina Kobylnica\nul. Polna 3\n76-251 Kobylnica', `Miejsce zamieszkania\nGmina Kobylnica\n${A}\n${KOD} ${C}`],
    ['Adres do korespondencji\nDzielnica Bemowo\nul. Polna 3\n01-100 Warszawa', `Adres do korespondencji\nDzielnica Bemowo\n${A}\n${KOD} ${C}`],
    ['Jan Kowalski\nGmina Kobylnica\nul. Polna 3\n76-251 Kobylnica', `${N}\nGmina Kobylnica\n${A}\n${KOD} ${C}`],
    ['Wnioskodawca\nJan Kowalski\nGmina Kobylnica, ul. Polna 3, 76-251 Kobylnica', `Wnioskodawca\n${N}\nGmina Kobylnica, ${A}, ${KOD} ${C}`],
    ['Gmina Kobylnica\nul. Polna 3/5\n76-251 Kobylnica', `Gmina Kobylnica\n${A}\n${KOD} ${C}`],
    // osoba albo etykieta nad nagłówkiem instytucji
    ['Anna Nowak\nSpółdzielnia Mieszkaniowa „Lipa”\nul. Wspólna 1\n00-950 Warszawa', `${N}\nSpółdzielnia Mieszkaniowa „Lipa”\n${A}\n${KOD} ${C}`],
    [
      'Pacjentka zamieszkała\nSpółdzielnia Mieszkaniowa „Lipa”\nul. Wspólna 1\n00-950 Warszawa',
      `Pacjentka zamieszkała\nSpółdzielnia Mieszkaniowa „Lipa”\n${A}\n${KOD} ${C}`,
    ],
    // numer lokalu po ukośniku
    ['Oddział Pediatryczny, ul. Lipowa 12/4, 00-950 Warszawa', `Oddział Pediatryczny, ${A}, ${KOD} ${C}`],
    ['Spółdzielnia Mieszkaniowa „Przyszłość”\nul. Wspólna 1/15', `Spółdzielnia Mieszkaniowa „Przyszłość”\n${A}`],
  ]);
});
test('G po weryfikacji: imię w nazwie w każdym zapisie wskazuje osobę', () => {
  masked([
    ['Rada Anna\nul. Polna 5\n00-001 Warszawa', `Rada Anna\n${A}\n${KOD} ${C}`],
    ['Zarząd Jan\nul. Polna 5\n00-001 Warszawa', `Zarząd Jan\n${A}\n${KOD} ${C}`],
    ['PRZYCHODNIA LEKARSKA JAN KOWALSKI\nul. Polna 5\n00-001 Warszawa', `PRZYCHODNIA LEKARSKA ${N}\n${A}\n${KOD} ${C}`],
    ['Przychodnia Lekarska Kowalski Jan\nul. Polna 5\n00-001 Warszawa', `Przychodnia Lekarska ${N}\n${A}\n${KOD} ${C}`],
  ]);
  // patron po „im.” i nazwa z łącznikiem dalej są nazwą instytucji
  masked([
    ['Szkoła Podstawowa nr 5 im. Marii Konopnickiej\nul. Szkolna 3\n00-950 Warszawa', 'Szkoła Podstawowa nr 5 im. Marii Konopnickiej\nul. Szkolna 3\n00-950 Warszawa'],
    ['Sąd Rejonowy dla Łodzi-Śródmieścia w Łodzi\nul. Kopcińskiego 56\n90-032 Łódź', 'Sąd Rejonowy dla Łodzi-Śródmieścia w Łodzi\nul. Kopcińskiego 56\n90-032 Łódź'],
  ]);
});
test('G po weryfikacji: drugi przebieg daje ten sam wynik', () => {
  for (const t of [
    'Starostwo Powiatowe Turek, ul. Kaliska 59',
    'Szpital przyjął pacjenta Jana Kowalskiego, ul. Polna 3, 00-950 Warszawa.',
    'PRZYCHODNIA LEKARSKA JAN KOWALSKI\nul. Polna 5\n00-001 Warszawa',
    'Urząd Miasta Łodzi\nWydział Finansowy\nul. Piotrkowska 104\n90-926 Łódź',
  ]) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
  }
});
test('G po drugiej weryfikacji: osoba, którą silnik rozpoznaje w nazwie albo nad nią, odbiera adresowi charakter siedziby', () => {
  masked([
    // imię w dopełniaczu albo samo nazwisko w nazwie firmy jednoosobowej
    ['Przychodnia Lekarska Ewy Nowak\nul. Lipowa 5\n90-001 Łódź', `Przychodnia Lekarska ${N}\n${A}\n${KOD} ${C}`],
    ['Przychodnia Weterynaryjna Anny Nowak\nul. Lipowa 5\n90-001 Łódź', `Przychodnia Weterynaryjna ${N}\n${A}\n${KOD} ${C}`],
    ['Przychodnia Rodzinna Kowalska\nul. Lipowa 5\n90-001 Łódź', `Przychodnia Rodzinna ${N}\n${A}\n${KOD} ${C}`],
    ['Szkoła Jazdy Kowalski\nul. Polna 3\n00-001 Warszawa', `Szkoła Jazdy ${N}\n${A}\n${KOD} ${C}`],
    ['Ośrodek Rehabilitacji Wiśniewski i Syn\nul. Lipowa 5\n90-001 Łódź', `Ośrodek Rehabilitacji ${N} i Syn\n${A}\n${KOD} ${C}`],
    [
      'Dane do faktury:\nSzkoła Językowa Kowalski\nul. Kwiatowa 18\n95-200 Pabianice\nNIP 7251234567',
      `Dane do faktury:\nSzkoła Językowa ${N}\n${A}\n${KOD} ${C}\nNIP [NIP]`,
    ],
    // osoba nad nagłówkiem: inicjał, imię spoza słownika pod „Sz. Pan”, samo nazwisko; imię ukraińskie
    // ze słownika („Ołeksandr”) wchodzi do maski razem z nazwiskiem
    ['Odbiorca:\nW. Nowak\nDział Kadr\nul. Kwiatowa 18', `Odbiorca:\nW. ${N}\nDział Kadr\n${A}`],
    [
      'Sz. Pan\nKwame Bondarenko\nOśrodek Szkolenia Kierowców\nul. Kwiatowa 18\n95-200 Pabianice',
      `Sz. Pan\nKwame ${N}\nOśrodek Szkolenia Kierowców\n${A}\n${KOD} ${C}`,
    ],
    [
      'Sz. Pan\nOłeksandr Bondarenko\nOśrodek Szkolenia Kierowców\nul. Kwiatowa 18\n95-200 Pabianice',
      `Sz. Pan\n${N}\nOśrodek Szkolenia Kierowców\n${A}\n${KOD} ${C}`,
    ],
    ['Kowalska\nSzkoła Podstawowa nr 5\nul. Lipowa 9\n00-950 Warszawa', `${N}\nSzkoła Podstawowa nr 5\n${A}\n${KOD} ${C}`],
    // adres osoby nad nagłówkiem urzędu nie odbiera jawności siedzibie pod nim
    ['Pan Jan Kowalski\nul. Polna 3\nUrząd Pracy\nul. Lipowa 9', `Pan ${N}\n${A}\nUrząd Pracy\nul. Lipowa 9`],
  ]);
});
test('G po drugiej weryfikacji: ulica siedziby z patronem, stopniem albo liczbą zostaje w całości', () => {
  masked([
    ['Kuratorium Oświaty\nal. Marszałka Józefa Piłsudskiego 7/9\n90-368 Łódź', 'Kuratorium Oświaty\nal. Marszałka Józefa Piłsudskiego 7/9\n90-368 Łódź'],
    ['Wydział Komunikacji\nul. Kardynała Stefana Wyszyńskiego 3\n95-100 Zgierz', 'Wydział Komunikacji\nul. Kardynała Stefana Wyszyńskiego 3\n95-100 Zgierz'],
    ['Urząd Miejski\nul. gen. Władysława Andersa 5\n87-100 Toruń', 'Urząd Miejski\nul. gen. Władysława Andersa 5\n87-100 Toruń'],
    ['Prokuratura Rejonowa\nul. ks. Jerzego Popiełuszki 3\n01-501 Warszawa', 'Prokuratura Rejonowa\nul. ks. Jerzego Popiełuszki 3\n01-501 Warszawa'],
    ['Sąd Rejonowy\nul. św. Jana 5\n31-017 Kraków', 'Sąd Rejonowy\nul. św. Jana 5\n31-017 Kraków'],
    ['Starostwo Powiatowe\nul. 3 Maja 5\n37-450 Stalowa Wola', 'Starostwo Powiatowe\nul. 3 Maja 5\n37-450 Stalowa Wola'],
    ['Urząd Miejski\nul. Piotrkowska 104, pok. 12\n90-926 Łódź', 'Urząd Miejski\nul. Piotrkowska 104, pok. 12\n90-926 Łódź'],
  ]);
});
test('G po drugiej weryfikacji: numer lokalu po przecinku i pełnym słowem to adres osoby', () => {
  masked([
    ['Spółdzielnia Mieszkaniowa Lipa\nul. Polna 3, m. 14', `Spółdzielnia Mieszkaniowa Lipa\n${A}`],
    ['Urząd Gminy\nul. Polna 3, lok. 2', `Urząd Gminy\n${A}`],
    ['Spółdzielnia Mieszkaniowa Lipa\nul. Polna 3 lokal 4', `Spółdzielnia Mieszkaniowa Lipa\n${A}`],
    ['Szkoła Podstawowa nr 3\nul. Polna 3, lok. 4\n90-001 Łódź', `Szkoła Podstawowa nr 3\n${A}\n${KOD} ${C}`],
    ['Wydział Finansowy\nul. Polna 3, m. 14\n00-001 Warszawa', `Wydział Finansowy\n${A}\n${KOD} ${C}`],
  ]);
});
test('G po drugiej weryfikacji: drugi przebieg daje ten sam wynik także w pseudonimach', () => {
  for (const t of [
    'Przychodnia Lekarska Ewy Nowak\nul. Lipowa 5\n90-001 Łódź',
    'Przychodnia Rodzinna Nowak\nul. Polna 3\n00-001 Warszawa',
    'Odbiorca:\nW. Nowak\nDział Kadr\nul. Kwiatowa 18',
    'Sz. Pan\nOłeksandr Bondarenko\nOśrodek Szkolenia Kierowców\nul. Kwiatowa 18\n95-200 Pabianice',
    'Kowalska\nSzkoła Podstawowa nr 5\nul. Lipowa 9\n00-950 Warszawa',
    'Pan Jan Kowalski\nul. Polna 3\nUrząd Pracy\nul. Lipowa 9',
    'Kuratorium Oświaty\nal. Marszałka Józefa Piłsudskiego 7/9\n90-368 Łódź',
    'Urząd Miejski\nul. gen. Władysława Andersa 5\n87-100 Toruń',
  ]) {
    for (const opts of [undefined, { pseudonyms: true }]) {
      const once = redactPII(t, opts).redacted;
      expect(redactPII(once, opts).redacted, t).toBe(once);
    }
  }
});

// ── Ewaluacja, grupa G7: strażnik siedziby instytucji w czasie liniowym ──
test('G7: długi dokument z adresami instytucji w jednym wierszu w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s);
    return performance.now() - t0;
  };
  const inline = (n: number): string => Array.from({ length: n }, (_, i) => `Urząd Miasta, ul. Długa ${i + 1}, 00-001 Warszawa`).join('; ');
  const paren = (n: number): string =>
    Array.from({ length: n }, (_, i) => `(Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna ${i + 1})`).join(' ');
  redactPII(inline(200)); // rozgrzewka JIT
  // 280 KB w jednym wierszu: dawniej 30 s (każdy adres przeszukiwał wiersz od początku)
  const long = inline(6000);
  expect(fastestMs(() => redactPII(long), 1500)).toBeLessThan(1500);
  // proporcja zamiast samego progu, żeby nie zależeć od maszyny: czas liniowy daje ok. 4, kwadratowy 16
  for (const [name, gen] of [
    ['inline', inline],
    ['nawias', paren],
  ] as const) {
    const [t1, t4] = bestTimes(time, gen(1000), gen(4000), 6);
    expect(t4 / t1, name).toBeLessThan(6);
  }
  expect(redactPII(paren(4000)).redacted).toBe(paren(4000));
}, LIMIT_TESTU_CZASU);
test('G7: powtarzany nagłówek działu z ulicą nie woła pełnej redakcji przy każdym numerze domu', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s);
    return performance.now() - t0;
  };
  const blocks = (head: string): string => Array.from({ length: 4000 }, (_, i) => `${head}\nul. Moniuszki ${i + 1}`).join('\n');
  redactPII(blocks('x').slice(0, 5000)); // rozgrzewka JIT
  // ten sam tekst bez nagłówka instytucji (mała litera) jako miara maszyny; dawniej 12 razy wolniej
  const [base, head] = bestTimes(time, blocks('dział kadr i płac'), blocks('Dział Kadr i Płac'), 4, 2);
  expect(head / base).toBeLessThan(4);
  // a wynik bez zmian: siedziba jawna, osoba albo adres po kodzie dalej w masce
  masked([
    ['Dział Kadr\nul. Polna 1\nDział Płac\nul. Polna 2', 'Dział Kadr\nul. Polna 1\nDział Płac\nul. Polna 2'],
    ['Urząd Miasta\nul. Długa 1\n00-001 Warszawa\nUrząd Pracy\nul. Lipowa 9', 'Urząd Miasta\nul. Długa 1\n00-001 Warszawa\nUrząd Pracy\nul. Lipowa 9'],
    ['Pan Jan Kowalski\nul. Polna 3\nUrząd Pracy\nul. Lipowa 9', `Pan ${N}\n${A}\nUrząd Pracy\nul. Lipowa 9`],
    ['Dział Kadr\nul. Polna 1\nW. Nowak\nDział Płac\nul. Polna 2', `Dział Kadr\nul. Polna 1\nW. ${N}\nDział Płac\n${A}`],
    ['ul. Polna 1\nPrzychodnia Lekarska Ewy Nowak\nul. Lipowa 5', `${A}\nPrzychodnia Lekarska ${N}\n${A}`],
  ]);
}, LIMIT_TESTU_CZASU);
test('G7: okno strażnika siedziby nie zmienia wyniku przy długim wierszu ani długich spacjach', () => {
  const pad = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do. '.repeat(10);
  masked([
    [`${pad}(Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1)`, `${pad}(Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1)`],
    [`${pad}Jan Kowalski, ul. Długa 5, 00-001 Warszawa`, `${pad}${N}, ${A}, ${KOD} ${C}`],
    [`${pad}zam. ul. Długa 5, 00-001 Warszawa`, `${pad}zam. ${A}, ${KOD} ${C}`],
    [`(${' '.repeat(200)}Urząd Miasta, ul. Długa 5`, `(${' '.repeat(200)}Urząd Miasta, ul. Długa 5`],
    [`Urząd Miasta,${' '.repeat(200)}ul. Długa 5`, `Urząd Miasta,${' '.repeat(200)}ul. Długa 5`],
    [`Urząd Miasta, ul.${' '.repeat(200)}Długa 5,${' '.repeat(100)}00-001 Warszawa`, `Urząd Miasta, ul.${' '.repeat(200)}Długa 5,${' '.repeat(100)}00-001 Warszawa`],
    // pusty początek wiersza liczony od prawdziwego początku wiersza, nie od okna
    [`Urząd Miasta\n${' '.repeat(300)}ul. Długa 5`, `Urząd Miasta\n${' '.repeat(300)}ul. Długa 5`],
    // samotny „\r” w wierszu nie jest początkiem wiersza dla nazwy instytucji
    ['Jan Kowalski, przedstawiciel,\rUrząd Miasta, ul. Długa 5, 00-001 Warszawa', `${N}, przedstawiciel,\rUrząd Miasta, ${A}, ${KOD} ${C}`],
  ]);
});
test('G7 po weryfikacji: adresy siedzib zostają jawne przy oknie i nagłówku po adresie poprzedniego bloku', () => {
  const pad = 'Pismo w sprawie wniosku złożonego w ubiegłym miesiącu przez stronę postępowania. '.repeat(4);
  const keep = [
    `${pad}spotkanie w sali 214, budynek przy ul. Królewskiej 27`,
    'Wydział Komunikacji\nul. Długa 5\n00-001 Warszawa\nWydział Geodezji\nul. Krótka 7\n00-002 Warszawa',
    'Urząd Gminy\nul. Lipowa 9\nReferat Podatków\nul. Lipowa 11',
    'Ośrodek Pomocy Społecznej, ul. Słoneczna 4, 05-500 Piaseczno; Powiatowy Urząd Pracy, ul. Polna 8, 05-500 Piaseczno',
    `${' '.repeat(250)}Urząd Miasta, ul. Długa 5, 00-001 Warszawa`,
    `Komenda Powiatowa Policji,${'\t'.repeat(150)}ul. Kościuszki 3`,
    `${'x'.repeat(400)}. Kuratorium Oświaty, ul. Wały Chrobrego 4, 70-502 Szczecin`,
    'Szpital Wojewódzki\nul. Szpitalna 1\nPrzychodnia Specjalistyczna\nul. Szpitalna 3\nArchiwum Zakładowe\nul. Szpitalna 5',
    `${pad}; Izba Skarbowa, ul. Wojska Polskiego 10, 90-001 Łódź; Zarząd Dróg, ul. Kolejowa 2, 90-002 Łódź`,
    'Departament Rolnictwa\nul. Wspólna 30\n\nInstytut Badawczy\nul. Rakowiecka 32',
    '(Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1) i (Spółdzielnia Mieszkaniowa „Zgoda”, ul. Wspólna 2)',
    'Prokuratura Rejonowa\nul. Ogrodowa 51\n90-001 Łódź\nKomisariat Policji\nul. Ogrodowa 53\n90-001 Łódź',
    `${pad.replace(/\. /g, ', ')}. Urząd Stanu Cywilnego, ul. Andersa 5, 00-159 Warszawa`,
    'Inspektorat Pracy\nul. Kolejowa 4\n00-001 Warszawa\n\nDelegatura Inspektoratu\nul. Kolejowa 6\n00-001 Warszawa',
    `${pad}(Szkoła Podstawowa nr 5, ul. Szkolna 12)`,
  ];
  masked(keep.map((s) => [s, s]));
});

// ── Ewaluacja, grupa G7: adres firmy jednoosobowej i nierozpoznanej osoby pod nazwą „instytucji” ──
test('G7 regresja: słaby człon (szkoła, ośrodek, przychodnia…) bez znacznika placówki publicznej albo z ogonem właściciela nie robi siedziby', () => {
  const owners = [
    'Szkoła Jazdy KOWALSKI',
    'SZKOŁA JAZDY KOWALSKI',
    'Ośrodek Szkolenia Kierowców NOWAK',
    'Szkoła Jazdy Lis',
    'Szkoła Jazdy Wróbel',
    'Szkoła Tańca Sowa',
    'Przychodnia Weterynaryjna Wilk',
    'Akademia Piłkarska Wilk',
    'Ośrodek Szkolenia Kierowców KOS',
    'Szkoła Językowa MAZUR',
    'Instytut Urody NOWAKOWSKA',
    'Instytut Psychoterapii Ptak',
    'Przychodnia Rodzinna Ptakowie',
    'Żłobek Domowy Ewy',
    'Przedszkole Niepubliczne u Ani',
    // ogon właściciela przed dopowiedzeniem miejscowości odbiera znacznik „w Lublinie”
    'Szkoła Jazdy Lis w Lublinie',
  ];
  for (const name of owners) {
    expect(redactPII(`${name}\nul. Lipowa 8\n20-001 Lublin`).redacted, name).toBe(`${name}\n${A}\n${KOD} ${C}`);
    // miejscowość po „w” w tym samym wierszu co adres zakrywa przebieg miejscowości, jak przed strażnikiem
    expect(redactPII(`${name}, ul. Lipowa 8, 20-001 Lublin`).redacted, name).toBe(`${name.replace(/ w Lublinie$/u, ` w ${C}`)}, ${A}, ${KOD} ${C}`);
  }
});
test('G7 regresja: osoba w postaci „Imię Nazwisko” nad blokiem albo etykieta „Dla:” w bloku blokuje strażnika siedziby', () => {
  masked([
    ['Dla:\nKwame Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin', 'Dla:\nKwame Zięba-Kot\nWydział Komunikacji\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
    ['Kwame Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin', `Kwame Zięba-Kot\nWydział Komunikacji\n${A}\n${KOD} ${C}`],
    // imię ze słownika („Marianna”): osoba zakryta w całości, adres pod nią też
    ['Dla:\nMarianna Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin', `Dla:\n${N}\nWydział Komunikacji\n${A}\n${KOD} ${C}`],
    ['Marianna Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin', `${N}\nWydział Komunikacji\n${A}\n${KOD} ${C}`],
    ['Adresat:\nUrząd Skarbowy\nul. Lipowa 8', `Adresat:\nUrząd Skarbowy\n${A}`],
    ['Do:\nWydział Komunikacji, ul. Lipowa 8', `Do:\nWydział Komunikacji, ${A}`],
  ]);
});
test('G7 regresja, kontrola precyzji: placówka publiczna ze słabym członem i urzędy dalej jawne', () => {
  const keep = [
    'Szkoła Podstawowa nr 5 im. Marii Konopnickiej\nul. Lipowa 8\n20-001 Lublin',
    'Przedszkole Miejskie nr 3 w Turku\nul. Lipowa 8\n20-001 Lublin',
    'Przychodnia SP ZOZ w Kole\nul. Lipowa 8\n20-001 Lublin',
    'Miejski Ośrodek Pomocy Społecznej\nul. Lipowa 8\n20-001 Lublin',
    'Szpital Bielański\nul. Cegłowska 80\n01-809 Warszawa',
    'Oddział ZUS\nul. Lipowa 8\n20-001 Lublin',
    'Urząd Skarbowy Lublin-Wschód\nul. Lipowa 8',
    'URZĄD SKARBOWY\nul. Lipowa 8\n20-001 Lublin',
    'Dzielnica Mokotów\nWydział Obsługi Mieszkańców\nul. Rakowiecka 25/27\n02-517 Warszawa',
    'Szkoła Podstawowa nr 5 im. Marii Konopnickiej, ul. Lipowa 8, 20-001 Lublin',
    'Przedszkole Miejskie nr 3 w Turku, ul. Lipowa 8',
  ];
  masked(keep.map((s) => [s, s]));
  for (const t of [...keep, 'Szkoła Jazdy KOWALSKI\nul. Lipowa 8\n20-001 Lublin', 'Dla:\nMarianna Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin']) {
    for (const opts of [undefined, { pseudonyms: true }]) {
      const once = redactPII(t, opts).redacted;
      expect(redactPII(once, opts).redacted, t).toBe(once);
    }
  }
});
test('G7 regresja, kontrola precyzji po weryfikacji: organ nad urzędem, dzielnica po łączniku, skróty urzędów i znacznik wersalikami zostają jawne', () => {
  const tail = '\nul. Lipowa 8\n20-001 Lublin';
  const keep = [
    // wiersz nad nagłówkiem: organ albo nazwa instytucji z przymiotnikiem, nie „Imię Nazwisko”
    'Prezydent Miasta\nWydział Komunikacji',
    'Wójt Gminy\nUrząd Gminy',
    'Starosta Lubelski\nWydział Komunikacji',
    'Poczta Polska\nOddział Regionalny',
    'Straż Miejska\nWydział Prewencji',
    'Wody Polskie\nZarząd Zlewni',
    // „Miasto-Dzielnica” przy mocnym członie to jednostka terenowa, nie nazwisko dwuczłonowe
    'Urząd Skarbowy Warszawa-Targówek',
    'Urząd Skarbowy Kraków-Prądnik',
    'Sąd Rejonowy Poznań-Grunwald',
    'URZĄD SKARBOWY WARSZAWA-WAWER',
    // skrót wersalikami albo pisany mieszanie przy mocnym członie
    'Oddział PKO',
    'Delegatura NIK',
    'Oddział PFRON',
    'Oddział Regionalny ARiMR',
    // znacznik placówki publicznej niezależnie od wielkości liter
    'SZKOŁA PODSTAWOWA NR 5',
    'Szkoła Podstawowa Nr 12',
    'PRZEDSZKOLE MIEJSKIE NR 3',
  ].map((s) => s + tail);
  masked(keep.map((s) => [s, s]));
  // ogon właściciela dalej zakrywa adres mimo tych wyjątków
  masked([
    [`Szkoła Jazdy KOWALSKI nr 2${tail}`, `Szkoła Jazdy KOWALSKI nr 2\n${A}\n${KOD} ${C}`],
    [`SZKOŁA JAZDY KOWALSKI W LUBLINIE${tail}`, `SZKOŁA JAZDY KOWALSKI W LUBLINIE\n${A}\n${KOD} ${C}`],
    [`Gabinet Weterynaryjny Wilk w Kole${tail}`, `Gabinet Weterynaryjny Wilk w Kole\n${A}\n${KOD} ${C}`],
    [`Oddział NOWAK${tail}`, `Oddział NOWAK\n${A}\n${KOD} ${C}`],
  ]);
});

test('dane o zdrowiu (G9): kotwica w zdaniu bez konkretnej osoby zostawia tekst jawny', () => {
  for (const t of [
    'Kod choroby J18.9 oznacza zapalenie płuc, nieokreślone.',
    'Osoba, która choruje na cukrzycę, może skorzystać z ulgi.',
    'Lekarz zalecił leki przeciwbólowe, np. ibuprofen 200 mg.',
    'Choroby współistniejące: brak danych. Pacjent wypisany.',
    'Rozpoznanie E11 nie jest wymagane do refundacji.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  expect(redactPII('Lekarz zalecił mu sertralinę 50 mg dziennie.').redacted).toBe('Lekarz zalecił mu [DANE O ZDROWIU].');
  expect(redactPII('Pracownik dostarczył zaświadczenie z kodem choroby F32.').redacted).toBe(
    'Pracownik dostarczył zaświadczenie z kodem choroby [DANE O ZDROWIU].',
  );
});
test('G1 trzecia weryfikacja: kody wszystkich izb, długa nazwa izby, wpis w drugim wierszu, myślnik', () => {
  masked([
    ['radca prawny Jan Nowak (LB-1234)', `radca prawny ${N} (${U})`],
    ['Mariusz Kos\nradca prawny, LB-1231', `${N}\nradca prawny, ${U}`],
    ['radca prawny Jan Nowak (BK-1234)', `radca prawny ${N} (${U})`],
    ['adwokat Anna Nowak, KRK/Adw/2345', `adwokat ${N}, ${U}`],
    [
      'Radca prawny Jan Nowak, nr wpisu na listę radców prawnych OIRP w Warszawie: WA-1234',
      `Radca prawny ${N}, nr wpisu na listę radców prawnych OIRP w Warszawie: ${U}`,
    ],
    ['Adwokat Jan Nowak, nr wpisu na listę adwokatów ORA w Lublinie: LUB/Adw/456', `Adwokat ${N}, nr wpisu na listę adwokatów ORA w Lublinie: ${U}`],
    [
      'Radca prawny Jan Nowak, wpis na listę radców prawnych OIRP w Krakowie pod nr KR/1234',
      `Radca prawny ${N}, wpis na listę radców prawnych OIRP w Krakowie pod nr ${U}`,
    ],
    [
      'Radca prawny Jan Nowak, wpisany na listę radców prawnych OIRP w Krakowie pod nr KR/1234.',
      `Radca prawny ${N}, wpisany na listę radców prawnych OIRP w Krakowie pod nr ${U}.`,
    ],
    ['Adwokat Jan Kowalski\nNr wpisu: KR-1234', `Adwokat ${N}\nNr wpisu: ${U}`],
    ['Radca prawny Jan Kowalski\nNR WPISU: WA-1234', `Radca prawny ${N}\nNR WPISU: ${U}`],
    // z osobą to podpis, także przed myślnikiem z dalszym tekstem
    ['radca prawny Jan Nowak, WA-1234 – pełnomocnik powoda', `radca prawny ${N}, ${U} – pełnomocnik powoda`],
    ['Radca prawny, WA-1234 -', `Radca prawny, ${U} -`],
  ]);
  keep([
    'Kancelaria radcy prawnego, KR-2026 - plan pracy na rok.',
    'Kancelaria radcy prawnego, KR-2026 – plan pracy na rok.',
    'Radca prawny, WA-1234 - aplikacja 2026 r.',
    'Radca prawny, WA-1234 – aplikacja 2026 r.',
    'Adwokat, KR-2026 — plan',
    'NR WPISU: WA-1234',
    'Adwokat przyjął sprawę\nNr wpisu: KR-1234',
  ]);
  // pusta linia przerywa blok podpisu, a wpis do innego rejestru to nie numer zawodowy
  expect(redactPII('Radca prawny Jan Kowalski\n\nNr wpisu: WA-1234').redacted).not.toContain(U);
  expect(redactPII('Adwokat Jan Kowalski\nNr wpisu do CEIDG: KR-1234').redacted).toContain('KR-1234');
  expect(redactPII('adwokat Jan Nowak, LB-1234 to sygnatura').redacted).not.toContain(U);
});
test('G1 końcowa weryfikacja: zawód z kodem izby bez numeru wpisu zostaje jawny', () => {
  keep([
    'Adwokat, LB-2026 - harmonogram szkoleń.',
    'Radca prawny: BK-2025 – sprawozdanie roczne.',
    'Kancelaria adwokacka, KRK-2024 - lista spraw.',
    'Adwokat przegląda akta\nNr wpisu: KR-1234',
    'Wpis na listę obecności pod nr LB-12 sporządził sekretarz.',
    'Radca prawny złożył wniosek o wpis na listę rzeczników patentowych pod nr KR-2020 sprawy.',
    'Faktura LB-1234 za usługi radcy prawnego.',
    'Notariusz, PO-2024 - protokół z posiedzenia.',
    'Formularz BK-1234 dla radcy prawnego wypełnia sekretariat.',
    'Nr wpisu na listę radców prawnych OIRP w Lublinie: LB-1234',
    'Adwokat, KRK/Adw/2345 – to przykład oznaczenia w regulaminie.',
  ]);
  // lista spoza zawodu („uczestników szkolenia”, „obecności”) to nie lista radców ani adwokatów
  for (const t of [
    'Radca prawny Jan Kowalski\nNumer wpisu na listę uczestników szkolenia: WA-1234',
    'Radca prawny Jan Kowalski, nr wpisu na listę obecności: WA-1234 - sala 2',
    'Adwokat Jan Kowalski\nNr wpisu do rejestru: LB-1234',
    'Radca prawny Jan Kowalski\nTel. LB-1234 wewn. 12',
    'Sala BK-12 – adwokat Jan Nowak prowadzi szkolenie.',
  ])
    expect(redactPII(t).redacted, t).not.toContain(U);
  masked([
    [
      'Radca prawny Jan Nowak, nr wpisu na listę Okręgowej Izby Radców Prawnych w Lublinie: LB-1231',
      `Radca prawny ${N}, nr wpisu na listę Okręgowej Izby Radców Prawnych w Lublinie: ${U}`,
    ],
    ['Adwokat Ewa Lis, wpisana na listę ORA w Lublinie pod nr LUB/Adw/456.', `Adwokat ${N}, wpisana na listę ORA w Lublinie pod nr ${U}.`],
  ]);
});

test('dane o zdrowiu G9: etykieta ICD-10, rozpoznania w wierszach karty, lek spoza słownika, „choruje na”, CRLF (regresja, idempotencja)', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    ['ICD-10: K21.0', `ICD-10: ${Z}`],
    ['Rozpoznanie: ICD10 F32.1', `Rozpoznanie: ${Z}`],
    ['Pracownik leczony z powodu S82.6.', `Pracownik leczony z powodu ${Z}.`],
    ['Pacjent: Jan Nowak\nRozpoznanie:\nNiewydolność serca\nMigotanie przedsionków', `Pacjent: [IMIĘ I NAZWISKO]\nRozpoznanie:\n${Z}\n${Z}`],
    ['Przyjmuje Duphaston 10 mg 2 x dziennie.', `Przyjmuje ${Z}.`],
    ['Syn wnioskodawcy choruje na chorobę dwubiegunową.', `Syn wnioskodawcy choruje na ${Z}.`],
    ['Pracownik przeszedł operację kręgosłupa w marcu.', `Pracownik przeszedł ${Z} w marcu.`],
    ['Pani Nowak jest w 5. miesiącu ciąży.', `Pani [IMIĘ I NAZWISKO] jest ${Z}.`],
    ['Zalecenia przy wypisie:\r\nmesalazyna 1 g\r\ninsulina aspart\r\nkontrola', `Zalecenia przy wypisie:\r\n${Z}\r\n${Z}\r\nkontrola`],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
  for (const t of ['Pacjenci, którzy chorują na astmę, mogą otrzymać refundację.', 'Pacjent przyjmuje leki w obecności pielęgniarki.', 'Ulotka: przyjmuje się 500 mg dwa razy dziennie.'])
    expect(redactPII(t).redacted, t).toBe(t);
});

test('ewaluacja G6: forma imienia będąca słowem z nazwiskiem-homografem w dopełniaczu, oboczność ą→ę (regresja, idempotencja)', () => {
  masked([
    ['Akt małżeństwa Marty Sowy i Marka Sowy, zawartego w Krakowie.', `Akt małżeństwa ${N} i ${N}, zawartego w Krakowie.`],
    ['Wniosek Marty Kowal i Marka Kowala został złożony.', `Wniosek ${N} i ${N} został złożony.`],
    ['Wniosek Marty Lis i Marka Lisa został złożony.', `Wniosek ${N} i ${N} został złożony.`],
    ['Pismo od Marka Sowy z 3 marca.', `Pismo od ${N} z 3 marca.`],
    ['Pismo dla Arka Wilka.', `Pismo dla ${N}.`],
    ['Spotkanie u Ani Lis.', `Spotkanie u ${N}.`],
    ['Rozprawa z udziałem Ani Sowy.', `Rozprawa z udziałem ${N}.`],
    ['Raport przygotował zespół Marka Lisa.', `Raport przygotował zespół ${N}.`],
    ['Pozew Marka Gołębia.', `Pozew ${N}.`],
    ['Wniosek Marka Zająca został przyjęty.', `Wniosek ${N} został przyjęty.`],
    ['Rozmowa z Markiem Gołębiem i Janem Dębem.', `Rozmowa z ${N} i ${N}.`],
    ['Pismo przekazano Janowi Gołębiowi.', `Pismo przekazano ${N}.`],
    ['Pozew Jana Dęba.', `Pozew ${N}.`],
  ]);
  for (const t of ['Pismo od Marka Sowy z 3 marca.', 'Akt małżeństwa Marty Sowy i Marka Sowy, zawartego w Krakowie.']) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
  keep([
    'Pismo od Marka do piątku.',
    'Gniazdo sowy i lisa w lesie.',
    'Msza w kościele pw. Najświętszej Maryi Panny.',
    // bez kotwicy przed parą i marka w mianowniku
    'Marka Sowy nie znam.',
    'Sprzedaż w sklepie: Marka Sowa, cena 5 zł.',
    // sam homograf bez imienia
    'Dąb rośnie w parku, a gołębie siedzą na dachu.',
    // przyimek lub pismo przed parą, ale drugi wyraz nie jest homografem w dopełniaczu
    'Według Arka Noego legendy ludzie przetrwali.',
    'Czytanie od Marka Ewangelii.',
    'Mecz z udziałem Arka Gdynia.',
    'Spotkanie u Ani w poniedziałek.',
    'Od Witka do witki.',
    // „ani” jako spójnik i „marka” jako słowo pospolite
    'Ani Lis, ani Wilk nie byli winni.',
    'Nie było ani Lisa, ani Wilka.',
    'Wniosek dotyczący marki Sowa.',
    // homograf w złym przypadku lub rodzaju po kotwicy
    'Dla Ani Gołębie przyniosły list.',
    'U Ani Wilka nie było.',
    'Wniosek do Marka Lis.',
    'Pozew Ani Sowa.',
    'Od Marka Gołąb poleciał.',
    // oboczność ą→ę bez imienia
    'Rosną tu Dęby i Gołębie.',
    'Gołębia Pocztowego wypuszczono od Marka.',
  ]);
});

test('G7: miasto przed ulicą siedziby zostaje jawne jak sama ulica', () => {
  keep([
    'Urząd Miasta Łodzi, ul. Piotrkowska 104, 90-926 Łódź',
    'Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2',
    'Starostwo Powiatowe Turek, ul. Kaliska 59',
    'Wydział Komunikacji, ul. Polna 3, Turek',
    // kilka siedzib w jednym akapicie: kropka po „ul.” nie zaczyna nazwy następnej instytucji
    'Urząd Miasta Łodzi, ul. Piotrkowska 104, 90-926 Łódź. Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2. Starostwo Powiatowe Turek, ul. Kaliska 59.',
  ]);
  // Adres osoby dalej znika razem z miastem: samo miasto, osoba przed nim, lokal przy instytucji.
  masked([
    ['Turek, ul. Kaliska 59', `${C}, ${A}`],
    ['Jan Turek, ul. Kaliska 59', `${N}, ${A}`],
    ['Lokal w Poznaniu, ul. Długa 5', `Lokal w ${C}, ${A}`],
    ['Starostwo Powiatowe Turek, ul. Kaliska 59 m. 4', `Starostwo Powiatowe ${C}, ${A}`],
    ['Parafia pw. św. Stanisława Kalisz, ul. Polna 3', `Parafia pw. św. Stanisława ${C}, ${A}`],
  ]);
});
test('G7: miejscowość między ulicą siedziby a kodem pocztowym', () => {
  keep([
    'Instytut Badawczy Leśnictwa, ul. Braci Leśnej 3, Sękocin Stary, 05-090 Raszyn.',
    'Instytut Badawczy Leśnictwa\nul. Braci Leśnej 3\nSękocin Stary\n05-090 Raszyn',
  ]);
  masked([
    // imię i nazwisko w miejscu miejscowości to nie siedziba
    ['Urząd Gminy, ul. Polna 3, Jan Nowak, 05-090 Raszyn', `Urząd Gminy, ul. Polna 3, ${N}, ${KOD} ${C}`],
    ['Jan Kowalski\nul. Braci Leśnej 3\nSękocin Stary\n05-090 Raszyn', `${N}\n${A}\nSękocin Stary\n${KOD} ${C}`],
  ]);
});
test('G7: numer mieszkania słownie wchodzi do maski adresu', () => {
  masked([
    ['Spółdzielnia Mieszkaniowa Lipa\nul. Polna 3 mieszkania 14', `Spółdzielnia Mieszkaniowa Lipa\n${A}`],
    ['Spółdzielnia Mieszkaniowa Lipa, ul. Polna 3 mieszkania 14', `Spółdzielnia Mieszkaniowa Lipa, ${A}`],
    ['Zamieszkały: ul. Polna 3 mieszkania 14', `Zamieszkały: ${A}`],
    ['Zamieszkały: ul. Polna 3 mieszkaniu 14', `Zamieszkały: ${A}`],
    ['Zamieszkały: ul. Polna 3 lokalu 14', `Zamieszkały: ${A}`],
    ['Jan Kowalski zam. ul. Polna 3 mieszkanie 14, Turek', `${N} zam. ${A}, ${C}`],
    ['zam. Jana Pawła II 14 mieszkania 3, Kraków', `zam. ${A}, ${C}`],
    ['Adres: Tomasza Mazura 12 mieszkanie 4', `Adres: ${A}`],
  ]);
  // Lokal słownie przed liczebnikiem w prozie to podmiot zdania, a słowo bez kotwicy adresu nie robi adresu.
  masked([
    ['Przy ul. Długiej 5 mieszkania 12 lat stały puste.', `Przy ${A} mieszkania 12 lat stały puste.`],
    ['Kupił od Jana Nowaka 2 mieszkania 3 lata temu.', `Kupił od ${N} 2 mieszkania 3 lata temu.`],
  ]);
});
test('G7 weryfikacja: pułapki wokół siedziby, miejscowości przed kodem i lokalu słownie', () => {
  // Siedziby z miastem w nazwie i miejscowością przed kodem zostają jawne.
  keep([
    'Urząd Skarbowy w Turku, ul. Kaliska 59, 62-700 Turek',
    'Sąd Rejonowy dla Łodzi-Śródmieścia, ul. Kopcińskiego 56, 90-928 Łódź',
    'Urząd Gminy Raszyn, ul. Szkolna 2a, 05-090 Raszyn',
    'Prokuratura Rejonowa w Kole, ul. Sienkiewicza 1',
    'Wojewódzki Inspektorat Ochrony Środowiska w Lublinie, ul. Obywatelska 13',
    'Urząd Miasta Zielona Góra, ul. Podgórna 22, 65-424 Zielona Góra',
    'Urząd Gminy Nadarzyn, ul. Mszczonowska 24, Nadarzyn, 05-830 Nadarzyn',
    'Urząd Skarbowy, ul. Polna 3, Zielona Góra, 65-001 Zielona Góra',
    // „mieszkania/lokalu N” bez ulicy przed nim to proza, nie adres
    'Spółdzielnia sprzedała 14 mieszkania 2 lata temu.',
    'Sprzedano 3 mieszkania 14 osobom.',
    'Lokalu 5 nie ma w ewidencji.',
    'Pismo z dnia 3 lutego dotyczy mieszkania 14.',
  ]);
  masked([
    // słowo lokalu bez numeru, z metrażem albo z liczbą pokoi zostaje poza maską
    ['ul. Polna 3 mieszkanie 3-pokojowe na sprzedaż', `${A} mieszkanie 3-pokojowe na sprzedaż`],
    ['ul. Polna 3 mieszkania 45 m2', `${A} mieszkania 45 m2`],
    ['Biuro przy ul. Polnej 3 mieszkania nie wynajmuje.', `Biuro przy ${A} mieszkania nie wynajmuje.`],
    ['Uchwała nr 3 w sprawie lokalu 14 przy ul. Polnej 3.', `Uchwała nr 3 w sprawie lokalu 14 przy ${A}.`],
    // samo nazwisko w miejscu miejscowości to osoba, więc kod pocztowy nie należy do siedziby
    ['Urząd Gminy, ul. Polna 3, Nowak Kowalski, 05-090 Raszyn', `Urząd Gminy, ul. Polna 3, ${N}, ${KOD} ${C}`],
    ['Urząd Gminy, ul. Polna 3, Kowalska, 05-090 Raszyn', `Urząd Gminy, ul. Polna 3, ${N}, ${KOD} ${C}`],
    // jawna siedziba w zdaniu wcześniej nie odsłania adresu osoby w następnym
    ['Ośrodek Pomocy Społecznej w Turku, ul. Kaliska 59. Pani Nowak, Turek, ul. Polna 3.', `Ośrodek Pomocy Społecznej w Turku, ul. Kaliska 59. Pani ${N}, ${C}, ${A}.`],
    ['Kancelaria Jan Kowalski Turek, ul. Kaliska 59', `Kancelaria ${N} ${C}, ${A}`],
    ['Pan Jan Nowak, Urząd Miasta Łodzi, ul. Piotrkowska 104 m. 5', `Pan ${N}, Urząd Miasta ${C}, ${A}`],
  ]);
});

// ── Klasa 1 serii 2: osoba potwierdzona w piśmie zakryta też w innych wzmiankach ──
test('rozlanie osoby: samo nazwisko w odmianie, wersalikami i z inicjałem', () => {
  masked([
    // homograf (Sowa, Wróbel) w środku zdania i na liście po dwukropku
    [
      'Głos zabrała radna Elżbieta Sowa. Radny Kmieć poparł wniosek radnej Sowy. Wstrzymała się (1): Sowa.',
      `Głos zabrała radna ${N}. Radny ${N} poparł wniosek radnej ${N}. Wstrzymała się (1): ${N}.`,
    ],
    ['Przewodniczący udzielił głosu radnemu Tomaszowi Wróblowi. Na wniosek radnego Wróbla głosowano imiennie.', `Przewodniczący udzielił głosu radnemu ${N}. Na wniosek radnego ${N} głosowano imiennie.`],
    // inicjał imienia przed nazwiskiem i nazwisko dwuczłonowe w podpisie tabeli
    ['| 1 | Anna Kmieć | pracownik |\n| 2 | Barbara Sikora-Wójcik | asystent |\nPodpisy: A. Kmieć, B. Sikora-Wójcik', `| 1 | ${N} | pracownik |\n| 2 | ${N} | asystent |\nPodpisy: ${N}, ${N}`],
    // wersaliki obok inicjału albo imienia
    ['Dyżur: lek. Ryszard Wilk\nZASTĘPSTWO: WILK R.', `Dyżur: lek. ${N}\nZASTĘPSTWO: ${N}`],
    ['Kierownik: Beata Konieczna\nPieczęć: BEATA KONIECZNA', `Kierownik: ${N}\nPieczęć: ${N}`],
    // obce imię spoza słownika przed nazwiskiem osoby z pisma; imię ze słownika („Oliwiera”) w masce
    ['Małoletni: Kamil Zając.\nKwamego Zająca, urodzonego 2016 r.', `Małoletni: ${N}.\nKwamego ${N}, urodzonego 2016 r.`],
    ['Małoletni: Kamil Zając.\nOliwiera Zająca, urodzonego 2016 r.', `Małoletni: ${N}.\n${N}, urodzonego 2016 r.`],
  ]);
});
test('rozlanie osoby: samo imię w odmianie, wołacz i zdrobnienie', () => {
  masked([
    ['- Jakub Wrona, syn\n- Aleksandra Wrona, córka\nKuba odrabia lekcje. Ojciec Kuby płaci alimenty. Ola recytowała wiersz.', `- ${N}, syn\n- ${N}, córka\n${N} odrabia lekcje. Ojciec ${N} płaci alimenty. ${N} recytowała wiersz.`],
    ['Szanowny Panie Henryku,\nodpowiadam na pismo.\nHenryk Baran', `Szanowny Panie ${N},\nodpowiadam na pismo.\n${N}`],
    ['Uczeń: Bartosz Nowicki. Bartek ma własny pokój. Rozmowa z Bartkiem trwała godzinę.', `Uczeń: ${N}. ${N} ma własny pokój. Rozmowa z ${N} trwała godzinę.`],
    // pismo potoczne: małe litery w wołaczu i podpisie
    ['Zgłasza: Piotr Wiśniewski 🙂\ndzieki wielkie panie piotrze, pozdrawiam', `Zgłasza: ${N} 🙂\ndzieki wielkie panie ${N}, pozdrawiam`],
    // imię i nazwisko złamane końcem wiersza scala się w jedną maskę
    ['Uczestnik Stanisław\nMichalik nie stawił się. Stanisław Michalik przeprosił.', `Uczestnik ${N} nie stawił się. ${N} przeprosił.`],
  ]);
});
test('rozlanie osoby: inicjały jednej osoby i login z imienia i nazwiska', () => {
  masked([
    ['Obecni: Patrycja Lorenc, Marcin Lorenc.\n1. P.L. złoży wniosek.\n2. M.L. potwierdzi przelew.', `Obecni: ${N}, ${N}.\n1. ${N} złoży wniosek.\n2. ${N} potwierdzi przelew.`],
    ['Komisja: Krystyna Bąk, Marek Kurek.\nDyżury: 7–11 lipca – KB, 14–18 lipca – MK.', `Komisja: ${N}, ${N}.\nDyżury: 7–11 lipca – ${N}, 14–18 lipca – ${N}.`],
    [
      'Zgłaszający: amazur (Agnieszka Mazur)\nKomentarz 08:20, amazur: dalej nie działa\nPrzekazuję do @kzielinska (Katarzyna Zielińska).',
      `Zgłaszający: [LOGIN] (${N})\nKomentarz 08:20, [LOGIN]: dalej nie działa\nPrzekazuję do @[LOGIN] (${N}).`,
    ],
  ]);
});
test('rozlanie osoby: ta sama etykieta pseudonimu co nasiono', () => {
  expect(redactPII('Radna Elżbieta Sowa i radny Jan Kmieć. Głos zabrała radna Sowa, potem Jan.', P).redacted).toBe(
    'Radna [OSOBA-A] i radny [OSOBA-B]. Głos zabrała radna [OSOBA-A], potem [OSOBA-B].',
  );
  expect(redactPII('Jakub Wrona, syn. Kuba choruje.', P).redacted).toBe('[OSOBA-A], syn. [OSOBA-A] choruje.');
});
test('rozlanie osoby: bez nasiona, patron, homograf i nazwa rzeczy zostają', () => {
  keep([
    // samo imię bez osoby w piśmie
    'Jan przyszedł do urzędu. Wniosek złożył Jan.',
    'Kuba odrabia lekcje, a Ola recytuje wiersze.',
  ]);
  masked([
    // patron ulicy i szkoły o imieniu osoby z pisma
    ['Wnioskodawca Jan Kowalski mieszka przy ul. Jana Pawła II 5. Jan stawił się.', `Wnioskodawca ${N} mieszka przy ${A}. ${N} stawił się.`],
    ['Wnioskodawczyni Maria Nowak. Szkoła Podstawowa im. Marii Konopnickiej.', `Wnioskodawczyni ${N}. Szkoła Podstawowa im. Marii Konopnickiej.`],
    ['Świadek Paweł Kowalczyk. Według listu św. Pawła do Koryntian.', `Świadek ${N}. Według listu św. Pawła do Koryntian.`],
    // homograf jako zwykłe słowo: na początku zdania, małą literą, po etykiecie pola
    ['Radna Elżbieta Sowa zabrała głos. Sowa siedziała na drzewie, a na dachu sowa.', `Radna ${N} zabrała głos. Sowa siedziała na drzewie, a na dachu sowa.`],
    ['Radny Tomasz Wróbel zgłosił wniosek. Wróbel na dachu. Na dachu wróble.', `Radny ${N} zgłosił wniosek. Wróbel na dachu. Na dachu wróble.`],
    ['Obecna Anna Wrona. Ola recytowała wiersz o tym, jak wrona zgubiła ser.', `Obecna ${N}. Ola recytowała wiersz o tym, jak wrona zgubiła ser.`],
    ['Uczestnik Jan Grzyb zgłosił zalanie. W piwnicy pojawił się grzyb. Grzyb rośnie po ulewie.', `Uczestnik ${N} zgłosił zalanie. W piwnicy pojawił się grzyb. Grzyb rośnie po ulewie.`],
    ['Kierownik Marek Kowal przyjął wniosek.\nZawód: Kowal', `Kierownik ${N} przyjął wniosek.\nZawód: Kowal`],
    // nazwa rzeczy z nazwiskiem, region, państwo, data
    ['Strona Agnieszka Lis. Hotel Lis w Zakopanem.', `Strona ${N}. Hotel Lis w Zakopanem.`],
    ['Zgłasza Agnieszka Mazur. Zespół jedzie na Mazury.', `Zgłasza ${N}. Zespół jedzie na Mazury.`],
    ['Wnioskodawca Jakub Nowak wyjechał na Kubę.', `Wnioskodawca ${N} wyjechał na Kubę.`],
    ['Pani Maja Kowalska przyszła. Święto 3 Maja.', `Pani ${N} przyszła. Święto 3 Maja.`],
    // gołe wersaliki poza miejscem osoby to skrót
    ['Uczestnicy: Marek Zieliński.\nProjekt do akceptacji MZ.', `Uczestnicy: ${N}.\nProjekt do akceptacji MZ.`],
  ]);
});

// ── Klasa 1 serii 2, poprawki po weryfikacji: rozlanie nie zakrywa miejsc, nazw, skrótów i słów ──
test('rozlanie osoby: kraj, kraina i miejscowość o brzmieniu nazwiska zostają', () => {
  masked([
    ['Pan Marek Włoch złożył wniosek. Wyjazd służbowy do Włoch trwał tydzień.', `Pan ${N} złożył wniosek. Wyjazd służbowy do Włoch trwał tydzień.`],
    ['Pani Ewa Czech złożyła reklamację. Towar z Czech dotarł uszkodzony, w Czechach był tańszy.', `Pani ${N} złożyła reklamację. Towar z Czech dotarł uszkodzony, w Czechach był tańszy.`],
    ['Pan Jan Węgier złożył wniosek. Delegacja z Węgier przyjedzie w maju.', `Pan ${N} złożył wniosek. Delegacja z Węgier przyjedzie w maju.`],
    ['Agnieszka Mazur złożyła wniosek o urlop. Planuje wakacje na Mazurach.', `${N} złożyła wniosek o urlop. Planuje wakacje na Mazurach.`],
    ['Pani Anna Kaszuba złożyła wniosek. Planuje urlop na Kaszubach.', `Pani ${N} złożyła wniosek. Planuje urlop na Kaszubach.`],
    ['Pan Tomasz Wielkopolski złożył wniosek. Pracuje w Wielkopolsce od lat.', `Pan ${N} złożył wniosek. Pracuje w Wielkopolsce od lat.`],
    ['Pan Piotr Bielski złożył wniosek. Od lat mieszka w Bielsku.', `Pan ${N} złożył wniosek. Od lat mieszka w Bielsku.`],
    ['Pan Jan Kowal złożył wniosek. Od lat pracuje w Kowalach.', `Pan ${N} złożył wniosek. Od lat pracuje w Kowalach.`],
    ['Pan Jan Polak złożył skargę. Każdy Polak ma prawo do informacji. Polaków jest 38 mln.', `Pan ${N} złożył skargę. Każdy Polak ma prawo do informacji. Polaków jest 38 mln.`],
    ['Pan Jan Zawada złożył wniosek. Chodzi o wieś Zawada w gminie Pilzno.', `Pan ${N} złożył wniosek. Chodzi o wieś Zawada w gminie Pilzno.`],
    // miejscownik -owie po „w” to miejscowość, nie liczba mnoga nazwiska
    ['Pan Jan Rak złożył wniosek. Mecz w Rakowie odbędzie się w sobotę.', `Pan ${N} złożył wniosek. Mecz w Rakowie odbędzie się w sobotę.`],
    ['Pan Adam Sokół złożył wniosek. Oddział w Sokołowie jest zamknięty.', `Pan ${N} złożył wniosek. Oddział w Sokołowie jest zamknięty.`],
    // ulica bez „ul.” po „przy” z numerem domu
    ['Pan Marcin Długosz złożył wniosek. Mieszka przy Długosza 7.', `Pan ${N} złożył wniosek. Mieszka przy Długosza 7.`],
    ['Pan Jan Krakowski złożył wniosek. Biuro mieści się przy Krakowskiej 12.', `Pan ${N} złożył wniosek. Biuro mieści się przy Krakowskiej 12.`],
  ]);
  // ta sama osoba w odmianie dalej znika: celownik, dopełniacz, mianownik bez przyimka
  masked([
    ['Pan Marek Włoch złożył wniosek. Decyzję doręczono Włochowi, a Włoch ją odebrał.', `Pan ${N} złożył wniosek. Decyzję doręczono ${N}, a ${N} ją odebrał.`],
    ['Pan Adam Mazur złożył wniosek. Rozpatrzono wniosek Mazura pozytywnie.', `Pan ${N} złożył wniosek. Rozpatrzono wniosek ${N} pozytywnie.`],
    ['Pan Jan Bielski złożył wniosek. Bielski odebrał decyzję w Bielsku.', `Pan ${N} złożył wniosek. ${N} odebrał decyzję w Bielsku.`],
  ]);
});
test('rozlanie osoby: celownik nazwiska męskiego na -owi znika', () => {
  masked([
    ['Pan Adam Gzylak złożył wniosek. Przyznano Gzylakowi zasiłek.', `Pan ${N} złożył wniosek. Przyznano ${N} zasiłek.`],
    ['Pan Jan Chmiel złożył wniosek. Przyznano zasiłek Chmielowi.', `Pan ${N} złożył wniosek. Przyznano zasiłek ${N}.`],
    ['Pan Jan Dąb złożył wniosek. Przyznano zasiłek Dębowi. Radnemu Dębowi odpowiedział wójt.', `Pan ${N} złożył wniosek. Przyznano zasiłek ${N}. Radnemu ${N} odpowiedział wójt.`],
    ['Pan Jan Mróz złożył wniosek. Przyznano zasiłek Mrozowi.', `Pan ${N} złożył wniosek. Przyznano zasiłek ${N}.`],
  ]);
});
test('rozlanie osoby: skrót urzędu i skrót rozwinięty w piśmie zostają', () => {
  masked([
    ['Pan Michał Zieliński złożył wniosek do Ministerstwa Zdrowia (MZ). Projekt zatwierdzony przez MZ.', `Pan ${N} złożył wniosek do Ministerstwa Zdrowia (MZ). Projekt zatwierdzony przez MZ.`],
    ['Pan Adam Kowalski, prezes Związku Żołnierzy Armii Krajowej (AK). Zatwierdził AK w dniu 5 maja.', `Pan ${N}, prezes Związku Żołnierzy Armii Krajowej (AK). Zatwierdził AK w dniu 5 maja.`],
    ['Pan Marek Fijałkowski złożył wniosek. Decyzję wydał MF. Zatwierdzone przez MF.', `Pan ${N} złożył wniosek. Decyzję wydał MF. Zatwierdzone przez MF.`],
    ['Pani Paulina Olszewska jest radną. Platforma Obywatelska (PO) zgłosiła projekt przez PO.', `Pani ${N} jest radną. Platforma Obywatelska (PO) zgłosiła projekt przez PO.`],
    ['Pani Urszula Sikora złożyła zeznanie do Urzędu Skarbowego w Radomiu (US).', `Pani ${N} złożyła zeznanie do Urzędu Skarbowego w Radomiu (US).`],
    ['Pani Joanna Paulina Kowalczyk przesłała plik. Plik ma strukturę JPK (JPK).', `Pani ${N} przesłała plik. Plik ma strukturę JPK (JPK).`],
    ['Pan Wojciech Kowalski złożył wniosek. Wydział Komunikacji (WK) wydał decyzję.', `Pan ${N} złożył wniosek. Wydział Komunikacji (WK) wydał decyzję.`],
    ['Pan Piotr Lis złożył wniosek.\nKraj: PL\nMiasto: Gdańsk', `Pan ${N} złożył wniosek.\nKraj: PL\nMiasto: Gdańsk`],
  ]);
  // inicjały osoby: w polu podpisu i podane przy osobie
  masked([
    ['Pan Michał Zieliński przyszedł.\nSporządził: MZ', `Pan ${N} przyszedł.\nSporządził: ${N}`],
    ['Pan Adam Kowalski (AK) złożył wniosek. Zatwierdził AK.', `Pan ${N} (${N}) złożył wniosek. Zatwierdził ${N}.`],
  ]);
});
test('rozlanie osoby: święty, tytuł dzieła i nazwa rzeczy z imieniem zostają', () => {
  masked([
    ['Pan Paweł Wiśniewski jest członkiem parafii św. Piotra i Pawła w Gdańsku.', `Pan ${N} jest członkiem parafii św. Piotra i Pawła w Gdańsku.`],
    ['Pan Wacław Nowicki jest kościelnym w parafii pw. świętych Stanisława i Wacława.', `Pan ${N} jest kościelnym w parafii pw. świętych Stanisława i Wacława.`],
    ['Pan Piotr Zieliński należy do parafii Piotra i Pawła. Kościół Piotra i Pawła jest zabytkiem.', `Pan ${N} należy do parafii Piotra i Pawła. Kościół Piotra i Pawła jest zabytkiem.`],
    ['Pan Jan Kowalski i Pani Małgorzata Nowak zagrali w przedstawieniu „Jaś i Małgosia”. Bajka o Jasiu i Małgosi.', `Pan ${N} i Pani ${N} zagrali w przedstawieniu „Jaś i Małgosia”. Bajka o Jasiu i Małgosi.`],
    ['Pani Maja Kowalska złożyła wniosek. Rondo Trzeciego Maja jest zamknięte.', `Pani ${N} złożyła wniosek. Rondo Trzeciego Maja jest zamknięte.`],
    ['Pani Maria Dąbrowska śpiewała w chórze. Na koniec wykonano Ave Maria.', `Pani ${N} śpiewała w chórze. Na koniec wykonano Ave Maria.`],
    ['Pani Barbara Nowak pracuje w kopalni. Kopalnia Barbara zatrudnia 500 osób.', `Pani ${N} pracuje w kopalni. Kopalnia Barbara zatrudnia 500 osób.`],
    ['Pani Agnieszka Kopernik złożyła wniosek. Centrum Nauki Kopernik organizuje warsztaty.', `Pani ${N} złożyła wniosek. Centrum Nauki Kopernik organizuje warsztaty.`],
    ['Pani Karolina Warta złożyła wniosek. Polisa Warty wygasła. Ubezpieczyciel Warta odmówił. Spływ Wartą odwołano.', `Pani ${N} złożyła wniosek. Polisa Warty wygasła. Ubezpieczyciel Warta odmówił. Spływ Wartą odwołano.`],
    ['Pani Anna Sowa złożyła wniosek. Spotkanie odbyło się w cukierni Sowa.', `Pani ${N} złożyła wniosek. Spotkanie odbyło się w cukierni Sowa.`],
    ['Pan Andrzej Nowak złożył wniosek. Kino Andrzej jest zamknięte.', `Pan ${N} złożył wniosek. Kino Andrzej jest zamknięte.`],
    // samo imię jako miejsce, dzielnica i dzień imienin
    ['Pani Helena Kaczmarek złożyła wniosek. Jedzie z Helu do Gdyni.', `Pani ${N} złożyła wniosek. Jedzie z Helu do Gdyni.`],
    ['Pan Kazimierz Lewandowski złożył wniosek. Wycieczka po Kazimierzu w Krakowie.', `Pan ${N} złożył wniosek. Wycieczka po Kazimierzu w Krakowie.`],
    ['Uczeń Mikołaj Kamiński przyniósł zgodę. Szkoła przygotuje paczki na Mikołaja.', `Uczeń ${N} przyniósł zgodę. Szkoła przygotuje paczki na Mikołaja.`],
  ]);
});
test('rozlanie osoby: nazwisko albo imię w znaczeniu zwykłego słowa zostaje', () => {
  masked([
    ['Pani Anna Kamień złożyła wniosek. Kamień węgielny wmurowano w maju.', `Pani ${N} złożyła wniosek. Kamień węgielny wmurowano w maju.`],
    ['Pan Marek Zima złożył wniosek. Zima była łagodna, a Zimą jeździmy na narty.', `Pan ${N} złożył wniosek. Zima była łagodna, a Zimą jeździmy na narty.`],
    ['Pan Jan Lato złożył wniosek. Lato było upalne. Latem jeździmy nad morze.', `Pan ${N} złożył wniosek. Lato było upalne. Latem jeździmy nad morze.`],
    ['Pacjentka Ewa Rak, lat 45.\nWywiad: matka – Rak jajnika.', `Pacjentka ${N}, lat 45.\nWywiad: matka – Rak jajnika.`],
    ['Pani Elżbieta Sowa złożyła wniosek. W lesie Sowy polują nocą.', `Pani ${N} złożyła wniosek. W lesie Sowy polują nocą.`],
    ['Pan Tomasz Wróbel złożył wniosek. Wróblom zimno.', `Pan ${N} złożył wniosek. Wróblom zimno.`],
    ['Pan Jakub Nowak (Kuba) złożył wniosek. Kuba to wyspa na Karaibach.', `Pan ${N} (${N}) złożył wniosek. Kuba to wyspa na Karaibach.`],
    ['Pani Halina Kos złożyła wniosek. Hala sportowa jest zamknięta. Hala nr 3.', `Pani ${N} złożyła wniosek. Hala sportowa jest zamknięta. Hala nr 3.`],
    // pismo potoczne: zdrobnienie w znaczeniu rzeczownika i jego formy
    ['Celina Mazurek :) dzwonię w celu umówienia wizyty. W celi nr 4 jest zimno.', `${N} :) dzwonię w celu umówienia wizyty. W celi nr 4 jest zimno.`],
    ['Natalia Nowak :) kupiłam natkę pietruszki, natka była świeża', `${N} :) kupiłam natkę pietruszki, natka była świeża`],
    ['Oliwia Wrona :) Kupiłam oliwki na targu', `${N} :) Kupiłam oliwki na targu`],
    ['Jagoda Lis 🙂 kupiłam jagody na targu', `${N} 🙂 kupiłam jagody na targu`],
  ]);
  // osoba dalej znika, gdy pozycja nie wskazuje na słowo
  masked([
    ['Pan Jakub Wrona złożył wniosek. Kuba choruje od roku.', `Pan ${N} złożył wniosek. ${N} choruje od roku.`],
    ['Radna Elżbieta Sowa zgłosiła wniosek. Przeciw (0), wstrzymała się (1): Sowa.', `Radna ${N} zgłosiła wniosek. Przeciw (0), wstrzymała się (1): ${N}.`],
    ['Agnieszka Kowal :) nie dziala mi poczta pozdrawiam aga', `${N} :) nie dziala mi poczta pozdrawiam ${N}`],
  ]);
});
test('rozlanie osoby: formy, które nie mogą być tą osobą, zostają jawne', () => {
  masked([
    // przymiotnik na -skie/-ckie (nijaki, niemęskoosobowy) to region albo rzecz, nie osoba
    ['Pan Piotr Pomorski złożył wniosek. Pojezierze Pomorskie i Wybrzeże Pomorskie.', `Pan ${N} złożył wniosek. Pojezierze Pomorskie i Wybrzeże Pomorskie.`],
    ['Pan Jan Gdański złożył wniosek. Pomorze Gdańskie jest piękne.', `Pan ${N} złożył wniosek. Pomorze Gdańskie jest piękne.`],
    ['Pan Jan Polański złożył wniosek. Polańskie łąki zalało.', `Pan ${N} złożył wniosek. Polańskie łąki zalało.`],
    ['Pani Anna Tatrzańska złożyła wniosek. Tatrzańskie szlaki są zamknięte.', `Pani ${N} złożyła wniosek. Tatrzańskie szlaki są zamknięte.`],
    // nazwisko kobiety na spółgłoskę się nie odmienia
    ['Pani Maria Lis złożyła wniosek. Przedszkole „Pod Lisem” zaprasza.', `Pani ${N} złożyła wniosek. Przedszkole „Pod Lisem” zaprasza.`],
    ['Pani Ewa Dąb złożyła wniosek. Pod Dębem Bartkiem odbył się piknik.', `Pani ${N} złożyła wniosek. Pod Dębem Bartkiem odbył się piknik.`],
    ['Pani Anna Bałtyk złożyła wniosek. Port nad Bałtykiem jest duży.', `Pani ${N} złożyła wniosek. Port nad Bałtykiem jest duży.`],
    // przymiotnik na początku zdania przed rzeczownikiem
    ['Pan Jan Wolny złożył wniosek. Wolny dostęp do informacji jest prawem.', `Pan ${N} złożył wniosek. Wolny dostęp do informacji jest prawem.`],
    ['Pan Jan Młody złożył wniosek. Młody człowiek nie stawił się.', `Pan ${N} złożył wniosek. Młody człowiek nie stawił się.`],
    ['Pani Ewa Wysoka złożyła wniosek. Wysoka temperatura utrzymuje się.', `Pani ${N} złożyła wniosek. Wysoka temperatura utrzymuje się.`],
    ['Pani Anna Nowa złożyła wniosek. Nowa ustawa wchodzi w życie.', `Pani ${N} złożyła wniosek. Nowa ustawa wchodzi w życie.`],
    // rzeczownik na początku zdania przed przyimkiem
    ['Pan Jan Mostek złożył wniosek. Mostek na rzece wymaga remontu.', `Pan ${N} złożył wniosek. Mostek na rzece wymaga remontu.`],
    // miejscowość w odmianie po przyimku
    ['Pan Adam Kalisz złożył wniosek. Pociąg do Kalisza odjechał. Wrócił z Kalisza.', `Pan ${N} złożył wniosek. Pociąg do Kalisza odjechał. Wrócił z Kalisza.`],
    ['Pan Adam Opole złożył wniosek. Wyjazd do Opola.', `Pan ${N} złożył wniosek. Wyjazd do Opola.`],
    ['Pan Adam Zamość złożył wniosek. Pociąg do Zamościa.', `Pan ${N} złożył wniosek. Pociąg do Zamościa.`],
    // ewangelista bez „św.”
    ['Pan Jan Wiśniewski złożył wniosek. Ewangelia według Jana jest czytana.', `Pan ${N} złożył wniosek. Ewangelia według Jana jest czytana.`],
    // symbol działu w kształcie inicjałów
    ['Pan Tomasz Zieliński złożył wniosek. Dział TZ przekazał akta.', `Pan ${N} złożył wniosek. Dział TZ przekazał akta.`],
    ['Pan Tomasz Zieliński złożył wniosek. Do wiadomości: referat ZP, wydział TZ.', `Pan ${N} złożył wniosek. Do wiadomości: referat ZP, wydział TZ.`],
    ['Pani Paulina Sowa złożyła wniosek. Materiał PS przekazano. Potencjał PS jest duży.', `Pani ${N} złożyła wniosek. Materiał PS przekazano. Potencjał PS jest duży.`],
    ['Pan Jan Kowalski złożył wniosek. Kanał JK na platformie działa.', `Pan ${N} złożył wniosek. Kanał JK na platformie działa.`],
  ]);
});
test('rozlanie osoby: po zawężeniu ta sama osoba dalej zakryta', () => {
  masked([
    ['Pan Jan Wolny złożył wniosek. Wolny przyszedł wczoraj. Wolny też przyszedł. Decyzję doręczono Wolnemu.', `Pan ${N} złożył wniosek. ${N} przyszedł wczoraj. ${N} też przyszedł. Decyzję doręczono ${N}.`],
    ['Pani Anna Wysoka złożyła wniosek. Wysoka złożyła odwołanie. Wysoka mieszka w Lublinie.', `Pani ${N} złożyła wniosek. ${N} złożyła odwołanie. ${N} mieszka w ${C}.`],
    ['Pan Piotr Pomorski złożył wniosek. Decyzję doręczono Pomorskiemu. Pomorski przyszedł.', `Pan ${N} złożył wniosek. Decyzję doręczono ${N}. ${N} przyszedł.`],
    ['Pani Ewa Pomorska złożyła wniosek. Pomorskiej doręczono decyzję.', `Pani ${N} złożyła wniosek. ${N} doręczono decyzję.`],
    // kobieta: forma równa nasionu; mężczyzna: odmiana
    ['Pani Maria Lis złożyła wniosek. Pani Lis przyszła. Pismo do Lis wysłano.', `Pani ${N} złożyła wniosek. Pani ${N} przyszła. Pismo do ${N} wysłano.`],
    ['Pan Marek Lis złożył wniosek. Rozmowa z Lisem trwała godzinę.', `Pan ${N} złożył wniosek. Rozmowa z ${N} trwała godzinę.`],
    // miasto-nazwisko: osoba w narzędniku po „z” i w mianowniku
    ['Pan Adam Kalisz złożył wniosek. Rozmowa z Kaliszem trwała godzinę. Kalisz przyszedł.', `Pan ${N} złożył wniosek. Rozmowa z ${N} trwała godzinę. ${N} przyszedł.`],
    // inicjały po czasowniku: podpis i środek zdania
    ['Pan Tomasz Zieliński złożył wniosek. Pismo przygotował TZ w dniu 5 maja.', `Pan ${N} złożył wniosek. Pismo przygotował ${N} w dniu 5 maja.`],
    ['Pan Tomasz Zieliński złożył wniosek.\nOpracował TZ', `Pan ${N} złożył wniosek.\nOpracował ${N}`],
    ['Pan Tomasz Zieliński złożył wniosek. Dokument widział TZ.', `Pan ${N} złożył wniosek. Dokument widział ${N}.`],
  ]);
});

// ── Seria 2, klasa 2: zwrot do osoby, wołacz, obce tytuły, podpis ──
test('zwrot: wołacz imienia po „Panie”, po powitaniu, między przecinkami i na początku wiersza', () => {
  masked([
    ['Panie Marku,\ndziękuję za pismo.', `Panie ${N},\ndziękuję za pismo.`],
    ['Szanowny Panie Stanisławie, w odpowiedzi', `Szanowny Panie ${N}, w odpowiedzi`],
    ['KONSULTANTKA: Dziękuję, panie Ryszardzie. A data urodzenia?', `KONSULTANTKA: Dziękuję, panie ${N}. A data urodzenia?`],
    ['Dzień dobry Panie Pawle, przesyłam pismo.', `Dzień dobry Panie ${N}, przesyłam pismo.`],
    ['Cześć Ewo, jak się masz?', `Cześć ${N}, jak się masz?`],
    ['Hej Kasiu! Co słychać?', `Hej ${N}! Co słychać?`],
    ['Witam Zbyszku, w załączniku faktura.', `Witam ${N}, w załączniku faktura.`],
    ['Hej Kasia! Jutro o 16.', `Hej ${N}! Jutro o 16.`],
    ['Drogi Pawle, dziękuję', `Drogi ${N}, dziękuję`],
    ['Tak, Marku, wiem o tym.', `Tak, ${N}, wiem o tym.`],
    ['Kasiu,\nprzypominam o zebraniu.', `${N},\nprzypominam o zebraniu.`],
    ['> Agnieszko!\n> Oddzwoń.', `> ${N}!\n> Oddzwoń.`],
    // oboczności tematu z generatora: ruchome „e”, -eł, t/d/r, -ś, zdrobnienia na -la
    ['Panie Jacku, Panie Aleksandrze, Panie Kacprze, Panie Robercie, Panie Witoldzie, Panie Stasiu.', `Panie ${N}, Panie ${N}, Panie ${N}, Panie ${N}, Panie ${N}, Panie ${N}.`],
    ['Cześć Olu! Hej Antku! Witaj Heńku!', `Cześć ${N}! Hej ${N}! Witaj ${N}!`],
    // imię z wołacza rozlane na dalsze wzmianki tej osoby
    ['Pani Agnieszko,\nkonto odblokowane. Agnieszka dostała nowe hasło.', `Pani ${N},\nkonto odblokowane. ${N} dostała nowe hasło.`],
  ]);
  keep([
    'Panie Prezesie, Panie Sędzio, Panie Mecenasie, Panie Ministrze, Panie Przewodniczący.',
    'Szanowni Państwo, uprzejmie informuję.',
    'Panie Boże, pomóż. Panie Jezu, ufam Tobie.',
    'Witam Państwa, witam serdecznie.',
    'Dzięki Bogu! Halo, czy ktoś słyszy?',
    'Cześć Polsko! Hej Sokoły!',
    // mianownik po przecinku to wyliczenie albo podmiot, nie zwrot
    'Dziękuję, Anna przyjdzie jutro.',
    'Hej, Tomek wczoraj dzwonił.',
    'Byłem wczoraj w Marku i Janowie.',
    // wołacz równy słowu albo powitaniu
    'Halo, słychać mnie?',
    // wyliczenie miejsc po przyimku: miejscownik („Helu”, „Kazimierzu”) równy wołaczowi imienia
    'Wakacje spędziliśmy w Juracie, Helu, Jastarni i Władysławowie.',
    'Mieszkała kolejno w Krakowie, Kazimierzu, Podgórzu i Nowej Hucie.',
    'Byliśmy na Helu, w Juracie i na Kaszubach.',
  ]);
  // z kotwicą zwrotu forma równa miejscownikowi dalej jest imieniem
  masked([
    ['Panie Kazimierzu, dziękuję za pismo.', `Panie ${N}, dziękuję za pismo.`],
    ['Cześć Helu, co słychać?', `Cześć ${N}, co słychać?`],
  ]);
  // wyliczenie w miejscowniku po przyimku albo dwukropku: męski wołacz równy miejscownikowi to element listy
  keep([
    'Wykład o apostołach: Piotrze, Pawle, Janie, Jakubie, Andrzeju.',
    'Referat o królach: Mieszku, Henryku, Zygmuncie, Stefanie, Władysławie.',
    'Na lekcji religii mówiliśmy o świętych: Wojciechu, Stanisławie, Florianie…',
    'Lekcja o świętym Wojciechu, Stanisławie, Kazimierzu.',
    'Kazanie o Piotrze, Pawle, Andrzeju i Janie.',
    'Kolęda: Wśród nocnej ciszy, Józefie, Maryjo.',
    'Rozmowa o Tomaszu, Pawle, Pawle i Ewie.',
  ]);
  // wyliczenie nazw z wielkiej litery i pole tabeli: forma na -o to mianownik obcego imienia albo marka
  keep([
    'Ulubione gry: Tetris, Mario, Sonic',
    'Konsola z grami: Zelda, Mario, Kirby',
    'Pizzerie w okolicy: Da Grasso, Nino, Mario, Sandro',
    'Marki odzieży: Reserved, Pawo, Sandro, Mohito',
    'Filmy animowane: Coco, Kubo, Moana',
    'Autorzy: Coelho, Paulo, Cortázar, Julio',
    'Anno, Domini, Deo, Gratias',
    'produkt,ilosc\nMario,3\nSandro,5',
    'Leonie, komm her!',
  ]);
  masked([
    // po jednej nazwie miejsca: wołacz, który nie jest miejscownikiem albo nie kontynuuje listy
    ['Spotkamy się w Warszawie, Ewo, w przyszłym tygodniu.', `Spotkamy się w Warszawie, ${N}, w przyszłym tygodniu.`],
    ['W Gdyni, Marku, było zimno.', `W Gdyni, ${N}, było zimno.`],
    ['Byłem na Helu, Marku, przez tydzień.', `Byłem na Helu, ${N}, przez tydzień.`],
    ['Przyjdę o piątej, Pawle, jak obiecałem.', `Przyjdę o piątej, ${N}, jak obiecałem.`],
    ['Marku, Pawle, chodźcie tu!', `${N}, ${N}, chodźcie tu!`],
    // z kotwicą zwrotu obca forma dalej jest imieniem
    ['Cześć Mario, dzięki za pismo.', `Cześć ${N}, dzięki za pismo.`],
    ['Pani Anno, w załączniku pismo.', `Pani ${N}, w załączniku pismo.`],
  ]);
});

test('zwrot: „p. Marek”, obce tytuły Mr/Mrs/Ms/Herr/Frau i „Dr” z imieniem', () => {
  masked([
    ['Jutro przyjdzie hydraulik p. Marek, numer do niego', `Jutro przyjdzie hydraulik p. ${N}, numer do niego`],
    ['Rozmawiałam z p. Ewą o terminie.', `Rozmawiałam z p. ${N} o terminie.`],
    ['Dear Mr Brandt, thank you for the order.', `Dear Mr ${N}, thank you for the order.`],
    ['Mrs Smith agreed. Ms Sabine Krüger will call.', `Mrs ${N} agreed. Ms ${N} will call.`],
    ['Sehr geehrter Herr Müller, Frau Schneider hat geschrieben.', `Sehr geehrter Herr ${N}, Frau ${N} hat geschrieben.`],
    ['Frau Professor Schmidt kommt morgen.', `Frau Professor ${N} kommt morgen.`],
    ['Dr Helen Carter, University of Leeds', `Dr ${N}, University of Leeds`],
    // stopień z kropką między tytułem a nazwiskiem, sam stopień po powitaniu
    ['Herr Dr. Müller hat angerufen.', `Herr Dr. ${N} hat angerufen.`],
    ['Frau Dr. Becker hat angerufen.', `Frau Dr. ${N} hat angerufen.`],
    ['Sehr geehrte Frau Dr. Becker,', `Sehr geehrte Frau Dr. ${N},`],
    ['Frau Prof. Dr. Weber kommt.', `Frau Prof. Dr. ${N} kommt.`],
    ['Dear Dr. Smith,', `Dear Dr. ${N},`],
  ]);
  keep([
    'Herr Doktor, bitte. Mr President spoke.',
    'Zob. s. 12 p. 3 oraz pkt II p. 4.',
    'Kosmetyki Dr Oetker stoją na półce.',
    // stopień z kropką bez powitania i bez nazwiska ze słownika: marka, postać
    'Kosmetyki Dr. Oetker i Herr Dr. Oetker stoją na półce. Herr Dr., bitte.',
    'Oglądam Dr. House i Dr. Watson.',
    'Ms Polska',
    // marka, firma, lokal, konkurs: tytuł stoi przed nazwą rzeczy
    'Kupiłem płyn Mr Proper i Mr Muscle.',
    'Catering z Mr Cook, kolacja w Mr Sushi.',
    'Umowę zawarła firma Mr Garden sp. z o.o.',
    'W sklepie Mr Tom Wafle kupiłem ciastka.',
    'Konkurs Mr Olympia i Mr Universe.',
    // utwory i postaci
    'Czytam Mrs Dalloway i Frau Holle.',
    "Oglądam Mr Bean, Mr Beanie, Mrs Brown's Boys i Mr. Smith Goes to Washington.",
    'Film „Mr Smith” leci w kinie.',
    // role i rzeczowniki po tytule, spoza słownika osób
    'Frau Ministerin, Herr Bundeskanzler, Herr Kommissar, Herr Lehrer, Frau Lehrerin, Herr Ober.',
    'Ms Chair, Mr Prime Minister, Mr Speaker.',
  ]);
  masked([
    // pismo z marką i osobą: znika tylko osoba
    ['Płyn Mr Proper wylał się na podłogę, sprzątał Jan Kowalski.', `Płyn Mr Proper wylał się na podłogę, sprzątał ${N}.`],
    // druga kotwica: powitanie przed tytułem albo imię przed nazwiskiem
    ['Dear Mr Dalloway,\nthank you.', `Dear Mr ${N},\nthank you.`],
    ['Sehr geehrte Frau Holm,\nvielen Dank.', `Sehr geehrte Frau ${N},\nvielen Dank.`],
    ['My colleague Ms Leonie Vogt will call.', `My colleague Ms ${N} will call.`],
    ['I recommend Mr Michał Zieliński.', `I recommend Mr ${N}.`],
  ]);
});

test('podpis: imię i nazwisko pod formułą pożegnalną z zamkniętej listy', () => {
  masked([
    ['Pozdrawiam, Kuba', `Pozdrawiam, ${N}`],
    ['Pozdrawiam serdecznie\nAnna', `Pozdrawiam serdecznie\n${N}`],
    ['Dziękuję,\nEwa', `Dziękuję,\n${N}`],
    ['Z wyrazami szacunku\nKowalski', `Z wyrazami szacunku\n${N}`],
    ['Best regards,\nTomasz', `Best regards,\n${N}`],
    ['Kind regards / Mit freundlichen Grüßen\nMatthias Brandt\nSales Manager', `Kind regards / Mit freundlichen Grüßen\n${N}\nSales Manager`],
    ['Thanks,\nLisa', `Thanks,\n${N}`],
    ['Pozdrawiam, Anna K.', `Pozdrawiam, ${N}`],
    ['> Z poważaniem\n> Halina', `> Z poważaniem\n> ${N}`],
    // imię i nazwisko złamane przez wiersz to jedna maska
    ['Z poważaniem\nJan\nKowalski', `Z poważaniem\n${N}`],
  ]);
  keep([
    'Z poważaniem\nZarząd Spółki',
    'Pozdrawiam\nZespół Parawan',
    'Pozdrawiam\nDział Kadr',
    'Dziękuję!\nWarszawa, 12 maja 2026 r.',
    'Best regards,\nThe Team',
    'Kind regards,\nCustomer Service',
    'Z poważaniem\nWójt Gminy',
    'Z poważaniem\nKraków',
    'Z poważaniem\nPrezes Zarządu',
    'Pozdrawiam\nSerdecznie',
    'Dziękujemy,\nUrząd Miasta',
    // formuła w środku zdania albo imię z dalszym ciągiem zdania to nie podpis
    'Dziękuję, Ewa przyjdzie o 10.',
  ]);
});

test('zwrot i podpis: samo imię ma pseudonim jedynej pełnej osoby o tym imieniu', () => {
  masked(
    [
      // blok adresata nad zwrotem to adresat zwrotu
      ['Henryk Baran\nul. Polna 3\n\nSzanowny Panie Henryku,\nodpowiadam.', 'Henryk Baran\nul. Polna 3\n\nSzanowny Panie [OSOBA-A],\nodpowiadam.'.replace('Henryk Baran', '[OSOBA-A]').replace('ul. Polna 3', '[ADRES]')],
      // podpis samym imieniem łączy się z nadawcą z pola „Od:”
      ['Od: Jakub Nowak\nDo: Anna Lis\nPani Anno,\nprzesyłam.\nPozdrawiam, Kuba', 'Od: [OSOBA-A]\nDo: [OSOBA-B]\nPani [OSOBA-B],\nprzesyłam.\nPozdrawiam, [OSOBA-A]'],
      // adresat zwrotu i podpisujący to dwie osoby, także o tym samym imieniu
      ['Szanowny Panie Henryku,\nodpowiadam.\nHenryk Baran', 'Szanowny Panie [OSOBA-A],\nodpowiadam.\n[OSOBA-B]'],
      ['Pani Ewo,\nodpowiadam.\nEwa Nowak', 'Pani [OSOBA-A],\nodpowiadam.\n[OSOBA-B]'],
      ['Pani Ewo,\nprzesyłam projekt.\nPozdrawiam\nEwa Nowak', 'Pani [OSOBA-A],\nprzesyłam projekt.\nPozdrawiam\n[OSOBA-B]'],
      ['Pani Ewo,\nprzesyłam projekt.\nPozdrawiam\nEwa Kowalska\nDział Kadr', 'Pani [OSOBA-A],\nprzesyłam projekt.\nPozdrawiam\n[OSOBA-B]\nDział Kadr'],
      ['Pani Ewo,\nprzesyłam projekt.\n\nEwa Nowak', 'Pani [OSOBA-A],\nprzesyłam projekt.\n\n[OSOBA-B]'],
      ['Panie Marku,\nprzesyłam projekt.\nZ poważaniem\nMarek Wiśniewski', 'Panie [OSOBA-A],\nprzesyłam projekt.\nZ poważaniem\n[OSOBA-B]'],
      // dwie osoby o tym imieniu: etykiety osobne
      ['Pani Ewo,\nEwa Nowak i Ewa Lis', 'Pani [OSOBA-A],\n[OSOBA-B] i [OSOBA-C]'],
      // pełna osoba w polu „Do:” to adresatka zwrotu
      ['Do: Ewa Nowak\nPani Ewo, w załączniku pismo.', 'Do: [OSOBA-A]\nPani [OSOBA-A], w załączniku pismo.'],
      // osoba z treści pisma to ktoś inny niż adresat zwrotu: etykiety osobne
      [
        'Pani Ewo,\nw załączniku opinia o uczennicy Ewie Nowak z klasy 3b.\nPozdrawiam\nAnna Lis',
        'Pani [OSOBA-A],\nw załączniku opinia o uczennicy [OSOBA-B] z klasy 3b.\nPozdrawiam\n[OSOBA-C]',
      ],
      [
        'Panie Marku,\nprzesyłam skargę Marka Wiśniewskiego.\nPozdrawiam\nAnna Lis',
        'Panie [OSOBA-A],\nprzesyłam skargę [OSOBA-B].\nPozdrawiam\n[OSOBA-C]',
      ],
    ],
    { pseudonyms: true },
  );
});

test('podpis: formuła pożegnalna z długim odstępem w czasie liniowym', () => {
  // ten sam początek formuły co w RE_SIGNATURE; dawniej dwa sąsiednie [ 	]* z opcjonalnym przecinkiem
  // dawały czas kwadratowy (40 tys. spacji: ok. 0,5 s samego wyrażenia)
  const time = (n: number): number => {
    const t0 = performance.now();
    RE_ADDRESS_ANCHOR_BEFORE.test(`Pozdrawiam${' '.repeat(n)}x`);
    RE_ADDRESS_ANCHOR_BEFORE.test(`Pozdrawiam${' '.repeat(n)},${' '.repeat(n)}x`);
    return performance.now() - t0;
  };
  time(1000); // rozgrzewka JIT
  expect(fastestMs(() => time(40_000), 100)).toBeLessThan(100);
  expect(redactPII(`Pozdrawiam${' '.repeat(3)},${' '.repeat(3)}
Anna`).redacted).toBe(`Pozdrawiam${' '.repeat(3)},${' '.repeat(3)}
${N}`);
}, LIMIT_TESTU_CZASU);

test('klasa 5: imię za rzeczownikiem pokrewieństwa lub opieki to osoba', () => {
  masked([
    ['Wczoraj jej syn Kuba przyszedł sam.', `Wczoraj jej syn ${N} przyszedł sam.`],
    ['Daliśmy prezent córce Oli.', `Daliśmy prezent córce ${N}.`],
    ['Widziałem syna Jakuba w szkole.', `Widziałem syna ${N} w szkole.`],
    ['Mój brat Paweł pracuje w sklepie.', `Mój brat ${N} pracuje w sklepie.`],
    ['moja siostra Ewelina jest wolontariuszką', `moja siostra ${N} jest wolontariuszką`],
    // od klasy 4 zdrowia autyzm przy osobie to też dana o zdrowiu
    ['mój syn Antoś ma autyzm', `mój syn ${N} ma [DANE O ZDROWIU]`],
    ['opiekun Adam przyjdzie jutro', `opiekun ${N} przyjdzie jutro`],
    // wtrącenie po przecinku i zapis bez ogonków
    ['KLIENT: Żona, Barbara, ale ona nie wie.', `KLIENT: Żona, ${N}, ale ona nie wie.`],
    ['probowal tez maz, Grzesiek, na swoim lapku', `probowal tez maz, ${N}, na swoim lapku`],
    ['tak to auto mojego chlopaka, Kuby, juz przestawil', `tak to auto mojego chlopaka, ${N}, juz przestawil`],
    // wyliczenie za tym samym rzeczownikiem i imiona rodziców bez maski przed „syn”
    ['Obecne były dzieci Zuzanna (7 lat) i Antoni (4 lata).', `Obecne były dzieci ${N} (7 lat) i ${N} (4 lata).`],
    ['Rodzina: mama Kasia, tata Marek i brat Tomek.', `Rodzina: mama ${N}, tata ${N} i brat ${N}.`],
    ['Zmarły, syn Władysława i Genowefy, zamieszkały w Lublinie.', `Zmarły, syn ${N} i ${N}, zamieszkały w ${C}.`],
    ['spadek po [IMIĘ I NAZWISKO], synu Jana i Marii, urodzonym', `spadek po ${N}, synu ${N} i ${N}, urodzonym`],
    // etykieta w czacie i tekst angielski
    ['[08:16] Ciocia Grażka: Boże', `[08:16] Ciocia ${N}: Boże`],
    ['with my husband Paweł and our daughter Zofia, aged 7', `with my husband ${N} and our daughter ${N}, aged 7`],
  ]);
});
test('klasa 5: imię zakryte za pokrewieństwem rozlewa się na zdrobnienia w piśmie', () => {
  masked([
    ['Obecne były dzieci Zuzanna (7 lat) i Antoni (4 lata). Zuzia chodzi do szkoły. Antek ma alergię.', `Obecne były dzieci ${N} (7 lat) i ${N} (4 lata). ${N} chodzi do szkoły. ${N} ma alergię.`],
  ]);
});
test('klasa 5: tytuł zakonny, patron, postać sakralna i nazwa nie są osobą z pokrewieństwa', () => {
  keep([
    'Przypowieść o Synu Marnotrawnym. Syn Marnotrawny wrócił.',
    'Kościół pw. Matki Bożej Częstochowskiej. Matka Boża.',
    'Syn Boży i Matka Boska.',
    'Pielgrzymka do Ojca Pio.',
    'Schronisko Brata Alberta w Krakowie, Towarzystwo Pomocy im. św. Brata Alberta.',
    'Pomnik Brata Alberta.',
    'Dom Pomocy Społecznej im. Matki Teresy z Kalkuty.',
    'Grupa wsparcia „Babcia Halina” spotyka się w czwartki.',
    'w serialu Ojciec Mateusz grał',
    'serial „Ojciec Mateusz”',
    'Jezus, syn Józefa i Maryi, nauczał.',
    'Wnuczka Wiktoria Sp. z o.o.',
    'dziadek Mróz',
    'partner Orange',
  ]);
});
test('klasa 5: wzorzec pokrewieństwa w czasie liniowym przy długim odstępie', () => {
  const time = (n: number): number => {
    const t0 = performance.now();
    redactPII(`syn${' '.repeat(n)},${' '.repeat(n)}x syn${' '.repeat(n)}abc${' '.repeat(n)}`);
    return performance.now() - t0;
  };
  time(1000);
  expect(fastestMs(() => time(40_000), 300)).toBeLessThan(300);
}, LIMIT_TESTU_CZASU);
test('klasa 5: tytuł zakonny i patron z wielkiej litery w każdej pozycji w zdaniu', () => {
  keep([
    // po skrócie nazwy („pw.”, „pt.”, „tzw.”, „zob.”)
    'Kościół pw. Matki Teresy z Kalkuty stoi przy rynku.',
    'Obejrzeliśmy film pt. Ojciec Mateusz w szkole.',
    'Tzw. Matka Teresa naszego osiedla pomaga sąsiadom.',
    'Zob. Brat Albert, rozdział 3.',
    // na początku zdania, po numerze listy, dwukropku i myślniku
    '2. Matka Teresa z Kalkuty — biografia.',
    'Temat lekcji: Brat Albert i ubodzy.',
    'Patron szkoły – Matka Teresa z Kalkuty.',
    'Matka Teresa z Kalkuty pracowała wśród ubogich.',
    'Brat Albert Chmielowski założył zgromadzenie.',
    'Matka Joanna od Aniołów to film.',
    'Brata Alberta obchodzimy 17 czerwca.',
  ]);
  masked([
    // zwykły krewny na początku zdania, po numerze i dwukropku zostaje zakryty
    ['Matka Anna złożyła wniosek o zasiłek.', `Matka ${N} złożyła wniosek o zasiłek.`],
    ['2. Syn Piotr, ur. 2010.', `2. Syn ${N}, ur. [DATA-URODZENIA].`],
    ['Temat: córka Ola nie chodzi do szkoły.', `Temat: córka ${N} nie chodzi do szkoły.`],
    // skrót nazwy nie zmienia krewnego pisanego małą literą
    ['np. syn Kuba nie chodzi do szkoły.', `np. syn ${N} nie chodzi do szkoły.`],
  ]);
});
test('klasa 5: imię w mianowniku za rzeczownikiem w innym przypadku to podmiot, nie krewny', () => {
  keep([
    'Wszystkim dzieciom Mikołaj przyniósł prezenty.',
    'W grudniu do dzieci Mikołaj przychodzi z workiem.',
    'Dziadek Mikołaj odwiedził przedszkole.',
    'Wczoraj synowi Marek kupił rower, a córce Ola dała lalkę.',
    'Pomoc dla córki Zuzanna potrzebuje od zaraz.',
  ]);
  masked([
    ['Jej syn Mikołaj ma 5 lat.', `Jej syn ${N} ma 5 lat.`],
    ['Synowi Mikołajowi przyznano zasiłek.', `Synowi ${N} przyznano zasiłek.`],
    ['Mój dziadek Mikołaj zmarł w 2010 r.', `Mój dziadek ${N} zmarł w 2010 r.`],
    ['Opieka nad dziećmi Zuzanną i Antonim.', `Opieka nad dziećmi ${N} i ${N}.`],
    ['W domu przebywają dzieci Zuzanna i Antoni.', `W domu przebywają dzieci ${N} i ${N}.`],
    ['Synowie Marek i Paweł mieszkają z matką.', `Synowie ${N} i ${N} mieszkają z matką.`],
  ]);
});
test('klasa 5: postać historyczna i biblijna bez maski na fragmencie nazwy', () => {
  keep([
    'Synowie Marka Aureliusza nie przejęli władzy.',
    'Salomon był synem Dawida i Batszeby.',
    'Ewangelia mówi o Marii, matce Jakuba.',
  ]);
  // liczebnik władcy: imię bez maski, reszta jak przed klasą 5 (bez nowej maski na „Jana”)
  expect(redactPII('Była to żona Jana III Sobieskiego.').redacted).not.toContain(`żona ${N}`);
  masked([
    // słowo biblijne za krewnym nie wystarcza
    ['Syn Jakub czytał Ewangelię w kościele.', `Syn ${N} czytał Ewangelię w kościele.`],
    ['Córka Anna Maria uczy się w liceum.', `Córka ${N} uczy się w liceum.`],
  ]);
});
test('klasa 5: tytuł zakonny małą literą (polska ortografia) nie jest krewnym', () => {
  keep([
    'jak żyła matka Teresa z Kalkuty',
    'Według matki Teresy z Kalkuty pomoc jest ważna.',
    'Dzieło, które rozpoczął brat Albert, kontynuują albertyni.',
    'Jak mawiał brat Albert, trzeba być dobrym jak chleb.',
    'Ofiara, którą złożył ojciec Maksymilian, jest znana.',
    'Film o tym, jak żyła matka Joanna od Aniołów.',
    'Matka: Teresa z Kalkuty',
  ]);
  masked([
    // zaimek dzierżawczy przed rzeczownikiem i nazwisko za imieniem to krewny
    ['mój brat Albert przyszedł', `mój brat ${N} przyszedł`],
    ['moja matka Teresa zmarła', `moja matka ${N} zmarła`],
    ['Według jej matki Teresy dziecko jest zdrowe.', `Według jej matki ${N} dziecko jest zdrowe.`],
    ['matka Teresa Nowak złożyła wniosek.', `matka ${N} złożyła wniosek.`],
  ]);
});
test('klasa 5: przydomek z „z” tylko przy świętym albo miejscowości spoza Polski', () => {
  masked([
    // kraj, instytucja, małe i duże miasto po „z” to pochodzenie albo miejsce pracy krewnego
    ['Brat Piotr z Niemiec przyjechał na pogrzeb.', `Brat ${N} z Niemiec przyjechał na pogrzeb.`],
    ['Siostra Ewa z MOPS przyszła na wizytę.', `Siostra ${N} z MOPS przyszła na wizytę.`],
    ['Matka Anna z Wadowic złożyła wniosek.', `Matka ${N} z Wadowic złożyła wniosek.`],
    ['Ojciec Tomasz z Gdańska złożył wniosek.', `Ojciec ${N} z Gdańska złożył wniosek.`],
    ['Siostra Ewa z Zakopanego przyjechała.', `Siostra ${N} z Zakopanego przyjechała.`],
  ]);
  keep(['Matka Teresa z Kalkuty pracowała wśród ubogich.', 'Matka Joanna od Aniołów to film.', 'Brat Albert z Krakowa']);
});
test('klasa 5: imię papieskie i królewskie z liczebnikiem po kilku imionach bez maski', () => {
  keep([
    'Matka Jana Pawła II, Emilia, zmarła w 1929 roku.',
    'jak ojciec Jana Pawła II wychowywał syna',
    'Syn Karola Gustawa X objął tron.',
  ]);
  masked([['Jej syn Jan Paweł ma 5 lat.', `Jej syn ${N} ma 5 lat.`]]);
});
test('klasa 5: pokrewieństwo jako etykieta z dwukropkiem albo myślnikiem', () => {
  masked([
    ['Dzieci: Oliwia (8 lat), Filip (5 lat) i Tymon (2 lata).', `Dzieci: ${N} (8 lat), ${N} (5 lat) i ${N} (2 lata).`],
    ['Dzieci: Oliwia i Filip.', `Dzieci: ${N} i ${N}.`],
    ['Syn: Piotr, ur. 2015.', `Syn: ${N}, ur. [DATA-URODZENIA].`],
    ['dzieci – Oliwia i Filip', `dzieci – ${N} i ${N}`],
    ['Córka - Anna (12 lat).', `Córka - ${N} (12 lat).`],
    ['Dzieci: Filip chodzi do szkoły.', `Dzieci: ${N} chodzi do szkoły.`],
    ['Ojciec: Jan, matka: Maria.', `Ojciec: ${N}, matka: ${N}.`],
    // imię z etykiety rozlewa się na dalsze wzmianki
    ['Dzieci: Oliwia (8 lat) i Filip (5 lat). Oliwia chodzi do przedszkola.', `Dzieci: ${N} (8 lat) i ${N} (5 lat). ${N} chodzi do przedszkola.`],
  ]);
  keep(['Dzieci: brak.', 'Ojciec: nieznany.', 'Syn - Kraków', 'Matka: Boża Częstochowska']);
});
test('klasa 9: etykieta mówcy w czacie, SMS-ach i transkrypcji to osoba', () => {
  masked([
    // eksport czatu ze znacznikami czasu, emotikona po imieniu, imię małą literą dalej w treści
    [
      '[08:12] Kasia 🌸: dzwonili ze szpitala\n[08:13] Tomek: co powiedzieli??\n[08:30] Tomek: dzięki. kasia a recepty?',
      `[08:12] ${N} 🌸: dzwonili ze szpitala\n[08:13] ${N}: co powiedzieli??\n[08:30] ${N}: dzięki. ${N} a recepty?`,
    ],
    // jeden wiersz z mówcą już pod maską pary wystarcza, żeby uznać pismo za eksport czatu
    ['12:03 Kasia Nowak: hej\n12:04 Tomasz: cześć\n12:05 Kasia Nowak: co tam', `12:03 ${N}: hej\n12:04 ${N}: cześć\n12:05 ${N}: co tam`],
    ['2026-10-01 09:14 Zbyszek: czynsz\n2026-10-01 09:40 Ja: przeleję', `2026-10-01 09:14 ${N}: czynsz\n2026-10-01 09:40 Ja: przeleję`],
    ['[12.11.2026, 08:12:33] Ania: jestem\n[12.11.2026, 08:13:01] Bartek: ok', `[12.11.2026, 08:12:33] ${N}: jestem\n[12.11.2026, 08:13:01] ${N}: ok`],
    // rola mówcy zostaje, imię w nawiasie i po roli znika
    ['Konsultant (Marek): dzień dobry\nKlient: witam\nKonsultant (Marek): słucham', `Konsultant (${N}): dzień dobry\nKlient: witam\nKonsultant (${N}): słucham`],
    // wątek komentarzy: odpowiedź „↳”, imię z inicjałem nazwiska, rola przed imieniem
    [
      'Komentarze:\nRobert Wysocki: widziałem psa 😅\n  ↳ Szymon P.: offtop\n  ↳ Admin Wiesia 🌻: bez wycieczek\nSzymon P.: niech wyrobi kartę',
      `Komentarze:\n${N}: widziałem psa 😅\n  ↳ ${N}: offtop\n  ↳ Admin ${N} 🌻: bez wycieczek\n${N}: niech wyrobi kartę`,
    ],
    // punktor i imię będące też zwykłym słowem, gdy wraca w roli mówcy
    ['- Ola: będę o 5\n- Ja: ok\n- Ola: super', `- ${N}: będę o 5\n- Ja: ok\n- ${N}: super`],
    // rozmowa bez znaczników czasu: mówcy wracają naprzemiennie
    ['Kasia: hej, jesteś?\nTomek: tak\nKasia: to dzwonię', `${N}: hej, jesteś?\n${N}: tak\n${N}: to dzwonię`],
    // program z godzinami, gdy pismo ma kształt rozmowy, i znacznik czatu w nawiasie
    ['10:01 Kasia: hej\n10:02 Tomek: tak\n10:03 Kasia: dzwonię', `10:01 ${N}: hej\n10:02 ${N}: tak\n10:03 ${N}: dzwonię`],
    ['[09:00] Hala: jestem\n[09:01] Ewa: ok\n[09:05] Hala: idę', `[09:00] ${N}: jestem\n[09:01] ${N}: ok\n[09:05] ${N}: idę`],
    // samo nazwisko mówcy w eksporcie ze znacznikami czasu, gdy wraca
    ['[08:00] Nowak: kup chleb\n[08:01] Ewa: ok\n[08:02] Nowak: i mleko', `[08:00] ${N}: kup chleb\n[08:01] ${N}: ok\n[08:02] ${N}: i mleko`],
  ]);
});
test('klasa 9: imię mówcy w pseudonimach to ta sama osoba co zdrobnienie w treści', () => {
  const r = redactPII('[08:12] Kasia: jestem\n[08:13] Tomek: ok\n[08:14] Tomek: kasia, dzięki', { pseudonyms: true }).redacted;
  expect(r).toBe('[08:12] [OSOBA-A]: jestem\n[08:13] [OSOBA-B]: ok\n[08:14] [OSOBA-B]: [OSOBA-A], dzięki');
});
test('klasa 9: rola mówcy, etykieta pola, nagłówek i pokrewieństwo bez imienia zostają', () => {
  keep([
    '[10:01] Konsultant: Dzień dobry\n[10:02] Klient: dzień dobry\n[10:03] Konsultant: w czym pomóc?\n[10:04] Bot: proszę czekać',
    'KONSULTANTKA: Dzień dobry\nKLIENT: Dzień dobry pani\nKONSULTANTKA: Rozumiem.',
    '[12:00] System: Użytkownik dołączył\n[12:01] Grupa Wsparcia: witamy\n[12:02] Grupa Wsparcia: zasady',
    '2026-10-01 09:14 InPost: paczka czeka\n2026-10-02 10:00 InPost: odbierz paczkę\n2026-10-02 11:00 Ja: ok',
    '[08:00] Mama: kup chleb\n[08:01] Tata: ok\n[08:02] Mama: i mleko',
    'Od: Urząd Miasta\nDo: Wydział\nTemat: wniosek\nUwagi: brak\nData: 12.11.2026',
    'PL: Wniosek\nEN: Application\nPL: Data\nEN: Date',
    'Świadek: zeznaje\nŚwiadek: dalej\nSędzia: dziękuję',
    'Wniosek: tak\nUzasadnienie: brak\nPouczenie: od decyzji',
    // wyraz z wielkiej litery przed czasownikiem to zdanie, nie mówca; imię-rzeczownik raz w etykiecie zostaje
    'Marek powiedział: tak\nUwaga: ważne\nHala: sportowa nr 2',
    '- Kuba: wyspa na Karaibach',
    // porządek obrad z godzinami: punkt, przerwa i miejscowość to nie mówcy
    '10:00 Otwarcie: powitanie gości\n10:15 Przerwa: kawa\n11:00 Kraków: przejazd\n12:00 Podsumowanie: wnioski',
  ]);
});
test('klasa 9: lista „Pole: wartość” z emotikoną, powtórzeniem albo godziną to nie rozmowa', () => {
  keep([
    // emotikona i nagłówki e-maila nie robią z listy wątku mówców
    'Od: sekretariat\nTemat: Imieniny w grudniu 🎉\nData: 1.12.2026\nBarbara: 4 grudnia\nMikołaj: 6 grudnia\nŁucja: 13 grudnia',
    'Wyjazdy służbowe 2026 ✈️\nJordan: marzec\nVirginia: kwiecień\nCharlotte: maj\nVictoria: czerwiec',
    'Ogłoszenia\nJan: 3,16\nMateusz: 5,1-12\nŁukasz: 2,1-14\nMarek: 1,1-8 📖',
    'Lektury klasy 4 😊:\nMikołajek: R. Goscinny\nPinokio: C. Collodi',
    'Dyżury 😊\nRóża: kwiaciarnia\nPoniedziałek: Ewa\nWtorek: sklep',
    // samo powtórzenie etykiety, także imienia-wyrazu, bez kształtu rozmowy
    'Magazyn A\nHala: zamknięta\nBrama: otwarta\nHala: remont do piątku',
    'Kierunki 🌍:\nKuba: wiza niepotrzebna\nKuba: szczepienia zalecane',
    'Zapisy na zajęcia\nKuba: 3 osoby\nKuba: lista rezerwowa',
    'Ogłoszenia parafialne\nEwangelia wg św. Jana\nJan: 3,16-18\nJan: 20,1-9',
    // postacie biblijne w scenariuszu jasełek
    'Jasełka\nJózef: Nie ma miejsca w gospodzie.\nMaryja: Idźmy dalej.\nJózef: Nie ma miejsca w gospodzie.\nMaryja: Dobrze.',
    // program dnia z godzinami: dzielnica, brama, święto i toponim „imię + przymiotnik”
    'Plan wycieczki:\n08:00 Kazimierz: zbiórka przy synagodze\n15:00 Florian: brama i mury obronne',
    'Program dnia:\n08:00 Kazimierz Dolny: zbiórka\n16:00 Kazimierz Dolny: powrót',
    'Plan imprez:\n18:00 Sylwester: bal w auli\n20:00 Koncert: zespół',
    '[08:00] Kazimierz Dolny: zbiórka\n[16:00] Kazimierz Dolny: powrót',
  ]);
});
test('klasa 9: program dnia, grafik i rozkład z wracającą etykietą to nie rozmowa', () => {
  keep([
    // ta sama etykieta wraca w wierszach z godziną, ale nikt nie mówi
    'Plan:\n08:00 Kazimierz: zbiórka przy synagodze\n10:00 Wawel: zwiedzanie komnat\n14:00 Kazimierz: obiad',
    'Rozkład:\n07:15 Ludwik: linia 12\n07:30 Pętla: linia 4\n07:45 Ludwik: linia 12',
    'Grafik sal:\n08:00 Florian: sala 1\n12:00 Florian: sala 2',
    'Plan:\n08:00 Kazimierz: zbiórka\n12:00 Kazimierz: obiad\n16:00 Wawel: zwiedzanie',
    'Rozkład:\n07:10 Wiktoria: peron 1\n09:10 Wiktoria: peron 2',
    'Dyżury apteki:\n08:00 Róża: otwarta\n20:00 Róża: zamknięta',
    'Sale:\n08:00 Kazimierz: sala 1\n09:00 Florian: sala 2\n10:00 Kazimierz: sala 3',
  ]);
});
test('klasa 9: lista A…B…A bez wypowiedzi, cytat e-maila „>” i lekcja religii zostają jawne', () => {
  keep([
    // nazwy dzielnic, sal, oddziałów, kontenerów i imieniny: etykieta wraca, treść to wartość pola
    'Kazimierz: zwiedzanie synagog\nPodgórze: obiad\nKazimierz: kolacja',
    'Franciszek: grupa młodzieży\nKlara: grupa seniorów\nFranciszek: spotkanie liderów',
    'Hospicjum, oddziały:\nŁukasz: oddział stacjonarny\nAnna: poradnia\nŁukasz: opieka domowa',
    'Nazwy kontenerów:\nWiktor: produkcja\nKlient: testy\nWiktor: wycofany',
    'Imieniny w kalendarzu:\nWiktoria: grudzień\nBarbara: grudzień\nWiktoria: także w lipcu',
    // cytat odpowiedzi w e-mailu nie jest wątkiem komentarzy
    'w załączeniu plan, który dostałem:\n> Kazimierz: zwiedzanie\n> Wawel: obiad\n> Kazimierz: kolacja',
    '> Temat: dyżury\n> Florian: brama wschodnia\n> Kazimierz: parking',
    '> Uwagi: przesyłam listę\nWiktor: nazwa projektu, Zofia: nazwa serwera',
    // ewangeliści w planie lekcji religii i katechezy: tylko jeden z nich „mówi”
    'Na lekcję religii przygotuj:\nJan: Na początku było Słowo\nŁukasz: Zwiastowanie\nJan: Ja jestem drogą',
    'Plan lekcji religii:\nMateusz: Kazanie na górze\nŁukasz: Syn marnotrawny\nMateusz: Błogosławieństwa',
    'Katecheza dla klasy 2:\nJan: Wesele w Kanie\nMarek: Burza na jeziorze\nJan: Dobry Pasterz',
  ]);
});
test('klasa 9: zwykły czat o parafii, czytaniach albo kolędzie zakrywa wszystkich mówców', () => {
  masked([
    ['[10:00] Paweł: ślub w parafii św. Anny\n[10:01] Ewa: super\n[10:02] Paweł: dzięki', `[10:00] ${N}: ślub w parafii św. Anny\n[10:01] ${N}: super\n[10:02] ${N}: dzięki`],
    ['[09:00] Jan: dzień dobry\n[09:01] Ewa: hej\n[09:02] Jan: czytania jutro?', `[09:00] ${N}: dzień dobry\n[09:01] ${N}: hej\n[09:02] ${N}: czytania jutro?`],
    ['Marek: kolęda u nas w piątek?\nEwa: tak\nMarek: super', `${N}: kolęda u nas w piątek?\n${N}: tak\n${N}: super`],
    ['Tomasz: jesteś w parafii?\nEwa: tak, idę\nTomasz: ok', `${N}: jesteś w parafii?\n${N}: tak, idę\n${N}: ok`],
  ]);
});
test('klasa 9: ocena kształtu rozmowy w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s);
    return performance.now() - t0;
  };
  // każda etykieta wraca raz, tuż po sobie: dawniej każda przechodziła całą listę wypowiedzi
  const pairs = (n: number): string => `Kasia: hej\n${Array.from({ length: n }, (_, i) => `p${i}: a\np${i}: a`).join('\n')}`;
  const fields = (n: number): string => `Anna: start\n${Array.from({ length: n }, (_, i) => `Pole${i}: x\nPole${i}: y`).join('\n')}`;
  pairs(500); // rozgrzewka JIT
  redactPII(pairs(500));
  for (const [name, gen] of [
    ['pary', pairs],
    ['pola', fields],
  ] as const) {
    const [t1, t4] = bestTimes(time, gen(2500), gen(10000), 6);
    expect(t4 / t1, name).toBeLessThan(6);
    const long = gen(20000);
    expect(fastestMs(() => redactPII(long), 2000), name).toBeLessThan(2000);
  }
}, LIMIT_TESTU_CZASU);

test('klasa 12: imiona cudzoziemców z urzędów (UA, BY, RU, arabskie, indyjskie) i brakujące polskie', () => {
  masked([
    // pary z nazwiskiem w zapisie polskim i paszportowym, z odmianą
    ['matka Oksana Burek okazała paszport', `matka ${N} okazała paszport`],
    ['Wnioskodawca Ołeksandr Melnyk złożył wniosek.', `Wnioskodawca ${N} złożył wniosek.`],
    ['Pracodawca zatrudnia OLEKSANDR MELNYK na stanowisku kucharza.', `Pracodawca zatrudnia ${N} na stanowisku kucharza.`],
    ['Decyzję doręczono Ołeksandrowi Melnykowi.', `Decyzję doręczono ${N}.`],
    ['Pełnomocnictwo dla Dmytra Kowalenki z 3 marca.', `Pełnomocnictwo dla ${N} z 3 marca.`],
    ['Świadek Svitlana Bondarenko i Iryna Kovalenko potwierdziły.', `Świadek ${N} i ${N} potwierdziły.`],
    ['Wniosek złożyła Fatima Haddad, obywatelka Syrii.', `Wniosek złożyła ${N}, obywatelka Syrii.`],
    ['Zespół: Priya Raman (analityk).', `Zespół: ${N} (analityk).`],
    // polskie imiona, których słownik nie miał
    ['Oliwier Zając przyszedł z matką.', `${N} przyszedł z matką.`],
    ['Na liście jest Eryk Wilk.', `Na liście jest ${N}.`],
    ['Zawiadomienie otrzymała Daria Nowak.', `Zawiadomienie otrzymała ${N}.`],
  ]);
});
test('klasa 12: słowa pospolite i nazwy własne zbieżne z imionami obcymi zostają jawne', () => {
  const keep = [
    'Na tarasie lokalu nie wolno palić, a ZIELONY TARAS ma ogródek.',
    'Taras Widokowy przy ul. Długiej jest zamknięty.',
    'Omar Jumbo w restauracji kosztuje 120 zł.',
    'Inna Sprawa dotyczy podatku.',
    'Pielgrzymka do Fatimy i Lourdes, Sanktuarium w Fatimie, Matka Boża z Fatimy.',
    'Chór zaśpiewał Regina Coeli i Salve Regina.',
    'Aminy Biogenne oznaczono w surowicy.',
    'Rana Kłuta wymagała szycia.',
    'Król Zygmunt August i Bolesław Chrobry.',
  ];
  masked(keep.map((s) => [s, s]));
});
test('klasa 12: imię i nazwisko wietnamskie po układzie sylab, także z diakrytyką', () => {
  masked([
    ['Małżonek: Tran Thi Hoa, PESEL 86120177363', `Małżonek: ${N}, PESEL [PESEL]`],
    ['Pełnomocnikiem ustanawiam Do Minh Tuan, który pomagał w tłumaczeniu.', `Pełnomocnikiem ustanawiam ${N}, który pomagał w tłumaczeniu.`],
    ['Wniosek złożyła Nguyen Thi Lan.', `Wniosek złożyła ${N}.`],
    ['Nguyễn Văn Hùng złożył wniosek.', `${N} złożył wniosek.`],
    ['Mysiadło, 06.11.2026   Thanh Nguyen', `Mysiadło, 06.11.2026   ${N}`],
  ]);
  // sylaby wieloznaczne bez dwóch typowych dla imienia: miasto, zatoka, nazwisko artysty, zwykłe zdanie
  const keep = [
    'Delegacja odwiedziła Ho Chi Minh i Hanoi.',
    'Zatoka Ha Long jest na liście UNESCO.',
    'Do Hanoi lecieliśmy przez Dubaj.',
    'Obraz Van Gogha wisi w Amsterdamie.',
    'Le Van Long to nazwa restauracji.',
  ];
  masked(keep.map((s) => [s, s]));
  // pseudonim: osoba wietnamska z kluczem nazwiska, ta sama przy drugiej wzmiance
  masked([['Małżonek: Tran Thi Hoa. Podpis: Tran Thi Hoa.', 'Małżonek: [OSOBA-A]. Podpis: [OSOBA-A].']], { pseudonyms: true });
});
test('klasa 12: reguła sylab wietnamskich w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s);
    return performance.now() - t0;
  };
  const caps = (n: number): string => Array.from({ length: n }, () => 'MINH THANH HOA LAN VAN DO').join(' ');
  redactPII(caps(200));
  const [t1, t4] = bestTimes(time, caps(1000), caps(4000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

test('zdrowie klasa 3: zdarzenie zdrowotne przy osobie (zwolnienie, orzeczenie, leczenie, pobyt, zabieg, ciąża, nałóg)', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // zwolnienie lekarskie z okresem, L4, e-ZLA, zasiłek chorobowy, urlop dla poratowania zdrowia
    ['Jan Kowalski przebywa na zwolnieniu lekarskim od 3 do 17 marca 2026 r. i przeszedł zabieg artroskopii kolana.', `${N} przebywa na ${Z} i przeszedł ${Z}.`],
    ['Kierowniczka referatu, Pani Ewa Lis, ma zwolnienie lekarskie do 27.11, proszę o zastępstwo.', `Kierowniczka referatu, Pani ${N}, ma ${Z}, proszę o zastępstwo.`],
    ['Nieobecni: Jan Nowak (zwolnienie lekarskie), Anna Lis (urlop).', `Nieobecni: ${N} (${Z}), ${N} (urlop).`],
    ['Nauczycielka przebywa na urlopie dla poratowania zdrowia do 31.08.2026 r.', `Nauczycielka przebywa na ${Z}.`],
    ['Uwagi:\n- poz. 4: w maju 6 dni zasiłku chorobowego.', `Uwagi:\n- poz. 4: w maju ${Z}.`],
    ['Od poniedziałku jestem na L4, wracam 20 maja.', `Od poniedziałku jestem na ${Z}, wracam 20 maja.`],
    // orzeczenie, stopień niepełnosprawności z symbolem, niezdolność do samodzielnej egzystencji, opinia WWR
    ['Syn wnioskodawczyni ma orzeczenie o potrzebie kształcenia specjalnego.', `Syn wnioskodawczyni ma ${Z}.`],
    ['Wnioskodawca legitymuje się orzeczeniem o znacznym stopniu niepełnosprawności, symbol 10-N.', `Wnioskodawca legitymuje się ${Z}.`],
    ['Ubezpieczony jest częściowo niezdolny do pracy.', `Ubezpieczony jest ${Z}.`],
    ['Skarżąca jest całkowicie niezdolna do\nsamodzielnej egzystencji.', `Skarżąca jest ${Z}.`],
    ['Córka ma opinię o potrzebie wczesnego wspomagania rozwoju.', `Córka ma ${Z}.`],
    ['[X] dziecko z orzeczeniem o niepełnosprawności', `[X] dziecko z ${Z}`],
    // leczenie i terapia z rodzajem, „leczy się”, opieka specjalisty
    ['Matka od lat leczy się psychiatrycznie, w 2024 r. była w szpitalu psychiatrycznym.', `Matka od lat ${Z}, w 2024 r. była w ${Z}.`],
    ['Brat skarżącego był skierowany na leczenie psychiatryczne.', `Brat skarżącego był skierowany na ${Z}.`],
    ['Ojciec dziecka jest uzależniony od alkoholu i przerwał terapię uzależnień.', `Ojciec dziecka jest ${Z} i przerwał ${Z}.`],
    ['Oskarżony od lat jest uzależniony od metamfetaminy.', `Oskarżony od lat jest ${Z}.`],
    ['Chłopiec korzysta z pomocy psychologa szkolnego i uczęszcza na terapię integracji sensorycznej.', `Chłopiec ${Z} i uczęszcza na ${Z}.`],
    // pobyt w szpitalu i sanatorium, zabieg z dopowiedzeniem medycznym, stan po zawale i udarze, endoproteza
    ['Do końca miesiąca przebywam w sanatorium po operacji kręgosłupa.', `Do końca miesiąca przebywam ${Z}.`],
    ['Pan Nowak jest po operacji, wraca w poniedziałek.', `Pan ${N} jest ${Z}, wraca w poniedziałek.`],
    ['Pracownik od zawału serca pracuje na pół etatu.', `Pracownik ${Z} pracuje na pół etatu.`],
    ['Babcia porusza się o kulach po endoprotezie biodra.', `Babcia ${Z} po ${Z}.`],
    // ciąża z tygodniem, ciąża zagrożona, dalsza wzmianka w tym samym zdaniu
    ['Pani Maria Nowak jest w 20. tygodniu ciąży, ciąża zagrożona.', `Pani ${N} jest ${Z}, ${Z}.`],
    ['U pani Ewy Kos trwa 30. tydzień ciąży, ciążę prowadzi lekarz rodzinny.', `U pani ${N} trwa ${Z}, ${Z} prowadzi lekarz rodzinny.`],
    // leczenie przewlekłe przy osobie
    ['Do południa jestem na dializach, proszę dzwonić po 15.', `Do południa jestem na ${Z}, proszę dzwonić po 15.`],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
  keep(
    [
      // przepis, pouczenie, regulamin, warunek: bez osoby wskazanej z nazwy
      'Zwolnienia lekarskie należy dostarczyć w ciągu 7 dni.',
      'Zgodnie z art. 92 Kodeksu pracy za czas zwolnienia lekarskiego pracownik zachowuje prawo do wynagrodzenia.',
      'Pracownikowi przebywającemu na zwolnieniu lekarskim przysługuje zasiłek chorobowy.',
      'Jeżeli pracownik przebywa na zwolnieniu lekarskim, nie może wykonywać pracy.',
      'Wynagrodzenie chorobowe za okres zwolnienia lekarskiego wypłaca pracodawca.',
      'Zwolnienie lekarskie wystawia lekarz w formie elektronicznej (e-ZLA).',
      'Do wniosku należy dołączyć orzeczenie o stopniu niepełnosprawności.',
      'Świadczenie przysługuje osobom ze znacznym lub umiarkowanym stopniem niepełnosprawności.',
      'Uczniowie posiadający orzeczenie o potrzebie kształcenia specjalnego mają zapewnione zajęcia.',
      'Pracownik może skorzystać z urlopu dla poratowania zdrowia po 7 latach pracy.',
      'Kobiety w ciąży do 12. tygodnia ciąży mogą skorzystać z badań prenatalnych.',
      'Wniosek o skierowanie na leczenie odwykowe składa się do gminnej komisji.',
      // nazwa instytucji i usługa placówki
      'Powiatowy Zespół do Spraw Orzekania o Niepełnosprawności w Krakowie wydaje orzeczenia o niepełnosprawności.',
      'Poradnia Leczenia Uzależnień w Oświęcimiu prowadzi terapię uzależnienia od alkoholu dla mieszkańców gminy.',
      'Gmina finansuje leczenie odwykowe w ramach programu profilaktyki.',
      'Szpital ogłasza przetarg na dostawę endoprotez stawu biodrowego.',
      // funkcjonariusz i pracownik w funkcji, terapeuta prowadzący terapię
      'Pani Anna Nowak, kierownik działu kadr, przyjmuje zwolnienia lekarskie w pokoju 12.',
      'Pan Adam Lis odpowiada za rozliczanie zasiłków chorobowych.',
      'Pani Ewa Lis, logopeda, prowadzi terapię logopedyczną w poradni.',
      'Pani Anna Kowalska pracuje w szpitalu psychiatrycznym jako pielęgniarka.',
      'Pani Ewa Lis ukończyła szkołę psychoterapii w Krakowie.',
      // słowa bez znaczenia medycznego
      'Pan Jan Nowak został zwolniony z pracy, zwolnienie z opłat dotyczy go od maja.',
      'Skazany przebywa na zwolnieniu warunkowym od 2025 r.',
      'Po operacji bankowej klient otrzymuje potwierdzenie.',
      'Pan Nowak jest po operacji przejęcia spółki.',
      'Most po zabiegu konserwacji przęseł jest przejezdny.',
      'Firma jest uzależniona od dostawcy z Chin.',
      'Wnioskodawca jest uzależniony od pomocy społecznej.',
      'Linia L4 została wyłączona, operator ma L4 w grafiku jako nazwę hali.',
      'Karta informacyjna leczenia szpitalnego zawiera rozpoznanie.',
      // pusta opcja formularza
      '[ ] dziecko z orzeczeniem o niepełnosprawności',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 3: frazy zdarzeń w czasie liniowym (długie odstępy, powtórzenia)', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZDROWIE'] });
    return performance.now() - t0;
  };
  const block = (n: number): string =>
    Array.from({ length: n }, () => `przebywa${' '.repeat(40)}na${' '.repeat(40)}zwolnieniu po operacji kolana orzeczenie o 12. tygodniu ciąży`).join(' ');
  redactPII(block(50));
  const [t1, t4] = bestTimes(time, block(250), block(1000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

test('zdrowie klasa 3: imiesłów, zabieg po budowie słowa, pobyt, angielski; temat pisma i podmiot rzeczowy zostają', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // imiesłów bierny po łączniku
    ['Matka małoletniego jest od lat leczona psychiatrycznie.', `Matka małoletniego jest od lat ${Z}.`],
    ['Pan Kamil Ryba był operowany na przepuklinę pachwinową w czerwcu.', `Pan ${N} był ${Z} w czerwcu.`],
    ['Pani Ewelina Gryc była hospitalizowana w klinice kardiologii.', `Pani ${N} była ${Z}.`],
    ['Mąż powódki od roku jest dializowany.', `Mąż powódki od roku jest ${Z}.`],
    ['Brat skarżącej jest leczony z powodu cukrzycy.', `Brat skarżącej jest ${Z} z powodu ${Z}.`],
    // zabieg po budowie słowa i z narządem
    ['Matka małoletniego przeszła mastektomię w ubiegłym roku.', `Matka małoletniego przeszła ${Z} w ubiegłym roku.`],
    ['Pan Damian Kos przeszedł zabieg koronarografii.', `Pan ${N} przeszedł ${Z}.`],
    ['Wnioskodawczyni jest po przeszczepie nerki.', `Wnioskodawczyni jest ${Z}.`],
    ['Dziadek dzieci porusza się na wózku po amputacji nogi.', `Dziadek dzieci ${Z}.`],
    ['Babcia małoletniej jest po wszczepieniu rozrusznika serca.', `Babcia małoletniej jest ${Z}.`],
    ['Pani Elżbieta Kurek miała w lutym zabieg usunięcia macicy.', `Pani ${N} miała w lutym ${Z}.`],
    ['Pani Sylwia Tomczak przebywała na oddziale ginekologicznym po poronieniu.', `Pani ${N} przebywała ${Z}.`],
    // pobyt, placówka, renta, szyk odwrócony, urlop zdrowotny
    ['Pozwany kilkukrotnie trafiał do izby wytrzeźwień.', `Pozwany kilkukrotnie trafiał ${Z}.`],
    ['Ojciec dziecka przebywa w zakładzie leczniczym dla osób uzależnionych.', `Ojciec dziecka przebywa ${Z}.`],
    ['Wnioskodawczyni dwukrotnie przebywała na detoksie.', `Wnioskodawczyni dwukrotnie przebywała ${Z}.`],
    ['Syn wnioskodawczyni przebywał na turnusie rehabilitacyjnym w Busku-Zdroju.', `Syn wnioskodawczyni przebywał ${Z} w Busku-Zdroju.`],
    ['Wnioskodawca od 2019 r. pobiera rentę z tytułu niezdolności do pracy.', `Wnioskodawca od 2019 r. pobiera ${Z}.`],
    ['Pan Michał Bielecki jest niepełnosprawny w stopniu znacznym.', `Pan ${N} jest ${Z}.`],
    ['Pan Ryszard Kłos od maja korzysta z urlopu zdrowotnego.', `Pan ${N} od maja korzysta z ${Z}.`],
    ['Syn stron jest pod stałą opieką neurologa dziecięcego.', `Syn stron jest ${Z}.`],
    ['Pani Iwona Kos przyjmuje sertralinę.', `Pani ${N} przyjmuje ${Z}.`],
    // słowa reguły po spójniku nie blokują opisu faktu
    ['Mąż wnioskodawczyni przebywa na zwolnieniu lekarskim i nie może pracować.', `Mąż wnioskodawczyni przebywa na ${Z} i nie może pracować.`],
    ['Matka dzieci jest po udarze niedokrwiennym i wymaga opieki.', `Matka dzieci jest ${Z} i wymaga opieki.`],
    ['Ojciec jest po operacji biodra i każdego dnia chodzi o kulach.', `Ojciec jest ${Z} i każdego dnia ${Z}.`],
    ['Uczeń ma orzeczenie o potrzebie kształcenia specjalnego, więc może korzystać z dowozu.', `Uczeń ma ${Z}, więc może korzystać z dowozu.`],
    // pisma dwujęzyczne
    ['Ms Anna Kowalska is on sick leave until 30 November.', `Ms ${N} is ${Z}.`],
    ['Mr John Smith underwent knee surgery in May.', `Mr ${N} underwent ${Z} in May.`],
    ['The applicant is 24 weeks pregnant.', `The applicant is ${Z}.`],
    ['Mr Piotr Nowak was admitted to a psychiatric hospital in March.', `Mr ${N} was ${Z} in March.`],
    ['Ms Ewa Lis holds a certificate of moderate disability.', `Ms ${N} holds a ${Z}.`],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
  keep(
    [
      // narzędnik rzeczownika na -łem nie jest pierwszą osobą
      'Zgodnie z artykułem 92 Kodeksu pracy za czas zwolnienia lekarskiego pracownik zachowuje prawo do wynagrodzenia.',
      'Rozliczenie zasiłku chorobowego odbywa się w porozumieniu z działem płac.',
      'Zgodnie z rozdziałem 4 regulaminu pracy urlop dla poratowania zdrowia udzielany jest na wniosek.',
      'Posiedzenie z udziałem dyrektora szpitala dotyczyło leczenia psychiatrycznego dzieci.',
      'Kościołem parafialnym zarządza proboszcz, a leczenie odwykowe organizuje caritas.',
      // „poz. N” w przepisie, tabeli i pakiecie przetargu
      'Na podstawie ustawy (Dz. U. z 2024 r., poz. 146) zwolnienie lekarskie jest wystawiane w systemie e-ZLA.',
      'Tabela 3, poz. 12: zasiłek chorobowy w kwocie 1200 zł.',
      'Wykaz poz. 7 obejmuje urlop dla poratowania zdrowia dla nauczycieli.',
      'Pakiet 2, poz. 3: endoprotezy stawu biodrowego cementowane, 40 sztuk.',
      // strona internetowa i strona dokumentu, zaimek w innym członie
      'Druk zwolnienia lekarskiego jest dostępny na stronie internetowej ZUS.',
      'Na stronie 4 opisano leczenie odwykowe.',
      'Strona internetowa szpitala zawiera informacje o leczeniu onkologicznym.',
      'Dyrektor oddziału ZUS, a jego zastępca rozpatruje wnioski o świadczenie rehabilitacyjne.',
      'On zwrócił uwagę, że psychoterapia dla dzieci jest trudno dostępna w powiecie.',
      // podmiot rzeczowy i pobyt w funkcji
      'Przesyłka trafiła do szpitala w Kielcach 3 marca, odebrał ją pan Nowak.',
      'Pismo pana Jana Kowalskiego trafiło do szpitala w Radomiu.',
      'Siostra przełożona zakonu przebywa w szpitalu jako kapelan.',
      'Delegacja radnych przebywała w szpitalu powiatowym z wizytą.',
      // rzeczownik czynności bez narządu
      'Pan Jan Nowak zgłosił, że po zabiegu usunięcia drzew teren zostanie uporządkowany.',
      'Lekarze przeprowadzili w 2025 r. 120 zabiegów wszczepienia rozrusznika serca.',
      // podmiot zbiorowy, pouczenie, temat pisma, pytanie formularza
      'Pracownicy obsługują e-ZLA.',
      'Pracownicy przebywający na zwolnieniu lekarskim otrzymują wynagrodzenie chorobowe.',
      'Ubezpieczony wykorzystuje zwolnienie lekarskie zgodnie z celem.',
      'Mam pytanie o zasady przyznawania świadczenia rehabilitacyjnego.',
      'Otrzymałem pytanie o urlop dla poratowania zdrowia nauczycieli.',
      'Anna Kowalska zapytała o kolejki do psychoterapii w powiecie.',
      'Pan Adam Nowak otrzymał certyfikat z psychoterapii poznawczo-behawioralnej.',
      'Czy dziecko posiada orzeczenie o niepełnosprawności? TAK / NIE',
      'Na stronie BIP opublikowano wykaz poradni leczenia uzależnień.',
      'Według danych GUS co trzeci pracownik był w ubiegłym roku na zwolnieniu lekarskim.',
      'Art. 26. Osoba uzależniona od alkoholu może zostać skierowana na leczenie odwykowe.',
      // angielski: przepis i grupa
      'Patients who underwent knee surgery may apply for rehabilitation.',
      'Employees on sick leave must submit a medical certificate.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 3: imiesłowy, zabiegi i temat pisma w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZDROWIE'] });
    return performance.now() - t0;
  };
  const block = (n: number): string =>
    Array.from(
      { length: n },
      () => `jest${' '.repeat(8)}od lat${' '.repeat(8)}leczona po przeszczepie nerki, trafiał${' '.repeat(8)}do szpitala jako zasady wypłaty zasiłku chorobowego ${'a'.repeat(60)}łem z udziałem`,
    ).join(' ');
  redactPII(block(50));
  const [t1, t4] = bestTimes(time, block(250), block(1000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

test('zdrowie klasa 3: rola osoby przy zdarzeniu (urzędnik, świadczeniodawca, autor pisma, rzecz, instytucja)', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // osoba z funkcją dalej jest pacjentem, gdy zdarzenie dotyczy jej samej (czasownik pobytu, posiadania)
    ['Pan Nowak, magazynier, przebywa na zwolnieniu lekarskim od 2 do 16 maja.', `Pan ${N}, magazynier, przebywa na ${Z}.`],
    ['Pan Nowak, inspektor ZUS, przebywa na zwolnieniu lekarskim do końca miesiąca.', `Pan ${N}, inspektor ZUS, przebywa na ${Z} do końca miesiąca.`],
    ['Pani Nowak, nauczycielka, przebywa na urlopie dla poratowania zdrowia.', `Pani ${N}, nauczycielka, przebywa na ${Z}.`],
    // imiesłów dwuznaczny z dopowiedzeniem medycznym albo z człowiekiem jako podmiotem
    ['Pani Nowak była operowana na przepuklinę kręgosłupa.', `Pani ${N} była ${Z}.`],
    ['Pan Nowak był diagnozowany w klinice neurologii.', `Pan ${N} był ${Z}.`],
    ['Pozwany jest leczony psychiatrycznie od 2020 r.', `Pozwany jest ${Z} od 2020 r.`],
    ['Jest leczona psychiatrycznie.', `Jest ${Z}.`],
    ['Pan Nowak był operowany w szpitalu wojewódzkim.', `Pan ${N} był ${Z}.`],
    // lek po czasowniku: człowiek albo podmiot domyślny
    ['Pani Nowak przyjmuje sertralinę.', `Pani ${N} przyjmuje ${Z}.`],
    ['Od roku przyjmuje escitalopram.', `Od roku przyjmuje ${Z}.`],
    // pobyt z celem medycznym, czasownik z wielkiej litery, podmiot ze zdania głównego, zdanie względne
    ['Trafiłam do szpitala na obserwację.', `Trafiłam ${Z} na obserwację.`],
    ['Pani Kowalska trafiła do szpitala z silnym bólem brzucha.', `Pani ${N} trafiła ${Z} z silnym bólem brzucha.`],
    ['Konkubent przyznał, że „pije za dużo” i dwa razy trafił do izby wytrzeźwień.', `Konkubent przyznał, że „${Z}” i dwa razy trafił ${Z}.`],
    [
      'W mieszkaniu przebywa także córka stron, Oliwia Kaczor, która korzysta z pomocy psychologa szkolnego.',
      `W mieszkaniu przebywa także córka stron, ${N}, która ${Z}.`,
    ],
    // zdarzenie po łączniku i przyimku, wartość pola w druku z danymi osoby, dalsza wzmianka
    ['pracuje zdalnie bo jestem po operacji kolana i nie moge dojezdzac', `pracuje zdalnie bo jestem ${Z} i nie moge dojezdzac`],
    [
      'Imię i nazwisko: Jan Kowalski\n03. Orzeczenie: umiarkowany stopień niepełnosprawności, symbol 05-R (choroby narządu ruchu)',
      `Imię i nazwisko: ${N}\n03. Orzeczenie: ${Z}`,
    ],
    [
      'Komisja skierowała Mirosława Kaczora na badanie. Po otrzymaniu opinii wniosek o zobowiązanie do leczenia odwykowego trafi do sądu.',
      `Komisja skierowała ${N} na badanie. Po otrzymaniu opinii wniosek o zobowiązanie do ${Z} trafi do sądu.`,
    ],
    [
      'Matka małoletniego, Anna Nowak, mieszka w Lublinie. Od roku jest na rencie z tytułu niezdolności do pracy.',
      `Matka małoletniego, ${N}, mieszka w [MIEJSCOWOŚĆ]. Od roku jest na ${Z}.`,
    ],
    // podstawa prawna w konkretnej sprawie nie zasłania osoby; tytuł ustawy zostaje jawny
    [
      'Wnioskodawczyni, Pani Anna Lis, wnosi o zobowiązanie uczestnika do leczenia odwykowego na podstawie ustawy o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi.',
      `Wnioskodawczyni, Pani ${N}, wnosi o zobowiązanie uczestnika do ${Z} na podstawie ustawy o wychowaniu w trzeźwości i przeciwdziałaniu alkoholizmowi.`,
    ],
    // angielski z człowiekiem
    ['My son is disabled and needs care.', `My son is ${Z} and needs care.`],
    ['He holds a disability certificate.', `He holds a ${Z}.`],
    ['She was taken to the hospital after the accident.', `She was ${Z} after the accident.`],
  ];
  for (const [t, want] of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(want);
    expect(redactPII(once).redacted, `idempotencja: ${t}`).toBe(once);
  }
  keep(
    [
      // urzędnik z nazwiska i zdanie normatywne w zdaniu podrzędnym, temat decyzji i pytania
      'Pani Anna Nowak, kierownik działu kadr, przypomina, że zwolnienie lekarskie należy dostarczyć w ciągu 7 dni.',
      'Pan Jan Kowalski, inspektor ZUS, wyjaśnił, że zasiłek chorobowy przysługuje od 31. dnia niezdolności do pracy.',
      'Pani Ewa Zielińska, inspektor ZUS, wydała decyzję w sprawie renty z tytułu niezdolności do pracy.',
      'Pan Kowalski pyta, czy renta z tytułu niezdolności do pracy podlega opodatkowaniu.',
      'Pan Nowak wyjaśnił, że od stycznia zmieni się wysokość zasiłku chorobowego.',
      // świadczeniodawca, fundator, specjalista, grupa po frazie
      'Pan Nowak, wójt gminy, ufundował pobyt w hospicjum dla samotnych mieszkańców.',
      'Pan Nowak, proboszcz, udostępnia salę parafialną na mityngi AA.',
      'Dr Anna Kowalska od 20 lat zajmuje się leczeniem onkologicznym dzieci.',
      'Pani Kowalska, logopeda, zajmuje się terapią logopedyczną w przedszkolu nr 3.',
      'Pani Nowak jest specjalistką od psychoterapii poznawczo-behawioralnej.',
      'Pan Nowak, nauczyciel WF, prowadzi zajęcia z gimnastyki korekcyjnej i terapii ręki.',
      'Radna zwróciła uwagę na brak leczenia psychiatrycznego dla dzieci w powiecie.',
      // autor pisma w pierwszej osobie w innej roli niż pacjent
      'Mam przyjemność poinformować, że Fundacja sfinansuje pobyt na turnusie rehabilitacyjnym dla 20 dzieci z gminy.',
      'W załączniku przesyłam mój raport o absencji chorobowej w spółce za 2025 r.',
      'Mam wątpliwość co do zasiłku chorobowego dla pracowników tymczasowych.',
      'Jestem lekarzem orzecznikiem i od lat wydaję orzeczenia o niezdolności do pracy.',
      'Mam 15 lat doświadczenia w terapii uzależnień od alkoholu.',
      'Podczas narady omawiałam z zespołem absencję chorobową w wydziale.',
      // narzędnik rzeczownika na -łem po przymiotniku i przyimku
      'Wskaźnik absencji chorobowej w zakładzie spadł w porównaniu z ubiegłym kwartałem.',
      'Absencja chorobowa w porównaniu z poprzednim kwartałem wzrosła o 3 punkty.',
      // pobyt bez leczenia: cel, godziny pracy, czynność, zawód, rzecz
      'Klient zgłosił się do szpitala z reklamacją dotyczącą faktury.',
      'Pan Nowak zgłosił się do szpitala w sprawie praktyk studenckich.',
      'Pani Nowak zgłosiła się do szpitala na rozmowę kwalifikacyjną.',
      'Pan Nowak trafił do szpitala na staż podyplomowy.',
      'Pani Kowalska, studentka, została przyjęta na oddział pediatrii na praktyki.',
      'Pan Nowak, konserwator, przebywał w szpitalu od 8:00 do 16:00, naprawiając windy.',
      'Teczka Pana Nowaka leży w szpitalu od tygodnia.',
      'Pan Nowak, elektryk, został skierowany do szpitala wojewódzkiego do naprawy agregatu.',
      'Pani Nowak została przyjęta do szpitala na stanowisko sekretarki medycznej.',
      'Pan Nowak skierowany do szpitala na kontrolę przeciwpożarową sporządził protokół.',
      // imiesłów bez człowieka i bez dopowiedzenia medycznego, rehabilitacja prawna
      'Budynek był diagnozowany pod kątem zawilgocenia ścian.',
      'Teren był napromieniowany po awarii w elektrowni.',
      'Pomnikowy dąb jest leczony przez arborystów od trzech lat.',
      'Sąd uznał, że Pan Nowak został rehabilitowany w 1991 r. po wyroku z czasów PRL.',
      'Silnik samochodu Pana Nowaka był diagnozowany w stacji kontroli pojazdów.',
      'Dron był operowany przez strażaka z JRG nr 2.',
      'Teren po żwirowni jest rehabilitowany przyrodniczo.',
      'Rachunek był operowany przez pełnomocnika.',
      'Pan Nowak był leczony przez kolegów z pracy jak bohater.',
      // zwolnienie niezdrowotne, „leczy się” bezosobowe, lek przy instytucji
      'Pan Nowak był na zwolnieniu dyscyplinarnym, o którym mowa w piśmie.',
      'Pan Nowak jest na zwolnieniu grupowym objętym porozumieniem.',
      'Na tym oddziale leczy się głównie seniorów po udarach.',
      'Pan Nowak, ordynator, mówi, że w poradni leczy się dorosłych i dzieci.',
      'Hurtownia przyjmuje Ibuprom i Apap do magazynu w poniedziałki.',
      'Placówka przyjmuje Xanax tylko na podstawie zamówienia.',
      // reguła z podmiotem ogólnym i zdaniem względnym, temat pola formularza
      'Pracownik, który przebywa na zwolnieniu lekarskim, nie może wykonywać pracy zarobkowej.',
      'W okresie pandemii COVID-19 pracownik, który przedstawi zwolnienie lekarskie, zachowuje prawo do wynagrodzenia.',
      'Imię i nazwisko: Jan Kowalski\nTemat szkolenia: orzeczenie o niepełnosprawności w praktyce urzędu',
      // angielski: idiom, rzecz, część szpitala, sprawa urzędowa
      'He had a stroke of genius during the negotiations.',
      'His access was disabled after he left the company.',
      'He is committed to the hospital expansion project.',
      'He was taken to the hospital cafeteria for a meeting with the board.',
      'She drafted the disability pension reform for the ministry.',
      'She works on the disability pension reform at the ministry.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 3: rola osoby, podmiot i cel pobytu w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZDROWIE'] });
    return performance.now() - t0;
  };
  const block = (n: number): string =>
    Array.from(
      { length: n },
      () =>
        'Pan Jan Nowak, kierownik działu, przypomina, że zwolnienie lekarskie należy dostarczyć. Pan Nowak, konserwator, przebywał w szpitalu od 8:00 do 16:00, naprawiając windy, a córka, która korzysta z pomocy psychologa, prowadzi zajęcia z gimnastyki i terapii ręki; Hurtownia przyjmuje Ibuprom, most był diagnozowany.',
    ).join(' ');
  redactPII(block(50));
  const [t1, t4] = bestTimes(time, block(250), block(1000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

// ── Zdrowie klasa 4: rozpoznanie spoza listy chorób, kod ICD w zdaniu, uraz ──
test('zdrowie klasa 4: rozpoznanie po kotwicy, nazwa choroby po budowie słowa, kod ICD-10 i ICD-11, uraz', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // kotwica rozpoznania i nazwa spoza listy: do końca frazy, z dopowiedzeniem i kodem
    ['U wnioskodawczyni rozpoznano toczeń rumieniowaty układowy, co potwierdza dokumentacja.', `U wnioskodawczyni rozpoznano ${Z}, co potwierdza dokumentacja.`],
    ['Syn stron ma zdiagnozowaną mukowiscydozę i wymaga codziennej fizjoterapii.', `Syn stron ma zdiagnozowaną ${Z} i wymaga codziennej ${Z}.`],
    ['Zdiagnozowano u niej endometriozę oraz niedoczynność tarczycy.', `Zdiagnozowano u niej ${Z} oraz ${Z}.`],
    ['W wywiadzie: padaczka od 12. roku życia, obecnie bez napadów.', `W wywiadzie: ${Z} od 12. roku życia, obecnie bez napadów.`],
    ['Kurator ustaliła, że uczestnik postępowania ma rozpoznane PTSD i przyjmuje leki.', `Kurator ustaliła, że uczestnik postępowania ma rozpoznane ${Z} i przyjmuje leki.`],
    ['Małoletni ma rozpoznane zaburzenia ze spektrum autyzmu (6A02).', `Małoletni ma rozpoznane ${Z}.`],
    ['Psychiatra rozpoznała zespół hiperkinetyczny z zaburzeniami uwagi (F90.0).', `Psychiatra rozpoznała ${Z}.`],
    ['Biegły stwierdził u powoda zespół stresu pourazowego po wypadku.', `Biegły stwierdził u powoda ${Z} po wypadku.`],
    // budowa słowa: -opatia, -algia, -oza, dys-, niedo-, skrót rozpoznania, alergen
    ['Pacjentka cierpi na fibromialgię i neuropatię cukrzycową.', `Pacjentka cierpi na ${Z} i ${Z}.`],
    ['Z opinii poradni wynika, że Julia ma dysleksję rozwojową i dyskalkulię.', `Z opinii poradni wynika, że Julia ma ${Z} i ${Z}.`],
    ['Podopieczna ma niedowład lewostronny po udarze krwotocznym mózgu.', `Podopieczna ma ${Z}.`],
    ['Babcia ma demencję i wymaga stałej opieki.', `Babcia ma ${Z} i ${Z}.`],
    ['Antek ma alergię na białko mleka krowiego, wymaga specjalnej diety.', `Antek ma ${Z}, wymaga specjalnej diety.`],
    ['PL: Mam umiarkowany niedosłuch i noszę aparaty słuchowe.', `PL: Mam ${Z} i noszę ${Z}.`],
    // choroba z listy przy osobie i czasowniku „ma”, stopień przed nazwą i kod po niej w tej samej masce
    ['Pani Tereska źle sypia, ma nadciśnienie tętnicze i bierze leki.', `Pani [IMIĘ I NAZWISKO] źle sypia, ma ${Z} i bierze leki.`],
    ['Pani Nowak przyjmuje leki na nadciśnienie tętnicze.', `Pani [IMIĘ I NAZWISKO] przyjmuje leki na ${Z}.`],
    ['Pani Nowak opowiadała w artykule o chorobie Alzheimera swojej matki.', `Pani [IMIĘ I NAZWISKO] opowiadała w artykule o ${Z} swojej matki.`],
    ['Wnioskodawca leczy się z powodu przewlekłej obturacyjnej choroby płuc (J44.9).', `Wnioskodawca ${Z} z powodu ${Z}.`],
    ['Strona leczy się z powodu depresji nawracającej (F33.1), co ogranicza jej pracę.', `Strona ${Z} z powodu ${Z}, co ogranicza jej pracę.`],
    ['Leszek nie przyszedł z powodu zwolnienia lekarskiego (grypa z powikłaniami).', `Leszek nie przyszedł z powodu ${Z}.`],
    // uraz z wyrazem między nazwą a częścią ciała i z łamaniem wiersza
    ['Pacjent lat 32. W RTG stwierdzono złamanie\ntrzonu kości piszczelowej lewej z przemieszczeniem.', `Pacjent lat 32. W RTG stwierdzono ${Z}.`],
    ['Uczestniczka nr 1 uskarżała się na ból karku.', `Uczestniczka nr 1 uskarżała się na ${Z}.`],
    // angielski
    ['EN: I have a moderate hearing impairment and use hearing aids.', `EN: I have a ${Z} and use ${Z}.`],
    ['Mr Zieliński underwent treatment for acute lymphoblastic leukaemia in 2021.', `[IMIĘ I NAZWISKO] underwent treatment for ${Z} in 2021.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // nagłówek „Rozpoznanie” bez dwukropka nad akapitem opinii
  expect(redactPII('Szybko się męczył.\n\nRozpoznanie\nDysleksja rozwojowa o charakterze mieszanym u ucznia z ADHD.\n\nZalecenia').redacted).toBe(
    `Szybko się męczył.\n\nRozpoznanie\n${Z}\n\nZalecenia`,
  );
  // idempotencja: drugi przebieg nic nie dokłada
  for (const [t] of cases) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
  }
});

test('zdrowie klasa 4: bez rozpoznania osoby zostaje (zespół ludzi, stwierdzenie urzędowe, przenośnia, grupa, przepis)', () => {
  keep(
    [
      'Zespół Szkół nr 2 w Krakowie ogłasza nabór.',
      'Posiedzenie Zespołu Kontroli Zarządczej odbyło się 3 marca.',
      'Zespół Zarządzania Kryzysowego obradował w nocy.',
      'Zespół Pieśni i Tańca „Mazowsze” wystąpi w hali.',
      'Projekt prowadzi zespół Nowaka z Politechniki.',
      'Zespół Nowaka rozpoznał problem z instalacją.',
      'W trakcie kontroli stwierdzono naruszenie przepisów o zamówieniach publicznych.',
      'Stwierdzono uszkodzenie dachu oraz pęknięcie ściany nośnej budynku.',
      'Zakład stwierdził zużycie łożysk i złamanie wału silnika.',
      'Kontrola stwierdziła wady prawne umowy oraz wadę fizyczną towaru.',
      'Świadek rozpoznała oskarżonego na okazanym zdjęciu.',
      'Sąd rozpoznał apelację pozwanego na rozprawie.',
      'Gmina ma rozpoznane potrzeby mieszkańców w zakresie transportu.',
      'Rozpoznano u niego talent muzyczny i skierowano do szkoły.',
      'Firma ma zdiagnozowane problemy z płynnością finansową.',
      'Prokuratura prowadzi postępowanie z powodu podejrzenia popełnienia przestępstwa.',
      'Diagnoza potrzeb rynku pracy w powiecie została opracowana przez urząd.',
      'W wywiadzie dla radia burmistrz mówił o grypie.',
      'W wywiadzie środowiskowym ustalono, że rodzina mieszka w trudnych warunkach.',
      'Pracownik był nieobecny z powodu choroby.',
      'Wniosek złożono z powodu choroby dziecka.',
      'Mieszkaniec skarży się na brak informacji z urzędu.',
      'Pan Kowalski skarży się na hałas z warsztatu sąsiada.',
      'W piśmie wskazano na zaburzenia w dostawach energii z powodu awarii sieci.',
      'Objawy kryzysu gospodarczego są widoczne w regionie.',
      'Stan po remoncie: lokal zdatny do zamieszkania.',
      'Choroba holenderska gospodarki to znane zjawisko.',
      'Firma ma anemię inwestycyjną, a prezes to potwierdził.',
      'Pan Kowalski ma alergię na biurokrację.',
      'Skarżący wskazał na nostalgię i sympatię do dawnych czasów.',
      'Prognoza pogody zapowiada opady. Diagnoza usterki zajęła mechanikowi dwa dni.',
      'Wirtuoza fortepianu przywitała publiczność. Glukoza i fruktoza to cukry.',
      'Odra wylała w okolicach Wrocławia.',
      // grupa, temat, przepis, statystyka
      'Wiele osób choruje na grypę w sezonie jesiennym.',
      'Objawy grypy to gorączka i kaszel.',
      'Zespół Aspergera to całościowe zaburzenie rozwoju.',
      'Dzieci z autyzmem mają prawo do wczesnego wspomagania rozwoju.',
      'Rodzice dzieci z ADHD spotkają się w szkole.',
      'Pani Kowalska prowadzi terapię dzieci z autyzmem.',
      'Pani Kowalska jest specjalistką od autyzmu i dysleksji.',
      'Dyrektor szpitala, Pan Jan Nowak, omówił leczenie cukrzycy u dzieci.',
      'Sklep medyczny oferuje aparaty słuchowe i implanty ślimakowe.',
      'Rozporządzenie określa wykaz chorób zawodowych.',
      'Leczenie nowotworów w Polsce finansuje NFZ.',
      'Hearing loss affects many people and employers should provide hearing aids.',
      // choroba jako temat wypowiedzi albo działania dla wszystkich
      'Radna zapytała o szczepienia na COVID-19 w szkołach.',
      'Pan Kowalski, pracownik sanepidu, omawiał zasady izolacji przy COVID-19.',
      'Pani Nowak napisała artykuł o nadciśnieniu tętniczym.',
      'Uczeń przygotował referat o chorobie Alzheimera.',
      // obserwacja zachowania to nie rozpoznanie (polityka)
      'Pracownik jest drażliwy i ma trudności z koncentracją.',
      // kod niebędący kodem choroby
      'Sygnatura akt II K 123/24, sala A12, kod rabatowy F32A.',
      'Rozpoznanie\nSąd zważył, co następuje.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 4: fraza rozpoznania w czasie liniowym', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZDROWIE'] });
    return performance.now() - t0;
  };
  const block = (n: number): string =>
    Array.from(
      { length: n },
      () =>
        'U syna rozpoznano zespół hiperkinetyczny z zaburzeniami uwagi (F90.0) i alergię na białko mleka krowiego; stwierdzono złamanie trzonu kości piszczelowej lewej, a Zespół Szkół stwierdził naruszenie zasad z powodu awarii.',
    ).join(' ');
  redactPII(block(50));
  const [t1, t4] = bestTimes(time, block(250), block(1000), 6);
  expect(t4 / t1).toBeLessThan(6);
}, LIMIT_TESTU_CZASU);

test('zdrowie klasa 4: rozpoznanie w zdaniu ogólnym zostaje (warunek, zdanie względne reguły, kwantyfikator, grupa, dane zbiorcze)', () => {
  keep(
    [
      // warunek: przypadek możliwy, a nie fakt o osobie
      'Jeżeli u dziecka zdiagnozowano autyzm, rodzice mogą złożyć wniosek o wczesne wspomaganie.',
      'Jeśli u pracownika stwierdzono pylicę płuc, pracodawca zawiadamia inspektora pracy.',
      'Gdy u pacjenta rozpoznano gruźlicę, lekarz zgłasza to do państwowej inspekcji sanitarnej.',
      'O ile u ubezpieczonego rozpoznano chorobę zawodową, przysługuje mu jednorazowe odszkodowanie.',
      'W przypadku gdy u kandydata stwierdzono padaczkę, lekarz wydaje orzeczenie o przeciwwskazaniach.',
      // zdanie względne reguły: podmiot ogólny i orzeczenie bez zdarzenia z przeszłości
      'Uczeń, u którego rozpoznano dysleksję, może pisać egzamin w wydłużonym czasie.',
      'Pracownik, u którego stwierdzono chorobę zawodową, ma prawo do jednorazowego odszkodowania.',
      'Dziecko, u którego zdiagnozowano ADHD, otrzymuje dostosowanie warunków egzaminu.',
      'Ktoś, u kogo rozpoznano anemię, powinien skonsultować dietę.',
      // kwantyfikator i grupa przed kotwicą
      'Każdy uczeń z rozpoznanym ADHD otrzymuje dostosowanie warunków egzaminu.',
      'Każde dziecko z rozpoznanym autyzmem ma prawo do wczesnego wspomagania rozwoju.',
      'Osobom z rozpoznaną padaczką nie wydaje się prawa jazdy bez opinii neurologa.',
      'Pacjentom z rozpoznanym zespołem Downa przysługuje opieka koordynowana.',
      // dane zbiorcze
      'W tym roku zdiagnozowano 45 przypadków boreliozy w gminie.',
      'W 2025 r. w powiecie rozpoznano 312 przypadków gruźlicy.',
      'Według danych NFZ u co trzeciego seniora rozpoznano nadciśnienie.',
      'Sanepid odnotował wzrost zachorowań na boreliozę w powiecie.',
      // ten sam strażnik przy chorobie z listy fraz
      'Jeżeli u dziecka zdiagnozowano astmę, rodzice mogą złożyć wniosek.',
      'Uczeń, u którego rozpoznano cukrzycę, może korzystać z dodatkowych przerw.',
      'Osobom z rozpoznaną cukrzycą typu 1 przysługuje refundacja sensorów.',
      'W 2025 r. rozpoznano 312 przypadków cukrzycy ciążowej.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 4: skrót choroby w nazwie własnej i zespół ludzi z nazwiskiem zostają', () => {
  keep(
    [
      'Dr Anna Lis pracuje w IBS PAN od 2019 r.',
      'Pani Nowak przyjechała z Instytutu IBS w Warszawie na konsultacje.',
      'Pan Kowalski gra w klubie RZS Rzeszów od trzech sezonów.',
      'Pan Nowak jest prezesem spółki OCD Consulting.',
      'Pani Kowalska zrezygnowała z pracy z powodu SMA Solar.',
      'Przedstawiciel Fundacji AIDS Healthcare odwiedził szpital.',
      'Pani Anna Lis pracuje w zespole Mazura na oddziale kardiologii.',
      'Pan Jan Kos dołączył do zespołu Nowaka w poradni rehabilitacyjnej.',
      'Pielęgniarka z zespołu Wójcika dyżuruje w środy w szpitalu.',
      'Pan Adam Lis jest członkiem zespołu Kubiaka w przychodni rejonowej.',
      'Pan Adam Lis współpracuje z zespołem Kubiaka w szpitalu powiatowym.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 4: konkretna osoba przy warunku, zdaniu względnym, skrócie i zespole z nazwiskiem zostaje zakryta', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // zdarzenie z przeszłości w zdaniu głównym, krewny, osoba wskazana w zdaniu
    ['Gdy u syna zdiagnozowano autyzm, rozpoczęliśmy terapię.', `Gdy u syna zdiagnozowano ${Z}, rozpoczęliśmy terapię.`],
    ['Pacjentka, u której rozpoznano boreliozę, została przyjęta na oddział.', `Pacjentka, u której rozpoznano ${Z}, została przyjęta na oddział.`],
    ['W przypadku syna rozpoznano zespół Aspergera.', `W przypadku syna rozpoznano ${Z}.`],
    ['Jeżeli chodzi o syna, w zeszłym roku zdiagnozowano u niego autyzm.', `Jeżeli chodzi o syna, w zeszłym roku zdiagnozowano u niego ${Z}.`],
    ['Chłopca przyjęła lekarka, która rozpoznała zespół hiperkinetyczny (F90.0).', `Chłopca przyjęła lekarka, która rozpoznała ${Z}.`],
    // skrót przy osobie, także obok poradni bez nazwy własnej
    ['Pani Nowak ma rozpoznane ADHD od 2020 r.', `Pani Nowak ma rozpoznane ${Z} od 2020 r.`],
    ['Syn jest pod opieką poradni z powodu RZS.', `Syn jest pod opieką poradni z powodu ${Z}.`],
    // zespół z nazwiskiem po kotwicy rozpoznania albo przyczyny i przy osobie, która go ma
    ['U syna rozpoznano zespół Aspergera.', `U syna rozpoznano ${Z}.`],
    ['Ze względu na zespół Aspergera pacjent wymagał obecności matki przy badaniach.', `Ze względu na ${Z} pacjent wymagał obecności matki przy badaniach.`],
    ['Syn ma zespół Tourette’a.', `Syn ma ${Z}.`],
    ['Dziecko z zespołem Downa uczęszcza do przedszkola integracyjnego.', `Dziecko z ${Z} uczęszcza do przedszkola integracyjnego.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('zdrowie klasa 4: maski rozpoznań podstawiane w czasie liniowym (długi wiersz bez kropek)', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['ZDROWIE'] });
    return performance.now() - t0;
  };
  for (const unit of ['W wywiadzie: astma. ', 'W wywiadzie nadciśnienie, ']) {
    const text = (n: number): string => unit.repeat(Math.ceil(n / unit.length));
    time(text(20_000));
    const [t1, t4] = bestTimes(time, text(50_000), text(200_000), 6);
    expect(t4 / t1, unit).toBeLessThan(6);
  }
}, LIMIT_TESTU_CZASU);

test('zdrowie klasa 4: rdzeń polski z „-oz-” (wóz, mróz) i przenośny „niedorozwój” nie są chorobą', () => {
  keep(
    [
      // „-wóz-” (pojazd, transport) i „-mróz-” przed „-oza”: słownictwo gmin, przetargów i rolnictwa
      'Z uwagi na przewozy szkolne Pan Nowak zmienił godziny pracy.',
      'Pani Nowak odpowiada za przewozy.',
      'Pan Kowalski odpowiada za przewozy pasażerskie w spółce.',
      'Na skutek opóźnień w przewozie Pan Nowak spóźnił się do pracy.',
      'Gmina zleciła przewozy uczniów niepełnosprawnych do szkół.',
      'Pan Nowak kupił dwa betonowozy i szambowozy dla firmy.',
      'Pani Kowalska zwróciła uwagę na przymrozy w maju.',
      'Z powodu przymrozów rolnik stracił plony.',
      'Pani Kowalska czyta prozę i opowiada o grozie wojny.',
      // „niedorozwój” infrastruktury, sieci i rynku w piśmie samorządu
      'Wójt wskazał, że z powodu niedorozwoju sieci kanalizacyjnej Pan Nowak nie może się przyłączyć.',
      'Pan Kowalski skarży się na niedorozwój komunikacji publicznej w gminie.',
      'Z powodu niedorozwoju rynku pracy w powiecie Pan Nowak wyjechał.',
      'Strategia gminy wskazuje niedorozwój infrastruktury drogowej jako główny problem.',
    ],
    { types: ['ZDROWIE'] },
  );
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // choroba na „-oza” po rdzeniu greckim zostaje rozpoznaniem, także w złożeniu z cukrem
    ['U pacjenta rozpoznano boreliozę.', `U pacjenta rozpoznano ${Z}.`],
    ['Pani Nowak choruje na sarkoidozę.', `Pani Nowak choruje na ${Z}.`],
    ['U pacjentki stwierdzono endometriozę i skoliozę.', `U pacjentki stwierdzono ${Z}.`],
    ['Pan Kowalski ma zdiagnozowaną toksoplazmozę.', `Pan Kowalski ma zdiagnozowaną ${Z}.`],
    // niedorozwój z rodzajem albo narządem
    ['U syna rozpoznano niedorozwój umysłowy w stopniu lekkim.', `U syna rozpoznano ${Z} w stopniu lekkim.`],
    ['Pan Nowak ma niedorozwój kończyny dolnej prawej.', `Pan Nowak ma ${Z}.`],
    ['Stwierdzono u dziecka niedorozwój nerki lewej.', `Stwierdzono u dziecka ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('zdrowie klasa 4: zespół z nazwiskiem po „ma” to choroba tylko u osoby i bez dopowiedzenia organizacyjnego', () => {
  keep(
    [
      'Szkoła ma zespół Kubiaka do obsługi zawodów.',
      'Pan Kowalski ma zespół Kowalczyka w dziale IT.',
      'Pani Kowalska ma zespół Nowaka do pomocy przy inwentaryzacji.',
      'Dyrektor ma zespół Nowaka w dziale kadr.',
      'Urząd miał zespół Mazura do spraw zamówień.',
      'Firma posiada zespół Wójcika na budowie w Gdańsku.',
      'Pan Nowak ma zespół Lisa z biura projektów.',
    ],
    { types: ['ZDROWIE'] },
  );
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    ['Syn ma zespół Aspergera.', `Syn ma ${Z}.`],
    ['Pan Nowak ma zespół Tourette’a.', `Pan Nowak ma ${Z}.`],
    ['Pani Kowalska ma zespół Downa i uczęszcza na zajęcia.', `Pani Kowalska ma ${Z} i uczęszcza na zajęcia.`],
    ['Córka ma zespół Retta od urodzenia.', `Córka ma ${Z} od urodzenia.`],
    ['Wnuczka ma zespół Williamsa.', `Wnuczka ma ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('zdrowie klasa 4: przepis o roli w liczbie pojedynczej z rozpoznaniem zostaje jawny', () => {
  keep(
    [
      'Pracownik z rozpoznaną depresją może skorzystać z urlopu.',
      'Pracodawca może skierować pracownika z rozpoznaną depresją na badanie.',
      'Kandydat z rozpoznaną padaczką nie może uzyskać prawa jazdy.',
      'Osoba z rozpoznanym autyzmem ma prawo do asystenta.',
      'Dziecku z rozpoznanym ADHD przysługuje pomoc psychologiczno-pedagogiczna.',
      'Uczeń z rozpoznaną dysleksją może pisać egzamin dłużej.',
      'Lekarz orzecznik może uznać osobę z rozpoznaną schizofrenią za niezdolną.',
      'Pacjent z podejrzeniem udaru jest przewożony na SOR.',
      'Pacjent z podejrzeniem zawału serca zostaje skierowany na oddział kardiologii.',
      'Uczeń z dysleksją powinien mieć wydłużony czas pisania.',
    ],
    { types: ['ZDROWIE'] },
  );
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // osoba z nazwy, krewny, pierwsza osoba, zdarzenie bez orzeczenia reguły, strona postępowania
    ['Pan Nowak z rozpoznaną depresją może skorzystać z urlopu.', `Pan Nowak z rozpoznaną ${Z} może skorzystać z urlopu.`],
    ['Syn z rozpoznanym autyzmem ma prawo do asystenta.', `Syn z rozpoznanym ${Z} ma prawo do asystenta.`],
    ['Moja córka z rozpoznanym autyzmem ma prawo do asystenta.', `Moja córka z rozpoznanym ${Z} ma prawo do asystenta.`],
    ['Pracownik z rozpoznaną depresją wrócił do pracy w marcu.', `Pracownik z rozpoznaną ${Z} wrócił do pracy w marcu.`],
    ['Pacjent z rozpoznaną cukrzycą zgłosił się na wizytę.', `Pacjent z rozpoznaną ${Z} zgłosił się na wizytę.`],
    ['Wnioskodawczyni z rozpoznaną depresją może mieć trudności z dojazdem.', `Wnioskodawczyni z rozpoznaną ${Z} może mieć trudności z dojazdem.`],
    // orzeczenie reguły po spójniku to nowe orzeczenie o tej samej osobie
    ['Pracownik z rozpoznaną depresją wrócił do pracy i może pracować zdalnie.', `Pracownik z rozpoznaną ${Z} wrócił do pracy i może pracować zdalnie.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('zdrowie klasa 10: lek bez dawki, grupa leków i droga podania przy osobie', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // substancja spoza słownika o kształcie nazwy leku po czasowniku przyjmowania albo zlecenia
    ['Chłopiec przyjmuje metylofenidat.', `Chłopiec przyjmuje ${Z}.`],
    ['Zdiagnozowano u niego ADHD, a lekarz włączył metylofenidat.', `Zdiagnozowano u niego ${Z}, a lekarz włączył ${Z}.`],
    ['Podopieczny stosuje rysperydon.', `Podopieczny stosuje ${Z}.`],
    ['Wnioskodawczyni od roku bierze kwetiapinę i klonazepam.', `Wnioskodawczyni od roku bierze ${Z} i ${Z}.`],
    ['Lekarz zalecił mu amoksycylinę przez 7 dni.', `Lekarz zalecił mu ${Z} przez 7 dni.`],
    // insulina, metadon, „jest na”
    ['Cukrzyca się rozjechała. Chcą, żeby brała insulinę.', `${Z} się rozjechała. Chcą, żeby brała ${Z}.`],
    ['Ojciec jest na insulinie od 2019 r.', `Ojciec jest na ${Z} od 2019 r.`],
    ['Matka przyjmuje metadon w programie substytucyjnym.', `Matka przyjmuje ${Z} w programie substytucyjnym.`],
    // grupa leków przy czasowniku i przy kotwicy medycznej, nazwa handlowa po postaci leku i po „zażywa”
    ['Małoletni otrzymuje leki przeciwpadaczkowe.', `Małoletni otrzymuje ${Z}.`],
    ['Od 2024 r. syn przyjmuje leki przeciwpsychotyczne (olanzapina).', `Od 2024 r. syn przyjmuje ${Z} (${Z}).`],
    ['- poz. 3: zasiłek na zakup leków przeciwpadaczkowych po wypisie ze szpitala.', `- poz. 3: zasiłek na zakup ${Z}.`],
    ['Syn zażywa tabletki Relanium.', `Syn zażywa ${Z}.`],
    ['Syn zażywa Relanium bez wiedzy lekarza.', `Syn zażywa ${Z} bez wiedzy lekarza.`],
    // droga podania przy dawce i kolejny lek w wyliczeniu po zakrytym
    // droga podania wzmacnia kotwicę (sama osoba wystarcza), ale bez osoby i słowa medycznego nie wystarcza
    ['Pan Nowak: Enoksaparyna 40 mg s.c. raz dziennie przez 35 dni.', `Pan Nowak: ${Z} przez 35 dni.`],
    // kropka skrótu na końcu zdania zostaje, następne zdanie nie dołącza do maski
    ['Pacjentowi ordynowano haloperydol 5 mg i.m. Stan dobry.', `Pacjentowi ordynowano ${Z}. Stan dobry.`],
    ['Pani Nowak przyjmuje metotreksat 15 mg 2 razy w tygodniu.', `Pani Nowak przyjmuje ${Z}.`],
    ['Pacjent hospitalizowany. Glikemie wyrównane na insulinie aspart i glarginie.', `Pacjent hospitalizowany. Glikemie wyrównane na ${Z} i ${Z}.`],
    ['Kasia: metformina 850 2x dziennie i insulina glargine wieczorem, kod recepty przyjdzie smsem', `Kasia: ${Z} i ${Z} wieczorem, kod recepty przyjdzie smsem`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
  keep(
    [
      // czasownik bez leku
      'Urząd przyjmuje interesantów od 8 do 16.',
      'Do wniosku stosuje się przepisy ustawy.',
      'Pan Kowalski bierze udział w szkoleniu.',
      'Zalecono uzupełnienie wniosku w terminie 7 dni.',
      'Podano do publicznej wiadomości wykaz nieruchomości.',
      'Wójt przyjmuje Pana Kowalskiego w poniedziałek.',
      'Sołtys otrzymuje Order Uśmiechu.',
      'Dyrektor jest na urlopie do piątku.',
      'Kierownik jest na Mazurach.',
      'Pani Kowalska zażywa kąpieli słonecznych.',
      'Kandydat przyjmuje stanowisko p.o. dyrektora.',
      'Pracownik bierze platynę z magazynu.',
      'Zespół przyjął metodę Kaina.',
      'Aspartam jest słodzikiem.',
      // instytucja, obrót lekami, przepis, statystyka, reguła i cennik
      'Apteka przyjmuje recepty na leki przeciwdepresyjne.',
      'Firma stosuje rysperydon w badaniach klinicznych.',
      'Szpital stosuje enoksaparynę u pacjentów po zabiegach.',
      'Gmina przyjmuje leki przeciwbólowe od darczyńców na zbiórkę.',
      'Refundacja leków przeciwpadaczkowych dla dzieci obejmuje 2026 r.',
      'Sprawa dotyczy kradzieży leków psychotropowych z apteki szpitalnej przez Jana Kowalskiego.',
      'Pan Nowak, farmaceuta, przyjmuje dostawy leków nasennych.',
      'Ustawa reguluje obrót lekami psychotropowymi.',
      'Zalecono stosowanie leków przeciwzakrzepowych zgodnie z wytycznymi.',
      'Leki przeciwbólowe można kupić bez recepty.',
      'Wiele osób przyjmuje leki przeciwdepresyjne.',
      'Pacjent może przyjmować leki przeciwzakrzepowe tylko pod kontrolą.',
      'Kto przyjmuje insulinę, powinien mieć glukometr.',
      'W ofercie apteki: insulina, metformina i leki nasenne w cenie 20 zł.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('zdrowie klasa 10: recepta jako kategoria leku, nazwa firmy, nowe zdanie po przecinku i praktyka instytucji zostają', () => {
  const Z = '[DANE O ZDROWIU]';
  keep(
    [
      // „bez recepty”, „na receptę”: kategoria leku w komunikacie GIF, ulotce, ogłoszeniu apteki
      'Paracetamol 500 mg jest dostępny bez recepty w każdej aptece.',
      'Ibuprofen 400 mg można kupić bez recepty.',
      'Apap 500 mg, 24 tabletki, lek bez recepty.',
      'Komunikat GIF: wycofanie z obrotu serii leku Polocard 75 mg wydawanego bez recepty.',
      'Lek Xanax 0,5 mg wydaje się wyłącznie na receptę.',
      'Metformina 500 mg jest lekiem na receptę refundowanym przez NFZ.',
      'Lek wydawany z recepty: Concor 5 mg.',
      // nowe zdanie składowe po przecinku: lek jest podmiotem, nie dopełnieniem
      'Uczeń otrzymał pochwałę, penicylina była tematem referatu.',
      'Uczeń otrzymał nagrodę, sertralina jest omawiana na lekcji.',
      // praktyka instytucji, badanie, sprawozdanie: grupa po liczebniku, celownik liczby mnogiej, miejscownik instytucji
      'W badaniu klinicznym włączono metforminę u 300 pacjentów.',
      'W 2025 r. odstawiono warfarynę u 12 chorych z powodu krwawień.',
      'Na oddziale włączono enoksaparynę u wszystkich hospitalizowanych.',
      'W programie podawano sertralinę 140 uczestnikom.',
      'Kontrola NIK: w szpitalu podawano morfinę bez zlecenia.',
      'W szpitalu podawano morfinę dożylnie.',
    ],
    { types: ['ZDROWIE'] },
  );
  // nazwa ubezpieczyciela o rdzeniu nazwy leku („Concor” → „Concordia”) i lek-podmiot po zakrytej chorobie zostają
  const cases: [string, string][] = [
    ['Pani Nowak otrzymała pismo, Concordia odmówiła.', 'Pani Nowak otrzymała pismo, Concordia odmówiła.'],
    ['Pan Nowak choruje na astmę, Concordia przyjęła wniosek o rentę.', `Pan Nowak choruje na ${Z}, Concordia przyjęła wniosek o rentę.`],
    ['Pani Nowak ma depresję i Concordia o tym wie.', `Pani Nowak ma ${Z} i Concordia o tym wie.`],
    ['Pani Nowak choruje na cukrzycę, Concordia Ubezpieczenia potwierdziła polisę.', `Pani Nowak choruje na ${Z}, Concordia Ubezpieczenia potwierdziła polisę.`],
    ['Pani Nowak przyjmuje interesantów i petentów, statyny są w szafce służbowej apteczki.', 'Pani Nowak przyjmuje interesantów i petentów, statyny są w szafce służbowej apteczki.'],
    ['Pan Nowak choruje na astmę, sertralina jest omawiana na lekcji.', `Pan Nowak choruje na ${Z}, sertralina jest omawiana na lekcji.`],
    // to nadal lek osoby: odmiana leku, recepta pacjenta, wyliczenie leków, zlecenie przy osobie
    ['Pani Nowak przyjmuje Concor i Euthyrox.', `Pani Nowak przyjmuje ${Z} i ${Z}.`],
    ['Pani Nowak jest na Concorze od roku.', `Pani Nowak jest na ${Z} od roku.`],
    ['Pan Nowak bierze sertralinę, lamotryginę i insulinę.', `Pan Nowak bierze ${Z}, ${Z} i ${Z}.`],
    ['Pani Nowak odebrała e-receptę na Concor 5 mg.', `Pani Nowak odebrała e-receptę na ${Z}.`],
    ['E-recepta dla Pani Nowak: Xanax 0,5 mg.', `E-recepta dla Pani Nowak: ${Z}.`],
    ['Pani Nowak: Concor 5 mg, recepta do odbioru.', `Pani Nowak: ${Z}, recepta do odbioru.`],
    ['Pacjentce włączono sertralinę.', `Pacjentce włączono ${Z}.`],
    ['Pacjent hospitalizowany na oddziale chirurgii. Na oddziale włączono enoksaparynę s.c.', `Pacjent hospitalizowany na oddziale chirurgii. Na oddziale włączono ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
});

test('zdrowie klasa 10: przysłówek, szyk, przeczenie, zlecenie bezosobowe, postać leku i tekst angielski', () => {
  const Z = '[DANE O ZDROWIU]';
  const cases: [string, string][] = [
    // przysłówek po budowie i droga podania przed lekiem (znika razem z lekiem)
    ['Brała wcześniej fluoksetynę.', `Brała wcześniej ${Z}.`],
    ['Pan Wiśniewski przyjmował wcześniej leki przeciwpsychotyczne.', `Pan Wiśniewski przyjmował wcześniej ${Z}.`],
    ['Zalecono mu doustnie amoksycylinę.', `Zalecono mu ${Z}.`],
    ['Podano domięśniowo ketoprofen.', `Podano ${Z}.`],
    ['Pacjentka otrzymała dożylnie cefuroksym.', `Pacjentka otrzymała ${Z}.`],
    ['Pani Agata stosuje dopochwowo progesteron.', `Pani Agata stosuje ${Z}.`],
    ['Wcześniej przyjmowała wenlafaksynę, obecnie duloksetynę.', `Wcześniej przyjmowała ${Z}, obecnie ${Z}.`],
    // zlecenie bezosobowe, z drogą podania albo z odbiorcą w celowniku
    ['Włączono enoksaparynę s.c. raz dziennie.', `Włączono ${Z}.`],
    ['Lekarz ordynował furosemid dożylnie.', `Lekarz ordynował ${Z}.`],
    ['Odstawiono klonazepam z powodu senności.', `Odstawiono ${Z} z powodu senności.`],
    ['Wypisano receptę na rywaroksaban.', `Wypisano receptę na ${Z}.`],
    ['Pacjentce zalecono przyjmowanie sertraliny.', `Pacjentce zalecono przyjmowanie ${Z}.`],
    ['Zalecono kontynuację leczenia pantoprazolem.', `Zalecono kontynuację leczenia ${Z}.`],
    ['Opiekunka codziennie podaje mu insulinę.', `Opiekunka codziennie podaje mu ${Z}.`],
    // szyk z dopełnieniem przed czasownikiem, przeczenie i czasownik fazowy
    ['Kwetiapinę przyjmuje od roku.', `${Z} przyjmuje od roku.`],
    ['Leki przeciwdepresyjne bierze od dwóch lat.', `${Z} bierze od dwóch lat.`],
    ['Pacjent nie przyjmuje regularnie przepisanej olanzapiny.', `Pacjent nie przyjmuje regularnie przepisanej ${Z}.`],
    ['Przestała brać leki przeciwpsychotyczne w maju.', `Przestała brać ${Z} w maju.`],
    ['Matka nie podaje dziecku leków przeciwpadaczkowych.', `Matka nie podaje dziecku ${Z}.`],
    // lek po zakrytym leczeniu i w wyliczeniu po pozycji spoza słownika
    ['Pani Halina jest leczona lamotryginą.', `Pani Halina jest ${Z}.`],
    ['Pacjentka przyjmuje kwas foliowy i lewotyroksynę.', `Pacjentka przyjmuje kwas foliowy i ${Z}.`],
    // końcówki i grupy spoza dawnej listy, sól, postać leku z substancją, lek na narząd
    ['Pan Leszek przyjmuje tamsulosynę.', `Pan Leszek przyjmuje ${Z}.`],
    ['Pacjentka otrzymuje heparynę podskórnie.', `Pacjentka otrzymuje ${Z}.`],
    ['Syn stosował wcześniej walproinian sodu.', `Syn stosował wcześniej ${Z}.`],
    ['Pan Nowak przyjmuje tenofowir.', `Pan Nowak przyjmuje ${Z}.`],
    ['Brat wnioskodawcy jest na lekach przeciwretrowirusowych.', `Brat wnioskodawcy jest na ${Z}.`],
    ['Dziecko jest na sterydach wziewnych.', `Dziecko jest na ${Z}.`],
    ['Pani Jolanta bierze tabletki antykoncepcyjne.', `Pani Jolanta bierze ${Z}.`],
    ['Mąż przyjmuje leki na serce.', `Mąż przyjmuje ${Z}.`],
    ['Pacjentka stosuje inhalator z salbutamolem.', `Pacjentka stosuje ${Z}.`],
    ['Wnioskodawczyni przyjmuje tabletki Tegretol.', `Wnioskodawczyni przyjmuje ${Z}.`],
    // pismo dwujęzyczne
    ['The patient is taking sertraline daily.', `The patient is taking ${Z} daily.`],
    ['He is on antidepressants.', `He is on ${Z}.`],
    ['Mother reports that the child takes methylphenidate.', `Mother reports that the child takes ${Z}.`],
  ];
  for (const [t, want] of cases) expect(redactPII(t, { types: ['ZDROWIE'] }).redacted, t).toBe(want);
  keep(
    [
      // postać leku z wielką literą bez nazwy leku i bez kotwicy medycznej
      'Klient dostaje kapsułki Nespresso w prezencie od firmy.',
      'Dziecko bierze tabletki Haribo do szkoły.',
      'Dziecko dostaje syrop Malinowy od babci.',
      'Wnuczka bierze krople Żołądkowe dla dziadka ze sklepu.',
      'Pracownik otrzymuje preparaty Spółki do testów jakości.',
      'Pan Nowak przyjmuje lek Ministerstwa jako dowód w sprawie.',
      'Córka bierze lek Gratis z promocji.',
      'Pan Jan Kowalski bierze krople Deszczu na dłonie.',
      // droga podania bez osoby: ChPL, standard, ulotka, wykaz, dawkowanie dla grupy
      'Dawkowanie według ChPL: Clexane 40 mg s.c. raz na dobę u dorosłych.',
      'Standard profilaktyki: Clexane 40 mg s.c. raz na dobę u pacjentów unieruchomionych.',
      'Ulotka: Clexane 40 mg s.c. raz na dobę przez 7 dni po zabiegu.',
      'Załącznik nr 3 – wykaz leków: insulina glargine, heparyna, Clexane 40 mg s.c. raz na dobę.',
      // grupa leków w zdaniu o grupie, statystyce albo raporcie
      'Po wypisie ze szpitala pacjenci często otrzymują leki przeciwzakrzepowe, wynika z raportu.',
      'Po wypisie ze szpitala chorzy zwykle przyjmują leki przeciwzakrzepowe.',
      'W szpitalu zalecono stosowanie heparyny u wszystkich pacjentów po zabiegu.',
      'Na oddziale pacjentom podawano heparynę.',
      'Statyny przyjmuje co trzeci Polak po pięćdziesiątce.',
      'Kwetiapinę przyjmuje się wieczorem.',
      'Szpital antybiotyki stosuje oszczędnie.',
      // czasownik bez leku przy przysłówku, wyliczeniu, czasowniku fazowym i celowniku
      'Pan Nowak przyjmuje obecnie interesantów i petentów.',
      'Pan Jan przestał brać udział w zebraniach.',
      'Pracownik odmawia przyjmowania poleceń.',
      'Opiekunka podaje mu obiad i kolację.',
      'Zalecono kontynuację postępowania wyjaśniającego.',
      'Zalecono mu doustnie wodę.',
      'Wypisano receptę na nazwisko córki.',
      'Gmina stosuje środki przeciwpożarowe i antykorozyjne.',
      'Apteka sprzedaje tabletki antykoncepcyjne na receptę.',
      'Mirosław Nawirski przyjmuje interesantów.',
      // angielskie zdanie ogólne i czasownik bez leku
      'Patients are often prescribed antidepressants after discharge.',
      'She is taking part in the meeting.',
    ],
    { types: ['ZDROWIE'] },
  );
});

test('nagłówek z organem jednoosobowym albo komórką: adres siedziby jawny, adres osoby zakryty', () => {
  const jawne: [string, string[]][] = [
    ['WÓJT GMINY KOBYLNICA\nul. Główna 20, 76-251 Kobylnica\n\nKobylnica, 21 października 2026 r.', ['ul. Główna 20', '76-251 Kobylnica']],
    ['BURMISTRZ MIASTA I GMINY NIEPOŁOMICE\nPlac Zwycięstwa 13, 32-005 Niepołomice', ['Plac Zwycięstwa 13', '32-005']],
    ['STAROSTA KŁODZKI\nul. Stefana Okrzei 1, 57-300 Kłodzko', ['ul. Stefana Okrzei 1', '57-300']],
    ['KIEROWNIK URZĘDU STANU CYWILNEGO W KIELCACH\nul. Strycharska 6, 25-659 Kielce', ['ul. Strycharska 6', '25-659']],
    ['URZĄD STANU CYWILNEGO W OPOLU\nul. Koraszewskiego 7–9, 45-011 Opole', ['ul. Koraszewskiego 7–9', '45-011']],
    ['Dyrektor\nPrzedszkola Publicznego nr 33 w Rzeszowie\nal. Tadeusza Rejtana 3\n35-326 Rzeszów', ['al. Tadeusza Rejtana 3', '35-326']],
    ['Ośrodek Pomocy Społecznej w Zgorzelcu\nSekcja Świadczeń Rodzinnych\nul. Bohaterów Getta 8, 59-900 Zgorzelec', ['ul. Bohaterów Getta 8', '59-900']],
    ['Zastępca Wójta Gminy Mielnik\nul. Piaskowa 1\n17-307 Mielnik', ['ul. Piaskowa 1', '17-307 Mielnik']],
    ['Państwowy Powiatowy Inspektor Sanitarny w Kłodzku\nul. Wyspiańskiego 2\n57-300 Kłodzko', ['ul. Wyspiańskiego 2', '57-300']],
    ['Komendant Straży Miejskiej w Lublinie\nul. Podwale 3a\n20-117 Lublin', ['ul. Podwale 3a', '20-117']],
    ['Sekretarz Gminy\nul. Polna 3\n30-001 Kraków', ['ul. Polna 3', '30-001']],
    ['Burmistrz Pszczyny\nul. Rynek 2\n43-200 Pszczyna', ['ul. Rynek 2', '43-200']],
  ];
  for (const [t, keep] of jawne) {
    const r = redactPII(t).redacted;
    for (const k of keep) expect(r, t).toContain(k);
  }
  // Stanowisko w firmie, sama funkcja, organ z nazwiskiem albo osoba nad blokiem: adres zakryty.
  const zakryte: [string, string[]][] = [
    ['Kierownik Budowy\nul. Polna 3\n30-001 Kraków', ['ul. Polna 3', '30-001']],
    ['Dyrektor Handlowy\nul. Polna 3\n30-001 Kraków', ['ul. Polna 3']],
    ['Inspektor Nadzoru\nul. Polna 3\n30-001 Kraków', ['ul. Polna 3', '30-001']],
    ['Kurator\nul. Polna 3\n30-001 Kraków', ['ul. Polna 3', '30-001']],
    ['Skarbnik\nul. Polna 3', ['ul. Polna 3']],
    ['Dyrektor, ul. Polna 3, 30-001 Kraków', ['ul. Polna 3', '30-001']],
    ['Wnioskodawca:\nPrezes\nul. Polna 3', ['ul. Polna 3']],
    ['Dyrektor Jan Kowalski\nul. Polna 3\n30-001 Kraków', ['Kowalski', 'ul. Polna 3', '30-001']],
    ['Burmistrz Kowalski\nul. Rynek 2\n43-200 Pszczyna', ['Kowalski', 'ul. Rynek 2', '43-200']],
    ['Jan Kowalski\nSekretarz Gminy\nul. Polna 3\n30-001 Kraków', ['Kowalski', 'ul. Polna 3', '30-001']],
    ['Pan\nJan Kowalski\nKierownik Budowy\nul. Polna 3\n30-001 Kraków', ['Kowalski', 'ul. Polna 3', '30-001']],
  ];
  for (const [t, gone] of zakryte) {
    const r = redactPII(t).redacted;
    for (const g of gone) expect(r, t).not.toContain(g);
  }
  // Nagłówek urzędu i dane strony w jednym piśmie.
  const r = redactPII('WÓJT GMINY KOBYLNICA\nul. Główna 20, 76-251 Kobylnica\n\nWnioskodawczyni: Halina Szczepaniak, zam. ul. Polna 3, 76-200 Słupsk.').redacted;
  expect(r).toContain('ul. Główna 20, 76-251 Kobylnica');
  for (const g of ['Szczepaniak', 'ul. Polna 3', '76-200']) expect(r).not.toContain(g);
});

test('organ terytorialny z przymiotnikiem od powiatu albo województwa to urząd, nie osoba', () => {
  const r1 = redactPII('Pan Roman Słupski przesłał uwagi. Organ wyjaśnił Romanowi Słupskiemu, że odległości oceni Starosta Słupski.').redacted;
  expect(r1).toContain('Starosta Słupski');
  expect(r1).not.toContain('Roman Słupski');
  expect(r1).not.toContain('Romanowi');
  const r2 = redactPII('Wniosek Jana Tarnowskiego. Decyzję wyda Starosta Tarnowski, a odwołanie rozpatrzy Wojewoda Małopolski.').redacted;
  expect(r2).toContain('Starosta Tarnowski');
  expect(r2).toContain('Wojewoda Małopolski');
  expect(r2).not.toContain('Jana Tarnowskiego');
  const r3 = redactPII('Jan Mazowiecki złożył wniosek do Wojewody Mazowieckiego za pośrednictwem Starosty Kłodzkiego.').redacted;
  expect(r3).toContain('do Wojewody Mazowieckiego za pośrednictwem Starosty Kłodzkiego');
  expect(r3).not.toContain('Jan Mazowiecki');
  // Sędzia i starosta z nazwiskiem spoza przymiotników od miejsc to osoby.
  expect(redactPII('Sędzia Tarnowski oddalił wniosek.').redacted).not.toContain('Tarnowski');
  expect(redactPII('Sprawę prowadzi Starosta Kowalski.').redacted).not.toContain('Kowalski');
});

test('nazwa własna w nazwie instytucji (patron, kraina, miejscowość) nie jest osobą sprawy', () => {
  const jawne = [
    'Kandydatka ukończyła administrację na Uniwersytecie Mikołaja Kopernika w Toruniu.',
    'Posiłki dla uczniów Szkoły Podstawowej im. Janusza Korczaka w Mielniku (Gmina Mielnik).',
    'Dotację otrzymało Stowarzyszenie Przyjaciół Ziemi Krzeszowickiej.',
    'Fundacją Anny Dymnej kieruje zarząd.',
    'Pacjentka leży w Szpitalu Wojewódzkim im. Jana Pawła II w Krakowie.',
  ];
  for (const t of jawne) expect(redactPII(t).redacted, t).toBe(t);
  // Miejscowość z nazwiskiem-homografem w nagłówku daty, gdy pismo nazywa ją miejscowością.
  const r = redactPII('Mielnik, 18 sierpnia 2026 r.\n\nPani Beata Kaczmarczyk, adres: Osłowo 21, 17-307 Mielnik.').redacted;
  expect(r.startsWith('Mielnik, 18 sierpnia 2026 r.')).toBe(true);
  expect(r).not.toContain('Kaczmarczyk');
  // Bez dowodu, że to miejscowość, albo przy osobie o tym nazwisku: maska.
  expect(redactPII('Kowalski, 18.08.2026').redacted).not.toContain('Kowalski');
  expect(redactPII('Mieszkam w Nowaku.').redacted).not.toContain('Nowaku');
  expect(redactPII('Pan Jan Mielnik, zam. 17-307 Mielnik. Szkoła w Mielniku.').redacted).not.toContain('Mielniku');
  expect(redactPII('W przychodni Anny Nowak przyjęto pacjenta.').redacted).not.toContain('Nowak');
  expect(redactPII('Uczeń Szkoły Podstawowej Anny Nowak.').redacted).not.toContain('Nowak');
});

test('siedziba instytucji w zdaniu jawna, siedziba firmy osoby zakryta', () => {
  const r1 = redactPII(
    'Świadek Pan Marek Sienkiewicz, administrator z ramienia Spółdzielni Mieszkaniowej „Słoneczny Stok” z siedzibą przy ul. Henryka Sienkiewicza 54 w Białymstoku, zam. ul. Polna 8 m. 2.',
  ).redacted;
  expect(r1).toContain('z siedzibą przy ul. Henryka Sienkiewicza 54');
  expect(r1).not.toContain('Marek');
  expect(r1).not.toContain('ul. Polna 8');
  expect(redactPII('Lista zostanie wywieszona w siedzibie przedszkola przy ul. Kasztanowej 14 w Lesznie.').redacted).toContain('ul. Kasztanowej 14');
  expect(redactPII('Spotkanie odbędzie się w siedzibie Urzędu Gminy w Mielniku przy ul. Piaskowej 1.').redacted).toContain('ul. Piaskowej 1');
  for (const t of [
    'Jan Kowalski, prowadzący działalność pod firmą „Kowal” z siedzibą przy ul. Polnej 3.',
    'Zakład Stolarski Jan Kowalski z siedzibą przy ul. Polnej 3 w Lublinie.',
    'Wspólnota Mieszkaniowa Jana Kowalskiego z siedzibą przy ul. Polnej 3.',
    'Spotkanie odbędzie się w siedzibie Pana Kowalskiego przy ul. Polnej 3.',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toContain('ul. Polnej 3');
    expect(r, t).not.toContain('Kowalsk');
  }
});

test('siedziba w zdaniu: nazwa firmy jednoosobowej i osoba w zdaniu nie odkrywają adresu', () => {
  // Nazwa firmy osoby zaczyna się tak samo jak placówka („Szkoła”, „Zakład”, „Centrum”, „Akademia”),
  // a ogon to nazwisko, homograf, wersaliki albo imię w dopełniaczu. Adres zostaje zakryty jak przed
  // regułą siedziby w zdaniu, także kod i miejscowość za nim.
  const firms: Array<[string, string]> = [
    ['Szkoła Jazdy Lis z siedzibą przy ul. Lipowej 8', 'ul. Lipowej 8'],
    ['Przychodnia Weterynaryjna Wilk z siedzibą przy ul. Leśnej 4', 'ul. Leśnej 4'],
    ['Akademia Tańca KOWALSKI z siedzibą przy ul. Ogrodowej 11', 'ul. Ogrodowej 11'],
    ['Zakład Usługowy KOWALSKI z siedzibą przy ul. Ogrodowej 11 w Kielcach', 'ul. Ogrodowej 11'],
    ['Zakład Pogrzebowy Kwiatek z siedzibą przy ul. Cmentarnej 4', 'ul. Cmentarnej 4'],
    ['Zakład Usług Pogrzebowych Mazur z siedzibą w Lublinie przy ul. Spokojnej 2', 'ul. Spokojnej 2'],
    ['Centrum Szkoleniowe Sowa z siedzibą przy ul. Mądrej 1', 'ul. Mądrej 1'],
    ['Zakład Fryzjerski Bogusława z siedzibą przy ul. Ładnej 1', 'ul. Ładnej 1'],
    ['Firma Zakład Remontowy Baran z siedzibą przy ul. Polnej 3, NIP 123-456-32-18', 'ul. Polnej 3'],
    ['Wykonawca: Zakład Instalacyjny Kozioł z siedzibą przy ul. Wodnej 2, 21-100 Lubartów', 'ul. Wodnej 2'],
    ['Pani Anna Lis, właścicielka szkoły jazdy, Szkoła Jazdy Lis z siedzibą przy ul. Lipowej 8', 'ul. Lipowej 8'],
    ['Pan Wilk prowadzi gabinet. Przychodnia Weterynaryjna Wilk z siedzibą przy ul. Leśnej 4', 'ul. Leśnej 4'],
    ['Zakład usługowy z siedzibą przy ul. Polnej 3 prowadzi Pan Jan Kowalski.', 'ul. Polnej 3'],
    ['| 3 | Szkoła Jazdy Lis z siedzibą przy ul. Lipowej 8 | |', 'ul. Lipowej 8'],
    ['Jan Kowalski, Zakład Usług Remontowych z siedzibą przy ul. Polnej 3 w Lublinie.', 'ul. Polnej 3'],
    ['Wnioskodawca: Jan Kowalski, Zakład Usług Remontowych z siedzibą przy ul. Polnej 3.', 'ul. Polnej 3'],
    ['Kowalski Jan, Zakład Remontowy z siedzibą przy ul. Polnej 3.', 'ul. Polnej 3'],
    ['Przedsiębiorca Jan Kowalski; Zakład Produkcyjny z siedzibą przy ul. Polnej 3.', 'ul. Polnej 3'],
    ['Jan Kowalski, Szkoła Podstawowa nr 3 z siedzibą przy ul. Polnej 3.', 'ul. Polnej 3'],
    ['Spotkanie odbędzie się w siedzibie szkoły jazdy przy ul. Polnej 3.', 'ul. Polnej 3'],
  ];
  for (const [t, street] of firms) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toContain(street);
    expect(r, t).toContain('[ADRES]');
  }
  expect(redactPII('Zakład Usługowy KOWALSKI z siedzibą przy ul. Ogrodowej 11 w Kielcach').redacted).not.toContain('Kielcach');
  const koziol = redactPII('Wykonawca: Zakład Instalacyjny Kozioł z siedzibą przy ul. Wodnej 2, 21-100 Lubartów').redacted;
  expect(koziol).not.toContain('21-100');
  expect(koziol).not.toContain('Lubartów');
  expect(redactPII('Jan Kowalski, Zakład Usług Remontowych z siedzibą przy ul. Polnej 3 w Lublinie.').redacted).not.toContain('Lublinie');
  // Osoba po adresie w tym samym zdaniu też zabiera siedzibę, a sam urząd w zdaniu ją daje.
  const school = redactPII('Szkoła Podstawowa nr 3 z siedzibą przy ul. Polnej 3 prowadzi zajęcia, dyrektor Pan Jan Kowalski.').redacted;
  expect(school).not.toContain('ul. Polnej 3');
  expect(school).not.toContain('Kowalski');
  const court = redactPII('Sąd Rejonowy w Lublinie z siedzibą przy ul. Krakowskie Przedmieście 43 rozpoznał sprawę.').redacted;
  expect(court).toContain('ul. Krakowskie Przedmieście 43');
});

test('imię po nazwie placówki bez „im.” to osoba w roli, patron tylko ze słownika par', () => {
  // Pracownik, uczeń, pacjent albo podopieczny placówki z nazwiskiem-homografem: osoba zakryta.
  const osoby: Array<[string, string]> = [
    ['Zgłoszenie od dyrektor Szkoły Podstawowej Anny Lis.', 'Lis'],
    ['Skarga na nauczycielkę Szkoły Podstawowej Marię Lis.', 'Lis'],
    ['Podpisała: dyrektor Technikum Joanny Sowy.', 'Sowy'],
    ['Pacjentka Szpitala Ewy Kozioł.', 'Kozioł'],
    ['Pacjent Szpitala Jana Wróbla przyjęty 3 marca.', 'Wróbla'],
    ['Uczestnik Ośrodka Jana Wilka w Lublinie.', 'Wilka'],
    ['Podopieczny Ośrodka Adama Kruka.', 'Kruka'],
    ['Wychowawczyni Przedszkola Marty Sikory.', 'Sikory'],
    ['Pracownica Biblioteki Ewy Mazur.', 'Mazur'],
    ['Opiekun Hospicjum Piotra Gołębia.', 'Gołębia'],
    ['W Szkole Anny Lis prowadzonej przez nią samą przekazano dokumenty.', 'Lis'],
    ['Ośrodku Anny Lis przekazano dokumenty.', 'Lis'],
    ['Kontrola Teatru Anny Lis wykazała braki.', 'Lis'],
    ['W Bibliotece Anny Lis odbyło się spotkanie.', 'Lis'],
    ['Szkoła Podstawowa Anny Lis z siedzibą przy ul. Polnej 3.', 'Lis'],
    ['Pacjent Szpitala Jana Dąbrowskiego.', 'Dąbrowskiego'],
    ['Uczeń Szkoły Podstawowej Jana Kowalskiego.', 'Kowalskiego'],
  ];
  for (const [t, gone] of osoby) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toContain(gone);
    expect(r, t).toContain('[IMIĘ I NAZWISKO]');
  }
  // Znany patron w nazwie placówki zostaje jawny, osoba obok dalej zakryta.
  const r = redactPII('Uczniowie Szkoły Podstawowej Marii Konopnickiej w Lesznie. Wniosek złożyła Pani Anna Lis.').redacted;
  expect(r).toContain('Szkoły Podstawowej Marii Konopnickiej');
  expect(r).not.toContain('Anna Lis');
  expect(redactPII('Kandydatka ukończyła studia na Uniwersytecie Adama Mickiewicza w Poznaniu.').redacted).toContain('Adama Mickiewicza');
});

test('siedziba w zdaniu: adres kończący zdanie jawny, osoba w następnym zdaniu zakryta', () => {
  const cases: Array<[string, string, string]> = [
    ['Zebranie odbędzie się w siedzibie Urzędu Gminy w Baranowie przy ul. Rynek 14. Pani Anna Kot przedstawi wniosek.', 'ul. Rynek 14', 'Kot'],
    ['Sąd Rejonowy w Lublinie z siedzibą przy ul. Krakowskie Przedmieście 43. Pan Jan Lis złożył pozew.', 'ul. Krakowskie Przedmieście 43', 'Lis'],
    ['Spotkanie w siedzibie urzędu gminy przy ul. Brzozowej 4. Pan Jan Lis przybył.', 'ul. Brzozowej 4', 'Lis'],
    ['Spotkanie w siedzibie urzędu gminy przy ul. Brzozowej 4! Pan Jan Lis przybył.', 'ul. Brzozowej 4', 'Lis'],
  ];
  for (const [t, keep, gone] of cases) {
    const r = redactPII(t).redacted;
    expect(r, t).toContain(keep);
    expect(r, t).not.toContain(gone);
  }
  // Firma osoby z tym samym układem: adres dalej zakryty.
  for (const t of [
    'Zakład usługowy z siedzibą przy ul. Polnej 3. Prowadzi go Pan Jan Kowalski.',
    'Szkoła Jazdy Lis z siedzibą przy ul. Lipowej 8. Pani Anna Lis prowadzi kursy.',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).toContain('[ADRES]');
    expect(r, t).not.toMatch(/ul\. (?:Polnej 3|Lipowej 8)/u);
  }
  // Kropka po numerze przed małą literą („3. piętro”) nie kończy zdania: osoba za nią dalej liczy się do zdania.
  expect(redactPII('Zakład usługowy z siedzibą przy ul. Polnej 3. piętro, prowadzi Pan Jan Kowalski.').redacted).not.toContain('ul. Polnej 3');
});
test('nazwa instytucji w środku wiersza: po dwukropku, numerze punktu, przecinku, w zdaniu i w komórce tabeli', () => {
  const keep: Array<[string, string[]]> = [
    ['Do wiadomości: Zarząd Mienia Komunalnego, ul. Jana Klemensa Branickiego 3/5', ['ul. Jana Klemensa Branickiego 3/5']],
    ['Miejsce składania: Urząd Miejski w Kartuzach, ul. Jana Pawła II 1, pokój 105.', ['ul. Jana Pawła II 1']],
    ['Wnioskodawca: Gminny Ośrodek Pomocy Społecznej w Kobylnicy, ul. Główna 20, 76-251 Kobylnica', ['ul. Główna 20', '76-251 Kobylnica']],
    ['2. Zakład Gospodarki Komunalnej sp. z o.o., ul. Leśna 4, 11-200 Bartoszyce', ['ul. Leśna 4', '11-200 Bartoszyce']],
    ['Rozprawa: 23.11, godz. 10:00, pok. 12, Urząd Miejski w Andrychowie, ul. Rynek 15.', ['ul. Rynek 15']],
    [
      '4. Starostwo Powiatowe w Wieliczce, Wydział Geodezji, Kartografii i Katastru, ul. Józefa Piłsudskiego 25 (aktualizacja)',
      ['ul. Józefa Piłsudskiego 25'],
    ],
    ['45 | 04.11.2026 | Urząd Skarbowy w Gliwicach | ul. Góry Chełmskiej 15, Gliwice | zawiadomienie', ['ul. Góry Chełmskiej 15, Gliwice']],
    ['Akta przekazano do Samodzielnego Publicznego Zakładu Opieki Zdrowotnej w Kole, ul. Szpitalna 1, 62-600 Koło.', ['ul. Szpitalna 1', '62-600 Koło']],
    ['Pismo skierowano do Urzędu Skarbowego w Kole, ul. Polna 5. Pani Anna Nowak odebrała je osobiście.', ['ul. Polna 5']],
  ];
  for (const [t, parts] of keep) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).toContain(p);
  }
  // Urzędnik w funkcji: miejsce pracy jawne, osoba zakryta.
  const z = redactPII('Sprawdziła: Marta Ziobro, inspektor ds. oświaty, Urząd Gminy Mielnik, ul. Piaskowa 1, tel. 85 657 40 12').redacted;
  expect(z).toContain('Urząd Gminy Mielnik, ul. Piaskowa 1');
  expect(z).not.toContain('Ziobro');
  // Osoba przed nazwą bez stanowiska, osoba w zdaniu, kolumna adresu osoby i firma osoby: adres zakryty.
  for (const t of [
    'Adresat: Jan Kowalski, Urząd Gminy Kobylnica, ul. Polna 3',
    'Pani Anna Nowak, przedstawicielka, Urząd Gminy Kobylnica, ul. Polna 3',
    'Jan Kowalski, uczeń Szkoły Podstawowej nr 3, ul. Polna 3, 62-600 Koło',
    'Pismo skierowano do Urzędu Skarbowego w Kole, ul. Polna 3, przez Pana Jana Nowaka.',
    'mieszka obok Szkoły Podstawowej nr 3, ul. Polna 3',
    '| Lp | Imię i nazwisko | Szkoła | Adres |\n| 1 | Jan Kowalski | Szkoła Podstawowa nr 3 | ul. Polna 3 |',
    '41 | 02.11.2026 | Anna Kowalska | ul. Polna 3, 44-100 Gliwice | wniosek',
    'Wydział Komunikacji, Jan Nowak, ul. Polna 3',
    'Zakład Stolarski Nowak, ul. Polna 3, 00-001 Warszawa',
    'Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica',
    'mieszkaniec Gminy Kobylnica, ul. Polna 3',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toContain('ul. Polna 3');
    expect(r, t).not.toMatch(/Kowalsk|Nowak|Jana/u);
  }
});
test('jednostka samorządu i urząd jako strona umowy: nazwa, adres, NIP i REGON jawne, druga strona zakryta', () => {
  const umowa =
    'zawarta pomiędzy:\nGminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna, reprezentowaną przez Zastępcę Burmistrza Pszczyny – Pana Jacka Ochmańskiego,\n' +
    'a\nPanią Ewą Mróz, zamieszkałą w Pszczynie przy ul. Polnej 3, 43-200 Pszczyna, PESEL 85010112345.';
  const r = redactPII(umowa).redacted;
  expect(r).toContain('Gminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna, reprezentowaną przez Zastępcę Burmistrza Pszczyny');
  expect(r).not.toMatch(/Ochmańsk|Mróz|Polnej 3|85010112345/u);
  const keep: Array<[string, string]> = [
    [
      'Gminą Miasta Sanoka, Rynek 1, 38-500 Sanok, NIP 3871652842, reprezentowaną przez Agatę Rusin – Zastępcę Burmistrza Miasta,',
      'Gminą Miasta Sanoka, Rynek 1, 38-500 Sanok, NIP 3871652842, reprezentowaną',
    ],
    [
      'Urzędem Miejskim w Kórniku, pl. Niepodległości 1, 62-035 Kórnik, NIP 6798339326, REGON 672556487, reprezentowanym przez Burmistrza',
      'Urzędem Miejskim w Kórniku, pl. Niepodległości 1, 62-035 Kórnik, NIP 6798339326, REGON 672556487',
    ],
    ['Gminą Łaszczów, ul. Szkolna 4, 22-650 Łaszczów, reprezentowaną przez Wójta Gminy', 'Gminą Łaszczów, ul. Szkolna 4, 22-650 Łaszczów'],
    ['Powiatem Kłodzkim, ul. Okrzei 1, 57-300 Kłodzko, reprezentowanym przez Zarząd Powiatu', 'Powiatem Kłodzkim, ul. Okrzei 1, 57-300 Kłodzko'],
    ['Skarbem Państwa – Starostą Kłodzkim, ul. Okrzei 1, 57-300 Kłodzko,', 'Skarbem Państwa – Starostą Kłodzkim, ul. Okrzei 1, 57-300 Kłodzko'],
    ['Miastem Stołecznym Warszawa, pl. Bankowy 3/5, 00-950 Warszawa, NIP 5252248481', 'pl. Bankowy 3/5, 00-950 Warszawa, NIP 5252248481'],
    ['Gmina Kobylnica, ul. Główna 20, 76-251 Kobylnica, reprezentowana przez Wójta', 'Gmina Kobylnica, ul. Główna 20, 76-251 Kobylnica'],
    ['umowa zawarta z Gminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna, reprezentowaną przez Burmistrza', 'ul. Rynek 2, 43-200 Pszczyna'],
  ];
  for (const [t, part] of keep) expect(redactPII(t).redacted, t).toContain(part);
  // Osoba i firma osoby jako druga strona: adres, NIP i REGON zakryte, także w tym samym wierszu co gmina.
  const masked: Array<[string, string]> = [
    [
      'Gminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna, NIP 6381016402, reprezentowaną przez Burmistrza, a Panią Ewą Mróz, ul. Polna 3, 43-200 Pszczyna, NIP 5260250274',
      'a Panią [IMIĘ I NAZWISKO], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], NIP [NIP]',
    ],
    [
      'Skarbem Państwa – Starostą Kłodzkim, ul. Okrzei 1, 57-300 Kłodzko, a Janem Nowakiem, ul. Długa 5, 57-300 Kłodzko, PESEL 85010112345',
      'a [IMIĘ I NAZWISKO], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], PESEL [PESEL]',
    ],
    ['Jan Nowak, Rynek 5, 38-500 Sanok, NIP 3871652842', '[IMIĘ I NAZWISKO], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], NIP [NIP]'],
    ['zam. Rynek 5, 38-500 Sanok', 'zam. [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]'],
    ['BK-CATERING Anna Nowak, ul. Polna 3, 00-001 Warszawa, NIP 5260250274', 'BK-CATERING [IMIĘ I NAZWISKO], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], NIP [NIP]'],
    ['Szkoła Jazdy Lis, ul. Lipowa 8, 20-001 Lublin, NIP 5260250274', 'Szkoła Jazdy Lis, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], NIP [NIP]'],
    ['Przychodnia Weterynaryjna Wilk, ul. Polna 3, 00-001 Warszawa, REGON 123456785', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], REGON [REGON]'],
    [
      'Zakład Usług Remontowych Jan Kowalski, ul. Polna 3, 00-001 Warszawa, NIP 5260250274',
      'Zakład Usług Remontowych [IMIĘ I NAZWISKO], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], NIP [NIP]',
    ],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted, t).toContain(want);
  // Ponowny przebieg nie zmienia wyniku (strona umowy w pseudonimach też jawna).
  const p = redactPII(umowa, { pseudonyms: true }).redacted;
  expect(p).toContain('Gminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna');
  expect(redactPII(r).redacted).toBe(r);
});
test('NIP i REGON przy instytucji: osoba na liście za nazwą zostaje zakryta, numer też', () => {
  // Między nazwą a numerem tylko ulica, kod z pocztą i inne numery; sama miejscowość tylko przed kodem.
  for (const t of [
    'Urząd Skarbowy w Kole, ul. Toruńska 10, Jan Kowalski, NIP 6661234567',
    'Urząd Skarbowy w Kole, ul. Toruńska 10, 62-600 Koło, Anna Nowak, NIP 6661234567, REGON 123456785',
    'Starostwo Powiatowe w Kłodzku, ul. Okrzei 1, 57-300 Kłodzko, Jan Kowalski, ul. Polna 3, 57-300 Kłodzko, NIP 6661234567',
    'Spółdzielnia Mieszkaniowa w Kole, ul. Polna 3, Jan Kowalski, ul. Leśna 2, NIP 6661234567',
    'Gminą Kobylnica, ul. Polna 3, 76-251 Kobylnica, Kowalski, NIP 6661234567',
    'Gminą Kobylnica, ul. Polna 3, Ewa Lis, NIP 6661234567',
    'Gminą Kobylnica, ul. Polna 3, Janem Kowalskim, NIP 6661234567',
    'Gminą Kobylnica, Słupsk, Kowalska, NIP 6661234567',
    'Urząd Gminy Rybno, ul. Jeziorna 4, Nowak, NIP 6661234567',
    'Urzędem Gminy Kobylnica, ul. Polna 3, 76-251 Kobylnica, Pani Ewa Lis, NIP 6661234567',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/6661234567|123456785|Kowalsk|Nowak|Lis(?!\p{L})|Polna 3, 57|Leśna 2/u);
  }
  // Instytucja z pocztą we wsi: miejscowość przed kodem dalej jawna razem z numerem.
  const r = redactPII('Instytut Badawczy Leśnictwa, ul. Braci Leśnej 3, Sękocin Stary, 05-090 Raszyn, NIP 5250008181').redacted;
  expect(r).toContain('Sękocin Stary, 05-090 Raszyn, NIP 5250008181');
});
test('NIP i adres działalności osoby z samą miejscowością po „w” zostają zakryte', () => {
  for (const t of [
    'Gabinet Weterynaryjny w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567',
    'Studio Urody w Kole, ul. Polna 3, NIP 6661234567',
    'Instytut Urody w Kole, ul. Polna 3, NIP 6661234567',
    'Ośrodek Szkolenia Kierowców w Kole, ul. Polna 3, NIP 6661234567',
    'Zespół Muzyczny w Kole, ul. Polna 3, NIP 6661234567',
    'Gabinet Stomatologiczny w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567 (właścicielka Anna Nowak)',
    'Przychodnia Rodzinna w Kole, ul. Polna 3, NIP 6661234567',
    'Gabinet Kosmetyczny w Kole, ul. Polna 3, REGON 123456785',
  ]) {
    expect(redactPII(t).redacted, t).not.toMatch(/6661234567|123456785|Nowak/u);
  }
  // Zakład, centrum, dom i przedsiębiorstwo bez znacznika jednostki publicznej: adres też zakryty.
  for (const t of [
    'Zakład Fryzjerski w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567',
    'Zakład Pogrzebowy w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567, właściciel Jan Kowalski',
    'Zakład Usług Remontowych w Kole, ul. Polna 3, NIP 6661234567',
    'Jan Kowalski, kierownik, Zakład Usługowy w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567',
    'Niepubliczny Zakład Opieki Zdrowotnej w Kole, ul. Polna 3, NIP 6661234567',
    'Dom Weselny w Kole, ul. Polna 3, 62-600 Koło',
    'Centrum Urody w Słupsku, ul. Polna 3, 76-200 Słupsk, NIP 6661234567',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/6661234567|ul\. Polna 3|62-600|76-200|Kowalski/u);
  }
  // Szkoła z numerem i spółka komunalna: NIP jednostki jawny.
  const keep: Array<[string, string]> = [
    ['Szkoła Podstawowa nr 12 w Radomiu, ul. Gagarina 3, 26-600 Radom, NIP 7962500111', 'ul. Gagarina 3, 26-600 Radom, NIP 7962500111'],
    ['Zakład Gospodarki Mieszkaniowej w Pile, ul. Kossaka 2, 64-920 Piła', 'ul. Kossaka 2, 64-920 Piła'],
    [
      'Umowa zawarta z Przedsiębiorstwem Gospodarki Komunalnej sp. z o.o. w Żywcu, ul. Kopernika 59, 34-300 Żywiec, NIP 5530002393.',
      'ul. Kopernika 59, 34-300 Żywiec, NIP 5530002393',
    ],
  ];
  for (const [t, part] of keep) expect(redactPII(t).redacted, t).toContain(part);
});
test('wiersz tabeli: osoba w komórce przed urzędem albo kolumna adresu zamieszkania zakrywa adres', () => {
  for (const t of [
    '| Imię i nazwisko | Pracodawca | Adres zamieszkania |\n| Jan Kowalski | Urząd Gminy Mielnik | ul. Polna 3, 17-307 Mielnik |',
    '| Kowalski Jan | Starostwo Powiatowe w Kole | ul. Polna 3 | 601 234 567 |',
    '| Jan Kowalski | Urząd Gminy Mielnik | ul. Polna 3, 17-307 Mielnik |',
    '| Lp. | Wnioskodawca | Urząd | Adres |\n| 1 | Anna Nowak | Urząd Miasta Kalisza | ul. Polna 3 |',
    '| Pracownik | Zakład pracy | Adres do korespondencji |\n| --- | --- | --- |\n| Anna Wilk | Starostwo Powiatowe w Pile | ul. Polna 3, 64-920 Piła |',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/ul\. Polna 3|17-307|64-920|Kowalsk|Nowak|Wilk/u);
  }
  // Tabela urzędów bez osoby: adres siedziby jawny.
  const r = redactPII('| Organ | Adres siedziby |\n| --- | --- |\n| Urząd Stanu Cywilnego w Kutnie | ul. Królewska 3, 99-300 Kutno |').redacted;
  expect(r).toContain('ul. Królewska 3');
});
test('instytucje spoza listy członów i w przypadku zależnym: adres siedziby jawny, adres osoby obok zakryty', () => {
  const keep: Array<[string, string[]]> = [
    ['Sprawę skierowano do Samorządowego Kolegium Odwoławczego w Siedlcach, ul. Piłsudskiego 38, 08-110 Siedlce.', ['ul. Piłsudskiego 38', '08-110']],
    ['2. Kasa Rolniczego Ubezpieczenia Społecznego Oddział Regionalny w Rzeszowie, ul. Partyzantów 12, 35-959 Rzeszów', ['ul. Partyzantów 12', '35-959']],
    ['Kopia: Straż Miejska w Bydgoszczy, ul. Bernardyńska 14, 85-029 Bydgoszcz', ['ul. Bernardyńska 14', '85-029']],
    ['Wykonawca: Przedsiębiorstwo Gospodarki Komunalnej w Sanoku, ul. Jana Pawła II 59, 38-500 Sanok', ['ul. Jana Pawła II 59', '38-500']],
    ['umowa z Miejskim Przedsiębiorstwem Komunikacyjnym sp. z o.o., ul. Kasprzaka 2, 26-600 Radom', ['ul. Kasprzaka 2', '26-600']],
    ['Informacje: Powiatowe Centrum Pomocy Rodzinie w Sokółce, ul. Kryńska 14, tel. w godzinach pracy.', ['ul. Kryńska 14']],
    ['Zgłoszenie przyjęła Gminna Biblioteka Publiczna w Jabłonnej, ul. Modlińska 102, 05-110 Jabłonna.', ['ul. Modlińska 102', '05-110']],
    ['Dostawca: Przedsiębiorstwo Wodociągów i Kanalizacji, ul. Wodna 3, 62-600 Koło', ['ul. Wodna 3']],
    ['Pismo do Miejskiego Ośrodka Sportu i Rekreacji w Pruszkowie, ul. Bohaterów Warszawy 4, 05-800 Pruszków.', ['ul. Bohaterów Warszawy 4']],
    ['Pomiędzy Powiatem Bialskim, ul. Brzeska 41, 21-500 Biała Podlaska, REGON 030237366, zwanym dalej Zamawiającym', ['ul. Brzeska 41', '030237366']],
    ['W imieniu Gminy Miasta Radomia, ul. Kilińskiego 30, 26-600 Radom, NIP 7962839123', ['ul. Kilińskiego 30', '7962839123']],
    ['Dom Pomocy Społecznej w Kalnicy, ul. Kalnica 1, 38-604 Baligród', ['ul. Kalnica 1', '38-604']],
  ];
  for (const [t, parts] of keep) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).toContain(p);
  }
  for (const t of [
    'mieszkaniec Gminy Kobylnica, ul. Polna 3',
    'działka położona na terenie Gminy Kobylnica, ul. Polna 3',
    'Jan Kowalski, Kasa Rolniczego Ubezpieczenia Społecznego, ul. Polna 3',
    'Kasa Rolniczego Ubezpieczenia Społecznego, Kowalski, ul. Polna 3',
    'Straż Miejska w Kole, ul. Toruńska 1, Jan Kowalski, ul. Polna 3, NIP 6661234567',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/ul\. Polna 3|6661234567|Kowalsk/u);
  }
});
test('dziedzina usługi nie robi z firmy osoby jednostki publicznej: adres, NIP i REGON zakryte', () => {
  const N = 'NIP 6661234567';
  // Nazwa działalności osoby z wyrazem dziedziny („Kultury”, „Komunikacji”, „Opieki Zdrowotnej”,
  // „Oczyszczania”, „Usług Komunalnych”) albo z dalszym dopowiedzeniem za stałą nazwą jednostki.
  for (const t of [
    `Zakład Usług Komunalnych „Czysto”, ul. Polna 3, 62-600 Koło, ${N}`,
    'Zakład Usług Komunalnych „Czysto”, ul. Polna 3, 62-600 Koło',
    `Przedsiębiorstwo Usług Komunalnych JANBUD, ul. Polna 3, 62-600 Koło, ${N}`,
    `Przedsiębiorstwo Usługowo-Handlowe Komunalnik, ul. Polna 3, 62-600 Koło, ${N}`,
    `Centrum Kultury Fizycznej „Atleta”, ul. Polna 3, 62-600 Koło, ${N}`,
    `Dom Kultury Fizycznej i Tańca „Salsa”, ul. Polna 3, 62-600 Koło, ${N}`,
    'Dom Kultury Fizycznej, ul. Polna 3, 62-600 Koło',
    `Instytut Kultury Ciała, ul. Polna 3, 62-600 Koło, ${N}`,
    `Studio Komunikacji Wizualnej, ul. Polna 3, 62-600 Koło, ${N}`,
    `Agencja Komunikacji Wizualnej, ul. Polna 3, 62-600 Koło, ${N}`,
    `Szkoła Jazdy Komunikacja, ul. Polna 3, 62-600 Koło, ${N}`,
    `Ośrodek Szkolenia Kierowców Komunikacja, ul. Polna 3, 62-600 Koło, ${N}`,
    `Przedsiębiorstwo Oczyszczania „Czysty Dom”, ul. Polna 3, 62-600 Koło, ${N}`,
    `Gabinet Opieki Zdrowotnej Dla Zwierząt, ul. Polna 3, 62-600 Koło, ${N}`,
    `Przychodnia Opieki Zdrowotnej „Rodzina”, ul. Polna 3, 62-600 Koło, ${N}`,
    `Studio Kultury Fizycznej w Kole, ul. Polna 3, 62-600 Koło, ${N}`,
    `Gabinet Kultury Fizycznej, ul. Polna 3, ${N}`,
    'Centrum Komunikacji Biznesowej w Kole, ul. Polna 3, REGON 123456785',
    `Dom Opieki Zdrowotnej „Złota Jesień”, ul. Polna 3, ${N}`,
    `Centrum Opieki Zdrowotnej, ul. Polna 3, ${N}`,
    `Zakład Wodociągów i Kanalizacji Usługi, ul. Polna 3, ${N}`,
    `Przedsiębiorstwo Gospodarki Odpadami „Eko”, ul. Polna 3, ${N}`,
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/ul\. Polna 3|62-600|6661234567|123456785/u);
  }
  // Stała nazwa jednostki komunalnej, na której nazwa się kończy: siedziba i numer jawne.
  const keep: Array<[string, string[]]> = [
    [`Zakład Gospodarki Komunalnej, ul. Polna 3, 62-600 Koło, ${N}`, ['ul. Polna 3', '6661234567']],
    ['Zakład Gospodarki Komunalnej w Kole, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    ['Przedsiębiorstwo Wodociągów i Kanalizacji w Kole, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    ['Zakład Ubezpieczeń Społecznych, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    ['Zakład Ubezpieczeń Społecznych Oddział w Kole, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    [`Dom Kultury, ul. Polna 3, 62-600 Koło, ${N}`, ['ul. Polna 3', '6661234567']],
    ['Centrum Kultury w Kole, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    ['Zakład Komunalny w Kole, ul. Polna 3, 62-600 Koło', ['ul. Polna 3', '62-600']],
    [`Miejskie Przedsiębiorstwo Komunikacyjne sp. z o.o., ul. Polna 3, 62-600 Koło, ${N}`, ['ul. Polna 3', '6661234567']],
  ];
  for (const [t, parts] of keep) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).toContain(p);
  }
});
test('jednostka samorządu w mianowniku: stroną tylko z reprezentantem zgodnym rodzajem i bez osoby przed nią', () => {
  // Osoba przed nazwą za nawiasem, średnikiem albo kropką, „reprezentowany” przy gminie: adres i NIP osoby zakryte.
  for (const t of [
    'Skarżąca Anna Nowak (Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica), reprezentowana przez adw. Piotra Lisa.',
    'Powódka Anna Nowak (Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica) reprezentowana przez r.pr. Piotra Lisa.',
    'Wnioskodawca: Jan Kowalski (Gmina Rybno, ul. Polna 3), reprezentowany przez pełnomocnika',
    'Uczestnik postępowania: Kowalski (Gmina Kobylnica, ul. Polna 3), reprezentowany przez adwokata.',
    'Skarżący Jan Kowalski; Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica, reprezentowany przez radcę prawnego.',
    'Skarżąca Anna Nowak; Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica, reprezentowana przez radcę prawnego.',
    'Uczestnik: Jan Kowalski. Gmina Rybno, ul. Polna 3, reprezentowany przez kuratora.',
    'Skarżąca Anna Nowak (Gmina Kobylnica, ul. Polna 3, NIP 6661234567), reprezentowana przez adw. Lisa',
  ]) {
    const r = redactPII(t).redacted;
    expect(r, t).not.toMatch(/ul\. Polna 3|76-251|6661234567|Nowak|Kowalsk/u);
  }
  // Gmina jako strona z reprezentantem w tym samym wierszu: siedziba i NIP jawne.
  const r = redactPII('Gmina Pszczyna, ul. Rynek 2, 43-200 Pszczyna, NIP 6381016402, reprezentowana przez Burmistrza Pszczyny').redacted;
  expect(r).toContain('ul. Rynek 2, 43-200 Pszczyna, NIP 6381016402');
});

// ── Kontakt i rachunek instytucji (seria 3, klasy N4 i N6): dane urzędu jawne, dane osoby obok zakryte ──
test('telefon i e-mail urzędu w nagłówku, za etykietą centrali albo przy komórce urzędu zostają jawne', () => {
  const keep: Array<[string, string[]]> = [
    ['WÓJT GMINY FIRLEJ\nUrząd Gminy Firlej, ul. Szkolna 2, 21-136 Firlej\ntel. 81 856 40 12, podatki@firlej.example.pl', ['81 856 40 12', 'podatki@firlej.example.pl']],
    ['Szkoła Podstawowa nr 2 w Kartuzach\nul. Klasztorna 11, 83-300 Kartuzy\ntel. 58 681 24 07', ['58 681 24 07']],
    ['Sąd Okręgowy w Bydgoszczy\nI Wydział Cywilny\nul. Wały Jagiellońskie 2, 85-128 Bydgoszcz\ntel. 52 325 31 40, e-mail: cywilny1@so-bydgoszcz.example.pl', ['52 325 31 40', 'cywilny1@so-bydgoszcz.example.pl']],
    ['Urząd Gminy Firlej, ul. Szkolna 2, 21-136 Firlej, tel. 81 856 40 12', ['81 856 40 12']],
    ['Umowę sporządziła: Sylwia Ratajczak, Referat Organizacyjny, tel. 61 817 04 11 wew. 34', ['61 817 04 11']],
    ['Wydział Komunikacji, tel. 22 443 12 10', ['22 443 12 10']],
    ['Sekretariat: tel. 22 123 45 67. Centrala, tel. 22 123 45 00. Tel. sekretariatu szkoły: 58 681 24 07. Infolinia: tel. 801 400 987.', ['22 123 45 67', '22 123 45 00', '58 681 24 07', '801 400 987']],
    ['Do: Wydział Finansowy <finanse@example.pl>', ['finanse@example.pl']],
    ['Pytania kandydatów kieruję na ogólny adres sekretariat@starakamionka.example.pl.', ['sekretariat@starakamionka.example.pl']],
    ['Wnioski przyjmuje sekretariat@sp2.kartuzy.pl oraz iod@um.gliwice.pl.', ['sekretariat@sp2.kartuzy.pl', 'iod@um.gliwice.pl']],
  ];
  for (const [t, parts] of keep) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).toContain(p);
  }
  // Ten sam numer niżej przy pracowniku to dalej numer szkoły.
  const school = redactPII('Szkoła Podstawowa nr 2 w Kartuzach\nul. Klasztorna 11, 83-300 Kartuzy\ntel. 58 681 24 07\n\nSprawę prowadziła: Aneta Wenta, sekretarz szkoły, tel. 58 681 24 07 wew. 21').redacted;
  expect(school).toBe('Szkoła Podstawowa nr 2 w Kartuzach\nul. Klasztorna 11, 83-300 Kartuzy\ntel. 58 681 24 07\n\nSprawę prowadziła: [IMIĘ I NAZWISKO], sekretarz szkoły, tel. 58 681 24 07 wew. 21');
});
test('telefon i e-mail osoby obok danych urzędu zostają zakryte', () => {
  const masked: Array<[string, string]> = [
    // adres osoby nad kontaktem, komórka w nagłówku urzędu, imienna skrzynka w domenie urzędu
    ['Jan Kowalski\nul. Polna 3\n00-001 Wieś\ntel. 22 123 45 67, biuro@kowalski.pl', '[IMIĘ I NAZWISKO]\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]\ntel. [TELEFON], [EMAIL]'],
    ['Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 601 234 567', 'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. [TELEFON]'],
    ['Kontakt: jan.kowalski@ug-firlej.pl, a.siwiec@starakamionka.example.pl', 'Kontakt: [EMAIL], [EMAIL]'],
    // telefon przy nazwisku pracownika bez numeru wewnętrznego to jego bezpośredni numer
    ['Sprawę prowadzi: Anna Nowak, tel. 22 123 45 67', 'Sprawę prowadzi: [IMIĘ I NAZWISKO], tel. [TELEFON]'],
    ['Sprawę prowadzi: Anna Nowak, Referat Podatków, tel. 22 123 45 67', 'Sprawę prowadzi: [IMIĘ I NAZWISKO], Referat Podatków, tel. [TELEFON]'],
    ['Wywiad przeprowadziła: Agnieszka Pietrzak, starszy pracownik socjalny, tel. 62 765 44 12 wew. 31', 'Wywiad przeprowadziła: [IMIĘ I NAZWISKO], starszy pracownik socjalny, tel. [TELEFON] wew. 31'],
    ['Sprawdziła: Marta Ziobro, inspektor, Urząd Gminy Mielnik, ul. Piaskowa 1, tel. 85 657 40 12', 'Sprawdziła: [IMIĘ I NAZWISKO], inspektor, Urząd Gminy Mielnik, ul. Piaskowa 1, tel. [TELEFON]'],
    ['Anna Nowak\ninspektor\nUrząd Gminy Firlej\ntel. 81 856 40 12', '[IMIĘ I NAZWISKO]\ninspektor\nUrząd Gminy Firlej\ntel. [TELEFON]'],
    ['Sekretariat: Anna Nowak, tel. 22 123 45 67', 'Sekretariat: [IMIĘ I NAZWISKO], tel. [TELEFON]'],
    // skrzynka ogólna firmy z nazwiskiem w domenie, skrzynka bez kontekstu urzędu
    ['Biuro Rachunkowe Anna Nowak\nul. Polna 3, 00-001 Wieś\ntel. 22 123 45 67, biuro@nowak-biuro.pl', 'Biuro Rachunkowe [IMIĘ I NAZWISKO]\n[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\ntel. [TELEFON], [EMAIL]'],
    ['Do: Michał Dudek <sekretariat@example.pl>', 'Do: [IMIĘ I NAZWISKO] <[EMAIL]>'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted, t).toBe(want);
});
test('rachunek urzędu przy jego nazwie jawny, rachunek strony i indywidualny rachunek podatnika zakryte', () => {
  const NR = '78 1160 2202 6163 7497 8486 2063';
  const keep = [
    `Zobowiązanie płatne na rachunek Gminy Firlej nr ${NR}, z podaniem numeru karty podatnika.`,
    `Należność wpłacić na rachunek Starostwa Powiatowego w Kłodzku nr ${NR} w terminie 14 dni.`,
    `Opłatę wnosi się na rachunek Miejskiego Zarządu Dróg w Toruniu nr ${NR}.`,
    'Wpłaty należy dokonać na rachunek Gminy Miasto Rzeszów nr PL31105000992541336785327805, podając numer upomnienia.',
    'Wpłat należy dokonywać na rachunek Miasta Gliwice nr PL53 1240 1037 5039 1130 6191 9257.',
    `Opłatę skarbową wnosi się na rachunek urzędu nr ${NR}.`,
  ];
  for (const t of keep) expect(redactPII(t).redacted, t).toBe(t);
  // Zwrot do adresata gdzie indziej w zdaniu albo w piśmie nie robi z rachunku gminy rachunku osoby.
  const keepAddress = [
    `W odpowiedzi na Pana wniosek nr GK.123 informuję, że opłatę należy wnieść na rachunek Gminy Firlej nr ${NR}.`,
    `Opłatę należy wnieść na rachunek Gminy Firlej nr ${NR}.\nPana wniosek zostanie rozpatrzony w terminie.`,
    `Decyzja indywidualna: opłatę należy wnieść na rachunek Gminy Firlej nr ${NR}.`,
  ];
  for (const t of keepAddress) expect(redactPII(t).redacted, t).toContain(NR);
  const masked: Array<[string, string]> = [
    [`Czynsz płatny na rachunek Wynajmującego nr ${NR}.`, 'Czynsz płatny na rachunek Wynajmującego nr [NR-KONTA].'],
    [`Należność przekazywana na rachunek Rodzica nr ${NR}.`, 'Należność przekazywana na rachunek Rodzica nr [NR-KONTA].'],
    [`Świadczenie wypłaca się na rachunek bankowy wnioskodawczyni nr ${NR}.`, 'Świadczenie wypłaca się na rachunek bankowy wnioskodawczyni nr [NR-KONTA].'],
    [`Proszę o przelew na mój rachunek ${NR}.`, 'Proszę o przelew na mój rachunek [NR-KONTA].'],
    [`Podatek wpłacać na indywidualny rachunek Gminy Firlej nr ${NR}.`, 'Podatek wpłacać na indywidualny rachunek Gminy Firlej nr [NR-KONTA].'],
    [`Wpłaty na rachunek Gminy Firlej nr ${NR}, przypisany podatnikowi.`, 'Wpłaty na rachunek Gminy Firlej nr [NR-KONTA], przypisany podatnikowi.'],
    [`Zwrot na rachunek Jana Kowalskiego nr ${NR}.`, 'Zwrot na rachunek [IMIĘ I NAZWISKO] nr [NR-KONTA].'],
    // subkonto podatnika i zaimek adresata przy rachunku gminy, osoba za numerem
    [`Należność proszę wpłacić na rachunek Gminy Firlej nr ${NR} (subkonto podatnika).`, 'Należność proszę wpłacić na rachunek Gminy Firlej nr [NR-KONTA] (subkonto podatnika).'],
    [`Rachunek Gminy Firlej: ${NR} – jest to Pana numer subkonta.`, 'Rachunek Gminy Firlej: [NR-KONTA] – jest to Pana numer subkonta.'],
    [`Proszę wpłacić na rachunek Gminy Firlej nr ${NR}, właściwy wyłącznie dla Pani.`, 'Proszę wpłacić na rachunek Gminy Firlej nr [NR-KONTA], właściwy wyłącznie dla Pani.'],
    [`Numer Pana konta podatkowego: rachunek Gminy Firlej ${NR}`, 'Numer Pana konta podatkowego: rachunek Gminy Firlej [NR-KONTA]'],
    [`Twój rachunek: rachunek Gminy Firlej nr ${NR}.`, 'Twój rachunek: rachunek Gminy Firlej nr [NR-KONTA].'],
    [`Wpłaty na rachunek Gminy Firlej nr ${NR}, nadany dla podatnika Jana Kowalskiego.`, 'Wpłaty na rachunek Gminy Firlej nr [NR-KONTA], nadany dla podatnika [IMIĘ I NAZWISKO].'],
    [`Wpłaty na rachunek Gminy Firlej nr ${NR} (subkonto Jana Kowalskiego).`, 'Wpłaty na rachunek Gminy Firlej nr [NR-KONTA] (subkonto [IMIĘ I NAZWISKO]).'],
    ['Proszę wpłacić na rachunek urzędu: PL78116022026163749784862063 (rachunek Jana Kowalskiego).', 'Proszę wpłacić na rachunek urzędu: [NR-KONTA] (rachunek [IMIĘ I NAZWISKO]).'],
    [`Wpłaty na rachunek Gminy Firlej nr ${NR} – ANNA NOWAK.`, 'Wpłaty na rachunek Gminy Firlej nr [NR-KONTA] – [IMIĘ I NAZWISKO].'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted, t).toBe(want);
  // Rachunek gminy i rachunek strony w jednym zdaniu.
  expect(redactPII(`Wpłata na rachunek Gminy Firlej nr ${NR}, zwrot nadpłaty na rachunek nr PL02 1240 1037 4507 9523 1154 4257.`).redacted).toBe(
    `Wpłata na rachunek Gminy Firlej nr ${NR}, zwrot nadpłaty na rachunek nr [NR-KONTA].`,
  );
});
test('telefon urzędnika z podpisu w wierszu nad komórką albo z nazwiskiem za numerem zostaje zakryty', () => {
  const masked: Array<[string, string]> = [
    ['Anna Nowak\nReferat Podatków, tel. 81 856 10 23', '[IMIĘ I NAZWISKO]\nReferat Podatków, tel. [TELEFON]'],
    ['Kontakt: Anna Nowak\nWydział Komunikacji, tel. 22 845 12 34', 'Kontakt: [IMIĘ I NAZWISKO]\nWydział Komunikacji, tel. [TELEFON]'],
    ['Z poważaniem\nAnna Nowak\nInspektor\nWydział Komunikacji, tel. 32 238 54 11', 'Z poważaniem\n[IMIĘ I NAZWISKO]\nInspektor\nWydział Komunikacji, tel. [TELEFON]'],
    // osoba za numerem w bloku siedziby: bezpośredni numer tej osoby, numer centrali obok jawny
    ['Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\ntel. 81 856 10 23 (Anna Nowak)', 'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\ntel. [TELEFON] ([IMIĘ I NAZWISKO])'],
    ['Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\nWydział Komunikacji, tel. 81 856 10 24 – Anna Nowak', 'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\nWydział Komunikacji, tel. [TELEFON] – [IMIĘ I NAZWISKO]'],
    // podpis nad adresem urzędu z ulicą: w tym samym wierszu i w bloku kilku wierszy
    ['Zbigniew Pawlak\nKierownik Referatu\nUrząd Miasta Kalisza, ul. Główny Rynek 20, tel. 62 765 43 21', '[IMIĘ I NAZWISKO]\nKierownik Referatu\nUrząd Miasta Kalisza, ul. Główny Rynek 20, tel. [TELEFON]'],
    ['Z poważaniem\nAnna Kwiatkowska\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1\n09-230 Bielsk\ntel. 24 261 33 27', 'Z poważaniem\n[IMIĘ I NAZWISKO]\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1\n09-230 Bielsk\ntel. [TELEFON]'],
    ['Anna Kwiatkowska\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1, 09-230 Bielsk, tel. 24 261 33 27', '[IMIĘ I NAZWISKO]\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1, 09-230 Bielsk, tel. [TELEFON]'],
    // osoba za numerem także za pokojem, godzinami i pisana wersalikami
    ['Wydział Komunikacji, tel. 32 445 12 92, pok. 12, Anna Nowak', 'Wydział Komunikacji, tel. [TELEFON], pok. 12, [IMIĘ I NAZWISKO]'],
    ['Wydział Komunikacji, tel. 32 445 12 92 (pok. 112) – Anna Nowak', 'Wydział Komunikacji, tel. [TELEFON] (pok. 112) – [IMIĘ I NAZWISKO]'],
    ['Referat Podatków, tel. 81 857 70 23, w godz. 7.30–15.30, Anna Nowak', 'Referat Podatków, tel. [TELEFON], w godz. 7.30–15.30, [IMIĘ I NAZWISKO]'],
    ['Wydział Komunikacji, tel. 32 445 12 92 - ANNA NOWAK', 'Wydział Komunikacji, tel. [TELEFON] - [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted, t).toBe(want);
  // Komórka urzędu w wierszu pod nagłówkiem urzędu, bez osoby nad nią, i centrala z numerem wewnętrznym zostają jawne.
  const keep = [
    'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\nReferat Podatków, tel. 81 856 10 23',
    'Anna Nowak\nReferat Podatków, tel. 81 856 10 23 wew. 21',
    'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21 wew. 34 (Anna Nowak)',
  ];
  for (const t of keep) expect(redactPII(t).redacted, t).toContain(t.includes('wew. 21') ? '81 856 10 23 wew. 21' : t.includes('wew. 34') ? '81 856 10 21 wew. 34' : '81 856 10 23');
});
test('numer urzędu bez osoby za nim i nagłówek urzędu w kilku wierszach zostają jawne', () => {
  const keep: Array<[string, string]> = [
    ['Wydział Komunikacji, tel. 32 445 12 92, pok. 12, w godz. 7.30–15.30', '32 445 12 92'],
    ['Wydział Komunikacji, tel. 32 445 12 92 (pon.–pt. 7.30–15.30)', '32 445 12 92'],
    ['URZĄD GMINY BIELSK\nul. Szkolna 1\n09-230 Bielsk\ntel. 24 261 33 27', '24 261 33 27'],
    ['Kalisz, 12.03.2026\n\nURZĄD MIASTA KALISZA\nul. Główny Rynek 20\n62-800 Kalisz\ntel. 62 765 43 21', '62 765 43 21'],
    ['Anna Kwiatkowska\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1\n09-230 Bielsk\ntel. 24 261 33 27 wew. 21', '24 261 33 27 wew. 21'],
  ];
  for (const [t, part] of keep) expect(redactPII(t).redacted, t).toContain(part);
  // Osoba stoi dopiero za kolejnym numerem: zakryty jest jej numer, a nie pierwszy.
  expect(redactPII('Wydział Komunikacji, tel. 32 445 12 92, Wydział Podatków, tel. 32 445 12 93 – Anna Nowak').redacted).toBe(
    'Wydział Komunikacji, tel. 32 445 12 92, Wydział Podatków, tel. [TELEFON] – [IMIĘ I NAZWISKO]',
  );
});
test('skrzynka z nazwiskiem albo imieniem w domenie zostaje zakryta także w edu.pl i przy nazwie urzędu', () => {
  const masked: Array<[string, string]> = [
    ['Proszę pisać na: biuro@korepetycje-kowalska.edu.pl', 'Proszę pisać na: [EMAIL]'],
    ['Wydział Komunikacji, e-mail: komunikacja@kowalski.pl', 'Wydział Komunikacji, e-mail: [EMAIL]'],
    ['Dział Kadr, e-mail: kadry@kowalski-transport.pl', 'Dział Kadr, e-mail: [EMAIL]'],
    ['Urząd Gminy Firlej <sekretariat@kowalski.pl>', 'Urząd Gminy Firlej <[EMAIL]>'],
    ['Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\nbiuro@annanowak.pl', 'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\n[EMAIL]'],
    // nazwisko i imię z polskimi literami zapisane w domenie bez nich
    ['Urząd Gminy Firlej, e-mail: sekretariat@wisniewski.pl', 'Urząd Gminy Firlej, e-mail: [EMAIL]'],
    ['Wydział Komunikacji, e-mail: komunikacja@zielinski.pl', 'Wydział Komunikacji, e-mail: [EMAIL]'],
    ['Urząd Gminy Firlej, e-mail: kadry@wojcik-transport.pl', 'Urząd Gminy Firlej, e-mail: [EMAIL]'],
    ['Urząd Gminy Firlej, e-mail: biuro@lukaszkaminski.pl', 'Urząd Gminy Firlej, e-mail: [EMAIL]'],
    ['WÓJT GMINY FIRLEJ\nul. Szkolna 2, 21-136 Firlej\ne-mail: biuro@krol.pl', 'WÓJT GMINY FIRLEJ\nul. Szkolna 2, 21-136 Firlej\ne-mail: [EMAIL]'],
    ['Wnioskodawca: Jan Wiśniewski, e-mail: biuro@przedszkole-wisniewski.pl', 'Wnioskodawca: [IMIĘ I NAZWISKO], e-mail: [EMAIL]'],
    ['Pani Małgorzata Dąbrowska, e-mail: biuro@szkola-dabrowska.pl', 'Pani [IMIĘ I NAZWISKO], e-mail: [EMAIL]'],
    ['Wnioskodawca: Jan Kozłowski, e-mail: biuro@sp1-kozlowski.pl', 'Wnioskodawca: [IMIĘ I NAZWISKO], e-mail: [EMAIL]'],
    // nazwisko spoza słownika po samej końcówce, także obok członu szkoły, przedszkola czy sądu
    ['Kontakt: biuro@przedszkole-wrzesniewska.pl', 'Kontakt: [EMAIL]'],
    ['Kontakt: biuro@szkola-jezykowa-brzozowska.pl', 'Kontakt: [EMAIL]'],
    ['Kontakt: biuro@sad-brzeczyszczykiewicz.pl', 'Kontakt: [EMAIL]'],
  ];
  for (const [t, want] of masked) expect(redactPII(t).redacted, t).toBe(want);
  // Miejscowość w nagłówku (Nowa Wieś) nie czyni nazwiska z domeny nazwą miejsca.
  expect(redactPII('Urząd Gminy Nowa Wieś\nul. Szkolna 2, 21-136 Nowa Wieś\nbiuro@nowak.pl').redacted).toMatch(/\n\[EMAIL\]$/u);
  const kindergarten = redactPII('Przedszkole Niepubliczne Anny Nowak\nul. Polna 3, 21-136 Firlej\nbiuro@przedszkole-nowak.pl').redacted;
  expect(kindergarten).not.toContain('nowak');
  expect(kindergarten).toContain('[EMAIL]');
  // Gmina o nazwie równej nazwisku (Firlej, Mielnik): ta sama nazwa w nagłówku urzędu, więc skrzynka jawna.
  const keep: Array<[string, string]> = [
    ['Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\ne-mail: sekretariat@ug-firlej.pl', 'sekretariat@ug-firlej.pl'],
    ['Urząd Gminy Mielnik\nul. Piaskowa 1, 17-307 Mielnik\ne-mail: gmina@mielnik.pl', 'gmina@mielnik.pl'],
    ['Szkoła Podstawowa nr 2 w Kaliszu\nsekretariat@sp2.kalisz.pl', 'sekretariat@sp2.kalisz.pl'],
    ['Wnioski przyjmuje sekretariat@kowalski.gov.pl.', 'sekretariat@kowalski.gov.pl'],
    // nazwa powiatu to przymiotnik na -ski; nazwa gminy bez polskich znaków albo z ruchomym „e”
    ['STAROSTWO POWIATOWE W ŁĘCZNEJ\nul. Szkolna 2, 21-010 Łęczna\ne-mail: kancelaria@powiatleczynski.pl', 'kancelaria@powiatleczynski.pl'],
    ['STAROSTWO POWIATOWE W ŁĘCZNEJ\nul. Szkolna 2, 21-010 Łęczna\ne-mail: sekretariat@powiat.leczynski.pl', 'sekretariat@powiat.leczynski.pl'],
    ['URZĄD GMINY JABŁONNA\nul. Szkolna 2, 05-110 Jabłonna\ne-mail: sekretariat@jablonna.pl', 'sekretariat@jablonna.pl'],
    ['URZĄD MIEJSKI W TURKU\nul. Kaliska 59, 62-700 Turek\ne-mail: sekretariat@turek.pl', 'sekretariat@turek.pl'],
  ];
  for (const [t, part] of keep) expect(redactPII(t).redacted, t).toContain(part);
});
test('kontakt i rachunek urzędu w długim tekście bez złamań wiersza: czas rośnie liniowo', () => {
  const units = [
    'Urząd Gminy Firlej ul. Szkolna 2, 21-136 Firlej, tel. 81 856 10 21; ',
    'Opłatę wnieść na rachunek Gminy Firlej nr 12 1020 1026 0000 0402 0000 0000; ',
    'Wydział Komunikacji, e-mail: komunikacja@gmina-firlej.pl, tel. 81 856 10 22; ',
  ];
  for (const u of units) {
    redactPII(u.repeat(200));
    const time = (n: number): number => {
      const t0 = performance.now();
      redactPII(u.repeat(n));
      return performance.now() - t0;
    };
    const [small, big] = bestTimes(time, 1000, 8000, (a, b) => b < Math.max(a, 15) * 16, 1);
    // Ośmiokrotnie dłuższy tekst: liniowo około 8×, kwadratowo około 64×.
    expect(big, u).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);
test('numer uprawnień i wpisu zawodowego spoza PWZ maskowany przy zawodzie i kotwicy rejestru', () => {
  masked([
    ['kierownik budowy: mgr inż. Jan Nowak, uprawnienia budowlane nr SLK/1234/POOK/08', `kierownik budowy: mgr inż. ${N}, uprawnienia budowlane nr ${U}`],
    ['uprawnienia budowlane do projektowania bez ograniczeń w specjalności konstrukcyjno-budowlanej nr MAP/0123/PWOK/05', `uprawnienia budowlane do projektowania bez ograniczeń w specjalności konstrukcyjno-budowlanej nr ${U}`],
    ['inż. Adam Kos, nr ewid. upr. ŚLK/0456/OWOK/10', `inż. ${N}, nr ewid. upr. ${U}`],
    ['projektant: Ewa Lis, członek MOIIB pod nr MAP/BO/1234/05', `projektant: ${N}, członek MOIIB pod nr ${U}`],
    ['arch. Piotr Wrona, IARP nr 1234', `arch. ${N}, IARP nr ${U}`],
    ['członkini Dolnośląskiej Okręgowej Izby Architektów RP nr DO-0451', `członkini Dolnośląskiej Okręgowej Izby Architektów RP nr ${U}`],
    ['geodeta uprawniony Marek Sowa, nr upr. 23456', `geodeta uprawniony ${N}, nr upr. ${U}`],
    ['geodetka Anna Kruk (świadectwo uprawnień zawodowych nr 1234)', `geodetka ${N} (świadectwo uprawnień zawodowych nr ${U})`],
    ['operat sporządził rzeczoznawca majątkowy Jan Zięba, uprawnienia nr 4567.', `operat sporządził rzeczoznawca majątkowy ${N}, uprawnienia nr ${U}.`],
    ['tłumacz przysięgły języka niemieckiego Jan Wolf, wpisany na listę tłumaczy przysięgłych pod numerem TP/123/17', `tłumacz przysięgły języka niemieckiego ${N}, wpisany na listę tłumaczy przysięgłych pod numerem ${U}`],
    ['biegła rewident Iwona Cis, wpisana do rejestru biegłych rewidentów pod nr 12345', `biegła rewident ${N}, wpisana do rejestru biegłych rewidentów pod nr ${U}`],
    ['doradca podatkowy Jan Lis, nr wpisu 09876', `doradca podatkowy ${N}, nr wpisu ${U}`],
    ['adwokat Ewa Bór (Okręgowa Rada Adwokacka w Lublinie, nr wpisu LUB/Adw/0457)', `adwokat ${N} (Okręgowa Rada Adwokacka w Lublinie, nr wpisu ${U})`],
    ['r. pr. Jan Kot (wpis GD-1287)', `r. pr. ${N} (wpis ${U})`],
    ['Wykonawca | Kancelaria Radcy Prawnego Jan Ptak | wpis WA-4417 | obsługa prawna', `Wykonawca | Kancelaria Radcy Prawnego ${N} | wpis ${U} | obsługa prawna`],
    ['elektryk Jan Lis, świadectwo kwalifikacyjne nr 123/E/2020', `elektryk ${N}, świadectwo kwalifikacyjne nr ${U}`],
    ['zarządca nieruchomości, licencja zawodowa nr 12345', `zarządca nieruchomości, licencja zawodowa nr ${U}`],
    ['studentka (legitymacja studencka nr 118342)', `studentka (legitymacja studencka nr ${U})`],
  ]);
  keep([
    'zgodnie z art. 12 ust. 1 ustawy o samorządzie zawodowym architektów i inżynierów budownictwa',
    'Decyzja o nadaniu uprawnień nr 12/2024 z dnia 1 marca.',
    'Uchwała nr XII/123/2024 w sprawie uprawnień do ulgi.',
    'Okręgowa Izba Radców Prawnych w Warszawie, ul. Długa nr 125',
    'Komunikat Okręgowej Izby Lekarskiej nr 12/2024 w sprawie szczepień.',
    'Izba Skarbowa nr 12/2024 przekazała akta.',
    'Izba Rolnicza nr 1234 i Izba Przemysłowo-Handlowa nr KR-2020 wydały opinie.',
    'Strona utraciła uprawnienia nr kat. B na okres 6 miesięcy.',
    'Nadanie uprawnień w systemie EZD nr 15/2024 dla pracownika.',
    'z upr. Wójta nr 12/2024',
    'Zaświadczenie o wpisie do CEIDG, wpis nr 1234/2020.',
    'świadectwo pracy nr 12/2024 wydane przez pracodawcę',
    'Kandydat przedstawił świadectwo nr 12345 ukończenia szkoły.',
    'Świadectwo charakterystyki energetycznej nr 12345/2024 sporządził inżynier.',
    'Działka nr 123/4 w obrębie 0012, uprawnienia do działki nr 55/6.',
    'Projektant, uprawnienia budowlane nadane w 2015 r., uprawnienia nr 2015 r.',
    'kierownik budowy, dziennik budowy nr 123/2024',
    'Inspektor nadzoru inwestorskiego, Umowa nr ZP/12/2024 z dnia 3 maja.',
    'radca prawny, pełnomocnictwo nr 12/2024',
    'Członek Zarządu Izby Architektów nr kadencji 5 wybrany w 2020.',
  ]);
});
test('kotwica rejestru zawodowego w długim tekście bez złamań wiersza: czas rośnie liniowo', () => {
  const units = [
    'uprawnienia budowlane do projektowania bez ograniczeń w specjalności konstrukcyjnej oraz ',
    'członek Okręgowej Izby Inżynierów Budownictwa, wpisany na listę członków izby i ',
    'radca prawny, wpis na listę, świadectwo kwalifikacyjne, nr ewid. upr. ',
  ];
  for (const u of units) {
    redactPII(u.repeat(200));
    const time = (n: number): number => {
      const t0 = performance.now();
      redactPII(u.repeat(n));
      return performance.now() - t0;
    };
    const [small, big] = bestTimes(time, 1000, 8000, (a, b) => b < Math.max(a, 15) * 16, 1);
    expect(big, u).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);
test('skrót izby bez członkostwa i osoby to dokument izby, a nie numer członka', () => {
  keep([
    'Wpis na listę adwokatów – posiedzenie ORA nr 12/2024 z dnia 3 marca 2024 r.',
    'Doradca podatkowy – szkolenie KIDP nr 2024/05, sala 3.',
    'Inżynierowie budownictwa: konferencja PIIB nr 5/2024',
    'Architekt powiatowy przekazał stanowisko IARP nr 12/2024.',
    'Szkolenie dla architektów – MOIA nr 2/2024',
    'Doradcy podatkowi – egzamin KIDP nr 15/2024.',
    'Adwokat z urzędu: zlecenie ORA nr 1234/2024.',
    'Radca prawny Urzędu, okólnik OIRP nr 3/2024.',
    'Adwokat, sprawozdanie ORA nr 2/2024.',
    'Geodeta powiatowy, zebranie MOIIB nr 3/2025.',
  ]);
  masked([
    ['architekt Iga Wolak (IARP 2231)', `architekt ${N} (IARP ${U})`],
    ['Doradca podatkowy Wiktor Cios (KIDP, nr 08812) reprezentuje stronę.', `Doradca podatkowy ${N} (KIDP, nr ${U}) reprezentuje stronę.`],
    ['członek ŚlOIIB nr SLK/IS/2233/11', `członek ŚlOIIB nr ${U}`],
  ]);
});
test('wpis do rejestru podmiotów i wpis w dzienniku budowy to nie numer osoby', () => {
  keep([
    'Psycholog szkolny, wpis do rejestru placówek oświatowych nr 1234/2024.',
    'Instruktor nauki jazdy – ośrodek szkolenia kierowców, wpis do rejestru OSK nr 1234.',
    'Lekarz weterynarii, wpis nr 1234 do rejestru zakładów leczniczych dla zwierząt.',
    'Inspektor nadzoru – wpis nr 1234; kierownik budowy – wpis nr 1235.',
    'Kierownik robót elektrycznych potwierdził wpis nr 3456.',
    'Kierownik robót: wpis nr 1234, strona 12.',
    'Inspektor nadzoru inwestorskiego potwierdził wpis nr 2345 w dzienniku budowy.',
  ]);
  masked([
    ['Biegła rewident Ilona Wąs, wpisana do rejestru biegłych rewidentów pod nr 13789', `Biegła rewident ${N}, wpisana do rejestru biegłych rewidentów pod nr ${U}`],
    ['Badanie przeprowadził biegły rewident Paweł Grot, nr w rejestrze 12456.', `Badanie przeprowadził biegły rewident ${N}, nr w rejestrze ${U}.`],
    ['Tłumacz przysięgły Hanna Wróbel, numer na liście tłumaczy: TP/0045/06', `Tłumacz przysięgły ${N}, numer na liście tłumaczy: ${U}`],
  ]);
});
test('komórka i dziedzina w nazwie urzędu to nie zawód przy uprawnieniach do systemu', () => {
  keep([
    'Naczelnik Wydziału Architektury i Budownictwa, uprawnienia do podpisu nr 4/2025 z dnia 2.01.2025.',
    'Wydział Architektury – nadanie uprawnień w systemie nr 12/2025.',
    'Kierownik Referatu Inżynierii Miejskiej, upr. nr 7/2025.',
    'Wydział Geodezji i Kartografii, uprawnienia dostępu nr 3/2025, do systemu ZSIN.',
    'Doradca ds. architektury Gminy, uprawnienia nr 33/2025 do EZD.',
    'Powiatowy Ośrodek Dokumentacji Geodezyjnej i Kartograficznej, uprawnienia nr 3/2025.',
    'Poradnia Psychologiczno-Pedagogiczna, upr. nr 5/2025.',
    'Komisja kwalifikacyjna do spraw uprawnień budowlanych, uprawnienia nr 45/2024 wydane 40 osobom.',
  ]);
});
test('numer uprawnień po myślniku, w nawiasie, wersalikami, w komórce tabeli i w kolumnie z nagłówkiem', () => {
  masked([
    ['Pomiar wykonał geodeta Jan Kulik, uprawnienia zawodowe nr 9876 (zakres 1).', `Pomiar wykonał geodeta ${N}, uprawnienia zawodowe nr ${U} (zakres 1).`],
    ['licencja zawodowa pośrednika w obrocie nieruchomościami nr 12034 – Iwona Kras', `licencja zawodowa pośrednika w obrocie nieruchomościami nr ${U} – ${N}`],
    ['PROJEKTANT: MGR INŻ. EDYTA SOKÓŁ, UPRAWNIENIA BUDOWLANE NR PDK/0444/PWOS/12', `PROJEKTANT: MGR INŻ. EDYTA SOKÓŁ, UPRAWNIENIA BUDOWLANE NR ${U}`],
    ['Sprawdzający: dr inż. Piotr Malec\tupr. nr ZAP/0099/PWBKb/12\tZPOIIB/BO/0345/13', `Sprawdzający: dr inż. ${N}\tupr. nr ${U}\t${U}`],
    ['Projektant\tmgr inż. Celina Bór\tLOD/0871/POOK/11\tLOD/BO/2210/12', `Projektant\tmgr inż. ${N}\t${U}\t${U}`],
    ['Uprawnienia: SLK/0456/POOK/10 (inż. Adam Kos)', `Uprawnienia: ${U} (inż. ${N})`],
    ['Kierownik budowy: Sebastian Hak, nr uprawnień: KL/0034/OWOK/02, nr członkowski: KL/BO/0091/03', `Kierownik budowy: ${N}, nr uprawnień: ${U}, nr członkowski: ${U}`],
    ['Lp.;Imię i nazwisko;Funkcja;Nr uprawnień\n1;Bogdan Kasprzak;kierownik budowy;123/89/Ka', `Lp.;Imię i nazwisko;Funkcja;Nr uprawnień\n1;${N};kierownik budowy;${U}`],
  ]);
  keep([
    'Lp.;Nazwa;Nr wpisu\n1;Apteka Pod Lipą;1234/2024',
  ]);
  masked([['uprawnienia budowlane nr 12/2024; Decyzja AB/1234/2024', `uprawnienia budowlane nr ${U}; Decyzja AB/1234/2024`]]);
});
test('kotwica rejestru zawodowego na długim wierszu bez złamań: okno przed kotwicą nie sięga początku wiersza', () => {
  const units = ['geodeta uprawniony, uprawnienia nr 12345, ', 'członek izby architektów nr 12345, uprawnienia budowlane nr MAZ/1/AB/2 ; '];
  for (const u of units) {
    redactPII(u.repeat(200));
    const time = (n: number): number => {
      const t0 = performance.now();
      redactPII(u.repeat(n));
      return performance.now() - t0;
    };
    const [small, big] = bestTimes(time, 1000, 8000, (a, b) => b < Math.max(a, 15) * 16, 1);
    expect(big, u).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);
test('nagłówek kolumny bez osoby w wierszu: działki, środki trwałe, jednostki i rok zostają jawne', () => {
  keep([
    'Lp.\tNr ewidencyjny\tObręb\tPowierzchnia [ha]\n1\t123/4\t0005 Zalesie\t0,1234',
    'Lp.|Nr ewid.|Obręb|Pow.\n1|2187/3|Zalesie|0,12',
    'Wykaz działek\nLp.;Nr ewid. działki;Obręb;Pow. [ha];Właściciel\n1;123/4;Zalesie;0,12;Gmina Zalesie',
    'Lp.;Nazwa środka trwałego;Nr ewidencyjny;Wartość\n1;Komputer Dell;KOM/0123/2019;3 200,00\n2;Drukarka;DR-0045;800,00',
    'Lp.\tPojazd\tNr ewidencyjny\n1\tJelcz 004\tPSP-0123',
    'Lp.;Nazwa jednostki;Nr członkowski;Składka\n1;Ochotnicza Straż Pożarna w Zalesiu;0123;200,00',
    'Nr członka | Nazwa spółdzielni | Udział\n1234 | SM „Przyszłość” | 500',
    'Lp.|Jednostka|Nr członkowski|Data przyjęcia\n1|Koło Gospodyń Wiejskich w Zalesiu|0451|12.03.2024',
    'Lp.|Nazwa|Uprawnienia|Kwota\n1|Starostwo Powiatowe|2024/05|1 200,00',
    'Uprawnienia\tLiczba wniosków\tTermin\n2024/05\t12\t30 dni',
    'Lp.\tNr uprawnień\tLiczba decyzji\n1\t2024\t12',
  ]);
  masked([
    ['Lp.\tImię i nazwisko\tNr ewid. upr.\n1\tKarol Mróz\tKAT/0991/OWOK/15', `Lp.\tImię i nazwisko\tNr ewid. upr.\n1\t${N}\t${U}`],
    ['Lp.;Imię i nazwisko;Nr członka izby\n1;Anna Nowak;MAZ/BO/0123/10', `Lp.;Imię i nazwisko;Nr członka izby\n1;${N};${U}`],
    ['Lp.|Projektant|Uprawnienia\n1|mgr inż. Piotr Lis|SLK/0012/PWOK/09', `Lp.|Projektant|Uprawnienia\n1|mgr inż. ${N}|${U}`],
  ]);
});
test('kształt numeru uprawnień budowlanych bez kotwicy tylko przy osobie w wierszu', () => {
  keep([
    'Sprawa OR/0456/POW/24 prowadzona przez Wydział Organizacyjny Starostwa.',
    'Umowa nr RPO/0123/POIS/2021 o dofinansowanie projektu',
    'Projekt OWES/0012/POWER/19 realizowany przez stowarzyszenie.',
    'Porozumienie OR/0012/POW/24 zawarte z gminą.',
    'Kierownik budowy, umowa nr RPO/0123/POIS/2021 z dnia 1 marca.',
  ]);
  masked([
    ['1. Anna Nowak\tMAZ/0012/PWOA/12', `1. ${N}\t${U}`],
    ['Projekt sporządził: mgr inż. arch. Adam Kos, MAZ/0012/PWOA/12', `Projekt sporządził: mgr inż. arch. ${N}, ${U}`],
  ]);
});
test('skrót izby po nazwie komórki, dokument dla członków i stanowisko urzędu to nie numer osoby', () => {
  keep([
    'Architekt Miejski, Biuro Architektury i Planowania Przestrzennego (MOIA nr 12/2024 – stanowisko).',
    'Radca prawny Urzędu Gminy, Kancelaria Radcy Prawnego (OIRP nr 12/2024 – okólnik).',
    'Inspektor nadzoru inwestorskiego Miejskiego Zarządu Dróg, Zarząd Dróg Powiatowych (PIIB 2025).',
    'Starostwo Powiatowe w Zalesiu (IARP 2024).',
    'Ankieta dla członków PIIB nr 2/2026',
    'Raport o przynależności do OIRP nr 5/2026',
    'Sprawozdanie z wpisów na listę KIDP nr 12/2026',
    'Informator dla wpisanych do ORA nr 1/2026',
    'Komunikat dla członków MOIIB nr 3/2026',
    'Radca prawny – opinia dla członków OIRP nr 14/2026.',
    'Geodeta Powiatowy\tWydział Geodezji\tuprawnienia nr 3/2025 do PZGiK',
    'Geodeta Powiatowy, uprawnienia nr 4/2025 do reprezentacji Starosty.',
    'Inspektor Wydziału Architektury, uprawnienia nr 7/2025 do zasobu.',
    'Psycholog szkolny, Poradnia Psychologiczno-Pedagogiczna nr 3, wpis nr 1234 do ewidencji placówek.',
    'Lekarz weterynarii, wpis nr 1234 do wykazu podmiotów.',
    'Psycholog, wpis nr 1234 w ewidencji szkół.',
  ]);
  masked([
    ['Geodeta Powiatowy mgr inż. Jan Kowalski, uprawnienia nr 12345', `Geodeta Powiatowy mgr inż. ${N}, uprawnienia nr ${U}`],
    ['architekt Iga Wolak, członek IARP nr 2025', `architekt ${N}, członek IARP nr ${U}`],
    ['Jan Kowalski, nr członkowski MAZ/BO/1234/05', `${N}, nr członkowski ${U}`],
    ['geodeta uprawniony Jan Lis, uprawnienia nr 12345 do wykonywania samodzielnych funkcji', `geodeta uprawniony ${N}, uprawnienia nr ${U} do wykonywania samodzielnych funkcji`],
    ['psycholog Anna Lis, wpis nr 1234 na listę psychologów', `psycholog ${N}, wpis nr ${U} na listę psychologów`],
  ]);
});
test('tabela z „|” bez wiersza „---”, kolumnami ze spacji i nagłówkiem osoby: każda komórka osoby i jej danych', () => {
  masked([
    // wklejka z Worda: „|” bez skrajnych kresek i bez wiersza „---”, szyk „Nazwisko Imię”
    [
      'Lp. | Nazwisko i imię | Data urodzenia | Pkt\n1 | Czerniak Zofia | 22.11.2022 | 165\n2 | Zych Natan | 05.04.2023 | 15',
      `Lp. | Nazwisko i imię | Data urodzenia | Pkt\n1 | ${N} | ${DU} | 165\n2 | ${N} | ${DU} | 15`,
    ],
    // wersaliki, nazwisko złożone, imię spoza słownika w osobnych kolumnach
    [
      'Lp. | Nazwisko | Imię | PESEL\n1 | KOWALCZYK | Anna | 85010112345\n2 | Gąsienica-Ryś | Halina | 90020254321',
      `Lp. | Nazwisko | Imię | PESEL\n1 | ${N} | ${N} | ${PS}\n2 | ${N} | ${N} | ${PS}`,
    ],
    // skrajne kreski bez wiersza „---”
    ['| Nazwisko i imię | PESEL |\n| Kowalski Jan | 80031212345 |', `| Nazwisko i imię | PESEL |\n| ${N} | ${PS} |`],
    // kolumna nazwana rolą, inicjał z nazwiskiem złożonym, telefon stacjonarny w kolumnie telefonu
    [
      'Kandydat | telefon | e-mail\nD. Wróbel | 604 218 377 | d.wrobel@example.pl\nH. Gąsienica-Ryś | 33 874 12 09 | halina@example.pl',
      `Kandydat | telefon | e-mail\n${N} | ${T} | [EMAIL]\n${N} | ${T} | [EMAIL]`,
    ],
    ['Uczeń | Klasa | Ocena\nZofia Czerniak | 3b | 5', `Uczeń | Klasa | Ocena\n${N} | 3b | 5`],
    // nagłówek osoby z dopełnieniem roli
    [
      'Imię i nazwisko ucznia | Data urodzenia | Szkoła\nLena Adamczyk | 14.02.2015 | Szkoła Podstawowa nr 3',
      `Imię i nazwisko ucznia | Data urodzenia | Szkoła\n${N} | ${DU} | Szkoła Podstawowa nr 3`,
    ],
    // kolumny wyrównane spacjami (kopia z PDF-a)
    [
      'Nazwisko i imię     Data urodzenia     PESEL\nKowalski Jan        12.03.1980         80031212345',
      `Nazwisko i imię     Data urodzenia     PESEL\n${N}        ${DU}         ${PS}`,
    ],
  ]);
  // Instytucja, stanowisko, kwota i data decyzji w tabeli osób zostają jawne.
  masked([
    [
      'Wnioskodawca | Data wpływu | Sprawa\nAnna Nowak | 03.11.2026 | zasiłek\nNadleśnictwo Lipno | 04.11.2026 | dzierżawa\nWody Polskie | 05.11.2026 | opinia\nSamorządowe Kolegium Odwoławcze | 06.11.2026 | odwołanie',
      `Wnioskodawca | Data wpływu | Sprawa\n${N} | 03.11.2026 | zasiłek\nNadleśnictwo Lipno | 04.11.2026 | dzierżawa\nWody Polskie | 05.11.2026 | opinia\nSamorządowe Kolegium Odwoławcze | 06.11.2026 | odwołanie`,
    ],
    [
      'Nazwisko i imię | Data decyzji | Kwota\nKowalski Jan | 12.03.2026 | 500,00 zł\nZielona Góra | 13.03.2026 | 300,00 zł\nUsługi Remontowe | 14.03.2026 | 100,00 zł',
      `Nazwisko i imię | Data decyzji | Kwota\n${N} | 12.03.2026 | 500,00 zł\nZielona Góra | 13.03.2026 | 300,00 zł\nUsługi Remontowe | 14.03.2026 | 100,00 zł`,
    ],
    [
      'Pracownik | Stanowisko | Wydział\nJan Kowalski | Inspektor | Wydział Finansowy\nKierownik Referatu | Kierownik | Referat Podatków',
      `Pracownik | Stanowisko | Wydział\n${N} | Inspektor | Wydział Finansowy\nKierownik Referatu | Kierownik | Referat Podatków`,
    ],
  ]);
  keep([
    // tabela bez nagłówka osób nie zmienia działania
    'Lp. | Nazwa podmiotu | Kwota | Data decyzji\n1 | Urząd Gminy Lipno | 1 200,00 | 12.03.2026',
    'Termin  Godzina  Sala\n12.03.2026  10:00  12',
    // tabela osób bez potwierdzonej osoby: kształt nazwy nie wystarcza
    'Nazwisko i imię | Uwagi\nGrupa Robocza | spotkanie\nPozostali Uczestnicy | brak',
    // zdanie z podwójną spacją pod nagłówkiem to nie wiersz
    'Imię  Nazwisko\nAla ma kota.  Kot ma Alę.',
  ]);
});
test('tabela osób z podmiotami: skróty jednostek, firmy, programy, ulice, dni i stanowiska zostają jawne', () => {
  // W tabeli z osobą ze słownika sam kształt „Wyraz Wyraz” nie wystarcza: lista beneficjentów,
  // kontrahentów czy zaległości („Imię i nazwisko albo nazwa”) ma obok osób podmioty.
  masked([
    [
      'Nazwisko i imię | Instytucja\nNowak Anna | ZUS\nMOPS Lipno | GOPS\nPUP Lipno | GOPS\nOSP Wola | GOPS\nEko Trans | ZUS\nHuawei Technologies | ZUS\nCzyste Powietrze | WFOŚiGW\nAdobe Reader | ZUS\nArmii Krajowej | ZDP\nDzień Otwarty | ZUS\nWielki Piątek | ZUS\nStara Huta | UG\nWpisać Drukowanymi | ZUS',
      `Nazwisko i imię | Instytucja\n${N} | ZUS\nMOPS Lipno | GOPS\nPUP Lipno | GOPS\nOSP Wola | GOPS\nEko Trans | ZUS\nHuawei Technologies | ZUS\nCzyste Powietrze | WFOŚiGW\nAdobe Reader | ZUS\nArmii Krajowej | ZDP\nDzień Otwarty | ZUS\nWielki Piątek | ZUS\nStara Huta | UG\nWpisać Drukowanymi | ZUS`,
    ],
    [
      'Lp. | Imię i nazwisko albo nazwa | Kwota\n1 | Jan Kowalski | 100,00\n2 | Hotel Zamek | 200,00\n3 | Kino Helios | 200,00\n4 | Inter Cars | 200,00\n5 | Osiedle Kopernika | 200,00\n6 | Proboszcz Parafii | 200,00',
      `Lp. | Imię i nazwisko albo nazwa | Kwota\n1 | ${N} | 100,00\n2 | Hotel Zamek | 200,00\n3 | Kino Helios | 200,00\n4 | Inter Cars | 200,00\n5 | Osiedle Kopernika | 200,00\n6 | Proboszcz Parafii | 200,00`,
    ],
    // stanowisko i zawód w kolumnie osoby, także w CSV, i z nazwiskiem-homonimem („Sołtys”)
    [
      'Nazwisko i imię;Uwagi\nJan Kowalski;brak\nStarszy Referent;etat\nPodinspektor Wydziału;etat\nKierowca Autobusu;umowa\nKonserwator Budynku;umowa\nLekarz Weterynarii;umowa\nTłumacz Przysięgły;zlecenie\nKoordynator Projektu;umowa\nSołtys Zalesia;dieta\nWielki Piątek;wolne',
      `Nazwisko i imię;Uwagi\n${N};brak\nStarszy Referent;etat\nPodinspektor Wydziału;etat\nKierowca Autobusu;umowa\nKonserwator Budynku;umowa\nLekarz Weterynarii;umowa\nTłumacz Przysięgły;zlecenie\nKoordynator Projektu;umowa\nSołtys Zalesia;dieta\nWielki Piątek;wolne`,
    ],
    // dwa inicjały przed nazwą to skrót formy działalności
    [
      'Wnioskodawca | Data wpływu\nAnna Nowak | 03.11.2026\nF.H. Marex | 04.11.2026\nP.W. Budrex | 05.11.2026\nZ.P. Elmet | 06.11.2026',
      `Wnioskodawca | Data wpływu\n${N} | 03.11.2026\nF.H. Marex | 04.11.2026\nP.W. Budrex | 05.11.2026\nZ.P. Elmet | 06.11.2026`,
    ],
  ]);
  // Osoba spoza słowników znika, gdy wiersz ma daną człowieka (PESEL z sumą, data urodzenia);
  // nazwisko-homonim („Piątek”) samo w kolumnie nazwiska obok imienia dalej jest nazwiskiem.
  masked([
    ['Nazwisko i imię | PESEL\nKowalski Jan | 80031212345\nLiu Wei | 02070803628', `Nazwisko i imię | PESEL\n${N} | ${PS}\n${N} | ${PS}`],
    ['Nazwisko i imię | Data urodzenia\nKowalski Jan | 12.03.1980\nLiu Wei | 05.04.2013', `Nazwisko i imię | Data urodzenia\n${N} | ${DU}\n${N} | ${DU}`],
    ['Nazwisko | Imię | PESEL\nPiątek | Jan | 44051401359', `Nazwisko | Imię | PESEL\n${N} | ${N} | ${PS}`],
  ]);
});
test('wiersz tabeli z kolumnami ze spacji i długim ciągiem spacji: czas liniowy', () => {
  const row = (n: number): string => `Nazwisko i imię  PESEL\nKowalski Jan  80031212345\nAnna${' '.repeat(n)}x`;
  redactPII(row(500));
  const time = (n: number): number => {
    const t0 = performance.now();
    redactPII(row(n));
    return performance.now() - t0;
  };
  const [small, big] = bestTimes(time, 2000, 16000, (a, b) => b < Math.max(a, 15) * 16, 1);
  expect(big).toBeLessThan(Math.max(small, 15) * 16);
}, LIMIT_TESTU_CZASU);
test('kolumna nazwana rolą („Wnioskodawca”, „Najemca”, „Beneficjent”): firma i organizacja zostają jawne z telefonem i NIP-em', () => {
  // Pod nagłówkiem roli w urzędzie stoją też podmioty. Osobę potwierdza komórka, w której każdy
  // wyraz jest imieniem, nazwiskiem ze słownika albo inicjałem; rzeczownik pospolity na początku
  // („Pensjonat”, „Kwiaciarnia”, „Chór”) ją wyklucza, także w CSV, TSV i Markdownie z „---”.
  keep([
    'Beneficjent;Kwota\nPensjonat Agata;12000 zł\nSalon Fryzjerski Iwona;8000 zł',
    '| Wnioskodawca | Lokal | Kwota |\n|---|---|---|\n| Pensjonat Agata | lokal 3 | 1200 zł |',
    'Wnioskodawca\tTelefon\nHotel Krystyna\t54 288 33 16\nSklep Ewa\t54 288 33 18',
    'Podatnik;Przedmiot opodatkowania\nFerma Drobiu Halina;budynki',
    'Uczestnik;Liczba osób;Telefon\nChór Cecylia;20;54 288 60 11',
    'Najemca | Lokal\nBar Mleczny Basia | lokal 3',
    'Najemca;Lokal;Telefon\nKwiaciarnia Róża;lokal 4;54 288 33 12\nApteka Zdrowie;lokal 6;54 288 33 14',
    'Uczestnik;Telefon\nZespół Ludowy Jarzębina;54 288 11 11',
    // stanowisko w tabeli osób: telefon funkcji, nie osoby
    'Imię i nazwisko | Telefon\nKomornik Sądowy | 54 288 00 00\nSołtys Zalesia | 54 288 00 01',
  ]);
  masked([
    ['Beneficjent;NIP;Kwota\nPensjonat Agata;5252248481;12000 zł', 'Beneficjent;NIP;Kwota\nPensjonat Agata;[NIP];12000 zł'],
    // osoba w nazwie firmy znika, nazwa firmy zostaje
    ['Wnioskodawca | NIP\nF.H.U. Marex Jan Nowak | 5252248481', `Wnioskodawca | NIP\nF.H.U. Marex ${N} | [NIP]`],
    // osoba pod nagłówkiem roli dalej znika razem z telefonem, obok podmiotu w tej samej tabeli
    [
      'Lp.;Najemca;Telefon\n1;Kowalska Anna;600 100 200\n2;Nowak-Kowalska Anna;600 100 201\n3;J. Kowalski;600 100 202\n4;Kwiaciarnia Róża;54 288 33 12',
      `Lp.;Najemca;Telefon\n1;${N};${T}\n2;${N};${T}\n3;${N};${T}\n4;Kwiaciarnia Róża;54 288 33 12`,
    ],
    ['Imię i nazwisko | Telefon\nJan Kowalski | 600 100 200\nSołtys Zalesia | 54 288 00 01', `Imię i nazwisko | Telefon\n${N} | ${T}\nSołtys Zalesia | 54 288 00 01`],
  ]);
});
test('tabela osób: nazwisko utworzone od funkcji („Wójtowicz”, „Sołtysik”) i nazwisko-funkcja przy dacie urodzenia znikają w całości', () => {
  masked([
    // CSV, szyk „Nazwisko Imię”, imię spoza słownika
    [
      'Nazwisko i imię;PESEL\nKowalski Jan;80031212345\nWójtowicz Natan;02070803628\nSołtysik Teofil;85010112345',
      `Nazwisko i imię;PESEL\n${N};${PS}\n${N};${PS}\n${N};${PS}`,
    ],
    // bez danej człowieka w wierszu: nazwisko od funkcji dalej jest nazwiskiem
    [
      'Nazwisko i imię;Telefon\nKowalski Jan;600 100 200\nWójtowicz Natan;600 100 201\nSołtysiak Teofil;600 100 202\nKomornicki Iwo;600 100 203\nSędzikowski Natan;600 100 204',
      `Nazwisko i imię;Telefon\n${N};${T}\n${N};${T}\n${N};${T}\n${N};${T}\n${N};${T}`,
    ],
    // tabela z „|”: nazwisko równe funkcji („Marszałek”, „Kanclerz”) przy dacie urodzenia
    [
      'Imię i nazwisko | Data urodzenia\nJan Kowalski | 12.03.1980\nMarszałek Wit | 01.02.1975\nKanclerz Iwo | 03.04.1966\nLekarski Natan | 05.06.1990',
      `Imię i nazwisko | Data urodzenia\n${N} | ${DU}\n${N} | ${DU}\n${N} | ${DU}\n${N} | ${DU}`,
    ],
    ['Nazwisko i imię\tPESEL\nKowalski Jan\t80031212345\nWójtowicz Natan\t02070803628', `Nazwisko i imię\tPESEL\n${N}\t${PS}\n${N}\t${PS}`],
  ]);
  // Sama funkcja bez danej człowieka zostaje jawna („Komornik”, „Sołtys Zalesia”).
  expect(redactPII('Nazwisko i imię;Uwagi\nJan Kowalski;brak\nSołtys Zalesia;dieta\nKomornik Sądowy;pismo').redacted).toBe(`Nazwisko i imię;Uwagi\n${N};brak\nSołtys Zalesia;dieta\nKomornik Sądowy;pismo`);
});

// ── W11: kotwica dokumentu i numer rozdzielone wtrąceniem ──
test('W11: numer dokumentu po wtrąceniu z kategorią, organem, datą ważności albo czasownikiem', () => {
  masked([
    ['prawo jazdy kat. AM, B nr 44411/23/1586, wydane przez Starostę', 'prawo jazdy kat. AM, B nr [PRAWO-JAZDY], wydane przez Starostę'],
    ['Prawo jazdy okazał, nr 18957/11/1031, chociaż niepotrzebne.', 'Prawo jazdy okazał, nr [PRAWO-JAZDY], chociaż niepotrzebne.'],
    ['Prawo jazdy kategorii B, C nr 01234/12/1234 wydane przez Prezydenta Miasta Gdańska.', 'Prawo jazdy kategorii B, C nr [PRAWO-JAZDY] wydane przez Prezydenta Miasta Gdańska.'],
    ['legitymuje się dowodem osobistym wydanym przez Prezydenta Miasta Krakowa nr ABC123456.', `legitymuje się dowodem osobistym wydanym przez Prezydenta Miasta Krakowa nr ${DW}.`],
    ['Okazał dowód osobisty (ważny do 01.02.2030 r.) seria i numer ABC 123456.', `Okazał dowód osobisty (ważny do 01.02.2030 r.) seria i numer ${DW}.`],
    ['Okazał paszport (ważny do 12.05.2030 r.) nr AB1234567.', `Okazał paszport (ważny do 12.05.2030 r.) nr ${PZ}.`],
    ['Legitymował się paszportem wydanym przez RP o numerze AB1234567.', `Legitymował się paszportem wydanym przez RP o numerze ${PZ}.`],
    ['wpisana do KRS (Sąd Rejonowy dla Krakowa-Śródmieścia, XI Wydział Gospodarczy) pod numerem 0000123456.', 'wpisana do KRS (Sąd Rejonowy dla Krakowa-Śródmieścia, XI Wydział Gospodarczy) pod numerem [KRS].'],
    [
      'wpisana do Krajowego Rejestru Sądowego prowadzonego przez Sąd Rejonowy Gdańsk-Północ w Gdańsku, VIII Wydział Gospodarczy, pod numerem 0000123456.',
      'wpisana do Krajowego Rejestru Sądowego prowadzonego przez Sąd Rejonowy Gdańsk-Północ w Gdańsku, VIII Wydział Gospodarczy, pod numerem [KRS].',
    ],
    ['kopia odpisu skróconego aktu urodzenia dziecka, nr aktu 0612/2021 (USC Puławy),', 'kopia odpisu skróconego aktu urodzenia dziecka, nr aktu [NR-AKTU-USC] (USC Puławy),'],
    ['przy migracji do rejestru stanu cywilnego akt otrzymał numer 1661011/00/AU/1995/001061.', 'przy migracji do rejestru stanu cywilnego akt otrzymał numer [NR-AKTU-USC].'],
  ]);
  keep([
    'Zgodnie z ustawą o dowodach osobistych z dnia 6 sierpnia 2010 r. dowód wydaje organ gminy.',
    'Prawo jazdy kategorii B wydaje starosta zgodnie z art. 11 ust. 1 ustawy, nr Dz.U. 2023/622.',
    'Kierujący okazał prawo jazdy, a funkcjonariusz sporządził notatkę nr 123/2026.',
    'zatrzymał dokument prawa jazdy za pokwitowaniem nr 0318842 i przekazał go do organu.',
    'Prawo jazdy kat. B uprawnia do kierowania pojazdem, zgodnie z załącznikiem nr 3.',
    'Paszporty wydaje Wojewoda Pomorski, Punkt Paszportowy nr 2 w Gdyni.',
    'Paszport tymczasowy ważny jest 12 miesięcy, opłata 30 zł, wniosek nr 123/2024.',
    'Prawo jazdy zatrzymano. Decyzja nr 12/2026 jest ostateczna.',
    'Dowód osobisty odebrał osobiście, nr kolejny w rejestrze odbiorów 1234.',
    'Odpis aktu urodzenia wydano w dniu 12.02.2026, pismo nr 1234/2026.',
  ]);
});

// ── W12: wartość pola osoby w prozie i w spłaszczonym wierszu formularza ──
test('W12: pola osoby w jednym wierszu, w prozie, w cudzysłowie i przy zmianie nazwiska', () => {
  masked([
    ['D.2 Imię ojca: Leon   Imię matki: Gertruda', `D.2 Imię ojca: ${N}   Imię matki: ${N}`],
    ['   Miejscowość: Kiełpino   Ulica: Kartuska   Nr domu: 41A   Nr lokalu: –', `   Miejscowość: ${C}   Ulica: ${A}   Nr domu: ${A}   Nr lokalu: –`],
    ['Imię: Jan Nazwisko: Kowalski PESEL: 85010112345', `Imię: ${N} Nazwisko: ${N} PESEL: [PESEL]`],
    ['Imię: Anna; Nazwisko: Nowak; Imiona rodziców: Jan, Maria; Nazwisko rodowe: Zielińska', `Imię: ${N}; Nazwisko: ${N}; Imiona rodziców: ${N}, ${N}; Nazwisko rodowe: ${N}`],
    ['1.4. Nazwisko: Kowalska', `1.4. Nazwisko: ${N}`],
    ['matka: Bożena Nowicka, nazwisko rodowe w akcie: Szewczik.', `matka: ${N}, nazwisko rodowe w akcie: ${N}.`],
    ['Wnioskodawca: Jan Kowalski, imiona rodziców: Stanisław, Helena, nazwisko rodowe matki: Wójcik.', `Wnioskodawca: ${N}, imiona rodziców: ${N}, ${N}, nazwisko rodowe matki: ${N}.`],
    ['W akcie wpisano nazwisko rodowe matki „Szewczik”, a powinno być inaczej.', `W akcie wpisano nazwisko rodowe matki „${N}”, a powinno być inaczej.`],
    ['nazwisko syna, ur. 4.09.2016 r., z „Kiełbasa” na „Kielski”.', `nazwisko syna, ur. [DATA-URODZENIA] r., z „${N}” na „${N}”.`],
    ['Wnioskodawczyni wnosi o nadanie dziecku imienia Zofia.', `Wnioskodawczyni wnosi o nadanie dziecku imienia ${N}.`],
    ['z identyfikatora zapamiętałam jedynie imię: Kamil.', `z identyfikatora zapamiętałam jedynie imię: ${N}.`],
  ]);
  keep([
    'Imię i nazwisko osoby upoważnionej: ………………',
    'Imię: ……………… Nazwisko: ………………',
    'Imię i nazwisko: należy wpisać drukowanymi literami.',
    'We wniosku należy podać imię i nazwisko, adres zamieszkania oraz numer PESEL.',
    'Należy podać imiona rodziców, nazwisko rodowe matki oraz miejsce urodzenia.',
    'W rubryce nazwisko: należy wpisać nazwisko rodowe.',
    'Pole „Imię i nazwisko” należy wypełnić drukowanymi literami.',
    'Rada Gminy postanawia nadać szkole imię Jana Pawła II.',
    'Rada Gminy nadała Szkole Podstawowej w Kiełpinie imię Floriana.',
    'Nagroda imienia Zofii.',
    'Zmiana nazwy ulicy z „Polna” na „Lipowa”.',
    'W imieniu Gminy Kartuzy podpisał Burmistrz.',
    'Podpisał w zastępstwie, imię i nazwisko: Kierownik Referatu.',
    'Nazwisko: Urząd Skarbowy   Adres: jak wyżej',
    'Organ: Burmistrz Kartuz   Komórka: Wydział Podatków',
  ]);
});

// ── W11/W12, poprawki po weryfikacji: dane urzędu po kotwicy dokumentu, Skarb Państwa, patron, numery pól deklaracji ──
test('W11: rzeczownik przed „nr” we wtrąceniu kończy kotwicę dokumentu, numer urzędu zostaje jawny', () => {
  keep([
    'Wnioski o wydanie prawa jazdy przyjmuje Wydział Komunikacji Starostwa Powiatowego, pokój nr 1011.',
    'Prawo jazdy odbierzesz w Wydziale Komunikacji, sala nr 2014.',
    'Egzamin państwowy na prawo jazdy przeprowadza WORD w Kielcach, stanowisko nr 1204.',
    'Prawo jazdy kategorii C, zgodnie z JRWA symbol nr 5430, kategoria archiwalna B10.',
    'O wydanie prawa jazdy wnioskuje się elektronicznie przez ePUAP, skrytka nr ESP12345.',
    'Prawo jazdy wydaje Wydział Komunikacji, okienko nr 12A4.',
    'Dowód osobisty odbierzesz w Urzędzie Miasta, okienko nr ABA123456.',
    'Paszport odbierzesz w Punkcie Paszportowym, stanowisko nr EA1234567.',
    'Spółka wpisana do KRS, budynek nr 0000123456.',
    'Dowód osobisty wydany przez Prezydenta Miasta, pokój nr ABC123456.',
  ]);
  masked([
    ['Kierujący okazał prawo jazdy kat. B, C nr 04512/11/0612.', 'Kierujący okazał prawo jazdy kat. B, C nr [PRAWO-JAZDY].'],
    ['legitymował się prawem jazdy wydanym przez Starostę Kieleckiego nr 04512/11/0612.', 'legitymował się prawem jazdy wydanym przez Starostę Kieleckiego nr [PRAWO-JAZDY].'],
    ['Prawo jazdy przedstawiła, nr 04512/11/0612.', 'Prawo jazdy przedstawiła, nr [PRAWO-JAZDY].'],
    ['prawo jazdy (ważne do 2030 r.) nr 04512/11/0612.', 'prawo jazdy (ważne do 2030 r.) nr [PRAWO-JAZDY].'],
  ]);
});

test('W12: Skarb Państwa pod etykietą nazwiska zostaje jawny w środku wiersza i na jego początku', () => {
  keep([
    'Działka nr 123/4, obręb Bodzentyn, nazwisko właściciela: Skarb Państwa.',
    'Nazwisko właściciela: Skarb Państwa.',
    'Nazwisko: Skarb Państwa.',
    'Imię i nazwisko: Skarb Państwa   Adres: jak wyżej',
    'Działka nr 5, nazwisko właściciela: Gmina Bodzentyn.',
  ]);
  masked([['Działka nr 5, obręb Bodzentyn, nazwisko właściciela: Kowalski.', `Działka nr 5, obręb Bodzentyn, nazwisko właściciela: ${N}.`]]);
});

test('W12: imię patrona po nazwie instytucji zostaje jawne, imię dziecka przy nadaniu albo zmianie znika', () => {
  keep([
    'Wojewódzki Szpital Zespolony imienia Stefana.',
    'Dom Kultury imienia Juliana.',
    'Centrum Kształcenia Zawodowego imienia Józefa.',
    'Klub Sportowy imienia Kazimierza.',
    'Muzeum imienia Stanisława.',
    'Teatr imienia Stefana.',
    'Hospicjum imienia Jana.',
    'Schronisko Młodzieżowe imienia Zofii.',
    'Szkole nadano imię Floriana.',
    'Uchwała w sprawie nadania imienia Juliana Tuwima.',
  ]);
  masked([
    ['Rodzice wnieśli o zmianę imienia Zofia.', `Rodzice wnieśli o zmianę imienia ${N}.`],
    ['Wpisano imię Zofia.', `Wpisano imię ${N}.`],
    ['Wnosi o nadanie córce imienia Aurelia.', `Wnosi o nadanie córce imienia ${N}.`],
  ]);
});

test('W12: numer pola deklaracji przed kolejną etykietą należy do etykiety, nie do wartości', () => {
  masked([
    ['Imię: Jan 1.2. Nazwisko: Kowalski', `Imię: ${N} 1.2. Nazwisko: ${N}`],
    ['B.3 Imię ojca: Zdzisław  B.4 Imię matki: Halina', `B.3 Imię ojca: ${N}  B.4 Imię matki: ${N}`],
    ['1.1. Imię: Bożydar 1.2. Nazwisko: Pękala', `1.1. Imię: ${N} 1.2. Nazwisko: ${N}`],
    ['1.1. Imię: Bożydar', `1.1. Imię: ${N}`],
    ['D.2 Imię: Jan  D.3 Nazwisko: Kowalski  D.4 Imię ojca: Piotr', `D.2 Imię: ${N}  D.3 Nazwisko: ${N}  D.4 Imię ojca: ${N}`],
    ['Imię: Jan 1.2. Nazwisko: Kowalski  1.3. PESEL: 44051401359', `Imię: ${N} 1.2. Nazwisko: ${N}  1.3. PESEL: [PESEL]`],
    ['1. Imię: Jan 2. Nazwisko: Kowalski', `1. Imię: ${N} 2. Nazwisko: ${N}`],
  ]);
  // liczba bez kropki na końcu w wierszu bez numeracji to wartość, nie numer pola
  keep(['Wymiar etatu: 0.5 Stanowisko: referent']);
});

// ── W11/W12, druga weryfikacja: lokal urzędu wielką literą, etykieta „nazwisko lub nazwa”, patron w uchwale ──
test('W11: lokal albo komórka urzędu we wtrąceniu przerywa kotwicę dokumentu bez względu na wielkość liter', () => {
  keep([
    'Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, Pokój nr 1011.',
    'Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, Referat nr 1011.',
    'Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, Okienko nr 12A4.',
    'Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, Załącznik nr 1011.',
    'Prawo jazdy wydane przez Prezydenta Miasta Krakowa, Budynek nr 1011.',
    'Prawo jazdy wydane przez Starostę Kartuskiego, Stanowisko nr 1204.',
    'Prawo jazdy kat. B wydane przez Starostę Powiatu Gdańskiego, Pokój nr 2014.',
    'Prawo jazdy: obsługa prowadzona przez Referat Komunikacji, Pokój nr 2014.',
    'Prawo jazdy wydane przez Wydział Komunikacji, Kancelaria Ogólna nr 1014.',
    'Prawo jazdy wydane przez Starostę Krakowskiego, Biuro Obsługi Klienta nr 1014.',
    'Prawo jazdy wydane przez Starostę Krakowskiego Pokój nr 1011.',
    'Dowód osobisty wydany przez Wójta Gminy, Pokój nr ABC123456.',
    'Dokument tożsamości wystawiony przez Urząd Miasta, Skrytka nr ESP123456.',
    'KRS prowadzony przez Sąd Rejonowy dla Krakowa-Śródmieścia w Krakowie, XI Wydział Gospodarczy, Sala nr 1234567890.',
    // imiesłów po rzeczowniku miejsca w kolejnym członie wtrącenia opisuje miejsce, nie dokument
    'Odbiór prawa jazdy: stanowisko czasowo zamknięte, nr 1204 czynne od 8:00.',
    'Prawo jazdy – stanowisko tymczasowo przeniesione, nr 1205 w holu.',
    'Prawo jazdy – odbiór: Wydział Komunikacji, stanowisko obsługi wyłączone, nr 1012 działa.',
    'Prawa jazdy odbierzesz w starostwie, okienko zamknięte, nr 1012 otwarte do 15:00.',
    'Prawo jazdy – okno podawcze zamknięte, nr 1204 czynne.',
  ]);
  masked([
    ['Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, nr 04512/11/0612.', 'Prawo jazdy wydane przez Starostę Krakowskiego, Wydział Komunikacji, nr [PRAWO-JAZDY].'],
    ['Prawo jazdy zatrzymane, nr 04512/11/0612.', 'Prawo jazdy zatrzymane, nr [PRAWO-JAZDY].'],
    ['Paszport wydany przez Wojewodę Mazowieckiego, w Warszawie, nr AB1234567.', `Paszport wydany przez Wojewodę Mazowieckiego, w Warszawie, nr ${PZ}.`],
  ]);
});

test('W12: etykieta „nazwisko lub nazwa” w prozie zostawia firmę jawną, nazwisko pod czystą etykietą znika', () => {
  keep([
    'Wnioskodawca, nazwisko lub nazwa: Budimex.',
    'Inwestor, nazwisko lub nazwa: Tauron.',
    'Wierzyciel, nazwisko lub nazwa: Allegro.',
    'Dłużnik – nazwisko lub nazwa: Energa.',
    'Odbiorca: nazwisko lub nazwa: Comarch.',
    'Właściciel, nazwisko lub nazwa firmy: Orlen.',
    'Strona, nazwisko albo nazwa: Mostostal.',
  ]);
  masked([['Wnioskodawca, nazwisko: Kowalski.', `Wnioskodawca, nazwisko: ${N}.`]]);
});

test('W12: patron ronda, ulicy i szkoły w uchwale zostaje jawny w cudzysłowie, po dwukropku i przy zmianie', () => {
  keep([
    'Rondo imienia „Jana”.',
    'Nadaje się rondu imię „Józefa”.',
    'Nadanie imienia „Józef” rondu w Krakowie.',
    'Zmiana imienia patrona z „Stanisław” na „Jan”.',
    'Rada Miejska zmieniła imię patrona szkoły z „Janusz” na „Maria”.',
    'Proponowane nazwisko patrona: Kościuszko.',
    'Szkoła nosi imię: Józef.',
    'Szkoła Podstawowa nr 3 imienia Jana Pawła II, imię patrona: Jan Paweł.',
  ]);
  masked([
    ['Wnosi o zmianę imienia dziecka z „Jan” na „Janusz”.', `Wnosi o zmianę imienia dziecka z „${N}” na „${N}”.`],
    ['matka: Halina Nowak, nazwisko rodowe w akcie: Szewczik.', `matka: ${N}, nazwisko rodowe w akcie: ${N}.`],
  ]);
});

test('W12: pole osoby w środku bardzo długiego wiersza bez złamań ma koszt liniowy', () => {
  const unit = 'x, imię: Jan, ';
  const [a, b] = bestTimes(timeRedact, unit.repeat(4000), unit.repeat(16000), (x, y) => y < Math.max(x * 8, 400), 1);
  expect(b).toBeLessThan(Math.max(a * 8, 400));
}, LIMIT_TESTU_CZASU);

test('Seria 3: dana o zdrowiu w wierszu tabeli z osobą zakrytą przez przebieg tabeli znika jak przy jawnym imieniu i nazwisku', () => {
  const H = '[DANE O ZDROWIU]';
  const tsv = 'Pracownik\tŚwiadczenie\tKwota\nJadwiga Mroczek\tbony na święta\t300,00\nTeresa Kowalczyk\tzapomoga po chemioterapii\t2 000,00\n';
  const out = redactPII(tsv).redacted;
  expect(out).toBe(`Pracownik\tŚwiadczenie\tKwota\n${N}\tbony na święta\t300,00\n${N}\tzapomoga po ${H}\t2 000,00\n`);
  // ponowna redakcja wyniku niczego nie dokłada (kotwica pochodzi z przebiegu tabeli, nie z maski)
  expect(redactPII(out).redacted).toBe(out);
  expect(redactPII(tsv, { pseudonyms: true }).redacted).toContain(`zapomoga po ${H}`);
  // tabela bez kolumny osób („Oddział”) to wykaz świadczeń, a nie dana konkretnej osoby
  keep(['Oddział\tŚwiadczenie\nOnkologia\tchemioterapia\nKardiologia\tkoronarografia\n']);
});

test('Seria 3: inicjały „O.K.” w kolumnie „Odpowiedzialni” przy osobie z pisma o tych inicjałach znikają, a sam status „OK” zostaje', () => {
  expect(redactPII('Z wnioskiem wystąpił Oskar Kamiński.\nNr | Zadanie | Odpowiedzialni | Termin\n1 | złożenie wniosku o dodatek | O.K. | 12.01.2027\n').redacted).toBe(
    `Z wnioskiem wystąpił ${N}.\nNr | Zadanie | Odpowiedzialni | Termin\n1 | złożenie wniosku o dodatek | ${N} | 12.01.2027\n`,
  );
  // bez osoby o inicjałach O.K. w piśmie „OK” w kolumnie to status wiersza
  keep(['Z wnioskiem wystąpiła [IMIĘ I NAZWISKO].\nNr | Zadanie | Odpowiedzialni | Termin\n1 | kontrola dokumentów | OK | 12.01.2027\n']);
});

test('Seria 3: temat szkolenia, programu, kampanii i ulotki przy osobie zostaje jawny, a leczenie po „kursie” i „programie lekowym” znika', () => {
  const H = '[DANE O ZDROWIU]';
  keep([
    'Pracownik | Szkolenie\n[IMIĘ I NAZWISKO] | profilaktyka chorób nowotworowych\n[IMIĘ I NAZWISKO] | Program profilaktyki raka szyjki macicy\n',
    'Lp. | Pracownik | Szkolenie\n1 | [IMIĘ I NAZWISKO] | Warsztaty o uzależnieniach od alkoholu\n2 | [IMIĘ I NAZWISKO] | Prelekcja o cukrzycy typu 2\n3 | [IMIĘ I NAZWISKO] | Konferencja: choroba Alzheimera w opiece społecznej\n',
    'Pan [IMIĘ I NAZWISKO] rozdał mieszkańcom ulotki o profilaktyce udaru mózgu i nadciśnienia.',
    '[IMIĘ I NAZWISKO], akcja profilaktyczna „Stop cukrzycy”, udział jako wolontariusz.',
    'Pani [IMIĘ I NAZWISKO] zgłosiła się do programu badań przesiewowych w kierunku raka piersi.',
    'Zaproszenie na bezpłatne badania przesiewowe w kierunku raka jelita grubego otrzymała Pani [IMIĘ I NAZWISKO].',
  ]);
  expect(redactPII('Pracownik | Szkolenie\nJan Kowalski | profilaktyka chorób nowotworowych\n').redacted).toBe(`Pracownik | Szkolenie\n${N} | profilaktyka chorób nowotworowych\n`);
  masked([
    ['Pani Maria Kowal jest po drugim kursie chemioterapii z powodu raka piersi.', `Pani ${N} jest po drugim kursie ${H} z powodu ${H}.`],
    ['Pacjentka Anna Nowak otrzymuje profilaktykę przeciwzakrzepową z powodu zakrzepicy.', `Pacjentka ${N} otrzymuje profilaktykę przeciwzakrzepową z powodu ${H}.`],
    ['W ramach programu badań przesiewowych zdiagnozowano u niej raka piersi.', `W ramach programu badań przesiewowych zdiagnozowano u niej ${H}.`],
    ['W ramach programu profilaktyki u Pani Nowak wykryto raka szyjki macicy.', `W ramach programu profilaktyki u Pani ${N} wykryto ${H}.`],
    ['Jan Kowalski | szkolenie BHP | choruje na cukrzycę', `${N} | szkolenie BHP | choruje na ${H}`],
    ['Podczas szkolenia Pan Jan Kowalski doznał zawału serca.', `Podczas szkolenia Pan ${N} doznał ${H}.`],
  ]);
});

test('Seria 3: leczenie w złożeniu, opieka i grupa chorych po słowie tematu nie robią z faktu o osobie tematu szkolenia', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // rdzeń leczenia w złożeniu, nie tylko na początku wyrazu
    ['Pani Maria Kowal zakończyła kurs immunoterapii alergii na jad osy.', `Pani ${N} zakończyła kurs ${H} osy.`],
    ['Pan Jan Kowalski zakończył kurs insulinoterapii cukrzycy typu 1.', `Pan ${N} zakończył kurs ${H}.`],
    ['Pani Maria Kowal jest w trakcie programu psychoterapii depresji.', `Pani ${N} jest w trakcie programu psychoterapii ${H}.`],
    ['Pan Jan Kowalski odbył kurs fizjoterapii po udarze.', `Pan ${N} odbył kurs ${H}.`],
    ['Lp. | Osoba | Uwagi\n1 | Jan Kowalski | kurs kinezyterapii po złamaniu szyjki kości udowej\n2 | Anna Nowak | program immunoterapii czerniaka\n', `Lp. | Osoba | Uwagi\n1 | ${N} | kurs ${H} po ${H}\n2 | ${N} | program ${H}\n`],
    // grupa odbiorców z chorobą przy osobie
    ['Pan Jan Kowalski uczestniczy w warsztatach dla osób po udarze mózgu.', `Pan ${N} uczestniczy w warsztatach dla osób ${H}.`],
    ['Pan Jan Kowalski został skierowany na turnus i kurs dla osób po amputacji kończyny.', `Pan ${N} został skierowany na turnus i kurs dla osób ${H}.`],
    ['Lp. | Osoba | Zajęcia\n1 | Anna Nowak | szkolenie BHP\n2 | Jan Kowalski | warsztaty dla osób po udarze\n', `Lp. | Osoba | Zajęcia\n1 | ${N} | szkolenie BHP\n2 | ${N} | warsztaty dla osób ${H}\n`],
    ['Pani Anna Nowak uczestniczy w programie dla kobiet po mastektomii.', `Pani ${N} uczestniczy w programie dla kobiet ${H}.`],
    ['Syn Pani Nowak uczęszcza na warsztaty dla dzieci po przeszczepie nerki.', `Syn Pani ${N} uczęszcza na warsztaty dla dzieci ${H}.`],
    // opieka i wsparcie, „z” z narzędnikiem choroby
    ['Pani Anna Nowak jest objęta programem kompleksowej opieki po zawale serca.', `Pani ${N} jest objęta programem kompleksowej opieki ${H}.`],
    ['Pan Jan Kowalski jest objęty programem koordynowanej opieki w cukrzycy.', `Pan ${N} jest objęty programem koordynowanej opieki w ${H}.`],
    ['Pan Jan Kowalski korzysta z programu wsparcia osób po udarze mózgu.', `Pan ${N} korzysta z programu wsparcia osób ${H}.`],
    ['Pan Jan Kowalski chodzi na warsztaty z cukrzycą typu 2.', `Pan ${N} chodzi na warsztaty z ${H}.`],
  ]);
  // grupa odbiorców bez choroby i temat w dopełniaczu zostają tematem
  keep([
    'Kampania dla kobiet o profilaktyce raka piersi odbyła się w maju, koordynowała ją Pani [IMIĘ I NAZWISKO].',
    'Warsztaty „Jak rozmawiać z osobą po udarze” dla wolontariuszy.',
  ]);
});

test('Seria 3: przyczyna lub stan w środku odcinka po słowie tematu („po”, „przy”, „w leczeniu”, „w trakcie”) przerywa temat, a „o …” i odbiorcy bez choroby go zostawiają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Pan Jan Kowalski odbywa kurs zabiegów w leczeniu choroby zwyrodnieniowej kręgosłupa.', `Pan ${N} odbywa kurs zabiegów w leczeniu ${H}.`],
    ['Pani Anna Nowak uczestniczy w programie zajęć ruchowych przy chorobie Parkinsona.', `Pani ${N} uczestniczy w programie zajęć ruchowych przy ${H}.`],
    ['Pani Anna Nowak chodzi na warsztaty ruchowe przy chorobie Parkinsona.', `Pani ${N} chodzi na warsztaty ruchowe przy ${H}.`],
    ['Pan Jan Kowalski jest w programie żywienia dojelitowego po resekcji jelita.', `Pan ${N} jest w programie żywienia dojelitowego ${H}.`],
    ['Pan Jan Kowalski kończy kurs ćwiczeń usprawniających po udarze mózgu.', `Pan ${N} kończy kurs ćwiczeń usprawniających ${H}.`],
    ['Pan Jan Kowalski odbywa kurs nauki chodzenia po amputacji uda.', `Pan ${N} odbywa kurs nauki chodzenia ${H}.`],
    ['Program zdrowotny w leczeniu cukrzycy obejmuje Pana Jana Kowalskiego.', `Program zdrowotny w leczeniu ${H} obejmuje Pana ${N}.`],
    ['Pani Halina Sowa realizuje kurs zastrzyków w leczeniu osteoporozy.', `Pani ${N} realizuje kurs zastrzyków w leczeniu ${H}.`],
    ['Pan Marek Lis jest objęty programem żywienia klinicznego w trakcie radioterapii krtani.', `Pan ${N} jest objęty programem żywienia klinicznego w trakcie ${H}.`],
    ['Lp. | Osoba | Uwagi\n1 | Marek Lis | kurs ćwiczeń po operacji kolana\n2 | Halina Sowa | program zajęć przy chorobie Alzheimera\n', `Lp. | Osoba | Uwagi\n1 | ${N} | kurs ćwiczeń ${H}\n2 | ${N} | program zajęć przy ${H}\n`],
  ]);
  keep([
    'Lp. | Pracownik | Szkolenie\n1 | [IMIĘ I NAZWISKO] | kurs pierwszej pomocy przy zawale serca\n',
    'Lp. | Pracownik | Szkolenie\n1 | [IMIĘ I NAZWISKO] | prelekcja o życiu po udarze mózgu\n',
    'Pani [IMIĘ I NAZWISKO] prowadziła warsztaty o diecie przy cukrzycy.',
    'Pan [IMIĘ I NAZWISKO] ukończył kurs dla opiekunów przy chorobie Parkinsona.',
    'Warsztaty „Jak rozmawiać z osobą po udarze” dla wolontariuszy.',
  ]);
});

test('Seria 3: stan funkcjonalny osoby z choroby lub niepełnosprawności znika, a wózek widłowy, położenie, stanowisko i przepis zostają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Pani Ewelina Wrzesińska porusza się na wózku inwalidzkim po urazie rdzenia kręgowego.', `Pani ${N} ${H} po ${H}.`],
    ['Wnioskodawcy wskazali, że Pani Irena Kmieć porusza się na wózku inwalidzkim i podjazd jest jedyną drogą.', `Wnioskodawcy wskazali, że Pani ${N} ${H} i podjazd jest jedyną drogą.`],
    ['– stan po upadku w domu (2025), porusza się przy balkoniku,', `– stan po upadku w domu (2025), ${H},`],
    ['Ojciec wnioskodawczyni chodzi o kulach łokciowych i wymaga pomocy przy kąpieli.', `Ojciec wnioskodawczyni ${H} i ${H}.`],
    ['Z zaświadczenia wynika, że Pan Jan Zając jest osobą leżącą od dwóch lat.', `Z zaświadczenia wynika, że Pan ${N} jest ${H} od dwóch lat.`],
    ['Matka jest całkowicie niesamodzielna i wymaga stałej opieki.', `Matka jest ${H} i ${H}.`],
    ['Dziecko wymaga karmienia przez gastrostomię i codziennej opieki rodzica.', `Dziecko ${H} i codziennej opieki rodzica.`],
    ['Pan Jan Kowalski ma wyłonioną kolostomię i korzysta z pieluchomajtek.', `Pan ${N} ma wyłonioną ${H} i korzysta z ${H}.`],
    ['Pani Anna Nowak uzyskała 15 pkt w skali Barthel.', `Pani ${N} uzyskała ${H}.`],
    ['Pani Anna Nowak jest niewidoma od urodzenia.', `Pani ${N} jest ${H} od urodzenia.`],
    ['Córka nie mówi i nie chodzi, porusza się z pomocą drugiej osoby.', `Córka ${H}, ${H}.`],
    ['U Pana Jana Wójcika stosowana jest tlenoterapia domowa.', `U Pana ${N} stosowana jest ${H}.`],
    ['Pan Jan Lis nie jest w stanie samodzielnie się poruszać.', `Pan ${N} ${H}.`],
    ['Babcia jest obłożnie chora i nie wstaje z łóżka.', `Babcia jest ${H} i ${H}.`],
    [
      'Orzeczenie zawiera wskazanie konieczności stałej lub długotrwałej opieki lub pomocy innej osoby w związku ze znacznie ograniczoną możliwością samodzielnej egzystencji syna.',
      // od kroku W6 wskazanie z orzeczenia (pkt 7) i stan, z którego wynika, to jedna maska
      `Orzeczenie zawiera wskazanie ${H} syna.`,
    ],
  ]);
  keep([
    'Pomoc w formie usług opiekuńczych przysługuje osobie samotnej, która z powodu wieku wymaga pomocy innych osób.',
    'Operator porusza się na wózku widłowym po hali magazynowej.',
    'Matka porusza się z wózkiem dziecięcym po osiedlu.',
    'Działka leżąca w obrębie Zalesie jest niezabudowana.',
    'Dokumenty leżące na biurku przekazano do archiwum.',
    'Na stanowisku samodzielnego referenta zatrudniono pracownika.',
    'Samodzielne stanowisko ds. kadr prowadzi ewidencję.',
    'Lokal mieszkalny jest niesamodzielny, ma wspólną łazienkę.',
    'Budynek wymaga stałej opieki konserwatorskiej.',
    'Polski Związek Niewidomych zorganizował spotkanie.',
    'Szkolenie z pierwszej pomocy dla osób niewidomych odbędzie się w maju.',
    'Dziecko nie chodzi samodzielnie do szkoły, odprowadza je babcia.',
    'Osoby poruszające się na wózkach inwalidzkich mogą korzystać z windy.',
    'Każdy, kto porusza się na wózku inwalidzkim, może skorzystać z podjazdu.',
    'Usługi opiekuńcze obejmują pomoc w czynnościach dnia codziennego.',
    'Świadczenie pielęgnacyjne przysługuje, jeżeli dziecko wymaga stałej opieki.',
    'Ocena w skali Barthel 0-40 pkt uprawnia do świadczenia.',
    'Wyroby medyczne, w tym pieluchomajtki, są refundowane przez NFZ na zlecenie lekarza.',
    'Inspektor porusza się z pomocą nawigacji po terenie gminy.',
    'Pracownik porusza się po budowie samochodem służbowym.',
  ]);
});

test('Seria 3: stan funkcjonalny w bardzo długim wierszu ze spacjami ma koszt liniowy', () => {
  const unit = 'Pan jest      porusza  się      wymaga     nie   ';
  const [a, b] = bestTimes(timeRedact, unit.repeat(2000), unit.repeat(8000), (x, y) => y < Math.max(x * 8, 400), 1);
  expect(b).toBeLessThan(Math.max(a * 8, 400));
}, LIMIT_TESTU_CZASU);

test('Seria 3: stan funkcjonalny ze sprzętem, samoobsługą i zmysłami w nowych sformułowaniach znika', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Pani Anna Nowak porusza się po domu przy balkoniku.', `Pani ${N} ${H}.`],
    ['Pan Jan Kowalski porusza się z trudem, przy pomocy kuli.', `Pan ${N} ${H}.`],
    ['Wnioskodawca porusza się o dwóch kulach.', `Wnioskodawca ${H}.`],
    ['Ojciec porusza się na wózku elektrycznym.', `Ojciec ${H}.`],
    ['Pani Anna Nowak porusza się z pomocą kul łokciowych.', `Pani ${N} ${H}.`],
    ['Pani Anna Nowak przemieszcza się wyłącznie z pomocą drugiej osoby.', `Pani ${N} ${H}.`],
    ['Badana porusza się o lasce, chód niepewny.', `Badana ${H}, chód niepewny.`],
    ['Podopieczny jest niesamodzielny w zakresie samoobsługi.', `Podopieczny jest ${H}.`],
    ['Mieszkaniec pokoju 5 jest całkowicie niesamodzielny, karmiony przez sondę.', `Mieszkaniec pokoju 5 jest ${H}, ${H}.`],
    ['Matka wymaga pomocy w poruszaniu się po mieszkaniu.', `Matka ${H} po mieszkaniu.`],
    ['Matka jest niesamodzielna i wymaga stałej opieki.', `Matka jest ${H} i ${H}.`],
    ['Pan Jan Kowalski w skali Barthela uzyskał 30 pkt.', `Pan ${N} ${H}.`],
    ['Pani Anna Nowak ma znacznie ograniczoną zdolność do samodzielnej egzystencji.', `Pani ${N} ma ${H}.`],
    ['Pan Jan Kowalski nie jest w stanie samodzielnie się ubrać ani umyć.', `Pan ${N} ${H}.`],
    ['Syn nie potrafi samodzielnie chodzić.', `Syn ${H}.`],
    ['Córka nie słyszy i nie mówi.', `Córka ${H}.`],
    ['Dziadek jest przykuty do łóżka.', `Dziadek jest ${H}.`],
    ['Babcia nie wstaje z łóżka od czasu złamania szyjki kości udowej.', `Babcia ${H} od czasu ${H}.`],
    ['Mieszka z matką, która jest leżąca od czasu udaru.', `Mieszka z matką, która jest ${H}.`],
    ['Mam córkę, która jest niewidoma.', `Mam córkę, która jest ${H}.`],
    ['Mama ma wyłonioną urostomię.', `Mama ma wyłonioną ${H}.`],
    ['Pacjentka wymaga tlenoterapii domowej.', `Pacjentka ${H}.`],
    ['Pani Anna Nowak jest osobą leżącą... od trzech lat.', `Pani ${N} jest ${H}... od trzech lat.`],
  ]);
});

test('Seria 3: stan funkcjonalny tylko przy człowieku i ze zdrowiem: rzecz, małe dziecko, sprzęt innego rodzaju, inna sprawa, zdanie ogólne i skala zostają', () => {
  const noHealth = (texts: string[]): void => {
    for (const t of texts) expect(redactPII(t).redacted, t).not.toContain('[DANE O ZDROWIU]');
  };
  noHealth([
    // podmiot nie jest człowiekiem
    'Zabytek wymaga stałej opieki i nadzoru.',
    'Zabytkowy park wymaga stałej opieki.',
    'Kościół wymaga stałej opieki i nadzoru.',
    'Ogród wymaga stałej opieki ogrodnika.',
    'Pies wymaga stałej opieki weterynaryjnej.',
    'Projekt wymaga stałej opieki merytorycznej koordynatora.',
    'Strona internetowa wymaga stałej opieki administratora.',
    'Mieszkanie wymaga stałej pomocy przy utrzymaniu czystości.',
    'Stanowisko wymaga stałej pomocy innych pracowników przy rozładunku.',
    'Stowarzyszenie nie jest w stanie samodzielnie funkcjonować bez wolontariuszy.',
    'Rodzina wymaga stałej pomocy asystenta rodziny.',
    // opieka z wieku dziecka, z nieznajomości języka, przy remoncie, nad dziećmi
    'Małoletni syn wymaga stałej opieki matki, dlatego Pani Anna Nowak nie podjęła pracy.',
    'Dziecko w wieku 2 lat wymaga stałej opieki.',
    'Córka (3 lata) wymaga całodobowej opieki, żłobek nie ma miejsc.',
    'Pan Jan Nowak wymaga stałej pomocy w sprawach urzędowych, bo nie zna języka polskiego.',
    'Pani Anna Nowak potrzebuje stałej opieki nad dziećmi w czasie pracy zmianowej.',
    'Pani Anna Nowak potrzebuje stałej pomocy w opiece nad trójką dzieci.',
    'Pan Jan Kowalski wymaga stałej pomocy w prowadzeniu gospodarstwa domowego po wyjeździe żony.',
    'Wnioskodawca wymaga pomocy osób trzecich przy remoncie mieszkania.',
    'Pan Jan Kowalski potrzebuje pomocy innych osób przy przeprowadzce.',
    'Pani Anna Nowak wymaga pomocy przy kąpieli dzieci, bo mąż pracuje za granicą.',
    'Pani Anna Nowak wymaga pomocy przy myciu okien.',
    'Stażystka jest niesamodzielna i wymaga stałej pomocy innych osób przy obsłudze klienta.',
    // zdanie ogólne, definicja, procedura, warunek, pytanie
    'Osoba niesamodzielna to osoba, która z powodu stanu zdrowia wymaga stałej pomocy w czynnościach dnia codziennego.',
    'Lekarz orzecznik ocenia, czy badany wymaga stałej lub długotrwałej opieki i pomocy innej osoby.',
    'Pierwszeństwo ma kandydat, który wymaga stałej opieki i pomocy osób trzecich.',
    'Wniosek może złożyć opiekun osoby, która jest leżąca i wymaga całodobowej opieki.',
    'Gdy podopieczny wymaga karmienia przez PEG, opiekun przechodzi szkolenie.',
    'Nauczycielka jest niedosłysząca? Nie wiem, pytam tylko o procedurę.',
    // sprzęt innego rodzaju
    'Pan Jan Nowak porusza się na wózku golfowym po terenie ośrodka.',
    'Pan Jan Nowak porusza się na wózku akumulatorowym w hali.',
    'Pan Jan Nowak jeździ na wózku ręcznym w magazynie.',
    'Babcia chodzi z laską trekkingową po górach.',
    'Ksiądz chodzi z laską pasterską w procesji.',
    'Ratownik chodzi z kulami ratunkowymi po plaży.',
    'Pan Jan Nowak chodzi z kulami do kręgielni w każdy czwartek.',
    'Pani Anna Nowak porusza się na wózku elektrycznym marki Kaabo.',
    'Pan Jan Nowak porusza się z pomocą drugiej osoby w trudnym terenie podczas szkolenia survivalowego.',
    // niesamodzielność w innej dziedzinie, norma rozwojowa, cel i czas
    'Pan Jan Nowak jest osobą niesamodzielną finansowo.',
    'Pani Anna Nowak jest osobą niesamodzielną mieszkaniowo, mieszka u rodziców.',
    'Pracownik jest całkowicie niesamodzielny w obsłudze programu Płatnik.',
    'Dziecko nie chodzi samodzielnie, bo ma dopiero 10 miesięcy.',
    'Pan Jan Nowak nie wstaje z łóżka przed dziesiątą, bo pracuje na nocną zmianę.',
    'Pan Jan Kowalski nie mówi i nie chodzi na zebrania wspólnoty.',
    'Pracownik nie mówi i nie chodzi na zebrania.',
    'Pan Jan Nowak nie mówi, nie chodzi na zebrania i nie odbiera telefonów.',
    'Świadek nie widzi i nie słyszy niczego z balkonu.',
    'Dziecko nie potrafi samodzielnie chodzić do szkoły, bo droga jest niebezpieczna.',
    // grupa w celowniku, skala oceny
    'Pani Anna Nowak jest wolontariuszką i pomaga osobom niewidomym w zakupach.',
    'Pomagamy osobom niewidomym i słabowidzącym w dotarciu do urzędu.',
    '| Lp. | Kategoria | Punkty |\n| 1 | osoba leżąca | 0 |\n| 2 | porusza się przy balkoniku | 1 |',
    'Komisja ocenia samodzielność: osoba leżąca – 0 pkt, osoba chodząca – 2 pkt.',
  ]);
});

test('Seria 3: stan funkcjonalny ze sprzętem, opieką i łańcuchem „nie …” na długim powtórzeniu ma koszt liniowy', () => {
  for (const unit of ['Pan Nowak porusza się z trudem, po domu bardzo wolno przy ', 'Matka nie mówi, nie chodzi, nie siedzi, ', 'wymaga stałej i długotrwałej opieki lub pomocy innej osoby przy myciu, ubieraniu i ']) {
    const [a, b] = bestTimes(timeRedact, unit.repeat(1000), unit.repeat(4000), (x, y) => y < Math.max(x * 8, 400), 1);
    expect(b).toBeLessThan(Math.max(a * 8, 400));
  }
}, LIMIT_TESTU_CZASU);

test('Seria 3: sprzęt i zabieg przy posiadaczu albo pacjencie znikają, a ten sam sprzęt jako towar, dostawa i przedmiot pracy zostaje', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // nietrzymanie moczu przy osobie to objaw (od 2026-11-30, słownik objawów serii 4)
    ['Pani Genowefa Lis nosi pieluchomajtki z powodu nietrzymania moczu.', `Pani ${N} nosi ${H} z powodu ${H}.`],
    ['Wnioskodawczyni stosuje tlenoterapię domową.', `Wnioskodawczyni stosuje ${H}.`],
    ['Pan Jan Nowak ma założony cewnik.', `Pan ${N} ma założony ${H}.`],
    ['Pani Anna Nowak korzysta z worków stomijnych.', `Pani ${N} korzysta z ${H}.`],
    ['Pacjentka jest na tlenoterapii domowej.', `Pacjentka jest na ${H}.`],
  ]);
  const noHealth = (texts: string[]): void => {
    for (const t of texts) expect(redactPII(t).redacted, t).not.toContain('[DANE O ZDROWIU]');
  };
  noHealth([
    'Osoba do kontaktu: Anna Nowak. Przedmiot zamówienia: worki stomijne i cewniki urologiczne.',
    'Pani Nowak odpowiada za zakup pieluchomajtek dla mieszkańców.',
    'Pan Jan Kowalski z firmy MedPol dostarczył 200 cewników i pieluchomajtki do magazynu.',
    'Pani Nowak, magazynierka, przyjęła dostawę cewników i worków stomijnych.',
    'Pielęgniarka Anna Nowak wymienia cewniki mieszkańcom zgodnie z harmonogramem.',
    'Opiekunka środowiskowa Anna Nowak wykonuje czynności przy osobach leżących, w tym zmianę pieluchomajtek.',
    'Pan Kowalski przekazał tlenoterapię domową do rozliczenia z NFZ.',
    'Pacjentka cewnika nie miała; pielęgniarka przyniosła cewnik do gabinetu zabiegowego.',
    'Pani Nowak ma zamówić cewnik dla oddziału.',
    'Kierownik Jan Nowak zatwierdził przetarg na pieluchomajtki i worki stomijne.',
  ]);
});

test('Seria 3: niemożność samoobsługi z dopełnieniem spoza domu i „poruszanie się po” miejscu bez sygnału zdrowia zostają, a przestrzeń domowa i przyczyna medyczna dalej znikają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Matka nie jest w stanie samodzielnie poruszać się po mieszkaniu.', `Matka ${H} po mieszkaniu.`],
    ['Ojciec nie może samodzielnie wstać z łóżka.', `Ojciec ${H} z łóżka.`],
    ['Po udarze ojciec nie jest w stanie samodzielnie chodzić po schodach.', `Po udarze ojciec ${H} po schodach.`],
    ['Pani Anna Nowak nie jest w stanie samodzielnie funkcjonować bez pomocy osób trzecich.', `Pani ${N} ${H} bez pomocy osób trzecich.`],
    ['Pan Jan Kowalski nie porusza się samodzielnie po mieszkaniu.', `Pan ${N} ${H} po mieszkaniu.`],
  ]);
  const noHealth = (texts: string[]): void => {
    for (const t of texts) expect(redactPII(t).redacted, t).not.toContain('[DANE O ZDROWIU]');
  };
  noHealth([
    'Uczeń nie potrafi samodzielnie funkcjonować w grupie rówieśniczej, często wchodzi w konflikty.',
    'Stażysta nie potrafi samodzielnie funkcjonować w zespole.',
    'Pracownik nie może samodzielnie funkcjonować w systemie SAP bez szkolenia.',
    'Chłopiec nie jest w stanie samodzielnie siedzieć w ławce przez całą lekcję, wierci się.',
    'Pan Kowalski nie jest w stanie samodzielnie wstać rano bez budzika.',
    'Pan Kowalski nie jest w stanie samodzielnie wstać o piątej na pociąg.',
    'Pani Nowak nie może samodzielnie wstać z pracy przed 16:00.',
    'Uczennica nie potrafi samodzielnie się ubrać po lekcji WF, bo się spieszy.',
    'Pan Kowalski nie potrafi samodzielnie wstać bez budzika.',
    'Pani Nowak wymaga pomocy w poruszaniu się po systemie e-PUAP.',
    'Pani Nowak potrzebuje pomocy w poruszaniu się po nowym budynku urzędu.',
    'Pan Kowalski nie porusza się samodzielnie po Warszawie, bo nie zna miasta.',
    'Pan Kowalski nie chodzi samodzielnie po mieście, gubi się w komunikacji.',
  ]);
});

test('Seria 3: niepełnosprawność krewnego i osoby bez stopnia oraz symbol przyczyny z orzeczenia znikają, a przepis, statystyka, tytuł i kod spoza orzeczenia zostają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Pani Teresa Bugla samotnie wychowuje syna z niepełnosprawnością (MPD).', `Pani ${N} samotnie wychowuje syna ${H}.`],
    ['Syn wnioskodawczyni jest niepełnosprawny od urodzenia.', `Syn wnioskodawczyni jest ${H} od urodzenia.`],
    ['Mąż jest niepełnosprawny ruchowo, a córka uczęszcza do przedszkola.', `Mąż jest ${H}, a córka uczęszcza do przedszkola.`],
    ['Wnuk jest dzieckiem niepełnosprawnym.', `Wnuk jest ${H}.`],
    ['Mąż Pani Ewy Lis, niepełnosprawny ruchowo, nie pracuje.', `Mąż Pani ${N}, ${H}, nie pracuje.`],
    ['Pani Zofia Wrona została zakwalifikowana do umiarkowanego stopnia niepełnosprawności.', `Pani ${N} została zakwalifikowana do ${H}.`],
    ['4. Orzeczenie o umiarkowanym stopniu niepełnosprawności, symbol przyczyny 10-N, wydano 23 września 2026 r.', `4. Orzeczenie o ${H}, wydano 23 września 2026 r.`],
    ['Imię i nazwisko: Zofia Dudek\nSymbol przyczyny niepełnosprawności: 12-C – całościowe zaburzenia rozwojowe', `Imię i nazwisko: ${N}\nSymbol przyczyny niepełnosprawności: ${H}`],
  ]);
  keep([
    'Powiatowy Zespół do Spraw Orzekania o Niepełnosprawności wydaje orzeczenia o stopniu niepełnosprawności.',
    'Symbol przyczyny niepełnosprawności 05-R oznacza upośledzenie narządu ruchu.',
    'W 2025 r. wydano 412 orzeczeń o umiarkowanym stopniu niepełnosprawności, w tym 37 z symbolem 02-P.',
    'Poradnik dla rodziców: niepełnosprawność dziecka a świadczenia rodzinne.',
    'Dziecko z niepełnosprawnością ma prawo do bezpłatnego transportu do szkoły.',
    'Sala 05-R jest zamknięta, a element 06-E leży w magazynie.',
    'Świadczenie pielęgnacyjne przysługuje, jeżeli orzeczenie zawiera wskazanie konieczności stałej lub długotrwałej opieki lub pomocy innej osoby.',
  ]);
});

test('Seria 3: niepełnosprawność przed krewnym znika tylko przy osobie w zdaniu poza samym krewnym, a kryterium, przepis, program, tytuł i przydawka po łączniku zostają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['Pani Anna Nowak opiekuje się niepełnosprawną matką.', `Pani ${N} opiekuje się ${H} matką.`],
    ['Wnioskodawczyni sprawuje opiekę nad niepełnosprawnym synem.', `Wnioskodawczyni sprawuje opiekę nad ${H} synem.`],
    ['Jej niepełnosprawny syn uczęszcza do szkoły specjalnej.', `Jej ${H} syn uczęszcza do szkoły specjalnej.`],
    ['Opiekuję się niepełnosprawnym mężem od 2019 r.', `Opiekuję się ${H} mężem od 2019 r.`],
    ['Matka opiekuje się niepełnosprawnym synem.', `Matka opiekuje się ${H} synem.`],
    ['Ze względu na niepełnosprawność dziecka i wielodzietność stypendium ustalono w kwocie wyższej.', `Ze względu na ${H} dziecka i wielodzietność stypendium ustalono w kwocie wyższej.`],
    ['Przyznano zasiłek z uwagi na niepełnosprawność syna.', `Przyznano zasiłek z uwagi na ${H} syna.`],
    ['Mam niepełnosprawne dziecko i nie mogę pracować.', `Mam ${H} dziecko i nie mogę pracować.`],
  ]);
  keep([
    'Kryterium: wychowywanie niepełnosprawnego dziecka – 10 punktów.',
    'Przetarg: dowóz niepełnosprawnego dziecka do Specjalnego Ośrodka Szkolno-Wychowawczego w roku szkolnym 2026/2027.',
    'Asystent rodziny pomaga rodzicom niepełnosprawnego dziecka w załatwianiu spraw urzędowych.',
    'Matka niepełnosprawnego dziecka nie musi rezygnować z pracy – wyrok Trybunału Konstytucyjnego.',
    'Konferencja „Niepełnosprawny syn, niepełnosprawna córka – rodzina w kryzysie” odbędzie się 12 maja.',
    'Niepełnosprawność dziecka nie wyklucza przyjęcia do żłobka gminnego.',
    'Kryteria rekrutacji: niepełnosprawność dziecka, niepełnosprawność rodzica, samotne wychowywanie.',
    'Pomiędzy rodzeństwem niepełnosprawność syna wpływa na organizację życia rodzinnego – tak piszą autorzy poradnika.',
    'Beneficjentem projektu jest niepełnosprawny mieszkaniec gminy w wieku 18–64 lata.',
    'W klasie jest niepełnosprawne dziecko, dlatego zatrudniono nauczyciela wspomagającego.',
    'Pierwszeństwo w przyjęciu do przedszkola ma niepełnosprawne dziecko oraz dziecko z rodziny wielodzietnej.',
    'W polu 12 wpisz, czy dziecko jest niepełnosprawne (tak/nie).',
    'Zasiłek pielęgnacyjny dla niepełnosprawnego dziecka wynosi 215,84 zł miesięcznie.',
    'Urlop wychowawczy z powodu niepełnosprawności dziecka wydłuża się do 36 miesięcy.',
    'Rozdział 3. Niepełnosprawne dziecko w systemie oświaty',
    'Film „Mój niepełnosprawny brat” zdobył nagrodę na festiwalu w Gdyni.',
    'Stowarzyszenie prowadzi grupę wsparcia dla osób opiekujących się niepełnosprawną matką lub ojcem.',
    'Pomoc kierujemy do rodzin, w których wychowuje się niepełnosprawne dziecko.',
    'Jak rozmawiać z niepełnosprawnym synem o dorosłości – spotkanie w poradni.',
    'Pani Dyrektor, uprzejmie informuję, że niepełnosprawność dziecka nie jest przeszkodą w rekrutacji.',
    'Świadczenie otrzymuje matka lub ojciec niepełnosprawnego dziecka.',
    'Na stronie urzędu opublikowano poradnik o niepełnosprawnym dziecku w przedszkolu.',
    'Dziecko jest niepełnosprawne, jeśli posiada orzeczenie.',
  ]);
  // osoba w sąsiednim zdaniu notatki nie robi z opisu programu faktu o niej
  expect(
    redactPII('Pani Maria Wiśniewska zgłosiła się w sprawie opieki wytchnieniowej. Program jest przeznaczony dla osób opiekujących się niepełnosprawnym dzieckiem lub dorosłym.').redacted,
  ).toBe(`Pani ${N} zgłosiła się w sprawie opieki wytchnieniowej. Program jest przeznaczony dla osób opiekujących się niepełnosprawnym dzieckiem lub dorosłym.`);
});

test('Seria 3: osoba w przypadku zależnym („U Zosi”, „Krystyny Pawlik, która”, „Kacprowi przyznano”) kotwiczy dane o zdrowiu, a patron, adres, instytucja, autor polecenia, temat zajęć i przepis zostają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    ['U Zosi stwierdzono padaczkę.', `U Zosi stwierdzono ${H}.`],
    ['U Kacpra stwierdzono astmę oskrzelową.', `U Kacpra stwierdzono ${H}.`],
    ['U Anny Nowak stwierdzono cukrzycę typu 2.', `U ${N} stwierdzono ${H}.`],
    ['Dotyczy Anny Nowak, u której stwierdzono cukrzycę typu 2.', `Dotyczy ${N}, u której stwierdzono ${H}.`],
    ['Wniesiono o raty ze względu na sytuację materialną Krystyny Pawlik, która utrzymuje się z renty z tytułu niezdolności do pracy.', `Wniesiono o raty ze względu na sytuację materialną ${N}, która utrzymuje się z ${H}.`],
    ['Wskazał, że strona wiozła matkę, Grażynę Szczepaniak, która uskarżała się na silny ból w klatce piersiowej.', `Wskazał, że strona wiozła matkę, ${N}, która uskarżała się na ${H}.`],
    ['Wnioskodawczyni opiekuje się Marią Nowak, która porusza się na wózku inwalidzkim.', `Wnioskodawczyni opiekuje się ${N}, która ${H}.`],
    ['Dotyczy Haliny Nowak, która jest osobą leżącą.', `Dotyczy ${N}, która jest ${H}.`],
    ['Zosi wystawiono zwolnienie lekarskie do 15 marca.', `Zosi wystawiono ${H}.`],
    ['Kacprowi przyznano rentę z tytułu niezdolności do pracy.', `Kacprowi przyznano ${H}.`],
    ['Orzeczenie o niepełnosprawności Kacpra wydano w 2025 r.', `${H} Kacpra wydano w 2025 r.`],
    ['Zwolnienie lekarskie Jana Kowalskiego obejmuje 14 dni.', `${H} ${N} obejmuje 14 dni.`],
    ['Mój mąż ma astmę i po każdym takim wieczorze się dusi, w lutym trafił przez to do szpitala.', `Mój mąż ma ${H} i po każdym takim wieczorze się dusi, w lutym trafił przez to ${H}.`],
    ['Matka uskarżała się na silne bóle głowy.', `Matka uskarżała się na ${H}.`],
    // natężenie objawu nie jest wyrazem medycznym po masce: „z silnym wsparciem” zostaje
    ['Pani Kowalska trafiła do szpitala z silnym wsparciem rodziny.', `Pani ${N} trafiła ${H} z silnym wsparciem rodziny.`],
    ['Córka chodzi na zajęcia terapeutyczne z powodu ADHD.', `Córka chodzi na zajęcia terapeutyczne z powodu ${H}.`],
    // autor polecenia i osoba z funkcją nie są pacjentem
    ['Zgodnie z decyzją Anny Nowak zasiłek chorobowy wypłaca pracodawca.', `Zgodnie z decyzją ${N} zasiłek chorobowy wypłaca pracodawca.`],
    ['Grupę wsparcia dla osób po udarze prowadzi Anna Nowak, psycholog.', `Grupę wsparcia dla osób po udarze prowadzi ${N}, psycholog.`],
    ['Pacjent ma wizytę u dr Anny Nowak w poradni kardiologicznej.', `Pacjent ma wizytę u dr ${N} w poradni kardiologicznej.`],
  ]);
  keep([
    'W ramach programu Fundacji Anny Dymnej prowadzona jest rehabilitacja ruchowa.',
    'Szkoła Podstawowa im. Marii Konopnickiej prowadzi zajęcia dla uczniów z cukrzycą.',
    'Szpital Jana Pawła II przyjmuje pacjentów z udarem.',
    'Na oddziale szpitala św. Józefa leczy się pacjentów z udarem.',
    'Zgodnie z wytycznymi Kasi zwolnienie lekarskie należy dostarczyć w ciągu 7 dni.',
    'Jeżeli u Zosi wystąpi gorączka, należy wezwać lekarza.',
    'Jeżeli u Kacpra pojawią się drgawki, należy podać lek i wezwać pogotowie.',
    'Uczeń, u którego stwierdzono dysleksję, może pisać egzamin dłużej.',
    'Osoba, która choruje na cukrzycę, może złożyć wniosek o kartę parkingową.',
    'U Kasi stwierdzono brak zaległości.',
    'U Marka stwierdzono uchybienia w rozliczeniu.',
    'Na zebraniu u Jana omówiono program profilaktyki chorób nowotworowych.',
    'Zajęcia o cukrzycy w klasie Zosi prowadziła pielęgniarka.',
    'Zosi przyznano stypendium za wyniki w nauce.',
    'Kacprowi wręczono dyplom za udział w konkursie o zdrowiu.',
    'Na prośbę Zosi wychowawczyni zmieniła miejsce w ławce.',
    'Do Zosi dzwoniła pielęgniarka z przychodni w sprawie szczepienia.',
    'Raport o leczeniu uzależnień przygotował zespół pod kierunkiem Piotra.',
  ]);
  // ponowna redakcja wyniku nie zakrywa niczego więcej (kotwicą jest imię, a nie maska osoby)
  for (const t of ['Wnioskodawczyni opiekuje się Marią Nowak, która porusza się na wózku inwalidzkim.', 'U Anny Nowak stwierdzono cukrzycę typu 2.']) {
    const once = redactPII(t).redacted;
    expect(redactPII(once).redacted, t).toBe(once);
  }
});

test('Seria 3: patron po „im.” i „ul.”, instytucja, gmina i autor dzieła w dopełniaczu nie kotwiczą danych o zdrowiu, a osoba przed czasownikiem bezosobowym tak', () => {
  const H = '[DANE O ZDROWIU]';
  keep([
    // patron po skrócie: zdanie dzieli się na „im.”, więc para stoi na początku tekstu
    'Centrum Rehabilitacji im. Ireny Sendlerowej przyjmuje osoby po udarze.',
    'Dom Pomocy Społecznej im. Jana Kochanowskiego przyjmuje osoby po udarze.',
    'Hospicjum im. Marii Curie-Skłodowskiej przyjmuje osoby z chorobą nowotworową.',
    'Hospicjum przy ul. Heleny Modrzejewskiej przyjmuje osoby po udarze.',
    'Szpital im. Ludwika Rydygiera leczy pacjentów po zawale.',
    'Oddział Szpitala im. Mikołaja Kopernika przyjmuje pacjentów z chorobą nowotworową.',
    'Oddział onkologii Centrum Onkologii im. Marii Skłodowskiej-Curie przyjmuje pacjentów z chorobą nowotworową.',
    // nazwa miejscowości z imienia i zdanie o grupie
    'Mieszkańcy gminy Kazimierza Wielka mogą skorzystać z bezpłatnych badań w kierunku cukrzycy.',
    'Mieszkańcy powiatu Kazimierza Wielka chorujący na cukrzycę mogą zgłosić się na badania.',
    'Liceum Stefana Żeromskiego prowadzi zajęcia dla uczniów z cukrzycą.',
  ]);
  masked([
    // patron bez „im.” po rzeczowniku instytucji: nazwa zakryta jak dotąd, zdrowie grupy jawne
    ['Pacjenci szpitala Jana Bożego z depresją mogą korzystać z terapii grupowej.', `Pacjenci szpitala ${N} z depresją mogą korzystać z terapii grupowej.`],
    ['Uczniowie szkoły Marii Konopnickiej z orzeczeniem o niepełnosprawności mogą korzystać z dowozu.', `Uczniowie szkoły ${N} z orzeczeniem o niepełnosprawności mogą korzystać z dowozu.`],
    ['Stowarzyszenie Anny Nowak pomaga osobom po udarze.', `Stowarzyszenie ${N} pomaga osobom po udarze.`],
    // autor dzieła, też z tytułem przed imieniem
    ['Książka Jolanty Wiśniewskiej o życiu z cukrzycą typu 1 trafiła do szkolnej biblioteki.', `Książka ${N} o życiu z cukrzycą typu 1 trafiła do szkolnej biblioteki.`],
    ['Film Agnieszki Holland o depresji obejrzeli uczniowie klasy 8.', `Film ${N} o depresji obejrzeli uczniowie klasy 8.`],
    ['Reportaż Ewy Nowak o osobach z chorobą Alzheimera zdobył nagrodę.', `Reportaż ${N} o osobach z chorobą Alzheimera zdobył nagrodę.`],
    ['Wykład dr. Jana Kowalskiego o chorobie Alzheimera odbędzie się w czwartek.', `Wykład dr. ${N} o chorobie Alzheimera odbędzie się w czwartek.`],
    ['Artykuł prof. Marii Zielińskiej o leczeniu astmy ukazał się w czasopiśmie.', `Artykuł prof. ${N} o leczeniu astmy ukazał się w czasopiśmie.`],
    // osoba na początku zdania przed czasownikiem bezosobowym i w domu z wywiadu
    ['Grażynie Nowak przyznano zasiłek pielęgnacyjny z powodu znacznego stopnia niepełnosprawności.', `${N} przyznano zasiłek pielęgnacyjny z powodu ${H}.`],
    ['Wywiad przeprowadzono w domu Krystyny Pawlik, która jest osobą leżącą.', `Wywiad przeprowadzono w domu ${N}, która jest ${H}.`],
  ]);
});

test('Seria 3: imię przed „o” z tematem to autor lub rozmówca, a lokal „u Basi”, tytuł akcji w cudzysłowie i temat rozprawy nie kotwiczą danych o zdrowiu', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // „o” z miejscownikiem po imieniu: temat dzieła lub rozmowy, osoba zakryta, choroba jawna
    ['Wywiad z Anną Nowak o depresji ukazał się w gazecie.', `Wywiad z ${N} o depresji ukazał się w gazecie.`],
    ['Rozmowa z Janem Kowalskim o depresji ukazała się w lokalnej gazecie.', `Rozmowa z ${N} o depresji ukazała się w lokalnej gazecie.`],
    ['Monografia Jana Kowalskiego o chorobie afektywnej dwubiegunowej trafiła do biblioteki poradni.', `Monografia ${N} o chorobie afektywnej dwubiegunowej trafiła do biblioteki poradni.`],
    ['Opracowanie Anny Nowak o leczeniu cukrzycy przekazano radnym.', `Opracowanie ${N} o leczeniu cukrzycy przekazano radnym.`],
    ['Wspomnienia Jana Kowalskiego o chorobie Alzheimera czytamy na lekcji polskiego.', `Wspomnienia ${N} o chorobie Alzheimera czytamy na lekcji polskiego.`],
    ['Biografia Marii Kowalskiej o życiu ze stwardnieniem rozsianym trafiła do księgarni.', `Biografia ${N} o życiu ze stwardnieniem rozsianym trafiła do księgarni.`],
    ['Zaproszenie na spotkanie z Anną Nowak o życiu z cukrzycą.', `Zaproszenie na spotkanie z ${N} o życiu z cukrzycą.`],
    ['Webinar z Anną Nowak o autyzmie odbędzie się w piątek.', `Webinar z ${N} o autyzmie odbędzie się w piątek.`],
    ['Opinia Anny Nowak o leczeniu depresji została przyjęta.', `Opinia ${N} o leczeniu depresji została przyjęta.`],
    // temat rozprawy, pracy i badań przy osobie w celowniku
    ['Katarzynie Lis nadano stopień doktora za rozprawę o leczeniu cukrzycy.', `${N} nadano stopień doktora za rozprawę o leczeniu cukrzycy.`],
    ['Dr. Annie Nowak przyznano grant na badania nad cukrzycą.', `Dr. ${N} przyznano grant na badania nad cukrzycą.`],
    ['Pani Lis napisała artykuł o leczeniu cukrzycy.', `Pani ${N} napisała artykuł o leczeniu cukrzycy.`],
    // „o” z biernikiem to prośba, a zaimek przy temacie wskazuje osobę: dane o zdrowiu dalej zakryte
    ['Wniosek Krystyny Pawlik o zasiłek pielęgnacyjny z powodu choroby Parkinsona wpłynął w marcu.', `Wniosek ${N} o zasiłek pielęgnacyjny z powodu ${H} wpłynął w marcu.`],
    ['Rozmawiano z Krystyną Pawlik o jej chorobie Parkinsona.', `Rozmawiano z ${N} o jej ${H}.`],
    ['Pani Lis jest w trakcie leczenia cukrzycy.', `Pani ${N} jest w trakcie leczenia ${H}.`],
  ]);
  keep([
    'Spotkanie z Zosią o cukrzycy w szkole.',
    'Pensjonat u Basi przyjmuje kuracjuszy po zawale serca.',
    'Bar u Józka zatrudnia osoby po udarze.',
    'Gospoda U Kasi przyjmuje gości po udarze.',
    'Kawiarnia u Zosi zatrudnia osoby z niepełnosprawnością intelektualną.',
    'Akcja „Pomóż Zuzi” zbiera środki dla dzieci z chorobą nowotworową.',
    'Zbiórka "Dla Kacpra" zbiera na leczenie dzieci z autyzmem.',
    'Program „Uśmiech Hani” wspiera dzieci z cukrzycą.',
  ]);
  masked([
    // osoba poza tytułem i „u” po czynności lub na początku zdania dalej kotwiczą
    ['Kacprowi rozpoznano białaczkę, trwa zbiórka „Pomóż Kacprowi”.', `Kacprowi rozpoznano ${H}, trwa zbiórka „Pomóż Kacprowi”.`],
    ['Podczas wizyty u Zosi stwierdzono cukrzycę.', `Podczas wizyty u Zosi stwierdzono ${H}.`],
    ['U Zosi stwierdzono cukrzycę.', `U Zosi stwierdzono ${H}.`],
  ]);
});
test('Seria 3: ślad leczenia bez nazwy choroby, fraza rozbita wtrąceniem i schorzenie po budowie słowa znikają, a likwidacja, rehabilitacja zawodowa i studia z fizjoterapii zostają', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // ślad leczenia przy osobie: trwające leczenie, cykle, rehabilitacja, kontrole, opieka, rytm zabiegów
    ['Wnioskodawczyni jest w trakcie leczenia i nie może podjąć pracy.', `Wnioskodawczyni jest w trakcie ${H} i nie może podjąć pracy.`],
    ['Mąż wnioskodawczyni jest po trzech cyklach chemioterapii.', `Mąż wnioskodawczyni jest po ${H}.`],
    ['Syn korzysta z rehabilitacji domowej dwa razy w tygodniu.', `Syn korzysta z ${H} dwa razy w tygodniu.`],
    ['Córka od września jest rehabilitowana pięć razy w tygodniu.', `Córka od września jest ${H}.`],
    ['Wnioskodawczyni była hospitalizowana od 3 do 12 marca 2026 r.', `Wnioskodawczyni była ${H}.`],
    ['Mówiła, że jest po chemii i nie da rady przychodzić.', `Mówiła, że jest ${H} i nie da rady przychodzić.`],
    ['Zgłaszająca poinformowała, że jest dwa tygodnie po operacji wszczepienia bypassów.', `Zgłaszająca poinformowała, że jest dwa tygodnie ${H}.`],
    ['Pan Kowalski pozostaje pod opieką pielęgniarki środowiskowej.', `Pan ${N} pozostaje ${H}.`],
    ['Podopieczna jeździ na kontrole w poradni diabetologicznej.', `Podopieczna jeździ na kontrole w ${H}.`],
    ['Wyjaśniłam, że choruję na cukrzycę i samochód jest mi potrzebny do dojazdów na rehabilitację.', `Wyjaśniłam, że choruję na ${H} i samochód jest mi potrzebny do dojazdów na ${H}.`],
    ['Pani Halina korzysta z hipoterapii.', `Pani ${N} korzysta z ${H}.`],
    ['Matka nie może przyjść, ponieważ od sierpnia przebywa w sanatorium po endoprotezoplastyce stawu biodrowego.', `Matka nie może przyjść, ponieważ od sierpnia przebywa ${H}.`],
    // wtrącenie między kotwicą a frazą: wtrącenie zostaje jawne
    ['Pani Anna Lis była leczona — według zaświadczenia z 3 marca — onkologicznie.', `Pani ${N} była ${H} — według zaświadczenia z 3 marca — ${H}.`],
    ['U syna rozpoznano, według opinii poradni z 3 marca, autyzm dziecięcy.', `U syna rozpoznano, według opinii poradni z 3 marca, ${H}.`],
    // schorzenie po budowie słowa i konstrukcji: -plegia, -emia, -ektomia, porażenie, niewydolność, wyliczenie po przecinku
    ['U pana Jana stwierdzono tetraplegię po urazie rdzenia kręgowego.', `U pana ${N} stwierdzono ${H} po ${H}.`],
    ['U dziecka rozpoznano hiperglikemię i nawracające hipoglikemie.', `U dziecka rozpoznano ${H} i ${H}.`],
    ['Wnioskodawca jest po laryngektomii.', `Wnioskodawca jest ${H}.`],
    ['Lena ma mózgowe porażenie dziecięce.', `Lena ma ${H}.`],
    ['Pani Maria ma porażenie nerwu twarzowego.', `Pani ${N} ma ${H}.`],
    ['Pan Nowak ma przewlekłą niewydolność krążenia.', `Pan ${N} ma ${H}.`],
    ['Syn jest po urazie głowy.', `Syn jest po ${H}.`],
    ['U chłopca stwierdzono niepełnosprawność wieloraką, obniżone napięcie mięśniowe w obrębie obręczy barkowej.', `U chłopca ${H} wieloraką, ${H}.`],
    ['Rozpoznano cukrzycę, nadciśnienie, ale nie zalecono leczenia.', `Rozpoznano ${H}, ${H}, ale nie zalecono leczenia.`],
  ]);
  keep([
    'Spółka jest w trakcie likwidacji.',
    'Budynek jest w trakcie remontu.',
    'Most jest po trzech cyklach badań.',
    'Gmina prowadzi rehabilitację domową w ramach programu.',
    'Turnus rehabilitacyjny dofinansowuje PCPR na wniosek.',
    'Przepisy o leczeniu uzdrowiskowym zmieniono w 2024 r.',
    'Zespół Szkół nr 2 w Puławach organizuje rekrutację.',
    'Terapia zajęciowa w Warsztacie Terapii Zajęciowej odbywa się codziennie.',
    'W raporcie wskazano niewydolność systemu ochrony zdrowia.',
    'Uczeń czyta prozę polską na lekcji.',
    'Anatomia jest przedmiotem na pierwszym roku.',
    'W szkole odbyła się lekcja o autotomii jaszczurek i dychotomii.',
    'Oddział Chirurgii Ogólnej mieści się na II piętrze.',
    'Artykuł 18 ustawy o rehabilitacji zawodowej osób niepełnosprawnych.',
    'Akademia Medyczna im. Piotra Nowaka ogłasza nabór.',
    'Rozpoznano, że wniosek jest zasadny.',
  ]);
  masked([
    // osoba obok: dalej jawne, gdy to nie leczenie
    ['Pani Anna Lis jest w trakcie rehabilitacji zawodowej w PCPR.', `Pani ${N} jest w trakcie rehabilitacji zawodowej w PCPR.`],
    ['Jan Nowak ukończył studia z fizjoterapii w 2010 r.', `${N} ukończył studia z fizjoterapii w 2010 r.`],
    ['Anna Kowalska zapytała o kolejki do fizjoterapii w powiecie.', `${N} zapytała o kolejki do fizjoterapii w powiecie.`],
    ['Pan Nowak zwrócił uwagę na zaburzenia krążenia informacji w urzędzie.', `Pan ${N} zwrócił uwagę na zaburzenia krążenia informacji w urzędzie.`],
    ['Rodzina wykazuje niewydolność wychowawczą, a Pan Jan Nowak jest bezrobotny.', `Rodzina wykazuje niewydolność wychowawczą, a Pan ${N} jest bezrobotny.`],
    ['Pani Ewa Nowak, absolwentka akademii medycznej, otrzymała premię.', `Pani ${N}, absolwentka akademii medycznej, otrzymała premię.`],
    ['Pan Jan Nowak uczy anatomii i prowadzi zajęcia z mikroskopii.', `Pan ${N} uczy anatomii i prowadzi zajęcia z mikroskopii.`],
    ['Pani Anna Lis prowadzi socjoterapię dla młodzieży.', `Pani ${N} prowadzi socjoterapię dla młodzieży.`],
    ['Pan Kowalski jest dwa tygodnie po urlopie.', `Pan ${N} jest dwa tygodnie po urlopie.`],
    ['Pan Jan Nowak przeprowadził kontrolę w przychodni rodzinnej.', `Pan ${N} przeprowadził kontrolę w przychodni rodzinnej.`],
    ['Stwierdzono, że Pan Jan Nowak, uczeń, nie stawił się.', `Stwierdzono, że Pan ${N}, uczeń, nie stawił się.`],
  ]);
});
test('Seria 3: diagnostyka i rehabilitacja w toku tylko z dopowiedzeniem medycznym i przy osobie, a terapia jako zawód, kurs i placówka oraz ziemia zostają jawne', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // ślad leczenia przy osobie z dopowiedzeniem medycznym
    ['Syn jest w trakcie rehabilitacji neurologicznej.', `Syn jest w trakcie ${H}.`],
    ['Ojciec jest w trakcie diagnostyki kardiologicznej.', `Ojciec jest w trakcie ${H}.`],
    ['Syn jest w trakcie rehabilitacji w szpitalu w Busku.', `Syn jest w trakcie ${H} w Busku.`],
    ['Wnioskodawczyni jest w trakcie hospitalizacji.', `Wnioskodawczyni jest w trakcie ${H}.`],
    ['Pan Jan Nowak kontynuuje leczenie w poradni.', `Pan ${N} kontynuuje ${H} w poradni.`],
    ['Pan Kowalski chodzi na rehabilitację dwa razy w tygodniu.', `Pan ${N} chodzi na ${H} dwa razy w tygodniu.`],
    ['Lekarz zalecił synowi hipoterapię.', `Lekarz zalecił synowi ${H}.`],
    ['Pan Jan Kowalski odbył kurs fizjoterapii po udarze.', `Pan ${N} odbył kurs ${H}.`],
    // -emia stanu krwi, także „ischemia”
    ['U ojca stwierdzono ischemię kończyny dolnej.', `U ojca stwierdzono ${H}.`],
    ['U wnioskodawcy stwierdzono uremię i anemię.', `U wnioskodawcy stwierdzono ${H}.`],
    // diagnostyka potrzeb, rzecz, instytucja, rehabilitacja niemedyczna
    ['Pedagog jest w trakcie diagnostyki potrzeb ucznia.', 'Pedagog jest w trakcie diagnostyki potrzeb ucznia.'],
    ['Technik jest w trakcie diagnostyki komputera.', 'Technik jest w trakcie diagnostyki komputera.'],
    ['Weterynarz jest w trakcie diagnostyki psa.', 'Weterynarz jest w trakcie diagnostyki psa.'],
    ['Poradnia jest w trakcie diagnostyki przesiewowej w przedszkolach.', 'Poradnia jest w trakcie diagnostyki przesiewowej w przedszkolach.'],
    ['Szkoła jest w trakcie diagnostyki wstępnej uczniów.', 'Szkoła jest w trakcie diagnostyki wstępnej uczniów.'],
    ['Budynek jest w trakcie rehabilitacji.', 'Budynek jest w trakcie rehabilitacji.'],
    ['Pan Henryk jest w trakcie rehabilitacji kredytowej.', `Pan ${N} jest w trakcie rehabilitacji kredytowej.`],
    ['Szpital kontynuuje leczenie pacjentów w nowym budynku.', 'Szpital kontynuuje leczenie pacjentów w nowym budynku.'],
    ['Oddział przechodzi leczenie?', 'Oddział przechodzi leczenie?'],
    ['Zespół kontynuuje leczenie zaległości w księgowości.', 'Zespół kontynuuje leczenie zaległości w księgowości.'],
    ['Pan Kowalski chodzi na rehabilitację zawodową w ramach programu PFRON.', `Pan ${N} chodzi na rehabilitację zawodową w ramach programu PFRON.`],
    ['Pani Nowak uczęszcza na rehabilitację społeczną w WTZ.', `Pani ${N} uczęszcza na rehabilitację społeczną w WTZ.`],
    // terapia jako zawód, kwalifikacja i placówka w pismach kadrowych
    ['Pan Jan Kowalski jest koordynatorem dogoterapii w fundacji.', `Pan ${N} jest koordynatorem dogoterapii w fundacji.`],
    ['Pani Anna Nowak jest certyfikowanym trenerem arteterapii.', `Pani ${N} jest certyfikowanym trenerem arteterapii.`],
    ['Pan Adam Lis jest nauczycielem fizjoterapii w szkole policealnej.', `Pan ${N} jest nauczycielem fizjoterapii w szkole policealnej.`],
    ['Pani Ewa Kos jest absolwentką fizjoterapii.', `Pani ${N} jest absolwentką fizjoterapii.`],
    ['Pan Szymon jest w trakcie kursu hipoterapii.', `Pan ${N} jest w trakcie kursu hipoterapii.`],
    ['Pani Anna Kowalska została zatrudniona w dziale fizjoterapii.', `Pani ${N} została zatrudniona w dziale fizjoterapii.`],
    ['Pani Ewa Lis pracuje w gabinecie fizjoterapii.', `Pani ${N} pracuje w gabinecie fizjoterapii.`],
    ['Pan Jan Nowak jest zatrudniony w zakładzie hydroterapii na pół etatu.', `Pan ${N} jest zatrudniony w zakładzie hydroterapii na pół etatu.`],
    ['Pani Maria Lis jest kierownikiem działu rehabilitacji i fizjoterapii w szpitalu.', `Pani ${N} jest kierownikiem działu rehabilitacji i fizjoterapii w szpitalu.`],
    ['Pan Adam Kowalski pracuje w ośrodku hipoterapii jako instruktor.', `Pan ${N} pracuje w ośrodku hipoterapii jako instruktor.`],
    ['Pani Ewa Kos ukończyła kurs arteterapii.', `Pani ${N} ukończyła kurs arteterapii.`],
    ['Pani Joanna Kos jest autorką programu dogoterapii dla przedszkoli.', `Pani ${N} jest autorką programu dogoterapii dla przedszkoli.`],
    // ziemia, podziemia, brzemię i drzemka mają końcówkę -emia
    ['Pan Jan Kowalski ma ziemię w Zalesiu.', `Pan ${N} ma ziemię w Zalesiu.`],
    ['Rolnik Jan Nowak posiada ziemię o powierzchni 5 ha.', `Rolnik ${N} posiada ziemię o powierzchni 5 ha.`],
    ['Pani Anna Nowak dzierżawi ziemię od gminy.', `Pani ${N} dzierżawi ziemię od gminy.`],
    ['Pan Jan Nowak upadł na ziemię.', `Pan ${N} upadł na ziemię.`],
    ['Pan Jan Kowalski pracuje w podziemiach kopalni.', `Pan ${N} pracuje w podziemiach kopalni.`],
    ['Dzieci Pani Nowak drzemią po obiedzie.', `Dzieci Pani ${N} drzemią po obiedzie.`],
    ['Pan Jan Nowak ma brzemię długów.', `Pan ${N} ma brzemię długów.`],
    ['Pani Maria Kowal studiuje biochemię.', `Pani ${N} studiuje biochemię.`],
  ]);
});

test('Seria 3: terapia jako zajęcia, usługa, metoda terapeuty i temat zostaje jawna, a ta sama terapia u uczestnika, klienta i pacjenta znika', () => {
  const H = '[DANE O ZDROWIU]';
  masked([
    // uczestnik, klient i pacjent terapii: dana o zdrowiu
    ['Dziecko Pani Nowak korzysta z zajęć z dogoterapii w ramach WWR.', `Dziecko Pani ${N} korzysta z zajęć z ${H} w ramach WWR.`],
    ['Córka uczęszcza na zajęcia hipoterapii dwa razy w tygodniu.', `Córka uczęszcza na zajęcia ${H} dwa razy w tygodniu.`],
    ['Syn Pani Nowak korzysta z usług fizjoterapii w ośrodku.', `Syn Pani ${N} korzysta z usług ${H} w ośrodku.`],
    ['Lekarz stosuje fototerapię u noworodka Pani Nowak.', `Lekarz stosuje ${H} u noworodka Pani ${N}.`],
    ['Pani Nowak stosuje aromaterapię na bezsenność.', `Pani ${N} stosuje ${H} na bezsenność.`],
    ['Rozmawiałam z lekarzem o fizjoterapii syna.', `Rozmawiałam z lekarzem o ${H} syna.`],
    ['Pan Jan Nowak jest beneficjentem zajęć z hipoterapii.', `Pan ${N} jest beneficjentem zajęć z ${H}.`],
    ['Pani Anna Lis jest uczestniczką warsztatów z arteterapii.', `Pani ${N} jest uczestniczką warsztatów z ${H}.`],
    ['Opiekun prawny stara się o hipoterapię dla syna.', `Opiekun prawny stara się o ${H} dla syna.`],
    // wykonawca i organizator zajęć, rzeczownik czynności w dopełniaczu, usługa w zamówieniu, metoda terapeuty,
    // temat szkolenia, uprawnień i pracy („z zakresu”, „o” z miejscownikiem), lokal i sprzęt
    ['Pani Wiśniewska jest koordynatorką zajęć z ludoterapii w przedszkolu.', `Pani ${N} jest koordynatorką zajęć z ludoterapii w przedszkolu.`],
    ['Pani Kowalska jest organizatorką zajęć z dogoterapii w szkole.', `Pani ${N} jest organizatorką zajęć z dogoterapii w szkole.`],
    ['Pani Anna Kowalska jest instruktorką zajęć z hipoterapii.', `Pani ${N} jest instruktorką zajęć z hipoterapii.`],
    ['Pani Nowak ukończyła dwa cykle szkoleń z dogoterapii.', `Pani ${N} ukończyła dwa cykle szkoleń z dogoterapii.`],
    ['Oferta Pana Kowalskiego na usługi fizjoterapii została wybrana jako najkorzystniejsza.', `Oferta Pana ${N} na usługi fizjoterapii została wybrana jako najkorzystniejsza.`],
    ['Pan Jan Lis jest wykonawcą usług hydroterapii dla domu pomocy społecznej.', `Pan ${N} jest wykonawcą usług hydroterapii dla domu pomocy społecznej.`],
    ['Pani Nowak jest terapeutką i stosuje muzykoterapię w pracy z dziećmi.', `Pani ${N} jest terapeutką i stosuje muzykoterapię w pracy z dziećmi.`],
    ['Pani Anna Kos odbyła szkolenie z zakresu fizjoterapii.', `Pani ${N} odbyła szkolenie z zakresu fizjoterapii.`],
    ['Pan Jan Nowak ma uprawnienia z zakresu kinezyterapii.', `Pan ${N} ma uprawnienia z zakresu kinezyterapii.`],
    ['Pani Ewa Lis ma kwalifikacje z zakresu ergoterapii.', `Pani ${N} ma kwalifikacje z zakresu ergoterapii.`],
    ['Pan Marek Wilk ukończył kurs z zakresu hipoterapii.', `Pan ${N} ukończył kurs z zakresu hipoterapii.`],
    ['Pani Joanna Kos napisała pracę magisterską o muzykoterapii.', `Pani ${N} napisała pracę magisterską o muzykoterapii.`],
    ['Pan Piotr Lis uczestniczy w konferencji o fizjoterapii.', `Pan ${N} uczestniczy w konferencji o fizjoterapii.`],
    ['Pani Ewa Nowak jest właścicielką salonu aromaterapii.', `Pani ${N} jest właścicielką salonu aromaterapii.`],
    ['Pan Jan Kowalski sprzedaje sprzęt do magnetoterapii.', `Pan ${N} sprzedaje sprzęt do magnetoterapii.`],
    ['Pan Adam Nowak zajmuje się produkcją urządzeń do laseroterapii.', `Pan ${N} zajmuje się produkcją urządzeń do laseroterapii.`],
  ]);
});

test('osoby (seria 4): zdrobnienie, dalsza wzmianka imienia, imię rodzica, pole drugiego imienia, pseudonim', () => {
  masked([
    // zdrobnienie z listy imion rozlewa się z pełnego imienia
    ['Uczeń Franciszek Kąkol ma trudności. Matka wskazała, że Franek szybko się męczy.', `Uczeń ${N} ma trudności. Matka wskazała, że ${N} szybko się męczy.`],
    // liczba kończąca zdanie przed imieniem
    ['Dariusz Kowalczyk jest osadzony od lipca 2024. Darek odsiaduje karę.', `${N} jest ${S} od lipca 2024. ${N} ${S}.`],
    // świadczenie „na” osobę, nie imieniny
    ['Ojciec opiekuje się synem Szymonem Wilkiem. Nie ma zasiłku dla opiekuna na Szymona.', `Ojciec opiekuje się synem ${N}. Nie ma zasiłku dla opiekuna na ${N}.`],
    // wartość pola imienia w następnym wierszu
    ['Imię:\nALISA\nNazwisko:\nKOWALCZUK\nUwagi: Alisa zasypia na lekcjach.', `Imię:\n${N}\nNazwisko:\n${N}\nUwagi: ${N} zasypia na lekcjach.`],
    // bliska osoba spoza rodziny w wtrąceniu i dalsza wzmianka osoby z wtrącenia
    ['Najbliższa koleżanka z klasy, Julka, potwierdziła te słowa.', `Najbliższa koleżanka z klasy, ${N}, potwierdziła te słowa.`],
    [
      'Fotografię wykonała wnuczka wnioskodawcy, Natalia, na jasnym tle. W lokalu przebywali: wnioskodawca, jego córka oraz Natalia.',
      `Fotografię wykonała wnuczka wnioskodawcy, ${N}, na jasnym tle. W lokalu przebywali: wnioskodawca, jego córka oraz ${N}.`,
    ],
    // czat z datą w znaczniku godziny: imię małą literą po „pana”
    [
      '2026-10-12 21:50 Ja: przyjdzie hydraulik p. Marek\n2026-10-13 07:58 Ja: dzwonilam do pana marka\n2026-10-13 17:25 Ja: ok\n2026-10-14 09:00 Ja: ok',
      `2026-10-12 21:50 Ja: przyjdzie hydraulik p. ${N}\n2026-10-13 07:58 Ja: dzwonilam do pana ${N}\n2026-10-13 17:25 Ja: ok\n2026-10-14 09:00 Ja: ok`,
    ],
    // imię rodzica po skrócie „s.”/„c.” na końcu wpisu
    ['Leokadia Sowa, c. Stanisława, ur. 12.06.1940', `${N}, c. ${N}, ur. [DATA-URODZENIA]`],
    ['Dariusz Kowalczyk, s. Mariana, PESEL 87110242270', `${N}, s. ${N}, PESEL [PESEL]`],
    // pole drugiego imienia z wartością spoza słownika
    ['06. Imię drugie: YURIIOVYCH', `06. Imię drugie: ${N}`],
    // pseudonim w cudzysłowie i „ps.” za osobą
    ['Oskarżony, znany w okolicy pod pseudonimem „Baryła”, przyznał się.', `Oskarżony, znany w okolicy pod pseudonimem „${N}”, przyznał się.`],
    ['Jan Nowak ps. Baryła przyszedł.', `${N} ps. ${N} przyszedł.`],
    // forma żony od nazwiska z pisma, rodzina w liczbie mnogiej
    ['Irena Kowalczyk mieszka tu. Dzwoniła p. Kowalczykowa z Lipowej.', `${N} mieszka tu. Dzwoniła p. ${N} z Lipowej.`],
    ['Nadawca: Halina Wróbel. Sąsiad twierdzi, że Wróbelowie się na niego uwzięli.', `Nadawca: ${N}. Sąsiad twierdzi, że ${N} się na niego uwzięli.`],
    // komórka „NAZWISKO Imię” w kolumnie osób
    [
      'Lp.\tŚwiadczeniobiorca\tPESEL\n1\tKACZMAREK Zofia\t48021931365\n2\tMUC Weronika\t01271220368',
      `Lp.\tŚwiadczeniobiorca\tPESEL\n1\t${N}\t[PESEL]\n2\t${N}\t[PESEL]`,
    ],
    // osoba z pisma zakryta, imieniny, święto, ulica i strona protokołu jawne
    ['Mikołaj Nowak przyszedł. Kupiliśmy prezenty na Mikołaja.', `${N} przyszedł. Kupiliśmy prezenty na Mikołaja.`],
    ['Jan Nowak przyszedł. Na imieniny na Jana kupiliśmy tort.', `${N} przyszedł. Na imieniny na Jana kupiliśmy tort.`],
    ['Jan Nowak mieszka przy ulicy 3 Maja.', `${N} mieszka przy ulicy 3 Maja.`],
    ['Jan Nowak, s. 15 protokołu.', `${N}, s. 15 protokołu.`],
    ['Pani Irena Kowalczyk przyszła. Ulica Kowalczykowa jest zamknięta.', `Pani ${N} przyszła. Ulica Kowalczykowa jest zamknięta.`],
  ]);
  keep([
    'Imię drugie: brak',
    'Proces pseudonimizacji „danych” trwa.',
    'ps. Pamiętaj o spotkaniu.',
    'Lp\tNazwa\tKwota\n1\tPKO Anna\t500\n2\tZUS Ewa\t300',
    'Najbliższa koleżanka z klasy potwierdziła, że Julka nocowała u niej.',
    'Kolega Kot wrócił z wakacji.',
  ]);
});

test('osoby (seria 4): każde zdrobnienie z listy imion ma pełne imię', () => {
  const known = new Set(Object.values(FIRST_NAME_DIMINUTIVES).flat());
  expect(DIMINUTIVE_NAME_LIST.split(/\s+/).filter((d) => !known.has(d))).toEqual([]);
});

test('osoby (seria 4): nazwisko równe imieniu albo zdrobnieniu w parze z imieniem', () => {
  masked([
    ['sporządziła mgr inż. arch. Natalia Jurek, wpisana na listę.', `sporządziła mgr inż. arch. ${N}, wpisana na listę.`],
    ['Dzielnicowy Daniel Witek potwierdził interwencję.', `Dzielnicowy ${N} potwierdził interwencję.`],
    ['Sąd stwierdza nabycie spadku po Stefanie Maju zmarłym w Krakowie.', `Sąd stwierdza nabycie spadku po ${N} zmarłym w Krakowie.`],
    ['Anna Marek złożyła wniosek.', `${N} złożyła wniosek.`],
  ]);
  // dwa pełne imiona tej samej płci to drugie imię, nie nazwisko; wykrzyknienie zostaje
  keep(['Anna Maria przyszła wczoraj.', 'Adam Wiktor przyszedł wczoraj.', 'Jezus Maria Józef, co za dzień!', 'Zaprosiłem Annę i Jurka.']);
});

test('osoby (seria 4): imię i „Pani” z inicjałem nazwiska', () => {
  masked([
    ['Szkoła zgłosiła dwoje uczniów: Kacpra W. z klasy 2b oraz Zuzannę M. z klasy 5a.', `Szkoła zgłosiła dwoje uczniów: ${N} z klasy 2b oraz ${N} z klasy 5a.`],
    ['Pani K. twierdzi, że rzeczy syna dawno wywiezione.', `Pani ${N} twierdzi, że rzeczy syna dawno wywiezione.`],
    ['Pan K. Nowak przyszedł.', `Pan ${N} przyszedł.`],
  ]);
  keep(['Kościół NMP i św. Jana B. w centrum.', 'Szkoła im. Jana P. w Krakowie.', 'Zgodnie z ust. 2 p. A. regulaminu.']);
  // „Pani K.” dostaje pseudonim osoby z pisma, której nazwisko zaczyna się tą literą
  expect(redactPII('Wnioskodawczyni: Irena Kowalczyk. Pani K. twierdzi, że syn wyjechał.', { pseudonyms: true }).redacted).toBe(
    'Wnioskodawczyni: [OSOBA-A]. Pani [OSOBA-A] twierdzi, że syn wyjechał.',
  );
  expect(redactPII('Uczeń Kacper W. i Pani K. przyszli.', { pseudonyms: true }).redacted).toBe('Uczeń [OSOBA-A] i Pani [OSOBA-B] przyszli.');
});

test('osoby (seria 4): rola samorządowa przed nazwiskiem i lista głosowania imiennego', () => {
  masked([
    ['Radny Kmieć poparł wniosek.', `Radny ${N} poparł wniosek.`],
    ['Sołtys Hajduk zwołał zebranie.', `Sołtys ${N} zwołał zebranie.`],
    ['za (5): Anna Bielecka, Dudek, Jan Nowak, Ewa Nalepa, Jarosz', `za (5): ${N}, ${N}, ${N}, ${N}, ${N}`],
    // mniej niż połowa pozycji to osoby: lista nie jest listą osób
    ['Jan Nowak i Anna Kowalska byli obecni.\nza (5): Komisja Rewizyjna, Jan Nowak, Skarbnik', `${N} i ${N} byli obecni.\nza (5): Komisja Rewizyjna, ${N}, Skarbnik`],
  ]);
  keep(['Radny Klub Seniora zebrał się.', 'Radny Powiatu przedstawił sprawozdanie.', 'Obecni: Kraków, Tarnów, Nowy Sącz']);
});

test('osoby (seria 4): nazwa firmy jednoosobowej z nazwiskiem właściciela poza pierwszym członem', () => {
  masked([
    ['Patrycja Zawada prowadzi działalność pod firmą GEO-ZAWADA, NIP 5260250995.', `${N} prowadzi działalność pod firmą ${N}, NIP [NIP].`],
    ['Kazimierz Dziedzic prowadzi działalność pod firmą Usługi Remontowo-Budowlane DZIEDZIC, NIP 5260250995.', `${N} prowadzi działalność pod firmą ${N}, NIP [NIP].`],
    [
      'Pan Kazimierz Dziedzic\nUsługi Remontowo-Budowlane DZIEDZIC\nZezwala się Panu Kazimierzowi Dziedzicowi, prowadzącemu działalność pod firmą Usługi Remontowo-Budowlane DZIEDZIC, na zajęcie pasa.',
      `Pan ${N}\n${N}\nZezwala się Panu ${N}, prowadzącemu działalność pod firmą ${N}, na zajęcie pasa.`,
    ],
    ['Wiesław Krupa, prowadzący działalność pod firmą GEOKRUP Usługi Geodezyjne. Mapę przyjęto.', `${N}, prowadzący działalność pod firmą ${N}. Mapę przyjęto.`],
    ['Wykonawca: Firma Handlowa „AGRO-BOR” Stanisław Bór, NIP 5260250995.', `Wykonawca: Firma Handlowa „${N}” ${N}, NIP [NIP].`],
    // spółka i nazwa bez nazwiska osoby z pisma zostają
    ['Jan Nowak działa pod firmą NOWAK-BUD S.A.', `${N} działa pod firmą NOWAK-BUD S.A.`],
    ['Jan Nowak. Wykonawca: DĄB-POL, Kraków.', `${N}. Wykonawca: DĄB-POL, Kraków.`],
  ]);
  keep(['Wykonawca: AGRO-BOR Sp. z o.o.', 'Firma PHU KOWALSKI dostarczyła towar.']);
});

test('osoby (seria 4, poprawki): rola samorządowa i lista głosowania tylko z nazwiskiem w mianowniku', () => {
  masked([
    ['dzielnicowy Witek potwierdził, że nikt tam nie mieszka.', `dzielnicowy ${N} potwierdził, że nikt tam nie mieszka.`],
    ['Radna Nowak złożyła interpelację.', `Radna ${N} złożyła interpelację.`],
    ['Za (4): Jan Kowalski, Anna Nowak, Hajduk, Przewodniczący', `Za (4): ${N}, ${N}, ${N}, Przewodniczący`],
  ]);
  // klub, partia, dzielnica, wieś i rewir w dopełniaczu, przymiotnik funkcji, funkcje i określenia zbiorcze
  keep([
    'Radny Koalicji poparł projekt uchwały w sprawie budżetu.',
    'Radna Lewicy złożyła interpelację.',
    'Radny Powiatowy zgłosił wniosek.',
    'Radny Miejski zapytał o drogę.',
    'Radny Wojewódzki przedstawił raport.',
    'Radny Młodzieżowy przedstawił raport.',
    'Radny Senior otworzył sesję.',
    'Radny Niezrzeszony wstrzymał się od głosu.',
    'Radna Bemowa złożyła wniosek.',
    'Radny Śródmieścia zgłosił wniosek.',
    'Radna Mokotowa zgłosiła interpelację.',
    'Radna Konfederacji zagłosowała za.',
    'Radny Platformy poparł projekt.',
    'Ławnik Ludowy orzekał w sprawie.',
    'Sołtys Bukowiny zwołał zebranie wiejskie.',
    'Sołtys Kozłowa zwołał zebranie.',
    'Dzielnicowy Rewiru potwierdził.',
  ]);
  masked([
    ['Obecni: Jan Kowalski, Anna Nowak, Protokolant', `Obecni: ${N}, ${N}, Protokolant`],
    ['Obecni: Jan Kowalski, Anna Nowak, Biegły i Tłumacz', `Obecni: ${N}, ${N}, Biegły i Tłumacz`],
    ['Za (4): Jan Kowalski, Anna Nowak, Przewodniczący, Wiceprzewodniczący', `Za (4): ${N}, ${N}, Przewodniczący, Wiceprzewodniczący`],
    ['Przeciw: Jan Kowalski, Anna Nowak, Brak', `Przeciw: ${N}, ${N}, Brak`],
    ['Obecni: Jan Kowalski, Anna Nowak, Mieszkańcy', `Obecni: ${N}, ${N}, Mieszkańcy`],
    ['Za (3): Jan Kowalski, Anna Nowak, Pozostali', `Za (3): ${N}, ${N}, Pozostali`],
  ]);
});

test('osoby (seria 4, poprawki): „p.” z literą jako punkt dokumentu zostaje', () => {
  keep([
    'Szczegóły zawiera p. A. regulaminu konkursu.',
    'Patrz p. B. instrukcji wypełniania wniosku.',
    'zob. p. C. załącznika nr 2',
    'Wymagania określa p. D. specyfikacji, a termin – p. E. umowy.',
    'Warunek, o którym mowa wyżej (p. A.), dotyczy wszystkich.',
    'Należy wypełnić p. A formularza oraz p. B.',
    'Zob. p. A. powyżej.',
    'Załącznik nr 2, p. B. – harmonogram.',
    'Pkt 2 lit. b p. C. regulaminu.',
  ]);
  masked([
    // ta sama litera co nazwisko osoby z pisma, ale odsyłacz i dokument przy literze
    ['Jan Kowalski złożył wniosek. Zob. p. K. regulaminu.', `${N} złożył wniosek. Zob. p. K. regulaminu.`],
    // „p.” przy osobie z pisma o nazwisku na tę literę
    ['Wnioskodawczyni: Irena Kowalczyk. Dzwoniła p. K. w sprawie syna.', `Wnioskodawczyni: ${N}. Dzwoniła p. ${N} w sprawie syna.`],
  ]);
});

test('osoby (seria 4, poprawki): inicjał z imieniem-rzeczownikiem, patron z liczebnikiem, kropka końca zdania', () => {
  masked([
    ['Wiktoria R. i Patryk S. wygrali.', `${N} i ${N} wygrali.`],
    ['Maja K. przyszła.', `${N} przyszła.`],
    ['Wygrała Maria C.', `Wygrała ${N}.`],
    ['Na sali obecny był Pan W., Pan X. i Pani Y.', `Na sali obecny był Pan ${N}, Pan ${N} i Pani ${N}.`],
    // imię z inicjałem rozlewa się na dalsze wzmianki tej osoby
    ['Kacpra W. przyszedł. Kacper przyszedł. Kacprem się zajmę.', `${N} przyszedł. ${N} przyszedł. ${N} się zajmę.`],
  ]);
  keep(['Pomnik Jana P. II stoi przed kościołem.', 'Pola A. i B. formularza są puste.', 'Ewa Adam i Kain to postacie biblijne.']);
});

test('osoby (seria 4, poprawki): nazwa po „pod nazwą” i dalsze wzmianki firmy jednoosobowej', () => {
  masked([
    ['Pani Anna Kowal złożyła ofertę. Organizacja działa pod nazwą Stowarzyszenie Rozwoju Wsi Kowale.', `Pani ${N} złożyła ofertę. Organizacja działa pod nazwą Stowarzyszenie Rozwoju Wsi Kowale.`],
    ['Anna Rozwój złożyła ofertę. Działa pod nazwą Fundacja Rozwoju Lokalnego.', `${N} złożyła ofertę. Działa pod nazwą Fundacja Rozwoju Lokalnego.`],
    ['Pani Maria Polska. Projekt pod nazwą Polska Cyfrowa jest realizowany.', `Pani ${N}. Projekt pod nazwą Polska Cyfrowa jest realizowany.`],
    ['Pani Ewa Rola złożyła wniosek. Program pod nazwą Rola Rodziny w Wychowaniu ruszył.', `Pani ${N} złożyła wniosek. Program pod nazwą Rola Rodziny w Wychowaniu ruszył.`],
    ['Pan Jan Zima. Festiwal pod nazwą Zimowa Zima trwa.', `Pan ${N}. Festiwal pod nazwą Zimowa Zima trwa.`],
    // działalność gospodarcza pod nazwą to firma osoby
    ['Jan Dziedzic prowadzi działalność gospodarczą pod nazwą Usługi Remontowe DZIEDZIC, NIP 5260250995.', `${N} prowadzi działalność gospodarczą pod nazwą ${N}, NIP [NIP].`],
    // krótka dalsza wzmianka samym członem z nazwiskiem
    ['Adam Krupa prowadzi działalność pod firmą GEOKRUP Usługi Geodezyjne. GEOKRUP wykonał mapę.', `${N} prowadzi działalność pod firmą ${N}. ${N} wykonał mapę.`],
    ['Jan Dziedzic prowadzi działalność pod firmą Usługi Remontowo-Budowlane DZIEDZIC. Firma DZIEDZIC wykonała prace.', `${N} prowadzi działalność pod firmą ${N}. Firma ${N} wykonała prace.`],
  ]);
});

test('osoby (seria 4, poprawki): urząd w wykazie, miejscowość od nazwiska, „na” z miejscownikiem', () => {
  masked([
    ['Lp.\tWnioskodawca\tKwota\n1\tJan Kowalski\t100\n2\tAnna Nowak\t200\n3\tPUP Jarosław\t300', `Lp.\tWnioskodawca\tKwota\n1\t${N}\t100\n2\t${N}\t200\n3\tPUP Jarosław\t300`],
    ['Pan Piotr Grab mieszka tu. Miejscowość Grabowa należy do gminy.', `Pan ${N} mieszka tu. Miejscowość Grabowa należy do gminy.`],
    ['Pan Jan Grab złożył wniosek. Działka położona w miejscowości Grabowa.', `Pan ${N} złożył wniosek. Działka położona w miejscowości Grabowa.`],
    ['Pan Jan Sad. Sadowa 3, Sadownicy.', `Pan ${N}. Sadowa 3, Sadownicy.`],
    ['Pan Jan Krak. Krakowa nie ma.', `Pan ${N}. Krakowa nie ma.`],
    ['Kazimierz Nowak złożył wniosek. Wydatki na utrzymanie lokalu na Kazimierzu pokrywa Gmina.', `${N} złożył wniosek. Wydatki na utrzymanie lokalu na Kazimierzu pokrywa Gmina.`],
    // forma żony bez kotwicy miejsca dalej jest osobą
    ['Irena Kowalczyk mieszka tu. Kowalczykowa chce zameldować wnuczkę.', `${N} mieszka tu. ${N} chce zameldować wnuczkę.`],
  ]);
});

test('osoby (seria 4, poprawki): pseudonim tylko przy osobie, dopisek „ps.” i dalsza wzmianka', () => {
  masked([
    ['Jan Nowak ps. Baryła. Baryła przyszedł.', `${N} ps. ${N}. ${N} przyszedł.`],
    ['Z poważaniem, Jan Kowalski, ps. Pozdrawiam serdecznie', `Z poważaniem, ${N}, ps. Pozdrawiam serdecznie`],
    ['Anna Nowak ps. Załączam skan wniosku.', `${N} ps. Załączam skan wniosku.`],
    ['Sprawca, mężczyzna o ksywie „Łysy”, uciekł.', `Sprawca, mężczyzna o ksywie „${N}”, uciekł.`],
  ]);
  keep([
    'Volkswagen Typ 1, znany pod przydomkiem „Garbus”, był produkowany do 2003 r.',
    'Pies o przezwisku „Burek” zagryzł kota.',
    'Kot o przydomku „Mruczek”.',
    'Program o pseudonimie „Wolność” ruszył.',
    'Firma działa pod pseudonimem „Mega”.',
  ]);
});

test('osoby (seria 4, poprawki): lista głosowania, pseudonim i nazwa firmy w czasie liniowym przy długim odstępie', () => {
  const gens: [string, (n: number) => string][] = [
    ['lista', (n) => `Jan Kowalski, Anna Nowak\nZa${' '.repeat(n)}x`],
    ['lista z dwukropkiem', (n) => `Jan Kowalski, Anna Nowak\nZa:${' '.repeat(n)}x`],
    ['separator listy', (n) => `Za: Jan Kowalski, Anna Nowak,${' '.repeat(n)}x`],
    ['pseudonim', (n) => `pseudonim${' '.repeat(n)}x`],
    ['pseudonim z TAB', (n) => `pseudonim${' \t'.repeat(n / 2)}x`],
    ['pod firmą', (n) => `Pan Jan Krupa. pod firmą${' '.repeat(n)}x`],
  ];
  redactPII(gens[0][1](1000)); // rozgrzewka JIT
  for (const [name, gen] of gens) {
    const [t1, t4] = bestTimes(timeRedact, gen(2500), gen(10000), 6);
    expect(t4 / t1, name).toBeLessThan(6);
  }
}, LIMIT_TESTU_CZASU);

// ——— Seria 4: osoby, podmioty, inicjały, formularze, adresy i daty urodzenia ———
test('Seria 4: skrócony tytuł („dr”, „mgr”, „p.”) z inicjałem albo bez jest kotwicą nazwiska spoza słownika', () => {
  masked([
    ['- lek. POZ: dr Lipa (Przychodnia „Na Bronowicach”), wizyty domowe; syn mówi, że to lipa.', `- lek. POZ: dr ${N} (Przychodnia „Na Bronowicach”), wizyty domowe; syn mówi, że to lipa.`],
    ['Opinię wydała mgr Kłos psycholog.', `Opinię wydała mgr ${N} psycholog.`],
    ['Zwolnienie wystawiła dr Owsiak-Mróz.', `Zwolnienie wystawiła dr ${N}.`],
    ['- p. Wróblowa: leżąca od 3 miesięcy.', `- p. ${N}: leżąca od 3 miesięcy.`],
    ['rozwiązanie umowy z p. A. Grzybem, piwnice z grzybem na ścianach', `rozwiązanie umowy z p. ${N}, piwnice z grzybem na ścianach`],
    ['Wychowawczyni (p. M. Wrona) zgłosiła.', `Wychowawczyni (p. ${N}) zgłosiła.`],
    ['Sekr. (p. Iza): proszę o kontakt.', `Sekr. (p. ${N}): proszę o kontakt.`],
    ['Opinię podpisał dr hab. n. med. Krzak.', `Opinię podpisał dr hab. n. med. ${N}.`],
    // nazwisko zakryte już w piśmie po samym inicjale imienia
    ['Temat: wniosek – T. Lato, Skórzewo\n\nWnioskodawca: Tadeusz Lato, tel. 512 640 097.', `Temat: wniosek – ${N}, Skórzewo\n\nWnioskodawca: ${N}, tel. [TELEFON].`],
  ]);
  keep([
    'Szpital im. dr. Lipy w Krakowie przyjmuje pacjentów.',
    'p. Dyrektor zatwierdziła plan.',
    'p. Księgowa przygotowała zestawienie.',
    'zob. p. 3 lit. a instrukcji',
    'Wpisać w p. Uwagi, jeśli uwagi są.',
    'prof. Uniwersytetu Jagiellońskiego',
    'Lato 2026 – oferta wakacyjna dla seniorów. T. Lato przyjdzie.',
  ]);
});
test('Seria 4: forma żony po tytule dostaje pseudonim rodziny z pisma', () => {
  const r = redactPII('Irena Kowalczyk mieszka na Lipowej. Dzwoniła p. Kowalczykowa z Lipowej. Jan Lis.', { pseudonyms: true });
  expect(r.redacted).toBe('[OSOBA-A] mieszka na Lipowej. Dzwoniła p. [OSOBA-A] z Lipowej. [OSOBA-B].');
});
test('Seria 4: imię w nawiasie za osobą albo za krewnym jest zakryte', () => {
  masked([
    ['Rozmowa z p. Kaczmarczyk (Dorota) w szkole.', `Rozmowa z p. ${N} (${N}) w szkole.`],
    ['Żona (Agata) pracuje w sklepie.', `Żona (${N}) pracuje w sklepie.`],
    ['mieszka z córką (Zuzia, 7 l.) u matki', `mieszka z córką (${N}, 7 l.) u matki`],
    ['syn (Kuba) i córka (Ola) chodzą do szkoły', `syn (${N}) i córka (${N}) chodzą do szkoły`],
  ]);
  keep([
    'Fundacja „Dobry Start” (Warszawa) prowadzi zajęcia.',
    'żona (współwłaścicielka) wyraziła zgodę',
    'Program „Maluch”\n(nagłówek sekcji)',
  ]);
  expect(redactPII('p. Kowalska (MOPS) przekazała dokumenty').redacted).toBe(`p. ${N} (MOPS) przekazała dokumenty`);
  expect(redactPII('Anna Nowak (Róża) przyszła.').redacted).toBe(`${N} (Róża) przyszła.`);
});
test('Seria 4: nazwisko-homograf z pisma na początku zdania przed orzeczeniem o człowieku', () => {
  masked([
    ['Obecni: kier. p. Kowal – wyszedł. Ustalono wersję. Kowal wie tylko o L4.', `Obecni: kier. p. ${N} – wyszedł. Ustalono wersję. ${N} wie tylko o L4.`],
    ['Pan Zając był. Zając nie wie, co robić.', `Pan ${N} był. ${N} nie wie, co robić.`],
  ]);
  masked([
    ['Pan Jan Kowal przyszedł. Kowal wykuł podkowę na festynie.', `Pan ${N} przyszedł. Kowal wykuł podkowę na festynie.`],
    ['Pan Tadeusz Mróz przyszedł. Mróz sparaliżował drogi.', `Pan ${N} przyszedł. Mróz sparaliżował drogi.`],
    ['Pani Sroka przyszła. Sroka ukradła łyżeczkę.', `Pani ${N} przyszła. Sroka ukradła łyżeczkę.`],
    // ten sam wyraz małą literą w piśmie: rzeczownik pospolity
    ['Pan Wilk był. Wilk wie, gdzie jest wilk.', `Pan ${N} był. Wilk wie, gdzie jest wilk.`],
  ]);
});
test('Seria 4: nazwisko z pisma bez polskich znaków po „Mr” i w temacie maila', () => {
  masked([
    ['Temat: Pan Ignacy Zając\n\nSubject: visit report – Zajac\n\nToday Mr Zajac refused the bath.', `Temat: Pan ${N}\n\nSubject: visit report – ${N}\n\nToday Mr ${N} refused the bath.`],
  ]);
  keep(['Mr Zajac came.']);
});
test('Seria 4: inicjały osoby z pisma w komórce tabeli, po roli i jako parafa', () => {
  const t =
    '| Funkcja | Imię i nazwisko | Inicjały |\n| pedagog | Ilona Majchrzak-Fudali | IMF |\n| wychowawca | Renata Gil | RG |\n' +
    '| psycholog | Natalia Kot | NK |\n| nauczyciel | Beata Lewandowska | BL |\nZdarzenia opisane w notatkach pedagoga NK.\n' +
    '| Obszar | Dostosowanie | Odpowiada |\n| plan dnia | plan | BL, RG |\nDo rozważenia procedura NK.';
  expect(redactPII(t).redacted).toBe(
    `| Funkcja | Imię i nazwisko | Inicjały |\n| pedagog | ${N} | ${N} |\n| wychowawca | ${N} | ${N} |\n` +
      `| psycholog | ${N} | ${N} |\n| nauczyciel | ${N} | ${N} |\nZdarzenia opisane w notatkach pedagoga ${N}.\n` +
      `| Obszar | Dostosowanie | Odpowiada |\n| plan dnia | plan | ${N}, ${N} |\nDo rozważenia procedura NK.`,
  );
  masked([['Jan Kowalski był. Sprawę przekazano do Zarządu. JK\nDalej', `${N} był. Sprawę przekazano do Zarządu. ${N}\nDalej`]]);
  keep(['| Zajęcia | Wymiar | Kto |\n| TUS | 2 h | PPP |', 'Wniosek przekazano do NFZ.\nZUS']);
  // parafa po samym inicjale zostaje: finalizacja wzięłaby literę „B.” do maski
  expect(redactPII('Pracownik: Halina Dziedzic-Wnuk\nkopia do akt cz. B. HDW').redacted).toBe(`Pracownik: ${N}\nkopia do akt cz. B. HDW`);
});
test('Seria 4: spłaszczony druk bez dwukropków, data w kratkach i alternacja rodzaju', () => {
  masked([
    [
      'Imię (imiona) ZENON TADEUSZ Nazwisko GOŁĄB Data urodzenia 19 07 1955 Miejsce urodzenia SKAWINA Obywatelstwo POLSKIE',
      `Imię (imiona) ${N} Nazwisko ${N} Data urodzenia [DATA-URODZENIA] Miejsce urodzenia SKAWINA Obywatelstwo POLSKIE`,
    ],
    ['Wnioskodawca, urodzonego/ej: 28.09.1979 r.', 'Wnioskodawca, urodzonego/ej: [DATA-URODZENIA] r.'],
  ]);
  keep([
    'Data urodzenia pacjenta w systemie uzupełniono 14.03.2024',
    'Nazwisko URZĄD Data urodzenia',
    'Imię ZENON',
    'osobom urodzonym/urodzonej po 1 stycznia 1953 r. lub później przysługuje',
  ]);
});
test('Seria 4: sam rok urodzenia po „ur.” przy imieniu albo nazwisku', () => {
  const D = '[DATA-URODZENIA]';
  masked([
    ['córka Natalia Dudek, ur. 1999 r., obecnie', `córka ${N}, ur. ${D}, obecnie`],
    ['Szymon Formela (ur. 2019)', `${N} (ur. ${D})`],
    ['p. Wróbel Krystyna (ur. 1944), syn Andrzej Wróbel (ur. 1972)', `p. ${N} (ur. ${D}), syn ${N} (ur. ${D})`],
    ['Ryszard Szymański, ur. 5 marca 41, mieszka sam', `${N}, ur. ${D}, mieszka sam`],
  ]);
  keep([
    'emerytura dla osób ur. 1949 r. i później',
    'kobietom urodzonym w 1953 r. lub później',
    'dzieci ur. 2019 – 45',
    'Program obejmuje osoby ur. 1950 i wcześniej',
    'świadczenie dla kobiet ur. przed 1953 r.',
  ]);
  // biogram sprzed 1900 r.: osoba zakryta, rok zostaje
  expect(redactPII('Mikołaj Kopernik ur. 1473 w Toruniu').redacted).toBe(`${N} ur. 1473 w Toruniu`);
});
test('Seria 4: adres wiejski po „zam.” przy osobie i po odmienionym „zamieszkał*”', () => {
  masked([
    ['Pani Halina Grzyb, zam. Rajbrot 214, zgłosiła', `Pani ${N}, zam. [ADRES], zgłosiła`],
    ['matkę ucznia, zamieszkałą w Sopotni Wielkiej 212, o terminie', 'matkę ucznia, zamieszkałą w [ADRES], o terminie'],
    ['zamieszkały w Ravensburgu, Gartenstraße 18.', 'zamieszkały w Ravensburgu, [ADRES].'],
  ]);
  // liczba lat po miejscowości to nie numer domu (miejscowość ze słownika maskuje osobny przebieg)
  masked([['zamieszkały w Gdańsku 15 lat temu wyjechał', 'zamieszkały w [MIEJSCOWOŚĆ] 15 lat temu wyjechał']]);
  expect(redactPII('Jan Kowalski, zam. Nr 214 z dnia 3 marca').redacted).toBe(`${N}, zam. Nr 214 z dnia 3 marca`);
});
test('Seria 4: adres osoby zakryty raz jest zakryty w skróconych powtórzeniach', () => {
  masked([
    ['zam. Przybysławice 41, 32-076 Gołcza.\nOtrzymują:\n1. Zdzisław Pająk – Przybysławice 41\n2. a/a', `zam. [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ].\nOtrzymują:\n1. ${N} – [ADRES]\n2. a/a`],
    ['zam. os. Złotego Wieku 34/61, 31-617 Kraków.\nMieszkanie przy os. Złotego Wieku, dla którego', 'zam. [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ].\nMieszkanie przy [ADRES], dla którego'],
    [
      'w Pabianicach przy ul. Zamkowej 41 m. 6 mieszkał. Wyprowadziła się z mieszkania przy Zamkowej w kwietniu. Festyn na Zamkowej Górze.',
      'w Pabianicach przy [ADRES] mieszkał. Wyprowadziła się z mieszkania przy [ADRES] w kwietniu. Festyn na Zamkowej Górze.',
    ],
    ['Temat: Pan Ignacy Zając, ul. Głogowska – zmiana\n\nzam. ul. Głogowska 210/7, 60-104 Poznań', `Temat: Pan ${N}, [ADRES] – zmiana\n\nzam. [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`],
    ['Adres: ul. Kawiary 8/12, 62-200 Gniezno\nPo interwencji na Kawiary: sprawca w PDOZ.', 'Adres: [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\nPo interwencji na [ADRES]: sprawca w PDOZ.'],
    [
      'Adres: Smogorzów 31, 46-100 Namysłów\nświadków: Elżbiety Kulik (sąsiadka, Smogorzów 29) oraz w Smogorzowie 29 osób',
      `Adres: [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\nświadków: ${N} (sąsiadka, [ADRES]) oraz w Smogorzowie 29 osób`,
    ],
    ['ul. Polna 3, 00-001 Kraków\nPolna 3 sztuki w zestawieniu', '[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\nPolna 3 sztuki w zestawieniu'],
  ]);
});
test('Seria 4: adres zagraniczny przy osobie albo zamieszkaniu', () => {
  masked([
    ['2) Henryk Pyka (PESEL 71052705656), Kleppingstraße 21, 44135 Dortmund, Niemcy', `2) ${N} (PESEL [PESEL]), [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], Niemcy`],
    ['przebywa w Niemczech pod adresem Lindenstraße 14, 44137 Dortmund i pracuje', 'przebywa w Niemczech pod adresem [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ] i pracuje'],
    ['zamieszkały w Wielkiej Brytanii (14 Elm Road, Reading RG1 5AB), tel.', 'zamieszkały w Wielkiej Brytanii ([ADRES]), tel.'],
    ['2. Andrzej Gąsienica-Sieczka, 14 Elm Road, Reading RG1 5AB, Wielka Brytania', `2. ${N}, [ADRES], Wielka Brytania`],
  ]);
  keep([
    'Seniorenresidenz Isarblick GmbH\nLeopoldstraße 41, 80802 München',
    'from your warehouse (Industriestraße 7, 33689 Bielefeld)',
    '10 Downing Street, London SW1A 2AA',
    'Konferencja odbyła się przy Friedrichstraße 43 w Berlinie',
  ]);
});
test('Seria 4: rodzaj nijaki podmiotu przy pobycie i urazie dziecka', () => {
  const Z = '[DANE O ZDROWIU]';
  masked([
    ['Dziecko przebywało na oddziale kardiologii.', `Dziecko przebywało ${Z}.`],
    ['Dziecko złamało rękę na boisku.', `Dziecko ${Z} na boisku.`],
  ]);
  keep(['Przedsiębiorstwo przebywało w stanie upadłości przez dwa lata.', 'Dziecko złamało zabawkę kolegi.', 'Biuro przebywało na oddziale']);
});
test('Seria 4: nowe kotwice osób i adresów w długim tekście bez złamań wiersza: czas rośnie liniowo', () => {
  const units = [
    'Pani Halina Grzyb, zam. Rajbrot 214, zgłosiła; dr Lipa (ur. 1950) i p. A. Grzybem; ',
    'Henryk Pyka (PESEL 71052705656), Kleppingstraße 21, 44135 Dortmund; Szymon Formela (ur. 2019), ',
    'zam. ul. Głogowska 210/7, 60-104 Poznań; ul. Głogowska – temat; przy Głogowskiej; ',
  ];
  for (const u of units) {
    redactPII(u.repeat(200));
    const [small, big] = bestTimes(timeRedact, u.repeat(1000), u.repeat(8000), (a, b) => b < Math.max(a, 15) * 16, 1);
    // ośmiokrotnie dłuższy tekst: liniowo około 8×, kwadratowo około 64×
    expect(big, u).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);

// ——— Seria 4, poprawki po przeglądzie: kotwice tytułu, druku, tabel i adresów bez nadmaskowania ———
test('Seria 4 (poprawki): po tytule dziedzina studiów, zawód i punkt dokumentu zostają jawne', () => {
  keep([
    'Wymagane wykształcenie: mgr Administracji, mgr Ekonomii lub inż. Budownictwa.',
    'Wymagania: mgr Informatyki lub inż. Mechanik, mile widziane studia mgr Socjologii.',
    'Wykształcenie: mgr Prawa, mgr Zarządzania, inż. Rolnictwa.',
    'tytuł mgr Filologii Polskiej oraz dr Filozofii',
    'prof. Uczelni Anna ma zajęcia.',
    'Na spotkanie przybył dr Inżynier z Politechniki oraz mgr Farmaceuta.',
    'Wykład prowadził prof. Nadzwyczajny.',
    'Spotkanie z mgr Fizjoterapeutką.',
    'Badanie wykonał lek. med. Rezydent.',
    'Opinię wydał dr Honoris Causa.',
    'Szczegóły w regulaminie, zgodnie z p. Harmonogram realizacji zadań.',
    'Zgodnie z p. Zakres zamówienia oraz z p. Termin wykonania.',
    'Na podstawie p. Wymagania techniczne SIWZ wykonawca dostarczy sprzęt.',
    'Lista: p. Uwagi końcowe, p. Załączniki, p. Podpisy.',
    'Wg p. Regulaminu Rady, p. Statut obowiązuje od 2020 r.',
    'Zgodnie z p. Regulaminu wniosek odrzucono. Zgodnie z p. Harmonogramu prace ruszą.',
    'Klucze odebrała p. Sprzątaczka. Dokumenty przyjęła p. Recepcjonistka.',
    'W sekretariacie p. Stażystka wydała kopię. Wypłatę przygotowała p. Kasjerka.',
  ]);
  // nazwisko o kształcie nazwiska albo osoby z pisma po gołym „p.” dalej zakryte
  masked([
    ['Obecni: Stefan Kuc, Iwona Śliwa.\n– zadzwonić do GOPS (p. Kuc)', `Obecni: ${N}, ${N}.\n– zadzwonić do GOPS (p. ${N})`],
    ['Rozmowa z p. Kowalską o terminie.', `Rozmowa z p. ${N} o terminie.`],
  ]);
});
test('Regresja v0.50.0: kierunek studiów po tytule w wymaganiach i po „tytuł” zostaje jawny, osoba dalej zakryta', () => {
  keep([
    'Wymagane wykształcenie: mgr Ochrony Środowiska lub inż. Transportu.',
    'Kandydat posiada tytuł mgr Finansów i Rachunkowości.',
    'Wymagania: tytuł mgr Stosunków Międzynarodowych',
    'Wymagania: wykształcenie wyższe magisterskie na kierunku mgr Gospodarki Przestrzennej, mile widziane inż. Transportu.',
    'Wymagane wykształcenie: mgr Prawa lub mgr Administracji (preferowane).',
    'Absolwentka uzyskała stopień naukowy dr Nauk Rolniczych.',
  ]);
  masked([
    // kontekst przerwany czasownikiem albo osoba po nazwie: nazwisko spoza słownika dalej zakryte
    ['Wymagane dokumenty złożył mgr Lipa.', `Wymagane dokumenty złożył mgr ${N}.`],
    ['Kwalifikacje kandydata ocenił mgr Kłos.', `Kwalifikacje kandydata ocenił mgr ${N}.`],
    ['Specjalność: mgr Lipa prowadzi zajęcia.', `Specjalność: mgr ${N} prowadzi zajęcia.`],
    ['Wymagania: wykształcenie wyższe. Opinię podpisał mgr Kłos.', `Wymagania: wykształcenie wyższe. Opinię podpisał mgr ${N}.`],
    ['Absolwentka uzyskała tytuł mgr Finansów; promotorem był dr Lipa.', `Absolwentka uzyskała tytuł mgr Finansów; promotorem był dr ${N}.`],
    // nazwisko o kształcie nazwiska, imię z nazwiskiem i inicjał są osobą także w zdaniu o wymaganiach
    ['Wymagane wykształcenie: mgr Jan Kowalski nie spełnia wymagań.', `Wymagane wykształcenie: mgr ${N} nie spełnia wymagań.`],
    ['Sprawę prowadzi mgr Jan Kowalski, opinię wydała inż. Anna Nowak, konsultował dr Kowalski.', `Sprawę prowadzi mgr ${N}, opinię wydała inż. ${N}, konsultował dr ${N}.`],
    ['Kwalifikacje: mgr A. Lipa.', `Kwalifikacje: mgr ${N}.`],
  ]);
});
test('Regresja v0.46.24: nazwisko-słowo pospolite po tytule jest osobą, nazwa kierunku albo jednostki zostaje jawna', () => {
  // krótki rdzeń z końcówką „-ania”, „-ury”, „-ura” to nazwisko, nie przyrostek nazwy kierunku
  masked([
    ['Kwalifikacje: mgr Łania, specjalista.', `Kwalifikacje: mgr ${N}, specjalista.`],
    ['Opiekun praktyk kierunku Prawo: mgr Bury', `Opiekun praktyk kierunku Prawo: mgr ${N}`],
    ['Zajęcia prowadzi mgr Łania, a dyżur ma dr Bury.', `Zajęcia prowadzi mgr ${N}, a dyżur ma dr ${N}.`],
    ['Wniosek podpisała mgr inż. Łania.', `Wniosek podpisała mgr inż. ${N}.`],
    ['Recenzent: dr hab. Bury\nTelefon: 600 100 200', `Recenzent: dr hab. ${N}\nTelefon: [TELEFON]`],
    ['Rozmawiałem z mgr Burą.', `Rozmawiałem z mgr ${N}.`],
    ['Opiekun: mgr Bury Jan', `Opiekun: mgr ${N}`],
    ['Sprawę prowadzi dr Wilk, opinię wydał mgr inż. Sowa, badał lek. med. Kowal.', `Sprawę prowadzi dr ${N}, opinię wydał mgr inż. ${N}, badał lek. med. ${N}.`],
    ['Recenzent: dr hab. Mróz. Wykład prowadzi prof. Zając.', `Recenzent: dr hab. ${N}. Wykład prowadzi prof. ${N}.`],
    // tytuł z kropką w przypadku zależnym po przyimku: z inicjałem albo nazwiskiem zakrytym już w piśmie
    ['Spotkanie z dr. A. Burym i z mgr. K. Kłosem.', `Spotkanie z dr. ${N} i z mgr. ${N}.`],
    ['Kierownik: mgr Kłos. Spotkanie z mgr. Kłosem.', `Kierownik: mgr ${N}. Spotkanie z mgr. ${N}.`],
    ['Wniosek złożono u dr. hab. A. Lipy.', `Wniosek złożono u dr. hab. ${N}.`],
    ['Pismo podpisał mgr Ochrony Środowiska Jan Nowak.', `Pismo podpisał mgr Ochrony Środowiska ${N}.`],
  ]);
  keep([
    'Zatrudniono mgr Ochrony Środowiska.',
    'Zatrudniono mgr Stosunków Międzynarodowych na stanowisku referenta.',
    'Kierownik: dr Oddziału Chirurgii',
    'Ukończył studia, mgr Prawa, następnie aplikację.',
    'Posiada tytuł inż. Budownictwa, lic. Pedagogiki i dr nauk medycznych.',
    'Specjalizacja: mgr Zarządzania, inż. Żywienia, mgr Kultury, dr Architektury.',
    'Kierownik: mgr Infrastruktury',
    'Lekarz Weterynarii zalecił ograniczenie.',
    'Posiada tytuł mgr. Następnie pracował w urzędzie.',
    'Ubiega się o stopień dr. Pracę obronił w maju.',
    'Stanowisko: prof. Wizytujący, wcześniej prof. Emerytowany. Zatrudniony jako prof. Uczelni.',
    'Konsultacja: prof. Kardiologii. Pismo do mgr. Inspektora.',
  ]);
});
test('Kontrola: nazwisko-imiesłów po tytule, „prof.” ze stanowiskiem albo patronem, kierunek z przymiotnikiem, „dr.” bez uzgodnienia przypadka', () => {
  // imiesłów to też nazwisko („dr Gorący”, „dr Malowany”): po tytule naukowym dalej osoba
  masked([
    ['Opinię sporządził dr Gorący.', `Opinię sporządził dr ${N}.`],
    ['Zgodnie z opinią dr Gorącego z dnia 3 marca.', `Zgodnie z opinią dr ${N} z dnia 3 marca.`],
    ['Kierownik: mgr inż. Gorący', `Kierownik: mgr inż. ${N}`],
    ['Psycholog: mgr Gorąca', `Psycholog: mgr ${N}`],
    ['Lekarz: lek. med. Gorący', `Lekarz: lek. med. ${N}`],
    ['Biegły: dr Malowany', `Biegły: dr ${N}`],
    ['Opinia mgr Kowanego.', `Opinia mgr ${N}.`],
    ['Spotkanie przez dr. J. Lipę.', `Spotkanie przez dr. ${N}.`],
  ]);
  // po „prof.” osobą jest tylko wyraz o kształcie nazwiska: rodzaj profesury, stanowisko i patron zostają jawne
  keep([
    'Opiekun: prof. Senior',
    'Stanowisko: prof. Tytularny',
    'Wykład wygłosił prof. Gościnny z Wilna.',
    'Konsultacje u prof. Gościnnego odbywają się we wtorki.',
    'Na wydziale pracuje prof. Emeritus.',
    'prof. Junior przygotował raport.',
    'Kierownik: prof. Ordynariusz',
    'W zespole: prof. Zatrudniony na podstawie umowy.',
    'Spotkanie z prof. Seniorem odbędzie się jutro.',
    'Patronem szkoły jest prof. Religa.',
    'Patron: prof. Religa',
    'Pomnik prof. Chmury stanął na placu.',
    // rzeczownik odczasownikowy z przymiotnikiem w dopełniaczu to nazwa kierunku
    'Zatrudniono mgr Uczenia Maszynowego.',
    'Uzasadnienie: mgr Uczenia Maszynowego nie jest kierunkiem objętym naborem.',
    'Zatrudniono mgr Pisania Kreatywnego.',
    // „dr.”/„mgr.” po przyimku bez końcówki przypadka, którego przyimek wymaga: kropka kończy zdanie albo skrót
    'Termin konsultacji u mgr. Wtorek, godz. 10:00.',
    'Zgłosić się do mgr. Pokój 12.',
    'Kontakt: od dr. Wtorek do Piątek',
  ]);
  expect(redactPII('Pacjentka była na wizycie u dr. Następnie zgłosiła się do szpitala.').redacted).toContain('u dr. Następnie zgłosiła');
});
test('Kontrola: po „dr.”/„mgr.” z przyimkiem specjalizacja, funkcja i przymiotnik stanowiska zostają jawne', () => {
  // w tej pozycji stoi wyraz odmieniany jak nazwisko, więc bez kształtu nazwiska albo inicjału nie ma osoby
  keep([
    'Konsultacja z dr. Kardiologiem jest wymagana. Skierowano pacjenta do dr. Ortopedy.',
    'Uzgodniono z dr. Pediatrą termin szczepienia. Rozmowa z dr. Psychiatrą odbyła się 4 maja.',
    'Wizyta u dr. Ginekologa została odwołana. Zgłosił się do dr. Stomatologa.',
    'Wyniki omówiono z dr. Radiologiem, z dr. Onkologiem i z dr. Urologiem.',
    'Pacjent pozostaje pod dr. Laryngologiem.',
    'Spotkanie z dr. Naczelnym Lekarzem. Uzgodniono z mgr. Głównym Księgowym.',
    'Pismo do mgr. Starszego Referenta, kopia od dr. Głównego Specjalisty.',
    'Pacjentka była u dr. Rodzinnego w przychodni. Pacjent zgłosił się do dr. Pierwszego Kontaktu.',
    'Termin ustalono u dr. Prowadzącego leczenie, z dr. Wiceprzewodniczącym Rady i z mgr. Młodszym Specjalistą.',
    'Rozmowa z dr. Ordynatorem oddziału. Spotkanie z dr. Prorektorem ds. studenckich.',
    'Konsultacja z dr. Konsultantem wojewódzkim. Wizyta u dr. Weterynarza.',
    'Uczeń był u mgr. Logopedy. Konsultacja z mgr. Fizjoterapeutą.',
  ]);
  masked([['Rozmowa z dr. J. Lipą o wynikach.', `Rozmowa z dr. ${N} o wynikach.`]]);
});
test('Seria 4 (poprawki): spłaszczony druk bez wartości osoby zostaje jawny, nazwisko na końcu wiersza zakryte', () => {
  keep([
    'Nazwisko WIELKIMI LITERAMI Imię WIELKIMI LITERAMI PESEL',
    'Nazwisko NIE DOTYCZY Imię NIE DOTYCZY Data urodzenia',
    'Nazwisko rodowe JAK WYŻEJ Data urodzenia',
    'Nazwisko BRAK DANYCH PESEL',
    'Lp. Nazwisko PESEL Data urodzenia Adres zamieszkania',
    'Nazwisko NIP REGON Adres',
    'Nazwisko ŻADNE Imię BRAK PESEL',
    'Nazwisko RODO Adres',
  ]);
  masked([
    ['Imiona JAN Nazwisko KOWALSKI\nImiona PIOTR Nazwisko NOWAK Data urodzenia', `Imiona ${N} Nazwisko ${N}\nImiona ${N} Nazwisko ${N} Data urodzenia`],
  ]);
});
test('Seria 4 (poprawki): inicjały w komórce tabeli tylko w kolumnie osób', () => {
  masked([
    ['| Lp. | Procedura | Kod |\n| 1 | Niebieska Karta | NK |\n\nPani Natalia Kowalska złożyła wniosek.', `| Lp. | Procedura | Kod |\n| 1 | Niebieska Karta | NK |\n\nPani ${N} złożyła wniosek.`],
    ['| Wydział | Symbol |\n| Rozwoju Gospodarczego | RG |\nPani Renata Górska nadzoruje sprawę.', `| Wydział | Symbol |\n| Rozwoju Gospodarczego | RG |\nPani ${N} nadzoruje sprawę.`],
  ]);
});
test('Seria 4 (poprawki): nazwa mieszkańca kraju na początku zdania to podmiot ogólny', () => {
  masked([
    [
      'Pani Anna Polak złożyła wniosek. Polak chce zwykle mieszkać blisko pracy, wynika z badań CBOS.',
      `Pani ${N} złożyła wniosek. Polak chce zwykle mieszkać blisko pracy, wynika z badań CBOS.`,
    ],
  ]);
});
test('Seria 4 (poprawki): rok urodzenia w wyliczeniu w całości, kategoria sportowa jawna', () => {
  const D = '[DATA-URODZENIA]';
  masked([['Kowalscy, ur. 1960, 1962 mieszkają tu.', `${N}, ur. ${D}, ${D} mieszkają tu.`]]);
  keep(['Kategoria Żak (ur. 2014).']);
});
test('Seria 4 (poprawki): pobyt zwierzęcia w placówce weterynaryjnej jawny', () => {
  keep(['Szczenię przebywało w klinice weterynaryjnej.', 'Zwierzę przebywało w szpitalu weterynaryjnym.', 'Kot przebywał w klinice weterynaryjnej.']);
});
test('Seria 4 (poprawki): adres zagraniczny tylko osoby i w całości', () => {
  keep([
    'Adres strony: dostępny całą dobę. Monitoring 24 godziny na dobę, Catering 25 osób.',
    'Mieszkańcy otrzymali informację: Monitoring 24 h, Mentoring 3 razy w tygodniu.',
    'Oferta pracy: Mieszkanie służbowe 2-pokojowe, Monitoring 24h, Catering 3 posiłki.',
    'Ambasada RP w Londynie, adres: 47 Portland Place, London W1B 1JH.',
    'Muzeum Pergamońskie, pod adresem Bodestraße 1, jest otwarte.',
    'Biuro Polonii w Wiedniu, adres: Rennweg 1. Instytut Polski w Berlinie, adres: Burgstraße 27.',
    'Polska Misja Katolicka, pod adresem Hauptstraße 12',
    'Konsulat Generalny RP w Berlinie, adres: Kurfürstenstraße 12.',
  ]);
  masked([
    ['Jan Kowalski pracuje w Berlinie, adres firmy: Friedrichstraße 43.', `${N} pracuje w Berlinie, adres firmy: Friedrichstraße 43.`],
    ['Pan Jan Nowak, PESEL 85010112345. Mieszkanie przy Leopoldstraße 12 wynajmuje.', `Pan ${N}, PESEL [PESEL]. Mieszkanie przy Leopoldstraße 12 wynajmuje.`],
    ['Pan Jan Nowak, zamieszkały w Berlinie, Kurfürstenstraße 12-14, PESEL 85010112345.', `Pan ${N}, zamieszkały w [MIEJSCOWOŚĆ], [ADRES], PESEL [PESEL].`],
    ['Pani Ewa Wolny, zamieszkała w Monachium, Gartenstraße 18/3, tel. 600 100 200.', `Pani ${N}, zamieszkała w Monachium, [ADRES], tel. [TELEFON].`],
    ['Mr John Wiśniewski, address: Flat 3, 14 Elm Road, Reading, RG1 5AB.', `Mr ${N}, address: [ADRES].`],
  ]);
});
test('Seria 4 (poprawki): adres instytucji we wsi osoby i ulica publiczna zostają jawne', () => {
  masked([
    [
      'Pani Anna Wrona, zam. Rajbrot 214.\nKościół parafialny (Rajbrot 1) zaprasza na odpust. Szkoła, Rajbrot 50, ogłasza nabór.',
      `Pani ${N}, zam. [ADRES].\nKościół parafialny (Rajbrot 1) zaprasza na odpust. Szkoła, Rajbrot 50, ogłasza nabór.`,
    ],
    [
      'Urząd Gminy Lipnica\nLipnica 1\n34-200 Lipnica\n\nJan Kowalski, zam. Lipnica 12.\nProszę o kontakt z urzędem (Urząd Gminy, Lipnica 1).',
      `Urząd Gminy Lipnica\nLipnica 1\n34-200 Lipnica\n\n${N}, zam. [ADRES].\nProszę o kontakt z urzędem (Urząd Gminy, Lipnica 1).`,
    ],
    ['Pani Anna Nowak, zam. Rajbrot 214, i Gmina Lipnica Murowana, Rajbrot 1, zawarły umowę.', `Pani ${N}, zam. [ADRES], i Gmina Lipnica Murowana, Rajbrot 1, zawarły umowę.`],
    [
      'Jan Kowalski zam. ul. Kościuszki 3 w Lublinie. Pomnik przy Kościuszki odsłonięto. Rondo na Kościuszki zamknięte.',
      `${N} zam. [ADRES] w [MIEJSCOWOŚĆ]. Pomnik przy Kościuszki odsłonięto. Rondo na Kościuszki zamknięte.`,
    ],
    ['Jan Kowalski, zam. ul. Kościuszki 5, Kraków.\nRemont ul. Kościuszki zakończy się w maju.', `${N}, zam. [ADRES], [MIEJSCOWOŚĆ].\nRemont ul. Kościuszki zakończy się w maju.`],
    // „zam.” przy sztukach towaru to zamówienie
    ['Odbiorca Jan Kowalski, zam. Biurko 2, szt. 5.', `Odbiorca ${N}, zam. Biurko 2, szt. 5.`],
  ]);
});
test('Seria 4 (poprawki): długi odstęp po etykiecie zamieszkania i daty urodzenia: czas liniowy', () => {
  // marker miejsca zamieszkania przed miastem (RE_CITY_RESIDENCE) ze spacjami i z TAB-ami
  const heads: [string, string][] = [
    ['Jan Kowalski zamieszkały', ' '],
    ['Jan Kowalski zameldowany', '	'],
    ['Adres zamieszkania', ' '],
    ['Data urodzenia', ' '],
  ];
  for (const [head, gap] of heads) {
    const [small, big] = bestTimes(timeRedact, `${head}${gap.repeat(2000)}x`, `${head}${gap.repeat(16000)}x`, (a, b) => b < Math.max(a, 15) * 16, 1);
    expect(big, head).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);

test('tabela z separatorem i długim ciągiem odstępów w komórce: czas liniowy', () => {
  const shapes = [
    (n: number) => `Imię | Nazwisko | PESEL\nJan | "Kowalski${' '.repeat(n)}x" | 44051401359`,
    (n: number) => `Imię | Nazwisko | PESEL\nJan | Kowalski${' '.repeat(n)}x | 44051401359`,
    (n: number) => `Imię\tNazwisko\tPESEL\nJan\tKowalski${'\t'.repeat(n)}x\t44051401359`,
    (n: number) => `Imię;Nazwisko;PESEL\nJan;Kowalski${' '.repeat(n)}x;44051401359`,
  ];
  for (const shape of shapes) {
    redactPII(shape(200));
    const [t1, t4] = bestTimes(timeRedact, shape(5000), shape(20000), 6);
    expect(t4 / t1, shape(10).slice(0, 30)).toBeLessThan(6);
  }
  // cudzysłowy wokół komórki dalej znikają z wartości
  expect(redactPII('Imię;Nazwisko;PESEL\n"Jan";"Kowalski";44051401359').redacted).toBe('Imię;Nazwisko;PESEL\n"[IMIĘ I NAZWISKO]";"[IMIĘ I NAZWISKO]";[PESEL]');
}, LIMIT_TESTU_CZASU);

test('Regresja v0.50.0: nazwisko-rzeczownik po tytule w zdaniu o kwalifikacjach to osoba, nie kierunek studiów', () => {
  masked([
    ['Kwalifikacje: mgr Pszczoła, mgr inż. Wierzba.', `Kwalifikacje: mgr ${N}, mgr inż. ${N}.`],
    ['Kwalifikacje: mgr Malina, mgr Kruk.', `Kwalifikacje: mgr ${N}, mgr ${N}.`],
    ['Opiekun kierunku mgr Lipa.', `Opiekun kierunku mgr ${N}.`],
    ['Promotor pracy z kierunku Pedagogika: dr Kos.', `Promotor pracy z kierunku Pedagogika: dr ${N}.`],
    ['Wymagane kwalifikacje posiada mgr Lipa.', `Wymagane kwalifikacje posiada mgr ${N}.`],
  ]);
  keep(['Wymagane wykształcenie: mgr Zarządzania lub mgr Budownictwa.', 'Kwalifikacje: mgr Pedagogiki, mgr Psychologii.']);
});

test('Starosta z przymiotnikiem powiatu, który jest też nazwiskiem, to organ', () => {
  keep([
    'Starosta Nowodworski informuje o wyłożeniu do wglądu projektu operatu ewidencyjnego.',
    'Starosta Ostrowski wydał decyzję.',
    'Wniosek skierowano do Starosty Bielskiego.',
  ]);
  // poza „Starosta” to dalej nazwisko
  masked([
    ['Pan Adam Nowodworski złożył wniosek.', `Pan ${N} złożył wniosek.`],
    ['Wojewoda Ostrowski wydał decyzję.', `Wojewoda ${N} wydał decyzję.`],
  ]);
});

test('Regresja: nazwisko w dopełniaczu albo przymiotnikowe po tytule w zdaniu o kwalifikacjach to osoba', () => {
  masked([
    ['Kwalifikacje: mgr Sowy i mgr Kani.', `Kwalifikacje: mgr ${N} i mgr ${N}.`],
    ['Wymagane kwalifikacje: mgr Kozy, inż. Pszczoły.', `Wymagane kwalifikacje: mgr ${N}, inż. ${N}.`],
    ['Kwalifikacje: mgr Bąku, mgr Raczy.', `Kwalifikacje: mgr ${N}, mgr ${N}.`],
    ['Kwalifikacje: mgr Biały i mgr Siwy.', `Kwalifikacje: mgr ${N} i mgr ${N}.`],
    ['Kierownik specjalizacji: dr Siwy.', `Kierownik specjalizacji: dr ${N}.`],
    ['Kwalifikacje: mgr Łysy, dr Kudłaty.', `Kwalifikacje: mgr ${N}, dr ${N}.`],
  ]);
  keep(['Wymagane wykształcenie: mgr Ekonomii lub mgr Pedagogiki.', 'Wymagane wykształcenie: mgr Kultury Fizycznej lub mgr Medycyny.']);
});

test('Regresja: Starosta z przymiotnikiem-nazwiskiem i samym imieniem za nim to osoba w szyku nazwisko i imię', () => {
  masked([
    ['Starosta Makowski Jan przyjął interesantów.', `Starosta ${N} przyjął interesantów.`],
    ['Starosta Lipski Andrzej przyjął.', `Starosta ${N} przyjął.`],
  ]);
  keep(['Starosta Makowski przyjął interesantów.']);
});

test('Regresja v0.50.0: dopełniacz nazwiska po tytule w zdaniu o kwalifikacjach to osoba, kierunek wielowyrazowy jawny', () => {
  masked([
    ['Kwalifikacje mgr Czarnego w zakresie BHP potwierdzono.', `Kwalifikacje mgr ${N} w zakresie BHP potwierdzono.`],
    ['Specjalizacja mgr Sroki w zakresie fizjoterapii.', `Specjalizacja mgr ${N} w zakresie fizjoterapii.`],
    ['Zgodnie z kwalifikacjami mgr Cichej, powierzono jej stanowisko.', `Zgodnie z kwalifikacjami mgr ${N}, powierzono jej stanowisko.`],
    ['Kwalifikacje mgr Sroki i inż. Kurki są wystarczające.', `Kwalifikacje mgr ${N} i inż. ${N} są wystarczające.`],
    ['Wykształcenie mgr Białej, inż. Czarnego oraz dr Wesołego spełnia wymagania.', `Wykształcenie mgr ${N}, inż. ${N} oraz dr ${N} spełnia wymagania.`],
    ['Komisja sprawdziła kwalifikacje mgr Rybki, mgr Pałki oraz inż. Kmiecia.', `Komisja sprawdziła kwalifikacje mgr ${N}, mgr ${N} oraz inż. ${N}.`],
    ['Kwalifikacje zawodowe mgr Sroki i mgr Kmiecia zostały zweryfikowane.', `Kwalifikacje zawodowe mgr ${N} i mgr ${N} zostały zweryfikowane.`],
    ['Wymagane kwalifikacje: mgr Kulki, mgr Zięcia', `Wymagane kwalifikacje: mgr ${N}, mgr ${N}`],
    ['Kwalifikacje mgr Sroki.', `Kwalifikacje mgr ${N}.`],
  ]);
  keep([
    'Wymagane wykształcenie: mgr Fizyki lub mgr Informatyki.',
    'Wymagania: mgr Wychowania Fizycznego',
    'Wymagania: wykształcenie wyższe na kierunku mgr Gospodarki Przestrzennej.',
  ]);
});

test('Regresja v0.50.0: Starosta z przymiotnikiem-nazwiskiem i imieniem w innym przypadku, po przecinku, w nawiasie albo z inicjałem to osoba', () => {
  masked([
    // inicjał imienia za maską też pod maską (klasa „Pan Jan K.”, finalize.ts RE_MASK_THEN_INITIAL)
    ['Starosta Makowski T. przyjął.', `Starosta ${N} przyjął.`],
    ['Starosta Dąbrowski, Tomasz, przyjął skargę.', `Starosta ${N}, Tomasz, przyjął skargę.`],
    ['Starosta Dąbrowski (Tomasz) przyjął skargę.', `Starosta ${N} (${N}) przyjął skargę.`],
    ['Starosty Makowskiego Jana nie było na sesji.', `Starosty ${N} nie było na sesji.`],
    ['Starostę Dąbrowskiego Jana poinformowano.', `Starostę ${N} poinformowano.`],
    ['Spotkanie ze Starostą Ostrowskim Adamem.', `Spotkanie ze Starostą ${N}.`],
  ]);
  keep(['Starosta Ostrowski, Wójt Gminy i Burmistrz podpisali porozumienie.', 'Starosta Ostrowski (powiat ostrowski) ogłasza nabór.']);
});

test('Regresja v0.50.0: przymiotnik każdego powiatu, który jest też nazwiskiem, po „Starosta” to organ', () => {
  keep([
    'Wniosek należy złożyć do Starosty Brzozowskiego w terminie 14 dni.',
    'Starosta Janowski ogłasza nabór.',
    'Starosta Tucholski ogłasza nabór.',
    'Starosta Chełmiński ogłasza nabór.',
    'Starosta Namysłowski ogłasza nabór.',
    'Obwieszczenie Starosty Strzeleckiego.',
    'Staroście Lubańskiemu przekazano wniosek.',
    'STAROSTA JANOWSKI podaje do wiadomości.',
  ]);
  masked([['Pan Jan Brzozowski złożył wniosek.', `Pan ${N} złożył wniosek.`]]);
});

test('Regresja: nazwisko na -nia po tytule w zdaniu o kwalifikacjach to osoba, dopełniacz na -anie/-enie to kierunek', () => {
  masked([
    ['Kwalifikacje zawodowe posiada mgr Wiśnia, zatrudniona od 2019 r.', `Kwalifikacje zawodowe posiada mgr ${N}, zatrudniona od 2019 r.`],
    ['Wykształcenie wyższe posiada mgr Wiśnia.', `Wykształcenie wyższe posiada mgr ${N}.`],
    ['Specjalność: dr Wiśnia.', `Specjalność: dr ${N}.`],
    ['Wymagane wykształcenie posiadają mgr Kania i inż. Sarnia.', `Wymagane wykształcenie posiadają mgr ${N} i inż. ${N}.`],
  ]);
  keep(['Wymagane wykształcenie: mgr Zarządzania lub mgr Żywienia.', 'Wymagane wykształcenie: mgr Wychowania Fizycznego.']);
});

test('imię z inicjałem nazwiska po zwrocie, roli i w wyliczeniu: cała osoba pod maską, bez jawnej litery', () => {
  masked([
    ['Pan Jan K. złożył wniosek o zasiłek.', `Pan ${N} złożył wniosek o zasiłek.`],
    ['Opiekunem jest Pan Jan K.', `Opiekunem jest Pan ${N}.`],
    ['Opiekunem jest Pan Jan K.\nDalej bez zmian.', `Opiekunem jest Pan ${N}.\nDalej bez zmian.`],
    ['Zgłoszenie przyjęła Pani Maria S. z działu kadr.', `Zgłoszenie przyjęła Pani ${N} z działu kadr.`],
    ['Rozmawiałem z panem Krzysztofem B. wczoraj.', `Rozmawiałem z panem ${N} wczoraj.`],
    ['Dziecko Zuzanna P. uczęszcza do przedszkola.', `Dziecko ${N} uczęszcza do przedszkola.`],
    ['Pani Anna Kowalska i Pan Jan K. stawili się.', `Pani ${N} i Pan ${N} stawili się.`],
    ['Pan Jan K.-W. odmówił podpisu.', `Pan ${N} odmówił podpisu.`],
    ['W spotkaniu uczestniczyli: Jan K., Anna N. oraz Piotr W.', `W spotkaniu uczestniczyli: ${N}, ${N} oraz ${N}.`],
    ['Sporządził: Tomasz Z.', `Sporządził: ${N}.`],
  ]);
  // Forma prawna i skrót po masce nie są inicjałem nazwiska; cytat inicjałami bez imienia zostaje.
  masked([
    ['Pełnomocnikiem jest Pan Jan Kowalski S.A. nie jest stroną.', `Pełnomocnikiem jest Pan ${N} S.A. nie jest stroną.`],
    ['Pan Jan Kowalski P.O. Box 12.', `Pan ${N} P.O. Box 12.`],
  ]);
  keep(['Jak pisała J. K. Rowling, magia istnieje.', 'Mieszka przy ul. Kwiatowej, a spółka działa jako Sp. k.']);
});

test('siedziba organu z ustawy, komórki pod nazwą jednostki i spółki kapitałowej jawna, adres osoby zakryty', () => {
  const kept: [string, string[]][] = [
    // organ z ustawy jako człon mocny (zakład karny, areszt śledczy, rzecznicy, komisja alkoholowa)
    ['Areszt Śledczy w Radomiu\nul. Kozienicka 1, 26-600 Radom\ntel. 48 360 00 00', ['ul. Kozienicka 1', '26-600 Radom', '48 360 00 00']],
    ['ZAKŁAD KARNY W RAWICZU\nul. 3 Maja 1, 63-900 Rawicz', ['ul. 3 Maja 1', '63-900 Rawicz']],
    ['RZECZNIK PRAW PACJENTA\nul. Młynarska 46, 01-171 Warszawa', ['ul. Młynarska 46', '01-171']],
    ['Może Pani zwrócić się do Rzecznika Praw Dziecka (ul. Chocimska 6, 00-791 Warszawa).', ['ul. Chocimska 6', '00-791']],
    ['Miejska Komisja Rozwiązywania\nProblemów Alkoholowych w Częstochowie\nul. Waszyngtona 5', ['ul. Waszyngtona 5']],
    // komórka w kształcie nazwy pod nazwą stopnia 2
    ['SPÓŁDZIELNIA MIESZKANIOWA „ZORZA” W KOLE\nAdministracja Osiedla „Wschód”\nul. Polna 2, 62-600 Koło', ['ul. Polna 2', '62-600 Koło']],
    ['Miejskie Przedsiębiorstwo Gospodarki Mieszkaniowej w Chełmie\nAdministracja Osiedla nr 3 „Śródmieście”\nul. Lwowska 12A', ['ul. Lwowska 12A']],
    // spółka kapitałowa
    ['MPK „Sokół” Sp. z o.o.\nul. Polna 1, 62-600 Koło', ['ul. Polna 1', '62-600 Koło']],
    ['ABC-TRANS S.A.\nul. Polna 2', ['ul. Polna 2']],
    // podpis: funkcja, osoba, jednostka, adres
    ['Inspektor\nAnna Nowak\nUrząd Gminy Koło\nul. Polna 1, 62-600 Koło', ['ul. Polna 1', '62-600 Koło']],
    ['Kurator zawodowy\nEwa Kret\nZespół Kuratorskiej Służby Sądowej przy Sądzie Rejonowym w Lublinie\nul. Boczna 13', ['ul. Boczna 13']],
    // dopełniacz liczby mnogiej przy mocnym członie to nazwa, nie właściciel
    ['Wydział Ewidencji Pojazdów i Kierowców\nul. Polna 1', ['ul. Polna 1']],
    ['Referat Opłat i Składek\nul. Polna 1', ['ul. Polna 1']],
    ['Wydział Kontroli Płatników Składek\nul. Wyzwolenia 9', ['ul. Wyzwolenia 9']],
    // „w siedzibie” z miejscowością w nazwie
    ['Spotkanie w siedzibie Filii nr 2 Biblioteki w Kole, ul. Polna 1', ['ul. Polna 1']],
    ['Wezwanie do stawienia się w siedzibie Placówki Terenowej KRUS w Kraśniku, ul. Narutowicza 6', ['ul. Narutowicza 6']],
  ];
  for (const [t, parts] of kept) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).toContain(p);
  }
  const hidden: [string, string[]][] = [
    ['Pani\nAnna Nowak\nAdministracja Budynku\nul. Polna 2', ['ul. Polna 2', 'Nowak']],
    ['Rzecznik prasowy Jan Kowalski\nul. Polna 2', ['ul. Polna 2', 'Kowalski']],
    ['Pani mieszka przy ul. Polnej 2 w Kole.', ['ul. Polnej 2']],
    ['Anna Nowak, Jan Nowak s.c.\nul. Polna 3', ['ul. Polna 3']],
    ['Jan Kowalski Sp. z o.o. w organizacji\nul. Polna 4', ['ul. Polna 4', 'Kowalski']],
    ['Anna Nowak\nUrząd Gminy Koło\nul. Polna 3', ['ul. Polna 3']],
    ['Biuro Rachunkowe Nowak\nul. Polna 3', ['ul. Polna 3', 'Nowak']],
    ['Spotkanie w siedzibie Gabinetu Kosmetycznego w Kole, ul. Polna 3', ['ul. Polna 3']],
    // kurator społeczny i sam „Rzecznik” nie robią z adresu siedziby
    ['Kurator społeczny\nAnna Nowak\nUrząd Gminy Koło\nul. Polna 3', ['ul. Polna 3']],
    ['Rzecznik\nul. Polna 5', ['ul. Polna 5']],
  ];
  for (const [t, parts] of hidden) {
    const r = redactPII(t).redacted;
    for (const p of parts) expect(r, t).not.toContain(p);
  }
});

test('przymiotnik na -ski w przypadku zależnym w nazwie własnej jawny, nazwisko w tej formie zakryte', () => {
  for (const t of [
    'Pismo przekazano do Zespołu Kuratorskiej Służby Sądowej.',
    'Pracuje w Zespole Kuratorskiej Służby Sądowej nr 3.',
    'Spotkanie odbyło się w Galerii Bałtyckiej.',
    'Kupiłem buty w Galerii Jurajskiej.',
    'Przedstawiciel Wojewódzkiej Komisji Lekarskiej był obecny.',
    'Mąż jest zatrudniony w Spółdzielni Mleczarskiej „Podlasie” w Zambrowie.',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
  // Nazwisko: zwrot, pokrewieństwo albo imię przed nim, początek zdania, czasownik na początku zdania,
  // nazwisko ze słownika albo rzeczownik nieuzgodniony za nim.
  for (const [t, surname] of [
    ['Rozmawiałem z Pani Kowalskiej sąsiadką.', 'Kowalskiej'],
    ['Wezwano świadka Annę Kowalską oraz Marii Kowalskiej siostrę.', 'Kowalskiej'],
    ['Sąsiadki Nowickiej nie było w domu.', 'Nowickiej'],
    ['Wczoraj rozmawiałem z Teściową Sosnowską o mieszkaniu.', 'Sosnowską'],
    ['Dzieci przebywają u Ciotki Sosnowskiej Grażyny.', 'Sosnowskiej'],
    ['Wezwano Sosnowską Pocztą do stawienia się.', 'Sosnowską'],
    ['Sosnowskiej Komisja nie przesłuchała.', 'Sosnowskiej'],
    ['Kurator rozmawiał z Wnuczką Sosnowską oraz z Matką Lipską.', 'Lipską'],
    ['Spór dotyczył Lokatorki Sosnowskiej i jej syna.', 'Sosnowskiej'],
    ['W Galerii Sosnowskiej odbyła się wystawa Bożeny Lipskiej.', 'Lipskiej'],
  ]) {
    expect(redactPII(t).redacted, t).not.toContain(surname);
  }
});

// Tabele z wierszem, który nie ma tylu komórek co nagłówek: separator w tekście ostatniej kolumny,
// kolumny wyrównane spacjami z łamanymi komórkami i dwuwierszowym nagłówkiem, siatka „---+---”.
test('tabela: nadmiarowe komórki CSV wracają do ostatniej kolumny tekstu, wiersz nie kończy tabeli', () => {
  for (const [input, want] of [
    [
      'nazwisko;imie;data_ur;uwagi\nWrona;Celina;12.03.1980;spóźnia się; ma dwoje dzieci',
      'nazwisko;imie;data_ur;uwagi\n[IMIĘ I NAZWISKO];[IMIĘ I NAZWISKO];[DATA-URODZENIA];spóźnia się; ma dwoje dzieci',
    ],
    [
      'nazwisko;imie;uwagi\nKos;Marta;a; b; c\nNowak;Jan;brak',
      'nazwisko;imie;uwagi\n[IMIĘ I NAZWISKO];[IMIĘ I NAZWISKO];a; b; c\n[IMIĘ I NAZWISKO];[IMIĘ I NAZWISKO];brak',
    ],
    [
      'nazwisko\timie\tuwagi\nKos\tMarta\ta\tb\nNowak\tJan\tbrak',
      'nazwisko\timie\tuwagi\n[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\ta\tb\n[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\tbrak',
    ],
  ]) {
    expect(redactPII(input).redacted, input).toBe(want);
  }
  for (const t of [
    'produkt;cena;uwagi\nMleko;3,20;promocja; do piątku',
    'ulica;numer;uwagi\nLipowa;5;remont; od maja',
    // PESEL bez sumy kontrolnej: pierwsze komórki nie pasują do kolumn, wiersz odpada w całości
    'nazwisko;imie;PESEL;uwagi\nWrona;Celina;12345678901;a; b',
    // ostatnia kolumna to dana osoby, nie wolny tekst
    'nazwisko;uwagi;imie\nWrona;a;b;Celina',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
});

test('tabela wyrównana spacjami: kolumny po zakresach nagłówka, wiersz kontynuacji i drugi wiersz nagłówka', () => {
  for (const [input, want] of [
    [
      'Lp. Nazwisko i imię    Data ur.\n                        (rrrr)\n1   SROKA Teodor         O4.O5.1961',
      'Lp. Nazwisko i imię    Data ur.\n                        (rrrr)\n1   [IMIĘ I NAZWISKO]         [DATA-URODZENIA]',
    ],
    [
      'Lp. Nazwisko i imię    Data ur.     Adres\n1   Lis Ida    12.02.1990   ul. Polna 3\n                            Gdańsk\n2   Kot Ewa    01.01.1985   brak',
      'Lp. Nazwisko i imię    Data ur.     Adres\n1   [IMIĘ I NAZWISKO]    [DATA-URODZENIA]   [ADRES]\n                            [MIEJSCOWOŚĆ]\n2   [IMIĘ I NAZWISKO]    [DATA-URODZENIA]   brak',
    ],
    [
      'Lp.  Imię i nazwisko /   Data ur. / wiek    Uwagi\n     pseudonim\n1.   Jan Kowal           O2.06.1949         brak',
      'Lp.  Imię i nazwisko /   Data ur. / wiek    Uwagi\n     pseudonim\n1.   [IMIĘ I NAZWISKO]           [DATA-URODZENIA]         brak',
    ],
    [
      'Lp. Data          Nazwisko i imię    Data ur.      Wynik\n1   O3.11 21:40   KOS Jan                         1,38\n                  PESEL brak\n2   O7.11 O2:15   KOS Adam           O3.1O.197O   1,12',
      'Lp. Data          Nazwisko i imię    Data ur.      Wynik\n1   O3.11 21:40   [IMIĘ I NAZWISKO]                         1,38\n                  PESEL brak\n2   O7.11 O2:15   [IMIĘ I NAZWISKO]           [DATA-URODZENIA]   1,12',
    ],
  ]) {
    expect(redactPII(input).redacted, input).toBe(want);
  }
  for (const t of ['Linia   Odjazd   Kierunek\n12      08:15    Dworzec Główny', 'Rok    Liczba osób\n2025   418']) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
});

test('tabela z siatką „---+---”: telefon z literą OCR w kolumnie telefonu', () => {
  for (const [input, want] of [
    ['| Imię i nazwisko | Telefon |\n| Ewa Lis | 7O2 118 9O3 |', '| Imię i nazwisko | Telefon |\n| [IMIĘ I NAZWISKO] | [TELEFON] |'],
    [
      ' Lp | Imię i nazwisko | Telefon\n----+-----------------+------------\n 1  | Ewa Lis         | 7O2 118 9O3',
      ' Lp | Imię i nazwisko | Telefon\n----+-----------------+------------\n 1  | [IMIĘ I NAZWISKO]         | [TELEFON]',
    ],
  ]) {
    expect(redactPII(input).redacted, input).toBe(want);
  }
});

test('pole formularza bez dwukropka w wierszu wyrównanym spacjami', () => {
  for (const [input, want] of [
    ['Imię ojca        Bogdan', 'Imię ojca        [IMIĘ I NAZWISKO]'],
    ['Nazwisko         Gołąb\nImię             Ida', 'Nazwisko         [IMIĘ I NAZWISKO]\nImię             [IMIĘ I NAZWISKO]'],
    ['Imiona rodziców        Zenon, Jadwiga', 'Imiona rodziców        [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO]'],
    ['Nazwisko         Gołąb\r\nImię             Ida\r\n', 'Nazwisko         [IMIĘ I NAZWISKO]\r\nImię             [IMIĘ I NAZWISKO]\r\n'],
    // nagłówek tabeli z kolumną spoza słownika pól: „Klasa” nie jest wartością pola „Nazwisko”
    ['Nazwisko    Klasa\nKowalska    3b', 'Nazwisko    Klasa\n[IMIĘ I NAZWISKO]    3b'],
  ]) {
    expect(redactPII(input).redacted, input).toBe(want);
  }
  for (const t of [
    'Imiona rodziców        (wypełnia urząd)',
    // jedno imię spoza słownika bez innego pola obok
    'Imię        Ida',
    // trzy komórki w wierszu z TAB-em to wiersz tabeli, nie pole
    'Imię i nazwisko\tLokal\tTelefon\nUlica\tAdama\tMickiewicza',
  ]) {
    expect(redactPII(t).redacted, t).toBe(t);
  }
});

test('tabela wyrównana spacjami i CSV z nadmiarowymi komórkami: czas liniowy', () => {
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s);
    return performance.now() - t0;
  };
  const aligned = (n: number): string =>
    `Lp. Nazwisko i imię    Data ur.      Uwagi\n${Array.from({ length: n }, (_, i) => `${i + 1}   Kowal Jan          O3.1O.197O    brak${' '.repeat(40)}x\n                                    ciąg dalszy`).join('\n')}`;
  const csv = (n: number): string => `nazwisko;imie;data_ur;uwagi\n${Array.from({ length: n }, () => 'Wrona;Celina;12.03.1980;a; b; c').join('\n')}`;
  for (const gen of [aligned, csv]) {
    const [t1, t4] = bestTimes(time, gen(2000), gen(8000), 6);
    expect(t4 / t1).toBeLessThan(6);
  }
}, LIMIT_TESTU_CZASU);

// ── Audyt poprawek seria 5, runda 1 (2026-12-06): inicjał nazwiska po masce i koszt adresów e-mail ──
test('Audyt r1 poz. 28: inicjał nazwiska po „Pan/Pani” w innym zapisie znika razem z osobą', () => {
  masked([
    ['Pan Jan K zgłosił się do ośrodka.', `Pan ${N} zgłosił się do ośrodka.`],
    ['Pani Anna Kowalska-N. zgłosiła się do ośrodka.', `Pani ${N} zgłosiła się do ośrodka.`],
    ['Pani Anna Kowalska-N.', `Pani ${N}.`],
  ]);
  // jednoliterowy przyimek albo spójnik po masce to początek zdania, a spółka po firmie zostaje
  masked([
    ['Pan Jan Kowalski W tym roku nie pracował.', `Pan ${N} W tym roku nie pracował.`],
    ['Pan Jan Kowalski A potem wyszedł.', `Pan ${N} A potem wyszedł.`],
    ['Firma Jan Kowalski S.A. działa.', `Firma ${N} S.A. działa.`],
  ]);
});
test('Audyt r1 poz. 30: etykieta NIP, REGON albo KRS z długim ciągiem spacji bez wartości: czas rośnie liniowo', () => {
  const u = `Urząd Gminy Firlej\nul. Szkolna 1, 21-136 Firlej\nREGON${' '.repeat(250)}\nNIP ${' '.repeat(250)}, REGON 431019514\n`;
  redactPII(u.repeat(20));
  const [small, big] = bestTimes(timeRedact, u.repeat(40), u.repeat(320), (a, b) => b < Math.max(a, 15) * 16, 1);
  expect(big).toBeLessThan(Math.max(small, 15) * 16);
}, LIMIT_TESTU_CZASU);
test('Audyt r1 poz. 31 i 32: wiele różnych skrzynek w piśmie i w jednym wierszu: czas rośnie liniowo', () => {
  const mails = (n: number, sep: string): string => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(`dzial${i}@${['pcpr', 'mops', 'gops', 'oik', 'sds'][i % 5]}${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i >> 5) % 26))}.pl`);
    return `Powiatowe Centrum Pomocy Rodzinie w Łomży\nul. Długa 1, 18-400 Łomża\n${out.join(sep)}\n`;
  };
  for (const sep of ['\n', ', ']) {
    redactPII(mails(50, sep));
    const [small, big] = bestTimes(timeRedact, mails(150, sep), mails(1200, sep), (a, b) => b < Math.max(a, 15) * 16, 1);
    expect(big, JSON.stringify(sep)).toBeLessThan(Math.max(small, 15) * 16);
  }
}, LIMIT_TESTU_CZASU);

test('Audyt r2 poz. 11, 12, 21 i 32: skrzynka z inicjałem i krótkim nazwiskiem, inicjały z łącznikiem, telefon OCR po „Kontakt”, „do córki” i za nawiasem godzin', () => {
  const N = '[IMIĘ I NAZWISKO]';
  for (const [t, want] of [
    ['Od: Ewa Kot <ekot@krakow.sr.gov.pl>', `Od: ${N} <[EMAIL]>`],
    ['Od: Igor Lis <ilis@ug.gov.pl>', `Od: ${N} <[EMAIL]>`],
    ['Od: Adam Kot <akot@krakow.sr.gov.pl>', `Od: ${N} <[EMAIL]>`],
    ['Pani Ewa Lis\nkurator zawodowy\ntel. 12 619 55 21, e-mail: elis@krakow.sr.gov.pl', `Pani ${N}\nkurator zawodowy\ntel. [TELEFON], e-mail: [EMAIL]`],
    ['Pani Anna N.-Kowalska złożyła wniosek.', `Pani ${N} złożyła wniosek.`],
    ['Uczennica Zofia K.-N. z klasy 2a.', `Uczennica ${N} z klasy 2a.`],
    ['Wnioskodawczyni Anna K.-N. wnosi o zasiłek.', `Wnioskodawczyni ${N} wnosi o zasiłek.`],
    ['Uczeń Kacper Z.-W. z klasy 3b otrzymał upomnienie.', `Uczeń ${N} z klasy 3b otrzymał upomnienie.`],
    ['Kontakt: 6O1 2l3 444', `Kontakt: [TELEFON]`],
    ['Kontakt do syna: 6O1 2l3 444', `Kontakt do syna: [TELEFON]`],
    ['tel. do córki 5O1 236 884', `tel. do córki [TELEFON]`],
    ['tel. do córki (Anna) 5O1 236 884', `tel. do córki (${N}) [TELEFON]`],
    ['Nr kontaktowy (siostra) 6O1 2l3 444', `Nr kontaktowy (siostra) [TELEFON]`],
    ['Tel. 6O1 234 567 (pon.-pt.), 6O2 345 678 (sob.), Nr konta 12 1O2O 3O4O 5O6O 7O8O 9O1O 1112', `Tel. [TELEFON] (pon.-pt.), [TELEFON] (sob.), Nr konta [NR-KONTA]`],
  ] as [string, string][]) expect(redactPII(t).redacted, t).toBe(want);
});
test('Audyt r2 poz. 11, 12, 21 i 32: skrzynka działu, nazwa po łączniku i numer pokoju zostają', () => {
  for (const t of [
    'Od: Ewa Kot <sekretariat@krakow.sr.gov.pl>',
    'Ewa Kot, e-mail: kancelaria@krakow.sr.gov.pl',
    'Kontakt: pok. 2O1',
    'Ośrodek, tel. 41 367 63 33 (pon.-pt.), sala 2O1 (sob.)',
  ]) {
    const out = redactPII(t).redacted;
    expect(out, t).not.toContain('[EMAIL]');
    expect(out, t).toContain(t.includes('pok.') ? 'pok. 2O1' : t.includes('sala') ? 'sala 2O1' : '@krakow.sr.gov.pl');
  }
});

// Przegląd poprawek v0.50.0 (2026-12-08): rubryka bez dwukropka z objaśnieniem albo wartością zastępczą to nie imię;
// skrzynka w gov.pl jawna tylko z wyrazem komórki, stanowiska albo miejscowością urzędu w części lokalnej.
test('pola bez dwukropka i skrzynki gov.pl: poprawki po przeglądzie v0.50.0', () => {
  const cases: Array<[string, string]> = [
    ["Rubryka             Objaśnienie\nImię ojca           Pierwsze imię ojca wnioskodawcy\nNazwisko rodowe     Nazwisko nadane przy urodzeniu", "Rubryka             Objaśnienie\nImię ojca           Pierwsze imię ojca wnioskodawcy\nNazwisko rodowe     Nazwisko nadane przy urodzeniu"], // R12
    ["Imię ojca           Nieustalone\nImię matki          Nieustalone", "Imię ojca           Nieustalone\nImię matki          Nieustalone"], // R12
    ["Imię ojca           Zgodnie z dowodem\nImię matki          Zgodnie z dowodem", "Imię ojca           Zgodnie z dowodem\nImię matki          Zgodnie z dowodem"], // R12
    ["Sprawę prowadzi Jakub Wrzos, e-mail: kuba@uw.gov.pl", "Sprawę prowadzi [IMIĘ I NAZWISKO], e-mail: [EMAIL]"], // R20
    ["Pani Ewa Wrzos prosi o kontakt: wiesiek@sr.gov.pl", "Pani [IMIĘ I NAZWISKO] prosi o kontakt: [EMAIL]"], // R20
    ["Proszę o kontakt z inspektorem: kuba@uw.gov.pl", "Proszę o kontakt z inspektorem: [EMAIL]"], // R20
    ["Pani Ewa Wrzos prosi o kontakt: ak2@uw.gov.pl", "Pani [IMIĘ I NAZWISKO] prosi o kontakt: [EMAIL]"], // R20
    ['Imię ojca           Zenon\nImię matki          Jadwiga', 'Imię ojca           [IMIĘ I NAZWISKO]\nImię matki          [IMIĘ I NAZWISKO]'],
    ['Kontakt: sekretariat@uw.gov.pl', 'Kontakt: sekretariat@uw.gov.pl'],
    ['Kontakt: kancelaria.ogolna@sr.gov.pl', 'Kontakt: kancelaria.ogolna@sr.gov.pl'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

// Twarda spacja (NBSP, U+202F, U+2007) i CRLF nie zmieniają wykrywania; w wyniku zostają na swoich miejscach,
// także przy własnych maskach i przy cudzysłowach JSON dopisanych za maską.
test('NBSP i CRLF: ten sam wynik co ze zwykłą spacją, znaki wejścia zachowane', () => {
  const texts = [
    'Pani Halina Sowa jest w ciąży i była karana wyrokiem nakazowym za kradzież sklepową.',
    'Pan Jan Nowak od 2020 r. leczy się w poradni zdrowia psychicznego z powodu depresji.',
    'Wobec rodziny Państwa Kaczmarków wszczęto procedurę „Niebieskie Karty”, a Pani Ewa Kaczmarek jest osobą doznającą przemocy w rodzinie.',
    'Pan Jan Nowak ma orzeczony zakaz kontaktowania się z pokrzywdzoną.',
  ];
  for (const t of texts) {
    const plain = redactPII(t).redacted;
    for (const sp of [' ', ' ', ' ']) {
      const odd = t.replace(/ (?=\p{Ll})/gu, sp);
      const r = redactPII(odd).redacted;
      expect(r.replaceAll(sp, ' '), odd).toBe(plain);
      expect(redactPII(r).redacted, odd).toBe(r);
    }
    const crlf = `${t}\r\n${t}\r\n`;
    expect(redactPII(crlf).redacted, 'CRLF').toBe(`${plain}\r\n${plain}\r\n`);
  }
  expect(redactPII('Pan Jan Nowak, tel. 601 234 567', { masks: { TELEFON: '<tel>' } }).redacted).toBe('Pan [IMIĘ I NAZWISKO], tel. <tel>');
  expect(redactPII('{\r\n  "telefon": 512345678\r\n}').redacted).toBe('{\r\n  "telefon": "[TELEFON]"\r\n}');
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 1): rubryka bez dwukropka z imionami ze spójnikiem
// albo małą literą dalej zakryta; skrzynki komórek w gov.pl jawne, inicjały z numerem i zdrobnienie zakryte.
test('pola bez dwukropka i skrzynki gov.pl: kontrola poprawek przeglądu v0.50.0', () => {
  const office = 'Urząd Wojewódzki w Poznaniu, ul. Kościuszki 93, 61-716 Poznań.';
  const cases: Array<[string, string]> = [
    ['Imiona rodziców        Zenon i Jadwiga\nData urodzenia         12.03.1980', 'Imiona rodziców        [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO]\nData urodzenia         [DATA-URODZENIA]'],
    ['Imiona rodziców        Anna oraz Jan\nData urodzenia         12.03.1980', 'Imiona rodziców        [IMIĘ I NAZWISKO] oraz [IMIĘ I NAZWISKO]\nData urodzenia         [DATA-URODZENIA]'],
    ['Imię ojca              zenon\nImię matki             jadwiga', 'Imię ojca              [IMIĘ I NAZWISKO]\nImię matki             [IMIĘ I NAZWISKO]'],
    ['Imię ojca\tBożydar i Wiesława', 'Imię ojca\t[IMIĘ I NAZWISKO]'],
    ['Imiona rodziców        pole obowiązkowe\nData urodzenia         12.03.1980', 'Imiona rodziców        pole obowiązkowe\nData urodzenia         [DATA-URODZENIA]'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
  // sprawdzana tylko skrzynka: adres siedziby za nią ma osobne reguły
  for (const local of ['media', 'prasa', 'ochrona.danych', 'dziennik.podawczy', 'paszporty', 'cudzoziemcy', 'nabor', 'ezd', 'wzp', 'wgk']) {
    const t = `Odpowiedź proszę przesłać na adres ${local}@uw.gov.pl. ${office}`;
    expect(redactPII(t).redacted, t).toContain(`adres ${local}@uw.gov.pl.`);
  }
  for (const local of ['kuba', 'ak2']) {
    const t = `Odpowiedź proszę przesłać na adres ${local}@uw.gov.pl. ${office}`;
    expect(redactPII(t).redacted, t).toContain('adres [EMAIL].');
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 2): rubryka bez dwukropka z wartością małą literą
// spoza słownika („anna gzyl”, „gzyl”) i ze skrótem („Zenon s. Jana”) dalej zakryta; objaśnienie rubryki jawne.
test('pola bez dwukropka: kontrola poprawek przeglądu v0.50.0, runda naprawy 2 (małe litery, skrót)', () => {
  const cases: Array<[string, string]> = [
    ['Imię i nazwisko        anna gzyl\nData urodzenia         12.03.1980', 'Imię i nazwisko        [IMIĘ I NAZWISKO]\nData urodzenia         [DATA-URODZENIA]'],
    ['Nazwisko               gzyl\nImię                   anna', 'Nazwisko               [IMIĘ I NAZWISKO]\nImię                   [IMIĘ I NAZWISKO]'],
    ['Imię i nazwisko\tkrzysztof gzyl\nData urodzenia\t12.03.1980', 'Imię i nazwisko\t[IMIĘ I NAZWISKO]\nData urodzenia\t[DATA-URODZENIA]'],
    ['Imię ojca              Zenon s. Jana', 'Imię ojca              [IMIĘ I NAZWISKO]'],
    ['Imię ojca              wpisać drukowanymi literami\nImię matki             wpisać drukowanymi literami', 'Imię ojca              wpisać drukowanymi literami\nImię matki             wpisać drukowanymi literami'],
    // imię albo nazwisko z wielkiej litery, które wygląda jak wyraz objaśnienia („Pola”, „Imiołek”, „Pierwszak”)
    ['Imię        Pola\nNazwisko        Gzyl', 'Imię        [IMIĘ I NAZWISKO]\nNazwisko        [IMIĘ I NAZWISKO]'],
    ['Nazwisko        Imiołek\nImię        Ngozi', 'Nazwisko        [IMIĘ I NAZWISKO]\nImię        [IMIĘ I NAZWISKO]'],
    ['Nazwisko        Pierwszak\nImię        Ngozi', 'Nazwisko        [IMIĘ I NAZWISKO]\nImię        [IMIĘ I NAZWISKO]'],
    ['Imię ojca              Pierwsze imię ojca wnioskodawcy', 'Imię ojca              Pierwsze imię ojca wnioskodawcy'],
  ];
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
});

// Klaster tabel (przegląd v0.50.0, 2026-12-08): kolumna miejsca zamieszkania, tabela samych adresów,
// wiersz z PESEL-em i osobą spoza słowników, nagłówek tabeli wyrównanej spacjami i lista „Nazwisko Imię”.
test('tabele: miejsce zamieszkania, adres bez „ul.”, osoba spoza słownika z PESEL-em', () => {
  const cases: Array<[string, string]> = [
    ['| Nazwisko i imię | Miejsce zamieszkania |\n|---|---|\n| Kowalska Ewa | Lublin |\n| Nowak Jan | Wola Mała 12 |', '| Nazwisko i imię | Miejsce zamieszkania |\n|---|---|\n| [IMIĘ I NAZWISKO] | [MIEJSCOWOŚĆ] |\n| [IMIĘ I NAZWISKO] | [ADRES] |'],
    ['Nazwisko i imię;Miejsce zamieszkania\nKowalska Ewa;Lublin\nNowak Jan;Wola Mała', 'Nazwisko i imię;Miejsce zamieszkania\n[IMIĘ I NAZWISKO];[MIEJSCOWOŚĆ]\n[IMIĘ I NAZWISKO];[MIEJSCOWOŚĆ]'],
    ['| Adres | Kod | Miejscowość |\n|---|---|---|\n| ul. Lipowa 5/3 | 20-400 | Lublin |\n| Wola Mała 12 | 21-100 | Lubartów |', '| Adres | Kod | Miejscowość |\n|---|---|---|\n| [ADRES] | [KOD-POCZTOWY] | Lublin |\n| [ADRES] | [KOD-POCZTOWY] | Lubartów |'],
    // kolumna nazwy jednostki: wykaz siedzib, adres bez „ul.” zostaje
    ['| Jednostka | Adres | Kod |\n|---|---|---|\n| Urząd Gminy | Rynek 1 | 32-433 |', '| Jednostka | Adres | Kod |\n|---|---|---|\n| Urząd Gminy | Rynek 1 | [KOD-POCZTOWY] |'],
    ['| Lp. | Nazwisko | Imię | PESEL |\n|---|---|---|---|\n| 1 | Grzęda | Bożydar | 85010112345 |', '| Lp. | Nazwisko | Imię | PESEL |\n|---|---|---|---|\n| 1 | [IMIĘ I NAZWISKO] | [IMIĘ I NAZWISKO] | [PESEL] |'],
    ['| Lp. | Nazwisko i imię | PESEL |\n|---|---|---|\n| 1 | Szczepaniuk Bożydar | 85010112345 |', '| Lp. | Nazwisko i imię | PESEL |\n|---|---|---|\n| 1 | [IMIĘ I NAZWISKO] | [PESEL] |'],
    ['Nazwisko\tImię\tPESEL\nGrzęda\tBożydar\t85010112345', 'Nazwisko\tImię\tPESEL\n[IMIĘ I NAZWISKO]\t[IMIĘ I NAZWISKO]\t[PESEL]'],
    // bez danej człowieka w wierszu kształt nazwy nie wystarcza („Eko Trans” to firma), telefon jak dotąd
    ['Nazwisko i imię;Telefon\nEko Trans;600100200', 'Nazwisko i imię;Telefon\nEko Trans;[TELEFON]'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

test('tabele: nagłówek wyrównany spacjami za „Imię i nazwisko” zostaje jawny', () => {
  const cases: Array<[string, string]> = [
    ['Imię i nazwisko    Telefon', 'Imię i nazwisko    Telefon'],
    ['Imię i nazwisko    Telefon\nJan Kowalski       600 100 200', 'Imię i nazwisko    Telefon\n[IMIĘ I NAZWISKO]       [TELEFON]'],
    ['Imię i nazwisko   Telefon       Uwagi\nJan Nowak         601234567     brak', 'Imię i nazwisko   Telefon       Uwagi\n[IMIĘ I NAZWISKO]         [TELEFON]     brak'],
    ['Imię i nazwisko   Stanowisko    Telefon\nJan Nowak         inspektor     601234567', 'Imię i nazwisko   Stanowisko    Telefon\n[IMIĘ I NAZWISKO]         inspektor     [TELEFON]'],
    // wartość pola za etykietą dalej jest osobą
    ['Imię i nazwisko    Grzegorz Brzęczyszczykiewicz', 'Imię i nazwisko    [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

test('lista osób za etykietą: szyk „Nazwisko Imię” i inicjał przy nazwisku spoza słownika', () => {
  const cases: Array<[string, string]> = [
    ['Uczestnicy postępowania: Szczepaniuk Jan, Grabarczyk Anna', 'Uczestnicy postępowania: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO]'],
    ['Uczestnicy postępowania: Lis Jan, Wilk Anna', 'Uczestnicy postępowania: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO]'],
    ['Strony: Kot Jan i Wróbel Anna', 'Strony: [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO]'],
    ['Wnioskodawca: B. Szczepaniuk\nSprawdził: Z. Wąs', 'Wnioskodawca: [IMIĘ I NAZWISKO]\nSprawdził: [IMIĘ I NAZWISKO]'],
    // „Grzęda B.”: wyraz spoza słownika nazwisk zostaje jawny także obok innych osób (jak przed zmianą)
    ['Obecni: J. Kowalski, Nowak A., Grzęda B., mgr Z. Pyrzanowska', 'Obecni: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO], Grzęda B., mgr [IMIĘ I NAZWISKO]'],
    // bez etykiety listy osób albo bez imienia para zostaje
    ['Strony: Gmina Lubień i Kot Jan', 'Strony: Gmina Lubień i [IMIĘ I NAZWISKO]'],
    ['Kierunek: Wola Anna', 'Kierunek: Wola Anna'],
    ['Uwagi: patrz punkt B. Regulaminu', 'Uwagi: patrz punkt B. Regulaminu'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola klastra tabel, runda 2: pole z podwójną spacją w wartości, oznaczenia „Grupa A.” i nazwy
// podmiotów na liście osób.
test('lista osób i pole bez dwukropka: kontrola klastra tabel, runda 2', () => {
  const cases: Array<[string, string]> = [
    ['Imię i nazwisko  Bożydar  Grzęda\nImię i nazwisko  Ziemowit  Szczepaniuk\nImię i nazwisko   Bożydar   Grzęda   ', 'Imię i nazwisko  [IMIĘ I NAZWISKO]\nImię i nazwisko  [IMIĘ I NAZWISKO]\nImię i nazwisko   [IMIĘ I NAZWISKO]   '],
    ['Imię i nazwisko  Stanowisko  Telefon\nJan Nowak  inspektor  601234567', 'Imię i nazwisko  Stanowisko  Telefon\n[IMIĘ I NAZWISKO]  inspektor  [TELEFON]'],
    ['Uczestnicy zajęć: Grupa A, Grupa B, Grupa C.\nUczestnicy: Grupa A i Grupa B.\nCzłonkowie: Rada Rodziców, Samorząd Uczniowski, Klasa A.\nObecni: Blok A, Blok B, Budynek C.\nUczestnicy przetargu: Oferta A, Oferta B.\nSprawdził: Kontrola K.\nUczestnicy: Drużyna A., Drużyna B.', 'Uczestnicy zajęć: Grupa A, Grupa B, Grupa C.\nUczestnicy: Grupa A i Grupa B.\nCzłonkowie: Rada Rodziców, Samorząd Uczniowski, Klasa A.\nObecni: Blok A, Blok B, Budynek C.\nUczestnicy przetargu: Oferta A, Oferta B.\nSprawdził: Kontrola K.\nUczestnicy: Drużyna A., Drużyna B.'],
    ['Wnioskodawca: Hotel Krystyna\nWnioskodawca: Pensjonat Barbara\nWierzyciele: Kawiarnia Maria, Willa Anna.\nUczestnicy konkursu: Przedszkole Tęcza, Szkoła Podstawowa Nr 3, Żłobek Maja.\nObecni: Protokolant Maria\nObecni: Radny Jan, Radna Anna', 'Wnioskodawca: Hotel Krystyna\nWnioskodawca: Pensjonat Barbara\nWierzyciele: Kawiarnia Maria, Willa Anna.\nUczestnicy konkursu: Przedszkole Tęcza, Szkoła Podstawowa Nr 3, Żłobek Maja.\nObecni: Protokolant Maria\nObecni: Radny Jan, Radna Anna'],
    // nazwa podmiotu obok osoby na tej samej liście zostaje jawna
    ['Wierzyciele: Kawiarnia Maria, Kowalski Jan.', 'Wierzyciele: Kawiarnia Maria, [IMIĘ I NAZWISKO].'],
    // osoby: nazwisko ze słownika albo „-uk”; szyk „Nazwisko I.” tylko z nazwiskiem ze słownika
    ['Obecni: Szczepaniuk Jan', 'Obecni: [IMIĘ I NAZWISKO]'],
    ['Obecni: Grzęda B., Bąk C.', 'Obecni: Grzęda B., [IMIĘ I NAZWISKO].'],
    ['Uczestnicy: Lis J., Wilk A.', 'Uczestnicy: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO].'],
    // oznaczenie „Wyraz X.” obok osoby na liście zostaje jawne
    ['Uczestnicy: Grupa A., Kowalski J.', 'Uczestnicy: Grupa A., [IMIĘ I NAZWISKO].'],
    ['Członkowie: Sala A., Kowalski Jan', 'Członkowie: Sala A., [IMIĘ I NAZWISKO]'],
    ['Uczestnicy: Kowalski J., Etap B.', 'Uczestnicy: [IMIĘ I NAZWISKO], Etap B.'],
    ['Obecni: Kowalski J., Nowak A., Gość C.', 'Obecni: [IMIĘ I NAZWISKO], [IMIĘ I NAZWISKO], Gość C.'],
    ['Obecni: Jan Kowalski, Pokój B.', 'Obecni: [IMIĘ I NAZWISKO], Pokój B.'],
    ['Kandydaci: Oferta A., Jan Kowalski', 'Kandydaci: Oferta A., [IMIĘ I NAZWISKO]'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

test('numery: dopisek i krewny w wyliczeniu telefonów, OCR daty urodzenia i PESEL-u, REGON za wtrąceniem, login w ścieżce URL', () => {
  const cases: [string, string][] = [
    // dopisek w nawiasie i rola krewnego nie przerywają wyliczenia po etykiecie telefonu
    ['Telefon: 601 234 567 (dom), 22 555 12 34 (praca)', 'Telefon: [TELEFON] (dom), [TELEFON] (praca)'],
    ['Telefon: 601 234 567 (prywatny), 22 555 12 34', 'Telefon: [TELEFON] (prywatny), [TELEFON]'],
    ['tel. 22 555 12 34 (dom i praca), 12 444 55 66', 'tel. [TELEFON] (dom i praca), [TELEFON]'],
    ['Telefony: matka 601 234 567, ojciec 502 111 222, babcia 22 555 12 34', 'Telefony: matka [TELEFON], ojciec [TELEFON], babcia [TELEFON]'],
    ['Telefon: babcia 22 555 12 34', 'Telefon: babcia [TELEFON]'],
    // kwota i inne pole za dopiskiem dalej poza wyliczeniem
    ['tel. 601 234 567 (dom), 120 000 000 zł', 'tel. [TELEFON] (dom), 120 000 000 zł'],
    // data urodzenia z literą ze skanu za etykietą; zły kształt po zamianie zostaje
    ['Data urodzenia: l2.03.1980', 'Data urodzenia: [DATA-URODZENIA]'],
    ['Data urodzenia: 12.O3.198O', 'Data urodzenia: [DATA-URODZENIA]'],
    ['Kowalska Ewa, ur. 12.O3.198O r., PESEL 8O031212345', '[IMIĘ I NAZWISKO], ur. [DATA-URODZENIA] r., PESEL [PESEL]'],
    ['Data urodzenia: 12.13.198O', 'Data urodzenia: 12.13.198O'],
    // PESEL z literą B/S/Z/I za etykietą, w wierszu listy tylko z sumą po zamianie i literą w środku
    ['PESEL: B5010112345', 'PESEL: [PESEL]'],
    ['PESEL: 8501O1I2345', 'PESEL: [PESEL]'],
    ['PESEL: 8501011234S', 'PESEL: [PESEL]'],
    ['3. Nowak Jan 8B010112346', '3. [IMIĘ I NAZWISKO] [PESEL]'],
    ['2. Kod S5010112345', '2. Kod S5010112345'],
    ['3. Pozycja 8B010112345', '3. Pozycja 8B010112345'],
    // REGON za dłuższym wtrąceniem po etykiecie: z poprawną sumą jako REGON, nie telefon
    ['REGON (nadany przez Główny Urząd Statystyczny w dniu rejestracji): 123456785', 'REGON (nadany przez Główny Urząd Statystyczny w dniu rejestracji): [REGON]'],
    ['REGON firmy, zgodnie z wpisem do rejestru: 123456785', 'REGON firmy, zgodnie z wpisem do rejestru: [REGON]'],
    ['REGON firmy, tel: 601234567', 'REGON firmy, tel: [TELEFON]'],
    // login w segmencie profilu ścieżki URL; akcje serwisu, API i inne ścieżki zostają
    ['Profil: https://example.com/user/akowalski', 'Profil: https://example.com/user/[LOGIN]'],
    ['https://forum.example.pl/users/jan.kowalski/posts', 'https://forum.example.pl/users/[LOGIN]/posts'],
    ['https://portal.pl/profil/anowak?tab=1', 'https://portal.pl/profil/[LOGIN]?tab=1'],
    ['https://example.com/~akowalski/index.html', 'https://example.com/~[LOGIN]/index.html'],
    ['https://example.com/products/akowalski', 'https://example.com/products/akowalski'],
    ['https://example.com/user/login?next=/', 'https://example.com/user/login?next=/'],
    ['https://mail.google.com/mail/u/0/#inbox', 'https://mail.google.com/mail/u/0/#inbox'],
    ['https://docs.firma.pl/api/v2/user/endpoints', 'https://docs.firma.pl/api/v2/user/endpoints'],
    // kanał i strona instytucji oraz podstrona serwisu pod „/user/”, „/people/”, „/author/”: jawne
    ['Kanał urzędu: https://www.youtube.com/user/MiastoKrakow', 'Kanał urzędu: https://www.youtube.com/user/MiastoKrakow'],
    ['https://www.facebook.com/people/Urzad-Gminy-Kozy/100064512345678/', 'https://www.facebook.com/people/Urzad-Gminy-Kozy/100064512345678/'],
    ['https://www.gov.pl/web/zdrowie/author/ministerstwo', 'https://www.gov.pl/web/zdrowie/author/ministerstwo'],
    ['https://www.facebook.com/profile/GminaWieliczka', 'https://www.facebook.com/profile/GminaWieliczka'],
    ['https://www.flickr.com/people/urzadmiasta/', 'https://www.flickr.com/people/urzadmiasta/'],
    ['https://sklep.pl/profile/orders', 'https://sklep.pl/profile/orders'],
    ['https://forum.example.pl/user/12345', 'https://forum.example.pl/user/12345'],
    ['https://www.flickr.com/people/annanowak/', 'https://www.flickr.com/people/[LOGIN]/'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Miejscowość za kotwicą zamieszkania spoza słownika rozpoznana po budowie nazwy: przymiotnik z rzeczownikiem
// w miejscowniku, łącznik, rzeka po „nad/pod/n.” i skrót regionu przed kropką. Kraj, związek i placówka zostają.
test('miejscowość wieloczłonowa po „zam. w” po budowie nazwy, w całości', () => {
  masked([
    ['Pani Ewa Kowalska, zam. w Nowej Dębie, ul. Polna 3.', `Pani ${N}, zam. w ${C}, ${A}.`],
    ['Pani Ewa Kowalska, zam. w Lądku-Zdroju przy ul. Polnej 3.', `Pani ${N}, zam. w ${C} przy ${A}.`],
    ['Pani Ewa Kowalska, zam. w Nowym Mieście nad Pilicą.', `Pani ${N}, zam. w ${C}.`],
    ['Jan Nowak zamieszkały w Nowym Mieście n. Pilicą, ul. Polna 3.', `${N} zamieszkały w ${C}, ${A}.`],
    ['Pani Ewa Nowak zam. w Kostrzynie nad Odrą.', `Pani ${N} zam. w ${C}.`],
    ['Pani Ewa Nowak zam. w Białej Podlaskiej, ul. Lipowa 3.', `Pani ${N} zam. w ${C}, ${A}.`],
    ['Pani Ewa Nowak zamieszkała w Starym Sączu.', `Pani ${N} zamieszkała w ${C}.`],
    ['Pan Jan Nowak, zam. w Gorzowie Wlkp., złożył wniosek.', `Pan ${N}, zam. w ${C}., złożył wniosek.`],
    ['Pan Jan Nowak zam. w Mińsku Maz., ul. Polna 3.', `Pan ${N} zam. w ${C}., ${A}.`],
    ['66-400 Gorzów Wlkp., ul. Polna 3', `${KOD} ${C}., ${A}`],
    ['Pani Ewa Nowak zamieszkała w Wielkiej Brytanii od 2015 r.', `Pani ${N} zamieszkała w Wielkiej Brytanii od 2015 r.`],
    ['Pani Ewa Nowak zam. w Republice Czeskiej.', `Pani ${N} zam. w Republice Czeskiej.`],
    ['Pan Jan Nowak zamieszkały w Unii Europejskiej.', `Pan ${N} zamieszkały w Unii Europejskiej.`],
    ['Pani Ewa Nowak zam. w Specjalnym Ośrodku Szkolno-Wychowawczym.', `Pani ${N} zam. w Specjalnym Ośrodku Szkolno-Wychowawczym.`],
    ['Pan Jan Nowak, zam. w Domu Pomocy Społecznej w Kole.', `Pan ${N}, zam. w Domu Pomocy Społecznej w Kole.`],
  ]);
});
// Kopia z PDF przenosi nazwę ulicy łącznikiem do następnego wiersza: cała ulica w jednej masce.
test('ulica przeniesiona łącznikiem do następnego wiersza w całości', () => {
  masked([
    ['Adres: ul. Marii Curie-\nSkłodowskiej 12 m. 4, 20-029 Lublin', `Adres: ${A}, ${KOD} ${C}`],
    ['Adres: ul. Kości-\nuszki 5, 20-029 Lublin', `Adres: ${A}, ${KOD} ${C}`],
    ['zam. ul. Kości-\r\nuszki 5 w Lublinie', `zam. ${A} w ${C}`],
  ]);
});
// Regresje znalezione kontrolą poprawek klas z v0.46.24: nazwa placówki przed wyliczeniem, „z Anną Marek
// i …”, obce nazwisko na „-u” po tytule w tabeli i „dr Biura …”.
test('poprawki wyliczeń i tytułów nie odsłaniają osób ani nie zakrywają nazw', () => {
  masked([
    ['Dotacja dla Fundacji Wiktorii, Anny i Jana Nowaków.', `Dotacja dla Fundacji Wiktorii, ${N} i ${N}.`],
    ['Stowarzyszenie Hospicjum Anny, Marii i Jana Nowaków.', `Stowarzyszenie Hospicjum Anny, ${N} i ${N}.`],
    ['W dniu 5.03 wspólnie z Anną Marek i Kasia przyszły do OPS po zasiłek.', `W dniu 5.03 wspólnie z ${N} i Kasia przyszły do OPS po zasiłek.`],
    ['Z Anną Marek i Ola rozmawiali funkcjonariusze.', `Z ${N} i Ola rozmawiali funkcjonariusze.`],
    ['Lp.\tImię i nazwisko\tFunkcja\n1\tmgr Ciobanu\tKierownik', `Lp.\tImię i nazwisko\tFunkcja\n1\tmgr ${N}\tKierownik`],
    ['Tłumaczenie poświadczył dr Liu.', `Tłumaczenie poświadczył dr ${N}.`],
  ]);
  keep(['W piśmie z dr Biura Rzecznika ustalono termin.', 'Annie Paweł i Ola kupili kwiaty.']);
});
