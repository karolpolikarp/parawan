# HANDOFF (2026-12-19)

Komenda na start: „sprawdź handoff i realizuj pracę”. Stan i priorytety: `STATUS.md`, backlog:
`CLAUDE.md`. Wcześniejsze wpisy sesji: `git log -p HANDOFF.md`.

## Co zrobione

Audyt repozytorium i porządki na gałęzi `chore/porzadki-2026-12-19` (wypchnięta, bez PR). Jest w niej
całe v0.52.0: PR #55 i #56, notatki z #54, kod i testy z przeglądu 2026-12-18, szybszy wykaz
z powtarzającym się „Jan K.”. Lokalnie (Node 24, Windows) zielone: rdzeń 2466, aplikacja 356, skrypty
100, E2E 206 (10 pominiętych, m.in. bez starego Chromium i LibreOffice), build, typy, bramka. Gałąź nie była na CI:
CI działa tylko dla PR i `main`.

## Co dalej

1. **Start tutaj: wydanie v0.52.0** według `docs/WYDANIE.md`.
   - PR z gałęzi do `main` (za zgodą właściciela), zielone CI, próba `release.yml`.
   - `CHANGELOG.md`: `[Unreleased]` zmienia się w `## v0.52.0 — <data tagu>`, dochodzi odnośnik
     porównania. `ROADMAP.md`: wersja bazowa i „gotowe, wyjdzie z v0.52.0” na wydane.
   - Scalenie i tag tego samego dnia, oba za zgodą właściciela: samo scalenie wdraża stronę z numerem
     v0.52.0, a do pobrania zostaje v0.51.0.
   - Gotowe, gdy: Release v0.52.0 jest Latest, plik na domenie ma tę samą sumę SHA-256, a w npm
     `anonimizator` i `parawan` mają 0.34.0.
2. **Choroba przy osobie, Backlog 31.** Osobna gałąź od `main` po wydaniu. Wariant naprawy i zdania testowe:
   `git show audyt/2026-12-18:docs/audyt/jakosc-kodu.md` (KOD-01, KOD-91). Gotowe, gdy: testy i bramka
   zielone, każda różnica z bilansu wobec v0.52.0 wyjaśniona, kontrola adwersarialna bez nowych wycieków.
3. **Pozostałe klasy z przeglądu, Backlog 32.** Każda pozycja to osobny commit z testem, który pada na
   starym kodzie. Gotowe, gdy: testy, E2E i bramka zielone, a zwykłe pisma dają ten sam wynik.
4. **Porządki po wydaniu, Backlog 14, 29, 30.** Lista PR, gałęzi i worktree z dowodem, że nic nie ginie;
   zamykanie i usuwanie za zgodą właściciela.
5. **Zabezpieczenia, Backlog 23, 33, 34.**

## Decyzje i pułapki

- Decyzje właściciela z 2026-12-19: przegląd 2026-12-18 wchodzi do v0.52.0, opisy luk zostają tylko
  lokalnie, ich naprawa idzie do v0.52.1, zbędna maska przy „ilu mieszkańcom przyznano świadczenie…”
  zostaje jako znane ograniczenie, changelog zachowuje własny format.
- Gałęzi `audyt/2026-12-18` nie wypychać: opisuje niezałatane luki, a repozytorium jest publiczne. Jest
  tylko na komputerze z Windows, więc punktów 2 i 3 nie da się zrobić na innym bez przeniesienia raportów.
- `node scripts/benchmark/run.mjs --check` nadpisuje `docs/BENCHMARK.md` i `scripts/benchmark/results.json`.
- Testy pod pełnym obciążeniem procesora padają na limicie 5 s. Wtedy uruchamiać je w częściach.

## Do zrobienia przez właściciela

1. npmjs.com, najwyżej 2 dni przed tagiem: zaufany wydawca dla `anonimizator` i `parawan`
   (`docs/WYDANIE.md`, „Właściciel: zaufany wydawca npm”, zaznaczone „npm publish”).
2. Mac lub inny komputer, katalog repozytorium: `git status` i
   `git log --branches --not --remotes --oneline`. Pusty drugi wynik znaczy, że nic tam nie czeka.

## Otwarte pytania

1. „Marka” i „Róży” przy nazwisku, które jest też zwykłym wyrazem (Backlog 25): zostaje jawne według
   kryterium K5 sprintu. Zakrywać po czasowniku wezwania? Rekomendacja: tak, jako osobne zadanie z audytem.
2. `engines` w paczkach: `>=18` czy `>=20`? Rekomendacja: zostawić `>=18`, dopóki CI sprawdza Node 18.
