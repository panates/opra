import { ApiDocumentFactory, OpraSchema } from '@opra/common';
import { expect } from 'expect';
import { generateProjectFiles } from '../src/ts-generator/generators/generate-project-files.js';
import { TsDoc } from '../src/ts-generator/utils/tsdoc.js';

/* Descriptions come from the document being generated from, which may be a
 * remote server's schema, so the text handling must stay linear. */
describe('cli:text handling in linear time', () => {
  async function readme(description: string) {
    const doc = await ApiDocumentFactory.createDocument({
      spec: OpraSchema.SpecVersion,
      info: { title: 'Test', version: '1', description },
    });
    return generateProjectFiles(doc).find(f => f.filename === '/README.md')!
      .content;
  }

  it('Should trim trailing whitespace of a TSDoc line', () => {
    const doc = new TsDoc().text('first  \nsecond\t ');
    expect(doc.toString()).toContain('first\n');
    const t = Date.now();
    new TsDoc().text('a' + ' \t'.repeat(30000) + 'b');
    expect(Date.now() - t).toBeLessThan(200);
  });

  it('Should convert admonitions to blockquotes', async () => {
    expect(await readme(':::tip Good to know\nBody line\n:::')).toContain(
      '> **Good to know**\n>\n> Body line',
    );
    expect(await readme(':::note\nBody\n:::')).toContain('> **Note**');
    expect(
      await readme(
        'Intro\n:::info A\nOne\n:::\nMiddle\n:::warning\nTwo\n:::\nEnd',
      ),
    ).toContain(
      'Intro\n> **A**\n>\n> One\nMiddle\n> **Warning**\n>\n> Two\nEnd',
    );
    expect(await readme('Open :::tip\nno close')).toContain(
      'Open :::tip\nno close',
    );
  });

  it('Should scan an unclosed admonition in linear time', async () => {
    const t = Date.now();
    await readme(':::0' + '\t'.repeat(30000));
    await readme(':::a\nb'.repeat(20000));
    await readme(':::0' + '0'.repeat(30000));
    expect(Date.now() - t).toBeLessThan(200);
  });
});
