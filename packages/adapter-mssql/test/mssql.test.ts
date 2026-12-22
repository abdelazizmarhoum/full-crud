import { describe, expect, it } from 'vitest';
import { BadRequestError, ConflictError } from '@full-crud/core';
import { mapMssqlError, quoteMssqlIdentifier } from '../src/index.js';

describe('@full-crud/adapter-mssql', () => {
  it('quotes valid SQL Server identifiers and blocks SQL injection attempts', () => {
    expect(quoteMssqlIdentifier('users')).toBe('[users]');
    expect(quoteMssqlIdentifier('fullcrud_lab_users')).toBe('[fullcrud_lab_users]');
    expect(() => quoteMssqlIdentifier('users; DROP TABLE users;--')).toThrow(BadRequestError);
    expect(() => quoteMssqlIdentifier('users]')).toThrow(BadRequestError);
  });

  it('maps SQL Server error numbers to standard CrudErrors', () => {
    expect(mapMssqlError({ number: 2627 })).toBeInstanceOf(ConflictError);
    expect(mapMssqlError({ number: 2601 })).toBeInstanceOf(ConflictError);
    expect(mapMssqlError({ number: 547 })).toBeInstanceOf(BadRequestError);
    expect(mapMssqlError({ number: 245 })).toBeInstanceOf(BadRequestError);
    expect(mapMssqlError(new Error('other'))).toBeNull();
  });
});
