import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { loadDocument } from '../docs-extractor/load-document.js';
import { exportSchema } from '../ts-generator/utils/export-schema.js';

/**
 * Writes the schema of a module's document to a file, or prints it, for `oprimp generate` to read
 * without a running service.
 *
 * @remarks
 * The output is the same for the same document: two-space JSON with a final new line, so the file
 * can be kept in git and its changes reviewed.
 *
 * @param moduleRef - Module path, optionally with the export to use after a `#`.
 * @param outFile - File to write. Its directory is created. Printed to stdout when omitted.
 * @param options - `scope` and `lang` of the export.
 * @returns The JSON text written.
 */
export async function exportSchemaCommand(
  moduleRef: string,
  outFile?: string,
  options?: { scope?: string; lang?: string; cwd?: string },
): Promise<string> {
  const cwd = options?.cwd || process.cwd();
  const document = await loadDocument(
    path.isAbsolute(moduleRef) ? moduleRef : path.resolve(cwd, moduleRef),
    { anyCopy: true },
  );
  const schema = exportSchema(document, {
    scope: options?.scope,
    lang: options?.lang,
  });
  const text = JSON.stringify(schema, null, 2) + '\n';
  if (outFile) {
    const filename = path.resolve(cwd, outFile);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, text, 'utf-8');
  } else process.stdout.write(text);
  return text;
}
