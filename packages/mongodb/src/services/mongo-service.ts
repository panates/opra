import { ComplexType, DataType, DATATYPE_METADATA } from '@opra/common';
import { ExecutionContext, ServiceBase } from '@opra/core';
import mongodb, {
  ClientSession,
  type Document,
  MongoClient,
  ObjectId,
  type TransactionOptions,
} from 'mongodb';
import type { Nullish, StrictOmit, Type } from 'ts-gems';
import type { vg } from 'valgen';
import { MongoAdapter } from '../adapter/mongo-adapter.js';

const dbInstanceKey = Symbol.for('db-instance');
const dbSessionKey = Symbol.for('db-session');

/**
 * The namespace for the MongoService, containing types and options.
 */
export namespace MongoService {
  /**
   * Options for initializing MongoService.
   */
  export interface Options extends ServiceBase.Options {
    /**
     * The MongoDB client or database instance.
     */
    db?: MongoService<any>['db'];
    /**
     * Optional MongoDB client session for transactions.
     */
    session?: MongoService<any>['session'];
    /**
     * The name of the collection.
     */
    collectionName?: MongoService<any>['collectionName'];
    /**
     * The name of the resource managed by this service.
     */
    resourceName?: MongoService<any>['resourceName'];
    /**
     * Optional common filter applied to all read/write operations.
     */
    documentFilter?: MongoService<any>['documentFilter'];
    /**
     * Optional interceptor for the service operations.
     */
    interceptor?: MongoService<any>['interceptor'];
    /**
     * Optional function to generate IDs for new documents.
     */
    idGenerator?: MongoService<any>['idGenerator'];
    /**
     * Optional scope for the service.
     */
    scope?: MongoService<any>['scope'];
    /**
     * Optional error handler.
     */
    onError?: MongoService<any>['onError'];
  }

  /**
   * Represents the CRUD operation types.
   */
  export type CrudOp = 'create' | 'read' | 'replace' | 'update' | 'delete';

  /**
   * Information about the command being executed.
   */
  export interface CommandInfo {
    /* The CRUD operation type. */
    crud: CrudOp;
    /* The method name being called. */
    method: string;
    /* Whether the operation is targeting a specific record by ID. */
    byId: boolean;
    /* The identifier of the document, if applicable. */
    documentId?: MongoAdapter.AnyId;
    /* The identifier of the nested document, if applicable. */
    nestedId?: MongoAdapter.AnyId;
    /* The input data for the operation, if applicable. */
    input?: any;
    /* The options for the operation, if applicable. */
    options?: any;
  }

  /**
   * Type definition for a document filter.
   */
  export type DocumentFilter =
    | MongoAdapter.FilterInput
    | ((
        args: CommandInfo,
        _this: MongoService<any>,
      ) =>
        | MongoAdapter.FilterInput
        | Promise<MongoAdapter.FilterInput>
        | undefined);

  /**
   * Represents options for "create" operation.
   */
  export interface CreateOptions extends mongodb.InsertOneOptions {
    /* The projection to return after creation. */
    projection?: string | string[] | Document | '*';
  }

  /**
   * Represents options for "count" operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface CountOptions<T> extends mongodb.CountOptions {
    /* Filter criteria for the count operation. */
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "delete" operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface DeleteOptions<T> extends mongodb.DeleteOptions {
    /* Filter criteria for the delete operation. */
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "deleteMany" operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface DeleteManyOptions<T> extends mongodb.DeleteOptions {
    /* Filter criteria for the delete many operation. */
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "distinct" operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface DistinctOptions<T> extends mongodb.DistinctOptions {
    /* Filter criteria for the distinct operation. */
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "exists" operation.
   *
   * @typeParam T - The type of the document.
   */
  export interface ExistsOptions<T> extends Omit<
    mongodb.CommandOperationOptions,
    'session'
  > {
    /* Filter criteria for the existence check. */
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "findOne" operation
   *
   * @typeParam T - The type of the document.
   */
  export interface FindOneOptions<T> extends StrictOmit<
    FindManyOptions<T>,
    'limit'
  > {}

  /**
   * Represents options for "findMany" operation
   *
   * @typeParam T - The type of the document.
   */
  export interface FindManyOptions<T> extends mongodb.AggregateOptions {
    filter?: MongoAdapter.FilterInput<T>;
    projection?: string | string[] | Document | '*';
    sort?: string[];
    limit?: number;
    skip?: number;
    preStages?: mongodb.Document[];
    postStages?: mongodb.Document[];
  }

  /**
   * Represents options for "replace" operation
   *
   */
  export interface ReplaceOptions<T> extends StrictOmit<
    mongodb.FindOneAndReplaceOptions,
    'projection'
  > {
    projection?: string | string[] | Document | '*';
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "update" operation
   *
   * @typeParam T - The type of the document.
   */
  export interface UpdateOneOptions<T> extends StrictOmit<
    mongodb.FindOneAndUpdateOptions,
    'projection' | 'returnDocument' | 'includeResultMetadata'
  > {
    projection?: string | string[] | Document | '*';
    filter?: MongoAdapter.FilterInput<T>;
  }

  /**
   * Represents options for "updateMany" operation
   *
   * @typeParam T - The type of the document.
   */
  export interface UpdateManyOptions<T> extends StrictOmit<
    mongodb.UpdateOptions,
    'upsert'
  > {
    filter?: MongoAdapter.FilterInput<T>;
  }
}

export interface MongoService {
  /**
   * Interceptor function for handling callback execution with provided arguments.
   * @param next - The callback function to be intercepted.
   * @param command - The arguments object containing the following properties:
   * @param _this - The reference to the current object.
   * @returns The promise that resolves to the result of the callback execution.
   */
  interceptor?(
    next: () => any,
    command: MongoService.CommandInfo,
    _this: any,
  ): Promise<any>;
}

/**
 * Class representing a MongoDB service for interacting with a collection.
 * @typeParam T - The type of the documents in the collection.
 */
export class MongoService<
  T extends mongodb.Document = mongodb.Document,
> extends ServiceBase {
  protected _dataTypeScope?: string;
  protected _dataType_: Type | string;
  protected _dataType?: ComplexType;
  protected _inputCodecs: Record<string, vg.isObject.Validator<T>> = {};
  protected _outputCodecs: Record<string, vg.isObject.Validator<T>> = {};

  /**
   * Defines comma delimited scopes for api document
   */
  scope?: string;

  /**
   * Represents the name of a collection in MongoDB
   */
  collectionName?: string | ((_this: any) => string);

  /**
   * Represents the name of a resource.
   */
  resourceName?: string | ((_this: any) => string);

  /**
   * Represents a MongoDB database object.
   */
  db?: mongodb.Db | ((_this: any) => mongodb.Db);

  /**
   * Represents a MongoDB ClientSession.
   */
  session?: mongodb.ClientSession | ((_this: any) => mongodb.ClientSession);

  /**
   * Generates a new id for new inserting Document.
   *
   */
  idGenerator?: (
    command: MongoService.CommandInfo,
    _this: any,
  ) => MongoAdapter.AnyId;

  /**
   * Callback function for handling errors.
   *
   * @param error - The error object.
   * @param _this - The context object.
   */
  onError?: (error: unknown, _this: any) => void | Promise<void>;

  /**
   * Represents a common filter function for a MongoService.
   */
  documentFilter?: MongoService.DocumentFilter | MongoService.DocumentFilter[];

  /**
   * Constructs a new instance
   *
   * @param dataType - The data type of the returning results
   * @param options - The options for the service
   */
  constructor(dataType: Type | string, options?: MongoService.Options) {
    super(options);
    this._dataType_ = dataType;
    this.db = options?.db;
    this.session = options?.session;
    this.scope = options?.scope;
    this.documentFilter = options?.documentFilter;
    this.interceptor = options?.interceptor;
    if (options?.collectionName) this.collectionName = options?.collectionName;
    else {
      if (typeof dataType === 'string') this.collectionName = dataType;
      if (typeof dataType === 'function') {
        const metadata = Reflect.getMetadata(DATATYPE_METADATA, dataType);
        if (metadata) this.collectionName = metadata.name;
      }
    }
    this.resourceName = options?.resourceName;
    this.idGenerator = options?.idGenerator;
    this.onError = options?.onError;
  }

  for<C extends ExecutionContext, P extends Partial<this>>(
    context: C | ServiceBase,
    overwriteProperties?: Nullish<P>,
    overwriteContext?: Partial<C>,
  ): this & Required<P> {
    if (overwriteProperties?.documentFilter && this.documentFilter) {
      overwriteProperties.documentFilter = [
        ...(Array.isArray(this.documentFilter)
          ? this.documentFilter
          : [this.documentFilter]),
        ...(Array.isArray(overwriteProperties?.documentFilter)
          ? overwriteProperties.documentFilter
          : [overwriteProperties.documentFilter]),
      ];
    }
    return super.for(context, overwriteProperties, overwriteContext);
  }

  /**
   * Retrieves the collection name.
   *
   * @returns The collection name.
   * @throws {@link Error} If the collection name is not defined.
   */
  getCollectionName(): string {
    const out =
      typeof this.collectionName === 'function'
        ? this.collectionName(this)
        : this.collectionName;
    if (out) return out;
    throw new Error('collectionName is not defined');
  }

  /**
   * Retrieves the resource name.
   *
   * @returns The resource name.
   * @throws {@link Error} If the resource name is not defined.
   */
  getResourceName(): string {
    const out =
      typeof this.resourceName === 'function'
        ? this.resourceName(this)
        : this.resourceName || this.getCollectionName();
    if (out) return out;
    throw new Error('resourceName is not defined');
  }

  /**
   * Retrieves the OPRA data type.
   *
   * @throws {@link NotAcceptableError} If the data type is not a ComplexType.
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
   * Executes the provided function within a transaction.
   *
   * @param callback - The function to be executed within the transaction.
   * @param options - Optional options for the transaction.
   */
  async withTransaction<U = any>(
    callback: (session: ClientSession, _this: this) => U,
    options?: TransactionOptions,
  ): Promise<U> {
    const ctx = this.context;
    let closeSessionOnFinish = false;

    const dbInstance = this.getDatabase();
    let session = this.getSession();
    if (!session) {
      const client = (dbInstance as any).client as MongoClient;
      session = client.startSession();
      ctx[dbSessionKey] = session;
      closeSessionOnFinish = true;
    }

    const oldInTransaction = session.inTransaction();
    try {
      if (!oldInTransaction) session.startTransaction(options);
      const out = await callback(session, this);
      if (!oldInTransaction && session.inTransaction())
        await session.commitTransaction();
      return out;
    } catch (e) {
      if (!oldInTransaction && session.inTransaction())
        await session.abortTransaction();
      throw e;
    } finally {
      delete ctx[dbInstanceKey];
      delete ctx[dbSessionKey];
      if (closeSessionOnFinish) {
        await session.endSession();
      }
    }
  }

  /**
   * Retrieves the database connection.
   *
   * @throws {@link Error} If the context or database is not set.
   */
  protected getDatabase(): mongodb.Db {
    const ctx = this.context;
    let dbInstance: mongodb.Db | undefined =
      ctx[dbInstanceKey] || ctx.bundle?.[dbInstanceKey];
    if (dbInstance) return dbInstance;
    dbInstance = typeof this.db === 'function' ? this.db(this) : this.db;
    if (dbInstance) {
      if (ctx.bundle?.transaction) {
        ctx.bundle[dbInstanceKey] = dbInstance;
      }
      return dbInstance;
    }
    throw new Error(`Database not set!`);
  }

  /**
   * Retrieves the MongoClient.
   *
   * @throws {@link Error} If the context or database is not set.
   */
  protected getDBClient(): MongoClient {
    const dbInstance = this.getDatabase();
    return (dbInstance as any).client as MongoClient;
  }

  /**
   * Retrieves the database session.
   *
   * @throws {@link Error} If the context or database is not set.
   */
  protected getSession(): mongodb.ClientSession | undefined {
    const ctx = this.context;
    let session: mongodb.ClientSession | undefined =
      ctx[dbSessionKey] || ctx.bundle?.[dbSessionKey];
    if (session) return session;
    session =
      typeof this.session === 'function' ? this.session(this) : this.session;
    if (session) return session;
    if (ctx.bundle?.transaction) {
      const dbInstance = this.getDatabase();
      const client = (dbInstance as any).client as MongoClient;
      session = client.startSession();
      ctx.bundle[dbSessionKey] = session;
      /* Commit or Rollback transaction after executed */
      ctx.bundle!.on('after-execute', async () => {
        try {
          if (session!.inTransaction()) {
            if (ctx.bundle!.success) await session!.commitTransaction();
            else await session!.abortTransaction();
          }
        } finally {
          delete ctx.bundle![dbInstanceKey];
          delete ctx.bundle![dbSessionKey];
          await session!.endSession();
        }
      });
    }
    return session;
  }

  /**
   * Retrieves a MongoDB collection from the given database.
   *
   * @param db - The MongoDB database.
   */
  protected async getCollection(
    db: mongodb.Db,
  ): Promise<mongodb.Collection<T>> {
    return db.collection<T>(this.getCollectionName());
  }

  /**
   * Generates an ID.
   *
   * @returns The generated ID.
   */
  protected _generateId(command: MongoService.CommandInfo): MongoAdapter.AnyId {
    return typeof this.idGenerator === 'function'
      ? this.idGenerator(command, this)
      : new ObjectId();
  }

  /**
   * Retrieves the common filter used for querying documents.
   * This method is mostly used for security issues like securing multi-tenant applications.
   *
   * @returns The common filter or a Promise
   * that resolves to the common filter, or undefined if not available.
   */
  protected _getDocumentFilter(
    command: MongoService.CommandInfo,
  ): MongoAdapter.FilterInput | Promise<MongoAdapter.FilterInput> | undefined {
    const commonFilter = Array.isArray(this.documentFilter)
      ? this.documentFilter
      : [this.documentFilter];
    const mapped = commonFilter.map(f =>
      typeof f === 'function' ? f(command, this) : f,
    );
    return mapped.length > 1 ? MongoAdapter.prepareFilter(mapped) : mapped[0];
  }

  protected async _executeCommand(
    command: MongoService.CommandInfo,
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
        if (!(proto instanceof MongoService)) break;
      }
      return commandFn();
    };
    try {
      return await next();
    } catch (e: any) {
      Error.captureStackTrace(e, this._executeCommand);
      await this.onError?.(e, this);
      throw e;
    }
  }

  /**
   * Retrieves the codec for the specified operation.
   *
   * @param operation - The operation to retrieve the encoder for. Valid values are 'create' and 'update'.
   */
  protected _getInputCodec(operation: string): vg.isObject.Validator<T> {
    const dataType = this.dataType;
    const cacheKey =
      operation + (this._dataTypeScope ? ':' + this._dataTypeScope : '');
    let validator = this._inputCodecs[cacheKey];
    if (validator) return validator;
    const options: DataType.GenerateCodecOptions = {
      projection: '*',
      scope: this._dataTypeScope,
      ignoreReadonlyFields: true,
    };
    if (operation === 'update') {
      options.partial = 'deep';
      options.allowPatchOperators = true;
      options.keepKeyFields = true;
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
   * Retrieves the codec.
   */
  protected _getOutputCodec(operation: string): vg.isObject.Validator<T> {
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
    const dataType = this.dataType;
    validator = dataType.generateCodec(
      'decode',
      options,
    ) as vg.isObject.Validator<T>;
    this._outputCodecs[cacheKey] = validator;
    return validator;
  }
}
