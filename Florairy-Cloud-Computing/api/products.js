
// Florairy V3 - Products, images, likes and admin

import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';

const { Pool } = pg;
let pool;

/* DATABASE CONNECTION */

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

/* DATABASE HEALTH CHECK */

export async function setup() {
  const p = db();
  await p.query('SELECT 1');
  return p;
}

/* VISITOR VALIDATION */

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ADMIN ACCESS VALIDATION */

function isAdmin(req) {
  const expected = process.env.ADMIN_KEY;
  const provided = req.headers['x-admin-key'];

  if (
    !expected ||
    typeof provided !== 'string'
  ) {
    return false;
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  return (
    a.length === b.length &&
    timingSafeEqual(a, b)
  );
}

/* IMAGE URL VALIDATION */

function validImage(value) {
  if (
    typeof value !== 'string' ||
    value.length > 2048
  ) {
    return false;
  }

  if (
    /^\/assets\/[a-zA-Z0-9._-]+\.(webp|png|jpg|jpeg|gif)$/i.test(value)
  ) {
    return true;
  }

  try {
    const url = new URL(value);

    return url.protocol === 'https:';

  } catch {
    return false;
  }
}

/* MAIN API HANDLER */

export default async function handler(req, res) {

  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method)) {

    res.setHeader('Allow', 'GET, POST');

    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  try {

    /* GET: DISPLAY PRODUCT CATALOG */

    if (req.method === 'GET') {

      const p = await setup();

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

    /* POST REQUEST */

    const body = req.body || {};

    const { action } = body;

    /* ADD NEW PRODUCT - ADMIN ONLY */

    if (action === 'add') {

      if (!process.env.ADMIN_KEY) {

        return res.status(503).json({
          error: 'Admin access is not configured'
        });

      }

      if (!isAdmin(req)) {

        return res.status(401).json({
          error: 'Invalid admin access key'
        });

      }

      const name =
        typeof body.name === 'string'
          ? body.name.trim()
          : '';

      const price = body.price;

      const description =
        typeof body.description === 'string'
          ? body.description.trim()
          : '';

      const image_url =
        typeof body.image_url === 'string'
          ? body.image_url.trim()
          : '';

      /* PRODUCT NAME VALIDATION */

      if (!name || name.length > 80) {

        return res.status(400).json({
          error: 'Product name must contain 1-80 characters'
        });

      }

      /* PRICE VALIDATION */

      if (
        !Number.isSafeInteger(price) ||
        price <= 0 ||
        price > 9999999999
      ) {

        return res.status(400).json({
          error: 'Invalid product price'
        });

      }

      /* DESCRIPTION VALIDATION */

      if (
        !description ||
        description.length > 240
      ) {

        return res.status(400).json({
          error: 'Description must contain 1-240 characters'
        });

      }

      /* IMAGE VALIDATION */

      if (!validImage(image_url)) {

        return res.status(400).json({
          error: 'Invalid product image URL'
        });

      }

      /* INSERT PRODUCT INTO SUPABASE */

      const p = await setup();

      const { rows } = await p.query(`

        INSERT INTO public.products (
          name,
          price,
          description,
          image_url
        )

        VALUES ($1, $2, $3, $4)

        RETURNING
          id,
          name,
          price,
          description,
          image_url,
          created_at

      `, [
        name,
        price,
        description,
        image_url
      ]);

      return res.status(201).json({
        ok: true,
        message: 'Product added successfully',
        product: rows[0]
      });

    }

    /* LIKE AND UNLIKE PRODUCT */

    if (action === 'like') {

      const {
        id,
        visitor,
        liked
      } = body;

      if (
        !/^\d{1,18}$/.test(String(id)) ||
        typeof visitor !== 'string' ||
        !uuid.test(visitor) ||
        typeof liked !== 'boolean'
      ) {

        return res.status(400).json({
          error: 'Invalid request'
        });

      }

      const p = await setup();

      /* ADD LIKE */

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

        /* REMOVE LIKE */

        await p.query(`

          DELETE FROM public.product_likes
          WHERE product_id = $1
          AND visitor_id = $2::uuid

        `, [id, visitor]);

      }

      return res.status(200).json({
        ok: true
      });

    }

    /* INVALID ACTION */

    return res.status(400).json({
      error: 'Invalid action'
    });

  } catch (e) {

    console.error(
      'Database error:',
      e.code || 'UNKNOWN'
    );

    return res.status(503).json({
      error: 'Database unavailable'
    });

  }

}
