# Status 2026-12-14 (przegląd po przerwie)

**Stan w jednym zdaniu:** produkcja v0.51.0 działa i plik na domenie jest bajt w bajt plikiem
z wydania. Wszystkie zadania sprintu są w PR z weryfikacją, a próbne scalenie całości (PR #55)
jest zielone razem z przygotowanym wydaniem v0.52.0. Scalenie i tag czekają na właściciela.

## Co się działo
- 10.12: plan sprintu (`docs/SPRINT.md`) i etap 0: handoff i PR #44 scalone, formatowanie Biome.
- 11.12: 6 zadań w osobnych worktree (`E:\parawan-sprint\NN-*`). Kontrola adwersarialna,
  poprawki i PR #45–#50 (zadania 5, 1, 2, 3, 4) oraz #46 (adres po „zam.” w czasie liniowym,
  spoza planu). CI wszystkich PR zielone. Próbne scalenie 1–5 i #46 (`E:\parawan-sprint\_integracja`):
  1394 testy zielone, golden bez zmian, bramka przechodzi, korpus 0 różnic wobec `main`.
- Sesja 11.12 urwała się w trakcie rundy 4 kontroli zadania 6 (stan z rana 14.12; od popołudnia
  zadanie 6 jest w PR #52, a runda 4 okazała się już w ostatnim commicie).
- Od 11.12 przerwa (3 dni). `main` czyste, równe `origin`, stash pusty, `[Unreleased]` pusty.

## Produkcja
| cel | stan | co konkretnie | od kiedy |
|---|---|---|---|
| parawan.karolwilczynski.com | działa | 200, 0,28 s, strona pokazuje v0.51.0 | 9.12 |
| /log/ | działa | 200, 0,32 s | — |
| /pobierz/Parawan.html | działa | 200, SHA-256 `c5986528…` = Release v0.51.0 | 9.12 |
| GitHub Release v0.51.0 | działa | Latest | 9.12 |
| CI | działa | ostatnie 10 przebiegów zielone (PR sprintu, Dependabot) | — |
| npm `anonimizator`, `parawan` | uwaga | w npm 0.29.13, w repo 0.33.0 (Backlog 4, rozwiązanie w PR #50) | od 0.29.14 |

Alerty Dependabota: wyłączone w repo (API 403).

## Zużycie
- Claude, 7 dni (lokalne transkrypty, tylko ten projekt): wyjście 467k, wejście 2,8M, cache 85M.
  Najwięcej 10.12 (206k wyjścia) i 11.12 (123k). Modele: Opus 5.5 261k, Fable 5.2 206k wyjścia.
  Bieżący limit sesji i tygodnia pokazuje tylko `/usage`.
- Darmowe plany i płatne API: brak (GitHub Pages, Releases, wszystko lokalnie).

## Kontrola kodu (`main`, Node 24, Windows)
- Build rdzenia OK; testy rdzenia 1252 zielone, 1 pominięty (znany `test.skip`, ulica z patronem).
- Typecheck web OK; testy web 347 zielone.
- Bramka benchmarku: brak regresji.
- Od 10.12 w `main` tylko dokumentacja i formatowanie, kod bez zmian. TODO/FIXME: 0.

## Sesja /dalej 2026-12-14
- Zadanie 6: zweryfikowane, PR #52 (draft, CI zielone). Runda 4 kontroli była już w ostatnim
  commicie; jej sondy po commicie 0 regresji wobec `main`.
- Styk zadań 1 i 2 (#28): poprawka w PR #53 (draft, zależy od #47 i #48), korpus 0 różnic.
- Zostało: etap scalania (słowo właściciela), „Wezwano Marka SIKORĘ” (luka zadania 2).
- Ryzyko: #53 sprawdzony sondami ręcznymi, bez wieloagentowej kontroli adwersarialnej.

## Sesja /dalej 2026-12-14, druga
- Próbne scalenie całego sprintu (10 PR, bez konfliktów) z commitem etapu scalania: PR #55 (draft).
  Testy rdzenia 2228 i web 347 zielone, build, bramka, lint, korpus i bilans wobec v0.51.0: 0 zmian.
- Zaparkowane: „Wezwano Marka SIKORĘ”. Poprawka działała, ale przeczy kryterium K5 zadania 2
  („Wniosek Marka SIKORY rozpatrzono” ma zostać jawne, imię-wyraz tylko przy nazwisku ze słownika).
  Cofnięta, decyzja w HANDOFF.md.
- CI #53 padło 2× na znanym teście czasu (Backlog 15), niezwiązanym ze zmianą; w #55 test jest już
  w wersji stabilnej z #45.

## Sesja /dalej 2026-12-14, trzecia
- Wydanie v0.52.0 przygotowane w PR #55 (wersje, CHANGELOG, benchmark, ROADMAP, CLAUDE.md), pełna
  bramka i e2e zielone, CI #55 zielone przed tymi commitami. Bez tagu i bez scalania.
- Zostało: słowo na scalenie, zaufany wydawca npm, tag (kroki w HANDOFF.md).

## Sesja /dalej 2026-12-14, czwarta
- PR #56 (draft, od #55): ROADMAP, 11 ostrzeżeń lintera, linki zgłoszeń w karcie „Ograniczenia”.
  Testy rdzenia 2228, web 348, e2e 194/0.
- Znalezione: martwe ukośniki w `health.ts` i dwóch testach (Backlog 31), zachowanie bez zmian.
- Odłożone: wspólne fonty (ROADMAP 17).

## Do naprawy i zrobienia
Awarie: brak.

Rozgrzebane:
- #27 Zadanie 6 sprintu: PR #52 (zrobione 2026-12-14, czeka na scalenie).
- #26 Etap scalania sprintu · wydanie z 6 poprawkami i publikacją npm z CI · scalić #45, #49, #50,
  #47, #48, #46, potem 6, commit scalania (lista w `docs/SPRINT.md`) · waga wysoka · na słowo właściciela.
- #28 Luka na styku zadań 1 i 2: PR #53 (zrobione 2026-12-14, czeka na #47 i #48).
- #30 PR #51 Dependabota (2 aktualizacje npm), CI zielone · waga niska · przy scalaniu.

Ryzyka i porządek:
- #29 Sprzątanie worktree · 9 worktree (`E:\parawan-sprint\*`, 2 stare w katalogu tymczasowym
  sesji) · po scaleniu `git worktree remove` · waga niska.
- #14 Zdalne gałęzie Dependabota po zamkniętych PR i `fix/tarnowski-przymiotnik`.

## Wymaga Ciebie
1. Decyzja: „scalaj” uruchamia etap scalania według `docs/SPRINT.md` (Twój PC, nic do wpisywania).
2. Po scaleniu zadania 4, najwyżej 2 dni przed tagiem: zaufany wydawca na npmjs.com dla obu paczek
   (kroki trafią do `docs/WYDANIE.md` z PR #50). Sprawdzenie: `npm view anonimizator version`.

## Rekomendacja
Najpierw dokończyć zadanie 6 (jedna runda kontroli na gałęzi, push, PR), potem etap scalania
w kolejności z planu i wydanie v0.52.0: trzy poprawki zamykają wycieki, a npm stoi 4 wersje w tyle.
