// Porównanie zakrywania w dwóch wynikach redakcji tego samego tekstu, liczone na wierszach oryginału.
// Same funkcje na napisach: bez plików, gita i rdzenia. Testy: porownanie.test.mjs, program:
// bilans.mjs, opis: README.md.
//
// redactPII zwraca tekst ze znacznikami, bez pozycji. Zakres oryginału pod każdym znacznikiem
// odtwarza wyrownaj(): odcinki wyniku między znacznikami muszą po kolei wystąpić w oryginale,
// a ostatni musi kończyć się razem z nim. Gdy wyniku nie da się tak ułożyć, wyrownaj() rzuca
// BladDopasowania: tekst nie znika z raportu po cichu.

/** Kategorie wiersza w kolejności kolumn raportu. */
export const KATEGORIE = ['bez-zmian', 'wiecej', 'mniej', 'inny-znacznik', 'mieszane'];

export const NAZWA_KATEGORII = {
  'bez-zmian': 'bez zmian',
  wiecej: 'więcej zakryte',
  mniej: 'mniej zakryte',
  'inny-znacznik': 'inny znacznik',
  mieszane: 'mieszane',
};

/** Wyniku nie da się ułożyć na oryginale. */
export class BladDopasowania extends Error {
  constructor(message) {
    super(message);
    this.name = 'BladDopasowania';
  }
}

/**
 * Znacznik rdzenia: wielkie litery, między wyrazami spacja albo łącznik („[PESEL]”,
 * „[IMIĘ I NAZWISKO]”, „[NR-KARTY-POBYTU]”). Znaczniki stojące bez odstępu to jedna grupa, bo
 * granicy między nimi nie da się odtworzyć. Lista typów rośnie z wersjami, więc wzorzec nie zna
 * nazw; napis tej postaci obecny już w oryginale („[X]” w formularzu) rozpoznaje ulozOdcinki().
 */
const RE_ZNACZNIKI = /(?:\[[A-ZĄĆĘŁŃÓŚŹŻ]+(?:[ -][A-ZĄĆĘŁŃÓŚŹŻ]+)*\])+/g;

/** Odstępy w wierszu: spacja, tabulator i twarde spacje. */
const RE_ODSTEP = /[ \t   ]/;

/** Para: ile znaków odcinka uciąć z początku i z końca. Dopasowanie dokładne nie ucina nic. */
const DOKLADNIE = [[0, 0]];

/**
 * Znaki, które przebieg dopisuje tuż przy znaczniku i których nie ma w oryginale: cudzysłów wokół
 * znacznika w JSON-ie (`"pesel": 85031412347` daje `"pesel": "[PESEL]"`). Inny znak przy znaczniku
 * musi stać w oryginale, więc różnica tekstu poza maskami nie przejdzie jako „dopisana”.
 */
const RE_DOPISANE = /^["']*$/;

/**
 * Ile znaków odcinka uciąć z początku i z końca, gdy dopasowanie dokładne zawiedzie. Kolejność od
 * dopasowania dokładnego do dwóch znaków z każdej strony.
 */
const UCIECIA = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
  [2, 0],
  [0, 2],
  [2, 1],
  [1, 2],
  [2, 2],
];

/**
 * Ile wystąpień odcinka sprawdzić: miejsc zgodnych z drugim wynikiem i miejsc, za którymi stoi
 * dosłownie następny znacznik.
 */
const LIMIT_KANDYDATOW = 200;

/** Czy znak tekstu jest odstępem w wierszu (spacja, tabulator, twarda spacja). */
const odstep = (tekst, i) => i >= 0 && i < tekst.length && RE_ODSTEP.test(tekst[i]);

/**
 * Wspólna postać tekstu dla wyników, które nie pasują do oryginału znak w znak: ciąg odstępów to
 * jedna spacja, CRLF to „\n”. Starsze wersje rdzenia zamieniały tabulator przy znaczniku na spację,
 * nowsze oddają odstępy bez zmian, więc oryginał i wynik przechodzą przez ten sam rzut.
 * `mapa[i]` to pozycja w tekście znaku `i` rzutu (dla ciągu odstępów jego początek),
 * `mapa[s.length]` to długość tekstu.
 */
export function rzut(tekst) {
  let s = '';
  const mapa = [];
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst[i];
    mapa.push(i);
    if (RE_ODSTEP.test(c)) {
      s += ' ';
      while (i + 1 < tekst.length && RE_ODSTEP.test(tekst[i + 1])) i++;
    } else if (c === '\r' && tekst[i + 1] === '\n') {
      s += '\n';
      i++;
    } else {
      s += c;
    }
  }
  mapa.push(tekst.length);
  return { s, mapa };
}

/** Wynik pocięty na odcinki tekstu i grupy znaczników: `odcinki.length === znaczniki.length + 1`. */
export function podzielWynik(wynik) {
  const odcinki = [];
  const znaczniki = [];
  let od = 0;
  for (const m of wynik.matchAll(RE_ZNACZNIKI)) {
    odcinki.push(wynik.slice(od, m.index));
    znaczniki.push(m[0]);
    od = m.index + m[0].length;
  }
  odcinki.push(wynik.slice(od));
  return { odcinki, znaczniki };
}

/** Wersje odcinka `i` z `n + 1` po ucięciu znaków dopisanych: `[{ a, b, t }]` w kolejności `uciecia`. */
function wersjeOdcinka(calosc, i, n, uciecia) {
  const wynik = [];
  for (const [a, b] of uciecia) {
    if ((a > 0 && i === 0) || (b > 0 && i === n) || a + b > calosc.length) continue;
    const t = calosc.slice(a, calosc.length - b);
    if (RE_DOPISANE.test(calosc.slice(0, a)) && RE_DOPISANE.test(calosc.slice(a + t.length))) {
      wynik.push({ a, b, t });
    }
  }
  return wynik;
}

/**
 * Najpóźniejsze końce w ułożeniu luźnym (maska zakrywa choć jeden znak, bez warunków ułożenia
 * ścisłego): `koniec[i]` to największy koniec odcinka `i - 1`, przy którym odcinki od `i` do końca
 * jeszcze się mieszczą, albo -1. Liczone od końca jednym przejściem, bo w ułożeniu luźnym wcześniejszy
 * koniec nigdy nie szkodzi: każde miejsce dostępne za późniejszym jest dostępne i za wcześniejszym,
 * a znacznik z oryginału stoi w jednym z miejsc, które może zająć maska. Zwraca `null`, gdy wyniku
 * nie da się ułożyć wcale (ani luźno, ani tym bardziej ściśle).
 */
function najpozniejszeKonce(we, odcinki, uciecia) {
  const n = odcinki.length - 1;
  const koniec = new Array(n + 2).fill(-1);
  for (const { t } of wersjeOdcinka(odcinki[n], n, n, uciecia)) {
    if (we.endsWith(t)) koniec[n] = Math.max(koniec[n], we.length - t.length - 1);
  }
  for (let i = n - 1; i >= 1; i--) {
    for (const { t } of wersjeOdcinka(odcinki[i], i, n, uciecia)) {
      const od = koniec[i + 1] - t.length;
      if (od >= 1) koniec[i] = Math.max(koniec[i], we.lastIndexOf(t, od) - 1);
    }
  }
  const poczatek = wersjeOdcinka(odcinki[0], 0, n, uciecia).some(
    ({ t }) => we.startsWith(t) && t.length <= koniec[1],
  );
  return poczatek ? koniec : null;
}

/**
 * Ile prób kandydatów na odcinek wolno zrobić ułożeniu ścisłemu, zanim uzna się je za niemożliwe
 * (do tego stała część na krótkie wyniki). Ułożenie ścisłe nie jest monotoniczne (maska nie może
 * objąć napisu własnego znacznika z oryginału, więc późniejszy koniec bywa lepszy), więc cofanie
 * zostaje, a liczba stanów rośnie z kwadratem długości w powtarzalnym tekście z wieloma „[X]”,
 * którego ściśle ułożyć się nie da. Wtedy po limicie decyduje następne ułożenie. Na korpusie
 * (1284 teksty, pary wersji od v0.10.0 do v0.51.0, pomiar z 2026-12-11) ułożenie nie cofa się
 * wcale: jedna próba na odcinek.
 */
const PROBY_SCISLE = 64;
const PROBY_SCISLE_STALE = 4096;

/**
 * Układa odcinki wyniku na tekście `we`. Zwraca dla każdego odcinka `{ od, do, a, b, wlasny }`
 * (pozycja w `we`, liczba znaków uciętych z początku i z końca, `wlasny`: znacznik przed odcinkiem
 * stoi w oryginale dosłownie) albo `null`, gdy się nie da. `koniec`: najpozniejszeKonce() dla tych
 * samych odcinków.
 *
 * Odcinek idzie w pierwsze wystąpienie za poprzednim (znacznik zakrywa co najmniej jeden znak),
 * ostatni na koniec tekstu: pierwsze wystąpienie zostawia najwięcej miejsca następnym. Wyjątek to
 * znacznik obecny w oryginale („[X]” w formularzu), który ma pierwszeństwo przed maską: gdy za
 * pierwszym wystąpieniem odcinka nie stoi dosłownie następny znacznik, najpierw idą wystąpienia,
 * za którymi stoi ten znacznik i dosłownie cały następny odcinek (on stoi wtedy tuż za znacznikiem
 * z oryginału). Dopiero gdy żadne nie domyka ułożenia, odcinek wraca w pierwsze wystąpienie,
 * a znacznik jest maską. Potem kolejne pary z `uciecia`.
 *
 * Kandydat, którego koniec wypada za `koniec`, odpada od razu: reszta wyniku już się nie zmieści.
 * W ułożeniu luźnym to warunek dokładny, więc pierwszy kandydat, który go spełnia, prowadzi do
 * końca i cofania nie ma. W ułożeniu ścisłym cofanie zostaje (pamięta stany bez wyjścia, więc nic
 * nie liczy się dwa razy), ale najwyżej do PROBY_SCISLE prób na odcinek.
 *
 * `scisle`: maska zakrywa choć jeden znak poza odstępami i końcami wiersza (rdzeń nie zakrywa
 * samych odstępów) i nie zakrywa napisu własnego znacznika stojącego w oryginale, ani od początku,
 * ani w środku (taki napis jest tekstem; maską bywa tylko wtedy, gdy rdzeń zakrył go razem
 * z dalszym tekstem, np. w piśmie już raz zanonimizowanym).
 */
function ulozOdcinki(we, odcinki, znaczniki, uciecia, scisle, koniec) {
  const n = odcinki.length - 1;
  const stan = odcinki.map(() => null);
  const proby = odcinki.map(() => null);
  /**
   * Stany, z których nie da się dojść do końca: numer odcinka, koniec poprzedniego, to, czy
   * poprzedni miał ucięty koniec (wtedy znacznik przed odcinkiem nie może pochodzić z oryginału),
   * i to, czy poprzedni stoi przed znacznikiem z oryginału (wtedy tylko ten znacznik).
   */
  const martwe = new Set();
  const klucz = (i, k) => `${i}:${k.do}:${k.b > 0 ? 1 : 0}:${k.doZnacznika ? 1 : 0}`;
  const wOryginale = new Map();
  const jestWOryginale = (z) => {
    if (!wOryginale.has(z)) wOryginale.set(z, we.includes(z));
    return wOryginale.get(z);
  };
  const wersje = odcinki.map((o, i) => wersjeOdcinka(o, i, n, uciecia));
  let zostaloProb = scisle
    ? PROBY_SCISLE * odcinki.length + PROBY_SCISLE_STALE
    : Number.POSITIVE_INFINITY;

  function* kandydaci(i) {
    const poprzedni = i === 0 ? null : stan[i - 1];
    const pop = poprzedni ? poprzedni.do : 0;
    const calosc = odcinki[i];
    // Znacznik przed odcinkiem to napis z oryginału.
    if (poprzedni && poprzedni.b === 0) {
      const od = pop + znaczniki[i - 1].length;
      if (
        we.startsWith(znaczniki[i - 1], pop) &&
        we.startsWith(calosc, od) &&
        (i < n || od + calosc.length === we.length)
      ) {
        yield { od, do: od + calosc.length, a: 0, b: 0, wlasny: true, doZnacznika: false };
      }
    }
    if (poprzedni?.doZnacznika) return;
    // Odcinek zaczyna się za znakiem `zakryty` (maska przed nim zakrywa choć jeden znak, w ścisłym
    // ułożeniu choć jeden poza odstępami) i przed `granica` (w ścisłym ułożeniu maska kończy
    // się, zanim obejmie cały napis własnego znacznika z oryginału).
    let zakryty = pop;
    let granica = we.length + 1;
    if (scisle && poprzedni) {
      const z = znaczniki[i - 1];
      const wlasnyNapis = jestWOryginale(z) ? we.indexOf(z, pop) : -1;
      if (wlasnyNapis === pop) return;
      if (wlasnyNapis >= 0) granica = wlasnyNapis + z.length;
      while (zakryty < we.length && /\s/.test(we[zakryty])) zakryty++;
    }
    for (const { a, b, t } of wersje[i]) {
      const k = (od, doZnacznika) => ({ od, do: od + t.length, a, b, wlasny: false, doZnacznika });
      if (i === 0) {
        if (we.startsWith(t)) yield k(0, false);
      } else if (i === n) {
        const od = we.length - t.length;
        if (od > zakryty && od < granica && we.endsWith(t)) yield k(od, false);
      } else {
        const od = we.indexOf(t, zakryty + 1);
        if (od < 0 || od >= granica) continue;
        if (b === 0 && jestWOryginale(znaczniki[i])) {
          // Za odcinkiem znacznik z oryginału i tuż za nim cały następny odcinek, który musi się
          // jeszcze zmieścić (ostatni: kończyć tekst).
          const wzor = t + znaczniki[i] + odcinki[i + 1];
          if (i + 1 === n) {
            const q = we.length - wzor.length;
            if (q >= od && q < granica && we.startsWith(wzor, q)) yield k(q, true);
          } else {
            const najdalej = Math.min(granica - 1, koniec[i + 2] - wzor.length);
            for (
              let q = we.indexOf(wzor, od), ile = 0;
              q >= 0 && q <= najdalej && ile < LIMIT_KANDYDATOW;
              q = we.indexOf(wzor, q + 1), ile++
            ) {
              yield k(q, true);
            }
          }
        }
        yield k(od, false);
      }
    }
  }

  let i = 0;
  proby[0] = kandydaci(0);
  while (i >= 0) {
    let wybrany = null;
    for (let r = proby[i].next(); !r.done; r = proby[i].next()) {
      if (--zostaloProb < 0) return null;
      const k = r.value;
      if (i === n) {
        wybrany = k;
        break;
      }
      // Znacznik z oryginału za odcinkiem: miejsce następnego sprawdził już kandydaci().
      if (!k.doZnacznika && k.do > koniec[i + 1]) continue;
      if (!martwe.has(klucz(i + 1, k))) {
        wybrany = k;
        break;
      }
    }
    if (!wybrany) {
      if (i > 0) martwe.add(klucz(i, stan[i - 1]));
      i--;
      continue;
    }
    stan[i] = wybrany;
    if (i === n) return stan;
    i++;
    proby[i] = kandydaci(i);
  }
  return null;
}

/**
 * Podpowiedź do komunikatu błędu: pierwszy odcinek wyniku, którego nie ma w oryginale za
 * poprzednim (bez ucinania i cofania, więc tylko wskazówka, gdzie szukać).
 */
function gdzieNiePasuje(we, teksty) {
  const n = teksty.length - 1;
  let pop = 0;
  for (let i = 0; i <= n; i++) {
    const t = teksty[i];
    const od = i === 0 ? (we.startsWith(t) ? 0 : -1) : we.indexOf(t, pop + 1);
    const opis = `odcinek ${i + 1} z ${n + 1}, ${JSON.stringify(t.slice(0, 40))}`;
    if (od < 0 && i === 0) return `; ${opis}, nie zaczyna oryginału`;
    if (od < 0) return `; ${opis}, nie występuje w oryginale za poprzednim`;
    if (i === n && !we.endsWith(t)) return `; ${opis}, nie kończy oryginału`;
    pop = od + t.length;
  }
  return '';
}

/**
 * Ułożenie wyniku na oryginale: najpierw znak w znak, a gdy się nie da, na rzucie odstępów
 * i z ucinaniem znaków dopisanych przy znaczniku.
 *
 * Zwraca `{ wejscie, we, mapa, uklad, znaczniki, niejednoznaczny, scisle }`. `uklad[i]` opisuje
 * odcinek `i`: `t` (tekst po ucięciu), `od` (miejsce w `we` z ulozOdcinki()), `najdalej` (ostatnie
 * miejsce, przy którym reszta wyniku jeszcze się mieści), `wlasny`, `za` i `przed` (znaki dopisane
 * za znacznikiem sprzed odcinka i przed znacznikiem zza odcinka). `mapa` przelicza pozycje `we`
 * na pozycje oryginału (`null`: te same). `scisle`: ułożenie bez masek z samych odstępów i bez
 * masek obejmujących napis własnego znacznika z oryginału (ulozOdcinki()).
 */
function uloz(wejscie, wynik) {
  const { odcinki, znaczniki } = podzielWynik(wynik);
  if (znaczniki.length === 0) {
    if (wynik !== wejscie && rzut(wynik).s !== rzut(wejscie).s) {
      throw new BladDopasowania('wynik bez znaczników różni się od oryginału');
    }
    return { wejscie, we: wejscie, mapa: null, uklad: [], znaczniki, niejednoznaczny: false };
  }
  const { s: rzutWe, mapa: rzutMapa } = rzut(wejscie);
  const znakWZnak = { we: wejscie, mapa: null, teksty: odcinki, uciecia: DOKLADNIE };
  const tekstyRzutu = odcinki.map((o) => rzut(o).s);
  const naRzucie = { we: rzutWe, mapa: rzutMapa, teksty: tekstyRzutu, uciecia: UCIECIA };
  // Najpierw ułożenie ścisłe (bez masek z samych odstępów i bez masek obejmujących napis własnego
  // znacznika), znak w znak, potem na rzucie. Wynik starszego rdzenia, który zwinął odstępy przy
  // „[X]”, pasuje wtedy na rzucie ze znacznikiem z oryginału, a nie znak w znak z maską „[X]”
  // nad samą spacją albo nad nazwiskiem razem z „[X]”. Dopiero potem ułożenie bez tych warunków.
  // Postać, w której wyniku nie da się ułożyć nawet luźno, odpada bez szukania.
  let stan = null;
  let proba = null;
  for (const scisle of [true, false]) {
    for (const p of [znakWZnak, naRzucie]) {
      if (proba) continue;
      if (!('koniec' in p)) p.koniec = najpozniejszeKonce(p.we, p.teksty, p.uciecia);
      if (!p.koniec) continue;
      stan = ulozOdcinki(p.we, p.teksty, znaczniki, p.uciecia, scisle, p.koniec);
      if (stan) proba = { ...p, scisle };
    }
  }
  if (!stan) {
    throw new BladDopasowania(
      `tekstu między znacznikami wyniku (${znaczniki.length}) nie da się ułożyć na oryginale${gdzieNiePasuje(naRzucie.we, naRzucie.teksty)}`,
    );
  }
  const { we, mapa, teksty, scisle } = proba;
  const uklad = stan.map((s, i) => ({
    t: teksty[i].slice(s.a, teksty[i].length - s.b),
    od: s.od,
    najdalej: s.od,
    wlasny: s.wlasny,
    za: teksty[i].slice(0, s.a),
    przed: s.b ? teksty[i].slice(-s.b) : '',
  }));
  // Ostatni odcinek stoi na końcu, pierwszy na początku, odcinek przy znaczniku z oryginału nie ma
  // wyboru. Pozostałe mogą stać najdalej tam, gdzie mieści się jeszcze znak pod następnym znacznikiem.
  let niejednoznaczny = false;
  for (let i = uklad.length - 2; i >= 1; i--) {
    const o = uklad[i];
    if (o.wlasny || uklad[i + 1].wlasny || o.t === '') continue;
    o.najdalej = we.lastIndexOf(o.t, uklad[i + 1].najdalej - 1 - o.t.length);
    if (o.najdalej > o.od) niejednoznaczny = true;
  }
  return { wejscie, we, mapa, uklad, znaczniki, niejednoznaczny, scisle };
}

/**
 * Brzegi zakresu oryginału bez odstępów, które w wyniku stoją jako tekst tuż obok maski: starsze
 * rdzenie zwijały kilka spacji przy masce do jednej, więc przy dopasowaniu znak w znak nadmiarowa
 * spacja trafiała pod maskę. Początek `p` przesuwa się za odstępy tylko wtedy, gdy przed nim stoi
 * jawny odstęp (`tekstPrzed`: przed maską jest tekst, a nie początek oryginału ani sąsiedni zakres),
 * koniec cofa się tylko przed jawnym odstępem za nim. Odstęp bez odstępu obok zostaje w zakresie,
 * bo maska go połknęła.
 */
function poczatekBezOdstepow(tekst, p, tekstPrzed) {
  let a = p;
  if (tekstPrzed && odstep(tekst, a - 1)) while (odstep(tekst, a)) a++;
  return a;
}

function koniecBezOdstepow(tekst, p, tekstZa) {
  let b = p;
  if (tekstZa && odstep(tekst, b)) while (odstep(tekst, b - 1)) b--;
  return b;
}

/** Zakres `[od, doo)` oryginału bez odstępów z brzegu; zakres z samych odstępów zostaje cały. */
function bezOdstepowZBrzegu(tekst, od, doo, tekstPrzed, tekstZa) {
  const a = poczatekBezOdstepow(tekst, od, tekstPrzed);
  const b = koniecBezOdstepow(tekst, doo, tekstZa);
  return a < b ? [a, b] : [od, doo];
}

/**
 * Miejsca odcinków (pozycje w `we`) w ułożeniu najbliższym zakresom `inne` drugiego wyniku tego
 * samego tekstu, programowaniem dynamicznym po wystąpieniach każdego odcinka od `od` do `najdalej`.
 * Kryteria po kolei:
 * 1. najmniej znaków oryginału spoza odstępów (z końcem wiersza) oznaczonych inaczej niż w drugim
 *    wyniku, a przy równej liczbie najwięcej brzegów zakresów zgodnych z brzegiem zakresu drugiego
 *    wyniku pod tym samym znacznikiem;
 * 2. najmniej odstępów uciętych z brzegów masek (bezOdstepowZBrzegu()): odcinek wyniku stoi raczej
 *    na całym ciągu odstępów oryginału niż na jego części, bo rdzeń nie zaczyna ani nie kończy
 *    maski odstępem;
 * 3. najmniej odstępów oznaczonych inaczej niż w drugim wyniku;
 * 4. wcześniejsze miejsca.
 * Odstępy liczą się dopiero po znakach, bo spacja nie jest daną: inaczej ułożenie, w którym jawny
 * zostaje dłuższy ciąg spacji, przesuwało granicę dwuznacznej maski o całą komórkę tabeli.
 *
 * Koszt zakresu `[a, b)` pod znacznikiem `m` (bez stałej, wspólnej dla wszystkich ułożeń): znaki
 * jawne w drugim wyniku dochodzą, znaki pod tym samym znacznikiem ubywają. Rozkłada się na część
 * zależną tylko od `a` i część zależną tylko od `b`, więc najlepszy poprzednik każdego miejsca to
 * bieżące minimum po poprzednikach, a nie przegląd wszystkich par. Wyjątek to zakres z samych
 * odstępów (zostaje cały, nie przycięty): takich poprzedników jest kilka i liczą się wprost.
 * W ułożeniu ścisłym zakres bez znaku spoza odstępów i końców wiersza w ogóle nie wchodzi w grę.
 */
function najblizszeMiejsca(ulozenie, poz, znak, inne) {
  const { wejscie, we, uklad, znaczniki, scisle } = ulozenie;
  const n = uklad.length - 1;
  const dlugosc = wejscie.length;
  // nastepnyZnak[p]: pierwsza pozycja od p ze znakiem spoza odstępów i końców wiersza.
  let nastepnyZnak = null;
  if (scisle) {
    nastepnyZnak = new Int32Array(dlugosc + 1).fill(dlugosc);
    for (let p = dlugosc - 1; p >= 0; p--) {
      nastepnyZnak[p] = /\s/.test(wejscie[p]) ? nastepnyZnak[p + 1] : p;
    }
  }
  const etykiety = new Array(dlugosc).fill(null);
  for (const z of inne) etykiety.fill(z.znacznik, z.od, z.do);
  // Dla znacznika m sumy od początku tekstu do p: `znaki` po znakach spoza odstępów (z końcem
  // wiersza), `odstepy` po odstępach; znak jawny w drugim wyniku +1, pod m -1, pod innym 0.
  const sumy = new Map();
  const sumyDla = (m) => {
    if (!sumy.has(m)) {
      const znaki = new Int32Array(dlugosc + 1);
      const odstepy = new Int32Array(dlugosc + 1);
      for (let p = 0; p < dlugosc; p++) {
        const d = etykiety[p] === null ? 1 : etykiety[p] === m ? -1 : 0;
        const o = odstep(wejscie, p);
        znaki[p + 1] = znaki[p] + (o ? 0 : d);
        odstepy[p + 1] = odstepy[p] + (o ? d : 0);
      }
      sumy.set(m, { znaki, odstepy });
    }
    return sumy.get(m);
  };
  const poczatki = new Map(inne.map((z) => [z.od, z.znacznik]));
  const konce = new Map(inne.map((z) => [z.do, z.znacznik]));
  // Koszt to trójka porównywana po kolei: znaki spoza odstępów razem z brzegami (jeden znak waży
  // więcej niż wszystkie zgodne brzegi razem), odstępy ucięte z brzegów masek, odstępy oznaczone
  // inaczej. `a0`, `b0`: brzegi przed ucięciem odstępów, `a`, `b`: po nim.
  const wagaBrzegow = 2 * n + 1;
  const zPoczatku = (r, m, a0, a) => [
    -wagaBrzegow * r.znaki[a] - (poczatki.get(a) === m ? 1 : 0),
    a - a0,
    -r.odstepy[a],
  ];
  const zKonca = (r, m, b0, b) => [
    wagaBrzegow * r.znaki[b] - (konce.get(b) === m ? 1 : 0),
    b0 - b,
    r.odstepy[b],
  ];
  const suma = (x, y) => [x[0] + y[0], x[1] + y[1], x[2] + y[2]];
  const mniejszy = (x, y) => {
    for (let t = 0; t < 3; t++) if (x[t] !== y[t]) return x[t] < y[t];
    return false;
  };
  const BRAK = [Number.POSITIVE_INFINITY, 0, 0];

  const kandydaci = uklad.map((o) => {
    const lista = [o.od];
    if (o.najdalej > o.od) {
      for (
        let q = we.indexOf(o.t, o.od + 1);
        q >= 0 && q <= o.najdalej && lista.length < LIMIT_KANDYDATOW;
        q = we.indexOf(o.t, q + 1)
      ) {
        lista.push(q);
      }
    }
    return lista;
  });
  const najlepszy = [[[0, 0, 0]]];
  const skad = [Int32Array.of(-1)];
  for (let i = 1; i <= n; i++) {
    const wczesniej = najlepszy[i - 1];
    const konceOdcinka = kandydaci[i - 1].map((p) => p + uklad[i - 1].t.length);
    const biezace = kandydaci[i];
    const koszt = biezace.map(() => BRAK);
    const skadTu = new Int32Array(biezace.length).fill(-1);
    if (uklad[i].wlasny) {
      // Odcinek stoi tuż za znacznikiem z oryginału: bez zakresu i bez kosztu.
      const z = znaczniki[i - 1];
      biezace.forEach((q, k) => {
        const j = konceOdcinka.indexOf(q - z.length);
        if (j >= 0 && we.startsWith(z, konceOdcinka[j])) {
          koszt[k] = wczesniej[j];
          skadTu[k] = j;
        }
      });
    } else {
      const m = znak(i);
      const r = sumyDla(m);
      const tekstPrzed = uklad[i - 1].t !== '';
      const tekstZa = uklad[i].t !== '';
      let j = 0;
      let minimum = BRAK;
      let skadMinimum = -1;
      biezace.forEach((q, k) => {
        const b = poz(q);
        // Zakres od miejsca w ciągu odstępów tuż przed b do b to same odstępy.
        let odstepyOd = b;
        while (odstep(wejscie, odstepyOd - 1)) odstepyOd--;
        // Oba warunki są monotoniczne po poprzednikach i po b, więc spełniające je to początek listy.
        const zwykly = (a) => a < odstepyOd && (!nastepnyZnak || nastepnyZnak[a] < b);
        for (; j < konceOdcinka.length && zwykly(poz(konceOdcinka[j])); j++) {
          const a0 = poz(konceOdcinka[j]);
          const c = suma(
            wczesniej[j],
            zPoczatku(r, m, a0, poczatekBezOdstepow(wejscie, a0, tekstPrzed)),
          );
          if (mniejszy(c, minimum)) {
            minimum = c;
            skadMinimum = j;
          }
        }
        if (skadMinimum >= 0) {
          koszt[k] = suma(minimum, zKonca(r, m, b, koniecBezOdstepow(wejscie, b, tekstZa)));
          skadTu[k] = skadMinimum;
        }
        if (scisle) return;
        for (let s = j; s < konceOdcinka.length && konceOdcinka[s] < q; s++) {
          const a = poz(konceOdcinka[s]);
          const c = suma(suma(wczesniej[s], zPoczatku(r, m, a, a)), zKonca(r, m, b, b));
          if (mniejszy(c, koszt[k])) {
            koszt[k] = c;
            skadTu[k] = s;
          }
        }
      });
    }
    najlepszy.push(koszt);
    skad.push(skadTu);
  }
  const miejsca = new Array(n + 1);
  let k = 0;
  for (let i = n; i >= 0; i--) {
    if (k < 0) return uklad.map((o) => o.od);
    miejsca[i] = kandydaci[i][k];
    k = skad[i][k];
  }
  return miejsca;
}

/**
 * Zakresy z ułożenia. Odcinek, który ma wybór miejsca („ ” między dwoma znacznikami, gdy spacja jest
 * też w zakrytym nazwisku, albo „\n” między maskami, gdy maska drugiej wersji obejmuje koniec
 * wiersza), bez `inne` stoi w pierwszym możliwym miejscu. Z `inne` (zakresy drugiego wyniku tego
 * samego tekstu) wygrywa całe ułożenie najbliższe drugiej wersji (najblizszeMiejsca()), a nie
 * pierwsze miejsce każdego odcinka z osobna.
 */
function zakresyUkladu(ulozenie, inne) {
  const { wejscie, mapa, uklad, znaczniki, niejednoznaczny } = ulozenie;
  if (uklad.length === 0) return [];
  const poz = mapa ? (i) => mapa[i] : (i) => i;
  const znak = (i) => uklad[i - 1].przed + znaczniki[i - 1] + uklad[i].za;
  const miejsca =
    niejednoznaczny && inne?.length
      ? najblizszeMiejsca(ulozenie, poz, znak, inne)
      : uklad.map((o) => o.od);
  const zakresy = [];
  for (let i = 1; i < uklad.length; i++) {
    if (uklad[i].wlasny) continue;
    // Znacznik przed odcinkiem i zakrywa oryginał od końca odcinka i - 1 do początku odcinka i.
    const [od, doo] = bezOdstepowZBrzegu(
      wejscie,
      poz(miejsca[i - 1] + uklad[i - 1].t.length),
      poz(miejsca[i]),
      uklad[i - 1].t !== '',
      uklad[i].t !== '',
    );
    zakresy.push({ od, do: doo, znacznik: znak(i) });
  }
  return zakresy;
}

/**
 * Oryginał z zakresami podmienionymi na ich znaczniki. Dla poprawnych zakresów to wynik redakcji
 * (z dokładnością do rzutu odstępów, gdy rdzeń zmienił odstępy).
 */
export function odtworz(wejscie, zakresy) {
  let s = '';
  let p = 0;
  for (const z of zakresy) {
    s += wejscie.slice(p, z.od) + z.znacznik;
    p = z.do;
  }
  return s + wejscie.slice(p);
}

/** Zakresy niepuste, rosnące i odtwarzające wynik; inaczej BladDopasowania zamiast błędnych liczb. */
function sprawdzZakresy(wejscie, wynik, zakresy) {
  let p = 0;
  for (const z of zakresy) {
    if (z.od < p || z.do <= z.od || z.do > wejscie.length) {
      throw new BladDopasowania(`zakres ${z.od}–${z.do} poza kolejnością albo pusty`);
    }
    p = z.do;
  }
  const s = odtworz(wejscie, zakresy);
  if (s !== wynik && rzut(s).s !== rzut(wynik).s) {
    throw new BladDopasowania('zakresy po wyrównaniu nie odtwarzają wyniku');
  }
  return zakresy;
}

/**
 * Zakresy oryginału zakryte w wyniku: `[{ od, do, znacznik }]`, rosnąco, bez nakładania.
 * `znacznik` to grupa znaczników razem ze znakami dopisanymi przy niej przez rdzeń. Napis o postaci
 * znacznika, który stoi w oryginale w tym samym miejscu, jest zwykłym tekstem i nie daje zakresu.
 * `inne`: zakresy drugiego wyniku tego samego tekstu, rozstrzygają ułożenia niejednoznaczne.
 */
export function wyrownaj(wejscie, wynik, inne) {
  return sprawdzZakresy(wejscie, wynik, zakresyUkladu(uloz(wejscie, wynik), inne));
}

/** Wiersze tekstu: `{ od, tekst }` bez znaku „\n”; pusty wiersz po ostatnim „\n” odpada. */
export function wiersze(tekst) {
  const wynik = [];
  let od = 0;
  for (const w of tekst.split('\n')) {
    wynik.push({ od, tekst: w });
    od += w.length + 1;
  }
  if (wynik.length > 1 && wynik[wynik.length - 1].tekst === '') wynik.pop();
  return wynik;
}

/**
 * Zakresy pocięte na wiersze. Dla każdego wiersza lista `{ od, do, znacznik, zPoprzedniego }`
 * w kolumnach wiersza; koniec wiersza („\n”) to kolumna `tekst.length`, więc `do > tekst.length`
 * znaczy, że znacznik zakrywa także koniec wiersza.
 */
function odcinkiWierszy(wierszeTekstu, zakresy) {
  const wynik = wierszeTekstu.map(() => []);
  let z = 0;
  for (let w = 0; w < wierszeTekstu.length; w++) {
    const { od, tekst } = wierszeTekstu[w];
    const koniec = od + tekst.length + 1;
    while (z < zakresy.length && zakresy[z].do <= od) z++;
    for (let k = z; k < zakresy.length && zakresy[k].od < koniec; k++) {
      wynik[w].push({
        od: Math.max(zakresy[k].od, od) - od,
        do: Math.min(zakresy[k].do, koniec) - od,
        znacznik: zakresy[k].znacznik,
        zPoprzedniego: zakresy[k].od < od,
      });
    }
  }
  return wynik;
}

/** Znacznik w wydruku wiersza: „«” gdy zaczął się wiersz wyżej, „»” gdy zakrywa koniec wiersza. */
const napisZnacznika = (o, dlugosc) =>
  (o.zPoprzedniego ? '«' : '') + o.znacznik + (o.do > dlugosc ? '»' : '');

/** Dla każdej kolumny wiersza (z końcem wiersza) napis znacznika, który ją zakrywa, albo `null`. */
function kolumny(tekst, odcinki) {
  const k = new Array(tekst.length + 1).fill(null);
  for (const o of odcinki) k.fill(napisZnacznika(o, tekst.length), o.od, o.do);
  return k;
}

/**
 * Wiersz po redakcji, przycięty do kolumn `[od, doKolumny)`: tekst spoza zakresów bez zmian, każdy
 * zakres jako swój znacznik w całości. Ucięty początek i koniec zaznacza „…”.
 */
function wydruk(tekst, odcinki, od, doKolumny) {
  // Okno sięgające końca tekstu obejmuje też koniec wiersza (znacznik, który zakrywa samo „\n”).
  const koniec = doKolumny >= tekst.length ? tekst.length + 1 : doKolumny;
  let s = od > 0 ? '…' : '';
  let p = od;
  for (const o of odcinki) {
    if (o.do <= od || o.od >= koniec) continue;
    s += tekst.slice(p, Math.max(p, o.od)) + napisZnacznika(o, tekst.length);
    p = Math.max(p, Math.min(o.do, tekst.length));
  }
  s += tekst.slice(p, Math.max(p, doKolumny));
  return s + (doKolumny < tekst.length ? '…' : '');
}

/**
 * Ten sam wiersz po redakcji w kilku oknach kolumn: każde okno jak w wydruk(), okna rozdzielone
 * jednym „…”.
 */
function wydrukOkien(tekst, odcinki, okna) {
  return okna
    .map(([od, doKolumny], k) => {
      const s = wydruk(tekst, odcinki, od, doKolumny);
      return k > 0 ? s.slice(1) : s;
    })
    .join('');
}

/**
 * Okna kolumn przykładu: okolica pierwszej zmiany (`margines` znaków z każdej strony, najwyżej
 * `szerokosc` znaków) i osobne okno wokół pierwszej kolumny każdego rodzaju zmiany, który nie
 * zmieścił się w poprzednich, żeby wydruk pokazywał wszystko, co wyznacza kategorię wiersza.
 * Okna nachodzące na siebie albo spięte jednym zakresem (wydruk pokazałby go dwa razy) to jedno okno.
 */
function oknaPrzykladu(dlugosc, pierwsza, ostatnia, pierwszeRodzajow, odcinki, opcje) {
  const { szerokosc, margines } = opcje;
  const od = Math.max(0, pierwsza - margines);
  const okna = [[od, Math.min(dlugosc, ostatnia + 1 + margines, od + szerokosc)]];
  // Okno sięgające końca tekstu obejmuje też koniec wiersza (kolumnę `dlugosc`).
  const zawiera = ([a, b], c) => c >= a && (c < b || b >= dlugosc);
  for (const c of pierwszeRodzajow) {
    if (c < 0 || okna.some((o) => zawiera(o, c))) continue;
    okna.push([Math.max(0, c - margines), Math.min(dlugosc, c + 1 + margines)]);
  }
  okna.sort((x, y) => x[0] - y[0]);
  const wynik = [okna[0]];
  for (const o of okna.slice(1)) {
    const ost = wynik[wynik.length - 1];
    if (o[0] <= ost[1] || odcinki.some((z) => z.od < ost[1] && z.do > o[0])) {
      ost[1] = Math.max(ost[1], o[1]);
    } else {
      wynik.push(o);
    }
  }
  return wynik;
}

/**
 * Rodzaj zmiany kolumny `c` wiersza, gdy oba wyniki oznaczają ją inaczej (`s`, `n`: napis znacznika
 * albo `null`). Odstęp zakryty tylko w jednym wyniku nie jest zakryciem, tylko innym pogrupowaniem
 * (jedna maska na dwa wyrazy albo dwie, spacja połknięta przez maskę): spacja nie jest daną.
 */
function rodzajZmiany(tekst, c, s, n) {
  if (s !== null && n !== null) return 'inny';
  if (c < tekst.length && odstep(tekst, c)) return 'inny';
  return s === null ? 'wiecej' : 'mniej';
}

const kategoriaWiersza = (wiecej, mniej) => {
  if (wiecej && mniej) return 'mieszane';
  if (wiecej) return 'wiecej';
  return mniej ? 'mniej' : 'inny-znacznik';
};

/** Czy dwie listy zakresów są takie same. */
const teSameZakresy = (x, y) =>
  x.length === y.length &&
  x.every((z, i) => z.od === y[i].od && z.do === y[i].do && z.znacznik === y[i].znacznik);

/** Ile razy najwyżej poprawiać na zmianę ułożenia obu wyników, gdy któreś jest dwuznaczne. */
const RUNDY_UZGADNIANIA = 5;

/**
 * Porównuje dwa wyniki redakcji tego samego tekstu wiersz po wierszu oryginału.
 *
 * Zwraca `{ wiersze, liczby, zmiany, tylkoOdstepy }`: liczbę wierszy oryginału, liczbę wierszy
 * w każdej kategorii, listę wierszy zmienionych `{ wiersz, kategoria, oryginal, stary, nowy }`
 * (numer od 1, napisy przycięte do okolicy zmian: `margines` znaków z każdej strony, okno pierwszej
 * zmiany najwyżej `szerokosc` znaków oryginału, dalsze rodzaje zmian w osobnych oknach po „…”)
 * i znak, że wyniki różnią się wyłącznie odstępami.
 *
 * Kategorie: `wiecej` to znaki zakryte tylko w nowym wyniku, `mniej` tylko w starym, `mieszane`
 * jedno i drugie w tym samym wierszu, `inny-znacznik` to te same znaki pod innym znacznikiem albo
 * inaczej pogrupowane (także odstęp zakryty tylko w jednym wyniku). Koniec wiersza liczy się jak
 * znak: znacznik, który zaczął obejmować dwa wiersze, to `wiecej`.
 */
export function porownaj(wejscie, wynikStary, wynikNowy, { szerokosc = 200, margines = 40 } = {}) {
  const wierszeTekstu = wiersze(wejscie);
  const liczby = Object.fromEntries(KATEGORIE.map((k) => [k, 0]));
  const ukladStary = uloz(wejscie, wynikStary);
  let zakresyStare = zakresyUkladu(ukladStary);
  sprawdzZakresy(wejscie, wynikStary, zakresyStare);
  if (wynikStary === wynikNowy) {
    liczby['bez-zmian'] = wierszeTekstu.length;
    return { wiersze: wierszeTekstu.length, liczby, zmiany: [], tylkoOdstepy: false };
  }
  const ukladNowy = uloz(wejscie, wynikNowy);
  let zakresyNowe = zakresyUkladu(ukladNowy);
  if (ukladStary.niejednoznaczny || ukladNowy.niejednoznaczny) {
    // Na zmianę: każdy wynik w ułożeniu najbliższym obecnemu ułożeniu drugiego, aż się ustali.
    for (let runda = 0; runda < RUNDY_UZGADNIANIA; runda++) {
      const nowe = zakresyUkladu(ukladNowy, zakresyStare);
      const stare = zakresyUkladu(ukladStary, nowe);
      const ustalone = teSameZakresy(nowe, zakresyNowe) && teSameZakresy(stare, zakresyStare);
      zakresyNowe = nowe;
      zakresyStare = stare;
      if (ustalone) break;
    }
  }
  sprawdzZakresy(wejscie, wynikStary, zakresyStare);
  sprawdzZakresy(wejscie, wynikNowy, zakresyNowe);
  const stare = odcinkiWierszy(wierszeTekstu, zakresyStare);
  const nowe = odcinkiWierszy(wierszeTekstu, zakresyNowe);
  const zmiany = [];
  for (let w = 0; w < wierszeTekstu.length; w++) {
    const { tekst } = wierszeTekstu[w];
    const pierwszaRodzaju = { mniej: -1, wiecej: -1, inny: -1 };
    let pierwsza = -1;
    let ostatnia = -1;
    if (stare[w].length || nowe[w].length) {
      const ks = kolumny(tekst, stare[w]);
      const kn = kolumny(tekst, nowe[w]);
      for (let c = 0; c <= tekst.length; c++) {
        if (ks[c] === kn[c]) continue;
        const rodzaj = rodzajZmiany(tekst, c, ks[c], kn[c]);
        if (pierwszaRodzaju[rodzaj] < 0) pierwszaRodzaju[rodzaj] = c;
        if (pierwsza < 0) pierwsza = c;
        ostatnia = c;
      }
    }
    if (pierwsza < 0) {
      liczby['bez-zmian']++;
      continue;
    }
    const kategoria = kategoriaWiersza(pierwszaRodzaju.wiecej >= 0, pierwszaRodzaju.mniej >= 0);
    liczby[kategoria]++;
    const okna = oknaPrzykladu(
      tekst.length,
      pierwsza,
      ostatnia,
      Object.values(pierwszaRodzaju),
      [...stare[w], ...nowe[w]],
      { szerokosc, margines },
    );
    zmiany.push({
      wiersz: w + 1,
      kategoria,
      oryginal: wydrukOkien(tekst, [], okna),
      stary: wydrukOkien(tekst, stare[w], okna),
      nowy: wydrukOkien(tekst, nowe[w], okna),
    });
  }
  if (zmiany.length === 0 && rzut(wynikStary).s !== rzut(wynikNowy).s) {
    throw new BladDopasowania('wyniki się różnią, a żaden wiersz oryginału nie wyszedł zmieniony');
  }
  return { wiersze: wierszeTekstu.length, liczby, zmiany, tylkoOdstepy: zmiany.length === 0 };
}

/** Odmiana rzeczownika przy liczbie: `odmiana(5, 'wiersz', 'wiersze', 'wierszy')`. */
function odmiana(n, jeden, kilka, wiele) {
  if (n === 1) return jeden;
  const j = n % 10;
  const d = n % 100;
  return j >= 2 && j <= 4 && (d < 12 || d > 14) ? kilka : wiele;
}

/** Wiersz do wydruku: tabulator jako „⇥”, bez znaku powrotu karetki. */
const czytelny = (s) => s.replaceAll('\t', '⇥').replaceAll('\r', '');

/** Kolejność sekcji z przykładami: od tej, którą przed wydaniem trzeba przeczytać w całości. */
const KOLEJNOSC_PRZYKLADOW = ['mniej', 'mieszane', 'inny-znacznik', 'wiecej'];

/** Do `ile` pozycji, po jednej z każdego zbioru na zmianę, żeby nie pochodziły z jednego zbioru. */
function wybierzPrzyklady(pozycje, ile) {
  const kolejki = new Map();
  for (const p of pozycje) {
    if (!kolejki.has(p.zbior)) kolejki.set(p.zbior, []);
    kolejki.get(p.zbior).push(p);
  }
  const cel = Math.min(ile, pozycje.length);
  const wybrane = [];
  for (let runda = 0; wybrane.length < cel; runda++) {
    for (const kolejka of kolejki.values()) {
      if (runda < kolejka.length && wybrane.length < cel) wybrane.push(kolejka[runda]);
    }
  }
  return wybrane;
}

/**
 * Raport tekstowy. `wyniki`: `[{ zbior, nazwa, porownanie }]` (wynik porownaj() dla każdego tekstu,
 * w kolejności zbiorów), `bledy`: `[{ nazwa, komunikat }]` dla tekstów, których wyniku nie dało
 * się ułożyć na oryginale, `przyklady`: ile wierszy pokazać w każdej kategorii.
 */
export function zlozRaport({ naglowek = [], wyniki, bledy = [], przyklady = 5 }) {
  const zero = () => ({
    teksty: 0,
    zmienione: 0,
    wiersze: 0,
    ...Object.fromEntries(KATEGORIE.map((k) => [k, 0])),
  });
  const zbiory = new Map();
  const razem = zero();
  const zmiany = Object.fromEntries(KATEGORIE.map((k) => [k, []]));
  let tylkoOdstepy = 0;
  for (const { zbior, nazwa, porownanie } of wyniki) {
    if (!zbiory.has(zbior)) zbiory.set(zbior, zero());
    for (const suma of [zbiory.get(zbior), razem]) {
      suma.teksty++;
      suma.wiersze += porownanie.wiersze;
      if (porownanie.zmiany.length) suma.zmienione++;
      for (const k of KATEGORIE) suma[k] += porownanie.liczby[k];
    }
    if (porownanie.tylkoOdstepy) tylkoOdstepy++;
    for (const z of porownanie.zmiany) zmiany[z.kategoria].push({ zbior, nazwa, ...z });
  }

  const naglowki = ['zbiór', 'teksty', 'zmienione', 'wiersze'];
  for (const k of KATEGORIE) naglowki.push(NAZWA_KATEGORII[k]);
  const komorki = (nazwa, s) => [
    nazwa,
    ...[s.teksty, s.zmienione, s.wiersze, ...KATEGORIE.map((k) => s[k])].map(String),
  ];
  const tabela = [naglowki];
  for (const [nazwa, suma] of zbiory) tabela.push(komorki(nazwa, suma));
  tabela.push(komorki('razem', razem));
  const szer = naglowki.map((_, i) => Math.max(...tabela.map((w) => w[i].length)));
  const linie = [...naglowek, ''];
  for (const w of tabela) {
    const pola = w.map((p, i) => (i === 0 ? p.padEnd(szer[i]) : p.padStart(szer[i])));
    linie.push(pola.join('  ').trimEnd());
  }

  if (bledy.length) {
    linie.push(
      '',
      `BŁĘDY DOPASOWANIA (${bledy.length}): tych tekstów nie ma w tabeli, raport jest niepełny.`,
    );
    for (const b of bledy) linie.push(`  ${b.nazwa}: ${b.komunikat}`);
  }

  const ileZmienionych = razem.wiersze - razem['bez-zmian'];
  const wierszy = `${razem.wiersze} ${odmiana(razem.wiersze, 'wiersza', 'wierszy', 'wierszy')}`;
  linie.push('');
  if (ileZmienionych === 0) {
    linie.push(`Bez zmian: oba rdzenie zakrywają to samo w każdym z ${wierszy} oryginału.`);
  } else {
    const tekstow = `${razem.teksty} ${odmiana(razem.teksty, 'tekstu', 'tekstów', 'tekstów')}`;
    linie.push(
      `Zmienione: ${ileZmienionych} z ${wierszy} oryginału, w ${razem.zmienione} z ${tekstow}.`,
    );
  }
  if (tylkoOdstepy) {
    const tekstach = odmiana(tylkoOdstepy, 'tekście', 'tekstach', 'tekstach');
    linie.push(
      `W ${tylkoOdstepy} ${tekstach} wyniki różnią się tylko odstępami (zakryte jest to samo).`,
    );
  }

  for (const k of KOLEJNOSC_PRZYKLADOW) {
    const pozycje = zmiany[k];
    if (pozycje.length === 0) continue;
    const pokazane = wybierzPrzyklady(pozycje, przyklady);
    let tytul = `${NAZWA_KATEGORII[k].toUpperCase()}: ${pozycje.length} ${odmiana(pozycje.length, 'wiersz', 'wiersze', 'wierszy')}`;
    if (pokazane.length < pozycje.length) {
      tytul += `, ${pokazane.length} ${odmiana(pokazane.length, 'przykład', 'przykłady', 'przykładów')}`;
    }
    linie.push('', tytul);
    for (const p of pokazane) {
      linie.push(
        '',
        `  ${p.nazwa}:${p.wiersz}`,
        `    oryginał: ${czytelny(p.oryginal)}`,
        `    stary:    ${czytelny(p.stary)}`,
        `    nowy:     ${czytelny(p.nowy)}`,
      );
    }
  }
  return linie.join('\n');
}
