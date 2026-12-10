// Pomiar czasu dla testów złożoności (rdzeń i aplikacja web). Tylko dla testów: żaden moduł
// rdzenia go nie importuje, a tsconfig.build.json ma jawną listę wejść, więc plik nie trafia do
// dist ani do paczki npm.
//
// Testy czasu liniowego porównują krótkie wejście z kilka razy dłuższym (przy 4 razy dłuższym
// kod liniowy daje stosunek ok. 4, kwadratowy ok. 16, próg 6). Pojedynczy pomiar, a nawet minimum
// z 3 prób, dawał na runnerze GitHuba (Node 20, 4 rdzenie, pliki testów równolegle) 6,1–6,6 przy
// niezmienionym kodzie: długi przebieg częściej trafia na wywłaszczenie procesu albo GC.
//
// Dwa zegary:
// - zegar ścienny (`time` testu, performance.now): minimum z wielu prób zbiega z góry do
//   prawdziwego czasu, dopóki procesor nie jest przeciążony. Przy przeciążeniu (więcej gotowych
//   wątków niż rdzeni) pojedynczy krótki przebieg mieści się w jednym przydziale czasu planisty
//   i zwykle trafia na czysty pomiar, a długi zawsze dostaje wywłaszczenia. Minimum krótkich
//   zbiega wtedy do prawdziwego czasu, a minimum długich nie, więc stosunek rośnie z obciążeniem,
//   a nie z rozmiarem: kod liniowy dał na CI 6,29 po całym budżecie (G7, PR #30), a lokalnie przy
//   2 pętlach na tym samym rdzeniu stosunek minimów sięga 10–50. Żaden estymator zegara ściennego
//   tego nie usuwa: wersja z kanapką (krótkie–długi–krótkie w tym samym oknie) zaniżała stosunek
//   pod obciążeniem o ok. 20% i dalej oblewała kod liniowy.
// - czas procesora procesu (process.cpuUsage): nie rośnie, kiedy proces czeka na rdzeń, więc
//   wywłaszczenie nie dokłada nic żadnemu rozmiarowi. To usuwa przyczynę, a nie skutek. Obejmuje
//   też GC wywołane przez przebieg, czyli pracę rzeczywistą. Na Linuksie (CI) zegar ma
//   rozdzielczość mikrosekund, na Windows krok ok. 15,6 ms (tik planisty), więc pojedynczy krótki
//   przebieg (kilka ms) da 0 albo 15,6. Dlatego czas procesora czyta się tylko na granicach
//   bloków: blok to stała, z góry policzona liczba przebiegów jednego rozmiaru, trwająca co
//   najmniej TIKI_BLOKU kroków zegara. Błąd zaokrąglenia przypada wtedy na blok, a nie na
//   przebieg. Liczba przebiegów w bloku nie zależy od odczytu zegara (blok kończony po
//   przekroczeniu progu czasu procesora kończyłby się zaraz po tiku i dawał błąd systematyczny,
//   inny dla krótkich i długich przebiegów). Na Windows przy zagłodzonym procesie naliczanie
//   bywa niedokładne o kilka kroków na blok (2 pętle na tym samym rdzeniu: proces dostaje ok.
//   1/10 rdzenia, ok. 0,5 s procesora w MAKS_SCIANY_MS). Pomiar sondą 2026-11-28 (po 10 wywołań):
//   kod liniowy 2,8–5,1 przy prawdziwym 3,7–3,9 (0 z 60 ponad progiem), składnik kwadratowy 25%
//   średnio 6,2–6,4 przy prawdziwym 6,3 (pada 13 z 20), 40% średnio 6,0–6,8 przy prawdziwym
//   7,2–7,4 (pada 29 z 40). Bez obciążenia 25% pada 8 z 8 na wywołanie testu. Na Linuksie
//   suma czasu użytkownika i systemu pochodzi z dokładnego licznika planisty, więc ten rozrzut
//   nie powinien występować (nie sprawdzone lokalnie, tylko na Windows).
// Przebieg pomiaru:
// - RUNDY_BAZOWE rund na przemian krótki i długi. Jeśli stosunek minimów zegara ściennego mieści
//   się w progu, a proces nie był zagłodzony (UDZIAL_RDZENIA), wynik to te minima (jak dawniej;
//   nieobciążona maszyna z kodem liniowym kończy tutaj). Zagłodzony proces ma zawyżony także
//   krótki przebieg, więc minima mogą wtedy przepuścić regresję (sonda: stosunek minimów 0,2–2,4).
// - inaczej dopomiarowanie zegarem procesora, zawsze, także gdy rundy bazowe trwały długo: bloki
//   na przemian długich i krótkich. Wynik to średni czas procesora przebiegu każdego rozmiaru.
//   Wcześniej, od MIN_BLOKOW bloków na stronę, pomiar kończy się tylko wtedy, gdy próg spełnia
//   pesymistyczna para (średnia krótkich minus 2 błędy standardowe, długich plus 2; błąd
//   z rozrzutu bloków), więc wcześniejsze zakończenie nie wybiera szczęśliwego szumu. Inaczej
//   trwa do BUDZET_MS czasu procesora albo MAKS_SCIANY_MS zegara ściennego i wynik to średnie.
// - obciążenie maszyny nie wchodzi do estymatora, więc słaba regresja (np. składnik kwadratowy
//   25% czasu krótkiego wejścia, przy 4 razy dłuższym stosunek ok. 6,3) pada z prawdopodobieństwem
//   zależnym głównie od odległości od progu i liczby bloków. Przy skrajnym zagłodzeniu na Windows
//   zostaje rozrzut i ściąganie silnych regresji o ok. 10% w dół (liczby wyżej). Żadnej korekty
//   w dół ani sufitu korekty, więc nie ma też gwarancji „regresja kwadratowa zawsze pada”: pada
//   tak pewnie, jak dokładny jest pomiar.
// - bez zegara procesora (przeglądarka) dopomiarowanie zbiera minima zegara ściennego do
//   BUDZET_MS, jak przed tą zmianą.
// Asercje zostają w testach bez zmian (ten sam próg): zmienia się tylko estymator.

/** Rundy zawsze wykonywane (każda: krótkie, potem długie wejście). Test z szerokim zapasem
 *  (próg dwa razy nad stosunkiem kodu liniowego) może zacząć od jednej rundy, jak dawniej
 *  pojedynczy pomiar, i dostać kolejne tylko wtedy, gdy ta nie mieści się w progu. */
export const RUNDY_BAZOWE = 3;
/** Czas procesora (ms) dopomiarowania, obie strony razem. */
export const BUDZET_MS = 3000;
/** Twardy limit zegara ściennego dopomiarowania (ms). Przy procesorze zajętym przez inne procesy
 *  proces dostaje mały ułamek rdzenia i BUDZET_MS czasu procesora trwałby dłużej niż limit testu;
 *  wtedy pomiar kończy się po tym limicie z mniejszą liczbą bloków. */
export const MAKS_SCIANY_MS = 6000;
/** Najmniejsza długość bloku w krokach zegara procesora i w ms. */
export const TIKI_BLOKU = 10;
export const MIN_BLOK_MS = 30;
/** Najmniej czasu procesora po każdej stronie (w krokach zegara), z którym pomiar może się
 *  skończyć po MAKS_SCIANY_MS. Na Linuksie krok to mikrosekundy, więc warunek jest pusty. */
export const MIN_TIKOW_STRONY = 10;
/** Najmniejszy udział czasu procesora w czasie ściennym rund bazowych, przy którym wynik mogą
 *  dać minima zegara ściennego. Nieobciążona maszyna daje ok. 1 (wątki GC czasem więcej), przy
 *  dwóch pętlach na tym samym rdzeniu ok. 0,1–0,3. Na Windows krok zegara procesora (15,6 ms)
 *  przy krótkich rundach bazowych daje do kilkunastu procent błędu, stąd zapas. */
export const UDZIAL_RDZENIA = 0.7;
/** Wcześniejsze zakończenie dopomiarowania dopiero od tylu bloków na stronę. */
export const MIN_BLOKOW = 3;
/**
 * Limit czasu testu, który woła bestTimes: domyślne 5 s vitesta nie mieści dopomiarowania pod
 * obciążeniem CI. Ten limit chroni tylko przed zawieszeniem; złożoność sprawdza asercja progu.
 * Test woła bestTimes do trzech razy (np. trzy jednostki tekstu), a przy rdzeniu zajętym przez
 * dwa inne procesy jedno wywołanie trwa do ok. MAKS_SCIANY_MS plus rundy bazowe, czyli ok. 8 s.
 */
export const LIMIT_TESTU_CZASU = 60_000;

/** Próg: liczba to największy dopuszczalny stosunek długi/krótki, funkcja to dowolny warunek. */
export type Prog = number | ((krotki: number, dlugi: number) => boolean);

/** Czas procesora procesu w ms albo null, gdy środowisko go nie podaje (przeglądarka). */
// Przez globalThis z własnym typem: aplikacja web (tsconfig bez typów Node) też importuje ten plik.
const proces = (globalThis as { process?: { cpuUsage?: () => { user: number; system: number } } })
  .process;
const cpuMs: (() => number) | null =
  typeof proces?.cpuUsage === 'function'
    ? () => {
        const u = (proces as { cpuUsage: () => { user: number; system: number } }).cpuUsage();
        return (u.user + u.system) / 1000;
      }
    : null;

let tik: number | null | undefined;
/** Krok zegara procesora (ms): ok. 0,001 na Linuksie, ok. 15,6 na Windows; null bez zegara. */
export function tikProcesora(): number | null {
  if (tik !== undefined) return tik;
  tik = null;
  if (!cpuMs) return tik;
  // Trzy przyrosty zegara w ciasnej pętli; krok to mediana. Limit ścienny jest hojny, bo przy
  // zajętym rdzeniu proces dostaje ok. 1/10 czasu, a trzy kroki na Windows to ok. 47 ms procesora.
  const t0 = performance.now();
  let c = cpuMs();
  const kroki: number[] = [];
  while (kroki.length < 3 && performance.now() - t0 < 5000) {
    const d = cpuMs() - c;
    if (d > 0) {
      kroki.push(d);
      c += d;
    }
  }
  if (kroki.length) tik = kroki.sort((x, y) => x - y)[kroki.length >> 1];
  return tik;
}

/** Bloki jednego rozmiaru: łączny czas procesora, łączna liczba przebiegów i średnie bloków. */
class Bloki {
  czas = 0;
  przebiegi = 0;
  srednieBlokow: number[] = [];
  dodaj(czas: number, przebiegi: number): void {
    this.czas += czas;
    this.przebiegi += przebiegi;
    this.srednieBlokow.push(czas / przebiegi);
  }
  get srednia(): number {
    return this.czas / this.przebiegi;
  }
  /** Błąd standardowy średniej z rozrzutu średnich bloków. */
  get blad(): number {
    const m = this.srednieBlokow.length;
    if (m < 2) return Infinity;
    const sr = this.srednieBlokow.reduce((x, y) => x + y, 0) / m;
    const war = this.srednieBlokow.reduce((x, y) => x + (y - sr) ** 2, 0) / (m - 1);
    return Math.sqrt(war / m);
  }
}

/**
 * Czasy krótkiego i długiego wejścia (patrz komentarz na górze pliku). `time` zwraca czas jednego
 * przebiegu w ms na zegarze ściennym; czas procesora bestTimes mierzy sam wokół bloków wywołań.
 * Wynik to minima zegara ściennego, jeśli mieszczą się w progu po rundach bazowych, a inaczej
 * średnie czasu procesora z dopomiarowania. Test sprawdza zwrócone czasy tym samym progiem.
 */
export function bestTimes<T>(
  time: (input: T) => number,
  small: T,
  big: T,
  prog: Prog = 6,
  rundy = RUNDY_BAZOWE,
): [number, number] {
  const ok = typeof prog === 'number' ? (a: number, b: number) => b < prog * a : prog;
  let a = Infinity;
  let b = Infinity;
  const bazaSciana0 = performance.now();
  const bazaCpu0 = cpuMs?.() ?? 0;
  for (let i = 1; i <= rundy; i++) {
    a = Math.min(a, time(small));
    b = Math.min(b, time(big));
  }
  // Minima zegara ściennego tylko wtedy, gdy proces miał rdzeń dla siebie (czas procesora rund
  // bazowych co najmniej UDZIAL_RDZENIA ich czasu ściennego). Przy zagłodzonym procesie przeczy
  // im nie tylko zawyżony długi: krótki też bywa zawyżony i stosunek minimów wychodzi za niski,
  // czyli przepuściłby regresję.
  const sytyRdzen =
    !cpuMs || cpuMs() - bazaCpu0 >= UDZIAL_RDZENIA * (performance.now() - bazaSciana0);
  if (sytyRdzen && ok(a, b)) return [a, b];
  const krok = tikProcesora();
  const sciana0 = performance.now();
  if (!cpuMs || krok === null) {
    while (!ok(a, b) && performance.now() - sciana0 < BUDZET_MS) {
      a = Math.min(a, time(small));
      b = Math.min(b, time(big));
    }
    return [a, b];
  }
  const cpu = cpuMs;
  const blokMs = Math.max(TIKI_BLOKU * krok, MIN_BLOK_MS);
  const krotkie = new Bloki();
  const dlugie = new Bloki();
  // Strona ma dość pomiaru, żeby blok wolno było uciąć, a wynik oddać po limicie zegara ściennego.
  const dosc = (p: Bloki): boolean => p.czas >= MIN_TIKOW_STRONY * krok;
  const poLimicie = (): boolean => performance.now() - sciana0 > MAKS_SCIANY_MS;
  // Blok o z góry ustalonej liczbie przebiegów; czas procesora tylko na jego granicach. Blok
  // przerywa tylko limit zegara ściennego (niezależny od odczytu zegara procesora) i tylko po
  // stronie, która ma już dość pomiaru; taki niepełny blok się odrzuca, bo kilka przebiegów to za
  // mało kroków zegara (pomiar 2026-11-28: ucięty blok krótkich dawał 0 ms i stosunek 5,7 przy
  // prawdziwym 3,9, a strona z samym uciętym blokiem średnią 0).
  const blok = (x: T, ile: number, cel: Bloki): void => {
    const c0 = cpu();
    let i = 0;
    while (i < ile && !(dosc(cel) && poLimicie())) {
      time(x);
      i++;
    }
    if (i === ile) cel.dodaj(cpu() - c0, i);
  };
  // Liczba przebiegów w bloku. Na początku z minimum zegara ściennego (zagłodzony proces ma je
  // zawyżone, więc blok wychodzi za krótki, nigdy za długi). Potem ze średniej czasu procesora,
  // ale dopiero gdy strona zebrała co najmniej dwa kroki zegara: wcześniejszy odczyt bywa zerem
  // (krótki blok między tikami) i dałby blok tysięcy przebiegów. Do tego czasu podwajanie.
  const ile = (p: Bloki, sciana: number, poprzednio: number): number => {
    const szac = p.czas >= 2 * krok ? p.srednia : p.przebiegi ? blokMs / (2 * poprzednio) : sciana;
    return Math.max(1, Math.ceil(blokMs / Math.max(szac, 1e-3)));
  };
  let ileDlugich = 0;
  let ileKrotkich = 0;
  const cpu0 = cpu();
  for (;;) {
    ileDlugich = ile(dlugie, b, ileDlugich);
    blok(big, ileDlugich, dlugie);
    ileKrotkich = ile(krotkie, a, ileKrotkich);
    blok(small, ileKrotkich, krotkie);
    const wynik: [number, number] = [krotkie.srednia, dlugie.srednia];
    const m = Math.min(krotkie.srednieBlokow.length, dlugie.srednieBlokow.length);
    if (m >= MIN_BLOKOW && ok(wynik[0] - 2 * krotkie.blad, wynik[1] + 2 * dlugie.blad))
      return wynik;
    if (m >= MIN_BLOKOW && cpu() - cpu0 > BUDZET_MS) return wynik;
    // Po limicie zegara ściennego dopiero, gdy obie strony mają dość pomiaru (inaczej kilka
    // dodatkowych bloków, przy zagłodzonym procesie zwykle 1–2 s).
    if (dosc(krotkie) && dosc(dlugie) && poLimicie()) return wynik;
  }
}

/**
 * Najkrótszy czas (ms) jednego przebiegu `run` do testu z bezwzględnym limitem. Drugi i trzeci
 * pomiar tylko wtedy, gdy poprzedni przekroczył limit, ale nie więcej niż trzykrotnie: chwilowe
 * obciążenie maszyny nie zatrzymuje testu, a regresja (zwykle wielokrotnie ponad limit) pada od
 * razu, bez czekania na kolejne próby. Czas przebiegu to mniejszy z czasu ściennego i czasu
 * procesora powiększonego o krok jego zegara: przebieg jednowątkowy nie zużyje więcej procesora,
 * niż trwał, a czas oczekiwania na rdzeń zajęty przez inne procesy nie jest jego kosztem. Krok
 * zegara (na Windows 15,6 ms) dodaje się, żeby zaokrąglenie w dół nie przepuściło przebiegu tuż
 * nad limitem.
 */
export function fastestMs(run: () => unknown, limitMs: number, proby = 3): number {
  const krok = tikProcesora();
  let best = Infinity;
  for (let i = 0; i < proby; i++) {
    const c0 = cpuMs?.() ?? 0;
    const t0 = performance.now();
    run();
    const sciana = performance.now() - t0;
    best = Math.min(best, cpuMs && krok !== null ? Math.min(sciana, cpuMs() - c0 + krok) : sciana);
    if (best < limitMs || best >= 3 * limitMs) break;
  }
  return best;
}
