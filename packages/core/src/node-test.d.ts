// Testy rdzenia czytają pliki z dysku i uruchamiają CLI jako osobny proces. Pełne @types/node byłoby
// nową zależnością, więc zadeklarowane są tylko używane funkcje (jak w apps/web/src/node-fs.d.ts).
// Sam rdzeń działa też w przeglądarce i z Node nie korzysta: importu pilnuje struktura.test.ts, a użycia
// process build, bo tsconfig.build.json ma jawną listę wejść i tego pliku nie widzi.
declare module 'node:fs' {
  export function existsSync(path: URL | string): boolean;
  export function mkdtempSync(prefix: string): string;
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
  export function readFileSync(path: URL | string): Uint8Array;
  export function readdirSync(path: URL | string): string[];
  export function rmSync(
    path: URL | string,
    options?: { recursive?: boolean; force?: boolean },
  ): void;
  export function statSync(path: URL | string): { isDirectory(): boolean };
  export function writeFileSync(path: URL | string, data: string | Uint8Array, encoding?: 'utf8'): void;
}

declare module 'node:os' {
  export function tmpdir(): string;
}

declare module 'node:path' {
  export function dirname(path: string): string;
  export function join(...paths: string[]): string;
  export function relative(from: string, to: string): string;
  export function resolve(...paths: string[]): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string;
}

declare module 'node:child_process' {
  interface TextOptions {
    cwd?: string;
    input?: string | Uint8Array;
    encoding: 'utf8';
    stdio?: Array<'pipe' | 'ignore' | 'inherit'>;
  }
  export function execFileSync(file: string, args: readonly string[], options: TextOptions): string;
  export function spawnSync(
    file: string,
    args: readonly string[],
    options: TextOptions,
  ): { status: number | null; stdout: string; stderr: string };
}

declare module 'node:worker_threads' {
  export class Worker {
    constructor(code: string, options: { eval: true; workerData: unknown });
    once(event: 'message' | 'exit', listener: (value: unknown) => void): this;
    once(event: 'error', listener: (error: Error) => void): this;
    terminate(): Promise<number>;
  }
}

declare const process: { readonly execPath: string };
