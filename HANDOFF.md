# HANDOFF

## Plan sesji 2026-12-14, czwarta (/dalej, limit 8; bez słowa na scalenie)

Gałąź `auto/2026-12-14-roadmap` od PR #55 (worktree `E:\parawan-sprint\09-scalanie`).
1. ROADMAP poz. 4, 9, 18 oznaczone jako zrobione w v0.52.0. Gotowe: commit.
2. 15 ostrzeżeń lintera usunięte bez zmiany zachowania. Gotowe: `npm run lint` bez ostrzeżeń
   z tej listy, testy rdzenia i golden bez zmian.
3. ROADMAP 19: dwa linki do szablonów zgłoszeń w karcie „Ograniczenia”. Gotowe: test, build,
   zrzuty mobile i desktop.
4. ROADMAP 17: jeden katalog fontów dla aplikacji i strony. Gotowe: build obu, strażnik składu
   i e2e zielone, plik bajtowo równy co do fontów.

## Co zrobiono (czwarta sesja 2026-12-14)

PR https://github.com/karolpolikarp/parawan/pull/56 (draft, baza: gałąź #55).
1. ROADMAP poz. 4, 9, 18 oznaczone jako zrobione w v0.52.0.
2. 11 ostrzeżeń lintera bez zmiany zachowania. Zostały 4 (`noUselessEscapeInString`), bo to
   prawdziwe błędy: `health.ts` `RE_OBL_NAME`/`RE_OBL_PREV` (`\d` i `\.` w zwykłym napisie znaczą
   „d” i dowolny znak) i dwa testy w `index.test.ts`, które nie zawierają ukośnika. Backlog 31.
3. ROADMAP 19: linki do szablonów zgłoszeń w karcie „Ograniczenia”, podkreślone po teście axe;
   e2e 194/0, zrzuty 390 i 1440 px.
4. ROADMAP 17 (wspólne fonty): NIE ZACZĘTE, odłożone na następną sesję (zmiana buildu obu aplikacji
   i strażnika składu, kontekst sesji na wyczerpaniu).

## Pytania do Karola (czwarta sesja)

6. Backlog 31: naprawić `\d`/`\.` w `health.ts` (zmienia wykrywanie danych o zdrowiu, wymaga
   kontroli korpusu i adwersarialnej) czy zostawić? Rekomendacja: naprawić jako osobne zadanie
   z audytem; testy w `index.test.ts` poprawić razem z nim.

## Następny krok (aktualny)

Bez słowa na scalenie: `/dalej 3 ROADMAP 17 wspólne fonty na gałęzi od auto/2026-12-14-roadmap;
Backlog 31 tylko testy index.test.ts z prawdziwym ukośnikiem`. Po scaleniu #55 i #56 i tagu:
`/dalej sprawdzenie wydania v0.52.0, kalibracja kotwicy czasu startu, sprzątanie worktree`.

## Plan sesji 2026-12-14, trzecia (/dalej, limit 3; bez słowa na scalenie)

1. Przygotowanie wydania v0.52.0 na gałęzi PR #55 według `docs/WYDANIE.md`: wersje (aplikacja,
   landing 0.52.0; rdzeń i `parawan` 0.34.0), lock, benchmark i liczby w dokumentach, CHANGELOG,
   ROADMAP. Gotowe: commit w #55, pełna bramka i e2e zielone, CI zielone. Bez tagu i bez scalania.
2. Porządki z listy etapu scalania: CLAUDE.md (Backlog 4, 15, 23, 25, „Komendy”, opis CI),
   komentarze o „jobie CI na Node 20”. Gotowe: commit w #55, testy zielone.
3. HANDOFF i STATUS. Gotowe: zapisane i wypchnięte.

## Co zrobiono (trzecia sesja 2026-12-14)

1. Wydanie v0.52.0 przygotowane na gałęzi PR #55 (https://github.com/karolpolikarp/parawan/pull/55):
   wersje, lock, CHANGELOG `## v0.52.0 — 2026-12-14`, benchmark, ROADMAP. Pełna bramka z
   `docs/WYDANIE.md` zielona, e2e 194/0. Plan npm: obie paczki 0.34.0 „publikuj”.
2. CLAUDE.md po sprincie (Backlog 4, 15, 23, 25, opis CI) i komentarze o Node w 3 skryptach, w #55.
3. Ten plik i STATUS.md.

## Pytania do Karola (trzecia sesja)

5. `engines` w paczkach: `>=18` zostaje (CI sprawdza CLI na Node 18) czy `>=20` (Node 18 bez wsparcia
   od 30.04.2025)? Rekomendacja: zostawić `>=18`, dopóki job `cli-node18` jest zielony; zmiana to
   łamanie dla użytkowników Node 18.

## Do zrobienia przez Karola (kolejno, wydanie v0.52.0)

1. Słowo na scalenie PR #55 (zamyka #45–#54).
2. npmjs.com, najwyżej 2 dni przed tagiem: zaufany wydawca dla `anonimizator` i `parawan`
   (`docs/WYDANIE.md`, „Właściciel: zaufany wydawca npm”).
3. Po scaleniu (Twój PC): `gh workflow run release.yml --ref main -f dry_run=true`, potem
   `git tag -a v0.52.0 -m "Parawan 0.52.0"` i `git push origin v0.52.0` (data w CHANGELOG, jeśli inna).
   Sprawdzenie: `npm view anonimizator version` = 0.34.0, Release v0.52.0 jako Latest.

## Następny krok (aktualny)

Po scaleniu #55 i tagu: `/dalej sprawdzenie wydania v0.52.0 (Release, kopia na domenie, npm),
kalibracja kotwicy czasu startu, sprzątanie worktree (Backlog 29)`. Bez scalenia nic do zrobienia
autonomicznie poza opcją (b) z pytania 3, jeśli zostanie wybrana.

## Plan sesji 2026-12-14, druga (/dalej, limit 3; bez słowa na scalenie)

1. Luka „Wezwano Marka SIKORĘ” (imię-rzeczownik w bierniku, nazwisko z obocznością) na gałęzi od
   `auto/2026-12-14-styk-inicjal-odmiana`. Gotowe: test z tym zdaniem i „Marka K. SIKORĘ” zielony,
   korpus bez nowych różnic, commit w PR #53, albo zaparkowane z przyczyną.
2. Próbne scalenie całego sprintu z commitem etapu scalania na `auto/2026-12-14-etap-scalania`
   (bez scalania do `main`). Gotowe: draft PR, pełne testy, build, bramka zielone.
3. STATUS.md zgodny z gitem (nagłówek mówi jeszcze o zadaniu 6 „tylko lokalnie”). Gotowe: poprawione.

## Co zrobiono (druga sesja 2026-12-14)

1. „Wezwano Marka SIKORĘ”: ZAPARKOWANE. Poprawka (homograf nazwiska przy imieniu-wyrazie w odmianie
   zgodnej z imieniem, w środku zdania) zakrywała „Wezwano Marka SIKORĘ”, ale łamała dwa istniejące
   testy z kryteriów sprintu: K5 zadania 2 („Wniosek Marka SIKORY/WILKA rozpatrzono” jawne) i P6
   zadania 1 („Wniosek Marka K. WILKA” jawne). Testów nie ruszałem, zmianę cofnąłem (pytanie 3).
2. Próbne scalenie całego sprintu z commitem etapu scalania: PR
   https://github.com/karolpolikarp/parawan/pull/55 (draft). Weryfikacja zielona, korpus i bilans
   wobec v0.51.0: 0 zmian. Worktree `E:\parawan-sprint\09-scalanie`.
3. STATUS.md zgodny z gitem (nagłówek mówił o zadaniu 6 „tylko lokalnie”).

## Pytania do Karola (druga sesja)

3. „Wezwano Marka SIKORĘ” jawne. Plan sprintu (K5) świadomie każe zostawić imię-wyraz pospolity
   („Marka”, „Róży”) z homografem nazwiska („SIKORY”, „WILKA”) jawne. Opcje: (a) zostawić (precyzja,
   „Marka” bywa marką); (b) zakrywać przy biernik/celownik po czasowniku osobowym („Wezwano”,
   „Przesłuchano”), dopełniacz po rzeczowniku („Wniosek Marka SIKORY”) dalej jawny. Rekomendacja: (b)
   jako osobne zadanie z audytem, bo biernik po czasowniku wezwania to prawie zawsze osoba.
4. Scalenie: zamiast 10 PR osobno można scalić sam #55 (zawiera wszystkie i commit etapu scalania).
   Rekomendacja: tak, potem wydanie v0.52.0 według listy „Zostaje na wydanie” w opisie #55.

## Następny krok (aktualny)

Po słowie na scalenie: `/dalej wydanie v0.52.0 po scaleniu PR #55 (wersje, benchmark, ROADMAP,
CLAUDE.md, komentarze Node 20, engines) według opisu #55 i docs/WYDANIE.md`. Bez słowa:
`/dalej 1 opcja (b) z pytania 3 w HANDOFF.md` (tylko gdy Karol ją wybierze).

## Plan sesji 2026-12-14 (/dalej, limit 3)

1. Zadanie 6 sprintu (Backlog 27): komenda weryfikacji z `docs/SPRINT.md`, kontrola korpusu wobec
   `main`, własna runda sond adwersarialnych, push gałęzi i draft PR.
   Gotowe: PR z zielonym CI i wynikami weryfikacji w opisie albo zaparkowane z opisem przyczyny.
2. Luka na styku zadań 1 i 2 (Backlog 28): diagnoza na próbnym scaleniu i poprawka na gałęzi
   od scalenia 01+02. Gotowe: test „Przyznano Annie M. SIKORZE” → jedna maska, korpus bez nowych
   różnic, gałąź wypchnięta jako draft PR do `sprint/02-…`, albo zaparkowane z opisem.
3. Dokumentacja przeglądu (`STATUS.md`, `CLAUDE.md`, ten plik) na `auto/2026-12-14-powrot`,
   draft PR. Gotowe: PR otwarty.

## Co zrobiono (2026-12-14)

1. Zadanie 6 sprintu: weryfikacja z planu zielona (testy rdzenia 2077, golden i tablica literałów
   bez zmian, bramka, lint, tylko 2 pliki w zakresie), korpus 0 różnic wobec `main`. Runda 4 była
   już w commicie `54de6af`; jej sondy po commicie: 0 regresji. PR
   https://github.com/karolpolikarp/parawan/pull/52 (draft, CI zielone).
2. Styk zadań 1 i 2: `RE_MIXED_OBLIQUE_CAPS` w `person-caps-ocr.ts` przyjmuje inicjał drugiego imienia
   w parze z imieniem w przypadku zależnym. Nowy test `osoby-styk-inicjal.test.ts`. Korpus wobec
   scalenia 1–5: 0 różnic. PR https://github.com/karolpolikarp/parawan/pull/53 (draft, zależy od #47
   i #48, worktree `E:\parawan-sprint\08-styk`).
3. Dokumentacja przeglądu: ta gałąź (`auto/2026-12-14-powrot`), STATUS.md, Backlog 26–30.

## Pytania do Karola

1. Scalenie sprintu. Opcje: (a) „scalaj”: kolejność z `docs/SPRINT.md` (#45, #49, #50, #47, #48,
   potem #53, #46, #52, #51) i commit etapu scalania; (b) poczekać. Rekomendacja: (a), trzy PR
   zamykają wycieki danych, a npm stoi 4 wersje w tyle.
2. Zdanie zbiorcze z osobą obok („W poradni Pana X udzielono świadczeń z powodu depresji
   w 300 przypadkach”) jest zakrywane (w `main` tak samo przy „zasiłki”, „porad”). Opcje: (a) zostawić
   (bezpieczna strona); (b) odsłaniać przy pozytywnym znaku statystyki (liczba przypadków, nagłówek
   sprawozdania). Rekomendacja: (a) teraz, (b) jako osobne zadanie z audytem.

## Do zrobienia przez Karola

1. Słowo na scalenie (pytanie 1). Scalanie PR i push na `main` są poza zakresem pracy autonomicznej.
2. Po scaleniu #50, najwyżej 2 dni przed tagiem: zaufany wydawca na npmjs.com dla `anonimizator`
   i `parawan` (kroki w `docs/WYDANIE.md` z PR #50).

## Następny krok

`/dalej etap scalania sprintu według docs/SPRINT.md` (po słowie właściciela na scalenie), albo bez
niego: `/dalej 1 luka „Wezwano Marka SIKORĘ” (imię-rzeczownik w bierniku z obocznością) na gałęzi od sprint/02`.
