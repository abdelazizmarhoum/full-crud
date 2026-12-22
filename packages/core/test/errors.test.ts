import { describe, expect, it } from 'vitest';
import {
  BadRequestError,
  ConflictError,
  CrudError,
  ForbiddenError,
  InternalServerError,
  MethodNotAllowedError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  formatErrorResponse,
  isCrudError,
} from '../src/index.js';

describe('CrudError & formatErrorResponse', () => {
  it('constructs all standard error subclasses with proper status and code', () => {
    expect(new BadRequestError().status).toBe(400);
    expect(new ValidationError('Invalid', [{ field: 'email' }]).code).toBe('VALIDATION_ERROR');
    expect(new UnauthorizedError().status).toBe(401);
    expect(new ForbiddenError().status).toBe(403);
    expect(new NotFoundError().status).toBe(404);
    expect(new MethodNotAllowedError().status).toBe(405);
    expect(new ConflictError().status).toBe(409);
    expect(new InternalServerError().status).toBe(500);
  });

  it('identifies CrudError instances via isCrudError', () => {
    expect(isCrudError(new NotFoundError())).toBe(true);
    expect(isCrudError(new CrudError('x', 418, 'TEAPOT'))).toBe(true);
    expect(isCrudError(new Error('plain'))).toBe(false);
    expect(isCrudError('string')).toBe(false);
  });

  it('formats client CrudError with details', () => {
    const err = new ValidationError('Validation failed', [{ path: 'name', msg: 'Required' }]);
    const formatted = formatErrorResponse(err, { isProduction: true });

    expect(formatted).toEqual({
      status: 400,
      body: {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: [{ path: 'name', msg: 'Required' }],
        },
      },
    });
  });

  it('hides raw 500 error messages in production mode but exposes them in dev', () => {
    const raw = new Error('DB connection string leaked');

    const prod = formatErrorResponse(raw, { isProduction: true });
    expect(prod.status).toBe(500);
    expect(prod.body.error.message).toBe('Internal Server Error');

    const dev = formatErrorResponse(raw, { isProduction: false });
    expect(dev.status).toBe(500);
    expect(dev.body.error.message).toBe('DB connection string leaked');
  });

  it('hides InternalServerError details in production mode', () => {
    const err = new InternalServerError('Secret crash', { sql: 'SELECT *' });
    const prod = formatErrorResponse(err, { isProduction: true });

    expect(prod.body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Internal Server Error',
    });
  });
});
