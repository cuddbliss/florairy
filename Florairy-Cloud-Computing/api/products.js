import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';

const { Pool } = pg;
let pool;

function db() {
  const url = process.env.POSTGRES_URL || process.env.DATABASE_URL;

  if (!url) throw Error('Database not configured');

  const connectionUrl = new URL(url);
  connectionUrl.searchParams.delete('sslmode');
  connectionUrl.searchParams.delete('sslrootcert');

  return pool ||= new Pool({
    connectionString: connectionUrl.toString(),
    ssl: {
      ca: fs.readFileSync(
        path.join(process.cwd(), 'prod-ca-2021.crt'),
        'utf8'
      ),
      rejectUnauthorized: true
    },
    max: 1
  });
}
