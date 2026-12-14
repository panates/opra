import { omitNullish } from '@jsopen/objects';
import { ComplexType, DataType, InternalServerError } from '@opra/common';
import { ExecutionContext, ServiceBase } from '@opra/core';
import { sql, SqlElement } from '@sqb/builder';
import { EntityMetadata, Repository } from '@sqb/connect';
import type {
  Nullish,
  PartialDTO,
  PatchDTO,
  RequiredSome,
  StrictOmit,
  Type,
} from 'ts-gems';
import { isNotNullish, vg } from 'valgen';
import { SQBAdapter } from './sqb-adapter.js';
import { SqbServiceBase } from './sqb-service-base.js';

/**
 * Namespace containing types and options for SqbEntityService.
 */
export namespace SqbEntityService {
  /**
   * Configuration options for SqbEntityService.
   */
  export interface Options extends SqbServiceBase.Options {
    /**
     * The resource name used in error messages, such as the one
     * `ResourceNotAvailableError` reports. A string, or a function that returns
     * one. When unset, the name of the data type is used.
     */
    resourceName?: SqbEntityService<any>['resourceName'];
    /**
     * Called whenever a command throws, before the error is rethrown. Use it to
     * log or report errors.
     */
    onError?: SqbEntityService<any>['onError'];
    /**
     * Filter, or list of filters, applied to every read and write operation
     * together with the filter of the call. See `CommonFilter`.
     */
    commonFilter?: SqbEntityService<any>['commonFilter'];
    /**
     * Function that wraps every operation of the service. It receives a `next`
     * function that runs the operation, the `CommandInfo` and the service. Use
     * it for logging, tracing or access control.
     */
    interceptor?: SqbEntityService<any>['interceptor'];
    /**
     * Comma-delimited scopes used to select the API document the data type is
     * read from.
     */
    scope?: SqbEntityService<any>['scope'];
  }

  /**
   * The CRUD operation types: `'create'`, `'read'`, `'update'` and `'delete'`.
   */
  export type CrudOp = 'create' | 'read' | 'update' | 'delete';

  /**
   * Describes the operation being executed. The service passes it to the
   * interceptor, to `onError`, to the lifecycle hooks and to a `CommonFilter`
   * function.
   */
  export interface CommandInfo {
    /** The CRUD operation type. */
    crud: SqbEntityService.CrudOp;
    /**
     * The name of the public method that was called, such as `'create'`,
     * `'findMany'`, `'updateOnly'` or `'deleteMany'`.
     */
    method: string;
    /**
     * `true` if the operation targets one record by its id, `false` if it
     * works on the records that match a filter.
     */
    byId: boolean;
    /** The id of the target record, when `byId` is `true`. */
    documentId?: SQBAdapter.IdOrIds;
    /** The input data of a create or update operation. */
    input?: Record<string, any>;
    /** The options passed to the method. */
    options?: Record<string, any>;
  }

  /**
   * A filter the service applies to every operation, together with the filter
   * of the call. It is either a static `SQBAdapter.FilterInput` or a function
   * that receives the `CommandInfo` and the service and returns one (or a
   * promise of one) for each call. Returning `undefined` adds no filter. Use
   * it for multi-tenant isolation, soft delete and similar rules.
   *
   * @example
   * ```ts
   * const service = new SqbCollectionService(Customer, {
   *   commonFilter: [
   *     { deleted: false },
   *     command => (command.crud === 'read' ? undefined : { locked: false }),
   *   ],
   * });
   * ```
   */
  export type CommonFilter =
    | SQBAdapter.FilterInput
    | ((
        args: SqbEntityService.CommandInfo,
        _this: SqbEntityService<any>,
      ) =>
        SQBAdapter.FilterInput | Promise<SQBAdapter.FilterInput> | undefined);

  /**
   * Options for the `create` and `createOnly` operations. `projection` selects
   * the fields `create` returns.
   */
  export interface CreateOptions extends Repository.CreateOptions {}

  /** Options for the `count` operation. */
  export interface CountOptions extends StrictOmit<
    Repository.CountOptions,
    'filter'
  > {
    /**
     * Filter for the records to count. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.CountOptions['filter'] | string;
  }

  /** Options for the `delete` operation. */
  export interface DeleteOptions extends StrictOmit<
    Repository.DeleteOptions,
    'filter'
  > {
    /**
     * Extra filter the record must match to be deleted. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.DeleteOptions['filter'] | string;
  }

  /** Options for the `deleteMany` operation. */
  export interface DeleteManyOptions extends StrictOmit<
    Repository.DeleteManyOptions,
    'filter'
  > {
    /**
     * Filter for the records to delete. Without a filter every record is
     * deleted. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.DeleteManyOptions['filter'] | string;
  }

  /** Options for the `exists`, `existsOne` and `assert` operations. */
  export interface ExistsOptions extends StrictOmit<
    Repository.ExistsOptions,
    'filter'
  > {
    /**
     * Filter the record must match. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.ExistsOptions['filter'] | string;
  }

  /**
   * Options for the `findOne`, `findById` and `get` operations. Supports
   * `projection` and `sort` as well; in `sort` a leading `-` sorts descending.
   */
  export interface FindOneOptions extends StrictOmit<
    Repository.FindOneOptions,
    'filter' | 'offset'
  > {
    /**
     * Filter the record must match. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.FindOneOptions['filter'] | string;
    /** Number of matching records to skip before the one returned. */
    skip?: number;
  }

  /**
   * Options for the `findMany` and `findManyWithCount` operations.
   *
   * @remarks
   * Inherited options include `projection`, `sort` and `limit`. In `sort`, a
   * leading `-` sorts descending, for example `['-createdAt', 'name']`. When
   * `limit` is not given, `SqbCollectionService.defaultLimit` is used; when
   * that is unset too, every matching record is returned.
   */
  export interface FindManyOptions extends StrictOmit<
    Repository.FindManyOptions,
    'filter' | 'offset'
  > {
    /**
     * Filter for the records to return. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.FindManyOptions['filter'] | string;
    /** Number of matching records to skip, for paging. */
    skip?: number;
  }

  /**
   * Options for the `update` and `updateOnly` operations. `projection`
   * selects the fields `update` returns.
   */
  export interface UpdateOneOptions extends StrictOmit<
    Repository.UpdateOptions,
    'filter'
  > {
    /**
     * Extra filter the record must match to be updated. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.UpdateOptions['filter'] | string;
  }

  /** Options for the `updateMany` operation. */
  export interface UpdateManyOptions extends StrictOmit<
    Repository.UpdateManyOptions,
    'filter'
  > {
    /**
     * Filter for the records to update. Without a filter every record is
     * updated. A string is parsed as an OPRA filter expression. It is combined with `commonFilter` by AND.
     */
    filter?: Repository.UpdateManyOptions['filter'] | string;
  }

  /**
   * The command of the `create` and `createOnly` operations. `input` holds the
   * data of the new record.
   */
  export interface CreateCommand<T> extends StrictOmit<
    RequiredSome<CommandInfo, 'input'>,
    'documentId'
  > {
    crud: 'create';
    input: PartialDTO<T>;
    options?: CreateOptions;
  }

  /** The command of the `count` operation. */
  export interface CountCommand extends StrictOmit<
    CommandInfo,
    'documentId' | 'input'
  > {
    crud: 'read';
    options?: CountOptions;
  }

  /**
   * The command of the `delete` operation. `documentId` holds the id of the
   * record to delete.
   */
  export interface DeleteOneCommand extends StrictOmit<CommandInfo, 'input'> {
    crud: 'delete';
    options?: DeleteOptions;
  }

  /** The command of the `deleteMany` operation. */
  export interface DeleteManyCommand extends StrictOmit<CommandInfo, 'input'> {
    crud: 'delete';
    options?: DeleteManyOptions;
  }

  /** The command of the `exists` and `existsOne` operations. */
  export interface ExistsCommand extends StrictOmit<CommandInfo, 'input'> {
    crud: 'read';
    options?: ExistsOptions;
  }

  /** The command of the `findById` and `findOne` operations. */
  export interface FindOneCommand extends StrictOmit<CommandInfo, 'input'> {
    crud: 'read';
    options?: FindOneOptions;
  }

  /** The command of the `findMany` operation. */
  export interface FindManyCommand extends StrictOmit<CommandInfo, 'input'> {
    crud: 'read';
    options?: FindManyOptions;
  }

  /**
   * The command of the `update` and `updateOnly` operations. `documentId`
   * holds the id of the record and `input` the patch to apply.
   */
  export interface UpdateOneCommand<T> extends CommandInfo {
    crud: 'update';
    input: PatchDTO<T, SqlElement>;
    options?: UpdateOneOptions;
  }

  /**
   * The command of the `updateMany` operation. `input` holds the patch to
   * apply to every matching record.
   */
  export interface UpdateManyCommand<T> extends CommandInfo {
    crud: 'update';
    input: PatchDTO<T, SqlElement>;
    options?: UpdateManyOptions;
  }
}

export interface SqbEntityService {
  /**
   * Optional interceptor that wraps every command execution.
   *
   * @param next - Calls the next interceptor or the actual command handler.
   * @param command - Metadata describing the current operation.
   * @param _this - Reference to the service instance.
   * @returns The result of the command execution.
   */
  interceptor?(
    next: () => any,
    command: SqbEntityService.CommandInfo,
    _this: any,
  ): Promise<any>;
}

/**
 * Base service providing CRUD operations over an SQB entity.
 *
 * @remarks
 * It sits between `SqbServiceBase`, which provides the connection and
 * transaction support, and the concrete services. Every operation runs as a
 * command: the interceptors run first, then the `_before*` hook, the
 * operation itself and the `_after*` hook. If the command throws, `onError`
 * is called and the error is rethrown.
 *
 * Do not extend this class directly. Extend `SqbCollectionService` or
 * `SqbSingletonService` instead.
 *
 * @typeParam T - The entity type managed by this service
 */
export class SqbEntityService<
  T extends object = object,
> extends SqbServiceBase {
  protected _dataTypeScope?: string;
  protected _dataType_: Type | string;
  protected _dataType?: ComplexType;
  protected _dataTypeClass?: Type;
  protected _entityMetadata?: EntityMetadata;
  protected _inputCodecs: Record<string, vg.isObject.Validator<T>> = {};
  protected _outputCodecs: Record<string, vg.isObject.Validator<T>> = {};

  /**
   * Comma-delimited scopes used to filter the API document.
   */
  scope?: string;

  /**
   * Override for the resource name exposed in error messages and API metadata.
   * Accepts a static string or a function that receives the service and
   * returns one.
   */
  resourceName?: string | ((_this: any) => string);

  /**
   * Filter(s) automatically applied to every query for this service.
   * Useful for multi-tenant isolation or other cross-cutting constraints.
   */
  commonFilter?:
    SqbEntityService.CommonFilter | SqbEntityService.CommonFilter[];

  /**
   * Called whenever a command throws. Useful for logging or transforming errors.
   *
   * @param error - The thrown error.
   * @param command - The service command during which the error was thrown.
   * @param _this - The service instance.
   */
  onError?: (
    error: unknown,
    command: SqbEntityService.CommandInfo,
    _this: any,
  ) => void | Promise<void>;

  /**
   * Constructs a new instance.
   *
   * @param dataType - The entity class or its registered name.
   * @param options - Options for the service.
   */
  constructor(dataType: Type<T> | string, options?: SqbEntityService.Options) {
    super(options);
    this._dataType_ = dataType;
    this.resourceName = options?.resourceName;
    this.commonFilter = options?.commonFilter;
    this.interceptor = options?.interceptor;
    this.scope = options?.scope;
    this.onError = options?.onError;
  }

  /**
   * Returns the resolved OPRA `ComplexType` for this service's entity.
   *
   * @throws If the data type is not registered as a `ComplexType`.
   */
  get dataType(): ComplexType {
    if (this._dataType && this._dataTypeScope !== this.scope)
      this._dataType = undefined;
    if (!this._dataType)
      this._dataType = this.context.__docNode.getComplexType(this._dataType_);
    this._dataTypeScope = this.scope;
    return this._dataType;
  }

  /**
   * Returns the constructor class of the entity data type.
   *
   * @throws If the data type is not registered as a `ComplexType`.
   */
  get dataTypeClass(): Type {
    if (!this._dataTypeClass) this._dataTypeClass = this.entityMetadata.ctor;
    return this._dataTypeClass;
  }

  /**
   * Returns the SQB `EntityMetadata` for the entity class.
   *
   * @throws If the class is not decorated with `@Entity()`.
   */
  get entityMetadata(): EntityMetadata {
    if (!this._entityMetadata) {
      const t = this.dataType.ctor!;
      const metadata = EntityMetadata.get(t);
      if (!metadata)
        throw new TypeError(
          `Class (${t}) is not decorated with $Entity() decorator`,
        );
      this._entityMetadata = metadata;
    }
    return this._entityMetadata!;
  }

  for<C extends ExecutionContext, P extends Partial<this>>(
    context: C | ServiceBase,
    overwriteProperties?: Nullish<P>,
    overwriteContext?: Partial<C>,
  ): this & Required<P> {
    if (overwriteProperties?.commonFilter && this.commonFilter) {
      overwriteProperties.commonFilter = [
        ...(Array.isArray(this.commonFilter)
          ? this.commonFilter
          : [this.commonFilter]),
        ...(Array.isArray(overwriteProperties?.commonFilter)
          ? overwriteProperties.commonFilter
          : [overwriteProperties.commonFilter]),
      ];
    }
    return super.for(context, overwriteProperties, overwriteContext);
  }

  /**
   * Returns the resource name used in error messages and API metadata.
   *
   * @throws If neither `resourceName` nor the data type name is available.
   */
  getResourceName(): string {
    const out =
      typeof this.resourceName === 'function'
        ? this.resourceName(this)
        : this.resourceName || this.dataType.name;
    if (out) return out;
    throw new Error('resourceName is not defined');
  }

  /**
   * Returns the input codec for the given operation (e.g. `'create'`, `'update'`).
   *
   * @param operation - The operation name.
   */
  getInputCodec(operation: string): vg.isObject.Validator<T> {
    const dataType = this.dataType;
    const cacheKey =
      operation + (this._dataTypeScope ? ':' + this._dataTypeScope : '');
    let validator = this._inputCodecs[cacheKey];
    if (validator) return validator;
    const options: DataType.GenerateCodecOptions = {
      projection: '*',
      scope: this._dataTypeScope,
      fieldHook: (_, __, defaultGenerator) => {
        return vg.oneOf([defaultGenerator(), vg.isInstanceOf(SqlElement)]);
      },
      ignoreReadonlyFields: true,
    };
    if (operation === 'update') {
      options.partial = 'deep';
      options.allowNullOptionals = true;
    }
    validator = dataType.generateCodec(
      'decode',
      options,
    ) as vg.isObject.Validator<T>;
    this._inputCodecs[cacheKey] = validator;
    return validator;
  }

  /**
   * Returns the output codec for the given operation.
   *
   * @param operation - The operation name.
   */
  getOutputCodec(operation: string): vg.isObject.Validator<T> {
    const dataType = this.dataType;
    const cacheKey =
      operation + (this._dataTypeScope ? ':' + this._dataTypeScope : '');
    let validator = this._outputCodecs[cacheKey];
    if (validator) return validator;
    const options: DataType.GenerateCodecOptions = {
      projection: '*',
      partial: 'deep',
      scope: this._dataTypeScope,
      ignoreWriteonlyFields: true,
    };
    validator = dataType.generateCodec(
      'decode',
      options,
    ) as vg.isObject.Validator<T>;
    this._outputCodecs[cacheKey] = validator;
    return validator;
  }

  /**
   * Inserts a new record into the database and returns the created document.
   *
   * @param command - The create command.
   * @returns The created document.
   */
  protected async _create(
    command: SqbEntityService.CreateCommand<T>,
  ): Promise<PartialDTO<T>> {
    const { input, options } = command;
    isNotNullish(command.input, { label: 'input' });
    const inputCodec = this.getInputCodec('create');
    const outputCodec = this.getOutputCodec('create');
    const data = inputCodec(omitNullish(input));
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    const out = await repo.create(data, options);
    if (out) return outputCodec(out);
    throw new InternalServerError(
      `Unknown error while creating document for "${this.getResourceName()}"`,
    );
  }

  /**
   * Inserts a new record into the database without returning it.
   *
   * @param command - The create command.
   */
  protected async _createOnly(
    command: SqbEntityService.CreateCommand<T>,
  ): Promise<any> {
    const { input, options } = command;
    isNotNullish(command.input, { label: 'input' });
    const inputCodec = this.getInputCodec('create');
    const data = inputCodec(input);
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    return await repo.createOnly(data, options);
  }

  /**
   * Returns the count of records matching the command options.
   *
   * @param command - The count command.
   */
  protected async _count(
    command: SqbEntityService.CountCommand,
  ): Promise<number> {
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return this._dbCount({ ...command.options, filter });
  }

  /**
   * Deletes the record identified by `command.documentId`.
   *
   * @param command - The delete command.
   * @returns The number of records deleted.
   */
  protected async _delete(
    command: SqbEntityService.DeleteOneCommand,
  ): Promise<number> {
    isNotNullish(command.documentId, { label: 'documentId' });
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return this._dbDelete(command.documentId!, { ...command.options, filter });
  }

  /**
   * Deletes all records matching the command filter.
   *
   * @param command - The deleteMany command.
   * @returns The number of records deleted.
   */
  protected async _deleteMany(
    command: SqbEntityService.DeleteManyCommand,
  ): Promise<number> {
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return await this._dbDeleteMany({ ...command.options, filter });
  }

  /**
   * Checks whether the record identified by `command.documentId` exists.
   *
   * @param command - The exists command.
   */
  protected async _exists(
    command: SqbEntityService.ExistsCommand,
  ): Promise<boolean> {
    isNotNullish(command.documentId, { label: 'documentId' });
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return await this._dbExists(command.documentId!, {
      ...command.options,
      filter,
    });
  }

  /**
   * Checks whether any record matching the command filter exists.
   *
   * @param command - The existsOne command.
   */
  protected async _existsOne(
    command: SqbEntityService.ExistsCommand,
  ): Promise<boolean> {
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return await this._dbExistsOne({ ...command.options, filter });
  }

  /**
   * Finds the record identified by `command.documentId`.
   *
   * @param command - The findById command.
   * @returns The found record, or `undefined` if not found.
   */
  protected async _findById(
    command: SqbEntityService.FindOneCommand,
  ): Promise<PartialDTO<T> | undefined> {
    isNotNullish(command.documentId, { label: 'documentId' });
    const decode = this.getOutputCodec('find');
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    const out = await this._dbFindById(command.documentId!, {
      ...command.options,
      filter,
    });
    return out ? (decode(out) as PartialDTO<T>) : undefined;
  }

  /**
   * Finds the first record matching the command filter.
   *
   * @param command - The findOne command.
   * @returns The found record, or `undefined` if not found.
   */
  protected async _findOne(
    command: SqbEntityService.FindOneCommand,
  ): Promise<PartialDTO<T> | undefined> {
    const decode = this.getOutputCodec('find');
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    const out = await this._dbFindOne({ ...command.options, filter });
    return out ? (decode(out) as PartialDTO<T>) : undefined;
  }

  /**
   * Finds all records matching the command filter.
   *
   * @param command - The findMany command.
   * @returns An array of matching records.
   */
  protected async _findMany(
    command: SqbEntityService.FindManyCommand,
  ): Promise<PartialDTO<T>[]> {
    const decode = this.getOutputCodec('find');
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    const out: any[] = await this._dbFindMany({ ...command.options, filter });
    if (out?.length) {
      return out.map(x => decode(x)) as any;
    }
    return out;
  }

  /**
   * Updates the record identified by `command.documentId` and returns it.
   *
   * @param command - The update command.
   * @returns The updated record, or `undefined` if not found.
   */
  protected async _update(
    command: SqbEntityService.UpdateOneCommand<T>,
  ): Promise<PartialDTO<T> | undefined> {
    isNotNullish(command.documentId, { label: 'documentId' });
    isNotNullish(command.input, { label: 'input' });
    const { documentId, input, options } = command;
    const inputCodec = this.getInputCodec('update');
    const data: any = inputCodec(input);
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    const out = await this._dbUpdate(documentId!, data, { ...options, filter });
    const outputCodec = this.getOutputCodec('update');
    if (out) return outputCodec(out);
  }

  /**
   * Updates the record identified by `command.documentId` without returning it.
   *
   * @param command - The updateOnly command.
   * @returns The number of records modified.
   */
  protected async _updateOnly(
    command: SqbEntityService.UpdateOneCommand<T>,
  ): Promise<number> {
    isNotNullish(command.documentId, { label: 'documentId' });
    isNotNullish(command.input, { label: 'input' });
    const { documentId, input, options } = command;
    const inputCodec = this.getInputCodec('update');
    const data: any = inputCodec(input);
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return await this._dbUpdateOnly(documentId!, data, { ...options, filter });
  }

  /**
   * Updates all records matching the command filter.
   *
   * @param command - The updateMany command.
   * @returns The number of records modified.
   */
  protected async _updateMany(
    command: SqbEntityService.UpdateOneCommand<T>,
  ): Promise<number> {
    isNotNullish(command.input, { label: 'input' });
    const inputCodec = this.getInputCodec('update');
    const data: any = inputCodec(command.input);
    const filter = command.options?.filter
      ? SQBAdapter.prepareFilter(command.options.filter)
      : undefined;
    return await this._dbUpdateMany(data, { ...command.options, filter });
  }

  /**
   * Acquires a connection and performs `Repository.create`.
   *
   * @param input - The document to insert.
   * @param options - Optional settings.
   */
  protected async _dbCreate(
    input: PartialDTO<T>,
    options?: Repository.CreateOptions,
  ): Promise<PartialDTO<T>> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    return await repo.create(input as any, options);
  }

  /**
   * Acquires a connection and performs `Repository.count`.
   *
   * @param options - Optional settings.
   */
  protected async _dbCount(options?: Repository.CountOptions): Promise<number> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.count(options);
  }

  /**
   * Acquires a connection and performs `Repository.delete`.
   *
   * @param id - The key field value identifying the record.
   * @param options - Optional settings.
   */
  protected async _dbDelete(
    id: SQBAdapter.IdOrIds,
    options?: Repository.DeleteOptions,
  ): Promise<number> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return (await repo.delete(id, options)) ? 1 : 0;
  }

  /**
   * Acquires a connection and performs `Repository.deleteMany`.
   *
   * @param options - Optional settings.
   */
  protected async _dbDeleteMany(
    options?: Repository.DeleteManyOptions,
  ): Promise<number> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.deleteMany(options);
  }

  /**
   * Acquires a connection and performs `Repository.exists`.
   *
   * @param id - The key field value identifying the record.
   * @param options - Optional settings.
   */
  protected async _dbExists(
    id: SQBAdapter.IdOrIds,
    options?: Repository.ExistsOptions,
  ): Promise<boolean> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.exists(id, options);
  }

  /**
   * Acquires a connection and performs `Repository.existsOne`.
   *
   * @param options - Optional settings.
   */
  protected async _dbExistsOne(
    options?: Repository.ExistsOptions,
  ): Promise<boolean> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.existsOne(options);
  }

  /**
   * Acquires a connection and performs `Repository.findById`.
   *
   * @param id - The key field value identifying the record.
   * @param options - Optional settings.
   */
  protected async _dbFindById(
    id: SQBAdapter.IdOrIds,
    options?: Repository.FindOptions,
  ): Promise<PartialDTO<T> | undefined> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.findById(id, options);
  }

  /**
   * Acquires a connection and performs `Repository.findOne`.
   *
   * @param options - Optional settings.
   */
  protected async _dbFindOne(
    options?: StrictOmit<Repository.FindOneOptions, 'offset'> & {
      skip?: number;
    },
  ): Promise<PartialDTO<T> | undefined> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.findOne({ ...options, offset: options?.skip });
  }

  /**
   * Acquires a connection and performs `Repository.findMany`.
   *
   * @param options - Optional settings.
   */
  protected async _dbFindMany(
    options?: StrictOmit<Repository.FindManyOptions, 'offset'> & {
      skip?: number;
    },
  ): Promise<PartialDTO<T>[]> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.findMany({ ...options, offset: options?.skip });
  }

  /**
   * Acquires a connection and performs `Repository.update`.
   *
   * @param id - The key field value identifying the record.
   * @param data - The update values.
   * @param options - Optional settings.
   */
  protected async _dbUpdate(
    id: SQBAdapter.IdOrIds,
    data: PatchDTO<T>,
    options?: Repository.UpdateOptions,
  ): Promise<PartialDTO<T> | undefined> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.update(id, data, options);
  }

  /**
   * Acquires a connection and performs `Repository.updateOnly`.
   *
   * @param id - The key field value identifying the record.
   * @param data - The update values.
   * @param options - Optional settings.
   */
  protected async _dbUpdateOnly(
    id: SQBAdapter.IdOrIds,
    data: PatchDTO<T>,
    options?: Repository.UpdateOptions,
  ): Promise<number> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return (await repo.updateOnly(id, data, options)) ? 1 : 0;
  }

  /**
   * Acquires a connection and performs `Repository.updateMany`.
   *
   * @param data - The update values.
   * @param options - Optional settings.
   */
  protected async _dbUpdateMany(
    data: PatchDTO<T>,
    options?: Repository.UpdateManyOptions,
  ): Promise<number> {
    const conn = await this.getConnection();
    const repo = conn.getRepository(this.dataTypeClass);
    if (options?.filter)
      options.filter = SQBAdapter.prepareFilter(options.filter);
    return await repo.updateMany(data as any, options);
  }

  /**
   * Builds the common filter for the given command.
   * Used primarily for multi-tenant isolation and similar cross-cutting concerns.
   *
   * @returns The resolved filter input, or `undefined` if none is configured.
   */
  protected _getCommonFilter(
    command: SqbEntityService.CommandInfo,
  ): SQBAdapter.FilterInput | Promise<SQBAdapter.FilterInput> | undefined {
    const commonFilter = Array.isArray(this.commonFilter)
      ? this.commonFilter
      : [this.commonFilter];
    const mapped = commonFilter.map(f =>
      typeof f === 'function' ? f(command, this) : f,
    );
    return mapped.length > 1 ? sql.And(...mapped) : mapped[0];
  }

  protected async _executeCommand(
    command: SqbEntityService.CommandInfo,
    commandFn: () => any,
  ): Promise<any> {
    let proto: any;
    const next = async () => {
      proto = proto ? Object.getPrototypeOf(proto) : this;
      while (proto) {
        if (
          proto.interceptor &&
          Object.prototype.hasOwnProperty.call(proto, 'interceptor')
        ) {
          return await proto.interceptor.call(this, next, command, this);
        }
        proto = Object.getPrototypeOf(proto);
        if (!(proto instanceof SqbEntityService)) break;
      }
      /* Call before[X] hooks */
      if (command.crud === 'create')
        await this._beforeCreate(command as SqbEntityService.CreateCommand<T>);
      else if (command.crud === 'update' && command.byId) {
        await this._beforeUpdate(
          command as SqbEntityService.UpdateOneCommand<T>,
        );
      } else if (command.crud === 'update' && !command.byId) {
        await this._beforeUpdateMany(
          command as SqbEntityService.UpdateOneCommand<T>,
        );
      } else if (command.crud === 'delete' && command.byId) {
        await this._beforeDelete(command as SqbEntityService.DeleteOneCommand);
      } else if (command.crud === 'delete' && !command.byId) {
        await this._beforeDeleteMany(
          command as SqbEntityService.DeleteManyCommand,
        );
      }
      /* Call command function */
      return commandFn();
    };
    try {
      const result = await next();
      /* Call after[X] hooks */
      if (command.crud === 'create')
        await this._afterCreate(
          command as SqbEntityService.CreateCommand<T>,
          result,
        );
      else if (command.crud === 'update' && command.byId) {
        await this._afterUpdate(
          command as SqbEntityService.UpdateOneCommand<T>,
          result,
        );
      } else if (command.crud === 'update' && !command.byId) {
        await this._afterUpdateMany(
          command as SqbEntityService.UpdateOneCommand<T>,
          result,
        );
      } else if (command.crud === 'delete' && command.byId) {
        await this._afterDelete(
          command as SqbEntityService.DeleteOneCommand,
          result,
        );
      } else if (command.crud === 'delete' && !command.byId) {
        await this._afterDeleteMany(
          command as SqbEntityService.DeleteManyCommand,
          result,
        );
      }
      return result;
    } catch (e: any) {
      Error.captureStackTrace(e, this._executeCommand);
      await this.onError?.(e, command, this);
      throw e;
    }
  }

  /**
   * Runs before a `create` or `createOnly` command, after the interceptors and before the record is inserted.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The create command. The hook may change its `input`.
   */
  protected async _beforeCreate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.CreateCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs before an `update` or `updateOnly` command, after the interceptors and before the record is updated.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The update command. The hook may change its `input`.
   */
  protected async _beforeUpdate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.UpdateOneCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs before an `updateMany` command, after the interceptors and before the records are updated.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The updateMany command. The hook may change its `input`.
   */
  protected async _beforeUpdateMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.UpdateManyCommand<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs before a `delete` command, after the interceptors and before the record is deleted.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The delete command.
   */
  protected async _beforeDelete(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.DeleteOneCommand,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs before a `deleteMany` command, after the interceptors and before the records are deleted.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The deleteMany command.
   */
  protected async _beforeDeleteMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.DeleteManyCommand,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs after a `create` or `createOnly` command succeeds.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The create command.
   * @param result - The created record. For `createOnly` it is the value that method returns.
   */
  protected async _afterCreate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.CreateCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    result: PartialDTO<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs after an `update` or `updateOnly` command succeeds.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The update command.
   * @param result - For `update`, the updated record, or `undefined` if none matched. For `updateOnly`, the number of updated records.
   */
  protected async _afterUpdate(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.UpdateOneCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    result?: PartialDTO<T>,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs after an `updateMany` command succeeds.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The updateMany command.
   * @param affected - The number of updated records.
   */
  protected async _afterUpdateMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.UpdateManyCommand<T>,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs after a `delete` command succeeds.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The delete command.
   * @param affected - The number of deleted records.
   */
  protected async _afterDelete(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.DeleteOneCommand,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }

  /**
   * Runs after a `deleteMany` command succeeds.
   * The base implementation does nothing; override it to add behaviour.
   *
   * @param command - The deleteMany command.
   * @param affected - The number of deleted records.
   */
  protected async _afterDeleteMany(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    command: SqbEntityService.DeleteManyCommand,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    affected: number,
  ): Promise<void> {
    // Do nothing
  }
}
