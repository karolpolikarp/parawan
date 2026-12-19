# HANDOFF (2026-12-19)

Stan i lista zadań: `STATUS.md`. Wcześniejsze wpisy sesji: `git log -p HANDOFF.md`.

## Następny krok

Wydanie v0.52.0 z gałęzi `chore/porzadki-2026-12-19` według `docs/WYDANIE.md`:

1. Push gałęzi i PR do `main`, zielone CI (gałąź nie była jeszcze na CI).
2. Właściciel: zaufany wydawca na npmjs.com dla `anonimizator` i `parawan`, najwyżej 2 dni przed tagiem.
3. W `CHANGELOG.md` `[Unreleased]` zmienia się w `## v0.52.0 — <data tagu>`, dochodzi odnośnik
   porównania, w `ROADMAP.md` wersja bazowa i „gotowe, wyjdzie z v0.52.0” na wydane.
4. Scalenie i tag tego samego dnia: samo scalenie wdraża stronę z numerem v0.52.0.

## Otwarte pytania do właściciela

1. „Marka” i „Róży” przy nazwisku, które jest też zwykłym wyrazem (Backlog 25): zostaje jawne według
   kryterium K5 sprintu. Zakrywać po czasowniku wezwania? Rekomendacja: tak, jako osobne zadanie z audytem.
2. `engines` w paczkach: `>=18` czy `>=20`? Rekomendacja: zostawić `>=18`, dopóki CI sprawdza Node 18.
