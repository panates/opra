import type { Type } from 'ts-gems';
import { OpraSchema } from '../../schema/index.js';
import type { ApiDocument } from '../api-document.js';
import { DATATYPE_METADATA, kDataTypeMap, kTypeNSMap } from '../constants.js';
import type { ArrayType } from '../data-type/array-type.js';
import type { ComplexType } from '../data-type/complex-type.js';
import type { DataType } from '../data-type/data-type.js';
import type { EnumType } from '../data-type/enum-type.js';
import type { MappedType } from '../data-type/mapped-type.js';
import type { MixinType } from '../data-type/mixin-type.js';
import type { SimpleType } from '../data-type/simple-type.js';
import type { UnionType } from '../data-type/union-type.js';
import type { DataTypeMap } from './data-type-map.js';
import type { DocumentElement } from './document-element.js';

/**
 * The node of a document element in the document tree. It is used to look up
 * data types: a lookup starts at the types declared on the element (for
 * example the local types of a controller), walks up the hierarchy to the
 * document, and then continues in the referenced documents.
 *
 * @example
 * ```ts
 * const customer = document.node.getComplexType('Customer');
 * const sameType = document.node.getComplexType(Customer); // by class
 * const gender = document.node.getEnumType(GenderEnum); // by enum object
 * const address = document.node.getComplexType('cm:Address'); // namespaced
 * ```
 */
export class DocumentNode {
  protected [kDataTypeMap]?: DataTypeMap;
  protected _document?: ApiDocument;
  /**
   * The node of the owner element, or `undefined` for the document itself.
   */
  readonly parent?: DocumentNode;
  /**
   * The element this node belongs to.
   */
  readonly element: DocumentElement;

  constructor(element: DocumentElement, parent?: DocumentNode) {
    this.element = element;
    this.parent = parent;
  }

  /**
   * Returns the `ApiDocument` this node belongs to.
   *
   * @throws `Error` if the node is not in a document tree.
   */
  getDocument(): ApiDocument {
    if (this._document) return this._document;
    if (this.element[kTypeNSMap]) return this.element as unknown as ApiDocument;
    if (this.parent) return (this._document = this.parent.getDocument());
    // istanbul ignore next
    throw new Error('ApiDocument not found in document tree');
  }

  /**
   * Returns whether a data type can be found from this node.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   */
  hasDataType(
    nameOrCtor: string | Type | Function | object | any[],
    scope?: string | '*',
  ): boolean {
    return !!this.findDataType(nameOrCtor, scope);
  }

  /**
   * Finds a data type, starting from this node and walking up to the
   * document and its references.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The data type, or `undefined` if it is not found.
   */
  findDataType(
    nameOrCtor: string | Type | Function | object | any[],
    scope?: string | '*',
  ): DataType | undefined {
    const dt = this[kDataTypeMap]?.get(nameOrCtor);
    if (dt && dt.inScope(scope)) return dt;
    return this.parent
      ? this.parent.findDataType(nameOrCtor, scope)
      : undefined;
  }

  /**
   * Returns a data type, like `findDataType()`, but throws when it is not
   * found.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The data type.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   an object without OPRA metadata is given.
   */
  getDataType(
    nameOrCtor: string | Type | Function | object | any[],
    scope?: string | '*',
  ): DataType {
    const dt = this.findDataType(nameOrCtor, scope);
    if (dt) return dt;
    let name = '';
    if (typeof nameOrCtor === 'function') {
      const metadata = Reflect.getMetadata(DATATYPE_METADATA, nameOrCtor);
      name = metadata.name;
    } else if (typeof nameOrCtor === 'object') {
      const metadata = nameOrCtor[DATATYPE_METADATA];
      if (!metadata)
        throw new TypeError(
          `OPRA Metadata not found for data type (${nameOrCtor})`,
        );
      name = metadata?.name;
    }
    if (!name) {
      if (nameOrCtor && typeof nameOrCtor === 'string') name = nameOrCtor;
      else if (typeof nameOrCtor === 'function') name = nameOrCtor.name;
    }
    if (dt)
      throw new TypeError(
        `Data type${name ? ' (' + name + ')' : ''} is not in requested scope (${scope})`,
      );
    throw new TypeError(`Unknown data type${name ? ' (' + name + ')' : ''}`);
  }

  /**
   * Returns the name of a data type as seen from this document, prefixed
   * with the namespace of its referenced document (`ns:TypeName`) when it
   * comes from one. Returns `undefined` for an unnamed (embedded) type.
   *
   * @param dataType - The data type.
   */
  getDataTypeNameWithNs(dataType: DataType): string | undefined {
    if (!dataType.name) return;
    const ns = this.getDocument().getDataTypeNs(dataType);
    return ns ? ns + ':' + dataType.name : dataType.name;
  }

  /**
   * Returns a data type that must be an `ArrayType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `ArrayType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not an `ArrayType`.
   */
  getArrayType(
    nameOrCtor: string | object | any[],
    scope?: string | '*',
  ): ArrayType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.ArrayType.Kind) return t as ArrayType;
    throw new TypeError(`Data type "${t.name || t}" is not a MixinType`);
  }

  /**
   * Returns a data type that must be a `ComplexType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `ComplexType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not a `ComplexType`.
   */
  getComplexType(
    nameOrCtor: string | Type | Function,
    scope?: string | '*',
  ): ComplexType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.ComplexType.Kind) return t as ComplexType;
    throw new TypeError(`Data type "${t.name}" is not a ComplexType`);
  }

  /**
   * Returns a data type that must be a `SimpleType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `SimpleType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not a `SimpleType`.
   */
  getSimpleType(nameOrCtor: string | Type, scope?: string | '*'): SimpleType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.SimpleType.Kind) return t as SimpleType;
    throw new TypeError(`Data type "${t.name || t}" is not a SimpleType`);
  }

  /**
   * Returns a data type that must be an `EnumType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `EnumType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not an `EnumType`.
   */
  getEnumType(
    nameOrCtor: string | object | any[],
    scope?: string | '*',
  ): EnumType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.EnumType.Kind) return t as EnumType;
    throw new TypeError(`Data type "${t.name || t}" is not a EnumType`);
  }

  /**
   * Returns a data type that must be a `MappedType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `MappedType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not a `MappedType`.
   */
  getMappedType(
    nameOrCtor: string | object | any[],
    scope?: string | '*',
  ): MappedType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.MappedType.Kind) return t as MappedType;
    throw new TypeError(`Data type "${t.name || t}" is not a MappedType`);
  }

  /**
   * Returns a data type that must be a `MixinType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `MixinType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not a `MixinType`.
   */
  getMixinType(
    nameOrCtor: string | object | any[],
    scope?: string | '*',
  ): MixinType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.MixinType.Kind) return t as MixinType;
    throw new TypeError(`Data type "${t.name || t}" is not a MixinType`);
  }

  /**
   * Returns a data type that must be a `UnionType`.
   *
   * @param nameOrCtor - The type name, the decorated class, or the enum
   *   object or array the type was created from. A name can be prefixed
   *   with the namespace of a referenced document (`ns:TypeName`).
   * @param scope - Only a type available in this scope is returned; `'*'`
   *   ignores scopes. A type without a `scopePattern` is in every scope.
   * @returns The `UnionType`.
   * @throws `TypeError` if the type is not found or not in the scope, or if
   *   it is not a `UnionType`.
   */
  getUnionType(
    nameOrCtor: string | object | any[],
    scope?: string | '*',
  ): UnionType {
    const t = this.getDataType(nameOrCtor, scope);
    if (t.kind === OpraSchema.UnionType.Kind) return t as UnionType;
    throw new TypeError(`Data type "${t.name || t}" is not a UnionType`);
  }
}
