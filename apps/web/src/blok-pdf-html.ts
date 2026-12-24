/**
 * Wstawianie bloku z pdf.js do gotowego HTML. Moduł nie trafia do aplikacji: używa go tylko wtyczka
 * build/blok-pdf.ts i test.
 */
import { BLOK_PDF_ID } from './blok-pdf-id';

/**
 * Treść skryptu bezpieczna między znacznikami <script>: „</script” zamknęłoby blok za wcześnie, a „<!--”
 * i „<script” przełączają parser HTML w inny stan. \x3C to ten sam znak w napisie, szablonie i wyrażeniu
 * regularnym. Gdzie indziej (np. `a<!--b`) byłby błędem składni, więc wynik sprawdza parser.
 */
export function bezZnacznikowSkryptu(code: string): string {
  const out = code.replace(/<(?=!--|\/?script)/gi, '\\x3C');
  try {
    // Tylko parsowanie: funkcji nikt nie wywołuje.
    new Function(out);
  } catch (e) {
    throw new Error('parawan-blok-pdf: kod po zamianie „<” na \\x3C się nie parsuje', { cause: e });
  }
  return out;
}

/** HTML z blokiem tuż przed ostatnim </body> (wcześniejsze mogą stać w treści głównego skryptu). */
export function wstawBlokPdf(html: string, code: string): string {
  const i = html.lastIndexOf('</body>');
  if (i === -1) throw new Error('parawan-blok-pdf: w pliku brak </body>');
  const blok = `<script type="text/plain" id="${BLOK_PDF_ID}">${bezZnacznikowSkryptu(code.trim())}</script>\n`;
  return html.slice(0, i) + blok + html.slice(i);
}
