import { Pool, PoolConfig } from 'pg';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('Warning: DATABASE_URL is not set. Falling back to default local PostgreSQL configuration.');
}

const config: PoolConfig = {
  connectionString,
  // If we are connecting to a remote db like Neon or Supabase, SSL is usually required.
  // We enable SSL with rejectUnauthorized: false for convenience unless specified.
  ssl: connectionString?.includes('sslmode=require') || connectionString?.includes('neon.tech') || connectionString?.includes('supabase.co')
    ? { rejectUnauthorized: false }
    : undefined,
  max: 20, // Max number of clients in the pool
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
};

export const pool = new Pool(config);

// Test database connection
export async function testConnection() {
  const client = await pool.connect();
  try {
    const res = await client.query('SELECT NOW()');
    console.log(`Database connected successfully. Current DB time: ${res.rows[0].now}`);
  } finally {
    client.release();
  }
}
