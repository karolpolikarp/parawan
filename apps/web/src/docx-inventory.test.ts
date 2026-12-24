import { readFileSync } from 'node:fs';
import { redactPII } from 'anonimizator';
import { strToU8, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { fastestMs, LIMIT_TESTU_CZASU } from '../../../packages/core/src/pomiar-czasu';
import { extractDocxText, MAX_XML_BYTES } from './docx';
import {
  type DocxInventory,
  docxEmptyBodyError,
  docxInventoryNote,
  inventoryDocx,
  readDocx,
} from './docx-inventory';
import { FileReadError } from './files';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const ns = (p = 'w', uri = W): string => `xmlns:${p}="${uri}"`;

const doc = (body: string): Uint8Array =>
  strToU8(`<?xml version="1.0"?><w:document ${ns()}><w:body>${body}</w:body></w:document>`);
const part = (root: string, body: string, p = 'w'): Uint8Array =>
  strToU8(`<?xml version="1.0"?><${p}:${root} ${ns(p)}>${body}</${p}:${root}>`);
const para = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

const ZERO: DocxInventory = {
  appendix: '',
  headersFooters: 0,
  notes: 0,
  unread: [],
  comments: 0,
  diagrams: 0,
  images: 0,
  embeddings: 0,
  altChunks: 0,
  hidden: 0,
  insertions: 0,
  deletions: 0,
  properties: 0,
};

/** Fikcyjne pismo z częściami, które Parawan dopisuje, i z tymi, których nie czyta (dane zmyślone). */
function fullDocx(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': doc(
      para('Decyzja w sprawie Tomasza Wierzbickiego.') +
        '<w:p><w:r><w:t xml:space="preserve">Jawne </w:t></w:r>' +
        '<w:r><w:rPr><w:b/><w:vanish/></w:rPr><w:t>ukryta notatka</w:t></w:r></w:p>' +
        '<w:p><w:del w:id="1" w:author="Referent"><w:r><w:delText>PESEL 85071412358</w:delText></w:r></w:del>' +
        '<w:ins w:id="2" w:author="Referent"><w:r><w:t>numer w aktach</w:t></w:r></w:ins></w:p>',
    ),
    'word/header1.xml': part('hdr', para('Urząd Gminy Brzozowa Wola')),
    'word/footer1.xml': part('ftr', para('Sprawę prowadzi: Anna Nowak, tel. 600 700 800')),
    'word/footnotes.xml': part(
      'footnotes',
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
        '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
        `<w:footnote w:id="1">${para('Wniosek z 3 marca.')}</w:footnote>` +
        `<w:footnote w:id="2">${para('Pismo Tomasza Wierzbickiego.')}</w:footnote>`,
    ),
    'word/comments.xml': part(
      'comments',
      `<w:comment w:id="0" w:author="Jan Kowalski" w:initials="JK">${para('Sprawdzić adres.')}</w:comment>`,
    ),
    'word/media/image1.png': new Uint8Array(64),
  });
}

test('pełny fikcyjny DOCX: dokładne liczby, separator przypisu nie liczony', () => {
  expect(inventoryDocx(fullDocx())).toEqual({
    appendix:
      'Nagłówki i stopki\nUrząd Gminy Brzozowa Wola\n\nSprawę prowadzi: Anna Nowak, tel. 600 700 800\n\n' +
      'Przypisy\nWniosek z 3 marca.\n\nPismo Tomasza Wierzbickiego.',
    headersFooters: 2,
    notes: 2,
    unread: [],
    comments: 1,
    diagrams: 0,
    images: 1,
    embeddings: 0,
    altChunks: 0,
    hidden: 1,
    insertions: 1,
    deletions: 1,
    properties: 0,
  });
});

test('ten sam plik: ukryty tekst jest w polu źródła, usunięty w śledzonej zmianie nie', () => {
  const text = extractDocxText(fullDocx());
  expect(text).toContain('ukryta notatka');
  expect(text).toContain('numer w aktach');
  expect(text).not.toContain('85071412358');
  // extractDocxText czyta samą treść główną, pozostałe części dopisuje readDocx
  expect(text).not.toMatch(/Brzozowa|Nowak|marca|adres/);
});

test('zwykły dokument bez dodatków: same zera i brak komunikatu', () => {
  const zip = zipSync({ 'word/document.xml': doc(para('Treść pisma.')) });
  expect(inventoryDocx(zip)).toEqual(ZERO);
  expect(docxInventoryNote(inventoryDocx(zip))).toBe('');
});

test('nagłówek i stopka bez tekstu (sam akapit, samo pole numeru strony) się nie liczą', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/header1.xml': part('hdr', '<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr></w:p>'),
    'word/footer1.xml': part(
      'ftr',
      '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>',
    ),
    'word/footer2.xml': part('ftr', para('   ')),
    // inny prefiks: ten nagłówek ma tekst i jako jedyny się liczy
    'word/header2.xml': part(
      'hdr',
      '<ns0:p><ns0:r><ns0:t>Znak sprawy RG.6733.1.2026</ns0:t></ns0:r></ns0:p>',
      'ns0',
    ),
  });
  expect(inventoryDocx(zip).headersFooters).toBe(1);
});

test('przypisy końcowe liczą się razem z dolnymi; pusty przypis i separatory nie', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/footnotes.xml': part(
      'footnotes',
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:t>—</w:t></w:r></w:p></w:footnote>' +
        `<w:footnote w:id="1">${para('Przypis.')}</w:footnote><w:footnote w:id="2"><w:p/></w:footnote>`,
    ),
    'word/endnotes.xml': part(
      'endnotes',
      '<w:endnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:endnote>' +
        `<w:endnote w:id="1">${para('Pierwszy.')}</w:endnote><w:endnote w:id="2">${para('Drugi.')}</w:endnote>`,
    ),
  });
  expect(inventoryDocx(zip).notes).toBe(3);
});

test('ukryty tekst: sąsiednie runy to jeden fragment, w:val="0" nie ukrywa, ukryty znak akapitu się nie liczy', () => {
  const hidden = (t: string, attrs = ''): string =>
    `<w:r><w:rPr><w:vanish${attrs}/></w:rPr><w:t>${t}</w:t></w:r>`;
  const zip = zipSync({
    'word/document.xml': doc(
      `<w:p><w:pPr><w:rPr><w:vanish/></w:rPr></w:pPr><w:r><w:t>widoczny</w:t></w:r>${hidden('A')}${hidden('B')}</w:p>` +
        `<w:p>${hidden('C', ' w:val="0"')}${hidden('D', ' w:val="false"')}<w:r><w:t>widoczny</w:t></w:r></w:p>` +
        `<w:p>${hidden('E')}<w:r><w:rPr><w:vanish/></w:rPr><w:tab/></w:r>${hidden('F')}</w:p>`,
    ),
  });
  // A+B, potem E (z tabulatorem) i F razem: dwa fragmenty
  expect(inventoryDocx(zip).hidden).toBe(2);
});

/** Część word/styles.xml z podanymi stylami i domyślnymi właściwościami (dane zmyślone). */
const stylesXml = (body: string, p = 'w'): Uint8Array => part('styles', body, p);
const style = (type: string, id: string, inner = '', attrs = ''): string =>
  `<w:style w:type="${type}" w:styleId="${id}"${attrs}><w:name w:val="${id}"/>${inner}</w:style>`;
const VANISH = '<w:rPr><w:vanish/></w:rPr>';

test('ukryty stylem: styl znaku (w:rStyle) i akapitu (w:pStyle) z w:vanish, tekst jest w polu źródła', () => {
  const zip = zipSync({
    'word/document.xml': doc(
      para('Decyzja w sprawie Tomasza Wierzbickiego.') +
        '<w:p><w:r><w:t xml:space="preserve">Jawne </w:t></w:r>' +
        '<w:r><w:rPr><w:rStyle w:val="NotatkaZnak"/></w:rPr><w:t>dzwonił z numeru 600 700 800</w:t></w:r></w:p>' +
        para('Uzasadnienie.') +
        '<w:p><w:pPr><w:pStyle w:val="NotatkaWewnetrzna"/></w:pPr>' +
        '<w:r><w:t>Wnioskodawca: Bronisław Stylowski, PESEL 02270803628</w:t></w:r></w:p>' +
        para('Pouczenie.'),
    ),
    // ZIP z częścią stylów za treścią główną: kolejność wpisów nie ma znaczenia
    'word/styles.xml': stylesXml(
      style('paragraph', 'Normalny', '', ' w:default="1"') +
        style('character', 'NotatkaZnak', VANISH) +
        style('paragraph', 'NotatkaWewnetrzna', `<w:basedOn w:val="Normalny"/>${VANISH}`),
    ),
  });
  expect(inventoryDocx(zip).hidden).toBe(2);
  // extractDocxText nie patrzy na formatowanie: ukryte stylem zdania są w polu jak każde inne,
  // więc zdanie komunikatu „W polu źródła i w wyniku widać go jak zwykły tekst” jest prawdziwe
  const text = extractDocxText(zip);
  expect(text).toContain('dzwonił z numeru 600 700 800');
  expect(text).toContain('Bronisław Stylowski, PESEL 02270803628');
  expect(docxInventoryNote(inventoryDocx(zip))).toContain(
    'Dokument ma ukryty tekst (2 fragmenty). W polu źródła i w wyniku widać go jak zwykły tekst.',
  );
});

test('ukryty stylem: dziedziczenie w:basedOn, w:val="0" w stylu i w runie, styl domyślny, pętla stylów', () => {
  const run = (t: string, rPr = ''): string =>
    `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t>${t}</w:t></w:r>`;
  // akapit ze stylem i po nim zwykły akapit, więc każdy ukryty akapit to osobny fragment
  const p = (style: string, runs: string): string =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${runs}</w:p>${para('jawne')}`;
  const styles = stylesXml(
    style('paragraph', 'Baza', VANISH) +
      style('paragraph', 'Pochodny', '<w:basedOn w:val="Baza"/>') + // dziedziczy ukrycie
      style(
        'paragraph',
        'Odkryty',
        '<w:basedOn w:val="Baza"/><w:rPr><w:vanish w:val="0"/></w:rPr>',
      ) +
      style('character', 'PetlaA', '<w:basedOn w:val="PetlaB"/>') +
      style('character', 'PetlaB', '<w:basedOn w:val="PetlaA"/>') +
      style('table', 'TabelaUkryta', VANISH),
  );
  const count = (body: string, s = styles): number =>
    inventoryDocx(zipSync({ 'word/document.xml': doc(body), 'word/styles.xml': s })).hidden;
  expect(count(p('Pochodny', run('A')))).toBe(1);
  expect(count(p('Odkryty', run('B')))).toBe(0);
  // jawne w:val="0" w runie odkrywa tekst mimo ukrywającego stylu
  expect(count(p('Pochodny', run('C', '<w:vanish w:val="0"/>')))).toBe(0);
  // pętla w:basedOn nie zawiesza spisu; nieznany styl i styl tabeli nie ukrywają
  expect(count(p('', run('D', '<w:rStyle w:val="PetlaA"/>')))).toBe(0);
  expect(count(p('Nieznany', run('E')) + p('TabelaUkryta', run('F')))).toBe(0);
  // styl domyślny akapitu z ukryciem: ukryty jest akapit bez w:pStyle
  const normalHidden = stylesXml(style('paragraph', 'Normalny', VANISH, ' w:default="1"'));
  expect(count(p('', run('G')), normalHidden)).toBe(1);
  // domyślne właściwości dokumentu z ukryciem: cały tekst poza jawnym w:val="0"
  const docDefaults = stylesXml(
    `<w:docDefaults><w:rPrDefault>${VANISH}</w:rPrDefault></w:docDefaults>`,
  );
  expect(count(para('H') + run('I', '<w:vanish w:val="0"/>') + para('J'), docDefaults)).toBe(2);
});

test(
  'ukryty tekst: uszkodzony dokument z dziesiątkami tysięcy niedomkniętych znaczników bez kosztu kwadratowego',
  () => {
    const n = 40_000;
    const body =
      '<w:p><w:pPr><w:pStyle w:val="Ukryty"/></w:pPr><w:r><w:t>x</w:t>'.repeat(n) +
      '</w:rPr></w:pPr>'.repeat(n) + // zamknięcia bez otwarcia
      '</w:r>'.repeat(n) +
      '<w:r><w:rPr><w:vanish/>'.repeat(n);
    const zip = zipSync({
      'word/document.xml': doc(body),
      'word/styles.xml': stylesXml(style('paragraph', 'Ukryty', VANISH)),
    });
    expect(inventoryDocx(zip).hidden).toBe(1);
    expect(fastestMs(() => inventoryDocx(zip), 1500)).toBeLessThan(1500);
  },
  LIMIT_TESTU_CZASU,
);

test('ukryty stylem: dawne formatowanie w śledzonej zmianie i znak akapitu się nie liczą, inny prefiks tak', () => {
  const styles = stylesXml(
    style('character', 'Ukryty', VANISH) + style('paragraph', 'UkrytyAkapit', VANISH),
  );
  const count = (body: string, s = styles): number =>
    inventoryDocx(zipSync({ 'word/document.xml': doc(body), 'word/styles.xml': s })).hidden;
  // w:rPrChange i w:pPrChange trzymają formatowanie sprzed zmiany, w:pPr/w:rPr znak końca akapitu
  expect(
    count(
      '<w:p><w:pPr><w:pPrChange w:id="1"><w:pPr><w:pStyle w:val="UkrytyAkapit"/></w:pPr></w:pPrChange>' +
        '<w:rPr><w:rStyle w:val="Ukryty"/></w:rPr></w:pPr>' +
        '<w:r><w:rPr><w:b/><w:rPrChange w:id="2"><w:rPr><w:rStyle w:val="Ukryty"/><w:vanish/></w:rPr>' +
        '</w:rPrChange></w:rPr><w:t>widoczny</w:t></w:r></w:p>',
    ),
  ).toBe(0);
  // ukryty stylem i ukryty wprost obok siebie to jeden fragment
  expect(
    count(
      '<w:p><w:r><w:rPr><w:rStyle w:val="Ukryty"/></w:rPr><w:t>A</w:t></w:r>' +
        '<w:r><w:rPr><w:vanish/></w:rPr><w:t>B</w:t></w:r></w:p>',
    ),
  ).toBe(1);
  // styles.xml z innym prefiksem niż treść główna
  const ns0 = strToU8(
    `<ns0:styles ${ns('ns0')}><ns0:style ns0:type="character" ns0:styleId="Ukryty">` +
      '<ns0:rPr><ns0:vanish/></ns0:rPr></ns0:style></ns0:styles>',
  );
  expect(
    count('<w:p><w:r><w:rPr><w:rStyle w:val="Ukryty"/></w:rPr><w:t>A</w:t></w:r></w:p>', ns0),
  ).toBe(1);
});

test('śledzone zmiany: liczą się wstawienia i usunięcia z treścią, nie znaczniki zmian akapitu', () => {
  const zip = zipSync({
    'word/document.xml': doc(
      '<w:p><w:pPr><w:rPr><w:ins w:id="1" w:author="A"/><w:del w:id="2" w:author="A"/></w:rPr></w:pPr>' +
        '<w:ins w:id="3" w:author="A"><w:r><w:t>nowe</w:t></w:r></w:ins>' +
        '<w:del w:id="4" w:author="A"><w:r><w:delText>stare</w:delText></w:r></w:del>' +
        '<w:del w:id="5" w:author="B"><w:r><w:delText>inne</w:delText></w:r></w:del></w:p>' +
        '<w:tbl><w:tblPr><w:tblBorders><w:insideH w:val="single"/></w:tblBorders></w:tblPr></w:tbl>',
    ),
  });
  const inv = inventoryDocx(zip);
  expect(inv.insertions).toBe(1);
  expect(inv.deletions).toBe(2);
});

test('obrazy i obiekty osadzone liczone po plikach, bez katalogów', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/media/': new Uint8Array(0),
    'word/media/image1.png': new Uint8Array(8),
    'word/media/image2.emf': new Uint8Array(8),
    'word/embeddings/Microsoft_Excel_Worksheet.xlsx': new Uint8Array(8),
    'media/obce.png': new Uint8Array(8),
  });
  const inv = inventoryDocx(zip);
  expect(inv.images).toBe(2);
  expect(inv.embeddings).toBe(1);
});

test('inny prefiks i ścisły Open XML w częściach dodatkowych', () => {
  const strict = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/comments.xml': strToU8(
      `<ns0:comments xmlns:ns0="${strict}"><ns0:comment ns0:id="0"><ns0:p><ns0:r><ns0:t>Uwaga</ns0:t></ns0:r></ns0:p></ns0:comment>` +
        `<ns0:comment ns0:id="1"><ns0:p><ns0:r><ns0:t>Druga</ns0:t></ns0:r></ns0:p></ns0:comment></ns0:comments>`,
    ),
    'word/footnotes.xml': strToU8(
      `<x:footnotes xmlns:x="${W}"><x:footnote x:id="1"><x:p><x:r><x:t>Przypis</x:t></x:r></x:p></x:footnote></x:footnotes>`,
    ),
  });
  const inv = inventoryDocx(zip);
  expect(inv.comments).toBe(2);
  expect(inv.notes).toBe(1);
});

test('element główny w przestrzeni domyślnej, treść pod w:: ukryty tekst i śledzone zmiany liczone', () => {
  const xml =
    `<?xml version="1.0"?><document xmlns="${W}" ${ns()}><w:body>` +
    '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>ukryte</w:t></w:r><w:r><w:t>jawne</w:t></w:r></w:p>' +
    '<p><r><rPr><vanish/></rPr><t>też ukryte</t></r></p>' +
    '<w:p><w:del w:id="1"><w:r><w:delText>usunięte</w:delText></w:r></w:del></w:p></w:body></document>';
  const inv = inventoryDocx(zipSync({ 'word/document.xml': strToU8(xml) }));
  expect(inv.hidden).toBe(2);
  expect(inv.deletions).toBe(1);
});

/** Pismo w stylu html-docx-js: w document.xml akapit i odsyłacz do fragmentu w osobnym pliku. */
function altChunkDocx(body: string): Uint8Array {
  return zipSync({
    'word/document.xml': doc(body),
    'word/_rels/document.xml.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="htmlChunk" Target="/word/afchunk.mht" ' +
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk"/></Relationships>',
    ),
    'word/afchunk.mht': strToU8('<p>Wnioskodawca: Bronisław Altchunkowski, PESEL 02270803628</p>'),
  });
}

test('fragmenty wstawione z innych plików (w:altChunk): liczone i wymienione w komunikacie', () => {
  const buf = altChunkDocx(
    `${para('Decyzja nr 12/2026 w sprawie zasiłku celowego.')}<w:altChunk r:id="htmlChunk"/>` +
      '<w:altChunk r:id="drugi"><w:altChunkPr><w:matchSrc/></w:altChunkPr></w:altChunk>',
  );
  // Word pokazuje treść fragmentu, a do pola trafia tylko akapit z document.xml
  expect(extractDocxText(buf)).toBe('Decyzja nr 12/2026 w sprawie zasiłku celowego.');
  const inv = inventoryDocx(buf);
  expect(inv).toEqual({ ...ZERO, altChunks: 2 });
  expect(docxInventoryNote(inv)).toBe(
    'Wczytano treść główną dokumentu. Parawan nie czyta: fragmentów wstawionych z innych plików (2). ' +
      'Przejrzyj je przed publikacją albo publikuj nowy dokument zapisany z wyniku. Wstawione ' +
      'fragmenty wyglądają w Wordzie jak zwykły tekst. Gdy zapiszesz tam dokument ponownie, Parawan je przeczyta.',
  );
  // <w:altChunkPr> nie jest osobnym fragmentem
  expect(inventoryDocx(altChunkDocx('<w:altChunkPr/>')).altChunks).toBe(0);
});

test('sam fragment wstawiony z innego pliku: błąd mówi o nim zamiast „Plik jest pusty”', () => {
  const buf = altChunkDocx('<w:altChunk r:id="htmlChunk"/>');
  expect(extractDocxText(buf)).toBe('');
  expect(docxEmptyBodyError(inventoryDocx(buf))).toBe(
    'W treści głównej dokumentu nie ma tekstu. Plik nie jest jednak pusty, Parawan nie czyta w nim: ' +
      'fragmentów wstawionych z innych plików (1). Przejrzyj je w Wordzie przed publikacją. Wstawione ' +
      'fragmenty wyglądają w Wordzie jak zwykły tekst. Gdy zapiszesz tam dokument ponownie, Parawan je przeczyta.',
  );
});

test(
  'limit: części dodatkowe mają razem ten sam limit co document.xml (bomba w wielu nagłówkach)',
  () => {
    // 40 nagłówków po 2 MB spacji: każdy osobno w limicie, razem ponad 50 MB
    const big = (i: number): Uint8Array =>
      part('hdr', `<w:p><w:r><w:t>${' '.repeat(2 * 1024 * 1024)}x${i}</w:t></w:r></w:p>`);
    const files: Record<string, Uint8Array> = { 'word/document.xml': doc(para('Treść.')) };
    for (let i = 1; i <= 40; i++) files[`word/header${i}.xml`] = big(i);
    const zip = zipSync(files);
    const ms = fastestMs(() => {
      const inv = inventoryDocx(zip);
      // wczytane tyle nagłówków, ile mieści wspólny limit, a o reszcie mówi komunikat
      expect(inv.headersFooters).toBe(24);
      expect(inv.unread).toEqual(['nagłówków i stopek']);
    }, 3000);
    expect(ms).toBeLessThan(3000);
    // treść główna i tak się wczytuje
    expect(readDocx(zip).text.startsWith('Treść.\n\nNagłówki i stopki\nx1\n\nx2\n\n')).toBe(true);
    expect(readDocx(zip).note).toContain(
      'Nie udało się odczytać w całości: nagłówków i stopek. Ta część pliku jest uszkodzona albo zbyt duża.',
    );
  },
  LIMIT_TESTU_CZASU,
);

const DGM = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';

test('SmartArt: diagram z tekstem liczony po danych diagramu, pusty i sam rysunek nie', () => {
  const data = (text: string): Uint8Array =>
    strToU8(
      `<dgm:dataModel xmlns:dgm="${DGM}" xmlns:a="${A}"><dgm:ptLst><dgm:pt modelId="1"><dgm:t><a:bodyPr/>` +
        `<a:p><a:r><a:t>${text}</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>`,
    );
  const zip = zipSync({
    // w treści głównej stoi tylko odsyłacz do diagramu, bez zapasowego tekstu
    'word/document.xml': doc(
      para('Skład komisji przedstawia schemat:') +
        `<w:p><w:r><w:drawing><a:graphic xmlns:a="${A}"><a:graphicData uri="${DGM}">` +
        `<dgm:relIds xmlns:dgm="${DGM}"/></a:graphicData></a:graphic></w:drawing></w:r></w:p>`,
    ),
    'word/diagrams/data1.xml': data('Przewodniczący: Wincenty Smartowski'),
    'word/diagrams/data2.xml': data('  '),
    'word/diagrams/drawing1.xml': strToU8(
      `<dsp:drawing xmlns:a="${A}"><a:t>Przewodniczący: Wincenty Smartowski</a:t></dsp:drawing>`,
    ),
    'word/diagrams/layout1.xml': strToU8(
      `<dgm:layoutDef xmlns:dgm="${DGM}"><dgm:title val=""/></dgm:layoutDef>`,
    ),
  });
  expect(inventoryDocx(zip)).toEqual({ ...ZERO, diagrams: 1 });
  expect(extractDocxText(zip)).not.toContain('Smartowski');
  expect(docxInventoryNote(inventoryDocx(zip))).toBe(
    'Wczytano treść główną dokumentu. Parawan nie czyta: diagramów SmartArt (1). Przejrzyj je przed ' +
      'publikacją albo publikuj nowy dokument zapisany z wyniku.',
  );
});

const CP = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';
const DC = 'http://purl.org/dc/elements/1.1/';
const core = (fields: string): Uint8Array =>
  strToU8(
    `<cp:coreProperties xmlns:cp="${CP}" xmlns:dc="${DC}">${fields}<dc:creator>Anna Urzędnicza</dc:creator></cp:coreProperties>`,
  );
const custom = (props: [string, string][]): Uint8Array =>
  strToU8(
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      props
        .map(
          ([name, value], i) =>
            `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${name}">${value}</property>`,
        )
        .join('') +
      '</Properties>',
  );

test('właściwości dokumentu: tytuł, temat, słowa kluczowe, komentarze i niestandardowe z tekstem', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Decyzja w sprawie zasiłku.')),
    'docProps/core.xml': core(
      '<dc:title>Decyzja - Marianna Metadanowska</dc:title><dc:subject>PESEL 44051401359</dc:subject>' +
        '<cp:keywords>zasiłek</cp:keywords><dc:description>Sprawdzić u kierownika.</dc:description>',
    ),
    'docProps/custom.xml': custom([
      ['Strona', '<vt:lpwstr>Marianna Metadanowska</vt:lpwstr>'],
      ['Znak sprawy', '<vt:lpwstr>OPS.5311.12.2026</vt:lpwstr>'],
      // techniczne i puste się nie liczą
      ['ContentTypeId', '<vt:lpwstr>0x0101009A3B</vt:lpwstr>'],
      ['MSIP_Label_1234_Enabled', '<vt:lpwstr>true</vt:lpwstr>'],
      ['_dlc_DocIdItemGuid', '<vt:lpwstr>4f1c</vt:lpwstr>'],
      ['Pusta', '<vt:lpwstr></vt:lpwstr>'],
      ['Ostateczna', '<vt:bool>true</vt:bool>'],
    ]),
  });
  expect(inventoryDocx(zip)).toEqual({ ...ZERO, properties: 6 });
  expect(docxInventoryNote(inventoryDocx(zip))).toContain(
    'Parawan nie czyta: właściwości dokumentu (6).',
  );
});

test('właściwości dokumentu: puste pola Worda, sam autor i opis z python-docx nie dają komunikatu', () => {
  const word = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'docProps/core.xml': core(
      '<dc:title></dc:title><dc:subject/><cp:keywords>  </cp:keywords><dc:description></dc:description>',
    ),
  });
  expect(inventoryDocx(word)).toEqual(ZERO);
  const pythonDocx = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'docProps/core.xml': core(
      '<dc:title/><dc:description>generated by python-docx</dc:description>',
    ),
  });
  expect(inventoryDocx(pythonDocx)).toEqual(ZERO);
  expect(docxInventoryNote(inventoryDocx(pythonDocx))).toBe('');
});

/* ── Pusta treść główna ── */

test('pusta treść główna: błąd wylicza części pliku zamiast „Plik jest pusty”', () => {
  // skan pisma wklejony do Worda jako obraz, uwaga w komentarzu
  const scan = zipSync({
    'word/document.xml': doc('<w:p/><w:p><w:r><w:drawing/></w:r></w:p><w:p/>'),
    'word/comments.xml': part(
      'comments',
      `<w:comment w:id="0" w:author="A">${para('Sprawdzić.')}</w:comment>`,
    ),
    'word/media/image1.png': new Uint8Array(8),
  });
  expect(extractDocxText(scan)).toBe('');
  expect(docxEmptyBodyError(inventoryDocx(scan))).toBe(
    'W treści głównej dokumentu nie ma tekstu. Plik nie jest jednak pusty, Parawan nie czyta w nim: ' +
      'komentarzy (1), obrazów (1). Przejrzyj je w Wordzie przed publikacją. ' +
      'Jeśli to skan, wklej tekst ręcznie, bo rozpoznawanie tekstu ze skanów (OCR) nie jest obsługiwane.',
  );
  // sam komentarz, treść to same spacje: bez zdania o skanie
  const comment = zipSync({
    'word/document.xml': doc('<w:p><w:r><w:t xml:space="preserve">   </w:t></w:r></w:p>'),
    'word/comments.xml': part('comments', `<w:comment w:id="0">${para('Sprawdzić.')}</w:comment>`),
  });
  expect(readDocx(comment).text).toBe('');
  expect(readDocx(comment).emptyError).toBe(
    'W treści głównej dokumentu nie ma tekstu. Plik nie jest jednak pusty, Parawan nie czyta w nim: ' +
      'komentarzy (1). Przejrzyj je w Wordzie przed publikacją.',
  );
});

test('pusta treść główna: naprawdę pusty plik to null (zwykłe „Plik jest pusty”), nieudany spis to błąd', () => {
  const empty = zipSync({ 'word/document.xml': doc('<w:p/>') });
  expect(docxEmptyBodyError(inventoryDocx(empty))).toBeNull();
  expect(docxEmptyBodyError(null)).toBe(
    'W treści głównej dokumentu nie ma tekstu. Parawan nie sprawdził, czy plik ma nagłówki, stopki, ' +
      'przypisy albo komentarze, więc przejrzyj go w Wordzie przed publikacją.',
  );
  // ukryty tekst i wstawienia są w polu, więc przy pustej treści nie ma ich w spisie
  expect(docxEmptyBodyError({ ...ZERO, hidden: 1, insertions: 1 })).toBeNull();
});

test('uszkodzony plik: FileReadError, nie surowy wyjątek', () => {
  expect(() => inventoryDocx(strToU8('to nie zip'))).toThrow(FileReadError);
});

test('fikcyjne pisma z fixtures/urzad: spis bez wyjątku, liczby nieujemne', () => {
  for (const name of ['pismo.docx', 'decyzja.docx', 'protokol-kontroli.docx']) {
    const buf = new Uint8Array(readFileSync(new URL(`./fixtures/urzad/${name}`, import.meta.url)));
    const inv = inventoryDocx(buf);
    const { appendix, unread, ...counts } = inv;
    for (const n of Object.values(counts)) expect(n, name).toBeGreaterThanOrEqual(0);
    expect(unread, name).toEqual([]);
    expect(appendix !== '', name).toBe(inv.headersFooters + inv.notes > 0);
    // python-docx wpisuje sam opis „generated by python-docx”, to nie jest dana do przejrzenia
    expect(inv.properties, name).toBe(0);
    // pełny zestaw stylów z szablonu Worda (styles.xml z python-docx) nie daje ukrytego tekstu
    expect(inv.hidden, name).toBe(0);
  }
});

/* ── Komunikat po wczytaniu ── */

test('komunikat: przykład ze specyfikacji, tylko niezerowe pozycje', () => {
  expect(docxInventoryNote({ ...ZERO, headersFooters: 2, notes: 3, comments: 1, images: 4 })).toBe(
    'Wczytano treść główną dokumentu, a na końcu dopisano nagłówki i stopki (2) oraz przypisy (3). ' +
      'Parawan nie czyta: komentarzy (1), obrazów (4). Przejrzyj je przed publikacją albo publikuj ' +
      'nowy dokument zapisany z wyniku.',
  );
  // bez niewczytanych części: samo zdanie o tym, co dopisano
  expect(docxInventoryNote({ ...ZERO, notes: 1 })).toBe(
    'Wczytano treść główną dokumentu, a na końcu dopisano przypisy (1).',
  );
  expect(docxInventoryNote({ ...ZERO, embeddings: 1, deletions: 2 })).toContain(
    'Parawan nie czyta: obiektów osadzonych (1), fragmentów usuniętych w śledzonych zmianach (2).',
  );
});

test('komunikat: ukryty tekst w osobnym wierszu, z odmianą liczebnika', () => {
  const hidden = (n: number): string => docxInventoryNote({ ...ZERO, hidden: n });
  const said =
    'W polu źródła i w wyniku widać go jak zwykły tekst. Usuń go, jeśli nie ma trafić do publikacji.';
  expect(hidden(1)).toBe(`Dokument ma ukryty tekst (1 fragment). ${said}`);
  expect(hidden(2)).toBe(`Dokument ma ukryty tekst (2 fragmenty). ${said}`);
  // nie uspokaja: ukryte zdanie trafia do wyniku, a „został sprawdzony” brzmiało jak „jest w porządku”
  expect(hidden(1)).not.toMatch(/sprawdzon/);
  expect(hidden(5)).toContain('(5 fragmentów)');
  expect(hidden(22)).toContain('(22 fragmenty)');
  expect(docxInventoryNote({ ...ZERO, comments: 1, hidden: 2 })).toBe(
    'Wczytano treść główną dokumentu. Parawan nie czyta: komentarzy (1). Przejrzyj je przed ' +
      'publikacją albo publikuj nowy dokument zapisany z wyniku.\nDokument ma ukryty tekst ' +
      '(2 fragmenty). W polu źródła i w wyniku widać go jak zwykły tekst. Usuń go, jeśli nie ma ' +
      'trafić do publikacji.',
  );
});

test('komunikat: wstawienia ze śledzonych zmian są w polu, więc o nich nie mówi', () => {
  expect(docxInventoryNote({ ...ZERO, insertions: 3 })).toBe('');
});

test('komunikat: nieudany spis to też komunikat, nie cisza', () => {
  expect(docxInventoryNote(null)).toBe(
    'Wczytano treść główną dokumentu. Parawan nie sprawdził, czy plik ma też nagłówki, stopki, ' +
      'przypisy albo komentarze. Przejrzyj je przed publikacją albo publikuj nowy dokument ' +
      'zapisany z wyniku.',
  );
});

test('komunikat nie mówi, że reszta jest bezpieczna', () => {
  const all = docxInventoryNote({
    ...ZERO,
    headersFooters: 1,
    notes: 1,
    comments: 1,
    images: 1,
    altChunks: 1,
    hidden: 1,
  });
  expect(all).not.toMatch(/bezpieczn|czyst|w porządku|100%|w pełni|po prostu| — /);
  const empty = docxEmptyBodyError({ ...ZERO, images: 1, properties: 1, unread: ['przypisów'] });
  expect(empty).not.toMatch(/bezpieczn|czyst|w porządku|100%|w pełni|po prostu| — /);
});

/* ── Nagłówki, stopki i przypisy w polu źródła (readDocx) ── */

const footnotes = (...texts: string[]): Uint8Array =>
  part(
    'footnotes',
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:t>kreska</w:t></w:r></w:p></w:footnote>' +
      texts.map((t, i) => `<w:footnote w:id="${i + 1}">${para(t)}</w:footnote>`).join(''),
  );
const endnotes = (...texts: string[]): Uint8Array =>
  part(
    'endnotes',
    texts.map((t, i) => `<w:endnote w:id="${i + 1}">${para(t)}</w:endnote>`).join(''),
  );

test('nagłówek, stopka, przypis dolny i końcowy: stała kolejność za treścią, dane zakryte w wyniku', () => {
  // wpisy ZIP celowo w odwrotnej kolejności
  const zip = zipSync({
    'word/endnotes.xml': endnotes('Pełnomocnik: Bronisław Końcowski, PESEL 44051401359.'),
    'word/footnotes.xml': footnotes('Wniosek złożył Tomasz Wierzbicki, PESEL 85071412358.'),
    'word/footer1.xml': part('ftr', para('Wnioskodawca: Celestyn Stopkowski, PESEL 02270803628')),
    'word/header10.xml': part('hdr', para('Egzemplarz nr 2')),
    'word/header2.xml': part('hdr', para('Wójt Gminy Brzozowa Wola')),
    'word/document.xml': doc(para('Decyzja o przyznaniu zasiłku.')),
  });
  const { text, note, emptyError } = readDocx(zip);
  expect(text).toBe(
    [
      'Decyzja o przyznaniu zasiłku.',
      'Nagłówki i stopki\nWójt Gminy Brzozowa Wola',
      'Egzemplarz nr 2',
      'Wnioskodawca: Celestyn Stopkowski, PESEL 02270803628',
      'Przypisy\nWniosek złożył Tomasz Wierzbicki, PESEL 85071412358.',
      'Pełnomocnik: Bronisław Końcowski, PESEL 44051401359.',
    ].join('\n\n'),
  );
  expect(note).toBe(
    'Wczytano treść główną dokumentu, a na końcu dopisano nagłówki i stopki (3) oraz przypisy (2).',
  );
  expect(emptyError).toBeNull();
  const { redacted } = redactPII(text);
  expect(redacted).not.toMatch(/Stopkowsk|Wierzbick|Końcowsk|02270803628|85071412358|44051401359/);
  expect(redacted.match(/\[PESEL\]/g)).toHaveLength(3);
  // wiersze rozdzielające zostają w wyniku bez zmian
  expect(redacted.split('\n')).toEqual(expect.arrayContaining(['Nagłówki i stopki', 'Przypisy']));
});

test('powtórzony nagłówek i stopka dodane raz, powtórzone przypisy zostają', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/header1.xml': part('hdr', para('Znak sprawy: OPS.5311.12.2026')),
    // ten sam tekst z innym odstępem
    'word/header2.xml': part('hdr', para('Znak sprawy:  OPS.5311.12.2026')),
    'word/header3.xml': part('hdr', '<w:p/>'),
    'word/footer1.xml': part('ftr', para('Urząd Gminy')),
    'word/footer2.xml': part('ftr', para('Urząd Gminy')),
    'word/footnotes.xml': footnotes('Tamże.', 'Tamże.'),
  });
  expect(readDocx(zip).text).toBe(
    'Treść.\n\nNagłówki i stopki\nZnak sprawy: OPS.5311.12.2026\n\nUrząd Gminy\n\nPrzypisy\nTamże.\n\nTamże.',
  );
  expect(readDocx(zip).note).toContain('nagłówki i stopki (2) oraz przypisy (2)');
});

test('usunięcie w śledzonej zmianie w stopce i przypisie: tekst pominięty, komunikat o nim mówi', () => {
  const del = '<w:del w:id="1"><w:r><w:delText>PESEL 85071412358</w:delText></w:r></w:del>';
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/footer1.xml': part(
      'ftr',
      `<w:p><w:r><w:t>Referent</w:t></w:r>${del}</w:p>` +
        '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>ukryte</w:t></w:r></w:p>',
    ),
    'word/footnotes.xml': part('footnotes', `<w:footnote w:id="1"><w:p>${del}</w:p></w:footnote>`),
  });
  const { text, note } = readDocx(zip);
  expect(text).toBe('Treść.\n\nNagłówki i stopki\nReferent\nukryte');
  expect(note).toContain('fragmentów usuniętych w śledzonych zmianach (2)');
  expect(note).toContain('Dokument ma ukryty tekst (1 fragment).');
});

test('pusta treść główna: plik wczytany z samego nagłówka albo przypisu', () => {
  const header = readDocx(
    zipSync({
      'word/document.xml': doc('<w:p/>'),
      'word/header1.xml': part('hdr', para('Jan Kowalski, PESEL 44051401359')),
      'word/media/image1.png': new Uint8Array(8),
    }),
  );
  expect(header.text).toBe('Nagłówki i stopki\nJan Kowalski, PESEL 44051401359');
  expect(redactPII(header.text).redacted).not.toMatch(/Kowalski|44051401359/);
  // skan z danymi w nagłówku: zdanie o OCR zostaje, bo treści skanu w polu nie ma
  expect(header.note).toBe(
    'W treści głównej dokumentu nie ma tekstu. Wczytano tylko nagłówki i stopki (1). Parawan nie ' +
      'czyta: obrazów (1). Przejrzyj je przed publikacją albo publikuj nowy dokument zapisany z wyniku. ' +
      'Jeśli to skan, wklej tekst ręcznie, bo rozpoznawanie tekstu ze skanów (OCR) nie jest obsługiwane.',
  );
  const note = readDocx(
    zipSync({ 'word/document.xml': doc(''), 'word/footnotes.xml': footnotes('Sam przypis.') }),
  );
  expect(note.text).toBe('Przypisy\nSam przypis.');
});

/** Psuje skompresowane dane wpisu (bajty 0xFF to niepoprawny blok deflate). */
function damage(zip: Uint8Array, name: string): Uint8Array {
  const out = zip.slice();
  const at = new TextDecoder('latin1').decode(out).indexOf(name); // nagłówek lokalny stoi przed katalogiem
  out.fill(0xff, at + name.length, at + name.length + 12);
  return out;
}

test('uszkodzona część: treść główna i pozostałe części wczytane, komunikat mówi o uszkodzonej', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść pisma.')),
    'word/header1.xml': part('hdr', para('Nagłówek urzędu')),
    'word/footnotes.xml': footnotes('Przypis pierwszy.'),
    'word/comments.xml': part('comments', `<w:comment w:id="0">${para('Uwaga.')}</w:comment>`),
  });
  const footnote = readDocx(damage(zip, 'word/footnotes.xml'));
  expect(footnote.text).toBe('Treść pisma.\n\nNagłówki i stopki\nNagłówek urzędu');
  expect(footnote.note).toBe(
    'Wczytano treść główną dokumentu, a na końcu dopisano nagłówki i stopki (1). Parawan nie czyta: ' +
      'komentarzy (1). Nie udało się odczytać w całości: przypisów. Ta część pliku jest uszkodzona ' +
      'albo zbyt duża. Przejrzyj je przed publikacją albo publikuj nowy dokument zapisany z wyniku.',
  );
  const comments = readDocx(damage(zip, 'word/comments.xml'));
  expect(comments.text).toContain('Przypisy\nPrzypis pierwszy.');
  expect(comments.note).toContain('Nie udało się odczytać w całości: komentarzy.');
});

test('część urwana w połowie albo bez deklaracji przestrzeni nazw: jest tekst, który się dało, i komunikat', () => {
  const cut = strToU8(`<w:ftr ${ns()}>${para('Referent: Anna Nowak')}<w:p><w:r><w:t>tel. 600`);
  const files = { 'word/document.xml': doc(para('Treść.')) };
  const torn = readDocx(zipSync({ ...files, 'word/footer1.xml': cut }));
  expect(torn.text).toBe('Treść.\n\nNagłówki i stopki\nReferent: Anna Nowak');
  expect(torn.note).toContain('Nie udało się odczytać w całości: nagłówków i stopek.');
  const odd = readDocx(zipSync({ ...files, 'word/header1.xml': strToU8('<hdr><p>x</p></hdr>') }));
  expect(odd.text).toBe('Treść.');
  expect(odd.note).toContain('Nie udało się odczytać w całości: nagłówków i stopek.');
  // pusty nagłówek to nie uszkodzenie
  const empty = {
    'word/header1.xml': part('hdr', ''),
    'word/header2.xml': strToU8(`<w:hdr ${ns()}/>`),
  };
  expect(readDocx(zipSync({ ...files, ...empty })).note).toBe('');
});

test('pusta treść główna i uszkodzony nagłówek: błąd mówi o nagłówku, nie „Plik jest pusty”', () => {
  const zip = zipSync({
    'word/document.xml': doc('<w:p/>'),
    'word/header1.xml': part('hdr', para('Jan Kowalski')),
  });
  const { text, emptyError } = readDocx(damage(zip, 'word/header1.xml'));
  expect(text).toBe('');
  expect(emptyError).toBe(
    'W treści głównej dokumentu nie ma tekstu. Nie udało się odczytać w całości: nagłówków i stopek. ' +
      'Ta część pliku jest uszkodzona albo zbyt duża. Przejrzyj je w Wordzie przed publikacją.',
  );
});

test('uszkodzona treść główna dalej blokuje wczytanie', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/header1.xml': part('hdr', ''),
  });
  expect(() => readDocx(damage(zip, 'word/document.xml'))).toThrow(FileReadError);
});

test('limit: jedna część ponad MAX_XML_BYTES nie zabiera miejsca przypisom', () => {
  const zip = zipSync({
    'word/document.xml': doc(para('Treść.')),
    'word/header1.xml': part('hdr', para(' '.repeat(MAX_XML_BYTES))),
    'word/footnotes.xml': footnotes('Przypis.'),
  });
  const { text, note } = readDocx(zip);
  expect(text).toBe('Treść.\n\nPrzypisy\nPrzypis.');
  expect(note).toContain('Nie udało się odczytać w całości: nagłówków i stopek.');
});
