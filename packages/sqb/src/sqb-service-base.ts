import { ServiceBase } from '@opra/core';
import { SqbClient, SqbConnection } from '@sqb/connect';

const dbSessionKey = Symbol.for('db-session');

/**
 * Namespace for SqbServiceBase types and options.
 */
export namespace SqbServiceBase {
  /**
   * Options for initializing SqbServiceBase.
   */
  export interface Options extends ServiceBase.Options {
    /**
     * The SQB client or connection used by this service. Either a static
     * `SqbClient` or `SqbConnection`, or a function that receives the service
     * and returns one, for example to pick a database per request.
     */
    db?: SqbServiceBase['db'];
  }
}

/**
 * Base class for services using SQB (SQL Builder) for database operations.
 *
 * @remarks
 * It provides the database connection and transaction support. Do not extend
 * it directly; extend `SqbCollectionService` or `SqbSingletonService`.
 */
export class SqbServiceBase extends ServiceBase {
  /**
   * The SQB client or connection used by this service, or a function that
   * receives the service and returns one.
   */
  /* `_this` is not typed `this`: a `this`-typed argument made a subclass with
     an extra public member unassignable to the base class */
  db?:
    (SqbClient | SqbConnection) | ((_this: any) => SqbClient | SqbConnection);

  /**
   * Constructs a new instance.
   *
   * @param options - Options for the service.
   */
  constructor(options?: SqbServiceBase.Options) {
    super(options);
    this.db = options?.db;
  }

  /**
   * Executes the provided callback within a database transaction.
   * If a transaction is already active in the current context, the callback
   * joins it rather than starting a new one.
   *
   * @param callback - The function to execute within the transaction. It
   * receives the connection and the service itself.
   * @returns The value the callback returns.
   */
  async withTransaction<U = any>(
    callback: (connection: SqbConnection, _this: this) => U,
  ): Promise<U> {
    const ctx = this.context;
    let closeSessionOnFinish = false;
    let storedInContext = false;

    let connection: SqbConnection | undefined =
      ctx[dbSessionKey] || ctx.bundle?.[dbSessionKey];
    if (!connection) {
      /* Determine the SqbClient or SqbConnection instance */
      const db = await this.getConnection();
      if (db instanceof SqbConnection) {
        connection = db;
      } else {
        /* Acquire a connection. New connection should be at the end */
        connection = await db.acquire({ autoCommit: false });
        closeSessionOnFinish = true;
      }
      /* Store transaction connection in current context */
      ctx[dbSessionKey] = connection;
      storedInContext = true;
    }

    const oldInTransaction = connection.inTransaction;
    connection.retain();
    try {
      if (!oldInTransaction) await connection.startTransaction();
      const out = await callback(connection, this);
      if (!oldInTransaction && connection.inTransaction)
        await connection.commit();
      return out;
    } catch (e) {
      if (!oldInTransaction && connection.inTransaction)
        await connection.rollback();
      throw e;
    } finally {
      // Only the call that stored the connection removes it: a nested call
      // that joined an outer transaction leaves it for the outer callback
      if (storedInContext) delete ctx[dbSessionKey];
      /* Release connection */
      if (closeSessionOnFinish) {
        await connection.close();
      } else connection.release();
    }
  }

  /**
   * Returns the active database connection for the current context.
   *
   * @throws If no database connection is configured.
   */
  async getConnection(): Promise<SqbConnection | SqbClient> {
    const ctx = this.context;
    let db = ctx[dbSessionKey] || ctx.bundle?.[dbSessionKey];
    if (db) return db;
    db = typeof this.db === 'function' ? this.db(this) : this.db;
    if (!db) throw new Error(`Database not set!`);
    if (ctx.bundle?.transaction) {
      const connection: SqbConnection =
        db instanceof SqbConnection
          ? db
          : await db.acquire({ autoCommit: false });
      /* Start transaction */
      if (!connection.inTransaction) {
        await connection.startTransaction();
      }
      ctx.bundle![dbSessionKey] = connection;
      /* Commit or Rollback transaction after executed */
      ctx.bundle!.on('after-execute', async () => {
        delete ctx.bundle![dbSessionKey];
        try {
          if (connection.inTransaction) {
            if (ctx.bundle!.success) await connection.commit();
            else await connection.rollback();
          }
        } finally {
          await connection.close();
        }
      });
      return connection;
    }
    return db;
  }
}
