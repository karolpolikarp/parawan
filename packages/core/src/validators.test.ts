// Sumy kontrolne wprost na funkcjach: długość, separatory, reszta 10 i granice zakresów. Wektory
// podstawowe i zachowanie w redakcji są w index.test.ts. Numery są zmyślone albo z dokumentacji
// testowej, cyfry kontrolne policzone niezależnie od kodu.
import { expect, test } from 'vitest';
import {
  isValidCard,
  isValidDowod,
  isValidIban,
  isValidKw,
  isValidNip,
  isValidNpwz,
  isValidPesel,
  isValidRegon14,
  isValidRegon9,
} from './validators.js';

type Check = (s: string) => boolean;

const valid = (check: Check, inputs: string[]): void => {
  for (const s of inputs) expect(check(s), s).toBe(true);
};
const invalid = (check: Check, inputs: string[]): void => {
  for (const s of inputs) expect(check(s), s).toBe(false);
};
const DIGITS = [...'0123456789'];

test('PESEL: cyfra kontrolna, także 0', () => {
  valid(isValidPesel, [
    '02270803624', // urodzenie w 2002 r. (miesiąc + 20)
    '85112913671',
    '85121712340', // suma podzielna przez 10 daje cyfrę kontrolną 0, nie 10
  ]);
  invalid(isValidPesel, ['02270803625', '85112913670', '85121712341']);
});

test('PESEL: dokładnie 11 cyfr', () => {
  invalid(isValidPesel, ['', '4405140135', '440514013590']);
});

test('PESEL: znaki inne niż cyfry są pomijane', () => {
  valid(isValidPesel, ['440 514 013 59', 'PESEL 44051401359']);
});

test('NIP: dokładnie 10 cyfr, prefiks PL i separatory pomijane', () => {
  valid(isValidNip, ['5260250274', 'PL 1234563218', 'PL526-025-02-74']);
  invalid(isValidNip, ['', '123456321', '12345632180', '5260250275']);
});

test('NIP: reszta 10 unieważnia numer przy każdej cyfrze kontrolnej', () => {
  invalid(
    isValidNip,
    DIGITS.map((c) => `100000016${c}`),
  );
});

test('REGON 9: zła cyfra kontrolna i zła długość odrzucone', () => {
  valid(isValidRegon9, ['123456785', '987654326']);
  invalid(isValidRegon9, ['', '123456786', '12345678', '1234567850', '12345678500010']);
});

test('REGON 9: reszta 10 daje cyfrę kontrolną 0', () => {
  valid(isValidRegon9, ['100000050']);
  invalid(isValidRegon9, ['100000051', '100000059']);
});

test('REGON 14: cyfra kontrolna, reszta 10 daje 0', () => {
  valid(isValidRegon14, [
    '12345678512347', // reszta 7
    '12345678598764', // reszta 4
    '12345678500010', // reszta 10
  ]);
  invalid(isValidRegon14, ['12345678512340', '12345678598765', '12345678500011']);
});

test('REGON 14: dokładnie 14 cyfr, REGON 9 to osobny numer', () => {
  invalid(isValidRegon14, ['', '123456785', '1234567850001', '123456785000100']);
});

test('IBAN: małe litery, odstępy i łączniki, także twarda spacja z Worda', () => {
  valid(isValidIban, [
    'de89370400440532013000',
    'DE89 3704 0044 0532 0130 00',
    'DE89\u00a03704\u00a00044\u00a00532\u00a00130\u00a000',
    'DE89-3704-0044-0532-0130-00',
  ]);
  invalid(isValidIban, ['DE89.3704.0044.0532.0130.00']);
});

test('IBAN: litery w numerze rachunku liczą się do sumy', () => {
  valid(isValidIban, [
    'PL61109010140000071219812874',
    'GB82WEST12345698765432',
    'MT84MALT011000012345MTLCAST001S',
  ]);
  invalid(isValidIban, ['GB82WEST12345698765433', 'GB82WESU12345698765432']);
});

test('IBAN: od 15 do 34 znaków', () => {
  // Najkrótszy i najdłuższy format krajowy: Norwegia (15) i Rosja (33).
  valid(isValidIban, ['NO9386011117947', 'RU0304452522540817810538091310419']);
  // Górna granica: 34 znaki z poprawną resztą mod 97, żaden kraj takiej długości nie używa.
  valid(isValidIban, ['RU1504452522540817810538091310419A']);
  // 14 i 35 znaków z poprawną resztą mod 97, więc decyduje sama długość.
  invalid(isValidIban, ['', 'NO559386011117', 'RU2404452522540817810538091310419AB']);
});

test('IBAN: bez kodu kraju odrzucony', () => {
  // Drugi numer ma poprawną resztę mod 97, więc odrzuca go tylko format.
  invalid(isValidIban, ['61109010140000071219812874', '61109010140000071219812803']);
});

test('dowód: wielkość liter i odstępy bez znaczenia', () => {
  valid(isValidDowod, ['aba300000', 'ABA 300000', 'ABA\u00a0300000', 'cde 723 456']);
});

test('dowód: 3 litery i 6 cyfr w tej kolejności', () => {
  invalid(isValidDowod, ['', 'AB300000', 'ABA30000', 'ABA3000000', 'ABA-300000', '300000ABA']);
  invalid(isValidDowod, ['900000ABA']); // suma ważona poprawna, zła kolejność
});

test('księga wieczysta: małe litery i brak ukośników', () => {
  valid(isValidKw, ['kr1p/00234567/6', 'KR1P002345676', 'KR1P 00234567 6']);
  invalid(isValidKw, ['', 'KR1P/00234567', 'KR1P/00234567/66']);
});

test('księga wieczysta: litery Q i V odrzucone przy każdej cyfrze kontrolnej', () => {
  invalid(
    isValidKw,
    DIGITS.flatMap((c) => [`KV1P/00234567/${c}`, `KQ1P/00234567/${c}`]),
  );
});

test('karta: prefiksy wszystkich obsługiwanych sieci', () => {
  valid(isValidCard, [
    '4222222222222', // Visa, 13 cyfr
    '5100000000000008', // Mastercard 51
    '2223003122003222', // Mastercard, seria 2
    '340000000000009', // American Express 34
    '371449635398431', // American Express 37
    '30569309025904', // Diners Club 305
    '36227206271667', // Diners Club 36
    '38000000000006', // Diners Club 38
    '39000000000005', // Diners Club 39
    '3530111333300000', // JCB
    '5000000000000009', // Maestro 50
    '6759649826438453', // Maestro 67
    '6011111111111117', // Discover
  ]);
});

test('karta: granice zakresów prefiksów', () => {
  // Wszystkie numery mają poprawną sumę Luhna, więc o wyniku decyduje sam prefiks.
  valid(isValidCard, [
    '2221000000000009',
    '2720990000000007',
    '30000000000004',
    '30500000000003',
    '3528000000000007',
    '3589000000000003',
    '5500000000000004',
    '5600000000000003',
    '6900000000000008',
  ]);
  invalid(isValidCard, [
    '2220000000000000',
    '2721000000000004',
    '30600000000001',
    '330000000000001',
    '3527000000000008',
    '3590000000000000',
    '7000000000000005',
  ]);
});

test('karta: od 13 do 19 cyfr', () => {
  // Numery za krótkie i za długie też mają prefiks Visa i poprawną sumę Luhna.
  valid(isValidCard, ['4111111111002', '6759649826438000002']);
  invalid(isValidCard, ['', '411111111109', '41111111110000000009']);
});

test('karta: IMEI przechodzi, dlatego passCard wymaga kontekstu karty', () => {
  valid(isValidCard, ['490154203237518']);
});

test('NPWZ: odstępy pomijane, dokładnie 7 cyfr', () => {
  valid(isValidNpwz, ['266 3347', '2663347']);
  invalid(isValidNpwz, ['', '26633470']);
});

test('NPWZ: reszta 0 i 10 unieważnia numer przy każdej cyfrze kontrolnej', () => {
  invalid(
    isValidNpwz,
    DIGITS.flatMap((c) => [`${c}123461`, `${c}123459`]),
  );
});

test('pomyłka w jednej cyfrze unieważnia numer', () => {
  // Bez REGON-u: reszta 10 i 0 dają tam tę samą cyfrę, a w 14-cyfrowym piąta cyfra ma wagę 0.
  const cases: [Check, string][] = [
    [isValidPesel, '85121712340'],
    [isValidNip, '1234563218'],
    [isValidIban, 'PL61109010140000071219812874'],
    [isValidDowod, 'ABS123456'],
    [isValidKw, 'KR1P/00234567/6'],
    [isValidCard, '4111111111111111'],
    [isValidNpwz, '2663347'],
  ];
  for (const [check, number] of cases) {
    valid(check, [number]);
    for (let i = 0; i < number.length; i++) {
      if (!DIGITS.includes(number[i])) continue;
      invalid(
        check,
        DIGITS.filter((c) => c !== number[i]).map(
          (c) => number.slice(0, i) + c + number.slice(i + 1),
        ),
      );
    }
  }
});
