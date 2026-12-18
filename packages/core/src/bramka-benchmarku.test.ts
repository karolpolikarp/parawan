// Bramka benchmarku (`run.mjs --check`) pilnuje recall 100% w kategoriach wymienionych z nazwy. Zmiana nazwy
// w zbiorze albo na liście bramki nie może zostawić kategorii bez progu.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
// @ts-expect-error — brak pliku deklaracji dla modułu .mjs (skrypt benchmarku)
import { buildDataset } from '../../../scripts/benchmark/dataset.mjs';

const RUN = fileURLToPath(new URL('../../../scripts/benchmark/run.mjs', import.meta.url));

test('każda kategoria pilnowana przez bramkę ma w zbiorze dane do zakrycia', () => {
  const list = /for \(const cat of \[([^\]]+)\]/.exec(readFileSync(RUN, 'utf8'))?.[1] ?? '';
  const guarded = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  expect(guarded).toEqual([
    'osoby-podstawowe',
    'osoby-odmiana',
    'osoby-rzadkie',
    'osoby-slownik',
    'strukturalne',
  ]);
  const cases: { category: string; mustMask?: unknown[] }[] = buildDataset().cases;
  const withData = new Set(cases.filter((c) => c.mustMask?.length).map((c) => c.category));
  expect(guarded.filter((cat) => !withData.has(cat))).toEqual([]);
});
