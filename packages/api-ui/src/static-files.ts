import type { ApiDocument } from '@opra/common';
import { buildClientCodegenBundle } from './client-codegen-bundle.js';
import { getDocsByKey } from './docs-by-key.js';
import type { ApiUiOptions } from './types.js';
import { resolveUiLanguage } from './ui-i18n.js';

/** A file of a static API reference site. */
export interface ApiUiStaticFile {
  /** Path of the file, relative to the directory the site is written to.
   *  Always written with `/`. */
  path: string;
  /** MIME type to serve the file with. */
  contentType: string;
  /** Content of the file. */
  contents: string | Uint8Array;
}

/**
 * Options of `ApiUiFactory.renderStatic`: the rendering options, without the
 * ones that only a server can act on or that are set for each file.
 */
export interface ApiUiStaticOptions extends Omit<
  ApiUiOptions,
  | 'lang'
  | 'uiLang'
  | 'docLanguages'
  | 'basePath'
  | 'studio'
  | 'studioParam'
  | 'authoring'
> {
  /** The languages to make a page in. Defaults to the languages the document
   *  has translations for. When the texts in the source are one of the
   *  languages, list it here as well. */
  languages?: string[];
}

/** `tr` for `tr-TR`. */
function baseOf(lang: string): string {
  return lang.toLowerCase().split('-')[0];
}

/** The language to look texts up in for `lang`. `undefined` stands for the
 *  texts written in the source: they are what the default language reads when
 *  the document has no translations for it. Without this, English on a
 *  document written in English and translated to Turkish would come out in
 *  Turkish, the only bundle there is. */
function textLanguage(
  document: ApiDocument,
  lang: string | undefined,
): string | undefined {
  const resolved = document.resolveLanguage(lang);
  if (!lang || !resolved) return resolved;
  if (baseOf(resolved) === baseOf(lang)) return resolved;
  return baseOf(document.defaultLanguage) === baseOf(lang)
    ? undefined
    : resolved;
}

function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** Makes the files of every page. `render` is `ApiUiFactory.render`, passed in
 *  because it is the factory that calls this. */
export async function renderStaticFiles(
  document: ApiDocument,
  options: ApiUiStaticOptions,
  render: (document: ApiDocument, options: ApiUiOptions) => string,
): Promise<ApiUiStaticFile[]> {
  const languages = options.languages?.length
    ? options.languages
    : Array.from(document.translations.keys()).sort();
  const scopes =
    options.scopes && options.scopes.length > 1 ? options.scopes : undefined;
  const docsByKey = getDocsByKey(document);
  const hasHttpApi = (doc: ApiDocument) => doc.api?.transport === 'http';
  const needsOpenApi = Array.from(docsByKey.values()).some(hasHttpApi);
  const openapi = needsOpenApi
    ? await requirePackages('"@opra/openapi"', () => import('@opra/openapi'))
    : undefined;
  const codegen = needsOpenApi
    ? await requirePackages('"esbuild" and "@opra/cli"', () =>
        buildClientCodegenBundle(),
      )
    : undefined;

  const files: ApiUiStaticFile[] = [];
  const multiLanguage = languages.length > 1;
  for (const language of languages.length ? languages : [undefined]) {
    for (const scope of scopes || [options.scope]) {
      const dir =
        (multiLanguage ? `${language}/` : '') + (scopes ? `${scope}/` : '');
      // Relative, so that the site works under any path.
      const root = '../'.repeat(dir.split('/').length - 1);
      const lang = textLanguage(document, language);
      files.push({
        path: `${dir}index.html`,
        contentType: 'text/html; charset=utf-8',
        contents: render(document, {
          ...options,
          scope,
          lang,
          uiLang: resolveUiLanguage(language ?? lang),
          languages: multiLanguage ? languages : undefined,
          docLanguages: multiLanguage
            ? languages.filter(l => isWrittenIn(document, l))
            : undefined,
          languageUrls: multiLanguage
            ? Object.fromEntries(
                languages.map(l => [
                  l,
                  options.languageUrls?.[l] ??
                    `${root}${l}/${scopes ? `${scope}/` : ''}`,
                ]),
              )
            : options.languageUrls,
          basePath: scopes ? '..' : undefined,
        }),
      });
      for (const [key, doc] of docsByKey) {
        const docLang = textLanguage(doc, language);
        files.push({
          path: `${dir}schema/${key}.json`,
          contentType: 'application/json',
          contents: toJson(doc.export({ scope, lang: docLang })),
        });
        if (openapi && hasHttpApi(doc)) {
          files.push({
            path: `${dir}openapi/${key}.json`,
            contentType: 'application/json',
            contents: toJson(
              openapi.OpenApiDocumentFactory.generate(doc, {
                scope,
                lang: docLang,
              }),
            ),
          });
        }
      }
      for (const [name, file] of codegen || []) {
        files.push({
          path: `${dir}codegen/${name}`,
          contentType: file.contentType,
          contents: file.contents,
        });
      }
    }
  }
  return files;
}

/** Whether the document has texts of its own in `lang`: translations, or the
 *  source when it is the default language. */
function isWrittenIn(document: ApiDocument, lang: string): boolean {
  const resolved = textLanguage(document, lang);
  return baseOf(resolved ?? document.defaultLanguage) === baseOf(lang);
}

async function requirePackages<T>(
  names: string,
  load: () => Promise<T>,
): Promise<T> {
  try {
    return await load();
  } catch (cause) {
    throw new Error(
      `ApiUiFactory.renderStatic() needs ${names} to make the export files`,
      { cause },
    );
  }
}
