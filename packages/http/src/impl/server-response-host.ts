import { Blob } from 'node:buffer';
import http from 'node:http';
import { Writable } from 'node:stream';
import web from 'node:stream/web';
import { type HeaderInfo, HTTPParser } from '@browsery/http-parser';
import { isPlainObject } from '@jsopen/objects';
import { WriteStream as Capacitor } from 'fs-capacitor';
import { toReadable } from '../utils/to-readeble.js';

/**
 * Extended http.ServerResponse that buffers output into a capacitor.
 * Allows reading the full raw HTTP response (status line + headers + body)
 * via `capacitor.createReadStream()` after the response is finished.
 */
export interface ServerResponseHost extends http.ServerResponse {
  /**
   * The buffer that receives everything written to the response, as raw HTTP. Read it with
   * `capacitor.createReadStream()`.
   */
  readonly capacitor: Capacitor;
  /**
   * Set to `true` by {@link ServerResponseHost.from} when the raw input has ended.
   */
  complete?: boolean;
}

const CRLF = Buffer.from('\r\n');

/**
 * Creates `ServerResponseHost` responses, which are not bound to a network connection.
 */
export namespace ServerResponseHost {
  /**
   * The properties of a response created with {@link ServerResponseHost.create}.
   */
  export interface Initiator {
    /** The HTTP major version. Not applied by `create()`. */
    httpVersionMajor?: number;
    /** The HTTP minor version. Not applied by `create()`. */
    httpVersionMinor?: number;
    /**
     * The response headers, as an object, `Headers`, a `Map` or a raw `[name, value, ...]`
     * array.
     */
    headers?: Record<string, any> | Headers | Map<string, any> | string[];
    /** The trailing headers. Not applied by `create()`. */
    trailers?: Record<string, any> | Headers | Map<string, any> | string[];
    /** The status code. */
    statusCode?: number;
    /** The status message. */
    statusMessage?: string;
    /** Whether to use chunked transfer encoding. */
    chunkedEncoding?: boolean;
    /** Whether to send the `Date` header. */
    sendDate?: boolean;
    /** Whether to check that the body length matches `Content-Length`. */
    strictContentLength?: boolean;
    /** The parsed request URL. Not applied by `create()`. */
    parsedUrl?: URL;
  }

  /**
   * Creates a response for `req`, synchronously.
   *
   * @remarks
   * The status, the status message and the headers are taken from `init`. Whatever is written to
   * the response is buffered in `capacitor` as raw HTTP; call `res.end()` when done and read it
   * with `capacitor.createReadStream()`.
   *
   * @param req - The request the response answers.
   * @param init - The response properties.
   * @returns The response.
   *
   * @example
   * ```ts
   * const req = IncomingMessageHost.create({ url: '/api/Customers' });
   * const res = ServerResponseHost.create(req, { statusCode: 200 });
   * res.end('ok');
   * const raw = res.capacitor.createReadStream();
   * ```
   */
  export function create(
    req: http.IncomingMessage,
    init?: Initiator,
  ): ServerResponseHost {
    const res = createServerResponseBase(req);
    if (init?.statusCode) res.statusCode = init.statusCode;
    if (init?.statusMessage) res.statusMessage = init.statusMessage;
    if (init?.chunkedEncoding != null)
      res.chunkedEncoding = init.chunkedEncoding;
    if (init?.sendDate != null) res.sendDate = init.sendDate;
    if (init?.strictContentLength != null)
      res.strictContentLength = init.strictContentLength;
    if (init?.headers) {
      for (const [key, value] of iterateHeaders(init.headers)) {
        res.setHeader(key, value);
      }
    }
    return res;
  }

  /**
   * Creates a response from a plain object or from raw HTTP response bytes.
   *
   * @remarks
   * A plain object or `undefined` is passed to {@link ServerResponseHost.create}. Any other value
   * (a string, `Buffer`, stream, `Blob`, iterable or promise) is parsed as a raw HTTP response,
   * whose status, headers and body are written to the new response. The promise resolves as soon
   * as the headers are parsed, while the body keeps streaming in; set `options.waitForBody` to
   * resolve only when the input has ended.
   *
   * @param req - The request the response answers.
   * @param init - The response properties or the raw response.
   * @param options - `waitForBody`: resolve only when the input has ended.
   * @returns A promise that resolves to the response.
   *
   * @example
   * ```ts
   * const raw = 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok';
   * const res = await ServerResponseHost.from(req, raw, { waitForBody: true });
   * ```
   */
  export async function from(
    req: http.IncomingMessage,
    init?:
      | Initiator
      | string
      | NodeJS.ReadableStream
      | NodeJS.WritableStream
      | Blob
      | Iterable<any>
      | AsyncIterable<any>
      | ((source: AsyncIterable<any>) => AsyncIterable<any>)
      | ((source: AsyncIterable<any>) => Promise<void>)
      | Promise<any>
      | web.ReadableWritablePair
      | web.ReadableStream
      | web.WritableStream,
    options?: { waitForBody?: boolean },
  ): Promise<ServerResponseHost> {
    if (!init || isPlainObject(init))
      return create(req, init as Initiator | undefined);

    return new Promise<ServerResponseHost>((resolve, reject) => {
      const res = createServerResponseBase(req);
      const parser = new HTTPParser(HTTPParser.RESPONSE);

      parser[HTTPParser.kOnHeadersComplete] = (info: HeaderInfo) => {
        res.statusCode = info.statusCode ?? 200;
        res.statusMessage = info.statusMessage ?? '';
        const rawHeaders = info.headers;
        for (let i = 0; i < rawHeaders.length - 1; i += 2) {
          res.setHeader(rawHeaders[i], rawHeaders[i + 1]);
        }
        if (!options?.waitForBody) resolve(res);
      };

      parser[HTTPParser.kOnHeaders] = (trailers: string[]) => {
        res.addTrailers(
          trailers.reduce<Record<string, string>>((acc, v, i, arr) => {
            if (i % 2 === 0) acc[v] = arr[i + 1];
            return acc;
          }, {}),
        );
      };

      parser[HTTPParser.kOnBody] = (
        _chunk: Buffer | string,
        offset: number,
        length: number,
      ) => {
        const buf = Buffer.isBuffer(_chunk)
          ? _chunk
          : Buffer.from(String(_chunk));
        res.write(
          offset || length !== buf.length
            ? buf.subarray(offset, offset + length)
            : buf,
        );
      };

      parser[HTTPParser.kOnMessageComplete] = () => {
        res.end();
      };

      const readable = toReadable(init as any);
      readable.on('data', (chunk: Buffer | string) => {
        try {
          parser.execute(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        } catch (err) {
          reject(err);
          res.emit('error', err);
        }
      });
      readable.on('end', () => {
        try {
          // Feed a trailing CRLF pair before finishing — helps the parser
          // reach kOnMessageComplete when the source lacks the final CRLF
          // (common with multipart parts that strip the boundary newline).
          if (!res.complete) parser.execute(CRLF);
          parser.finish();
          if (!res.complete) {
            res.complete = true;
            res.emit('complete');
            resolve(res);
          }
        } catch (err) {
          reject(err);
          res.emit('error', err);
        }
      });
      readable.on('error', (err: Error) => {
        reject(err);
        res.emit('error', err);
      });
    });
  }
}

/**
 * Creates the base http.ServerResponse backed by a capacitor-draining fake socket.
 */
function createServerResponseBase(
  req: http.IncomingMessage,
): ServerResponseHost {
  const capacitor = new Capacitor();
  const fakeSocket = new Writable({
    write(chunk, encoding, callback) {
      capacitor.write(chunk, encoding, callback);
    },
    final(callback) {
      capacitor.end(callback);
    },
  }) as any;

  fakeSocket.remoteAddress = '::1';
  fakeSocket.remoteFamily = 'IPv6';
  fakeSocket.remotePort = 0;
  fakeSocket.encrypted = false;
  fakeSocket.readable = true;
  fakeSocket.writable = true;
  fakeSocket.allowHalfOpen = true;

  const res = new http.ServerResponse(req);
  res.assignSocket(fakeSocket);
  Object.defineProperty(res, 'capacitor', {
    value: capacitor,
    enumerable: false,
  });
  res.once('finish', () => {
    if (!capacitor.destroyed) capacitor.end();
  });

  return res as ServerResponseHost;
}

/**
 * Iterates header entries from any supported header format.
 */
function* iterateHeaders(
  headers: Record<string, any> | Headers | Map<string, any> | string[],
): Iterable<[string, any]> {
  if (Array.isArray(headers)) {
    for (let i = 0; i < headers.length - 1; i += 2)
      yield [headers[i], headers[i + 1]];
  } else if (headers instanceof Map || headers instanceof Headers) {
    yield* (headers as Map<string, any>).entries();
  } else {
    yield* Object.entries(headers);
  }
}
