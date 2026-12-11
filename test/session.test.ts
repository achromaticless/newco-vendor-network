import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';

test('demo sessions identify the user, and the database enforces one vendor per vendor user', async (t) => {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  const url = `http://localhost:${(server.address() as { port: number }).port}/api`;
  const login = (username: string, password: string) =>
    fetch(`${url}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });

  for (const [name, role, vendorId] of [['vendor-a', 'vendor', 'vendor-001'], ['vendor-b', 'vendor', 'vendor-002'], ['staff', 'staff', null]] as const) {
    const res = await login(name, `demo-${name}`);
    assert.equal(res.status, 200);
    const { token, user } = (await res.json()) as any;
    assert.ok(token);
    assert.deepEqual([user.role, user.vendorId], [role, vendorId]);
  }

  assert.equal((await login('staff', 'wrong')).status, 401);
  const { password_hash } = db.prepare("SELECT password_hash FROM users WHERE username = 'staff'").get() as any;
  assert.ok(!password_hash.includes('demo-staff'), 'password must not be stored in plain text');
  assert.equal((await fetch(`${url}/records`)).status, 401);

  const insert = db.prepare('INSERT INTO users (username, password_hash, role, vendor_id) VALUES (?, ?, ?, ?)');
  assert.throws(() => insert.run('x', 'x', 'staff', 'vendor-001'), /CHECK/);
  assert.throws(() => insert.run('y', 'y', 'vendor', null), /CHECK/);
  assert.throws(() => insert.run('z', 'z', 'vendor', 'vendor-999'), /FOREIGN KEY/);
});
