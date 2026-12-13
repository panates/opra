/**
 * Builds a TSDoc comment. Text given to {@link TsDoc.text} is Markdown from the API document:
 * its lines are kept, and the characters TSDoc treats as syntax are escaped outside code spans
 * and code fences.
 */
export class TsDoc {
  protected _summary: string[] = [];
  protected _blocks: string[][] = [];

  /**
   * Adds Markdown text to the summary, as a paragraph of its own.
   *
   * @param s - The text. Nothing is added when it is empty.
   */
  text(s?: string): this {
    const lines = toLines(escapeTsDocText(s));
    if (!lines.length) return this;
    if (this._summary.length) this._summary.push('');
    this._summary.push(...lines);
    return this;
  }

  /**
   * Adds lines that are valid TSDoc already, to the summary.
   *
   * @param lines - The lines.
   */
  raw(...lines: string[]): this {
    if (!lines.length) return this;
    if (this._summary.length) this._summary.push('');
    this._summary.push(...lines);
    return this;
  }

  /**
   * Adds a block or modifier tag.
   *
   * @param tagName - The tag, such as `@param` or `@readonly`.
   * @param content - Content that is valid TSDoc already. The first line follows the tag.
   */
  tag(tagName: string, content?: string): this {
    const lines = toLines(content);
    this._blocks.push([
      tagName + (lines.length && lines[0] ? ' ' + lines[0] : ''),
      ...lines.slice(1),
    ]);
    return this;
  }

  /** Whether nothing was added. */
  get isEmpty(): boolean {
    return !this._summary.length && !this._blocks.length;
  }

  /**
   * Returns the comment, or an empty string when nothing was added.
   */
  toString(): string {
    if (this.isEmpty) return '';
    const lines = [...this._summary];
    for (const block of this._blocks) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      lines.push(...block);
    }
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return (
      '/**\n' + lines.map(l => (l ? ' * ' + l : ' *')).join('\n') + '\n */\n'
    );
  }
}

/**
 * Escapes Markdown text for a TSDoc comment. Characters TSDoc reads as syntax get a backslash
 * outside code spans and code fences, and a `*` followed by `/` is broken up so the text can not
 * close the comment.
 *
 * @param s - The text.
 */
export function escapeTsDocText(s?: string): string {
  if (!s) return '';
  const parts = String(s)
    .replace(/\r\n?/g, '\n')
    .split(/(```[\s\S]*?```|`[^`\n]*`)/);
  return parts
    .map((part, i) => (i % 2 ? part : part.replace(/[\\{}@<>]/g, '\\$&')))
    .join('')
    .replace(/\*\//g, '*\\/');
}

/**
 * Writes a value as a code span, for a value shown in a comment.
 *
 * @param value - The value.
 */
export function codeSpan(value: any): string {
  let s: string;
  if (typeof value === 'string') s = value;
  else if (value instanceof RegExp) s = String(value);
  else {
    try {
      s = JSON.stringify(value) ?? String(value);
    } catch {
      s = String(value);
    }
  }
  s = s.replace(/\r?\n/g, ' ').replace(/\*\//g, '* /');
  const ticks = s.includes('`') ? '``' : '`';
  const pad = ticks.length > 1 ? ' ' : '';
  return ticks + pad + s + pad + ticks;
}

/**
 * Joins a base URL and a path with one slash between them, keeping the `//` of a scheme.
 *
 * @param base - The base URL. When empty, the path is returned as it is.
 * @param urlPath - The path.
 */
export function joinUrl(base: string | undefined, urlPath: string): string {
  if (!base) return urlPath;
  return base.replace(/\/+$/, '') + '/' + urlPath.replace(/^\/+/, '');
}

function toLines(s?: string): string[] {
  if (!s) return [];
  const lines = s.split('\n').map(l => l.replace(/\s+$/, ''));
  // Drop blank lines at both ends, and collapse runs of blank lines
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.filter((l, i) => l || lines[i - 1]);
}
