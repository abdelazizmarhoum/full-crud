import { ValidationError } from './errors.js';

/**
 * Standard Schema v1 specification interface (https://standardschema.dev/).
 * Compatible with Zod (v3.24+ / v4), Valibot, ArkType, and custom schemas with zero dependencies.
 */
export interface StandardSchemaPathSegment {
  readonly key: PropertyKey;
}

export interface StandardSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | StandardSchemaPathSegment> | undefined;
}

export type StandardSchemaResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardSchemaIssue> };

export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => StandardSchemaResult<Output> | Promise<StandardSchemaResult<Output>>;
  };
}

export interface FormattedValidationIssue {
  path: string;
  message: string;
}

export interface ResourceSchemas<T = Record<string, unknown>> {
  create?: StandardSchemaV1<unknown, Partial<T>>;
  update?: StandardSchemaV1<unknown, Partial<T>>;
  patch?: StandardSchemaV1<unknown, Partial<T>>;
  query?: StandardSchemaV1<unknown, Record<string, unknown>>;
}

function formatPath(path?: ReadonlyArray<PropertyKey | StandardSchemaPathSegment>): string {
  if (!path || path.length === 0) return '';
  return path
    .map((segment) => {
      const key =
        typeof segment === 'object' && segment !== null && 'key' in segment
          ? segment.key
          : segment;
      return String(key);
    })
    .join('.');
}

export async function validateWithSchema<TOutput>(
  schema: StandardSchemaV1<unknown, TOutput>,
  input: unknown,
  label = 'Validation failed',
): Promise<TOutput> {
  const result = await schema['~standard'].validate(input);

  if (result.issues && result.issues.length > 0) {
    const details: FormattedValidationIssue[] = result.issues.map((issue) => ({
      path: formatPath(issue.path),
      message: issue.message,
    }));
    throw new ValidationError(label, details);
  }

  return (result as { readonly value: TOutput }).value;
}
