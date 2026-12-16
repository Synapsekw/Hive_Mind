// The sync key on this Mac: encrypted by the system (Electron safeStorage, backed by the
// Keychain) and kept in one private file. Nothing here logs or answers the key to the page.
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

export type Crypt = {
  available(): boolean;
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
};
const KEY = /^hsync_[0-9a-f]{64}$/;

export function keyStore(file: string, crypt: Crypt, pattern: RegExp = KEY) {
  return {
    read(): string | null {
      try {
        const key = crypt.decrypt(readFileSync(file));
        return pattern.test(key) ? key : null;
      } catch {
        return null;
      }
    },
    write(key: string): boolean {
      if (!pattern.test(key) || !crypt.available()) return false;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, crypt.encrypt(key), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
      return this.read() === key;
    },
    remove(): void {
      rmSync(file, { force: true });
    },
  };
}
