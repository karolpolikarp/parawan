# Plan sprintu Parawan (2026-12-10)

## Po co ten plik

Sześć zadań do zrobienia równolegle, każde w osobnej sesji i na osobnej gałęzi `sprint/NN-nazwa`.
Listy plików się nie pokrywają (sprawdzone skryptem: 21 ścieżek, zero wspólnych), a pliki wspólne
czekają na etap scalania. Sesja zadania czyta „Zasady wspólne” i swój rozdział. Baza gałęzi:
`main` z commitem tego planu.

## Fakty (stan na 2026-12-10)

- Gałąź `main` = `origin/main`, drzewo czyste, ostatnie wydanie v0.51.0 (2026-12-09, rdzeń 0.33.0).
- `[Unreleased]` w CHANGELOG pusty. Otwarty PR: #44 Dependabota (Biome, Playwright, Vite).
  Niescalona gałąź `origin/docs/handoff-2026-12-09` (CLAUDE.md i handoff). `main` bez ochrony gałęzi.
- TODO/FIXME w kodzie: 0 (STATUS.md podaje 6, zapis nieaktualny). Jeden pominięty test:
  `packages/core/src/index.test.ts:10533` (`test.skip`, ulica z patronem bez kontekstu adresu).
- npm: w rejestrze `anonimizator` i `parawan` jest tylko 0.29.13, repo ma 0.33.0 (Backlog 4).
- CI: test czasu „podpis: formuła pożegnalna…” padł 3 razy na Node 20 (102, 118, 121 ms przy progu
  100). Job `test` stoi na Node 20 (koniec wsparcia), a `pdfjs-dist` wymaga Node 22.13.
- Stan bazowy uruchomiony raz (Node 24.18, Windows):

| krok | komenda | wynik |
|---|---|---|
| build rdzenia | `npm run build -w anonimizator` | OK |
| testy rdzenia | `npm run test -w anonimizator` | 16 plików, 1252 zielone, 1 pominięty, 35 s |
| typecheck web | `npx tsc -p apps/web/tsconfig.json` | OK |
| testy web | `npm run test -w anonimizator-web` | 25 plików, 347 zielonych, 9 s |
| build web | `npm run build -w anonimizator-web` | 2 897 kB (gzip 1 054 kB) |
| bramka benchmarku | `node scripts/benchmark/run.mjs --check` | brak regresji, recall 98,9%, F1 99,4% |
| linter | `npm run lint` | 0 błędów, 15 ostrzeżeń, 9 informacji |
| build strony | `npm run build -w parawan-landing` | 1 260 kB |

- Bramka benchmarku lokalnie nadpisuje `docs/BENCHMARK.md` i `scripts/benchmark/results.json`
  (data i czas przebiegu), także z `--check`. Cofnięte, drzewo znów czyste.
- Po zapisaniu planu zrobiony etap 0 (2026-12-10, opis niżej): gałąź handoff i PR #44 są w `main`,
  repo jest sformatowane Biome. Numery wierszy w tym pliku są podane po formatowaniu.
- Jak powstał wybór: 6 agentów Explore zrobiło mapę katalogów (32 kandydatów), 8 agentów próbowało
  obalić każde zadanie, listy plików i sam wybór, 2 agentów sprawdziło osobno zadanie 6. Wycieki
  potwierdzone przebiegami na zbudowanym rdzeniu. Żaden agent niczego nie zapisywał.

## Zadania w skrócie

| nr | gałąź | co da | pliki na wyłączność |
|---|---|---|---|
| 1 | `sprint/01-osoby-inicjal` | „Jan K. Nowak” znika w całości (dziś zostaje jawne imię albo nazwisko) | `passes/finalize.ts`, `passes/person-triggers.ts`, nowy test, snapshot golden |
| 2 | `sprint/02-osoby-wersaliki-odmiana` | „Przyznano Janowi SIKORZE”, „Annie NOWAKOWEJ”, „Marka NOWAKA” zakryte (dziś cała osoba jawna) | `passes/person-caps-ocr.ts`, `dict/names.ts`, `surnames.ts`, nowy test |
| 3 | `sprint/03-bilans` | raport „co zmieniło się w zakrywaniu między wersjami” na 370 pismach, do użycia przed wydaniem | `scripts/bilans/**` |
| 4 | `sprint/04-npm-z-ci` | paczki npm wychodzą same przy tagu (dziś 4 wersje w tyle, ręcznie z 2FA) | `.github/workflows/npm.yml`, `scripts/release/npm-wersje*`, `docs/WYDANIE.md` |
| 5 | `sprint/05-ci-node-test-czasu` | CI przestaje padać losowo, rdzeń sprawdzany na Node 20, 24 i 18 | `ci.yml`, `dependabot.yml`, jeden blok `index.test.ts` |
| 6 | `sprint/06-zdrowie-przyczyna` | choroba po „świadczenie z powodu …” przy osobie zakryta (dziś jawna) | `passes/health.ts`, nowy test |

Ścieżki rdzenia w tabeli i niżej są względem `packages/core/src/`, jeśli nie zaczynają się od
innego katalogu.

## Zasady wspólne (obowiązują każdą sesję)

1. Osobny worktree na zadanie (`claude -w sprint-NN-nazwa`), gałąź `sprint/NN-nazwa` od `main`
   z commitem planu. W worktree `npm ci` i `npm run build -w anonimizator`. Wspólny katalog roboczy
   jest zakazany: build aplikacji bierze rdzeń ze źródeł, więc wciągnąłby cudze niezacommitowane zmiany.
2. Sesja zmienia wyłącznie pliki ze swojej listy. Commit z jawną listą ścieżek, nigdy `git add -A`.
3. Pliki wspólne, zakazane dla wszystkich i zostawione na etap scalania: `CHANGELOG.md`, `CLAUDE.md`,
   `ROADMAP.md`, `STATUS.md`, `README.md`, każdy `package.json`, `package-lock.json`, `biome.json`,
   `.gitignore`, `packages/core/src/index.ts`, `redact.ts`, `types.ts`, `index.test.ts` (poza blokiem
   zadania 5), `scripts/benchmark/dataset.mjs`, `scripts/benchmark/results.json`, `docs/BENCHMARK.md`,
   `apps/landing/**`, `docs/wydanie/**`.
4. Gdy zadanie wymaga pliku spoza listy: nie zmieniać. Dokończyć w swoich plikach, a potrzebną zmianę
   opisać w PR w sekcji „Na etap scalania”. Jeśli bez tego pliku zadania nie da się skończyć,
   zatrzymać się i zgłosić.
5. Wpis do CHANGELOG podaje się w opisie PR (sekcja „Wpis do CHANGELOG”), a nie w pliku. To wyjątek
   od reguły projektu „CHANGELOG w tym samym commicie”, tylko dla gałęzi `sprint/*`.
6. Po `node scripts/benchmark/run.mjs --check` zawsze
   `git restore docs/BENCHMARK.md scripts/benchmark/results.json`.
7. Repo jest sformatowane Biome (etap 0). Przed commitem `npx biome format --write <własne pliki>`,
   bez `npm run format` na całym repo.
8. Istniejących testów nie wolno usuwać, pomijać ani łagodzić. Gdy pada istniejąca asercja spoza
   listy, poprawia się kod, nie test. Nowe testy idą do nowego pliku `packages/core/src/<nazwa>.test.ts`.
9. Eksporty używane przez inne moduły tylko się dopisuje. Bez zmiany nazw, sygnatur i wyników:
   `normalizeSurnameKey`, `surnameBase`, `homographBase`, `isFirstNameLike`, `POLISH_FIRST_NAMES`,
   `COLLIDING_NAME_FORMS`, `NOUN_LIKE_FIRST_NAMES`, `HISTORIC_SURNAMES_GEN`,
   `RE_ADDRESS_ANCHOR_BEFORE`, `fastestMs`, `bestTimes`.
10. Kod rdzenia bez API nowszych niż Node 18 i Chrome 109 (lista w `apps/web/src/content.test.ts:469-539`).
11. Snapshot golden (`__snapshots__/redact-golden.test.ts.snap`) ma jednego właściciela: zadanie 1.
    Pozostałe go nie commitują. Zadanie 2: jeśli zmiana go rusza, opis w PR, a regeneracja po rebase
    przy scalaniu (po zadaniu 1). Zadanie 6: zawęzić poprawkę. W zadaniach 3, 4 i 5 zmiana golden to błąd.
12. Zadania 1, 2 i 6 (wykrywanie): jedna runda kontroli adwersarialnej na realistycznych pismach
    i sprawdzenie idempotencji, zgodnie z CLAUDE.md projektu.
13. Koniec sesji: push gałęzi i PR do `main` z sekcjami „Wpis do CHANGELOG”, „Na etap scalania”,
    „Wynik komendy weryfikacji”. Scalanie tylko na słowo właściciela.

## Zadanie 1: `sprint/01-osoby-inicjal`

**Cel.** Zapis „Imię X. Nazwisko” ma dawać jedną maskę osoby. Dziś: „Jan K. Nowak złożył wniosek.”
daje „Jan [IMIĘ I NAZWISKO] złożył wniosek.” (imię jawne), a „Przyznano Annie M. NOWAK zasiłek.”
daje „Przyznano [IMIĘ I NAZWISKO]. NOWAK zasiłek.” (nazwisko jawne).

**Przyczyna.** „K. Nowak” maskuje `passPersonSoloDict` (`person-triggers.ts:382-404`).
W `finalizePersons` domknięcie imienia (`closeNameBeforeMask`, `finalize.ts:948`) biegnie przed
wchłonięciem inicjału (`absorbInitialsAndParticles`, `finalize.ts:953`), więc imię zostaje.

**Pliki w zakresie.** `passes/finalize.ts`, `passes/person-triggers.ts`, nowy
`osoby-inicjal.test.ts`, snapshot golden (jako jedyny właściciel; oczekiwane: bez zmian).

**Pliki zakazane.** Lista wspólna oraz `passes/person-caps-ocr.ts`, `dict/names.ts`, `surnames.ts`
(zadanie 2, tylko import), `guards/eponyms.ts`, `passes/health.ts`.

**Kryteria akceptacji.**
- K1 (`finalize.ts`): po wchłonięciu inicjału ponawiane jest tylko `closeNameBeforeMask`, nie
  `absorbInitialsAndParticles`. Jedna maska `[IMIĘ I NAZWISKO]`, bez jawnego imienia, dla: „Jan K.
  Nowak złożył wniosek.”, „Wniosek złożyła Anna M. Kowalska.”, „dr Jan K. Nowak złożył wniosek.”,
  „Wniosek Jana K. Nowaka rozpatrzono.”, „Rozmawiałem z Janem K. Nowakiem.”, „Anna M. Kowalska-Nowak
  złożyła wniosek.”, „Jan Kazimierz K. Nowak”, „Kopia: Ewa K. Nowak” (`toBe` na pełnym wyniku).
- K2 (`passPersonGivenInitial`): „Przyznano Annie M. NOWAK zasiłek.” daje „Przyznano [IMIĘ
  I NAZWISKO] zasiłek.”; tak samo „Anna M. NOWAK złożyła wniosek.” i „Ewa K. Wilk-Nowak złożyła
  wniosek.”. W wyniku nie zostaje kropka inicjału ani nazwisko.
- K3 (`passPersonTrigger`): „Pan Jan K. Nowak złożył wniosek.” daje „Pan [IMIĘ I NAZWISKO] złożył
  wniosek.”, a z `{ pseudonyms: true }` jedną etykietę `[OSOBA-A]`. To samo dla „Pani Anna M. Kowalska”.
- K4: „Jan K. Nowak złożył wniosek. Jan Nowak potwierdził.” z pseudonimami daje dwa razy `[OSOBA-A]`.
- K5 (pułapki, wynik jak dziś): „A. Jan Kowalski złożył wniosek.” daje „A. [IMIĘ I NAZWISKO] złożył
  wniosek.”; „Szanowny P. Jan Kowalski”; „Firma Kowalski Sp. J. z siedzibą”; „Budmax Sp. K. Jan
  Kowalski”; „Mieszkam przy ul. Jana K. Nowaka 5.” daje „Mieszkam przy [ADRES].”; bez zmian zostają
  „Pomnik Jana P. II stoi.”, „Kurator R. Hyrc potwierdził”, „Szkoła im. A. Mickiewicza. A. Wnioski
  stron. B. Uzasadnienie.”. Idempotencja dla każdego przypadku z K1 do K4.
- K6: poza zakresem, przypięte w teście jako stan obecny albo `it.todo` z opisem: „J. K. Nowak”,
  „ANNIE M. NOWAK”, „Szkoła im. Jana K. Nowaka”, „Jan K.\nNowak”, „Jan K.Nowak”, „Załącznik A. Nowak”.
- K7: komentarz `person-triggers.ts:1238-1239` opisuje nowe miejsce reguły.
- K8: wszystkie testy rdzenia zielone, snapshot golden bez zmian, bramka benchmarku przechodzi.

**Komenda weryfikacji.**
```bash
npm run build -w anonimizator && npx vitest run --root packages/core src/osoby-inicjal.test.ts \
 && npm run test -w anonimizator \
 && git diff --exit-code -- packages/core/src/__snapshots__/redact-golden.test.ts.snap \
 && node scripts/benchmark/run.mjs --check \
 && git restore docs/BENCHMARK.md scripts/benchmark/results.json && npm run lint \
 && test -z "$(git diff --name-only main... | grep -vE '^packages/core/src/(passes/finalize\.ts|passes/person-triggers\.ts|osoby-inicjal\.test\.ts|__snapshots__/redact-golden\.test\.ts\.snap)$')"
```

**Ryzyka.**
- Ponowienie `absorbInitialsAndParticles` zamiast samego domknięcia łamie idempotencję
  (`idempotencja.test.ts:43-45`, pismo `s5_szkola-zdrowie_02`: „na klatce B. […]”).
- Reguła K2 musi wymagać nazwiska (dla złożeń sprawdzanego po członach, bo
  `surnameBase('wilk-nowak')` zwraca null). Inaczej „Ewa K. Wilk-Nowak” stanie się w całości jawne.
- Klucz pseudonimu ma pochodzić z nazwiska, nie z imienia.
- Zasięg zależy od słownika imion zadania 2 („Wiesława M. Nowak” zadziała dopiero po scaleniu obu).

## Zadanie 2: `sprint/02-osoby-wersaliki-odmiana`

**Cel.** Imię w przypadku zależnym i NAZWISKO wersalikami ma być zakryte także wtedy, gdy nazwisko
się odmienia z obocznością, jest formą żony albo imię wygląda jak rzeczownik. Dziś cała osoba jest
jawna w: „Przyznano Janowi SIKORZE zasiłek.”, „Przyznano Annie NOWAKOWEJ zasiłek.”, „Wniosek Marka
NOWAKA rozpatrzono.”, „Wniosek Róży NOWAK rozpatrzono.”, „Wniosek Wiesławy NOWAK rozpatrzono.”.

**Przyczyna.** Cztery bramki w `mixedObliquePair` i `obliqueGivenCases` (`person-caps-ocr.ts`):
brak oboczności w `homographBase` (rz/r, ni/n), `surnameBase` nie zna `-owa/-owej`, imiona z
`COLLIDING_NAME_FORMS` i `NOUN_LIKE_FIRST_NAMES` są odrzucane, a w słowniku imion nie ma „wiesława”.

**Pliki w zakresie.** `passes/person-caps-ocr.ts`, `dict/names.ts`, `surnames.ts`, nowy
`osoby-wersaliki-odmiana.test.ts`.

**Pliki zakazane.** Lista wspólna oraz `passes/finalize.ts`, `passes/person-triggers.ts` (zadanie 1),
`passes/health.ts`, snapshot golden, `regex-literals-table.ts`. Zapisów z inicjałem („Annie M.
NOWAK”) zadanie nie obsługuje: należą do zadania 1.

**Kryteria akceptacji.**
- K1: zdania z „Cel” oraz „Przyznano Marii SIKORZE zasiłek.”, „Przyznano Janowi WRONIE zasiłek.”,
  „Wniosek Marka KOWALSKIEGO rozpatrzono.” dają jedną maskę osoby, bez jawnego imienia (tryb zwykły
  i pseudonimów). Przykłady nie mogą kończyć się na parze, bo wtedy działa świadomy wyjątek tytułu.
- K2 (klasa, nie słowa): po jednym przykładzie spoza listy na klasę: „Janowi STACHURZE”, „Annie
  ZAREMBIE”, „Annie SOWIE”, „Janowi DUDZIE”, „z Anną NOWAKOWĄ”, „Bronisławy NOWAK”, „Jarosławy NOWAK”.
- K3 (dalej jawne): „Cena marka FIAT wzrosła.”, „Marka VOLVO została wybrana.”, „Ogród Róży WIATRÓW
  jest piękny.”, „Modlitwa ku Janowi CHRZCICIELOWI.”, „Przekazano Annie KOMENDZIE pismo.”,
  „Przekazano Janowi SĄDOWI pismo.”, „Przekazano Annie ŚRODZIE pismo.”, „Doręczono Marii WARSZAWIE”,
  „Modlitwa do Maryi KRÓLOWEJ Polski.”, „Hołd Józefowi PIŁSUDSKIEMU oddano.”, „Szkoła im. Jana PAWŁA
  II w Krakowie.”, „Przekazano Janowi ZUS pismo.”, „Wiesława przyszła do pracy.”.
- K4: „Przyznano Janowi SIKORZE zasiłek. Jan Sikora podziękował.” z pseudonimami daje dwa razy
  `[OSOBA-A]` (do `personMask` idzie forma bazowa, nie surowy wyraz).
- K5: nowe reguły działają tylko w ścieżce wersalików. Imię kolidujące i rzeczownikowe tylko przy
  nazwisku ze słownika `SURNAMES`, forma żony tylko od `SURNAMES` (pułapka „KRÓLOWEJ”).
- K6: `NOUN_LIKE_FIRST_NAMES` i `COLLIDING_NAME_FORMS` bez zmian (czyta je `health.ts`). Snapshot
  golden, `index.test.ts` i `regex-literals-table.ts` bez zmian.

**Komenda weryfikacji.**
```bash
npm run build -w anonimizator && npx vitest run --root packages/core src/osoby-wersaliki-odmiana.test.ts \
 && npm run test -w anonimizator && npm run test -w anonimizator-web \
 && git diff --exit-code -- packages/core/src/__snapshots__ packages/core/src/index.test.ts packages/core/src/regex-literals-table.ts \
 && node scripts/benchmark/run.mjs --check \
 && git restore docs/BENCHMARK.md scripts/benchmark/results.json && npm run lint \
 && test -z "$(git diff --name-only main... | grep -vE '^packages/core/src/(passes/person-caps-ocr\.ts|dict/names\.ts|surnames\.ts|osoby-wersaliki-odmiana\.test\.ts)$')"
```

**Ryzyka.**
- Globalna zmiana `homographBase` albo `surnameBase` rozlewa się na ok. 20 miejsc wywołań
  i na aplikację (`apps/web/src/corrections.ts:11`). Dlatego tylko lokalny pomocnik albo nowa funkcja.
- Dopisanie wszystkich żeńskich form na „-sława” do słownika zmienia golden („Władysława Andersa”)
  i może złamać `index.test.ts:21493`. Bezpieczniej: reguła dopełniacza albo samo „wiesława”.
- Listy świadomych wyjątków w `index.test.ts:21905-22003` muszą dalej przechodzić bez edycji.
- Poza zakresem: homograf po imieniu kolidującym („Marka WILKA”), rozjazd pseudonimów w zwykłym
  zapisie („Jan Sikora” i „Janowi Sikorze”).

## Zadanie 3: `sprint/03-bilans`

**Cel.** Narzędzie porównujące zakrywanie między dwiema wersjami rdzenia na 370 pismach z `test-data`
i 914 zdaniach benchmarku: ile wierszy bez zmian, więcej zakryte, mniej zakryte, inny znacznik,
mieszane. To raport przed wydaniem, nie bramka (ROADMAP poz. 9, dotąd robione poza repo).

**Pliki w zakresie.** `scripts/bilans/**` (nowe: `bilans.mjs`, `porownanie.mjs`,
`porownanie.test.mjs`, `README.md`). Wynik pośredni w `scripts/bilans/dist/` (już ignorowane),
raport na stdout albo do `test-data/wyniki/bilans/` (ignorowane).

**Pliki zakazane.** Lista wspólna oraz `.github/workflows/ci.yml` (zadanie 5), `docs/WYDANIE.md`
(zadanie 4), `scripts/benchmark/run.mjs` (nie importować, zapisuje pliki; brać `buildDataset`
z `dataset.mjs`).

**Kryteria akceptacji.**
- `node scripts/bilans/bilans.mjs --od v0.50.0 --do v0.51.0` buduje oba rdzenie z tagów przez
  `git show` i esbuild (jest w repo, wzór w `scripts/eval`), bez `git checkout` i `git stash`.
  Po przebiegu `git status --porcelain` jest pusty.
- `--do robocze` buduje bieżący rdzeń tym samym potokiem ze źródeł, nie z `dist`.
- Tożsamość: `--od v0.51.0 --do v0.51.0` i `--od v0.51.0 --do robocze` na czystym `main` dają 0 zmian.
- Porównanie liczone na wierszach oryginału, nie wyniku (w 21 pismach liczba wierszy wyniku jest
  inna, 34 maski obejmują koniec wiersza). Nieudane dopasowanie wyniku do wejścia to błąd z nazwą
  pliku, nie ciche pominięcie.
- Raport: liczby na kategorię i zbiór, do 5 przykładów na kategorię (plik:wiersz, oryginał, stary
  i nowy wynik). Kod wyjścia 0 poza błędem technicznym.
- `porownanie.test.mjs` bez gita, esbuilda i `test-data`: wyrównanie (maska na początku, na końcu,
  dwie obok siebie, wielowierszowa, powtórzony literał) i każda z 5 kategorii.
- Lint czysty, pełny przebieg dwóch rdzeni poniżej 60 s.

**Komenda weryfikacji.**
```bash
npm run build -w anonimizator && node --test scripts/bilans/porownanie.test.mjs \
 && npx biome lint scripts/bilans \
 && node scripts/bilans/bilans.mjs --od v0.51.0 --do v0.51.0 \
 && node scripts/bilans/bilans.mjs --od v0.51.0 --do robocze \
 && node scripts/bilans/bilans.mjs --od v0.50.0 --do v0.51.0 \
 && test -z "$(git status --porcelain)"
```

**Ryzyka.**
- `redactPII` nie zwraca pozycji, więc zakresy trzeba odtworzyć wyrównaniem. Proste dopasowanie
  zachłanne może się mylić, gdy tekst po masce występuje też w zakrytym fragmencie.
- Starsze tagi mogą inaczej normalizować odstępy. Normalizacja wejścia musi być wspólna.
- Raport cytuje pisma (zmyślone), ale nie trafia do repo.
- Poza zakresem: tryb pseudonimów, raport HTML, korpus ataków, wpięcie testu w CI (etap scalania).

## Zadanie 4: `sprint/04-npm-z-ci`

**Cel.** Publikacja `anonimizator`, potem `parawan`, z GitHub Actions przy tagu `v*`, przez
zaufanego wydawcę npm (OIDC, bez tokenów i bez 2FA przy każdym wydaniu). Wersja już obecna
w rejestrze jest pomijana. Dziś rejestr ma 0.29.13, repo 0.33.0.

**Pliki w zakresie.** `.github/workflows/npm.yml` (nowy, nazwa stała), `scripts/release/npm-wersje.mjs`
i `scripts/release/npm-wersje.test.mjs` (nowe), `docs/WYDANIE.md`.

**Pliki zakazane.** Lista wspólna oraz `.github/workflows/ci.yml` (zadanie 5),
`.github/workflows/release.yml`, manifesty paczek.

**Kryteria akceptacji.**
- `npm-wersje.mjs` czyta nazwę i wersję obu paczek, pyta rejestr osobno o każdą i zwraca plan
  `{nazwa, wersja, akcja: publikuj | pomiń}`. Brak wersji (404) odróżnia od błędu sieci i 5xx
  (błąd kończy kodem różnym od 0, nigdy cichym „pomiń” ani „publikuj”).
- Kolejność: rdzeń, potem `parawan`. Gdy rdzeń się nie opublikuje, `parawan` nie startuje.
  Ponowne uruchomienie publikuje tylko brakującą paczkę.
- Tag aplikacji bez nowej wersji rdzenia: obie akcje „pomiń”, job zielony, bez `npm publish`.
- Wersja z myślnikiem (np. `0.34.0-rc.1`) wychodzi z `--tag next`.
- Workflow: Node 24 (npm co najmniej 11.5.1, sprawdzane w pierwszym kroku), `id-token: write` tylko
  w jobie publikującym, bez cache npm, bez sekretów, bez `--provenance` (dodawane automatycznie).
  Publikacja tylko z `refs/tags/v*`. `workflow_dispatch` i `pull_request` (filtr ścieżek) to zawsze
  próba: plan i `npm publish --dry-run`. Job na PR uruchamia też `npm-wersje.test.mjs`, więc test
  biegnie w CI bez zmiany `ci.yml`.
- Bramka przed publikacją: `npm ci`, build i testy rdzenia.
- `docs/WYDANIE.md`: punkt o npm opisuje `npm.yml`, nowa sekcja „Właściciel: zaufany wydawca npm”
  (kroki dla obu paczek, reguła 2 dni, dozwolona akcja „npm publish”, co zrobić z `0.0.0-stage`).
- Kryterium ukończenia sesji: testy zielone, próba na PR pokazuje plan „anonimizator 0.33.0 publikuj,
  parawan 0.33.0 publikuj”, nic nie trafia do rejestru. Prawdziwa publikacja nie jest częścią sesji.

**Komenda weryfikacji.**
```bash
node --test scripts/release/npm-wersje.test.mjs && npx biome lint scripts/release \
 && node scripts/release/npm-wersje.mjs --proba \
 && npm pack --dry-run --json --ignore-scripts -w anonimizator -w parawan \
 && gh pr checks   # job próby z npm.yml zielony
```

**Ryzyka.**
- Zaufany wydawca wymaga ręcznej konfiguracji na npmjs.com dla każdej paczki i wygasa, jeśli w 2 dni
  nie będzie udanej publikacji. Konfigurować tuż przed tagiem.
- Nie sprawdzono: OIDC z `npm publish -w` (bezpieczniej `working-directory`), czy `--dry-run`
  uruchamia `prepublishOnly`, wpływ `registry-url` z setup-node. Rozstrzygnie pierwszy prawdziwy przebieg.
- Tag `v0.51.0` wskazuje commit bez `npm.yml`, więc 0.33.0 nie przejdzie przez nowy workflow.
  Pierwsza publikacja z CI to wersja rdzenia wydana po sprincie.
- Składni workflow nie da się sprawdzić lokalnie, sprawdzi ją przebieg na PR.

## Zadanie 5: `sprint/05-ci-node-test-czasu`

**Cel.** CI bez losowych porażek i z uczciwym zakresem wersji Node: job `test` na Node 22, testy
rdzenia w macierzy Node 20 i 24, test dymny CLI na Node 18 (paczka deklaruje `node >=18`).
Naprawa testu czasu „podpis: formuła pożegnalna z długim odstępem w czasie liniowym”.

**Przyczyna porażek testu.** Wzorzec jest liniowy (0,4 ms przy 40 tys. spacji, także w emulacji
Node 20), a na CI wychodziło ponad 100 ms. Test buduje w mierzonym oknie napisy po 40 i 80 tys.
znaków (`index.test.ts:15098-15099`), więc pomiar łapie alokację i odśmiecanie pod obciążeniem.
Hipoteza z pomiarów, niepotwierdzona na Node 20.

**Pliki w zakresie.** `.github/workflows/ci.yml`, `.github/dependabot.yml`,
`packages/core/src/index.test.ts` (wyłącznie blok tego jednego testu, ok. wierszy 15091-15112).

**Pliki zakazane.** Lista wspólna oraz `pomiar-czasu.ts` (zmiana estymatora działa na 14 testów
i wymaga osobnej kontroli, zostaje w backlogu), `passes/person-vocative.ts` (wzorzec nie jest
przyczyną), manifesty (`engines` siedzi też w lockfile).

**Kryteria akceptacji.**
- `ci.yml`: job `test` na Node 22 buduje rdzeń i robi resztę jak dziś, bez testów rdzenia. Nowy job
  rdzenia z macierzą `[20, 24]`: `npm ci`, build, testy rdzenia. Test dymny na Node 18: dist
  zbudowany na nowszym Node, potem przełączenie na 18 (bez `npm ci` na 18) i
  `echo 'Jan Kowalski, PESEL 44051401359, tel. 600 100 200' | node packages/core/bin/anonimizator.js`
  wypisuje `[IMIĘ I NAZWISKO], PESEL [PESEL], tel. [TELEFON]`.
- Komentarze w `ci.yml` i `dependabot.yml` opisują nowy stan.
- Test czasu: napisy budowane poza mierzonym oknem, rozgrzewka na pełnym rozmiarze, próg 100 ms bez
  zmian. W `index.test.ts` zmienia się tylko ten blok.
- Stabilność: 20 kolejnych uruchomień testu przy 3 równoległych przebiegach testów rdzenia w tle,
  0 porażek. Czułość: tymczasowo przywrócony wzorzec kwadratowy (bez commita) pada za każdym razem.
- Na gałęzi co najmniej 5 zielonych przebiegów joba rdzenia na Node 20, bez porażki testu czasu.
- Wynik rdzenia bez zmian: testy rdzenia i web zielone, snapshot golden nietknięty.

**Komenda weryfikacji.**
```bash
npm run lint && npm run build -w anonimizator && npm run test -w anonimizator \
 && npx tsc -p apps/web/tsconfig.json && npm run test -w anonimizator-web \
 && git diff --exit-code -- packages/core/src/__snapshots__ \
 && (cd packages/core && for i in $(seq 20); do npx vitest run src/index.test.ts -t 'formuła pożegnalna' >/dev/null || echo FAIL $i; done) \
 && test -z "$(git diff --name-only main... | grep -vE '^(\.github/workflows/ci\.yml|\.github/dependabot\.yml|packages/core/src/index\.test\.ts)$')" \
 && gh run list --workflow ci.yml --branch sprint/05-ci-node-test-czasu --limit 6 --json conclusion,attempt
```

**Ryzyka.**
- Przyczynę widać tylko na CI, więc potwierdzenie wymaga kilku przebiegów. Jeśli test dalej pada,
  następny krok (czas procesora wątku w `pomiar-czasu.ts`) idzie do backlogu, nie do tej sesji.
- Nie sprawdzono, czy setup-node dalej udostępnia Node 18.
- Bramka benchmarku i pliki wydania przechodzą z Node 20 na 22. Wynik jest deterministyczny,
  ale zmiana nie była uruchamiana.
- Komentarze o „jobie CI na Node 20” w 6 plikach spoza listy zostają nieaktualne do etapu scalania.

## Zadanie 6: `sprint/06-zdrowie-przyczyna`

**Cel.** Choroba po przyimku przyczynowym ma być zakryta przy konkretnej osobie także wtedy, gdy
w zdaniu stoi słowo „świadczenie”. Dziś „Przyznano Annie Kowalskiej świadczenie z powodu nerwicy.”
daje „Przyznano [IMIĘ I NAZWISKO] świadczenie z powodu nerwicy.”, a to samo zdanie z „zasiłek” jest
zakryte. Pomiar: 6 przyimków i 10 rozpoznań, ze „świadczenie” zawsze jawne. W pismach testowych
takiego zdania nie ma, więc ewaluacja tej luki nie widzi.

**Przyczyna.**
- (a) Stała `PROVIDER` (`health.ts:1627`) ma rozpoznawać usługodawcę („świadczy usługi”), ale rdzeń
  `świadcz` z dowolną końcówką pasuje też do rzeczownika „świadczenie”. `providerRel` (wołane
  w `eventAnchor`, `health.ts:3268`, i `medicalPersonContext`, `health.ts:6273`) uznaje wtedy zdanie
  za opis usługodawcy i odsłania chorobę, zanim zadziała osoba z nazwy.
- (b) „Zasiłek przyznano z uwagi na nerwicę strony.” jest jawne z innego powodu: `eventAnchor`
  (`health.ts:3311`) skleja tekst sprzed i zza wyciętej choroby, więc „na” albo „z” z przyimka staje
  przed „strony” i trafia w wykluczenie pomyślane dla „na stronie”.

**Pliki w zakresie.** `passes/health.ts` (tylko te dwa miejsca), nowy `zdrowie-przyczyna.test.ts`.

**Pliki zakazane.** Lista wspólna oraz `zdrowie.test.ts`, snapshot golden, `regex-literals-table.ts`
(przy tej poprawce regeneracja nie jest potrzebna; jeśli test tablicy pada, zmiana wyszła poza
zakres), `passes/sensitive.ts`, pliki zadań 1 i 2.

**Kryteria akceptacji.**
- K1 (a): w ramie „Przyznano Annie Kowalskiej świadczenie <przyimek> <choroba>.” dla 6 przyimków
  (z powodu, z uwagi na, ze względu na, w związku z, na skutek, wskutek) wynik jest taki sam jak
  dla tej samej ramy ze słowem „zasiłek” (porównanie strukturalne, nie lista napisów).
- K2 (a): nazwa choroby albo leczenia zastąpiona przez `[DANE O ZDROWIU]` w: „Annie Kowalskiej
  przyznano świadczenie z uwagi na cukrzycę.”, „Odmówiono Annie Kowalskiej świadczenia ze względu na
  nerwicę.”, „Pani Anna Kowalska korzysta ze świadczeń w związku z depresją.”, „Wnioskodawczyni
  pobiera świadczenie z powodu nerwicy.”, „Synowi przyznano świadczenie z powodu autyzmu.”, „Pan Jan
  Nowak otrzymał świadczenie z ZUS z powodu nerwicy.”, „Przyznano Annie Kowalskiej świadczenie
  w związku z leczeniem onkologicznym.”.
- K3 (b): „Zasiłek przyznano z uwagi na nerwicę strony.” daje „Zasiłek przyznano z uwagi na [DANE
  O ZDROWIU] strony.”; tak samo „w związku z nerwicą strony” i wersja ze „Świadczenie”.
- K4 (usługodawca dalej jawny, wynik jak dziś): „Pan Jan Nowak jest świadczeniodawcą terapii
  depresji.”, „Pan Jan Nowak, świadczeniodawca leczenia uzależnień, złożył ofertę.”, „Pani Anna
  Kowalska świadcząca usługi z zakresu terapii depresji złożyła ofertę.”, „Ośrodek świadczy usługi
  całodobowej opieki pielęgniarskiej.”, „Fundacja świadczy pomoc osobom z powodu depresji.”,
  „Pan Nowak świadczy usługi opiekuńcze z powodu depresji podopiecznych.”.
- K5 (przepis, statystyka, warunek, nagłówek dalej jawne): „Świadczenie z powodu choroby zawodowej
  przysługuje pracownikowi.”, „Świadczenie przysługuje osobie, która nie pracuje z powodu nerwicy.”,
  „W 2025 r. przyznano 120 świadczeń z powodu chorób nowotworowych.”, „Według danych ZUS świadczenia
  z powodu depresji pobiera 12 tys. osób.”, „Liczba świadczeń z powodu depresji wzrosła o 20 proc.”,
  „Jeżeli świadczenie przyznano z powodu nerwicy, organ może je cofnąć.”, „Rozdział 3. Świadczenia
  z powodu niepełnosprawności.”, „Gmina wypłaca świadczenia z powodu depresji mieszkańców.”.
- K6 (inne znaczenie dalej jawne): „Spadek sprzedaży z powodu depresji gospodarczej.”, „Świadczenie
  wstrzymano z powodu awarii systemu.”, „Wniosek o zasiłek z uwagi na nerwicę opublikowano na
  stronie internetowej urzędu.”, „Zasiłek przyznano z uwagi na nerwicę, z drugiej strony brak dochodu.”.
- K7: idempotencja każdego przypadku. Istniejące pliki testów bez edycji, snapshot golden bez zmian
  (jeśli się zmienia, zawęzić poprawkę, nie aktualizować), tablica literałów bez regeneracji.

**Komenda weryfikacji.**
```bash
npm run build -w anonimizator \
 && npx vitest run --root packages/core src/zdrowie-przyczyna.test.ts src/zdrowie.test.ts src/dane-szczegolne.test.ts src/idempotencja.test.ts src/regex-literals-table.test.ts src/redact-golden.test.ts \
 && npm run test -w anonimizator \
 && git diff --exit-code -- packages/core/src/__snapshots__ packages/core/src/regex-literals-table.ts \
 && node scripts/benchmark/run.mjs --check \
 && git restore docs/BENCHMARK.md scripts/benchmark/results.json && npm run lint \
 && test -z "$(git diff --name-only main... | grep -vE '^packages/core/src/(passes/health\.ts|zdrowie-przyczyna\.test\.ts)$')"
```

**Ryzyka.**
- Zawężenie rdzenia nie może wyciąć „świadczeniodawcy” (pierwsza propozycja poprawki to robiła
  i zakrywałaby usługodawcę). Stąd K4.
- Rozdzielenie tekstu w (b) zmienia zasięg wzorca osoby trzeciej. Bezpieczniejszy wariant: skleić
  oba kawałki neutralnym znacznikiem zamiast spacji.
- Skutek znany z symulacji (podstawienie „zasiłek”), nie z przebiegu po zmianie. Rozstrzygną testy.
- Zadanie nie naprawia sąsiednich wycieków, opis PR nie może tego obiecywać: zdania bez osoby
  („Niezdolność do pracy z powodu nerwicy trwa od 2022 r.”), „świadczenie wspierające ze względu na
  stwardnienie rozsiane”, „opieka nad synem chorym na autyzm”, „dodatek z powodu nerwicy”,
  „dofinansowanie”, „specjalistyczne usługi”, zaimek „jej”, „otyłość” i „bezsenność” spoza słownika.
  Wszystko to idzie do backlogu.

## Etap 0, przed utworzeniem gałęzi (zrobiony 2026-12-10)

1. Scalona gałąź `origin/docs/handoff-2026-12-09` (CLAUDE.md i `docs/handoff-2026-12-09.md`).
2. Scalony PR #44 Dependabota (Biome 2.6.10, Playwright 1.65.2, Vite 8.4.1), potem `npm ci` i pełne
   testy na `main`: zielone. Wszystkie sesje startują z tych samych narzędzi.
3. Jednorazowe formatowanie Biome osobnym commitem (134 pliki, Backlog 23). Zbudowany plik aplikacji
   i strony ma tę samą sumę co przed formatowaniem. `index.test.ts` urósł ponad 1 MiB, czyli ponad
   domyślny limit Biome, więc `biome.json` dostał `files.maxSize` 2 MiB (inaczej linter i formatter
   pomijałyby ten plik). Sprawdzanie formatowania w CI zostaje na etap scalania.

## Etap scalania (po sprincie, jedna sesja)

Kolejność: 5 (naprawia CI dla reszty), 3, 4, 1 (właściciel golden), 2 (rebase, golden bez `-u`,
w razie zmiany regeneracja i przegląd diffu), 6 (to samo). Po każdym scaleniu pełne testy,
build, e2e i bramka benchmarku.

Potem jeden commit etapu scalania:
- `ci.yml`: wiersz `node --test scripts/bilans/porownanie.test.mjs` (test z zadania 4 biegnie z `npm.yml`).
- `docs/WYDANIE.md`: krok „bilans przed tagiem” z opisu PR zadania 3.
- Bilans `v0.51.0` do `robocze`: każdy wiersz „mniej zakryte” wyjaśniony przed wydaniem.
- Wspólna kontrola osób: oba nowe pliki testów zadań 1 i 2 razem, sprawdzenie, że „Annie M. NOWAK”
  nie dostaje dwóch masek.
- Wersje (rdzeń i `parawan` ta sama, aplikacja, landing), `npm install --package-lock-only`.
- Benchmark bez `--check`, liczby przepisane do `README.md`, `apps/landing/index.html`
  i `docs/wydanie/DLA-IOD-I-IT.txt` (pilnują tego testy).
- CHANGELOG z wpisów z PR (z linią „Pilność:”, zadania 1, 2 i 6 zamykają wycieki), ROADMAP (poz. 4,
  6, 9, nagłówek dalej mówi o v0.49.0), STATUS, CLAUDE.md (Backlog 4, 15, 23, 25).
- Komentarze o „jobie CI na Node 20” w 6 plikach, decyzja o `engines` (Node 18 albo 20).

## Poza sprintem (z powodem)

- Aplikacja: Ctrl+P przed wczytaniem silnika drukuje „Brak wyniku”, linki do szablonów zgłoszeń
  w karcie „Ograniczenia”. Sprawdzone i gotowe do wzięcia (wymaga też `apps/web/src/style.css`),
  ale to rzadki przypadek bez wycieku. Pierwszy kandydat następnego sprintu.
- Zdrowie, reszta po zadaniu 6 (lista w jego ryzykach): wymaga nowego sygnału zdarzenia bez osoby
  albo słownika, a audyty takich reguł dotąd nie zbiegały.
- Dane o wyrokach: „warunkowo zwolniony z dniem … z Zakładu Karnego” jawne (`passes/sensitive.ts`).
- Imię i nazwisko złamane końcem wiersza po roli („Wnioskodawca Krzysztof\nWierzbowski”).
- Z zadania 1: „J. K. Nowak” (przypięte testem, „W. P.” bywa „Wielmożny Pan”), „ANNIE M. NOWAK”,
  patron z inicjałem.
- Numer z błędnym znacznikiem (`[TELEFON]` zamiast REGON albo numeru wpisu) i loginy techniczne:
  dane są zakryte albo dotyczą zgłoszeń IT, niska wartość.
- Estymator czasu wątku w `pomiar-czasu.ts`, nowa kotwica czasu startu dla v0.51.0, pdf.js nowszy
  niż 6.1, podział `index.test.ts` (22 022 wiersze) i `health.ts` (7 084), formatowanie w CI.

## Decyzje przyjęte w planie

1. Zadanie 6 to zdrowie, nie druk w aplikacji. Krytyk wyboru wskazał druk jako najsłabsze ogniwo,
   a jawna choroba przy nazwanej osobie to dana z art. 9 RODO w zdaniu typowym dla decyzji socjalnej.
2. Granica zadań 1 i 2: każdy zapis z inicjałem należy do zadania 1.
3. npm: publikacja tylko z tagu. 0.33.0 nie wychodzi, pierwszą wersją z CI jest wersja po sprincie.
4. Node 20 zostaje w macierzy CI, decyzja o `engines` na etapie scalania.
5. CHANGELOG w opisie PR zamiast w pliku: wyjątek od reguły projektu, zapisany w CLAUDE.md.

## Co zostaje dla właściciela

1. Słowo na scalenie gałęzi sprintu do `main` (etap scalania).
2. Po zadaniu 4: konfiguracja zaufanego wydawcy na npmjs.com dla obu paczek, najwyżej 2 dni przed
   tagiem (kroki będą w `docs/WYDANIE.md`).
