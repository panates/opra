import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'expect';

const ASSETS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../assets',
);

describe('api-ui:studio editor', () => {
  it('Should turn off the markdown mode inline-HTML check', () => {
    /* The check in vendor/codemirror-markdown.js runs a regexp that
     * backtracks exponentially, and the xml mode it would hand off to is not
     * vendored, so the editor creates its mode without it. */
    const vendor = fs.readFileSync(
      path.join(ASSETS, 'vendor/codemirror-markdown.js'),
      'utf-8',
    );
    expect(vendor).toContain("if (modeCfg.xml && ch === '<'");
    const studio = fs.readFileSync(path.join(ASSETS, 'studio.js'), 'utf-8');
    const call = studio.slice(studio.indexOf('window.CodeMirror(editPane'));
    expect(call.slice(0, call.indexOf('});'))).toContain(
      "mode: { name: 'markdown', xml: false }",
    );
  });
});
