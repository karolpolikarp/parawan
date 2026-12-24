/**
 * Ekstrakcja tekstu z pliku .odt (LibreOffice, OpenOffice, „Tekst OpenDocument” z Worda), w całości
 * lokalnie i bez zależności innych niż w docx.ts.
 *
 * ODT to ZIP, a treść dokumentu stoi w `content.xml`. Inaczej niż w DOCX tekst nie ma osobnego
 * elementu `<w:t>`: leży wprost w akapicie `<text:p>` i nagłówku `<text:h>`, wymieszany ze
 * znacznikami formatowania. Dlatego zamiast wyrażenia regularnego jest tu mały skaner XML, który
 * wie, w czym stoi. Jeden przebieg, bez rekurencji i bez cofania, więc spreparowany plik nie
 * zamraża karty. XML niepoprawny (ucięty, źle zagnieżdżony) to błąd, a nie część tekstu po cichu.
 *
 * Zasady dla pustych komórek i sklejania wyrazów są takie jak w docx.ts (komentarz na początku tego
 * pliku): pusta komórka i pusty akapit nie dają nic, a między dwiema liczbami pusty wiersz.
 * LibreOffice zapisuje każdy pusty wiersz jako `<text:p text:style-name="…"/>`, więc reguła
 * z docx.ts dla `<w:p/>` obejmuje tu wszystkie puste akapity.
 *
 * Odstępy według ODF: ciąg spacji i końców wiersza w XML to jedna spacja, a na początku i końcu
 * akapitu nic. Prawdziwe odstępy zapisują `<text:s text:c="3"/>`, `<text:tab/>` i `<text:line-break/>`.
 *
 * Tekst z boku akapitu nie może rozdzielić wyrazów ani się z nimi skleić:
 * - przypisy stoją na końcu tekstu, każdy po pustym wierszu. W miejscu odsyłacza „Jan¹ Kowalski”
 *   przypis rozdzieliłby imię i nazwisko, a sam numer odsyłacza dokleiłby cyfrę do PESEL-u,
 *   więc numeru nie ma. Gdy odsyłacz był jedyną granicą między wyrazami, zostaje po nim spacja;
 * - pole tekstowe zakotwiczone w akapicie stoi przed tym akapitem, w osobnych wierszach.
 *
 * Tekstu usuniętego w śledzonych zmianach (`text:tracked-changes`), komentarzy, obrazów, pól
 * formularza, obiektów osadzonych, nagłówków i stopek strony (`styles.xml`) i właściwości
 * (`meta.xml`) nie czytamy, tylko liczymy, a odtNote mówi o nich po wczytaniu.
 */

import { strFromU8 } from 'fflate';
import { decodeXmlEntities, MAX_XML_BYTES, settleEmptyCells } from './docx';
import { FileReadError } from './files';
import { listZipEntries, readZipEntry, ZIP_TOO_BIG, type ZipEntry } from './zip';

export const BROKEN_ODT =
  'Nie udało się odczytać pliku. Dokument .odt jest uszkodzony albo to plik innego rodzaju.';
export const NOT_ODT = 'Ten plik nie jest dokumentem tekstowym LibreOffice (.odt).';
export const LOCKED_ODT =
  'Ten dokument jest chroniony hasłem. Zdejmij hasło w LibreOffice, zapisz plik i wczytaj go ponownie.';

/** Czego Parawan nie przeczytał w pliku .odt. Same liczby, bez treści. */
export interface OdtInventory {
  /** Nagłówki i stopki strony z tekstem (`styles.xml`). */
  headersFooters: number;
  comments: number;
  images: number;
  /** Arkusze, wykresy, wzory i inne obiekty. */
  objects: number;
  /** Pola formularza: ich wartość stoi poza akapitami. */
  controls: number;
  /** Fragmenty usunięte w śledzonych zmianach. */
  deletions: number;
  /** Wypełnione właściwości dokumentu (tytuł, temat, słowa kluczowe, opis, własne pola). */
  properties: number;
  /** Przypisy dolne i końcowe z tekstem. Te są w tekście, na końcu. */
  notes: number;
  /** `styles.xml` albo `meta.xml` nie dało się odczytać, więc spis jest niepełny. */
  incomplete: boolean;
}

export interface OdtDocument {
  text: string;
  inventory: OdtInventory;
}

/* ── Skaner XML ── */

interface XmlHandler {
  /** `name` ma stały prefiks z ODF („text:p”) bez względu na prefiks w pliku; `tag` to cały znacznik. */
  open(name: string, tag: string): void;
  close(name: string): void;
  text(s: string): void;
}

/** Stały prefiks przestrzeni nazw; pusty dla przestrzeni, których nie znamy. */
function nsPrefix(uri: string): string {
  if (uri === 'http://purl.org/dc/elements/1.1/') return 'dc';
  if (uri === 'http://www.w3.org/1998/Math/MathML') return 'math';
  return uri.match(/^urn:oasis:names:tc:opendocument:xmlns:([a-z0-9-]+):1\.0$/)?.[1] ?? '';
}

/** Koniec znacznika od `at`: pierwszy „>” poza cudzysłowem (w atrybucie „>” jest dozwolone). */
function tagEnd(xml: string, at: number): number {
  let quote = 0;
  for (let i = at; i < xml.length; i++) {
    const c = xml.charCodeAt(i);
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === 0x22 || c === 0x27) quote = c;
    else if (c === 0x3e) return i;
  }
  return -1;
}

/** Przejdź cały XML po kolei. Niepoprawny XML rzuca Error. */
function scanXml(xml: string, h: XmlHandler): void {
  const bound = new Map<string, string>(); // prefiks w pliku → stały prefiks
  const names = new Map<string, string>(); // nazwa w pliku → nazwa ze stałym prefiksem
  const stack: string[] = [];
  const nameAt = /[^\s/>]+/y;
  const canonical = (qname: string): string => {
    let name = names.get(qname);
    if (name === undefined) {
      const colon = qname.indexOf(':');
      const prefix = bound.get(colon < 0 ? '' : qname.slice(0, colon)) ?? '';
      name = `${prefix}:${qname.slice(colon + 1)}`;
      names.set(qname, name);
    }
    return name;
  };
  /** Pozycja za `close` szukanym od `from`. */
  const after = (close: string, from: number): number => {
    const end = xml.indexOf(close, from);
    if (end < 0) throw new Error('niedomknięty XML');
    return end + close.length;
  };
  let rooted = false;
  let at = 0;
  for (;;) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) break;
    if (lt > at && stack.length) h.text(decodeXmlEntities(xml.slice(at, lt)));
    const next = xml[lt + 1];
    if (next === '?') at = after('?>', lt + 2);
    else if (next === '!') {
      if (xml.startsWith('<!--', lt)) at = after('-->', lt + 4);
      else if (xml.startsWith('<![CDATA[', lt)) {
        at = after(']]>', lt + 9);
        if (stack.length) h.text(xml.slice(lt + 9, at - 3));
      } else at = after('>', lt); // DOCTYPE
    } else {
      const end = tagEnd(xml, lt + 1);
      if (end < 0) throw new Error('niedomknięty znacznik');
      at = end + 1;
      if (next === '/') {
        const qname = xml.slice(lt + 2, end).trimEnd();
        if (stack.pop() !== qname) throw new Error('złe zagnieżdżenie znaczników');
        h.close(canonical(qname));
        continue;
      }
      nameAt.lastIndex = lt + 1;
      const qname = nameAt.exec(xml)?.[0];
      if (!qname) throw new Error('znacznik bez nazwy');
      const tag = xml.slice(lt, at);
      if (tag.includes('xmlns')) {
        for (const a of tag.matchAll(/\sxmlns(?::([^\s=/>]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
          // ODF deklaruje przestrzenie w elemencie głównym. Późniejsza deklaracja tego samego
          // prefiksu (np. domyślna w osadzonym wzorze) nie może zmienić reszty dokumentu.
          if (!bound.has(a[1] ?? '')) bound.set(a[1] ?? '', nsPrefix(a[2] ?? a[3] ?? ''));
        }
        names.clear();
      }
      rooted = true;
      const name = canonical(qname);
      h.open(name, tag);
      if (xml[end - 1] === '/') h.close(name);
      else stack.push(qname);
    }
  }
  if (!rooted || stack.length) throw new Error('XML bez końca');
}

/** Wartość atrybutu (z dowolnym prefiksem) w znaczniku. */
const attr = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(`\\s(?:[^\\s=]+:)?${name}\\s*=\\s*["']([^"']*)["']`))?.[1];

/* ── Treść: content.xml ── */

// Całe poddrzewa, których tekst nie jest treścią dokumentu: usunięcia, komentarze, numer odsyłacza,
// automatyczny numer listy i nagłówka (w DOCX też go nie ma w tekście), skrypty, wymowa nad tekstem,
// opis alternatywny, wzory i obiekty.
const SKIPPED = new Set([
  'text:tracked-changes',
  'text:note-citation',
  'text:number',
  'text:script',
  'text:ruby-text',
  'office:annotation',
  'office:forms',
  'office:scripts',
  'office:binary-data',
  'svg-compatible:title',
  'svg-compatible:desc',
  'math:math',
  'draw:object',
  'draw:object-ole',
]);

const isParagraph = (name: string): boolean => name === 'text:p' || name === 'text:h';
const isCell = (name: string): boolean =>
  name === 'table:table-cell' || name === 'table:covered-table-cell';

/** Otwarty akapit. */
interface Para {
  text: string;
  /** Spacja z XML teraz się nie liczy: początek akapitu albo spacja już stoi. */
  collapse: boolean;
  /** Był tu odsyłacz przypisu albo obiekt w wierszu: nie sklejaj z nim wyrazów. */
  seam: boolean;
}

/** Zbierany tekst: treść główna albo przypisy. Znaczenie pól jak w wmlText (docx.ts). */
interface Sink {
  parts: string[];
  marks: number[];
  cells: { from: number; text: boolean }[];
}

interface Open {
  name: string;
  /** Akapit i ujście sprzed otwarcia, przywracane po zamknięciu. */
  para: Para | null;
  sink: Sink;
  /** Długość ujścia po otwarciu, dla przypisu. */
  from: number;
  /** Ramka: obraz albo obiekt już policzony (drugi `draw:image` to podgląd tego samego). */
  counted: boolean;
}

const WORD_END = /[\p{L}\p{N}]$/u;
const WORD_START = /^[\p{L}\p{N}]/u;

const newSink = (): Sink => ({ parts: [], marks: [], cells: [] });

function sinkText(s: Sink): string {
  settleEmptyCells(s.parts, s.marks);
  return s.parts
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readContent(xml: string, inv: OdtInventory): string {
  const body = newSink();
  const notes = newSink();
  const stack: Open[] = [];
  let sink = body;
  let para: Para | null = null;
  let isText = false; // jest office:text, czyli to dokument tekstowy, a nie arkusz
  let skip = 0; // głębokość w pomijanym poddrzewie
  let spaces = 0; // spacje z text:s: licznik w pliku może kłamać

  const put = (s: string): void => {
    if (!para) return;
    if (para.seam && WORD_END.test(para.text.slice(-2)) && WORD_START.test(s)) para.text += ' ';
    para.seam = false;
    para.text += s;
    para.collapse = false;
  };

  const closePara = (p: Para): void => {
    const text = p.collapse && p.text.endsWith(' ') ? p.text.slice(0, -1) : p.text;
    if (text.trim()) {
      sink.parts.push(text, '\n');
      if (sink.cells.length) sink.cells[sink.cells.length - 1].text = true;
    } else {
      sink.marks.push(sink.parts.length);
      sink.parts.push('\n');
    }
  };

  const closeCell = ({ parts, marks, cells }: Sink): void => {
    const cell = cells.pop();
    if (!cell) return;
    if (cell.text) {
      if (cells.length) cells[cells.length - 1].text = true;
      return;
    }
    // pusta komórka, także z kilkoma pustymi akapitami: jeden znak, o którym decyduje settleEmptyCells
    parts.length = cell.from;
    while (marks.length && marks[marks.length - 1] >= cell.from) marks.pop();
    marks.push(parts.length);
    parts.push('\n');
  };

  scanXml(xml, {
    open(name, tag) {
      if (skip) {
        skip++;
        if (name === 'text:deletion') inv.deletions++;
        return;
      }
      const parent = stack[stack.length - 1];
      if (name === 'office:annotation') inv.comments++;
      else if (name === 'draw:control') inv.controls++;
      else if (name === 'draw:image' || name === 'draw:object' || name === 'draw:object-ole') {
        if (parent?.name !== 'draw:frame' || !parent.counted) {
          if (name === 'draw:image') inv.images++;
          else inv.objects++;
        }
        if (parent) parent.counted = true;
      }
      if (SKIPPED.has(name)) {
        skip = 1;
        return;
      }
      stack.push({ name, para, sink, from: notes.parts.length, counted: false });
      if (name === 'office:text') isText = true;
      else if (isParagraph(name)) para = { text: '', collapse: true, seam: false };
      else if (name === 'text:s') {
        const n = Number(attr(tag, 'c') ?? 1);
        const count = Number.isInteger(n) && n > 0 ? n : 1;
        spaces += count;
        if (spaces > MAX_XML_BYTES) throw new FileReadError(ZIP_TOO_BIG);
        put(' '.repeat(count));
      } else if (name === 'text:tab') put('\t');
      else if (name === 'text:line-break') put('\n');
      else if (name === 'text:note') {
        if (para) para.seam = true;
        para = null;
        sink = notes;
      } else if (isCell(name)) {
        para = null;
        sink.cells.push({ from: sink.parts.length, text: false });
      } else if (name.startsWith('draw:') || name.startsWith('table:')) {
        // Ramka zakotwiczona przy znaku bywa zapisana w środku wyrazu, więc spację po sobie
        // zostawia tylko ta, która stoi w wierszu jak litera.
        if (para && attr(tag, 'anchor-type') === 'as-char') para.seam = true;
        para = null;
      }
    },
    close(name) {
      if (skip) {
        skip--;
        return;
      }
      const o = stack.pop();
      if (!o) return;
      if (isParagraph(name) && para) closePara(para);
      else if (isCell(name)) closeCell(sink);
      else if (name === 'text:note') {
        // pusty wiersz po przypisie: koniec jednego i początek drugiego to nie jedno zdanie
        notes.parts.push('\n');
        if (notes.parts.slice(o.from).some((t) => t.trim())) inv.notes++;
      }
      para = o.para;
      sink = o.sink;
    },
    text(s) {
      if (skip || !para) return;
      let t = s.replace(/[ \t\r\n]+/g, ' ');
      if (para.collapse && t.startsWith(' ')) t = t.slice(1);
      if (!t) return;
      put(t);
      para.collapse = t.endsWith(' ');
    },
  });
  if (!isText) throw new FileReadError(NOT_ODT);
  return [sinkText(body), sinkText(notes)].filter(Boolean).join('\n\n');
}

/* ── Spis: styles.xml i meta.xml ── */

const PAGE_PART = /^style:(?:header|footer)(?:-left|-first)?$/;

/** Nagłówki i stopki stron z tekstem oraz obrazy w nich (logo urzędu). */
function readStyles(xml: string, inv: OdtInventory): void {
  let depth = 0; // głębokość w nagłówku albo stopce
  let paras = 0;
  let filled = false;
  scanXml(xml, {
    open(name) {
      if (depth) depth++;
      else if (PAGE_PART.test(name)) {
        depth = 1;
        filled = false;
      }
      if (!depth) return;
      if (isParagraph(name)) paras++;
      else if (name === 'draw:image') inv.images++;
    },
    close(name) {
      if (!depth) return;
      if (isParagraph(name)) paras--;
      if (--depth === 0 && filled) inv.headersFooters++;
    },
    text(s) {
      if (paras && s.trim()) filled = true;
    },
  });
}

const PROPERTIES = new Set([
  'dc:title',
  'dc:subject',
  'dc:description',
  'meta:keyword',
  'meta:user-defined',
]);

function readMeta(xml: string, inv: OdtInventory): void {
  let filled = false;
  let inside = false;
  scanXml(xml, {
    open(name) {
      if (!PROPERTIES.has(name)) return;
      inside = true;
      filled = false;
    },
    close(name) {
      if (!PROPERTIES.has(name)) return;
      inside = false;
      if (filled) inv.properties++;
    },
    text(s) {
      if (inside && s.trim()) filled = true;
    },
  });
}

/* ── Plik ── */

/** Tekst i spis pominiętych części pliku .odt. Rzuca FileReadError z komunikatem po polsku. */
export function readOdt(buf: Uint8Array): OdtDocument {
  const guard = <T>(read: () => T): T => {
    try {
      return read();
    } catch (err) {
      throw err instanceof FileReadError ? err : new FileReadError(BROKEN_ODT, { cause: err });
    }
  };
  const entries = guard(() => listZipEntries(buf));
  const find = (name: string): ZipEntry | undefined => entries.find((e) => e.name === name);
  const part = (e: ZipEntry, limit: number): string => strFromU8(readZipEntry(buf, e, limit));

  // Hasło: części są zaszyfrowane, a manifest mówi jak. LibreOffice od 24.8 szyfruje cały pakiet
  // i wkłada go jako jeden wpis „encrypted-package”. Bez tego sprawdzenia zaszyfrowane bajty
  // dawałyby mylące „plik jest uszkodzony”.
  const manifest = find('META-INF/manifest.xml');
  let locked = find('encrypted-package') !== undefined;
  if (manifest && !locked) {
    try {
      locked = /<(?:[^\s<>/:]+:)?encryption-data[\s/>]/.test(part(manifest, MAX_XML_BYTES));
    } catch {
      // Zepsuty manifest nie przeszkadza w odczycie treści; zaszyfrowana i tak się nie odczyta.
    }
  }
  if (locked) throw new FileReadError(LOCKED_ODT);

  const content = find('content.xml');
  if (!content) throw new FileReadError(NOT_ODT);
  const inventory: OdtInventory = {
    headersFooters: 0,
    comments: 0,
    images: 0,
    objects: 0,
    controls: 0,
    deletions: 0,
    properties: 0,
    notes: 0,
    incomplete: false,
  };
  const text = guard(() => readContent(part(content, MAX_XML_BYTES), inventory));

  // Wspólny limit obu części, a błąd w nich nie blokuje treści: komunikat powie, że spis jest niepełny.
  let budget = MAX_XML_BYTES;
  for (const [name, read] of [
    ['styles.xml', readStyles],
    ['meta.xml', readMeta],
  ] as const) {
    const e = find(name);
    if (!e) continue; // obie części są w ODF nieobowiązkowe
    try {
      const xml = part(e, budget);
      budget -= xml.length;
      read(xml, inventory);
    } catch {
      inventory.incomplete = true;
    }
  }
  return { text, inventory };
}

/** Niezerowe pozycje spisu w dopełniaczu, do zdania „Parawan nie sprawdził: …”. */
function skippedList(inv: OdtInventory): string {
  const skipped = [
    [inv.headersFooters, 'nagłówków i stopek'],
    [inv.comments, 'komentarzy'],
    [inv.images, 'obrazów'],
    [inv.objects, 'obiektów osadzonych'],
    [inv.controls, 'pól formularza'],
    [inv.deletions, 'fragmentów usuniętych w śledzonych zmianach'],
    [inv.properties, 'właściwości dokumentu'],
  ] as const;
  return skipped
    .filter(([n]) => n > 0)
    .map(([n, what]) => `${what} (${n})`)
    .join(', ');
}

const INCOMPLETE =
  'Części pliku nie udało się odczytać, więc nie wiadomo, czy ma też nagłówki, stopki i właściwości.';

/**
 * Komunikat po wczytaniu ODT: czego Parawan nie sprawdził (jak docxInventoryNote) i w osobnym
 * wierszu, gdzie są przypisy. Pusty napis, gdy nie ma o czym mówić.
 */
export function odtNote(inv: OdtInventory): string {
  const out: string[] = [];
  const list = skippedList(inv);
  if (list || inv.incomplete) {
    out.push(
      [
        'Wczytano treść główną dokumentu.',
        list && `Parawan nie sprawdził: ${list}.`,
        inv.incomplete && INCOMPLETE,
        'Przejrzyj oryginał przed publikacją albo publikuj nowy dokument zapisany z wyniku.',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  if (inv.notes) out.push(`Przypisy (${inv.notes}) są na końcu tekstu, bez numerów.`);
  return out.join('\n');
}

/**
 * Błąd dla ODT bez tekstu w treści (skan wklejony jako obraz, dane tylko w nagłówku strony).
 * `null`, gdy w pliku naprawdę nic nie ma i wystarczy „Plik jest pusty”.
 */
export function odtEmptyError(inv: OdtInventory): string | null {
  const list = skippedList(inv);
  if (!list && !inv.incomplete) return null;
  return [
    'W treści głównej dokumentu nie ma tekstu.',
    list && `Plik nie jest jednak pusty, Parawan nie sprawdził: ${list}.`,
    inv.incomplete && INCOMPLETE,
    'Przejrzyj go w LibreOffice przed publikacją.',
    inv.images + inv.objects > 0 &&
      'Jeśli to skan, wklej tekst ręcznie, bo rozpoznawanie tekstu ze skanów (OCR) nie jest obsługiwane.',
  ]
    .filter(Boolean)
    .join(' ');
}
