import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { expect } from 'expect';

const APP_JS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../assets/app.js',
);

/** Pulls the TOML helpers out of the browser bundle, which runs as an IIFE
 *  and exports nothing. */
function loadTomlHelpers(): { toToml: (v: any) => string } {
  const source = fs.readFileSync(APP_JS, 'utf-8');
  const start = source.indexOf('  function tomlKey(');
  const end = source.indexOf('\n  }\n', source.indexOf('  function toToml('));
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const context: any = {};
  vm.runInNewContext(
    source.slice(start, end + 4) + '\nthis.toToml = toToml;',
    context,
  );
  return context;
}

describe('api-ui:app.js TOML example', () => {
  const { toToml } = loadTomlHelpers();

  it('Should leave a bare key as it is', () => {
    expect(toToml({ name_1: 'x' })).toStrictEqual('name_1 = "x"');
  });

  it('Should escape backslashes and quotes in a quoted key', () => {
    expect(toToml({ 'a\\"b': 1 })).toStrictEqual('"a\\\\\\"b" = 1');
    expect(toToml({ x: { 'c:\\d': true } })).toStrictEqual(
      'x = { "c:\\\\d" = true }',
    );
  });
});
