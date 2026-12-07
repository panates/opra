import fs from 'node:fs';
import fsAsync from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { uid } from 'uid';

// Exit-based cleanup: `process.finalization` is an experimental Node API that
// prints a runtime warning, so pending deletions are tracked and flushed
// synchronously on the 'exit' event instead.
const pendingDeletes = new Set<string>();
let exitHandlerRegistered = false;

function ensureExitHandler() {
  if (exitHandlerRegistered) return;
  exitHandlerRegistered = true;
  process.on('exit', () => {
    for (const storedPath of pendingDeletes) {
      try {
        fs.unlinkSync(storedPath);
      } catch {
        /* ignore */
      }
    }
  });
}

const registry = new FinalizationRegistry((storedPath: string) => {
  pendingDeletes.delete(storedPath);
  fs.unlink(storedPath, () => undefined);
});

/**
 * LocalFile represents a file stored on the local file system.
 * It provides utility methods for reading the file content and managing its lifecycle.
 */
export class LocalFile {
  private _autoDelete: boolean = false;
  /** The path of the file on disk. */
  readonly storedPath: string;
  /** The original file name, such as the name the client sent with an upload. */
  filename: string;
  /** The MIME type of the file content. */
  type?: string;
  /** The character encoding of the file content, used by `text()`. */
  encoding?: BufferEncoding;

  /**
   * Creates a new instance. The file itself is not created or read.
   *
   * @param storedPath - The path of the file on disk.
   * @param options - File options. `filename` defaults to the base name of `storedPath`, and
   *   `autoDelete` to `false`.
   *
   * @example
   * ```ts
   * const file = new LocalFile('/tmp/upload.bin', {
   *   filename: 'report.pdf',
   *   type: 'application/pdf',
   *   autoDelete: true,
   * });
   * ```
   */
  constructor(storedPath: string, options: LocalFile.Options = {}) {
    this.storedPath = storedPath;
    this.filename = options.filename ?? path.basename(storedPath);
    this.type = options.type;
    this.encoding = options.encoding;
    if (options?.autoDelete) this.autoDelete = true;
  }

  /**
   * Reads the file as text, decoded with `encoding`. An encoding that Node.js does not support,
   * or none, falls back to UTF-8.
   *
   * @returns A promise that resolves to the file content.
   */
  async text(): Promise<string> {
    // A part's charset can name an encoding Node does not know (e.g. iso-8859-9)
    const encoding =
      this.encoding && Buffer.isEncoding(this.encoding)
        ? this.encoding
        : 'utf-8';
    return fsAsync.readFile(this.storedPath, encoding);
  }

  /**
   * Reads the file into a `Buffer`.
   *
   * @returns A promise that resolves to the file content.
   */
  async buffer(): Promise<Buffer> {
    return fsAsync.readFile(this.storedPath);
  }

  /**
   * Deletes the local file and turns `autoDelete` off. Does nothing when the file does not exist.
   * A failure is logged to the console, not thrown, and leaves `autoDelete` as it is.
   *
   * @returns A promise that resolves when the file is deleted.
   */
  async delete(): Promise<void> {
    if (fs.existsSync(this.storedPath)) {
      try {
        await fsAsync.unlink(this.storedPath);
        this.autoDelete = false;
      } catch (error) {
        console.error(`Failed to delete file ${this.storedPath}: ${error}`);
      }
    }
  }

  /**
   * The size of the file in bytes, read from the file system on each access.
   */
  get size(): number {
    return fs.statSync(this.storedPath).size;
  }

  /**
   * Whether the file is deleted automatically.
   *
   * @remarks
   * When `true`, the file is deleted when this object is garbage-collected, and at the latest
   * when the process exits. Setting it to `false` cancels both, for example after moving the file
   * somewhere permanent.
   *
   * @defaultValue `false`
   *
   * @example
   * ```ts
   * await fs.rename(file.storedPath, '/data/uploads/report.pdf');
   * file.autoDelete = false;
   * ```
   */
  get autoDelete(): boolean {
    return this._autoDelete;
  }

  set autoDelete(value: boolean) {
    if (value === this._autoDelete) return;
    this._autoDelete = value;
    if (value) {
      registry.register(this, this.storedPath, this); // GC-based
      ensureExitHandler();
      pendingDeletes.add(this.storedPath); // exit-based
    } else {
      registry.unregister(this);
      pendingDeletes.delete(this.storedPath);
    }
  }

  /**
   * Returns a path for a new file in a temporary directory. The file is not created.
   *
   * @remarks
   * With `filename`, the path ends with that name, prefixed with a random string only when a file
   * with that name already exists. Without it, the name is `opra-` followed by a random string.
   *
   * @param filename - The file name to use.
   * @param tempDirectory - The directory. Defaults to `os.tmpdir()`.
   * @returns The file path.
   *
   * @example
   * ```ts
   * LocalFile.tempFilename('report.pdf');
   * // => '/tmp/report.pdf', or '/tmp/a3f9bx-report.pdf' if that exists
   *
   * LocalFile.tempFilename();
   * // => '/tmp/opra-k8n2p4qs7x1m'
   * ```
   */
  static tempFilename(filename?: string, tempDirectory?: string) {
    let filePath: string;
    let prefix = '';
    tempDirectory = tempDirectory || os.tmpdir();
    while (true) {
      filePath = path.posix.join(
        tempDirectory,
        filename ? prefix + filename : 'opra-' + uid(12),
      );
      if (!fs.existsSync(filePath)) return filePath;
      prefix = uid(6) + '-';
    }
  }
}

/**
 * Types of {@link LocalFile}.
 */
export namespace LocalFile {
  /**
   * Options of a {@link LocalFile}.
   */
  export interface Options {
    /** The original file name. Defaults to the base name of the stored path. */
    filename?: string;
    /**
     * Whether the file is deleted automatically. See `LocalFile.autoDelete`.
     *
     * @defaultValue `false`
     */
    autoDelete?: boolean;
    /** The MIME type of the file content. */
    type?: string;
    /** The character encoding of the file content, used by `text()`. */
    encoding?: BufferEncoding;
  }
}
