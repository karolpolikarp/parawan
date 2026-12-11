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

/** Ile wystąpień odcinka sprawdzić, szukając miejsca zgodnego z drugim wynikiem. */
const LIMIT_KANDYDATOW = 200;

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

/**
 * Układa odcinki wyniku na tekście `we`. Zwraca dla każdego odcinka `{ od, do, a, b, wlasny }`
 * (pozycja w `we`, liczba znaków uciętych z początku i z końca, `wlasny`: znacznik przed odcinkiem
 * stoi w oryginale dosłownie) albo `null`, gdy się nie da.
 *
 * Każdy odcinek idzie w pierwsze wystąpienie za poprzednim (znacznik zakrywa co najmniej jeden
 * znak), ostatni na koniec tekstu. Pierwsze wystąpienie zostawia najwięcej miejsca następnym, więc
 * cofanie dotyczy tylko wyboru między kandydatami: znacznik obecny w oryginale, potem kolejne
 * pary z `uciecia`.
 */
function ulozOdcinki(we, odcinki, znaczniki, uciecia) {
  const n = odcinki.length - 1;
  const stan = odcinki.map(() => null);
  const proba = odcinki.map(() => -1);
  /**
   * Stany, z których nie da się dojść do końca: numer odcinka, koniec poprzedniego i to, czy
   * poprzedni miał ucięty koniec (wtedy znacznik przed odcinkiem nie może pochodzić z oryginału).
   */
  const martwe = new Set();
  const klucz = (i, pop, uciety) => `${i}:${pop}:${uciety ? 1 : 0}`;

  // k = 0: znacznik przed odcinkiem to napis z oryginału; k > 0: uciecia[k - 1].
  const kandydat = (i, k, pop) => {
    const calosc = odcinki[i];
    if (k === 0) {
      if (i === 0 || stan[i - 1].b > 0) return null;
      const od = pop + znaczniki[i - 1].length;
      if (!we.startsWith(znaczniki[i - 1], pop) || !we.startsWith(calosc, od)) return null;
      if (i === n && od + calosc.length !== we.length) return null;
      return { od, do: od + calosc.length, a: 0, b: 0, wlasny: true };
    }
    const [a, b] = uciecia[k - 1];
    if ((a > 0 && i === 0) || (b > 0 && i === n) || a + b > calosc.length) return null;
    const t = calosc.slice(a, calosc.length - b);
    if (!RE_DOPISANE.test(calosc.slice(0, a)) || !RE_DOPISANE.test(calosc.slice(a + t.length))) {
      return null;
    }
    let od;
    if (i === 0) {
      od = we.startsWith(t) ? 0 : -1;
    } else if (i === n) {
      od = we.length - t.length;
      if (od < pop + 1 || !we.endsWith(t)) od = -1;
    } else {
      od = we.indexOf(t, pop + 1);
    }
    return od < 0 ? null : { od, do: od + t.length, a, b, wlasny: false };
  };

  let i = 0;
  while (i >= 0) {
    const pop = i === 0 ? 0 : stan[i - 1].do;
    let wybrany = null;
    while (!wybrany && proba[i] < uciecia.length) {
      proba[i]++;
      const k = kandydat(i, proba[i], pop);
      if (k && !(i < n && martwe.has(klucz(i + 1, k.do, k.b > 0)))) wybrany = k;
    }
    if (!wybrany) {
      martwe.add(klucz(i, pop, i > 0 && stan[i - 1].b > 0));
      proba[i] = -1;
      i--;
      continue;
    }
    stan[i] = wybrany;
    if (i === n) return stan;
    i++;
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
 * Zwraca `{ we, mapa, uklad, znaczniki, niejednoznaczny }`. `uklad[i]` opisuje odcinek `i`:
 * `t` (tekst po ucięciu), `od` (pierwsze możliwe miejsce w `we`), `najdalej` (ostatnie miejsce,
 * przy którym reszta wyniku jeszcze się mieści), `wlasny`, `za` i `przed` (znaki dopisane za
 * znacznikiem sprzed odcinka i przed znacznikiem zza odcinka). `mapa` przelicza pozycje `we`
 * na pozycje oryginału (`null`: te same).
 */
function uloz(wejscie, wynik) {
  const { odcinki, znaczniki } = podzielWynik(wynik);
  if (znaczniki.length === 0) {
    if (wynik !== wejscie && rzut(wynik).s !== rzut(wejscie).s) {
      throw new BladDopasowania('wynik bez znaczników różni się od oryginału');
    }
    return { we: wejscie, mapa: null, uklad: [], znaczniki, niejednoznaczny: false };
  }
  let we = wejscie;
  let mapa = null;
  let teksty = odcinki;
  let stan = ulozOdcinki(we, teksty, znaczniki, DOKLADNIE);
  if (!stan) {
    ({ s: we, mapa } = rzut(wejscie));
    teksty = odcinki.map((o) => rzut(o).s);
    stan = ulozOdcinki(we, teksty, znaczniki, UCIECIA);
  }
  if (!stan) {
    throw new BladDopasowania(
      `tekstu między znacznikami wyniku (${znaczniki.length}) nie da się ułożyć na oryginale${gdzieNiePasuje(we, teksty)}`,
    );
  }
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
  return { we, mapa, uklad, znaczniki, niejednoznaczny };
}

/** Funkcja `(a, b)`: czy żaden z zakresów (rosnących) nie zachodzi na `[a, b)`. */
function wolnePoza(zakresy) {
  return (a, b) => {
    let lo = 0;
    let hi = zakresy.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (zakresy[m].do <= a) lo = m + 1;
      else hi = m;
    }
    return lo === zakresy.length || zakresy[lo].od >= b;
  };
}

/**
 * Zakresy z ułożenia. Odcinek, który ma wybór miejsca („ ” między dwoma znacznikami, gdy spacja jest
 * też w zakrytym nazwisku), idzie w pierwsze możliwe. Z `inne` (zakresy drugiego wyniku tego samego
 * tekstu) idzie w pierwsze miejsce, które w drugim wyniku też jest tekstem jawnym: z możliwych
 * ułożeń wygrywa to, które mniej różni się od drugiej wersji.
 */
function zakresyUkladu({ we, mapa, uklad, znaczniki }, inne) {
  if (uklad.length === 0) return [];
  const poz = mapa ? (i) => mapa[i] : (i) => i;
  const wolne = inne?.length ? wolnePoza(inne) : null;
  const zakresy = [];
  let pop = uklad[0].t.length;
  for (let i = 1; i < uklad.length; i++) {
    const o = uklad[i];
    let od = o.od;
    if (o.najdalej > o.od) {
      if (od <= pop) od = we.indexOf(o.t, pop + 1);
      if (wolne) {
        let q = od;
        for (let k = 0; q >= 0 && q <= o.najdalej && k < LIMIT_KANDYDATOW; k++) {
          if (wolne(poz(q), poz(q + o.t.length))) {
            od = q;
            break;
          }
          q = we.indexOf(o.t, q + 1);
        }
      }
    }
    if (!o.wlasny) {
      zakresy.push({
        od: poz(pop),
        do: poz(od),
        znacznik: uklad[i - 1].przed + znaczniki[i - 1] + o.za,
      });
    }
    pop = od + o.t.length;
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

const kategoriaWiersza = (wiecej, mniej) => {
  if (wiecej && mniej) return 'mieszane';
  if (wiecej) return 'wiecej';
  return mniej ? 'mniej' : 'inny-znacznik';
};

/**
 * Porównuje dwa wyniki redakcji tego samego tekstu wiersz po wierszu oryginału.
 *
 * Zwraca `{ wiersze, liczby, zmiany, tylkoOdstepy }`: liczbę wierszy oryginału, liczbę wierszy
 * w każdej kategorii, listę wierszy zmienionych `{ wiersz, kategoria, oryginal, stary, nowy }`
 * (numer od 1, napisy przycięte do okolicy zmiany: `margines` znaków z każdej strony, najwyżej
 * `szerokosc` znaków oryginału) i znak, że wyniki różnią się wyłącznie odstępami.
 *
 * Kategorie: `wiecej` to znaki zakryte tylko w nowym wyniku, `mniej` tylko w starym, `mieszane`
 * jedno i drugie w tym samym wierszu, `inny-znacznik` to te same znaki pod innym znacznikiem.
 * Koniec wiersza liczy się jak znak: znacznik, który zaczął obejmować dwa wiersze, to `wiecej`.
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
    zakresyNowe = zakresyUkladu(ukladNowy, zakresyStare);
    zakresyStare = zakresyUkladu(ukladStary, zakresyNowe);
    zakresyNowe = zakresyUkladu(ukladNowy, zakresyStare);
  }
  sprawdzZakresy(wejscie, wynikStary, zakresyStare);
  sprawdzZakresy(wejscie, wynikNowy, zakresyNowe);
  const stare = odcinkiWierszy(wierszeTekstu, zakresyStare);
  const nowe = odcinkiWierszy(wierszeTekstu, zakresyNowe);
  const zmiany = [];
  for (let w = 0; w < wierszeTekstu.length; w++) {
    const { tekst } = wierszeTekstu[w];
    let wiecej = false;
    let mniej = false;
    let pierwsza = -1;
    let ostatnia = -1;
    if (stare[w].length || nowe[w].length) {
      const ks = kolumny(tekst, stare[w]);
      const kn = kolumny(tekst, nowe[w]);
      for (let c = 0; c <= tekst.length; c++) {
        if (ks[c] === kn[c]) continue;
        if (ks[c] === null) wiecej = true;
        else if (kn[c] === null) mniej = true;
        if (pierwsza < 0) pierwsza = c;
        ostatnia = c;
      }
    }
    if (pierwsza < 0) {
      liczby['bez-zmian']++;
      continue;
    }
    const kategoria = kategoriaWiersza(wiecej, mniej);
    liczby[kategoria]++;
    const od = Math.max(0, pierwsza - margines);
    const doKolumny = Math.min(tekst.length, ostatnia + 1 + margines, od + szerokosc);
    zmiany.push({
      wiersz: w + 1,
      kategoria,
      oryginal: wydruk(tekst, [], od, doKolumny),
      stary: wydruk(tekst, stare[w], od, doKolumny),
      nowy: wydruk(tekst, nowe[w], od, doKolumny),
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
