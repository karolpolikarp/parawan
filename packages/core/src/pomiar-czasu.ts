// Pomiar czasu dla testów złożoności (rdzeń i aplikacja web). Tylko dla testów: żaden moduł
// rdzenia go nie importuje, a tsconfig.build.json ma jawną listę wejść, więc plik nie trafia do
// dist ani do paczki npm.
//
// Testy czasu liniowego porównują krótkie wejście z kilka razy dłuższym (przy 4 razy dłuższym
// kod liniowy daje stosunek ok. 4, kwadratowy ok. 16, próg 6). Pojedynczy pomiar, a nawet minimum
// z 3 prób, dawał na runnerze GitHuba (Node 20, 4 rdzenie, pliki testów równolegle) 6,1–6,6 przy
// niezmienionym kodzie: długi przebieg częściej trafia na wywłaszczenie procesu albo GC.
// Szum tylko dodaje czasu, więc minimum z wielu prób zbiega z góry do prawdziwego czasu każdego
// rozmiaru, a stosunek minimów do prawdziwego stosunku: ok. 4 dla kodu liniowego, ok. 16 dla
// kwadratowego. Stąd:
// - pomiary na przemian krótki i długi, żeby dryf maszyny rozkładał się na oba rozmiary;
// - RUNDY_BAZOWE rund zawsze, a kolejne tylko wtedy, gdy wynik jeszcze nie mieści się w progu
//   (dopomiarowanie), do MAKS_RUND albo do BUDZET_MS. Regresja kwadratowa ma prawdziwy stosunek
//   ok. 16, więc kolejne rundy tylko go dokładniej potwierdzają i test pada najpóźniej po budżecie.
// - dopomiarowanie przy przeciążonym procesorze (więcej wątków niż rdzeni) nie wystarcza:
//   pojedynczy krótki przebieg mieści się w jednym przydziale czasu planisty i zwykle trafia na
//   czysty pomiar, a długi zawsze dostaje wywłaszczenia. Minimum krótkich zbiega wtedy do
//   prawdziwego czasu, a minimum długich nie, więc stosunek rośnie z obciążeniem, a nie
//   z rozmiarem: kod liniowy dał na CI 6,29 po całym budżecie (G7, PR #30), a lokalnie przy
//   3 procesach na 1 rdzeniu do 8,95 (13 z 60 wywołań ponad progiem).
// - dlatego każda runda dopomiarowania to kanapka: k/2 krótkich, jeden długi, k/2 krótkich, gdzie
//   k krótkich trwa tyle co jeden długi. Obie strony dostają to samo okno zegara i to samo
//   obciążenie, a stosunek kanapki to suma długich do sumy krótkich ze wszystkich kanapek (razy k).
//   Wywłaszczenia rozkładają się na oba rozmiary po równo, więc kolejne kanapki zbliżają ten
//   stosunek do prawdziwego także pod obciążeniem.
// - stosunek kanapki to stosunek średnich, a nie minimów, więc bez obciążenia wychodzi niższy niż
//   stosunek minimów (krótki przebieg częściej trafia na czysty pomiar także bez obciążenia).
//   Sama kanapka przepuszczałaby więc słabe regresje: wersja z minimum średnich krótkich przeciw
//   minimum pojedynczych długich przepuszczała sztuczny składnik kwadratowy 25% czasu krótkiego
//   wejścia w 2 z 16 wywołań zamiast w 0 z 16. Stąd wynik to stosunek minimów pojedynczych
//   przebiegów (jak bez kanapki), obniżony najwyżej do SZUM_KANAPKI razy stosunek kanapki i nigdy
//   poniżej 1/MAKS_KOREKTY stosunku minimów (twardy sufit korekty). Bez obciążenia SZUM_KANAPKI
//   razy kanapka leży nad stosunkiem minimów i wynik jest ten sam co bez kanapki, a regresja
//   kwadratowa (stosunek minimów co najmniej 16) daje zawsze co najmniej 16/2,5 = 6,4.
// Asercje zostają w testach bez zmian (ten sam próg): zmienia się tylko estymator.

/** Rundy zawsze wykonywane (każda: krótkie, potem długie wejście). Test z szerokim zapasem
 *  (próg dwa razy nad stosunkiem kodu liniowego) może zacząć od jednej rundy, jak dawniej
 *  pojedynczy pomiar, i dostać kolejne tylko wtedy, gdy ta nie mieści się w progu. */
export const RUNDY_BAZOWE = 3;
/** Górna granica rund z dopomiarowaniem. */
export const MAKS_RUND = 20;
/** Czas na dopomiarowanie (ms), liczony od początku pomiaru. */
export const BUDZET_MS = 4000;
/** Najwięcej krótkich przebiegów w jednej kanapce. */
export const MAKS_SERII = 64;
/** Najmniej kanapek, od których działa korekta; tyle wykonuje się także po budżecie. Jedna
 *  kanapka bywa przypadkiem (długi na czystym oknie, krótkie na zakłóconym). */
export const KANAPKI_MIN = 3;
/** Mnożnik stosunku kanapki. Pomiar 2026-11-28 (Node 20, G7 i klasa 12): bez obciążenia ze
 *  składnikiem kwadratowym 25% kanapka 6,2–7,2, czyli razy 1,1 co najmniej 6,8; kod liniowy przy
 *  3 procesach na 1 rdzeniu najwyżej 5,2, czyli razy 1,1 najwyżej 5,8. */
export const SZUM_KANAPKI = 1.1;
/** Najwyżej tyle razy kanapka obniża stosunek minimów (twardy sufit korekty). */
export const MAKS_KOREKTY = 2.5;
/**
 * Limit czasu testu, który woła bestTimes: domyślne 5 s vitesta nie mieści dopomiarowania pod
 * obciążeniem CI. Ten limit chroni tylko przed zawieszeniem; złożoność sprawdza asercja progu.
 */
export const LIMIT_TESTU_CZASU = 30_000;

/** Próg: liczba to największy dopuszczalny stosunek długi/krótki, funkcja to dowolny warunek. */
export type Prog = number | ((krotki: number, dlugi: number) => boolean);

/**
 * Czasy krótkiego i długiego wejścia, mierzone na przemian, z dopomiarowaniem, dopóki wynik nie
 * spełnia progu (patrz komentarz na górze pliku). `time` zwraca czas jednego przebiegu w ms.
 * Długi czas to zawsze minimum pojedynczych przebiegów. Krótki to minimum pojedynczych, a po
 * dopomiarowaniu czas wynikający ze stosunku po korekcie kanapką (nigdy mniejszy od minimum).
 * Test sprawdza zwrócone czasy tym samym progiem.
 */
export function bestTimes<T>(
  time: (input: T) => number,
  small: T,
  big: T,
  prog: Prog = 6,
  rundy = RUNDY_BAZOWE,
): [number, number] {
  const ok = typeof prog === 'number' ? (a: number, b: number) => b < prog * a : prog;
  const start = performance.now();
  let a = Infinity;
  let b = Infinity;
  for (let i = 1; i <= rundy; i++) {
    a = Math.min(a, time(small));
    b = Math.min(b, time(big));
  }
  if (ok(a, b) || performance.now() - start > BUDZET_MS) return [a, b];
  // k krótkich trwa tyle co jeden długi; połowa przed długim, połowa po nim.
  const k = Math.max(2, Math.min(MAKS_SERII, Math.round(b / Math.max(a, 1e-3))));
  let kanapki = 0;
  let sumaDlugich = 0;
  let sumaKrotkich = 0;
  let wynik: [number, number] = [a, b];
  for (let i = rundy + 1; i <= MAKS_RUND; i++) {
    for (let j = 0; j < k; j++) {
      if (j === k >> 1) {
        const t = time(big);
        sumaDlugich += t;
        b = Math.min(b, t);
      }
      const t = time(small);
      sumaKrotkich += t;
      a = Math.min(a, t);
    }
    kanapki++;
    const kanapka = (sumaDlugich * k) / sumaKrotkich;
    const minima = b / a;
    // Korekta dopiero od KANAPKI_MIN kanapek.
    const q =
      kanapki < KANAPKI_MIN
        ? minima
        : Math.min(minima, Math.max(SZUM_KANAPKI * kanapka, minima / MAKS_KOREKTY));
    wynik = [b / q, b];
    if (ok(wynik[0], wynik[1])) break;
    // Najdłuższy pomiar: BUDZET_MS plus jedna kanapka (ok. dwa długie przebiegi), a przy wolnej
    // maszynie co najmniej KANAPKI_MIN kanapek.
    if (kanapki >= KANAPKI_MIN && performance.now() - start > BUDZET_MS) break;
  }
  return wynik;
}

/**
 * Najkrótszy czas (ms) jednego przebiegu `run` do testu z bezwzględnym limitem. Drugi i trzeci
 * pomiar tylko wtedy, gdy poprzedni przekroczył limit, ale nie więcej niż trzykrotnie: chwilowe
 * obciążenie maszyny nie zatrzymuje testu, a regresja (zwykle wielokrotnie ponad limit) pada od
 * razu, bez czekania na kolejne próby.
 */
export function fastestMs(run: () => unknown, limitMs: number, proby = 3): number {
  let best = Infinity;
  for (let i = 0; i < proby; i++) {
    const t0 = performance.now();
    run();
    best = Math.min(best, performance.now() - t0);
    if (best < limitMs || best >= 3 * limitMs) break;
  }
  return best;
}
