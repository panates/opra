import type { JsonType } from 'ts-gems';
import { IssueSeverity } from './issue-severity.enum.js';

/**
 * Describes an error. It is the serialized form of an {@link OpraException}
 * (see `OpraException.toJSON()`) and an accepted constructor argument of
 * {@link OpraException} and most of its subclasses. Other JSON properties are
 * allowed too.
 */
export interface ErrorIssue {
  /** Human-readable description of the issue. */
  message: string;

  /** Severity of the issue. */
  severity: IssueSeverity.Type;

  /** Identifier of the system or subsystem the issue comes from. */
  system?: string;

  /** Machine-readable code of the issue. */
  code?: string;

  /** Additional details about the error. */
  details?: any;

  /** Additional diagnostic information about the issue. */
  diagnostics?: string | string[];

  /**
   * Stack trace, for debugging. The HTTP adapter removes it from error
   * responses unless `NODE_ENV` is `dev` or `development`.
   */
  stack?: string;

  [index: string]: JsonType | undefined;
}
