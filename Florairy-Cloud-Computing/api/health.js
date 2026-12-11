
import { setup } from './products.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  try {
    const p = await setup();
    await p.query('SELECT 1');

    return res.json({
      status: 'ok',
      database: 'connected'
    });

  } catch (error) {
    console.error('Database error:', error.code, error.message);

    return res.status(503).json({
      status: 'error',
      database: 'unavailable'
    });
  }
}
