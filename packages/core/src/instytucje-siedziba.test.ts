// Dane instytucji (siedziba, kod, telefon, e-mail, rachunek i numery podmiotu urzędu, ośrodka,
// szkoły, poradni) zostają jawne, a te same kształty przy osobie prywatnej dalej idą pod maskę.
// Przykłady z serii 2 i 4 pism roboczych (jednostki terenowe, skróty, nazwy w dwóch wierszach,
// adres wiejski, skrzynki działów) i przypadki ujemne do każdej reguły.
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu';

const red = (s: string): string => redactPII(s).redacted;
/** Każdy z fragmentów zostaje w wyniku bez zmian. */
const keeps = (s: string, ...parts: string[]): void => {
  const out = red(s);
  for (const p of parts) expect(out, p).toContain(p);
};
/** Żaden z fragmentów nie zostaje w wyniku. */
const hides = (s: string, ...parts: string[]): void => {
  const out = red(s);
  for (const p of parts) expect(out, p).not.toContain(p);
};

test('siedziba: nazwa złamana na dwa wiersze, nazwy z ustaw, patron z tytułem, OCR', () => {
  keeps(
    'POWIATOWY ZESPÓŁ DO SPRAW ORZEKANIA\nO NIEPEŁNOSPRAWNOŚCI W POZNANIU\nul. Słowackiego 8, 60-823 Poznań\n\nZnak: PZON.4114.2731.2026',
    'ul. Słowackiego 8',
    '60-823 Poznań',
  );
  keeps(
    'Gdańskie Centrum Usług Wspólnych\nul. Partyzantów 74, 80-254 Gdańsk\ntel. 58 524 18 70 wew. 211',
    'ul. Partyzantów 74',
    '80-254 Gdańsk',
    '58 524 18 70',
  );
  keeps(
    'Środowiskowy Dom Samopomocy „Przystań” w Lublinie\nul. Hutnicza 14, 20-218 Lublin\ntel. 81 466 20 15, sds.przystan@lublin.example.pl',
    'ul. Hutnicza 14',
    '81 466 20 15',
    'sds.przystan@lublin.example.pl',
  );
  keeps('Szkoła Podstawowa im. ks. Jana Twardowskiego\nul. Polna 3, 20-143 Lublin', 'ul. Polna 3');
  keeps('Szkoła Podstawowa im. Adama Mickiewicza\nul. Polna 3, 20-143 Lublin', 'ul. Polna 3');
  keeps(
    'Szpital Miejski im. dr. Aleksandra Majkowskiego w Kartuzach\nOddział Chorób Wewnętrznych\nul. Floriana Ceynowy 7, 83-300 Kartuzy',
    'ul. Floriana Ceynowy 7',
  );
  keeps(
    'ZAKŁAD UBEZPIECZEŃ SPOŁECZNYCH\n0ddział w Lublinie\nul. Marii Curie-Skłodowskiej 2, 20-029 Lublin',
    'ul. Marii Curie-Skłodowskiej 2',
    '20-029 Lublin',
  );
  // Firma osoby i nazwa działalności dalej zakrywają adres.
  hides('Centrum Urody „Gdańskie” Anna Nowak\nul. Polna 3', 'ul. Polna 3');
  hides('Dom Weselny w Kole\nul. Lipowa 8', 'ul. Lipowa 8');
  hides('Gabinet dr Anna Nowak\nul. Lipowa 8', 'ul. Lipowa 8');
});

test('siedziba: filia, punkt nazwany skrótem, myślnik, nawias i „przy” po nazwie urzędu', () => {
  keeps(
    'MIEJSKI OŚRODEK POMOCY SPOŁECZNEJ W RADOMIU\nFilia nr 3, ul. Struga 5, 26-610 Radom\ntel. 48 362 41 70',
    'ul. Struga 5',
    '26-610 Radom',
    '48 362 41 70',
  );
  keeps(
    'Miejski Ośrodek Pomocy Rodzinie w Lublinie\nFilia nr 4\nul. Jana Pawła II 18, 20-535 Lublin',
    'ul. Jana Pawła II 18',
  );
  keeps(
    'MOPR Lublin – Dział Pomocy Środowiskowej, Filia ul. Kunickiego 52\nnotatka służbowa',
    'ul. Kunickiego 52',
  );
  keeps('- zgł. do PPP w Pruszkowie (ul. Działkowa 41) wniosek o diagnozę', 'ul. Działkowa 41');
  keeps(
    '[ ] wniosek o bezpłatne obiady (MOPS Pruszków, ul. Kraszewskiego 14A)',
    'MOPS Pruszków',
    'ul. Kraszewskiego 14A',
  );
  keeps(
    'Złożono w Sądzie Rejonowym we Wrocławiu przy ul. Świdnickiej 12 wniosek.',
    'ul. Świdnickiej 12',
  );
  hides('Jan Kowalski\nFilia nr 3\nul. Polna 3', 'ul. Polna 3');
  hides('Jan Kowalski, Oddział ul. Polna 3', 'ul. Polna 3');
  hides('Jan Kowalski (ul. Polna 3, 26-610 Radom)', 'ul. Polna 3', '26-610');
  hides('spotkanie u Pani Nowak (ul. Probostwo 15)', 'ul. Probostwo 15');
  hides('- zgł. matki do sąsiadki (ul. Polna 4) wniosek', 'ul. Polna 4');
  hides('Syn Jan uczęszcza do Szkoły Podstawowej nr 3 (ul. Polna 3).', 'ul. Polna 3');
  hides('Jan Kowalski (MOPS Pruszków), ul. Polna 3 m. 4', 'ul. Polna 3');
  hides('Klient MOPS Pruszków\nul. Polna 3', 'ul. Polna 3');
  hides('Matka przebywa w Domu Pomocy Społecznej przy ul. Polnej 3.', 'ul. Polnej 3');
  hides('Jan Kowalski mieszka w bloku przy ul. Świdnickiej 12.', 'ul. Świdnickiej 12');
  hides('Mieszkam naprzeciwko Urzędu Gminy przy ul. Polnej 3.', 'ul. Polnej 3');
  hides('Pan Jan Nowak pracuje w Urzędzie Gminy przy ul. Polnej 3.', 'ul. Polnej 3');
});

test('siedziba: adresat w urzędzie ze stanowiskiem i organ kolegialny po „Do:”', () => {
  const letter = red(
    'Pan\nSzymon Ogórek\nDyrektor Departamentu Organizacyjnego\nUrząd Marszałkowski Województwa Opolskiego\nul. Piastowska 14\n45-082 Opole',
  );
  expect(letter).toContain('ul. Piastowska 14');
  expect(letter).toContain('45-082 Opole');
  expect(letter).not.toContain('Ogórek');
  keeps(
    'Do: Przewodniczący Zespołu Interdyscyplinarnego w Gnieźnie\nMiejski Ośrodek Pomocy Społecznej w Gnieźnie, ul. Chrobrego 13, 62-200 Gniezno',
    'ul. Chrobrego 13',
    'w Gnieźnie, ul.',
  );
  hides('Pan\nJan Kowalski\nul. Polna 3\n45-082 Opole', 'ul. Polna 3', '45-082');
  hides('Do: Jan Kowalski\nSpółdzielnia Mieszkaniowa „Przyszłość”, ul. Polna 3', 'ul. Polna 3');
  hides(
    'Pan\nJan Kowalski\nKierownik\nSpółdzielnia Mieszkaniowa „Przyszłość”\nul. Polna 3',
    'ul. Polna 3',
  );
  hides('Pani\nAnna Nowak\nDyrektor\nZakład Usług Remontowych KOWAL\nul. Polna 3', 'ul. Polna 3');
  hides('Do: Pani Anna Nowak\nUrząd Gminy Firlej\nul. Polna 3', 'ul. Polna 3');
  hides('Do:\nWydział Komunikacji, ul. Lipowa 8', 'ul. Lipowa 8');
});

test('siedziba we wsi bez ulicy: ta sama miejscowość w nazwie urzędu', () => {
  keeps(
    'WÓJT GMINY GOŁCZA\nGminny Ośrodek Pomocy Społecznej w Gołczy\nGołcza 80, 32-075 Gołcza, tel. 12 388 50 14, gops@golcza.example.pl',
    'Gołcza 80, 32-075 Gołcza',
    '12 388 50 14',
    'gops@golcza.example.pl',
  );
  keeps(
    'Gminna Komisja Rozwiązywania Problemów Alkoholowych w Czarnej\nUrząd Gminy Czarna, Czarna 260, 39-215 Czarna',
    'Czarna 260, 39-215 Czarna',
  );
  keeps('Urząd Gminy Czarna\nCzarna 260\n39-215 Czarna', 'Czarna 260');
  keeps(
    'Nazwa i adres szkoły: Szkoła Podstawowa im. Jana Pawła II w Płonce Kościelnej, Płonka Kościelna 1, 18-100 Łapy',
    'Płonka Kościelna 1',
  );
  hides('Jan Kowalski\nGołcza 80\n32-075 Gołcza', 'Gołcza 80', '32-075');
  hides(
    'Gminny Ośrodek Pomocy Społecznej w Gołczy\nPan Jan Kowalski\nGołcza 12\n32-075 Gołcza',
    'Gołcza 12',
  );
  hides('zam. Czarna 260, 39-215 Czarna', 'Czarna 260');
  hides('Wnioskodawca, mieszkaniec Gminy Czarna, Czarna 12, 39-215 Czarna', 'Czarna 12');
  hides('Sołtys wsi Czarna: Jan Kowalski, Czarna 12, 39-215 Czarna', 'Czarna 12');
  hides('Urząd Gminy Czarna, Czarna 12 m. 3, 39-215 Czarna', 'Czarna 12');
  hides('Adres zamieszkania: Płonka Kościelna 18A, 18-100 Łapy', 'Płonka Kościelna 18A');
  hides('Uczeń mieszka w Płonce Kościelnej, Płonka Kościelna 5, 18-100 Łapy', 'Płonka Kościelna 5');
});

test('telefon i e-mail komórki urzędu: pokój, numer wewnętrzny, skrzynki działów', () => {
  keeps(
    'POWIATOWE CENTRUM POMOCY RODZINIE W ŚWIDNIKU\nul. Polna 18, 21-040 Świdnik\nDział Rehabilitacji Społecznej Osób Niepełnosprawnych, pok. 12, tel. 81 751 30 44',
    '81 751 30 44',
  );
  const desk = red(
    'Sprawę prowadzi: Referat Oświaty, Krystyna Gibas, tel. 33 863 92 10 wew. 24, oswiata@jelesnia.example.pl',
  );
  expect(desk).toContain('33 863 92 10 wew. 24');
  expect(desk).toContain('oswiata@jelesnia.example.pl');
  expect(desk).not.toContain('Gibas');
  const mail = red(
    'Od: Marta Szymczak <m.szymczak@pcpr-poznan.example.pl>\nDo: Zespół Barier <bariery@pcpr-poznan.example.pl>\nDW: Kierownik Działu Rehabilitacji <rehabilitacja@pcpr-poznan.example.pl>',
  );
  expect(mail).toContain('bariery@pcpr-poznan.example.pl');
  expect(mail).toContain('rehabilitacja@pcpr-poznan.example.pl');
  expect(mail).not.toContain('m.szymczak');
  keeps(
    'Do: zespol.interdyscyplinarny@mops-gniezno.example.pl',
    'zespol.interdyscyplinarny@mops-gniezno.example.pl',
  );
  // Skrót z nazwy instytucji w tym samym piśmie jako domena („gcuw”).
  keeps(
    'Gdańskie Centrum Usług Wspólnych\n\nDo: Kadry GCUW <kadry@gcuw.example.pl>',
    'kadry@gcuw.example.pl',
  );
  hides(
    'Gdańskie Centrum Usług Wspólnych\n\nDW: Jan Kowalski <kadry.jkowalski@gcuw.example.pl>',
    'kadry.jkowalski',
  );
  hides('Napisz: kowal@mops-gniezno.example.pl, ania@mops-gniezno.example.pl', 'kowal@', 'ania@');
  hides('Referat Oświaty, Krystyna Gibas, tel. 603 112 334', '603 112 334');
  hides('pok. 12, tel. 81 751 30 44', '81 751 30 44');
  hides('Anna Nowak, pok. 12, tel. 81 751 30 44', '81 751 30 44');
  hides('Jan Kowalski, tel. 33 863 92 10 wew. 24', '33 863 92 10');
  hides('Anna Nowak\ninspektor\nDział Podatków, pok. 12, tel. 81 751 30 44', '81 751 30 44');
});

test('rachunek i numery podmiotu: skrót urzędu, rachunek gminy z celem, REGON pod blokiem, NIP strony umowy', () => {
  keeps(
    'Zwroty prosimy kierować na rachunek GOPS nr 17 1020 2892 8050 3175 6638 3860.',
    '17 1020 2892 8050 3175 6638 3860',
  );
  keeps(
    'Wpłaty na rachunek MZBM: 03 1639 2339 2146 8819 7369 9356 (w tytule numer lokalu).',
    '03 1639 2339 2146 8819 7369 9356',
  );
  keeps(
    'PS: rachunek gminy do wpłat podatku to 68 1272 9519 8175 6048 0635 8178, możesz go wpisać.',
    '68 1272 9519 8175 6048 0635 8178',
  );
  keeps(
    'PORADNIA PSYCHOLOGICZNO-PEDAGOGICZNA NR 2 W LUBLINIE\nul. Magnoliowa 8, 20-143 Lublin\ntel. 81 466 21 30, e-mail: sekretariat@ppp2.lublin.example.pl\nREGON 617603130',
    'REGON 617603130',
  );
  keeps(
    'zawarta dnia 4 września 2026 r. w Jeleśni pomiędzy Gminą Jeleśnia, NIP 2233079248, reprezentowaną przez Wójta Gminy – Mariana Pastucha',
    'NIP 2233079248',
  );
  hides(
    'Proszę o przelew na mój rachunek w PKO BP nr 17 1020 2892 8050 3175 6638 3860.',
    '3175 6638 3860',
  );
  hides(
    'indywidualny rachunek gminy do wpłat podatku przypisany Panu to 68 1272 9519 8175 6048 0635 8178',
    '0635 8178',
  );
  hides('rachunek szkoły do wpłat za obiady Jana to 68 1272 9519 8175 6048 0635 8178', '0635 8178');
  hides('Anna Nowak Usługi Remontowe\nul. Polna 3\nNIP 7121234567', '7121234567');
  hides('Jan Kowalski\nul. Polna 3\n20-143 Lublin\nNIP 7121234567', '7121234567');
});

test('placówka medyczna spółki kapitałowej jawna, spółka cywilna i praktyka lekarza zakryte', () => {
  keeps(
    'Pieczątka i podpis lekarza:\nlek. Agnieszka Tomaszewska, specjalista neurologii\nnr prawa wykonywania zawodu 2701793\nNiepubliczny Zakład Opieki Zdrowotnej „Neuromed” sp. z o.o., ul. Racławickich 9, 21-040 Świdnik',
    'ul. Racławickich 9',
  );
  hides(
    'Niepubliczny Zakład Opieki Zdrowotnej w Kole, ul. Polna 3, NIP 6661234567',
    'ul. Polna 3',
    '6661234567',
  );
  hides('Gabinet Lekarski lek. Anna Nowak, ul. Polna 3/4, 34-400 Nowy Targ', 'ul. Polna 3/4');
  hides('Indywidualna Praktyka Lekarska Jan Kowalski\nul. Lipowa 8', 'ul. Lipowa 8');
  hides('Usługi Remontowe „Dom-Bud” s.c. Jan i Anna Kowalscy, ul. Polna 3', 'ul. Polna 3');
});

test('sygnatura wyroku Sądu Najwyższego z zapowiedzią tezy jawna mimo świadka w zdaniu obok', () => {
  keeps(
    'Sąd dał wiarę zeznaniom pokrzywdzonej oraz zeznaniom sąsiadki Ireny Wróblewskiej. Jak wskazał Sąd Najwyższy w wyroku z dnia 11 lipca 2019 r., sygn. akt V KK 293/18, znęcanie się nie wymaga, by każde zachowanie sprawcy osobno stanowiło przestępstwo.',
    'V KK 293/18',
  );
  hides(
    'Jan Kowalski wniósł kasację od wyroku. Jak wskazał Sąd Najwyższy w wyroku z dnia 11 lipca 2019 r., sygn. akt V KK 293/18, kasacja była zasadna.',
    'V KK 293/18',
  );
  hides(
    'Pani Anna Nowak złożyła skargę. Jak wskazał Sąd Najwyższy w wyroku z dnia 11 lipca 2019 r., sygn. akt V KK 293/18, teza.',
    'V KK 293/18',
  );
  hides(
    'Sąd Najwyższy postanowieniem z dnia 3 marca 2025 r., sygn. akt V KK 12/25, oddalił kasację oskarżonego.',
    'V KK 12/25',
  );
});

test('siedziba instytucji: wynik idempotentny', () => {
  const samples = [
    'WÓJT GMINY GOŁCZA\nGminny Ośrodek Pomocy Społecznej w Gołczy\nGołcza 80, 32-075 Gołcza, tel. 12 388 50 14, gops@golcza.example.pl',
    'MOPR Lublin – Dział Pomocy Środowiskowej, Filia ul. Kunickiego 52\nJan Kowalski, ul. Polna 3 m. 4, 20-143 Lublin',
    'Pan\nSzymon Ogórek\nDyrektor Departamentu Organizacyjnego\nUrząd Marszałkowski Województwa Opolskiego\nul. Piastowska 14\n45-082 Opole',
  ];
  for (const s of samples) {
    const once = red(s);
    expect(red(once)).toBe(once);
  }
});

test('skrzynka spoza listy działów: tylko wyrazy nazwy komórki, nie osoba', () => {
  // Nazwisko spoza słownika, inicjały, zdrobnienie i forma na -owa w domenie urzędu czy skrótu z pisma.
  hides('Sprawę prowadzi: Krystyna Gibas, e-mail: gibas@ug.jelesnia.example.pl', 'gibas@');
  hides(
    'Asystent rodziny Jarosław Pastuch (pastuch@mops.kielce.example.pl) odwiedzi rodzinę w piątek.',
    'pastuch@',
  );
  hides('Gdańskie Centrum Usług Wspólnych\n\nDW: Ewa Brzęk <brzek@gcuw.example.pl>', 'brzek@');
  hides(
    'Sprawę prowadzi: Krystyna Gibas, inspektor, tel. 33 863 92 10 wew. 24, e-mail: kgibas@ug.jelesnia.example.pl',
    'kgibas@',
  );
  hides('Od: Anna Kowalczyk-Wiśniewska <akw@mops.kielce.example.pl>', 'akw@');
  hides('Uczeń Jarek z klasy 2a pisze z konta jarek@sp24.lublin.edu.pl.', 'jarek@');
  hides('Wychowawca klasy 3b: p. Kuba Szpakowski, kuba@sp24.lublin.edu.pl', 'kuba@');
  for (const local of [
    'ogorek',
    'kowalczykowa',
    'nowakowa',
    'zdzisiu',
    'zbychu',
    'kasiunia',
    'bogusia',
    'kotek',
  ]) {
    hides(`Proszę o kontakt: ${local}@ug-golcza.pl`, `${local}@`);
  }
  hides('Mieszkaniec Jan Kowalski, e-mail: kotek@ug-golcza.pl', 'kotek@');
  // Prywatny dostawca poczty w bloku siedziby i zdrobnienie z rokiem w domenie ze skrótu.
  hides(
    'Gminny Ośrodek Pomocy Społecznej w Gołczy\nul. Polna 1, 32-075 Gołcza\ntel. 12 388 50 12, ogorek1980@gmail.com',
    'ogorek1980',
  );
  hides(
    'Gdańskie Centrum Usług Wspólnych\nul. Partyzantów 74, 80-254 Gdańsk\nKontakt z rodzicem ucznia: tomaszek1985@gcuw.pl',
    'tomaszek1985',
  );
  // Skrzynki komórek zostają jawne: wyraz nazwy zespołu albo wyraz nazwy instytucji z pisma.
  keeps('Do: Zespół Barier <bariery@pcpr-poznan.example.pl>', 'bariery@pcpr-poznan.example.pl');
  keeps(
    'Do: zespol.interdyscyplinarny@mops-gniezno.example.pl',
    'zespol.interdyscyplinarny@mops-gniezno.example.pl',
  );
});

test('rachunek gminy do wpłat jawny, rachunek wskazany przez osobę zakryty', () => {
  const nr = '61 1090 1014 0000 0712 1981 2874';
  keeps(`Podatek należy wpłacić na rachunek gminy do wpłat podatku to ${nr}.`, nr);
  hides(`Proszę wpłacić na rachunek gminy dla pana to ${nr}.`, nr);
  hides(`Zwrot nastąpi na rachunek ośrodka wskazany przez wnioskodawcę ${nr}.`, nr);
  hides(`Zasiłek wpłynie na konto gminy podane przez stronę ${nr}.`, nr);
  hides(`Wpłata na rachunek ośrodka matki dziecka to ${nr}.`, nr);
});

test('adres wiejski siedziby: wieś równa nazwisku zostaje wsią, kontakt pod adresem jawny', () => {
  for (const s of [
    'Urząd Gminy Mielnik\nMielnik 1\n17-307 Mielnik',
    'Urząd Gminy Firlej\nFirlej 12\n21-136 Firlej',
    'Urząd Gminy Mielnik, Mielnik 1, 17-307 Mielnik',
  ]) {
    expect(red(s)).toBe(s);
  }
  keeps(
    'GMINNY OŚRODEK POMOCY SPOŁECZNEJ W CZARNEJ\nCzarna 260, 39-215 Czarna\ntel. 17 230 70 12, e-mail: gops@czarna.example.pl',
    '17 230 70 12',
    'gops@czarna.example.pl',
  );
  keeps(
    'Gminny Ośrodek Pomocy Społecznej w Gołczy\nGołcza 80, 32-075 Gołcza\ntel. 12 388 50 14',
    '12 388 50 14',
  );
  // Ten sam kształt pod osobą dalej zakryty.
  hides('Anna Mielnik\nMielnik 1\n17-307 Mielnik', 'Mielnik 1', '17-307');
  hides('Jan Kowalski\nCzarna 260, 39-215 Czarna\ntel. 17 230 70 12', 'Czarna 260', '17 230 70 12');
  hides('Urząd Gminy Mielnik\n\nPani Anna Nowak\nMielnik 1\n17-307 Mielnik', 'Mielnik 1');
});

test('PPP z numerem i miejscowością jawna, DPS z mieszkańcem nie', () => {
  keeps('Opinię wydała PPP nr 2 w Lublinie, ul. Magnoliowa 8.', 'ul. Magnoliowa 8');
  hides('Pan Jan Kowalski skierowany do PPP nr 2 w Lublinie, ul. Magnoliowa 8.', 'Magnoliowa 8');
  hides('Podopieczna przeniesiona do DPS w Lublinie (ul. Kosmonautów 5).', 'Kosmonautów 5');
});

test(
  'wiele adresów e-mail w długim piśmie: czas liniowy',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      redactPII(s);
      return performance.now() - t0;
    };
    const doc = (n: number): string => {
      let s = 'Gminny Ośrodek Pomocy Społecznej w Gołczy\nul. Polna 1, 32-075 Gołcza\n';
      while (s.length < n / 2) s += 'Ala Bela Cela Dela ';
      s += '\n';
      while (s.length < n) s += 'Kontakt: przystan@abcd.pl\n';
      return s;
    };
    redactPII(doc(2000));
    const [t1, t4] = bestTimes(time, doc(10000), doc(40000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

test('Audyt: nagłówek urzędu ze skanu z numerem domu „l” zostaje jawny, adres osoby z takim numerem zakryty w całości', () => {
  for (const t of [
    'Urząd Gminy w Łyszkowicach\nul. Gminna l, 99-42O Łyszkowice\ntel. 46 838 7O 9O',
    'URZĄD GMINY W ŁYSZKOWICACH\nul. Gminna l, 99-42O Łyszkowice\ntel. 46 838 7O 9O, fax 46 838 7O 91, NIP 834-1O-OO-123',
    'Urząd Gminy w Łyszkowicach\nul. Gminna l, 99-420 Łyszkowice\ntel. 46 838 70 90',
  ]) {
    expect(red(t), t).toBe(t);
  }
  expect(red('Pan Jan Nowak\nul. Gminna l, 99-42O Łyszkowice')).toBe(
    'Pan [IMIĘ I NAZWISKO]\n[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]',
  );
  expect(red('Pan Jan Nowak\nul. Lipowa lO, 99-420 Łyszkowice')).toBe(
    'Pan [IMIĘ I NAZWISKO]\n[ADRES], [KOD-POCZTOWY] [MIEJSCOWOŚĆ]',
  );
});

test('skrzynka spoza listy działów w mocnej pozycji urzędu jawna, skrzynka osoby zakryta', () => {
  // Część lokalna spoza listy działów, ale w wierszu kontaktu pod siedzibą, za nazwą funkcji albo
  // z działem i miejscowością w domenie urzędu.
  keeps(
    'URZĄD GMINY ŁUKÓW\nul. Polna 1, 21-400 Łuków\ntel. 25 798 11 00, ugl@lukow.example.pl',
    'ugl@lukow.example.pl',
    '25 798 11 00',
  );
  keeps(
    'Do: Kierownik Działu Kadr <kadry.szpital@zoz-lukow.example.pl>',
    'kadry.szpital@zoz-lukow.example.pl',
  );
  keeps(
    'Prosimy pisać na adres: kancelaria.krakow@zus.example.pl',
    'kancelaria.krakow@zus.example.pl',
  );
  keeps(
    'Sąd Rejonowy w Siedlcach\nZespół Kuratorskiej Służby Sądowej\nul. Polna 1, 08-110 Siedlce\ntel. 25 640 00 00, e-mail: kuratorzy2@siedlce.sr.example.gov.pl',
    'kuratorzy2@siedlce.sr.example.gov.pl',
  );
  keeps(
    'ZAKŁAD KARNY W KOLE\nul. Polna 1, 62-600 Koło\ntel. 63 261 00 00\nzk_kolo@sw.example.gov.pl',
    'zk_kolo@sw.example.gov.pl',
  );
  keeps(
    'ODDZIAŁ REGIONALNY KRUS W LUBLINIE\nul. Polna 1, 20-001 Lublin\ntel. 81 742 00 00, e-mail: or.lublin@krus.example.pl',
    'or.lublin@krus.example.pl',
  );
  keeps(
    'SZPITAL POWIATOWY W KOLE\nul. Polna 1, 62-600 Koło\nDział Jakości i Bezpieczeństwa Pacjenta, tel. 63 261 00 00, jakosc@szpital-kolo.example.pl',
    'jakosc@szpital-kolo.example.pl',
  );
  keeps(
    'Do: Ordynator Oddziału Psychiatrycznego <psychiatria@szpital-kolo.example.pl>',
    'psychiatria@szpital-kolo.example.pl',
  );
  keeps('Od: Anna Nowak <dyrektor@sp9.kolo.example.pl>', 'dyrektor@sp9.kolo.example.pl');
  // Imię, nazwisko (ze słownika, po kształcie, z homografów), inicjał z nazwiskiem, krótkie nazwisko
  // o budowie jednej sylaby i nazwisko osoby z pisma zostają zakryte nawet w domenie gov.pl.
  hides('Sąd Rejonowy w Łukowie\nul. Polna 1\na.zielinska@lukow.sr.example.gov.pl', 'a.zielinska@');
  hides('Od: Jan Nowak <jan.nowak@ug-lukow.example.pl>', 'jan.nowak@');
  hides(
    'URZĄD GMINY ŁUKÓW\nul. Polna 1, 21-400 Łuków\ntel. 25 798 11 00, jnowak@lukow.example.pl',
    'jnowak@',
  );
  for (const local of ['sowa', 'kos', 'p.sek', 'an']) {
    hides(
      `Sąd Rejonowy w Łukowie\nul. Polna 1, 21-400 Łuków\ntel. 25 798 11 00, ${local}@lukow.sr.example.gov.pl`,
      `${local}@`,
    );
  }
  hides(
    'Sprawę prowadzi Krystyna Gibas.\nSąd Rejonowy w Łukowie\nul. Polna 1, 21-400 Łuków\ntel. 25 798 11 00, gibas@lukow.sr.example.gov.pl',
    'gibas@',
  );
  hides('Do: Kierownik Kowalski <kierownik@firma.example.pl>', 'kierownik@');
  hides('Do: Dyrektor Anna Nowak <dyrektorka@firma.example.pl>', 'dyrektorka@');
});

test('skrzynka działu urzędu w domenie bez imienia i nazwiska jawna w każdej pozycji', () => {
  keeps('DW: sekretariat@zoz-kolo.example.pl', 'sekretariat@zoz-kolo.example.pl');
  keeps('Do: skargi@centrum-medyczne.example.pl', 'skargi@centrum-medyczne.example.pl');
  // Nazwisko w domenie, skrzynka ogólna (biuro, info), prywatny dostawca poczty, osoba jako nazwa
  // wyświetlana: dalej zakryte.
  hides('DW: sekretariat@nowak-biuro.example.pl', 'sekretariat@nowak-biuro');
  hides('Do: biuro@janowski.example.pl', 'biuro@janowski');
  hides('Do: biuro@remonty.example.pl', 'biuro@remonty');
  hides('Do: sekretariat@gmail.com', 'sekretariat@gmail.com');
  hides('Do: Michał Dudek <kadry@example.pl>', 'kadry@example.pl');
});

test('telefon w strefie 47 (resort spraw wewnętrznych) jawny w nagłówku komendy, przy osobie zakryty', () => {
  keeps(
    'KOMENDA POWIATOWA POLICJI W KOLE\nul. Polna 1, 62-600 Koło\ntel. 47 811 22 00',
    '47 811 22 00',
  );
  keeps(
    'KOMENDA MIEJSKA POLICJI W KALISZU\nWydział Prewencji\nul. Polna 7, 62-800 Kalisz, tel. 47 775 00 30',
    '47 775 00 30',
  );
  hides('asp. Jan Nowak, tel. 47 811 22 33', '47 811 22 33');
  hides('Zgłaszający: Anna Nowak, tel. 47 811 22 44', '47 811 22 44');
  hides('Jan Nowak\nul. Polna 3, 62-600 Koło\ntel. 47 811 22 55', '47 811 22 55');
});

test('wiersz kontaktu z NIP-em albo z błędami OCR w numerze należy do bloku siedziby', () => {
  keeps(
    'Zakład Gospodarki Komunalnej w Kole\nul. Polna 1, 62-600 Koło\nNIP 666-000-11-22, tel. 63 261 00 00',
    '63 261 00 00',
  );
  keeps(
    'Zakład Gospodarki Komunalnej w Kole\nul. Polna 1, 62-600 Koło\nNIP 6660001122, tel. 63 261 00 00\nkadry@zgk-kolo.example.pl',
    '63 261 00 00',
    'kadry@zgk-kolo.example.pl',
  );
  keeps(
    'Straż Miejska w Kole\nul. Polna 1, 62-600 Koło\ntel. 63 26l 00 O0, e-mail: sm@kolo.example.pl',
    'sm@kolo.example.pl',
  );
  keeps(
    'STRAŻ MIEJSKA W KOLE\nul. Polna 1, 62-600 Koło\ntel. 63 261 O1 15    e-mail: prewencja@sm.kolo.example.pl',
    'prewencja@sm.kolo.example.pl',
  );
  // Firma osoby: adres nie przechodzi przez strażnika siedziby, więc telefon pod nim zostaje zakryty.
  hides(
    'Anna Nowak Usługi Remontowe\nul. Polna 3\nNIP 666-000-11-22, tel. 63 261 00 01',
    '63 261 00 01',
  );
  // Osoba zamiast numeru podmiotu dalej przerywa wiersz kontaktu.
  hides(
    'Zakład Gospodarki Komunalnej w Kole\nul. Polna 1, 62-600 Koło\nNIP 666-000-11-22, Jan Nowak, tel. 63 261 00 02',
    '63 261 00 02',
  );
});
