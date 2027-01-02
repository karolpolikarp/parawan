// Osoba złamana końcem wiersza po roli („Wnioskodawca Krzysztof⏎Wierzbowski”, tekst z PDF). Pary i nazwisko
// z samej morfologii widzą jeden wiersz, więc imię i nazwisko zostawały jawne, a „Jan K.⏎Nowak” dostawało
// dwie maski. Kotwicą jest rola tuż przed imieniem, a nazwisko musi zgadzać się z imieniem w rodzaju
// i przypadku: sam wyraz z wielkiej litery w następnym wierszu to zwykle nagłówek albo nowe zdanie.
import { CAP_WORD, MONTHS_GEN, NM_BOUND, PERSON_MASK_SRC, PL_LO, PL_UP } from '../charset.js';
import type { RedactCtx } from '../context.js';
import { FORM_LABEL_WORDS, TAB_ROLE_LABELS } from '../dict/forms.js';
import { TABLE_HEADER_WORDS } from '../dict/headers.js';
import {
  COLLIDING_NAME_FORMS,
  isFirstNameLike,
  isMaleFirstNameGenitive,
  POLISH_FIRST_NAMES,
} from '../dict/names.js';
import { POLISH_CITIES } from '../dict/places.js';
import { CAPS_ROLE_OBLIQUE } from '../guards/person-context.js';
import { LEGAL_ENTITY_WORDS, PARTY_ROLE_WORDS, ROLE_WORDS, TITLE_WORDS } from '../guards/roles.js';
import {
  COMMON_NOUN_LOOKALIKES,
  declinedASurname,
  HOMOGRAPH_SURNAMES,
  homographBase,
  isGeoAdjective,
  looksLikeSurname,
  surnameBase,
  surnameShaped,
  wifeFormNominative,
} from '../surnames.js';
import { firstNameLemmas } from './person-propagate.js';
import { leftOfPersonSafe, patronBefore } from './person-triggers.js';

// Wyrazy z list ról, które nie są rolą osoby (człony nazw firm), i krewni: „Matki Teresy⏎…” to też patronka.
const NOT_PARTY_ROLE = new Set<string>(
  (
    'piekarnia tartak gospodarstwo warsztat hurtownia sklep apteka przychodnia restauracja pracownia ' +
    'przedsiębiorstwo usługowy usługowa usługowe handlowy handlowa handlowe produkcyjny produkcyjna ' +
    'rolny rolna rolne transportowy budowlany budowlana wielobranżowy ' +
    'matka matki ojciec ojca żona żony mąż męża syn córka dziecko'
  ).split(' '),
);
// Przypadki ról strony, których nie mają pozostałe listy (narzędnik, miejscownik, biernik).
const PARTY_ROLE_OTHER_CASES =
  'świadkiem świadku powodem powodzie powódkę powódką pozwanym pozwaną oskarżonym oskarżoną ' +
  'obwinionym obwinioną podejrzanym podejrzaną pokrzywdzonym pokrzywdzoną poszkodowanym poszkodowaną ' +
  'skazanym skazaną wnioskodawcy wnioskodawcę wnioskodawcą wnioskodawczynię wnioskodawczynią ' +
  'uczestnikiem uczestniku uczestniczce uczestniczkę uczestniczką dłużnikiem dłużniku dłużniczce ' +
  'dłużniczkę dłużniczką wierzycielem wierzycielu wierzycielce wierzycielkę wierzycielką ' +
  'najemcę najemcą pacjenta pacjentki pacjentowi pacjentce pacjentkę pacjentem pacjentką';
const LINE_BREAK_ROLES = new Set<string>(
  [
    ...PARTY_ROLE_WORDS,
    ...ROLE_WORDS,
    ...CAPS_ROLE_OBLIQUE,
    ...TAB_ROLE_LABELS,
    ...PARTY_ROLE_OTHER_CASES.split(' '),
  ].filter((w) => !NOT_PARTY_ROLE.has(w)),
);

const CAPS_WORD = `[${PL_UP}]{3,}(?:-[${PL_UP}]{2,})?`;
const NAME_WORD = `(?:${CAP_WORD}|${CAPS_WORD})`;
// Wyrazy z końca wiersza (rola i najwyżej dwa imiona), inicjał przed końcem wiersza albo za nim i nazwisko.
// Jeden koniec wiersza; odstępy w wierszu to pojedyncze spacje, bo tabulator i kilka spacji dzielą kolumny.
const RE_LINE_BREAK_NAME = new RegExp(
  `(?<![${NM_BOUND}.-])((?:${NAME_WORD} ){0,3}${NAME_WORD})( [${PL_UP}]\\.)?[ \\t]{0,8}\\r?\\n[ \\t]{0,8}` +
    `([${PL_UP}]\\. )?(${NAME_WORD})(?![${NM_BOUND}\\d-])`,
  'g',
);
// Rola tuż przed imieniem, także z dwukropkiem i z „Pan/Pani” albo tytułem po niej.
const RE_ROLE_BEFORE =
  /(?<!\p{L})(\p{L}{4,}):? (?:(?:[Pp]an(?:i|a|u|em|ią)?|dr|mgr|inż\.) ){0,2}$/u;

// Za nazwiskiem: dwukropek (etykieta, mówca), granica komórki, inicjał albo wyraz z wielkiej litery
// („Wierzbowska Anna” na liście, „Miejski Ośrodek”), nazwisko i imię po przecinku jako rekord.
const RE_AFTER_NOT_PERSON = new RegExp(
  `^(?:[ \\t]*[:|\\t]|;[^ \\r\\n]| {2,}[^ \\r\\n]| [${PL_UP}](?:\\.|[${PL_LO}])| ?(?:${PERSON_MASK_SRC}))`,
);
const RE_AFTER_COMMA_WORD = new RegExp(`^,[ \\t]*(${CAP_WORD})(?=[ \\t]*(?:[,;.]|\\r?\\n|$))`);
// Numer domu za nazwą ulicy bez „ul.” („Górnicka 5”); data dalej przepuszcza osobę.
const RE_AFTER_HOUSE_NO = new RegExp(`^ \\d(?!\\d*(?:\\.\\d|\\d{4}| (?:${MONTHS_GEN})))`);
const RE_NEXT_LINE_INITIAL = new RegExp(`^[ \\t]*\\r?\\n[ \\t]*[${PL_UP}]\\. [${PL_UP}]`);

// Homografy, które w następnym wierszu częściej są datą, zawodem albo funkcją niż nazwiskiem.
const LINE_HEAD_HOMOGRAPHS = new Set<string>(
  (
    'piątek sobota niedziela środa kwiecień maj marzec styczeń grudzień lipiec sierpień ' +
    'król kowal rybak krawiec cieśla sołtys starosta dziedzic góral polak czech niemiec turek cygan ' +
    'rak noga żyła paluch'
  ).split(' '),
);

// Przymiotniki o końcówce nazwiska, od których zaczyna się wiersz w piśmie („Małżeńska wspólność…”).
// Na początku następnego wiersza nie ma innego sygnału niż kształt, więc lista jest szersza niż
// NON_SURNAME_ADJ; tylko dla wyrazów spoza słownika nazwisk.
const LINE_HEAD_ADJ = new Set<string>(
  (
    'małżeński panieński kawalerski partnerski narzeczeński macierzyński ojcowski rodzicielski opiekuński ' +
    'braterski sąsiedzki koleżeński członkowski obywatelski konsumencki inwalidzki lekarski ' +
    'pielęgniarski aptekarski farmaceutycki adwokacki radcowski sędziowski kandydacki ' +
    'poselski ministerski burmistrzowski sołecki studencki uczniowski magisterski doktorancki profesorski ' +
    'maklerski kupiecki sklepikarski stolarski kapitański oficerski żołnierski ' +
    'myśliwski pasterski męski żeński ludzki boski miejski wiejski ziemski morski królewski niebieski ' +
    'trybunalski rzymski buddyjski islamski kalwiński luterański mariawicki muzułmański protestancki ' +
    'unicki irlandzki holenderski norweski szwajcarski gruziński wietnamski szkocki'
  ).split(' '),
);
const RE_LINE_HEAD_ADJ = /(?:torsk|cielsk|katolick|yjsk|ijsk)i$/;
// Rzeczowniki i czasowniki o końcówce nazwiska: „Stanowiska stron…”, „Pogłoski…”, „Rozlicz…”.
const RE_LINE_HEAD_NOUN =
  /(?:[iy]sk(?:a|iem)|głosk(?:a|i|ą)|kąsk(?:a|i|ą)|sadzk(?:a|i|ą)|wadzk(?:a|i|ą)|^nock(?:a|i|ą)|^(?:wice)?prezesk(?:a|i|ą)|^zajęci\p{L}+|^klub(?:y|ie|ą|ę)|^(?:po|za|prze|ob|roz|wy|do|na|z|pod)licza?|^(?:obojczyk|haczyk)\p{L}*)$/u;
const lineHeadCommonWord = (p: string): boolean => {
  if (surnameBase(p)) return false;
  const base = p.replace(/(sk|ck|dzk)(?:iego|iemu|iej|im|ą|a)$/, '$1i');
  return LINE_HEAD_ADJ.has(base) || RE_LINE_HEAD_ADJ.test(base) || RE_LINE_HEAD_NOUN.test(p);
};

/** Rodzaj i przypadek, w których może stać forma: „m:mian”, „ż:bier”. */
type Forms = Set<string>;
const forms = (gender: string, cases: string): string[] =>
  cases.split(' ').map((c) => `${gender}:${c}`);
const ALL_CASES = 'mian dop cel bier narz msc';
const MALE_A_NAMES = new Set('kuba barnaba bonawentura kosma jarema zawisza'.split(' '));
const isFeminine = (lemma: string): boolean => lemma.endsWith('a') && !MALE_A_NAMES.has(lemma);

const MALE_GIVEN_ENDINGS: [RegExp, string][] = [
  [/(?:a|ego)$/, 'dop bier'],
  [/(?:owi|emu)$/, 'cel'],
  [/(?:em|im|ym)$/, 'narz msc'],
  [/[eu]$/, 'msc'],
  [/[^aeiouyąęó]$/, 'mian'],
];
const FEMALE_GIVEN_ENDINGS: [RegExp, string][] = [
  [/a$/, 'mian'],
  [/y$/, 'dop'],
  [/i$/, 'dop cel msc'],
  [/ę$/, 'bier'],
  [/ą$/, 'narz'],
  [/e$/, 'cel msc'],
];
const byEnding = (w: string, gender: string, table: [RegExp, string][]): string[] =>
  table.flatMap(([re, cases]) => (re.test(w) ? forms(gender, cases) : []));

/** Formy imienia; rodzaj z pełnego imienia, a gdy nie da się go ustalić, oba. */
function givenForms(word: string): Forms {
  const w = word.toLowerCase().split('-')[0];
  const out: Forms = new Set();
  const lemmas = firstNameLemmas(w);
  if (POLISH_FIRST_NAMES.has(w)) {
    lemmas.push(w);
    out.add(isFeminine(w) ? 'ż:mian' : 'm:mian');
  }
  // „Aleksandra”, „Stanisława” to też dopełniacz imienia męskiego
  if (
    !lemmas.length ||
    lemmas.some((l) => !isFeminine(l)) ||
    isMaleFirstNameGenitive(w) ||
    w === 'aleksandra'
  )
    for (const f of byEnding(w, 'm', MALE_GIVEN_ENDINGS)) out.add(f);
  if (!lemmas.length || lemmas.some(isFeminine))
    for (const f of byEnding(w, 'ż', FEMALE_GIVEN_ENDINGS)) out.add(f);
  return out;
}

const ADJ_SURNAME_FORMS: [RegExp, string[]][] = [
  [/(?:sk|ck|dzk)i$/, forms('m', 'mian')],
  [/(?:sk|ck|dzk)a$/, forms('ż', 'mian')],
  [/(?:sk|ck|dzk)iego$/, forms('m', 'dop bier')],
  [/(?:sk|ck|dzk)iej$/, forms('ż', 'dop cel msc')],
  [/(?:sk|ck|dzk)iemu$/, forms('m', 'cel')],
  [/(?:sk|ck|dzk)im$/, forms('m', 'narz msc')],
  [/(?:sk|ck|dzk)ą$/, forms('ż', 'bier narz')],
];
/** Formy jednego członu nazwiska; liczba mnoga („Wierzbowscy”, „Nowaków”) nie ma żadnej. */
function surnameForms(w: string): Forms {
  const adj = ADJ_SURNAME_FORMS.find(([re]) => re.test(w));
  if (adj) return new Set(adj[1]);
  const out: Forms = new Set();
  // forma podstawowa: mężczyzna w mianowniku, a nazwisko kobiety zakończone spółgłoską się nie odmienia
  if (surnameBase(w) === w || HOMOGRAPH_SURNAMES.has(w) || /(?:icz|czyk)$/.test(w))
    for (const f of [...forms('m', 'mian'), ...forms('ż', w.endsWith('a') ? 'mian' : ALL_CASES)])
      out.add(f);
  const a = declinedASurname(w);
  if (a) for (const c of a.cases) out.add(`m:${c}`).add(`ż:${c}`);
  if (wifeFormNominative(w)) {
    const cases = w.endsWith('ej') ? 'dop cel msc' : w.endsWith('ą') ? 'bier narz' : 'mian';
    for (const f of forms('ż', cases)) out.add(f);
  }
  if (!out.size) {
    if (/owi$/.test(w)) out.add('m:cel');
    else if (/em$/.test(w)) out.add('m:narz');
    else if (/a$/.test(w)) out.add('m:dop').add('m:bier');
    else if (/(?:ie|le|rze|u)$/.test(w)) out.add('m:msc');
  }
  return out;
}

/** Człon nazwiska: słownik, końcówka albo homograf; nie urząd, etykieta, miejscowość ani przymiotnik. */
function surnamePart(p: string): boolean {
  if (
    p.length < 3 ||
    LEGAL_ENTITY_WORDS.has(p) ||
    ROLE_WORDS.has(p) ||
    TITLE_WORDS.has(p) ||
    LINE_BREAK_ROLES.has(p) ||
    FORM_LABEL_WORDS.has(p) ||
    TABLE_HEADER_WORDS.has(p) ||
    COMMON_NOUN_LOOKALIKES.has(p) ||
    POLISH_CITIES.has(p) ||
    COLLIDING_NAME_FORMS.has(p) ||
    isGeoAdjective(p) ||
    lineHeadCommonWord(p)
  )
    return false;
  return surnameShaped(p) || !!homographBase(p) || !!declinedASurname(p);
}

/** Czy nazwisko z następnego wiersza należy do tych imion: człony jak wyżej i wspólny rodzaj z przypadkiem. */
function surnameFits(sur: string, given: string[]): boolean {
  if (isFirstNameLike(sur)) return false;
  const parts = sur.toLowerCase().split('-');
  if (!parts.every(surnamePart)) return false;
  // sam homograf: nie wersalikami (nagłówek) i nie wyraz kalendarza ani zawodu
  if (!parts.some((p) => surnameBase(p) || looksLikeSurname(p) || declinedASurname(p)?.dict)) {
    if (/^\p{Lu}{2}/u.test(sur)) return false;
    if (parts.some((p) => LINE_HEAD_HOMOGRAPHS.has(homographBase(p) ?? p))) return false;
  }
  // „Jan Maria⏎Wierzbowski”: Maria bywa drugim imieniem mężczyzny
  const agreeing = given.filter((g, i) => i === 0 || !/^mari(?:a|i|ę|ą)$/i.test(g));
  const sets = [...parts.map(surnameForms), ...agreeing.map(givenForms)];
  return [...sets[0]].some((f) => sets.every((s) => s.has(f)));
}

const givenWord = (w: string): boolean =>
  COLLIDING_NAME_FORMS.has(w.toLowerCase()) || w.split('-').every(isFirstNameLike);

/**
 * Imię (albo dwa) po roli na końcu wiersza i nazwisko na początku następnego: jedna maska z kluczem
 * nazwiska. „Imię X.⏎Nazwisko” także bez roli, bo imię z inicjałem i nazwisko i tak trafiały pod maski,
 * tylko dwie. Bez trafienia tekst zostaje dla dalszych przebiegów, jak dotąd.
 */
export function passPersonLineBreak(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !ctx.text.includes('\n')) return;
  ctx.text = ctx.text.replace(
    RE_LINE_BREAK_NAME,
    (
      m: string,
      head: string,
      iniBefore: string | undefined,
      iniAfter: string | undefined,
      sur: string,
      offset: number,
      t: string,
    ) => {
      if (iniBefore && iniAfter) return m;
      const words = head.split(' ');
      let k = words.length;
      while (k > 0 && words.length - k < 2 && givenWord(words[k - 1])) k--;
      const given = words.slice(k);
      if (!given.length || !surnameFits(sur, given)) return m;
      const lead = words.slice(0, k).join(' ');
      const at = offset + lead.length + (lead ? 1 : 0);
      const role = RE_ROLE_BEFORE.exec(t.slice(Math.max(0, at - 50), at))?.[1];
      if (!(role && LINE_BREAK_ROLES.has(role.toLowerCase()))) {
        const dict = sur.split('-').some(surnameShaped);
        if (!iniBefore || !dict || (k > 0 && givenWord(words[k - 1])) || !leftOfPersonSafe(t, at))
          return m;
        // Całość wersalikami („JAN K.⏎NOWAK”) poza rolą nie trafia pod żadną maskę: kropka po inicjale
        // kończy tam wiersz nagłówka (passPersonOcrPair też nie łączy takiej pary przez koniec wiersza).
        if ([...given, sur].every((w) => w === w.toUpperCase())) return m;
      }
      if (patronBefore(at, t)) return m;
      const after = t.slice(offset + m.length, offset + m.length + 60);
      if (RE_AFTER_NOT_PERSON.test(after) || RE_AFTER_HOUSE_NO.test(after)) return m;
      const next = RE_AFTER_COMMA_WORD.exec(after)?.[1];
      if (next && isFirstNameLike(next)) return m;
      // „K. Nowak⏎A. Lis”: wiersze listy osób z inicjałem, nie dalszy ciąg imienia
      if (iniAfter && RE_NEXT_LINE_INITIAL.test(after)) return m;
      ctx.bump('IMIE');
      return `${t.slice(offset, at)}${ctx.personMask(sur)}`;
    },
  );
}
