# Bilans zakrywania między wersjami rdzenia

`bilans.mjs` przepuszcza te same teksty przez dwie wersje rdzenia i mówi, w ilu wierszach
oryginału zakryte jest to samo, więcej, mniej, to samo pod innym znacznikiem albo jedno i drugie.
To raport do przeczytania przed wydaniem (ROADMAP poz. 9), a nie bramka: zmiana zakrywania nie
zmienia kodu wyjścia.

## Uruchomienie

```bash
npm ci
npm run build -w anonimizator          # zdania benchmarku sprawdzają sumy kontrolne zbudowanym rdzeniem
node scripts/bilans/bilans.mjs --od v0.50.0 --do v0.51.0
node scripts/bilans/bilans.mjs --od v0.51.0 --do robocze --przyklady 20 --zapisz
```

- `--od`, `--do`: tag, gałąź albo commit. `robocze` to bieżące pliki `packages/core/src` z dysku,
  razem ze zmianami bez commita.
- `--przyklady N`: ile wierszy pokazać w każdej kategorii (domyślnie 5, `wszystkie` bez limitu).
- `--zapisz`: raport trafia też do `test-data/wyniki/bilans/<od>--<do>.txt`.

Raport idzie na standardowe wyjście, postęp i błędy na standardowe wyjście błędów. Dwa rdzenie
i 1284 teksty to ok. 10–15 s.

## Skąd rdzenie

Każda wersja powstaje tym samym potokiem: esbuild skleja `packages/core/src/index.ts`, a pliki
źródłowe podaje wtyczka. Dla wersji z gita czyta je `git show <commit>:<plik>`, dla `robocze`
odczyt z dysku. Bez `git checkout`, bez `git stash` i bez `packages/core/dist`, więc drzewo
robocze zostaje nietknięte. Sklejone rdzenie leżą w `scripts/bilans/dist/` (ignorowane przez gita)
i są nadpisywane przy każdym przebiegu.

## Teksty

- pisma: każdy plik `test-data/**/txt/*.txt` (zbiór to ścieżka katalogu nad `txt`, np.
  `seria-5/odlozona`), 370 pism;
- zdania benchmarku: `buildDataset()` z `scripts/benchmark/dataset.mjs`, 914 zdań w zbiorze
  `benchmark`. Skrypt nie importuje `scripts/benchmark/run.mjs`, bo ten zapisuje pliki.

Oba rdzenie dostają ten sam tekst i ustawienia domyślne (wszystkie typy, bez pseudonimów).
Pisma są zmyślone, ale raport je cytuje: zapisany raport zostaje w ignorowanym katalogu
`test-data/wyniki/` i nie trafia do repozytorium.

## Kategorie

Porównanie idzie po wierszach oryginału, nie wyniku: maska bywa dłuższa niż wiersz (obejmuje
koniec wiersza), więc wynik może mieć mniej wierszy niż oryginał. Każdy znak wiersza, łącznie
z końcem wiersza, jest w starym i nowym wyniku jawny albo zakryty konkretnym znacznikiem.

| kategoria | znaczenie |
|---|---|
| bez zmian | każdy znak wiersza zakryty tak samo (albo tak samo jawny) |
| więcej zakryte | są znaki zakryte tylko w nowym wyniku, żadnego tylko w starym |
| mniej zakryte | są znaki zakryte tylko w starym wyniku, żadnego tylko w nowym |
| inny znacznik | te same znaki zakryte, ale innym znacznikiem albo inaczej pogrupowane (także odstęp zakryty tylko w jednym wyniku) |
| mieszane | w jednym wierszu coś doszło i coś ubyło |

Raport ma tabelę liczb wierszy na zbiór i razem, a potem przykłady (do `--przyklady` na kategorię,
po kolei z różnych zbiorów) w kolejności: mniej zakryte, mieszane, inny znacznik, więcej zakryte.
Przykład to `plik:wiersz`, oryginał, stary i nowy wynik, przycięte do okolicy zmiany („…”). Gdy
długi wiersz ma dalej inny rodzaj zmiany (np. odsłonięcie w wierszu „mieszane” 300 znaków za
pierwszą zmianą), przykład ma osobne okno wokół jego pierwszej kolumny, a okna rozdziela „…”.
Każdy rodzaj zmiany, który wyznacza kategorię, jest więc w wydruku widoczny.
Tabulator jest pokazany jako „⇥”, „»” za znacznikiem znaczy, że zakrywa też koniec wiersza, „«”
przed znacznikiem, że zaczął się wiersz wyżej.

## Wyrównanie i ograniczenia

`redactPII` zwraca tekst ze znacznikami, bez pozycji, więc zakresy oryginału odtwarza
`porownanie.mjs`: odcinki tekstu między znacznikami muszą po kolei wystąpić w oryginale, pierwszy
na początku, ostatni na końcu. Gdy znak w znak się nie da, porównanie idzie na wspólnej postaci
odstępów (ciąg spacji, tabulatorów i twardych spacji jako jedna spacja, CRLF jako „\n”), bo starsze
rdzenie zamieniały tabulator przy masce na spację. Cudzysłów dopisany przez rdzeń wokół maski
w JSON-ie należy do znacznika. Każde wyrównanie jest sprawdzane: oryginał z zakresami
podmienionymi na znaczniki musi dać wynik.

- **Znacznik z oryginału.** Napis o postaci znacznika obecny w oryginale (np. „[X]” w formularzu)
  zostaje zwykłym tekstem, także gdy tekst tuż przed nim stoi też wewnątrz maski („Jan Kowalski [X]”
  z maską na imię i nazwisko). Maską jest tylko wtedy, gdy inaczej wyniku nie da się ułożyć, np.
  w piśmie już raz zanonimizowanym, w którym rdzeń zakrył napis znacznika razem z dalszym tekstem.
  Maska nie zakrywa też samych odstępów.
- **Odstępy przy masce.** Rdzenie sprzed v0.46.24 zwijały ciąg spacji przy masce do jednej.
  Odstęp na brzegu maski, który w wyniku stoi obok jawnego odstępu, nie należy do maski, więc ta
  sama redakcja z inną liczbą spacji daje „bez zmian” (wyniki różnią się tylko odstępami). Odstęp
  zakryty tylko w jednym wyniku (jedna maska na imię i nazwisko wobec dwóch, spacja połknięta przez
  maskę) to „inny znacznik”, a nie „więcej” ani „mniej”: spacja nie jest daną.
- **Dwuznaczne ułożenie.** Odcinek „ ” między dwiema maskami może pasować w kilku miejscach, gdy
  spacja jest też w zakrytym fragmencie („[IMIĘ I NAZWISKO] [DANE O ZDROWIU]”), a „\n” między
  maskami, gdy maska obejmuje koniec wiersza. Rozstrzyga drugi wynik tego samego tekstu: wygrywa
  całe ułożenie najbliższe drugiej wersji, a nie pierwsze pasujące miejsce każdego odcinka. Kryteria
  po kolei: najmniej znaków oryginału spoza odstępów (z końcem wiersza) oznaczonych inaczej niż
  w drugiej wersji, potem najwięcej brzegów masek zgodnych z brzegiem maski drugiej wersji pod tym
  samym znacznikiem, potem najmniej odstępów uciętych z brzegów masek (rdzeń nie zaczyna ani nie
  kończy maski odstępem), potem najmniej odstępów oznaczonych inaczej, na końcu wcześniejsze
  miejsca. Odstępy liczą się dopiero po znakach: w tabeli wyrównanej spacjami („ul. Okulickiego
  12/40  O,96     cukrzyca”, nowy wynik „[ADRES]  [DANE O ZDROWIU]”) ułożenie, w którym „[ADRES]”
  połyka komórkę „O,96”, zostawiałoby jawne pięć spacji zgodnych ze starym wynikiem, ale przenosiło
  dane z jednej maski do drugiej. Gdy oba wyniki są dwuznaczne, ułożenia poprawiane są na zmianę,
  aż się ustalą. Przykład z bloku adresata: stary rdzeń zakrył „Tadeusz Baran\nMalinówka 88” jednym
  „[ADRES]”, nowy osobno nazwisko i ulicę; raport pokazuje „mniej” w wierszu nazwiska, „inny
  znacznik” w wierszu ulicy i „bez zmian” w wierszu z kodem. Bez drugiego wyniku wygrywa pierwsze
  możliwe miejsce. Zakresy zawsze odtwarzają wynik rdzenia, ale przy wyniku naprawdę dwuznacznym
  (ten sam napis z dwóch różnych redakcji) przypisanie maski do wierszy może się różnić od tego,
  co rdzeń zrobił.
- **Błąd dopasowania.** Wynik, którego nie da się ułożyć na oryginale, nie znika z raportu po
  cichu: tekst trafia do sekcji „BŁĘDY DOPASOWANIA” z nazwą pliku i wskazaniem niepasującego
  odcinka, a kod wyjścia to 1 (raport niepełny). Tak kończy się np. porównanie v0.45.0 albo
  v0.46.20 z nowszą wersją na zdaniu `str-96`: tamte rdzenie zmieniały wielkość liter etykiety poza
  maską („krs:” na „KRS:”). Od v0.47.0 do v0.51.0 błędów dopasowania nie ma.
- **Czas.** Ułożenie idzie od lewej i cofa się, gdy dalszych odcinków nie da się już ułożyć. Zanim
  zacznie, liczy od końca najpóźniejsze miejsce każdego odcinka, przy którym reszta wyniku jeszcze się
  mieści, i od razu odrzuca kandydatów za nim; wynik, który nie mieści się wcale, jest błędem
  dopasowania bez szukania. Ułożenie ścisłe (bez masek z samych odstępów i bez masek nad napisem
  znacznika z oryginału) ma limit prób na odcinek, bo w długim, powtarzalnym tekście z wieloma „[X]”
  stanów bez wyjścia jest kwadratowo wiele; po limicie decyduje ułożenie na wspólnej postaci
  odstępów albo luźne. Na korpusie (1284 teksty, pary wersji od v0.10.0 do v0.51.0) ułożenie się nie
  cofa, a 600 wierszy listy obecności z „[X]” i tabulatorem zwiniętym w ostatnim wierszu to kilkanaście
  milisekund.
- Poza zakresem: tryb pseudonimów, raport HTML, korpus ataków.

## Kod wyjścia

- 0: raport pełny, niezależnie od liczby zmian;
- 1: błąd dopasowania choć jednego tekstu (raport wypisany, ale niepełny) albo błąd budowy rdzenia;
- 2: zły argument, nieznana wersja albo brak zbudowanego rdzenia lub esbuilda.

## Testy

```bash
node --test scripts/bilans/porownanie.test.mjs
```

Testy `porownanie.mjs` działają na samych napisach, bez gita, esbuilda i `test-data`: wyrównanie
(maska na początku i na końcu, maski obok siebie, maska przez koniec wiersza, powtórzony tekst,
maska przez koniec wiersza podzielona w drugiej wersji, kryteria wyboru ułożenia, uzgadnianie obu
wyników, znacznik z oryginału za tekstem powtórzonym w masce, cudzysłów z JSON-a, inne odstępy
i zwinięty ciąg spacji, granica maski w tabeli wyrównanej odstępami, błąd dopasowania), każda
z pięciu kategorii, odstęp zakryty tylko w jednej wersji, okna wydruku i raport, a także czas na
długim tekście z wieloma „[X]” (z progiem kilkadziesiąt razy powyżej pomiaru).
