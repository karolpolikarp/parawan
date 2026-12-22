# Fonty marki „Parawan" — atrybucja i licencja

Wspólny katalog aplikacji i strony produktu (Source Serif 4 używa tylko strona).
Pliki `*.woff2` w tym katalogu to **podzbiory (latin + latin-ext, z polskimi znakami)**
trzech rodzin fontów z **Google Fonts**, wbudowane lokalnie i wtapiane do jednego pliku
`index.html` jako `data:` (build jednoplikowy). Dzięki temu aplikacja działa z `file://`
bez internetu i bez żadnych zewnętrznych zależności.

Wszystkie trzy rodziny są udostępniane na **SIL Open Font License 1.1** (OFL), która pozwala na
osadzanie, redystrybucję i modyfikację (w tym subsetting) — pod warunkiem zachowania noty.

| Plik | Rodzina | Źródło |
|------|---------|--------|
| `archivo-latin.woff2`, `archivo-latinext.woff2` | **Archivo** (font zmienny, wagi 100–900) | Omnibus-Type — https://fonts.google.com/specimen/Archivo |
| `plexmono-*.woff2` (400/600/700) | **IBM Plex Mono** | IBM — https://fonts.google.com/specimen/IBM+Plex+Mono |
| `sourceserif4-latin.woff2`, `sourceserif4-latinext.woff2` (font zmienny, wagi 400–600), `sourceserif4-italic-*.woff2` (kursywa 400) | **Source Serif 4** | Adobe — https://fonts.google.com/specimen/Source+Serif+4 |

- Archivo © Omnibus-Type — licencja OFL 1.1.
- IBM Plex Mono © IBM Corp. — licencja OFL 1.1.
- Source Serif 4 © Adobe — licencja OFL 1.1.

Pełny tekst licencji: https://openfontlicense.org (SIL OFL 1.1). Nazwy „Archivo", „IBM Plex" i „Source Serif"
są nazwami zastrzeżonymi tych projektów — pliki tu zawarte to niezmienione glify w podzbiorze
Unicode, bez zmiany nazwy fontu.
