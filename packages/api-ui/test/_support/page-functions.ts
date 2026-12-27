import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { expect } from 'expect';

/** The browser bundle, as text. */
export const SOURCE = fs.readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../assets/app.js',
  ),
  'utf-8',
);

/** Pulls functions out of the browser bundle, which runs as an IIFE and
 *  exports nothing. */
export function loadPageFunctions(names: string[], globals: any = {}): any {
  const code = names.map(name => {
    const start = SOURCE.indexOf(`  function ${name}(`);
    expect(start).toBeGreaterThan(0);
    return SOURCE.slice(start, SOURCE.indexOf('\n  }\n', start) + 4);
  });
  const context: any = { URL, ...globals };
  vm.runInNewContext(
    code.join('\n') + names.map(n => `\nthis.${n} = ${n};`).join(''),
    context,
  );
  return context;
}
