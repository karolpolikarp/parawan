# HANDOFF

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
