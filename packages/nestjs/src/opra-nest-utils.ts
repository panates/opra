import type { Type } from '@nestjs/common';

const GUARDS_METADATA = '__guards__';
const INTERCEPTORS_METADATA = '__interceptors__';
const EXCEPTION_FILTERS_METADATA = '__exceptionFilters__';

/**
 * Utility class for Opra-NestJS integration.
 */
export class OpraNestUtils {
  /**
   * Copies Opra-related decorator metadata from source classes to a target class.
   * Also merges NestJS guards, interceptors, and exception filters.
   *
   * Only metadata keys that start with `'opra.'` are copied, and a key that
   * the target already has is not overwritten. The NestJS keys `__guards__`,
   * `__interceptors__` and `__exceptionFilters__` are merged: the source's
   * entries are added to the target's list, without duplicates.
   *
   * The RPC controller factory uses it to copy the metadata of an OPRA
   * controller class onto the NestJS controller class it generates.
   * `@opra/nestjs-http` uses it to copy the metadata of parent controllers
   * onto the class it generates for a child controller.
   *
   * @param target - The target class to receive the metadata.
   * @param source - The source classes to copy metadata from.
   *
   * @example
   * ```ts
   * import { OpraNestUtils } from '@opra/nestjs';
   *
   * OpraNestUtils.copyDecoratorMetadata(GeneratedController, OriginalController);
   * ```
   */
  static copyDecoratorMetadata(target: Type, ...source: Type[]) {
    for (const parent of source) {
      const metadataKeys = Reflect.getOwnMetadataKeys(parent);
      for (const key of metadataKeys) {
        if (
          typeof key === 'string' &&
          key.startsWith('opra.') &&
          !Reflect.hasOwnMetadata(key, target)
        ) {
          const metadata = Reflect.getMetadata(key, parent);
          Reflect.defineMetadata(key, metadata, target);
          continue;
        }
        if (
          key === GUARDS_METADATA ||
          key === INTERCEPTORS_METADATA ||
          key === EXCEPTION_FILTERS_METADATA
        ) {
          const m1 = Reflect.getMetadata(key, target) || [];
          const metadata = [...m1];
          const m2 = Reflect.getOwnMetadata(key, parent) || [];
          m2.forEach((t: any) => {
            if (!metadata.includes(t)) {
              metadata.push(t);
            }
          });
          Reflect.defineMetadata(key, metadata, target);
        }
      }
    }
  }
}
