import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { KNOWN_MASKS, replaceCandidate } from './http.js';
import { redactPII } from './index';
import { llmRedact, redactPIIUltra, resetLlmBreakers } from './llm-client';
import { resetNerBreakers } from './ner-client';
import { bestTimes, LIMIT_TESTU_CZASU } from './pomiar-czasu.js';
import { PERSON_MASK } from './types.js';
import { escapeRe } from './util.js';

beforeEach(() => {
  resetLlmBreakers();
  resetNerBreakers();
});
afterEach(() => vi.unstubAllGlobals());

const CFG = { model: 'SpeakLeash/bielik-11b-v2.3-instruct:Q4_K_M' };

/** Zbuduj odpowiedź Ollamy (/api/chat, stream:false) z podanym contentem wiadomości. */
function ollamaResponse(content: string): Response {
  return new Response(JSON.stringify({ message: { role: 'assistant', content }, done: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('llmRedact — happy path: LLM wskazuje kandydatów, kod maskuje; kontrakt z Ollamą', async () => {
  let requestUrl = '';
  let body: {
    model: string;
    stream: boolean;
    format: string;
    options: { temperature: number };
    messages: { role: string; content: string }[];
  } = null as never;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      requestUrl = String(url);
      body = JSON.parse(String(init?.body));
      return ollamaResponse(JSON.stringify({ pii: ['Bąkiewicz', 'Szczepankowską'] }));
    }),
  );

  const text = 'Wczoraj Bąkiewicz podpisał umowę z Szczepankowską.';
  const r = await llmRedact(text, CFG);
  expect(r?.redacted).toBe('Wczoraj [IMIĘ I NAZWISKO] podpisał umowę z [IMIĘ I NAZWISKO].');
  expect(r?.found).toEqual([{ type: 'IMIE', count: 2 }]);

  // kontrakt: domyślny URL, bez streamu, format json, temperatura 0, system po polsku
  expect(requestUrl).toBe('http://127.0.0.1:11434/api/chat');
  expect(body.model).toBe(CFG.model);
  expect(body.stream).toBe(false);
  expect(body.format).toBe('json');
  expect(body.options.temperature).toBe(0);
  expect(body.messages[0].role).toBe('system');
  expect(body.messages[0].content).toContain('detektorem danych osobowych');
  expect(body.messages[1]).toEqual({ role: 'user', content: text });
});

test('llmRedact — twarda walidacja: halucynacje, placeholdery i złe długości ODRZUCONE', async () => {
  const longRun = 'y'.repeat(81); // obecny w tekście, ale > 80 znaków
  const text = `Maska [PESEL], U ${longRun} oraz Bąkiewicz.`;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ollamaResponse(
        JSON.stringify({
          pii: [
            'Całkowicie Zmyślony Fragment', // halucynacja — nie występuje w tekście
            '[PESEL]', // placeholder w całości
            'PESEL', // fragment znanego placeholdera
            'U', // za krótki (< 2 znaki)
            longRun, // za długi (> 80 znaków)
            42, // nie-string
            'Bąkiewicz', // JEDYNY prawidłowy kandydat
          ],
        }),
      ),
    ),
  );

  const r = await llmRedact(text, CFG);
  expect(r?.redacted).toBe(`Maska [PESEL], U ${longRun} oraz [IMIĘ I NAZWISKO].`);
  expect(r?.found).toEqual([{ type: 'IMIE', count: 1 }]);
});

test('llmRedact — fragmenty WSZYSTKICH masek rdzenia i etykiet [OSOBA-X] nie rozbijają placeholderów', async () => {
  // Nowsze maski (VIN, TOKEN, NR-KSEF…) i etykiety pseudonimów nie były znane walidacji kandydatów.
  const text =
    'Auto [VIN], klucz [TOKEN], faktura [NR-KSEF], karta [NR-KARTY], KW [NR-KW], ' +
    'sprawa [ZNAK-SPRAWY], host [IP] [MAC], konto [LOGIN], rej. [NR-REJESTRACYJNY], ' +
    'prawo jazdy [PRAWO-JAZDY]. Strony: [OSOBA-A] i [OSOBA-AB] oraz Bąkiewicz.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ollamaResponse(
        JSON.stringify({
          pii: [
            'VIN',
            'TOKEN',
            'KSEF',
            'NR-KARTY',
            'NR-KW',
            'ZNAK-SPRAWY',
            'MAC',
            'LOGIN',
            'REJESTRACYJNY',
            'PRAWO-JAZDY',
            'OSOBA',
            'OSOBA-A',
            '[OSOBA-A]',
            'SOBA-AB',
            'AB]',
            'AB', // sama litera etykiety: nie może trafić do środka [OSOBA-AB]
            'Bąkiewicz', // JEDYNY prawidłowy kandydat
          ],
        }),
      ),
    ),
  );

  const r = await llmRedact(text, CFG);
  expect(r?.redacted).toBe(text.replace('Bąkiewicz', '[IMIĘ I NAZWISKO]'));
  expect(r?.found).toEqual([{ type: 'IMIE', count: 1 }]);
});

test('llmRedact — kandydat obecny i w tekście, i w masce: zamiana tylko poza maską', async () => {
  // Ten sam ciąg jako słowo w tekście i jako treść maski [LOGIN] albo etykiety [OSOBA-AB].
  const text = 'Świadek LOGIN zeznał, że [LOGIN] należy do niego.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse(JSON.stringify({ pii: ['LOGIN'] }))),
  );
  const r = await llmRedact(text, CFG);
  // „LOGIN" to fragment maski, więc walidacja go odrzuca w całości (precyzja > nadmaskowanie).
  expect(r).toBeNull();

  resetLlmBreakers();
  const text2 = 'Pan Ab i [OSOBA-AB] podpisali.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse(JSON.stringify({ pii: ['Ab', 'AB'] }))),
  );
  const r2 = await llmRedact(text2, CFG);
  expect(r2?.redacted).toBe('Pan [IMIĘ I NAZWISKO] i [OSOBA-AB] podpisali.');
});

test('llmRedact — zły JSON lub brak listy "pii" → null (fail-safe)', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse('to nie jest {json')),
  );
  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();

  resetLlmBreakers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse(JSON.stringify({ nie_pii: [] }))),
  );
  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();
});

test('llmRedact — HTTP 500 ×3 otwiera breaker; 4. wywołanie bez fetch', async () => {
  const fetchMock = vi.fn(async () => new Response('boom', { status: 500 }));
  vi.stubGlobal('fetch', fetchMock);

  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();
  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();
  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  // 4. wywołanie: breaker OPEN → w ogóle nie strzela HTTP
  expect(await llmRedact('Pan Iksiński', CFG)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test('llmRedact — NIGDY nie zmienia tekstu poza zamianą kandydatów (reszta znak w znak)', async () => {
  // Nadgorliwy model zwraca też własną „przepisaną" wersję — MUSI być zignorowana.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ollamaResponse(
        JSON.stringify({
          pii: ['Jan Iksiński'],
          redacted: 'CAŁKOWICIE INNY TEKST PODSUNIĘTY PRZEZ MODEL',
        }),
      ),
    ),
  );

  const text =
    'Ala ma kota. Jan Iksiński mieszka w Radomiu, a Jan Iksiński pracuje zdalnie. Koniec.';
  const r = await llmRedact(text, CFG);
  // jedyna dozwolona różnica: wystąpienia kandydata → maska
  expect(r?.redacted).toBe(text.split('Jan Iksiński').join('[IMIĘ I NAZWISKO]'));
  expect(r?.found).toEqual([{ type: 'IMIE', count: 2 }]);
  // odwrócenie maski odtwarza oryginał — dowód, że reszta znaków jest nietknięta
  expect(r?.redacted.split('[IMIĘ I NAZWISKO]').join('Jan Iksiński')).toBe(text);
});

test('llmRedact — max 100 kandydatów (nadmiarowi ignorowani)', async () => {
  const words = Array.from({ length: 150 }, (_, i) => `osoba${String(i).padStart(3, '0')}x`);
  const text = words.join(' ');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse(JSON.stringify({ pii: words }))),
  );

  const r = await llmRedact(text, CFG);
  expect(r?.found).toEqual([{ type: 'IMIE', count: 100 }]);
  expect(r?.redacted).not.toContain('osoba099x'); // w limicie — zamaskowany
  expect(r?.redacted).toContain('osoba100x'); // poza limitem — nietknięty
});

// Bez konfiguracji redactPIIUltra MUSI zachowywać się identycznie jak in-process —
// to gwarancja fail-safe: brak/awaria NER i LLM nigdy nie obniża ochrony in-process.
test('redactPIIUltra bez configów == redactPII (fail-safe, zero ruchu sieciowego)', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  const samples = [
    'PESEL 44051401359, Jan Kowalski, mail x@y.pl, tel +48 600 700 800',
    'ul. Marszałkowska 10/5, NIP 123-456-32-18',
    'Czy pracodawca może odmówić urlopu zgodnie z art. 167 KP?',
    '',
  ];
  for (const s of samples) {
    const ultra = await redactPIIUltra(s);
    const base = redactPII(s);
    expect(ultra.redacted).toBe(base.redacted);
    expect(ultra.found).toEqual(base.found);
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

test('redactPIIUltra — LLM widzi tekst JUŻ po redakcji strukturalnej; znaleziska scalone', async () => {
  let seenByLlm = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      seenByLlm = body.messages[1].content;
      return ollamaResponse(JSON.stringify({ pii: ['Bąkiewicz'] }));
    }),
  );

  const r = await redactPIIUltra('Wczoraj Bąkiewicz podał PESEL 44051401359', { llm: CFG });
  expect(seenByLlm.includes('44051401359')).toBe(false);
  expect(seenByLlm).toContain('[PESEL]');
  expect(r.redacted).toContain('[PESEL]');
  expect(r.redacted).toContain('[IMIĘ I NAZWISKO]');
  expect(r.redacted.includes('Bąkiewicz')).toBe(false);
  expect(r.found.map((f) => f.type).sort()).toEqual(['IMIE', 'PESEL']);
});

test('redactPIIUltra — kompozycja NER→LLM: LLM widzi wynik NER, awarie żadnej warstwy nie psują reszty', async () => {
  let seenByLlm = '';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/redact')) {
        // symulacja NER: maskuje jedno nazwisko
        const { text } = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            redacted: String(text).replace('Chrząszcz', '[IMIĘ I NAZWISKO]'),
            found: [{ type: 'IMIE', count: 1 }],
          }),
          { status: 200 },
        );
      }
      // Ollama: dostaje tekst po NER i wskazuje pozostałe nazwisko
      seenByLlm = JSON.parse(String(init?.body)).messages[1].content;
      return ollamaResponse(JSON.stringify({ pii: ['Grzmot'] }));
    }),
  );

  // Nazwiska bez charakterystycznego sufiksu (-ski/-icz/-czyk) — rdzeń ich NIE łapie
  // morfologicznie, więc realnie testują kompozycję warstw NER→LLM.
  const r = await redactPIIUltra('Umowa: Chrząszcz i Grzmot, PESEL 44051401359.', {
    ner: { url: 'http://127.0.0.1:8090' },
    llm: CFG,
  });
  expect(seenByLlm).toContain('[IMIĘ I NAZWISKO]'); // wynik NER widoczny dla LLM
  expect(seenByLlm.includes('Chrząszcz')).toBe(false);
  expect(r.redacted.includes('Grzmot')).toBe(false);
  expect(r.redacted.includes('Chrząszcz')).toBe(false);
  expect(r.found.find((f) => f.type === 'IMIE')?.count).toBe(2); // NER (1) + LLM (1)
  expect(r.found.find((f) => f.type === 'PESEL')?.count).toBe(1);
});

test('redactPIIUltra — awaria LLM nie obniża ochrony (wynik == in-process)', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }),
  );
  const input = 'PESEL 44051401359, Jan Kowalski';
  const ultra = await redactPIIUltra(input, { llm: CFG });
  const base = redactPII(input);
  expect(ultra.redacted).toBe(base.redacted);
  expect(ultra.found).toEqual(base.found);
});

test('llmRedact — kandydat obejmujący cały znacznik albo nawias spoza masek jest zamieniany w całości', async () => {
  const text =
    'Grzegorz [IMIĘ I NAZWISKO] stawił się. Świadek Jan Kowalski [sic] zeznał. Pani Anna [DANE] złożyła wniosek.';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ollamaResponse(
        JSON.stringify({
          pii: ['Grzegorz [IMIĘ I NAZWISKO]', 'Jan Kowalski [sic]', 'Anna [DANE]'],
        }),
      ),
    ),
  );
  const r = await llmRedact(text, CFG);
  expect(r?.redacted).toBe(
    '[IMIĘ I NAZWISKO] stawił się. Świadek [IMIĘ I NAZWISKO] zeznał. Pani [IMIĘ I NAZWISKO] złożyła wniosek.',
  );
  expect(r?.found).toEqual([{ type: 'IMIE', count: 3 }]);
});

test('llmRedact — kandydat obejmujący początek etykiety [OSOBA-X] nie rozbija jej', async () => {
  const text = 'Pan Ab i [OSOBA-AB] podpisali. Kolejny: i [OSOBA-AB].';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ollamaResponse(JSON.stringify({ pii: ['i [OSOBA', 'Ab'] }))),
  );
  const r = await llmRedact(text, CFG);
  expect(r?.redacted).toBe('Pan [IMIĘ I NAZWISKO] i [OSOBA-AB] podpisali. Kolejny: i [OSOBA-AB].');
});

// Wzorzec dla testu równości: każde wystąpienie porównane z każdym znacznikiem w tekście.
function replaceCandidateNaive(text: string, c: string): { text: string; count: number } {
  const re = new RegExp(String.raw`\[OSOBA-[A-Z]+\]|${KNOWN_MASKS.map(escapeRe).join('|')}`, 'g');
  const spans = [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
  const cuts = (pos: number) => spans.some(([a, b]) => pos > a && pos < b);
  let out = '';
  let count = 0;
  let last = 0;
  for (let at = text.indexOf(c); at !== -1; at = text.indexOf(c, at + 1)) {
    if (at < last || cuts(at) || cuts(at + c.length)) continue;
    out += text.slice(last, at) + PERSON_MASK;
    last = at + c.length;
    count++;
  }
  return { text: out + text.slice(last), count };
}

test('replaceCandidate — wynik jak przy porównaniu z każdym znacznikiem (losowe teksty, stałe ziarno)', () => {
  let seed = 20261218;
  const rnd = (n: number): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const pieces = ['a', 'b', 'aa', 'A', 'AB', 'ABA', ' ', '[', ']', '-', '\n', '[OSOBA-A]'];
  pieces.push('[OSOBA-ABAB]', '[IP]', '[PESEL]', '[IMIĘ I NAZWISKO]', '[DANE O ZDROWIU]');
  let replaced = 0;
  let skipped = 0;
  for (let i = 0; i < 20_000; i++) {
    const text = Array.from({ length: 1 + rnd(24) }, () => pieces[rnd(pieces.length)]).join('');
    // Wycinek tekstu zaczyna się i kończy także w środku znacznika albo obejmuje ich kilka.
    const at = rnd(text.length);
    const c = rnd(4) ? text.slice(at, at + 1 + rnd(rnd(2) ? 4 : 30)) : pieces[rnd(6)];
    const expected = replaceCandidateNaive(text, c);
    const actual = replaceCandidate(text, c);
    if (actual.text !== expected.text || actual.count !== expected.count) {
      expect({ input: text, c, ...actual }).toEqual({ input: text, c, ...expected });
    }
    if (expected.count) replaced++;
    else if (text.includes(c)) skipped++;
  }
  // Obie drogi faktycznie sprawdzone, a nie same teksty bez trafień.
  expect(replaced).toBeGreaterThan(2000);
  expect(skipped).toBeGreaterThan(2000);
});

test(
  'replaceCandidate — czas liniowy przy wielu wystąpieniach i wielu znacznikach',
  () => {
    const time = (s: string): number => {
      const t0 = performance.now();
      replaceCandidate(s, 'ie');
      return performance.now() - t0;
    };
    const text = (n: number): string => 'nie wie, gdzie jest [PESEL] i [ADRES]; '.repeat(n);
    time(text(500)); // rozgrzewka JIT
    const [t1, t4] = bestTimes(time, text(2000), text(8000), 6);
    expect(t4 / t1).toBeLessThan(6);
  },
  LIMIT_TESTU_CZASU,
);

test('llmRedact — granica maxChars nie rozcina znacznika ani pary zastępczej', async () => {
  const sent: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)).messages[1].content);
      return ollamaResponse('{"pii": ["Bąk"]}');
    }),
  );
  const r = await llmRedact('Pan [PESEL] Bąk', { ...CFG, maxChars: 8 });
  expect(r?.redacted).toBe('Pan [PESEL] [IMIĘ I NAZWISKO]');
  await llmRedact('Pan \u{1F600} Bąk', { ...CFG, maxChars: 5 });
  expect(sent).toEqual(['Pan ', 'Pan ']);
  // Pusty początek po cofnięciu: jak pusty tekst, bez wywołania modelu.
  expect(await llmRedact('[PESEL] Bąk', { ...CFG, maxChars: 3 })).toBeNull();
  expect(sent).toHaveLength(2);
});

test('redactPIIUltra — zły kształt `found` z NER: zostaje redakcja lokalna, bez wyjątku', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"redacted":"x","found":5}', { status: 200 })),
  );
  const input = 'PESEL 44051401359, Jan Kowalski';
  const r = await redactPIIUltra(input, { ner: { url: 'http://127.0.0.1:8090' } });
  expect(r).toEqual(redactPII(input));
});
