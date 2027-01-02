// Rzadsze zapisy danych osoby w XML i JSON: sekcja CDATA, tablica pod kluczem, litera zapisana kodem
// „\uXXXX” i klucze adresu osoby. Nazwiska spoza słownika („Gżegżółka”) i imię „Bożydar” zakrywa tylko
// klucz pola, więc sprawdzają samą kotwicę.
import { expect, test } from 'vitest';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu.js';
import { redactPII } from './index.js';

const S = String.raw;
const OS = '[IMIĘ I NAZWISKO]';

const isJson = (t: string): boolean => /^[[{]/.test(t);
/** Wynik zgodny z oczekiwanym, JSON dalej się czyta, a drugi przebieg nic nie zmienia. */
const masked = (cases: [string, string][]): void => {
  for (const [t, want] of cases) {
    const r = redactPII(t).redacted;
    expect(r, t).toBe(want);
    if (isJson(t)) expect(() => JSON.parse(r), t).not.toThrow();
    expect(redactPII(r).redacted, t).toBe(r);
  }
};
const keep = (texts: string[]): void => masked(texts.map((t) => [t, t]));

/** Litery spoza ASCII jako kody, tak jak zapisuje je np. `json.dumps` w Pythonie. */
const escaped = (t: string): string =>
  t.replace(/[^\0-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

test('CDATA: wartość pod kluczem osobowym zakryta, znaczniki sekcji zostają', () => {
  masked([
    ['<Nazwisko><![CDATA[Gżegżółka]]></Nazwisko>', `<Nazwisko><![CDATA[${OS}]]></Nazwisko>`],
    ['<Imie><![CDATA[Bożydar]]></Imie>', `<Imie><![CDATA[${OS}]]></Imie>`],
    [
      '<etd:Nazwisko xml:lang="pl"><![CDATA[Gżegżółka]]></etd:Nazwisko>',
      `<etd:Nazwisko xml:lang="pl"><![CDATA[${OS}]]></etd:Nazwisko>`,
    ],
    [
      '<Nazwisko>\n  <![CDATA[ Gżegżółka ]]>\n</Nazwisko>',
      `<Nazwisko>\n  <![CDATA[ ${OS} ]]>\n</Nazwisko>`,
    ],
    // numer z błędną sumą kontrolną zakrywa klucz, jak w zapisie bez CDATA
    ['<PESEL><![CDATA[85031412340]]></PESEL>', '<PESEL><![CDATA[[PESEL]]]></PESEL>'],
    ['<Ulica><![CDATA[Bukowa]]></Ulica>', '<Ulica><![CDATA[[ADRES]]]></Ulica>'],
    [
      '<Miejscowosc><![CDATA[Słupsk]]></Miejscowosc>',
      '<Miejscowosc><![CDATA[[MIEJSCOWOŚĆ]]]></Miejscowosc>',
    ],
  ]);
  const p = redactPII('<Nazwisko><![CDATA[Gżegżółka]]></Nazwisko><Nazwisko>Gżegżółka</Nazwisko>', {
    pseudonyms: true,
  }).redacted;
  expect(p).toBe('<Nazwisko><![CDATA[[OSOBA-A]]]></Nazwisko><Nazwisko>[OSOBA-A]</Nazwisko>');
});

test('tablica: elementy pod kluczem osobowym zakryte, cudzysłowy i przecinki zostają', () => {
  masked([
    ['{"imiona": ["Bożydar", "Jan"]}', `{"imiona": ["${OS}", "${OS}"]}`],
    ['{"nazwisko": ["Gżegżółka"]}', `{"nazwisko": ["${OS}"]}`],
    ['{"nazwisko":["Gżegżółka","Gzik"]}', `{"nazwisko":["${OS}","${OS}"]}`],
    ['{"nazwisko": ["gżegżółka", "van der Berg"]}', `{"nazwisko": ["${OS}", "${OS}"]}`],
    [
      '{\n  "imiona": [\n    "Bożydar",\n    null,\n    "Jan"\n  ],\n  "wiek": 40\n}',
      `{\n  "imiona": [\n    "${OS}",\n    null,\n    "${OS}"\n  ],\n  "wiek": 40\n}`,
    ],
    // XML zamieniony na JSON: każda wartość w tablicy jednoelementowej
    [
      '{"imie":["Bożydar"],"miasto":["Słupsk"],"ulica":["Bukowa"],"pesel":["85031412340"]}',
      `{"imie":["${OS}"],"miasto":["[MIEJSCOWOŚĆ]"],"ulica":["[ADRES]"],"pesel":["[PESEL]"]}`,
    ],
    ['{"adres": ["Bukowa 7", "Słupsk"]}', '{"adres": ["[ADRES]", "[ADRES]"]}'],
    ['{"name": ["Anna Gżegżółka", "Parawan Pro"]}', `{"name": ["${OS}", "Parawan Pro"]}`],
    // JSON zapisany w łańcuchu JSON
    [
      S`{"payload":"{\"imiona\":[\"Bożydar\",\"Jan\"],\"x\":1}"}`,
      S`{"payload":"{\"imiona\":[\"${OS}\",\"${OS}\"],\"x\":1}"}`,
    ],
    [
      S`{"payload":"[{\"nazwisko\":[\n \"Gżegżółka\"\n]}]"}`,
      S`{"payload":"[{\"nazwisko\":[\n \"${OS}\"\n]}]"}`,
    ],
  ]);
});

test('kod litery: wartość i klucz z „\\uXXXX” czytane jak zwykłe litery', () => {
  masked([
    [S`{"nazwisko": "G\u017ceg\u017c\u00f3\u0142ka"}`, `{"nazwisko": "${OS}"}`],
    [S`{"imie": "Bo\u017Cydar"}`, `{"imie": "${OS}"}`],
    [S`{"imi\u0119": "Bo\u017cydar", "id": 7}`, S`{"imi\u0119": "${OS}", "id": 7}`],
    [S`{"imiona": ["Bo\u017cydar", "\u0141ucja"]}`, `{"imiona": ["${OS}", "${OS}"]}`],
    [S`{"miejscowo\u015b\u0107":"S\u0142upsk"}`, S`{"miejscowo\u015b\u0107":"[MIEJSCOWOŚĆ]"}`],
    // JSON w łańcuchu JSON podwaja backslash
    [
      S`{"payload":"{\"nazwisko\":\"G\\u017ceg\\u017c\\u00f3\\u0142ka\",\"typ\":\"g\\u0142\u00f3wny\"}"}`,
      S`{"payload":"{\"nazwisko\":\"${OS}\",\"typ\":\"g\\u0142\u00f3wny\"}"}`,
    ],
    // maska nie rozcina kodu litery (dawniej „Kwa\u015[IMIĘ I NAZWISKO]”, czyli nieczytelny JSON)
    [
      S`{"opis":"Wniosek z\u0142o\u017cy\u0142 Jan Kwa\u015Bniewski."}`,
      S`{"opis":"Wniosek z\u0142o\u017cy\u0142 ${OS}."}`,
    ],
    // cudzysłów wokół maski liczby nie gubi kodów w dalszej części
    [
      S`{"telefon": 601234567, "pesel": 85031412347, "opis": "za\u0142\u0105cznik"}`,
      S`{"telefon": "[TELEFON]", "pesel": "[PESEL]", "opis": "za\u0142\u0105cznik"}`,
    ],
    [
      S`{"telefony": [512345678, 601234567], "opis": "za\u0142\u0105cznik"}`,
      S`{"telefony": ["[TELEFON]", "[TELEFON]"], "opis": "za\u0142\u0105cznik"}`,
    ],
  ]);
});

test('kod litery: wynik ten sam co dla dokumentu bez kodów, poza zapisem jawnych wartości', () => {
  const osoby = [
    { imię: 'Bożydar', nazwisko: 'Gżegżółka', uwagi: 'wniosek złożony, część główna' },
    { imiona: ['Łucja', 'Anna'], nazwisko: 'Święch', adresZamieszkania: 'Źródlana 7/2' },
    {
      imie: 'Jan',
      nazwisko: 'Kowalski',
      telefon: 601234567,
      miejscowość: 'Łódź',
      status: 'w toku',
    },
    {
      name: 'Żółty krzesło',
      kategorie: ['żywność', 'odzież'],
      opis: 'Pan Kowalski zadzwonił z Łodzi',
    },
  ];
  for (const indent of [0, 2]) {
    for (let i = 0; i < 24; i++) {
      const doc = osoby.map((_, k) => osoby[(k * 3 + i) % 4]).slice(0, 1 + (i % 4));
      const plain = JSON.stringify(doc, null, indent);
      const coded = escaped(plain);
      const r = redactPII(coded).redacted;
      expect(JSON.parse(r)).toEqual(JSON.parse(redactPII(plain).redacted));
      // poza maskami żadna litera nie wróciła w innym zapisie
      expect(r.replace(/\[[^\][{}"]*\]/g, '')).not.toMatch(/[^\0-\x7f]/);
    }
  }
});

test('klucze adresu osoby: zamieszkanie, zameldowanie, pobyt i korespondencja', () => {
  for (const key of [
    'adresZamieszkania',
    'adres_zameldowania',
    'AdresPobytu',
    'adresZamieszkaniaStalego',
    'miejsceZamieszkania',
    'adresKorespondencyjny',
    'adresDoKorespondencji',
    'adres_do_doreczen',
    'homeAddress',
  ])
    masked([
      [`{"${key}": "Bukowa 7/2"}`, `{"${key}": "[ADRES]"}`],
      [`{"${key}": "ul. Bukowa 7, 76-200 Słupsk"}`, `{"${key}": "[ADRES]"}`],
      [`<${key}>Bukowa Góra 7</${key}>`, `<${key}>[ADRES]</${key}>`],
      [`<Osoba ${key}="Bukowa 7"/>`, `<Osoba ${key}="[ADRES]"/>`],
      [`{"${key}": ["Bukowa 7"]}`, `{"${key}": ["[ADRES]"]}`],
    ]);
  masked([
    ['{"miejsceZamieszkania": "Słupsk"}', '{"miejsceZamieszkania": "[MIEJSCOWOŚĆ]"}'],
    // adres do pism osoby, także obok urzędu z innego obiektu
    [
      '{"organ":{"nazwa":"Urząd Gminy"},"strona":{"nazwisko":"Gżegżółka","adresKorespondencyjny":"Bukowa 7"}}',
      `{"organ":{"nazwa":"Urząd Gminy"},"strona":{"nazwisko":"${OS}","adresKorespondencyjny":"[ADRES]"}}`,
    ],
    [
      '<W><Organ><Nazwa>Urząd Gminy</Nazwa></Organ><Strona><Nazwisko>Gżegżółka</Nazwisko><AdresKorespondencyjny>Bukowa 7</AdresKorespondencyjny></Strona></W>',
      `<W><Organ><Nazwa>Urząd Gminy</Nazwa></Organ><Strona><Nazwisko>${OS}</Nazwisko><AdresKorespondencyjny>[ADRES]</AdresKorespondencyjny></Strona></W>`,
    ],
    // pracownik szkoły: pole osoby w tym samym obiekcie przesądza
    [
      '{"nazwa":"Szkoła Podstawowa nr 2","nazwisko":"Gżegżółka","adresKorespondencyjny":"Bukowa 7"}',
      `{"nazwa":"Szkoła Podstawowa nr 2","nazwisko":"${OS}","adresKorespondencyjny":"[ADRES]"}`,
    ],
  ]);
});

test('pułapki CDATA: nazwy, puste wartości i treść bez danych bez zmian', () => {
  keep([
    '<name><![CDATA[Parawan Pro]]></name>',
    '<Nazwisko><![CDATA[]]></Nazwisko>',
    '<Nazwisko><![CDATA[brak]]></Nazwisko>',
    '<osoba><![CDATA[prawna]]></osoba>',
    '<opis><![CDATA[Spotkanie w Gdańsku <b>jutro</b>]]></opis>',
    '<miasto><![CDATA[-]]></miasto>',
    '<nazwa><![CDATA[Urząd Gminy Kobylnica]]></nazwa>',
  ]);
});

test('pułapki tablic: kategorie, produkty, reguły pól i puste tablice bez zmian', () => {
  keep([
    '{"name": ["Parawan Pro", "Telewizory"]}',
    '{"name": ["Róża", "Dalia", "Kalina"]}',
    '{"name": ["Budimex S.A.", "Urząd Skarbowy w Słupsku"]}',
    '{"kategorie": ["Telewizory", "Lodówki"]}',
    '{"imiona": []}',
    '{"imiona": [ ], "nazwisko": [""]}',
    '{"imiona": ["brak"], "nazwisko": [null]}',
    '{"osoba": ["Fizyczna", "Prawna"]}',
    '{"miasto": ["Gdynia", "Sopot", "Gdańsk"]}',
    '{"user": ["read", "write"]}',
    '{"nazwisko": ["To pole jest wymagane."], "imie": ["required", "string"]}',
    '{"first_name": ["This field is required."]}',
    '{"ulica": ["Szeroka", "Wąska"]}',
    '{"nazwisko": ["Wójt Gminy"]}',
    '{"telefon": [], "tel": [1, 2, 3]}',
    '{"imiona": {"liczba": 2}, "tagi": ["pilne", "nowe"]}',
  ]);
});

test('pułapki kodów liter: jawne wartości zachowują dokładnie ten sam zapis', () => {
  keep([
    S`{"opis": "Za\u0142\u0105cznik g\u0142\u00f3wny", "status": "z\u0142o\u017cony"}`,
    S`{"name": "\u017b\u00f3\u0142ty fotel", "miasto": "brak"}`,
    S`{"opis": "\u0142 \u0141 \u017C \u2013 \u00a0 \ud83d\ude00"}`,
    S`{"wzorzec": "\\u0142", "sciezka": "C:\\\u017ar\u00f3d\u0142a\\plik.txt"}`,
    S`{"nazwa": "Urz\u0105d Gminy", "adresKorespondencyjny": "G\u0142\u00f3wna 20"}`,
    S`const re = /[a-z\u0105\u0107\u0119]+/; const s = "\u0142\n";`,
    S`{"payload":"{\"status\":\"z\\u0142o\\u017cony\"}"}`,
    S`{"imi\u0119": "", "nazwisko": null}`,
  ]);
});

test('pułapki kluczy adresu: brak danych, zdanie i instytucja bez zmian', () => {
  keep([
    '{"adresZamieszkania": "brak", "adres_zameldowania": ""}',
    '{"adresZamieszkania": "taki sam jak zameldowania"}',
    '{"miejsceZamieszkania": "za granicą", "adresKorespondencyjny": null}',
    '{"adresZamieszkaniaZgodny": "Tak", "adresSiedziby": "Rynek 1"}',
    '{"nazwa": "Urząd Gminy Kobylnica", "adresKorespondencyjny": "Główna 20"}',
    '{"adresKorespondencyjny": ["Główna 20"], "nazwa": "Urząd Gminy Kobylnica"}',
    '<Organ><Nazwa>Urząd Gminy Kobylnica</Nazwa><AdresKorespondencyjny>Główna 20</AdresKorespondencyjny></Organ>',
    '<Podmiot nazwa="Urząd Gminy" adresKorespondencyjny="Główna 20"/>',
  ]);
});

test(
  'czas liniowy: CDATA, tablice, kody liter i adresy do korespondencji',
  () => {
    const inputs: ((n: number) => string)[] = [
      (n) => '<Nazwisko><![CDATA[Gżegżółka]]></Nazwisko>\n'.repeat(n / 40),
      (n) => `<Nazwisko>${' '.repeat(n)}<![CDATA[${' '.repeat(n)}`,
      (n) => '<Nazwisko><![CDATA['.repeat(n / 20),
      (n) => `{"imiona": [${'"Bożydar", '.repeat(n / 10)}"Jan"]}`,
      (n) => '"imiona": ['.repeat(n / 11),
      (n) => S`"imiona":["a\"`.repeat(n / 14),
      (n) => `"imiona": [${' '.repeat(n)}`,
      (n) => S`{"nazwisko": "G\u017ceg\u017c\u00f3\u0142ka", "x": 1},`.repeat(n / 55),
      (n) => S`\u0142`.repeat(n / 6),
      (n) => '\\'.repeat(n) + S`\u0142`,
      (n) => '"adresKorespondencyjny":"Główna 20","nazwa":"Urząd Gminy",'.repeat(n / 60),
    ];
    for (const [i, make] of inputs.entries()) {
      const time = (t: string): number => {
        const t0 = performance.now();
        redactPII(t, { types: ['IMIE', 'ADRES'] });
        return performance.now() - t0;
      };
      const [t1, t4] = bestTimes(time, make(5000), make(20000), 6);
      expect(t4 / t1, `wejście ${i}`).toBeLessThan(6);
    }
  },
  LIMIT_TESTU_CZASU,
);
