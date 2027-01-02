# Roadmapa Parawana

Stan na 2027-01-02, wersja bazowa v0.53.0 (rdzeń `anonimizator` 0.35.0, także jako `parawan`).
Każda pozycja ma docelową wersję i rozmiar (S, M, L). Pozycje „Z repozytorium” wynikają z kodu,
CHANGELOG, dokumentów i PR-ów i podają źródło; „Propozycje” to pomysły spoza tych źródeł.

Zasady, które tu obowiązują: precyzja ważniejsza niż nadmaskowanie, jeden samowystarczalny plik
`Parawan.html` bez sieci, wyłącznie deterministyka. Warstwa NER/LLM rozwija się w osobnym repo
[anonimizator-ai](https://github.com/karolpolikarp/anonimizator-ai) i nie wraca do tego.

## Teraz

v0.53.0 (2027-01-02, rdzeń 0.35.0): lista danych urzędu, które zostają jawne (karta „Zostaw jawne”), pliki .odt,
nagłówki, stopki i przypisy z plików Word, więcej zakrytych osób (wersalikami, z inicjałami, w wyliczeniach,
złamanych na dwa wiersze), dat urodzenia, numerów z półpauzą, loginów i nazw komputerów.
v0.52.3 (2026-12-25, rdzeń bez zmian, 0.34.2): kod odczytu PDF uruchamiany dopiero przy pierwszym pliku PDF,
na wolnym komputerze okno ok. 0,1 s, a „gotowe” ok. 0,2 s wcześniej.
v0.52.2 (2026-12-24, rdzeń 0.34.2): szybszy start, reguły zdrowia i ulic z patronem wczytywane dopiero przy
piśmie, którego dotyczą.
v0.52.1 (2026-12-23, rdzeń 0.34.1): dane z niewidocznym znakiem albo nietypowym odstępem w środku są
zakryte, pdf.js 6.2.108 bez luki CVE-2026-16633.
v0.52.0 (2026-12-22, rdzeń 0.34.0): sprint 2026-12 (`docs/SPRINT.md`). Osoba z inicjałem drugiego
imienia („Jan K. Nowak”, „Annie M. NOWAK”) i nazwisko wersalikami w trudniejszej odmianie („Janowi
SIKORZE”, „Annie NOWAKOWEJ”, „Marka NOWAKA”) pod jedną maską, choroba przy „świadczenie z powodu…”
i przy osobie po „od” i „w imieniu” zakryta, paczki npm publikowane z CI przez zaufanego wydawcę, bilans zakrywania między wersjami
(`scripts/bilans`), rdzeń sprawdzany w CI na Node 18, 20 i 24, linki do zgłoszeń w karcie
„Ograniczenia”, poprawki wiersza poleceń i klientów NER/LLM z przeglądu 2026-12-18.
v0.51.0 (2026-12-09, rdzeń 0.33.0): poprawki regresji z v0.50.0 (nadmaskowanie zaleceń sanepidu,
wizyt i kierunków studiów, spowolnienie długich tabel), piąta seria pism (`docs/EWALUACJA-SERIA-5.md`),
więcej zakrytych danych o zdrowiu i danych szczególnych, tabele z tabulatorem i CSV, REGON z wtrąceniem,
login w adresie profilu, osoby w formularzach z rolą, w wyliczeniach i z nazwiskiem wersalikami.
v0.50.0 (2026-11-30, rdzeń 0.32.0): nowy typ danych szczególnych (karalność, „Niebieskie Karty”,
ubezwłasnowolnienie, wyznanie) i więcej zakrytych danych o zdrowiu, osób, numerów i tekstu ze skanu;
czwarta seria 60 pism (`docs/EWALUACJA-SERIA-4.md`). Reguły zdrowia słabo przenoszą się na pisma spoza
strojenia (72,5% wobec 89,1%), więc dalej seria 5.
v0.49.0 (2026-11-27): znaczniki w nadmorskiej palecie kategorii, zawsze ze znakiem, i nowy wygląd
strony produktu („Sosna o poranku”). Rdzeń i wynik anonimizacji bez zmian.
v0.48.2 (2026-11-23): okno przy CPU ×4 po ok. 1,2 s zamiast 1,4 s (silnik wczytywany po pokazaniu
okna). v0.48.1 (2026-11-23, rdzeń 0.31.1): szybszy start, przy CPU ×4 „gotowe” po ok. 2,0 s zamiast
2,5 s w v0.48.0 (leniwy pdf.js, wzorce zdrowia policzone w buildzie). Dalszy krok, pdf.js uruchamiany
dopiero przy pierwszym PDF, wydany w v0.52.3; rysowanie kart przy przewinięciu
i leniwe wyrażenia rdzenia odrzucone pomiarem. v0.48.0 (2026-11-15) to serie 2 i 3
fikcyjnych pism (`docs/EWALUACJA-SERIA-2.md`, `-SERIA-3.md`): ta sama osoba w całym piśmie, dane
o zdrowiu ze świadczeń i oświaty, jawne dane urzędu, numery uprawnień, tabele bez `---`, inicjały
w dekretacji. v0.47.0 (2026-11-14) to poprawki z ewaluacji na 50 fikcyjnych
pismach (`docs/EWALUACJA.md`): dane o zdrowiu, numery uprawnień zawodowych, karty pobytu i aktów
stanu cywilnego jako nowe typy, jawny adres siedziby instytucji. v0.46.27 wyszło 2026-11-12:
silnik podzielony na moduły z tym samym wynikiem.

### Z repozytorium

1. **Formularz z TAB-em, w którym rola stoi jako etykieta (wydane w v0.51.0, 2026-12-09)**
   v0.46.28 / rdzeń 0.29.15 · M
   Klasa regresji oznaczona jako wysoka: `Powód:⇥Jan⇥Nazwisko:⇥Nowak` zostawia jawne imię,
   a `Rola⇥Poszkodowany⇥Imię⇥Ewa⇥Nazwisko⇥Lis` całą osobę. Sprawdzone dziś na `src`: wynik
   `Powód:⇥Jan⇥Nazwisko:⇥[IMIĘ I NAZWISKO]`. Źródło: CHANGELOG.md, v0.46.24, „Znane regresje”
   (pierwsza klasa).

2. **Pierwsza osoba w wyliczeniu w celowniku (wydane w v0.51.0, 2026-12-09)**
   v0.46.28 / rdzeń 0.29.15 · M
   `Przyznano Piotrowi Janowi i Annie Nowak dodatek.` daje `Przyznano Piotrowi Janowi
   i [IMIĘ I NAZWISKO] dodatek.` (odtworzone dziś). To druga klasa wysoka z listy znanych
   regresji v0.46.24. Źródło: CHANGELOG.md, v0.46.24, „Znane regresje”.

3. **CLI: testy obu poleceń (wydane w v0.46.27 / rdzeń 0.29.14)**
   rdzeń 0.29.14 · S
   `packages/core/src/paczki-npm.test.ts` uruchamia `anonimizator` i `parawan` w trybie zwykłym
   i `--jsonl` (z poprawnym, złym i pustym wierszem). Wydane z rdzeniem 0.29.14.
   Źródło: `packages/core/src/paczki-npm.test.ts`.

4. **Publikacja paczki npm z CI (wydane w v0.52.0; `.github/workflows/npm.yml`)**
   rdzeń 0.29.15 · S
   0.29.13 (`anonimizator` i `parawan`) opublikowano ręcznie 2026-10-25 z komputera autora (2FA).
   Każde wydanie rdzenia to dwie publikacje, więc kolejne wersje lepiej wydawać z CI z `--provenance` (atestacja pochodzenia, jak przy Parawan.html) i tokenem
   z zaufanego wydawcy npm. W rejestrze została też wersja zastępcza `0.0.0-stage`
   z nieudanej pierwszej próby; usunąć albo oznaczyć jako przestarzałą.
   Źródło: packages/core/package.json, `.github/workflows/release.yml`, `npm view anonimizator`.

5. **pdf.js nowszy niż 6.2 bez utraty Chromium/Edge 109**
   v0.47.x · M
   Próba z 6.4.299 (c2bcd31) padła: woła `Promise.withResolvers` (Chrome 119+), więc w Chromium 109
   PDF-y przestały się czytać. Od v0.52.1 jest 6.2.108, sprawdzone w Chromium 109 bez dodatkowych
   łatek. Dependabot pomija minorowe wersje pdfjs-dist, 6.3 niesprawdzone. Do zrobienia: lista nowych API w pdf.js 6.4, polyfille obok
   `ensureStreamIteration()` w apps/web/src/pdf.ts, zielony job chromium-109 w zgodnosc.yml.
   Źródło: c2bcd31, `.github/dependabot.yml`, apps/web/src/pdf.ts.

6. **Job CI na Node 20 (wydane w v0.52.0)**
   v0.46.28 · S
   Job `test` (build, testy aplikacji, bramka) idzie na Node 22, testy rdzenia w macierzy Node 20
   i 24, a wiersz poleceń `anonimizator` na Node 18, najstarszej wersji z `engines`. Zostaje
   decyzja, czy podnieść `engines` do Node 20 (Node 18 bez wsparcia od 30.04.2025).
   Źródło: `.github/workflows/ci.yml` (PR #45).

7. **REGON z długim wtrąceniem dostaje znacznik telefonu (częściowo w v0.51.0, przykład poniżej nadal otwarty)**
   rdzeń 0.29.15 · S
   `REGON jednostki lokalnej przy oddziale w Gdańsku to 123456785` daje dziś `… to [TELEFON]`.
   Numer jest zasłonięty, ale z błędnym typem, a ten typ trafia do liczników i protokołu do akt.
   Okno etykiety ma `{0,3}` wyrazów (`LABEL_WORDS` w packages/core/src/passes/numeric.ts). Możliwy wariant: dłuższe
   okno tylko przy poprawnej sumie kontrolnej. Źródło: przypadek odtworzony na rdzeniu
   2026-10-24, reguła `LABEL_WORDS` w packages/core/src/passes/numeric.ts.

8. **Brzmienie adnotacji o wyłączeniu jawności do sprawdzenia przez prawnika**
   v0.46.28 · S (bez kodu)
   Wzór informacji z art. 8 ust. 5 u.d.i.p. wszedł w v0.46.25 z dopiskiem, że brzmienie warto
   uzgodnić z prawnikiem urzędu. Po opinii poprawka tekstów i testu treści. Źródło: CHANGELOG.md,
   v0.46.25, „Adnotacja i protokół”.

### Propozycje

9. **Korpus ataków i narzędzia bilansu w repozytorium (bilans wydany w v0.52.0, `scripts/bilans/`; korpus ataków nadal poza repo)**
   v0.46.28 · M
   Bilans przed v0.46.24 (43,7 tys. miejsc lepiej, 334 gorzej) i korpus pod atak żyją tylko
   w roboczych katalogach poza repozytorium. Bez nich poprawki klas z pozycji 1 i 2 nie mają z czym się porównać.
   Proponuję `scripts/bilans/` z syntetycznym korpusem i porównaniem z poprzednim tagiem, wiersz
   po wierszu. Wniosek z rund przed v0.46.24: przy zgłoszeniach, które się nie zbiegają, lepszy jest
   inwariant z automatycznym wykrywaczem niż kolejne łatki.

## Następnie

Docelowo v0.47.x. Plan fal dla urzędów przewidywał A06–A09 i B02 w v0.47.0, ale weszły już do
v0.46.25. Dlatego następna fala (A10, A11 i L02) przesuwa się z v0.47.1 na v0.47.0. Kolejne fale
(A12–A14 i L03) zostają przy v0.48.0, jak w planie.

### Z repozytorium

10. **„Zostaw jawne”: dane urzędu i lista osób, podpowiedzi przy funkcjach publicznych,
    „Zawsze zasłaniaj” (A10)**
    v0.47.0 · L
    Te same dane urzędu (wójt, sekretarz, adres, domena e-mail, NIP, początek znaku sprawy)
    trzeba dziś odsłaniać w każdym piśmie osobno, decyzja wymaga około 10 ręcznych poprawek.
    Lista działa na zakresach po redakcji, bez zmian w `redactPII`, a lista „Zawsze zasłaniaj”
    nie trafia do pamięci przeglądarki. Podpowiedzi przy funkcjach publicznych są propozycją,
    decyduje człowiek. Źródło: plan fal dla urzędów spisany przy v0.46.25 (dokument roboczy
    autora, poza repozytorium; jego pierwsza część weszła do v0.46.25, patrz CHANGELOG.md).

11. **Profil „Do publikacji w BIP” i styl znaczników (A11)**
    v0.47.0 · M
    Jeden profil ustawień pod publikację w BIP zamiast ręcznego przełączania typów. Kolejne
    profile (CRU, petycje, oświadczenia majątkowe) plan odkłada do zebrania uwag. Źródło: jak
    w pozycji 10.

12. **Strona: sekcja „Pismo do publikacji w BIP” (L02)**
    v0.47.0 · S
    Po wydaniu A10 i A11. Źródło: jak w pozycji 10.

13. **Pozostałe klasy znanych regresji**
    v0.47.x / rdzeń 0.30.x · M
    Patron albo postać historyczna WERSALIKAMI (`GABINET JÓZEFA PIŁSUDSKIEGO W BELWEDERZE`) i spójność
    pseudonimów przy `Imiona⇥Jan Stanisław` (imiona dostają `[IMIĘ I NAZWISKO]`, nazwisko `[OSOBA-A]`; bez
    wycieku). Dwa imiona bez nazwiska (`Annie Paweł i Ola kupili kwiaty`) wydane w v0.51.0. Źródło:
    CHANGELOG.md, v0.46.24, „Znane regresje”.

14. **Dokończenie audytu adwersarialnego v0.45 w pięciu obszarach**
    v0.47.x · M
    Telefony, tablice, XML i JSON, błędny OCR i wersaliki, adresy i miasta zostały przerwane
    w połowie. Część tych tematów poprawiały później v0.46.17–19, ale audytu według scenariusza nikt nie
    zamknął. Źródło: docs/SCENARIUSZ-TESTOW-v0.45.md:77–90.

15. **Loginy w ścieżkach adresów URL (wydane w v0.51.0, 2026-12-09)**
    v0.47.x / rdzeń 0.30.x · M
    Profil LinkedIn, osobisty OneDrive (`firma-my.sharepoint.com/personal/…`) i numeryczny profil
    Facebooka (`profile.php?id=…`) są już zasłaniane (`URL_PROFILE_PATH_RULES` w packages/core/src/passes/email.ts), ale
    `bank.example.com/user/akowalski` przechodzi jawne (sprawdzone dziś). Segment `/user/` i inne
    jednoznacznie osobowe ścieżki to kotwice strukturalne, więc pasują do zasady precyzji. Gołe
    `github.com/akowalski` świadomie zostaje bez reguły, bo ten sam kształt ma organizacja i projekt
    (komentarz przy `URL_PROFILE_PATH_RULES`). Źródło: docs/SCENARIUSZ-TESTOW-v0.45.md, sekcja 4.

28. **Dane szczególne jako osobny typ, z procedurą „Niebieskiej Karty” (wydane w v0.50.0, 2026-11-30)**
    v0.50.0 / rdzeń 0.32.0 · M
    Zrobione na gałęzi `feat/wykrywanie-seria-4`: typ `DANE-SZCZEGOLNE` ze znacznikiem
    `[DANE SZCZEGÓLNE]` obejmuje procedurę „Niebieskie Karty”, karalność i wyrok, ubezwłasnowolnienie
    i ograniczenie władzy rodzicielskiej, wyznanie, orientację i związek zawodowy, zawsze tylko jako
    fakt o konkretnej osobie (przepis, statystyka, szkolenie i nazwa zakładu karnego zostają jawne).
    Zamiast roboczego `[PRZEMOC-DOMOWA]` jeden typ dla wszystkich danych z art. 9 i 10 RODO, które
    pojawiają się w pismach urzędu. Seria 4 (`docs/EWALUACJA-SERIA-4.md`): w części roboczej 26 z 27
    takich danych zakrytych zamiast 0, w odłożonej 11 z 44 zamiast 1, więc reguły dla danych
    szczególnych przenoszą się na nowe pisma słabo i to jest następny krok tej pozycji. Gołe „NK” bez
    słowa procedury zostaje jawne (inicjały, skrót w tabeli). Źródło: docs/EWALUACJA.md, Backlog 12,
    CHANGELOG.md [Unreleased].

### Propozycje

16. **Podział `index.ts` na moduły według faz (wydane w v0.46.27)**
    v0.47.x · L
    Orkiestrator jest w `packages/core/src/redact.ts`, przebiegi w `passes/`, strażniki w `guards/`,
    słowniki w `dict/`, a `index.ts` tylko reeksportuje publiczne API. Golden-master
    (packages/core/src/redact-golden.test.ts) bez zmian, więc wynik jest ten sam. Zostaje do wydania
    rdzenia. Źródło: `packages/core/src/struktura.test.ts`.

17. **Wspólne fonty dla aplikacji i strony**
    v0.47.x · S
    Osiem plików woff2 w `apps/web/src/fonts/` i `apps/landing/src/fonts/` jest identycznych.
    Wystarczy jeden katalog i alias w Vite, bez nowych zależności. Ikony zostają osobno:
    `apps/landing/src/icons.ts` to celowo przycięty podzbiór, którego pilnuje test
    `apps/web/src/landing.test.ts`.

18. **Bilans względem poprzedniego tagu w liście kontrolnej wydania (wydane w v0.52.0, `docs/WYDANIE.md`)**
    v0.47.x · S
    `docs/WYDANIE.md` sprawdza testy, E2E i benchmark, ale nie wymaga porównania wyniku
    z poprzednim wydaniem. Po pozycji 9 to jedno polecenie i raport w opisie wydania (raport,
    nie bramka, bo „zero regresji” tą metodą okazało się nieosiągalne).

19. **Zgłoszenie błędnej maski prosto z aplikacji (wydane w v0.52.0)**
    v0.47.x · S
    Szablony zgłoszeń ze zmyślonym przykładem już są (`.github/ISSUE_TEMPLATE/`), a strona
    prowadzi wprost do nich. W `Parawan.html` link w stopce otwiera jednak tylko listę zgłoszeń,
    a karta „Ograniczenia” nie ma żadnego. Dwa linki prosto do szablonów („coś przeszło”, „coś
    zniknęło niepotrzebnie”) w tej karcie skracają drogę. W repozytorium nie ma dziś ani jednego
    zgłoszenia.

## Później

Docelowo v0.48 i dalej, potem 1.0.0 według kryteriów niżej.

### Z repozytorium

20. **Akapity z PDF składane z geometrii strony, z możliwością cofnięcia (A14)**
    v0.48.0 · M
    Źródło: plan fal (pozycja 10).

21. **Kontrola pliku DOCX i PDF przed publikacją, bez zmiany pliku (A12)**
    v0.48.0 · L
    Raport wylicza, co sprawdzono i czego kontrola nie obejmuje (np. strony bez warstwy tekstu),
    bez werdyktu „plik czysty”. Źródło: plan fal.

22. **FODT i RTF (A13) oraz strona po v0.48 (L03)**
    v0.48.0 · L
    Formaty wskazane w KRI. Nagłówki, stopki i przypisy z .docx oraz odczyt .odt (treść i przypisy) są
    zrobione (CHANGELOG.md, sekcja [Unreleased]); nagłówki i stopki z ODT są na razie tylko liczone.
    Źródło: plan fal.

23. **Zapis .docx z układem oryginału, z białą listą części (A15)**
    v0.49+ · L (plan szacuje więcej)
    Dziś wiersz wyniku to akapit, a kolumny tabel zostają tabulatorami (CHANGELOG.md, v0.46.25,
    „.docx bez układu oryginału”). Źródło: plan fal.

24. **Nazwa komputera, ścieżki UNC i uchwyty komunikatorów**
    v0.48+ / rdzeń 0.30+ · L
    `AKOWALSKI-PC` przechodzi jawne (sprawdzone dziś), a nazwa zawiera nazwisko. Na liście są też
    `\\PRINT01\AdamK`, uchwyty Teams i Slack oraz `CN=` z loginem zamiast imienia i nazwiska
    (`CN=akowalski`, sprawdzone dziś). `CN=Adam Kowalski` i ścieżka `C:\Users\Imię Nazwisko\…`
    są już zasłaniane. Każdy nowy typ wymaga kotwicy i audytu, jak przy karcie płatniczej
    (CHANGELOG.md, v0.46.12). Źródło: docs/SCENARIUSZ-TESTOW-v0.45.md, sekcja 4.

25. **Osobne `[IMIĘ]` i `[NAZWISKO]` dla kluczy `firstName` i `lastName` w XML i JSON**
    v0.48+ · M
    Kosmetyka zgłoszona przez testera. Wymaga nowych znaczników, czyli zmiany listy tokenów
    w rdzeniu, aplikacji, stronie i README. Źródło: docs/SCENARIUSZ-TESTOW-v0.45.md, sekcja 4.

### Propozycje

26. **Kontrakt rdzenia przed 1.0**
    v0.48+ / rdzeń 1.0.0 · M
    Lista znaczników, opcje `redactPII` i format `found` są dziś de facto API dla mostu `--jsonl`
    i bibliotek. Proponuję spisać je jako kontrakt i przyjąć regułę: zmiana snapshotu golden to
    co najmniej wersja minor z opisem w CHANGELOG, zmiana tokenu to wersja major.

27. **Vitest 5**
    v0.48+ · M
    `npm outdated`: Vitest 4.1.10, najnowszy 5.0.5. Osobno od pozostałych aktualizacji, bo to zmiana główna
    w narzędziu, na którym stoją golden-master i 1000+ testów. Źródło: `npm outdated`.

## Kryteria 1.0.0

Parawan jest publicznie wydawany od miesięcy, ma stronę, sumy SHA-256, atestację i odbiorców
w urzędach, więc numer 0.x nie oddaje już tego, jak plik jest używany. Z drugiej strony wydanie
v0.46.24 świadomie wyszło z listą znanych regresji, w tym dwiema klasami wysokimi. Uczciwie:
1.0.0 dla `Parawan.html` ma sens, gdy:

- nie ma znanych regresji wysokich (pozycje 1 i 2), a lista pozostałych jest w CHANGELOG
  i w DLA-IOD-I-IT.txt;
- audyt v0.45 jest domknięty (pozycja 14), a korpus ataków i bilans względem poprzedniego tagu
  żyją w repo i są częścią wydania (pozycje 9 i 18);
- lista znaczników i obsługiwanych przeglądarek jest zapisana jako obietnica, której nie zmienia
  się bez wersji głównej (pozycja 26);
- wzór adnotacji przeszedł opinię prawnika (pozycja 8);
- CI nie stoi na wersjach bez wsparcia, a pdf.js nie odstaje od bieżącej wersji (pozycje 5 i 6).

Rdzeń ma własną numerację, jest w npm od 0.29.13 i może dojść do 1.0 osobno, gdy
kontrakt API będzie spisany (pozycja 26).

## Świadomie poza roadmapą

- **Nazwiska bez kotwicy i obce nazwiska** (`list od Achtelika`, `Weber`, `Rossi`): 15 z 16
  porażek benchmarku rdzenia (docs/BENCHMARK.md:66–84). To zadanie warstwy NER w anonimizator-ai.
- **PESEL albo NIP po samym „nr”** i **przymiotniki gminne po roli** (`Wójt Klembowski`):
  dawałyby nadmaskowanie albo wyciek nazwisk. Bez nowego pomysłu nie ruszać.
- **Numer działki jako typ**, OCR skanów, wersja online, telemetria i automatyczna aktualizacja,
  PWA lub rozszerzenie: odrzucone w planie fal, bo łamią precyzję, deterministykę albo zasadę
  „bez instalacji i bez sieci”.
- **Pomiar w aplikacji i w oknie z tekstem**: wykluczony. Od 2026-12-28 odwiedziny liczy tylko strona
  główna (decyzja właściciela, [opis na stronie](https://parawan.karolwilczynski.com/#pomiar)), nigdy
  `Parawan.html`, `/log/` ani okno, w które wkleja się tekst.
- **Włączanie wyłączonych reguł Biome**: wyłączone celowo (`biome.json`).
