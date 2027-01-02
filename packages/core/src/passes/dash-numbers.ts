// Półpauza (U+2013) zamiast łącznika w środku numeru.
//
// Word i część programów zamienia łącznik na półpauzę: „600–700–800”, „526–000–12–46”. Wzorce przebiegów
// znają tylko „-”, a półpauza oznacza też zakres („lata 2010–2015”, „s. 120–135”), więc nie wolno zamieniać
// jej wszędzie. Tutaj staje się łącznikiem wyłącznie w zapisie, który nie może być zakresem: pełny
// układ grup numeru, liczba cyfr zgodna z etykietą tuż przed nią, poprawna suma kontrolna albo kod
// pocztowy przy miejscowości lub adresie. O masce dalej decydują przebiegi z tymi samymi strażnikami co dla
// łącznika, a poza maskami restoreInput przywraca półpauzy.

import { POLISH_CITIES } from '../dict/places.js';
import { landlineDigits } from '../guards/institution-contact.js';
import { isValidPesel } from '../validators.js';
import { RE_PL_MOBILE_PREFIX } from './numeric.js';

const DASH = '\u2013';
const D = `[${DASH}-]`;
const toHyphens = (s: string): string => s.replaceAll(DASH, '-');
const digitsOf = (s: string): string => s.replace(/\D/g, '');

// Granice numeru: nie wnętrze dłuższego ciągu ani kodu („ZAM–600–700–800”, „…–800–12”).
const START = `(?<![\\p{L}\\d])(?<![\\p{L}\\d]${D})`;
const END = `(?![\\p{L}\\d]|${D}[\\p{L}\\d])`;

/** Konto w grupach 2–4–4–4–4–4–4 i IBAN w grupach po cztery znaki. */
const RE_ACCOUNT = new RegExp(
  `${START}(?:(?:PL ?)?\\d{2}(?:${D}\\d{4}){6}|[A-Z]{2}\\d{2}(?:${D}[A-Z0-9]{4}){2,7}(?:${D}[A-Z0-9]{1,3})?)${END}`,
  'gu',
);
/** NIP 3–3–2–2 albo 3–2–2–3, także z „PL”. */
const RE_NIP_SHAPE = new RegExp(
  `${START}(?:PL${D}?)?\\d{3}${D}(?:\\d{3}${D}\\d{2}${D}\\d{2}|\\d{2}${D}\\d{2}${D}\\d{3})${END}`,
  'gu',
);
/** Data urodzenia i końcówka numeru PESEL; o zamianie decyduje suma kontrolna. */
const RE_PESEL_SHAPE = new RegExp(`${START}\\d{6}${D}\\d{5}${END}`, 'gu');
/** Seria i numer dowodu osobistego. */
const RE_ID_CARD_SHAPE = new RegExp(`${START}[A-Z]{3}${DASH}\\d{6}${END}`, 'gu');
/** Trzy trójki cyfr; bez etykiety tylko z numerem z polskiego planu numeracji („100–200–300” to szereg wartości). */
const RE_TRIPLE = new RegExp(`${START}\\d{3}${D}\\d{3}${D}\\d{3}${END}`, 'gu');
// Waluta, jednostka albo rzeczownik liczony za trójkami („600–700–800 mm”): to szereg wartości.
const RE_UNIT_AFTER =
  /^[ \t]*(?:[%‰°€$]|(?:zł\p{L}*|pln|eur|usd|gr|tys|mln|mm|cm|dm|m|km|m2|m²|m3|m³|mg|g|dag|kg|t|ml|l|kcal|kj|w|kw|v|a|hz|lx|szt\p{L}*|os[oó]b\p{L}*|punkt\p{L}*|pkt|dni|godz\p{L}*|min|lat)(?![\p{L}\d]))/iu;

/** Czy cyfry to numer z polskiego planu numeracji (z „48”, „0048” albo zerem międzymiastowym)? */
function polishPhone(digits: string): boolean {
  const d = digits.replace(/^(?:00)?48(?=0?\d{9}$)/, '').replace(/^0(?=\d{9}$)/, '');
  return RE_PL_MOBILE_PREFIX.test(d) || (d.length === 9 && landlineDigits(d));
}

/** Numer z kodem kraju: „+48 600–700–800”, „+44 20–7946–0958”. */
const RE_INTL = new RegExp(
  `(?<![\\p{L}\\d+])(?:\\+|00(?=48)) ?\\d{1,3}\\)?(?:(?: ?${D} ?| )?\\(?\\d{1,14}(?!\\d)\\)?){1,7}`,
  'gu',
);
// „+600 000–700 000”: dwie liczby z odstępem tysięcy, a nie numer.
const RE_THOUSANDS_RANGE = new RegExp(`^\\+ ?\\d{1,3}(?: \\d{3})+ ?${D} ?\\d{1,3}(?: \\d{3})+$`);

// Ciąg cyfr za etykietą, z odstępami, nawiasem kierunkowego i półpauzami w dowolnym układzie.
const RUN = `\\d(?:[ ()]{0,3}(?:${D} {0,3})?\\d)*`;
// Między etykietą a numerem krótki dopisek bez cyfr. Nawias kwadratowy go kończy: za maską stoi już
// inna wartość, a w drugim przebiegu etykieta nie może sięgać dalej niż w pierwszym.
const RE_ID_LABELED = new RegExp(
  `(?<!\\p{L})(pesel|nip|regon)(?!\\p{L})([^\\d\\n[\\]]{0,40}(?:\\n[^\\d\\n[\\]]{0,20})?)(${RUN})(?!\\d)`,
  'giu',
);
const ID_LENGTHS: Record<string, readonly number[]> = { pesel: [11], nip: [10], regon: [9, 14] };
// Kolejne numery wyliczenia („tel. 22 843–21–09, 22 843–21–10”) należą do tej samej etykiety.
const PHONE_NEXT = String.raw` {0,3}(?:\([^()\d\n]{1,30}\) {0,3})?(?:[,;/]|(?:lub|albo|oraz|i|bądź) ) {0,3}(?:\p{L}{1,15}[.:]? ){0,2}[(+]{0,2}`;
const RE_PHONE_LABELED = new RegExp(
  `(?<!\\p{L})(?:tel|telefon\\p{L}*|kom|komórk\\p{L}*|fax|faks|kontakt\\p{L}*|(?:za|od|prze)?dzwo[nń]\\p{L}*|mob|mobile|phone|gsm)(?!\\p{L})` +
    `[^\\d\\n[\\]]{0,40}${RUN}(?:${PHONE_NEXT}${RUN})*(?!\\d)`,
  'giu',
);
const RE_PHONE_GROUPS = new RegExp(
  `^(?:\\d{3}${D}\\d{3}${D}\\d{3}|\\d{2}${D}\\d{3}${D}\\d{2}${D}\\d{2})$`,
);
const RE_RUN = new RegExp(RUN, 'g');

/** Kod pocztowy z półpauzą; kształt ma też zakres („10–120 osób”), więc rozstrzyga otoczenie. */
const RE_POSTAL_SHAPE = new RegExp(`${START}\\d{2}${DASH}\\d{3}${END}`, 'gu');
const RE_POSTAL_LABEL = /(?<!\p{L})kod(?:u|em)?[ \t]+poczt(?:\.|ow\p{L}*)[ \t:.|]*$/iu;
// Wyraz przed zakresem stron, lat, przepisów i pozycji.
const RE_RANGE_WORD =
  /(?<!\p{L})(?:s|str|stron\p{L}*|art|ust|pkt|poz|pozycj\p{L}*|nr|numer\p{L}*|lp|od|lat\p{L}*|zakres\p{L}*|między)\.?[ \t]*$/iu;
// Adres kończący się numerem domu tuż przed kodem („ul. Lipowa 5/7, ”), z miejscowością albo bez.
const RE_ADDRESS_BEFORE =
  /(?<!\p{L})(?:(?:[Uu]l|[Aa]l|[Oo]s|[Pp]l|[Zz]am|UL|AL|OS|PL|ZAM)\.|[Uu]lic\p{Ll}*|[Aa]lej\p{Ll}*|[Oo]siedl\p{Ll}*|[Pp]lac\p{Ll}*|[Rr]yn(?:ek|ku)|[Zz]amieszk\p{Ll}*|[Zz]ameldowan\p{Ll}*|[Aa]dres\p{Ll}*|ADRES\p{Lu}*)[^\n]{0,60}?\d{1,4} ?\p{L}?(?:(?:\/| ?m\. ?| ?lok\. ?)\d{1,4}\p{L}?)?(?:[ \t]*,)?[ \t]*\n?[ \t]*(?:\p{Lu}[\p{L}-]+(?: \p{Lu}[\p{L}-]+){0,2},?[ \t]+)?$/u;
const RE_RESIDENCE_BEFORE =
  /(?<!\p{L})(?:zam\.|zamieszk\p{L}*|zameldowan\p{L}*|adres\p{L}*(?:[ \t]+\p{Ll}+){0,2}[ \t]*:)[ \t:]*$/iu;
const RE_PLACE_AFTER = /^[ \t]{1,3}(\p{Lu}[\p{L}-]+(?: \p{L}[\p{L}-]+){0,3})/u;
const RE_STREET_AFTER = /^[^\n\d]{0,40}(?:,|\n)[ \t]*(?:ul|al|os|pl)\.[ \t]/iu;
// Adres bez ulicy: miejscowość z numerem domu tuż przed kodem, w tym samym wierszu po przecinku albo
// w poprzednim („Golemki 58, 39–215 Czarna”), a za kodem sama nazwa do końca pola.
const RE_VILLAGE_BEFORE =
  /(?<![\p{L}\d])(\p{Lu}\p{L}+)(?:[ -]\p{Lu}\p{L}+){0,3} \d{1,4} ?[A-Za-z]?(?:\/\d{1,4}[A-Za-z]?)?(?:,[ \t]*|,?[ \t]*\n[ \t]*)$/u;
const RE_PLACE_FIELD_AFTER =
  /^[ \t]{1,3}(\p{Lu}[\p{L}-]+)(?: (?:\p{Lu}[\p{L}-]+|nad|pod|koło)){0,3}[ \t]*(?:[,.;)|]|\n|$)/u;
// Nagłówek z numerem przed zakresem („Tabela 5, 10–120 …”) i rzeczownik liczony za nim („Punktów”).
const RE_NUMBERED_HEAD =
  /^(?:tabel|rysun|wykres|załączni|skal|grup|poziom|klas|rozdzia|etap|punkt|częś|sal|pok[oó]j|wariant|kategori|typ|stron|list|zada|test|pytani|art|ust|poz|nr|lp|rok|tom|zeszyt|strefa|lini|pozycj)/iu;
const RE_COUNTED_NOUN =
  /^(?:osób|miejsc|sztuk|szkół|dzieci|kobiet|stron|godzin|złotych|\p{L}+ów)$/iu;
const RE_VALUE_END = /^[ \t]*(?:[,.;)|]|\r?\n|$)/u;

function knownCity(run: string): boolean {
  const words = run.toLowerCase().split(' ');
  for (let n = words.length; n > 0; n--)
    if (POLISH_CITIES.has(words.slice(0, n).join(' '))) return true;
  return POLISH_CITIES.has(words[0].split('-')[0]);
}
function postalAt(t: string, offset: number, end: number): boolean {
  const before = t.slice(Math.max(0, offset - 110), offset);
  if (RE_POSTAL_LABEL.test(before)) return true;
  if (RE_RANGE_WORD.test(before)) return false;
  if (t.startsWith('00', offset)) return true; // żaden zakres nie zaczyna się od „00”
  const after = t.slice(end, end + 80);
  const place = RE_PLACE_AFTER.exec(after)?.[1];
  if (
    place &&
    (knownCity(place) || RE_RESIDENCE_BEFORE.test(before) || RE_STREET_AFTER.test(after))
  )
    return true;
  const head = RE_VILLAGE_BEFORE.exec(before)?.[1];
  const field = RE_PLACE_FIELD_AFTER.exec(after)?.[1];
  if (head && field && !RE_NUMBERED_HEAD.test(head) && !RE_COUNTED_NOUN.test(field)) return true;
  return (!!place || RE_VALUE_END.test(after)) && RE_ADDRESS_BEFORE.test(before);
}

/** Tekst z łącznikiem zamiast półpauzy w numerach; długość i pozostałe znaki bez zmian. */
export function hyphenateNumbers(text: string): string {
  if (!text.includes(DASH)) return text;
  let t = text
    .replace(RE_ACCOUNT, toHyphens)
    .replace(RE_NIP_SHAPE, toHyphens)
    .replace(RE_ID_CARD_SHAPE, toHyphens)
    .replace(RE_PESEL_SHAPE, (m) => (isValidPesel(digitsOf(m)) ? toHyphens(m) : m))
    .replace(RE_TRIPLE, (m, offset: number, str: string) => {
      if (!polishPhone(digitsOf(m))) return m;
      const end = offset + m.length;
      return RE_UNIT_AFTER.test(str.slice(end, end + 24)) ? m : toHyphens(m);
    })
    .replace(RE_INTL, (m) => {
      const d = digitsOf(m);
      if (d.replace(/^00/, '').startsWith('48')) return polishPhone(d) ? toHyphens(m) : m;
      return d.length >= 9 && d.length <= 15 && !RE_THOUSANDS_RANGE.test(m) ? toHyphens(m) : m;
    });
  if (!t.includes(DASH)) return t;
  t = t
    .replace(RE_ID_LABELED, (m, kw: string, gap: string, run: string) =>
      ID_LENGTHS[kw.toLowerCase()].includes(digitsOf(run).length) ? kw + gap + toHyphens(run) : m,
    )
    .replace(RE_PHONE_LABELED, (m, offset: number, str: string) =>
      m.replace(RE_RUN, (run: string, at: number) => {
        const end = offset + at + run.length;
        const d = digitsOf(run);
        // Za etykietą pełny układ grup („647–271–263”) wystarcza także przy numerze spoza planu.
        const phone = polishPhone(d) || (d.length === 9 && RE_PHONE_GROUPS.test(run));
        return phone && !RE_UNIT_AFTER.test(str.slice(end, end + 24)) ? toHyphens(run) : run;
      }),
    );
  return t.replace(RE_POSTAL_SHAPE, (m, offset: number, str: string) =>
    postalAt(str, offset, offset + m.length) ? toHyphens(m) : m,
  );
}
