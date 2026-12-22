import { neon } from '@neondatabase/serverless';
import crypto from 'node:crypto';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const WIB_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

let cachedSql = null;
let schemaReadyPromise = null;

export function getSql() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL belum dikonfigurasi di environment variables.');
  }
  if (!cachedSql) {
    cachedSql = neon(process.env.DATABASE_URL);
  }
  return cachedSql;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derivedKey}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derivedKey = crypto.scryptSync(password, salt, 64);
  const storedKey = Buffer.from(keyHex, 'hex');
  if (derivedKey.length !== storedKey.length) return false;
  return crypto.timingSafeEqual(derivedKey, storedKey);
}

export function ensureSchema(sql) {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          api_token TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS log_sensor (
          id SERIAL PRIMARY KEY,
          nilai_asap INTEGER NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM users`;
      if (count === 0) {
        const username = process.env.ADMIN_USERNAME || 'admin';
        const password = process.env.ADMIN_PASSWORD || 'rahasia123!';
        const passwordHash = hashPassword(password);
        await sql`
          INSERT INTO users (username, password)
          VALUES (${username}, ${passwordHash})
          ON CONFLICT (username) DO NOTHING
        `;
      }
    })().catch((err) => {
      // Reset cache so a transient DB error does not lock the instance.
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function verifyBearerToken(sql, request) {
  const authHeader = request.headers.get('authorization')?.trim();
  if (!authHeader) return { ok: false, message: 'Akses Ditolak! Token hilang.' };

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, message: 'Akses Ditolak! Token tidak valid.' };

  const rows = await sql`SELECT id FROM users WHERE api_token = ${token} LIMIT 1`;
  if (rows.length === 0) {
    return { ok: false, message: 'Akses Ditolak! Token tidak valid.' };
  }
  return { ok: true, userId: rows[0].id };
}

export function formatWibTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = Object.fromEntries(
    WIB_FORMATTER.formatToParts(date).map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

export function optionsResponse() {
  return new Response(null, { status: 200, headers: CORS_HEADERS });
}
