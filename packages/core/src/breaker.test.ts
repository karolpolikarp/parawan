// Wyłącznik awaryjny usług NER/LLM: najpierw sama fabryka, potem jej podpięcie w klientach.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createBreaker, type Breaker } from './breaker.js';
import { llmRedact, resetLlmBreakers } from './llm-client.js';
import { nerRedact, resetNerBreakers } from './ner-client.js';

const A = 'http://127.0.0.1:8090';
const B = 'http://127.0.0.1:8091';
const RESET_MS = 30_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  resetNerBreakers();
  resetLlmBreakers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetNerBreakers();
  resetLlmBreakers();
});

function fail(breaker: Breaker, url: string, times: number): void {
  for (let i = 0; i < times; i++) breaker.recordFailure(url);
}

describe('createBreaker', () => {
  test('dwie porażki zostawiają obwód zamknięty, trzecia z rzędu go otwiera', () => {
    const breaker = createBreaker();
    expect(breaker.isOpen(A)).toBe(false);
    fail(breaker, A, 2);
    expect(breaker.isOpen(A)).toBe(false);
    fail(breaker, A, 1);
    expect(breaker.isOpen(A)).toBe(true);
  });

  test('sukces zeruje licznik, więc liczą się tylko porażki z rzędu', () => {
    const breaker = createBreaker();
    fail(breaker, A, 2);
    breaker.recordSuccess(A);
    fail(breaker, A, 2);
    expect(breaker.isOpen(A)).toBe(false);
    fail(breaker, A, 1);
    expect(breaker.isOpen(A)).toBe(true);
  });

  test('obwód jest otwarty przez 30 s od trzeciej porażki, potem przepuszcza próbę', () => {
    const breaker = createBreaker();
    fail(breaker, A, 2);
    vi.advanceTimersByTime(10_000);
    fail(breaker, A, 1);
    vi.advanceTimersByTime(RESET_MS - 1);
    expect(breaker.isOpen(A)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(breaker.isOpen(A)).toBe(false);
  });

  test('nieudana próba od razu otwiera obwód na kolejne pełne 30 s', () => {
    const breaker = createBreaker();
    fail(breaker, A, 3);
    vi.advanceTimersByTime(RESET_MS);
    expect(breaker.isOpen(A)).toBe(false);
    // Próba trwała 5 s: nowe okno liczy się od jej porażki, nie od chwili przepuszczenia.
    vi.advanceTimersByTime(5000);
    fail(breaker, A, 1);
    expect(breaker.isOpen(A)).toBe(true);
    vi.advanceTimersByTime(RESET_MS - 1);
    expect(breaker.isOpen(A)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(breaker.isOpen(A)).toBe(false);
  });

  test('w trakcie próby kolejne pytania widzą obwód otwarty', () => {
    const breaker = createBreaker();
    fail(breaker, A, 3);
    vi.advanceTimersByTime(RESET_MS);
    expect([1, 2, 3].map(() => breaker.isOpen(A))).toEqual([false, true, true]);
    breaker.recordSuccess(A);
    expect([1, 2, 3].map(() => breaker.isOpen(A))).toEqual([false, false, false]);
  });

  test('próba bez zapisanego wyniku: po kolejnych 30 s znów jedna próba', () => {
    const breaker = createBreaker();
    fail(breaker, A, 3);
    vi.advanceTimersByTime(RESET_MS);
    for (let i = 0; i < 3; i++) {
      expect(breaker.isOpen(A)).toBe(false);
      vi.advanceTimersByTime(RESET_MS - 1);
      expect(breaker.isOpen(A)).toBe(true);
      vi.advanceTimersByTime(1);
    }
  });

  test('udana próba zamyka obwód w pełni: znów potrzeba trzech porażek', () => {
    const breaker = createBreaker();
    fail(breaker, A, 3);
    vi.advanceTimersByTime(RESET_MS);
    expect(breaker.isOpen(A)).toBe(false);
    breaker.recordSuccess(A);
    fail(breaker, A, 2);
    expect(breaker.isOpen(A)).toBe(false);
    fail(breaker, A, 1);
    expect(breaker.isOpen(A)).toBe(true);
  });

  test('adresy mają osobne liczniki: porażki i sukcesy jednego nie ruszają drugiego', () => {
    const breaker = createBreaker();
    fail(breaker, A, 2);
    fail(breaker, B, 1);
    expect(breaker.isOpen(A)).toBe(false);
    expect(breaker.isOpen(B)).toBe(false);
    fail(breaker, A, 1);
    expect(breaker.isOpen(A)).toBe(true);
    expect(breaker.isOpen(B)).toBe(false);
    breaker.recordSuccess(B);
    expect(breaker.isOpen(A)).toBe(true);
  });

  test('każda fabryka ma osobny stan, a reset() czyści tylko własny, dla wszystkich adresów', () => {
    const first = createBreaker();
    const second = createBreaker();
    fail(first, A, 3);
    fail(first, B, 3);
    expect(second.isOpen(A)).toBe(false);
    fail(second, A, 3);

    first.reset();
    expect(first.isOpen(A)).toBe(false);
    expect(first.isOpen(B)).toBe(false);
    expect(second.isOpen(A)).toBe(true);

    // Po resecie licznik rusza od zera, nie od dwóch porażek jak przy próbie po 30 s.
    fail(first, A, 2);
    expect(first.isOpen(A)).toBe(false);
  });
});

describe('wyłącznik w klientach', () => {
  const TEXT = 'Pan Iksiński';
  const MASKED = 'Pan [IMIĘ I NAZWISKO]';
  const ok = () => new Response(JSON.stringify({ redacted: MASKED, found: [] }), { status: 200 });
  const down = () => new Response('awaria', { status: 500 });

  test('nerRedact: sukces zeruje licznik porażek', async () => {
    const replies = [down, down, ok, down, down, down];
    const fetchMock = vi.fn(async () => (replies.shift() ?? ok)());
    vi.stubGlobal('fetch', fetchMock);

    const results: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      results.push((await nerRedact(TEXT, { url: A }))?.redacted ?? null);
    }
    // Siódme wywołanie dostałoby poprawną odpowiedź, ale obwód jest już otwarty.
    expect(results).toEqual([null, null, MASKED, null, null, null, null]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  test('nerRedact: po 30 s jedna nieudana próba znów wstrzymuje wywołania', async () => {
    const fetchMock = vi.fn(async () => down());
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 4; i++) await nerRedact(TEXT, { url: A });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(RESET_MS);
    expect(await nerRedact(TEXT, { url: A })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(await nerRedact(TEXT, { url: A })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('nerRedact: z równoległych wywołań po 30 s do usługi idzie jedno', async () => {
    const fetchMock = vi.fn(async () => down());
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 3; i++) await nerRedact(TEXT, { url: A });
    vi.advanceTimersByTime(RESET_MS);
    await Promise.all(Array.from({ length: 10 }, () => nerRedact(TEXT, { url: A })));
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  test('nerRedact: wywołanie z pustym początkiem tekstu nie zużywa próby', async () => {
    const fetchMock = vi.fn(async () => down());
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 3; i++) await nerRedact(TEXT, { url: A });
    vi.advanceTimersByTime(RESET_MS);
    await nerRedact('[PESEL]', { url: A, maxChars: 3 });
    fetchMock.mockImplementation(async () => ok());
    expect((await nerRedact(TEXT, { url: A }))?.redacted).toBe(MASKED);
  });

  test('nerRedact: po 30 s działająca usługa wraca do użycia', async () => {
    let reply = down;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => reply()),
    );
    for (let i = 0; i < 3; i++) await nerRedact(TEXT, { url: A });
    reply = ok;
    expect(await nerRedact(TEXT, { url: A })).toBeNull();
    vi.advanceTimersByTime(RESET_MS);
    expect((await nerRedact(TEXT, { url: A }))?.redacted).toBe(MASKED);
    expect((await nerRedact(TEXT, { url: A }))?.redacted).toBe(MASKED);
  });

  test('otwarty obwód NER nie blokuje innego adresu NER ani LLM pod tym samym adresem', async () => {
    const fetchMock = vi.fn(async (_url: string) => down());
    vi.stubGlobal('fetch', fetchMock);
    for (let i = 0; i < 4; i++) await nerRedact(TEXT, { url: A });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await nerRedact(TEXT, { url: B });
    await llmRedact(TEXT, { url: A, model: 'm' });
    expect(fetchMock.mock.calls.slice(3).map(([url]) => url)).toEqual([
      `${B}/redact`,
      `${A}/api/chat`,
    ]);
  });
});
