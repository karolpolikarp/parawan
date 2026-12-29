/**
 * Pomiar odwiedzin strony produktu (decyzja właściciela z 2026-12-28). Mierzona jest tylko strona
 * główna pod adresem parawan.karolwilczynski.com: nigdy Parawan.html, nigdy /log/ i nigdy okno
 * z tekstem (#demo), w które ludzie wklejają pisma. Okno i wszystko, co skrypt okna dokłada poza
 * nim, ma atrybut data-pomiar-pomin.
 *
 * Skrypt to src/pomiar.js: kopia pliku z repozytorium statystyk autora, bez zmian w treści (sumę
 * sprawdza apps/web/src/landing-pomiar.test.ts). Wtyczka parawan-pomiar z vite.config.ts wkleja go
 * do gotowego pliku, bo CSP dopuszcza tylko skrypty w linii ze skrótem SHA-256, a połączenia tylko
 * z POMIAR_HOST. Co strona zapisuje i czego nie, opisuje akapit #pomiar w index.html.
 */

/** Odbiornik pomiaru: jedyny adres, z którym strona może się połączyć (connect-src w CSP). */
export const POMIAR_HOST = 'https://pomiar.karolwilczynski.com';

/**
 * Znacznik skryptu. type="module" odracza go jak defer (skrypt w linii nie zna defer): rusza po
 * wczytaniu dokumentu. Skrypt strony też jest modułem, a moduły ruszają po kolei, więc pomiar stoi
 * przed nim (wstawPomiar): inaczej błąd przy starcie strony przepadłby bez śladu. data-hosty
 * wyłącza pomiar w kopii otwartej z dysku i pod każdym innym adresem.
 */
export const POMIAR_ZNACZNIK =
  '<script type="module" data-strona="parawan" data-hosty="parawan.karolwilczynski.com" data-sciezki="/">';

/**
 * HTML ze skryptem pomiaru w <head>, tuż przed skryptem strony (przy buildzie Vite przenosi go tam sam).
 * `kod` ma być bezpieczny między znacznikami <script> (bezZnacznikowSkryptu z apps/web).
 */
export function wstawPomiar(html: string, kod: string): string {
  if (html.includes(POMIAR_ZNACZNIK)) throw new Error('parawan-pomiar: skrypt pomiaru już jest w pliku');
  const i = html.indexOf('<script type="module"');
  if (i === -1 || i > html.indexOf('</head>'))
    throw new Error('parawan-pomiar: w <head> brak skryptu strony');
  return `${html.slice(0, i)}${POMIAR_ZNACZNIK}${kod}</script>\n    ${html.slice(i)}`;
}
