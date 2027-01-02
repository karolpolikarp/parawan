# CLAUDE.md — przewodnik po repozytorium anonimizator

Marka produktu: **Parawan** („Dane za parawanem"). Repo/pakiet npm/CLI dalej nazywają się
`anonimizator` (identyfikator techniczny — patrz pamięć `marka-parawan-i-fonty-lokalne`).
Lokalny anonimizator polskich danych osobowych (PII). **Wszystko działa lokalnie**, tekst nigdy nie
opuszcza komputera. Zasada nadrzędna: **precyzja > nadmaskowanie** (nadmaskowanie gorsze niż drobny
wyciek) — patrz pamięć `anonimizacja-precyzja-nad-nadmaskowaniem`.

## JEDEN produkt: samowystarczalny HTML (patrz pamięć `dwie-edycje-html-i-ai`)

To repo produkuje **jeden plik `Parawan.html`** — `file://`, zero instalacji, WYŁĄCZNIE
deterministyka (reguły + słowniki + sumy kontrolne). To jest fosa: przechodzi przez blokady
firmowe/urzędowe (dokument, nie program). Fonty marki są wbudowane lokalnie (woff2 → `data:`),
NIGDY zewnętrzny `<link>`. Warstwa AI (NER/LLM) mieszka w OSOBNYM repo-dodatku
**[anonimizator-ai](https://github.com/karolpolikarp/anonimizator-ai)** — nie dokładać jej tutaj.

## Struktura (monorepo, npm workspaces)

- `packages/core/` — pakiet npm `anonimizator`. **Jedyne źródło prawdy logiki**, ZERO zależności,
  działa w Node/Deno/Bun/przeglądarce. Moduły `src/`:
  - `redact.ts`: orkiestrator `redactPII()`, kolejność przebiegów i podstawianie własnych masek;
  - `passes/*.ts`: przebiegi według rodzaju danych (numeric, email, network, forms, address, city,
    person-*, finalize…);
  - `passes/input-normalize.ts`: normalizacja wejścia przed przebiegami (odstępy, końce wiersza, znaki
    niewidoczne, NFD) i przywracanie oryginalnych znaków poza maskami;
  - `guards/*.ts`: strażniki kontekstu wspólne dla kilku przebiegów;
  - `dict/*.ts` i `surnames.ts`: słowniki (imiona, miejscowości, pola formularzy, konta, nagłówki
    kolumn) oraz nazwiska z morfologią;
  - `regex-literals.ts`: napisy gwarancji wzorców (filtr wstępny przebiegu zdrowia); jego wyniki
    analizy są policzone w buildzie w `regex-literals-table.ts` (plik generowany: po zmianie wzorców
    w `passes/health.ts` uruchom `npm run gen:literals -w anonimizator` między dwoma buildami
    rdzenia; nieaktualną tablicę łapie `regex-literals-table.test.ts`);
  - `validators.ts`: sumy kontrolne; `charset.ts`, `person-patterns.ts`, `util.ts`: wspólne wzorce
    i narzędzia tekstowe; `struct-keys.ts`: klucze XML/JSON; `context.ts`: stan redakcji
    (`RedactCtx`) i sentinele PUA; `types.ts`: `PiiType`, `MASK`, `HUMAN_LABEL`, opcje;
  - `http.ts`, `breaker.ts`: wspólne wywołania HTTP, praca na znacznikach i wyłącznik awaryjny klientów NER/LLM;
  - `pomiar-czasu.ts`: tylko dla testów (rdzeń i web), poza dist: `bestTimes` (minimum z pomiarów
    na przemian krótki/długi; gdy nie mieści się w progu albo proces był zagłodzony, dopomiarowanie
    czasem procesora w blokach) i `fastestMs` dla testów czasu. Każdy nowy test z progiem czasu
    przez te funkcje, nie własny pomiar;
  - `index.ts`: tylko reeksporty publicznego API. Zbiór eksportów i graf importów (tylko w dół,
    bez cykli) pilnuje `struktura.test.ts`, a wynik `redactPII` zamraża `redact-golden.test.ts`.
    `struktura.test.ts` zamraża też eksporty podścieżek npm (`/ner`, `/ner-postprocess`, `/llm`)
    i kierunek warstw (wspólne ← dict ← guards ← passes ← redact ← index ← klienci AI),
    a `stan-modulow.test.ts` sprawdza, że wynik nie zależy od wcześniejszych wywołań w tym samym procesie.

  `src/ner-postprocess.ts` / `src/ner-client.ts` / `src/llm-client.ts` = eksporty
  npm (`anonimizator/ner-postprocess`, `/ner`, `/llm`) — SZEW, w który wpina się dodatek AI;
  zostają tu jako część biblioteki, single-HTML ich NIE importuje.
- `packages/parawan/` — pakiet npm `parawan`: nazwa marki dla `anonimizator`, BEZ własnego kodu
  (`export * from 'anonimizator'`, bin `parawan` uruchamia CLI rdzenia). Wersja i zależność
  zawsze = wersja rdzenia; pilnuje tego `packages/core/src/paczki-npm.test.ts`.
- `apps/web/` — pakiet `anonimizator-web`. UI budowane Vite `vite-plugin-singlefile` do JEDNEGO
  samowystarczalnego `index.html`. Bez warstwy AI (wycięta w v0.45.2 — patrz CHANGELOG).
- `apps/landing/` — pakiet `parawan-landing`: strona produktu (Vite, HTML z demo na źródłach rdzenia,
  podstrona `/log`). Bez własnych testów: treść sprawdzają `landing*.test.ts` w `apps/web/src/`.
  Strona główna ma pomiar odwiedzin (`src/pomiar-strony.ts`, `src/pomiar.js`), zasady niżej.
- `fonts/` — woff2 marki, jeden katalog dla aplikacji i strony (`url()` w obu `style.css`); Source Serif 4
  tylko na stronie, strażnik `scripts/e2e/sklad.test.mjs` pomija go po nazwie.
- `scripts/benchmark/` — deterministyczny benchmark precision/recall/F1 (`dataset.mjs` + `run.mjs`).
  Warstwy NER w run.mjs degradują się łagodnie (health-check → skip), gdy brak usług/modelu.

## Komendy

```bash
npm ci
npm run build -w anonimizator                     # rdzeń → dist (tsc)
npm run test  -w anonimizator                     # testy rdzenia (vitest)
npm run typecheck -w anonimizator                 # typy rdzenia razem z testami (jak CI)
npx tsc -p apps/web/tsconfig.json                 # typecheck web (jak CI)
npm run test  -w anonimizator-web                 # testy web
npm run build -w anonimizator-web                 # single-HTML → apps/web/dist/index.html
node scripts/benchmark/run.mjs --check            # BRAMKA regresji rdzenia (używana w CI); nadpisuje docs/BENCHMARK.md i scripts/benchmark/results.json, przy zmianie bez wpływu na detekcję przywrócić: git checkout -- docs/BENCHMARK.md scripts/benchmark/results.json
```

CI (`.github/workflows/ci.yml`): lint → format → build core → typy rdzenia → tsc web → test web → build web → pliki wydania
(z testem bilansu) → landing → bramka benchmarku (job `test`, Node 22); testy rdzenia w macierzy
Node 20 i 24, CLI na Node 18; e2e i czas startu osobno. `npm.yml`: publikacja npm przy tagu.
Bilans zakrywania między wersjami: `node scripts/bilans/bilans.mjs --od <tag> --do robocze`.
Release (`.github/workflows/release.yml`, tag `v*`): jeden artefakt — `Parawan.html` + `JAK-UZYC.txt`.

## Konwencje detekcji

- **Sumy kontrolne** (PESEL/NIP/REGON/IBAN/dowód) tną fałszywe trafienia. Ale przy **silnej etykiecie**
  („PESEL:", „NIP", „REGON", „konto/rachunek/IBAN") maskujemy MIMO złej sumy (numer bywa z literówką).
- **Kotwice kontekstowe** dla typów bez sumy (paszport, KRS, prawo jazdy, nr rejestracyjny, VIN, data ur.).
- **Kolejność przebiegów ma znaczenie** (zapisana w `redact.ts`): ochrona URL-i (sentinel + maskowanie parametrów wewnątrz)
  → e-mail → identyfikatory techniczne (token/MAC/IP/VIN) → pola formularza/XML/JSON/login →
  najdłuższe ciągi cyfr (IBAN 26 → PESEL 11 → NIP 10 → REGON) → krótsze (telefon 9, kod 5). MAC PRZED IPv6.
  W telefonie tryb KOTWICOWY przed prefiksowym „+48" (placeholder nie może przerwać łańcucha wyliczenia).
- **Idempotencja**: placeholdery nie zawierają cyfr ani „@", więc ponowny przebieg ich nie pożre.
- Nowy typ PII = dodać do `PiiType`, `MASK`, `HUMAN_LABEL` (types.ts), przebieg w `passes/<rodzaj>.ts`
  i jego wywołanie w `redact.ts` we właściwym miejscu kolejności (lista masek warstwy LLM bierze się
  z `MASK` sama; nowy publiczny eksport wymaga zmiany listy w `struktura.test.ts`), w aplikacji do `PII_TOKENS`,
  `MASK_GROUP_DEFS`, `CHIP_LABELS` i `WYKRYWA_ROWS` (apps/web/src/pii-meta.ts), na landingu do
  `TYPE_MASK` (apps/landing/src/tokens.ts) i na stronę (apps/landing/index.html: chip i liczba
  w tabeli `.kategorie` sekcji `#typy`, nazwa typu w zdaniu właściwego bloku `.metoda`, nagłówek
  sekcji, meta description i opis w JSON-LD), do tabeli w README, oraz testy (index.test.ts)
  i przypadki benchmarku (dataset.mjs). Rozjazdy łapią pii-meta.test.ts i landing.test.ts (oba w apps/web/src)
  (ten drugi przepuszcza też przez `redactPII` przykład z demo i przykłady z treści landingu).

## Pomiar odwiedzin strony (decyzja właściciela z 2026-12-28)

- Mierzona jest tylko strona główna `parawan.karolwilczynski.com/`. Nigdy `Parawan.html` (`apps/web`
  i pakiety bez żadnej zmiany, `connect-src 'none'`), nigdy `/log/`, nigdy okno z tekstem.
- Sekcja `#demo` ma `data-pomiar-pomin`. Każdy element, który okno rysuje poza nią (dziś: ukryte pole przy
  kopiowaniu), dostaje ten atrybut, zanim trafi do dokumentu.
- `apps/landing/src/pomiar.js` to kopia pliku z prywatnego repozytorium statystyk, bez zmian. Suma jest w
  `apps/web/src/landing-pomiar.test.ts`. Nowa kopia = nowa suma i ponowna kontrola opisu `#pomiar` na stronie.
- Skrypt jest wklejany w linii ze skrótem w CSP, a `connect-src` strony dopuszcza dokładnie jeden adres:
  `https://pomiar.karolwilczynski.com`.
- Co strona zapisuje, mówią: `#pomiar`, `#sprawdz` (punkty 1, 3 i 4) i `#dla-iod` na stronie, `README.md`
  i `docs/wydanie/DLA-IOD-I-IT.txt`. Zmiana zakresu pomiaru = zmiana wszystkich tych miejsc.
- Granicy pilnuje `scripts/e2e/pomiar.test.mjs` (gotowe pliki w Chromium), `csp.mjs` i `zakazane-api.mjs`.

## Weryfikacja zmian w detekcji

Sam benchmark nie wystarcza — sprawdzaj zmiany wieloagentowo/adwersarialnie na realistycznych pismach
(patrz pamięć `weryfikacja-precyzji-audyt-adwersarialny`). UX weryfikuj zrzutami (Playwright).

## Wersjonowanie

- Każda zmiana widoczna dla użytkownika trafia do `## [Unreleased]` w `CHANGELOG.md` w tym samym
  commicie. Format pliku jest własny (`## vX.Y.Z — RRRR-MM-DD`, pogrubione podsumowanie,
  `Pilność:`), nie Keep a Changelog — nie przerabiać starych wpisów.
- Wyjątek na czas sprintu (`docs/SPRINT.md`): gałęzie `sprint/*` nie zmieniają `CHANGELOG.md` ani
  innych plików wspólnych z listy w tym planie. Wpis podają w opisie PR, a dopisuje go etap scalania.
- Przy wydaniu `[Unreleased]` staje się `## vX.Y.Z — data` (SemVer: PATCH poprawki, MINOR nowe
  funkcje i typy PII, MAJOR zmiana łamiąca). Podbij `version` w `apps/web/package.json`
  i `apps/landing/package.json` (rdzeń `packages/core` ma własną numerację w swoim `package.json`, a `packages/parawan`
  zawsze tę samą co rdzeń; publikacja w npm: najpierw `-w anonimizator`, potem `-w parawan`), dopisz link
  porównawczy na dole CHANGELOG i utwórz tag adnotowany `vX.Y.Z`. Pełna lista: `docs/WYDANIE.md`.
- Granica wersji = commit podbijający `version` w `apps/web/package.json`; tag stoi na ostatnim
  commicie przed następnym podbiciem.
- `ROADMAP.md` (Teraz / Następnie / Później) aktualizuj przy wydaniu. Oba pliki renderuje strona
  `/log` landingu przy buildzie.
- Commity: Conventional Commits (`feat`, `fix`, `refactor`, `docs`, `chore`, `test`).

## Język

Cała komunikacja, komentarze i teksty UI po polsku (z pełną ortografią i diakrytyką).

## Stan (2027-01-02)

- v0.53.0 wydane 2027-01-02 (tag na 8619033, rdzeń i `parawan` 0.35.0, Release i kopia na domenie zgodne, suma fced6735…):
  26 zadań z gałęzi agentów scalonych razem, w tym karta „Zostaw jawne”, pliki .odt, nagłówki i przypisy z Worda.
  Bilans wobec v0.52.3: 3 zmienione wiersze z 15570, nic nie jest zakryte słabiej. Próg wagi strony w
  `landing-scena.test.mjs` to 1,4 MB. Publikacja npm przy tagu padła jak dotąd (Backlog 4), w rejestrze dalej 0.29.13.
  Po zapisaniu `docs/BENCHMARK.md` popraw numer rdzenia w notce na stronie i puść testy `apps/web` jeszcze raz:
  przy tym wydaniu test zgodności zatrzymał pierwsze wdrożenie strony (bffae3f). Zapis `CN=AKOWALSKI-PC` zostaje jawny,
  do decyzji. Część „Właściciel” z `docs/WYDANIE.md` niesprawdzona, kotwica czasu startu dalej v0.49.0.
- 2026-12-28, gałąź `feat/pomiar`: pomiar odwiedzin strony głównej (zasady: „Pomiar odwiedzin strony”).
  Aplikacja bez zmian, plik wychodzi z builda z tą samą sumą co v0.52.3. `DLA-IOD-I-IT.txt` ma nowe zdanie
  o stronie, do `/pobierz/` trafi z następnym wydaniem.
- v0.52.3 (2026-12-25, rdzeń bez zmian, 0.34.2): pdf.js uruchamiany dopiero przy pierwszym PDF (PR #65, Backlog 9).
- v0.52.2 (2026-12-24, rdzeń i `parawan` 0.34.2): szybszy start (PR #63, Backlog 38), wykrywanie bez zmian.
  Kotwica czasu startu dalej v0.49.0. Publikacja npm przy tagu pada, dopóki trwa Backlog 4.
- v0.52.1 wydane 2026-12-23 (PR #62, tag na 5d1de54, Release i kopia na domenie zgodne, suma fc8bea6f…; rdzeń
  i `parawan` 0.34.1). Zawiera zakrywanie danych z niewidocznym znakiem (Backlog 32, pozycja 2) i pdf.js 6.2.108
  bez luki CVE-2026-16633. pdf.js 6.2.108 działa w Chromium 109 bez łatek, 6.4.299 nie działał (ROADMAP poz. 5).
  Publikacja npm przy tagu padła jak przy v0.52.0 (Backlog 4). Czas startu na CI bez zmian, „gotowe” ×4 1,20
  wobec v0.49.0 (Backlog 38). Część „Właściciel” z `docs/WYDANIE.md` niesprawdzona.
- 2026-12-22, PR #59 Dependabota (Vite 8.4.4, Playwright 1.66.1, TypeScript 7.1.2, Biome 2.6.11):
  naprawiony (1233bcd) i scalony do `main` (a381266), strona wdrożona, demo sprawdzone w Chromium (Backlog 37).
  Na `main` czerwony tylko nieblokujący job `start` (Backlog 38). Handoff: `HANDOFF.md`.
- v0.52.0 wydane 2026-12-22 (PR #58, tag na 067f80e, Release i kopia na domenie zgodne, suma dd120b71…).
  Publikacja npm 0.34.0 z CI padła: ENEEDAUTH, „OIDC token exchange error - package not found” (npm nie
  widzi pasującego zaufanego wydawcy). W rejestrze dalej 0.29.13, odłożone (Backlog 4). Kotwica czasu startu dalej v0.49.0.
- 2026-12-19, audyt repozytorium (`STATUS.md`, tam stan i lista zadań): produkcja v0.51.0 działa.
  v0.52.0 (rdzeń 0.34.0) przygotowana na gałęzi `chore/porzadki-2026-12-19` (wypchnięta, bez PR): PR #55, #56,
  notatki z #54, kod i testy z przeglądu 2026-12-18 i poprawka czasu wykazu z powtarzającym się
  „Jan K.”. Scalenie i tag czekają na właściciela. Handoff: `HANDOFF.md`.
- Raporty przeglądu 2026-12-18 (`docs/audyt/`) są tylko na lokalnej gałęzi `audyt/2026-12-18`.
  Opisują niezałatane luki, a repo jest publiczne: nie wypychać tej gałęzi przed naprawą.
- 2026-12-10: plan sprintu (`docs/SPRINT.md`, 6 zadań na gałęziach `sprint/NN-nazwa`) i etap 0:
  gałąź handoff i PR #44 Dependabota scalone, jednorazowe formatowanie Biome (134 pliki, zbudowane
  pliki bez zmiany sumy). `biome.json` ma `files.maxSize` 2 MiB, bo `index.test.ts` po formatowaniu
  przekracza domyślny 1 MiB i Biome by go pomijał.
- v0.51.0 wydane 2026-12-09 (PR #43, tag, Release i kopia na domenie zgodne, suma c5986528…;
  rdzeń i `parawan` 0.33.0 czekają na npm, Backlog 4). Handoff: `docs/handoff-2026-12-09.md`.
  Start: niestabilny test czasu „podpis: formuła pożegnalna…” (Backlog 15, padł 2. raz).
- 2026-12-09, druga część: imię w przypadku zależnym + nazwisko WERSALIKAMI (pełny wyciek osoby,
  np. „Przyznano Annie NOWAK”) i warianty tytułów (Backlog 25). 3 rundy kontroli; pozostałe różnice
  wobec HEAD to zapis wersalikami zachowujący się jak zwykły zapis (patron i ulica bez „ul.”
  w dopełniaczu zakryte jak „Wiersze Jana Twardowskiego”) i sztuczne „mgr Architektura, tel. …”.
- 2026-12-09, ta sama gałąź: klasy znanych regresji z v0.46.24 (ROADMAP poz. 1, 2 i część 13)
  i Backlog 22 („mgr Łania”, „mgr Bury”): naprawa, 3 rundy kontroli adwersarialnej, 6 regresji
  z kontroli poprawione ręcznie. Ewaluacja wszystkich serii bez zmian. Nie zrobione: patron
  WERSALIKAMI („GABINET JÓZEFA PIŁSUDSKIEGO”), „Janusz KORCZAK” świadomie zakryty (zapis osób
  prywatnych). Warianty spoza naprawy: Backlog 25.
- 2026-12-08, praca autonomiczna na `fix/regresje-v0.50.0` (PR #43): runda 3 audytu adwersarialnego
  serii 5 (32 potwierdzone), naprawy, 5 rund kontroli. Wyjątki odsłaniające, przy których kontrola
  nie wysychała (trzeźwość grupy, kolumna Uwagi, zdanie-reguła, podmiot ilościowy, poszerzone znaczniki
  wizyty), wycofane do HEAD: `docs/KOMPROMISY-AUDYT-2026-12-08.md` (Backlog 24). Zostały poprawki
  domykające wycieki. Ewaluacja robocza i odłożona bez zmian. Backlog 11 zamknięty.
- 2026-12-08, druga część: poprawki strukturalne (3 klastry, naprawa i kontrola adwersarialna):
  kolumny zdrowia i adresu w tabelach TAB/CSV/wyrównanych, osoba spoza słownika z PESEL-em w wierszu,
  „Nazwisko I.” na liście (tylko nazwisko ze słownika), wyliczenie telefonów z „(dom)” i krewnym, data
  urodzenia i PESEL ze skanu, REGON z wtrąceniem (był `[TELEFON]`, ROADMAP poz. 7), login w URL profilu
  (ROADMAP poz. 15), „zam. w” z miejscowością spoza słownika, ulica złamana łącznikiem, zakład karny
  jako adres strony (tylko z etykietą strony z osobą). Odłożone: s2 83,4%, s4 75,0%, reszta bez zmian.
- 2026-12-06, przegląd `/powrot` (`STATUS.md`): produkcja v0.50.0 działa (plik na domenie = Release),
  przegląd zmian od v0.49.0 potwierdził 8 regresji rdzenia (Backlog 16–19), naprawione na lokalnej
  gałęzi `fix/regresje-v0.50.0` (niezacommitowane, czeka na „push” i wydanie v0.50.1). Ta sama
  gałąź, druga runda: Backlog 8 (inicjał, idempotencja, OCR), 10, 12 i 22; kontrola zielona,
  odłożone bez spadku (s3 93,0%). Trzecia runda: seria 5 (`docs/EWALUACJA-SERIA-5.md`), s5 robocza 61,8% → 79,4%, odłożona 62,9% → 67,4%, nadmiarowe w odłożonych spadły wszędzie; wydanie jako v0.51.0.
- v0.50.0 wydane 2026-11-30 (PR #41, Release i strona zgodne, suma e51844a0…; rdzeń 0.32.0 czeka na npm, Backlog 4). Gałąź `feat/wykrywanie-seria-4`: lepsze wykrywanie
  (numery i dokumenty, zdrowie, osoby, dane urzędu jawne, OCR) i nowy typ `DANE-SZCZEGOLNE`. Seria 4
  (`test-data/seria-4`, `docs/EWALUACJA-SERIA-4.md`). Odłożone v0.49.0 → gałąź: s2 78,1% → 82,9%,
  s3 90,9% → 92,9%, s4 67,5% → 72,5%, nadmiarowe nigdzie nie wzrosły. Robocza s4 69,4% → 89,1%:
  reguły zdrowia słabo się przenoszą (Backlog 8).   Handoff: `docs/handoff-2026-11-30.md`.
- 2026-11-29, przegląd `/powrot` (`STATUS.md`): produkcja v0.49.0 działa, CI na `main` zielone
  (nowy pomiar czasu 5× zielony), lokalnie wszystko zielone, bez zmian od 28.11.
- 2026-11-28, przegląd `/powrot` (`STATUS.md`): produkcja v0.49.0 działa, suma pliku zgodna
  z Release. PR #30 Dependabota scalony (Playwright 1.65.1). Test czasu G7 padł na CI z przeciążenia
  planisty: poprawka pomiaru w PR #38 (Backlog 15). Kotwica czasu startu = v0.49.0 (Backlog 1).
  Gałąź „tarnowski” porzucona decyzją właściciela (Backlog 3). Handoff: `docs/handoff-2026-11-28.md`.
- v0.49.0 (2026-11-27, PR #37): nowy landing „Sosna o poranku” (wariant „u”) i paleta „u”
  w znacznikach aplikacji; rdzeń bez zmian (0.31.1). Ustalenia wyglądu i tonu: `DESIGN.md`,
  teksty bezosobowo. `og.png` z `scripts/og/generate.mjs` (hasło z h1). Próbki poza repo
  w `E:\parawan-landing-proby\`. Handoff: `docs/handoff-2026-11-26.md`.
- `main` = v0.48.2 + PR #34 (2026-11-23): kotwica czasu startu v0.48.2, testy z progiem czasu przez
  `packages/core/src/pomiar-czasu.ts` (Backlog 15). Handoff: `docs/handoff-2026-11-23.md`.
- Dashboard skuteczności do prezentacji (artefakt claude.ai, prywatny):
  https://claude.ai/artifact/VBqTqKtwi37gSsm2PKBxit. Ewaluacja 2026-11-23: 90,4% na 250 pismach,
  84,1% na odłożonych, nadmiarowe 6,4%. Odświeżenie danych: opis w handoffie.
- v0.48.2 (2026-11-23, PR #32, #33): okno ×4 o ok. 0,2 s wcześniej (rdzeń przez dynamiczny
  import po pokazaniu okna), rdzeń bez zmian.
- v0.48.1 (2026-11-23, PR #31): szybszy start, „gotowe” ×4 −15…−19% wobec v0.48.0, wynik
  bajt w bajt ten sam. Rdzeń i `parawan` 0.31.1 czekają na npm (Backlog 4).
- 2026-11-22, przegląd `/powrot` (`STATUS.md`): produkcja działa, CI zielone, bez zmian od 15.11.
  Rozgrzebane: gałąź `fix/tarnowski-przymiotnik` (Backlog 3), PR #30 Dependabota (Backlog 13).
- v0.48.0 wydane 2026-11-15.
  Zawiera PR #29: serie 2 i 3 pism (`test-data/seria-2`, `seria-3`, części robocza i odłożona; opisy
  w `docs/EWALUACJA-SERIA-2.md`, `-SERIA-3.md`). Seria 3 robocza: recall 87,3% → 94,7%, nadmiarowe
  64 → 2 na 358; odłożona 87,7% → 90,9%, 69 → 36. Ewaluacja serii: `node scripts/eval/run-eval.mjs
  --eval --set test-data/seria-3/robocza --profile domyslny`. Części odłożonej nie używać do strojenia.
- Bramki pliku: sufit rozmiaru z limitu poczty Exchange (7 120 614 B), strażnik składu
  (`scripts/e2e/sklad.test.mjs`), job CI `start` (czas startu, nieblokujący, kotwica v0.49.0 od
  2026-11-28, Backlog 1 i 9). Opis: `docs/WYDANIE.md`, „Rozmiar i czas startu”.
- v0.47.0 wydane 2026-11-14: tag, Release i kopia na domenie zgodne, suma
  `da65c1ec…`. Ewaluacja na 50 fikcyjnych pismach: `npm run eval`, `docs/EWALUACJA.md`
  (recall 89,2% → 99,5%, nadmiarowe 30 → 0). Rdzeń i `parawan` 0.30.0 czekają na npm
  (Backlog 4). Handoff: `docs/handoff-2026-11-14.md`.
- Testy wydajności rdzenia z progiem czasu sprawdzaj też na Node 20 (CI): V8 z Node 24 ukrywa
  kwadratowy lookbehind z nieograniczonym odstępem (`(?<=jest[ 	]+)`).
  Pomiar tylko przez `pomiar-czasu.ts` (Backlog 15), nie przez własne `performance.now()`.
- Teksty strony bezosobowo (bez „my”, „wy”, „Twój”), od 2026-11-26.

## Deploy

- Aplikacja: wydanie przez tag `vX.Y.Z` (workflow `release.yml` buduje `Parawan.html` + `JAK-UZYC.txt`
  do GitHub Release); pełna lista kroków w `docs/WYDANIE.md`.
- Landing: `deploy-landing.yml` na GitHub Pages po pushu na `main` w `apps/landing`, `fonts` albo `ROADMAP.md`.
- npm: `npm publish -w anonimizator`, potem `-w parawan` (ręcznie, przy wydaniu rdzenia).
- Cloudflare (strefa karolwilczynski.com): włączone „Search for Agents” (celowo) wstrzykuje
  `<meta name="agent:…">` do HTML. Reguła Transform „Parawan pobierz” (2026-11-30) ustawia dla
  `/pobierz/*.html` `Content-Type: application/octet-stream` i `Content-Disposition: attachment`,
  więc kopia `Parawan.html` zostaje bajt w bajt plikiem z wydania (sprawdza to deploy-landing.yml).
- Brak Pi, Vercela i bazy.

## Backlog

1. Landing „Sosna o poranku” i paleta „u”: wydane w v0.49.0 (2026-11-27). Kotwica czasu startu
   v0.49.0 wpisana 2026-11-28 (pary wobec v0.48.2, stosunki 0,99–1,00, Playwright 1.65.1).
2. Część „Właściciel” z `docs/WYDANIE.md` dla v0.49.0 i strona na prawdziwym iPhonie/Safari.
3. „tarnowski”: zamknięte 2026-11-28 decyzją właściciela, gałąź `fix/tarnowski-przymiotnik`
   porzucona. Reguła kontekstowa po 3 rundach audytu dalej dawała wyciek („Pani Dąbrowa … do
   [IMIĘ I NAZWISKO] Tarnowskiej”), urosła do ok. 190 linii pod jeden wyraz, a w 250 pismach
   testowych nie ma „Tarnowsk*”. Zostaje stan z `main`: nazwisko zawsze zakryte, „Ziemia Tarnowska”
   bywa nadmaskowana. Organ terytorialny („Starosta Tarnowski”) jest jawny dzięki ogólnej regule
   z `main`. Nie wracać do reguły pod jeden wyraz (pamięć `systemowo-nie-pojedyncze-przypadki`).
4. Publikacja npm: od v0.52.0 z CI przy tagu (`.github/workflows/npm.yml`, zaufany wydawca, PR #50).
   Przed pierwszym tagiem właściciel zakłada zaufanego wydawcę na npmjs.com dla obu paczek, najwyżej
   2 dni wcześniej (`docs/WYDANIE.md`, „Właściciel: zaufany wydawca npm”). W rejestrze 0.29.13;
   następna publikacja wyśle 0.34.2. Awaryjnie z 2FA: `npm publish -w anonimizator`, potem `-w parawan`.
   Powrót: `npm view anonimizator version`.
   2026-12-22: ODŁOŻONE decyzją właściciela. 4 próby z CI przy tagu v0.52.0 padły („package not found”),
   repozytorium sprawdzone i zgodne, wpis na npmjs.com niesprawdzony. Powrót: `npm login`,
   `npx -y npm@11.21.3 trust list anonimizator` i `parawan` (ma być `karolpolikarp/parawan`, `npm.yml`, bez
   środowiska, prawo do publikacji), nowy wpis i w ciągu 2 dni `gh run rerun <id> --failed` (przebieg z tagu v0.52.3, id z `gh run list --workflow npm.yml`, GitHub
   pozwala na to 30 dni od przebiegu, potem zostaje następny tag). Do tego czasu job `npm` przy tagu będzie czerwony.
5. Część „Właściciel” z `docs/WYDANIE.md` dla v0.47.0 (czytnik ekranu, Word, wydruk PDF).
6. Opcje polityki z `docs/EWALUACJA.md` (dane firm, miejscowość, numery spraw, profile „Do pracy”
   i „Do publikacji”, osobne pseudonimy małżonków o tym samym nazwisku).
7. Znane ograniczenia z `docs/EWALUACJA.md` poz. 2–11 (m.in. parafia bez „w”, EZD pod numerem,
   „Niebieska wstążka”, „Mariackim”); Niebieska Karta jako typ: ROADMAP poz. 28.
8. Trudniejsza seria testowa: tabele, OCR, tekst angielski, inne szablony niż 10 z generatora.
   Zrobione serie 2, 3 i 4 (`docs/EWALUACJA-SERIA-2.md`, `-3.md`, `-4.md`). Seria 4 (zdrowie, 2026-11-30):
   wycieki zdrowia −59% w roboczej, tylko −10% w odłożonej. Dalej: seria 5 pod zdrowie z nowymi autorami
   i reguły oparte na strukturze pisma, nie na słowach z pism roboczych. Wydane w v0.51.0:
   OCR z wieloma numerami w wierszu ×3–6 zamiast ×20–25 (rejestr w jednej linii dalej ×14–16),
   „Pan Jan K.” bez inicjału, idempotencja (test `idempotencja.test.ts`, odłożone niesprawdzone). Seria 5 (2026-12-06, `docs/EWALUACJA-SERIA-5.md`): robocza 61,8% → 79,4%, odłożona 62,9% → 67,4%; wycieki zdrowia −46% w roboczej, −12% w odłożonej. Zostało (odrzucone w planie): objawy spoza słowników, stan funkcjonalny i sprzęt, pomiary i skale, pismo po angielsku, przemoc bez kwalifikacji, płeć partnera; to raczej zakres dodatku AI.
9. Czas startu na słabym PC: v0.48.1 (2026-11-23) dało „gotowe” ×4 −15…−23% wobec v0.48.0.
   v0.48.2: rdzeń wczytywany dynamicznym importem po pokazaniu okna, okno/LCP ×4
   −13…−16%, „gotowe” bez zmian (praca przechodzi do rozgrzewki). Odrzucone pomiarem i przeglądem:
   `content-visibility` kart (LCP i „gotowe” w szumie, psuje skok do `#ograniczenia` i zrzuty
   fullPage testu a11y), leniwe wyrażenia w rdzeniu (508 z 660 nieużywane w rozgrzewce, ok. 60 ms ×4,
   setki miejsc). pdf.js jako `<script type="text/plain">` uruchamiany przy pierwszym PDF: ZROBIONE
   2026-12-24, wydane w v0.52.3 (tabela niżej). Ctrl+P w pierwszej sekundzie po wklejeniu drukuje bez wyniku
   (beforeprint nie czeka na rdzeń), od 2026-12-22 z komunikatem, że wynik się przygotowuje. Kotwica `scripts/perf/kalibracja.json` = v0.48.2 (2026-11-23, przeliczona z par wobec
   v0.48.0; od 2026-11-28 v0.49.0, patrz Backlog 1); po ok. 10 przebiegach z CV ≤ 5% job `start` blokujący.
   pdf.js jako blok tekstu (2026-12-24, gałąź `overlord/kod-pdf-czytany-dopiero-przy-1224-231139`):
   `src/silnik-pdf.ts` buduje się osobno (`build/blok-pdf.ts`), `src/pdf.ts` uruchamia go z bloku, a CSP ma
   dwa skróty. Pomiar `start.mjs --kotwica <plik przed zmianą>` ×4, dwie tury po
   4 serie, w serii 7 par na przemian, komputer obciążony innymi programami. Mediana z median serii
   w ms, w nawiasie najkrótszy i najdłuższy przebieg:

   | chwila | tura | przed | po | po / przed w seriach | CV serii |
   |---|---|---|---|---|---|
   | widać interfejs | 1 | 1808 (1087–2022) | 1704 (1023–2185) | 0,90–0,97 | 4–22% |
   | widać interfejs | 2 | 1921 (1371–3788) | 1800 (998–3025) | 0,90–0,96 | 6–42% |
   | „gotowe” | 1 | 3297 (2024–3751) | 2823 (2407–3540) | 0,82–0,89 | 2–22% |
   | „gotowe” | 2 | 3486 (2384–5771) | 2929 (2066–4453) | 0,83–0,92 | 5–37% |

   Okno wcześniej o ok. 100–120 ms (nie 494), „gotowe” o ok. 0,5 s (−14…−16%), w każdej z 8 serii. Zysk okna
   mniejszy niż rozrzut, więc kod był wycofany (136018e) i wrócił tego samego dnia decyzją właściciela dla
   „gotowe”. Wcześniejsza próba z grubszym przeplotem (po 4 serie `--runs 4` na plik) zysku nie pokazała:
   interfejs 1757 → 1948 ms, „gotowe” 3225 → 3265 ms, CV 12–20%. Tura 1 mierzyła plik bez `"use strict"`
   w bloku. Skutek uboczny: Chromium 90 (poniżej progu 109) uruchamia teraz aplikację, tylko PDF kończy
   się komunikatem o nowszej przeglądarce.
   Job `start` w CI (PR #65, jeden przebieg, CV 7–12%) wobec v0.49.0: interfejs 1,01, „gotowe” 0,99; na `main`
   bez zmiany (144539f i 2ea867e, CV 2–6%) 1,11–1,13 dla obu. W przeliczeniu na komputer odniesienia okno ok.
   0,1 s i „gotowe” ok. 0,2 s wcześniej: 0,5 s wyżej to skutek obciążenia. Resztę spowolnienia z Backlogu 38
   ta zmiana więc znosi. Potwierdzone: drugi przebieg PR (1,00 i 1,00, CV 1–2,3%) i `main` po scaleniu
   (1,00 i 0,99, CV ok. 1%).
10. ZROBIONE, wydane w v0.51.0: ok. 80 wzorców „odstęp, opcjonalny znak, odstęp” przepisanych
    na liniowe, wynik bez zmian. Sonda `scripts/perf/sonda-odstepow.mjs` (`--klasa` statycznie),
    strażnik `odstepy.test.ts`.
11. ZROBIONE 2026-12-08: niestabilny e2e „obcy plik z dysku zapisuje mask-disabled=pesel”. Przyczyna
    w Chromium: zapis localStorage skryptem w trakcie wczytywania obcej strony czasem trafia tylko
    do lokalnej kopii (wyścig zatwierdzenia nawigacji z podłączeniem DOM Storage), Linux 2 rdzenie
    ok. 3%. Test zapisuje teraz przez `evaluate` po `goto` (0 na 600).
12. Typ danych szczególnych `DANE-SZCZEGOLNE` (`[DANE SZCZEGÓLNE]`, `passes/sensitive.ts`): zrobiony
    2026-11-30 na gałęzi `feat/wykrywanie-seria-4`. Karalność i sentencja wyroku, procedura
    „Niebieskie Karty”, ubezwłasnowolnienie i władza rodzicielska, wyznanie, orientacja, związek
    zawodowy, tylko jako fakt o osobie (kotwica zdarzenia z `health.ts`, `maskAnchoredEvents`).
    W v0.51.0: opieka prawna nad dorosłym (tylko ze znakiem dorosłości), piecza zastępcza
    konkretnego dziecka, NK z nazwą przed czasownikiem (statystyka jawna). Zostało: opis przemocy bez
    kwalifikacji („wyzywa matkę”), apozycja bez tytułu („– opiekun prawny brata –”), „Sąd może
    umieścić dziecko Pani X w pieczy” zakryte mimo normy, gołe „NK została założona przez Policję”
    zakryte (test tego wymaga); poprawki z doprawek bez kolejnej rundy audytu.
13. PR #30 Dependabota: scalony 2026-11-28 (biome 2.6.9, nowe reguły tylko w nursery; axe-core
    4.14.1, playwright 1.65.1, vite 8.3.8). `$schema` w `biome.json` podbity na 2.6.9.
14. Sprzątanie zdalnych gałęzi: stan 2026-11-29 to 16 scalonych (0 commitów poza `main`),
    2 gałęzie Dependabota po zamkniętych PR #16 i #24 (`upload-pages-artifact-5`,
    `npm-all-915f63f870`) i porzucona `fix/tarnowski-przymiotnik` (Backlog 3, też lokalnie).
15. Progi czasu w testach: zrobione 2026-11-23 (PR #34, w `main`). Wszystkie testy z progiem
    czasu w rdzeniu (`index.test.ts`, `zdrowie.test.ts`) i web (`spans`, `docx`, `docx-inventory`)
    mierzą przez `packages/core/src/pomiar-czasu.ts` (`bestTimes` z dopomiarowaniem, `fastestMs`),
    progi bez zmian. Pod obciążeniem (4 rdzenie, Node 20, pełny zestaw rdzenia w tle, 20 przebiegów
    testów czasu): przed 3/20 przebiegów z porażką (6,03; 6,14; 6,99 przy progu 6), po 0/20.
    Czułość: sztuczny składnik kwadratowy 25% przy krótkim wejściu pada w 29 z 30 wywołań, 50%
    w 30 z 30; przywrócony skan od początku wiersza w G7 i w klasie 9 daje 18,6 i 17,4.
    `publikacja.test.ts` „adnotacja i protokół…”: ponad 90% czasu to ok. 1700 wywołań redactPII
    na zbiorze benchmarku, więc jawny limit 60 s z uzasadnieniem.
    2026-11-28 (gałąź `fix/g7-pomiar-czasu`): G7 padł na CI w PR #30 (6,29, test 4962 ms, czyli
    ok. 11 rund do końca budżetu, nie 3–4). Rdzeń liniowy (Node 20: 1000/2000/4000/8000 daje
    ×1,9/×3,9/×7,7). Przyczyna: przy przeciążonym procesorze krótki przebieg mieści się w przydziale
    czasu planisty, długi nie, więc stosunek minimów rośnie z obciążeniem i więcej rund go nie
    obniża. Odrzucone estymatory zegara ściennego: seria krótkich przeciw pojedynczemu długiemu
    (zaniżała o 5–10%) i kanapka krótkie–długi–krótkie z korektą 1,1 i sufitem 2,5 (sceptycy:
    pod obciążeniem zaniżała o 18–22% wobec prawdziwego stosunku i dalej oblewała kod liniowy).
    Obecna wersja usuwa przyczynę: gdy minima nie mieszczą się w progu albo proces był zagłodzony
    (czas procesora rund bazowych < 0,7 ich czasu ściennego), dopomiarowanie mierzy czas procesora
    procesu (`process.cpuUsage`), który nie rośnie przy wywłaszczeniu. Na Windows zegar ma krok
    15,6 ms, więc odczyt tylko na granicach bloków o z góry ustalonej liczbie przebiegów (blok
    kończony odczytem zegara dawał błąd systematyczny), wynik = średnie, wcześniejsze zakończenie
    tylko przy progu spełnionym z zapasem 2 błędów standardowych. `fastestMs`: mniejszy z czasu
    ściennego i czasu procesora plus krok zegara. Bez korekt w dół i bez sufitu korekty.
    `LIMIT_TESTU_CZASU` 60 s (testy z trzema wywołaniami przy zagłodzonym procesie trwają do ok.
    45 s). Wyniki pomiarów: opis commita. Zostało: obserwować CI.
    2026-12-08: „podpis: formuła pożegnalna z długim odstępem” padł raz na CI (118 ms przy progu 100,
    wszystkie 3 próby `fastestMs`), wzorzec bez zmian, lokalnie Node 20 i 24 ok. 0,4 ms, ponowny
    przebieg zielony. Podejrzenie: `process.cpuUsage` liczy wszystkie wątki vitesta, więc przy
    zagłodzeniu nie ratuje pomiaru. Jeśli wróci: czas procesora wątku zamiast procesu.
    2026-12-09: wrócił (121 ms, CI PR #44). 2026-12-14: test w wersji stabilnej z PR #45 (sprint,
    zadanie 5), w `main` od v0.52.0; przed nią padał dalej na Node 20 (PR #53, 109 i 171 ms).
16. ZROBIONE, wydane w v0.51.0, razem z 17–19. Regresje nadmaskowania v0.50.0: „Lekarz Weterynarii zalecił ograniczenie…”
    i „Dyrektor wyraził zgodę na leczenie…” jako `[DANE O ZDROWIU]` (`health.ts`), wizyta ministra
    w zakładzie karnym jako `[DANE SZCZEGÓLNE]` (`sensitive.ts`), „mgr Ochrony Środowiska” jako osoba
    (`person-triggers.ts`).
17. Spowolnienie v0.50.0: `cardSignal` i `verticalCard` w `health.ts` liczone przy każdym wierszu
    (8000 wierszy tabeli 24–45 s, v0.49.0 0,26 s), `RE_MD_RULE_ROW` kwadratowe na ciągu spacji.
18. Maski częściowe: dwuwyrazowa miejscowość zakładu karnego („…Nowym Wiśniczu od…” zostawia
    „Wiśniczu”), telefon zagraniczny z literą OCR na końcu („66O3”), „prawo jazdy kat. b nr …” jawne.
19. ZROBIONE 2026-12-23: `redact-golden.test.ts` „własne maski” (ok. 2,4 s, pod obciążeniem ponad domyślne 5 s)
    ma jawny limit `LIMIT_TESTU_KORPUSU` (60 s), razem z Backlog 36.
20. ZAMKNIĘTE: gałąź `docs/handoff-2026-11-30` jest w całości w `main`.
21. PR #44 Dependabota (zastąpił #42): scalony 2026-12-10 w etapie 0 sprintu (Biome 2.6.10,
    Playwright 1.65.2, Vite 8.4.1), `$schema` w `biome.json` podbity na 2.6.10.
22. Częściowo zrobione 2026-12-06 (warunkowe zwolnienie, „z wizytą, gdzie przedstawiono mu
    zarzuty”). Reszta po 4. rundzie audytu poprawek, nie regresje: „mgr Łania” w kwalifikacjach jawne
    (też v0.50.0); „z okazji świąt” u urzędnika = wizyta; „warunkowe przedterminowe zwolnienie” nie jest
    sygnałem osadzenia; przyczyna zalecenia spoza słownika chorób („z powodu bólu pleców”) jawna za
    maską; „Opiekun praktyk kierunku Prawo: mgr Bury” jawne (też v0.50.0); stary `RE_VISIT_AFTER`
    z `main` przepuszcza „z wizytą, gdzie przedstawiono mu zarzuty”.
23. Formatowanie Biome: zrobione 2026-12-10 (etap 0 sprintu, osobny commit, 134 pliki). `biome format`
    w CI od 2026-12-22 (job `test`, bez zapisu). Nowy kod formatować przed commitem
    (`npx biome format --write <pliki>`).
24. Nadmaskowanie po wycofaniu wyjątków (2026-12-08), lista z wejściami w
    `docs/KOMPROMISY-AUDYT-2026-12-08.md`: statystyka trzeźwości grupy, uwagi w wykazie prowadzących,
    zdanie-reguła („Pacjent, który…, traci…”), „9 pije nadal”, wizyta służbowa spoza znaczników HEAD,
    pracownik placówki w zdaniu względnym. Wracać tylko z regułą opartą na strukturze (np. nagłówek
    tabeli statystyki, podmiot-przepis), nie przez listy słów: każda z 5 rund kontroli łamała listy.
25. Od v0.52.0 zrobione: „Janowi SIKORZE”, „Annie NOWAKOWEJ”, „Marka NOWAKA”, „Annie M. NOWAK”,
    „Annie M. SIKORZE” (sprint, PR #47, #48, #53). „ANNIE M. NOWAK” (cała osoba wersalikami z inicjałem) zrobione 2026-12-22. Zostaje m.in. „Wezwano Marka
    SIKORĘ” (imię-wyraz z homografem, świadomie jawne według K5 sprintu, pytanie w HANDOFF.md).
    Warianty klas z 2026-12-09 nieobjęte naprawą (stan jak w HEAD, bez pogorszenia): rola spoza listy
    bez komórki „Nazwisko” zaraz po imieniu („Kupujący⇥Jan⇥Telefon⇥…”), układ `Pozwany⇥Nowak⇥Imię⇥Jan`,
    wiersz z rolą przed wierszem z kwotą, miejscownik „Piotrze”, wyliczenie po etykiecie bez dwukropka
    („Świadkowie Jan, Anna i Piotr Nowakowie”, ZROBIONE 2026-12-24, `maskSpouses`),
    łamanie wiersza przed „i”, nazwisko WERSALIKAMI po imionach („Annie NOWAK”), „ani …, ani …”, określenie między spójnikiem a osobą („i jego żonie
    Annie Nowak”), tytuł bez kotwicy („lek. wet. Bury”, „i mgr. Sową”, „mgr Wichura”, „mgr Prawa Kowal”),
    patroni-błogosławieni („bł. Józefa i Wiktorii Ulmów”). Po 2. części 2026-12-09 zostało: „lek. wet. Bury”,
    nazwiska spoza słownika na „-SKIEMU” wersalikami poza miejscem osoby, „Janowi SIKORZE” (oboczność),
    „Annie NOWAKOWEJ”, imiona-homografy („Marka NOWAKA”), łamanie wiersza między imieniem a nazwiskiem,
    „Annie M. NOWAK” (maska częściowa), panieńskie wersalikami po „z d.”.
26. Sprint 2026-12 (plan z 2026-12-10, `docs/SPRINT.md`): 6 zadań na gałęziach `sprint/NN-nazwa`
    z rozłącznymi listami plików, kryteriami i komendami weryfikacji; etap 0 (gałąź handoff, PR #44,
    formatowanie) zrobiony 2026-12-10, etap scalania opisany tamże. Poza sprintem, do wzięcia później: druk przed wczytaniem silnika
    i linki do szablonów zgłoszeń w aplikacji, reszta wycieków zdrowia przy świadczeniach, wyrok
    z wtrąconą datą, imię i nazwisko złamane końcem wiersza po roli.
    Stan 2026-12-14: zadania 1–5 jako PR #47, #48, #49, #50, #45 (CI zielone), plus #46 spoza planu.
27. Zadanie 6 sprintu: PR #52 (draft, CI zielone, 2026-12-14). Runda 4 była w ostatnim commicie,
    sondy po nim 0 regresji wobec `main`. Skutek do backlogu: zdanie zbiorcze z osobą obok („W poradni
    Pana X udzielono świadczeń z powodu depresji”) zakryte, jak w `main` przy „zasiłki”/„porad”.
28. Styk zadań 1 i 2: poprawka w PR #53 (draft, zależy od #47 i #48), „Annie M. SIKORZE”,
    „Annie M. NOWAKOWEJ” pod jedną maską. Zostało: „Wezwano Marka (K.) SIKORĘ” jawne (luka zadania 2).
29. Sprzątanie worktree po sprincie: ZROBIONE 2026-12-23 dla `E:\parawan-sprint` (`01`–`10` i `_integracja`)
    i zdalnych gałęzi `auto/2026-12-14-*`; lokalne gałęzie `auto/*` i `sprint/*` zostały. Celowo zostaje
    `E:\parawan-sprint\_kontrola` (pisma testowe i wyniki kontroli, jedyna kopia, ROADMAP poz. 9); część jego
    skryptów odwołuje się do usuniętych folderów. Do usunięcia: 2 stare worktree w katalogu tymczasowym
    sesji (`base-numery`, `base-tabele`).
30. PR #51 Dependabota: zamknięty 2026-12-18, zmiany są w #55. Nowy PR #57 (biome, playwright, vite,
    fflate) koliduje z #56 i ma czerwone CI przez test czasu podpisu poprawiony w #55: po scaleniu
    v0.52.0 poprosić Dependabota o rebase.
31. ZROBIONE 2026-12-22 (gałąź `overlord/choroba-przy-osobie-martwe-1222-092537`): martwe ukośniki
    w `RE_OBL_NAME` i `RE_OBL_PREV` (`passes/health.ts`). Warunki z „cyfrą” usunięte, nie przywrócone
    (`\\d` odsłaniałoby „U Zosi 12 maja stwierdzono padaczkę”), skróty adresu i patrona bez dowolnej
    końcówki. Bilans na 1284 tekstach bez różnic. Wchodzi do v0.52.0.
32. Pozycje 2–4 z `docs/audyt/STATUS.md` (lokalna gałąź `audyt/2026-12-18`, nie wypychać przed naprawą):
    po wydaniu v0.52.0, do v0.52.1. Pozostałe decyzje z tego pliku (5–9) po nich.
    Pozycja 2 ZROBIONA 2026-12-22 (gałąź `overlord/wyciek-z-przegladu-2026-12-18-1222-164424`,
    `passes/input-normalize.ts`), bilans bez różnic. Półpauza w numerach ZROBIONA 2026-12-24
    (`passes/dash-numbers.ts`, zamiana tylko w zapisie, który nie może być zakresem). Zostało: U+200B jako
    jedyny odstęp między słowami pisanymi małą literą, a z półpauzą data urodzenia, paszport i kod
    pocztowy z literą OCR oraz kod po samej miejscowości („Kraków, 31–120”).
    Pozycja 3 ZROBIONA 2026-12-22 (gałąź `overlord/wyciek-z-przegladu-2026-12-18-1222-170837`,
    `packages/core/bin/odczyt.js`).
33. `npm run typecheck -w anonimizator` w CI: ZROBIONE 2026-12-22. Akcje przypięte do SHA: ZROBIONE 2026-12-23,
    wszystkie w `release.yml` i `npm.yml`, wersja w komentarzu obok; podbija je Dependabot (`github-actions`).
    Zostały ruchome tagi w `ci.yml`, `zgodnosc.yml` i `deploy-landing.yml`.
34. Ochrona `main` i tagów `v*`: dziś brak, a tag od v0.52.0 publikuje w npm bez zatwierdzenia. Włączenie
    reguły za zgodą właściciela.
35. Choroba przy osobie, dalsza część po Backlog 31. Szczegóły tylko lokalnie (pamięć projektu
    `choroba-przy-osobie-reszta`), bo repo jest publiczne.
36. ZROBIONE 2026-12-23: „korpus benchmarku — wariant domyślny” trwał na Node 20 pod obciążeniem 6,1 s przy
    domyślnym limicie 5 s. Każdy test w `redact-golden.test.ts`, który przechodzi cały korpus, ma teraz
    `LIMIT_TESTU_KORPUSU` (60 s). Limit całego projektu i snapshoty bez zmian.
37. PR #59: scalony 2026-12-22. Vite 8.4.4 przynosi Rolldown 1.5.1, którego minifikator zapisywał
    surowy znak U+0000 (oxc #31471), przez co CSP odrzucało cały skrypt obu stron. Obejście: `bezSurowegoNul`
    w `apps/web/src/csp-skrot.ts`, strażnik w `scripts/e2e/csp.mjs`. Gdy Vite dostanie Rolldown z poprawką
    (1.5.1 jej nie ma), obejście można usunąć, strażnik zostaje.
38. ZROBIONE 2026-12-24 (PR #63, w v0.52.2): wolniejszy start po v0.49.0.
    Job `start` padł na `main` 3 razy 2026-12-22 (067f80e, d118669, a381266). Spowolnienie narastało z każdą
    wersją, największy skok w v0.50.0. Pary `start.mjs --kotwica` („gotowe” wobec v0.49.0) i rozbicie rozgrzewki
    przy ×4 (mediany z 9 przebiegów, osobna seria). Komputer był obciążony, więc jeden pomiar waha się o ok. ±0,05:

    | wersja | gotowe / v0.49.0 | wczytanie rdzenia, ms | pierwsze `redactPII`, ms |
    |---|---|---|---|
    | v0.49.0 | 1,00 | 366 | 483 |
    | v0.50.0 | 1,09 | 452 | 599 |
    | v0.51.0 | 1,16 | 471 | 673 |
    | v0.52.0 | 1,14 | 518 | 675 |
    | v0.52.1 | 1,19 | 493 | 657 |
    | build przed poprawką | 1,14 i 1,19 | 358 (v0.49.0 w tej serii: 305) | 526 (v0.49.0: 395) |
    | po poprawce | 1,06; 1,30 (zakłócony); 1,06; 1,09; 1,09; 1,11 | 345 | 400 |

    Przyczyna: wyrażenia parsowane i kompilowane na zapas. (a) `regex-literals.ts` budował dla ok. 220 wzorców
    zdrowia po 3–4 wyrażenia pomocnicze i jedno z ok. 1800 alternatywami; (b) frazy i zdarzenia z `health.ts`
    i `sensitive.ts` (ok. 400 tys. znaków) powstawały przy wczytaniu, choć pismo nie ma ich słów; (c) wzorce
    dopowiedzeń za maską zdrowia biegły bez maski w tekście; (d) 5 wzorców ulicy z patronem (`address.ts`).
    Poprawka: `LazyRegExp`, indeks napisów przez tablicę trzech pierwszych znaków, `needs` w zdarzeniu, bramki
    przed (c) i (d). Nowe frazy i zdarzenia dodawać przez `phrase`/`ev`, nie przez gołe `new RegExp`.
    Wynik starego i nowego rdzenia identyczny na ok. 70 tys. porównań. Zostało: „widać interfejs” 1,07–1,10
    wobec v0.49.0 (plik większy o ok. 11%, przyczyna niezbadana) i `RE_PHONE_ANCHORED` (11,9 tys. znaków, ok. 5 ms ×1).
    Jeden z sześciu pomiarów po poprawce, zakłócony (CV 25–29%), dał 1,30; powtórka w tym samym przebiegu 1,06.

## Znane problemy

- Klasa znanych regresji z v0.46.24, która została: patron WERSALIKAMI przy nazwie obiektu
  (ROADMAP poz. 13). Formularz z TAB-em z rolą, pierwsza osoba wyliczenia i dwa imiona bez nazwiska
  naprawione 2026-12-09; warianty nieobjęte naprawą w Backlog 25.
- Próg względny czasu startu nieblokujący do pomiaru CV na CI (job `start` z
  `continue-on-error`, `scripts/perf/README.md`).
- „tarnowski” jest zawsze maskowany jako nazwisko także jako przymiotnik („Ziemia Tarnowska”),
  poza organem terytorialnym; świadomie (Backlog 3).
- Procedura „Niebieskie Karty” od 2026-11-30 jest zakrywana jako `[DANE SZCZEGÓLNE]` tylko przy
  zdarzeniu wobec rodziny („wszczęto procedurę…”, „jest objęta procedurą NK”, „Założono Niebieską
  Kartę”); nazwa procedury w przepisie, szkoleniu, statystyce i formularzu („NIEBIESKA KARTA – A”)
  zostaje jawna. Nie podpinać pod `[DANE O ZDROWIU]`.
- Pełna lista ograniczeń po ewaluacji: `docs/EWALUACJA.md`, „Znane ograniczenia”.
- Chromium rzadko gubi zapis localStorage zrobiony w trakcie wczytywania strony (Backlog 11). Gdyby
  trafiło Parawan przy starcie, nie widzi zapamiętanych ustawień i zakrywa wszystko (bezpieczna strona).
- Gołe inicjały po „odp.” („(odp. AS)”) są maskowane tylko, gdy w piśmie jest pełne imię i nazwisko
  tej osoby; notatka z samymi inicjałami albo z „Pani Sadowska” zostawia je jawne (świadomie, precyzja).
