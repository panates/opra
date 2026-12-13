import type { ApiDocument, OpraSchema } from '@opra/common';

/**
 * Exports a document as one self-contained schema: each referenced document is written in place
 * of its `{ id, url, info }` pointer, the same shape `OpraHttpClient.fetchDocument()` builds from
 * a service, so `ApiDocumentFactory.createDocument()` can read it without a service.
 *
 * @remarks
 * Built-in documents are not written; every document has them. A document referenced from
 * several places is exported once and shared.
 *
 * @param document - The document.
 * @param options - Export options, applied to every document: `scope`, `lang`.
 * @returns The schema object.
 * @throws `Error` if the references are circular.
 */
export function exportSchema(
  document: ApiDocument,
  options?: ApiDocument.ExportOptions,
): OpraSchema.ApiDocument {
  const exported = new Map<string, OpraSchema.ApiDocument | null>();

  const exportDocument = (doc: ApiDocument): OpraSchema.ApiDocument => {
    const done = exported.get(doc.id);
    if (done) return done;
    if (done === null)
      throw new Error(`Circular document reference (${doc.id})`);
    exported.set(doc.id, null);
    const out: any = doc.export(options);
    /* export() leaves the built-in documents out of `references`, so only the listed ones are
     * written */
    if (out.references) {
      for (const ns of Object.keys(out.references)) {
        const ref = doc.references.get(ns);
        if (ref) out.references[ns] = exportDocument(ref);
      }
    }
    exported.set(doc.id, out);
    return out;
  };

  return exportDocument(document);
}
