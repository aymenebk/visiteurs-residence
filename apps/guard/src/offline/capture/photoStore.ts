// Where the photo of a queued item lives while the phone is offline (research D-1, D-7): a JPEG in
// the app's document directory, never the cache directory (Android may clear it). The file is deleted
// only after the server answered 2xx or 202 for its item (sync engine, T017).
import { Directory, File, Paths } from "expo-file-system";

export interface PhotoStore {
  /** Copies the photo to durable storage under the item's idempotency key; returns its URI. */
  save(sourceUri: string, idempotencyKey: string): Promise<string>;
  /** Deletes a stored photo; a missing file is not an error. */
  remove(storedUri: string): Promise<void>;
}

const FOLDER = "offline-photos";

/** `PhotoStore` on expo-file-system. NOT yet verified on a phone: spike 005:T002 / sign-off T012. */
export function createFilePhotoStore(): PhotoStore {
  const folder = new Directory(Paths.document, FOLDER);
  return {
    async save(sourceUri, idempotencyKey) {
      if (!folder.exists) folder.create({ intermediates: true });
      const target = new File(folder, `${idempotencyKey}.jpg`);
      if (target.exists) target.delete();
      await new File(sourceUri).copy(target);
      return target.uri;
    },
    remove(storedUri) {
      const file = new File(storedUri);
      if (file.exists) file.delete();
      return Promise.resolve();
    },
  };
}
