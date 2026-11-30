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

test('dane szczególne: cały przepis, cały wymiar kary i cała nazwa partii albo związku pod maską', () => {
  masked([
    ['Pan Jan Kos był karany za przestępstwo z art. 286 § 1 kk.', `Pan ${N} był ${S}.`],
    ['Pan Jan Kos był karany za kradzież z art. 278 § 1 k.k. w 2019 r.', `Pan ${N} był ${S} w 2019 r.`],
    ['Pan Jan Kos został skazany na karę grzywny w wysokości 100 stawek dziennych po 20 zł.', `Pan ${N} został ${S}.`],
    [
      'Pan Jan Kos został skazany na karę 2 lat i 6 miesięcy pozbawienia wolności z warunkowym zawieszeniem jej wykonania na okres 3 lat próby.',
      `Pan ${N} został ${S}.`,
    ],
    ['Pan Jan Kos odbywa karę 1 roku i 6 miesięcy pozbawienia wolności.', `Pan ${N} ${S}.`],
    ['Pan Nowak był skazany na 2 lata pozbawienia wolności w zawieszeniu.', `Pan ${N} był ${S}.`],
    ['Pan Jan Kos jest członkiem partii Prawo i Sprawiedliwość.', `Pan ${N} jest ${S}.`],
    ['Wnioskodawczyni jest członkiem partii politycznej Nowa Lewica i prosi o urlop.', `Wnioskodawczyni jest ${S} i prosi o urlop.`],
    ['Jan Kowalski jest członkiem OPZZ i NSZZ.', `${N} jest ${S}.`],
    ['Jan Kowalski jest członkiem partii politycznej.', `${N} jest ${S}.`],
    ['Jan Kowalski był\nkarany za kradzież.', `${N} był\n${S}.`],
    ['| Jan Nowak | 85010112345 | Odbywa karę pozbawienia wolności |', `| ${N} | [PESEL] | ${S} |`],
    ['Dariusz Kowalczyk jest osadzony od lipca 2024.', `${N} jest ${S} od lipca 2024.`],
    ['Pan Kowalski, który był skazany za kradzież, przebywa w areszcie śledczym.', `Pan ${N}, który był ${S}, przebywa ${S}.`],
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
  expect(r.found.find((f) => f.type === 'DANE-SZCZEGOLNE')?.count).toBe(r.redacted.split(S).length - 1);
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
    // jeden długi wiersz bez „\n”: szukanie końca wiersza tabeli nie może skanować całego tekstu
    (n: number) => 'Pacjent ubezwłasnowolniony. '.repeat(n / 28),
    (n: number) => 'Pacjent ubezwłasnowolniony, mandat karny. '.repeat(n / 42),
    (n: number) => 'Pan Kruk był karany za kradzież z art. 278 § 1 kk na karę grzywny. '.repeat(n / 68),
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
}, LIMIT_TESTU_CZASU);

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
    ['Pan Jan Nowak był karany przez Sąd Rejonowy w Kutnie.', `Pan ${N} był ${S} przez Sąd Rejonowy w Kutnie.`],
    ['Wnoszę o ograniczenie władzy rodzicielskiej ojca małoletniej Zofii.', `Wnoszę o ${S} ojca małoletniej Zofii.`],
  ]);
});

test('dane szczególne: cały czyn, cały wymiar kary z okresem próby i cała nazwa zakładu albo związku pod jedną maską', () => {
  masked([
    ['Wywiad środowiskowy: Pan Marek Wilk był skazany na karę 2 lat pozbawienia wolności w zawieszeniu na 4 lata.', `Wywiad środowiskowy: Pan ${N} był ${S}.`],
    ['Pan Marek Wilk był skazany na karę 2 lat pozbawienia wolności z warunkowym zawieszeniem jej wykonania na 3 lata.', `Pan ${N} był ${S}.`],
    ['Pan Marek Wilk był skazany na karę 10 miesięcy ograniczenia wolności polegającą na wykonywaniu nieodpłatnej kontrolowanej pracy na cele społeczne.', `Pan ${N} był ${S}.`],
    ['Były wójt gminy Dmosin został skazany na karę 2 lat pozbawienia wolności w zawieszeniu na 4 lata za przyjęcie korzyści majątkowej.', `Były wójt gminy Dmosin został ${S}.`],
    ['Pan Marek Wilk był skazany za znęcanie się nad żoną i dziećmi (art. 207 § 1 kk) na 2 lata pozbawienia wolności.', `Pan ${N} był ${S}.`],
    ['Pani Anna Lis była karana grzywną za wykroczenie z art. 119 k.w. (kradzież w sklepie).', `Pani ${N} była ${S}.`],
    ['Pan Marek Wilk został skazany wyrokiem Sądu Rejonowego w Sieradzu za przestępstwo z art. 207 § 1 k.k.', `Pan ${N} został ${S}.`],
    ['Pan Marek Wilk jest osadzony w Zakładzie Karnym w Garbalinie.', `Pan ${N} jest ${S}.`],
    ['Pan Adam Kos był karany grzywną w wysokości 300 zł za kradzież.', `Pan ${N} był ${S}.`],
    ['Pani Jolanta Lis była karana za wykroczenie z art. 51 § 1 k.w. grzywną w wysokości 500 zł.', `Pani ${N} była ${S}.`],
    ['Oskarżonego Jana Nowaka Sąd uznał za winnym. Sąd wymierzył oskarżonemu karę 8 miesięcy pozbawienia wolności z warunkowym zawieszeniem jej wykonania na okres 2 lat próby.', `Oskarżonego ${N} Sąd uznał za winnym. Sąd wymierzył oskarżonemu ${S}.`],
    ['Pani Sylwia Duda należy do związku zawodowego NSZZ „Solidarność” od 2010 r.', `Pani ${N} należy ${S} od 2010 r.`],
  ]);
  // „i” przed nowym członem z czasownikiem nie wchodzi do opisu czynu
  masked([['Pan Kruk był karany za kradzież i od jesieni mieszka sam.', `Pan ${N} był ${S} i od jesieni mieszka sam.`]]);
});

test('dane szczególne: wyznanie „świadkiem Jehowy” małą literą i rodziny w pierwszej osobie liczby mnogiej', () => {
  masked([
    ['Pan Roman Dudek jest świadkiem Jehowy i odmawia transfuzji krwi.', `Pan ${N} jest ${S} i odmawia transfuzji krwi.`],
    ['Pan Jan Lis jest wyznania mojżeszowego, a jego żona jest świadkiem Jehowy.', `Pan ${N} jest ${S}, a jego żona jest ${S}.`],
    ['Jesteśmy rodziną wyznania prawosławnego. Syn Kacper Lis nie chodzi na religię.', `Jesteśmy rodziną ${S}. Syn ${N} ${S}.`],
  ]);
  kept(['Pan Jan Lis był świadkiem zdarzenia.', 'W szkole są lekcje religii wyznania prawosławnego.']);
});
