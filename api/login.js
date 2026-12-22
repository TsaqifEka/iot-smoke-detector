import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import {
  ensureSchema,
  getSql,
  jsonResponse,
  optionsResponse,
  verifyPassword,
} from './_db.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request) {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      outcome = 'bad_request';
      return jsonResponse({ status: 'error', message: 'Format JSON tidak valid!' }, 400);
    }

    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      outcome = 'bad_request';
      return jsonResponse({ status: 'error', message: 'Username dan Password kosong!' }, 400);
    }

    const sql = getSql();
    await ensureSchema(sql);

    const rows = await sql`
      SELECT id, password FROM users WHERE username = ${username} LIMIT 1
    `;

    if (rows.length === 0) {
      outcome = 'unauthorized';
      return jsonResponse(
        { status: 'error', message: 'Username tidak ditemukan di sistem!' },
        401
      );
    }

    const user = rows[0];
    if (!verifyPassword(password, user.password)) {
      outcome = 'unauthorized';
      return jsonResponse(
        { status: 'error', message: 'Password yang dimasukkan salah!' },
        401
      );
    }

    const token = crypto.randomBytes(32).toString('hex');
    await sql`UPDATE users SET api_token = ${token} WHERE id = ${user.id}`;

    outcome = 'success';
    return jsonResponse({
      status: 'success',
      message: 'Login berhasil',
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    return jsonResponse(
      { status: 'error', message: `Sistem Error: ${error.message}` },
      500
    );
  } finally {
    metric('auth.login', 1, { outcome });
    metric('auth.login.duration_ms', Math.round(performance.now() - startedAt), { outcome });
  }
}
