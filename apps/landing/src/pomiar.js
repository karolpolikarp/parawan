// Pomiar strony: która podstrona jest otwarta, jak długo, jak daleko przewinięta i co kliknięto.
//
// Czego tu nie ma: plików cookie, zapisu na urządzeniu (localStorage, sessionStorage), tekstu z ekranu, wartości pól,
// parametrów adresu i adresu IP w zapisie. Numer odsłony jest losowy i żyje tylko w pamięci karty, więc druga
// podstrona to nowa, niepowiązana odsłona. Przeglądarka, która prosi o brak śledzenia (Global Privacy Control
// albo Do Not Track), nie wysyła niczego.
//
// Źródło pliku: repo statystyki, klient/pomiar.js. Strony mają jego kopię; poprawki robi się tam i kopiuje.
// Ustawienia w znaczniku <script>:
//   data-strona   znak strony z listy odbiornika (wymagane)
//   data-hosty    domeny, na których pomiar działa (wymagane; kopia lokalna i podglądy nic nie wysyłają)
//   data-sciezki  dozwolone podstrony: „+” człon zapisywany wprost, „*” człon zastąpiony gwiazdką, „/**” wszystko pod spodem
//   data-spa      „tak”: adres zmienia się bez przeładowania strony; „hash”: podstrony stoją za znakiem #
//   data-klik     „jawne”: nazwy przycisków i pól tylko z atrybutu data-pomiar (strony z treścią użytkowników)
//   data-zrodlo   „utm”: źródło tylko z utm_source, bo ?z= znaczy na tej stronie co innego
// Na elementach strony: data-pomiar="nazwa" nadaje nazwę klikniętemu miejscu, a data-pomiar-pomin wyłącza z pomiaru
// kliknięcia w tym elemencie i we wszystkim pod nim (np. pole, do którego ludzie wklejają własne dokumenty).
// Zgoda wycofana w trakcie: window.dispatchEvent(new Event("pomiar:stop")) kończy pomiar do przeładowania strony.
(function (okno) {
  "use strict";

  const ADRES = "https://pomiar.karolwilczynski.com/api/dane";
  /** Pierwsza paczka idzie szybko, bo wiele odsłon trwa kilka sekund; następne co pół minuty. */
  const PIERWSZA_MS = 4000;
  const NASTEPNE_MS = 30000;
  /** Po tylu milisekundach ciszy widoczna karta wysyła znak życia. */
  const PULS_MS = 120000;
  /** Kto nie ruszał strony dłużej, ten znaku życia nie wysyła (karta zostawiona na noc). */
  const BEZCZYNNY_MS = 600000;
  const NAJWIECEJ_W_PACZCE = 40;
  const NAJWIECEJ_W_ODSLONIE = 400;
  const PROGI = [25, 50, 75, 100];

  // ---- czyste funkcje (sprawdza je test w repo statystyki) ----

  /** Tylko małe litery, cyfry i kilka znaków: nic, co mogłoby być czyimś tekstem. */
  function czysc(v, wzor, dlugosc) {
    return String(v).toLowerCase().replace(wzor, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "").slice(0, dlugosc);
  }

  function bezUkosnika(s) {
    return s.length > 1 ? s.replace(/\/+$/, "") || "/" : s;
  }

  /** Adres podstrony w postaci do wysłania albo null, gdy żaden wzór go nie obejmuje. */
  function dopasujSciezke(adres, wzory) {
    const s = bezUkosnika(String(adres).split(/[?#]/)[0].toLowerCase()).split("/");
    for (let k = 0; k < wzory.length; k++) {
      const wzor = wzory[k];
      const zDalszymi = /\/\*\*$/.test(wzor);
      const w = bezUkosnika(zDalszymi ? wzor.slice(0, -3) : wzor).split("/");
      if (zDalszymi ? s.length < w.length : s.length !== w.length) continue;
      const pasuje = w.every(function (czlon, i) {
        return czlon === "*" ? s[i] !== "" : czlon === "+" ? /^[a-z0-9][a-z0-9._-]{0,79}$/.test(s[i]) : czlon === s[i];
      });
      if (pasuje) {
        return (w.map(function (czlon, i) { return czlon === "+" ? s[i] : czlon; }).join("/") || "/") + (!zDalszymi && wzor.length > 1 && /\/$/.test(wzor) ? "/" : "");
      }
    }
    return null;
  }

  /** Podstrona z całego adresu; przy `hash` stoi za znakiem #, a zwykła kotwica to dalej strona główna. */
  function podstrona(sciezka, hash, u) {
    return dopasujSciezke(u.spa === "hash" ? (/^#\//.test(hash) ? hash.slice(1) : "/") : sciezka, u.sciezki);
  }

  /** Znacznik z linku: ?z=linkedin albo zwykłe ?utm_source=linkedin. */
  function zrodlo(szukaj, tylkoUtm) {
    const m = (tylkoUtm ? /[?&]utm_source=([^&#]*)/ : /[?&](?:z|utm_source)=([^&#]*)/).exec(String(szukaj));
    let v = "";
    try {
      v = m ? decodeURIComponent(m[1]) : "";
    } catch (_e) {
      v = "";
    }
    return v.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24);
  }

  /** Domena strony, z której ktoś przyszedł; pusta przy przejściu między własnymi podstronami. */
  function odsylacz(ref, hosty) {
    const m = /^https?:\/\/([^/:?#]+)/i.exec(String(ref));
    const host = m ? m[1].toLowerCase() : "";
    return hosty.indexOf(host) >= 0 || !/^[a-z0-9.-]{1,60}$/.test(host) ? "" : host;
  }

  /** Rodzina przeglądarki i systemu, bez numerów wersji. `dotyk` odróżnia iPada od Maca. */
  function kto(ua, dotyk) {
    const przegladarki = [
      [/Messenger|FB_IAB\/MESSENGER|FBAN\/Messenger/i, "messenger"], [/Instagram/i, "instagram"], [/FBAN|FBAV|FB_IAB/i, "facebook"],
      [/LinkedInApp/i, "linkedin"], [/TikTok|musical_ly|BytedanceWebview/i, "tiktok"],
      [/SamsungBrowser/i, "samsung"], [/Edg(?:e|A|iOS)?\//, "edge"], [/OPR\/|Opera/i, "opera"], [/Firefox\/|FxiOS/i, "firefox"],
      [/Chrome\/|CriOS|Chromium/i, "chrome"], [/Safari\//i, "safari"],
    ];
    let p = "inna";
    for (let i = 0; i < przegladarki.length; i++) {
      if (przegladarki[i][0].test(ua)) {
        p = przegladarki[i][1];
        break;
      }
    }
    const s = /Android/i.test(ua) ? "android"
      : /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && dotyk) ? "ios"
      : /Windows/i.test(ua) ? "windows"
      : /Macintosh|Mac OS X/i.test(ua) ? "mac"
      : /Linux|CrOS|X11/i.test(ua) ? "linux" : "inny";
    return p + "/" + s;
  }

  /**
   * Dokąd prowadzi odnośnik: własna podstrona (tylko z listy dozwolonych), kotwica na tej samej stronie, cudza domena
   * (bez reszty adresu), poczta albo telefon. Własny adres spoza listy to samo słowo „inny-adres”.
   */
  function celOdnosnika(href, tutaj, u) {
    const h = String(href || "").trim();
    if (/^mailto:/i.test(h)) return "mailto";
    if (/^tel:/i.test(h)) return "tel";
    if (h === "" || h === "#") return "#";
    if (h.charAt(0) === "#" && !(u.spa === "hash" && h.charAt(1) === "/")) return (u.klik !== "jawne" && czysc(h, /[^a-z0-9#._-]+/g, 40)) || "#";
    let a;
    try {
      a = new URL(h, "https://" + u.hosty[0] + tutaj);
    } catch (_e) {
      return "inny-adres";
    }
    if (!/^https?:$/.test(a.protocol)) return "inny-adres";
    if (u.hosty.indexOf(a.hostname) < 0) return czysc(a.hostname, /[^a-z0-9.-]+/g, 60);
    return (podstrona(a.pathname, a.hash, u) || "inny-adres").slice(0, 60);
  }

  /** Czy element leży w części strony wyłączonej z pomiaru. */
  function pominiete(cel) {
    for (let e = cel; e && e.getAttribute; e = e.parentElement) if (e.getAttribute("data-pomiar-pomin") !== null) return true;
    return false;
  }

  /**
   * Nazwa klikniętego miejsca: rodzaj elementu, to, co wpisano w kodzie strony (adres odnośnika, id, klasa),
   * i sekcja. Nigdy tekst z ekranu ani wartość pola.
   */
  function nazwaMiejsca(cel, tutaj, u) {
    if (!cel || pominiete(cel)) return null;
    const jawne = u.klik === "jawne";
    let sekcja = "";
    let nazwa = "";
    for (let e = cel; e && e.tagName; e = e.parentElement) {
      const tag = e.tagName.toUpperCase();
      if (!nazwa) {
        const jawna = e.getAttribute("data-pomiar");
        if (jawna) nazwa = "b:" + czysc(jawna, /[^a-z0-9._-]+/g, 40);
        else if (tag === "A") nazwa = "a:" + celOdnosnika(e.getAttribute("href"), tutaj, u);
        else if (tag === "BUTTON" || tag === "SUMMARY" || e.getAttribute("role") === "button") {
          nazwa = "b:" + ((!jawne && czysc(e.id || e.getAttribute("aria-controls") || String(e.getAttribute("class") || "").split(/\s+/)[0] || tag, /[^a-z0-9._-]+/g, 40)) || "przycisk");
        } else if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
          nazwa = "pole:" + ((!jawne && czysc(e.getAttribute("name") || e.id || e.getAttribute("type") || tag, /[^a-z0-9._-]+/g, 40)) || "pole");
        } else if (tag === "LABEL" && e.getAttribute("for")) return null; // przeglądarka sama kliknie pole
      }
      if (!sekcja) {
        if (!jawne && (tag === "SECTION" || tag === "ARTICLE" || tag === "ASIDE" || tag === "DIALOG") && e.id) sekcja = czysc(e.id, /[^a-z0-9._-]+/g, 24);
        else if (tag === "NAV" || tag === "HEADER" || tag === "FOOTER") sekcja = tag.toLowerCase();
      }
    }
    return ((nazwa || "inne") + (sekcja ? "@" + sekcja : "")).slice(0, 90);
  }

  /** Progi przewinięcia, które właśnie zostały przekroczone. */
  function noweProgi(dol, wysokosc, najdalej) {
    const procent = wysokosc > 0 ? Math.min(100, Math.floor((100 * dol) / wysokosc + 0.5)) : 100;
    return PROGI.filter(function (p) { return p > najdalej && procent >= p; });
  }

  /**
   * Rodzaj błędu i miejsce w pliku, bez treści komunikatu. Nazwa tylko dla pliku .js: przy błędzie skryptu wpisanego
   * w HTML przeglądarka podaje adres strony, a jego końcówka bywa czyjąś nazwą.
   */
  function opisAwarii(nazwa, plik, wiersz, kolumna) {
    const rodzaj = String(nazwa || "").replace(/[^A-Za-z]/g, "").slice(0, 30) || "Error";
    const ostatni = String(plik || "").split(/[?#]/)[0].split("/").pop() || "";
    const liczba = function (n) { return Math.min(9999999, Math.max(0, n | 0)); };
    return rodzaj + "@" + (/\.m?js$/.test(ostatni) ? ostatni.replace(/[^\w.-]/g, "").slice(-60) : "") + ":" + liczba(wiersz) + ":" + liczba(kolumna);
  }

  const slowa = function (v) { return String(v || "").split(/\s+/).filter(Boolean); };
  /** Ustawienia ze znacznika; bez znaku strony, domeny albo listy podstron pomiar nie rusza. */
  function ustawienia(znacznik) {
    if (!znacznik) return null;
    const d = function (n) { return znacznik.getAttribute("data-" + n) || ""; };
    const u = { strona: d("strona"), hosty: slowa(d("hosty")), sciezki: slowa(d("sciezki")), spa: d("spa"), klik: d("klik"), zrodlo: d("zrodlo") };
    return u.strona && u.hosty.length > 0 && u.sciezki.length > 0 ? u : null;
  }

  if (okno.__POMIAR_TEST__) {
    okno.__POMIAR_TEST__ = { ADRES: ADRES, dopasujSciezke: dopasujSciezke, podstrona: podstrona, zrodlo: zrodlo, odsylacz: odsylacz, kto: kto, celOdnosnika: celOdnosnika, nazwaMiejsca: nazwaMiejsca, noweProgi: noweProgi, opisAwarii: opisAwarii, ustawienia: ustawienia };
    return;
  }

  // ---- strona ----

  const dok = okno.document;
  const nav = okno.navigator;
  if (!dok || !nav || okno.__pomiarDziala) return;
  const u = ustawienia(dok.currentScript || dok.querySelector("script[data-strona][data-sciezki]"));
  if (!u || u.hosty.indexOf(okno.location.hostname) < 0) return;
  if (nav.webdriver || nav.globalPrivacyControl === true || nav.doNotTrack === "1") return;
  if (/bot\b|crawl|spider|slurp|headless|lighthouse/i.test(nav.userAgent)) return;
  okno.__pomiarDziala = true;

  const teraz = function () { return Date.now(); };
  const gruby = okno.matchMedia && okno.matchMedia("(pointer: coarse)").matches;
  const urzadzenie = !gruby ? "komputer" : Math.min(okno.screen.width, okno.screen.height) < 600 ? "telefon" : "tablet";
  const zKeepalive = typeof okno.Request === "function" && "keepalive" in okno.Request.prototype;

  /** Bieżąca odsłona albo null, gdy otwarta podstrona nie jest na liście. */
  let o = null;
  let stop = false;
  let zegar = null;
  let ruch = teraz();
  let awarii = 0;
  let gdzie = "";

  const sek = function () { return Math.max(0, Math.round((teraz() - o.start) / 1000)); };
  const miejsce = function () { return podstrona(okno.location.pathname, okno.location.hash, u); };

  function oproznij() {
    if (zegar !== null) okno.clearTimeout(zegar);
    zegar = null;
    if (stop || !o || (o.wyslano && o.kolejka.length === 0)) return;
    const tresc = JSON.stringify({ w: o.numer, j: o.jezyk, u: urzadzenie, z: o.zrodlo, o: o.odsylacz, p: 0, s: u.strona, sc: o.sciezka, e: o.kolejka, t: sek() });
    o.kolejka = [];
    o.wyslano = true;
    o.ostatnio = teraz();
    try {
      // tekst bez własnych nagłówków to „proste” żądanie: przeglądarka nie pyta serwera o zgodę przed wysyłką.
      // Tryb cors podaje odbiornikowi domenę strony także wtedy, gdy strona ma Referrer-Policy: no-referrer.
      if (!zKeepalive && dok.hidden && nav.sendBeacon) nav.sendBeacon(ADRES, tresc);
      else okno.fetch(ADRES, { method: "POST", body: tresc, keepalive: true, mode: "cors", credentials: "omit", cache: "no-store" }).catch(function () {});
    } catch (_e) {
      // pomiar nie może przeszkodzić stronie
    }
  }

  function zaplanuj() {
    if (zegar === null) zegar = okno.setTimeout(oproznij, o.wyslano ? NASTEPNE_MS : PIERWSZA_MS);
  }

  function zapisz(co, szczegol, ile) {
    if (stop || !o || o.nr >= NAJWIECEJ_W_ODSLONIE) return;
    o.kolejka.push([++o.nr, sek(), co, szczegol || "", ile === undefined ? null : ile]);
    if (o.kolejka.length >= NAJWIECEJ_W_PACZCE) oproznij();
    else zaplanuj();
  }

  /** Powtórzone kliknięcie w to samo miejsce podnosi liczbę zamiast dokładać wiersz. */
  function dolicz(co, szczegol) {
    if (!o) return;
    for (let i = 0; i < o.kolejka.length; i++) {
      if (o.kolejka[i][2] === co && o.kolejka[i][3] === szczegol) {
        o.kolejka[i][4] = Math.min(999, o.kolejka[i][4] + 1);
        return;
      }
    }
    zapisz(co, szczegol, 1);
  }

  function przewiniecie() {
    if (!o) return;
    const el = dok.documentElement;
    const progi = noweProgi((okno.scrollY || el.scrollTop || 0) + okno.innerHeight, Math.max(el.scrollHeight, dok.body ? dok.body.scrollHeight : 0), o.najdalej);
    for (let i = 0; i < progi.length; i++) {
      o.najdalej = progi[i];
      zapisz("przewinal", "", o.najdalej);
    }
  }

  function odslona(sciezka, pierwsza) {
    o = null;
    if (sciezka === null) return;
    const bajty = new Uint8Array(8);
    okno.crypto.getRandomValues(bajty);
    o = {
      numer: Array.prototype.map.call(bajty, function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join(""),
      sciezka: sciezka,
      jezyk: /^en/i.test(dok.documentElement.lang) ? "en" : "pl",
      // skąd ktoś przyszedł, mówi tylko pierwsza odsłona: następne to przejścia między własnymi podstronami
      zrodlo: pierwsza ? zrodlo(okno.location.search, u.zrodlo === "utm") : "",
      odsylacz: pierwsza ? odsylacz(dok.referrer, u.hosty) : "",
      start: pierwsza && okno.performance && okno.performance.timeOrigin ? okno.performance.timeOrigin : teraz(),
      kolejka: [], nr: 0, wyslano: false, ostatnio: teraz(), najdalej: 0,
    };
    zapisz("kto", kto(nav.userAgent, nav.maxTouchPoints > 1), Math.min(20000, Math.max(0, Math.round(okno.innerWidth))));
    okno.setTimeout(przewiniecie, 800);
  }

  /** Adres zmienił się bez przeładowania: stara odsłona się kończy, a nowa podstrona to nowa odsłona. */
  function sprawdzAdres() {
    const nowe = okno.location.pathname + (u.spa === "hash" ? okno.location.hash.split("?")[0] : "");
    if (stop || nowe === gdzie) return;
    gdzie = nowe;
    const sciezka = miejsce();
    // inny czyjś profil ma ten sam wzór, a dalej jest nową podstroną; w trybie hash liczy się tylko zmiana widoku
    if (u.spa === "hash" && o && sciezka === o.sciezka) return;
    zapisz("schowana", "");
    oproznij();
    odslona(sciezka, false);
  }

  gdzie = okno.location.pathname + (u.spa === "hash" ? okno.location.hash.split("?")[0] : "");
  odslona(miejsce(), true);

  dok.addEventListener("click", function (z) {
    ruch = teraz();
    if (!o) return;
    const nazwa = nazwaMiejsca(z.target, okno.location.pathname, u);
    if (nazwa) dolicz("klik", nazwa);
    // odnośnik zaraz zabierze kartę gdzie indziej: kliknięcie musi wyjść, zanim strona zniknie
    if (nazwa && nazwa.indexOf("a:") === 0) oproznij();
  }, true);
  dok.addEventListener("keydown", function () { ruch = teraz(); }, true);
  let czekaPrzewiniecie = false;
  okno.addEventListener("scroll", function () {
    ruch = teraz();
    if (czekaPrzewiniecie) return;
    czekaPrzewiniecie = true;
    okno.setTimeout(function () {
      czekaPrzewiniecie = false;
      przewiniecie();
    }, 250);
  }, { passive: true });
  dok.addEventListener("visibilitychange", function () {
    zapisz(dok.hidden ? "schowana" : "wraca", "");
    oproznij();
  });
  okno.addEventListener("pagehide", oproznij);
  okno.addEventListener("error", function (z) {
    if (awarii++ >= 5) return;
    zapisz("awaria", opisAwarii(z.error && z.error.name, z.filename, z.lineno, z.colno));
  });
  okno.addEventListener("pomiar:stop", function () {
    stop = true;
    o = null;
    if (zegar !== null) okno.clearTimeout(zegar);
  });
  if (u.spa) {
    okno.addEventListener("popstate", sprawdzAdres);
    okno.addEventListener("hashchange", sprawdzAdres);
    okno.setInterval(function () { if (!dok.hidden) sprawdzAdres(); }, 500);
  }
  okno.setInterval(function () {
    if (!o || dok.hidden || teraz() - ruch > BEZCZYNNY_MS || teraz() - o.ostatnio < PULS_MS) return;
    zapisz("puls", "");
    oproznij();
  }, 30000);
})(globalThis);
