import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import dlaRaw from '../../../docs/wydanie/DLA-IOD-I-IT.txt?raw';
import readmeMd from '../../../README.md?raw';
import landingHtmlRaw from '../../landing/index.html?raw';
import landingMain from '../../landing/src/main.ts?raw';
import { POMIAR_HOST, POMIAR_ZNACZNIK, wstawPomiar } from '../../landing/src/pomiar-strony';
import landingConfig from '../../landing/vite.config.ts?raw';
import { bezZnacznikowSkryptu } from './blok-pdf-html';
import { skryptyWLinii } from './csp-skrot';

// Pomiar odwiedzin strony produktu (decyzja właściciela z 2026-12-28): mierzona jest tylko strona
// główna, nigdy aplikacja, nigdy /log/ i nigdy okno z tekstem (#demo), w które ludzie wklejają pisma.
// Tu źródła i teksty; gotowe pliki i to, co naprawdę wychodzi z przeglądarki, sprawdza
// scripts/e2e/pomiar.test.mjs.

const landingHtml = landingHtmlRaw.replace(/\u00a0/g, ' ').replace(/<!--[\s\S]*?-->/g, '');
const pomiarJs = readFileSync(new URL('../../landing/src/pomiar.js', import.meta.url), 'utf8');
const textOf = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

/** Sekcja strony od znacznika otwierającego do zamykającego (sekcje się nie zagnieżdżają). */
function sekcja(id: string): string {
  const m = landingHtml.match(new RegExp(`<section[^>]*\\bid="${id}"[^>]*>[\\s\\S]*?</section>`));
  if (!m) throw new Error(`na landingu brak sekcji #${id}`);
  return m[0];
}

test('pomiar: skrypt to kopia bez zmian z repozytorium statystyk', async () => {
  // Poprawki robi się u źródła. Nowa kopia: nowa suma tutaj i ponowna kontrola tekstów o pomiarze.
  const skrot = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pomiarJs)),
  );
  expect([...skrot].map((b) => b.toString(16).padStart(2, '0')).join('')).toBe(
    '8acecb068852c1ae303e489193a3b773f05fda6f02cf19cef2c21cbfffceef51',
  );
  expect(pomiarJs.match(/const ADRES = "([^"]+)"/)?.[1]).toBe(`${POMIAR_HOST}/api/dane`);
  // skrypt nie zostawia niczego w przeglądarce i nie czyta treści pól ani tekstu strony
  const kod = pomiarJs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  expect(kod).not.toMatch(
    /cookie|localStorage|sessionStorage|indexedDB|\.value\b|textContent|innerText|innerHTML/,
  );
});

test('pomiar: znacznik tylko dla strony głównej pod jej adresem, w linii, przed skryptem strony', () => {
  expect(POMIAR_ZNACZNIK).toBe(
    '<script type="module" data-strona="parawan" data-hosty="parawan.karolwilczynski.com" data-sciezki="/">',
  );
  const kod = bezZnacznikowSkryptu(pomiarJs);
  // zamiana dotyczy tylko „<script” z komentarza, reszta jest znak w znak
  expect(kod.replaceAll('\\x3Cscript', '<script')).toBe(pomiarJs);
  const dane = '<head><script type="application/ld+json">{}</script>';
  const strona = '<script type="module" crossorigin>"</head>"</script></head><body><p>a</p></body>';
  const out = wstawPomiar(`${dane}${strona}`, kod);
  expect(out).toBe(`${dane}${POMIAR_ZNACZNIK}${kod}</script>\n    ${strona}`);
  // wtyczka cspSkrot widzi go jako osobny skrypt w linii, więc dostanie własny skrót; stoi pierwszy,
  // bo inaczej błąd przy starcie skryptu strony nie zostawiłby śladu
  expect(skryptyWLinii(out)).toEqual([kod, '"</head>"']);
  expect(() => wstawPomiar(out, kod)).toThrow(/już jest/);
  expect(() => wstawPomiar('<p>', kod)).toThrow(/head/);
  expect(() => wstawPomiar(`<head></head><body>${strona}`, kod)).toThrow(/head/);
  // w źródle strony skryptu nie ma: `vite dev` nic nie mierzy, a build wstawia go przed cspSkrot
  expect(landingHtmlRaw).not.toContain('data-strona');
  expect(landingConfig).toMatch(/name: 'parawan-pomiar',\s*apply: 'build',/);
  expect(landingConfig).toMatch(/plugins: \[[^\]]*pomiarStrony,[^\]]*cspSkrot\(\)\]/);
});

test('pomiar: okno z tekstem i wszystko, co okno rysuje, jest z pomiaru wyłączone', () => {
  expect(landingHtml.match(/<section[^>]*\bid="demo"[^>]*>/)?.[0]).toMatch(/\sdata-pomiar-pomin>$/);
  const demo = sekcja('demo');
  // każde pole i każdy element okna stoi w #demo, nic z okna nie leży w mierzonej części strony
  const poza = landingHtml.replace(demo, '');
  expect(poza).not.toMatch(/<(textarea|input|select|form)\b/);
  expect(poza).not.toMatch(/contenteditable/i);
  for (const src of [landingMain, demo])
    for (const m of src.matchAll(/(?:\$(?:<\w+>)?\('|\bid=")(demo-[\w-]+|view-[\w-]+)/g))
      expect(poza, m[1]).not.toContain(`id="${m[1]}"`);
  // element z wynikiem dokładany do <body> przy kopiowaniu ma ten sam atrybut, zanim tam trafi
  const dokladane = [...landingMain.matchAll(/document\.body\.append\((\w+)\)/g)];
  expect(dokladane.map((m) => m[1])).toEqual(['ta']);
  expect(landingMain).not.toMatch(/body\.(appendChild|insertAdjacent|prepend|innerHTML)|showModal/);
  const atrybut = landingMain.indexOf("ta.setAttribute('data-pomiar-pomin', '')");
  expect(atrybut).toBeGreaterThan(0);
  expect(atrybut).toBeLessThan(landingMain.indexOf('ta.value = lastRedacted'));
});

test('pomiar: każdy link pobierania ma nazwę, żadna nazwa nie stoi w oknie', () => {
  const pobrania = [...landingHtml.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((a) => /href="(pobierz\/|[^"]*\/releases\/latest\/download\/)/.test(a));
  const nazwy: Record<string, string> = {
    'pobierz/Parawan.html': 'pobierz-parawan',
    'pobierz/DLA-IOD-I-IT.txt': 'pobierz-dla-iod',
    'pobierz/JAK-UZYC.txt': 'pobierz-jak-uzyc',
    'https://github.com/karolpolikarp/parawan/releases/latest/download/Parawan.html':
      'pobierz-parawan-github',
    'https://github.com/karolpolikarp/parawan/releases/latest/download/DLA-IOD-I-IT.txt':
      'pobierz-dla-iod-github',
  };
  expect(pobrania).toHaveLength(9);
  for (const a of pobrania)
    expect(a.match(/data-pomiar="([^"]*)"/)?.[1], a).toBe(
      nazwy[a.match(/href="([^"]*)"/)?.[1] ?? ''],
    );
  expect(sekcja('demo')).not.toContain('data-pomiar="');
});

test('pomiar: strona mówi, co zapisuje, a dawnych obietnic „bez żądań” już nie ma', () => {
  const opis = textOf(
    landingHtml.match(/<div class="pomiar" id="pomiar">[\s\S]*?<\/div>/)?.[0] ?? '',
  );
  for (const zdanie of [
    'Okno z tekstem jest z pomiaru wyłączone',
    'Skryptu nie ma w Parawan.html',
    'szerokość okna przeglądarki',
    'kraj (podaje go Cloudflare)',
    'Przy błędzie skryptu, także w oknie z tekstem',
    'Adres IP nie trafia do zapisu, choć serwer i Cloudflare widzą go w chwili połączenia.',
    'po 365 dniach, a z kopii zapasowych po około 14 kolejnych',
    'powstaje od nowa przy każdym otwarciu strony',
    'Global Privacy Control albo Do Not Track',
  ])
    expect(opis, zdanie).toContain(zdanie);
  expect(opis).not.toContain('—');
  const tekst = textOf(landingHtml);
  for (const dawne of [
    'nie dodaje żadnego wpisu',
    'Ta strona ma bliźniaczą regułę',
    '. Po wklejeniu do okna wyżej dowolnego tekstu, najlepiej zmyślonego, i skopiowaniu wyniku liczba',
    'Parawan nie ma serwera, konta ani telemetrii',
  ])
    expect(tekst, dawne).not.toContain(dawne);
  // „Jak sprawdzić” nazywa jedyny adres, z którym łączy się strona
  const sprawdz = sekcja('sprawdz');
  expect(sprawdz).toContain('pierwsza liczba się nie zmienia');
  expect(sprawdz).toContain(`<code>${POMIAR_HOST}</code>`);
  expect(textOf(sprawdz)).toContain('wpis dane z adresem pomiar.karolwilczynski.com');
  // odnośniki do opisu: przy liczniku w oknie, w sekcji dla IOD i w stopce
  for (const czesc of [
    sekcja('demo'),
    sekcja('dla-iod'),
    landingHtml.slice(landingHtml.indexOf('<footer')),
  ])
    expect(czesc).toContain('href="#pomiar"');
});

test('pomiar: licznik na stronie pokazuje osobno zasoby z sieci i żądania pomiaru', () => {
  expect(sekcja('demo')).toMatch(/class="net-n">0<[\s\S]*class="net-p">0</);
  expect(sekcja('sprawdz')).toMatch(
    /id="net-count" class="net-n">0<[\s\S]*id="net-pomiar" class="net-p">0</,
  );
  // oba liczniki razem to wszystkie żądania: zasoby = wszystkie minus pomiar
  expect(landingMain).toContain('String(adresy.length - pomiar)');
  expect(landingMain).toMatch(/a\.startsWith\(`\$\{POMIAR_HOST\}\/`\)/);
});

test('pomiar: dokumenty rozróżniają stronę i pobrany plik', () => {
  const dla = dlaRaw.replace(/\s+/g, ' ');
  expect(dla).toContain(
    'Parawan.html nie ma serwera, konta ani telemetrii i z niczym się nie łączy.',
  );
  expect(dla).toContain('Odwiedziny liczy tylko strona parawan.karolwilczynski.com');
  const readme = readmeMd.replace(/\s+/g, ' ');
  expect(readme).toContain('Strona parawan.karolwilczynski.com liczy odwiedziny');
  expect(readme).toContain('Aplikacja nie ma backendu, analityki ani żadnych zapytań sieciowych');
});

test('pomiar: w źródłach aplikacji nie ma ani adresu, ani znacznika pomiaru', () => {
  const zrodla = import.meta.glob(
    ['./*.ts', '!./*.test.ts', '../build/*.ts', '../index.html', '../vite.config.ts'],
    {
      query: '?raw',
      import: 'default',
      eager: true,
    },
  ) as Record<string, string>;
  expect(Object.keys(zrodla).length).toBeGreaterThan(20);
  for (const [plik, src] of Object.entries(zrodla))
    expect(src, plik).not.toMatch(/pomiar\.karolwilczynski|data-pomiar|data-strona|pomiar-strony/);
});
