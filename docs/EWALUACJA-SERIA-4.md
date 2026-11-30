# Ewaluacja na czwartej serii 60 fikcyjnych pism: zdrowie i sprawy społeczne

Data: 2026-11-30. Stan silnika: gałąź `feat/wykrywanie-seria-4`, commit `b65f528` (18 poprawek
i nowy typ danych nad v0.49.0). Punkt odniesienia: v0.49.0 (rdzeń 0.31.1).

## Po co czwarta seria

Po serii 3 dane o zdrowiu przenosiły się najsłabiej z pism roboczych na odłożone: w części roboczej
wycieki zdrowia spadły o 72%, w odłożonej wycieki ogółem tylko o 11% (`docs/EWALUACJA-SERIA-3.md`).
Backlog 8 kazał więc zrobić następną serię właśnie pod zdrowie i sprawy społeczne, czyli tam,
gdzie urzędnik najczęściej ma w piśmie chorobę, niepełnosprawność albo wyrok. Seria 4
(`test-data/seria-4/`) ma 6 obszarów:

| obszar | przykłady pism |
|---|---|
| pomoc-spoleczna | wywiad środowiskowy, notatka pracownika socjalnego, zasiłek celowy na leki, skierowanie do DPS |
| niepelnosprawnosc | orzeczenie o stopniu niepełnosprawności, karta badania, wniosek o kartę parkingową i turnus |
| edukacja-specjalna | opinia i orzeczenie poradni, IPET, nauczanie indywidualne, dowóz ucznia |
| kadry-zdrowie | zaświadczenie lekarza medycyny pracy, wypadek przy pracy, absencja, dostosowanie stanowiska |
| praca-z-ai | polecenie dla AI z wklejoną notatką, mailem rodziny, tabelą podopiecznych, tekstem po angielsku |
| sad-opieka | wniosek o ubezwłasnowolnienie, opinia sądowo-psychiatryczna, władza rodzicielska, Niebieska Karta |

Po 5 pism z obszaru w części roboczej i odłożonej. Część odłożona służy tylko do pomiaru: przy
strojeniu reguł nikt nie czytał jej pism ani wyników, a w tym dokumencie są z niej wyłącznie liczby.

## Wynik bazowy (v0.49.0)

| zestaw | recall | wycieki | nadmiarowe |
|---|---:|---:|---:|
| seria 4, robocza | 69,4% | 352 / 1152 | 54 / 326 |
| seria 4, odłożona | 67,5% | 365 / 1124 | 43 / 303 |

Seria 4 jest dużo trudniejsza niż poprzednie (seria 3 zaczynała od 87%). Prawie cały ubytek to
zdrowie: w części roboczej zakrytych było 33% danych o zdrowiu, w odłożonej 34%. Danych
szczególnych (karalność, wyznanie, ubezwłasnowolnienie, Niebieska Karta) Parawan nie zakrywał
wcale, bo nie miał takiego typu. Nadmiarowe maski to głównie adresy i telefony ośrodków, poradni
i zespołów orzekających, których nazwy strażnik siedziby nie rozpoznawał.

## Klasy przyczyn (robocza)

Analitycy przejrzeli każdy wyciek i każde nadmaskowanie w części roboczej i przypisali je do 35
klas z planem naprawy, ryzykiem nadmaskowania i zdaniami testowymi. Po grupach:

| grupa | klasy | dotyczy elementów | o co chodzi |
|---|---:|---:|---|
| Zdrowie w strukturze pisma | 5 | ok. 110 | nagłówek sekcji po numerze lub myślniku („1. Rozpoznanie choroby zasadniczej:”, „– leki wg karty:”), pola opisu stanu („Dysfunkcja:”, „Przeciwwskazania:”), kolumny tabel, dokument jednej osoby (orzeczenie, opinia poradni), wiersz notatki „p. X: …” |
| Zdrowie w zdaniu | 10 | ok. 120 | domknięcie maski (typ, kod, skala), objawy i urazy, stan funkcjonalny („nie widzi na prawe oko”, pomoc przy higienie), leki i wyroby, zalecenie lekarza, leczenie jako zdarzenie, nietrzeźwość i picie, tekst po angielsku |
| Dane szczególne | 4 | 24 | ubezwłasnowolnienie i władza rodzicielska, karalność i wyrok, wyznanie, procedura „Niebieskie Karty” |
| Osoby, inicjały, druki, adresy | 9 | ok. 60 | nazwisko po skróconym tytule („dr Lipa”, „p. Wróblowa”), imię w nawiasie, inicjały z tabeli zespołu, druk z PDF-u bez dwukropków, sam rok urodzenia, ciągłość osoby między zdaniami, powtórzony adres osoby |
| Numery | 1 | 3 | telefon z zagranicznym kodem kraju, cyfry zapisane literami po OCR |
| Nadmaskowanie danych urzędu | 6 | 49 z 54 | nazwa jednostki w dwóch wierszach i nazwy z ustaw (Środowiskowy Dom Samopomocy, zespół orzekający), filia i punkt, skrót urzędu, adres wiejski siedziby bez ulicy, skrzynki działów, niepubliczna przychodnia |

Spór o klucz albo o zasadę: 47 elementów. To głównie objawy opisane zwykłymi słowami bez wyrazu
medycznego („nie słyszy dzwonka”, „myli dzień z nocą”, „nic nie pamięta”), treść urojeń
w cytacie, potoczne „pije codziennie” bez dopełnienia, nazwa świadczenia („renta z tytułu
niezdolności do pracy”) i formy zajęć z rozporządzenia („komunikacja wspomagająca”). Odrzucono
12 kierunków, które wymagałyby rozumienia tekstu albo dawałyby nadmaskowanie protokołów i relacji
świadków: wiek jako data urodzenia, samo imię w prozie bez kotwicy, ulica bez numeru, pojedynczy
inicjał w prozie, rozmyte dopasowanie błędów OCR w wyrazach, gołe „na wózku” i „Terapia”. Takie
przypadki zostają dla dodatku AI.

## Co zrobiono

Kroki w kolejności commitów na gałęzi. Każdy krok: testy na własnych zdaniach (pozytywne
i negatywne), pomiar na częściach roboczych serii 1–4, bramka benchmarku, przegląd adwersarialny
na nowych zdaniach.

| krok | commity | seria 4 robocza po kroku |
|---|---|---:|
| Numery dokumentów i telefony z kodem kraju zakryte w całości | `99fd6c7`, `3e85388` | |
| Zdrowie w pierwszej osobie, używki, samookaleczenia | `b899930`, `f3532e5` | |
| Osoby: zdrobnienia, nazwisko równe imieniu, inicjały, role samorządowe, firmy jednoosobowe | `0edb0b9`, `87ea66f` | 69,9% |
| Zdrowie w punktach listy, polach opisu stanu i tabelach | `bab52e8`, `ae85433` | 76,8% |
| Objawy, urazy, stan funkcjonalny, leki, nietrzeźwość, leczenie osoby | `90e1e7a`, `d22737c` | 83,0% |
| Adres, telefon, e-mail i rachunek urzędu jawne w filii, skrócie i wsi | `cf83390`, `95afd82` | 83,0%, nadmiarowe 54 → 10 |
| Nowy typ danych szczególnych, znacznik `[DANE SZCZEGÓLNE]` | `fba27ed`, `5f2799a` | 85,2% |
| Osoby po skróconym tytule, imię w nawiasie, inicjały z tabeli, druk bez dwukropków, rok urodzenia, powtórzony adres | `69026ea`, `c93b875` | 88,9% |
| Numery ze skanu z literą O lub l zamiast cyfry | `160405f`, `5dd3cfb` | 89,1% |
| Poprawki po końcowym audycie (kara spoza prawa karnego, FAQ, regulamin, cały opis skazania) | `b65f528` | 89,1% |

Nowy typ zamyka ROADMAP poz. 28 i Backlog 12. Dane szczególne są zakrywane tylko jako fakt
o konkretnej osobie; przepis, pouczenie, statystyka, szkolenie, oświadczenie o niekaralności
i nazwa zakładu karnego zostają jawne. Typ można wyłączyć w „Co maskować”.

## Wynik końcowy

Wszystkie zestawy, profil domyślny, ten sam pomiar na v0.49.0 i na `b65f528`:

| zestaw | recall przed | wycieki przed | nadmiarowe przed | wycieki po | nadmiarowe po | recall po |
|---|---:|---:|---:|---:|---:|---:|
| pierwszy zestaw (50 pism) | 99,5% | 5 / 974 | 0 / 117 | 0 | 0 / 117 | **100%** |
| seria 2, robocza | 91,6% | 113 / 1347 | 17 / 359 | 38 | 10 / 359 | **97,2%** |
| seria 2, odłożona | 78,1% | 299 / 1368 | 41 / 320 | 234 | 38 / 320 | **82,9%** |
| seria 3, robocza | 94,7% | 66 / 1245 | 2 / 358 | 23 | 1 / 358 | **98,2%** |
| seria 3, odłożona | 90,9% | 107 / 1180 | 36 / 340 | 84 | 36 / 340 | **92,9%** |
| seria 4, robocza | 69,4% | 352 / 1152 | 54 / 326 | 126 | 10 / 326 | **89,1%** |
| seria 4, odłożona | 67,5% | 365 / 1124 | 43 / 303 | 309 | 36 / 303 | **72,5%** |

W żadnym zestawie nadmiarowych masek nie przybyło. Benchmark: recall 98,9% (1363 z 1378),
precyzja-proxy 99,9% (1729 z 1730), na zbiorze powiększonym o 60 zdań z poprawek tej gałęzi
(914 zdań, `docs/BENCHMARK.md`).

### Recall według typu, seria 4

| typ | robocza przed | robocza po | odłożona przed | odłożona po |
|---|---:|---:|---:|---:|
| dane o zdrowiu | 33,2% (255 z 382) | 72,8% (104) | 34,4% (248 z 378) | 40,7% (224) |
| dane szczególne | 0,0% (27 z 27) | 96,3% (1) | 2,3% (43 z 44) | 25,0% (33) |
| imię i nazwisko | 95,6% (15 z 341) | 99,4% (2) | 94,0% (19 z 318) | 95,9% (13) |
| samo imię | 86,5% (10 z 74) | 93,2% (5) | 73,1% (21 z 78) | 74,4% (20) |
| inicjały | 18,5% (22 z 27) | 59,3% (11) | 0% (3 z 3) | 0% (3) |
| data urodzenia | 67,6% (11 z 34) | 94,1% (2) | 76,9% (9 z 39) | 94,9% (2) |
| adres | 85,5% (9 z 62) | 98,4% (1) | 88,9% (6 z 54) | 92,6% (4) |
| kod pocztowy | 96,7% (1 z 30) | 100% | 96,6% (1 z 29) | 96,6% (1) |
| telefon | 95,3% (2 z 43) | 100% | 84,4% (7 z 45) | 95,6% (2) |
| PESEL | 100% (55) | 100% | 98,3% (1 z 59) | 100% |
| paszport | brak | brak | 25,0% (3 z 4) | 25,0% (3) |
| karta pobytu | brak | brak | 75,0% (1 z 4) | 75,0% (1) |
| akt stanu cywilnego, data zgonu, nr uprawnień | 100% | 100% | 3 wycieki z 13 | bez zmian |
| dowód, IBAN, NIP, REGON, KW, e-mail, nr rejestracyjny | 100% | 100% | 100% | 100% |

W nawiasie liczba wycieków, w kolumnach „przed” także liczba wystąpień w kluczu.

Recall według obszaru, robocza przed → po: edukacja-specjalna 71% → 92%, niepelnosprawnosc
59% → 90%, praca-z-ai 79% → 92%, pomoc-spoleczna 70% → 89%, sad-opieka 70% → 88%,
kadry-zdrowie 63% → 82%. Odłożona: edukacja-specjalna 85% → 88%, praca-z-ai 69% → 76%,
pomoc-spoleczna 68% → 71%, sad-opieka 62% → 68%, kadry-zdrowie 62% → 68%, niepelnosprawnosc
58% → 64%.

## Luka między częścią roboczą a odłożoną

To najważniejszy wynik tej serii. W części roboczej wycieki spadły o 64% (352 → 126), w odłożonej
o 15% (365 → 309). Przy zdrowiu różnica jest jeszcze większa: robocza −59% wycieków, odłożona
−10%. Dane szczególne: robocza z 27 wycieków do 1, odłożona z 43 do 33. Nadmiarowe maski: robocza
54 → 10, odłożona 43 → 36.

Dobrze przenoszą się reguły, które opierają się na budowie pisma i na numerach: data urodzenia
(9 → 2 w odłożonej), telefon (7 → 2), PESEL, imię i nazwisko, adres. Przeniosły się też poprawki
osób i numerów na starsze serie: seria 2 odłożona zyskała 4,8 punktu, seria 3 odłożona 2 punkty,
choć nikt ich nie stroił.

Słabo przenoszą się reguły zdrowia i danych szczególnych w zwykłym zdaniu. Każda z nich wymaga
osoby w zdaniu i zamkniętej listy słów albo budowy frazy, a pisma odłożone opisują choroby,
leczenie i wyroki innymi słowami niż robocze. Klasy z analizy były zbudowane z przykładów części
roboczej, więc zasięg reguł w dużej części odpowiada słownictwu tych 30 pism, a nie językowi
spraw społecznych w ogóle.

Co z tego wynika:

1. **Wiarygodna liczba dla zdrowia to wynik części odłożonej**: Parawan zakrywa około 41% danych
   o zdrowiu w takich pismach, a ogółem 72,5% danych. Wynik roboczy 89,1% mówi głównie, że
   reguły działają na pismach, z których powstały. Landing i dokumenty dla urzędów podają liczby
   z części odłożonych.
2. **Dane o zdrowiu w opisie sprawy wymagają sprawdzenia wyniku przez człowieka.** Bez modelu
   językowego reguły nie odróżnią „nie słyszy dzwonka” w opisie choroby od tego samego zdania
   w relacji świadka. Zostaje to dla dodatku AI (osobne repo `anonimizator-ai`). W Parawanie warto
   rozważyć ostrzeżenie w wyniku, gdy pismo dotyczy zdrowia.
3. **Następne reguły zdrowia projektować na klasach strukturalnych** (pola, nagłówki, tabele,
   dokument jednej osoby), bo te przenoszą się na nowe pisma, a nie na kolejnych słowach
   z przykładów. Nowe słowa dodawać tylko z niezależnych źródeł (słownik ICD-10, wykaz leków),
   nie z pism roboczych.
4. **Część odłożona serii 4 jest już zużyta jako wskaźnik tej gałęzi.** Do kolejnego kroku przy
   zdrowiu potrzebna jest seria 5, pisana bez znajomości reguł, z odłożoną częścią mierzoną raz
   na koniec.
