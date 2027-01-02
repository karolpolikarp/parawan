/**
 * GOLDEN-MASTER — zamrożony obraz zachowania `redactPII` (sieć bezpieczeństwa refaktoru).
 *
 * Po co: silnik nie miał ani jednego testu pełnego wyniku (`toMatchSnapshot`), więc zestaw
 * asercji jednostkowych + bramka benchmarku NIE gwarantowały identyczności wyniku bit-w-bit.
 * Ten plik zamraża `redactPII(...).redacted` na całym korpusie ewaluacyjnym (ten sam, którego
 * używa benchmark — deterministyczny, seed stały) w trzech wariantach opcji ORAZ na celowanym
 * zbiorze adwersarialnym. Każda zmiana zachowania (nawet o jeden znak) wywala snapshot — to
 * twarde kryterium „zero zmian zachowania" przy sprzątaniu/refaktorze silnika.
 *
 * Snapshot wygenerowano RAZ na wydanym, zweryfikowanym kodzie (v0.46.8 / rdzeń 0.29.2).
 * Jeśli snapshot się rozjedzie po refaktorze, który MIAŁ być czysto strukturalny — to dowód
 * regresji, nie powód do zaktualizowania snapshotu. Snapshot wolno zregenerować WYŁĄCZNIE,
 * gdy zmiana zachowania jest ŚWIADOMA i opisana w CHANGELOG.
 *
 * Korpus pochodzi z `scripts/benchmark/dataset.mjs` (buildDataset() → { seed, cases }).
 * Oracle datasetu importuje walidatory z `packages/core/dist` — dlatego rdzeń musi być
 * zbudowany przed uruchomieniem (`npm run build -w anonimizator`), tak jak w CI.
 */
import { expect, test } from 'vitest';
import { redactPII, type PiiType } from './index';
import { escapeRe } from './util';
import { MASK } from './types';
// dataset.mjs to plain-JS oracle benchmarku (bez deklaracji typów) — import bez typowania.
// @ts-expect-error — brak pliku deklaracji dla modułu .mjs (świadomie, to skrypt benchmarku)
import { buildDataset } from '../../../scripts/benchmark/dataset.mjs';

interface Case {
  id: string;
  category: string;
  text: string;
}
const cases: Case[] = buildDataset().cases;

// Limit dla każdego testu, który woła redactPII na całym korpusie (przypadki benchmarku, często także
// ADVERSARIAL), nieraz po kilka razy na zestaw masek i tryb: do ok. 2,4 s na komputerze autora, a pod
// obciążeniem (CI, pliki równolegle) ponad domyślny limit vitest 5 s (6,1 s na Node 20). To testy
// poprawności, nie wydajności: limit chroni tylko przed zawieszeniem. Pomiar czasu z progiem byłby
// w pomiar-czasu.ts, tu go nie ma.
const LIMIT_TESTU_KORPUSU = 60_000;

/** Mapowanie id → wynik redakcji — czytelny, stabilny obraz do snapshotu. */
function redactAll(opts?: { pseudonyms?: boolean; types?: PiiType[] }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cases) out[c.id] = redactPII(c.text, opts).redacted;
  return out;
}

test(
  'golden: korpus benchmarku — wariant domyślny (wszystkie typy)',
  () => {
    expect(redactAll()).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

test(
  'golden: korpus benchmarku — pseudonimizacja osób ([OSOBA-A]…)',
  () => {
    expect(redactAll({ pseudonyms: true })).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

// Wariant z filtrem `types` — inna ścieżka bramkowania `on()`. Maskujemy TYLKO dane
// strukturalne (bez osób/adresów), żeby zamrozić także zachowanie filtra typów.
const STRUCT_ONLY: PiiType[] = ['PESEL', 'NIP', 'REGON', 'IBAN', 'NR-KONTA', 'EMAIL', 'TELEFON'];
test(
  'golden: korpus benchmarku — filtr types (tylko strukturalne)',
  () => {
    expect(redactAll({ types: STRUCT_ONLY })).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

// ── Zbiór adwersarialny — celuje w strażniki dotykane przez helpery A2–A5 ──
// Każdy wpis broni konkretnej granicy precyzji (patrz komentarze w passes/ i guards/). Zamrożenie ich
// osobno daje czytelny, samodokumentujący się obraz „co ma zostać, a co zniknąć".
const ADVERSARIAL: Record<string, string> = {
  'krs-literal': 'Spółka wpisana do KRS 0000123456 w rejestrze przedsiębiorców.',
  'nip-etykieta': 'NIP: 527-10-40-458 oraz drugi NIP 1234567890 w piśmie.',
  'nip-zla-suma': 'Numer 1234567891 nie jest poprawnym NIP-em (zła suma).',
  'pesel-etykieta-nowa-linia': 'Dane pacjenta\nPESEL:\n44051401359\nOddział: kardiologia',
  'regon-etykieta': 'REGON 123456785 oraz REGON: 00000000 w nagłówku.',
  'iban-i-konto': 'Nr konta do zwrotu: PL61 1090 1014 0000 0712 1981 2874, rachunek bankowy.',
  'karta-visa': 'Do zwrotu na kartę 4111 1111 1111 1111, dziękuję.',
  'karta-mastercard': 'Płatność kartą 5555-5555-5555-4444 zaksięgowana.',
  'karta-amex': 'Karta Amex 378282246310005 na fakturze.',
  'nie-karta-16cyfr': 'Zamówienie nr 1111222233334444 w systemie (to nie karta).',
  'karta-po-art': 'Zgodnie z art. 4111 1111 1111 1111 (odwołanie, nie karta).',
  'legal-ref-nie-telefon': 'Zgodnie z art. 123 456 789 Kodeksu cywilnego oraz § 12 ust. 3.',
  'sygnatura-akt': 'Sygn. akt II CSK 234/19 rozpoznano na rozprawie.',
  'miasto-wielowyraz-kod': 'Adres: 33-300 Nowy Sącz, ul. Długa 5.',
  'miasto-zielona-gora': 'Mieszka w 65-001 Zielona Góra przy alei Wojska Polskiego 1.',
  'miasto-przed-adresem': 'Warszawa, ul. Marszałkowska 1 — siedziba spółki.',
  'adres-pelny': 'Zamieszkały przy ul. Polnej 12/3, 00-950 Warszawa.',
  'telefon-plus48': 'Kontakt telefoniczny: +48 600 700 800 lub 601-202-303.',
  'email-diakrytyka': 'Adres: piotr.wiśniewski@przykład.pl w nagłówku wiadomości.',
  'url-ochrona': 'Zobacz https://example.com/user?name=Kowalski&email=jan@x.pl w systemie.',
  'para-osoba': 'Sprawę prowadzi pan Bąkiewicz wraz z radcą Trzebiatowskim.',
  'pseudonim-powtorzenie':
    'Jan Kowalski i Anna Kowalska. Kowalski złożył wniosek, Kowalska podpisała.',
  'lowercase-run': 'od jan kowalski dostałem pismo, z marek górski rozmawiałem wczoraj.',
  'xml-json-klucze': '{"firstName":"Jan","lastName":"Kowalski","pesel":"44051401359"}',
  'dowod-walidacja': 'Dowód osobisty ABA300000 oraz kwota PLN 300000 do wypłaty.',
  'data-urodzenia': 'Ur. 12 marca 1985 r. w Krakowie, obecnie emeryt.',
  'vin-mac-ip': 'VIN: 1HGCM82633A004352, MAC 00:1A:2B:3C:4D:5E, IP 192.168.1.1.',
  // ── Wielkość liter w imionach/nazwiskach (v0.29.6) ──
  // must-mask: imię/nazwisko po silnym wyzwalaczu lub w polu — NIEZALEŻNIE od wielkości liter
  'casing-self-mixed': 'Dzień dobry, nazywam się pAMELA nOWAK i piszę w sprawie umowy.',
  'casing-self-caps': 'Nazywam się PAMELA NOWAK, proszę o kontakt.',
  'casing-self-lower': 'nazywam się pamela nowak, mam pytanie do urzędu.',
  'casing-imie-caps': 'mam na imię PAMELA i dzwonię w sprawie faktury.',
  'casing-form-lower': 'Imię: pamela\nNazwisko: nowak\nOddział: kardiologia',
  'casing-pair-caps': 'PAMELA NOWAK złożyła wniosek w urzędzie miasta.',
  'casing-pair-lower': 'pisała do nas pamela nowak w sprawie zwrotu nadpłaty.',
  'casing-json-lower': '{"firstName":"pamela","lastName":"nowak"}',
  // must-NOT-mask: granice precyzji przy poluzowaniu casingu
  'casing-pan-czasownik': 'Pan był wczoraj w urzędzie, a Pani ma rację w tej sprawie.',
  'casing-self-nie-nazwa': 'nazywam się tak, jak trzeba, i nic więcej nie dodam.',
  'casing-naglowek-caps': 'USTAWA O OCHRONIE DANYCH OSOBOWYCH — SĄD OKRĘGOWY W WARSZAWIE.',
  'casing-homonim-lower': 'to jest jagoda, a obok rośnie kalina i róża pnąca.',
  // ── Tytuł/rola + imię/nazwisko WERSALIKAMI (v0.29.7) ──
  'allcaps-sso': 'W składzie: przewodniczący SSO JAN KOWALSKI wydał wyrok.',
  'allcaps-panem': 'Rozmawiałem z PANEM MARKIEM WIŚNIEWSKIM w tej sprawie.',
  'allcaps-pan-surname': 'Wezwanie otrzymał PAN KOWALSKI dnia wczorajszego.',
  'allcaps-rola': 'POZWANY JAN KOWALSKI oraz ŚWIADEK ANNA NOWAK stawili się.',
  'allcaps-instytucje-keep':
    'SĄD OKRĘGOWY W WARSZAWIE oraz UNIWERSYTET WARSZAWSKI, WOJEWODA MAZOWIECKI.',
};

test('golden: zbiór adwersarialny — wariant domyślny', () => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(ADVERSARIAL)) out[k] = redactPII(v).redacted;
  expect(out).toMatchSnapshot();
});

test('golden: zbiór adwersarialny — pseudonimizacja', () => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(ADVERSARIAL))
    out[k] = redactPII(v, { pseudonyms: true }).redacted;
  expect(out).toMatchSnapshot();
});

// ── Idempotencja — placeholdery nie zawierają cyfr ani „@", więc drugi przebieg nic nie zmienia ──
test(
  'idempotencja: redactPII(redactPII(x)) === redactPII(x) na całym korpusie',
  () => {
    for (const c of cases) {
      const once = redactPII(c.text).redacted;
      const twice = redactPII(once).redacted;
      expect(twice).toBe(once);
    }
  },
  LIMIT_TESTU_KORPUSU,
);

test(
  'idempotencja: także z pseudonimizacją',
  () => {
    for (const c of cases) {
      const once = redactPII(c.text, { pseudonyms: true }).redacted;
      const twice = redactPII(once, { pseudonyms: true }).redacted;
      expect(twice).toBe(once);
    }
  },
  LIMIT_TESTU_KORPUSU,
);

// Lista `found` (typ, liczba, kolejność pierwszego wykrycia) jest częścią publicznego wyniku.
function foundAll(opts?: { pseudonyms?: boolean }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cases)
    out[c.id] = redactPII(c.text, opts)
      .found.map((f) => `${f.type}:${f.count}`)
      .join(' ');
  for (const [k, v] of Object.entries(ADVERSARIAL))
    out[`adv:${k}`] = redactPII(v, opts)
      .found.map((f) => `${f.type}:${f.count}`)
      .join(' ');
  return out;
}

test(
  'golden: lista found — wariant domyślny',
  () => {
    expect(foundAll()).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

test(
  'golden: lista found — pseudonimizacja',
  () => {
    expect(foundAll({ pseudonyms: true })).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

// Własne placeholdery (`options.masks`) idą inną ścieżką niż domyślne maski.
const CUSTOM_MASKS = {
  IMIE: '<<osoba>>',
  ADRES: '<<adres>>',
  MIEJSCOWOSC: '<<miejsce>>',
  'KOD-POCZTOWY': '<<kod>>',
  'DATA-UR': '<<data>>',
  PESEL: '<<pesel>>',
} as const;
test(
  'golden: korpus benchmarku — własne maski',
  () => {
    const out: Record<string, string> = {};
    for (const c of cases) out[c.id] = redactPII(c.text, { masks: CUSTOM_MASKS }).redacted;
    for (const [k, v] of Object.entries(ADVERSARIAL))
      out[`adv:${k}`] = redactPII(v, { masks: CUSTOM_MASKS }).redacted;
    expect(out).toMatchSnapshot();
  },
  LIMIT_TESTU_KORPUSU,
);

// Własna maska zmienia tylko tekst placeholdera. Po zamianie własnych masek z powrotem na domyślne
// wynik musi być identyczny z domyślnym: kotwice i domknięcia czytające wstawione maski nie mogą
// zależeć od ich domyślnego brzmienia.
const RENAMED_MASKS = Object.fromEntries(
  (Object.keys(MASK) as PiiType[]).map((t) => [t, `[ZAKRYTE ${t}]`]),
) as Record<PiiType, string>;
const backToDefault = (s: string): string =>
  (Object.keys(RENAMED_MASKS) as PiiType[]).reduce(
    (acc, t) => acc.split(RENAMED_MASKS[t]).join(MASK[t]),
    s,
  );
test.each([
  ['domyślnie', {}],
  ['z pseudonimizacją', { pseudonyms: true }],
] as const)(
  'własne maski: wynik %s = wynik domyślny z podmienionym tekstem masek (cały korpus)',
  (_n, opts) => {
    const texts = [...cases.map((c) => c.text), ...Object.values(ADVERSARIAL)];
    for (const text of texts) {
      expect(backToDefault(redactPII(text, { ...opts, masks: RENAMED_MASKS }).redacted)).toBe(
        redactPII(text, opts).redacted,
      );
    }
  },
  LIMIT_TESTU_KORPUSU,
);

// Własne maski podstawia redactPII dopiero po wykryciu, więc wynik z dowolnym zestawem masek to wynik
// domyślny z podmienionymi maskami, a lista found się nie zmienia. Także dla masek, których nie da się
// rozpoznać w tekście: pustych, z samej spacji albo interpunkcji, wspólnych dla wszystkich typów,
// ze znakami specjalnymi zamiany ('$&').
const ALL_TYPES = Object.keys(MASK) as PiiType[];
const sameMask = (m: string): Record<PiiType, string> =>
  Object.fromEntries(ALL_TYPES.map((t) => [t, m])) as Record<PiiType, string>;
/** Wynik domyślny z maskami domyślnymi zamienionymi na własne (najdłuższe pierwsze, jedno przejście). */
function withOwn(defaultOut: string, masks: Partial<Record<PiiType, string>>): string {
  const swap = new Map<string, string>();
  for (const t of ALL_TYPES) swap.set(MASK[t], masks[t] ?? MASK[t]);
  const alt = [...swap.keys()].sort((a, b) => b.length - a.length).map(escapeRe);
  return defaultOut.replace(new RegExp(alt.join('|'), 'g'), (m) => swap.get(m) ?? m);
}
const OWN_MASK_SETS: [string, Partial<Record<PiiType, string>>][] = [
  ['pusta maska osoby', { IMIE: '' }],
  ['puste maski wszystkich typów', sameMask('')],
  ['spacja', sameMask(' ')],
  ['łącznik', sameMask('-')],
  ['kropka', sameMask('.')],
  ['gwiazdki', sameMask('***')],
  ['wspólna [UKRYTE]', sameMask('[UKRYTE]')],
  ['maska z „$&”', { IMIE: '<$&>', ADRES: '$&', PESEL: "$'$`" }],
];
test.each(OWN_MASK_SETS)(
  'własne maski (%s): wynik = domyślny z podmienionymi maskami, found bez zmian',
  (_n, masks) => {
    const texts = [...cases.map((c) => c.text), ...Object.values(ADVERSARIAL)];
    for (const opts of [{}, { pseudonyms: true }]) {
      for (const text of texts) {
        const def = redactPII(text, opts);
        const own = redactPII(text, { ...opts, masks });
        expect(own.redacted).toBe(withOwn(def.redacted, masks));
        expect(own.found).toEqual(def.found);
      }
    }
  },
  LIMIT_TESTU_KORPUSU,
);

// IBAN i NR-KONTA mają wspólną maskę domyślną; różne maski własne trafiają do właściwego typu.
test(
  'własne maski: różne maski dla IBAN i NR-KONTA',
  () => {
    const masks = { IBAN: '[IBAN]', 'NR-KONTA': '[KONTO]' };
    const text =
      'Wpłata na PL61109010140000071219812874, nr konta: 61 1090 1014 0000 0712 1981 2875.';
    const r = redactPII(text, { masks });
    expect(r.redacted).toBe('Wpłata na [IBAN], nr konta: [KONTO].');
    expect(r.found).toEqual(redactPII(text).found);
    const texts = [...cases.map((c) => c.text), ...Object.values(ADVERSARIAL)];
    for (const t of texts) {
      expect(redactPII(t, { masks }).redacted.replace(/\[IBAN\]|\[KONTO\]/g, MASK.IBAN)).toBe(
        redactPII(t).redacted,
      );
    }
  },
  LIMIT_TESTU_KORPUSU,
);

// Ponowny przebieg z tymi samymi maskami: maski rozpoznawalne jak tekst (bez cyfr i „@”) nie są
// danymi, więc wynik się nie zmienia. Zestaw sprawdzany na całym korpusie.
test(
  'własne maski: ponowny przebieg nie zmienia wyniku (maski w nawiasach)',
  () => {
    const masks = Object.fromEntries(ALL_TYPES.map((t) => [t, `[UKRYTE ${t}]`])) as Record<
      PiiType,
      string
    >;
    const texts = [...cases.map((c) => c.text), ...Object.values(ADVERSARIAL)];
    for (const t of texts) {
      const once = redactPII(t, { masks }).redacted;
      expect(redactPII(once, { masks }).redacted).toBe(once);
    }
  },
  LIMIT_TESTU_KORPUSU,
);
