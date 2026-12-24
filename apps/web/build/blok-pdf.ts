// pdf.js jako nieaktywny blok tekstu w gotowym pliku. W głównym skrypcie jego ok. 1,3 MB przeglądarka
// przetwarzała przy każdym otwarciu, także gdy nikt nie wczytywał PDF-a. Tu src/silnik-pdf.ts
// buduje się osobno do jednego zwykłego skryptu, a wtyczka wstawia go na końcu <body> jako
// <script type="text/plain" id="silnik-pdf">. Przeglądarka takiego typu nie kompiluje. Przy pierwszym
// PDF-ie src/pdf.ts wstawia skrypt o tej samej treści, a CSP przepuszcza go po skrócie SHA-256
// (src/csp-skrot.ts liczy go z bloku).
//
// Moduł nie trafia do aplikacji: używa go tylko vite.config.ts (Node), więc może importować node:.
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import { wstawBlokPdf } from '../src/blok-pdf-html';

/** Fragment osobnego builda: tyle, ile potrzebuje wtyczka sklad. */
export type FragmentPdf = {
  type: 'chunk';
  fileName: string;
  code: string;
  map: { mappings: string; sources: string[]; sourceRoot?: string } | null;
  modules: Record<string, unknown>;
};

/** Wtyczka i jej fragment dla sklad.ts (moduły i bajty pdf.js liczą się jak w głównym skrypcie). */
export function blokPdf(target: string[]): { plugin: Plugin; fragment: () => FragmentPdf } {
  let fragment: FragmentPdf | undefined;
  const gotowy = (): FragmentPdf => {
    if (!fragment) throw new Error('parawan-blok-pdf: brak fragmentu pdf.js');
    return fragment;
  };
  const plugin: Plugin = {
    name: 'parawan-blok-pdf',
    apply: 'build',
    enforce: 'post',
    async buildStart() {
      const wynik = await build({
        configFile: false,
        root: fileURLToPath(new URL('..', import.meta.url)),
        logLevel: 'warn',
        // Skrypt klasyczny nie ma import.meta. W module w linii import.meta.url to adres dokumentu,
        // a import.meta.resolve czyta tylko pomocnik Vite do wczytywania fragmentów, tu nieużywany.
        define: { 'import.meta.url': 'document.baseURI', 'import.meta.resolve': 'undefined' },
        build: {
          write: false,
          target,
          sourcemap: 'hidden',
          modulePreload: false,
          rolldownOptions: {
            input: fileURLToPath(new URL('../src/silnik-pdf.ts', import.meta.url)),
            // strict: moduły pdf.js działały w trybie ścisłym, a skrypt klasyczny sam go nie włącza
            output: { format: 'iife', strict: true, entryFileNames: 'silnik-pdf.js' },
          },
        },
      });
      const wyniki = (Array.isArray(wynik) ? wynik : [wynik]) as { output: { type: string }[] }[];
      const kody = wyniki.flatMap((w) => w.output).filter((f) => f.type === 'chunk');
      if (kody.length !== 1)
        throw new Error(`parawan-blok-pdf: fragmentów jest ${kody.length}, ma być jeden`);
      fragment = kody[0] as FragmentPdf;
    },
    generateBundle: {
      order: 'post',
      handler(_opts, bundle) {
        const html = bundle['index.html'];
        if (html?.type !== 'asset') throw new Error('parawan-blok-pdf: w paczce brak index.html');
        const src =
          typeof html.source === 'string' ? html.source : new TextDecoder().decode(html.source);
        html.source = wstawBlokPdf(src, gotowy().code);
      },
    },
  };
  return { plugin, fragment: gotowy };
}
