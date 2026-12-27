import type { ApiDocument } from '@opra/common';

/**
 * The documents of a page, by the key its export files are named after:
 * `'root'` for the document itself, and the namespace of each reference. A
 * document only a reference refers to has no namespace here; its key is its
 * id, which is also what the exported schema of that reference points to it by.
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
  const ids = new Set(Array.from(out.values(), doc => doc.id));
  // `out` grows while it is walked, so this reaches every depth.
  for (const doc of out.values()) {
    for (const [ns, ref] of doc.references.entries()) {
      if (ns === 'opra' || ids.has(ref.id)) continue;
      ids.add(ref.id);
      out.set(ref.id, ref);
    }
  }
  return out;
}
