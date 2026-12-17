import { readFileSync } from 'node:fs';
import { expect } from 'expect';

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);

describe('mongodb:package.json', () => {
  it('Should accept every mongodb 7 driver from 7.8.0, the first without the SRV redirect flaw', () => {
    // A caret range here is raised by every "rman deps -u", which narrowed the
    // range users may install from ^7.0.0 to ^7.10.1 over a few releases.
    expect(manifest.peerDependencies.mongodb).toBe('>=7.8.0 <8');
  });
});
