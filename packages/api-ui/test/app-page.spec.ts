import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'expect';
import {
  loadPageFunctions as load,
  SOURCE,
} from './_support/page-functions.js';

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

describe('api-ui:app.js service address of the client', () => {
  const guess = (servers?: any[], ui: any = {}) => {
    const globals: any = {
      window: {
        location: { origin: 'https://docs.example.com' },
        __OPRA_UI__: ui,
      },
      location: { origin: 'https://docs.example.com' },
      state: { docKey: 'root' },
      docs: { root: { api: { servers } } },
    };
    return load(['apiBaseUrl', 'guessServiceUrl'], globals).guessServiceUrl();
  };

  it('Should be the first server the document declares', () => {
    expect(guess([{ url: 'https://api.example.com/v1/' }])).toStrictEqual(
      'https://api.example.com/v1',
    );
  });

  it('Should be the address of the page when there is no server', () => {
    expect(guess()).toStrictEqual('https://docs.example.com');
  });

  it('Should include the path the API is served under', () => {
    expect(guess(undefined, { apiBasePath: '/api/v1' })).toStrictEqual(
      'https://docs.example.com/api/v1',
    );
    expect(guess([], { apiBasePath: '/' })).toStrictEqual(
      'https://docs.example.com',
    );
  });

  it('Should prefer a declared server over the path the API is served under', () => {
    expect(
      guess([{ url: 'https://api.example.com' }], { apiBasePath: '/api' }),
    ).toStrictEqual('https://api.example.com');
  });
});

describe('api-ui:narrow screens', () => {
  const styles = fs.readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '../assets/styles.css',
    ),
    'utf-8',
  );

  it('Should keep the narrow-screen rules after the rules they replace', () => {
    // A media query adds no specificity: of two rules for the same class,
    // the later one wins.
    const narrow = styles.indexOf('@media (max-width');
    expect(narrow).toBeGreaterThan(0);
    for (const rule of [
      '.header {',
      '.header-export-btn {',
      '.main {',
      '.page-row {',
      '.picker-menu {',
      '.rail-col {',
      '.search-popup {',
      '.sidebar {',
      '.toc,',
      '.toc-wrap {',
    ]) {
      const base = styles.indexOf(`\n${rule}`);
      expect(base).toBeGreaterThan(0);
      expect(base).toBeLessThan(narrow);
    }
  });

  function setup() {
    class Target {
      handlers: Record<string, (ev?: any) => void> = {};
      attrs: Record<string, string> = {};
      focused = false;
      addEventListener(name: string, fn: (ev?: any) => void) {
        this.handlers[name] = fn;
      }
      setAttribute(name: string, value: string) {
        this.attrs[name] = value;
      }
      focus() {
        this.focused = true;
      }
    }
    const classes = new Set<string>();
    const app = {
      classList: {
        toggle: (name: string, on: boolean) =>
          on ? classes.add(name) : classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
    };
    const [button, backdrop, navList, window, document] = Array.from(
      { length: 5 },
      () => new Target(),
    );
    const { initNavToggle } = load(['initNavToggle'], { window, document });
    initNavToggle(app, button, backdrop, navList);
    button.handlers.click();
    return {
      button,
      backdrop,
      navList,
      window,
      document,
      isOpen: () => classes.has('nav-open'),
    };
  }

  it('Should open and close the sidebar with its button', () => {
    const { button, isOpen } = setup();
    expect(isOpen()).toBe(true);
    expect(button.attrs['aria-expanded']).toStrictEqual('true');
    button.handlers.click();
    expect(isOpen()).toBe(false);
    expect(button.attrs['aria-expanded']).toStrictEqual('false');
  });

  it('Should close the sidebar once the reader picks a page or leaves it', () => {
    let s = setup();
    s.navList.handlers.click({ target: { closest: () => null } });
    expect(s.isOpen()).toBe(true);
    s.navList.handlers.click({ target: { closest: () => ({}) } });
    expect(s.isOpen()).toBe(false);
    s = setup();
    s.window.handlers.hashchange();
    expect(s.isOpen()).toBe(false);
    s = setup();
    s.backdrop.handlers.click();
    expect(s.isOpen()).toBe(false);
    s = setup();
    s.document.handlers.keydown({ key: 'Escape' });
    expect(s.isOpen()).toBe(false);
    expect(s.button.focused).toBe(true);
  });
});
