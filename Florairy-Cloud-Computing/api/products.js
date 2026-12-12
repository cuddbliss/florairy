// Florairy V2 - Product images and likes
import pg from 'pg';

const { Pool } = pg;
let pool;

function db() {
  const url =
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL;

  const certificate = process.env.SUPABASE_CA_CERT;

  if (!url || !certificate) {
    throw new Error('Database not configured');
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
  await p.query('SELECT 1');
  return p;
}

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  try {
    const p = await setup();

    // GET: Menampilkan katalog dan jumlah likes
    if (req.method === 'GET') {
      const visitor =
        typeof req.query?.visitor === 'string' &&
        uuid.test(req.query.visitor)
          ? req.query.visitor
          : null;

      const { rows } = await p.query(`
        SELECT
          p.id,
          p.name,
          p.price,
          p.description,
          p.image_url,

          (
            SELECT COUNT(*)::int
            FROM public.product_likes l
            WHERE l.product_id = p.id
          ) AS likes,

          EXISTS (
            SELECT 1
            FROM public.product_likes l
            WHERE l.product_id = p.id
            AND l.visitor_id = $1::uuid
          ) AS liked

        FROM public.products p
        ORDER BY p.id DESC
      `, [visitor]);

      return res.status(200).json(rows);
    }

    // POST: Menambahkan atau menghapus like
    const {
      action,
      id,
      visitor,
      liked
    } = req.body || {};

    if (
      action !== 'like' ||
      !/^\d{1,18}$/.test(String(id)) ||
      typeof visitor !== 'string' ||
      !uuid.test(visitor) ||
      typeof liked !== 'boolean'
    ) {
      return res.status(400).json({
        error: 'Invalid request'
      });
    }

    if (liked) {
      await p.query(`
        INSERT INTO public.product_likes (
          product_id,
          visitor_id
        )
        SELECT id, $2::uuid
        FROM public.products
        WHERE id = $1
        ON CONFLICT DO NOTHING
      `, [id, visitor]);

    } else {
      await p.query(`
        DELETE FROM public.product_likes
        WHERE product_id = $1
        AND visitor_id = $2::uuid
      `, [id, visitor]);
    }

    return res.status(200).json({
      ok: true
    });

  } catch (e) {
    console.error(
      'Database error:',
      e.code,
      e.message
    );

    return res.status(503).json({
      error: 'Database unavailable'
    });
  }
}
