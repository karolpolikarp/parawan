import { readFileSync } from 'node:fs';
import { redactPII } from 'anonimizator';
import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { fastestMs, LIMIT_TESTU_CZASU } from '../../../packages/core/src/pomiar-czasu';
import { extractDocxText, MAX_XML_BYTES } from './docx';
import { FileReadError } from './files';
import { BROKEN_ODT, LOCKED_ODT, NOT_ODT, odtEmptyError, odtNote, readOdt } from './odt';
import { ZIP_TOO_BIG } from './zip';

const NS =
  ['office', 'text', 'table', 'draw', 'style', 'meta']
    .map((p) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${p}:1.0"`)
    .join(' ') +
  ' xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"' +
  ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"';

const contentXml = (body: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${NS}><office:body>` +
  `<office:text>${body}</office:text></office:body></office:document-content>`;

const makeOdt = (body: string, extra: Record<string, string> = {}): Uint8Array =>
  zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8(contentXml(body)),
    ...Object.fromEntries(Object.entries(extra).map(([name, xml]) => [name, strToU8(xml)])),
  });

const textOf = (body: string): string => readOdt(makeOdt(body)).text;
const p = (s: string): string => `<text:p text:style-name="P1">${s}</text:p>`;
const cell = (s: string): string => `<table:table-cell>${s}</table:table-cell>`;
const row = (...cells: string[]): string =>
  `<table:table table:name="T"><table:table-column/><table:table-row>${cells.join('')}</table:table-row></table:table>`;
const EMPTY = '<text:p text:style-name="P1"/>';
const note = (s: string, n = 1): string =>
  `<text:note text:id="ftn${n}" text:note-class="footnote"><text:note-citation>${n}</text:note-citation>` +
  `<text:note-body>${p(s)}</text:note-body></text:note>`;

const messageOf = (buf: Uint8Array): string => {
  try {
    readOdt(buf);
  } catch (err) {
    expect(err).toBeInstanceOf(FileReadError);
    return (err as Error).message;
  }
  throw new Error('plik się wczytał');
};

test('pismo.odt i pismo.docx: ten sam tekst i te same znaczniki', () => {
  const read = (name: string): Uint8Array =>
    new Uint8Array(readFileSync(new URL(`./fixtures/urzad/${name}`, import.meta.url)));
  const odt = readOdt(read('pismo.odt'));
  const fromOdt = redactPII(odt.text);
  const fromDocx = redactPII(extractDocxText(read('pismo.docx')));
  expect(fromOdt.redacted).toBe(fromDocx.redacted);
  expect(fromOdt.found).toEqual(fromDocx.found);
  expect(fromOdt.redacted).toContain('[PESEL]');
  expect(odtNote(odt.inventory)).toBe('');
});

test('akapity, nagłówki i listy: każdy w swoim wierszu, bez automatycznych numerów', () => {
  expect(
    textOf(
      `<text:h text:outline-level="1"><text:number>1.</text:number>Decyzja</text:h>${p('Wójt <text:span>Gm</text:span>iny')}` +
        `<text:list><text:list-header>${p('Strony:')}</text:list-header><text:list-item>${p('Jan')}` +
        `<text:list><text:list-item>${p('Anna')}</text:list-item></text:list></text:list-item></text:list>` +
        `<text:section text:name="S">${p('Koniec')}</text:section>`,
    ),
  ).toBe('Decyzja\nWójt Gminy\nStrony:\nJan\nAnna\nKoniec');
});

test('tabulator, wielokrotne spacje i łamanie wiersza', () => {
  expect(textOf(p('a<text:tab/>b<text:s text:c="3"/>c<text:s/>d<text:line-break/>e'))).toBe(
    'a\tb   c d\ne',
  );
  const out = redactPII(textOf(p('Jan<text:line-break/>Kowalski, PESEL<text:tab/>44051401359')));
  expect(out.redacted).not.toMatch(/Jan|Kowalski|44051401359/);
});

test('odstępy z zapisu XML: ciąg to jedna spacja, na brzegach akapitu nic', () => {
  expect(textOf(p('\n   Jan \n\t <text:span> Kowalski </text:span>\n '))).toBe('Jan Kowalski');
  expect(textOf(p('a <text:s text:c="2"/>b'))).toBe('a   b');
});

test('encje, CDATA, komentarz XML i „>” w atrybucie', () => {
  expect(textOf(p('A &amp; B &lt;x&gt; &#65;<!-- <text:p>nie</text:p> --><![CDATA[ <C> ]]>'))).toBe(
    'A & B <x> A <C>',
  );
  expect(textOf('<text:p text:style-name="a>b">Jan</text:p>')).toBe('Jan');
});

test('pusta komórka tabeli nie rozdziela imienia i nazwiska', () => {
  const covered = '<table:covered-table-cell/>';
  for (const empty of [cell(EMPTY), cell(EMPTY + EMPTY), cell(p(' ')), cell(''), covered]) {
    const text = textOf(row(cell(p('Jan')), empty, cell(p('Kowalski'))));
    expect(text).toBe('Jan\nKowalski');
    expect(redactPII(text).redacted).not.toMatch(/Jan|Kowalski/);
  }
});

test('pusta komórka i pusty akapit między liczbami zostawiają pusty wiersz', () => {
  const text = textOf(row(cell(p('340 000')), cell(EMPTY), cell(p('340 000'))));
  expect(text).toBe('340 000\n\n340 000');
  expect(redactPII(text).redacted).toBe(text);
  expect(textOf(p('340 000') + EMPTY + EMPTY + p('340 000'))).toBe('340 000\n\n340 000');
  expect(textOf(p('Jan') + EMPTY + p('Kowalski'))).toBe('Jan\nKowalski');
});

test('tabela w komórce: komórka z tekstem w środku nie jest pusta', () => {
  expect(textOf(row(cell(p('1') + row(cell(p('2')), cell(EMPTY))), cell(p('3'))))).toBe(
    '1\n2\n\n3',
  );
});

test('przypis: na końcu tekstu, nie skleja się i nie rozdziela wyrazów', () => {
  const { text, inventory } = readOdt(
    makeOdt(
      p(`Jan${note('Pełnomocnik: Anna Nowak.')} Kowalski, PESEL 44051401359${note('Z akt.', 2)}.`) +
        p('Koniec'),
    ),
  );
  expect(text).toBe(
    'Jan Kowalski, PESEL 44051401359.\nKoniec\n\nPełnomocnik: Anna Nowak.\n\nZ akt.',
  );
  expect(redactPII(text).redacted).not.toMatch(/Jan|Kowalski|44051401359|Nowak/);
  expect(odtNote(inventory)).toBe('Przypisy (2) są na końcu tekstu, bez numerów.');
  // odsyłacz jako jedyna granica między wyrazami
  expect(textOf(p(`Jan${note('x')}Kowalski`))).toBe('Jan Kowalski\n\nx');
  expect(textOf(p(`Nowak${note('x')}-Kowalska`))).toBe('Nowak-Kowalska\n\nx');
  // przypis w tabeli nie wchodzi między komórki, a w pustej komórce nie robi z niej pełnej
  expect(textOf(row(cell(p(`Jan${note('x')}`)), cell(p(note('y', 2))), cell(p('Kowalski'))))).toBe(
    'Jan\nKowalski\n\nx\n\ny',
  );
});

test('tekst usunięty w śledzonych zmianach znika, wstawiony zostaje', () => {
  const { text, inventory } = readOdt(
    makeOdt(
      '<text:tracked-changes><text:changed-region text:id="c1"><text:deletion><office:change-info>' +
        `<dc:creator>Anna Nowak</dc:creator></office:change-info>${p('Tomasz Wierzbicki')}</text:deletion></text:changed-region>` +
        '<text:changed-region text:id="c2"><text:insertion><office:change-info/></text:insertion></text:changed-region></text:tracked-changes>' +
        p(
          'Jan <text:change text:change-id="c1"/>Kow<text:change-start text:change-id="c2"/>alski<text:change-end text:change-id="c2"/>',
        ),
    ),
  );
  expect(text).toBe('Jan Kowalski');
  expect(inventory.deletions).toBe(1);
});

test('pole tekstowe w osobnym wierszu, komentarz i opis obrazu poza tekstem', () => {
  const { text, inventory } = readOdt(
    makeOdt(
      p(
        `Kowal<draw:frame text:anchor-type="char"><draw:text-box>${p('Anna Nowak')}</draw:text-box></draw:frame>ski` +
          `<office:annotation><dc:creator>AN</dc:creator>${p('Sprawdzić')}</office:annotation>` +
          '<draw:frame text:anchor-type="as-char"><draw:image/><draw:image/><svg:desc>Podpis</svg:desc></draw:frame>obok',
      ) + p('<draw:frame><draw:object/><draw:image/></draw:frame><draw:control/>'),
    ),
  );
  expect(text).toBe('Anna Nowak\nKowalski obok');
  expect(inventory).toMatchObject({ comments: 1, images: 1, objects: 1, controls: 1 });
});

test('elementy rozszerzeń LibreOffice i pola w akapicie zostają w tekście', () => {
  expect(
    textOf(
      p(
        '<loext:content-control><text:span>Jan</text:span></loext:content-control> ' +
          '<text:a><text:user-field-get>Kowalski</text:user-field-get></text:a><text:soft-page-break/>',
      ),
    ),
  ).toBe('Jan Kowalski');
});

test('inny prefiks i przestrzeń domyślna dają ten sam tekst', () => {
  const xml =
    '<o:document-content xmlns:o="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
    'xmlns="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><o:body><o:text>' +
    '<p>Jan<tab></tab>Kowalski</p></o:text></o:body></o:document-content>';
  expect(readOdt(zipSync({ 'content.xml': strToU8(xml) })).text).toBe('Jan\tKowalski');
});

const stylesXml = `<office:document-styles ${NS}><office:master-styles><style:master-page>
  <style:header><text:p>Wójt Gminy <draw:frame><draw:image/></draw:frame></text:p></style:header>
  <style:header-first><text:p/></style:header-first>
  <style:footer><text:p>Sprawę prowadzi: Anna Nowak</text:p></style:footer>
  </style:master-page></office:master-styles></office:document-styles>`;
const metaXml = `<office:document-meta ${NS}><office:meta><meta:generator>LibreOffice</meta:generator>
  <dc:title>Sprawa Jana Kowalskiego</dc:title><dc:subject/><meta:user-defined meta:name="Info 1"/>
  </office:meta></office:document-meta>`;

test('komunikat wylicza to, czego nie sprawdzono, bez treści', () => {
  const { text, inventory } = readOdt(
    makeOdt(p('Treść'), { 'styles.xml': stylesXml, 'meta.xml': metaXml }),
  );
  expect(text).toBe('Treść');
  expect(odtNote(inventory)).toBe(
    'Wczytano treść główną dokumentu. Parawan nie sprawdził: nagłówków i stopek (2), obrazów (1), ' +
      'właściwości dokumentu (1). Przejrzyj oryginał przed publikacją albo publikuj nowy dokument zapisany z wyniku.',
  );
});

test('uszkodzony styles.xml: treść się wczytuje, a komunikat mówi o niepełnym spisie', () => {
  const { text, inventory } = readOdt(makeOdt(p('Treść'), { 'styles.xml': '<office:x' }));
  expect(text).toBe('Treść');
  expect(odtNote(inventory)).toMatch(/nie wiadomo, czy ma też nagłówki, stopki/);
});

test('ODT bez tekstu: przy obrazie albo stopce wyjaśnienie, przy pustym pliku null', () => {
  const scan = readOdt(makeOdt(p('<draw:frame><draw:image/></draw:frame>')));
  expect(scan.text).toBe('');
  expect(odtEmptyError(scan.inventory)).toMatch(/nie sprawdził: obrazów \(1\).*OCR/);
  expect(odtEmptyError(readOdt(makeOdt(EMPTY)).inventory)).toBeNull();
});

test('plik z hasłem: osobny komunikat, także przy szyfrowaniu całego pakietu', () => {
  const manifest = (data: string): string =>
    '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
    `<manifest:file-entry manifest:full-path="content.xml" manifest:size="10">${data}</manifest:file-entry></manifest:manifest>`;
  const noise = Uint8Array.from([0x9d, 0x01, 0xfe, 0x33, 0x80]);
  const locked = zipSync({
    'META-INF/manifest.xml': strToU8(
      manifest('<manifest:encryption-data manifest:checksum="x"></manifest:encryption-data>'),
    ),
    'content.xml': noise,
  });
  expect(messageOf(locked)).toBe(LOCKED_ODT);
  expect(messageOf(zipSync({ 'encrypted-package': noise }))).toBe(LOCKED_ODT);
  expect(readOdt(makeOdt(p('Jan'), { 'META-INF/manifest.xml': manifest('') })).text).toBe('Jan');
});

test('plik uszkodzony: komunikat po polsku, a nie część tekstu po cichu', () => {
  const good = makeOdt(p('Jan Kowalski'));
  expect(messageOf(strToU8('to nie jest archiwum'))).toBe(BROKEN_ODT);
  expect(messageOf(good.subarray(0, Math.floor(good.length / 2)))).toBe(BROKEN_ODT);
  const xml = contentXml(p('Jan') + p('Kowalski'));
  for (const bad of [
    '',
    'tekst',
    xml.slice(0, -40),
    xml.slice(0, xml.indexOf('Kowalski') + 3),
    xml.replace('</text:p>', '</text:h>'),
    xml.replace('<text:p ', '<text:p x="'),
    xml.replace('Jan', '<!-- Jan'),
  ]) {
    expect(messageOf(zipSync({ 'content.xml': strToU8(bad) }))).toBe(BROKEN_ODT);
  }
});

test('inny plik pod nazwą .odt: arkusz i ZIP bez content.xml', () => {
  const sheet = contentXml('').replaceAll('office:text>', 'office:spreadsheet>');
  expect(messageOf(zipSync({ 'content.xml': strToU8(sheet) }))).toBe(NOT_ODT);
  expect(messageOf(zipSync({ 'word/document.xml': strToU8('<x/>') }))).toBe(NOT_ODT);
});

test('zbyt duży content.xml i licznik text:s jak z bomby: odrzucone', () => {
  const big = zipSync({ 'content.xml': new Uint8Array(MAX_XML_BYTES + 1) }, { level: 1 });
  expect(messageOf(big)).toBe(ZIP_TOO_BIG);
  expect(messageOf(makeOdt(p('a<text:s text:c="999999999"/>b')))).toBe(ZIP_TOO_BIG);
});

test(
  'spreparowany XML nie zamraża karty: tysiące zagnieżdżeń, przypisów i pustych komórek',
  () => {
    const n = 20_000;
    const files = [
      makeOdt(`${'<text:section>'.repeat(n)}${'</text:section>'.repeat(n)}`),
      makeOdt(p(note('x').repeat(n))),
      makeOdt(row(cell(EMPTY).repeat(n))),
      makeOdt(
        p(
          `a${'<draw:frame><draw:text-box>'.repeat(n)}${'</draw:text-box></draw:frame>'.repeat(n)}`,
        ),
      ),
    ];
    for (const f of files) expect(fastestMs(() => readOdt(f), 1000)).toBeLessThan(1000);
  },
  LIMIT_TESTU_CZASU,
);
