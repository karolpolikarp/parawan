import { redactPII } from 'anonimizator';
import { describe, expect, test } from 'vitest';
import { applyCorrections, correctionCounts, type Decision, listedCount } from './corrections';
import { decodeText } from './files';
import {
  KEEP_MAX_LINE,
  KEEP_MAX_VALUES,
  keepLines,
  looksLikeKeepList,
  matchKeepList,
  mergeKeepLists,
  parseKeepList,
} from './keep-list';
import { finalText, keepListName, textForDownload } from './output';
import { correctionLines } from './publikacja';
import { alignSpans, type Span } from './spans';

/** Zakresy automatu jak w aplikacji i numery tych, które odsłania lista. */
function run(text: string, list: string, opts: Parameters<typeof redactPII>[1] = {}) {
  const { redacted } = redactPII(text, opts);
  const spans = alignSpans(text, redacted)?.spans;
  if (!spans) throw new Error(`brak zakresów: ${text.slice(0, 60)}`);
  const { listed, unused } = matchKeepList(text, spans, parseKeepList(list));
  const out = (decisions: Decision[] = []): string =>
    finalText({ redacted, original: text, spans, decisions, listed });
  return { redacted, spans, listed, unused, out };
}

/** Czy osoba z listy odsłania znacznik z `inText` (sam zakres, bez pytania rdzenia o wykrycie). */
function opens(onList: string, inText: string, tokens = ['IMIĘ I NAZWISKO']): boolean {
  const span: Span = {
    start: 0,
    end: inText.length,
    tokens,
    gaps: tokens.slice(1).map(() => ' '),
    source: 'auto',
  };
  return matchKeepList(inText, [span], parseKeepList(onList)).listed.size === 1;
}

describe('osoba z listy', () => {
  test('odmiana imienia i nazwiska w piśmie zostaje jawna, strona dalej zakryta', () => {
    const text =
      'Wniosek do Pana Jana Kowalskiego złożyła Pani Anna Wierzbicka.\n' +
      'Pismo przekazano Janowi Kowalskiemu.\nZ poważaniem\nJan Kowalski';
    const r = run(text, 'Jan Kowalski');
    expect(r.listed.size).toBe(3);
    expect(r.out()).toBe(text.replace('Anna Wierzbicka', '[IMIĘ I NAZWISKO]'));
  });

  test.each([
    [
      'Jan Kowalski',
      'JAN KOWALSKI,Jana Kowalskiego,Janowi Kowalskiemu,Janem Kowalskim,Janie Kowalskim',
    ],
    ['Anna Kowalska', 'Anny Kowalskiej,Annie Kowalskiej,Annę Kowalską,Anną Kowalską'],
    ['Piotr Nowak', 'Piotra Nowaka,Piotrowi Nowakowi,Piotrem Nowakiem,Piotrze Nowaku'],
    ['Marek Wróbel', 'Marka Wróbla,Markowi Wróblowi,Markiem Wróblem,Marku Wróblu'],
    ['Barbara Nowak', 'Barbary Nowak,Barbarze Nowak,Barbarę Nowak,Barbarą Nowak'],
    ['Agnieszka Duda', 'Agnieszki Dudy,Agnieszce Dudzie,Agnieszkę Dudę,Agnieszką Dudą'],
    ['Jan Sikora', 'Jana Sikory,Janowi Sikorze,Jana Sikorę,Janem Sikorą'],
    ['Jerzy Konieczny', 'Jerzego Koniecznego,Jerzemu Koniecznemu,Jerzym Koniecznym'],
    ['Maria Konieczna', 'Marii Koniecznej,Marię Konieczną'],
    ['Alicja Maj', 'Alicji Maj,Alicję Maj'],
    ['Paweł Stępień', 'Pawła Stępnia,Pawłowi Stępniowi,Pawłem Stępniem'],
    ['Józef Zając', 'Józefa Zająca,Józefowi Zającowi'],
    ['Anna Nowak-Kowalska', 'Anny Nowak-Kowalskiej,Annę Nowak-Kowalską'],
    ['Jan Nowak-Kowalski', 'Jana Nowak-Kowalskiego,Jana Nowaka-Kowalskiego'],
    ['Jan Adam Kowalski', 'Jana Adama Kowalskiego'],
    ['Kuba Kowalski', 'Kuby Kowalskiego'],
  ])('%s: %s', (name, forms) => {
    for (const f of [name, ...forms.split(',')]) expect(opens(name, f), f).toBe(true);
    expect(opens(name, `${name} 44051401359`)).toBe(false);
  });

  test.each([
    // inne imię, samo nazwisko, inicjał
    [
      'Jan Kowalski',
      'Adam Kowalski,Anna Kowalska,Janusz Kowalski,Janina Kowalska,Kowalski,J. Kowalski',
    ],
    ['Jan Kowalski', 'Jana Kowalska,Janie Kowalskiej,Jan Adam Kowalski,Jan Kowalczyk,Jan Kowalscy'],
    // ten sam temat imienia, inna płeć
    ['Daniel Kowalski', 'Daniela Kowalska,Danieli Kowalskiej'],
    ['Daniela Kowalska', 'Daniel Kowalski,Daniela Kowalskiego'],
    ['Stanisław Nowak', 'Stanisława Nowak,Stanisławy Nowak,Stanisławie Nowak,Stanisławę Nowak'],
    ['Stanisława Nowak', 'Stanisław Nowak,Stanisława Nowaka,Stanisławie Nowaku'],
    ['Stanisław Sikora', 'Stanisława Sikora,Stanisławy Sikory,Stanisławie Sikorze'],
    ['Stanisława Sikora', 'Stanisław Sikora,Stanisława Sikory,Stanisławie Sikorze'],
    ['Maria Nowak', 'Marek Nowak,Mariusz Nowak,Marian Nowak'],
    // samo nazwisko na liście nikogo nie odsłania
    ['Kowalski', 'Jan Kowalski,Kowalski,Kowalskiego'],
    ['J. Nowak', 'J. Nowaka,Jan Nowak'],
  ])('%s nie odsłania: %s', (name, others) => {
    for (const o of others.split(',')) expect(opens(name, o), o).toBe(false);
  });

  test('inna osoba o tym samym nazwisku zostaje zakryta w piśmie', () => {
    const text = 'Wójt Jan Kowalski wezwał Annę Kowalską i Adama Kowalskiego.';
    expect(run(text, 'Jan Kowalski').out()).toBe(
      'Wójt Jan Kowalski wezwał [IMIĘ I NAZWISKO] i [IMIĘ I NAZWISKO].',
    );
    const only = run(text, 'Kowalski');
    expect(only.listed.size).toBe(0);
    expect(only.unused).toBe(1);
    expect(only.out()).toBe(only.redacted);
  });

  test('działa tak samo w trybie „Rozróżniaj osoby”', () => {
    const text = 'Pan Jan Kowalski i Pani Anna Wierzbicka.';
    expect(run(text, 'Jan Kowalski', { pseudonyms: true }).out()).toMatch(
      /^Pan Jan Kowalski i Pani \[OSOBA-[A-Z]\]\.$/,
    );
  });
});

describe('e-mail, numery i adres', () => {
  test('e-mail bez wielkości liter, inny adres zakryty', () => {
    const text = 'Kontakt: Sekretariat@gmina.example.pl, j.wierzbicki@example.com';
    expect(run(text, 'sekretariat@gmina.example.pl').out()).toBe(
      'Kontakt: Sekretariat@gmina.example.pl, [EMAIL]',
    );
  });

  test('NIP w dwóch zapisach, po cyfrach, w obie strony', () => {
    const text = 'Strona ma NIP: 526-10-40-828, a na fakturze NIP 5261040828. NIP 123-456-32-18.';
    for (const nip of ['526-10-40-828', '5261040828', 'NIP: 526 104 08 28', 'PL5261040828']) {
      const r = run(text, nip);
      expect(r.listed.size, nip).toBe(2);
      expect(r.out(), nip).toBe(text.replace('123-456-32-18', '[NIP]'));
    }
  });

  test('telefon z numerem kraju i bez, numer wewnętrzny albo inny numer nie pasuje', () => {
    for (const t of ['600 700 800', '+48 600-700-800', '0048600700800'])
      expect(opens('+48 600 700 800', t, ['TELEFON']), t).toBe(true);
    expect(opens('600700800', '600 700 800 wew. 12', ['TELEFON'])).toBe(false);
    expect(opens('600700800', '600 700 801', ['TELEFON'])).toBe(false);
    // numer w wierszu z innym tekstem to nie sam numer
    expect(opens('Jan Kowalski 600700800', '600 700 800', ['TELEFON'])).toBe(false);
  });

  test('zakres z kilkoma danymi zostaje zakryty, wyjątek to części jednego adresu', () => {
    expect(opens('07-215 Brzozowa', '07-215 Brzozowa', ['KOD-POCZTOWY', 'MIEJSCOWOŚĆ'])).toBe(true);
    expect(opens('07-215', '07-215 Brzozowa', ['KOD-POCZTOWY', 'MIEJSCOWOŚĆ'])).toBe(false);
    const group = ['IMIĘ I NAZWISKO', 'PESEL'];
    for (const v of ['Jan Kowalski', '44051401359', 'Jan Kowalski 44051401359'])
      expect(opens(v, 'Jan Kowalski 44051401359', group), v).toBe(false);
  });
});

test('nazwisko z PESEL-em pod jednym znacznikiem zostaje zakryte, samo nazwisko obok jest jawne', () => {
  const text = 'Jan Kowalski 44051401359\nPodpisał: Jan Kowalski';
  const r = run(text, 'Jan Kowalski');
  expect(r.spans[0].tokens).toEqual(['IMIĘ I NAZWISKO', 'PESEL']);
  expect(r.out()).toBe('[IMIĘ I NAZWISKO] [PESEL]\nPodpisał: Jan Kowalski');
});

describe('ręczne poprawki a lista', () => {
  const text = 'Wójt Jan Kowalski.\nSprawę prowadzi Jan Kowalski.\nStrona: Anna Wierzbicka.';
  const r = run(text, 'Jan Kowalski');
  const [first, second, party] = r.spans;
  const here = (s: Span, kind: 'keep' | 'unmask'): Decision => ({
    kind,
    scope: 'here',
    start: s.start,
    end: s.end,
  });
  const mask = (s: Span): Decision => ({
    kind: 'mask',
    scope: 'here',
    start: s.start,
    end: s.end,
    token: 'IMIĘ I NAZWISKO',
  });
  const apply = (d: Decision[], listed = r.listed) => applyCorrections(text, r.spans, d, listed);

  test('ręczne „Zasłoń” wygrywa, tu i wszędzie', () => {
    expect(r.out()).toContain('Wójt Jan Kowalski.');
    expect(r.out([mask(first)])).toBe(
      'Wójt [IMIĘ I NAZWISKO].\nSprawę prowadzi Jan Kowalski.\nStrona: [IMIĘ I NAZWISKO].',
    );
    const all: Decision = { kind: 'mask', scope: 'all', text: 'Kowalski', token: 'DANE' };
    expect(r.out([all])).not.toContain('Kowalski');
    expect(correctionCounts(apply([mask(first)]))).toEqual({ kept: 0, masked: 0 });
    expect(listedCount(apply([mask(first)]))).toBe(1);
  });

  test('zasłonięcie szersze niż miejsce z listy i jego cofnięcie wraca do listy', () => {
    const wide: Decision = { ...mask(first), start: 0, token: 'DANE' } as Decision;
    expect(r.out([wide])).toMatch(/^\[DANE\]\./);
    const back = apply([wide, here({ ...first, start: 0 }, 'unmask')]);
    expect(back.kept).toEqual([first, second]);
    expect(back.byList).toEqual([true, true]);
  });

  test('miejsce odsłonięte też ręcznie liczy się jako ręczne i zostaje po wyłączeniu listy', () => {
    const d = [here(first, 'keep'), here(party, 'keep')];
    const c = apply(d);
    expect(c.effects).toEqual([1, 1]);
    expect(correctionCounts(c)).toEqual({ kept: 2, masked: 0 });
    expect(listedCount(c)).toBe(1);
    expect(apply(d, new Set()).kept).toEqual([first, party]);
  });

  test('protokół podaje miejsca z listy tylko przy włączonej liście', () => {
    expect(correctionLines(0, 0)).toHaveLength(2);
    expect(correctionLines(1, 0, 3).at(-1)).toBe(
      'Zostawiono jawne z listy „Zostaw jawne”: 3 miejsca.',
    );
  });
});

describe('zapis i odczyt listy', () => {
  const list = 'Jan Kowalski\nŁucja Żółć\nsekretariat@gmina.example.pl\n526-10-40-828';

  test('plik .txt po zapisie i odczycie daje tę samą listę', () => {
    const file = textForDownload(`${keepLines(list).join('\n')}\n`);
    expect(file).toContain('\r\n');
    const back = decodeText(new TextEncoder().encode(file)).text;
    expect(looksLikeKeepList(back)).toBe(true);
    expect(mergeKeepLists('', back)).toBe(list);
    expect(keepListName(new Date(2026, 11, 5))).toBe('lista-zostaw-jawne-2026-12-05.txt');
  });

  test('wczytanie dopisuje brakujące wartości bez powtórzeń i pustych wierszy', () => {
    expect(mergeKeepLists('Jan Kowalski\n\n', 'JAN KOWALSKI\r\n  Anna  Nowak \r\n')).toBe(
      'Jan Kowalski\nAnna Nowak',
    );
  });

  test('pismo zamiast listy i pusty plik są odrzucane', () => {
    expect(looksLikeKeepList(' \n\n')).toBe(false);
    expect(looksLikeKeepList('a'.repeat(KEEP_MAX_LINE + 1))).toBe(false);
    const many = Array.from({ length: KEEP_MAX_VALUES + 1 }, (_, i) => `w${i}`).join('\n');
    expect(looksLikeKeepList(many)).toBe(false);
  });
});
