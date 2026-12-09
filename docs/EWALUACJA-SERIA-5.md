# Ewaluacja na piątej serii 60 fikcyjnych pism: zdrowie i dane szczególne u nowych autorów

Data: 2026-12-06. Stan silnika: gałąź `fix/regresje-v0.50.0` (poprawki regresji v0.50.0 i pięć
paczek poprawek z tej serii, bez commita). Punkt odniesienia: ta sama gałąź przed paczkami serii 5,
rdzeń 0.32.0.

## Po co piąta seria

Seria 4 pokazała, że reguły zdrowia i danych szczególnych słabo przenoszą się z pism roboczych
na odłożone: w części roboczej wycieki zdrowia spadły o 59%, w odłożonej tylko o 10%
(`docs/EWALUACJA-SERIA-4.md`). Backlog 8 kazał sprawdzić to na nowej serii, pisanej przez innych
autorów i bez znajomości reguł, z innymi rodzajami pism niż w serii 4. Seria 5
(`test-data/seria-5/`) ma 6 obszarów:

| obszar | rodzaje pism |
|---|---|
| zus-orzecznictwo | pisma ZUS i KRUS (orzecznictwo, niezdolność do pracy), pismo pracodawcy do ZUS |
| prawa-pacjenta | odpowiedzi szpitali i przychodni na skargi, korespondencja mailowa w sprawie wezwania Rzecznika Praw Pacjenta |
| policja-straz | pisma komend policji i straży miejskiej, notatki z interwencji z tabelami |
| kurator-probacja | sprawozdanie z dozoru z notatek, pismo zespołu kuratorskiego, zakładu karnego, eksport CSV, mail po angielsku |
| mieszkania | pisma zarządców zasobu komunalnego, dodatki mieszkaniowe, sprawy lokali |
| szkola-zdrowie | pisma szkół i przedszkola, korespondencja o zwolnieniu z WF i po bilansie zdrowia |

Po 5 pism z obszaru w części roboczej i odłożonej. Część odłożona służy tylko do pomiaru: przy
strojeniu nikt nie czytał jej pism ani wyników, a w tym dokumencie są z niej wyłącznie liczby.

## Wynik bazowy

| zestaw | recall | wycieki | nadmiarowe |
|---|---:|---:|---:|
| seria 5, robocza | 61,8% | 417 / 1093 | 67 / 486 |
| seria 5, odłożona | 62,9% | 370 / 998 | 67 / 455 |

Seria 5 zaczyna niżej niż seria 4 po poprawkach (89,1% w części roboczej) i niżej niż seria 4
przed nimi w części odłożonej (67,5%). Spadek to w większości zdrowie i dane szczególne: w części
roboczej z 131 danych szczególnych (karalność, piecza, kuratela, Niebieska Karta, wyznanie,
związek zawodowy) zakrytych było 27. Nadmiarowe maski to prawie wyłącznie dane urzędów: skrzynki
i telefony działów, nazwy organów z ustaw (rzecznik, zakład karny, komisja alkoholowa, zespół
interdyscyplinarny) i ich adresy.

## Klasy przyczyn (robocza)

Analitycy przypisali każdy wyciek i każde nadmaskowanie w części roboczej do klas z planem
naprawy i oceną ryzyka. Do zrobienia wybrano 5 paczek:

| paczka | czego dotyczy | klasy | pliki |
|---|---|---|---|
| P1 | skrzynki i telefony urzędu zakrywane jak dane osoby | nadmaskowanie 1, 4, 5, 6, 10 | `guards/institution-contact.ts` |
| P2 | nazwy i adresy jednostek publicznych, przymiotnik w nazwie jednostki brany za nazwisko | nadmaskowanie 2, 3, 7, 8, 11, 12 | `guards/institution-address.ts`, `passes/person-pairs.ts` |
| P3 | tabele: wiersz CSV z nadmiarową komórką, tabela wyrównana spacjami, telefon ze skanu pod nagłówkiem kolumny, pole bez dwukropka | wycieki inne 1, 2a–b, 4, 7 | `passes/structured.ts` |
| P4 | zdrowie: sekcje dokumentacji, listy, leki z wtrąceniem, alkohol, ciąża i zabieg z celownikiem, leczenie uzależnień, uwagi w tabelach z osobą | wycieki zdrowia 1, 3, 4, 6, 8, 9, 10 | `passes/health.ts` |
| P5 | dane szczególne: karalność, piecza i władza rodzicielska, kuratela, Niebieska Karta, dozór i pozbawienie wolności, środki karne, związek jednopłciowy, związek zawodowy, wyznanie | wycieki danych szczególnych 5, 7, 13, 14, 15, 16, 18, 20a | `passes/sensitive.ts` |

## Co zrobiono

Każda paczka: testy na własnych zdaniach, build, testy rdzenia, bramka benchmarku i pomiar
części roboczych serii 2–5. Część robocza serii 5 po każdej paczce:

| paczka | recall | wycieki | nadmiarowe |
|---|---:|---:|---:|
| przed | 61,8% | 417 | 67 |
| P1, skrzynki i telefony urzędu | 61,8% | 417 | 46 |
| P2, nazwy i adresy jednostek | 61,8% | 417 | 19 |
| P3, tabele i pola | 64,5% | 388 | 19 |
| P4, zdrowie | 73,0% | 295 | 19 |
| P5, dane szczególne | 79,4% | 225 | 19 |

Najważniejsze zmiany:

- **P1.** Skrzynka spoza listy działów jest jawna, gdy nie wygląda na imię i nazwisko ani nie
  należy do osoby nazwanej w piśmie i ma choć jedną mocną oznakę urzędu (domena gov.pl, domena
  urzędu, wiersz kontaktu siedziby, nazwa stanowiska). Numer telefonu ze strefą 47 (sieć resortu
  spraw wewnętrznych) i numer z literą O lub l zamiast cyfry są oceniane jak zwykły numer urzędu.
  Wiersz z NIP, REGON albo KRS obok telefonu nie psuje już rozpoznania bloku siedziby.
- **P2.** Zamknięty zbiór organów z ustaw (zakład karny, areszt śledczy, rzecznicy, gminne
  komisje rozwiązywania problemów alkoholowych, zespół interdyscyplinarny, zespół kuratorskiej
  służby sądowej) liczy się jako nazwa jednostki, także złamana na dwa wiersze. Sam „Rzecznik”
  nie wystarcza. Przy okazji jawne zostały adresy spółek z serii 2–4, które klucz uznaje za jawne.
- **P3.** Tabela z linią „----+----” pod nagłówkiem, nagłówek wyrównany spacjami i wiersz
  z nadmiarową komórką są czytane kolumnami. Data, PESEL i telefon ze skanu (O zamiast 0,
  l zamiast 1) są sprawdzane po poprawieniu tych liter, gdy liter jest nie więcej niż cyfr.
- **P4.** Sekcje dokumentacji („Wywiad”, „Przebieg leczenia”, „Opis obrażeń”) są zakrywane do
  pustego wiersza w piśmie o jednej osobie, z zostawieniem miejsc, instytucji, przepisów i dat.
  Do tego długie pozycje listy z kodem ICD-10, leki z wtrąceniem („m.in.”, „stale”), nazwa
  handlowa leku w nawiasie, picie jako zdarzenie („nadal pije”, „w ciągach”), ciąża i zabieg
  w celowniku, leczenie uzależnień i komórki uwag w tabelach z osobą.
- **P5.** Rubryki karalności (jawne „niekarany”, „brak” i pusta rubryka), pobyt i przewiezienie
  do zakładu karnego, Niebieska Karta w każdym szyku (sam skrót „NK” zostaje, bo bywa
  inicjałami), władza rodzicielska, kurator tylko przy ubezwłasnowolnieniu w tym samym albo
  poprzednim zdaniu, piecza zastępcza (jawny „wniosek o umieszczenie” i zdanie ogólne o dziecku),
  środki karne orzeczone wobec osoby, funkcja w związku zawodowym i przynależność do parafii lub
  wspólnoty. Pouczenia („Należy do związku … dołączyć”) zostają jawne.

Test idempotencji obejmuje teraz serię 5 i przechodzi.

## Wynik końcowy

Wszystkie zestawy, profil domyślny. Kolumny „przed” dla części roboczych i serii 5 odłożonej to
pomiar tej gałęzi przed paczkami. Dla części odłożonych serii 2–4 to pomiar v0.50.0 (`b65f528`)
z `docs/EWALUACJA-SERIA-4.md`, bo bazowy pomiar tej gałęzi ich nie obejmował.

| zestaw | recall przed | wycieki przed | nadmiarowe przed | wycieki po | nadmiarowe po | recall po |
|---|---:|---:|---:|---:|---:|---:|
| seria 2, robocza | 97,3% | 37 / 1347 | 10 / 359 | 36 | 9 / 359 | **97,3%** |
| seria 2, odłożona | 82,9% | 234 / 1368 | 38 / 320 | 228 | 30 / 320 | **83,3%** |
| seria 3, robocza | 98,2% | 22 / 1245 | 1 / 358 | 21 | 1 / 358 | **98,3%** |
| seria 3, odłożona | 92,9% | 84 / 1180 | 36 / 340 | 82 | 33 / 340 | **93,1%** |
| seria 4, robocza | 89,1% | 125 / 1152 | 10 / 326 | 122 | 10 / 326 | **89,4%** |
| seria 4, odłożona | 72,5% | 309 / 1124 | 36 / 303 | 284 | 34 / 303 | **74,7%** |
| seria 5, robocza | 61,8% | 417 / 1093 | 67 / 486 | 225 | 19 / 486 | **79,4%** |
| seria 5, odłożona | 62,9% | 370 / 998 | 67 / 455 | 325 | 32 / 455 | **67,4%** |

W żadnym zestawie nadmiarowych masek nie przybyło. Benchmark: recall 98,9%, precyzja-proxy 99,9%
(914 zdań), bramka bez regresji. Testy rdzenia: 1212 zaliczonych, 1 pominięty.

### Seria 5 według typu (po poprawkach)

| typ | robocza: wycieki / wystąpienia | odłożona: wycieki / wystąpienia |
|---|---:|---:|
| dane o zdrowiu | 175 / 407 (zakryte 57%) | 240 / 413 (zakryte 42%) |
| dane szczególne | 34 / 131 (zakryte 74%) | 66 / 102 (zakryte 35%) |
| imię i nazwisko | 2 / 257 | 4 / 213 |
| samo imię | 6 / 76 | 1 / 37 |
| data urodzenia | 1 / 46 | 5 / 45 |
| adres | 1 / 52 | 3 / 52 |
| numer dokumentu (m.in. e-ZLA) | 4 / 4 | 6 / 6 |
| PESEL, telefon, e-mail, dowód | 0 | 0 |

Dane szczególne w części roboczej: przed P5 104 wycieki ze 131, po 34. Zdrowie w części roboczej:
przed P4 267 wycieków z 407, po 175.

Recall według obszaru po poprawkach, robocza: policja-straz 85%, zus-orzecznictwo 84%,
kurator-probacja 82%, mieszkania 82%, prawa-pacjenta 75%, szkola-zdrowie 71%. Odłożona:
policja-straz 78%, szkola-zdrowie 73%, kurator-probacja 71%, mieszkania 70%, prawa-pacjenta 62%,
zus-orzecznictwo 56%.

## Luka między częścią roboczą a odłożoną

Wynik serii 4 się powtórzył. W części roboczej wycieki spadły o 46% (417 → 225), w odłożonej
o 12% (370 → 325). Zakryte dane o zdrowiu: robocza 57%, odłożona 42%; dane szczególne: robocza
74%, odłożona 35%.

Dobrze przenoszą się reguły oparte na budowie pisma: nadmiarowe maski w części odłożonej spadły
z 67 do 32 (P1 i P2 to rozpoznanie bloku siedziby, domen i nazw organów z ustaw), a poprawki tabel
i urzędów poprawiły też odłożone części serii 2–4, których nikt nie stroił (seria 4 odłożona
+2,2 punktu, zdrowie 224 → 206 wycieków, dane szczególne 33 → 26). Słabo przenoszą się reguły
zdrowia i danych szczególnych w zwykłym zdaniu, bo opierają się na słowach i układach fraz z 30
pism roboczych.

Wiarygodne liczby dla pism urzędowych o zdrowiu i sprawach społecznych to części odłożone: 67,4%
w serii 5 i 74,7% w serii 4. Dane o zdrowiu w opisie sprawy dalej wymagają sprawdzenia wyniku
przez człowieka albo dodatku AI.

## Odrzucone kierunki

Zdrowie i dane szczególne:

- objawy i rozpoznania spoza słowników (33 elementy): wymagałyby dopisania słów z pism serii
  („blady”, „rozcięta warga”, „zaburzenie zbieractwa”) albo otwartej frazy po ramie. Można wrócić
  do samego przedłużania maski na kolejne człony wyliczenia po rozpoznaniu, z osobnym audytem;
- przejęcie osoby z nagłówka pisma, „lekarz odnotował” jako kotwica pacjenta, obowiązki z art. 72
  kk jako fakt: ryzyko zakrycia pouczeń i przepisów, a przejęcie osoby wymaga rozumienia tekstu;
- zdarzenia bez osoby w zdaniu („Krwi nie przetoczono”, „rodziła u nas”): wymagają rozumienia
  tekstu;
- placówka, specjalista i hospitalizacja (9): ryzyko zakrycia adresatów i nazw oddziałów;
- stan funkcjonalny i sprzęt (9): dopisywanie list wyrobów pod konkretne pisma;
- pismo po angielsku (7): jedno pismo, osobny zestaw reguł angielskich;
- pomiary i skale (5): mały zysk;
- rodzaj gramatyczny partnera w związku jednopłciowym: łatwo o błędny rodzaj roli
  („wnioskodawca”);
- przypadki sporne (46): cytaty potoczne, przemoc bez kwalifikacji (Backlog 12), duchowny
  i odmowa transfuzji, sam „partner”, pogłoski o karalności, przyczyna wypadku, „poradnia K”.
  Wymagają rozumienia tekstu albo rozstrzygnięcia klucza.

Inne typy:

- zmiany w przenoszeniu osób między zdaniami (cyfra przed nazwiskiem, para po tytule
  grzecznościowym) oraz odmiana „Mai” i „reakcja” przy imieniu: średnie ryzyko, osobna paczka
  z audytem w `person-propagate.ts`;
- numer zaświadczenia e-ZLA: wymaga nowego typu albo decyzji właściciela, do którego typu go
  przypiąć;
- irlandzki numer PPS i Eircode: jedno pismo, nowy typ numeru;
- 4 pojedyncze klasy po jednym elemencie w różnych plikach: mały zysk;
- „Hania” w sporze o klucz: wymaga rozumienia tekstu.

Nadmaskowanie:

- znak ogólności przegrywający z kotwicą z okna („szkolenie z …” bez limitu wyrazów): średnie
  ryzyko;
- sygnatura Sądu Najwyższego w długim uzasadnieniu (1): średnie ryzyko, `kw-ksef-case.ts`;
- „Kontakt w sprawie” bez osoby (1): wymaga rozpoznania nadawcy pisma;
- telefon przy imiennie wskazanym urzędniku (5) oraz NZOZ i spółki cywilne (4): decyzja
  polityki właściciela, kod celowo je zakrywa.

## Stan przy wydaniu v0.51.0 (2026-12-09)

Po rundzie 3 audytu, poprawkach strukturalnych (tabele, numery, adresy) i poprawkach osób
(formularz z rolą, wyliczenia, nazwisko wersalikami) z tej samej gałęzi. Części robocze bez zmian
wobec tabeli wyżej. Te liczby podaje strona produktu.

| zestaw | wycieki | nadmiarowe | recall |
|---|---:|---:|---:|
| seria 2, odłożona | 227 / 1368 | 30 / 320 | **83,4%** |
| seria 3, odłożona | 82 / 1180 | 33 / 340 | **93,1%** |
| seria 4, odłożona | 281 / 1124 | 34 / 303 | **75,0%** |
| seria 5, odłożona | 325 / 998 | 32 / 455 | **67,4%** |

## Czego nie sprawdzono

- Testów z progiem czasu nie uruchomiono na Node 20 (CI), tylko na Node 24.
- Część odłożona serii 5 zmierzona raz, na koniec. Jest już zużyta jako wskaźnik tej gałęzi.
- Nie było osobnego audytu adwersarialnego całości po pięciu paczkach na nowych zdaniach, poza
  testami i przeglądem w każdej paczce.
- Kolumna „przed” części odłożonych serii 2–4 pochodzi z v0.50.0, nie z tej gałęzi przed
  paczkami, więc obejmuje też wpływ poprawek regresji v0.50.0.
- Aplikacji (single-HTML) i landingu nie budowano ani nie testowano w tym kroku.
