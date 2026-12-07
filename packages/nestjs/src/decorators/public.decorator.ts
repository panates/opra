import { SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../constants.js';

/**
 * Decorator that marks a controller or method as public.
 *
 * It only sets the `IS_PUBLIC_KEY` metadata to `true`
 * (`SetMetadata(IS_PUBLIC_KEY, true)`). It does not skip authentication by
 * itself: your authentication guard must read this metadata and let the
 * request through when it is set.
 *
 * @example
 * On a single method:
 * ```ts
 * import { Controller, Get } from '@nestjs/common';
 * import { Public } from '@opra/nestjs';
 *
 * @Controller('health')
 * export class HealthController {
 *   @Public()
 *   @Get()
 *   check() {
 *     return { status: 'ok' };
 *   }
 * }
 * ```
 *
 * @example
 * On a controller, to make all of its routes public:
 * ```ts
 * @Public()
 * @Controller('public')
 * export class PublicController {}
 * ```
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
