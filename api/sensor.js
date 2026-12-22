import { metric } from '@vercel/functions';
import {
  ensureSchema,
  formatWibTimestamp,
  getSql,
  jsonResponse,
  optionsResponse,
  verifyBearerToken,
} from './_db.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET(request) {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const sql = getSql();
    await ensureSchema(sql);

    const auth = await verifyBearerToken(sql, request);
    if (!auth.ok) {
      outcome = 'unauthorized';
      return jsonResponse({ status: 'error', message: auth.message }, 401);
    }

    const rows = await sql`
      SELECT id, nilai_asap, created_at
      FROM log_sensor
      ORDER BY id DESC
      LIMIT 500
    `;

    const data = rows.map((row) => ({
      id: row.id,
      nilai_asap: row.nilai_asap,
      created_at: formatWibTimestamp(row.created_at),
    }));

    outcome = 'success';
    return jsonResponse(data);
  } catch (error) {
    console.error('Sensor GET error:', error);
    return jsonResponse(
      { status: 'error', message: `Sistem Error: ${error.message}` },
      500
    );
  } finally {
    metric('sensor.read', 1, { outcome });
    metric('sensor.read.duration_ms', Math.round(performance.now() - startedAt), { outcome });
  }
}

async function parseSmokeValue(request) {
  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const body = await request.json();
    return body?.nilai_asap;
  }

  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(await request.text());
    return params.get('nilai_asap');
  }

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    return formData.get('nilai_asap');
  }

  const rawText = await request.text();
  try {
    return JSON.parse(rawText)?.nilai_asap;
  } catch {
    return new URLSearchParams(rawText).get('nilai_asap');
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  let outcome = 'error';

  try {
    const sql = getSql();
    await ensureSchema(sql);

    const auth = await verifyBearerToken(sql, request);
    if (!auth.ok) {
      outcome = 'unauthorized';
      return jsonResponse({ status: 'error', message: auth.message }, 401);
    }

    const rawValue = await parseSmokeValue(request);
    if (rawValue === null || rawValue === undefined || rawValue === '') {
      outcome = 'bad_request';
      return jsonResponse(
        { status: 'error', message: "Parameter 'nilai_asap' tidak ditemukan!" },
        400
      );
    }

    const nilaiAsap = Number.parseInt(String(rawValue), 10);
    if (!Number.isInteger(nilaiAsap) || nilaiAsap < 0) {
      outcome = 'bad_request';
      return jsonResponse(
        { status: 'error', message: "Parameter 'nilai_asap' harus berupa angka >= 0!" },
        400
      );
    }

    const [inserted] = await sql`
      INSERT INTO log_sensor (nilai_asap)
      VALUES (${nilaiAsap})
      RETURNING id, nilai_asap, created_at
    `;

    outcome = 'success';
    return jsonResponse(
      {
        status: 'success',
        message: 'Data berhasil masuk ke database!',
        data: {
          id: inserted.id,
          nilai_asap: inserted.nilai_asap,
          created_at: formatWibTimestamp(inserted.created_at),
        },
      },
      201
    );
  } catch (error) {
    console.error('Sensor POST error:', error);
    return jsonResponse(
      { status: 'error', message: `Sistem Error: ${error.message}` },
      500
    );
  } finally {
    metric('sensor.ingest', 1, { outcome });
    metric('sensor.ingest.duration_ms', Math.round(performance.now() - startedAt), { outcome });
  }
}
