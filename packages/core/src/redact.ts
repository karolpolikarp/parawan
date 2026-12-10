// Orkiestrator redakcji: przygotowuje kontekst i woła przebiegi w ustalonej kolejności.
import { normalizeSurnameKey } from './surnames.js';
import { indexToLetters, type RedactCtx } from './context.js';
import {
  passAddress,
  passAddressAfterResidenceLabel,
  passAddressPropagate,
  passForeignAddress,
  passPostalNoHyphen,
  passProtectInstitutionStreets,
  passProtectInstitutionVillages,
  passRestoreInstitutionStreets,
} from './passes/address.js';
import { passBirthDate } from './passes/birth-date.js';
import { passCity } from './passes/city.js';
import {
  passDriverLicense,
  passIdCard,
  passKrs,
  passPassport,
  passPlate,
  passPostal,
} from './passes/documents.js';
import { passEmail } from './passes/email.js';
import {
  finalizePersons,
  passApplyOwnMasks,
  passJsonRequote,
  passRestoreJsonEscapes,
  passRestoreUrls,
} from './passes/finalize.js';
import { passFlatPrintNames, passFormFields, passInlineFieldValues } from './passes/forms.js';
import { passHealth } from './passes/health.js';
import { hasKsefAnchor, passKsef, passKw, passZnakSprawy } from './passes/kw-ksef-case.js';
import { passLogin } from './passes/login.js';
import { passIp, passMac, passTokens, passVin } from './passes/network.js';
import { passOcrDigits } from './passes/ocr.js';
import {
  passAccount,
  passCard,
  passIban,
  passNip,
  passPesel,
  passPhone,
  passRegon,
} from './passes/numeric.js';
import { passPersonInitialsAfterAnchor } from './passes/person-initials.js';
import {
  passPersonMaidenAfterMask,
  passPersonMixedCase,
  passPersonOcrMix,
  passPersonOcrPair,
  passPersonOcrTitle,
  passPersonParents,
  passPersonTsvSurnameCell,
} from './passes/person-caps-ocr.js';
import { passPersonGivenInParens, passPersonKinship } from './passes/person-kin.js';
import { passPersonPairs, passProtectFictional } from './passes/person-pairs.js';
import { passPersonPropagate } from './passes/person-propagate.js';
import { passPersonSpeaker } from './passes/person-speaker.js';
import {
  passPersonForeignTitle,
  passPersonPDotName,
  passPersonSignature,
  passPersonVocative,
} from './passes/person-vocative.js';
import {
  passPersonForeign,
  passPersonGivenInitial,
  passPersonLocalRole,
  passPersonNickname,
  passPersonVoteList,
  passPersonHomographAnchor,
  passPersonTitleAnchor,
  passPersonVietnamese,
  passPersonInitial,
  passPersonRoleComplement,
  passPersonSoloDict,
  passPersonSoloMorph,
  passPersonStrongTrigger,
  passPersonTrigger,
} from './passes/person-triggers.js';
import { passProtectJsonEscapes, passProtectUrls } from './passes/protect.js';
import { passSensitive } from './passes/sensitive.js';
import { passCivilRecord, passProfessionalNumber, passResidenceCard } from './passes/registers.js';
import { passDelimitedTable, passStructured } from './passes/structured.js';
import {
  HUMAN_LABEL,
  MASK,
  type PiiFinding,
  type PiiType,
  type RedactionResult,
  type RedactOptions,
} from './types.js';

/**
 * Maski, z którymi biegną przebiegi, i podmiana ich na własne z options.masks. Przebiegi zawsze
 * wstawiają maski domyślne, bo część reguł czyta je w tekście jako kotwice; własne maski podstawia
 * dopiero passApplyOwnMasks. Typy o wspólnej masce domyślnej (IBAN i NR-KONTA), którym podano różne
 * własne maski, dostają osobny znacznik przebiegu: domyślny z U+2060 przed „]". Żaden przebieg nie
 * czyta „[NR-KONTA]" jako kotwicy, więc znacznik niczego nie zmienia w wykrywaniu.
 */
function resolveMasks(custom: RedactOptions['masks']): {
  M: Record<PiiType, string>;
  own: Map<string, string> | null;
} {
  if (!custom) return { M: MASK, own: null };
  const M = { ...MASK };
  const own = new Map<string, string>();
  const final = new Map<string, string>();
  for (const t of Object.keys(MASK) as PiiType[]) {
    const want = custom[t] ?? MASK[t];
    let m = MASK[t];
    while (final.has(m) && final.get(m) !== want) m = `${m.slice(0, -1)}\u2060]`;
    final.set(m, want);
    M[t] = m;
    if (m !== want) own.set(m, want);
  }
  return { M, own: own.size > 0 ? own : null };
}

export function redactPII(input: string, options?: RedactOptions): RedactionResult {
  return redactWith(input, options, true);
}

/** Twarde i wąskie spacje (Word wstawia je po „w”, „z”, „ul.”) i znak powrotu karetki przed „\n”. */
const RE_ODD_SPACE = /[\u00A0\u2007\u202F]|\r(?=\n)/g;

/**
 * Wzorce przebiegów znają odstęp jako spację albo tabulator i koniec wiersza jako „\n”. Tekst z Worda
 * (twarda spacja po krótkich wyrazach) i plik z Windows (CRLF) dawałyby inny wynik niż ten sam tekst
 * ze zwykłymi znakami, więc redakcja biegnie na tekście znormalizowanym, a wynik dostaje z powrotem
 * oryginalne znaki poza maskami (dopasowanie wyniku do tekstu znormalizowanego odcinkami między maskami).
 */
function redactWith(
  input: string,
  options: RedactOptions | undefined,
  withProbe: boolean,
): RedactionResult {
  if (typeof input === 'string' && input && RE_ODD_SPACE.test(input)) {
    RE_ODD_SPACE.lastIndex = 0;
    // origAt[i] = indeks w oryginale znaku i tekstu znormalizowanego.
    const origAt: number[] = [];
    let norm = '';
    for (let k = 0; k < input.length; k++) {
      const c = input[k];
      origAt.push(k); // „\n” z CRLF wskazuje na „\r”, więc wraca w całości także tuż za maską
      if (c === '\r' && input[k + 1] === '\n') {
        norm += '\n';
        k++;
        continue;
      }
      norm += c === '\u00A0' || c === '\u2007' || c === '\u202F' ? ' ' : c;
    }
    origAt.push(input.length);
    // przywrócenie przed własnymi maskami: dopasowanie zna maski domyślne („[…]”)
    return redactNormalized(norm, options, withProbe, (out) =>
      restoreOddSpaces(out, norm, input, origAt),
    );
  }
  return redactNormalized(input, options, withProbe);
}

/** Oryginalny fragment dla znaków norm[a..b). „\n” z CRLF wraca jako „\r\n”, spacja jako twarda spacja. */
function origSlice(input: string, origAt: number[], a: number, b: number): string {
  return input.slice(origAt[a], origAt[b]);
}

/**
 * Wynik to tekst znormalizowany z odcinkami zastąpionymi maskami. Wspólne odcinki wracają z oryginału,
 * maski i znaki dodane przez przebiegi (cudzysłów wokół maski w JSON) zostają. Wynik ma zawsze te same
 * znaki co wynik na tekście znormalizowanym, różni się najwyżej rodzajem odstępu i końca wiersza: gdy
 * dopasowanie się zgubi, reszta zostaje ze zwykłymi spacjami.
 */
function restoreOddSpaces(out: string, norm: string, input: string, origAt: number[]): string {
  let i = 0;
  let j = 0;
  let res = '';
  while (j < out.length) {
    if (i < norm.length && out[j] === norm[i]) {
      // Najdłuższy wspólny odcinek od tego miejsca.
      let k = 0;
      while (j + k < out.length && i + k < norm.length && out[j + k] === norm[i + k]) k++;
      res += origSlice(input, origAt, i, i + k);
      i += k;
      j += k;
      continue;
    }
    const close = out[j] === '[' ? out.indexOf(']', j) : -1;
    if (close < 0) {
      // znak dodany przez przebieg, a nie maska
      res += out[j];
      j++;
      continue;
    }
    res += out.slice(j, close + 1);
    j = close + 1;
    if (j >= out.length) {
      i = norm.length;
      break;
    }
    // Następny odcinek wyniku (do kolejnej maski) musi wystąpić w tekście dalej.
    let end = out.indexOf('[', j);
    if (end < 0) end = out.length;
    const chunk = out.slice(j, Math.min(end, j + 40));
    if (!chunk) continue;
    // Znaki dopisane tuż za maską (cudzysłów JSON) nie występują w tekście: przepisz je i szukaj reszty.
    let s = 0;
    let at = norm.indexOf(chunk, i);
    while (at < 0 && s < 2 && s + 1 < chunk.length) {
      s++;
      at = norm.indexOf(chunk.slice(s), i);
    }
    if (at < 0) return res + out.slice(j);
    res += out.slice(j, j + s);
    j += s;
    i = at;
  }
  return res;
}

function redactNormalized(
  input: string,
  options: RedactOptions | undefined,
  withProbe: boolean,
  restore?: (out: string) => string,
): RedactionResult {
  if (!input || typeof input !== 'string') {
    return { redacted: input ?? '', found: [] };
  }

  const counts = new Map<PiiType, number>();
  const bump = (t: PiiType) => counts.set(t, (counts.get(t) ?? 0) + 1);

  // Filtr typów (brak = wszystkie) i ewentualne własne placeholdery.
  const enabled = options?.types ? new Set(options.types) : null;
  const on = (t: PiiType) => enabled === null || enabled.has(t);
  const { M, own } = resolveMasks(options?.masks);
  const hit = (t: PiiType): string => {
    bump(t);
    return M[t];
  };

  // Klucz nazwiska → etykieta tymczasowa; ostateczną numerację nadaje finalizePersons.
  const personLabels = options?.pseudonyms ? new Map<string, string>() : null;
  const maskedSurnames = new Set<string>();
  const personMask = (surnameToken: string): string => {
    const key = normalizeSurnameKey(surnameToken);
    maskedSurnames.add(key);
    if (!personLabels) return M.IMIE;
    let label = personLabels.get(key);
    if (!label) {
      label = indexToLetters(personLabels.size);
      personLabels.set(key, label);
    }
    return `[OSOBA-${label}]`;
  };

  const ctx: RedactCtx = {
    text: input,
    raw: input,
    ksefAnchor: hasKsefAnchor(input),
    on,
    bump,
    hit,
    M,
    personMask,
    pseudonyms: !!personLabels,
    maskedSurnames,
    protectedUrls: [],
    jsonEscapes: false,
    loginSeeds: new Set(),
    speakerNames: new Set(),
    institutionStreets: [],
  };
  // Sonda osób dla strażnika siedziby instytucji: te same typy, bez pseudonimów i własnych masek,
  // bez kolejnej sondy w środku. Wynik zapamiętany, bo kod, ulica i miejscowość pytają o te same wiersze.
  if (withProbe) {
    const memo = new Map<string, string>();
    const probeOptions: RedactOptions | undefined = options?.types
      ? { types: options.types }
      : undefined;
    ctx.personProbe = (s: string): string => {
      let r = memo.get(s);
      if (r === undefined) {
        r = redactWith(s, probeOptions, false).redacted;
        memo.set(s, r);
      }
      return r;
    };
  }

  // Kolejność ma znaczenie: przebiegi czytają placeholdery poprzednich, a pierwszy bump typu
  // ustala kolejność `found`.

  // Faza 0: ochrona URL-i (sentinel)
  passProtectJsonEscapes(ctx); // przed URL-ami: podmieniona ucieczka kończy adres
  passProtectUrls(ctx);

  // Faza 1: dane strukturalne o wysokiej precyzji (etykieta, wzorzec)
  passEmail(ctx);
  passTokens(ctx);
  passMac(ctx);
  passIp(ctx);
  passVin(ctx);
  passFormFields(ctx);
  passFlatPrintNames(ctx); // „Imię (imiona) ZENON Nazwisko GOŁĄB Data urodzenia …”: druk bez dwukropków
  passInlineFieldValues(ctx); // pole osoby w prozie i w środku wiersza („nazwisko rodowe matki: …”)
  passStructured(ctx);
  passDelimitedTable(ctx);
  passLogin(ctx);
  // KSeF przed znakiem sprawy i NIP: numer KSeF zawiera NIP i pasuje do wzorca znaku sprawy.
  passKsef(ctx);
  passKw(ctx); // przed znakiem sprawy: numer KW stoi po „Sygn.” albo „Znak:”
  passZnakSprawy(ctx);
  // Numery rejestrów zawodowych i urzędowych po znaku sprawy (sygnatura „akt I C 1040/2011” jest
  // już zamaskowana), a przed numerami: 7 cyfr PWZ nie może trafić do telefonu ani REGON-u.
  passProfessionalNumber(ctx);
  passResidenceCard(ctx);
  passCivilRecord(ctx);

  // Faza 2: identyfikatory numeryczne (suma kontrolna, etykieta, długość)
  passIban(ctx);
  passAccount(ctx);
  passPesel(ctx);
  passNip(ctx);
  passCard(ctx);
  passRegon(ctx);
  passPhone(ctx);
  passIdCard(ctx);
  passPassport(ctx);
  passKrs(ctx);
  passDriverLicense(ctx);
  passPlate(ctx);
  passPostal(ctx);
  // Numery z literą OCR zamiast cyfry („tel. 6O2 l18 437”, „8O-266 Gdańsk”) przez cień tekstu: po zwykłych
  // numerach, przed adresem. Kod pocztowy z OCR jest wtedy jeszcze w tekście, a strażnik siedziby
  // instytucji w powtórce widzi go w cieniu tak jak zapis cyframi.
  passOcrDigits(ctx);

  // Faza 3: data urodzenia, adres, miejscowość
  passBirthDate(ctx);
  passProtectInstitutionStreets(ctx); // ulica siedziby w całości poza zasięgiem wzorców adresu
  passForeignAddress(ctx); // „Kleppingstraße 21”, „14 Elm Road” przy osobie albo zamieszkaniu
  passAddress(ctx);
  passAddressAfterResidenceLabel(ctx);
  passRestoreInstitutionStreets(ctx);
  // Kod pod ulicą, która mimo to trafiła pod maskę adresu, też znika: jawny kod przy zakrytej ulicy
  // zmieniałby wynik drugiego przebiegu.
  passPostal(ctx);
  // Kod bez myślnika i miejscowość kotwiczą na już zamaskowanym [ADRES] i [KOD-POCZTOWY],
  // dlatego biegną po adresie.
  passPostalNoHyphen(ctx);
  passOcrDigits(ctx); // kod z OCR pod ulicą bez skrótu „ul.”, która trafiła pod [ADRES] („Rynek 5⏎3O-001 Kraków”)
  passCity(ctx);
  passProtectInstitutionVillages(ctx); // wieś siedziby z numerem, zanim przebiegi osób wezmą ją za nazwisko
  // Dane o zdrowiu przed osobami: eponim w nazwie choroby („choroba Leśniowskiego-Crohna”) znika
  // pod maską zdrowia, zanim reguły osobowe wezmą go za nazwisko. Numery i adresy są już zakryte.
  passHealth(ctx);
  // Dane szczególne poza zdrowiem (karalność, „Niebieska Karta”, ubezwłasnowolnienie, wyznanie) z tą samą
  // kotwicą osoby, po zdrowiu (maska zdrowia w zdaniu nie przeszkadza) i przed osobami: osoba z nazwy jest
  // jeszcze w tekście jako kotwica.
  passSensitive(ctx);

  // Faza 4: imię i nazwisko (heurystyka)
  passProtectFictional(ctx);
  // Imię i nazwisko wietnamskie po układzie sylab, zanim nazwisko ze słownika („Nguyen”) weźmie samo siebie.
  passPersonVietnamese(ctx);
  passPersonMixedCase(ctx); // przed wyzwalaczem „Pan/Pani”: inaczej wyzwalacz bierze imię, a nazwisko zostaje jawne
  passPersonRoleComplement(ctx);
  passPersonPairs(ctx);
  passPersonTrigger(ctx);
  passPersonStrongTrigger(ctx);
  // Zwrot do osoby i podpis po parach i wyzwalaczach: „Mr/Herr” + nazwisko, „p. Marek”, wołacz
  // („Panie Marku”, „Cześć Ewo,”, „Kasiu,”), imię pod „Pozdrawiam”. Przed nazwiskiem samodzielnym,
  // żeby „Mr Nowak” i podpis „Anna Nowak” trafiły do jednej maski.
  passPersonForeignTitle(ctx);
  passPersonPDotName(ctx);
  passPersonVocative(ctx);
  passPersonSignature(ctx);
  // Etykieta mówcy w czacie i transkrypcji („[08:12] Kasia:”, „Konsultant (Marek):”): imię bez nazwiska
  // na pozycji mówcy. Po parach („Kasia Nowak:” bierze para), przed nazwiskiem samodzielnym.
  passPersonSpeaker(ctx);
  passPersonSoloDict(ctx);
  passPersonInitial(ctx);
  passPersonHomographAnchor(ctx);
  passPersonTitleAnchor(ctx); // „dr Lipa”, „p. A. Grzybem”: tytuł jako kotwica nazwiska spoza słownika
  passPersonForeign(ctx);
  passPersonSoloMorph(ctx);
  passPersonOcrTitle(ctx); // przed parą: para wzięłaby „tytuł + imię” i osierociła nazwisko
  passPersonOcrPair(ctx);
  passPersonOcrMix(ctx);
  passPersonMaidenAfterMask(ctx);
  passPersonParents(ctx);
  passPersonKinship(ctx); // po rodzicach za maską: tamten przebieg zna skróty „s.” i „c.”
  passPersonGivenInParens(ctx); // „p. Kaczmarczyk (Dorota)”: imię w nawiasie za maską osoby
  // Imię albo „Pan/Pani” z inicjałem nazwiska („Kacpra W.”, „Pani K.”): po osobach, bo „Pani K.”
  // bierze maskę osoby zakrytej w piśmie.
  passPersonGivenInitial(ctx);
  passPersonTsvSurnameCell(ctx); // „MUC Weronika” w kolumnie z maskami osób
  passPersonNickname(ctx); // pseudonim w cudzysłowie albo po „ps.” za maską osoby
  passPersonLocalRole(ctx); // „Radny Kmieć poparł”, lista „za (11): …” z osobami
  passPersonInitialsAfterAnchor(ctx); // po osobach, przed finalizePersons: relabelPersons numeruje też te maski
  // Osoba potwierdzona pewną kotwicą (para, „Pan/Pani”, pole) zakryta też w innych wzmiankach: samo
  // nazwisko, samo imię i zdrobnienie, inicjały, login. Po wszystkich przebiegach osobowych, bo nasiona
  // czyta z ich masek; przed finalizePersons, który domyka imię przy masce i numeruje etykiety.
  passPersonPropagate(ctx);
  passPersonVoteList(ctx); // „za (11): [..], Dudek, [..]”: po rozlaniu widać, które pozycje to osoby
  // Adres osoby zakryty raz pewną kotwicą także w skróconych powtórzeniach (temat maila, rozdzielnik,
  // „przy Zamkowej”). Po osobach: imię i nazwisko przed adresem są już maską.
  passAddressPropagate(ctx);

  // Faza 5: domknięcia osób, stabilna numeracja, przywrócenie URL-i i ucieczek
  finalizePersons(ctx);
  passRestoreUrls(ctx);
  passRestoreJsonEscapes(ctx);
  passJsonRequote(ctx); // po ucieczkach: widzi tekst z przywróconymi ucieczkami
  if (restore) ctx.text = restore(ctx.text); // twarde spacje i CRLF z wejścia, przed własnymi maskami
  if (own) passApplyOwnMasks(ctx, own); // na samym końcu: kotwice i cytowanie widzą maski domyślne

  const found: PiiFinding[] = [...counts.entries()].map(([type, count]) => ({ type, count }));
  return { redacted: ctx.text, found };
}

/** Czy tekst zawiera jakiekolwiek PII (np. do ostrzeżeń UI). */
export function hasPII(text: string): boolean {
  return redactPII(text).found.length > 0;
}

/** Unikalne etykiety dla ludzi, w kolejności wykrycia (kilka typów może mieć tę samą). */
export function describeFindings(found: PiiFinding[]): string[] {
  return [...new Set(found.map((f) => HUMAN_LABEL[f.type]))];
}
