# Status 2026-11-28 (przegląd po przerwie)

**Stan w jednym zdaniu:** strona i plik do pobrania działają (v0.49.0, suma zgodna z Release),
lokalnie wszystko zielone; jedyna czerwień to test czasu G7 na CI w PR #30 Dependabota.

## Co się działo
- 01–27.11: 197 commitów. Serie 2 i 3 pism (v0.48.0), szybszy start (v0.48.1, v0.48.2), odporne
  testy czasu (PR #34), nowy landing „Sosna o poranku” i paleta „u” (v0.49.0, 27.11).
- Ostatnia sesja (27.11) zakończona `/zamknij`, bez urwanych próśb. Pytanie „co się pobiera”
  rozwiązane: `/pobierz/Parawan.html` daje aplikację (2,6 MB, SHA-256 `94b7e589…` = Release).
- Rozgrzebane: gałąź `fix/tarnowski-przymiotnik` (3 commity z 14.11, 113 commitów za `main`, bez PR),
  PR #30 Dependabota otwarty.
- Niezacommitowane: nic. Stash: pusty. `[Unreleased]` w CHANGELOG pusty.

## Produkcja
| cel | stan | co konkretnie | od kiedy |
|---|---|---|---|
| parawan.karolwilczynski.com | działa | 200, 0,35 s | — |
| /log/ | działa | 200, 0,34 s | — |
| /pobierz/Parawan.html | działa | 200, suma = Release v0.49.0 | 27.11 |
| GitHub Release v0.49.0 | działa | 4 pliki, Parawan.html pobrany 2× | 27.11 |
| npm `anonimizator`, `parawan` | uwaga | w npm 0.29.13, w repo 0.31.1 | od 0.29.14 |
| CI `main` | działa | ostatni przebieg zielony (27.11) | — |
| CI PR #30 | uwaga | G7 „inline”: stosunek 6,29 przy progu 6, test 4962 ms | 27.11 16:44 |

Pi, Vercel, baza: projekt ich nie ma. Alerty Dependabota wyłączone w repo (nie sprawdzone).

## Zużycie
- Claude, ten projekt, 7 dni: wejście 1,7 mln, cache 70,5 mln, wyjście 262 tys. (Opus 5.5).
  Dziś: 77 tys. wejścia. Limit sesji i tygodnia: tylko `/usage`.
- Darmowe plany: GitHub Pages i Actions, bez progów bliskich limitu. Brak płatnych API.

## Kontrola kodu
- Rdzeń: 978 testów zielonych (1 pominięty, jak dotąd). Typecheck web: czysto. Web: 347 zielonych.
  Bramka benchmarku: brak regresji (recall 98,8%, precyzja 99,9%).
- TODO/FIXME: zero prawdziwych. Trafienia to wzorzec „XX-XXX” kodu pocztowego i przykłady
  w testach.
- Zmiany z 30 dni: bez sekretów i ryzykownych miejsc.

## Do naprawy i zrobienia
Ryzyka:
- #15 Test czasu G7 padł na CI mimo dopomiarowania: 6,29 przy progu 6 w PR #30 (zmiana tylko
  narzędzi dev, rdzeń bez zmian). Test trwał 4962 ms, czyli budżet dopomiarowania 4 s skończył się
  po kilku rundach. Co to da: koniec fałszywych czerwonych PR. Zakres: `pomiar-czasu.ts` albo
  rozmiar wejścia G7. Waga: średnia. Wraca gdy: ponowiony przebieg PR #30 da wynik.
- #13 PR #30 Dependabota (biome, axe-core, playwright, vite): po zielonym CI sprawdzić reguły
  biome i scalić. Waga: niska.

Rozgrzebane:
- #3 „tarnowski”: gałąź 113 commitów za `main`, wymaga rebase lub przeniesienia na nową gałąź.
- #4 npm 0.31.1 (wymaga logowania autora z 2FA).

Reszta: #1 kotwica czasu startu v0.49.0, #2 i #5 część „Właściciel”, #6–12, #14 bez zmian
(lista w `CLAUDE.md`).

## Wymaga Ciebie
1. Twój PC: `npm login`, potem `npm publish -w anonimizator` i `npm publish -w parawan`.
   Sprawdzenie: `npm view anonimizator version` daje 0.31.1.
2. Telefon: obejrzeć https://parawan.karolwilczynski.com (najlepiej iPhone/Safari).

## Rekomendacja
Najpierw #15 (test G7), bo czerwone CI z przypadku blokuje #13 i każdy przyszły PR; potem #1
kotwica czasu startu v0.49.0 według handoffu.

## Realizacja (2026-11-28, po przeglądzie)
1. #15 Test czasu G7: przyczyna to przeciążenie planisty na CI, nie rdzeń (rdzeń liniowy).
   Poprawka pomiaru w PR #38 (czas procesora w dopomiarowaniu, progi bez zmian,
   `LIMIT_TESTU_CZASU` 30 → 60 s). Dwóch sceptyków: ok. Czeka na CI i decyzję o scaleniu.
2. #13 PR #30: CI po ponowieniu zielone, scalony, CI na `main` zielone. `$schema` biome na 2.6.9.
3. #3 „tarnowski”: gałąź scalona z `main` (merge, bez przepisywania historii), 3 rundy poprawek,
   wypchnięta bez PR. Jeden sceptyk dalej na „nie”: wyciek, gdy „Dąbrowa”, „Kotlina” albo „Ziemia”
   jest w piśmie nazwiskiem. Decyzja właściciela: gałąź porzucona, zostaje stan z `main`.
4. #1 Kotwica czasu startu v0.49.0: pary wobec v0.48.2, stosunki 0,99–1,00, wpis
   w `scripts/perf/kalibracja.json` (Playwright 1.65.1).
