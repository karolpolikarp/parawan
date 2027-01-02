// Pola formularza („Etykieta: wartość", wartość w następnej linii, wiersze z TAB-em).
import { foldAscii, isConfirmedSurname, normalizeSurnameKey } from '../surnames.js';
import type { RedactCtx } from '../context.js';
import {
  FORM_FIELDS,
  FORM_LABEL_WORDS,
  type FormField,
  formLabelOf,
  isEmptyFormValue,
  isFormLabelLine,
  isValidFormValue,
  RE_DATE_VALUE,
  RE_PROPER_WORDS,
  RE_STATE_TREASURY_VALUE,
  stripFormPrefix,
  TAB_ROLE_LABELS,
} from '../dict/forms.js';
import {
  NEXT_LINE_HEADER_WORDS,
  TABLE_GENERIC_HEADERS,
  TAB_HEADER_WORDS,
} from '../dict/headers.js';
import { isFirstNameLike, NOUN_LIKE_FIRST_NAMES, POLISH_FIRST_NAMES } from '../dict/names.js';
import { POLISH_CITIES } from '../dict/places.js';
import { RE_OFFICIAL_ROLE } from '../guards/institution-address.js';
import {
  isPersonRoleValue,
  lowercaseNameLooksLikePerson,
  RE_VALUE_TITLE_OR_INITIAL,
} from '../guards/person-values.js';
import { LEGAL_ENTITY_WORDS, PARTY_ROLE_WORDS, ROLE_WORDS } from '../guards/roles.js';
import { normStructKey, STRUCT_KEYS } from '../struct-keys.js';
import { escapeRe } from '../util.js';
import { RE_FUNCTION_WORD_START } from './health.js';
import { TABLE_OFFICE_WORDS } from './structured.js';

// Wyraz z wielkiej litery sam po tytule („Pani Nguyen") wskazuje, który wyraz wartości z nierozpoznanym
// imieniem i nazwiskiem jest nazwiskiem.
const RE_TITLED_SINGLE =
  /(?<!\p{L})(?:Pan(?:i|a|u|ią|em|ie)?|dr|prof|mgr)\.?[ \t]+(\p{Lu}[\p{Ll}'’-]+)(?![\p{L}'’-])(?![ \t]+\p{Lu})/gu;
// Wpis zastępczy w polu osoby („NN", „nieustalone", „jak wyżej").
const RE_FORM_PERSON_PLACEHOLDER =
  /^(?:n\.?[ \t]?n\.?|x+|nieustal\p{L}*|do[ \t]+uzupełnienia|jak[ \t]+wyżej|j\.[ \t]?w\.?)$/iu;
// Pierwszy wyraz wartości, który robi z niej komórkę urzędu albo rolę („Dział Kadr", „Dom Dziecka").
// Porównanie bez ogonków, bo etykiety bywają z systemów bez polskich znaków („Kierownik Dzialu").
const FORM_NOT_PERSON_HEAD_FOLDED = new Set<string>(
  [
    ...LEGAL_ENTITY_WORDS,
    ...ROLE_WORDS,
    ...'dział działu sekretariat kadry dom biuro'.split(' '),
  ].map(foldAscii),
);
// Wyrazy, które na dowolnej pozycji wartości robią z niej instytucję, komórkę albo rolę („Powiatowe
// Centrum Pomocy Rodzinie"). Bez homografów nazwisk („Sołtys", „Nowa"), te rozstrzyga tylko pierwszy wyraz.
const FORM_NOT_PERSON_ANY = new Set<string>(
  (
    'ośrodek ośrodka centrum pomocy społecznej rodzinie rodziny wspólnota wspólnoty mieszkaniowa ' +
    'gazeta redakcja tygodnik tygodnika dziennik sieć straż pożarna ochotnicza dystrybucja operator ' +
    'paliwa oddział oddziału gmina gminy gminne gminny gminna miejski miejska miejskie powiatowe ' +
    'powiatowy powiatowa miasto miasta wsi placówka zastępcza rodzina recepcja sekretariat projekt ' +
    'projektu informacji kultury fundacja stowarzyszenie spółka spółdzielnia szkoła przedszkole ' +
    'szpital przychodnia urząd urzędu zarząd kancelaria matka ojciec rodzice opiekun opiekunka ' +
    'kierowca noworodek koordynator koordynatorka dyrekcja'
  )
    .split(' ')
    .map(foldAscii),
);
const isInstitutionWord = (w: string): boolean =>
  w
    .toLowerCase()
    .split('-')
    .some((p) => FORM_NOT_PERSON_ANY.has(foldAscii(p)));
// Przymiotnik w kształcie nazwy instytucji („Mieszkaniowa", „Gminny"); liczy się tylko bez imienia
// i nazwiska ze słownika. Przed „-na/-ne/-ny" spółgłoska, bo obce imię tego kształtu („Oksana") ma samogłoskę.
const RE_FORM_INSTITUTION_ADJ =
  /(?:ow[aey]|owej|owego|[^aeiouyąęó]n[aey]|nej|nego|cz[aey]|czej|ych)$/u;
// Otczestwo w środku wartości („Iwanowna", „Petrowicz").
const RE_PATRONYMIC = /(?:ovna|owna|evna|ewna|ivna|iwna|ovich|owicz|evich|ewicz)$/i;
// Homograf wyrazu instytucji jako nazwisko za imieniem spoza słownika („Jisoo Park", „Bożydar Rada").
const FORM_HOMOGRAPH_SURNAME_TAIL = new Set<string>(['park', 'rada', 'bank', 'koło']);
// Imię koreańskie w zapisie łacińskim, jedna albo dwie sylaby („Jisoo", „Seo-yeon"). Wyraz firmy
// („Aqua", „Business") tego kształtu nie ma.
const RE_KOREAN_GIVEN_NAME =
  /^(?:(?:kk|tt|pp|ss|jj|ch|[gkndtrlmbpsjh])?(?:yeo|yae|wae|eo|ae|ya|ye|yo|yu|wa|wo|we|wi|oe|eu|ui|oo|ee|[aeiou])(?:ng|[nmklpt])?-?){1,2}$/i;
// Słowiańskie imię złożone spoza słownika przed homografem „Rada/Bank/Koło" („Bożydar Rada").
const RE_SLAVIC_COMPOUND_GIVEN =
  /(?:mir|mira|sław|sława|dar|gniew|bor|wit|mił|miła|wój|woja|rad|rada)$/i;
// Imię chińskie albo wietnamskie w szyku paszportowym („WANG Xiaoming"): sylaby pinyin albo wietnamskie.
// Nazwa firmy za skrótem („BNP Paribas", „ERGO Hestia") tego kształtu nie ma.
const RE_EAST_ASIAN_GIVEN_NAME =
  /^(?:(?:zh|ch|sh|th|tr|ng|nh|ph|kh|gi|qu|[bcdfghjklmnpqrstvwxyz])?[aeiouy]{1,3}(?:ng|nh|ch|[nmcpt])?){1,3}$/i;
// Akronimy instytucji, które w wartości pola osoby oznaczają podmiot („BGK Nieruchomości").
const FORM_INSTITUTION_ACRONYMS = new Set<string>(
  (
    'PGE ZUS KRUS PKO PZU NFZ GOPS MOPS MOPR PCPR OPS ZOZ PKP PKS UM UG US PUP WUP KRS GUS NBP BGK BIK ' +
    'PIP SKO WSA NSA SN TK RIO KIO UZP OSP ZHP PCK PZM ZDW ZDP ZDM MPK PWiK ZGK ZUK ZOL DPS ŚDS CUS ' +
    'CAS KOWR IPN UKS GKS MKS LKS AZS PKN PAP LOT PLL ENEA TVP'
  ).split(' '),
);
// Imię dwuczłonowe z łącznikiem w transkrypcji koreańskiej i wietnamskiej („Min-jun").
const RE_HYPHEN_GIVEN_NAME = /^\p{Lu}\p{Ll}+-\p{L}\p{Ll}+$|^\p{Lu}{2,}-\p{Lu}{2,}$/u;
// Imiesłów i rzeczownik odczasownikowy („Prowadzący", „Przyjęcia").
const RE_NEXT_LINE_HEADER_MORPH = /(?:ący|ąca|ące|[eęa]nia|ęcia|enie|anie|ości|ość)$/u;
const nextLineHeaderWord = (w: string): boolean =>
  NEXT_LINE_HEADER_WORDS.has(foldAscii(w)) ||
  RE_NEXT_LINE_HEADER_MORPH.test(w) ||
  RE_FORM_INSTITUTION_ADJ.test(w);
// Forma prawna w wartości („PGE Dystrybucja S.A.", „Trans Sp. z o.o.").
const RE_FORM_LEGAL_FORM = /(?:^|[ \t])(?:S\.?A|SA|Sp|sp|S\.?C|Sp\.?[ \t]?[jkJK])\.?(?=[ \t]|$)/u;
const RE_LEADING_WORD = /^(\S+)[ \t]+/;
/**
 * Bramka wartości dla etykiet z FormField.gated. Wartość, która nie wygląda na osobę (instytucja, rola,
 * akronim, forma prawna, wpis zastępczy, pouczenie małą literą), zostaje jawna. Rola, instytucja albo
 * tytuł małą literą przed imieniem trafia do `lead`, interpunkcja na końcu do `tail`. Wartość
 * z następnej linii wymaga imienia albo nazwiska ze słownika, bo nagłówek kolumny wygląda tak samo.
 */
function gatedPersonValue(
  val: string,
  nextLine: boolean,
  surnameOnly = false,
): { lead: string; core: string; tail: string } | null {
  let lead = '';
  let core = val;
  for (
    let m = RE_LEADING_WORD.exec(core);
    m && /^\p{Ll}/u.test(m[1]) && RE_VALUE_TITLE_OR_INITIAL.test(m[1]);
    m = RE_LEADING_WORD.exec(core)
  ) {
    lead += m[0];
    core = core.slice(m[0].length);
  }
  const tail = /[.,;]+$/.exec(core)?.[0] ?? '';
  core = core.slice(0, core.length - tail.length);
  // Skarb Państwa, najczęstszy właściciel w decyzjach o nieruchomościach, to osoba prawna, nie człowiek.
  if (!core || RE_FORM_PERSON_PLACEHOLDER.test(core) || RE_STATE_TREASURY_VALUE.test(core))
    return null;
  let ws = core.split(/[ \t]+/);
  if (FORM_NOT_PERSON_HEAD_FOLDED.has(foldAscii(ws[0].toLowerCase()))) {
    const fi = ws.findIndex(isFirstNameLike);
    if (fi < 1) return null;
    // Samo imię za rolą to szyk „Nazwisko Imię" z nazwiskiem-homografem („Marszałek Anna"), więc całość
    // jest osobą. Imię z nazwiskiem za nią to osoba po nazwie instytucji albo roli.
    if (ws.length - fi >= 2) {
      const parts = core.split(/([ \t]+)/);
      lead += parts.slice(0, 2 * fi).join('');
      core = parts.slice(2 * fi).join('');
      ws = ws.slice(fi);
    }
  }
  const notPerson = (w: string): boolean =>
    isInstitutionWord(w) ||
    w
      .toLowerCase()
      .split('-')
      .some((p) => LEGAL_ENTITY_WORDS.has(p) && !isConfirmedSurname(w));
  // Nazwisko-homograf wyrazu instytucji na końcu, za samym imieniem („Anna Koło", „Min-jun Park"):
  // imię przed nim rozstrzyga osobę. Wyrazy z FORM_NOT_PERSON_ANY nie bywają nazwiskami.
  const homographSurnameAt = (w: string, i: number): boolean =>
    i === ws.length - 1 &&
    i > 0 &&
    i <= 2 &&
    !isInstitutionWord(w) &&
    (ws.slice(0, i).every((g) => isFirstNameLike(g) || RE_HYPHEN_GIVEN_NAME.test(g)) ||
      // Imię spoza słownika musi mieć kształt imienia: koreański przed „Park", słowiański złożony przed
      // „Rada/Bank/Koło". Nazwa firmy albo obiektu („Aqua Park", „Alior Bank") go nie ma.
      (ws.length === 2 &&
        !nextLine &&
        FORM_HOMOGRAPH_SURNAME_TAIL.has(w.toLowerCase()) &&
        /^\p{Lu}\p{Ll}+$/u.test(ws[0]) &&
        (w.toLowerCase() === 'park'
          ? RE_KOREAN_GIVEN_NAME.test(ws[0])
          : RE_SLAVIC_COMPOUND_GIVEN.test(ws[0])) &&
        !RE_FORM_INSTITUTION_ADJ.test(ws[0].toLowerCase()) &&
        !RE_NEXT_LINE_HEADER_MORPH.test(ws[0].toLowerCase()) &&
        !/(?:sk|ck|dzk|n)[aiey]$/u.test(ws[0].toLowerCase()) &&
        !notPerson(ws[0])));
  if (ws.some((w, i) => notPerson(w) && !homographSurnameAt(w, i)) || RE_FORM_LEGAL_FORM.test(core))
    return null;
  if (!RE_PROPER_WORDS.test(core))
    return lowercaseNameLooksLikePerson(ws) ? { lead, core, tail } : null;
  const proven = ws.some((w) => isFirstNameLike(w) || isConfirmedSurname(w));
  if (!proven) {
    // Obce imię i nazwisko z następnej linii („Yuki Tanaka") wygląda jak nagłówek kolumny, więc nagłówek
    // odsiewamy po słownictwie i polskiej morfologii. Pojedynczy wyraz dalej wymaga słownika.
    if (nextLine && (ws.length < 2 || ws.some((w) => nextLineHeaderWord(w.toLowerCase()))))
      return null;
    // Przymiotnik nijaki pod etykietą samego nazwiska („Nazwisko dziecka: Wspólne") to wypełniacz formularza.
    if (
      surnameOnly &&
      ws.length === 1 &&
      /^\p{Lu}\p{Ll}+(?:ne|owe|ewe|kie|gie|cie|te|łe)$/u.test(ws[0])
    )
      return null;
    // Skrót wersalikami w wartości pisanej zwykle („ZUS …") to podmiot. Wyjątek: szyk paszportowy
    // z nazwiskiem wersalikami na początku albo końcu („Thi Lan HO"), gdy skrót nie jest akronimem instytucji.
    const capsAt = ws.flatMap((w, i) => (/^\p{Lu}{2,4}$/u.test(w) ? [i] : []));
    if (core !== core.toUpperCase() && capsAt.length) {
      const ci = capsAt[0];
      const passport =
        capsAt.length === 1 &&
        ws.length >= 2 &&
        ws.length <= 4 &&
        (ci === 0 || ci === ws.length - 1) &&
        !FORM_INSTITUTION_ACRONYMS.has(ws[ci]) &&
        ws.every(
          (w, i) => i === ci || (/^\p{Lu}\p{Ll}+$/u.test(w) && RE_EAST_ASIAN_GIVEN_NAME.test(w)),
        );
      if (!passport) return null;
    }
    // Przymiotnik instytucji odrzuca wartość. Nie dotyczy nazwiska na „-owa/-ewa/-ova" na końcu
    // (wschodniosłowiańskie, środkowoazjatyckie), otczestwa w środku i samego wyrazu pod etykietą nazwiska.
    if (
      !(surnameOnly && ws.length === 1 && !nextLine) &&
      ws.some(
        (w, i) =>
          RE_FORM_INSTITUTION_ADJ.test(w.toLowerCase()) &&
          !(i === ws.length - 1 && i > 0 && /[oe][wv]a$/i.test(w)) &&
          !(i > 0 && i < ws.length - 1 && RE_PATRONYMIC.test(w)),
      )
    )
      return null;
  }
  return { lead, core, tail };
}

// Etykieta następnego pola w wartości tej samej linii: wyraz z wielkiej litery, do dwóch dalszych
// wyrazów i dwukropek („ PESEL:", „ Nr lokalu:").
const RE_NEXT_FIELD_LABEL = /[ \t]+\p{Lu}[\p{L}.]*(?:[ \t]+\p{L}+\.?){0,2}[ \t]*:/u;
// Numer pozycji przed etykietą („04. Ulica: Warszawska  05. Nr domu: 31") należy do etykiety tylko
// w formularzu numerowanym. Bez tego „Ulica: Krótka 7. Piętro: 2" traciłoby numer domu.
const RE_FLAT_FIELD_NO_END = /(?:^|[ \t]+)(?:\d{1,2}[.)]|\d{1,2}(?:\.\d{1,2}){1,3}\.?)$/;
// Numer pola deklaracji przed kolejną etykietą („Imię: Jan  D.3 Nazwisko:”, „Imię: Jan 1.2. Nazwisko:”)
// należy do etykiety w każdym wierszu. Liczba bez kropki na końcu („0.5”, „12.50”) zostaje wartością,
// chyba że cały wiersz jest numerowany.
const RE_FLAT_FIELD_PART_END =
  /(?:^|[ \t]+)(?:[A-Z](?:\.\d{1,2}){1,3}\.?|\d{1,2}(?:\.\d{1,2}){1,3}\.)$/;
const RE_FLAT_FORM_NUMBERED = /^[ \t]*(?:\d{1,2}[.)]|(?:[A-Z]|\d{1,2})(?:\.\d{1,2}){1,3}\.?)[ \t]/;
const flatFieldNoEnd = (value: string, numbered: boolean): RegExpExecArray | null =>
  RE_FLAT_FIELD_PART_END.exec(value) ?? (numbered ? RE_FLAT_FIELD_NO_END.exec(value) : null);
// Wyraz otwierający etykietę wielowyrazową („Nr domu:", „Data urodzenia:", „Wymiar Etatu:"): przed nim
// stoi jeszcze wartość poprzedniego pola.
const RE_FLAT_LABEL_OPENER =
  /^(?:nr|numer|kod|data|adres|miejsce|imię|imie|nazwisko|telefon|tel|wymiar|wynagrodzenie|wykształcenie|osoba|do|obywatelstwo|dowód|okres|kwota|stan|stopień|rodzaj|seria|stanowisko|wysokość|forma)\.?$/i;
/**
 * Etykieta następnego pola zaczyna się od ostatniego wyrazu z wielkiej litery przed dwukropkiem:
 * w „Długa 5 Kraków Tel:" miasto należy jeszcze do wartości. Dalsze człony etykiety są małą literą.
 */
function flatNextLabel(rest: string): { index: number; text: string } | null {
  const nx = RE_NEXT_FIELD_LABEL.exec(rest);
  if (!nx) return null;
  const parts = nx[0].split(/([ \t]+)/);
  // parts: ['', odstęp, wyraz, odstęp, wyraz, …], wyrazy na pozycjach parzystych od 2
  let i = parts.length - 1;
  while (i > 2 && !/^\p{Lu}/u.test(parts[i])) i -= 2;
  while (i > 2 && RE_FLAT_LABEL_OPENER.test(parts[i - 2])) i -= 2;
  if (i <= 2) return { index: nx.index, text: nx[0] };
  const skip = parts.slice(0, i - 1).join('').length;
  return { index: nx.index + skip, text: nx[0].slice(skip) };
}
// Pola rozpoznawane tylko jako kolejne pole spłaszczonego wiersza adresu („Ulica: Długa 5 M.: 3").
// Samodzielne „Lokal: 5" czy „Miasto: Kraków" to nagłówki urzędów albo opis lokalu, więc nie ma ich
// w FORM_FIELDS. Numer lokalu tylko liczbowy, bo „M.:" bywa skrótem miasta.
const FLAT_ONLY_FIELDS: FormField[] = [
  { re: /^(?:m|lok|lokal|mieszk|mieszkanie)\.?$/i, type: 'ADRES', kind: 'addr' },
  { re: /^(?:miasto|poczta)$/i, type: 'MIEJSCOWOSC', kind: 'place' },
];
// Pouczenie zamiast wartości pola osoby: same małe litery, co najmniej dwa wyrazy, które nie wyglądają
// na imię i nazwisko („należy wpisać drukowanymi literami", „podać w części B").
function isInstructionValue(val: string): boolean {
  const t = val.trim().replace(/[.,;:]+$/, '');
  if (/\p{Lu}/u.test(t)) return false;
  const ws = t.split(/[ \t]+/);
  return ws.length >= 2 && !lowercaseNameLooksLikePerson(ws);
}
// Instytucja, komórka albo rola pod etykietą osoby w spłaszczonym wierszu („Nazwisko: Urząd Skarbowy
// Adres: …", „Imię i nazwisko: Wójt Gminy PESEL: …") zostaje jawna, chyba że za rolą stoi imię.
function looksLikeInstitutionValue(val: string): boolean {
  if (RE_STATE_TREASURY_VALUE.test(val.trim())) return true;
  const ws = val.trim().split(/[ \t]+/);
  if (
    FORM_NOT_PERSON_HEAD_FOLDED.has(foldAscii(ws[0].toLowerCase())) &&
    !ws.slice(1).some(isFirstNameLike)
  )
    return true;
  return ws.some((w) => isInstitutionWord(w) || RE_FORM_LEGAL_FORM.test(` ${w}`));
}
/**
 * Bramka wartości pola osoby wspólna dla pola na początku wiersza, kolejnego pola spłaszczonego wiersza
 * i nazwy pola w prozie („…, nazwisko właściciela: Skarb Państwa.” zostaje jawne tak samo jak
 * „Nazwisko właściciela: Skarb Państwa.”).
 */
function personFieldValueOk(v: string, surnameOnly: boolean): boolean {
  return (
    !isInstructionValue(v) &&
    !looksLikeInstitutionValue(v) &&
    isValidFormValue(v, 'name') &&
    gatedPersonValue(v, false, surnameOnly) !== null
  );
}
/**
 * Maska wartości jednego pola spłaszczonego wiersza albo null, gdy wartość zostaje jawna. Pola osoby
 * przechodzą te same bramki co w osobnym wierszu: lista imion, bramka etykiet z dopełnieniem
 * i pouczenie zamiast wartości.
 */
function flatSegmentMask(
  ctx: RedactCtx,
  f: FormField,
  vt: string,
  label: string,
  flatOnly: boolean,
  maskOf: (f: FormField, v: string, label: string) => string,
): { text: string; n: number } | null {
  if (f.kind === 'date' || !ctx.on(f.type) || !vt) return null;
  if (f.nameList) {
    const list = RE_NAME_LIST_PAIR.exec(vt);
    if (list && isFirstNameLike(list[1]) && isFirstNameLike(list[3]))
      return { text: `${ctx.M[f.type]}${list[2]}${ctx.M[f.type]}`, n: 2 };
    if (!isFirstNameLike(vt)) return null;
  }
  if (f.kind === 'name' && (isInstructionValue(vt) || looksLikeInstitutionValue(vt))) return null;
  if (!isValidFormValue(vt, f.kind)) return null;
  if (flatOnly && f.kind === 'addr' && !/^\d{1,3}[A-Za-z]?$/.test(vt)) return null;
  if (f.gated) {
    const g = gatedPersonValue(vt, false, !!f.surnameOnly);
    return g ? { text: `${g.lead}${maskOf(f, g.core, label)}${g.tail}`, n: 1 } : null;
  }
  return { text: maskOf(f, vt, label), n: 1 };
}
/**
 * Wartość pola z kolejnymi polami w tym samym wierszu: każda wartość znanego pola dostaje swoją maskę,
 * a etykiety i pola spoza listy („PESEL:") zostają dla dalszych przebiegów. Null, gdy w wartości nie
 * ma kolejnej etykiety.
 */
function maskFlatFormFields(
  ctx: RedactCtx,
  field: FormField,
  val: string,
  numbered: boolean,
  maskOf: (f: FormField, v: string, label: string) => string,
  firstLabel: string,
): string | null {
  const segs: { label: string; value: string }[] = [];
  let label = '';
  let rest = val;
  for (let n = 0; n < 8; n++) {
    const nx = flatNextLabel(rest);
    if (!nx || nx.index === 0) break;
    let value = rest.slice(0, nx.index);
    let num = '';
    const no = flatFieldNoEnd(value, numbered);
    if (no) {
      num = no[0];
      value = value.slice(0, no.index);
    }
    segs.push({ label, value });
    label = num + nx.text;
    rest = rest.slice(nx.index + nx.text.length);
  }
  if (!segs.length) return null;
  // numer kolejnej pozycji na końcu wiersza („Nr domu:  19.") to etykieta pustego pola, nie wartość
  const lastNo = flatFieldNoEnd(rest, numbered);
  segs.push({ label, value: lastNo ? rest.slice(0, lastNo.index) : rest });
  if (lastNo) segs.push({ label: lastNo[0], value: '' });
  let out = '';
  for (let k = 0; k < segs.length; k++) {
    const { label: lb, value } = segs[k];
    const lbl = k === 0 ? firstLabel : formLabelOf(stripFormPrefix(lb.replace(/:[ \t]*$/, '')));
    let f = k === 0 ? field : FORM_FIELDS.find((ff) => ff.re.test(lbl));
    let flatOnly = false;
    if (!f && k > 0) {
      f = FLAT_ONLY_FIELDS.find((ff) => ff.re.test(lbl));
      flatOnly = !!f;
    }
    // Przecinek albo średnik przed etykietą następnego pola („Ulica: Lipowa, Nr domu: 3") rozdziela
    // pola, nie należy do wartości.
    const vt = value.trim().replace(/[ \t]*[,;]$/, '');
    const masked = f ? flatSegmentMask(ctx, f, vt, lbl, flatOnly, maskOf) : null;
    if (f && masked) {
      const lead = /^[ \t]*/.exec(value)?.[0] ?? '';
      out += `${lb}${lead}${masked.text}${value.slice(lead.length + vt.length)}`;
      for (let b = 0; b < masked.n; b++) ctx.bump(f.type);
    } else out += lb + value;
  }
  return out;
}
// Komórka „Etykieta: wartość" w wierszu rozdzielonym TAB-em („Imię: Jan⇥Nazwisko: Kowal"). Kropka
// skrótu może stać w etykiecie („Data ur.:", „Nr tel.:").
const RE_TAB_CELL_LABEL = /^[ ]*(?:\d{1,2}[.)][ ]*)?\p{L}(?:[\p{L} ()]|\.(?=[ ]*[\p{L}:])){0,40}:/u;
// Etykieta imienia, także drugiego i imienia rodzica.
const FIRST_NAME_LABEL_SRC = `(?:pierwsze[ ]+|drugie[ ]+)?imi[eę](?:[ ]+(?:pierwsze|drugie))?(?:[ ]+(?:ojca|matki))?`;
// Etykieta bez dwukropka w osobnej komórce („Imię⇥Adam⇥Nazwisko⇥Nowak"): zamknięta lista etykiet
// osobowych i identyfikatorów.
const RE_TAB_BARE_LABEL = new RegExp(
  String.raw`^[ ]*(?:${FIRST_NAME_LABEL_SRC}|imiona|nazwisko(?:[ ]+(?:rodowe|panie[nń]skie))?(?:[ ]+matki)?|imi[eę][ ]+i[ ]+nazwisko|nazwisko[ ]+i[ ]+imi[eę]|data[ ]+ur(?:\.|odzenia)|miejsce[ ]+ur(?:\.|odzenia)|pesel|nip|tel(?:\.|efon)|nr[ ]+tel(?:\.|efonu)|e-?mail|adres|ulica|miejscowo[sś][cć]|kod[ ]+pocztowy|nr[ ]+dowodu|płeć|obywatelstwo)[ ]*$`,
  'iu',
);
const RE_TAB_FIRST_NAME_LABEL = new RegExp(`^[ ]*${FIRST_NAME_LABEL_SRC}[ ]*$`, 'iu');
// Etykieta własnego imienia osoby z wiersza (bez imion rodziców).
const RE_OWN_FIRST_NAME_LABEL =
  /^(?:pierwsze[ ]+|drugie[ ]+)?imi[eę](?:[ ]+(?:pierwsze|drugie))?$/iu;
// Komórka „etykieta wartość" bez dwukropka („Data ur. 03.04.1980", „PESEL 44051401359") to osobne pole.
// Tylko etykiety identyfikatorów, bo „Imię Jan" bywa nagłówkiem prozy.
const RE_TAB_LABEL_VALUE =
  /^[ ]*(?:data[ ]+ur(?:\.|odzenia)|pesel|nip|tel(?:\.|efon)|nr[ ]+tel(?:\.|efonu)?)[ ]+[\p{L}\d]/iu;
const RE_TAB_SURNAME_CELL = /^[ ]*nazwisko[ ]*:[ \t]*(\p{Lu}[\p{L}-]+)[ \t]*$/iu;
const RE_TAB_EMPTY_COLON_LABEL = /^[^:]*:[ ]*$/;
// Rola osoby z imieniem albo dwoma imionami w komórce („Świadek: Jan", „Uczestnik: Marek Paweł").
const RE_TAB_ROLE_NAME_CELL =
  /^([\p{L} ]{2,30}):[ \t]+((?:\p{Lu}\p{Ll}+|\p{Lu}{2,})(?:[ ]+(?:\p{Lu}\p{Ll}+|\p{Lu}{2,}))?)[ \t]*$/u;
// Lista dwóch imion („Imiona rodziców: Jan, Anna", „Jan i Anna").
const RE_NAME_LIST_PAIR = /^(\p{Lu}\p{Ll}+)([ \t]*,[ \t]*|[ \t]+(?:i|oraz)[ \t]+)(\p{Lu}\p{Ll}+)$/u;
const isTabFieldCell = (c: string): boolean =>
  RE_TAB_CELL_LABEL.test(c) || RE_TAB_LABEL_VALUE.test(c);
const isTabLabelCell = (c: string): boolean => isTabFieldCell(c) || RE_TAB_BARE_LABEL.test(c);
// Etykieta w formularzu z TAB-em: pole osobowe albo identyfikator, rola osoby („Pacjent") albo nazwa
// pola spoza osoby („Stanowisko").
const isTabLabelish = (c: string): boolean => {
  const l = c.trim().toLowerCase();
  return isTabLabelCell(c) || TAB_ROLE_LABELS.has(l) || TAB_HEADER_WORDS.has(l);
};
const isTabValueCell = (c: string, prev?: string): boolean => {
  const l = c.trim().toLowerCase();
  // Rola małą literą to wartość pola („Funkcja⇥świadek"), wielką etykieta („Świadek⇥Jan"). Za nazwą
  // kolumny roli („Rola⇥Poszkodowany", „Status⇥Świadek") rola wielką literą też jest wartością.
  const roleValue =
    prev !== undefined &&
    TAB_HEADER_WORDS.has(
      prev
        .trim()
        .replace(/[ ]*:$/, '')
        .toLowerCase(),
    );
  return (
    l !== '' &&
    !isTabLabelCell(c) &&
    !TAB_HEADER_WORDS.has(l) &&
    !(TAB_ROLE_LABELS.has(l) && /^[ ]*\p{Lu}/u.test(c) && !roleValue)
  );
};
// Nazwa pola spoza słownika w wierszu z pewnym rdzeniem osoby („Stan zdrowia", „Data przesłuchania",
// „Rola w sprawie", „Udział"): do czterech wyrazów, pierwszy wielką literą, bez cyfr.
const RE_TAB_OTHER_LABEL = /^[ ]*\p{Lu}\p{Ll}*\.?(?:[ ]+\p{L}+\.?){0,3}[ ]*(?::[ ]*)?$/u;
// Komórka nazwiska z wartością: „Nazwisko⇥Nowak" po złożeniu wiersza albo „Nazwisko: Nowak".
const RE_SURNAME_UNIT = /^[ ]*nazwisko(?:[ ]+(?:rodowe|panie[nń]skie))?(?:[ ]*:[ ]*|\t+)\p{Lu}/iu;
// Nazwisko w komórce, także dwuczłonowe i wersalikami („Lis", „Kowalska-Nowak", „NOWAK").
const RE_TAB_SURNAME_VALUE = /^\p{Lu}[\p{L}'’]*(?:-\p{Lu}[\p{L}'’]*)?$/u;
// Etykieta nazwiska w osobnej komórce („Nazwisko", „Nazwisko:", „Nazwisko rodowe").
const RE_TAB_SURNAME_LABEL = /^[ ]*nazwisko(?:[ ]+(?:rodowe|panie[nń]skie))?[ ]*(?::[ ]*)?$/iu;
// Pojedynczy wyraz wielką literą (także wersalikami) jako etykieta komórki, z dwukropkiem albo bez
// („Kupujący", „Powód:", „POWÓD").
const RE_TAB_ROLE_SHAPED = /^[ ]*(\p{Lu}\p{Ll}+|\p{Lu}{2,})[ ]*(?::[ ]*)?$/u;
// Imię albo dwa imiona w komórce, także wersalikami („Jan", „Jan Adam", „JAN").
const RE_TAB_ROLE_NAMES = /^(?:\p{Lu}\p{Ll}+|\p{Lu}{2,})(?:[ ]+(?:\p{Lu}\p{Ll}+|\p{Lu}{2,}))?$/u;
/**
 * Rola strony jako etykieta w szyku „Rola⇥Imię⇥Nazwisko⇥Wartość" („Powód:⇥Jan⇥Nazwisko:⇥Nowak",
 * „Kupujący⇥Jan Adam⇥Nazwisko⇥Kowal"): komórka k to jeden wyraz wielką literą, za nią jedno albo dwa
 * imiona ze słownika, a dalej etykieta nazwiska. O roli przesądza ten układ, nie lista ról. Nazwa
 * kolumny („Miasto", „Status"), nazwa pola formularza, imię i nazwisko ze słownika etykietą roli nie są.
 * Nie jest nią też rzeczownik patrona albo nazwy nadanej czyimś imieniem („Patron⇥Fryderyk⇥Nazwisko⇥
 * Chopin" w metryczce szkoły, „Stypendium⇥Jan⇥Nazwisko⇥Paweł"): ta sama kotwica co w polach prozy.
 */
function roleLabelBeforeName(cells: string[], k: number): boolean {
  if (k % 2 !== 0 || k + 2 >= cells.length || !RE_TAB_SURNAME_LABEL.test(cells[k + 2]))
    return false;
  const m = RE_TAB_ROLE_SHAPED.exec(cells[k]);
  const name = cells[k + 1].trim();
  if (!m || !RE_TAB_ROLE_NAMES.test(name)) return false;
  // Imię rzeczownikowe („Róża", „Maja") też: etykieta nazwiska tuż za nim przesądza, że to imię osoby.
  if (!name.split(/[ ]+/).every((n) => POLISH_FIRST_NAMES.has(n.toLowerCase()))) return false;
  const w = m[1];
  const l = w.toLowerCase();
  return (
    !TAB_HEADER_WORDS.has(l) &&
    !TABLE_GENERIC_HEADERS.has(l) &&
    !STRUCT_KEYS.has(normStructKey(w)) &&
    !FORM_FIELDS.some((f) => f.re.test(w)) &&
    !isFirstNameLike(w) &&
    !isConfirmedSurname(w) &&
    !RE_INLINE_PATRON.test(w)
  );
}
// Wiersze tekstu po rozbiciu wierszy z TAB-em na komórki-pola. `groups` pozwala złożyć je z powrotem
// z oryginalnymi separatorami.
interface FormRows {
  lines: string[];
  groups: { n: number; seps: string[] }[];
  tabCell: Set<number>;
  // komórka „etykieta bez dwukropka⇥wartość" → długość etykiety z separatorem (początek wartości)
  bareLabel: Map<number, number>;
  // Tryb pseudonimów: indeks komórki wiersza → nazwisko z komórki „Nazwisko" tego wiersza, żeby imię
  // w osobnej komórce dostało pseudonim tej samej osoby. `at` to indeks komórki „Nazwisko": rola osoby
  // należy do niej tylko tuż przed tą komórką, dalsza rola („Świadek⇥Paweł") to inna osoba.
  rowSurname: Map<number, { sur: string; at: number }>;
  // komórki „Rola⇥Imię" tuż przed etykietą nazwiska (roleLabelBeforeName): etykieta roli spoza listy
  roleCell: Set<number>;
  // komórki tuż przed komórką nazwiska tego samego wiersza („Pełnomocnik⇥Róża⇥Nazwisko⇥Nowak")
  beforeSurname: Set<number>;
}
interface FormMaskers {
  maskFor: (field: FormField, val: string) => string;
  maskCell: (field: FormField, val: string, label: string) => string;
}
function noteRowSurname(ctx: RedactCtx, rows: FormRows, first: number, units: string[]): void {
  if (!ctx.pseudonyms) return;
  const sur: { sur: string; at: number }[] = [];
  units.forEach((u, k) => {
    const m = RE_TAB_SURNAME_CELL.exec(u);
    if (m) sur.push({ sur: m[1], at: first + k });
  });
  if (sur.length !== 1) return;
  for (let k = 0; k < units.length; k++) rows.rowSurname.set(first + k, sur[0]);
}
// Czy pod wierszem stoi wiersz danych tabeli z tą samą liczbą komórek (wtedy wiersz to nagłówek)?
// Wiersz z etykietami na pozycjach parzystych („Oddział⇥Wewnętrzny⇥Sala⇥4") to dalszy formularz.
function tabRowBelow(srcLines: string[], li: number, n: number): boolean {
  let j = li + 1;
  while (j < srcLines.length && srcLines[j].trim() === '') j++;
  if (j >= srcLines.length) return false;
  const below = srcLines[j].split(/\t+/);
  return below.length === n && !below.some((c, k) => k % 2 === 0 && isTabLabelish(c));
}
// Wiersz z co najmniej dwiema komórkami „Etykieta: wartość" rozdzielonymi TAB-em to kilka pól. Każdą
// komórkę przetwarzamy jak osobny wiersz. Wiersz TSV z danymi („Nazwisko:⇥Gzowski⇥Kadry") ma jedną
// komórkę-etykietę i zostaje bez zmian.
function pushColonCellRow(
  ctx: RedactCtx,
  rows: FormRows,
  parts: string[],
  cells: string[],
): boolean {
  const labelled = cells.filter(isTabFieldCell).length;
  if (labelled < 2 || !cells.every((c) => c.trim() === '' || isTabFieldCell(c))) return false;
  noteRowSurname(ctx, rows, rows.lines.length, cells);
  for (let k = 0; k < cells.length; k++) {
    const c = cells[k];
    // „Powód: Jan⇥Nazwisko: Nowak": ten sam układ co w roleLabelBeforeName, etykieta i wartość w jednej komórce
    const lv = /^([^:]*:)[ ]*(.*)$/.exec(c);
    const sur = k + 1 < cells.length ? /^[ ]*(nazwisko)[ ]*:/iu.exec(cells[k + 1]) : null;
    if (lv && sur && roleLabelBeforeName([lv[1], lv[2], sur[1]], 0))
      rows.roleCell.add(rows.lines.length);
    if (k + 1 < cells.length && RE_SURNAME_UNIT.test(cells[k + 1]))
      rows.beforeSurname.add(rows.lines.length);
    rows.tabCell.add(rows.lines.length);
    rows.lines.push(c);
  }
  rows.groups.push({ n: cells.length, seps: parts.filter((_p, k) => k % 2 === 1) });
  return true;
}
// Etykieta i wartość w osobnych komórkach („Imię:⇥Adam⇥Nazwisko:⇥Nowak") to jedno pole. Przy
// etykiecie bez dwukropka cały wiersz musi na przemian składać się z etykiet i wartości, pod
// etykietą imienia musi stać imię („Imię⇥Szkoła⇥Nazwisko⇥Przedmiot" to nagłówek), a pod wierszem
// nie może stać wiersz danych o tej samej liczbie komórek.
function pushLabelValueRow(
  ctx: RedactCtx,
  rows: FormRows,
  srcLines: string[],
  li: number,
  parts: string[],
  cells: string[],
): boolean {
  const roleAt = (k: number): boolean =>
    (k % 2 === 0 &&
      TAB_ROLE_LABELS.has(cells[k].trim().toLowerCase()) &&
      k + 1 < cells.length &&
      POLISH_FIRST_NAMES.has(cells[k + 1].trim().toLowerCase())) ||
    roleLabelBeforeName(cells, k);
  // Pewny rdzeń osoby na pozycjach parzystych: „Imię⇥Ewa⇥Nazwisko⇥Lis", „Nazwisko⇥Lis⇥Imię⇥Ewa" albo
  // „Rola⇥Jan⇥Nazwisko⇥Nowak". Ustala on naprzemienność całego wiersza, więc dalsze pary mogą mieć
  // etykiety spoza słownika („Stan zdrowia⇥dobry", „Udział⇥1/2", „Strona⇥Powód").
  const firstNameAt = (k: number): boolean =>
    RE_OWN_FIRST_NAME_LABEL.test(cells[k].trim().replace(/[ ]*:$/, '')) &&
    isFirstNameLike(cells[k + 1].trim().split(/[ ]+/)[0]);
  const surnameAt = (k: number): boolean =>
    RE_TAB_SURNAME_LABEL.test(cells[k]) && RE_TAB_SURNAME_VALUE.test(cells[k + 1].trim());
  const coreAt = (k: number): boolean =>
    k % 2 === 0 &&
    k + 3 < cells.length &&
    ((surnameAt(k + 2) && (firstNameAt(k) || roleAt(k))) || (surnameAt(k) && firstNameAt(k + 2)));
  const cored = cells.length % 2 === 0 && cells.some((_c, k) => coreAt(k));
  // etykieta na pozycji parzystej: pole, rola z listy, rola z układu „Rola⇥Imię⇥Nazwisko", a w wierszu
  // z pewnym rdzeniem także nazwa pola spoza słownika (krótka, wielką literą, bez cyfr)
  const labelAt = (c: string, k: number): boolean =>
    isTabLabelish(c) ||
    roleLabelBeforeName(cells, k) ||
    (cored && k % 2 === 0 && RE_TAB_OTHER_LABEL.test(c));
  // W wierszu z pewnym rdzeniem komórka nieparzysta jest wartością także jako rola wielką literą
  // („Kategoria⇥Pokrzywdzony"): o tym, że to wartość, przesądza naprzemienność ustalona rdzeniem.
  const valueAt = (c: string, k: number): boolean =>
    isTabValueCell(c, cells[k - 1]) ||
    (cored &&
      c.trim() !== '' &&
      !isTabLabelCell(c) &&
      !TAB_HEADER_WORDS.has(c.trim().toLowerCase()));
  const bareRow = cells.some((c, k) => RE_TAB_BARE_LABEL.test(c) || roleAt(k));
  const bareOk =
    !bareRow ||
    (cells.length % 2 === 0 &&
      cells.every((c, k) => (k % 2 === 0 ? labelAt(c, k) : valueAt(c, k))) &&
      cells.every(
        (c, k) =>
          k % 2 === 1 ||
          !RE_TAB_FIRST_NAME_LABEL.test(c) ||
          isFirstNameLike(cells[k + 1].trim().split(/[ ]+/)[0]),
      ) &&
      !tabRowBelow(srcLines, li, cells.length));
  if (
    !bareOk ||
    (bareRow
      ? cells.filter((c, k) => k % 2 === 0 && labelAt(c, k)).length
      : cells.filter(isTabLabelCell).length) < 2
  )
    return false;
  const seps = parts.filter((_p, k) => k % 2 === 1);
  const units: string[] = [];
  const unitSeps: string[] = [];
  const unitBare: number[] = [];
  const unitRole: boolean[] = [];
  let pairs = 0;
  let ok = true;
  for (let k = 0; k < cells.length && ok; k++) {
    const c = cells[k];
    if (k > 0) unitSeps.push(seps[k - 1]);
    const colonLabel = RE_TAB_EMPTY_COLON_LABEL.test(c) && RE_TAB_CELL_LABEL.test(c);
    const bareLbl =
      !colonLabel &&
      (RE_TAB_BARE_LABEL.test(c) ||
        (bareRow && k % 2 === 0 && labelAt(c, k) && !isTabFieldCell(c)));
    if (
      (colonLabel || bareLbl) &&
      k + 1 < cells.length &&
      cells[k + 1].trim() !== '' &&
      !isTabLabelCell(cells[k + 1])
    ) {
      units.push(c + seps[k] + cells[k + 1]);
      unitBare.push(bareLbl ? c.length + seps[k].length : 0);
      unitRole.push(roleLabelBeforeName(cells, k));
      pairs++;
      k++;
    } else if (c.trim() === '' || isTabLabelCell(c)) {
      units.push(c);
      unitBare.push(0);
      unitRole.push(false);
    } else ok = false;
  }
  if (!ok || !pairs) return false;
  const first = rows.lines.length;
  for (let u = 0; u < units.length; u++) {
    rows.tabCell.add(rows.lines.length);
    if (unitBare[u]) rows.bareLabel.set(rows.lines.length, unitBare[u]);
    if (unitRole[u]) rows.roleCell.add(rows.lines.length);
    if (u + 1 < units.length && RE_SURNAME_UNIT.test(units[u + 1]))
      rows.beforeSurname.add(rows.lines.length);
    rows.lines.push(units[u]);
  }
  noteRowSurname(
    ctx,
    rows,
    first,
    units.map((u, k) =>
      unitBare[k] ? `${u.slice(0, unitBare[k]).trim()}: ${u.slice(unitBare[k])}` : u,
    ),
  );
  rows.groups.push({ n: units.length, seps: unitSeps });
  return true;
}
/** Komórki wiersza rozdzielone co najmniej dwiema spacjami albo TAB-em (zakresy bez odstępów na brzegach). */
function alignedCells(line: string): { start: number; end: number }[] {
  const cells: { start: number; end: number }[] = [];
  let start = line.length - line.trimStart().length;
  const re = / {2,}|\t/g;
  re.lastIndex = start;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index + m[0].length >= line.length) break;
    cells.push({ start, end: m.index });
    start = m.index + m[0].length;
  }
  const end = line.trimEnd().length;
  if (end > start) cells.push({ start, end });
  return cells;
}
// Komórka, która jest nazwą pola albo nagłówkiem kolumny, a nie wartością („Data ur.”, „Telefon”, „Uwagi”).
const isFieldNameCell = (c: string): boolean => {
  const t = c.trim();
  const l = t.toLowerCase();
  return (
    isFormLabelLine(t) ||
    isTabLabelCell(t) ||
    STRUCT_KEYS.has(normStructKey(t)) ||
    TABLE_GENERIC_HEADERS.has(l) ||
    TAB_HEADER_WORDS.has(l)
  );
};
/** Wartość zastępcza w rubryce osoby: brak danych zamiast imienia. */
const RE_PLACEHOLDER_VALUE =
  /^(?:nieustalon\p{L}*|nieznan\p{L}*|brak(?:[ \t]+danych)?|nie[ \t]+dotyczy|nie[ \t]+podano|n\/d|nd\.?|[-–—_.]+|odmowa\p{L}*)$/iu;
/** Wyraz imienia albo nazwiska: z wielkiej litery (także wersalikami), z łącznikiem; wyraz z małej litery nie. */
const RE_NAME_WORD = /^\p{Lu}[\p{L}'’]*(?:-\p{Lu}[\p{L}'’]*)?\.?$/u;
/**
 * Wyraz objaśnienia rubryki, a nie imienia ani nazwiska („zgodnie z dowodem”, „pole obowiązkowe”, „pierwsze imię
 * ojca”, „nadane przy urodzeniu”, „wpisać drukowanymi literami”). Kopie e-formularzy mają wartości małą literą
 * („anna gzyl”), więc o objaśnieniu przesądza słowo, a nie wielkość liter.
 */
const RE_FIELD_HINT_WORD =
  /^(?:z|ze|w|we|na|do|od|dla|przy|jeśli|jeżeli|zgodnie|według|wg|patrz|nie|brak|dowod\p{L}*|dokument\p{L}*|osobist\p{L}*|pole|pola|obowiązkow\p{L}*|opcjonaln\p{L}*|wymagan\p{L}*|wpis\p{L}*|wypełni\p{L}*|uzupełni\p{L}*|poda[ćj]|należy|imi[eęo]\p{L}*|nazwisk\p{L}*|pierwsz\p{L}*|drugi\p{L}*|wnioskodawc\p{L}*|nadan\p{L}*|urodzeni\p{L}*|drukowan\p{L}*|liter\p{L}*|rubryk\p{L}*|objaśnieni\p{L}*|ojca|matki|rodzic\p{L}*|pesel)$/iu;
/** Spójnik między imionami w jednej rubryce („Zenon i Jadwiga”, „Anna oraz Jan”). */
const RE_NAME_CONJ = /^(?:i|oraz|lub|albo|&)$/iu;
const bareFieldOf = (cell: string): FormField | undefined =>
  FORM_FIELDS.find((f) => f.re.test(cell.trim()));
/**
 * Pole formularza bez dwukropka w wierszu wyrównanym spacjami albo TAB-em („Imiona rodziców        Zenon,
 * Jadwiga”, kopia druku z PDF-a): dwie komórki, etykieta pola i wartość, czytane jak „etykieta:
 * wartość”. Zwraca początek wartości albo 0. Nie, gdy wartość to inna nazwa pola albo nagłówek
 * kolumny („Imię i nazwisko    Telefon” to nagłówek tabeli) i gdy wiersz
 * niżej ma tyle samo komórek, a nie zaczyna się etykietą pola (wiersz danych pod nagłówkiem tabeli).
 * Wartość osoby musi mieć wyraz ze słownika imion albo nazwisk, chyba że sąsiedni wiersz to też pole
 * bez dwukropka (blok formularza).
 */
function bareFieldValueAt(srcLines: string[], li: number): number {
  const ln = srcLines[li];
  if (!/\S(?: {2}|\t)/.test(ln)) return 0;
  const cells = alignedCells(ln);
  if (cells.length !== 2) return 0;
  const field = bareFieldOf(ln.slice(cells[0].start, cells[0].end));
  if (!field) return 0;
  const values = cells.slice(1).map((c) => ln.slice(c.start, c.end));
  if (values.some(isFieldNameCell)) return 0;
  const below = srcLines[li + 1];
  if (below?.trim()) {
    const bc = alignedCells(below);
    if (bc.length === cells.length && !bareFieldOf(below.slice(bc[0].start, bc[0].end))) return 0;
  }
  if (field.kind === 'name') {
    // wartość zastępcza („Nieustalone”, „Brak”, „Nie dotyczy”) to nie imię
    if (RE_PLACEHOLDER_VALUE.test(values.join(' ').trim())) return 0;
    // spójnik między imionami („Zenon i Jadwiga”) nie jest wyrazem wartości
    const words = values
      .join(' ')
      .split(/[ \t,;/]+/)
      .filter((w) => w && !RE_NAME_CONJ.test(w));
    const nameWord = (w: string): boolean =>
      isFirstNameLike(w) || w.split('-').some((p) => isConfirmedSurname(p));
    const known = words.some(nameWord);
    // objaśnienie rubryki zamiast wartości („Pierwsze imię ojca wnioskodawcy”, „Zgodnie z dowodem”,
    // „Pole obowiązkowe”, „Nazwisko nadane przy urodzeniu”): wyraz objaśnienia małą literą w wartości.
    // Wyraz z wielkiej litery i imię albo nazwisko ze słownika nie jest objaśnieniem („Pola”, „Imiołek”,
    // „Pierwszak”): każde objaśnienie ma wyraz pisany małą literą.
    const hint = (w: string): boolean =>
      /^\p{Ll}/u.test(w) && RE_FIELD_HINT_WORD.test(w) && !nameWord(w);
    if (!words.length || words.length > 4 || words.some(hint)) return 0;
    // wyrazy małą literą spoza słownika („anna gzyl”, „gzyl”, „Zenon s. Jana”) zostają wartością; trzy
    // i więcej takich wyrazów bez imienia ze słownika to raczej zdanie niż imię i nazwisko
    if (!known && words.length > 2 && !words.every((w) => RE_NAME_WORD.test(w))) return 0;
    const neighbour = (j: number): boolean => {
      const s = srcLines[j];
      if (!s?.trim()) return false;
      const c = alignedCells(s);
      return c.length >= 2 && !!bareFieldOf(s.slice(c[0].start, c[0].end));
    };
    if (!known && !neighbour(li - 1) && !neighbour(li + 1)) return 0;
  }
  return cells[1].start;
}
function splitFormRows(ctx: RedactCtx): FormRows {
  const rows: FormRows = {
    lines: [],
    groups: [],
    tabCell: new Set<number>(),
    bareLabel: new Map<number, number>(),
    rowSurname: new Map<number, { sur: string; at: number }>(),
    roleCell: new Set<number>(),
    beforeSurname: new Set<number>(),
  };
  const srcLines = ctx.text.split('\n');
  for (let li = 0; li < srcLines.length; li++) {
    const ln = srcLines[li];
    if (ln.includes('\t')) {
      const parts = ln.split(/(\t+)/);
      const cells = parts.filter((_p, k) => k % 2 === 0);
      if (
        pushColonCellRow(ctx, rows, parts, cells) ||
        pushLabelValueRow(ctx, rows, srcLines, li, parts, cells)
      )
        continue;
    }
    const bareAt = bareFieldValueAt(srcLines, li);
    if (bareAt) rows.bareLabel.set(rows.lines.length, bareAt);
    rows.lines.push(ln);
    rows.groups.push({ n: 1, seps: [] });
  }
  return rows;
}
function formMaskers(ctx: RedactCtx): FormMaskers {
  // Wyrazy stojące samotnie po tytule („Pani Nguyen"), liczone raz, na żądanie.
  let titled: Set<string> | null = null;
  const titledSingles = (): Set<string> => {
    if (!titled) {
      titled = new Set<string>();
      for (const mm of ctx.text.matchAll(RE_TITLED_SINGLE)) titled.add(mm[1].toLowerCase());
    }
    return titled;
  };
  // Nierozpoznany klucz → drugi wyraz wartości, który przy nim stał (wykrycie kolizji w maskFor).
  const ambiguousKeys = new Map<string, string>();
  // Maska wartości: stała, a w trybie pseudonimów dla pól z nazwiskiem (surnameAt) etykieta osoby
  // kluczowana nazwiskiem, spójna z przebiegami osób.
  const maskFor = (field: FormField, val: string): string => {
    if (!field.surnameAt || !ctx.pseudonyms) return ctx.M[field.type];
    const ws = val.trim().split(/[ \t]+/);
    let [sur, other] =
      field.surnameAt === 'first' ? [ws[0], ws[ws.length - 1]] : [ws[ws.length - 1], ws[0]];
    let ambiguous = false;
    if (ws.length > 1) {
      const fnS = isFirstNameLike(sur);
      const fnO = isFirstNameLike(other);
      // wartość wpisana w odwrotnym szyku niż etykieta („Imię i nazwisko:⏎WILK JADWIGA")
      if (fnS && !fnO) [sur, other] = [other, sur];
      else if (fnS === fnO) {
        // Nazwiskiem jest wyraz potwierdzony jako nazwisko, a gdy żaden, ten, który gdzie indziej stoi
        // sam po tytule („Pani Nguyen").
        const cS = isConfirmedSurname(sur);
        const cO = isConfirmedSurname(other);
        if (!cS && cO) [sur, other] = [other, sur];
        else if (!cS && !cO) {
          ambiguous = true;
          if (titledSingles().has(other.toLowerCase()) && !titledSingles().has(sur.toLowerCase()))
            [sur, other] = [other, sur];
        }
      }
    }
    // fragment przeniesienia („Mał-⏎gorzata") albo inicjał nie jest kluczem tożsamości
    if (!/^\p{L}{2,}(?:-\p{L}{2,})*$/u.test(sur)) return ctx.M[field.type];
    if (ambiguous) {
      // Ten sam nierozpoznany klucz przy innym drugim wyrazie („Hans Schmidt", „Hans Becker") to dwie
      // osoby; kluczem drugiej jest cała wartość.
      const k = normalizeSurnameKey(sur);
      const o = other.toLowerCase();
      const seen = ambiguousKeys.get(k);
      if (seen !== undefined && seen !== o) return ctx.personMask(ws.join(' '));
      ambiguousKeys.set(k, o);
    }
    return ctx.personMask(sur);
  };
  // Pole z nazwiskiem w komórce TAB albo w spłaszczonym wierszu adresu: w trybie pseudonimów etykieta
  // osoby kluczowana nazwiskiem, żeby „Nazwisko: Kowalski" i „Pan Jan Kowalski" w prozie dały tę samą osobę.
  const maskCell = (field: FormField, val: string, label: string): string => {
    const single = val.trim().split(/[ \t]+/).length < 2;
    if (
      field.kind !== 'name' ||
      field.surnameAt ||
      !ctx.pseudonyms ||
      !/nazwisk/i.test(label) ||
      (single && !/^nazwisk/i.test(label))
    )
      return maskFor(field, val);
    return maskFor({ ...field, surnameAt: /^nazwisko/i.test(label) ? 'first' : 'last' }, val);
  };
  return { maskFor, maskCell };
}
// Rola osoby w komórce wiersza z TAB-ami („Świadek:⇥Jan⇥Nazwisko:⇥Kowalski"): samo imię ze słownika
// albo para imion jako cała wartość to osoba. Proza i zwykły wiersz „Świadek: Jan" bez zmian.
function maskRoleNameCell(ctx: RedactCtx, rows: FormRows, i: number, bare: string): void {
  const { lines } = rows;
  const rv = RE_TAB_ROLE_NAME_CELL.exec(bare);
  const ws = rv ? rv[2].split(/[ ]+/).map((w) => w.toLowerCase()) : [];
  // Imię rzeczownikowe („Pełnomocnik⇥Róża⇥Nazwisko⇥Nowak") jest imieniem, gdy tuż za komórką stoi
  // nazwisko z tego wiersza; samo „Świadek: Róża" zostaje jawne jak w prozie.
  const beforeSurname = rows.beforeSurname.has(i);
  if (
    rv &&
    (TAB_ROLE_LABELS.has(rv[1].trim().toLowerCase()) || rows.roleCell.has(i)) &&
    ws.every((w) => POLISH_FIRST_NAMES.has(w) && (beforeSurname || !NOUN_LIKE_FIRST_NAMES.has(w)))
  ) {
    // nazwisko z komórki tuż za rolą to ta sama osoba także przy dwóch imionach („Powód⇥Jan Adam⇥Nazwisko⇥Nowak")
    const rs = rows.rowSurname.get(i);
    const rowSur = rs && rs.at === i + 1 ? rs.sur : undefined;
    const pair = ws.length === 2 && ctx.pseudonyms ? rv[2].split(/[ ]+/)[1] : undefined;
    lines[i] = lines[i].replace(new RegExp(`${escapeRe(rv[2])}(?=[ \\t]*$)`), () =>
      rowSur ? ctx.personMask(rowSur) : pair ? ctx.personMask(pair) : ctx.M.IMIE,
    );
    ctx.bump('IMIE');
  }
}
// Wartość w tej samej linii co etykieta („Nazwisko: X").
function maskSameLineValue(
  ctx: RedactCtx,
  rows: FormRows,
  masks: FormMaskers,
  i: number,
  field: FormField,
  label: string,
  colonVal: string,
): void {
  const { lines, tabCell, rowSurname } = rows;
  // lista imion: każde imię dostaje maskę
  const list = field.nameList ? RE_NAME_LIST_PAIR.exec(colonVal.trim()) : null;
  if (list && isFirstNameLike(list[1]) && isFirstNameLike(list[3])) {
    const at = lines[i].lastIndexOf(list[0]);
    lines[i] =
      `${lines[i].slice(0, at)}${ctx.M[field.type]}${list[2]}${ctx.M[field.type]}${lines[i].slice(at + list[0].length)}`;
    ctx.bump(field.type);
    ctx.bump(field.type);
    return;
  }
  const val = colonVal.trim();
  // Formularz spłaszczony do wiersza („Ulica: Krótka Nr domu: 7 Miejscowość: Mysiadło", „Imię: Jan
  // Nazwisko: Kowalski PESEL: …", „Imię ojca: Leon   Imię matki: Gertruda"): wartość każdego pola
  // kończy się przed etykietą następnego pola.
  const flat = maskFlatFormFields(
    ctx,
    field,
    val,
    RE_FLAT_FORM_NUMBERED.test(lines[i]),
    masks.maskCell,
    label,
  );
  if (flat !== null) {
    const at = lines[i].lastIndexOf(val);
    lines[i] = `${lines[i].slice(0, at)}${flat}${lines[i].slice(at + val.length)}`;
    return;
  }
  // pod tą etykietą tylko imiona, dopisek („zgodnie z aktem urodzenia") zostaje
  if (field.nameList && !isFirstNameLike(val)) return;
  // Data w tej samej linii ma swój detektor (passBirthDate).
  if (field.kind === 'date') return;
  // Pouczenie małą literą pod etykietą osoby („Imię i nazwisko: należy wpisać drukowanymi literami")
  // to treść formularza, nie wartość. Skarb Państwa pod etykietą nazwiska właściciela to osoba prawna.
  if (field.kind === 'name' && (isInstructionValue(val) || RE_STATE_TREASURY_VALUE.test(val)))
    return;
  if (!isValidFormValue(val, field.kind)) return;
  if (field.gated) {
    const g = gatedPersonValue(val, false, !!field.surnameOnly);
    if (!g) return;
    const at = lines[i].lastIndexOf(val);
    const mask = masks.maskFor(field, g.core);
    lines[i] =
      `${lines[i].slice(0, at)}${g.lead}${mask}${g.tail}${lines[i].slice(at + val.length).replace(/^[^\S\r]+/, '')}`;
    ctx.bump(field.type);
    return;
  }
  // Końcowe „\r" (tekst z CRLF dzielimy po „\n") zostaje, inaczej plik wychodziłby z mieszanymi
  // końcami linii.
  const rowSur = tabCell.has(i) ? rowSurname.get(i)?.sur : undefined;
  const mask =
    rowSur && RE_OWN_FIRST_NAME_LABEL.test(label) && /^\p{Lu}\p{Ll}+$/u.test(val)
      ? ctx.personMask(rowSur)
      : tabCell.has(i)
        ? masks.maskCell(field, val, label)
        : masks.maskFor(field, val);
  lines[i] = lines[i].replace(new RegExp(`${escapeRe(val)}[^\\S\\r]*(?=\\s*$)`), () => mask);
  ctx.bump(field.type);
}
// Wartość w następnej niepustej linii („Nazwisko⏎WILCZYŃSKI"), z pominięciem podpowiedzi w nawiasach.
function maskNextLineValue(
  ctx: RedactCtx,
  rows: FormRows,
  masks: FormMaskers,
  i: number,
  field: FormField,
): void {
  const { lines, tabCell } = rows;
  let j = i + 1;
  while (j < lines.length && (lines[j].trim() === '' || /^\(.*\)$/.test(lines[j].trim()))) j++;
  if (j >= lines.length || isFormLabelLine(lines[j])) return;
  // pusta komórka-etykieta w wierszu z TAB-ami: następna komórka to inne pole, nie wartość
  if (tabCell.has(i) && tabCell.has(j)) return;
  // Pod ostatnią komórką-etykietą nagłówka („Nazwisko:⇥Miejscowość:⏎Kowalski⇥Radom") wiersz z TAB-em
  // to cały wiersz danych tabeli, nie wartość tej jednej etykiety.
  if (tabCell.has(i) && lines[j].includes('\t')) return;
  const val = lines[j].trim();
  if (!isValidFormValue(val, field.kind)) return;
  if (field.nameList && !isFirstNameLike(val)) return;
  if (field.kind === 'date') {
    // sama data, adnotacja zostaje („1990-01-01 (wg aktu)")
    if (RE_DATE_VALUE.test(lines[j])) {
      lines[j] = lines[j].replace(RE_DATE_VALUE, () => ctx.M[field.type]);
      ctx.bump(field.type);
    }
    return;
  }
  let lead = '';
  let core = val;
  let tail = '';
  if (field.gated) {
    const g = gatedPersonValue(val, true);
    if (!g) return;
    ({ lead, core, tail } = g);
  }
  const mask = masks.maskFor(field, core);
  // Odstępy wokół wartości zostają. Przez trimStart/trimEnd (ten sam zbiór znaków co \s), bo
  // wzorzec z dwoma \s* wokół środka cofał się kwadratowo po długich odstępach.
  const line = lines[j];
  const a = line.slice(0, line.length - line.trimStart().length);
  const b = a.length === line.length ? '' : line.slice(line.trimEnd().length);
  lines[j] = `${a}${lead}${mask}${tail}${b}`;
  ctx.bump(field.type);
}
function maskFormLine(ctx: RedactCtx, rows: FormRows, masks: FormMaskers, i: number): void {
  const { lines } = rows;
  // komórka „etykieta bez dwukropka⇥wartość" czytana jak „etykieta: wartość"
  const bareAt = rows.bareLabel.get(i);
  const bare = bareAt
    ? `${lines[i].slice(0, bareAt).trim()}: ${lines[i].slice(bareAt).trimEnd()}`
    : stripFormPrefix(lines[i]);
  const label = formLabelOf(bare);
  const field = FORM_FIELDS.find((f) => f.re.test(label));
  if (!field && rows.tabCell.has(i) && ctx.on('IMIE')) {
    maskRoleNameCell(ctx, rows, i, bare);
    return;
  }
  if (!field || !ctx.on(field.type)) return;
  const colon = bare.match(/:\s*(.+)$/);
  if (colon) maskSameLineValue(ctx, rows, masks, i, field, label, colon[1]);
  else maskNextLineValue(ctx, rows, masks, i, field);
}
function joinFormRows(rows: FormRows): string {
  const out: string[] = [];
  let at = 0;
  for (const g of rows.groups) {
    let row = rows.lines[at];
    for (let k = 1; k < g.n; k++) row += g.seps[k - 1] + rows.lines[at + k];
    out.push(row);
    at += g.n;
  }
  return out.join('\n');
}
// Pola formularza to kotwica strukturalna: wartość w tej samej linii („Nazwisko: X") albo w następnej
// („Nazwisko⏎WILCZYŃSKI"), także wersalikami. Każde pole sprawdza własny typ przez ctx.on.
export function passFormFields(ctx: RedactCtx): void {
  const rows = splitFormRows(ctx);
  const masks = formMaskers(ctx);
  for (let i = 0; i < rows.lines.length; i++) maskFormLine(ctx, rows, masks, i);
  ctx.text = joinFormRows(rows);
}

// ── Osoba w wierszu formularza wyrównanym spacjami, bez dwukropków ──
// Etykieta własnego imienia w osobnej komórce („Imię”, „Imiona”, „Imię (imiona)”).
const RE_ALIGNED_GIVEN_LABEL = /^(?:imi[eę](?:[ ]\(imiona\))?|imiona)$/iu;
// Imię albo nazwisko jednym zapisem: „Grzęda”, „GRZĘDA”, „Grzęda-Lipska”.
const RE_ALIGNED_NAME_WORD = /^(?:\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?|\p{Lu}{2,}(?:-\p{Lu}{2,})?)$/u;
// Słowiańskie imię złożone spoza słownika: człon, samogłoska łącząca i drugi człon („Boż-y-dar”,
// „Ziem-o-wit”, „Żel-i-sław”). O imieniu przesądza budowa wyrazu, nie lista imion.
const RE_LINKED_COMPOUND_GIVEN = /^\p{L}{2,}[oiye](?:mir|sław|dar|gniew|wit|mił|bor)a?$/iu;
// Stan osoby, komórka zakładu, badanie albo czynność w następnej kolumnie zamiast nazwiska („Wypisany”,
// „Kardiologia”, „Konsultacja”).
const RE_ALIGNED_NOT_SURNAME_END =
  /(?:[aeo]n[aey]|[^aeiouyąęó]n[aey]|[ęuy]t[aey]|ąc[aey]|ow[aey]|logia|[aeiy]cj[ae]|zja|enie|anie|ość|stwo|izm|oza|gia|emia|fia|ria|atra|ium)$/u;
const isCapsWord = (w: string): boolean => w === w.toUpperCase();
const isCompoundGiven = (w: string): boolean =>
  RE_LINKED_COMPOUND_GIVEN.test(w) && !POLISH_CITIES.has(w.toLowerCase());
/** Komórka, która zajmuje miejsce wartości, a nią nie jest: nazwa pola, „brak”, objaśnienie rubryki. */
const isNonValueCell = (c: string): boolean =>
  isFieldNameCell(c) ||
  isEmptyFormValue(c) ||
  RE_PLACEHOLDER_VALUE.test(c) ||
  c.split(' ').some((w) => RE_FIELD_HINT_WORD.test(w) && !isFirstNameLike(w));
/** Wyraz spoza słowników, który obok osoby jest częściej funkcją, komórką, miejscem albo stanem niż nazwiskiem. */
function alignedNotName(w: string): boolean {
  const l = w.toLowerCase();
  if (isConfirmedSurname(w)) return false;
  return (
    isNonValueCell(w) ||
    isPersonRoleValue(l) ||
    RE_OFFICIAL_ROLE.test(w) ||
    RE_FUNCTION_WORD_START.test(w) ||
    TABLE_OFFICE_WORDS.has(l) ||
    TAB_ROLE_LABELS.has(l) ||
    PARTY_ROLE_WORDS.has(l) ||
    FORM_NOT_PERSON_HEAD_FOLDED.has(foldAscii(l)) ||
    FORM_INSTITUTION_ACRONYMS.has(w) ||
    isInstitutionWord(w) ||
    nextLineHeaderWord(l) ||
    POLISH_CITIES.has(l) ||
    RE_ALIGNED_NOT_SURNAME_END.test(l)
  );
}
/**
 * Pola „Nazwisko    Grzęda    Imię    Bożydar” (szyk dowolny) w jednym wierszu: komórki z wartościami albo null.
 * Imię ze słownika albo o budowie imienia złożonego rozstrzyga samo. Przy innym wyrazie obie wartości muszą
 * odpaść jako nazwy kolumn, a pod wierszem nie może stać wiersz danych, bo wtedy to nagłówek tabeli.
 */
function alignedFieldPair(
  cells: string[],
  headerAt: () => boolean,
): { sur: number; given: number } | null {
  const label = (k: number): string => stripFormPrefix(cells[k] ?? '').trim();
  const isSur = (k: number): boolean => /^nazwisko$/iu.test(label(k));
  const isGiven = (k: number): boolean => RE_ALIGNED_GIVEN_LABEL.test(label(k));
  const k = cells.findIndex(
    (_c, i) => (isSur(i) && isGiven(i + 2)) || (isGiven(i) && isSur(i + 2)),
  );
  if (k < 0 || k + 3 >= cells.length) return null;
  const sur = isSur(k) ? k + 1 : k + 3;
  const given = isSur(k) ? k + 3 : k + 1;
  const surWords = cells[sur].split(' ');
  const givenWords = cells[given].split(' ');
  if (
    [surWords, givenWords].some(
      (ws) => ws.length > 2 || !ws.every((w) => RE_ALIGNED_NAME_WORD.test(w)),
    )
  )
    return null;
  if (isNonValueCell(cells[sur]) || isNonValueCell(cells[given])) return null;
  if (givenWords.every((w) => isFirstNameLike(w) || isCompoundGiven(w))) return { sur, given };
  // „Nazwisko    Polskie    Imię    Obce”: przymiotnik nijaki opisuje rubrykę, imię w mianowniku tak się nie kończy
  if (cells[sur] === cells[given] || givenWords.some((w) => /e$/iu.test(w))) return null;
  return [...surWords, ...givenWords].some(alignedNotName) || headerAt() ? null : { sur, given };
}
/** Czy pod wierszem stoi kreska albo wiersz danych o tej samej liczbie komórek (wiersz to nagłówek tabeli)? */
function alignedRowBelow(lines: string[], i: number, n: number): boolean {
  const next = lines.slice(i + 1, i + 4).find((l) => l.trim() !== '');
  if (next === undefined) return false;
  if (/^[-=_|+\s]+$/.test(next)) return true;
  const below = alignedCells(next).map((c) => next.slice(c.start, c.end).trim());
  return below.length === n && !below.some((c, k) => k % 2 === 0 && isFieldNameCell(c));
}
/**
 * „Pacjent  Bożydar  Grzęda”: rola osoby na początku wiersza, za nią imię i jeden wyraz nazwiska, w osobnych
 * komórkach albo w jednej. Zwraca pierwszą i ostatnią komórkę osoby oraz nazwisko. Imię ze słownika zwykłym
 * zapisem bierze passPersonPairs, więc tutaj zostaje imię złożone spoza słownika i zapis wersalikami.
 */
function alignedRolePerson(cells: string[]): { from: number; to: number; sur: string } | null {
  if (cells.length < 2) return null;
  const role = /^(\p{Lu}\p{L}*)(?:[ ]\p{Ll}+)?$/u.exec(stripFormPrefix(cells[0]).trim());
  const rl = role?.[1].toLowerCase();
  if (!rl || !(TAB_ROLE_LABELS.has(rl) || PARTY_ROLE_WORDS.has(rl))) return null;
  const words = cells[1].split(' ');
  const isGiven = (w: string): boolean =>
    RE_ALIGNED_NAME_WORD.test(w) &&
    (isCompoundGiven(w) || (isCapsWord(w) && POLISH_FIRST_NAMES.has(w.toLowerCase())));
  const split = words.every(isGiven);
  const given = split ? words : words.slice(0, -1);
  const sur = split ? cells[2] : words[words.length - 1];
  if (!sur || !given.length || given.length > 2 || !given.every(isGiven)) return null;
  // nazwisko wersalikami tylko przy imieniu wersalikami: inaczej to bywa skrót („NFZ”, „COVID”)
  if (
    !RE_ALIGNED_NAME_WORD.test(sur) ||
    sur.length < 3 ||
    (isCapsWord(sur) && !given.every(isCapsWord))
  )
    return null;
  return alignedNotName(sur) ? null : { from: 1, to: split ? 2 : 1, sur };
}
/**
 * Osoba w wierszu formularza bez dwukropków, wyrównanym spacjami albo TAB-em, także z nazwiskiem spoza
 * słownika. Kotwicą jest układ pól, a nie wyraz. Biegnie po polach i po tabelach, więc wiersze danych
 * z nagłówkiem mają już maski z kolumn.
 */
export function passAlignedPersonFields(ctx: RedactCtx): void {
  if (!ctx.on('IMIE')) return;
  const lines = ctx.text.split('\n');
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\S(?: {2}|\t)/.test(line)) continue;
    const spans = alignedCells(line);
    if (spans.length < 2) continue;
    const cells = spans.map((c) => line.slice(c.start, c.end).trim());
    const pair = alignedFieldPair(cells, () => alignedRowBelow(lines, i, cells.length));
    const person = pair ? null : alignedRolePerson(cells);
    if (!pair && !person) continue;
    const put: { start: number; end: number; sur: string }[] = [];
    if (pair) {
      // obie wartości to jedna osoba: ten sam klucz pseudonimu, z nazwiska
      const sur = cells[pair.sur].split(' ').pop() ?? '';
      for (const k of [pair.sur, pair.given]) put.push({ ...spans[k], sur });
    } else if (person) {
      const { from, to, sur } = person;
      // po TAB-ie każda komórka ma swoją maskę, żeby liczba kolumn się nie zmieniła
      if (to > from && line.slice(spans[from].end, spans[to].start).includes('\t'))
        for (let k = from; k <= to; k++) put.push({ ...spans[k], sur });
      else put.push({ start: spans[from].start, end: spans[to].end, sur });
    }
    let out = line;
    for (const p of put.sort((a, b) => b.start - a.start)) {
      out = out.slice(0, p.start) + ctx.personMask(p.sur) + out.slice(p.end);
      ctx.bump('IMIE');
    }
    lines[i] = out;
    changed = true;
  }
  if (changed) ctx.text = lines.join('\n');
}

// Pole osoby w prozie albo w środku wiersza: „nazwisko rodowe w akcie: Szewczik.”, „nazwisko rodowe matki
// „Szewczik””, „zmiana nazwiska … z „Kiełbasa” na „Kielska””, „o nadanie dziecku imienia Zofia.”.
// Kotwicą jest nazwa pola osoby, a wartość stoi tuż za nią (do trzech wyrazów dopełnienia małą literą)
// i kończy się interpunkcją albo cudzysłowem, więc nazwa pola w zdaniu („należy podać imię i nazwisko
// oraz adres”) i etykieta bez wartości („Imię: ………”) zostają bez zmian.
const INLINE_FIRST_LABEL = '[Ii]mi(?:ę|enia|eniem|ona|on)';
const INLINE_SURNAME_LABEL = '[Nn]azwisk(?:o|a|iem|u)';
const INLINE_GAP = String.raw`(?:[ \t]+(?:i[ \t]+[Nn]azwisko|i[ \t]+imi[eę]|[a-ząćęłńóśźż]{1,15})){0,3}`;
const INLINE_WORD = String.raw`\p{Lu}[\p{L}'’-]*`;
const INLINE_VALUE = String.raw`${INLINE_WORD}(?:[ \t]+${INLINE_WORD})?`;
// „etykieta …: Wartość” w środku wiersza (pola na początku wiersza obsłużył już passFormFields).
const RE_INLINE_COLON = new RegExp(
  String.raw`(?<!\p{L})(${INLINE_FIRST_LABEL}|${INLINE_SURNAME_LABEL})(${INLINE_GAP}[ \t]*:[ \t]*)(${INLINE_WORD}[ \t]*,[ \t]*${INLINE_WORD}|${INLINE_VALUE})(?=[ \t]*(?:[.,;)\n]|$))`,
  'gu',
);
// „etykieta … „Wartość””.
const RE_INLINE_QUOTED = new RegExp(
  String.raw`(?<!\p{L})(${INLINE_FIRST_LABEL}|${INLINE_SURNAME_LABEL})(${INLINE_GAP}[ \t]+)([„"“])(${INLINE_VALUE})(?=[”"])`,
  'gu',
);
// Zmiana „z „X” na „Y””, gdy wcześniej w tym samym wierszu stoi nazwa pola osoby.
const RE_INLINE_CHANGE = new RegExp(
  String.raw`(?<!\p{L})([Zz][ \t]+[„"“])(${INLINE_VALUE})([”"][ \t]+na[ \t]+[„"“])(${INLINE_VALUE})(?=[”"])`,
  'gu',
);
const RE_INLINE_LABEL_ANY = new RegExp(
  String.raw`(?<!\p{L})(?:${INLINE_FIRST_LABEL}|${INLINE_SURNAME_LABEL})(?!\p{L})`,
  'gu',
);
// „nadanie imienia Zofia.”: imię bez dwukropka i cudzysłowu tylko ze słownika i przed interpunkcją.
const RE_INLINE_FIRST_BARE = new RegExp(
  String.raw`(?<!\p{L})(${INLINE_FIRST_LABEL})([ \t]+)(\p{Lu}\p{Ll}+(?:[ \t]+\p{Lu}\p{Ll}+)?)(?=[ \t]*(?:[.,;)\n]|$))`,
  'gu',
);
// Imię bez dwukropka i cudzysłowu znika tylko w zdaniu o nadaniu albo zmianie imienia osoby: nazwa pola
// stoi tuż po rzeczowniku czynności albo wpisie („o zmianę imienia Zofia.”, „Wpisano imię Zofia.”)
// albo po osobie („o nadanie dziecku imienia Zofia.”, „córce imienia Aurelia”), a imię jest w formie
// słownikowej (mianownik). Patron instytucji stoi w dopełniaczu, zwykle zaraz po nazwie własnej
// („Dom Kultury imienia Juliana.”, „Muzeum imienia Stanisława.”), więc bez tej kotwicy zostaje jawny.
const INLINE_BARE_PERSON = String.raw`(?:dzieck(?:u|a)|dzieciom|córce|córki|syn(?:owi|a)|małoletni\p{L}*|wnuk(?:owi|a)|wnucz(?:ce|ki)|noworod\p{L}*|niemowl\p{L}*)`;
const RE_INLINE_BARE_TRIGGER = new RegExp(
  String.raw`(?<!\p{L})(?:(?:nadani|zmian|zmieni|sprostow|wpis|uzupełni)\p{L}*(?:[ \t]+${INLINE_BARE_PERSON})?|${INLINE_BARE_PERSON})[ \t]+$`,
  'iu',
);
// Imię patrona szkoły, ulicy albo jednostki („nadać szkole imię Jana Pawła II”) zostaje jawne.
const RE_INLINE_PATRON_BEFORE =
  /(?<!\p{L})(?:szkoł|szkol|ulic|plac|rond|skwer|park|most|hal|sal|stadion|bibliotek|przedszkol|żłob|placówk|ośrod|jednostk|drużyn|zespoł|zespół|hufc|budyn|statk|patron|liceum|gimnazj|technikum|instytut|uczelni|kości|parafi|nagrod|stypendi|fundusz|fundacj|konkurs|medal|odznak|turniej|memoriał)/iu;
const isFirstLabel = (l: string): boolean => /^[Ii]mi/.test(l);
function inlineValueOk(label: string, value: string): boolean {
  const ws = value.split(/[ \t,]+/).filter(Boolean);
  if (isFirstLabel(label))
    return ws.every((w) => isFirstNameLike(w) && personFieldValueOk(w, false));
  if (ws.length > 2) return false;
  if (
    !ws.every(
      (w) =>
        !isInstitutionWord(w) &&
        !FORM_LABEL_WORDS.has(w.toLowerCase()) &&
        !FORM_NOT_PERSON_HEAD_FOLDED.has(foldAscii(w.toLowerCase())),
    )
  )
    return false;
  // lista („Kowalska, Kielce”) ma bramkę na pierwszym wyrazie, w wywołującym
  return value.includes(',') || personFieldValueOk(value, true);
}
function inlineMask(ctx: RedactCtx, value: string): string {
  ctx.bump('IMIE');
  const ws = value.split(/[ \t]+/);
  return ctx.personMask(ws[ws.length - 1]);
}
/** Ostatnia nazwa pola osoby w tym samym wierszu, najwyżej `span` znaków przed `offset`, i tekst od niej do `offset`. */
function labelBefore(
  str: string,
  offset: number,
  span: number,
): { label: string; span: string } | null {
  const before = str.slice(Math.max(0, offset - span), offset);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  let last: RegExpMatchArray | null = null;
  for (const m of line.matchAll(RE_INLINE_LABEL_ANY)) last = m;
  return last ? { label: last[0], span: line.slice(last.index ?? 0) } : null;
}
/*
 * Patron szkoły, ulicy, ronda albo nagrody: nazwa pola stoi w uchwale o nadaniu albo zmianie nazwy
 * („Rondo imienia „Jana””, „Nadaje się rondu imię „Józefa””, „zmienia się nazwisko patrona ulicy
 * z „Nowotki” na „Wyszyńskiego””, „Szkoła nosi imię: Józef.”). Rzeczownika patrona szukamy w tym samym
 * członie zdania przed nazwą pola (do przecinka, kropki albo dwukropka), w dopełnieniu nazwy pola i tuż
 * po wartości („Nadanie imienia „Józef” rondu w Krakowie”). Okna są krótkie i ograniczone. Formy
 * krótkich wyrazów są zamknięte, żeby „Halina” czy „parking” nie były patronem.
 */
const RE_INLINE_PATRON =
  /(?<!\p{L})(?:patron\p{L}*|szkoł\p{L}*|szkol\p{L}*|ulic\p{L}*|plac(?:u|em|e|ów|om)?|placówk\p{L}*|rond\p{L}*|skwer\p{L}*|park(?:u|iem|i|ów|owi)?|most(?:u|em|y|owi)?|hal(?:a|i|ę|ą)|sal(?:a|i|ę|ą)|alej\p{L}*|alei|osiedl\p{L}*|bulwar\p{L}*|stadion\p{L}*|bibliotek\p{L}*|przedszkol\p{L}*|żłob\p{L}*|ośrod\p{L}*|jednostk\p{L}*|drużyn\p{L}*|zesp[oó][lł]\p{L}*|hufc\p{L}*|budyn\p{L}*|statk\p{L}*|liceum|gimnazj\p{L}*|technikum|instytut\p{L}*|uczelni\p{L}*|kości(?:ół|oł)\p{L}*|kaplic\p{L}*|parafi\p{L}*|nagrod\p{L}*|stypendi\p{L}*|fundusz\p{L}*|fundacj\p{L}*|konkurs\p{L}*|medal\p{L}*|odznak\p{L}*|turniej\p{L}*|memoriał\p{L}*|pomnik\p{L}*|tablic\p{L}*|muze\p{L}*|teatr\p{L}*|szpital\p{L}*|hospicj\p{L}*|nosi|nosz\p{L}*)(?!\p{L})/iu;
const RE_INLINE_CLAUSE_SEP = /[.,;:\n–—]/g;
/** Człon zdania przed `offset`: najwyżej 50 znaków, od ostatniego przecinka, kropki albo dwukropka. */
function clauseBefore(str: string, offset: number): string {
  const s = str.slice(Math.max(0, offset - 50), offset);
  let cut = 0;
  for (const m of s.matchAll(RE_INLINE_CLAUSE_SEP)) cut = (m.index ?? 0) + 1;
  return s.slice(cut);
}
/** Człon zdania po `end`: najwyżej 40 znaków, do najbliższej interpunkcji. */
function clauseAfter(str: string, end: number): string {
  const s = str.slice(end, end + 40);
  const cut = s.search(/[.,;:\n]/);
  return cut < 0 ? s : s.slice(0, cut);
}
const isPatronContext = (...parts: string[]): boolean =>
  parts.some((p) => RE_INLINE_PATRON.test(p));
// Etykieta mieszana: osoba albo podmiot („nazwisko lub nazwa”, „imię i nazwisko albo firma”). Pod nią
// stoi często firma („Budimex”, „Orlen”), więc w prozie wartość zostaje jawna, jak w polu formularza.
const RE_INLINE_MIXED_LABEL =
  /(?<!\p{L})(?:lub|albo|bądź|ewentualnie|nazw[aąeyię]|firm\p{L}*|podmiot\p{L}*|instytucj\p{L}*|organ\p{L}*|jednostk\p{L}*)(?!\p{L})/iu;
export function passInlineFieldValues(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !/[Ii]mi|[Nn]azwisk/.test(ctx.text)) return;
  ctx.text = ctx.text.replace(
    RE_INLINE_CHANGE,
    (m, z: string, v1: string, na: string, v2: string, offset: number, str: string) => {
      const lb = labelBefore(str, offset, 200);
      if (
        !lb ||
        RE_INLINE_MIXED_LABEL.test(lb.span) ||
        !inlineValueOk(lb.label, v1) ||
        !inlineValueOk(lb.label, v2)
      )
        return m;
      if (
        isPatronContext(lb.span, clauseBefore(str, offset), clauseAfter(str, offset + m.length + 1))
      )
        return m;
      return `${z}${inlineMask(ctx, v1)}${na}${inlineMask(ctx, v2)}`;
    },
  );
  ctx.text = ctx.text.replace(
    RE_INLINE_QUOTED,
    (m, lb: string, gap: string, q: string, v: string, offset: number, str: string) => {
      if (RE_INLINE_MIXED_LABEL.test(gap) || !inlineValueOk(lb, v)) return m;
      if (isPatronContext(gap, clauseBefore(str, offset), clauseAfter(str, offset + m.length + 1)))
        return m;
      return `${lb}${gap}${q}${inlineMask(ctx, v)}`;
    },
  );
  ctx.text = ctx.text.replace(
    RE_INLINE_COLON,
    (m, lb: string, gap: string, v: string, offset: number, str: string) => {
      // Na początku wiersza to pole formularza, które passFormFields już ocenił. Okno wstecz jest
      // ograniczone: przedrostek dłuższy niż numer pola („12.”, „D.2”, „1.4.”) to już środek wiersza,
      // a skan do początku wiersza przy każdym trafieniu byłby kwadratowy na długim wierszu bez złamań.
      const back = str.slice(Math.max(0, offset - 16), offset);
      const nl = back.lastIndexOf('\n');
      if ((nl >= 0 || offset <= 16) && stripFormPrefix(back.slice(nl + 1)) === '') return m;
      if (RE_INLINE_MIXED_LABEL.test(gap) || !inlineValueOk(lb, v)) return m;
      if (isPatronContext(gap, clauseBefore(str, offset), clauseAfter(str, offset + m.length)))
        return m;
      const list = /^(\p{Lu}[\p{L}'’-]*)([ \t]*,[ \t]*)(\p{Lu}[\p{L}'’-]*)$/u.exec(v);
      if (list) {
        // pod nazwiskiem lista to nazwisko i wartość kolejnego pola („nazwisko: Kowalska, Kielce”)
        if (!isFirstLabel(lb))
          return inlineValueOk(lb, list[1])
            ? `${lb}${gap}${inlineMask(ctx, list[1])}${list[2]}${list[3]}`
            : m;
        return `${lb}${gap}${inlineMask(ctx, list[1])}${list[2]}${inlineMask(ctx, list[3])}`;
      }
      return `${lb}${gap}${inlineMask(ctx, v)}`;
    },
  );
  ctx.text = ctx.text.replace(
    RE_INLINE_FIRST_BARE,
    (m, lb: string, sp: string, v: string, offset: number, str: string) => {
      if (
        !inlineValueOk(lb, v) ||
        !v.split(/[ \t]+/).every((w) => POLISH_FIRST_NAMES.has(w.toLowerCase()))
      )
        return m;
      const before = str.slice(Math.max(0, offset - 60), offset);
      const sentence = before.slice(
        Math.max(before.lastIndexOf('.'), before.lastIndexOf('\n')) + 1,
      );
      if (!RE_INLINE_BARE_TRIGGER.test(sentence) || RE_INLINE_PATRON_BEFORE.test(sentence))
        return m;
      if (isPatronContext(clauseAfter(str, offset + m.length))) return m;
      return `${lb}${sp}${inlineMask(ctx, v)}`;
    },
  );
}

// Spłaszczony wiersz druku bez dwukropków, wypełniony wersalikami („Imię (imiona) ZENON TADEUSZ Nazwisko
// GOŁĄB Data urodzenia 19 07 1955 Miejsce urodzenia SKAWINA PESEL …”), jak po kopiowaniu z PDF-u.
// Kotwicą jest sam układ: wartość wersalikami między dwiema etykietami z zamkniętej listy pól druku,
// najwyżej trzy wyrazy. Etykieta bez wartości wersalikami („Pola Imię Nazwisko wypełnia urząd”) zostaje.
const FLAT_PRINT_LABEL = String.raw`Imię[ \t]+\(imiona\)|Imiona|Imię(?:[ \t]+(?:ojca|matki))?|Nazwisko(?:[ \t]+(?:rodowe|panieńskie))?|Data[ \t]+urodzenia|Miejsce[ \t]+urodzenia|PESEL|Obywatelstwo|Płeć|Seria[ \t]+i[ \t]+numer|Adres(?:[ \t]+zamieszkania)?`;
const CAPS_VALUE = String.raw`\p{Lu}[\p{Lu}-]*\p{Lu}(?:[ \t]+\p{Lu}[\p{Lu}-]*\p{Lu}){0,2}`;
// Wartość stoi przed kolejną etykietą albo na końcu wiersza („Imiona JAN Nazwisko KOWALSKI⏎”).
const RE_FLAT_PRINT_NAME = new RegExp(
  String.raw`(?<![\p{L}])(Imię[ \t]+\(imiona\)|Imiona|Imię(?:[ \t]+(?:ojca|matki))?|Nazwisko(?:[ \t]+(?:rodowe|panieńskie))?)([ \t]+)(${CAPS_VALUE})(?=[ \t]+(?:${FLAT_PRINT_LABEL})(?![\p{L}])|([ \t]*(?:\r)?$))`,
  'gu',
);
// Nazwa pola druku na miejscu wartości („Nazwisko PESEL Data urodzenia”, „Nazwisko NIP REGON”): nagłówek tabeli.
const RE_FLAT_LABEL_WORD =
  /^(?:PESEL|NIP|REGON|KRS|IMIĘ|IMIONA|NAZWISKO|ADRES|DATA|MIEJSCE|PŁEĆ|OBYWATELSTWO|SERIA|NUMER|NR|LP)$/u;
/** Imiona i nazwisko w spłaszczonym wierszu druku bez dwukropków (wartości wersalikami). */
export function passFlatPrintNames(ctx: RedactCtx): void {
  if (!ctx.on('IMIE') || !/Nazwisko|Imi/u.test(ctx.text)) return;
  const lines = ctx.text.split('\n');
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/Nazwisko|Imi/u.test(line)) continue;
    // Kandydaci w wierszu. Imię musi być imieniem ze słownika. Nazwisko musi mieć kształt nazwiska albo
    // stać w wierszu z takim imieniem: inaczej to nagłówek tabeli albo pusty druk z instrukcją
    // („Nazwisko NIE DOTYCZY”, „Nazwisko WIELKIMI LITERAMI”, „Nazwisko BRAK DANYCH”).
    const found = [...line.matchAll(RE_FLAT_PRINT_NAME)].map((m) => {
      const label = m[1];
      const words = m[3].split(/[ \t]+/);
      const isSurname = label.startsWith('Nazwisko');
      const atEnd = m[4] !== undefined;
      const fieldWord = words.some(
        (w) => RE_FLAT_LABEL_WORD.test(w) || LEGAL_ENTITY_WORDS.has(w.toLowerCase()),
      );
      const given = !isSurname && !fieldWord && words.every((w) => isFirstNameLike(w));
      const shapedSurname =
        isSurname &&
        !fieldWord &&
        words.length <= 2 &&
        words.every((w) => w.split('-').every((p) => isConfirmedSurname(p)));
      return { m, label, words, isSurname, atEnd, fieldWord, given, shapedSurname };
    });
    const ownGiven = found.some(
      (f) => f.given && /^Imi(?:ę|ona)(?![ \t]+(?:ojca|matki))/u.test(f.label),
    );
    const valid = found.filter((f) =>
      f.isSurname ? !f.fieldWord && (f.shapedSurname || ownGiven) : f.given,
    );
    // wartość na końcu wiersza tylko obok innego pola osoby przed kolejną etykietą („Imię ZENON” sam zostaje)
    const anchored = valid.some((f) => !f.atEnd);
    const accepted = new Set(valid.filter((f) => !f.atEnd || anchored).map((f) => f.m.index));
    if (!accepted.size) continue;
    // pseudonim osoby z wiersza bierze się z nazwiska, także dla jej imion
    const sur = found
      .find((f) => f.isSurname && accepted.has(f.m.index) && !/rodowe|panieńskie/u.test(f.label))
      ?.words.at(-1);
    lines[i] = line.replace(
      RE_FLAT_PRINT_NAME,
      (m, label: string, sep: string, value: string, _end: string | undefined, offset: number) => {
        if (!accepted.has(offset)) return m;
        const words = value.split(/[ \t]+/);
        ctx.bump('IMIE');
        changed = true;
        const own =
          /^Imi(?:ę|ona)(?![ \t]+(?:ojca|matki))/u.test(label) || label.startsWith('Nazwisko');
        return `${label}${sep}${ctx.personMask(own && sur ? sur : words[words.length - 1])}`;
      },
    );
  }
  if (changed) ctx.text = lines.join('\n');
}
