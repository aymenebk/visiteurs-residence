// Export files on disk (data-model 006): named by job id, in their own folder, never beside the
// photos. Written to a temporary name and renamed, so a half-written file is never served.
import { createReadStream, createWriteStream, type ReadStream, type WriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";

export type ExportFormat = "csv" | "pdf";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ExportFileStore {
  constructor(readonly root: string) {}

  pathOf(id: string, format: ExportFormat): string {
    if (!UUID.test(id)) throw new Error(`Export id must be a UUID: ${id}`);
    return join(this.root, `${id}.${format}`);
  }

  /** Work file of a running job, for the writer or for Typst's output. */
  temporaryPathOf(id: string, format: ExportFormat): string {
    return `${this.pathOf(id, format)}.tmp`;
  }

  async prepare(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  async openTemporary(id: string, format: ExportFormat): Promise<WriteStream> {
    await this.prepare();
    return createWriteStream(this.temporaryPathOf(id, format));
  }

  /** Publishes the temporary file; returns its size in bytes. */
  async commit(id: string, format: ExportFormat): Promise<number> {
    const target = this.pathOf(id, format);
    await rename(this.temporaryPathOf(id, format), target);
    return (await stat(target)).size;
  }

  async open(id: string, format: ExportFormat): Promise<ReadStream | undefined> {
    const path = this.pathOf(id, format);
    try {
      await stat(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    return createReadStream(path);
  }

  /** The file and any work file; a file already gone is not an error. */
  async remove(id: string, format: ExportFormat): Promise<void> {
    await rm(this.temporaryPathOf(id, format), { force: true });
    await rm(this.pathOf(id, format), { force: true });
  }
}
