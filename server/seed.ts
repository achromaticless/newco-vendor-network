// Resets the local database: demo vendors and users, plus VN-003 as sample data (its vendor has no user).
import { rmSync } from 'node:fs';
import packets from '../data/vendor_packets.json' with { type: 'json' };
import { DB_PATH, openDb } from './db.ts';
import { createRecord } from './records.ts';

rmSync(DB_PATH, { force: true });
const db = openDb();
await createRecord(db, 'vendor-003', packets[2].text, 'fixture', 'v2');
db.close();
console.log('Seeded 3 vendors, users vendor-a, vendor-b, staff, and the VN-003 sample record.');
