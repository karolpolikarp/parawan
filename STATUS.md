# Status 2026-12-19 (audyt repozytorium)

**Stan w jednym zdaniu:** produkcja v0.51.0 działa, a v0.52.0 jest przygotowana w całości na jednej
gałęzi i czeka na PR, zielone CI, scalenie i tag.

Poprzednie przeglądy są w historii tego pliku (`git log -p STATUS.md`).

## Produkcja

| Cel | Stan na 2026-12-19 |
|---|---|
| parawan.karolwilczynski.com | 200, v0.51.0, ostatnie wdrożenie 2026-12-10 |
| `/pobierz/Parawan.html` | SHA-256 zgodny z plikiem z Release v0.51.0 |
| `/log/` | 200, pokazuje plan z `main`, czyli ze starym nagłówkiem wersji bazowej |
| npm `anonimizator`, `parawan` | 0.29.13, następna publikacja to 0.34.0 przy tagu v0.52.0 |

Projekt nie używa Raspberry Pi, Vercela ani bazy. Niewypchniętych zmian z innych komputerów stąd nie widać.

## Stan zmian

- **Wydane:** wszystko do v0.51.0 (2026-12-09).
- **W `main`, niewydane:** dokumentacja, formatowanie Biome i PR #44, bez zmian dla użytkownika.
- **Gotowe do wydania jako v0.52.0:** gałąź `chore/porzadki-2026-12-19` (wypchnięta, bez PR i CI). Zawiera PR #55 (a w nim
  #45–#50, #52, #53 i zmiany z zamkniętego #51), #56, notatki z #54, kod, testy i dokumentację
  z przeglądu 2026-12-18 oraz dwie poprawki z 2026-12-19: czas wykazu z powtarzającym się „Jan K.”
  (8000 wierszy ok. 0,3 s zamiast 4 s) i kontrolę typów testów.
- **Tylko lokalnie, celowo:** `docs/audyt/` na gałęzi `audyt/2026-12-18`. Raporty opisują niezałatane
  luki, a repozytorium jest publiczne. Nie wypychać przed naprawą.
- **Porzucone:** `fix/tarnowski-przymiotnik`, `upload-pages-artifact-5`, `npm-all-915f63f870`.

## Do zrobienia, według priorytetu

1. **Wydanie v0.52.0** (zamyka wycieki osób i choroby przy świadczeniu). Scalenie i tag tego samego dnia,
   kroki w `docs/WYDANIE.md`. Przed tagiem: zaufany wydawca na npmjs.com dla obu paczek.
2. **Klasy wycieków z przeglądu 2026-12-18**, pozycje 1–4 w `docs/audyt/STATUS.md` na lokalnej gałęzi
   `audyt/2026-12-18`. Każda osobno, z testami i kontrolą adwersarialną, najlepiej w v0.52.1.
3. **Po wydaniu:** zamknięcie PR zawartych w wydaniu, rebase PR #57 Dependabota, kotwica czasu startu,
   sprzątanie gałęzi i worktree (Backlog 14 i 29, po zgodzie właściciela).
4. **CI:** kontrola typów rdzenia (`npm run typecheck -w anonimizator`) i `biome format` (Backlog 23 i 33).
5. **Ochrona `main` i tagów `v*`**: dziś brak, a tag publikuje w npm bez zatwierdzenia (Backlog 34).
6. **Nadmaskowanie w zdaniu z liczbą osób i świadczeniem** (Backlog 27): przyjęte jako znane
   ograniczenie, `main` robi to samo przy słowie „zasiłek”.
7. **Wspólne fonty aplikacji i strony** (ROADMAP poz. 17) i REGON z długim wtrąceniem (poz. 7).

Pełny backlog ze stałymi numerami: `CLAUDE.md`. Plan wersji: `ROADMAP.md`.
