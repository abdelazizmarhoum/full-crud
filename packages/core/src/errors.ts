export interface CrudErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export class CrudError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends CrudError {
  constructor(message = 'Bad Request', details?: unknown) {
    super(message, 400, 'BAD_REQUEST', details);
  }
}

export class ValidationError extends CrudError {
  constructor(message = 'Validation Error', details?: unknown) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

export class UnauthorizedError extends CrudError {
  constructor(message = 'Unauthorized', details?: unknown) {
    super(message, 401, 'UNAUTHORIZED', details);
  }
}

export class ForbiddenError extends CrudError {
  constructor(message = 'Forbidden', details?: unknown) {
    super(message, 403, 'FORBIDDEN', details);
  }
}

export class NotFoundError extends CrudError {
  constructor(message = 'Resource not found', details?: unknown) {
    super(message, 404, 'NOT_FOUND', details);
  }
}

export class MethodNotAllowedError extends CrudError {
  constructor(message = 'Operation not allowed', details?: unknown) {
    super(message, 405, 'METHOD_NOT_ALLOWED', details);
  }
}

export class ConflictError extends CrudError {
  constructor(message = 'Resource conflict', details?: unknown) {
    super(message, 409, 'CONFLICT', details);
  }
}

export class InternalServerError extends CrudError {
  constructor(message = 'Internal Server Error', details?: unknown) {
    super(message, 500, 'INTERNAL_ERROR', details);
  }
}

export function isCrudError(error: unknown): error is CrudError {
  return error instanceof CrudError;
}

export interface ErrorFormatOptions {
  /** When true, raw internal 500 error messages are hidden from clients. */
  isProduction?: boolean;
}

export function formatErrorResponse(
  error: unknown,
  options: ErrorFormatOptions = {},
): { status: number; body: { success: false; error: CrudErrorBody } } {
  const isProduction =
    options.isProduction ??
    (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production');

  if (isCrudError(error)) {
    const isInternal = error.status >= 500;
    return {
      status: error.status,
      body: {
        success: false,
        error: {
          code: error.code,
          message: isInternal && isProduction ? 'Internal Server Error' : error.message,
          ...(error.details !== undefined && !(isInternal && isProduction)
            ? { details: error.details }
            : {}),
        },
      },
    };
  }

  const message =
    !isProduction && error instanceof Error && error.message
      ? error.message
      : 'Internal Server Error';

  return {
    status: 500,
    body: {
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    },
  };
}
