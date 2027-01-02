<div align="center">

<img src="docs/parawan-banner.svg" alt="Parawan: lokalny anonimizator polskich danych osobowych" width="820">

<br>

**Usuwa dane osobowe z tekstu, zanim wkleisz go do czatu AI, wyślesz mailem albo udostępnisz gdziekolwiek dalej.**
Wszystko dzieje się na Twoim komputerze. Nic nie trafia do internetu.

<br>

[![CI](https://github.com/karolpolikarp/parawan/actions/workflows/ci.yml/badge.svg)](https://github.com/karolpolikarp/parawan/actions/workflows/ci.yml)
[![Wersja](https://img.shields.io/github/v/release/karolpolikarp/parawan?style=flat-square&color=0B3D2E&label=wersja)](https://github.com/karolpolikarp/parawan/releases/latest)
[![Licencja Apache 2.0](https://img.shields.io/badge/licencja-Apache%202.0-0B3D2E?style=flat-square)](./LICENSE)

![100% offline](https://img.shields.io/badge/aplikacja-100%25%20offline-0B3D2E?style=flat-square)
![bez AI](https://img.shields.io/badge/detekcja-bez%20AI-B9791F?style=flat-square)
![jeden plik HTML](https://img.shields.io/badge/dystrybucja-jeden%20plik%20HTML-0B3D2E?style=flat-square)
![zero zależności](https://img.shields.io/badge/zale%C5%BCno%C5%9Bci-zero-0B3D2E?style=flat-square)
![po polsku](https://img.shields.io/badge/j%C4%99zyk-polski-B9791F?style=flat-square)

**[🔗 parawan.karolwilczynski.com](https://parawan.karolwilczynski.com)** — strona produktu z **demo na żywo** (anonimizacja w przeglądarce, bez wysyłki tekstu)

</div>

---

**Parawan** to lokalny anonimizator polskich danych osobowych (PII). Zamienia PESEL, NIP, REGON, KRS, KSeF,
numery kont i kart płatniczych, numery dowodów i paszportów, prawo jazdy, nr rejestracyjny, VIN,
adres IP/MAC, token, login, znak sprawy, numery ksiąg wieczystych, uprawnień zawodowych, kart pobytu
i aktów stanu cywilnego, e-maile, telefony, adresy, kody pocztowe, miejscowości, daty urodzenia,
dane o zdrowiu i inne dane szczególne przy konkretnej osobie oraz imiona i nazwiska na neutralne
znaczniki, na przykład `Jan Kowalski` → `[IMIĘ I NAZWISKO]`, `44051401359` → `[PESEL]`.

> [!IMPORTANT]
> **Nikt nie serwuje niczego centralnie i nie przetwarza Twoich danych.** Pobierasz jeden plik
> i otwierasz go na własnym komputerze, cała anonimizacja dzieje się lokalnie, w Twojej
> przeglądarce. **Możesz rozłączyć internet i sprawdzić, że działa tak samo.**

<div align="center">

<img src="docs/screenshot.png" alt="Aplikacja Parawan, po lewej tekst źródłowy, po prawej wynik z kolorowymi znacznikami zamaskowanych danych" width="880">

<sub>Po lewej wklejasz tekst, po prawej od razu masz wersję z zamaskowanymi danymi. Każda kategoria ma swój kolor.</sub>

</div>

## ⬇️ Pobierz i użyj (30 sekund)

> [!TIP]
> Nie musisz nic instalować ani znać się na komputerach. To jeden plik, który otwierasz jak zdjęcie.

1. Wejdź w [**najnowsze wydanie (Releases)**](https://github.com/karolpolikarp/parawan/releases/latest)
   i pobierz **`Parawan.html`** (jeden plik, nic nie trzeba rozpakowywać).
2. Otwórz go **podwójnym kliknięciem**, uruchomi się w przeglądarce, prosto z dysku:
   bez serwera, bez instalacji, bez internetu.
3. **Wklej tekst** albo **upuść plik** (`.txt`, `.docx`, `.odt`, `.pdf`), po prawej dostajesz wersję
   zredagowaną do skopiowania albo pobrania jako `.txt` lub nowy dokument `.docx` (bez autora,
   komentarzy i historii zmian oryginału). Dokumenty z Worda i LibreOffice oraz PDF
   są czytane w całości lokalnie, jak wszystko tutaj.

> [!NOTE]
> W nagłówku aplikacji jest numer wersji z linkiem „sprawdź nowszą wersję”, jeśli kiedyś coś nie
> działa, najpierw porównaj numer i pobierz świeży plik. Obok w wydaniu jest też `JAK-UZYC.txt`
> z tą samą instrukcją do wydrukowania lub rozesłania.

Działa też na komputerach **z blokadami firmowymi**, bo to zwykły dokument HTML,
a nie program do zainstalowania (`.exe`, `.bat`, serwer). To jest cała idea Parawana.

## 🟢 Jak to działa (w uproszczeniu)

> Ta sekcja jest dla **każdego**, także bez wiedzy technicznej. Reszta README jest bardziej techniczna.

**Co to robi.** Znajduje w tekście dane osobowe i zamienia je na neutralne znaczniki, np.
`Jan Kowalski` → `[IMIĘ I NAZWISKO]`, `44051401359` → `[PESEL]`. Dzięki temu możesz spokojnie
wysłać treść dalej (do czatu z AI, e-maila, zgłoszenia), nie ujawniając, kogo dotyczy.

**Jak rozpoznaje dane (bez „sztucznej inteligencji”).** To **deterministyczne reguły**: te same
dane zawsze dają ten sam wynik, nic nie „zgaduje” modelem:

- 🟤 **PESEL, NIP, REGON, numer konta (IBAN), numer dowodu, numer karty (Luhn)** mają *cyfrę/sumę kontrolną*, wbudowany
  w numer sprawdzian poprawności. Parawan go **przelicza**, więc przypadkowy ciąg cyfr (numer sprawy,
  sygnatura) **nie** zostanie pomylony z PESEL-em. → *mało fałszywych trafień.*
- 🔵 **E-mail** ma znak `@`, **telefon** to 9 cyfr, oba rozpoznawane po wzorze.
- 🟣 **Imiona i nazwiska**: po słowniku polskich imion i nazwisk, po końcówkach (`-ski`, `-cki`,
  `-icz`) oraz po kontekście („Pan…”, „zamieszkały w…”, nagłówki formularzy).
- 📍 **Kod pocztowy** to `XX-XXX`, rozpoznawany po wzorze. **Miejscowość** jest maskowana
  w kontekście adresu („ul. Kwiatowa 5, **Warszawa**”), ale **nie** w zwykłym zdaniu („spotkanie
  w Łodzi”) ani w nazwie instytucji („Sąd Okręgowy w Katowicach”), żeby nie zasłaniać za dużo.

**Co możesz sam ustawić.** W panelu „Co maskować” włączasz i wyłączasz poszczególne rodzaje danych.
Opcja „Rozróżniaj osoby” nadaje tej samej osobie stały znacznik (`[OSOBA-A]`, `[OSOBA-B]`),
przydatne w umowach i pismach, gdzie trzeba wiedzieć, kto jest kim, bez podawania nazwisk.

```text
Nazywam się Jan Kowalski, PESEL 44051401359, ul. Polna 12/3, tel. 600 700 800.
                                    │  za parawan…
                                    ▼
Nazywam się [IMIĘ I NAZWISKO], PESEL [PESEL], [ADRES], tel. [TELEFON].
```

## 🔒 Prywatność w praktyce: jak sprawdzić, że nic nie wychodzi

> [!IMPORTANT]
> **Gdzie trafiają Twoje dane? Nigdzie.** Aplikacja to jeden plik na Twoim komputerze. Cała praca
> dzieje się w przeglądarce. Nie ma logowania, konta ani chmury.

**Czego Parawan NIE robi** (świadomie):

| ❌ Nie robi tego | ✅ Zamiast tego |
|---|---|
| nie wysyła tekstu na serwer ani do internetu | wszystko liczy lokalnie, w przeglądarce |
| nie ma konta, logowania ani chmury | otwierasz plik i od razu działasz |
| nie zbiera analityki ani „telemetrii” | zero śledzenia, zero ciasteczek |
| nie używa modeli AI (w tym pliku) | wyłącznie reguły + słowniki + sumy kontrolne |
| nie dociąga niczego w tle podczas pracy | plik jest samowystarczalny (fonty, kod, wszystko w środku) |

Tabela opisuje pobrany `Parawan.html`. **Strona parawan.karolwilczynski.com liczy odwiedziny** własnym
skryptem autora, bez ciasteczek i bez adresu IP w zapisie. Okno z tekstem na stronie jest z pomiaru
wyłączone, a Parawan.html tego skryptu nie zawiera. Co jest zapisywane i jak długo:
[Pomiar odwiedzin tej strony](https://parawan.karolwilczynski.com/#pomiar).

**Skąd pewność, że tak jest naprawdę:**

1. **Sprawdź sam**, odłącz internet (wyłącz Wi-Fi / wyjmij kabel) i użyj aplikacji; zadziała tak samo.
2. **Kod jest otwarty** (Apache 2.0), każdy może go przeczytać albo poprosić o sprawdzenie
   znajomego informatyka. Nic nie jest ukryte.
3. **Plik jest samodzielny**, cały kod, fonty i słowniki są w jednym `Parawan.html`, bez pobierania.
4. **Pilnuje tego przeglądarka.** Na początku `Parawan.html` stoi polityka bezpieczeństwa treści
   (Content-Security-Policy) z `default-src 'none'` i `connect-src 'none'`, więc przeglądarka
   blokuje zapytania sieciowe ze skryptów i wczytywanie czegokolwiek spoza pliku. Dział IT
   sprawdzi to w źródle strony.

**Co zostaje na komputerze.** W pamięci przeglądarki Parawan trzyma tylko ustawienia (wyłączone
typy danych, rozróżnianie osób, animację), nigdy treść pism ani dane osobowe. Zapamiętane
ustawienie, które zmniejsza zasłanianie, widać po otwarciu pliku i przy wyniku razem z tym,
czego dotyczy.

## 🎨 Kolory znaczników

Każda kategoria danych ma swój kolor, ten sam w wyniku i w podsumowaniu, a w tabeli niżej swój znak
(🟣 osoby, 🔵 kontakt, 🟤 identyfikatory, 🟢 finanse, 📍 adres):

![Osoby](https://img.shields.io/badge/Osoby-%E2%97%8F-5B3FA8?style=flat-square)
![Kontakt](https://img.shields.io/badge/Kontakt-%E2%97%8F-0C7288?style=flat-square)
![Identyfikatory](https://img.shields.io/badge/Identyfikatory-%E2%97%8F-8A5F00?style=flat-square)
![Finanse](https://img.shields.io/badge/Finanse-%E2%97%8F-127049?style=flat-square)
![Adres](https://img.shields.io/badge/Adres-%E2%97%8F-2F5FC0?style=flat-square)

## 📋 Co wykrywa

Ponad 20 typów danych w 5 kategoriach. Numery identyfikacyjne sprawdza **suma kontrolna** albo
**kotwica kontekstowa** (słowo „paszport”, „KRS” obok numeru), a e-mail, kod pocztowy, IP czy MAC
rozpoznaje charakterystyczny zapis (kolumna „Metoda”).

| Dane | Metoda | Znacznik w tekście |
|---|---|---|
| 🟤 PESEL | 11 cyfr + suma kontrolna (lub przy etykiecie „PESEL” mimo złej sumy, także z literówką w długości: 10 albo 12 cyfr po „PESEL:”); „PESEL nr …” z numerem sprawy zostaje | `[PESEL]` |
| 🟤 NIP | 10 cyfr (też z myślnikami) + suma kontrolna (lub przy etykiecie „NIP”) | `[NIP]` |
| 🟤 REGON | 9/14 cyfr + suma kontrolna (lub przy etykiecie „REGON”) | `[REGON]` |
| 🟢 IBAN / nr konta | mod 97 lub kontekst „konto/rachunek/IBAN” (też format IBAN mimo złej sumy) | `[NR-KONTA]` |
| 🟢 Karta płatnicza | kontekst „karta/Visa/Mastercard/Amex…” + 13–19 cyfr, prefiks sieci + suma Luhna | `[NR-KARTY]` |
| 🟤 Nr dowodu | 3 litery + 6 cyfr (+ suma kontrolna bez kontekstu) | `[NR-DOWODU]` |
| 🟤 Nr paszportu | kontekst „paszport” + 2 litery + 7 cyfr | `[NR-PASZPORTU]` |
| 🟤 Numer KRS | kontekst „KRS” + 10 cyfr (też z zerami wiodącymi) | `[KRS]` |
| 🟤 Numer KSeF | słowo „KSeF” gdziekolwiek w dokumencie + numer faktury `NIP-RRRRMMDD-znaki-suma` (też stary format 36-znakowy) z **sumą kontrolną NIP-u** w pierwszym członie | `[NR-KSEF]` |
| 🟤 Nr księgi wieczystej | kod wydziału + 8 cyfr + cyfra kontrolna (`AB1C/12345678/9`, wagi 1-3-7) z poprawną sumą i znanym kodem sądu; po słowach „KW”, „Kw nr”, „księga wieczysta” także mimo złej sumy, z wyliczeniem kolejnych numerów | `[NR-KW]` |
| 🟤 Nr prawa jazdy | kontekst „prawo jazdy” + numer (z cyfrą) | `[PRAWO-JAZDY]` |
| 🟤 Nr uprawnień zawodowych | etykieta „PWZ”/„NPWZ”/„prawo wykonywania zawodu” + 5–8 cyfr (także z literą P/A pielęgniarki i położnej), przy lekarzu bez etykiety numer w nawiasie z poprawną **sumą kontrolną NPWZ**; numer wpisu radcy, adwokata lub notariusza z kodem izby (`WA-1234`, `LB-1231`, `KRK/Adw/2345`) zaraz po „radca prawny”, „adwokat”, „r.pr.”, „adw.”, po imieniu i nazwisku, po długiej nazwie izby („nr wpisu na listę radców prawnych OIRP w Warszawie”, „pod nr”) albo w drugim wierszu podpisu („Nr wpisu:”); samo „WA-1234” bez zawodu zostaje | `[NR-UPRAWNIEŃ]` |
| 🟤 Nr karty pobytu | kontekst „karta pobytu” + 2 litery + 7 cyfr | `[NR-KARTY-POBYTU]` |
| 🟤 Nr aktu stanu cywilnego | kontekst „akt urodzenia/małżeństwa/zgonu” albo „nr aktu” + numer z ukośnikiem (`1040/2011`); „Sygn. akt” to znak sprawy | `[NR-AKTU-USC]` |
| 🟤 Nr rejestracyjny | kontekst „rejestracyjny/tablica/pojazd” + tablica (np. WI1234K); wyliczenia po przecinku i „oraz/i” z walidacją wyróżnika wojewódzkiego | `[NR-REJESTRACYJNY]` |
| 🟤 VIN | 17 znaków bez I/O/Q; kontekst „VIN/nadwozia” lub wyraźny układ VIN | `[VIN]` |
| 🟤 Adres IP | IPv4 (oktety 0–255) oraz IPv6 (numery wersji „1.2.3.4” i adresy specjalne: 127.0.0.1, 0.0.0.0, maski, adres sieci, publiczne DNS pomijane) | `[IP]` |
| 🟤 Adres MAC | 6 par hex (00:1A:2B:3C:4D:5E) | `[MAC]` |
| 🟤 Token / JWT | `eyJ…` (base64), może dawać dostęp | `[TOKEN]` |
| 🟤 Login | kontekst „login/username/nazwa użytkownika/konto AD” + wartość (też w cudzysłowie i w zapisie DOMENA\login), katalog domowy w ścieżce (`C:\Users\…`, `/home/…`), logi sshd; konta systemowe zostają | `[LOGIN]` |
| 🟤 Znak sprawy / pisma | znak wg JRWA (`ABC-def.123.77.2016`) albo sygnatura z kotwicą „Znak sprawy:”, „Znak pisma:”, „Sygn. akt”; cytowane orzecznictwo bez kotwicy zostaje | `[ZNAK-SPRAWY]` |
| 🔗 URL | całe adresy chronione; wewnątrz maskowane wartości parametrów osobowych (`?user=`, `?email=`, `?token=`…) | wg typu |
| 🔵 E-mail | wzorzec adresu (w URL-ach także forma `%40`) | `[EMAIL]` |
| 🔵 Telefon | 9 cyfr, opcjonalnie +48 (też „+48.512.345.678”), nawiasy, kropki z kotwicą; wyliczenia po przecinku i „oraz/i”; po „pod numerem” w zdaniu o kontakcie (komórkowy i stacjonarny „22 379 56 66”) | `[TELEFON]` |
| 📍 Kod pocztowy | XX-XXX | `[KOD-POCZTOWY]` |
| 🟣 Data urodzenia | data z kontekstem „ur./urodzony” albo rzeczownikiem „urodzenie/urodzeniem” (także z osobą i PESEL-em pomiędzy, po półpauzie), cyfrowa i słowna („5 maja 1985”); termin „Po urodzeniu dziecka, …” zostaje | `[DATA-URODZENIA]` |
| 📍 Adres | ul./al./os./pl. + nazwa + numer (też „3 Maja”, „gen./ks./św.”, numer mieszkania słowem: „mieszkania 14”); bez „ul.” po etykiecie zamieszkania („Adres zamieszkania: Lipowa 14/3”); adres siedziby urzędu, sądu czy działu pracodawcy w nagłówku pisma zostaje jawny, adres pod imieniem i nazwiskiem albo w nazwie firmy z nazwiskiem właściciela znika | `[ADRES]` |
| 📍 Miejscowość | w adresie i przy zamieszkaniu; **nie** w prozie/instytucji | `[MIEJSCOWOŚĆ]` |
| 🟣 Imię i nazwisko | słownik imion + nazwisk (z odmianą), **morfologia** (-ski/-cki/-icz/-czyk), kolejność odwrócona, wyzwalacze kontekstu | `[IMIĘ I NAZWISKO]` |
| 🟣 Dane o zdrowiu | zawsze z kotwicą i tylko przy konkretnej osobie (imię i nazwisko, „Pani”, rola, PESEL); przepis, statystyka, słownik ICD, ulotka i przykład po „np.” zostają jawne: wartość po „Rozpoznanie:” (także sekcja w kilku wierszach), „ICD-10:”, „Choroby współistniejące:”, „Leki:” i wiersz z lekiem w zaleceniach karty; kod ICD-10 po „rozpoznanie”, „ICD-10”, „kod choroby” (`I10` bez kotwicy zostaje); lek z dawką (`sertralina 50 mg`, także spoza słownika z jednostką po „przyjmuje”) przy „zalecił”, „przyjmuje” itp.; lek bez dawki po „przyjmuje”, „zażywa”, „jest na”, „włączył” (nazwa z końcówką leku jak „metylofenidat”, insulina, metadon, grupa leków „leki przeciwpadaczkowe”) i dawka z drogą podania („40 mg s.c.”); „przyjmuje interesantów”, „bierze udział”, apteka, szpital i obrót lekami zostają; choroba po „choruje na”; rozpoznanie po „rozpoznano”, „zdiagnozowano”, „ma rozpoznane”, „w wywiadzie”, „z powodu” do końca frazy, także spoza listy („toczeń rumieniowaty układowy”) i z kodem ICD-10 albo ICD-11 („(F90.0)”, „6A02”); nazwa choroby po budowie słowa („retinopatia”, „dysleksja”, „niedowład”), skrót („ADHD”) i zespół z nazwiskiem („zespół Aspergera”) przy osobie („Zespół Szkół”, „stwierdzono naruszenie”, „rozpoznał oskarżonego” zostają); choroba, uraz z częścią ciała, zabieg, wizyta u specjalisty tylko przy kotwicy medycznej w zdaniu albo w zdaniu obok („zaświadczenie lekarskie”, „leczenie”, „rozpoznano”, „doznał”); zdarzenie zdrowotne przy osobie z opisem: zwolnienie lekarskie z okresem, L4, zasiłek chorobowy, orzeczenie o (stopniu) niepełnosprawności lub niezdolności, leczenie i terapia z rodzajem („leczy się w poradni zdrowia psychicznego”), pobyt w szpitalu, na oddziale i na detoksie, zabieg z opisem albo nazwą („po operacji biodra”, „po przeszczepie nerki”, „przeszła mastektomię”), „jest leczona psychiatrycznie”, „był operowany”, renta z tytułu niezdolności do pracy, ciąża z tygodniem, uzależnienie od substancji, te same zdarzenia po angielsku („is on sick leave”) (przepis, pouczenie, warunek, nazwa urzędu, temat pisma („zasady wypłaty zasiłku”) i pismo, które „trafiło do szpitala”, zostają); „nadużywa alkoholu” zawsze | `[DANE O ZDROWIU]` |
| 🟣 Dane szczególne | tylko jako fakt o konkretnej osobie: procedura „Niebieskie Karty” wszczęta albo prowadzona wobec rodziny („wszczęto procedurę Niebieskiej Karty”, „jest objęta procedurą NK”), ubezwłasnowolnienie osoby („jest osobą częściowo ubezwłasnowolnioną”, „ubezwłasnowolnienie całkowite mojego ojca…”) i ograniczenie władzy rodzicielskiej z osobą po nim, karalność („był w przeszłości karany za…”, „został prawomocnie skazany za…”, czyn i kara za wtrąceniem z sygnaturą), odbywanie kary i pobyt w zakładzie karnym albo areszcie po czasowniku osoby, wyrok za czyn, uznanie winy, wymiar kary i zakaz zbliżania się w sentencji wyroku, mandat karny przyjęty przez osobę, wyznanie („jest wyznania greckokatolickiego”, „jest Świadkiem Jehowy”, „osobą głęboko wierzącą”) i praktyka religijna osoby (rezygnacja z lekcji religii, powód wyznaniowy), orientacja seksualna i przynależność do związku zawodowego po łączniku; przepis, pouczenie, statystyka („wszczęto 120 procedur”), szkolenie, oświadczenie o niekaralności, zdanie o każdym takim człowieku („Kierowca, który został skazany…”), nazwa zakładu karnego, sądu i parafii zostają jawne | `[DANE SZCZEGÓLNE]` |
| 🧩 Pola formularza / XML / JSON | „Nazwisko:”, tag `<Surname>`, klucz `"lastName"` jako kotwica, maskowana sama wartość, struktura zostaje | wg typu |
| 🔎 Błędy OCR | homoglify 0→O / 1→l walidowane słownikiem („J0AN K0WALSKI”, „uI. Lip0wa 15”) | wg typu |

## ⚠️ Ograniczenia (koniecznie przeczytaj)

> [!WARNING]
> To narzędzie **pomocnicze, nie gwarancja**. **Zawsze przejrzyj wynik przed udostępnieniem.**
> Wynik masz od razu obok, z podświetleniem, strzałkami `‹ ›` przejdziesz po kolei przez
> zamaskowane fragmenty, a najechanie kursorem na znacznik pokaże powód zamaskowania.

Wykrywanie **imion i nazwisk warstwą podstawową jest heurystyczne**. Łapie nazwiska ze słownika
(z odmianą), nazwiska o charakterystycznym polskim sufiksie **morfologicznie** (-ski/-cki/-dzki,
-icz/-wicz, -czyk, także rzadkie i odmienione, np. „Gzowskiego”, „Bąkiewiczowi”), pary imię+nazwisko
i kolejność odwróconą oraz wyzwalacze kontekstu. Poza zasięgiem warstwy offline zostają głównie
**nazwiska bez polskiego sufiksu, spoza słownika i bez kontekstu** (np. obce: „Popescu”, „Grynberg”).
Domyka je opcjonalny dodatek AI (osobny projekt, niżej).

> [!NOTE]
> Benchmark warstwy offline (deterministyczny zbiór, [`docs/BENCHMARK.md`](docs/BENCHMARK.md)):
> **recall 98,9%, precyzja-proxy 99,9%, F1 99,4%** (rdzeń, bez NER). Wycieki pochodzą z celowo
> trudnej kategorii rzadkich i obcych nazwisk bez kontekstu, którą domyka dodatek AI.
> W pozostałych kategoriach recall wynosi 100%.

## 🤖 Rozszerzenie AI (osobny dodatek, tylko lokalnie)

Nazwiska **bez polskiego sufiksu, spoza słownika i bez kontekstu** domyka **opcjonalny dodatek AI**
w osobnym repozytorium: [**anonimizator-ai**](https://github.com/karolpolikarp/anonimizator-ai).

- Warstwa NER (spaCy/HerBERT/ONNX) i eksperymentalny lokalny LLM, wszystko **na Twoim komputerze**.
- Architektura **fail-safe**: AI dostaje tekst już po redakcji strukturalnej i może jedynie
  zamaskować *więcej*, nigdy odsłonić. **Ten plik `Parawan.html` działa bez niego.**
- Po co osobno: AI wymaga mini-serwera i pobrania modelu (~125 MB), to łamie obietnicę „jeden plik,
  zero instalacji", która jest wartością główną Parawana.

---

<details>
<summary><b>👩‍💻 Dla programistów: biblioteka, CLI, build</b> (kliknij, aby rozwinąć)</summary>

<br>

Silnik to pakiet `anonimizator` w katalogu [`packages/core`](./packages/core) (nazwa techniczna
pakietu; marka produktu to **Parawan**). Zero zależności, działa w Node, Deno, Bun i przeglądarce.

Pakiet jest w rejestrze npm pod dwiema nazwami: `anonimizator` (silnik) i `parawan` (nazwa marki,
bez własnego kodu: instaluje `anonimizator` w tej samej wersji, ma te same eksporty i polecenie
`parawan`). Wybierz jedną:

```bash
npm install anonimizator   # albo: npm install parawan
```

Wersję prosto ze źródeł zbudujesz z repozytorium (`npm ci`, potem `npm run build -w anonimizator`)
i podepniesz katalogiem: `npm install ../parawan/packages/core`.

### Biblioteka

```ts
import { redactPII, hasPII, describeFindings } from 'anonimizator';

const { redacted, found } = redactPII('Mój PESEL to 44051401359');
// redacted → 'Mój PESEL to [PESEL]'
// found    → [{ type: 'PESEL', count: 1 }]

hasPII('czysty tekst');            // false
describeFindings(found);           // ['PESEL']
```

Opcjonalny drugi parametr pozwala wybrać typy i podmienić znaczniki:

```ts
redactPII(tekst, { types: ['PESEL', 'EMAIL'] });        // maskuj tylko PESEL i e-mail
redactPII(tekst, { masks: { PESEL: '[UKRYTO]' } });     // własny znacznik (bez cyfr i „@”)

// spójna pseudonimizacja: ta sama osoba → ten sam znacznik (także w odmianie)
redactPII('Kowalski pozwał Nowaka. Kowalskiemu zależy na ugodzie.', { pseudonyms: true });
// → '[OSOBA-A] pozwał [OSOBA-B]. [OSOBA-A] zależy na ugodzie.'
```

Eksportowane są też walidatory sum kontrolnych: `isValidPesel`, `isValidNip`, `isValidRegon9`,
`isValidRegon14`, `isValidIban`, `isValidDowod`, `isValidCard` (Luhn),
`isValidKw` (księga wieczysta), `isValidNpwz` (prawo wykonywania zawodu lekarza).

> `found` zawiera wyłącznie typ i liczbę zadziałań reguł (**nigdy oryginalne wartości**), więc można go
> bezpiecznie logować.

### CLI

Z rejestru npm: `npx anonimizator dokument.txt` (opcje: `npx anonimizator --help`). Ze źródeł,
po zbudowaniu rdzenia, z katalogu repozytorium:

```bash
node packages/core/bin/anonimizator.js dokument.txt                  # wynik na stdout, statystyki na stderr
node packages/core/bin/anonimizator.js dokument.txt --out czysty.txt
type dokument.txt | node packages/core/bin/anonimizator.js           # Windows, tylko w cmd
cat  dokument.txt | node packages/core/bin/anonimizator.js           # Linux/macOS
```

W PowerShell plik podaje się jako argument, jak w pierwszym przykładzie: PowerShell 5.1 zamienia
w potoku polskie litery na „?”, więc nazwiska i adresy z takimi literami zostają jawne, a polecenie
kończy się bez błędu.

CLI czyta zwykły tekst w UTF-8, UTF-16 i Windows-1250, a wynik zapisuje w UTF-8. Gdy kodowanie jest
zgadywane albo w pliku są uszkodzone znaki, ostrzega na stderr (także z `--cicho`). Pliki `.docx`, `.pdf`
i inne nietekstowe odrzuca z kodem wyjścia 1; otwiera je aplikacja `Parawan.html`.

### Uruchomienie z kodu

Wymagany jest Node 20.19 lub nowszy z gałęzi 20 albo 22.12 lub nowszy. Zalecany jest 22.13 lub nowszy
(tyle deklaruje `pdfjs-dist`, a testy e2e wymagają Node 22).

```bash
npm ci
npm run dev        # http://localhost:5173 (hot reload), bez wcześniejszego builda rdzenia
npm run build      # rdzeń, apps/web/dist/index.html (działa też z dysku, file://) i landing
npm test           # testy rdzenia i aplikacji (testy CLI wymagają zbudowanego rdzenia)
npm run lint       # Biome, pierwszy krok CI
npx tsc -p apps/web/tsconfig.json         # sprawdzenie typów aplikacji
node scripts/benchmark/run.mjs --check    # bramka regresji na zbudowanym rdzeniu, nadpisuje docs/BENCHMARK.md
```

Testy gotowego pliku w przeglądarce (`npm run e2e`) opisuje
[`scripts/e2e/README.md`](scripts/e2e/README.md), pomiar czasu startu
[`scripts/perf/README.md`](scripts/perf/README.md), a kroki wydania [`docs/WYDANIE.md`](docs/WYDANIE.md).

Aplikacja nie ma backendu, analityki ani żadnych zapytań sieciowych, cała logika wykonuje się
w przeglądarce, a plik HTML nie łączy się z niczym. Pomiar odwiedzin ma tylko strona produktu
(`apps/landing/src/pomiar.js`), bez okna z tekstem i podstrony `/log/`; granicy pilnuje
[`scripts/e2e/pomiar.test.mjs`](scripts/e2e/pomiar.test.mjs).

### Struktura repozytorium

```
packages/core/      # silnik redakcji (TS, zero zależności) + CLI + testy (Vitest)
packages/parawan/   # paczka npm pod nazwą marki, bez własnego kodu
apps/web/           # aplikacja (Vite, bez frameworka) → jeden samowystarczalny HTML, działa z file://
apps/landing/       # strona produktu (Vite → jeden HTML, demo na żywym silniku)
scripts/benchmark/  # deterministyczny benchmark, bramka regresji w CI
scripts/e2e/        # testy gotowych plików HTML w przeglądarce (Playwright)
scripts/eval/       # ewaluacja na fikcyjnych pismach z test-data/ (wymaga Pythona)
scripts/perf/       # pomiar czasu startu aplikacji
scripts/release/    # pliki wydania (opis, instrukcje, sumy kontrolne) i ich testy
```

Warstwa AI (NER/LLM) jest osobnym dodatkiem
([anonimizator-ai](https://github.com/karolpolikarp/anonimizator-ai)). Rdzeń nadal eksportuje
wejścia `anonimizator/ner`, `anonimizator/ner-postprocess`, `anonimizator/llm`, to szew, w który
wpina się dodatek.

</details>

## 🐛 Znalazłeś błąd? Pomóż ulepszyć Parawana

- **Coś nie zostało zamaskowane** (a powinno) → [zgłoś nierozpoznane PII](https://github.com/karolpolikarp/parawan/issues/new?template=nierozpoznane-pii.md)
- **Zamaskowało za dużo** (coś, co nie jest daną osobową) → [zgłoś fałszywe trafienie](https://github.com/karolpolikarp/parawan/issues/new?template=falszywe-trafienie.md)

W zgłoszeniu **nie podawaj prawdziwych danych osobowych**, wystarczy przykład o tym samym kształcie
(np. `Nguyen` zamiast prawdziwego nazwiska). PR-y mile widziane.

## 📜 Pochodzenie

Silnik redakcji został wydzielony z produkcyjnego kodu [JakiePrawo.pl](https://jakieprawo.pl),
gdzie maskuje dane osobowe w pytaniach użytkowników, zanim trafią do modelu językowego (zgodność
z RODO, zasada minimalizacji danych). Reguły i testy regresji pochodzą z realnych przypadków.

## 🇬🇧 English (summary)

**Parawan** is a local-first redactor for Polish PII: PESEL, NIP, REGON, IBAN and national ID numbers
are validated against their checksums (very few false positives); e-mails, phones, addresses and
person names are matched heuristically, **no AI, deterministic rules only**. Ships as a
zero-dependency library + CLI (`packages/core`, published to npm as `anonimizator` and `parawan`) and a **single-file offline
web app** (grab `Parawan.html` from Releases and just double-click it, nothing ever leaves your
machine). An optional
local-only AI add-on for rare/foreign surnames lives in a separate repo:
[anonimizator-ai](https://github.com/karolpolikarp/anonimizator-ai). Apache 2.0 licensed.

## ⚖️ Licencja

Apache 2.0, patrz [LICENSE](./LICENSE) i [NOTICE](./NOTICE). Wydania do v0.45.0 włącznie były
publikowane na licencji MIT. Fonty marki (Archivo, IBM Plex Mono), SIL OFL 1.1, patrz
[`fonts/LICENSE-FONTS.md`](fonts/LICENSE-FONTS.md).
