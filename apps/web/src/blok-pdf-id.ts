/**
 * Id bloku <script type="text/plain"> z pdf.js w gotowym pliku (build/blok-pdf.ts). Przeglądarka go
 * nie wykonuje, ale pdf.ts wstawia przy pierwszym PDF-ie skrypt o tej samej treści, więc jego skrót
 * też stoi w CSP (csp-skrot.ts). Osobny moduł, bo csp-skrot.ts nie trafia do aplikacji.
 */
export const BLOK_PDF_ID = 'silnik-pdf';
