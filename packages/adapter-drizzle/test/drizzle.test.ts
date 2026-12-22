import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { drizzle } from 'drizzle-orm/sql-js';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { BadRequestError, ConflictError } from '@full-crud/core';
import { runAdapterComplianceSuite, type ComplianceRecord } from '@full-crud/compliance-tests';
import { drizzleAdapter, mapDrizzleError } from '../src/index.js';

const usersTable = sqliteTable('users', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull(),
  email: text('email').notNull(),
  age: integer('age').notNull(),
  role: text('role').notNull(),
  bio: text('bio'),
});

runAdapterComplianceSuite('DrizzleAdapter (Real SQLite via sql.js)', {
  setup: async () => {
    const SQL = await initSqlJs();
    const sqlite = new SQL.Database();
    sqlite.run(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        age INTEGER NOT NULL,
        role TEXT NOT NULL,
        bio TEXT
      );
    `);

    const db = drizzle(sqlite);
    const adapter = drizzleAdapter<ComplianceRecord>(db, usersTable, { dialect: 'sqlite' });

    return {
      adapter,
      reset: () => {
        sqlite.run('DELETE FROM users;');
      },
      teardown: () => {
        sqlite.close();
      },
    };
  },
});

describe('@full-crud/adapter-drizzle specifics', () => {
  it('maps Postgres, MySQL, and SQLite driver errors to CrudErrors', () => {
    expect(mapDrizzleError({ code: '23505' })).toBeInstanceOf(ConflictError);
    expect(mapDrizzleError({ code: 'ER_DUP_ENTRY' })).toBeInstanceOf(ConflictError);
    expect(mapDrizzleError({ code: 'SQLITE_CONSTRAINT_UNIQUE' })).toBeInstanceOf(ConflictError);
    expect(mapDrizzleError({ message: 'UNIQUE constraint failed: users.email' })).toBeInstanceOf(ConflictError);
    expect(mapDrizzleError({ code: '23503' })).toBeInstanceOf(BadRequestError);
    expect(mapDrizzleError({ code: '22P02' })).toBeInstanceOf(BadRequestError);
    expect(mapDrizzleError(new Error('other'))).toBeNull();
  });
});
