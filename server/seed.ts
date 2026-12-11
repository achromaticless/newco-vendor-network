// Resets the local database to the demo vendors and users, with no records.
import { rmSync } from 'node:fs';
import { DB_PATH, openDb } from './db.ts';

rmSync(DB_PATH, { force: true });
openDb().close();
console.log('Seeded 3 vendors and users: vendor-a, vendor-b, staff');
