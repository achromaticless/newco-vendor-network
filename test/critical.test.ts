// The three outcomes the brief requires. Fixture mode and an in-memory database: no API key needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, type TestContext } from 'node:test';
import packets from '../data/vendor_packets.json' with { type: 'json' };
import { createApp } from '../server/app.ts';
import { openDb } from '../server/db.ts';
import { checkCitations, parseDraft } from '../server/policy.ts';
import { createRecord } from '../server/records.ts';

const [vn001, vn002, vn003] = packets.map((p) => p.text);

async function start(t: TestContext) {
  const db = openDb(':memory:');
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  const base = `http://localhost:${(server.address() as { port: number }).port}/api`;

  async function call(token: string, method: string, path: string, body?: unknown) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  }
  const login = async (name: string) => (await call('', 'POST', '/login', { username: name, password: `demo-${name}` })).body.token as string;

  return { db, call, vendorA: await login('vendor-a'), vendorB: await login('vendor-b'), staff: await login('staff') };
}

test('1. a vendor cannot access another vendor or approve a record', async (t) => {
  const { call, vendorA, vendorB, staff } = await start(t);
  // A vendorId in the body is ignored: ownership comes from the session.
  const a = (await call(vendorA, 'POST', '/records', { text: vn001, mode: 'fixture', vendorId: 'vendor-002' })).body;
  assert.equal(a.vendorId, 'vendor-001');
  const b = (await call(vendorB, 'POST', '/records', { text: vn002, mode: 'fixture' })).body;

  assert.equal((await call(vendorB, 'GET', `/records/${a.id}`)).status, 404);
  assert.deepEqual((await call(vendorB, 'GET', '/records')).body.map((r: any) => r.id), [b.id]);

  for (const id of [a.id, b.id]) {
    assert.equal((await call(vendorB, 'POST', `/records/${id}/approve`)).status, 403);
    assert.equal((await call(vendorB, 'POST', `/records/${id}/verify`, { evidence: 'insurance', verified: true })).status, 403);
    assert.equal((await call(vendorB, 'PUT', `/records/${id}`, { draft: {}, reason: 'x' })).status, 403);
  }
  assert.equal((await call('', 'GET', `/records/${a.id}`)).status, 401);
  assert.equal((await call(staff, 'POST', '/records', { text: vn001, mode: 'fixture' })).status, 403);

  // Approval and verification fields sent by a vendor are ignored.
  const forged = { text: vn002, mode: 'fixture', status: 'approved', approvedBy: 'vendor-b', insuranceVerifiedBy: 'vendor-b' };
  const c = (await call(vendorB, 'POST', '/records', forged)).body;
  assert.deepEqual([c.status, c.approvedBy, c.insuranceVerifiedBy], ['draft', null, null]);
});

test('a model failure keeps the source and leaves an empty draft for manual entry', async (t) => {
  const { call, vendorA, staff } = await start(t);
  const failed = (await call(vendorA, 'POST', '/records', { text: 'Unrecognised packet.', mode: 'fixture' })).body;
  assert.ok(failed.aiError);
  assert.deepEqual([failed.sourceText, failed.draft.company], ['Unrecognised packet.', '']);
  const filled = await call(staff, 'PUT', `/records/${failed.id}`, { draft: { company: 'Typed by staff' }, reason: 'Model failed' });
  assert.equal(filled.body.draft.company, 'Typed by staff');
});

test('2. pricing basis and qualifiers survive extraction and saving', async (t) => {
  const { db, call, vendorA, vendorB, staff } = await start(t);
  const ids = [
    (await call(vendorA, 'POST', '/records', { text: vn001, mode: 'fixture' })).body.id,
    (await call(vendorB, 'POST', '/records', { text: vn002, mode: 'fixture' })).body.id,
    await createRecord(db, 'vendor-003', vn003, 'fixture', 'v2'),
  ];
  const read = async (id: number) => (await call(staff, 'GET', `/records/${id}`)).body;
  const [hvac, garden, clean] = await Promise.all(ids.map(read));
  const summary = (r: any) => r.draft.pricing.map((p: any) => [p.basis, p.amount, p.amountMax, p.unit, p.minimum]);

  assert.deepEqual(summary(hvac), [
    ['hourly', 175, null, 'hour', 'one hour'],
    ['per_visit', 65, null, 'visit', ''],
    ['quote_required', null, null, '', ''],
  ]);
  assert.deepEqual(summary(garden), [
    ['starting_at', 95, null, 'visit', 'two visits per month'],
    ['quote_required', null, null, '', ''],
  ]);
  assert.deepEqual(summary(clean), [['estimate_range', 290, 420, 'visit', '']]);
  assert.match(clean.draft.pricing[0].qualifiers, /after walkthrough/);
  for (const r of [hvac, garden, clean]) {
    for (const p of r.draft.pricing) assert.ok(r.sourceText.includes(p.quote), `quote not in source: ${p.quote}`);
  }

  // A staff edit elsewhere keeps pricing intact, and a quote can never gain an amount.
  const edited = await call(staff, 'PUT', `/records/${hvac.id}`, { draft: { ...hvac.draft, availability: 'Weekdays' }, reason: 'Shorter' });
  assert.deepEqual(edited.body.draft.pricing, hvac.draft.pricing);
  // An edit without fields changes nothing, and a partial one keeps the rest.
  assert.equal((await call(staff, 'PUT', `/records/${garden.id}`, { reason: 'x' })).status, 400);
  const partial = await call(staff, 'PUT', `/records/${garden.id}`, { draft: { phone: '843-555-0199' }, reason: 'New phone' });
  assert.deepEqual(partial.body.draft, { ...garden.draft, phone: '843-555-0199' });

  // A quote that is not in the source is flagged, and fixing it clears the flag.
  const quoted = async (quote: string) => {
    const [first, ...rest] = garden.draft.pricing;
    const res = await call(staff, 'PUT', `/records/${garden.id}`, { draft: { pricing: [{ ...first, quote }, ...rest] }, reason: 'quote' });
    return res.body.draft.flags.length;
  };
  assert.equal(await quoted('Not in the packet.'), 1);
  assert.equal(await quoted(garden.draft.pricing[0].quote), 0);

  const invented = { ...garden.draft, pricing: [{ basis: 'quote_required', amount: 50 }] };
  assert.equal((await call(staff, 'PUT', `/records/${garden.id}`, { draft: invented, reason: 'x' })).status, 400);
});

test('2b. recorded real model output keeps basis and qualifiers, with citations found in the source', () => {
  const expected = [
    ['hourly', 'per_visit', 'quote_required'],
    ['starting_at', 'quote_required'],
    ['estimate_range'],
  ];
  [vn001, vn002, vn003].forEach((source, i) => {
    const recorded = JSON.parse(readFileSync(`docs/traces/VN-00${i + 1}-v2.json`, 'utf8'));
    const args = recorded.trace.at(-1).toolCalls.find((c: any) => c.name === 'submit_draft').args;
    const draft = checkCitations(parseDraft(args), source);
    assert.deepEqual(draft.pricing.map((p) => p.basis), expected[i]);
    const kept = draft.pricing.map((p) => `${p.minimum} ${p.qualifiers}`).join(' ');
    assert.match(kept, [/one hour/, /two visits per month/, /after walkthrough/][i]);
    assert.ok(draft.pricing.filter((p) => p.basis === 'quote_required').every((p) => p.amount === null));
    assert.deepEqual(draft.flags.filter((f) => f.message.startsWith('The cited text')), []);
  });
});

test('learning: the v1 broken quote is flagged, the staff correction is saved, and v2 does not repeat it', async (t) => {
  const { call, vendorB, staff } = await start(t);
  const submit = async (promptVersion: string) =>
    (await call(vendorB, 'POST', '/records', { text: vn002, mode: 'fixture', promptVersion })).body;

  const before = await submit('v1');
  assert.ok(before.draft.flags.some((f: any) => f.field === 'pricing line 1'));

  const [first, ...rest] = before.draft.pricing;
  const quote = 'Maintenance starts at $95 per visit, minimum two visits per month.';
  const fixed = (await call(staff, 'PUT', `/records/${before.id}`, { draft: { pricing: [{ ...first, quote }, ...rest] }, reason: 'Quote joined two sentences' })).body;
  assert.deepEqual(fixed.draft.flags, []);
  const [c] = fixed.corrections;
  assert.deepEqual([c.field, c.actor, c.reason], ['pricing', 'staff', 'Quote joined two sentences']);
  assert.equal(c.original[0].quote, first.quote);
  assert.equal(c.corrected[0].quote, quote);
  assert.ok(c.source && c.createdAt);

  assert.deepEqual((await submit('v2')).draft.flags, []);
});

test('3. missing or expired required credentials block approval', async (t) => {
  const { db, call, vendorA, staff } = await start(t);
  const verify = (id: number, evidence: string) => call(staff, 'POST', `/records/${id}/verify`, { evidence, verified: true });
  const approve = (id: number) => call(staff, 'POST', `/records/${id}/approve`);
  const edit = async (id: number, change: object) => {
    const { draft } = (await call(staff, 'GET', `/records/${id}`)).body;
    assert.equal((await call(staff, 'PUT', `/records/${id}`, { draft: { ...draft, ...change }, reason: 'test' })).status, 200);
  };

  // Expired insurance blocks even after staff marks it reviewed.
  const expired = await createRecord(db, 'vendor-003', vn003, 'fixture', 'v2');
  await verify(expired, 'insurance');
  const blocked = await approve(expired);
  assert.equal(blocked.status, 422);
  assert.deepEqual(blocked.body.blockers, ['Insurance expired on 2026-11-30 (as of 2026-12-08).']);

  // HVAC needs both insurance and license verified by staff.
  const hvac = (await call(vendorA, 'POST', '/records', { text: vn001, mode: 'fixture' })).body.id;
  assert.equal((await approve(hvac)).body.blockers.length, 2);
  await verify(hvac, 'insurance');
  assert.match((await approve(hvac)).body.blockers[0], /License evidence has not been verified/);
  await verify(hvac, 'license');
  assert.equal((await approve(hvac)).body.status, 'approved');

  // Changing evidence drops the approval and its verification.
  await edit(hvac, { license: { reference: '', expiry: '' } });
  assert.deepEqual((await approve(hvac)).body.blockers, ['License evidence is missing.']);

  // The expiry date itself is still valid; the day before the policy date is not.
  const insurance = (expiry: string) => ({ insurance: { reference: 'DEMO-COI-003', expiry } });
  await edit(expired, insurance('2026-12-07'));
  await verify(expired, 'insurance');
  assert.equal((await approve(expired)).status, 422);
  await edit(expired, insurance(''));
  await verify(expired, 'insurance');
  assert.match((await approve(expired)).body.blockers[0], /expiry date is missing/);
  await edit(expired, insurance('2026-12-08'));
  await verify(expired, 'insurance');
  assert.equal((await approve(expired)).status, 200);
});
