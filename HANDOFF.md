# HANDOFF (2026-12-22)

Komenda na start: „sprawdź handoff i realizuj pracę”. Stan i priorytety: `STATUS.md`, backlog:
`CLAUDE.md`. Wcześniejsze wpisy sesji: `git log -p HANDOFF.md`.

## Co zrobione

- v0.52.0 wydane (PR #58, tag, Release i kopia na domenie zgodne). Publikacja npm odłożona (Backlog 4).
- PR #59 Dependabota naprawiony i scalony do `main` (a381266): nowy Vite psuł skrót skryptu w CSP
  i aplikacja się nie uruchamiała. Strona wdrożona, demo działa (Chromium, szeroki i wąski ekran). Backlog 37.
- Gałąź `chore/porzadki-2026-12-19` ma poprawkę tylko lokalnie. Całość jest w `main`, nie trzeba jej wypychać.

## Co dalej

1. **Start tutaj: wolniejszy start, Backlog 38.** Gotowe, gdy: wiadomo, która wersja po v0.49.0 spowolniła
   „gotowe”, przyczyna jest naprawiona, a job `start` na `main` jest zielony bez zmiany kotwicy i progu.
2. **Choroba przy osobie, Backlog 31.** Zrobione 2026-12-22, dołączone do v0.52.0.
3. **Pozostałe klasy z przeglądu, Backlog 32.** Każda pozycja to osobny commit z testem, który pada na
   starym kodzie. Gotowe, gdy: testy, E2E i bramka zielone, a zwykłe pisma dają ten sam wynik.
4. **Porządki po wydaniu, Backlog 14, 29, 30.** Lista PR, gałęzi i worktree z dowodem, że nic nie ginie;
   zamykanie i usuwanie za zgodą właściciela.
5. **Zabezpieczenia, Backlog 23, 33, 34.**

## Decyzje i pułapki

- Decyzje właściciela z 2026-12-19: przegląd 2026-12-18 wchodzi do v0.52.0, opisy luk zostają tylko
  lokalnie, ich naprawa idzie do v0.52.1 (wyjątek od 2026-12-22: Backlog 31 w v0.52.0), zbędna maska przy „ilu mieszkańcom przyznano świadczenie…”
  zostaje jako znane ograniczenie, changelog zachowuje własny format.
- Gałęzi `audyt/2026-12-18` nie wypychać: opisuje niezałatane luki, a repozytorium jest publiczne. Jest
  tylko na komputerze z Windows, więc punktów 2 i 3 nie da się zrobić na innym bez przeniesienia raportów.
- `node scripts/benchmark/run.mjs --check` nadpisuje `docs/BENCHMARK.md` i `scripts/benchmark/results.json`.
- Testy pod pełnym obciążeniem procesora padają na limicie 5 s. Wtedy uruchamiać je w częściach.

## Do zrobienia przez właściciela

1. npmjs.com, gdy wróci dostęp do konta (kroki w Backlog 4): zaufany wydawca dla `anonimizator` i `parawan`
   (`docs/WYDANIE.md`, „Właściciel: zaufany wydawca npm”, zaznaczone „npm publish”).
2. Mac lub inny komputer, katalog repozytorium: `git status` i
   `git log --branches --not --remotes --oneline`. Pusty drugi wynik znaczy, że nic tam nie czeka.

## Otwarte pytania

1. „Marka” i „Róży” przy nazwisku, które jest też zwykłym wyrazem (Backlog 25): zostaje jawne według
   kryterium K5 sprintu. Zakrywać po czasowniku wezwania? Rekomendacja: tak, jako osobne zadanie z audytem.
2. `engines` w paczkach: `>=18` czy `>=20`? Rekomendacja: zostawić `>=18`, dopóki CI sprawdza Node 18.
