# HANDOFF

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
