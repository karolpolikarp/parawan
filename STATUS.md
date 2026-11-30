# Status 2026-11-29 (przegląd po przerwie)

**Stan w jednym zdaniu:** produkcja v0.49.0 działa, CI na `main` zielone, lokalnie wszystko
zielone; od wczoraj nic nowego, zostało sprzątanie gałęzi i kroki właściciela (npm, iPhone).

## Co się działo
- 22–28.11: szybszy start (v0.48.1, v0.48.2), landing „Sosna o poranku” (v0.49.0, 27.11),
  28.11 przegląd, PR #30 Dependabota, odporny pomiar czasu w testach (PR #38), kotwica startu
  v0.49.0 (PR #39), handoff (PR #40). Gałąź „tarnowski” porzucona decyzją właściciela.
- Ostatnia sesja zakończona `/zamknij`, bez urwanych próśb.
- Niezacommitowane: nic. Stash: pusty. `[Unreleased]` w CHANGELOG pusty. Otwartych PR: 0.

## Produkcja
| cel | stan | co konkretnie | od kiedy |
|---|---|---|---|
| parawan.karolwilczynski.com | działa | 200, 0,41 s | — |
| /log/ | działa | 200, 0,36 s | — |
| /pobierz/Parawan.html | działa | 200, SHA-256 `94b7e589…` = Release v0.49.0 | 27.11 |
| GitHub Release v0.49.0 | działa | Parawan.html pobrany 10× (wczoraj 2×) | 27.11 |
| npm `anonimizator`, `parawan` | uwaga | w npm 0.29.13, w repo 0.31.1 | od 0.29.14 |
| CI `main` | działa | 10 ostatnich przebiegów zielonych, pomiar czasu procesora przeszedł 5× | 28.11 |

Pi, Vercel, baza: projekt ich nie ma. Alerty Dependabota wyłączone w repo (API 403).

## Zużycie
- Claude, ten projekt, 7 dni: wejście 2,2 mln, cache 85,7 mln, wyjście 319 tys. (Opus 5.5).
  Najwięcej 23.11 (149 tys. wyjścia). Limit sesji i tygodnia: tylko `/usage`.
- Darmowe plany: GitHub Pages i Actions, daleko od limitu. Brak płatnych API.

## Kontrola kodu
- Build rdzenia: OK. Rdzeń: 978 testów zielonych (1 pominięty, jak dotąd). Typecheck web: czysto.
  Web: 347 zielonych. Bramka benchmarku: brak regresji (recall 98,8%, precyzja 99,9%).
  Lint: 0 błędów, 15 ostrzeżeń, 8 informacji (jak przy włączonym zestawie reguł).
- TODO/FIXME/HACK poza testami: 0.
- Zmiany z 30 dni: bez sekretów i ryzykownych miejsc (bez nowych zmian od wczoraj).

## Do naprawy i zrobienia
Awarie: brak.

Ryzyka:
- #15 Pomiar czasu w testach: obserwować job `test` na kolejnych PR. Dotąd 5 zielonych przebiegów
  z nowym pomiarem. Wraca gdy: test czasu padnie (zapisać stosunek, test, czas).

Rozgrzebane:
- #14 Sprzątanie zdalnych gałęzi: 16 scalonych (0 commitów poza `main`) plus 2 gałęzie
  Dependabota po zamkniętych PR #16 i #24 i porzucona `fix/tarnowski-przymiotnik` (8 commitów,
  porzucona decyzją). Lokalnie też `fix/tarnowski-przymiotnik`. Co to da: czytelna lista gałęzi.
  Waga: niska. Usunięcie zdalnej gałęzi jest nieodwracalne bez kopii, więc tylko na „tak”.
- #4 npm 0.31.1 (wymaga logowania autora z 2FA).

Reszta: #2 i #5 część „Właściciel”, #6–12 bez zmian (lista w `CLAUDE.md`).

## Wymaga Ciebie
1. Twój PC: `npm login`, potem `npm publish -w anonimizator` i `npm publish -w parawan`.
   Sprawdzenie: `npm view anonimizator version` daje 0.31.1.
2. Telefon: obejrzeć https://parawan.karolwilczynski.com (najlepiej iPhone/Safari).

## Rekomendacja
#14 sprzątanie gałęzi (szybkie, zamyka wczorajszy dzień), potem #8 czwarta seria pism pod
zdrowie, bo tam reguły najsłabiej przenoszą się na pisma odłożone, a to największy zysk
skuteczności dla urzędników.
