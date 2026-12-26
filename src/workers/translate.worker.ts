/** Runs the Bergamot engine for one text; a file of its own because the page's CSP forbids WebAssembly and this has none. */

export interface TranslateRequest {
  lang: string;
  html: string;
  /** One vocabulary both languages share, or the English one and then the other. */
  files: { model: ArrayBuffer; lex: ArrayBuffer; vocabs: ArrayBuffer[] };
}

export type TranslateAnswer = { ok: true; html: string; loadMs: number; translateMs: number } | { ok: false; error: string };

interface Deletable {
  delete(): void;
}
interface Vector<T> extends Deletable {
  push_back(item: T): void;
}
interface Aligned {
  getByteArrayView(): Uint8Array;
}
interface Bergamot {
  AlignedMemory: new (size: number, alignment: number) => Aligned;
  AlignedMemoryList: new () => Vector<Aligned>;
  VectorString: new () => Vector<string>;
  VectorResponseOptions: new () => Vector<{ qualityScores: boolean; alignment: boolean; html: boolean }>;
  BlockingService: new (options: { cacheSize: number }) => {
    translate(model: object, texts: object, options: object): Deletable & { get(i: number): { getTranslatedText(): string } };
  };
  TranslationModel: new (from: string, to: string, config: string, model: Aligned, lex: Aligned, vocabs: object, quality: null) => object;
}

interface Scope {
  importScripts(url: string): void;
  loadBergamot(options: object): Bergamot;
  onmessage: ((e: MessageEvent<TranslateRequest>) => void) | null;
  postMessage(answer: TranslateAnswer): void;
}
const scope = self as unknown as Scope;

/** Firefox's own settings for these models; the engine reads them as YAML and wants the line breaks. */
const CONFIG = `
beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;

async function engine(): Promise<Bergamot> {
  scope.importScripts("/bergamot/bergamot-translator.js");
  const wasmBinary = await (await fetch("/bergamot/bergamot-translator.wasm")).arrayBuffer();
  return new Promise((resolve, reject) => {
    const loaded = scope.loadBergamot({
      print: () => {},
      onAbort: () => reject(new Error("the engine stopped")),
      // One turn later, so `loaded` is assigned when the runtime starts synchronously.
      onRuntimeInitialized: () => void Promise.resolve().then(() => resolve(loaded)),
      wasmBinary,
    });
  });
}

function aligned(b: Bergamot, bytes: ArrayBuffer, alignment: number): Aligned {
  const memory = new b.AlignedMemory(bytes.byteLength, alignment);
  memory.getByteArrayView().set(new Uint8Array(bytes));
  return memory;
}

async function translate({ lang, html, files }: TranslateRequest): Promise<TranslateAnswer> {
  const start = performance.now();
  const b = await engine();
  const vocabs = new b.AlignedMemoryList();
  files.vocabs.forEach((vocab) => vocabs.push_back(aligned(b, vocab, 64)));
  const model = new b.TranslationModel("en", lang, CONFIG, aligned(b, files.model, 256), aligned(b, files.lex, 64), vocabs, null);
  const service = new b.BlockingService({ cacheSize: 0 });
  const texts = new b.VectorString();
  const options = new b.VectorResponseOptions();
  texts.push_back(html);
  options.push_back({ qualityScores: false, alignment: true, html: true });
  const ready = performance.now();
  const answer = service.translate(model, texts, options).get(0).getTranslatedText();
  return { ok: true, html: answer, loadMs: ready - start, translateMs: performance.now() - ready };
}

const reply = scope.postMessage.bind(scope);

scope.onmessage = (e) => {
  translate(e.data).then(reply, (error: unknown) => reply({ ok: false, error: String(error) }));
};
