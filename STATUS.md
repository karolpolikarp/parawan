# Status 2026-12-06 (przegląd po przerwie)

**Stan w jednym zdaniu:** produkcja v0.50.0 działa i plik na domenie jest bajt w bajt plikiem
z wydania, ale przegląd zmian od v0.49.0 znalazł 8 potwierdzonych regresji w rdzeniu
(4 nadmaskowania jawnych zdań urzędowych, 2 spowolnienia, 2 maski częściowe).

## Co się działo
- 29–30.11: praca nad wykrywaniem (seria 4, typ `DANE-SZCZEGOLNE`), wydanie v0.50.0 (PR #41),
  reguła Cloudflare dla `/pobierz/*.html`, handoff `docs/handoff-2026-11-30.md`.
- Od 30.11 do dziś: przerwa (6 dni). Ostatnia sesja zakończona `/zamknij`, bez urwanych próśb.
- Rozgrzebane: gałąź `docs/handoff-2026-11-30` ma 3 commity z dokumentacją poza `main` i nie ma PR.
  PR #42 Dependabota (vite 8.4.0) otwarty od 4.12, CI zielone.
- Niezacommitowane: nic. Stash: pusty. `[Unreleased]` w CHANGELOG pusty.

## Produkcja
| cel | stan | co konkretnie | od kiedy |
|---|---|---|---|
| parawan.karolwilczynski.com | działa | 200, 0,16 s, strona pokazuje v0.50.0 | 30.11 |
| /log/ | działa | 200 | — |
| /pobierz/Parawan.html | działa | 200, `octet-stream` + `attachment`, SHA-256 `e51844a0…` = Release v0.50.0 | 30.11 |
| GitHub Release v0.50.0 | działa | 4 pliki, Parawan.html pobrany 3× (v0.49.0: 15×) | 30.11 |
| CI `main`, Zgodność przeglądarek | działa | ostatnie przebiegi zielone (30.11) | — |
| npm `anonimizator`, `parawan` | uwaga | w npm 0.29.13, w repo 0.32.0 (Backlog 4) | od 0.29.14 |
| Rdzeń v0.50.0 (jakość) | uwaga | 8 regresji wobec v0.49.0, niżej #16–#18 | 30.11 |

Alerty Dependabota: wyłączone w repo (API 403), nie da się sprawdzić.

## Zużycie
- Claude (lokalne transkrypty, 7 dni): 30.11 wyjście 57k, wejście 855k, cache 25,3M; 29.11 40k
  wyjścia; dziś przed przeglądem 2k. Cały ruch to ten projekt, model Opus 5.5. Przegląd dziś:
  16 agentów, ok. 1,8M tokenów. Bieżący limit sesji i tygodnia pokazuje tylko `/usage`.
- Darmowe plany: brak (GitHub Pages, Releases, Cloudflare bez limitów, które tu grożą).
- Płatne API w aplikacji: brak (wszystko lokalnie).

## Kontrola kodu
- Rdzeń: 1082 testy zielone. 2 testy `redact-golden.test.ts` („własne maski (gwiazdki)”,
  „(wspólna [UKRYTE])”) przekroczyły domyślne 5 s pod obciążeniem (4 agenci równolegle).
  Same, bez obciążenia, przechodzą w ok. 2,4 s, czyli połowę limitu (#19).
- Web: typecheck czysty, 347 testów zielonych, build 2,76 MB (gzip 1,01 MB).
- Bramka benchmarku: brak regresji (F1 99,4%).
- Biome lint: 0 błędów, 15 ostrzeżeń. `biome check` (z formatowaniem) zgłasza rozjazd formatu
  w kilku plikach `apps/web/src`, ale CI formatu nie sprawdza.
- TODO/FIXME w kodzie: 6.
- Przegląd zmian v0.49.0..main: 4 recenzentów, 12 zgłoszeń, każde sprawdzone przez osobnego
  agenta, który próbował je obalić. Potwierdzone 8, obalone 4. Dwa z obalonych to i tak luki:
  „prawo jazdy kat. b nr …” jawne (regresja w 1 z 4 przykładów, efekt uboczny reguły „kategoria
  wersalikami”) i odmienione dalsze wzmianki firmy po „pod firmą” (GEOKRUP-u), niezmienione od v0.49.0.

## Poprawki po przeglądzie (lokalnie, bez commita)

Gałąź `fix/regresje-v0.50.0` (tylko lokalnie, zmiany niezacommitowane, 15 plików). Zawiera #16–#19
i wpis `[Unreleased]` w CHANGELOG.
- Wszystkie 8 regresji naprawione. Przykłady: „Powiatowy Lekarz Weterynarii zalecił…”, „Dyrektor
  szpitala wyraził zgodę na leczenie pacjentów…”, „Minister… w Zakładzie Karnym…, gdzie otworzył
  halę” i „mgr Ochrony Środowiska” zostają jawne; „Nowym Wiśniczu”, „66O3”, „kat. b nr …” zakryte
  w całości; tabela 8000 wierszy ok. 0,2–0,4 s zamiast ok. 25 s.
- 4 rundy audytu adwersarialnego (12 + 23 + 13 + 14 zgłoszeń, w sumie ok. 80 agentów). Rundy 2–4
  łapały wycieki w nowych wyjątkach, więc wyjątki przebudowano: domyślnie zakrywane jak w v0.50.0,
  jawne tylko przy wyraźnym znaku (znacznik wizyty, weterynaria/sanepid, organ i grupa bez osób).
  Pętla nie wyschła do zera: zgłoszenia ostatniej rundy naprawione, nowej rundy nie było.
- Kontrola: rdzeń 1116 testów zielonych, web 347, typecheck, build, bramka benchmarku, lint.
  Ewaluacja bez zmian wobec v0.50.0: robocza s4 89,1% (nadmiarowe 10/326), s3 98,2% (1/358),
  odłożone s2 82,9%, s3 92,9%, s4 72,5%.
- Niesprawdzone: Node 20 (brak na komputerze; sprawdzi CI po pushu), przeglądarka (zmiana tylko
  w rdzeniu, UI bez zmian).
- Świadome kompromisy: „Lekarz zalecił unikanie kąpieli z powodu sinic.” bez słowa „powiatowy”
  jest zakryte (jak v0.50.0); urzędnik z samym „z okazji świąt” liczy się jako wizyta.

## Druga runda (lokalnie, bez commita, ta sama gałąź)

Backlog 8 (resztki), 10, 12 i 22 w jednym przebiegu: 4 poprawki po kolei, audyt adwersarialny
w 3 soczewkach, 10 potwierdzonych zgłoszeń, wszystkie naprawione regułami ogólnymi z testami.
- „Pan Jan K.” nie zostawia już inicjału za znacznikiem (S.A., P.O. Box, „J. K. Rowling” jawne).
- Ponowna anonimizacja wyniku niczego nie zmienia: przyczyną był wzorzec sygnatury, który brał
  „Pana [IMIĘ I NAZWISKO]” za zwrot do adresata. Nowy test idempotencji na 135 pismach roboczych.
- Skan z wieloma numerami z literą O/l w wierszu: ×20–25 wolniej niż cyfry, teraz ×3–6, wynik
  bez zmian (porównanie na 683 tekstach, 0 różnic).
- Dane szczególne: opieka prawna nad dorosłym (tylko ze znakiem dorosłości), piecza zastępcza
  konkretnego dziecka, „Niebieska Karta została założona” (statystyka jawna), cel wizyty
  w areszcie nie odsłania pobytu osadzonego, warunkowe zwolnienie jednej osoby to znak osadzenia.
- Backlog 10: ok. 80 wzorców „odstęp, opcjonalny znak, odstęp” przepisanych na liniowe (dwa były
  sześcienne: 8000 spacji po „gmina” ok. 60 s). Wynik bajt w bajt ten sam na 1224 wejściach.
  Sonda `scripts/perf/sonda-odstepow.mjs`, test `odstepy.test.ts` pilnuje klasy.
- Kontrola (sam, po wszystkim): rdzeń 1137 testów zielonych, web 347, typecheck, build 2,79 MB,
  bramka benchmarku, lint (15 ostrzeżeń jak dotąd). Robocze: s2 97,3% (nadmiarowe 10/359),
  s3 98,2% (1/358), s4 89,1% (10/326). Odłożone (tylko pomiar): s2 82,9%, s3 93,0% (było 92,9%),
  s4 72,5%.
- Zostało (Backlog 22): poprawki z rundy doprawek nie przeszły kolejnego audytu; „Sąd może umieścić
  dziecko Pani Nowak w pieczy” zostałoby zakryte; samo „Niebieska Karta została założona przez
  Policję” zakryte (tak chce istniejący test); imię bez nazwiska („małoletniego Kacpra”) jawne.

## Trzecia runda: seria 5 (lokalnie, bez commita, ta sama gałąź)

Nowa seria 60 pism (`test-data/seria-5`, opis `docs/EWALUACJA-SERIA-5.md`): ZUS i KRUS, prawa
pacjenta, policja i straż miejska, kurator, mieszkania, szkoła. Każdą część pisali inni autorzy
w czterech stylach (urzędnik starszej daty, mail, wklejka z PDF-u z OCR, polecenie dla AI).
Klucze przejrzane osobno i sprawdzone skryptem. Potem 5 paczek poprawek tylko na części roboczej
i 2 rundy audytu (68 potwierdzonych zgłoszeń, wszystkie naprawione albo opisane).

| zestaw | przed (v0.50.0 / przed serią 5) | teraz | nadmiarowe |
|---|---:|---:|---:|
| s5 robocza | 61,8% | 79,4% | 67 → 19 / 486 |
| s5 odłożona (tylko pomiar) | 62,9% | 67,4% | 67 → 32 / 455 |
| s4 odłożona | 72,5% | 74,7% | 36 → 34 / 303 |
| s3 odłożona | 92,9% | 93,1% | 36 → 33 / 340 |
| s2 odłożona | 82,9% | 83,3% | 38 → 30 / 320 |
| s2/s3/s4 robocze | 97,3 / 98,2 / 89,1% | 97,3 / 98,3 / 89,4% | 9 / 1 / 10 |

- Nadmiarowe maski spadły we wszystkich odłożonych: reguły oparte na budowie pisma (skrzynki
  i adresy urzędu, tabele, pola formularzy) przenoszą się dobrze.
- Zdrowie dalej przenosi się słabo: wycieki w roboczej s5 −46%, w odłożonej −12% (ten sam
  wzór co w serii 4). Odłożona s5: zdrowie 240 wycieków z 413, dane szczególne 66 ze 102.
- Kontrola (sam, po wszystkim): rdzeń 1212 testów zielonych, web 347, typecheck, build 2,86 MB
  (było 2,79 MB; sufit 7,12 MB), bramka benchmarku, lint (15 ostrzeżeń jak dotąd), klucze serii 5 OK.
- Niesprawdzone: Node 20 (CI), testy e2e w przeglądarce (UI bez zmian), trzecia runda audytu po
  doprawkach rundy 2.

## Do naprawy i zrobienia

Ryzyka (regresje w wydanej wersji):
- #16 Nadmaskowanie jawnych zdań w v0.50.0 · urzędnik dostaje zakryte zdania, które nie mówią nic
  o osobie · `health.ts`, `sensitive.ts`, `person-triggers.ts` · wysoka · teraz.
  a) „Powiatowy Lekarz Weterynarii zalecił ograniczenie przemieszczania drobiu” → `[DANE O ZDROWIU]`,
     maska bierze też resztę zdania po przecinku (`health.ts:2163`);
  b) „Dyrektor szpitala wyraził zgodę na leczenie pacjentów z sąsiedniej gminy” → `[DANE O ZDROWIU]`
     (`health.ts:2155`);
  c) „Minister Sprawiedliwości przebywał w Zakładzie Karnym w Hrubieszowie, gdzie otworzył halę”
     → `[DANE SZCZEGÓLNE]` (`sensitive.ts:341`);
  d) „wykształcenie: mgr Ochrony Środowiska lub inż. Transportu” → `[IMIĘ I NAZWISKO]`
     (`person-triggers.ts:426`).
- #17 Spowolnienie przy długich tabelach i polach zdrowia · pismo z kilkoma tysiącami wierszy
  tabeli liczy się sekundy zamiast milisekund · `health.ts:2853/3117` (`cardSignal` bez pamięci,
  `verticalCard` po całej tabeli: 8000 wierszy 24–45 s, w v0.49.0 0,26 s) i `RE_MD_RULE_ROW`
  (`health.ts:3047`, kwadratowe na długim ciągu spacji) · średnia · teraz.
- #18 Maski częściowe · fragment danej zostaje jawny · „w Zakładzie Karnym w Nowym Wiśniczu od…”
  zostawia „Wiśniczu” (`sensitive.ts:71`), „+353 87 412 66O3” zostawia „O3” (`numeric.ts:602`),
  do sprawdzenia „prawo jazdy kat. b nr …” · niska · razem z #16.

Rozgrzebane:
- #19 Test golden „własne maski” bez jawnego limitu czasu (2,4 s przy limicie 5 s, pod
  obciążeniem pada) · mniej fałszywych czerwonych przebiegów · `redact-golden.test.ts:211` ·
  niska · razem z #16.
- #20 Gałąź `docs/handoff-2026-11-30` (3 commity docs) bez PR · dokumentacja w `main` · PR ·
  niska · teraz.
- #21 PR #42 Dependabota (vite 8.3.8 → 8.4.0), CI zielone · aktualne narzędzia · scalenie
  (decyzja właściciela) · niska.

Reszta: Backlog 2, 4–12, 14 bez zmian; z handoffu „Start tutaj”: kalibracja kotwicy czasu startu
na v0.50.0 (Backlog 9).

## Wymaga Ciebie
1. Twój PC: `npm login`, potem `npm publish -w anonimizator` i `npm publish -w parawan` (Backlog 4).
   Sprawdzenie: `npm view anonimizator version` pokazuje 0.32.0 (albo nowszą po poprawkach).
2. GitHub: decyzja o scaleniu PR #42 (vite 8.4.0) i PR z poprawkami #16–#19, gdy będzie gotowy.
3. Wydanie poprawek (tag `v0.50.1`) wymaga Twojego słowa „wydaj”.

## Rekomendacja
Napisz „push” albo „commit push”: gałąź `fix/regresje-v0.50.0` trafi do PR (CI sprawdzi Node 20),
a po zielonym CI „wydaj v0.51.0”. Gałąź zawiera już nie tylko poprawki regresji, ale też lepsze
wykrywanie (seria 5), więc według SemVer to wersja MINOR, a nie 0.50.1.

## Czwarta runda: audyt serii 5 (2026-12-08, praca autonomiczna)

- Runda 3 audytu adwersarialnego (4 soczewki: wycieki zdrowia i danych szczególnych, nadmaskowanie,
  struktura, wydajność i idempotencja): 32 potwierdzone zgłoszenia.
- Naprawione wycieki: osoba wskazana w statystyce („w tym u Pana X”), pobyt w zakładzie lub placówce
  wskazany zdaniem względnym, „osadzony/aresztowany/odbywa tam karę”, warunkowe zwolnienie z wymiarem
  kary i zakładem pod jedną maską, Niebieska Karta w zdaniu przeciwstawnym, zgoda NFZ na leczenie osoby,
  skrzynki imienne w gov.pl, twarda spacja i CRLF (wcześniej wyłączały część reguł).
- 5 rund kontroli naprawy. Wyjątki odsłaniające (trzeźwość grupy, kolumna Uwagi, zdanie-reguła,
  podmiot ilościowy, poszerzone znaczniki wizyty) za każdym razem dawały nowy wyciek, więc wróciły do
  stanu sprzed sesji. Lista: `docs/KOMPROMISY-AUDYT-2026-12-08.md` (Backlog 24). Ostatnia kontrola:
  0 regresji wycieku wobec HEAD po poprawce rubryk („Imię  Pola”), 2 drobne nadmaskowania opisane.
- Kontrola (sam): rdzeń 1225 testów zielonych, web 347, typecheck, build 2,87 MB, bramka benchmarku,
  lint 15 ostrzeżeń jak dotąd. Ewaluacja robocza i odłożona bez zmian (s5 79,4% / 67,4%).
- Backlog 11 (niestabilny e2e) zamknięty: wyścig w Chromium przy zapisie localStorage w trakcie
  wczytywania strony; test zapisuje po wczytaniu.
- Backlog 23 (format Biome): rozjazd to ok. 140 plików, odłożone do osobnego commita po scaleniu.
