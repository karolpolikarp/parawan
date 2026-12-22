import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { redactPII } from './index';
import { mergeFindings, nerRedact, redactPIIFull, resetNerBreakers } from './ner-client';

beforeEach(() => resetNerBreakers());
afterEach(() => vi.unstubAllGlobals());

// Bez konfiguracji NER redactPIIFull MUSI zachowywać się identycznie jak in-process —
// to gwarancja fail-safe: brak/awaria NER nigdy nie obniża ochrony in-process.
test('redactPIIFull bez NER == redactPII (fail-safe)', async () => {
  const samples = [
    'PESEL 44051401359, Jan Kowalski, mail x@y.pl, tel +48 600 700 800',
    'ul. Marszałkowska 10/5, NIP 123-456-32-18',
    'Czy pracodawca może odmówić urlopu zgodnie z art. 167 KP?',
    '',
  ];
  for (const s of samples) {
    const full = await redactPIIFull(s);
    const base = redactPII(s);
    expect(full.redacted).toBe(base.redacted);
    expect(full.found.length).toBe(base.found.length);
  }
});

test('redactPIIFull z NER — scala wynik i znaleziska', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const { text } = JSON.parse(String(init?.body));
      // symulacja spaCy: maskuje nazwisko, którego heurystyka in-process nie zna
      const redacted = String(text).replace('Bąkiewicz', '[IMIĘ I NAZWISKO]');
      return new Response(JSON.stringify({ redacted, found: [{ type: 'IMIE', count: 1 }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  const r = await redactPIIFull('Wczoraj Bąkiewicz podał PESEL 44051401359', {
    url: 'http://127.0.0.1:8090',
  });
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted).toContain('[PESEL]');
  expect(r.redacted.includes('Bąkiewicz')).toBe(false);
  // scalone: PESEL (in-process) + IMIE (NER)
  const types = r.found.map((f) => f.type).sort();
  expect(types).toEqual(['IMIE', 'PESEL']);
});

test('nerRedact — NER dostaje tekst JUŻ po redakcji strukturalnej (nie widzi PESEL)', async () => {
  let seenByNer = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      seenByNer = JSON.parse(String(init?.body)).text;
      return new Response(JSON.stringify({ redacted: seenByNer, found: [] }), { status: 200 });
    }),
  );

  await redactPIIFull('PESEL 44051401359 pana Bąka', { url: 'http://x' });
  expect(seenByNer.includes('44051401359')).toBe(false);
  expect(seenByNer).toContain('[PESEL]');
});

test('nerRedact — awaria HTTP zwraca null (fallback), breaker otwiera się po 3 porażkach', async () => {
  const fetchMock = vi.fn(async () => new Response('boom', { status: 500 }));
  vi.stubGlobal('fetch', fetchMock);

  const cfg = { url: 'http://127.0.0.1:9999' };
  expect(await nerRedact('Pan Iksiński', cfg)).toBeNull();
  expect(await nerRedact('Pan Iksiński', cfg)).toBeNull();
  expect(await nerRedact('Pan Iksiński', cfg)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  // 4. wywołanie: breaker OPEN → w ogóle nie strzela HTTP
  expect(await nerRedact('Pan Iksiński', cfg)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('redactPIIFull — awaria NER nie obniża ochrony (wynik == in-process)', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }),
  );
  const input = 'PESEL 44051401359, Jan Kowalski';
  const full = await redactPIIFull(input, { url: 'http://127.0.0.1:9999' });
  const base = redactPII(input);
  expect(full.redacted).toBe(base.redacted);
});

test('nerRedact — długi tekst przycięty do maxChars, ogon doklejony bez zmian', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const { text } = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ redacted: `<NER>${text}</NER>`, found: [] }), {
        status: 200,
      });
    }),
  );
  const r = await nerRedact('A'.repeat(10) + 'OGON', { url: 'http://x', maxChars: 10 });
  expect(r?.redacted).toBe(`<NER>${'A'.repeat(10)}</NER>OGON`);
});

test('mergeFindings — sumuje zliczenia per typ', () => {
  const merged = mergeFindings(
    [
      { type: 'IMIE', count: 1 },
      { type: 'PESEL', count: 2 },
    ],
    [{ type: 'IMIE', count: 3 }],
  );
  expect(merged.find((f) => f.type === 'IMIE')?.count).toBe(4);
  expect(merged.find((f) => f.type === 'PESEL')?.count).toBe(2);
});

test.each([
  '{}',
  '5',
  '"ab"',
  'true',
  '[null]',
  '[["IMIE", 1]]',
  '[{"type":"IMIE"}]',
  '[{"type":"IMIE","count":"2"}]',
  '[{"type":"IMIE","count":-1}]',
  '[{"type":"IMIE","count":1e999}]',
  '[{"type":7,"count":1}]',
  '[{"type":"IMIE","count":1},{"count":1}]',
])('found w złym kształcie (%s): wynik lokalny i porażka dla wyłącznika', async (found) => {
  const fetchMock = vi.fn(
    async () => new Response(`{"redacted":"x","found":${found}}`, { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const cfg = { url: 'http://127.0.0.1:8090' };
  const input = 'PESEL 44051401359, Jan Kowalski';
  expect(await redactPIIFull(input, cfg)).toEqual(redactPII(input));
  expect(await nerRedact(input, cfg)).toBeNull();
  expect(await nerRedact(input, cfg)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(await nerRedact(input, cfg)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('found: brak pola i null to pusta lista, nieznany typ przechodzi', async () => {
  const replies = [
    '{"redacted":"x"}',
    '{"redacted":"x","found":null}',
    '{"redacted":"x","found":[{"type":"NOWY","count":2}]}',
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(replies.shift(), { status: 200 })),
  );
  const cfg = { url: 'http://127.0.0.1:8090' };
  expect(await nerRedact('tekst', cfg)).toEqual({ redacted: 'x', found: [] });
  expect(await nerRedact('tekst', cfg)).toEqual({ redacted: 'x', found: [] });
  expect(await nerRedact('tekst', cfg)).toEqual({
    redacted: 'x',
    found: [{ type: 'NOWY', count: 2 }],
  });
});

describe('nerRedact — granica maxChars', () => {
  /** Usługa oddaje tekst w ramce, więc widać, co dostała i co zostało w ogonie. */
  function stubFrame() {
    const mock = vi.fn(async (_url: string, init?: RequestInit) => {
      const { text } = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ redacted: `<${text}>` }), { status: 200 });
    });
    vi.stubGlobal('fetch', mock);
    return mock;
  }

  test.each([
    ['początek znacznika', 'Pan [IMIĘ I NAZWISKO] był', 5, '<Pan >[IMIĘ I NAZWISKO] był'],
    ['środek znacznika', 'Pan [IMIĘ I NAZWISKO] był', 8, '<Pan >[IMIĘ I NAZWISKO] był'],
    ['przed nawiasem zamykającym', 'a [NR-REJESTRACYJNY] b', 19, '<a >[NR-REJESTRACYJNY] b'],
    ['tuż przed znacznikiem', 'Pan [PESEL] był', 4, '<Pan >[PESEL] był'],
    ['tuż za znacznikiem', 'Pan [PESEL] był', 11, '<Pan [PESEL]> był'],
    ['drugi z dwóch znaczników', '[PESEL][OSOBA-AB] x', 12, '<[PESEL]>[OSOBA-AB] x'],
    ['nawias bez zamknięcia', 'a [bcd efg', 5, '<a [bc>d efg'],
    ['nawias dłuższy niż znacznik', `a [${'b'.repeat(40)}]`, 5, `<a [bb>${'b'.repeat(38)}]`],
    ['para zastępcza', 'Pan \u{1F600} był', 5, '<Pan >\u{1F600} był'],
    ['za parą zastępczą', 'Pan \u{1F600} był', 6, '<Pan \u{1F600}> był'],
    ['granica ułamkowa', 'abcdef', 3.7, '<abc>def'],
  ])('%s', async (_name, text, maxChars, expected) => {
    stubFrame();
    expect((await nerRedact(text, { url: 'http://x', maxChars }))?.redacted).toBe(expected);
  });

  test('pusty początek po cofnięciu: null bez wywołania usługi i bez porażki wyłącznika', async () => {
    const fetchMock = stubFrame();
    for (let i = 0; i < 5; i++) {
      expect(await nerRedact('[PESEL] był', { url: 'http://x', maxChars: 3 })).toBeNull();
      expect(await nerRedact('\u{1F600} był', { url: 'http://x', maxChars: 1 })).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await nerRedact('był', { url: 'http://x' }))?.redacted).toBe('<był>');
  });
});
