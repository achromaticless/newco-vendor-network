import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { verifyPassword } from './db.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import { checkCitations, parseDraft } from './policy.ts';
import { createRecord, toRecord } from './records.ts';
import { TEXT_FIELDS, type Draft, type User } from './types.ts';

const REVIEWED_FIELDS = [...TEXT_FIELDS, 'serviceAreas', 'pricing', 'insurance', 'license'] as const;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const toUser = (row: any): User => ({ id: row.id, username: row.username, role: row.role, vendorId: row.vendor_id });

export function createApp(db: DatabaseSync) {
  const app = express();
  app.use(express.json({ limit: '200kb' }));

  app.post('/api/login', (req, res) => {
    const { username, password } = req.body ?? {};
    const row: any = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username));
    if (!row || !verifyPassword(String(password ?? ''), row.password_hash)) throw new HttpError(401, 'Wrong username or password.');
    const token = randomUUID();
    db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, row.id);
    res.json({ token, user: toUser(row) });
  });

  // Everything below needs a session. The user, role and vendor come only from here, never from the request body.
  app.use('/api', (req, res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const row = db.prepare('SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE token = ?').get(token);
    if (!row) throw new HttpError(401, 'Please sign in.');
    res.locals.user = toUser(row);
    next();
  });

  const staffOnly = (_req: Request, res: Response, next: NextFunction) => {
    if (res.locals.user.role !== 'staff') throw new HttpError(403, 'Only staff can do this.');
    next();
  };

  /** Every single-record access goes through here: vendors only reach their own. */
  function findRow(user: User, id: unknown): any {
    const row: any = db.prepare('SELECT * FROM records WHERE id = ?').get(Number(id) || 0);
    // 404 rather than 403, so a vendor cannot learn which ids exist.
    if (!row || (user.role !== 'staff' && row.vendor_id !== user.vendorId)) throw new HttpError(404, 'Record not found.');
    return row;
  }

  const send = (res: Response, id: unknown) => res.json(toRecord(db, findRow(res.locals.user, id)));

  app.get('/api/records', (_req, res) => {
    const user: User = res.locals.user;
    const rows =
      user.role === 'staff'
        ? db.prepare('SELECT * FROM records ORDER BY id DESC').all()
        : db.prepare('SELECT * FROM records WHERE vendor_id = ? ORDER BY id DESC').all(user.vendorId);
    res.json(rows.map((row) => toRecord(db, row)));
  });

  app.get('/api/records/:id', (req, res) => {
    send(res, req.params.id);
  });

  // Intake. Only vendors submit, always for their own vendor.
  app.post('/api/records', async (req, res) => {
    const user: User = res.locals.user;
    if (!user.vendorId) throw new HttpError(403, 'Only vendors can submit an intake.');
    const { text, mode = 'live', promptVersion = 'v2' } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Paste the vendor packet first.');
    if (text.length > 20_000) throw new HttpError(400, 'The packet is longer than 20,000 characters.');
    if (!['live', 'fixture', 'manual'].includes(mode)) throw new HttpError(400, 'Unknown intake mode.');
    if (!['v1', 'v2'].includes(promptVersion)) throw new HttpError(400, 'Unknown prompt version.');
    const id = await createRecord(db, user.vendorId, text, mode, promptVersion);
    send(res.status(201), id);
  });

  // Staff correction. Each changed field is logged against the original suggestion.
  app.put('/api/records/:id', staffOnly, (req, res) => {
    const user: User = res.locals.user;
    const row = findRow(user, req.params.id);
    const current: Draft = JSON.parse(row.draft);
    const suggestion: Draft | null = row.suggestion ? JSON.parse(row.suggestion) : null;
    const edits = req.body?.draft;
    if (!edits || typeof edits !== 'object' || Array.isArray(edits)) throw new HttpError(400, 'Send the fields to change in "draft".');
    // Merged onto the current draft so omitted fields are kept. Citations and flags are the model's evidence and cannot be edited.
    const next = checkCitations(parseDraft({ ...current, ...edits, sources: current.sources, flags: current.flags }), row.source_text);
    const changed = REVIEWED_FIELDS.filter((f) => JSON.stringify(current[f]) !== JSON.stringify(next[f]));
    if (changed.length === 0) return void send(res, row.id);
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) throw new HttpError(400, 'Give a reason for the change.');

    const now = new Date().toISOString();
    const log = db.prepare(
      'INSERT INTO corrections (record_id, field, original, corrected, source, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const before = suggestion ?? current;
    db.exec('BEGIN');
    try {
      for (const field of changed) {
        const source =
          field === 'pricing'
            ? before.pricing.map((p) => p.quote).filter(Boolean).join(' | ')
            : field === 'insurance' || field === 'license'
              ? before[field].quote
              : (before.sources[field] ?? '');
        log.run(row.id, field, JSON.stringify(before[field]), JSON.stringify(next[field]), source, reason, user.username, now);
      }
      // Any edit sends the record back to review; changed evidence must be verified again.
      db.prepare(
        `UPDATE records SET draft = ?, status = 'draft', approved_by = NULL, approved_at = NULL,
           insurance_verified_by = ?, license_verified_by = ? WHERE id = ?`,
      ).run(
        JSON.stringify(next),
        changed.includes('insurance') ? null : row.insurance_verified_by,
        changed.includes('license') ? null : row.license_verified_by,
        row.id,
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    send(res, row.id);
  });

  app.post('/api/records/:id/verify', staffOnly, (req, res) => {
    const user: User = res.locals.user;
    const row = findRow(user, req.params.id);
    const { evidence, verified } = req.body ?? {};
    if (evidence !== 'insurance' && evidence !== 'license') throw new HttpError(400, 'Unknown evidence type.');
    if (typeof verified !== 'boolean') throw new HttpError(400, 'verified must be true or false.');
    const kind: 'insurance' | 'license' = evidence;
    if (verified && !(JSON.parse(row.draft) as Draft)[kind].reference) {
      throw new HttpError(422, `There is no ${kind} reference to verify.`);
    }
    // The column name can only be one of the two literals checked above.
    db.prepare(`UPDATE records SET ${kind}_verified_by = ? WHERE id = ?`).run(verified ? user.username : null, row.id);
    if (!verified) db.prepare(`UPDATE records SET status = 'draft', approved_by = NULL, approved_at = NULL WHERE id = ?`).run(row.id);
    send(res, row.id);
  });

  app.post('/api/records/:id/approve', staffOnly, (req, res) => {
    const user: User = res.locals.user;
    const record = toRecord(db, findRow(user, req.params.id));
    if (record.blockers.length) {
      return void res.status(422).json({ error: 'This record cannot be approved yet.', blockers: record.blockers });
    }
    db.prepare(`UPDATE records SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?`).run(
      user.username,
      new Date().toISOString(),
      record.id,
    );
    send(res, record.id);
  });

  app.use('/api', () => {
    throw new HttpError(404, 'Not found.');
  });
  app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url)))); // the built UI

  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    const status: number = error.status ?? 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : error.message });
  });

  return app;
}
