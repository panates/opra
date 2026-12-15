import fs from 'node:fs';
import os from 'node:os';
import typeIs from '@browsery/type-is';
import { BadRequestError, HttpMediaType, OpraHttpError } from '@opra/common';
import fsPromise from 'fs/promises';
import * as MP from 'multipasta/node';
import { AsyncEventEmitter } from 'node-events-async';
import type { StrictOmit } from 'ts-gems';
import { isNotNullish, ValidationError } from 'valgen';
import type { HttpRequest } from '../interfaces/http-request.interface.js';
import { LocalFile } from './local-file.js';

const noOp = () => undefined;

/**
 * multipasta reports a parse failure as a plain `{ _tag }` object, which would surface as a 500.
 * A reached limit is answered `413`; any other parse failure is the client's malformed body, `400`.
 */
function multipartError(error: any): any {
  if (!error || typeof error !== 'object' || typeof error._tag !== 'string')
    return error;
  if (error._tag === 'ReachedLimit') {
    return new OpraHttpError(
      {
        message: `Multipart request exceeds the ${error.limit} limit`,
        code: 'MULTIPART_LIMIT_REACHED',
        details: { limit: error.limit },
      },
      413,
    );
  }
  return new BadRequestError({
    message: `Invalid multipart request (${error._tag})`,
    code: 'INVALID_MULTIPART',
  });
}

/**
 * Whatever valgen rejects while a part is being read is the *request's*
 * fault: a part that does not validate, or a required one the client left
 * out. Thrown as the raw `ValidationError` it reached
 * `HttpAdapter.handleRequest()`, whose catch block assumes a
 * `ValidationError` arriving that far out can only have come from encoding
 * the response - so a malformed upload was answered
 * `500 RESPONSE_VALIDATION` and logged as a server error, for a request the
 * server had understood perfectly well. The reader knows which side of the
 * exchange it is validating, so it says so here, the same way the unknown-
 * field and content-type checks above already answer 400.
 */
function requestValidationError(error: ValidationError): BadRequestError {
  const issues = error.issues || [];
  return new BadRequestError(
    {
      // One issue is almost always the whole story ("Multi part field
      // \"file\" is required") and reads better than a generic headline
      // with the real message buried in `details`.
      message:
        issues.length === 1 && issues[0].message
          ? issues[0].message
          : 'Multipart request validation failed',
      code: 'REQUEST_VALIDATION',
      details: issues,
    },
    error,
  );
}

/**
 * Reads the parts of a multipart request body one by one.
 *
 * @remarks
 * Each part is either a field ({@link MultipartReader.Field}), whose value is kept in memory, or
 * a file ({@link MultipartReader.File}), which is written to a temporary file. The headers of
 * each part are available as `item.headers`. When the reader has the `.MultipartContent()`
 * declaration of the operation, each part is validated against it.
 *
 * In an operation handler, get the reader from `HttpContext.getMultipartReader()` rather than
 * constructing one.
 *
 * Events: `'item'` when a part arrives from the stream, before validation; `'field'` and
 * `'file'` inside `getNext()`, after the part is validated against the declaration (only when
 * there is one); `'error'` when the body is malformed, a limit is reached or a required field is
 * missing. Most code should call `getNext()` or `getAll()` instead of listening to events.
 *
 * @example
 * ```ts
 * reader.on('item', (item: MultipartReader.Item) => {
 *   console.log(item.kind, item.field, item.headers);
 * });
 * reader.resume(); // start reading the body in event mode
 * ```
 */
export class MultipartReader extends AsyncEventEmitter {
  protected _started = false;
  protected _streamClosed = false;
  protected _finished = false;
  protected _cancelled = false;
  protected _pendingWrites = 0;
  protected _stream: MP.MultipastaStream;
  protected _items: MultipartReader.Item[] = [];
  protected _stack: MultipartReader.Item[] = [];
  protected _error?: unknown;
  protected tempDirectory: string;
  /** The document scope used to decode the field values. */
  scope?: string;

  /**
   * Creates a new instance. Reading starts with the first `getNext()`, `getAll()` or `resume()`.
   *
   * @param request - The multipart request.
   * @param options - Reader options and limits.
   * @param mediaType - The `.MultipartContent()` declaration to validate the parts against.
   */
  constructor(
    protected request: HttpRequest,
    options?: MultipartReader.Options,
    protected mediaType?: HttpMediaType,
  ) {
    super();
    this.setMaxListeners(1000);
    this.tempDirectory = options?.tempDirectory || os.tmpdir();
    this.scope = options?.scope;

    const stream = MP.make({
      headers: request.headers as Record<string, string>,
      isFile: options?.isFile,
      maxParts: options?.maxParts,
      maxTotalSize: options?.maxTotalSize,
      maxPartSize: options?.maxPartSize,
      maxFieldSize: options?.maxFieldSize,
    });
    this._stream = stream;

    /* `on`, not `once`: a body that ends early makes multipasta report an
       error for the stream and again for the file part being read (#149).
       A second error with no listener would end the process. */
    stream.on('error', (e: any) => {
      if (this._error) return;
      this._cancelled = true;
      this._finished = true;
      e = multipartError(e);
      // Kept, so a getNext() or getAll() that was not waiting still rejects
      this._error = e;
      if (this.listenerCount('error') > 0) this.emit('error', e);
    });

    // Stream closed means the parser is done, but file writes may still be in
    // progress. _finished is set only when stream closes AND all writes complete.
    stream.on('close', () => {
      this._streamClosed = true;
      this._checkFinished();
    });

    stream.on('field', (part: MP.Field) => {
      const headers = _flattenHeaders(part.info.headers);
      const item: MultipartReader.Field = {
        kind: 'field',
        field: part.info.name,
        value: MP.decodeField(part.info, part.value),
        mimeType: part.info.contentType,
        encoding: part.info.contentTypeParameters['charset'],
        headers,
      };
      this._items.push(item);
      this._stack.push(item);
      this.emit('item', item);
    });

    stream.on('file', (file: MP.FileStream) => {
      const saveTo = LocalFile.tempFilename(
        file.info.filename ?? file.info.name,
        this.tempDirectory,
      );
      const writeStream = fs.createWriteStream(saveTo);
      file.pipe(writeStream);

      // Build a "ready" promise that resolves when the write is fully flushed.
      // buffer() / text() await this so callers always read a complete file.
      // It rejects when the part or the write fails, so they do not wait forever.
      const ready = new Promise<void>((resolve, reject) => {
        writeStream.once('finish', resolve);
        const onError = (e: unknown) => {
          file.unpipe(writeStream);
          writeStream.destroy();
          reject(multipartError(e));
        };
        /* Without a listener here, an error of the part would be raised on
           the parser stream a second time */
        file.on('error', onError);
        writeStream.on('error', onError);
      });
      // Read only through buffer() / text(); not an unhandled rejection
      ready.catch(noOp);

      // Emit the item immediately (preserves part order) — the write may
      // still be in progress, but reading is deferred via ready.
      const headers = _flattenHeaders(file.info.headers);
      const item = new MultipartFile(file.info.name, saveTo, ready, {
        filename: file.info.filename ?? file.info.name,
        type: file.info.contentType,
        encoding: (file.info.contentTypeParameters['charset'] ??
          'utf-8') as BufferEncoding,
        autoDelete: true,
        headers,
      });
      this._items.push(item);
      this._stack.push(item);
      this.emit('item', item);

      this._pendingWrites++;
      ready
        .finally(() => {
          this._pendingWrites--;
          this._checkFinished();
        })
        .catch(noOp);
    });
  }

  protected _checkFinished() {
    if (this._streamClosed && this._pendingWrites === 0) {
      this._finished = true;
      this.emit('_finished');
    }
  }

  /**
   * All parts received so far. Grows as the body is read.
   */
  get items(): MultipartReader.Item[] {
    return this._items;
  }

  /**
   * Retrieves the next item (field or file) from the multipart stream.
   *
   * @remarks
   * Waits for the next part, then pauses the request until it is called again. A file part is
   * returned as soon as it starts; its `buffer()` and `text()` wait until it is fully written.
   * Use it for large uploads, to process each part before the rest of the body arrives.
   *
   * @returns A promise that resolves to the next item, or `undefined` when all parts are read.
   * @throws `BadRequestError` if a part has an unknown field name, fails validation, has a content
   *   type its field does not accept, or, after the last part, if a required field is missing.
   * @throws `OpraHttpError` `413` with code `MULTIPART_LIMIT_REACHED` when a limit is reached, and
   *   `BadRequestError` with code `INVALID_MULTIPART` when the body is malformed.
   *
   * @example
   * ```ts
   * let part: MultipartReader.Item | undefined;
   * while ((part = await reader.getNext())) {
   *   if (part.kind === 'file') {
   *     await processFile(part.storedPath);
   *     await part.delete(); // free disk space early
   *   } else {
   *     options[part.field] = part.value;
   *   }
   * }
   * ```
   */
  async getNext(): Promise<MultipartReader.Item | undefined> {
    if (this._error) throw this._error;
    let item = this._stack.shift();
    if (!item && !this._finished) {
      this.resume();
      item = await new Promise<any>((resolve, reject) => {
        let resolved = false;
        if (this._stack.length) return resolve(this._stack.shift());
        if (this._finished) return resolve(this._stack.shift());
        const onDone = () => {
          if (resolved) return;
          resolved = true;
          resolve(this._stack.shift());
        };
        // _finished fires only after stream closes AND all file writes complete
        this.once('_finished', onDone);
        this.once('item', () => {
          this.pause();
          this.removeListener('_finished', onDone);
          if (resolved) return;
          resolved = true;
          resolve(this._stack.shift());
        });
        this.once('error', e => reject(e));
      });
    }

    if (item && this.mediaType) {
      const field = this.mediaType.findMultipartField(item.field);
      if (!field)
        throw new BadRequestError(`Unknown multipart field (${item.field})`);
      if (item.kind === 'field') {
        const decode = field.generateCodec('decode', {
          scope: this.scope,
          ignoreReadonlyFields: true,
          projection: '*',
        });
        try {
          item!.value = decode(item!.value, {
            onFail: issue =>
              `Multipart field (${item.field}) validation failed: ` +
              issue.message,
          });
        } catch (e: any) {
          if (!(e instanceof ValidationError)) throw e;
          throw requestValidationError(e);
        }
        this.emit('field', item);
      } else if (item.kind === 'file') {
        if (field.contentType) {
          const arr = Array.isArray(field.contentType)
            ? field.contentType
            : [field.contentType];
          if (!(item.type && arr.find(ct => typeIs.is(item.type!, [ct])))) {
            throw new BadRequestError(
              `Multipart field (${item.field}) do not accept this content type`,
            );
          }
        }
        this.emit('file', item);
      }
    }

    /* if all items received we check for required items */
    if (
      this._finished &&
      this.mediaType &&
      this.mediaType.multipartFields?.length > 0
    ) {
      const fieldsLeft = new Set(this.mediaType.multipartFields);
      for (const x of this._items) {
        const field = this.mediaType.findMultipartField(x.field);
        if (field) fieldsLeft.delete(field);
      }
      let error: ValidationError | undefined;
      for (const field of fieldsLeft) {
        if (!field.required) continue;
        try {
          isNotNullish(null, {
            onFail: () =>
              `Multi part field "${String(field.fieldName)}" is required`,
          });
        } catch (e: any) {
          if (!error) {
            error = e;
          } else
            (error as ValidationError).issues.push(
              ...(e as ValidationError).issues,
            );
        }
      }
      if (error) {
        const e = requestValidationError(error);
        this.emit('error', e);
        throw e;
      }
    }
    return item;
  }

  /**
   * Retrieves all items from the multipart stream.
   *
   * @remarks
   * Waits until the whole body is read. The result also holds the parts already returned by
   * `getNext()`. Use it for small, bounded uploads or when every part is needed before
   * processing starts. Throws the same errors as `getNext()`.
   *
   * @returns A promise that resolves to all items.
   *
   * @example
   * ```ts
   * const parts = await reader.getAll();
   * for (const part of parts) {
   *   if (part.kind === 'file') await store(part.storedPath, part.filename);
   *   else console.log(part.field, part.value);
   * }
   * ```
   */
  async getAll(): Promise<MultipartReader.Item[]> {
    // The parts read so far, without those still queued: getNext() returns those below
    const items: MultipartReader.Item[] = this._items.filter(
      x => !this._stack.includes(x),
    );
    let item: MultipartReader.Item | undefined;
    while (!this._cancelled && (item = await this.getNext())) {
      items.push(item);
    }
    if (this._error) throw this._error;
    return items;
  }

  /**
   * Cancels reading: `getAll()` stops before the next part. When reading has started, the
   * request is resumed so the rest of the body is drained.
   */
  cancel() {
    this._cancelled = true;
    if (this._started) this.resume();
  }

  /**
   * Resumes reading the request body. The first call starts piping the request into the parser,
   * which is how event mode starts.
   */
  resume() {
    if (!this._started) {
      this._started = true;
      this.request.pipe(this._stream);
      // Drain the readable side of the Duplex so 'end' → 'close' can fire.
      this._stream.resume();
    }
    this.request.resume();
  }

  /**
   * Pauses reading the request body.
   */
  pause() {
    this.request.pause();
  }

  /**
   * Purges all temporary files created by the reader.
   *
   * @remarks
   * File parts are also deleted when garbage-collected (`autoDelete`) and when the context
   * finishes; call this to free disk space as soon as processing ends. Failed deletions are
   * ignored.
   *
   * @returns A promise that resolves to the settled result of each deletion.
   *
   * @example
   * ```ts
   * const parts = await reader.getAll();
   * try {
   *   await processAll(parts);
   * } finally {
   *   await reader.purge();
   * }
   * ```
   */
  async purge() {
    const promises: Promise<any>[] = [];
    this._items.forEach(item => {
      if (item.kind !== 'file') return;
      promises.push(fsPromise.unlink(item.storedPath).catch(() => {}));
    });
    return Promise.allSettled(promises);
  }
}

/**
 * A file part of a multipart request, stored in a temporary file. It is what
 * {@link MultipartReader.File} names; `text()` and `buffer()` wait until the file is fully
 * written, and reject when the part ends before its data does or the file cannot be written.
 */
export class MultipartFile extends LocalFile {
  /** Always `'file'`; tells a file part from a field part. */
  readonly kind = 'file';
  /** The name of the form field the file was sent in. */
  readonly field: string;
  /** The headers of the part. A header with several values has them joined with `, `. */
  readonly headers: Record<string, string>;
  private readonly _ready: Promise<void>;

  constructor(
    field: string,
    storedPath: string,
    ready: Promise<void>,
    options: LocalFile.Options & { headers?: Record<string, string> } = {
      autoDelete: true,
    },
  ) {
    super(storedPath, options);
    this.field = field;
    this.headers = options.headers ?? {};
    this._ready = ready;
  }

  async text(): Promise<string> {
    await this._ready;
    return super.text();
  }

  async buffer(): Promise<Buffer> {
    await this._ready;
    return super.buffer();
  }
}

/**
 * Types of {@link MultipartReader}.
 */
export namespace MultipartReader {
  /**
   * Options of a {@link MultipartReader}.
   *
   * @remarks
   * The limits, inherited from `multipasta`, are:
   *
   * - `maxParts`: the maximum number of parts. Unlimited by default.
   * - `maxTotalSize`: the maximum size of the whole body, in bytes. Unlimited by default.
   * - `maxPartSize`: the maximum size of one part, in bytes. Unlimited by default.
   * - `maxFieldSize`: the maximum size of one field value, in bytes. Defaults to 1 MiB.
   *
   * A reached limit fails the reader with `413` and code `MULTIPART_LIMIT_REACHED`.
   * `HttpContext.getMultipartReader()` takes the limits from the `.MultipartContent()`
   * declaration.
   */
  export interface Options extends StrictOmit<
    MP.NodeConfig,
    'headers' | 'isFile'
  > {
    /** The directory for the temporary files of file parts. Defaults to `os.tmpdir()`. */
    tempDirectory?: string;
    /** The document scope used to decode the field values. */
    scope?: string;
    /**
     * Decides whether a part is a file. By default, a part with a file name or with the
     * `application/octet-stream` content type is a file.
     */
    isFile?: (info: MP.PartInfo) => boolean;
  }

  /**
   * A field part of a multipart body.
   */
  export interface Field {
    /** Always `'field'`. */
    kind: 'field';
    /** The field name. */
    field: string;
    /** The field value; decoded against the declared field type once returned by `getNext()`. */
    value?: any;
    /** The content type of the part. */
    mimeType?: string;
    /** The `charset` of the part content type. */
    encoding?: string;
    /** The headers of the part. */
    headers?: Record<string, string>;
  }

  /**
   * A file part of a multipart body: a {@link LocalFile} written to the temporary directory.
   *
   * @remarks
   * Besides the `LocalFile` members it has `kind` (always `'file'`), `field` (the field name)
   * and `headers` (the headers of the part). `filename` is the file name the client sent, else
   * the field name; `encoding` is the `charset` of the part, else UTF-8. `buffer()` and `text()`
   * wait until the file is fully written. `autoDelete` is on.
   */
  export type File = MultipartFile;

  /**
   * A part of a multipart body: a field or a file.
   */
  export type Item = Field | File;
}

function _flattenHeaders(
  headers: Record<string, string | string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  return out;
}
