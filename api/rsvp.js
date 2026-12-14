const { randomUUID } = require('node:crypto');
const { neon } = require('@neondatabase/serverless');

const DRINKS = new Set([
  'sparkling-wine', 'white-wine', 'red-wine', 'beer',
  'vodka', 'whisky', 'cognac', 'non-alcoholic',
]);

module.exports = async function rsvp(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  }
  const contentType = req.headers?.['content-type'] || '';
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return res.status(415).json({ ok: false, error: 'JSON_REQUIRED' });
  }
  let data;
  try {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (!raw || Buffer.byteLength(raw, 'utf8') > 8192) throw new Error('Invalid size');
    data = typeof req.body === 'string' ? JSON.parse(raw) : req.body;
  } catch {
    return res.status(400).json({ ok: false, error: 'INVALID_BODY' });
  }
  const name = typeof data?.name === 'string' ? data.name.trim() : '';
  const attendance = data?.attendance;
  const companionNames = attendance === 'yes' ? (data?.companionNames ?? '') : '';
  const hasChildren = attendance === 'yes' ? (data?.hasChildren ?? null) : null;
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)
      || typeof companionNames !== 'string' || companionNames.length > 1000
      || /[\u0000-\u001f\u007f]/.test(companionNames)
      || (hasChildren !== null && !['yes', 'no'].includes(hasChildren))
      || !['yes', 'no'].includes(attendance)
      || (attendance === 'yes' && !DRINKS.has(data.drink))) {
    return res.status(400).json({ ok: false, error: 'INVALID_FIELDS' });
  }
  const endpoint = process.env.GOOGLE_SCRIPT_URL;
  const secret = process.env.RSVP_SECRET;
  const drink = attendance === 'yes' ? data.drink : '';
  const id = randomUUID();

  async function saveBackup() {
    if (!process.env.DATABASE_URL) {
      console.error('RSVP_BACKUP_NOT_CONFIGURED');
      return null;
    }
    try {
      const sql = neon(process.env.DATABASE_URL);
      await sql.query(
        `INSERT INTO rsvp_responses (id, full_name, attendance, drink, companion_names, has_children)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, name, attendance === 'yes', drink, companionNames.trim(), hasChildren === null ? null : hasChildren === 'yes'],
        { fetchOptions: { signal: AbortSignal.timeout(5000) } },
      );
      return sql;
    } catch {
      console.error('RSVP_BACKUP_WRITE_FAILED');
      return null;
    }
  }

  async function saveGoogle() {
    if (!endpoint || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint) || !secret) {
      return { ok: false, status: 503 };
    }
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body: JSON.stringify({ name, attendance, drink, companionNames: companionNames.trim(), hasChildren, secret }),
        signal: AbortSignal.timeout(12000),
      });
      const result = await response.json();
      // Подтверждение версии исключает потерю новых полей в старом Apps Script.
      const needsNewFields = companionNames.trim() !== '' || hasChildren !== null;
      return { ok: response.ok && result?.ok === true
        && (!needsNewFields || result?.schemaVersion === 2), status: 502 };
    } catch {
      return { ok: false, status: 502 };
    }
  }

  // Резерв пишется независимо; результат Google определяет ответ гостю.
  const [backup, google] = await Promise.all([saveBackup(), saveGoogle()]);
  if (backup) {
    try {
      await backup.query(
        'UPDATE rsvp_responses SET google_status = $2 WHERE id = $1',
        [id, google.ok ? 'confirmed' : 'unconfirmed'],
        { fetchOptions: { signal: AbortSignal.timeout(3000) } },
      );
    } catch {
      console.error('RSVP_BACKUP_STATUS_UPDATE_FAILED');
    }
  }
  if (!google.ok) {
    console.error('RSVP_GOOGLE_SAVE_NOT_CONFIRMED');
    if (google.status === 503) {
      return res.status(503).json({ ok: false, error: 'NOT_CONFIGURED' });
    }
    return res.status(502).json({ ok: false, error: 'SAVE_NOT_CONFIRMED' });
  }
  return res.status(200).json({ ok: true });
};
