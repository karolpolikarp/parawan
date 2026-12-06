// Idempotencja redakcji na realistycznych pismach: ponowny przebieg na wyniku nic nie zmienia.
// Placeholdery nie mają cyfr ani „@”, ale kotwice kontekstowe liczone po masce potrafiły rozstrzygnąć
// inaczej niż na oryginale (s3_budownictwo_01: „Pana [IMIĘ I NAZWISKO]” brane za zwrot do adresata
// zakrywało w 2. przebiegu sygnaturę cytowanego wyroku NSA). Tylko części robocze serii 2–5: część
// odłożona służy do oceny, nie do strojenia. 165 pism × 2 przebiegi trwa kilka sekund.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { redactPII } from './index';
import { LIMIT_TESTU_CZASU } from './pomiar-czasu';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SETS = ['seria-2', 'seria-3', 'seria-4', 'seria-5'];

test.each(SETS)(
  'idempotencja: redactPII(redactPII(x)) === redactPII(x) na pismach %s/robocza',
  (set) => {
    const dir = join(ROOT, 'test-data', set, 'robocza', 'txt');
    expect(existsSync(dir), dir).toBe(true);
    const files = readdirSync(dir).filter((f) => f.endsWith('.txt'));
    expect(files.length).toBeGreaterThan(0);
    const bad: string[] = [];
    for (const f of files) {
      const once = redactPII(readFileSync(join(dir, f), 'utf8')).redacted;
      if (redactPII(once).redacted !== once) bad.push(f);
    }
    expect(bad).toEqual([]);
  },
  LIMIT_TESTU_CZASU,
);

test('idempotencja: maska osoby po „Pana” nie zmienia rozstrzygnięcia o sygnaturze cytowanego wyroku', () => {
  const t =
    'Organ zbadał zarzuty Pana Kozła i ustalił, że ściana stoi 4,2 m od granicy. ' +
    'Ocena ta odpowiada stanowisku NSA wyrażonemu w wyroku z dnia 12 maja 2021 r., sygn. akt II OSK 2408/18. ' +
    'Korespondencję kierowano do pełnomocnika.';
  const once = redactPII(t).redacted;
  expect(once).toContain('II OSK 2408/18');
  expect(redactPII(once).redacted).toBe(once);
});

test('idempotencja: litera przed maską z pierwszego przebiegu zostaje w drugim („klatce B. [IMIĘ I NAZWISKO]”)', () => {
  const once = 'Nauczycielki nie było na klatce B. [IMIĘ I NAZWISKO] potwierdziła, że zeszła.';
  expect(redactPII(once).redacted).toBe(once);
  // Inicjał imienia przed maską w jednym przebiegu dalej idzie do maski.
  expect(redactPII('Rozmawiał z nim mec. J. Kowalski.').redacted).not.toContain('J.');
});
