/**
 * Syntetyczny zbiór ewaluacyjny do benchmarku precision/recall anonimizacji polskiego PII.
 *
 * DETERMINIZM: wszystkie wartości losowe pochodzą z PRNG mulberry32 z STAŁYM ziarnem
 * (SEED poniżej). Brak wywołań Math.random() bez ziarna — dwa uruchomienia generatora
 * dają IDENTYCZNY zbiór (stabilne porównania między wersjami silnika).
 *
 * Format przypadku:
 *   { id, category, text, mustMask: [...], mustKeep: [...] }
 *   - mustMask — dokładne podłańcuchy, które MUSZĄ zniknąć z wyniku redakcji (miara recall);
 *   - mustKeep — podłańcuchy, które MUSZĄ pozostać (miara precision-proxy; „zjedzenie"
 *     ich przez maskę to fałszywy pozytyw).
 *
 * Kategorie:
 *   - osoby-podstawowe — imię+nazwisko w mianowniku (konteksty: urzędowy/prawniczy/czatowy),
 *     formy żeńskie, mnogie, nazwiska dwuczłonowe, wyzwalacze („nazywam się", „Pan/Pani");
 *   - osoby-odmiana   — samo nazwisko w odmianie (dopełniacz/celownik/narzędnik, l.mn.)
 *     oraz odmienione pary „Jana Kowalskiego" (imię odmienione = znany słaby punkt słownika);
 *   - osoby-rzadkie   — nazwiska rzadkie/wymyślone (Bąkiewicz, Krzemieniecka, Gzowski…),
 *     z imieniem słownikowym, z imieniem rzadkim, solo w odmianie, z wyzwalaczem;
 *   - strukturalne    — PESEL/NIP/REGON/IBAN/telefon/e-mail/kod pocztowy/adres/data ur./dowód
 *     (wszystkie sumy kontrolne LICZONE w generatorze i weryfikowane asercją);
 *   - negatywy        — NIE wolno maskować: numery przepisów, sygnatury akt, Dz.U. poz.,
 *     instytucje, homonimy nazwisk (Wilk/Lis/Baran… jako zwierzęta itp.),
 *     ciągi 10–11 cyfr ze złą sumą kontrolną.
 *
 * Generator asercjami pilnuje własnej spójności: każda wartość „ważna" naprawdę przechodzi
 * walidację sum kontrolnych rdzenia, każda „zła" — nie przechodzi, a każdy podłańcuch
 * mustMask/mustKeep faktycznie występuje w tekście przypadku.
 */

import {
  isValidPesel,
  isValidNip,
  isValidRegon9,
  isValidRegon14,
  isValidIban,
  isValidDowod,
} from '../../packages/core/dist/index.js';

/** Stałe ziarno — zmiana ziarna to ŚWIADOMA zmiana wersji zbioru. */
export const SEED = 20260704;

// ============================================================================
// Deterministyczny PRNG (mulberry32) + pomocnicze
// ============================================================================

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const randDigits = (rng, n) => Array.from({ length: n }, () => randInt(rng, 0, 9)).join('');

/** Asercja spójności generatora — błąd tutaj to błąd w SAMYM zbiorze, nie w silniku. */
function assert(cond, msg) {
  if (!cond) throw new Error(`[dataset] Błąd spójności zbioru: ${msg}`);
}

// ============================================================================
// Generatory wartości strukturalnych — sumy kontrolne liczone NA MIEJSCU
// ============================================================================

/** PESEL: data 1950–1999 (miesiąc bez przesunięcia stulecia) + seria + cyfra kontrolna. */
function genPesel(rng) {
  const yy = String(randInt(rng, 50, 99)).padStart(2, '0');
  const mm = String(randInt(rng, 1, 12)).padStart(2, '0');
  const dd = String(randInt(rng, 1, 28)).padStart(2, '0');
  const serial = randDigits(rng, 4);
  const d10 = yy + mm + dd + serial;
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(d10[i]) * w[i];
  const control = (10 - (sum % 10)) % 10;
  const pesel = d10 + String(control);
  assert(isValidPesel(pesel), `wygenerowany PESEL ${pesel} nie przechodzi walidacji`);
  return pesel;
}

/** NIP: 9 cyfr + cyfra kontrolna (sum%11); wynik 10 jest niedozwolony → losujemy ponownie. */
function genNip(rng) {
  for (;;) {
    const d9 = String(randInt(rng, 1, 9)) + randDigits(rng, 8);
    const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += Number(d9[i]) * w[i];
    const control = sum % 11;
    if (control === 10) continue; // taka kombinacja nie tworzy poprawnego NIP
    const nip = d9 + String(control);
    assert(isValidNip(nip), `wygenerowany NIP ${nip} nie przechodzi walidacji`);
    return nip;
  }
}

/** REGON 9-cyfrowy: 8 cyfr + kontrola (sum%11, 10→0). */
function genRegon9(rng) {
  const d8 = String(randInt(rng, 1, 9)) + randDigits(rng, 7);
  const w = [8, 9, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(d8[i]) * w[i];
  const control = sum % 11 === 10 ? 0 : sum % 11;
  const regon = d8 + String(control);
  assert(isValidRegon9(regon), `wygenerowany REGON9 ${regon} nie przechodzi walidacji`);
  return regon;
}

/** REGON 14-cyfrowy: 13 cyfr + kontrola (sum%11, 10→0). */
function genRegon14(rng) {
  const d13 = String(randInt(rng, 1, 9)) + randDigits(rng, 12);
  const w = [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8];
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(d13[i]) * w[i];
  const control = sum % 11 === 10 ? 0 : sum % 11;
  const regon = d13 + String(control);
  assert(isValidRegon14(regon), `wygenerowany REGON14 ${regon} nie przechodzi walidacji`);
  return regon;
}

/** mod 97 dla łańcucha IBAN po zamianie liter na liczby (A=10 … Z=35) — bez BigInt. */
function ibanMod97(s) {
  let remainder = 0;
  for (const ch of s) {
    const code = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const c of code) remainder = (remainder * 10 + Number(c)) % 97;
  }
  return remainder;
}

/**
 * IBAN PL: losowe 24 cyfry BBAN + POLICZONE cyfry kontrolne mod-97
 * (check = 98 − mod97(BBAN + "PL00")). Wynik: „PL" + 26 cyfr (28 znaków).
 */
function genIbanPl(rng) {
  const bban = randDigits(rng, 24);
  const check = String(98 - ibanMod97(bban + 'PL00')).padStart(2, '0');
  const iban = 'PL' + check + bban;
  assert(isValidIban(iban), `wygenerowany IBAN ${iban} nie przechodzi walidacji mod-97`);
  return iban;
}

/**
 * Nr dowodu: 3 litery + cyfra kontrolna (pozycja 4, waga 9) + 5 cyfr.
 * Suma ważona wszystkich 9 znaków (A=10…Z=35) musi być podzielna przez 10;
 * 9d ≡ −S (mod 10), a 9⁻¹ (mod 10) = 9, stąd d = 9·(10 − S%10) mod 10.
 */
function genDowod(rng) {
  const letters = Array.from({ length: 3 }, () =>
    String.fromCharCode(65 + randInt(rng, 0, 25)),
  ).join('');
  const tail = randDigits(rng, 5);
  const w = [7, 3, 1, 9, 7, 3, 1, 7, 3]; // jak isValidDowod (wagi poprawione w 0.29.13)
  const chars = letters + '0' + tail; // miejsce kontrolne tymczasowo 0
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    if (i === 3) continue; // pozycję kontrolną liczymy osobno
    const ch = chars[i];
    const val = /[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : Number(ch);
    sum += val * w[i];
  }
  const d = (9 * ((10 - (sum % 10)) % 10)) % 10;
  const dowod = letters + String(d) + tail;
  assert(isValidDowod(dowod), `wygenerowany nr dowodu ${dowod} nie przechodzi walidacji`);
  return dowod;
}

/** Zepsuj sumę kontrolną: podbij ostatnią cyfrę o 1 (mod 10). */
function flipLastDigit(s) {
  const last = Number(s[s.length - 1]);
  return s.slice(0, -1) + String((last + 1) % 10);
}

/** Grupowanie cyfr po 4 (czytelny zapis IBAN/NRB). */
const group4 = (digits) => digits.match(/.{1,4}/g).join(' ');

// ============================================================================
// Budowa zbioru
// ============================================================================

export function buildDataset() {
  const rng = mulberry32(SEED);

  // ── Wartości strukturalne (KOLEJNOŚĆ generacji = stabilność zbioru; nie przestawiać) ──
  const P3 = genPesel(rng);
  const P4 = genPesel(rng);
  const P5 = genPesel(rng);
  const P6 = genPesel(rng);
  const NIP1 = genNip(rng);
  const R9B = genRegon9(rng);
  const R14 = genRegon14(rng);
  const IBAN_A = genIbanPl(rng); // ciągły, z prefiksem PL
  const IBAN_B = genIbanPl(rng); // zapis grupowany spacjami
  const NRB_A = genIbanPl(rng).slice(2); // 26 cyfr (bez PL) — kotwica „konto/rachunek"
  const NRB_B = genIbanPl(rng).slice(2);
  const IBAN_BAD = flipLastDigit(genIbanPl(rng));
  const DOWOD_B = genDowod(rng);

  // Wartości stałe z zadania — weryfikujemy sumy kontrolne przy budowie zbioru.
  assert(isValidPesel('44051401359'), 'stały PESEL 44051401359 powinien być poprawny');
  assert(isValidPesel('90010112349'), 'stały PESEL 90010112349 powinien być poprawny');
  assert(isValidNip('1234563218'), 'stały NIP 1234563218 powinien być poprawny');
  assert(isValidRegon9('123456785'), 'stały REGON 123456785 powinien być poprawny');
  assert(isValidDowod('ABA300000'), 'stały nr dowodu ABA300000 powinien być poprawny');
  // …a wartości celowo błędne NIE mogą przechodzić walidacji:
  assert(!isValidPesel('44051401350'), 'PESEL 44051401350 ma być błędny');
  assert(!isValidNip('1234563210'), 'NIP 1234563210 ma być błędny');
  assert(!isValidRegon9('123456784'), 'REGON 123456784 ma być błędny');
  assert(!isValidIban(IBAN_BAD), `IBAN ${IBAN_BAD} ma być błędny`);
  assert(!isValidDowod('ABA300001'), 'nr dowodu ABA300001 ma być błędny');
  assert(!isValidPesel('12345678901'), 'ciąg 12345678901 ma być błędny jako PESEL');
  assert(!isValidNip('4561237891'), 'ciąg 4561237891 ma być błędny jako NIP');

  const cases = [];
  const counters = new Map();
  /** Dodaj przypadek z automatyczną numeracją w kategorii. */
  const add = (category, prefix, text, mustMask, mustKeep = []) => {
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    cases.push({
      id: `${prefix}-${String(n).padStart(2, '0')}`,
      category,
      text,
      mustMask,
      mustKeep,
    });
  };
  const osp = (t, mm, mk) => add('osoby-podstawowe', 'os-p', t, mm, mk);
  const oso = (t, mm, mk) => add('osoby-odmiana', 'os-o', t, mm, mk);
  const osr = (t, mm, mk) => add('osoby-rzadkie', 'os-r', t, mm, mk);
  // osoby-rzadkie-ner: nazwiska, których rdzeń deterministyczny NIE łapie (brak wyzwalacza,
  // brak sufiksu -ski/-cki/-icz/-czyk, nazwiska obce) — tu warstwa NER ma dać przewagę recall.
  const osrn = (t, mm, mk) => add('osoby-rzadkie-ner', 'os-rn', t, mm, mk);
  // osoby-slownik: częste nazwiska z rozszerzonego słownika PESEL (bez sufiksu -ski/-cki/-icz/-czyk),
  // samodzielnie/w odmianie, bez wyzwalacza — rdzeń deterministyczny łapie je BEZ AI (strażnik słownika).
  const osd = (t, mm, mk) => add('osoby-slownik', 'os-sl', t, mm, mk);
  const str = (t, mm, mk) => add('strukturalne', 'str', t, mm, mk);
  const neg = (t, mk) => add('negatywy', 'neg', t, [], mk);

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBY-PODSTAWOWE — mianownik, konteksty urzędowe/prawnicze/czatowe
  // ──────────────────────────────────────────────────────────────────────────
  osp(
    'Pozwany Jan Kowalski nie stawił się na rozprawie.',
    ['Jan', 'Kowalski'],
    ['Pozwany', 'rozprawie'],
  );
  osp(
    'Powódka Anna Nowak wniosła o zasądzenie kosztów.',
    ['Anna', 'Nowak'],
    ['Powódka', 'kosztów'],
  );
  osp(
    'Świadek Piotr Wiśniewski zeznał, że widział zdarzenie.',
    ['Piotr', 'Wiśniewski'],
    ['Świadek'],
  );
  osp(
    'Umowę podpisała Katarzyna Zielińska w obecności notariusza.',
    ['Katarzyna', 'Zielińska'],
    ['notariusza'],
  );
  osp(
    'Wniosek złożył Tomasz Szymański dnia 12 marca.',
    ['Tomasz', 'Szymański'],
    ['Wniosek', '12 marca'],
  );
  osp('Magdalena Woźniak została powołana do zarządu.', ['Magdalena', 'Woźniak'], ['zarządu']);
  osp(
    'Krzysztof Kaczmarek prowadzi warsztat przy rynku.',
    ['Krzysztof', 'Kaczmarek'],
    ['warsztat'],
  );
  osp('Na spotkanie przyszedł Marek Mazur z dokumentami.', ['Marek', 'Mazur'], ['dokumentami']);
  osp('Ewa Lewandowska odebrała przesyłkę osobiście.', ['Ewa', 'Lewandowska'], ['przesyłkę']);
  osp('hej, pisze do was Jakub Dąbrowski, mam pytanie o umowę', ['Jakub', 'Dąbrowski'], ['umowę']);
  // v0.46.x: IMIĘ+NAZWISKO małymi literami (niechlujny zapis) — imię ze słownika + nazwisko morfologiczne
  osp('imię i nazwisko: jan kowalski', ['jan', 'kowalski'], []);
  osp('od anna nowak dostałem pismo', ['anna', 'nowak'], ['dostałem', 'pismo']);
  osp('pełnomocnik: anna kowalska-nowak', ['anna', 'kowalska-nowak'], ['pełnomocnik']);
  // formy żeńskie
  osp('Anna Kowalska wygrała sprawę w drugiej instancji.', ['Anna', 'Kowalska'], ['instancji']);
  osp(
    'Agnieszka Wiśniewska złożyła reklamację w sklepie.',
    ['Agnieszka', 'Wiśniewska'],
    ['reklamację'],
  );
  osp('Nowa księgowa to Joanna Zielińska.', ['Joanna', 'Zielińska'], ['księgowa']);
  // liczba mnoga
  osp(
    'Anna i Jan Kowalscy kupili mieszkanie na osiedlu.',
    ['Anna', 'Jan', 'Kowalscy'],
    ['mieszkanie'],
  );
  osp('Państwo Nowakowie wynajmują lokal od miasta.', ['Nowakowie'], ['lokal']);
  // nazwiska dwuczłonowe z myślnikiem
  osp('Maria Nowak-Kowalska reprezentuje spółkę.', ['Maria', 'Nowak-Kowalska'], ['spółkę']);
  osp(
    'Pełnomocnikiem jest Karolina Zielińska-Wójcik.',
    ['Karolina', 'Zielińska-Wójcik'],
    ['Pełnomocnikiem'],
  );
  osp('Pismo podpisała Hanna Kowalczyk-Nowak.', ['Hanna', 'Kowalczyk-Nowak'], ['Pismo']);
  // wyzwalacze kontekstu
  osp(
    'Nazywam się Robert Malinowski i piszę w sprawie faktury.',
    ['Robert', 'Malinowski'],
    ['faktury'],
  );
  osp('Mam na imię Weronika, nazwisko Sobczak.', ['Weronika', 'Sobczak'], []);
  osp('Pan Wiśniewski nie odpowiada na wezwania.', ['Wiśniewski'], ['nie odpowiada', 'wezwania']);
  osp('Proszę przekazać dokumenty pani Kowalskiej.', ['Kowalskiej'], ['dokumenty']);
  osp('Imię i nazwisko: Adrian Borkowski.', ['Adrian', 'Borkowski'], []);
  // v0.29.6: nietypowa WIELKOŚĆ LITER imienia/nazwiska w KONTEKŚCIE (self-ID, pole, para)
  osp('nazywam się pAMELA nOWAK i czekam na odpowiedź.', ['pAMELA', 'nOWAK'], ['odpowiedź']);
  osp('Nazywam się PAMELA NOWAK, proszę o kontakt telefoniczny.', ['PAMELA', 'NOWAK'], ['kontakt']);
  osp('mam na imię PAMELA i dzwonię w sprawie faktury.', ['PAMELA'], ['faktury']);
  osp('Imię: pamela\nNazwisko: nowak', ['pamela', 'nowak'], []);
  osp('PAMELA NOWAK złożyła wniosek w urzędzie miasta.', ['PAMELA', 'NOWAK'], ['wniosek']);
  // v0.29.7: TYTUŁ/ROLA + imię/nazwisko WERSALIKAMI (tytuł zostaje, nazwisko potwierdzone słownikiem)
  osp('W składzie SSO JAN KOWALSKI wydał wyrok.', ['JAN KOWALSKI'], ['składzie', 'wyrok']);
  osp('Rozmawiałem z PANEM MARKIEM WIŚNIEWSKIM osobiście.', ['MARKIEM WIŚNIEWSKIM'], ['osobiście']);
  osp(
    'POZWANY JAN KOWALSKI nie stawił się na rozprawie.',
    ['JAN KOWALSKI'],
    ['POZWANY', 'rozprawie'],
  );
  osp(
    'Wezwanie otrzymał PAN KOWALSKI dnia wczorajszego.',
    ['KOWALSKI'],
    ['Wezwanie', 'wczorajszego'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBY-ODMIANA — samo nazwisko w przypadku zależnym (bez imienia, bez wyzwalacza)
  // ──────────────────────────────────────────────────────────────────────────
  // odmiana rzeczownikowa: dopełniacz / celownik / narzędnik
  oso('Sprawę Nowaka umorzono z braku dowodów.', ['Nowaka'], ['umorzono', 'dowodów']);
  oso('Sąd doręczył Nowakowi odpis wyroku.', ['Nowakowi'], ['Sąd', 'wyroku']);
  oso('Ugoda zawarta z Nowakiem obowiązuje od stycznia.', ['Nowakiem'], ['Ugoda', 'stycznia']);
  oso('Pełnomocnik Wójcika złożył apelację.', ['Wójcika'], ['apelację']);
  oso('Wierzyciel wystąpił przeciwko Wójcikowi z pozwem.', ['Wójcikowi'], ['Wierzyciel']);
  oso('Negocjacje z Wójcikiem zakończyły się ugodą.', ['Wójcikiem'], ['ugodą']);
  oso('Zeznania Kaczmarka potwierdzili sąsiedzi.', ['Kaczmarka'], ['sąsiedzi']);
  oso('Komornik zajął wynagrodzenie Woźniaka.', ['Woźniaka'], ['Komornik']);
  oso('Grunt należał wcześniej do Kowalczyka.', ['Kowalczyka'], ['Grunt']);
  // odmiana przymiotnikowa (-ski/-cki)
  oso('Wniosek Kowalskiego oddalono w całości.', ['Kowalskiego'], ['Wniosek']);
  oso('Kowalskiemu wręczono wypowiedzenie umowy.', ['Kowalskiemu'], ['wypowiedzenie']);
  oso('Protokół podpisano razem z Kowalskim.', ['Kowalskim'], ['Protokół']);
  oso('Apelacja Wiśniewskiego okazała się skuteczna.', ['Wiśniewskiego'], ['Apelacja']);
  oso('Sąd przyznał Wiśniewskiemu zwrot kosztów.', ['Wiśniewskiemu'], ['zwrot kosztów']);
  oso('Obrońca Zielińskiego wniósł o uniewinnienie.', ['Zielińskiego'], ['Obrońca']);
  // formy żeńskie odmienione
  oso('Zeznania Wiśniewskiej uznano za wiarygodne.', ['Wiśniewskiej'], ['wiarygodne']);
  oso('Sprawę przeciwko Zielińskiej zawieszono.', ['Zielińskiej'], ['zawieszono']);
  oso('Rozmawiałem z Kowalską o warunkach najmu.', ['Kowalską'], ['najmu']);
  oso('Mieszkanie Kamińskiej zostało wycenione.', ['Kamińskiej'], ['wycenione']);
  // liczba mnoga odmieniona
  oso('Nieruchomość Kowalskich objęto hipoteką.', ['Kowalskich'], ['hipoteką']);
  oso('Spadek po Nowakach podzielono na troje dzieci.', ['Nowakach'], ['Spadek']);
  oso('Roszczenia Wiśniewskich przedawniły się w maju.', ['Wiśniewskich'], ['przedawniły']);
  // odmienione pary imię+nazwisko (imię w przypadku zależnym — poza słownikiem mianowników)
  oso('Pozew Jana Kowalskiego wpłynął we wtorek.', ['Jana', 'Kowalskiego'], ['Pozew']);
  oso(
    'Sąd wysłuchał Anny Wiśniewskiej na rozprawie zdalnej.',
    ['Anny', 'Wiśniewskiej'],
    ['rozprawie'],
  );
  oso('Zarzuty postawiono Piotrowi Zielińskiemu.', ['Piotrowi', 'Zielińskiemu'], ['Zarzuty']);
  oso('Nagrodę wręczono Magdalenie Woźniak.', ['Magdalenie', 'Woźniak'], ['Nagrodę']);
  // rejestr potoczny/czatowy
  oso('u Szymańskiego w biurze zostawiłem parasol', ['Szymańskiego'], ['parasol']);
  oso('pytałem Lewandowskiego, ale nie odpisał', ['Lewandowskiego'], ['nie odpisał']);
  oso('wczoraj widziałem Dąbrowskiego w urzędzie', ['Dąbrowskiego'], ['urzędzie']);
  oso('Krawczykowi nikt nie uwierzył.', ['Krawczykowi'], ['nie uwierzył']);
  oso('Dokumenty od Grabowskiej dotarły pocztą.', ['Grabowskiej'], ['pocztą']);
  oso('Decyzję wysłano do Jankowskich.', ['Jankowskich'], ['Decyzję']);

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBY-RZADKIE — nazwiska rzadkie/wymyślone (spoza słownika najczęstszych)
  // ──────────────────────────────────────────────────────────────────────────
  // z imieniem słownikowym (kotwica na imieniu powinna działać)
  osr('Marek Bąkiewicz podpisał protokół odbioru.', ['Marek', 'Bąkiewicz'], ['protokół']);
  osr('Alicja Krzemieniecka złożyła wniosek o urlop.', ['Alicja', 'Krzemieniecka'], ['urlop']);
  osr('Tadeusz Gzowski wynajął magazyn pod miastem.', ['Tadeusz', 'Gzowski'], ['magazyn']);
  osr(
    'Ewelina Zdrojewczyk odebrała nagrodę jubileuszową.',
    ['Ewelina', 'Zdrojewczyk'],
    ['nagrodę'],
  );
  osr('Norbert Pękalski przesłał ofertę w terminie.', ['Norbert', 'Pękalski'], ['ofertę']);
  // imię rzadkie + nazwisko rzadkie (poza słownikiem imion — pełny test NER)
  osr(
    'Świętomira Gzowska przyszła na przesłuchanie.',
    ['Świętomira', 'Gzowska'],
    ['przesłuchanie'],
  );
  osr(
    'Bożydar Krzemieniecki prowadzi kancelarię w Radomiu.',
    ['Bożydar', 'Krzemieniecki'],
    ['Radomiu'],
  );
  osr(
    'Protokół sporządził Wieńczysław Trzebiatowski.',
    ['Wieńczysław', 'Trzebiatowski'],
    ['Protokół'],
  );
  // solo w odmianie (bez imienia i wyzwalacza — poza zasięgiem słownika rdzenia)
  osr('napisała do mnie Krzemieniecka w sprawie zaliczki', ['Krzemieniecka'], ['zaliczki']);
  osr('sprawę Zdrojewczyka przekazano do prokuratury', ['Zdrojewczyka'], ['prokuratury']);
  osr('list od Gzowskiego leżał na biurku tydzień', ['Gzowskiego'], ['biurku']);
  osr('Bąkiewiczowi zależało na szybkiej wypłacie.', ['Bąkiewiczowi'], ['wypłacie']);
  osr(
    'Zaległości Trzebiatowskiego rosły z miesiąca na miesiąc.',
    ['Trzebiatowskiego'],
    ['Zaległości'],
  );
  osr('Wniosek Młodzianowskiej rozpatrzono odmownie.', ['Młodzianowskiej'], ['odmownie']);
  // z wyzwalaczem kontekstu (rdzeń powinien łapać mimo rzadkości)
  osr('Pani Krzemieniecka prosi o kontakt po godzinie 15.', ['Krzemieniecka'], ['po godzinie 15']);
  osr('Proszę o pilny telefon do pana Pękalskiego.', ['Pękalskiego'], ['telefon']);
  osr(
    'Pan Habdank-Wojewódzki oczekuje w sekretariacie.',
    ['Habdank', 'Wojewódzki'],
    ['sekretariacie'],
  );
  osr(
    'Nazywam się Melania Szczudłowska i proszę o fakturę korygującą.',
    ['Melania', 'Szczudłowska'],
    ['fakturę'],
  );
  // żeńskie rzadkie w mianowniku, solo
  osr('Fiołkowska wygrała przetarg na dostawę mebli.', ['Fiołkowska'], ['przetarg']);
  osr('Opinię przygotowała Gzowska z działu prawnego.', ['Gzowska'], ['działu prawnego']);
  // liczba mnoga rzadkich
  osr('Państwo Bąkiewiczowie odwołali się od decyzji.', ['Bąkiewiczowie'], ['decyzji']);
  osr('Spór z Krzemienieckimi trwa od dwóch lat.', ['Krzemienieckimi'], ['Spór']);
  // dwuczłonowe rzadkie
  osr('Dorota Sajkowska-Mróz podpisała aneks.', ['Dorota', 'Sajkowska-Mróz'], ['aneks']);
  osr('opinia Rzepeckiej-Gil była druzgocąca', ['Rzepeckiej-Gil'], ['opinia']);

  // ──────────────────────────────────────────────────────────────────────────
  // STRUKTURALNE — identyfikatory z POPRAWNYMI sumami kontrolnymi
  // ──────────────────────────────────────────────────────────────────────────
  // PESEL
  str('PESEL: 44051401359', ['44051401359'], ['PESEL:']);
  str('Mój PESEL to 90010112349, proszę o weryfikację.', ['90010112349'], ['weryfikację']);
  str(`Wnioskodawca legitymuje się numerem PESEL ${P3}.`, [P3], ['Wnioskodawca']);
  str(`W formularzu wpisano ${P4} jako identyfikator.`, [P4], ['formularzu']);
  // NIP (ciągiem i z myślnikami — oba układy separatorów)
  str('NIP firmy: 1234563218.', ['1234563218'], ['NIP firmy']);
  str('Faktura wystawiona dla NIP 123-456-32-18.', ['123-456-32-18'], ['Faktura']);
  str('Kontrahent posługuje się NIP 123-45-63-218.', ['123-45-63-218'], ['Kontrahent']);
  str(`Numer identyfikacji podatkowej ${NIP1} należy do spółki.`, [NIP1], ['spółki']);
  // REGON (9-cyfrowy z kotwicą „REGON", 14-cyfrowy samodzielnie)
  str('REGON 123456785 widnieje w rejestrze.', ['123456785'], ['rejestrze']);
  str(`Spółka o numerze REGON: ${R9B} zawiesiła działalność.`, [R9B], ['działalność']);
  str(`${R14} to REGON jednostki lokalnej.`, [R14], ['jednostki lokalnej']);
  // IBAN / numer konta (cyfry kontrolne mod-97 policzone w generatorze)
  str(`Przelew na rachunek ${IBAN_A} do końca miesiąca.`, [IBAN_A], ['Przelew']);
  str(
    `IBAN: ${'PL' + IBAN_B.slice(2, 4) + ' ' + group4(IBAN_B.slice(4))} (mBank).`,
    [group4(IBAN_B.slice(4))],
    ['mBank'],
  );
  str(
    `Numer konta: ${NRB_A.slice(0, 2) + ' ' + group4(NRB_A.slice(2))} prowadzony w PKO.`,
    [group4(NRB_A.slice(2))],
    ['PKO'],
  );
  str(`Zwrot nastąpi na konto ${NRB_B} wskazane w umowie.`, [NRB_B], ['Zwrot', 'umowie']);
  // telefony
  str('Kontakt: +48 601 234 567 po godzinie 17.', ['601 234 567'], ['po godzinie 17']);
  str('Zadzwoń pod 512 345 678 wieczorem.', ['512 345 678'], ['wieczorem']);
  str('Numer telefonu 601-234-567 jest nieaktualny.', ['601-234-567'], ['nieaktualny']);
  str('sms na 728901234 nie doszedł', ['728901234'], ['nie doszedł']);
  str('Infolinia oddzwoni z +48501234567.', ['501234567'], ['Infolinia']);
  // e-maile
  str(
    'Proszę o odpowiedź na jan.kowalski@example.com w tym tygodniu.',
    ['jan.kowalski@example.com'],
    ['tygodniu'],
  );
  str(
    'Zgłoszenia przyjmujemy pod adresem biuro+rekrutacja@firma.com.pl.',
    ['biuro+rekrutacja@firma.com.pl'],
    ['Zgłoszenia'],
  );
  str('e-mail: a.nowak-wojcik@uw.edu.pl (służbowy)', ['a.nowak-wojcik@uw.edu.pl'], ['służbowy']);
  // kody pocztowe
  // miejscowość po kodzie pocztowym jest maskowana od v0.26 (funkcja „Miejscowość")
  str('Adres do doręczeń: 00-950 Warszawa, skrytka 21.', ['00-950', 'Warszawa'], ['skrytka 21']);
  str('Przesyłkę nadano z kodu 31-042.', ['31-042'], ['nadano']);
  // adresy
  // v0.45: miasto po adresie z przyimkiem („przy [ADRES] w Krakowie") jest maskowane —
  // wcześniej zostawało jawne (zmiana polityki po raporcie testów: adres zamieszkania w całości)
  str(
    'Zamieszkały przy ul. Polnej 12/3 w Krakowie.',
    ['ul. Polnej 12/3', 'Krakowie'],
    ['Zamieszkały'],
  );
  str('Biuro mieści się przy al. Jerozolimskich 44.', ['al. Jerozolimskich 44'], ['Biuro']);
  str('Nowy lokal: os. Piastów 3/12, obok szkoły.', ['os. Piastów 3/12'], ['szkoły']);
  str('Spotkanie odbędzie się na pl. Zbawiciela 5.', ['pl. Zbawiciela 5'], ['Spotkanie']);
  str(
    'Mieszkam na ulicy Krakowskie Przedmieście 26/28.',
    ['Krakowskie Przedmieście 26/28'],
    ['Mieszkam'],
  );
  str(
    'ul. Marszałkowska 140 m. 7 to adres korespondencyjny.',
    ['ul. Marszałkowska 140'],
    ['korespondencyjny'],
  );
  // daty urodzenia (z jawnym kontekstem)
  // miasto zamieszkania to dana osobowa (decyzja produktowa): marker „zamieszkały w" → maskuj miasto
  str(
    'Wnioskodawca, ur. 12.05.1985, zamieszkały w Łodzi.',
    ['12.05.1985', 'Łodzi'],
    ['Wnioskodawca'],
  );
  // v0.44.2: miasto urodzenia po markerze „urodzona … w" to PII — maskowane (passCity)
  str('Urodzona 3.04.1992 w Poznaniu.', ['3.04.1992', 'Poznaniu'], []);
  str('Data urodzenia: 1990-01-01 (wg aktu).', ['1990-01-01'], ['wg aktu']);
  str('urodzony 07/11/1978 w Gdańsku', ['07/11/1978', 'Gdańsku'], []);
  // numery dowodów osobistych
  str('Seria i numer dowodu: ABA300000.', ['ABA300000'], ['Seria i numer']);
  str(`Legitymuje się dowodem ${DOWOD_B}.`, [DOWOD_B], ['Legitymuje']);
  // przypadki łączone (kilka typów PII w jednym zdaniu)
  str(
    `Dłużnik (PESEL ${P5}) zamieszkały przy ul. Długiej 8/2, tel. 604 112 233.`,
    [P5, 'ul. Długiej 8/2', '604 112 233'],
    ['Dłużnik'],
  );
  str(
    `Nadawca Piotr Nowak, konto ${NRB_B}, e-mail piotr.nowak@onet.pl.`,
    ['Piotr', 'Nowak', NRB_B, 'piotr.nowak@onet.pl'],
    ['Nadawca'],
  );
  str(
    `Klientka Anna Zielińska (PESEL ${P6}, tel. 500-600-700) prosi o kontakt.`,
    ['Anna', 'Zielińska', P6, '500-600-700'],
    ['Klientka', 'kontakt'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // NEGATYWY — tego NIE wolno maskować
  // ──────────────────────────────────────────────────────────────────────────
  // numery przepisów i odwołania do aktów
  neg('Zgodnie z art. 123 456 789 nie stosuje się przepisów przejściowych.', ['123 456 789']);
  neg('Podstawą roszczenia jest art. 415 KC.', ['art. 415 KC']);
  neg('Oskarżono go z art. 148 § 1 Kodeksu karnego.', ['art. 148 § 1', 'Kodeksu karnego']);
  neg('Zastosowanie ma ust. 2 pkt 3 lit. b.', ['ust. 2 pkt 3']);
  neg('Rozporządzenie opublikowano w Dz.U. z 2023 r. poz. 1234.', ['poz. 1234']);
  neg('Przepis § 7 regulaminu pozostaje w mocy.', ['§ 7', 'regulaminu']);
  neg('Zakres art. 10-100 obejmuje przepisy ogólne.', ['10-100']);
  // sygnatury akt
  neg('Wyrok w sprawie II K 123/45 uprawomocnił się.', ['II K 123/45']);
  // v0.44.2 (decyzja polityki): sygnatura sądowa PRZY KOTWICY „Sygn. akt" identyfikuje sprawę
  // → maskowana; cytowane orzecznictwo BEZ kotwicy („w sprawie III CZP 45/22") zostaje jawne.
  str('Sygn. akt III CZP 12/23 — uchwała siedmiu sędziów.', ['III CZP 12/23'], ['uchwała']);
  neg('Apelację oddalono w sprawie I ACa 1234/22.', ['I ACa 1234/22']);
  // instytucje i akty prawne (wielkie litery, ale to nie osoby)
  neg('Sąd Najwyższy oddalił skargę kasacyjną.', ['Sąd Najwyższy']);
  neg('Trybunał Konstytucyjny odroczył ogłoszenie wyroku.', ['Trybunał Konstytucyjny']);
  neg('Nowelizacja Kodeksu Cywilnego weszła w życie w maju.', ['Kodeksu Cywilnego']);
  neg('Urząd Skarbowy wezwał spółkę do korekty deklaracji.', ['Urząd Skarbowy']);
  neg('Ministerstwo Sprawiedliwości opublikowało projekt ustawy.', [
    'Ministerstwo Sprawiedliwości',
  ]);
  neg('Zakład Ubezpieczeń Społecznych wydał decyzję odmowną.', ['Zakład Ubezpieczeń Społecznych']);
  neg('Naczelny Sąd Administracyjny uchylił zaskarżony wyrok.', ['Naczelny Sąd Administracyjny']);
  neg('Skierowano pytanie do Izby Cywilnej Sądu Najwyższego.', ['Izby Cywilnej']);
  neg('Prokuratura Okręgowa w Warszawie umorzyła śledztwo.', ['Prokuratura Okręgowa', 'Warszawie']);
  neg('Rzecznik Praw Obywatelskich zabrał głos w debacie.', ['Rzecznik Praw Obywatelskich']);
  // homonimy nazwisk — rzeczowniki pospolite, dni, miesiące (kontekst niebędący osobą)
  neg('Wilk biegał po lesie za sarną.', ['Wilk']);
  neg('Lis przemknął przez drogę tuż przed autem.', ['Lis']);
  neg('Baran to pierwszy znak zodiaku.', ['Baran']);
  neg('Mazurek wielkanocny stygł na parapecie.', ['Mazurek']);
  neg('Sowa hukała całą noc pod oknem.', ['Sowa']);
  neg('Kruk krukowi oka nie wykole, jak mówi przysłowie.', ['Kruk']);
  neg('Dudek to ptak o charakterystycznym czubie.', ['Dudek']);
  neg('Kot przewrócił doniczkę z parapetu.', ['Kot']);
  neg('W piątek trzynastego lepiej zostać w domu.', ['piątek']);
  neg('Kwiecień plecień, bo przeplata trochę zimy, trochę lata.', ['Kwiecień']);
  neg('Król wydał ucztę na zamku.', ['Król']);
  // ciągi cyfr ze ZŁĄ sumą kontrolną — muszą zostać nietknięte
  neg('Numer 44051401350 nie przeszedł walidacji w systemie.', ['44051401350']);
  neg('Ciąg 1234563210 to przykładowy identyfikator testowy.', ['1234563210']);
  // v0.44 (pkt 3): przy SILNEJ etykiecie („REGON"/„Rachunek") maskujemy mimo złej sumy kontrolnej
  // (numer bywa realny z literówką). Bez etykiety bad-checksum dalej zostaje (patrz negatywy wyżej).
  str('W formularzu wpisano REGON 123456784 z błędem.', ['123456784'], ['formularzu']);
  str(`Podano rachunek ${IBAN_BAD} (błędna suma).`, [IBAN_BAD], ['błędna']);
  // v0.44: nowe typy PII (token JWT, IP v4/v6, MAC, VIN, prawo jazdy, nr rejestracyjny)
  str(
    'Token: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abc-DEF_1',
    ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abc-DEF_1'],
    ['Token'],
  );
  str('Adres IP serwera: 192.168.1.20 w sieci lokalnej.', ['192.168.1.20'], ['serwera']);
  str(
    'IPv6: 2001:db8::8a2e:370:7334 przydzielony automatycznie.',
    ['2001:db8::8a2e:370:7334'],
    ['automatycznie'],
  );
  str('MAC karty sieciowej 00:1A:2B:3C:4D:5E jest unikalny.', ['00:1A:2B:3C:4D:5E'], ['unikalny']);
  str(
    'Numer VIN WAUZZZ8V4JA123456 widnieje w dowodzie rejestracyjnym.',
    ['WAUZZZ8V4JA123456'],
    ['dowodzie'],
  );
  str('Prawo jazdy nr KR1234567 wydane w 2020 roku.', ['KR1234567'], ['wydane']);
  // numer prawa jazdy ze slashami maskowany W CAŁOŚCI (nie fragment)
  str('Prawo jazdy: 12345/67/8901 (kat. B).', ['12345/67/8901'], ['kat']);
  str('Pojazd o nr rejestracyjnym WI1234K, marka Audi.', ['WI1234K'], ['Audi']);
  // v0.44.2 (raport testów partii 1–3): sekrety prefiksowe, warianty telefonu, Cisco MAC,
  // sygnatura sądowa z wydziałem, KRS/prawo jazdy z odmianą frazy, adres z „lok."/„m."
  str(
    'Klucz API sk_live_a1b2c3d4e5f6g7h8i9j0 w konfiguracji.',
    ['sk_live_a1b2c3d4e5f6g7h8i9j0'],
    ['konfiguracji'],
  );
  str(
    'Sekret ghp_AbCdEfGh1234567890IjKlMnOpQrStUv w repozytorium.',
    ['ghp_AbCdEfGh1234567890IjKlMnOpQrStUv'],
    ['repozytorium'],
  );
  str('Telefon kontaktowy (22) 501-23-45 czynny do 16.', ['(22) 501-23-45'], ['czynny']);
  // notacja kropkowa telefonu wymaga kotwicy (bez niej pożerała kwoty „123.456.789 zł")
  str('Telefon 512.345.678 zapisano w aktach.', ['512.345.678'], ['aktach']);
  neg('Wartość zamówienia: 123.456.789 zł brutto.', ['123.456.789']);
  str('Interfejs o adresie aabb.ccdd.eeff w notacji Cisco.', ['aabb.ccdd.eeff'], ['notacji']);
  str('Sygn. akt: II SA/Wa 1234/23 w postępowaniu.', ['II SA/Wa 1234/23'], ['postępowaniu']);
  str('Spółka wpisana do KRS pod numerem 0000123456.', ['0000123456'], ['wpisana']);
  str(
    'Legitymował się prawem jazdy nr 05678/13/1234 podczas kontroli.',
    ['05678/13/1234'],
    ['kontroli'],
  );
  str('Zamieszkały przy ul. Polnej 12 lok. 5 od urodzenia.', ['Polnej 12 lok. 5'], ['urodzenia']);
  str('Świadek, ur. dnia 31 XII 2010, stawił się z opiekunem.', ['31 XII 2010'], ['opiekunem']);
  // v0.44.3 (raport finalny): kotwica pojazdowa, NRB bez PL, inicjał+nazwisko, obce nazwiska
  str('Motocykl ZS 4567 zabezpieczono na parkingu.', ['ZS 4567'], ['zabezpieczono']);
  str('Drugi pojazd WW 1234A odholowano.', ['WW 1234A'], ['odholowano']);
  str(
    'Przelew na 66 1097 1200 0012 3456 7890 1234 zaksięgowano.',
    ['66 1097 1200 0012 3456 7890 1234'],
    ['zaksięgowano'],
  );
  str('Zeznania złożył A. Baran do protokołu.', ['Baran'], ['protokołu']);
  str('Stawił się Jean-Pierre Dubois z tłumaczem.', ['Jean-Pierre Dubois'], ['tłumaczem']);
  neg('Pojazd MERCEDES odholowano na parking strzeżony.', ['MERCEDES']);
  str('Ciągnik siodłowy GD 890KL zatrzymano do kontroli.', ['GD 890KL'], ['kontroli']);
  str('Do wiadomości: K. Baran, referat pierwszy.', ['Baran'], ['referat']);
  neg('pojazd marki KIA CEED2 oraz auto VW GOLF5 sprzedano.', ['KIA CEED2', 'VW GOLF5']);
  neg('Golub-Dobrzyń Zaprasza turystów przez cały rok.', ['Golub-Dobrzyń', 'Zaprasza']);
  neg('Rolls-Royce Motor Cars otworzył salon.', ['Rolls-Royce', 'Motor']);
  neg('Mieszka przy ul. Rakowieckiej od dawna.', ['Rakowieckiej']);
  neg('Przyciski i Klocki hamulcowe wymieniono.', ['Przyciski', 'Klocki']);
  neg('Wnioski dowodowe stron oddalono w całości.', ['Wnioski']);
  neg('Szkoła im. A. Mickiewicza ogłosiła nabór.', ['Mickiewicza']);
  neg('Ciąg 10 2010 9712 0000 1234 5678 9013 ma błędną sumę kontrolną.', [
    '10 2010 9712 0000 1234 5678 9013',
  ]);
  // precyzja: numer porządkowy / lp. / cytowane orzecznictwo NIE są maskowane
  neg('Numer porządkowy pozycji w rejestrze 000012345 pozostaje jawny.', ['000012345']);
  neg('Lp. 123456789 w wykazie środków trwałych.', ['123456789']);
  neg('Orzeczenie w sprawie III CZP 45/22 przywołano w uzasadnieniu.', ['III CZP 45/22']);
  neg('Oprogramowanie w wersji 10.0.19045.3803 zainstalowano zdalnie.', ['10.0.19045.3803']);
  // precyzja: numer wersji oprogramowania to NIE adres IP
  neg('Aktualizacja do wersji 1.2.3.4 usuwa błędy krytyczne.', ['1.2.3.4']);
  // dowód BEZ kontekstu wymaga poprawnej sumy kontrolnej (v0.30) — ABA300001 ma złą sumę,
  // więc (jak sygnatura/kod) pozostaje; realny dowód z kontekstem „dowód…" maskuje passIdCard z kotwicą
  neg('Seria ABA300001 nie jest poprawnym numerem dowodu.', ['ABA300001']);
  neg('Wartość 12345678901 pojawiła się w logu importu.', ['12345678901']);
  // ciągi cyfr osłonięte kontekstem numeracyjnym
  neg('Zamówienie nr 987654321 zostało wysłane kurierem.', ['987654321']);
  neg('Faktura VAT nr 4561237891 czeka na akceptację.', ['4561237891']);
  // pułapka wyzwalacza „Pan" — tytuł dzieła, nie osoba
  neg('Pan Tadeusz to najsłynniejsza polska epopeja narodowa.', ['Tadeusz']);
  // przymiotniki geograficzne/instytucjonalne w nazwach własnych — warstwa NER NIE może ich
  // maskować (stoplista NON_SURNAME_ADJ / LEGAL_ENTITY w ner-postprocess). To dowód precyzji AI.
  neg('Uniwersytet Warmiński ogłosił nabór na studia.', ['Warmiński']);
  neg('Kredyt zaciągnięto w Banku Śląskim w zeszłym roku.', ['Śląskim']);
  neg('Komitet Obywatelski wystosował apel do władz.', ['Obywatelski']);
  neg('Powstał Ogólnopolski Związek Przewoźników Drogowych.', ['Ogólnopolski']);
  neg('Uniwersytet Jagielloński świętuje jubileusz.', ['Jagielloński']);
  neg('Skargę rozpoznał Wojewódzki Sąd Administracyjny.', ['Wojewódzki']);
  // dodatkowe sygnatury akt (pilnują, że warstwa NER nie tknie oznaczeń spraw)
  neg('Postanowienie zapadło w sprawie IV CSK 77/24.', ['IV CSK 77/24']);
  neg('Skargę kasacyjną zarejestrowano pod III UK 210/23.', ['III UK 210/23']);
  // instytucje z przymiotnikiem (chronione stoplistą LEGAL_ENTITY/NON_SURNAME_ADJ w NER)
  neg('Sąd Rejonowy w Pruszkowie wydał nakaz.', ['Rejonowy']);
  neg('Prokuratura Krajowa wszczęła postępowanie.', ['Krajowa']);
  neg('Wojewódzki Fundusz Ochrony Środowiska ogłosił nabór.', ['Wojewódzki']);
  neg('Naczelny Sąd Administracyjny oddalił skargę.', ['Naczelny']);
  // homonimy w kontekście rzeczownikowym (warstwa NER nie maskuje homonimów)
  neg('Sroka skakała po świeżo skoszonym trawniku.', ['Sroka']);
  neg('Mróz ściął kałuże twardą skorupą nad ranem.', ['Mróz']);
  neg('Kruk siedział na gałęzi i obserwował drogę.', ['Kruk']);

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBY-RZADKIE-NER — rdzeń deterministyczny je PRZEPUSZCZA (brak wyzwalacza, brak sufiksu
  // -ski/-cki/-icz/-czyk, nazwiska obce). Recall zależy od warstwy NER — to tu dowodzimy jej
  // przewagi. mustKeep pilnuje, że kontekst nie jest zjadany.
  // ──────────────────────────────────────────────────────────────────────────
  osrn('list od Achtelika leżał tydzień na biurku', ['Achtelika'], ['biurku']);
  osrn('sprawę Fąfary umorzono w drugiej instancji', ['Fąfary'], ['umorzono']);
  osrn('zeznania Gągały spisano protokolarnie', ['Gągały'], ['protokolarnie']);
  osrn('wniosek Grzmota rozpatrzono odmownie', ['Grzmota'], ['odmownie']);
  osrn('do akt dołączono notatkę Ciołka z rozmowy', ['Ciołka'], ['notatkę']);
  osrn('reklamację złożył wczoraj Müller osobiście', ['Müller'], ['reklamację']);
  osrn('umowę parafował Nguyen dzień wcześniej', ['Nguyen'], ['umowę']);
  osrn('protokół podpisał Kovač w obecności świadka', ['Kovač'], ['świadka']);
  osrn('opinię biegłego sporządził Popescu w terminie', ['Popescu'], ['opinię']);
  osrn('pełnomocnikiem powoda był mecenas Schmidt', ['Schmidt'], ['powoda']);
  // dalsze rzadkie rodzime bez wyzwalacza/sufiksu -ski/-cki/-icz/-czyk
  osrn('sprawę Pytlaka odroczono do przyszłego miesiąca', ['Pytlaka'], ['odroczono']);
  osrn('zeznania Habaja spisano na komisariacie', ['Habaja'], ['komisariacie']);
  osrn('wniosek Momota oddalono w pierwszej instancji', ['Momota'], ['instancji']);
  osrn('do akt dołączono notatkę Cieciory z narady', ['Cieciory'], ['narady']);
  osrn('pismo od Bździucha wpłynęło z opóźnieniem', ['Bździucha'], ['opóźnieniem']);
  // dalsze nazwiska obce (różne systemy)
  osrn('opinię prawną wydał Petrov zeszłego tygodnia', ['Petrov'], ['opinię']);
  osrn('umowę serwisową parafował Horvat osobiście', ['Horvat'], ['umowę']);
  osrn('reklamację rozpatrzył Weber w dwa dni', ['Weber'], ['reklamację']);
  osrn('kontrakt firmował Rossi przed notariuszem', ['Rossi'], ['kontrakt']);

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBY-SLOWNIK — częste nazwiska z rozszerzonego słownika PESEL (deterministyka, bez AI)
  // ──────────────────────────────────────────────────────────────────────────
  osd('Sprawę Szczepaniaka umorzono w drugiej instancji.', ['Szczepaniaka'], ['umorzono']);
  osd('Zeznania Madeja potwierdzili sąsiedzi.', ['Madeja'], ['sąsiedzi']);
  osd('Wniosek Michalika rozpatrzono odmownie.', ['Michalika'], ['odmownie']);
  osd('list od Ratajczaka leżał tydzień na biurku', ['Ratajczaka'], ['biurku']);
  osd('pismo od Grzelaka wpłynęło z opóźnieniem', ['Grzelaka'], ['opóźnieniem']);
  osd('opinię sporządził biegły Kujawa w terminie', ['Kujawa'], ['opinię']);
  osd('reklamację złożył wczoraj Nguyen osobiście', ['Nguyen'], ['reklamację']);
  osd('umowę serwisową parafował Melnyk', ['Melnyk'], ['umowę']);
  osd('protokół podpisał mecenas Schulz', ['Schulz'], ['protokół']);
  osd('do akt dołączono zeznania świadka Petrova', ['Petrova'], ['akt']);

  // v0.45: struktura XML/JSON, URL z parametrami osobowymi, login, OCR, telefon z kropkami
  // w wyliczeniu, tablice w wyliczeniu bez powtórzonej kotwicy
  str(
    '<Customer><Name>Jan</Name><Surname>Kowalski</Surname><City>Warszawa</City><Street>Leśna 15</Street></Customer>',
    ['Jan', 'Kowalski', 'Warszawa', 'Leśna 15'],
    ['<Customer>', '</Customer>'],
  );
  str(
    '{ "firstName": "Jan", "lastName": "Kowalski", "city": "Warszawa", "street": "Lipowa 12" }',
    ['Jan', 'Kowalski', 'Warszawa', 'Lipowa 12'],
    ['firstName', 'lastName'],
  );
  neg('<Name>Produkt X200</Name> dodano do katalogu ofert.', ['Produkt X200']);
  str(
    'Zgłoszenie https://portal.example.com/ticket?id=987001234&user=tomasz.kaminski w kolejce.',
    ['user=tomasz.kaminski'],
    ['portal.example.com', 'id=987001234'],
  );
  neg('Repozytorium https://github.com/apache/kafka jest publiczne.', ['github.com/apache/kafka']);
  str('Login użytkownika: tkaminski (konto domenowe).', ['tkaminski'], ['konto domenowe']);
  neg('Identyfikator w systemie: USR-005182 pozostaje jawny.', ['USR-005182']);
  str(
    'Kontakt: 512.345.678, +48.512.345.678 oraz stacjonarny 22.501.23.45.',
    ['512.345.678', '+48.512.345.678', '22.501.23.45'],
    ['stacjonarny'],
  );
  neg('Kwota 1.234.567 zł oraz wersja 10.2.3 z dnia 12.05.1990.', [
    '1.234.567',
    '10.2.3',
    '12.05.1990',
  ]);
  str(
    'Zabezpieczono pojazdy: WW 1234A, ZS 4567, WE 123AB oraz KR 8XY90.',
    ['WW 1234A', 'ZS 4567', 'WE 123AB', 'KR 8XY90'],
    ['Zabezpieczono'],
  );
  neg('Rozporządzenie (WE) nr 1234/2009 oraz dyrektywa WE 123 obowiązują.', [
    '(WE) nr 1234/2009',
    'WE 123',
  ]);
  str(
    'Zgłosił się J0AN K0WALSKI, zamieszkały uI. Lip0wa 15.',
    ['J0AN K0WALSKI', 'Lip0wa 15'],
    ['Zgłosił'],
  );
  str(
    'Biuro przy ul. Morskiej 12 w Gdańsku czynne od 8:00.',
    ['Morskiej 12', 'Gdańsku'],
    ['czynne'],
  );
  neg('Spotkanie zespołu odbyło się w Gdańsku przy kawie.', ['Gdańsku']);
  // v0.45.1: pola administracyjne jawne; imię w nazwie pliku i homoglif I w środku — maskuj całość
  neg('Powiat: Pruszkowski, województwo mazowieckie pozostają jawne.', [
    'Pruszkowski',
    'mazowieckie',
  ]);
  str(
    'Załącznik: Umowa_Kredytowa_Adam_Kowalski.pdf w aktach.',
    ['Adam_Kowalski'],
    ['Umowa_Kredytowa', '.pdf'],
  );
  str('Zgłosił się Jan KowaIski po odbiór dokumentów.', ['Jan KowaIski'], ['odbiór']);
  // v0.46.x: kod pocztowy BEZ myślnika przy kotwicy adresowej (ulica → miasto); 5 cyfr luzem zostają
  str(
    'Adres korespondencyjny: ul. Krótka 5, 65048 Zielona Góra.',
    ['Krótka 5', '65048', 'Zielona Góra'],
    ['korespondencyjny'],
  );
  neg('Kwota 50000 Euro oraz faktura 12345 Netto do rozliczenia.', [
    '50000',
    '12345',
    'Euro',
    'Netto',
  ]);
  // e-mail z polską diakrytyką w części lokalnej — maskuj W CAŁOŚCI (bez wycieku fragmentu nazwiska)
  str(
    'Kontakt: piotr.wiśniewski@poczta.pl w sprawie umowy.',
    ['piotr.wiśniewski@poczta.pl'],
    ['sprawie'],
  );
  // proza małymi literami — sąsiedztwa mylące, ale zero nadmaskowania (passPersonPairs wymaga imienia i nazwiska)
  neg('polski rynek pracy zmienia się, a wąski segment rośnie.', ['polski', 'wąski']);
  neg('mam ochotę na kawę, ala woli herbatę, ola pije wodę.', ['ochotę', 'ala', 'ola']);
  // v0.29.6: granice precyzji przy poluzowaniu WIELKOŚCI LITER w imionach/nazwiskach —
  // po „Pan/Pani" bywa czasownik, „nazywam się" bez nazwy własnej/słownika to nie identyfikacja,
  // a nagłówek WERSALIKAMI to nie osoba (dopisane na KOŃCU bloku, by nie przenumerować neg-NN)
  neg('Pan był wczoraj w urzędzie, a Pani ma rację w tej sprawie.', ['Pan był', 'Pani ma rację']);
  neg('nazywam się tak, jak trzeba, i nic więcej nie dodam.', ['nazywam się tak', 'trzeba']);
  neg('USTAWA O OCHRONIE DANYCH OSOBOWYCH obowiązuje wszystkich.', [
    'USTAWA O OCHRONIE DANYCH OSOBOWYCH',
  ]);
  // v0.29.7: nagłówki/instytucje WERSALIKAMI NIE są nazwiskami mimo poprzedzającego słowa
  neg('NACZELNY SĄD ADMINISTRACYJNY oddalił skargę kasacyjną.', ['NACZELNY SĄD ADMINISTRACYJNY']);
  neg('UNIWERSYTET WARSZAWSKI ogłosił nabór na nowy kierunek.', ['UNIWERSYTET WARSZAWSKI']);
  neg('PREZES ZARZĄDU SPÓŁKI podpisał uchwałę o połączeniu.', ['PREZES ZARZĄDU SPÓŁKI']);
  neg('SĘDZIA SĄDU REJONOWEGO rozpoznał sprawę na posiedzeniu.', ['SĘDZIA SĄDU REJONOWEGO']);

  // v0.46.17: nad/niedomaskowania z realnej petycji do Urzędu Marszałkowskiego.
  // „marszałkowski" to przymiotnik URZĘDOWY (instytucja), NIE nazwisko — nie wolno maskować…
  neg('platformach społecznościowych Urzędu Marszałkowskiego Województwa Śląskiego.', [
    'Marszałkowskiego',
  ]);
  neg('Petycję rozpatrzył Urząd Marszałkowski Województwa Śląskiego.', ['Marszałkowski']);
  // …ale OSOBA o nazwisku „Marszałkowski" w parze z imieniem MUSI zniknąć (recall zachowany).
  str(
    'Petycję podpisał Jan Marszałkowski, przewodniczący stowarzyszenia.',
    ['Jan Marszałkowski'],
    ['przewodniczący'],
  );
  // adres WERSALIKAMI ze skanu (kotwica „UL." case-insensitive) — dawniej wyciekał
  str(
    'Adres do doręczeń: UL. JULIUSZA LIGONIA 46 w budynku.',
    ['JULIUSZA LIGONIA 46'],
    ['doręczeń'],
  );
  // miejscowość z anotacją jednostki TERYT „(miasto)" — pole słownikowe e-urzędowe
  str(
    'W rejestrze figuruje Gliwice (miasto) jako jednostka.',
    ['Gliwice'],
    ['(miasto)', 'jednostka'],
  );
  // v0.46.18: eponimy uliczne (patroni) — para imię+nazwisko po „ulic/rondo" to NAZWA ULICY, nie osoba…
  // strażnik chroni PIERWSZEGO patrona (tuż po kotwicy); drugi po „oraz" bywa nadmaskowany — świadomy
  // kompromis (mostkowanie spójnika wchłaniało realne osoby: „ulicy X oraz Jan Kowalski")
  neg('Zdarzenie miało miejsce u zbiegu ulic Tadeusza Kościuszki oraz świadka.', [
    'Tadeusza Kościuszki',
  ]);
  neg('Rondo Romana Dmowskiego było wczoraj zamknięte.', ['Romana Dmowskiego']);
  // luki domknięte w audycie: końcówka diakrytyczna kotwicy, ranga „gen." między kotwicą a nazwą,
  // krótka forma solo „Ronda Dmowskiego"
  neg('Jadąc aleją Tadeusza Kościuszki minął sygnalizację świetlną.', ['Tadeusza Kościuszki']);
  neg('Sklep mieści się na rogu ul. gen. Władysława Andersa.', ['Władysława Andersa']);
  neg('Na odcinku od Ronda Dmowskiego wprowadzono objazd.', ['Dmowskiego']);
  // …ale realna osoba w sąsiedztwie słowa „ulica" (czasownik między) MUSI zniknąć (recall).
  oso('Na ulicy spotkałem wczoraj Jana Kowalskiego.', ['Jana Kowalskiego'], ['spotkałem']);
  // telefon 2-3-2-2 po kotwicy „kontakt … pod numerem" (most kotwicowy); bez kotwicy — patrz neg niżej
  str(
    'Kontakt telefoniczny pod numerem 32 774 91 55 w godzinach pracy.',
    ['32 774 91 55'],
    ['godzinach'],
  );
  // liczba w kształcie 2-3-2-2 BEZ kontekstu telefonicznego to numer pozycji — zostaje jawna
  neg('Pozycja 32 774 91 55 w wykazie inwentarza magazynowego.', ['32 774 91 55']);

  // v0.46.19: PESEL po słabym łączniku „to"; adres z typem ulicy bez skrótu (Rondo); przymiotnik
  // powiatowy po roli; zdrobnienia imion w parze z nazwiskiem
  str('Wnioskodawca podał PESEL to 89010112345 w formularzu.', ['89010112345'], ['formularzu']);
  str('Adres zamieszkania: Rondo Kościuszki 5 w bloku.', ['Rondo Kościuszki 5'], ['zamieszkania']);
  neg('Park Narodowy Gór Stołowych 2024 świętuje jubileusz.', ['Park Narodowy Gór Stołowych 2024']);
  neg('Decyzję wydał Starosta Wołomiński osobiście.', ['Wołomiński']);
  osd('Zgłosił się wczoraj Janek Kowalski osobiście.', ['Janek Kowalski'], ['osobiście']);
  osd('Reklamację złożyła Kasia Nowak w sklepie.', ['Kasia Nowak'], ['sklepie']);
  // rok po nowym typie obiektu to NIE numer domu; kotwica IBAN nie zjada następnego słowa (audyt v0.46.19)
  neg('Bulwar Filadelfijski 1998 objęty jest programem rewitalizacji nadbrzeży.', [
    'Bulwar Filadelfijski 1998',
  ]);
  str(
    'Na rachunek wspólnoty PL61 1090 1014 0000 0712 1981 3152 wpłynęły zaliczki.',
    ['PL61 1090 1014 0000 0712 1981 3152'],
    ['wpłynęły'],
  );

  // v0.46.20: imię osierocone (newline / panieńskie „z") — maskuj całość; narzędnik „z Kowalskim" =
  // dwie osoby (imię zostaje); REGON po etykiecie z wieloma wyrazami wtrącenia
  oso('Jan\nWiśniewski złożył wniosek do urzędu.', ['Jan', 'Wiśniewski'], ['wniosek']);
  str(
    'Gosia z Lewandowskich głosowała wczoraj przeciw.',
    ['Gosia', 'Lewandowskich'],
    ['głosowała'],
  );
  str('Anna rozmawiała z Kowalskim przez telefon.', ['Kowalskim'], ['Anna', 'rozmawiała']);
  str('REGON zakładu opiekuńczego wynosi 012345675 w rejestrze.', ['012345675'], ['opiekuńczego']);

  // v0.46.22 — numer KSeF (Krajowy System e-Faktur). Numer zawiera NIP wystawcy, więc maskujemy
  // go W CAŁOŚCI (bez tego passNip zjadał sam prefiks i zostawiał „[NIP]-20250826-…").
  str(
    'Numer KSeF: 5265877635-20250826-0100001AF629-AF na fakturze.',
    ['5265877635-20250826-0100001AF629-AF'],
    ['fakturze'],
  );
  str(
    'Korekta dotyczy numeru KSeF 7781464139-20230721-80B510-9675F7-B5 z lipca.',
    ['7781464139-20230721-80B510-9675F7-B5'],
    ['lipca'],
  );
  str(
    'W polu <NrKSeF>5265877635-20260213-01008C4F21B7-3D</NrKSeF> zapisano identyfikator.',
    ['5265877635-20260213-01008C4F21B7-3D'],
    ['identyfikator'],
  );
  // numer inwentarzowy/seryjny o tym samym KSZTAŁCIE, w dokumencie wspominającym KSeF —
  // pierwszy człon nie jest poprawnym NIP-em, więc zostaje jawny (kotwica dokumentowa to za mało)
  neg(
    'Faktury wystawiamy przez KSeF. Nr inwentarzowy 4500123456-20260115-000000012345-01 bez zmian.',
    ['4500123456-20260115-000000012345-01'],
  );
  // ten sam kształt bez ani jednej litery hex: numer modelu i sklejone kolumny kwot — zostają
  neg('Rozliczenie w KSeF. Nr modelu urządzenia M000000001-20240101-000000000000-00.', [
    'M000000001-20240101-000000000000-00',
  ]);
  // (sam NIP w tym ciągu jest maskowany jako NIP — pilnujemy, że reszta kolumn zostaje jawna)
  neg('Uzgodnienie przed wysyłką do KSeF: 5265877635-20250826-145000-118700-23 w tabeli.', [
    '20250826-145000-118700-23',
  ]);
  // kotwicą bywa sam adres skrzynki — e-mail znika wcześniej, więc liczymy ją na wejściu
  str(
    'Kontakt: ksef@mf.gov.pl, numer dokumentu 5265877635-20250826-0100001AF629-AF.',
    ['5265877635-20250826-0100001AF629-AF'],
    ['numer dokumentu'],
  );
  // numer referencyjny sesji zaczyna się od DATY (nie od NIP-u) — nie jest numerem KSeF
  neg('Numer referencyjny sesji w KSeF: 20250626-SO-2F14610000-242991F8C9-B4', [
    '20250626-SO-2F14610000-242991F8C9-B4',
  ]);
  neg('System KSeF w wersji 2.0 działa od 2026 roku.', ['KSeF']);
  // separatorem numeru KSeF jest TYLKO myślnik — kolumny liczb w raporcie nie są scalane
  neg('Raport KSeF 5265877635 20250826 000000012345 23 w podziale na kanały.', [
    '20250826 000000012345 23',
  ]);

  // Czyste wyjście (audyt, partia b1): tekst POZA maską zostaje co do znaku — odstępy i tabulatory
  // między kolumnami, zapis etykiety, kropki skrótów, składnia JSON-a. mustKeep z odstępami pilnuje
  // struktury, której sama detekcja nie mierzy.
  osp('2024-03-01\tJan Kowalski\tWarszawa\t1250,00', ['Jan', 'Kowalski'], ['\tWarszawa\t1250,00']);
  osp(
    'Wystawił: Marek Dąbrowski     Odebrał: Ewa Kamińska',
    ['Marek', 'Dąbrowski', 'Ewa', 'Kamińska'],
    ['     Odebrał:'],
  );
  str('kod\tmiasto\tkraj\n00-001\tWarszawa\tPolska', ['00-001', 'Warszawa'], ['\tPolska']);
  str('krs: 0000123456, regon: 123456785', ['0000123456', '123456785'], ['krs:', 'regon:']);
  str(
    'Kontakt: tel. 601-222-333 lub 22 501 23 45, faks 12 634 55 22 / 12 634 55 23.',
    ['601-222-333', '22 501 23 45', '12 634 55 22', '12 634 55 23'],
    ['Kontakt', 'lub', 'faks'],
  );
  str(
    'tel. 22 501 23 45, kom. 601 222 333 lub 120 000 000 zł zaliczki',
    ['22 501 23 45', '601 222 333'],
    ['kom. ', '120 000 000 zł'],
  );
  osp(
    'ORLEN S.A. Jan Kowalski — pełnomocnik spółki.',
    ['Jan', 'Kowalski'],
    ['ORLEN S.A. ', 'pełnomocnik'],
  );
  osp(
    'Sz. P. Andrzej Górski — odpowiedź na pismo.',
    ['Andrzej', 'Górski'],
    ['Sz. P. ', 'odpowiedź'],
  );
  osp(
    'Pełnomocnik: mec. Ł. Baran przedłożył pełnomocnictwo.',
    ['Ł.', 'Baran'],
    ['Pełnomocnik', 'przedłożył'],
  );
  neg('P.S. Mróz ma być w nocy, okryj róże.', ['P.S. Mróz']);
  str(
    String.raw`{"opis": "Zgłosił:\nKowalski Jan, PESEL:\n85031412347"}`,
    ['Kowalski', 'Jan', '85031412347'],
    [String.raw`"Zgłosił:\n`, String.raw`PESEL:\n`],
  );
  str(
    String.raw`{"payload":"{\"imie\":\"Jadwiga\",\"nazwisko\":\"Gżegżółka\",\"miasto\":\"Słupsk\"}"}`,
    ['Jadwiga', 'Gżegżółka', 'Słupsk'],
    [String.raw`{\"imie\":\"`],
  );
  neg(String.raw`{"sciezka": "C:\\Users\\Public\\nowe\\raport.docx", "opis": "Linia 1\nLinia 2"}`, [
    String.raw`C:\\Users\\Public\\nowe`,
    String.raw`Linia 1\nLinia 2`,
  ]);
  // (cudzysłowy wokół masek w miejscu liczb pilnuje snapshot golden — mustKeep musi stać w wejściu)
  str(
    '{"klient_id": 7, "pesel": 85031412347, "telefon": 601234567}',
    ['85031412347', '601234567'],
    ['"klient_id": 7'],
  );
  // Regresje partii b1 wyłapane w weryfikacji: imię nad nazwiskiem po czasowniku podpisu, lista
  // „Nazwisko Imię" z homografami, łańcuch inicjałów w składzie sądu, firma jednoosobowa,
  // człon telefonu z prefiksem „48" bez plusa.
  osp(
    'Sporządził Jan\nKowalski, dnia 3 marca.',
    ['Jan', 'Kowalski'],
    ['Sporządził', 'dnia 3 marca'],
  );
  osp(
    'Lista obecności:\nWilk Bartosz\nSowa Przemysław\nPawlak Wiesław',
    ['Wilk', 'Bartosz', 'Sowa', 'Przemysław', 'Pawlak', 'Wiesław'],
    ['Lista obecności:\n'],
  );
  osp(
    'Przewodniczący: SSO J.M. Wilk\nSędziowie: SO A.K. Sowa, SO T.J. Mazur (spr.)',
    ['J.M.', 'Wilk', 'A.K.', 'Sowa', 'T.J.', 'Mazur'],
    ['Przewodniczący: SSO ', 'Sędziowie: SO ', '(spr.)'],
  );
  osp(
    'Wykonawca: P.H.U. Wilk Tomasz Wilk, NIP w załączeniu.',
    ['Tomasz', 'Wilk'],
    ['Wykonawca: P.H.U. ', 'NIP w załączeniu'],
  );
  neg('P.P.S. Mróz ma być w nocy, a PKO B.P. Wilk to nazwa robocza.', ['P.P.S. Mróz', 'B.P. Wilk']);
  str(
    'tel. 601 222 333 lub 48 602 333 444, faks 22 501 23 45; 48 22 123 45 67',
    ['601 222 333', '48 602 333 444', '22 501 23 45', '48 22 123 45 67'],
    ['tel.', 'lub', 'faks'],
  );

  // Nadmaskowanie numerów (audyt, partia b2): liczby w kształcie telefonu, tablicy, IBAN-u, IP
  // czy MAC, które nimi nie są, oraz prawdziwe wartości, które obok nich nadal muszą zniknąć.
  neg('Ilość\n120\n340\n560\nRazem 1020', ['120\n340\n560']);
  neg('Numer przesyłki: RR123456789PL, faktura FV/2026/123456789, SKU 123456789A.', [
    'RR123456789PL',
    'FV/2026/123456789',
    'SKU 123456789A',
  ]);
  str('Numery 500600700/501601701 do biura.', ['500600700', '501601701'], ['Numery', 'do biura']);
  neg('Kontakt telefoniczny 03.10.2026 9:45 – brak odpowiedzi.', ['03.10.2026 9:45']);
  neg('Dochody bieżące: 534 210 987,55; wartość: 1 234 567 890; kwota 150 000 000 zł.', [
    '534 210 987,55',
    '1 234 567 890',
    '150 000 000 zł',
  ]);
  neg(
    'Nr seryjny urządzenia: 512345678\nNumer zamówienia: 302114587\nInfolinia sklepu: 801 300 400',
    ['512345678', '302114587', '801 300 400'],
  );
  str(
    'Telefon do działu zamówień: 512 345 678, nr zamówienia 302114587.',
    ['512 345 678'],
    ['działu zamówień', '302114587'],
  );
  neg('Rysunki wykonano w programie AutoCAD 2024. Samochód ciężarowy o DMC 3500 kg.', [
    'AutoCAD 2024',
    'DMC 3500 kg',
  ]);
  neg('Opłata za tablice rejestracyjne od 2025 r. wynosi 135,50 zł.', ['od 2025 r.']);
  str(
    'Ciągnik: nr rej. WGM 12345, DMC 18000 kg, ładowność 24 t.',
    ['WGM 12345'],
    ['DMC 18000 kg', 'ładowność 24 t'],
  );
  str(
    'Przelew na DE89 3704 0044 0532 0130 00 Z OPCJĄ SHA',
    ['DE89 3704 0044 0532 0130 00'],
    ['Z OPCJĄ SHA'],
  );
  str(
    'IBAN: PL 92 1050 0099 0000 1234 5678 9013, BIC: INGBPLPW',
    ['PL 92', '1050 0099 0000 1234 5678 9013'],
    ['BIC: INGBPLPW'],
  );
  str(
    'Login: FIRMA\\jkowalski\nKonto założono w domenie FIRMA.',
    ['jkowalski'],
    ['w domenie FIRMA.'],
  );
  str('Login: tkaminski\nZablokowano konto tkaminski.', ['tkaminski'], ['Zablokowano konto']);
  neg('Login: admin\nPo zalogowaniu do panelu admin zmień domyślne hasło.', ['panelu admin']);
  str(
    'Logowanie nastąpiło z adresu IP 83.12.45.67.',
    ['83.12.45.67'],
    ['Logowanie nastąpiło z adresu IP'],
  );
  neg('Wymagania opisano w rozdziale 2.1.1.1. Zainstalowano wersję 2.4.1.0 na serwerze.', [
    '2.1.1.1',
    '2.4.1.0',
  ]);
  neg('Maska podsieci: 255.255.255.0, localhost 127.0.0.1, nasłuch 0.0.0.0', [
    '255.255.255.0',
    '127.0.0.1',
    '0.0.0.0',
  ]);
  neg('Serial Number: 4a:3f:22:91:0c:7e:1d:55', ['4a:3f:22:91:0c:7e:1d:55']);
  str(
    'IN=eth0 MAC=00:1a:2b:3c:4d:5e:00:11:22:33:44:55:08:00 LEN=60',
    ['00:1a:2b:3c:4d:5e', '00:11:22:33:44:55'],
    ['LEN=60'],
  );
  neg('git clone git@github.com:zespol/portal.git', ['git@github.com:zespol/portal.git']);
  str(
    'GET /api/v1/clients?email=jan.kowalski%40example.pl&status=1 200',
    ['jan.kowalski%40example.pl'],
    ['&status=1 200'],
  );
  str(
    'Sygn. akt: CAN-PST-SWW.7421.1234567.2026.1 — wezwanie.',
    ['CAN-PST-SWW.7421.1234567.2026.1'],
    ['wezwanie'],
  );
  // Regresje partii b2 wykryte w weryfikacji: numer osoby po nazwisku sklejonym „/" lub „-",
  // tablica małymi literami po „nr rej.", host po „wersję na", wersja w linii o serwerze,
  // „ZŁ…" wersalikami po numerze, DUID z adresem karty, konto funkcyjne w prozie.
  str(
    'Koordynator: Anna Nowak/601 234 567, zastępca Tomasz Zawadzki-604123456.',
    ['601 234 567', '604123456'],
    ['Koordynator', 'zastępca'],
  );
  str(
    'Zatrzymano pojazd nr rej. wa 12345 na parkingu.',
    ['wa 12345'],
    ['Zatrzymano pojazd nr rej.', 'na parkingu'],
  );
  str(
    'Wdrożono nową wersję na 10.20.30.40 wieczorem. Konwersja adresów 192.168.1.15 nie działa.',
    ['10.20.30.40', '192.168.1.15'],
    ['nową wersję na', 'Konwersja adresów'],
  );
  neg(
    'Aktualizacja serwera do 7.0.3.12. Kernel serwera 5.15.0.91. Konfiguracja adresów IP: rozdz. 5.2.1.3.',
    ['7.0.3.12', '5.15.0.91', '5.2.1.3'],
  );
  str('NOWAK JAN 602 345 678 ZŁOŻYŁ WNIOSEK', ['602 345 678'], ['ZŁOŻYŁ WNIOSEK']);
  str(
    'DHCPv6 Client DUID. . . : 00-01-00-01-2A-3B-4C-5D-00-1A-2B-3C-4D-5E',
    ['00-1A-2B-3C-4D-5E'],
    ['DHCPv6 Client DUID'],
  );
  str(
    'Login: URZAD\\kadry\nPismo przekazano do działu kadry.',
    ['URZAD\\kadry'],
    ['do działu kadry.'],
  );

  // Nadmaskowanie osób i miejsc (audyt, partia b3): nazwy własne, eponimy, urzędy, przymiotniki
  // i rzeczowniki z końcówką nazwiskową, marker zamieszkania — oraz osoby obok nich, które dalej
  // muszą zniknąć w całości.
  neg(
    'Kościół Mariacki w Krakowie pochodzi z XIV wieku, a Puszcza Białowieska jest na liście UNESCO.',
    ['Kościół Mariacki', 'Puszcza Białowieska'],
  );
  osp(
    'Wczoraj Kowalski przyszedł do biura. Sąsiad Wiśniewski zeznał, że nic nie słyszał.',
    ['Kowalski', 'Wiśniewski'],
    ['Wczoraj', 'Sąsiad'],
  );
  osr('Świętomira Gzowska przyszła na przesłuchanie.', ['Świętomira', 'Gzowska']);
  neg(
    'Kancelaria Komornicza w Zamościu, Izba Rolnicza w Lublinie i Ochotnicza Straż Pożarna w Lipnie.',
    ['Komornicza', 'Rolnicza', 'Ochotnicza'],
  );
  neg('Akademia Górniczo-Hutnicza i Kujawsko-Pomorski Oddział Wojewódzki NFZ.', [
    'Górniczo-Hutnicza',
    'Kujawsko-Pomorski',
  ]);
  neg(
    'Poselski projekt ustawy trafił do Sejmu. Opieka Pielęgniarska w domu chorego. Władza Rodzicielska została ograniczona.',
    ['Poselski', 'Opieka Pielęgniarska', 'Władza Rodzicielska'],
  );
  neg('Regionalna Dyrekcja Ochrony Środowiska w Gdańsku wydała decyzję.', ['Ochrony Środowiska']);
  neg('Słowiński Park Narodowy leży nad morzem, a Kampinoski Park Narodowy otacza Warszawę.', [
    'Słowiński',
    'Kampinoski',
  ]);
  neg('Kaski ochronne są obowiązkowe. Skierowano do Instytutu Matki i Dziecka w Warszawie.', [
    'Kaski',
    'Dziecka',
  ]);
  osp(
    'Sprawę Kowalewicza przekazano do sądu, a Pan Kluczyk złożył wniosek.',
    ['Kowalewicza', 'Kluczyk'],
    ['Sprawę', 'Pan'],
  );
  neg('Pani Minister Zdrowia podpisała rozporządzenie, a Pan Komendant Policji przyjął skargę.', [
    'Minister Zdrowia',
    'Komendant Policji',
  ]);
  osp('Pani Minister Anna Nowak przemówiła.', ['Anna', 'Nowak'], ['Pani Minister']);
  neg(
    'Odruch Babińskiego dodatni. Prątek Kocha w posiewie. Korek na moście Łazienkowskim od rana.',
    ['Babińskiego', 'Kocha', 'Łazienkowskim'],
  );
  neg(
    'Konsultacja w Szpitalu im. dra Alfreda Sokołowskiego w Wałbrzychu. Kościół św. Piotra Apostoła.',
    ['Alfreda Sokołowskiego', 'Piotra Apostoła'],
  );
  osp('Pomógł im Jan Kowalski w przeprowadzce.', ['Jan', 'Kowalski'], ['Pomógł im']);
  neg('Kazimierz Dolny leży nad Wisłą.', ['Kazimierz Dolny']);
  osp('Wnioskodawca: Kazimierz Dolny', ['Kazimierz', 'Dolny'], ['Wnioskodawca']);
  // „św." w protokole to skrót „świadek" — patronem jest tylko z kontekstem sakralnym
  osp(
    'Sąd przesłuchał św. Annę Gzowską. św. Kowalski zeznał, że nic nie widział.',
    ['Annę', 'Gzowską', 'Kowalski'],
    ['Sąd przesłuchał św.'],
  );
  neg(
    'Zarząd Spółdzielni Mieszkaniowej w Krakowie ogłasza przetarg. Mieszkania w Gdańsku drożeją.',
    ['Krakowie', 'Gdańsku'],
  );
  str(
    'Jan Nowak, zam. w Krakowie\nPESEL 85031412347',
    ['Jan', 'Nowak', 'Krakowie', '85031412347'],
    ['zam. w'],
  );
  str(
    'z Anną Nowak, zamieszkałą w Łodzi. Pozwana zamieszkuje w Gdańsku od 2015 r.',
    ['Anną', 'Nowak', 'Łodzi', 'Gdańsku'],
    ['zamieszkałą w', 'zamieszkuje w'],
  );
  str('1. Jan Turek, ul. Długa 5, 00-001 Warszawa', [
    'Jan',
    'Turek',
    'Długa 5',
    '00-001',
    'Warszawa',
  ]);
  str(
    'Pozdrawiam\nMonika Sadowska\nSzosa Chełmińska 77/9\n87-100 Toruń',
    ['Monika', 'Sadowska', 'Chełmińska 77/9', '87-100', 'Toruń'],
    ['Pozdrawiam\n'],
  );
  neg(
    'Marsz wyruszy z placu Piłsudskiego 11 listopada. Remont ul. Puławskiej 2021-2023 zakończono.',
    ['placu Piłsudskiego 11 listopada', 'ul. Puławskiej 2021-2023'],
  );
  str(
    'Badania: ul. Bitwy Warszawskiej 1920 r. 18, 02-366 Warszawa',
    ['Bitwy Warszawskiej 1920 r. 18', '02-366', 'Warszawa'],
    ['Badania'],
  );
  neg('{"sku": "A-107", "name": "Róża pustyni"} oraz <osoba>prawna</osoba>', [
    'Róża pustyni',
    'prawna',
  ]);
  neg('{"imie": "b.d.", "nazwisko": "b.d."}\nLogin: none', ['b.d.', 'none']);
  neg('Koszt naprawy wyniesie 10-200 PLN brutto. Smith et al. Nature 2019.', [
    '10-200 PLN',
    'et al. Nature 2019',
  ]);
  // Regresje partii b3 po weryfikacji: osoba po rzeczowniku z wielkiej litery, po tytule za nazwą
  // ulicy, WERSALIKAMI po kotwicy, po „św.", pod „osoba", zdrobnienie-nazwisko, adres przed datą,
  // etykieta zamieszkania — oraz zdania ogólne i eponimy, które mają zostać.
  osp(
    'Kierownik Zespołu Kowalski zatwierdził urlop. Reakcja Wiśniewskiego na wezwanie była natychmiastowa.',
    ['Kowalski', 'Wiśniewskiego'],
    ['Kierownik Zespołu', 'Reakcja'],
  );
  osp(
    'Konflikt na linii Nowak – Zieliński trwał od lat. Kierownik linii Wójcik polecił wyłączenie zasilania.',
    ['Nowak', 'Zieliński', 'Wójcik'],
    ['Konflikt na linii', 'Kierownik linii'],
  );
  osp(
    'Na ul. Długiej lek. Anna Nowak udzieliła pomocy. W parku lek. Jan Kowalski reanimował poszkodowanego.',
    ['Anna', 'Nowak', 'Jan', 'Kowalski'],
    ['Na ul. Długiej lek.', 'W parku lek.'],
  );
  str(
    'Adres: ul. dra Jana Kowalskiego 12/3, Kraków',
    ['Jana Kowalskiego 12/3', 'Kraków'],
    ['Adres:'],
  );
  osp(
    'NA ULICY JAN KOWALSKI ZOSTAŁ POTRĄCONY. KIEROWNIK PLACÓWKI JOLANTA PYREK.',
    ['JAN', 'KOWALSKI', 'JOLANTA', 'PYREK'],
    ['NA ULICY', 'KIEROWNIK PLACÓWKI'],
  );
  osp(
    'Mimo wezwania św. Tomasz Gzik nie stawił się. Pożar kościoła widział św. Kowalski.',
    ['Tomasz', 'Gzik', 'Kowalski'],
    ['Mimo wezwania św.', 'Pożar kościoła widział św.'],
  );
  str(
    '{"osoba": "KOWALSKI JAN"}, <osoba>Wróbel Anna</osoba>, {"id": 7, "name": "anna"}',
    ['KOWALSKI', 'JAN', 'Wróbel', 'Anna', '"anna"'],
    ['"osoba"', '"name"'],
  );
  osp(
    'Na rozprawie świadek Krzaczyk potwierdził, że Kluczyk był obecny. Pełnomocnik Placka wniósł o oddalenie powództwa.',
    ['Krzaczyk', 'Kluczyk', 'Placka'],
    ['Na rozprawie świadek', 'Pełnomocnik'],
  );
  str(
    'Zdarzenie miało miejsce przy ul. Długiej 15 12 lipca 2023 r. Dostawa: ul. Lipowa 12\tMaja Kowalska',
    ['Długiej 15', 'Lipowa 12', 'Maja', 'Kowalska'],
    ['12 lipca 2023 r.'],
  );
  str(
    'Wnioskodawca: Jan Kowalski, miejscowość zamieszkania: Tarnów. Zamieszkanie: Kraków',
    ['Jan', 'Kowalski', 'Tarnów', 'Kraków'],
    ['miejscowość zamieszkania:', 'Zamieszkanie:'],
  );
  neg(
    'Program skierowany jest do osób zamieszkujących w Gdańsku. Rodziny mieszkające w Poznaniu otrzymają dodatek.',
    ['Gdańsku', 'Poznaniu'],
  );
  osp(
    'Pod wskazanym adresem zamieszkuje Jarosław Wilk z konkubiną.',
    ['Jarosław', 'Wilk'],
    ['Pod wskazanym adresem zamieszkuje'],
  );
  osp(
    'Sąd zasądził od uczestnika Kazimierza Dolnego koszty.',
    ['Kazimierza', 'Dolnego'],
    ['Sąd zasądził od uczestnika'],
  );
  osp(
    'Wniosek złożyła Pasko-Gzowska. Szanowna Pani Dyrektor Szkoły Kowalska, uprzejmie informuję.',
    ['Pasko-Gzowska', 'Kowalska'],
    ['Wniosek złożyła', 'Pani Dyrektor Szkoły'],
  );
  neg(
    'Szkoła Podstawowa nr 3 im Marii Konopnickiej. Linie Langera zachowane. Kościół pod wezwaniem św. Jana Chrzciciela.',
    ['Marii Konopnickiej', 'Langera', 'Jana Chrzciciela'],
  );
  osp(
    'Na ulicy Jan Kowalski zasłabł. W parku Anna Nowak spacerowała z psem.',
    ['Jan', 'Kowalski', 'Anna', 'Nowak'],
    ['Na ulicy', 'W parku'],
  );
  neg(
    'Szpital im. dr Anny Nowak w Lublinie. Polsko-Szwedzka Izba Gospodarcza. Obchody na placu Piłsudskiego 11 Listopada.',
    ['Anny Nowak', 'Polsko-Szwedzka', 'Piłsudskiego 11 Listopada'],
  );
  // Regresje partii b3, runda 2: komórka TSV obok nazwiska, zdrobnienie-nazwisko po tytule i bez
  // czasownika przeszłego, rzadkie nazwisko pod „osoba", osoba za patronem po „św.", pacjent po
  // głowie eponimu, osoba po mieście-przymiotniku — oraz zdania ogólne i nazwy, które mają zostać.
  str(
    'Data\tZmiana\tNazwisko\tOddział\n2024-05-12\tNoc\tLisiecki\tSOR\nTak\tKaczyński\tUrząd Miasta',
    ['Lisiecki', 'Kaczyński'],
    ['Noc', 'SOR', 'Tak', 'Urząd Miasta'],
  );
  osp(
    'Badanie wykonał lek. Kluczyk. Mieczyk przebywa na zwolnieniu lekarskim.',
    ['Kluczyk', 'Mieczyk'],
    ['Badanie wykonał lek.', 'przebywa na'],
  );
  str(
    '{"klient": {"osoba": "Bednarz", "telefon": "601 234 567"}}, <person>Gzik</person>, {"name": "j. kowalski"}',
    ['Bednarz', 'Gzik', 'kowalski'],
    ['"osoba"', '<person>'],
  );
  osp(
    'W kościele św. Anny Jan Bednarz zagra koncert kolęd. W kościele przesłuchano św. Annę Gzowską.',
    ['Jan', 'Bednarz', 'Annę', 'Gzowską'],
    ['W kościele św. Anny', 'przesłuchano św.'],
  );
  osp(
    'Pacjent Tadeusz Nowacki trafił na SOR. Objawy Nowackiego nasiliły się w nocy. Mistrz linii Kowalskiego wydał polecenie.',
    ['Tadeusz', 'Nowacki', 'Nowackiego', 'Kowalskiego'],
    ['Objawy', 'Mistrz linii'],
  );
  str('ul. Polna 3, 86-170 Nowe Anna Gzik', ['Polna 3', 'Anna', 'Gzik'], []);
  neg(
    'Osoba mieszkająca w Krakowie może złożyć wniosek. Pracownikom zamieszkującym w Gdańsku przysługuje dodatek. Odruch Babińskiego dodatni.',
    ['Krakowie', 'Gdańsku', 'Babińskiego'],
  );
  // Wyciek fragmentu (audyt, partia b4): prefiks telefonu, PESEL/NIP/REGON z odstępami, imię po
  // przecinku i drugie imię za maską, zdrobnienie, imię sklejone kropką, OCR, miasto wielowyrazowe,
  // zakres i lokal w adresie, konto z twardą spacją, osoba w polu loginu, obce litery w nazwisku.
  // Fragmenty („55 21", „-43", „öder") osobno w mustMask: jawny ogon to też wyciek.
  str(
    'Kontakt: tel.: 0048 12 634 55 21, tel./fax (0048) 61 852 33 49, T: +48 (0)22 395 41 00, (+48) 512 345 678.',
    ['0048 12 634', '55 21', '852 33 49', '(0)22', '395 41 00', '(+48', '512 345 678'],
    ['Kontakt:', 'tel./fax', 'T:'],
  );
  str(
    'PESEL: 851 103 142 83, NIP: 5260 2502 74, REGON 012-345-675.',
    ['851 103 142 83', '142 83', '5260 2502 74', '012-345-675'],
    ['PESEL:', 'NIP:', 'REGON'],
  );
  osp(
    'Do: Wiśniewska, Ewa; Sowa, Jakub\nLista obecności:\nKowalska Anna Maria\nNowak Jan Piotr',
    ['Wiśniewska', 'Ewa', 'Sowa', 'Jakub', 'Kowalska', 'Anna', 'Maria', 'Nowak', 'Jan', 'Piotr'],
    ['Do:', 'Lista obecności:'],
  );
  osp(
    '[12:10] Kuba Nowak: siema\nNapisał Kuba Kowalski.',
    ['Kuba', 'Nowak', 'Kowalski'],
    ['[12:10]', 'siema', 'Napisał'],
  );
  neg('Kuba Libre to drink z rumem. Ambasador RP na Kubie złożył wizytę.', [
    'Kuba Libre',
    'na Kubie',
  ]);
  osp(
    'Konto Jan.Kowalski zostało zablokowane. Przeniesiono folder Nowak_Anna do archiwum.',
    ['Jan.', 'Kowalski', 'Nowak', '_Anna'],
    ['Konto', 'zablokowane', 'folder', 'archiwum'],
  );
  osp(
    'Od: J0anna Kowalczyk\nPani ANNA NOWAK-KOWALSKA',
    ['J0anna', 'Kowalczyk', 'ANNA', 'NOWAK-KOWALSKA'],
    ['Od:', 'Pani'],
  );
  neg('CENTRUM ONKOLOGII MARII SKŁODOWSKIEJ-CURIE. SĄD REJONOWY W BIELSKU-BIAŁEJ.', [
    'MARII SKŁODOWSKIEJ-CURIE',
    'BIELSKU-BIAŁEJ',
  ]);
  str(
    'zam. 55-080 Kąty Wrocławskie, a wcześniej zam. w Dąbrowie Górniczej i 66-470 Kostrzyn nad Odrą.',
    ['55-080', 'Kąty', 'Wrocławskie', 'Dąbrowie', 'Górniczej', 'Kostrzyn', 'nad Odrą'],
    ['a wcześniej'],
  );
  str(
    'zam. ul. Hoża 41-43 m. 12, 00-681 Warszawa; korespondencja: ul. Żwirki i Wigury 16/3, Aleje Jerozolimskie 44 lok. 5.',
    ['Hoża 41', '-43', 'm. 12', 'Żwirki', 'Wigury 16/3', 'Jerozolimskie 44', 'lok. 5'],
    ['korespondencja:'],
  );
  neg('Wypadek przy ul. Długiej 5 osób rannych. Mieszkanie 3-pokojowe, m.in. sklepy obok.', [
    '5 osób rannych',
    '3-pokojowe',
    'm.in. sklepy',
  ]);
  str(
    `Numer rachunku: ${'57 1140 2004 0000 3002 0123 4567'.replace(/ /g, '\u00A0')}, konto: 57-1140-2004-0000-3002-0123-4567, mikrorachunek podatkowy 52 1010 0071 2221 7743 1005 2400, NIP: 526\u00A0000\u00A012\u00A046.`,
    ['3002\u00A00123', '3002-0123', '7743 1005 2400', '526\u00A0000'],
    ['Numer rachunku:', 'mikrorachunek podatkowy', 'NIP:'],
  );
  neg(
    'Kwota przelewu: 1\u00A0234\u00A0567,89 zł. Konto księgowe 201-01-001-0002-0003-0004-0005-01 (plan kont).',
    ['1\u00A0234\u00A0567,89 zł', '201-01-001-0002-0003-0004-0005-01'],
  );
  osp(
    'User: Kowalski Jan\nJan Kowalski zgłosił awarię.',
    ['Kowalski', 'Jan'],
    ['User:', 'zgłosił awarię'],
  );
  osp(
    'Pani Anna Schröder i Jan Müller oraz Pan Dvořák złożyli wniosek.',
    ['Anna', 'Schröder', 'öder', 'Jan', 'Müller', 'Dvořák'],
    ['Pani', 'oraz Pan', 'złożyli wniosek'],
  );
  neg('Spektakl Café Müller wystawiono w Zürichu.', ['Café Müller', 'Zürichu']);
  // Regresje partii b4 po weryfikacji: liczebnik za lokalem i po etykiecie adresu, człon wyliczenia
  // telefonów z prefiksem po „kom.", nawias przed „+48", zakres i wyliczenie ulic w prozie.
  str(
    'Pacjent zam. ul. Długa 5 m. 3 lat 45, przywieziony przez ZRM. Zameldowanie: ul. Polna 5 Osoby zameldowane: 3',
    ['Długa 5', 'm. 3', 'Polna 5'],
    ['lat 45', 'przywieziony przez ZRM', 'Osoby zameldowane: 3'],
  );
  str(
    'Pracownik socjalny: tel. 22 501 23 46, kom. 0048 602 333 444; kontakt (+48 512 345 678).',
    ['22 501 23 46', '0048 602', '333 444', '512 345 678'],
    ['Pracownik socjalny:', 'kom.', 'kontakt ('],
  );
  neg(
    'Na ul. Długiej 2-3 osoby czekały. W Alejach Jerozolimskich 2 pasy ruchu zamknięto. Ulica Żwirki i Wigury 2023 remont.',
    ['2-3 osoby', 'Alejach Jerozolimskich 2 pasy', 'Żwirki i Wigury 2023'],
  );
  // Regresje partii b4, runda 2: skrzyżowanie i „Aleje" z liczebnikiem, godzina za nazwą ulicy,
  // forma zależna i etykieta pola za numerem domu, imię z homoglifem na końcu wiersza, imię innej
  // osoby w formie zależnej, rdzeń nazwiska z obcym ogonem, marka auta po „pan".
  neg(
    'Na skrzyżowaniu ul. Długiej i Polnej 1 osoba zginęła. W Alejach Jerozolimskich 3 wypadki tylko w tym tygodniu. Zbiórka przy ul. Polnej i Leśnej 18:00. Czy jeździ pan Škodą?',
    ['Długiej i Polnej 1 osoba', 'Alejach Jerozolimskich 3 wypadki', 'Leśnej 18:00', 'pan Škodą'],
  );
  str(
    'Sprawca odjechał spod posesji przy ul. Polnej 5 samochodem marki Opel. 1. Kowalczyk Joanna ul. Polna 7 dzieci: 2',
    ['Polnej 5', 'Kowalczyk', 'Joanna', 'Polna 7'],
    ['samochodem marki Opel', 'dzieci: 2'],
  );
  osp(
    'Nowak KaroI\nJan Kowalski\nPozwany Zieliński Annie groził.',
    ['Nowak', 'KaroI', 'Jan', 'Kowalski', 'Zieliński'],
    ['Pozwany', 'groził'],
  );
  osp(
    'Kovalčuk Anna, obywatelka Ukrainy. Świadek Bondarčuk zeznał. Pani Ioana Mureșan złożyła wniosek.',
    ['Kovalčuk', 'čuk', 'Anna', 'Bondarčuk', 'Ioana', 'Mureșan', 'șan'],
    ['obywatelka Ukrainy', 'Świadek', 'zeznał', 'złożyła wniosek'],
  );
  // Wycieki przy kotwicy (audyt, partia b5): dowód „serii … nr …", telefon po „nr" i etykiecie
  // z dopełnieniem, tablica po „nr. rej." i modelu, XML z prefiksem i klucze struktur, etykiety pól
  // z dopełnieniem, nazwisko panieńskie po masce, długi ciąg roli przed osobą, data urodzenia
  // w formie zależnej, miasto WERSALIKAMI i w CSV, „ul." bez spacji, karta po „number".
  str(
    'Stawająca, legitymująca się dowodem osobistym serii ABA nr 300000, paszportem serii EA 1234567, tel. nr 724 555 019, tel. stacj. 22 843 21 09.',
    ['ABA nr 300000', 'EA 1234567', '724 555 019', '22 843 21 09'],
    ['Stawająca', 'dowodem osobistym serii', 'paszportem serii', 'tel. stacj.'],
  );
  str(
    'Sprawca kierował pojazdem marki Toyota Yaris WE 12345, ciągnik nr rej. WGM 12345 / WGM 6789P, o nr. rej. SK 77701.',
    ['WE 12345', 'WGM 12345', 'WGM 6789P', 'SK 77701'],
    ['marki Toyota Yaris', 'ciągnik nr rej.', 'o nr. rej.'],
  );
  str(
    '<etd:ImiePierwsze>Agnieszka</etd:ImiePierwsze><etd:Nazwisko>Gżegżółka</etd:Nazwisko><etd:DataUrodzenia>1985-03-14</etd:DataUrodzenia>\n{"paszport": "EA7654321", "nrTelefonu": "22 501 23 45", "Miejscowość": "Ustka"}',
    ['Agnieszka', 'Gżegżółka', '1985-03-14', 'EA7654321', '22 501 23 45', 'Ustka'],
    ['<etd:ImiePierwsze>', '"paszport"', '"Miejscowość"'],
  );
  osp(
    'Imię i nazwisko pacjenta: Hans Gruber\nAnna Kowalska z domu Sikora\nKierownik Działu Kadr Grzegorz Mazur',
    ['Hans', 'Gruber', 'Anna', 'Kowalska', 'Sikora', 'Grzegorz', 'Mazur'],
    ['Imię i nazwisko pacjenta:', 'z domu', 'Kierownik Działu Kadr'],
  );
  str(
    'Pani Hanny Michalak, urodzonej 12.03.1980 r. w Białymstoku. UL. LIPOWA 14, 26-900 KOZIENICE. zam. ul.Długa 5/3. Card number: 4532 0151 1283 0366.',
    [
      'Hanny',
      'Michalak',
      '12.03.1980',
      'Białymstoku',
      'LIPOWA 14',
      '26-900',
      'KOZIENICE',
      'Długa 5/3',
      '4532 0151 1283 0366',
    ],
    ['urodzonej', 'Card number:'],
  );
  neg(
    'Spółka wyemitowała obligacje serii ABA 123456. Spółka wpisana do rejestru pod nr 123 456 789. Tablica o numerze INW 12345 jest w magazynie. Data urodzenia pacjenta w systemie uzupełniono 14.03.2024. Uczestnicy wyszli z domu KULTURY. Faktura 12-345 VAT. Smith et al.Nature 12.',
    [
      'serii ABA 123456',
      'pod nr 123 456 789',
      'INW 12345',
      '14.03.2024',
      'z domu KULTURY',
      'VAT',
      'et al.Nature 12',
    ],
  );
  // Poprawki po weryfikacji partii b5: kod silnika za modelem, temat ogłoszenia na tablicy, numer
  // zgłoszenia po „telefoniczne nr", próg daty w przepisie, „numer rejsu", nagłówek tabeli pod
  // etykietą pola, instytucja w polu osoby, rzeczownik po „z domu", notacja „UI.", „12 os.".
  neg(
    'Sprzedam samochód marki Skoda Octavia TSI 1400. Ogłoszenie na tablicy o PIT 2024 zdjęto. Przyjęto zgłoszenie telefoniczne nr 512345678. Kobiecie urodzonej 1 stycznia 1953 r. lub później przysługuje emerytura. Lot o numerze rejsu LO 3925 opóźniony. Zmiana w UI.Panel 2.0.\nImię i nazwisko ucznia\nKlasa\nImię i nazwisko wnioskodawcy: Gmina Michałowice',
    [
      'TSI 1400',
      'PIT 2024',
      '512345678',
      '1 stycznia 1953',
      'LO 3925',
      'UI.Panel 2.0',
      'Klasa',
      'Gmina Michałowice',
    ],
  );
  str(
    'Kontakt nr 512 345 678, tel. 22 843 21 09. Obecnych 12 os.Halina Grzyb przewodniczyła. UL. LIPOWA 14, 05-300 STARA WIEŚ. Anna Nowak z domu Ludowego.',
    ['22 843 21 09', 'Halina', 'Grzyb', 'LIPOWA 14', '05-300', 'STARA WIEŚ', 'Anna', 'Nowak'],
    ['Kontakt nr', 'z domu Ludowego'],
  );
  // Resztki b4–b5: nazwa klubu i firmy po roli, instytucja w polu osoby, placówka po „z domu",
  // kod silnika, numer inwentarzowy, kwota w komórce arkusza; adres po osobie przed liczebnikiem,
  // łącznik po numerze domu, metraż lokalu, kwota za nazwą ulic, pole „Ulica" w wierszu formularza.
  neg(
    'Prezes Klubu Sportowego Lech Poznań zwołał zebranie. Pełnomocnik Zarządu Spółki Marek Trans Sp. z o.o. Imię i nazwisko opiekuna prawnego: Powiatowe Centrum Pomocy Rodzinie. Spotkanie w domu Pod Lipami. Samochód marki Volkswagen Golf TDI 1896 cm3. Telefon nr inw. 012345678 – zużyty. W komórce 123 456 789 zł. Przebudowa ul. Polnej i Leśnej 250 000,00 zł.',
    [
      'Lech Poznań',
      'Marek Trans',
      'Powiatowe Centrum Pomocy Rodzinie',
      'Pod Lipami',
      'TDI 1896',
      '012345678',
      '123 456 789',
      'Polnej i Leśnej 250 000,00',
    ],
  );
  str(
    'Jan Kowalski, ul. Leśna 3 osoby. Lokale przy ul. Polnej 5 i Leśnej 7. Najem: ul. Rynek 7, lokal 32,4 m2. Świadek Kowalczyk-Müller zeznała.\n04. Ulica: Warszawska  05. Nr domu: 31',
    [
      'Jan Kowalski',
      'Leśna 3',
      'Polnej 5',
      'Leśnej 7',
      'Rynek 7',
      'Kowalczyk-Müller',
      'Warszawska',
    ],
    ['osoby', 'lokal 32,4 m2', 'Świadek', 'Nr domu:'],
  );
  // Resztki b3: zdanie ogólne z przydawką przed „mieszkający", rzeczownik przy przedmiocie, eponim
  // i patron (także po gołym „im" przy skrócie szkoły); nazwisko po stronie postępowania mimo
  // stoplisty, zdrobnienie w notatce kadrowej, nazwisko dwuczłonowe po roli z urzędem, grafik
  // dyżurów, „św." jako świadek, mała liczba osób za miastem zamieszkania.
  neg(
    'Obywatele Ukrainy mieszkający w Lublinie mogą złożyć wniosek. Ludzie mieszkają w Warszawie coraz dłużej. Kluczyk do skrzynki leży na biurku. Odruch Babińskiego dodatni. ZSO im Jana Kochanowskiego. Parafia pw. św. Rafała Kalinowskiego w Krakowie.',
    [
      'Lublinie',
      'Warszawie',
      'Kluczyk',
      'Babińskiego',
      'Jana Kochanowskiego',
      'Rafała Kalinowskiego',
    ],
  );
  osp(
    'Świadek Poleski zeznał. Mieczyk zatrudniony od 01.02.2010 r. Szanowna Pani Dyrektor Szkoły Kowalska-Nowak. Grafik: Dzień Lisiecka, Noc Brzozowska. Do kościoła wraz ze św. Kowalskim wszedł sprawca.',
    ['Poleski', 'Mieczyk', 'Kowalska-Nowak', 'Lisiecka', 'Brzozowska', 'Kowalskim'],
    ['Świadek', 'zatrudniony', 'Dyrektor Szkoły', 'Grafik: Dzień', 'wszedł sprawca'],
  );
  str(
    'Wnioskodawczyni zamieszkała w Gdańsku 3 osoby na utrzymaniu. 86-170 Nowe   Sposób płatności: przelew',
    ['Gdańsku', '86-170', 'Nowe'],
    ['3 osoby', 'Sposób płatności'],
  );
  // Resztki, poprawki po weryfikacji: członek zarządu po „Spółki", data urodzenia po przyimku,
  // „numerem rejestracji", nazwisko na „-owa" pod etykietą, nazwisko panieńskie przed polem
  // formularza, drugi adres w wyliczeniu; nazwa obiektu w szyku odwróconym, święto w harmonogramie,
  // tabela wyrównana spacjami, eponim anatomiczny i rejestracja pisma zostają jawne.
  str(
    'Prezes Zarządu Spółki Anna Wrona podpisała umowę. Sąd ustanowił opiekuna nad ubezwłasnowolnionym urodzonym 12.03.1950 r. Pojazd pod numerem rejestracji WX 12345.\nImię i nazwisko pacjenta: Oksana Petrowa\nJoanna Kos z domu Sikora Zam. Sosnowiec\nZam. ul. Długa 5 i Krótka 7',
    [
      'Anna Wrona',
      '12.03.1950',
      'WX 12345',
      'Oksana Petrowa',
      'Joanna Kos',
      'Sikora',
      'Sosnowiec',
      'Długa 5',
      'Krótka 7',
      'ubezwłasnowolnionym',
    ],
    ['Prezes Zarządu Spółki', 'Sąd ustanowił opiekuna nad', 'Imię i nazwisko pacjenta:'],
  );
  neg(
    'Cmentarz Rakowicki odwiedził oskarżony w dniu 1 listopada. Kościół Mariacki kupił nowe wyposażenie.\n21.06 Noc Świętojańska\nKościół       Mariacki     Kraków\nCystoskopia: trójkąt Pawlika bez zmian. Pismo zarejestrowano pod numerem rejestracji RPW 12345/2026.',
    ['Rakowicki', 'Mariacki', 'Noc Świętojańska', 'Pawlika', 'RPW 12345/2026'],
  );
  // Poprawki po weryfikacji etapu resztki (runda 2): obce imię i nazwisko z następnej linii, nazwisko
  // będące wyrazem instytucji, data urodzenia w narzędniku, nazwisko panieńskie przed imiesłowem;
  // pomieszczenie lub hala po adresie, zabytek przy czasowniku i statystyka zostają jawne.
  str(
    'Imię i nazwisko pacjenta:\nYuki Tanaka\nImię i nazwisko ucznia: Jan Nowy\nOpiekuje się bratem niepełnosprawnym urodzonym 12.03.1990 r.\nMaria Nowak z domu Wrona Wypisana 12.10.',
    ['Yuki Tanaka', 'Jan Nowy', '12.03.1990', 'Maria Nowak', 'Wrona'],
    ['Imię i nazwisko pacjenta:', 'urodzonym', 'Wypisana'],
  );
  neg(
    'Gabinet przy ul. Szpitalnej 5 m. 3 i Sali 12 jest czynny. Lokalizacje: ul. Leśna 7 oraz Hala 3. Kościół Mariacki odwiedził w niedzielę biskup. Mieszka w Sopocie 500 cudzoziemców.',
    ['Sali 12', 'Hala 3', 'Mariacki', 'Sopocie'],
  );
  // b6: loginy w środowisku firmowym — ścieżka profilu, udział domowy, atrybut AD, log sshd,
  // profil w URL-u i propagacja loginu z klucza JSON. Konta systemowe i strony firm zostają.
  str(
    String.raw`Plik: C:\Users\tkaminski\Desktop\a.txt, udział \\FS01\home$\anowak, katalog /home/jkowalski/projekty`,
    ['tkaminski', 'anowak', 'jkowalski'],
    ['C:\\Users\\', '\\\\FS01\\home$\\', '/home/', '/projekty'],
  );
  str(
    'sAMAccountName: kwisniewski\nAccepted publickey for mzielinski from bastion.local port 22 ssh2\nsudo:  pnowicki : TTY=pts/0',
    ['kwisniewski', 'mzielinski', 'pnowicki'],
    ['sAMAccountName:', 'Accepted publickey for', 'from bastion.local', 'TTY=pts/0'],
  );
  str(
    '{"user":"a.kaminska","message":"Konto a.kaminska zablokowane"}\nLinkedIn: https://www.linkedin.com/in/joanna-pietrzak-hr/',
    ['a.kaminska', 'joanna-pietrzak-hr'],
    ['"message":"Konto', 'https://www.linkedin.com/in/'],
  );
  neg(
    String.raw`Ścieżka: /home/ubuntu/app oraz C:\Users\Public\Desktop. Accepted password for root from bastion.local port 22 ssh2. Strona https://www.linkedin.com/company/baltic-solutions oraz Konto AD: zablokowane. Alias: www.firma.pl`,
    [
      '/home/ubuntu/app',
      String.raw`C:\Users\Public`,
      'for root from',
      'company/baltic-solutions',
      'Konto AD: zablokowane',
      'Alias: www.firma.pl',
    ],
  );
  // b6 fix1: słaba etykieta ze zwykłym wyrazem, trasa serwisu, konto wbudowane — bez propagacji na prozę
  neg(
    'Konto AD: nadane\nUprawnienia zostały nadane.\nAlias: intranet\nSerwer intranet działa.\n"GET /Users/Edit/15 HTTP/1.1" 200\nUser name: Administrator',
    ['zostały nadane', 'Serwer intranet', '/Users/Edit/15', 'User name: Administrator'],
  );
  // b6 fix1: adres profilu bez schematu nie połyka sklejonego telefonu
  str('linkedin.com/in/anowak/;501-234-567', ['anowak', '501-234-567'], ['linkedin.com/in/', '/;']);
  // b6 fix2: adres profilu bez schematu nie wciąga doklejonych danych, osoba w polu „User name"
  // w całości (także WIELKIMI literami w odwrotnym szyku); instrukcja i katalogi działów zostają.
  str(
    'FB: facebook.com/profile.php?id=100004567890123.Tel.501234567\nUser name: Anna Zając\nUser: TOMASZ JANKOWSKI\nWnioskodawca: JANKOWSKI TOMASZ',
    ['100004567890123', '501234567', 'Anna Zając', 'TOMASZ JANKOWSKI', 'JANKOWSKI TOMASZ'],
    ['facebook.com/profile.php?id=', '.Tel.', 'User name:', 'Wnioskodawca:'],
  );
  neg(
    String.raw`Pole sAMAccountName: jest obowiązkowe. Plik w C:\Users\pielegniarki\Desktop i /home/wnioski/przychodzace. Zastąp C:\Users\nazwa_uzytkownika swoim loginem. session opened for user cron by (uid=0)`,
    ['jest obowiązkowe', 'pielegniarki', '/home/wnioski/', 'nazwa_uzytkownika', 'user cron'],
  );

  // ── b7: nagłówek tabeli jako kotwica, TSV, WERSALIKI, homografy, odmiana imion, adres po etykiecie ──
  // K61: wiersze pod nagłówkiem CSV/TSV/Markdown; nagłówek bez kolumny osoby zostaje nietknięty
  str(
    'imie;nazwisko;pesel;data_urodzenia;miejscowosc\nJan;Kos;90053024683;1990-05-30;Biała Podlaska',
    ['Jan;', 'Kos', '1990-05-30', 'Biała Podlaska'],
    ['imie;nazwisko;pesel'],
  );
  str(
    'Lp.;Nr rejestracyjny;Marka\n1;WI 4821F;Skoda\n| Imię | Nazwisko |\n|---|---|\n| Magdalena | Zając |',
    ['WI 4821F', 'Magdalena', 'Zając'],
    ['Lp.;Nr rejestracyjny;Marka', ';Skoda'],
  );
  neg(
    'city,population\nKraków,800000\nid,name,category\n1,Zając,zabawka\nimie,nazwisko\nDzień dobry, przesyłam listę.',
    ['Kraków,800000', '1,Zając,zabawka', 'Dzień dobry, przesyłam listę.'],
  );
  // K03: komórki TSV dostają osobne maski, kolumna stanowiska i nagłówek zostają
  osr(
    'Nazwisko\tImię\tStanowisko\nWróbel\tHenryk\tKierowca\nMazur\tGrzegorz\tKierownik',
    ['Wróbel', 'Henryk', 'Mazur', 'Grzegorz'],
    ['Nazwisko\tImię\tStanowisko', 'Kierowca', 'Kierownik'],
  );
  neg(
    'Imię i nazwisko\tLokal\tTelefon\nUlica\tAdama\tMickiewicza\nMaj\tAnna\nSąd Rejonowy\tWydział Cywilny',
    ['Lokal\tTelefon', 'Adama\tMickiewicza', 'Maj\tAnna', 'Wydział Cywilny'],
  );
  // K47/K48: WERSALIKI w szyku odwróconym i nazwiska-homografy przy kotwicy osoby
  osr(
    'Wnioskodawca: KOWALSKI JAN\nLista obecności: NOWAK PIOTR, WÓJCIK MARIA\nPOWÓD: MAREK DUDA\nPacjent: KOWALSKA Anna',
    ['KOWALSKI JAN', 'NOWAK PIOTR', 'WÓJCIK MARIA', 'MAREK DUDA', 'KOWALSKA Anna'],
    ['Wnioskodawca:', 'POWÓD:'],
  );
  osr(
    'Konsultował dr Mróz. Prokurator Baran nie oponuje. Pacjent: Wilk Jadwiga. Współpracuje z zespołem p. Wróbla.',
    ['Mróz', 'Baran', 'Wilk Jadwiga', 'Wróbla'],
    ['Konsultował dr', 'Prokurator', 'nie oponuje'],
  );
  neg(
    'UNIWERSYTET ADAMA MICKIEWICZA W POZNANIU. ULICA KOŚCIUSZKI TADEUSZA. KRÓL JAN III SOBIESKI. PIĄTEK 3 MAJA. ANNA STAROSTA. Kot Anny spał. Świadek Jehowy odmówił. Biuro na II p. Pokój 304.',
    [
      'ADAMA MICKIEWICZA',
      'KOŚCIUSZKI TADEUSZA',
      'JAN III SOBIESKI',
      'ANNA STAROSTA',
      'Kot Anny',
      'Świadek Jehowy',
      'II p. Pokój',
    ],
  );
  // K31/K51/K67: odmiana imion, zapis bez ogonków, imiona rodziców
  oso(
    'z powództwa Pawła Kowalskiego przeciwko Agacie Nowak, z udziałem Jerzego Nowaka i Henrykiem Lisem',
    ['Pawła Kowalskiego', 'Agacie Nowak', 'Jerzego Nowaka', 'Henrykiem Lisem'],
    ['z powództwa', 'przeciwko'],
  );
  osp(
    'Michal Nowak napisal, ze Lukasz Wisniewski bedzie o 18. Krzysztof Wróbel, syn Józefa i Marii, stawił się.',
    ['Michal Nowak', 'Lukasz Wisniewski', 'Krzysztof Wróbel', 'Józefa', 'Marii'],
    ['napisal', 'syn', 'stawił się'],
  );
  neg(
    'Kościół św. Jerzego Męczennika. Katedra Świętego Jerzego. Marka Toyota zdobyła nagrodę. Walka z korupcją trwa. Ewangelia wg sw. Lukasza. Jezus, syn Józefa i Maryi, nauczał.',
    [
      'Jerzego Męczennika',
      'Świętego Jerzego',
      'Marka Toyota',
      'Walka z',
      'sw. Lukasza',
      'syn Józefa i Maryi',
    ],
  );
  // K56/K53/K58/K60: adres bez „ul.", forma „urodziłam się", login z kwalifikatorem, vCard i atrybuty XML
  str(
    'Adres zamieszkania: Lipowa 14/3, Gdańsk\nTomasz Wróblewski, zam. Rynek 15 m. 3 w Krakowie\nurodziłam się 12.05.1990 w Łodzi\nLogin AD: wkozlowski\nTEL;TYPE=WORK:22 123 45 67\n<Osoba imie="Anna" nazwisko="Gzik" miasto="Kalisz"/>',
    [
      'Lipowa 14/3',
      'Rynek 15 m. 3',
      '12.05.1990',
      'wkozlowski',
      '22 123 45 67',
      '"Anna"',
      '"Gzik"',
      '"Kalisz"',
    ],
    ['Adres zamieszkania:', 'Login AD:', 'TEL;TYPE=WORK:'],
  );
  neg(
    'Nr zam. 45/2024 z dnia 12.03.2024. zam. Kawa 3 opakowania. Adres: Sala 5. Dziecko urodzi się około 12.05.2026. Login SSO: Okta. Login VPN: tak. <xs:element name="Nazwisko"/> <Podmiot osoba="prawna"/> Liczba pojazdów według GUS 2023 wzrosła.',
    [
      'Nr zam. 45/2024',
      'Kawa 3 opakowania',
      'Sala 5',
      '12.05.2026',
      'Okta',
      'VPN: tak',
      'name="Nazwisko"',
      'osoba="prawna"',
      'GUS 2023',
    ],
  );
  // b5: kotwica pojazdowa w odmianie i miejscownik miejscowości spoza słownika po „zam. w"
  str(
    'Wykaz pojazdów: WE 12345, GD 2345A. Kierujący autem WE 6789P zbiegł. Jan Kowalski, zam. w Świdniku, zeznaje.',
    ['WE 12345', 'GD 2345A', 'WE 6789P', 'Świdniku'],
    ['Wykaz pojazdów:', 'Kierujący autem', 'zeznaje'],
  );
  // b7 r2: spółka po roli procesowej, państwo po „zam. w", pouczenie z „urodził się", rocznik po kotwicy
  // pojazdowej, odsyłacz formularza; ulica z patronem po etykiecie i za osobą dalej jest adresem
  neg(
    'Powód Kruk S.A. z siedzibą we Wrocławiu wniósł pozew. Pozwany Wilk Sp. z o.o. nie stawił się. Cudzoziemiec zam. w Sudanie. Jeżeli dziecko urodziło się 1 czerwca 2026 r., wniosek należy złożyć w terminie. Autem LPG 2010 dojechano. Zakup pojazdów: GBA 2023 r. Adres zamieszkania: Rubryka 7.',
    [
      'Kruk S.A.',
      'Wilk Sp. z o.o.',
      'Sudanie',
      '1 czerwca 2026',
      'LPG 2010',
      'GBA 2023',
      'Rubryka 7',
    ],
  );
  str(
    'Strony: Anna Kowalska – Jana Pawła II 5. Adres: Kazimierza Wielkiego 12\nImię;Nazwisko;Miasto\nWakat;-;Warszawa\nJan;Kowalski;Kraków',
    ['Anna Kowalska', 'Jana Pawła II 5', 'Kazimierza Wielkiego 12', 'Jan;Kowalski', ';Kraków'],
    ['Strony:', 'Wakat;-;Warszawa', 'Imię;Nazwisko;Miasto'],
  );

  // K63 — numer księgi wieczystej (numery zmyślone). Po kotwicy „KW"/„księga wieczysta" także przy
  // złej cyfrze kontrolnej, bez kotwicy tylko z poprawną sumą i znanym kodem sądu.
  str(
    'Nieruchomość objęta księgą wieczystą KW nr KR1P/00234567/6 prowadzoną przez Sąd Rejonowy.',
    ['KR1P/00234567/6'],
    ['księgą wieczystą KW nr', 'prowadzoną'],
  );
  str(
    'działka nr ewid. 123/4, obręb 0005 Brzozowa Wola, KW OS1W/00012345/6.',
    ['OS1W/00012345/6'],
    ['123/4', 'obręb 0005'],
  );
  str(
    'Lokal w budynku na nieruchomości WA2M/00512345/3, księgi lokalowej brak.',
    ['WA2M/00512345/3'],
    ['Lokal w budynku'],
  );
  str(
    'Nieruchomości objęte KW nr KR1P/00234567/6, KR1P/00234567/1 oraz WA2M/00512345/0.',
    ['KR1P/00234567/6', 'KR1P/00234567/1', 'WA2M/00512345/0'],
    ['Nieruchomości objęte KW nr'],
  );
  neg('Sygn. akt I C 123/24 dotyczy działki 245/7 i lokalu 12/3 z umowy 12/2026/ZP.', [
    '245/7',
    '12/3',
    '12/2026/ZP',
  ]);
  neg(
    'Wpis do księgi wieczystej nastąpi w kw. 2026. Zamówienie nr AB1C/12345678/0, kod AB1C/12345678/7.',
    ['księgi wieczystej', 'kw. 2026', 'AB1C/12345678/0', 'AB1C/12345678/7'],
  );
  neg(
    'Wzór numeru księgi wieczystej: XXXX/XXXXXXXX/X. Nieruchomość KR1P/00234567/1 w zestawieniu.',
    ['XXXX/XXXXXXXX/X', 'KR1P/00234567/1'],
  );
  // audyt końcowy r1: telefon złamany w wierszu po „dzwonić pod", login-wyraz bez rozlewania, patron z tytułem
  str(
    'W razie pytań proszę dzwonić pod 512 345\n678 wieczorem.\nLogin: mazur\nNa zakończenie orkiestra zagrała mazur.',
    ['512 345\n678', 'Login: mazur'],
    ['proszę dzwonić pod', 'zagrała mazur'],
  );
  neg(
    'Szpital Specjalistyczny im. dr. Wilka w Krakowie. Szkoła im. Ks. Jerzego Popiełuszki. Kościół pw. bł. ks. Jerzego Popiełuszki. Parafia pw. bł. Józefa Kowalskiego.',
    [
      'im. dr. Wilka',
      'Ks. Jerzego Popiełuszki',
      'bł. ks. Jerzego Popiełuszki',
      'bł. Józefa Kowalskiego',
    ],
  );
  // audyt końcowy r2: adres kończy się na kropce za numerem domu, drugie imię rodzica w tej samej masce
  str(
    'Zgłaszająca mieszka przy ul. Grochowskiej 17. Od 3 lat skarży się na hałas. Anna Lis, córka Piotra Pawła i Anny Marii.',
    ['ul. Grochowskiej 17', 'Anna Lis', 'Piotra Pawła', 'Anny Marii'],
    ['Od 3 lat skarży się'],
  );
  neg('Odbiorca: Szkoła Podstawowa nr 12 im. Jana Pawła II', ['im. Jana Pawła II']);
  // ewaluacja G4: PESEL po etykiecie z literówką zmieniającą długość (zgubiona albo dodana cyfra);
  // nagłówek tabeli z PESEL nad inną kolumną liczbową zostaje
  str(
    'Pacjentka, PESEL: 8909150266, zgłosiła się na badanie.',
    ['8909150266'],
    ['Pacjentka', 'badanie'],
  );
  str(
    'Wnioskodawca, PESEL 890915026670, prosi o zwrot.',
    ['890915026670'],
    ['Wnioskodawca', 'zwrot'],
  );
  neg('Kolumny: PESEL Kwota 1234567890 zł do zapłaty.', ['1234567890']);
  str(
    'Nr PESEL: 8909150266, adres do korespondencji bez zmian.',
    ['8909150266'],
    ['adres do korespondencji'],
  );
  neg('Zapytanie do bazy PESEL nr 2026111301 zrealizowano.', ['2026111301']);
  // ewaluacja G2: telefon po „pod numerem", gdy wcześniej w zdaniu stoi zwrot kontaktu; samo
  // „pod numerem" przy rejestrze, sprawie albo fakturze zostaje
  str(
    'W razie pytań proszę kontaktować się ze mną pod numerem 22 379 56 66.',
    ['22 379 56 66'],
    ['W razie pytań', 'pod numerem'],
  );
  str(
    'Jestem dostępny pod nr 12 672 59 69 w dni robocze.',
    ['12 672 59 69'],
    ['Jestem dostępny', 'dni robocze'],
  );
  neg('Spółka wpisana do rejestru pod numerem 22 379 56 66.', ['22 379 56 66']);
  neg('Spółka kontaktowała się w sprawie wpisu pod numerem 12 345 67 89.', ['12 345 67 89']);
  str(
    'Proszę kontaktować się z działem kadr pod numerem 61 262 16 30.',
    ['61 262 16 30'],
    ['z działem kadr', 'pod numerem'],
  );
  neg('Ogłoszenie jest dostępne pod numerem 22 379 56 66 w BIP urzędu.', ['22 379 56 66']);
  // adresat po „z" tylko po prośbie o kontakt i bez imiesłowu: opis zdarzenia to numer wpisu lub sprawy
  neg('Kontakt z firmą wpisaną pod numerem 12 345 67 89 do rejestru.', ['12 345 67 89']);
  neg('Kontaktowano się ze stroną postępowania zarejestrowanego pod nr 12 345 67 89.', [
    '12 345 67 89',
  ]);
  neg('Sprawa o kontakty z dzieckiem prowadzona pod numerem 12 345 67 89.', ['12 345 67 89']);
  neg('Kontakt ze strony urzędu pod numerem 12 345 67 89.', ['12 345 67 89']);
  // ewaluacja G10: inicjały osoby po kotwicy odpowiedzialności („odp.”, „Sporządził:”). Gołe wersaliki
  // tylko przy osobie o tych inicjałach w piśmie; skróty instytucji, odpowiedzi, badania i rzymskie
  // numery etapów zostają
  osp(
    'Uczestnicy: Anna Sadowska, Marek Kot, Jan Tomczak.\nUstalenia:\n1. Harmonogram odbioru do 5 dni roboczych (odp. AS).\n2. Raport z testów (odp. MK, JT).',
    ['Anna Sadowska', 'Marek Kot', 'Jan Tomczak', '(odp. AS)', 'MK, JT'],
    ['Harmonogram odbioru', '(odp. '],
  );
  osp(
    'Notatkę opracowano w Wydziale Kadr.\nSporządziła: A.Ł.',
    ['A.Ł.'],
    ['Sporządziła:', 'Wydziale Kadr'],
  );
  neg(
    'Ustalenia:\n1. Zgłoszenie do ZUS (odp. ZUS).\n2. Konta w systemie (odp. IT).\n3. Szkolenie (odp. BHP, etap II).',
    ['(odp. ZUS)', '(odp. IT)', '(odp. BHP, etap II)'],
  );
  neg('Audyt bezpieczeństwa (wyk. NASK), dane (opr. GUS). Etap (odp. IV).', [
    '(wyk. NASK)',
    '(opr. GUS)',
    '(odp. IV)',
  ]);
  neg(
    'Pytanie 3: Czy Zamawiający dopuszcza dostawę w dwóch partiach? Odp. TAK.\nPytanie 4: Czy wymagane jest wadium? Odp.: NIE\nAnkieta, pyt. 7 (odp. TAK).',
    ['Odp. TAK.', 'Odp.: NIE', '(odp. TAK)'],
  );
  neg('Wyk. EKG.\nBadania wyk.: CRP, OB\nW dniu przyjęcia wyk. RTG, USG.', [
    'Wyk. EKG.',
    'wyk.: CRP, OB',
    'wyk. RTG, USG.',
  ]);
  neg('Źródło: opr. PWN. Wykonał: ZDM. Sprawdził: NOK. Zatwierdził: DG. Kontrola (odp. MF).', [
    'opr. PWN',
    'Wykonał: ZDM',
    'Sprawdził: NOK',
    'Zatwierdził: DG',
    '(odp. MF)',
  ]);
  neg('Sporządził: AS', ['Sporządził: AS']);
  // tytuł urzędu w formie zależnej po „Panem/Panu” i nazwa procedury „Niebieska Karta” to nie osoby
  neg('Zgodnie z ustaleniami z Panem Ministrem termin nie może zostać przesunięty.', [
    'Panem Ministrem termin',
  ]);
  // procedura w opisie trybu (bez zdarzenia wobec rodziny) zostaje; wszczęcie wobec rodziny: przypadki danych szczególnych niżej
  neg(
    'Procedura „Niebieskie Karty” jest wszczynana przez Policję, ośrodek pomocy społecznej lub szkołę.',
    ['Procedura „Niebieskie Karty”', 'jest wszczynana przez Policję'],
  );
  neg(
    'Spotkanie z Panem Wojewodą i Panią Dziekan odbyło się w piątek. Dziękuję Panu Dyrektorowi.',
    ['Panem Wojewodą', 'Panią Dziekan', 'Panu Dyrektorowi'],
  );
  oso(
    'Zgodnie z ustaleniami z Panem Ministrem Kowalskim termin zostaje.',
    ['Kowalskim'],
    ['Panem Ministrem'],
  );
  oso('Dziękuję Panu Dyrektorowi Nowakowi za pomoc.', ['Nowakowi'], ['Panu Dyrektorowi']);

  // Firma jednoosobowa z nazwiskiem właściciela (ewaluacja 50 pism, grupa E): nazwa firmy to dana osoby.
  osp(
    'Jadwiga Lis\nprowadząca działalność gospodarczą pod firmą\nLIS-BUD Jadwiga Lis\nwzywa do zapłaty.',
    ['LIS-BUD', 'Jadwiga', 'Lis'],
    ['prowadząca działalność gospodarczą pod firmą', 'wzywa do zapłaty'],
  );
  osp(
    'Antoni Jabłoński, prowadzący działalność pod firmą JABŁOŃS-TRANS Antoni Jabłoński, wzywa.',
    ['JABŁOŃS-TRANS', 'Antoni', 'Jabłoński'],
    ['prowadzący działalność pod firmą', 'wzywa'],
  );
  osp(
    'Odbiorca: ZIELIŃS-BUD Monika Zielińska, ul. w załączeniu.',
    ['ZIELIŃS-BUD', 'Monika', 'Zielińska'],
    ['Odbiorca:'],
  );
  osp(
    'Umowa z Jadwigą Lis prowadzącą działalność pod firmą LIS-BUD Jadwiga Lis. Za opóźnienie LIS-BUD zapłaci karę.',
    ['LIS-BUD', 'Jadwigą', 'Lis'],
    ['Za opóźnienie', 'zapłaci karę'],
  );
  osp(
    'Firma: EKO-TRANS Jan Kowalski (osoba kontaktowa) odpowie na pismo.',
    ['Jan', 'Kowalski'],
    ['Firma: EKO-TRANS', 'osoba kontaktowa'],
  );
  neg('Serwis AGD-SERWIS i spółka NOWAK-BUD Sp. z o.o. oraz norma PN-EN zostają.', [
    'AGD-SERWIS',
    'NOWAK-BUD Sp. z o.o.',
    'PN-EN',
  ]);

  // data po rzeczowniku „urodzenie” z dopełniaczem dziecka, z osobą i numerem pomiędzy
  str(
    'Urlop w związku z urodzeniem syna, Marka Nowaka (PESEL 26261702538), w dniu 17 czerwca 2026 r.',
    ['17 czerwca 2026', '26261702538'],
    ['urodzeniem syna'],
  );
  neg(
    'Zasiłek z tytułu urodzenia dziecka wypłacony w dniu 5 maja 2026 r., wypłata do dnia 31.12.2026.',
    ['5 maja 2026', '31.12.2026'],
  );
  neg(
    'Zgłoszenie urodzenia dziecka nastąpiło w dniu 10.06.2026 r., a po urodzeniu córki szczepienie wykonano dnia 3.05.2026 r.',
    ['10.06.2026', '3.05.2026'],
  );

  // imię i nazwisko-homograf po rzeczowniku zbiorowym małą literą (ewaluacja 50 pism, grupa G6)
  osp(
    'Testy obciążeniowe wykonał zespół Joanny Sikory.',
    ['Joanny', 'Sikory'],
    ['Testy obciążeniowe wykonał zespół'],
  );
  osp(
    'Mecz wygrała drużyna Piotra Wilka, a raport przygotował zespół Anny Lis.',
    ['Piotra', 'Wilka', 'Anny', 'Lis'],
    ['Mecz wygrała drużyna', 'raport przygotował zespół'],
  );
  neg('Koncert dał Chór Jana Lisa, a Fundacja Joanny Sikory wsparła festiwal.', [
    'Chór Jana Lisa',
    'Fundacja Joanny Sikory',
  ]);
  neg('Msza w kościele Najświętszej Marii Panny, a chór Stanisława Moniuszki zaśpiewał.', [
    'Najświętszej Marii Panny',
    'chór Stanisława Moniuszki',
  ]);
  osp(
    'Notatka. Zespół Adama Kota wykonał audyt, a wezwano Marię Pannę na rozprawę.',
    ['Adama', 'Kota', 'Marię', 'Pannę'],
    ['Notatka. Zespół', 'wezwano', 'na rozprawę'],
  );
  osp(
    'Pracę wykonał zespół Ewy Zimy, a projekt prowadzi drużyna Anny Nowak-Lis.',
    ['Ewy', 'Zimy', 'Anny', 'Nowak-Lis'],
    ['Pracę wykonał zespół', 'projekt prowadzi drużyna'],
  );
  osp(
    'W kościele Maria Panna zauważyła sprawcę i wezwała policję.',
    ['Maria', 'Panna'],
    ['W kościele', 'zauważyła sprawcę'],
  );
  neg('Mecz rozegrała drużyna Lecha Poznań, a grała orkiestra Jana Kiepury.', [
    'drużyna Lecha Poznań',
    'orkiestra Jana Kiepury',
  ]);

  // numery rejestrów zawodowych i urzędowych z kotwicą (ewaluacja 50 pism, grupa G1)
  str('Agnieszka Kamińska\nradca prawny, GD-8638', ['GD-8638'], ['radca prawny']);
  str(
    'Powódka reprezentowana przez radczynię prawną Jadwigę Wysocką (GD-8776).',
    ['GD-8776'],
    ['reprezentowana przez radczynię prawną'],
  );
  str(
    'Zaświadczenie wystawił lekarz Jakub Kamiński (PWZ 9488577).',
    ['9488577'],
    ['Zaświadczenie wystawił lekarz', 'PWZ'],
  );
  str(
    'lek. Anna Lis\nspecjalista chorób wewnętrznych\nPWZ 3757956',
    ['3757956'],
    ['specjalista chorób wewnętrznych', 'PWZ'],
  );
  str(
    'Legitymująca się kartą pobytu nr RP6295053, zamieszkała w Warszawie.',
    ['RP6295053'],
    ['kartą pobytu nr'],
  );
  str(
    'Małżeństwo zawarte w Urzędzie Stanu Cywilnego w Warszawie, akt małżeństwa nr 1040/2011.',
    ['1040/2011'],
    ['akt małżeństwa nr'],
  );
  neg('Sygn. akt I C 1040/2011 oraz Dz.U. 2011 nr 1040 poz. 5.', ['Dz.U. 2011 nr 1040 poz. 5']);
  neg('Kod produktu WA-1234 w magazynie. Lekarz ma numer PWZ, który podaje na recepcie.', [
    'Kod produktu WA-1234',
    'numer PWZ, który',
  ]);
  neg(
    'Karta pobytu jest ważna 3 lata, a akt notarialny Rep. A nr 1234/2020 sporządzono w Krakowie.',
    ['Karta pobytu jest ważna 3 lata', 'Rep. A nr 1234/2020'],
  );
  neg(
    'Adwokat przedstawił fakturę FV/1234, a radca prawny złożył deklarację JPK-12 i powołał się na PKD-2007.',
    ['fakturę FV/1234', 'deklarację JPK-12', 'PKD-2007'],
  );
  neg('Zgodnie z aktem zgonu ojca udział 1/2 przypada córce.', ['udział 1/2']);
  str(
    'AKT URODZENIA NR 123/2020, Karta Pobytu RP1234567',
    ['123/2020', 'RP1234567'],
    ['AKT URODZENIA NR', 'Karta Pobytu'],
  );
  neg(
    'Izba wydała PWZ 12345 lekarzom, a wynagrodzenia lekarzy, 1340517 zł, rosną. Adwokat, KR-2020 to numer sprawy, akty urodzenia 2019/2020 omówiono.',
    ['PWZ 12345 lekarzom', '1340517', 'KR-2020', '2019/2020'],
  );

  // dane o zdrowiu z kotwicą (ewaluacja 50 pism, grupa G9)
  str(
    'Rozpoznanie:\nF32.1 epizod depresyjny umiarkowany\nJ45.0 astma oskrzelowa\nZalecenia przy wypisie:\nsertralina 50 mg\nsalbutamol doraźnie\nkontrola w poradni za 4 tygodnie',
    ['F32.1', 'epizod depresyjny', 'J45.0', 'astma oskrzelowa', 'sertralina', 'salbutamol'],
    ['Rozpoznanie:', 'Zalecenia przy wypisie:', 'kontrola w poradni za 4 tygodnie'],
  );
  str(
    'Pacjent z rozpoznaniem K50.0, przyjmuje mesalazynę 1 g dziennie.',
    ['K50.0', 'mesalazynę 1 g'],
    ['Pacjent z rozpoznaniem', 'przyjmuje'],
  );
  str(
    'Zgodnie z zaświadczeniem lekarskim po porodzie przez cesarskie cięcie przeciwwskazane jest dźwiganie ciężarów do końca roku.',
    ['cesarskie cięcie', 'dźwiganie ciężarów'],
    ['Zgodnie z zaświadczeniem lekarskim', 'przeciwwskazane jest', 'do końca roku'],
  );
  str(
    'Od dwóch lat pozwany nadużywa alkoholu. W wyniku zdarzenia doznałem stłuczenia klatki piersiowej.',
    ['nadużywa alkoholu', 'stłuczenia klatki piersiowej'],
    ['Od dwóch lat pozwany', 'W wyniku zdarzenia doznałem'],
  );
  str(
    'Potrzeba wynika z rozpoznania cukrzycy typu 1 i leczenia epizodu depresyjnego, potwierdzonego zaświadczeniem lekarza.',
    ['cukrzycy typu 1', 'epizodu depresyjnego'],
    ['Potrzeba wynika z rozpoznania', 'potwierdzonego zaświadczeniem lekarza'],
  );
  neg(
    'Spotkanie w sali I10. Dane o zdrowiu pacjenta przetwarza szpital zgodnie z art. 9 RODO. Podpisał lek. med. dyżurny.',
    ['sali I10', 'Dane o zdrowiu pacjenta przetwarza szpital', 'lek. med. dyżurny'],
  );
  neg(
    'Program profilaktyki cukrzycy realizuje gmina, a apteka sprzedaje paracetamol 500 mg za 9,99 zł.',
    ['profilaktyki cukrzycy', 'paracetamol 500 mg'],
  );
  neg(
    'Zerwanie umowy i złamanie przepisów nie są urazem. Brak przeciwwskazań do pracy. Centrum Leczenia Stwardnienia Rozsianego przyjmuje.',
    [
      'Zerwanie umowy',
      'złamanie przepisów',
      'Brak przeciwwskazań do pracy',
      'Centrum Leczenia Stwardnienia Rozsianego',
    ],
  );
  neg(
    'Rozpoznanie sprawy nastąpi na posiedzeniu, a osoba uzależniona od alkoholu nie może prowadzić pojazdu.',
    ['Rozpoznanie sprawy', 'osoba uzależniona od alkoholu'],
  );

  // Grupa G ewaluacji: adres siedziby instytucji w nagłówku pisma zostaje, adres osoby pod nim nie.
  neg('Urząd Miasta Łodzi\nWydział Finansowy\nul. Piotrkowska 104\n90-926 Łódź', [
    'ul. Piotrkowska 104',
    '90-926 Łódź',
  ]);
  neg(
    'W sprawach awarii proszę o kontakt z administratorem (Spółdzielnia Mieszkaniowa „Przyszłość”, ul. Wspólna 1).',
    ['ul. Wspólna 1'],
  );
  str(
    'Dział Kadr i Płac\nul. Moniuszki 3\n00-009 Warszawa\nPani\nJoanna Zawadzka\nul. Krótka 115A lok. 9\n03-283 Warszawa',
    ['Joanna Zawadzka', 'ul. Krótka 115A lok. 9', '03-283'],
    ['ul. Moniuszki 3', '00-009'],
  );
  str(
    'Zakład Usług Remontowych Jan Kowalski\nul. Polna 5\n00-001 Warszawa',
    ['Jan Kowalski', 'ul. Polna 5', '00-001'],
    ['Zakład Usług Remontowych'],
  );
  // Grupa G7: strażnik siedziby w oknie przed adresem i nagłówek po adresie poprzedniego bloku.
  str(
    'Dział Kadr\nul. Polna 1\n00-001 Warszawa\nDział Płac\nul. Polna 2\nW. Nowak\nPrzychodnia Rodzinna\nul. Lipowa 7',
    ['Nowak', 'ul. Lipowa 7'],
    ['ul. Polna 1', '00-001 Warszawa', 'ul. Polna 2'],
  );
  str(
    `${'Lista placówek przyjmujących wnioski w tym roku; '.repeat(6)}Urząd Gminy, ul. Lipowa 9, 05-500 Piaseczno; Jan Kowalski, ul. Polna 3, 05-500 Piaseczno.`,
    ['Jan Kowalski', 'ul. Polna 3'],
    ['ul. Lipowa 9'],
  );
  // Grupa G7 (regresja): firma jednoosobowa ze słabym członem i osoba nad nagłówkiem działu to adres osoby.
  str(
    'Szkoła Jazdy KOWALSKI\nul. Lipowa 8\n20-001 Lublin',
    ['ul. Lipowa 8', '20-001'],
    ['Szkoła Jazdy'],
  );
  str(
    'Przychodnia Weterynaryjna Wilk, ul. Lipowa 8, 20-001 Lublin',
    ['ul. Lipowa 8', '20-001'],
    ['Przychodnia Weterynaryjna'],
  );
  str(
    'Żłobek Domowy Ewy\nul. Lipowa 8\n20-001 Lublin',
    ['ul. Lipowa 8', '20-001'],
    ['Żłobek Domowy'],
  );
  str(
    'Dla:\nMarianna Zięba-Kot\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin',
    ['ul. Lipowa 8', '20-001'],
    ['Wydział Komunikacji'],
  );
  neg('Przedszkole Miejskie nr 3 w Turku\nul. Lipowa 8\n62-700 Turek', [
    'ul. Lipowa 8',
    '62-700 Turek',
  ]);
  neg('Szkoła Podstawowa nr 5 im. Marii Konopnickiej, ul. Lipowa 8, 20-001 Lublin', [
    'ul. Lipowa 8',
    '20-001 Lublin',
  ]);
  neg('Prezydent Miasta\nWydział Komunikacji\nul. Lipowa 8\n20-001 Lublin', [
    'ul. Lipowa 8',
    '20-001 Lublin',
  ]);
  neg('Urząd Skarbowy Warszawa-Targówek\nul. Lipowa 8\n20-001 Lublin', [
    'ul. Lipowa 8',
    '20-001 Lublin',
  ]);
  neg('SZKOŁA PODSTAWOWA NR 5\nul. Lipowa 8\n20-001 Lublin', ['ul. Lipowa 8', '20-001 Lublin']);
  // Grupa G9 (regresja): kotwica zdrowia w zdaniu bez konkretnej osoby, lek jako przykład, definicja.
  neg('Kod choroby J18.9 oznacza zapalenie płuc, nieokreślone.', ['J18.9', 'zapalenie płuc']);
  neg('Kod choroby: E11 - cukrzyca typu 2 (opis w słowniku ICD-10).', ['E11', 'cukrzyca typu 2']);
  neg('Kod choroby E11 dotyczy cukrzycy typu 2; w 2025 r. zgłoszono 1,2 mln porad.', [
    'E11',
    'cukrzycy typu 2',
  ]);
  neg('Osoba, która choruje na cukrzycę, może skorzystać z ulgi.', ['cukrzycę']);
  neg('Każdy pacjent, który choruje na cukrzycę, ma prawo do edukacji.', ['cukrzycę']);
  neg('W razie bólu można przyjąć np. paracetamol 500 mg doraźnie.', ['paracetamol 500 mg']);
  neg('Lekarz zalecił leki przeciwbólowe, np. ibuprofen 200 mg.', ['ibuprofen 200 mg']);
  neg('Lekarz POZ zalecił w 2025 r. 1,2 mln recept na metforminę 500 mg.', ['metforminę 500 mg']);
  neg(
    'Lekarz zalecił, by w przypadku gorączki stosować paracetamol 500 mg (instrukcja w ulotce).',
    ['paracetamol 500 mg'],
  );
  neg('Choroby współistniejące: brak danych. Pacjent wypisany.', ['brak danych']);
  neg('Choroby współistniejące: b.d.', ['b.d.']);
  neg('Rozpoznanie: w rozumieniu art. 5 ustawy cukrzyca jest chorobą przewlekłą.', ['cukrzyca']);
  neg('Rozpoznanie E11 nie jest wymagane do refundacji.', ['E11']);
  neg('Pacjent, który choruje na astmę, może otrzymać refundację leków.', ['astmę']);
  neg('Chory, który cierpi na depresję, ma prawo do zwolnienia.', ['depresję']);
  neg('Statystyka NFZ: rozpoznanie E11 postawiono u 3 mln osób.', ['E11']);
  neg('W Polsce wystawiono 3 mln recept na sertralinę 50 mg.', ['sertralinę 50 mg']);
  neg('Leki takie jak metformina 500 mg obniżają poziom cukru.', ['metformina 500 mg']);
  str(
    'Na konferencji Jan Kowalski omówił rozpoznanie astmy oskrzelowej u dzieci.',
    ['Jan Kowalski'],
    ['astmy oskrzelowej'],
  );
  str('Lekarz zalecił mu sertralinę 50 mg dziennie.', ['sertralinę 50 mg'], ['Lekarz zalecił mu']);
  str(
    'Rozpoznanie: astma oskrzelowa, Jan Kowalski, lat 54',
    ['astma oskrzelowa', 'Jan Kowalski'],
    ['Rozpoznanie:', 'lat 54'],
  );
  // Grupa G1 (regresja): kody wszystkich izb, długa nazwa izby po „na listę”, wpis w drugim wierszu podpisu, myślnik.
  str(
    'Mariusz Kos\nradca prawny, LB-1231\nKancelaria w Białymstoku, adwokat Anna Lis (BK-1234)',
    ['LB-1231', 'BK-1234'],
    ['radca prawny', 'Kancelaria w Białymstoku'],
  );
  str(
    'Radca prawny Jan Nowak, nr wpisu na listę radców prawnych OIRP w Warszawie: WA-1234',
    ['WA-1234'],
    ['nr wpisu na listę radców prawnych OIRP w Warszawie'],
  );
  str(
    'Adwokat Ewa Lis, wpisana na listę adwokatów ORA w Lublinie pod nr LUB/Adw/456, oraz adwokat Anna Nowak, KRK/Adw/2345.',
    ['LUB/Adw/456', 'KRK/Adw/2345'],
    ['wpisana na listę adwokatów ORA w Lublinie pod nr'],
  );
  str('Adwokat Jan Kowalski\nNr wpisu: KR-1234', ['KR-1234'], ['Nr wpisu:']);
  neg(
    'Kancelaria radcy prawnego, KR-2026 - plan pracy na rok. Radca prawny, WA-1234 – aplikacja 2026 r. NR WPISU: WA-4321',
    ['KR-2026', 'WA-1234', 'WA-4321'],
  );
  neg(
    'Radca prawny złożył wniosek o wpis na listę rzeczników patentowych pod nr KR-2020 sprawy. Wpis na listę obecności pod nr LB-12. Adwokat, KRK-2024 - lista spraw.',
    ['KR-2020', 'LB-12', 'KRK-2024'],
  );
  // Grupa G5 (regresja): termin w czasie teraźniejszym/przyszłym i data we wtrąceniu to nie urodzenie; myślnik po etykiecie.
  neg(
    'Po urodzeniu dziecka, w dniu 1 września 2026 r., wejdą w życie nowe przepisy. Po urodzeniu dziecka, dnia 15 stycznia 2027 r. upływa termin na zgłoszenie.',
    ['1 września 2026', '15 stycznia 2027'],
  );
  neg(
    'Po urodzeniu dziecka w dniu 3 marca 2026 r. przysługuje zasiłek, a po urodzeniu córki w dniu 4.04.2026 r. kończy się okres ochronny.',
    ['3 marca 2026', '4.04.2026'],
  );
  str(
    'W związku z urodzeniem dziecka w dniu 3 marca 2026 r. pracownica złożyła wniosek o urlop.',
    ['3 marca 2026'],
    ['pracownica złożyła wniosek'],
  );
  str(
    'Data urodzenia – 05.06.2018\nData urodzenia dziecka — 07.08.2019',
    ['05.06.2018', '07.08.2019'],
    ['Data urodzenia dziecka'],
  );
  str(
    'Wnoszę o zasiłek z tytułu urodzenia syna, w dniu 5.06.2026 r., w Szpitalu Wojewódzkim. W związku z urodzeniem córki w dniu 3 marca 2026 r. przysługuje mi zasiłek.',
    ['5.06.2026', '3 marca 2026'],
    ['Szpitalu Wojewódzkim', 'przysługuje mi zasiłek'],
  );
  // Grupa G4 (regresja): po „PESEL nr” 10 albo 12 cyfr to numer sprawy w rejestrze; „Nr PESEL:” i pełne 11 cyfr dalej pod maską.
  neg(
    'Wniosek dotyczący PESEL nr 2024000123 rozpatrzono. Pismo ws. PESEL nr 2024000124 przekazano. Korekta PESEL nr 1000234567 z dnia 3.11.2026.',
    ['2024000123', '2024000124', '1000234567'],
  );
  str(
    'Nr PESEL: 8909150266, PESEL nr 44051401359',
    ['8909150266', '44051401359'],
    ['Nr PESEL:', 'PESEL nr'],
  );

  // Grupa G9 (dane o zdrowiu, częste zapisy): etykieta ICD-10, rozpoznania w wierszach karty osoby,
  // lek spoza słownika z dawką po czasowniku, dopełnienie „choruje na”, operacja, ciąża, pobyt
  // w szpitalu psychiatrycznym, plik z końcami wierszy Windows. Ujemne: podmiot ogólny, ulotka,
  // „przyjmuje leki” bez dawki, nawóz w gramach, protokół serwisowy z „Rozpoznanie:”.
  str(
    'ICD10: F32.1\nICD-10: I10\nRozpoznanie: ICD10 K21.0',
    ['F32.1', 'I10', 'K21.0'],
    ['ICD10:', 'ICD-10:', 'Rozpoznanie:'],
  );
  str('Pracownik leczony z powodu S82.6.', ['S82.6'], ['Pracownik leczony z powodu']);
  str(
    'Pacjent: Jan Nowak\nRozpoznanie:\nNiewydolność serca\nMigotanie przedsionków\nPacjent wypisany do domu',
    ['Jan Nowak', 'Niewydolność serca', 'Migotanie przedsionków'],
    ['Rozpoznanie:', 'Pacjent wypisany do domu'],
  );
  str(
    'PESEL: 44051401359\nRozpoznanie:\nPrzewlekła obturacyjna choroba płuc',
    ['44051401359', 'Przewlekła obturacyjna choroba płuc'],
    ['Rozpoznanie:'],
  );
  str(
    'Pracownik choruje na nadciśnienie, przyjmuje Augmentin 875 mg. Przyjmuje Lorafen 1 mg na noc.',
    ['nadciśnienie', 'Augmentin 875 mg', 'Lorafen 1 mg na noc'],
    ['Pracownik choruje na', 'przyjmuje', 'Przyjmuje'],
  );
  str(
    'Zalecono syrop Mucosolvan 5 ml 3x dziennie.\nZalecenia:\nLetrox 75 µg rano na czczo',
    ['Mucosolvan 5 ml 3x dziennie', 'Letrox 75 µg rano na czczo'],
    ['Zalecono', 'Zalecenia:'],
  );
  str(
    'Pacjent: Jan Nowak\r\nZalecenia przy wypisie:\r\nmesalazyna 1 g\r\ninsulina aspart\r\nperyndopryl 5 mg\r\nkontrola w poradni za 4 tygodnie',
    ['Jan Nowak', 'mesalazyna 1 g', 'insulina aspart', 'peryndopryl 5 mg'],
    ['Zalecenia przy wypisie:', 'kontrola w poradni za 4 tygodnie'],
  );
  str(
    'Syn wnioskodawcy choruje na autyzm. Ubezpieczony choruje na przewlekłą obturacyjną chorobę płuc.',
    ['autyzm', 'przewlekłą obturacyjną chorobę płuc'],
    ['Syn wnioskodawcy choruje na', 'Ubezpieczony choruje na'],
  );
  str(
    'Pracownik przeszedł operację kręgosłupa w marcu. Pracownik przebywał w szpitalu psychiatrycznym. Pani Nowak jest w 5. miesiącu ciąży.',
    ['operację kręgosłupa', 'szpitalu psychiatrycznym', '5. miesiącu ciąży'],
    ['w marcu', 'Pracownik przebywał w', 'jest'],
  );
  neg(
    'Pacjenci, którzy chorują na astmę, mogą otrzymać refundację. Kto choruje na grypę, powinien zostać w domu.',
    ['astmę', 'grypę'],
  );
  neg(
    'Ulotka: Augmentin 875 mg, tabletki powlekane. Dorośli: przyjmuje się 500 mg dwa razy dziennie.',
    ['Augmentin 875 mg', '500 mg dwa razy dziennie'],
  );
  neg('Pacjent przyjmuje leki w obecności pielęgniarki. Zalecono nawóz 30 g na metr kwadratowy.', [
    'przyjmuje leki',
    'nawóz 30 g',
  ]);
  neg(
    'Jeżeli pracownica jest w ciąży, pracodawca nie może jej zwolnić. Pielęgniarka pracuje w szpitalu psychiatrycznym.',
    ['w ciąży', 'szpitalu psychiatrycznym'],
  );
  neg(
    'Protokół serwisowy\nImię i nazwisko klienta: Adam Lis\nRozpoznanie:\nUszkodzenie łożyska\nZużycie paska',
    ['Uszkodzenie łożyska', 'Zużycie paska'],
  );
  neg(
    'Program lekowy B.29 (ICD-10: G35) finansuje NFZ. Pociąg opóźniony z powodu S12 awarii. Firma przeszła operację restrukturyzacji.',
    ['G35', 'S12', 'operację restrukturyzacji'],
  );
  neg(
    'Wiele osób choruje na cukrzycę. Co trzeci Polak choruje na nadciśnienie. Większość pacjentów przyjmuje Xyzanol 5 mg rano.',
    ['cukrzycę', 'nadciśnienie', 'Xyzanol 5 mg rano'],
  );

  // Grupa G6 (homograf w dopełniaczu): forma imienia będąca słowem („Marka”, „Ani”) z nazwiskiem-homografem
  // po zamaskowanej osobie i spójniku, po przyimku z dopełniaczem i po nazwie pisma; oboczność ą→ę.
  osp(
    'Odpis aktu małżeństwa Marty Sowy i Marka Sowy, zawartego w Krakowie.',
    ['Marty Sowy', 'Marka Sowy'],
    ['Odpis aktu małżeństwa', 'zawartego w Krakowie'],
  );
  osp(
    'Pismo od Marka Sowy z 3 marca. Pozew Marka Gołębia wpłynął.',
    ['Marka Sowy', 'Marka Gołębia'],
    ['Pismo od', 'z 3 marca', 'Pozew', 'wpłynął'],
  );
  neg(
    'Pismo od Marka do piątku. Gniazdo sowy i lisa w lesie. Msza w kościele pw. Najświętszej Maryi Panny.',
    ['Marka do piątku', 'sowy i lisa', 'Najświętszej Maryi Panny'],
  );

  // Grupa G2 (telefon pod numerem): stacjonarny 2-3-2-2 po „W razie pytań” i po osobie z „Pan/Pani”
  // przed „dostępny/osiągalna”; „Pani sprawa”, „Akta Pana …” i „w razie pytań” o sprawie zostają.
  str(
    'W razie pytań pod numerem 22 123 45 67. Pan Nowak dostępny jest pod numerem 61 262 16 30.',
    ['22 123 45 67', 'Nowak', '61 262 16 30'],
    ['W razie pytań', 'dostępny jest pod numerem'],
  );
  neg(
    'Pani sprawa dostępna jest pod numerem 12 345 67 89. W razie pytań dotyczących sprawy prowadzonej pod numerem 22 379 56 66 proszę pisać.',
    ['12 345 67 89', '22 379 56 66'],
  );

  // Grupa G7 (spójność): miasto przed ulicą siedziby, miejscowość między ulicą a kodem i lokal słownie.
  neg(
    'Urząd Miasta Łodzi, ul. Piotrkowska 104, 90-926 Łódź. Sąd Okręgowy w Poznaniu, ul. Hejmowskiego 2. Starostwo Powiatowe Turek, ul. Kaliska 59.',
    [
      'Łodzi',
      'ul. Piotrkowska 104',
      '90-926 Łódź',
      'Poznaniu',
      'ul. Hejmowskiego 2',
      'Turek',
      'ul. Kaliska 59',
    ],
  );
  neg('Instytut Badawczy Leśnictwa, ul. Braci Leśnej 3, Sękocin Stary, 05-090 Raszyn.', [
    'ul. Braci Leśnej 3',
    'Sękocin Stary',
    '05-090 Raszyn',
  ]);
  str(
    'Spółdzielnia Mieszkaniowa Lipa\nul. Polna 3 mieszkania 14',
    ['ul. Polna 3', 'mieszkania 14'],
    ['Spółdzielnia Mieszkaniowa Lipa'],
  );
  str(
    'Zamieszkały: ul. Polna 3 mieszkania 14, Turek. Lokal w Poznaniu, ul. Długa 5.',
    ['ul. Polna 3', 'mieszkania 14', 'Turek', 'Poznaniu', 'ul. Długa 5'],
    ['Zamieszkały:', 'Lokal w'],
  );
  str(
    'Urząd Gminy, ul. Polna 3, Nowak Kowalski, 05-090 Raszyn',
    ['Nowak Kowalski', '05-090', 'Raszyn'],
    ['Urząd Gminy, ul. Polna 3'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // OSOBA POTWIERDZONA W PIŚMIE — dalsze wzmianki: samo nazwisko w odmianie, samo imię i zdrobnienie,
  // inicjały, login (seria 2, klasa 1). Negatywy: imię bez osoby w piśmie, patron, homograf.
  // ──────────────────────────────────────────────────────────────────────────
  oso(
    'Głos zabrała radna Elżbieta Sowa. Radny Kmieć poparł wniosek radnej Sowy.',
    ['Elżbieta', 'Sowa', 'Sowy'],
    ['Głos zabrała radna', 'poparł wniosek radnej'],
  );
  oso(
    '- Jakub Wrona, syn\n- Aleksandra Wrona, córka\nKuba odrabia lekcje, a Ola recytowała wiersz o tym, jak wrona zgubiła ser.',
    ['Jakub', 'Aleksandra', 'Wrona,', 'Kuba', 'Ola'],
    ['jak wrona zgubiła ser'],
  );
  oso(
    'Szanowny Panie Henryku,\nodpowiadam na pismo w sprawie lokalu.\nHenryk Baran',
    ['Henryku', 'Henryk', 'Baran'],
    ['odpowiadam na pismo'],
  );
  oso(
    'Obecni: Patrycja Lorenc, Marcin Lorenc.\n1. P.L. złoży wniosek.\n2. M.L. potwierdzi przelew.',
    ['Patrycja', 'Marcin', 'Lorenc', 'P.L.', 'M.L.'],
    ['złoży wniosek', 'potwierdzi przelew'],
  );
  oso(
    'Zgłaszający: amazur (Agnieszka Mazur)\nKomentarz 08:20, amazur: dalej nie działa.',
    ['amazur', 'Agnieszka', 'Mazur'],
    ['dalej nie działa'],
  );
  neg('Jan przyszedł do urzędu. Wniosek złożył Jan.', ['Jan przyszedł', 'złożył Jan']);
  oso(
    'Wnioskodawczyni Maria Nowak. Szkoła Podstawowa im. Marii Konopnickiej.',
    ['Maria', 'Nowak'],
    ['im. Marii Konopnickiej'],
  );
  oso(
    'Radny Tomasz Wróbel zgłosił wniosek. Wróbel na dachu ćwierkał.',
    ['Tomasz', 'Wróbel zgłosił'],
    ['Wróbel na dachu'],
  );
  // poprawki po weryfikacji: miejsce, skrót, święty, nazwa rzeczy i słowo zostają, celownik -owi znika
  oso(
    'Pan Marek Włoch złożył wniosek. Wyjazd do Włoch, potem urlop na Mazurach. Decyzję doręczono Włochowi.',
    ['Marek', 'Włoch złożył', 'Włochowi'],
    ['Wyjazd do Włoch', 'urlop na Mazurach'],
  );
  oso(
    'Pan Jan Rak złożył wniosek. Mecz w Rakowie. Rozmawiano z Rakiem.',
    ['Jan', 'Rak złożył', 'Rakiem'],
    ['Mecz w Rakowie'],
  );
  oso(
    'Pan Michał Zieliński złożył wniosek do Ministerstwa Zdrowia (MZ). Projekt zatwierdzony przez MZ.',
    ['Michał', 'Zieliński'],
    ['Ministerstwa Zdrowia (MZ)', 'przez MZ'],
  );
  oso(
    'Pan Paweł Wiśniewski należy do parafii św. Piotra i Pawła. Paweł przyszedł.',
    ['Paweł Wiśniewski', 'Paweł przyszedł'],
    ['św. Piotra i Pawła'],
  );
  oso(
    'Pani Barbara Nowak pracuje w kopalni. Kopalnia Barbara zatrudnia 500 osób. Rondo Trzeciego Maja.',
    ['Barbara Nowak'],
    ['Kopalnia Barbara', 'Rondo Trzeciego Maja'],
  );
  oso(
    'Pacjentka Ewa Rak, lat 45.\nWywiad: matka – Rak jajnika. Zima była ciężka.',
    ['Ewa', 'Rak, lat'],
    ['matka – Rak jajnika', 'Zima była'],
  );
  oso(
    'Celina Mazurek :) dzwonię w celu umówienia wizyty, pozdrawiam celina',
    ['Celina Mazurek', 'pozdrawiam celina'],
    ['w celu umówienia'],
  );
  // formy, które nie mogą być osobą z pisma: przymiotnik na -skie, odmiana nazwiska kobiety na
  // spółgłoskę, przymiotnik przed rzeczownikiem, miasto po przyimku, symbol działu
  oso(
    'Pan Piotr Pomorski złożył wniosek. Pojezierze Pomorskie jest piękne. Decyzję doręczono Pomorskiemu.',
    ['Piotr', 'Pomorski złożył', 'Pomorskiemu'],
    ['Pojezierze Pomorskie'],
  );
  oso(
    'Pani Maria Lis złożyła wniosek. Przedszkole „Pod Lisem” zaprasza. Pani Lis przyszła.',
    ['Maria', 'Lis złożyła', 'Lis przyszła'],
    ['„Pod Lisem”'],
  );
  oso(
    'Pan Jan Wolny złożył wniosek. Wolny dostęp do informacji jest prawem. Wolny przyszedł wczoraj.',
    ['Jan', 'Wolny złożył', 'Wolny przyszedł'],
    ['Wolny dostęp'],
  );
  oso(
    'Pan Adam Kalisz złożył wniosek. Pociąg do Kalisza odjechał. Rozmowa z Kaliszem trwała godzinę.',
    ['Adam', 'Kalisz złożył', 'Kaliszem'],
    ['do Kalisza'],
  );
  oso(
    'Pan Tomasz Zieliński złożył wniosek. Dział TZ przekazał akta. Pismo przygotował TZ w dniu 5 maja.',
    ['Tomasz', 'Zieliński', 'przygotował TZ'],
    ['Dział TZ'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // ZWROT DO OSOBY I PODPIS (seria 2, klasa 2): wołacz po „Panie”, powitaniu, przecinku i na początku
  // wiersza, „p. Marek”, Mr/Ms/Frau/Dr, podpis pod formułą pożegnalną. Role, Bóg i formuły zostają.
  // ──────────────────────────────────────────────────────────────────────────
  oso(
    'Panie Marku,\nprzesyłam protokół. Witam Zbyszku, Cześć Ewo! Tak, Kasiu, wiem.',
    ['Marku', 'Zbyszku', 'Ewo', 'Kasiu'],
    ['przesyłam protokół', 'Witam', 'Cześć', 'Tak,'],
  );
  oso(
    'Jutro przyjdzie hydraulik p. Marek, numer do niego podam.',
    ['Marek'],
    ['hydraulik p.', 'numer do niego'],
  );
  oso(
    'Dear Mr Brandt, Ms Sabine Krüger will call. Frau Schneider hat geschrieben. Dr Helen Carter, University of Leeds.',
    ['Brandt', 'Sabine Krüger', 'Schneider', 'Helen Carter'],
    ['Dear Mr', 'will call', 'University of Leeds'],
  );
  oso(
    'Z poważaniem\nKowalski\n\nPozdrawiam, Kuba\n\nBest regards,\nOliver Hastings',
    ['Kowalski', 'Kuba', 'Oliver Hastings'],
    ['Z poważaniem', 'Pozdrawiam,', 'Best regards'],
  );
  neg(
    'Panie Prezesie, Panie Sędzio, Panie Boże! Szanowni Państwo, Dziękuję, Anna przyjdzie jutro.',
    ['Panie Prezesie', 'Panie Sędzio', 'Panie Boże', 'Szanowni Państwo'],
  );
  neg('Z poważaniem\nZarząd Spółki\n\nPozdrawiam\nDział Kadr\n\nKind regards,\nCustomer Service', [
    'Zarząd Spółki',
    'Dział Kadr',
    'Customer Service',
  ]);
  // obcy tytuł przed marką, utworem i rolą; miejscownik miejsc w wyliczeniu równy wołaczowi imienia
  neg(
    'Płyn Mr Proper, catering z Mr Cook, firma Mr Garden sp. z o.o., konkurs Mr Olympia. Czytam Mrs Dalloway i Frau Holle. Herr Ober, Mr Prime Minister.',
    [
      'Mr Proper',
      'Mr Cook',
      'Mr Garden',
      'Mr Olympia',
      'Mrs Dalloway',
      'Frau Holle',
      'Herr Ober',
      'Prime Minister',
    ],
  );
  neg(
    'Wakacje spędziliśmy w Juracie, Helu, Jastarni i Władysławowie. Mieszkała w Krakowie, Kazimierzu i Podgórzu.',
    ['Helu', 'Kazimierzu'],
  );
  // wyliczenie w miejscowniku (męski wołacz równy miejscownikowi), nazwy na -o i pole tabeli: nie zwrot
  neg(
    'Wykład o apostołach: Piotrze, Pawle, Janie, Jakubie. Referat o królach: Mieszku, Henryku, Zygmuncie, Stefanie.',
    ['Pawle', 'Janie', 'Henryku', 'Stefanie'],
  );
  neg(
    'Ulubione gry: Tetris, Mario, Sonic. Filmy: Coco, Kubo, Moana. Autorzy: Coelho, Paulo, Cortázar.\nprodukt,ilosc\nSandro,5',
    ['Mario', 'Kubo', 'Paulo', 'Sandro'],
  );
  // stopień z kropką po Herr/Frau i po powitaniu; wołacz po jednej nazwie miejsca
  oso(
    'Herr Dr. Müller hat angerufen. Sehr geehrte Frau Prof. Dr. Weber, Dear Dr. Smith, W Gdyni, Marku, było zimno.',
    ['Müller', 'Weber', 'Smith', 'Marku'],
    ['Herr Dr.', 'Frau Prof. Dr.', 'Dear Dr.', 'W Gdyni'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // POKREWIEŃSTWO JAKO KOTWICA OSOBY (seria 2, klasa 5): imię i zdrobnienie w każdym przypadku za
  // rzeczownikiem pokrewieństwa lub opieki, bez maski przed nim. Tytuł zakonny, patron i postać
  // sakralna zostają.
  oso(
    'Wczoraj jej syn Kuba przyszedł sam, a córce Oli daliśmy prezent. Mój brat Paweł i moja siostra Ewelina pomagają.',
    ['Kuba', 'Oli', 'Paweł', 'Ewelina'],
    ['jej syn', 'córce', 'Mój brat', 'moja siostra'],
  );
  oso(
    'KLIENT: Żona, Barbara, ale ona nie wie. probowal tez maz, Grzesiek, na lapku.',
    ['Barbara', 'Grzesiek'],
    ['Żona,', 'maz,'],
  );
  oso(
    'Obecne były dzieci Zuzanna (7 lat) i Antoni (4 lata). Zuzia chodzi do szkoły, Antek ma alergię.',
    ['Zuzanna', 'Antoni', 'Zuzia', 'Antek'],
    ['dzieci', '(7 lat)'],
  );
  oso(
    'Zmarły, syn Władysława i Genowefy, zamieszkały w Lublinie. I moved with my husband Paweł and our daughter Zofia.',
    ['Władysława', 'Genowefy', 'Paweł', 'Zofia'],
    ['Zmarły, syn', 'my husband'],
  );
  neg(
    'Syn Marnotrawny wrócił. Kościół pw. Matki Bożej. Pielgrzymka do Ojca Pio. Schronisko Brata Alberta, Towarzystwo im. św. Brata Alberta. Grupa „Babcia Halina”. Jezus, syn Józefa i Maryi, nauczał.',
    ['Marnotrawny', 'Matki Bożej', 'Ojca Pio', 'Brata Alberta', 'Babcia Halina', 'Józefa', 'Maryi'],
  );
  // tytuł zakonny w każdej pozycji zdania, postać z bajki po celowniku, postać historyczna i biblijna
  neg(
    'Kościół pw. Matki Teresy z Kalkuty. Film pt. Ojciec Mateusz. Temat lekcji: Brat Albert i ubodzy. Matka Joanna od Aniołów to film.',
    ['Teresy', 'Mateusz', 'Albert', 'Joanna'],
  );
  neg(
    'Wszystkim dzieciom Mikołaj przyniósł prezenty. Dziadek Mikołaj odwiedził przedszkole. Synowie Marka Aureliusza nie przejęli władzy. Salomon był synem Dawida i Batszeby. Ewangelia mówi o Marii, matce Jakuba.',
    ['Mikołaj przyniósł', 'Dziadek Mikołaj', 'Marka Aureliusza', 'Dawida', 'Batszeby', 'Jakuba'],
  );
  oso(
    'Matka Anna złożyła wniosek. Synowi Mikołajowi przyznano zasiłek. Syn Jakub czytał Ewangelię.',
    ['Anna', 'Mikołajowi', 'Jakub'],
    ['Matka', 'Synowi', 'Ewangelię'],
  );
  // tytuł zakonny małą literą (ortografia), imię papieskie po dwóch imionach; krewny z zaimkiem dzierżawczym
  neg(
    'Jak żyła matka Teresa z Kalkuty? Jak mawiał brat Albert, trzeba być dobrym jak chleb. Matka Jana Pawła II, Emilia, zmarła w 1929 roku.',
    ['Teresa', 'Albert', 'Jana Pawła'],
  );
  oso(
    'Mój brat Albert przyszedł, a moja matka Teresa została w domu.',
    ['Albert', 'Teresa'],
    ['Mój brat', 'moja matka'],
  );
  // przydomek z „z” tylko przy świętym: kraj, instytucja i małe miasto to pochodzenie krewnego
  oso(
    'Brat Piotr z Niemiec przyjechał na pogrzeb. Siostra Ewa z MOPS przyszła na wizytę. Matka Anna z Wadowic złożyła wniosek.',
    ['Piotr', 'Ewa', 'Anna'],
    ['z Niemiec', 'z MOPS', 'Wadowic'],
  );
  // pokrewieństwo jako etykieta z dwukropkiem albo myślnikiem
  oso(
    'Dzieci: Oliwia (8 lat), Filip (5 lat) i Tymon (2 lata). Syn: Piotr, ur. 2015. dzieci – Hania i Kuba',
    ['Oliwia', 'Filip', 'Tymon', 'Piotr', 'Hania', 'Kuba'],
    ['Dzieci:', '(8 lat)', 'Syn:'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // ETYKIETA MÓWCY W CZACIE I TRANSKRYPCJI (seria 2, klasa 9): imię albo imię z inicjałem przed
  // dwukropkiem na początku wiersza eksportu czatu, SMS-ów, wątku komentarzy. Rola mówcy, etykieta
  // pola i nagłówek zostają.
  oso(
    '[08:12] Kasia 🌸: dzwonili ze szpitala\n[08:13] Tomek: co powiedzieli??\n[08:30] Tomek: dzięki. kasia a recepty?',
    ['Kasia', 'Tomek', 'kasia'],
    ['[08:12]', '🌸', 'dzwonili ze szpitala'],
  );
  oso(
    'Konsultant (Marek): dzień dobry\nKlient: witam\nKonsultant (Marek): słucham',
    ['Marek'],
    ['Konsultant', 'Klient'],
  );
  oso(
    'Komentarze:\nRobert Wysocki: widziałem psa 😅\n  ↳ Szymon P.: offtop\n  ↳ Admin Wiesia 🌻: bez wycieczek',
    ['Robert Wysocki', 'Szymon P.', 'Wiesia'],
    ['Komentarze:', 'Admin', 'offtop'],
  );
  neg(
    '[10:01] Konsultant: Dzień dobry\n[10:02] Klient: dzień dobry\n[10:03] Bot: proszę czekać\n[10:04] Mama: kup chleb\n[10:05] InPost: paczka czeka\n[10:06] InPost: odbierz',
    ['Konsultant', 'Klient', 'Bot', 'Mama', 'InPost'],
  );
  neg(
    'Od: Urząd Miasta\nDo: Wydział\nTemat: wniosek\nUwagi: brak\nData: 12.11.2026\nPL: Wniosek\nEN: Application\n10:15 Przerwa: kawa\n11:00 Kraków: przejazd',
    ['Temat', 'Uwagi', 'Przerwa', 'Kraków'],
  );
  // lista „Pole: wartość” z emotikoną, powtórzeniem etykiety albo godziną to nie rozmowa
  neg(
    'Temat: Imieniny w grudniu 🎉\nBarbara: 4 grudnia\nMikołaj: 6 grudnia\nMagazyn A\nHala: zamknięta\nBrama: otwarta\nHala: remont do piątku',
    ['Barbara', 'Mikołaj', 'Hala'],
  );
  neg(
    'Plan wycieczki:\n08:00 Kazimierz: zbiórka przy synagodze\n15:00 Florian: brama i mury obronne\n16:00 Kazimierz Dolny: obiad\n18:00 Kazimierz Dolny: powrót',
    ['Kazimierz', 'Florian', 'Kazimierz Dolny'],
  );

  // ──────────────────────────────────────────────────────────────────────────
  // IMIONA CUDZOZIEMCÓW Z URZĘDÓW (seria 2, klasa 12): ukraińskie, białoruskie i rosyjskie w zapisie
  // polskim i paszportowym, arabskie, indyjskie, polskie spoza dawnego słownika (Oliwier, Eryk) oraz
  // imię i nazwisko wietnamskie rozpoznane po układzie sylab. Słowa pospolite zbieżne z imionami zostają.
  osp(
    'Uczeń przyjechał z Ukrainy, matka Oksana Burek okazała paszport.',
    ['Oksana Burek'],
    ['Ukrainy', 'paszport'],
  );
  osp(
    'Decyzję doręczono Ołeksandrowi Melnykowi, a odpis Svitlanie Bondarenko.',
    ['Ołeksandrowi Melnykowi', 'Svitlanie Bondarenko'],
    ['Decyzję', 'odpis'],
  );
  osp(
    'Wniosek złożyła Fatima Haddad, obywatelka Syrii, a pełnomocnikiem jest Oliwier Zając.',
    ['Fatima Haddad', 'Oliwier Zając'],
    ['Syrii', 'pełnomocnikiem'],
  );
  osp(
    'Małżonek: Tran Thi Hoa. Pełnomocnikiem ustanawiam Do Minh Tuan.',
    ['Tran Thi Hoa', 'Do Minh Tuan'],
    ['Małżonek:', 'Pełnomocnikiem'],
  );
  neg(
    'Na tarasie lokalu nie wolno palić. Omar Jumbo kosztuje 120 zł. Pielgrzymka do Fatimy wyrusza w maju.',
    ['tarasie', 'Omar', 'Fatimy'],
  );
  neg(
    'Delegacja odwiedziła Ho Chi Minh i Zatokę Ha Long. Do Hanoi lecieliśmy przez Dubaj. Chór zaśpiewał Salve Regina.',
    ['Ho Chi Minh', 'Ha Long', 'Do Hanoi', 'Salve Regina'],
  );

  // ─────────────────────────────────────────────
  // ZDARZENIE ZDROWOTNE PRZY OSOBIE (seria 2, klasa 3): zwolnienie lekarskie z okresem, orzeczenie
  // o stopniu niepełnosprawności, leczenie z rodzajem, pobyt i zabieg, ciąża z tygodniem. Ujemne:
  // przepis i pouczenie, nazwa zespołu orzekającego, terapeuta prowadzący terapię, zwolnienie z pracy.
  str(
    'Pani Ewa Lis ma zwolnienie lekarskie do 27.11. Syn wnioskodawczyni ma orzeczenie o umiarkowanym stopniu niepełnosprawności.',
    ['zwolnienie lekarskie do 27.11', 'orzeczenie o umiarkowanym stopniu niepełnosprawności'],
    ['Pani', 'Syn wnioskodawczyni ma'],
  );
  str(
    'Ojciec dziecka jest uzależniony od amfetaminy i przerwał terapię uzależnień. Matka od lat leczy się w poradni zdrowia psychicznego.',
    ['uzależniony od amfetaminy', 'terapię uzależnień', 'leczy się w poradni zdrowia psychicznego'],
    ['Ojciec dziecka jest', 'i przerwał', 'Matka od lat'],
  );
  str(
    'Do końca miesiąca przebywam w sanatorium po operacji kręgosłupa. U pani Ewy Kos trwa 30. tydzień ciąży.',
    ['sanatorium po operacji kręgosłupa', '30. tydzień ciąży'],
    ['Do końca miesiąca przebywam', 'trwa'],
  );
  neg(
    'Zwolnienia lekarskie należy dostarczyć w ciągu 7 dni. Zgodnie z art. 92 Kodeksu pracy za czas zwolnienia lekarskiego pracownik zachowuje prawo do wynagrodzenia.',
    ['Zwolnienia lekarskie należy dostarczyć', 'za czas zwolnienia lekarskiego'],
  );
  neg(
    'Powiatowy Zespół do Spraw Orzekania o Niepełnosprawności wydaje orzeczenia. Pani Ewa Lis, logopeda, prowadzi terapię logopedyczną. Pan Jan Nowak został zwolniony z pracy.',
    ['Orzekania o Niepełnosprawności', 'prowadzi terapię logopedyczną', 'zwolniony z pracy'],
  );
  // Imiesłów bierny po łączniku, zabieg po budowie słowa i z narządem, pobyt w placówce, angielski.
  // Ujemne: narzędnik na -łem („z udziałem”, „artykułem”), pozycja przepisu i tabeli, strona
  // internetowa, podmiot rzeczowy („Pismo trafiło do szpitala”), temat pisma („zasady wypłaty”).
  str(
    'Matka małoletniego jest od lat leczona psychiatrycznie. Wnioskodawczyni jest po przeszczepie nerki. Pozwany kilkukrotnie trafiał do izby wytrzeźwień.',
    ['leczona psychiatrycznie', 'przeszczepie nerki', 'izby wytrzeźwień'],
    ['Matka małoletniego jest od lat', 'Wnioskodawczyni jest', 'Pozwany kilkukrotnie trafiał'],
  );
  str(
    'Pani Ewelina Gryc była hospitalizowana w klinice kardiologii. Mr Adam Nowak underwent knee surgery in May.',
    ['hospitalizowana w klinice kardiologii', 'knee surgery'],
    ['Pani', 'underwent', 'in May'],
  );
  neg(
    'Zgodnie z artykułem 92 Kodeksu pracy za czas zwolnienia lekarskiego pracownik zachowuje prawo do wynagrodzenia. Posiedzenie z udziałem dyrektora szpitala dotyczyło leczenia psychiatrycznego dzieci.',
    ['za czas zwolnienia lekarskiego', 'leczenia psychiatrycznego dzieci'],
  );
  neg(
    'Na podstawie ustawy (Dz. U. z 2024 r., poz. 146) zwolnienie lekarskie jest wystawiane w systemie e-ZLA. Druk zwolnienia lekarskiego jest dostępny na stronie internetowej ZUS.',
    ['zwolnienie lekarskie jest wystawiane', 'Druk zwolnienia lekarskiego'],
  );
  neg(
    'Pismo pana Jana Kowalskiego trafiło do szpitala w Radomiu. Na naradzie omówiono zasady wypłaty zasiłku chorobowego.',
    ['trafiło do szpitala', 'zasady wypłaty zasiłku chorobowego'],
  );
  // Rola osoby przy zdarzeniu: urzędnik z funkcją we wtrąceniu, fundator, autor pisma, cel pobytu, rzecz
  // i instytucja jako podmiot, angielski idiom. Dodatnie: zawód we wtrąceniu przy czasowniku pobytu,
  // podmiot zdania głównego przed „że”.
  neg(
    'Pani Anna Nowak, kierownik działu kadr, przypomina, że zwolnienie lekarskie należy dostarczyć w ciągu 7 dni. Pan Jan Lis, wójt gminy, ufundował pobyt w hospicjum dla samotnych mieszkańców.',
    ['zwolnienie lekarskie należy', 'pobyt w hospicjum dla samotnych'],
  );
  neg(
    'Mam przyjemność poinformować, że Fundacja sfinansuje pobyt na turnusie rehabilitacyjnym dla 20 dzieci. Budynek był diagnozowany pod kątem zawilgocenia. Hurtownia przyjmuje Ibuprom do magazynu.',
    ['pobyt na turnusie rehabilitacyjnym', 'był diagnozowany', 'przyjmuje Ibuprom'],
  );
  neg(
    'Klient zgłosił się do szpitala z reklamacją dotyczącą faktury. He had a stroke of genius during the negotiations.',
    ['do szpitala z reklamacją', 'a stroke of genius'],
  );
  str(
    'Konkubent przyznał, że dwa razy trafił do izby wytrzeźwień. Pani Ewa Lis, magazynierka, przebywa na zwolnieniu lekarskim do 16 maja.',
    ['izby wytrzeźwień', 'zwolnieniu lekarskim do 16 maja'],
    ['Konkubent przyznał', 'magazynierka, przebywa na'],
  );

  // ─────────────────────────────────────────────
  // ROZPOZNANIE SPOZA LISTY CHORÓB (seria 2, klasa 4): kotwica rozpoznania i fraza do końca, nazwa
  // choroby po budowie słowa (-oza, -algia, dys-, niedo-), zespół z nazwiskiem, kod ICD-10 i ICD-11
  // w zdaniu, uraz z częścią ciała. Ujemne: zespół ludzi i nazwa szkoły, stwierdzenie urzędowe,
  // rozpoznanie sprawy i sprawcy, przenośnia, grupa i temat.
  str(
    'U wnioskodawczyni rozpoznano toczeń rumieniowaty układowy. Syn stron ma zdiagnozowaną mukowiscydozę.',
    ['toczeń rumieniowaty układowy', 'mukowiscydozę'],
    ['U wnioskodawczyni rozpoznano', 'Syn stron ma zdiagnozowaną'],
  );
  str(
    'Małoletni ma rozpoznane zaburzenia ze spektrum autyzmu (6A02). Psychiatra rozpoznała zespół hiperkinetyczny z zaburzeniami uwagi (F90.0).',
    ['zaburzenia ze spektrum autyzmu', '6A02', 'zespół hiperkinetyczny', 'F90.0'],
    ['Małoletni ma rozpoznane', 'Psychiatra rozpoznała'],
  );
  str(
    'Pacjentka cierpi na fibromialgię. Babcia ma demencję i niedowład lewostronny. Uczennica ma orzeczenie ze względu na zespół Aspergera.',
    ['fibromialgię', 'demencję', 'niedowład lewostronny', 'zespół Aspergera'],
    ['Pacjentka cierpi na', 'Babcia ma', 'ze względu na'],
  );
  str(
    'Pacjent lat 32. W RTG stwierdzono złamanie trzonu kości piszczelowej lewej. Uczestniczka uskarżała się na ból karku.',
    ['złamanie trzonu kości piszczelowej lewej', 'ból karku'],
    ['W RTG stwierdzono', 'Uczestniczka uskarżała się na'],
  );
  neg(
    'Zespół Szkół nr 2 ogłasza nabór. Projekt prowadzi zespół Nowaka. W trakcie kontroli stwierdzono naruszenie przepisów i pęknięcie ściany nośnej.',
    ['Zespół Szkół', 'zespół Nowaka', 'stwierdzono naruszenie', 'pęknięcie ściany nośnej'],
  );
  neg(
    'Świadek rozpoznała oskarżonego. Sąd rozpoznał apelację. Rozpoznano u niego talent muzyczny. Pracownik był nieobecny z powodu choroby.',
    ['rozpoznała oskarżonego', 'rozpoznał apelację', 'talent muzyczny', 'z powodu choroby'],
  );
  neg(
    'Firma ma anemię inwestycyjną. Wiele osób choruje na grypę. Dzieci z autyzmem mają prawo do wsparcia. Pani Kowalska jest specjalistką od dysleksji.',
    ['anemię inwestycyjną', 'choruje na grypę', 'Dzieci z autyzmem', 'specjalistką od dysleksji'],
  );
  // zdanie ogólne po kotwicy rozpoznania: warunek, zdanie względne reguły, kwantyfikator, dane zbiorcze
  neg(
    'Jeżeli u dziecka zdiagnozowano autyzm, rodzice mogą złożyć wniosek. Uczeń, u którego rozpoznano dysleksję, może pisać egzamin dłużej. Każdy uczeń z rozpoznanym ADHD otrzymuje dostosowanie. W 2025 r. w powiecie rozpoznano 312 przypadków gruźlicy.',
    ['zdiagnozowano autyzm', 'rozpoznano dysleksję', 'rozpoznanym ADHD', 'przypadków gruźlicy'],
  );
  // skrót choroby w nazwie własnej i zespół ludzi z nazwiskiem w piśmie szpitala
  str(
    'Dr Anna Lis pracuje w IBS PAN. Pan Kowalski gra w klubie RZS Rzeszów. Pielęgniarka Ewa Mak pracuje w zespole Mazura na oddziale kardiologii i dyżuruje w szpitalu.',
    ['Anna', 'Lis', 'Kowalski', 'Ewa', 'Mak'],
    ['IBS PAN', 'RZS Rzeszów', 'zespole Mazura'],
  );
  // rdzeń polski z „-oz-” (wóz, mróz), przenośny „niedorozwój”, zespół ludzi po „ma”, przepis o roli w liczbie pojedynczej
  str(
    'U syna rozpoznano niedorozwój umysłowy. Pani Nowak choruje na sarkoidozę. Córka ma zespół Retta.',
    ['niedorozwój umysłowy', 'sarkoidozę', 'zespół Retta'],
    ['U syna rozpoznano', 'choruje na', 'Córka ma'],
  );
  neg(
    'Z uwagi na przewozy szkolne Pan Nowak zmienił godziny pracy. Pan Kowalski kupił dwa betonowozy. Pani Lis zwróciła uwagę na przymrozy w maju.',
    ['przewozy szkolne', 'betonowozy', 'przymrozy'],
  );
  neg(
    'Z powodu niedorozwoju sieci kanalizacyjnej Pan Nowak nie może się przyłączyć. Szkoła ma zespół Kubiaka do obsługi zawodów. Pani Kowalska ma zespół Nowaka do pomocy.',
    ['niedorozwoju sieci kanalizacyjnej', 'zespół Kubiaka', 'zespół Nowaka'],
  );
  neg(
    'Pracownik z rozpoznaną depresją może skorzystać z urlopu. Dziecku z rozpoznanym ADHD przysługuje pomoc. Pacjent z podejrzeniem udaru jest przewożony na SOR.',
    ['rozpoznaną depresją', 'rozpoznanym ADHD', 'podejrzeniem udaru'],
  );

  // ─────────────────────────────────────────────
  // LEK BEZ DAWKI, GRUPA LEKÓW, DROGA PODANIA (seria 2, klasa 10): substancja o kształcie nazwy leku
  // (końcówka INN) po czasowniku przyjmowania albo zlecenia, insulina i metadon, grupa leków przy
  // osobie, droga podania przy dawce, kolejny lek w wyliczeniu. Ujemne: czasownik bez leku,
  // instytucja, obrót lekami, przepis i zdanie ogólne.
  str(
    'Chłopiec przyjmuje metylofenidat. Psychiatra włączyła mu kwetiapinę. Matka przyjmuje metadon.',
    ['metylofenidat', 'kwetiapinę', 'metadon'],
    ['Chłopiec przyjmuje', 'Psychiatra włączyła mu', 'Matka przyjmuje'],
  );
  str(
    'Małoletni otrzymuje leki przeciwpadaczkowe. Ojciec jest na insulinie od 2019 r. Syn zażywa tabletki Relanium.',
    ['leki przeciwpadaczkowe', 'insulinie', 'Relanium'],
    ['Małoletni otrzymuje', 'Ojciec jest na', 'Syn zażywa'],
  );
  str(
    'Zalecenia:\n1. Enoksaparyna 40 mg s.c. raz dziennie przez 35 dni.\nPacjent hospitalizowany. Glikemie wyrównane na insulinie aspart i glarginie.',
    ['Enoksaparyna 40 mg s.c.', 'insulinie aspart', 'glarginie'],
    ['przez 35 dni', 'Glikemie wyrównane na'],
  );
  neg(
    'Urząd przyjmuje interesantów od 8 do 16. Do wniosku stosuje się przepisy ustawy. Pan Kowalski bierze udział w szkoleniu. Zalecono uzupełnienie wniosku w terminie 7 dni.',
    ['przyjmuje interesantów', 'stosuje się przepisy', 'bierze udział', 'uzupełnienie wniosku'],
  );
  neg(
    'Szpital stosuje enoksaparynę u pacjentów po zabiegach. Sprawa dotyczy kradzieży leków psychotropowych z apteki. Refundacja leków przeciwpadaczkowych obejmuje dzieci. Wiele osób przyjmuje leki przeciwdepresyjne.',
    [
      'enoksaparynę',
      'leków psychotropowych',
      'leków przeciwpadaczkowych',
      'leki przeciwdepresyjne',
    ],
  );
  neg(
    'Kierownik jest na Mazurach. Pani Kowalska zażywa kąpieli słonecznych. Kandydat przyjmuje stanowisko p.o. dyrektora. Aspartam jest słodzikiem.',
    ['jest na Mazurach', 'zażywa kąpieli', 'p.o. dyrektora', 'Aspartam'],
  );
  // Przysłówek, szyk, przeczenie i zlecenie bezosobowe przy leku; ujemne: postać leku bez nazwy leku
  // („kapsułki Nespresso”), dawkowanie z ChPL i standardu, zdanie o grupie pacjentów.
  str(
    'Brała wcześniej fluoksetynę. Kwetiapinę przyjmuje od roku. Odstawiono klonazepam z powodu senności. Matka nie podaje dziecku leków przeciwpadaczkowych.',
    ['fluoksetynę', 'Kwetiapinę', 'klonazepam', 'leków przeciwpadaczkowych'],
    ['Brała wcześniej', 'przyjmuje od roku', 'z powodu senności', 'Matka nie podaje dziecku'],
  );
  neg(
    'Klient dostaje kapsułki Nespresso w prezencie. Dawkowanie według ChPL: Clexane 40 mg s.c. raz na dobę u dorosłych. Po wypisie ze szpitala pacjenci często otrzymują leki przeciwzakrzepowe, wynika z raportu.',
    ['kapsułki Nespresso', 'Clexane 40 mg', 'leki przeciwzakrzepowe'],
  );
  // Recepta jako kategoria leku, ubezpieczyciel o rdzeniu nazwy leku, lek-podmiot nowego zdania po
  // przecinku i praktyka instytucji (badanie, oddział, kontrola) zostają jawne.
  neg(
    'Paracetamol 500 mg jest dostępny bez recepty w każdej aptece. Lek Xanax 0,5 mg wydaje się wyłącznie na receptę. Komunikat GIF: wycofanie z obrotu serii leku Polocard 75 mg wydawanego bez recepty.',
    ['Paracetamol 500 mg', 'Xanax 0,5 mg', 'Polocard 75 mg'],
  );
  neg(
    'Pani Nowak otrzymała pismo, Concordia odmówiła. Uczeń otrzymał pochwałę, penicylina była tematem referatu. Urzędnik przyjmuje interesantów i petentów, statyny są w szafce apteczki.',
    ['Concordia', 'penicylina', 'statyny'],
  );
  neg(
    'W badaniu klinicznym włączono metforminę u 300 pacjentów. Na oddziale włączono enoksaparynę u wszystkich hospitalizowanych. W programie podawano sertralinę 140 uczestnikom. Kontrola NIK: w szpitalu podawano morfinę bez zlecenia.',
    ['metforminę', 'enoksaparynę', 'sertralinę', 'morfinę'],
  );

  // SYGNATURA CYTOWANEGO ORZECZENIA (seria 3, klasa N2): linia orzecznicza po „sygn. akt” przy
  // zapowiedzi cytatu zostaje jawna; sprawa osoby i repertorium sądu powszechnego zakryte.
  neg(
    'Stanowisko to potwierdza wyrok WSA w Gdańsku z dnia 9 marca 2022 r., sygn. akt II SA/Gd 812/21.',
    ['II SA/Gd 812/21'],
  );
  neg(
    'Organ uwzględnił stanowisko wyrażone w uchwale Sądu Najwyższego z dnia 26 lutego 2020 r., sygn. akt III CZP 12/19.',
    ['III CZP 12/19'],
  );
  str(
    'Nabycie spadku stwierdził Sąd Rejonowy w Kłodzku postanowieniem z dnia 20 maja 2016 r., sygn. akt I Ns 377/16.',
    ['I Ns 377/16'],
    ['postanowieniem'],
  );
  // Wyrok w sprawie strony (rozstrzygnięcie, rola strony) bez zapowiedzi cytatu: sygnatura zakryta.
  str(
    'NSA wyrokiem z 7 maja 2024 r., sygn. akt I OSK 2210/22, oddalił skargę kasacyjną wnioskodawczyni.',
    ['I OSK 2210/22'],
    ['NSA'],
  );
  // Zapowiedź cytatu po sygnaturze („…, sygn. akt …, stwierdził, że”) i repertorium sądu powszechnego.
  neg(
    'WSA w Poznaniu w wyroku z dnia 14 kwietnia 2020 r., sygn. akt II SA/Po 1001/19, stwierdził, że opłata adiacencka wymaga ustalenia wzrostu wartości.',
    ['II SA/Po 1001/19'],
  );
  str(
    'Jak wskazał Sąd Rejonowy w postanowieniu z dnia 12 marca 2024 r., sygn. akt III Nsm 123/23, władza rodzicielska ojca została ograniczona.',
    ['III Nsm 123/23'],
    ['Sąd Rejonowy'],
  );
  // Organ jednoosobowy i komórka w nagłówku: adres siedziby jawny, adres osoby zakryty. Nazwa własna
  // w nazwie instytucji (patron uczelni, kraina, miejscowość w nazwie szkoły) i siedziba w zdaniu.
  str(
    'WÓJT GMINY KOBYLNICA\nul. Główna 20, 76-251 Kobylnica\n\nWnioskodawczyni: Halina Szczepaniak, zam. ul. Polna 3, 76-200 Słupsk.',
    ['Halina Szczepaniak', 'ul. Polna 3', '76-200'],
    ['ul. Główna 20', '76-251'],
  );
  str(
    'KIEROWNIK URZĘDU STANU CYWILNEGO W KIELCACH\nul. Strycharska 6, 25-659 Kielce\n\nKierownik Budowy\nul. Lipowa 3, 25-001 Kielce',
    ['ul. Lipowa 3', '25-001'],
    ['ul. Strycharska 6', '25-659'],
  );
  str(
    'Pan Roman Słupski złożył uwagi, które oceni Starosta Słupski.',
    ['Roman Słupski'],
    ['Starosta Słupski'],
  );
  str(
    'Świadek Marek Nowak, administrator z ramienia Spółdzielni Mieszkaniowej „Stok” z siedzibą przy ul. Lipowej 4 w Białymstoku, zam. ul. Polna 8 m. 2.',
    ['Marek Nowak', 'ul. Polna 8 m. 2'],
    ['ul. Lipowej 4'],
  );
  str(
    'Posiłki dla uczniów Szkoły Podstawowej im. Janusza Korczaka w Mielniku (Gmina Mielnik) dostarcza Beata Kaczmarczyk.',
    ['Beata Kaczmarczyk'],
    ['Janusza Korczaka w Mielniku'],
  );
  neg('Kandydatka ukończyła administrację na Uniwersytecie Mikołaja Kopernika w Toruniu.', [
    'Uniwersytecie Mikołaja Kopernika',
  ]);
  neg('Dotację otrzymało Stowarzyszenie Przyjaciół Ziemi Krzeszowickiej.', [
    'Ziemi Krzeszowickiej',
  ]);
  // Siedziba firmy osoby w zdaniu zostaje zakryta: nazwa z nazwiskiem albo homografem i osoba przed nazwą.
  str(
    'Wykonawca: Zakład Instalacyjny Sowa z siedzibą przy ul. Wodnej 2, 21-100 Lubartów.',
    ['ul. Wodnej 2', '21-100'],
    ['Wykonawca'],
  );
  str(
    'Tomasz Bielecki, Zakład Usług Remontowych z siedzibą przy ul. Cichej 7 w Lublinie.',
    ['Tomasz Bielecki', 'ul. Cichej 7'],
    ['Zakład Usług Remontowych'],
  );
  // Adres siedziby kończy zdanie, a następne wymienia stronę; imię po nazwie placówki bez „im.” to osoba.
  str(
    'Zebranie odbędzie się w siedzibie Urzędu Gminy w Baranowie przy ul. Rynek 14. Pani Anna Kot przedstawi wniosek.',
    ['Anna Kot'],
    ['ul. Rynek 14'],
  );
  str(
    'Pacjent Szpitala Jana Wróbla przyjęty 3 marca. Uczniowie Szkoły Podstawowej Marii Konopnickiej odwiedzili oddział.',
    ['Jana Wróbla'],
    ['Marii Konopnickiej'],
  );
  // Jednostka samorządu i urząd jako strona umowy w narzędniku: nazwa, adres i NIP jawne, druga strona
  // (osoba albo jej firma) zakryta. Nazwa instytucji w środku wiersza: po dwukropku, numerze punktu,
  // za stanowiskiem urzędnika, w zdaniu i w komórce tabeli.
  str(
    'zawarta pomiędzy:\nGminą Pszczyna, ul. Rynek 2, 43-200 Pszczyna, NIP 6381016402, reprezentowaną przez Burmistrza,\na\nPanią Ewą Mróz, ul. Polna 3, 43-200 Pszczyna, NIP 5260250274',
    ['Ewą Mróz', 'ul. Polna 3', '5260250274'],
    ['ul. Rynek 2', '6381016402'],
  );
  str(
    'Urzędem Miejskim w Kórniku, pl. Niepodległości 1, 62-035 Kórnik, reprezentowanym przez Burmistrza, a Panem Adamem Wilkiem, zamieszkałym przy ul. Leśnej 4, 62-035 Kórnik',
    ['Adamem Wilkiem', 'ul. Leśnej 4'],
    ['pl. Niepodległości 1', '62-035 Kórnik, reprezentowanym'],
  );
  str(
    'Sprawdziła: Marta Ziobro, inspektor ds. oświaty, Urząd Gminy Mielnik, ul. Piaskowa 1.\nDo wiadomości: Zarząd Mienia Komunalnego, ul. Bema 3.',
    ['Marta Ziobro'],
    ['ul. Piaskowa 1', 'ul. Bema 3'],
  );
  str(
    'Adresat: Jan Kowalski, Urząd Gminy Kobylnica, ul. Polna 3',
    ['Jan Kowalski', 'ul. Polna 3'],
    ['Urząd Gminy Kobylnica'],
  );
  neg(
    '45 | 04.11.2026 | Urząd Skarbowy w Gliwicach | ul. Góry Chełmskiej 15, Gliwice | zawiadomienie',
    ['ul. Góry Chełmskiej 15', 'Gliwice'],
  );
  neg(
    'Akta przekazano do Samodzielnego Publicznego Zakładu Opieki Zdrowotnej w Kole, ul. Szpitalna 1, 62-600 Koło.',
    ['ul. Szpitalna 1', '62-600 Koło'],
  );
  // Osoba na liście za instytucją, działalność osoby z samą miejscowością po „w” i osoba w komórce
  // tabeli przed urzędem: NIP i adres osoby zakryte. Kolegium, kasa, straż, centrum i przedsiębiorstwo
  // komunalne to instytucje we wszystkich przypadkach.
  str(
    'Urząd Skarbowy w Kole, ul. Toruńska 10, 62-600 Koło, Anna Nowak, NIP 6661234567',
    ['Anna Nowak', '6661234567'],
    ['ul. Toruńska 10'],
  );
  str(
    'Zakład Fryzjerski w Kole, ul. Polna 3, 62-600 Koło, NIP 6661234567',
    ['ul. Polna 3', '62-600', '6661234567'],
    ['Zakład Fryzjerski'],
  );
  str(
    '| Imię i nazwisko | Pracodawca | Adres zamieszkania |\n| Jan Kowalski | Urząd Gminy Mielnik | ul. Polna 3, 17-307 Mielnik |',
    ['Jan Kowalski', 'ul. Polna 3', '17-307'],
    ['Urząd Gminy Mielnik'],
  );
  neg(
    'Sprawę skierowano do Samorządowego Kolegium Odwoławczego w Siedlcach, ul. Piłsudskiego 38, 08-110 Siedlce.',
    ['ul. Piłsudskiego 38', '08-110'],
  );
  neg(
    'Kopia: Straż Miejska w Bydgoszczy, ul. Bernardyńska 14, 85-029 Bydgoszcz; Powiatowe Centrum Pomocy Rodzinie w Sokółce, ul. Kryńska 14',
    ['ul. Bernardyńska 14', 'ul. Kryńska 14'],
  );
  neg(
    'Umowa z Przedsiębiorstwem Gospodarki Komunalnej sp. z o.o. w Żywcu, ul. Kopernika 59, 34-300 Żywiec, NIP 5530002393.',
    ['ul. Kopernika 59', '5530002393'],
  );
  // Dziedzina usługi w nazwie firmy osoby („Usług Komunalnych”, „Kultury Fizycznej”, „Komunikacji
  // Wizualnej”) i osoba przed gminą za nawiasem: adres i NIP zakryte. Stała nazwa jednostki jawna.
  str(
    'Zakład Usług Komunalnych „Czysto”, ul. Polna 3, 62-600 Koło, NIP 6661234567; Studio Komunikacji Wizualnej, ul. Lipowa 8, NIP 5260250274',
    ['ul. Polna 3', '6661234567', 'ul. Lipowa 8', '5260250274'],
    ['Zakład Usług Komunalnych'],
  );
  str(
    'Skarżąca Anna Nowak (Gmina Kobylnica, ul. Polna 3, 76-251 Kobylnica), reprezentowana przez adw. Piotra Lisa. Uczestnik: Zakład Gospodarki Komunalnej w Kole, ul. Toruńska 10.',
    ['Anna Nowak', 'ul. Polna 3', '76-251', 'Piotra Lisa'],
    ['ul. Toruńska 10'],
  );

  // Kontakt i rachunek urzędu (seria 3, N4 i N6): numer centrali, skrzynka funkcyjna i rachunek
  // gminy jawne; telefon przy nazwisku, imienny e-mail i rachunek strony zakryte.
  str(
    'Urząd Gminy Firlej, ul. Szkolna 2, 21-136 Firlej\ntel. 81 856 40 12, podatki@firlej.example.pl\n\nSprawę prowadzi: Anna Nowak, tel. 81 856 40 33, a.nowak@firlej.example.pl',
    ['Anna Nowak', '81 856 40 33', 'a.nowak@firlej.example.pl'],
    ['81 856 40 12', 'podatki@firlej.example.pl'],
  );
  str(
    'Należność wpłacić na rachunek Gminy Firlej nr 78 1160 2202 6163 7497 8486 2063, a nadpłata zostanie zwrócona na rachunek nr PL02 1240 1037 4507 9523 1154 4257 wskazany przez Jana Kowalskiego.',
    ['PL02 1240 1037 4507 9523 1154 4257', 'Jana Kowalskiego'],
    ['78 1160 2202 6163 7497 8486 2063'],
  );
  str(
    'Urząd Gminy Firlej\nul. Szkolna 2, 21-136 Firlej\ntel. 81 856 10 21\ntel. 81 856 10 23 (Anna Nowak)\n\nZ poważaniem\nMarek Lis\nInspektor\nWydział Komunikacji, tel. 81 856 10 25',
    ['81 856 10 23', 'Anna Nowak', 'Marek Lis', '81 856 10 25'],
    ['81 856 10 21'],
  );
  str(
    'Urząd Gminy Mielnik, ul. Piaskowa 1, 17-307 Mielnik, e-mail: gmina@mielnik.pl. Zajęcia prowadzi: biuro@korepetycje-kowalska.edu.pl, zapisy: sekretariat@kowalski-transport.pl.',
    ['biuro@korepetycje-kowalska.edu.pl', 'sekretariat@kowalski-transport.pl'],
    ['gmina@mielnik.pl'],
  );
  str(
    'Umowę sporządziła: Sylwia Ratajczak, Referat Organizacyjny, tel. 61 817 04 11 wew. 34. Wywiad przeprowadziła: Agnieszka Pietrzak, pracownik socjalny, tel. 62 765 44 12 wew. 31.',
    ['Sylwia Ratajczak', 'Agnieszka Pietrzak', '62 765 44 12'],
    ['61 817 04 11'],
  );
  // Nazwisko w domenie bez polskich znaków, subkonto podatnika i podpis nad adresem urzędu.
  str(
    'Wydział Komunikacji, e-mail: komunikacja@zielinski.pl; Starostwo Powiatowe w Łęcznej, ul. Szkolna 2, 21-010 Łęczna, e-mail: kancelaria@powiatleczynski.pl',
    ['komunikacja@zielinski.pl'],
    ['kancelaria@powiatleczynski.pl'],
  );
  str(
    'Podatek proszę wpłacić na rachunek Gminy Firlej nr 78 1160 2202 6163 7497 8486 2063 (subkonto podatnika). Opłatę skarbową wnosi się na rachunek urzędu nr 12 1020 1026 0000 0402 0000 0000.',
    ['78 1160 2202 6163 7497 8486 2063'],
    ['12 1020 1026 0000 0402 0000 0000'],
  );
  str(
    'Z poważaniem\nAnna Kwiatkowska\nInspektor\nUrząd Gminy Bielsk\nul. Szkolna 1\n09-230 Bielsk\ntel. 24 261 33 27, pok. 12, Marek Lis',
    ['Anna Kwiatkowska', '24 261 33 27', 'Marek Lis'],
    ['ul. Szkolna 1'],
  );
  // Numery uprawnień i wpisów zawodowych spoza PWZ: kotwica rejestru przy zawodzie, a numery
  // przepisów, decyzji, uchwał i adres izby zostają jawne.
  str(
    'Kierownik budowy: mgr inż. Adam Kos, uprawnienia budowlane nr SLK/0456/POOK/10, członek ŚOIIB pod nr SLK/BO/7781/11. Podstawa: art. 12 ust. 1 Prawa budowlanego.',
    ['SLK/0456/POOK/10', 'SLK/BO/7781/11'],
    ['art. 12 ust. 1'],
  );
  str(
    'Mapę sporządził geodeta uprawniony Marek Sowa (nr upr. 18234), a operat rzeczoznawca majątkowy Ewa Zięba, uprawnienia nr 5512. Uchwała nr XIV/112/2026 Rady Gminy pozostaje w mocy.',
    ['18234', '5512'],
    ['XIV/112/2026'],
  );
  str(
    'Przekład wykonała tłumaczka przysięgła Iwona Cis, wpisana na listę tłumaczy przysięgłych pod nr TP/0912/15. Komunikat Okręgowej Izby Lekarskiej nr 14/2026 dołączono do akt.',
    ['TP/0912/15'],
    ['14/2026'],
  );
  // Tabela zespołu projektowego z Worda (TAB) i podpisy po myślniku, a obok dokumenty izby
  // i uprawnienia pracowników urzędu do systemu, które zostają jawne.
  str(
    'Lp.\tImię i nazwisko\tFunkcja\tNr uprawnień\n1\tKarol Mróz\tprojektant\tKAT/0991/OWOK/15\n2\tIzabela Sęk\tsprawdzający\t123/89/Ka\nOkólnik OIRP nr 3/2026 dołączono do akt.',
    ['KAT/0991/OWOK/15', '123/89/Ka'],
    ['3/2026'],
  );
  str(
    'Geodeta uprawniony Zenon Marek, nr uprawnień 15523 – pomiar sytuacyjny. Naczelnik Wydziału Geodezji i Kartografii, uprawnienia do podpisu nr 4/2026 w systemie EZD.',
    ['15523'],
    ['4/2026'],
  );
  // Kolumna numeru uprawnień tylko przy osobie w wierszu; wykaz działek, znak sprawy w kształcie
  // numeru uprawnień, dokument izby dla członków i stanowisko urzędu zostają jawne.
  str(
    'Lp.;Imię i nazwisko;Nr członka izby\n1;Anna Nowak;MAZ/BO/0123/10\nSprawa OR/0456/POW/24 prowadzona przez Wydział Organizacyjny. Ankieta dla członków PIIB nr 2/2026.',
    ['MAZ/BO/0123/10'],
    ['OR/0456/POW/24', '2/2026'],
  );
  neg(
    'Lp.\tNr ewidencyjny\tObręb\tPowierzchnia [ha]\n1\t123/4\t0005 Zalesie\t0,1234\nLp.;Nazwa jednostki;Nr członkowski;Składka\n1;Ochotnicza Straż Pożarna w Zalesiu;0123;200,00',
    ['123/4', '0123'],
  );
  neg(
    'Architekt Miejski, Biuro Architektury i Planowania Przestrzennego (MOIA nr 12/2024 – stanowisko). Geodeta Powiatowy, uprawnienia nr 3/2025 do PZGiK.',
    ['12/2024', '3/2025'],
  );
  // Tabela wklejona z Worda jako tekst: „|” bez wiersza „---”, szyk „Nazwisko Imię”, osoba spoza
  // słowników, kolumna nazwana rolą i kolumny wyrównane spacjami. Data decyzji, kwota, stanowisko
  // i podmiot w kolumnie osób zostają jawne.
  str(
    'Lp. | Nazwisko i imię | Data urodzenia | Kryteria | Pkt\n1 | Czerniak Zofia | 22.11.2022 | wielodzietność | 165\n2 | Zych Natan | 05.04.2023 | brak | 15',
    ['Czerniak Zofia', '22.11.2022', 'Zych Natan', '05.04.2023'],
    ['wielodzietność', '165'],
  );
  str(
    'Kandydat | telefon | e-mail\nD. Wróbel | 604 218 377 | d.wrobel@example.pl\nH. Gąsienica-Ryś | 33 874 12 09 | halina@example.pl',
    ['D. Wróbel', '604 218 377', 'H. Gąsienica-Ryś', '33 874 12 09', 'halina@example.pl'],
    ['Kandydat'],
  );
  str(
    'Nazwisko i imię     Data urodzenia     PESEL\nKOWALCZYK Anna      12.03.1980         80031212345',
    ['KOWALCZYK Anna', '12.03.1980', '80031212345'],
    ['Data urodzenia'],
  );
  str(
    'Wnioskodawca | Data wpływu | Sprawa\nAnna Nowak | 03.11.2026 | zasiłek\nNadleśnictwo Lipno | 04.11.2026 | dzierżawa\nSamorządowe Kolegium Odwoławcze | 05.11.2026 | odwołanie',
    ['Anna Nowak'],
    ['Nadleśnictwo Lipno', 'Samorządowe Kolegium Odwoławcze', '04.11.2026'],
  );
  str(
    'Nazwisko i imię | Stanowisko | Data decyzji | Kwota\nJan Kowalski | Inspektor | 12.03.2026 | 500,00 zł\nPozostali Uczestnicy | Kierownik | 13.03.2026 | 300,00 zł',
    ['Jan Kowalski'],
    ['Inspektor', '12.03.2026', '500,00 zł', 'Pozostali Uczestnicy'],
  );
  // Lista beneficjentów i kontrahentów („Imię i nazwisko albo nazwa”): obok osoby skrót jednostki,
  // firma, program, ulica, stanowisko i skrót formy działalności zostają jawne. Osoba spoza
  // słowników znika przy PESEL-u z poprawną sumą.
  str(
    'Lp. | Imię i nazwisko albo nazwa | Kwota\n1 | Jan Kowalski | 100,00\n2 | MOPS Lipno | 200,00\n3 | Eko Trans | 300,00\n4 | Czyste Powietrze | 400,00\n5 | Armii Krajowej | 500,00\n6 | Starszy Referent | 600,00\n7 | Sołtys Zalesia | 700,00',
    ['Jan Kowalski'],
    [
      'MOPS Lipno',
      'Eko Trans',
      'Czyste Powietrze',
      'Armii Krajowej',
      'Starszy Referent',
      'Sołtys Zalesia',
    ],
  );
  str(
    'Wnioskodawca | Data wpływu\nAnna Nowak | 03.11.2026\nF.H. Marex | 04.11.2026\nP.W. Budrex | 05.11.2026',
    ['Anna Nowak'],
    ['F.H. Marex', 'P.W. Budrex', '04.11.2026'],
  );
  str(
    'Nazwisko i imię | PESEL\nKowalski Jan | 80031212345\nLiu Wei | 02070803628',
    ['Kowalski Jan', 'Liu Wei', '02070803628'],
    ['PESEL'],
  );
  // Pod nagłówkiem roli („Najemca”, „Beneficjent”) stoją też firmy i organizacje: zostają jawne
  // z telefonem. Nazwisko utworzone od funkcji („Wójtowicz”, „Sołtysik”) znika w całości.
  str(
    'Lp.;Najemca;Telefon\n1;Kowalska Anna;600 100 200\n2;Kwiaciarnia Róża;54 288 33 12\n3;Chór Cecylia;54 288 60 11',
    ['Kowalska Anna', '600 100 200'],
    ['Kwiaciarnia Róża', '54 288 33 12', 'Chór Cecylia', '54 288 60 11'],
  );
  str(
    'Nazwisko i imię;PESEL\nKowalski Jan;80031212345\nWójtowicz Natan;02070803628\nSołtysik Teofil;85010112345',
    ['Kowalski Jan', 'Wójtowicz Natan', 'Sołtysik Teofil'],
    ['PESEL'],
  );
  // Metryka i rejestr z EZD: inicjały pracownika po strzałce dekretacji, w kolumnie pracownika
  // („Prow.”) i w legendzie skrótów znikają; komórki, kategorie archiwalne i skróty ustaw zostają.
  osp(
    'Prowadzący: Marta Kurek, inspektor\nDekretacja: Kierownik Referatu → MK, termin 05.11.2026',
    ['Marta Kurek', '→ MK'],
    ['Kierownik Referatu', '05.11.2026'],
  );
  osp(
    'Lp. | Sprawa | Prow.\n1 | wniosek | ES\n2 | skarga | TB\nSkróty w kolumnie Prow.: ES – Ewa Szołtysek, TB – Tomasz Bajer.',
    ['| ES', '| TB', 'ES –', 'TB –', 'Ewa Szołtysek', 'Tomasz Bajer'],
    ['Prow.', 'wniosek'],
  );
  neg(
    'Dekretacja: Sekretarz → OR → OR.I, wg właściwości: WOŚ/RGK. Kategoria archiwalna: A, B5, BE10. Podstawa: KPA, KC, UODO.',
    ['→ OR → OR.I', 'WOŚ/RGK', 'A, B5, BE10', 'KPA, KC, UODO'],
  );
  // Gołe „Prowadzący”/„Referent” w wykazie albo rejestrze to często organ lub komórka prowadząca:
  // bez osoby w piśmie zostają. Nagłówek osobowy z samymi inicjałami osób zakrywa je i bez osoby.
  neg(
    'Lp | Rodzaj postępowania | Prowadzący | Sygnatura\n1 | podatkowe | US | 1\n2 | cywilne | SR | 2\n3 | lokalowe | UM | 3',
    ['| US |', '| SR |', '| UM |'],
  );
  neg(
    'Lp.\tSprawa\tProwadzący\n1\tpozwolenie na budowę\tAB\n2\tpodział działki\tGK\n3\twycinka drzew\tOŚ',
    ['budowę\tAB', 'działki\tGK', 'drzew\tOŚ'],
  );
  neg('Lp. | Komórka | Prowadzący\n1 | Wydział Geodezji | GD\n2 | Biuro Rady | BR', [
    '| GD',
    '| BR',
  ]);
  neg('Przekazano wg właściwości: U.S.C. Przydzielono do: G.O.K. Sprawę prowadzi: K.P.A. art. 35', [
    'U.S.C.',
    'G.O.K.',
    'K.P.A. art. 35',
  ]);
  osp(
    'Lp. | Sprawa | Osoba prowadząca\n1 | wniosek | ES\n2 | skarga | TB',
    ['| ES', '| TB'],
    ['Osoba prowadząca', 'wniosek'],
  );
  // Symbol komórki z pisma po strzałce dekretacji, w kolumnie i w legendzie wygrywa ze stroną o tych
  // samych inicjałach; skrót jednostki w polu „Sprawę prowadzi:” zostaje.
  osp(
    'Wnioskodawca: Grzegorz Kowal\nZnak sprawy: GK.6220.1.2026\nDekretacja: Burmistrz → GK → MN\nKierownik Referatu GK – Marek Nowak',
    ['Grzegorz Kowal', '→ MN', 'Marek Nowak'],
    ['→ GK', 'Referatu GK'],
  );
  neg('Sprawę prowadzi: Z.G.K. w Pucku. Referent: W.Z.D. (Wojewódzki Zarząd Dróg)', [
    'Z.G.K. w Pucku',
    'W.Z.D. (Wojewódzki',
  ]);

  // W11: kotwica dokumentu i numer rozdzielone wtrąceniem (kategoria, organ, data ważności, czasownik).
  str(
    'Zatrzymuje się prawo jazdy kat. AM, B nr 55120/19/0742, wydane przez Starostę Kartuskiego.',
    ['55120/19/0742'],
    ['kat. AM, B', 'Starostę Kartuskiego'],
  );
  str(
    'Strona okazała dowód osobisty wydany przez Burmistrza Kartuz nr DKR482913 oraz paszport (ważny do 2031 r.) nr EC4719283.',
    ['DKR482913', 'EC4719283'],
    ['Burmistrza Kartuz', 'ważny do 2031 r.'],
  );
  str(
    'Akt otrzymał w rejestrze stanu cywilnego numer 2205011/00/AU/2003/000417, a odpis aktu urodzenia, nr aktu 417/2003, dołączono.',
    ['2205011/00/AU/2003/000417', '417/2003'],
    ['rejestrze stanu cywilnego'],
  );
  neg(
    'Prawo jazdy kategorii B wydaje starosta w terminie 14 dni, a zatrzymany dokument prawa jazdy za pokwitowaniem nr 0318842 przekazano do organu.',
    ['w terminie 14 dni', '0318842'],
  );
  neg(
    'Zgodnie z ustawą o dowodach osobistych dowód wydaje organ gminy, Punkt Paszportowy nr 2 w Gdyni przyjmuje wnioski.',
    ['ustawą o dowodach osobistych', 'Punkt Paszportowy nr 2'],
  );
  // W12: pola osoby w spłaszczonym wierszu formularza i w prozie.
  str(
    'D.2 Imię ojca: Bogdan   Imię matki: Leokadia\nMiejscowość: Łapalice   Ulica: Polna   Nr domu: 7B   Nr lokalu: –',
    ['Bogdan', 'Leokadia', 'Polna', '7B'],
  );
  osp(
    'Wnioskodawczyni, nazwisko rodowe w akcie: Szczypiorska, wnosi o zmianę nazwiska syna z „Pyrka” na „Pyrkowski” i o nadanie córce imienia Aurelia.',
    ['Szczypiorska', 'Pyrka', 'Pyrkowski', 'Aurelia'],
    ['Wnioskodawczyni'],
  );
  neg(
    'Imię i nazwisko osoby upoważnionej: ………… We wniosku należy podać imię i nazwisko, nazwisko rodowe oraz imiona rodziców. Rada Gminy nadaje szkole imię Jana Pawła II.',
    ['imię i nazwisko, nazwisko rodowe', 'imię Jana Pawła II'],
  );
  // W11/W12 po weryfikacji: numer urzędu po kotwicy dokumentu, Skarb Państwa, patron i numery pól deklaracji.
  neg(
    'Wnioski o wydanie prawa jazdy przyjmuje Wydział Komunikacji, pokój nr 2107, a dowód osobisty odbierzesz w Urzędzie Miasta, okienko nr ABA654321.',
    ['pokój nr 2107', 'okienko nr ABA654321'],
  );
  neg(
    'Działka nr 412/7, obręb Masłów, nazwisko właściciela: Skarb Państwa. Ośrodek Kultury imienia Kazimierza prowadzi zajęcia.',
    ['Skarb Państwa', 'imienia Kazimierza'],
  );
  str(
    'A.1 Imię: Ludomir  A.2 Nazwisko: Pękala  A.3 Imię ojca: Zdzisław',
    ['Ludomir', 'Pękala', 'Zdzisław'],
    ['A.2 Nazwisko', 'A.3 Imię ojca'],
  );
  // W11/W12 po drugiej weryfikacji: lokal urzędu wielką literą, imiesłów przy lokalu, „nazwisko lub nazwa”, patron w uchwale.
  neg(
    'Prawo jazdy wydane przez Starostę Kartuskiego, Wydział Komunikacji, Pokój nr 2107. Odbiór: okienko czasowo zamknięte, nr 1204 czynne od 8:00.',
    ['Pokój nr 2107', 'nr 1204 czynne'],
  );
  neg(
    'Inwestor, nazwisko lub nazwa: Budimex. Rada Miejska nadaje rondu imię „Józefa”, a szkoła nosi imię: Stanisław.',
    ['Budimex', '„Józefa”', 'imię: Stanisław'],
  );
  // Temat szkolenia, programu i kampanii przy osobie to nie dana o zdrowiu; leczenie po „kursie” i „programie lekowym” tak.
  str(
    'Pracownik | Szkolenie\nHalina Grodzka | profilaktyka chorób nowotworowych\nIrena Bąk | warsztaty o uzależnieniach od alkoholu',
    ['Halina Grodzka', 'Irena Bąk'],
    ['profilaktyka chorób nowotworowych', 'warsztaty o uzależnieniach od alkoholu'],
  );
  str(
    'Pani Bożena Sitek, akcja profilaktyczna „Stop cukrzycy”, rozdała ulotki o profilaktyce udaru mózgu i nadciśnienia.',
    ['Bożena Sitek'],
    ['„Stop cukrzycy”', 'profilaktyce udaru mózgu i nadciśnienia'],
  );
  str(
    'Pani Wanda Kret jest po drugim kursie chemioterapii z powodu raka piersi.',
    ['Wanda Kret', 'chemioterapii', 'raka piersi'],
    ['po drugim kursie'],
  );
  // Leczenie w złożeniu, opieka i grupa chorych po słowie tematu: to fakt o osobie, nie temat.
  str(
    'Pani Lucyna Ptak zakończyła kurs immunoterapii alergii na jad osy, a Pan Roman Gil uczestniczy w warsztatach dla osób po udarze mózgu.',
    ['Lucyna Ptak', 'immunoterapii alergii', 'Roman Gil', 'po udarze mózgu'],
    ['zakończyła kurs', 'warsztatach dla osób'],
  );
  str(
    'Pani Teresa Wilk jest objęta programem kompleksowej opieki po zawale serca. Kampania dla kobiet o profilaktyce raka piersi odbyła się w maju.',
    ['Teresa Wilk', 'po zawale serca'],
    ['programem kompleksowej opieki', 'profilaktyce raka piersi'],
  );
  // Przyczyna lub stan w środku odcinka po słowie tematu przerywa temat; „o …” i odbiorcy bez choroby go zostawiają.
  str(
    'Pan Zenon Kruk kończy kurs ćwiczeń usprawniających po udarze mózgu, a Pani Ewa Sroka chodzi na warsztaty ruchowe przy chorobie Parkinsona.',
    ['Zenon Kruk', 'po udarze mózgu', 'Ewa Sroka', 'chorobie Parkinsona'],
    ['kurs ćwiczeń usprawniających', 'warsztaty ruchowe przy'],
  );
  str(
    'Lp. | Pracownik | Szkolenie\n1 | Daria Wróbel | kurs pierwszej pomocy przy zawale serca\n2 | Olga Szpak | prelekcja o życiu po udarze mózgu',
    ['Daria Wróbel', 'Olga Szpak'],
    ['pierwszej pomocy przy zawale serca', 'prelekcja o życiu po udarze mózgu'],
  );
  // Stan funkcjonalny osoby z choroby lub niepełnosprawności (wywiad, karta DPS, wniosek o świadczenie).
  str(
    'Pani Jadwiga Sosna porusza się na wózku inwalidzkim, a jej mąż chodzi o kulach łokciowych i wymaga pomocy przy kąpieli.',
    [
      'Jadwiga Sosna',
      'porusza się na wózku inwalidzkim',
      'chodzi o kulach łokciowych',
      'wymaga pomocy przy kąpieli',
    ],
    ['a jej mąż'],
  );
  str(
    'Z zaświadczenia wynika, że Pan Edward Cis jest osobą leżącą, karmioną przez PEG, w skali Barthel 10 pkt.',
    ['Edward Cis', 'osobą leżącą', 'karmioną przez PEG', 'skali Barthel 10'],
    ['Z zaświadczenia wynika'],
  );
  str(
    'Syn wnioskodawczyni, Pan Igor Grab, wymaga stałej opieki i pomocy w czynnościach samoobsługowych, ma wyłonioną kolostomię.',
    ['Igor Grab', 'wymaga stałej opieki i pomocy w czynnościach samoobsługowych', 'kolostomię'],
    ['Syn wnioskodawczyni'],
  );
  neg(
    'Operator porusza się na wózku widłowym po hali. Działka leżąca w obrębie Zalesie przylega do drogi. Pomoc w formie usług opiekuńczych przysługuje osobie, która wymaga pomocy innych osób.',
    ['wózku widłowym', 'Działka leżąca w obrębie', 'wymaga pomocy innych osób'],
  );
  neg(
    'Na samodzielne stanowisko referenta przyjęto pracownika. Polski Związek Niewidomych prowadzi szkolenie dla osób niewidomych, a dziecko nie chodzi samodzielnie do szkoły.',
    [
      'samodzielne stanowisko',
      'Polski Związek Niewidomych',
      'osób niewidomych',
      'nie chodzi samodzielnie do szkoły',
    ],
  );
  // Stan funkcjonalny tylko przy człowieku i ze zdrowiem: sprzęt bez innego przymiotnika, opieka z sygnałem zdrowia.
  str(
    'Pan Bogdan Jodła porusza się po domu przy balkoniku, a po udarze wymaga całodobowej opieki; jego żona porusza się o dwóch kulach.',
    [
      'Bogdan Jodła',
      'porusza się po domu przy balkoniku',
      'wymaga całodobowej opieki',
      'porusza się o dwóch kulach',
    ],
    ['jego żona'],
  );
  neg(
    'Zabytkowy park wymaga stałej opieki. Dziecko w wieku 2 lat wymaga stałej opieki. Ratownik chodzi z kulami ratunkowymi po plaży, a pracownik nie mówi i nie chodzi na zebrania.',
    [
      'Zabytkowy park wymaga stałej opieki',
      'Dziecko w wieku 2 lat wymaga stałej opieki',
      'chodzi z kulami ratunkowymi',
      'nie chodzi na zebrania',
    ],
  );
  // Sprzęt medyczny tylko przy posiadaczu lub pacjencie; jako towar i przedmiot pracy zostaje. Samoobsługa poza domem i „po” miejscu bez zdrowia zostają.
  str(
    'Pani Wanda Buk nosi pieluchomajtki, a jej wnuk Pan Olaf Grab ma założony cewnik i nie jest w stanie samodzielnie wstać z łóżka.',
    ['Wanda Buk', 'pieluchomajtki', 'Olaf Grab', 'cewnik', 'nie jest w stanie samodzielnie wstać'],
    ['a jej wnuk'],
  );
  neg(
    'Pani Anna Nowak odpowiada za zakup pieluchomajtek, a Pan Jan Kowalski dostarczył 200 cewników i worki stomijne do magazynu.',
    ['zakup pieluchomajtek', '200 cewników', 'worki stomijne'],
  );
  neg(
    'Uczeń Jan Nowak nie potrafi samodzielnie funkcjonować w grupie rówieśniczej, a Pani Ewa Lis wymaga pomocy w poruszaniu się po systemie e-PUAP i nie porusza się samodzielnie po Warszawie.',
    [
      'nie potrafi samodzielnie funkcjonować w grupie',
      'pomocy w poruszaniu się po systemie',
      'nie porusza się samodzielnie po Warszawie',
    ],
  );
  str(
    'Pani Teresa Bugla samotnie wychowuje syna z niepełnosprawnością (MPD). Jej mąż jest niepełnosprawny ruchowo, a orzeczenie o umiarkowanym stopniu niepełnosprawności (symbol przyczyny 05-R) wydano 3 marca 2025 r.',
    [
      'Teresa Bugla',
      'z niepełnosprawnością (MPD)',
      'niepełnosprawny ruchowo',
      'umiarkowanym stopniu niepełnosprawności',
      '05-R',
    ],
    ['samotnie wychowuje syna', 'wydano 3 marca 2025 r.'],
  );
  str(
    'Imię i nazwisko: Zofia Dudek\nStopień niepełnosprawności: znaczny\nSymbol przyczyny niepełnosprawności: 12-C – całościowe zaburzenia rozwojowe',
    ['Zofia Dudek', 'znaczny', '12-C', 'całościowe zaburzenia rozwojowe'],
    ['Stopień niepełnosprawności:', 'Symbol przyczyny niepełnosprawności:'],
  );
  neg(
    'Powiatowy Zespół do Spraw Orzekania o Niepełnosprawności wydaje orzeczenia o stopniu niepełnosprawności. Symbol przyczyny niepełnosprawności 05-R oznacza upośledzenie narządu ruchu. Dzień Osób z Niepełnosprawnościami obchodzimy 3 grudnia.',
    [
      'Zespół do Spraw Orzekania o Niepełnosprawności',
      'Symbol przyczyny niepełnosprawności 05-R oznacza',
      'Dzień Osób z Niepełnosprawnościami',
    ],
  );
  neg(
    'Dziecko z niepełnosprawnością ma prawo do bezpłatnego transportu do szkoły. Sala 05-R jest zamknięta, a element 06-E leży w magazynie.',
    ['Dziecko z niepełnosprawnością', 'Sala 05-R', 'element 06-E'],
  );
  str(
    'Pani Halina Mróz opiekuje się niepełnosprawnym mężem, a jej córka, niepełnosprawna intelektualnie, ma orzeczenie o niepełnosprawności z symbolem 01-U.',
    [
      'Halina Mróz',
      'niepełnosprawnym',
      'niepełnosprawna intelektualnie',
      'orzeczenie o niepełnosprawności',
      '01-U',
    ],
    ['opiekuje się', 'mężem', 'a jej córka'],
  );
  neg(
    'Orzeczenie o niepełnosprawności (symbol 05-R) wydaje się dzieciom z chorobami narządu ruchu. Poradnik dla rodziców: niepełnosprawność dziecka a świadczenia rodzinne. W 2025 r. wydano 412 orzeczeń o umiarkowanym stopniu niepełnosprawności, w tym 37 z symbolem 02-P.',
    [
      'symbol 05-R',
      'niepełnosprawność dziecka',
      'umiarkowanym stopniu niepełnosprawności',
      'symbolem 02-P',
    ],
  );
  neg(
    'Kryterium: wychowywanie niepełnosprawnego dziecka – 10 punktów. Asystent rodziny pomaga rodzicom niepełnosprawnego dziecka. Beneficjentem projektu jest niepełnosprawny mieszkaniec gminy.',
    [
      'niepełnosprawnego dziecka – 10 punktów',
      'rodzicom niepełnosprawnego dziecka',
      'niepełnosprawny mieszkaniec',
    ],
  );
  str(
    'Wnioskodawczyni sprawuje opiekę nad niepełnosprawnym synem. Ze względu na niepełnosprawność dziecka zasiłek przyznano w wyższej kwocie.',
    ['niepełnosprawnym', 'niepełnosprawność'],
    ['Wnioskodawczyni sprawuje opiekę nad', 'synem', 'dziecka zasiłek przyznano'],
  );

  // Osoba w przypadku zależnym kotwiczy zdrowie („U Zosi stwierdzono”, „Krystyny Pawlik, która”, „Kacprowi przyznano”); patron, instytucja, autor polecenia i przepis zostają.
  str(
    'U Zosi stwierdzono padaczkę, a u Anny Nowak cukrzycę typu 2. Kacprowi przyznano rentę z tytułu niezdolności do pracy.',
    ['padaczkę', 'Anny Nowak', 'cukrzycę typu 2', 'rentę z tytułu niezdolności do pracy'],
    ['U Zosi stwierdzono', 'Kacprowi przyznano'],
  );
  str(
    'Wniesiono o raty ze względu na sytuację materialną Krystyny Pawlik, która pobiera rentę z tytułu niezdolności do pracy. Strona wiozła matkę, Grażynę Szczepaniak, która uskarżała się na silny ból w klatce piersiowej.',
    [
      'Krystyny Pawlik',
      'rentę z tytułu niezdolności do pracy',
      'Grażynę Szczepaniak',
      'silny ból w klatce piersiowej',
    ],
    ['która pobiera', 'która uskarżała się na'],
  );
  str(
    'Wnioskodawczyni opiekuje się Marią Nowak, która porusza się na wózku inwalidzkim. Mój mąż ma astmę i po każdym takim wieczorze się dusi, w lutym trafił przez to do szpitala.',
    ['Marią Nowak', 'porusza się na wózku inwalidzkim', 'astmę', 'do szpitala'],
    ['Wnioskodawczyni opiekuje się', 'po każdym takim wieczorze'],
  );
  neg(
    'W ramach programu Fundacji Anny Dymnej prowadzona jest rehabilitacja ruchowa. Szkoła Podstawowa im. Marii Konopnickiej prowadzi zajęcia dla uczniów z cukrzycą. Szpital Jana Pawła II przyjmuje pacjentów z udarem.',
    [
      'Fundacji Anny Dymnej',
      'rehabilitacja ruchowa',
      'im. Marii Konopnickiej',
      'uczniów z cukrzycą',
      'Szpital Jana Pawła II',
      'pacjentów z udarem',
    ],
  );
  neg(
    'Zgodnie z wytycznymi Kasi zwolnienie lekarskie należy dostarczyć w ciągu 7 dni. Jeżeli u Zosi wystąpi gorączka, należy wezwać lekarza. U Kasi stwierdzono brak zaległości.',
    ['zwolnienie lekarskie', 'u Zosi wystąpi gorączka', 'U Kasi stwierdzono brak zaległości'],
  );
  neg(
    'Zajęcia o cukrzycy w klasie Zosi prowadziła pielęgniarka. Kacprowi wręczono dyplom za udział w konkursie o zdrowiu. Na zebraniu u Jana omówiono program profilaktyki chorób nowotworowych.',
    [
      'Zajęcia o cukrzycy w klasie Zosi',
      'Kacprowi wręczono dyplom',
      'profilaktyki chorób nowotworowych',
    ],
  );
  // Patron po „im.” i „ul.”, gmina z imienia i autor dzieła nie są osobą z faktem o zdrowiu; osoba przed czasownikiem bezosobowym jest.
  neg(
    'Centrum Rehabilitacji im. Ireny Sendlerowej przyjmuje osoby po udarze. Szpital im. Ludwika Rydygiera leczy pacjentów po zawale. Mieszkańcy gminy Kazimierza Wielka mogą skorzystać z badań w kierunku cukrzycy.',
    ['osoby po udarze', 'pacjentów po zawale', 'w kierunku cukrzycy'],
  );
  str(
    'Książka Joanny Wiśniewskiej o życiu z cukrzycą typu 1 trafiła do biblioteki. Wykład dr. Jana Kowalskiego o chorobie Alzheimera odbędzie się w czwartek.',
    ['Joanny Wiśniewskiej', 'Jana Kowalskiego'],
    ['o życiu z cukrzycą typu 1', 'o chorobie Alzheimera'],
  );
  str(
    'Grażynie Nowak przyznano zasiłek pielęgnacyjny z powodu znacznego stopnia niepełnosprawności.',
    ['Grażynie Nowak', 'znacznego stopnia niepełnosprawności'],
    ['przyznano zasiłek pielęgnacyjny z powodu'],
  );
  // Imię przed „o” z tematem to autor lub rozmówca; lokal „u Basi”, tytuł akcji w cudzysłowie i temat rozprawy nie kotwiczą zdrowia.
  str(
    'Wywiad z Anną Nowak o depresji ukazał się w gazecie. Monografia Jana Kowalskiego o chorobie afektywnej dwubiegunowej trafiła do biblioteki poradni.',
    ['Anną Nowak', 'Jana Kowalskiego'],
    ['o depresji ukazał się', 'o chorobie afektywnej dwubiegunowej'],
  );
  str(
    'Katarzynie Lis nadano stopień doktora za rozprawę o leczeniu cukrzycy. Wniosek Krystyny Pawlik o zasiłek pielęgnacyjny z powodu choroby Parkinsona wpłynął w marcu.',
    ['Katarzynie Lis', 'Krystyny Pawlik', 'choroby Parkinsona'],
    ['o leczeniu cukrzycy', 'o zasiłek pielęgnacyjny z powodu'],
  );
  neg(
    'Pensjonat u Basi przyjmuje kuracjuszy po zawale serca. Gospoda U Kasi zatrudnia osoby po udarze. Akcja „Pomóż Zuzi” zbiera środki dla dzieci z chorobą nowotworową.',
    ['kuracjuszy po zawale serca', 'osoby po udarze', 'dzieci z chorobą nowotworową'],
  );
  // ślad leczenia bez nazwy choroby, wtrącenie między kotwicą a frazą, schorzenie po budowie słowa
  str(
    'Wnioskodawczyni jest w trakcie leczenia i nie może podjąć pracy. Mąż jest po trzech cyklach chemioterapii, a syn korzysta z rehabilitacji domowej. Lena ma mózgowe porażenie dziecięce.',
    ['leczenia', 'chemioterapii', 'rehabilitacji domowej', 'mózgowe porażenie'],
    ['nie może podjąć pracy'],
  );
  str(
    'U syna rozpoznano, według opinii poradni z 3 marca, autyzm dziecięcy. U pana Jana stwierdzono tetraplegię po urazie rdzenia kręgowego, a pan Nowak ma przewlekłą niewydolność krążenia.',
    ['autyzm', 'tetraplegię', 'rdzenia kręgowego', 'niewydolność krążenia'],
    ['według opinii poradni z 3 marca'],
  );
  neg(
    'Spółka jest w trakcie likwidacji. Gmina prowadzi rehabilitację domową w ramach programu. W raporcie wskazano niewydolność systemu ochrony zdrowia. Anatomia jest przedmiotem na pierwszym roku.',
    ['w trakcie likwidacji', 'rehabilitację domową', 'niewydolność systemu', 'Anatomia'],
  );
  // diagnostyka i rehabilitacja w toku z dopowiedzeniem medycznym; terapia jako zawód i placówka, ziemia
  str(
    'Pedagog jest w trakcie diagnostyki potrzeb ucznia, a budynek szkoły jest w trakcie rehabilitacji. Szpital kontynuuje leczenie pacjentów w nowym budynku. Pani Anna Kowalska pracuje w gabinecie fizjoterapii, a Pan Szymon Lis jest instruktorem hipoterapii. Pan Jan Nowak sprzedał ziemię sąsiadowi. Ojciec jest w trakcie rehabilitacji neurologicznej, a u matki stwierdzono ischemię kończyny.',
    ['Anna Kowalska', 'Szymon Lis', 'Jan Nowak', 'rehabilitacji neurologicznej', 'ischemię'],
    [
      'diagnostyki potrzeb ucznia',
      'trakcie rehabilitacji. Szpital kontynuuje leczenie pacjentów',
      'gabinecie fizjoterapii',
      'instruktorem hipoterapii',
      'ziemię sąsiadowi',
    ],
  );
  // terapia jako zajęcia, usługa, kwalifikacja i temat przy osobie; ta sama terapia u klienta znika
  str(
    'Pani Ewa Wiśniewska jest koordynatorką zajęć z ludoterapii, a Pan Jan Lis jest wykonawcą usług hydroterapii. Pani Joanna Kos ukończyła dwa cykle szkoleń z dogoterapii i napisała pracę magisterską o muzykoterapii. Syn Pani Nowak korzysta z usług hipoterapii w ośrodku.',
    ['Ewa Wiśniewska', 'Jan Lis', 'Joanna Kos', 'Nowak', 'hipoterapii'],
    ['zajęć z ludoterapii', 'usług hydroterapii', 'szkoleń z dogoterapii', 'o muzykoterapii'],
  );
  // Numery i dokumenty (seria 4): numer prawa jazdy w całości mimo kategorii przed nim, telefon
  // z zagranicznym kodem kraju, numer złamany końcem wiersza, angielskie kotwice z pism
  // dwujęzycznych, dopowiedzenie przy etykiecie dokumentu, zaimek przed „nr”. Fragmenty („AB1”,
  // „D99XY”, „4237”) osobno w mustMask: jawny ogon to też wyciek.
  str(
    'Prawo jazdy kat. B nr AB12345, Driving licence / Prawo jazdy (brytyjskie): SMITH803057D99XY.',
    ['AB12345', 'AB1', 'SMITH803057D99XY', 'D99XY'],
    ['Prawo jazdy kat. B nr', 'Prawo jazdy (brytyjskie):'],
  );
  str(
    'Kontakt: +44 113 496 0215, pod numerem +31 6 4127 3390, phone +1 212 555 0147, mój nr 698 555 112.',
    ['+44 113 496 0215', '496 0215', '+31 6 4127 3390', '4127 3390', '212 555 0147', '698 555 112'],
    ['Kontakt:', 'pod numerem', 'phone', 'mój nr'],
  );
  str(
    'PESEL 3803028-\n   4237, rachunek nr 82 1940 1076 2003 1716\n7123 4312, KW nr WR1K/7267 8795/7, VIN TMBJG7NE5L 0412283.',
    ['3803028', '4237', '82 1940 1076', '7123 4312', 'WR1K', '8795', 'TMBJG7NE5L', '0412283'],
    ['PESEL', 'rachunek nr', 'KW nr', 'VIN'],
  );
  str(
    'Marta Wróbel, born July 14, 1991; I was born on 22 November 1984; Date of birth: March 5, 1987; truck registration PO 4R718, trailer PZ 61093; licence to practise no. 5751816P.',
    ['July 14, 1991', '22 November 1984', 'March 5, 1987', 'PO 4R718', 'PZ 61093', '5751816P'],
    [
      'born',
      'I was born on',
      'Date of birth:',
      'truck registration',
      'trailer',
      'licence to practise no.',
    ],
  );
  str(
    'Karta pobytu (pobyt stały): BK2548095. Paszport ukraiński nr MW1826225, paszport Republiki Białorusi nr MW1826226. Seria i numer dokumentu: WR1789448. Tablice tymczasowe o numerze KNT 3C47A.',
    ['BK2548095', 'MW1826225', 'MW1826226', 'WR1789448', 'KNT 3C47A'],
    [
      'Karta pobytu (pobyt stały):',
      'Paszport ukraiński nr',
      'Republiki Białorusi nr',
      'Seria i numer dokumentu:',
      'Tablice tymczasowe o numerze',
    ],
  );
  neg(
    'Zmiana r/r: +12 345 678 zł. Saldo bilansu: +31 600 412 000. Biuro w Berlinie: +49 (0)30 1234 5678. Prawo jazdy kat. B od 2015 r.',
    ['+12 345 678 zł', '+31 600 412 000', '+49 (0)30 1234 5678', 'kat. B od 2015 r.'],
  );
  neg(
    'Chopin was born on 1 March 1810. The project was born on March 5, 2020. Contract made on March 5, 2026. Company registration number GB 12345678, licence to practise no. 2008.',
    [
      'born on 1 March 1810',
      'born on March 5, 2020',
      'made on March 5, 2026',
      'GB 12345678',
      'no. 2008',
    ],
  );
  neg(
    'Seria i numer dokumentu dostawy: WZ1234567. Paszport (kopia): załącznik nr 3. Tablice tymczasowe UN 1203. Nowy nr 123 456 789 nadano sprawie. PESEL 12345-\n678901 dalej.',
    ['WZ1234567', 'załącznik nr 3', 'UN 1203', '123 456 789', '12345-\n678901'],
  );
  // ramka osoby na początku zdania, celiakia i anafilaksja, samookaleczenie, używki, picie, uraz imiesłowem, remisja
  str(
    'Mam cukrzycę typu 2. Jestem w ciąży, proszę o zmianę grafiku. Jestem na zwolnieniu lekarskim do piątku.',
    ['cukrzycę typu 2', 'w ciąży', 'zwolnieniu lekarskim'],
    ['Mam', 'Jestem', 'proszę o zmianę grafiku', 'do piątku'],
  );
  str(
    'Kacper choruje na celiakię. Zuzanna M. z klasy 5a (alergia na orzechy arachidowe, ryzyko wstrząsu anafilaktycznego).',
    ['celiakię', 'alergia na orzechy arachidowe', 'wstrząsu anafilaktycznego'],
    ['Kacper choruje na', 'z klasy 5a'],
  );
  str(
    'Nati przyznała, że samookalecza się od jesieni. Bartek przyznał, że pali marihuanę od zimy. Ojczym pije w weekendy i wtedy wyzywa matkę.',
    ['samookalecza się', 'pali marihuanę', 'pije w weekendy'],
    ['od jesieni', 'od zimy', 'i wtedy wyzywa matkę'],
  );
  str(
    'Pracuję zdalnie, bo jestem po operacji kolana (zerwane więzadło krzyżowe). Pacjentka jest w remisji od dwóch lat.',
    ['po operacji kolana', 'zerwane więzadło krzyżowe', 'w remisji'],
    ['Pracuję zdalnie', 'od dwóch lat'],
  );
  neg(
    'Program profilaktyki samookaleczeń dla szkół. Policja zabezpieczyła narkotyki. Dziecko pije mało wody. Złamana noga stołu do wymiany. Spółka jest w remisji od maja.',
    ['samookaleczeń', 'narkotyki', 'pije', 'Złamana noga', 'w remisji'],
  );
  neg(
    'Zgodnie z art. 90d ust. 1 ustawy uwzględnia się występowanie bezrobocia, wielodzietności, alkoholizmu lub narkomanii. Ze względu na wielodzietność stypendium ustalono w kwocie wyższej. W 2021 r. kod G20 rozpoznano u 12 tys. pacjentów.',
    ['alkoholizmu', 'G20'],
  );

  // Osoby (seria 4): zdrobnienie i dalsza wzmianka imienia osoby z pisma, nazwisko równe imieniu,
  // imię i „Pani” z inicjałem, rola samorządowa, lista głosowania, imię rodzica po „s.”, pseudonim,
  // forma żony od nazwiska i nazwa firmy jednoosobowej z nazwiskiem właściciela.
  str(
    'Uczeń Franciszek Kąkol szybko się męczy. Matka wskazała, że Franek nie lubi hałasu. Dariusz Kowalczyk jest osadzony od lipca 2024. Darek odsiaduje karę.',
    ['Franciszek Kąkol', 'Franek', 'Dariusz Kowalczyk', 'Darek', 'odsiaduje karę', 'osadzony'],
    ['od lipca 2024.'],
  );
  str(
    'Ojciec opiekuje się synem Szymonem Wilkiem i nie ma zasiłku dla opiekuna na Szymona. Najbliższa koleżanka z klasy, Julka, potwierdziła to.',
    ['Szymonem Wilkiem', 'Szymona', 'Julka'],
    ['zasiłku dla opiekuna na', 'koleżanka z klasy,'],
  );
  str(
    'Projekt sporządziła mgr inż. arch. Natalia Jurek. Dzielnicowy Daniel Witek potwierdził interwencję. Sąd stwierdza nabycie spadku po Stefanie Maju.',
    ['Natalia Jurek', 'Daniel Witek', 'Stefanie Maju'],
    ['mgr inż. arch.', 'Dzielnicowy', 'spadku po'],
  );
  str(
    'Szkoła zgłosiła uczniów: Kacpra W. z klasy 2b oraz Zuzannę M. z klasy 5a. Pani K. twierdzi, że rzeczy syna dawno wywiezione.',
    ['Kacpra W.', 'Zuzannę M.', 'K.'],
    ['z klasy 2b', 'Pani', 'twierdzi'],
  );
  str(
    'Radny Kmieć poparł wniosek. Sołtys Hajduk zwołał zebranie.\nza (5): Anna Bielecka, Jan Dudek, Lenart, Ewa Nalepa, Jarosz',
    ['Kmieć', 'Hajduk', 'Anna Bielecka', 'Lenart', 'Jarosz'],
    ['Radny', 'Sołtys', 'za (5):'],
  );
  str(
    'Leokadia Sowa, c. Stanisława, ur. 12.06.1940.\nImię drugie: YURIIOVYCH\nOskarżony, znany pod pseudonimem „Baryła”, przyznał się.',
    ['Leokadia Sowa', 'Stanisława', 'YURIIOVYCH', 'Baryła'],
    ['Imię drugie:', 'pod pseudonimem'],
  );
  str(
    'Irena Kowalczyk mieszka na Lipowej. Dzwoniła p. Kowalczykowa z Lipowej. Kazimierz Dziedzic prowadzi działalność pod firmą Usługi Remontowo-Budowlane DZIEDZIC, NIP 5260250995. Patrycja Zawada działa pod firmą GEO-ZAWADA.',
    ['Irena Kowalczyk', 'Kowalczykowa', 'Kazimierz Dziedzic', 'DZIEDZIC', 'GEO-ZAWADA'],
    ['pod firmą'],
  );
  neg(
    'Kupiliśmy prezenty na Mikołaja i tort na imieniny na Jana. Mieszka przy ulicy 3 Maja. Anna Maria przyszła. Zob. s. 15 protokołu. Kościół NMP i św. Jana B., Szkoła im. Jana P. Imię drugie: brak.',
    ['na Mikołaja', 'na Jana', '3 Maja', 'Anna Maria', 's. 15', 'Jana B.', 'Jana P.', 'brak'],
  );
  neg(
    'Radny Klub Seniora zebrał się. Radny Powiatu przedstawił sprawozdanie. Obecni: Kraków, Tarnów, Nowy Sącz. Proces pseudonimizacji „danych” trwa. ps. Pamiętaj o spotkaniu. Firma NOWAK-BUD S.A. i AGRO-BOR Sp. z o.o.',
    [
      'Klub Seniora',
      'Powiatu',
      'Kraków, Tarnów',
      '„danych”',
      'Pamiętaj',
      'NOWAK-BUD S.A.',
      'AGRO-BOR Sp. z o.o.',
    ],
  );
  // Seria 4, struktura dokumentu: nagłówek sekcji ze znacznikiem listy, pole opisu stanu w piśmie o osobie, tabela pionowa i kolumna rozpoznania; placówka po masce zostaje.
  str(
    'Imię i nazwisko pacjenta: Jan Nowak\n1. Rozpoznanie choroby zasadniczej: stwardnienie rozsiane, postać wtórnie postępująca (G35), EDSS 6,5.\n3. Przyjmowane leki: siponimod, baklofen.\n4. Dysfunkcja: niedowład spastyczny kończyn dolnych.\n6. Ostatni rzut choroby: luty 2025 r., leczony metyloprednizolonem w Oddziale Neurologii Szpitala Nr 4 w Lublinie.',
    [
      'Jan Nowak',
      'stwardnienie rozsiane, postać wtórnie postępująca (G35), EDSS 6,5',
      'siponimod, baklofen',
      'niedowład spastyczny kończyn dolnych',
      'leczony metyloprednizolonem',
    ],
    [
      'Rozpoznanie choroby zasadniczej:',
      'Dysfunkcja:',
      'w Oddziale Neurologii Szpitala Nr 4 w Lublinie',
    ],
  );
  str(
    '| Pole | Dane |\n|---|---|\n| Nazwisko i imię | Zenon Gołąb |\n| PESEL | 44051401458 |\n| Stopień niepełnosprawności | znaczny, na stałe |\n| Poruszanie się | na wózku inwalidzkim poza domem |\n| Data urodzenia | 5.10.1955 |',
    ['44051401458', 'znaczny, na stałe', 'na wózku inwalidzkim poza domem', '5.10.1955'],
    ['Stopień niepełnosprawności', 'Poruszanie się'],
  );
  str(
    '| Lp. | Uczestnik | Rozpoznanie (zaświadczenie lekarskie) | Leki stałe |\n|---|---|---|---|\n| 1 | Jan Nowak | upośledzenie umysłowe w stopniu umiarkowanym, padaczka | sertralina 100 mg |\n| 2 | Anna Kowal | schizofrenia paranoidalna | brak stałych |',
    [
      'upośledzenie umysłowe w stopniu umiarkowanym, padaczka',
      'sertralina 100 mg',
      'schizofrenia paranoidalna',
    ],
    ['Rozpoznanie (zaświadczenie lekarskie)', 'brak stałych'],
  );
  str(
    'Pracownica: Anna Nowak, PESEL 44051401458\nOrzeczenie wydała lek. Ewa Bąk, NZOZ Opolmed Medycyna Pracy. Przeciwwskazania: praca w terenie, dźwiganie powyżej 5 kg. Termin: 30.11.2026 r.\n- p. Wróblowa: otępienie typu Alzheimera (rozpozn. 2023, por. neurol. SPSK4), leżąca od ok. 3 mies., nietrzymanie moczu.',
    [
      'praca w terenie, dźwiganie powyżej 5 kg',
      'otępienie typu Alzheimera',
      'leżąca od ok. 3 mies.',
      'nietrzymanie moczu',
    ],
    ['NZOZ Opolmed Medycyna Pracy', 'Przeciwwskazania:', 'SPSK4', 'Termin: 30.11.2026 r.'],
  );
  str(
    'Pani: Anna Sowa\nPESEL: 44051401458\norzeka, że:\n1. jest zaliczona do umiarkowanego stopnia niepełnosprawności,\n3. niepełnosprawność istnieje od 61 roku życia.\nPani Szpak choruje na cukrzycę typu 2 leczoną insuliną.',
    [
      'umiarkowanego stopnia niepełnosprawności',
      'niepełnosprawność istnieje od 61 roku życia',
      'cukrzycę typu 2 leczoną insuliną',
    ],
    ['orzeka, że:', 'jest zaliczona do'],
  );
  neg(
    '4. Dysfunkcja: awaria systemu kolejkowego w dniu 12.05.\n7. Zalecane zabiegi: masaż klasyczny – 60 zł za zabieg (oferta ośrodka)\nPrzeciwwskazania: nadwrażliwość na substancję czynną.\nSytuacja zdrowotna w gminie: wzrost zachorowań na grypę o 12%.\n| Rozpoznanie | Liczba przypadków |\n|---|---|\n| depresja | 120 |\nDo ZOL przyjmowane są osoby, które w skali Barthel uzyskały 0–40 pkt.',
    [
      'awaria systemu kolejkowego',
      'masaż klasyczny',
      'nadwrażliwość na substancję czynną',
      'wzrost zachorowań na grypę o 12%',
      '| depresja | 120 |',
      'w skali Barthel uzyskały 0–40 pkt',
    ],
  );
  // Seria 4, zdrowie: objawy i urazy przy osobie, stan funkcjonalny, nietrzeźwość, leczenie jako zdarzenie,
  // zalecenie lekarza i teksty po angielsku; te same słowa w przepisie, szkoleniu, technice i statystyce zostają.
  str(
    'Pani Zając ma odleżyny i nietrzymanie moczu. Syn ma napady paniki. Pan Gołąb nie widzi na prawe oko po zakrzepie żyły środkowej siatkówki. Ojciec nie orientuje się w czasie.',
    [
      'odleżyny',
      'nietrzymanie moczu',
      'napady paniki',
      'nie widzi na prawe oko',
      'zakrzepie żyły środkowej siatkówki',
      'nie orientuje się w czasie',
    ],
    ['Pani', 'Syn ma', 'Ojciec'],
  );
  str(
    'Oskarżony uderzył ją pięścią w twarz, powodując złamanie kości nosa. Mąż po powrocie z pracy pod wpływem alkoholu wszczął awanturę. Syn jest bezrobotny; czuć od niego alkohol.',
    ['złamanie kości nosa', 'pod wpływem alkoholu', 'czuć od niego alkohol'],
    ['uderzył ją pięścią w twarz', 'wszczął awanturę', 'bezrobotny'],
  );
  str(
    'Przyjmuję stale pregabalinę i dwa razy w tygodniu chodzę na fizjoterapię. Jestem po 3 miesiącach rehabilitacji. Lekarz prowadzący zalecił mi unikanie dźwigania i długiej jazdy samochodem.',
    [
      'pregabalinę',
      'fizjoterapię',
      'po 3 miesiącach rehabilitacji',
      'unikanie dźwigania i długiej jazdy samochodem',
    ],
    ['Przyjmuję stale', 'Lekarz prowadzący'],
  );
  str(
    'He walks only with the walker, after the hip fracture. He also had pressure sores last winter. I gave him Ketonal at 18:00.',
    ['walks only with the walker', 'hip fracture', 'pressure sores', 'Ketonal'],
    ['last winter', 'at 18:00'],
  );
  neg(
    'Pieluchomajtki dla osób z nietrzymaniem moczu refunduje NFZ. Szkolenie dla opiekunów: odleżyny i ich profilaktyka. Drżenie konstrukcji mostu przekroczyło normę. Policja zatrzymała 112 nietrzeźwych kierujących. Kierownik zalecił unikanie nadgodzin w grudniu. Organ nie widzi podstaw do zmiany decyzji.',
    [
      'nietrzymaniem moczu',
      'odleżyny',
      'Drżenie konstrukcji',
      'nietrzeźwych kierujących',
      'unikanie nadgodzin',
      'nie widzi podstaw',
    ],
  );
  // Seria 4, instytucje: siedziba pod nazwą w dwóch wierszach, filia, skrót urzędu, adres wiejski,
  // skrzynki i telefon komórki urzędu, rachunek ośrodka, REGON pod blokiem; ten sam kształt przy osobie zakryty.
  str(
    'POWIATOWY ZESPÓŁ DO SPRAW ORZEKANIA\nO NIEPEŁNOSPRAWNOŚCI W POZNANIU\nul. Słowackiego 8, 60-823 Poznań\n\nPan\nJan Kowalski\nul. Polna 3\n61-001 Poznań',
    ['Jan Kowalski', 'ul. Polna 3', '61-001'],
    ['ul. Słowackiego 8', '60-823 Poznań'],
  );
  str(
    'MIEJSKI OŚRODEK POMOCY SPOŁECZNEJ W RADOMIU\nFilia nr 3, ul. Struga 5, 26-610 Radom\ntel. 48 362 41 70\n\nJan Kowalski\nFilia nr 4\nul. Lipowa 8',
    ['Jan Kowalski', 'ul. Lipowa 8'],
    ['ul. Struga 5', '26-610 Radom', '48 362 41 70'],
  );
  str(
    'WÓJT GMINY GOŁCZA\nGminny Ośrodek Pomocy Społecznej w Gołczy\nGołcza 80, 32-075 Gołcza, tel. 12 388 50 14, gops@golcza.example.pl\nZwroty prosimy kierować na rachunek GOPS nr 17 1020 2892 8050 3175 6638 3860.\nWnioskodawca: Jan Kowalski, zam. Gołcza 12, 32-075 Gołcza',
    ['Jan Kowalski', 'Gołcza 12'],
    ['Gołcza 80', '12 388 50 14', 'gops@golcza.example.pl', '17 1020 2892 8050 3175 6638 3860'],
  );
  str(
    '- zgł. do PPP w Pruszkowie (ul. Działkowa 41) wniosek o diagnozę\n- spotkanie u Pani Nowak (ul. Probostwo 15)\nSprawę prowadzi: Referat Oświaty, Krystyna Gibas, tel. 33 863 92 10 wew. 24, oswiata@jelesnia.example.pl',
    ['Nowak', 'ul. Probostwo 15', 'Krystyna Gibas'],
    ['ul. Działkowa 41', '33 863 92 10 wew. 24', 'oswiata@jelesnia.example.pl'],
  );
  str(
    'PORADNIA PSYCHOLOGICZNO-PEDAGOGICZNA NR 2 W LUBLINIE\nul. Magnoliowa 8, 20-143 Lublin\ntel. 81 466 21 30, e-mail: sekretariat@ppp2.lublin.example.pl\nREGON 617603130\n\nOd: Marta Szymczak <m.szymczak@pcpr-poznan.example.pl>\nDo: Zespół Barier <bariery@pcpr-poznan.example.pl>',
    ['Marta Szymczak', 'm.szymczak@pcpr-poznan.example.pl'],
    ['REGON 617603130', 'bariery@pcpr-poznan.example.pl'],
  );
  neg(
    'Jak wskazał Sąd Najwyższy w wyroku z dnia 11 lipca 2019 r., sygn. akt V KK 293/18, znęcanie się nie wymaga, by każde zachowanie sprawcy osobno stanowiło przestępstwo. Wpłaty na rachunek MZBM: 03 1639 2339 2146 8819 7369 9356.',
    ['V KK 293/18', '03 1639 2339 2146 8819 7369 9356'],
  );
  neg(
    'Pacjent ma prawo odmówić leczenia. Firma jest po 3 miesiącach rehabilitacji finansowej. The building has a wheelchair ramp and a lift. All patients with hip fracture are eligible for the programme. Gorset typu Chêneau refundowany jest przez NFZ do kwoty 4000 zł.',
    [
      'odmówić leczenia',
      'rehabilitacji finansowej',
      'wheelchair ramp',
      'hip fracture',
      'Gorset typu Chêneau',
    ],
  );
  // Dane szczególne (karalność, „Niebieska Karta”, ubezwłasnowolnienie, wyznanie, orientacja, związek
  // zawodowy) tylko jako fakt o konkretnej osobie; przepis, statystyka, szkolenie i nazwa instytucji zostają.
  str(
    'W domu dochodziło do awantur, w związku z czym wszczęto procedurę Niebieskiej Karty. Wobec Jana Nowaka od lutego prowadzona jest procedura „Niebieskie Karty”.',
    ['procedurę Niebieskiej Karty', 'procedura „Niebieskie Karty”'],
    ['W domu dochodziło do awantur', 'od lutego'],
  );
  str(
    'Lucyna Gąsior jest osobą częściowo ubezwłasnowolnioną. Wnoszę o ubezwłasnowolnienie całkowite mojego ojca Zdzisława Głowacza.',
    ['częściowo ubezwłasnowolnioną', 'ubezwłasnowolnienie całkowite', 'Zdzisława Głowacza'],
    ['Wnoszę o'],
  );
  str(
    'Ojciec dzieci, Dariusz Pietrzak, od marca odbywa karę pozbawienia wolności w Zakładzie Karnym w Sieradzu. Pan Kruk był w przeszłości karany za znęcanie się nad rodziną.',
    ['odbywa karę pozbawienia wolności', 'karany za znęcanie się nad rodziną'],
    ['Zakładzie Karnym w Sieradzu', 'Ojciec dzieci'],
  );
  str(
    'I. oskarżonego Krystiana Gąsiora uznaje za winnego popełnienia zarzucanego mu czynu i za to na podstawie art. 207 § 1 kk wymierza mu karę 1 (jednego) roku pozbawienia wolności;',
    [
      'uznaje za winnego popełnienia zarzucanego mu czynu',
      'karę 1 (jednego) roku pozbawienia wolności',
      'Krystiana Gąsiora',
    ],
    ['art. 207 § 1 kk'],
  );
  str(
    'Pani Szpak jest wyznania greckokatolickiego. Pani Mróz jest Świadkiem Jehowy. Mój brat jest gejem.',
    ['wyznania greckokatolickiego', 'Świadkiem Jehowy', 'gejem'],
    ['Pani', 'Mój brat'],
  );
  neg(
    'Rozporządzenie w sprawie procedury „Niebieskie Karty” (Dz.U. 2023 poz. 1870). W 2025 r. w gminie wszczęto 120 procedur „Niebieskie Karty”. Szkolenie: procedura Niebieskiej Karty w praktyce szkoły.',
    ['procedury „Niebieskie Karty”', '120 procedur', 'procedura Niebieskiej Karty w praktyce'],
  );
  neg(
    'Za przestępstwo z art. 207 § 1 kk grozi kara pozbawienia wolności. Osoba karana za przestępstwo umyślne nie może być członkiem zarządu. Kandydat oświadcza, że nie był skazany prawomocnym wyrokiem. Program jest skierowany do osób odbywających karę pozbawienia wolności. Sąd może orzec zakaz kontaktowania się z pokrzywdzonym.',
    [
      'grozi kara pozbawienia wolności',
      'Osoba karana za przestępstwo umyślne',
      'nie był skazany prawomocnym wyrokiem',
      'odbywających karę pozbawienia wolności',
      'zakaz kontaktowania się z pokrzywdzonym',
    ],
  );
  neg(
    'Osoba, która ukończyła lat trzynaście, może być ubezwłasnowolniona całkowicie. WNIOSEK O UBEZWŁASNOWOLNIENIE. W szkole są lekcje religii wyznania prawosławnego. Sala Królestwa Świadków Jehowy jest przy ul. Lipowej. Pracownik, który jest członkiem związku zawodowego, korzysta z ochrony.',
    [
      'ubezwłasnowolniona całkowicie',
      'UBEZWŁASNOWOLNIENIE',
      'wyznania prawosławnego',
      'Świadków Jehowy',
      'członkiem związku zawodowego',
    ],
  );
  // Seria 4, osoby i adresy: tytuł jako kotwica nazwiska spoza słownika, imię w nawiasie, inicjały z tabeli,
  // druk bez dwukropków, sam rok urodzenia przy osobie, adres wiejski, powtórzenia adresu i adres zagraniczny;
  // te same kształty w przepisie, nazwie placówki, ofercie i statystyce zostają.
  str(
    'Wizyty domowe prowadzi dr Lipa, a opinię wydała mgr Kłos psycholog. Umowę rozwiązano z p. A. Grzybem. Rozmowa z p. Kaczmarczyk (Dorota). Żona (Agata) pracuje, mieszka z córką (Zuzia, 7 l.).',
    ['Lipa', 'Kłos', 'A. Grzybem', 'Kaczmarczyk', 'Dorota', 'Agata', 'Zuzia'],
    ['Wizyty domowe prowadzi dr', 'psycholog', '7 l.'],
  );
  str(
    '| Funkcja | Imię i nazwisko | Inicjały |\n| wychowawca | Renata Gil | RG |\n| psycholog | Natalia Kot | NK |\nZdarzenia opisane w notatkach psychologa NK.\n| Obszar | Dostosowanie | Odpowiada |\n| plan dnia | plan | RG, NK |',
    ['Renata Gil', 'Natalia Kot', '| RG |', '| NK |', 'psychologa NK', 'RG, NK'],
    ['| Funkcja | Imię i nazwisko | Inicjały |'],
  );
  str(
    'Imię (imiona) ZENON TADEUSZ Nazwisko GOŁĄB Data urodzenia 19 07 1955 Miejsce urodzenia SKAWINA\nSzymon Formela (ur. 2019), córka Natalia Dudek, ur. 1999 r., urodzonego/ej: 28.09.1979 r.',
    [
      'ZENON TADEUSZ',
      'GOŁĄB',
      '19 07 1955',
      'Szymon Formela',
      '2019',
      'Natalia Dudek',
      '1999',
      '28.09.1979',
    ],
    ['Imię (imiona)', 'Data urodzenia', 'urodzonego/ej:'],
  );
  str(
    'Pani Halina Grzyb, zam. Rajbrot 214, zgłosiła. Matkę ucznia, zamieszkałą w Sopotni Wielkiej 212, powiadomiono.\nAdres: ul. Kawiary 8/12, 62-200 Gniezno\nPo interwencji na Kawiary: sprawca w PDOZ.',
    ['Halina Grzyb', 'Rajbrot 214', 'Sopotni Wielkiej 212', 'ul. Kawiary 8/12', 'na Kawiary'],
    ['Po interwencji', 'sprawca w PDOZ'],
  );
  str(
    'Henryk Pyka (PESEL 71052705656), Kleppingstraße 21, 44135 Dortmund, Niemcy. Pan Andrzej Bąk, zamieszkały w Wielkiej Brytanii (14 Elm Road, Reading RG1 5AB).',
    ['Henryk Pyka', 'Kleppingstraße 21', '44135', 'Andrzej Bąk', '14 Elm Road, Reading RG1 5AB'],
    ['Niemcy', 'zamieszkały w Wielkiej Brytanii'],
  );
  neg(
    'Szpital im. dr. Lipy w Krakowie. p. Dyrektor zatwierdziła plan, zob. p. 3 lit. a. Program obejmuje osoby ur. 1950 i wcześniej, dzieci ur. 2019 – 45. Fundacja „Dobry Start” (Warszawa) prowadzi zajęcia. Konferencja przy Friedrichstraße 43 w Berlinie. 10 Downing Street, London SW1A 2AA. Festyn na Zamkowej Górze.',
    [
      'Szpital im. dr. Lipy',
      'p. Dyrektor',
      'p. 3',
      'ur. 1950 i wcześniej',
      'ur. 2019 – 45',
      '(Warszawa)',
      'Friedrichstraße 43',
      '10 Downing Street',
      'Zamkowej Górze',
    ],
  );
  // Skan po OCR: litera zamiast cyfry (O/o zamiast 0, l zamiast 1) w numerze przy etykiecie, z sumą
  // kontrolną albo w adresie, numer domu z literą OCR w całości; skróty placówki i świadczenia w notatce.
  // Ten sam kształt bez etykiety (kod błędu, kod produktu, przepis, pokój, seria badania) zostaje.
  str(
    'Tożsamość ustalono na podstawie dowodu osobistego CCG l87981, tel. 6O2 l18 437, kom. 79l 6O5 114 lub 5O8 33l 902.\nul. Grunwaldzka 2l1/4, 8O-266 Gdańsk\nos. Słoneczne 4/l2\n33-3OO Nowy Sącz',
    [
      'CCG l87981',
      '6O2 l18 437',
      '79l 6O5 114',
      '5O8 33l 902',
      'Grunwaldzka 2l1/4',
      '8O-266',
      'Słoneczne 4/l2',
      '33-3OO',
    ],
    ['Tożsamość ustalono', 'lub'],
  );
  str(
    'Stawający legitymuje się dowodem osobistym SNE26OOO7, PESEL: 9O0l0l12345, NIP: 5260OOO118, paszport EA l234567.',
    ['SNE26OOO7', '9O0l0l12345', '5260OOO118', 'EA l234567'],
    ['Stawający', 'PESEL:', 'NIP:'],
  );
  str(
    'Pani Nowak przebywała w szpitalu psych. w Morawicy, potem pobierała świadcz. rehabil. z ZUS.',
    ['Nowak', 'szpitalu psych.', 'świadcz. rehabil.'],
    ['Morawicy', 'z ZUS'],
  );
  neg(
    'Kod błędu drukarki: 5O1 2l3 4O5. Model lodówki ZX-4O0, kod produktu 2O-618 w specyfikacji. Dz.U. 2O24 poz. 1O, pokój 1O1. Seria testu 5O2 3l3 444.',
    ['5O1 2l3 4O5', 'ZX-4O0', '2O-618', '2O24 poz. 1O', 'pokój 1O1', 'Seria testu 5O2 3l3 444'],
  );
  neg(
    'Konsultacja z psych. szk. w czwartek. Poradnia psych. przyjmuje we wtorki. świadcz. rehabil. – art. 18 ustawy zasiłkowej.',
    ['psych. szk.', 'Poradnia psych. przyjmuje', 'świadcz. rehabil. – art. 18'],
  );
  // ── Kontrola spójności zbioru ──
  const ids = new Set();
  for (const c of cases) {
    assert(!ids.has(c.id), `zduplikowane id ${c.id}`);
    ids.add(c.id);
    for (const s of c.mustMask) {
      assert(c.text.includes(s), `${c.id}: mustMask "${s}" nie występuje w tekście`);
    }
    for (const s of c.mustKeep) {
      assert(c.text.includes(s), `${c.id}: mustKeep "${s}" nie występuje w tekście`);
    }
  }

  return { seed: SEED, cases };
}

// Uruchomienie bezpośrednie: wypisz statystyki zbioru (szybka kontrola wzrokowa).
if (
  process.argv[1] &&
  import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href
) {
  const { cases } = buildDataset();
  const perCat = new Map();
  for (const c of cases) perCat.set(c.category, (perCat.get(c.category) ?? 0) + 1);
  console.log(`Zbiór ewaluacyjny: ${cases.length} przypadków (seed ${SEED})`);
  for (const [cat, n] of perCat) console.log(`  ${cat}: ${n}`);
  const masks = cases.reduce((a, c) => a + c.mustMask.length, 0);
  const keeps = cases.reduce((a, c) => a + c.mustKeep.length, 0);
  console.log(`  mustMask łącznie: ${masks}, mustKeep łącznie: ${keeps}`);
}
