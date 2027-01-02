/**
 * Wczytanie pliku .docx do pola źródła i spis tego, czego w polu nie ma. extractDocxText bierze
 * treść główną (`word/document.xml`), a tutaj dochodzi za nią tekst nagłówków, stopek i przypisów,
 * pod wierszami „Nagłówki i stopki” i „Przypisy”. Komentarze, diagramy SmartArt, obrazy, fragmenty
 * wstawione z innych plików (`w:altChunk`), właściwości dokumentu i tekst usunięty w śledzonych
 * zmianach zostają w pliku. Bez spisu urzędnik sądził, że sprawdził cały dokument, i publikował
 * oryginał z nazwiskiem w komentarzu. Spis liczy też tekst ukryty (`w:vanish` w runie albo
 * w stylu z `word/styles.xml`): Word go nie pokazuje, a w polu źródła i w wyniku stoi jak każdy inny.
 *
 * Komunikat po wczytaniu podaje same liczby: ile czego jest, a nie co tam stoi. Wszystkie części
 * poza `word/document.xml` mają jeden wspólny limit MAX_XML_BYTES (bomba ZIP rozłożona na tysiąc
 * nagłówków też nie zamrozi karty), a sam `word/document.xml` ten sam limit co w docx.ts. Część
 * uszkodzona albo ponad limit nie blokuje pozostałych: trafia na listę `unread` i do komunikatu.
 */

import {
  docxEntries,
  extractDocxText,
  MAX_XML_BYTES,
  readDocxPart,
  wmlName,
  wmlPrefixes,
  wmlText,
} from './docx';
import { plural } from './plural';
import type { ZipEntry } from './zip';

export interface DocxInventory {
  /** Tekst nagłówków, stopek i przypisów z wierszami rozdzielającymi albo pusty napis. */
  appendix: string;
  /** Nagłówki i stopki w `appendix`: części z tekstem, powtórzony tekst liczony raz. */
  headersFooters: number;
  /** Przypisy dolne i końcowe w `appendix`, bez separatorów, które Word dopisuje sam. */
  notes: number;
  /** Rodzaje części (w dopełniaczu), których nie dało się odczytać w całości. */
  unread: string[];
  /** Komentarze (`w:comment`). */
  comments: number;
  /**
   * Diagramy SmartArt z tekstem (`word/diagrams/data*.xml`). Ich tekst widać w treści, ale
   * w `word/document.xml` stoi tylko odsyłacz, więc do pola nie trafia.
   */
  diagrams: number;
  /** Pliki w `word/media/` (obrazy, także logo z nagłówka). */
  images: number;
  /** Pliki w `word/embeddings/` (osadzone arkusze, dokumenty, obiekty OLE). */
  embeddings: number;
  /**
   * Fragmenty wstawione z osobnych plików (`w:altChunk` w treści głównej, np. HTML z przycisku
   * „Pobierz jako Word” albo scalanie korespondencji). Word pokazuje je jak zwykły tekst, ale
   * w `word/document.xml` stoi tylko odsyłacz, więc do pola nie trafiają.
   */
  altChunks: number;
  /**
   * Ciągłe fragmenty tekstu ukrytego w treści i w `appendix`: `w:vanish` w runie albo w stylu znaku,
   * akapitu lub w domyślnych właściwościach dokumentu (`word/styles.xml`). extractDocxText nie
   * patrzy na formatowanie, więc ten tekst jest w polu źródła i w wyniku jak każdy inny.
   */
  hidden: number;
  /** Wstawienia śledzonych zmian z treścią (`<w:ins>…</w:ins>`). */
  insertions: number;
  /** Usunięcia śledzonych zmian z treścią (`<w:del>…</w:del>`). */
  deletions: number;
  /**
   * Wypełnione właściwości dokumentu (Plik › Informacje): tytuł, temat, słowa kluczowe, komentarze
   * i właściwości niestandardowe z tekstem, w które systemy EZD wpisują dane sprawy.
   */
  properties: number;
}

/** Prefiksy WordprocessingML części; bez deklaracji zakładamy zwyczajowe „w”. */
const prefixOf = (xml: string): string[] => wmlPrefixes(xml) ?? ['w'];

/** Dowolny prefiks przed nazwą lokalną (właściwości i DrawingML mają własne przestrzenie nazw). */
const ANY = '(?:[^\\s<>/:]+:)?';

/**
 * Znaczniki otwierające o nazwie pasującej do `name` (źródło wyrażenia) i treść do zamknięcia;
 * `body` to null dla znacznika samozamykającego. Zamknięcie szukane przez indexOf od miejsca za
 * otwarciem, a następne otwarcie za zamknięciem, więc tekst czytamy raz, także przy niedomkniętym
 * elemencie.
 */
function* elements(xml: string, name: string): Generator<{ attrs: string; body: string | null }> {
  const open = new RegExp(`<(${name})(?=[\\s/>])([^<>]*)>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = open.exec(xml)) !== null) {
    if (m[2].endsWith('/')) {
      yield { attrs: m[2], body: null };
      continue;
    }
    const end = xml.indexOf(`</${m[1]}>`, open.lastIndex);
    const body = xml.slice(open.lastIndex, end < 0 ? xml.length : end);
    open.lastIndex = end < 0 ? xml.length : end + m[1].length + 3;
    yield { attrs: m[2], body };
  }
}

// Separatory przypisów (kreska nad przypisami i jej przedłużenie na następnej stronie) Word
// zapisuje jako przypisy specjalnego typu. Nie ma w nich tekstu użytkownika.
const NOTE_SEPARATORS = new Set(['separator', 'continuationSeparator']);

/** Teksty przypisów w kolejności z pliku, bez separatorów i pustych. */
function noteTexts(
  xml: string,
  prefixes: readonly string[],
  local: 'footnote' | 'endnote',
): string[] {
  const out: string[] = [];
  for (const { attrs, body } of elements(xml, wmlName(prefixes, local))) {
    if (body === null || NOTE_SEPARATORS.has(attrOf(attrs, 'type') ?? '')) continue;
    const text = wmlText(body, prefixes);
    if (text !== '') out.push(text);
  }
  return out;
}

/** Czy element główny `root` jest i ma zamknięcie. Bez niego plik urywa się w połowie. */
function hasWholeRoot(xml: string, root: string): boolean {
  return new RegExp(`</${ANY}${root}\\s*>|<${ANY}${root}(?:\\s[^<>]*)?/>`).test(xml);
}

/** Wartość atrybutu (z dowolnym prefiksem) w atrybutach znacznika albo undefined. */
function attrOf(attrs: string, name: string): string | undefined {
  return attrs.match(new RegExp(`\\s(?:[^\\s=]+:)?${name}\\s*=\\s*["']([^"']*)["']`))?.[1];
}

/** `w:val="0"` (także false i off) wyłącza właściwość przełącznikową, np. `w:vanish`. */
const VAL_OFF = /\s(?:[^\s=]+:)?val\s*=\s*["'](?:0|false|off)["']/;

/**
 * Ukrycie tekstu stylem: `w:vanish` we właściwościach stylu akapitu albo znaku w
 * `word/styles.xml` (z dziedziczeniem `w:basedOn`) i w domyślnych właściwościach dokumentu
 * (`w:docDefaults`). Tak ukrywa się np. styl „Notatka wewnętrzna” albo „Ukryty”: w treści runu
 * nie ma wtedy żadnego `w:vanish`, a Word tekstu nie pokazuje ani nie drukuje.
 */
interface HiddenStyles {
  /** Styl akapitu i znaku po identyfikatorze: czy ukrywa tekst. */
  byId: Map<string, boolean>;
  /** Ukrywa styl domyślny akapitu („Normalny”), czyli akapit bez `w:pStyle`. */
  paragraphDefault: boolean;
  /** Ukrywa styl domyślny znaku, czyli run bez `w:rStyle`. */
  characterDefault: boolean;
  /** Ukrywają domyślne właściwości dokumentu: cały tekst bez jawnego `w:vanish w:val="0"`. */
  docDefault: boolean;
}

const NO_HIDDEN_STYLES: HiddenStyles = {
  byId: new Map(),
  paragraphDefault: false,
  characterDefault: false,
  docDefault: false,
};

/**
 * `w:vanish` w treści `w:rPr`: true, false (`w:val="0"`) albo undefined, gdy go nie ma.
 * `w:rPrChange` (dawne formatowanie w śledzonej zmianie) stoi na końcu `w:rPr` i się nie liczy.
 */
function vanishIn(rPr: string, prefixes: readonly string[]): boolean | undefined {
  const current = rPr.split(new RegExp(`<${wmlName(prefixes, 'rPrChange')}(?=[\\s/>])`))[0];
  const v = current.match(new RegExp(`<${wmlName(prefixes, 'vanish')}(?=[\\s/>])([^<>]*)>`));
  return v ? !VAL_OFF.test(v[1]) : undefined;
}

/** Pierwszy element `local` w `xml`: jego treść, '' dla samozamykającego, null, gdy go nie ma. */
function firstBody(xml: string, prefixes: readonly string[], local: string): string | null {
  const first = elements(xml, wmlName(prefixes, local)).next();
  return first.done ? null : (first.value.body ?? '');
}

/** Style ukrywające tekst w `word/styles.xml`. */
function hiddenStyles(xml: string): HiddenStyles {
  const prefixes = prefixOf(xml);
  const basedOnTag = new RegExp(`<${wmlName(prefixes, 'basedOn')}(?=[\\s/>])([^<>]*)>`);
  const own = new Map<string, { basedOn?: string; vanish?: boolean }>();
  let paragraphDefault: string | undefined;
  let characterDefault: string | undefined;
  for (const { attrs, body } of elements(xml, wmlName(prefixes, 'style'))) {
    const id = attrOf(attrs, 'styleId');
    const type = attrOf(attrs, 'type') ?? 'paragraph';
    // Style tabel i numeracji nie stoją w w:pStyle ani w:rStyle.
    if (!id || body === null || (type !== 'paragraph' && type !== 'character')) continue;
    if (/^(?:1|true|on)$/.test(attrOf(attrs, 'default') ?? '')) {
      if (type === 'paragraph') paragraphDefault = id;
      else characterDefault = id;
    }
    const based = body.match(basedOnTag);
    const rPr = firstBody(body, prefixes, 'rPr');
    own.set(id, {
      basedOn: based ? attrOf(based[1], 'val') : undefined,
      vanish: rPr === null ? undefined : vanishIn(rPr, prefixes),
    });
  }
  // Styl dziedziczy po w:basedOn to, czego sam nie ustawia; pętla w łańcuchu nie zawiesza karty.
  const byId = new Map<string, boolean>();
  for (const id of own.keys()) {
    const seen = new Set<string>();
    let at: string | undefined = id;
    let vanish: boolean | undefined;
    while (at !== undefined && vanish === undefined && !seen.has(at)) {
      seen.add(at);
      vanish = own.get(at)?.vanish;
      at = own.get(at)?.basedOn;
    }
    byId.set(id, vanish ?? false);
  }
  const defaults = firstBody(xml, prefixes, 'rPrDefault');
  const defaultsRPr = defaults === null ? null : firstBody(defaults, prefixes, 'rPr');
  return {
    byId,
    paragraphDefault: paragraphDefault !== undefined && byId.get(paragraphDefault) === true,
    characterDefault: characterDefault !== undefined && byId.get(characterDefault) === true,
    docDefault: defaultsRPr !== null && vanishIn(defaultsRPr, prefixes) === true,
  };
}

type HiddenCtx =
  | { kind: 'p'; style: string | null }
  | { kind: 'r'; style: string | null; direct: boolean | undefined; text: boolean }
  | { kind: 'pPr' | 'rPr' | 'change' };

const CTX_OF: Record<string, HiddenCtx['kind'] | undefined> = {
  p: 'p',
  r: 'r',
  pPr: 'pPr',
  rPr: 'rPr',
  pPrChange: 'change',
  rPrChange: 'change',
};

/**
 * Ile ciągłych fragmentów ukrytego tekstu jest w części dokumentu. Run jest ukryty przez `w:vanish`
 * w swoich właściwościach (`w:val="0"` jawnie odkrywa), a bez niego przez styl znaku (`w:rStyle`),
 * styl akapitu (`w:pStyle`, bez niego styl domyślny) albo domyślne właściwości dokumentu.
 * `w:vanish` we właściwościach znaku końca akapitu (`w:pPr/w:rPr`) ukrywa sam znak akapitu i się
 * nie liczy, tak samo dawne formatowanie w śledzonych zmianach. Word traktuje `w:vanish` w dwóch
 * stylach naraz (akapitu i znaku) jak przełącznik, który się znosi; tu taki tekst liczy się jako
 * ukryty, bo fałszywe ostrzeżenie kosztuje mniej niż przeoczone.
 */
function countHidden(xml: string, prefixes: readonly string[], styles: HiddenStyles): number {
  const names = [
    'p',
    'r',
    'pPr',
    'rPr',
    'pPrChange',
    'rPrChange',
    'pStyle',
    'rStyle',
    'vanish',
    't',
  ];
  const tag = new RegExp(
    `<(/?)(${names.map((l) => wmlName(prefixes, l)).join('|')})(?=[\\s/>])([^<>]*)>`,
    'g',
  );
  // Tylko początek tekstu: `\s*[^<\s]` nie cofa się kwadratowo przy długim, niedomkniętym <w:t>.
  const textStart = /\s*[^<\s]/y;
  const styleHidden = (id: string | null, fallback: boolean): boolean =>
    id !== null && styles.byId.has(id) ? styles.byId.get(id) === true : fallback;
  // Stos otwartych elementów, osobno otwarte akapity i liczba otwartych elementów każdego
  // rodzaju: zamknięcie bez otwarcia nie przeszukuje stosu, a uszkodzony plik z tysiącami
  // niedomkniętych znaczników nie kosztuje kwadratowo.
  const stack: HiddenCtx[] = [];
  const paras: Extract<HiddenCtx, { kind: 'p' }>[] = [];
  const open = new Map<HiddenCtx['kind'], number>();
  const push = (ctx: HiddenCtx): void => {
    stack.push(ctx);
    if (ctx.kind === 'p') paras.push(ctx);
    open.set(ctx.kind, (open.get(ctx.kind) ?? 0) + 1);
  };
  let count = 0;
  let prevHidden = false;
  /** Zdejmuje ze stosu wszystko od pozycji `at`, od góry; run rozstrzyga, póki jego akapit stoi niżej. */
  const popTo = (at: number): void => {
    while (stack.length > at) {
      const ctx = stack[stack.length - 1];
      if (ctx.kind === 'r') finish(ctx);
      if (ctx.kind === 'p') paras.pop();
      open.set(ctx.kind, (open.get(ctx.kind) ?? 1) - 1);
      stack.pop();
    }
  };
  const finish = (run: Extract<HiddenCtx, { kind: 'r' }>): void => {
    // run bez tekstu (sam tabulator, przypis, usunięcie) nie przerywa ukrytego fragmentu
    if (!run.text) return;
    const pStyle = paras[paras.length - 1]?.style ?? null;
    const hidden =
      run.direct ??
      (styles.docDefault ||
        styleHidden(pStyle, styles.paragraphDefault) ||
        styleHidden(run.style, styles.characterDefault));
    if (hidden && !prevHidden) count++;
    prevHidden = hidden;
  };
  let m: RegExpExecArray | null;
  while ((m = tag.exec(xml)) !== null) {
    const local = m[2].slice(m[2].indexOf(':') + 1);
    const kind = CTX_OF[local];
    if (m[1]) {
      // zamknięcie: zdejmujemy do pasującego otwarcia (niedomknięte wnętrze też)
      if (!kind || !open.get(kind)) continue;
      let at = stack.length - 1;
      while (stack[at].kind !== kind) at--;
      popTo(at);
      continue;
    }
    const selfClosing = m[3].endsWith('/');
    const top = stack[stack.length - 1];
    const owner = stack[stack.length - 2];
    if (kind === 'p') {
      if (!selfClosing) push({ kind: 'p', style: null });
    } else if (kind === 'r') {
      if (!selfClosing) push({ kind: 'r', style: null, direct: undefined, text: false });
    } else if (kind) {
      if (!selfClosing) push({ kind });
    } else if (local === 'pStyle') {
      if (top?.kind === 'pPr' && owner?.kind === 'p') owner.style = attrOf(m[3], 'val') ?? null;
    } else if (local === 'rStyle' || local === 'vanish') {
      if (top?.kind !== 'rPr' || owner?.kind !== 'r') continue;
      if (local === 'rStyle') owner.style = attrOf(m[3], 'val') ?? null;
      else owner.direct = !VAL_OFF.test(m[3]);
    } else if (local === 't' && !selfClosing && top?.kind === 'r') {
      textStart.lastIndex = tag.lastIndex;
      if (textStart.test(xml)) top.text = true;
    }
  }
  popTo(0); // niedomknięte runy na końcu (uszkodzony plik) też się liczą
  return count;
}

/** Ile elementów `local` ma treść (samozamykające znaczniki zmian akapitu się nie liczą). */
function countWithBody(xml: string, prefixes: readonly string[], local: string): number {
  let n = 0;
  for (const { body } of elements(xml, wmlName(prefixes, local))) if (body !== null) n++;
  return n;
}

// Tekst DrawingML (`<a:t>`) w danych diagramu. `<dgm:t>` też nazywa się „t”, ale zaczyna się od
// znacznika, a nie od tekstu, więc się nie łapie.
const DRAWING_TEXT = new RegExp(`<${ANY}t(?:\\s[^<>]*)?>\\s*[^<\\s]`);

// Właściwości, które wpisuje sam program, a nie człowiek: identyfikatory SharePointa, etykiety
// poufności i domyślny opis z python-docx. Bez tego co drugi plik z systemu miałby fałszywy alarm.
const TECH_PROPERTY = /^(?:ContentTypeId$|MSIP_Label_|_dlc_)/;
const DEFAULT_VALUES = new Set(['generated by python-docx']);

/** Wypełnione pola tytułu, tematu, słów kluczowych i komentarzy w `docProps/core.xml`. */
function countCoreProperties(xml: string): number {
  let n = 0;
  for (const name of ['title', 'subject', 'keywords', 'description']) {
    const m = xml.match(new RegExp(`<${ANY}${name}(?:\\s[^<>]*)?>([^<]*)<`));
    const value = m?.[1].trim() ?? '';
    if (value && !DEFAULT_VALUES.has(value)) n++;
  }
  return n;
}

/** Właściwości niestandardowe z tekstem w `docProps/custom.xml`, bez technicznych. */
function countCustomProperties(xml: string): number {
  const text = new RegExp(`<${ANY}(?:lpwstr|lpstr|bstr)(?:\\s[^<>]*)?>\\s*[^<\\s]`);
  let n = 0;
  for (const { attrs, body } of elements(xml, `${ANY}property`)) {
    const name = attrs.match(/\sname\s*=\s*["']([^"']*)["']/)?.[1] ?? '';
    if (body !== null && !TECH_PROPERTY.test(name) && text.test(body)) n++;
  }
  return n;
}

// Wiersze rozdzielające w polu źródła. Zwykłe słowa bez ramek i kresek: przechodzą przez rdzeń
// bez zmian i nie wyglądają na treść pisma.
const HEADERS_TITLE = 'Nagłówki i stopki';
const NOTES_TITLE = 'Przypisy';

/** Części dopisywane do pola, w stałej kolejności: nagłówki, stopki, przypisy dolne i końcowe. */
const TEXT_PARTS = [
  { name: /^word\/header(\d*)\.xml$/, root: 'hdr', note: null },
  { name: /^word\/footer(\d*)\.xml$/, root: 'ftr', note: null },
  { name: /^word\/footnotes\.xml$/, root: 'footnotes', note: 'footnote' },
  { name: /^word\/endnotes\.xml$/, root: 'endnotes', note: 'endnote' },
] as const;

/**
 * Spis części dokumentu poza treścią główną razem z tekstem nagłówków, stopek i przypisów. Rzuca
 * FileReadError, gdy plik nie jest poprawnym ZIP-em albo nie da się odczytać treści głównej.
 */
export function inventoryDocx(buf: Uint8Array): DocxInventory {
  const entries = docxEntries(buf);
  const unread = new Set<string>();
  let budget = MAX_XML_BYTES;
  /** Treść części albo null; nieudaną część zapisuje w `unread` pod nazwą `what`. */
  const read = (e: ZipEntry, what: string): string | null => {
    const limit = budget;
    try {
      const xml = readDocxPart(buf, e, limit);
      budget -= Math.min(budget, Math.max(xml.length, e.originalSize));
      return xml;
    } catch {
      // Rozpakowanie przerwane w połowie też kosztowało: bez odliczenia tysiąc wpisów
      // z uszkodzonym końcem omijałby wspólny limit. Wpis odrzucony od razu nic nie kosztuje.
      if (e.originalSize <= limit) budget -= Math.min(budget, e.originalSize + 1024);
      unread.add(what);
      return null;
    }
  };
  const inv: DocxInventory = {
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

  // Najpierw części, których tekst idzie do pola: wspólny limit ma starczyć przede wszystkim im.
  // Kolejność z nazw, a nie z ZIP-a (header2 przed header10), żeby ten sam dokument dawał ten sam
  // tekst niezależnie od programu, który go zapisał.
  const bodies: { xml: string; prefixes: string[] }[] = [];
  const headers = new Map<string, string>(); // tekst bez różnic w odstępach → tekst
  const notes: string[] = [];
  for (const { name, root, note } of TEXT_PARTS) {
    const what = note ? 'przypisów' : 'nagłówków i stopek';
    const found = entries
      .map((e) => ({ e, m: name.exec(e.name) }))
      .filter(({ m }) => m !== null)
      .sort((a, b) => Number(a.m?.[1] ?? 0) - Number(b.m?.[1] ?? 0));
    for (const { e } of found) {
      const xml = read(e, what);
      if (xml === null || xml.trim() === '') continue;
      const declared = wmlPrefixes(xml);
      const prefixes = declared ?? ['w'];
      const texts = note ? noteTexts(xml, prefixes, note) : [wmlText(xml, prefixes)];
      // Część urwana w połowie albo bez deklaracji przestrzeni nazw: bierzemy to, co się dało,
      // i mówimy, że odczyt jest niepełny.
      if (!hasWholeRoot(xml, root) || (!declared && !texts.some(Boolean))) unread.add(what);
      if (note) {
        for (const t of texts) notes.push(t);
      } else {
        const key = texts[0].replace(/\s+/g, ' ');
        // Word trzyma osobny nagłówek dla każdej sekcji, zwykle z tym samym tekstem.
        if (headers.has(key)) continue;
        if (key) headers.set(key, texts[0]);
      }
      bodies.push({ xml, prefixes });
    }
  }
  inv.headersFooters = headers.size;
  inv.notes = notes.length;
  // Pusty wiersz między częściami: rdzeń łączy przez zwykły koniec wiersza imię z nazwiskiem
  // i grupy cyfr w numer, a sąsiednie przypisy nie mają ze sobą nic wspólnego.
  const sections: string[] = [];
  if (headers.size) sections.push(`${HEADERS_TITLE}\n${[...headers.values()].join('\n\n')}`);
  if (notes.length) sections.push(`${NOTES_TITLE}\n${notes.join('\n\n')}`);
  inv.appendix = sections.join('\n\n');

  let documentEntry: ZipEntry | undefined;
  let stylesEntry: ZipEntry | undefined;
  for (const e of entries) {
    const name = e.name;
    if (name.endsWith('/')) continue; // katalog
    if (name.startsWith('word/media/')) inv.images++;
    else if (name.startsWith('word/embeddings/')) inv.embeddings++;
    else if (name === 'word/comments.xml') {
      const xml = read(e, 'komentarzy');
      if (xml) inv.comments += [...elements(xml, wmlName(prefixOf(xml), 'comment'))].length;
    } else if (/^word\/diagrams\/data\d*\.xml$/.test(name)) {
      if (DRAWING_TEXT.test(read(e, 'diagramów SmartArt') ?? '')) inv.diagrams++;
    } else if (name === 'docProps/core.xml')
      inv.properties += countCoreProperties(read(e, 'właściwości dokumentu') ?? '');
    else if (name === 'docProps/custom.xml')
      inv.properties += countCustomProperties(read(e, 'właściwości dokumentu') ?? '');
    else if (name === 'word/styles.xml') stylesEntry = e;
    else if (name === 'word/document.xml') documentEntry = e;
  }
  // Na końcu to, co zależy od stylów (ukrycie stylem), bo ZIP bywa w dowolnej kolejności.
  if (documentEntry) {
    const xml = readDocxPart(buf, documentEntry);
    bodies.push({ xml, prefixes: prefixOf(xml) });
  }
  const stylesXml = stylesEntry ? read(stylesEntry, 'stylów') : null;
  const styles = stylesXml ? hiddenStyles(stylesXml) : NO_HIDDEN_STYLES;
  for (const { xml, prefixes } of bodies) {
    inv.hidden += countHidden(xml, prefixes, styles);
    inv.insertions += countWithBody(xml, prefixes, 'ins');
    inv.deletions += countWithBody(xml, prefixes, 'del');
    inv.altChunks += [...elements(xml, wmlName(prefixes, 'altChunk'))].length;
  }
  inv.unread = [...unread];
  return inv;
}

/** Niezerowe pozycje spisu w dopełniaczu, do zdania „Parawan nie czyta: …”. */
function skippedList(inv: DocxInventory): string[] {
  const skipped = [
    [inv.comments, 'komentarzy'],
    [inv.diagrams, 'diagramów SmartArt'],
    [inv.images, 'obrazów'],
    [inv.embeddings, 'obiektów osadzonych'],
    [inv.altChunks, 'fragmentów wstawionych z innych plików'],
    [inv.deletions, 'fragmentów usuniętych w śledzonych zmianach'],
    [inv.properties, 'właściwości dokumentu'],
  ] as const;
  return skipped.filter(([n]) => n > 0).map(([n, what]) => `${what} (${n})`);
}

/** Co dopisano do pola za treścią główną, np. „nagłówki i stopki (2) oraz przypisy (3)”. */
function addedList(inv: DocxInventory): string {
  const added = [
    [inv.headersFooters, 'nagłówki i stopki'],
    [inv.notes, 'przypisy'],
  ] as const;
  return added
    .filter(([n]) => n > 0)
    .map(([n, what]) => `${what} (${n})`)
    .join(' oraz ');
}

/** Zdanie o częściach, których nie dało się odczytać, ze spacją na początku, albo pusty napis. */
function unreadNote(inv: DocxInventory): string {
  if (!inv.unread.length) return '';
  return (
    ` Nie udało się odczytać w całości: ${inv.unread.join(', ')}. ` +
    'Ta część pliku jest uszkodzona albo zbyt duża.'
  );
}

// Word przy otwarciu wstawia te fragmenty do treści, a przy zapisie zapisuje je już jako zwykłe
// akapity (sprawdzone na plikach w stylu html-docx-js i OpenXML SDK), więc jest prosta droga,
// żeby Parawan je przeczytał.
const ALT_CHUNK_HINT =
  ' Wstawione fragmenty wyglądają w Wordzie jak zwykły tekst. Gdy zapiszesz tam dokument ponownie, ' +
  'Parawan je przeczyta.';

const SCAN_HINT =
  ' Jeśli to skan, wklej tekst ręcznie, bo rozpoznawanie tekstu ze skanów (OCR) nie jest obsługiwane.';

/**
 * Dopisek po wczytaniu DOCX: co dopisano za treścią główną, czego Parawan nie przeczytał (tylko
 * niezerowe pozycje) i w osobnym wierszu ukryty tekst, który jest w polu źródła. Ostrzeżenie
 * i zdanie o tym, co sprawdzono, w jednym akapicie kończyły się słowem „sprawdzony” i osłabiały
 * ostrzeżenie. Pusty napis, gdy nie ma o czym mówić. `null` znaczy, że spisu nie udało się zrobić,
 * i wtedy też trzeba o tym powiedzieć, a nie milczeć. `emptyBody`: w treści głównej nie było
 * tekstu, w polu są same dopisane części.
 */
export function docxInventoryNote(inv: DocxInventory | null, emptyBody = false): string {
  const review = 'Przejrzyj je przed publikacją albo publikuj nowy dokument zapisany z wyniku.';
  if (!inv) {
    return (
      'Wczytano treść główną dokumentu. Parawan nie sprawdził, czy plik ma też nagłówki, ' +
      `stopki, przypisy albo komentarze. ${review}`
    );
  }
  const list = skippedList(inv);
  const added = addedList(inv);
  const unread = unreadNote(inv);
  const out: string[] = [];
  if (added || list.length || unread) {
    const intro = emptyBody
      ? `W treści głównej dokumentu nie ma tekstu. Wczytano tylko ${added}.`
      : added
        ? `Wczytano treść główną dokumentu, a na końcu dopisano ${added}.`
        : 'Wczytano treść główną dokumentu.';
    const skipped = list.length ? ` Parawan nie czyta: ${list.join(', ')}.` : '';
    const alt = inv.altChunks > 0 ? ALT_CHUNK_HINT : '';
    const scan = emptyBody && inv.images + inv.embeddings > 0 ? SCAN_HINT : '';
    out.push(`${intro}${skipped}${unread}${skipped || unread ? ` ${review}` : ''}${alt}${scan}`);
  }
  if (inv.hidden > 0) {
    // Nie „został sprawdzony”: to brzmiało jak uspokojenie, a ukryte zdanie stoi w wyniku jak
    // każde inne i trafi do publikacji, choć w oryginale nikt go nie widział.
    const h = inv.hidden;
    out.push(
      `Dokument ma ukryty tekst (${h} ${plural(h, 'fragment', 'fragmenty', 'fragmentów')}). ` +
        'W polu źródła i w wyniku widać go jak zwykły tekst. Usuń go, jeśli nie ma trafić do publikacji.',
    );
  }
  return out.join('\n');
}

/**
 * Błąd dla DOCX, z którego nie ma czego wczytać: bez tekstu w treści głównej, nagłówkach, stopkach
 * i przypisach. Zwykłe „Plik jest pusty” jest nieprawdą, gdy plik to skan wklejony do Worda jako
 * obraz albo dane stoją w komentarzu, a urzędnik uznałby taki plik za czysty. `null`, gdy w pliku
 * naprawdę nic nie ma i wystarczy „Plik jest pusty”.
 */
export function docxEmptyBodyError(inv: DocxInventory | null): string | null {
  const intro = 'W treści głównej dokumentu nie ma tekstu.';
  if (!inv) {
    return (
      `${intro} Parawan nie sprawdził, czy plik ma nagłówki, stopki, przypisy albo komentarze, ` +
      'więc przejrzyj go w Wordzie przed publikacją.'
    );
  }
  const list = skippedList(inv);
  const unread = unreadNote(inv);
  if (!list.length && !unread) return null;
  const skipped = list.length
    ? ` Plik nie jest jednak pusty, Parawan nie czyta w nim: ${list.join(', ')}.`
    : '';
  const scan = inv.images + inv.embeddings > 0 ? SCAN_HINT : '';
  const alt = inv.altChunks > 0 ? ALT_CHUNK_HINT : '';
  return `${intro}${skipped}${unread} Przejrzyj je w Wordzie przed publikacją.${alt}${scan}`;
}

export interface DocxContent {
  /** Treść główna, a za nią nagłówki, stopki i przypisy; pusty napis, gdy nigdzie nie ma tekstu. */
  text: string;
  /** Dopisek do pokazania po wczytaniu albo pusty napis. */
  note: string;
  /** Komunikat, gdy `text` jest pusty, a plik nie; `null`, gdy wystarczy „Plik jest pusty”. */
  emptyError: string | null;
}

/**
 * Cały plik .docx do pola źródła. Rzuca FileReadError tylko wtedy, gdy nie da się odczytać treści
 * głównej: problem z inną częścią trafia do dopisku.
 */
export function readDocx(buf: Uint8Array): DocxContent {
  const body = extractDocxText(buf);
  let inv: DocxInventory | null = null;
  try {
    inv = inventoryDocx(buf);
  } catch {
    // treść i tak wczytujemy, a dopisek powie, że reszty nie sprawdzono
  }
  return {
    text: [body, inv?.appendix].filter(Boolean).join('\n\n'),
    note: docxInventoryNote(inv, body === ''),
    emptyError: docxEmptyBodyError(inv),
  };
}
