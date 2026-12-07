import type { HttpMultipartFieldType } from '../types.js';
import type { HttpMediaType } from './http-media-type.interface.js';

/**
 * A part of a multipart request body.
 */
export interface HttpMultipartField extends HttpMediaType {
  /**
   * The name of the part, or a RegExp that matches part names. A string that
   * starts with `/` is read as a RegExp.
   */
  fieldName: string | RegExp;
  /** `'file'` for an uploaded file, `'field'` for a form field. */
  fieldType: HttpMultipartFieldType;
  /** Indicates if the part is required. */
  required?: boolean;
}
