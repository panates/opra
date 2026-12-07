/**
 * Metadata key for marking controllers or methods as public.
 *
 * `@Public()` sets this key to `true`. Authentication guards read it to skip
 * authentication.
 *
 * @example
 * ```ts
 * import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
 * import { Reflector } from '@nestjs/core';
 * import { IS_PUBLIC_KEY } from '@opra/nestjs';
 *
 * @Injectable()
 * export class AuthGuard implements CanActivate {
 *   constructor(private reflector: Reflector) {}
 *
 *   canActivate(context: ExecutionContext): boolean {
 *     const isPublic = this.reflector.getAllAndOverride<boolean>(
 *       IS_PUBLIC_KEY,
 *       [context.getHandler(), context.getClass()],
 *     );
 *     if (isPublic) return true;
 *     // ... authentication logic
 *     return false;
 *   }
 * }
 * ```
 */
export const IS_PUBLIC_KEY = 'opra:isPublic';
