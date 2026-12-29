// Pomiar odwiedzin strony produktu (apps/landing/src/pomiar-strony.ts) na GOTOWYCH plikach. Decyzja
// właściciela z 2026-12-28: mierzona jest tylko strona główna, nigdy aplikacja, nigdy /log/ i nigdy
// okno z tekstem (#demo), w które ludzie wklejają pisma. Testy sprawdzają to, co naprawdę wychodzi
// z przeglądarki, a nie to, co obiecuje kod:
//  1) strona pod swoim adresem wysyła pomiar do jednego odbiornika i niczego więcej;
//  2) wpisywanie, kliknięcia, kopiowanie i błąd skryptu w oknie z tekstem nie wysyłają treści;
//  3) klik poza oknem JEST w pomiarze (bez tej próby kontrolnej punkt 2 przeszedłby też na martwym skrypcie);
//  4) przy Global Privacy Control i Do Not Track, z dysku, pod inną domeną i na /log/ nie ma żądań;
//  5) bez odbiornika strona i okno działają tak samo;
//  6) w aplikacji nie ma ani adresu, ani znacznika pomiaru.
// Strona jest podstawiana pod adres produkcyjny przez route, a żądania do odbiornika przechwytywane:
// z komputera nic nie wychodzi. Kontekst udaje zwykłą przeglądarkę, bo skrypt pomija automaty.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { POMIAR_SOURCE } from './csp.mjs';
import { LANDING_HTML, launch, WEB_HTML } from './helpers.mjs';

const LOG_HTML = path.join(path.dirname(LANDING_HTML), 'log', 'index.html');
const STRONA = 'https://parawan.karolwilczynski.com';
const ADRES = `${POMIAR_SOURCE}/api/dane`;
const PIERWSZA_MS = 4000;

// Fikcyjne dane wpisywane w oknie. „Zwykłe” słowa sprawdzają, że nie wychodzi też tekst bez danych.
const TEKST =
  'Skarżąca Zdzisława Brzęczyszczykiewicz, PESEL 44051401359, tel. 600 100 200, e-mail z.brzeczyk@example.com, wnosi o odroczenie.';
const SLADY = [
  'Zdzis', 'Brz', 'brzecz', '44051401359', '600 100 200', '600100200', 'example.com', 'Skar', 'odrocz', 'PESEL',
]; // biome-ignore format: krótka lista

/** @type {import('playwright').Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

/**
 * Strona pod adresem produkcyjnym w kontekście, który wygląda jak zwykła przeglądarka.
 * @param {(o: {page: import('playwright').Page, paczki: any[], inne: string[], bledy: string[], wyslij: () => Promise<void>}) => Promise<void>} fn
 * @param {{ adres?: string, init?: string, odbiornik?: 'dziala' | 'brak', zegar?: boolean }} [opcje]
 *   zegar: false zostawia prawdziwy zegar. Sztuczny podmienia też `performance` (licznik na stronie
 *   nie widzi wtedy żądań) i sam łapie wyjątki z setTimeout, więc nie docierają do window „error”.
 */
async function zPomiarem(fn, opcje = {}) {
  const { adres = `${STRONA}/`, init = '', odbiornik = 'dziala', zegar = true } = opcje;
  const wersja = browser.version().split('.')[0];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'pl-PL',
    serviceWorkers: 'block',
    // Ostatnia paczka przy zamykaniu karty idzie już po zdjęciu `route`. Pośrednik, którego nie ma,
    // zatrzymuje ją na tym komputerze, więc wizyta z testu nie trafia do prawdziwych statystyk.
    proxy: { server: 'http://127.0.0.1:9' },
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${wersja}.0.0.0 Safari/537.36`,
  });
  /** @type {any[]} */
  const paczki = [];
  /** @type {string[]} żądania, których strona nie ma prawa wysłać */
  const inne = [];
  /** @type {string[]} */
  const bledy = [];
  try {
    await context.addInitScript(
      `Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
       addEventListener('securitypolicyviolation', (e) => console.error('CSP: ' + e.violatedDirective + ' ' + e.blockedURI));
       ${init}`,
    );
    await context.route('**/*', async (route) => {
      const z = route.request();
      const url = z.url();
      if (/^(data|blob|file):/.test(url)) return route.continue();
      if (url === ADRES) {
        paczki.push({
          metoda: z.method(),
          tresc: z.postData() ?? '',
          naglowki: await z.allHeaders(),
        });
        if (odbiornik === 'brak') return route.abort('connectionrefused');
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': STRONA } });
      }
      const u = new URL(url);
      const plik = { '/': LANDING_HTML, '/log/': LOG_HTML }[u.pathname];
      if (z.isNavigationRequest() && plik)
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: readFileSync(plik) });
      inne.push(`${z.method()} ${url}`);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => bledy.push(`wyjątek: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') bledy.push(`konsola: ${m.text()}`);
    });
    // zegar strony pod kontrolą testu: pierwsza paczka po 4 s, następne co 30 s
    if (zegar) await page.clock.install();
    await page.goto(adres);
    await fn({
      page,
      paczki,
      inne,
      bledy,
      wyslij: async () => {
        if (zegar) await page.clock.runFor(31_000);
        // bez zegara: to samo, co przy zamykaniu karty (skrypt oddaje wtedy wszystko, co ma)
        else await page.evaluate(() => dispatchEvent(new Event('pagehide')));
        await page.waitForTimeout(150); // żądanie przechodzi przez route poza zegarem strony
      },
    });
  } finally {
    await context.close();
  }
}

/** Zdarzenia ze wszystkich paczek: [rodzaj, szczegół, ile]. */
const zdarzenia = (paczki) =>
  paczki.flatMap((p) => JSON.parse(p.tresc).e.map((e) => [e[2], e[3], e[4]]));

/** Żadna paczka ani nagłówek nie ma śladu tekstu z okna. */
function bezTresci(paczki) {
  for (const p of paczki) {
    const calosc = decodeURIComponent(
      `${p.tresc} ${JSON.stringify(p.naglowki)}`.replace(/%(?![0-9a-f]{2})/gi, '%25'),
    );
    for (const slad of SLADY)
      assert.ok(
        !calosc.toLowerCase().includes(slad.toLowerCase()),
        `w pomiarze jest „${slad}”: ${p.tresc}`,
      );
  }
}

test('pomiar: strona wysyła odsłonę do jednego odbiornika, bez ciasteczek i bez naruszeń CSP', async () => {
  await zPomiarem(
    async ({ page, paczki, inne, bledy }) => {
      // skrypt sam wysyła pierwszą paczkę po 4 s
      await page.waitForTimeout(PIERWSZA_MS + 1500);
      assert.ok(paczki.length >= 1, 'pomiar nie wyszedł');
      const p = JSON.parse(paczki[0].tresc);
      assert.equal(paczki[0].metoda, 'POST');
      assert.match(p.w, /^[0-9a-f]{16}$/);
      assert.deepEqual([p.s, p.sc, p.j, p.u, p.z], ['parawan', '/', 'pl', 'komputer', 'linkedin']);
      assert.deepEqual(Object.keys(p).sort(), ['e', 'j', 'o', 'p', 's', 'sc', 't', 'u', 'w', 'z']);
      assert.deepEqual(p.e.find((e) => e[2] === 'kto').slice(3), ['chrome/windows', 1440]);
      // z adresu zostaje tylko znacznik źródła, a żądanie nie niesie ciasteczek ani pełnego adresu strony
      for (const { tresc, naglowki } of paczki) {
        assert.ok(!tresc.includes('tajne'), tresc);
        assert.equal(naglowki.cookie, undefined);
        assert.ok(!(naglowki.referer ?? '').includes('tajne'), naglowki.referer);
      }
      assert.deepEqual(inne, []);
      assert.deepEqual(bledy, []);
      // nic nie zostaje w przeglądarce
      const zapis = await page.evaluate(() => [
        document.cookie,
        localStorage.length,
        sessionStorage.length,
      ]);
      assert.deepEqual(zapis, ['', 0, 0]);
      // liczniki na stronie: zasobów z sieci dalej 0, żądania pomiaru policzone osobno
      const liczniki = await page.evaluate(() => ({
        n: [...document.querySelectorAll('.net-n')].map((e) => e.textContent),
        p: [...document.querySelectorAll('.net-p')].map((e) => Number(e.textContent)),
      }));
      assert.deepEqual(liczniki.n, ['0', '0']);
      assert.equal(liczniki.p.length, 2);
      for (const n of liczniki.p) assert.equal(n, paczki.length);
    },
    { adres: `${STRONA}/?utm_source=linkedin&sprawa=tajne-123`, zegar: false },
  );
});

test('pomiar: wpisywanie, kliknięcia i kopiowanie w oknie z tekstem nie wysyłają niczego o oknie', async () => {
  await zPomiarem(
    async ({ page, paczki, inne, bledy, wyslij }) => {
      await wyslij(); // odsłona i przewinięcie do początku
      const demo = page.locator('#demo');
      const pole = page.locator('#demo-input');
      await pole.scrollIntoViewIfNeeded();
      await page.click('#demo-clear');
      await pole.click();
      await page.keyboard.type(TEKST);
      await page.clock.runFor(500);
      assert.match(await page.locator('#demo-output').innerText(), /\[PESEL\]/);
      await page.locator('#demo-output').click();
      await page.keyboard.press('Control+a');
      for (const id of ['view-compare', 'view-result', 'demo-copy']) await page.click(`#${id}`);
      await demo.locator('h2').click();
      await demo.locator('label.etyk').click();
      await demo.locator('.legenda').click();
      // awaryjne kopiowanie: ukryte pole z wynikiem trafia do <body>, poza okno
      assert.equal(await page.evaluate(() => globalThis.__awaryjne), 1);
      // kliknięcie w to pole, gdyby przeglądarka je tam skierowała, też nie może nic dać
      assert.equal(await page.evaluate(() => globalThis.__awaryjnePomin), true);
      await page.click('#demo-example');
      await page.click('#demo-clear');
      await pole.fill(TEKST);
      await wyslij();
      await wyslij();
      const zd = zdarzenia(paczki);
      assert.deepEqual(
        zd.filter((e) => e[0] === 'klik'),
        [],
        'kliknięcie w oknie jest w pomiarze',
      );
      for (const [co, szczegol] of zd) {
        assert.ok(['kto', 'przewinal', 'puls'].includes(co), `nieznane zdarzenie: ${co}`);
        assert.equal(szczegol, co === 'kto' ? 'chrome/windows' : '');
      }
      bezTresci(paczki);
      assert.deepEqual(inne, []);
      assert.deepEqual(bledy, []);

      // próba kontrolna: ten sam skrypt, klik poza oknem
      await page.evaluate(() => {
        // samo pobieranie nie jest tu potrzebne, a zabrałoby kartę spod testu
        addEventListener('click', (e) => e.preventDefault());
      });
      await page.locator('.pasek-pobierz').click();
      await page.locator('#pomiar h3').click();
      await wyslij();
      assert.deepEqual(
        zdarzenia(paczki)
          .filter((e) => e[0] === 'klik')
          .map((e) => e[1]),
        ['b:pobierz-parawan@nav', 'inne@sprawdz'],
      );
      bezTresci(paczki);
    },
    {
      init: `
        navigator.clipboard.writeText = () => Promise.reject(new Error('brak schowka'));
        globalThis.__awaryjne = 0;
        const dodaj = Element.prototype.append;
        Element.prototype.append = function (...w) {
          if (this === document.body) {
            globalThis.__awaryjne++;
            globalThis.__awaryjnePomin = w.every((e) => e.hasAttribute?.('data-pomiar-pomin'));
          }
          const r = dodaj.apply(this, w);
          if (this === document.body) w[0].click();
          return r;
        };`,
    },
  );
});

test('pomiar: błąd skryptu w oknie z tekstem wysyła rodzaj i miejsce, nigdy treść', async () => {
  await zPomiarem(
    async ({ page, paczki, bledy, wyslij }) => {
      // prawdziwy błąd w ścieżce okna: rysowanie wyniku rzuca wyjątek z treścią pola w komunikacie
      await page.evaluate(() => {
        const wynik = document.getElementById('demo-output');
        const pole = document.getElementById('demo-input');
        Object.defineProperty(wynik, 'innerHTML', {
          set() {
            throw new TypeError(`Nie można pokazać: ${pole.value}`);
          },
        });
      });
      await page.locator('#demo-input').fill(TEKST);
      await page.waitForTimeout(400); // okno liczy wynik 120 ms po wpisaniu
      await page.click('#view-compare');
      await wyslij();
      // komunikat z treścią naprawdę powstał, więc było co wysłać
      assert.equal(bledy.filter((b) => b.includes('Brzęczyszczykiewicz')).length, 2, bledy.join());
      const awarie = zdarzenia(paczki).filter((e) => e[0] === 'awaria');
      assert.equal(awarie.length, 2);
      for (const [, opis, ile] of awarie) {
        assert.match(opis, /^TypeError@[\w.-]{0,60}:\d{1,7}:\d{1,7}$/);
        assert.equal(ile, null);
      }
      bezTresci(paczki);
    },
    { zegar: false },
  );
});

test('pomiar: błąd asynchroniczny z treścią pola wysyła tylko rodzaj, nigdy treść', async () => {
  await zPomiarem(
    async ({ page, paczki, bledy, wyslij }) => {
      await page.locator('#demo-input').fill(TEKST);
      await page.evaluate(() => {
        const pole = document.getElementById('demo-input');
        Promise.reject(new TypeError(`Nie można zapisać: ${pole.value}`));
        // odrzucenie czymś innym niż wyjątek, np. samym tekstem, nie zostawia żadnego śladu
        Promise.reject(pole.value);
      });
      // skrypt czeka sekundę, czy to nie pobieranie przerwane przez samo wyjście ze strony
      await page.waitForTimeout(1200);
      await wyslij();
      assert.equal(bledy.filter((b) => b.includes('Brzęczyszczykiewicz')).length, 2, bledy.join());
      assert.deepEqual(
        zdarzenia(paczki).filter((e) => e[0] === 'awaria'),
        [['awaria', 'TypeError@:0:0', null]],
      );
      bezTresci(paczki);
    },
    { zegar: false },
  );
});

test('pomiar: błąd przy starcie skryptu strony jest w pomiarze', async () => {
  await zPomiarem(
    async ({ paczki, bledy, wyslij }) => {
      await wyslij();
      assert.deepEqual(bledy, ['wyjątek: tajny komunikat']);
      const awarie = zdarzenia(paczki).filter((e) => e[0] === 'awaria');
      assert.equal(awarie.length, 1);
      assert.match(awarie[0][1], /^TypeError@:\d{1,7}:\d{1,7}$/);
      assert.ok(paczki.every((p) => !p.tresc.includes('tajny')));
    },
    {
      zegar: false,
      // pierwsze szukanie elementu przez skrypt strony; skrypt pomiaru tej funkcji nie używa
      init: `
        const szukaj = Document.prototype.getElementById;
        let pierwsze = true;
        Document.prototype.getElementById = function (id) {
          if (pierwsze) {
            pierwsze = false;
            throw new TypeError('tajny komunikat');
          }
          return szukaj.call(this, id);
        };`,
    },
  );
});

const GPC = `Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true });`;
const DNT = `Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => '1' });`;
for (const [nazwa, opcje] of [
  ['Global Privacy Control', { init: GPC }],
  ['Do Not Track', { init: DNT }],
  ['otwarcie z dysku', { adres: pathToFileURL(LANDING_HTML).href }],
  ['inna domena', { adres: 'https://kopia.example/' }],
  ['podstrona /log/', { adres: `${STRONA}/log/` }],
])
  test(`pomiar: ${nazwa} nie wysyła żadnego żądania`, async () => {
    await zPomiarem(async ({ page, paczki, inne, bledy, wyslij }) => {
      await page.mouse.wheel(0, 3000);
      await page.locator('h1').first().click();
      await wyslij();
      await wyslij();
      assert.deepEqual(paczki, []);
      assert.deepEqual(inne, []);
      assert.deepEqual(bledy, []);
      for (const n of await page.locator('.net-p').allTextContents()) assert.equal(n, '0');
    }, opcje);
  });

test('pomiar: gdy odbiornik nie odpowiada, strona i okno z tekstem działają tak samo', async () => {
  await zPomiarem(
    async ({ page, paczki, bledy, wyslij }) => {
      await wyslij();
      assert.ok(paczki.length >= 1);
      await page.locator('#demo-input').fill(TEKST);
      await page.clock.runFor(500);
      assert.match(await page.locator('#demo-output').innerText(), /\[PESEL\]/);
      await wyslij();
      // przeglądarka sama wypisuje w konsoli nieudane żądanie; żadnego wyjątku ani naruszenia CSP
      assert.deepEqual(
        bledy.filter((b) => !b.includes('ERR_CONNECTION_REFUSED')),
        [],
      );
    },
    { odbiornik: 'brak' },
  );
});

test('pomiar: skrypt jest tylko na stronie głównej, nie ma go w aplikacji ani na /log/', () => {
  const strona = readFileSync(LANDING_HTML, 'utf8');
  assert.equal(strona.split('data-strona="parawan"').length, 2);
  assert.equal(strona.split(ADRES).length, 2);
  assert.match(strona, /<section[^>]*\bid="demo"[^>]*\sdata-pomiar-pomin>/);
  const app = readFileSync(WEB_HTML, 'utf8');
  for (const zakazane of [
    'pomiar.karolwilczynski.com',
    'data-pomiar',
    'data-strona',
    '__pomiarDziala',
  ])
    assert.ok(!app.includes(zakazane), `w aplikacji jest „${zakazane}”`);
  const log = readFileSync(LOG_HTML, 'utf8');
  assert.ok(!/<script\b/i.test(log), 'na /log/ jest skrypt');
  for (const zakazane of ['data-strona', '__pomiarDziala', ADRES])
    assert.ok(!log.includes(zakazane));
});
