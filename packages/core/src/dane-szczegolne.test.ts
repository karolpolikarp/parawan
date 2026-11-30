// Dane szczególne poza zdrowiem (passes/sensitive.ts): karalność, „Niebieska Karta”, ubezwłasnowolnienie
// i władza rodzicielska, wyznanie, orientacja, związek zawodowy. Fakt o konkretnej osobie znika, przepis,
// statystyka, szkolenie, nazwa instytucji i oświadczenie o niekaralności zostają.
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const S = '[DANE SZCZEGÓLNE]';
const N = '[IMIĘ I NAZWISKO]';
const Z = '[DANE O ZDROWIU]';

const masked = (cases: Array<[string, string]>): void => {
  for (const [t, want] of cases) expect(redactPII(t).redacted, t).toBe(want);
};
const kept = (cases: string[]): void => {
  for (const t of cases) expect(redactPII(t).redacted, t).not.toContain(S);
};

test('dane szczególne: procedura „Niebieskie Karty” wszczęta albo prowadzona wobec rodziny', () => {
  masked([
    ['Od dwóch lat w domu dochodziło do awantur, w związku z czym wszczęto procedurę Niebieskiej Karty.', `Od dwóch lat w domu dochodziło do awantur, w związku z czym ${S}.`],
    ['komisja rozpatrzyła sprawę jej męża, Mirosława Kaczora, wobec którego od lutego prowadzona jest procedura Niebieskiej Karty.', `komisja rozpatrzyła sprawę jej męża, ${N}, wobec którego od lutego ${S}.`],
    ['4 lutego 2026 r. dyrektor szkoły wszczęła procedurę Niebieskiej Karty.', `4 lutego 2026 r. dyrektor szkoły ${S}.`],
    ['W domu awantury, wszczęta procedura „Niebieskie Karty” przez Posterunek Policji w Czarnej.', `W domu awantury, ${S} przez Posterunek Policji w Czarnej.`],
    ['Pani Nowak jest objęta procedurą Niebieskiej Karty.', `Pani ${N} jest ${S}.`],
    ['Założono Niebieską Kartę.', `${S}.`],
    ['uwagi: starsza osoba leżąca, opiekun nadużywa alkoholu. Do rozważenia zgłoszenie do procedury NK – omówić z koordynatorką.', `uwagi: starsza ${Z}, opiekun ${Z}. Do rozważenia ${S} – omówić z koordynatorką.`],
  ]);
  kept([
    'Rozporządzenie Rady Ministrów w sprawie procedury „Niebieskie Karty” (Dz.U. 2023 poz. 1870)',
    'W 2025 r. Zespół Interdyscyplinarny prowadził 34 procedury Niebieskiej Karty.',
    'W 2025 r. w gminie wszczęto 120 procedur „Niebieskie Karty”.',
    'Wobec 12 rodzin wszczęto procedurę Niebieskiej Karty.',
    'Statystyka: wszczęto procedurę „Niebieskie Karty” w 34 rodzinach.',
    'Szkolenie: procedura Niebieskiej Karty w praktyce szkoły',
    'Procedura „Niebieskie Karty” jest wszczynana przez Policję, OPS, GKRPA, oświatę lub ochronę zdrowia.',
    'Wszczęcie procedury Niebieskiej Karty nie wymaga zgody osoby doznającej przemocy.',
    'Zespół interdyscyplinarny prowadzi procedurę „Niebieskie Karty” w trybie ustawy.',
    'Tytuł szkolenia: Jak rozmawiać z rodziną, wobec której wszczęto procedurę Niebieskiej Karty',
    'NIEBIESKA KARTA – A',
    'Informacje zawarte w Niebieskiej Karcie są poufne.',
  ]);
});

test('dane szczególne: ubezwłasnowolnienie i władza rodzicielska konkretnej osoby', () => {
  masked([
    ['Lucyna Gąsior jest osobą częściowo ubezwłasnowolnioną.', `${N} jest osobą ${S}.`],
    ['Postanowieniem Sądu Okręgowego z dnia 12 czerwca 2025 r. Pani Teodozja Szpak została ubezwłasnowolniona całkowicie.', `Postanowieniem Sądu Okręgowego z dnia 12 czerwca 2025 r. Pani ${N} została ${S}.`],
    ['– ubezwłasnowolniona całkowicie postan. SO w Białymstoku z 14.03.2024', `– ${S} postan. SO w Białymstoku z 14.03.2024`],
    ['1. ubezwłasnowolnienie całkowite mojego ojca Zdzisława Głowacza;', `1. ${S} mojego ojca ${N};`],
    ['(o ograniczenie władzy rodzicielskiej Krystiana Gąsiora wobec małoletniej Leny Wróbel)', `(o ${S} ${N} wobec małoletniej ${N})`],
  ]);
  // komórka uwag w wierszu tabeli z osobą
  expect(redactPII('| 1 | Tadeusz Wilk | 55072155774 | ubezwłasnowolniony całkowicie, opiekun prawny: siostra |').redacted).toBe(`| 1 | ${N} | [PESEL] | ${S}, opiekun prawny: siostra |`);
  kept([
    'Osoba, która ukończyła lat trzynaście, może być ubezwłasnowolniona całkowicie (art. 13 § 1 kc).',
    'Wniosek o ubezwłasnowolnienie może złożyć małżonek, krewni w linii prostej oraz rodzeństwo.',
    'WNIOSEK O UBEZWŁASNOWOLNIENIE',
    'Ubezwłasnowolnienie częściowe nie wystarczy.',
    'Sąd może orzec ograniczenie władzy rodzicielskiej (art. 109 kro).',
    'Zgodnie z art. 13 kc ubezwłasnowolnienie całkowite osoby chorej psychicznie orzeka sąd.',
  ]);
});

test('dane szczególne: karalność, odbywanie kary i więzienie przy osobie', () => {
  masked([
    ['Ojciec: Tomasz Gil, obecnie odbywa karę pozbawienia wolności w Zakładzie Karnym w Strzelcach Opolskich', `Ojciec: ${N}, obecnie ${S} w Zakładzie Karnym w Strzelcach Opolskich`],
    ['Pan Kruk był w przeszłości karany za znęcanie się nad rodziną i od jesieni mieszka sam.', `Pan ${N} był ${S} i od jesieni mieszka sam.`],
    ['Chodzi o Pana Norberta Pilarskiego, który według informacji prasowych został prawomocnie skazany za kradzież.', `Chodzi o Pana ${N}, który według informacji prasowych został ${S}.`],
    ['Syn mieszkanki, Pan Mariusz Ostaszewski, przebywa obecnie w zakładzie karnym.', `Syn mieszkanki, Pan ${N}, przebywa obecnie ${S}.`],
    ['Pani K. twierdzi, że on sam napisał z więzienia list.', `Pani ${N} twierdzi, że on sam napisał ${S} list.`],
    ['Ojciec Oskara, Marek Lis, od sierpnia odbywa karę pozbawienia wolności w ZK w Płocku (wyrok za kradzież z włamaniem).', `Ojciec ${N}, ${N}, od sierpnia ${S} w ZK w Płocku (${S}).`],
    // czyn i kara za wtrąceniem z sądem i sygnaturą
    [
      'Oskarżony był uprzednio karany wyrokiem Sądu Rejonowego w Zgierzu z dnia 14 grudnia 2021 r., sygn. akt II K 455/21, za przestępstwo z art. 178a § 1 kk na karę grzywny.',
      `Oskarżony był ${S} wyrokiem Sądu Rejonowego w Zgierzu z dnia 14 grudnia 2021 r., sygn. akt [ZNAK-SPRAWY], ${S}.`,
    ],
    ['Kierowca przyjął mandat karny kredytowany w wysokości 1500 zł.', `Kierowca przyjął ${S} w wysokości 1500 zł.`],
    ['Uczeń jest objęty postępowaniem przed Sądem Rejonowym w Siedlcach, III Wydział Rodzinny i Nieletnich.', `Uczeń jest ${S} przed Sądem Rejonowym w Siedlcach, III Wydział Rodzinny i Nieletnich.`],
  ]);
  expect(redactPII('| 7 | Leszek Kowal | 75061507838 | kurator (Sąd Rejonowy Lublin-Zachód) | dozór kuratora po wyroku za jazdę po alkoholu |').redacted).toBe(`| 7 | ${N} | [PESEL] | kurator (Sąd Rejonowy Lublin-Zachód) | ${S} |`);
  kept([
    'Kandydat oświadcza, że nie był skazany prawomocnym wyrokiem za umyślne przestępstwo.',
    'Oświadczam, że nie byłem karany.',
    'Od kandydata wymaga się, aby nie był karany za przestępstwo umyślne.',
    'Za przestępstwo z art. 207 § 1 kk grozi kara pozbawienia wolności od 3 miesięcy do lat 5.',
    'Osoba karana za przestępstwo umyślne nie może być członkiem zarządu.',
    'Osoby wcześniej karane mogą ubiegać się o zatrudnienie.',
    'kandydat nie może być skazany prawomocnym wyrokiem',
    'Kierowca, który został skazany za jazdę po alkoholu, traci prawo jazdy.',
    'Wyrokiem Sądu Rejonowego w Kielcach nakazano opróżnienie lokalu.',
    'Program „Więzi” jest skierowany do osób odbywających karę pozbawienia wolności.',
    'Skazany odbywa karę w systemie programowanego oddziaływania, jeżeli wyrazi na to zgodę.',
    'Ośrodek prowadzi zajęcia dla osób po wyroku za jazdę po alkoholu.',
    'Jest to wyrok za zniesławienie, który zapadł w sprawie z powództwa prywatnego.',
    'Kara umowna wynosi 0,2% za każdy dzień zwłoki.',
    'Za wykroczenie można nałożyć mandat karny w wysokości do 500 zł.',
    'W przypadku odmowy przyjęcia mandatu karnego sprawa trafia do sądu.',
    'Policja nałożyła 120 mandatów karnych.',
    'Sąd Rejonowy w Pabianicach II Wydział Karny, Kodeks karny, Pomorski Kurator Oświaty.',
  ]);
});

test('dane szczególne: sentencja wyroku karnego, środek karny i opis czynu', () => {
  const t =
    'I. oskarżonego Krystiana Gąsiora uznaje za winnego popełnienia zarzucanego mu czynu i za to na podstawie art. 207 § 1 kk w zw. z art. 11 § 3 kk wymierza mu karę 1 (jednego) roku i 6 (sześciu) miesięcy pozbawienia wolności;\n' +
    'II. na podstawie art. 41a § 1 kk orzeka wobec oskarżonego zakaz kontaktowania się z pokrzywdzoną Natalią Wróbel oraz zakaz zbliżania się do niej na odległość mniejszą niż 50 metrów;';
  expect(redactPII(t).redacted).toBe(
    `I. oskarżonego ${N} ${S} i za to na podstawie art. 207 § 1 kk w zw. z art. 11 § 3 kk wymierza mu ${S};\n` +
      `II. na podstawie art. 41a § 1 kk orzeka wobec oskarżonego ${S} ${N} oraz ${S} na odległość mniejszą niż 50 metrów;`,
  );
  masked([['w okresie od stycznia 2024 r. w Pabianicach znęcał się fizycznie i psychicznie nad swoją konkubiną', `w okresie od stycznia 2024 r. w Pabianicach ${S} nad swoją konkubiną`]]);
  kept([
    'Wymierza się karę pozbawienia wolności od 3 miesięcy do lat 5.',
    'Sąd wymierza karę według swojego uznania, w granicach przewidzianych w ustawie.',
    'Sąd może orzec zakaz kontaktowania się z pokrzywdzonym (art. 41a § 1 kk).',
    'Zgodnie z art. 41a § 1 kk sąd może orzec zakaz zbliżania się do pokrzywdzonego.',
    'W 2024 r. sąd orzekł 45 zakazów zbliżania się do pokrzywdzonych.',
    'Kto znęca się fizycznie lub psychicznie nad osobą najbliższą, podlega karze pozbawienia wolności.',
  ]);
});

test('dane szczególne: wyznanie i praktyka religijna osoby', () => {
  masked([
    ['W pokoju ikony, matka wyznania prawosławnego, syn prosi o wizytę duchownego.', `W pokoju ikony, matka ${S}, syn prosi o wizytę duchownego.`],
    ['Pani Szpak jest wyznania greckokatolickiego. Opiekun prawny wnosi o zapewnienie jej możliwości udziału w nabożeństwach.', `Pani ${N} jest ${S}. Opiekun prawny wnosi o zapewnienie jej możliwości ${S}.`],
    ['Pani Leokadia bardzo chce kaplicy; jest osobą głęboko wierzącą, praktykującą katoliczką.', `Pani ${N} bardzo chce kaplicy; jest ${S}.`],
    ['- Pani Mróz-Kalinowska jest Świadkiem Jehowy i prosiła o inne zajęcia.', `- Pani ${N} jest ${S} i prosiła o inne zajęcia.`],
    ['- rodzina to Świadkowie Jehowy, syn nie chodzi na religię', `- rodzina to ${S}, syn ${S}`],
    ['Wnioskodawczyni nosi chustę z powodów wyznaniowych (islam), zgodnie z art. 29 ustawy.', `Wnioskodawczyni nosi chustę ${S}, zgodnie z art. 29 ustawy.`],
    ['Ojciec ucznia, Robert Sołtysiak, złożył oświadczenie o rezygnacji z lekcji religii dla syna.', `Ojciec ucznia, ${N}, złożył oświadczenie o ${S} dla syna.`],
  ]);
  kept([
    'W szkole organizowane są lekcje religii wyznania prawosławnego.',
    'Na terenie gminy działa parafia wyznania prawosławnego.',
    'Sala Królestwa Świadków Jehowy przy ul. Lipowej',
    'ustawa o gwarancjach wolności sumienia i wyznania',
    'Świadkowie Jehowy odmawiają transfuzji krwi.',
    'Lekcje religii odbywają się we wtorki.',
    'Rodzic może złożyć oświadczenie o rezygnacji z lekcji religii.',
    'Szkoła organizuje lekcje religii i etyki; rezygnacja z lekcji religii wymaga oświadczenia rodzica.',
    'Dom zapewnia mieszkańcom udział w nabożeństwach w kaplicy.',
    'Dyrektor szkoły zapewnia uczniom udział w nabożeństwach szkolnych.',
    'Każdy, kto jest katolikiem, może przystąpić do sakramentu.',
    'Większość mieszkańców gminy to katolicy.',
    'Parafia Ewangelicko-Augsburska w Cieszynie, Kościół Ewangelicko-Augsburski.',
    'Matka wyznania nie zmieniła, choć rodzina na to naciskała.',
  ]);
});

test('dane szczególne: orientacja i przynależność do związku zawodowego', () => {
  masked([
    ['Moja siostra jest lesbijką i boi się reakcji rodziców.', `Moja siostra jest ${S} i boi się reakcji rodziców.`],
    ['Pan Nowak jest członkiem NSZZ „Solidarność” od 2010 r.', `Pan ${N} jest ${S} od 2010 r.`],
  ]);
  kept([
    'Pracownik, który jest członkiem związku zawodowego, korzysta ze szczególnej ochrony.',
    'Związek jest członkiem OPZZ od 2002 r.',
    'Spółka jest członkiem Związku Pracodawców Polskich.',
  ]);
});

test('dane szczególne: wyłączenie typu, własna maska, lista found i idempotencja', () => {
  const t = 'Pan Kruk był w przeszłości karany za kradzież. Pani Szpak jest wyznania greckokatolickiego.';
  const r = redactPII(t);
  expect(r.found.find((f) => f.type === 'DANE-SZCZEGOLNE')?.count).toBe(2);
  expect(redactPII(r.redacted).redacted).toBe(r.redacted);
  expect(redactPII(t, { types: ['IMIE'] }).redacted).toBe(`Pan ${N} był w przeszłości karany za kradzież. Pani ${N} jest wyznania greckokatolickiego.`);
  expect(redactPII(t, { masks: { 'DANE-SZCZEGOLNE': '[UKRYTE]' } }).redacted).toBe(`Pan ${N} był [UKRYTE]. Pani ${N} jest [UKRYTE].`);
});

test('dane szczególne: czas liniowy przy długich odstępach i wielu trafieniach', () => {
  const shapes = [
    (n: number) => `Pan Kruk był${' '.repeat(n)}karany za kradzież`,
    (n: number) => `wszczęto${' '.repeat(n)}procedurę Niebieskiej Karty`,
    (n: number) => `wymierza mu karę ${'x '.repeat(n / 2)}pozbawienia wolności`,
    (n: number) => `| [PESEL] | ${'wyrok za kradzież, '.repeat(n / 20)}|`,
    (n: number) => `Pan Kruk był uprzednio karany ${'x, '.repeat(n / 3)} za przestępstwo`,
    (n: number) => `${'jest wyznania prawosławnego. '.repeat(n / 30)}`,
    (n: number) => `Pracownik, który${' '.repeat(n)}jest członkiem związku zawodowego`,
    (n: number) => 'Pan Kruk był karany za kradzież z art. 278 § 1 kk. '.repeat(n / 50),
    (n: number) => 'wymierza mu karę 2 lat pozbawienia wolności na podstawie art. 207 § 1 kk; '.repeat(n / 70),
  ];
  const time = (s: string): number => {
    const t0 = performance.now();
    redactPII(s, { types: ['DANE-SZCZEGOLNE'] });
    return performance.now() - t0;
  };
  for (const shape of shapes) {
    redactPII(shape(200), { types: ['DANE-SZCZEGOLNE'] });
    const [t1, t4] = bestTimes(time, shape(4000), shape(16000), 6);
    expect(t4 / t1, shape(10).slice(0, 40)).toBeLessThan(6);
  }
}, LIMIT_TESTU_CZASU);
