/**
 * Silnik pdf.js: jedyny moduł aplikacji, który importuje pdfjs-dist. W gotowym pliku stoi osobno,
 * jako nieaktywny blok tekstu (wtyczka build/blok-pdf.ts), a uruchamia go pdf.ts przy pierwszym
 * PDF-ie. W `vite dev` i w testach pdf.ts importuje ten moduł zwyczajnie.
 */
import {
  getDocument,
  InvalidPDFException,
  PasswordException,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

export const silnikPdf = { getDocument, InvalidPDFException, PasswordException };
export type SilnikPdf = typeof silnikPdf;

(globalThis as { parawanSilnikPdf?: SilnikPdf }).parawanSilnikPdf = silnikPdf;
