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
// - w dopomiarowaniu krótkie wejście idzie serią tylu przebiegów, ile razy długie trwa dłużej
//   (średnia z serii). Przy przeciążonym procesorze (więcej wątków niż rdzeni) pojedynczy krótki
//   przebieg mieści się w jednym przydziale czasu planisty i zwykle trafia na czysty pomiar, a
//   długi zawsze dostaje wywłaszczenia. Minimum krótkich zbiega wtedy do prawdziwego czasu, a
//   minimum długich nie, więc stosunek rośnie z obciążeniem, a nie z rozmiarem, i więcej rund go
//   nie obniża: kod liniowy dał na CI 6,29 po całym budżecie (G7, PR #30, test 4962 ms), a lokalnie
//   przy 3 procesach na 1 rdzeniu do 8,0 (6 z 30 pomiarów ponad progiem). Seria krótkich trwa tyle
//   co jeden długi, więc oba pomiary mają tę samą szansę na czyste okno (ten sam test: 0 z 60,
//   najwyżej 5,97). Pierwsze rundy zostają pojedyncze, więc bez obciążenia koszt się nie zmienia.
// Asercje zostają w testach bez zmian (ten sam próg): zmienia się tylko estymator.

/** Rundy zawsze wykonywane (każda: krótkie, potem długie wejście). Test z szerokim zapasem
 *  (próg dwa razy nad stosunkiem kodu liniowego) może zacząć od jednej rundy, jak dawniej
 *  pojedynczy pomiar, i dostać kolejne tylko wtedy, gdy ta nie mieści się w progu. */
export const RUNDY_BAZOWE = 3;
/** Górna granica rund z dopomiarowaniem. */
export const MAKS_RUND = 20;
/** Czas na dopomiarowanie (ms), liczony od początku pomiaru. */
export const BUDZET_MS = 4000;
/** Najdłuższa seria krótkich przebiegów w jednej rundzie. */
export const MAKS_SERII = 64;
/**
 * Limit czasu testu, który woła bestTimes: domyślne 5 s vitesta nie mieści dopomiarowania pod
 * obciążeniem CI. Ten limit chroni tylko przed zawieszeniem; złożoność sprawdza asercja progu.
 */
export const LIMIT_TESTU_CZASU = 30_000;

/** Próg: liczba to największy dopuszczalny stosunek długi/krótki, funkcja to dowolny warunek. */
export type Prog = number | ((krotki: number, dlugi: number) => boolean);

/**
 * Minimalne czasy krótkiego i długiego wejścia, mierzone na przemian, z dopomiarowaniem, dopóki
 * wynik nie spełnia progu (patrz komentarz na górze pliku). `time` zwraca czas jednego przebiegu
 * w ms. Po dopomiarowaniu krótki czas to minimum średnich z serii, a długi to minimum z tych
 * samych rund. Test sprawdza zwrócone czasy tym samym progiem.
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
  // Dwie pary minimów: pierwsze rundy (pojedynczy krótki przebieg) i dopomiarowanie (średnia
  // z serii krótkich). Para z serii ma własne minimum długich, żeby obie strony miały tyle samo
  // pomiarów: minimum z kilku pojedynczych długich przy jednej serii zaniżało stosunek (sztuczny
  // składnik kwadratowy 25% przechodził w 3 z 16 wywołań zamiast w 1 z 16).
  const pojedyncze: [number, number] = [Infinity, Infinity];
  const serie: [number, number] = [Infinity, Infinity];
  for (let i = 1; i <= MAKS_RUND; i++) {
    const wSerii = i > rundy;
    const para = wSerii ? serie : pojedyncze;
    if (wSerii) {
      // Seria trwa tyle co długi przebieg według dotychczasowych minimów.
      const [krotki, dlugi] = Number.isFinite(serie[0]) ? serie : pojedyncze;
      const k = Math.max(1, Math.min(MAKS_SERII, Math.round(dlugi / Math.max(krotki, 1e-3))));
      let suma = 0;
      for (let j = 0; j < k; j++) suma += time(small);
      para[0] = Math.min(para[0], suma / k);
    } else {
      para[0] = Math.min(para[0], time(small));
    }
    para[1] = Math.min(para[1], time(big));
    if (i < rundy) continue;
    // Najdłuższy pomiar: BUDZET_MS plus jedna runda (z serią ok. dwa długie przebiegi).
    if (ok(para[0], para[1]) || performance.now() - start > BUDZET_MS) break;
  }
  return Number.isFinite(serie[0]) ? serie : pojedyncze;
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
