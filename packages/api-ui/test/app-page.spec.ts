import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { expect } from 'expect';

const SOURCE = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/app.js'),
  'utf-8',
);

/** Pulls functions out of the browser bundle, which runs as an IIFE and
 *  exports nothing. */
function load(names: string[], globals: any = {}): any {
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

describe('api-ui:app.js markdown', () => {
  const { mdToHtml } = load(
    ['mdEscape', 'mdInline', 'matchFence', 'readFence', 'mdToHtml'],
    { ADMONITION_RE: /^:::(note|tip|info|warning|danger)\s*(.*)$/i },
  );
  const md = (...lines: string[]) => mdToHtml(null, lines.join('\n'));

  it('Should render a fenced code block as it is written', () => {
    expect(
      md('Send:', '```json', '{', '  "a": "<b>"', '}', '', '# x', '```', 'End'),
    ).toStrictEqual(
      '<p>Send:</p><pre><code>{\n  &quot;a&quot;: &quot;&lt;b&gt;&quot;\n}' +
        '\n\n# x</code></pre><p>End</p>',
    );
  });

  it('Should close a block only with a matching fence', () => {
    expect(md('~~~~', '```', '~~~', '~~~~', 'End')).toStrictEqual(
      '<pre><code>```\n~~~</code></pre><p>End</p>',
    );
  });

  it('Should read an unclosed block to the end', () => {
    expect(md('```', 'a', 'b')).toStrictEqual('<pre><code>a\nb</code></pre>');
  });

  it('Should keep an indented block inside its list item', () => {
    expect(
      md('1. Run:', '   ```sh', '   a', '     b', '   ```', '2. Done'),
    ).toStrictEqual(
      '<ol><li>Run:<pre><code>a\n  b</code></pre></li><li>Done</li></ol>',
    );
  });

  it('Should not take inline code for a fence', () => {
    expect(md('```a``` b')).not.toContain('<pre>');
  });
});

describe('api-ui:app.js response descriptions', () => {
  it('Should render inline markdown and escape everything else', () => {
    const { mdSpan } = load(['mdEscape', 'mdInline', 'mdSpan'], {
      el: (tag: string, attrs: any) => ({ tag, ...attrs }),
      attachChipHovers: () => undefined,
    });
    const node = mdSpan(null, 'No `Note` <b>', 'response-desc');
    expect(node.tag).toStrictEqual('span');
    expect(node.html).toStrictEqual('No <code>Note</code> &lt;b&gt;');
  });

  it('Should use it for the response row and for the rail footer', () => {
    expect(SOURCE).not.toContain("{ class: 'response-desc' }, [r.description]");
    expect(SOURCE).not.toContain('railFooterDesc.textContent = r.description');
    expect(
      SOURCE.match(/mdSpan\(doc, r\.description, 'response-desc'\)/g),
    ).toHaveLength(2);
  });
});

describe('api-ui:app.js sections in the studio', () => {
  it('Should give every declared section an editable title and description', () => {
    const { renderSectionTexts } = load(['renderSectionTexts'], {
      el: (tag: string, attrs: any, children: any[] = []) => ({
        tag,
        ...attrs,
        children,
        appendChild(c: any) {
          children.push(c);
        },
      }),
      t: (key: string) => key,
      hrefFor: (docKey: string, route: string) => `${docKey}:${route}`,
      sectionsOf: () => [
        { section: { name: 'notes' }, entries: [{ route: 'ctl/A/list' }] },
      ],
      markEditable: (node: any, owner: any, field: string) => ({
        edit: [owner.name, field],
        text: node.children[0],
      }),
      emptySlot: (owner: any, field: string) => ({
        edit: [owner.name, field],
      }),
    });
    const main = { children: [] as any[], appendChild: (c: any) => c };
    main.appendChild = c => main.children.push(c);
    renderSectionTexts(main, 'root', {
      api: {
        sections: [{ name: 'notes', title: 'Notes' }, { name: 'unused' }],
      },
    });
    const [, notes, unused] = main.children[0].children;
    expect(notes.children[0].href).toStrictEqual('root:ctl/A/list');
    expect(notes.children[1].children[1]).toEqual({
      edit: ['notes', 'title'],
      text: 'Notes',
    });
    expect(notes.children[2].children[1]).toEqual({
      edit: ['notes', 'description'],
    });
    // No operation is in it, so there is nothing to link to.
    expect(unused.children[0].tag).toStrictEqual('span');
    expect(unused.children[1].children[1]).toEqual({
      edit: ['unused', 'title'],
    });
  });
});

describe('api-ui:app.js page addresses', () => {
  function helpers(href: string) {
    const url = new URL(href);
    return load(['languageUrl', 'exportBaseUrl', 'pageUrl'], {
      location: { origin: url.origin, pathname: url.pathname, hash: url.hash },
    });
  }

  it('Should resolve a relative address the same way however the page was opened', () => {
    for (const p of ['/docs/en/', '/docs/en', '/docs/en/index.html']) {
      const { pageUrl, exportBaseUrl } = helpers(`https://x.test${p}#/ctl/A`);
      expect(pageUrl('../tr/')).toStrictEqual('https://x.test/docs/tr/#/ctl/A');
      expect(exportBaseUrl()).toStrictEqual('/docs/en');
    }
  });

  it('Should accept an absolute path and a full address', () => {
    const { pageUrl } = helpers('https://x.test/en/#/model/B');
    expect(pageUrl('/tr/api/')).toStrictEqual(
      'https://x.test/tr/api/#/model/B',
    );
    expect(pageUrl('https://y.test/tr')).toStrictEqual(
      'https://y.test/tr#/model/B',
    );
  });

  it("Should find a language's address regardless of case", () => {
    const { languageUrl } = helpers('https://x.test/');
    const ui = { languageUrls: { 'zh-Hant': '/zh/' } };
    expect(languageUrl(ui, 'zh-hant')).toStrictEqual('/zh/');
    expect(languageUrl(ui, 'tr')).toBeUndefined();
    expect(languageUrl({}, 'tr')).toBeUndefined();
  });
});
