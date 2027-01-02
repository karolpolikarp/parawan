# Kompromisy po wycofaniu wyjątków odsłaniających (2026-12-08)

Wyjątki A–D wycofane do zachowania HEAD, bo trzy rundy naprawa→kontrola nie wyschły (każda poprawka dawała nowy
wyciek danej o osobie). Poniższe przypadki zostają łagodnie nadmaskowane (wynik = HEAD). Do Backlogu.

## A. Statystyka trzeźwości grupy (RE_ALCO_GROUP, alcoStats, parametr urządzenia)

| Wejście | Wynik |
|---|---|
| Podczas akcji przebadano 300 kierowców, najwyższy wynik to 1,2 promila alkoholu w wydychanym powietrzu. | …najwyższy wynik to [DANE O ZDROWIU] alkoholu w wydychanym powietrzu. |
| Komenda Powiatowa Policji: w 2024 r. zatrzymano 214 nietrzeźwych kierujących, najwyższy wynik to 3,1 promila. | …najwyższy wynik to [DANE O ZDROWIU]. |
| Kontrola trzeźwości pracowników: badanie alkomatem wykazało 0,00 mg/l u wszystkich badanych. | …wykazało [DANE O ZDROWIU] u wszystkich badanych. |
| W trakcie akcji „Trzeźwy poranek” policjanci przebadali 340 kierowców. Badanie Alcosensorem wykazało u dwóch z nich ponad 0,5 mg/l. | …u dwóch z nich ponad [DANE O ZDROWIU]. |
| Urządzenie Alcosensor IV ma błąd pomiaru 0,02 mg/l. | …ma błąd pomiaru [DANE O ZDROWIU]. |
| Alkomat Alcoblow ma dokładność 0,01 mg/l. | …ma dokładność [DANE O ZDROWIU]. |

Wycieki, które wyjątek dawał (kontrola r3): „przebadano 25 kierowców, w tym kierującego Oplem Jana Nowaka, u którego
badanie alkomatem wykazało 0,61 mg/l” (jawne i nieidempotentne), osoba w nagłówku notatki („Dotyczy: Jan Nowak …
przebadali 340 kierowców, a badanie alkomatem wymienionego wykazało 0,61 mg/l”).

## B. Rola w kolumnie Uwagi (RE_NOTE_ROLE*, RE_STAFF_COLUMN, RE_NOTE_STATE_TURN)

| Wejście | Wynik |
|---|---|
| Lp. / Nazwisko i imię / Uwagi: „Kowalski Jan — wykładowca: profilaktyka cukrzycy”, „Nowak Anna — wykładowca: depresja u seniorów” | obie komórki [DANE O ZDROWIU] |
| Tabela z kolumną Funkcja: „lekarz — specjalista chorób zakaźnych” | [DANE O ZDROWIU] |
| Funkcja: „pielęgniarka — szczepienia przeciw grypie i COVID-19” | [DANE O ZDROWIU] |
| Funkcja: „psycholog — prowadzi grupę wsparcia dla osób z depresją” | [DANE O ZDROWIU] |
| Funkcja: „wykładowca — temat: profilaktyka cukrzycy” | [DANE O ZDROWIU] |
| Funkcja: „terapeuta — prowadząca: warsztaty o depresji” | [DANE O ZDROWIU] |

Wycieki, które wyjątek dawał: „pedagog — zajęcia ograniczone. Przyczyna: depresja” (dwukropek po wyrazie),
kolumna „Zawód” w wykazie klientów: „murarz — specjalista psychiatra zalecił leczenie odwykowe”, „nauczyciel —
prowadzi zajęcia po powrocie z leczenia odwykowego”.

## C. Zdanie-reguła z rolą rodzajową (ruleRelativeSentence)

| Wejście | Wynik |
|---|---|
| Pacjent, który przerwał leczenie, traci miejsce w kolejce. | Pacjent, który [DANE O ZDROWIU], traci miejsce w kolejce. |
| Kierowca, który pije alkohol w czasie pracy, podlega karze dyscyplinarnej. | Kierowca, który [DANE O ZDROWIU] w czasie pracy, podlega… |
| Dziecko, które ukończyło 16 lat i ma orzeczenie o umiarkowanym stopniu niepełnosprawności, otrzymuje zasiłek pielęgnacyjny. | …i ma [DANE O ZDROWIU], otrzymuje zasiłek pielęgnacyjny. |
| Każdy pracownik, który przebywa na zwolnieniu lekarskim, otrzymuje 80% wynagrodzenia. | …przebywa na [DANE O ZDROWIU], otrzymuje 80% wynagrodzenia. |

## D. Podmiot ilościowy z czasownikiem w liczbie pojedynczej (RE_QUANT_SUBJECT)

Własna próba wycieku przed wycofaniem: „Lokator spod 12 przerwał leczenie odwykowe.” i „Klient 12 przerwał leczenie
odwykowe.” dawały wynik jawny (HEAD: [DANE O ZDROWIU]). Lista wykluczeń przed liczbą nie domyka klasy.

| Wejście | Wynik |
|---|---|
| Spośród 23 osób skierowanych na leczenie 9 pije nadal, a 14 utrzymuje abstynencję. | …9 [DANE O ZDROWIU], a 14 utrzymuje abstynencję. |
| Spośród 20 uczestników 9 pije nadal. | …9 [DANE O ZDROWIU]. |
| Problem: część klientów OPS terapii nie podjęła mimo skierowania (35 osób). | część klientów OPS [DANE O ZDROWIU] mimo skierowania (35 osób). |
| Połowa uczestników przerwała terapię w pierwszym miesiącu. | Połowa uczestników [DANE O ZDROWIU] w pierwszym miesiącu. |
| Z 40 uczestników programu 6 przerwało leczenie przed czasem. | …6 przerwało [DANE O ZDROWIU] przed czasem. |
| Z 40 pacjentów 6 przerwało leczenie przed czasem. | …6 przerwało [DANE O ZDROWIU] przed czasem. |
| Obecnie 12 nauczycieli przebywa na zwolnieniu lekarskim. | …przebywa na [DANE O ZDROWIU]. |
| Żaden z uczestników nie przerwał terapii. | Żaden z uczestników nie [DANE O ZDROWIU]. |

## Zwolnienie z kary: znana luka (naprawiona 2026-12-22)

Data między imiesłowem i zakładem albo karą idzie pod tę samą maskę (`RELEASE_DATE` w `passes/sensitive.ts`).
Stan sprzed naprawy:

| Wejście | Wynik |
|---|---|
| Pan Jan Nowak został warunkowo zwolniony z dniem 5 maja 2024 r. z Zakładu Karnego w Wołowie. | jawne poza osobą (tak samo w HEAD): „warunkowo zwolniony” bez „przedterminowo”, z okolicznikiem między imiesłowem i zakładem |

## Wizyta służbowa w zakładzie karnym: znaczniki jak w HEAD (2026-12-08)

Poszerzenia RE_VISIT_MARK z tej sesji wycofane (podczas…, w ramach interwencji/monitoringu/…, w sprawie…,
gdzie przeprowadził/przekazał/omówił…, Dzień Otwarty). Te zdania są nadmaskowane tak samo jak w HEAD:

| Wejście | Wynik |
|---|---|
| Poseł na Sejm RP był w Zakładzie Karnym w Sztumie w ramach interwencji poselskiej. | był [DANE SZCZEGÓLNE] w ramach… |
| Kierownik Referatu przebywał w Areszcie Śledczym w Elblągu, gdzie przeprowadził kontrolę. | przebywał [DANE SZCZEGÓLNE], gdzie… |
| Wójt Gminy przebywał w Areszcie Śledczym w Elblągu podczas Dnia Otwartego. | przebywał [DANE SZCZEGÓLNE] podczas… |
| Sekretarz Gminy był w Areszcie Śledczym w Elblągu w sprawie zatrudnienia skazanych. | był [DANE SZCZEGÓLNE] w sprawie… |

## Zdanie względne z „trafił” przy funkcji służbowej: nadmaskowanie (świadomie, bez zmian)

| Wejście | Wynik (HEAD: nazwa jawna) |
|---|---|
| Areszt Śledczy w Krakowie, do którego trafił nowy dyrektor Pan Jan Nowak, przeszedł remont. | [DANE SZCZEGÓLNE], do którego trafił nowy dyrektor Pan [IMIĘ I NAZWISKO], przeszedł remont. |

„trafił” przy osobie to zwykle osadzenie; odróżnienie objęcia stanowiska (dyrektor, komendant) od osadzenia wymaga
reguły pod rolę, a fałszywe jawne „trafił Pan X” byłoby wyciekiem. Kierunek bezpieczniejszy dla prywatności.

## „Ustawa przewiduje … zwolnienie jego syna”: jawne jak w HEAD

Odsłania to nie RE_LAW_PROVIDES (ten blokuje zaimek), tylko inny mechanizm zdań z przepisem w podmiocie;
wynik taki sam jak w HEAD. Do sprawdzenia osobno.

## Nadmaskowanie pracownika placówki w zdaniu względnym (kontrola końcowa, bez zmian)

- „Areszt Śledczy w Krakowie, gdzie przyjęto Pana Jana Nowaka na stanowisko wychowawcy, ogłosił nabór.”
  i „Dom Dziecka w Rzeszowie, w którym od 2019 r. mieszka dyrektor Pan Jan Nowak, przeszedł remont.”:
  nazwa placówki dostaje `[DANE SZCZEGÓLNE]` (HEAD: jawna). Brak znaku pracy („na stanowisko”, funkcja przy osobie).
- „Pan Jan Nowak jest obecnie w tym areszcie kierownikiem działu ewidencji.”: przysłówek „obecnie/nadal”
  liczy się jako pobyt, orzecznik z funkcją w narzędniku nie jest sprawdzany.

## Poprawki strukturalne (druga część dnia): znane luki bez regresji wobec HEAD

- „Pacjent  Bożydar  Grzęda” i „Nazwisko    Grzęda    Imię    Bożydar”: naprawione 2026-12-24
  (`passAlignedPersonFields`). „Koza B.”, „Grzęda B.” na liście za etykietą jawne (wzorzec
  „Nazwisko I.” tylko z nazwiskiem ze słownika, inaczej „Sala A.”, „Etap B.” dostawały znacznik).
- Nagłówek „Imię i nazwisko⇥Diagnoza⇥Stopień”: „Diagnoza” dostaje `[IMIĘ I NAZWISKO]`.
  Naprawione 2026-12-23: wiersz z osobami pod spodem to nagłówek tabeli. Sam nagłówek bez wierszy
  albo z osobami wyłącznie spoza słownika pod nim dalej dostaje znacznik.
- „Areszt Śledczy w Białymstoku Oddział Zewnętrzny w Hajnówce” jako adres strony: maska obejmuje
  tylko część nazwy, miejscowość oddziału jawna. Naprawione 2026-12-24 (cała nazwa pod maską, też w zdaniu
  o pobycie). Dalej jawne: szyk odwrócony („Oddział Zewnętrzny w Hajnówce Aresztu Śledczego w Białymstoku”)
  i oddział dopisany dopiero za ulicą i kodem zakładu.
