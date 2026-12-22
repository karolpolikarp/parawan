/**
 * CLI (bin/anonimizator.js) uruchamiane jako osobny proces, tak jak woła je most i potok w powłoce:
 * kody wyjścia, rozdział stdout (wynik) i stderr (komunikaty), pliki, `--out`, statystyki.
 * Zgodność z poleceniem `parawan` i złe wiersze `--jsonl` sprawdza paczki-npm.test.ts.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

// Uzupełnienie node-test.d.ts o `spawn`, używany tylko tutaj.
declare module 'node:child_process' {
  interface Odczyt {
    setEncoding(encoding: 'utf8'): Odczyt;
    on(zdarzenie: 'data', odbierz: (porcja: string) => void): Odczyt;
    once(zdarzenie: 'data' | 'close', odbierz: () => void): Odczyt;
    pause(): void;
    resume(): void;
    destroy(): void;
  }
  function spawn(
    file: string,
    args: readonly string[],
    options: { cwd: string },
  ): {
    stdin: { write(dane: string | Uint8Array): void; end(dane?: string): void };
    stdout: Odczyt;
    stderr: Odczyt;
    once(zdarzenie: 'close', odbierz: (status: number | null) => void): void;
  };
}

const BIN = fileURLToPath(new URL('../bin/anonimizator.js', import.meta.url));
const BOM = '\uFEFF';

let katalog = '';
beforeEach(() => {
  katalog = mkdtempSync(join(tmpdir(), 'anonimizator-cli-'));
});
afterEach(() => {
  rmSync(katalog, { recursive: true, force: true });
});

/** spawnSync, bo execFileSync rzuca wyjątek przy kodzie wyjścia innym niż 0. */
const cli = (args: string[], input = '') => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [BIN, ...args], {
    cwd: katalog,
    input,
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
};

/** Proces sterowany w trakcie działania: wejście w porcjach, zamknięcie potoku po stronie odbiorcy. */
const cliNaZywo = (args: string[]) => {
  const proces = spawn(process.execPath, [BIN, ...args], { cwd: katalog });
  const wynik = { stdout: '', stderr: '' };
  proces.stdout.setEncoding('utf8').on('data', (d: string) => {
    wynik.stdout += d;
  });
  proces.stderr.setEncoding('utf8').on('data', (d: string) => {
    wynik.stderr += d;
  });
  const koniec = new Promise<{ status: number | null } & typeof wynik>((gotowe) => {
    proces.once('close', (status) => gotowe({ status, ...wynik }));
  });
  return { proces, koniec };
};

const zapisz = (nazwa: string, tresc: string) => writeFileSync(join(katalog, nazwa), tresc, 'utf8');

// Start procesu Node na obciążonej maszynie trwa dłużej niż domyślny limit testu.
describe('CLI anonimizator', { timeout: 60_000 }, () => {
  describe('kody wyjścia', () => {
    test('nieznana opcja: kod 2 (kontrakt mostu), nazwa opcji na stderr, pusty stdout', () => {
      const { status, stdout, stderr } = cli(['--nieznana']);
      expect(status).toBe(2);
      expect(stdout).toBe('');
      expect(stderr.split('\n')[0]).toBe('Nieznana opcja: --nieznana');
    });

    test.each(['--out', '-o'])('%s bez ścieżki: kod 2 i komunikat', (opcja) => {
      expect(cli([opcja])).toEqual({
        status: 2,
        stdout: '',
        stderr: 'Błąd: --out wymaga ścieżki pliku.\n',
      });
    });

    test('brak jednego z plików: kod 1, na stdout nie trafia część wyniku', () => {
      zapisz('jest.txt', 'PESEL 44051401359');
      const { status, stdout, stderr } = cli(['jest.txt', 'nie-ma.txt']);
      expect(status).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toMatch(/^Błąd odczytu: ENOENT/);
    });

    test('błąd zapisu --out: kod 1 i komunikat bez śladu stosu', () => {
      zapisz('pismo.txt', 'PESEL 44051401359');
      const { status, stdout, stderr } = cli(['pismo.txt', '--out', 'nie/ma/wynik.txt']);
      expect(status).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toMatch(/^Błąd zapisu: ENOENT.*\n$/);
    });

    test.each([
      { tryb: 'plik', args: ['pismo.txt', '-q'], wejscie: '' },
      { tryb: '--jsonl', args: ['--jsonl'], wejscie: '{"id":1,"text":"x"}\n' },
    ])('potok zamknięty przez odbiorcę ($tryb): kod 1, pusty stderr', async (p) => {
      zapisz('pismo.txt', 'PESEL 44051401359');
      const { proces, koniec } = cliNaZywo(p.args);
      await new Promise<void>((gotowe) => {
        proces.stdout.once('close', gotowe);
        proces.stdout.destroy();
      });
      proces.stdin.end(p.wejscie);
      expect(await koniec).toEqual({ status: 1, stdout: '', stderr: '' });
    });

    test.each(['--help', '-h'])('%s: kod 0, pomoc na stdout', (opcja) => {
      const { status, stdout, stderr } = cli([opcja]);
      expect(status).toBe(0);
      expect(stdout.split('\n')[0]).toBe(
        'anonimizator: lokalna redakcja polskich danych osobowych (PII)',
      );
      expect(stderr).toBe('');
    });
  });

  describe('pliki i stdin', () => {
    test('kilka plików: BOM zdjęty z każdego, treści złączone znakiem nowego wiersza', () => {
      zapisz('a.txt', `${BOM}Jan Kowalski, PESEL 44051401359\n`);
      zapisz('b.txt', `${BOM}mail x@y.pl`);
      expect(cli(['a.txt', 'b.txt'])).toEqual({
        status: 0,
        stdout: '[IMIĘ I NAZWISKO], PESEL [PESEL]\n\nmail [EMAIL]',
        stderr: 'Zamaskowano 3 wystąpienia: adres e-mail, PESEL, imię i nazwisko.\n',
      });
    });

    test('--out: wynik tylko w pliku, statystyki dalej na stderr, wejście bez zmian', () => {
      const tresc = 'Jan Kowalski, PESEL 44051401359\n';
      zapisz('pismo.txt', tresc);
      expect(cli(['pismo.txt', '--out', 'wynik.txt'])).toEqual({
        status: 0,
        stdout: '',
        stderr: 'Zamaskowano 2 wystąpienia: PESEL, imię i nazwisko.\n',
      });
      expect(readFileSync(join(katalog, 'wynik.txt'), 'utf8')).toBe(
        '[IMIĘ I NAZWISKO], PESEL [PESEL]\n',
      );
      expect(readFileSync(join(katalog, 'pismo.txt'), 'utf8')).toBe(tresc);
    });

    test('BOM ze stdin nie trafia do wyniku', () => {
      expect(cli(['-q'], `${BOM}PESEL 44051401359`)).toEqual({
        status: 0,
        stdout: 'PESEL [PESEL]',
        stderr: '',
      });
    });
  });

  describe('statystyki na stderr', () => {
    test('tekst bez danych: wyjście równe wejściu i osobny komunikat', () => {
      expect(cli([], 'brak danych')).toEqual({
        status: 0,
        stdout: 'brak danych',
        stderr: 'Nie wykryto danych osobowych.\n',
      });
    });

    const maile = (ile: number) =>
      Array.from({ length: ile }, (_, i) => `${String.fromCharCode(97 + i)}@firma.pl`).join(', ');

    // 12 i 22 rozdzielają wyjątek dla „nastek” od zwykłej reguły końcówki 2–4.
    test.each([
      ['Zamaskowano 1 wystąpienie: PESEL.', 'PESEL 44051401359'],
      ['Zamaskowano 5 wystąpień: adres e-mail, PESEL.', `PESEL 44051401359, ${maile(4)}`],
      ['Zamaskowano 12 wystąpień: adres e-mail.', maile(12)],
      ['Zamaskowano 22 wystąpienia: adres e-mail.', maile(22)],
    ])('odmiana liczebnika: %s', (komunikat, wejscie) => {
      expect(cli([], wejscie).stderr).toBe(`${komunikat}\n`);
    });
  });

  test('--osoby z -q: ta sama osoba pod tą samą literą, bez statystyk', () => {
    expect(cli(['--osoby', '-q'], 'Jan Kowalski i Anna Nowak. Jan Kowalski wyszedł.')).toEqual({
      status: 0,
      stdout: '[OSOBA-A] i [OSOBA-B]. [OSOBA-A] wyszedł.',
      stderr: '',
    });
  });

  describe('--jsonl', () => {
    type Odpowiedz = { id: unknown; redacted?: string; found?: { type: string; count: number }[] };
    const most = (args: string[], zadania: object[]) => {
      const { status, stdout, stderr } = cli(
        ['--jsonl', ...args],
        zadania.map((z) => JSON.stringify(z)).join('\n'),
      );
      const odpowiedzi: Odpowiedz[] = stdout
        .trim()
        .split('\n')
        .map((l: string) => JSON.parse(l));
      return { status, stderr, odpowiedzi };
    };

    test('--bez-tekstu: samo id i found, bez pola redacted; kod 0 po zamknięciu stdin', () => {
      const zadania = [
        { id: 'a', text: 'Jan Kowalski, PESEL 44051401359' },
        { text: 'x' },
        { id: 0, text: 'mail x@y.pl' },
        { id: 2, text: '' },
      ];
      expect(most(['--bez-tekstu', '--osoby'], zadania)).toEqual({
        status: 0,
        stderr: '',
        odpowiedzi: [
          {
            id: 'a',
            found: [
              { type: 'PESEL', count: 1 },
              { type: 'IMIE', count: 1 },
            ],
          },
          { id: null, found: [] },
          { id: 0, found: [{ type: 'EMAIL', count: 1 }] },
          { id: 2, found: [] },
        ],
      });
    });

    test('--osoby działa też w trybie mostu, litery liczone osobno dla każdego tekstu', () => {
      const { odpowiedzi } = most(
        ['--osoby'],
        [
          { id: 1, text: 'Jan Kowalski i Anna Nowak' },
          { id: 2, text: 'Anna Nowak' },
        ],
      );
      expect(odpowiedzi.map((o) => o.redacted)).toEqual(['[OSOBA-A] i [OSOBA-B]', '[OSOBA-A]']);
    });

    test.each([
      ['U+2028', '\u2028'],
      ['U+2029', '\u2029'],
    ])('%s w tekście nie dzieli wiersza: jedna odpowiedź na zapytanie', (_, znak) => {
      const { odpowiedzi } = most(
        [],
        [
          { id: 1, text: `PESEL 44051401359${znak}mail a@b.pl` },
          { id: 2, text: 'mail x@y.pl' },
        ],
      );
      expect(odpowiedzi.map(({ id, redacted }) => ({ id, redacted }))).toEqual([
        { id: 1, redacted: `PESEL [PESEL]${znak}mail [EMAIL]` },
        { id: 2, redacted: 'mail [EMAIL]' },
      ]);
    });

    // node:readline dzieli na U+2028 i U+2029, Pythonowe splitlines() także na U+0085.
    test('odpowiedź bez surowych znaków, na których odbiorca dzieli wiersze', () => {
      const text = 'a\u0085b\u2028c\u2029d';
      const { stdout } = cli(['--jsonl'], `${JSON.stringify({ id: text, text })}\n`);
      expect(stdout).not.toMatch(/[\u0085\u2028\u2029]/);
      expect(JSON.parse(stdout)).toEqual({ id: text, redacted: text, found: [] });
    });

    test('CRLF, puste wiersze i ostatni wiersz bez znaku końca', () => {
      const { status, stdout } = cli(
        ['--jsonl'],
        '{"id":1,"text":"a"}\r\n\r\n  \n{"id":2,"text":"b"}\n\n{"id":3,"text":"c"}',
      );
      expect(status).toBe(0);
      expect(stdout).toBe(
        [1, 2, 3].map((id) => `{"id":${id},"redacted":"${' abc'[id]}","found":[]}\n`).join(''),
      );
    });

    test('zły wiersz: stały komunikat bez fragmentu wejścia', () => {
      const { status, stdout } = cli(
        ['--jsonl', '--bez-tekstu'],
        'Jan Nowak\n{"id":1,"text":"Jan Nowak\n',
      );
      const blad = '{"id":null,"error":"wiersz nie jest poprawnym JSON-em"}\n';
      expect(status).toBe(0);
      expect(stdout).toBe(blad + blad);
    });

    test('znak wielobajtowy na granicy porcji wejścia', async () => {
      const { proces, koniec } = cliNaZywo(['--jsonl']);
      // Odpowiedź na pierwszy wiersz potwierdza, że proces czyta już wejście, więc kolejne bajty
      // przychodzą osobno, a nie zebrane w potoku podczas startu.
      await new Promise<void>((gotowe) => {
        proces.stdout.once('data', gotowe);
        proces.stdin.write('{"id":0,"text":""}\n');
      });
      for (const bajt of new TextEncoder().encode('{"id":1,"text":"żółć €😀"}\n')) {
        proces.stdin.write(Uint8Array.of(bajt));
        await new Promise((gotowe) => setTimeout(gotowe, 5));
      }
      proces.stdin.end();
      const { status, stdout } = await koniec;
      expect(status).toBe(0);
      expect(stdout.split('\n')[1]).toBe('{"id":1,"redacted":"żółć €😀","found":[]}');
    });

    test('zamknięcie stdin nie ucina odpowiedzi czekających na wolnego odbiorcę', async () => {
      const ile = 300;
      const text = 'a '.repeat(2000);
      const { proces, koniec } = cliNaZywo(['--jsonl']);
      proces.stdout.pause();
      proces.stdin.end(
        Array.from({ length: ile }, (_, id) => JSON.stringify({ id, text })).join('\n'),
      );
      await new Promise((gotowe) => setTimeout(gotowe, 1500));
      proces.stdout.resume();
      const { status, stdout } = await koniec;
      expect(status).toBe(0);
      expect(
        stdout
          .trimEnd()
          .split('\n')
          .map((l: string) => JSON.parse(l).id),
      ).toEqual(Array.from({ length: ile }, (_, id) => id));
    });
  });
});
