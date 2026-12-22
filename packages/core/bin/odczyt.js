/**
 * Bajty z pliku albo stdin zamienione na tekst dla CLI. Źle odczytane kodowanie jest wyciekiem:
 * silnik nie rozpoznaje danych w tekście z przekręconymi literami, a CLI mówiłoby „Nie wykryto”.
 *
 * Kolejność: format nietekstowy (odmowa), BOM UTF-16, UTF-16 bez BOM, UTF-8, Windows-1250.
 * Aplikacja ma własny odczyt w apps/web/src/files.ts.
 */

const ZAPAS = 'Jeśli polskie litery w wyniku są przekręcone, część danych mogła zostać jawna: ' +
  'plik trzeba wtedy zapisać w UTF-8 i przetworzyć ponownie.';

const SYGNATURY = [
  [0x50, 0x4b, 0x03, 0x04], // ZIP: .docx, .odt, .xlsx
  [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  [0xd0, 0xcf, 0x11, 0xe0], // OLE: stary .doc i .xls, .docx z hasłem
  [0x7b, 0x5c, 0x72, 0x74, 0x66], // {\rtf
];

// Znaki spoza ASCII typowe dla polskiego pisma.
const POLSKIE = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ„”–—…§°\u00A0]/g;
const ile = (tekst) => tekst.match(POLSKIE)?.length ?? 0;

const dekoduj = (kodowanie, bajty) => new TextDecoder(kodowanie).decode(bajty);

/**
 * Zwraca tekst bez BOM, `info` (pewny odczyt, można przemilczeć) i `uwaga` (odczyt zgadywany albo
 * uszkodzony, trzeba pokazać zawsze). Rzuca Error, gdy wejście nie jest tekstem.
 */
export function odczytajTekst(bajty) {
  if (SYGNATURY.some((s) => s.every((b, i) => bajty[i] === b))) throw nieTekst();

  const bom = bajty[0] === 0xff && bajty[1] === 0xfe
    ? 'utf-16le'
    : bajty[0] === 0xfe && bajty[1] === 0xff && 'utf-16be';
  if (bom) {
    const tekst = dekoduj(bom, bajty);
    if (tekst.includes('\0')) throw nieTekst();
    return { tekst, info: 'odczytano jako UTF-16, wynik jest w UTF-8.', uwaga: uszkodzenia(tekst) };
  }

  if (bajty.includes(0)) {
    // Tylko alfabety europejskie i znaki typograficzne: przy złej kolejności bajtów albo pliku
    // binarnym powstają znaki spoza tego zakresu.
    const tekst = ['utf-16le', 'utf-16be']
      .map((k) => dekoduj(k, bajty))
      .find((t) => /^[\u0001-\u05FF\u2000-\u25FF]+$/.test(t));
    if (tekst === undefined) throw nieTekst();
    return { tekst, uwaga: `odczytano jako UTF-16 (plik bez znacznika kodowania). ${ZAPAS}` };
  }

  const utf8 = dekoduj('utf-8', bajty);
  if (/^\p{ASCII}*$/u.test(utf8)) return { tekst: utf8 };
  const ansi = dekoduj('windows-1250', bajty);
  if (toUtf8(utf8, ansi)) return { tekst: utf8, uwaga: uszkodzenia(utf8) };
  return { tekst: ansi, uwaga: `to nie jest UTF-8, odczytano jako Windows-1250. ${ZAPAS}` };
}

function toUtf8(utf8, ansi) {
  const poAnsi = ile(ansi);
  if (utf8.includes('\uFFFD')) {
    // Pojedynczy zły bajt w pliku UTF-8 nie może przełączyć całości na Windows-1250. Polska litera
    // z UTF-8 daje po odczycie jako Windows-1250 najwyżej jeden znak z listy, a tekst Windows-1250
    // odczytany jako UTF-8 prawie żadnego, więc zapas 2 pokrywa też zgubione bajty.
    return ile(utf8) * 2 > poAnsi;
  }
  // „ÓŁ”, „ĘŚ” i „ĘŻ” w Windows-1250 to poprawne pary bajtów UTF-8. W prawdziwym UTF-8 zostają po
  // takim odczycie także znaki niepolskie („Ĺ”, „Ä”, „Đ”), tu nie zostaje żaden.
  return poAnsi !== ansi.replace(/\p{ASCII}/gu, '').length;
}

const uszkodzenia = (tekst) =>
  tekst.includes('\uFFFD')
    ? 'są uszkodzone znaki (�), dane z takim znakiem w środku mogły zostać jawne.'
    : undefined;

const nieTekst = () =>
  new Error(
    'to nie jest plik tekstowy. Wiersz poleceń czyta tylko zwykły tekst; ' +
      'pliki .docx i .pdf otwiera aplikacja Parawan.html.',
  );
