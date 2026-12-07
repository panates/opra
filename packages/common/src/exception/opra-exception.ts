import { omitUndefined } from '@jsopen/objects';
import { i18n } from '../i18n/index.js';
import type { ErrorIssue } from './error-issue.js';
import { IssueSeverity } from './issue-severity.enum.js';

/**
 * Base class of all OPRA exceptions.
 *
 * @remarks
 * Throw it, or one of its subclasses, from an operation handler or an
 * interceptor. The adapters catch it and serialize it with `toJSON()` into the
 * error response. HTTP errors with a status code extend {@link OpraHttpError}.
 *
 * The constructor takes the issue in one of three forms: a message string, an
 * {@link ErrorIssue} object, or an `Error`. An `Error` also becomes the `cause`.
 *
 * @example
 * ```ts
 * throw new OpraException('Something went wrong');
 * throw new OpraException({ message: 'Invalid input', code: 'INVALID_INPUT' });
 * throw new OpraException('Upstream failed', causeError);
 * ```
 */
export class OpraException extends Error {
  /** The underlying error, if any. Its stack becomes the stack of this exception. */
  cause?: Error;

  /**
   * Severity of the issue.
   *
   * @defaultValue `'error'`
   */
  severity: IssueSeverity.Type = 'error';

  /** Identifier of the system or subsystem the issue comes from. */
  system?: string;

  /** Machine-readable error code. */
  code?: string;

  /** Additional details about the error, in any form. */
  details?: any;

  /**
   * Creates an exception.
   *
   * @param issue - A message string, an {@link ErrorIssue} object or an
   *   `Error`. A string becomes the message, and the class name becomes the
   *   code. An `Error` gives its message, its `code` (or its class name) and
   *   its `severity`, and becomes the cause. When no message is given, the
   *   class name is used.
   * @param cause - The underlying error. Ignored when `issue` is an `Error`.
   */
  constructor(issue: string | Partial<ErrorIssue> | Error, cause?: Error) {
    super('Unknown error');
    cause = cause || (issue instanceof Error ? issue : undefined);
    if (issue instanceof Error) cause = issue;
    // noinspection SuspiciousTypeOfGuard
    if (cause && cause instanceof Error) {
      this.cause = cause;
      if (cause.stack) this.stack = cause.stack;
    }
    if (typeof issue === 'string') this.initString(issue);
    else if (issue instanceof Error) this.initError(issue);
    else this.init(issue);
    this.message = this.message || this.constructor.name;
  }

  /**
   * Returns the message, translated with the default `i18n` instance.
   */
  toString(): string {
    return i18n.deep(this.message);
  }

  /**
   * Returns the exception as an {@link ErrorIssue} object with `message`,
   * `severity`, `system`, `code`, `details` and `stack`. Undefined values are
   * left out.
   */
  toJSON(): ErrorIssue {
    return omitUndefined<ErrorIssue>(
      {
        message: this.message,
        severity: this.severity,
        system: this.system,
        code: this.code,
        details: this.details,
        stack: this.stack,
      },
      true,
    );
  }

  /**
   * Sets `message`, `severity`, `system`, `code` and `details` from an issue
   * object. Subclasses override it to add their default message and code.
   *
   * @param issue - The issue to read the values from.
   */
  protected init(issue?: Partial<ErrorIssue>) {
    this.message = issue?.message || this.constructor.name;
    this.severity = issue?.severity || 'error';
    if (issue) {
      this.system = issue.system;
      this.code = issue.code;
      this.details = issue.details;
    }
  }

  /**
   * Initializes the exception from a message string. The class name becomes
   * the code.
   *
   * @param issue - The message.
   */
  protected initString(issue: string) {
    this.init({
      message: String(issue || '') || this.constructor.name,
      severity: 'error',
      code: this.constructor.name,
    });
  }

  /**
   * Initializes the exception from an `Error`: its message, its `severity` and
   * its `code` (or its class name).
   *
   * @param issue - The error to read the values from.
   */
  protected initError(issue: Error) {
    const env = process.env.NODE_ENV;
    this.init({
      message: issue.message,
      severity: (issue as any).severity || 'error',
      code: (issue as any).code || issue.constructor.name,
      stack:
        env === 'dev' || env === 'development' || env === 'test'
          ? issue.stack
          : undefined,
    });
  }
}
