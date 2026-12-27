import type { ApiDocument } from '@opra/common';

/**
 * The documents of a page, by the key its export files are named after:
 * `'root'` for the document itself, and the namespace of each reference.
 */
export function getDocsByKey(document: ApiDocument): Map<string, ApiDocument> {
  const out = new Map<string, ApiDocument>([['root', document]]);
  // `entries()` yields the case-normalized keys of the map; the page asks for
  // the namespace as it was registered, which is what `keys()` yields.
  const documents = Array.from(document.references.values());
  Array.from(document.references.keys()).forEach((ns, i) => {
    if (ns === 'opra') return; // the framework's own builtin reference
    out.set(ns, documents[i]);
  });
  return out;
}
