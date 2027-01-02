// Ścieżki błędów na gotowym pliku: wczytywanie (uszkodzony, pusty, za duży, nieobsługiwany,
// nieczytelny plik, kilka plików naraz) i kopiowanie zablokowane przez przeglądarkę. Przy każdym
// błędzie urzędnik ma dostać komunikat po polsku, a poprzedni tekst i wynik mają zostać na ekranie.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  EXAMPLE_PESEL,
  FIXTURES,
  PISMO_PESEL,
  launch,
  makeDocx,
  resultText,
  withApp,
} from './helpers.mjs';

/** @type {import('playwright').Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

const SOURCE = `Wnioskodawca: Jan Kowalski, PESEL ${PISMO_PESEL}.`;
const RESULT = 'Wnioskodawca: [IMIĘ I NAZWISKO], PESEL [PESEL].';

const NOT_DOCX = 'Nie udało się odczytać pliku. To nie wygląda na poprawny dokument Word (.docx).';
const NOT_PDF = 'Nie udało się odczytać pliku: to nie wygląda na poprawny PDF.';
const EMPTY = 'Plik jest pusty: nie zawiera tekstu do anonimizacji.';
const TOO_BIG = 'Plik jest zbyt duży (limit 50 MB). Podziel go na mniejsze części.';
const UNREADABLE =
  'Część znaków w pliku jest nieczytelna, więc maskowanie może być niepełne. Sprawdź wynik.';
const unsupported = (ext) =>
  `Tego pliku (.${ext}) nie da się odczytać jako tekstu. Parawan czyta pliki tekstowe ` +
  '(TXT, MD, CSV i podobne), DOCX, ODT i PDF. Dokument z innego programu zapisz jako .docx ' +
  'albo PDF i wczytaj ponownie.';
const onlyOneOf = (n) =>
  `Wczytano tylko jeden z ${n} upuszczonych plików. Pozostałe upuść osobno, po jednym.`;

/** Tekst błędu widocznego na ekranie, pusty napis, gdy błędu nie widać. */
const shownError = async (page) =>
  (await page.locator('#app-error').isVisible())
    ? ((await page.locator('#app-error').textContent()) ?? '')
    : '';

/** Czeka na dokładnie ten komunikat błędu; po czasie pokazuje, co stoi w jego miejscu. */
async function expectError(page, expected, what) {
  await page
    .waitForFunction((m) => {
      const el = document.getElementById('app-error');
      return !el.hidden && el.textContent === m;
    }, expected)
    .catch(() => {});
  assert.equal(await shownError(page), expected, what);
}

/** Wpisuje SOURCE i czeka na wynik, który ma przetrwać błąd. */
async function typeSource(app) {
  await app.page.locator('#input').fill(SOURCE);
  await app.waitForOutput('[PESEL]');
  await expectSourceKept(app, 'przed próbą');
}

/** Pole źródła i wynik są takie jak po typeSource(). */
async function expectSourceKept(app, what) {
  assert.equal(await app.page.locator('#input').inputValue(), SOURCE, `pole źródła: ${what}`);
  assert.equal(
    await app.page.evaluate(() => document.getElementById('print-out').textContent.trim()),
    RESULT,
    `wynik do druku: ${what}`,
  );
  const out = await app.output();
  assert.ok(out.includes(RESULT), `wynik na ekranie: ${what}:\n${out}`);
}

/** Po próbie przycisk wczytywania wraca do pracy, a wynik nie jest oznaczony jako zajęty. */
async function expectIdle(page, what) {
  const state = await page.evaluate(() => {
    const btn = document.getElementById('load-file');
    return {
      disabled: btn.disabled,
      busy: btn.classList.contains('busy'),
      label: document.getElementById('load-file-label').textContent,
      ariaBusy: document.getElementById('output').getAttribute('aria-busy'),
    };
  });
  assert.deepEqual(
    state,
    { disabled: false, busy: false, label: 'Wczytaj plik', ariaBusy: null },
    `przycisk wczytywania po błędzie: ${what}`,
  );
}

const pick = (page, name, buffer) =>
  page
    .locator('#file-input')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) });

/**
 * Wczytuje po kolei pliki z błędem [nazwa, bajty, komunikat] na istniejący tekst i sprawdza po
 * każdym komunikat, pole źródła, wynik i przycisk.
 */
async function expectRejected(app, cases) {
  const { page } = app;
  await typeSource(app);
  for (const [name, buffer, message] of cases) {
    // Dwa pliki mogą dać ten sam komunikat, więc znacznik odróżnia nowy błąd od poprzedniego.
    await page.evaluate(() => {
      document.getElementById('app-error').textContent = '(komunikat sprzed wczytania)';
    });
    await pick(page, name, buffer);
    await expectError(page, message, name);
    await expectSourceKept(app, name);
    await expectIdle(page, name);
  }
}

/**
 * Upuszcza pliki na pole, jak z Eksploratora. `size` daje plik z samych zer utworzony na stronie:
 * Playwright nie przyjmuje w setInputFiles bufora ponad 50 MB.
 * @param {import('playwright').Page} page
 * @param {{ name: string, text?: string, size?: number }[]} files
 */
async function drop(page, files) {
  const dataTransfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) {
      dt.items.add(new File([f.size ? new Uint8Array(f.size) : (f.text ?? '')], f.name));
    }
    return dt;
  }, files);
  for (const type of ['dragenter', 'dragover', 'drop'])
    await page.locator('#input').dispatchEvent(type, { dataTransfer });
  await dataTransfer.dispose();
}

/** PDF z jedną stroną o treści `content`; `trailer` i `extra` pozwalają dodać słownik /Encrypt. */
function makePdf(content, { trailer = '', extra = [] } = {}) {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...extra,
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj${body}endobj\n`;
    return at;
  });
  const xref = out.length;
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`;
  out += `trailer<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${xref}\n%%EOF`;
  return strToU8(out, true);
}

/* ── Wczytywanie pliku ── */

test('uszkodzony DOCX: komunikat po polsku, poprzedni tekst i wynik zostają', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const docx = makeDocx([`Na wniosek Pana Tomasza Wierzbickiego, PESEL ${EXAMPLE_PESEL}.`]);
    const cut = docx.slice(0, Math.floor(docx.length / 2));
    // Spis treści ZIP-a jest cały, a strumień word/document.xml zamazany.
    const garbled = Buffer.from(docx);
    const name = 'word/document.xml';
    const data = garbled.indexOf(name) + name.length;
    garbled.fill(0xff, data, data + 40);
    const locked = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.from('EncryptedPackage', 'utf16le'),
    ]);
    await expectRejected(app, [
      ['uciety.docx', cut, NOT_DOCX],
      ['zamazany.docx', garbled, NOT_DOCX],
      ['tekst.docx', strToU8('to nie jest archiwum'), NOT_DOCX],
      [
        'arkusz.docx',
        zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') }),
        'Ten plik nie jest dokumentem Word (.docx).',
      ],
      [
        'z-haslem.docx',
        locked,
        'Ten dokument jest chroniony hasłem. Zdejmij hasło w Wordzie, zapisz plik i wczytaj go ponownie.',
      ],
    ]);
  });
});

test('uszkodzony ODT, ODT z hasłem i inny ZIP: komunikat po polsku, poprzedni tekst i wynik zostają', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const pismo = readFileSync(path.join(FIXTURES, 'pismo.odt'));
    const broken =
      'Nie udało się odczytać pliku. Dokument .odt jest uszkodzony albo to plik innego rodzaju.';
    const locked = zipSync({
      'META-INF/manifest.xml': strToU8(
        '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
          '<manifest:file-entry manifest:full-path="content.xml"><manifest:encryption-data/>' +
          '</manifest:file-entry></manifest:manifest>',
      ),
      'content.xml': Uint8Array.from([0x9d, 0x01, 0xfe, 0x33]),
    });
    await expectRejected(app, [
      ['uciety.odt', pismo.subarray(0, Math.floor(pismo.length / 2)), broken],
      ['tekst.odt', strToU8('to nie jest archiwum'), broken],
      [
        'inny.odt',
        zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') }),
        'Ten plik nie jest dokumentem tekstowym LibreOffice (.odt).',
      ],
      [
        'z-haslem.odt',
        locked,
        'Ten dokument jest chroniony hasłem. Zdejmij hasło w LibreOffice, zapisz plik i wczytaj go ponownie.',
      ],
    ]);
  });
});

test('uszkodzony PDF, PDF z hasłem i skan bez tekstu: komunikat po polsku, poprzedni tekst i wynik zostają', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const pismo = readFileSync(path.join(FIXTURES, 'pismo.pdf'));
    const id = `<${'ab'.repeat(16)}>`;
    const key = `<${'ab'.repeat(32)}>`;
    const locked = makePdf(`BT /F1 12 Tf 72 720 Td (PESEL ${EXAMPLE_PESEL}) Tj ET`, {
      trailer: `/Encrypt 6 0 R/ID[${id}${id}]`,
      extra: [`<</Filter/Standard/V 1/R 2/O${key}/U${key}/P -4>>`],
    });
    await expectRejected(app, [
      ['uciety.pdf', pismo.subarray(0, Math.floor(pismo.length / 2)), NOT_PDF],
      ['tekst.pdf', strToU8('to nie jest PDF'), NOT_PDF],
      [
        'z-haslem.pdf',
        locked,
        'Ten PDF jest zabezpieczony hasłem. Zdejmij hasło i spróbuj ponownie.',
      ],
      [
        'skan.pdf',
        makePdf('0 0 10 10 re f'),
        'Ten PDF nie ma warstwy tekstowej, to pewnie skan. Rozpoznawanie tekstu ze skanów ' +
          '(OCR) nie jest obsługiwane, wklej tekst ręcznie.',
      ],
    ]);
  });
});

test('pusty plik i nieobsługiwany format: komunikat po polsku, poprzedni tekst i wynik zostają', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0];
    await expectRejected(app, [
      ['zero-bajtow.txt', [], EMPTY],
      ['zero-bajtow.docx', [], EMPTY],
      ['same-odstepy.txt', strToU8(' \r\n\t\r\n'), EMPTY],
      ['sam-bom-utf16.txt', [0xff, 0xfe], EMPTY],
      ['stary.doc', ole, unsupported('doc')],
      ['zero-bajtow.odt', [], EMPTY],
      ['arkusz.ods', zipSync({ mimetype: strToU8('x') }), unsupported('ods')],
      [
        'zdjecie.jpg',
        [0xff, 0xd8, 0xff, 0xe0, 0, 0x10],
        'To jest obraz, a Parawan czyta tylko tekst. Rozpoznawanie tekstu ze zdjęć i skanów ' +
          '(OCR) nie jest obsługiwane, wklej tekst ręcznie.',
      ],
    ]);
  });
});

test('plik ponad 50 MB: odrzucony bez czytania z dysku, plik równo 50 MB jest czytany', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    await typeSource(app);
    await page.evaluate(() => {
      window.__parawanReads = 0;
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        window.__parawanReads++;
        return read.call(this);
      };
    });
    const reads = () => page.evaluate(() => window.__parawanReads);
    const limit = 50 * 1024 * 1024;
    await drop(page, [{ name: 'rejestr.txt', size: limit + 1 }]);
    await expectError(page, TOO_BIG, '50 MB i 1 bajt');
    // Limit chroni kartę przed zamrożeniem tylko wtedy, gdy działa przed wczytaniem do pamięci.
    assert.equal(await reads(), 0, 'za duży plik został wczytany do pamięci');
    await expectSourceKept(app, '50 MB i 1 bajt');
    await expectIdle(page, '50 MB i 1 bajt');
    // Równo na granicy plik przechodzi dalej: odpada dopiero na treści (same zera).
    await drop(page, [{ name: 'rejestr.txt', size: limit }]);
    await expectError(page, unsupported('txt'), 'równo 50 MB');
    assert.equal(await reads(), 1);
    await expectSourceKept(app, 'równo 50 MB');
  });
});

test('błąd odczytu z dysku: ogólny komunikat bez angielskiego tekstu wyjątku, następny plik się wczytuje', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    await typeSource(app);
    // Tak Chromium odrzuca odczyt pliku zmienionego albo usuniętego po wybraniu (dysk sieciowy).
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        Blob.prototype.arrayBuffer = read;
        return Promise.reject(
          new DOMException('The requested file could not be read', 'NotReadableError'),
        );
      };
    });
    const text = strToU8(`Na wniosek Pana Tomasza Wierzbickiego, PESEL ${EXAMPLE_PESEL}.`);
    await pick(page, 'pismo.txt', text);
    await expectError(page, 'Nie udało się odczytać pliku.', 'pismo.txt');
    await expectSourceKept(app, 'pismo.txt');
    await expectIdle(page, 'pismo.txt');
    // ten sam plik wybrany drugi raz: błąd znika, tekst się zmienia, „Cofnij” oddaje poprzedni
    await pick(page, 'pismo.txt', text);
    await page.waitForFunction(() =>
      document.getElementById('input').value.includes('Wierzbickiego'),
    );
    assert.equal(await shownError(page), '', 'błąd został po udanym wczytaniu');
    await page.getByRole('button', { name: 'Cofnij' }).click();
    await expectSourceKept(app, 'po „Cofnij”');
  });
});

test('błąd wczytywania nie zabiera „Cofnij” po „Wyczyść”, a edycja zamyka błąd', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    await typeSource(app);
    await page.locator('#clear').click();
    assert.equal(await page.locator('#input').inputValue(), '');
    await pick(page, 'uszkodzony.docx', strToU8('to nie jest archiwum'));
    await expectError(page, NOT_DOCX, 'uszkodzony.docx');
    await page.getByRole('button', { name: 'Cofnij' }).click();
    await expectSourceKept(app, 'po „Cofnij”');
    assert.equal(await shownError(page), '', 'błąd został po „Cofnij”');

    await pick(page, 'uszkodzony.docx', strToU8('to nie jest archiwum'));
    await expectError(page, NOT_DOCX, 'uszkodzony.docx drugi raz');
    await page.locator('#input').press('Control+End');
    await page.keyboard.type(' x');
    assert.equal(await shownError(page), '', 'błąd został po edycji tekstu');
    assert.equal(await page.locator('#input').inputValue(), `${SOURCE} x`);
  });
});

test('nieczytelne znaki w pliku: tekst wczytany i zasłonięty, ostrzeżenie o niepełnym maskowaniu', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    const text = `Jan Kowalski \uFFFD PESEL ${PISMO_PESEL}`;
    await pick(page, 'pismo.txt', strToU8(text));
    await expectError(page, UNREADABLE, 'znak U+FFFD w UTF-8');
    assert.equal(await page.locator('#input').inputValue(), text);
    await app.waitForOutput('[PESEL]');
    const out = await resultText(app);
    assert.ok(!out.includes(PISMO_PESEL), `numer PESEL przeszedł do wyniku:\n${out}`);
    assert.equal(
      await shownError(page),
      UNREADABLE,
      'ostrzeżenie zniknęło bez udziału użytkownika',
    );

    // UTF-16 ucięty w połowie znaku: ostatnia litera ginie, więc też ostrzeżenie
    const utf16 = Buffer.from(`\uFEFFPESEL ${PISMO_PESEL}, Nowak`, 'utf16le');
    await page.locator('#clear').click();
    assert.equal(await shownError(page), '', 'ostrzeżenie zostało po „Wyczyść”');
    await pick(page, 'uciety.txt', utf16.subarray(0, utf16.length - 1));
    await expectError(page, UNREADABLE, 'ucięty UTF-16');
    assert.equal(await page.locator('#input').inputValue(), `PESEL ${PISMO_PESEL}, Nowa\uFFFD`);

    // Jeden zły bajt w UTF-8: polskie litery w reszcie pliku zostają, więc nazwisko jest zakryte
    const utf8 = Buffer.from(`Najemca: Łukasz Wójcik, PESEL ${PISMO_PESEL}, Łódź, ul. Ł`);
    await page.locator('#clear').click();
    await pick(page, 'uciety-utf8.txt', utf8.subarray(0, utf8.length - 1));
    await expectError(page, UNREADABLE, 'ucięty UTF-8');
    assert.equal(
      await page.locator('#input').inputValue(),
      `Najemca: Łukasz Wójcik, PESEL ${PISMO_PESEL}, Łódź, ul. \uFFFD`,
    );
    await app.waitForOutput('[PESEL]');
    const cut = await resultText(app);
    assert.ok(!/Łukasz|Wójcik/.test(cut), `nazwisko przeszło do wyniku:\n${cut}`);
  });
});

test('kilka upuszczonych plików: wczytany pierwszy, komunikat o pozostałych nie zastępuje ostrzeżenia', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    const second = {
      name: 'drugi.txt',
      text: `Pan Tomasz Wierzbicki, PESEL ${EXAMPLE_PESEL}.`,
    };
    await drop(page, [{ name: 'pierwszy.txt', text: SOURCE }, second]);
    await expectError(page, onlyOneOf(2), 'dwa pliki');
    await app.waitForOutput('[PESEL]');
    await expectSourceKept(app, 'pierwszy z dwóch plików');

    const broken = `Jan Kowalski \uFFFD PESEL ${PISMO_PESEL}`;
    await drop(page, [{ name: 'pierwszy.txt', text: broken }, second, second]);
    await expectError(page, `${UNREADABLE} ${onlyOneOf(3)}`, 'trzy pliki, pierwszy nieczytelny');
    assert.equal(await page.locator('#input').inputValue(), broken);
  });
});

test('kilka upuszczonych plików, pierwszy uszkodzony: widać przyczynę, tekst bez zmian', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    await typeSource(app);
    await drop(page, [
      { name: 'pierwszy.docx', text: 'to nie jest archiwum' },
      { name: 'drugi.txt', text: `Pan Tomasz Wierzbicki, PESEL ${EXAMPLE_PESEL}.` },
    ]);
    await page.locator('#app-error').waitFor({ state: 'visible' });
    // Tylko początek: dalszy ciąg mówi dziś „Wczytano tylko jeden z 2”, choć nie wczytano żadnego.
    const error = await shownError(page);
    assert.ok(error.startsWith(NOT_DOCX), error);
    await expectSourceKept(app, 'pierwszy plik uszkodzony');
  });
});

/* ── Kopiowanie zablokowane przez przeglądarkę ── */

/**
 * Schowek odrzuca zapis (zasada firmowa, brak uprawnienia), a execCommand('copy') zwraca
 * `fallback`. Tekst zaznaczony w chwili execCommand trafia do window.__parawanFallback.
 */
const blockedClipboard = (fallback) => ({
  prepare: (context) =>
    context.addInitScript((ok) => {
      window.__parawanFallback = [];
      const clipboard = {
        writeText: () =>
          Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')),
      };
      Object.defineProperty(Navigator.prototype, 'clipboard', {
        get: () => clipboard,
        configurable: true,
      });
      Document.prototype.execCommand = (command) => {
        const el = document.activeElement;
        window.__parawanFallback.push([
          command,
          el.value?.slice(el.selectionStart, el.selectionEnd),
        ]);
        return ok;
      };
    }, fallback),
});

const fallbackCalls = (page) => page.evaluate(() => window.__parawanFallback.splice(0));

/** Nic nie mówi o sukcesie, a po próbie nie zostaje ukryte pole ani zgubiony fokus. */
async function expectNotCopied(page, { label, idle, focus, what }) {
  assert.equal(await page.locator(label).textContent(), idle, `przycisk: ${what}`);
  // announce() odzywa się z opóźnieniem, więc najpierw mija sekunda zegara strony
  await page.clock.runFor(1000);
  assert.equal(await page.locator('#sr-status').textContent(), '', `czytnik ekranu: ${what}`);
  const state = await page.evaluate(() => ({
    focus: document.activeElement?.id,
    leftovers: document.querySelectorAll('body > textarea').length,
  }));
  assert.deepEqual(state, { focus, leftovers: 0 }, what);
}

test('„Kopiuj” zablokowane: komunikat jak skopiować ręcznie, tekst i wynik zostają', async (t) => {
  await withApp(
    browser,
    t,
    '',
    async (app) => {
      const { page } = app;
      await typeSource(app);
      const manual = 'Kopiowanie zablokowane przez przeglądarkę: zaznacz wynik i naciśnij Ctrl+C.';
      await page.locator('#copy').click();
      await expectError(page, manual, 'przycisk „Kopiuj”');
      await expectNotCopied(page, {
        label: '#copy-label',
        idle: 'Kopiuj',
        focus: 'copy',
        what: 'przycisk „Kopiuj”',
      });
      assert.deepEqual(await fallbackCalls(page), [['copy', RESULT]]);
      await expectSourceKept(app, 'po zablokowanym „Kopiuj”');

      // w polu edycja zamyka błąd, a skrót z klawiatury pokazuje go znowu i nie gubi kursora
      await page.locator('#input').fill(`${SOURCE} `);
      assert.equal(await shownError(page), '', 'błąd kopiowania został po edycji');
      await page.locator('#input').fill(SOURCE);
      await page.locator('#input').press('Control+Enter');
      await expectError(page, manual, 'Ctrl+Enter');
      await expectNotCopied(page, {
        label: '#copy-label',
        idle: 'Kopiuj',
        focus: 'input',
        what: 'Ctrl+Enter',
      });
      await expectSourceKept(app, 'po zablokowanym Ctrl+Enter');

      // W „Porównaniu” na ekranie stoją przekreślone oryginały, więc ręczne Ctrl+C zabrałoby dane
      // osobowe: komunikat najpierw każe przejść do widoku „Wynik”.
      await page.getByRole('button', { name: 'Porównanie', exact: true }).click();
      assert.ok((await app.output()).includes(PISMO_PESEL), 'widok „Porównanie” bez oryginału');
      await page.locator('#copy').click();
      await expectError(
        page,
        'Kopiowanie zablokowane przez przeglądarkę: przełącz na widok „Wynik”, zaznacz tekst i naciśnij Ctrl+C.',
        '„Kopiuj” w widoku „Porównanie”',
      );
      const out = await resultText(app);
      assert.ok(!out.includes(PISMO_PESEL), `numer PESEL w widoku „Wynik”:\n${out}`);
    },
    blockedClipboard(false),
  );
});

test('„Kopiuj adnotację” i „Kopiuj protokół” zablokowane: komunikat zamiast „Skopiowano”', async (t) => {
  await withApp(
    browser,
    t,
    '',
    async (app) => {
      const { page } = app;
      await typeSource(app);
      await page.locator('#publikacja > summary').click();
      for (const [id, idle] of [
        ['pub-copy-ann', 'Kopiuj adnotację'],
        ['pub-copy-prot', 'Kopiuj protokół'],
      ]) {
        await page.locator('#app-error').evaluate((el) => {
          el.hidden = true;
        });
        await page.locator(`#${id}`).click();
        await page.locator('#app-error').waitFor({ state: 'visible' });
        const error = await shownError(page);
        // Bez rady na końcu: protokołu nie widać na ekranie, więc „zaznacz tekst” nic tam nie daje.
        assert.ok(error.startsWith('Kopiowanie zablokowane przez przeglądarkę: '), error);
        await expectNotCopied(page, { label: `#${id}-label`, idle, focus: id, what: idle });
        const calls = await fallbackCalls(page);
        assert.equal(calls.length, 1, idle);
        assert.ok(!calls[0][1].includes(PISMO_PESEL), `numer PESEL w tekście „${idle}”`);
      }
      await expectSourceKept(app, 'po zablokowanym kopiowaniu adnotacji i protokołu');
    },
    blockedClipboard(false),
  );
});

test('schowek odrzuca zapis, a starsza metoda działa: skopiowany sam wynik, bez błędu, także z „Porównania”', async (t) => {
  await withApp(
    browser,
    t,
    '',
    async (app) => {
      const { page } = app;
      await typeSource(app);
      for (const view of ['Wynik', 'Porównanie']) {
        await page.getByRole('button', { name: view, exact: true }).click();
        await page.locator('#sr-status').evaluate((el) => {
          el.textContent = '';
        });
        await page.locator('#copy').click();
        await page.locator('#sr-status').getByText('Skopiowano wynik do schowka.').waitFor();
        assert.deepEqual(await fallbackCalls(page), [['copy', RESULT]], `widok „${view}”`);
        assert.equal(await shownError(page), '', `widok „${view}”`);
      }
    },
    blockedClipboard(true),
  );
});
