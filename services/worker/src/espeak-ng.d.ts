declare module "espeak-ng" {
  interface EspeakFileSystem {
    readFile(path: string): Uint8Array;
  }

  interface EspeakModule {
    FS: EspeakFileSystem;
  }

  interface EspeakOptions {
    arguments: string[];
  }

  export default function ESpeakNg(options: EspeakOptions): Promise<EspeakModule>;
}
