
import pg from 'pg';

const { Pool } = pg;
let pool;

function db() {
  const url =
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL;

  if (!url) {
    throw new Error('Database not configured');
  }

  const certificate = process.env.SUPABASE_CA_CERT;

  if (!certificate) {
    throw new Error('SSL certificate not configured');
  }

  const connectionUrl = new URL(url);

  for (const key of [
    'sslmode',
    'sslrootcert',
    'sslcert',
    'sslkey'
  ]) {
    connectionUrl.searchParams.delete(key);
  }

  if (!pool) {
    pool = new Pool({
      connectionString: connectionUrl.toString(),
      ssl: {
        ca: certificate.replace(/\\n/g, '\n').trim(),
        rejectUnauthorized: true
      },
      max: 1,
      connectionTimeoutMillis: 10000
    });
  }

  return pool;
}

export async function setup() {
  const p = db();

  await p.query(`
    CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(80) NOT NULL,
      price NUMERIC(12,2) NOT NULL CHECK (price > 0),
      description VARCHAR(240),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  return p;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  try {
    const p = await setup();

    if (req.method === 'GET') {
      const { rows } = await p.query(`
        SELECT id, name, price, description
        FROM products
        ORDER BY id DESC
      `);

      return res.status(200).json(rows);
    }

    const {
      name,
      price,
      description = ''
    } = req.body || {};

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 80 ||
      !Number.isFinite(Number(price)) ||
      Number(price) <= 0 ||
      Number(price) > 9999999999 ||
      typeof description !== 'string' ||
      description.length > 240
    ) {
      return res.status(400).json({
        error: 'Invalid product'
      });
    }

    const { rows } = await p.query(
      `INSERT INTO products (name, price, description)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [name.trim(), Number(price), description]
    );

    return res.status(201).json(rows[0]);

  } catch (e) {
    console.error('Database error:', e.code, e.message);

    return res.status(503).json({
      error: 'Database unavailable'
    });
  }
}
