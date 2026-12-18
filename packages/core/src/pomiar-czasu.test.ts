import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  BUDZET_MS,
  MAKS_SCIANY_MS,
  MIN_BLOKOW,
  MIN_TIKOW_STRONY,
  RUNDY_BAZOWE,
  UDZIAL_RDZENIA,
} from './pomiar-czasu.js';

// Logika pomiaru na podstawionych zegarach (performance.now i process.cpuUsage), bez prawdziwego
// czasu: każdy przebieg ma z góry podany koszt na zegarze ściennym i zegarze procesora.

type Pomiar = typeof import('./pomiar-czasu.js');
type Rozmiar = 'k' | 'd';
/** [zegar ścienny, czas procesora] jednego przebiegu w ms; funkcja dostaje numer przebiegu od 0. */
type Koszt = [number, number] | ((nr: number) => [number, number]);

// Własny typ zamiast typów Node, których rdzeń nie ma w zależnościach (jak w pomiar-czasu.ts).
const proces = (
  globalThis as unknown as { process: { cpuUsage: () => { user: number; system: number } } }
).process;

/** Krok zegara procesora na Windows (ms). */
const TIK_WINDOWS = 15.625;

/**
 * Maszyna ze sztucznymi zegarami. Stan w całkowitych mikrosekundach, więc sumy są dokładne. Odczyt
 * zegara procesora sam trwa `odczytUs`: inaczej pętla mierząca krok zegara nigdy by się nie
 * skończyła. Stąd w wynikach nadwyżka rzędu 0,001 ms i porównania przez toBeCloseTo.
 */
class Maszyna {
  sciana = 0;
  procesor = 0;
  odczytyCpu = 0;
  /** Kolejne przebiegi: 'k' krótki, 'd' długi. */
  przebiegi = '';
  readonly ile: Record<Rozmiar, number> = { k: 0, d: 0 };
  private licznik = 0;

  constructor(
    private readonly koszty: Record<Rozmiar, Koszt>,
    private readonly tikMs = 0.001,
    private readonly odczytUs = 1,
    private readonly cpuStoi = false,
  ) {
    vi.spyOn(performance, 'now').mockImplementation(() => {
      this.pilnuj();
      return this.sciana / 1000;
    });
    vi.spyOn(proces, 'cpuUsage').mockImplementation(() => {
      this.pilnuj();
      this.odczytyCpu++;
      this.sciana += this.odczytUs;
      if (!this.cpuStoi) this.procesor += this.odczytUs;
      const tikUs = this.tikMs * 1000;
      const razem = Math.floor(this.procesor / tikUs) * tikUs;
      const system = Math.floor(razem / 3);
      return { user: razem - system, system };
    });
  }

  readonly time = (x: Rozmiar): number => {
    this.pilnuj();
    const koszt = this.koszty[x];
    const [sciana, procesor] = typeof koszt === 'function' ? koszt(this.ile[x]) : koszt;
    this.ile[x]++;
    this.przebiegi += x;
    this.sciana += Math.round(sciana * 1000);
    this.procesor += Math.round(procesor * 1000);
    return sciana;
  };

  /** Przebiegi dopomiarowania (po rundach bazowych) zapisane blokami, np. "d1 k3 d1 k3". */
  bloki(rundy = RUNDY_BAZOWE): string {
    const dalsze = this.przebiegi.slice(2 * rundy);
    return (dalsze.match(/k+|d+/g) ?? []).map((b) => b[0] + b.length).join(' ');
  }

  /** Pętla synchroniczna bez końca zawiesiłaby vitest (limit testu jej nie przerwie). */
  private pilnuj(): void {
    if (++this.licznik > 300_000) throw new Error('pomiar się nie kończy');
  }
}

/** Świeży moduł: krok zegara procesora jest zapamiętany w module, a testy mają różne zegary. */
async function swiezyModul(): Promise<Pomiar> {
  vi.resetModules();
  return import('./pomiar-czasu.js');
}

/** Moduł wczytany tam, gdzie nie ma process.cpuUsage (przeglądarka). */
async function modulBezZegaraProcesora(): Promise<Pomiar> {
  const opis = Object.getOwnPropertyDescriptor(proces, 'cpuUsage')!;
  Object.defineProperty(proces, 'cpuUsage', { ...opis, value: undefined });
  try {
    return await swiezyModul();
  } finally {
    Object.defineProperty(proces, 'cpuUsage', opis);
  }
}

let pomiar: Pomiar;
beforeEach(async () => {
  pomiar = await swiezyModul();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const BAZA = 'kd'.repeat(RUNDY_BAZOWE);

describe('bestTimes: rundy bazowe', () => {
  test('proces ma rdzeń dla siebie i próg spełniony: minima z przebiegów na przemian, bez dopomiarowania', () => {
    const krotkie = [12, 10, 11];
    const dlugie = [44, 40, 47];
    const m = new Maszyna({
      k: (nr) => [krotkie[nr], krotkie[nr]],
      d: (nr) => [dlugie[nr], dlugie[nr]],
    });
    expect(pomiar.bestTimes(m.time, 'k', 'd')).toEqual([10, 40]);
    expect(m.przebiegi).toBe(BAZA);
  });

  test('liczbę rund bazowych podaje wywołujący', () => {
    const m = new Maszyna({ k: [10, 10], d: [40, 40] });
    expect(pomiar.bestTimes(m.time, 'k', 'd', 6, 1)).toEqual([10, 40]);
    expect(m.przebiegi).toBe('kd');
  });

  test('próg liczbowy jest ostry: stosunek równy progowi uruchamia dopomiarowanie', () => {
    const tuzPod = new Maszyna({ k: [10, 10], d: [59.9, 59.9] });
    expect(pomiar.bestTimes(tuzPod.time, 'k', 'd', 6)).toEqual([10, 59.9]);
    expect(tuzPod.przebiegi).toBe(BAZA);

    const naProgu = new Maszyna({ k: [10, 10], d: [60, 60] });
    pomiar.bestTimes(naProgu.time, 'k', 'd', 6);
    expect(naProgu.przebiegi.length).toBeGreaterThan(BAZA.length);
  });

  test('próg jako funkcja dostaje czas krótki, potem długi', () => {
    const m = new Maszyna({ k: [10, 10], d: [80, 80] });
    // Stosunek 8 nie mieści się w progu domyślnym, warunek z funkcji jest spełniony.
    expect(pomiar.bestTimes(m.time, 'k', 'd', (k, d) => k < 20 && d < 100)).toEqual([10, 80]);
    expect(m.przebiegi).toBe(BAZA);
  });

  test('o zagłodzeniu decyduje udział czasu procesora w czasie ściennym rund bazowych', () => {
    const syty = UDZIAL_RDZENIA + 0.02;
    const nasycony = new Maszyna({ k: [10, 10 * syty], d: [40, 40 * syty] });
    expect(pomiar.bestTimes(nasycony.time, 'k', 'd')).toEqual([10, 40]);
    expect(nasycony.przebiegi).toBe(BAZA);

    const glodny = UDZIAL_RDZENIA - 0.02;
    const zaglodzony = new Maszyna({ k: [10, 10 * glodny], d: [40, 40 * glodny] });
    pomiar.bestTimes(zaglodzony.time, 'k', 'd');
    expect(zaglodzony.przebiegi.length).toBeGreaterThan(BAZA.length);
  });
});

describe('bestTimes: dopomiarowanie czasem procesora', () => {
  test('wywłaszczany tylko długi przebieg: wynik to czas procesora, koniec po MIN_BLOKOW blokach', () => {
    // Zegar ścienny daje stosunek 10, kod jest liniowy (procesor 10 i 40 ms).
    const m = new Maszyna({ k: [10, 10], d: [100, 40] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(k).toBeCloseTo(10, 2);
    expect(d).toBeCloseTo(40, 2);
    expect(m.bloki()).toBe(Array(MIN_BLOKOW).fill('d1 k3').join(' '));
  });

  test('zagłodzony proces: minima w progu nie przepuszczają regresji', () => {
    // Zegar ścienny daje stosunek 1,5, procesor 10. Limit ścienny mija w ostatnim bloku krótkich:
    // blok jest ucięty i odrzucony, więc jego przebiegi (tu bez czasu procesora) nie zaniżają
    // średniej.
    const m = new Maszyna({ k: (nr) => [100, nr < 46 ? 5 : 0], d: [150, 50] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(k).toBeCloseTo(5, 2);
    expect(d).toBeCloseTo(50, 2);
    expect(m.bloki()).toBe('d1 k1' + ' d1 k6'.repeat(7) + ' d1 k4');
  });

  test('rozrzut bloków odsuwa wcześniejsze zakończenie, choć średnie są już w progu', () => {
    // Po 3 blokach średnia długich to 50 (stosunek 5), ale z 2 błędami standardowymi 70.
    const dlugie = [40, 40, 40, 40, 70, 40, 40, 40];
    const m = new Maszyna({ k: [10, 10], d: (nr) => [100, dlugie[nr]] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(m.bloki()).toBe('d1 k3 d1 k3 d1 k3 d1 k3 d1 k3');
    expect(k).toBeCloseTo(10, 2);
    expect(d).toBeCloseTo(46, 2);
  });

  test('rozrzut krótkich przebiegów też odsuwa wcześniejsze zakończenie', () => {
    // Bloki krótkich po 13, 7 i 10 ms: średnia 10 daje stosunek 4, ale bez 2 błędów ponad 6.
    const krotki = (nr: number) => (nr >= 3 && nr < 6 ? 13 : nr >= 6 && nr < 9 ? 7 : 10);
    const m = new Maszyna({ k: (nr) => [10, krotki(nr)], d: [100, 40] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(m.bloki()).toBe('d1 k3 d1 k3 d1 k3 d1 k3');
    expect(k).toBeCloseTo(10, 2);
    expect(d).toBeCloseTo(40, 2);
  });

  test('średnia liczy przebiegi, a nie bloki', () => {
    // Pierwszy blok krótkich ma 1 przebieg (13 ms), dwa następne po 3 (10 ms): 73/7, nie 33/3.
    const m = new Maszyna({ k: (nr) => [30, nr === 3 ? 13 : 10], d: [100, 40] });
    const [k] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(m.bloki()).toBe('d1 k1 d1 k3 d1 k3');
    expect(k).toBeCloseTo(73 / 7, 2);
  });

  test('kod kwadratowy: pomiar trwa do BUDZET_MS czasu procesora i zwraca czasy ponad progiem', () => {
    const m = new Maszyna({ k: [10, 10], d: [160, 160] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(k).toBeCloseTo(10, 2);
    expect(d).toBeCloseTo(160, 2);
    // Runda to 1 długi i 3 krótkie, czyli 190 ms procesora.
    const rundy = Math.ceil(BUDZET_MS / 190);
    expect(m.bloki()).toBe(Array(rundy).fill('d1 k3').join(' '));
  });

  test('wyczerpany budżet nie kończy pomiaru przed MIN_BLOKOW blokami na stronę', () => {
    // Dwie rundy to już 3600 ms procesora, trzy mieszczą się w limicie ściennym.
    const m = new Maszyna({ k: [100, 100], d: [1700, 1700] });
    pomiar.bestTimes(m.time, 'k', 'd', 6, 1);
    expect(2 * 1800).toBeGreaterThan(BUDZET_MS);
    expect(3 * 1800).toBeLessThan(MAKS_SCIANY_MS);
    expect(m.bloki(1)).toBe(Array(MIN_BLOKOW).fill('d1 k1').join(' '));
  });

  test('zegar z krokiem Windows: bloki rosną do 10 kroków, a strona bez dość pomiaru nie jest ucinana', () => {
    const m = new Maszyna({ k: [50, 4], d: [1000, 50] }, TIK_WINDOWS, 625);
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    // Krótkie: 4 przebiegi z minimum ściennego, podwojenie (za mało kroków zegara na średnią),
    // potem cały blok, mimo że limit ścienny minął przy długich.
    expect(m.bloki()).toBe('d1 k4 d4 k8 d1 k40');
    expect(m.sciana / 1000).toBeGreaterThan(MAKS_SCIANY_MS);
    // Najwyżej jeden krok zegara błędu na blok.
    expect(Math.abs(k - 4)).toBeLessThan((3 * TIK_WINDOWS) / 52);
    expect(Math.abs(d - 50)).toBeLessThan((2 * TIK_WINDOWS) / 5);
    expect(52 * k).toBeGreaterThanOrEqual(MIN_TIKOW_STRONY * TIK_WINDOWS);
  });

  test('przebieg krótszy niż rozdzielczość zegara ściennego daje skończony blok', () => {
    const m = new Maszyna({ k: [0, 0.001], d: [0, 0.004] });
    const [k, d] = pomiar.bestTimes(m.time, 'k', 'd');
    expect(d / k).toBeCloseTo(4, 1);
  });
});

describe('bestTimes: bez zegara procesora', () => {
  test('dopomiarowanie zbiera minima zegara ściennego, aż zmieszczą się w progu', async () => {
    const bez = await modulBezZegaraProcesora();
    const m = new Maszyna({ k: [10, 0], d: (nr) => [nr === 4 ? 40 : 100, 0] });
    expect(bez.tikProcesora()).toBeNull();
    expect(bez.bestTimes(m.time, 'k', 'd')).toEqual([10, 40]);
    expect(m.przebiegi).toBe('kd'.repeat(5));
    expect(m.odczytyCpu).toBe(0);
  });

  test('próg nigdy niespełniony: koniec po BUDZET_MS zegara ściennego', async () => {
    const bez = await modulBezZegaraProcesora();
    const m = new Maszyna({ k: [10, 0], d: [100, 0] });
    expect(bez.bestTimes(m.time, 'k', 'd')).toEqual([10, 100]);
    expect(m.przebiegi).toBe('kd'.repeat(RUNDY_BAZOWE + Math.ceil(BUDZET_MS / 110)));
  });

  test('zegar procesora, który stoi, jest traktowany jak jego brak', () => {
    const m = new Maszyna({ k: [10, 0], d: (nr) => [nr === 4 ? 40 : 100, 0] }, 0.001, 1000, true);
    expect(pomiar.bestTimes(m.time, 'k', 'd')).toEqual([10, 40]);
    expect(m.przebiegi).toBe('kd'.repeat(5));
    expect(pomiar.tikProcesora()).toBeNull();
  });
});

describe('tikProcesora', () => {
  test('krok to mediana trzech przyrostów zegara, zmierzona raz na moduł', () => {
    // Mikrosekundy kolejnych odczytów: przyrosty 5, 1 i 3, między nimi odczyty bez zmiany.
    const odczyty = [0, 0, 5, 5, 6, 9];
    let nr = 0;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    const cpuUsage = vi.spyOn(proces, 'cpuUsage').mockImplementation(() => {
      if (nr === odczyty.length) throw new Error('zbędny odczyt zegara procesora');
      return { user: odczyty[nr++], system: 0 };
    });
    expect(pomiar.tikProcesora()).toBeCloseTo(0.003, 6);
    expect(pomiar.tikProcesora()).toBeCloseTo(0.003, 6);
    expect(cpuUsage).toHaveBeenCalledTimes(odczyty.length);
  });
});

describe('fastestMs', () => {
  /** Maszyna, na której kolejne przebiegi mają podane koszty [ściana, procesor]. */
  const zKosztami = (koszty: [number, number][], tikMs?: number, odczytUs?: number) => {
    const m = new Maszyna({ k: (nr) => koszty[nr], d: [0, 0] }, tikMs, odczytUs);
    return { m, run: () => m.time('k') };
  };

  test('przebieg w limicie: jedna próba', () => {
    const { m, run } = zKosztami([[50, 50]]);
    expect(pomiar.fastestMs(run, 100)).toBeCloseTo(50, 2);
    expect(m.ile.k).toBe(1);
  });

  test('przekroczenie mniejsze niż trzykrotne: kolejna próba, wynik to minimum', () => {
    const { m, run } = zKosztami([
      [290, 290],
      [60, 60],
    ]);
    expect(pomiar.fastestMs(run, 100)).toBeCloseTo(60, 2);
    expect(m.ile.k).toBe(2);
  });

  test('wszystkie próby ponad limitem: koniec po liczbie prób, wynik to minimum, nie ostatnia', () => {
    const domyslnie = zKosztami([
      [150, 150],
      [120, 120],
      [180, 180],
    ]);
    expect(pomiar.fastestMs(domyslnie.run, 100)).toBeCloseTo(120, 2);
    expect(domyslnie.m.ile.k).toBe(3);

    const jedna = zKosztami([[150, 150]]);
    expect(pomiar.fastestMs(jedna.run, 100, 1)).toBeCloseTo(150, 2);
    expect(jedna.m.ile.k).toBe(1);
  });

  test('trzykrotne przekroczenie limitu kończy pomiar po pierwszej próbie', () => {
    const { m, run } = zKosztami([[300, 300]]);
    expect(pomiar.fastestMs(run, 100)).toBeCloseTo(300, 2);
    expect(m.ile.k).toBe(1);
  });

  test('czekanie na rdzeń nie jest kosztem przebiegu', () => {
    const { m, run } = zKosztami([[500, 20]]);
    expect(pomiar.fastestMs(run, 100)).toBeCloseTo(20, 2);
    expect(m.ile.k).toBe(1);
  });

  test('czas procesora większy od ściennego (wątki GC) nie zawyża wyniku', () => {
    const { m, run } = zKosztami([[50, 130]]);
    expect(pomiar.fastestMs(run, 100)).toBeCloseTo(50, 2);
    expect(m.ile.k).toBe(1);
  });

  test('krok zegara procesora dolicza się, więc zaokrąglenie nie przepuszcza przebiegu nad limitem', () => {
    // 105 ms procesora to na zegarze Windows 6 kroków, czyli 93,75 ms.
    const { run } = zKosztami([[500, 105]], TIK_WINDOWS, 625);
    expect(pomiar.fastestMs(run, 100, 1)).toBe(7 * TIK_WINDOWS);
  });

  test('bez zegara procesora liczy się zegar ścienny', async () => {
    const bez = await modulBezZegaraProcesora();
    const { m, run } = zKosztami([
      [150, 20],
      [70, 20],
    ]);
    expect(bez.fastestMs(run, 100)).toBe(70);
    expect(m.ile.k).toBe(2);
    expect(m.odczytyCpu).toBe(0);
  });
});
