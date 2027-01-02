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
    [
      'Od dwóch lat w domu dochodziło do awantur, w związku z czym wszczęto procedurę Niebieskiej Karty.',
      `Od dwóch lat w domu dochodziło do awantur, w związku z czym ${S}.`,
    ],
    [
      'komisja rozpatrzyła sprawę jej męża, Mirosława Kaczora, wobec którego od lutego prowadzona jest procedura Niebieskiej Karty.',
      `komisja rozpatrzyła sprawę jej męża, ${N}, wobec którego od lutego ${S}.`,
    ],
    [
      '4 lutego 2026 r. dyrektor szkoły wszczęła procedurę Niebieskiej Karty.',
      `4 lutego 2026 r. dyrektor szkoły ${S}.`,
    ],
    [
      'W domu awantury, wszczęta procedura „Niebieskie Karty” przez Posterunek Policji w Czarnej.',
      `W domu awantury, ${S} przez Posterunek Policji w Czarnej.`,
    ],
    ['Pani Nowak jest objęta procedurą Niebieskiej Karty.', `Pani ${N} jest ${S}.`],
    ['Założono Niebieską Kartę.', `${S}.`],
    [
      'uwagi: starsza osoba leżąca, opiekun nadużywa alkoholu. Do rozważenia zgłoszenie do procedury NK – omówić z koordynatorką.',
      `uwagi: starsza ${Z}, opiekun ${Z}. Do rozważenia ${S} – omówić z koordynatorką.`,
    ],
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
    [
      'Postanowieniem Sądu Okręgowego z dnia 12 czerwca 2025 r. Pani Teodozja Szpak została ubezwłasnowolniona całkowicie.',
      `Postanowieniem Sądu Okręgowego z dnia 12 czerwca 2025 r. Pani ${N} została ${S}.`,
    ],
    [
      '– ubezwłasnowolniona całkowicie postan. SO w Białymstoku z 14.03.2024',
      `– ${S} postan. SO w Białymstoku z 14.03.2024`,
    ],
    [
      '1. ubezwłasnowolnienie całkowite mojego ojca Zdzisława Głowacza;',
      `1. ${S} mojego ojca ${N};`,
    ],
    [
      '(o ograniczenie władzy rodzicielskiej Krystiana Gąsiora wobec małoletniej Leny Wróbel)',
      `(o ${S} ${N} wobec małoletniej ${N})`,
    ],
  ]);
  // komórka uwag w wierszu tabeli z osobą
  expect(
    redactPII(
      '| 1 | Tadeusz Wilk | 55072155774 | ubezwłasnowolniony całkowicie, opiekun prawny: siostra |',
    ).redacted,
  ).toBe(`| 1 | ${N} | [PESEL] | ${S}, opiekun prawny: siostra |`);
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
    [
      'Ojciec: Tomasz Gil, obecnie odbywa karę pozbawienia wolności w Zakładzie Karnym w Strzelcach Opolskich',
      `Ojciec: ${N}, obecnie ${S} w Zakładzie Karnym w Strzelcach Opolskich`,
    ],
    [
      'Pan Kruk był w przeszłości karany za znęcanie się nad rodziną i od jesieni mieszka sam.',
      `Pan ${N} był ${S} i od jesieni mieszka sam.`,
    ],
    [
      'Chodzi o Pana Norberta Pilarskiego, który według informacji prasowych został prawomocnie skazany za kradzież.',
      `Chodzi o Pana ${N}, który według informacji prasowych został ${S}.`,
    ],
    [
      'Syn mieszkanki, Pan Mariusz Ostaszewski, przebywa obecnie w zakładzie karnym.',
      `Syn mieszkanki, Pan ${N}, przebywa obecnie ${S}.`,
    ],
    [
      'Pani K. twierdzi, że on sam napisał z więzienia list.',
      `Pani ${N} twierdzi, że on sam napisał ${S} list.`,
    ],
    [
      'Ojciec Oskara, Marek Lis, od sierpnia odbywa karę pozbawienia wolności w ZK w Płocku (wyrok za kradzież z włamaniem).',
      `Ojciec ${N}, ${N}, od sierpnia ${S} w ZK w Płocku (${S}).`,
    ],
    // czyn i kara za wtrąceniem z sądem i sygnaturą
    [
      'Oskarżony był uprzednio karany wyrokiem Sądu Rejonowego w Zgierzu z dnia 14 grudnia 2021 r., sygn. akt II K 455/21, za przestępstwo z art. 178a § 1 kk na karę grzywny.',
      `Oskarżony był ${S} wyrokiem Sądu Rejonowego w Zgierzu z dnia 14 grudnia 2021 r., sygn. akt [ZNAK-SPRAWY], ${S}.`,
    ],
    [
      'Kierowca przyjął mandat karny kredytowany w wysokości 1500 zł.',
      `Kierowca przyjął ${S} w wysokości 1500 zł.`,
    ],
    [
      'Uczeń jest objęty postępowaniem przed Sądem Rejonowym w Siedlcach, III Wydział Rodzinny i Nieletnich.',
      `Uczeń jest ${S} przed Sądem Rejonowym w Siedlcach, III Wydział Rodzinny i Nieletnich.`,
    ],
  ]);
  expect(
    redactPII(
      '| 7 | Leszek Kowal | 75061507838 | kurator (Sąd Rejonowy Lublin-Zachód) | dozór kuratora po wyroku za jazdę po alkoholu |',
    ).redacted,
  ).toBe(`| 7 | ${N} | [PESEL] | kurator (Sąd Rejonowy Lublin-Zachód) | ${S} |`);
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
  masked([
    [
      'w okresie od stycznia 2024 r. w Pabianicach znęcał się fizycznie i psychicznie nad swoją konkubiną',
      `w okresie od stycznia 2024 r. w Pabianicach ${S} nad swoją konkubiną`,
    ],
  ]);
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
    [
      'W pokoju ikony, matka wyznania prawosławnego, syn prosi o wizytę duchownego.',
      `W pokoju ikony, matka ${S}, syn prosi o wizytę duchownego.`,
    ],
    [
      'Pani Szpak jest wyznania greckokatolickiego. Opiekun prawny wnosi o zapewnienie jej możliwości udziału w nabożeństwach.',
      `Pani ${N} jest ${S}. Opiekun prawny wnosi o zapewnienie jej możliwości ${S}.`,
    ],
    [
      'Pani Leokadia bardzo chce kaplicy; jest osobą głęboko wierzącą, praktykującą katoliczką.',
      `Pani ${N} bardzo chce kaplicy; jest ${S}.`,
    ],
    [
      '- Pani Mróz-Kalinowska jest Świadkiem Jehowy i prosiła o inne zajęcia.',
      `- Pani ${N} jest ${S} i prosiła o inne zajęcia.`,
    ],
    ['- rodzina to Świadkowie Jehowy, syn nie chodzi na religię', `- rodzina to ${S}, syn ${S}`],
    [
      'Wnioskodawczyni nosi chustę z powodów wyznaniowych (islam), zgodnie z art. 29 ustawy.',
      `Wnioskodawczyni nosi chustę ${S}, zgodnie z art. 29 ustawy.`,
    ],
    [
      'Ojciec ucznia, Robert Sołtysiak, złożył oświadczenie o rezygnacji z lekcji religii dla syna.',
      `Ojciec ucznia, ${N}, złożył oświadczenie o ${S} dla syna.`,
    ],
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
    [
      'Moja siostra jest lesbijką i boi się reakcji rodziców.',
      `Moja siostra jest ${S} i boi się reakcji rodziców.`,
    ],
    ['Pan Nowak jest członkiem NSZZ „Solidarność” od 2010 r.', `Pan ${N} jest ${S} od 2010 r.`],
  ]);
  kept([
    'Pracownik, który jest członkiem związku zawodowego, korzysta ze szczególnej ochrony.',
    'Związek jest członkiem OPZZ od 2002 r.',
    'Spółka jest członkiem Związku Pracodawców Polskich.',
  ]);
});

test('dane szczególne: wyłączenie typu, własna maska, lista found i idempotencja', () => {
  const t =
    'Pan Kruk był w przeszłości karany za kradzież. Pani Szpak jest wyznania greckokatolickiego.';
  const r = redactPII(t);
  expect(r.found.find((f) => f.type === 'DANE-SZCZEGOLNE')?.count).toBe(2);
  expect(redactPII(r.redacted).redacted).toBe(r.redacted);
  expect(redactPII(t, { types: ['IMIE'] }).redacted).toBe(
    `Pan ${N} był w przeszłości karany za kradzież. Pani ${N} jest wyznania greckokatolickiego.`,
  );
  expect(redactPII(t, { masks: { 'DANE-SZCZEGOLNE': '[UKRYTE]' } }).redacted).toBe(
    `Pan ${N} był [UKRYTE]. Pani ${N} jest [UKRYTE].`,
  );
});

test('dane szczególne: cały przepis, cały wymiar kary i cała nazwa partii albo związku pod maską', () => {
  masked([
    ['Pan Jan Kos był karany za przestępstwo z art. 286 § 1 kk.', `Pan ${N} był ${S}.`],
    [
      'Pan Jan Kos był karany za kradzież z art. 278 § 1 k.k. w 2019 r.',
      `Pan ${N} był ${S} w 2019 r.`,
    ],
    [
      'Pan Jan Kos został skazany na karę grzywny w wysokości 100 stawek dziennych po 20 zł.',
      `Pan ${N} został ${S}.`,
    ],
    [
      'Pan Jan Kos został skazany na karę 2 lat i 6 miesięcy pozbawienia wolności z warunkowym zawieszeniem jej wykonania na okres 3 lat próby.',
      `Pan ${N} został ${S}.`,
    ],
    ['Pan Jan Kos odbywa karę 1 roku i 6 miesięcy pozbawienia wolności.', `Pan ${N} ${S}.`],
    ['Pan Nowak był skazany na 2 lata pozbawienia wolności w zawieszeniu.', `Pan ${N} był ${S}.`],
    ['Pan Jan Kos jest członkiem partii Prawo i Sprawiedliwość.', `Pan ${N} jest ${S}.`],
    [
      'Wnioskodawczyni jest członkiem partii politycznej Nowa Lewica i prosi o urlop.',
      `Wnioskodawczyni jest ${S} i prosi o urlop.`,
    ],
    ['Jan Kowalski jest członkiem OPZZ i NSZZ.', `${N} jest ${S}.`],
    ['Jan Kowalski jest członkiem partii politycznej.', `${N} jest ${S}.`],
    ['Jan Kowalski był\nkarany za kradzież.', `${N} był\n${S}.`],
    ['| Jan Nowak | 85010112345 | Odbywa karę pozbawienia wolności |', `| ${N} | [PESEL] | ${S} |`],
    ['Dariusz Kowalczyk jest osadzony od lipca 2024.', `${N} jest ${S} od lipca 2024.`],
    [
      'Pan Kowalski, który był skazany za kradzież, przebywa w areszcie śledczym.',
      `Pan ${N}, który był ${S}, przebywa ${S}.`,
    ],
  ]);
  // przynależność partyjna osoby z urzędu jest jawna
  kept(['Poseł Jan Kowalski jest członkiem partii Prawo i Sprawiedliwość.']);
});

test('dane szczególne: zwrot, podmiot rzeczowy, służbowa wizyta w zakładzie i kara dla osoby prawnej zostają jawne', () => {
  kept([
    'Inwestycja jest skazana na sukces.',
    'Strona była skazana na niepowodzenie, bo wniosek wpłynął po terminie.',
    'Kamil jest skazany na korepetycje z matematyki.',
    'Spółka była wielokrotnie karana przez Prezesa UOKiK za wprowadzanie konsumentów w błąd.',
    'Gmina była już karana przez WIOŚ za przekroczenie norm ścieków.',
    'Firma Budimex została już ukarana mandatem karnym przez inspektora PIP.',
    'Kurator był w zakładzie karnym w Sztumie na rozmowie z osadzonym.',
    'Pracownik socjalny był w areszcie śledczym w ramach wywiadu.',
    'Kurator Anna Nowak była w Zakładzie Karnym w Strzelcach na rozmowie z podopiecznym.',
    'Adwokat Jan Kowalski był w areszcie u klienta.',
    'Wychowawca Jan Kowalski był w areszcie śledczym na wizytacji.',
    'Pan Kowalski jest zatrudniony jako strażnik, był w więzieniu codziennie.',
    'Jan Kowalski był w Zakładzie Karnym na praktykach studenckich.',
    'Pracownik jest w ZK od 8:00 do 16:00.',
    'Zmienna wynikowa jest niebinarna, dlatego zastosowano regresję wielomianową.',
    'Klasyfikacja w tym zadaniu jest niebinarna.',
    'Cmentarz jest wyznania rzymskokatolickiego, zarządza nim parafia.',
    'Szkoła jest objęta postępowaniem nadzorczym kuratora oświaty w sprawie nieletnich uczniów.',
    'Dyrektor jest objęty postępowaniem dyscyplinarnym, a sprawa nieletniego ucznia jest w sądzie.',
    'Sąd wymierza karę grzywny do 1500 zł za niestawiennictwo (art. 287 kpk).',
    'Wymierzono karę grzywny w wysokości 500 zł spółce Alfa.',
  ]);
});

test('dane szczególne: przepis, teza orzeczenia, pytanie, warunek, statystyka i szkolenie zostają jawne', () => {
  kept([
    'Zgodnie z ustawą z dnia 23 kwietnia 1964 r. – Kodeks cywilny osoba ubezwłasnowolniona całkowicie nie ma zdolności do czynności prawnych.',
    'Orzeczenie o niepełnosprawności nie jest wydawane dla osoby ubezwłasnowolnionej bez zgody opiekuna.',
    'Wyrok Sądu Najwyższego z dnia 5 maja 2010 r.: osoba ubezwłasnowolniona częściowo może zawrzeć umowę.',
    'Zgodnie z orzecznictwem osoba ubezwłasnowolniona nie może sporządzić testamentu (postanowienie SN z dnia 3.03.2011).',
    'Przepis art. 13 kc: osoba ubezwłasnowolniona całkowicie nie ma zdolności do czynności prawnych, postanowienie sądu.',
    'Pracownik socjalny ustala, czy sprawca znęcał się psychicznie nad domownikami.',
    'Komisja zbada, czy był uprzednio karany sądownie, na podstawie zaświadczenia z KRK.',
    'Lekarz jest katolikiem? Nie ma to znaczenia.',
    'Pracodawca może żądać zaświadczenia, czy pracownik był karany.',
    'Jeżeli kierowca przyjął mandat karny, sprawa się kończy.',
    'Recydywista, który był wcześniej skazany za kradzież, odpowiada surowiej.',
    'W ubiegłym roku w gminie wszczęto procedurę Niebieskiej Karty w 45 przypadkach.',
    'Zespół interdyscyplinarny omówił, w jakich sytuacjach wszczęto procedurę Niebieskiej Karty.',
    'Szkolenie: jak wszczęto procedurę Niebieskiej Karty w gminie.',
    'W 2025 r. wszczęto procedurę Niebieskiej Karty w 120 rodzinach.',
  ]);
});

test('dane szczególne: Niebieska Karta „w sprawie” osoby już w pierwszym przebiegu, found równe liczbie masek', () => {
  for (const t of [
    'W sprawie Jana Kowalskiego założono Niebieską Kartę.',
    'W sprawie Jana Kowalskiego wszczęto procedurę Niebieskiej Karty.',
    'Pan Jan Kowalski jest Świadkiem Jehowy. W sprawie Jana Kowalskiego założono Niebieską Kartę.',
  ]) {
    const r = redactPII(t);
    expect(r.redacted, t).toMatch(/W sprawie \[IMIĘ I NAZWISKO\] \[DANE SZCZEGÓLNE\]\.$/);
    expect(redactPII(r.redacted).redacted, t).toBe(r.redacted);
  }
  const t =
    'Oskarżony był karany wyrokiem Sądu Rejonowego w Zgierzu z dnia 14 grudnia 2021 r., sygn. akt II K 1/21, za przestępstwo z art. 207 § 1 kk na karę grzywny.';
  const r = redactPII(t);
  expect(r.found.find((f) => f.type === 'DANE-SZCZEGOLNE')?.count).toBe(
    r.redacted.split(S).length - 1,
  );
});

test(
  'dane szczególne: czas liniowy przy długich odstępach i wielu trafieniach',
  () => {
    const shapes = [
      (n: number) => `Pan Kruk był${' '.repeat(n)}karany za kradzież`,
      (n: number) => `wszczęto${' '.repeat(n)}procedurę Niebieskiej Karty`,
      (n: number) => `wymierza mu karę ${'x '.repeat(n / 2)}pozbawienia wolności`,
      (n: number) => `| [PESEL] | ${'wyrok za kradzież, '.repeat(n / 20)}|`,
      (n: number) => `Pan Kruk był uprzednio karany ${'x, '.repeat(n / 3)} za przestępstwo`,
      (n: number) => `${'jest wyznania prawosławnego. '.repeat(n / 30)}`,
      (n: number) => `Pracownik, który${' '.repeat(n)}jest członkiem związku zawodowego`,
      (n: number) => 'Pan Kruk był karany za kradzież z art. 278 § 1 kk. '.repeat(n / 50),
      (n: number) =>
        'wymierza mu karę 2 lat pozbawienia wolności na podstawie art. 207 § 1 kk; '.repeat(n / 70),
      // jeden długi wiersz bez „\n”: szukanie końca wiersza tabeli nie może skanować całego tekstu
      (n: number) => 'Pacjent ubezwłasnowolniony. '.repeat(n / 28),
      (n: number) => 'Pacjent ubezwłasnowolniony, mandat karny. '.repeat(n / 42),
      (n: number) =>
        'Pan Kruk był karany za kradzież z art. 278 § 1 kk na karę grzywny. '.repeat(n / 68),
      (n: number) => 'Kurator był w areszcie na rozmowie, a ojciec był w areszcie, '.repeat(n / 61),
      (n: number) => `czy ${'x '.repeat(n / 2)}był karany`,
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
  },
  LIMIT_TESTU_CZASU,
);

test('dane szczególne: kara spoza prawa karnego i rola z umowy albo komentarza zostają jawne', () => {
  kept([
    '2. W 2025 r. Wykonawca, firma ABC Sp. z o.o., był już karany karą umowną za zwłokę w wysokości 12 400 zł.',
    'Wykonawca był karany przez Prezesa UOKiK za naruszenie zbiorowych interesów konsumentów.',
    'Przewoźnik był wielokrotnie karany przez Inspekcję Transportu Drogowego.',
    'Przedsiębiorca był karany za niezłożenie deklaracji VAT.',
    'Drużyna seniorów była karana walkowerem.',
    'Wykonawca robót, Jan Nowak, był karany zakazem ubiegania się o zamówienia.',
    'Pracownica była karana karą upomnienia w 2024 r.; kara uległa zatarciu po roku nienagannej pracy.',
    'Uczeń klasy 7b był karany naganą dyrektora szkoły.',
    'Trener Mariusz Gil był wcześniej karany przez Komisję Dyscyplinarną.',
    'Burmistrz był karany przez RIO upomnieniem.',
    'Sprawca był wcześniej karany – to okoliczność obciążająca (art. 53 k.k.).',
    'Kierowca był karany mandatem karnym – w takim przypadku punkty karne wpisuje się do ewidencji.',
    'W wyroku z 10 maja 2022 r. Sąd Apelacyjny w Łodzi wskazał, że sąd wymierzył karę 3 lat pozbawienia wolności z naruszeniem dyrektyw z art. 53 k.k.',
    'Sąd wymierzył karę 8 miesięcy pozbawienia wolności z warunkowym zawieszeniem jej wykonania na okres 2 lat próby.',
    'Pozbawienie władzy rodzicielskiej jest najdalej idącą ingerencją sądu. Ograniczenie władzy rodzicielskiej rodziców następuje, gdy dobro dziecka jest zagrożone.',
  ]);
  // karalność osoby z nazwy, także przez sąd, zostaje zakryta
  masked([
    ['Pan Jan Nowak był wcześniej karany.', `Pan ${N} był ${S}.`],
    [
      'Pan Jan Nowak był karany przez Sąd Rejonowy w Kutnie.',
      `Pan ${N} był ${S} przez Sąd Rejonowy w Kutnie.`,
    ],
    [
      'Wnoszę o ograniczenie władzy rodzicielskiej ojca małoletniej Zofii.',
      `Wnoszę o ${S} ojca małoletniej Zofii.`,
    ],
  ]);
});

test('dane szczególne: cały czyn, cały wymiar kary z okresem próby i cała nazwa zakładu albo związku pod jedną maską', () => {
  masked([
    [
      'Wywiad środowiskowy: Pan Marek Wilk był skazany na karę 2 lat pozbawienia wolności w zawieszeniu na 4 lata.',
      `Wywiad środowiskowy: Pan ${N} był ${S}.`,
    ],
    [
      'Pan Marek Wilk był skazany na karę 2 lat pozbawienia wolności z warunkowym zawieszeniem jej wykonania na 3 lata.',
      `Pan ${N} był ${S}.`,
    ],
    [
      'Pan Marek Wilk był skazany na karę 10 miesięcy ograniczenia wolności polegającą na wykonywaniu nieodpłatnej kontrolowanej pracy na cele społeczne.',
      `Pan ${N} był ${S}.`,
    ],
    [
      'Były wójt gminy Dmosin został skazany na karę 2 lat pozbawienia wolności w zawieszeniu na 4 lata za przyjęcie korzyści majątkowej.',
      `Były wójt gminy Dmosin został ${S}.`,
    ],
    [
      'Pan Marek Wilk był skazany za znęcanie się nad żoną i dziećmi (art. 207 § 1 kk) na 2 lata pozbawienia wolności.',
      `Pan ${N} był ${S}.`,
    ],
    [
      'Pani Anna Lis była karana grzywną za wykroczenie z art. 119 k.w. (kradzież w sklepie).',
      `Pani ${N} była ${S}.`,
    ],
    [
      'Pan Marek Wilk został skazany wyrokiem Sądu Rejonowego w Sieradzu za przestępstwo z art. 207 § 1 k.k.',
      `Pan ${N} został ${S}.`,
    ],
    ['Pan Marek Wilk jest osadzony w Zakładzie Karnym w Garbalinie.', `Pan ${N} jest ${S}.`],
    ['Pan Adam Kos był karany grzywną w wysokości 300 zł za kradzież.', `Pan ${N} był ${S}.`],
    [
      'Pani Jolanta Lis była karana za wykroczenie z art. 51 § 1 k.w. grzywną w wysokości 500 zł.',
      `Pani ${N} była ${S}.`,
    ],
    [
      'Oskarżonego Jana Nowaka Sąd uznał za winnym. Sąd wymierzył oskarżonemu karę 8 miesięcy pozbawienia wolności z warunkowym zawieszeniem jej wykonania na okres 2 lat próby.',
      `Oskarżonego ${N} Sąd uznał za winnym. Sąd wymierzył oskarżonemu ${S}.`,
    ],
    [
      'Pani Sylwia Duda należy do związku zawodowego NSZZ „Solidarność” od 2010 r.',
      `Pani ${N} należy ${S} od 2010 r.`,
    ],
  ]);
  // „i” przed nowym członem z czasownikiem nie wchodzi do opisu czynu
  masked([
    [
      'Pan Kruk był karany za kradzież i od jesieni mieszka sam.',
      `Pan ${N} był ${S} i od jesieni mieszka sam.`,
    ],
  ]);
});

test('dane szczególne: wyznanie „świadkiem Jehowy” małą literą i rodziny w pierwszej osobie liczby mnogiej', () => {
  masked([
    [
      'Pan Roman Dudek jest świadkiem Jehowy i odmawia transfuzji krwi.',
      `Pan ${N} jest ${S} i odmawia transfuzji krwi.`,
    ],
    [
      'Pan Jan Lis jest wyznania mojżeszowego, a jego żona jest świadkiem Jehowy.',
      `Pan ${N} jest ${S}, a jego żona jest ${S}.`,
    ],
    [
      'Jesteśmy rodziną wyznania prawosławnego. Syn Kacper Lis nie chodzi na religię.',
      `Jesteśmy rodziną ${S}. Syn ${N} ${S}.`,
    ],
  ]);
  kept([
    'Pan Jan Lis był świadkiem zdarzenia.',
    'W szkole są lekcje religii wyznania prawosławnego.',
  ]);
});

test('dane szczególne: urząd ze znacznikiem wizyty, zbiorowość i rzecz w zakładzie karnym to wizyta, nie pobyt osadzonego', () => {
  kept([
    'Minister Sprawiedliwości przebywał w Zakładzie Karnym w Hrubieszowie, gdzie otworzył nową halę produkcyjną.',
    'Starosta był w Areszcie Śledczym w Tarnowie, gdzie podpisano porozumienie o zatrudnieniu skazanych.',
    'Komisja przebywała w Zakładzie Karnym w Sztumie.',
    'Delegacja była w Areszcie Śledczym w Łodzi.',
    'Zespół kontrolny był w Zakładzie Karnym w Sztumie.',
    'Komendant Główny Służby Więziennej był w Zakładzie Karnym w Sztumie.',
    'Transport przebywał w areszcie do rana.',
    'Dokumenty były w zakładzie karnym.',
    'Przesyłka trafiła do aresztu.',
    // zdarzenie urzędowe za miejscem
    'Gość był w Zakładzie Karnym w Sztumie, gdzie odbyła się uroczystość.',
  ]);
  // sam urząd bez znacznika wizyty, osoba nazwana po tytule, czasownik osadzenia albo zwykły podmiot to pobyt osadzonego
  masked([
    ['Wojewoda był w Zakładzie Karnym we Wronkach.', `Wojewoda był ${S}.`],
    ['Poseł przebywał w areszcie śledczym w Krakowie.', `Poseł przebywał ${S}.`],
    ['Biegły był w Zakładzie Karnym w Sztumie.', `Biegły był ${S}.`],
    ['Prezes spółki Jan Nowak przebywa w areszcie śledczym.', `Prezes spółki ${N} przebywa ${S}.`],
    ['Poseł Jan Nowak trafił do aresztu.', `Poseł ${N} trafił ${S}.`],
    ['Poseł jest osadzony od lipca.', `Poseł jest ${S} od lipca.`],
    ['Syn ministra przebywa w areszcie śledczym.', `Syn ministra przebywa ${S}.`],
    [
      'Jan Nowak przebywa w areszcie, gdzie spotkał się z adwokatem.',
      `${N} przebywa ${S}, gdzie spotkał się z adwokatem.`,
    ],
  ]);
});

test('dane szczególne: dwuwyrazowa miejscowość w nazwie zakładu karnego cała pod maską', () => {
  masked([
    [
      'Ojciec dziecka, Jan Nowak, przebywa obecnie w Zakładzie Karnym w Nowym Wiśniczu od lipca 2024 r.',
      `Ojciec dziecka, ${N}, przebywa obecnie ${S} od lipca 2024 r.`,
    ],
    [
      'Jan Nowak przebywa w Zakładzie Karnym w Strzelcach Opolskich i nie może się stawić.',
      `${N} przebywa ${S} i nie może się stawić.`,
    ],
    [
      'Brat jest w Areszcie Śledczym w Białej Podlaskiej, skąd pisze listy.',
      `Brat jest ${S}, skąd pisze listy.`,
    ],
    ['Ojciec przebywa w Zakładzie Karnym w Starej Wsi.', `Ojciec przebywa ${S}.`],
    // jednowyrazowa nazwa nie zjada wyrazu z nowego zdania
    [
      'Jan Nowak przebywa w Zakładzie Karnym w Garbalinie. Matka pracuje.',
      `${N} przebywa ${S}. Matka pracuje.`,
    ],
  ]);
});

test('dane szczególne: osoba nazwana po tytule, okres pobytu i zarzut wskazują osadzonego, nie wizytę', () => {
  masked([
    // tytuł z wielkiej litery tuż przed imieniem albo samo nazwisko po tytule
    ['Poseł Jan Nowak przebywa w areszcie od marca.', `Poseł ${N} przebywa ${S} od marca.`],
    ['Radna Anna Kowalska przebywa w areszcie śledczym.', `Radna ${N} przebywa ${S}.`],
    [
      'Poseł na Sejm Jan Kowalski przebywa w areszcie od marca.',
      `Poseł na Sejm ${N} przebywa ${S} od marca.`,
    ],
    ['Radny Adam Wiśniewski przebywa w Zakładzie Karnym w Sztumie.', `Radny ${N} przebywa ${S}.`],
    ['Poseł Nowak przebywa w areszcie.', `Poseł ${N} przebywa ${S}.`],
    // okres pobytu, zatrzymanie, zarzut albo czyn po „za” przy urzędzie bez nazwiska
    [
      'Burmistrz przebywa w areszcie śledczym od tygodnia, prokuratura postawiła mu zarzuty.',
      `Burmistrz przebywa ${S} od tygodnia, prokuratura postawiła mu zarzuty.`,
    ],
    [
      'Wójt gminy przebywa w areszcie od 3 miesięcy w związku z zarzutem korupcji.',
      `Wójt gminy przebywa ${S} od 3 miesięcy w związku z zarzutem korupcji.`,
    ],
    [
      'Starosta powiatu był w areszcie po zatrzymaniu przez CBA.',
      `Starosta powiatu był ${S} po zatrzymaniu przez CBA.`,
    ],
    [
      'Dziennikarz był w więzieniu przez 2 lata za zniesławienie.',
      `Dziennikarz był ${S} przez 2 lata za zniesławienie.`,
    ],
    [
      'Kierownik budowy przebywa w areszcie śledczym od 5 maja.',
      `Kierownik budowy przebywa ${S} od 5 maja.`,
    ],
    ['Radny przebywa w areszcie od tygodnia.', `Radny przebywa ${S} od tygodnia.`],
    // przedstawiciel ustawowy to rodzic, a osadzony nazwany w grupie wskazuje pobyt
    [
      'Przedstawiciel ustawowy małoletniego przebywa w zakładzie karnym, dlatego wniosek złożyła babcia.',
      `Przedstawiciel ustawowy małoletniego przebywa ${S}, dlatego wniosek złożyła babcia.`,
    ],
    [
      'Grupa przebywała w Zakładzie Karnym w Sztumie, w tym osadzony Jan Kowal.',
      `Grupa przebywała ${S}, w tym osadzony ${N}.`,
    ],
    // zdarzenie za miejscem nie odblokowuje pobytu osadzonego, który nie jest urzędem
    [
      'Ojciec dziecka, Paweł Struś, przebywa w Zakładzie Karnym, gdzie podpisano z nim umowę o pracę.',
      `Ojciec dziecka, ${N}, przebywa ${S}, gdzie podpisano z nim umowę o pracę.`,
    ],
    [
      'Pan Michał Bąk był w areszcie śledczym, gdzie wręczono mu akt oskarżenia.',
      `Pan ${N} był ${S}, gdzie wręczono mu akt oskarżenia.`,
    ],
    [
      'Konkubent przebywał w Zakładzie Karnym w Wronkach w towarzystwie kolegów z celi.',
      `Konkubent przebywał ${S} w towarzystwie kolegów z celi.`,
    ],
    [
      'Ojciec dzieci przebywał w zakładzie karnym, gdzie odbył się konkurs plastyczny dla osadzonych.',
      `Ojciec dzieci przebywał ${S}, gdzie odbył się konkurs plastyczny dla osadzonych.`,
    ],
  ]);
  masked([
    // sama nazwa urzędu po tytule nie jest znacznikiem wizyty
    ['Minister Zdrowia był w Areszcie Śledczym w Łodzi.', `Minister Zdrowia był ${S}.`],
    ['Marszałek Sejmu był w Zakładzie Karnym w Sztumie.', `Marszałek Sejmu był ${S}.`],
  ]);
  kept([
    // urząd w Służbie Więziennej i urzędnik, także nazwany, przy zdarzeniu urzędowym
    'Zastępca Dyrektora Okręgowego Służby Więziennej był w Areszcie Śledczym w Poznaniu.',
    'Pan Minister był w Zakładzie Karnym w Wołowie, gdzie otworzył nową halę.',
    // zbiorowość przez kilka dni to dalej wizyta
    'Komisja przebywała w Zakładzie Karnym w Sztumie od 5 do 7 maja.',
  ]);
  expect(
    redactPII('Minister Jan Nowak był w Zakładzie Karnym w Wołowie, gdzie otworzył nową halę.')
      .redacted,
  ).toBe(`Minister ${N} był w Zakładzie Karnym w Wołowie, gdzie otworzył nową halę.`);
});

test('dane szczególne: numer zakładu i trzywyrazowa miejscowość w nazwie zakładu karnego pod maską', () => {
  masked([
    [
      'Syn Kamil Nowak przebywa w Zakładzie Karnym w Nowym Mieście Lubawskim.',
      `Syn ${N} przebywa ${S}.`,
    ],
    [
      'Syn Kamil Nowak przebywa w Areszcie Śledczym w Nowym Dworze Gdańskim od marca.',
      `Syn ${N} przebywa ${S} od marca.`,
    ],
    [
      'Wnioskodawczyni wskazała, że syn Kamil Nowak przebywa w Zakładzie Karnym nr 2 w Strzelcach Opolskich.',
      `Wnioskodawczyni wskazała, że syn ${N} przebywa ${S}.`,
    ],
    [
      'Brat przebywa w Zakładzie Karnym Nr 1 we Wrocławiu i pisze listy.',
      `Brat przebywa ${S} i pisze listy.`,
    ],
  ]);
});

test('Regresja: zastępca i wicedyrektor to urząd, obecny pobyt urzędnika w areszcie to pobyt osadzonego', () => {
  masked([
    ['Zastępca komendanta trafił do zakładu karnego.', `Zastępca komendanta trafił ${S}.`],
    [
      'Zastępca prezesa Jan Kowalski został osadzony w areszcie śledczym.',
      `Zastępca prezesa ${N} został ${S}.`,
    ],
    ['Wicedyrektor jest osadzony w areszcie śledczym.', `Wicedyrektor jest ${S}.`],
    // obecny pobyt, nazwisko po słowie urzędu, oczekiwanie na proces i czynność procesowa za miejscem
    ['Prezes spółki przebywa w areszcie śledczym.', `Prezes spółki przebywa ${S}.`],
    ['Wójt przebywa w areszcie śledczym w Krakowie.', `Wójt przebywa ${S}.`],
    ['Kierownik budowy przebywa w areszcie śledczym.', `Kierownik budowy przebywa ${S}.`],
    ['Wójt gminy Kowalski przebywa w areszcie.', `Wójt gminy Kowalski przebywa ${S}.`],
    [
      'Poseł Jan Nowak przebywa w areszcie śledczym, gdzie odbyła się jego konfrontacja ze świadkiem.',
      `Poseł ${N} przebywa ${S}, gdzie odbyła się jego konfrontacja ze świadkiem.`,
    ],
    [
      'Poseł Jan Nowak był w areszcie śledczym, gdzie odbyło się jego przesłuchanie.',
      `Poseł ${N} był ${S}, gdzie odbyło się jego przesłuchanie.`,
    ],
    [
      'Komendant policji przebywa w areszcie śledczym, gdzie czeka na proces.',
      `Komendant policji przebywa ${S}, gdzie czeka na proces.`,
    ],
    [
      'Komendant policji był w areszcie śledczym, gdzie czekał na proces.',
      `Komendant policji był ${S}, gdzie czekał na proces.`,
    ],
  ]);
  kept([
    'Wicedyrektor aresztu śledczego zatwierdził plan.',
    'Zastępca Dyrektora Okręgowego Służby Więziennej był w Areszcie Śledczym w Poznaniu.',
    'Komisja przebywa w Zakładzie Karnym w Sztumie.',
  ]);
});

test('Regresja: nazwa miejscowości zakładu karnego bez kropki nie zjada następnego zdania ani osoby', () => {
  masked([
    [
      'Brat przebywa w Areszcie Śledczym w Białej Podlaskiej Sąd odmówił zwolnienia.',
      `Brat przebywa ${S} Sąd odmówił zwolnienia.`,
    ],
    [
      'Brat przebywa w Areszcie Śledczym w Kamieniu Pomorskim Wiceminister odwiedził.',
      `Brat przebywa ${S} Wiceminister odwiedził.`,
    ],
    [
      'Brat przebywa w Areszcie Śledczym w Strzelcach Opolskich Zakład odmówił.',
      `Brat przebywa ${S} Zakład odmówił.`,
    ],
    [
      'Syn przebywa w Areszcie Śledczym w Białymstoku Kowalskiej Anny nie zna.',
      `Syn przebywa ${S} ${N} nie zna.`,
    ],
    [
      'Syn przebywa w Areszcie Śledczym w Białymstoku Kowalskiej Annie przekazano list.',
      `Syn przebywa ${S} ${N} przekazano list.`,
    ],
  ]);
});

test('Regresja v0.50.0: urząd w podmiocie bez znacznika wizyty to pobyt osadzonego', () => {
  masked([
    // okres pobytu bez „przez” i inne zapisy okresu
    ['Radny był w areszcie przez pół roku.', `Radny był ${S} przez pół roku.`],
    ['Burmistrz był w areszcie śledczym 3 miesiące.', `Burmistrz był ${S} 3 miesiące.`],
    ['Radna była w areszcie śledczym kilka tygodni.', `Radna była ${S} kilka tygodni.`],
    ['Prezes był w więzieniu 5 lat.', `Prezes był ${S} 5 lat.`],
    ['Radny gminy był w więzieniu półtora roku.', `Radny gminy był ${S} półtora roku.`],
    ['Senator był w więzieniu w latach 2010-2012.', `Senator był ${S} w latach 2010-2012.`],
    ['Prezes był w areszcie do 15 maja.', `Prezes był ${S} do 15 maja.`],
    ['Wójt gminy był w areszcie 48 godzin.', `Wójt gminy był ${S} 48 godzin.`],
    ['Prezes był w areszcie do czasu rozprawy.', `Prezes był ${S} do czasu rozprawy.`],
    // zwolnienie albo wyjście z zakładu za miejscem, areszt tymczasowy jako środek
    [
      'Poseł przebywał w areszcie, a następnie został zwolniony.',
      `Poseł przebywał ${S}, a następnie został zwolniony.`,
    ],
    ['Radny był w więzieniu, skąd wyszedł po roku.', `Radny był ${S}, skąd wyszedł po roku.`],
    [
      'Radny był w więzieniu, a po wyjściu wrócił do rady.',
      `Radny był ${S}, a po wyjściu wrócił do rady.`,
    ],
    [
      'Prezes spółki był w areszcie, skąd pisał listy do żony.',
      `Prezes spółki był ${S}, skąd pisał listy do żony.`,
    ],
    [
      'Prezes był w areszcie, skąd wyszedł po wpłaceniu poręczenia.',
      `Prezes był ${S}, skąd wyszedł po wpłaceniu poręczenia.`,
    ],
    ['Radny był w areszcie tymczasowym.', `Radny był ${S} tymczasowym.`],
    // przyczyna w zdaniu podrzędnym albo po „z powodu”
    ['Komendant był w areszcie, ponieważ pobił żonę.', `Komendant był ${S}, ponieważ pobił żonę.`],
    ['Komendant był w areszcie, gdyż pobił żonę.', `Komendant był ${S}, gdyż pobił żonę.`],
    ['Komendant był w areszcie, bo pobił żonę.', `Komendant był ${S}, bo pobił żonę.`],
    ['Poseł był w areszcie z powodu długów.', `Poseł był ${S} z powodu długów.`],
    // nazwisko-rzeczownik albo samo imię po tytule
    ['Poseł Sroka był w areszcie.', `Poseł Sroka był ${S}.`],
    ['Prezes Wrona był w areszcie.', `Prezes Wrona był ${S}.`],
    ['Radny Kos był w areszcie.', `Radny Kos był ${S}.`],
    ['Prezes Lipa był w areszcie.', `Prezes Lipa był ${S}.`],
    ['Poseł Jan był w areszcie.', `Poseł Jan był ${S}.`],
  ]);
  masked([
    // bez znacznika wizyty: rozmowa, plan na później, krótki pobyt, przyczyna bez czynu i sama nazwa urzędu
    [
      'Starosta był w Areszcie Śledczym w Iławie, gdzie rozmawiał z osobami odpowiadającymi za organizację.',
      `Starosta był ${S}, gdzie rozmawiał z osobami odpowiadającymi za organizację.`,
    ],
    [
      'Wojewoda był w Zakładzie Karnym w Iławie, a za tydzień odwiedzi szpital.',
      `Wojewoda był ${S}, a za tydzień odwiedzi szpital.`,
    ],
    ['Minister był w areszcie 2 dni temu.', `Minister był ${S} 2 dni temu.`],
    ['Minister był w areszcie 3 godziny.', `Minister był ${S} 3 godziny.`],
    [
      'Minister był w areszcie, skąd wyszedł po godzinie.',
      `Minister był ${S}, skąd wyszedł po godzinie.`,
    ],
    [
      'Minister był w areszcie, ponieważ chciał zobaczyć warunki.',
      `Minister był ${S}, ponieważ chciał zobaczyć warunki.`,
    ],
    ['Prezydent Lublina był w areszcie.', `Prezydent Lublina był ${S}.`],
    ['Burmistrz Gniezna był w areszcie.', `Burmistrz Gniezna był ${S}.`],
    ['Kierownik Ośrodka był w areszcie śledczym.', `Kierownik Ośrodka był ${S}.`],
    ['Prezes Sądu był w areszcie.', `Prezes Sądu był ${S}.`],
    ['Prezes Banku był w areszcie.', `Prezes Banku był ${S}.`],
    ['Minister Spraw Wewnętrznych był w areszcie.', `Minister Spraw Wewnętrznych był ${S}.`],
    ['Biegła Sądowa była w areszcie.', `Biegła Sądowa była ${S}.`],
    // znacznik wizyty nie odblokowuje pobytu ze znakiem osadzenia
    [
      'Poseł był w areszcie przez 2 lata, gdzie spotkał się z dyrekcją.',
      `Poseł był ${S} przez 2 lata, gdzie spotkał się z dyrekcją.`,
    ],
    [
      'Wojewoda był w areszcie, gdzie wręczono mu akt oskarżenia.',
      `Wojewoda był ${S}, gdzie wręczono mu akt oskarżenia.`,
    ],
    [
      'Starosta był w areszcie, gdzie podpisał protokół przesłuchania.',
      `Starosta był ${S}, gdzie podpisał protokół przesłuchania.`,
    ],
  ]);
  kept([
    // znacznik wizyty albo czynności urzędowej w zdaniu, także przed miejscem
    'Wojewoda był w Zakładzie Karnym w Iławie, gdzie podziękował funkcjonariuszom za współpracę.',
    'Minister był w Zakładzie Karnym w Iławie, gdzie dziękował za służbę.',
    'Minister był w Zakładzie Karnym w Sztumie z okazji jubileuszu.',
    'Wiceminister z wizytą był w Areszcie Śledczym w Łodzi.',
    'Poseł był w Areszcie Śledczym w Łodzi w ramach kontroli poselskiej.',
    'Wojewoda był w Zakładzie Karnym w Iławie w towarzystwie dyrektora okręgowego.',
    'Senator był w Zakładzie Karnym w Iławie, gdzie spotkał się z funkcjonariuszami.',
    // zbiorowość
    'Komisja Europejska była w areszcie.',
    'Delegacja była w areszcie, a następnie została zwolniona.',
  ]);
});

test('Regresja: czynność, którą wykonuje też osadzony, nie jest znacznikiem wizyty urzędu', () => {
  masked([
    // podpisanie, podziękowanie i wręczenie dotyczące sprawy osoby
    [
      'Radny Jan Kowal przebywał w areszcie śledczym, gdzie podpisał pełnomocnictwo dla obrońcy.',
      `Radny ${N} przebywał ${S}, gdzie podpisał pełnomocnictwo dla obrońcy.`,
    ],
    [
      'Burmistrz Jan Kowal był w Areszcie Śledczym w Radomiu, gdzie podpisał upoważnienie dla adwokata.',
      `Burmistrz ${N} był ${S}, gdzie podpisał upoważnienie dla adwokata.`,
    ],
    [
      'Prezes Jan Kowal był w areszcie, gdzie podziękował rodzinie za wsparcie.',
      `Prezes ${N} był ${S}, gdzie podziękował rodzinie za wsparcie.`,
    ],
    [
      'Wójt Jan Nowak był w Areszcie Śledczym w Kielcach, gdzie wręczono mu postanowienie prokuratora.',
      `Wójt ${N} był ${S}, gdzie wręczono mu postanowienie prokuratora.`,
    ],
    // spotkanie z jednym urzędnikiem zakładu i konwój funkcjonariuszy
    [
      'Radny Jan Kowal był w Zakładzie Karnym w Sztumie i spotkał się z dyrektorem w sprawie warunkowego przedterminowego zwolnienia.',
      `Radny ${N} był ${S} i spotkał się z dyrektorem w sprawie warunkowego przedterminowego zwolnienia.`,
    ],
    [
      'Wójt Jan Kowal był w areszcie w towarzystwie funkcjonariusza, który doprowadził go na rozprawę.',
      `Wójt ${N} był ${S} w towarzystwie funkcjonariusza, który doprowadził go na rozprawę.`,
    ],
    [
      'Wójt Jan Nowak przebywał w Areszcie Śledczym w Radomiu i na rozprawę został doprowadzony w towarzystwie funkcjonariuszy.',
      `Wójt ${N} przebywał ${S} i na rozprawę został doprowadzony w towarzystwie funkcjonariuszy.`,
    ],
    [
      'Burmistrz Jan Kowal przebywał w zakładzie karnym w towarzystwie funkcjonariusza.',
      `Burmistrz ${N} przebywał ${S} w towarzystwie funkcjonariusza.`,
    ],
    // inna dana szczególna w tym samym zdaniu przeważa znacznik wizyty
    [
      'Radny Gminy przebywał w Zakładzie Karnym w Wronkach z okazji świąt, a obecnie odbywa karę.',
      `Radny Gminy przebywał ${S} z okazji świąt, a obecnie ${S}.`,
    ],
    [
      'Wójt przebywał w Areszcie Śledczym w Poznaniu z okazji świąt, gdzie odbywał karę.',
      `Wójt przebywał ${S} z okazji świąt, gdzie ${S}.`,
    ],
  ]);
  kept([
    // czynność gościa: bezosobowe podpisanie porozumienia, wręczenie przez gościa, spotkanie z gronem
    'Starosta był w Areszcie Śledczym w Tarnowie, gdzie podpisano porozumienie o zatrudnieniu skazanych.',
    'Minister był w Zakładzie Karnym w Iławie, gdzie wręczył odznaczenia funkcjonariuszom.',
    'Senator był w Zakładzie Karnym w Iławie, gdzie spotkał się z dyrekcją.',
    'Wojewoda był w Zakładzie Karnym w Iławie w towarzystwie komendanta.',
  ]);
});

test('dane szczególne: opieka prawna nad dorosłym ujawnia ubezwłasnowolnienie, opieka nad dzieckiem zostaje jawna', () => {
  masked([
    // łącznik z zakrytym ubezwłasnowolnieniem w zdaniu albo z dorosłym podopiecznym
    [
      'Do tego brat Ani, Piotrek Rogala, ubezwłasnowolniony całkowicie od 2019 – Ania jest jego opiekunem prawnym, stąd wyjazdy do DPS.',
      `Do tego brat ${N}, ${N}, ${S} od 2019 – ${N} jest jego ${S}, stąd wyjazdy do DPS.`,
    ],
    ['Jan Kowalski jest opiekunem prawnym brata.', `${N} jest ${S} brata.`],
    [
      'Pani Anna Nowak jest opiekunką prawną matki, Pani Zofii Nowak.',
      `Pani ${N} jest ${S} matki, Pani ${N}.`,
    ],
    ['Pan Adam Lis sprawuje opiekę prawną nad ojcem.', `Pan ${N} sprawuje ${S} nad ojcem.`],
    // ustanowienie opiekuna przez sąd, także w szyku odwrotnym i we wniosku
    [
      'Postanowieniem z dnia 4 września 2025 r. ustanowiono opiekuna prawnego dla Jana Nowaka.',
      `Postanowieniem z dnia 4 września 2025 r. ${S} dla ${N}.`,
    ],
    [
      'Postanowieniem Sądu Rejonowego z dnia 4 września 2025 r. na opiekuna prawnego ustanowiono wnuka, Pana Bartłomieja Gila.',
      `Postanowieniem Sądu Rejonowego z dnia 4 września 2025 r. ${S} wnuka, Pana ${N}.`,
    ],
    [
      'Wnoszę o ustanowienie opiekuna prawnego dla mojego brata Piotra Rogali.',
      `Wnoszę o ${S} dla mojego brata ${N}.`,
    ],
  ]);
  kept([
    // dziecko jako podopieczny albo w zdaniu, krewny, który bywa dzieckiem, sam zaimek bez znaku dorosłości
    'Pani Anna Nowak jest opiekunem prawnym małoletniego Kacpra.',
    'Babcia jest opiekunem prawnym wnuczki.',
    'Ania jest jej opiekunem prawnym.',
    'Sąd ustanowił opiekuna prawnego dla małoletniej Zuzanny Nowak.',
    // rola w druku i w piśmie, przepis, osoba ogólna i inny rodzaj opiekuna
    'Rodzic lub opiekun prawny dziecka składa wniosek w sekretariacie.',
    'Opiekun prawny wnosi o zapewnienie jej możliwości udziału w nabożeństwach.',
    'Dla osoby ubezwłasnowolnionej całkowicie sąd ustanawia opiekuna prawnego.',
    'Sąd ustanowił opiekuna prawnego dla osoby ubezwłasnowolnionej, co wynika z art. 13 kc.',
    'Jan Kowalski jest opiekunem praktyk studenckich.',
  ]);
});

test('dane szczególne: piecza zastępcza wobec konkretnego dziecka, instytucja i przepis jawne', () => {
  masked([
    [
      'Postanowieniem z dnia 3 marca 2026 r. umieszczono małoletnią Zuzannę Nowak w rodzinie zastępczej.',
      `Postanowieniem z dnia 3 marca 2026 r. umieszczono małoletnią ${N} ${S}.`,
    ],
    [
      'Małoletni Kacper Nowak przebywa w pieczy zastępczej od 2024 r.',
      `Małoletni ${N} przebywa ${S} od 2024 r.`,
    ],
    [
      'Syn przebywa obecnie w placówce opiekuńczo-wychowawczej w Gnieźnie.',
      `Syn przebywa obecnie ${S} w Gnieźnie.`,
    ],
    ['Córka została umieszczona w rodzinnym domu dziecka.', `Córka została umieszczona ${S}.`],
    [
      'Wnioskodawczyni Beata Świerczek-Adamus pełni funkcję rodziny zastępczej.',
      `Wnioskodawczyni ${N} pełni funkcję ${S}.`,
    ],
    // komórka w wierszu tabeli z osobą
    [
      '| Antoni Grzelak | 85010112345 | piecza zastępcza | 160 |',
      `| ${N} | [PESEL] | ${S} | 160 |`,
    ],
  ]);
  kept([
    // statystyka, instytucja, ustawa, kryterium ustawowe, wniosek bez rozstrzygnięcia i przepis
    'W 2025 r. umieszczono 45 dzieci w pieczy zastępczej.',
    'Powiatowe Centrum Pomocy Rodzinie organizuje pieczę zastępczą na terenie powiatu.',
    'Ustawa o wspieraniu rodziny i systemie pieczy zastępczej reguluje zasady.',
    'Komisja uwzględniła objęcie kandydata pieczą zastępczą jako kryterium.',
    'Uczestniczka wniosła o oddalenie wniosku o umieszczenie dzieci w pieczy zastępczej.',
    'Dziecko umieszczone w pieczy zastępczej ma prawo do kontaktu z rodzicami.',
    'Placówka Opiekuńczo-Wychowawcza nr 2 w Gnieźnie zatrudnia pedagogów.',
    'Rodzina zastępcza otrzymuje świadczenie na pokrycie kosztów utrzymania dziecka.',
    'Kryteria: piecza zastępcza, wielodzietność, niepełnosprawność.',
  ]);
});

test('dane szczególne: Niebieska Karta z nazwą przed czasownikiem to zdarzenie wobec rodziny', () => {
  masked([
    [
      'W marcu Niebieska Karta została założona przez dzielnicowego.',
      `W marcu ${S} przez dzielnicowego.`,
    ],
    [
      'Procedura Niebieskiej Karty została wszczęta wobec niego w lutym.',
      `${S} wobec niego w lutym.`,
    ],
    ['Procedura „Niebieskie Karty” została zakończona w czerwcu.', `${S} w czerwcu.`],
    [
      'Formularz „Niebieska Karta – A” został sporządzony przez policjanta.',
      `Formularz ${S} przez policjanta.`,
    ],
    // osoba między nazwą a czasownikiem zostaje dla przebiegu osób
    [
      'Niebieska Karta wobec Pana Jana Kowalskiego została wszczęta 3 maja.',
      `${S} wobec Pana ${N} została wszczęta 3 maja.`,
    ],
  ]);
  kept([
    'NIEBIESKA KARTA – A',
    'Niebieska Karta została wprowadzona w 1998 r.',
    'Procedura Niebieskiej Karty została uregulowana w rozporządzeniu.',
    'Jeżeli Niebieska Karta została założona, zespół zwołuje grupę diagnostyczno-pomocową.',
    'W 2025 r. Niebieska Karta została założona w 45 rodzinach.',
    'Czy Niebieska Karta została założona?',
    'Procedura Niebieskiej Karty jest wszczynana przez wypełnienie formularza.',
  ]);
});

test('Regresja: opieka prawna nad dorosłym w szyku odwrotnym, w zdaniu względnym, w dopowiedzeniu i przy „ma opiekuna”', () => {
  masked([
    [
      'Opiekunem prawnym Pana Stefana Kozła jest jego córka Iwona.',
      `${S} Pana ${N} jest jego córka ${N}.`,
    ],
    ['Opiekunem prawnym Pana Piotra Rogali jest jego matka.', `${S} Pana ${N} jest jego matka.`],
    ['Opiekunem prawnym Pana Jana Nowaka jest syn Piotr.', `${S} Pana ${N} jest syn ${N}.`],
    [
      'Pani Maria Kowal, której opiekunem prawnym jest syn Adam, mieszka w DPS.',
      `Pani ${N}, której ${S} jest syn ${N}, mieszka w DPS.`,
    ],
    ['Pan Stefan Kozieł ma ustanowionego opiekuna prawnego.', `Pan ${N} ma ustanowionego ${S}.`],
    [
      'Pan Stefan Kozieł posiada opiekuna prawnego w osobie córki.',
      `Pan ${N} posiada ${S} w osobie córki.`,
    ],
    [
      'Pan Adam Kowal – opiekun prawny Pani Marii Kowal – złożył wniosek o umieszczenie w DPS.',
      `Pan ${N} – ${S} Pani ${N} – złożył wniosek o umieszczenie w DPS.`,
    ],
    [
      'Pan Zbigniew Kowal pełni funkcję opiekuna prawnego pani Marii Kowal.',
      `Pan ${N} pełni ${S} pani ${N}.`,
    ],
  ]);
  kept([
    // dziecko jako podopieczny albo w zdaniu, brak znaku dorosłości, osoba ogólna
    'Opiekunem prawnym dziecka jest matka.',
    'Opiekunem prawnym wnuczki jest babcia.',
    'Opiekunem prawnym małoletniego jest jego matka.',
    'Opiekunem prawnym jest rodzic lub opiekun.',
    'Opiekunem prawnym osoby ubezwłasnowolnionej jest zwykle ktoś z rodziny.',
    'Dziecko, którego opiekunem prawnym jest Pani Nowak, chodzi do szkoły.',
    'Uczeń, którego opiekunem prawnym jest Pan Nowak, otrzymał stypendium.',
    'Dziecko ma opiekuna prawnego.',
    'Każda osoba ubezwłasnowolniona całkowicie ma opiekuna prawnego.',
    'Pani Kowalska ma opiekuna prawnego dla syna.',
  ]);
});

test('Regresja: piecza zastępcza w liczbie mnogiej i z bezokolicznikiem przy osobie, z rodzajem pieczy, druk z kryterium jawny', () => {
  masked([
    [
      'Dzieci państwa Kowalskich zostały umieszczone w pieczy zastępczej postanowieniem Sądu Rejonowego.',
      `Dzieci państwa ${N} zostały umieszczone ${S} postanowieniem Sądu Rejonowego.`,
    ],
    [
      'Dzieci Pani Ewy Mazur przebywają w rodzinie zastępczej.',
      `Dzieci Pani ${N} przebywają ${S}.`,
    ],
    [
      'Dzieci: Kacper (lat 7) i Zosia (lat 4) przebywają w rodzinie zastępczej od 2024 r.',
      `Dzieci: ${N} (lat 7) i ${N} (lat 4) przebywają ${S} od 2024 r.`,
    ],
    [
      'Sąd postanowił umieścić małoletnią Julię Kowal w rodzinie zastępczej.',
      `Sąd postanowił umieścić małoletnią ${N} ${S}.`,
    ],
    [
      'Małoletni Kacper Nowak przebywa w rodzinnej pieczy zastępczej od 2024 r.',
      `Małoletni ${N} przebywa ${S} od 2024 r.`,
    ],
    [
      'Małoletni Kacper Nowak przebywa w instytucjonalnej pieczy zastępczej od 2024 r.',
      `Małoletni ${N} przebywa ${S} od 2024 r.`,
    ],
  ]);
  kept([
    // liczba mnoga i bezokolicznik bez osoby, kryterium i pytanie druku, statystyka
    'Dzieci zostały umieszczone w rodzinnej pieczy zastępczej.',
    'Dzieci przebywają w pieczy zastępczej do czasu uregulowania sytuacji prawnej.',
    'Sąd może umieścić dziecko w pieczy zastępczej.',
    'W 2025 r. dzieci z 12 rodzin przebywały w rodzinie zastępczej.',
    'Kryterium: dziecko przebywa w pieczy zastępczej (TAK/NIE)',
    'Dziecko przebywa w pieczy zastępczej (TAK/NIE)',
    'Kryterium: dziecko przebywa w pieczy zastępczej',
    'Warunek: dziecko przebywa w rodzinie zastępczej od co najmniej roku.',
  ]);
});

test('Regresja: Niebieska Karta w statystyce za datą, w liczniku i w zaleceniu ogólnym jawna, przy osobie zakryta', () => {
  masked([
    [
      'Wobec Pani Ewy Nowak Niebieska Karta została założona w 2024 r.',
      `Wobec Pani ${N} ${S} w 2024 r.`,
    ],
    [
      'Wobec rodziny Nowaków Niebieska Karta została założona 3 razy.',
      `Wobec rodziny ${N} ${S} 3 razy.`,
    ],
  ]);
  kept([
    'Niebieska Karta została założona w 2024 r. w 45 przypadkach na terenie gminy.',
    'Niebieska Karta została założona w 2023 r. 201 razy, w 2024 r. 187 razy.',
    'W sprawozdaniu podano, że procedura „Niebieskie Karty” została wszczęta w 2024 r. w 45 przypadkach.',
    'Procedura „Niebieskie Karty” została zakończona w 2025 r. w 41 przypadkach.',
    'Procedura „Niebieskie Karty” została wszczęta w 2025 r. 58 razy.',
    'Liczba przypadków, w których Niebieska Karta została założona przez Policję: 120.',
    'W tabeli przedstawiono, ile razy Niebieska Karta została założona przez poszczególne służby.',
    'Zespół zaleca, aby w każdym przypadku, gdy Niebieska Karta została założona, informować pedagoga szkolnego.',
  ]);
});

test('Regresja: cel wizyty w zakładzie przegrywa z silnym znakiem osadzenia podmiotu, warunkowe zwolnienie to znak osadzenia', () => {
  masked([
    [
      'Poseł był w areszcie z wizytą, gdzie przedstawiono mu zarzuty.',
      `Poseł był ${S} z wizytą, gdzie przedstawiono mu zarzuty.`,
    ],
    [
      'Jan Nowak był w areszcie na przesłuchaniu, gdzie usłyszał zarzuty.',
      `${N} był ${S} na przesłuchaniu, gdzie usłyszał zarzuty.`,
    ],
    [
      'Senator był w Zakładzie Karnym w Iławie, gdzie spotkał się z dyrekcją w sprawie warunkowego przedterminowego zwolnienia.',
      `Senator był ${S}, gdzie spotkał się z dyrekcją w sprawie warunkowego przedterminowego zwolnienia.`,
    ],
  ]);
  kept([
    // znak osadzenia innej osoby (zdanie względne, wizyta u osadzonego), sam cel „na przesłuchaniu”, okres przy stażu
    'Poseł był w areszcie z wizytą u syna, któremu przedstawiono zarzuty.',
    'Jan Nowak był w areszcie na przesłuchaniu.',
    'Jan Kowalski był w Zakładzie Karnym na stażu przez 3 miesiące.',
    // liczba mnoga to temat, nie osoba
    'Senator był w Zakładzie Karnym w Iławie, gdzie spotkał się z dyrekcją w sprawie warunkowych przedterminowych zwolnień.',
  ]);
  expect(redactPII('Matka była w areszcie na widzeniu z synem, który odbywa karę.').redacted).toBe(
    'Matka była w areszcie na widzeniu z synem, który [DANE SZCZEGÓLNE].',
  );
});

test('dane szczególne: karalność, piecza, NK, pozbawienie wolności, środki karne, orientacja, związek i wyznanie przy osobie', () => {
  masked([
    [
      'Karalność: karany dwukrotnie, wyrokiem SR w Opolu z 2015 r. za oszustwo.',
      `Karalność: ${S}, wyrokiem SR w Opolu z 2015 r. ${S}.`,
    ],
    [
      'Uprzednio karana: wyrokiem SR w Opolu z 2012 r. za kradzież (art. 278 § 1 kk).',
      `Uprzednio karana: wyrokiem SR w Opolu z 2012 r. ${S}.`,
    ],
    [
      'Pan Jerzy Słoń – kara 8 mies. pozbawienia wolności w zawieszeniu na 2 lata.',
      `Pan ${N} – ${S}.`,
    ],
    ['Pani Ula Gil była w 2018 r. karana grzywną za kradzież.', `Pani ${N} była w 2018 r. ${S}.`],
    ['Pan Adam Kot był w roku 2019 karany grzywną.', `Pan ${N} był w roku 2019 ${S}.`],
    [
      'Zosia przebywa od 3 maja 2026 r. w rodzinie zastępczej zawodowej.',
      `Zosia przebywa od 3 maja 2026 r. ${S}.`,
    ],
    ['Ojcu Pana Leona Kity ograniczono władzę rodzicielską.', `Ojcu Pana ${N} ${S}.`],
    [
      'Pan Józef Zięba jest częściowo ubezwłasnowolniony, kuratorem ustanowiono jego żonę.',
      `Pan ${N} jest ${S}, ${S}.`,
    ],
    ['Wobec Pani Doroty Lis założona NK w marcu.', `Wobec Pani ${N} ${S} w marcu.`],
    ['Pan Igor Bąk ma założoną Niebieską Kartę.', `Pan ${N} ma ${S}.`],
    ['Pani Ala Kos jest osobą doznającą przemocy.', `Pani ${N} jest ${S}.`],
    ['Pan Adam Łoś opuścił Areszt Śledczy w Radomiu w maju.', `Pan ${N} opuścił ${S} w maju.`],
    [
      'Pan Jan Nowak, osadzony w Zakładzie Karnym w Wronkach, złożył skargę.',
      `Pan ${N}, ${S}, złożył skargę.`,
    ],
    ['Pan Ryszard Wąs jest objęty dozorem kuratora.', `Pan ${N} jest ${S}.`],
    [
      'Mężowi Pani Ewy Pawłowskiej nakazano opuszczenie mieszkania.',
      `Mężowi Pani ${N} nakazano ${S}.`,
    ],
    ['Pan Oskar Lew pozostaje w związku jednopłciowym.', `Pan ${N} pozostaje ${S}.`],
    [
      'Pan Leon Cis jest przewodniczącym komisji zakładowej NSZZ „Solidarność”.',
      `Pan ${N} jest ${S}.`,
    ],
    [
      'Pani Ewa Lis, przewodnicząca zarządu regionu NSZZ „Solidarność”, odmówiła komentarza.',
      `Pani ${N}, ${S}, odmówiła komentarza.`,
    ],
    ['Pani Ida Wnuk, członkini OZZL, złożyła skargę.', `Pani ${N}, ${S}, złożyła skargę.`],
    ['Pan Kuba Mak należy do Kościoła Ewangelicko-Metodystycznego.', `Pan ${N} należy ${S}.`],
    ['Pani Ewa Sęk uczęszcza do zboru baptystów.', `Pani ${N} ${S}.`],
    ['Pan Jan Nowak odbywa karę 1 roku i 6 miesięcy pozbawienia wolności.', `Pan ${N} ${S}.`],
  ]);
  // środek karny w wierszu z sygnaturą sprawy karnej wykonawczej i osobą
  const row = redactPII('Kd 12/26; Nowak; Jan; zakaz prowadzenia pojazdów na 2 lata').redacted;
  expect(row).toContain(S);
  expect(row).not.toContain('zakaz prowadzenia');
  kept([
    // przepisy kk i kkw
    'Za przestępstwo z art. 278 kk grozi kara pozbawienia wolności od 3 miesięcy do 5 lat.',
    'Art. 39. Środkami karnymi są: zakaz prowadzenia pojazdów, zakaz wstępu na imprezę masową, nakaz opuszczenia lokalu zajmowanego wspólnie z pokrzywdzonym, pozbawienie praw publicznych.',
    'Sąd może orzec zakaz prowadzenia pojazdów.',
    'Dozór kuratora może być orzeczony na okres próby.',
    'W okresie odbywania kary skazany ma prawo do widzeń z osobami najbliższymi.',
    'Ograniczenie władzy rodzicielskiej następuje, gdy dobro dziecka jest zagrożone.',
    'Dziecko jest w pieczy zastępczej do czasu powrotu do rodziny biologicznej.',
    'Uczestniczka wniosła o oddalenie wniosku o umieszczenie dzieci w pieczy zastępczej.',
    // statystyka i sprawozdania
    'W 214 sprawach orzeczono zakaz prowadzenia pojazdów.',
    'W 2025 r. sąd orzekł 312 kar pozbawienia wolności w zawieszeniu na 2 lata.',
    'W 2025 r. założono 58 Niebieskich Kart.',
    'Ile dozorów z zakazem kontaktu: 4.',
    'Osoba doznająca przemocy może zwrócić się do zespołu interdyscyplinarnego.',
    'Gmina prowadzi hostel dla osób doznających przemocy w rodzinie.',
    'Dom Dziecka nr 3 ogłasza zbiórkę zabawek.',
    // pusta albo przecząca rubryka
    'Karalność: niekarany.',
    'Karalność: brak.',
    // wizyta i czynność urzędowa
    'Kurator opuścił Zakład Karny po wizytacji.',
    'Minister Sprawiedliwości odwiedził Zakład Karny w Wronkach z wizytą.',
    'Delegacja opuściła Areszt Śledczy w Radomiu po kontroli.',
    // orientacja jako temat ustawy
    'Ustawa nie reguluje związków osób tej samej płci.',
    // związek zawodowy jako adresat, nadawca i powinność
    'Do Komisji Zakładowej NSZZ „Solidarność” przy Hucie.',
    'W imieniu Komisji Zakładowej NSZZ „Solidarność”\nPrzewodniczący Komisji\nJan Kowalski',
    'Związki zawodowe opiniują regulamin pracy.',
    'Należy do związku zawodowego dołączyć listę członków.',
    // wspólnota wyznaniowa jako miejsce, właściciel albo osoba prawna
    'Spotkanie odbędzie się w salce parafii św. Jana.',
    'Kościół Zielonoświątkowy złożył wniosek o dotację.',
    'Cmentarz należy do Kościoła Ewangelicko-Augsburskiego.',
    // skrót „NK” jako inicjały w komórce tabeli
    '| psycholog | Natalia Kot | NK |',
  ]);
});

// ── Audyt poprawek seria 5, runda 1 (2026-12-06): fakt o osobie znika, przepis, statystyka i praca urzędnika zostają ──
test('Audyt r1 poz. 1: praca, kontrola i skierowanie do pracy w ośrodku dla osób doznających przemocy to nie pobyt; pobyt osoby tak', () => {
  masked([
    [
      'Pani Ewa Lis pracuje w hostelu dla osób doznających przemocy jako psycholog.',
      `Pani ${N} pracuje w hostelu dla osób doznających przemocy jako psycholog.`,
    ],
    [
      'Pani Ewa Lis została skierowana do pracy w ośrodku dla osób doznających przemocy.',
      `Pani ${N} została skierowana do pracy w ośrodku dla osób doznających przemocy.`,
    ],
    [
      'Pan Jan Lis, pracownik socjalny, przeprowadził wywiad w hostelu dla osób doznających przemocy w ramach kontroli standardów.',
      `Pan ${N}, pracownik socjalny, przeprowadził wywiad w hostelu dla osób doznających przemocy w ramach kontroli standardów.`,
    ],
    [
      'Pani Ewa Lis jest zatrudniona w ośrodku dla osób doznających przemocy.',
      `Pani ${N} jest zatrudniona w ośrodku dla osób doznających przemocy.`,
    ],
    [
      'Pani Ewa Lis przebywa w hostelu dla osób doznających przemocy od 3 marca.',
      `Pani ${N} przebywa ${S} od 3 marca.`,
    ],
    [
      'Pani Ewa Lis wraz z dziećmi została umieszczona w hostelu dla osób doznających przemocy.',
      `Pani ${N} wraz z dziećmi została umieszczona ${S}.`,
    ],
  ]);
});
test('Audyt r1 poz. 2: liczba założonych Niebieskich Kart w sprawozdaniu urzędnika to statystyka; karta wobec osoby nie', () => {
  masked([
    [
      'Pan Jan Kot poinformował, że Niebieska Karta została założona w 2025 r. w 46 przypadkach.',
      `Pan ${N} poinformował, że Niebieska Karta została założona w 2025 r. w 46 przypadkach.`,
    ],
    [
      'Pan Jan Kot, kierownik OPS, poinformował, że Niebieska Karta została założona w 2025 r. 46 razy.',
      `Pan ${N}, kierownik OPS, poinformował, że Niebieska Karta została założona w 2025 r. 46 razy.`,
    ],
    [
      'Pan Jan Kot poinformował, że Niebieska Karta została założona przez Policję w 80% przypadków.',
      `Pan ${N} poinformował, że Niebieska Karta została założona przez Policję w 80% przypadków.`,
    ],
    [
      'Wobec Pana Jana Kota Niebieska Karta została założona w 2025 r.',
      `Wobec Pana ${N} ${S} w 2025 r.`,
    ],
  ]);
});
test('Audyt r1 poz. 3: „w okresie odbywania kary” w wyjaśnieniu zasady i przy grupie zostaje; okres kary osoby znika', () => {
  masked([
    [
      'Pani Ewa Lis, pracownik socjalny, wyjaśniła, że w okresie odbywania kary świadczenie jest zawieszane.',
      `Pani ${N}, pracownik socjalny, wyjaśniła, że w okresie odbywania kary świadczenie jest zawieszane.`,
    ],
    [
      'Pani Ewa Lis z Fundacji „Wolni” pomaga osobom w okresie odbywania kary w kontakcie z rodziną.',
      `Pani ${N} z Fundacji „Wolni” pomaga osobom w okresie odbywania kary w kontakcie z rodziną.`,
    ],
    [
      'Pani Ewa Lis, kierownik działu penitencjarnego, przekazała informację o osadzonych w okresie odbywania kary.',
      `Pani ${N}, kierownik działu penitencjarnego, przekazała informację o osadzonych w okresie odbywania kary.`,
    ],
    [
      'Pani Ewa Lis, pracownik socjalny, wyjaśniła, że w okresie odbywania kary pozbawienia wolności świadczenie jest zawieszane.',
      `Pani ${N}, pracownik socjalny, wyjaśniła, że w okresie odbywania kary pozbawienia wolności świadczenie jest zawieszane.`,
    ],
    [
      'Pan Jan Lis w latach 2009–2012, w okresie odbywania kary pozbawienia wolności, nie kontaktował się z rodziną.',
      `Pan ${N} w latach 2009–2012, ${S}, nie kontaktował się z rodziną.`,
    ],
    ['Pan Jan Lis opuścił Zakład Karny po odbyciu kary.', `Pan ${N} opuścił ${S}.`],
  ]);
});
test('Audyt r1 poz. 4: wymóg niekaralności kandydata z przepisu zostaje jawny', () => {
  kept([
    'Karalność: kandydat nie może być skazany prawomocnym wyrokiem.',
    'Karalność: zgodnie z art. 6 ustawy o pracownikach samorządowych kandydat nie może być skazany prawomocnym wyrokiem.',
    'Kandydat nie powinien być skazany prawomocnym wyrokiem.',
  ]);
});
test('Audyt r1 poz. 5: rodzina zastępcza zawodowa jako funkcja zostaje; rodzina zastępcza dla konkretnego dziecka znika', () => {
  masked([
    [
      'Pani Ewa Lis pełni funkcję rodziny zastępczej zawodowej i wnosi o zwrot kosztów przejazdu na szkolenie.',
      `Pani ${N} pełni funkcję rodziny zastępczej zawodowej i wnosi o zwrot kosztów przejazdu na szkolenie.`,
    ],
    [
      'Pani Ewa Lis pełni funkcję rodziny zastępczej niezawodowej dla wnuczki Zuzanny.',
      `Pani ${N} pełni funkcję ${S} dla wnuczki ${N}.`,
    ],
  ]);
});
test('Audyt r1 poz. 6: wizyta członka komisji w ośrodku dla osób doznających przemocy to nie pobyt', () => {
  masked([
    [
      'Pani Ewa Lis była w hostelu dla osób doznających przemocy z wizytą jako członek Komisji Rady Miasta.',
      `Pani ${N} była w hostelu dla osób doznających przemocy z wizytą jako członek Komisji Rady Miasta.`,
    ],
  ]);
});
test('Audyt r1 poz. 7: pole „Karalność”, „Notowany”, „Notowania” z odpowiedzią twierdzącą albo opisem czynu znika; „nie”, „brak” i wybór zostają', () => {
  masked([
    [
      'Karalność: tak (art. 207 kk – znęcanie się), wyrok SR w Kielcach 2020 r.',
      `Karalność: ${S}.`,
    ],
    ['Karalność: karany', `Karalność: ${S}`],
    ['Uprzednio karany: tak, za kradzież', `Uprzednio karany: ${S}`],
    ['KARALNOŚĆ: KARANY ZA ROZBÓJ', `KARALNOŚĆ: ${S}`],
    ['Notowany: tak, za posiadanie środków odurzających.', `Notowany: ${S}.`],
    ['Notowania: kradzież sklepowa 2022, posiadanie narkotyków 2023', `Notowania: ${S}`],
  ]);
  kept(['Karalność: niekarany', 'Karalność: brak', 'Karalność: tak / nie']);
});
test('Audyt r1 poz. 8: sąd ograniczył albo pozbawił osobę władzy rodzicielskiej: czasownik i władza znikają, osoba zostaje dla przebiegu osób', () => {
  masked([
    [
      'Sąd ograniczył Pani Katarzynie Bąk władzę rodzicielską nad synem Kacprem poprzez nadzór kuratora.',
      `Sąd ${S} Pani ${N} ${S} nad synem ${N} poprzez nadzór kuratora.`,
    ],
    [
      'Sąd ograniczył Panu Markowi Wronie władzę rodzicielską nad córką Leną.',
      `Sąd ${S} Panu ${N} ${S} nad córką ${N}.`,
    ],
    [
      'Sąd pozbawił Panią Edytę Kruk władzy rodzicielskiej nad synem.',
      `Sąd ${S} Panią ${N} ${S} nad synem.`,
    ],
  ]);
});
test('Audyt r1 poz. 9: władza rodzicielska jako stan osoby (imiesłów, „ma ograniczoną”, pole druku, dopowiedzenie)', () => {
  masked([
    [
      'Ojciec dziecka, Pan Marek Wrona, jest pozbawiony praw rodzicielskich.',
      `Ojciec dziecka, Pan ${N}, jest ${S}.`,
    ],
    [
      'Matka ma ograniczone prawa rodzicielskie, nadzór kuratora.',
      `Matka ma ${S}, nadzór kuratora.`,
    ],
    [
      'Ojciec małoletnich, Pan Krzysztof Wrona, ma ograniczoną władzę rodzicielską.',
      `Ojciec małoletnich, Pan ${N}, ma ${S}.`,
    ],
    ['Pan Marek Wrona – władza rodzicielska zawieszona.', `Pan ${N} – ${S}.`],
    ['Władza rodzicielska: ograniczona (nadzór kuratora)', `${S} (nadzór kuratora)`],
    ['Rodzice Oliwii zostali pozbawieni władzy rodzicielskiej.', `Rodzice Oliwii zostali ${S}.`],
  ]);
  kept(['Rodzic pozbawiony praw rodzicielskich nie może być opiekunem.']);
});
test('Audyt r1 poz. 10: ustanowienie opiekuna prawnego dla dorosłego i „pod opieką prawną” znikają; opiekun dziecka zostaje', () => {
  masked([
    ['Sąd ustanowił dla Pani Heleny Kot opiekuna prawnego.', `Sąd ustanowił dla Pani ${N} ${S}.`],
    [
      'Sąd ustanowił dla Pana Józefa Mazura opiekuna prawnego w osobie jego brata.',
      `Sąd ustanowił dla Pana ${N} ${S} w osobie jego brata.`,
    ],
    ['Pan Edward Lis jest pod opieką prawną syna.', `Pan ${N} jest ${S} syna.`],
    [
      'Pani Jadwiga Pietrzak (opiekun prawny: syn Tomasz Pietrzak) wnosi o przyznanie usług opiekuńczych.',
      `Pani ${N} (${S}: syn ${N}) wnosi o przyznanie usług opiekuńczych.`,
    ],
  ]);
  kept(['Sąd ustanowił dla małoletniej Zosi opiekuna prawnego.']);
});
test('Audyt r1 poz. 11: „ma zakaz zbliżania się”, „ma dozór” przy osobie znikają; warunek z przepisu zostaje', () => {
  masked([
    [
      'Pan Piotr Bąk ma zakaz zbliżania się do żony i dzieci.',
      `Pan ${N} ma ${S} do żony i dzieci.`,
    ],
    [
      'Pan Piotr Bąk ma orzeczony zakaz kontaktowania się z małżonką.',
      `Pan ${N} ma orzeczony ${S} z małżonką.`,
    ],
    ['Pan Piotr Bąk ma dozór elektroniczny do 2025 r.', `Pan ${N} ma ${S} do 2025 r.`],
    [
      'Pan Jan Lis jest karany, ma dozór kuratora do 2025 r.',
      `Pan ${N} jest ${S}, ma ${S} do 2025 r.`,
    ],
    [
      'Dzień dobry,\nsyn Pani Ewy Mróz, Kamil, jest teraz w areszcie, a jej mąż ma zakaz zbliżania się.',
      `Dzień dobry,\nsyn Pani ${N}, Kamil, jest teraz ${S}, a jej mąż ma ${S}.`,
    ],
  ]);
  kept(['Sprawca ma zakaz zbliżania się do pokrzywdzonej, jeżeli sąd go orzeknie.']);
});
test('Audyt r1 poz. 12: komórka tabeli i wiersz CSV z karalnością albo pieczą przy osobie', () => {
  masked([
    [
      '| Lp. | Imię i nazwisko | Uwagi |\n| 1 | Jan Kowal | karany, dozór kuratora |\n| 2 | Ewa Lis | NK od 2023 |',
      `| Lp. | Imię i nazwisko | Uwagi |\n| 1 | ${N} | ${S} |\n| 2 | ${N} | NK od 2023 |`,
    ],
    [
      'Imię i nazwisko;Karalność;Uwagi\nJan Kowal;karany za kradzież 2020;brak\nEwa Lis;niekarana;w pieczy zastępczej dzieci',
      `Imię i nazwisko;Karalność;Uwagi\n${N};${S};brak\n${N};niekarana;${S} dzieci`,
    ],
  ]);
});
test('Audyt r1 poz. 13: formularz „Niebieska Karta – A” wypełniony wobec osoby i procedura realizowana w rodzinie', () => {
  masked([
    [
      'W stosunku do Pana Mariusza Ptaka wypełniono formularz Niebieska Karta – A w dniu 4.05.2024 r.',
      `W stosunku do Pana ${N} ${S} w dniu 4.05.2024 r.`,
    ],
    [
      'Wobec Pana Damiana Kury sporządzono formularz „Niebieska Karta – A” po interwencji Policji.',
      `Wobec Pana ${N} ${S} po interwencji Policji.`,
    ],
    [
      'W rodzinie Państwa Kowalskich realizowana jest procedura NK.',
      `W rodzinie Państwa ${N} ${S}.`,
    ],
  ]);
  kept(['Formularz „NIEBIESKA KARTA – A” wypełnia funkcjonariusz.']);
});
test('Audyt r1 poz. 14: „notowany przez Policję” przy osobie znika', () => {
  masked([['Pan Jan Lis był notowany przez Policję za kradzieże.', `Pan ${N} był ${S}.`]]);
});
test('Audyt r1 poz. 15: piecza zastępcza przy dziecku z rokiem urodzenia w wykazie', () => {
  masked([
    [
      'Dziecko Maja Gil, ur. 2016, piecza zastępcza od 10.02.2023 r.',
      `Dziecko ${N}, ur. [DATA-URODZENIA], ${S} od 10.02.2023 r.`,
    ],
    [
      'Wykaz dzieci: 1) Maja Gil, ur. 2016 – piecza zastępcza od 2023 r.',
      `Wykaz dzieci: 1) ${N}, ur. [DATA-URODZENIA] – ${S} od 2023 r.`,
    ],
  ]);
  kept(['Piecza zastępcza od 2012 r. jest zadaniem powiatu.']);
});
test('Audyt r1 poz. 17: osadzony w ZK albo AŚ z gołą nazwą miejscowości: znika cała nazwa zakładu', () => {
  masked([
    [
      'Syn klientki, Marek Gil, osadzony w ZK Nowy Wiśnicz, kontakt listowny.',
      `Syn klientki, ${N}, ${S}, kontakt listowny.`,
    ],
    ['Pan Łukasz Gil, osadzony w AŚ Kraków, wnosi o zgodę.', `Pan ${N}, ${S}, wnosi o zgodę.`],
  ]);
});
test('Audyt r1 poz. 18: urzędnik w rodzinie zastępczej albo placówce na wizycie, kontroli, ocenie to nie pobyt; dziecko w rodzinie zastępczej tak', () => {
  masked([
    [
      'Asystent rodziny Pani Olga Lew była w rodzinie zastępczej państwa Kowalskich na wizycie monitorującej.',
      `Asystent rodziny Pani ${N} była w rodzinie zastępczej państwa ${N} na wizycie monitorującej.`,
    ],
    [
      'Kurator Pani Ewa Bór przebywała w placówce opiekuńczo-wychowawczej w Łomży w ramach kontroli.',
      `Kurator Pani ${N} przebywała w placówce opiekuńczo-wychowawczej w Łomży w ramach kontroli.`,
    ],
    [
      'Pracownik socjalny Pan Adam Kot przebywał w rodzinie zastępczej Pani Wiesławy Gil w celu przeprowadzenia oceny.',
      `Pracownik socjalny Pan ${N} przebywał w rodzinie zastępczej Pani ${N} w celu przeprowadzenia oceny.`,
    ],
    [
      'Koordynator Pani Ola Kruk była w rodzinie zastępczej zawodowej w Piszu na rozmowie z rodzicami zastępczymi.',
      `Koordynator Pani ${N} była w rodzinie zastępczej zawodowej w Piszu na rozmowie z rodzicami zastępczymi.`,
    ],
    [
      'Małoletni Jan Lis przebywa w rodzinie zastępczej od 2023 r.',
      `Małoletni ${N} przebywa ${S} od 2023 r.`,
    ],
  ]);
});
test('Audyt r1 poz. 19: opiekun prawny małoletniego (wiek, uczeń) zostaje; opiekun dorosłego ubezwłasnowolnionego znika', () => {
  masked([
    [
      'Pani Barbara Sowa jest opiekunem prawnym swojej siostry Julii, uczennicy liceum, po śmierci rodziców.',
      `Pani ${N} jest opiekunem prawnym swojej siostry ${N}, uczennicy liceum, po śmierci rodziców.`,
    ],
    [
      'Pani Anna Wilk jest opiekunem prawnym brata Kamila (12 lat) po śmierci rodziców.',
      `Pani ${N} jest opiekunem prawnym brata ${N} (12 lat) po śmierci rodziców.`,
    ],
    [
      'Ojciec jest opiekunem prawnym Pana syna Kuby, ucznia kl. 5.',
      `Ojciec jest opiekunem prawnym Pana syna ${N}, ucznia kl. 5.`,
    ],
    [
      'Pan Jan Mróz jest opiekunem prawnym Pani Zosi Mróz (lat 6) od śmierci jej matki.',
      `Pan ${N} jest opiekunem prawnym Pani ${N} (lat 6) od śmierci jej matki.`,
    ],
    [
      'Pani Anna Wilk jest opiekunem prawnym swojego brata Kamila, który został ubezwłasnowolniony.',
      `Pani ${N} jest ${S} swojego brata ${N}, który został ubezwłasnowolniony.`,
    ],
    ['Pani Anna Wilk jest opiekunem prawnym brata.', `Pani ${N} jest ${S} brata.`],
  ]);
});
test('Audyt r1 poz. 20: „toczy się procedura”, „jest w procedurze” i formularz NK wobec rodziny znikają', () => {
  masked([
    ['Wobec Pana Adama Lisa toczy się procedura Niebieskiej Karty.', `Wobec Pana ${N} ${S}.`],
    ['Rodzina jest w procedurze Niebieskiej Karty od 2024 r.', `Rodzina jest ${S} od 2024 r.`],
    [
      'Do OPS wpłynął formularz Niebieska Karta – A dotyczący rodziny Pani Marty Lis.',
      `Do OPS wpłynął ${S} dotyczący rodziny Pani ${N}.`,
    ],
    [
      'Dzielnicowy wypełnił formularz „Niebieska Karta – A” w obecności Pani Marty Lis.',
      `Dzielnicowy ${S} w obecności Pani ${N}.`,
    ],
  ]);
});
test('Audyt r1 poz. 21: „w rozumieniu” rozstrzyga o przepisie tylko bez osoby przed frazą', () => {
  masked([
    [
      'Pan Adam Lis jest osobą stosującą przemoc w rodzinie w rozumieniu procedury.',
      `Pan ${N} jest ${S} w rozumieniu procedury.`,
    ],
  ]);
  kept([
    'Osoba jest osobą stosującą przemoc w rodzinie w rozumieniu ustawy, gdy dopuszcza się przemocy.',
  ]);
});
test('Audyt r1 poz. 23: warunkowe przedterminowe zwolnienie osoby znika; możliwość z przepisu i temat rozmowy zostają', () => {
  masked([
    [
      'Pan Adam Wróbel uzyskał warunkowe przedterminowe zwolnienie w maju 2025 r.',
      `Pan ${N} uzyskał ${S} w maju 2025 r.`,
    ],
    [
      'Sąd Penitencjarny rozpatrzył wniosek o warunkowe przedterminowe zwolnienie Pana Adama Wróbla.',
      `Sąd Penitencjarny rozpatrzył wniosek o ${S} Pana ${N}.`,
    ],
    [
      'Kurator zawodowy sprawuje dozór nad Panem Adamem Wróblem w okresie warunkowego przedterminowego zwolnienia.',
      `Kurator zawodowy sprawuje dozór nad Panem ${N} w okresie ${S}.`,
    ],
    [
      'Pan Marek Wilk był w Zakładzie Karnym w Iławie na rozmowie z wychowawcą, a od marca ubiega się o warunkowe przedterminowe zwolnienie.',
      `Pan ${N} był ${S} na rozmowie z wychowawcą, a od marca ubiega się o ${S}.`,
    ],
  ]);
  kept(['Warunkowe przedterminowe zwolnienie jest możliwe po odbyciu połowy kary.']);
});
test('Audyt r1 poz. 24: pobyt w zakładzie karnym albo areszcie w celu odbycia kary zastępczej znika razem z celem', () => {
  masked([
    [
      'Pan Jan Kowal przebywał w Areszcie Śledczym w Olsztynie w celu wykonania kary zastępczej.',
      `Pan ${N} przebywał ${S}.`,
    ],
    [
      'Pan Jan Lis przebywał w Zakładzie Karnym w Barczewie w celu odbycia kary zastępczej za nieopłaconą grzywnę.',
      `Pan ${N} przebywał ${S} za nieopłaconą grzywnę.`,
    ],
    [
      'Pan Marek Wilk przebywał w Zakładzie Karnym w Iławie w ramach odbywania kary.',
      `Pan ${N} przebywał ${S}.`,
    ],
    [
      'Pan Marek Wilk przebywa w Zakładzie Karnym w Iławie w celu odbycia kary.',
      `Pan ${N} przebywa ${S}.`,
    ],
    [
      'Pan Marek Wilk przebywał w Zakładzie Karnym w Iławie w celu przeprowadzenia szkolenia.',
      `Pan ${N} przebywał w Zakładzie Karnym w Iławie w celu przeprowadzenia szkolenia.`,
    ],
  ]);
});
test('Audyt r1 poz. 25: opiekun prawny przy warunku („jeżeli”, „o ile”) zostaje; przy osobie znika', () => {
  masked([
    [
      'Do wniosku należy dołączyć zgodę opiekuna prawnego Pani Marii Lis, jeżeli taki został ustanowiony.',
      `Do wniosku należy dołączyć zgodę opiekuna prawnego Pani ${N}, jeżeli taki został ustanowiony.`,
    ],
    [
      'Do wniosku należy dołączyć zgodę opiekuna prawnego Pani Marii Lis, o ile został ustanowiony.',
      `Do wniosku należy dołączyć zgodę opiekuna prawnego Pani ${N}, o ile został ustanowiony.`,
    ],
    [
      'Pan Adam Kowal – opiekun prawny Pani Marii Kowal – złożył wniosek.',
      `Pan ${N} – ${S} Pani ${N} – złożył wniosek.`,
    ],
  ]);
});
test('Audyt r1 poz. 26: Niebieska Karta założona dla grupy rodzin to statystyka; fakt bez grupy znika', () => {
  masked([['Niebieska Karta została założona w maju.', `${S} w maju.`]]);
  kept([
    'Na terenie gminy Niebieska Karta została założona dla rodzin z trzech sołectw.',
    'W 2025 r. Niebieska Karta została założona dla kilkunastu rodzin.',
    'W tym roku Niebieska Karta została założona w wielu rodzinach.',
  ]);
});
test('Audyt r1 poz. 29: urzędnik albo członek rodziny w zakładzie karnym w sprawie podopiecznego, z paczką albo w pracy to nie osadzony', () => {
  masked([
    [
      'Pan Jan Lis, kurator sądowy, był w Areszcie Śledczym w Olsztynie w sprawie podopiecznego.',
      `Pan ${N}, kurator sądowy, był w Areszcie Śledczym w Olsztynie w sprawie podopiecznego.`,
    ],
    [
      'Pani Maria Wróbel była w Areszcie Śledczym w Olsztynie, aby przekazać paczkę dla syna.',
      `Pani ${N} była w Areszcie Śledczym w Olsztynie, aby przekazać paczkę dla syna.`,
    ],
    [
      'Pan Adam Wróbel wyszedł z Zakładu Karnego w Barczewie, gdzie pracował jako strażnik.',
      `Pan ${N} wyszedł z Zakładu Karnego w Barczewie, gdzie pracował jako strażnik.`,
    ],
    [
      'Pan Adam Wróbel wyszedł z Zakładu Karnego w Barczewie po odbyciu kary.',
      `Pan ${N} wyszedł ${S}.`,
    ],
  ]);
});

test('Audyt r2 poz. 1: wspólnota mieszkaniowa, gruntowa i samorządowa to nie wyznanie', () => {
  kept([
    'Pani Ewa Lis należy do Wspólnoty Mieszkaniowej „Polna 3”.',
    'Pan Jan Kot jest członkiem Wspólnoty Mieszkaniowej Nieruchomości przy ul. Polnej 3.',
    'Pan Jan Kot należy do Wspólnoty Gruntowej wsi Bogoria.',
    'Pani Ewa Lis należy do Wspólnoty Samorządowej Gminy Bogoria.',
    'Pan Jan Kot należy do Wspólnoty Mieszkaniowej nr 12.',
    'Pan Jan Kot należy do Wspólnoty Mieszkaniowej Polna 3.',
  ]);
});
test('Audyt r2 poz. 2: piecza zastępcza w wyjaśnieniu, regule i pytaniu o liczbę zostaje jawna', () => {
  kept([
    'Pani Ewa Lis z PCPR wyjaśniła, że dziecko może zostać umieszczone w pieczy zastępczej tylko na podstawie orzeczenia sądu.',
    'Pani Ewa Lis, skarbnik, poinformowała, że gmina zapłaciła 120 tys. zł za dzieci umieszczone w pieczy zastępczej.',
    'Pan Jan Kot, radny, zapytał, ile dzieci z gminy przebywa w pieczy zastępczej.',
    'Zadaniem asystenta rodziny jest praca z rodziną, by dziecko nie zostało umieszczone w pieczy zastępczej.',
    'Sąd umieszcza dziecko w pieczy zastępczej, gdy rodzice nie zapewniają mu opieki.',
    'Pani Ewa Lis z PCPR wyjaśniła, że dzieci mogą zostać umieszczone w placówce opiekuńczo-wychowawczej po ukończeniu 10 lat.',
  ]);
});
test('Audyt r2 poz. 3: zaprzeczenie przy władzy rodzicielskiej i pieczy zastępczej', () => {
  kept([
    'Kandydat na rodzinę zastępczą musi wykazać, że nie jest i nie był pozbawiony władzy rodzicielskiej oraz władza rodzicielska nie została mu ograniczona ani zawieszona.',
    'Do wniosku dołącza się oświadczenie, że wnioskodawca nie jest pozbawiony władzy rodzicielskiej.',
    'Pan Jan Kot oświadczył, że nie jest pozbawiony władzy rodzicielskiej.',
    'Pan Jan Kot nie przebywa w pieczy zastępczej.',
  ]);
});
test('Audyt r2 poz. 4: kara administracyjna podmiotu z rokiem w zdaniu zostaje jawna', () => {
  kept([
    'Spółka była w 2018 r. karana grzywną przez Państwową Inspekcję Pracy.',
    'Wykonawca był w 2022 r. karany grzywną przez Urząd Ochrony Konkurencji i Konsumentów.',
    'Zakład był w 2019 r. karany grzywną za brak pozwolenia wodnoprawnego.',
    'Spółka była w 2018 r. karana.',
  ]);
});
test('Audyt r2 poz. 5: pole „Notowania” z samym sprawdzeniem albo wynikiem negatywnym', () => {
  kept([
    'Notowania: sprawdzono w KSIP 12.03.2025 – brak',
    'Notowania policyjne: weryfikacja w KSIP 2025 – negatywna',
    'Notowania: KSIP 03.2025 – nie figuruje',
    'Notowania: zapytanie wysłane do KPP w Busku 12.03.2025',
    'Notowania: sprawdzić w 2025 r.',
  ]);
});
test('Audyt r2 poz. 6: wyjście z aresztu po wizytacji albo kontroli to wizyta urzędnika', () => {
  kept([
    'Pan Jan Kot, przewodniczący komisji, opuścił Areszt Śledczy w Kielcach po wizytacji.',
    'Pan Jan Kot opuścił zakład karny po zakończeniu kontroli NIK.',
  ]);
});
test('Audyt r2 poz. 7: pytanie „ile”, „w ilu” i liczba rodzin to statystyka', () => {
  kept([
    'Ile Niebieskich Kart założono w 2025 r.?',
    'Pan Jan Kot, przewodniczący komisji, zapytał, ile Niebieskich Kart założono w gminie.',
    'Pan Jan Kot, radny, zapytał, w ilu rodzinach sąd ograniczył władzę rodzicielską.',
    'Liczba rodzin, w których sąd ograniczył władzę rodzicielską: 12.',
  ]);
});
test('Audyt r2 poz. 8 i 28: procedura NK w grupie rodzin albo z krotnością to statystyka', () => {
  kept([
    'Pani Ewa Lis, pedagog szkolny, ma założoną procedurę NK w trzech rodzinach uczniów.',
    'W roku szkolnym 2024/2025 w szkole Niebieska Karta została założona dwukrotnie.',
    'W 2024 r. Niebieska Karta została założona przez pracowników OPS tylko raz.',
  ]);
});
test('Audyt r2 poz. 9: zakaz z regulaminu pracy to nie środek karny', () => {
  kept(['Pan Jan Kot, kierowca, ma zakaz prowadzenia pojazdów służbowych bez szkolenia BHP.']);
});
test('Audyt r2 poz. 26 i 27: zaprzeczona Niebieska Karta i opiekun, opiekun dla grupy osób', () => {
  kept([
    'Pani Ewa Lis wyjaśniła, że Niebieska Karta nie została założona, ponieważ nie stwierdzono przemocy.',
    'Wobec Pana Marka Wilka Niebieska Karta nie została założona.',
    'W żadnym przypadku Niebieska Karta nie została założona przez pracowników szkoły.',
    'Pan Henryk Sowa nie ma ustanowionego opiekuna prawnego.',
    'Pan Henryk Sowa nie posiada opiekuna prawnego ani kuratora.',
    'Sąd Rejonowy ustanowił opiekuna prawnego dla 14 osób w 2024 r.',
    'W 2024 r. ustanowiono opiekuna prawnego w 14 przypadkach.',
    'Sąd ustanowił opiekuna prawnego dla kilkunastu mieszkańców DPS.',
  ]);
});
test('Audyt r2 poz. 13: „odbywa wyrok” i „odsiaduje wyrok” jak odbywanie kary', () => {
  masked([
    [
      'Pan Jan Kowal odbywa wyrok w Zakładzie Karnym w Rawiczu.',
      `Pan ${N} ${S} w Zakładzie Karnym w Rawiczu.`,
    ],
    ['Pan Jan Kowal odbywa wyrok.', `Pan ${N} ${S}.`],
    ['Pan Jan Kowal odsiaduje wyrok 3 lat w ZK w Rawiczu.', `Pan ${N} ${S} w ZK w Rawiczu.`],
  ]);
});
test('Audyt r2 poz. 14: „jest osobą karaną” i „był notowany i karany”', () => {
  masked([
    ['Pan Adam Lis jest osobą karaną.', `Pan ${N} jest ${S}.`],
    ['Mąż wnioskodawczyni jest osobą wielokrotnie karaną.', `Mąż wnioskodawczyni jest ${S}.`],
    ['Pan Adam Lis był notowany i karany.', `Pan ${N} był ${S}.`],
  ]);
});
test('Audyt r2 poz. 15: doznawanie przemocy, ofiara przemocy, ośrodek wsparcia i program korekcyjno-edukacyjny', () => {
  masked([
    ['Pani Ewa Lis doznaje przemocy ze strony męża.', `Pani ${N} ${S}.`],
    ['Pani Ewa Lis jest ofiarą przemocy domowej.', `Pani ${N} jest ${S}.`],
    [
      'Pani Ewa Lis z dziećmi przebywa w Specjalistycznym Ośrodku Wsparcia dla Ofiar Przemocy w Rodzinie.',
      `Pani ${N} z dziećmi przebywa ${S}.`,
    ],
    [
      'Pan Adam Lis uczestniczy w programie korekcyjno-edukacyjnym dla osób stosujących przemoc.',
      `Pan ${N} uczestniczy ${S}.`,
    ],
  ]);
});
test('Audyt r2 poz. 16: kurator osoby ubezwłasnowolnionej przy osobie', () => {
  masked([
    ['Pan Józef Kot ma kuratora dla osoby częściowo ubezwłasnowolnionej.', `Pan ${N} ma ${S}.`],
    ['Pan Józef Kot ma kuratora osoby ubezwłasnowolnionej.', `Pan ${N} ma ${S}.`],
  ]);
});
test('Audyt r2 poz. 17: pełna nazwa związku zawodowego i działacz związkowy', () => {
  masked([
    ['Pani Ewa Lis należy do Związku Nauczycielstwa Polskiego.', `Pani ${N} należy ${S}.`],
    [
      'Pani Ewa Lis jest członkinią Ogólnopolskiego Związku Zawodowego Pielęgniarek i Położnych.',
      `Pani ${N} jest ${S}.`,
    ],
    ['Pan Jan Kot jest działaczem NSZZ Solidarność.', `Pan ${N} jest ${S}.`],
    ['Pan Jan Kot jest działaczem związkowym.', `Pan ${N} jest ${S}.`],
    ['Pani Ewa Lis należy do związku zawodowego pielęgniarek.', `Pani ${N} należy ${S}.`],
  ]);
});
test('Audyt r2 poz. 18: „jest osobą transpłciową”', () => {
  masked([['Pan Jan Kot jest osobą transpłciową.', `Pan ${N} jest ${S}.`]]);
});
test('Audyt r2 poz. 20 i 23: placówki dla nieletnich, nazwy urzędowe wielką literą i środek wychowawczy', () => {
  masked([
    [
      'Dzieci przebywają w Domu Dziecka w Gorlicach od 2023 r.',
      `Dzieci przebywają w Domu Dziecka w Gorlicach od 2023 r.`,
    ],
    [
      'Małoletni Kacper Lis przebywa w MOW w Trzciańcu.',
      `Małoletni ${N} przebywa ${S} w Trzciańcu.`,
    ],
    ['Kacper Lis przebywa w schronisku dla nieletnich.', `${N} przebywa ${S}.`],
    [
      'Sąd zastosował wobec Kacpra Lisa środek wychowawczy w postaci nadzoru kuratora.',
      `Sąd zastosował wobec ${N} ${S}.`,
    ],
    [
      'Małoletni Kacper Lis przebywa w Pieczy Zastępczej od 2023 r.',
      `Małoletni ${N} przebywa ${S} od 2023 r.`,
    ],
    [
      'Małoletni Kacper Lis przebywa w Rodzinie Zastępczej Zawodowej w Bochni.',
      `Małoletni ${N} przebywa ${S} w Bochni.`,
    ],
    [
      'Małoletni Kacper Lis został umieszczony w Pogotowiu Rodzinnym w Bochni.',
      `Małoletni ${N} został umieszczony ${S} w Bochni.`,
    ],
    [
      'Małoletni Kacper Lis przebywa w Regionalnej Placówce Opiekuńczo-Terapeutycznej w Bochni.',
      `Małoletni ${N} przebywa ${S} w Bochni.`,
    ],
    [
      'Małoletni Kacper Lis przebywa w Interwencyjnym Ośrodku Preadopcyjnym w Otwocku.',
      `Małoletni ${N} przebywa ${S} w Otwocku.`,
    ],
    [
      'Małoletnia Oliwia Kruk została umieszczona w Pogotowiu Opiekuńczym w Krakowie.',
      `Małoletnia ${N} została umieszczona ${S} w Krakowie.`,
    ],
    [
      'Małoletnia Oliwia Kruk przebywa w Wiosce Dziecięcej SOS w Siedlcach.',
      `Małoletnia ${N} przebywa ${S} w Siedlcach.`,
    ],
  ]);
});
test('Audyt r2 poz. 24: cel pobytu w zakładzie po masce i codzienność osadzonego', () => {
  masked([
    [
      'Pan Jan Lis przebywa w Areszcie Śledczym w Krakowie w celu zabezpieczenia prawidłowego toku postępowania.',
      `Pan ${N} przebywa ${S} w celu zabezpieczenia prawidłowego toku postępowania.`,
    ],
    [
      'Pan Jan Lis przebywa w Areszcie Śledczym w Krakowie w ramach środka zapobiegawczego.',
      `Pan ${N} przebywa ${S} w ramach środka zapobiegawczego.`,
    ],
    [
      'Pan Jan Lis przebywa w Zakładzie Karnym w Tarnowie w ramach wykonywania kary.',
      `Pan ${N} przebywa ${S} w ramach wykonywania kary.`,
    ],
    [
      'Pan Jan Lis przebywa w Zakładzie Karnym w Tarnowie w celu wykonania orzeczonej kary.',
      `Pan ${N} przebywa ${S} w celu wykonania orzeczonej kary.`,
    ],
    [
      'Pan Jan Lis przebywa w Zakładzie Karnym w Tarnowie w ramach kary zastępczej za nieopłaconą grzywnę.',
      `Pan ${N} przebywa ${S} w ramach kary zastępczej za nieopłaconą grzywnę.`,
    ],
    [
      'Pan Jan Lis przebywa w Zakładzie Karnym w Tarnowie i codziennie uczestniczy w zajęciach.',
      `Pan ${N} przebywa ${S} i codziennie uczestniczy w zajęciach.`,
    ],
    [
      'Pan Jan Lis od 2024 r. przebywa w Zakładzie Karnym w Tarnowie, w pracy jest wzorowy.',
      `Pan ${N} od 2024 r. przebywa ${S}, w pracy jest wzorowy.`,
    ],
  ]);
});
test('Audyt r2 poz. 25: zakończenie procedury NK i forma pojedyncza „objętej”', () => {
  masked([
    [
      'Wobec Pana Marka Wilka w dniu 3.04.2025 r. zakończono procedurę Niebieskiej Karty w związku z ustaniem przemocy.',
      `Wobec Pana ${N} w dniu 3.04.2025 r. ${S} w związku z ustaniem przemocy.`,
    ],
    [
      'Grupa diagnostyczno-pomocowa zakończyła procedurę Niebieskiej Karty prowadzoną wobec Pana Marka Wilka.',
      `Grupa diagnostyczno-pomocowa ${S} prowadzoną wobec Pana ${N}.`,
    ],
    [
      'Na posiedzeniu grupy diagnostyczno-pomocowej omówiono sytuację rodziny Państwa Wilków objętej procedurą Niebieskiej Karty.',
      `Na posiedzeniu grupy diagnostyczno-pomocowej omówiono sytuację rodziny Państwa Wilków ${S}.`,
    ],
  ]);
});
test('Audyt r2 poz. 29: opiekun prawny dorosłego w reprezentacji, przy krewnym i w polu druku', () => {
  masked([
    [
      'Pan Henryk Sowa, reprezentowany przez opiekuna prawnego Panią Beatę Sowę, wnosi o umieszczenie w DPS.',
      `Pan ${N}, reprezentowany przez ${S} Panią ${N}, wnosi o umieszczenie w DPS.`,
    ],
    [
      'Wniosek o umieszczenie Pana Henryka Sowy w DPS złożyła jego córka, będąca opiekunem prawnym.',
      `Wniosek o umieszczenie Pana ${N} w DPS złożyła jego córka, będąca ${S}.`,
    ],
    [
      'Pani Ewa Lis odmówiła objęcia funkcji opiekuna prawnego swojego ojca.',
      `Pani ${N} odmówiła objęcia funkcji ${S} swojego ojca.`,
    ],
    [
      'Imię i nazwisko mieszkańca: Pan Henryk Sowa\nOpiekun prawny: Pani Beata Sowa (córka)',
      `Imię i nazwisko mieszkańca: Pan ${N}\n${S}: Pani ${N} (córka)`,
    ],
  ]);
});
test('Audyt r2 poz. 30 i 31: rodzina zastępcza jako rola przy wnuku; rodzic zastępczy to nie wychowanek', () => {
  masked([
    [
      'Pani Ewa Lis wychowuje wnuka Kacpra jako rodzina zastępcza spokrewniona.',
      `Pani ${N} wychowuje wnuka ${N} jako ${S}.`,
    ],
    [
      'Pani Halina Bąk przebywa w rodzinie zastępczej od 2019 r. jako rodzic zastępczy.',
      `Pani ${N} przebywa w rodzinie zastępczej od 2019 r. jako rodzic zastępczy.`,
    ],
    [
      'Pan Jan Nowak przebywa w rodzinie zastępczej od 2019 r. jako wychowanek.',
      `Pan ${N} przebywa ${S} od 2019 r. jako wychowanek.`,
    ],
  ]);
});
test('Audyt r2: nowe reguły nie ruszają przepisu, warunku, zaprzeczenia ani grupy', () => {
  kept([
    'Osoba, która doznaje przemocy ze strony członka rodziny, może zwrócić się do OPS.',
    'Jeżeli kobieta doznaje przemocy, należy wszcząć procedurę.',
    'Program korekcyjno-edukacyjny dla osób stosujących przemoc jest realizowany przez PCPR.',
    'Sąd może zastosować wobec nieletniego środki wychowawcze.',
    'Środki wychowawcze określa ustawa o wspieraniu i resocjalizacji nieletnich.',
    'Pani Ewa Lis pracuje jako rodzina zastępcza zawodowa od 2015 r.',
    'Związek Zawodowy Pielęgniarek i Położnych wydał stanowisko.',
    'Pani Ewa Lis spotkała się z przedstawicielami Związku Zawodowego Górników.',
    'Pan Jan Kot jest działaczem społecznym.',
    'Pan Jan Kot był w Młodzieżowym Ośrodku Wychowawczym na kontroli.',
    'Kurator dla osoby częściowo ubezwłasnowolnionej jest ustanawiany przez sąd.',
    'Pan Jan Kot nie ma kuratora dla osoby częściowo ubezwłasnowolnionej.',
  ]);
});
test(
  'Audyt r2: nowe wzorce danych szczególnych mają czas liniowy',
  () => {
    const shapes = [
      (n: number) => 'Pani Ewa Lis doznaje przemocy ze strony męża. '.repeat(n / 46),
      (n: number) =>
        'Pan Jan Kot jest członkiem Ogólnopolskiego Związku Zawodowego Pielęgniarek i Położnych. '.repeat(
          n / 88,
        ),
      (n: number) => `Opiekun prawny:${' '.repeat(n)}(córka)`,
      (n: number) => `Pan Kot ma kuratora${' '.repeat(n)}dla osoby ubezwłasnowolnionej`,
      (n: number) =>
        'Sąd zastosował wobec Kacpra Lisa środek wychowawczy w postaci nadzoru kuratora. '.repeat(
          n / 80,
        ),
      (n: number) =>
        'Małoletni Jan Lis przebywa w Regionalnej Placówce Opiekuńczo-Terapeutycznej w Bochni. '.repeat(
          n / 86,
        ),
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
  },
  LIMIT_TESTU_CZASU,
);

// Przegląd poprawek v0.50.0 (2026-12-08): pobyt w zakładzie lub placówce z odwołaniem „w którym”, „gdzie”, „w tym domu dziecka”,
// osadzony w apozycji i po łączniku, odbywanie kary „tam”, notowany przez Policję, warunkowe przedterminowe zwolnienie,
// Niebieska Karta w zdaniu przeciwstawnym i w formularzu przed czasownikiem, osoba wskazana w statystyce („w tym Pani X”)
// oraz wizyty służbowe w zakładzie karnym spoza znaczników wizyty (zakryte jak w HEAD, kompromis na rzecz wycieku).
test('dane szczególne: poprawki po przeglądzie v0.50.0 (pobyt, osadzony, NK, statystyka z osobą, wizyty służbowe)', () => {
  const cases: Array<[string, string]> = [
    [
      'W 2024 r. w 45 przypadkach założono Niebieską Kartę, w tym wobec rodziny Pani Anny Nowak.',
      'W 2024 r. w 45 przypadkach [DANE SZCZEGÓLNE], w tym wobec rodziny Pani [IMIĘ I NAZWISKO].',
    ], // R1
    [
      'Sąd ograniczył władzę rodzicielską w 12 sprawach, w tym Pani Annie Nowak.',
      'Sąd [DANE SZCZEGÓLNE] w 12 sprawach, w tym Pani [IMIĘ I NAZWISKO].',
    ], // R1
    [
      'W 2024 r. 14 osób było osadzonych w areszcie.',
      'W 2024 r. 14 osób było osadzonych w areszcie.',
    ], // R1
    [
      'Komisja odwiedziła Zakład Karny w Rawiczu, w którym przebywa Pan Tomasz Wrona.',
      'Komisja odwiedziła [DANE SZCZEGÓLNE], w którym przebywa Pan [IMIĘ I NAZWISKO].',
    ], // R3
    [
      'Delegacja wójta była w Areszcie Śledczym w Poznaniu, gdzie od marca przebywa Pan Adam Lis.',
      'Delegacja wójta była w [DANE SZCZEGÓLNE], gdzie od marca przebywa Pan [IMIĘ I NAZWISKO].',
    ], // R3
    [
      'Zastępca Dyrektora Okręgowego Służby Więziennej był w Areszcie Śledczym w Poznaniu, gdzie przebywa jego syn.',
      'Zastępca Dyrektora Okręgowego Służby Więziennej był w [DANE SZCZEGÓLNE], gdzie przebywa jego syn.',
    ], // R3
    [
      'Delegacja Rady Gminy odwiedziła Dom Dziecka w Kole, w którym przebywa wnuk radnej Ewy Lis.',
      'Delegacja Rady Gminy odwiedziła [DANE SZCZEGÓLNE], w którym przebywa wnuk radnej [IMIĘ I NAZWISKO].',
    ], // R3
    [
      'Ośrodek dla ofiar przemocy, w którym od stycznia przebywa Pani Anna Mazur, mieści się przy ul. Lipowej.',
      '[DANE SZCZEGÓLNE], w którym od stycznia przebywa Pani [IMIĘ I NAZWISKO], mieści się przy ul. Lipowej.',
    ], // R3
    [
      'Poseł Jan Kowalski był w Zakładzie Karnym we Wronkach z wizytą u brata Adama Kowalskiego, który odbywa tam karę.',
      'Poseł [IMIĘ I NAZWISKO] był w Zakładzie Karnym we Wronkach z wizytą u brata [IMIĘ I NAZWISKO], który [DANE SZCZEGÓLNE].',
    ], // R4
    [
      'Kurator był w zakładzie karnym w sprawie podopiecznego Jana Nowaka, osadzonego od 2022 r.',
      'Kurator był w zakładzie karnym w sprawie podopiecznego [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] od 2022 r.',
    ], // R4
    [
      'Kurator rozmawiał z podopiecznym Janem Nowakiem, osadzonym od 2022 r.',
      'Kurator rozmawiał z podopiecznym [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] od 2022 r.',
    ], // R4
    [
      'Poseł Jan Nowak był w Zakładzie Karnym w Rawiczu w ramach kontroli; w latach 2010–2012 odbywał tam karę.',
      'Poseł [IMIĘ I NAZWISKO] był w Zakładzie Karnym w Rawiczu w ramach kontroli; w latach 2010–2012 [DANE SZCZEGÓLNE].',
    ], // R5
    [
      'Wójt Jan Nowak był w Areszcie Śledczym w Krakowie z okazji świąt, a od 3 maja sam jest w nim tymczasowo aresztowany.',
      'Wójt [IMIĘ I NAZWISKO] był [DANE SZCZEGÓLNE] z okazji świąt, a od 3 maja sam jest [DANE SZCZEGÓLNE].',
    ], // R5
    [
      'Pani Anna Nowak była w Zakładzie Karnym w Rawiczu w sprawie podopiecznego, a jej mąż Jan Nowak jest tam osadzony.',
      'Pani [IMIĘ I NAZWISKO] była [DANE SZCZEGÓLNE] w sprawie podopiecznego, a jej mąż [IMIĘ I NAZWISKO] jest [DANE SZCZEGÓLNE].',
    ], // R5
    [
      'Pan Jan Nowak jest tymczasowo aresztowany od 3 maja.',
      'Pan [IMIĘ I NAZWISKO] jest [DANE SZCZEGÓLNE] od 3 maja.',
    ], // R5
    [
      'Pan Jan Nowak był w nim osadzony w latach 2010–2012.',
      'Pan [IMIĘ I NAZWISKO] był [DANE SZCZEGÓLNE] w latach 2010–2012.',
    ], // R5
    [
      'Pan Adam Lis pracuje w hostelu dla osób doznających przemocy, w którym sam przebywał w 2023 r.',
      'Pan [IMIĘ I NAZWISKO] pracuje w [DANE SZCZEGÓLNE], w którym sam przebywał w 2023 r.',
    ], // R6
    [
      'Pani Ewa Mazur pracuje w Domu Dziecka nr 2 jako wychowawczyni, a jej córka Zuzanna przebywa w tym domu dziecka od 2023 r.',
      'Pani [IMIĘ I NAZWISKO] pracuje w Domu Dziecka nr 2 jako wychowawczyni, a jej córka [IMIĘ I NAZWISKO] przebywa [DANE SZCZEGÓLNE] od 2023 r.',
    ], // R6
    [
      'Pani Ewa Mazur pracuje jako psycholog w ośrodku dla ofiar przemocy, w którym od stycznia przebywa jej siostra Anna Mazur.',
      'Pani [IMIĘ I NAZWISKO] pracuje jako psycholog w [DANE SZCZEGÓLNE], w którym od stycznia przebywa jej siostra [IMIĘ I NAZWISKO].',
    ], // R6
    [
      'Jej córka Zuzanna Mazur przebywa w tym domu dziecka od 2023 r.',
      'Jej córka [IMIĘ I NAZWISKO] przebywa [DANE SZCZEGÓLNE] od 2023 r.',
    ], // R6
    [
      'Niebieska Karta nie została założona wobec Pana Kowalskiego, ale została założona wobec jego żony Ewy Kowalskiej.',
      'Niebieska Karta nie została założona wobec Pana [IMIĘ I NAZWISKO], ale [DANE SZCZEGÓLNE] wobec jego żony [IMIĘ I NAZWISKO].',
    ], // R7
    [
      'Procedura „Niebieskie Karty” nie została wszczęta wobec Pani Ewy Lis, ale toczy się wobec jej córki Anny Lis.',
      'Procedura „Niebieskie Karty” nie została wszczęta wobec Pani [IMIĘ I NAZWISKO], ale [DANE SZCZEGÓLNE] wobec jej córki [IMIĘ I NAZWISKO].',
    ], // R7
    [
      'Formularz „Niebieska Karta – A” został wypełniony wobec Pana Jana Nowaka.',
      '[DANE SZCZEGÓLNE] został wypełniony wobec Pana [IMIĘ I NAZWISKO].',
    ], // R8
    [
      'Formularz „Niebieska Karta – A” wypełniono 12 marca wobec Pana Jana Nowaka.',
      '[DANE SZCZEGÓLNE] wypełniono 12 marca wobec Pana [IMIĘ I NAZWISKO].',
    ], // R8
    [
      'Kodeks karny wykonawczy przewiduje warunkowe przedterminowe zwolnienie; Pan Jan Nowak został warunkowo przedterminowo zwolniony w maju 2024 r.',
      'Kodeks karny wykonawczy przewiduje warunkowe przedterminowe zwolnienie; Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] w maju 2024 r.',
    ], // R9
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbycia reszty kary w maju 2024 r.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] w maju 2024 r.',
    ], // R9
    ['Pan Jan Nowak jest notowany przez Policję.', 'Pan [IMIĘ I NAZWISKO] jest [DANE SZCZEGÓLNE].'], // R9
    ['Pan Jan Nowak był notowany przez Policję.', 'Pan [IMIĘ I NAZWISKO] był [DANE SZCZEGÓLNE].'], // R9
    [
      'Pan Jan Nowak 58 razy był notowany przez Policję.',
      'Pan [IMIĘ I NAZWISKO] 58 razy był [DANE SZCZEGÓLNE].',
    ], // R9
    [
      'Kodeks karny wykonawczy przewiduje warunkowe przedterminowe zwolnienie.',
      'Kodeks karny wykonawczy przewiduje warunkowe przedterminowe zwolnienie.',
    ], // R9
    [
      'Art. 77 Kodeksu karnego przewiduje warunkowe przedterminowe zwolnienie.',
      'Art. 77 Kodeksu karnego przewiduje warunkowe przedterminowe zwolnienie.',
    ], // R9: przepis w podmiocie, bez osoby
    [
      'Sąd Penitencjarny przewiduje warunkowe przedterminowe zwolnienie Pana Jana Nowaka z dniem 5 maja.',
      'Sąd Penitencjarny przewiduje [DANE SZCZEGÓLNE] Pana [IMIĘ I NAZWISKO] z dniem 5 maja.',
    ], // R9: sąd, nie przepis
    [
      'Postanowienie Sądu przewiduje warunkowe przedterminowe zwolnienie skazanego Jana Nowaka.',
      'Postanowienie Sądu przewiduje [DANE SZCZEGÓLNE] skazanego [IMIĘ I NAZWISKO].',
    ], // R9
    [
      'Plan resocjalizacji przewiduje warunkowe przedterminowe zwolnienie Jana Nowaka po odbyciu połowy kary.',
      'Plan resocjalizacji przewiduje [DANE SZCZEGÓLNE] [IMIĘ I NAZWISKO] [DANE SZCZEGÓLNE].',
    ], // R9
    [
      'Poseł na Sejm RP był w Zakładzie Karnym w Sztumie w ramach interwencji poselskiej.',
      'Poseł na Sejm RP był [DANE SZCZEGÓLNE] w ramach interwencji poselskiej.',
    ], // R15: jak w HEAD (znaczniki wizyty bez poszerzeń)
    [
      'Kierownik Referatu przebywał w Areszcie Śledczym w Elblągu, gdzie przeprowadził kontrolę.',
      'Kierownik Referatu przebywał [DANE SZCZEGÓLNE], gdzie przeprowadził kontrolę.',
    ], // R15: jak w HEAD
    [
      'Starosta był w Zakładzie Karnym w Sztumie, gdzie przekazał sprzęt sportowy.',
      'Starosta był [DANE SZCZEGÓLNE], gdzie przekazał sprzęt sportowy.',
    ], // R15: jak w HEAD
    [
      'Burmistrz był w Zakładzie Karnym w Sztumie, gdzie omówiono zatrudnianie więźniów przy pracach porządkowych.',
      'Burmistrz był [DANE SZCZEGÓLNE], gdzie omówiono zatrudnianie więźniów przy pracach porządkowych.',
    ], // R15: jak w HEAD
    [
      'Wójt Gminy przebywał w Areszcie Śledczym w Elblągu podczas Dnia Otwartego.',
      'Wójt Gminy przebywał [DANE SZCZEGÓLNE] podczas Dnia Otwartego.',
    ], // R15: jak w HEAD
    [
      'Sekretarz Gminy był w Areszcie Śledczym w Elblągu w sprawie zatrudnienia skazanych.',
      'Sekretarz Gminy był [DANE SZCZEGÓLNE] w sprawie zatrudnienia skazanych.',
    ], // R15: jak w HEAD
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 1): funkcja związkowa tylko w jednostce związku,
// znak wyboru w statystyce tylko w tym samym członie, „warunkowo zwolniony” tylko z karą albo zakładem karnym,
// pobyt w zdaniu względnym w obu szykach i z „do którego trafił”, łącznik „była” przy miejscu tylko ze znakiem pobytu.
test('dane szczególne: kontrola poprawek przeglądu v0.50.0 (związek, statystyka, zwolnienie, pobyt)', () => {
  const cases: Array<[string, string]> = [
    [
      'W negocjacjach z NSZZ „Solidarność” pracodawcę reprezentował Pan Jan Nowak, prezes zarządu spółki.',
      'W negocjacjach z NSZZ „Solidarność” pracodawcę reprezentował Pan [IMIĘ I NAZWISKO], prezes zarządu spółki.',
    ],
    [
      'Na spotkaniu z ZNP gminę reprezentowała Pani Anna Lis, przewodnicząca komisji oświaty Rady Gminy.',
      'Na spotkaniu z ZNP gminę reprezentowała Pani [IMIĘ I NAZWISKO], przewodnicząca komisji oświaty Rady Gminy.',
    ],
    [
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan Jan Nowak, przewodniczący zarządu oddziału związku.',
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] oddziału związku.',
    ],
    [
      'Pismo do NSZZ „Solidarność” złożył Pan Jan Nowak, przewodniczący komisji zakładowej w Hucie.',
      'Pismo do NSZZ „Solidarność” złożył Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] w Hucie.',
    ],
    [
      'Sąd ograniczył władzę rodzicielską w 12 sprawach, zestawienie przygotowała m.in. Pani Ewa Kot.',
      'Sąd ograniczył władzę rodzicielską w 12 sprawach, zestawienie przygotowała m.in. Pani [IMIĘ I NAZWISKO].',
    ],
    [
      'Pan Jan Nowak został warunkowo zwolniony z opłaty skarbowej.',
      'Pan [IMIĘ I NAZWISKO] został warunkowo zwolniony z opłaty skarbowej.',
    ],
    [
      'Przedsiębiorca Jan Nowak został warunkowo zwolniony z obowiązku zapłaty kary umownej.',
      'Przedsiębiorca [IMIĘ I NAZWISKO] został warunkowo zwolniony z obowiązku zapłaty kary umownej.',
    ],
    [
      'Pan Jan Nowak został warunkowo zwolniony z odbycia reszty kary.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Zakład Karny w Rawiczu, w którym Pan Jan Nowak przebywa od marca, odmówił widzenia.',
      '[DANE SZCZEGÓLNE], w którym Pan [IMIĘ I NAZWISKO] przebywa od marca, odmówił widzenia.',
    ],
    [
      'Zakład Karny w Rawiczu, w którym osadzony jest Pan Jan Nowak, przekazał opinię.',
      '[DANE SZCZEGÓLNE], w którym osadzony jest Pan [IMIĘ I NAZWISKO], przekazał opinię.',
    ],
    [
      'Zakład Karny w Rawiczu, do którego trafił Pan Jan Nowak, przekazał opinię.',
      '[DANE SZCZEGÓLNE], do którego trafił Pan [IMIĘ I NAZWISKO], przekazał opinię.',
    ],
    [
      'Zakład Karny w Rawiczu, w którym Pan Jan Nowak był z wizytą, przekazał podziękowania.',
      'Zakład Karny w Rawiczu, w którym Pan [IMIĘ I NAZWISKO] był z wizytą, przekazał podziękowania.',
    ],
    [
      'Pani Anna Lis była w Domu Dziecka w Rawiczu z wizytą. Jej córka też była w tym domu dziecka na wycieczce.',
      'Pani [IMIĘ I NAZWISKO] była w Domu Dziecka w Rawiczu z wizytą. Jej córka też była w tym domu dziecka na wycieczce.',
    ],
    ['Jej córka jest w tym domu dziecka od 2023 r.', 'Jej córka jest [DANE SZCZEGÓLNE] od 2023 r.'],
    ['Jej córka nadal jest w tym domu dziecka.', 'Jej córka nadal jest [DANE SZCZEGÓLNE].'],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 2): pobyt w zdaniu względnym bez wizyty, kontroli
// i pracy w tym zdaniu, para bez tytułu tylko z imieniem; „przedterminowo zwolniony” z czegoś innego niż kara jawne;
// dalsza jednostka związku („oddziału”) tylko bez innego właściciela po niej.
test('dane szczególne: kontrola poprawek przeglądu v0.50.0, runda naprawy 2 (pobyt, zwolnienie, związek)', () => {
  const cases: Array<[string, string]> = [
    [
      'Zakład Karny w Rawiczu, w którym przebywał z wizytą wiceminister Jan Nowak, otrzymał nowe wyposażenie.',
      'Zakład Karny w Rawiczu, w którym przebywał z wizytą wiceminister [IMIĘ I NAZWISKO], otrzymał nowe wyposażenie.',
    ],
    [
      'Zakład Karny w Rawiczu, gdzie przebywał Pan Jan Nowak w ramach kontroli NIK, przekazał wyjaśnienia.',
      'Zakład Karny w Rawiczu, gdzie przebywał Pan [IMIĘ I NAZWISKO] w ramach kontroli NIK, przekazał wyjaśnienia.',
    ],
    [
      'Zakład Karny w Rawiczu, w którym przebywała Komisja Sejmowa, otrzymał dofinansowanie.',
      'Zakład Karny w Rawiczu, w którym przebywała Komisja Sejmowa, otrzymał dofinansowanie.',
    ],
    [
      'Areszt Śledczy w Poznaniu, do którego skierowano Pana Jana Nowaka do pracy w dziale ewidencji, ogłosił nabór.',
      'Areszt Śledczy w Poznaniu, do którego skierowano Pana [IMIĘ I NAZWISKO] do pracy w dziale ewidencji, ogłosił nabór.',
    ],
    [
      'Zakład Karny w Rawiczu, w którym przebywa Tomasz Wrona, odmówił widzenia.',
      '[DANE SZCZEGÓLNE], w którym przebywa [IMIĘ I NAZWISKO], odmówił widzenia.',
    ],
    [
      'Zakład Karny w Rawiczu, w którym przebywa Pan Tomasz Wrona, odmówił widzenia.',
      '[DANE SZCZEGÓLNE], w którym przebywa Pan [IMIĘ I NAZWISKO], odmówił widzenia.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony z zasadniczej służby wojskowej.',
      'Pan [IMIĘ I NAZWISKO] został przedterminowo zwolniony z zasadniczej służby wojskowej.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony ze stanowiska dyrektora szkoły.',
      'Pan [IMIĘ I NAZWISKO] został przedterminowo zwolniony ze stanowiska dyrektora szkoły.',
    ],
    [
      'Pani Anna Lis została przedterminowo zwolniona z obowiązku spłaty pożyczki.',
      'Pani [IMIĘ I NAZWISKO] została przedterminowo zwolniona z obowiązku spłaty pożyczki.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony w maju 2024 r.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] w maju 2024 r.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony z zakładu karnego w maju 2024 r.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] w maju 2024 r.',
    ],
    [
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan Jan Nowak, członek zarządu oddziału spółki.',
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan [IMIĘ I NAZWISKO], członek zarządu oddziału spółki.',
    ],
    [
      'W spotkaniu z ZNP wziął udział Pan Jan Nowak, członek zarządu oddziału powiatowego PCK.',
      'W spotkaniu z ZNP wziął udział Pan [IMIĘ I NAZWISKO], członek zarządu oddziału powiatowego PCK.',
    ],
    // runda naprawy 3: dalsza jednostka bez związku po niej i bez przymiotnika związkowego zostaje jawna (związek wcześniej w zdaniu bywa tylko stroną rozmów)
    [
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan Jan Nowak, członek zarządu oddziału w Gdańsku.',
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan [IMIĘ I NAZWISKO], członek zarządu oddziału w Gdańsku.',
    ],
    [
      'W spotkaniu z ZNP wziął udział Pan Jan Nowak, członek zarządu oddziału powiatowego związku.',
      'W spotkaniu z ZNP wziął udział Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] oddziału powiatowego związku.',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola poprawek przeglądu v0.50.0 (2026-12-08, runda naprawy 3): zwolnienie z kary rozpoznawane po klasie
// wyrazów odbywania i części kary przed „kary” („z odbywania kary”, „z dalszego odbywania kary”, „z odbycia
// pozostałej części kary”) i po jednostce penitencjarnej; dalsza jednostka związku tylko z pozytywnym znakiem
// (związek po niej albo przymiotnik związkowy), bo związek wcześniej w zdaniu bywa tylko stroną rozmów.
test('dane szczególne: kontrola poprawek przeglądu v0.50.0, runda naprawy 3 (zwolnienie z kary, jednostka związku)', () => {
  const cases: Array<[string, string]> = [
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbywania kary pozbawienia wolności.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbywania reszty kary.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z dalszego odbywania kary.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo zwolniony z odbycia pozostałej części kary.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pani Anna Lis została warunkowo zwolniona z odbywania kary w marcu 2024 r.',
      'Pani [IMIĘ I NAZWISKO] została [DANE SZCZEGÓLNE] w marcu 2024 r.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony z jednostki penitencjarnej w Rawiczu.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z jednostki penitencjarnej w Rawiczu.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo zwolniony z kary umownej.',
      'Pan [IMIĘ I NAZWISKO] został warunkowo zwolniony z kary umownej.',
    ],
    [
      'Przedsiębiorca Jan Nowak został warunkowo zwolniony z obowiązku zapłaty kary umownej.',
      'Przedsiębiorca [IMIĘ I NAZWISKO] został warunkowo zwolniony z obowiązku zapłaty kary umownej.',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony z odbywania służby wojskowej.',
      'Pan [IMIĘ I NAZWISKO] został przedterminowo zwolniony z odbywania służby wojskowej.',
    ],
    [
      'W negocjacjach z NSZZ „Solidarność” stronę pracodawcy reprezentował Pan Jan Nowak, członek zarządu oddziału w Gdańsku.',
      'W negocjacjach z NSZZ „Solidarność” stronę pracodawcy reprezentował Pan [IMIĘ I NAZWISKO], członek zarządu oddziału w Gdańsku.',
    ],
    [
      'W spotkaniu z ZNP wziął udział Pan Jan Nowak, członek zarządu oddziału.',
      'W spotkaniu z ZNP wziął udział Pan [IMIĘ I NAZWISKO], członek zarządu oddziału.',
    ],
    [
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan Jan Nowak, członek zarządu oddziału powiatowego związku.',
      'W rozmowach z NSZZ „Solidarność” uczestniczył Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE] oddziału powiatowego związku.',
    ],
    [
      'Pismo do NSZZ „Solidarność” złożył Pan Jan Nowak, przewodniczący komisji zakładowej.',
      'Pismo do NSZZ „Solidarność” złożył Pan [IMIĘ I NAZWISKO], [DANE SZCZEGÓLNE].',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Kontrola rundy 3 (2026-12-08): „z dniem”, „z końcem”, „z uwagi na” po „przedterminowo zwolniony” to okolicznik, nie
// przedmiot zwolnienia (jawne tylko z opłatą, obowiązkiem, służbą, pracą); wymiar kary i zakład po zwolnieniu pod tą
// samą maską, bo „[DANE SZCZEGÓLNE] 3 lat pozbawienia wolności” i „[DANE SZCZEGÓLNE] z aresztu śledczego” zdradzają fakt.
test('dane szczególne: zwolnienie z kary z okolicznikiem, wymiarem i zakładem pod jedną maską', () => {
  const cases: Array<[string, string]> = [
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z dniem 5 maja 2024 r.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] z dniem 5 maja 2024 r.',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z końcem marca.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] z końcem marca.',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z uwagi na dobre sprawowanie.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] z uwagi na dobre sprawowanie.',
    ],
    [
      'Postanowieniem z dnia 3 marca 2024 r. Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbycia reszty kary 3 lat pozbawienia wolności orzeczonej wyrokiem Sądu Rejonowego w Lublinie.',
      'Postanowieniem z dnia 3 marca 2024 r. Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE] orzeczonej wyrokiem Sądu Rejonowego w Lublinie.',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbycia reszty kary pozbawienia wolności w wymiarze 2 lat i 6 miesięcy.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został przedterminowo zwolniony z aresztu śledczego w Krakowie.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z Zakładu Karnego w Wołowie.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z ZK Wołów.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z więzienia w Rawiczu.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    [
      'Pan Jan Nowak został warunkowo przedterminowo zwolniony z odbycia reszty kary w Zakładzie Karnym w Wołowie.',
      'Pan [IMIĘ I NAZWISKO] został [DANE SZCZEGÓLNE].',
    ],
    // przedmiot inny niż kara zostaje jawny
    [
      'Pan Jan Nowak został przedterminowo zwolniony z pracy.',
      'Pan [IMIĘ I NAZWISKO] został przedterminowo zwolniony z pracy.',
    ],
    [
      'Pan Jan Nowak został warunkowo zwolniony z opłaty skarbowej.',
      'Pan [IMIĘ I NAZWISKO] został warunkowo zwolniony z opłaty skarbowej.',
    ],
    [
      'Skazany może zostać warunkowo przedterminowo zwolniony po odbyciu połowy kary.',
      'Skazany może zostać warunkowo przedterminowo zwolniony po odbyciu połowy kary.',
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Data między „warunkowo zwolniony” a zakładem karnym, aresztem albo karą (luka z docs/KOMPROMISY-AUDYT-2026-12-08.md):
// data wchodzi pod tę samą maskę, bo inaczej zostawałby jawny zakład za nią. Tylko zamknięta budowa daty.
test('dane szczególne: zwolnienie z kary z datą między imiesłowem a zakładem albo karą', () => {
  const facts = [
    'z dniem 5 maja 2024 r. z Zakładu Karnego w Wołowie',
    'dnia 5 maja 2024 roku z Zakładu Karnego nr 2 w Strzelcach Opolskich',
    'w dniu 05.05.2024 r. z aresztu śledczego w Krakowie',
    'w dniu 5 maja br. z ZK Wołów',
    'w maju 2024 r. z więzienia w Rawiczu',
    'w 2024 r. z jednostki penitencjarnej w Rawiczu',
    'z końcem maja 2024 r. z odbycia reszty kary pozbawienia wolności',
    '5 maja 2024 r. z odbywania kary',
    'z dniem 5 maja\n2024 r. z Zakładu Karnego w Wołowie',
  ];
  for (const how of ['warunkowo', 'warunkowo przedterminowo', 'przedterminowo'])
    for (const f of facts) {
      const t = `Pan Jan Nowak został ${how} zwolniony ${f}.`;
      const want = `Pan ${N} został ${S}.`;
      expect(redactPII(t).redacted, t).toBe(want);
      expect(redactPII(want).redacted, t).toBe(want);
    }
  // zwolnienie z czegoś innego niż kara jest jawne także z datą, również gdy zakład karny stoi wcześniej w piśmie
  const open = [
    'został warunkowo zwolniony z dniem 5 maja 2024 r. z opłaty skarbowej.',
    'został warunkowo zwolniony z dniem 5 maja 2024 r. z obowiązku zapłaty kary umownej.',
    'został warunkowo zwolniony w maju 2024 r. z kary umownej.',
    'został warunkowo zwolniony w dniu 05.05.2024 r. z egzaminu.',
    'został przedterminowo zwolniony z dniem 5 maja 2024 r. z zasadniczej służby wojskowej.',
    'został przedterminowo zwolniony dnia 5 maja 2024 r. z pracy.',
    'został warunkowo zwolniony z dniem 5 maja 2024 r.',
    'nie został warunkowo zwolniony z dniem 5 maja 2024 r. z Zakładu Karnego w Wołowie.',
  ];
  for (const o of open) {
    const want = `Pan ${N} ${o}`;
    expect(redactPII(`Pan Jan Nowak ${o}`).redacted, o).toBe(want);
    expect(redactPII(want).redacted, o).toBe(want);
  }
  const rules = [
    'Skazany może zostać warunkowo zwolniony z dniem 5 maja 2024 r. z zakładu karnego.',
    'Jeżeli skazany został warunkowo zwolniony w maju 2024 r. z zakładu karnego, dozór sprawuje kurator.',
    'Pismo z Zakładu Karnego w Wołowie. Przedsiębiorca został warunkowo zwolniony z dniem 5 maja 2024 r. z opłaty skarbowej.',
  ];
  for (const t of rules) expect(redactPII(t).redacted, t).toBe(t);
});

// Zakład karny albo areszt jako adres strony w jej danych to pobyt osoby w zakładzie, tak jak w prozie.
// Nazwa i adres zakładu bez etykiety adresu strony (nagłówek albo stopka pisma zakładu) zostają jawne.
test('dane szczególne: zakład karny albo areszt pod etykietą adresu strony', () => {
  const cases: Array<[string, string]> = [
    [
      'Wnioskodawca: Marek Lis\nAdres do korespondencji: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
      `Wnioskodawca: ${N}\nAdres do korespondencji: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    [
      'Adres do doręczeń: Zakład Karny nr 1 w Strzelcach Opolskich, ul. Kozielska 1, 47-100 Strzelce Opolskie\nWnioskodawca: Marek Lis',
      `Adres do doręczeń: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\nWnioskodawca: ${N}`,
    ],
    [
      'Wnioskodawca: Marek Lis\nAdres do korespondencji:\nAreszt Śledczy w Krakowie\nul. Montelupich 7\n31-155 Kraków',
      `Wnioskodawca: ${N}\nAdres do korespondencji:\n${S}\n[ADRES]\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    [
      'Marek Lis\nPESEL: 85010112345\nAdres do doręczeń: ZK Wronki, ul. Kpt. Mieczysława Pawłowskiego 7, 64-510 Wronki',
      `${N}\nPESEL: [PESEL]\nAdres do doręczeń: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    // sam zwrot „Pan/Pani” nad etykietą nie jest znakiem strony (tak bywa podpisany pracownik zakładu):
    // nazwa skrótowa zostaje jak przed regułą
    [
      'Pan Marek Lis\nAdres do doręczeń: ZK Wronki, ul. Kpt. Mieczysława Pawłowskiego 7, 64-510 Wronki',
      `Pan ${N}\nAdres do doręczeń: ZK Wronki, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    // urzędowa nazwa w mianowniku bez przyimka: cała pod maską, razem z miejscowością
    [
      'Wnioskodawca: Jan Kowalski\nAdres do doręczeń: Areszt Śledczy Warszawa-Białołęka, ul. Ciupagi 1, 03-016 Warszawa',
      `Wnioskodawca: ${N}\nAdres do doręczeń: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    [
      'Skazany: Jan Kowalski\nAdres do doręczeń: Areszt Śledczy Kraków, ul. Montelupich 7, 31-155 Kraków',
      `Skazany: ${N}\nAdres do doręczeń: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
    // siedziba zakładu w nagłówku pisma i inna instytucja pod etykietą adresu zostają
    [
      'Zakład Karny nr 1 w Strzelcach Opolskich\nul. Kozielska 1\n47-100 Strzelce Opolskie\n\nSąd Rejonowy w Opolu',
      'Zakład Karny nr 1 w Strzelcach Opolskich\nul. Kozielska 1\n47-100 Strzelce Opolskie\n\nSąd Rejonowy w Opolu',
    ],
    [
      'Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków\n\nSąd Rejonowy w Kole',
      'Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków\n\nSąd Rejonowy w Kole',
    ],
    [
      'Adres do korespondencji: Urząd Gminy Mielnik, ul. Piaskowa 1, 17-307 Mielnik',
      'Adres do korespondencji: Urząd Gminy Mielnik, ul. Piaskowa 1, 17-307 Mielnik',
    ],
    // skrzynka zakładu w polu strony zdradza zakład i miejscowość: zakryta od razu, nie dopiero
    // w drugim przebiegu
    [
      'Wnioskodawca: Jan Kowalski\nAdres do doręczeń: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki, e-mail: zk_wronki@sw.gov.pl',
      `Wnioskodawca: ${N}\nAdres do doręczeń: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ], e-mail: [EMAIL]`,
    ],
    [
      'Jan Kowalski, adres do korespondencji: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
      `${N}, adres do korespondencji: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Te same etykiety („Adres do korespondencji:”, „Adres korespondencyjny:”) podpisują też adres samego
// zakładu: stopka pisma zakładu, informacja dla odwiedzających. Bez ścisłego znaku strony w bloku
// (etykieta strony, PESEL jako dana, imię i nazwisko przed etykietą) pole, telefon i skrzynka zostają jawne.
test('dane szczególne: adres korespondencyjny samego zakładu karnego zostaje jawny', () => {
  const cases = [
    'Adres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki, tel. 67 254 12 00, e-mail: zk_wronki@sw.gov.pl',
    'Wronki, 12 marca 2026 r.\nSzanowny Panie,\nw odpowiedzi na wniosek z dnia 2 marca 2026 r. informuję, że widzenie zostało wyznaczone na 20 marca.\nDyrektor\n\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki, tel. 67 254 12 00, e-mail: zk_wronki@sw.gov.pl',
    'Informacja dla odwiedzających\nAdres korespondencyjny: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków\nGodziny widzeń: wtorek 9-15',
    'Zakład Karny we Wronkach\nul. Kłodzka 1, 64-510 Wronki\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki\ntel. 67 254 12 00',
  ];
  for (const t of cases) {
    const once = redactPII(t).redacted;
    expect(once, t).toBe(t);
    expect(redactPII(once).redacted, t).toBe(once);
  }
});

// Słowo „PESEL” w prozie, „Imię i nazwisko:” pracownika sprawy albo „Pan/Pani X” w treści pisma zakładu
// nie są znakiem strony: adres, telefon i skrzynka zakładu zostają jawne (osoby i tak są zakryte).
test('dane szczególne: osoba albo słowo PESEL w piśmie zakładu nie czynią z jego adresu adresu strony', () => {
  const cases: Array<[string, string]> = [
    [
      'Uprzejmie informuję, że korespondencję należy kierować na adres:\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki.\nPESEL osadzonego należy podać w tytule.',
      'Uprzejmie informuję, że korespondencję należy kierować na adres:\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki.\nPESEL osadzonego należy podać w tytule.',
    ],
    [
      'Informacja dla odwiedzających\nPrzy wejściu należy okazać dowód osobisty, a cudzoziemcy także numer PESEL.\nAdres korespondencyjny: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
      'Informacja dla odwiedzających\nPrzy wejściu należy okazać dowód osobisty, a cudzoziemcy także numer PESEL.\nAdres korespondencyjny: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
    ],
    [
      'Sprawę prowadzi:\nImię i nazwisko: Anna Nowak, st. inspektor\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki',
      `Sprawę prowadzi:\nImię i nazwisko: ${N}, st. inspektor\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki`,
    ],
    [
      'Pan Jan Kowalski może otrzymywać paczki raz w miesiącu.\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki',
      `Pan ${N} może otrzymywać paczki raz w miesiącu.\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki`,
    ],
    [
      'Zakład Karny we Wronkach\nDyrektor\nPani Anna Nowak\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki, e-mail: zk_wronki@sw.gov.pl',
      `Zakład Karny we Wronkach\nDyrektor\nPani ${N}\nAdres do korespondencji: Zakład Karny we Wronkach, ul. Kłodzka 1, 64-510 Wronki, e-mail: zk_wronki@sw.gov.pl`,
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

// Stroną bywa też instytucja („Pozwany: Skarb Państwa – Dyrektor Zakładu Karnego”, „Wierzyciel: Zakład
// Karny”), a nagłówek bez wartości („Uczestnicy szkolenia:”) nie wskazuje nikogo: adres zakładu jawny.
test('dane szczególne: etykieta strony z instytucją albo bez wartości nie czyni z adresu zakładu adresu strony', () => {
  const zk = 'Zakład Karny w Rawiczu, ul. Kamienna 1, 63-900 Rawicz';
  const keep = [
    `Pozwany: Skarb Państwa – Dyrektor Zakładu Karnego w Rawiczu\nAdres do doręczeń: ${zk}, e-mail: zk_rawicz@sw.gov.pl`,
    `Wierzyciel: Zakład Karny w Rawiczu\nAdres do korespondencji: ${zk}, e-mail: zk_rawicz@sw.gov.pl`,
    `Strony: Skarb Państwa – Dyrektor Zakładu Karnego w Rawiczu\nAdres do korespondencji: ${zk}`,
    'Uczestnicy szkolenia:\nAdres do korespondencji: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
  ];
  for (const t of keep) expect(redactPII(t).redacted, t).toBe(t);
  const masked: Array<[string, string]> = [
    [
      `Powód: Jan Kowalski\nAdres do doręczeń: ${zk}\n\nPozwany: Skarb Państwa – Dyrektor Zakładu Karnego w Rawiczu\nAdres do doręczeń: ${zk}`,
      `Powód: ${N}\nAdres do doręczeń: [DANE SZCZEGÓLNE], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]\n\nPozwany: Skarb Państwa – Dyrektor Zakładu Karnego w Rawiczu\nAdres do doręczeń: ${zk}`,
    ],
    [
      'Wnioskodawca:\nJan Kowalski\nAdres do korespondencji: Areszt Śledczy w Krakowie, ul. Montelupich 7, 31-155 Kraków',
      `Wnioskodawca:\n${N}\nAdres do korespondencji: [DANE SZCZEGÓLNE], [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
    ],
  ];
  for (const [t, want] of masked) {
    const r = redactPII(t).redacted;
    expect(r, t).toBe(want);
    expect(redactPII(r).redacted).toBe(r);
  }
});

// Oddział zewnętrzny to część nazwy zakładu: jego miejscowość wskazuje miejsce pobytu osoby dokładniej
// niż sama nazwa aresztu, więc cała nazwa idzie pod jedną maskę.
test('dane szczególne: areszt albo zakład karny z oddziałem zewnętrznym jako adres strony', () => {
  const T = 'Areszt Śledczy w Białymstoku';
  const O = 'Oddział Zewnętrzny w Hajnówce';
  const names = [
    `${T} ${O}`,
    `${T}, ${O}`,
    `${T} - ${O}`,
    `${T} – ${O}`,
    `${T}-${O}`,
    `${T} (${O})`,
    `${T}\n${O}`,
    `${T},\n${O}`,
    `${T} –\n${O}`,
    `${T} Oddział\nZewnętrzny w Hajnówce`,
    'Zakład Karny nr 1 w Strzelcach Opolskich, Oddział Zewnętrzny w Nowym Wiśniczu',
    'Zakład Karny w Stargardzie Szczecińskim Oddział Zewnętrzny w Nowym Dworze Gdańskim',
    'Zakład Karny w Nowym Wiśniczu Oddział Zewnętrzny w Starych Babicach',
    'Areszt Śledczy Białystok Oddział Zewnętrzny Hajnówka',
    'Areszt Śledczy Oddział Zewnętrzny w Hajnówce',
    'ZK Barczewo OZ Hajnówka',
    'ZK Barczewo\nOddział Zewnętrzny w Hajnówce',
    'ZAKŁAD KARNY W NOWYM WIŚNICZU, ODDZIAŁ ZEWNĘTRZNY W HAJNÓWCE',
  ];
  for (const name of names) {
    const cases: Array<[string, string]> = [
      [
        `Wnioskodawca: Marek Lis\nAdres do korespondencji: ${name}, ul. Warszawska 67, 17-200 Hajnówka`,
        `Wnioskodawca: ${N}\nAdres do korespondencji: ${S}, [ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
      ],
      // przecinek i koniec wiersza przed ulicą: ulica oddziału też nie jest siedzibą nadawcy
      [
        `Marek Lis\nPESEL: 85010112345\nMiejsce pobytu:\n${name},\nul. Warszawska 67,\n17-200 Hajnówka`,
        `${N}\nPESEL: [PESEL]\nMiejsce pobytu:\n${S},\n[ADRES],\n[KOD-POCZTOWY] [MIEJSCOWOŚĆ]`,
      ],
    ];
    for (const [t, want] of cases) {
      const r = redactPII(t);
      expect(r.redacted, t).toBe(want);
      expect(redactPII(want).redacted, t).toBe(want);
    }
  }
});

test('dane szczególne: pobyt osoby w areszcie z oddziałem zewnętrznym', () => {
  const cases: Array<[string, string]> = [
    [
      'Pan Jan Nowak przebywa w Areszcie Śledczym w Białymstoku Oddział Zewnętrzny w Hajnówce od maja.',
      `Pan ${N} przebywa ${S} od maja.`,
    ],
    [
      'Pan Jan Nowak przebywa w Areszcie Śledczym w Białymstoku, Oddziale Zewnętrznym w Hajnówce.',
      `Pan ${N} przebywa ${S}.`,
    ],
    [
      'Pan Jan Nowak przebywa w Zakładzie Karnym nr 2 w Łodzi –\nOddziale Zewnętrznym w Nowym Wiśniczu.',
      `Pan ${N} przebywa ${S}.`,
    ],
    [
      'Pan Jan Nowak trafił do Aresztu Śledczego w Białymstoku Oddziału Zewnętrznego w Hajnówce.',
      `Pan ${N} trafił ${S}.`,
    ],
    ['Pan Jan Nowak przebywa w ZK Barczewo OZ Hajnówka.', `Pan ${N} przebywa ${S}.`],
    [
      'Pan Jan Nowak opuścił Areszt Śledczy w Białymstoku, Oddział Zewnętrzny w Hajnówce.',
      `Pan ${N} opuścił ${S}.`,
    ],
    [
      'Areszt Śledczy w Białymstoku Oddział Zewnętrzny w Hajnówce, w którym przebywa Pan Jan Nowak, odmówił widzenia.',
      `${S}, w którym przebywa Pan ${N}, odmówił widzenia.`,
    ],
    // nowe zdanie o oddziale i inny oddział za zakładem nie należą do nazwy
    [
      'Pan Jan Nowak przebywa w Areszcie Śledczym w Białymstoku.\nOddział Zewnętrzny w Hajnówce ogłosił nabór.',
      `Pan ${N} przebywa ${S}.\nOddział Zewnętrzny w Hajnówce ogłosił nabór.`,
    ],
    [
      'Wnioskodawca: Marek Lis\nAdres do korespondencji: Zakład Karny w Rawiczu\nOddział Terenowy ZUS w Lesznie',
      `Wnioskodawca: ${N}\nAdres do korespondencji: ${S}\nOddział Terenowy ZUS w Lesznie`,
    ],
  ];
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});

test('dane szczególne: areszt z oddziałem zewnętrznym jako nadawca, adresat, pracodawca albo strona umowy zostaje jawny', () => {
  const T = 'Areszt Śledczy w Białymstoku';
  const O = 'Oddział Zewnętrzny w Hajnówce';
  const A = 'ul. Warszawska 67, 17-200 Hajnówka';
  const cases: Array<[string, string]> = [
    `${T}\n${O}\nul. Warszawska 67\n17-200 Hajnówka\n\nSąd Rejonowy w Bielsku Podlaskim`,
    `Dyrektor Aresztu Śledczego w Białymstoku\n${O}\n${A}\n\nWniosek o widzenie`,
    `Adres do korespondencji: ${T} ${O}, ${A}`,
    `Wierzyciel: ${T} ${O}\nAdres do korespondencji: ${T} ${O}, ${A}`,
    `Zamawiający: ${T} – ${O}, ${A}`,
    `W Areszcie Śledczym w Białymstoku ${O} przebywa 120 osadzonych.`,
  ].map((t): [string, string] => [t, t]);
  cases.push(
    [
      `Pracodawca: ${T} ${O}, ${A}\nPracownik: Jan Nowak`,
      `Pracodawca: ${T} ${O}, ${A}\nPracownik: ${N}`,
    ],
    [
      `Umowa zawarta pomiędzy: ${T}, ${O}, a Janem Nowakiem.`,
      `Umowa zawarta pomiędzy: ${T}, ${O}, a ${N}.`,
    ],
    [
      `Pani Anna Nowak pracuje w Areszcie Śledczym w Białymstoku ${O} jako psycholog.`,
      `Pani ${N} pracuje w Areszcie Śledczym w Białymstoku ${O} jako psycholog.`,
    ],
    [
      `Kurator Anna Nowak była w Areszcie Śledczym w Białymstoku ${O} na rozmowie z osadzonym.`,
      `Kurator ${N} była w Areszcie Śledczym w Białymstoku ${O} na rozmowie z osadzonym.`,
    ],
  );
  for (const [t, want] of cases) {
    expect(redactPII(t).redacted, t).toBe(want);
    expect(redactPII(want).redacted, t).toBe(want);
  }
});
