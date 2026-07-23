/**
 * Minimal declarations for `unzipper`.
 *
 * The package ships no types and `@types/unzipper` lags its API. Only the
 * three members this codebase uses are declared, which keeps the surface
 * honest — anything else fails to compile rather than silently becoming any.
 */
declare module 'unzipper' {
  import type { Readable } from 'node:stream';

  export interface File {
    path: string;
    type: 'File' | 'Directory';
    uncompressedSize: number;
    stream(password?: string): Readable;
    buffer(password?: string): Promise<Buffer>;
  }

  export interface CentralDirectory {
    files: File[];
  }

  export const Open: {
    file(path: string): Promise<CentralDirectory>;
    buffer(buffer: Buffer): Promise<CentralDirectory>;
  };

  const unzipper: { Open: typeof Open };
  export default unzipper;
}
