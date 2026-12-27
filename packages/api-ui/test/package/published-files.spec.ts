import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'expect';

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/* The published package is the content of `build/`, where the modules sit
 * beside the directories `postbuild` copies. In the repository those are one
 * level up, so a file missing from the package goes unnoticed here. */
describe('api-ui:published files', () => {
  let root: string;
  let build: string;

  before(() => {
    root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'opra-api-ui-')),
    );
    build = path.join(root, 'build');
    for (const name of ['package.json', 'assets', 'codegen-bundle']) {
      fs.cpSync(path.join(packageRoot, name), path.join(root, name), {
        recursive: true,
      });
    }
    fs.mkdirSync(build);
    fs.copyFileSync(
      path.join(packageRoot, 'src/read-asset.ts'),
      path.join(build, 'read-asset.ts'),
    );
    const { scripts } = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    );
    execSync(scripts.postbuild, { cwd: root });
  });

  after(() => fs.rmSync(root, { recursive: true, force: true }));

  it('Should hold the assets and the client generator beside the modules', async () => {
    const { packageDir } = await import(
      pathToFileURL(path.join(build, 'read-asset.ts')).href
    );
    for (const name of ['assets', 'codegen-bundle']) {
      expect(packageDir(name)).toStrictEqual(path.join(build, name));
    }
    for (const file of [
      'browser-entry.ts',
      'node-shims/fs.ts',
      'node-shims/process-inject.ts',
      'node-shims/stream.ts',
    ]) {
      expect(fs.existsSync(path.join(build, 'codegen-bundle', file))).toBe(
        true,
      );
    }
    // It extends a file of the repository, which is not in the package.
    expect(
      fs.existsSync(path.join(build, 'codegen-bundle/tsconfig.json')),
    ).toBe(false);
  });
});
