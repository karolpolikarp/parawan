/**
 * CLI (bin/anonimizator.js) uruchamiane jako osobny proces, tak jak woła je most i potok w powłoce:
 * kody wyjścia, rozdział stdout (wynik) i stderr (komunikaty), pliki, `--out`, statystyki.
 * Zgodność z poleceniem `parawan` i złe wiersze `--jsonl` sprawdza paczki-npm.test.ts.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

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
  });
});
