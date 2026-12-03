import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import { config } from '../config/env.js';

export const pool: Pool = mysql.createPool({
  host: config.DB_HOST,
  port: config.DB_PORT,
  user: config.DB_USER,
  password: config.DB_PASSWORD,
  database: config.DB_NAME,
  timezone: '+09:00',
  dateStrings: true,
  decimalNumbers: true,
  connectionLimit: 10,
  charset: 'utf8mb4_unicode_ci',
});

export type Db = Pool | PoolConnection;
export type Row = RowDataPacket & Record<string, any>;

export async function query<T = Row>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function one<T = Row>(db: Db, sql: string, params: unknown[] = []): Promise<T | undefined> {
  const rows = await query<T>(db, sql, params);
  return rows[0];
}

export async function exec(db: Db, sql: string, params: unknown[] = []): Promise<ResultSetHeader> {
  const [res] = await db.query<ResultSetHeader>(sql, params);
  return res;
}
