import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export const DB_PATH = fileURLToPath(new URL('../data/newco.db', import.meta.url));

// Names come from the three sample packets. vendor-003 has no user: staff submits on its behalf.
const VENDORS = [
  ['vendor-001', 'Tide HVAC Demo LLC'],
  ['vendor-002', 'Marsh Garden Demo'],
  ['vendor-003', 'Island Clean Demo'],
] as const;

// shortcut: demo passwords are public and live in the code, use a real identity provider before any real user.
const USERS = [
  ['vendor-a', 'demo-vendor-a', 'vendor', 'vendor-001'],
  ['vendor-b', 'demo-vendor-b', 'vendor', 'vendor-002'],
  ['staff', 'demo-staff', 'staff', null],
] as const;

const scrypt = (password: string, salt: string) => scryptSync(password, salt, 32);

function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scrypt(password, salt).toString('hex')}`;
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scrypt(password, salt), Buffer.from(hash, 'hex'));
}

export function openDb(path = DB_PATH) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,         -- salt:scrypt
      role TEXT NOT NULL CHECK (role IN ('vendor', 'staff')),
      vendor_id TEXT REFERENCES vendors(id),
      -- a vendor user belongs to exactly one vendor, staff to none
      CHECK ((role = 'vendor') = (vendor_id IS NOT NULL))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS records (
      id INTEGER PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id),
      source_text TEXT NOT NULL,           -- original packet, never updated
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
      draft TEXT NOT NULL,                 -- JSON: current reviewed values
      suggestion TEXT,                     -- JSON: what the model proposed, never updated
      mode TEXT NOT NULL CHECK (mode IN ('live', 'fixture', 'manual')),
      prompt_version TEXT,
      model TEXT,
      trace TEXT,
      ai_error TEXT,
      insurance_verified_by TEXT,
      license_verified_by TEXT,
      approved_by TEXT,
      approved_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS corrections (
      id INTEGER PRIMARY KEY,
      record_id INTEGER NOT NULL REFERENCES records(id),
      field TEXT NOT NULL,
      original TEXT NOT NULL,
      corrected TEXT NOT NULL,
      source TEXT NOT NULL,
      reason TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  const vendor = db.prepare('INSERT OR IGNORE INTO vendors (id, name) VALUES (?, ?)');
  for (const row of VENDORS) vendor.run(...row);
  // Not "OR IGNORE": that would also silently skip a row that breaks a CHECK constraint.
  const user = db.prepare('INSERT INTO users (username, password_hash, role, vendor_id) VALUES (?, ?, ?, ?) ON CONFLICT (username) DO NOTHING');
  for (const [name, password, role, vendorId] of USERS) user.run(name, hashPassword(password), role, vendorId);
  return db;
}
