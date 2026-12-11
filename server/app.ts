import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';

export type User = { id: number; username: string; role: 'vendor' | 'staff'; vendorId: string | null };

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
    if (!row || row.password !== password) throw new HttpError(401, 'Wrong username or password.');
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

  app.use('/api', () => {
    throw new HttpError(404, 'Not found.');
  });

  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    const status: number = error.status ?? 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : error.message });
  });

  return app;
}
