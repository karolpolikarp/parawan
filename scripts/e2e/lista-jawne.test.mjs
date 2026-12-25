// Lista „Zostaw jawne” (keep-list.ts) na gotowym pliku: wartość z listy jest jawna na ekranie
// i w każdym wyjściu, licznik przy wyniku zgadza się z liczbą odsłoniętych miejsc, wyłączenie listy
// znów ją zakrywa, a w localStorage nie przybywa żaden klucz. Każdy test przez withApp(), więc po nim
// obowiązuje kontrola sieci, CSP, śladów w pamięci i błędów z helpers.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { BROWSER, FIXTURES, launch, withApp } from './helpers.mjs';

/** @type {import('playwright').Browser} */
let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser?.close();
});

const DECYZJA = readFileSync(path.join(FIXTURES, 'decyzja.txt'), 'utf8');
const WOJT = 'Sławomir Kędzierski';
const MAIL = 'j.malec@brzozowawola.pl';

/** @param {import('playwright').Page} page */
async function paste(page, text, needle = '[PESEL]') {
  await page.locator('#input').fill(text);
  await page.waitForFunction(
    (n) => (document.getElementById('output')?.textContent ?? '').includes(n),
    needle,
  );
}

/** Rozwija kartę i wpisuje listę. */
async function fillList(page, list) {
  if (!(await page.locator('#zostaw-jawne').evaluate((d) => d.open)))
    await page.locator('#zostaw-jawne > summary').click();
  await page.locator('#keep-list').fill(list);
}

/** Czeka na napis w wierszu listy przy wyniku. */
const noteSays = (page, text) =>
  page.locator('#list-note:not([hidden]) #list-note-text', { hasText: text }).waitFor();

const output = (page) =>
  page
    .locator('#output .cl > span:not(.no)')
    .evaluateAll((els) =>
      els.map((e) => (e.textContent === '\u00a0' ? '' : e.textContent)).join('\n'),
    );
const printed = (page) => page.locator('#print-out').textContent();
const storageKeys = (page) => page.evaluate(() => Object.keys(localStorage).sort());

async function downloaded(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}
const asText = (bytes) =>
  bytes
    .toString('utf8')
    .replace(/^\ufeff/, '')
    .replace(/\r\n/g, '\n');

test('wartość z listy jest jawna na ekranie i w każdym wyjściu, wyłączenie listy ją zakrywa', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    const clipboard = BROWSER === 'chromium';
    if (clipboard) await app.context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await paste(page, DECYZJA);
    const covered = await output(page);
    const keys = await storageKeys(page);
    const total = Number(await page.locator('#stat-count').textContent());
    assert.ok(!covered.includes(WOJT) && !covered.includes(MAIL));
    assert.equal(await page.locator('#list-note').isVisible(), false, 'wiersz listy bez listy');

    // wójt raz, inspektor dwa razy, e-mail raz
    await fillList(page, `${WOJT}\nJoanna Malec\n${MAIL}\nAdam Nieobecny`);
    await noteSays(page, 'odsłoniła 4 miejsca');
    const open = await output(page);
    for (const v of [`/-/ ${WOJT}`, 'Pani Joanna Malec', `e-mail: ${MAIL}`])
      assert.ok(open.includes(v), `brak „${v}” w wyniku`);
    assert.ok(!/wierzbick/i.test(open) && !open.includes('85071412358'), 'strona jawna');
    assert.equal(await page.locator('#output mark.pii-kept').count(), 4);
    assert.equal(Number(await page.locator('#stat-count').textContent()), total - 4);
    assert.match((await page.locator('#mask-seen').textContent()) ?? '', /jawne: 4/);
    assert.match(
      (await page.locator('#keep-state').textContent()) ?? '',
      /Na liście: 4 wartości\..*Bez miejsca w tym piśmie: 1 wartość\./,
    );

    // te same dane w druku, .txt, .docx, schowku i protokole
    assert.equal(await printed(page), open);
    assert.equal(asText((await downloaded(page, '#download')).bytes), open);
    const docx = unzipSync(new Uint8Array((await downloaded(page, '#download-docx')).bytes));
    const xml = strFromU8(docx['word/document.xml']);
    assert.ok(xml.includes(WOJT) && xml.includes(MAIL) && !xml.includes('85071412358'));
    if (clipboard) {
      await page.locator('#copy').click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(copied.replace(/\r\n/g, '\n'), open);
    }
    await page.locator('#publikacja > summary').click();
    const protocol = asText((await downloaded(page, '#pub-dl-prot')).bytes);
    assert.ok(protocol.includes('Zostawiono jawne z listy „Zostaw jawne”: 4 miejsca.'), protocol);
    assert.ok(!protocol.includes('Kędziersk'), 'wartość z listy w protokole');

    // wyłączenie przy wyniku zakrywa wszystko, wyłącznik zostaje i ma fokus
    await page.getByRole('button', { name: 'Wyłącz listę' }).click();
    await noteSays(page, 'jest wyłączona');
    assert.equal(await output(page), covered);
    assert.equal(await printed(page), covered);
    assert.equal(asText((await downloaded(page, '#download')).bytes), covered);
    assert.equal(Number(await page.locator('#stat-count').textContent()), total);
    assert.equal(await page.locator('#keep-on').isChecked(), false);
    assert.ok(!asText((await downloaded(page, '#pub-dl-prot')).bytes).includes('z listy'));
    await page.getByRole('button', { name: 'Włącz listę' }).click();
    await noteSays(page, 'odsłoniła 4 miejsca');
    assert.equal(await output(page), open);

    // lista działa w następnym piśmie i nie zostawia nic w pamięci przeglądarki
    await page.locator('#clear').click();
    await paste(page, `Wezwano Sławomira Kędzierskiego i Annę Kędzierską, PESEL 85071412358.`);
    await noteSays(page, 'odsłoniła 1 miejsce');
    assert.equal(
      await output(page),
      'Wezwano Sławomira Kędzierskiego i [IMIĘ I NAZWISKO], PESEL [PESEL].',
    );
    assert.deepEqual(await storageKeys(page), keys, 'nowy klucz w localStorage');
  });
});

test('ręczne „Zasłoń ponownie” wygrywa z listą, także po edycji pisma', async (t) => {
  await withApp(browser, t, '', async (app) => {
    const { page } = app;
    await paste(page, `Podpisał ${WOJT}.\nPESEL 85071412358`);
    await fillList(page, WOJT);
    await noteSays(page, 'odsłoniła 1 miejsce');
    await page.locator('#output mark.pii-kept').click();
    assert.match(await page.locator('#fix-bar').innerText(), /jawne z listy „Zostaw jawne”/);
    await page.locator('#fix-remask').click();
    await noteSays(page, 'odsłoniła 0 miejsc');
    assert.ok(!(await output(page)).includes('Kędzierski'));

    // odsłonięte najpierw przez listę, potem ręcznie: „Zasłoń ponownie” dalej zasłania
    await page.locator('#fix-keep').click();
    assert.ok((await output(page)).includes(WOJT));
    await page.locator('#fix-remask').click();
    assert.ok(!(await output(page)).includes('Kędzierski'), 'lista odsłoniła zasłonięte ręcznie');

    // edycja zdejmuje ręczne poprawki, ale lista nie odsłania tego, co przed chwilą zasłonięto
    await page.locator('#input').press('Control+End');
    await page.locator('#input').pressSequentially(' dopisek');
    await app.waitForOutput('dopisek');
    await noteSays(page, 'Zakryte mimo listy, bo zasłonięto je ręcznie: 1 miejsce.');
    assert.ok(!(await output(page)).includes('Kędzierski'), 'edycja odsłoniła dane z listy');
    // wyłączenie i ponowne włączenie to nowa decyzja o całej liście
    await page.locator('#list-toggle').click();
    await page.locator('#list-toggle').click();
    await noteSays(page, 'odsłoniła 1 miejsce');
    assert.ok((await output(page)).includes(WOJT));
  });
});

test('„Zapisz listę” i „Wczytaj listę”: plik .txt wraca w nowej karcie, pismo zamiast listy odrzucone', async (t) => {
  let saved = { name: '', bytes: Buffer.alloc(0) };
  await withApp(browser, t, '', async ({ page }) => {
    await fillList(page, `${WOJT}\n\n${MAIL}\n`);
    saved = await downloaded(page, '#keep-save');
    assert.match(saved.name, /^lista-zostaw-jawne-\d{4}-\d{2}-\d{2}\.txt$/);
    assert.equal(asText(saved.bytes), `${WOJT}\n${MAIL}\n`);
  });
  await withApp(browser, t, '', async ({ page }) => {
    assert.equal(
      await page.locator('#keep-list').inputValue(),
      '',
      'lista przeszła między kartami',
    );
    await paste(page, DECYZJA);
    await fillList(page, 'Joanna Malec');
    const load = (name, buffer) =>
      page.locator('#keep-file').setInputFiles({ name, mimeType: 'text/plain', buffer });
    await load(saved.name, saved.bytes);
    await noteSays(page, 'odsłoniła 4 miejsca');
    assert.equal(await page.locator('#keep-list').inputValue(), `Joanna Malec\n${WOJT}\n${MAIL}`);
    await load('decyzja.txt', Buffer.from(DECYZJA));
    await page.locator('#keep-error', { hasText: 'To nie wygląda na listę' }).waitFor();
    assert.equal(await page.locator('#keep-list').inputValue(), `Joanna Malec\n${WOJT}\n${MAIL}`);
  });
});

test('karta samą klawiaturą: rozwinięcie, wpisanie, wyłączenie i włączenie', async (t) => {
  await withApp(browser, t, '', async ({ page }) => {
    await paste(page, DECYZJA);
    const id = () => page.evaluate(() => document.activeElement?.id);
    await page.locator('#zostaw-jawne > summary').focus();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 5 && (await id()) !== 'keep-list'; i++) await page.keyboard.press('Tab');
    assert.equal(await id(), 'keep-list');
    await page.keyboard.type(WOJT);
    await noteSays(page, 'odsłoniła 1 miejsce');
    assert.equal(await id(), 'keep-list', 'przeliczenie zabrało fokus z pola listy');
    for (const next of ['keep-load', 'keep-save', 'keep-on']) {
      await page.keyboard.press('Tab');
      assert.equal(await id(), next);
    }
    await page.keyboard.press('Space');
    await noteSays(page, 'jest wyłączona');
    await page.locator('#list-toggle').focus();
    await page.keyboard.press('Enter');
    await noteSays(page, 'odsłoniła 1 miejsce');
    assert.equal(await id(), 'list-toggle');
    // odsyłacz z „Ograniczeń” rozwija kartę
    await page.locator('#zostaw-jawne > summary').press('Enter');
    await page.locator('#ograniczenia a[href="#zostaw-jawne"]').press('Enter');
    assert.equal(await page.locator('#zostaw-jawne').evaluate((d) => d.open), true);
  });
});

for (const width of [320, 390]) {
  test(`${width} px: karta i wiersz listy mieszczą się bez przewijania w bok`, async (t) => {
    await withApp(
      browser,
      t,
      '',
      async ({ page }) => {
        await paste(page, DECYZJA);
        await fillList(page, `${WOJT}\n${MAIL}\n${'x'.repeat(120)}@gmina.example.pl`);
        await noteSays(page, 'odsłoniła 2 miejsca');
        const over = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const els = document.querySelectorAll(
            '#zostaw-jawne, #zostaw-jawne *, #list-note, #list-note *',
          );
          return {
            page: document.documentElement.scrollWidth - vw,
            els: [...els]
              .filter(
                (e) => e.getClientRects().length && e.getBoundingClientRect().right > vw + 0.5,
              )
              .map((e) => e.id || e.className),
          };
        });
        assert.deepEqual(over, { page: 0, els: [] });
      },
      { viewport: { width, height: 720 } },
    );
  });
}
