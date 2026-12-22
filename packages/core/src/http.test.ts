// Wspólne wywołania HTTP klientów NER/LLM i to, co klient NER na nich opiera: limit czasu,
// kształt żądania, test dostępności. Zegar i `fetch` są podstawione, sieć nie jest używana.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fetchWithTimeout, okJson, positiveOr } from './http.js';
import { nerHealthCheck, nerRedact, resetNerBreakers } from './ner-client.js';

const URL_NER = 'http://127.0.0.1:8090';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  resetNerBreakers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetNerBreakers();
});

type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

function stubFetch(impl: FetchImpl) {
  const mock = vi.fn(impl);
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Usługa, która nie odpowiada: jak prawdziwy `fetch` kończy się dopiero po przerwaniu. */
const hangingFetch: FetchImpl = (_url, init) =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal;
    signal?.addEventListener('abort', () => reject(signal.reason));
  });

/** Nagłówki 200 od razu, ciało urwane w połowie: odczyt kończy się dopiero po przerwaniu. */
const hangingBodyFetch: FetchImpl = async (_url, init) => {
  const signal = init?.signal;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"redacted":'));
      signal?.addEventListener('abort', () => controller.error(signal.reason));
    },
  });
  return new Response(body, { status: 200 });
};

/** Stan obietnicy bez czekania na nią: brak limitu ma oblać asercję, a nie zawiesić test. */
function track<T>(promise: Promise<T>) {
  const state: { status: 'w toku' | 'spełniona' | 'odrzucona'; value?: T } = { status: 'w toku' };
  promise.then(
    (value) => {
      state.status = 'spełniona';
      state.value = value;
    },
    () => {
      state.status = 'odrzucona';
    },
  );
  return state;
}

describe('positiveOr', () => {
  test.each([undefined, 0, -1, Number.NaN])('%s daje wartość domyślną', (value) => {
    expect(positiveOr(value, 7)).toBe(7);
  });

  test.each([5, 0.5])('%s zostaje bez zmian', (value) => {
    expect(positiveOr(value, 7)).toBe(value);
  });
});

describe('fetchWithTimeout', () => {
  test('przekazuje adres i żądanie, zwraca wynik odczytu odpowiedzi', async () => {
    const fetchMock = stubFetch(async () => new Response('treść', { status: 200 }));
    const init = { method: 'POST', headers: { 'X-Test': '1' }, body: 'abc' };
    const result = await fetchWithTimeout(
      'http://x/a',
      init,
      50,
      async (res) => `${res.status} ${await res.text()}`,
    );
    expect(result).toBe('200 treść');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, sent] = fetchMock.mock.calls[0];
    expect(url).toBe('http://x/a');
    expect(sent).toMatchObject(init);
    expect(sent?.signal).toBeInstanceOf(AbortSignal);
  });

  test('zawieszone połączenie: przerwanie dokładnie po limicie, bez odczytu', async () => {
    stubFetch(hangingFetch);
    const read = vi.fn(okJson);
    const state = track(fetchWithTimeout('http://x', {}, 50, read));
    await vi.advanceTimersByTimeAsync(49);
    expect(state.status).toBe('w toku');
    await vi.advanceTimersByTimeAsync(1);
    expect(state.status).toBe('odrzucona');
    expect(read).not.toHaveBeenCalled();
  });

  test('limit obejmuje też odczyt ciała, które urwało się po nagłówkach', async () => {
    stubFetch(hangingBodyFetch);
    const read = vi.fn(okJson);
    const state = track(fetchWithTimeout('http://x', {}, 50, read));
    await vi.advanceTimersByTimeAsync(49);
    expect(read).toHaveBeenCalledTimes(1);
    expect(state.status).toBe('w toku');
    await vi.advanceTimersByTimeAsync(1);
    expect(state.status).toBe('odrzucona');
  });

  // setTimeout powyżej 2^31 - 1 ms odlicza 1 ms, więc „bez limitu” oznaczałoby przerwanie od razu.
  test.each([2 ** 31, Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY])(
    'limit %s ms przycięty do największego, jaki przyjmuje setTimeout',
    async (timeoutMs) => {
      stubFetch(async () => new Response('{}', { status: 200 }));
      const timer = vi.spyOn(globalThis, 'setTimeout');
      await fetchWithTimeout('http://x', {}, timeoutMs, okJson);
      expect(timer.mock.calls.map(([, ms]) => ms)).toEqual([2_147_483_647]);
      timer.mockRestore();
    },
  );

  test('po odpowiedzi licznik czasu jest sprzątnięty i nie przerywa żądania po fakcie', async () => {
    const fetchMock = stubFetch(async () => new Response('{}', { status: 200 }));
    let timersDuringRead = -1;
    await fetchWithTimeout('http://x', {}, 50, (res) => {
      timersDuringRead = vi.getTimerCount();
      return okJson(res);
    });
    expect(timersDuringRead).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
  });

  test('błąd połączenia i błąd odczytu wracają do wołającego, licznik czasu sprzątnięty', async () => {
    stubFetch(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(fetchWithTimeout('http://x', {}, 50, okJson)).rejects.toThrow('ECONNREFUSED');
    expect(vi.getTimerCount()).toBe(0);

    stubFetch(async () => new Response('awaria', { status: 500 }));
    await expect(fetchWithTimeout('http://x', {}, 50, okJson)).rejects.toThrow('HTTP 500');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('okJson', () => {
  test.each([200, 201])('status %i: ciało JSON', async (status) => {
    expect(await okJson(new Response('{"a":[1]}', { status }))).toEqual({ a: [1] });
  });

  // Ciało jest poprawnym JSON-em, żeby błąd mógł pochodzić tylko ze statusu.
  test.each([302, 400, 404, 500, 503])('status %i: błąd mimo poprawnego JSON-a', async (status) => {
    const res = new Response('{"a":1}', { status });
    await expect((async () => okJson(res))()).rejects.toThrow(`HTTP ${status}`);
  });

  test('status 200 z ciałem, które nie jest JSON-em: błąd', async () => {
    const res = new Response('<html>', { status: 200 });
    await expect((async () => okJson(res))()).rejects.toThrow(SyntaxError);
  });
});

describe('nerHealthCheck', () => {
  test('200: true, pytanie GET o /health niezależnie od ukośnika na końcu adresu', async () => {
    const fetchMock = stubFetch(async () => new Response('ok', { status: 200 }));
    expect(await nerHealthCheck({ url: URL_NER })).toBe(true);
    expect(await nerHealthCheck({ url: `${URL_NER}/` })).toBe(true);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${URL_NER}/health`,
      `${URL_NER}/health`,
    ]);
    expect(fetchMock.mock.calls[0][1]?.method ?? 'GET').toBe('GET');
  });

  test('status spoza 2xx i brak połączenia: false', async () => {
    stubFetch(async () => new Response('ok', { status: 503 }));
    expect(await nerHealthCheck({ url: URL_NER })).toBe(false);
    stubFetch(async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(await nerHealthCheck({ url: URL_NER })).toBe(false);
  });

  test('brak adresu: false bez wywołania sieci', async () => {
    const fetchMock = stubFetch(async () => new Response('ok', { status: 200 }));
    expect(await nerHealthCheck({ url: '' })).toBe(false);
    expect(await nerHealthCheck(undefined as never)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('zawieszona usługa: false po podanym limicie, a bez limitu po 3000 ms', async () => {
    stubFetch(hangingFetch);
    const custom = track(nerHealthCheck({ url: URL_NER, timeoutMs: 50 }));
    const fallback = track(nerHealthCheck({ url: URL_NER, timeoutMs: 0 }));
    await vi.advanceTimersByTimeAsync(49);
    expect(custom.status).toBe('w toku');
    await vi.advanceTimersByTimeAsync(1);
    expect(custom).toEqual({ status: 'spełniona', value: false });
    await vi.advanceTimersByTimeAsync(2949);
    expect(fallback.status).toBe('w toku');
    await vi.advanceTimersByTimeAsync(1);
    expect(fallback).toEqual({ status: 'spełniona', value: false });
  });
});

describe('nerRedact: żądanie i awarie', () => {
  const TEXT = 'Pan Iksiński';
  const MASKED = 'Pan [IMIĘ I NAZWISKO]';

  test('kształt żądania z kluczem; odpowiedź bez `found` daje pustą listę', async () => {
    const fetchMock = stubFetch(
      async () => new Response(JSON.stringify({ redacted: MASKED }), { status: 200 }),
    );
    expect(await nerRedact(TEXT, { url: `${URL_NER}/`, apiKey: 'k' })).toEqual({
      redacted: MASKED,
      found: [],
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${URL_NER}/redact`);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer k',
    });
    expect(JSON.parse(String(init?.body))).toEqual({ text: TEXT });
  });

  test('bez klucza nie ma nagłówka Authorization', async () => {
    const fetchMock = stubFetch(
      async () => new Response(JSON.stringify({ redacted: MASKED }), { status: 200 }),
    );
    await nerRedact(TEXT, { url: URL_NER });
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  test('pusty tekst: null bez wywołania sieci', async () => {
    const fetchMock = stubFetch(
      async () => new Response(JSON.stringify({ redacted: '' }), { status: 200 }),
    );
    expect(await nerRedact('', { url: URL_NER })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('odpowiedź 200 bez tekstu w `redacted`: null i porażka dla wyłącznika', async () => {
    const replies = ['{"ok":1}', '{"redacted":5}', 'null'];
    const fetchMock = stubFetch(
      async () => new Response(replies.shift() ?? JSON.stringify({ redacted: MASKED })),
    );
    for (let i = 0; i < 4; i++) expect(await nerRedact(TEXT, { url: URL_NER })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test.each([
    ['połączenie', hangingFetch],
    ['ciało odpowiedzi', hangingBodyFetch],
  ])('zawieszone %s: null po limicie i porażka dla wyłącznika', async (_name, impl) => {
    const fetchMock = stubFetch(impl);
    for (let i = 0; i < 3; i++) {
      const state = track(nerRedact(TEXT, { url: URL_NER, timeoutMs: 50 }));
      await vi.advanceTimersByTimeAsync(49);
      expect(state.status).toBe('w toku');
      await vi.advanceTimersByTimeAsync(1);
      expect(state).toEqual({ status: 'spełniona', value: null });
    }
    expect(await nerRedact(TEXT, { url: URL_NER, timeoutMs: 50 })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
