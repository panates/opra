import { omitUndefined } from '@jsopen/objects';
import type { StrictOmit } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import { DATATYPE_METADATA } from '../constants.js';
import type { ApiField } from '../data-type/api-field.js';
import type { ComplexType } from '../data-type/complex-type.js';

/**
 * The property decorator returned by `ApiField()`.
 */
export interface ApiFieldDecorator extends PropertyDecorator {
  /**
   * Overrides field options for the scopes that match `scopePattern`. In a
   * matching scope the field behaves as if declared with these options; the
   * first matching override wins. Calls can be chained to add overrides for
   * other scopes.
   *
   * @param scopePattern - A string or `RegExp`, or an array of them. A
   *   string matches a scope exactly; a `RegExp` is tested against it.
   * @param options - The options to apply. `type`, `isArray`,
   *   `isNestedEntity` and `scopePattern` can not be overridden.
   * @returns The same decorator, so that calls can be chained.
   *
   * @example
   * ```ts
   * @ComplexType()
   * class Customer {
   *   // Read-only for API clients, writable in the "db" scope
   *   @(ApiField({ readonly: true })
   *     .Override('db', { readonly: false })
   *     .Override(/^admin/, { description: 'Customer id (admin view)' }))
   *   declare _id: number;
   * }
   * ```
   */
  Override(
    scopePattern: (string | RegExp) | (string | RegExp)[],
    options: StrictOmit<
      ApiField.Options,
      'isArray' | 'isNestedEntity' | 'type' | 'scopePattern'
    >,
  ): ApiFieldDecorator;
}

/**
 * The call signature of `ApiField()` used as a decorator.
 */
export interface ApiFieldDecoratorFactory {
  /**
   * Declares a property of a complex type class as a field. The field type
   * is inferred from the TypeScript design type unless `options.type` is
   * given. When the design type is `Array`, give the element type with
   * `options.type`.
   *
   * @param options - Field options.
   * @returns A property decorator that also has an `Override()` method.
   * @throws `TypeError` if it is applied to a symbol-keyed property.
   */
  (options?: ApiField.Options): ApiFieldDecorator;
}

export function ApiFieldDecoratorFactory(
  options?: ApiField.Options,
): ApiFieldDecorator {
  const decoratorChain: Function[] = [];
  const decorator = function (target: Object, propertyKey: string | symbol) {
    if (typeof propertyKey !== 'string')
      throw new TypeError(`Symbol properties can't be used as a field`);

    const metadata: ComplexType.Metadata =
      Reflect.getOwnMetadata(DATATYPE_METADATA, target.constructor) ||
      ({} as any);
    metadata.kind = OpraSchema.ComplexType.Kind;
    metadata.fields = metadata.fields || {};

    const designType = Reflect.getMetadata('design:type', target, propertyKey);
    const elemMeta: ApiField.Metadata = (metadata.fields[propertyKey] = {
      ...options,
      designType,
    });
    if (designType === Array) {
      elemMeta.isArray = true;
    } else elemMeta.type = elemMeta.type || designType;
    Reflect.defineMetadata(DATATYPE_METADATA, metadata, target.constructor);
    for (const fn of decoratorChain) fn(elemMeta);
  } as ApiFieldDecorator;

  decorator.Override = (
    scopes: (string | RegExp) | (string | RegExp)[],
    opts: StrictOmit<
      ApiField.Options,
      'isArray' | 'isNestedEntity' | 'type' | 'scopePattern'
    >,
  ): any => {
    decoratorChain.push((meta: ApiField.Metadata): void => {
      meta.override = meta.override || [];
      meta.override.push(
        omitUndefined({
          ...opts,
          scopePattern: Array.isArray(scopes) ? scopes : [scopes],
          type: undefined,
          isArray: undefined,
          isNestedEntity: undefined,
        }),
      );
    });
    return decorator;
  };

  return decorator;
}
