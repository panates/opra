import { omit } from '@jsopen/objects';
import {
  ArrayType,
  ComplexType,
  NotAcceptableError,
  ResourceNotAvailableError,
} from '@opra/common';
import { ExecutionContext, ServiceBase } from '@opra/core';
import mongodb from 'mongodb';
import type {
  DTO,
  Nullish,
  PartialDTO,
  RequiredSome,
  StrictOmit,
  Type,
} from 'ts-gems';
import { isNotNullish } from 'valgen';
import { MongoAdapter } from '../adapter/mongo-adapter.js';
import { MongoPatchGenerator } from '../adapter/mongo-patch-generator.js';
import type { MongoPatchDTO } from '../types.js';
import type { MongoEntityService } from './mongo-entity-service.js';
import { MongoService } from './mongo-service.js';

/**
 * Options for MongoNestedService.
 */
export namespace MongoNestedService {
  /**
   * Configuration options for MongoNestedService.
   */
  export interface Options extends MongoService.Options {
    /**
     * Maximum number of records `findMany` and `findManyWithCount` return when the call gives
     * no `limit`. Unset by default: such a call returns every matching record. The HTTP
     * FindMany operation pages with its own `defaultLimit` and does not depend on this.
     */
    defaultLimit?: number;
    /**
     * The name of the key field of the array elements.
     *
     * @defaultValue `'_id'`
     */
    nestedKey?: string;
    /**
     * Filter that every operation applies to the array elements, or a function that
     * returns it for each command. It is combined with the `filter` option of the call.
     */
    nestedFilter?:
      | MongoAdapter.FilterInput
      | ((
          args: MongoService.CommandInfo,
          _this: this,
        ) =>
          | MongoAdapter.FilterInput
          | Promise<MongoAdapter.FilterInput>
          | undefined);
  }

  /**
   * Information about the command being executed.
   */
  export interface CommandInfo extends MongoService.CommandInfo {}

  /**
   * Options for the `create` operation.
   */
  export interface CreateOptions extends MongoService.CreateOptions {}

  /**
   * Options for the `count` operation.
   * @typeParam T - The type of the document.
   */
  export interface CountOptions<T> extends MongoService.CountOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
  }

  /**
   * Options for the `delete` operation.
   * @typeParam T - The type of the document.
   */
  export interface DeleteOptions<T> extends MongoService.DeleteOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
  }

  /**
   * Options for the `deleteMany` operation.
   * @typeParam T - The type of the document.
   */
  export interface DeleteManyOptions<
    T,
  > extends MongoService.DeleteManyOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
  }

  /**
   * Options for the `exists` operation.
   * @typeParam T - The type of the document.
   */
  export interface ExistsOptions<T> extends MongoService.ExistsOptions<T> {}

  /**
   * Options for the `findOne` / `findById` operations.
   * @typeParam T - The type of the document.
   */
  export interface FindOneOptions<T> extends MongoService.FindOneOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
  }

  /**
   * Options for the `findMany` operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface FindManyOptions<T> extends MongoService.FindManyOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
    /**
     * Filter the array elements must match. It is combined with the service
     * `nestedFilter` and the `filter` option with AND.
     */
    nestedFilter?: MongoAdapter.FilterInput;
  }

  /**
   * Options for the `update` / `updateOnly` operations.
   *
   * @typeParam T - The type of the document.
   */
  export interface UpdateOneOptions<
    T,
  > extends MongoService.UpdateOneOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
    /**
     * Paths of array fields to initialize as empty arrays (`[]`) before the update.
     * Inherited from the entity service options; `MongoNestedService` does not read it.
     */
    initArrayFields?: string[];
  }

  /**
   * Options for the `updateMany` operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface UpdateManyOptions<
    T,
  > extends MongoService.UpdateManyOptions<T> {
    /**
     * Filter the parent document must match. It is combined with the service
     * `documentFilter` with AND.
     */
    documentFilter?: MongoAdapter.FilterInput;
    /**
     * Paths of array fields to initialize as empty arrays (`[]`) before the update.
     * Inherited from the entity service options; `MongoNestedService` does not read it.
     */
    initArrayFields?: string[];
  }

  /**
   * Command information of the `create` and `createOnly` operations.
   *
   * @typeParam T - The type of the array element.
   */
  export interface CreateCommand<T> extends RequiredSome<
    CommandInfo,
    'documentId' | 'input'
  > {
    crud: 'create';
    /**
     * The element to add. Its key field is set before the hooks run.
     */
    input: DTO<T>;
    options?: CreateOptions;
  }

  /**
   * Command information of the `count` operation.
   *
   * @typeParam T - The type of the array element.
   */
  export interface CountCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'documentId'>,
    'nestedId' | 'input'
  > {
    crud: 'read';
    options?: CountOptions<T>;
  }

  /**
   * Command information of the `delete` and `deleteMany` operations. `byId` tells them
   * apart.
   *
   * @typeParam T - The type of the array element.
   */
  export interface DeleteCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'documentId'>,
    'input'
  > {
    crud: 'delete';
    options?: DeleteOptions<T>;
  }

  /**
   * Command information of the `exists` and `existsOne` operations.
   *
   * @typeParam T - The type of the array element.
   */
  export interface ExistsCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'documentId'>,
    'input'
  > {
    crud: 'read';
    options?: ExistsOptions<T>;
  }

  /**
   * Command information of the `findOne` and `findById` operations.
   *
   * @typeParam T - The type of the array element.
   */
  export interface FindOneCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'documentId'>,
    'input'
  > {
    crud: 'read';
    options?: FindOneOptions<T>;
  }

  /**
   * Command information of the `findMany` and `findManyWithCount` operations.
   *
   * @typeParam T - The type of the array element.
   */
  export interface FindManyCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'documentId'>,
    'input'
  > {
    crud: 'read';
    options?: FindManyOptions<T>;
  }

  /**
   * Command information of the `update` and `updateOnly` operations.
   *
   * @typeParam T - The type of the array element.
   */
  export interface UpdateOneCommand<T> extends RequiredSome<
    CommandInfo,
    'documentId'
  > {
    crud: 'update';
    /**
     * The patch to apply to the matching elements.
     */
    input: MongoPatchDTO<T> | mongodb.UpdateFilter<T>;
    options?: MongoNestedService.UpdateOneOptions<T>;
  }

  /**
   * Command information of the `updateMany` operation.
   *
   * @typeParam T - The type of the array element.
   */
  export interface UpdateManyCommand<T> extends RequiredSome<
    CommandInfo,
    'documentId'
  > {
    crud: 'update';
    /**
     * The patch to apply to the matching elements.
     */
    input: MongoPatchDTO<T> | mongodb.UpdateFilter<T>;
    options?: MongoNestedService.UpdateManyOptions<T>;
  }
}

/**
 * A class that provides methods to perform operations on an array field in a MongoDB collection.
 * @typeParam T - The type of the array item.
 */
export class MongoNestedService<
  T extends mongodb.Document,
> extends MongoService<T> {
  /**
   * Represents the name of the array field in parent document
   */
  fieldName: string;

  /**
   * Represents the value of a nested array key field
   */
  nestedKey: string;

  /**
   * Maximum number of records `findMany` and `findManyWithCount` return when the call gives no
   * `limit`. Unset by default: such a call returns every matching record.
   */
  defaultLimit?: number;

  /**
   * Represents a common array filter function
   */
  nestedFilter?:
    | MongoAdapter.FilterInput
    | ((
        args: MongoService.CommandInfo,
        _this: this,
      ) =>
        | MongoAdapter.FilterInput
        | Promise<MongoAdapter.FilterInput>
        | undefined);

  /**
   * Constructs a new instance
   *
   * @param dataType - The data type of the *document* that owns the array
   *   field — not the element type. This service reads `fieldName` off it to
   *   determine the element type itself (see the `dataType` getter), so
   *   passing the element type here leaves it looking for the field on the
   *   wrong type and failing with "Field (...) does not exist".
   * @param fieldName - The name of the field in the document representing the array.
   * @param options - The options for the array service.
   */
  constructor(
    dataType: Type | string,
    fieldName: string,
    options?: MongoNestedService.Options,
  ) {
    super(dataType, options);
    this.fieldName = fieldName;
    this.nestedKey = options?.nestedKey || '_id';
    this.defaultLimit = options?.defaultLimit;
    this.nestedFilter = options?.nestedFilter;
  }

  /**
   * Retrieves the data type of the array field.
   *
   * @returns The complex data type of the field.
   * @throws {@link NotAcceptableError} If the data type is not a ComplexType.
   */
  override get dataType(): ComplexType {
    // The field is declared as `ArrayType(Note)` (e.g. `notes: Note[]`) —
    // its own `.type` is the array wrapper, not the item type directly;
    // unwrap it (however many `[]` layers deep) before checking, same as
    // the client-side schema viewer already does for display.
    let t = super.dataType.getField(this.fieldName, this.scope).type;
    while (t instanceof ArrayType) t = t.type;
    if (!(t instanceof ComplexType))
      throw new NotAcceptableError(
        `Data type "${t.name}" is not a ComplexType`,
      );
    return t;
  }

  /**
   * Create a copy of this instance with given properties and context applied.
   *
   * @param context - The execution context or service base to associate with this instance.
   * @param overwriteProperties - An optional object containing properties to overwrite in the current instance.
   * @param overwriteContext - An optional partial context to apply and potentially overwrite parts of the provided execution context.
   * @returns The current instance with the specified properties and context applied.
   * @typeParam P - The type of the properties to overwrite.
   * @typeParam C - The type of the execution context.
   */
  for<C extends ExecutionContext, P extends Partial<this>>(
    context: C | ServiceBase,
    overwriteProperties?: Nullish<P>,
    overwriteContext?: Partial<C>,
  ): this & Required<P> {
    return super.for(context, overwriteProperties, overwriteContext) as this &
      Required<P>;
  }

  /**
   * Asserts whether a resource with the specified parentId and id exists.
   * Throws a ResourceNotFoundError if the resource does not exist.
   *
   * @param documentId - The ID of the parent document.
   * @param id - The ID of the resource.
   * @param options - Optional parameters for checking resource existence.
   * @returns A promise that resolves with no value upon success.
   * @throws {@link ResourceNotAvailableError} - If the resource does not exist.
   */
  async assert(
    documentId: MongoAdapter.AnyId,
    id: MongoAdapter.AnyId,
    options?: MongoNestedService.ExistsOptions<T>,
  ): Promise<void> {
    if (!(await this.exists(documentId, id, options))) {
      throw new ResourceNotAvailableError(
        this.getResourceName() + '.' + this.nestedKey,
        documentId + '/' + id,
      );
    }
  }

  /**
   * Adds a single item into the array field.
   *
   * @param documentId - The ID of the parent document.
   * @param input - The item to be added to the array field.
   * @param options - Optional options for the create operation.
   * @returns A promise that resolves with the partial output of the created item.
   * @throws {@link ResourceNotAvailableError} - If the parent document is not found.
   */
  async create(
    documentId: MongoAdapter.AnyId,
    input: PartialDTO<T>,
    options: RequiredSome<MongoNestedService.CreateOptions, 'projection'>,
  ): Promise<PartialDTO<T>>;
  async create(
    documentId: MongoAdapter.AnyId,
    input: PartialDTO<T>,
    options?: MongoNestedService.CreateOptions,
  ): Promise<T>;
  async create(
    documentId: MongoAdapter.AnyId,
    input: any,
    options?: MongoNestedService.CreateOptions,
  ): Promise<PartialDTO<T>> {
    const command: MongoNestedService.CreateCommand<T> = {
      crud: 'create',
      method: 'create',
      byId: false,
      documentId,
      input,
      options,
    };
    input[this.nestedKey] =
      input[this.nestedKey] == null || (input as any)[this.nestedKey] === ''
        ? this._generateId(command)
        : (input as any)[this.nestedKey];
    return this._executeCommand(command, async () => {
      const r = await this._create(command);
      if (!options?.projection) return r;
      const findCommand: MongoNestedService.FindOneCommand<T> = {
        crud: 'read',
        method: 'findById',
        byId: true,
        documentId,
        nestedId: r[this.nestedKey],
        options: {
          ...options,
          sort: undefined,
          filter: undefined,
          skip: undefined,
        },
      };
      const out = await this._findById(findCommand);
      if (out) return out;
    });
  }

  /**
   * Adds a single item into the array field without reading it back.
   *
   * @param documentId - The ID of the parent document.
   * @param input - The item to be added to the array field.
   * @param options - Optional options for the create operation. `projection` is not used.
   * @returns A promise that resolves to the item as it was written, after input validation
   * @throws {@link ResourceNotAvailableError} - If the parent document is not found.
   */
  async createOnly(
    documentId: MongoAdapter.AnyId,
    input: DTO<T>,
    options?: MongoNestedService.CreateOptions,
  ): Promise<PartialDTO<T>> {
    const command: MongoNestedService.CreateCommand<T> = {
      crud: 'create',
      method: 'create',
      byId: false,
      documentId,
      input,
      options,
    };
    (input as any)[this.nestedKey] =
      (input as any)[this.nestedKey] == null ||
      (input as any)[this.nestedKey] === ''
        ? this._generateId(command)
        : (input as any)[this.nestedKey];
    return this._executeCommand(command, () => this._create(command));
  }

  protected async _create(
    command: MongoNestedService.CreateCommand<T>,
  ): Promise<T> {
    const inputCodec = this._getInputCodec('create');
    const { documentId, options } = command;
    const input: any = command.input;
    isNotNullish(input, { label: 'input' });
    isNotNullish(input[this.nestedKey], { label: `input.${this.nestedKey}` });
    const document: any = inputCodec(input);
    document[this.nestedKey] = input[this.nestedKey];

    const docFilter = MongoAdapter.prepareKeyValues(documentId, ['_id']);
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    const update = {
      $push: { [this.fieldName]: document } as any,
    };
    const r = await collection.updateOne(docFilter, update, {
      ...options,
      session: options?.session ?? this.getSession(),
      upsert: undefined,
    });
    if (!r.matchedCount) {
      throw new ResourceNotAvailableError(this.getResourceName(), documentId);
    }
    return document;
  }

  /**
   * Counts the number of documents in the collection that match the specified parentId and options.
   *
   * @param documentId - The ID of the parent document.
   * @param options - Optional parameters for counting.
   * @returns A promise that resolves to the count of documents.
   */
  async count(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.CountOptions<T>,
  ): Promise<number> {
    const command: MongoNestedService.CountCommand<T> = {
      crud: 'read',
      method: 'count',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._count(command);
    });
  }

  protected async _count(
    command: MongoNestedService.CountCommand<T>,
  ): Promise<number> {
    const { documentId, options } = command;
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
    ]);
    const stages: mongodb.Document[] = [
      { $match: matchFilter },
      { $unwind: { path: '$' + this.fieldName } },
      { $replaceRoot: { newRoot: '$' + this.fieldName } },
    ];
    if (options?.filter) {
      const filter = MongoAdapter.prepareFilter(options?.filter);
      stages.push({ $match: filter });
    }
    stages.push({ $count: '*' });
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    const cursor = collection.aggregate<T>(stages, {
      ...omit(options!, ['documentFilter', 'skip', 'limit', 'filter']),
      session: options?.session ?? this.getSession(),
    });
    try {
      const n = await cursor.next();
      return n?.['*'] || 0;
    } finally {
      await cursor.close();
    }
  }

  /**
   * Deletes an element from an array within a document in the MongoDB collection.
   *
   * @param documentId - The ID of the parent document.
   * @param nestedId - The ID of the element to delete from the nested array.
   * @param options - Additional options for the delete operation.
   * @returns A Promise that resolves to the number of elements deleted (1 if successful, 0 if not).
   */
  async delete(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.DeleteOptions<T>,
  ): Promise<number> {
    const command: MongoNestedService.DeleteCommand<T> = {
      crud: 'delete',
      method: 'delete',
      byId: true,
      documentId,
      nestedId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._delete(command);
    });
  }

  protected async _delete(
    command: MongoNestedService.DeleteCommand<T>,
  ): Promise<number> {
    const { documentId, nestedId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    isNotNullish(documentId, { label: 'nestedId' });
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
    ])!;
    const pullFilter =
      MongoAdapter.prepareFilter([
        MongoAdapter.prepareKeyValues(nestedId, [this.nestedKey]),
        options?.filter,
      ]) || {};
    const update = {
      $pull: { [this.fieldName]: pullFilter } as any,
    };
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    const r = await collection.updateOne(matchFilter, update, {
      ...options,
      session: options?.session ?? this.getSession(),
      upsert: undefined,
    });
    return r.modifiedCount ? 1 : 0;
  }

  /**
   * Deletes multiple items from a collection based on the parent ID and optional filter.
   *
   * @param documentId - The ID of the parent document.
   * @param options - Optional options to specify a filter.
   * @returns A Promise that resolves to the number of items deleted.
   */
  async deleteMany(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.DeleteManyOptions<T>,
  ): Promise<number> {
    const command: MongoNestedService.DeleteCommand<T> = {
      crud: 'delete',
      method: 'deleteMany',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._deleteMany(command);
    });
  }

  protected async _deleteMany(
    command: MongoNestedService.DeleteCommand<T>,
  ): Promise<number> {
    const { documentId, options } = command;
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
    ])!;
    // Count matching items, we will use this as result
    const countCommand: MongoNestedService.CountCommand<T> = {
      crud: 'read',
      method: 'count',
      byId: false,
      documentId,
      options,
    };
    const matchCount = await this._count(countCommand);
    const pullFilter = MongoAdapter.prepareFilter(options?.filter) || {};
    const update = {
      $pull: { [this.fieldName]: pullFilter } as any,
    };
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    await collection.updateOne(matchFilter, update, {
      ...options,
      session: options?.session ?? this.getSession(),
      upsert: undefined,
    });
    return matchCount;
  }

  /**
   * Checks if an array element with the given parentId and id exists.
   *
   * @param documentId - The ID of the parent document.
   * @param nestedId - The id of the record.
   * @param options - The options for the exists method.
   * @returns A promise that resolves to a boolean indicating if the record exists or not.
   */
  async exists(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.ExistsOptions<T>,
  ): Promise<boolean> {
    const command: MongoNestedService.ExistsCommand<T> = {
      crud: 'read',
      method: 'exists',
      byId: true,
      documentId,
      nestedId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter };
      return !!(await this._findById({
        ...command,
        options: { ...command.options, documentFilter },
      }));
    });
  }

  /**
   * Checks if an object with the given arguments exists.
   *
   * @param documentId - The ID of the parent document.
   * @param options - The options for the query (optional).
   * @returns A Promise that resolves to a boolean indicating whether the object exists or not.
   */
  async existsOne(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.ExistsOptions<T>,
  ): Promise<boolean> {
    const command: MongoNestedService.ExistsCommand<T> = {
      crud: 'read',
      method: 'exists',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
      ]);
      const filter = MongoAdapter.prepareFilter([
        documentFilter,
        command.options?.filter,
      ]);
      const findCommand = command as MongoNestedService.FindOneCommand<T>;
      findCommand.options = {
        ...command.options,
        filter,
        documentFilter,
        projection: ['_id'],
      };
      return !!(await this._findOne(findCommand));
    });
  }

  /**
   * Finds an element in array field by its parent ID and ID.
   *
   * @param documentId - The ID of the document.
   * @param nestedId - The ID of the document.
   * @param options - The optional options for the operation.
   * @returns A promise that resolves to the found document or undefined if not found.
   */
  async findById(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options: RequiredSome<MongoNestedService.FindOneOptions<T>, 'projection'>,
  ): Promise<PartialDTO<T> | undefined>;
  async findById(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<T | undefined>;
  async findById(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<PartialDTO<T> | undefined> {
    const command: MongoNestedService.FindOneCommand<T> = {
      crud: 'read',
      method: 'findById',
      byId: true,
      documentId,
      nestedId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._findById(command);
    });
  }

  protected async _findById(
    command: MongoNestedService.FindOneCommand<T>,
  ): Promise<PartialDTO<T> | undefined> {
    const { documentId, nestedId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    isNotNullish(nestedId, { label: 'nestedId' });
    const filter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(nestedId, [this.nestedKey]),
      options?.filter,
    ]);
    const findManyCommand: MongoNestedService.FindManyCommand<T> = {
      ...command,
      options: {
        ...options,
        filter,
        limit: 1,
        skip: undefined,
        sort: undefined,
      },
    };
    const rows = await this._findMany(findManyCommand);
    return rows?.[0];
  }

  /**
   * Finds the first array element that matches the given parentId.
   *
   * @param documentId - The ID of the document.
   * @param options - Optional options to customize the query.
   * @returns A promise that resolves to the first matching document, or `undefined` if no match is found.
   */
  async findOne(
    documentId: MongoAdapter.AnyId,
    options: RequiredSome<MongoNestedService.FindOneOptions<T>, 'projection'>,
  ): Promise<PartialDTO<T> | undefined>;
  async findOne(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<T | undefined>;
  async findOne(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<PartialDTO<T> | T | undefined> {
    const command: MongoNestedService.FindOneCommand<T> = {
      crud: 'read',
      method: 'findOne',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._findOne(command);
    });
  }

  protected async _findOne(
    command: MongoNestedService.FindOneCommand<T>,
  ): Promise<PartialDTO<T> | undefined> {
    const { documentId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    const findManyCommand: MongoNestedService.FindManyCommand<T> = {
      ...command,
      options: {
        ...options,
        limit: 1,
      },
    };
    const rows = await this._findMany(findManyCommand);
    return rows?.[0];
  }

  /**
   * Finds multiple elements in an array field.
   *
   * @remarks
   * When the options give no `limit`, `defaultLimit` is used; with neither set, every
   * matching element is returned.
   *
   * @param documentId - The ID of the parent document.
   * @param options - The options for finding the documents.
   * @returns The found documents.
   */
  async findMany(
    documentId: MongoAdapter.AnyId,
    options: RequiredSome<MongoNestedService.FindManyOptions<T>, 'projection'>,
  ): Promise<PartialDTO<T>[]>;
  async findMany(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindManyOptions<T>,
  ): Promise<T[]>;
  async findMany(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindManyOptions<T>,
  ): Promise<(PartialDTO<T> | T)[]> {
    const command: MongoNestedService.FindManyCommand<T> = {
      crud: 'read',
      method: 'findMany',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const nestedFilter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.nestedFilter,
      ]);
      command.options = {
        ...command.options,
        nestedFilter,
        documentFilter,
        limit: command.options?.limit || this.defaultLimit,
      };
      return this._findMany(command);
    });
  }

  protected async _findMany(
    command: MongoNestedService.FindManyCommand<T>,
  ): Promise<PartialDTO<T>[]> {
    const { documentId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
    ]);
    const limit = options?.limit || this.defaultLimit;
    const stages: mongodb.Document[] = [
      { $match: matchFilter },
      { $unwind: { path: '$' + this.fieldName } },
      { $replaceRoot: { newRoot: '$' + this.fieldName } },
    ];
    /* Pre-Stages */
    if (options?.preStages) stages.push(...options.preStages);
    /* Filter */
    if (options?.filter || options?.nestedFilter) {
      const optionsFilter = MongoAdapter.prepareFilter([
        options?.filter,
        options.nestedFilter,
      ]);
      stages.push({ $match: optionsFilter });
    }
    /* Sort */
    if (options?.sort) {
      const sort = MongoAdapter.prepareSort(options.sort);
      if (sort) stages.push({ $sort: sort });
    }
    /* Skip */
    if (options?.skip) stages.push({ $skip: options.skip });
    /* Limit */
    if (limit) stages.push({ $limit: limit });

    const dataType = this.dataType;
    const projection = MongoAdapter.prepareProjection(
      dataType,
      options?.projection,
      this._dataTypeScope,
    );
    if (projection) stages.push({ $project: projection });
    /* Post-Stages */
    if (options?.postStages) stages.push(...options.postStages);

    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    const cursor = collection.aggregate<T>(stages, {
      ...omit(options!, [
        'documentFilter',
        'nestedFilter',
        'projection',
        'sort',
        'skip',
        'limit',
        'filter',
      ]),
      session: options?.session ?? this.getSession(),
    });
    try {
      const outputCodec = this._getOutputCodec('find');
      return (await cursor.toArray()).map((r: any) => outputCodec(r));
    } finally {
      if (!cursor.closed) await cursor.close();
    }
  }

  /**
   * Finds multiple elements in an array field and returns them with a count.
   *
   * @remarks
   * `count` is the number of elements in the array of the matched parent document; the
   * `filter`, `nestedFilter`, `skip` and `limit` options do not reduce it. When the
   * options give no `limit`, `defaultLimit` is used; with neither set, every matching
   * element is returned.
   *
   * @param documentId - The ID of the parent document.
   * @param options - The options for finding the documents.
   * @returns An object with the found elements in `items` and the count in `count`.
   */
  async findManyWithCount(
    documentId: MongoAdapter.AnyId,
    options: RequiredSome<MongoNestedService.FindManyOptions<T>, 'projection'>,
  ): Promise<{
    count: number;
    items: PartialDTO<T>[];
  }>;
  async findManyWithCount(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindManyOptions<T>,
  ): Promise<{
    count: number;
    items: T[];
  }>;
  async findManyWithCount(
    documentId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindManyOptions<T>,
  ): Promise<{
    count: number;
    items: (PartialDTO<T> | T)[];
  }> {
    const command: MongoNestedService.FindManyCommand<T> = {
      crud: 'read',
      method: 'findMany',
      byId: false,
      documentId,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const nestedFilter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.nestedFilter,
      ]);
      command.options = {
        ...command.options,
        nestedFilter,
        documentFilter,
        limit: command.options?.limit || this.defaultLimit,
      };
      return this._findManyWithCount(command);
    });
  }

  protected async _findManyWithCount(
    command: MongoNestedService.FindManyCommand<T>,
  ): Promise<{
    count: number;
    items: PartialDTO<T>[];
  }> {
    const { documentId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
    ]);
    const limit = options?.limit || this.defaultLimit;
    const dataStages: mongodb.Document[] = [];
    const countStages: mongodb.Document[] = [];
    const stages: mongodb.Document[] = [
      { $match: matchFilter },
      { $unwind: { path: '$' + this.fieldName } },
      { $replaceRoot: { newRoot: '$' + this.fieldName } },
      {
        $facet: {
          data: dataStages,
          count: countStages,
        },
      },
    ];

    /* Pre-Stages */
    if (options?.preStages) dataStages.push(...options.preStages);
    /* Filter */
    if (options?.filter || options?.nestedFilter) {
      const optionsFilter = MongoAdapter.prepareFilter([
        options?.filter,
        options?.nestedFilter,
      ]);
      countStages.push({ $match: optionsFilter });
      dataStages.push({ $match: optionsFilter });
    }
    countStages.push({ $count: 'totalMatches' });
    /* Sort */
    if (options?.sort) {
      const sort = MongoAdapter.prepareSort(options.sort);
      if (sort) dataStages.push({ $sort: sort });
    }
    /* Skip */
    if (options?.skip) dataStages.push({ $skip: options.skip });
    /* Limit */
    if (limit) dataStages.push({ $limit: limit });
    /* Post-Stages */
    if (options?.postStages) dataStages.push(...options.postStages);

    const dataType = this.dataType;
    const projection = MongoAdapter.prepareProjection(
      dataType,
      options?.projection,
      this._dataTypeScope,
    );
    if (projection) dataStages.push({ $project: projection });
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    const cursor = collection.aggregate<T>(stages, {
      ...omit(options!, [
        'documentFilter',
        'nestedFilter',
        'projection',
        'sort',
        'skip',
        'limit',
        'filter',
      ]),
      session: options?.session ?? this.getSession(),
    });
    try {
      const facetResult = await cursor.toArray();
      const outputCodec = this._getOutputCodec('find');
      return {
        count: facetResult[0]?.count[0]?.totalMatches || 0,
        items: (facetResult[0]?.data || []).map((r: any) => outputCodec(r)),
      };
    } finally {
      if (!cursor.closed) await cursor.close();
    }
  }

  /**
   * Retrieves a specific item from the array of a document.
   *
   * @param documentId - The ID of the document.
   * @param nestedId - The ID of the item.
   * @param options - Options including a required `projection`.
   * @returns A promise that resolves to the retrieved document as a partial DTO.
   * @throws {@link ResourceNotAvailableError} - If the item is not found.
   */
  async get(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options: RequiredSome<MongoNestedService.FindOneOptions<T>, 'projection'>,
  ): Promise<PartialDTO<T>>;
  /**
   * Retrieves a specific item from the array of a document and returns it as a full DTO.
   *
   * @param documentId - The ID of the document.
   * @param nestedId - The ID of the item.
   * @param options - Optional query options.
   * @returns A promise that resolves to the retrieved document as a full DTO.
   * @throws {@link ResourceNotAvailableError} - If the item is not found.
   */
  async get(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<T>;
  async get(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    options?: MongoNestedService.FindOneOptions<T>,
  ): Promise<PartialDTO<T> | T> {
    const out = await this.findById(documentId, nestedId, options);
    if (!out) {
      throw new ResourceNotAvailableError(
        this.getResourceName() + '.' + this.nestedKey,
        documentId + '/' + nestedId,
      );
    }
    return out;
  }

  /**
   * Updates an array element with new data and returns the updated element
   *
   * @param documentId - The ID of the document to update.
   * @param nestedId - The ID of the item to update within the document.
   * @param input - The new data to update the item with.
   * @param options - Additional update options.
   * @returns The updated item.
   * @throws {@link ResourceNotAvailableError} If no element matches.
   */
  async update(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    input: MongoPatchDTO<T>,
    options: RequiredSome<MongoNestedService.UpdateOneOptions<T>, 'projection'>,
  ): Promise<PartialDTO<T> | undefined>;
  async update(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    input: MongoPatchDTO<T>,
    options?: MongoNestedService.UpdateOneOptions<T>,
  ): Promise<T | undefined>;
  async update(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    input: MongoPatchDTO<T>,
    options?: MongoNestedService.UpdateOneOptions<T>,
  ): Promise<PartialDTO<T> | T | undefined> {
    const command: MongoNestedService.UpdateOneCommand<T> = {
      crud: 'update',
      method: 'update',
      byId: true,
      documentId,
      nestedId,
      input,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = {
        ...command.options,
        filter,
        documentFilter,
      };
      const matchCount = await this._updateOnly(command);
      if (matchCount) {
        const findCommand: MongoNestedService.FindOneCommand<T> = {
          crud: 'read',
          method: 'findById',
          byId: true,
          documentId,
          nestedId,
          options: { ...options, sort: undefined },
        };
        const out = await this._findById(findCommand);
        if (out) return out;
      }
      throw new ResourceNotAvailableError(
        this.getResourceName() + '.' + this.nestedKey,
        documentId + '/' + nestedId,
      );
    });
  }

  /**
   * Update an array element with new data. Returns 1 if document updated 0 otherwise.
   *
   * @param documentId - The ID of the parent document.
   * @param nestedId - The ID of the document to update.
   * @param input - The partial input object containing the fields to update.
   * @param options - Optional update options.
   * @returns A promise that resolves to the number of elements updated.
   */
  async updateOnly(
    documentId: MongoAdapter.AnyId,
    nestedId: MongoAdapter.AnyId,
    input: MongoPatchDTO<T>,
    options?: MongoNestedService.UpdateOneOptions<T>,
  ): Promise<number> {
    const command: MongoNestedService.UpdateOneCommand<T> = {
      crud: 'update',
      method: 'update',
      byId: true,
      documentId,
      nestedId,
      input,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = {
        ...command.options,
        filter,
        documentFilter,
      };
      return await this._updateOnly(command);
    });
  }

  protected async _updateOnly(
    command: MongoNestedService.UpdateOneCommand<T>,
  ): Promise<number> {
    const { documentId, nestedId, options } = command;
    isNotNullish(documentId, { label: 'documentId' });
    isNotNullish(nestedId, { label: 'nestedId' });
    let filter = MongoAdapter.prepareKeyValues(nestedId, [this.nestedKey]);
    if (options?.filter)
      filter = MongoAdapter.prepareFilter([filter, options?.filter])!;
    const updateManyCommand: MongoNestedService.UpdateManyCommand<T> = {
      ...command,
      options: {
        ...command.options,
        filter,
      },
    };
    return await this._updateMany(updateManyCommand);
  }

  /**
   * Updates multiple array elements in document
   *
   * @param documentId - The ID of the document to update.
   * @param input - The updated data for the document(s).
   * @param options - Additional options for the update operation.
   * @returns A promise that resolves to the number of documents updated.
   */
  async updateMany(
    documentId: MongoAdapter.AnyId,
    input: MongoPatchDTO<T>,
    options?: MongoNestedService.UpdateManyOptions<T>,
  ): Promise<number> {
    const command: MongoNestedService.UpdateManyCommand<T> = {
      crud: 'update',
      method: 'updateMany',
      documentId,
      byId: false,
      input,
      options,
    };
    return this._executeCommand(command, async () => {
      const documentFilter = MongoAdapter.prepareFilter([
        await this._getDocumentFilter(command),
        command.options?.documentFilter,
      ]);
      const filter = MongoAdapter.prepareFilter([
        await this._getNestedFilter(command),
        command.options?.filter,
      ]);
      command.options = { ...command.options, filter, documentFilter };
      return this._updateMany(command);
    });
  }

  protected async _updateMany(
    command: MongoNestedService.UpdateManyCommand<T>,
  ): Promise<number> {
    const { documentId, input } = command;
    isNotNullish(documentId, { label: 'documentId' });
    const options = { ...command.options };
    const inputCodec = this._getInputCodec('update');
    const doc = inputCodec(input);
    if (!Object.keys(doc).length) return 0;
    const matchFilter = MongoAdapter.prepareFilter([
      MongoAdapter.prepareKeyValues(documentId, ['_id']),
      options?.documentFilter,
      { [this.fieldName]: { $exists: true } },
    ])!;
    if (options?.filter) {
      const elemMatch = MongoAdapter.prepareFilter([options?.filter], {
        fieldPrefix: 'elem.',
      })!;
      options.arrayFilters = [elemMatch];
    }
    const patchGenerator = new MongoPatchGenerator();
    const { update, arrayFilters } = patchGenerator.generatePatch<T>(
      this.dataType,
      doc,
      {
        currentPath: this.fieldName + (options?.filter ? '.$[elem]' : '.$[]'),
      },
    );
    command.options = command.options || {};
    if (arrayFilters) {
      command.options.arrayFilters = command.options.arrayFilters || [];
      command.options.arrayFilters.push(arrayFilters);
    }
    // Count matching items, we will use this as result
    const count = await this._count({
      crud: 'read',
      method: 'count',
      byId: false,
      documentId,
      options,
    });
    const db = this.getDatabase();
    const collection = await this.getCollection(db);
    await collection.updateOne(matchFilter, update, {
      ...options,
      session: options?.session ?? this.getSession(),
      upsert: undefined,
    });
    return count;
  }

  /**
   * Retrieves the common filter used for querying array elements.
   * This method is mostly used for security issues like securing multi-tenant applications.
   *
   * @returns The common filter or a Promise
   * that resolves to the common filter, or undefined if not available.
   */
  protected _getNestedFilter(
    args: MongoService.CommandInfo,
  ): MongoAdapter.FilterInput | Promise<MongoAdapter.FilterInput> | undefined {
    return typeof this.nestedFilter === 'function'
      ? this.nestedFilter(args, this)
      : this.nestedFilter;
  }

  protected override async _executeCommand(
    command: MongoEntityService.CommandInfo,
    commandFn: () => any,
  ): Promise<any> {
    // An error of the command itself was reported to onError by
    // super._executeCommand; only the after hooks are covered here
    const result = await super._executeCommand(command, async () => {
      /* Call before[X] hooks */
      if (command.crud === 'create')
        await this._beforeCreate(
          command as MongoNestedService.CreateCommand<T>,
        );
      else if (command.crud === 'update' && command.byId) {
        await this._beforeUpdate(
          command as MongoNestedService.UpdateOneCommand<T>,
        );
      } else if (command.crud === 'update' && !command.byId) {
        await this._beforeUpdateMany(
          command as MongoNestedService.UpdateManyCommand<T>,
        );
      } else if (command.crud === 'delete' && command.byId) {
        await this._beforeDelete(
          command as MongoNestedService.DeleteCommand<T>,
        );
      } else if (command.crud === 'delete' && !command.byId) {
        await this._beforeDeleteMany(
          command as MongoNestedService.DeleteCommand<T>,
        );
      }
      /* Call command function */
      return commandFn();
    });
    try {
      /* Call after[X] hooks */
      if (command.crud === 'create')
        await this._afterCreate(
          command as MongoNestedService.CreateCommand<T>,
          result,
        );
      else if (command.crud === 'update' && command.byId) {
        await this._afterUpdate(
          command as MongoNestedService.UpdateOneCommand<T>,
          result,
        );
      } else if (command.crud === 'update' && !command.byId) {
        await this._afterUpdateMany(
          command as MongoNestedService.UpdateManyCommand<T>,
          result,
        );
      } else if (command.crud === 'delete' && command.byId) {
        await this._afterDelete(
          command as MongoNestedService.DeleteCommand<T>,
          result,
        );
      } else if (command.crud === 'delete' && !command.byId) {
        await this._afterDeleteMany(
          command as MongoNestedService.DeleteCommand<T>,
          result,
        );
      }
      return result;
    } catch (e: any) {
      Error.captureStackTrace(e, this._executeCommand);
      await this.onError?.(e, this);
      throw e;
    }
  }

  /**
   * Called before a `create` or `createOnly` operation. The base implementation does nothing; override it to validate or
   * change the command, or throw to cancel the operation.
   *
   * @remarks
   * It runs inside the interceptor chain, after the interceptors and before the service
   * document and nested filters are applied and the database command runs.
   *
   * @param command - The command information.
   */
  protected async _beforeCreate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.CreateCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called before an `update` or `updateOnly` operation. The base implementation does nothing; override it to validate or
   * change the command, or throw to cancel the operation.
   *
   * @remarks
   * It runs inside the interceptor chain, after the interceptors and before the service
   * document and nested filters are applied and the database command runs.
   *
   * @param command - The command information.
   */
  protected async _beforeUpdate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.UpdateOneCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called before an `updateMany` operation. The base implementation does nothing; override it to validate or
   * change the command, or throw to cancel the operation.
   *
   * @remarks
   * It runs inside the interceptor chain, after the interceptors and before the service
   * document and nested filters are applied and the database command runs.
   *
   * @param command - The command information.
   */
  protected async _beforeUpdateMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.UpdateManyCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called before a `delete` operation. The base implementation does nothing; override it to validate or
   * change the command, or throw to cancel the operation.
   *
   * @remarks
   * It runs inside the interceptor chain, after the interceptors and before the service
   * document and nested filters are applied and the database command runs.
   *
   * @param command - The command information.
   */
  protected async _beforeDelete(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.DeleteCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called before a `deleteMany` operation. The base implementation does nothing; override it to validate or
   * change the command, or throw to cancel the operation.
   *
   * @remarks
   * It runs inside the interceptor chain, after the interceptors and before the service
   * document and nested filters are applied and the database command runs.
   *
   * @param command - The command information.
   */
  protected async _beforeDeleteMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.DeleteCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called after a `create` or `createOnly` operation succeeds. The base implementation does nothing; override it to
   * react to the change.
   *
   * @remarks
   * It runs after the interceptors have returned. It is not called when the operation
   * throws.
   *
   * @param command - The command information.
   * @param result - The created element.
   */
  protected async _afterCreate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.CreateCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    result: PartialDTO<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called after an `update` or `updateOnly` operation succeeds. The base implementation does nothing; override it to
   * react to the change.
   *
   * @remarks
   * It runs after the interceptors have returned. It is not called when the operation
   * throws.
   *
   * @param command - The command information.
   * @param result - The updated element from `update`, or the number of matched elements
   *   from `updateOnly`.
   */
  protected async _afterUpdate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.UpdateOneCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    result?: PartialDTO<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called after an `updateMany` operation succeeds. The base implementation does nothing; override it to
   * react to the change.
   *
   * @remarks
   * It runs after the interceptors have returned. It is not called when the operation
   * throws.
   *
   * @param command - The command information.
   * @param affected - The number of matched elements.
   */
  protected async _afterUpdateMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.UpdateManyCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called after a `delete` operation succeeds. The base implementation does nothing; override it to
   * react to the change.
   *
   * @remarks
   * It runs after the interceptors have returned. It is not called when the operation
   * throws.
   *
   * @param command - The command information.
   * @param affected - The number of deleted elements (0 or 1).
   */
  protected async _afterDelete(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.DeleteCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Called after a `deleteMany` operation succeeds. The base implementation does nothing; override it to
   * react to the change.
   *
   * @remarks
   * It runs after the interceptors have returned. It is not called when the operation
   * throws.
   *
   * @param command - The command information.
   * @param affected - The number of deleted elements.
   */
  protected async _afterDeleteMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: MongoNestedService.DeleteCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }
}
