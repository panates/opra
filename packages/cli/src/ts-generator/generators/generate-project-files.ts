import {
  type ApiDocument,
  HttpApi,
  MQApi,
  type OpraSchema,
  WSApi,
} from '@opra/common';
import type { TsGenerator } from '../ts-generator.js';
import { getMQPlatformClient } from './generate-mq-api.js';

/**
 * Builds the client package's own top-level `README.md` (and, when the
 * document declares one, a `LICENSE` file) from `document.info` — plain
 * text/Markdown, so unlike every other generated file these are built
 * directly rather than through `TsFile` (whose `generate()` always adds
 * a TypeScript-specific header/import block that would make no sense
 * here).
 *
 * @param document - The root document being generated for (a reference's
 *   own `info`/`license` never applies to the client package as a whole).
 */
export function generateProjectFiles(
  document: ApiDocument,
): TsGenerator.GeneratedFile[] {
  const files: TsGenerator.GeneratedFile[] = [
    { filename: '/README.md', content: generateReadme(document) },
  ];
  const license = document.info?.license;
  if (license) {
    files.push({ filename: '/LICENSE', content: generateLicense(license) });
  }
  return files;
}

function generateReadme(document: ApiDocument): string {
  const info = document.info || {};
  const title = info.title || 'API';
  const lines: string[] = [`# ${title} - TypeScript Client`, ''];
  if (info.version) lines.push(`Version: ${info.version}`, '');
  lines.push(
    'This client was generated automatically by ' +
      '[`@opra/cli`](https://www.oprajs.com) from the ' +
      `"${title}" OPRA document. Do not edit these files by hand - ` +
      're-generate them instead whenever the API changes.',
    '',
  );
  if (info.description) {
    lines.push('## About', '', stripAdmonitions(info.description), '');
  }
  /* The client classes come from the package of the API's transport */
  const packages = ['@opra/client', '@opra/common', 'ts-gems'];
  if (document.api instanceof WSApi) packages.push('@opra/socketio-client');
  else if (document.api instanceof MQApi) {
    const platform = getMQPlatformClient(document.api);
    if (platform) packages.push(platform.packageName);
  } else if (document.api instanceof HttpApi) packages.push('rxjs');
  lines.push(
    '## Installation',
    '',
    'The generated code needs these packages:',
    '',
    '```bash',
    `npm install ${packages.join(' ')}`,
    '```',
    '',
  );
  lines.push(
    '## Structure',
    '',
    '- `index.ts` - the package entry point; re-exports everything below.',
    '- `api/` - controller classes, one per OPRA controller.',
    '- `models/` - generated data types.',
    '- `references/` - types and controllers from referenced documents, if any.',
  );
  if (info.license) {
    const { name, url } = info.license;
    lines.push('', '## License', '', url ? `[${name}](${url})` : name);
  }
  return lines.join('\n') + '\n';
}

/** Docusaurus-style admonition blocks (`:::tip ... :::`) render as a
 *  callout box in the api-ui reference page's own markdown renderer, but
 *  a plain `README.md` (GitHub, npm, an editor's preview) doesn't
 *  understand that syntax at all — the `:::` fences would just show up
 *  as literal text. Converted to a plain blockquote instead, which every
 *  Markdown renderer (including api-ui's) already understands. */
const ADMONITION_TYPE_RE = /\w+/y;

/* A scan rather than one regexp: `/:::(\w+)...\n([\s\S]*?)\n:::/g` searches
 * to the end of the text again for every opener that has no closing fence,
 * which is quadratic in a description full of them, and a title pattern that
 * can also match the type's characters backtracks over a long type. Each
 * search here starts where the last one stopped, and a missing line break or
 * closing fence ends the scan, since no later opener can have one either. */
function stripAdmonitions(text: string): string {
  let out = '';
  let pos = 0;
  let searchFrom = 0;
  while (true) {
    const open = text.indexOf(':::', searchFrom);
    if (open < 0) break;
    ADMONITION_TYPE_RE.lastIndex = open + 3;
    const typeMatch = ADMONITION_TYPE_RE.exec(text);
    if (!typeMatch) {
      searchFrom = open + 1;
      continue;
    }
    const lineEnd = text.indexOf('\n', ADMONITION_TYPE_RE.lastIndex);
    if (lineEnd < 0) break;
    const bodyStart = lineEnd + 1;
    const close = text.indexOf('\n:::', bodyStart);
    if (close < 0) break;
    const type = typeMatch[0];
    const title = text.slice(ADMONITION_TYPE_RE.lastIndex, lineEnd);
    const label = title.trim() || type.charAt(0).toUpperCase() + type.slice(1);
    const quotedBody = text
      .slice(bodyStart, close)
      .split('\n')
      .map(line => (line ? `> ${line}` : '>'))
      .join('\n');
    out += text.slice(pos, open) + `> **${label}**\n>\n${quotedBody}`;
    pos = searchFrom = close + 4;
  }
  return out + text.slice(pos);
}

function generateLicense(license: OpraSchema.LicenseInfo): string {
  if (license.content) return license.content;
  return (
    `This project is licensed under the ${license.name} license.\n` +
    (license.url ? `${license.url}\n` : '')
  );
}
