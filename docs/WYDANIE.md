# Wydanie Parawana: lista kontrolna

Lista dla jednej osoby, która wydaje nową wersję. Część pierwsza da się sprawdzić automatem
(także agentem), część druga wymaga właściciela i jego komputera z Windows, Wordem i czytnikiem
ekranu. Opis wydania, JAK-UZYC.txt, DLA-IOD-I-IT.txt i SHA256SUMS.txt powstają same
w `release.yml` z szablonów w `docs/wydanie/` (`scripts/release/render-docs.mjs`).

## 1. Przed tagiem (automat)

1. Gałąź scalona na `main`, CI zielone, w katalogu roboczym tylko zmiany tego wydania.
2. Pełna bramka z `CLAUDE.md` i E2E:

   ```bash
   npm ci
   npm run lint
   npm run build -w anonimizator && npm run test -w anonimizator
   npx tsc -p apps/web/tsconfig.json && npm run test -w anonimizator-web
   npm run build -w anonimizator-web
   npx tsc -p apps/landing/tsconfig.json && npm run build -w parawan-landing
   node scripts/e2e/csp.mjs && node scripts/e2e/zakazane-api.mjs
   node scripts/benchmark/run.mjs --check
   npm run e2e
   ```

   Benchmark nadpisuje `docs/BENCHMARK.md` i `scripts/benchmark/results.json`. Jeśli wydanie
   nie zmienia detekcji, przywróć je: `git checkout -- docs/BENCHMARK.md scripts/benchmark/results.json`.
   Bilans zakrywania wobec poprzedniego wydania (raport, nie bramka): sekcje „mniej zakryte”
   i „mieszane” przeczytać w całości, każdy wiersz „mniej zakryte” wyjaśnić przed tagiem:

   ```bash
   node scripts/bilans/bilans.mjs --od <poprzedni tag> --do robocze --przyklady 20 --zapisz
   ```
3. Stare i inne przeglądarki: `gh workflow run zgodnosc.yml` (Chromium 109, Edge na Windows,
   Firefox, LibreOffice) i zielony wynik. Gdy workflow nie przechodzi z powodów
   infrastruktury, ręcznie skryptami z `scripts/e2e/manual/` (opis w jego `README.md`):
   Chromium 109 (`pobierz-przegladarki.mjs`, potem `PARAWAN_CHROMIUM=… npm run e2e`)
   i Firefox ESR 115 (`ffprobe.mjs` z `?demo` i `?pdftest`).
4. Nowe kontrolki w tym wydaniu: migawka drzewa dostępności (Playwright `ariaSnapshot`)
   dołączona do opisu PR, np.:

   ```bash
   node --input-type=module -e "
   import { chromium } from 'playwright';
   import { pathToFileURL } from 'node:url';
   const b = await chromium.launch();
   const p = await b.newPage();
   await p.goto(pathToFileURL('apps/web/dist/index.html').href + '?demo');
   console.log(await p.locator('main').ariaSnapshot());
   await b.close();"
   ```

5. `CHANGELOG.md`: `[Unreleased]` staje się sekcją `## vX.Y.Z — RRRR-MM-DD` z datą tagu, nad nią zostaje
   pusta `## [Unreleased]`, a na końcu pliku dochodzi odnośnik porównania. Sekcja ma linię `Pilność: zwykła`, `zalecana`
   albo `pilna` (pilna: poprawka zamyka wyciek danych, czyli Parawan zasłania coś, co wcześniej przepuszczał,
   albo tekst mógł opuścić kartę). Najpierw
   to, co zmienia się dla urzędnika, potem szczegóły. Bez tej linii `render-docs.mjs`
   zatrzymuje wydanie.
6. Wersja w `apps/web/package.json`, ta sama w `apps/landing/package.json` (wiersz „Wersja” w metryczce pliku na stronie),
   i w `packages/core/package.json`, jeśli zmienia się rdzeń.
   Nowa wersja rdzenia to ta sama wersja w `packages/parawan/package.json` (pole `version`
   i zależność `anonimizator`). Zgodność obu paczek pilnuje `packages/core/src/paczki-npm.test.ts`.
   Do npm obie paczki wysyła przy tagu `.github/workflows/npm.yml` (job `publikacja`), najpierw
   rdzeń, potem `parawan`, przez zaufanego wydawcę npm, czyli bez tokenu npm i bez kodu 2FA.
   Plan układa `scripts/release/npm-wersje.mjs`: pyta rejestr o wersję z `package.json` każdej
   paczki i publikuje tę, której tam nie ma. O publikacji decyduje więc stan rejestru, a nie to,
   czy tag zmienia wersję rdzenia: tag, przy którym obie wersje są już w rejestrze, kończy się
   zielono bez publikacji, a tag samej aplikacji publikuje, gdy rejestr jest w tyle za
   repozytorium. Ponowne uruchomienie po błędzie wysyła tylko brakującą paczkę. Gdy rdzeń się
   nie opublikuje, `parawan` nie startuje. Wersja z myślnikiem (np. `0.34.0-rc.1`) dostaje
   znacznik `next`, `latest` zostaje bez zmian.
   Przed każdym tagiem plan na commicie tagu, na zbudowanym rdzeniu:

   ```bash
   node scripts/release/npm-wersje.mjs           # co wyjdzie: publikuj albo pomiń
   node scripts/release/npm-wersje.mjs --proba   # plan i npm publish --dry-run, nic nie wychodzi
   ```

   „pomiń” przy obu paczkach: tag niczego nie publikuje. „publikuj” przy którejś: przed tagiem
   musi działać zaufany wydawca npm. Dopóki z CI nie wyszła żadna publikacja, oznacza to
   konfigurację z części „Właściciel: zaufany wydawca npm” założoną najwyżej 2 dni przed tagiem.

   **Pierwszy tag po scaleniu `npm.yml`** (stan z 2026-12-19; akapit do usunięcia po pierwszej
   publikacji z CI). Rejestr ma 0.29.13, repozytorium 0.34.1. Pierwszy tag `v*`, jakikolwiek,
   także samej aplikacji, opublikuje więc obie paczki w wersji z `package.json` na commicie tagu:
   0.34.1 albo nowszej, jeśli wcześniej podbito wersję rdzenia. Konfigurację obu paczek trzeba
   więc założyć najwyżej 2 dni przed tym tagiem, niezależnie od jego rodzaju. Bez niej job
   `publikacja` padnie z ENEEDAUTH (opis w części „Właściciel: zaufany wydawca npm”), a wydanie
   aplikacji z `release.yml` przejdzie bez zmian, bo to osobny workflow.

   Ta sama próba biegnie w `npm.yml` na PR, który zmienia workflow, skrypt albo manifesty
   paczek, i ręcznie: `gh workflow run npm.yml --ref main`. Próba w CI nie ma tokenu, więc npm
   ostrzega w niej „This command requires you to be logged in … (dry-run)”. To oczekiwane.
   Awaryjnie, gdy CI nie może publikować: z komputera właściciela z 2FA
   `npm publish -w anonimizator`, potem `npm publish -w parawan`.
7. Próba wydania na `main`, bez publikacji:

   ```bash
   gh workflow run release.yml --ref main -f dry_run=true
   gh run watch
   ```

   Przebieg ma być zielony; w podsumowaniu są sumy i opis wydania, w artefakcie
   `pliki-wydania` gotowe pliki. Próba nie tworzy wydania ani atestacji.
8. Scalenie na `main` i tag tego samego dnia: push na `main` ze zmianą w `apps/landing` albo
   `ROADMAP.md` od razu wdraża stronę z numerem z manifestu, a plik do pobrania bierze się
   z najnowszego wydania. Bez tagu strona pokazywałaby nową wersję, a dawała poprzednią.
   Commit z jawną listą plików (`git add <ścieżki>`, nigdy `git add -A`), adnotowany tag
   `git tag -a vX.Y.Z -m "Parawan X.Y.Z"`, `git push origin main vX.Y.Z`.

### Rozmiar i czas startu

Rozmiaru pliku nie pilnuje żadna wymyślona liczba (do 2026-11-15 był to `MAX_WEB_BYTES` =
2 600 000 B). Są trzy bramki, każda z powodem:

- **Sufit pocztowy** (`smoke.test.mjs`, w `npm run e2e`): plik ≤ 7 120 614 B, czyli tyle, by
  załącznik w base64 z wierszami MIME (RFC 2045) i 256 000 B na treść maila (założenie) zmieścił
  się w domyślnym limicie wiadomości Exchange on-premises 10 MB
  (https://learn.microsoft.com/en-us/exchange/mail-flow/message-size-limits). Chroni tylko to,
  że plik w ogóle dojdzie mailem.
- **Skład pliku** (`sklad.test.mjs`, w `npm run e2e`): bez duplikatów modułów, z `node_modules`
  tylko `pdfjs-dist` i `fflate`, pdf.js nie większy niż jego `*.min.mjs` tej samej wersji, a każdy
  duży URI `data:` to jeden z fontów z `apps/web/src/fonts`. Łapie przypadkową drugą kopię kodu albo
  zasobu. Bajty po minifikacji liczy wtyczka `apps/web/build/sklad.ts` z mapy źródeł
  (`apps/web/dist/sklad.json`, nie trafia do wydania).
- **Czas startu** (`npm run perf`, job `start` w `ci.yml`): przy CPU ×4 (model Lighthouse
  urządzenia średniej klasy) LCP ≤ 2 500 ms (próg „dobry” z https://web.dev/articles/lcp)
  i „gotowe” ≤ 5 000 ms (RAIL, https://web.dev/articles/rail), plus próg względny wobec kotwicy,
  czyli wydania z `scripts/perf/kalibracja.json`. Chroni wygodę urzędnika na słabym komputerze. Opis modelu: `scripts/perf/README.md`.
  Job jest nieblokujący (`continue-on-error: true`), dopóki nie ma pomiaru zmienności (CV) na
  runnerach GitHuba: po ok. 10 przebiegach PR z CV ≤ 5% usuń `continue-on-error` z joba `start`;
  przy większym CV ustaw `MAX_RATIO = 1 + 4×CV` w `scripts/perf/start.mjs` albo usuń próg
  względny. 10 przebiegów, 5% i 4×CV to założenia (margines co najmniej 4 odchyleń
  standardowych); uzasadnienie w `scripts/perf/README.md`, „Zmienność (CV)”.

Po wydaniu (krok kalibracji): zmierz nowe wydanie na komputerze odniesienia i przestaw kotwicę.

```bash
gh release download vX.Y.Z -p Parawan.html -D /tmp/kotwica
node scripts/perf/start.mjs /tmp/kotwica/Parawan.html --rate 1 --runs 11 --json
node scripts/perf/start.mjs /tmp/kotwica/Parawan.html --rate 4 --runs 11 --json
sha256sum /tmp/kotwica/Parawan.html
```

Mediany wpisz do `scripts/perf/kalibracja.json`: `kotwica` (tag), `sha256`, `data`, `metoda`
(z wyniku), `gotowe_x1_ms` (z ×1), `ui_x4_ms`, `lcp_x4_ms`, `gotowe_x4_ms` (z ×4). Wydanie, które
już rozgrzewa silnik przy starcie i ma znaczniki `performance.mark` (każde po v0.47.0), dostaje
`"porownanie": ["ui", "lcp", "gotowe"]`. Pominięcie kroku nie psuje bramki: próg względny mierzy
wtedy zmiany od starszego wydania, co jest ostrzejsze.

Gdy komputer odniesienia jest obciążony (poprzednia kotwica ×1 wychodzi wyraźnie powyżej
`gotowe_x1_ms`, a CV serii ×4 powyżej 5%), nie wpisuj median z pojedynczej serii. Mierz na zmianę
starą kotwicę i nowe wydanie (np. 5 par ×1 i 4 pary ×4, każda po `--runs 5`) i wpisz wartość starej
kotwicy z `kalibracja.json` pomnożoną przez medianę stosunków par. Przeplot znosi dryf obciążenia
tak samo jak w bramce. Metodę i stosunki zapisz w polach `komenda` i `uwaga` (przykład: kotwica
v0.48.2).

Gdy bramka czasu nie przechodzi, zajrzyj do profilu CPU, a nie do bajtów: według pomiaru
z 2026-11-15 najwięcej czasu idzie na rozgrzewkę rdzenia, `regex-literals.ts` (85 ms przy ×1)
i wymuszony układ przez `offsetHeight` w `main.ts` (ok. 103 ms przy ×1); pdf.js to 66% bajtów,
ale ok. 15% czasu startu.

## 2. Właściciel (tego automat nie sprawdzi)

- Czytnik ekranu: NVDA albo Narrator przechodzi przez nowe kontrolki i odczytuje ich nazwy.
- Tryb IE w Edge, jeśli jest skonfigurowany na komputerze testowym: Parawan pokazuje
  komunikat, że się nie uruchomił, a nie pustą stronę.
- „Pobierz .docx” z wyniku przykładu otwiera się w Wordzie bez naprawy i bez trybu zgodności
  (`scripts/e2e/manual/word-docx.ps1`).
- Wydruk do PDF w Edge z odznaczonymi „Nagłówkami i stopkami”: w PDF jest sam wynik, bez
  ścieżki pliku.
- JAK-UZYC.txt i DLA-IOD-I-IT.txt z artefaktu próby przeczytane w Notatniku i w Wordzie
  (polskie litery bez pytania o kodowanie).
- Zrzuty aplikacji 1366×768 i 390×844 obejrzane po buildzie.
- Cudze, niezatwierdzone pliki w głównym katalogu roboczym
  (`packages/core/bin/anonimizator.js`, `packages/core/package.json`) zostają poza commitem.

### Właściciel: zaufany wydawca npm

`npm.yml` publikuje przez zaufanego wydawcę npm (OIDC): npm przyjmuje paczkę od wskazanego
workflow w tym repozytorium bez tokenu npm w sekretach. Zgodę daje właściciel paczek na npmjs.com,
osobno dla `anonimizator` i dla `parawan`. Opis npm: https://docs.npmjs.com/trusted-publishers.

**Reguła 2 dni.** Nowa konfiguracja musi doczekać się udanej publikacji w ciągu 2 dni. Inaczej
wygasa i nie da się jej już użyć ani poprawić: trzeba ją usunąć i dodać od nowa. Udana
publikacja potwierdza konfigurację i od tej chwili reguła jej nie dotyczy. Dlatego konfiguracja
powstaje najwyżej 2 dni przed pierwszym tagiem, przy którym plan
(`node scripts/release/npm-wersje.mjs` na commicie tagu) pokazuje „publikuj”. Tag, przy którym
plan pokazuje dwa razy „pomiń”, niczego nie publikuje i konfiguracji nie potwierdzi. Rodzaj tagu
nie ma znaczenia: dopóki rejestr jest w tyle za repozytorium (2026-12-23: 0.29.13 wobec 0.34.1),
„publikuj” pokaże każdy tag, także tag samej aplikacji.

Kroki, raz dla `anonimizator` i raz dla `parawan`:

1. npmjs.com, strona paczki, **Settings**, sekcja **Trusted Publisher**, przycisk **GitHub Actions**.
2. Pola (npm nie sprawdza ich przy zapisie, wielkość liter ma znaczenie):
   - **Organization or user**: `karolpolikarp`
   - **Repository**: `parawan`
   - **Workflow filename**: `npm.yml` (sama nazwa pliku, bez `.github/workflows/`)
   - **Environment name**: puste (`npm.yml` nie używa środowisk GitHuba)
   - **Allowed actions**: zaznaczone `npm publish`. Konfiguracja założona po 3 września 2026
     pozwala domyślnie tylko na `npm stage publish`, a wtedy publikacja z `npm.yml` dostanie
     odmowę. `npm dist-tag` nie jest potrzebne.
3. Zapis, potem w ciągu 2 dni tag, przy którym plan pokazuje „publikuj” (część 1, punkty 6 i 8).

Resztę wymagań npm pilnuje repozytorium: `repository.url` obu `package.json` wskazuje to
repozytorium (test w `scripts/release/npm-wersje.test.mjs`), job `publikacja` ma
`id-token: write` i biegnie na runnerze GitHuba, a pierwszy krok po instalacji Node sprawdza
npm co najmniej 11.5.1 i Node co najmniej 22.14.0. Istniejącej konfiguracji npm nie pozwala zmienić, więc zmiana nazwy
pliku `npm.yml` oznacza usunięcie konfiguracji i nową, znów z regułą 2 dni.

Po tagu:

```bash
gh run list --workflow npm.yml -L 1
npm view anonimizator version
npm view parawan version
```

Obie paczki mają nową wersję, a ich strony na npmjs.com pokazują pochodzenie (provenance) z tego
repozytorium. npm dołącza je sam, bo repozytorium jest publiczne.

Gdy job `publikacja` padnie, adnotacja błędu przebiegu kończy się częścią „OIDC: …”, a nad nią
w logu kroku „Publikacja” jest blok „dziennik npm, wpisy o OIDC”. npm zapisuje powód nieudanej
wymiany tokenu tylko w swoim dzienniku, nie na ekranie, więc skrypt przepisuje te wiersze
z dziennika. Dwa przypadki:

- `npm error code ENEEDAUTH` („This command requires you to be logged in to
  https://registry.npmjs.org/”) i „OIDC: token niewymieniony (…)”: npm nie dostał tokenu i niczego
  nie wysłał. W nawiasie jest wpis npm. „Failed token exchange request with body message: …”:
  po dwukropku stoi odpowiedź rejestru i ona rozstrzyga. Zwykle konfiguracji tej paczki nie ma,
  wygasła, nie zgadza się co do znaku z kontem, repozytorium albo nazwą pliku `npm.yml` albo nie
  ma w niej `npm publish`. „Skipped because incorrect permissions for id-token”: job bez
  `id-token: write`. To ten błąd, który dokumentacja npm opisuje jako „Unable to authenticate”
  (ENEEDAUTH).
- błąd przy wysyłce (wiersz z `PUT https://registry.npmjs.org/<paczka>`, np. E403 albo E404)
  i „OIDC: token wymieniony, rejestr odrzucił samą wysyłkę paczki”: zaufany wydawca zadziałał,
  a rejestr nie przyjął paczki. Do sprawdzenia: treść błędu npm, `npm publish` w **Allowed
  actions** i `repository.url` w `package.json`.

`npm.yml` celowo nie podaje `registry-url` w `setup-node`. Z nim w `.npmrc` stałaby zaślepka
tokenu i nieudana wymiana kończyłaby się wysyłką z zaślepką i mylącym E404 („could not be found
or you do not have permission”) zamiast ENEEDAUTH. Po poprawce `gh run rerun <id> --failed`:
skrypt pyta rejestr od nowa i wysyła tylko paczkę, której tam brakuje (np. sam `parawan`, gdy
rdzeń już wyszedł).

Po pierwszej udanej publikacji z CI można w **Settings**, **Publishing access** wybrać „Require
two-factor authentication and disallow tokens”. Zaufany wydawca działa dalej, a do publikacji nie
wystarczy już sam token npm.

**Zaślepka `0.0.0-stage`.** Obie paczki mają w rejestrze wersję `0.0.0-stage` z 24 października
2026. npm zakłada ją publicznie przy publikacji etapowej (`npm stage publish`) paczki, której
jeszcze nie było (https://docs.npmjs.com/staged-publishing). Zostaje bez zmian: `latest` wskazuje
prawdziwą wersję (dziś 0.29.13), a plan pyta rejestr o dokładną wersję z `package.json`, więc
zaślepka niczego w nim nie zmienia. Nie przestawiać na nią `latest`. Gdyby miała ostrzegać przy
instalacji, to z komputera właściciela, bo OIDC obejmuje tylko publikację i znaczniki:
`npm deprecate anonimizator@0.0.0-stage "zaślepka npm, bez kodu"` i to samo dla `parawan`.

## 3. Po wydaniu

1. Wydanie ma pliki `Parawan.html`, `JAK-UZYC.txt`, `DLA-IOD-I-IT.txt`, `SHA256SUMS.txt`
   i opis z CHANGELOG z pilnością.
2. Sumy na pobranych plikach i zgodność z digestem, który podaje API GitHuba:

   ```bash
   gh release download vX.Y.Z -D /tmp/parawan-vX.Y.Z && cd /tmp/parawan-vX.Y.Z
   sha256sum -c SHA256SUMS.txt
   gh api repos/karolpolikarp/parawan/releases/tags/vX.Y.Z \
     --jq '.assets[] | select(.name == "Parawan.html") | .digest'
   gh attestation verify Parawan.html --repo karolpolikarp/parawan
   ```

3. Strona produktu: po udanym „Release” z tagu deploy-landing.yml rusza sam (workflow_run,
   bo wydanie utworzone przez `GITHUB_TOKEN` nie uruchamia zdarzenia release). Sprawdź przebieg:
   `gh run list --workflow deploy-landing.yml -L 1`. Krok „Najnowsze wydanie zgodne z opisem na
   stronie” pobiera cztery pliki wydania, sprawdza SHA256SUMS.txt, digest z API, CSP
   w Parawan.html, notkę „Dla działu IT” i DLA-IOD-I-IT.txt, a build wstawia sumę na stronę.
   Po deployu krok „Kopia na domenie to plik z wydania” porównuje sumę
   `https://parawan.karolwilczynski.com/pobierz/Parawan.html` z wydaniem (do 10 minut prób).
   Gdy padnie przy HTTP 200, Cloudflare przepisuje HTML: wyłącz funkcję strefy (np. Email Address
   Obfuscation) albo zrezygnuj z kopii na domenie. Ręcznie: `gh workflow run deploy-landing.yml`,
   a próba, że sprawdzenie działa: `gh workflow run deploy-landing.yml -f proba_zlej_sumy=true`
   (job ma się wywrócić; potem zwykłe uruchomienie).
4. Pamięć projektu: stan wydania.
5. Kalibracja czasu startu na nowym wydaniu: część 1, „Rozmiar i czas startu”.
